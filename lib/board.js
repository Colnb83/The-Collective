// The board: tasks with comment threads, who each is assigned to, approvals, and spend per agent.
// Assigning a task to an agent, or commenting on it, wakes that agent with the task and its thread.
// An agent can hand subtasks to its reports; it is woken again when they finish.
import { availableParallelism } from 'node:os'
import { execFileSync } from 'node:child_process'
import { constants, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, statSync } from 'node:fs'
import { basename, join, relative } from 'node:path'
import { keepImportant } from './crew.js'
import { searchBoard } from './search.js'
import { machineState, spaceOf } from './space.js'
import { readJson, writeJson, writeJsonAsync } from './store.js'
import { bringWork, carryBranches, carryBranchesAsync, cleanBuildOutput, copyChanges, dropCopy, folderChanges, headOf, headOfAsync, isBig, leaveOutPatterns, makeCopy, makeCopyLater, mergeCopy, parkCopy, parkCopyAsync, repoOf, repoOfAsync, saveCopy, saveCopyAsync, storedHeadAsync, sweepIncompleteCopies, workIsIn, workIsInAsync } from './workspace.js'

export const STATUSES = ['todo', 'in_progress', 'in_review', 'blocked', 'done', 'cancelled']
const CLOSED = new Set(['done', 'cancelled'])
const same = (left, right) => Boolean(left) && Boolean(right) && String(left).toLowerCase() === String(right).toLowerCase()
const now = () => new Date().toISOString()
// everything else gets its turn: a whole trip round the event loop, so requests and timers that are waiting run
const turn = () => new Promise(resolve => setImmediate(resolve))
const clip = (text, max) => { const value = String(text ?? ''); return value.length > max ? `${value.slice(0, max)} …` : value }
const MAX_RUNS = 12
const NUDGE_MS = 30 * 60000 // a repeat non-person nudge this soon after a standing lead's last run is recorded, not woken
const CLEAN_BUILD_STATUSES = new Set(['in_review', 'done', 'cancelled']) // never wipe target/target-mw under an in-progress or blocked build
const COPY_OPEN = 'This attempt\'s work is still being used in another folder, so its copy was kept. Once that folder stops using it, the copy will be removed automatically.'
const COPY_LOCKED = 'A git lock file (.git/index.lock) is in its copy: another git program is at work there, or one stopped half-way. The copy was kept exactly as it is, so nothing is lost. If no git is running in it, delete that file and the copy will be removed at the next tidy.'
// A lock git left in a copy: git is at work there right now, or one stopped half-way. Which of the two cannot be told, so
// the tidy touches neither the copy nor the lock: it says why in the log and goes on to the next copy.
const lockFile = dir => join(dir, '.git', 'index.lock')
const isLocked = dir => existsSync(lockFile(dir))
const lockWords = file => `a git lock file is in the way (${file}): another git is at work there, or one stopped half-way. Nothing in it was touched, and the lock was left where it is`
const LOCKED = /a git lock file is in the way|Unable to create '[^']+index\.lock'/
/** Why git failed in one copy, as one short line for the log. */
const gitWhy = error => {
  const raw = String(error?.stderr || error?.message || error).trim()
  const lock = raw.match(/Unable to create '([^']+\.lock)'/)
  return lock ? lockWords(lock[1]) : error?.killed ? 'git took too long there and was stopped' : raw.split('\n').filter(Boolean).slice(-2).join(' ')
}
const COPY_MAKING = 'Its own copy of the project is being made. The project is large, so this can take a minute or two. It starts by itself when the copy is ready.'
const COPY_FAILED = 'Its own copy of the project folder could not be made, so it did not start. Nothing in the project was changed. Comment on it to let it try again; if it happens again, check that this computer has free disk space.'
// what a task says while it waits only for a spending limit, a pause or "Runs on" (see wakeOne and enforce)
const LIMITED = /^The collective has spent|has spent its \$[\d.]+ budget for this month, so its run was stopped$|has used its \d+ runs for this month, so its run was stopped$|reached its budget and is paused$| is paused$|"Runs on"/
const MAX_THREAD_CHARS = 60000 // how much of a task's conversation is put in front of an agent at once
// A task that lives for months is not allowed to grow without end: its thread keeps its opening entries and its newest
// ones, and counts the ones let go from between them, so the board file, a save and a task's page all stay small.
export const MAX_THREAD = 300 // how many entries of a task's thread are kept
export const THREAD_HEAD_KEEP = 10 // how many of those are its oldest, which say what the task was for
/**
 * Keep a task's thread within MAX_THREAD entries: the oldest THREAD_HEAD_KEEP and the newest of the rest. How many were
 * let go, over all time, is counted in task.threadTrimmed, which a task that was never trimmed does not have. The last
 * entry stays last, so the number of the next entry still goes up by one. Returns how many entries were let go now.
 */
export function trimThread(task) {
  const removed = (task.thread?.length ?? 0) - MAX_THREAD
  if (!(removed > 0)) return 0
  task.thread = [...task.thread.slice(0, THREAD_HEAD_KEEP), ...task.thread.slice(-(MAX_THREAD - THREAD_HEAD_KEEP))]
  task.threadTrimmed = (task.threadTrimmed ?? 0) + removed
  return removed
}
const LIMIT_SHOWN_MS = 2 * 60 * 60000 // how long a tool's usage-limit failure is shown after the run ended
const SAYS_CHARS = 600 // how much of an agent's latest words the Inbox gets with each refresh

