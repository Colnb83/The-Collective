// dsh-crew: connects the crew (lib/crew.js) to DSH.
// - every agent gets tools to start, watch and stop workers
// - the web server gets /crew/api, which the Collective page and the `crew` shell command use
import { runnerFor, stopListing } from './runners.js'
import { createRequire } from 'node:module'
import { chmodSync, existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { readJson, writeJson } from './store.js'
import { resolve as resolvePath, sep } from 'node:path'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { Crew, dshHome, dshModels, homePath, startOf } from './crew.js'
import { checkTool } from './toolcheck.js'
import { Board, MODEL_SESSION_FLAGS, MODEL_SESSION_VALUE_FLAGS, PERMISSION_FLAGS, PERMISSION_VALUE_FLAGS, STATUSES, whyFailed } from './board.js'
import { Queen } from './queen.js'
import { QUEEN_BUILDER_NAME, queenBuilderMessage } from './queen-builder.js'
import { Voice } from './voice.js'
import { hitText } from './search.js'
import { MAX_TEXT, Speaker } from './speak.js'
import { machineState } from './space.js'
import { copyUsage, copyUsageSummary } from './workspace.js'

export const name = 'dsh-crew'
export const inject = ['agents', 'tools', 'webServer']

const TOOL_HINT = `Use this instead of running claude -p, kimi -p or grok -p through the shell: a worker started here has a name and a boss, and the user can watch it live on the Collective page.`
const text = value => [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 1) }]
const output = { schema: { type: 'object', additionalProperties: true }, render: (_args, value) => text(value) }
const seconds = (value, fallback, max) => Math.min(max, Math.max(0, Number.isFinite(value) ? value : fallback)) * 1000
// What an agent may add to its helper's command line: no flag that widens access, changes the model or settings, or
// takes up a saved session. A flag written without `=value` takes its value, the next argument, with it.
const withoutBlockedFlags = args => {
  const safe = []
  for (let i = 0; i < args.length; i++) {
    const arg = String(args[i])
    if (PERMISSION_FLAGS.test(arg)) { if (PERMISSION_VALUE_FLAGS.test(arg)) i++; continue }
    if (MODEL_SESSION_FLAGS.test(arg)) { if (MODEL_SESSION_VALUE_FLAGS.test(arg)) i++; continue }
    safe.push(arg)
  }
  return safe
}
const realPath = path => { try { return realpathSync(path) } catch { return resolvePath(path) } }
// A header value is printable ASCII: anything else (a dash that is not a hyphen, an emoji) would make the request throw.
const asciiOnly = value => String(value).replace(/[^\x20-\x7e]/gu, '?')

const pageVersions = new Map()
export function pageVersion(path) {
  const known = pageVersions.get(path)
  try {
    const at = statSync(path), changed = `${at.mtimeMs}:${at.ctimeMs}:${at.size}:${at.ino}` // any of the three moving means: look again
    if (known?.changed === changed) return known.version
    const version = createHash('sha256').update(readFileSync(path)).digest('base64url')
    pageVersions.set(path, { changed, version })
    return version
  } catch { return known?.version }
}

const CLOSED_SESSION_TTL_MS = 60 * 60 * 1000 // a closed session is remembered for an hour
export const MAX_STATE_ENDED_WORKERS = 100 // how many ended runs the page is sent with each state; the crew itself keeps them all
/**
 * The runs a state carries, out of all of them and in their order: every running one, the ended runs a running one sits
 * under (the page draws a helper beneath its starter), and the `limit` ended runs that ended last. The list given is
 * left as it is.
 */
export function stateWorkers(workers, limit = MAX_STATE_ENDED_WORKERS) {
  const ended = workers.filter(worker => worker.status !== 'running')
  if (ended.length <= limit) return workers
  const place = new Map(workers.map((worker, index) => [worker, index])), byId = new Map(workers.map(worker => [worker.id, worker]))
  const when = worker => Date.parse(worker.endedAt || worker.lastAt || worker.startedAt) || 0
  const keep = new Set(ended.sort((a, b) => when(b) - when(a) || place.get(b) - place.get(a)).slice(0, Math.max(0, limit)))
  // each run is walked once, whether or not it was kept already: a kept parent may sit under one that was not
  const walked = new Set()
  for (const worker of workers) {
    if (worker.status !== 'running') continue
    for (let at = worker; at && !walked.has(at); at = at.parent?.kind === 'worker' ? byId.get(at.parent.id) : undefined) { walked.add(at); keep.add(at) }
  }
  return workers.filter(worker => keep.has(worker))
}

/** Where everything is kept: the stateDir of the settings when one is named, read as a path is typed (spaces round it
 * dropped, a leading ~ the user's home, never a folder called ~); otherwise state/crew in the same home the installer
 * uses, DSH_HOME or ~/.dsh. A blank stateDir counts as not set. Always a full path. */
export function stateBase(config) {
  const named = typeof config?.stateDir === 'string' ? config.stateDir.trim() : ''
  return named ? homePath(named) : join(dshHome(), 'state', 'crew')
}

