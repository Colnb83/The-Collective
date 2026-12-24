// First written by Benjiyaya (https://github.com/benjiyaya).
// How a worker is run: one record per CLI, kept as data rather than code.
//
// A record is { id, label, bin, argv, streamFlags, stream, parse, env, needs, note }.
//
// `argv` is the command line after the binary, with placeholders:
//   {prompt}  the task text (always present)
//   {model}   the model, or nothing
//   {resume}  the session id to continue, or nothing
//   {extra}   zero or more flags: the member's Extra flags, then the request's
//
// Substitution, because CLIs disagree on absolutely everything:
//   - a literal token followed by a placeholder token (`--model` `{model}`, `resume` `{resume}`) is dropped
//     together when the value is empty, so a flag or a subcommand word never hangs there without its value
//   - a token of placeholders alone is dropped when they are empty; so is `--resume={resume}`
//   - `{extra}` becomes zero or more arguments, in place
//   - anything else is passed through untouched
//
// `streamFlags` are added at the end only when the run asked for line-by-line JSON and did not pass its own
// output format. `stream` says whether the CLI reports that JSON; `parse` names the reader for it. A CLI with
// no reader yet says stream: 'plain' — it still works, its output is shown raw and its cost is not counted,
// which is how kimi and grok already behave.

const ID = /^[a-z0-9][a-z0-9_-]{0,31}$/
const PLACEHOLDER = /\{([a-z]+)\}/g
const PARSERS = ['claude', 'kimi', 'codex', 'agy', 'grok', 'dsh', 'plain']
const OWN_FORMAT = /^(--output-format|-o|--stream)\b/

/**
 * The CLIs Crew knows how to run. Flags checked against vendor documentation on 2026-12-06; a `note` marks one
 * whose streaming shape has not been checked on a signed-in machine yet, so it stays plain.
 */
export const PRESETS = {
  claude: {
    id: 'claude', label: 'Claude Code', bin: 'claude', stream: 'ndjson', parse: 'claude',
    argv: ['-p', '{prompt}', '--model', '{model}', '--resume', '{resume}', '{extra}'],
    streamFlags: ['--output-format', 'stream-json', '--verbose'],
    // Unattended, its default asks before every edit or command and nobody is there to answer, so both are refused.
    access: { routine: ['--permission-mode', 'auto'], full: ['--permission-mode', 'bypassPermissions'] },
    models: { argv: ['--help'], read: 'help' }, // it has no list of its own: its help names the short names it takes
  },
  kimi: {
    id: 'kimi', label: 'Kimi', bin: 'kimi', stream: 'ndjson', parse: 'kimi',
    argv: ['-p', '{prompt}', '-m', '{model}', '--resume', '{resume}', '{extra}'],
    streamFlags: ['--output-format', 'stream-json'],
    models: { argv: ['provider', 'list', '--json'], read: 'json' },
    // no access levels: Kimi refuses --yolo and --auto with --prompt, and its prompt mode runs without stopping to ask anyway
  },
  grok: {
    id: 'grok', label: 'Grok', bin: 'grok', stream: 'ndjson', parse: 'grok',
    argv: ['-p', '{prompt}', '-m', '{model}', '-r', '{resume}', '{extra}'],
    streamFlags: ['--output-format', 'stream-json'],
    models: { argv: ['models'], read: 'list' },
    note: 'Checked with grok 1.0.106, signed in with grok.com: in single-prompt mode it runs commands and edits files without asking.',
  },
  'cursor-agent': {
    id: 'cursor-agent', label: 'Cursor / Grok Build (cursor-agent)', bin: 'cursor-agent', stream: 'plain', parse: 'plain',
    argv: ['-p', '{prompt}', '--model', '{model}', '--resume', '{resume}', '-o', 'text', '{extra}'],
    note: '-o text, because its default output is stream-json and nothing here reads that yet.',
  },
  codex: {
    id: 'codex', label: 'OpenAI Codex', bin: 'codex', stream: 'ndjson', parse: 'codex',
    argv: ['exec', '--json', '--skip-git-repo-check', '-m', '{model}', 'resume', '{resume}', '{extra}', '{prompt}'],
    note: 'Written from OpenAI documentation; not yet run against a real account.',
  },
  agy: {
    id: 'agy', label: 'Google Antigravity (agy)', bin: 'agy', stream: 'ndjson', parse: 'agy',
    argv: ['-p', '{prompt}', '--model', '{model}', '--conversation', '{resume}', '{extra}'],
    access: { full: ['--dangerously-skip-permissions'] },
    streamFlags: ['--output-format', 'stream-json'],
    models: { argv: ['models'], read: 'columns' },
    note: 'Checked with agy 1.5.28. In a collective copy its own sandbox blocks git and sends you a permission request instead: add --dangerously-skip-permissions under Extra flags for agents that commit.',
  },
  hermes: {
    id: 'hermes', label: 'Hermes', bin: 'hermes', stream: 'plain', parse: 'plain',
    argv: ['chat', '-q', '{prompt}', '{extra}'],
    note: 'Single-query mode is a subcommand, not a prompt flag.',
  },
  dsh: {
    id: 'dsh', label: 'DSH itself', bin: 'dsh', stream: 'ndjson', parse: 'dsh', argv: [],
    note: 'Built in Crew.start, because it needs a patch file for the model it runs on.',
  },
}