// Why a run failed, in plain words, from fixed word lists (not a guess by a model). Checked only on the last lines of a
// run that failed, first match wins. Each sentence says what happened and where to change it; it picks nothing.
const AGAIN = 'then comment on the task to let it try again.'
const UNKNOWN = { why: 'unknown', words: `It stopped with an error The Collective does not recognise. The last lines it printed are kept on the task; look at them, ${AGAIN}` }
const REASONS = [
  { why: 'disk', words: `This computer's disk is full. Free some space on it, ${AGAIN}`,
    test: /\bENOSPC\b|\bno space left on device\b/i },
  { why: 'sign-in', words: `The tool it runs on could not sign in. Sign in to that tool again on this computer, ${AGAIN}`,
    test: /\b(?:not (?:logged|signed) in|please (?:log|sign) ?in|(?:log|sign) ?in (?:is )?required|unauthori[sz]ed|invalid[ _-]api[ _-]key|incorrect api key|api key (?:is )?(?:missing|invalid|not set)|authentication (?:failed|error|required)|authentication_error|(?:http|status|error|code)\W{0,3}401)\b/i },
  { why: 'limit', words: `The tool it runs on said it has run out of allowance or reached a usage limit. You can wait, add allowance to that tool, or choose something else under Runs on in the agent's settings, ${AGAIN}`,
    test: /prompt turn ended with reason: failed|\b402 Payment Required\b|\b(?:usage |credit |account )?balance (?:is )?(?:exhausted|depleted|used up)\b|\b(?:quota(?: has been| is| was)?[ _](?:exceeded|reached|exhausted)|quota[ _](?:error|failure)|(?:error|code|type|reason)[\"']?\s*[:=]\s*[\"']?quota(?:_\w+)?|resource_exhausted|seven_day(?:_[a-z0-9]+)*|hit your limit|out of extra usage|exceeded (?:your |the )?(?:current )?quota|insufficient[_ ](?:quota|credits?|balance|funds)|credit balance is too low|out of credits?|usage limit|rate[ _]limit(?:ed|_error| exceeded| reached)|(?:hit|reached) (?:the |a |your )?rate limit|too many requests|(?:http|status|error|code)\W{0,3}429)\b/i },
  { why: 'session', words: `The tool could not find or continue the saved session for this task. Start it again without the old session, or choose something else under Runs on in the agent's settings, ${AGAIN}`,
    test: /\b(?:no (?:saved |resumable )?session|session (?:not found|expired|missing|is invalid|could not be (?:found|resumed|continued))|could not (?:find|resume|continue) (?:the |your |a )?session|session "[^"]*" does not exist)\b/i },
  { why: 'not-found', words: `The tool it runs on was not found on this computer. Install it, or choose another one under Runs on in the agent's settings, ${AGAIN}`,
    test: /\bcommand not found\b|\bspawn \S+ ENOENT\b|\bis not recognized as an internal or external command\b/i },
  { why: 'model', words: `The tool did not recognise the model name it was given. Check the model in the agent's settings, ${AGAIN}`,
    test: /\b(?:unknown model|invalid model|unsupported model|model_not_found|no such model|model not found|model [`'"]?[\w./:@-]+[`'"]? (?:was not found|not found|does not exist|is not supported|is not available))\b/i },
  { why: 'connection', words: `It could not reach the internet or the service it needs. Check this computer's connection, ${AGAIN}`,
    test: /\b(?:ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH|could not resolve host|getaddrinfo|network (?:error|is unreachable|unreachable|request failed)|connection (?:refused|reset|timed out)|(?:failed|unable) to connect|could not connect|couldn't connect|fetch failed|could not reach (?:https?:\/\/|the )\S+|transport failed|did not answer within \d+ ?s|retry_deadline)\b/i },
]
/**
 * Why a failed run stopped: { why, words }, where `why` is one of disk, sign-in, limit, session, not-found, model,
 * connection or unknown, and `words` one plain sentence for the owner. Only the last events are read; what the tool reported as an
 * error first, then (to be careful) only the very last lines of everything else, never the commands it ran.
 */
export function whyFailed(events) {
  const last = (Array.isArray(events) ? events : []).slice(-30)
  const loud = last.filter(event => event?.kind === 'error' || event?.kind === 'note')
  const rest = last.filter(event => event && !['error', 'note', 'tool', 'info'].includes(event.kind)).slice(-5)
  for (const group of [loud, rest]) {
    const text = group.map(event => String(event.text ?? '').slice(-2000)).join('\n')
    const found = REASONS.find(reason => reason.test.test(text))
    if (found) return { why: found.why, words: found.words }
  }
  return { ...UNKNOWN }
}
const lowerFirst = text => text.charAt(0).toLowerCase() + text.slice(1)
// Flags that widen what a tool may do, or point it at other settings. The short and exact ones count only as a whole
// argument, or as `--flag=value`: `-s` is not found inside an ordinary word.
const WHOLE_FLAGS = /^(?:--dangerously-bypass-approvals-and-sandbox|--full-auto|--sandbox|-s|--ask-for-approval|-a|--approval-policy|--patch|--profile|--add-dir|--cd|-C|--mcp-config|--settings)(?:=|$)/
const LOOSE_FLAGS = /allowed-?tools|skip-permissions|permission-mode|always-approve|--auto|--yolo|-y$/i
export const PERMISSION_FLAGS = { test: arg => LOOSE_FLAGS.test(arg) || WHOLE_FLAGS.test(arg) }
/** Those of them whose value is the next argument, when it is not written as `--flag=value`. */
const WHOLE_VALUE_FLAGS = /^(?:--sandbox|-s|--ask-for-approval|-a|--approval-policy|--patch|--profile|--add-dir|--cd|-C|--mcp-config|--settings)$/
export const PERMISSION_VALUE_FLAGS = { test: arg => /^--?(allowed-?tools|permission-mode)$/i.test(arg) || WHOLE_VALUE_FLAGS.test(arg) }
// Flags that choose another model or settings file, or take up a saved session. Whole arguments only, or `--flag=value`:
// `-m` is not found inside an ordinary word.
export const MODEL_SESSION_FLAGS = /^(?:--model|-m|--config|-c|--resume|--continue)(?:=|$)/
/** Written without `=value`, each of them takes the next argument with it. */
export const MODEL_SESSION_VALUE_FLAGS = /^(?:--model|-m|--config|-c|--resume|--continue)$/

// What an agent is told about doing many separate checks at once. The number comes from this computer, whatever it is,
// and grows with it: half of its processor threads, with no upper limit, so a bigger computer is used more (the
// owner's decision). It is advice to one agent and is not shared out between agents, so several agents doing this at
// once can ask for more than the computer has; it is left out altogether while memory or swap is short. On a computer
// with too few threads to share, nothing is said.
export const sideBySide = (leads, threads = availableParallelism()) => {
  if (!(threads >= 4)) return []
  const many = Math.max(2, Math.floor(threads / 2))
  return [
    `- This computer has ${threads} processor threads. When you have many separate checks to run (a list of tests, files or cases that do not depend on each other), run them side by side, about ${many} at a time, not one after another: a long list run singly leaves the computer idle and keeps everyone waiting. Give each its own scratch folder so they cannot disturb each other, and run a long list in batches so that you see results as you go.`,
    leads ? `- When you hand out a job made of many separate checks, say so in the order, and say they are to be run side by side.` : '',
  ].filter(Boolean)
}

// When a disk, memory or swap is nearly used up an agent is told so, and told what to do instead. Measured at most once a minute.
let diskTold = { at: 0, lines: [] }
export const lowDiskWords = (stateDir, measure = machineState, now = Date.now()) => {
  if (now - diskTold.at > 60000 || measure !== machineState) {
    let low = []
    try { low = measure({ stateDir }).filter(place => place.low) } catch { /* cannot be measured: say nothing */ }
    const lines = low.map(place => place.tell).filter(Boolean)
    if (measure !== machineState) return lines
    diskTold = { at: now, lines }
  }
  return diskTold.lines
}

// Every agent is told to leave nothing behind that takes up disk space.
export const CLEAN_UP = '- Clean up after yourself, and only after yourself. Put temporary files in one folder that you made in this run, and before you stop delete that folder and nothing else. Delete as you go on a long job: a scratch copy goes as soon as its check has finished. Never delete the temporary folder of the computer itself or anything in it that you did not make in this run, never delete your task\'s own copy of the project, and never delete or tidy anything belonging to another agent or the owner. If you started a program that is still running, stop that one program by the number it was given when you started it; never stop programs by name.'
// Where an agent's temporary files go. When the collective really made the run's folder, it removes it afterwards.
export const scratchWords = own => own
  ? '- Temporary files go in the folder named in $CREW_SCRATCH (the temporary folder of this run: TMPDIR, TMP and TEMP point to it too). Make a subfolder there for each separate check. The collective removes the whole folder when your run ends. Do not put scratch files in the project folder: everything in it is saved and merged.'
  : '- For temporary files make a fresh folder with `mktemp -d` and use only that. Do not put scratch files in the project folder: everything in it is saved and merged.'

/** Every task by its id, with an index from a task to its parts, kept in the order a scan of all tasks would find them. */
class Tasks extends Map {
  /** Forget the index; the next look builds it again. Anything that changes the parent of a task already here must call this. */
  reindex() { this.parts = undefined }
  set(id, task) {
    if (this.has(id)) this.reindex() // replaced where it stood, which is not the end of the list
    else if (this.parts) this.addPart(task)
    return super.set(id, task)
  }
  delete(id) { this.reindex(); return super.delete(id) }
  clear() { this.reindex(); super.clear() }
  addPart(task) { const parts = this.parts.get(task.parent); if (parts) parts.push(task); else this.parts.set(task.parent, [task]) }
  partsOf(id) {
    if (!this.parts) { this.parts = new Map(); for (const task of this.values()) this.addPart(task) }
    return [...this.parts.get(id) ?? []]
  }
}

/**
 * Spend and runs per calendar month, for everyone and per agent (a helper counts for the agent it works for). The runs
 * tell when something the totals are made of changes; only then are they added up again, in one pass for every agent.
 * Adding up afresh, rather than adding and taking away, keeps a budget free of rounding that builds up.
 */
class Totals {
  static of(crew) { if (!Totals.known.has(crew)) Totals.known.set(crew, new Totals(crew)); return Totals.known.get(crew) }
  static known = new WeakMap() // one per crew, so a run is watched once however many boards look at it
  constructor(crew) {
    const workers = this.workers = crew.workers
    for (const worker of workers.values()) this.watch(worker)
    workers.set = (id, worker) => { this.months = undefined; this.watch(worker); return Map.prototype.set.call(workers, id, worker) }
    workers.delete = id => { this.months = undefined; return Map.prototype.delete.call(workers, id) }
  }
  watch(worker) {
    for (const key of ['costUsd', 'member', 'actsFor', 'startedAt']) {
      let value = worker[key]
      Object.defineProperty(worker, key, { enumerable: true, configurable: true, get: () => value, set: next => { if (next !== value) { value = next; this.months = undefined } } })
    }
  }
  /** { usd, runs } of one agent in a month, or of everyone when no name is given. */
  get(month, name) {
    if (!this.months) {
      this.months = new Map()
      for (const worker of this.workers.values()) {
        const key = String(worker.startedAt).slice(0, 7)
        if (!this.months.has(key)) this.months.set(key, { all: { usd: 0, runs: 0 }, agents: new Map() })
        const { all, agents } = this.months.get(key), who = worker.member ?? worker.actsFor
        if (!agents.has(who)) agents.set(who, { usd: 0, runs: 0 })
        for (const total of [all, agents.get(who)]) { total.runs++; if (worker.costUsd) total.usd += worker.costUsd }
      }
    }
    const found = this.months.get(month)
    return (name === undefined ? found?.all : found?.agents.get(name)) ?? { usd: 0, runs: 0 }
  }
}

// Snapshots of the board, in <stateDir>/backups. Only a plain file with exactly this name is one: the time has no colon or slash in it.
/** A time as the runs record it. Two of these are in the order of their text, so the last day needs no parsing of thousands of dates. */
/** The hours a count looks back over: a number is held within an hour and a week, and anything else is the last day. */
const windowHours = hours => Number.isFinite(hours) ? Math.min(168, Math.max(1, hours)) : 24
const ISO_TIME = /^\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d\.\d{3}Z$/
const BACKUP_NAME = /^board-(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)(\d{3})Z\.json$/
const KEEP_BACKUPS = 5
// A snapshot taken by the clock rather than by hand keeps more behind it, and nothing ever keeps more than this.
const KEEP_AUTO_BACKUPS = 30
// What may be asked for by name when one snapshot is checked: one name in that folder, never a way out of it.
const CHECKED_NAME = /^board-[A-Za-z0-9._-]+\.json$/
const BACKUP_PARTS = ['tasks', 'approvals', 'goals', 'projects', 'routines']
const BACKUP_NOUNS = ['task', 'approval', 'goal', 'project', 'routine']

export class Board {
  constructor(crew) {
    this.crew = crew
    this.totals = Totals.of(crew)
    this.revision = 0 // goes up with every save, so a reader can tell that nothing has changed since it last looked
    this.summaries = new WeakMap() // task -> its last summary and the key it was built from (see summary)
    this.tasks = new Tasks(); this.approvals = new Map(); this.waiters = new Set()
    this.goals = new Map(); this.projects = new Map(); this.routines = new Map()
    this.counter = 0
    this.notifySession = undefined // (sessionId, text): tell a DSH session about a task it created
    this.needsOwner = undefined // (kind, text, taskId): something is waiting for the owner; kind is ask, review or stuck
    this.recordNotices = new Map()
    this.backups = { count: 0, newestAt: null } // what listBackups last found, so that health tells it without a look at the disk
    const read = (file, fallback) => readJson(join(crew.stateDir, file), fallback, crew.log)
    const saved = read('board.json', { tasks: [], approvals: [], counter: 0 })
    for (const task of saved.tasks ?? []) {
      // A run that was going when DSH stopped is gone. Say so on the task rather than leave it looking busy.
      const lastRun = crew.get(task.runs?.at(-1))
      const lastStatus = task.thread?.findLast?.(entry => entry.kind === 'status')
      const stoppedByShutdown = task.status === 'blocked' && lastStatus?.by === 'board' && /'s run was stopped\./.test(String(lastStatus.text ?? ''))
      const blockedCanResume = task.status !== 'blocked' || stoppedByShutdown
      const cut = !CLOSED.has(task.status) && !task.stoppedByOwner && !task.setAside && blockedCanResume && ((task.status !== 'blocked' && task.activeRun && crew.get(task.activeRun)?.status === 'lost') || lastRun?.cutByRestart === true)
      if (lastRun?.cutByRestart) lastRun.cutByRestart = 'carried on' // told once
      delete task.activeRun; delete task.pendingWake
      if (cut) {
        // A collective runs without anyone watching: a run cut off by a restart picks up again by itself, in its own
        // conversation, as soon as there is a place. Only a competing attempt waits for a person's word.
        task.waiting = task.attemptOf
          ? `${task.assignee ?? 'The agent'} was cut off when DSH restarted. Comment on the task to let it carry on.`
          : `${task.assignee ?? 'The agent'} was cut off when DSH restarted and carries on by itself.`
        task.thread.push({ n: (task.thread.at(-1)?.n ?? 0) + 1, at: now(), by: 'board', kind: 'event', text: task.waiting })
        if (task.attemptOf) task.ownerHold = true // an attempt cut off waits for a person's word on it, whatever its group does meanwhile
        else { if (task.status === 'blocked') task.status = 'in_progress'; task.queued = true }
      } else if (!CLOSED.has(task.status) && task.status !== 'blocked' && !task.stoppedByOwner && !task.setAside && task.waiting === COPY_MAKING) {
        // A background copy interrupted by a restart has no job left in memory: re-queue the task so drain() resumes it.
        delete task.waiting
        if (!task.attemptOf) task.queued = true
      }
      trimThread(task) // a thread saved before there was a limit, or grown past it just above
      this.tasks.set(task.id, task)
    }
    for (const task of this.tasks.values()) if (task.group) this.repairGroupRecord(task)
    for (const approval of saved.approvals ?? []) this.approvals.set(approval.id, approval)
    for (const goal of saved.goals ?? []) this.goals.set(goal.id, goal)
    for (const project of saved.projects ?? []) this.projects.set(project.id, project)
    for (const routine of saved.routines ?? []) this.routines.set(routine.id, routine)
    this.ids = saved.ids ?? { G: 0, P: 0, R: 0 }
    this.settings = saved.settings ?? {} // budgetUsd: the most the whole collective may spend in a month; maxRunning: how many agents may work at once
    this.hiveFile = join(crew.hiveDir ?? crew.stateDir, 'escalation.json')
    const oldHive = this.settings.escalation?.hive
    if (!existsSync(this.hiveFile) && Array.isArray(oldHive) && oldHive.length) writeJson(this.hiveFile, { hive: oldHive }, 1)
    this.hiveEscalation = readJson(this.hiveFile, { hive: [] }, crew.log)
    if (this.settings.escalation) delete this.settings.escalation.hive
    this.defaultRunning = crew.maxRunning
    if (this.settings.maxRunning) crew.maxRunning = this.settings.maxRunning
    this.defaultRunMinutes = crew.maxRunMinutes
    if (this.settings.maxRunMinutes) crew.maxRunMinutes = this.settings.maxRunMinutes
    this.defaultQuietMinutes = crew.quietMinutes
    this.defaultLoopLimit = crew.loopLimit
    crew.ownScratch = this.settings.ownScratch === true
    if (Number.isFinite(this.settings.loopLimit) && this.settings.loopLimit >= 0) crew.loopLimit = Math.floor(this.settings.loopLimit)
    if (this.settings.quietMinutes !== undefined) crew.quietMinutes = this.settings.quietMinutes
    try { this.listBackups() } catch (error) { crew.log(`could not count the backups: ${error}`) } // once, so that the count is right from the start
    this.clock = setInterval(() => { try { this.runDue(); this.wakeUnpaused(); this.peakLimit(); this.enforce(); this.crew.checkTimeouts(); this.collectAsync().catch(error => crew.log(`routines: ${error}`)); this.drain() } catch (error) { crew.log(`routines: ${error}`) } }, 20000)
    this.clock.unref?.()
    this.counter = saved.counter ?? this.tasks.size
    // kept on the run: its activity leaves memory long before a usage limit stops being news (see toolLimits)
    crew.finishHooks.push(worker => { if (worker.status === 'failed') worker.failedWhy = whyFailed(crew.events.get(worker.id)).why })
    crew.finishHooks.push(worker => { if (worker.taskId) this.runEnded(worker) })
    // a run without a task (a helper, or one started from a session) may have been the last one a switch waited for
    crew.finishHooks.push(worker => { this.applySwitch(worker.member ?? worker.actsFor) })
    crew.finishHooks.push(() => this.drain()) // a place came free: start whatever was waiting for one
    crew.renameHooks.push((from, to) => this.renamed(from, to))
    crew.teamChecks.push(team => this.checkTeam(team))
  }
  save() {
    this.revision++
    if (this.sealed) return // stop() has written for the last time: the file is not this board's any more
    clearTimeout(this.timer)
    this.timer = setTimeout(() => this.saveInBackground(), 200)
    this.timer.unref?.()
    if (!this.saveMaxTimer) {
      this.saveMaxTimer = setTimeout(() => this.saveInBackground(), 10_000)
      this.saveMaxTimer.unref?.()
    }
  }
  clearSaveTimers() {
    clearTimeout(this.timer); this.timer = undefined
    clearTimeout(this.saveMaxTimer); this.saveMaxTimer = undefined
  }
  get boardFile() { return join(this.crew.stateDir, 'board.json') }
  toSave() {
    return { counter: this.counter, ids: this.ids, settings: this.settings, tasks: [...this.tasks.values()], approvals: [...this.approvals.values()],
      goals: [...this.goals.values()], projects: [...this.projects.values()], routines: [...this.routines.values()] }
  }
  /** What the timers do: the disk works while everything else carries on. */
  async saveInBackground() {
    this.clearSaveTimers()
    if (this.sealed) return
    if (this.saving) { this.saveAgain = true; return } // one at a time: the board as it is when this one is done is written then
    this.saving = true; this.saveAgain = false
    this.revision++
    try { await writeJsonAsync(this.boardFile, this.toSave()) } catch (error) { this.crew.log(`could not save the board: ${error}`) }
    this.saving = false
    if (this.saveAgain) this.saveInBackground()
  }
  /** At once: the file is on disk when this returns, and a background save still under way will not replace it. */
  saveNow() {
    this.revision++ // some changes are written at once, without save()
    this.clearSaveTimers(); this.saveAgain = false
    if (this.sealed) return
    try { writeJson(this.boardFile, this.toSave()) } catch (error) { this.crew.log(`could not save the board: ${error}`) }
  }
  /** The same, but a write that fails is thrown: for a choice that must be on disk before a merge or before copies are removed. */
  saveNowStrict() {
    this.revision++
    this.clearSaveTimers(); this.saveAgain = false
    if (this.sealed) return
    writeJson(this.boardFile, this.toSave())
  }
  get backupDir() { return join(this.crew.stateDir, 'backups') }
  /**
   * Write a small snapshot of the board, without the threads and logs of its tasks, and keep the newest five, or the
   * newest thirty when it is one taken by the clock ({ auto: true }). The disk works while everything else carries on.
   * Resolves to { filename, sizeBytes, createdAt }.
   */
  async takeBackup(options) {
    mkdirSync(this.backupDir, { recursive: true })
    // always later than the newest one, written or still being written, so that two in the same moment get their own names and the new one is never the one pruned
    this.lastBackupAt = Math.max(Date.now(), (Date.parse(this.listBackups()[0]?.createdAt) || 0) + 1, (this.lastBackupAt || 0) + 1)
    const createdAt = new Date(this.lastBackupAt).toISOString()
    const filename = `board-${createdAt.replace(/[-:.]/g, '')}.json`, file = join(this.backupDir, filename)
    const tasks = [...this.tasks.values()].map(({ thread, runs, escalation, ...task }) => task)
    const landed = await writeJsonAsync(file, { takenAt: createdAt, ...this.toSave(), tasks })
    const sizeBytes = landed ? statSync(file, { throwIfNoEntry: false })?.size : undefined
    if (sizeBytes === undefined) throw new Error(`The snapshot ${filename} could not be written.`)
    const made = { filename, sizeBytes, createdAt }
    this.backups = { count: this.backups.count + 1, newestAt: createdAt } // right even when the pruning below cannot list the folder
    this.pruneBackups(options?.auto === true ? KEEP_AUTO_BACKUPS : KEEP_BACKUPS)
    return made
  }
  /**
   * Remove all but the newest `keep` snapshots: a whole number from one to thirty, and anything else is five. Never throws.
   * Only a plain file in the backup folder with the name of a snapshot is removed, one at a time: one that is already gone
   * is passed over, and one that cannot be removed is said in the log while the rest are still removed. Returns how many it removed.
   */
  pruneBackups(keep = KEEP_BACKUPS) {
    const kept = Number.isInteger(keep) && keep >= 1 ? Math.min(keep, KEEP_AUTO_BACKUPS) : KEEP_BACKUPS
    let removed = 0
    try {
      const all = this.listBackups()
      let left = all.length
      for (const { filename } of all.slice(kept)) {
        const file = join(this.backupDir, filename)
        try {
          // looked at again just before it goes: the name of a snapshot, in this folder, and a plain file, not a link or a folder that took its place
          if (!BACKUP_NAME.test(filename) || relative(this.backupDir, file) !== filename) { left--; continue }
          const about = lstatSync(file, { throwIfNoEntry: false })
          if (!about?.isFile()) { left--; continue } // gone already, or no longer a snapshot
          rmSync(file); left--; removed++
        } catch (error) {
          if (error?.code === 'ENOENT') left-- // something else removed it first
          else this.crew.log(`could not remove an old backup: ${error}`)
        }
      }
      this.backups = { count: left, newestAt: all[0]?.createdAt ?? null }
    } catch (error) { this.crew.log(`could not remove an old backup: ${error}`) }
    return removed
  }
  /** How many snapshots there are and when the newest was taken, { count, newestAt }, as last seen: memory only, never the disk. */
  backupSummary() { return { count: this.backups.count, newestAt: this.backups.newestAt } }
  /** The snapshots there are, newest first. A link, a folder or any other file in there is not one, so it is never listed and never pruned. */
  listBackups() {
    const found = !existsSync(this.backupDir) ? [] : readdirSync(this.backupDir, { withFileTypes: true }).filter(entry => entry.isFile() && BACKUP_NAME.test(entry.name)).map(({ name }) => ({
      filename: name, sizeBytes: statSync(join(this.backupDir, name), { throwIfNoEntry: false })?.size, createdAt: name.replace(BACKUP_NAME, '$1-$2-$3T$4:$5:$6.$7Z') }))
      .filter(entry => entry.sizeBytes !== undefined) // one removed while the folder was being read is not there
      .sort((left, right) => left.filename < right.filename ? 1 : -1)
    this.backups = { count: found.length, newestAt: found[0]?.createdAt ?? null }
    return found
  }
  /**
   * Look at one snapshot and say whether it is a sound one. Only reads: the board and every file stay as they are.
   * Returns { ok, filename, sizeBytes, counts, summary }, never anything that is in the snapshot. A name that is not one
   * plain name of a snapshot is refused before anything is read (error.status 400); no plain file of that name is 404.
   */
  verifyBackup(filename) {
    const refused = () => Object.assign(new Error('That backup name is not allowed.'), { status: 400 })
    const missing = () => Object.assign(new Error('There is no backup with that name.'), { status: 404 })
    if (typeof filename !== 'string' || !CHECKED_NAME.test(filename) || filename.includes('..') || basename(filename) !== filename) throw refused()
    const file = join(this.backupDir, filename)
    // a link is not a snapshot, as in listBackups, and is never followed
    if (!lstatSync(file, { throwIfNoEntry: false })?.isFile()) throw missing()
    if (relative(realpathSync(this.backupDir), realpathSync(file)) !== filename) throw refused()
    let bytes
    try { bytes = readFileSync(file, { flag: constants.O_RDONLY | constants.O_NOFOLLOW }) } catch { throw missing() }
    const counts = Object.fromEntries(BACKUP_PARTS.map(part => [part, 0]))
    let saved
    try { saved = JSON.parse(bytes.toString('utf8')) } catch { /* not a snapshot */ }
    const plain = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value)
    const ok = plain(saved) && BACKUP_PARTS.every(part => Array.isArray(saved[part])) && saved.tasks.every(plain)
    if (ok) for (const part of BACKUP_PARTS) counts[part] = saved[part].length
    const summary = ok ? `This backup looks sound: ${BACKUP_PARTS.map((part, at) => `${counts[part]} ${BACKUP_NOUNS[at]}${counts[part] === 1 ? '' : 's'}`).join(', ')}.` : 'This backup could not be read as a board snapshot.'
    return { ok, filename, sizeBytes: bytes.length, counts, summary }
  }

  /** Stop the clock and write down anything not saved yet. */
  /** Called once the collective is fully set up (its address and its ways of telling people are in place). */
  start() {
    for (const task of this.tasks.values()) if (task.group) this.repairGroupRecord(task)
    // a finished attempt of an open group whose own copy is gone (an older version removed it): made again so it can be kept
    for (const task of this.tasks.values()) if (task.group && !task.group.closed) { try { this.restoreCopies(task) } catch (error) { this.crew.log(`${task.id}: ${error}`) } }
    // a group saved already waiting for the owner by an older version: its attempts get their own holds now
    for (const task of this.tasks.values()) if (task.group && !task.group.closed && !task.group.starting && !task.group.keeping && task.status === 'in_review' && this.groupState(task) !== 'running') this.holdAttempts(task)
    for (const [taskId, text] of this.recordNotices) {
      try { this.needsOwner?.('review', `${taskId}: ${text}`, taskId) } catch (error) { this.crew.log(`notify: ${error}`) }
    }
    this.recordNotices.clear()
    // a Keep that DSH stopped in the middle of: finished, or undone, from what the project itself holds
    for (const task of this.tasks.values()) if (task.group?.keeping && !task.group.closed) { try { this.finishInterruptedKeep(task) } catch (error) { this.crew.log(`${task.id}: ${error}`) } }
    // a Keep or Drop that DSH stopped after it was recorded, before every status was set: finished the same way
    for (const task of this.tasks.values()) if (task.group?.closed) { try { this.finishSettled(task) } catch (error) { this.crew.log(`${task.id}: ${error}`) } }
    // a hand-in made just before DSH stopped: its run is gone, so the news is passed on now
    for (const task of this.tasks.values()) if (task.tellLater && !(task.activeRun && this.crew.get(task.activeRun)?.status === 'running')) {
      const run = this.crew.get(task.runs?.at(-1)), brake = CLOSED.has(task.status) && (run?.status === 'stopped' || run?.status === 'lost')
      if (brake) this.noWake = true
      try { this.tell(task, 'board') } catch (error) { this.crew.log(`${task.id}: ${error}`) } finally { if (brake) this.noWake = false }
    }
    try { this.tidyGroups() } catch (error) { this.crew.log(`attempts: ${error}`) } // copies a settled group could not remove before DSH stopped
    try { sweepIncompleteCopies(join(this.crew.stateDir, 'copies'), id => Boolean(this.tasks.get(id)?.copy)) } catch (error) { this.crew.log(`copies sweep: ${error}`) }
    // a group whose attempts all ended (or were cut off) before DSH stopped: nothing else would ever move it again
    for (const task of this.tasks.values()) if (task.group && !task.group.closed) { try { this.checkGroup(task) } catch (error) { this.crew.log(`${task.id}: ${error}`) } }
    // re-arm any gathered hand-in wake timers that were pending when DSH stopped
    for (const task of this.tasks.values()) {
      if (!Number.isFinite(task.gatherWakeAt)) continue
      if (CLOSED.has(task.status) || task.status === 'blocked' || task.stoppedByOwner) { delete task.gatherWakeAt; continue }
      const delay = task.gatherWakeAt - Date.now()
      if (delay <= 0) {
        delete task.gatherWakeAt
        try { this.wake(task) } catch (error) { this.crew.log(`${task.id}: ${error}`) }
      } else {
        this.gathering ??= new Map()
        const timer = setTimeout(() => { this.gathering.delete(task.id); delete task.gatherWakeAt; if (!this.closed) this.wake(task) }, delay)
        timer.unref?.()
        this.gathering.set(task.id, timer)
      }
    }
    // a switch that was waiting for a run to end when DSH stopped: that run is gone, so the switch is made now
    for (const member of this.crew.team) if (member.pendingSwitch) { try { this.applySwitch(member.name) } catch (error) { this.crew.log(`${member.name}: ${error}`) } }
    this.save() // said once: not again after the next restart
  }
  /** For good: after this nothing starts any more, whatever is still queued or due. */
  stop() { this.closed = true; clearInterval(this.clock); for (const timer of this.gathering?.values() ?? []) clearTimeout(timer); for (const copy of this.copying?.values() ?? []) copy.stop.abort(); if (this.timer || this.saveMaxTimer || this.saving) this.saveNow(); this.sealed = true }

  /** Reopen a damaged choice, or an old choice whose attempts were reopened, before recovery can act on it. */
  repairGroupRecord(start) {
    const group = start.group
    if (!group) return
    const attempts = this.list().filter(task => task.attemptOf === start.id).map(task => task.id)
    const members = new Set(attempts)
    const object = typeof group === 'object' && !Array.isArray(group)
    const listed = object && Array.isArray(group.attempts) && group.attempts.length === attempts.length
      && new Set(group.attempts).size === attempts.length && group.attempts.every(id => members.has(id))
    const member = id => typeof id === 'string' && members.has(id)
    const knownChoice = object && (group.closed === 'dropped' || (group.closed === 'kept' && member(group.kept)))
    // An old version's choice whose attempts were reopened afterwards. Told apart from a Keep or Drop that DSH stopped
    // in the middle of by the starting task: Keep and Drop set its final status last of all, so an interrupted one never
    // has it. A starting task already in its final status with an attempt open again is an old, reopened group.
    // (Whether closedAt is there decides nothing: the older versions wrote it with every choice.)
    const final = group?.closed === 'kept' ? 'done' : 'cancelled'
    const oldReopened = listed && knownChoice && start.status === final && group.attempts.some(id => !CLOSED.has(this.tasks.get(id).status))
    const validChoice = object && (group.closed === undefined || knownChoice)
      && (group.closed === 'kept' ? member(group.kept) : group.kept === undefined)
      && (group.keeping === undefined || (!group.closed && member(group.keeping)))
    if (!oldReopened && listed && validChoice) return
    const keptOne = oldReopened && group.closed === 'kept' ? this.tasks.get(group.kept) : undefined
    const text = oldReopened
      ? `${keptOne ? `An older version of The Collective recorded that you kept ${keptOne.id}${keptOne.assignee ? ` (${keptOne.assignee})` : ''}, and the work it had then was put into your project` : 'An older version of The Collective recorded that you dropped all of these attempts, and nothing from them was put into your project'}, but more work was handed in on these attempts afterwards and is not in your project. Nothing was cancelled or removed. The group is open again so you can review all the work and choose what to do.`
      : 'The saved record for these attempts was damaged or too old to read safely. No choice was made and no work was changed. The group is open again so you can compare the attempts and choose what to do.'
    start.group = { ...(object ? group : {}), attempts }
    for (const key of ['closed', 'closedAt', 'kept', 'keeping', 'starting']) delete start.group[key]
    if (CLOSED.has(start.status)) start.status = 'in_review'
    this.note(start, 'board', 'event', text)
    if (oldReopened) this.restoreCopies(start)
    if (this.needsOwner) {
      try { this.needsOwner('review', `${start.id}: ${text}`, start.id) } catch (error) { this.crew.log(`notify: ${error}`) }
    } else this.recordNotices.set(start.id, text)
  }
  /**
   * An open group whose finished attempt lost its own copy (an older version removed it after the attempt's later run,
   * and saved its work on its branch in the project folder): the copy is made again from that branch, so the attempt
   * can be kept without another run. Nothing runs, and nothing is added to the project. Work already merged is left alone.
   */
  restoreCopies(start) {
    if (!start?.group || start.group.closed || start.group.starting || start.group.keeping) return
    for (const task of this.attemptsOf(start)) {
      const copy = task.copy
      if (!copy?.dir || !copy.into || !copy.branch || copy.merged || existsSync(copy.dir) || this.attemptState(task) !== 'finished') continue
      try {
        if (!repoOf(copy.into)) throw new Error('the project folder is not there')
        task.copy = { ...copy, ...makeCopy({ repo: copy.into, dir: copy.dir, branch: copy.branch, from: copy.branch, base: copy.base, leaveOut: this.leaveOutFor(task) }) }
        delete task.copyGone
        this.note(task, 'board', 'event', 'its own copy of the project was made again from its work saved in the project folder, so it can be kept. Nothing was run and nothing was added to your project.')
      } catch (error) {
        this.crew.log(`${task.id}: its copy could not be made again: ${error.message ?? error}`)
        const why = `Its own copy of the project could not be made again from its saved work, so it cannot be kept from here. Nothing was changed or lost.`
        if (task.copyGone !== why) { task.copyGone = why; this.note(task, 'board', 'event', why) }
      }
    }
  }
  /** Why nothing can be kept from a group whose attempts have all ended, truthfully: also when one did finish. */
  noneKeptWords(start) {
    const finished = this.attemptsOf(start).filter(task => this.attemptState(task) === 'finished')
    if (!finished.length) return 'every attempt has ended and none finished its work. Nothing was put into the project.'
    const name = task => `${task.id}${task.assignee ? ` (${task.assignee})` : ''}`
    const why = finished.map(task => task.copy?.merged ? `the work of ${name(task)} is already in your project` : `${name(task)} no longer has its own copy`).join('; ')
    return `every attempt has ended and ${finished.map(name).join(' and ')} finished, but there is nothing more to keep: ${why}. The project was not changed.`
  }

  // ---- goals and projects: why the work is being done, and where
  saveGoal({ id, title, description, parent, status }) {
    let goal = id ? this.goals.get(id) : undefined
    if (id && !goal) throw new Error(`No goal ${id}`)
    if (!goal) {
      if (!String(title ?? '').trim()) throw new Error('A goal needs a title')
      goal = { id: `G-${++this.ids.G}`, title: '', description: '', status: 'active', createdAt: now() }
      this.goals.set(goal.id, goal)
    }
    if (title !== undefined && String(title).trim()) goal.title = clip(String(title).trim(), 300)
    if (description !== undefined) goal.description = clip(description, 8000)
    if (status !== undefined) { if (!['active', 'done', 'dropped'].includes(status)) throw new Error('A goal is active, done or dropped'); goal.status = status }
    if (parent !== undefined) {
      if (parent && !this.goals.has(parent)) throw new Error(`No goal ${parent}`)
      for (let at = parent, hops = 0; at; at = this.goals.get(at)?.parent) if (at === goal.id || ++hops > 50) throw new Error('A goal cannot sit under itself')
      goal.parent = parent || undefined
    }
    this.save()
    return goal
  }
  /** Drops the saved sessions of these agents on every task, so their next run starts fresh rather than resuming a session of another tool. */
  forgetSessions(names) {
    let changed = false
    for (const task of this.tasks.values()) for (const name of names) for (const kept of [task.sessions, task.sessionTools]) if (kept?.[name]) { delete kept[name]; changed = true }
    if (changed) this.save()
    return changed
  }
  /** True while a run of this agent, or a helper working for it, is going. */
  atWork(name) { return this.crew.running().some(worker => same(worker.member ?? worker.actsFor, name)) }
  /** The owner moves an agent to another tool or model: at once when it is idle, otherwise when its run ends. Nothing running is touched. */
  switchAgent(name, to) {
    const member = this.agent(name)
    if (!member) throw new Error(`No agent called ${name}`)
    member.pendingSwitch = to
    if (this.atWork(member.name)) { this.crew.saveNow(); return { agent: member, pending: true } }
    this.applySwitch(member.name)
    return { agent: member, applied: true }
  }
  /**
   * The owner moves several agents to another tool or model in one go: those on the tool `fromCli`, those in `names`, or both.
   * An idle agent switches at once and one at work when its run ends, as in switchAgent. An unknown name, and an agent that is
   * already on exactly that with no switch waiting, is skipped with the reason. With dryRun it only says what would happen.
   */
  switchTool({ fromCli, names = [], to, dryRun = false }) {
    const switched = [], pending = [], skipped = [], seen = new Set()
    const sameFlags = member => to.extraArgs === undefined || JSON.stringify(member.extraArgs ?? []) === JSON.stringify(to.extraArgs)
    for (const name of [...names, ...this.crew.team.filter(member => same(member.cli, fromCli)).map(member => member.name)]) {
      const member = this.agent(name), key = (member?.name ?? String(name)).toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      if (!member) { skipped.push({ agent: name, reason: `No agent called ${name}` }); continue }
      if (!member.pendingSwitch && member.cli === to.cli && (member.model || undefined) === to.model && sameFlags(member)) { skipped.push({ agent: member.name, reason: `Already on ${to.model ? `${to.cli} ${to.model}` : to.cli}` }); continue }
      const waits = dryRun ? this.atWork(member.name) : Boolean(this.switchAgent(member.name, structuredClone(to)).pending)
      ;(waits ? pending : switched).push(member.name)
    }
    return { switched, pending, skipped, ...(dryRun ? { dryRun: true } : {}) }
  }
  /** Carry out the switch an agent has waiting, if any, once nothing of it is running. A conversation held on the old tool or model is not taken up again. */
  applySwitch(name) {
    const member = this.agent(name)
    if (!(member?.pendingSwitch && !this.atWork(member.name) && this.crew.switchMember(member, member.pendingSwitch))) return
    this.forgetSessions([member.name])
    // it may just have been given something to run on: the tasks that waited for that start
    for (const task of this.list()) if (same(task.assignee, member.name) && task.waiting?.includes('"Runs on"')) this.wake(task)
  }
  /** Tools whose runs hit a usage limit lately: { cli: { count, at, message } }. Read from the runs in memory only, never from their logs. */
  toolLimits() {
    const limits = {}, since = Date.now() - LIMIT_SHOWN_MS
    for (const worker of this.crew.workers.values()) {
      if (worker.status !== 'failed' || !(Date.parse(worker.endedAt) >= since)) continue
      if ((worker.failedWhy ?? whyFailed(this.crew.events.get(worker.id)).why) !== 'limit') continue
      const entry = limits[worker.cli] ??= { count: 0, at: worker.endedAt, message: clip(REASONS.find(reason => reason.why === 'limit').words, 300) }
      entry.count++
      if (worker.endedAt > entry.at) entry.at = worker.endedAt
    }
    return limits
  }
  /**
   * How the runs that ended in the last `hours` (1 to 168, the last day if not given) went, in all and by tool: how many,
   * how they ended, what they cost and why the failed ones failed (the reason noted when the run ended, or "other").
   * Read from the runs in memory only.
   */
  recentStats(hours = 24) {
    const windowMs = windowHours(hours) * 3600000, until = Date.now(), since = until - windowMs, byTool = {}
    const plain = since >= 0 && until < 253402300800000, from = plain && new Date(since).toISOString(), to = plain && new Date(until).toISOString()
    const empty = () => ({ runs: 0, done: 0, failed: 0, stopped: 0, costUsd: 0, byReason: {} }), all = empty()
    for (const worker of this.crew.workers.values()) {
      const status = worker.status
      if (status === 'running') continue
      const at = worker.endedAt
      if (plain && typeof at === 'string' && ISO_TIME.test(at)) { if (at < from || at > to) continue }
      else { const ended = Date.parse(at); if (!(ended >= since && ended <= until)) continue }
      const tool = byTool[worker.cli || '(none)'] ??= empty(), cost = Number.isFinite(worker.costUsd) ? worker.costUsd : 0
      all.runs++; tool.runs++; all.costUsd += cost; tool.costUsd += cost
      if (status === 'done' || status === 'stopped') { all[status]++; tool[status]++ }
      else if (status === 'failed') {
        const why = typeof worker.failedWhy === 'string' && worker.failedWhy ? worker.failedWhy : 'other'
        all.failed++; tool.failed++
        all.byReason[why] = (all.byReason[why] ?? 0) + 1; tool.byReason[why] = (tool.byReason[why] ?? 0) + 1
      }
    }
    for (const count of [all, ...Object.values(byTool)]) count.costUsd = Math.round(count.costUsd * 10000) / 10000
    return { windowMs, ...all, byTool }
  }
  /**
   * Who has stalled and what the work of the last `hours` (1 to 168, the last day if not given) was: { stalled, workRatio24h }.
   * One look at the running workers and one at the tasks, from memory only. A worker has stalled after 90 minutes at work
   * or 30 minutes without a word, whatever the hours asked for.
   */
  workHealth(hours = 24) {
    const until = Date.now(), since = until - windowHours(hours) * 3600000, stalled = []
    const minutes = since => Math.max(0, Math.floor((until - Date.parse(since)) / 60000)) || 0
    for (const worker of this.crew.workers.values()) {
      if (worker.status !== 'running') continue
      const runMinutes = minutes(worker.startedAt), quietMinutes = minutes(worker.lastAt ?? worker.startedAt)
      if (runMinutes >= 90 || quietMinutes >= 30) stalled.push({ member: worker.member ?? worker.actsFor ?? worker.name, taskId: worker.taskId, runMinutes, quietMinutes })
    }
    const workRatio24h = { total: 0, done: 0, cancelled: 0, blocked: 0, inReview: 0, docOrTestOnly: 0, productCode: 0 }
    const counted = { done: 'done', cancelled: 'cancelled', blocked: 'blocked', in_review: 'inReview' }
    const notesOrTests = path => { const parts = path.split(/[\\/]/), name = parts.at(-1); return /\.(md|txt|rst)$/i.test(name) || /\.(test|spec)\./.test(name) || parts.some(part => ['test', 'tests', '__tests__', 'docs', 'doc'].includes(part)) }
    for (const task of this.tasks.values()) {
      const updated = Date.parse(task.updatedAt)
      if (!counted[task.status] || !(updated >= since && updated <= until)) continue
      workRatio24h.total++; workRatio24h[counted[task.status]]++
      // only a list of paths already saved on the task: no diff is read and the thread is not looked through
      const paths = Array.isArray(task.changedFiles) ? task.changedFiles : task.files
      if (!Array.isArray(paths) || !paths.length || !paths.every(path => typeof path === 'string')) continue
      workRatio24h[paths.every(notesOrTests) ? 'docOrTestOnly' : 'productCode']++
    }
    return { stalled, workRatio24h }
  }
  /**
   * How many agents each tool has and what they are doing: { byTool: { [cli]: { total, active, idle, paused, pendingSwitch } }, pendingSwitches }.
   * An agent is paused, at work or idle, in that order. One look at the running workers and one at the team, from memory only.
   */
  teamBalance() {
    const atWork = new Set()
    for (const worker of this.crew.running()) { const name = worker.member ?? worker.actsFor; if (name) atWork.add(String(name).toLowerCase()) }
    const byTool = {}
    let pendingSwitches = 0
    for (const member of this.crew.team) {
      const tool = byTool[member.cli || '(none)'] ??= { total: 0, active: 0, idle: 0, paused: 0, pendingSwitch: 0 }
      tool.total++
      tool[member.paused ? 'paused' : atWork.has(String(member.name).toLowerCase()) ? 'active' : 'idle']++
      if (member.pendingSwitch) { tool.pendingSwitch++; pendingSwitches++ }
    }
    return { byTool, pendingSwitches }
  }

  saveProject({ id, name, description, goal, cwd, archived, isolate, leaveOut }) {
    let project = id ? this.projects.get(id) : undefined
    if (id && !project) throw new Error(`No project ${id}`)
    if (!project) {
      if (!String(name ?? '').trim()) throw new Error('A project needs a name')
      project = { id: `P-${++this.ids.P}`, name: '', description: '', createdAt: now() }
      this.projects.set(project.id, project)
    }
    if (name !== undefined && String(name).trim()) project.name = clip(String(name).trim(), 200)
    if (description !== undefined) project.description = clip(description, 8000)
    if (goal !== undefined) { if (goal && !this.goals.has(goal)) throw new Error(`No goal ${goal}`); project.goal = goal || undefined }
    if (cwd !== undefined) project.cwd = String(cwd).trim() || undefined
    if (leaveOut !== undefined) { const names = Array.isArray(leaveOut) ? leaveOut : String(leaveOut).split(/[\s,]+/); leaveOutPatterns(names); project.leaveOut = names.map(n => String(n).trim().replace(/^\/+|\/+$/g, '')).filter(Boolean); if (!project.leaveOut.length) delete project.leaveOut }
    if (archived !== undefined) project.archived = archived === true || undefined
    // each task works in its own copy of the folder (a git worktree), so agents working at once do not clash
    if (isolate !== undefined) project.isolate = isolate === true || undefined
    this.save()
    return project
  }
  // ---- a task's own copy of its project
  /**
   * Give a task its own copy of the project folder, if its project asks for that (or the task it is part of has one)
   * and the folder is a git repository. Returns the copy, or undefined when the task works in the shared folder.
   */
  /**
   * A first copy of a big project takes a minute or more to make. Rather than have every collective and the page wait
   * for it, it is made in the background: this starts that (once) and answers true while it is being made. The task
   * is woken when the copy is ready, and then starts as usual. Anything unusual is left to copyFor, which says why.
   */
  copyLater(task) {
    this.making ??= new Map()
    if (this.making.has(task.id)) return true
    if (task.copy) return false
    const parent = task.parent && this.tasks.get(task.parent)
    if (!(parent?.copy || (task.project && this.projects.get(task.project)?.isolate))) return false
    if (parent?.copy && !existsSync(parent.copy.dir)) return false
    let project, repo
    try { project = repoOf(task.cwd); repo = parent?.copy?.dir ?? project } catch { return false }
    const dir = join(this.crew.stateDir, 'copies', task.id)
    if (!repo || existsSync(dir) || !isBig(project ?? repo)) return false
    let inside
    try { inside = parent?.copy ? parent.copy.inside : relative(repo, realpathSync(task.cwd)) } catch { return false }
    if (parent?.copy) { try { saveCopy(parent.copy.dir, `${parent.id}: work in progress, saved before handing out ${task.id}`) } catch { return false } }
    // One copy at a time, across the whole board: several large copies written together starve the disk for
    // everything else (seven at once took over half an hour and froze the page).
    // while it is being made it can be stopped (see stop and setStatus), and the copy it reads from is not cleaned (see cleanBuildOutput)
    const stop = new AbortController()
    const minutes = this.settings.copyTimeoutMinutes, timeoutMs = (Number.isFinite(minutes) && minutes > 0 ? minutes : 30) * 60000
    const job = this.copyQueue = (this.copyQueue ?? Promise.resolve()).catch(() => {}).then(() => makeCopyLater({ repo, dir, branch: `collective/${basename(this.crew.stateDir)}/${task.id}`, reference: project, leaveOut: this.leaveOutFor(task), timeoutMs, signal: stop.signal }))
    this.making.set(task.id, job)
    ;(this.copying ??= new Map()).set(task.id, { stop, reads: parent?.copy?.dir })
    let made
    job.then(copy => { made = copy }, error => { if (!error.aborted) this.crew.log(`${task.id}: its copy could not be made in the background: ${error.message ?? error}`); return error })
      .then(failed => {
        this.making.delete(task.id); this.copying.delete(task.id)
        // a copy that is in place is written on its task whatever became of the task meanwhile, so the tidying sees it
        if (made && !task.copy) {
          task.copy = { ...made, into: repo, inside: inside || undefined, work: inside ? join(made.dir, inside) : made.dir }
          if (!this.closed) this.note(task, 'board', 'event', `works in its own copy of the project (branch ${made.branch})`)
        }
        // stopped while its copy was being made: the copy is kept, and the task waits for a person's word
        if (CLOSED.has(task.status) || task.status === 'blocked' || task.stoppedByOwner) { if (task.waiting === COPY_MAKING) delete task.waiting; this.save(); return }
        if (this.closed) return // it is taken up again at the next start
        try {
          // stopped by a cancel that was taken back before the copy was given up: nothing failed, so the copy is made afresh
          if (failed?.aborted) { if (task.waiting === COPY_MAKING) { delete task.waiting; this.wake(task) } }
          // a failed copy is not tried again the usual way, which would hold everything up: a person's word tries again in the background
          else if (failed) this.copyNotMade(task, failed); else this.wake(task)
        } catch (error) { this.crew.log(`${task.id}: ${error.message ?? error}`) }
      })
    return true
  }
  /** A task's own copy could not be made, so the task cannot start: say so on it, and leave it for a person's word. */
  copyNotMade(task, error) {
    const start = this.groupStartOf(task)
    if (start) {
      this.crew.log(`${task.id}: its copy could not be made: ${error.message ?? error}`)
      task.waiting = COPY_FAILED; this.note(task, 'board', 'event', task.waiting)
      if (!start.group.closed) this.checkGroup(start)
      return
    }
    // A task that cannot start must not wait in silence: it is marked stuck with the reason, and its boss (or the
    // owner, at the top) is told, so somebody decides what happens next.
    // The boss is not woken for this: an agent cannot mend a folder that will not copy, and waking it invites it to
    // hand the part out again, which fails again, without end. It goes to the owner once, as a stuck task.
    const why = String(error.message ?? error)
    task.copyFailed = why // so setupCause recognises this as a set-up fault, whatever words the copy error used
    delete task.waiting // it does not try again by itself: a person's word on the task starts it
    if (task.status === 'blocked') this.note(task, 'board', 'event', why)
    else { this.noWake = true; try { this.setStatus(task, 'blocked', 'board', `It could not start. ${why}`) } finally { this.noWake = false } }
    this.save()
  }
  /** The folders a task's copy starts without: its project's choice, found through the task or the tasks above it. */
  leaveOutFor(task) {
    for (let at = task, n = 0; at && n < 50; at = at.parent && this.tasks.get(at.parent), n++) {
      const project = at.project && this.projects.get(at.project)
      if (project) return project.leaveOut
    }
    return undefined
  }
  copyFor(task) {
    const parent = task.parent && this.tasks.get(task.parent)
    if (task.copy && existsSync(task.copy.dir)) return task.copy
    if (task.copy) {
      // The copy was taken away after its work was merged and the task closed; the task is being worked on again.
      // Its work is on its branch in the folder it was merged into, so the copy is made again from there.
      // If the folder it was merged into was itself a copy that has been taken away, that one is made again first.
      if (parent?.copy && task.copy.into === parent.copy.dir && !existsSync(parent.copy.dir)) this.copyFor(parent)
      let made, how = 'its copy of the project was made again from its merged work'
      try { made = makeCopy({ repo: task.copy.into, dir: task.copy.dir, branch: task.copy.branch, from: task.copy.branch, base: task.copy.base, leaveOut: this.leaveOutFor(task) }) } catch (error) {
        // Its branch is not there any more (the folder it was merged into was made afresh since). Its merged work is in
        // that folder all the same, so the copy starts again from where that folder stands now, and the task can go on.
        if (!repoOf(task.copy.into) || !/is no longer in the project/.test(String(error.message))) throw error
        // First look for the branch where it may have been carried when copies above were tidied: every folder up
        // the chain, and the project itself. Work that was never merged lives only there.
        const places = []
        for (let up = parent; up; up = up.parent && this.tasks.get(up.parent)) { if (up.copy?.dir) places.push(up.copy.dir); if (up.copy?.into) places.push(up.copy.into) }
        const has = dir => { try { return Boolean(dir && existsSync(dir) && repoOf(dir) && execFileSync('git', ['-C', dir, 'rev-parse', '--verify', '-q', `refs/heads/${task.copy.branch}`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()) } catch { return false } }
        const found = [...new Set(places)].find(dir => dir !== task.copy.into && has(dir))
        if (found) { made = makeCopy({ repo: found, dir: task.copy.dir, branch: task.copy.branch, from: task.copy.branch, base: task.copy.base, leaveOut: this.leaveOutFor(task) }); how = 'its copy of the project was made again from its saved work' }
        else {
          // Nowhere to be found. If all of its work was merged, that work is in the folder it was merged into, and the
          // copy can start again from there. If some of it never was, starting afresh would lose it: refuse, and say so.
          if (!task.copy.merged) throw new Error(`The saved work of ${task.id} (${task.copy.branch}) could not be found, and it was never merged, so its copy was not made again: starting afresh would leave that work out. Nothing was changed.`)
          made = makeCopy({ repo: task.copy.into, dir: task.copy.dir, branch: task.copy.branch, leaveOut: this.leaveOutFor(task) })
          how = 'its earlier branch could not be found, so its copy of the project was made again from where its merged work stands now'
        }
      }
      task.copy = { ...task.copy, ...made }
      this.note(task, 'board', 'event', how)
      return task.copy
    }
    const wanted = parent?.copy || (task.project && this.projects.get(task.project)?.isolate)
    if (!wanted) return undefined
    // a part starts from where its boss's copy stands, and comes back into that copy
    const repo = parent?.copy?.dir ?? repoOf(task.cwd)
    if (!repo) return undefined
    // what the boss has not saved yet is saved first, so its part starts from everything the boss has
    if (parent?.copy) { try { saveCopy(parent.copy.dir, `${parent.id}: work in progress, saved before handing out ${task.id}`) } catch (error) { throw new Error(`Could not save ${parent.id}'s copy before making a copy for ${task.id}: ${error.message ?? error}`) } }
    // the collective's own name is in the branch, so two collectives working on one project never share a branch
    const made = makeCopy({ repo, dir: join(this.crew.stateDir, 'copies', task.id), branch: `collective/${basename(this.crew.stateDir)}/${task.id}`, leaveOut: this.leaveOutFor(task) })
    // a project that is a folder inside a bigger repository: the agent works in the same folder inside its copy
    const inside = parent?.copy ? parent.copy.inside : relative(repo, realpathSync(task.cwd))
    task.copy = { ...made, into: repo, inside: inside || undefined, work: inside ? join(made.dir, inside) : made.dir }
    this.note(task, 'board', 'event', `works in its own copy of the project (branch ${made.branch})`)
    return task.copy
  }
  /** Bring a task's work back into the folder it came from: its boss's copy, or the project itself. */
  /** An agent's own task takes another task's saved work as a branch in its copy (collective bring T-n). The board does the
   * fetch, so the agent needs no access outside its copy and no person has to approve it. Competing attempts stay private. */
  bring(id, { into, by, merge = false }) {
    const source = this.get(id), own = this.get(into)
    if (by && own.assignee && !same(own.assignee, by)) throw Object.assign(new Error(`${own.id} is ${own.assignee}'s task, not yours`), { forbidden: true })
    if (source.id === own.id) throw new Error('That is your own task: its work is already in your copy.')
    if (this.groupStartOf(source) && this.groupStartOf(source) !== this.groupStartOf(own)) throw Object.assign(new Error(`${source.id} is one of several competing attempts, kept private from other work.`), { forbidden: true })
    if (!own.copy?.dir || !existsSync(own.copy.dir)) throw new Error(`${own.id} works in the shared folder, not a copy of its own, so there is nowhere to bring the work.`)
    const from = source.copy?.dir
    if (!from || !existsSync(from)) throw new Error(`${source.id} has no copy left${source.copy?.merged ? ': its work was merged already; look for it in the project' : ''}.`)
    const branch = `collective/${basename(this.crew.stateDir)}/${source.id}`
    const got = bringWork({ from, into: own.copy.dir, branch, merge, message: `${own.id}: bring in ${source.id}` })
    const what = !merge ? `as the branch ${branch}` : got.merged ? `and merged it (${branch})` : `and started merging it; settle the clash in ${got.clash.join(', ')}, and your next save completes the merge`
    this.note(own, by ?? 'board', 'event', `brought ${source.id}'s saved work (${got.head.slice(0, 10)}) into this copy ${what}`)
    this.save()
    return { branch, ...got }
  }
  merge(id, by, { agent = false, keep = false } = {}) {
    const task = this.get(id)
    if (task.group) throw new Error(`${task.id} holds no work of its own: its attempts do. Open ${task.id} to compare them and keep one.`)
    const settledGroup = this.settledStart(task)
    if (settledGroup) throw new Error(`${task.id} ${task.attemptOf ? 'is one of the attempts' : 'is part of one of the attempts'} at ${settledGroup.id}. You have already kept one or dropped them all, so nothing more is merged from it. Create a new task to do more work.`)
    if (task.attemptOf && !keep) throw new Error(`${task.id} is one of several attempts at ${task.attemptOf}, so it is not merged on its own. Open ${task.attemptOf} and press Keep this one there: that brings this attempt in and settles the others.`)
    const boss = task.parent && this.tasks.get(task.parent)
    // Merging is the review step. An agent may merge only the work of a task it handed out, once that work was handed in.
    if (agent) {
      if (!boss || !same(boss.assignee, by)) throw new Error(`Only ${boss?.assignee ?? 'the owner'} can merge ${task.id}: the one who handed the work out checks it and brings it in. Set your task to in_review and it is told.`)
      if (task.status !== 'in_review' && task.status !== 'done') throw new Error(`${task.id} is ${task.status.replace('_', ' ')}. It can be merged once it has been handed in (in review or done).`)
    }
    if (!task.copy) throw new Error(`${task.id} works in the shared folder, so there is nothing to merge`)
    if (task.activeRun && this.crew.get(task.activeRun)?.status === 'running') throw new Error(`${task.assignee} is still working on ${task.id}. Merge it when the run has ended.`)
    const parent = task.parent && this.tasks.get(task.parent)
    if (parent?.activeRun && by !== parent.assignee && this.crew.get(parent.activeRun)?.status === 'running') throw new Error(`${parent.assignee} is working in the copy this would change. Try again when that run has ended.`)
    // Where the work really goes decides what is allowed. Into the boss's own copy: the boss may do it, and what
    // is unsaved there is saved first. Into the project itself: that is the owner's step, never an agent's, and
    // nothing of the owner's is committed for them.
    const intoBossCopy = Boolean(parent?.copy) && task.copy.into === parent.copy.dir
    if (agent && !intoBossCopy) throw new Error(`${task.id}'s work goes into the project itself, not into a copy of yours. Only the owner merges into the project: set your own task to in_review and say so.`)
    const done = mergeCopy({ copy: task.copy, into: task.copy.into, message: `${task.id}: ${task.title}`, saveInto: intoBossCopy })
    task.copy.merged = done.into; task.copy.mergedHead = done.head // what was merged, so later work in the copy is not mistaken for merged
    this.note(task, by, 'event', `merged the work of ${task.id} into ${intoBossCopy ? `${parent.id}'s copy` : 'the project'}`)
    if (parent && CLOSED.has(parent.status) && parent.copy) {
      // the parent was already closed: its copy now holds work that has not gone further up, and someone must know
      delete parent.copy.merged
      this.note(parent, 'board', 'event', `${task.id} was merged into this task's copy after the task was closed. Merge ${parent.id} again to bring that work ${parent.parent ? `into ${parent.parent}'s copy` : 'into the project'}.`)
      if (!parent.parent) { try { this.needsOwner?.('review', `${parent.id} has new work to merge: ${task.id} came in after it was closed`, parent.id) } catch (error) { this.crew.log(`notify: ${error}`) } }
    }
    if (CLOSED.has(task.status)) this.dropIfMerged(task)
    this.save()
    return task
  }
  /** Take a task's copy away, but only when everything in it has been merged and nobody is working in it. */
  dropIfMerged(task) {
    const copy = task.copy
    if (!copy || !existsSync(copy.dir)) return false
    if (task.activeRun && this.crew.get(task.activeRun)?.status === 'running') return false
    // Its parts start from it and merge into it. It stays while any part below it, finished or not, still has to
    // start, or holds work that has not come back.
    // (A part that is merged but still open keeps it too: it may yet be sent back, and its next merge must land here,
    // never one folder further up.)
    const holds = part => (!part.copy ? !CLOSED.has(part.status) : existsSync(part.copy.dir) && (!CLOSED.has(part.status) || !this.allMerged(part))) || this.children(part.id).some(holds)
    if (this.children(task.id).some(holds)) return false
    if (copy.merged === true && !copy.mergedHead) { try { copy.mergedHead = headOf(copy.dir) } catch { /* decided below */ } } // a copy merged by an older version
    try {
      saveCopy(copy.dir, `${task.id}: work saved when the task closed`)
      if (!copy.mergedHead || headOf(copy.dir) !== copy.mergedHead) {
        // Not merged by the board, or newer commits since; but all of it may have gone in another way (an agent's
        // `collective bring`, a later merge). Then it is merged all the same. Otherwise it is newer work: keep it.
        if (!workIsIn(copy)) { delete copy.merged; return false }
        parkCopy({ copy, message: `${task.id}: work saved when the task closed` }) // its branch name stays where it went
        copy.merged = true; copy.mergedHead = headOf(copy.dir)
      }
    } catch (error) { this.crew.log(`${task.id}: left its copy alone: ${error.message ?? error}`); return false }
    // whatever its parts left on their branches goes up with it
    try { carryBranches(copy, this.below(task).map(part => part.copy?.branch).filter(Boolean)) } catch (error) { this.crew.log(`${task.id}: left its copy alone: ${error.message ?? error}`); return false }
    try { dropCopy(copy) } catch (error) { this.crew.log(`${task.id}: ${error.message ?? error}`); return false }
    return true
  }
  /** Has everything in a task's copy been merged? */
  allMerged(task) {
    try { return Boolean(task.copy.mergedHead) && headOf(task.copy.dir) === task.copy.mergedHead } catch { return false }
  }
  /** Tidy up, now and then: copies of finished tasks whose work is all merged, and of tasks cancelled over a week ago. */
  collect() {
    if (Date.now() - (this.collectedAt ?? 0) < 600000) return
    this.collectedAt = Date.now()
    this.tidyGroups()
    // When the disk the copies are on is under 20% free, closed copies are not kept for a week: a cancelled task's copy
    // is parked on its branch after half an hour and a done unmerged copy after a day, and the copy (often many GB of
    // build output) is removed. The work is always parked on its branch first.
    let tight = false
    for (const task of this.tasks.values()) {
      if (!task.copy || !CLOSED.has(task.status) || !existsSync(task.copy.dir)) continue
      const space = (this.spaceOf ?? spaceOf)(task.copy.dir); tight = Boolean(space) && space.free / space.total < 0.20
      break
    }
    const depthOf = task => { let d = 0; for (let at = task; at?.parent && d < 50; at = this.tasks.get(at.parent)) d++; return d }
    const candidates = [...this.tasks.values()].filter(task => task.copy && CLOSED.has(task.status) && existsSync(task.copy.dir))
      .sort((left, right) => depthOf(right) - depthOf(left))
    for (const task of candidates) {
      // an unkept attempt and its parts are tidied by tidyGroups above, which says once what it could not remove
      const group = this.groupStartOf(task)
      if (group?.group.closed && this.topOf(task).id !== group.group.kept) continue
      if (this.dropIfMerged(task)) continue
      // A done task whose work was never merged is given longer (its boss may merge it yet), but not for ever.
      const cancelled = task.status === 'cancelled'
      const wait = cancelled ? (tight ? 30 * 60000 : 7 * 86400000) : (tight ? 86400000 : 7 * 86400000)
      if (Date.now() - Date.parse(task.updatedAt) > wait && !(task.activeRun && this.crew.get(task.activeRun)?.status === 'running')) {
        if (!cancelled && this.children(task.id).some(part => part.copy && existsSync(part.copy.dir))) continue // its parts still merge into it
        // If its parent copy is already gone, re-point into up the chain so parking never fails for ever.
        if (task.copy.into && !existsSync(task.copy.into)) {
          let fallback
          for (let up = task.parent && this.tasks.get(task.parent), hops = 0; up && hops < 50; up = up.parent && this.tasks.get(up.parent), hops++) {
            if (up.copy?.dir && existsSync(up.copy.dir)) { fallback = up.copy.dir; break }
            if (up.copy?.into && existsSync(up.copy.into)) { fallback = up.copy.into; break }
          }
          if (!fallback) try { fallback = repoOf(task.cwd) } catch { /* leave as is */ }
          if (fallback) task.copy.into = fallback
        }
        // its work is not thrown away: it is kept on its branch in the folder it came from, unmerged, along with any parked child branches
        try {
          parkCopy({ copy: task.copy, message: `${task.id}: work saved when its ${task.status} copy was removed` })
          carryBranches(task.copy, this.below(task).map(part => part.copy?.branch).filter(Boolean))
        } catch (error) { this.crew.log(`${task.id}: kept its copy: ${error.message ?? error}`); continue }
        try { dropCopy(task.copy) } catch (error) { this.crew.log(`${task.id}: ${error.message ?? error}`); continue }
        const why = cancelled ? (tight ? 'the disk is nearly full and the task was cancelled over half an hour ago' : 'the task was cancelled more than a week ago')
          : (tight ? 'the disk is nearly full and the task was done over a day ago without its work being merged' : 'the task was done more than a week ago without its work being merged')
        const where = task.parent ? `${task.parent}'s copy` : 'the project'
        this.note(task, 'board', 'event', `its copy of the project was removed: ${why}. Its work is kept, unmerged, on the branch ${task.copy.branch} in ${where}.`)
      }
    }
    // Ignored build output in idle handed-in or closed copies: target and target-mw trees are regenerable and can be
    // many GB, so they are removed once a task is in_review/done/cancelled and not running (never mid-build).
    for (const task of this.tasks.values()) this.cleanBuildOutput(task)
    this.collectOrphans()
  }
  /**
   * The same tidy for the clock, which must not hold up anything else: git is asked the async way, one copy at a time,
   * and after each copy everything else gets its turn. Only one is ever under way; a second one asked for meanwhile
   * does nothing. Other work goes on between its steps, so a copy is looked at again before it is removed.
   */
  async collectAsync() {
    if (this.collecting || Date.now() - (this.collectedAt ?? 0) < 600000) return
    this.collecting = true
    try {
      this.collectedAt = Date.now()
      await this.tidyGroupsAsync()
      let tight = false
      for (const task of this.tasks.values()) {
        if (!task.copy || !CLOSED.has(task.status) || !existsSync(task.copy.dir)) continue
        const space = (this.spaceOf ?? spaceOf)(task.copy.dir); tight = Boolean(space) && space.free / space.total < 0.20
        break
      }
      const depthOf = task => { let d = 0; for (let at = task; at?.parent && d < 50; at = this.tasks.get(at.parent)) d++; return d }
      const candidates = [...this.tasks.values()].filter(task => task.copy && CLOSED.has(task.status) && existsSync(task.copy.dir))
        .sort((left, right) => depthOf(right) - depthOf(left))
      for (const task of candidates) {
        if (this.closed) return
        if (!task.copy || !CLOSED.has(task.status) || !existsSync(task.copy.dir)) continue // taken up again, or tidied, meanwhile
        try { await this.collectCopyAsync(task, tight) } catch (error) { this.crew.log(`${task.id}: kept its copy: ${gitWhy(error)}`) }
        await turn()
      }
      for (const task of this.tasks.values()) this.cleanBuildOutput(task)
      await this.collectOrphansAsync()
    } finally { this.collecting = false }
  }
  /** One closed copy's turn in the async tidy: the same rules as in collect(). A copy git has locked is not touched at all. */
  async collectCopyAsync(task, tight) {
    const group = this.groupStartOf(task)
    if (group?.group.closed && this.topOf(task).id !== group.group.kept) return
    if (isLocked(task.copy.dir)) { this.crew.log(`${task.id}: kept its copy: ${lockWords(lockFile(task.copy.dir))}`); return }
    if (await this.dropIfMergedAsync(task)) return
    const copy = task.copy, status = task.status, cancelled = status === 'cancelled'
    const wait = cancelled ? (tight ? 30 * 60000 : 7 * 86400000) : (tight ? 86400000 : 7 * 86400000)
    const due = () => !this.closed && task.copy === copy && task.status === status && existsSync(copy.dir) && !isLocked(copy.dir) && Date.now() - Date.parse(task.updatedAt) > wait && !this.runningNow(task)
      && (cancelled || !this.children(task.id).some(part => part.copy && existsSync(part.copy.dir))) // its parts still merge into it
    if (!due()) return
    if (copy.into && !existsSync(copy.into)) {
      let fallback
      for (let up = task.parent && this.tasks.get(task.parent), hops = 0; up && hops < 50; up = up.parent && this.tasks.get(up.parent), hops++) {
        if (up.copy?.dir && existsSync(up.copy.dir)) { fallback = up.copy.dir; break }
        if (up.copy?.into && existsSync(up.copy.into)) { fallback = up.copy.into; break }
      }
      fallback ??= await repoOfAsync(task.cwd)
      if (fallback) copy.into = fallback
    }
    try {
      await parkCopyAsync({ copy, message: `${task.id}: work saved when its ${status} copy was removed` })
      await carryBranchesAsync(copy, this.below(task).map(part => part.copy?.branch).filter(Boolean))
      // the last look, with nothing waited for between it and the removal: what the copy stands on is what its branch holds
      if (!await storedHeadAsync(copy) || !due()) return
    } catch (error) { this.crew.log(`${task.id}: kept its copy: ${gitWhy(error)}`); return }
    try { dropCopy(copy) } catch (error) { this.crew.log(`${task.id}: ${error.message ?? error}`); return }
    const why = cancelled ? (tight ? 'the disk is nearly full and the task was cancelled over half an hour ago' : 'the task was cancelled more than a week ago')
      : (tight ? 'the disk is nearly full and the task was done over a day ago without its work being merged' : 'the task was done more than a week ago without its work being merged')
    const where = task.parent ? `${task.parent}'s copy` : 'the project'
    this.note(task, 'board', 'event', `its copy of the project was removed: ${why}. Its work is kept, unmerged, on the branch ${copy.branch} in ${where}.`)
  }
  /** dropIfMerged for the async tidy, of a closed task. */
  async dropIfMergedAsync(task) {
    const copy = task.copy
    if (!copy || !existsSync(copy.dir) || isLocked(copy.dir) || this.runningNow(task)) return false
    const merged = async part => { try { return Boolean(part.copy.mergedHead) && await headOfAsync(part.copy.dir) === part.copy.mergedHead } catch { return false } }
    const holds = async part => {
      if (!part.copy ? !CLOSED.has(part.status) : existsSync(part.copy.dir) && (!CLOSED.has(part.status) || !await merged(part))) return true
      for (const under of this.children(part.id)) if (await holds(under)) return true
      return false
    }
    const held = async () => { for (const part of this.children(task.id)) if (await holds(part)) return true; return false }
    // without git, for the last look before the copy goes: a part that is open again, or the task itself taken up again
    const open = part => (part.copy ? existsSync(part.copy.dir) : true) && !CLOSED.has(part.status) || this.children(part.id).some(open)
    const asItWas = () => !this.closed && task.copy === copy && CLOSED.has(task.status) && existsSync(copy.dir) && !isLocked(copy.dir) && !this.runningNow(task) && !this.children(task.id).some(open)
    if (await held()) return false
    if (copy.merged === true && !copy.mergedHead) { try { copy.mergedHead = await headOfAsync(copy.dir) } catch { /* decided below */ } } // a copy merged by an older version
    try {
      await saveCopyAsync(copy.dir, `${task.id}: work saved when the task closed`)
      if (!copy.mergedHead || await headOfAsync(copy.dir) !== copy.mergedHead) {
        if (!await workIsInAsync(copy)) { if (task.copy === copy) delete copy.merged; return false }
        await parkCopyAsync({ copy, message: `${task.id}: work saved when the task closed` }) // its branch name stays where it went
        const head = await storedHeadAsync(copy) // only what its branch really holds counts as in
        if (!head) return false
        copy.merged = true; copy.mergedHead = head
      }
      // whatever its parts left on their branches goes up with it
      await carryBranchesAsync(copy, this.below(task).map(part => part.copy?.branch).filter(Boolean))
      // the last look, with nothing waited for between it and the removal
      if (await held() || await storedHeadAsync(copy) !== copy.mergedHead || !asItWas()) return false
    } catch (error) { this.crew.log(`${task.id}: left its copy alone: ${gitWhy(error)}`); return false }
    try { dropCopy(copy) } catch (error) { this.crew.log(`${task.id}: ${error.message ?? error}`); return false }
    return true
  }
  /** collectOrphans for the async tidy. */
  async collectOrphansAsync() {
    const root = join(this.crew.stateDir, 'copies')
    let names = []
    try { names = readdirSync(root).filter(name => /^T-\d+$/.test(name)) } catch { return }
    if (!names.length) return
    const space = (this.spaceOf ?? spaceOf)(root)
    if (!(space && space.free / space.total < 0.20)) return
    for (const id of names) {
      if (this.closed) return
      const task = this.tasks.get(id)
      const left = () => task && !task.copy && CLOSED.has(task.status) && Date.now() - Date.parse(task.updatedAt) >= 30 * 60000 && !this.runningNow(task)
      if (!left()) continue
      const copy = { dir: join(root, id), branch: `collective/${basename(this.crew.stateDir)}/${id}` }
      let gone = false
      try {
        if (isLocked(copy.dir)) throw new Error(lockWords(lockFile(copy.dir)))
        copy.into = await repoOfAsync(task.cwd); copy.base = await headOfAsync(copy.into)
        await parkCopyAsync({ copy, message: `${id}: work saved when its unrecorded copy was removed` })
        gone = Boolean(await storedHeadAsync(copy)) && !this.closed && !isLocked(copy.dir) && Boolean(left()) // the last look: other work went on meanwhile
      } catch (error) { this.crew.log(`${id}: kept its unrecorded copy: ${gitWhy(error)}`) }
      if (gone) {
        try {
          dropCopy(copy)
          this.note(task, 'board', 'event', `a copy of the project left from before a restart was removed because the disk is nearly full; anything in it is kept on the branch ${copy.branch}`)
        } catch (error) { this.crew.log(`${id}: ${error.message ?? error}`) }
      }
      await turn()
    }
  }
  /**
   * Remove ignored target and target-mw build output from an idle in_review/done/cancelled copy; never while active or
   * mid-build. Copies wait their turn and are cleaned one at a time in the background; `buildCleaning` settles when all
   * are done. Whether the copy is still idle is asked again at its turn and all through the removal.
   */
  cleanBuildOutput(task) {
    const idle = () => !this.closed && task.copy && CLEAN_BUILD_STATUSES.has(task.status) && existsSync(task.copy.dir) && !this.runningNow(task)
      && !this.crew.running().some(worker => worker.taskId === task.id)
      && ![...this.copying?.values() ?? []].some(copy => copy.reads === task.copy.dir) // a part's copy is being made from this one: nothing is taken from under it
    this.toClean ??= new Set()
    if (this.toClean.has(task.id) || !idle()) return
    this.toClean.add(task.id)
    this.buildCleaning = (this.buildCleaning ?? Promise.resolve())
      .then(() => new Promise(resolve => setImmediate(resolve)))
      .then(() => idle() && cleanBuildOutput(task.copy.dir, idle))
      .catch(error => this.crew.log(`${task.id}: left its build output alone: ${error.message ?? error}`))
      .finally(() => this.toClean.delete(task.id))
  }
  /** Hand every idle in_review/done/cancelled copy to the cleaning above, which is not waited for. Returns how many were handed over. */
  cleanIdleBuilds() {
    const busy = new Set(this.crew.running().map(worker => worker.taskId))
    let queued = 0
    for (const task of this.tasks.values()) {
      if (!task.copy || !CLEAN_BUILD_STATUSES.has(task.status) || !existsSync(task.copy.dir) || this.runningNow(task) || busy.has(task.id)) continue
      this.cleanBuildOutput(task); queued++
    }
    return queued
  }
  /** A copy made just before a restart was never written on its task, so the tidying above never sees it. When the disk
   * is under 20% free, such a folder of a task closed over half an hour ago is saved on its branch, like any other, and removed. */
  collectOrphans() {
    const root = join(this.crew.stateDir, 'copies')
    let names = []
    try { names = readdirSync(root).filter(name => /^T-\d+$/.test(name)) } catch { return }
    if (!names.length) return
    const space = (this.spaceOf ?? spaceOf)(root)
    if (!(space && space.free / space.total < 0.20)) return
    for (const id of names) {
      const task = this.tasks.get(id)
      if (!task || task.copy || !CLOSED.has(task.status) || Date.now() - Date.parse(task.updatedAt) < 30 * 60000) continue
      if (task.activeRun && this.crew.get(task.activeRun)?.status === 'running') continue
      const copy = { dir: join(root, id), branch: `collective/${basename(this.crew.stateDir)}/${id}` }
      // with no record of where it started, the project's own tip is the point it must share history with
      try { copy.into = repoOf(task.cwd); copy.base = headOf(copy.into); parkCopy({ copy, message: `${id}: work saved when its unrecorded copy was removed` }) }
      catch (error) { this.crew.log(`${id}: kept its unrecorded copy: ${error.message ?? error}`); continue }
      try { dropCopy(copy) } catch (error) { this.crew.log(`${id}: ${error.message ?? error}`); continue }
      this.note(task, 'board', 'event', `a copy of the project left from before a restart was removed because the disk is nearly full; anything in it is kept on the branch ${copy.branch}`)
    }
  }
  /** A new team is about to be saved: nobody may vanish while tasks or agents still depend on them. */
  checkTeam(team) {
    const stays = name => team.some(member => same(member.name, name) || same(member.was, name))
    for (const old of this.crew.team) {
      if (stays(old.name)) continue
      const open = this.list().filter(task => same(task.assignee, old.name) && !CLOSED.has(task.status))
      if (open.length) throw new Error(`${old.name} still has ${open.length} open task${open.length === 1 ? '' : 's'} (${open.slice(0, 5).map(task => task.id).join(', ')}). Give them to someone else or close them first.`)
      const under = team.filter(member => same(member.reportsTo, old.name)).map(member => member.name)
      if (under.length) throw new Error(`${under.join(', ')} report${under.length === 1 ? 's' : ''} to ${old.name}. Change who they report to first.`)
    }
  }
  /** The files a task changed. Exact for a task with its own copy; for a shared folder, everything not yet saved in it. */
  changes(id) {
    const task = this.get(id)
    if (task.copy) {
      let shown
      try { shown = copyChanges(task.copy) } catch (error) { if (existsSync(task.copy.dir)) throw error; shown = { files: [], diff: '', note: `This task's copy was removed and its branch (${task.copy.branch}) is no longer in ${task.parent ? `${task.parent}'s copy` : 'the project'}, so its changes cannot be shown.` } }
      return { own: true, branch: task.copy.branch, merged: Boolean(task.copy.merged), into: task.parent ? `${task.parent}'s copy` : 'the project', ...shown }
    }
    if (!repoOf(task.cwd)) return { own: false, files: [], diff: '', note: task.cwd ? 'This task\'s folder is not a git repository, so changes cannot be shown.' : 'This task has no folder.' }
    return { own: false, note: 'This folder is shared, so this shows everything in it that is not yet committed, whoever changed it.', ...folderChanges(task.cwd) }
  }

  /** A task's goal, then that goal's parents, nearest first. */
  goalChain(task) {
    const chain = []
    for (let at = task.goal ?? this.projects.get(task.project)?.goal; at && chain.length < 20; at = this.goals.get(at)?.parent) { const goal = this.goals.get(at); if (!goal) break; chain.push(goal) }
    return chain
  }
  /** Every goal with how many tasks are under it: its own and those of the goals below it. One pass over the tasks, then each goal's parents are walked. */
  goalViews() {
    const counts = new Map()
    for (const goal of this.goals.values()) counts.set(goal.id, { own: { tasks: 0, done: 0, open: 0 }, tasks: 0, done: 0, open: 0 })
    for (const task of this.tasks.values()) {
      const own = counts.get(task.goal ?? this.projects.get(task.project)?.goal)?.own
      if (!own) continue
      own.tasks++
      if (task.status === 'done') own.done++
      if (!CLOSED.has(task.status)) own.open++
    }
    for (const goal of this.goals.values()) {
      const { own } = counts.get(goal.id), seen = new Set() // seen: parents that lead back round are counted once, and the walk ends
      if (!own.tasks) continue
      for (let at = goal.id; counts.has(at) && !seen.has(at); at = this.goals.get(at).parent) {
        const total = counts.get(at)
        seen.add(at); total.tasks += own.tasks; total.done += own.done; total.open += own.open
      }
    }
    return [...this.goals.values()].map(goal => { const { tasks, done, open } = counts.get(goal.id); return { ...goal, tasks, done, open } })
  }

  // ---- routines: a task made again and again on a schedule
  saveRoutine(input) {
    let routine = input.id ? this.routines.get(input.id) : undefined
    if (input.id && !routine) throw new Error(`No routine ${input.id}`)
    if (!routine) {
      if (!String(input.title ?? '').trim()) throw new Error('A routine needs a title')
      routine = { id: `R-${++this.ids.R}`, title: '', description: '', enabled: false, every: { minutes: 60 }, createdAt: now() }
      this.routines.set(routine.id, routine)
    }
    if (input.title !== undefined && String(input.title).trim()) routine.title = clip(String(input.title).trim(), 300)
    if (input.description !== undefined) routine.description = clip(input.description, 30000)
    if (input.assignee !== undefined) { if (input.assignee && !this.agent(input.assignee)) throw new Error(`Nobody called ${input.assignee} is on the team`); routine.assignee = input.assignee ? this.agent(input.assignee).name : undefined }
    if (input.goal !== undefined) routine.goal = input.goal || undefined
    if (input.project !== undefined) routine.project = input.project || undefined
    if (input.enabled !== undefined) routine.enabled = input.enabled === true
    if (input.dailyAt !== undefined || input.minutes !== undefined) {
      if (input.dailyAt) {
        if (!/^([01]?\d|2[0-3]):[0-5]\d$/.test(input.dailyAt)) throw new Error('Write the time as HH:MM, for example 09:00')
        routine.every = { dailyAt: input.dailyAt.padStart(5, '0') }
      } else {
        const minutes = Math.round(Number(input.minutes))
        if (!(minutes >= 1)) throw new Error('Say how often: a number of minutes, or a time of day')
        routine.every = { minutes }
      }
      routine.nextAt = this.nextTime(routine, Date.now())
    }
    routine.nextAt ??= this.nextTime(routine, Date.now())
    this.save()
    return routine
  }
  removeRoutine(id) { if (!this.routines.delete(id)) throw new Error(`No routine ${id}`); this.save() }
  nextTime(routine, from) {
    if (routine.every.dailyAt) {
      const [hours, minutes] = routine.every.dailyAt.split(':').map(Number)
      const next = new Date(from); next.setHours(hours, minutes, 0, 0)
      if (next.getTime() <= from) next.setDate(next.getDate() + 1)
      return next.toISOString()
    }
    return new Date(from + routine.every.minutes * 60000).toISOString()
  }
  /** Make the routine's task now. It is skipped while the task from its last round is still open. */
  runRoutine(routine, by = `routine:${routine.id}`) {
    const last = routine.lastTask && this.tasks.get(routine.lastTask)
    routine.lastAt = now(); routine.nextAt = this.nextTime(routine, Date.now())
    // also when it waits to be checked: unchecked rounds must not pile up
    // a round handed in for checking that nobody checked by the time the next is due is closed, so rounds keep coming
    if (last && last.status === 'in_review') {
      this.note(last, 'board', 'event', 'Closed as done: the next round of this routine was due and nobody had checked this one.')
      this.setStatus(last, 'done', 'board')
    }
    // A round the board itself marked stuck (its run failed, say on a dropped connection, or was stopped) is not
    // waiting for anyone: it would hold up every later round for good. It is closed, with the reason, and the next
    // round goes ahead. A round its agent or a person marked stuck still holds the routine until it is answered.
    if (last && last.status === 'blocked' && !last.activeRun && last.thread?.findLast?.(entry => entry.kind === 'status')?.by === 'board') {
      this.note(last, 'board', 'event', 'Closed: this round got stuck on its own run, and the next round of the routine was due.')
      this.setStatus(last, 'cancelled', 'board')
    }
    if (last && !CLOSED.has(last.status)) { routine.skipped = `${last.id} from the last round is still ${last.status.replace('_', ' ')}`; this.save(); return undefined }
    delete routine.skipped
    const task = this.create({ title: routine.title, description: routine.description, assignee: routine.assignee, goal: routine.goal, project: routine.project, by })
    routine.lastTask = task.id
    this.save()
    return task
  }
  runDue() {
    if (this.closed) return
    const at = Date.now()
    for (const routine of this.routines.values()) {
      if (!routine.enabled || !routine.nextAt || Date.parse(routine.nextAt) > at) continue
      try { this.runRoutine(routine) } catch (error) { routine.skipped = String(error.message ?? error); routine.nextAt = this.nextTime(routine, at); this.save() }
    }
  }

  // ---- reading
  get(id) {
    const task = this.tasks.get(String(id).toUpperCase())
    if (!task) throw new Error(`No task ${id}`)
    return task
  }
  list() { return [...this.tasks.values()] }
  setupCause(task) {
    if (task.failed?.why === 'not-found') return 'not-found'
    if (['disk', 'sign-in', 'limit', 'session', 'model', 'connection'].includes(task.failed?.why)) return 'run-failed'
    const copyNote = task.status === 'blocked' && task.thread?.some(entry => entry.by === 'board' && /copy/i.test(String(entry.text)) && /could not|failed|error/i.test(String(entry.text)))
    if (task.waiting === COPY_FAILED || task.copyFailed || copyNote) return 'copy-failed'
    if (task.queued === true || String(task.waiting ?? '').startsWith('Waiting for a free place')) return 'no-free-place'
    if (String(task.waiting ?? '').includes('Runs on')) return 'runs-on'
    return undefined
  }
  /** Find earlier work: tasks, what was said on them, and goals that match the words. Best first. */
  search(query, limit) { return searchBoard({ tasks: this.list(), goals: [...this.goals.values()] }, query, limit) }
  children(id) { return this.tasks.partsOf(id) }
  /** A task and every task below it, at any depth. The one walk that Stop, Drop, Keep, readiness and cost all use. */
  treeOf(task) {
    const tree = [task], seen = new Set([task.id])
    for (let index = 0; index < tree.length && tree.length < 5000; index++) for (const part of this.children(tree[index].id)) if (!seen.has(part.id)) { seen.add(part.id); tree.push(part) }
    return tree
  }
  /** Every task below a task, at any depth. */
  below(task) { return this.treeOf(task).slice(1) }
  /** The task at the top of the tree a task is in. */
  topOf(task) { let top = task; for (let hops = 0; top.parent && this.tasks.has(top.parent) && hops < 50; hops++) top = this.tasks.get(top.parent); return top }
  /** The starting task of the group whose attempt this task is, or is a part of; undefined for ordinary work. */
  groupStartOf(task) { const top = this.topOf(task); const start = top.attemptOf && this.tasks.get(top.attemptOf); return start?.group ? start : undefined }
  /** Is anything in this task's tree working, or about to: a run going, a place in the queue, a wake waiting. */
  treeWorking(task) { return this.treeOf(task).some(part => this.runningNow(part) || part.queued || part.pendingWake) }
  agent(name) { return this.crew.member(name) }
  reportsOf(name) { return this.crew.team.filter(member => member.reportsTo?.toLowerCase() === String(name).toLowerCase()) }
  /** What an agent has cost this calendar month, from the runs that reported a cost. */
  spend(name, month = now().slice(0, 7)) { return this.totals.get(month, String(name)).usd }
  /** What the whole collective has cost this calendar month. */
  spendAll(month = now().slice(0, 7)) { return this.totals.get(month).usd }
  /** How many runs an agent has started this calendar month. Works for tools that report no cost. */
  runsThisMonth(name, month = now().slice(0, 7)) { return this.totals.get(month, String(name)).runs }
  /** Why an agent may not start (or go on) this month, or '' when it may. */
  overBudget(member, { money = false } = {}) {
    if (member.budgetUsd && this.spend(member.name) >= member.budgetUsd) return `${member.name} has spent its $${member.budgetUsd} budget for this month`
    if (!money && member.maxRunsMonth && this.runsThisMonth(member.name) >= member.maxRunsMonth) return `${member.name} has used its ${member.maxRunsMonth} runs for this month`
    return ''
  }
  /** Why nobody in the collective may start this month, or ''. */
  overCap() {
    const cap = Number(this.settings.budgetUsd)
    return cap > 0 && this.spendAll() >= cap ? `The collective has spent its $${cap} budget for this month` : ''
  }
  setSettings({ budgetUsd, maxRunning, maxRunMinutes, quietMinutes, loopLimit, ownScratch, gatherMinutes, freshAfterRuns, peakMaxRunning }) {
    // how long a boss's wake waits to gather hand-ins, and after how many runs a conversation starts fresh (see wakeGathered, conversationTooLong)
    for (const [key, value] of [['gatherMinutes', gatherMinutes], ['freshAfterRuns', freshAfterRuns]]) {
      if (value === undefined) continue
      if (value === '' || value === null) delete this.settings[key]
      else if (Number.isFinite(Number(value)) && Number(value) >= 0) this.settings[key] = Math.floor(Number(value))
      else throw new Error(`${key} must be a whole number, 0 or more`)
    }
    if (ownScratch !== undefined) { this.settings.ownScratch = ownScratch === true || ownScratch === 'true'; this.crew.ownScratch = this.settings.ownScratch }
    if (loopLimit !== undefined) {
      // 0 only warns; empty goes back to the usual number
      if (loopLimit === '' || loopLimit === null || !Number.isFinite(Number(loopLimit)) || !(Number(loopLimit) >= 0)) { delete this.settings.loopLimit; this.crew.loopLimit = this.defaultLoopLimit }
      else { this.settings.loopLimit = Math.floor(Number(loopLimit)); this.crew.loopLimit = this.settings.loopLimit }
    }
    if (quietMinutes !== undefined) {
      // 0 switches the check off; empty goes back to the usual hour
      if (quietMinutes === '' || quietMinutes === null || !(Number(quietMinutes) >= 0)) { delete this.settings.quietMinutes; this.crew.quietMinutes = this.defaultQuietMinutes }
      else { this.settings.quietMinutes = Math.floor(Number(quietMinutes)); this.crew.quietMinutes = this.settings.quietMinutes }
    }
    if (maxRunMinutes !== undefined) {
      const most = Math.floor(Number(maxRunMinutes))
      if (most >= 1) { this.settings.maxRunMinutes = most; this.crew.maxRunMinutes = most } else { delete this.settings.maxRunMinutes; this.crew.maxRunMinutes = this.defaultRunMinutes }
    }
    if (maxRunning !== undefined) {
      const most = Math.floor(Number(maxRunning))
      if (most >= 1) { this.settings.maxRunning = most; this.crew.maxRunning = this.settings.maxRunning } else { delete this.settings.maxRunning; this.crew.maxRunning = this.defaultRunning }
    }
    if (peakMaxRunning !== undefined) { const most = Math.floor(Number(peakMaxRunning)); if (peakMaxRunning !== '' && peakMaxRunning !== null && most >= 1) this.settings.peakMaxRunning = most; else delete this.settings.peakMaxRunning }
    this.peakLimit()
    this.refreshQueuedWaiting()
    if (budgetUsd !== undefined) { const value = Number(budgetUsd); if (value > 0) this.settings.budgetUsd = value; else delete this.settings.budgetUsd }
    this.save()
    try { this.drain() } catch (error) { this.crew.log(String(error)) } // more places: start whatever was waiting for one
    // a raised or removed cap lets waiting tasks go on
    if (!this.overCap()) for (const task of this.list()) if (task.waiting?.startsWith('The collective has spent') && !task.stoppedByOwner && !this.waitsForOwner(task)) { delete task.waiting; try { this.wake(task) } catch (error) { this.crew.log(String(error)) } }
    return this.settings
  }
  /** The owner's ladder for this hive, with this collective's optional override and upper limit. */
  escalationView() {
    const saved = this.settings.escalation ?? {}
    const at = Date.now()
    if (!this.hiveEscalationCheckedAt || at - this.hiveEscalationCheckedAt >= 1000) {
      this.hiveEscalationCheckedAt = at
      let mtime = -1
      try { mtime = statSync(this.hiveFile).mtimeMs } catch { /* file absent */ }
      if (mtime !== this.hiveEscalationMtime) {
        this.hiveEscalationMtime = mtime
        this.hiveEscalation = mtime >= 0 ? readJson(this.hiveFile, { hive: this.hiveEscalation?.hive ?? [] }, this.crew.log) : { hive: [] }
      }
    }
    const copy = list => Array.isArray(list) ? list.map(step => ({ cli: step.cli, model: step.model ?? '' })) : []
    const hive = copy(this.hiveEscalation?.hive)
    const override = Array.isArray(saved.override) ? copy(saved.override) : null
    const cap = Number.isInteger(saved.cap) && saved.cap >= 0 ? saved.cap : null
    return { hive, override, cap, effective: override ?? hive }
  }
  setEscalation({ scope, ladder, cap } = {}) {
    if (scope !== 'hive' && scope !== 'collective') throw new Error('Choose the whole hive or this collective')
    if (ladder !== null && !Array.isArray(ladder)) throw new Error('The ladder is a list of choices, or null for no ladder')
    let clean = null
    if (Array.isArray(ladder)) {
      const runners = this.crew.runnerIds()
      clean = ladder.map(step => {
        if (!step || typeof step.cli !== 'string' || !runners.includes(step.cli.trim())) throw new Error(`${String(step?.cli ?? 'That tool').trim() || 'That tool'} is not available in this collective`)
        if (step.model !== undefined && typeof step.model !== 'string') throw new Error('Each model must be written as plain text')
        return { cli: step.cli.trim(), model: step.model ?? '' }
      })
    }
    const saved = this.settings.escalation ??= { override: null, cap: null }
    const before = this.escalationView()
    const effective = scope === 'hive' ? clean ?? [] : clean ?? before.hive
    let limit = null
    if (scope === 'collective' && cap !== undefined && cap !== null && cap !== '') {
      if (!Number.isInteger(Number(cap)) || Number(cap) < 0 || Number(cap) >= effective.length) throw new Error('The upper limit must be a step number on the ladder this collective will use')
      limit = Number(cap)
    }
    if (scope === 'hive') {
      writeJson(this.hiveFile, { hive: clean ?? [] }, 1)
      this.hiveEscalation = { hive: clean ?? [] }
      try { this.hiveEscalationMtime = statSync(this.hiveFile).mtimeMs } catch { this.hiveEscalationMtime = -1 }
      this.hiveEscalationCheckedAt = Date.now()
      if (!saved.override && Number.isInteger(saved.cap)) saved.cap = clean?.length ? Math.min(saved.cap, clean.length - 1) : null
    } else { saved.override = clean; saved.cap = limit }
    // A proposal names two particular choices. Once those choices change it must not be applied by mistake.
    for (const task of this.tasks.values()) {
      if (task.escalationProposal) {
        delete task.escalationProposal
        this.skipEscalation(task, 'ladder', 'The ladder changed, so the earlier proposal was not applied.')
      }
      if (task.escalation) {
        task.escalation.sendBacks = 0; task.escalation.outcomes = 0; task.escalation.awaitingRun = false
        delete task.escalation.lastOutcomeKind
      }
    }
    this.save()
    return this.escalationView()
  }
  effectiveLadder() { return this.escalationView().effective.map(step => ({ ...step })) }
  ladderFor() { return this.effectiveLadder() }
  stepRange(member) {
    const ladder = this.ladderFor(member)
    if (!ladder.length) return { start: 0, max: 0, top: 0 }
    const configuredCap = this.effectiveLadder().length ? this.escalationView().cap : null
    const top = Math.max(0, Math.min(ladder.length - 1, configuredCap ?? ladder.length - 1))
    const number = (value, fallback) => value !== undefined && value !== null && value !== '' && Number.isFinite(Number(value)) ? Math.floor(Number(value)) : fallback
    const max = Math.max(0, Math.min(top, number(member?.maxStep, top)))
    const start = Math.max(0, Math.min(max, number(member?.startStep, 0)))
    return { start, max, top }
  }
  mayNotStart(name) {
    const member = this.agent(name)
    if (!member) return this.overCap()
    if (member.paused && member.pausedWhy === 'budget' && !this.overBudget(member)) { delete member.paused; delete member.pausedWhy; this.crew.saveNow() }
    return member.paused ? `${member.name} is paused, so it cannot start helpers` : this.overCap() || this.overBudget(member)
  }
  /** Stop a run in the middle when its agent, or the collective, goes over budget. Called on the board's clock. */
  enforce() {
    for (const worker of this.crew.running()) {
      const member = this.agent(worker.member ?? worker.actsFor)
      // only money stops a run in the middle; the number of runs is checked when one starts (this one is already counted)
      const why = this.overCap() || (member && worker.costUsd ? this.overBudget(member, { money: true }) : '')
      if (!why) continue
      const task = worker.taskId && this.tasks.get(worker.taskId)
      if (member && !this.overCap() && !member.paused) { member.paused = true; member.pausedWhy = 'budget'; this.crew.saveNow() }
      if (task) { task.waiting = `${why}, so its run was stopped`; if (task.attemptOf) task.ownerHold = true; this.note(task, 'board', 'event', `${why}, so the run was stopped in the middle. Raise the budget on the Org page, then comment on the task to let it carry on.`) }
      try { this.crew.stop(worker.id) } catch (error) { this.crew.log(`could not stop ${worker.id}: ${error}`) }
    }
  }
  /** A team member was renamed: its tasks, its sessions on them and its routines follow it. */
  renamed(from, to) {
    for (const task of this.tasks.values()) {
      if (same(task.assignee, from)) task.assignee = to
      if (same(task.createdBy, from)) task.createdBy = to
      if (task.escalationProposal && same(task.escalationProposal.member, from)) task.escalationProposal.member = to
      for (const key of ['sessions', 'seen', 'level']) if (task[key] && from in task[key]) { task[key][to] = task[key][from]; delete task[key][from] }
    }
    for (const routine of this.routines.values()) if (same(routine.assignee, from)) routine.assignee = to
    this.save()
  }

  // ---- writing
  queenRetry(task) {
    if (this.closed || CLOSED.has(task.status)) throw new Error(`${task.id} is closed, so the Queen cannot retry it`)
    if (task.stoppedByOwner || this.waitsForOwner(task)) throw new Error(`${task.id} is waiting for the owner, so the Queen cannot retry it`)
    if (this.runningNow(task)) throw new Error(`${task.id} is still running, so the Queen cannot retry it`)
    if (!task.assignee) throw new Error(`${task.id} has nobody to retry it`)
    delete task.failed; delete task.copyFailed; delete task.waiting
    this.note(task, 'the Queen', 'event', 'tried the run once again after a set-up problem')
    if (task.status !== 'in_progress') this.setStatus(task, 'in_progress', 'the Queen', 'one retry after a set-up problem')
    this.wake(task)
    this.save()
    return task
  }
  queenNudge(task, text) {
    if (this.closed || CLOSED.has(task.status)) throw new Error(`${task.id} is closed, so the Queen cannot nudge its agent`)
    if (task.stoppedByOwner || this.waitsForOwner(task)) throw new Error(`${task.id} is waiting for the owner, so the Queen cannot nudge its agent`)
    if (!task.assignee) throw new Error(`${task.id} has nobody to nudge`)
    const entry = this.comment(task.id, { by: 'the Queen', text })
    return entry
  }
  queenAccept(task) {
    if (task.attemptOf || task.group) throw new Error(`${task.id} belongs to several attempts, so only the owner can settle it`)
    if (task.status !== 'in_review') throw new Error(`${task.id} is not ready to accept`)
    if (!this.ownersToCheck(task)) throw new Error(`${task.id} is waiting for its boss to check it, not the owner`)
    if (task.stoppedByOwner) throw new Error(`${task.id} was stopped by the owner`)
    if (task.copy && !task.copy.merged) throw new Error(`${task.id} still has work for the owner to merge into the project`)
    return this.update(task.id, { by: 'the Queen', status: 'done', note: 'accepted this routine report' })
  }
  note(task, by, kind, text, extra = {}) {
    const entry = { n: (task.thread.at(-1)?.n ?? 0) + 1, at: now(), by, kind, text: clip(text, 30000), ...extra }
    task.thread.push(entry); task.updatedAt = entry.at
    trimThread(task)
    this.save()
    return entry
  }
  /** An agent gives orders only to itself and its direct reports. The owner, a session and the board may order anyone. */
  checkOrder(by, member) {
    const giver = this.agent(by)
    if (!member) return
    // The owner, a DSH session, a routine and the board itself may give anyone a task. Anyone else must be on the team.
    if (!giver) { if (by === 'you' || by === 'board' || /^(session|routine):/.test(String(by))) return; throw new Error(`${by} is not on the team, so it cannot give ${member.name} orders.`) }
    if (member.name === giver.name || same(member.reportsTo, giver.name)) return
    const own = this.reportsOf(giver.name).map(entry => entry.name)
    throw new Error(`${member.name} is not under your command, so you cannot give it orders. ${own.length ? `Give the task to one of your own direct reports (${own.join(', ')}); they pass it down.` : 'Nobody reports to you: do the work yourself, or set the task to blocked so your commanding officer decides.'}`)
  }
  /** A person's own word: the owner at the page, or a DSH session. Only this lifts an attempt's wait for the owner. */
  /**
   * The owner sets a stuck or handed-in task aside: it leaves the owner's inbox, and nothing wakes it (no agent's
   * comment, no part finishing, no routine) until the owner brings it back or says something on it. It rests on the
   * owner's stop, which already holds a task that way; bringing it back lifts that stop again, without starting a run.
   */
  setAside(id, { by, on }) {
    const task = this.get(id)
    if (!this.personWord(by)) throw new Error('Only the owner sets a task aside or brings it back.')
    if (!on) {
      if (!task.setAside) return task
      delete task.setAside
      delete task.stoppedByOwner
      this.note(task, by, 'event', 'Brought back from set aside. It is in your inbox again; comment on it to wake its agent.')
      return task
    }
    if (task.setAside) return task
    if (task.status !== 'blocked' && task.status !== 'in_review') throw new Error(`${task.id} is not stuck or waiting for your check, so there is nothing to set aside.`)
    if (task.group || task.attemptOf) throw new Error(`${task.id} belongs to several attempts; settle them with Keep or Drop instead.`)
    if (this.runningNow(task) || this.treeWorking(task)) throw new Error(`${task.id} or one of its parts is working right now. Set it aside once that work has stopped.`)
    task.setAside = { at: new Date().toISOString() }
    task.stoppedByOwner = true
    delete task.queued; delete task.pendingWake
    this.note(task, by, 'event', 'Set aside by you. Nothing wakes it until you bring it back or comment on it.')
    return task
  }
  personWord(by) { return by === 'you' || String(by ?? '').startsWith('session:') }
  /**
   * A person said something on this task: the owner's stop on it, and an attempt's wait for the owner, are lifted.
   * Only a person's own word does that: another agent commenting on it or giving it to someone does not.
   */
  release(task, by) {
    if (!this.personWord(by)) return
    delete task.stoppedByOwner
    delete task.ownerHold
    delete task.emergency
    delete task.setAside
  }
  /**
   * A person's word sends a handed-in or stuck task back to work. An attempt in an open group moves only once a run
   * really starts or waits for a free place (see wakeOne): otherwise its finished work would stop being keepable while
   * nothing is working on it. Anything else moves at once, as before. Returns true when the status was left for later.
   */
  sendBack(task, by, why) {
    const start = task.attemptOf && this.tasks.get(task.attemptOf)
    if (!(start?.group && !start.group.closed)) { this.setStatus(task, 'in_progress', by, why); return false }
    task.sendBack = { by, why }
    return true
  }
  /** After a person's word on an attempt that could not start yet: say what it is waiting for, and that nothing moved. */
  sendBackWaits(task) {
    if (!task.sendBack) return
    const said = String(task.waiting ?? '').trim()
    const reason = said ? (/[.!?]$/.test(said) ? said : `${said}.`) : 'It cannot start right now.'
    const stays = task.status === 'in_review' ? `stays in review${this.keepable(task) ? ' and can still be kept' : ''}` : `stays ${task.status.replace('_', ' ')}`
    this.note(task, 'board', 'event', `${task.assignee ?? 'Its agent'} has not started on this yet. ${reason} Until it starts, ${task.id} ${stays}; it starts on what you said as soon as it can.`)
  }
  /**
   * May a running agent comment on a task or change it? Only its own task, one it handed out, or one that belongs
   * to an agent directly under it. `member` is its team name (if it has one) and `taskId` the task its run is for.
   */
  allows(task, { member, taskId } = {}) {
    if (taskId && task.id === taskId) return true
    // Competing attempts are private from each other, whatever the chain of command says: inside an attempt's tree an
    // agent reaches only its own task and what is below it, never another attempt or its parts.
    if (this.groupStartOf(task)) {
      let mine = false
      for (let at = this.tasks.get(task.parent), hops = 0; at && hops < 50 && !mine; at = this.tasks.get(at.parent), hops++) mine = Boolean(taskId) && at.id === taskId
      if (!mine) return false
    }
    if (!member) return false
    if (same(task.assignee, member) || same(task.createdBy, member)) return true
    if (task.parent && same(this.tasks.get(task.parent)?.assignee, member)) return true
    return same(this.agent(task.assignee)?.reportsTo, member)
  }
  /**
   * Make a task. With `attempts` (2 to 4 team names) it makes one unassigned starting task and one ordinary top-level
   * task per agent instead: see createAttempts. `attemptOf` is only ever passed from inside the board.
   */
  create({ title, description, assignee, parent, by, cwd, goal, project, hard, attempts, attemptKey }, { attemptOf, hold = false } = {}) {
    if (attempts !== undefined && attempts !== null && !attemptOf) return this.createAttempts({ title, description, assignee, parent, by, goal, project, hard, attempts, attemptKey })
    title = String(title ?? '').trim()
    if (!title) throw new Error('A task needs a title')
    const parentTask = parent ? this.get(parent) : undefined
    // a settled attempt (or a part under one) takes no new parts from anyone: that would start work under a choice already made
    if (parentTask) { const settled = this.settledStart(parentTask); if (settled) throw new Error(this.settledAttemptWords(parentTask, settled)) }
    const member = assignee ? this.agent(assignee) : undefined
    if (assignee && !member) throw new Error(`Nobody called ${assignee} is on the team. Team: ${this.crew.team.map(entry => entry.name).join(', ') || '(empty)'}`)
    this.checkOrder(by, member)
    if (goal && !this.goals.has(goal)) throw new Error(`No goal ${goal}`)
    if (project && !this.projects.has(project)) throw new Error(`No project ${project}`)
    project = project || parentTask?.project; goal = goal || (project ? undefined : parentTask?.goal)
    const task = { id: `T-${++this.counter}`, title: clip(title, 300), description: clip(description ?? '', 30000), status: 'todo',
      assignee: member?.name, parent: parentTask?.id, createdBy: by, createdAt: now(), updatedAt: now(), cwd: this.projects.get(project)?.cwd || cwd || parentTask?.cwd, goal: goal || undefined, project: project || undefined,
      thread: [], runs: [], sessions: {}, seen: {} }
    if (hard === true || hard === 'true') task.hard = true // starts at the agent's highest permitted step when a ladder exists
    const start = attemptOf ? this.tasks.get(attemptOf) : undefined
    if (start?.group) { task.attemptOf = start.id; start.group.attempts.push(task.id) } // linked before it is woken, so its first moves already count for the group
    this.tasks.set(task.id, task)
    this.note(task, by, 'event', `created the task${member ? ` and assigned it to ${member.name}` : ''}`)
    if (parentTask) this.note(parentTask, by, 'event', `handed subtask ${task.id} "${task.title}" to ${member?.name ?? 'nobody yet'}`)
    // A person adding work beneath an attempt is that person's word on the attempt: its hold is lifted, so that when
    // the new part hands in, the attempt's agent is woken to check it rather than the work sitting there unreviewed.
    // Only that attempt: every other attempt in the group stays held.
    if (parentTask && this.personWord(by)) { const top = this.topOf(parentTask); if (top.attemptOf) this.release(top, by) }
    if (!hold) this.wake(task)
    return task
  }
  /** `quiet` leaves a note and nothing else: the task stays where it is and nobody is woken. The agent reads it next time it runs. */
  comment(id, { by, text, quiet }) {
    const task = this.get(id)
    if (!String(text ?? '').trim()) throw new Error('The comment is empty')
    if (quiet) { if (by !== 'you') { const settled = this.settledStart(task); if (settled) throw new Error(this.settledAttemptWords(task, settled)) } return this.note(task, by, 'comment', text, { quiet: true }) } // on settled work only the owner's quiet note is kept
    const person = by !== 'board' && !same(by, task.assignee)
    // a settled attempt (or part under one) takes no more comments from anyone, its own agent included; only a quiet note
    if (by !== 'board') { const settled = this.settledStart(task); if (settled) throw new Error(this.settledAttemptWords(task, settled)) }
    const repeat = this.repeatNudge(task, by, text)
    const entry = this.note(task, by, 'comment', text)
    if (repeat) entry.suppressed = 'repeat-nudge'
    if (person) this.release(task, by) // someone's word: it may carry on
    // A person commenting on a finished task reopens it, so the agent picks the comment up.
    if (CLOSED.has(task.status) && by !== task.assignee && by !== 'board' && !task.group) this.setStatus(task, 'in_progress', by, 'reopened by a comment')
    // A comment from someone else on work that was handed in, or was stuck, sends it back to the agent. When that run
    // ends the task moves again, so whoever is waiting for it hears about it.
    // An agent's word does not lift the owner's stop, so it does not move a stopped task either: nothing would run on it.
    else if ((task.status === 'in_review' || task.status === 'blocked') && task.assignee && by !== task.assignee && by !== 'board' && !task.stoppedByOwner) this.sendBack(task, by, 'sent back by a comment')
    // a DSH session's word counts as a person's, as the owner's does: the status it moved and the run it starts agree
    if (by !== task.assignee && !repeat) this.wake(task, { owner: this.personWord(by) })
    this.sendBackWaits(task)
    return entry
  }
  /** A real top-level standing mission: in progress and idle, its assignee has reports and a boss, and no parent or attempt group. */
  standingMission(task) {
    if (!task || task.status !== 'in_progress' || task.queued || this.runningNow(task)) return false
    const member = this.agent(task.assignee)
    if (!member || !this.reportsOf(member.name).length || !this.agent(member.reportsTo)) return false
    return !(task.parent || task.attemptOf || task.group || this.groupStartOf(task))
  }
  /** Has this lead's latest result comment already named the child? A hand-in it has never seen is still first news. */
  leadSawChild(parent, part) {
    const comment = [...(parent?.thread ?? [])].reverse().find(entry => entry.kind === 'comment' && !entry.quiet && same(entry.by, parent.assignee))
    const id = String(part?.id ?? '').trim()
    if (!comment || !id) return false
    return new RegExp(`\\b${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(String(comment.text ?? ''))
  }
  /**
   * A repeat nudge is a non-person comment on an idle standing in-progress mission, within 30 minutes of that lead's
   * last completed run, from someone who has already commented here without a RESULT in the last 30 minutes, and
   * naming no task id the lead has not seen. It is kept on the thread, but it starts no run and does not become an
   * order for the run cap.
   */
  repeatNudge(task, by, text) {
    if (!by || by === 'board' || this.personWord(by) || same(by, task.assignee) || same(by, 'the Queen')) return false
    if (!this.standingMission(task)) return false
    const last = task.runs.map(id => this.crew.get(id)).filter(worker => worker?.endedAt && worker.status !== 'running' && same(worker.member ?? worker.actsFor, task.assignee)).at(-1)
    const endedAgo = last?.endedAt ? Date.now() - Date.parse(last.endedAt) : Infinity
    if (!(endedAgo >= 0 && endedAgo < NUDGE_MS)) return false
    const repeated = task.thread.some(entry => {
      if (entry.kind !== 'comment' || !same(entry.by, by) || entry.quiet || /^RESULT:/.test(String(entry.text ?? '').trim())) return false
      const age = Date.now() - Date.parse(entry.at)
      return age >= 0 && age < NUDGE_MS
    })
    if (!repeated) return false
    const seenTo = task.seen?.[task.assignee] ?? 0
    const seenText = task.thread.filter(entry => entry.n <= seenTo).map(entry => String(entry.text ?? '')).join('\n')
    const refs = String(text ?? '').match(/\bT-\d+\b/gi) ?? []
    if (refs.some(id => !same(id, task.id) && !new RegExp(`\\b${id}\\b`, 'i').test(seenText))) return false
    return true
  }
  update(id, { by, status, assignee, title, description, note, goal, project }) {
    const task = this.get(id)
    if (task.group && status !== undefined && status !== task.status) throw new Error(`${task.id} is the starting task of several attempts, so it is not moved by hand. Use Keep this one, Stop all attempts or Drop all attempts on it instead.`)
    if (task.group && assignee) throw new Error(`${task.id} stays without an agent: its attempts are done by the agents you chose.`)
    // a settled choice is final: no attempt of it (or part under one) is renamed, rewritten, moved or given to anyone, by anyone
    const settled = this.settledStart(task)
    const edits = (title !== undefined && String(title).trim() && clip(String(title).trim(), 300) !== task.title) || (description !== undefined && clip(description, 30000) !== task.description)
      || (goal !== undefined && (goal || undefined) !== task.goal) || (project !== undefined && (project || undefined) !== task.project) || (assignee !== undefined && (assignee || undefined) !== task.assignee)
    if (settled && edits) throw new Error(this.settledAttemptWords(task, settled))
    if (status !== undefined && status !== task.status) {
      // nor is it reopened, restarted or re-marked, not even from one closed status to another
      if (settled) throw new Error(this.settledAttemptWords(task, settled))
      // only Keep this one, from the comparison, makes an attempt the chosen one
      const open = task.attemptOf && this.tasks.get(task.attemptOf)
      // nor is its status changed by anyone but its own agent while the group is open (cancelling apart): that is how failed or stopped work would become keepable
      if (status !== 'cancelled' && open?.group && !open.group.closed && by !== 'board' && !same(by, task.assignee)) throw new Error(`${task.id} is one of several attempts at ${open.id}, so ${status === 'done' ? 'it is not accepted on its own' : 'its status is not changed by hand (only cancelling it is)'}. Open ${open.id} and use Compare attempts to keep the one you want: keeping it is what puts its work into the project.`)
    }
    // accepting work whose agent has started again would stop that run half-way: the owner is told to wait or stop it
    // (true for whoever accepts, in whatever state the task is: closing it would end the run and lose what it was about to say; cancelling stays possible)
    if (status === 'done' && !same(by, task.assignee) && by !== 'board' && !CLOSED.has(task.status) && task.activeRun && this.crew.get(task.activeRun)?.status === 'running') throw new Error(`${task.assignee ?? 'The agent'} is still working on ${task.id}. Wait until it stops, or stop it first, then accept.`)
    if (status !== undefined && status !== task.status && !STATUSES.includes(status)) throw new Error(`Status is one of: ${STATUSES.join(', ')}`)
    // who it goes to is checked before anything is changed: a refusal leaves the task exactly as it was
    const reassign = assignee !== undefined && (assignee || undefined) !== task.assignee
    const member = reassign && assignee ? this.agent(assignee) : undefined
    if (reassign && assignee && !member) throw new Error(`Nobody called ${assignee} is on the team`)
    // refused by the chain of command: not allowed (403), not malformed input (400)
    if (reassign) { try { this.checkOrder(by, member) } catch (error) { throw Object.assign(error, { forbidden: true }) } }
    if (goal !== undefined) { if (goal && !this.goals.has(goal)) throw new Error(`No goal ${goal}`); task.goal = goal || undefined; if (goal) task.project = undefined }
    if (project !== undefined) { if (project && !this.projects.has(project)) throw new Error(`No project ${project}`); task.project = project || undefined; if (project) { task.goal = undefined; task.cwd = this.projects.get(project).cwd || task.cwd } }
    if (title !== undefined && String(title).trim()) task.title = clip(String(title).trim(), 300)
    if (description !== undefined) task.description = clip(description, 30000)
    if (reassign) {
      const ownerStopped = Boolean(task.stoppedByOwner), previous = task.assignee
      this.release(task, by) // giving it to someone is a person's word on it, as a comment is: an earlier stop is lifted
      if (!same(previous, member?.name)) this.resetReassignedEscalation(task, previous)
      task.assignee = member?.name
      this.note(task, by, 'event', member ? `assigned the task to ${member.name}` : 'unassigned the task')
      // a task the owner stopped, given to someone by a person, is sent back to work as a comment sends it, so the
      // run's result moves it on and whoever handed it out is told (an agent's word leaves the stop, and the task, as it is)
      if (member && ownerStopped && !task.stoppedByOwner && task.status === 'blocked' && (status === undefined || status === task.status)) this.sendBack(task, by, `given to ${member.name}`)
      if (member && !CLOSED.has(task.status)) this.wake(task, { owner: this.personWord(by) })
      this.sendBackWaits(task)
    }
    // an agent's word does not lift the owner's stop: moving the task back to work would leave it moved with nothing
    // running, so it stays exactly as it is and says why (its other changes in this call still apply)
    if (status !== undefined && status !== task.status && (status === 'todo' || status === 'in_progress') && task.stoppedByOwner && !this.personWord(by) && by !== 'board') {
      this.note(task, 'board', 'event', `${by} tried to move ${task.id} to ${status.replace('_', ' ')}, but you stopped this task, so it stays stopped until you say it can carry on. Comment on it to let it carry on.`)
      if (note) this.comment(id, { by, text: note })
    } else if (status !== undefined && status !== task.status) {
      if (status === 'todo' || status === 'in_progress') this.release(task, by)
      else if (this.personWord(by)) delete task.ownerHold
      this.setStatus(task, status, by, note)
      if (by !== task.assignee && (status === 'todo' || status === 'in_progress')) this.wake(task, { owner: this.personWord(by) })
    } else if (note && status !== undefined && CLOSED.has(task.status)) {
      if (settled && by !== 'you') throw new Error(this.settledAttemptWords(task, settled)) // on settled work only the owner's quiet note is kept
      this.note(task, by, 'comment', note, { quiet: true }) // accepting what is already finished: the note is kept and nothing is reopened or started
    } else if (note) this.comment(id, { by, text: note })
    this.save()
    return task
  }
  setStatus(task, status, by, note) {
    if (task.status === status) return
    this.dropGathered(task)
    const before = task.status, setupCause = this.setupCause(task)
    task.status = status
    delete task.sendBack // whatever a person's word was waiting to move is settled by this move
    if (status !== 'blocked') delete task.failed
    const directLead = task.parent && same(by, this.tasks.get(task.parent)?.assignee) && !same(by, 'the Queen') && !String(by ?? '').startsWith('routine:')
    const sentBack = (before === 'in_review' || before === 'done') && (status === 'in_progress' || status === 'todo') && by !== 'board' && !same(by, task.assignee) && (this.personWord(by) || directLead)
    this.note(task, by, 'status', `${before.replace('_', ' ')} → ${status.replace('_', ' ')}${note ? `: ${note}` : ''}`)
    if (CLOSED.has(status) || status === 'blocked') {
      delete task.queued; delete task.pendingWake
      if (String(task.waiting ?? '').startsWith('Waiting for a free place:') || task.waiting === COPY_MAKING || String(task.waiting ?? '').endsWith('is paused')) delete task.waiting
    }
    if ((CLOSED.has(status) || (status === 'blocked' && by !== 'board')) && task.activeRun && by !== task.assignee) { try { this.crew.stop(task.activeRun) } catch { /* already over */ } }
    if (status === 'cancelled') this.copying?.get(task.id)?.stop.abort() // its copy, if one is still being made, is given up; one already in place stays
    // a cancelled task takes its open parts with it: nothing below it carries on working and spending
    if (status === 'cancelled') for (const part of this.children(task.id)) if (!CLOSED.has(part.status)) this.setStatus(part, 'cancelled', by, `${task.id} was cancelled`)
    if (CLOSED.has(status) && by !== task.assignee) this.dropIfMerged(task) // when the agent closes its own task its run is still going: the tidy-up takes the copy later
    if (status === 'in_review' || status === 'blocked' || CLOSED.has(status)) {
      // An agent says where its task stands while its run is still going. Whoever is waiting is told when the run
      // has ended: then its last words are on the task, and its work can be merged.
      if (same(by, task.assignee) && task.activeRun && this.crew.get(task.activeRun)?.status === 'running') task.tellLater = true
      else this.tell(task, by)
    } else delete task.tellLater
    if (sentBack && !task.escalation?.moving) this.recordEscalationSignal(task, 'send-back', { by, from: before, to: status, setupCause, key: `status:${task.thread.at(-1)?.n ?? 0}` })
    if (CLOSED.has(status)) this.clearTaskEscalation(task)
    if (task.attemptOf) this.checkGroup(this.tasks.get(task.attemptOf))
  }
  /** Pass the news that a task moved to whoever is waiting for it: its boss, the session that made it, the owner. */
  tell(task, by) {
    delete task.tellLater
    this.tellUp(task, by)
    // Work at the top of the chain that is ready, or stuck, is waiting for the owner.
    // A stuck part goes to the owner too, unless its boss can handle it (see withBoss).
    // An attempt reaches the owner through its starting task, once, when every attempt has ended (see checkGroup).
    if (by !== 'you' && !task.attemptOf && (this.ownersToCheck(task) || (task.status === 'blocked' && !this.withBoss(task)))) {
      try { this.needsOwner?.(task.status === 'in_review' ? 'review' : 'stuck', `${task.id} ${task.status === 'in_review' ? 'is ready for you to check' : 'is stuck'}: ${task.title}`, task.id) } catch (error) { this.crew.log(`notify: ${error}`) }
    }
  }
  /** DeepSeek charges double in its peak hours (01:00-04:00 and 06:00-10:00 UTC, Monday to Friday). If the owner set a
   * lower limit for those hours, fewer agents start then; runs already going are never stopped. Off unless chosen. */
  peakLimit(at = new Date()) {
    const normal = this.settings.maxRunning ?? this.defaultRunning
    const peak = this.settings.peakMaxRunning
    const hour = at.getUTCHours(), day = at.getUTCDay()
    const inPeak = day >= 1 && day <= 5 && ((hour >= 1 && hour < 4) || (hour >= 6 && hour < 10))
    const want = peak && inPeak ? Math.min(peak, normal) : normal
    if (this.crew.maxRunning !== want) { this.crew.maxRunning = want; this.refreshQueuedWaiting(); if (want > normal - 1) this.drain?.() }
    return inPeak
  }
  /** Keep queued tasks' "Waiting for a free place" text aligned with the current maxRunning limit. */
  refreshQueuedWaiting() {
    for (const task of this.tasks.values()) {
      if (task.queued === true && String(task.waiting ?? '').startsWith('Waiting for a free place:')) {
        task.waiting = `Waiting for a free place: ${this.crew.maxRunning} agents are already working. It starts by itself when one finishes.`
      }
    }
  }
  /** A boss woken for every hand-in re-reads its whole conversation each time (a lead was woken 29 times in two hours).
   * While its other parts are still working and its last run ended only minutes ago, hand-ins are gathered for up to
   * gatherMinutes (10 by default; 0 turns this off) and the boss is woken once for all of them. A standing mission
   * gathers even when the finishing part is the last or only busy child, as long as its lead's last completed run ended
   * inside that window and its latest result comment already named the child; first news of an unseen child or after
   * an idle gap, a stuck part, and the last part of any other parent wake at once. */
  wakeGathered(parent, part) {
    const minutes = this.settings.gatherMinutes ?? 10
    const othersWorking = this.children(parent.id).some(child => child.id !== part.id && this.busy(child))
    const last = this.crew.get(parent.runs?.at(-1))
    const endedAgo = last?.endedAt ? Date.now() - Date.parse(last.endedAt) : Infinity
    const recent = endedAgo >= 0 && endedAgo < minutes * 60000
    const gather = othersWorking || (recent && this.leadSawChild(parent, part) && this.standingMission(parent))
    if (!(minutes > 0) || part.status === 'blocked' || !gather || !recent || last?.status === 'running') {
      clearTimeout(this.gathering?.get(parent.id)); this.gathering?.delete(parent.id); delete parent.gatherWakeAt
      this.wake(parent); return
    }
    this.gathering ??= new Map()
    if (this.gathering.has(parent.id)) return // already waiting to wake it for the hand-ins so far
    const delay = Math.max(0, minutes * 60000 - endedAgo)
    parent.gatherWakeAt = Date.now() + delay
    const timer = setTimeout(() => { this.gathering.delete(parent.id); delete parent.gatherWakeAt; if (!this.closed) this.wake(parent) }, delay)
    timer.unref?.()
    this.gathering.set(parent.id, timer)
  }
  /** Give up the wake that was gathering hand-ins for this task, if one is waiting. */
  dropGathered(task) { clearTimeout(this.gathering?.get(task.id)); this.gathering?.delete(task.id); delete task.gatherWakeAt }
  /** Tell whoever handed out this task that it moved: the parent task's agent, or the DSH session that made it. */
  tellUp(task, by) {
    const latest = [...task.thread].reverse().find(entry => entry.kind === 'comment')
    // what was said with the change itself (an agent that sets blocked says there what it needs)
    const change = task.thread.at(-1)?.kind === 'status' ? /→ [a-z ]+: ([\s\S]+)$/.exec(task.thread.at(-1).text)?.[1] : undefined
    const line = `${task.id} "${task.title}"${task.assignee ? ` (${task.assignee})` : ''} is now ${task.status.replace('_', ' ')}.${change ? `\n${task.thread.at(-1).by} says: ${clip(change, 2000)}` : ''}${latest ? `\nLatest from ${latest.by}: ${clip(latest.text, 2000)}` : ''}`
    if (task.parent && this.tasks.has(task.parent)) {
      const parent = this.tasks.get(task.parent)
      this.note(parent, 'board', 'event', `Subtask ${line}${task.copy && !task.copy.merged && task.status !== 'cancelled' ? (parent.copy && task.copy.into === parent.copy.dir ? `\nIts files are in its own copy, not yours. Once you have checked the work, bring it into your copy with: collective merge ${task.id}` : `\nIts files are in its own copy, and its work goes into the project itself, which only the owner merges. Check the work, then say in your own hand-in that ${task.id} is ready for the owner to merge.`) : ''}`)
      const woken = by !== parent.assignee && !this.noWake // the boss who changed it itself needs no telling
      if (woken) this.wakeGathered(parent, task)
      // a stuck part counts as "with its boss" only when the boss really was set going on it; otherwise it is the owner's
      // (or put it there itself: then it has it in hand)
      if (task.status === 'blocked' && (woken || same(by, parent.assignee))) task.bossTold = true; else delete task.bossTold
    } else if (task.createdBy?.startsWith('session:')) {
      try { this.notifySession?.(task.createdBy.slice(8), `[crew] Task ${line}\nThis message is from the crew add-on, not from the user.`) } catch { /* the session is gone */ }
    }
  }

  // ---- waking agents
  /**
   * Start the assignee on a task, if it has one that can run and is not already on it. A task the owner stopped stays
   * stopped until a person says something on it. For an attempt (or a part under one) its group is looked at after:
   * an attempt that could not start has ended, and the owner must hear about it. An attempt whose group is waiting
   * for the owner is started again only by the owner's own word on it, never by a settings change or an agent edit;
   * a part beneath it is not held, so new work handed down under a still-open group starts.
   */
  wake(task, { owner = false, force = false } = {}) {
    if (task.stoppedByOwner || (!owner && this.waitsForOwner(task))) return
    if (task.status === 'blocked' && !owner && !force && !task.sendBack) return
    // Nothing new has come in since the agent asked the owner: waking it again would only pay it to repeat the question.
    if (!owner && this.waitingOnQuestion(task)) return
    this.wakeOne(task)
    const start = this.groupStartOf(task)
    if (start && !start.group.closed) this.checkGroup(start)
  }
  /** The task's only open matter is its own unanswered question to the owner, with nothing new from another person or agent since. */
  waitingOnQuestion(task) {
    if (!task?.assignee) return false
    let asked = 0
    for (const approval of this.approvals.values()) {
      if (approval.status !== 'pending' || approval.taskId !== task.id) continue
      const entry = task.thread.findLast(item => item.kind === 'ask' && item.approval === approval.id)
      if (entry) asked = Math.max(asked, entry.n)
      else if (approval.askedAt) for (const item of task.thread) if (item.at <= approval.askedAt) asked = Math.max(asked, item.n)
    }
    if (!asked) return false
    return !task.thread.some(entry => entry.n > asked && entry.kind !== 'run' && !same(entry.by, task.assignee))
  }
  wakeOne(task) {
    if (CLOSED.has(task.status) || task.status === 'blocked' || task.stoppedByOwner) this.dropGathered(task)
    if (this.closed || CLOSED.has(task.status) || !task.assignee) return
    if (this.settledStart(task)) return // the choice between the attempts is final: nothing under them runs again
    const member = this.agent(task.assignee)
    if (!member) { const text = `${task.assignee} is no longer on the team. Give this task to someone else.`; if (task.waiting !== text) { task.waiting = text; this.save() } return }
    // A position with nothing to run on is filled by a person or a DSH session: say so on the task instead of sitting silent.
    if (!member?.cli) { if (member) { const text = `${member.name} has nothing set under "Runs on", so it will not start by itself. Open ${member.name} under Agents (called Org in the full view) and choose what it runs on.`; if (task.waiting !== text) { task.waiting = text; this.save() } } return }
    if (task.waiting?.includes('"Runs on"')) delete task.waiting
    if (task.activeRun && this.crew.get(task.activeRun)?.status === 'running') { task.pendingWake = true; this.sentBackNow(task); return }
    // A budget pause lifts by itself once there is room again: a new month, or a raised budget.
    if (member.paused && member.pausedWhy === 'budget' && !this.overBudget(member)) { delete member.paused; delete member.pausedWhy; this.crew.saveNow() }
    if (member.paused) { const text = `${member.name} is paused`; if (task.waiting !== text) { task.waiting = text; this.save() } return }
    const capped = this.overCap()
    if (capped) {
      const text = `${capped}. Raise it on the Org page and its tasks carry on.`
      if (task.waiting !== text) { task.waiting = text; this.note(task, 'board', 'event', text) }
      return
    }
    const spent = this.overBudget(member)
    if (spent) {
      member.paused = true; member.pausedWhy = 'budget'; this.crew.saveNow()
      task.waiting = `${member.name} reached its budget and is paused`
      this.note(task, 'board', 'event', `${spent} and is paused. Raise the budget or resume the agent on the Org page.`)
      return
    }
    // A person's word resets the count; agents going back and forth on their own stop after MAX_RUNS runs. A boss is
    // woken once for every part it handed out, so each part it has handed out since then buys it two more runs.
    const lastPersonEntry = task.thread.findLast(entry => entry.by === 'you' || entry.by.startsWith('session:') || entry.by.startsWith('routine:'))
    const lastPerson = lastPersonEntry?.n ?? 0
    const runsSince = task.thread.filter(entry => entry.n > lastPerson && entry.kind === 'run' && entry.text === 'started working').length
    const handedOut = this.children(task.id).filter(child => !lastPersonEntry || child.createdAt >= lastPersonEntry.at).length
    // A new order from an agent above this one (its boss, or the boss's boss) also buys MAX_RUNS more runs, so a chief
    // can keep a lone builder going; but never more than three times MAX_RUNS without a person's word.
    const above = new Set(), seenNames = new Set()
    for (let boss = this.agent(member.reportsTo); boss && !seenNames.has(boss.name); boss = this.agent(boss.reportsTo)) { seenNames.add(boss.name); above.add(boss.name.toLowerCase()) }
    for (const routine of this.routines?.values?.() ?? []) if (routine.assignee) above.add(String(routine.assignee).toLowerCase())
    const lastOrder = task.thread.findLast(entry => entry.n > lastPerson && entry.kind === 'comment' && above.has(String(entry.by).toLowerCase()) && !entry.suppressed && !/^RESULT:/.test(String(entry.text ?? '').trim()))?.n ?? lastPerson
    const runsSinceOrder = task.thread.filter(entry => entry.n > lastOrder && entry.kind === 'run' && entry.text === 'started working').length
    if (runsSinceOrder >= MAX_RUNS + 2 * handedOut || runsSince >= 3 * MAX_RUNS + 2 * handedOut) {
      if (task.status !== 'blocked') this.setStatus(task, 'blocked', 'board', `${runsSince} runs without a word from you. Comment on the task to let it continue.`)
      return
    }
    // Every place is taken: the task waits its turn and starts by itself when a run ends (see drain).
    if (this.crew.full()) {
      task.queued = true
      task.waiting = `Waiting for a free place: ${this.crew.maxRunning} agents are already working. It starts by itself when one finishes.`
      this.sentBackNow(task)
      this.save(); return
    }
    delete task.waiting; delete task.pendingWake; delete task.queued
    if (this.copyLater(task)) { task.waiting = COPY_MAKING; this.sentBackNow(task); this.save(); return }
    let copy
    try { copy = this.copyFor(task) } catch (error) { this.copyNotMade(task, error); return }
    delete task.copyFailed // its copy was made after all, so this is no longer a set-up fault
    this.sentBackNow(task) // a person's word waiting on this attempt: the run is about to start, so now it moves
    this.applySwitch(member.name) // a switch that waited for the last run to end comes before the next one
    const step = this.stepOf(task, member)
    const on = step ?? member
    // A conversation belongs to the tool that held it. One saved by a run of another tool (the agent was moved while
    // that run was still going) cannot be taken up here: start fresh instead of failing on a session this tool lacks.
    const heldBy = task.sessionTools?.[member.name]
    if (heldBy && on.cli && heldBy !== on.cli) { delete task.sessions[member.name]; delete task.sessionTools[member.name] }
    let resume = task.sessions[member.name]
    // Every turn of a resumed conversation re-reads all of it. A lead woken thirty times on one task re-read billions of
    // tokens; past a point a fresh start costs far less, and loses nothing the task needs: its brief carries the whole
    // thread of the task.
    if (resume && this.conversationTooLong(task, member.name, resume)) {
      delete task.sessions[member.name]; delete task.sessionTools?.[member.name]
      this.note(task, 'board', 'event', `${member.name} starts a fresh conversation on this task: the old one had grown too long to re-read cheaply`)
      resume = undefined
    }
    const seen = task.seen[member.name] ?? 0
    const prompt = resume ? this.followUp(task, member, seen) : ownScratch => this.brief(task, member, ownScratch)
    const extra = on.cli === 'claude' && !(on.extraArgs ?? []).some(arg => LOOSE_FLAGS.test(arg)) ? ['--allowedTools', 'Bash(collective:*)', '--allowedTools', 'Bash(crew:*)'] : []
    let worker
    const before = task.runs.length
    try {
      worker = this.crew.start({ as: member.name, step, ladder: this.ladderFor(member), prompt, resume, extra_args: extra, inCopy: Boolean(copy?.work), cwd: copy?.work ?? task.cwd, taskId: task.id, reports_to: '',
        env: { CREW_TASK_ID: task.id, CREW_AGENT: member.name } }, { kind: 'board', id: 'board' })
    } catch (error) {
      task.waiting = String(error.message ?? error)
      this.note(task, 'board', 'event', `Could not start ${member.name}: ${task.waiting}`)
      return
    }
    if (worker.status !== 'running') {
      // it failed at the very start (the program could not be started): the task keeps what it knew about the failure
      if (!task.runs.includes(worker.id)) task.runs.splice(before, 0, worker.id) // before any run that was started on its failing
      this.save()
      return
    }
    this.dropGathered(task) // a run has started: it reads every hand-in so far
    worker.level = this.levelOf(task, member)
    const escalation = this.escalationState(task)
    if (escalation.awaitingRun) escalation.awaitingRun = false
    delete task.failed
    task.activeRun = worker.id; task.runs.push(worker.id); task.seen[member.name] = task.thread.at(-1)?.n ?? 0
    if (task.status === 'todo') this.setStatus(task, 'in_progress', member.name)
    if (this.crew.ownScratch && !worker.scratch) this.note(task, 'board', 'event', 'This run has no temporary folder of its own, so it will make its own temporary folder.')
    this.note(task, member.name, 'run', 'started working', { run: worker.id })
  }
  /** The status a person's word on an attempt was waiting to move (see sendBack): a run starts or has its place, so it moves now. */
  sentBackNow(task) {
    const back = task.sendBack
    if (!back) return
    delete task.sendBack
    this.setStatus(task, 'in_progress', back.by, back.why)
  }
  // ---- escalation: two recorded signals move one permitted step, between runs
  /** The zero-based ladder index this task is on. Old saved levels and changed ladders are clamped into range. */
  levelOf(task, member) {
    if (!this.ladderFor(member).length) return 0
    const { start, max } = this.stepRange(member)
    const saved = Number(task.level?.[member.name])
    const level = Number.isFinite(saved) ? Math.floor(saved) : task.hard ? max : start
    return Math.max(start, Math.min(max, level))
  }
  stepOf(task, member) {
    const ladder = this.ladderFor(member), level = this.levelOf(task, member)
    if (!ladder.length) return undefined
    return ladder[level]
  }
  escalationState(task) {
    const state = task.escalation ??= {}
    for (const key of ['signals', 'skipped', 'moves', 'seen']) if (!Array.isArray(state[key])) state[key] = []
    state.sendBacks = Number.isInteger(state.sendBacks) && state.sendBacks > 0 ? state.sendBacks : 0
    state.outcomes = Number.isInteger(state.outcomes) && state.outcomes > 0 ? state.outcomes : 0
    state.serial = Number.isInteger(state.serial) && state.serial >= 0 ? state.serial : 0
    return state
  }
  skipEscalation(task, kind, reason, data = {}) {
    const state = this.escalationState(task)
    state.skipped.push({ at: now(), kind, reason, run: data.run?.id ?? data.run })
    if (state.skipped.length > 8) state.skipped.splice(0, state.skipped.length - 8)
  }
  /** Send-backs come only from the status transition checked by setStatus. Text and run output are never read as signals. */
  recordEscalationSignal(task, kind, data = {}) {
    if (!task || CLOSED.has(task.status)) return null
    if (kind === 'sendBack') kind = 'send-back'
    if (kind === 'failed' || kind === 'failure' || kind === 'cannot-do') {
      this.skipEscalation(task, kind, 'This signal is unavailable without an explicit structured capability outcome for a run.', data)
      this.save()
      return null
    }
    if (kind !== 'send-back') throw new Error(`Unknown escalation signal ${kind}`)
    const member = this.agent(task.assignee)
    const directLead = task.parent && same(data.by, this.tasks.get(task.parent)?.assignee) && !same(data.by, 'the Queen') && !String(data.by ?? '').startsWith('routine:')
    if (!member || data.by === 'board' || same(data.by, task.assignee) || (!this.personWord(data.by) && !directLead)) return null
    if (data.setupCause) {
      this.skipEscalation(task, kind, 'Nothing moved because this was a set-up problem.', data)
      this.save()
      return null
    }
    const state = this.escalationState(task)
    const key = String(data.key ?? `status:${task.thread.at(-1)?.n ?? state.signals.length + 1}`)
    if (state.seen.includes(key)) return task.escalationProposal ?? null
    state.seen.push(key)
    if (state.seen.length > 60) state.seen.splice(0, state.seen.length - 60)
    state.signals.push({ at: now(), kind, key, by: data.by })
    if (state.signals.length > 30) state.signals.splice(0, state.signals.length - 30)
    state.sendBacks++
    let proposal = this.escalationProposal(task, kind)
    if (proposal?.automatic && this.canApplyEscalation(task)) { this.applyEscalation(task, { by: 'board' }); proposal = null }
    this.save()
    return proposal
  }
  /** The task's live run, including the brief start-up moment before activeRun and the run list are filled in. */
  currentRun(task, worker) {
    if (!task || !worker || worker.status !== 'running' || worker.taskId !== task.id) return false
    if (task.activeRun) return task.activeRun === worker.id
    if (task.runs.at(-1) === worker.id) return true
    const started = Date.parse(worker.startedAt)
    return task.runs.length === 0 && Number.isFinite(started) && Date.now() - started < 10000
  }
  /**
   * The only source of a cannot-do/failed outcome: an explicit structured capability decision for one of this task's
   * runs. Ordinary output, comments, blocked prose and an unrecognised failure provide no such decision.
   */
  recordRunOutcome(task, { run, kind, capability } = {}) {
    if (!task || CLOSED.has(task.status)) return null
    const worker = this.crew.get(run)
    if (!task.runs.includes(run) && !this.currentRun(task, worker)) throw new Error('Choose a run that belongs to this task')
    if (kind !== 'cannot-do' && kind !== 'failed') throw new Error('The outcome is exactly cannot-do or failed')
    const state = this.escalationState(task), key = `outcome:${run}`
    if (state.seen.includes(key)) return task.escalationProposal ?? null
    if (capability !== true) {
      this.skipEscalation(task, kind, 'This outcome is unavailable because it was not explicitly recorded as a capability problem.', { run })
      this.save()
      return null
    }
    const failedHere = task.failed?.run === run
    const reason = failedHere ? task.failed?.why : worker?.status === 'failed' ? whyFailed(this.crew.eventsOf(run)).why : undefined
    if (['disk', 'sign-in', 'limit', 'session', 'not-found', 'model', 'connection'].includes(reason) || (failedHere && this.setupCause(task))) {
      this.skipEscalation(task, kind, `Nothing moved because this was a set-up problem${reason ? ` (${reason})` : ''}.`, { run })
      state.seen.push(key)
      this.save()
      return null
    }
    state.seen.push(key)
    if (state.seen.length > 60) state.seen.splice(0, state.seen.length - 60)
    state.signals.push({ at: now(), kind, key, run, capability: true })
    if (state.signals.length > 30) state.signals.splice(0, state.signals.length - 30)
    state.outcomes++
    state.lastOutcomeKind = kind
    let proposal = this.escalationProposal(task, kind)
    if (proposal?.automatic && this.canApplyEscalation(task)) {
      this.applyEscalation(task, { by: 'board' })
      proposal = null
      if (!task.stoppedByOwner && !this.waitsForOwner(task)) this.wake(task)
    }
    this.save()
    return proposal
  }
  /** Return the pending proposal, making one when the latest signals have reached either two-signal threshold. */
  escalationProposal(task, latest) {
    if (!task || CLOSED.has(task.status)) return null
    if (task.escalationProposal) return task.escalationProposal
    const member = this.agent(task.assignee)
    if (!member) return null
    const state = this.escalationState(task)
    if (!this.ladderFor(member).length) {
      if (state.sendBacks >= 2 || state.outcomes >= 2) this.skipEscalation(task, latest ?? 'signal', 'Nothing moved because there is no ladder.')
      return null
    }
    if (state.awaitingRun) return null
    const kind = latest ?? (state.sendBacks >= 2 ? 'send-back' : state.lastOutcomeKind ?? 'cannot-do')
    const sendBacks = kind === 'send-back' && state.sendBacks >= 2
    const outcomes = kind !== 'send-back' && state.outcomes >= 2
    if (!sendBacks && !outcomes) return null
    const from = this.levelOf(task, member), { max } = this.stepRange(member)
    if (from >= max) {
      this.skipEscalation(task, kind, 'Nothing moved because this agent is already at its highest permitted step.')
      return null
    }
    const ladder = this.ladderFor(member), to = from + 1
    const reason = sendBacks ? 'sent back twice' : state.lastOutcomeKind === 'failed' ? 'it said twice that the work could not be done' : 'it said twice that it could not do the task'
    task.escalationProposal = {
      id: `${task.id}:E${++state.serial}`, member: member.name, from, to,
      fromStep: { cli: ladder[from].cli, model: ladder[from].model ?? '' },
      toStep: { cli: ladder[to].cli, model: ladder[to].model ?? '' },
      kind, reason, automatic: kind !== 'cannot-do', createdAt: now(),
    }
    return task.escalationProposal
  }
  canApplyEscalation(task) {
    const proposal = task?.escalationProposal, member = proposal && this.agent(task.assignee)
    if (!proposal || !member || proposal.member !== member.name || CLOSED.has(task.status) || this.runningNow(task)) return false
    const { max } = this.stepRange(member), ladder = this.ladderFor(member)
    // the ladder may have been changed since the move was proposed: it is made only between the steps it named
    const still = (step, now) => Boolean(step && now) && step.cli === now.cli && (step.model ?? '') === (now.model ?? '')
    return Number.isInteger(proposal.to) && proposal.to === proposal.from + 1 && proposal.from === this.levelOf(task, member) && proposal.to <= max
      && still(proposal.fromStep, ladder[proposal.from]) && still(proposal.toStep, ladder[proposal.to])
  }
  applyEscalation(task, { by = 'you' } = {}) {
    if (!this.canApplyEscalation(task)) return false
    const proposal = task.escalationProposal, member = this.agent(task.assignee), state = this.escalationState(task)
    ;(task.level ??= {})[member.name] = proposal.to
    delete task.sessions[member.name]
    if (proposal.kind === 'send-back') state.sendBacks = Math.max(0, state.sendBacks - 2)
    else state.outcomes = Math.max(0, state.outcomes - 2)
    state.awaitingRun = true
    const move = { ...proposal, by, appliedAt: now() }
    state.moves.push(move)
    delete task.escalationProposal
    member.escalationCount = (Number.isInteger(member.escalationCount) ? member.escalationCount : 0) + 1
    this.crew.saveNow()
    const label = step => step.model ? `${step.cli} · ${step.model}` : step.cli
    // The move is for the next run: put the task back to work without counting this status change as a fresh send-back.
    if (task.status === 'blocked' || task.status === 'in_review') {
      state.moving = true
      try { this.setStatus(task, 'in_progress', by, `moved up to ${label(proposal.toStep)}`) } finally { delete state.moving }
    }
    this.note(task, by, 'event', `Moved from ${label(proposal.fromStep)} to ${label(proposal.toStep)} because ${proposal.reason}.`)
    this.save()
    return true
  }
  queenEscalate(task) {
    if (task.stoppedByOwner || this.waitsForOwner(task)) return false
    const moved = this.applyEscalation(task, { by: 'the Queen' })
    if (moved && !CLOSED.has(task.status) && !this.closed && !task.stoppedByOwner && !this.waitsForOwner(task)) this.wake(task)
    return moved
  }
  settleEscalation(task) {
    if (!task.escalationProposal && !this.escalationState(task).awaitingRun) this.escalationProposal(task)
    const proposal = task.escalationProposal
    return Boolean(proposal?.automatic && this.canApplyEscalation(task) && this.applyEscalation(task, { by: 'board' }))
  }
  resetReassignedEscalation(task, previous) {
    delete task.escalationProposal
    if (previous && task.level) {
      for (const name of Object.keys(task.level)) if (same(name, previous)) delete task.level[name]
      if (!Object.keys(task.level).length) delete task.level
    }
    if (!task.escalation) return
    const state = task.escalation
    state.sendBacks = 0; state.outcomes = 0; state.awaitingRun = false
    delete state.lastOutcomeKind
  }
  clearTaskEscalation(task) {
    if (task.assignee && task.level) { delete task.level[task.assignee]; if (!Object.keys(task.level).length) delete task.level }
    delete task.escalationProposal
    if (!task.escalation) return
    const state = this.escalationState(task)
    state.sendBacks = 0; state.outcomes = 0; state.awaitingRun = false
    state.signals = []; state.seen = []; state.skipped = []
  }

  /** Start the tasks that were waiting for a free place, oldest first, for as long as there is room. */
  drain() {
    if (this.closed) return
    for (const task of this.tasks.values()) {
      if (!task.queued) continue
      if (CLOSED.has(task.status) || task.status === 'blocked' || !task.assignee) {
        delete task.queued
        if (String(task.waiting ?? '').startsWith('Waiting for a free place:') || task.waiting === COPY_MAKING) delete task.waiting
        this.save(); continue
      }
      if (this.crew.full()) return
      try { this.wake(task) } catch (error) { this.crew.log(`could not start ${task.id}: ${error}`) }
      // If wake() returned without starting, without making a copy, and without keeping it queued for a free place,
      // clear the stale queued flag so the task does not look busy to its boss for ever.
      if (task.queued && !this.runningNow(task) && !this.making?.has(task.id) && !String(task.waiting ?? '').startsWith('Waiting for a free place:')) {
        delete task.queued; this.save()
      }
    }
  }
  /** True while a task is still being worked on, or is about to be: whoever handed it out will hear from it again. */
  busy(task) {
    return task.status === 'todo' || task.status === 'in_progress' || Boolean(task.queued) || Boolean(task.pendingWake)
      || (Boolean(task.activeRun) && this.crew.get(task.activeRun)?.status === 'running')
  }
  /**
   * The conversation on a task as text. A very long one keeps its newest part, and says that the start was left out.
   * Where the text runs across the place a long thread was trimmed (see trimThread), one line says how much is gone.
   */
  threadText(task, after = 0, max = MAX_THREAD_CHARS) {
    let head = task.threadTrimmed ? task.thread[THREAD_HEAD_KEEP - 1]?.n : undefined // the last entry before the gap
    const lines = []
    let gap = -1 // where in the lines the gap is said
    for (const entry of task.thread) {
      if (entry.n > head) { head = undefined; if (lines.length) gap = lines.push(`(${task.threadTrimmed} older entr${task.threadTrimmed === 1 ? 'y of this long task is' : 'ies of this long task are'} no longer kept here.)`) - 1 }
      if (!(entry.n > after) || entry.kind === 'run') continue
      lines.push(`[${entry.at.slice(0, 16).replace('T', ' ')}] ${entry.by}: ${clip(entry.text, 4000)}`)
    }
    let size = 0, from = lines.length
    while (from > 0 && size + lines[from - 1].length + 1 <= max) size += lines[--from].length + 1
    if (from === lines.length && lines.length) from = lines.length - 1 // always the latest message, even a huge one
    const left = from - (gap >= 0 && gap < from ? 1 : 0) // the line about the gap is not a message
    return `${left > 0 ? `(${left} earlier message${left === 1 ? ' is' : 's are'} left out to keep this short. \`collective task show ${task.id}\` shows the recent ones.)\n` : ''}${lines.slice(from).join('\n')}`
  }
  /** Has this agent's conversation on this task grown too long to resume? Ten runs, or forty million tokens read (0 runs: never). */
  conversationTooLong(task, name, sessionId) {
    let runs = 0, read = 0
    for (const id of task.runs ?? []) {
      const worker = this.crew.get(id)
      if (!worker || (worker.member ?? worker.actsFor) !== name || worker.sessionId !== sessionId) continue
      runs++; read += (worker.usage?.input ?? 0) + (worker.usage?.cached ?? 0)
    }
    const limit = this.settings.freshAfterRuns ?? 10
    if (limit === 0) return false // turned off
    return runs >= limit || read >= 40e6
  }
  brief(task, member, ownScratch = this.crew.ownScratch === true) {
    const top = !(member.reportsTo && this.agent(member.reportsTo))
    const boss = top ? 'the owner (a person)' : member.reportsTo
    const reports = this.reportsOf(member.name)
    const parent = task.parent && this.tasks.get(task.parent)
    return [
      `You are ${member.name}${member.role ? `, ${member.role},` : ''} an agent in a unit run as a military chain of command. Your commanding officer is ${boss}.`,
      reports.length ? `Under your command: ${reports.map(entry => `${entry.name}${entry.role ? ` (${entry.role})` : ''}`).join(', ')}.` : 'Nobody is under your command.',
      '',
      `Your task is ${task.id}: ${task.title}`,
      task.description || '',
      parent ? `It is a subtask of ${parent.id}: ${parent.title}` : '',
      task.project && this.projects.get(task.project) ? `Project: ${this.projects.get(task.project).name}${this.projects.get(task.project).description ? ` — ${this.projects.get(task.project).description}` : ''}` : '',
      ...this.goalChain(task).map((goal, index) => `${index ? 'which serves the goal' : 'Why this matters — the goal'}: ${goal.title}${goal.description ? ` — ${goal.description}` : ''}`),
      task.copy ? `You work in your own copy of the project: ${task.copy.work} (git branch ${task.copy.branch}). Nobody else sees your files until your work is merged, and you do not see theirs. Stay in this folder, and leave its git set-up as it is: do not run git init, and do not switch branch. Before you stop, save your work with git: \`git add -A && git commit -m "what you did"\`.` : '',
      task.copy && this.leaveOutFor(task)?.length ? `To save room, your copy starts without these folders of the project: ${this.leaveOutFor(task).join(', ')}. They are still in git: read a file with \`git show HEAD:${this.leaveOutFor(task)[0]}/<path>\`, or export only the sub-folder you need into your scratch folder with \`git archive HEAD ${this.leaveOutFor(task)[0]}/<sub-folder> | tar -x -C <scratch>\`. Do not run git sparse-checkout, and never commit a deletion of their files.` : '',
      '',
      'The conversation on this task so far:',
      this.threadText(task) || '(nothing yet)',
      '',
      'Chain of command. These rules are not optional:',
      `- Orders come down one level at a time and reports go up one level at a time. Never skip a level in either direction. You take orders only from ${boss}${top ? '' : ' (and from the owner, who is at the very top)'}.`,
      reports.length ? '- You give orders only to the agents directly under your command. The board refuses an order to anyone else. If the work belongs further down, give it to your own report and let them pass it down.' : '',
      '- Stay in your lane: carry out the order you were given, all of it and nothing else. Do not take over a job that belongs to another agent.',
      '- The order says what is wanted and why. How to do it is yours to decide: use your own judgement and do not come back to ask how.',
      reports.length && task.copy ? '- A subtask you hand out starts from your own copy as it stands at that moment. Work that is still in another report\'s copy is not in it. So when one report is to check or build on another report\'s work: wait until that work is handed in, check it yourself, merge it into your copy only if it is good (collective merge T-n; a merge cannot be undone), and only then hand out the next part. Never merge work that is still being done or that you have not checked.' : '',
      reports.length ? '- You answer for everything done under you. Check what your reports send back before you pass it up. If it is not good enough, comment on their task with what is wrong and it goes back to them.' : '',
      reports.length ? '- Write every order (the --body of a subtask) in this form: MISSION: what must be done, in one sentence. WHY: what it is for. LIMITS: where to work and what not to touch. REPORT BACK: exactly what you want to see when it is done.' : '',
      '- When you stop, your final reply is your report up the chain. Keep it short and factual, in this form: RESULT: done, partly done or not done. DONE: what was actually done and where it is. PROBLEMS: anything that went wrong or is unsure. NEXT: what is needed now, if anything.',
      top ? '- If you cannot carry out an order, say so at once: ask the owner with `collective ask`, or set the task to blocked with the reason.'
        : `- If you cannot carry out an order, say so at once: set the task to blocked with the reason. ${boss} is woken and decides, or passes it up. You do not go to the owner yourself.`,
      top ? [
        '',
        'Writing for the owner. The owner reads your final reply, every `collective ask` question and every blocked note, and decides from them. The owner is not a programmer:',
        '- Use plain everyday language. No code, no file or function names, no jargon and no abbreviations, unless the owner used them first. If a technical thing must be named, say in a few words what it is for.',
        '- Start with what the owner needs to know or decide, in one or two sentences. Then say what it means for them, not how it was done.',
        '- Whenever something is theirs to check or decide, lay out the choices as a short numbered list. For each one say what happens if they pick it and what it costs them in time, money or risk.',
        '- Always say which choice you recommend and why, in one sentence, so the owner can answer with a number or "go with yours".',
        '- Ask one thing at a time. Details for your own agents belong in their orders, not here.',
      ].join('\n') : '',
      '',
      'How to work:',
      '- Do the task. Your final reply is posted on the task as your comment, so make it the result or a clear status.',
      '- Use `collective outcome cannot-do` (or `failed`) only when this run has genuinely found the work cannot be done; never for set-up trouble, and never as a guess.',
      ...(lowDiskWords(this.crew.stateDir).some(line => /memory/.test(line)) ? [] : sideBySide(reports.length)), // not while memory is short
      scratchWords(ownScratch),
      CLEAN_UP,
      ...lowDiskWords(this.crew.stateDir),
      '- These shell commands talk to the task board:',
      '    collective comment "text"                          post a progress note on this task',
      '    collective status done|in_review|blocked --note "why"   say where this task stands when you stop',
      '    collective goals                                   list the goals and projects',
      reports.length ? '    collective task new --to <agent> "title" --body "details"   hand a subtask to one of your reports; you are woken when it finishes' : '',
      reports.some(report => this.stepRange(report).max > 0) ? '        add --hard only for a part that is truly difficult: it then starts on that agent\'s highest permitted step' : '',
      reports.length ? '    collective status done --task T-n                  accept a subtask you handed out, once you have checked it' : '',
      reports.length ? '    collective comment "what is wrong" --task T-n      send a subtask back to the report who did it' : '',
      task.copy && reports.length ? '    collective merge T-n                               bring a finished subtask\'s files into your copy, after you have checked it' : '',
      task.copy ? '    collective bring T-n                               fetch another task\'s saved work into your copy as a branch (never reach into another copy yourself: your tool may stop to ask, and nobody can answer)' : '',
      task.copy ? '    collective bring T-n --merge                       fetch it and merge it into your copy (the board does the git work your tool may not; a clash is left in the files for you to settle)' : '',
      '    collective tasks                                   list the tasks',
      '    collective search "words"                          find earlier tasks and what was said or decided on them',
      top ? '    collective ask "question"                          ask the owner for approval or a decision: plain words, numbered choices, your recommendation' : '',
      reports.length ? '- You have agents under you, so run this as a team, not one step at a time. First split the task into parts. Every part that does not need the result of another part goes out NOW, in this run, each to a different report where you can, so they work at the same time. `collective task new` returns straight away, so call it once per part, one after the other, before you stop. Hold back only a part that truly needs another part\'s result, and say which.' : '',
      reports.length ? '- If one of your reports has agents under it, give it the whole of its area and let it split the work further. Do not do your reports\' work yourself.' : '',
      reports.length ? '- When you are woken because a subtask finished: hand out any part that has now become possible, and if other subtasks are still open, say so and stop again. Finish only when every part is in and you have checked it.' : '',
      reports.length ? '- If you handed out subtasks and are waiting for them, say so and stop. You will be woken with their results.' : '',
      top ? '- If you are stuck or need the owner, set the status to blocked with a note and stop.' : '- If you are stuck, set the status to blocked with a note and stop.',
      '- These commands are the only way to reach the board. If one fails, report the error in your reply and stop; do not look for another way in.',
    ].filter(line => line !== '').join('\n')
  }
  followUp(task, member, seen) {
    return `There is new activity on your task ${task.id} "${task.title}" (now ${task.status.replace('_', ' ')}):\n${this.threadText(task, seen) || '(no new comments; you were asked to continue)'}\n\nContinue. The same crew commands as before are available. Your final reply is posted on the task.`
  }
  runEnded(worker) {
    const task = this.tasks.get(worker.taskId)
    if (!task) return
    const resumePending = this.resumePending?.delete(task.id) === true
    const name = worker.member ?? worker.name
    if (task.activeRun === worker.id) delete task.activeRun
    // did this run add anything to the copy since its last merge? Only then is it "not merged" again
    if (task.copy?.merged && existsSync(task.copy.dir)) { try { saveCopy(task.copy.dir, `${task.id}: work saved when a run ended`); if (!this.allMerged(task)) delete task.copy.merged } catch { delete task.copy.merged } }
    this.cleanBuildOutput(task)
    // a conversation belongs to the tool it was held with: if the task has moved up a step since this run began, it is not kept
    const runner = this.agent(name)
    if (worker.looped) delete task.sessions[name] // a conversation that went round in circles is not taken up again: the next try starts fresh
    else if (worker.sessionId && (!runner || (worker.level ?? 0) === this.levelOf(task, runner))) {
      task.sessions[name] = worker.sessionId
      if (worker.cli) (task.sessionTools ??= {})[name] = worker.cli
    }
    this.applySwitch(name) // if this was its last run going: before anything below can start its next one
    const cost = worker.costUsd ? ` ($${worker.costUsd.toFixed(2)})` : ''
    if (worker.status === 'done') {
      if (worker.result?.trim()) this.note(task, name, 'comment', worker.result, { run: worker.id })
      this.note(task, name, 'run', `finished working${cost}`, { run: worker.id })
      // The agent stopped without saying where the task stands. If a subtask is still being worked on, the agent is
      // woken again when it moves, so leave the task alone. If nothing more is coming, the task must not sit silent.
      const parts = this.children(task.id)
      if (task.status === 'in_progress' && !task.pendingWake && !parts.some(child => this.busy(child))) {
        const stuck = parts.filter(child => child.status === 'blocked').map(child => child.id)
        if (stuck.length) this.setStatus(task, 'blocked', 'board', `${name} stopped while ${stuck.join(', ')} ${stuck.length > 1 ? 'are' : 'is'} still blocked`)
        // A lead's standing mission (a top task whose agent has reports of its own and itself answers to a chief) is not
        // finished because one turn ended: it stays in progress, so it does not land in the owner's inbox looking done.
        // Its parts and its chief wake it again. A one-off boss task with no chief above still moves to review.
        else if (!task.parent && !task.attemptOf && !task.group && !this.groupStartOf(task) && this.reportsOf(name).length && this.agent(this.agent(name)?.reportsTo)) { task.waiting = `${name} finished a turn and is waiting for its next order or for its parts to come back.`; this.note(task, 'board', 'event', `${name} finished a turn without setting a status; its mission stays in progress`) }
        else this.setStatus(task, 'in_review', 'board', `${name} stopped without setting a status`)
      }
    } else if (worker.status === 'stopped') {
      this.note(task, name, 'run', `was stopped${cost}`, { run: worker.id })
      if (worker.stopWhy) {
        // stopped by the watchdog, not by a person: the task is stuck and whoever handed it out should know
        delete task.tellLater
        if (!CLOSED.has(task.status)) { if (task.status === 'blocked') this.tell(task, 'board'); else this.setStatus(task, 'blocked', 'board', `${name}'s run was stopped because ${worker.stopWhy}. Comment on the task to let it try again.`) }
      } else if (!CLOSED.has(task.status) && !this.closed && !resumePending) {
        // Stopped by a budget: the task waits, says why, and goes on by itself when the budget is raised.
        // Stopped by a person: the task is marked stuck and its boss's task gets the note, so nobody waits for it for
        // ever. But nobody is started because of it: a stop is a brake, and must never set another agent going.
        if (!(task.waiting && /so its run was stopped$/.test(task.waiting))) {
          delete task.tellLater
          this.noWake = true
          try { if (task.status === 'blocked') this.tell(task, 'board'); else this.setStatus(task, 'blocked', 'board', `${name}'s run was stopped. Comment on the task to let it carry on.`) } finally { this.noWake = false }
        }
      } else if (CLOSED.has(task.status) && task.tellLater) {
        // It had closed its own task before its run was stopped. Its boss still gets the news, but is not woken by it:
        // a stop is a brake, and must never set another agent going (Stop everything would be followed by a new run).
        delete task.tellLater
        this.noWake = true
        try { this.tell(task, name) } finally { this.noWake = false }
      }
    } else {
      const events = this.crew.eventsOf(worker.id)
      const reason = whyFailed(events)
      const tail = events.slice(-6).map(event => keepImportant(String(event.text ?? ''), 300)).join('\n')
      this.note(task, name, 'run', `run failed${cost}: ${lowerFirst(reason.words)}\n${tail}`, { run: worker.id })
      delete task.sessions[name] // start fresh next time rather than resume a broken session
      // Ordinary failures provide no capability outcome. In particular, an unrecognised error is not evidence of one.
      if (!CLOSED.has(task.status)) {
        task.failed = { why: reason.why, words: reason.words, run: worker.id }
        if (same(name, task.assignee)) {
          const setup = ['disk', 'sign-in', 'limit', 'session', 'not-found', 'model', 'connection'].includes(reason.why) || this.setupCause(task)
          this.skipEscalation(task, 'failed', setup
            ? `Nothing moved because this was a set-up problem${reason.why ? ` (${reason.why})` : ''}.`
            : 'A capability outcome is unavailable from this ordinary run; only an explicit structured outcome can count.', { run: worker.id })
        }
        // the page offers Try again; only two explicit capability outcomes may earn an automatic move
        this.setStatus(task, 'blocked', 'board', `${name}'s run failed: ${lowerFirst(reason.words)}`)
      }
    }
    // Apply an earned automatic move after the old run has finished, but before anything waiting can wake the next one.
    const escalated = !CLOSED.has(task.status) && this.settleEscalation(task)
    if (escalated) task.pendingWake = true
    // something came in during the run. After a run that ended by itself the agent is woken with it; after a stop
    // it is not, unless confirmed resume explicitly released the task while its old run was still ending. Otherwise
    // the mark must not stay behind: the task would look busy for ever to whoever waits for it.
    const awaitingAnswer = task.pendingWake && !escalated && !resumePending && this.waitingOnQuestion(task)
    const again = task.pendingWake && !awaitingAnswer && (worker.status !== 'stopped' || resumePending) && (escalated || !(worker.status !== 'done' && task.status === 'blocked'))
    delete task.pendingWake
    // It said where the task stands during the run; now that is passed on. But not while the agent is about to
    // start again on what came in: its boss would be told "ready" and find it still working, with nobody to tell
    // it again afterwards. Then the news waits for the end of that next run.
    if (task.tellLater && !again) this.tell(task, name)
    this.save()
    if (again) {
      this.wake(task)
      if (task.tellLater && !(task.activeRun && this.crew.get(task.activeRun)?.status === 'running')) { this.tell(task, name); this.save() } // it could not start after all
    }
    this.attemptRunEnded(task)
  }

  // ---- approvals: an agent asks the owner something and waits for the answer
  ask({ by, taskId, text, root }) {
    if (!String(text ?? '').trim()) throw new Error('Ask a question')
    const approval = { id: `A-${this.approvals.size + 1}`, by, taskId, text: clip(text, 8000), status: 'pending', askedAt: now(), root }
    this.approvals.set(approval.id, approval)
    if (taskId && this.tasks.has(taskId)) this.note(this.tasks.get(taskId), by, 'ask', text, { approval: approval.id })
    this.save()
    try { this.needsOwner?.('ask', `${by} has a question for you: ${clip(String(text).replace(/\s+/g, ' '), 200)}`, taskId) } catch (error) { this.crew.log(`notify: ${error}`) }
    return approval
  }
  decide(id, { approved, note }) {
    const approval = this.approvals.get(id)
    if (!approval) throw new Error(`No request ${id}`)
    if (approval.status !== 'pending') throw new Error('That was already answered')
    if (approved !== true && approved !== false) throw new Error('Say yes or no: approved must be true or false')
    approval.status = approved ? 'approved' : 'denied'; approval.note = clip(note ?? '', 8000); approval.answeredAt = now()
    const task = approval.taskId && this.tasks.get(approval.taskId)
    const waited = [...this.waiters].filter(waiter => waiter.id === id)
    for (const waiter of waited) waiter.wake()
    if (task) {
      const ownerStopped = Boolean(task.stoppedByOwner)
      this.release(task, 'you') // the owner's answer is the owner's word on it: an earlier stop is lifted
      this.note(task, 'you', 'answer', `${approved ? 'Approved' : 'Denied'}${approval.note ? `: ${approval.note}` : ''} (answer to ${approval.by}: "${clip(approval.text, 200)}")`)
      if (!waited.length || !this.runningNow(task)) {
        // A waiter can outlive a stopped run, so only a live run proves the answer already has somewhere to go. A task
        // the owner stopped is sent back to work, as a comment sends it: the result then moves it on and tells its boss.
        if (ownerStopped && task.status === 'blocked' && task.assignee) this.sendBack(task, 'you', 'sent back by your answer')
        this.wake(task, { owner: true })
        this.sendBackWaits(task)
      }
    }
    this.save()
    return approval
  }
  queenAnswer(id, { approved, note }) {
    const approval = this.approvals.get(id)
    if (!approval) throw new Error(`No request ${id}`)
    if (approval.status !== 'pending') throw new Error('That was already answered')
    if (approved !== true && approved !== false) throw new Error('Say yes or no: approved must be true or false')
    approval.status = approved ? 'approved' : 'denied'; approval.note = clip(note ?? '', 8000); approval.answeredAt = now()
    const task = approval.taskId && this.tasks.get(approval.taskId)
    const waited = [...this.waiters].filter(waiter => waiter.id === id)
    for (const waiter of waited) waiter.wake()
    if (task) {
      this.note(task, 'the Queen', 'answer', `${approved ? 'Approved' : 'Denied'}${approval.note ? `: ${approval.note}` : ''} (answer to ${approval.by}: "${clip(approval.text, 200)}")`)
      if ((!waited.length || !this.runningNow(task)) && !task.stoppedByOwner) {
        this.wake(task, { force: true })
        this.sendBackWaits(task)
      }
    }
    this.save()
    return approval
  }
  waitApproval(id, timeoutMs) {
    return new Promise(resolve => {
      const approval = this.approvals.get(id)
      if (!approval || approval.status !== 'pending') { resolve(approval); return }
      const waiter = { id, wake: () => { clearTimeout(timer); this.waiters.delete(waiter); resolve(approval) } }
      const timer = setTimeout(waiter.wake, timeoutMs)
      this.waiters.add(waiter)
    })
  }

  // ---- several attempts, keep one: one starting task (unassigned, holds no work) and 2 to 4 ordinary top-level tasks,
  // one per agent, each in its own copy. Nothing here picks, ranks or merges by itself: only the owner keeps one.
  /** Validate everything first, then make the starting task and its attempts through the ordinary create and wake. */
  createAttempts({ title, description, assignee, parent, by, goal, project, hard, attempts, attemptKey }) {
    if (by !== 'you') throw new Error('Only the owner can give one task to several agents, from the Collective page.')
    const key = attemptKey === undefined || attemptKey === null ? '' : String(attemptKey).trim().slice(0, 200)
    // a repeated press of the same submission: the same group, nothing new. The key belongs to what was first sent with it.
    const submitted = JSON.stringify([String(title ?? '').trim(), String(description ?? '').trim(), assignee || '', parent || '', goal || '', project || '', Boolean(hard),
      Array.isArray(attempts) ? attempts.map(name => String(name ?? '').trim().toLowerCase()) : attempts ?? null])
    if (key) {
      const known = this.list().find(task => task.group?.key === key)
      if (known && known.group.submitted && known.group.submitted !== submitted) throw new Error(`This Start was already used for "${known.title}", with other details, so nothing new was made. Check the details and press Start again.`)
      if (known) return known
    }
    if (!String(title ?? '').trim()) throw new Error('A task needs a title')
    if (assignee) throw new Error('Leave the agent empty when you give a task to several agents: tick the agents instead.')
    if (parent) throw new Error('Several attempts are made only for a new task of your own, not for a part of another task.')
    if (!Array.isArray(attempts)) throw new Error('Choose two to four agents to try this.')
    if (attempts.length < 2) throw new Error('Choose at least two agents to try this. For one agent, give the task in the usual way.')
    if (attempts.length > 4) throw new Error('Choose at most four agents. Every attempt is a separate run, so each extra one costs more and works this computer harder.')
    const members = []
    for (const name of attempts) {
      const member = this.agent(String(name ?? '').trim())
      if (!member) throw new Error(`Nobody called ${String(name ?? '').trim() || '(no name)'} is on the team.`)
      if (members.includes(member)) throw new Error(`${member.name} is chosen twice. Each agent makes one attempt, so choose different agents.`)
      members.push(member)
    }
    if (goal && !this.goals.has(goal)) throw new Error(`No goal ${goal}`)
    const place = project ? this.projects.get(project) : undefined
    if (!project) throw new Error('Several attempts need a project, so that every attempt can work in its own copy of the project folder. Choose a project.')
    if (!place) throw new Error(`No project ${project}`)
    if (!place.isolate) throw new Error(`${place.name} works in one shared folder, so the attempts would overwrite each other. Turn on "own copy per task" for that project first.`)
    const repo = place.cwd && repoOf(place.cwd)
    if (!repo) throw new Error(`${place.name} has no project folder that is a git repository, so the attempts cannot each get their own copy. Give the project such a folder first.`)
    try { headOf(repo) } catch { throw new Error(`${place.name}'s folder has nothing saved in git yet, so there is nothing to copy. Make a first commit there, then try again.`) }
    const start = this.create({ title, description, by, goal, project, hard })
    start.group = { attempts: [], key: key || undefined, submitted: key ? submitted : undefined, starting: true }
    try {
      const made = members.map(member => this.create({ title, description, assignee: member.name, by, goal, project, hard }, { attemptOf: start.id, hold: true }))
      // Every copy is made before any run starts, so a copy that cannot be made never leaves the others already
      // under way: that attempt ends at once as not started, with the reason, and the rest start together.
      for (const task of made) {
        try { this.copyFor(task) } catch (error) {
          this.crew.log(`${task.id}: its copy could not be made: ${error.message ?? error}`)
          task.waiting = COPY_FAILED; task.copyFailed = true
          this.note(task, 'board', 'event', COPY_FAILED)
        }
      }
      for (const task of made) if (!task.copyFailed) this.wake(task)
    } finally { delete start.group.starting }
    this.note(start, 'board', 'event', `given to ${members.length} agents at once, each in its own copy: ${start.group.attempts.map(id => `${id} (${this.tasks.get(id)?.assignee})`).join(', ')}. The project stays unchanged until you keep one.`)
    this.setStatus(start, 'in_progress', 'board')
    this.checkGroup(start)
    this.save()
    return start
  }
  /** Is a run going on this task right now? */
  runningNow(task) { return Boolean(task.activeRun) && this.crew.get(task.activeRun)?.status === 'running' }
  /**
   * One attempt in plain states: waiting, working, finished, failed, stopped, not_started or cancelled. An attempt
   * that is not handed in and has nothing working anywhere in its tree (no run, no place in the queue, no part at work)
   * has ended: not_started when it never ran (its agent is paused, has nothing to run on, or its copy could not be
   * made), stopped when it ran and then stopped without handing in (a budget, a restart of DSH).
   */
  attemptState(task) {
    if (task.status === 'cancelled') return 'cancelled'
    if (this.runningNow(task)) return 'working'
    if (task.status === 'in_review' || task.status === 'done') return 'finished'
    if (task.status === 'blocked') {
      const last = this.crew.get(task.runs.at(-1))
      return task.failed || last?.status === 'failed' ? 'failed' : 'stopped'
    }
    if (this.treeWorking(task)) return 'waiting'
    return task.runs.length ? 'stopped' : 'not_started'
  }
  /**
   * Is this task one of the attempts of a group whose attempts have all ended and that now waits for the owner to decide?
   * Only the attempts themselves are held: a part added beneath one is new work and runs as usual.
   */
  waitsForOwner(task) {
    if (!task.attemptOf) return false
    const start = this.groupStartOf(task)
    if (!start || start.group.closed) return false
    // cut off or stopped by a budget: saved on the attempt itself, lifted only by a person's word on it (see release)
    if (task.ownerHold) return true
    return Boolean(!start.group.starting && !start.group.keeping && start.status === 'in_review' && this.groupState(start) !== 'running')
  }
  /** Has this attempt ended, with nothing more coming from it or from anything below it? */
  attemptEnded(task) { return !this.treeWorking(task) && !['working', 'waiting'].includes(this.attemptState(task)) }
  /** Can this attempt's work be kept: handed in, with its own copy still there? */
  keepable(task) { return this.attemptState(task) === 'finished' && Boolean(task.copy) && existsSync(task.copy.dir) && !task.copy.merged }
  attemptsOf(start) {
    const ids = Array.isArray(start.group?.attempts) ? start.group.attempts : []
    return ids.map(id => this.tasks.get(id)).filter(Boolean)
  }
  /** running, ended (all ended, one can be kept), none_finished, kept or dropped. */
  groupState(start) {
    if (start.group.closed) return start.group.closed
    const attempts = this.attemptsOf(start)
    if (start.group.starting || start.group.keeping || attempts.some(task => !this.attemptEnded(task))) return 'running'
    return attempts.some(task => this.keepable(task)) ? 'ended' : 'none_finished'
  }
  /** The starting task needs the owner once every attempt has ended, and not before. It is the group's one owner item. */
  checkGroup(start) {
    if (!start?.group || start.group.closed || start.group.starting || start.group.keeping) return
    const state = this.groupState(start)
    if (state !== 'running' && start.status !== 'in_review') {
      this.holdAttempts(start)
      this.setStatus(start, 'in_review', 'board', state === 'ended' ? 'every attempt has ended. Compare them and keep the one you want.' : this.noneKeptWords(start))
    } else if (state === 'running' && start.status === 'in_review') this.setStatus(start, 'in_progress', 'board', 'an attempt is being worked on again')
  }
  /**
   * The group now waits for the owner: every attempt in it waits too, each with its own hold saved on it, so that
   * when the owner restarts one (the group is running again) nothing but a person's word on another starts that one.
   */
  holdAttempts(start) { for (const task of this.attemptsOf(start)) task.ownerHold = true }
  /** A run of an attempt (or of a part under it) ended: the group may now be ready, or a settled group may tidy up. */
  attemptRunEnded(task) {
    const top = this.topOf(task)
    const start = top.attemptOf && this.tasks.get(top.attemptOf)
    if (!start?.group) return
    if (!start.group.closed) { this.checkGroup(start); return }
    if (top.id !== start.group.kept) this.tidyCopy(top)
  }
  /** Settled groups: any copy of an attempt that was not kept and is still there goes, the safe way. */
  tidyGroups() {
    for (const start of this.tasks.values()) {
      if (!start.group?.closed) continue
      for (const task of this.attemptsOf(start)) if (task.id !== start.group.kept) this.tidyCopy(task)
    }
  }
  async tidyGroupsAsync() {
    for (const start of [...this.tasks.values()]) {
      if (this.closed) return
      if (!start.group?.closed) continue
      for (const task of this.attemptsOf(start)) {
        if (task.id === start.group.kept) continue
        try { await this.tidyCopyAsync(task) } catch (error) { this.crew.log(`${task.id}: kept its copy: ${gitWhy(error)}`) } // the other attempts still get their turn
      }
    }
  }
  /**
   * tidyCopy for the async tidy: the same steps and the same words, with everything else given its turn after each copy.
   * A copy git has locked is not touched: `copyLeft` names the lock file, and the tidy goes on to the next copy.
   */
  async tidyCopyAsync(task) {
    if (this.closed) return false
    for (const part of this.children(task.id)) if (!await this.tidyCopyAsync(part)) { if (part.copyLeft && task.copyLeft !== part.copyLeft) task.copyLeft = part.copyLeft; return false }
    const copy = task.copy
    if (!copy || !existsSync(copy.dir)) { delete task.copyLeft; return true }
    if (this.runningNow(task)) return false
    try {
      try {
        if (isLocked(copy.dir)) throw new Error(lockWords(lockFile(copy.dir)))
        await parkCopyAsync({ copy, message: `${task.id}: work saved when its copy was removed` })
        await carryBranchesAsync(copy, this.below(task).map(part => part.copy?.branch).filter(Boolean))
        // The last look, with nothing waited for between it and the removal. Other work went on meanwhile: a copy
        // somebody is in again, or that holds more than its branch does, waits for the next tidy; a stopped board removes nothing.
        if (!await storedHeadAsync(copy) || this.closed || task.copy !== copy || isLocked(copy.dir) || this.runningNow(task) || this.children(task.id).some(part => part.copy && existsSync(part.copy.dir))) return false
      } catch (error) {
        const raw = String(error?.stderr || error?.message || error)
        const why = LOCKED.test(raw) ? COPY_LOCKED : /refusing to fetch|checked out|used by worktree/i.test(raw) ? COPY_OPEN : 'Its work could not be saved safely in the project folder, so its copy was kept. Nothing is lost. The Collective will try again later.'
        if (task.copyLeft !== why) { task.copyLeft = why; this.crew.log(`${task.id}: kept its copy: ${gitWhy(error)}`); this.note(task, 'board', 'event', `its copy of the project could not be removed. ${why}`) }
        return false
      }
      try { dropCopy(copy) } catch (error) {
        const why = 'Its work is saved separately in the project folder, but the folder of its copy could not be deleted. Nothing is lost. The Collective will try again later.'
        if (task.copyLeft !== why) { task.copyLeft = why; this.crew.log(`${task.id}: ${error.message ?? error}`); this.note(task, 'board', 'event', `its copy of the project could not be removed. ${why}`) }
        return false
      }
      delete task.copyLeft
      this.note(task, 'board', 'event', 'its copy of the project was removed. Its work is saved separately in the project folder and was not added to your project, so nothing is lost.')
      return true
    } finally { await turn() }
  }
  /**
   * Remove an unkept attempt's copy without losing anything: its work (and that of every part below it) is first
   * saved in the project, set aside and not merged. Left alone while anything in it is still running, or when saving
   * fails: then `copyLeft` says why in plain words (said once, not again at every tidy-up) and false is returned.
   */
  tidyCopy(task) {
    for (const part of this.children(task.id)) if (!this.tidyCopy(part)) { if (part.copyLeft && task.copyLeft !== part.copyLeft) task.copyLeft = part.copyLeft; return false }
    const copy = task.copy
    if (!copy || !existsSync(copy.dir)) { delete task.copyLeft; return true }
    if (this.runningNow(task)) return false
    try {
      parkCopy({ copy, message: `${task.id}: work saved when its copy was removed` })
      carryBranches(copy, this.below(task).map(part => part.copy?.branch).filter(Boolean))
    } catch (error) {
      const raw = String(error?.stderr || error?.message || error)
      const why = /refusing to fetch|checked out|used by worktree/i.test(raw) ? COPY_OPEN : 'Its work could not be saved safely in the project folder, so its copy was kept. Nothing is lost. The Collective will try again later.'
      if (task.copyLeft !== why) { task.copyLeft = why; this.crew.log(`${task.id}: kept its copy: ${raw.trim().split('\n').slice(-2).join(' ')}`); this.note(task, 'board', 'event', `its copy of the project could not be removed. ${why}`) }
      return false
    }
    try { dropCopy(copy) } catch (error) {
      const why = 'Its work is saved separately in the project folder, but the folder of its copy could not be deleted. Nothing is lost. The Collective will try again later.'
      if (task.copyLeft !== why) { task.copyLeft = why; this.crew.log(`${task.id}: ${error.message ?? error}`); this.note(task, 'board', 'event', `its copy of the project could not be removed. ${why}`) }
      return false
    }
    delete task.copyLeft
    this.note(task, 'board', 'event', 'its copy of the project was removed. Its work is saved separately in the project folder and was not added to your project, so nothing is lost.')
    return true
  }
  /** The starting task of a group, or a plain refusal. */
  groupOf(id) {
    const start = this.get(id)
    if (start.group) this.repairGroupRecord(start)
    if (!start.group) throw new Error(start.attemptOf ? `${start.id} is one attempt. Open ${start.attemptOf} to compare and settle all of them.` : `${start.id} was not given to several agents.`)
    return start
  }
  /** The starting task of the settled group this task is an attempt of (or a part under one), or undefined. */
  settledStart(task) { const start = this.groupStartOf(task); return start?.group.closed ? start : undefined }
  settledAttemptWords(task, start) {
    return `${task.id} ${task.attemptOf ? 'is one of the attempts' : 'is part of one of the attempts'} at ${start.id}. You have already kept one or dropped them all, so it cannot be reopened or started again. Create a new task to do more work.`
  }
  settledWords(start) {
    if (start.group.closed === 'kept') { const kept = this.tasks.get(start.group.kept); return `You already kept ${start.group.kept}${kept?.assignee ? ` (${kept.assignee})` : ''} for ${start.id}. That choice is made and cannot be made again.` }
    return `All attempts at ${start.id} were dropped. There is nothing left to stop, drop or keep.`
  }
  /**
   * The owner's stop for one task: its run is stopped, its place in the queue and any wake are cleared, and nothing
   * (a part moving, a free place) starts it again until a person says something on it.
   */
  holdForOwner(task, why, emergency = false) {
    this.dropGathered(task)
    // A closed task whose run is still going (its agent closed it in the middle of the run): the run is stopped,
    // and the task itself is left exactly as it is, neither reopened nor marked.
    if (CLOSED.has(task.status)) {
      if (!this.runningNow(task)) return false
      try { this.crew.stop(task.activeRun) } catch { /* already over */ }
      return true
    }
    const busy = this.runningNow(task) || task.queued || task.pendingWake || this.treeWorking(task)
    task.stoppedByOwner = true
    if (emergency) task.emergency = true
    delete task.queued; delete task.pendingWake
    if (this.runningNow(task)) { try { this.crew.stop(task.activeRun) } catch { /* already over */ } return true } // its run ending marks it stopped
    if (busy && (task.status === 'todo' || task.status === 'in_progress')) {
      delete task.waiting
      this.noWake = true
      try { this.setStatus(task, 'blocked', 'you', why) } finally { this.noWake = false }
    }
    return busy
  }
  /** A task already closed whose run is still going: that run is stopped, nothing else (cancelling stops the open ones). */
  stopClosedRun(task) { if (CLOSED.has(task.status) && this.runningNow(task)) { try { this.crew.stop(task.activeRun) } catch { /* already over */ } } }
  /** Stop every attempt that is still running or waiting to start, and everything below them. Nothing is merged or removed. */
  stopAttempts(id, by = 'you', { emergency = false } = {}) {
    if (by !== 'you') throw new Error('Only the owner can stop the attempts, from the Collective page.')
    const start = this.groupOf(id)
    if (start.group.closed) throw new Error(this.settledWords(start))
    // Parts under an attempt are started by the board, not by the attempt's run, so every one is stopped itself.
    // Deepest first: a part's stop never wakes the attempt above it.
    for (const task of this.attemptsOf(start)) for (const part of this.treeOf(task).reverse()) this.holdForOwner(part, 'stopped by you with all attempts. Comment on the task to let it carry on.', emergency)
    this.note(start, 'you', 'event', 'stopped all attempts that were still going. Nothing was merged or removed.')
    this.checkGroup(start)
    this.save()
    return start
  }
  /** Stop and cancel every attempt, remove their copies the safe way and close the starting task. The project is not touched. */
  dropAttempts(id, by = 'you') {
    if (by !== 'you') throw new Error('Only the owner can drop the attempts, from the Collective page.')
    const start = this.groupOf(id)
    if (start.group.closed) throw new Error(this.settledWords(start))
    start.group.closed = 'dropped'; start.group.closedAt = now()
    // on disk before any copy goes: a restart must find the choice, or it would not know the copies were meant to go
    try { this.saveNowStrict() } catch (error) { delete start.group.closed; delete start.group.closedAt; throw error }
    this.finishDrop(start)
    return start
  }
  /** The part of Drop after the choice is recorded: every attempt is cancelled and its copy goes. Safe to run again. */
  finishDrop(start) {
    for (const task of this.attemptsOf(start)) {
      for (const part of this.treeOf(task).reverse()) { part.stoppedByOwner = true; delete part.queued; delete part.pendingWake; this.stopClosedRun(part) }
      // every open task in its tree is closed, whatever the attempt's own status was; stops their runs
      for (const part of this.treeOf(task)) if (part === task ? part.status !== 'cancelled' : !CLOSED.has(part.status)) this.setStatus(part, 'cancelled', 'you', `dropped with all attempts at ${start.id}`)
      this.tidyCopy(task) // a run still stopping is tidied when it has ended
    }
    this.setStatus(start, 'cancelled', 'you', `you dropped all attempts. Nothing was put into the project.${this.copiesWords(start)}`)
    this.saveNow()
  }
  /**
   * The owner keeps one finished attempt, once every attempt and everything below them has ended. Its work is merged
   * first, with the ordinary merge; if that is refused or clashes, nothing else changes. Only then the others are
   * cancelled and their copies go. A mark is written to disk before the merge, so a Keep that DSH stops half-way is
   * finished (or undone) at the next start from what the project itself holds.
   */
  keepAttempt(id, attemptId, by = 'you') {
    if (by !== 'you') throw new Error('Only the owner can keep an attempt, from the Collective page.')
    const start = this.groupOf(id)
    if (start.group.closed) throw new Error(this.settledWords(start))
    const wanted = String(attemptId ?? '').trim().toUpperCase()
    if (!wanted) throw new Error('Say which attempt to keep.')
    if (!start.group.attempts.includes(wanted)) throw new Error(`${wanted} is not one of the attempts at ${start.id}.`)
    const attempts = this.attemptsOf(start)
    const going = attempts.filter(task => !this.attemptEnded(task))
    if (going.length) throw new Error(`Some work is still going: ${going.map(task => `${task.id} (${task.assignee})`).join(', ')}. Wait for every attempt and all work given to its team to finish, or press Stop all attempts first, then keep one.`)
    const chosen = this.tasks.get(wanted)
    const state = this.attemptState(chosen)
    if (state !== 'finished') throw new Error(`${chosen.id} (${chosen.assignee}) did not finish its work (it ${state === 'waiting' || state === 'not_started' ? 'never started' : state === 'failed' ? 'failed' : state === 'stopped' ? 'was stopped' : 'was cancelled'}), so it cannot be kept. Choose an attempt that finished.`)
    const unfinished = this.below(chosen).filter(part => !CLOSED.has(part.status) || (part.status === 'done' && part.copy && !part.copy.merged))
    if (unfinished.length) throw new Error(`${chosen.id} (${chosen.assignee}) cannot be kept yet: work given to its team is not in it yet: ${unfinished.map(part => `${part.id} (${part.assignee ?? 'nobody'}, ${CLOSED.has(part.status) ? 'not merged' : part.status.replace('_', ' ')})`).join(', ')}. Merge each of these into the work above it, or cancel it, then press Keep this one again. Nothing was changed.`)
    if (!this.keepable(chosen)) this.restoreCopies(start) // an older version may have removed its copy: made again from its saved work first
    if (!this.keepable(chosen)) throw new Error(`${chosen.id}'s own copy is no longer there, so its work cannot be brought into the project.`)
    start.group.keeping = chosen.id
    try { this.saveNowStrict() } catch (error) { delete start.group.keeping; throw error } // no merge without the mark on disk
    try { this.merge(chosen.id, 'you', { keep: true }) } // throws the ordinary refusal or clash words: nothing below has happened yet
    catch (error) {
      delete start.group.keeping
      this.saveNow()
      if (/refusing to fetch|checked out|used by worktree/i.test(String(error?.message ?? error))) throw new Error(`${chosen.id}'s work cannot be brought into the project right now because another folder is still using it. Stop using this attempt's work there, then press Keep this one again. Nothing was changed.`)
      throw error
    }
    this.finishKeep(start, chosen)
    return start
  }
  /**
   * The part of Keep after its merge: the choice is recorded, the others are cancelled and their copies go. Safe to
   * run again on a Keep already recorded (see finishSettled): it never merges or brings anything in.
   */
  finishKeep(start, chosen) {
    if (start.group.closed !== 'kept') {
      const before = { ...start.group }
      start.group.closed = 'kept'; start.group.kept = chosen.id; start.group.closedAt = now(); delete start.group.keeping
      // on disk before the other copies go; if not, the group is as it was (still being kept), and a restart finishes it
      try { this.saveNowStrict() } catch (error) { for (const key of Object.keys(start.group)) delete start.group[key]; Object.assign(start.group, before); throw error }
    }
    this.setStatus(chosen, 'done', 'you', `kept by you out of the attempts at ${start.id}`)
    for (const task of this.attemptsOf(start)) {
      if (task === chosen) continue
      for (const part of this.treeOf(task).reverse()) { part.stoppedByOwner = true; delete part.queued; delete part.pendingWake; this.stopClosedRun(part) }
      for (const part of this.treeOf(task)) if (part === task ? part.status !== 'cancelled' : !CLOSED.has(part.status)) this.setStatus(part, 'cancelled', 'you', `not kept: you kept ${chosen.id} (${chosen.assignee}) instead`)
      this.tidyCopy(task)
    }
    this.setStatus(start, 'done', 'you', `you kept ${chosen.id} (${chosen.assignee}). Its work is in the project; the other attempts were cancelled.${this.copiesWords(start)}`)
    this.saveNow()
  }
  /** At start: a Keep that DSH stopped in the middle of. Finished when its work is already in the project, undone otherwise. */
  finishInterruptedKeep(start) {
    const chosen = this.tasks.get(start.group.keeping)
    let merged = false
    if (chosen?.copy) {
      try { execFileSync('git', ['-C', chosen.copy.into, 'merge-base', '--is-ancestor', `refs/heads/${chosen.copy.branch}`, 'HEAD'], { stdio: 'ignore' }); merged = true } catch { merged = false }
    }
    if (!merged || !chosen) {
      const named = start.group.keeping
      delete start.group.keeping
      this.note(start, 'board', 'event', `DSH stopped while you were keeping ${named}, before its work went into the project. Nothing was changed: you can keep one again.`)
      this.saveNow()
      return
    }
    if (existsSync(chosen.copy.dir)) { try { chosen.copy.merged = headOf(chosen.copy.into); chosen.copy.mergedHead = headOf(chosen.copy.dir) } catch { /* left as it is */ } }
    this.note(start, 'board', 'event', `DSH stopped while you were keeping ${chosen.id}, after its work went into the project. The Collective has finished keeping that attempt.`)
    this.finishKeep(start, chosen)
  }
  /** Is a settled group not finished yet: recorded as kept or dropped, but some status was never set? */
  settledUnfinished(start) {
    const closed = start.group.closed, final = closed === 'kept' ? 'done' : 'cancelled'
    if (start.status !== final) return true
    if (closed === 'kept' && this.tasks.get(start.group.kept)?.status !== 'done') return true
    return this.attemptsOf(start).some(task => !CLOSED.has(task.status))
  }
  /**
   * At start: a Keep or Drop that DSH stopped after it was recorded and before every status was set. It is finished
   * the same way it would have been, by finishKeep or finishDrop; a group that is already finished is left alone.
   */
  finishSettled(start) {
    if (!this.settledUnfinished(start)) return
    if (start.group.closed === 'kept') {
      const chosen = this.tasks.get(start.group.kept)
      if (!chosen) return
      this.note(start, 'board', 'event', `DSH stopped while you were keeping ${chosen.id}, after its work went into the project. The Collective has finished keeping that attempt.`)
      this.finishKeep(start, chosen)
    } else if (start.group.closed === 'dropped') {
      this.note(start, 'board', 'event', 'DSH stopped while you were dropping all attempts. The Collective has finished dropping them. Nothing was put into the project.')
      this.finishDrop(start)
    }
  }
  /** What became of the unkept attempts' copies, in plain words, from what really happened to each. Starts with a space. */
  copiesWords(start) {
    const unkept = this.attemptsOf(start).filter(task => task.id !== start.group.kept && task.copy)
    const left = unkept.filter(task => existsSync(task.copy.dir))
    if (!left.length) return unkept.length ? ' Their copies were removed. Their work is saved separately in the project folder and was not added to your project.' : ''
    const stuck = left.filter(task => task.copyLeft), stopping = left.filter(task => !task.copyLeft)
    const name = task => `${task.id} (${task.assignee})`
    return `${stuck.map(task => ` The copy of ${name(task)} could not be removed: ${task.copyLeft}`).join('')}${stopping.length ? ` The ${stopping.length === 1 ? 'copy' : 'copies'} of ${stopping.map(name).join(' and ')} will be removed when ${stopping.length === 1 ? 'its run has' : 'their runs have'} stopped.` : ''} No work is lost.`
  }
  /**
   * The owner's stop for everything at once. First every open group, through its own Stop, so a queued attempt cannot
   * take the place a stopped run frees; then every other task waiting for a place or about to start again; then every
   * run still going. Nothing is merged or removed.
   */
  stopEverything(by = 'you') {
    if (by !== 'you') throw new Error('Only the owner can stop everything, from the Collective page.')
    const groups = []
    // counted before anything is stopped: what is waiting to start (not what is already running) is what is held
    const stopped = this.crew.running().length
    // also what waits only for a spending limit, a pause or "Runs on": raising the limit, a settings save or a resume
    // would otherwise start it, and the owner asked for everything to stop
    const limited = task => !task.stoppedByOwner && !task.queued && !task.pendingWake && Boolean(task.assignee) && LIMITED.test(String(task.waiting ?? ''))
    const waiting = this.list().filter(task => !CLOSED.has(task.status) && !this.runningNow(task) && (task.queued || task.pendingWake || limited(task) || this.making?.has(task.id)))
    for (const start of this.list()) {
      if (!start.group || start.group.closed || this.groupState(start) !== 'running') continue
      try { this.stopAttempts(start.id, 'you', { emergency: true }); groups.push(start.id) } catch (error) { this.crew.log(`${start.id}: ${error.message ?? error}`) }
    }
    for (const task of this.list()) if (!CLOSED.has(task.status) && (task.queued || task.pendingWake)) this.holdForOwner(task, 'stopped by you with everything else. Comment on the task to let it carry on.', true)
    for (const task of waiting) if (!CLOSED.has(task.status) && !task.stoppedByOwner) this.holdForOwner(task, 'stopped by you with everything else. Comment on the task to let it carry on.', true)
    const held = waiting.map(task => task.id) // each was held, through its group or just above
    // its run ending wakes nobody, and a part moving does not start it; a closed task is only stopped, never marked
    for (const task of this.list()) if (this.runningNow(task) && !CLOSED.has(task.status)) { task.stoppedByOwner = true; task.emergency = true }
    // no wake that was gathering hand-ins fires after the stop
    for (const [id, timer] of this.gathering ?? []) { clearTimeout(timer); delete this.tasks.get(id)?.gatherWakeAt }
    this.gathering?.clear()
    this.crew.stopAll()
    this.saveNow()
    const runs = `${stopped} run${stopped === 1 ? '' : 's'}`, kept = `${held.length} task${held.length === 1 ? '' : 's'}`
    const words = stopped || held.length ? `${stopped ? `Stopped ${runs}${held.length ? ` and kept ${kept} from starting` : ''}` : `Kept ${kept} from starting`}. Nothing was added to your project or removed. Comment on a task to let it carry on.` : 'Nothing was running or waiting to start.'
    return { stopped, held, groups, words }
  }

  resumeCount() {
    const open = this.list().filter(task => !CLOSED.has(task.status))
    const heldTasks = open.filter(task => task.emergency === true)
    const held = heldTasks.length
    const paused = open.filter(task => {
      const member = this.agent(task.assignee)
      return task.emergency !== true && !task.stoppedByOwner && !task.ownerHold && String(task.waiting ?? '').endsWith('is paused') && member?.paused === true && member?.pausedWhy === 'by you'
    }).length
    return { held, paused, eligible: held + paused }
  }

  queuedWouldStart(task) {
    const member = this.agent(task.assignee)
    if (!member?.cli || task.ownerHold || this.runningNow(task) || this.waitsForOwner(task) || this.settledStart(task)) return false
    if (member.paused && !['by you', 'budget'].includes(member.pausedWhy)) return false
    return !this.overCap() && !this.overBudget(member)
  }

  bulkStartTasks() {
    return this.list().filter(task => {
      if (CLOSED.has(task.status)) return false
      if (task.queued === true) return !(task.stoppedByOwner && task.emergency !== true) && this.queuedWouldStart(task)
      if (task.emergency === true) return true
      if (task.stoppedByOwner || task.ownerHold) return false
      const member = this.agent(task.assignee)
      return String(task.waiting ?? '').endsWith('is paused') && member?.paused === true && member?.pausedWhy === 'by you'
    })
  }

  bulkStartGroups(batch) {
    const groups = []
    for (const entry of batch) {
      const on = String(entry.on ?? '')
      const found = groups.find(group => group.on === on)
      if (found) found.count++
      else groups.push({ on, count: 1 })
    }
    return groups
  }

  bulkStartWords(batch) {
    const groups = this.bulkStartGroups(batch)
    if (!groups.length) return 'No task would start above the first step.'
    const parts = groups.map(group => `${group.count} agent${group.count === 1 ? '' : 's'} will start on ${group.on}`)
    return `${parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(', ')}, and ${parts.at(-1)}`}.`
  }

  /** The above-first part of a several-attempts start, before any task or project copy is made. */
  attemptsStartView({ attempts, hard } = {}) {
    const ladder = this.effectiveLadder(), batch = []
    for (const name of Array.isArray(attempts) ? attempts : []) {
      const member = this.agent(String(name ?? '').trim())
      if (!member) continue // ordinary task validation reports an unknown name without creating anything
      const range = this.stepRange(member), step = hard === true || hard === 'true' ? range.max : range.start
      if (step <= 0) continue
      const on = ladder[step]
      batch.push({ agent: member.name, step, on: on?.model ? `${on.cli} · ${on.model}` : on?.cli ?? member.cli })
    }
    const groups = this.bulkStartGroups(batch)
    return { aboveStart: batch.length, batch, groups, words: this.bulkStartWords(batch) }
  }

  bulkStartView() {
    const counts = this.resumeCount(), batch = []
    for (const task of this.bulkStartTasks()) {
      const member = this.agent(task.assignee)
      if (!member) continue
      const step = this.levelOf(task, member)
      if (step <= 0) continue
      const on = this.stepOf(task, member)
      batch.push({ id: task.id, step, on: on?.model ? `${on.cli} · ${on.model}` : on?.cli ?? member.cli })
    }
    const groups = this.bulkStartGroups(batch)
    return { ...counts, aboveStart: batch.length, batch, groups, words: this.bulkStartWords(batch) }
  }

  /** A task that waited because its agent was paused carries on once the agent is unpaused, however that was done (the
   * page, the team settings, a tool). Without this it sat waiting for a person even after the pause was lifted. */
  wakeUnpaused() {
    for (const task of this.tasks.values()) {
      if (CLOSED.has(task.status) || !String(task.waiting ?? '').endsWith('is paused')) continue
      if (task.status === 'blocked' && !task.sendBack) { delete task.waiting; this.save(); continue }
      const member = this.agent(task.assignee)
      if (!member || member.paused) continue
      delete task.waiting
      try { this.wake(task) } catch (error) { this.crew.log(`${task.id}: could not carry on after unpause: ${error.message ?? error}`) }
    }
  }
  resumeEverything(by = 'you') {
    const proposed = this.bulkStartTasks()
    const unpausedNames = new Set()
    let unpaused = 0
    for (const member of this.crew.team) if (member.pausedWhy === 'by you') {
      delete member.paused
      delete member.pausedWhy
      unpausedNames.add(member.name)
      unpaused++
    }
    if (unpaused) this.crew.saveNow()
    const releasedTasks = proposed.filter(task => task.emergency === true)
    for (const task of releasedTasks) {
      delete task.emergency
      delete task.stoppedByOwner
      if (task.status === 'blocked') this.sendBack(task, 'you', 'resumed after stop everything')
    }
    const waking = new Set(proposed)
    const releasedIds = new Set(releasedTasks.map(task => task.id))
    for (const task of this.list()) if (!CLOSED.has(task.status) && unpausedNames.has(task.assignee) && String(task.waiting ?? '').endsWith('is paused')) waking.add(task)
    for (const task of waking) {
      if (releasedIds.has(task.id) && this.runningNow?.(task)) (this.resumePending ??= new Set()).add(task.id)
      try { this.wake(task) } catch (error) { this.resumePending?.delete(task.id); this.crew.log(`${task.id}: could not resume: ${error.message ?? error}`) }
    }
    this.save()
    const released = releasedTasks.length
    let words = `Released ${released} held task${released === 1 ? '' : 's'} and unpaused ${unpaused} agent${unpaused === 1 ? '' : 's'}.`
    if (this.overCap()) words += ' Some will wait for a free place.'
    return { released, unpaused, words }
  }

  /** What the owner compares: one card per attempt, in the order they were ticked. Reading it never merges anything. */
  attemptsView(id) {
    const start = this.groupOf(id)
    const state = this.groupState(start)
    const statusWhy = task => { const moved = task.thread.findLast(entry => entry.kind === 'status'); return moved ? (/^[a-z ]+ → [a-z ]+: ([\s\S]+)$/.exec(moved.text)?.[1] ?? '') : '' }
    const sentence = text => { const value = String(text ?? '').trim(); return value && !/[.!?]$/.test(value) ? `${value}.` : value }
    // why an attempt that is not handed in has nothing working: its own note, or the first part below it with one
    const stalled = task => task.waiting || this.below(task).filter(part => part.waiting && !CLOSED.has(part.status)).map(part => `${part.id} (${part.assignee}): ${part.waiting}`)[0]
    const cards = this.attemptsOf(start).map(task => {
      // cost and time over the attempt's whole tree: the parts it handed out are part of what it cost
      const runs = this.treeOf(task).flatMap(part => part.runs).map(run => this.crew.get(run)).filter(Boolean)
      const running = this.runningNow(task)
      const shown = this.attemptState(task)
      const reason = shown === 'waiting' ? task.waiting || (this.below(task).some(part => this.treeWorking(part)) ? 'Waiting for the work it gave its team to finish.' : 'Waiting to start.')
        : shown === 'not_started' ? `This attempt did not start. ${sentence(stalled(task)) || 'No reason was given.'}`
        : shown === 'stopped' && task.status !== 'blocked' ? (text => /\bComment on\b/.test(text) ? text : `${text} Comment on it to let it carry on.`)(sentence(stalled(task)) || 'It stopped before finishing, and no work is going on now.')
        : shown === 'failed' ? task.failed?.words || statusWhy(task) : shown === 'stopped' || shown === 'cancelled' ? statusWhy(task) : ''
      const said = task.assignee ? task.thread.findLast(entry => entry.kind === 'comment' && same(entry.by, task.assignee)) : undefined
      const costs = runs.filter(worker => Number.isFinite(worker.costUsd))
      let files = null, filesNote
      if (!task.copy) filesNote = 'Its own copy has not been made yet, so there are no changed files to show.'
      else { try { files = (this.changes(task.id).files ?? []).map(file => file.path) } catch { filesNote = 'Its changed files cannot be shown right now.' } }
      const card = { id: task.id, agent: task.assignee, state: shown, reason: String(reason ?? ''), says: said ? { text: clip(said.text, SAYS_CHARS), at: said.at } : undefined,
        startedAt: running ? this.crew.get(task.activeRun)?.startedAt : undefined,
        ms: runs.reduce((total, worker) => total + (worker.endedAt && worker.startedAt ? Math.max(0, Date.parse(worker.endedAt) - Date.parse(worker.startedAt)) : 0), 0),
        costUsd: costs.length ? costs.reduce((total, worker) => total + worker.costUsd, 0) : null,
        files, filesNote, canKeep: state === 'ended' && this.keepable(task), running }
      if (start.group.closed === 'kept') card.kept = task.id === start.group.kept
      else if (start.group.closed === 'dropped') card.kept = false
      if (start.group.closed && task.copyLeft && task.copy && existsSync(task.copy.dir)) card.copyLeft = task.copyLeft
      return card
    })
    const kept = this.tasks.get(start.group.kept)
    const going = cards.filter(card => !this.attemptEnded(this.tasks.get(card.id))).length
    const words = state === 'kept' ? `You kept ${kept?.id} (${kept?.assignee}). Its work is in the project; the other attempts were cancelled.${this.copiesWords(start)}`
      : state === 'dropped' ? `You dropped all attempts. Nothing was put into the project.${this.copiesWords(start)}`
      : state === 'ended' ? 'Every attempt has ended. Compare them and keep the one you want; the project stays unchanged until you do.'
      : state === 'none_finished' ? (words => words.startsWith('every attempt has ended and none') ? 'Every attempt has ended, but none finished its work, so there is nothing to keep. Nothing was put into the project.' : `${words.charAt(0).toUpperCase()}${words.slice(1)}`)(this.noneKeptWords(start))
      : start.group.keeping ? 'Keeping one of the attempts. Wait a moment.'
      : `${going} of ${cards.length} attempts ${going === 1 ? 'is' : 'are'} still going. You can keep one once every attempt has ended.`
    return { id: start.id, title: start.title, state, kept: start.group.kept, words, attempts: cards }
  }
  /**
   * Choose agents for me: two agents that are ready to work, by fixed rules only. Ready: something to run on, not
   * paused, not over a budget or run limit, not already running work. Team order decides; an agent on a different
   * tool or model setup from the first is preferred only between agents that are otherwise equal. Starts nothing.
   */
  attemptAgents() {
    const capped = this.overCap()
    const busy = new Set(this.crew.running().map(worker => String(worker.member ?? worker.actsFor ?? '').toLowerCase()))
    const ready = capped ? [] : this.crew.team.filter(member => member.cli && this.crew.runnerIds().includes(member.cli) && !member.paused && !this.overBudget(member) && !busy.has(member.name.toLowerCase()))
    const setup = member => `${member.cli}|${member.model ?? ''}`
    const first = ready[0]
    const second = first && (ready.find(member => member !== first && setup(member) !== setup(first)) ?? ready.find(member => member !== first))
    if (first && second) return { agents: [first.name, second.name] }
    const why = capped ? `${capped}, so no agent can start now.` : `Ready means it has something to run on, is not paused, has not reached a budget or run limit, and is not already working. ${first ? `Only ${first.name} is ready now.` : 'No agent is ready now.'}`
    return { agents: [], note: `Two agents that are ready to work could not be found. ${why} Tick the agents yourself, or try again later.` }
  }

  // ---- what waits for the owner
  /**
   * The one rule for stuck work: a blocked task is "with its boss" only when it is a part of a task that is still
   * open, and that task's agent is on the team, not paused, and runs on something this collective can run. In every
   * other case the stuck task is the owner's: when in doubt, it is shown, never hidden.
   */
  withBoss(task) {
    if (task?.status !== 'blocked' || !task.parent) return false
    const parent = this.tasks.get(task.parent)
    if (!parent || CLOSED.has(parent.status) || !parent.assignee) return false
    const boss = this.agent(parent.assignee)
    return Boolean(task.bossTold && boss && !boss.paused && boss.cli && this.crew.runnerIds().includes(boss.cli))
  }
  /** Work handed in that nobody but the owner can check: at the top, or a part whose boss is gone, closed, paused or cannot run. */
  ownersToCheck(task) {
    if (task?.status !== 'in_review') return false
    const parent = task.parent ? this.tasks.get(task.parent) : undefined
    if (!parent) return true
    if (CLOSED.has(parent.status) || !parent.assignee) return true
    const boss = this.agent(parent.assignee)
    return !(boss && !boss.paused && boss.cli && this.crew.runnerIds().includes(boss.cli))
  }
  /** How many things wait for the owner here: open questions, work ready to check that is the owner's, and stuck work that is not with its boss. */
  needsCount() {
    let count = 0
    for (const approval of this.approvals.values()) if (approval.status === 'pending') count++
    for (const task of this.tasks.values()) {
      if (task.attemptOf) continue // counted once, as its starting task
      if (this.ownersToCheck(task)) count++
      else if (task.status === 'blocked' && !this.withBoss(task)) count++
    }
    return count
  }

  // ---- views
  /** A task in short, for lists. The same object is handed out until something it is made of changes, so never write to it. */
  summary(task) {
    const key = this.summaryKey(task), known = this.summaries.get(task)
    if (known && known.key.length === key.length && key.every((value, index) => value === known.key[index])) return known.view
    const view = this.buildSummary(task)
    this.summaries.set(task, { key, view })
    return view
  }
  /**
   * Everything buildSummary reads, as a flat list of plain values. Tasks are written to directly all over the board, so
   * the values themselves are compared, not a version somebody must remember to raise. What comes from elsewhere (the
   * run, the agent, the ladder, the task above, the group) is here too. Whatever buildSummary starts to read must be added.
   */
  summaryKey(task) {
    const { status, assignee, copy, group, escalationProposal: proposal, failed } = task
    const member = assignee ? this.agent(assignee) : undefined, start = this.groupStartOf(task)
    let comments = 0
    for (const entry of task.thread) if (entry.kind === 'comment') comments++
    const key = [task.id, task.title, status, assignee, task.parent, task.createdBy, task.createdAt, task.updatedAt, task.waiting, task.goal, task.project, task.hard, comments,
      Boolean(copy), copy?.branch, Boolean(copy?.merged), task.activeRun, this.runningNow(task), task.attemptOf, start?.id, start?.group.closed, Boolean(task.stoppedByOwner), Boolean(task.setAside), task.setAside?.at]
    if (member) {
      const { effective, cap } = this.escalationView()
      key.push(member.name, member.startStep, member.maxStep, task.level?.[member.name], cap)
      for (const step of effective) key.push(step.cli, step.model)
    }
    if (group) key.push('group', this.groupState(task), group.kept, ...group.attempts)
    if (proposal) key.push('proposal', proposal.id, proposal.fromStep.cli, proposal.fromStep.model, proposal.toStep.cli, proposal.toStep.model, proposal.reason, proposal.kind, proposal.automatic)
    if (status === 'in_review' || status === 'blocked') {
      const said = assignee ? task.thread.findLast(entry => entry.kind === 'comment' && same(entry.by, assignee)) : undefined
      const moved = task.thread.findLast(entry => entry.kind === 'status')
      key.push('says', said?.by, said?.at, said?.text, moved?.by, moved?.at, moved?.text, Boolean(failed), failed?.run, failed?.why, failed?.words, task.runs.at(-1), this.withBoss(task), this.ownersToCheck(task))
    }
    return key
  }
  buildSummary(task) {
    const { id, title, status, assignee, parent, createdBy, createdAt, updatedAt, waiting, goal, project } = task
    const copy = task.copy ? { branch: task.copy.branch, merged: Boolean(task.copy.merged) } : undefined
    const running = task.activeRun && this.crew.get(task.activeRun)?.status === 'running' ? task.activeRun : undefined
    const member = assignee ? this.agent(assignee) : undefined, step = member ? this.stepOf(task, member) : undefined
    const level = member ? this.levelOf(task, member) : 0
    // `on` is set only when the task has moved above its first permitted choice.
    const view = { id, title, status, assignee, parent, createdBy, createdAt, updatedAt, waiting, goal, project, copy, running, hard: task.hard, on: step && level > 0 ? (step.model ? `${step.cli} · ${step.model}` : step.cli) : undefined, comments: task.thread.filter(entry => entry.kind === 'comment').length }
    if (task.group) view.group = { attempts: [...task.group.attempts], state: this.groupState(task), kept: task.group.kept }
    if (task.attemptOf) view.attemptOf = task.attemptOf
    if (task.escalationProposal) {
      const { id, fromStep, toStep, reason, kind, automatic } = task.escalationProposal
      view.escalationProposal = { id, fromStep: { cli: fromStep.cli, model: fromStep.model ?? '' }, toStep: { cli: toStep.cli, model: toStep.model ?? '' }, reason, kind, automatic }
    }
    // Why the page's controls on an attempt are refused, in the owner's words. settledWhy: the group is settled, so no
    // comment or status change reopens it. acceptWhy: the group is open, so Accept is refused and Compare attempts is the way.
    const group = this.groupStartOf(task)
    if (group?.group.closed) view.settledWhy = this.settledAttemptWords(task, group)
    else if (group && task.attemptOf) view.acceptWhy = `${task.id} is one of several attempts at ${group.id}, so it is not accepted on its own. Open ${group.id} and use Compare attempts to keep the one you want.`
    if (task.stoppedByOwner && !CLOSED.has(status)) view.stoppedByOwner = true
    if (task.setAside && !CLOSED.has(status)) view.setAside = task.setAside.at
    // Only work waiting for the owner carries the words to check it by, so the page's regular refresh stays small.
    if (status === 'in_review' || status === 'blocked') {
      const capped = text => { const value = String(text ?? ''); return value.length > SAYS_CHARS ? { text: `${value.slice(0, SAYS_CHARS).trimEnd()} …`, more: true } : { text: value, more: false } }
      const said = assignee ? task.thread.findLast(entry => entry.kind === 'comment' && same(entry.by, assignee)) : undefined
      if (said) view.says = { by: said.by, at: said.at, ...capped(said.text) }
      const moved = task.thread.findLast(entry => entry.kind === 'status')
      if (moved) {
        // "in progress → blocked: the reason" gives the reason; a move with no reason gives the move itself
        const why = /^[a-z ]+ → [a-z ]+: ([\s\S]+)$/.exec(moved.text)?.[1]
        view.note = { by: moved.by, at: moved.at, ...capped(why ?? moved.text) }
      }
      // the latest run failed and nothing has started since: the page can offer Try again
      if (status === 'blocked' && task.failed && !running && task.runs.at(-1) === task.failed.run) view.failed = { why: task.failed.why, words: task.failed.words }
      if (this.withBoss(task)) view.withBoss = true
      if (task.parent && this.ownersToCheck(task)) view.ownersToCheck = true // a part, but its boss cannot check it
    }
    return view
  }
  detail(task) {
    const state = task.escalation
    const escalation = state ? {
      sendBacks: state.sendBacks ?? 0, outcomes: state.outcomes ?? 0,
      signals: [...(state.signals ?? [])], skipped: [...(state.skipped ?? [])], moves: [...(state.moves ?? [])],
    } : undefined
    return { ...this.summary(task), description: task.description, cwd: task.cwd, thread: task.thread,
      ...(task.threadTrimmed ? { threadTrimmed: task.threadTrimmed } : {}),
      escalation, escalationProposal: task.escalationProposal ?? null,
      capabilityOutcomeNote: 'Ordinary runs cannot tell whether the work was too hard. Only an explicit capability outcome recorded for a run counts.',
      subtasks: this.children(task.id).map(child => this.summary(child)),
      runs: task.runs.map(id => this.crew.get(id)).filter(Boolean).map(worker => this.crew.summary(worker)) }
  }
  agents() {
    // one pass over the runs and one over the tasks, whatever the size of the team
    const running = new Map(), open = new Map()
    for (const worker of this.crew.workers.values()) {
      if (worker.status !== 'running') continue
      if (!running.has(worker.member)) running.set(worker.member, [])
      running.get(worker.member).push({ id: worker.id, taskId: worker.taskId, lastLine: worker.lastLine })
    }
    for (const task of this.tasks.values()) if (!CLOSED.has(task.status)) open.set(task.assignee, (open.get(task.assignee) ?? 0) + 1)
    return this.crew.team.map(member => {
      const range = this.stepRange(member)
      return { ...member, startStep: range.start, maxStep: range.max, ladderTop: range.top, spendUsd: this.spend(member.name), running: running.get(member.name) ?? [], openTasks: open.get(member.name) ?? 0 }
    })
  }
  /** Short text of a task for a model or the command line. */
  card(task, withThread = false) {
    const card = { id: task.id, title: task.title, status: task.status, assignee: task.assignee ?? 'nobody', parent: task.parent,
      subtasks: this.children(task.id).map(child => `${child.id} ${child.status} ${child.assignee ?? ''} ${child.title}`) }
    if (withThread) { card.description = task.description; card.thread = this.threadText(task).split('\n').slice(-40) }
    return card
  }
}
