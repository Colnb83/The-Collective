// The crew: every worker that was started, who it reports to, and what it is doing.
// This file knows nothing about DSH. lib/index.js connects it to DSH's tools and web server.
import { execFileSync, spawn } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { appendFileSync, closeSync, existsSync, lstatSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, realpathSync, renameSync, rmSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { MAX_OUTPUT_BYTES, capBytes, commandFor, listModels, normalizeRunner, onPath, presetIds, runnerFor, runnerIds } from './runners.js'
import { readJson, writeJson, writeJsonAsync } from './store.js'
import { RULE_HINT, adopt, playbookBlock, playbookFor, playbookView, propose, reject, renamePlaybook } from './playbook/index.js'
import { hasRecentBuildActivity } from './workspace.js'

const BIN_DIR = join(dirname(dirname(fileURLToPath(import.meta.url))), 'bin')
const MAX_EVENTS = 3000 // kept in memory per worker; the log file on disk keeps every event, with long lines clipped
const MAX_TEXT = 4000
const KEEP_EVENTS_MS = 10 * 60_000 // how long a finished run's activity stays in memory; the log file keeps it
const MAX_RECORD = 8_000_000 // the longest line read from a tool that speaks in data records
const MAX_EVENT_BYTES = 256 * 1024 // the most one event's text may be, in memory and in the log; the readers clip far below this

// What a worker is given of the server's own environment; everything else stays behind, since it may hold secrets that
// are none of its business. A tool that needs more gets it by name, in its runner's own env.
const WORKER_ENV = new Set(`
  HOME USER LOGNAME SHELL LANG LANGUAGE TZ TERM TMPDIR TMP TEMP PATH
  http_proxy https_proxy all_proxy no_proxy HTTP_PROXY HTTPS_PROXY ALL_PROXY NO_PROXY
  SSL_CERT_FILE SSL_CERT_DIR NODE_EXTRA_CA_CERTS
  SSH_AUTH_SOCK SSH_AGENT_PID DBUS_SESSION_BUS_ADDRESS
  DO_NOT_TRACK DISABLE_TELEMETRY CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC KIMI_DISABLE_TELEMETRY DSH_TELEMETRY_DISABLED
  DSH_HOME DEEPSEEK_API_KEY
  CLAUDE_CONFIG_DIR CLAUDE_CODE_OAUTH_TOKEN ANTHROPIC_API_KEY ANTHROPIC_AUTH_TOKEN ANTHROPIC_BASE_URL ANTHROPIC_CUSTOM_HEADERS ANTHROPIC_MODEL
  KIMI_CODE_HOME KIMI_SHARE_DIR KIMI_API_KEY KIMI_BASE_URL KIMI_CODE_BASE_URL KIMI_CODE_OAUTH_HOST KIMI_OAUTH_HOST KIMI_CODE_CUSTOM_HEADERS
  KIMI_MODEL_API_KEY KIMI_MODEL_BASE_URL KIMI_MODEL_NAME KIMI_MODEL_PROVIDER_TYPE KIMI_MODEL_MAX_CONTEXT_SIZE MOONSHOT_API_KEY
  CODEX_HOME CODEX_API_KEY OPENAI_API_KEY OPENAI_BASE_URL
  GROK_HOME GROK_DEPLOYMENT_KEY XAI_API_KEY
  GEMINI_API_KEY GOOGLE_API_KEY GOOGLE_GEMINI_BASE_URL GOOGLE_CLOUD_PROJECT GOOGLE_CLOUD_LOCATION
  CURSOR_API_KEY HERMES_HOME OPENROUTER_API_KEY
`.trim().split(/\s+/)) // DBUS: the desktop's keyring, where some tools keep their sign-in
const WORKER_ENV_GROUPS = /^(?:LC|XDG)_/
const workerEnv = (more = []) => Object.fromEntries(Object.entries(process.env)
  .filter(([name]) => WORKER_ENV.has(name) || WORKER_ENV_GROUPS.test(name) || more.includes(name)))

// How each CLI is run is data, in runners.js: see PRESETS there. A collective can add its own runners too.

/** A folder as it was named, made a full path: a leading ~ (alone, or before / or \\) is the user's home, as DSH itself
 * reads it. Anything else stays as it is, so ~other is a plain folder name; without this a ~ would become a folder called ~. */
export const homePath = named => resolve(named === '~' ? homedir() : /^~[/\\]/.test(named) ? join(homedir(), named.slice(2)) : named)

/** DSH's own home folder, by DSH's own rule: DSH_HOME, where blank counts as not set and a leading ~ is the user's home;
 * otherwise ~/.dsh. Always a full path. add-to-web.sh has the same rule for the installer. */
export function dshHome() {
  const named = process.env.DSH_HOME
  return homePath(named?.trim() ? named : '~/.dsh')
}

/**
 * The settings a headless DSH run needs to use the models of the web profile: its model providers, the model to use
 * ("provider:model", or the web profile's default when empty) and stored credentials, as a patch file for `dsh --patch`.
 */
/** The settings of the DSH profile this add-on is running in (the one named after --profile), or of "web", the usual one. */
function settingsFile() {
  const at = process.argv.findIndex(arg => arg === '--profile' || arg.startsWith('--profile='))
  const named = at < 0 ? undefined : process.argv[at].includes('=') ? process.argv[at].split('=')[1] : process.argv[at + 1]
  const home = dshHome() // of this process, never of one run's own settings
  for (const name of [named, 'web']) { const file = join(home, 'profiles', name ?? '', 'cordis.patch.yml'); if (name && existsSync(file)) return file }
  return join(home, 'profiles', 'web', 'cordis.patch.yml')
}

/** The settings DSH itself ends up with: that profile's, then the home folder's own cordis.patch.yml, which DSH applies
 * after it. A block there replaces the profile's block with the same id. Only plain `- id: ...` blocks are understood. */
function settingsText() {
  const read = file => { try { return readFileSync(file, 'utf8') } catch { return '' } } // no such file: DSH's built-in models still work
  const profile = read(settingsFile())
  const blocks = text => text.split(/^(?=- )/m)
  const idOf = block => /^- id: (.*)/.exec(block)?.[1].trim()
  const home = blocks(read(join(dshHome(), 'cordis.patch.yml'))).filter(block => block.startsWith('- '))
  if (!home.length) return profile
  const replaced = new Set(home.map(idOf).filter(Boolean))
  return [...blocks(profile).filter(block => !replaced.has(idOf(block))), ...home].map(block => block.trimEnd()).join('\n')
}

/** The variables DSH's settings name as holding a model provider's key: the owner chooses those names, so no fixed list has them. */
function dshKeyNames() {
  return [...settingsText().matchAll(/^[^#\n]*\bapiKeyEnv:\s*['"]?(\w+)/gm)].map(found => found[1])
}

/** The models DSH knows from its settings, as "provider:model" choices, and which one is its default. */
export function dshModels() {
  const models = []
  let fallback
  const lines = settingsText().split('\n')
  let block = '', provider, shown, last, pick = {}
  for (const line of lines) {
    if (line.startsWith('#') || !line.trim()) continue
    if (line.startsWith('- ')) { block = line.startsWith('- id: ') ? line.slice(6).trim() : ''; continue }
    const indent = line.length - line.trimStart().length
    const text = line.trim()
    const value = text.slice(text.indexOf(':') + 1).trim().replace(/^(['"])(.*)\1$/, '$2')
    if (block === 'agent-default-model') {
      if (text.startsWith('provider:')) pick.provider = value
      if (text.startsWith('model:')) pick.model = value
    } else if (block === 'llm-pi-ai') {
      if (indent === 6 && text.endsWith(':')) { provider = text.slice(0, -1); shown = provider }
      else if (indent === 8 && text.startsWith('displayName:')) shown = value
      else if (indent === 10 && text.startsWith('- id:')) { last = { value: `${provider}:${value}`, label: `${shown} · ${value}` }; models.push(last) }
      else if (indent === 12 && text.startsWith('name:') && last && value && !last.label.endsWith(value)) last.label = `${shown} · ${value}`
    }
  }
  if (pick.provider && pick.model) fallback = `${pick.provider}:${pick.model}`
  return { models, fallback }
}

/** DSH's own flags for an access level: routine works inside its folder and never stops to ask (what is outside is simply
 * refused); full may go anywhere. Without them a DSH run asks for approval that nobody can give. Flags and not a patch
 * file: a resumed session keeps the permissions it was saved with, and only the flags change those. */
function dshAccessFlags(level) {
  if (level !== 'routine' && level !== 'full') return []
  return ['--permission-mode', level === 'full' ? 'danger-full-access' : 'workspace-write', '--approval-policy', 'never']
}

export function dshPatch(stateDir, model) {
  const lines = settingsText().split('\n')
  const block = id => {
    const out = []
    let inside = false
    for (const line of lines) {
      if (line.startsWith('- ')) inside = line.trim() === `- id: ${id}`
      if (inside && !line.startsWith('#')) out.push(line)
    }
    return out
  }
  let chosen = block('agent-default-model')
  if (model) {
    const at = model.indexOf(':')
    if (at < 1) throw new Error('For a DSH agent write the model as provider:model, for example myprovider:my-model, or leave it empty for your DSH default')
    chosen = ['- id: agent-default-model', "  name: '@deepseek-ai/dsh-agent-default-model'", '  config:',
      `    provider: ${JSON.stringify(model.slice(0, at))}`, `    model: ${JSON.stringify(model.slice(at + 1))}`]
  }
  // Headless DSH turns off saved sign-ins; all three rows come back on, or a DeepSeek account signed in on the page
  // (not an API key) is not seen by agents (DSH's headless README, "Credentials").
  const text = [...block('llm-pi-ai'), ...chosen, '- id: credentials', '  disabled: false', '- id: authorization', '  disabled: false',
    '- id: deepseek-account', '  disabled: false', ''].join('\n')
  // Two models can read the same once their marks are replaced ("p:a-b" and "p:a_b"), so the name also carries a short
  // hash of the model exactly as written. The readable part is only there for a person looking in the folder.
  const named = model || 'default'
  const file = join(stateDir, `dsh-agent-${named.replace(/[^a-zA-Z0-9]+/g, '_')}-${createHash('sha256').update(named).digest('hex').slice(0, 12)}.patch.yml`)
  try { if (readFileSync(file, 'utf8') === text) return file } catch { /* not written yet */ }
  // Written beside it and moved into place, so a run that reads the file at the same moment never sees half of it.
  const temp = `${file}.${process.pid}-${randomBytes(4).toString('hex')}.tmp`
  try { writeFileSync(temp, text, { mode: 0o600 }); renameSync(temp, file) }
  catch (error) { rmSync(temp, { force: true }); throw error }
  return file
}

const clip = (text, max = MAX_TEXT) => {
  const value = typeof text === 'string' ? text : JSON.stringify(text) ?? ''
  return value.length > max ? `${value.slice(0, max)} … (${value.length - max} more characters)` : value
}

/**
 * A line worth keeping when long output is trimmed: it mentions an error, a warning, a failure or a test count.
 * Whole words only, so "terror" or "failsafe" do not count. Shared with whatever else needs to spot problem lines.
 */
export const IMPORTANT = new RegExp([
  String.raw`\b(?:errors?|warnings?|warn|fail|failed|failing|failure|failures|fatal|panic|exception|traceback|assert|assertion|denied|cannot|segmentation fault|killed|timed out)\b`,
  String.raw`\berr!`, String.raw`\bnot ok\b`, String.raw`\bcould not\b`, String.raw`\bunable to\b`,
  String.raw`\bexit (?:code|status)\b`, String.raw`\bexited with\b`, '[✗✖❌]',
  String.raw`\b\d+ (?:tests? )?(?:passed|passing|failed|failing|errors?|warnings?|skipped|pass|fail)\b`,
].join('|'), 'i')
const plural = (count, word) => `${count.toLocaleString('en')} ${word}${count === 1 ? '' : 's'}`
const LEFT_OUT_QUIET = count => `… ${plural(count, 'line')} left out here: none of them mentioned an error, a warning or a failed test …`
const LEFT_OUT = count => `… ${plural(count, 'line')} left out here …`
// From the fullest way of trimming to the barest: the first one whose result fits is used.
const TRIMS = [
  { head: 10, tail: 30, around: true, most: Infinity, cut: 400 },
  { head: 10, tail: 30, around: false, most: Infinity, cut: 400 },
  { head: 10, tail: 30, around: false, most: 20, cut: 400 },
  { head: 10, tail: 30, around: false, most: 20, cut: 200 },
  { head: 5, tail: 15, around: false, most: 10, cut: 200 },
  { head: 3, tail: 8, around: false, most: 5, cut: 160 },
  { head: 2, tail: 4, around: false, most: 2, cut: 120 },
]
/**
 * Long output with its important parts kept, by fixed rules (not a summary): text that fits in `max` comes back exactly
 * as it is. Otherwise it keeps the first 10 lines, the last 30, and every line that mentions an error, a warning, a
 * failure or a test count, with 1 line before it and 3 after it. Each stretch left out becomes one line saying how many
 * lines it held. When even that is too long, the lines around are dropped, then all but the first and last 20 important
 * lines (saying how many more there were), and so on: the result is never longer than `max`.
 */
const FIND = new RegExp(IMPORTANT.source, IMPORTANT.flags.replace(/[gy]/g, '')) // the same rule, to find where in a line it matches
export function keepImportant(text, max = MAX_TEXT) {
  const value = typeof text === 'string' ? text : JSON.stringify(text) ?? ''
  if (value.length <= max) return value
  const lines = value.split('\n'), count = lines.length
  const important = []
  for (let index = 0; index < count; index++) if (IMPORTANT.test(lines[index].length > 2000 ? lines[index].slice(0, 2000) : lines[index])) important.push(index)
  // a very long line keeps its start and, where the reason usually is, its end
  const cutLine = (line, cut) => {
    if (line.length <= cut) return line
    const head = Math.floor(cut / 3)
    // the part that names the problem is kept too, when it is in the middle
    const found = FIND.exec(line.length > 200000 ? line.slice(0, 200000) : line), tail = cut - head
    const middle = found && found.index > head && found.index < line.length - tail ? ` … ${line.slice(Math.max(head, found.index - 80), Math.min(line.length - tail, found.index + 240))}` : ''
    return `${line.slice(0, head)}${middle} … ${(line.length - cut).toLocaleString('en')} characters left out … ${line.slice(-tail)}`
  }
  for (const trim of TRIMS) {
    const keep = new Set()
    for (let index = 0; index < Math.min(trim.head, count); index++) keep.add(index)
    for (let index = Math.max(0, count - trim.tail); index < count; index++) keep.add(index)
    const inside = important.filter(index => !keep.has(index))
    const chosen = inside.length > 2 * trim.most ? [...inside.slice(0, trim.most), ...inside.slice(-trim.most)] : inside
    const dropped = inside.length - chosen.length
    for (const index of chosen) {
      keep.add(index)
      if (trim.around) for (let near = index - 1; near <= index + 3; near++) if (near >= 0 && near < count) keep.add(near)
    }
    // a gap of one or two lines is shown, not replaced by a note as long as itself
    const sorted = [...keep].sort((a, b) => a - b)
    for (let at = 1; at < sorted.length; at++) { const gap = sorted[at] - sorted[at - 1] - 1; if (gap > 0 && gap <= 2) for (let index = sorted[at - 1] + 1; index < sorted[at]; index++) keep.add(index) }
    const out = []
    let last = -1
    for (const index of [...keep].sort((a, b) => a - b)) {
      if (index > last + 1) out.push((dropped ? LEFT_OUT : LEFT_OUT_QUIET)(index - last - 1))
      out.push(cutLine(lines[index], trim.cut)); last = index
    }
    if (dropped) out.push(`… and ${plural(dropped, 'more line')} with errors or warnings, left out to keep this short …`)
    const result = out.join('\n')
    if (result.length <= max) return result
  }
  // even the barest trim is too long (a very small max): keep the start and, above all, the end
  const note = `\n… ${(value.length).toLocaleString('en')} characters in all; only the start and the end are shown …\n`
  if (max <= note.length + 20) return value.slice(-max)
  const room = max - note.length, head = Math.floor(room / 3)
  return `${value.slice(0, head)}${note}${value.slice(-(room - head))}`
}
/** What a command really was, in full, in a few characters: two edits to one file look alike on the page but are not the same command. */
const toolKey = (name, input) => { try { return createHash('sha1').update(`${name}\n${typeof input === 'string' ? input : JSON.stringify(input) ?? ''}`).digest('base64url').slice(0, 16) } catch { return undefined } }
const toolLine = (name, input) => {
  if (input && typeof input === 'object') {
    const hint = input.command ?? input.file_path ?? input.path ?? input.pattern ?? input.url ?? input.query ?? input.description
    return hint === undefined ? `${name} ${clip(input, 300)}` : `${name}: ${clip(String(hint), 300)}`
  }
  return input ? `${name}: ${clip(String(input), 300)}` : name
}
const blockText = content => typeof content === 'string' ? content
  : Array.isArray(content) ? content.map(part => typeof part === 'string' ? part : part?.text ?? '').join('') : ''

/** One output line of a CLI as readable events: { kind: say | tool | result | info | note | thinking | error, text } and maybe the final answer. */
export function readLine(format, line) {
  const trimmed = line.trim()
  if (!trimmed) return { events: [] }
  let data
  if (format !== 'plain' && trimmed.startsWith('{')) { try { data = JSON.parse(trimmed) } catch { data = undefined } }
  if (!data || typeof data !== 'object') return { events: [{ kind: 'say', text: clip(line) }] }
  const events = []
  let final, session, cost
  if (format === 'claude') {
    if (typeof data.session_id === 'string') session = data.session_id
    if (data.type === 'assistant' || data.type === 'user') {
      for (const part of data.message?.content ?? []) {
        if (part.type === 'thinking' || part.type === 'reasoning') {
          const text = clip(part.thinking ?? part.text ?? part.reasoning ?? '')
          if (text) events.push({ kind: 'thinking', text })
        }
        else if (part.type === 'text' && part.text) events.push({ kind: 'say', text: clip(part.text) })
        else if (part.type === 'tool_use') events.push({ kind: 'tool', text: toolLine(part.name, part.input), key: toolKey(part.name, part.input) })
        else if (part.type === 'tool_result') events.push({ kind: part.is_error ? 'error' : 'result', text: keepImportant(blockText(part.content), 1200) })
      }
    } else if (data.type === 'result') {
      final = typeof data.result === 'string' ? data.result : ''
      if (typeof data.total_cost_usd === 'number') cost = data.total_cost_usd
      if (data.is_error) events.push({ kind: 'error', text: clip(final || data.subtype || 'failed') })
      const spent = typeof data.total_cost_usd === 'number' ? `, $${data.total_cost_usd.toFixed(2)}` : ''
      events.push({ kind: 'info', text: `finished after ${data.num_turns ?? '?'} turns${spent}` })
    } else if (data.type === 'system' && data.subtype === 'init') {
      events.push({ kind: 'info', text: `started${data.model ? ` on ${data.model}` : ''}` })
    }
    return { events, final, session, cost }
  }
  if (format === 'kimi') {
    if (data.role === 'assistant') {
      if (typeof data.content === 'string') {
        if (data.content) { events.push({ kind: 'say', text: clip(data.content) }); final = data.content }
      } else if (Array.isArray(data.content)) {
        let answer = ''
        for (const part of data.content) {
          if (part && typeof part === 'object' && (part.type === 'think' || part.type === 'thinking' || part.type === 'reasoning')) {
            const thinking = clip(part.think ?? part.text ?? part.reasoning ?? '')
            if (thinking) events.push({ kind: 'thinking', text: thinking })
          } else {
            const text = typeof part === 'string' ? part : part?.text ?? ''
            if (text) { events.push({ kind: 'say', text: clip(text) }); answer += text }
          }
        }
        if (answer) final = answer
      }
      for (const call of data.tool_calls ?? []) {
        let input = call.function?.arguments
        try { input = JSON.parse(input) } catch { /* shown as text */ }
        events.push({ kind: 'tool', text: toolLine(call.function?.name ?? 'tool', input), key: toolKey(call.function?.name ?? 'tool', input) })
      }
    } else if (data.role === 'tool') events.push({ kind: 'result', text: keepImportant(blockText(data.content), 1200) })
    else if (data.type === 'error') events.push({ kind: 'error', text: clip(data.message ?? trimmed) })
    else if (data.role === 'meta' && typeof data.session_id === 'string') session = data.session_id
    return { events, final, session }
  }
  if (format === 'codex') {
    let usage, tokens
    const item = data.item ?? {}
    if (data.type === 'thread.started') session = data.thread_id
    else if (data.type === 'item.started' && item.type === 'command_execution') events.push({ kind: 'tool', text: clip(`run: ${item.command ?? ''}`) })
    else if (data.type === 'item.completed') {
      if (item.type === 'agent_message') { if (item.text) { events.push({ kind: 'say', text: clip(item.text) }); final = item.text } }
      else if (item.type === 'command_execution') {
        // its exit code is added after trimming, so it is never cut
        const code = typeof item.exit_code === 'number' ? `\nExit code: ${item.exit_code}` : ''
        events.push({ kind: item.exit_code ? 'error' : 'result', text: `${keepImportant(String(item.aggregated_output ?? item.status ?? 'finished'), 1200)}${code}` })
      }
      else if (item.type === 'reasoning') { if (item.text) events.push({ kind: 'thinking', text: clip(item.text) }) }
      else if (item.type) events.push({ kind: 'tool', text: clip(`${item.type.replace(/_/g, ' ')}${item.text ? `: ${item.text}` : item.query ? `: ${item.query}` : ''}`) })
    } else if (data.type === 'turn.completed' && data.usage) {
      const cached = data.usage.cached_input_tokens ?? 0
      usage = { input: Math.max(0, (data.usage.input_tokens ?? 0) - cached), cached, output: data.usage.output_tokens ?? 0 }
      tokens = (data.usage.input_tokens ?? 0) + (data.usage.output_tokens ?? 0)
    } else if (data.type === 'turn.failed' || data.type === 'error') events.push({ kind: 'error', text: clip(data.error?.message ?? data.message ?? trimmed) })
    return { events, final, session, tokens, usage }
  }
  if (format === 'agy') {
    // Google Antigravity's stream-json, as agy 1.5.28 writes it: an init line, one step_update per step, then the result.
    // Its answer arrives in fragments while it is written; only the whole answer, in the result line, is shown.
    let tokens, usage
    const step = data.step_update ?? {}
    if (data.event === 'init') {
      if (typeof data.conversation_id === 'string') session = data.conversation_id
      events.push({ kind: 'info', text: `started${data.init?.model ? ` on ${data.init.model}` : ''}` })
    } else if (data.event === 'step_update' && step.step_type === 'tool') {
      const name = step.tool_name ?? step.tool_info?.name ?? 'tool', input = step.tool_info?.parameters
      if (step.state === 'ACTIVE') events.push({ kind: 'tool', text: toolLine(name, input), key: toolKey(name, input) })
      else {
        const output = String(step.tool_info?.output ?? (step.state === 'DONE' ? 'finished' : step.state))
        const failed = step.state !== 'DONE' || /^Command exited with code [1-9]\d*/.test(output)
        events.push({ kind: failed ? 'error' : 'result', text: keepImportant(output, 1200) })
      }
    } else if (data.event === 'step_update' && step.state === 'DONE' && step.usage) {
      // input_tokens leaves out what was read from the cache; thinking is paid for as output
      const use = step.usage
      usage = { input: use.input_tokens ?? 0, cached: use.cache_read_tokens ?? 0, output: (use.output_tokens ?? 0) + (use.thinking_tokens ?? 0) }
      tokens = use.total_tokens
    } else if (data.event === 'result') {
      const result = data.result ?? {}
      if (typeof result.conversation_id === 'string') session = result.conversation_id
      final = typeof result.response === 'string' ? result.response : ''
      if (final) events.push({ kind: 'say', text: clip(final) })
      if (result.status && result.status !== 'SUCCESS') events.push({ kind: 'error', text: clip(String(result.error?.message ?? result.error ?? result.status)) })
      events.push({ kind: 'info', text: `finished after ${result.num_turns ?? '?'} turns` })
    } else if (data.event === 'error' || data.error) events.push({ kind: 'error', text: clip(String(data.error?.message ?? data.message ?? trimmed)) })
    return { events, final, session, tokens, usage }
  }
  if (format === 'grok') {
    // Grok Build's stream-json, as grok 1.0.106 writes it: like Claude Code's, but tool calls and thinking come on lines
    // of their own, and the tokens only in the result line
    let tokens, usage
    if (typeof data.session_id === 'string') session = data.session_id
    if (data.type === 'system' && data.subtype === 'init') events.push({ kind: 'info', text: `started${data.model ? ` on ${data.model}` : ''}` })
    else if (data.type === 'assistant') {
      for (const part of data.message?.content ?? []) if (part?.type === 'text' && part.text) events.push({ kind: 'say', text: clip(part.text) })
    } else if (data.type === 'thinking' && data.text) events.push({ kind: 'thinking', text: clip(data.text) })
    else if (data.type === 'tool_call') {
      const call = data.tool_call ?? {}, shell = call.shellToolCall, fn = call.function
      let input = shell ? shell.args?.command : fn?.arguments
      if (!shell) { try { input = JSON.parse(input) } catch { /* shown as text */ } }
      const name = shell ? 'shell' : fn?.name ?? 'tool'
      if (data.subtype === 'started') events.push({ kind: 'tool', text: toolLine(name, input), key: toolKey(name, input) })
      else if (data.subtype === 'completed') {
        const result = (shell ?? fn)?.result ?? {}, failed = Boolean(result.failure), body = result.failure ?? result.success ?? {}
        const inner = Object.values(body).find(value => value && typeof value === 'object' && typeof value.tool_output_for_prompt === 'string')
        // a command's exit code is added after trimming, so it is never cut
        const code = typeof body.exitCode === 'number' ? `\nExit code: ${body.exitCode}` : ''
        const text = typeof body.stdout === 'string' ? body.stdout : inner?.tool_output_for_prompt ?? (failed ? 'failed' : 'finished')
        events.push({ kind: failed ? 'error' : 'result', text: `${keepImportant(String(text), 1200)}${code}` })
      }
    } else if (data.type === 'result') {
      final = typeof data.result === 'string' ? data.result : ''
      if (data.is_error) events.push({ kind: 'error', text: clip(final || data.subtype || 'failed') })
      const use = data.usage
      if (use) {
        // inputTokens leaves out what was read from the cache; reasoning is paid for as output
        usage = { input: (use.inputTokens ?? 0) + (use.cacheWriteTokens ?? 0), cached: use.cacheReadTokens ?? 0, output: (use.outputTokens ?? 0) + (use.reasoningTokens ?? 0) }
        tokens = (use.inputTokens ?? 0) + (use.outputTokens ?? 0)
      }
      events.push({ kind: 'info', text: 'finished' })
    } else if (data.type === 'error') events.push({ kind: 'error', text: clip(String(data.message ?? data.error?.message ?? trimmed)) })
    return { events, final, session, tokens, usage }
  }
  if (format === 'dsh') {
    let tokens, usage
    if (data.type === 'session') session = data.sessionId
    else if (data.type === 'tool_call') events.push({ kind: 'tool', text: toolLine(data.tool, data.input), key: toolKey(data.tool, data.input) })
    else if (data.type === 'tool_result') events.push({ kind: data.status === 'completed' ? 'result' : 'error', text: keepImportant(blockText(data.result) || String(data.status), 1200) })
    else if (data.type === 'text' && data.text) events.push({ kind: 'say', text: clip(data.text) })
    else if (data.type === 'thinking' && data.text) events.push({ kind: 'thinking', text: clip(data.text) })
    else if (data.type === 'final') final = typeof data.text === 'string' ? data.text : ''
    else if (data.type === 'error') events.push({ kind: 'error', text: clip(data.message ?? trimmed) })
    else if (data.type === 'status' && data.phase === 'step_end' && data.usage) {
      const use = data.usage
      tokens = use.totalTokens
      const cached = use.cachedInputTokens ?? use.cacheReadTokens ?? use.cachedTokens ?? 0
      // DSH counts tokens read from the cache apart from the rest: total = input + cached + output (checked against
      // DSH 0.2.1). Should a version ever count them inside the input instead, the total tells, and they are taken out.
      // Tokens written to the cache are counted as fresh input (they cost at least that).
      const given = use.inputTokens ?? 0, out = use.outputTokens ?? 0, written = use.cacheWriteTokens ?? use.cacheCreationTokens ?? 0
      const inside = use.totalTokens !== undefined && use.totalTokens === given + out && given >= cached + written
      usage = { input: inside ? given - cached : given + written, cached, output: out }
    }
    else if (data.type === 'status' && data.phase === 'turn_end' && data.reason?.kind && data.reason.kind !== 'completed') events.push({ kind: 'error', text: `turn ended: ${data.reason.kind}` })
    return { events, final, session, tokens, usage }
  }
  return { events: [{ kind: 'say', text: clip(line) }] }
}

const price = value => Number(value) > 0 ? Number(value) : undefined
const now = () => new Date().toISOString()
const newId = () => `w-${randomBytes(4).toString('hex')}`

/** Every worker and the team list, kept in memory and saved under `stateDir`. */
const EXIT_GRACE_MS = 3000
/** When a process started, as the system tells it: lets a saved process number be told apart from a new program that was given the same number. */
export function startOf(pid) {
  if (!['number', 'string'].includes(typeof pid) || !/^[1-9]\d*$/.test(pid)) return undefined // not a process number: ps would complain about it on the terminal
  try { return readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ').pop().split(' ')[19] } catch { /* not Linux */ }
  try { return execFileSync('ps', ['-o', 'lstart=', '-p', String(pid)], { encoding: 'utf8', timeout: 3000 }).trim() || undefined } catch { return undefined }
}
/**
 * Signal a run's whole process group, and only that run's: the process number must be a real one above 1 (0, 1 and -1
 * would reach this program's own group, the system's first program, or everything), and a program holding it must
 * still be the one that was started, not a later program given the same number. When nobody holds the number any
 * more, a group still under it can only be what the run left behind (a number is not given out again while its group
 * has members), so that is signalled too; an empty group takes no signal. True when the signal was sent. `failed` is
 * told why the system refused the signal, for a caller that needs to tell "no such group" (ESRCH) from the rest.
 */
export function killGroup(pid, expectedStart, signal, failed) {
  if (!Number.isInteger(pid) || pid <= 1 || !expectedStart) return false
  const there = startOf(pid)
  if (there !== undefined && there !== expectedStart) return false
  try { process.kill(-pid, signal); return true } catch (error) { failed?.(error); return false }
}
const BOOT_ID = (() => { try { return readFileSync('/proc/sys/kernel/random/boot_id', 'utf8').trim() || undefined } catch { return undefined } })()

// A scratch folder is named after its run and nothing else: no slashes, no dots.
const SCRATCH_NAME = /^[A-Za-z0-9_-]+$/

const sameFlags = (left, right) => JSON.stringify(left ?? []) === JSON.stringify(right ?? [])
const movedTool = (before, cli) => Boolean(before?.cli && cli && before.cli !== cli)
const movedModel = (before, model) => Boolean(before) && (before.model || undefined) !== model
/** The extra flags an agent has after a change: those left exactly as they were go with the tool they were written for. */
const flagsAfter = (before, cli, flags) => movedTool(before, cli) && sameFlags(flags, before.extraArgs) ? undefined : flags

/**
 * One team member as a collective file keeps it: what the owner set, and nothing of the moment. A field is left out
 * unless it is named here, so a waiting switch (pendingSwitch), a pause or a count never travels with the team.
 */
export function portableMember({ name, role, reportsTo, cli, model, extraArgs, instructions, startStep, maxStep, stepUp, access, budgetUsd, maxRunsMonth, priceIn, priceCached, priceOut, noRules }) {
  return structuredClone({ name, role, reportsTo, cli, model, extraArgs, instructions, startStep, maxStep, stepUp, access, budgetUsd, maxRunsMonth, priceIn, priceCached, priceOut, noRules })
}

export class Crew {
  constructor({ stateDir = join(dshHome(), 'state', 'crew'), hiveDir = stateDir, maxRunning = 12, maxRunMinutes = 360, quietMinutes = 60, loopLimit = 40, log = () => {} } = {}) {
    this.stateDir = stateDir; this.hiveDir = hiveDir; this.maxRunning = maxRunning; this.log = log
    this.maxRunMinutes = maxRunMinutes // a run is stopped after this long, however busy it looks
    this.quietMinutes = quietMinutes // ... or after this long without a single line from it (0: never)
    // When on, every run gets a scratch folder of its own for temporary files, on the collective's own disk and not
    // in the system temporary folder, and the folder is removed when the run ends. Off until the owner turns it on.
    this.ownScratch = false
    this.loopLimit = loopLimit // ... or after this many commands in a row that it had only just run before (0: only warn)
    this.workers = new Map(); this.events = new Map(); this.children = new Map(); this.waiters = new Set()
    this.team = []
    this.killTimers = new Map()
    this.lastTools = new Map() // worker id → its last few commands, to notice one being repeated
    this.runners = [] // runner records this collective added, on top of the presets in runners.js
    this.tickets = new Map() // pass -> worker id: each running worker gets its own, good only while it runs
    this.url = undefined // set by the host once the web server address is known
    this.onFinish = undefined
    this.finishHooks = [] // each called with (worker, waited) when a worker ends
    this.renameHooks = [] // each called with (oldName, newName) when a team member is renamed
    this.teamChecks = [] // each called with the new team before it is saved; throws to refuse it
    this.forgetTimers = new Map() // worker id -> timer that drops a finished run's activity from memory
    mkdirSync(join(stateDir, 'logs'), { recursive: true })
    this.loadRunners()
    this.load()
    this.sweepScratch() // after loading, so a run that is still going keeps its folder
  }

  load() {
    const read = (file, fallback) => readJson(join(this.stateDir, file), fallback, this.log)
    this.team = read('team.json', [])
    for (const worker of read('workers.json', [])) {
      // A worker that was running when DSH stopped has nobody reading its output any more. If its program is still
      // alive it is stopped, so it cannot go on changing files and spending behind a task that says it was cut off.
      if (worker.status === 'running') {
        // Its own program, or, when that has gone, whatever it left running in its group; never a later program that
        // was given the same number (see killGroup).
        const sameBoot = !worker.bootId || !BOOT_ID || worker.bootId === BOOT_ID
        const kill = signal => killGroup(worker.pid, worker.pidStart, signal)
        if (sameBoot && kill('SIGTERM')) {
          setTimeout(() => kill('SIGKILL'), 4000).unref?.()
          this.log(`${worker.name} was still running from before the restart and was stopped`)
        }
        worker.status = 'lost'; worker.endedAt ??= now()
      }
      this.workers.set(worker.id, worker)
    }
    this.costPerRun()
  }
  /** Claude reports what its whole conversation has cost so far, not what one run cost. Runs saved before this was
   * known hold those running totals, and adding them up counted a long conversation many times over (a month of one
   * collective came to $36,207). Each such run keeps its total and is given only what it added. */
  costPerRun() {
    const byConversation = new Map()
    for (const worker of this.workers.values()) {
      if (worker.costTotal !== undefined || !worker.costUsd || !worker.sessionId || worker.usage) continue
      if (!byConversation.has(worker.sessionId)) byConversation.set(worker.sessionId, [])
      byConversation.get(worker.sessionId).push(worker)
    }
    for (const runs of byConversation.values()) {
      let before = 0
      for (const worker of runs.sort((a, b) => String(a.startedAt).localeCompare(String(b.startedAt)))) {
        worker.costTotal = worker.costUsd
        worker.costUsd = worker.costTotal >= before ? worker.costTotal - before : worker.costTotal
        before = worker.costTotal
      }
    }
  }
  /** What a conversation had cost by the end of its latest earlier run. */
  costSoFar(sessionId, except) {
    let latest
    for (const worker of this.workers.values()) {
      if (worker.id === except || worker.sessionId !== sessionId || worker.costTotal === undefined) continue
      if (!latest || String(worker.startedAt) > String(latest.startedAt)) latest = worker
    }
    return latest?.costTotal ?? 0
  }
  save() {
    if (this.sealed) return // close() has written for the last time: the files are not this crew's any more
    clearTimeout(this.saveTimer)
    this.saveTimer = setTimeout(() => this.saveInBackground(), 300)
    this.saveTimer.unref?.()
    if (!this.saveMaxTimer) {
      this.saveMaxTimer = setTimeout(() => this.saveInBackground(), 10_000)
      this.saveMaxTimer.unref?.()
    }
  }
  clearSaveTimers() {
    clearTimeout(this.saveTimer); this.saveTimer = undefined
    clearTimeout(this.saveMaxTimer); this.saveMaxTimer = undefined
  }
  /** The last 2000 runs, and every run of this month however many there are: budgets are counted from them. */
  runsToSave() {
    const all = [...this.workers.values()], month = now().slice(0, 7), kept = [], dropped = []
    // a run still under way is always kept, however old it is and however many came after it
    all.forEach((worker, index) => (worker.status === 'running' || index >= all.length - 2000 || worker.startedAt?.startsWith(month) ? kept : dropped).push(worker))
    return { kept, dropped }
  }
  /** A run whose record has just left workers.json also loses its own log, but only once the save is safely done. */
  dropRuns(dropped) {
    for (const worker of dropped) {
      if (worker.status === 'running') continue
      try { rmSync(join(this.stateDir, 'logs', `${worker.id}.ndjson`), { force: true }) } catch { /* the next save can try again */ }
      this.workers.delete(worker.id)
    }
  }
  /** What the timers do: the disk works while everything else carries on. */
  async saveInBackground() {
    this.clearSaveTimers()
    if (this.sealed) return
    if (this.saving) { this.saveAgain = true; return } // one at a time: the crew as it is when this one is done is written then
    this.saving = true; this.saveAgain = false
    try {
      const { kept, dropped } = this.runsToSave()
      // false: a saveNow() came in between, and has written and dropped what is right by now
      if (await writeJsonAsync(join(this.stateDir, 'workers.json'), kept) && await writeJsonAsync(join(this.stateDir, 'team.json'), this.team, 1)) this.dropRuns(dropped)
    } catch (error) { this.log(`could not save crew state: ${error}`) }
    this.saving = false
    if (this.saveAgain) this.saveInBackground()
  }
  /** At once: the files are on disk when this returns, and a background save still under way will not replace them. */
  saveNow() {
    this.clearSaveTimers(); this.saveAgain = false
    if (this.sealed) return
    const { kept, dropped } = this.runsToSave()
    try {
      writeJson(join(this.stateDir, 'workers.json'), kept)
      writeJson(join(this.stateDir, 'team.json'), this.team, 1)
      this.dropRuns(dropped)
    }
    catch (error) { this.log(`could not save crew state: ${error}`) }
  }

  // ---- team (the standing positions: who exists and who they report to)
  setTeam(list) {
    if (!Array.isArray(list)) throw new Error('The team is a list')
    const names = new Set()
    const switched = this.switched = [] // names of agents whose tool or model changed in this save; the board forgets their old sessions
    const renames = [] // { from, to }: a member saved with `was` set to its old name keeps its tasks, spend and rules
    const team = list.map(entry => {
      const name = String(entry?.name ?? '').trim()
      if (!name) throw new Error('Every team member needs a name')
      if (names.has(name.toLowerCase())) throw new Error(`Two team members are called ${name}`)
      names.add(name.toLowerCase())
      const text = key => { const value = String(entry[key] ?? '').trim(); return value || undefined }
      const old = this.member(text('was'))
      if (old && old.name !== name) renames.push({ from: old.name, to: name })
      // a name another agent still holds cannot be taken in the same save: the two agents' tasks and spend would run together
      if (old && old.name !== name && this.member(name) && this.member(name).name !== old.name) throw new Error(`${this.member(name).name} is still another agent's name. Rename or remove that agent first, save, then rename ${old.name}.`)
      // An agent moved to another tool starts clean there: extra flags written for the old tool mean nothing to the new one
      // and would stop it at once, so flags left exactly as they were are dropped. Flags changed in the same save are kept.
      const before = old ?? this.member(name)
      const given = Array.isArray(entry.extraArgs) ? entry.extraArgs.map(String).filter(Boolean) : text('extraArgs')?.split(/\s+/)
      const flags = flagsAfter(before, text('cli'), given)
      if (movedTool(before, text('cli')) || movedModel(before, text('model'))) switched.push(name)
      // A switch still waiting for a run to end is the server's own note. entry.pendingSwitch is never read, whether the
      // entry came from the page, a saved collective file or anywhere else, so a new agent starts with none. The server's
      // own note stays, unless this save changes what the agent runs on: then the save is the switch.
      const sameRun = (before?.cli || undefined) === text('cli') && (before?.model || undefined) === text('model') && sameFlags(before?.extraArgs, flags)
      return { name, role: text('role'), reportsTo: text('reportsTo'), cli: text('cli'), model: text('model'),
        extraArgs: flags, pendingSwitch: sameRun ? before?.pendingSwitch : undefined,
        // What the owner allows this agent to do without asking: unset is the tool's own default (see ACCESS in runners.js)
        access: ['routine', 'full'].includes(text('access')) ? text('access') : undefined,
        instructions: text('instructions'),
        startStep: Number.isInteger(Number(entry.startStep)) && Number(entry.startStep) >= 0 ? Math.floor(Number(entry.startStep)) : 0,
        maxStep: entry.maxStep !== undefined && entry.maxStep !== null && entry.maxStep !== '' && Number.isInteger(Number(entry.maxStep)) && Number(entry.maxStep) >= 0 ? Math.floor(Number(entry.maxStep)) : undefined,
        escalationCount: Number.isInteger(Number(before?.escalationCount ?? entry.escalationCount)) && Number(before?.escalationCount ?? entry.escalationCount) > 0 ? Math.floor(Number(before?.escalationCount ?? entry.escalationCount)) : 0,
        // Old lists stay readable, but never provide escalation without a current shared ladder.
        stepUp: (Array.isArray(entry.stepUp) ? entry.stepUp : []).map(step => ({ cli: String(step?.cli ?? '').trim(), model: String(step?.model ?? '').trim() || undefined,
          extraArgs: Array.isArray(step?.extraArgs) ? step.extraArgs.map(String).filter(Boolean) : String(step?.extraArgs ?? '').trim() ? String(step.extraArgs).trim().split(/\s+/) : undefined })).filter(step => step.cli).slice(0, 5),
        budgetUsd: Number(entry.budgetUsd) > 0 ? Number(entry.budgetUsd) : undefined,
        // for tools that report no cost: the most runs it may start in a calendar month
        maxRunsMonth: Number(entry.maxRunsMonth) > 0 ? Math.floor(Number(entry.maxRunsMonth)) : undefined,
        // what its model costs, in $ per million tokens; used when the CLI reports tokens but no price
        priceIn: price(entry.priceIn), priceCached: price(entry.priceCached), priceOut: price(entry.priceOut),
        noRules: entry.noRules === true || undefined, // true = this agent is not asked to propose rules
        paused: entry.paused === true || undefined, pausedWhy: entry.paused === true ? text('pausedWhy') : undefined }
    })
    for (const check of this.teamChecks) check(list.map(entry => ({ name: String(entry?.name ?? '').trim(), was: entry?.was, reportsTo: entry?.reportsTo })))
    // whoever reported to the old name now reports to the new one
    for (const { from, to } of renames) for (const member of team) if (member.reportsTo?.toLowerCase() === from.toLowerCase()) member.reportsTo = to
    for (const member of team) {
      const seen = new Set([member.name.toLowerCase()])
      for (let boss = member.reportsTo; boss; ) {
        const next = team.find(other => other.name.toLowerCase() === boss.toLowerCase())
        if (!next) break // reporting to the lead, or to someone not on the list, is allowed
        if (seen.has(next.name.toLowerCase())) throw new Error(`${member.name} ends up reporting to themself`)
        seen.add(next.name.toLowerCase()); boss = next.reportsTo
      }
    }
    this.team = team
    for (const { from, to } of renames) {
      for (const worker of this.workers.values()) { if (worker.member === from) worker.member = to; if (worker.actsFor === from) worker.actsFor = to } // its runs and its helpers' runs, and so its spend, stay with it
      try { renamePlaybook(this.stateDir, from, to) } catch (error) { this.log(`could not move the rules of ${from}: ${error}`) }
      for (const hook of this.renameHooks) { try { hook(from, to) } catch (error) { this.log(`rename hook failed: ${error}`) } }
    }
    this.saveNow()
    return team
  }
  /** Put an agent on another tool or model now. Says whether either changed. Flags not given stay, unless the tool changes. */
  switchMember(member, { cli, model, extraArgs }) {
    const changed = member.cli !== cli || (member.model || undefined) !== model
    member.extraArgs = flagsAfter(member, cli, extraArgs ?? member.extraArgs)
    member.cli = cli; member.model = model
    delete member.pendingSwitch
    this.saveNow()
    return changed
  }
  member(name) { return name ? this.team.find(entry => entry.name.toLowerCase() === String(name).toLowerCase()) : undefined }

  // ---- the CLIs this collective can run agents on: the presets, plus any runner it added itself
  runnerIds() { return runnerIds(this.runners) }
  runnerList() { return runnerIds(this.runners).map(id => { const runner = runnerFor(id, this.runners); return { id, label: runner?.label ?? id, note: runner?.note, access: Object.keys(runner?.access ?? {}), lists: Boolean(runner?.models), found: onPath(runner?.bin) } }) } // found: its program is on this computer
  /** The models a tool says it has, asked from the tool now. */
  modelsOf(id) { return listModels(runnerFor(id, this.runners)) }
  loadRunners() {
    try {
      const saved = JSON.parse(readFileSync(join(this.stateDir, 'runners.json'), 'utf8'))
      if (Array.isArray(saved)) for (const entry of saved) { try { const runner = normalizeRunner(entry); if (presetIds().includes(runner.id)) { this.log(`a saved tool called "${runner.id}" was left out: that is the name of a built-in tool`); continue } this.runners.push(runner) } catch { /* a broken saved runner is skipped, not fatal */ } }
    } catch { /* none saved yet */ }
  }
  saveRunners() {
    try { const path = join(this.stateDir, 'runners.json'); writeFileSync(`${path}.tmp`, JSON.stringify(this.runners, null, 1)); renameSync(`${path}.tmp`, path) }
    catch (error) { this.log(`could not save the runners: ${error}`) }
  }
  addRunner(entry) {
    const runner = normalizeRunner(entry)
    // a tool of your own cannot take the name of a built-in one: agents set to run on that name would quietly run something else
    if (presetIds().some(id => id.toLowerCase() === String(runner.id).toLowerCase())) throw new Error(`"${runner.id}" is the name of a built-in tool. Give yours another name.`)
    const at = this.runners.findIndex(other => other.id === runner.id)
    if (at >= 0) this.runners[at] = runner; else this.runners.push(runner)
    this.saveRunners()
    return runner
  }

  // ---- what each agent learned from the owner's corrections, and what is waiting for a decision
  rulesOf(name) { return playbookView(this.stateDir, String(name ?? '')) }
  proposeRule(name, input) {
    if (!this.member(name)) throw new Error(`Nobody called ${name} is on the team, so there is nobody to propose a rule for`)
    return propose(this.stateDir, name, input)
  }
  adoptRule(name, version, options) { return adopt(this.stateDir, name, version, options ?? {}) }
  rejectRule(name, version, lesson) { return reject(this.stateDir, name, version, lesson) }
  ruleSummary() {
    return this.team.map(member => {
      const view = playbookView(this.stateDir, member.name)
      return { name: member.name, sections: view.sections.length, chars: view.totalChars, waiting: view.proposalCount, proposals: view.proposals,
        adopted: view.sections.length ? playbookFor(this.stateDir, member.name).adoptedSections().map(section => ({ id: section.id, title: section.title, text: section.text })) : [] }
    })
  }

  // ---- reading
  get(id) { return this.workers.get(id) }
  list() { return [...this.workers.values()] }
  running() { return this.list().filter(worker => worker.status === 'running') }
  eventsOf(id, after = 0) {
    let events = this.events.get(id)
    if (!events) {
      events = []
      const file = join(this.stateDir, 'logs', `${id}.ndjson`)
      if (existsSync(file)) {
        const tailBytes = 4 * 1024 * 1024
        let raw = ''
        const size = statSync(file).size
        if (size <= tailBytes) raw = readFileSync(file, 'utf8')
        else {
          const fd = openSync(file, 'r')
          try {
            const buf = Buffer.allocUnsafe(tailBytes)
            const got = readSync(fd, buf, 0, tailBytes, size - tailBytes)
            raw = buf.toString('utf8', 0, got)
            const firstNl = raw.indexOf('\n')
            if (firstNl >= 0) raw = raw.slice(firstNl + 1)
          } finally { closeSync(fd) }
        }
        for (const line of raw.split('\n').slice(-MAX_EVENTS)) { try { if (line) events.push(JSON.parse(line)) } catch { /* torn line */ } }
      }
      this.events.set(id, events)
    }
    // A finished run's activity is read from its log when someone looks, and dropped again a while after the last look.
    if (this.workers.get(id)?.status !== 'running') this.forgetLater(id)
    return events.filter(event => event.n > after)
  }
  forgetLater(id) {
    clearTimeout(this.forgetTimers.get(id))
    const timer = setTimeout(() => { this.forgetTimers.delete(id); if (this.workers.get(id)?.status !== 'running') this.events.delete(id) }, KEEP_EVENTS_MS)
    timer.unref?.()
    this.forgetTimers.set(id, timer)
  }
  /** True when no more workers may start until one ends. */
  full() { return this.running().length >= this.maxRunning }
  /** True when worker `id` is `top` itself or was started, directly or further down, by it. */
  isUnder(id, top) {
    for (let at = this.get(id), hops = 0; at && hops < 100; at = at.parent?.kind === 'worker' ? this.get(at.parent.id) : undefined, hops++) if (at.id === top) return true
    return false
  }
  childrenOf(parent) { return this.list().filter(worker => worker.parent.kind === parent.kind && worker.parent.id === parent.id) }

  // ---- starting
  /**
   * Start one worker. `from` is who asked: { kind: 'session' | 'worker', id }.
   * Either `cli` + `prompt` (a known CLI, run so its work can be followed), or `command` (any shell command).
   */
  start(request, from) {
    if (this.closed) throw new Error('This collective is closed; nothing starts in it any more')
    const member = this.member(request.as)
    if (request.as && !member) throw new Error(`Nobody called ${request.as} is on the team. Team: ${this.team.map(entry => entry.name).join(', ') || '(empty)'}`)
    // A step chosen by the board must come from its current ladder. Old per-agent lists are records, not permission to escalate.
    const ladder = Array.isArray(request.ladder) ? request.ladder : []
    const sameStep = (left, right) => left && right && left.cli === right.cli && String(left.model ?? '') === String(right.model ?? '')
    const step = member && request.step ? ladder.find(entry => sameStep(entry, request.step)) : undefined
    if (request.step && !step) throw new Error('That step is not on the ladder chosen for this agent')
    const cliName = request.cli ?? step?.cli ?? member?.cli
    if (!request.command) {
      if (!cliName) throw new Error('Say which CLI to use (the Runs on list), or pass a full shell command')
      if (!request.prompt) throw new Error('A worker needs a prompt')
    }
    const base = (request.name ?? member?.name ?? cliName ?? 'worker').trim()
    // A run may not take a name that would make its words look like the owner's, the board's, or another agent's.
    if (/^(you|board|owner)$/i.test(base) || /^(session|routine):/i.test(base)) throw new Error(`"${base}" is not a name a run can have`)
    // "Boss #2" is how a second run of Boss itself is shown: a helper may not look like one
    const twin = /^(.*\S)\s+#\d+$/.exec(base)
    if (from.kind === 'worker' && !member && twin && this.member(twin[1])) throw new Error(`"${base}" looks like a run of ${this.member(twin[1]).name}; give the helper another name`)
    if (from.kind === 'worker' && this.member(base) && this.member(base).name !== member?.name) throw new Error(`${this.member(base).name} is an agent on the team; a helper cannot take its name`)
    // Only a request that is sound in itself is told to wait for a place: a wrong name is refused the same way however busy the collective is.
    if (this.running().length >= this.maxRunning) throw new Error(`${this.maxRunning} workers are already running; wait for one or stop one`)
    // Flags belong to a tool, not to the task. A different tool never inherits the agent's old flags.
    const own = (step ? step.cli === member?.cli ? step.extraArgs ?? member?.extraArgs : [] : member?.extraArgs) ?? []
    const boss = this.resolveBoss(request.reports_to ?? member?.reportsTo, from)
    const root = boss.kind === 'session' ? boss.id : this.get(boss.id)?.root ?? (from.kind === 'worker' ? this.get(from.id)?.root : from.id)
    const model = request.model ?? (step ? step.model : member?.model)
    let argv, format = 'plain', shown, buildLater, runner
    if (request.command) {
      argv = ['bash', '--noprofile', '--norc', '-c', request.command]; shown = request.command // no profile files: they can change folder, print into the result, or hang
    } else {
      runner = runnerFor(cliName, this.runners)
        ?? { id: cliName, label: cliName, bin: cliName, argv: ['-p', '{prompt}', '--model', '{model}', '{extra}'], stream: 'plain', parse: 'plain', streamFlags: [], env: {}, needs: [] }
      const build = ownScratch => {
        const words = typeof request.prompt === 'function' ? request.prompt(ownScratch) : request.prompt
        // What this agent learned from the owner's corrections goes first, then how it was told to work.
        const learned = member ? playbookBlock(this.stateDir, member.name) : ''
        const prompt = [learned, member?.instructions, words, member && !member.noRules ? RULE_HINT : ''].filter(Boolean).join('\n\n')
        // the owner's access choice for this agent, in the words this tool understands; a tool without that level gets nothing added
        // an agent's own choice; a run that is nobody on the team (the Queen) brings the owner's choice for it
        // Unset, an agent working in its own copy of the project gets routine access: the copy is its own to change, and a
        // collective has nobody to approve each edit or build (every one was refused, and the work stalled).
        // A helper never has more than whoever started it: full access is lowered to the starter's own level (accessCap).
        const chosen = member ? member.access : request.access
        const level = (request.accessCap && chosen === 'full' ? request.accessCap === 'routine' ? 'routine' : undefined : chosen) ?? (request.inCopy ? 'routine' : undefined)
        const allowed = level ? runner.access?.[level] ?? [] : []
        const extra = [...allowed, ...own, ...request.extra_args ?? []]
        // Any command works as a last resort: `<bin> -p <prompt>`, shown as plain text.
        if (cliName === 'dsh') {
          argv = ['dsh', '--profile', 'headless', '--patch', dshPatch(this.stateDir, model), ...dshAccessFlags(level), '--json',
            ...request.resume ? ['--session-id', request.resume] : [], ...own, ...(request.extra_args ?? []).map(String), '--', prompt] // `--`: a prompt that starts with a dash is still the prompt
          format = 'dsh'
        } else {
          argv = commandFor(runner, { prompt, model, resume: request.resume, extra })
          format = runner.stream === 'ndjson' ? runner.parse : 'plain'
        }
        shown = words
      }
      if (typeof request.prompt === 'function') buildLater = build
      else build()
    }
    const sameName = name => this.list().filter(worker => worker.root === root && worker.name.replace(/ #\d+$/, '') === name).length
    const starter = from.kind === 'worker' ? this.get(from.id) : undefined
    const worker = {
      id: newId(), name: sameName(base) ? `${base} #${sameName(base) + 1}` : base,
      role: request.role ?? member?.role, member: member?.name,
      // the team member this run answers for: itself, or the agent whose run started it. A helper has its starter's rights and no more.
      actsFor: member?.name ?? starter?.member ?? starter?.actsFor,
      cli: request.command ? 'shell' : cliName, model, stepped: step ? true : undefined,
      task: clip(shown, 20000), cwd: request.cwd || process.cwd(), parent: boss, startedBy: from, root,
      taskId: request.taskId, costUsd: undefined, sessionId: undefined,
      status: 'running', startedAt: now(), lastAt: now(), lastLine: '', result: undefined, count: 0,
    }
    this.workers.set(worker.id, worker); this.events.set(worker.id, [])
    // An ordinary worker's own pass for the `crew` command: it speaks only as itself, and the pass stops when it ends.
    // Queen runs have no pass or team identity. (Called a ticket, not a token: DSH removes anything named *TOKEN*.)
    const queen = from.kind === 'board' && (from.id === 'queen' || from.id === 'queen-builder')
    const ticket = queen ? undefined : randomBytes(24).toString('hex')
    if (ticket) this.tickets.set(ticket, worker.id)
    const env = { ...workerEnv(runner?.id === 'dsh' ? dshKeyNames() : []), ...runner?.env, ...request.env, CREW_URL: this.url ?? '', CREW_TICKET: ticket, CREW_WORKER_ID: worker.id,
      PATH: `${BIN_DIR}:${process.env.PATH ?? ''}` }
    if (queen) for (const name of ['CREW_TICKET', 'CREW_WORKER_ID', 'CREW_AGENT', 'CREW_TASK_ID']) delete env[name]
    delete env.CREW_SCRATCH // never another run's folder, handed down from whatever started DSH
    if (this.ownScratch) {
      try {
        const root = this.scratchRoot(true)
        if (!root || !SCRATCH_NAME.test(worker.id)) throw new Error('the scratch folder is not a plain folder inside the collective\'s own state')
        const scratch = join(root, worker.id)
        mkdirSync(scratch, { mode: 0o700 })
        worker.scratch = scratch
        for (const name of ['TMPDIR', 'TMP', 'TEMP', 'CREW_SCRATCH']) env[name] = scratch
      } catch (error) { this.log(`${worker.id}: no scratch folder: ${error.message ?? error}`) } // it runs with the usual temporary folder
    }
    buildLater?.(Boolean(worker.scratch && env.CREW_SCRATCH === worker.scratch))
    worker.task = clip(shown, 1000)
    let child
    try { child = spawn(argv[0], argv.slice(1), { cwd: worker.cwd, env, stdio: ['ignore', 'pipe', 'pipe'], detached: true }) }
    catch (error) { this.finish(worker, 'failed', { error: String(error) }); return worker }
    worker.pid = child.pid; worker.pidStart = startOf(child.pid); if (BOOT_ID) worker.bootId = BOOT_ID
    this.children.set(worker.id, child)
    // A plain run's output, for its result: the first 400,000 characters, then only the lines that matter (at most 500
    // that mention a problem) and a rolling last 200, so the end of a long build, where the error is, is never lost.
    let final, tooLong, plain = '', past = 0
    const later = [], lastLines = []
    const keepPlain = whole => {
      // no single line is kept at more than a few thousand characters: a tool that prints megabytes without a line
      // break must not fill the memory of DSH and take every other run down with it
      // (while the first part of the result is filling up, lines are kept whole: a long line of data must stay readable;
      // what arrives is already capped where it is read)
      if (plain.length < 400000) { plain += `${whole}\n`; return }
      const line = whole.length > 6000 ? `${whole.slice(0, 2000)} … ${(whole.length - 6000).toLocaleString('en')} characters left out … ${whole.slice(-4000)}` : whole
      past++
      const entry = { at: past, line }
      lastLines.push(entry); if (lastLines.length > 200) lastLines.shift()
      if (later.length < 500 && IMPORTANT.test(line.slice(0, 2000))) later.push(entry)
    }
    const plainText = () => {
      if (!past) return plain.trim()
      const kept = [...new Map([...later, ...lastLines].map(entry => [entry.at, entry])).values()].sort((a, b) => a.at - b.at)
      const out = []
      let last = 0
      for (const entry of kept) { if (entry.at > last + 1) out.push(LEFT_OUT(entry.at - last - 1)); out.push(entry.line); last = entry.at }
      return `${plain}${out.join('\n')}`.trim()
    }
    const feed = (stream, kind) => {
      // A line that is still coming in is not allowed to grow without end: past the limit only its start and its
      // latest part are held, with a note of how much went by. (Lines of a tool that speaks in data records are
      // given far more room, since a record that is cut cannot be read at all.)
      const records = format !== 'plain' && kind !== 'error'
      const most = records ? MAX_RECORD : 100000
      let rest = '', gone = 0
      const whole = line => gone ? `${line.slice(0, 2000)} … ${gone.toLocaleString('en')} characters left out … ${line.slice(2000)}` : line
      stream.setEncoding('utf8')
      stream.on('data', chunk => {
        const lines = (rest + chunk).split('\n')
        if (records) {
          for (const line of lines.slice(0, -1)) { if (gone + line.length > most) overlong(gone + line.length); else take(line, kind); gone = 0 }
          rest = lines.at(-1)
          if (rest.length > most) { gone += rest.length; rest = '' } // it will not be read, so only its length is kept
          return
        }
        const first = whole(lines[0]); if (lines.length > 1) gone = 0
        rest = lines.pop() ?? ''
        if (lines.length) { take(first, kind); for (const line of lines.slice(1)) take(line.length > most ? `${line.slice(0, 2000)} … ${(line.length - 6000).toLocaleString('en')} characters left out … ${line.slice(-4000)}` : line, kind) }
        if (rest.length > most) { gone += rest.length - 6000; rest = rest.slice(0, 2000) + rest.slice(-4000) }
      })
      const flush = () => { if (records && gone + rest.length > most) { overlong(gone + rest.length); rest = ''; gone = 0 } else if (rest) { const last = whole(rest); rest = ''; gone = 0; take(last, kind) } }
      stream.on('end', flush)
      return flush
    }
    // A data record cut short cannot be read, and it may have been the answer: the run fails and says why, and an
    // earlier message is not passed off as its result.
    const overlong = length => {
      final = undefined
      tooLong = `A line of its output was too long to read (${length.toLocaleString('en')} characters; at most ${MAX_RECORD.toLocaleString('en')} are read), so its result may be lost.`
      this.add(worker, { kind: 'error', text: tooLong })
    }
    // A worker's output must never be able to take DSH down, whatever it prints.
    const take = (line, kind) => { try { read(line, kind) } catch (error) { this.log(`could not read a line from ${worker.name}: ${error}`) } }
    const read = (line, kind) => {
      // What a CLI prints on its error channel is often just side output (Kimi echoes tool output there), so it is shown quietly.
      if (kind === 'error') { if (line.trim()) this.add(worker, { kind: 'note', text: clip(line) }); return }
      const got = readLine(format, line)
      if (got.final !== undefined) final = typeof got.final === 'string' ? capBytes(got.final) : got.final // held until the run ends
      if (got.session) worker.sessionId = got.session
      if (got.cost !== undefined) {
        // the tool's figure is the whole conversation's so far: a resumed run is charged only what it added
        worker.costTotal = got.cost
        const before = request.resume ? this.costSoFar(request.resume, worker.id) : 0
        worker.costUsd = got.cost >= before ? got.cost - before : got.cost
      }
      if (got.tokens) worker.tokens = (worker.tokens ?? 0) + got.tokens
      if (got.usage) {
        const used = worker.usage ??= { input: 0, cached: 0, output: 0 }
        for (const key of ['input', 'cached', 'output']) used[key] += got.usage[key]
        // a helper is priced as the agent it works for; an escalated run uses that step's Models-page prices, and an
        // ordinary run falls back to the Models page when the agent itself has no explicit per-agent prices set
        const member = this.member(worker.member ?? worker.actsFor)
        const hasMemberPrice = Boolean(member && (member.priceIn || member.priceCached || member.priceOut))
        const rates = (worker.stepped && this.pricesOf?.(worker.cli, worker.model))
          || (hasMemberPrice ? member : this.pricesOf?.(worker.cli, worker.model))
        if (rates && (rates.priceIn || rates.priceCached || rates.priceOut)) {
          worker.costUsd = (used.input * (rates.priceIn ?? 0) + used.cached * (rates.priceCached ?? rates.priceIn ?? 0) + used.output * (rates.priceOut ?? 0)) / 1e6
        }
      }
      if (format === 'plain') keepPlain(line)
      for (const event of got.events) this.add(worker, event)
    }
    const flushes = [feed(child.stdout, 'out'), feed(child.stderr, 'error')]
    child.on('error', error => { this.add(worker, { kind: 'error', text: String(error.message ?? error) }); this.finish(worker, 'failed', { exitCode: null }) })
    const ended = (code, signal) => {
      if (worker.status !== 'running') return
      const result = final ?? (format === 'plain' ? plainText() : tooLong)
      // a shell command always says how it ended, after any trimming, so the exit code is never cut
      const after = request.command ? (code !== null && code !== undefined ? `Exit code: ${code}` : `Stopped before it finished (signal ${signal ?? 'unknown'}).`) : undefined
      try { this.finish(worker, worker.stopping ? 'stopped' : code === 0 && !tooLong ? 'done' : 'failed', { exitCode: code, signal, result, after, error: tooLong && code === 0 && !worker.stopping ? 'failed: not all of its output could be read' : undefined }) }
      catch (error) { this.log(`could not close ${worker.name}'s run cleanly: ${error}`); worker.status = 'failed'; worker.endedAt ??= new Date().toISOString() }
    }
    child.on('close', ended)
    // The program itself has ended, but something it left behind may still hold its output open (a background
    // command, say). Give the last lines a moment to arrive, then clear up what is left and call the run over.
    child.on('exit', (code, signal) => {
      const timer = setTimeout(() => {
        if (worker.status !== 'running') return
        killGroup(worker.pid, worker.pidStart, 'SIGTERM')
        for (const flush of flushes) flush() // a last line with no line end still counts
        try { child.stdout.destroy(); child.stderr.destroy() } catch { /* already closed */ }
        ended(code, signal)
      }, EXIT_GRACE_MS)
      timer.unref?.()
    })
    this.add(worker, { kind: 'info', text: `${worker.name} started (${worker.cli}${model ? `, ${model}` : ''}) in ${worker.cwd}` })
    this.saveNow() // at once: a crash in the next moment must still find the program's number on disk
    return worker
  }
  /** Who a new worker reports to: a named worker or team position if it is running under the same lead, else whoever asked. */
  resolveBoss(name, from) {
    if (!name) return from
    const root = from.kind === 'worker' ? this.get(from.id)?.root : from.id
    const wanted = String(name).toLowerCase()
    const candidates = this.list().filter(worker => worker.root === root
      && (worker.id === name || worker.name.toLowerCase() === wanted || worker.member?.toLowerCase() === wanted))
    const boss = candidates.filter(worker => worker.status === 'running').at(-1) ?? candidates.at(-1)
    return boss ? { kind: 'worker', id: boss.id } : from
  }
  add(worker, event) {
    const events = this.events.get(worker.id) ?? []
    const stored = { n: ++worker.count, at: now(), ...event }; delete stored.key // the key is for telling commands apart here, not for the record
    // one runaway event must not fill the memory or hold up every write of the log; an ordinary one is kept as it is
    // (everything below reads the held text, so nothing longer is kept for telling commands apart either)
    if (typeof event.text === 'string') stored.text = capBytes(event.text, MAX_EVENT_BYTES)
    events.push(stored); if (events.length > MAX_EVENTS) events.splice(0, events.length - MAX_EVENTS)
    this.events.set(worker.id, events)
    worker.lastAt = stored.at
    // What it is in the middle of, so the page can tell working from waiting from circling:
    // a command it started and has no answer to yet, or its own thinking since the last answer.
    if (worker.status !== 'running') { /* its last words: nothing is in progress any more */ }
    else if (event.kind === 'tool') {
      worker.phase = 'command'; worker.phaseAt = stored.at; worker.steps = (worker.steps ?? 0) + 1
      // Going round in circles: the same commands coming round again in the same order (one command over and over,
      // or up to 24 taking turns), each exactly as before, and each getting the same answer as last time. A command
      // that is new, or an answer that differs from the last one to that command (a build that has moved on, a test
      // that now fails elsewhere), is progress and ends the count. Commands are compared in full, not as shown.
      const seen = this.lastTools.get(worker.id) ?? { keys: [], runs: [], answers: new Map(), shown: [] }
      const key = event.key ?? String(stored.text)
      for (let period = 1; period <= 24; period++) seen.runs[period] = seen.keys.at(-period) === key ? (seen.runs[period] ?? 0) + 1 : 0
      seen.keys.push(key); if (seen.keys.length > 24) seen.keys.shift()
      seen.last = key
      worker.circling = Math.max(0, ...seen.runs.slice(1))
      const text = String(stored.text).replace(/\s+/g, ' ').trim()
      seen.shown.push(text); if (seen.shown.length > 12) seen.shown.shift()
      this.lastTools.set(worker.id, seen)
      const same = seen.shown.filter(entry => entry === text).length
      if (same >= 3) worker.same = same; else delete worker.same
      if (this.loopLimit > 0 && worker.circling >= this.loopLimit && !worker.stopping && !worker.stopWhy) {
        worker.stopWhy = `it was going round in circles: the same commands ${worker.circling} times over, with the same answers`
        worker.looped = true
        this.add(worker, { kind: 'error', text: `stopped because ${worker.stopWhy}` })
        try { this.stop(worker.id) } catch (error) { this.log(`could not stop ${worker.id}: ${error}`) }
      }
    } else if (event.kind === 'result' && this.lastTools.get(worker.id)?.last) {
      // the answer to its last command: a different one than that command got before means things are moving
      const seen = this.lastTools.get(worker.id), answer = createHash('sha1').update(String(stored.text)).digest('base64url').slice(0, 16)
      if (seen.answers.has(seen.last) && seen.answers.get(seen.last) !== answer) { seen.runs = []; worker.circling = 0 }
      seen.answers.set(seen.last, answer); if (seen.answers.size > 60) seen.answers.delete(seen.answers.keys().next().value)
      if (worker.phase !== 'thinking') { worker.phase = 'thinking'; worker.phaseAt = stored.at }
    } else if (event.kind === 'result' || event.kind === 'say' || event.kind === 'error') { if (worker.phase !== 'thinking') { worker.phase = 'thinking'; worker.phaseAt = stored.at } }
    if (event.kind !== 'info' && event.kind !== 'note' && event.kind !== 'thinking') worker.lastLine = clip(stored.text.split('\n').find(line => line.trim()) ?? '', 160)
    try { appendFileSync(join(this.stateDir, 'logs', `${worker.id}.ndjson`), `${JSON.stringify(stored)}\n`) } catch { /* the page still has it in memory */ }
  }
  /** `after` is added to the result once it is trimmed, so it is never cut (a shell command's exit code). */
  finish(worker, status, { exitCode, signal, result, error, after } = {}) {
    if (worker.status !== 'running') return
    const group = worker.pid, groupStart = worker.pidStart
    worker.status = status; worker.endedAt = now(); worker.exitCode = exitCode ?? undefined
    // whatever the run left behind in its group (a background command, a child that ignored the first signal) goes too
    // ... unless the system says there is no such group any more (ESRCH): then nothing is left to look up again later
    if (group) {
      let gone = false
      const kill = (sig, failed) => killGroup(group, groupStart, sig, failed)
      kill('SIGTERM', error => { gone = error?.code === 'ESRCH' })
      if (!gone) setTimeout(() => kill('SIGKILL'), 3000).unref?.()
    }
    delete worker.pid; delete worker.pidStart; delete worker.bootId
    delete worker.phase; delete worker.phaseAt; delete worker.same; delete worker.circling; this.lastTools.delete(worker.id)
    if (result === undefined) worker.result = after
    else {
      // never more than 8 MB, cut with a note, before any trimming: a runaway result is not split line by line
      const text = capBytes(typeof result === 'string' ? result : JSON.stringify(result) ?? '', MAX_OUTPUT_BYTES)
      const kept = keepImportant(text, 60000)
      const logged = kept !== text && after ? "The run's recorded activity is still there to look at." : ''
      worker.result = [kept, logged, after].filter(Boolean).join('\n')
    }
    delete worker.stopping
    clearTimeout(this.killTimers.get(worker.id)); this.killTimers.delete(worker.id)
    this.children.delete(worker.id)
    for (const [ticket, id] of this.tickets) if (id === worker.id) this.tickets.delete(ticket) // its pass is no good any more
    if (worker.scratch) {
      // Removed once nothing of the run is left alive: a child that is still being stopped could otherwise put files
      // back. Three looks, four seconds apart (the hard stop comes after three), then it is removed regardless.
      const name = worker.id
      const alive = () => killGroup(group, groupStart, 0)
      const go = left => { if (left > 0 && group && alive()) { const timer = setTimeout(() => go(left - 1), 4000); timer.unref?.() } else this.removeScratch(name) }
      go(3)
      delete worker.scratch
    }
    this.add(worker, { kind: status === 'done' ? 'info' : 'error',
      text: error ?? (status === 'done' ? 'finished' : status === 'stopped' ? 'stopped' : `ended with ${signal ? `signal ${signal}` : `exit code ${exitCode}`}`) })
    this.save() // not at once: a rewrite of every run on every finish holds everything up, and close() writes the last word
    this.forgetLater(worker.id)
    let waited = false
    for (const waiter of [...this.waiters]) if (waiter.ids.has(worker.id)) { waited = true; waiter.wake() }
    for (const hook of [this.onFinish, ...this.finishHooks]) { try { hook?.(worker, waited) } catch (cause) { this.log(`finish hook failed: ${cause}`) } }
  }

  // ---- stopping and waiting
  /** Stop a worker and everything under it. */
  stop(id) {
    const worker = this.get(id)
    if (!worker) throw new Error(`No worker ${id}`)
    for (const child of this.childrenOf({ kind: 'worker', id })) if (child.status === 'running') this.stop(child.id)
    if (worker.status !== 'running' || worker.stopping) return worker // already on its way out
    worker.stopping = true
    for (const [ticket, held] of this.tickets) if (held === id) this.tickets.delete(ticket) // from now on it may not touch the board or start helpers
    const pid = worker.pid, pidStart = worker.pidStart
    const kill = signal => { if (!killGroup(pid, pidStart, signal)) { try { this.children.get(id)?.kill(signal) } catch { /* already gone */ } } }
    kill('SIGTERM')
    const hard = setTimeout(() => { this.killTimers.delete(id); if (worker.status === 'running') kill('SIGKILL') }, 5000)
    this.killTimers.set(id, hard)
    return worker
  }
  /** Stop runs that have gone on too long, or have given no sign of life for too long. Called on the board's clock. */
  checkTimeouts() {
    const at = Date.now()
    for (const worker of this.running()) {
      // a run that is waiting for a helper it started is not silent while the helper still speaks
      const heard = Math.max(Date.parse(worker.lastAt ?? worker.startedAt), ...this.running().filter(other => other.id !== worker.id && this.isUnder(other.id, worker.id)).map(other => Date.parse(other.lastAt ?? other.startedAt)))
      const ran = (at - Date.parse(worker.startedAt)) / 60000, silent = (at - heard) / 60000
      const buildBusy = this.quietMinutes > 0 && silent > this.quietMinutes && hasRecentBuildActivity(worker.cwd, at)
      const why = this.maxRunMinutes > 0 && ran > this.maxRunMinutes ? `it had run for more than ${this.maxRunMinutes} minutes`
        : this.quietMinutes > 0 && silent > this.quietMinutes && !buildBusy ? `it gave no sign of life for ${this.quietMinutes} minutes` : ''
      if (!why || worker.stopping) continue
      worker.stopWhy = why
      this.add(worker, { kind: 'error', text: `stopped because ${why}` })
      try { this.stop(worker.id) } catch (error) { this.log(`could not stop ${worker.id}: ${error}`) }
    }
  }
  /** Stop everything, for good: used when a collective is deleted or DSH shuts down. */
  // A shutdown stops every run, but nobody chose to stop them: they are marked, so their tasks carry on at the next start.
  // Its save is the last one: a run that ends later, or a timer still set, must not put a file back once the lock is gone.
  close() { this.closed = true; for (const worker of this.running()) worker.cutByRestart = true; this.stopAll(); try { this.saveNow() } catch { /* best effort */ } this.sealed = true }
  /**
   * The folder all scratch folders live in, or undefined when it cannot be trusted: it must be a real folder (not a
   * link to somewhere else) sitting directly inside the collective's own state folder. Everything that removes scratch
   * starts with this check, then renames the entry and checks its real path again before removal.
   */
  scratchRoot(make = false) {
    const root = join(this.stateDir, 'scratch')
    if (make) { try { mkdirSync(root, { mode: 0o700 }) } catch (error) { if (error.code !== 'EEXIST') return undefined } }
    try {
      const found = lstatSync(root)
      if (!found.isDirectory() || found.isSymbolicLink()) return undefined
      return realpathSync(root) === join(realpathSync(this.stateDir), 'scratch') ? root : undefined
    } catch { return undefined }
  }
  /** Remove one run's scratch folder by its name. A link in its place is unlinked, never followed. */
  removeScratch(name) {
    const root = this.scratchRoot()
    if (!root || !SCRATCH_NAME.test(name)) return false
    const path = join(root, name), held = join(root, `gone-${randomBytes(16).toString('hex')}`)
    try {
      renameSync(path, held)
      if (lstatSync(held).isSymbolicLink()) { unlinkSync(held); return true }
      const real = realpathSync(held), expected = join(realpathSync(this.stateDir), 'scratch')
      if (dirname(real) !== expected) { renameSync(held, path); return false }
      // A root swap between this last real-path check and rmSync remains possible; Node has no descriptor-relative recursive removal.
      rmSync(held, { recursive: true, force: true, maxRetries: 2 })
      return true
    } catch (error) { if (error.code !== 'ENOENT') this.log(`${name}: scratch folder not removed: ${error.message ?? error}`); return false }
  }
  /** Remove scratch folders left by runs that are no longer going (a crash, or a restart cut them off). */
  sweepScratch() {
    const root = this.scratchRoot()
    if (!root) return 0
    let names = []
    try { names = readdirSync(root) } catch { return 0 }
    let removed = 0
    for (const name of names) {
      if (this.workers.get(name)?.status === 'running') continue
      if (this.removeScratch(name)) removed++
    }
    return removed
  }

  stopAll() { for (const worker of this.running()) { try { this.stop(worker.id) } catch { /* next */ } } }
  /** Resolves when one of `ids` is no longer running (or all of them, with `all`), or after `timeoutMs`, or on `signal`. */
  wait(ids, { timeoutMs = 60000, all = false, signal } = {}) {
    const wanted = new Set(ids)
    const settled = () => { const done = ids.filter(id => this.get(id)?.status !== 'running'); return all ? done.length === ids.length : done.length > 0 }
    return new Promise(resolve => {
      if (settled() || signal?.aborted) { resolve(); return }
      const waiter = { ids: wanted, wake: () => { if (settled()) end() } }
      const end = () => { clearTimeout(timer); this.waiters.delete(waiter); signal?.removeEventListener('abort', end); resolve() }
      const timer = setTimeout(end, timeoutMs)
      signal?.addEventListener('abort', end, { once: true })
      this.waiters.add(waiter)
    })
  }

  // ---- views
  summary(worker) {
    const { id, name, role, member, cli, model, parent, root, status, startedAt, endedAt, lastAt, lastLine, exitCode, cwd, taskId, costUsd, tokens, usage, phase, phaseAt, steps, same, circling } = worker
    // How long a running worker has said nothing, in whole minutes. Left off a finished one, so a moving clock does not change it.
    const quiet = status === 'running' ? Math.max(0, Math.round((Date.now() - Date.parse(lastAt)) / 60000)) : NaN
    return { id, name, role, member, cli, model, parent, root, status, startedAt, endedAt, lastAt, lastLine, exitCode, cwd, taskId, costUsd, tokens, usage, phase, phaseAt, steps, same, circling,
      task: clip(worker.task, 300), ...(Number.isFinite(quiet) ? { quietMinutes: quiet } : {}) }
  }
  /** What a lead reads back about a worker: short, with the answer when there is one. */
  report(worker, tail = 0) {
    const report = { id: worker.id, name: worker.name, status: worker.status, reports_to: worker.parent.kind === 'worker' ? this.get(worker.parent.id)?.name : 'you' }
    if (worker.status === 'running') {
      report.doing = worker.lastLine || 'starting'
      if (worker.phase) report.state = `${worker.phase === 'command' ? 'waiting for a command it started' : 'thinking'} since ${worker.phaseAt}, ${worker.steps ?? 0} steps so far${worker.same ? `; it has run the same command ${worker.same} times lately and may be going in circles` : ''}`
    }
    else if (worker.result !== undefined) report.result = worker.result
    if (worker.status === 'failed' || worker.status === 'stopped' || tail) {
      report.recent = this.eventsOf(worker.id).slice(-(tail || 12)).map(event => `${event.kind}: ${keepImportant(event.text, 500)}`)
    }
    return report
  }
}