export const presetIds = () => Object.keys(PRESETS)

/** The presets plus the runners this collective added, in the order the Org page should show them. */
export function runnerIds(custom = []) {
  const extra = (Array.isArray(custom) ? custom : [])
    .map(entry => entry?.id)
    .filter(id => typeof id === 'string' && id && !PRESETS[id])
  return [...Object.keys(PRESETS), ...new Set(extra)]
}

/**
 * Validate and normalize a runner a user or a plan supplied. The thrown message names the offending field,
 * because it is shown back in the Org page.
 */
export function normalizeRunner(raw) {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('A runner is an object')
  const id = String(raw.id ?? '').trim().toLowerCase()
  if (!ID.test(id)) throw new Error(`runner id must match ${ID.source} (lowercase letters, digits, _ or -; at most 32 characters); got ${JSON.stringify(raw.id)}`)
  const bin = String(raw.bin ?? '').trim()
  if (!bin) throw new Error(`runner ${id} needs "bin": the command to run`)
  const argv = Array.isArray(raw.argv) ? raw.argv.map(token => String(token)) : []
  if (id !== 'dsh' && !argv.some(token => token.includes('{prompt}'))) {
    throw new Error(`runner ${id} needs {prompt} somewhere in argv, or the task is never passed to it`)
  }
  const stream = raw.stream === 'ndjson' ? 'ndjson' : 'plain'
  const parse = PARSERS.includes(raw.parse) ? raw.parse : 'plain'
  const env = raw.env && typeof raw.env === 'object' && !Array.isArray(raw.env)
    ? Object.fromEntries(Object.entries(raw.env).slice(0, 24).map(([key, value]) => [String(key), String(value)]))
    : {}
  const needs = Array.isArray(raw.needs) ? raw.needs.map(need => String(need)).slice(0, 8) : []
  return {
    id,
    label: String(raw.label ?? id).trim().slice(0, 60) || id,
    bin,
    argv,
    streamFlags: Array.isArray(raw.streamFlags) ? raw.streamFlags.map(token => String(token)).slice(0, 12) : [],
    stream,
    parse: stream === 'ndjson' ? parse : 'plain',
    env,
    needs,
    // a tool of your own may say how to ask it for its models: a command that prints one name on each line
    ...(Array.isArray(raw.models?.argv) && raw.models.argv.length ? { models: { argv: raw.models.argv.map(token => String(token)).slice(0, 12), read: ['help', 'json', 'list', 'columns'].includes(raw.models.read) ? raw.models.read : 'lines' } } : {}),
    ...(typeof raw.note === 'string' && raw.note.trim() ? { note: raw.note.trim().slice(0, 300) } : {}),
    // the tool's own words for each access level the owner can choose for an agent (see the claude preset)
    ...(() => { const access = Object.fromEntries(['routine', 'full'].filter(level => Array.isArray(raw.access?.[level]) && raw.access[level].length).map(level => [level, raw.access[level].map(token => String(token)).slice(0, 8)])); return Object.keys(access).length ? { access } : {} })(),
  }
}