export async function apply(ctx, config = {}) {
  const log = message => ctx.logger?.warn?.('dsh-crew: %s', message)
  const sessions = new Map() // session id -> { id, parent, status }
  // When each closed session was closed, kept beside the map so that what the page is sent stays { id, parent, status, root }.
  const closedAt = new Map()
  const closedSessionTtlMs = Number(config?.closedSessionTtlMs) > 0 ? Number(config.closedSessionTtlMs) : CLOSED_SESSION_TTL_MS
  /** Forget the sessions closed longer ago than that, so the map does not grow for as long as DSH runs. An open one always stays, and so does every session above one that stays: rootOf() walks through them. */
  const pruneSessions = () => {
    const now = Date.now(), old = session => session.status === 'closed' && now - closedAt.get(session.id) >= closedSessionTtlMs
    if (![...closedAt.values()].some(at => now - at >= closedSessionTtlMs)) return
    const above = new Set()
    for (const session of sessions.values()) {
      if (old(session)) continue
      for (let seen = 0, at = session.parent; at && seen < 50 && !above.has(at); seen++, at = sessions.get(at)?.parent) above.add(at)
    }
    for (const session of [...sessions.values()]) if (old(session) && !above.has(session.id)) { sessions.delete(session.id); closedAt.delete(session.id) }
  }
  const baseDir = stateBase(config)
  // One DSH at a time per state folder: two would each hold the board in memory and overwrite each other's work.
  mkdirSync(baseDir, { recursive: true })
  const lockFile = join(baseDir, 'in-use.json')
  // The lock file is made in one step that fails if it is already there, so two DSHs starting together cannot both get it.
  const holder = () => {
    try {
      const held = JSON.parse(readFileSync(lockFile, 'utf8'))
      if (held.pid === process.pid) return undefined
      process.kill(held.pid, 0) // throws when that program is gone
      const born = startOf(held.pid)
      return born && held.born && born !== held.born ? undefined : held // a different start time: the number now belongs to some other program
    } catch { return undefined }
  }
  const takeLock = () => {
    try { writeFileSync(lockFile, JSON.stringify({ pid: process.pid, born: startOf(process.pid), since: new Date().toISOString() }), { flag: 'wx' }); return true }
    catch (error) { if (error.code !== 'EEXIST') throw error; return false }
  }
  let locked = takeLock()
  for (let tries = 0; !locked && tries < 24; tries++) {
    if (holder()) await new Promise(resolve => setTimeout(resolve, 500)) // a DSH that is just closing gets a moment
    else { try { rmSync(lockFile, { force: true }) } catch { /* someone else cleared it */ } } // left behind by a DSH that is gone
    locked = takeLock()
  }
  if (!locked) throw new Error(`Another DSH (process ${holder()?.pid ?? 'unknown'}) is already running The Collective on ${baseDir}. Close it first, or give this one its own stateDir.`)
  // A secret made afresh at every start, for a DSH that has no sign-in of its own: there the owner proves themselves with
  // it, since any program on this computer can send the page's header. Kept in memory, and in a file only the owner can read.
  const ownerToken = randomBytes(32).toString('base64url')
  const ownerTokenFile = join(baseDir, 'owner-token')
  rmSync(ownerTokenFile, { force: true }) // a file left from before may be open to others: the new secret never goes into it
  writeFileSync(ownerTokenFile, ownerToken, { mode: 0o600, flag: 'wx' })
  chmodSync(ownerTokenFile, 0o600)
  let origin
  try { origin = ctx.webServer.getOrigin() } catch { origin = `http://127.0.0.1:${ctx.webServer.port}` }

  // ---- collectives: each has its own team, board, goals and runs. "main" lives in the state folder itself.
  const companies = new Map()
  // root session id -> { company, locked }. Kept on disk, so a restart of DSH does not drop a session back into Main.
  const sessionFile = join(baseDir, 'sessions.json')
  const sessionCompany = new Map()
  try { for (const [session, entry] of Object.entries(JSON.parse(readFileSync(sessionFile, 'utf8')))) if (entry?.company) sessionCompany.set(session, { company: String(entry.company), locked: entry.locked === true }) } catch { /* none saved yet */ }
  const saveSessions = () => {
    try { mkdirSync(baseDir, { recursive: true }); writeFileSync(`${sessionFile}.tmp`, JSON.stringify(Object.fromEntries([...sessionCompany].slice(-2000)))); renameSync(`${sessionFile}.tmp`, sessionFile) }
    catch (error) { log(`could not save which collective each session uses: ${error}`) }
  }
  const makeCompany = (id, name) => {
    const crew = new Crew({ stateDir: id === 'main' ? baseDir : join(baseDir, 'companies', id), hiveDir: baseDir, maxRunning: config?.maxRunning || 12, log })
    const board = new Board(crew)
    crew.url = origin
    crew.onFinish = (worker, waited) => {
      if (waited || worker.startedBy.kind !== 'session') return
      const how = worker.status === 'done' ? 'finished' : worker.status === 'stopped' ? 'was stopped from the Collective page' : 'failed'
      tellSession(worker.startedBy.id, `[crew] Worker ${worker.name} (${worker.id}) ${how}. This message is from the crew add-on, not from the user.\n${JSON.stringify(crew.report(worker))}`)
    }
    board.notifySession = (sessionId, message) => tellSession(sessionId, message)
    // Something is waiting for the owner: send a line to the address they chose, if they chose one.
    board.needsOwner = (kind, text) => {
      const to = String(board.settings.notifyUrl ?? '').trim()
      if (!/^https?:\/\//i.test(to)) return
      fetch(to, { method: 'POST', headers: { 'content-type': 'text/plain; charset=utf-8', title: asciiOnly(`The Collective: ${name}`) }, body: text, signal: AbortSignal.timeout(8000) })
        .then(reply => { if (!reply.ok) log(`notify: the address answered ${reply.status}`) }, error => log(`notify: ${error.message ?? error}`))
    }
    crew.pricesOf = (cli, model) => { const entry = book?.models?.find(known => known.cli === cli && (known.model ?? '') === (model ?? '')); return entry && entry.priceIn !== undefined && entry.priceOut !== undefined ? entry : undefined } // only a full price card replaces the agent's own
    const company = { id, name, crew, board }
    companies.set(id, company)
    return company
  }
  const saveCompanies = () => writeJson(join(baseDir, 'companies.json'), [...companies.values()].map(({ id, name }) => ({ id, name })), 1)
  let listed = readJson(join(baseDir, 'companies.json'), [], log)
  if (!Array.isArray(listed)) listed = []
  if (!listed.some(entry => entry.id === 'main')) listed.unshift({ id: 'main', name: 'Main' })
  for (const entry of listed) { try { makeCompany(entry.id, entry.name) } catch (error) { log(`could not open collective ${entry.name}: ${error}`) } }
  const main = companies.get('main')
  const queenCrew = new Crew({ stateDir: join(baseDir, 'queen'), maxRunning: Infinity, log })
  const supportsResume = cli => cli === 'dsh' || Boolean(runnerFor(cli, queenCrew.runners)?.argv?.some(token => String(token).includes('{resume}')))
  let queen
  const queenChat = async (prompt, actingCompany, { resume, judge } = {}) => {
    if (queen.stopped) throw new Error('Stop everything is still in force')
    const acting = actingCompany && actingCompany.crew ? actingCompany : main
    queenCrew.runners = [...acting.crew.runners]
    const worker = queenCrew.start({
      cli: queen.settings.cli, model: queen.settings.model, access: judge || queen.settings.access === 'default' ? undefined : queen.settings.access, prompt, resume,
      name: 'Queen', role: 'answers the owner and watches every collective', cwd: join(baseDir, 'queen'),
    }, { kind: 'board', id: 'queen' })
    const limit = Number(config?.queenRunTimeoutMs) > 0 ? Number(config.queenRunTimeoutMs) : 600000
    const deadline = Date.now() + limit
    while (worker.status === 'running') {
      const left = deadline - Date.now()
      if (left <= 0) {
        try { queenCrew.stop(worker.id) } catch { /* it ended at the same moment */ }
        throw new Error('The Queen’s run took too long and was stopped')
      }
      await queenCrew.wait([worker.id], { timeoutMs: Math.min(60000, left) })
    }
    const events = queenCrew.eventsOf(worker.id)
    if (worker.status === 'stopped' && queen.stopped) return { text: 'The owner used stop everything, so this answer was stopped. Say "resume" to let me run again.', sessionId: undefined, stopped: true }
    if (worker.status !== 'done' || !worker.result?.trim() || events.some(event => event.kind === 'error')) throw new Error(whyFailed(events).words)
    return { text: worker.result.trim(), sessionId: worker.sessionId }
  }
  queen = new Queen({
    baseDir, companies, chat: queenChat, supportsResume, deskDir: typeof config?.queenDesk === 'string' && config.queenDesk.trim() ? config.queenDesk.trim() : undefined,
    runnerIds: () => main.crew.runnerIds(), tools: () => queenCrew.runnerList(), models: () => dshList.models, log,
  })
  const findCompany = name => name ? companies.get(name) ?? [...companies.values()].find(entry => entry.name.toLowerCase() === String(name).toLowerCase()) : undefined
  const companyOfWorker = id => [...companies.values()].find(entry => entry.crew.get(id))
  // Lets the tool code below say `crew` and `board` and get the ones of the collective its session is working for.
  const follow = pick => new Proxy({}, { get: (_target, key) => { const real = pick(); const value = real[key]; return typeof value === 'function' ? value.bind(real) : value },
    set: (_target, key, value) => { pick()[key] = value; return true } })

  // ---- tell a lead when a worker it is not waiting for has finished
  let llm
  const loadLlm = async () => {
    if (llm !== undefined) return llm
    try {
      const require = createRequire(realpathSync(process.argv[1]))
      llm = await import(pathToFileURL(require.resolve('@deepseek-ai/dsh-llm')).href)
    } catch { llm = null }
    return llm
  }
  let sent = 0
  const tellSession = (sessionId, message) => {
    const agent = ctx.agents.get(sessionId)
    if (!agent) return
    loadLlm().then(lib => {
      if (!lib?.freezeMessage || !lib?.MessageId) return
      agent.followup(lib.freezeMessage({ id: lib.MessageId(`dsh-crew:${Date.now()}:${++sent}`), role: 'user',
        content: [{ type: 'text', text: message }], source: { kind: 'dsh-crew', form: 'relay' } }))
    }).catch(error => log(`could not message session ${sessionId}: ${error}`))
  }

  // A runner's environment can hold secrets: an agent is shown the runners without it. A copy, the kept ones stay whole.
  const withoutEnv = runners => runners.map(({ env, ...runner }) => runner)

  // ---- tools
  const decorate = agent => {
    const me = { kind: 'session', id: agent.id }
    const company = () => companies.get(sessionCompany.get(rootOf(agent.id))?.company) ?? main
    const crew = follow(() => company().crew), board = follow(() => company().board)
    sessions.set(agent.id, { id: agent.id, parent: agent.session?.header?.parentSession, status: agent.status })
    closedAt.delete(agent.id) // open again
    pruneSessions()
    const mine = id => {
      const root = rootOf(agent.id)
      // a session reaches the runs started under it, and the runs of tasks it (or a session under it) put on the board
      const ours = entry => {
        if (entry.root === root) return true
        for (let task = entry.taskId && board.tasks.get(entry.taskId), hops = 0; task && hops < 50; task = board.tasks.get(task.parent), hops++) {
          const by = /^session:(.+)$/.exec(String(task.createdBy ?? ''))?.[1]
          if (by && rootOf(by) === root) return true
        }
        return false
      }
      const found = crew.get(id) ?? crew.list().filter(entry => entry.name.toLowerCase() === String(id).toLowerCase() && ours(entry)).at(-1)
      const worker = found && ours(found) ? found : undefined
      if (!worker) throw new Error(`No worker ${id} under this session. Call worker_list to see yours.`)
      return worker
    }
    const waitFor = (ids, options) => crew.wait(ids, options)
    // The owner's own chat has no pass in its process. A headless worker's session has one, and is never the owner's
    // chat whatever its access; without a pass, CREW_AGENT naming a member below full access is not the owner either.
    // It is the process that is judged: a CREW_ name in a tool's arguments says nothing.
    const workerSession = () => {
      if (process.env.CREW_TICKET || process.env.CREW_WORKER_ID) return true
      const member = company().crew.member(process.env.CREW_AGENT)
      return Boolean(member) && member.access !== 'full'
    }
    const tools = [
      { name: 'worker_start', timeoutMs: 620000,
        description: `Start a worker agent: a Claude, Kimi or Grok CLI (or any shell command) given one task. ${TOOL_HINT} Returns once the worker finishes, or after wait_s seconds with status "running"; then call worker_wait. Start several workers with wait_s: 0 and wait for them together. A worker can start helpers of its own with the shell command \`collective run <cli> "<task>"\`; they appear underneath it.`,
        parameters: { type: 'object', additionalProperties: false, properties: {
          cli: { type: 'string', description: `Which CLI runs the task: ${company().crew.runnerIds().join(', ')}, or another command that takes -p <prompt>. Not needed with "as" when the team member has one, or with "command".` },
          prompt: { type: 'string', description: 'The task, complete and self-contained: the worker knows nothing else.' },
          model: { type: 'string', description: 'Model for the CLI, passed through unchanged. Leave out for the CLI\'s default.' },
          extra_args: { type: 'array', items: { type: 'string' }, description: 'Extra flags for the CLI, one item per argument, for example permission flags.' },
          command: { type: 'string', description: 'Instead of cli and prompt: a full shell command to run as the worker. Its output is shown as plain text.' },
          as: { type: 'string', description: 'A team member\'s name (see worker_list). Fills in that member\'s role, boss, CLI, model, flags and standing instructions.' },
          name: { type: 'string', description: 'Short name shown on the Collective page, for example "tests" or "reviewer".' },
          role: { type: 'string', description: 'What this worker is for, in a few words.' },
          reports_to: { type: 'string', description: 'Name or id of the worker this one reports to. Leave out to report to you.' },
          cwd: { type: 'string', description: 'Working directory. Defaults to where DSH runs.' },
          wait_s: { type: 'number', description: 'Seconds to wait for it to finish before returning. Default 60, at most 600.' },
        } },
        execute: async (args, execution) => {
          const { env, ...request } = args // a caller's own environment never reaches the run: it could set PATH or a CREW_ name
          const inWorker = workerSession()
          if (request.command && inWorker) throw new Error('Only the owner\'s own chat may start a raw shell command, not a worker\'s session.')
          let cwd = args.cwd || cwdOf(agent)
          if (inWorker) {
            // a worker's session has a worker's limits: a tool the collective knows, no blocked flags, and its own folder
            const program = request.cli ?? crew.member(request.as)?.cli
            if (program !== undefined && !crew.runnerIds().includes(String(program))) throw new Error(`${program} is not something agents can run on, so no worker was started.`)
            if (Array.isArray(request.extra_args)) request.extra_args = withoutBlockedFlags(request.extra_args)
            const running = crew.get(process.env.CREW_WORKER_ID)
            const home = realPath((running?.status === 'running' ? running.cwd : undefined) ?? cwdOf(agent) ?? process.cwd())
            cwd = args.cwd ? realPath(resolvePath(home, String(args.cwd))) : home
            if (cwd !== home && !cwd.startsWith(home + sep)) throw new Error(`A worker's session starts workers in its own folder (${home}) or a folder inside it, not in ${args.cwd}.`)
          }
          const worker = crew.start({ ...request, cwd }, me)
          await waitFor([worker.id], { timeoutMs: seconds(args.wait_s, 60, 600), signal: execution?.signal })
          return crew.report(worker)
        } },
      { name: 'worker_wait', timeoutMs: 620000,
        description: 'Wait until a worker finishes and get its result. With no ids: waits for any of your running workers. Returns every listed worker\'s status; one still running shows what it is doing now.',
        parameters: { type: 'object', additionalProperties: false, properties: {
          ids: { type: 'array', items: { type: 'string' }, description: 'Worker ids or names. Leave out for all your running workers.' },
          all: { type: 'boolean', description: 'Wait for all of them rather than the first to finish.' },
          wait_s: { type: 'number', description: 'Seconds to wait. Default 120, at most 600.' },
        } },
        execute: async (args, execution) => {
          const workers = args.ids?.length ? args.ids.map(mine) : crew.running().filter(worker => worker.root === rootOf(agent.id))
          if (!workers.length) return { workers: [], note: 'No workers are running.' }
          await waitFor(workers.map(worker => worker.id), { timeoutMs: seconds(args.wait_s, 120, 600), all: args.all === true, signal: execution?.signal })
          return { workers: workers.map(worker => crew.report(worker)) }
        } },
      { name: 'worker_output', timeoutMs: 30000,
        description: 'Read what a worker has done so far: its recent activity, and its result once it has finished.',
        parameters: { type: 'object', additionalProperties: false, required: ['id'], properties: {
          id: { type: 'string', description: 'Worker id or name.' },
          lines: { type: 'number', description: 'How many recent activity lines. Default 30.' },
        } },
        execute: async args => crew.report(mine(args.id), Math.min(200, Math.max(1, args.lines ?? 30))) },
      { name: 'worker_stop', timeoutMs: 30000,
        description: 'Stop a worker and every worker under it.',
        parameters: { type: 'object', additionalProperties: false, required: ['id'], properties: { id: { type: 'string', description: 'Worker id or name.' } } },
        execute: async args => { const worker = crew.stop(mine(args.id).id); await crew.wait([worker.id], { timeoutMs: 7000 }); return crew.report(worker) } },
      { name: 'worker_list', timeoutMs: 30000,
        description: 'List the team (the standing positions and who each reports to) and the workers started under this session, as a tree.',
        parameters: { type: 'object', additionalProperties: false, properties: {} },
        execute: async () => {
          const root = rootOf(agent.id)
          const branch = parent => crew.childrenOf(parent).map(worker => ({ ...crew.report(worker), role: worker.role, workers: branch({ kind: 'worker', id: worker.id }) }))
          const under = [...sessions.values()].filter(session => rootOf(session.id) === root).flatMap(session => branch({ kind: 'session', id: session.id }))
          return { team: crew.team.map(member => ({ name: member.name, role: member.role, reports_to: member.reportsTo ?? 'lead', cli: member.cli, model: member.model })), workers: under }
        } },
    ]
    const by = `session:${agent.id}`
    tools.push(
      { name: 'task_create', timeoutMs: 30000,
        description: 'Put a task on the crew\'s task board and assign it to a team member (see worker_list for the team). The agent is started on it right away, works with its own reports, and you get a message when the task is finished, in review or blocked. Use this for work that should have a thread the user can follow and comment on; use worker_start for a quick one-off.',
        parameters: { type: 'object', additionalProperties: false, required: ['title'], properties: {
          title: { type: 'string', description: 'Short title.' },
          description: { type: 'string', description: 'Everything the agent needs: goal, context, what done looks like.' },
          assignee: { type: 'string', description: 'Team member\'s name. Leave out to park the task unassigned.' },
          parent: { type: 'string', description: 'Id of the task this is a subtask of, for example T-3.' },
          goal: { type: 'string', description: 'Id of the goal this work serves, for example G-2 (see goal_list). The agent is told the goal behind its task.' },
          project: { type: 'string', description: 'Id of the project it belongs to, for example P-1. The agent then works in that project\'s folder.' },
          hard: { type: 'boolean', description: 'True for a task that needs the agent\'s strongest model from the start. Only matters when the owner gave the agent a "step up to" list.' },
        } },
        execute: async args => board.card(board.create({ ...args, by, cwd: cwdOf(agent) })) },
      { name: 'task_list', timeoutMs: 30000,
        description: 'List the tasks on the crew\'s board that are not closed, with status and assignee.',
        parameters: { type: 'object', additionalProperties: false, properties: { all: { type: 'boolean', description: 'Include done and cancelled tasks.' } } },
        execute: async args => ({ tasks: board.list().filter(task => args.all || !['done', 'cancelled'].includes(task.status)).map(task => `${task.id} [${task.status}] ${task.assignee ?? 'nobody'}: ${task.title}`) }) },
      { name: 'task_search', timeoutMs: 30000,
        description: 'Search the collective\'s own past work: tasks, what was said and decided on them, and goals. Use it before starting something that may have been done or decided already. Plain words work best; the results name the task and quote the place.',
        parameters: { type: 'object', additionalProperties: false, required: ['query'], properties: { query: { type: 'string', description: 'What to look for, in plain words.' }, limit: { type: 'number', description: 'How many results at most (default 8).' } } },
        execute: async args => { const hits = board.search(args.query, args.limit || 8); return { found: hits.length, results: hits.map(hitText) } } },
      { name: 'task_get', timeoutMs: 30000,
        description: 'Read one task: description, subtasks and the recent thread.',
        parameters: { type: 'object', additionalProperties: false, required: ['id'], properties: { id: { type: 'string' } } },
        execute: async args => board.card(board.get(args.id), true) },
      { name: 'task_update', timeoutMs: 30000,
        description: `Comment on a task, or change its status or assignee. A comment wakes the assigned agent with what you wrote. Statuses: ${STATUSES.join(', ')}.`,
        parameters: { type: 'object', additionalProperties: false, required: ['id'], properties: {
          id: { type: 'string' }, comment: { type: 'string', description: 'What to tell the agent or record on the thread.' },
          status: { type: 'string', enum: STATUSES }, assignee: { type: 'string' },
        } },
        execute: async args => {
          if (args.status !== undefined || args.assignee !== undefined) board.update(args.id, { by, status: args.status, assignee: args.assignee })
          if (args.comment) board.comment(args.id, { by, text: args.comment })
          return board.card(board.get(args.id))
        } })
    tools.push(
      { name: 'goal_list', timeoutMs: 30000,
        description: 'List the goals and projects of the collective this session works for, with how many of their tasks are done, and the collectives that exist.',
        parameters: { type: 'object', additionalProperties: false, properties: {} },
        execute: async () => ({ company: company().name, companies: [...companies.values()].map(entry => entry.name),
          goals: board.goalViews().map(goal => `${goal.id} [${goal.status}] ${goal.title} (${goal.done}/${goal.tasks} tasks done)${goal.parent ? `, part of ${goal.parent}` : ''}`),
          projects: [...board.projects.values()].filter(project => !project.archived).map(project => `${project.id} ${project.name}${project.goal ? `, for ${project.goal}` : ''}${project.cwd ? `, in ${project.cwd}` : ''}`) }) },
      { name: 'goal_create', timeoutMs: 30000,
        description: 'Add a goal: what the collective is trying to achieve. Tasks and projects linked to it carry it as their reason.',
        parameters: { type: 'object', additionalProperties: false, required: ['title'], properties: {
          title: { type: 'string' }, description: { type: 'string', description: 'What success looks like.' }, parent: { type: 'string', description: 'Id of the larger goal this one serves.' } } },
        execute: async args => board.saveGoal(args) },
      { name: 'company_use', timeoutMs: 30000,
        description: 'Choose which collective this session works for from now on: its team, tasks, goals and workers. The choice is remembered, also after DSH restarts. Sessions that never chose are in the collective called Main. With lock true the session stays in that collective and cannot be switched away until it is unlocked; lock when the owner asks to keep this session in one collective, and unlock only when the owner asks. Called with no name it only says which collective this session is in.',
        parameters: { type: 'object', additionalProperties: false, properties: { name: { type: 'string', description: 'Collective name, as goal_list shows them.' },
          lock: { type: 'boolean', description: 'true: keep this session in that collective until unlocked.' }, unlock: { type: 'boolean', description: 'true: lift the lock. Only when the owner asks.' } } },
        execute: async args => {
          const root = rootOf(agent.id), now = sessionCompany.get(root)
          const here = companies.get(now?.company) ?? main
          if (args.unlock === true && now) { now.locked = false; saveSessions() }
          if (!String(args.name ?? '').trim()) {
            if (args.lock === true) { sessionCompany.set(root, { company: here.id, locked: true }); saveSessions() }
            return { company: here.name, locked: sessionCompany.get(root)?.locked === true, team: here.crew.team.map(member => member.name) }
          }
          const chosen = findCompany(args.name)
          if (!chosen) throw new Error(`No collective called ${args.name}. Collectives: ${[...companies.values()].map(entry => entry.name).join(', ')}`)
          if (now?.locked && chosen.id !== here.id) throw new Error(`This session is locked to the collective "${here.name}", so it was not switched and nothing was changed. Carry on in "${here.name}". Only if the owner asks to leave it, call company_use with unlock true first.`)
          sessionCompany.set(root, { company: chosen.id, locked: args.lock === true || (now?.locked === true && chosen.id === here.id) })
          saveSessions()
          return { company: chosen.name, locked: sessionCompany.get(root).locked, team: chosen.crew.team.map(member => member.name) }
        } })
    tools.push(
      { name: 'runner_list', timeoutMs: 30000,
        description: 'List the CLIs agents can run on in this collective: the built-in presets (claude, kimi, grok, cursor-agent, codex, hermes, dsh) plus any runner added here, with the command each one builds.',
        parameters: { type: 'object', additionalProperties: false, properties: {} },
        execute: async () => { const crew = company().crew; return { ids: crew.runnerIds(), custom: withoutEnv(crew.runners) } } },
      { name: 'runner_add', timeoutMs: 30000,
        description: 'Add a CLI the team can run agents on, when it is not one of the built-in presets. Give the command and its arguments with {prompt}, {model}, {resume} and {extra} as placeholders; they are filled for each run and a flag left with no value is dropped. It is stored with the collective and offered under Runs on.',
        parameters: { type: 'object', additionalProperties: false, required: ['id', 'bin', 'argv'], properties: {
          id: { type: 'string', description: 'Short id: lowercase letters, digits, dash or underscore.' },
          label: { type: 'string', description: 'What the Org page shows, for example "Hermes".' },
          bin: { type: 'string', description: 'The command to run.' },
          argv: { type: 'array', items: { type: 'string' }, description: 'Its arguments, in order, with the placeholders.' },
          stream: { type: 'string', enum: ['plain', 'ndjson'], description: 'plain shows its text as it arrives; ndjson needs a parser that knows the shape.' },
          parse: { type: 'string', enum: ['claude', 'kimi', 'codex', 'dsh', 'plain'], description: 'Which reader understands its line-by-line JSON.' },
          streamFlags: { type: 'array', items: { type: 'string' }, description: 'Flags added at the end when a run wants line-by-line JSON and did not pass its own output format.' },
          note: { type: 'string', description: 'What was checked, and what still needs checking.' } } },
        execute: async args => {
          if (workerSession()) throw new Error('Only the owner\'s own chat may add a tool, not a worker\'s session.')
          return company().crew.addRunner(args)
        } },
      { name: 'agent_rules', timeoutMs: 30000,
        description: 'What an agent has learned from the owner\'s corrections: the rules it now works by, and the proposals waiting for the owner. Use action "list" for the whole team or "show" for one agent. Only the owner can adopt or turn down a proposal, on the agent\'s page under The Collective → Org; tell them it is waiting there.',
        parameters: { type: 'object', additionalProperties: false, required: ['action'], properties: {
          action: { type: 'string', enum: ['list', 'show'], description: 'list the team, or show one agent.' },
          agent: { type: 'string', description: 'Team member name. Needed for show.' } } },
        execute: async args => {
          const crew = company().crew
          if (args.action === 'show') {
            const agent = String(args.agent ?? '').trim()
            if (!agent) throw new Error('Say which agent')
            return crew.rulesOf(agent)
          }
          if (args.action && args.action !== 'list') throw new Error('Only the owner can adopt or turn down a rule, on the agent\'s page under The Collective → Org')
          return { rules: crew.ruleSummary() }
        } })
    const disposers = []
    for (const tool of tools) {
      // DSH wants plain JSON back, so drop empty fields before handing a result over.
      const execute = async (args, execution) => JSON.parse(JSON.stringify(await tool.execute(args, execution) ?? {}))
      try { disposers.push(agent.ctx.tools.register({ ...tool, execute, output })) }
      catch (error) { log(`could not add ${tool.name} to session ${agent.id}: ${error}`) }
    }
    return () => { for (const dispose of disposers) { try { dispose() } catch { /* the agent is gone */ } } }
  }
  const cwdOf = agent => { try { return agent.session?.header?.cwd ?? agent.session?.header?.workingDirectory } catch { return undefined } }
  const rootOf = id => { for (let seen = 0, at = id; seen < 50; seen++) { const parent = sessions.get(at)?.parent; if (!parent) return at; at = parent } return id }

  // everything is wired now (addresses, sessions, ways of telling people): pass on what was left unsaid at the last stop
  for (const company of companies.values()) company.board.start()

  const pruning = setInterval(pruneSessions, 60000) // also when nobody opens, closes or looks
  pruning.unref?.()
  const undo = new Map()
  for (const agent of ctx.agents.list()) undo.set(agent.id, decorate(agent))
  ctx.on('agent/created', async ({ agent }) => { if (!undo.has(agent.id)) undo.set(agent.id, decorate(agent)); return undefined })
  ctx.on('agent/status', ({ agent, status }) => { const session = sessions.get(agent.id); if (session) session.status = status })
  ctx.on('agent/disposed', ({ agent }) => { undo.get(agent.id)?.(); undo.delete(agent.id); const session = sessions.get(agent.id); if (session) { session.status = 'closed'; closedAt.set(agent.id, Date.now()) } pruneSessions() })

  // ---- web: /crew/api
  const json = (res, status, value) => {
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' })
    res.end(JSON.stringify(value))
  }
  const body = async req => {
    let size = 0; const chunks = []
    for await (const chunk of req) { size += chunk.length; if (size > 512 * 1024) throw new Error('Request too large'); chunks.push(chunk) }
    return chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}
  }
  // Sound from the page's microphone: plain 16-bit samples, at most a minute and a half of them.
  const rawBody = async (req, limit) => {
    let size = 0; const chunks = []
    for await (const chunk of req) { size += chunk.length; if (size > limit) throw new Error('That recording is too long. Keep it under a minute.'); chunks.push(chunk) }
    return Buffer.concat(chunks)
  }
  // Speech to text on this computer, if the owner set it up with add-voice.sh. Nothing is sent anywhere.
  const voice = new Voice({ log })
  // Text to speech on this computer, from the same optional install.
  const talker = new Speaker({ log })
  // A page may change things only if it is this DSH's own page; a worker's `crew` command proves itself with its own pass.
  // A request that carries a worker's pass is that worker, never the page, whatever other headers it sends.
  const fromPage = req => req.headers['x-crew-request'] === '1' && !req.headers['x-crew-ticket']
    &&(req.headers.origin === undefined || (() => { try { return new URL(req.headers.origin).host === req.headers.host } catch { return false } })())
  // The running worker whose pass the request carries, and the collective it belongs to.
  const callerOf = req => {
    const ticket = req.headers['x-crew-ticket']
    if (typeof ticket !== 'string' || !ticket) return undefined
    for (const company of companies.values()) {
      const worker = company.crew.get(company.crew.tickets.get(ticket))
      if (worker?.status === 'running') return { worker, company }
    }
    return undefined
  }
  const fromWorker = req => Boolean(callerOf(req))
  // The owner's secret, sent as the x-crew-owner-token header or the crew_owner_token cookie. Both sides are hashed first,
  // so the comparison takes the same time whatever was sent, of whatever length.
  const sameSecret = given => typeof given === 'string' && given !== '' && timingSafeEqual(createHash('sha256').update(given).digest(), createHash('sha256').update(ownerToken).digest())
  const cookieOf = (req, name) => {
    for (const part of String(req.headers.cookie ?? '').split(';')) {
      const at = part.indexOf('=')
      if (at > 0 && part.slice(0, at).trim() === name) return part.slice(at + 1).trim()
    }
    return undefined
  }
  const hasOwnerToken = req => sameSecret(req.headers['x-crew-owner-token']) || sameSecret(cookieOf(req, 'crew_owner_token'))
  // With no DSH sign-in to lean on, only this computer may ask, and only by a name that means this computer. That stops
  // a web page elsewhere from reaching the crew by pointing a name of its own at 127.0.0.1.
  const ownHost = (() => { try { return new URL(origin).hostname.toLowerCase() } catch { return '' } })()
  const localHost = host => {
    let name
    try { name = new URL(`http://${host}`).hostname.toLowerCase() } catch { return false }
    return name === 'localhost' || name === '[::1]' || /^127(\.\d{1,3}){3}$/.test(name) || (Boolean(ownHost) && name === ownHost)
  }
  // What a running agent may send when it starts a helper. Anything else in the request is dropped: a helper cannot
  // be tied to somebody else's task, pick up somebody else's session, or be given its own environment.
  const START_FIELDS = ['cli', 'prompt', 'model', 'extra_args', 'command', 'as', 'name', 'role', 'reports_to', 'cwd']
  const only = (input, keys) => Object.fromEntries(keys.filter(key => input?.[key] !== undefined).map(key => [key, input[key]]))
  // Every model this DSH can use right now, asked from DSH itself (built-in DeepSeek ones included); the settings file is the fallback.
  let dshList = dshModels(), dshAt = 0
  const refreshModels = async () => {
    if (Date.now() - dshAt < 60000) return
    dshAt = Date.now()
    const llm = ctx.get?.('llm')
    if (!llm?.listProviders) return
    const models = []
    for (const provider of llm.listProviders()) {
      try { for (const model of await llm.listModels(provider.id)) models.push({ value: `${provider.id}:${model.id}`, label: `${provider.name || provider.id} · ${model.name || model.id}` }) }
      catch { /* a provider that cannot list right now is left out */ }
    }
    if (models.length) dshList = { models, fallback: dshModels().fallback }
  }
  const addCompany = name => {
    if ([...companies.values()].some(entry => entry.name.toLowerCase() === name.toLowerCase())) throw new Error(`There is already a collective called ${name}`)
    let id = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'company'
    const retired = new Set()
    try { for (const entry of createRequire(import.meta.url)('node:fs').readdirSync(join(baseDir, 'companies', '.deleted'))) retired.add(entry.replace(/-\d+$/, '')) } catch { /* no deleted collectives */ }
    while (companies.has(id) || retired.has(id)) id += '-2'
    const fresh = !existsSync(join(baseDir, 'companies', id))
    const made = makeCompany(id, name)
    made.fresh = fresh
    saveCompanies()
    return made
  }
  /** Take back a collective that was only just added and never got its team: off the list, out of the saved list, off the disk. */
  const dropNewCompany = company => {
    try { company.board.stop() } catch (error) { log(`could not stop the board of ${company.name}: ${error}`) }
    try { company.crew.close() } catch (error) { log(`could not close ${company.name}: ${error}`) }
    companies.delete(company.id)
    saveCompanies()
    // only a folder this very attempt made is removed: one that was already there is somebody's, and stays as it was
    if (company.fresh) { try { rmSync(company.crew.stateDir, { recursive: true, force: true }) } catch (error) { log(`could not remove ${company.crew.stateDir}: ${error}`) } }
  }

  // ---- collective builder: a conversation with a model that asks what you want and proposes a collective to create
  const builderFile = join(baseDir, 'builder.json')
  let builder
  try { builder = JSON.parse(readFileSync(builderFile, 'utf8')) || undefined } catch { /* none yet */ }
  const saveBuilder = () => writeFileSync(builderFile, JSON.stringify(builder ?? null, null, 1))
  if (builder?.busy) { builder.busy = false; builder.messages.push({ role: 'note', text: 'The Queen was cut off by a restart. Send your message again.' }) }
  const builderBrief = () => [
    'You are the Queen inside The Collective. Your job in this conversation is to help the owner set up a "collective": a team of AI agents with a reporting line, the goals they work towards, and optionally projects and routines.',
    queen.settings.instructions,
    'How to work:',
    '- Talk to the owner in short, plain sentences. No jargon.',
    '- Ask ONE question at a time and wait for the answer. Ask only what you need: what the collective is for, what the main goals are, what kinds of work need doing, and anything that repeats on a schedule. Five or six questions is usually enough; fewer if the owner has already told you.',
    '- Do not use any tools or run any commands. Only talk.',
    '- The collective is run as a military chain of command. Every agent has exactly one commanding officer. Nobody commands more than five agents directly: if there would be more, add a level. Orders go down one level at a time and reports come back up one level at a time, so never make an agent report to someone two levels up.',
    '- Start each agent\'s "role" with its rank, then its job: "Commander" for the top agent (name it Commander), "Captain" for a head, "Sergeant" for a department lead, "Specialist" for an agent that does hands-on work, "Private" for a helper under a specialist. Ranks go in the role only; names stay the real job names.',
    '- Write each agent\'s "instructions" as standing orders: what it is responsible for, who it commands by name, and what its report up the chain must contain.',
    '- Build a deep chain of command, not one boss with everybody under it. The levels are: the top agent; under it a few heads, each over a group of related departments (for example an Engineering-Head and a Quality-Head); under each head its department leads; under each lead the agents that do the hands-on work. Anything but a very small collective (three hands-on agents or fewer, or the owner asks for flat) has all four levels.',
    '- Keep the size sensible: unless the owner asks for a big collective, stay under about 25 agents, and have one test department, not several.',
    '- Use only real jobs: the kinds of work the owner named. Never invent job titles to fill the chart. When a department needs more hands, add more of the SAME job and number them: Tester-1, Tester-2, Tester-3.',
    '- Testing is the biggest department. Give the test lead at least three testers, and give every tester two or three helpers of its own that report to that tester (Tester-1-A, Tester-1-B, and so on), so a tester splits its testing between its helpers and they all run at the same time. That makes testing five levels deep. Do the same for any other job the owner says is heavy.',
    '- One of your questions must be how the owner wants the collective organised: which departments, and who should be in charge of each. Suggest a structure for them to say yes or no to.',
    '- Write each agent\'s "instructions" for its place in the chain. The top agent, the heads and the leads do not do the hands-on work: they split a task into parts, hand each part to one of their own reports with `collective task new --to NAME`, check what comes back, and report up. Name each lead\'s reports in its instructions. A worker does its part and reports to its lead. A tester with helpers splits its testing between them, does the final check itself, and reports to the test lead.',
    '- Before the plan block, show the chain of command as an indented list, one agent per line under its boss, so the owner can see who reports to whom.',
    '- When you know enough, propose the collective. Describe it in a few plain lines, then give the full plan as one fenced block that starts with ```collective and contains only JSON in exactly this shape:',
    '```collective',
    JSON.stringify({ name: 'Collective name', agents: [{ name: 'Short-Name', role: 'what it is for', reportsTo: 'name of its boss, or empty if it reports to the owner', runsOn: 'dsh', model: '', instructions: 'how this agent should always work' }],
      goals: [{ title: 'A goal', description: 'what success looks like', parent: 'title of the bigger goal, or empty' }],
      projects: [{ name: 'Project', goal: 'title of its goal', folder: 'absolute folder the agents work in, or empty' }],
      routines: [{ title: 'What to do each time', description: 'details', assignee: 'agent name', minutes: 60, dailyAt: '' }],
      firstTasks: [{ title: 'A first task', description: 'details', assignee: 'agent name', goal: 'title of its goal' }] }, null, 1),
    '```',
    '- Rules for the plan: agent names are short, with no spaces (use a dash). At least one agent reports to the owner. A manager\'s reports name it in reportsTo. For a routine give either minutes or dailyAt ("HH:MM"), not both. Leave out projects, routines or firstTasks if there are none (use an empty list).',
    `- "runsOn" is one of: ${main.crew.runnerIds().join(', ')}. "dsh" means DSH itself running one of its models. The owner chooses what each rank runs on in a table on this page, and that choice replaces whatever the plan says, so do NOT ask what the agents should run on: use "dsh" with an empty model everywhere unless the owner tells you otherwise in the chat. Never choose a paid model for them.`,
    `- For a "dsh" agent, "model" is empty (the DSH default) or exactly one of these values: ${dshList.models.slice(0, 60).map(entry => entry.value).join(', ') || '(none listed)'}. For claude, kimi or grok, leave "model" empty unless the owner names one.`,
    '- After the plan, tell the owner they can press "Create this collective" below it, or ask you for changes. Every time the plan changes, give the whole block again.',
    `Collectives that already exist (pick a different name): ${[...companies.values()].map(entry => entry.name).join(', ')}.`,
  ].join('\n')
  const planIn = text => {
    const found = [...String(text).matchAll(/```(?:collective|company)\s*([\s\S]*?)```/g)].at(-1)
    if (!found) return undefined
    try { const plan = JSON.parse(found[1]); return plan && typeof plan === 'object' && Array.isArray(plan.agents) ? plan : undefined } catch { return undefined }
  }
  const builderTurn = text => {
    if (queen.stopped) {
      builder.messages.push({ role: 'note', text: 'Stop everything is still in force, so the Queen could not run. Say "resume" to let her run again.' })
      saveBuilder()
      return
    }
    const prompt = builder.sessionId ? text : `${builderBrief()}\n\n${text}`
    const folder = join(baseDir, 'builder')
    mkdirSync(folder, { recursive: true })
    const acting = builder.company ? companies.get(builder.company) : undefined
    queenCrew.runners = [...(acting ? acting.crew.runners : main.crew.runners)]
    const worker = queenCrew.start({ cli: builder.cli ?? queen.settings.cli, model: builder.model ?? queen.settings.model, access: queen.settings.access === 'default' ? undefined : queen.settings.access, prompt, name: QUEEN_BUILDER_NAME, role: 'asks what you want and proposes a collective', resume: builder.sessionId, cwd: folder }, { kind: 'board', id: 'queen-builder' })
    if (worker.status === 'running') builder.busy = worker.id
    else builder.messages.push({ role: 'note', text: `The Queen could not start: ${queenCrew.eventsOf(worker.id, 0).filter(event => event.kind === 'error' || event.kind === 'note').map(event => event.text).join(' ') || worker.status}` })
    saveBuilder()
  }
  queenCrew.finishHooks.push(worker => {
    if (!builder || builder.busy !== worker.id) return
    builder.busy = false
    if (worker.sessionId) builder.sessionId = worker.sessionId
    if (worker.status === 'done' && worker.result) {
      const plan = planIn(worker.result)
      if (plan) builder.plan = plan
      builder.messages.push(queenBuilderMessage(String(worker.result).replace(/```(?:collective|company)[\s\S]*?```/g, '').replace(/\n{3,}/g, '\n\n').trim() || 'Here is the plan.', Boolean(plan)))
    } else if (worker.status === 'stopped' && queen.stopped) {
      builder.messages.push({ role: 'note', text: 'The owner used stop everything, so this answer was stopped. Say "resume" to let the Queen run again.' })
    } else if (worker.status !== 'stopped') {
      builder.messages.push({ role: 'note', text: `The Queen stopped without an answer (${worker.status}). ${queenCrew.eventsOf(worker.id, 0).filter(event => event.kind === 'error' || event.kind === 'note').map(event => event.text).slice(-2).join(' ')}` })
    }
    saveBuilder()
  })
  // What each rank runs on. The owner fills this in on the builder page; an empty rank keeps what the plan says.
  const RANKS = ['commander', 'captain', 'sergeant', 'specialist', 'private']
  const ranksFile = join(baseDir, 'ranks.json')
  let ranks = {}
  try { ranks = JSON.parse(readFileSync(ranksFile, 'utf8')) || {} } catch { /* not set yet */ }
  const setRanks = input => {
    const next = {}
    for (const rank of RANKS) {
      const cli = String(input?.[rank]?.cli ?? '').trim(), model = String(input?.[rank]?.model ?? '').trim()
      if (cli && !main.crew.runnerIds().includes(cli)) throw new Error(`${cli} is not something agents can run on`)
      if (cli) next[rank] = { cli, ...(model ? { model } : {}) }
    }
    ranks = next
    writeFileSync(ranksFile, JSON.stringify(ranks, null, 1))
  }
  // ---- the owner's own list of models: what each is like (their figures, not ours) and how they rank them for each use.
  // Nothing here chooses a model for anyone: the page shows it where a model is picked.
  const bookFile = join(baseDir, 'models.json')
  let book = readJson(bookFile, { models: [], uses: [] }, log)
  if (!Array.isArray(book?.models) || !Array.isArray(book?.uses)) book = { models: [], uses: [] }
  const setBook = input => {
    const figure = value => value === '' || value === undefined || value === null || !(Number(value) >= 0) ? undefined : Number(value)
    const seen = new Set(), models = []
    for (const entry of Array.isArray(input?.models) ? input.models.slice(0, 200) : []) {
      const cli = String(entry?.cli ?? '').trim(), model = String(entry?.model ?? '').trim()
      if (!cli) continue
      if (![...companies.values()].some(entry => entry.crew.runnerIds().includes(cli))) throw new Error(`${cli} is not something agents can run on`)
      const key = `${cli}|${model}`
      if (seen.has(key)) continue
      seen.add(key)
      models.push({ cli, model, note: String(entry.note ?? '').trim().slice(0, 300) || undefined, score: figure(entry.score), priceIn: figure(entry.priceIn), priceCached: figure(entry.priceCached), priceOut: figure(entry.priceOut) })
    }
    const names = new Set(), uses = []
    for (const entry of Array.isArray(input?.uses) ? input.uses.slice(0, 30) : []) {
      const name = String(entry?.name ?? '').trim().slice(0, 60)
      if (!name || names.has(name.toLowerCase())) continue
      names.add(name.toLowerCase())
      uses.push({ name, order: [...new Set((Array.isArray(entry.order) ? entry.order : []).map(String))].filter(key => seen.has(key)) })
    }
    book = { models, uses }
    writeJson(bookFile, book, 1)
  }
  /** The rank of each agent in a plan: the word its role starts with, or else its place in the chain. */
  const rankOf = (agent, agents) => {
    const named = RANKS.find(rank => String(agent.role ?? '').trim().toLowerCase().startsWith(rank))
    if (named) return named
    const name = entry => String(entry.name ?? '').trim().toLowerCase(), bossOf = entry => String(entry.reportsTo ?? '').trim().toLowerCase()
    const bossFor = entry => agents.find(other => other !== entry && name(other) === bossOf(entry))
    const under = entry => agents.filter(other => other !== entry && bossOf(other) === name(entry))
    let depth = 0
    for (let cursor = bossFor(agent); cursor && depth < 12; cursor = bossFor(cursor)) depth++
    const reports = under(agent)
    if (depth === 0) return 'commander'
    if (!reports.length) return depth >= 4 ? 'private' : 'specialist'
    if (depth >= 3) return 'specialist' // a hands-on agent with helpers of its own
    if (depth === 2) return 'sergeant'
    return reports.some(report => under(report).length) ? 'captain' : 'sergeant'
  }
  /** The plan as it will be created: each agent given its rank and what the owner chose for that rank. */
  const withRanks = plan => {
    if (!plan || !Array.isArray(plan.agents)) return plan
    return { ...plan, agents: plan.agents.map(agent => {
      const rank = rankOf(agent, plan.agents), chosen = ranks[rank]
      return chosen ? { ...agent, rank, runsOn: chosen.cli, model: chosen.model ?? '' } : { ...agent, rank }
    }) }
  }
  /** The above-first first-task batch, checked before a builder collective is created. */
  const builderStartView = rawPlan => {
    const plan = withRanks(rawPlan), ladder = main.board.escalationView().hive, batch = []
    const agents = new Map((plan?.agents ?? []).map(agent => [String(agent.name ?? '').trim().replace(/\s+/g, '-').toLowerCase(), agent]))
    for (const task of plan?.firstTasks ?? []) {
      const agent = agents.get(String(task.assignee ?? '').trim().replace(/\s+/g, '-').toLowerCase())
      if (!agent) continue
      // A generated builder plan does not carry startStep/maxStep, and its first tasks do not carry hard.
      const step = 0
      if (step <= 0 || !ladder.length) continue
      const on = ladder[step]
      batch.push({ agent: String(agent.name).trim().replace(/\s+/g, '-'), step, on: on.model ? `${on.cli} · ${on.model}` : on.cli })
    }
    return { aboveStart: batch.length, batch, words: main.board.bulkStartWords(batch) }
  }
  /** Turn the builder's plan into a real collective. Everything is checked by the same code the page uses. */
  const createFromPlan = (rawPlan, startTasks, asWritten = false) => {
    const plan = asWritten ? rawPlan : withRanks(rawPlan)
    const name = String(plan.name ?? '').trim()
    if (!name) throw new Error('The plan has no collective name. Ask the builder to name it.')
    const words = value => String(value ?? '').trim()
    const agents = (plan.agents ?? []).filter(agent => words(agent.name))
    if (!agents.length) throw new Error('The plan has no agents.')
    const team = agents.map(agent => {
      const cli = main.crew.runnerIds().includes(words(agent.runsOn ?? agent.cli)) ? words(agent.runsOn ?? agent.cli) : 'dsh'
      const model = words(agent.model)
      return { name: words(agent.name).replace(/\s+/g, '-'), role: words(agent.role), reportsTo: words(agent.reportsTo).replace(/\s+/g, '-') || undefined, cli,
        model: cli === 'dsh' && model && !dshList.models.some(entry => entry.value === model) ? undefined : model || undefined, instructions: words(agent.instructions) || undefined,
        // only a collective the owner saved brings its step-up lists along; a plan written by a model never chooses them
        stepUp: asWritten && Array.isArray(agent.stepUp) ? agent.stepUp.map(step => ({ cli: words(step?.runsOn ?? step?.cli), model: words(step?.model) })).filter(step => main.crew.runnerIds().includes(step.cli)) : undefined }
    })
    // a team already known to be bad is refused before anything is made for it ...
    const taken = new Set()
    for (const { name: member } of team) { if (taken.has(member.toLowerCase())) throw new Error(`Two team members are called ${member}`); taken.add(member.toLowerCase()) }
    const company = addCompany(name)
    const { crew, board } = company
    const skipped = []
    const attempt = (what, work) => { try { return work() } catch (error) { skipped.push(`${what}: ${error.message ?? error}`) } }
    // ... and one the crew itself refuses takes the new collective back with it: no empty collective is left behind
    try { crew.setTeam(team) } catch (error) { dropNewCompany(company); throw error }
    const goalIds = new Map()
    for (const goal of plan.goals ?? []) attempt(`goal ${goal.title}`, () => goalIds.set(words(goal.title).toLowerCase(), board.saveGoal({ title: goal.title, description: goal.description }).id))
    for (const goal of plan.goals ?? []) if (words(goal.parent) && goalIds.has(words(goal.parent).toLowerCase())) attempt(`goal ${goal.title}`, () => board.saveGoal({ id: goalIds.get(words(goal.title).toLowerCase()), parent: goalIds.get(words(goal.parent).toLowerCase()) }))
    const goalOf = title => goalIds.get(words(title).toLowerCase())
    for (const project of plan.projects ?? []) attempt(`project ${project.name}`, () => board.saveProject({ name: project.name, goal: goalOf(project.goal), cwd: words(project.folder) || undefined }))
    for (const routine of plan.routines ?? []) attempt(`routine ${routine.title}`, () => board.saveRoutine({ title: routine.title, description: routine.description, assignee: words(routine.assignee).replace(/\s+/g, '-') || undefined,
      ...(words(routine.dailyAt) ? { dailyAt: words(routine.dailyAt) } : { minutes: Number(routine.minutes) > 0 ? Number(routine.minutes) : 1440 }), enabled: false }))
    if (startTasks) for (const task of plan.firstTasks ?? []) attempt(`task ${task.title}`, () => board.create({ title: task.title, description: task.description, assignee: words(task.assignee).replace(/\s+/g, '-') || undefined, goal: goalOf(task.goal), by: 'you' }))
    return { id: company.id, name, skipped }
  }
  /** A collective as a file to keep or pass on: its team, goals, projects and routines. No tasks, runs, spend or folders. */
  const exportPlan = ({ name, crew, board }) => {
    const goalTitle = id => board.goals.get(id)?.title
    return {
      format: 'the-collective/1', name,
      agents: crew.team.map(member => ({ name: member.name, role: member.role, reportsTo: member.reportsTo, runsOn: member.cli, model: member.model, stepUp: member.stepUp?.length ? member.stepUp.map(step => ({ runsOn: step.cli, model: step.model })) : undefined, instructions: member.instructions })),
      goals: [...board.goals.values()].map(goal => ({ title: goal.title, description: goal.description, parent: goalTitle(goal.parent) })),
      projects: [...board.projects.values()].filter(project => !project.archived).map(project => ({ name: project.name, goal: goalTitle(project.goal) })),
      routines: [...board.routines.values()].map(routine => ({ title: routine.title, description: routine.description, assignee: routine.assignee, ...(routine.every?.dailyAt ? { dailyAt: routine.every.dailyAt } : { minutes: routine.every?.minutes }) })),
    }
  }
  const builderView = () => builder ? { cli: builder.cli, model: builder.model, messages: builder.messages, busy: Boolean(builder.busy), plan: withRanks(builder.plan), created: builder.created } : undefined

  const clientFile = fileURLToPath(new URL('./client.js', import.meta.url))
  const checkingTools = new Set()
  // Places that are nearly full, in plain words for the owner. Measured at most twice a minute; nothing is deleted.
  const diskSeenBy = new Map() // one answer per collective: they need not be on the same disk
  const lowDisk = stateDir => {
    let diskSeen = diskSeenBy.get(stateDir) ?? { at: 0, low: [] }
    if (Date.now() - diskSeen.at > 30000) { try { diskSeen = { at: Date.now(), low: machineState({ stateDir }).filter(place => place.low).map(place => ({ what: place.what, words: place.words })) } } catch { diskSeen = { at: Date.now(), low: [] } } }
    diskSeenBy.set(stateDir, diskSeen)
    return diskSeen.low
  }
  const resumeApprovals = new Map()
  const resumeFingerprint = batch => createHash('sha256').update(JSON.stringify(batch ?? [])).digest('base64url')
  // One live owner approval per collective and action. The token approves only this exact above-first batch, once.
  const bulkApprovals = new Map()
  const bulkFingerprint = (action, batch) => {
    const exact = (batch ?? []).map(entry => ({ id: entry.id, agent: entry.agent, step: entry.step, on: entry.on }))
      .sort((left, right) => JSON.stringify(left).localeCompare(JSON.stringify(right)))
    return createHash('sha256').update(JSON.stringify({ action, batch: exact })).digest('base64url')
  }
  const bulkConfirmation = (company, action, view, supplied) => {
    if (view.batch.length < 2) return undefined
    const key = `${company.id}:${action}`, fingerprint = bulkFingerprint(action, view.batch), previous = bulkApprovals.get(key)
    if (typeof supplied === 'string' && supplied && previous?.token === supplied && previous.fingerprint === fingerprint && Date.now() - previous.at < 120000) {
      bulkApprovals.delete(key)
      return undefined
    }
    const token = randomBytes(24).toString('base64url')
    bulkApprovals.set(key, { at: Date.now(), fingerprint, token })
    return { error: 'Starting these agents above the first step needs your confirmation. Nothing was created.', confirmation: true, token, batch: view.batch, words: view.words }
  }
  const state = ({ id, crew, board }, { allWorkers = false } = {}) => {
    refreshModels().catch(error => log(`models: ${error}`))
    pruneSessions()
    const workers = crew.list()
    const roots = new Set(workers.map(worker => worker.root)) // of every run, so a session stays listed after its runs are trimmed
    return {
      // Only the newest ended runs are sent, unless all are asked for: the spend, the limits and the health count from the crew itself.
      workers: (allWorkers ? workers : stateWorkers(workers)).map(worker => crew.summary(worker)),
      sessions: [...sessions.values()].filter(session => roots.has(rootOf(session.id))).map(session => ({ ...session, root: rootOf(session.id) })),
      disk: lowDisk(crew.stateDir),
      copyDisk: copyUsageSummary(join(crew.stateDir, 'copies')),
      team: crew.team, clis: crew.runnerIds(), runners: crew.runnerList(), rules: crew.ruleSummary(), toolLimits: board.toolLimits(), now: new Date().toISOString(), dsh: dshList, pageVersion: pageVersion(clientFile),
      agents: board.agents(), tasks: board.list().map(task => board.summary(task)), statuses: STATUSES,
      escalation: board.escalationView(), bulkStart: board.bulkStartView(),
      approvals: [...board.approvals.values()].filter(approval => approval.status === 'pending' || Date.now() - Date.parse(approval.answeredAt) < 86400000),
      spendUsd: board.spendAll(), settings: board.settings, maxRunning: crew.maxRunning, maxRunMinutes: crew.maxRunMinutes, quietMinutes: crew.quietMinutes, loopLimit: crew.loopLimit,
      goals: board.goalViews(), projects: [...board.projects.values()], routines: [...board.routines.values()],
      builder: builderView(), ranks, rankNames: RANKS, modelBook: book, voice: { ...voice.status(), speech: talker.status() },
      company: id, companies: [...companies.values()].map(entry => ({ id: entry.id, name: entry.name, needs: entry.board.needsCount(), working: entry.crew.running().length })),
    }
  }
  const stateSent = new WeakMap() // collective -> the stamp and tag of the state the owner's page was last sent
  /**
   * What the owner's state is made of, in short: equal stamps mean an equal state. Whatever state() or the queen's view
   * reads must show up here. What is small is taken whole. Tasks count by the board's saves, and by the fields that can
   * move without one; a run by the count of its events, and whole while it is going. A stamp that changes for nothing only
   * costs a rebuild, so when in doubt, add to it.
   */
  const stateStamp = ({ crew, board }, workHealth) => {
    refreshModels().catch(error => log(`models: ${error}`)) // looking at the state is what keeps this list fresh
    pruneSessions()
    const hash = createHash('sha1')
    // every collective, not only this one: the queen's view and the list of collectives say what waits in each
    for (const { id, name, crew, board } of companies.values()) {
      for (const task of board.tasks.values()) {
        hash.update(`${task.id}|${task.status}|${task.assignee}|${task.updatedAt}|${task.waiting}|${task.activeRun}|${task.queued}|${task.pendingWake}|${task.stoppedByOwner}|${task.setAside?.at}|${task.bossTold}|${task.failed?.run}|${task.copy?.branch}|${task.copy?.merged}|${task.thread.length}|${task.runs.length}|${task.group ? board.groupState(task) : ''}|${task.emergency}|${task.ownerHold}|${task.level ? JSON.stringify(task.level) : ''}\n`)
      }
      hash.update(JSON.stringify([id, name, board.revision, crew.team, crew.runnerIds(), crew.running().length, [...board.approvals.values()].filter(approval => approval.status === 'pending' || Date.now() - Date.parse(approval.answeredAt) < 86400000)]))
    }
    for (const worker of crew.workers.values()) {
      hash.update(worker.status === 'running' ? JSON.stringify(crew.summary(worker)) : `${worker.id}|${worker.status}|${worker.member}|${worker.costUsd}|${worker.tokens}|${worker.usage?.input}|${worker.usage?.cached}|${worker.usage?.output}|${worker.count}|${worker.lastAt}\n`)
    }
    hash.update(JSON.stringify(board.toolLimits()))
    const { settings, pending, pendingResume, chatSession, chatLog, morning, deskSession } = queen // all that queen.view() is made of, besides the boards
    hash.update(JSON.stringify([
      new Date().toISOString().slice(0, 7), board.spendAll(), board.settings, board.escalationView(), board.bulkStartView(), [...board.goals.values()], [...board.projects.values()], [...board.routines.values()],
      crew.runnerList(), crew.ruleSummary(), crew.maxRunning, crew.maxRunMinutes, crew.quietMinutes, crew.loopLimit, lowDisk(crew.stateDir),
      [...sessions.values()], dshList, pageVersion(clientFile), builderView(), ranks, book, voice.status(), talker.status(),
      settings, queen.stopped, Boolean(pending || pendingResume), chatSession?.cli, chatSession?.model, Boolean(chatSession?.sessionId), chatLog, morning, deskSession, queenCrew.runnerList(),
    ]))
    hash.update(JSON.stringify(copyUsageSummary(join(crew.stateDir, 'copies'))))
    hash.update(JSON.stringify(workHealth)) // who has stalled and the last day's work: both move with the clock alone
    return hash.digest('base64url')
  }
  // Which tasks a running agent may see in a list: the ones it has a say over (its own, the ones it handed out, those
  // of the agents directly under it) and the ones its own task is a part of. The same rule as for reading one task.
  const seenBy = (board, worker) => {
    const member = worker.member ?? worker.actsFor, above = new Set()
    // a helper works on the task of whoever started it
    let taskId; for (let at = worker, hops = 0; at && hops < 20 && !taskId; at = at.parent?.kind === 'worker' ? board.crew.get(at.parent.id) : undefined, hops++) taskId = at.taskId
    for (let at = board.tasks.get(board.tasks.get(taskId)?.parent), hops = 0; at && hops < 50; at = board.tasks.get(at.parent), hops++) above.add(at.id)
    return task => { try { return above.has(task.id) || board.allows(task, { member, taskId }) } catch { return false } }
  }
  // DSH 0.3 asks every route to sign in through DSH unless the route says otherwise. An agent's request carries its own
  // ticket instead (x-crew-ticket), which this handler checks itself, so those requests are let through to it; every other
  // request still needs the owner's DSH sign-in. Older DSH ignores `auth`.
  const ticketOf = headers => { const value = typeof headers?.get === 'function' ? headers.get('x-crew-ticket') : headers?.['x-crew-ticket']; return Array.isArray(value) ? value[0] : value }
  const crewAuth = request => ticketOf(request?.headers) ? 'anonymous' : 'required'
  // DSH 0.3's connection.admit() reads connection.authentication on the caller's context, so bind an optional
  // sub-scope when both services are present (older DSH lacks connection.authentication and uses ctx.get('connection')).
  let admittedConnection
  if (typeof ctx.inject === 'function') {
    ctx.inject(['connection', 'connection.authentication'], c => {
      admittedConnection = c.connection
      c.effect?.(() => () => { if (admittedConnection === c.connection) admittedConnection = undefined })
    })
  }
  const stopHttp = ctx.webServer.register({ kind: 'prefix', path: '/crew', auth: crewAuth, handler: async (req, res, peer) => {
    const url = new URL(req.url ?? '/', 'http://localhost')
    // Behind a reverse proxy the address can keep the proxy's own prefix (/dsh/crew/api/…): the route is what follows /crew/api/.
    const apiAt = url.pathname.indexOf('/crew/api/')
    const parts = apiAt < 0 ? [] : url.pathname.slice(apiAt + '/crew/api/'.length).split('/').filter(Boolean)
    const method = req.method ?? 'GET'
    try {
      if (apiAt < 0) { json(res, 404, { error: 'Not found' }); return }
      // Same door as the rest of DSH: a signed-in browser of this DSH, or a worker the crew started.
      // A request with a worker's pass skipped DSH's own sign-in, so a pass that is not a running worker's is refused
      // here: one this collective never handed out, and one whose worker has ended. It never goes on as the owner.
      if (req.headers['x-crew-ticket'] !== undefined && !fromWorker(req)) { json(res, 403, { error: 'That pass is not a running worker\'s.' }); return }
      if (!fromWorker(req)) {
        const connection = admittedConnection ?? ctx.get('connection')
        const address = req.socket?.remoteAddress ?? ''
        // DSH 0.3 answers through admit; older DSH through requestRejection. With neither, a browser DSH signed in itself
        // comes with who it is (peer), and any other request is held to this computer.
        const rejected = typeof connection?.admit === 'function' ? connection.admit({ headers: req.headers, method, url: req.url, socket: req.socket }).rejection
          : connection?.requestRejection ? connection.requestRejection({ headers: req.headers })
          : peer ? undefined
          : /^(::1|127\.|::ffff:127\.)/.test(address) && localHost(req.headers.host) ? undefined : 403
        if (rejected) { json(res, rejected, { error: 'Open DSH in this browser first' }); return }
        // With no DSH sign-in at all, being on this computer is not being the owner: a worker's shell is on it too. So the
        // owner is whoever holds the secret this start made, and without it nothing is shown and nothing is changed.
        if (typeof connection?.admit !== 'function' && !connection?.requestRejection && !peer && !hasOwnerToken(req)) { json(res, 403, { error: 'This DSH has no sign-in, so the owner token is needed: send the one in the owner-token file of the state folder as x-crew-owner-token.' }); return }
      }
      // Which collective: the one the worker belongs to, or the one the page names.
      const named = url.searchParams.get('c')
      const company = callerOf(req)?.company || companies.get(named) || main
      // A page still pointing at a collective that was deleted must not write into Main by mistake.
      if (method !== 'GET' && named && !callerOf(req) && !companies.has(named) && parts[0] !== 'companies') { json(res, 404, { error: 'That collective no longer exists. Pick another one.' }); return }
      const { crew, board } = company
      if (method === 'GET' && parts[0] === 'state') {
        // A page that already has this exact state is told so in a few bytes, instead of being sent the whole board again.
        // For the owner that is settled before the state is built, when nothing it is made of has changed since it was last sent.
        // ?allWorkers=1 asks for every run, not only the newest ended ones. That answer has a tag of its own, so it neither
        // reads nor writes what the ordinary poll was last sent.
        const allWorkers = url.searchParams.get('allWorkers') === '1'
        const owner = !callerOf(req), workHealth = owner ? company.board.workHealth() : undefined, stamp = owner && !allWorkers ? stateStamp(company, workHealth) : undefined, sent = stateSent.get(company)
        if (owner && !allWorkers && sent?.stamp === stamp && url.searchParams.get('since') === sent.tag) { json(res, 200, { same: true, tag: sent.tag }); return }
        // an agent's corner is cut out of all the runs first, so its own helpers are not lost among everybody's
        let value = state(company, { allWorkers: allWorkers || !owner })
        if (!callerOf(req)) value = { ...value, queen: queen.view(), workHealth } // the badge on the page reads the summary here, not from health
        // an agent's own `crew` command gets the board, not the owner's private things
        if (callerOf(req)) {
          // ... and of the board only its own corner: its tasks, its own run and the helpers it started, and who is on the team
          const me = callerOf(req).worker, sees = seenBy(company.board, me)
          value = { ...value, tasks: value.tasks.filter(task => sees(company.board.tasks.get(task.id) ?? task)), workers: (mine => allWorkers ? mine : stateWorkers(mine))(value.workers.filter(worker => worker.id === me.id || company.crew.isUnder(worker.id, me.id))),
            agents: value.agents.map(({ name, role, reportsTo, paused }) => ({ name, role, reportsTo, paused })), team: value.team.map(({ name, role, reportsTo }) => ({ name, role, reportsTo })) /* who is who, never their instructions, options or prices */, sessions: [], routines: [], spendUsd: undefined, rules: undefined, toolLimits: undefined, bulkStart: undefined }
        }
        if (callerOf(req)) { const mine = callerOf(req).worker.member ?? callerOf(req).worker.actsFor; value = { ...value, settings: { ...value.settings, notifyUrl: undefined }, builder: undefined, modelBook: undefined, companies: value.companies.map(({ id, name }) => ({ id, name })), approvals: value.approvals.filter(entry => entry.by === mine) } }
        const tag = createHash('sha1').update(JSON.stringify({ ...value, now: undefined })).digest('base64url')
        if (owner && !allWorkers) stateSent.set(company, { stamp, tag })
        if (tag && url.searchParams.get('since') === tag) { json(res, 200, { same: true, tag }); return }
        json(res, 200, { ...value, tag }); return
      }
      if (method === 'GET' && parts[0] === 'copies') {
        if (!fromPage(req)) { json(res, 403, { error: 'Only the owner can see how much disk the copies use, from the Collective page.' }); return }
        const usage = copyUsage(join(crew.stateDir, 'copies'), { statusOf: id => board.tasks.get(id)?.status, refresh: url.searchParams.get('refresh') === '1' })
        if (usage.unreadable && !usage.scanning && !usage.measuredAt) { json(res, 503, { error: 'The copies folder could not be read.' }); return }
        json(res, 200, usage.unreadable && usage.measuredAt ? { ...usage, note: 'The copies folder could not be read. These sizes are from the last time it could.' } : usage); return
      }
      if (method === 'GET' && parts[0] === 'health' && (!parts[1] || (parts[1] === 'export' && !parts[2]))) {
        const exporting = parts[1] === 'export'
        if (!fromPage(req)) { json(res, 403, { error: exporting ? 'Only the owner can download a health report, from the Collective page.' : 'Only the owner can see how the collective is doing, from the Collective page.' }); return }
        // Counts only: no summaries, no state, no look at the copies, so it stays quick however large the board is.
        const tasksByStatus = Object.fromEntries(STATUSES.map(status => [status, 0]))
        let queued = 0, activeCopies = 0 // a copy counts when the task records one, whether or not its folder is still there
        for (const task of board.tasks.values()) { tasksByStatus[task.status]++; if (task.queued) queued++; if (task.copy) activeCopies++ }
        const size = file => statSync(join(crew.stateDir, file), { throwIfNoEntry: false })?.size ?? 0
        // The hours the counts look back over: the board holds a number within an hour and a week, and takes anything else as the last day.
        const asked = url.searchParams.get('hours'), hours = asked?.trim() ? Number(asked) : undefined
        const workHealth = board.workHealth(hours)
        const health = {
          tasksByStatus, running: crew.running().length, queued, blocked: tasksByStatus.blocked, maxRunning: crew.maxRunning, toolLimits: board.toolLimits(),
          stateFiles: { 'board.json': size('board.json'), 'workers.json': size('workers.json') }, uptimeSeconds: Math.floor(process.uptime()),
          recent24h: typeof board.recentStats === 'function' ? board.recentStats(hours) : { windowMs: 86400000, runs: 0, done: 0, failed: 0, stopped: 0, byTool: {} },
          stalled: workHealth.stalled, workHealth, teamBalance: board.teamBalance(), activeCopies,
          backups: board.backupSummary(), // what the board last saw of its snapshots: memory only, no look at the folder
        }
        if (!exporting) { json(res, 200, health); return }
        // The same figures as a file to keep: when they were read and whose they are, and nothing else. The body is not logged.
        const exportedAt = new Date().toISOString()
        const name = `collective-health-${String(company.id).replace(/[^\w.-]/g, '_')}-${exportedAt.replace(/[-:.]/g, '')}.json` // an id never puts a quote, a slash or a new line in the header
        res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'content-disposition': `attachment; filename="${name}"` })
        res.end(JSON.stringify({ ...health, exportedAt, company: company.id })); return
      }
      if (method === 'POST' && parts[0] === 'copies' && parts[1] === 'clean-build' && !parts[2]) {
        if (!fromPage(req)) { json(res, 403, { error: 'Only the owner can clean idle build folders, from the Collective page.' }); return }
        // The cleaning itself goes on in the background, one copy at a time; this only says how many were handed to it.
        const queued = board.cleanIdleBuilds(), left = 'Copies that are still running, blocked, in progress, or built in the last 10 minutes are left alone.'
        json(res, 200, { ok: true, queued, summary: queued ? `Queued a cleanup of build folders for ${queued} idle cop${queued === 1 ? 'y' : 'ies'}. ${left}` : `There are no idle copies to clean right now. ${left}` }); return
      }
      // Checking one snapshot. The name is taken from the address as it was sent, so that a ".." in it is refused, not folded away.
      // Behind a reverse proxy it is what follows /crew/api/ in that address, as for every other route.
      const raw = (req.url ?? '').split(/[?#]/)[0], rawAt = raw.indexOf('/crew/api/')
      const sent = rawAt < 0 ? [] : raw.slice(rawAt + '/crew/api/'.length).split('/').filter(Boolean)
      if (method === 'POST' && sent[0] === 'backups' && sent.length === 3 && sent[2] === 'verify') {
        if (!fromPage(req)) { json(res, 403, { error: 'Only the owner can check a backup, from the Collective page.' }); return }
        let name; try { name = decodeURIComponent(sent[1]) } catch { /* not a name: refused below */ }
        try { json(res, 200, board.verifyBackup(name)) } catch (error) { if (!error.status) throw error; json(res, error.status, { error: error.message }) }
        return
      }
      if (parts[0] === 'backups') {
        if (!fromPage(req)) { json(res, 403, { error: 'Only the owner can back up the board, from the Collective page.' }); return }
        if (method === 'GET' && !parts[1]) { json(res, 200, { backups: await board.listBackups() }); return }
        if (method === 'POST' && !parts[1]) { json(res, 200, await board.takeBackup()); return }
        json(res, 404, { error: 'Not found' }); return
      }
      if (parts[0] === 'queen') {
        if (!fromPage(req)) { json(res, 403, { error: 'Only the owner can use the Queen, from the Collective page.' }); return }
        if (method === 'PUT' && parts[1] === 'settings') {
          const input = await body(req)
          json(res, 200, { queen: queen.setSettings({ cli: input.cli, model: input.model, access: input.access, away: input.away, limit: input.limit, instructions: input.instructions }) }); return
        }
        if (method === 'POST' && parts[1] === 'desk') {
          // Opening the box: make sure her folder exists, then remember the session the page made in it.
          const input = await body(req)
          queen.openDesk()
          json(res, 200, { queen: input.session === undefined ? queen.view() : queen.setDesk(input.session) }); return
        }
        if (method === 'POST' && parts[1] === 'playbook' && parts[2] === 'reset') {
          json(res, 200, { queen: queen.resetPlaybook() }); return
        }
        if (method === 'POST' && parts[1] === 'chat' && parts[2] === 'new') {
          json(res, 200, { queen: await queen.newConversation(company) }); return
        }
        if (method === 'POST' && parts[1] === 'chat') {
          const input = await body(req)
          const text = String(input.text ?? '').trim()
          const action = queen.intent(text, company.id)
          if (action?.kind === 'stop') { json(res, 200, { queen: queen.askStop(text, company.id) }); return }
          if (action?.kind === 'resume') {
            queen.clearBrake()
            const { eligible } = board.resumeCount()
            json(res, 200, { queen: eligible > 0 ? queen.askResume(text, company.id, eligible) : queen.resumed(text, 'The Queen can run again.') }); return
          }
          if (action?.kind === 'confirm') {
            if (action.elsewhere) {
              const pending = action.pendingKind === 'resume' ? queen.pendingResume : queen.pending
              const askedIn = companies.get(pending?.company)?.name ?? "another collective"
              const words = action.pendingKind === 'resume'
                ? `That resume was asked in ${askedIn}, not in ${company.name}. Nothing here was released. Say yes or no in ${askedIn} to answer it.`
                : `That stop was asked in ${askedIn}, not in ${company.name}. Nothing here was stopped. Say yes or no in ${askedIn} to answer it.`
              json(res, 200, { queen: queen.refuseStop(text, words) }); return
            }
            if (action.pendingKind === 'resume') {
              if (!action.yes) { json(res, 200, { queen: queen.settleResumeNo(text) }); return }
              const result = board.resumeEverything('you')
              json(res, 200, { queen: queen.settleResume(text, result) }); return
            }
            let words; if (action.yes) { const result = board.stopEverything('you'); queen.stopEverything(); queenCrew.stopAll(); words = result.words }
            json(res, 200, { queen: queen.settleStop(text, words) }); return
          }
          queenCrew.runners = [...company.crew.runners]
          json(res, 200, { queen: await queen.chat(input.text, company) }); return
        }
        if (method === 'POST' && parts[1] === 'morning' && parts[2] === 'clear') {
          json(res, 200, { queen: queen.morningClear() }); return
        }
        json(res, 404, { error: 'Not found' }); return
      }
      if (parts[0] === 'voice') {
        if (method === 'GET') { json(res, 200, voice.status()); return }
        if (method !== 'POST' || !fromPage(req)) { json(res, 403, { error: 'Not allowed' }); return }
        json(res, 200, { text: await voice.transcribe(await rawBody(req, 3 * 1024 * 1024)) }); return
      }
      // Reads a piece of text out loud: the page sends the words and gets a WAV file back.
      if (parts[0] === 'speak') {
        if (method !== 'POST' || !fromPage(req)) { json(res, 403, { error: 'Not allowed' }); return }
        const said = await body(req)
        const audio = await talker.speak(String(said.text ?? '').slice(0, MAX_TEXT), said.voice ? String(said.voice) : undefined)
        res.writeHead(200, { 'content-type': 'audio/wav', 'content-length': audio.length, 'cache-control': 'no-store' }); res.end(audio); return
      }
      // What each agent learned from your corrections. An agent proposes; only the page can adopt or turn down.
      if (method === 'GET' && parts[0] === 'rules') {
        const agent = url.searchParams.get('agent') ?? callerOf(req)?.worker?.member
        if (!agent) { json(res, 400, { error: 'Say which agent: ?agent=Name' }); return }
        if (!crew.member(agent)) { json(res, 404, { error: `Nobody called ${agent} is on the team` }); return }
        json(res, 200, crew.rulesOf(agent)); return
      }
      if (method === 'POST' && parts[0] === 'rules' && parts[1] === 'propose') {
        const who = callerOf(req)?.worker
        if (!who) { json(res, 403, { error: 'Only a running agent can propose a rule' }); return }
        if (!who.member) { json(res, 400, { error: `${who.name} is not on the team, so it has nowhere to keep a rule` }); return }
        json(res, 200, crew.proposeRule(who.member, await body(req))); return
      }
      if (method === 'POST' && parts[0] === 'rules' && (parts[1] === 'adopt' || parts[1] === 'reject')) {
        if (!fromPage(req)) { json(res, 403, { error: 'Only the Collective page can adopt or turn down a rule' }); return }
        const payload = await body(req)
        const agent = String(payload.agent ?? '').trim()
        if (!agent) { json(res, 400, { error: 'Name the agent the rule belongs to' }); return }
        json(res, 200, parts[1] === 'adopt'
          ? crew.adoptRule(agent, payload.version, { lesson: payload.lesson })
          : crew.rejectRule(agent, payload.version, payload.lesson)); return
      }
      // The CLIs this collective can run agents on: the presets in runners.js, plus any it added itself.
      if (method === 'GET' && parts[0] === 'runners') { json(res, 200, { ids: crew.runnerIds(), custom: callerOf(req) ? withoutEnv(crew.runners) : crew.runners }); return }
      if (method === 'POST' && parts[0] === 'runners') {
        if (!fromPage(req)) { json(res, 403, { error: 'Only the Collective page can add a runner' }); return }
        const made = crew.addRunner(await body(req))
        json(res, 200, { added: made.id, ids: crew.runnerIds(), custom: crew.runners })
        return
      }
      if (parts[0] === 'companies' && method === 'DELETE') {
        if (!fromPage(req)) { json(res, 403, { error: 'Not allowed' }); return }
        const gone = companies.get(parts[1])
        if (!gone) throw new Error('No such collective')
        if (gone.id === 'main') throw new Error('Main cannot be deleted')
        gone.board.stop(); gone.crew.close(); gone.crew.saveNow()
        companies.delete(gone.id)
        for (const [session, entry] of sessionCompany) if (entry.company === gone.id) sessionCompany.delete(session)
        saveSessions()
        saveCompanies()
        // Its files are moved aside, not destroyed, so a mistake can be undone by hand.
        const from = join(baseDir, 'companies', gone.id), bin = join(baseDir, 'companies', '.deleted')
        try { mkdirSync(bin, { recursive: true }); renameSync(from, join(bin, `${gone.id}-${Date.now()}`)) } catch (error) { log(`could not move ${from}: ${error}`) }
        json(res, 200, { deleted: gone.name }); return
      }
      if (parts[0] === 'companies' && (method === 'POST' || method === 'PATCH')) {
        if (!fromPage(req)) { json(res, 403, { error: 'Not allowed' }); return }
        const name = String((await body(req)).name ?? '').trim()
        if (!name) throw new Error('A collective needs a name')
        if ([...companies.values()].some(entry => entry.name.toLowerCase() === name.toLowerCase() && entry.id !== parts[1])) throw new Error(`There is already a collective called ${name}`)
        if (method === 'PATCH') { const existing = companies.get(parts[1]); if (!existing) throw new Error('No such collective'); existing.name = name; saveCompanies(); json(res, 200, { id: existing.id, name }); return }
        const made = addCompany(name)
        json(res, 200, { id: made.id, name }); return
      }
      // The collective's own settings: its monthly budget, and where to send a line when something needs the owner.
      if (parts[0] === 'settings' && method === 'PUT') {
        if (!fromPage(req)) { json(res, 403, { error: 'Not allowed' }); return }
        const input = await body(req)
        if (input.notifyUrl !== undefined) {
          const to = String(input.notifyUrl).trim()
          if (to && !/^https?:\/\/\S+$/i.test(to)) throw new Error('The address must start with http:// or https://')
          if (to) board.settings.notifyUrl = to; else delete board.settings.notifyUrl
        }
        json(res, 200, { settings: board.setSettings({ budgetUsd: input.budgetUsd, maxRunning: input.maxRunning, maxRunMinutes: input.maxRunMinutes, quietMinutes: input.quietMinutes, loopLimit: input.loopLimit, ownScratch: input.ownScratch, gatherMinutes: input.gatherMinutes, freshAfterRuns: input.freshAfterRuns, peakMaxRunning: input.peakMaxRunning }) }); return
      }
      if (parts[0] === 'settings' && parts[1] === 'notify-test' && method === 'POST') {
        if (!fromPage(req)) { json(res, 403, { error: 'Not allowed' }); return }
        if (!board.settings.notifyUrl) throw new Error('Save an address first')
        board.needsOwner('test', 'This is a test from The Collective. Notifications work.')
        json(res, 200, { sent: true }); return
      }
      // Save a collective as a file, or make a new one from such a file.
      if (parts[0] === 'export' && method === 'GET') {
        if (!fromPage(req)) { json(res, 403, { error: 'Not allowed' }); return }
        json(res, 200, exportPlan(company)); return
      }
      if (parts[0] === 'import' && method === 'POST') {
        if (!fromPage(req)) { json(res, 403, { error: 'Not allowed' }); return }
        const input = await body(req)
        const plan = input.plan
        if (!plan || typeof plan !== 'object' || !Array.isArray(plan.agents)) throw new Error('That file is not a saved collective')
        // A file that is passed around never says where on this computer the agents work: the owner chooses that here.
        const projects = Array.isArray(plan.projects) ? plan.projects.map(project => { if (!project || typeof project !== 'object') return project; const { folder, cwd, ...rest } = project; return rest }) : plan.projects
        json(res, 200, createFromPlan({ ...plan, projects, name: String(input.name ?? plan.name ?? '').trim() }, false, true)); return
      }
      if (parts[0] === 'tools' && parts[2] === 'check' && method === 'POST') {
        if (!fromPage(req)) { json(res, 403, { error: 'Not allowed' }); return }
        if (!crew.runnerIds().includes(parts[1])) { json(res, 404, { error: `No tool called ${parts[1]}` }); return }
        if (checkingTools.has(company.id)) { json(res, 409, { error: 'Another tool check is still running. Wait for it to finish, then try again.' }); return }
        checkingTools.add(company.id)
        try { json(res, 200, await checkTool(crew, parts[1], { timeoutMs: config?.toolCheckTimeoutMs })) }
        finally { checkingTools.delete(company.id) }
        return
      }
      if (parts[0] === 'tools' && parts[2] === 'models' && method === 'GET') {
        // which models a tool offers today, asked from the tool itself
        if (!fromPage(req)) { json(res, 403, { error: 'Not allowed' }); return }
        if (!crew.runnerIds().includes(parts[1])) { json(res, 404, { error: `No tool called ${parts[1]}` }); return }
        json(res, 200, await crew.modelsOf(parts[1])); return
      }
      if (parts[0] === 'models' && method === 'PUT') {
        if (!fromPage(req)) { json(res, 403, { error: 'Not allowed' }); return }
        setBook(await body(req))
        json(res, 200, { modelBook: book }); return
      }
      if (parts[0] === 'ranks' && method === 'PUT') {
        if (!fromPage(req)) { json(res, 403, { error: 'Not allowed' }); return }
        setRanks((await body(req)).ranks)
        json(res, 200, { ranks }); return
      }
      if (parts[0] === 'builder') {
        if (!fromPage(req)) { json(res, 403, { error: 'Not allowed' }); return }
        const input = method === 'DELETE' ? {} : await body(req)
        if (method === 'DELETE' || parts[1] === 'start') {
          if (parts[1] === 'start' && queen.off) throw new Error('Pick the Queen’s tool and model first')
          if (builder?.busy) { try { queenCrew.stop(builder.busy) } catch { /* already gone */ } }
          builder = undefined
          if (parts[1] === 'start') {
            const cli = String(input.cli ?? queen.settings.cli).trim(), model = String(input.model ?? queen.settings.model).trim()
            if (!cli || !model) throw new Error('Pick the Queen’s tool and model first')
            if (!crew.runnerIds().includes(cli)) throw new Error(`${cli} is not something the Queen can run on`)
            builder = { cli, model, messages: [], busy: false, startedAt: new Date().toISOString(), company: company.id }
            const first = String(input.first ?? '').trim()
            if (first) { builder.messages.push({ role: 'you', text: first }); builderTurn(`The owner's first message:\n${first}`) }
            else builderTurn('The owner has just opened the collective builder. Greet them in one short sentence and ask your first question.')
          }
          saveBuilder()
        } else if (parts[1] === 'message') {
          if (!builder) throw new Error('Start the builder first')
          if (builder.busy) throw new Error('The builder is still answering')
          const text = String(input.text ?? '').trim()
          if (!text) throw new Error('Write something first')
          builder.messages.push({ role: 'you', text })
          builderTurn(text)
        } else if (parts[1] === 'create') {
          if (queen.off) throw new Error('Pick the Queen’s tool and model first')
          if (!builder?.plan) throw new Error('There is no plan yet')
          if (input.startTasks === true) {
            const confirmation = bulkConfirmation(company, 'builder-create', builderStartView(builder.plan), input.bulkApproval)
            if (confirmation) { json(res, 409, confirmation); return }
          }
          const made = createFromPlan(builder.plan, input.startTasks === true)
          builder.created = made
          builder.messages.push({ role: 'note', text: `Created the collective "${made.name}".${made.skipped.length ? ` Left out: ${made.skipped.join('; ')}` : ''}` })
          saveBuilder()
        } else { json(res, 404, { error: 'Not found' }); return }
        json(res, 200, { builder: builderView() }); return
      }
      if (['goals', 'projects', 'routines'].includes(parts[0])) {
        if (method === 'GET' && parts[0] === 'routines' && fromWorker(req)) { json(res, 403, { error: 'Only the owner sees the routines.' }); return }
        if (method === 'GET') { json(res, 200, parts[0] === 'goals' ? { goals: board.goalViews(), projects: [...board.projects.values()] } : { [parts[0]]: [...board[parts[0]].values()] }); return }
        if (!fromPage(req)) { json(res, 403, { error: 'Not allowed' }); return }
        const input = { ...await body(req), id: parts[1] }
        if (parts[0] === 'goals') { json(res, 200, board.saveGoal(input)); return }
        if (parts[0] === 'projects') { json(res, 200, board.saveProject(input)); return }
        if (method === 'DELETE') { board.removeRoutine(parts[1]); json(res, 200, {}); return }
        if (parts[2] === 'run') { const routine = board.routines.get(parts[1]); if (!routine) throw new Error('No such routine'); const made = board.runRoutine(routine, 'you'); json(res, 200, { task: made?.id, skipped: routine.skipped }); return }
        json(res, 200, board.saveRoutine(input)); return
      }
      if (parts[0] === 'escalation') {
        if (!fromPage(req)) { json(res, 403, { error: 'Not allowed' }); return }
        if (method === 'GET' && !parts[1]) {
          json(res, 200, { escalation: board.escalationView(), bulkStart: board.bulkStartView() }); return
        }
        if (method === 'PUT' && !parts[1]) {
          const input = await body(req)
          board.setEscalation({ scope: input.scope, ladder: input.ladder, ...(input.cap !== undefined ? { cap: input.cap } : {}) })
          // The shared ladder is every collective's that has none of its own: there too a proposal made for the old
          // ladder must not be applied by mistake. One with its own ladder is not touched by this change at all.
          if (input.scope === 'hive') for (const other of companies.values()) {
            if (other === company || Array.isArray(other.board.settings.escalation?.override)) continue
            let changed = false
            for (const task of other.board.tasks.values()) {
              if (task.escalationProposal) {
                delete task.escalationProposal
                other.board.skipEscalation(task, 'ladder', 'The ladder changed, so the earlier proposal was not applied.')
                changed = true
              }
              if (task.escalation && (task.escalation.sendBacks || task.escalation.outcomes || task.escalation.awaitingRun || task.escalation.lastOutcomeKind !== undefined)) {
                task.escalation.sendBacks = 0; task.escalation.outcomes = 0; task.escalation.awaitingRun = false
                delete task.escalation.lastOutcomeKind
                changed = true
              }
            }
            other.board.hiveEscalationCheckedAt = 0 // its next look at the ladder reads the shared file again
            if (changed) other.board.save()
          }
          json(res, 200, { escalation: board.escalationView(), agents: board.agents() }); return
        }
        json(res, 404, { error: 'Not found' }); return
      }
      if (parts[0] === 'team' && method === 'PUT') {
        if (!fromPage(req)) { json(res, 403, { error: 'Not allowed' }); return }
        const team = crew.setTeam((await body(req)).team)
        // A session belongs to the tool that made it. An agent moved to another tool starts each of its tasks afresh there.
        board.forgetSessions(crew.switched ?? [])
        // An agent that has just been given something to run on picks up the tasks that were waiting for that.
        for (const task of board.list()) if (task.waiting?.includes('"Runs on"')) { try { board.wake(task) } catch (error) { log(String(error)) } }
        json(res, 200, { team, agents: board.agents() }); return
      }
      if (parts[0] === 'workers' && parts[1]) {
        const worker = crew.get(parts[1])
        if (!worker) { json(res, 404, { error: 'No such worker' }); return }
        // the page may look at any run; an agent only at its own and at the helpers it started
        const looker = callerOf(req)?.worker
        if (method === 'GET' && looker && !crew.isUnder(worker.id, looker.id)) { json(res, 403, { error: 'You can look only at your own run and the helpers you started' }); return }
        if (method === 'GET' && !parts[2]) {
          json(res, 200, { worker: { ...crew.summary(worker), task: worker.task, result: worker.result }, events: crew.eventsOf(worker.id, Number(url.searchParams.get('after')) || 0) }); return
        }
        if (method === 'POST' && parts[2] === 'stop') {
          const asker = callerOf(req)?.worker
          if (!fromPage(req) && !asker) { json(res, 403, { error: 'Not allowed' }); return }
          if (asker && !crew.isUnder(worker.id, asker.id)) { json(res, 403, { error: 'You can stop only yourself and the helpers you started' }); return }
          // A person's Stop holds the run's task first: a part finishing or a free place does not start it again until
          // a person says something on it. An agent stopping itself or its helper is not held.
          const held = !asker && worker.status === 'running' && worker.taskId && board.tasks.get(worker.taskId)
          if (held && held.activeRun === worker.id) { board.holdForOwner(held, 'stopped by you. Comment on the task to let it carry on.'); board.save() }
          json(res, 200, { worker: crew.summary(crew.stop(worker.id)) }); return
        }
        if (method === 'GET' && parts[2] === 'wait') {
          if (!fromWorker(req)) { json(res, 403, { error: 'Not allowed' }); return }
          await crew.wait([worker.id], { timeoutMs: seconds(Number(url.searchParams.get('s')), 25, 50) })
          json(res, 200, crew.report(worker)); return
        }
      }
      // Who is speaking: the owner at the page, or the agent whose worker runs the `crew` command.
      const speaker = callerOf(req)?.worker
      // Who the caller answers for: a team member's own run, or a helper acting for the agent whose run started it.
      const actor = speaker?.member ?? speaker?.actsFor
      const who = speaker ? actor ?? speaker.name : 'you'
      const may = fromPage(req) || fromWorker(req)
      // The task the caller works on: its own run's, or for a helper, the task of whoever started it. An agent's reach
      // (and the privacy of competing attempts) is counted from there.
      const taskOf = worker => { for (let at = worker, hops = 0; at && hops < 20; at = at.parent?.kind === 'worker' ? crew.get(at.parent.id) : undefined, hops++) if (at.taskId) return at.taskId; return undefined }
      const ownTask = speaker ? taskOf(speaker) : undefined
      // A structured capability outcome belongs to the team member's own live run, never to a helper or the page.
      if (parts[0] === 'outcome' && !parts[1]) {
        if (method !== 'POST') { json(res, 404, { error: 'Not found' }); return }
        if (!speaker) { json(res, 403, { error: 'Only the agent in its own running task can record this outcome.' }); return }
        const input = await body(req)
        if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(key => !['kind', 'taskId'].includes(key))) throw new Error('Send only kind and, if needed, taskId. Do not send prose or a run id.')
        const kind = input.kind
        if (kind !== 'cannot-do' && kind !== 'failed') throw new Error('The outcome is exactly cannot-do or failed.')
        if (input.taskId !== undefined && (typeof input.taskId !== 'string' || !input.taskId.trim())) throw new Error('The task id must be plain text such as T-3.')
        const member = speaker.member && crew.member(speaker.member)
        if (!member) { json(res, 403, { error: 'Only a team member in its own run can record this outcome; a helper cannot do it for an agent.' }); return }
        const own = speaker.taskId ? board.get(speaker.taskId) : undefined
        const task = input.taskId ? board.get(input.taskId.trim()) : own
        if (!task) throw new Error('This run has no current task. Name its task with --task T-n.')
        if (own && task.id !== own.id) throw new Error(`This run works on ${own.id}, not ${task.id}. You can record an outcome only for your own current task.`)
        if (task.assignee?.toLowerCase() !== member.name.toLowerCase()) { json(res, 403, { error: `${task.id} belongs to ${task.assignee ?? 'nobody'}, not to this run.` }); return }
        if (!board.currentRun(task, speaker)) { json(res, 403, { error: 'This is not the current run for the task, so it cannot record an outcome for it.' }); return }
        board.recordRunOutcome(task, { run: speaker.id, kind, capability: true })
        const words = kind === 'cannot-do' ? 'Recorded that this run genuinely could not do the task.' : 'Recorded that this run genuinely failed to do the task.'
        json(res, 200, { task: board.summary(task), proposal: board.escalationProposal(task), words }); return
      }
      // The owner's emergency brake: every open group's queued and waiting attempts are held first, then every run stops.
      if (parts[0] === 'stop-everything') {
        if (method !== 'POST' || !fromPage(req) || speaker) { json(res, 403, { error: 'Only the owner can stop everything, from the Collective page.' }); return }
        const result = board.stopEverything('you')
        queen.stopEverything()
        queenCrew.stopAll()
        json(res, 200, result); return
      }
      if (parts[0] === 'resume') {
        if (method !== 'POST' || !fromPage(req) || speaker) { json(res, 403, { error: 'Only the owner can resume, from the Collective page.' }); return }
        const input = await body(req)
        if (input.yes === undefined) {
          queen.clearBrake()
          const bulk = board.bulkStartView()
          const { eligible } = bulk
          resumeApprovals.set(company.id, { at: Date.now(), fingerprint: resumeFingerprint(bulk.batch) })
          if (!eligible) { json(res, 200, { confirming: false, ...bulk, words: 'The Queen can run again.' }); return }
          queen.pendingResume = { at: Date.now(), company: company.id, kind: 'resume', eligible }
          const heldWords = `This would let ${eligible} held task${eligible === 1 ? '' : 's'} start again. Send yes to release them, or no to leave them held.`
          json(res, 200, { confirming: true, ...bulk, held: eligible, words: bulk.aboveStart ? bulk.words : heldWords, bulkWords: bulk.words, heldWords }); return
        }
        const approval = resumeApprovals.get(company.id)
        resumeApprovals.delete(company.id)
        if (input.yes === true) {
          const bulk = board.bulkStartView()
          const approved = approval && Date.now() - approval.at < 120000 && approval.fingerprint === resumeFingerprint(bulk.batch)
          if (bulk.aboveStart >= 2 && !approved) { json(res, 409, { error: 'Ask for the bulk-start confirmation first. Nothing was released.' }); return }
          const result = board.resumeEverything('you')
          queen.pendingResume = undefined
          json(res, 200, { confirming: false, ...result }); return
        }
        queen.pendingResume = undefined
        json(res, 200, { confirming: false, words: 'Left them held. The Queen can run again.' }); return
      }
      // Find earlier work by its words. The page and every running agent may look.
      if (method === 'GET' && parts[0] === 'search') {
        const limit = Number(url.searchParams.get('limit')) || 8, asker = callerOf(req)?.worker
        let hits = board.search(url.searchParams.get('q') ?? '', asker ? 200 : limit)
        // an agent finds only what it may read: its own corner of the tasks (goals are for everyone)
        if (asker) { const sees = seenBy(board, asker); hits = hits.filter(hit => hit.kind !== 'task' || (board.tasks.has(hit.id) && sees(board.tasks.get(hit.id)))).slice(0, limit) }
        json(res, 200, { query: url.searchParams.get('q') ?? '', hits, text: hits.map(hitText) }); return
      }
      // Choose agents for me (several attempts): fixed readiness rules, team order. It only suggests; it starts nothing.
      if (parts[0] === 'attempt-agents' && method === 'GET') {
        if (!fromPage(req)) { json(res, 403, { error: 'Only the owner can choose agents for several attempts, from the Collective page.' }); return }
        json(res, 200, board.attemptAgents()); return
      }
      if (parts[0] === 'tasks') {
        if (method === 'POST' && parts[1] && parts[2] === 'escalation' && !parts[3]) {
          if (!fromPage(req)) { json(res, 403, { error: 'Only the owner can approve a step-up proposal, from the Collective page.' }); return }
          const task = board.get(parts[1])
          if (!board.escalationProposal(task)) throw new Error(`${task.id} has no step-up waiting for you.`)
          if (!board.applyEscalation(task, { by: 'you' })) throw new Error(`${task.id} is still running, so its move waits for the run to end. Nothing was changed.`)
          if (!['done', 'cancelled'].includes(task.status) && !task.stoppedByOwner) board.wake(task)
          json(res, 200, { task: board.summary(task), escalation: board.escalationView() }); return
        }
        // Several attempts, keep one: comparing and settling them is the owner's alone. Reading never merges anything.
        if (parts[1] && parts[2] === 'attempts') {
          if (!fromPage(req)) { json(res, 403, { error: 'Only the owner can compare, stop, drop or keep attempts, from the Collective page.' }); return }
          if (method === 'GET' && !parts[3]) { json(res, 200, board.attemptsView(parts[1])); return }
          if (method === 'POST' && ['stop', 'drop', 'keep'].includes(parts[3])) {
            const input = await body(req)
            if (parts[3] === 'stop') board.stopAttempts(parts[1], 'you')
            else if (parts[3] === 'drop') board.dropAttempts(parts[1], 'you')
            else board.keepAttempt(parts[1], input.attempt, 'you')
            json(res, 200, board.attemptsView(parts[1])); return
          }
          json(res, 404, { error: 'Not found' }); return
        }
        if (method === 'GET' && !parts[1]) { const sees = callerOf(req) ? seenBy(board, callerOf(req).worker) : () => true; json(res, 200, { tasks: board.list().filter(sees).map(task => board.summary(task)) }); return }
        // is `wanted` one of the tasks the caller's own task is part of (never a competing attempt: those are not above it)
        const above = (wanted, task) => { for (let at = task && board.tasks.get(task.parent), hops = 0; at && hops < 50; at = board.tasks.get(at.parent), hops++) if (at.id === wanted.id) return true; return false }
        if (method === 'GET' && parts[2] === 'changes') {
          // this runs git, so it is for the page, an agent that has a say over the task, and one whose own task is part of it
          if (!fromPage(req) && !(speaker && (board.allows(board.get(parts[1]), { member: actor, taskId: ownTask }) || above(board.get(parts[1]), board.tasks.get(ownTask))))) { json(res, 403, { error: 'Not allowed' }); return }
          json(res, 200, board.changes(parts[1])); return
        }
        if (method === 'GET') {
          // an agent reads the tasks it has a say over, and the ones its own task is part of
          const wanted = board.get(parts[1])
          if (speaker && !board.allows(wanted, { member: actor, taskId: ownTask }) && !above(wanted, board.tasks.get(ownTask))) { json(res, 403, { error: `${wanted.id} is not yours to read` }); return }
          const detail = board.detail(wanted)
          // the parts listed under it are held to the same rule: a task above the agent's own does not show the agent its neighbours
          if (speaker) { const sees = seenBy(board, speaker); detail.subtasks = detail.subtasks.filter(part => sees(board.tasks.get(part.id) ?? part)) }
          json(res, 200, detail); return
        }
        if (!may) { json(res, 403, { error: 'Not allowed' }); return }
        const input = await body(req)
        // The owner at the page may do anything. A running agent stays inside the chain of command.
        const reach = task => {
          if (!speaker || board.allows(task, { member: actor, taskId: ownTask })) return task
          const refusal = message => Object.assign(new Error(message), { forbidden: true }) // not allowed (403), not malformed input (400)
          if (board.groupStartOf(task)) throw refusal(`${task.id} is not yours to change: it belongs to one of several competing attempts, and each attempt is kept private from the others. Work only on your own task and the parts below it.`)
          throw refusal(`${task.id} is not yours to change: it is not your task, you did not hand it out, and ${task.assignee ?? 'nobody'} is not directly under you. Report to your commanding officer instead.`)
        }
        if (method === 'POST' && !parts[1] && input.attempts !== undefined && input.attempts !== null) {
          // one task given to several agents at once: only the owner, from the page, ever starts that
          if (speaker || !fromPage(req)) { json(res, 403, { error: 'Only the owner can give one task to several agents, from the Collective page.' }); return }
          const confirmation = bulkConfirmation(company, 'several-attempts', board.attemptsStartView(input), input.bulkApproval)
          if (confirmation) { json(res, 409, confirmation); return }
          const { title, description, goal, project, hard, assignee, parent, attempts, attemptKey } = input
          json(res, 200, board.summary(board.create({ title, description, goal, project, hard, assignee, parent, attempts, attemptKey, by: 'you' }))); return
        }
        if (method === 'POST' && !parts[1]) {
          // what an agent makes while it is on a task is a part of that task: it cannot mint work outside what it was given
          const asked = (String(input.parent ?? '').trim() || undefined) ?? (input.subtask ? speaker?.taskId : undefined) // an empty parent is no parent
          // a helper works on the task of whoever started it
          const parent = asked ?? ownTask
          // every task an agent or its helper makes hangs under a task it can reach; only the owner starts work from nothing
          if (speaker && !parent) throw new Error('Say which of your tasks this is a part of (--task T-n). Only the owner starts new work from nothing.')
          if (speaker && parent) reach(board.get(parent))
          if (speaker && !actor && input.assignee) throw new Error('This run has no place on the team, so it cannot give orders to an agent. Report back to whoever started you instead.')
          // an agent cannot make itself new work out of nothing: its tasks come from above, or are parts of the one it is on
          if (speaker && !asked && (!input.assignee || String(input.assignee).toLowerCase() === String(actor).toLowerCase())) throw new Error('An agent cannot give itself a new task. Hand parts of your own task to your reports, or report to your commanding officer.')
          // an agent's part works where the agent works; only the owner chooses another folder
          // nor a project (which brings its own folder), nor any field but these: the rest is the owner's to send
          const fields = speaker ? only(input, ['title', 'description', 'assignee', 'parent', 'goal', 'hard', 'subtask']) : input
          json(res, 200, board.summary(board.create({ ...fields, parent: parent || undefined, by: who, cwd: speaker ? speaker.cwd : input.cwd }))); return
        }
        if (method === 'POST' && parts[2] === 'bring') {
          // the agent's own task receives the work; the owner names the receiving task from the page
          const into = speaker ? ownTask : input.into
          if (!into) { json(res, 400, { error: 'Say which task receives the work.' }); return }
          json(res, 200, board.bring(board.get(parts[1]).id, { into, by: speaker ? actor : undefined, merge: input.merge === true })); return
        }
        if (method === 'POST' && parts[2] === 'merge') { json(res, 200, board.summary(board.merge(reach(board.get(parts[1])).id, who, { agent: Boolean(speaker) }))); return }
        if (method === 'POST' && parts[2] === 'comments') { board.comment(reach(board.get(parts[1])).id, { by: who, text: input.text, quiet: !speaker && input.quiet === true }) /* only the owner can leave a note that wakes nobody */; json(res, 200, board.detail(board.get(parts[1]))); return }
        // only the owner's page sets a task aside or brings it back (see board.setAside)
        if (method === 'POST' && parts[2] === 'aside') { if (speaker) { json(res, 403, { error: 'Only the owner sets a task aside.' }); return } json(res, 200, board.summary(board.setAside(reach(board.get(parts[1])).id, { by: who, on: input.on !== false }))); return }
        if (method === 'PATCH') {
          reach(board.get(parts[1]))
          // An agent reports where a task stands and may pass it to one of its own; the rest of the task is the owner's.
          const change = speaker ? only(input, ['status', 'note', 'assignee']) : input
          json(res, 200, board.summary(board.update(parts[1], { ...change, by: who }))); return
        }
      }
      if (parts[0] === 'approvals') {
        if (method === 'POST' && !parts[1]) {
          if (!fromWorker(req)) { json(res, 403, { error: 'Not allowed' }); return }
          const input = await body(req)
          const asker = crew.member(actor)
          if (!asker) throw new Error('This run has no place on the team, so it cannot ask the owner. Report back to whoever started you instead.')
          if (asker?.reportsTo && crew.member(asker.reportsTo)) throw new Error(`Questions go up the chain of command, not straight to the owner. Set your task to blocked with the question as the note; ${asker.reportsTo} is woken and decides or passes it up.`)
          const about = input.taskId && board.tasks.has(String(input.taskId).toUpperCase()) && board.allows(board.get(input.taskId), { member: actor, taskId: ownTask })
            ? board.get(input.taskId).id : speaker?.taskId
          json(res, 200, board.ask({ by: who, taskId: about, text: input.text, root: speaker?.root })); return
        }
        if (method === 'GET' && parts[2] === 'wait') {
          // the answer is for the page and for whoever asked
          const wanted = board.approvals.get(parts[1])
          if (!fromPage(req) && !(speaker && wanted?.by === who && wanted.root && wanted.root === speaker.root)) { json(res, 403, { error: 'Not allowed' }); return }
          json(res, 200, await board.waitApproval(parts[1], seconds(Number(url.searchParams.get('s')), 25, 50)) ?? { status: 'unknown' }); return
        }
        if (method === 'POST' && parts[1]) {
          if (!fromPage(req)) { json(res, 403, { error: 'Only the owner answers requests' }); return }
          json(res, 200, board.decide(parts[1], await body(req))); return
        }
      }
      // Move every agent on one tool, or the agents named, to another tool or model in one go; with dryRun, only say who would move.
      if (parts[0] === 'agents' && parts[1] === 'switch-tool' && !parts[2] && method === 'POST') {
        if (!fromPage(req)) { json(res, 403, { error: 'Not allowed' }); return }
        const input = await body(req), cli = String(input.cli ?? '').trim(), extraArgs = input.extraArgs ?? undefined
        if (!crew.runnerIds().includes(cli)) throw new Error(`No tool called ${cli || '(none given)'}`)
        if (extraArgs !== undefined && !(Array.isArray(extraArgs) && extraArgs.every(arg => typeof arg === 'string'))) throw new Error('extraArgs is a list of words')
        const fromCli = typeof input.fromCli === 'string' ? input.fromCli.trim() : '', names = Array.isArray(input.names) ? input.names.filter(name => typeof name === 'string' && name.trim()).map(name => name.trim()) : []
        if (!fromCli && !names.length) throw new Error('Say which agents to switch: those on a tool (fromCli), or by name (names)')
        json(res, 200, board.switchTool({ fromCli, names, to: { cli, model: String(input.model ?? '').trim() || undefined, extraArgs: extraArgs?.filter(Boolean) }, dryRun: input.dryRun === true })); return
      }
      // Move agents to another tool or model: at once when idle, otherwise when the run they are in has ended.
      const switchMany = parts[1] === 'switch' && !parts[2]
      if (parts[0] === 'agents' && method === 'POST' && (switchMany || parts[2] === 'switch')) {
        if (!fromPage(req)) { json(res, 403, { error: 'Not allowed' }); return }
        const input = await body(req), cli = String(input.cli ?? '').trim(), extraArgs = input.extraArgs ?? undefined
        if (input.cancel !== undefined && input.cli !== undefined) throw new Error('Either cancel the waiting switch or name a tool to switch to, not both')
        if (input.cancel === true && !switchMany) {
          const member = crew.member(decodeURIComponent(parts[1]))
          if (!member) { json(res, 404, { error: 'No such agent' }); return }
          const cancelled = Boolean(member.pendingSwitch)
          if (cancelled) { delete member.pendingSwitch; crew.saveNow() }
          json(res, 200, { agent: member, cancelled }); return
        }
        if (!crew.runnerIds().includes(cli)) throw new Error(`No tool called ${cli || '(none given)'}`)
        if (extraArgs !== undefined && !(Array.isArray(extraArgs) && extraArgs.every(arg => typeof arg === 'string'))) throw new Error('extraArgs is a list of words')
        const to = { cli, model: String(input.model ?? '').trim() || undefined, extraArgs: extraArgs?.filter(Boolean) }
        if (switchMany) {
          if (!Array.isArray(input.names) || !input.names.length) throw new Error('Name the agents to switch')
          json(res, 200, { results: input.names.map(name => { try { return board.switchAgent(name, { ...to }) } catch (error) { return { agent: name, error: error.message } } }) }); return
        }
        const name = decodeURIComponent(parts[1])
        if (!crew.member(name)) { json(res, 404, { error: 'No such agent' }); return }
        json(res, 200, board.switchAgent(name, to)); return
      }
      if (parts[0] === 'agents' && parts[1] && method === 'PATCH') {
        if (!fromPage(req)) { json(res, 403, { error: 'Not allowed' }); return }
        const member = crew.member(decodeURIComponent(parts[1]))
        if (!member) { json(res, 404, { error: 'No such agent' }); return }
        const input = await body(req)
        if (input.paused !== undefined) { member.paused = input.paused === true || undefined; member.pausedWhy = member.paused ? 'by you' : undefined }
        if (input.budgetUsd !== undefined) member.budgetUsd = Number(input.budgetUsd) > 0 ? Number(input.budgetUsd) : undefined
        crew.saveNow()
        if (!member.paused) for (const task of board.list()) if (task.assignee === member.name && task.waiting && task.status !== 'blocked') board.wake(task)
        json(res, 200, { agent: member }); return
      }
      if (method === 'POST' && parts[0] === 'start') {
        if (!fromWorker(req)) { json(res, 403, { error: 'Only a worker started by the crew can start workers this way' }); return }
        const request = only(await body(req), START_FIELDS)
        const parent = callerOf(req).worker
        const wanted = request.as ? crew.member(request.as) : undefined
        const self = crew.member(parent.member ?? parent.actsFor)
        if (!self) throw Object.assign(new Error('This run has no place on the team, so it cannot start a helper.'), { forbidden: true })
        if (wanted && (!self || (wanted.name !== self.name && String(wanted.reportsTo ?? '').toLowerCase() !== self.name.toLowerCase()))) {
          // refused by the chain of command: not allowed (403), not malformed input (400); nothing was started
          throw Object.assign(new Error(`${wanted.name} is not under your command, so you cannot start a run in its name. ${self ? 'Give it a task through one of your own reports instead.' : 'This run has no place on the team.'}`), { forbidden: true })
        }
        // Helper sandbox hardening: a pass-holder cannot escape its tool sandbox, run arbitrary shell commands without
        // full access, smuggle permission-skipping flags, or switch to an unapproved paid model.
        if (request.command && self?.access !== 'full') {
          throw Object.assign(new Error('Only an agent with full access may start a shell command helper.'), { forbidden: true })
        }
        // A helper answers to its starter, or to a helper that starter started itself: never to somebody else's run, whose
        // task and rights it would then be counted under. The run is named by its id from here on, so a shared name picks no other.
        const named = String(request.reports_to ?? '').trim()
        if (named) {
          const fits = worker => worker.id === named || worker.name.toLowerCase() === named.toLowerCase() || worker.member?.toLowerCase() === named.toLowerCase()
          const own = [...crew.list().filter(worker => worker.parent?.kind === 'worker' && worker.parent.id === parent.id && worker.startedBy?.kind === 'worker' && worker.startedBy.id === parent.id), parent].filter(fits)
          const boss = own.find(worker => worker.id === named) ?? own.filter(worker => worker.status === 'running').at(-1) ?? own.at(-1)
          if (!boss) throw Object.assign(new Error(`${named} is not your own run or a helper you started, so a helper cannot report to it. No helper was started.`), { forbidden: true })
          request.reports_to = boss.id
        } else request.reports_to = parent.id // left out: under its starter, whoever a team member's own boss is
        if (Array.isArray(request.extra_args)) request.extra_args = withoutBlockedFlags(request.extra_args)
        const target = wanted ?? self
        if (!request.command && target) {
          const allowedSteps = []
          const addAllowed = (cli, model) => { if (cli) allowedSteps.push({ cli: String(cli), model: String(model ?? '') }) }
          addAllowed(target.cli, target.model)
          if (self && self !== target) addAllowed(self.cli, self.model)
          for (const who of [target, self].filter(Boolean)) {
            const { start, max } = board.stepRange(who)
            for (const step of board.effectiveLadder().slice(start, max + 1)) addAllowed(step.cli, step.model)
          }
          if (request.cli !== undefined || request.model !== undefined) {
            const reqCli = String(request.cli ?? target.cli ?? '')
            const reqModel = String(request.model !== undefined ? request.model : (reqCli === String(target.cli ?? '') ? (target.model ?? '') : ''))
            if (!allowedSteps.some(step => step.cli === reqCli && step.model === reqModel)) {
              throw Object.assign(new Error(`Helpers must run on your own tool/model or a step on your ladder, not ${reqCli}${reqModel ? ` (${reqModel})` : ''}.`), { forbidden: true })
            }
          } else if (!wanted) {
            if (self.cli) request.cli = self.cli
            if (self.model) request.model = self.model
          }
        }
        // The program that runs is one the collective knows: never whatever name the request carried.
        const program = String(request.cli ?? target.cli ?? '')
        if (!request.command && program && !crew.runnerIds().includes(program)) throw Object.assign(new Error(`${program} is not something agents can run on, so no helper was started.`), { forbidden: true })
        // A helper costs money like any other run: the budgets, pauses and the collective's limit apply to it too.
        const barred = board.mayNotStart(self?.name) || (wanted && wanted.name !== self?.name ? board.mayNotStart(wanted.name) : '')
        if (barred) throw new Error(`${barred}, so no helper was started.`)
        // a helper works where its starter works, or in a folder inside that: never somewhere the starter itself may not go
        let cwd = parent.cwd
        if (request.cwd) {
          const real = path => { try { return realpathSync(path) } catch { return resolvePath(path) } }
          cwd = real(resolvePath(parent.cwd, String(request.cwd)))
          if (cwd !== real(parent.cwd) && !cwd.startsWith(real(parent.cwd) + sep)) throw new Error(`A helper works in your own folder (${parent.cwd}) or a folder inside it, not in ${request.cwd}.`)
        }
        const access = !wanted && self?.access ? self.access : undefined
        // nor does a helper have more access than its starter, even in the name of a report that has full access
        const accessCap = self.access === 'full' ? undefined : self.access ?? 'unset'
        json(res, 200, crew.report(crew.start({ ...request, ...(access ? { access } : {}), ...(accessCap ? { accessCap } : {}), cwd }, { kind: 'worker', id: parent.id }))); return
      }
      json(res, 404, { error: 'Not found' })
    } catch (error) { json(res, error instanceof Error && error.forbidden ? 403 : 400, { error: error instanceof Error ? error.message : String(error) }) }
  } })

  ctx.effect(() => () => { clearInterval(pruning); stopHttp(); voice.stop(); talker.stop(); stopListing(); queen.stop(); queenCrew.close(); queenCrew.saveNow(); for (const { crew, board } of companies.values()) { board.stop(); crew.close(); crew.saveNow() }
    // the lock goes last, when everything is saved
    // ... and the owner's secret with it, so that none is left on the disk once this DSH is closed
    try { if (JSON.parse(readFileSync(lockFile, 'utf8')).pid === process.pid) { rmSync(ownerTokenFile, { force: true }); rmSync(lockFile, { force: true }) } } catch { /* already gone */ }
    for (const dispose of undo.values()) dispose() })
  ctx.logger?.info?.('dsh-crew ready: The Collective entry in the sidebar shows every worker')
}
