// The board: tasks with comment threads, who each is assigned to, approvals, and spend per agent.
// Assigning a task to an agent, or commenting on it, wakes that agent with the task and its thread.
// An agent can hand subtasks to its reports; it is woken again when they finish.
import { existsSync, realpathSync } from 'node:fs'
import { basename, join, relative } from 'node:path'
import { keepImportant } from './crew.js'
import { searchBoard } from './search.js'
import { readJson, writeJson } from './store.js'
import { carryBranches, copyChanges, dropCopy, folderChanges, headOf, makeCopy, mergeCopy, parkCopy, repoOf, saveCopy } from './workspace.js'

export const STATUSES = ['todo', 'in_progress', 'in_review', 'blocked', 'done', 'cancelled']
const CLOSED = new Set(['done', 'cancelled'])
const same = (left, right) => Boolean(left) && Boolean(right) && String(left).toLowerCase() === String(right).toLowerCase()
const now = () => new Date().toISOString()
const clip = (text, max) => { const value = String(text ?? ''); return value.length > max ? `${value.slice(0, max)} …` : value }
const MAX_RUNS = 12
const MAX_THREAD_CHARS = 60000 // how much of a task's conversation is put in front of an agent at once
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
    test: /\b(?:quota (?:exceeded|reached)|exceeded (?:your |the )?(?:current )?quota|insufficient[_ ](?:quota|credits?|balance|funds)|credit balance is too low|out of credits?|usage limit|rate[ _]limit(?:ed|_error| exceeded| reached)|(?:hit|reached) (?:the |a |your )?rate limit|too many requests|(?:http|status|error|code)\W{0,3}429)\b/i },
  { why: 'not-found', words: `The tool it runs on was not found on this computer. Install it, or choose another one under Runs on in the agent's settings, ${AGAIN}`,
    test: /\bcommand not found\b|\bspawn \S+ ENOENT\b|\bis not recognized as an internal or external command\b/i },
  { why: 'model', words: `The tool did not recognise the model name it was given. Check the model in the agent's settings, ${AGAIN}`,
    test: /\b(?:unknown model|invalid model|unsupported model|model_not_found|no such model|model not found|model [`'"]?[\w./:@-]+[`'"]? (?:was not found|not found|does not exist|is not supported|is not available))\b/i },
  { why: 'connection', words: `It could not reach the internet or the service it needs. Check this computer's connection, ${AGAIN}`,
    test: /\b(?:ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH|could not resolve host|getaddrinfo|network (?:error|is unreachable|unreachable|request failed)|connection (?:refused|reset|timed out)|(?:failed|unable) to connect|could not connect|couldn't connect|fetch failed)\b/i },
]
/**
 * Why a failed run stopped: { why, words }, where `why` is one of disk, sign-in, limit, not-found, model, connection or
 * unknown, and `words` one plain sentence for the owner. Only the last events are read; what the tool reported as an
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
const PERMISSION_FLAGS = /allowed-?tools|skip-permissions|permission-mode|always-approve|--auto|--yolo|-y$/i

export class Board {
  constructor(crew) {
    this.crew = crew
    this.tasks = new Map(); this.approvals = new Map(); this.waiters = new Set()
    this.goals = new Map(); this.projects = new Map(); this.routines = new Map()
    this.counter = 0
    this.notifySession = undefined // (sessionId, text): tell a DSH session about a task it created
    this.needsOwner = undefined // (kind, text, taskId): something is waiting for the owner; kind is ask, review or stuck
    const read = (file, fallback) => readJson(join(crew.stateDir, file), fallback, crew.log)
    const saved = read('board.json', { tasks: [], approvals: [], counter: 0 })
    for (const task of saved.tasks ?? []) {
      // A run that was going when DSH stopped is gone. Say so on the task rather than leave it looking busy.
      const cut = task.activeRun && !CLOSED.has(task.status) && crew.get(task.activeRun)?.status === 'lost'
      delete task.activeRun; delete task.pendingWake
      if (cut) {
        task.waiting = `${task.assignee ?? 'The agent'} was cut off when DSH restarted. Comment on the task to let it carry on.`
        task.thread.push({ n: (task.thread.at(-1)?.n ?? 0) + 1, at: now(), by: 'board', kind: 'event', text: task.waiting })
      }
      this.tasks.set(task.id, task)
    }
    for (const approval of saved.approvals ?? []) this.approvals.set(approval.id, approval)
    for (const goal of saved.goals ?? []) this.goals.set(goal.id, goal)
    for (const project of saved.projects ?? []) this.projects.set(project.id, project)
    for (const routine of saved.routines ?? []) this.routines.set(routine.id, routine)
    this.ids = saved.ids ?? { G: 0, P: 0, R: 0 }
    this.settings = saved.settings ?? {} // budgetUsd: the most the whole collective may spend in a month; maxRunning: how many agents may work at once
    this.defaultRunning = crew.maxRunning
    if (this.settings.maxRunning) crew.maxRunning = this.settings.maxRunning
    this.defaultRunMinutes = crew.maxRunMinutes
    if (this.settings.maxRunMinutes) crew.maxRunMinutes = this.settings.maxRunMinutes
    this.defaultQuietMinutes = crew.quietMinutes
    this.defaultLoopLimit = crew.loopLimit
    if (Number.isFinite(this.settings.loopLimit) && this.settings.loopLimit >= 0) crew.loopLimit = Math.floor(this.settings.loopLimit)
    if (this.settings.quietMinutes !== undefined) crew.quietMinutes = this.settings.quietMinutes
    this.clock = setInterval(() => { try { this.runDue(); this.enforce(); this.crew.checkTimeouts(); this.collect(); this.drain() } catch (error) { crew.log(`routines: ${error}`) } }, 20000)
    this.clock.unref?.()
    this.counter = saved.counter ?? this.tasks.size
    crew.finishHooks.push(worker => { if (worker.taskId) this.runEnded(worker) })
    crew.finishHooks.push(() => this.drain()) // a place came free: start whatever was waiting for one
    crew.renameHooks.push((from, to) => this.renamed(from, to))
    crew.teamChecks.push(team => this.checkTeam(team))
  }
  save() {
    clearTimeout(this.timer)
    this.timer = setTimeout(() => this.saveNow(), 200)
    this.timer.unref?.()
  }
  saveNow() {
    clearTimeout(this.timer); this.timer = undefined
    const path = join(this.crew.stateDir, 'board.json')
    try {
      writeJson(path, { counter: this.counter, ids: this.ids, settings: this.settings, tasks: [...this.tasks.values()], approvals: [...this.approvals.values()],
        goals: [...this.goals.values()], projects: [...this.projects.values()], routines: [...this.routines.values()] }, 1)
    } catch (error) { this.crew.log(`could not save the board: ${error}`) }
  }

  /** Stop the clock and write down anything not saved yet. */
  /** Called once the collective is fully set up (its address and its ways of telling people are in place). */
  start() {
    // a hand-in made just before DSH stopped: its run is gone, so the news is passed on now
    for (const task of this.tasks.values()) if (task.tellLater && !(task.activeRun && this.crew.get(task.activeRun)?.status === 'running')) { try { this.tell(task, 'board') } catch (error) { this.crew.log(`${task.id}: ${error}`) } }
    this.save() // said once: not again after the next restart
  }
  /** For good: after this nothing starts any more, whatever is still queued or due. */
  stop() { this.closed = true; clearInterval(this.clock); if (this.timer) this.saveNow() }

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
  saveProject({ id, name, description, goal, cwd, archived, isolate }) {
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
  copyFor(task) {
    const parent = task.parent && this.tasks.get(task.parent)
    if (task.copy && existsSync(task.copy.dir)) return task.copy
    if (task.copy) {
      // The copy was taken away after its work was merged and the task closed; the task is being worked on again.
      // Its work is on its branch in the folder it was merged into, so the copy is made again from there.
      const made = makeCopy({ repo: task.copy.into, dir: task.copy.dir, branch: task.copy.branch, from: task.copy.branch, base: task.copy.base })
      task.copy = { ...task.copy, ...made }
      this.note(task, 'board', 'event', 'its copy of the project was made again from its merged work')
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
    const made = makeCopy({ repo, dir: join(this.crew.stateDir, 'copies', task.id), branch: `collective/${basename(this.crew.stateDir)}/${task.id}` })
    // a project that is a folder inside a bigger repository: the agent works in the same folder inside its copy
    const inside = parent?.copy ? parent.copy.inside : relative(repo, realpathSync(task.cwd))
    task.copy = { ...made, into: repo, inside: inside || undefined, work: inside ? join(made.dir, inside) : made.dir }
    this.note(task, 'board', 'event', `works in its own copy of the project (branch ${made.branch})`)
    return task.copy
  }
  /** Bring a task's work back into the folder it came from: its boss's copy, or the project itself. */
  merge(id, by, { agent = false } = {}) {
    const task = this.get(id)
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
      if (!copy.mergedHead || headOf(copy.dir) !== copy.mergedHead) { delete copy.merged; return false } // newer work that was never merged: keep it
    } catch (error) { this.crew.log(`${task.id}: left its copy alone: ${error.message ?? error}`); return false }
    // whatever its parts left on their branches goes up with it
    try { carryBranches(copy, this.children(task.id).map(part => part.copy?.branch).filter(Boolean)) } catch (error) { this.crew.log(`${task.id}: left its copy alone: ${error.message ?? error}`); return false }
    dropCopy(copy)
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
    for (const task of this.tasks.values()) {
      if (!task.copy || !CLOSED.has(task.status) || !existsSync(task.copy.dir)) continue
      if (this.dropIfMerged(task)) continue
      if (task.status === 'cancelled' && Date.now() - Date.parse(task.updatedAt) > 7 * 86400000 && !(task.activeRun && this.crew.get(task.activeRun)?.status === 'running')) {
        // its work is not thrown away: it is kept on its branch in the folder it came from, unmerged
        try { parkCopy({ copy: task.copy, message: `${task.id}: work saved when its cancelled copy was removed` }) } catch (error) { this.crew.log(`${task.id}: kept its copy: ${error.message ?? error}`); continue }
        dropCopy(task.copy); this.note(task, 'board', 'event', `its copy of the project was removed: the task was cancelled more than a week ago. Its work is kept, unmerged, on the branch ${task.copy.branch}.`)
      }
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
  goalViews() {
    const tasks = this.list()
    const direct = id => tasks.filter(task => (task.goal ?? this.projects.get(task.project)?.goal) === id)
    const all = id => [...direct(id), ...[...this.goals.values()].filter(goal => goal.parent === id).flatMap(goal => all(goal.id))]
    return [...this.goals.values()].map(goal => { const under = all(goal.id); return { ...goal, tasks: under.length, done: under.filter(task => task.status === 'done').length, open: under.filter(task => !CLOSED.has(task.status)).length } })
  }

  // ---- routines: a task made again and again on a schedule
  saveRoutine(input) {
    let routine = input.id ? this.routines.get(input.id) : undefined
    if (input.id && !routine) throw new Error(`No routine ${input.id}`)
    if (!routine) {
      if (!String(input.title ?? '').trim()) throw new Error('A routine needs a title')
      routine = { id: `R-${++this.ids.R}`, title: '', description: '', enabled: true, every: { minutes: 60 }, createdAt: now() }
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
  /** Find earlier work: tasks, what was said on them, and goals that match the words. Best first. */
  search(query, limit) { return searchBoard({ tasks: this.list(), goals: [...this.goals.values()] }, query, limit) }
  children(id) { return this.list().filter(task => task.parent === id) }
  agent(name) { return this.crew.member(name) }
  reportsOf(name) { return this.crew.team.filter(member => member.reportsTo?.toLowerCase() === String(name).toLowerCase()) }
  /** What an agent has cost this calendar month, from the runs that reported a cost. */
  spend(name, month = now().slice(0, 7)) {
    let total = 0
    for (const worker of this.crew.list()) if ((worker.member ?? worker.actsFor) === name && worker.startedAt.startsWith(month) && worker.costUsd) total += worker.costUsd // helpers count for the agent they work for
    return total
  }
  /** What the whole collective has cost this calendar month. */
  spendAll(month = now().slice(0, 7)) {
    let total = 0
    for (const worker of this.crew.list()) if (worker.startedAt.startsWith(month) && worker.costUsd) total += worker.costUsd
    return total
  }
  /** How many runs an agent has started this calendar month. Works for tools that report no cost. */
  runsThisMonth(name, month = now().slice(0, 7)) {
    let count = 0
    for (const worker of this.crew.list()) if ((worker.member ?? worker.actsFor) === name && worker.startedAt.startsWith(month)) count++
    return count
  }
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
  setSettings({ budgetUsd, maxRunning, maxRunMinutes, quietMinutes, loopLimit }) {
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
    if (budgetUsd !== undefined) { const value = Number(budgetUsd); if (value > 0) this.settings.budgetUsd = value; else delete this.settings.budgetUsd }
    this.save()
    try { this.drain() } catch (error) { this.crew.log(String(error)) } // more places: start whatever was waiting for one
    // a raised or removed cap lets waiting tasks go on
    if (!this.overCap()) for (const task of this.list()) if (task.waiting?.startsWith('The collective has spent')) { delete task.waiting; try { this.wake(task) } catch (error) { this.crew.log(String(error)) } }
    return this.settings
  }
  /** Why a helper may not be started for this agent right now, or ''. The same rules as for a task. */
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
      if (task) { task.waiting = `${why}, so its run was stopped`; this.note(task, 'board', 'event', `${why}, so the run was stopped in the middle. Raise the budget on the Org page, then comment on the task to let it carry on.`) }
      try { this.crew.stop(worker.id) } catch (error) { this.crew.log(`could not stop ${worker.id}: ${error}`) }
    }
  }
  /** A team member was renamed: its tasks, its sessions on them and its routines follow it. */
  renamed(from, to) {
    for (const task of this.tasks.values()) {
      if (same(task.assignee, from)) task.assignee = to
      if (same(task.createdBy, from)) task.createdBy = to
      for (const key of ['sessions', 'seen', 'level']) if (task[key] && from in task[key]) { task[key][to] = task[key][from]; delete task[key][from] }
    }
    for (const routine of this.routines.values()) if (same(routine.assignee, from)) routine.assignee = to
    this.save()
  }

  // ---- writing
  note(task, by, kind, text, extra = {}) {
    const entry = { n: (task.thread.at(-1)?.n ?? 0) + 1, at: now(), by, kind, text: clip(text, 30000), ...extra }
    task.thread.push(entry); task.updatedAt = entry.at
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
  /**
   * May a running agent comment on a task or change it? Only its own task, one it handed out, or one that belongs
   * to an agent directly under it. `member` is its team name (if it has one) and `taskId` the task its run is for.
   */
  allows(task, { member, taskId } = {}) {
    if (taskId && task.id === taskId) return true
    if (!member) return false
    if (same(task.assignee, member) || same(task.createdBy, member)) return true
    if (task.parent && same(this.tasks.get(task.parent)?.assignee, member)) return true
    return same(this.agent(task.assignee)?.reportsTo, member)
  }
  create({ title, description, assignee, parent, by, cwd, goal, project, hard }) {
    title = String(title ?? '').trim()
    if (!title) throw new Error('A task needs a title')
    const member = assignee ? this.agent(assignee) : undefined
    if (assignee && !member) throw new Error(`Nobody called ${assignee} is on the team. Team: ${this.crew.team.map(entry => entry.name).join(', ') || '(empty)'}`)
    this.checkOrder(by, member)
    const parentTask = parent ? this.get(parent) : undefined
    if (goal && !this.goals.has(goal)) throw new Error(`No goal ${goal}`)
    if (project && !this.projects.has(project)) throw new Error(`No project ${project}`)
    project = project || parentTask?.project; goal = goal || (project ? undefined : parentTask?.goal)
    const task = { id: `T-${++this.counter}`, title: clip(title, 300), description: clip(description ?? '', 30000), status: 'todo',
      assignee: member?.name, parent: parentTask?.id, createdBy: by, createdAt: now(), updatedAt: now(), cwd: this.projects.get(project)?.cwd || cwd || parentTask?.cwd, goal: goal || undefined, project: project || undefined,
      thread: [], runs: [], sessions: {}, seen: {} }
    if (hard === true || hard === 'true') task.hard = true // starts on the strongest thing its agent may step up to
    this.tasks.set(task.id, task)
    this.note(task, by, 'event', `created the task${member ? ` and assigned it to ${member.name}` : ''}`)
    if (parentTask) this.note(parentTask, by, 'event', `handed subtask ${task.id} "${task.title}" to ${member?.name ?? 'nobody yet'}`)
    this.wake(task)
    return task
  }
  /** `quiet` leaves a note and nothing else: the task stays where it is and nobody is woken. The agent reads it next time it runs. */
  comment(id, { by, text, quiet }) {
    const task = this.get(id)
    if (!String(text ?? '').trim()) throw new Error('The comment is empty')
    if (quiet) return this.note(task, by, 'comment', text, { quiet: true })
    const entry = this.note(task, by, 'comment', text)
    // A person commenting on a finished task reopens it, so the agent picks the comment up.
    if (CLOSED.has(task.status) && by !== task.assignee && by !== 'board') this.setStatus(task, 'in_progress', by, 'reopened by a comment')
    // A comment from someone else on work that was handed in, or was stuck, sends it back to the agent. When that run
    // ends the task moves again, so whoever is waiting for it hears about it.
    else if ((task.status === 'in_review' || task.status === 'blocked') && task.assignee && by !== task.assignee && by !== 'board') this.setStatus(task, 'in_progress', by, 'sent back by a comment')
    if (by !== task.assignee) this.wake(task)
    return entry
  }
  update(id, { by, status, assignee, title, description, note, goal, project }) {
    const task = this.get(id)
    // accepting work whose agent has started again would stop that run half-way: the owner is told to wait or stop it
    // (true for whoever accepts, in whatever state the task is: closing it would end the run and lose what it was about to say; cancelling stays possible)
    if (status === 'done' && !same(by, task.assignee) && by !== 'board' && !CLOSED.has(task.status) && task.activeRun && this.crew.get(task.activeRun)?.status === 'running') throw new Error(`${task.assignee ?? 'The agent'} is still working on ${task.id}. Wait until it stops, or stop it first, then accept.`)
    if (goal !== undefined) { if (goal && !this.goals.has(goal)) throw new Error(`No goal ${goal}`); task.goal = goal || undefined; if (goal) task.project = undefined }
    if (project !== undefined) { if (project && !this.projects.has(project)) throw new Error(`No project ${project}`); task.project = project || undefined; if (project) { task.goal = undefined; task.cwd = this.projects.get(project).cwd || task.cwd } }
    if (title !== undefined && String(title).trim()) task.title = clip(String(title).trim(), 300)
    if (description !== undefined) task.description = clip(description, 30000)
    if (assignee !== undefined && (assignee || undefined) !== task.assignee) {
      const member = assignee ? this.agent(assignee) : undefined
      if (assignee && !member) throw new Error(`Nobody called ${assignee} is on the team`)
      this.checkOrder(by, member)
      task.assignee = member?.name
      this.note(task, by, 'event', member ? `assigned the task to ${member.name}` : 'unassigned the task')
      if (member && !CLOSED.has(task.status)) this.wake(task)
    }
    if (status !== undefined && status !== task.status) {
      if (!STATUSES.includes(status)) throw new Error(`Status is one of: ${STATUSES.join(', ')}`)
      this.setStatus(task, status, by, note)
      if (by !== task.assignee && (status === 'todo' || status === 'in_progress')) this.wake(task)
    } else if (note && status !== undefined && CLOSED.has(task.status)) this.note(task, by, 'comment', note, { quiet: true }) // accepting what is already finished: the note is kept and nothing is reopened or started
    else if (note) this.comment(id, { by, text: note })
    this.save()
    return task
  }
  setStatus(task, status, by, note) {
    if (task.status === status) return
    const before = task.status
    task.status = status
    if (status !== 'blocked') delete task.failed
    const sentBack = (before === 'in_review' || before === 'done') && (status === 'in_progress' || status === 'todo') && by !== 'board' && !same(by, task.assignee)
    this.note(task, by, 'status', `${before.replace('_', ' ')} → ${status.replace('_', ' ')}${note ? `: ${note}` : ''}`)
    if (CLOSED.has(status) && task.activeRun && by !== task.assignee) { try { this.crew.stop(task.activeRun) } catch { /* already over */ } }
    // a cancelled task takes its open parts with it: nothing below it carries on working and spending
    if (status === 'cancelled') for (const part of this.children(task.id)) if (!CLOSED.has(part.status)) this.setStatus(part, 'cancelled', by, `${task.id} was cancelled`)
    if (CLOSED.has(status) && by !== task.assignee) this.dropIfMerged(task) // when the agent closes its own task its run is still going: the tidy-up takes the copy later
    if (status === 'in_review' || status === 'blocked' || CLOSED.has(status)) {
      // An agent says where its task stands while its run is still going. Whoever is waiting is told when the run
      // has ended: then its last words are on the task, and its work can be merged.
      if (same(by, task.assignee) && task.activeRun && this.crew.get(task.activeRun)?.status === 'running') task.tellLater = true
      else this.tell(task, by)
    } else delete task.tellLater
    if (sentBack) this.stepUp(task, `${by} sent the work back`)
  }
  /** Pass the news that a task moved to whoever is waiting for it: its boss, the session that made it, the owner. */
  tell(task, by) {
    delete task.tellLater
    this.tellUp(task, by)
    // Work at the top of the chain that is ready, or stuck, is waiting for the owner.
    // A stuck part goes to the owner too, unless its boss can handle it (see withBoss).
    if (by !== 'you' && (this.ownersToCheck(task) || (task.status === 'blocked' && !this.withBoss(task)))) {
      try { this.needsOwner?.(task.status === 'in_review' ? 'review' : 'stuck', `${task.id} ${task.status === 'in_review' ? 'is ready for you to check' : 'is stuck'}: ${task.title}`, task.id) } catch (error) { this.crew.log(`notify: ${error}`) }
    }
  }
  /** Tell whoever handed out this task that it moved: the parent task's agent, or the DSH session that made it. */
  tellUp(task, by) {
    const latest = [...task.thread].reverse().find(entry => entry.kind === 'comment')
    // what was said with the change itself (an agent that sets blocked says there what it needs)
    const change = task.thread.at(-1)?.kind === 'status' ? /→ [a-z ]+: ([\s\S]+)$/.exec(task.thread.at(-1).text)?.[1] : undefined
    const line = `${task.id} "${task.title}"${task.assignee ? ` (${task.assignee})` : ''} is now ${task.status.replace('_', ' ')}.${change ? `\n${task.thread.at(-1).by} says: ${clip(change, 2000)}` : ''}${latest ? `\nLatest from ${latest.by}: ${clip(latest.text, 2000)}` : ''}`
    if (task.parent && this.tasks.has(task.parent)) {
      const parent = this.tasks.get(task.parent)
      this.note(parent, 'board', 'event', `Subtask ${line}${task.copy && !task.copy.merged && task.status !== 'cancelled' ? (parent.copy && task.copy.into === parent.copy.dir ? `\nIts files are in its own copy, not yours. Once you have checked the work, bring it into your copy with: crew merge ${task.id}` : `\nIts files are in its own copy, and its work goes into the project itself, which only the owner merges. Check the work, then say in your own hand-in that ${task.id} is ready for the owner to merge.`) : ''}`)
      const woken = by !== parent.assignee && !this.noWake // the boss who changed it itself needs no telling
      if (woken) this.wake(parent)
      // a stuck part counts as "with its boss" only when the boss really was set going on it; otherwise it is the owner's
      // (or put it there itself: then it has it in hand)
      if (task.status === 'blocked' && (woken || same(by, parent.assignee))) task.bossTold = true; else delete task.bossTold
    } else if (task.createdBy?.startsWith('session:')) {
      try { this.notifySession?.(task.createdBy.slice(8), `[crew] Task ${line}\nThis message is from the crew add-on, not from the user.`) } catch { /* the session is gone */ }
    }
  }

  // ---- waking agents
  /** Start the assignee on a task, if it has one that can run and is not already on it. */
  wake(task) {
    if (this.closed || CLOSED.has(task.status) || !task.assignee) return
    const member = this.agent(task.assignee)
    if (!member) { task.waiting = `${task.assignee} is no longer on the team. Give this task to someone else.`; this.save(); return }
    // A position with nothing to run on is filled by a person or a DSH session: say so on the task instead of sitting silent.
    if (!member?.cli) { if (member) { task.waiting = `${member.name} has nothing set under "Runs on", so it will not start by itself. Open ${member.name} under Agents (called Org in the full view) and choose what it runs on.`; this.save() } return }
    if (task.waiting?.includes('"Runs on"')) delete task.waiting
    if (task.activeRun && this.crew.get(task.activeRun)?.status === 'running') { task.pendingWake = true; return }
    // A budget pause lifts by itself once there is room again: a new month, or a raised budget.
    if (member.paused && member.pausedWhy === 'budget' && !this.overBudget(member)) { delete member.paused; delete member.pausedWhy; this.crew.saveNow() }
    if (member.paused) { task.waiting = `${member.name} is paused`; this.save(); return }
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
    if (runsSince >= MAX_RUNS + 2 * handedOut) {
      if (task.status !== 'blocked') this.setStatus(task, 'blocked', 'board', `${runsSince} runs without a word from you. Comment on the task to let it continue.`)
      return
    }
    // Every place is taken: the task waits its turn and starts by itself when a run ends (see drain).
    if (this.crew.full()) {
      task.queued = true
      task.waiting = `Waiting for a free place: ${this.crew.maxRunning} agents are already working. It starts by itself when one finishes.`
      this.save(); return
    }
    delete task.waiting; delete task.pendingWake; delete task.queued
    const resume = task.sessions[member.name]
    const seen = task.seen[member.name] ?? 0
    let copy
    try { copy = this.copyFor(task) } catch (error) { task.waiting = String(error.message ?? error); this.note(task, 'board', 'event', task.waiting); return }
    const prompt = resume ? this.followUp(task, member, seen) : this.brief(task, member)
    const step = this.stepOf(task, member)
    const on = step ?? member
    const extra = on.cli === 'claude' && !(on.extraArgs ?? []).some(arg => PERMISSION_FLAGS.test(arg)) ? ['--allowedTools', 'Bash(crew:*)'] : []
    let worker
    const before = task.runs.length
    try {
      worker = this.crew.start({ as: member.name, step, prompt, resume, extra_args: extra, cwd: copy?.work ?? task.cwd, taskId: task.id, reports_to: '',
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
    worker.level = this.levelOf(task, member)
    delete task.failed
    task.activeRun = worker.id; task.runs.push(worker.id); task.seen[member.name] = task.thread.at(-1)?.n ?? 0
    if (task.status === 'todo') this.setStatus(task, 'in_progress', member.name)
    this.note(task, member.name, 'run', 'started working', { run: worker.id })
  }
  // ---- stepping up: a task starts on what its agent normally runs on, and moves to the next thing on the agent's
  // "step up to" list when that was not enough. The list is the owner's; with an empty list nothing here does anything.
  /** How far up its agent's list a task is: 0 is what the agent normally runs on. */
  levelOf(task, member) {
    const most = member.stepUp?.length ?? 0
    return Math.min(most, task.level?.[member.name] ?? (task.hard ? most : 0))
  }
  stepOf(task, member) { const level = this.levelOf(task, member); return level ? member.stepUp[level - 1] : undefined }
  /** Move a task one step up its agent's list. Says so on the task. False when there is nowhere further to go. */
  stepUp(task, why) {
    const member = this.agent(task.assignee)
    if (!member) return false
    const level = this.levelOf(task, member)
    if (level >= (member.stepUp?.length ?? 0)) return false
    const next = member.stepUp[level]
    ;(task.level ??= {})[member.name] = level + 1
    delete task.sessions[member.name] // another tool cannot pick up the old one's conversation: it gets the whole task again
    this.note(task, 'board', 'event', `${member.name} steps up to ${next.model ? `${next.cli} · ${next.model}` : next.cli} for this task: ${why}.`)
    return true
  }

  /** Start the tasks that were waiting for a free place, oldest first, for as long as there is room. */
  drain() {
    if (this.closed) return
    for (const task of this.tasks.values()) {
      if (!task.queued) continue
      if (CLOSED.has(task.status) || !task.assignee) { delete task.queued; delete task.waiting; this.save(); continue }
      if (this.crew.full()) return
      try { this.wake(task) } catch (error) { this.crew.log(`could not start ${task.id}: ${error}`) }
    }
  }
  /** True while a task is still being worked on, or is about to be: whoever handed it out will hear from it again. */
  busy(task) {
    return task.status === 'todo' || task.status === 'in_progress' || Boolean(task.queued) || Boolean(task.pendingWake)
      || (Boolean(task.activeRun) && this.crew.get(task.activeRun)?.status === 'running')
  }
  /** The conversation on a task as text. A very long one keeps its newest part, and says that the start was left out. */
  threadText(task, after = 0, max = MAX_THREAD_CHARS) {
    const lines = task.thread.filter(entry => entry.n > after && entry.kind !== 'run')
      .map(entry => `[${entry.at.slice(0, 16).replace('T', ' ')}] ${entry.by}: ${clip(entry.text, 4000)}`)
    let size = 0, from = lines.length
    while (from > 0 && size + lines[from - 1].length + 1 <= max) size += lines[--from].length + 1
    if (from === lines.length && lines.length) from = lines.length - 1 // always the latest message, even a huge one
    return `${from > 0 ? `(${from} earlier message${from === 1 ? ' is' : 's are'} left out to keep this short. \`crew task show ${task.id}\` shows the recent ones.)\n` : ''}${lines.slice(from).join('\n')}`
  }
  brief(task, member) {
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
      '',
      'The conversation on this task so far:',
      this.threadText(task) || '(nothing yet)',
      '',
      'Chain of command. These rules are not optional:',
      `- Orders come down one level at a time and reports go up one level at a time. Never skip a level in either direction. You take orders only from ${boss}${top ? '' : ' (and from the owner, who is at the very top)'}.`,
      reports.length ? '- You give orders only to the agents directly under your command. The board refuses an order to anyone else. If the work belongs further down, give it to your own report and let them pass it down.' : '',
      '- Stay in your lane: carry out the order you were given, all of it and nothing else. Do not take over a job that belongs to another agent.',
      '- The order says what is wanted and why. How to do it is yours to decide: use your own judgement and do not come back to ask how.',
      reports.length ? '- You answer for everything done under you. Check what your reports send back before you pass it up. If it is not good enough, comment on their task with what is wrong and it goes back to them.' : '',
      reports.length ? '- Write every order (the --body of a subtask) in this form: MISSION: what must be done, in one sentence. WHY: what it is for. LIMITS: where to work and what not to touch. REPORT BACK: exactly what you want to see when it is done.' : '',
      '- When you stop, your final reply is your report up the chain. Keep it short and factual, in this form: RESULT: done, partly done or not done. DONE: what was actually done and where it is. PROBLEMS: anything that went wrong or is unsure. NEXT: what is needed now, if anything.',
      top ? '- If you cannot carry out an order, say so at once: ask the owner with `crew ask`, or set the task to blocked with the reason.'
        : `- If you cannot carry out an order, say so at once: set the task to blocked with the reason. ${boss} is woken and decides, or passes it up. You do not go to the owner yourself.`,
      top ? [
        '',
        'Writing for the owner. The owner reads your final reply, every `crew ask` question and every blocked note, and decides from them. The owner is not a programmer:',
        '- Use plain everyday language. No code, no file or function names, no jargon and no abbreviations, unless the owner used them first. If a technical thing must be named, say in a few words what it is for.',
        '- Start with what the owner needs to know or decide, in one or two sentences. Then say what it means for them, not how it was done.',
        '- Whenever something is theirs to check or decide, lay out the choices as a short numbered list. For each one say what happens if they pick it and what it costs them in time, money or risk.',
        '- Always say which choice you recommend and why, in one sentence, so the owner can answer with a number or "go with yours".',
        '- Ask one thing at a time. Details for your own agents belong in their orders, not here.',
      ].join('\n') : '',
      '',
      'How to work:',
      '- Do the task. Your final reply is posted on the task as your comment, so make it the result or a clear status.',
      '- These shell commands talk to the task board:',
      '    crew comment "text"                          post a progress note on this task',
      '    crew status done|in_review|blocked --note "why"   say where this task stands when you stop',
      '    crew goals                                   list the goals and projects',
      reports.length ? '    crew task new --to <agent> "title" --body "details"   hand a subtask to one of your reports; you are woken when it finishes' : '',
      reports.some(report => report.stepUp?.length) ? '        add --hard only for a part that is truly difficult: it then starts on that agent\'s strongest model, which costs more' : '',
      reports.length ? '    crew status done --task T-n                  accept a subtask you handed out, once you have checked it' : '',
      reports.length ? '    crew comment "what is wrong" --task T-n      send a subtask back to the report who did it' : '',
      task.copy && reports.length ? '    crew merge T-n                               bring a finished subtask\'s files into your copy, after you have checked it' : '',
      '    crew tasks                                   list the tasks',
      '    crew search "words"                          find earlier tasks and what was said or decided on them',
      top ? '    crew ask "question"                          ask the owner for approval or a decision: plain words, numbered choices, your recommendation' : '',
      reports.length ? '- You have agents under you, so run this as a team, not one step at a time. First split the task into parts. Every part that does not need the result of another part goes out NOW, in this run, each to a different report where you can, so they work at the same time. `crew task new` returns straight away, so call it once per part, one after the other, before you stop. Hold back only a part that truly needs another part\'s result, and say which.' : '',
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
    const name = worker.member ?? worker.name
    if (task.activeRun === worker.id) delete task.activeRun
    // did this run add anything to the copy since its last merge? Only then is it "not merged" again
    if (task.copy?.merged && existsSync(task.copy.dir)) { try { saveCopy(task.copy.dir, `${task.id}: work saved when a run ended`); if (!this.allMerged(task)) delete task.copy.merged } catch { delete task.copy.merged } }
    // a conversation belongs to the tool it was held with: if the task has moved up a step since this run began, it is not kept
    const runner = this.agent(name)
    if (worker.looped) delete task.sessions[name] // a conversation that went round in circles is not taken up again: the next try starts fresh
    else if (worker.sessionId && (!runner || (worker.level ?? 0) === this.levelOf(task, runner))) task.sessions[name] = worker.sessionId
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
        else this.setStatus(task, 'in_review', 'board', `${name} stopped without setting a status`)
      }
    } else if (worker.status === 'stopped') {
      this.note(task, name, 'run', `was stopped${cost}`, { run: worker.id })
      if (worker.stopWhy) {
        // stopped by the watchdog, not by a person: the task is stuck and whoever handed it out should know
        delete task.tellLater
        if (!CLOSED.has(task.status)) { if (task.status === 'blocked') this.tell(task, 'board'); else this.setStatus(task, 'blocked', 'board', `${name}'s run was stopped because ${worker.stopWhy}. Comment on the task to let it try again.`) }
      } else if (!CLOSED.has(task.status) && !this.closed) {
        // Stopped by a budget: the task waits, says why, and goes on by itself when the budget is raised.
        // Stopped by a person: the task is marked stuck and its boss's task gets the note, so nobody waits for it for
        // ever. But nobody is started because of it: a stop is a brake, and must never set another agent going.
        if (!(task.waiting && /so its run was stopped$/.test(task.waiting))) {
          delete task.tellLater
          this.noWake = true
          try { if (task.status === 'blocked') this.tell(task, 'board'); else this.setStatus(task, 'blocked', 'board', `${name}'s run was stopped. Comment on the task to let it carry on.`) } finally { this.noWake = false }
        }
      }
    } else {
      const events = this.crew.eventsOf(worker.id)
      const reason = whyFailed(events)
      const tail = events.slice(-6).map(event => keepImportant(String(event.text ?? ''), 300)).join('\n')
      this.note(task, name, 'run', `run failed${cost}: ${lowerFirst(reason.words)}\n${tail}`, { run: worker.id })
      delete task.sessions[name] // start fresh next time rather than resume a broken session
      // what it ran on may be out of credit, signed out or simply not up to it: the next thing on its list gets a try
      if (!CLOSED.has(task.status) && same(name, task.assignee) && this.stepUp(task, 'its run failed')) task.pendingWake = true
      else if (!CLOSED.has(task.status)) {
        // the page offers Try again for it; nothing here tries again by itself
        task.failed = { why: reason.why, words: reason.words, run: worker.id }
        this.setStatus(task, 'blocked', 'board', `${name}'s run failed: ${lowerFirst(reason.words)}`)
      }
    }
    // something came in during the run. After a run that ended by itself the agent is woken with it; after a stop
    // it is not, and the mark must not stay behind: the task would look busy for ever to whoever waits for it.
    const again = task.pendingWake && worker.status !== 'stopped' && !(worker.status !== 'done' && task.status === 'blocked')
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
      this.note(task, 'you', 'answer', `${approved ? 'Approved' : 'Denied'}${approval.note ? `: ${approval.note}` : ''} (answer to ${approval.by}: "${clip(approval.text, 200)}")`)
      if (!waited.length) this.wake(task) // nobody was waiting on the line, so wake the agent with the answer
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
      if (this.ownersToCheck(task)) count++
      else if (task.status === 'blocked' && !this.withBoss(task)) count++
    }
    return count
  }

  // ---- views
  summary(task) {
    const { id, title, status, assignee, parent, createdBy, createdAt, updatedAt, waiting, goal, project } = task
    const copy = task.copy ? { branch: task.copy.branch, merged: Boolean(task.copy.merged) } : undefined
    const running = task.activeRun && this.crew.get(task.activeRun)?.status === 'running' ? task.activeRun : undefined
    const member = assignee ? this.agent(assignee) : undefined, step = member ? this.stepOf(task, member) : undefined
    // `on` is set only when the task has moved up its agent's list: what it runs on now
    const view = { id, title, status, assignee, parent, createdBy, createdAt, updatedAt, waiting, goal, project, copy, running, hard: task.hard, on: step ? (step.model ? `${step.cli} · ${step.model}` : step.cli) : undefined, comments: task.thread.filter(entry => entry.kind === 'comment').length }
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
    return { ...this.summary(task), description: task.description, cwd: task.cwd, thread: task.thread,
      subtasks: this.children(task.id).map(child => this.summary(child)),
      runs: task.runs.map(id => this.crew.get(id)).filter(Boolean).map(worker => this.crew.summary(worker)) }
  }
  agents() {
    return this.crew.team.map(member => {
      const runs = this.crew.running().filter(worker => worker.member === member.name)
      return { ...member, spendUsd: this.spend(member.name), running: runs.map(worker => ({ id: worker.id, taskId: worker.taskId, lastLine: worker.lastLine })),
        openTasks: this.list().filter(task => task.assignee === member.name && !CLOSED.has(task.status)).length }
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