/** One runner by id or by label: a collective's own first, then the presets. */
export function runnerFor(name, custom = []) {
  const wanted = String(name ?? '').trim().toLowerCase()
  if (!wanted) return undefined
  const all = [...(Array.isArray(custom) ? custom : []), ...Object.values(PRESETS)]
  return all.find(runner => String(runner.id).toLowerCase() === wanted)
    ?? all.find(runner => String(runner.label).toLowerCase() === wanted)
}

/**
 * Turn a runner's argv template into the arguments to pass, for one run.
 * @param {{argv?: string[]}} runner
 * @param {{prompt?: string, model?: string, resume?: string, extra?: string[]}} values
 * @returns {string[]}
 */
export function buildArgv(runner, values = {}) {
  const filled = {
    prompt: String(values.prompt ?? ''),
    model: String(values.model ?? '').trim(),
    resume: String(values.resume ?? '').trim(),
  }
  const extra = Array.isArray(values.extra) ? values.extra.map(String) : []
  const tokens = Array.isArray(runner?.argv) ? runner.argv.map(token => String(token)) : []
  // True when every placeholder in the token resolved to nothing, so the token carries no value.
  const empty = token => {
    const names = [...token.matchAll(PLACEHOLDER)].map(match => match[1]).filter(name => name !== 'extra')
    return names.length > 0 && names.every(name => !filled[name])
  }
  const fill = token => token.replace(PLACEHOLDER, (_whole, name) => (name === 'extra' ? '' : filled[name] ?? ''))
  const isPlaceholder = token => /^\{[a-z]+\}$/.test(token)
  const out = []
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index]
    if (token === '{extra}') { out.push(...extra); continue }
    const next = index + 1 < tokens.length ? tokens[index + 1] : ''
    // `--model` `{model}`, and `resume` `{resume}`: keep the pair or drop the pair, never leave the lead token
    // dangling. The lead is any literal token, because the CLIs use subcommand words as well as flags.
    if (!token.includes('{') && next !== '{extra}' && isPlaceholder(next)) {
      if (empty(next)) { index++; continue }
      out.push(token, fill(next))
      index++
      continue
    }
    if (empty(token)) continue
    out.push(fill(token))
  }
  return out
}

/**
 * The whole command line for one run, binary first. `streamFlags` join at the end unless the run passes its own
 * output format, which is what the Org page's Extra flags are for.
 * @returns {string[]}
 */
export function commandFor(runner, values = {}) {
  const extra = Array.isArray(values.extra) ? values.extra.map(String) : []
  const ownFormat = extra.some(arg => OWN_FORMAT.test(arg))
  const streamFlags = runner?.stream === 'ndjson' && !ownFormat && Array.isArray(runner.streamFlags) ? runner.streamFlags : []
  return [runner?.bin ?? '', ...buildArgv(runner, { ...values, extra }), ...streamFlags]
}

// ---- is a tool's program on this computer?
import { spawn } from 'node:child_process'
import { accessSync, constants } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, isAbsolute, join as joinPath } from 'node:path'
const looked = new Map() // program → { at, found }; looked up again after a minute, so a tool installed meanwhile shows up
/** True when the program can be started from here: on the PATH, or a full path that exists. Nothing is run. */
export function onPath(bin) {
  const name = String(bin ?? '').trim()
  if (!name) return false
  const known = looked.get(name)
  if (known && Date.now() - known.at < 60000) return known.found
  const can = file => { try { accessSync(file, constants.X_OK); return true } catch { return false } }
  const endings = process.platform === 'win32' ? ['', '.exe', '.cmd', '.bat'] : ['']
  const found = isAbsolute(name) ? can(name) : String(process.env.PATH ?? '').split(delimiter).filter(Boolean).some(dir => endings.some(end => can(joinPath(dir, name + end))))
  looked.set(name, { at: Date.now(), found })
  return found
}

// ---- which models does a tool offer right now? Asked from the tool itself, never from a list kept here.
/** The model names in what a tool printed. Only names leave this function: nothing else the tool said is passed on. */
export function readModels(read, text) {
  const out = [], add = (value, label) => { const name = String(value ?? '').trim(); if (name && name.length <= 120 && !/\s/.test(name) && !out.some(entry => entry.value === name)) out.push({ value: name, label: label ? `${label} (${name})` : name }) }
  if (read === 'json') {
    // { models: { "<name>": { displayName } } } or a plain list of names or of { id | name }
    let data
    try { data = JSON.parse(text) } catch { return [] }
    const models = data?.models ?? data?.data ?? data
    if (Array.isArray(models)) for (const entry of models) add(typeof entry === 'string' ? entry : entry?.id ?? entry?.name, typeof entry === 'object' ? entry?.displayName : undefined)
    else if (models && typeof models === 'object') for (const [name, entry] of Object.entries(models)) add(name, entry?.displayName)
  } else if (read === 'help') {
    // the part of the help about the model flag, up to the next flag: the names it gives in quotes
    const part = /--model\b[^\n]*\n?(?:(?!\s+-{1,2}[A-Za-z])[^\n]*\n?){0,8}/.exec(text)?.[0] ?? ''
    for (const found of part.matchAll(/['"`]([A-Za-z0-9][A-Za-z0-9._:/-]*)['"`]/g)) add(found[1])
  } else if (read === 'list') {
    for (const line of text.split('\n')) { const found = /^\s*[-*•]\s+(\S+)/.exec(line); if (found) add(found[1]) }
  } else if (read === 'columns') {
    // one model on each line: its name, a tab, then what to call it; other lines (a "Fetching…" heading) are skipped
    for (const line of text.split('\n')) { const [name, label] = line.split('\t'); if (label !== undefined) add(name, label.trim() || undefined) }
  } else for (const line of text.split('\n')) if (line.trim() && !/\s/.test(line.trim())) add(line)
  return out.slice(0, 200)
}
/** The most a tool's output is held at, in bytes of UTF-8: a final result, and whatever is collected of what a command prints. */
export const MAX_OUTPUT_BYTES = 8 * 1024 * 1024
/** The line that stands where output was cut, saying how much is missing. */
export const truncatedNote = bytes => `[truncated: ${bytes} bytes omitted]`
// the longest start of `text` that fits in `max` bytes, never ending in the middle of a letter
const startWithin = (text, max) => {
  if (max <= 0) return ''
  const bytes = Buffer.from(text.slice(0, max)) // a letter is at least one byte, so no more of the text than this can fit
  let end = Math.min(max, bytes.length)
  if (end < bytes.length) while (end > 0 && (bytes[end] & 0xC0) === 0x80) end--
  return bytes.toString('utf8', 0, end)
}
/**
 * Text held to `max` bytes: unchanged when it fits, else its start and, on a line of its own, a note of how many
 * bytes were left out. The note counts toward `max`, so what comes back is never longer than that.
 */
export function capBytes(text, max = MAX_OUTPUT_BYTES) {
  const value = typeof text === 'string' ? text : String(text ?? '')
  if (value.length * 3 <= max) return value // no letter takes more than three bytes for each unit of its length
  const total = Buffer.byteLength(value)
  if (total <= max) return value
  return cutTo(value, total, max).text
}
// the start of `text` (the first part of `total` bytes of output) with the note after it, in `max` bytes together
const cutTo = (text, total, max) => {
  const kept = startWithin(text, max - Buffer.byteLength(`\n${truncatedNote(total)}`)) // room for the longest the note can be
  const omitted = total - Buffer.byteLength(kept)
  return { text: `${kept}\n${truncatedNote(omitted)}`, omitted }
}
/**
 * Collects what a program prints, piece by piece, without ever holding more than `max` bytes of it: past that the
 * pieces are only counted, and `text()` ends with a note of how many bytes were left out. The note counts toward
 * `max`, so `text()` is never longer than that; `size` is how many bytes arrived in all.
 */
export function boundedOutput(max = MAX_OUTPUT_BYTES) {
  let text = '', held = 0, past = 0
  return {
    add(chunk) {
      const piece = String(chunk), size = Buffer.byteLength(piece)
      if (!past && held + size <= max) { text += piece; held += size; return }
      const kept = past ? '' : startWithin(piece, max - held), fits = Buffer.byteLength(kept)
      text += kept; held += fits; past += size - fits
    },
    get size() { return held + past },
    get omitted() { return past ? cutTo(text, held + past, max).omitted : 0 },
    text: () => past ? cutTo(text, held + past, max).text : text,
  }
}
const asked = new Map() // which tool and command → { at, answer }
const asking = new Set() // the listing commands that are running now, so they can be stopped when DSH stops
/** Stop every listing command that is still running. */
export function stopListing() { for (const child of asking) { try { process.kill(-child.pid, 'SIGKILL') } catch { /* gone */ } } asking.clear() }
/**
 * Ask a tool which models it has. Resolves with { models, asked, note? }; never throws, and never takes longer than
 * twenty seconds: whatever the command started is then stopped for good, whether or not it listens. Asked again
 * after five minutes.
 */
export function listModels(runner, { ms = 20000 } = {}) {
  if (!runner?.models?.argv?.length) return Promise.resolve({ models: [], asked: false })
  const key = JSON.stringify([runner.id, runner.bin, runner.models.argv, runner.models.read, runner.env ?? {}]) // two collectives' tools of one name are not mixed up
  const known = asked.get(key)
  if (known && Date.now() - known.at < 300000) return Promise.resolve(known.answer)
  if (!onPath(runner.bin)) return Promise.resolve({ models: [], asked: true, note: 'It is not on this computer.' })
  return new Promise(done => {
    let over = false, child
    const output = boundedOutput() // a tool that never stops printing is not allowed to fill the memory
    const end = failed => {
      if (over) return
      over = true; clearTimeout(timer); asking.delete(child)
      // its own group: anything it started goes with it, and a program that ignores a polite stop is not asked twice
      try { process.kill(-child.pid, 'SIGKILL') } catch { /* already gone */ }
      child.stdout?.destroy()
      const models = readModels(runner.models.read, output.text())
      const answer = models.length ? { models, asked: true } : { models, asked: true, note: failed ? 'It did not answer.' : 'It named no models.' }
      if (models.length) asked.set(key, { at: Date.now(), answer })
      done(answer)
    }
    const timer = setTimeout(() => end(true), ms)
    try {
      // no shell, an empty folder, nothing to read from: the tool only gets to print its list
      child = spawn(runner.bin, runner.models.argv, { cwd: tmpdir(), detached: true, stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, ...runner.env, NO_COLOR: '1' } })
    } catch { clearTimeout(timer); done({ models: [], asked: true, note: 'It did not answer.' }); return }
    asking.add(child)
    child.stdout.setEncoding('utf8') // whole letters, even when one is split across two pieces
    child.stdout.on('data', chunk => output.add(chunk))
    child.on('error', () => end(true))
    child.on('exit', code => setTimeout(() => end(code !== 0 && !output.size), 50)) // a moment for the last of its output
  })
}
