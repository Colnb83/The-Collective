// The board, end to end, against a throwaway state folder. The agents are a tiny shell command that waits a moment
// and prints a report, so nothing real is started and the live state is never touched.
// Run with: node test/board.test.mjs
import './tidy.mjs'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { Crew } from '../lib/crew.js'
import { Board, MAX_THREAD, THREAD_HEAD_KEEP, trimThread, whyFailed } from '../lib/board.js'

let passed = 0
const ok = name => { passed++; console.log(`ok   ${name}`) }
const until = async (check, what, ms = 8000) => {
  for (const end = Date.now() + ms; Date.now() < end; ) { if (check()) return; await new Promise(resolve => setTimeout(resolve, 25)) }
  assert.fail(`timed out waiting for: ${typeof what === "function" ? what() : what}`)
}
const quiet = crew => until(() => !crew.running().length, 'every run to end')
/** A collective of Boss with W1 and W2 under it, and Lone who reports to nobody. Each run takes `seconds`, or is the shell `script` given. */
const make = ({ maxRunning = 12, seconds = 0.2, script = `sleep ${seconds}; echo report`, dir = mkdtempSync(join(tmpdir(), 'board-check-')) } = {}) => {
  const crew = new Crew({ stateDir: dir, maxRunning })
  const board = new Board(crew)
  crew.addRunner({ id: 'fake', bin: 'sh', argv: ['-c', script, '{prompt}'] })
  crew.setTeam([{ name: 'Boss', cli: 'fake' }, { name: 'W1', cli: 'fake', reportsTo: 'Boss' }, { name: 'W2', cli: 'fake', reportsTo: 'Boss' }, { name: 'Lone', cli: 'fake' }])
  return { crew, board, dir }
}
/** A throwaway git project folder with one saved starting file. */
const makeRepo = () => {
  const repo = mkdtempSync(join(tmpdir(), 'board-attempts-repo-'))
  const git = (...args) => execFileSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { encoding: 'utf8' }).trim()
  git('init', '-q', '-b', 'main'); writeFileSync(join(repo, 'readme.txt'), 'start\n'); git('add', '-A'); git('commit', '-q', '-m', 'start')
  return { repo, git }
}
/** A board with four workers under Boss, its own git project, and a stand-in that writes a file named after the agent. */
const attemptSetup = ({ argv = ['-c', 'echo "by $CREW_AGENT" > "$CREW_AGENT.txt"; echo report', '{prompt}'], ...rest } = {}) => {
  const { repo, git } = makeRepo()
  const made = make(rest)
  made.crew.addRunner({ id: 'fake', bin: 'sh', argv })
  made.crew.setTeam([{ name: 'Boss', cli: 'fake' }, { name: 'W1', cli: 'fake', reportsTo: 'Boss' }, { name: 'W2', cli: 'fake', reportsTo: 'Boss' }, { name: 'W3', cli: 'fake', reportsTo: 'Boss' }, { name: 'W4', cli: 'fake', reportsTo: 'Boss' }])
  made.repo = repo; made.git = git; made.project = made.board.saveProject({ name: 'app', cwd: repo, isolate: true })
  return made
}
/** A throwaway git repository with one commit, for tasks that work in their own copy of a project. */
const newRepo = () => {
  const repo = mkdtempSync(join(tmpdir(), 'board-repo-'))
  const git = (...args) => execFileSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { encoding: 'utf8' }).trim()
  git('init', '-q', '-b', 'main'); writeFileSync(join(repo, 'a.txt'), 'one\n'); git('add', '-A'); git('commit', '-q', '-m', 'start')
  return { repo, git }
}
/** True while the task's own run is going. */
const working = (crew, task) => Boolean(task.activeRun) && crew.get(task.activeRun)?.status === 'running'
/** Each run adds a line to a file named after its agent, in whatever folder it is started in, then reports. */
const WRITES = 'date +%N >> "$CREW_AGENT.txt"; echo report'

{ // ---- a task that finds every place taken waits its turn and then starts by itself
  const { crew, board } = make({ maxRunning: 1 })
  const first = board.create({ title: 'first', assignee: 'W1', by: 'you' })
  const second = board.create({ title: 'second', assignee: 'W2', by: 'you' })
  assert.equal(second.runs.length, 0)
  assert.equal(second.queued, true)
  assert.match(second.waiting, /free place/)
  ok('a task that finds the team full is queued, and says why')
  await until(() => second.runs.length === 1, 'the queued task to start')
  assert.equal(second.waiting, undefined)
  assert.equal(second.queued, undefined)
  await until(() => first.status === 'in_review' && second.status === 'in_review', 'both to finish')
  ok('it starts by itself when a place comes free')
  const third = board.create({ title: 'third', assignee: 'W1', by: 'you' }), fourth = board.create({ title: 'fourth', assignee: 'W2', by: 'you' })
  board.update(fourth.id, { by: 'you', status: 'cancelled' })
  await until(() => third.status === 'in_review', 'the third to finish')
  await quiet(crew)
  assert.equal(fourth.runs.length, 0)
  assert.equal(fourth.queued, undefined)
  ok('a queued task that was cancelled meanwhile is not started')
  board.stop()
}

{ // ---- a boss whose reports have all handed in does not sit "in progress" for ever
  const { crew, board } = make()
  const top = board.create({ title: 'top', assignee: 'Boss', by: 'you' })
  const part = board.create({ title: 'part', assignee: 'W1', by: 'Boss', parent: top.id })
  await until(() => part.status === 'in_review', 'the part to be handed in')
  await until(() => top.status === 'in_review', 'the boss task to move on')
  await quiet(crew)
  assert.equal(top.status, 'in_review')
  ok('a boss task moves to review once every part is handed in and the boss has stopped')

  // The boss sends the part back: it is worked on again, and the boss hears when it is handed in again.
  const runsBefore = top.runs.length
  board.update(top.id, { by: 'you', status: 'in_progress' })
  await quiet(crew)
  board.comment(part.id, { by: 'Boss', text: 'Not good enough: do it again.' })
  assert.equal(part.status, 'in_progress')
  await until(() => part.status === 'in_review', 'the part to be handed in again')
  await until(() => top.runs.length > runsBefore + 1, 'the boss to be woken about it')
  await quiet(crew)
  ok('a part sent back by a comment is reworked and reported up again')
  board.stop()
}

{ // ---- the owner can leave a note on a task without waking anybody
  const { crew, board } = make({ seconds: 0.05 })
  const task = board.create({ title: 'draft', assignee: 'W1', by: 'you' })
  await until(() => task.status === 'in_review', 'the task to be handed in')
  await quiet(crew)
  const runs = task.runs.length
  const note = board.comment(task.id, { by: 'you', text: 'Looks fine, will accept tomorrow.', quiet: true })
  assert.equal(note.quiet, true)
  assert.equal(task.status, 'in_review')
  assert.equal(task.runs.length, runs)
  assert.equal(crew.running().length, 0)
  ok('a note leaves the task in review and wakes nobody')
  board.comment(task.id, { by: 'you', text: 'Please redo the ending.' })
  assert.equal(task.status, 'in_progress')
  await until(() => task.runs.length === runs + 1, 'the agent to be woken')
  assert.match(board.threadText(task), /will accept tomorrow/)
  ok('an ordinary comment still sends it back, and the agent sees the earlier note')
  await quiet(crew); board.stop()
}

{ // ---- a boss that stops while a part is still blocked passes the problem up
  const { crew, board } = make()
  const top = board.create({ title: 'top', assignee: 'Boss', by: 'you' })
  const part = board.create({ title: 'part', assignee: 'W1', by: 'Boss', parent: top.id })
  board.update(part.id, { by: 'W1', status: 'blocked', note: 'need the password' })
  await until(() => top.status === 'blocked', 'the block to travel up')
  await quiet(crew)
  assert.match(top.thread.findLast(entry => entry.kind === 'status').text, new RegExp(`${part.id} is still blocked`))
  ok('a boss that stops with a part still blocked becomes blocked itself')
  board.stop()
}

{ // ---- who may give orders, and who may touch which task
  const { crew, board } = make({ seconds: 0.05 })
  const mine = board.create({ title: 'mine', assignee: 'W1', by: 'you' })
  const other = board.create({ title: 'other', assignee: 'W2', by: 'you' })
  const lone = board.create({ title: 'lone', assignee: 'Lone', by: 'you' })
  assert.throws(() => board.create({ title: 'x', assignee: 'W2', by: 'W1' }), /not under your command/)
  assert.throws(() => board.update(mine.id, { by: 'W1', assignee: 'W2' }), /not under your command/)
  assert.equal(board.update(other.id, { by: 'Boss', assignee: 'W1' }).assignee, 'W1')
  assert.equal(board.update(other.id, { by: 'you', assignee: 'W2' }).assignee, 'W2')
  ok('an agent cannot pass a task to someone outside its own command; a boss and the owner can')
  assert.equal(board.allows(mine, { member: 'W1', taskId: mine.id }), true)
  assert.equal(board.allows(other, { member: 'W1', taskId: mine.id }), false)
  assert.equal(board.allows(other, { member: 'Boss' }), true)
  assert.equal(board.allows(lone, { member: 'Boss' }), false)
  assert.equal(board.allows(mine, { taskId: mine.id }), true)
  assert.equal(board.allows(other, { taskId: mine.id }), false)
  ok('an agent may touch its own task and its direct reports\' tasks, and nobody else\'s')
  await quiet(crew)
  board.stop()
}

{ // ---- nothing is lost or left looking busy across a restart
  const first = make({ seconds: 30 })
  const task = first.board.create({ title: 'long', assignee: 'W1', by: 'you' })
  assert.ok(task.activeRun)
  first.crew.saveNow(); first.board.stop() // as when DSH shuts down
  assert.ok(JSON.parse(readFileSync(join(first.dir, 'board.json'), 'utf8')).tasks.some(entry => entry.id === task.id))
  ok('stopping the board writes down what was not saved yet')
  const crew = new Crew({ stateDir: first.dir }), board = new Board(crew)
  const again = board.get(task.id)
  assert.equal(again.activeRun, undefined)
  assert.match(again.waiting, /cut off when DSH restarted/)
  assert.match(again.thread.at(-1).text, /cut off when DSH restarted/)
  assert.equal(again.queued, true, 'and it is queued to carry on by itself, with nobody needing to comment')
  ok('a task whose run was cut off by a restart says so, and carries on by itself')
  {
    // a normal shutdown stops the runs (status stopped, not lost): their tasks carry on too
    const one = make({ seconds: 30 })
    const job = one.board.create({ title: 'long', assignee: 'W1', by: 'you' })
    one.crew.close(); await quiet(one.crew); one.board.stop()
    const crew2 = new Crew({ stateDir: one.dir }), board2 = new Board(crew2)
    const back = board2.get(job.id)
    assert.match(back.waiting ?? '', /carries on by itself/)
    assert.equal(back.queued, true)
    board2.stop(); crew2.stopAll()
    ok('runs stopped by a normal shutdown carry on by themselves at the next start')
  }
  first.crew.stopAll(); await quiet(first.crew); board.stop()
}

{ // ---- renaming an agent keeps its tasks, its reports and its place in the chain
  const { crew, board } = make({ seconds: 0.05 })
  const task = board.create({ title: 'mine', assignee: 'W1', by: 'you' })
  await quiet(crew)
  const runs = crew.list().filter(worker => worker.member === 'W1').length
  crew.setTeam(crew.team.map(member => member.name === 'Boss' ? { ...member, name: 'Chief', was: 'Boss' } : member.name === 'W1' ? { ...member, name: 'Worker-One', was: 'W1' } : member))
  assert.equal(task.assignee, 'Worker-One')
  assert.equal(crew.member('Worker-One').reportsTo, 'Chief')
  assert.equal(crew.member('W2').reportsTo, 'Chief')
  assert.equal(crew.list().filter(worker => worker.member === 'Worker-One').length, runs)
  assert.ok(task.sessions['Worker-One'] === undefined || !('W1' in task.sessions))
  ok('a renamed agent keeps its tasks and runs, and its reports follow it')
  board.stop()
}

{ // ---- budgets: a month's run limit, a cap for the whole collective, and a pause that lifts by itself
  const { crew, board } = make({ seconds: 0.05 })
  crew.setTeam(crew.team.map(member => member.name === 'W1' ? { ...member, maxRunsMonth: 1 } : member))
  const first = board.create({ title: 'first', assignee: 'W1', by: 'you' })
  await quiet(crew)
  const second = board.create({ title: 'second', assignee: 'W1', by: 'you' })
  assert.equal(second.runs.length, 0)
  assert.match(second.waiting, /reached its budget/)
  assert.equal(crew.member('W1').pausedWhy, 'budget')
  ok('an agent that has used its runs for the month is paused, whatever tool it runs on')
  crew.setTeam(crew.team.map(member => member.name === 'W1' ? { ...member, maxRunsMonth: 5, paused: true, pausedWhy: 'budget' } : member))
  board.wake(second)
  assert.equal(second.runs.length, 1)
  assert.equal(crew.member('W1').paused, undefined)
  ok('a budget pause lifts by itself once there is room again')
  await quiet(crew)
  for (const worker of crew.list()) worker.costUsd = 2 // pretend each run cost two dollars
  board.setSettings({ budgetUsd: 3 })
  const third = board.create({ title: 'third', assignee: 'W2', by: 'you' })
  assert.equal(third.runs.length, 0)
  assert.match(third.waiting, /collective has spent its \$3 budget/)
  board.setSettings({ budgetUsd: 0 })
  assert.equal(third.runs.length, 1)
  board.setSettings({ maxRunning: 30 }); assert.equal(crew.maxRunning, 30)
  board.setSettings({ maxRunning: '' }); assert.equal(crew.maxRunning, 12)
  ok('a cap for the whole collective holds every agent back, and lifting it lets them go on')
  await quiet(crew); board.stop()
}

{ // ---- a boss is not stopped for receiving the work it handed out, and a huge thread is cut to size
  const { crew, board } = make({ seconds: 0.02 })
  board.setSettings({ gatherMinutes: 0, freshAfterRuns: 0 }) // this counts every run the boss makes
  const top = board.create({ title: 'top', assignee: 'Boss', by: 'you' })
  await quiet(crew)
  for (let index = 0; index < 5; index++) board.create({ title: `part ${index}`, assignee: index % 2 ? 'W1' : 'W2', by: 'Boss', parent: top.id })
  await quiet(crew)
  for (let index = 0; index < 20 && top.status !== 'blocked'; index++) { board.setStatus(top, 'in_progress', 'board'); board.wake(top); await quiet(crew) }
  const runs = top.thread.filter(entry => entry.kind === 'run' && entry.text === 'started working').length
  assert.equal(top.status, 'blocked')
  assert.ok(runs > 12 && runs <= 22, `a boss with five parts gets more than 12 runs, got ${runs}`)
  ok('the run limit grows with the parts a boss handed out, and still stops a runaway')
  const long = board.create({ title: 'long', by: 'you' })
  for (let index = 0; index < 60; index++) board.note(long, 'you', 'comment', `message ${index} ${'x'.repeat(3000)}`)
  const text = board.threadText(long)
  assert.ok(text.length < 62000, `capped, got ${text.length}`)
  assert.match(text, /earlier messages are left out/)
  assert.match(text, /message 59 /)
  assert.doesNotMatch(text, /message 0 /)
  ok('a very long thread keeps its newest part and says the start was left out')
  board.stop()
}

{ // ---- each task in its own copy of the project: no overwriting, work comes back by merging, changes are listed
  const repo = mkdtempSync(join(tmpdir(), 'board-repo-'))
  const git = (...args) => execFileSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { encoding: 'utf8' }).trim()
  git('init', '-q', '-b', 'main'); writeFileSync(join(repo, 'readme.txt'), 'start\n'); git('add', '-A'); git('commit', '-q', '-m', 'start')
  const dir = mkdtempSync(join(tmpdir(), 'board-check-'))
  const crew = new Crew({ stateDir: dir }), board = new Board(crew)
  // each agent writes a file named after itself into whatever folder it is started in
  crew.addRunner({ id: 'fake', bin: 'sh', argv: ['-c', 'echo "by $CREW_AGENT" > "$CREW_AGENT.txt"; [ "$CREW_AGENT" = Boss ] || echo "$CREW_AGENT was here" >> readme.txt; echo report', '{prompt}'] })
  crew.setTeam([{ name: 'Boss', cli: 'fake' }, { name: 'W1', cli: 'fake', reportsTo: 'Boss' }, { name: 'W2', cli: 'fake', reportsTo: 'Boss' }])
  const project = board.saveProject({ name: 'app', cwd: repo, isolate: true })
  const top = board.create({ title: 'top', assignee: 'Boss', by: 'you', project: project.id })
  const one = board.create({ title: 'one', assignee: 'W1', by: 'Boss', parent: top.id }), two = board.create({ title: 'two', assignee: 'W2', by: 'Boss', parent: top.id })
  await until(() => one.status === 'in_review' && two.status === 'in_review', () => `both parts to be handed in: ${[top, one, two].map(task => `${task.status} ${task.waiting ?? ''} ${task.thread.at(-1).text}`).join(' / ')}`)
  await quiet(crew)
  assert.ok(top.copy && one.copy && two.copy)
  assert.notEqual(one.copy.dir, two.copy.dir)
  assert.equal(existsSync(join(repo, 'W1.txt')), false)
  assert.equal(readFileSync(join(repo, 'readme.txt'), 'utf8'), 'start\n')
  ok('each task works in its own copy, and the project folder is not touched')
  const changed = board.changes(one.id)
  assert.equal(changed.own, true)
  assert.deepEqual(changed.files.map(file => file.path).sort(), ['W1.txt', 'readme.txt'])
  assert.match(changed.diff, /W1 was here/)
  ok('the files a task changed are listed, new files included')
  assert.match(top.thread.findLast(entry => entry.text.includes('collective merge')).text, /collective merge T-\d/)
  board.merge(one.id, 'Boss')
  assert.equal(readFileSync(join(top.copy.dir, 'W1.txt'), 'utf8'), 'by W1\n')
  assert.throws(() => board.merge(two.id, 'Boss'), /clashes with other work in: readme.txt/)
  assert.equal(git('-C', top.copy.dir, 'status', '--porcelain'), '')
  ok('a part merges into its boss\'s copy, and a clash is refused and leaves that copy clean')
  const brought = board.bring(two.id, { into: one.id, by: 'W1' })
  assert.match(brought.branch, new RegExp(`/${two.id}$`))
  assert.equal(git('-C', one.copy.dir, 'show', `${brought.branch}:W2.txt`), 'by W2')
  assert.equal(git('-C', two.copy.dir, 'status', '--porcelain'), '', 'the other copy is not touched')
  assert.throws(() => board.bring(two.id, { into: one.id, by: 'W2' }), /W1's task, not yours/)
  assert.throws(() => board.bring(one.id, { into: one.id, by: 'W1' }), /your own task/)
  ok('an agent brings another task\'s saved work into its own copy as a branch, with no access outside its copy')
  const merged = board.bring(two.id, { into: one.id, by: 'W1', merge: true })
  assert.equal(merged.merged, false, 'both changed readme.txt, so it clashes')
  assert.deepEqual(merged.clash, ['readme.txt'])
  assert.match(readFileSync(join(one.copy.dir, 'readme.txt'), 'utf8'), /<<<<<<</, 'the clash is left in the file to settle')
  writeFileSync(join(one.copy.dir, 'readme.txt'), 'start\nW1 was here\nW2 was here\n')
  git('-C', one.copy.dir, 'add', '-A'); git('-C', one.copy.dir, 'commit', '-q', '--no-edit')
  assert.equal(git('-C', one.copy.dir, 'show', 'HEAD:W2.txt'), 'by W2', 'once settled and saved, the other work is in')
  ok('collective bring --merge merges for the agent; a clash is left in the files to settle and the next save completes it')
  board.update(one.id, { by: 'Boss', status: 'done' })
  board.merge(top.id, 'you')
  assert.equal(readFileSync(join(repo, 'W1.txt'), 'utf8'), 'by W1\n')
  assert.match(readFileSync(join(repo, 'readme.txt'), 'utf8'), /W1 was here/)
  assert.equal(readFileSync(join(repo, 'Boss.txt'), 'utf8'), 'by Boss\n')
  assert.equal(board.summary(top).copy.merged, true)
  ok('the owner merges the finished work into the project')
  const plain = board.create({ title: 'plain', by: 'you', cwd: repo })
  writeFileSync(join(repo, 'loose.txt'), 'x')
  const shared = board.changes(plain.id)
  assert.equal(shared.own, false); assert.ok(shared.files.some(file => file.path === 'loose.txt' && file.fresh)); assert.match(shared.note, /shared/)
  ok('a task in a shared folder shows what is not yet committed there, and says it is shared')
  await quiet(crew); board.stop()
}

{ // ---- a failed run says why in plain words, and the page can offer Try again
  const { crew, board } = make()
  crew.addRunner({ id: 'signedout', bin: 'sh', argv: ['-c', 'sleep 0.1; echo "Error: 401 Unauthorized" >&2; exit 1', '{prompt}'] })
  crew.addRunner({ id: 'boom', bin: 'sh', argv: ['-c', 'sleep 0.1; echo boom; exit 1', '{prompt}'] })
  crew.setTeam([...crew.team, { name: 'Out', cli: 'signedout' }, { name: 'Odd', cli: 'boom' }])
  const out = board.create({ title: 'needs a sign-in', assignee: 'Out', by: 'you' })
  const odd = board.create({ title: 'goes boom', assignee: 'Odd', by: 'you' })
  await until(() => out.status === 'blocked' && odd.status === 'blocked', 'both runs to fail')
  await quiet(crew)
  const stuck = out.thread.findLast(entry => entry.kind === 'status').text
  assert.match(stuck, /Out's run failed: the tool it runs on could not sign in\. Sign in to that tool again/)
  const run = out.thread.findLast(entry => entry.kind === 'run').text
  assert.match(run, /^run failed: the tool it runs on could not sign in/, 'the run note still starts with "run failed"')
  assert.match(run, /401 Unauthorized/, 'and the raw lines are still there')
  const summary = board.summary(out)
  assert.equal(summary.failed.why, 'sign-in')
  assert.match(summary.failed.words, /^The tool it runs on could not sign in\./)
  assert.equal(board.detail(out).failed.why, 'sign-in')
  assert.match(summary.note.text, /^Out's run failed: the tool it runs on could not sign in/, 'the Inbox gets the reason it is stuck')
  assert.equal(summary.note.by, 'board')
  assert.match(odd.thread.findLast(entry => entry.kind === 'status').text, /an error The Collective does not recognise/)
  assert.equal(board.summary(odd).failed.why, 'unknown')
  ok('a failed run says why in plain words, keeps "run failed" and the raw lines, and the stuck task carries failed')
  assert.equal(out.runs.length, 1, 'nothing tries again by itself')
  board.comment(out.id, { by: 'you', text: 'Try again' })
  assert.equal(out.status, 'in_progress')
  assert.equal(board.summary(out).failed, undefined, 'it is gone as soon as a new run starts')
  await quiet(crew)
  ok('nothing retries by itself, and failed goes once the task is tried again')
  board.stop()
}

{ // ---- whyFailed: one line per rule, and ordinary words that must not match
  const failed = (text, kind = 'note') => whyFailed([{ kind: 'tool', text: 'run: npm test' }, { kind, text }, { kind: 'error', text: 'ended with exit code 1' }]).why
  const table = [
    ['Error: 401 Unauthorized', 'sign-in'], ['You are not logged in. Please run /login', 'sign-in'], ['Invalid API key provided', 'sign-in'],
    ['Authentication failed for this account', 'sign-in'],
    ['You have reached your usage limit', 'limit'], ['insufficient_quota: You exceeded your current quota', 'limit'],
    ['HTTP 429 Too Many Requests', 'limit'], ['Your credit balance is too low', 'limit'],
    ['sh: 1: mytool: command not found', 'not-found'], ['spawn mytool ENOENT', 'not-found'],
    ["'mytool' is not recognized as an internal or external command", 'not-found'],
    ['Error: unknown model "gpt-x-99"', 'model'], ['model_not_found', 'model'], ['The model `mega-1` does not exist', 'model'],
    ['getaddrinfo ENOTFOUND api.example.com', 'connection'], ['connect ECONNREFUSED 127.0.0.1:443', 'connection'],
    ['curl: (6) Could not resolve host: example.com', 'connection'], ['TypeError: fetch failed', 'connection'],
    ['dsh: TRANSPORT: DeepSeek Messages transport failed', 'connection'],
    ['error: failed to run prompt: Prompt turn ended with reason: failed', 'limit'],
    ['"message": "API error (status 402 Payment Required): Grok Build usage balance exhausted"', 'limit'],
    ['model listing from https://api.deepseek.com/models failed (LlmError: could not reach https://api.deepseek.com/models)', 'connection'],
    ['"message": "The model did not answer within 300s, the headless retry deadline.", "error_kind": "retry_deadline"', 'connection'],
    ['dsh: session "28cc2f98-f12b" does not exist; omit --session-id to start a new Session', 'session'],
    ['ENOSPC: no space left on device, write', 'disk'], ['write error: No space left on device', 'disk'],
    ["You've hit your limit · resets 3pm (Europe/London)", 'limit'], ['Claude usage limit reached. Your limit will reset at 5pm.', 'limit'],
    ["You're out of extra usage · resets Friday", 'limit'], ['"rateLimitType": "seven_day"', 'limit'], ['"rateLimitType":"seven_day_opus","status":"rejected"', 'limit'],
    ['{"type":"error","error":{"type":"rate_limit_error","message":"This request would exceed your limit"}}', 'limit'],
    ['grok: request failed: quota exhausted for this billing period', 'limit'], ['grok: API error (HTTP 429)', 'limit'], ['grok: rate limit exceeded, retry later', 'limit'],
    ['kimi: quota exceeded for this account', 'limit'], ['kimi: you have reached the usage limit of your plan', 'limit'],
    ['[API Error: {"error":{"code":429,"status":"RESOURCE_EXHAUSTED"}}]', 'limit'], ['gemini: resource_exhausted', 'limit'],
    ['Quota exceeded for quota metric "Generate Content API requests per minute"', 'limit'], ['Your quota has been exhausted for today', 'limit'],
    ['{"error": "quota", "message": "try again tomorrow"}', 'limit'], ['error: quota_exceeded', 'limit'], ['error: quota', 'limit'], ['{"error": "quota"}', 'limit'],
    ['boom', 'unknown'],
  ]
  for (const [text, why] of table) assert.equal(failed(text), why, `"${text}" should be ${why}`)
  for (const text of [
    'I looked at the network settings and the authentication module.',
    'The model works well; the network code is fine.',
    'Updated the billing page and the rate limit docs.',
    'Line 401 of the file has a typo.',
    'The command was found and the disk has room.',
    'The quota of samples in the plan is 12.',
    'See page 429 for the diagram.',
    'The team hit its stride this week.',
    'Resources are exhausted after the long meeting.',
    'seven days of work remain.',
    'error: quotation marks are wrong', 'code: quotation', 'reason: quotas were discussed', 'I fixed the type: quotation mark',
  ]) assert.equal(failed(text, 'say'), 'unknown', `ordinary text must not match: ${text}`)
  assert.equal(whyFailed([{ kind: 'tool', text: 'run: grep "401 Unauthorized" log.txt' }]).why, 'unknown', 'a command it ran is not read')
  assert.equal(whyFailed([{ kind: 'note', text: 'Error: 401 Unauthorized' }, ...Array.from({ length: 40 }, () => ({ kind: 'say', text: 'ok' }))]).why, 'unknown', 'only the last lines are read')
  assert.equal(whyFailed(undefined).why, 'unknown')
  for (const [, why] of table) assert.ok(whyFailed([{ kind: 'error', text: table.find(row => row[1] === why)[0] }]).words.length > 20)
  ok('whyFailed() names each reason from fixed words, and does not guess from ordinary text')
}

{ // ---- tasks in review or stuck carry the latest words for the Inbox; other tasks carry none
  const { crew, board } = make()
  const long = `Here is my report. ${'All of it checked. '.repeat(60)}The end.`
  crew.addRunner({ id: 'talker', bin: 'sh', argv: ['-c', `sleep 0.4; printf '%s' "${long}"`, '{prompt}'] })
  crew.setTeam([...crew.team, { name: 'Talker', cli: 'talker' }])
  const task = board.create({ title: 'talks a lot', assignee: 'Talker', by: 'you' })
  board.comment(task.id, { by: 'Talker', text: 'first words' })
  board.comment(task.id, { by: 'Talker', text: 'second words' })
  assert.equal(board.summary(task).says, undefined, 'a task being worked on carries none')
  await until(() => task.status === 'in_review', 'the hand-in')
  await quiet(crew)
  const summary = board.summary(task)
  assert.equal(summary.says.by, 'Talker')
  assert.ok(summary.says.at)
  assert.ok(summary.says.text.startsWith('Here is my report.'), 'the newest words, the hand-in, not the earlier comments')
  assert.ok(summary.says.text.length <= 610, `capped: ${summary.says.text.length}`)
  assert.equal(summary.says.more, true)
  assert.deepEqual({ by: summary.note.by, text: summary.note.text }, { by: 'board', text: 'Talker stopped without setting a status' })
  assert.ok(summary.note.at)
  assert.equal(summary.failed, undefined)
  board.comment(task.id, { by: 'Talker', text: 'short' })
  assert.deepEqual([board.summary(task).says.text, board.summary(task).says.more], ['short', false])
  const todo = board.create({ title: 'nobody on it', by: 'you' })
  const plain = board.summary(todo)
  assert.equal(plain.says, undefined); assert.equal(plain.note, undefined); assert.equal(plain.failed, undefined)
  assert.ok(!('says' in plain) && !('note' in plain) && !('failed' in plain), 'a to-do task carries none of it')
  ok('a task in review carries its agent\'s newest words, capped, with who and when, and its latest status note; a to-do task none')
  board.stop()
}

{ // ---- a finished run gives back its pass
  const { crew, board } = make({ seconds: 0.05 })
  const worker = crew.start({ cli: 'fake', prompt: 'x' }, { kind: 'session', id: 's' })
  assert.equal(crew.tickets.size, 1)
  await quiet(crew)
  assert.equal(crew.tickets.size, 0)
  assert.equal(crew.isUnder(worker.id, worker.id), true)
  ok('a run\'s pass is dropped when it ends')
  board.stop()
}

{ // ---- one rule for stuck work: with its boss only when the boss can act on it, otherwise the owner's
  const { crew, board } = make()
  const told = []
  board.needsOwner = (kind, text, taskId) => told.push({ kind, taskId })
  // tasks made with nobody on them, then given out by hand, so no run starts and nothing changes under the checks
  const make2 = (title, parent, assignee) => { const task = board.create({ title, by: 'you', parent }); task.assignee = assignee; return task }
  const top = make2('top', undefined, 'Boss')
  const stuck = part => { part.status = 'blocked'; part.bossTold = true; return part } // as when its boss was set going on it
  const part = stuck(make2('part', top.id, 'W1'))
  assert.equal(board.withBoss(part), true)
  delete part.bossTold; assert.equal(board.withBoss(part), false, 'a boss that was never told does not have it'); part.bossTold = true
  assert.equal(board.summary(part).withBoss, true)
  ok('a stuck part whose boss is open, on the team, not paused and able to run is with its boss')
  const owner = (why, setUp, undo) => { setUp(); assert.equal(board.withBoss(part), false, why); assert.ok(!('withBoss' in board.summary(part)), why); undo() }
  owner('closed parent', () => { top.status = 'done' }, () => { top.status = 'todo' })
  owner('cancelled parent', () => { top.status = 'cancelled' }, () => { top.status = 'todo' })
  owner('parent with nobody', () => { top.assignee = undefined }, () => { top.assignee = 'Boss' })
  owner('boss not on the team', () => { top.assignee = 'Gone' }, () => { top.assignee = 'Boss' })
  owner('boss paused', () => { crew.member('Boss').paused = true }, () => { delete crew.member('Boss').paused })
  owner('boss unable to run', () => { crew.member('Boss').cli = 'nothing-like-this' }, () => { crew.member('Boss').cli = 'fake' })
  owner('boss with nothing to run on', () => { crew.member('Boss').cli = undefined }, () => { crew.member('Boss').cli = 'fake' })
  owner('missing parent', () => { part.parent = 'T-999' }, () => { part.parent = top.id })
  assert.equal(board.withBoss(part), true)
  ok('a closed, cancelled or missing parent, a parent with nobody, and a boss paused, gone or unable to run all leave the stuck part to the owner')
  const lone = stuck(make2('lone', undefined, 'Lone'))
  assert.equal(board.withBoss(lone), false); assert.ok(!('withBoss' in board.summary(lone)))
  const busy = make2('busy', top.id, 'W2'); busy.status = 'in_progress'
  assert.equal(board.withBoss(busy), false); assert.ok(!('withBoss' in board.summary(busy)))
  ok('a stuck top-level task is the owner\'s, and a part that is not stuck is never marked')

  // the count: questions + top-level work to check + stuck work that is not with its boss
  assert.equal(board.needsCount(), 1, 'only the stuck top-level task')
  board.ask({ by: 'W1', taskId: part.id, text: 'which colour?' })
  const ready = make2('ready', undefined, 'Lone'); ready.status = 'in_review'
  const readyPart = make2('ready part', top.id, 'W2'); readyPart.status = 'in_review'
  assert.equal(board.needsCount(), 3, 'a question, one to check, one stuck; the part in review and the part with its boss are not counted')
  top.status = 'done'
  assert.equal(board.needsCount(), 5, 'under a closed task both now count: the stuck part, and the part handed in that no boss will check')
  assert.equal(board.summary(readyPart).ownersToCheck, true)
  top.status = 'todo'
  board.decide('A-1', { approved: true, note: '' })
  assert.equal(board.needsCount(), 2, 'an answered question no longer counts')
  ok('the count is pending questions, top-level work ready to check, and stuck work not with its boss')

  // notifications follow the rule
  await quiet(crew); told.length = 0
  const tellOf = task => { told.length = 0; board.tell(task, 'board'); return told.filter(entry => entry.taskId === task.id) }
  assert.deepEqual(tellOf(part), [], 'a part with its boss does not reach the owner')
  crew.member('Boss').paused = true
  assert.deepEqual(tellOf(part).map(entry => entry.kind), ['stuck'], 'a part whose boss is paused does')
  delete crew.member('Boss').paused
  top.status = 'done'
  assert.deepEqual(tellOf(part).map(entry => entry.kind), ['stuck'], 'a part under a closed task does')
  top.status = 'todo'
  top.assignee = 'Gone'
  assert.deepEqual(tellOf(part).map(entry => entry.kind), ['stuck'], 'a part whose boss left the team does')
  top.assignee = 'Boss'
  assert.deepEqual(tellOf(lone).map(entry => entry.kind), ['stuck'], 'a stuck top-level task does, as before')
  assert.deepEqual(tellOf(ready).map(entry => entry.kind), ['review'], 'top-level work ready to check does, as before')
  assert.deepEqual(tellOf(readyPart), [], 'a part ready to check does not, as before')
  told.length = 0; board.tell(lone, 'you')
  assert.deepEqual(told, [], 'what the owner did themselves is not sent back to them')
  ok('a stuck part reaches the owner only when it is not with its boss; everything else is told as before')
  await quiet(crew)
  board.stop()
}

{ // ---- two, three or four agents: one unassigned starting task and one ordinary top-level attempt each
  const { crew, board, project, git, repo } = attemptSetup()
  const agents = ['W1', 'W2', 'W3', 'W4']
  for (const count of [2, 3, 4]) {
    const start = board.create({ title: `try ${count}`, description: 'The same details for every attempt.', project: project.id, hard: true, attempts: agents.slice(0, count), attemptKey: `press-${count}`, by: 'you' })
    assert.equal(start.assignee, undefined)
    assert.equal(start.parent, undefined)
    assert.equal(start.copy, undefined)
    assert.equal(start.runs.length, 0)
    assert.equal(start.group.attempts.length, count)
    assert.equal(board.children(start.id).length, 0, 'attempts are ordinary top-level tasks, not subtasks')
    const dirs = new Set()
    for (const [index, id] of start.group.attempts.entries()) {
      const task = board.get(id)
      assert.equal(task.assignee, agents[index])
      assert.equal(task.parent, undefined)
      assert.equal(task.attemptOf, start.id)
      assert.equal(task.title, start.title)
      assert.equal(task.description, start.description)
      assert.equal(task.project, start.project)
      assert.equal(task.hard, true)
      assert.ok(task.copy && existsSync(task.copy.dir), `${id} has its own copy`)
      assert.equal(task.copy.into, repo); assert.equal(task.copy.base, git('rev-parse', 'HEAD'))
      dirs.add(task.copy.dir); assert.match(task.copy.branch, new RegExp(`${id}$`))
    }
    assert.equal(dirs.size, count, 'every attempt works in a separate folder')
    assert.equal(readFileSync(join(repo, 'readme.txt'), 'utf8'), 'start\n', 'the project is not touched')
    await until(() => board.groupState(start) === 'ended', `the ${count} attempts to finish`)
    assert.equal(start.status, 'in_review')
    assert.equal(board.attemptsOf(start).every(task => task.status === 'in_review'), true)
    assert.equal(git('status', '--porcelain'), '')
    assert.equal(existsSync(join(repo, 'W1.txt')), false)
  }
  ok('two, three and four attempts make one unassigned starting task and ordinary top-level attempts, each with the same task and its own copy')
  await quiet(crew); board.stop()
}

{ // ---- invalid groups are refused before anything is made
  const { crew, board, project, repo } = attemptSetup()
  const shared = board.saveProject({ name: 'shared', cwd: repo, isolate: false })
  const notGit = mkdtempSync(join(tmpdir(), 'board-attempts-not-git-'))
  const plain = board.saveProject({ name: 'no git', cwd: notGit, isolate: true })
  const emptyRepo = mkdtempSync(join(tmpdir(), 'board-attempts-empty-'))
  execFileSync('git', ['-C', emptyRepo, 'init', '-q', '-b', 'main'])
  const empty = board.saveProject({ name: 'empty git', cwd: emptyRepo, isolate: true })
  const parent = board.create({ title: 'a parent', by: 'you' })
  const before = board.list().length
  const refuses = (setup, expected) => { assert.throws(() => board.create({ title: 'several', project: project.id, by: 'you', ...setup }), expected); assert.equal(board.list().length, before, `nothing made for ${expected}`) }
  refuses({ attempts: ['W1'] }, /at least two/)
  refuses({ attempts: ['Boss', 'W1', 'W2', 'W3', 'W4'] }, /at most four/)
  refuses({ attempts: ['W1', 'w1'] }, /chosen twice/)
  refuses({ attempts: ['W1', 'Ghost'] }, /Nobody called Ghost/)
  refuses({ project: shared.id, attempts: ['W1', 'W2'] }, /works in one shared folder/)
  refuses({ project: plain.id, attempts: ['W1', 'W2'] }, /no project folder that is a git repository/)
  refuses({ project: empty.id, attempts: ['W1', 'W2'] }, /nothing saved in git yet/)
  refuses({ parent: parent.id, attempts: ['W1', 'W2'] }, /not for a part of another task/)
  refuses({ assignee: 'W1', attempts: ['W2', 'W3'] }, /Leave the agent empty/)
  refuses({ by: 'Boss', attempts: ['W1', 'W2'] }, /Only the owner/)
  refuses({ project: undefined, attempts: ['W1', 'W2'] }, /need a project/)
  refuses({ attempts: 'W1' }, /Choose two to four/)
  ok('one, five, duplicates, an unknown agent, a shared or non-git project, a parent, an assignee and an agent caller are all refused, and nothing is made')
  board.stop(); await quiet(crew)
}

{ // ---- a repeated press with the same attemptKey returns the same group and makes nothing new
  const { crew, board, project } = attemptSetup()
  const start = board.create({ title: 'only once', project: project.id, attempts: ['W1', 'W2'], attemptKey: 'press-once', by: 'you' })
  const count = board.list().length
  const again = board.create({ title: 'only once', project: project.id, attempts: ['W1', 'W2'], attemptKey: '  press-once  ', by: 'you' })
  assert.equal(again.id, start.id)
  assert.equal(board.list().length, count)
  assert.deepEqual(again.group.attempts, start.group.attempts)
  assert.equal(board.get(start.group.attempts[0]).assignee, 'W1')
  const other = board.create({ title: 'a second group', project: project.id, attempts: ['W3', 'W4'], attemptKey: 'press-once-2', by: 'you' })
  assert.notEqual(other.id, start.id); assert.equal(board.list().length, count + 3)
  ok('the same attemptKey returns the same group and makes nothing new; a different key makes a second group')
  await quiet(crew); board.stop()
}

{ // ---- attempts still wait under the existing run limits and pauses
  const { crew, board, project } = attemptSetup({ maxRunning: 1 })
  const start = board.create({ title: 'many at once', project: project.id, attempts: ['W1', 'W2', 'W3', 'W4'], by: 'you' })
  const attempts = board.attemptsOf(start)
  assert.equal(crew.running().length, 1, 'only one place is used')
  assert.equal(attempts[0].runs.length, 1)
  assert.equal(attempts.slice(1).every(task => task.runs.length === 0 && task.queued === true), true)
  assert.match(attempts[1].waiting, /free place/)
  assert.throws(() => board.keepAttempt(start.id, attempts[0].id), new RegExp(`still going: .*${attempts[1].id} \\(${attempts[1].assignee}\\)`))
  ok('attempts wait for a free place under the existing limit on agents working at once')
  await until(() => board.groupState(start) === 'ended', 'every queued attempt to have its turn')
  assert.equal(board.attemptsOf(start).every(task => task.status === 'in_review'), true)
  ok('every waiting attempt starts by itself and finishes in its own copy')
  crew.member('W2').paused = true
  const paused = board.create({ title: 'one agent paused', project: project.id, attempts: ['W1', 'W2'], by: 'you' })
  const pausedTask = paused.group.attempts.map(id => board.get(id)).find(task => task.assignee === 'W2')
  assert.equal(pausedTask.runs.length, 0)
  assert.match(pausedTask.waiting, /paused/)
  delete crew.member('W2').paused
  board.wake(pausedTask)
  await until(() => pausedTask.status === 'in_review', 'the unpaused attempt to finish')
  ok('a paused agent\'s attempt waits, and goes on once the pause is lifted')
  const used = board.create({ title: 'a run already used', assignee: 'W4', by: 'you', project: project.id })
  await until(() => used.status === 'in_review', 'the counted run to finish')
  crew.member('W4').maxRunsMonth = 1
  const budget = board.create({ title: 'one agent over its runs', project: project.id, attempts: ['W3', 'W4'], by: 'you' })
  const over = budget.group.attempts.map(id => board.get(id)).find(task => task.assignee === 'W4')
  assert.equal(over.runs.length, 0)
  assert.match(over.waiting, /reached its budget/)
  assert.equal(crew.member('W4').pausedWhy, 'budget')
  crew.member('W4').maxRunsMonth = 5
  board.wake(over)
  await until(() => over.status === 'in_review', 'the over-budget attempt to finish')
  ok('an attempt by an agent over its monthly runs waits, and goes on when the budget is raised')
  await quiet(crew); board.stop()
}

{ // ---- keep only after every attempt has ended, and only a finished one
  const { crew, board, project } = attemptSetup({ argv: ['-c', 'if [ "$CREW_AGENT" = W1 ]; then echo "by $CREW_AGENT" > "$CREW_AGENT.txt"; echo report; else sleep 30; echo late; fi', '{prompt}'] })
  const start = board.create({ title: 'wait for all', project: project.id, attempts: ['W1', 'W2'], by: 'you' })
  const [done, slow] = board.attemptsOf(start)
  await until(() => done.status === 'in_review' && board.runningNow(slow), 'the first attempt to finish while the second runs')
  assert.equal(board.attemptState(done), 'finished')
  assert.equal(board.attemptState(slow), 'working')
  assert.throws(() => board.keepAttempt(start.id, done.id), /Some work is still going: /)
  board.stopAttempts(start.id)
  await quiet(crew)
  assert.equal(board.attemptState(slow), 'stopped')
  assert.equal(board.groupState(start), 'ended')
  assert.throws(() => board.keepAttempt(start.id, slow.id), /did not finish its work \(it was stopped\)/)
  board.update(done.id, { by: 'you', status: 'cancelled' })
  assert.equal(board.groupState(start), 'none_finished')
  assert.throws(() => board.keepAttempt(start.id, done.id), /did not finish its work \(it was cancelled\)/)
  assert.throws(() => board.keepAttempt(start.id, 'T-999'), /is not one of the attempts at/)
  assert.throws(() => board.keepAttempt(start.id, done.id, 'W1'), /Only the owner/)
  ok('keep waits for every attempt, and refuses a stopped, cancelled, unknown or agent-chosen attempt')
  board.dropAttempts(start.id)
  assert.throws(() => board.stopAttempts(start.id), /were dropped/)
  assert.throws(() => board.dropAttempts(start.id), /were dropped/)
  assert.throws(() => board.keepAttempt(start.id, done.id), /were dropped/)
  ok('after a group is settled, stop, drop and keep are all refused')
  board.stop()
}

{ // ---- a failed attempt is refused and says why; an all-failed group says nothing was put in
  const { crew, board, project } = attemptSetup({ argv: ['-c', 'if [ "$CREW_AGENT" = W1 ]; then sleep 0.05; echo "boom: it went wrong" >&2; exit 1; else echo "by $CREW_AGENT" > "$CREW_AGENT.txt"; echo report; fi', '{prompt}'] })
  const start = board.create({ title: 'one fails', project: project.id, attempts: ['W1', 'W2'], by: 'you' })
  await until(() => board.groupState(start) === 'ended', 'the finished attempt to settle')
  await quiet(crew)
  const [failed, fine] = board.attemptsOf(start)
  assert.equal(board.attemptState(failed), 'failed')
  assert.equal(board.attemptState(fine), 'finished')
  const failedCard = board.attemptsView(start.id).attempts.find(card => card.id === failed.id)
  assert.equal(failedCard.state, 'failed')
  assert.match(failedCard.reason, /does not recognise|went wrong/)
  assert.equal(failedCard.canKeep, false)
  assert.throws(() => board.keepAttempt(start.id, failed.id), /did not finish its work \(it failed\)/)
  ok('a failed attempt says why and cannot be kept; a finished sibling can')
  board.keepAttempt(start.id, fine.id)
  assert.equal(start.status, 'done')
  ok('the finished attempt can still be kept when a sibling failed')
  crew.addRunner({ id: 'fake', bin: 'sh', argv: ['-c', 'echo "boom: nope" >&2; exit 1', '{prompt}'] })
  const none = board.create({ title: 'all fail', project: project.id, attempts: ['W3', 'W4'], by: 'you' })
  await until(() => board.groupState(none) === 'none_finished', 'both failed attempts to end')
  await quiet(crew)
  assert.equal(none.status, 'in_review')
  assert.match(board.attemptsView(none.id).words, /none finished its work, so there is nothing to keep/)
  assert.equal(board.attemptsView(none.id).attempts.every(card => card.state === 'failed' && card.canKeep === false), true)
  ok('a group where every attempt failed says nothing was put into the project')
  board.stop()
}

{ // ---- a keep whose merge clashes changes nothing at all
  const { crew, board, project, git, repo } = attemptSetup({ argv: ['-c', 'echo "by $CREW_AGENT" > "$CREW_AGENT.txt"; echo "$CREW_AGENT was here" > readme.txt; echo report', '{prompt}'] })
  const start = board.create({ title: 'a clash', project: project.id, attempts: ['W1', 'W2', 'W3'], by: 'you' })
  await until(() => board.groupState(start) === 'ended', 'all attempts to finish')
  await quiet(crew)
  writeFileSync(join(repo, 'readme.txt'), 'the owner changed this line\n'); git('add', '-A'); git('commit', '-q', '-m', 'owner moved on')
  const attempts = board.attemptsOf(start), head = git('rev-parse', 'HEAD')
  const statuses = attempts.map(task => task.status), states = board.attemptsView(start.id).attempts.map(card => card.state)
  assert.throws(() => board.keepAttempt(start.id, attempts[0].id), /clashes with other work in: readme.txt/)
  assert.equal(git('rev-parse', 'HEAD'), head)
  assert.equal(git('status', '--porcelain'), '')
  assert.deepEqual(attempts.map(task => task.status), statuses)
  assert.equal(attempts.every(task => existsSync(task.copy.dir)), true, 'every copy is still there')
  assert.equal(attempts.every(task => !task.copy.merged), true)
  assert.equal(start.status, 'in_review')
  assert.equal(start.group.closed, undefined)
  assert.equal(start.group.kept, undefined)
  const view = board.attemptsView(start.id)
  assert.equal(view.state, 'ended'); assert.equal(view.kept, undefined)
  assert.deepEqual(view.attempts.map(card => card.state), states)
  assert.equal(view.attempts.every(card => card.canKeep), true)
  assert.equal(readFileSync(join(repo, 'readme.txt'), 'utf8'), 'the owner changed this line\n')
  assert.equal(existsSync(join(repo, 'W1.txt')), false)
  const onMain = branch => { try { git('merge-base', '--is-ancestor', branch, 'main'); return true } catch { return false } }
  assert.equal(attempts.every(task => onMain(task.copy.branch)), false)
  ok('a keep whose merge clashes leaves every attempt, copy and status exactly as before')
  board.dropAttempts(start.id)
  assert.equal(start.status, 'cancelled')
  assert.equal(attempts.every(task => existsSync(task.copy.dir)), false)
  assert.equal(git('rev-parse', 'HEAD'), head)
  ok('the group can still be dropped safely after a refused keep')
  board.stop()
}

{ // ---- a good keep brings in exactly one attempt and compares the rest without merging
  const { crew, board, project, git, repo } = attemptSetup({ argv: ['-c', 'sleep 0.05; echo "by $CREW_AGENT" > "$CREW_AGENT.txt"; echo report', '{prompt}'] })
  assert.equal(board.needsCount(), 0)
  const start = board.create({ title: 'keep one of three', project: project.id, attempts: ['W1', 'W2', 'W3'], by: 'you' })
  const attempts = board.attemptsOf(start), head = git('rev-parse', 'HEAD')
  const runningView = board.attemptsView(start.id)
  assert.equal(runningView.state, 'running')
  assert.equal(runningView.attempts.every(card => card.state === 'working' && card.running === true && card.canKeep === false), true)
  assert.equal(attempts.every(task => existsSync(task.copy.dir)), true)
  board.attemptsView(start.id); board.changes(attempts[0].id)
  assert.equal(git('rev-parse', 'HEAD'), head, 'looking never merges')
  assert.equal(git('status', '--porcelain'), '')
  ok('attemptsView shows working attempts and looking at them never merges')
  await until(() => board.groupState(start) === 'ended', 'all attempts to finish')
  await quiet(crew)
  const view = board.attemptsView(start.id)
  assert.deepEqual(Object.keys(view).sort(), ['attempts', 'id', 'kept', 'state', 'title', 'words'])
  assert.equal(view.state, 'ended'); assert.equal(view.kept, undefined)
  for (const [index, card] of view.attempts.entries()) {
    assert.equal(card.agent, ['W1', 'W2', 'W3'][index])
    assert.equal(card.state, 'finished')
    assert.equal(card.reason, '')
    assert.equal(card.says.text, 'report')
    assert.ok(card.ms > 0, `elapsed time is reported: ${card.ms}`)
    assert.equal(card.costUsd, null, 'cost is null when the tool did not report it')
    assert.deepEqual(card.files, [`${card.agent}.txt`])
    assert.equal(card.canKeep, true)
    assert.equal('kept' in card, false)
    assert.equal(card.running, false)
  }
  const reported = crew.list().find(worker => worker.member === 'W2' && worker.status !== 'running')
  reported.costUsd = 1.25
  assert.equal(board.attemptsView(start.id).attempts.find(card => card.agent === 'W2').costUsd, 1.25)
  assert.equal(board.attemptsView(start.id).attempts.find(card => card.agent === 'W1').costUsd, null)
  assert.equal(board.needsCount(), 1, 'the starting task alone is counted, not each attempt')
  ok('attemptsView carries every plain field, reports cost when known, and the starting task is counted once')
  assert.throws(() => board.merge(attempts[0].id, 'you'), /one of several attempts at/)
  assert.throws(() => board.merge(start.id, 'you'), /holds no work of its own/)
  assert.equal(git('rev-parse', 'HEAD'), head)
  ok('an attempt and its starting task cannot be merged on their own')
  const chosen = attempts[0], rest = attempts.slice(1)
  const copyDirs = attempts.map(task => task.copy.dir), branches = attempts.map(task => task.copy.branch)
  board.keepAttempt(start.id, chosen.id)
  assert.equal(start.status, 'done'); assert.equal(chosen.status, 'done')
  assert.equal(rest.every(task => task.status === 'cancelled'), true)
  assert.equal(start.group.closed, 'kept'); assert.equal(start.group.kept, chosen.id)
  assert.equal(copyDirs.every(dir => !existsSync(dir)), true, 'every copy is removed after the choice')
  assert.equal(readFileSync(join(repo, 'W1.txt'), 'utf8'), 'by W1\n')
  assert.equal(existsSync(join(repo, 'W2.txt')), false); assert.equal(existsSync(join(repo, 'W3.txt')), false)
  assert.equal(readFileSync(join(repo, 'readme.txt'), 'utf8'), 'start\n')
  assert.equal(git('status', '--porcelain'), '')
  assert.notEqual(git('rev-parse', 'HEAD'), head)
  const onMain = branch => { try { git('merge-base', '--is-ancestor', branch, 'main'); return true } catch { return false } }
  assert.equal(onMain(branches[0]), true, 'the kept work is merged')
  assert.equal(onMain(branches[1]), false); assert.equal(onMain(branches[2]), false)
  assert.equal(git('show', `${branches[1]}:W2.txt`), 'by W2')
  assert.equal(git('show', `${branches[2]}:W3.txt`), 'by W3')
  ok('keep brings exactly the chosen attempt into the project, marks it and the starting task done, cancels the rest, removes their copies and leaves their work unmerged on their branches')
  const after = board.attemptsView(start.id)
  assert.equal(after.state, 'kept'); assert.equal(after.kept, chosen.id)
  assert.match(after.words, /You kept/)
  for (const card of after.attempts) { assert.equal(card.kept, card.id === chosen.id); assert.equal(card.canKeep, false) }
  assert.equal(after.attempts.find(card => card.id === rest[0].id).state, 'cancelled')
  assert.throws(() => board.keepAttempt(start.id, chosen.id), /already kept/)
  assert.throws(() => board.stopAttempts(start.id), /already kept/)
  assert.throws(() => board.dropAttempts(start.id), /already kept/)
  ok('after a keep the comparison still marks kept and not kept, and stop, drop and a second keep are refused')
  board.stop()
}

{ // ---- stop all and drop all never merge, and dropping keeps the work on its branches
  const { crew, board, project, git, repo } = attemptSetup({ argv: ['-c', 'echo "by $CREW_AGENT" > "$CREW_AGENT.txt"; sleep 30', '{prompt}'] })
  const start = board.create({ title: 'stop them', project: project.id, attempts: ['W1', 'W2', 'W3'], by: 'you' })
  const attempts = board.attemptsOf(start)
  await until(() => crew.running().length === 3 && attempts.every(task => existsSync(join(task.copy.dir, `${task.assignee}.txt`))), 'all three attempts to be working')
  const head = git('rev-parse', 'HEAD')
  board.stopAttempts(start.id)
  await until(() => board.groupState(start) === 'none_finished', 'the stopped attempts to settle')
  await quiet(crew)
  assert.equal(attempts.every(task => task.status === 'blocked' && board.attemptState(task) === 'stopped'), true)
  assert.equal(attempts.every(task => existsSync(task.copy.dir)), true, 'stopping never removes a copy')
  assert.equal(git('rev-parse', 'HEAD'), head); assert.equal(git('status', '--porcelain'), '')
  assert.equal(existsSync(join(repo, 'W1.txt')), false)
  assert.match(start.thread.findLast(entry => entry.by === 'you').text, /stopped all attempts/)
  ok('stop all stops the running attempts without merging anything or removing a copy')
  board.dropAttempts(start.id)
  assert.equal(start.status, 'cancelled'); assert.equal(start.group.closed, 'dropped')
  assert.equal(attempts.every(task => task.status === 'cancelled' && !existsSync(task.copy.dir)), true)
  assert.equal(git('rev-parse', 'HEAD'), head)
  assert.equal(git('status', '--porcelain'), '')
  assert.equal(git('show', `${attempts[0].copy.branch}:W1.txt`), 'by W1')
  assert.throws(() => board.stopAttempts(start.id), /were dropped/)
  assert.throws(() => board.dropAttempts(start.id), /were dropped/)
  assert.throws(() => board.keepAttempt(start.id, attempts[0].id), /were dropped/)
  ok('drop all cancels the attempts, removes their copies safely, closes the starting task, leaves the project unchanged and refuses a repeat')
  const live = board.create({ title: 'drop while running', project: project.id, attempts: ['W1', 'W2'], by: 'you' })
  const liveAttempts = board.attemptsOf(live)
  await until(() => crew.running().length === 2, 'the second group to be working')
  board.dropAttempts(live.id)
  await until(() => liveAttempts.every(task => task.status === 'cancelled' && !existsSync(task.copy.dir)), 'the dropped copies to be removed when their runs stop')
  await quiet(crew)
  assert.equal(live.status, 'cancelled'); assert.equal(git('rev-parse', 'HEAD'), head)
  assert.equal(git('show', `${liveAttempts[0].copy.branch}:W1.txt`), 'by W1')
  ok('drop all also cancels attempts that are still running and removes their copies when the runs stop')
  board.stop()
}

{ // ---- a keep or a drop whose choice cannot be written merges nothing and removes no copy
  const { crew, board, project, git, repo } = attemptSetup({ argv: ['-c', 'sleep 0.05; echo "by $CREW_AGENT" > "$CREW_AGENT.txt"; echo report', '{prompt}'] })
  const logged = []; crew.log = text => logged.push(String(text))
  // a folder where the board's write wants its own file: every write at once fails until it is taken away
  const inTheWay = `${board.boardFile}.tmp`
  const block = () => mkdirSync(inTheWay), unblock = () => rmSync(inTheWay, { recursive: true, force: true })
  const group = async title => {
    const start = board.create({ title, project: project.id, attempts: ['W1', 'W2', 'W3'], by: 'you' })
    await until(() => board.groupState(start) === 'ended', `the attempts at ${start.id} to end`); await quiet(crew)
    return { start, attempts: board.attemptsOf(start) }
  }
  const untouched = (attempts, head) => {
    assert.equal(git('rev-parse', 'HEAD'), head, 'nothing was merged'); assert.equal(git('status', '--porcelain'), '')
    assert.equal(existsSync(join(repo, 'W1.txt')), false)
    assert.equal(attempts.every(task => existsSync(join(task.copy.dir, `${task.assignee}.txt`))), true, 'every copy is still there')
    assert.equal(attempts.some(task => task.status === 'cancelled'), false)
  }
  const head = git('rev-parse', 'HEAD')
  const first = await group('the board cannot be saved')
  const onDisk = () => JSON.parse(readFileSync(board.boardFile, 'utf8')).tasks.find(task => task.id === first.start.id).group
  board.saveNow(); const revision = board.revision
  block()
  assert.throws(() => board.keepAttempt(first.start.id, first.attempts[0].id), /EISDIR|EEXIST|directory/i)
  assert.equal(first.start.group.keeping, undefined, 'the mark is taken back'); assert.equal(first.start.group.closed, undefined)
  assert.equal(board.revision, revision + 1, 'the same count of a write as saveNow')
  untouched(first.attempts, head)
  assert.throws(() => board.dropAttempts(first.start.id), /EISDIR|EEXIST|directory/i)
  assert.equal(first.start.group.closed, undefined, 'the group is not dropped'); assert.equal(first.start.group.closedAt, undefined)
  assert.notEqual(first.start.status, 'cancelled')
  untouched(first.attempts, head)
  assert.equal(onDisk().closed, undefined); assert.equal(onDisk().keeping, undefined)
  ok('a keep and a drop whose choice cannot be written are thrown to the caller, merge nothing and leave every copy in place')
  logged.length = 0
  board.saveNow()
  assert.equal(logged.filter(line => /could not save the board/.test(line)).length, 1, 'saveNow says it in the log and carries on')
  ok('saveNow still swallows a write that fails')
  unblock()
  board.dropAttempts(first.start.id)
  assert.equal(first.start.status, 'cancelled'); assert.equal(onDisk().closed, 'dropped')
  assert.equal(first.attempts.every(task => task.status === 'cancelled' && !existsSync(task.copy.dir)), true)
  assert.equal(git('rev-parse', 'HEAD'), head); assert.equal(git('show', `${first.attempts[0].copy.branch}:W1.txt`), 'by W1')
  const second = await group('kept once the board can be saved')
  block(); assert.throws(() => board.keepAttempt(second.start.id, second.attempts[0].id), /EISDIR|EEXIST|directory/i); untouched(second.attempts, head); unblock()
  board.keepAttempt(second.start.id, second.attempts[0].id)
  assert.equal(second.start.status, 'done'); assert.equal(second.start.group.kept, second.attempts[0].id)
  assert.equal(readFileSync(join(repo, 'W1.txt'), 'utf8'), 'by W1\n')
  assert.equal(second.attempts.every(task => !existsSync(task.copy.dir)), true)
  ok('once the board can be written again, a drop and a keep work as before')
  // the write that records "kept" fails, after the merge: the other copies stay, and the group is still "being kept"
  const third = await group('kept, but not recorded'), merged = git('rev-parse', 'HEAD')
  const chosen = third.attempts[1], others = third.attempts.filter(task => task !== chosen)
  const merge = board.merge
  board.merge = function (...args) { const result = merge.apply(this, args); block(); return result }
  try { assert.throws(() => board.keepAttempt(third.start.id, chosen.id), /EISDIR|EEXIST|directory/i) } finally { board.merge = merge }
  assert.notEqual(git('rev-parse', 'HEAD'), merged, 'the merge itself was made')
  assert.deepEqual({ keeping: third.start.group.keeping, closed: third.start.group.closed, kept: third.start.group.kept, closedAt: third.start.group.closedAt }, { keeping: chosen.id, closed: undefined, kept: undefined, closedAt: undefined }, 'the group is as it was before that write')
  assert.equal(others.every(task => existsSync(task.copy.dir) && task.status !== 'cancelled'), true, 'no other copy was removed')
  assert.notEqual(third.start.status, 'done')
  unblock()
  board.finishInterruptedKeep(third.start) // what the next start does with a group still marked as being kept
  assert.equal(third.start.group.closed, 'kept'); assert.equal(third.start.group.kept, chosen.id); assert.equal(third.start.group.keeping, undefined)
  assert.equal(third.start.status, 'done'); assert.equal(others.every(task => task.status === 'cancelled' && !existsSync(task.copy.dir)), true)
  board.finishKeep(third.start, chosen)
  assert.equal(third.start.status, 'done'); assert.equal(git('status', '--porcelain'), '')
  ok('a keep whose "kept" cannot be written removes no other copy, stays marked as being kept, and is finished safely afterwards')
  board.stop()
}

{ // ---- choose agents for me: fixed readiness rules, team order, nothing started
  const { crew, board } = make({ seconds: 0.05 })
  crew.addRunner({ id: 'other', bin: 'sh', argv: ['-c', 'sleep 0.05; echo report', '{prompt}'] })
  crew.setTeam([{ name: 'A', cli: 'fake', model: 'm1' }, { name: 'B', cli: 'fake', model: 'm1' }, { name: 'C', cli: 'other', model: 'x' }, { name: 'D', cli: 'fake', model: 'm1' }])
  const tasks = board.list().length, running = crew.running().length
  assert.deepEqual(board.attemptAgents(), { agents: ['A', 'C'] })
  assert.equal(board.list().length, tasks); assert.equal(crew.running().length, running)
  ok('choose agents for me picks two ready agents, preferring a different setup only as a tie-breaker, and starts nothing')
  crew.setTeam(crew.team.map(member => member.name === 'C' ? { ...member, cli: 'fake', model: 'm1' } : member))
  assert.deepEqual(board.attemptAgents().agents, ['A', 'B'])
  crew.member('A').paused = true
  assert.deepEqual(board.attemptAgents().agents, ['B', 'C'])
  const held = crew.start({ as: 'B', prompt: 'x' }, { kind: 'session', id: 's' })
  assert.deepEqual(board.attemptAgents().agents, ['C', 'D'])
  crew.stop(held.id); await quiet(crew)
  crew.member('D').cli = 'nothing-like-this'
  assert.deepEqual(board.attemptAgents().agents, ['B', 'C'])
  delete crew.member('A').paused; crew.member('D').cli = 'fake'
  ok('paused, busy and unable-to-run agents are skipped, and the rest follow team order')
  crew.member('A').maxRunsMonth = 1
  crew.start({ as: 'A', prompt: 'counted' }, { kind: 'session', id: 's' })
  await quiet(crew)
  assert.deepEqual(board.attemptAgents().agents, ['B', 'C'])
  const spent = crew.list().find(worker => worker.member === 'A')
  spent.costUsd = 2
  board.setSettings({ budgetUsd: 1 })
  const capped = board.attemptAgents()
  assert.deepEqual(capped.agents, [])
  assert.match(capped.note, /Two agents that are ready to work could not be found.*spent its \$1 budget/)
  ok('an agent over its monthly runs and a collective over its budget leave nobody to choose')
  board.setSettings({ budgetUsd: 0 })
  for (const member of crew.team) member.paused = member.name === 'B' ? undefined : true
  const one = board.attemptAgents()
  assert.deepEqual(one.agents, [])
  assert.match(one.note, /Only B is ready now/)
  ok('when two ready agents cannot be found it says so and starts nothing')
  crew.stopAll(); await quiet(crew); board.stop()
}

// ---- T-107: regression checks for the guards the test audit found unguarded (test-audit/Server-Audit.md 1-11,
// test-audit/Test-Audit.md F1 and F4). Each one fails when its guard in lib/board.js is taken out.

{ // ---- the owner sets a stuck task aside: nothing wakes it, not an agent's comment nor a part finishing, until the owner brings it back or speaks
  const { crew, board } = make({ seconds: 0.1 })
  const runs = task => crew.list().filter(worker => worker.taskId === task.id).length
  const top = board.create({ title: 'top', assignee: 'Boss', by: 'you' })
  await until(() => top.status === 'in_review', 'the first run'); await quiet(crew)
  board.update(top.id, { by: 'Boss', status: 'blocked', note: 'I need a machine test from you' })
  assert.throws(() => board.setAside(top.id, { by: 'Boss', on: true }), /Only the owner/)
  board.setAside(top.id, { by: 'you', on: true })
  assert.ok(top.setAside && top.stoppedByOwner, 'set aside rests on the owner\'s stop')
  assert.ok(board.summary(top).setAside, 'the page sees it is set aside')
  const before = runs(top)
  board.comment(top.id, { by: 'Works-Chief', text: 'any news?' })
  const part = board.create({ title: 'part', assignee: 'W1', by: 'you', parent: top.id })
  await until(() => part.status === 'in_review', 'the part to hand in'); await quiet(crew)
  await new Promise(resolve => setTimeout(resolve, 300))
  assert.equal(runs(top), before, 'neither an agent\'s comment nor a finished part started a run')
  assert.equal(top.status, 'blocked'); assert.ok(top.setAside, 'it is still set aside')
  board.setAside(top.id, { by: 'you', on: false })
  assert.equal(top.setAside, undefined); assert.equal(top.stoppedByOwner, undefined)
  await new Promise(resolve => setTimeout(resolve, 200))
  assert.equal(runs(top), before, 'bringing it back starts nothing by itself')
  assert.equal(top.status, 'blocked', 'it is back in the inbox as stuck')
  board.setAside(top.id, { by: 'you', on: true })
  board.comment(top.id, { by: 'you', text: 'the oracle is running now, carry on' })
  assert.equal(top.setAside, undefined, 'the owner\'s word brings it back')
  await until(() => runs(top) > before, 'the owner\'s word to wake its agent'); await quiet(crew)
  const done = board.create({ title: 'finished', assignee: 'Lone', by: 'you' })
  await until(() => done.status === 'in_review', 'the run'); await quiet(crew)
  board.update(done.id, { by: 'you', status: 'done' })
  assert.throws(() => board.setAside(done.id, { by: 'you', on: true }), /nothing to set aside/)
  board.stop()
  ok('the owner sets a stuck task aside: nothing wakes it until the owner brings it back or speaks, and bringing it back starts nothing')
}

{ // ---- when the copies' disk is under 20% free, a cancelled copy goes after half an hour, its work kept on its branch
  const { repo, git } = newRepo()
  const { crew, board } = make({ script: WRITES })
  const project = board.saveProject({ name: 'p', cwd: repo, isolate: true })
  const task = board.create({ title: 't', assignee: 'Boss', by: 'you', project: project.id })
  await until(() => task.status === 'in_review', 'the work to be handed in'); await quiet(crew)
  board.update(task.id, { by: 'you', status: 'cancelled' })
  board.spaceOf = () => ({ free: 50, total: 1000 })
  board.collectedAt = 0; board.collect()
  assert.ok(existsSync(task.copy.dir), 'a copy cancelled just now is kept, even on a nearly full disk')
  task.updatedAt = new Date(Date.now() - 40 * 60000).toISOString()
  board.spaceOf = () => ({ free: 500, total: 1000 })
  board.collectedAt = 0; board.collect()
  assert.ok(existsSync(task.copy.dir), 'with room on the disk the week still applies')
  board.spaceOf = () => ({ free: 50, total: 1000 })
  board.collectedAt = 0; board.collect()
  assert.equal(existsSync(task.copy.dir), false, 'on a nearly full disk it goes after half an hour')
  assert.match(git('show', `${task.copy.branch}:Boss.txt`), /\d/, 'its work is kept on its branch in the project')
  assert.ok(task.thread.some(entry => /disk is nearly full/.test(entry.text ?? '')), 'the task says why its copy went')
  board.stop()
  ok('when the copies\' disk is under 20% free, a cancelled copy goes after half an hour, its work kept on its branch')
}

{ // ---- a conversation re-read on every turn starts fresh once it has grown long: ten runs, or forty million tokens
  const { board } = make({ script: WRITES })
  const task = { runs: ['a', 'b', 'c'] }
  const fake = { a: { member: 'Lead', sessionId: 's1', usage: { input: 1e6, cached: 20e6 } }, b: { member: 'Lead', sessionId: 's1', usage: { input: 1e6, cached: 10e6 } }, c: { member: 'Other', sessionId: 's1', usage: { input: 0, cached: 90e6 } } }
  const get = board.crew.get.bind(board.crew); board.crew.get = id => fake[id] ?? get(id)
  assert.equal(board.conversationTooLong(task, 'Lead', 's1'), false, 'two runs and 32 million tokens: resume')
  fake.b.usage.cached = 20e6
  assert.equal(board.conversationTooLong(task, 'Lead', 's1'), true, 'over forty million tokens read: start fresh')
  fake.b.usage.cached = 1
  task.runs = Array.from({ length: 10 }, (_, i) => { fake['r' + i] = { member: 'Lead', sessionId: 's2', usage: { input: 1, cached: 1 } }; return 'r' + i })
  assert.equal(board.conversationTooLong(task, 'Lead', 's2'), true, 'ten runs on one conversation: start fresh')
  assert.equal(board.conversationTooLong(task, 'Lead', 's1'), false, 'another conversation is not counted')
  board.crew.get = get; board.stop()
  ok('a long conversation is started fresh rather than re-read: ten runs, or forty million tokens')
}

{ // ---- a boss is woken once for hand-ins that arrive while its other parts still work, not once for each
  const { board } = make({ script: WRITES })
  let woken = 0
  const realWake = board.wake.bind(board); board.wake = () => { woken++ }
  const parent = { id: 'P', runs: ['last'] }, one = { id: 'A', status: 'in_review' }, two = { id: 'B', status: 'in_review' }, still = { id: 'C', status: 'in_progress' }
  board.children = () => [one, two, still]
  board.busy = task => task === still
  const get = board.crew.get.bind(board.crew)
  board.crew.get = id => id === 'last' ? { status: 'done', endedAt: new Date(Date.now() - 60000).toISOString() } : get(id)
  board.settings.gatherMinutes = 10
  board.wakeGathered(parent, one); board.wakeGathered(parent, two)
  assert.equal(woken, 0, 'two hand-ins while another part works, a minute after its last run: the boss is not woken yet')
  assert.equal(board.gathering.size, 1, 'one gathered wake waits for both')
  board.wakeGathered(parent, { id: 'D', status: 'blocked' })
  assert.equal(woken, 1, 'a stuck part wakes the boss at once')
  assert.equal(board.gathering.size, 0, 'and the gathered wake is folded into it')
  board.busy = () => false
  board.wakeGathered(parent, one)
  assert.equal(woken, 2, 'the last part finishing wakes it at once')
  board.settings.gatherMinutes = 0; board.busy = task => task === still
  board.wakeGathered(parent, two)
  assert.equal(woken, 3, 'with gathering turned off every hand-in wakes it')
  board.wake = realWake; board.crew.get = get; board.stop()
  ok('a boss is woken once for hand-ins gathered over a few minutes; a stuck or last part wakes it at once')
}

{ // ---- in DeepSeek's double-price hours an owner-chosen lower limit applies; off unless chosen
  const { crew, board } = make({ script: WRITES })
  board.setSettings({ maxRunning: 12 })
  const peak = new Date('2026-12-15T02:30:00Z'), offPeak = new Date('2026-12-15T12:00:00Z'), weekend = new Date('2026-12-19T02:30:00Z')
  assert.equal(board.peakLimit(peak), true); assert.equal(crew.maxRunning, 12, 'with nothing chosen, peak hours change nothing')
  board.setSettings({ peakMaxRunning: 6 })
  board.peakLimit(peak); assert.equal(crew.maxRunning, 6, 'in peak hours the lower limit holds')
  board.peakLimit(offPeak); assert.equal(crew.maxRunning, 12, 'off-peak the normal limit comes back')
  board.peakLimit(weekend); assert.equal(crew.maxRunning, 12, 'weekends are off-peak')
  board.setSettings({ peakMaxRunning: '' }); board.peakLimit(peak); assert.equal(crew.maxRunning, 12, 'and it can be turned off')
  board.stop()
  ok('an owner-chosen lower limit holds in DeepSeek peak hours only')
}

{ // ---- a task held because its agent was paused carries on once the agent is unpaused by any route
  const { crew, board } = make({ seconds: 0.02 })
  crew.setTeam(crew.team.map(member => member.name === 'W1' ? { ...member, paused: true } : member))
  const task = board.create({ title: 'held', assignee: 'W1', by: 'you' })
  assert.match(task.waiting ?? '', /is paused/)
  crew.setTeam(crew.team.map(member => member.name === 'W1' ? { ...member, paused: undefined } : member))
  board.wakeUnpaused()
  assert.ok(task.runs.length >= 1, 'it started once its agent was unpaused')
  await quiet(crew); board.stop()
  ok('a task held by a pause carries on by itself when the agent is unpaused, by any route')
}

{ // ---- a copy never written on its task (made just before a restart) is saved and removed when the disk is nearly full
  const { repo, git } = newRepo()
  const { crew, board } = make({ script: WRITES })
  const project = board.saveProject({ name: 'p', cwd: repo, isolate: true })
  const task = board.create({ title: 't', assignee: 'Boss', by: 'you', project: project.id })
  await until(() => task.status === 'in_review', 'the work to be handed in'); await quiet(crew)
  board.update(task.id, { by: 'you', status: 'cancelled' })
  const { dir, branch } = task.copy
  writeFileSync(join(dir, 'left.txt'), 'unsaved work')
  delete task.copy // as after a restart that came before the board wrote the copy down
  task.updatedAt = new Date(Date.now() - 40 * 60000).toISOString()
  board.spaceOf = () => ({ free: 500, total: 1000 })
  board.collectedAt = 0; board.collect()
  assert.ok(existsSync(dir), 'with room on the disk an unrecorded copy is left alone')
  board.spaceOf = () => ({ free: 50, total: 1000 })
  board.collectedAt = 0; board.collect()
  assert.equal(existsSync(dir), false, 'on a nearly full disk the unrecorded copy goes')
  assert.equal(git('show', `${branch}:left.txt`), 'unsaved work', 'what was in it is kept on its branch')
  board.stop()
  ok('a copy never written on its task is saved on its branch and removed when the disk is nearly full')
}

{ // ---- a cancelled task's copy is removed after a week, but its work is kept on its branch in the project
  const { repo, git } = newRepo()
  const { crew, board } = make({ script: WRITES })
  const project = board.saveProject({ name: 'p', cwd: repo, isolate: true })
  const task = board.create({ title: 't', assignee: 'Boss', by: 'you', project: project.id })
  await until(() => task.status === 'in_review', 'the work to be handed in'); await quiet(crew)
  board.update(task.id, { by: 'you', status: 'cancelled' })
  assert.ok(existsSync(task.copy.dir), 'a cancelled copy with unmerged work is kept at first')
  task.updatedAt = new Date(Date.now() - 8 * 86400000).toISOString()
  board.collectedAt = 0; board.collect()
  assert.equal(existsSync(task.copy.dir), false, 'the copy is removed after a week')
  assert.match(git('show', `${task.copy.branch}:Boss.txt`), /\d/, 'its work is kept on its branch in the project')
  board.stop()
  ok('a cancelled task\'s copy is removed after a week, but its work is kept on its branch in the project')
}

{ // ---- a done task's copy goes once its work is in, even when it came in another way than the board's merge
  const { repo, git } = newRepo()
  const { crew, board } = make({ script: WRITES })
  const project = board.saveProject({ name: 'p', cwd: repo, isolate: true })
  const task = board.create({ title: 't', assignee: 'Boss', by: 'you', project: project.id })
  await until(() => task.status === 'in_review', 'the work to be handed in'); await quiet(crew)
  const { dir, branch } = task.copy
  execFileSync('git', ['-C', dir, 'add', '-A']); execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'work']) // agents commit their work
  git('fetch', '-q', dir, 'HEAD:refs/heads/brought') // as an agent's `collective bring`: the work is in, the board never merged it
  board.update(task.id, { by: 'you', status: 'done' })
  board.collectedAt = 0; board.collect()
  assert.equal(existsSync(dir), false, 'the copy is removed: everything in it is already in the project')
  assert.match(git('show', `${branch}:Boss.txt`), /\d/, 'and its branch is kept there too')
  board.stop()
  ok('a done task\'s copy is removed once its work is in, however it got there')
}

{ // ---- a done task whose work was never merged keeps its copy for a while, then it is saved on its branch and removed
  const { repo, git } = newRepo()
  const { crew, board } = make({ script: WRITES })
  const project = board.saveProject({ name: 'p', cwd: repo, isolate: true })
  const task = board.create({ title: 't', assignee: 'Boss', by: 'you', project: project.id })
  await until(() => task.status === 'in_review', 'the work to be handed in'); await quiet(crew)
  board.update(task.id, { by: 'you', status: 'done' })
  const { dir, branch } = task.copy
  board.collectedAt = 0; board.collect()
  assert.ok(existsSync(dir), 'unmerged work is kept at first: its boss may merge it yet')
  task.updatedAt = new Date(Date.now() - 2 * 86400000).toISOString()
  board.spaceOf = () => ({ free: 500, total: 1000 })
  board.collectedAt = 0; board.collect()
  assert.ok(existsSync(dir), 'with room on the disk it is kept for a week')
  board.spaceOf = () => ({ free: 50, total: 1000 })
  board.collectedAt = 0; board.collect()
  assert.equal(existsSync(dir), false, 'on a nearly full disk it goes after a day')
  assert.match(git('show', `${branch}:Boss.txt`), /\d/, 'its work is kept on its branch in the project')
  board.stop()
  ok('a done task\'s unmerged copy is saved on its branch and removed after a day on a nearly full disk, a week otherwise')
}

{ // ---- a copy is not taken away while its agent is still working in it
  const { repo } = newRepo()
  const { crew, board } = make({ seconds: 1 })
  const project = board.saveProject({ name: 'p', cwd: repo, isolate: true })
  const task = board.create({ title: 't', assignee: 'Boss', by: 'you', project: project.id })
  await until(() => task.status === 'in_review', 'the work to be handed in'); await quiet(crew)
  board.merge(task.id, 'you')
  board.comment(task.id, { by: 'you', text: 'one more thing' })
  await until(() => working(crew, task), 'the agent to start again')
  board.update(task.id, { by: 'Boss', status: 'done' }) // the agent closes its own task while its run is still going
  board.collectedAt = 0; board.collect() // the tidy-up comes round during that run
  assert.ok(existsSync(task.copy.dir), 'the copy stays while its agent is working in it')
  crew.stopAll(); await quiet(crew); board.stop()
  ok('a copy is not taken away while its agent is still working in it')
}

{ // ---- nobody else merges into a copy while its agent is working in it
  const { repo } = newRepo()
  const { crew, board } = make({ script: '[ "$CREW_AGENT" = Boss ] && sleep 20; echo report' })
  const project = board.saveProject({ name: 'p', cwd: repo, isolate: true })
  const top = board.create({ title: 'top', assignee: 'Boss', by: 'you', project: project.id })
  const part = board.create({ title: 'part', assignee: 'W1', by: 'Boss', parent: top.id })
  await until(() => part.status === 'in_review' && !part.activeRun, 'the part to be handed in')
  assert.equal(working(crew, top), true, 'the boss is still working in its copy')
  assert.throws(() => board.merge(part.id, 'you'), /is working in the copy this would change/)
  assert.equal(part.copy.merged, undefined)
  crew.stopAll(); await quiet(crew); board.stop()
  ok('nobody else merges into a copy while its agent is working in it')
}

{ // ---- work is not merged while its agent is still working on it
  const { repo } = newRepo()
  const { crew, board } = make({ seconds: 20 })
  const project = board.saveProject({ name: 'p', cwd: repo, isolate: true })
  const task = board.create({ title: 't', assignee: 'Boss', by: 'you', project: project.id })
  await until(() => working(crew, task), 'the agent to start')
  assert.throws(() => board.merge(task.id, 'you'), /is still working on/)
  assert.equal(task.copy.merged, undefined)
  crew.stopAll(); await quiet(crew); board.stop()
  ok('work is not merged while its agent is still working on it')
}

{ // ---- cancelling a task stops the run that is working on it
  const { crew, board } = make({ seconds: 20 })
  const task = board.create({ title: 't', assignee: 'W1', by: 'you' })
  await until(() => working(crew, task), 'the agent to start')
  board.update(task.id, { by: 'you', status: 'cancelled' })
  await until(() => !crew.running().length, 'the run to be stopped', 3000)
  assert.equal(task.status, 'cancelled'); assert.equal(task.runs.length, 1)
  board.stop()
  ok('cancelling a task stops the run that is working on it')
}

{ // ---- cancelling a task cancels its open parts and stops their runs
  const { crew, board } = make({ seconds: 20 })
  const top = board.create({ title: 'top', assignee: 'Boss', by: 'you' })
  const part = board.create({ title: 'part', assignee: 'W1', by: 'Boss', parent: top.id })
  const finished = board.create({ title: 'finished', by: 'Boss', parent: top.id }); board.update(finished.id, { by: 'you', status: 'done' })
  await until(() => working(crew, top) && working(crew, part), 'both to start')
  board.update(top.id, { by: 'you', status: 'cancelled' })
  assert.equal(part.status, 'cancelled')
  assert.equal(finished.status, 'done', 'a part that was already finished stays finished')
  await until(() => !crew.running().length, 'both runs to be stopped', 3000)
  board.stop()
  ok('cancelling a task cancels its open parts and stops their runs')
}

{ // ---- an agent that has spent its money for the month is not started again
  const { crew, board } = make({ seconds: 0.05 })
  crew.setTeam(crew.team.map(member => member.name === 'W1' ? { ...member, budgetUsd: 1 } : member))
  board.create({ title: 'first', assignee: 'W1', by: 'you' }); await quiet(crew)
  for (const worker of crew.list()) worker.costUsd = 2 // that run cost two dollars
  const second = board.create({ title: 'second', assignee: 'W1', by: 'you' })
  assert.equal(second.runs.length, 0)
  assert.match(second.waiting, /reached its budget/)
  assert.equal(crew.member('W1').pausedWhy, 'budget')
  board.stop()
  ok('an agent that has spent its money for the month is not started again')
}

{ // ---- a run that goes over its agent's budget is stopped in the middle
  const { crew, board } = make({ seconds: 20 })
  crew.setTeam(crew.team.map(member => member.name === 'W1' ? { ...member, budgetUsd: 1 } : member))
  const task = board.create({ title: 'dear', assignee: 'W1', by: 'you' })
  await until(() => working(crew, task), 'the agent to start')
  board.enforce()
  assert.equal(working(crew, task), true, 'a run that has cost nothing yet is left alone')
  crew.get(task.activeRun).costUsd = 2; board.enforce()
  assert.match(task.waiting ?? '', /so its run was stopped$/)
  assert.equal(crew.member('W1').pausedWhy, 'budget')
  await until(() => !crew.running().length, 'the run to be stopped', 3000)
  board.stop()
  ok('a run that goes over its agent\'s budget is stopped in the middle')
}

{ // ---- a paused agent is not started on a new task
  const { crew, board } = make({ seconds: 0.05 })
  crew.setTeam(crew.team.map(member => member.name === 'W1' ? { ...member, paused: true } : member))
  const task = board.create({ title: 't', assignee: 'W1', by: 'you' })
  assert.equal(task.runs.length, 0)
  assert.match(task.waiting, /W1 is paused/)
  board.comment(task.id, { by: 'you', text: 'go on' })
  assert.equal(task.runs.length, 0, 'a comment does not start it either')
  await quiet(crew); board.stop()
  ok('a paused agent is not started on a new task')
}

{ // ---- a run stopped by hand is not started again by a comment that came in while it ran
  const { crew, board } = make({ seconds: 20 })
  const task = board.create({ title: 't', assignee: 'W1', by: 'you' })
  await until(() => working(crew, task), 'the agent to start')
  board.comment(task.id, { by: 'you', text: 'also this' }) // arrives during the run
  crew.stop(task.activeRun); await until(() => task.status === 'blocked', 'the task to be marked stuck', 3000)
  await new Promise(resolve => setTimeout(resolve, 300))
  assert.equal(task.runs.length, 1, 'nothing was started after the stop'); assert.equal(crew.running().length, 0)
  assert.equal(board.busy(task), false)
  crew.stopAll(); board.stop()
  ok('a run stopped by hand is not started again by a comment that came in while it ran')
}

{ // ---- a routine does not make a new task while the one from its last round is still open
  const { crew, board } = make({ seconds: 20 })
  const routine = board.saveRoutine({ title: 'every hour', assignee: 'W1', minutes: 60 })
  const first = board.runRoutine(routine)
  assert.equal(board.runRoutine(routine), undefined)
  assert.match(routine.skipped, new RegExp(`${first.id} from the last round is still`))
  assert.equal(board.list().length, 1)
  board.update(first.id, { by: 'you', status: 'cancelled' })
  assert.ok(board.runRoutine(routine), 'once the last one is closed the next round is made')
  assert.equal(routine.skipped, undefined)
  crew.stopAll(); await quiet(crew); board.stop()
  ok('a routine does not make a new task while the one from its last round is still open')
}

{ // ---- T-9: a new routine is off unless enabled is explicitly true
  const { crew, board } = make({ seconds: 0.05 })
  const routine = board.saveRoutine({ title: 'off by default', assignee: 'W1', minutes: 60 })
  assert.equal(routine.enabled, false, 'a new routine without enabled is switched off')
  routine.nextAt = new Date(Date.now() - 1000).toISOString()
  board.runDue()
  assert.equal(board.list().length, 0, 'a due but switched-off routine creates no work')
  board.saveRoutine({ id: routine.id, title: 'still off' })
  assert.equal(routine.enabled, false, 'updating a routine without enabled does not switch it on')
  board.runDue()
  assert.equal(board.list().length, 0, 'it is still off after the update')
  board.stop()
  ok('a new routine without enabled is off, runDue makes nothing, and an update that omits enabled leaves it off')
}

{ // ---- T-9: an explicitly enabled routine still runs when due, and an update that omits enabled leaves it on
  const { crew, board } = make({ seconds: 0.05 })
  const routine = board.saveRoutine({ title: 'on when asked', assignee: 'W1', minutes: 60, enabled: true })
  assert.equal(routine.enabled, true, 'explicit enabled true switches a new routine on')
  board.saveRoutine({ id: routine.id, title: 'on renamed' })
  assert.equal(routine.enabled, true, 'updating a routine without enabled does not switch it off')
  routine.nextAt = new Date(Date.now() - 1000).toISOString()
  board.runDue()
  const made = board.list()
  assert.equal(made.length, 1, 'a due enabled routine creates its task')
  assert.equal(made[0].title, 'on renamed')
  crew.stopAll(); await quiet(crew); board.stop()
  ok('an explicitly enabled routine runs when due and an update that omits enabled leaves it on')
}

{ // ---- a round the board marked stuck (its run failed) does not hold up the routine; one its agent blocked does
  const { crew, board } = make({ seconds: 0.05 })
  const routine = board.saveRoutine({ title: 'every quarter hour', assignee: 'W1', minutes: 15 })
  const first = board.runRoutine(routine)
  await until(() => !first.activeRun && crew.running().length === 0, 'the first round\'s run to end', 5000)
  board.setStatus(first, 'blocked', 'board', "W1's run failed: the connection dropped")
  const second = board.runRoutine(routine)
  assert.ok(second, 'the next round is made')
  assert.equal(first.status, 'cancelled')
  assert.ok(first.thread.some(entry => /got stuck on its own run/.test(String(entry.text))), 'the reason is kept on the old round')
  await until(() => !second.activeRun && crew.running().length === 0, 'the second round\'s run to end', 5000)
  board.setStatus(second, 'blocked', 'W1', 'waiting for the owner')
  assert.equal(board.runRoutine(routine), undefined, 'a round its agent blocked still holds the routine')
  assert.equal(second.status, 'blocked')
  crew.stopAll(); await quiet(crew); board.stop()
  ok('a round the board marked stuck does not hold up the routine')
}

{ // ---- a project can leave a big folder out of every copy; work merges back and the project keeps that folder whole
  const repo = mkdtempSync(join(tmpdir(), 'board-leaveout-'))
  const git = (...args) => execFileSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { encoding: 'utf8' }).trim()
  git('init', '-q', '-b', 'main'); writeFileSync(join(repo, 'readme.txt'), 'start\n')
  execFileSync('mkdir', ['-p', join(repo, 'evidence', 'deep')]); writeFileSync(join(repo, 'evidence', 'deep', 'big.bin'), 'lots\n'); writeFileSync(join(repo, 'evidence', 'note.md'), 'n\n')
  git('add', '-A'); git('commit', '-q', '-m', 'start')
  const dir = mkdtempSync(join(tmpdir(), 'board-check-'))
  const crew = new Crew({ stateDir: dir }), board = new Board(crew)
  // the agent changes one file and saves everything it sees, as agents are told to
  crew.addRunner({ id: 'fake', bin: 'sh', argv: ['-c', '[ -e evidence ] && echo "saw evidence" > saw.txt; [ "$CREW_AGENT" = Boss ] || echo "$CREW_AGENT was here" >> readme.txt; git -c user.name=t -c user.email=t@t add -A && git -c user.name=t -c user.email=t@t commit -q -m work; echo report', '{prompt}'] })
  crew.setTeam([{ name: 'Boss', cli: 'fake' }, { name: 'W1', cli: 'fake', reportsTo: 'Boss' }])
  assert.throws(() => board.saveProject({ name: 'bad', cwd: repo, isolate: true, leaveOut: ['../x'] }), /plain folder name/)
  const project = board.saveProject({ name: 'app', cwd: repo, isolate: true, leaveOut: 'evidence' })
  assert.deepEqual(project.leaveOut, ['evidence'])
  const top = board.create({ title: 'top', assignee: 'Boss', by: 'you', project: project.id })
  const one = board.create({ title: 'one', assignee: 'W1', by: 'Boss', parent: top.id })
  await until(() => one.status === 'in_review', () => `the part to be handed in: ${one.status} ${one.waiting ?? ''} ${one.thread.at(-1)?.text}`)
  await quiet(crew)
  assert.equal(existsSync(join(one.copy.dir, 'evidence')), false, 'the copy starts without the folder')
  assert.equal(existsSync(join(one.copy.dir, 'saw.txt')), false)
  assert.match(one.thread.find(entry => entry.kind === 'run')?.text ?? '', /./)
  assert.match(board.brief(one, crew.member('W1')), /starts without these folders of the project: evidence/)
  board.merge(one.id, 'Boss')
  assert.match(readFileSync(join(top.copy.dir, 'readme.txt'), 'utf8'), /W1 was here/)
  board.update(one.id, { by: 'Boss', status: 'done' })
  board.merge(top.id, 'you')
  assert.match(readFileSync(join(repo, 'readme.txt'), 'utf8'), /W1 was here/)
  assert.equal(readFileSync(join(repo, 'evidence', 'deep', 'big.bin'), 'utf8'), 'lots\n', 'the project keeps the folder')
  assert.equal(git('ls-files', 'evidence').split('\n').length, 2, 'no deletion of its files was committed')
  crew.stopAll(); await quiet(crew); board.stop()
  ok('a project can leave a big folder out of every copy; work merges back and the project keeps that folder whole')
}

{ // ---- a lead under a chief keeps its standing mission in progress when a turn ends, so it does not fill the inbox
  const { crew, board } = make()
  crew.setTeam([{ name: 'Chief', cli: 'fake' }, { name: 'Boss', cli: 'fake', reportsTo: 'Chief' }, { name: 'W1', cli: 'fake', reportsTo: 'Boss' }])
  const top = board.create({ title: 'standing mission', assignee: 'Boss', by: 'you' })
  const part = board.create({ title: 'part', assignee: 'W1', by: 'Boss', parent: top.id })
  await until(() => part.status === 'in_review' && !working(crew, top) && top.runs.length >= 2, 'the part to be handed in and the lead to stop')
  await quiet(crew)
  assert.equal(top.status, 'in_progress')
  assert.match(top.waiting, /waiting for its next order/)
  board.comment(top.id, { by: 'Chief', text: 'next: hand out the second part' })
  await until(() => top.runs.length >= 3, 'the chief\'s order to wake it')
  crew.stopAll(); await quiet(crew); board.stop()
  ok('a lead under a chief keeps its standing mission in progress when a turn ends, so it does not fill the inbox')
}

{ // ---- a round handed in for checking does not stop the routine: the next round closes it and starts
  const { crew, board } = make({ seconds: 20 })
  const routine = board.saveRoutine({ title: 'every hour', assignee: 'W1', minutes: 60 })
  const first = board.runRoutine(routine)
  crew.stopAll(); await quiet(crew)
  board.update(first.id, { by: 'W1', status: 'in_review' })
  const second = board.runRoutine(routine)
  assert.ok(second, 'the next round is made')
  assert.equal(board.get(first.id).status, 'done')
  assert.match(board.get(first.id).thread.at(-2)?.text + board.get(first.id).thread.at(-1)?.text, /nobody had checked/)
  crew.stopAll(); await quiet(crew); board.stop()
  ok('a round handed in for checking does not stop the routine: the next round closes it and starts')
}

{ // ---- a conversation saved by another tool is not resumed: the run starts fresh
  const { crew, board } = make()
  const task = board.create({ title: 't', assignee: 'W1', by: 'you' })
  await until(() => task.runs.length === 1 && !working(crew, task), 'the first run to end')
  task.sessions.W1 = 'held-by-another-tool'; task.sessionTools = { W1: 'some-other-tool' }
  board.comment(task.id, { by: 'you', text: 'carry on' })
  await until(() => task.runs.length === 2, 'a second run')
  assert.notEqual(task.sessions.W1, 'held-by-another-tool')
  assert.equal(task.sessionTools?.W1 === 'some-other-tool', false)
  crew.stopAll(); await quiet(crew); board.stop()
  ok('a conversation saved by another tool is not resumed: the run starts fresh')
}

{ // ---- an order from the agent's boss buys more runs, but never past three times the limit without a person
  const { crew, board } = make()
  const task = board.create({ title: 't', assignee: 'W1', by: 'you' })
  await until(() => task.runs.length === 1 && !working(crew, task), 'the first run to end')
  crew.maxRunning = 0 // every place taken: a wake that passes the limit only queues, so no real run adds to the count
  let n = task.thread.at(-1)?.n ?? 0
  const runs = count => { for (let i = 0; i < count; i++) task.thread.push({ n: ++n, at: new Date().toISOString(), by: 'W1', kind: 'run', text: 'started working' }) }
  const order = () => task.thread.push({ n: ++n, at: new Date().toISOString(), by: 'Boss', kind: 'comment', text: 'next: do the second part' })
  const blockedAfterWake = () => { task.status = 'in_progress'; board.wakeOne(task); return task.status === 'blocked' }
  runs(12); assert.equal(blockedAfterWake(), true, '12 runs with no word stop it')
  order(); assert.equal(blockedAfterWake(), false, 'an order from its boss lets it go on')
  runs(12); order(); runs(11); order() // 1 real run + 12 + 12 + 11 = 36 since the person
  assert.equal(blockedAfterWake(), true, 'never more than 36 runs without a person')
  board.stop()
  ok('an order from the agent\'s boss buys more runs, but never past three times the limit without a person')
}

{ // ---- a part that blocks and wakes its boss is with its boss, not the owner's
  const { crew, board } = make()
  const top = board.create({ title: 'top', assignee: 'Boss', by: 'you' })
  const part = board.create({ title: 'part', assignee: 'W1', by: 'Boss', parent: top.id })
  board.update(part.id, { by: 'W1', status: 'blocked', note: 'need the password' })
  await until(() => top.status === 'blocked', 'the block to travel up')
  assert.equal(part.bossTold, true, 'the boss that was woken is told the part is stuck')
  assert.equal(board.withBoss(part), true)
  assert.equal(board.summary(part).withBoss, true)
  assert.equal(board.needsCount(), 1, 'only the boss\'s own blocked task waits for the owner')
  await quiet(crew); board.stop()
  ok('a part that blocks and wakes its boss is with its boss, not the owner\'s')
}

{ // ---- the loop limit the owner set is kept across a restart
  const first = make({ seconds: 0.05 })
  assert.notEqual(first.crew.loopLimit, 7)
  first.board.setSettings({ loopLimit: 7 })
  first.board.saveNow(); first.board.stop()
  const crew = new Crew({ stateDir: first.dir }), board = new Board(crew)
  assert.equal(crew.loopLimit, 7, 'the limit comes back with the board')
  board.stop()
  ok('the loop limit the owner set is kept across a restart')
}

// ---- T-61: the several-attempts audit findings (attempts-audit/REPORT.md 2-10, 14 and 16), each reproduced first.
// A failing check is reported and the next one still runs, so every reproduction can be seen failing before its fix.
const failures = []
const regression = async (name, body) => { try { await body(); ok(name) } catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${String(error?.message ?? error).split('\n')[0]}`) } }
const pause = ms => new Promise(resolve => setTimeout(resolve, ms))
/** Attempts with a team two levels deep (X1 reports to W1). Each run writes "by <agent>" and sleeps what `slow` set, 0.05 s otherwise. */
const treeSetup = ({ maxRunning = 12 } = {}) => {
  const ctl = mkdtempSync(join(tmpdir(), 'board-ctl-'))
  const made = attemptSetup({ maxRunning, argv: ['-c', `echo "by $CREW_AGENT" > "$CREW_AGENT.txt"; sleep "$(cat "${ctl}/$CREW_AGENT" 2>/dev/null || echo 0.05)"; echo report`, '{prompt}'] })
  made.crew.setTeam([{ name: 'Boss', cli: 'fake' }, { name: 'W1', cli: 'fake', reportsTo: 'Boss' }, { name: 'W2', cli: 'fake', reportsTo: 'Boss' }, { name: 'W3', cli: 'fake', reportsTo: 'Boss' }, { name: 'X1', cli: 'fake', reportsTo: 'W1' }])
  made.slow = (name, seconds) => writeFileSync(join(ctl, name), String(seconds))
  made.done = async () => { made.board.stop(); made.crew.stopAll(); await quiet(made.crew) }
  return made
}
const card = (board, start, task) => board.attemptsView(start.id).attempts.find(entry => entry.id === task.id)
const GITTY = /\b(git|branch|branches|checked out|check(ed)? ?out|fetch|refs?|HEAD|worktree|commit)\b/i

await regression('F3: Drop and Keep keep the work of a part three levels down on its own branch in the project', async () => {
  const made = treeSetup(), { crew, board, project, git } = made
  try {
    for (const settle of ['drop', 'keep']) {
      const start = board.create({ title: `deep ${settle}`, project: project.id, attempts: ['Boss', 'W2'], by: 'you' })
      const [boss, other] = board.attemptsOf(start)
      const part = board.create({ title: 'part', assignee: 'W1', parent: boss.id, by: 'Boss' })
      const deep = board.create({ title: 'deep part', assignee: 'X1', parent: part.id, by: 'W1' })
      await until(() => part.status === 'in_review' && deep.status === 'in_review' && board.groupState(start) === 'ended', 'the whole tree to hand in')
      await quiet(crew)
      if (settle === 'drop') board.dropAttempts(start.id); else board.keepAttempt(start.id, other.id)
      assert.equal(existsSync(boss.copy.dir) || existsSync(part.copy.dir) || existsSync(deep.copy.dir), false, 'the copies are gone')
      assert.equal(git('show', `${part.copy.branch}:W1.txt`), 'by W1')
      assert.equal(git('show', `${deep.copy.branch}:X1.txt`), 'by X1', `${settle}: the part three levels down kept its work`)
    }
  } finally { await made.done() }
})

await regression('F3: a finished task\'s copy carries the branches of every task below it when it is tidied', async () => {
  const made = treeSetup(), { crew, board, project, git } = made
  try {
    const top = board.create({ title: 'top', assignee: 'Boss', by: 'you', project: project.id })
    const part = board.create({ title: 'part', assignee: 'W1', parent: top.id, by: 'Boss' })
    const deep = board.create({ title: 'deep', assignee: 'X1', parent: part.id, by: 'W1' })
    await until(() => [top, part, deep].every(task => task.status === 'in_review'), 'the tree to hand in'); await quiet(crew)
    board.update(deep.id, { by: 'you', status: 'cancelled' }); await quiet(crew)
    deep.updatedAt = new Date(Date.now() - 8 * 86400000).toISOString()
    board.collectedAt = 0; board.collect()
    assert.equal(existsSync(deep.copy.dir), false, 'the cancelled part\'s copy was parked')
    board.merge(part.id, 'you'); board.update(part.id, { by: 'you', status: 'done' }); await quiet(crew)
    board.merge(top.id, 'you'); board.update(top.id, { by: 'you', status: 'done' })
    assert.equal(existsSync(top.copy.dir), false, 'the top copy was tidied')
    assert.equal(git('show', `${deep.copy.branch}:X1.txt`), 'by X1')
  } finally { await made.done() }
})

await regression('F4: Stop all stops the parts under an attempt, and a part moving afterwards starts nothing', async () => {
  const made = treeSetup(), { crew, board, project, slow } = made
  slow('W1', 20)
  try {
    const start = board.create({ title: 'stop the tree', project: project.id, attempts: ['Boss', 'W2'], by: 'you' })
    const [boss, other] = board.attemptsOf(start)
    const part = board.create({ title: 'long part', assignee: 'W1', parent: boss.id, by: 'Boss' })
    await until(() => working(crew, part) && !working(crew, boss) && other.status === 'in_review', 'the part to run under a waiting attempt')
    assert.equal(board.groupState(start), 'running', 'a running part keeps the group going')
    const runs = boss.runs.length
    board.stopAttempts(start.id)
    await until(() => !working(crew, part), 'the part\'s run to be stopped', 3000)
    await pause(300)
    assert.equal(part.status, 'blocked')
    assert.equal(boss.runs.length, runs, 'the stopped attempt was not started again')
    assert.equal(board.groupState(start), 'ended')
    board.update(part.id, { by: 'W1', status: 'in_review' })
    await pause(200)
    assert.equal(boss.runs.length, runs, 'a part handing in after the stop does not wake the stopped attempt')
    assert.equal(working(crew, boss), false)
  } finally { await made.done() }
})

await regression('F4: an attempt handed in while its part still runs keeps the group going, and Keep is refused', async () => {
  const made = treeSetup(), { crew, board, project, slow } = made
  slow('W1', 20)
  try {
    const start = board.create({ title: 'keep too early', project: project.id, attempts: ['Boss', 'W2'], by: 'you' })
    const [boss, other] = board.attemptsOf(start)
    const part = board.create({ title: 'long part', assignee: 'W1', parent: boss.id, by: 'Boss' })
    await until(() => working(crew, part) && !working(crew, boss) && other.status === 'in_review', 'the part to run')
    board.update(boss.id, { by: 'Boss', status: 'in_review' })
    assert.equal(board.groupState(start), 'running')
    assert.equal(start.status, 'in_progress')
    assert.throws(() => board.keepAttempt(start.id, boss.id), /still going/)
    assert.equal(start.group.closed, undefined)
  } finally { await made.done() }
})

await regression('F5: an attempt in an open group cannot be accepted as done by the owner', async () => {
  const { crew, board, project } = attemptSetup({ argv: ['-c', 'if [ "$CREW_AGENT" = W1 ]; then echo "boom" >&2; exit 1; else echo "by $CREW_AGENT" > "$CREW_AGENT.txt"; echo report; fi', '{prompt}'] })
  try {
    const start = board.create({ title: 'accept refused', project: project.id, attempts: ['W1', 'W2'], by: 'you' })
    const [failed, fine] = board.attemptsOf(start)
    await until(() => board.groupState(start) === 'ended', 'the group to end'); await quiet(crew)
    for (const task of [failed, fine]) assert.throws(() => board.update(task.id, { by: 'you', status: 'done' }), /Compare attempts/)
    for (const task of [failed, fine]) assert.match(board.summary(task).acceptWhy, /Compare attempts/)
    assert.equal(failed.status, 'blocked'); assert.ok(failed.failed, 'the failure is still on record')
    assert.equal(board.attemptState(failed), 'failed')
    board.keepAttempt(start.id, fine.id)
    assert.equal(fine.status, 'done')
  } finally { board.stop(); crew.stopAll(); await quiet(crew) }
})

await regression('F6: attempts of a settled group cannot be reopened or started again', async () => {
  const made = treeSetup(), { crew, board, project } = made
  try {
    const start = board.create({ title: 'settled', project: project.id, attempts: ['W1', 'W2'], by: 'you' })
    await until(() => board.groupState(start) === 'ended', 'the group to end'); await quiet(crew)
    const [kept, other] = board.attemptsOf(start)
    board.keepAttempt(start.id, kept.id)
    for (const task of [kept, other]) {
      const runs = task.runs.length, status = task.status
      assert.throws(() => board.comment(task.id, { by: 'you', text: 'one more thing' }), /already kept one or dropped them all/)
      assert.throws(() => board.update(task.id, { by: 'you', status: 'in_progress' }), /already kept one or dropped them all/)
      assert.throws(() => board.update(task.id, { by: task.assignee, status: 'in_review' }), /already kept one or dropped them all/)
      assert.equal(task.runs.length, runs); assert.equal(task.status, status)
      assert.doesNotMatch(String((() => { try { board.comment(task.id, { by: 'you', text: 'x' }) } catch (error) { return error.message } })()), GITTY)
    }
    for (const task of [kept, other]) { assert.match(board.summary(task).settledWhy, /already kept one or dropped them all/); assert.equal(board.summary(task).acceptWhy, undefined) }
    assert.equal(board.needsCount(), 0)
  } finally { await made.done() }
})

await regression('F7: an attempt whose agent is paused or has nothing to run on ends as not started, and the group reaches Needs you', async () => {
  const made = treeSetup(), { crew, board, project } = made
  try {
    crew.member('W2').paused = true
    delete crew.member('W3').cli
    const told = []; board.needsOwner = (kind, text, id) => told.push({ kind, id })
    const start = board.create({ title: 'two cannot start', project: project.id, attempts: ['W1', 'W2', 'W3'], by: 'you' })
    const [fine, paused, nothing] = board.attemptsOf(start)
    await until(() => board.groupState(start) !== 'running', 'the group to end', 4000)
    await quiet(crew)
    assert.equal(board.groupState(start), 'ended')
    assert.equal(start.status, 'in_review'); assert.equal(board.needsCount(), 1)
    assert.deepEqual(told.filter(entry => entry.id === start.id).map(entry => entry.kind), ['review'])
    for (const [task, why] of [[paused, /paused/], [nothing, /Runs on/]]) {
      const shown = card(board, start, task)
      assert.equal(shown.state, 'not_started'); assert.match(shown.reason, why); assert.equal(shown.canKeep, false)
      assert.throws(() => board.keepAttempt(start.id, task.id), /never started/)
    }
    assert.equal(card(board, start, fine).canKeep, true)
  } finally { await made.done() }
})

await regression('F7: every copy is made before any run starts, and an attempt whose copy fails ends as not started', async () => {
  const made = treeSetup(), { crew, board, project, dir } = made
  try {
    const order = [], realStart = crew.start.bind(crew), realCopy = board.copyFor.bind(board)
    crew.start = (...args) => { order.push('run'); return realStart(...args) }
    board.copyFor = task => { order.push(`copy ${task.id}`); return realCopy(task) }
    const broken = `T-${board.counter + 3}` // the second attempt
    execFileSync('mkdir', ['-p', join(dir, 'copies', broken, 'in-the-way')])
    const start = board.create({ title: 'a copy fails', project: project.id, attempts: ['W1', 'W2'], by: 'you' })
    const [fine, failed] = board.attemptsOf(start)
    assert.equal(failed.id, broken)
    assert.ok(order.indexOf(`copy ${failed.id}`) < order.indexOf('run'), `every copy before the first run: ${order.join(', ')}`)
    await until(() => board.groupState(start) !== 'running', 'the group to end', 4000)
    assert.equal(failed.runs.length, 0); assert.equal(fine.runs.length, 1)
    const shown = card(board, start, failed)
    assert.equal(shown.state, 'not_started'); assert.doesNotMatch(shown.reason, GITTY); assert.match(shown.reason, /copy/)
    assert.equal(start.status, 'in_review'); assert.equal(board.needsCount(), 1)
  } finally { await made.done() }
})

await regression('F7: an attempt stopped by its budget part-way ends, and the group reaches Needs you', async () => {
  const made = treeSetup(), { crew, board, project, slow } = made
  slow('W1', 20)
  try {
    const start = board.create({ title: 'over budget', project: project.id, attempts: ['W1', 'W2'], by: 'you' })
    const [dear, fine] = board.attemptsOf(start)
    await until(() => fine.status === 'in_review' && working(crew, dear), 'one to finish while the other runs')
    crew.member('W1').budgetUsd = 0.01; crew.get(dear.activeRun).costUsd = 0.02; board.enforce()
    await until(() => !working(crew, dear), 'the over-budget run to stop', 3000)
    await until(() => board.groupState(start) !== 'running', 'the group to end', 3000)
    const shown = card(board, start, dear)
    assert.equal(shown.state, 'stopped'); assert.match(shown.reason, /budget/); assert.equal(shown.canKeep, false)
    assert.equal(start.status, 'in_review'); assert.equal(board.needsCount(), 1)
  } finally { await made.done() }
})

await regression('F7/F8: after a restart a group whose runs were cut off reaches Needs you', async () => {
  const made = treeSetup(), { crew, board, project, slow, dir } = made
  slow('W1', 20); slow('W2', 20)
  let board2
  try {
    const start = board.create({ title: 'cut off', project: project.id, attempts: ['W1', 'W2'], by: 'you' })
    await until(() => board.attemptsOf(start).every(task => working(crew, task)), 'both to run')
    crew.saveNow(); board.saveNow(); board.stop()
    const crew2 = new Crew({ stateDir: dir }); board2 = new Board(crew2)
    const told = []; board2.needsOwner = (kind, text, id) => told.push({ kind, id })
    board2.start()
    const again = board2.get(start.id)
    assert.equal(board2.groupState(again), 'none_finished')
    assert.equal(again.status, 'in_review'); assert.equal(board2.needsCount(), 1)
    assert.deepEqual(told.map(entry => entry.id), [start.id])
    assert.equal(board2.attemptsView(start.id).attempts.every(entry => entry.state === 'stopped' && /restarted/.test(entry.reason)), true)
  } finally { board2?.stop(); await made.done() }
})

await regression('F8: after a restart a group whose attempts handed in during their runs reaches Needs you', async () => {
  const made = treeSetup(), { crew, board, project, slow, dir } = made
  slow('W1', 3); slow('W2', 3)
  let board2
  try {
    const start = board.create({ title: 'handed in, then a restart', project: project.id, attempts: ['W1', 'W2'], by: 'you' })
    const attempts = board.attemptsOf(start)
    await until(() => attempts.every(task => working(crew, task)), 'both to run')
    for (const task of attempts) board.update(task.id, { by: task.assignee, status: 'in_review' })
    assert.equal(attempts.every(task => task.tellLater), true)
    crew.saveNow(); board.saveNow(); board.stop()
    const crew2 = new Crew({ stateDir: dir }); board2 = new Board(crew2)
    const told = []; board2.needsOwner = (kind, text, id) => told.push({ kind, id })
    board2.start()
    const again = board2.get(start.id)
    assert.equal(board2.groupState(again), 'ended')
    assert.equal(again.status, 'in_review'); assert.equal(board2.needsCount(), 1)
    assert.deepEqual(told.map(entry => [entry.kind, entry.id]), [['review', start.id]])
  } finally { board2?.stop(); await made.done() }
})

await regression('F9: Keep and Drop write their result at once, and a Keep cut off after its merge is finished at the next start', async () => {
  const made = treeSetup(), { crew, board, project, dir } = made
  let board2
  try {
    const file = join(dir, 'board.json')
    const start = board.create({ title: 'keep then a crash', project: project.id, attempts: ['W1', 'W2'], by: 'you' })
    await until(() => board.groupState(start) === 'ended', 'the group to end'); await quiet(crew)
    board.saveNow()
    let snapshot
    const realMerge = board.merge.bind(board)
    board.merge = (...args) => { const merged = realMerge(...args); snapshot = readFileSync(file, 'utf8'); return merged }
    const [chosen] = board.attemptsOf(start)
    board.keepAttempt(start.id, chosen.id)
    const keptOnDisk = JSON.parse(readFileSync(file, 'utf8')).tasks.find(task => task.id === start.id)
    assert.equal(keptOnDisk.group.closed, 'kept', 'the kept state is on disk straight away')
    assert.equal(keptOnDisk.status, 'done', 'the starting task is done on disk straight away after Keep')
    const dropped = board.create({ title: 'drop and save', project: project.id, attempts: ['W1', 'W2'], by: 'you' })
    await until(() => board.groupState(dropped) === 'ended', 'the second group to end'); await quiet(crew)
    board.dropAttempts(dropped.id)
    const droppedOnDisk = JSON.parse(readFileSync(file, 'utf8')).tasks.find(task => task.id === dropped.id)
    assert.equal(droppedOnDisk.group.closed, 'dropped', 'the dropped state is on disk straight away')
    assert.equal(droppedOnDisk.status, 'cancelled', 'the starting task is cancelled on disk straight away after Drop')
    board.stop()
    writeFileSync(file, snapshot) // DSH stopped right after the merge
    board2 = new Board(new Crew({ stateDir: dir })); board2.start()
    const again = board2.get(start.id)
    assert.equal(board2.groupState(again), 'kept'); assert.equal(again.group.kept, chosen.id)
    assert.equal(again.status, 'done'); assert.equal(board2.get(chosen.id).status, 'done')
    assert.match(board2.attemptsView(start.id).words, /You kept/)
  } finally { board2?.stop(); await made.done() }
})

await regression('F10: stop everything clears queued attempts first, so nothing starts after it (three attempts, one place)', async () => {
  const made = treeSetup({ maxRunning: 1 }), { crew, board, project, slow } = made
  for (const name of ['W1', 'W2', 'W3', 'Boss']) slow(name, 20)
  try {
    const start = board.create({ title: 'more than places', project: project.id, attempts: ['W1', 'W2', 'W3'], by: 'you' })
    const attempts = board.attemptsOf(start)
    const errand = board.create({ title: 'an ordinary queued task', assignee: 'Boss', by: 'you' })
    assert.equal(crew.running().length, 1)
    assert.equal(attempts.slice(1).every(task => task.queued), true)
    const result = board.stopEverything('you')
    assert.ok(result && typeof result === 'object')
    await until(() => crew.running().length === 0, 'every run to stop', 3000)
    await pause(400)
    assert.equal(crew.running().length, 0, 'nothing started after the stop')
    assert.deepEqual(attempts.map(task => task.runs.length), [1, 0, 0])
    assert.equal(errand.runs.length, 0)
    assert.notEqual(board.groupState(start), 'running')
    assert.throws(() => board.stopEverything('W1'), /Only the owner/)
  } finally { await made.done() }
})

await regression('F14: an attempt\'s cost and time count the runs of every task below it', async () => {
  const made = treeSetup(), { crew, board, project } = made
  try {
    const start = board.create({ title: 'cost of a tree', project: project.id, attempts: ['Boss', 'W2'], by: 'you' })
    const [boss] = board.attemptsOf(start)
    const part = board.create({ title: 'part', assignee: 'W1', parent: boss.id, by: 'Boss' })
    const deep = board.create({ title: 'deep', assignee: 'X1', parent: part.id, by: 'W1' })
    await until(() => board.groupState(start) === 'ended', 'the group to end'); await quiet(crew)
    assert.equal(card(board, start, boss).costUsd, null, 'no run reported a cost')
    crew.get(boss.runs[0]).costUsd = 1; crew.get(deep.runs[0]).costUsd = 5
    assert.equal(card(board, start, boss).costUsd, 6)
    const ms = [boss, part, deep].flatMap(task => task.runs).map(id => crew.get(id)).reduce((total, worker) => total + Math.max(0, Date.parse(worker.endedAt) - Date.parse(worker.startedAt)), 0)
    assert.equal(card(board, start, boss).ms, ms)
  } finally { await made.done() }
})

await regression('F16: a copy that could not be removed is said so in plain words, once, and Keep refuses in plain words', async () => {
  const made = treeSetup(), { crew, board, project, git } = made
  const logs = []; crew.log = text => logs.push(String(text))
  try {
    for (const settle of ['keep', 'drop']) {
      const start = board.create({ title: `left behind ${settle}`, project: project.id, attempts: ['W1', 'W2'], by: 'you' })
      await until(() => board.groupState(start) === 'ended', 'the group to end'); await quiet(crew)
      const [chosen, other] = board.attemptsOf(start)
      const aside = mkdtempSync(join(tmpdir(), 'board-aside-'))
      git('worktree', 'add', '-q', join(aside, 'open'), '-b', other.copy.branch) // the owner opened that attempt's work in the project
      if (settle === 'keep') {
        const refusal = (() => { try { board.keepAttempt(start.id, other.id); return '' } catch (error) { return error.message } })()
        assert.ok(refusal, 'keeping the attempt that is open in the project is refused'); assert.doesNotMatch(refusal, GITTY)
        assert.equal(start.group.closed, undefined)
        board.keepAttempt(start.id, chosen.id)
      } else board.dropAttempts(start.id)
      assert.equal(existsSync(other.copy.dir), true, 'the copy that could not go is kept')
      const view = board.attemptsView(start.id), shown = view.attempts.find(entry => entry.id === other.id)
      assert.doesNotMatch(view.words, /copies (were )?removed/); assert.match(view.words, /could not be removed/)
      assert.ok(shown.copyLeft, 'the card says its copy is still there'); assert.doesNotMatch(shown.copyLeft, GITTY)
      for (const text of [view.words, start.thread.at(-1).text, ...other.thread.slice(-3).map(entry => entry.text)]) assert.doesNotMatch(text, GITTY, text)
      const before = logs.length, notes = other.thread.length
      board.collectedAt = 0; board.collect(); board.collectedAt = 0; board.collect()
      assert.equal(logs.length, before, 'no repeated log lines'); assert.equal(other.thread.length, notes, 'no repeated notes')
      git('worktree', 'remove', '--force', join(aside, 'open'))
      board.collectedAt = 0; board.collect()
      assert.equal(existsSync(other.copy.dir), false, 'removed once it is free')
      assert.equal(board.attemptsView(start.id).attempts.find(entry => entry.id === other.id).copyLeft, undefined)
      assert.doesNotMatch(board.attemptsView(start.id).words, /could not be removed/)
    }
  } finally { await made.done() }
})

await regression('F19: every dropped attempt, and every part three levels down, keeps its work in the project', async () => {
  const made = treeSetup(), { crew, board, project, git, repo } = made
  try {
    const head = git('rev-parse', 'HEAD')
    const start = board.create({ title: 'keep every branch of a drop', project: project.id, attempts: ['Boss', 'W2'], by: 'you' })
    const [boss, other] = board.attemptsOf(start)
    const bossPart = board.create({ title: 'a part under Boss', assignee: 'W1', parent: boss.id, by: 'Boss' })
    const bossDeep = board.create({ title: 'a part under W1', assignee: 'X1', parent: bossPart.id, by: 'W1' })
    const otherPart = board.create({ title: 'a part under W2', assignee: 'W1', parent: other.id, by: 'you' })
    const otherDeep = board.create({ title: 'a part under the other W1', assignee: 'X1', parent: otherPart.id, by: 'W1' })
    const tree = [boss, other, bossPart, bossDeep, otherPart, otherDeep]
    await until(() => board.groupState(start) === 'ended' && tree.every(task => task.status === 'in_review'), 'every attempt and part to hand in')
    await quiet(crew)
    board.dropAttempts(start.id)
    for (const task of tree) {
      assert.ok(task.copy?.branch, `${task.id} had its own branch`)
      assert.equal(git('show', `${task.copy.branch}:${task.assignee}.txt`), `by ${task.assignee}`, `${task.id}'s work is still saved in the project`)
      assert.equal(existsSync(task.copy.dir), false, `${task.id}'s copy was removed`)
    }
    assert.equal(git('show', `${bossDeep.copy.branch}:X1.txt`), 'by X1', 'the work three levels down is there')
    assert.equal(git('rev-parse', 'HEAD'), head, 'the project itself was not changed')
    assert.equal(git('status', '--porcelain'), '')
    assert.equal(existsSync(join(repo, 'Boss.txt')), false)
  } finally { await made.done() }
})

await regression('F19: a failed attempt keeps the raw error it printed in its thread', async () => {
  const { crew, board, project } = attemptSetup({ argv: ['-c', 'if [ "$CREW_AGENT" = W1 ]; then echo "RAW-ERROR-MARKER: permission denied for /tmp/private" >&2; exit 1; else echo "by $CREW_AGENT" > "$CREW_AGENT.txt"; echo report; fi', '{prompt}'] })
  try {
    const start = board.create({ title: 'keep the failure evidence', project: project.id, attempts: ['W1', 'W2'], by: 'you' })
    await until(() => board.groupState(start) === 'ended', 'the group to end'); await quiet(crew)
    const failed = board.attemptsOf(start).find(task => task.assignee === 'W1')
    assert.equal(board.attemptState(failed), 'failed')
    const runLine = failed.thread.filter(entry => entry.kind === 'run' && /run failed/.test(entry.text)).at(-1)
    assert.ok(runLine, 'the failed run is on the thread')
    assert.match(runLine.text, /RAW-ERROR-MARKER: permission denied for \/tmp\/private/, runLine.text)
    assert.match(failed.failed?.words ?? '', /does not recognise/, 'the owner still gets plain words')
  } finally { board.stop(); crew.stopAll(); await quiet(crew) }
})

await regression('F19: a Keep cut off before its merge is undone at the next start, and can be done again', async () => {
  const made = treeSetup(), { crew, board, project, dir, repo } = made
  let board2
  try {
    const file = join(dir, 'board.json')
    const start = board.create({ title: 'a keep stopped before its merge', project: project.id, attempts: ['W1', 'W2'], by: 'you' })
    await until(() => board.groupState(start) === 'ended', 'the group to end'); await quiet(crew)
    board.saveNow()
    const [chosen] = board.attemptsOf(start)
    let snapshot
    const realMerge = board.merge.bind(board)
    board.merge = () => {
      // DSH stops in the moment after the recovery mark is written and before the merge
      board.saveNow()
      snapshot = readFileSync(file, 'utf8')
      throw new Error('simulated stop before the merge')
    }
    assert.throws(() => board.keepAttempt(start.id, chosen.id), /simulated stop before the merge/)
    board.merge = realMerge
    const marked = JSON.parse(snapshot).tasks.find(task => task.id === start.id).group
    assert.equal(marked.keeping, chosen.id, 'the chosen attempt is written down before the merge')
    board.stop()
    writeFileSync(file, snapshot)
    board2 = new Board(new Crew({ stateDir: dir })); board2.start()
    const again = board2.get(start.id)
    assert.equal(board2.groupState(again), 'ended', 'the interrupted keep left the comparison still open')
    assert.equal(again.group.closed, undefined); assert.equal(again.group.keeping, undefined)
    assert.equal(board2.get(chosen.id).status, 'in_review', 'the chosen attempt was not marked kept')
    assert.equal(existsSync(join(repo, `${chosen.assignee}.txt`)), false, 'nothing was put into the project')
    assert.ok(again.thread.some(entry => /before its work went into the project/.test(entry.text)), 'the owner is told plainly what happened')
    board2.keepAttempt(start.id, chosen.id)
    assert.equal(board2.groupState(again), 'kept')
    assert.equal(readFileSync(join(repo, `${chosen.assignee}.txt`), 'utf8'), `by ${chosen.assignee}\n`, 'the keep can be done again')
  } finally { board2?.stop(); await made.done() }
})

await regression('F19: a stopped or never-started attempt cannot be accepted as done either', async () => {
  const made = treeSetup(), { crew, board, project, slow } = made
  try {
    slow('W1', 20)
    const stoppedGroup = board.create({ title: 'a stopped attempt cannot be accepted', project: project.id, attempts: ['W1', 'W2'], by: 'you' })
    const [stopped] = board.attemptsOf(stoppedGroup)
    await until(() => board.attemptState(stopped) === 'working' && board.attemptsOf(stoppedGroup)[1].status === 'in_review', 'one attempt to run while the other finishes')
    board.stopAttempts(stoppedGroup.id)
    await quiet(crew)
    assert.equal(board.attemptState(stopped), 'stopped')
    assert.throws(() => board.update(stopped.id, { by: 'you', status: 'done' }), /Compare attempts/)
    crew.member('W2').paused = true
    const neverGroup = board.create({ title: 'a never-started attempt cannot be accepted', project: project.id, attempts: ['W3', 'W2'], by: 'you' })
    const never = board.attemptsOf(neverGroup).find(task => task.assignee === 'W2')
    await until(() => board.attemptState(never) === 'not_started' && board.groupState(neverGroup) !== 'running', 'the attempt that cannot start to settle')
    assert.equal(board.attemptState(never), 'not_started')
    assert.throws(() => board.update(never.id, { by: 'you', status: 'done' }), /Compare attempts/)
  } finally { await made.done() }
})

// ---- T-70: finding 6 finished on the board. A settled attempt, and every part under one, is unchangeable by anyone.
await regression('T-70 F6: nobody edits or comments on a settled attempt or a part under one, and the owner\'s quiet notes still work', async () => {
  const made = treeSetup(), { crew, board, project } = made
  try {
    const goal = board.saveGoal({ title: 'another goal' })
    const other = board.saveProject({ name: 'other place', cwd: made.dir })
    const start = board.create({ title: 'settled for good', project: project.id, attempts: ['W1', 'W2'], by: 'you' })
    const [unkept, kept] = board.attemptsOf(start)
    const part = board.create({ title: 'a part under an attempt', assignee: 'X1', parent: unkept.id, by: 'W1' })
    await until(() => board.groupState(start) === 'ended' && part.status === 'in_review', 'the group and its part to end'); await quiet(crew)
    board.keepAttempt(start.id, kept.id)
    await quiet(crew)
    for (const task of [kept, unkept, part]) {
      for (const by of ['you', task.assignee, 'W3']) {
        const edits = [{ title: 'renamed' }, { description: 'new details' }, { goal: goal.id }, { project: other.id }, { project: '' }, { assignee: 'W3' }, { assignee: '' }]
        for (const edit of edits) {
          const before = JSON.stringify({ ...task, updatedAt: undefined }), status = task.status, said = task.thread.length, runs = task.runs.length
          let words
          assert.throws(() => board.update(task.id, { by, ...edit }), error => { words = error.message; return /already kept one or dropped them all/.test(words) }, `${by} ${JSON.stringify(edit)} on ${task.id}`)
          assert.doesNotMatch(words, GITTY)
          assert.equal(task.status, status); assert.equal(task.thread.length, said); assert.equal(task.runs.length, runs)
          assert.equal(JSON.stringify({ ...task, updatedAt: undefined }), before, `${by} ${JSON.stringify(edit)} left ${task.id} as it was`)
        }
        const status = task.status, said = task.thread.length, runs = task.runs.length
        assert.throws(() => board.comment(task.id, { by, text: 'one more thing' }), /already kept one or dropped them all/, `${by} comment on ${task.id}`)
        assert.throws(() => board.update(task.id, { by, note: 'one more thing' }), /already kept one or dropped them all/, `${by} note without a status on ${task.id}`)
        assert.equal(task.status, status); assert.equal(task.thread.length, said); assert.equal(task.runs.length, runs)
      }
      await pause(100)
      assert.equal(working(crew, task), false, `${task.id} was not started`)
      // what still works: the owner's quiet note, and a quiet note left with the status a closed task already has
      const status = task.status, said = task.thread.length, runs = task.runs.length
      board.comment(task.id, { by: 'you', text: 'kept for the record', quiet: true })
      board.update(task.id, { by: 'you', status: task.status, note: 'noted on a closed task' })
      assert.equal(task.thread.length, said + 2); assert.equal(task.status, status); assert.equal(task.runs.length, runs)
    }
    assert.equal(kept.status, 'done'); assert.equal(unkept.status, 'cancelled'); assert.equal(part.status, 'cancelled')
    assert.equal(start.status, 'done', 'the internal keep still set every status')
  } finally { await made.done() }
})

// ---- T-82: the last finding 6 gap. A quiet note on settled work is the owner's alone: no agent adds one, by any way in.
await regression('T-82 F6: no agent adds a quiet note to a settled attempt or a part under one, by status note or quiet comment', async () => {
  const made = treeSetup(), { crew, board, project } = made
  try {
    const start = board.create({ title: 'settled, owner notes only', project: project.id, attempts: ['W1', 'W2'], by: 'you' })
    const [unkept, kept] = board.attemptsOf(start)
    const part = board.create({ title: 'a part under an attempt', assignee: 'X1', parent: unkept.id, by: 'W1' })
    await until(() => board.groupState(start) === 'ended' && part.status === 'in_review', 'the group and its part to end'); await quiet(crew)
    board.keepAttempt(start.id, kept.id)
    await quiet(crew)
    for (const task of [kept, unkept, part]) {
      const words = board.settledAttemptWords(task, start)
      for (const by of [task.assignee, 'W3']) {
        const tries = { 'status note': () => board.update(task.id, { by, status: task.status, note: 'agent note' }), 'quiet comment': () => board.comment(task.id, { by, text: 'agent note', quiet: true }) }
        for (const [way, attempt] of Object.entries(tries)) {
          const status = task.status, said = task.thread.length, runs = task.runs.length
          assert.throws(attempt, error => error.message === words, `${by} ${way} on ${task.id} is refused with the settled words`)
          assert.equal(task.status, status); assert.equal(task.thread.length, said, `${by} ${way} on ${task.id} added nothing`); assert.equal(task.runs.length, runs)
        }
      }
      await pause(100)
      assert.equal(working(crew, task), false, `${task.id} was not started`)
    }
  } finally { await made.done() }
})

// ---- T-83: finding 6, closed to closed. Settled work takes no status change at all, from anyone, not even done ↔ cancelled.
await regression('T-83 F6: no status change on a settled attempt or a part under one, closed to closed included, by anyone', async () => {
  const made = treeSetup(), { crew, board, project } = made
  try {
    const start = board.create({ title: 'settled, no status changes', project: project.id, attempts: ['W1', 'W2'], by: 'you' })
    const [unkept, kept] = board.attemptsOf(start)
    const part = board.create({ title: 'a part under the unkept attempt', assignee: 'X1', parent: unkept.id, by: 'W1' })
    const keptPart = board.create({ title: 'a part under the kept attempt', assignee: 'X1', parent: kept.id, by: 'you' })
    await until(() => board.groupState(start) === 'ended' && part.status === 'in_review' && keptPart.status === 'in_review', 'the group and its parts to end'); await quiet(crew)
    board.merge(keptPart.id, 'you'); board.update(keptPart.id, { by: 'you', status: 'done' }); await quiet(crew) // T-94 R2: a kept attempt's parts are brought in first
    await until(() => board.groupState(start) === 'ended', 'the group to end again'); await quiet(crew)
    board.keepAttempt(start.id, kept.id)
    await quiet(crew)
    assert.equal(kept.status, 'done'); assert.equal(unkept.status, 'cancelled'); assert.equal(part.status, 'cancelled')
    for (const task of [part, unkept, kept, keptPart]) {
      const words = board.settledAttemptWords(task, start)
      const targets = task.status === 'done' ? ['cancelled'] : task.status === 'cancelled' ? ['done'] : ['done', 'cancelled']
      for (const by of ['you', task.assignee, 'W3']) {
        for (const status of targets) {
          const was = task.status, said = task.thread.length, runs = task.runs.length
          assert.throws(() => board.update(task.id, { by, status }), error => error.message === words, `${by} ${was} → ${status} on ${task.id} is refused with the settled words`)
          assert.equal(task.status, was); assert.equal(task.thread.length, said, `${by} ${was} → ${status} on ${task.id} added nothing`); assert.equal(task.runs.length, runs)
        }
      }
    }
    // the owner's quiet note with the current status still works
    const said = part.thread.length
    board.update(part.id, { by: 'you', status: part.status, note: 'noted on settled work' })
    assert.equal(part.thread.length, said + 1); assert.equal(part.status, 'cancelled')
  } finally { await made.done() }
})

// ---- T-85: finding 9 finished. A Keep or Drop cut off after it was recorded, before the statuses and copies were done.
/** Watch the board's immediate saves and keep the first file on disk that shows this group settled as `closed`. */
const firstSettledSave = (board, file, startId, closed) => {
  const seen = {}, realSave = board.saveNow.bind(board), realStrict = board.saveNowStrict.bind(board)
  const look = () => {
    if (seen.snapshot) return
    const text = readFileSync(file, 'utf8')
    if (JSON.parse(text).tasks.find(task => task.id === startId)?.group?.closed === closed) seen.snapshot = text
  }
  board.saveNow = () => { realSave(); look() }
  board.saveNowStrict = () => { realStrict(); look() } // the choice itself is written by the strict save
  seen.restore = () => { board.saveNow = realSave; board.saveNowStrict = realStrict }
  return seen
}
const threadSizes = (board) => Object.fromEntries(board.list().map(task => [task.id, task.thread.length]))

await regression('T-85 F9: a Keep cut off after it was recorded is finished at the next start', async () => {
  const made = treeSetup(), { crew, board, project, dir, git, repo } = made
  let board2, board3
  try {
    const file = join(dir, 'board.json')
    const start = board.create({ title: 'keep cut off after it was recorded', project: project.id, attempts: ['W1', 'W2'], by: 'you' })
    const [kept, unkept] = board.attemptsOf(start)
    const part = board.create({ title: 'a part under the unkept attempt', assignee: 'X1', parent: unkept.id, by: 'you' })
    await until(() => board.groupState(start) === 'ended' && part.status === 'in_review', 'the group and its part to end'); await quiet(crew)
    board.saveNow()
    const watch = firstSettledSave(board, file, start.id, 'kept')
    board.keepAttempt(start.id, kept.id)
    watch.restore()
    await quiet(crew)
    const head = git('rev-parse', 'HEAD')
    assert.ok(watch.snapshot, 'a save recorded the keep')
    const cut = Object.fromEntries(JSON.parse(watch.snapshot).tasks.map(task => [task.id, task]))
    assert.notEqual(cut[start.id].status, 'done', 'the snapshot is from before the statuses were finished')
    board.stop()
    writeFileSync(file, watch.snapshot) // DSH stopped right after the keep was recorded
    board2 = new Board(new Crew({ stateDir: dir })); board2.start()
    const again = board2.get(start.id)
    assert.equal(board2.groupState(again), 'kept'); assert.equal(again.group.kept, kept.id)
    assert.equal(board2.get(kept.id).status, 'done', 'the chosen attempt is done')
    assert.equal(board2.get(unkept.id).status, 'cancelled', 'the other attempt is cancelled')
    assert.equal(board2.get(part.id).status, 'cancelled', 'the part under the other attempt is cancelled')
    assert.equal(again.status, 'done', 'the starting task is done')
    assert.equal(readFileSync(join(repo, `${kept.assignee}.txt`), 'utf8'), `by ${kept.assignee}\n`, 'the kept work is still in the project')
    assert.equal(git('rev-parse', 'HEAD'), head, 'the recovery did not change the project')
    for (const task of [board2.get(unkept.id), board2.get(part.id)]) assert.ok(!existsSync(task.copy.dir) || task.copyLeft, `${task.id}'s copy is removed or said to be left`)
    assert.match(board2.attemptsView(start.id).words, /You kept/)
    assert.ok(again.thread.some(entry => entry.text === `DSH stopped while you were keeping ${kept.id}, after its work went into the project. The Collective has finished keeping that attempt.`), 'the owner is told plainly')
    // safe to run twice: a group already finished is left exactly as it is
    board2.saveNow(); const sizes = threadSizes(board2); board2.stop()
    board3 = new Board(new Crew({ stateDir: dir })); board3.start()
    assert.deepEqual(threadSizes(board3), sizes, 'nothing is added at the next start')
    assert.equal(board3.get(start.id).status, 'done'); assert.equal(git('rev-parse', 'HEAD'), head)
  } finally { board2?.stop(); board3?.stop(); await made.done() }
})

await regression('T-85 F9: a Drop cut off after it was recorded is finished at the next start', async () => {
  const made = treeSetup(), { crew, board, project, dir, git } = made
  let board2, board3
  try {
    const file = join(dir, 'board.json')
    const head = git('rev-parse', 'HEAD')
    const start = board.create({ title: 'drop cut off after it was recorded', project: project.id, attempts: ['W1', 'W2'], by: 'you' })
    await until(() => board.groupState(start) === 'ended', 'the group to end'); await quiet(crew)
    board.saveNow()
    const watch = firstSettledSave(board, file, start.id, 'dropped')
    board.dropAttempts(start.id)
    watch.restore()
    await quiet(crew)
    assert.ok(watch.snapshot, 'a save recorded the drop')
    const cut = Object.fromEntries(JSON.parse(watch.snapshot).tasks.map(task => [task.id, task]))
    assert.ok(start.group.attempts.some(id => cut[id].status !== 'cancelled'), 'the snapshot is from before the attempts were cancelled')
    board.stop()
    writeFileSync(file, watch.snapshot) // DSH stopped right after the drop was recorded
    board2 = new Board(new Crew({ stateDir: dir })); board2.start()
    const again = board2.get(start.id)
    assert.equal(board2.groupState(again), 'dropped')
    assert.equal(again.status, 'cancelled', 'the starting task is cancelled')
    for (const task of board2.attemptsOf(again)) assert.equal(task.status, 'cancelled', `${task.id} is cancelled`)
    assert.equal(git('rev-parse', 'HEAD'), head, 'the project was not changed')
    assert.ok(again.thread.some(entry => entry.text === 'DSH stopped while you were dropping all attempts. The Collective has finished dropping them. Nothing was put into the project.'), 'the owner is told plainly')
    board2.saveNow(); const sizes = threadSizes(board2); board2.stop()
    board3 = new Board(new Crew({ stateDir: dir })); board3.start()
    assert.deepEqual(threadSizes(board3), sizes, 'nothing is added at the next start')
  } finally { board2?.stop(); board3?.stop(); await made.done() }
})

await regression('T-85 F6: no new part is made under a settled attempt or a part under one, by anyone', async () => {
  const made = treeSetup(), { crew, board, project } = made
  try {
    const start = board.create({ title: 'settled, no new parts', project: project.id, attempts: ['W1', 'W2'], by: 'you' })
    const [unkept, kept] = board.attemptsOf(start)
    const part = board.create({ title: 'a part under an attempt', assignee: 'X1', parent: unkept.id, by: 'W1' })
    await until(() => board.groupState(start) === 'ended' && part.status === 'in_review', 'the group and its part to end'); await quiet(crew)
    board.keepAttempt(start.id, kept.id)
    await quiet(crew)
    for (const parent of [kept, unkept, part]) {
      for (const [by, assignee] of [['you', 'X1'], [parent.assignee, 'X1'], ['Boss', 'W3']]) {
        const count = board.list().length, said = parent.thread.length
        assert.throws(() => board.create({ title: 'more work', assignee, parent: parent.id, by }), error => error.message === board.settledAttemptWords(parent, start), `${by} making a part under ${parent.id} is refused with the settled words`)
        assert.equal(board.list().length, count, 'no task was made'); assert.equal(parent.thread.length, said)
      }
    }
  } finally { await made.done() }
})

await regression('Plain words: the stop-everything replies and the copies still being removed, word for word', async () => {
  // the real methods, on small stand-ins, so each reply can be checked exactly
  const stopWith = (running, waiting) => {
    const tasks = Array.from({ length: waiting }, (_, i) => ({ id: `T-${i + 1}`, status: 'todo', queued: true }))
    const fake = { list: () => tasks, groupState: () => 'idle', holdForOwner: () => true, runningNow: () => false, saveNow() {},
      crew: { running: () => Array.from({ length: running }), stopAll() {}, log() {} } }
    return Board.prototype.stopEverything.call(fake, 'you').words
  }
  const tail = 'Nothing was added to your project or removed. Comment on a task to let it carry on.'
  assert.equal(stopWith(1, 1), `Stopped 1 run and kept 1 task from starting. ${tail}`)
  assert.equal(stopWith(2, 3), `Stopped 2 runs and kept 3 tasks from starting. ${tail}`)
  assert.equal(stopWith(1, 0), `Stopped 1 run. ${tail}`)
  assert.equal(stopWith(2, 0), `Stopped 2 runs. ${tail}`)
  assert.equal(stopWith(0, 1), `Kept 1 task from starting. ${tail}`)
  assert.equal(stopWith(0, 2), `Kept 2 tasks from starting. ${tail}`)
  assert.equal(stopWith(0, 0), 'Nothing was running or waiting to start.')
  const dir = mkdtempSync(join(tmpdir(), 'board-copies-'))
  const copiesFor = (...ids) => {
    const attempts = [{ id: 'T-1', assignee: 'Boss', copy: { dir } }, ...ids.map(([id, assignee]) => ({ id, assignee, copy: { dir } }))]
    return Board.prototype.copiesWords.call({ attemptsOf: () => attempts }, { group: { kept: 'T-1' } })
  }
  assert.equal(copiesFor(['T-2', 'W1']), ' The copy of T-2 (W1) will be removed when its run has stopped. No work is lost.')
  assert.equal(copiesFor(['T-2', 'W1'], ['T-3', 'W2']), ' The copies of T-2 (W1) and T-3 (W2) will be removed when their runs have stopped. No work is lost.')
})

{ // ---- agents are told to run many separate checks side by side, by this computer's own size
  const { sideBySide } = await import('../lib/board.js')
  assert.deepEqual(sideBySide(0, 2), [], 'a small computer gets no such advice')
  assert.match(sideBySide(0, 4)[0], /about 2 at a time/)
  assert.match(sideBySide(0, 8)[0], /has 8 processor threads.*about 4 at a time/)
  assert.match(sideBySide(0, 64)[0], /has 64 processor threads.*about 32 at a time/)
  assert.match(sideBySide(0, 256)[0], /about 128 at a time/, 'a bigger computer is used more, with no upper limit')
  assert.equal(sideBySide(0, 8).length, 1); assert.equal(sideBySide(3, 8).length, 2)
  ok('agents are told to run separate checks side by side, sized to this computer')
  const { CLEAN_UP } = await import('../lib/board.js')
  const made = make(); made.crew.addRunner({ id: 'fake', bin: 'sh', argv: ['-c', 'echo report', '{prompt}'] }); made.crew.setTeam([{ name: 'Solo', cli: 'fake' }])
  const words = made.board.brief(made.board.create({ title: 'tidy', assignee: undefined }), made.crew.team.find(member => member.name === 'Solo'))
  assert.ok(words.includes(CLEAN_UP) && /only after yourself/.test(CLEAN_UP) && /delete that folder and nothing else/.test(CLEAN_UP) && /never stop programs by name/.test(CLEAN_UP) && !/wherever/.test(CLEAN_UP))
  const { scratchWords } = await import('../lib/board.js')
  assert.match(scratchWords(true), /\$CREW_SCRATCH/); assert.match(scratchWords(false), /mktemp -d/); assert.ok(words.includes(scratchWords(false)))
  assert.ok([scratchWords(true), scratchWords(false)].every(line => /Do not put scratch files in the project folder/.test(line)))
  made.crew.stopAll(); made.board.stop()
  ok('every agent is told to clean up after itself and to delete only what it made')
  const { lowDiskWords } = await import('../lib/board.js')
  const full = () => [{ what: 'the temporary folder', dir: '/tmp', low: true, tell: '- Warning: the temporary folder (/tmp) is nearly full. Do not write there.' }, { what: 'the disk the collective keeps its work on', dir: '/state', low: false, tell: '' }]
  assert.deepEqual(lowDiskWords('/state', () => [{ what: 'x', dir: '/x', low: false }]), [])
  assert.deepEqual(lowDiskWords('/state', () => { throw new Error('no') }), [], 'a disk that cannot be measured says nothing')
  const told = lowDiskWords('/state', full)
  assert.equal(told.length, 1); assert.match(told[0], /^- Warning: the temporary folder \(\/tmp\) is nearly full\. Do not write there\./)
  ok('an agent is warned when a disk is nearly full, and only then')
}
// ---- second repair round (T-94). Each agent adds its tests directly under its own line below and nowhere else.
// T-94 SECTION A (Feature-Scout: R1, R2, S1, keepable, Keep/Drop steps before restart)
await regression('T-94 R1: an owner cannot move a failed attempt to in review (or any status but cancelled), and its failure stays on record', async () => {
  const { crew, board, project } = attemptSetup({ argv: ['-c', 'if [ "$CREW_AGENT" = W1 ]; then echo "boom" >&2; exit 1; else echo "by $CREW_AGENT" > "$CREW_AGENT.txt"; echo report; fi', '{prompt}'] })
  try {
    const start = board.create({ title: 'in review refused', project: project.id, attempts: ['W1', 'W2'], by: 'you' })
    const [failed, fine] = board.attemptsOf(start)
    await until(() => board.groupState(start) === 'ended', 'the group to end'); await quiet(crew)
    const evidence = failed.failed
    assert.ok(evidence, 'the failure is on record')
    for (const status of ['in_review', 'todo', 'in_progress', 'done']) {
      assert.throws(() => board.update(failed.id, { by: 'you', status }), /Compare attempts/, `owner ${status} is refused`)
      assert.equal(failed.status, 'blocked'); assert.equal(failed.failed, evidence, `the failure stays after a refused ${status}`)
    }
    assert.equal(board.attemptState(failed), 'failed'); assert.equal(board.keepable(failed), false)
    assert.throws(() => board.keepAttempt(start.id, failed.id), /did not finish its work \(it failed\)/)
    assert.equal(start.group.closed, undefined)
    board.update(failed.id, { by: 'you', status: 'cancelled' })
    assert.equal(failed.status, 'cancelled', 'cancelling stays possible')
    board.keepAttempt(start.id, fine.id)
    assert.equal(start.group.kept, fine.id)
  } finally { board.stop(); crew.stopAll(); await quiet(crew) }
})

await regression('T-94 R1: after Stop all, an owner cannot move a stopped attempt to in review and keep it', async () => {
  const { crew, board, project } = attemptSetup({ argv: ['-c', 'if [ "$CREW_AGENT" = W1 ]; then echo "by $CREW_AGENT" > "$CREW_AGENT.txt"; echo report; else sleep 30; echo late; fi', '{prompt}'] })
  try {
    const start = board.create({ title: 'stopped then in review', project: project.id, attempts: ['W1', 'W2'], by: 'you' })
    const [done, slow] = board.attemptsOf(start)
    await until(() => done.status === 'in_review' && board.runningNow(slow), 'the first to finish while the second runs')
    board.stopAttempts(start.id); await quiet(crew)
    await until(() => board.attemptState(slow) === 'stopped', 'the second to be stopped')
    assert.throws(() => board.update(slow.id, { by: 'you', status: 'in_review' }), /Compare attempts/)
    assert.equal(slow.status, 'blocked'); assert.equal(board.attemptState(slow), 'stopped')
    assert.throws(() => board.keepAttempt(start.id, slow.id), /did not finish its work \(it was stopped\)/)
    assert.equal(start.group.closed, undefined)
  } finally { board.stop(); crew.stopAll(); await quiet(crew) }
})

await regression('T-94 R2: Keep is refused while a part under the chosen attempt is open and unmerged, and names it; once merged and accepted, Keep brings it in', async () => {
  const made = treeSetup(), { crew, board, project, repo, git } = made
  try {
    const start = board.create({ title: 'kept side part', project: project.id, attempts: ['Boss', 'W2'], by: 'you' })
    const [boss] = board.attemptsOf(start)
    const part = board.create({ title: 'part', assignee: 'W1', parent: boss.id, by: 'Boss' })
    await until(() => part.status === 'in_review' && board.groupState(start) === 'ended', 'the tree to hand in'); await quiet(crew)
    const head = git('rev-parse', 'HEAD')
    let words = ''
    assert.throws(() => board.keepAttempt(start.id, boss.id), error => { words = error.message; return true })
    assert.match(words, new RegExp(`${part.id} \\(W1, in review\\)`), `the refusal names the part: ${words}`)
    assert.doesNotMatch(words, GITTY, `plain words: ${words}`)
    assert.equal(start.group.closed, undefined); assert.equal(start.group.keeping, undefined)
    assert.equal(git('rev-parse', 'HEAD'), head, 'nothing went into the project')
    assert.equal(part.status, 'in_review'); assert.equal(boss.status, 'in_review')
    board.merge(part.id, 'you'); board.update(part.id, { by: 'you', status: 'done' }); await quiet(crew)
    await until(() => board.groupState(start) === 'ended', 'the group to end again'); await quiet(crew)
    board.keepAttempt(start.id, boss.id)
    assert.equal(start.group.kept, boss.id)
    assert.equal(readFileSync(join(repo, 'W1.txt'), 'utf8'), 'by W1\n', 'the part\'s work is in the project')
    assert.equal(board.needsCount(), 0)
  } finally { await made.done() }
})

await regression('T-94 R2: Keep closes every open task under an unkept attempt, even under a done one, and nothing under a settled group is merged', async () => {
  const made = treeSetup(), { crew, board, project } = made
  try {
    const start = board.create({ title: 'unkept side part', project: project.id, attempts: ['Boss', 'W2'], by: 'you' })
    const [boss, other] = board.attemptsOf(start)
    const part = board.create({ title: 'part', assignee: 'W1', parent: boss.id, by: 'Boss' })
    const deep = board.create({ title: 'deep part', assignee: 'X1', parent: part.id, by: 'W1' })
    await until(() => part.status === 'in_review' && deep.status === 'in_review' && board.groupState(start) === 'ended', 'the tree to hand in'); await quiet(crew)
    board.update(part.id, { by: 'W1', status: 'done' }); board.update(boss.id, { by: 'Boss', status: 'done' }); await quiet(crew)
    await until(() => board.groupState(start) === 'ended', 'the group to end'); await quiet(crew)
    board.keepAttempt(start.id, other.id)
    assert.equal(boss.status, 'cancelled', 'the unkept attempt is cancelled though its agent closed it')
    assert.equal(deep.status, 'cancelled', 'the open part two levels down is closed')
    assert.equal(part.status, 'done')
    assert.equal(board.needsCount(), 0, 'nothing is left in Needs you')
    for (const task of [boss, part, deep, other]) assert.throws(() => board.merge(task.id, 'you'), /already kept one or dropped them all|one of several attempts/)
    assert.throws(() => board.merge(deep.id, 'you'), /already kept one or dropped them all/)
  } finally { await made.done() }
})

await regression('T-94 S1: nothing under a settled group is woken: a paused part resumed, the waiting-task wake, or an answered question', async () => {
  const made = treeSetup(), { crew, board, project } = made
  try {
    const start = board.create({ title: 'woken after settling', project: project.id, attempts: ['Boss', 'W2'], by: 'you' })
    const [boss] = board.attemptsOf(start)
    const part = board.create({ title: 'part', assignee: 'W1', parent: boss.id, by: 'Boss' })
    await until(() => part.status === 'in_review' && board.groupState(start) === 'ended', 'the tree to hand in'); await quiet(crew)
    board.update(part.id, { by: 'you', status: 'cancelled' }); await quiet(crew)
    await until(() => board.groupState(start) === 'ended', 'the group to end'); await quiet(crew)
    board.keepAttempt(start.id, boss.id)
    assert.ok(existsSync(part.copy.dir), 'the part still has its copy, so a wake could really start it')
    // an open part left under a settled group (as an older version could leave it), with no hold on it, its agent paused
    crew.member('W1').paused = true
    part.status = 'todo'; delete part.stoppedByOwner
    part.waiting = 'W1 is paused'
    const runs = part.runs.length
    delete crew.member('W1').paused
    for (const task of board.list()) if (task.assignee === 'W1' && task.waiting) board.wake(task) // what resuming an agent does
    board.wakeOne(part)
    const approval = board.ask({ by: 'W1', taskId: part.id, text: 'may I?' })
    board.decide(approval.id, { approved: true })
    await pause(300)
    assert.equal(part.runs.length, runs, 'the part was never started again')
    assert.equal(crew.running().length, 0)
  } finally { await made.done() }
})

await regression('T-94: keepable() refuses an attempt whose copy is already merged, though the copy is still there', async () => {
  const { crew, board, project } = attemptSetup()
  try {
    const start = board.create({ title: 'merged copy', project: project.id, attempts: ['W1', 'W2'], by: 'you' })
    await until(() => board.groupState(start) === 'ended', 'the group to end'); await quiet(crew)
    const [first] = board.attemptsOf(start)
    assert.equal(board.keepable(first), true)
    first.copy.merged = first.copy.into
    assert.ok(existsSync(first.copy.dir))
    assert.equal(board.attemptState(first), 'finished')
    assert.equal(board.keepable(first), false)
    assert.equal(card(board, start, first).canKeep, false)
  } finally { board.stop(); crew.stopAll(); await quiet(crew) }
})

await regression('T-94: the primary Keep and Drop leave the full settled state at once, with no restart', async () => {
  const made = treeSetup(), { crew, board, project, repo, git } = made
  const onMain = branch => { try { git('merge-base', '--is-ancestor', branch, 'main'); return true } catch { return false } }
  try {
    for (const settle of ['keep', 'drop']) {
      const start = board.create({ title: `primary ${settle}`, project: project.id, attempts: ['W1', 'W2', 'W3'], by: 'you' })
      const [withPart, chosen, third] = board.attemptsOf(start)
      const part = board.create({ title: 'part', assignee: 'X1', parent: withPart.id, by: 'W1' })
      await until(() => part.status === 'in_review' && board.groupState(start) === 'ended', 'the tree to hand in'); await quiet(crew)
      const copies = [withPart, chosen, third, part].map(task => task.copy.dir), head = git('rev-parse', 'HEAD')
      if (settle === 'keep') board.keepAttempt(start.id, chosen.id); else board.dropAttempts(start.id)
      // straight after the call, on this same board: no second board loaded, no recovery run
      const kept = settle === 'keep'
      assert.equal(start.status, kept ? 'done' : 'cancelled')
      assert.equal(chosen.status, kept ? 'done' : 'cancelled')
      assert.equal(withPart.status, 'cancelled'); assert.equal(third.status, 'cancelled'); assert.equal(part.status, 'cancelled')
      assert.equal(start.group.closed, kept ? 'kept' : 'dropped')
      assert.equal(start.group.kept, kept ? chosen.id : undefined)
      assert.equal(start.group.keeping, undefined); assert.ok(start.group.closedAt)
      assert.equal(board.settledUnfinished(start), false)
      assert.equal(copies.every(dir => !existsSync(dir)), true, 'every copy is gone')
      if (kept) assert.equal(onMain(chosen.copy.branch), true); assert.equal(onMain(withPart.copy.branch), false); assert.equal(onMain(part.copy.branch), false)
      if (kept) { assert.ok(chosen.copy.merged); assert.equal(readFileSync(join(repo, 'W2.txt'), 'utf8'), 'by W2\n') } else assert.equal(git('rev-parse', 'HEAD'), head)
      assert.equal(git('show', `${part.copy.branch}:X1.txt`), 'by X1', 'the part\'s work is kept on its branch')
      assert.equal(board.needsCount(), 0)
    }
  } finally { await made.done() }
})

// T-94 SECTION B (First-Timer: S3, S4, hand-written damaged and old records)
const handWrittenGroup = async (change, { ordinary = false } = {}) => {
  const made = treeSetup(), { board, crew, project, dir } = made
  let board2, crew2
  try {
    let plain
    if (ordinary) {
      plain = board.create({ title: 'ordinary work', assignee: 'Boss', by: 'you', project: project.id })
      await until(() => plain.status === 'in_review', 'the ordinary task to hand in'); await quiet(crew)
      board.merge(plain.id, 'you'); board.update(plain.id, { by: 'you', status: 'done' })
    }
    const start = board.create({ title: 'hand-written group record', project: project.id, attempts: ['W1', 'W2'], by: 'you' })
    await until(() => board.groupState(start) === 'ended', 'the group to end'); await quiet(crew)
    const attemptIds = [...start.group.attempts]
    board.saveNow(); board.stop()
    const file = join(dir, 'board.json'), saved = JSON.parse(readFileSync(file, 'utf8'))
    change(saved, start.id, plain?.id)
    writeFileSync(file, JSON.stringify(saved, null, 2))
    crew2 = new Crew({ stateDir: dir }); board2 = new Board(crew2)
    const notices = []
    board2.needsOwner = (kind, text, taskId) => notices.push({ kind, text, taskId })
    board2.start()
    return { ...made, board: board2, crew: crew2, start: board2.get(start.id), attemptIds, plain, notices,
      done: async () => { board2.stop(); crew2.stopAll(); await made.done() } }
  } catch (error) { board2?.stop(); crew2?.stopAll(); await made.done(); throw error }
}

await regression('S3: startup never follows a keeping or kept pointer outside the group', async () => {
  for (const field of ['keeping', 'kept']) for (const outside of ['ordinary', 'unknown']) {
    const made = await handWrittenGroup((saved, startId, ordinaryId) => {
      const group = saved.tasks.find(task => task.id === startId).group
      group[field] = outside === 'ordinary' ? ordinaryId : 'T-999'
      if (field === 'kept') group.closed = 'kept'
    }, { ordinary: true })
    const { board, start, attemptIds, plain, notices } = made
    try {
      assert.equal(start.group.closed, undefined, `${field} ${outside}: no choice was kept`)
      assert.equal(start.group.keeping, undefined); assert.equal(start.group.kept, undefined)
      assert.deepEqual(attemptIds.map(id => board.get(id).status), ['in_review', 'in_review'], 'the real attempts were not cancelled')
      assert.equal(board.get(plain.id).status, 'done', 'the ordinary task was not changed')
      assert.equal(start.status, 'in_review')
      assert.ok(start.thread.some(entry => /damaged or too old/.test(entry.text)), 'the damage is explained plainly')
      assert.ok(notices.some(entry => entry.taskId === start.id && /damaged or too old/.test(entry.text)), 'the owner gets an item, not only a thread note')
      assert.doesNotMatch(board.attemptsView(start.id).words, /kept undefined|DSH stopped while you were keeping/)
      assert.ok(attemptIds.every(id => existsSync(board.get(id).copy.dir)), 'neither attempt copy was removed')
    } finally { await made.done() }
  }
})

await regression('S3: an invalid closed record reopens with plain words and working actions', async () => {
  for (const closed of ['kept', 'unknown-word', true]) {
    const made = await handWrittenGroup((saved, startId) => {
      const group = saved.tasks.find(task => task.id === startId).group
      group.closed = closed; delete group.kept
    })
    const { board, start, attemptIds, notices } = made
    try {
      assert.equal(start.group.closed, undefined, `closed stayed ${String(start.group.closed)}`)
      assert.equal(start.group.kept, undefined)
      assert.equal(start.status, 'in_review')
      assert.doesNotMatch(board.attemptsView(start.id).words, /kept undefined|already dropped/)
      assert.ok(start.thread.some(entry => /damaged or too old/.test(entry.text)))
      assert.ok(notices.some(entry => entry.taskId === start.id && /damaged or too old/.test(entry.text)))
      assert.doesNotThrow(() => board.keepAttempt(start.id, attemptIds[0]), `actions work after closed=${String(closed)}`)
      assert.equal(board.groupState(start), 'kept')
    } finally { await made.done() }
  }
})

await regression('S3: non-array attempt records survive listing, comparison, Stop everything and Keep', async () => {
  for (const attempts of [undefined, null, 'T-2,T-3']) {
    const made = await handWrittenGroup((saved, startId) => {
      const group = saved.tasks.find(task => task.id === startId).group
      if (attempts === undefined) delete group.attempts; else group.attempts = attempts
    })
    const { board, start, attemptIds, notices } = made
    try {
      board.list().map(task => board.summary(task))
      board.attemptsView(start.id)
      board.stopEverything()
      assert.equal(start.group.closed, undefined)
      assert.deepEqual(start.group.attempts, attemptIds, 'the attempts are recovered from their own records')
      assert.ok(notices.some(entry => entry.taskId === start.id && /damaged or too old/.test(entry.text)))
      assert.doesNotThrow(() => board.keepAttempt(start.id, attemptIds[0]), 'Keep')
    } finally { await made.done() }
  }
})

await regression('S4: an old settled group with later handed-in work is reopened and preserved', async () => {
  const made = treeSetup(), { crew, board, project, dir, git, repo } = made
  let board2, crew2
  try {
    const start = board.create({ title: 'old settled group', project: project.id, attempts: ['W1', 'W2'], by: 'you' })
    await until(() => board.groupState(start) === 'ended', 'the group to end'); await quiet(crew)
    const [kept, unkept] = board.attemptsOf(start), branches = [kept.copy.branch, unkept.copy.branch]
    board.keepAttempt(start.id, kept.id)
    for (const task of [kept, unkept]) {
      board.copyFor(task)
      writeFileSync(join(task.copy.dir, `later-${task.assignee}.txt`), `later work by ${task.assignee}\n`)
    }
    const head = git('rev-parse', 'HEAD')
    board.saveNow(); board.stop()
    const file = join(dir, 'board.json'), saved = JSON.parse(readFileSync(file, 'utf8'))
    const oldStart = saved.tasks.find(task => task.id === start.id)
    assert.ok(oldStart.group.closedAt, 'the old writer recorded the choice time')
    delete oldStart.group.keeping // The old writer never wrote this newer in-progress Keep marker on a settled record.
    for (const id of [kept.id, unkept.id]) {
      const old = saved.tasks.find(task => task.id === id)
      old.status = 'in_review' // The old version let the owner reopen a settled attempt for more work.
      delete old.stoppedByOwner // The old writer never wrote this newer owner-stop hold.
    }
    assert.ok(saved.tasks.find(task => task.id === kept.id).copy.merged, 'the saved old record keeps the kept attempt\'s merged marker')
    writeFileSync(file, JSON.stringify(saved, null, 2))
    crew2 = new Crew({ stateDir: dir }); board2 = new Board(crew2)
    const notices = []
    board2.needsOwner = (kind, text, taskId) => notices.push({ kind, text, taskId })
    board2.start()
    const again = board2.get(start.id), later = [board2.get(kept.id), board2.get(unkept.id)]
    assert.equal(again.group.closed, undefined, `the old group stayed ${String(again.group.closed)}`)
    assert.equal(again.group.kept, undefined)
    assert.equal(again.status, 'in_review')
    assert.deepEqual(later.map(task => task.status), ['in_review', 'in_review'], 'neither reopened attempt was cancelled or closed')
    assert.equal(later.every(task => board2.summary(task).settledWhy === undefined), true, 'the later work is not frozen')
    assert.equal(git('rev-parse', 'HEAD'), head, 'the project was not changed')
    for (const [index, task] of later.entries()) {
      assert.equal(existsSync(join(task.copy.dir, `later-${task.assignee}.txt`)), true, 'the later work and copy are still there')
      assert.equal(git('show', `${branches[index]}:${task.assignee}.txt`), `by ${task.assignee}`, 'the original branch is still there')
    }
    assert.equal(existsSync(join(repo, `later-${kept.assignee}.txt`)), false, 'nothing new was merged')
    assert.ok(again.thread.some(entry => /older version/.test(entry.text) && /more work was handed in/.test(entry.text)))
    assert.equal(again.thread.some(entry => /DSH stopped while you were keeping/.test(entry.text)), false, 'not misreported as an interrupted Keep')
    assert.ok(notices.some(entry => entry.taskId === start.id && /more work was handed in/.test(entry.text)))
  } finally { board2?.stop(); crew2?.stopAll(); await made.done() }
})

// T-94 SECTION C (Daily-User: S2, M1, M4, stop then restart)
await regression('S2: a part added under an attempt while its group waits for the owner still runs and hands in, whether an agent or the owner adds it', async () => {
  const made = treeSetup(), { board, project } = made
  try {
    const start = board.create({ title: 'ended, then more parts', project: project.id, attempts: ['Boss', 'W2'], by: 'you' })
    const [boss, other] = board.attemptsOf(start)
    await until(() => board.groupState(start) === 'ended' && start.status === 'in_review', 'every attempt to end')
    assert.equal(board.waitsForOwner(boss), true)
    const byAgent = board.create({ title: 'a part from the attempt\'s agent', assignee: 'W1', parent: boss.id, by: 'Boss' })
    const byOwner = board.create({ title: 'a part from the owner', assignee: 'W1', parent: other.id, by: 'you' })
    await until(() => byAgent.status === 'in_review' && byOwner.status === 'in_review', 'both new parts to run and hand in', 4000)
    assert.equal(byAgent.runs.length, 1); assert.equal(byOwner.runs.length, 1)
    await until(() => board.groupState(start) === 'ended' && start.status === 'in_review', 'the group to end again')
  } finally { await made.done() }
})

await regression('S2: attempts cut off at a restart are not started again by an agent edit; the owner\'s own comment on one starts it', async () => {
  const made = treeSetup(), { crew, board, project, slow, dir } = made
  slow('W1', 20); slow('W2', 20)
  let board2, crew2
  try {
    const start = board.create({ title: 'cut off, then an agent edit', project: project.id, attempts: ['W1', 'W2'], by: 'you' })
    await until(() => board.attemptsOf(start).every(task => working(crew, task)), 'both to run')
    crew.saveNow(); board.saveNow(); board.stop()
    crew2 = new Crew({ stateDir: dir }); board2 = new Board(crew2); board2.start()
    const again = board2.get(start.id), attempts = board2.attemptsOf(again)
    assert.equal(board2.groupState(again), 'none_finished'); assert.equal(again.status, 'in_review')
    // what the page does after any edit of an agent (lib/index.js, the agents route)
    for (const member of crew2.team) if (!member.paused) for (const task of board2.list()) if (task.assignee === member.name && task.waiting) board2.wake(task)
    // and after the team is saved, for tasks that waited for "Runs on"; and a settings save
    for (const task of board2.list()) if (task.waiting?.includes('"Runs on"')) board2.wake(task)
    board2.setSettings({ maxRunning: 6 }); board2.drain()
    await pause(300)
    assert.deepEqual(attempts.map(task => task.runs.length), [1, 1], 'no attempt ran again')
    assert.equal(crew2.running().length, 0)
    assert.equal(board2.groupState(again), 'none_finished'); assert.equal(again.status, 'in_review'); assert.equal(board2.needsCount(), 1)
    board2.comment(attempts[0].id, { by: 'you', text: 'Please carry on.' })
    await until(() => attempts[0].runs.length === 2, 'the owner\'s comment to start the attempt again', 3000)
    assert.equal(attempts[1].runs.length, 1)
    assert.equal(board2.groupState(again), 'running'); assert.equal(again.status, 'in_progress')
    for (const member of crew2.team) if (!member.paused) for (const task of board2.list()) if (task.assignee === member.name && task.waiting) board2.wake(task)
    await pause(300)
    assert.equal(attempts[0].runs.length, 2, 'the deliberately restarted attempt still has exactly one new run')
    assert.equal(attempts[1].runs.length, 1, 'an agent edit did not start the held sibling')
  } finally { board2?.stop(); crew2?.stopAll(); if (crew2) await quiet(crew2); await made.done() }
})

await regression('S2: an attempt stopped by the collective budget is not started again when the budget is raised; the owner\'s own comment starts it', async () => {
  const made = treeSetup(), { crew, board, project, slow } = made
  slow('W1', 20)
  try {
    const start = board.create({ title: 'budget stop, then a raised cap', project: project.id, attempts: ['W1', 'W2'], by: 'you' })
    const [dear, fine] = board.attemptsOf(start)
    await until(() => fine.status === 'in_review' && working(crew, dear), 'one to finish while the other runs')
    board.setSettings({ budgetUsd: 0.01 }); crew.get(dear.activeRun).costUsd = 0.02; board.enforce()
    await until(() => !working(crew, dear), 'the over-budget run to stop', 3000)
    await until(() => board.groupState(start) !== 'running', 'the group to end', 3000)
    assert.equal(start.status, 'in_review')
    board.setSettings({ budgetUsd: 100 })
    await pause(300)
    assert.equal(dear.runs.length, 1, 'raising the cap started nothing')
    assert.equal(crew.running().length, 0)
    assert.equal(board.groupState(start), 'ended'); assert.equal(start.status, 'in_review'); assert.equal(board.needsCount(), 1)
    assert.match(card(board, start, dear).reason, /budget/)
    board.comment(dear.id, { by: 'you', text: 'The budget is raised, carry on.' })
    await until(() => dear.runs.length === 2, 'the owner\'s comment to start the attempt again', 3000)
    assert.equal(board.groupState(start), 'running'); assert.equal(start.status, 'in_progress')
  } finally { await made.done() }
})

await regression('M1: stop everything names exactly the tasks it held, queued attempts included, in plain words (one place, three attempts, one ordinary task)', async () => {
  const made = treeSetup({ maxRunning: 1 }), { crew, board, project, slow } = made
  for (const name of ['W1', 'W2', 'W3', 'Boss']) slow(name, 20)
  try {
    const start = board.create({ title: 'more than places', project: project.id, attempts: ['W1', 'W2', 'W3'], by: 'you' })
    const attempts = board.attemptsOf(start)
    const errand = board.create({ title: 'an ordinary queued task', assignee: 'Boss', by: 'you' })
    assert.equal(working(crew, attempts[0]), true); assert.equal(errand.queued, true)
    const result = board.stopEverything('you')
    assert.equal(result.stopped, 1)
    assert.deepEqual(result.held, [attempts[1].id, attempts[2].id, errand.id])
    assert.deepEqual(result.groups, [start.id])
    assert.equal(result.words, 'Stopped 1 run and kept 3 tasks from starting. Nothing was added to your project or removed. Comment on a task to let it carry on.')
    await until(() => crew.running().length === 0, 'every run to stop', 3000)
  } finally { await made.done() }
  const solo = treeSetup(), { crew: crew2, board: board2 } = solo
  solo.slow('Boss', 20)
  try {
    const busy = board2.create({ title: 'running, with a comment waiting', assignee: 'Boss', by: 'you' })
    await until(() => working(crew2, busy), 'it to run')
    board2.comment(busy.id, { by: 'you', text: 'one more thing' })
    assert.equal(busy.pendingWake, true)
    const result = board2.stopEverything('you')
    assert.equal(result.stopped, 1); assert.deepEqual(result.held, [])
    assert.equal(result.words, 'Stopped 1 run. Nothing was added to your project or removed. Comment on a task to let it carry on.')
  } finally { await solo.done() }
})

await regression('M4: a Start key belongs to what was first sent with it: the same submission gets the same group, a different one is refused and makes nothing', async () => {
  const { crew, board, project } = attemptSetup()
  try {
    const first = { title: 'only this', description: 'the details', project: project.id, attempts: ['W1', 'W2'], attemptKey: 'press-bound', by: 'you' }
    const start = board.create(first)
    const count = board.list().length
    assert.equal(board.create({ ...first }).id, start.id)
    assert.equal(board.list().length, count)
    for (const change of [{ title: 'something else' }, { attempts: ['W3', 'W4'] }, { attempts: ['W1', 'W3'] }, { description: 'other details' }, { hard: true }]) {
      assert.throws(() => board.create({ ...first, ...change }), error => /already used for "only this", with other details, so nothing new was made/.test(error.message) && !GITTY.test(error.message))
      assert.equal(board.list().length, count, `nothing made for ${JSON.stringify(change)}`)
    }
    assert.deepEqual(start.group.attempts.map(id => board.get(id).assignee), ['W1', 'W2'])
  } finally { board.stop(); await quiet(crew) }
})

await regression('stop everything, then a restart: nothing queued starts, and held and stopped tasks stay as they were', async () => {
  const made = treeSetup({ maxRunning: 1 }), { crew, board, project, slow, dir } = made
  for (const name of ['W1', 'W2', 'W3', 'Boss']) slow(name, 20)
  let board2, crew2
  try {
    const start = board.create({ title: 'stop, then restart', project: project.id, attempts: ['W1', 'W2', 'W3'], by: 'you' })
    const errand = board.create({ title: 'an ordinary queued task', assignee: 'Boss', by: 'you' })
    const ids = [...start.group.attempts, errand.id]
    board.stopEverything('you')
    await until(() => crew.running().length === 0, 'every run to stop', 3000)
    const shape = b => ids.map(id => { const task = b.get(id); return [id, task.status, task.runs.length, Boolean(task.stoppedByOwner), Boolean(task.queued)] })
    const before = shape(board)
    assert.deepEqual(before.map(row => row.slice(1)), [['blocked', 1, true, false], ['blocked', 0, true, false], ['blocked', 0, true, false], ['blocked', 0, true, false]])
    assert.notEqual(board.groupState(start), 'running'); assert.equal(start.status, 'in_review')
    crew.saveNow(); board.saveNow(); board.stop()
    crew2 = new Crew({ stateDir: dir }); board2 = new Board(crew2); board2.start()
    board2.drain(); board2.runDue(); board2.enforce()
    await pause(400)
    assert.equal(crew2.running().length, 0, 'nothing started after the restart')
    assert.deepEqual(shape(board2), before)
    const again = board2.get(start.id)
    assert.notEqual(board2.groupState(again), 'running'); assert.equal(again.status, 'in_review')
  } finally { board2?.stop(); crew2?.stopAll(); if (crew2) await quiet(crew2); await made.done() }
})

// ---- T-113: third-round board findings, reproduced on real Board and Crew objects.
for (const action of ['stopAttempts', 'stopEverything']) await regression(`T-113 blocker 4: ${action} stops active runs on closed attempts and parts without reopening them`, async () => {
  const made = treeSetup(), { crew, board, project, slow } = made
  for (const name of ['W1', 'W2', 'W3', 'X1']) slow(name, 20)
  try {
    const start = board.create({ title: `closed work with live runs: ${action}`, project: project.id, attempts: ['W1', 'W2'], by: 'you' })
    const [doneAttempt, cancelledAttempt] = board.attemptsOf(start)
    const donePart = board.create({ title: 'done part still running', assignee: 'X1', parent: doneAttempt.id, by: 'you' })
    const cancelledPart = board.create({ title: 'cancelled part still running', assignee: 'W3', parent: cancelledAttempt.id, by: 'you' })
    const tasks = [doneAttempt, donePart, cancelledAttempt, cancelledPart]
    await until(() => tasks.every(task => working(crew, task)), 'every attempt and part to be running')
    board.update(doneAttempt.id, { by: doneAttempt.assignee, status: 'done' })
    board.update(donePart.id, { by: donePart.assignee, status: 'done' })
    board.update(cancelledPart.id, { by: cancelledPart.assignee, status: 'cancelled' })
    board.update(cancelledAttempt.id, { by: cancelledAttempt.assignee, status: 'cancelled' })
    assert.deepEqual(tasks.map(task => task.status), ['done', 'done', 'cancelled', 'cancelled'])
    assert.equal(tasks.every(task => working(crew, task)), true, 'each agent closed its own task while its run was still active')
    const statuses = tasks.map(task => task.status)
    const result = action === 'stopAttempts' ? board.stopAttempts(start.id) : board.stopEverything('you')
    if (action === 'stopEverything') assert.equal(result.stopped, 4, 'all four live runs were counted')
    await until(() => tasks.every(task => !working(crew, task)), 'every closed attempt and part run to stop', 3000)
    assert.deepEqual(tasks.map(task => task.status), statuses, 'every closed status stayed exactly as it was')
  } finally { await made.done() }
})

await regression('T-113 Stop everything: work waiting only on a cap, a pause or Runs on is held and reported, and settings do not start it', async () => {
  const { crew, board } = make({ seconds: 0.05 })
  try {
    const spent = board.create({ title: 'a run with a recorded cost', assignee: 'Boss', by: 'you' })
    await quiet(crew)
    crew.get(spent.runs[0]).costUsd = 2
    board.setSettings({ budgetUsd: 1 })
    crew.setTeam(crew.team.map(member => member.name === 'W1' ? { ...member, paused: true } : member.name === 'W2' ? { ...member, cli: '' } : member))
    const paused = board.create({ title: 'waiting only on a pause', assignee: 'W1', by: 'you' })
    const noRunner = board.create({ title: 'waiting only on Runs on', assignee: 'W2', by: 'you' })
    const capped = board.create({ title: 'waiting only on the cap', assignee: 'Lone', by: 'you' })
    const tasks = [paused, noRunner, capped]
    assert.match(paused.waiting, /paused/); assert.match(noRunner.waiting, /Runs on/); assert.match(capped.waiting, /collective has spent/)
    assert.deepEqual(tasks.map(task => task.runs.length), [0, 0, 0])
    const statuses = tasks.map(task => task.status)
    const result = board.stopEverything('you')
    assert.equal(result.stopped, 0)
    assert.deepEqual(result.held, tasks.map(task => task.id), 'all three kinds of waiting work were reported as held')
    assert.equal(result.words, 'Kept 3 tasks from starting. Nothing was added to your project or removed. Comment on a task to let it carry on.')
    for (const task of tasks) assert.equal(task.stoppedByOwner, true, `${task.id} is held for the owner`)
    assert.deepEqual(tasks.map(task => task.status), statuses, 'holding waiting work did not change its status')
    crew.setTeam(crew.team.map(member => member.name === 'W1' ? { ...member, paused: false } : member.name === 'W2' ? { ...member, cli: 'fake' } : member))
    board.setSettings({ budgetUsd: 0, maxRunning: 6 })
    for (const member of crew.team) if (!member.paused) for (const task of board.list()) if (task.assignee === member.name && task.waiting) board.wake(task)
    board.drain()
    await pause(300)
    assert.deepEqual(tasks.map(task => task.runs.length), [0, 0, 0], 'the settings save and agent edits started none of the held tasks')
    assert.equal(crew.running().length, 0)
    for (const task of tasks) assert.equal(task.stoppedByOwner, true, `${task.id} is still held`)
  } finally { board.stop(); crew.stopAll(); await quiet(crew) }
})

await regression('T-113 N1: a DSH session comment on a finished attempt either starts one run or leaves it keepable', async () => {
  const made = treeSetup(), { crew, board, project } = made
  try {
    const start = board.create({ title: 'a session comments while the group waits', project: project.id, attempts: ['W1', 'W2'], by: 'you' })
    const [attempt] = board.attemptsOf(start)
    await until(() => board.groupState(start) === 'ended', 'the group to wait for the owner'); await quiet(crew)
    assert.equal(attempt.status, 'in_review'); assert.equal(board.keepable(attempt), true)
    const runs = attempt.runs.length
    board.comment(attempt.id, { by: 'session:owner-session', text: 'Please carry on with this.' })
    assert.equal(attempt.status === 'in_progress' && !working(crew, attempt) && !board.keepable(attempt), false, 'the comment did not strand the attempt in progress with no run and no Keep')
    if (attempt.status === 'in_progress') {
      assert.equal(attempt.runs.length, runs + 1, 'the session started exactly one new run')
      assert.equal(working(crew, attempt), true)
    } else {
      assert.equal(attempt.status, 'in_review', 'a held wake leaves the finished status unchanged')
      assert.equal(board.keepable(attempt), true, 'the finished attempt can still be kept')
    }
  } finally { await made.done() }
})

await regression('T-113 N3: after owner Stop, answering a question releases the hold and starts exactly one run', async () => {
  const { crew, board } = make({ seconds: 20 })
  try {
    const task = board.create({ title: 'stopped with a question open', assignee: 'W1', by: 'you' })
    await until(() => working(crew, task), 'the task to run')
    const approval = board.ask({ by: 'W1', taskId: task.id, text: 'May I carry on?' })
    board.holdForOwner(task, 'stopped by you. Comment on the task to let it carry on.')
    await until(() => !working(crew, task), 'the owner-stopped run to end', 3000)
    assert.equal(task.stoppedByOwner, true)
    const runs = task.runs.length
    board.decide(approval.id, { approved: true, note: 'Yes.' })
    assert.equal(task.runs.length, runs + 1, 'the answer started exactly one new run')
    assert.equal(task.stoppedByOwner, undefined, 'the answer released the owner Stop hold')
    assert.equal(working(crew, task), true, 'the new run is really active')
  } finally { board.stop(); crew.stopAll(); await quiet(crew) }
})

await regression('T-113 N2: after owner Stop, reassigning releases the hold and starts exactly one run', async () => {
  const { crew, board } = make({ seconds: 20 })
  try {
    const task = board.create({ title: 'stopped, then given to someone else', assignee: 'W1', by: 'you' })
    await until(() => working(crew, task), 'the task to run')
    board.holdForOwner(task, 'stopped by you. Comment on the task to let it carry on.')
    await until(() => !working(crew, task), 'the owner-stopped run to end', 3000)
    assert.equal(task.stoppedByOwner, true)
    const runs = task.runs.length
    board.update(task.id, { by: 'you', assignee: 'W2' })
    assert.equal(task.runs.length, runs + 1, 'reassigning started exactly one new run')
    assert.equal(task.stoppedByOwner, undefined, 'reassigning released the owner Stop hold')
    assert.equal(working(crew, task), true, 'the new run is really active')
    assert.equal(crew.get(task.activeRun).member, 'W2', 'the new assignee got the run')
  } finally { board.stop(); crew.stopAll(); await quiet(crew) }
})

// ---- T-144: the guards the fourth test audit found unpinned (fourth/Test-Audit.md findings 5 and 6).
// Each check pins one guard on its own: taking that one line out of lib/board.js makes the check fail.

await regression('T-144 Keep: finishKeep stops a done part still running under an unkept attempt, and its status stays done', async () => {
  const made = treeSetup(), { crew, board, project, slow } = made
  slow('X1', 20)
  try {
    const start = board.create({ title: 'keep a done part still running', project: project.id, attempts: ['W1', 'W2'], by: 'you' })
    const [unkept, chosen] = board.attemptsOf(start)
    await until(() => board.groupState(start) === 'ended', 'both attempts to finish'); await quiet(crew)
    const part = board.create({ title: 'done while still working', assignee: 'X1', parent: unkept.id, by: unkept.assignee })
    await until(() => working(crew, part), 'the part to start')
    board.update(part.id, { by: part.assignee, status: 'done' })
    assert.equal(part.status, 'done')
    assert.equal(working(crew, part), true, 'the part closed its own task while its run was still going')
    // the second half of Keep: keepAttempt calls this once its own "every attempt has ended" wait is past
    board.finishKeep(start, chosen)
    assert.equal(start.group.closed, 'kept'); assert.equal(start.status, 'done')
    assert.equal(chosen.status, 'done'); assert.equal(unkept.status, 'cancelled')
    assert.equal(part.status, 'done', 'an already closed part keeps its status through Keep')
    await until(() => !working(crew, part), 'the closed part\'s own run to be stopped', 3000)
    assert.equal(part.runs.length, 1, 'the run ended; the part was not given another')
  } finally { await made.done() }
})

await regression('T-144 Drop: finishDrop stops a cancelled part still running under an attempt, and its status stays cancelled', async () => {
  const made = treeSetup(), { crew, board, project, slow } = made
  slow('X1', 20)
  try {
    const start = board.create({ title: 'drop a cancelled part still running', project: project.id, attempts: ['W1', 'W2'], by: 'you' })
    const [unkept] = board.attemptsOf(start)
    await until(() => board.groupState(start) === 'ended', 'both attempts to finish'); await quiet(crew)
    const part = board.create({ title: 'cancelled while still working', assignee: 'X1', parent: unkept.id, by: unkept.assignee })
    await until(() => working(crew, part), 'the part to start')
    board.update(part.id, { by: part.assignee, status: 'cancelled' })
    assert.equal(part.status, 'cancelled')
    assert.equal(working(crew, part), true, 'the part closed its own task while its run was still going')
    board.dropAttempts(start.id)
    assert.equal(start.group.closed, 'dropped'); assert.equal(start.status, 'cancelled')
    assert.equal(unkept.status, 'cancelled')
    assert.equal(part.status, 'cancelled', 'an already closed part keeps its status through Drop')
    await until(() => !working(crew, part), 'the closed part\'s own run to be stopped', 3000)
    assert.equal(part.runs.length, 1, 'the run ended; the part was not given another')
  } finally { await made.done() }
})

await regression('T-144 hold on load: a cut-off attempt keeps its own hold while a queued sibling keeps the group running, so an agent edit starts nothing', async () => {
  const made = treeSetup(), { crew, board, project, slow, dir } = made
  slow('W1', 20); slow('W2', 20); slow('W3', 20)
  let board2, crew2
  try {
    board.setSettings({ maxRunning: 2 })
    const start = board.create({ title: 'cut off while the group runs', project: project.id, attempts: ['W1', 'W2', 'W3'], by: 'you' })
    const [first, second, third] = board.attemptsOf(start)
    await until(() => working(crew, first) && working(crew, second) && third.queued, 'two attempts running and one queued')
    crew.saveNow(); board.saveNow(); board.stop()
    crew2 = new Crew({ stateDir: dir }); board2 = new Board(crew2); board2.start()
    const again = board2.get(start.id), [cut] = board2.attemptsOf(again)
    assert.equal(board2.groupState(again), 'running', 'the saved queued sibling keeps the group running, so the group wide hold cannot explain this')
    assert.equal(cut.ownerHold, true, 'the cut-off attempt saved its own hold when it was loaded')
    assert.equal(cut.stoppedByOwner, undefined)
    const runs = cut.runs.length
    board2.wake(cut) // what an agent edit or a sibling moving does, with no owner word
    board2.drain()
    await pause(300)
    assert.equal(cut.runs.length, runs, 'no agent-side wake started the cut-off attempt')
  } finally { board2?.stop(); crew2?.stopAll(); if (crew2) await quiet(crew2); await made.done() }
})

await regression('T-144 hold on budget: an attempt stopped by its own budget keeps its hold after the budget is raised, so an agent edit starts nothing', async () => {
  const made = treeSetup(), { crew, board, project, slow } = made
  slow('W1', 20); slow('W2', 20); slow('W3', 20)
  try {
    crew.setTeam(crew.team.map(member => member.name === 'W2' ? { ...member, budgetUsd: 0.01 } : member))
    board.setSettings({ maxRunning: 3 })
    const start = board.create({ title: 'stopped by its budget while the group runs', project: project.id, attempts: ['W1', 'W2', 'W3'], by: 'you' })
    const [left, stopped, right] = board.attemptsOf(start)
    await until(() => [left, stopped, right].every(task => working(crew, task)), 'all three attempts to run')
    crew.get(stopped.activeRun).costUsd = 0.02
    board.enforce()
    await until(() => !working(crew, stopped), 'the over-budget run to stop', 3000)
    assert.equal(stopped.ownerHold, true, 'the budget stop saved the attempt\'s own hold')
    assert.equal(board.groupState(start), 'running', 'its working siblings keep the group running, so the group wide hold cannot explain this')
    assert.equal(working(crew, left), true); assert.equal(working(crew, right), true)
    // the pause lifts without a word from the owner once the budget is high enough, as a raised budget does
    crew.setTeam(crew.team.map(member => member.name === 'W2' ? { ...member, budgetUsd: 100 } : member))
    const runs = stopped.runs.length
    board.wake(stopped) // what an agent edit or a sibling moving does, with no owner word
    await pause(300)
    assert.equal(stopped.runs.length, runs, 'no agent-side wake started the budget-stopped attempt')
    assert.equal(working(crew, stopped), false)
  } finally { await made.done() }
})

await regression('T-144 hold on Stop: Stop all attempts and Stop everything save each attempt\'s own hold, and one restarted sibling does not free another', async () => {
  for (const action of ['stopAttempts', 'stopEverything']) {
    const made = treeSetup(), { crew, board, project, slow } = made
    slow('W1', 20); slow('W2', 20); slow('W3', 20)
    try {
      const start = board.create({ title: `stopped with ${action}`, project: project.id, attempts: ['W1', 'W2', 'W3'], by: 'you' })
      const [one, other] = board.attemptsOf(start)
      await until(() => board.attemptsOf(start).every(task => working(crew, task)), 'all three attempts to run')
      if (action === 'stopAttempts') board.stopAttempts(start.id); else board.stopEverything('you')
      await until(() => !crew.running().length, 'every run to stop', 3000)
      // the owner restarts one attempt: the group is running again, so only the saved holds keep the others stopped
      board.comment(one.id, { by: 'you', text: 'Carry on with this one.' })
      await until(() => working(crew, one), 'the restarted attempt to run', 3000)
      assert.equal(board.groupState(start), 'running')
      assert.equal(other.ownerHold, true, `${action}: the stopped sibling kept its own hold`)
      const runs = other.runs.length
      board.wake(other) // a settings save, an agent edit or a sibling moving: no owner word
      board.drain()
      await pause(300)
      assert.equal(other.runs.length, runs, `${action}: the held sibling was not started by an agent-side wake`)
      assert.equal(working(crew, other), false)
    } finally { await made.done() }
  }
})

await regression('T-144 release: an agent\'s comment leaves a held attempt\'s hold, and only a person\'s word (you or a session) lifts it', async () => {
  for (const person of ['you', 'session:owner-session']) {
    const made = treeSetup(), { crew, board, project, slow } = made
    slow('W1', 20); slow('W2', 20); slow('W3', 20)
    try {
      const start = board.create({ title: `released by ${person}`, project: project.id, attempts: ['W1', 'W2', 'W3'], by: 'you' })
      const [one, held] = board.attemptsOf(start)
      await until(() => board.attemptsOf(start).every(task => working(crew, task)), 'all three attempts to run')
      board.stopAttempts(start.id)
      await until(() => !crew.running().length, 'every run to stop', 3000)
      board.comment(one.id, { by: 'you', text: 'Carry on with this one.' })
      await until(() => working(crew, one), 'the restarted attempt to run', 3000)
      assert.equal(held.ownerHold, true)
      const runs = held.runs.length
      board.comment(held.id, { by: 'Boss', text: 'An agent looks at this one.' }) // an agent that is not its assignee
      await pause(300)
      assert.equal(held.ownerHold, true, `${person}: an agent's comment leaves the hold in place`)
      assert.equal(held.runs.length, runs, `${person}: an agent's comment starts nothing`)
      slow('W2', 0.3)
      board.comment(held.id, { by: person, text: 'Carry on with this one.' })
      await until(() => held.runs.length === runs + 1 && working(crew, held), `${person}: the person's word to start it`, 3000)
      await until(() => !working(crew, held), 'the short run to end', 5000)
      assert.equal(held.ownerHold, undefined, `${person}: the person's word lifted the hold`)
      const after = held.runs.length
      board.wake(held) // a later agent-side wake must not find a hold left behind
      await until(() => held.runs.length === after + 1 && working(crew, held), `${person}: the later agent-side wake to start it`, 3000)
    } finally { await made.done() }
  }
})


// ---- T-148: regressions for the six repairs in lib/board.js (fourth/REPORT.md lines 34-39).
// Each check drives the same board calls the routes make, counts runs before and after, and fails if its repair is removed.

await regression('T-148 1: a part a person adds under a held attempt wakes that attempt once, and an agent\'s part leaves the hold', async () => {
  const made = treeSetup(), { crew, board, project } = made
  try {
    const start = board.create({ title: 'a part beneath a held attempt', project: project.id, attempts: ['W1', 'W2'], by: 'you' })
    const [held, other] = board.attemptsOf(start)
    await until(() => board.groupState(start) === 'ended', 'the group to wait for the owner'); await quiet(crew)
    assert.deepEqual([held.runs.length, other.runs.length], [1, 1])
    assert.equal(held.ownerHold, true); assert.equal(other.ownerHold, true)
    const part = board.create({ title: 'more work the owner wants checked', assignee: 'X1', parent: held.id, by: 'you' })
    assert.equal(held.ownerHold, undefined, 'the owner\'s part lifts that attempt\'s hold')
    assert.equal(other.ownerHold, true, 'the other attempt is still held')
    await until(() => part.status === 'in_review', 'the owner\'s part to run and hand in')
    await until(() => held.runs.length === 2, 'the attempt to be woken to check the part')
    await quiet(crew)
    assert.equal(part.runs.length, 1)
    assert.equal(held.runs.length, 2, 'exactly one waking run')
    assert.equal(other.runs.length, 1, 'the other attempt was not started')
    assert.equal(other.ownerHold, true)
    // the same kind of part, added by an agent: no hold is lifted and no run is started
    await until(() => board.groupState(start) === 'ended', 'the group to wait again')
    assert.equal(held.ownerHold, true)
    const runs = held.runs.length
    const agentPart = board.create({ title: 'an agent adds a part', assignee: 'X1', parent: held.id, by: 'W1' })
    assert.equal(held.ownerHold, true, 'an agent\'s part does not lift the hold')
    await until(() => agentPart.status === 'in_review', 'the agent\'s part to run and hand in')
    await quiet(crew)
    assert.equal(held.runs.length, runs, 'the agent\'s part did not wake the held attempt')
    assert.equal(agentPart.runs.length, 1)
  } finally { await made.done() }
})

await regression('T-148 2: a session comment on a finished attempt that cannot start leaves it keepable and says so, then a person\'s comment starts one run', async () => {
  for (const state of ['paused', 'nothing under Runs on', 'monthly limit reached']) {
    const made = treeSetup(), { crew, board, project } = made
    try {
      const start = board.create({ title: `a finished attempt while ${state}`, project: project.id, attempts: ['W1', 'W2'], by: 'you' })
      const [attempt] = board.attemptsOf(start)
      await until(() => board.groupState(start) === 'ended', 'the group to wait'); await quiet(crew)
      const runs = attempt.runs.length
      assert.equal(runs, 1); assert.equal(attempt.status, 'in_review'); assert.equal(board.keepable(attempt), true)
      if (state === 'paused') crew.setTeam(crew.team.map(member => member.name === 'W1' ? { ...member, paused: true } : member))
      else if (state === 'nothing under Runs on') crew.setTeam(crew.team.map(member => member.name === 'W1' ? { ...member, cli: '' } : member))
      else crew.setTeam(crew.team.map(member => member.name === 'W1' ? { ...member, maxRunsMonth: 1 } : member))
      board.comment(attempt.id, { by: 'session:owner-session', text: 'Please carry on with this.' })
      assert.equal(attempt.status, 'in_review', `${state}: the comment did not move it before a run`)
      assert.equal(attempt.runs.length, runs, `${state}: no run started`)
      assert.equal(board.keepable(attempt), true, `${state}: it can still be kept`)
      assert.equal(board.groupState(start), 'ended', `${state}: the group stays waiting for the owner`)
      assert.equal(crew.running().length, 0)
      const note = attempt.thread.findLast(entry => entry.kind === 'event' && /has not started on this yet/.test(entry.text))
      assert.ok(note, `${state}: the wait is explained`)
      assert.match(note.text, /has not started on this yet/)
      assert.match(note.text, /can still be kept/)
      // its agent can start again: a person's word moves it on and starts exactly one run
      if (state === 'paused') crew.setTeam(crew.team.map(member => member.name === 'W1' ? { ...member, paused: false } : member))
      else if (state === 'nothing under Runs on') crew.setTeam(crew.team.map(member => member.name === 'W1' ? { ...member, cli: 'fake' } : member))
      else crew.setTeam(crew.team.map(member => member.name === 'W1' ? { ...member, maxRunsMonth: 0 } : member))
      made.slow('W1', 3)
      board.comment(attempt.id, { by: 'you', text: 'Carry on now.' })
      assert.equal(attempt.status, 'in_progress', `${state}: the person's comment moved it to in progress`)
      assert.equal(attempt.runs.length, runs + 1, `${state}: exactly one run started`)
      await until(() => working(crew, attempt), `${state}: the new run to be active`)
      assert.equal(attempt.runs.length, runs + 1, `${state}: no further run`)
    } finally { await made.done() }
  }
})

await regression('T-148 3: a person\'s answer or reassignment after the owner\'s Stop starts one run, moves the blocked task on and tells its boss', async () => {
  for (const action of ['answer', 'reassign']) {
    const made = treeSetup(), { crew, board, project } = made
    made.slow('W1', 20)
    try {
      const top = board.create({ title: 'the boss checks the part', assignee: 'Boss', project: project.id, by: 'you' })
      await until(() => top.status === 'in_review', 'the boss to hand in'); await quiet(crew)
      const part = board.create({ title: 'the part the owner stops', assignee: 'W1', parent: top.id, by: 'Boss' })
      await until(() => working(crew, part), 'the part to run')
      const approval = action === 'answer' ? board.ask({ by: 'W1', taskId: part.id, text: 'May I carry on?' }) : undefined
      board.holdForOwner(part, 'stopped by you. Comment on the task to let it carry on.')
      await until(() => !working(crew, part) && part.status === 'blocked', 'the stopped part to be blocked')
      assert.equal(part.stoppedByOwner, true)
      const runs = part.runs.length, bossRuns = top.runs.length
      made.slow('W1', 0.05)
      if (action === 'answer') board.decide(approval.id, { approved: true, note: 'Yes.' })
      else board.update(part.id, { by: 'you', assignee: 'W2' })
      assert.equal(part.status, 'in_progress', `${action}: the blocked task moved to in progress`)
      assert.equal(part.stoppedByOwner, undefined)
      assert.equal(part.runs.length, runs + 1, `${action}: exactly one run started`)
      assert.equal(working(crew, part), true)
      await until(() => !working(crew, part) && part.status !== 'blocked', 'the new run to end and move the task on')
      await quiet(crew)
      assert.equal(part.status, 'in_review', `${action}: its result moved it on`)
      assert.equal(part.runs.length, runs + 1, `${action}: no further run`)
      assert.ok(top.thread.some(entry => entry.kind === 'event' && entry.text.includes(`Subtask ${part.id}`) && /is now in review/.test(entry.text)), `${action}: its boss is told`)
      assert.equal(top.runs.length, bossRuns + 1, `${action}: the boss was woken once`)
    } finally { await made.done() }
  }
})

await regression('T-148 4: an agent\'s comment, reassignment or status change leaves the owner\'s Stop set, the task blocked and starts no run', async () => {
  for (const touch of ['comment', 'reassign', 'status change to todo']) {
    const made = treeSetup(), { crew, board, project } = made
    made.slow('W1', 5)
    try {
      const task = board.create({ title: `stopped then touched by an agent: ${touch}`, assignee: 'W1', by: 'you', project: project.id })
      await until(() => working(crew, task), 'the task to run')
      board.holdForOwner(task, 'stopped by you. Comment on the task to let it carry on.')
      await until(() => !working(crew, task) && task.status === 'blocked', 'the stopped task to be blocked')
      const runs = task.runs.length
      if (touch === 'comment') board.comment(task.id, { by: 'Boss', text: 'An agent comments.' })
      else if (touch === 'reassign') board.update(task.id, { by: 'Boss', assignee: 'W2' })
      else board.update(task.id, { by: 'Boss', status: 'todo' })
      await pause(300)
      assert.equal(task.stoppedByOwner, true, `${touch}: the owner's stop stays`)
      assert.equal(task.runs.length, runs, `${touch}: no run starts`)
      assert.equal(working(crew, task), false)
      assert.equal(task.status, 'blocked', `${touch}: the task stays blocked`)
    } finally { await made.done() }
  }
})

await regression('T-148 5: a stopped run under a closed part tells its boss but starts no new run, for a done and a cancelled part', async () => {
  for (const status of ['done', 'cancelled']) {
    const made = treeSetup(), { crew, board, project } = made
    made.slow('W1', 20)
    try {
      const top = board.create({ title: 'the boss of a closed part', assignee: 'Boss', project: project.id, by: 'you' })
      await until(() => top.status === 'in_review', 'the boss to hand in'); await quiet(crew)
      const part = board.create({ title: `a part that closes itself ${status}`, assignee: 'W1', parent: top.id, by: 'Boss' })
      await until(() => working(crew, part), 'the part to run')
      board.update(part.id, { by: 'W1', status })
      assert.equal(part.status, status)
      assert.equal(working(crew, part), true, 'it closed its own task while its run was still going')
      const bossRuns = top.runs.length
      board.stopEverything('you')
      await until(() => !working(crew, part), 'the closed part\'s run to stop', 3000)
      await quiet(crew)
      assert.equal(part.status, status, 'its closed status is unchanged')
      assert.equal(top.runs.length, bossRuns, 'the boss was not started by the stopped run')
      assert.ok(top.thread.some(entry => entry.kind === 'event' && entry.text.includes(`Subtask ${part.id}`) && entry.text.includes('is now')), 'the boss still gets the note')
    } finally { await made.done() }
  }
})

await regression('T-148 6: an old unkept attempt whose copy is gone is rebuilt from its saved branch, keeps without a run, and the group names the attempts that finished', async () => {
  const made = treeSetup(), { crew, board, project, git, dir } = made
  let board2, crew2
  try {
    const start = board.create({ title: 'an old group whose copy went', project: project.id, attempts: ['W1', 'W2'], by: 'you' })
    const [oldAttempt] = board.attemptsOf(start)
    await until(() => board.groupState(start) === 'ended', 'the group to wait'); await quiet(crew)
    const runs = oldAttempt.runs.length
    board.tidyCopy(oldAttempt) // what an older version did after the attempt had finished
    assert.equal(existsSync(oldAttempt.copy.dir), false, 'its copy is gone')
    board.saveNow(); board.stop()
    crew2 = new Crew({ stateDir: dir }); board2 = new Board(crew2); board2.start()
    const again = board2.get(start.id), rebuilt = board2.get(oldAttempt.id)
    assert.equal(existsSync(rebuilt.copy.dir), true, 'its copy is made again')
    assert.ok(rebuilt.thread.some(entry => entry.kind === 'event' && entry.text.includes('Nothing was run and nothing was added to your project.')), 'the note says nothing was run or added')
    board2.keepAttempt(again.id, rebuilt.id)
    assert.equal(again.group.closed, 'kept'); assert.equal(rebuilt.status, 'done')
    assert.equal(rebuilt.runs.length, runs, 'Keep started no run')
    assert.equal(git('show', `main:${rebuilt.assignee}.txt`), `by ${rebuilt.assignee}`, 'the project got its work')
    // a group where nothing can be kept still says which attempts finished, and does not say none did
    const gone = board2.create({ title: 'no copy is keepable', project: project.id, attempts: ['W1', 'W2'], by: 'you' })
    await until(() => board2.groupState(gone) === 'ended', 'the second group to wait'); await quiet(crew2)
    for (const task of board2.attemptsOf(gone)) board2.tidyCopy(task)
    assert.equal(board2.groupState(gone), 'none_finished')
    const words = board2.attemptsView(gone.id).words
    const ids = board2.attemptsOf(gone).map(task => task.id)
    for (const id of ids) assert.ok(words.includes(id), `the wording names ${id}`)
    assert.match(words, /finished, but there is nothing more to keep/)
    assert.doesNotMatch(words, /none (of the attempts )?finished|none finished/i)
  } finally { board2?.stop(); crew2?.stopAll(); if (crew2) await quiet(crew2); await made.done() }
})

await regression('an agent moved to another tool starts clean there: old flags and old sessions are dropped', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'board-check-'))
  const crew = new Crew({ stateDir: dir }), board = new Board(crew)
  try {
    crew.setTeam([{ name: 'Mover', cli: 'claude', extraArgs: ['--only-the-old-tool-knows-this'] }, { name: 'Stayer', cli: 'claude', extraArgs: ['--kept'] }])
    const task = board.create({ title: 'work', by: 'owner' })
    task.sessions = { Mover: 'old-session', Stayer: 'stays' }
    const team = crew.setTeam([{ name: 'Mover', cli: 'kimi', extraArgs: ['--only-the-old-tool-knows-this'] }, { name: 'Stayer', cli: 'claude', model: 'another', extraArgs: ['--kept'] }])
    assert.deepEqual(crew.switched, ['Mover', 'Stayer'])
    assert.ok(!team.find(member => member.name === 'Mover').extraArgs?.length, 'flags left as they were are dropped with the old tool')
    assert.deepEqual(team.find(member => member.name === 'Stayer').extraArgs, ['--kept'], 'a model change alone keeps the flags')
    board.forgetSessions(crew.switched)
    assert.deepEqual(task.sessions, {}, 'a conversation held on the old tool or the old model is not taken up again')
    const again = crew.setTeam([{ name: 'Mover', cli: 'dsh', extraArgs: ['--chosen-for-the-new-tool'] }, { name: 'Stayer', cli: 'claude', extraArgs: ['--kept'] }])
    assert.deepEqual(again.find(member => member.name === 'Mover').extraArgs, ['--chosen-for-the-new-tool'], 'flags changed in the same save are kept')
  } finally { board.stop(); crew.stopAll() }
})

await regression('T-156 2a: a refused unrelated-history merge leaves the saved branch tip intact', async () => {
  const { repo, git } = makeRepo()
  const home = mkdtempSync(join(tmpdir(), 'board-saved-merge-'))
  const copyDir = join(home, 'copies', 'T-1')
  const branch = 'collective/check/T-1'
  const { makeCopy, saveCopy, parkCopy, mergeCopy } = await import('../lib/workspace.js')
  const copy = makeCopy({ repo, dir: copyDir, branch })
  copy.into = repo // where its branch is saved, as the board's own copies record it
  writeFileSync(join(copyDir, 'saved.txt'), 'saved work\n')
  saveCopy(copyDir, 'saved work')
  parkCopy({ copy, message: 'saved work' })
  const savedTip = git('rev-parse', `refs/heads/${branch}`)
  // The copy's history is now unrelated to the project: it has no common parent at all.
  const copyGit = (...args) => execFileSync('git', ['-C', copyDir, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { encoding: 'utf8' })
  copyGit('checkout', '-q', '--orphan', 'fresh')
  writeFileSync(join(copyDir, 'unrelated.txt'), 'unrelated\n')
  copyGit('add', '-A')
  copyGit('commit', '-q', '-m', 'unrelated work')
  let refused = false
  try { mergeCopy({ copy, into: repo, message: 'merge the saved work' }) } catch { refused = true }
  assert.ok(refused, 'the unrelated-history merge was refused')
  assert.equal(git('rev-parse', `refs/heads/${branch}`), savedTip, 'the saved branch still points at the saved work')
})

await regression('T-156 2b: deleting and recreating a collective under the same name does not overwrite the old T-1 branch', async () => {
  const { repo, git } = makeRepo()
  const state = join(mkdtempSync(join(tmpdir(), 'board-same-name-')), 'acme')
  let crew, board
  const setup = () => {
    crew.addRunner({ id: 'fake', bin: 'sh', argv: ['-c', 'date +%N >> "$CREW_AGENT.txt"; echo report', '{prompt}'] })
    crew.setTeam([{ name: 'Boss', cli: 'fake' }, { name: 'W1', cli: 'fake', reportsTo: 'Boss' }])
    return board.saveProject({ name: 'app', cwd: repo, isolate: true })
  }
  try {
    crew = new Crew({ stateDir: state }); board = new Board(crew)
    const project = setup()
    const first = board.create({ title: 'the old work', assignee: 'W1', by: 'you', project: project.id })
    await until(() => first.status === 'in_review', 'the old work to hand in'); await quiet(crew)
    board.merge(first.id, 'you')
    const oldTip = git('rev-parse', 'refs/heads/collective/acme/T-1')
    board.stop(); crew.stopAll(); await quiet(crew)
    await pause(350) // let any last save finish before the collective is deleted
    rmSync(state, { recursive: true, force: true })
    // a new collective created under the same name: its first task is T-1 again
    crew = new Crew({ stateDir: state }); board = new Board(crew)
    const project2 = setup()
    const second = board.create({ title: 'the new work', assignee: 'W1', by: 'you', project: project2.id })
    await until(() => second.status === 'in_review' || second.status === 'blocked', 'the new work to finish or be refused')
    await quiet(crew)
    if (second.status === 'in_review') {
      try { board.merge(second.id, 'you') } catch { /* a fix may refuse the colliding name rather than give the new one another name */ }
    }
    assert.equal(git('rev-parse', 'refs/heads/collective/acme/T-1'), oldTip, 'the old T-1 branch still points at the old work')
  } finally { board?.stop(); crew?.stopAll(); if (crew) await quiet(crew) }
})

await regression('T-156 4: an answer after Stop, through the real wait route, starts exactly one new run', async () => {
  const { crew, board } = make({ seconds: 20 })
  const task = board.create({ title: 'a task that asks, then is stopped', assignee: 'W1', by: 'you' })
  try {
    await until(() => working(crew, task), 'the run to start')
    const approval = board.ask({ by: 'W1', taskId: task.id, text: 'May I carry on?' })
    const waiting = board.waitApproval(approval.id, 5000)
    await pause(50)
    board.stopEverything('you')
    await until(() => !working(crew, task) && task.status === 'blocked', 'the stopped task to be blocked', 6000)
    assert.equal(task.runs.length, 1, 'the run was stopped before the answer')
    board.decide(approval.id, { approved: true })
    await waiting
    await until(() => task.runs.length === 2, 'exactly one new run after the answer', 4000)
    await pause(300)
    assert.equal(task.runs.length, 2, 'the answer started exactly one new run, not none and not several')
  } finally { board.stop(); crew.stopAll(); await quiet(crew) }
})

await regression('T-156 5: a saved tellLater beneath a closed part starts no boss run after a restart', async () => {
  const made = treeSetup(), { crew, board, project, dir, slow } = made
  let crew2, board2
  try {
    slow('W1', 20)
    const top = board.create({ title: 'the boss above a closed part', assignee: 'Boss', project: project.id, by: 'you' })
    await until(() => top.status === 'in_review', 'the boss to hand in'); await quiet(crew)
    const part = board.create({ title: 'a part that closes itself', assignee: 'W1', parent: top.id, by: 'Boss' })
    await until(() => working(crew, part), 'the part to run')
    board.update(part.id, { by: 'W1', status: 'done' })
    assert.equal(part.status, 'done'); assert.equal(part.tellLater, true, 'the hand-in is saved to pass on later')
    board.saveNow(); crew.saveNow()
    const saved = JSON.parse(readFileSync(join(dir, 'board.json'), 'utf8')).tasks.find(entry => entry.id === part.id)
    assert.equal(saved.status, 'done'); assert.equal(saved.tellLater, true, 'tellLater is on disk beneath the closed part')
    const bossRuns = top.runs.length
    // DSH stops without running its end-of-run hooks: the next start finds the run lost and the hand-in still waiting
    crew.finishHooks.length = 0; crew.onFinish = undefined
    board.stop()
    crew2 = new Crew({ stateDir: dir }); board2 = new Board(crew2)
    board2.start()
    await pause(400)
    assert.equal(board2.get(top.id).runs.length, bossRuns, 'no new boss run was bought by the replay')
    assert.equal(board2.get(part.id).status, 'done', 'the closed part stays closed')
    assert.equal(crew2.running().length, 0, 'nothing started after the restart')
  } finally { board2?.stop(); crew2?.stopAll(); if (crew2) await quiet(crew2); await made.done() }
})

await regression('T-156 7: with no usable scratch folder the run is told mktemp -d and the task carries a plain note', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'board-no-scratch-'))
  const { crew, board } = make({ script: 'printf "%s" "$0" > prompt.txt; printf "\\nCREW_SCRATCH=[%s]\\n" "$CREW_SCRATCH" >> prompt.txt; echo report' })
  try {
    board.setSettings({ ownScratch: true })
    writeFileSync(join(crew.stateDir, 'scratch'), 'not a folder') // the collective cannot make its own scratch root
    const task = board.create({ title: 'a run with no scratch folder of its own', assignee: 'W1', by: 'you', cwd: dir })
    await until(() => task.status === 'in_review', 'the run to finish'); await quiet(crew)
    const prompt = readFileSync(join(dir, 'prompt.txt'), 'utf8')
    assert.match(prompt, /mktemp -d/, 'the run is told to make its own temporary folder')
    assert.doesNotMatch(prompt, /\$CREW_SCRATCH/, 'the run is not told about a folder that was never made')
    const note = task.thread.find(entry => /(temporary|scratch) (folder|files|space|area|storage|place|directory)/i.test(String(entry.text)) && /(could not|couldn't|cannot|can't|not made|not created|unavailable|not available|usual|computer|instead|fallback|no room|no own|separate|own)/i.test(String(entry.text)))
    assert.ok(note, 'the task carries a plain note about the fallback')
  } finally { board.stop(); crew.stopAll(); await quiet(crew) }
})

await regression('T-246 R1: stop everything marks running, queued, pendingWake and limited holds as emergency', async () => {
  const { crew, board, dir } = make({ maxRunning: 1, seconds: 20 })
  try {
    const running = board.create({ title: 'running work', assignee: 'W1', by: 'you', cwd: dir })
    await until(() => working(crew, running), 'the running task to start')
    board.comment(running.id, { by: 'you', text: 'one more thing while it runs' })
    assert.equal(running.pendingWake, true, 'a comment during the run is waiting for it')
    const queued = board.create({ title: 'queued work', assignee: 'W2', by: 'you', cwd: dir })
    assert.equal(queued.queued, true)
    crew.setTeam(crew.team.map(member => member.name === 'Lone' ? { ...member, paused: true, pausedWhy: 'by you' } : member))
    const limited = board.create({ title: 'waiting on a pause', assignee: 'Lone', by: 'you', cwd: dir })
    assert.match(limited.waiting, /paused/)

    const result = board.stopEverything('you')
    assert.equal(result.stopped, 1)
    assert.deepEqual(new Set(result.held), new Set([queued.id, limited.id]))
    for (const task of [running, queued, limited]) {
      assert.equal(task.stoppedByOwner, true, `${task.id} is held`)
      assert.equal(task.emergency, true, `${task.id} is marked for confirmed resume`)
    }
    await quiet(crew)
  } finally { board.stop(); crew.stopAll(); await quiet(crew) }
})

await regression('T-246 R2: stop everything marks every group attempt and part it holds as emergency', async () => {
  const made = treeSetup({ maxRunning: 1 }), { crew, board, project, slow } = made
  slow('W1', 20); slow('W2', 20); slow('X1', 20)
  try {
    const start = board.create({ title: 'a group to stop', project: project.id, attempts: ['W1', 'W2'], by: 'you' })
    const attempts = board.attemptsOf(start)
    await until(() => working(crew, attempts[0]), 'the first attempt to run')
    assert.equal(attempts[1].queued, true)
    const part = board.create({ title: 'a part waiting under it', assignee: 'X1', parent: attempts[0].id, by: 'you' })
    assert.equal(part.queued, true, 'the part waits for a place')

    const result = board.stopEverything('you')
    assert.deepEqual(result.groups, [start.id])
    await until(() => crew.running().length === 0, 'every run to stop', 3000)
    for (const task of [...attempts, part]) {
      assert.equal(task.stoppedByOwner, true, `${task.id} is held`)
      assert.equal(task.emergency, true, `${task.id} is marked for confirmed resume`)
    }
  } finally { await made.done() }
})

await regression('T-246 R3: a single-task Stop and Stop all attempts do not mark emergency holds', async () => {
  const made = treeSetup({ maxRunning: 2 }), { crew, board, project, slow, dir } = made
  slow('W1', 20); slow('W2', 20); slow('Boss', 20)
  try {
    const single = board.create({ title: 'stopped on its own', assignee: 'W1', by: 'you', cwd: dir })
    await until(() => working(crew, single), 'the single task to run')
    board.holdForOwner(single, 'stopped by you. Comment on the task to let it carry on.')
    assert.equal(single.stoppedByOwner, true)
    assert.equal(single.emergency, undefined, 'a single-task Stop is not an emergency hold')
    await quiet(crew)

    const start = board.create({ title: 'stopped with all attempts', project: project.id, attempts: ['W2', 'Boss'], by: 'you' })
    const attempts = board.attemptsOf(start)
    await until(() => attempts.every(task => working(crew, task)), 'both attempts to run')
    board.stopAttempts(start.id, 'you')
    for (const task of attempts) {
      assert.equal(task.stoppedByOwner, true, `${task.id} is stopped`)
      assert.equal(task.emergency, undefined, `${task.id} is not an emergency hold`)
    }
    await quiet(crew)
  } finally { await made.done() }
})

await regression('T-246 R4: resumeCount counts emergency and owner-paused work and nothing else', async () => {
  const { crew, board, dir } = make({ maxRunning: 1, seconds: 20 })
  crew.addRunner({ id: 'quick', bin: 'sh', argv: ['-c', 'echo report', '{prompt}'] })
  crew.setTeam([...crew.team, { name: 'Budget', cli: 'quick', maxRunsMonth: 1 }])
  try {
    const running = board.create({ title: 'emergency running', assignee: 'W1', by: 'you', cwd: dir })
    await until(() => working(crew, running), 'the emergency task to run')
    const queued = board.create({ title: 'emergency queued', assignee: 'W2', by: 'you', cwd: dir })
    assert.equal(queued.queued, true)
    board.stopEverything('you')
    await quiet(crew)
    assert.equal(running.emergency, true); assert.equal(queued.emergency, true)

    const single = board.create({ title: 'single stop', assignee: 'W1', by: 'you', cwd: dir })
    await until(() => working(crew, single), 'the single-stop task to run')
    board.holdForOwner(single, 'stopped by you. Comment on the task to let it carry on.')
    await quiet(crew)

    crew.setTeam(crew.team.map(member => member.name === 'Lone' ? { ...member, paused: true, pausedWhy: 'by you' } : member))
    const owner = board.create({ title: 'owner pause', assignee: 'Lone', by: 'you', cwd: dir })
    assert.match(owner.waiting, /paused/)

    // The same paused agent can also hold a task another way: those are not pause-waiting work.
    const alsoStopped = board.create({ title: 'pause plus a stop', assignee: 'Lone', by: 'you', cwd: dir })
    assert.match(alsoStopped.waiting, /paused/)
    board.holdForOwner(alsoStopped, 'stopped by you. Comment on the task to let it carry on.')
    assert.equal(alsoStopped.stoppedByOwner, true)
    const alsoHeld = board.create({ title: 'pause plus an attempt hold', assignee: 'Lone', by: 'you', cwd: dir })
    assert.match(alsoHeld.waiting, /paused/)
    alsoHeld.ownerHold = true

    const first = board.create({ title: 'budget first', assignee: 'Budget', by: 'you', cwd: dir })
    await until(() => first.status === 'in_review', 'the budget agent first run to finish')
    await quiet(crew)
    const budget = board.create({ title: 'budget held', assignee: 'Budget', by: 'you', cwd: dir })
    await until(() => /reached its budget/.test(budget.waiting ?? ''), 'the budget pause to wait')

    const count = board.resumeCount()
    assert.equal(count.held, 2, 'the two emergency holds are counted')
    assert.equal(count.paused, 1, 'only the plain pause-waiting task is counted')
    assert.equal(count.eligible, 3)
  } finally { board.stop(); crew.stopAll(); await quiet(crew) }
})

await regression('T-246 R5: resumeEverything unpauses only owner pauses, releases only emergency holds and respects the run limit', async () => {
  const made = treeSetup({ maxRunning: 2 }), { crew, board, project, slow, dir } = made
  for (const name of ['W1', 'W2', 'Boss']) slow(name, 20)
  crew.addRunner({ id: 'quick', bin: 'sh', argv: ['-c', 'echo report', '{prompt}'] })
  try {
    const emergency = [
      board.create({ title: 'emergency one', assignee: 'W1', by: 'you', cwd: dir }),
      board.create({ title: 'emergency two', assignee: 'W1', by: 'you', cwd: dir }),
      board.create({ title: 'emergency three', assignee: 'W1', by: 'you', cwd: dir }),
    ]
    await until(() => working(crew, emergency[0]) && working(crew, emergency[1]), 'two emergency tasks to run')
    assert.equal(emergency[2].queued, true)
    board.stopEverything('you')
    await quiet(crew)
    assert.equal(emergency.every(task => task.emergency === true), true)

    const single = board.create({ title: 'single stop', assignee: 'W2', by: 'you', cwd: dir })
    await until(() => working(crew, single), 'the single-stop task to run')
    board.holdForOwner(single, 'stopped by you. Comment on the task to let it carry on.')
    await quiet(crew)
    const singleRuns = single.runs.length

    crew.setTeam(crew.team.map(member => member.name === 'X1' ? { ...member, paused: true, pausedWhy: 'by you' }
      : member.name === 'W3' ? { ...member, cli: 'quick', maxRunsMonth: 1 } : member))
    const owner = board.create({ title: 'owner pause', assignee: 'X1', by: 'you', cwd: dir })
    assert.match(owner.waiting, /paused/)
    const first = board.create({ title: 'budget first', assignee: 'W3', by: 'you', cwd: dir })
    await until(() => first.status === 'in_review', 'the budget run to finish')
    await quiet(crew)
    const budget = board.create({ title: 'budget held', assignee: 'W3', by: 'you', cwd: dir })
    await until(() => /reached its budget/.test(budget.waiting ?? ''), 'the budget pause to wait')

    const group = board.create({ title: 'attempts stopped on their own', project: project.id, attempts: ['Boss', 'W2'], by: 'you' })
    const attempts = board.attemptsOf(group)
    await until(() => attempts.every(task => working(crew, task)), 'both attempts to run')
    board.stopAttempts(group.id, 'you')
    await quiet(crew)
    const attemptRuns = attempts.map(task => task.runs.length)

    const count = board.resumeCount()
    assert.deepEqual({ held: count.held, paused: count.paused, eligible: count.eligible }, { held: 3, paused: 1, eligible: 4 })

    // A task the emergency stop held can also carry an unrelated hold made earlier; release must leave that one alone.
    emergency[2].ownerHold = true
    const result = board.resumeEverything('you')
    assert.equal(result.released, 3)
    assert.equal(result.unpaused, 1)
    assert.equal(result.words, 'Released 3 held tasks and unpaused 1 agent.')
    assert.equal(emergency[2].ownerHold, true, 'an unrelated ownerHold survives the release')
    assert.equal(emergency[2].emergency, undefined, 'only the emergency mark is cleared')
    assert.equal(emergency[2].stoppedByOwner, undefined, 'only the owner stop is cleared')

    await until(() => crew.running().length === 2, 'two released tasks to fill the places')
    await pause(150)
    assert.equal(crew.running().length, 2, 'the run limit is respected')
    assert.equal(emergency.filter(task => working(crew, task)).length, 2, 'two emergency tasks run')
    assert.equal(emergency.every(task => task.emergency === undefined), true, 'every emergency hold was released')
    assert.equal(single.stoppedByOwner, true, 'the single-task Stop stays held')
    assert.equal(single.runs.length, singleRuns, 'the single-task Stop starts no run')
    assert.match(budget.waiting, /paused/)
    assert.equal(budget.runs.length, 0, 'the budget-held task starts no run')
    assert.equal(crew.member('W3').pausedWhy, 'budget', 'a budget pause is not lifted')
    assert.equal(crew.member('X1').paused, undefined, 'the owner pause is lifted')
    assert.match(owner.waiting ?? '', /free place/, 'the released owner-paused work waits for a place')
    assert.equal(attempts.every(task => task.stoppedByOwner === true), true, 'stopped attempts stay held')
    assert.equal(attempts.every(task => task.emergency === undefined), true)
    assert.deepEqual(attempts.map(task => task.runs.length), attemptRuns, 'stopped attempts start no run')
  } finally { await made.done() }
})

await regression('T-4: a repeat non-person nudge does not wake an idle standing lead, while a first order, a new task reference and the owner still do', async () => {
  const { crew, board } = make({ seconds: 0.05 })
  try {
    crew.setTeam([{ name: 'Chief', cli: 'fake' }, { name: 'Boss', cli: 'fake', reportsTo: 'Chief' }, { name: 'W1', cli: 'fake', reportsTo: 'Boss' }])
    const top = board.create({ title: 'standing mission', assignee: 'Boss', by: 'you' })
    const part = board.create({ title: 'part', assignee: 'W1', by: 'Boss', parent: top.id })
    await until(() => part.status === 'in_review' && !working(crew, top) && top.runs.length >= 2, 'the standing lead to finish its first turns')
    await quiet(crew)
    assert.equal(top.status, 'in_progress')

    const beforeFirst = top.runs.length
    board.comment(top.id, { by: 'Chief', text: 'check your idle reports' })
    await until(() => top.runs.length === beforeFirst + 1 && !working(crew, top), 'first chief nudge wakes the lead')
    await quiet(crew)

    const beforeRepeat = top.runs.length
    const suppressed = board.comment(top.id, { by: 'Chief', text: 'check your idle reports again' })
    await pause(150)
    assert.equal(suppressed.suppressed, 'repeat-nudge', 'repeat non-person nudge is tagged suppressed')
    assert.equal(top.runs.length, beforeRepeat, 'repeat non-person nudge does not wake the idle standing lead')

    // A comment naming a new task id still wakes at once
    board.comment(top.id, { by: 'Chief', text: 'please look at T-999 now' })
    await until(() => top.runs.length === beforeRepeat + 1 && !working(crew, top), 'comment with unseen task id wakes lead')
    await quiet(crew)

    // The owner always wakes at once
    const beforeOwner = top.runs.length
    board.comment(top.id, { by: 'you', text: 'check in' })
    await until(() => top.runs.length === beforeOwner + 1 && !working(crew, top), 'owner always wakes lead')
  } finally { crew.stopAll(); await quiet(crew); board.stop() }
})

await regression('T-5: standing-lead hand-ins inside the gather window share one timer; blocked or unseen hand-ins wake at once', async () => {
  const { crew, board } = make({ seconds: 0.05 })
  try {
    crew.setTeam([{ name: 'Chief', cli: 'fake' }, { name: 'Boss', cli: 'fake', reportsTo: 'Chief' }, { name: 'W1', cli: 'fake', reportsTo: 'Boss' }])
    let woken = 0
    board.wake = () => { woken++ }
    const parent = { id: 'T-9', status: 'in_progress', assignee: 'Boss', runs: ['recent'], thread: [{ n: 1, at: new Date().toISOString(), by: 'Boss', kind: 'comment', text: 'RESULT: handed out T-100 and T-101 to my reports' }] }
    const one = { id: 'T-100', status: 'in_review' }, two = { id: 'T-101', status: 'in_review' }
    board.children = () => [one, two]
    board.busy = () => false
    const get = board.crew.get.bind(board.crew)
    board.crew.get = id => id === 'recent' ? { status: 'done', endedAt: new Date(Date.now() - 2 * 60000).toISOString() } : get(id)
    board.settings.gatherMinutes = 10

    const realSetTimeout = globalThis.setTimeout
    const timers = []
    globalThis.setTimeout = (fn, ms) => { const timer = { fn, ms, unref() {} }; timers.push(timer); return timer }
    try {
      board.wakeGathered(parent, one)
      board.wakeGathered(parent, two)
      assert.equal(woken, 0, 'no run starts while the two ordinary hand-ins are inside the gather window')
      assert.equal(timers.length, 1, 'only one timer is scheduled for both hand-ins')
      timers[0].fn()
      assert.equal(woken, 1, 'the timer produces one gathered wake')

      board.wakeGathered(parent, one)
      board.wakeGathered(parent, { id: 'T-102', status: 'blocked' })
      assert.equal(woken, 2, 'a blocked hand-in wakes immediately')
    } finally { globalThis.setTimeout = realSetTimeout }
    board.crew.get = get
  } finally { board.gathering?.clear(); board.stop(); crew.stopAll(); await quiet(crew) }
})

await regression('T-16: a lead waiting only on its unanswered question to the owner is not woken again until the owner or new input arrives', async () => {
  const { crew, board } = make({ seconds: 0.05 })
  try {
    const task = board.create({ title: 'ask owner', assignee: 'W1', by: 'you' })
    await until(() => task.runs.length === 1 && !working(crew, task), 'first run ends')
    board.ask({ by: 'W1', taskId: task.id, text: 'Which option should I pick?' })
    assert.equal(board.waitingOnQuestion(task), true, 'task is waiting on its unanswered question')
    const runs = task.runs.length
    board.wake(task)
    await pause(150)
    assert.equal(task.runs.length, runs, 'non-owner wake does not restart a task waiting only on its question')
    board.comment(task.id, { by: 'you', text: 'Pick option 1' })
    await until(() => task.runs.length === runs + 1 && !working(crew, task), 'owner reply wakes the task')
  } finally { crew.stopAll(); await quiet(crew); board.stop() }
})

await regression('lowering maxRunning updates queued tasks waiting text instead of leaving the stale limit', async () => {
  const { crew, board } = make({ seconds: 2 })
  try {
    board.setSettings({ maxRunning: 2 })
    crew.setTeam([{ name: 'W1', cli: 'fake' }, { name: 'W2', cli: 'fake' }, { name: 'W3', cli: 'fake' }])
    board.create({ title: 'a', assignee: 'W1', by: 'you' })
    board.create({ title: 'b', assignee: 'W2', by: 'you' })
    const queued = board.create({ title: 'c', assignee: 'W3', by: 'you' })
    await until(() => queued.queued === true, 'third task to queue')
    assert.match(queued.waiting, /2 agents are already working/)
    board.setSettings({ maxRunning: 1 })
    assert.match(queued.waiting, /1 agents are already working/, 'queued waiting text refreshes to the new limit')
  } finally { board.stop(); crew.stopAll(); await quiet(crew) }
})

await regression('marking another agent\'s running task blocked stops its active worker so it frees the slot', async () => {
  const { crew, board } = make({ seconds: 10 })
  try {
    crew.setTeam([{ name: 'Boss', cli: 'fake' }, { name: 'W1', cli: 'fake', reportsTo: 'Boss' }])
    const top = board.create({ title: 'top', assignee: 'Boss', by: 'you' })
    const part = board.create({ title: 'slow part', assignee: 'W1', by: 'Boss', parent: top.id })
    await until(() => working(crew, part), 'part to start running')
    board.update(part.id, { by: 'Boss', status: 'blocked', note: 'paused to free a slot' })
    await until(() => !working(crew, part), 'blocked part worker to stop and free its slot')
    assert.equal(part.status, 'blocked')
  } finally { board.stop(); crew.stopAll(); await quiet(crew) }
})

await regression('a task left in COPY_MAKING when DSH restarts is re-queued on load and resumes automatically', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'board-copy-restart-'))
  try {
    const crew1 = new Crew({ stateDir: dir }), board1 = new Board(crew1)
    crew1.addRunner({ id: 'fake', bin: 'sh', argv: ['-c', 'echo done', '{prompt}'] })
    crew1.setTeam([{ name: 'W1', cli: 'fake' }])
    const task = board1.create({ title: 'mid-copy', assignee: 'W1', by: 'you' })
    await until(() => task.runs.length === 1 && !working(crew1, task), 'initial run ends')
    // Simulate a task interrupted mid-background-copy before restart
    task.status = 'todo'
    task.waiting = 'Its own copy of the project is being made. The project is large, so this can take a minute or two. It starts by itself when the copy is ready.'
    delete task.queued
    board1.saveNow()
    board1.stop(); crew1.stopAll(); await quiet(crew1)

    const crew2 = new Crew({ stateDir: dir }), board2 = new Board(crew2)
    crew2.addRunner({ id: 'fake', bin: 'sh', argv: ['-c', 'echo resumed', '{prompt}'] })
    const loaded = board2.get(task.id)
    assert.equal(loaded.queued, true, 'interrupted COPY_MAKING task is re-queued on load')
    assert.equal(loaded.waiting, undefined, 'stale COPY_MAKING waiting text is cleared')
    board2.drain()
    await until(() => loaded.runs.length === 2 && !working(crew2, loaded), 're-queued task runs after restart')
    board2.stop(); crew2.stopAll(); await quiet(crew2)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

await regression('marking a queued task blocked dequeues it, clears waiting text, and drain does not launch it', async () => {
  const { crew, board } = make({ seconds: 1 })
  try {
    board.setSettings({ maxRunning: 1 })
    crew.setTeam([{ name: 'Boss', cli: 'fake' }, { name: 'W1', cli: 'fake', reportsTo: 'Boss' }, { name: 'W2', cli: 'fake', reportsTo: 'Boss' }])
    const busy = board.create({ title: 'occupies slot', assignee: 'W1', by: 'you' })
    await until(() => working(crew, busy), 'first task running')
    const queued = board.create({ title: 'queued part', assignee: 'W2', by: 'Boss' })
    await until(() => queued.queued === true, 'second task queued')
    assert.match(queued.waiting, /Waiting for a free place/)
    board.update(queued.id, { by: 'Boss', status: 'blocked', note: 'put on hold' })
    assert.equal(queued.status, 'blocked')
    assert.equal(queued.queued, undefined, 'blocking a queued task removes it from the queue')
    assert.equal(queued.waiting, undefined, 'blocking a queued task clears stale queue waiting text')
    // Also verify drain ignores any pre-existing blocked+queued state on disk
    queued.queued = true
    queued.waiting = 'Waiting for a free place: 1 agents are already working. It starts by itself when one finishes.'
    await until(() => !working(crew, busy), 'first task finishes and frees the slot')
    board.drain()
    await pause(150)
    assert.equal(queued.runs.length, 0, 'drain must never launch a blocked task')
    assert.equal(queued.queued, undefined, 'drain clears stale queued flag on blocked task')
    assert.equal(queued.waiting, undefined, 'drain clears stale waiting text on blocked task')
  } finally { board.stop(); crew.stopAll(); await quiet(crew) }
})

await regression('a blocked task whose run was lost on restart is not re-queued or launched on load', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'board-blocked-restart-'))
  try {
    const crew1 = new Crew({ stateDir: dir }), board1 = new Board(crew1)
    crew1.addRunner({ id: 'fake', bin: 'sh', argv: ['-c', 'sleep 5', '{prompt}'] })
    crew1.setTeam([{ name: 'W1', cli: 'fake' }])
    const task = board1.create({ title: 'was blocked', assignee: 'W1', by: 'you' })
    await until(() => working(crew1, task), 'task running')
    // Simulate a blocked task whose run was still recorded as active/lost on crash
    task.status = 'blocked'
    board1.saveNow()
    board1.stop(); crew1.stopAll(); await quiet(crew1)
    const workersFile = join(dir, 'workers.json')
    const savedWorkers = JSON.parse(readFileSync(workersFile, 'utf8'))
    for (const run of savedWorkers.runs ?? savedWorkers) if (run.taskId === task.id) run.status = 'lost'
    writeFileSync(workersFile, JSON.stringify(savedWorkers))

    const crew2 = new Crew({ stateDir: dir }), board2 = new Board(crew2)
    crew2.addRunner({ id: 'fake', bin: 'sh', argv: ['-c', 'echo should-not-run', '{prompt}'] })
    const loaded = board2.get(task.id)
    assert.equal(loaded.status, 'blocked')
    assert.equal(loaded.queued, undefined, 'blocked task with lost run is not re-queued on load')
    board2.drain()
    await pause(150)
    assert.equal(loaded.runs.length, 1, 'blocked task does not start a new run after restart')
    board2.stop(); crew2.stopAll(); await quiet(crew2)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

await regression('wakeUnpaused clears paused waiting text on a blocked task without launching it', async () => {
  const { crew, board } = make({ seconds: 1 })
  try {
    crew.setTeam([{ name: 'Boss', cli: 'fake' }, { name: 'W1', cli: 'fake', reportsTo: 'Boss', paused: true }])
    const task = board.create({ title: 'paused then blocked', assignee: 'W1', by: 'Boss' })
    assert.equal(task.waiting, 'W1 is paused')
    board.update(task.id, { by: 'Boss', status: 'blocked', note: 'put on hold' })
    assert.equal(task.waiting, undefined, 'blocking clears paused waiting text')
    // Also simulate pre-existing blocked + "is paused" waiting text from before this fix
    task.waiting = 'W1 is paused'
    delete crew.member('W1').paused
    board.wakeUnpaused()
    await pause(150)
    assert.equal(task.runs.length, 0, 'wakeUnpaused must never launch a blocked task')
    assert.equal(task.waiting, undefined, 'wakeUnpaused clears stale paused waiting text on blocked task')
  } finally { board.stop(); crew.stopAll(); await quiet(crew) }
})

await regression('cutByRestart does not un-block agent-blocked or owner-stopped tasks, and drain clears stale queued flags', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'board-cut-blocked-'))
  try {
    const crew1 = new Crew({ stateDir: dir }), board1 = new Board(crew1)
    crew1.addRunner({ id: 'fake', bin: 'sh', argv: ['-c', 'sleep 10', '{prompt}'] })
    crew1.setTeam([{ name: 'W1', cli: 'fake' }, { name: 'W2', cli: 'fake' }])
    const selfBlocked = board1.create({ title: 'agent blocked itself', assignee: 'W1', by: 'you' })
    const ownerStopped = board1.create({ title: 'owner stopped', assignee: 'W2', by: 'you' })
    await until(() => working(crew1, selfBlocked) && working(crew1, ownerStopped), 'both runs active')
    // Agent sets its own task blocked mid-run before shutdown
    board1.setStatus(selfBlocked, 'blocked', 'W1', 'waiting on missing fixture')
    ownerStopped.stoppedByOwner = true
    ownerStopped.queued = true
    crew1.close(); await quiet(crew1); board1.stop()

    const crew2 = new Crew({ stateDir: dir }), board2 = new Board(crew2)
    crew2.addRunner({ id: 'fake', bin: 'sh', argv: ['-c', 'echo should-not-run', '{prompt}'] })
    const sb = board2.get(selfBlocked.id), os = board2.get(ownerStopped.id)
    assert.equal(sb.status, 'blocked', 'agent-blocked task stays blocked across cutByRestart')
    assert.equal(sb.queued, undefined, 'agent-blocked task is not queued on load')
    assert.equal(os.stoppedByOwner, true, 'owner-stopped task stays stopped across cutByRestart')
    board2.drain()
    await pause(150)
    assert.equal(sb.runs.length, 1, 'agent-blocked task does not relaunch')
    assert.equal(os.runs.length, 1, 'owner-stopped task does not relaunch')
    assert.equal(os.queued, undefined, 'drain clears stale queued flag when wake skips')
    board2.stop(); crew2.stopAll(); await quiet(crew2)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

await regression('wake refuses blocked tasks unless owner/force/sendBack, and gatherWakeAt survives restart', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'board-wake-gather-'))
  try {
    const crew1 = new Crew({ stateDir: dir }), board1 = new Board(crew1)
    crew1.addRunner({ id: 'fake', bin: 'sh', argv: ['-c', 'echo ok', '{prompt}'] })
    crew1.setTeam([{ name: 'Boss', cli: 'fake' }, { name: 'W1', cli: 'fake', reportsTo: 'Boss' }])
    const blocked = board1.create({ title: 'blocked task', assignee: 'W1', by: 'Boss' })
    await until(() => blocked.runs.length === 1 && !working(crew1, blocked), 'first run ends')
    board1.update(blocked.id, { by: 'Boss', status: 'blocked', note: 'hold' })
    board1.wake(blocked)
    await pause(100)
    assert.equal(blocked.runs.length, 1, 'plain wake does not start a blocked task')
    const gathered = board1.create({ title: 'gathered parent', assignee: 'Boss', by: 'you' })
    await until(() => gathered.runs.length === 1 && !working(crew1, gathered), 'parent initial run ends')
    gathered.status = 'in_progress'
    gathered.gatherWakeAt = Date.now() - 500 // expired during restart
    board1.saveNow()
    board1.stop(); crew1.stopAll(); await quiet(crew1)

    const crew2 = new Crew({ stateDir: dir }), board2 = new Board(crew2)
    crew2.addRunner({ id: 'fake', bin: 'sh', argv: ['-c', 'echo gathered-woke', '{prompt}'] })
    board2.start()
    const reloaded = board2.get(gathered.id)
    await until(() => reloaded.runs.length === 2 && !working(crew2, reloaded), 'expired gatherWakeAt wakes parent on start')
    assert.equal(reloaded.gatherWakeAt, undefined, 'gatherWakeAt cleared once fired')
    board2.stop(); crew2.stopAll(); await quiet(crew2)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

/** An agent on tool one whose runs go on until `go()`, with a session kept on an earlier task. */
const switchSetup = () => {
  const dir = mkdtempSync(join(tmpdir(), 'board-switch-')), crew = new Crew({ stateDir: dir }), board = new Board(crew)
  for (const id of ['one', 'two']) crew.addRunner({ id, bin: 'sh', argv: ['-c', `while [ ! -e "${dir}/go" ]; do sleep 0.05; done; echo report`, '{prompt}'] })
  crew.setTeam([{ name: 'Mover', cli: 'one', model: 'old', extraArgs: ['--one'] }])
  const kept = board.create({ title: 'earlier work', by: 'you' })
  kept.sessions = { Mover: 'old-session', Other: 'stays' }; kept.sessionTools = { Mover: 'one', Other: 'one' }
  return { dir, crew, board, kept, go: () => writeFileSync(join(dir, 'go'), ''), done: async () => { board.stop(); crew.stopAll(); await quiet(crew); rmSync(dir, { recursive: true, force: true }) } }
}

await regression('an idle agent switches at once: old sessions go, and old flags go only with the old tool', async () => {
  const { crew, board, kept, done } = switchSetup()
  try {
    const got = board.switchAgent('mover', { cli: 'one', model: 'new' })
    assert.equal(got.applied, true)
    assert.deepEqual([got.agent.cli, got.agent.model, got.agent.extraArgs, got.agent.pendingSwitch], ['one', 'new', ['--one'], undefined])
    assert.deepEqual([kept.sessions, kept.sessionTools], [{ Other: 'stays' }, { Other: 'one' }])
    kept.sessions.Mover = 'new-session'; kept.sessionTools.Mover = 'one'
    board.switchAgent('Mover', { cli: 'one', model: 'new', extraArgs: ['--fresh'] })
    assert.equal(kept.sessions.Mover, 'new-session', 'other flags alone leave the conversation')
    board.switchAgent('Mover', { cli: 'two', model: 'new', extraArgs: ['--fresh'] })
    assert.deepEqual([crew.member('Mover').cli, crew.member('Mover').extraArgs], ['two', undefined])
    assert.equal(kept.sessions.Mover, undefined)
  } finally { await done() }
})

await regression('a busy agent switches when its run ends, before its next run starts, and the last request counts', async () => {
  const { crew, board, kept, go, done } = switchSetup()
  try {
    const task = board.create({ title: 'long work', assignee: 'Mover', by: 'you' }), first = crew.get(task.activeRun)
    first.sessionId = 'held-on-one'
    assert.equal(board.switchAgent('Mover', { cli: 'one', model: 'middle' }).pending, true)
    assert.equal(board.switchAgent('Mover', { cli: 'two', model: 'new' }).pending, true)
    const member = crew.member('Mover')
    assert.deepEqual([member.cli, member.model, member.extraArgs], ['one', 'old', ['--one']])
    assert.deepEqual(member.pendingSwitch, { cli: 'two', model: 'new' })
    assert.equal(first.status, 'running'); assert.equal(kept.sessions.Mover, 'old-session')
    board.comment(task.id, { by: 'you', text: 'one more thing' })
    let atStart
    const start = crew.start.bind(crew)
    crew.start = (request, from) => { atStart = { ...crew.member('Mover') }; assert.equal(request.resume, undefined); return start(request, from) }
    go()
    await until(() => task.runs.length === 2, 'the next run'); await quiet(crew)
    assert.equal(first.status, 'done', 'the run it was in was not killed')
    assert.deepEqual([atStart.cli, atStart.model, atStart.extraArgs, 'pendingSwitch' in atStart], ['two', 'new', undefined, false])
    assert.deepEqual([crew.get(task.runs[1]).cli, crew.get(task.runs[1]).model], ['two', 'new'])
    assert.equal(kept.sessions.Mover, undefined)
  } finally { await done() }
})

await regression('a switch also follows a run without a task, a helper counts as work, and a switch left over is done before the next start', async () => {
  const { dir, crew, board, go, done } = switchSetup()
  try {
    const own = crew.start({ as: 'Mover', prompt: 'x', cwd: dir }, { kind: 'session', id: 's' })
    const helper = crew.start({ command: 'sleep 30', name: 'helper', cwd: dir }, { kind: 'worker', id: own.id })
    board.switchAgent('Mover', { cli: 'two', model: 'new' })
    go(); await until(() => own.status !== 'running', 'its own run to end')
    assert.equal(crew.member('Mover').cli, 'one', 'its helper is still at work')
    crew.stop(helper.id); await quiet(crew)
    assert.equal(crew.member('Mover').cli, 'two'); assert.equal(crew.member('Mover').pendingSwitch, undefined)
    crew.member('Mover').pendingSwitch = { cli: 'one', model: 'back' } // as a restart in the middle of a run leaves it
    const task = board.create({ title: 'next', assignee: 'Mover', by: 'you' })
    assert.deepEqual([crew.get(task.runs[0]).cli, crew.get(task.runs[0]).model], ['one', 'back'])
  } finally { await done() }
})

await regression('an agent with two runs going switches only when the last one ends, and keeps no session of either', async () => {
  const { dir, crew, board, kept, done } = switchSetup()
  try {
    crew.addRunner({ id: 'one', bin: 'sh', argv: ['-c', `while [ ! -e "${dir}/$CREW_TASK_ID" ]; do sleep 0.05; done; echo report`, '{prompt}'] })
    const tasks = ['first', 'second'].map(title => board.create({ title, assignee: 'Mover', by: 'you' })), runs = tasks.map(task => crew.get(task.activeRun))
    runs.forEach((run, index) => { run.sessionId = `old-${index}` })
    const to = { cli: 'one', model: 'new' } // the same tool: only the model tells the old sessions apart
    assert.equal(board.switchAgent('Mover', to).pending, true)
    const end = async index => { writeFileSync(join(dir, tasks[index].id), ''); await until(() => runs[index].status !== 'running', `run ${index} to end`) }
    await end(0)
    const member = crew.member('Mover')
    assert.equal(runs[1].status, 'running')
    assert.deepEqual([member.cli, member.model, member.extraArgs, member.pendingSwitch], ['one', 'old', ['--one'], to])
    assert.equal(tasks[0].sessions.Mover, 'old-0', 'nothing is forgotten before the switch')
    await end(1)
    assert.deepEqual([member.cli, member.model, member.pendingSwitch], ['one', 'new', undefined])
    for (const task of [...tasks, kept]) assert.deepEqual([task.sessions.Mover, task.sessionTools?.Mover], [undefined, undefined], `${task.id} starts afresh`)
    board.comment(tasks[1].id, { by: 'you', text: 'carry on' })
    assert.equal(crew.get(tasks[1].runs[1]).model, 'new')
  } finally { await done() }
})

await regression('switchTool moves the agents on a tool and the agents named: idle ones at once, running ones after their run, the rest skipped', async () => {
  const { dir, crew, board, kept, go, done } = switchSetup()
  try {
    crew.setTeam([{ name: 'Mover', cli: 'one', model: 'old', extraArgs: ['--one'] }, { name: 'Idle', cli: 'one', model: 'old' }, { name: 'There', cli: 'two', model: 'new' }, { name: 'Named', cli: 'two', model: 'old', extraArgs: ['--kept'] }, { name: 'NoTool' }])
    kept.sessions.Idle = 'idle-session'; kept.sessionTools.Idle = 'one'
    const task = board.create({ title: 'long work', assignee: 'Mover', by: 'you' }), run = crew.get(task.activeRun)
    const to = { cli: 'two', model: 'new' }, ask = { fromCli: 'ONE', names: ['named', 'Ghost', 'There', 'Named', 'idle', 'ghost'], to }
    const plan = { switched: ['Named', 'Idle'], pending: ['Mover'], skipped: [{ agent: 'Ghost', reason: 'No agent called Ghost' }, { agent: 'There', reason: 'Already on two new' }] }
    const teamFile = () => readFileSync(join(dir, 'team.json'), 'utf8'), team = JSON.stringify(crew.team), file = teamFile(), sessions = JSON.stringify(kept.sessions)
    let saves = 0
    const saveNow = crew.saveNow.bind(crew)
    crew.saveNow = () => { saves++; return saveNow() }

    assert.deepEqual(board.switchTool({ ...ask, dryRun: true }), { ...plan, dryRun: true })
    assert.equal(JSON.stringify(crew.team), team, 'a dry run changes no agent'); assert.equal(teamFile(), file); assert.equal(saves, 0, 'and saves nothing')
    assert.equal(JSON.stringify(kept.sessions), sessions, 'and forgets no session')
    assert.deepEqual(board.switchTool({ fromCli: 'nothing-on-this', to, dryRun: true }), { switched: [], pending: [], skipped: [], dryRun: true })
    assert.deepEqual(board.switchTool({ fromCli: '', names: [], to }), { switched: [], pending: [], skipped: [] }, 'no tool named is not the agents without a tool')

    assert.deepEqual(board.switchTool(ask), plan)
    const at = name => { const member = crew.member(name); return [member.cli, member.model, member.extraArgs, member.pendingSwitch] }
    assert.deepEqual(at('Idle'), ['two', 'new', undefined, undefined]); assert.deepEqual(at('Named'), ['two', 'new', ['--kept'], undefined], 'flags not given stay on the same tool')
    assert.deepEqual(at('Mover'), ['one', 'old', ['--one'], to]); assert.deepEqual(at('There'), ['two', 'new', undefined, undefined])
    assert.notEqual(crew.member('Mover').pendingSwitch, to, 'each waiting agent has its own note')
    assert.deepEqual(JSON.parse(teamFile()).find(entry => entry.name === 'Mover').pendingSwitch, to, 'the waiting switch is saved')
    assert.equal(run.status, 'running'); assert.equal(kept.sessions.Mover, 'old-session', 'nothing of a running agent is forgotten yet')
    assert.equal(kept.sessions.Idle, undefined, 'a switched agent starts afresh'); assert.equal(kept.sessions.Other, 'stays')

    assert.deepEqual(board.switchTool({ names: ['Named'], to: { ...to, extraArgs: ['--kept'] }, dryRun: true }).skipped, [{ agent: 'Named', reason: 'Already on two new' }])
    assert.deepEqual(board.switchTool({ names: ['Named'], to: { ...to, extraArgs: [] }, dryRun: true }).switched, ['Named'], 'other flags are another setting')
    assert.deepEqual(board.switchTool({ names: ['Mover'], to: { cli: 'one', model: 'old', extraArgs: ['--one'] }, dryRun: true }).pending, ['Mover'], 'a waiting switch can be replaced by what the agent is on')
    assert.deepEqual(board.switchTool({ fromCli: 'one', to }), { switched: [], pending: ['Mover'], skipped: [] })
    go(); await quiet(crew)
    assert.equal(run.status, 'done', 'the run it was in was not killed')
    assert.deepEqual(at('Mover'), ['two', 'new', undefined, undefined]); assert.equal(kept.sessions.Mover, undefined)
    assert.deepEqual(board.switchTool({ fromCli: 'two', names: ['NoTool'], to }), { switched: ['NoTool'], pending: [], skipped: ['Mover', 'Idle', 'There', 'Named'].map(agent => ({ agent, reason: 'Already on two new' })) })
  } finally { await done() }
})

await regression('toolLimits lists the usage limits of the last two hours by tool, from memory only', async () => {
  const { crew, board, done } = switchSetup()
  try {
    assert.deepEqual(board.toolLimits(), {})
    const ago = minutes => new Date(Date.now() - minutes * 60000).toISOString(), recent = ago(5)
    const add = (id, cli, endedAt, text, status = 'failed') => { crew.workers.set(id, { id, name: id, cli, status, startedAt: endedAt, endedAt, parent: {} }); if (text) crew.events.set(id, [{ n: 1, kind: 'error', text }]) }
    add('a', 'claude', recent, 'usage limit reached'); add('b', 'claude', ago(100), '429 Too Many Requests')
    add('c', 'kimi', ago(121), 'usage limit reached'); add('d', 'grok', recent, 'Error: 401 Unauthorized'); add('e', 'codex', recent, 'usage limit reached', 'done')
    add('f', 'agy', recent) // nothing of it in memory: its log is not opened
    crew.eventsOf = () => assert.fail('no log is read')
    const limits = board.toolLimits()
    assert.deepEqual(Object.keys(limits), ['claude'])
    assert.equal(limits.claude.count, 2); assert.equal(limits.claude.at, recent); assert.match(limits.claude.message, /usage limit/)
    delete crew.eventsOf
    crew.workers.clear(); crew.addRunner({ id: 'spent', bin: 'sh', argv: ['-c', 'echo "usage limit reached" >&2; exit 1', '{prompt}'] })
    crew.start({ cli: 'spent', prompt: 'x' }, { kind: 'session', id: 's' }); await quiet(crew)
    crew.events.clear() // a finished run's activity is dropped after ten minutes
    assert.equal(board.toolLimits().spent.count, 1, 'the limit is still known then')
  } finally { await done() }
})

const TOO_LONG = "Making this task's own copy of the project took too long and was stopped. Nothing half-made was left behind. Comment on the task to let it try again."
/** Puts a git on PATH that starts making a copy and then hangs, with a helper of its own; any other git command is the real one. */
const hangingGit = () => {
  const dir = mkdtempSync(join(tmpdir(), 'board-git-')), path = process.env.PATH, pids = join(dir, 'pids')
  const real = execFileSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim()
  writeFileSync(join(dir, 'git'), `#!/bin/sh
case " $* " in *" clone "*) for last; do :; done; mkdir -p "$last"; sleep 60 & echo "$$ $!" >> "${pids}"; wait;; *) exec "${real}" "$@";; esac
`, { mode: 0o755 })
  process.env.PATH = `${dir}:${path}`
  const started = () => existsSync(pids) ? readFileSync(pids, 'utf8').trim().split(/\s+/).map(Number) : []
  const alive = pid => { try { process.kill(pid, 0); return true } catch { return false } }
  return { started, running: () => started().filter(alive), restore: () => { process.env.PATH = path }, done: () => { process.env.PATH = path; for (const pid of started().filter(alive)) process.kill(pid, 'SIGKILL'); rmSync(dir, { recursive: true, force: true }) } }
}

await regression('a background copy that hangs is stopped at its deadline, says so plainly and leaves nothing behind', async () => {
  const { makeCopyLater } = await import('../lib/workspace.js')
  const { repo } = newRepo(), copies = mkdtempSync(join(tmpdir(), 'board-copies-')), git = hangingGit()
  try {
    await assert.rejects(makeCopyLater({ repo, dir: join(copies, 'T-1'), branch: 'collective/test/T-1', timeoutMs: 600 }), error => { assert.equal(error.message, TOO_LONG); return true })
    assert.equal(git.started().length, 2, 'the git that hangs was really started')
    await until(() => !git.running().length, 'the git that hung, and its helper, to be gone')
    assert.deepEqual(readdirSync(copies), [], 'no half-made folder is left')
  } finally { git.done(); rmSync(copies, { recursive: true, force: true }) }
})

await regression('a small repository is still copied in the background with the usual deadline, and other failures keep their message', async () => {
  const { makeCopyLater } = await import('../lib/workspace.js')
  const { repo, git } = newRepo(), copies = mkdtempSync(join(tmpdir(), 'board-copies-'))
  try {
    const dir = join(copies, 'T-1'), copy = await makeCopyLater({ repo, dir, branch: 'collective/test/T-1' })
    assert.deepEqual(copy, { dir, branch: 'collective/test/T-1', base: git('rev-parse', 'HEAD') })
    assert.equal(readFileSync(join(dir, 'a.txt'), 'utf8'), 'one\n')
    await assert.rejects(makeCopyLater({ repo, dir: join(copies, 'T-2'), branch: 'not a branch' }), /^Error: Could not make a separate copy of the project: .*not a branch/)
    assert.deepEqual(readdirSync(copies), ['T-1'])
  } finally { rmSync(copies, { recursive: true, force: true }) }
})

await regression('copyTimeoutMinutes is honoured: a copy that hangs marks its task stuck, and a comment tries again in the background', async () => {
  const before = process.env.COLLECTIVE_BIG_REPO_BYTES
  process.env.COLLECTIVE_BIG_REPO_BYTES = '-1' // every project counts as big here
  const { repo } = newRepo(), { crew, board } = make(), git = hangingGit()
  try {
    board.settings.copyTimeoutMinutes = 0.01
    const project = board.saveProject({ name: 'p', cwd: repo, isolate: true })
    const task = board.create({ title: 'top', assignee: 'W1', by: 'you', project: project.id })
    assert.match(task.waiting, /copy of the project is being made/)
    await until(() => !board.making.has(task.id), 'the copy to be given up')
    assert.equal(task.status, 'blocked'); assert.equal(task.waiting, undefined); assert.equal(task.copyFailed, TOO_LONG)
    assert.ok(task.thread.at(-1).text.endsWith(`It could not start. ${TOO_LONG}`), task.thread.at(-1).text)
    assert.equal(git.started().length, 2, 'the copy was not tried a second time the usual way')
    assert.deepEqual([task.copy, task.runs.length], [undefined, 0])
    git.restore(); delete board.settings.copyTimeoutMinutes
    board.comment(task.id, { by: 'you', text: 'try again' })
    assert.ok(board.making.has(task.id), 'the new try is made in the background too')
    await until(() => task.status === 'in_review', 'the task to run after the comment')
    assert.equal(task.copyFailed, undefined); assert.ok(existsSync(task.copy.dir))
  } finally {
    git.done(); board.stop(); crew.stopAll(); await quiet(crew)
    if (before === undefined) delete process.env.COLLECTIVE_BIG_REPO_BYTES; else process.env.COLLECTIVE_BIG_REPO_BYTES = before
  }
})

/** Every project counts as big while `body` runs, so its first copy is made in the background. */
const bigRepos = async body => {
  const before = process.env.COLLECTIVE_BIG_REPO_BYTES
  process.env.COLLECTIVE_BIG_REPO_BYTES = '-1'
  try { await body() } finally { if (before === undefined) delete process.env.COLLECTIVE_BIG_REPO_BYTES; else process.env.COLLECTIVE_BIG_REPO_BYTES = before }
}

await regression('Wave 11: a background copy that is aborted stops its git, helpers and all, and leaves nothing half-made; a finished copy stays', async () => {
  const { makeCopyLater } = await import('../lib/workspace.js')
  const { repo, git: inRepo } = newRepo(), copies = mkdtempSync(join(tmpdir(), 'board-copies-')), git = hangingGit()
  try {
    const stop = new AbortController()
    const copy = makeCopyLater({ repo, dir: join(copies, 'T-1'), branch: 'collective/test/T-1', signal: stop.signal })
    const ended = copy.then(() => undefined, error => error)
    await until(() => git.started().length === 2, 'the git that hangs to be started')
    assert.equal(readdirSync(copies).length, 1, 'the half-made folder is there while the copy is being made')
    assert.match(readdirSync(copies)[0], /^T-1\.making\.\d+\.\d+$/)
    stop.abort()
    const error = await ended
    assert.equal(error?.aborted, true, 'the copy says it was aborted')
    assert.notEqual(error.message, TOO_LONG); assert.doesNotMatch(error.message, /Could not make a separate copy/)
    await until(() => !git.running().length, 'the git that was aborted, and its helper, to be gone')
    assert.deepEqual(readdirSync(copies), [], 'no half-made folder is left')
    // aborted before it starts: no git is run and nothing is made
    await assert.rejects(makeCopyLater({ repo, dir: join(copies, 'T-2'), branch: 'collective/test/T-2', signal: stop.signal }), error => error.aborted === true)
    assert.equal(git.started().length, 2); assert.deepEqual(readdirSync(copies), [])
    // a copy that is whole is not taken away by a late abort, and the promise is the same as without a signal
    git.restore()
    const late = new AbortController(), dir = join(copies, 'T-3')
    const made = await makeCopyLater({ repo, dir, branch: 'collective/test/T-3', signal: late.signal })
    late.abort()
    assert.deepEqual(made, { dir, branch: 'collective/test/T-3', base: inRepo('rev-parse', 'HEAD') })
    assert.deepEqual(readdirSync(copies), ['T-3']); assert.equal(readFileSync(join(dir, 'a.txt'), 'utf8'), 'one\n')
  } finally { git.done(); rmSync(copies, { recursive: true, force: true }) }
})

await regression('Wave 11: an abort does not replace the deadline: a copy that hangs past it still says it took too long', async () => {
  const { makeCopyLater } = await import('../lib/workspace.js')
  const { repo } = newRepo(), copies = mkdtempSync(join(tmpdir(), 'board-copies-')), git = hangingGit()
  try {
    const stop = new AbortController()
    await assert.rejects(makeCopyLater({ repo, dir: join(copies, 'T-1'), branch: 'collective/test/T-1', timeoutMs: 600, signal: stop.signal }), error => { assert.equal(error.message, TOO_LONG); assert.equal(error.aborted, undefined); return true })
    await until(() => !git.running().length, 'the git that hung to be gone')
    assert.deepEqual(readdirSync(copies), [])
  } finally { git.done(); rmSync(copies, { recursive: true, force: true }) }
})

await regression('Wave 11: board.stop() aborts a background copy that is being made and leaves no half-made folder', () => bigRepos(async () => {
  const { repo } = newRepo(), { crew, board, dir } = make(), git = hangingGit()
  try {
    const project = board.saveProject({ name: 'p', cwd: repo, isolate: true })
    const task = board.create({ title: 'top', assignee: 'W1', by: 'you', project: project.id })
    const waiting = board.create({ title: 'behind it', assignee: 'W2', by: 'you', project: project.id })
    await until(() => git.started().length === 2, 'the git that hangs to be started')
    assert.ok(readdirSync(join(dir, 'copies')).some(name => /\.making\./.test(name)), 'the half-made folder is there')
    board.stop()
    await until(() => !board.making.size, 'both copies to be given up')
    await until(() => !git.running().length, 'the git that was aborted, and its helper, to be gone')
    assert.deepEqual(readdirSync(join(dir, 'copies')), [], 'no half-made folder is left')
    assert.equal(git.started().length, 2, 'the copy waiting its turn was never started')
    assert.equal(board.copying.size, 0)
    for (const one of [task, waiting]) assert.deepEqual([one.status, one.copy, one.copyFailed, one.runs.length], ['todo', undefined, undefined, 0], 'a stopped board marks nothing stuck')
  } finally { git.done(); board.stop(); crew.stopAll(); await quiet(crew) }
}))

await regression('Wave 11: cancelling a task aborts its background copy without marking it stuck; a copy already in place is written on the task', () => bigRepos(async () => {
  const { repo } = newRepo(), { crew, board, dir } = make(), git = hangingGit()
  try {
    const project = board.saveProject({ name: 'p', cwd: repo, isolate: true })
    const task = board.create({ title: 'top', assignee: 'W1', by: 'you', project: project.id })
    await until(() => git.started().length === 2, 'the git that hangs to be started')
    board.update(task.id, { by: 'you', status: 'cancelled' })
    await until(() => !board.making.has(task.id), 'the copy to be given up')
    await until(() => !git.running().length, 'the git that was aborted, and its helper, to be gone')
    assert.deepEqual(readdirSync(join(dir, 'copies')), [], 'no half-made folder is left')
    assert.deepEqual([task.status, task.copy, task.copyFailed, task.waiting], ['cancelled', undefined, undefined, undefined])
    assert.ok(!task.thread.some(entry => /could not/i.test(entry.text)), 'an abort the board caused is not reported as a copy that could not be made')
    // cancelled, then taken up again by a person before the copy had been given up: it is made afresh, not left waiting for ever
    const again = board.create({ title: 'again', assignee: 'W1', by: 'you', project: project.id })
    await until(() => git.started().length === 4, 'the second git that hangs to be started')
    board.update(again.id, { by: 'you', status: 'cancelled' }); git.restore(); board.update(again.id, { by: 'you', status: 'todo' })
    await until(() => again.status === 'in_review', 'the task taken up again to run in a fresh copy'); await quiet(crew)
    assert.ok(existsSync(again.copy.dir)); assert.equal(again.copyFailed, undefined)
    assert.deepEqual(readdirSync(join(dir, 'copies')), [again.id])
    // the copy was whole before the cancel was applied: nothing is aborted, and the folder is not left untracked
    const whole = board.create({ title: 'whole', assignee: 'W1', by: 'you', project: project.id })
    board.making.get(whole.id).then(() => board.update(whole.id, { by: 'you', status: 'cancelled' }))
    await until(() => whole.status === 'cancelled' && !board.making.has(whole.id), 'the copy to finish and the task to be cancelled')
    assert.equal(whole.copy?.dir, join(dir, 'copies', whole.id)); assert.ok(existsSync(join(whole.copy.dir, 'a.txt')), 'the finished copy is left in place')
    assert.deepEqual([whole.copy.into, whole.copy.work, whole.runs.length], [repo, whole.copy.dir, 0])
  } finally { git.done(); board.stop(); crew.stopAll(); await quiet(crew) }
}))

await regression('Wave 11: a background copy that finishes after its task was blocked or stopped by the owner is still written on the task', () => bigRepos(async () => {
  const { repo, git } = newRepo(), { crew, board, dir } = make()
  try {
    const project = board.saveProject({ name: 'p', cwd: repo, isolate: true })
    const blocked = board.create({ title: 'blocked meanwhile', assignee: 'W1', by: 'you', project: project.id })
    const held = board.create({ title: 'stopped meanwhile', assignee: 'W2', by: 'you', project: project.id })
    board.update(blocked.id, { by: 'you', status: 'blocked' })
    board.holdForOwner(held, 'stopped by you. Comment on the task to let it carry on.')
    assert.ok(board.making.has(blocked.id) && board.making.has(held.id), 'neither copy is given up: only a cancel does that')
    await until(() => !board.making.size, 'both copies to be made')
    for (const task of [blocked, held]) {
      assert.deepEqual(task.copy, { dir: join(dir, 'copies', task.id), branch: `collective/${dir.split('/').at(-1)}/${task.id}`, base: git('rev-parse', 'HEAD'), into: repo, inside: undefined, work: join(dir, 'copies', task.id) })
      assert.ok(existsSync(join(task.copy.dir, 'a.txt')), 'the copy is whole')
      assert.deepEqual([task.status, task.waiting, task.runs.length], [task === blocked ? 'blocked' : 'todo', undefined, 0], 'and the task stays as it was left, no longer said to be waiting for its copy')
      assert.equal(task.thread.filter(entry => /works in its own copy/.test(entry.text)).length, 1)
    }
    assert.equal(held.stoppedByOwner, true)
    assert.ok(!readdirSync(join(dir, 'copies')).some(name => /\.making/.test(name)))
    // a person's word takes the task up again in the copy it already has
    board.comment(blocked.id, { by: 'you', text: 'carry on' })
    await until(() => blocked.status === 'in_review', 'the task to run in the copy made while it was blocked'); await quiet(crew)
    assert.equal(blocked.thread.filter(entry => /works in its own copy/.test(entry.text)).length, 1)
  } finally { board.stop(); crew.stopAll(); await quiet(crew) }
}))

await regression("Wave 11: a repository's size is remembered for one minute, then read again", async () => {
  const { historySize } = await import('../lib/workspace.js')
  const { repo, git } = newRepo(), clock = Date.now
  git('gc', '-q') // packed, as a project with history is
  let now = clock()
  Date.now = () => now
  try {
    const first = historySize(repo)
    assert.ok(first > 0, 'the packed history is counted')
    writeFileSync(join(repo, '.git', 'objects', 'pack', 'grown.pack'), Buffer.alloc(4096))
    now += 59_000
    assert.equal(historySize(repo), first, 'inside the minute the pack folder is not read again')
    now += 2_000
    assert.equal(historySize(repo), first + 4096, 'after the minute it is')
    writeFileSync(join(repo, '.git', 'objects', 'pack', 'more.pack'), Buffer.alloc(100))
    now += 59_000
    assert.equal(historySize(repo), first + 4096, 'and that reading is remembered for a minute in its turn')
  } finally { Date.now = clock; rmSync(repo, { recursive: true, force: true }) }
})

await regression('recentStats counts the runs that ended lately, in all and by tool, from memory only', async () => {
  const { dir, crew, board, done } = switchSetup()
  try {
    const none = { runs: 0, done: 0, failed: 0, stopped: 0, costUsd: 0, byReason: {} }
    assert.deepEqual(board.recentStats(), { windowMs: 86400000, ...none, byTool: {} })
    const ago = hours => new Date(Date.now() - hours * 3600000).toISOString()
    const add = (id, cli, status, endedAt) => crew.workers.set(id, { id, name: id, cli, status, startedAt: ago(30), endedAt, parent: {} })
    add('a', 'claude', 'done', ago(0.5)); add('b', 'claude', 'failed', ago(5)); add('c', 'kimi', 'stopped', ago(23)); add('d', undefined, 'lost', ago(2))
    add('e', 'claude', 'done', ago(25)); add('f', 'grok', 'running'); add('g', 'grok', 'running', ago(1)); add('h', 'grok', 'done'); add('i', 'grok', 'done', 'no time')
    const files = () => readdirSync(dir, { recursive: true }).sort()
    board.saveNow(); crew.saveNow()
    const before = files(), save = board.save, crewSave = crew.save
    board.save = crew.save = () => assert.fail('nothing is saved')
    assert.deepEqual(board.recentStats(), { windowMs: 86400000, runs: 4, done: 1, failed: 1, stopped: 1, costUsd: 0, byReason: { other: 1 }, byTool: {
      claude: { runs: 2, done: 1, failed: 1, stopped: 0, costUsd: 0, byReason: { other: 1 } }, kimi: { ...none, runs: 1, stopped: 1 }, '(none)': { ...none, runs: 1 } } })
    const hour = { windowMs: 3600000, ...none, runs: 1, done: 1, byTool: { claude: { ...none, runs: 1, done: 1 } } }, day = board.recentStats()
    assert.deepEqual(board.recentStats(1), hour, 'the window is given in hours')
    // a number is held within an hour and a week and is not rounded; anything that is not a finite number is the last day
    for (const low of [0, -5, 0.2, 1 / 3600000]) assert.deepEqual(board.recentStats(low), hour, `${low} hours is one hour`)
    assert.equal(board.recentStats(1.5).windowMs, 5400000); assert.equal(board.recentStats(24.5).runs, 4); assert.equal(board.recentStats(25.5).runs, 5, 'an hour and a half more takes in the run of 25 hours ago')
    const week = board.recentStats(168)
    assert.equal(week.windowMs, 604800000); assert.equal(week.runs, 5); assert.equal(week.byTool.claude.done, 2)
    for (const high of [169, 200, 1e9, Number.MAX_VALUE]) assert.deepEqual(board.recentStats(high), week, `${high} hours is a week`)
    for (const not of [Infinity, -Infinity, NaN, null, '1', '168', true, {}, [], 86400000n]) assert.deepEqual(board.recentStats(not), day, `${typeof not} ${String(not)} is the last day`)
    assert.deepEqual(board.recentStats(undefined), day)
    board.save = save; crew.save = crewSave
    assert.deepEqual(files(), before, 'no file is written')
    crew.workers.clear()
  } finally { await done() }
})

await regression('recentStats adds up what the last day cost and why its failed runs failed, in all and by tool, from memory only', async () => {
  const { dir, crew, board, done } = switchSetup()
  try {
    const ago = hours => new Date(Date.now() - hours * 3600000).toISOString()
    const add = (id, cli, status, more = {}) => crew.workers.set(id, { id, name: id, cli, status, startedAt: ago(30), endedAt: ago(2), parent: {}, ...more })
    add('l1', 'claude', 'failed', { failedWhy: 'limit', costUsd: 0.5 }); add('l2', 'claude', 'failed', { failedWhy: 'limit' })
    add('s1', 'claude', 'failed', { failedWhy: 'sign-in' }); add('s2', 'claude', 'failed', { failedWhy: 'session', costUsd: 0.25 })
    add('o1', 'claude', 'failed'); add('o2', 'claude', 'failed', { failedWhy: '' }); add('o3', 'codex', 'failed', { failedWhy: 42, costUsd: 'much' })
    add('d1', 'codex', 'done', { costUsd: 0.1, failedWhy: 'limit' }); add('d2', 'codex', 'stopped', { costUsd: 0.2, failedWhy: 'session' }) // 0.30000000000000004
    add('g1', 'gemini', 'done', { costUsd: 1.23456 })
    for (const id of ['k1', 'k2', 'k3']) add(id, 'kimi', 'done', { costUsd: 0.00004 }) // each alone rounds to nothing; together they do not
    add('n1', 'kimi', 'done', { costUsd: NaN }); add('n2', 'kimi', 'lost', { costUsd: Infinity, failedWhy: 'limit' }); add('n3', undefined, 'done', { costUsd: null })
    add('x1', 'claude', 'failed', { failedWhy: 'limit', costUsd: 5, endedAt: ago(25) }); add('x2', 'grok', 'done', { costUsd: 7, endedAt: ago(25) })
    add('x3', 'claude', 'running', { failedWhy: 'limit', costUsd: 9 }); add('x4', 'claude', 'failed', { failedWhy: 'limit', costUsd: 3, endedAt: undefined })
    const files = () => readdirSync(dir, { recursive: true }).sort()
    board.saveNow(); crew.saveNow()
    const before = files(), save = board.save, crewSave = crew.save, events = crew.events.get
    board.save = crew.save = () => assert.fail('nothing is saved')
    crew.events.get = () => assert.fail('no log is read')
    let stats
    try { stats = board.recentStats() } finally { board.save = save; crew.save = crewSave; crew.events.get = events }
    assert.deepEqual(stats, { windowMs: 86400000, runs: 16, done: 7, failed: 7, stopped: 1, costUsd: 2.2847, byReason: { limit: 2, 'sign-in': 1, session: 1, other: 3 }, byTool: {
      claude: { runs: 6, done: 0, failed: 6, stopped: 0, costUsd: 0.75, byReason: { limit: 2, 'sign-in': 1, session: 1, other: 2 } },
      codex: { runs: 3, done: 1, failed: 1, stopped: 1, costUsd: 0.3, byReason: { other: 1 } },
      gemini: { runs: 1, done: 1, failed: 0, stopped: 0, costUsd: 1.2346, byReason: {} },
      kimi: { runs: 5, done: 4, failed: 0, stopped: 0, costUsd: 0.0001, byReason: {} },
      '(none)': { runs: 1, done: 1, failed: 0, stopped: 0, costUsd: 0, byReason: {} } } })
    assert.equal(stats.byTool.grok, undefined, 'a run that ended before the window opens no bucket')
    for (const tool of Object.values(stats.byTool)) assert.equal(Object.values(tool.byReason).reduce((sum, n) => sum + n, 0), tool.failed, 'every failed run has exactly one reason')
    assert.notEqual(stats.byReason, stats.byTool.claude.byReason, 'each count is its own object')
    assert.deepEqual(files(), before, 'no file is written')
    assert.equal(crew.workers.get('l1').costUsd, 0.5); assert.equal(crew.workers.get('o1').failedWhy, undefined, 'and no run is changed')
    crew.workers.clear()
    // a time written another way is still read as a time, and the widest window is a week: one with no beginning is the last day
    const short = hours => ago(hours).replace(/\.\d{3}Z$/, '+00:00'), one = { runs: 1, done: 0, failed: 1, stopped: 0, costUsd: 0.5, byReason: { limit: 1 } }
    add('t1', 'claude', 'failed', { failedWhy: 'limit', costUsd: 0.5, endedAt: short(2) }); add('t2', 'claude', 'failed', { failedWhy: 'session', costUsd: 2, endedAt: short(30) })
    add('t3', 'claude', 'done', { costUsd: 4, endedAt: new Date(Date.now() - 30 * 3600000).toUTCString() }); add('t4', 'claude', 'done', { costUsd: 8, endedAt: ago(-1) }); add('t5', 'claude', 'done', { costUsd: 8, endedAt: short(-1) })
    assert.deepEqual(board.recentStats(), { windowMs: 86400000, ...one, byTool: { claude: one } }, 'neither the earlier ones nor one that ends in the future')
    const every = { runs: 3, done: 1, failed: 2, stopped: 0, costUsd: 6.5, byReason: { limit: 1, session: 1 } }
    assert.deepEqual(board.recentStats(168), { windowMs: 604800000, ...every, byTool: { claude: every } }, 'a week takes in the runs of 30 hours ago, and still not one that ends in the future')
    assert.deepEqual(board.recentStats(200), board.recentStats(168)); assert.deepEqual(board.recentStats(0), { windowMs: 3600000, runs: 0, done: 0, failed: 0, stopped: 0, costUsd: 0, byReason: {}, byTool: {} })
    assert.deepEqual(board.recentStats(Infinity), { windowMs: 86400000, ...one, byTool: { claude: one } })
    crew.workers.clear()
  } finally { await done() }
})

await regression('takeBackup writes a small snapshot without the logs of the tasks, and listBackups tells the same about it', async () => {
  const { dir, crew, board } = make()
  try {
    assert.deepEqual(board.listBackups(), [])
    const task = board.create({ title: 'kept', by: 'you' })
    board.comment(task.id, { by: 'you', text: 'a long story' }); board.escalationState(task)
    const made = await board.takeBackup(), file = join(dir, 'backups', made.filename), text = readFileSync(file, 'utf8'), saved = JSON.parse(text)
    assert.match(made.filename, /^board-\d{8}T\d{9}Z\.json$/)
    assert.deepEqual(made, { filename: made.filename, sizeBytes: statSync(file).size, createdAt: saved.takenAt })
    assert.equal(new Date(made.createdAt).toISOString(), made.createdAt); assert.equal(made.filename, `board-${made.createdAt.replace(/[-:.]/g, '')}.json`)
    assert.deepEqual(Object.keys(saved), ['takenAt', ...Object.keys(board.toSave())])
    assert.equal(saved.tasks.length, 1); assert.ok(!text.includes('a long story'))
    for (const key of ['thread', 'runs', 'escalation']) assert.ok(!(key in saved.tasks[0]), key)
    for (const key of ['id', 'title', 'status', 'assignee', 'createdAt', 'updatedAt']) assert.equal(saved.tasks[0][key], task[key], key)
    assert.ok(task.thread.length && task.runs, 'the board itself keeps everything')
    assert.deepEqual(board.listBackups(), [made]); assert.deepEqual(readdirSync(join(dir, 'backups')), [made.filename], 'no temporary file is left')
  } finally { board.stop(); crew.stopAll() }
})

await regression('only the newest five snapshots are kept, and nothing that is not a snapshot is ever removed', async () => {
  const { dir, crew, board } = make()
  try {
    const backups = join(dir, 'backups'), outside = mkdtempSync(join(tmpdir(), 'board-outside-')), old = 'board-20200101T000000000Z.json'
    mkdirSync(backups); board.saveNow(); crew.saveNow()
    const foreign = [join(backups, 'notes.txt'), join(backups, 'board-mine.json'), join(dir, old), join(outside, old)]
    for (const file of foreign) writeFileSync(file, 'mine')
    symlinkSync(join(outside, old), join(backups, old)); mkdirSync(join(backups, 'board-20200102T000000000Z.json'))
    const made = []
    for (let n = 0; n < 6; n++) made.push(await board.takeBackup())
    assert.equal(new Set(made.map(entry => entry.filename)).size, 6, 'two in the same moment have their own names')
    assert.deepEqual(board.listBackups(), made.slice(1).reverse())
    assert.equal(existsSync(join(backups, made[0].filename)), false)
    for (const file of foreign) assert.equal(readFileSync(file, 'utf8'), 'mine', file)
    assert.ok(lstatSync(join(backups, old)).isSymbolicLink()); assert.ok(existsSync(join(backups, 'board-20200102T000000000Z.json')))
    for (const name of ['board.json', 'workers.json']) assert.ok(existsSync(join(dir, name)), name)
    // the removing goes wrong: the new snapshot is there all the same
    const list = board.listBackups, said = []; let asked = 0
    board.listBackups = () => { if (asked++) throw new Error('disk trouble'); return list.call(board) }; crew.log = line => said.push(line)
    const last = await board.takeBackup(); delete board.listBackups
    assert.equal(board.listBackups()[0].filename, last.filename); assert.match(said.join(), /could not remove an old backup: Error: disk trouble/)
  } finally { board.stop(); crew.stopAll() }
})

/** Every file the board looks at or reads while `work` runs, as { call, path }. The built-in file calls are put back afterwards. */
const watchFiles = async work => {
  const fs = (await import('node:fs')).default, { syncBuiltinESMExports } = await import('node:module')
  const names = ['readFileSync', 'openSync', 'lstatSync', 'statSync', 'realpathSync', 'readlinkSync', 'readdirSync', 'existsSync'], real = Object.fromEntries(names.map(name => [name, fs[name]])), seen = []
  for (const name of names) fs[name] = (path, ...rest) => { seen.push({ call: name, path: String(path) }); return real[name](path, ...rest) }
  syncBuiltinESMExports()
  try { work() } finally { Object.assign(fs, real); syncBuiltinESMExports() }
  return seen
}

/** `work` with one built-in file call replaced, and put back afterwards. */
const withFs = async (name, replacement, work) => {
  const fs = (await import('node:fs')).default, { syncBuiltinESMExports } = await import('node:module'), real = fs[name]
  fs[name] = (...args) => replacement(real, ...args); syncBuiltinESMExports()
  try { return await work() } finally { fs[name] = real; syncBuiltinESMExports() }
}
const removeNow = rmSync // the real one, whatever a check puts in its place meanwhile
const snapshotName = n => `board-2020${String(1 + Math.floor(n / 28)).padStart(2, '0')}${String(1 + n % 28).padStart(2, '0')}T000000000Z.json`

await regression('a snapshot taken by the clock keeps the newest thirty, one taken by hand still five, and pruneBackups never keeps more than thirty', async () => {
  const { dir, crew, board } = make()
  try {
    const backups = join(dir, 'backups'), names = () => readdirSync(backups).filter(name => /^board-\d{8}T\d{9}Z\.json$/.test(name)).sort().reverse()
    mkdirSync(backups); writeFileSync(join(backups, 'notes.txt'), 'mine'); writeFileSync(join(backups, 'board-mine.json'), 'mine')
    const old = Array.from({ length: 40 }, (_, n) => snapshotName(n))
    for (const name of old) writeFileSync(join(backups, name), '{}')
    const said = []; crew.log = line => said.push(line)
    // no cap asked for above thirty is honoured
    assert.equal(board.pruneBackups(1000), 10); assert.deepEqual(names(), old.slice(10).reverse())
    assert.equal(board.pruneBackups(30), 0); assert.equal(board.pruneBackups(31), 0); assert.equal(board.pruneBackups(Number.MAX_SAFE_INTEGER), 0); assert.equal(names().length, 30)
    const first = await board.takeBackup({ auto: true })
    assert.deepEqual(names(), [first.filename, ...old.slice(11).reverse()], 'thirty with the new one, and the oldest went')
    for (let n = 0; n < 3; n++) await board.takeBackup({ auto: true })
    assert.equal(names().length, 30); assert.equal(board.listBackups().length, 30); assert.deepEqual(board.backupSummary().count, 30)
    assert.equal(board.pruneBackups(12), 18); assert.equal(names().length, 12)
    // anything that is not a whole number from one up is the five of a snapshot by hand
    const refill = () => { for (let n = 0; n < 9; n++) writeFileSync(join(backups, snapshotName(n)), '{}'); return names().length }
    for (const keep of [0, -1, 2.5, NaN, Infinity, '3', null, {}, undefined]) { assert.ok(refill() > 5); board.pruneBackups(keep); assert.equal(names().length, 5, String(keep)) }
    assert.equal(board.pruneBackups(1), 4); assert.equal(names().length, 1); assert.equal(board.pruneBackups(), 0)
    // by hand keeps five, as before, and only a plain `auto: true` is the clock's
    for (const options of [undefined, null, {}, { auto: false }, { auto: 'yes' }, { auto: 1 }]) { assert.ok(refill() > 5); const made = await board.takeBackup(options); assert.deepEqual(names().length, 5, JSON.stringify(options)); assert.equal(names()[0], made.filename) }
    const before = refill(), byClock = await board.takeBackup({ auto: true })
    assert.equal(names().length, before + 1, 'the clock\'s keeps what is under thirty'); assert.equal(names()[0], byClock.filename)
    for (const name of ['notes.txt', 'board-mine.json']) assert.equal(readFileSync(join(backups, name), 'utf8'), 'mine', name)
    assert.deepEqual(said, [])
  } finally { board.stop(); crew.stopAll() }
})

await regression('pruning passes over a snapshot that is already gone, says a real disk error and still removes the rest, and the new snapshot is made either way', async () => {
  const { dir, crew, board } = make()
  try {
    const backups = join(dir, 'backups'), old = Array.from({ length: 12 }, (_, n) => snapshotName(n)), said = []
    mkdirSync(backups); crew.log = line => said.push(line)
    const fill = () => { for (const name of old) writeFileSync(join(backups, name), '{}') }, left = () => readdirSync(backups).sort()
    // gone between the listing and the look at it, and gone between the look and the removing
    fill()
    const vanished = old[0], raced = old[1], asked = []; let looked = 0
    const made = await withFs('rmSync', (real, path, ...rest) => {
      asked.push(basename(String(path)))
      if (String(path) === join(backups, raced)) { real(path, ...rest); throw Object.assign(new Error('ENOENT: no such file or directory'), { code: 'ENOENT' }) }
      return real(path, ...rest)
    }, () => withFs('lstatSync', (real, path, ...rest) => { if (String(path) === join(backups, vanished) && !looked++) removeNow(path); return real(path, ...rest) }, () => board.takeBackup())) // removing looks at the file itself, so only the first look takes it away
    assert.deepEqual(left(), [...old.slice(-4), made.filename].sort(), 'the others were still removed'); assert.deepEqual(said, [], 'a file that is already gone is no trouble')
    assert.ok(asked.includes(raced) && !asked.includes(vanished)); assert.deepEqual(asked.filter(name => !old.includes(name)), [], 'only old snapshots were asked to go')
    assert.deepEqual(board.backupSummary(), { count: 5, newestAt: made.createdAt })
    // the disk refuses one: said once, with its reason, and the rest go
    fill()
    const stuck = old[3]
    const next = await withFs('rmSync', (real, path, ...rest) => { if (String(path) === join(backups, stuck)) throw Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' }); return real(path, ...rest) }, () => board.takeBackup())
    assert.deepEqual(left(), [stuck, old.at(-1), old.at(-2), old.at(-3), made.filename, next.filename].sort(), 'the one that could not go is the only one more')
    assert.equal(said.length, 1); assert.match(said[0], /^could not remove an old backup: Error: EACCES: permission denied$/)
    assert.deepEqual(board.backupSummary(), { count: 6, newestAt: next.createdAt }, 'and it is still counted, as it is still there')
    assert.equal(board.pruneBackups(), 1); assert.equal(existsSync(join(backups, stuck)), false)
    // every one of them gone before it is looked at: nothing is thrown and nothing is said
    fill(); said.length = 0
    const taken = new Set()
    assert.equal(await withFs('lstatSync', (real, path, ...rest) => { const name = basename(String(path)); if (old.includes(name) && !taken.has(name)) { taken.add(name); removeNow(path) } return real(path, ...rest) }, () => board.pruneBackups()), 0)
    assert.equal(taken.size, 9)
    assert.equal(board.backupSummary().count, 5); assert.equal(left().length, 5); assert.deepEqual(said, [])
    // one goes while the folder is being listed: it is not listed, and the listing does not fail
    fill()
    const listed = await withFs('statSync', (real, path, ...rest) => { if (String(path) === join(backups, old[5])) removeNow(path, { force: true }); return real(path, ...rest) }, () => board.listBackups())
    assert.equal(listed.some(entry => entry.filename === old[5]), false); assert.equal(listed.length, left().length); assert.equal(board.backupSummary().count, listed.length)
    // and the folder itself gone
    rmSync(backups, { recursive: true }); assert.equal(board.pruneBackups(), 0); assert.deepEqual(board.backupSummary(), { count: 0, newestAt: null }); assert.deepEqual(said, [])
    const again = await board.takeBackup({ auto: true }); assert.deepEqual(left(), [again.filename])
  } finally { board.stop(); crew.stopAll() }
})

await regression('pruning removes nothing but a plain snapshot file in the backup folder: no link, folder, other file, or name that leads out of it', async () => {
  const { dir, crew, board } = make()
  try {
    const backups = join(dir, 'backups'), outside = mkdtempSync(join(tmpdir(), 'board-outside-')), said = []
    mkdirSync(backups); board.saveNow(); crew.saveNow(); crew.log = line => said.push(line)
    const real = Array.from({ length: 8 }, (_, n) => snapshotName(n + 10)), link = snapshotName(0), folder = snapshotName(1), swapped = snapshotName(2), turned = snapshotName(3)
    for (const name of real) writeFileSync(join(backups, name), '{}')
    const foreign = [join(backups, 'notes.txt'), join(backups, 'board-mine.json'), join(backups, 'board-20200101T000000000Z.json.bak'), join(backups, 'board-20200101T000000000Z.json.tmp-async'), join(dir, link), join(outside, link), join(outside, swapped), join(backups, folder, 'inner.json')]
    mkdirSync(join(backups, folder))
    for (const file of foreign) writeFileSync(file, 'mine')
    symlinkSync(join(outside, link), join(backups, link))
    writeFileSync(join(backups, swapped), '{}'); writeFileSync(join(backups, turned), '{}')
    // the list is given names that are no snapshot of this folder, and two snapshots are replaced by a link and a folder after they are listed
    const list = board.listBackups
    const names = ['../board.json', '../workers.json', `../${link}`, join(outside, link), `${folder}/inner.json`, 'notes.txt', 'board-mine.json', 'board-20200101T000000000Z.json.bak', '.', '..', '', link, folder]
    board.listBackups = () => {
      const found = list.call(board)
      removeNow(join(backups, swapped)); symlinkSync(join(outside, swapped), join(backups, swapped)); removeNow(join(backups, turned)); mkdirSync(join(backups, turned)); writeFileSync(join(backups, turned, 'kept'), 'mine')
      return [...found, ...names.map(filename => ({ filename, sizeBytes: 4, createdAt: '2020-01-01T00:00:00.000Z' }))]
    }
    const asked = []
    const removed = await withFs('rmSync', (rm, path, ...rest) => { asked.push(String(path)); return rm(path, ...rest) }, () => board.pruneBackups())
    delete board.listBackups
    assert.equal(removed, 3, 'the three oldest real ones, and nothing else'); assert.deepEqual(asked.sort(), real.slice(0, 3).map(name => join(backups, name)))
    for (const file of foreign) assert.equal(readFileSync(file, 'utf8'), 'mine', file)
    for (const name of [link, swapped]) assert.ok(lstatSync(join(backups, name)).isSymbolicLink(), name)
    for (const name of [folder, turned]) assert.ok(lstatSync(join(backups, name)).isDirectory(), name)
    assert.equal(readFileSync(join(backups, turned, 'kept'), 'utf8'), 'mine')
    for (const name of ['board.json', 'workers.json']) assert.ok(existsSync(join(dir, name)), name)
    assert.deepEqual(board.listBackups().map(entry => entry.filename), real.slice(3).reverse()); assert.deepEqual(said, [])
    // and so with a snapshot by hand and one by the clock, the links and folders beside them
    await board.takeBackup(); await board.takeBackup({ auto: true })
    for (const file of foreign) assert.equal(readFileSync(file, 'utf8'), 'mine', file)
    assert.ok(lstatSync(join(backups, link)).isSymbolicLink()); assert.ok(lstatSync(join(backups, folder)).isDirectory()); assert.deepEqual(said, [])
    rmSync(outside, { recursive: true, force: true })
  } finally { board.stop(); crew.stopAll() }
})

await regression('backupSummary is the count and the newest time as the board last saw them, kept in memory: asking for it reads no file and no folder', async () => {
  const { dir, crew, board } = make()
  try {
    const backups = join(dir, 'backups')
    assert.deepEqual(board.backupSummary(), { count: 0, newestAt: null }); assert.equal(existsSync(backups), false, 'asking makes no folder')
    assert.deepEqual(board.listBackups(), []); assert.equal(board.pruneBackups(), 0); assert.deepEqual(board.backupSummary(), { count: 0, newestAt: null })
    const first = await board.takeBackup()
    assert.deepEqual(board.backupSummary(), { count: 1, newestAt: first.createdAt }); assert.equal(new Date(first.createdAt).toISOString(), first.createdAt)
    const more = []
    for (let n = 0; n < 7; n++) { more.push(await board.takeBackup()); assert.deepEqual(board.backupSummary(), { count: Math.min(5, n + 2), newestAt: more.at(-1).createdAt }) }
    // the answer is a copy, and nothing on disk is looked at for it, however often
    const given = board.backupSummary(); given.count = 99; given.newestAt = 'x'
    let last
    const seen = await watchFiles(() => { for (let n = 0; n < 50; n++) last = board.backupSummary() })
    assert.deepEqual(seen, []); assert.deepEqual(last, { count: 5, newestAt: more.at(-1).createdAt }); assert.deepEqual(Object.keys(last), ['count', 'newestAt'])
    // it is what was last seen: a change behind the board's back shows when the board next lists or prunes
    rmSync(join(backups, more.at(-1).filename)); writeFileSync(join(backups, 'board-20300101T000000000Z.json.tmp'), 'x'); symlinkSync(more[0].filename, join(backups, 'board-20990101T000000000Z.json')); mkdirSync(join(backups, 'board-20980101T000000000Z.json'))
    assert.deepEqual(board.backupSummary(), { count: 5, newestAt: more.at(-1).createdAt })
    board.listBackups(); assert.deepEqual(board.backupSummary(), { count: 4, newestAt: more.at(-2).createdAt }, 'a link, a folder and a temporary file are not counted')
    for (const n of [0, 1]) writeFileSync(join(backups, snapshotName(n)), '{}')
    assert.equal(board.pruneBackups(), 1); assert.deepEqual(board.backupSummary(), { count: 5, newestAt: more.at(-2).createdAt })
    assert.equal(board.pruneBackups(2), 3); assert.deepEqual(board.backupSummary(), { count: 2, newestAt: more.at(-2).createdAt })
    // the pruning cannot list the folder: the snapshot just taken is counted all the same
    const list = board.listBackups, said = []; let asked = 0
    board.listBackups = () => { if (asked++) throw new Error('disk trouble'); return list.call(board) }; crew.log = line => said.push(line)
    const unlisted = await board.takeBackup(); delete board.listBackups
    assert.deepEqual(board.backupSummary(), { count: 3, newestAt: unlisted.createdAt }); assert.match(said.join(), /could not remove an old backup: Error: disk trouble/)
    // a board started again counts what is there once, and a folder it cannot read is said and leaves it at nothing
    board.saveNow(); crew.saveNow()
    const other = new Board(crew)
    try { assert.deepEqual(other.backupSummary(), { count: 3, newestAt: unlisted.createdAt }) } finally { other.stop() }
    rmSync(backups, { recursive: true }); writeFileSync(backups, 'not a folder'); said.length = 0
    const blind = new Board(crew)
    try { assert.deepEqual(blind.backupSummary(), { count: 0, newestAt: null }); assert.match(said.join(), /could not count the backups: Error: ENOTDIR/) } finally { blind.stop() }
  } finally { board.stop(); crew.stopAll() }
})

await regression('verifyBackup tells a sound snapshot by its counts and size, and a broken one in one plain sentence, changing nothing', async () => {
  const { dir, crew, board } = make()
  try {
    const task = board.create({ title: 'secret title', by: 'you' }); board.create({ title: 'second', by: 'you' })
    board.comment(task.id, { by: 'you', text: 'secret thread words' })
    const made = await board.takeBackup(), backups = join(dir, 'backups'), file = join(backups, made.filename)
    board.saveNow(); crew.saveNow()
    const files = () => readdirSync(dir, { recursive: true }).sort().map(name => { const about = lstatSync(join(dir, name)); return about.isFile() ? [name, readFileSync(join(dir, name), 'utf8'), about.mtimeMs] : [name] }) // this check's own scratch files come and go in the folder
    const before = files(), live = JSON.stringify(board.toSave()), revision = board.revision, saves = ['save', 'saveNow'].map(name => [name, board[name]])
    for (const [name] of saves) board[name] = () => assert.fail('nothing is saved')
    const lengths = Object.fromEntries(['tasks', 'approvals', 'goals', 'projects', 'routines'].map(part => [part, JSON.parse(readFileSync(file, 'utf8'))[part].length]))
    let good
    const seen = await watchFiles(() => { good = board.verifyBackup(made.filename) })
    assert.equal(lengths.tasks, 2)
    assert.deepEqual(good, { ok: true, filename: made.filename, sizeBytes: statSync(file).size, counts: lengths,
      summary: `This backup looks sound: 2 tasks, ${lengths.approvals} approval${lengths.approvals === 1 ? '' : 's'}, ${lengths.goals} goal${lengths.goals === 1 ? '' : 's'}, ${lengths.projects} project${lengths.projects === 1 ? '' : 's'}, ${lengths.routines} routine${lengths.routines === 1 ? '' : 's'}.` })
    assert.ok(seen.some(entry => entry.call === 'readFileSync' && entry.path === file), 'the snapshot itself is read')
    for (const entry of seen) assert.ok(entry.path === backups || entry.path === file, `${entry.call} ${entry.path}`)
    // the words follow the real counts, one by one
    const one = 'board-one.json', shape = { tasks: [{ id: 'T-1' }], approvals: [{}], goals: [{}, {}], projects: [], routines: [{}, {}, {}] }
    writeFileSync(join(backups, one), JSON.stringify(shape))
    assert.deepEqual(board.verifyBackup(one), { ok: true, filename: one, sizeBytes: statSync(join(backups, one)).size, counts: { tasks: 1, approvals: 1, goals: 2, projects: 0, routines: 3 },
      summary: 'This backup looks sound: 1 task, 1 approval, 2 goals, 0 projects, 3 routines.' })
    // broken JSON and a wrong shape: said plainly, nothing thrown, nothing of the file given back
    const bad = { 'board-broken.json': '{"tasks": [{"title": "secret title"', 'board-list.json': '[]', 'board-null.json': 'null', 'board-empty.json': '', 'board-words.json': '"secret title"',
      'board-no-goals.json': JSON.stringify({ ...shape, goals: undefined }), 'board-tasks-object.json': JSON.stringify({ ...shape, tasks: {} }), 'board-task-word.json': JSON.stringify({ ...shape, tasks: ['secret title'] }),
      'board-task-null.json': JSON.stringify({ ...shape, tasks: [null] }), 'board-task-list.json': JSON.stringify({ ...shape, tasks: [[]] }) }
    for (const [name, text] of Object.entries(bad)) {
      writeFileSync(join(backups, name), text)
      assert.deepEqual(board.verifyBackup(name), { ok: false, filename: name, sizeBytes: Buffer.byteLength(text), counts: { tasks: 0, approvals: 0, goals: 0, projects: 0, routines: 0 }, summary: 'This backup could not be read as a board snapshot.' }, name)
    }
    assert.doesNotMatch(JSON.stringify([good, ...Object.keys(bad).map(name => board.verifyBackup(name))]), /secret|thread/)
    for (const name of [one, ...Object.keys(bad)]) rmSync(join(backups, name))
    for (const [name, was] of saves) board[name] = was
    assert.deepEqual(files(), before, 'no file is written, removed or touched')
    assert.equal(JSON.stringify(board.toSave()), live); assert.equal(board.revision, revision)
    assert.deepEqual(board.listBackups(), [made])
  } finally { board.stop(); crew.stopAll() }
})

await regression('verifyBackup refuses any name that is not one plain snapshot name before it reads anything, and never follows a link out of the folder', async () => {
  const { dir, crew, board } = make()
  const outside = mkdtempSync(join(tmpdir(), 'board-outside-'))
  try {
    const backups = join(dir, 'backups'), snapshot = JSON.stringify({ tasks: [{ id: 'T-9', title: 'secret title' }], approvals: [], goals: [], projects: [], routines: [] })
    const made = await board.takeBackup()
    mkdirSync(join(backups, 'inner')); mkdirSync(join(backups, 'board-folder.json'))
    // real files a careless join would reach: beside the folder, in a folder under it, and somewhere else altogether
    for (const file of [join(dir, 'board-above.json'), join(dir, 'board.json'), join(backups, 'inner', 'board-in.json'), join(outside, 'board-out.json'), join(backups, 'board-notes.txt'), join(backups, 'notes.json')]) writeFileSync(file, snapshot)
    symlinkSync(join(outside, 'board-out.json'), join(backups, 'board-link.json')); symlinkSync(made.filename, join(backups, 'board-near.json')); symlinkSync(outside, join(backups, 'board-way.json'))
    const refused = ['', '.', '..', '/', '../board-above.json', '../board.json', `../backups/${made.filename}`, `./${made.filename}`, `${made.filename}/`, `/${made.filename}`, join(backups, made.filename), join(outside, 'board-out.json'),
      'inner/board-in.json', 'inner\\board-in.json', '..\\board-above.json', 'board-..json', 'board-a..b.json', 'board-../board-above.json', 'board-x.json/../../board-above.json', `${made.filename}\0`, `board-\0.json`, `../board-above.json\0${made.filename}`,
      'board-notes.txt', 'notes.json', 'board.json', 'board-.json.tmp', `${made.filename}.tmp`, made.filename.replace('.json', '.JSON'), `${made.filename}\n`, ` ${made.filename}`, 'board-a b.json', 'board-é.json', 'board-%2e%2e.json',
      undefined, null, 7, {}, [made.filename], { toString: () => made.filename }]
    for (const name of refused) {
      let thrown
      const seen = await watchFiles(() => { try { board.verifyBackup(name) } catch (error) { thrown = error } })
      assert.equal(thrown?.message, 'That backup name is not allowed.', JSON.stringify(name)); assert.equal(thrown.status, 400)
      assert.deepEqual(seen, [], `nothing is looked at for ${JSON.stringify(name)}`)
    }
    // a safe name with no plain file behind it: a link (to a file outside, to a real snapshot, to a folder), a folder, or nothing
    for (const name of ['board-link.json', 'board-near.json', 'board-way.json', 'board-folder.json', 'board-gone.json', 'board-20200101T000000000Z.json']) {
      let thrown
      const seen = await watchFiles(() => { try { board.verifyBackup(name) } catch (error) { thrown = error } })
      assert.equal(thrown?.message, 'There is no backup with that name.', name); assert.equal(thrown.status, 404)
      assert.deepEqual(seen, [{ call: 'lstatSync', path: join(backups, name) }], `${name} is looked at, never opened or followed`)
      assert.doesNotMatch(JSON.stringify({ ...thrown, message: thrown.message }), /secret|T-9/)
    }
    assert.equal(readFileSync(join(outside, 'board-out.json'), 'utf8'), snapshot); assert.ok(lstatSync(join(backups, 'board-link.json')).isSymbolicLink())
    assert.equal(board.verifyBackup(made.filename).ok, true, 'the real one beside them is still checked')
    // the folder itself reached through a link (the state folder was moved to another disk): still only its own files
    const moved = mkdtempSync(join(tmpdir(), 'board-moved-')), other = make({ dir: join(moved, 'link') })
    try {
      mkdirSync(join(moved, 'real')); rmSync(join(moved, 'link'), { recursive: true, force: true }); symlinkSync(join(moved, 'real'), join(moved, 'link'))
      const kept = await other.board.takeBackup()
      assert.equal(other.board.verifyBackup(kept.filename).ok, true)
      assert.throws(() => other.board.verifyBackup('../board.json'), { status: 400 })
    } finally { other.board.stop(); other.crew.stopAll(); rmSync(moved, { recursive: true, force: true }) }
  } finally { board.stop(); crew.stopAll(); rmSync(outside, { recursive: true, force: true }) }
})

await regression('cleanIdleBuilds hands only idle in_review, done and cancelled copies to the build cleaning, and does not wait for it', () => {
  const { dir, crew, board } = make()
  try {
    const tasks = Object.fromEntries(['todo', 'in_progress', 'in_review', 'blocked', 'done', 'cancelled'].map(status => {
      const task = board.create({ title: status, by: 'you' }), copy = join(dir, 'copies', task.id)
      mkdirSync(copy, { recursive: true }); task.status = status; task.copy = { dir: copy, branch: `b-${task.id}` }
      return [status, task]
    }))
    const extra = status => { const task = board.create({ title: `${status} more`, by: 'you' }); task.status = status; return task }
    const noCopy = extra('done'), gone = extra('done'), running = extra('in_review'), active = extra('cancelled')
    gone.copy = { dir: join(dir, 'copies', 'removed'), branch: 'b' }
    for (const task of [running, active]) { task.copy = { dir: join(dir, 'copies', task.id), branch: 'b' }; mkdirSync(task.copy.dir, { recursive: true }) }
    const list = crew.running, now = board.runningNow, handed = []
    crew.running = () => [{ id: 'w-1', taskId: running.id }]; board.runningNow = task => task === active
    board.cleanBuildOutput = task => { handed.push(task.id) }
    try {
      assert.equal(board.cleanIdleBuilds(), 3)
      assert.deepEqual(handed, [tasks.in_review.id, tasks.done.id, tasks.cancelled.id])
      assert.equal(board.cleanIdleBuilds(), 3, 'asked again, the same ones are handed over again')
      for (const task of [noCopy, gone, running, active, tasks.todo, tasks.in_progress, tasks.blocked]) assert.ok(!handed.includes(task.id), task.title)
    } finally { delete board.cleanBuildOutput; crew.running = list; board.runningNow = now }
    // with the real cleaning: back at once, the work goes on behind
    const started = Date.now()
    assert.equal(board.cleanIdleBuilds(), 5); assert.ok(Date.now() - started < 1000)
    assert.ok(board.buildCleaning instanceof Promise)
    for (const task of Object.values(tasks)) assert.ok(existsSync(task.copy.dir), 'no copy is removed')
    return board.buildCleaning
  } finally { board.stop(); crew.stopAll() }
})

await regression('Wave 9: a switch that was still waiting when DSH stopped is made when the board starts', async () => {
  const first = make()
  const task = first.board.create({ title: 'kept talking', by: 'you' })
  task.sessions = { Lone: 'held-on-the-old-model', W1: 'stays' }
  first.crew.member('Lone').pendingSwitch = { cli: 'fake', model: 'chosen-while-it-ran' }
  first.crew.saveNow(); first.board.saveNow(); first.board.stop(); first.crew.close()
  const crew = new Crew({ stateDir: first.dir }), board = new Board(crew)
  try {
    assert.deepEqual(crew.member('Lone').pendingSwitch, { cli: 'fake', model: 'chosen-while-it-ran' }, 'it came back from disk still waiting')
    // one that still has a run going is left to wait for it, as before
    crew.member('W2').pendingSwitch = { cli: 'fake', model: 'later' }
    const going = crew.start({ as: 'W2', command: 'sleep 0.3' }, { kind: 'board', id: 'board' })
    board.start()
    assert.equal(crew.member('Lone').pendingSwitch, undefined)
    assert.equal(crew.member('Lone').model, 'chosen-while-it-ran', 'the run it waited for is gone, so the switch is made')
    assert.deepEqual(board.get(task.id).sessions, { W1: 'stays' }, 'and the conversation held on the old model is not taken up again')
    assert.deepEqual([crew.member('W2').model, crew.member('W2').pendingSwitch], [undefined, { cli: 'fake', model: 'later' }], 'an agent still at work keeps waiting')
    await until(() => going.status !== 'running' && crew.member('W2').model === 'later', 'the waiting switch to be made when that run ends')
  } finally { board.stop(); crew.stopAll(); await quiet(crew) }
})

await regression('Wave 9: a switch that waited for a run to end wakes the tasks that were waiting on "Runs on", once', async () => {
  const { crew, board } = make({ seconds: 0.05 })
  try {
    crew.setTeam([{ name: 'Later' }, { name: 'AtOnce' }, { name: 'Same', cli: 'fake' }])
    const waited = board.create({ title: 'waits for a tool', assignee: 'Later', by: 'you' })
    const direct = board.create({ title: 'also waits', assignee: 'AtOnce', by: 'you' })
    for (const task of [waited, direct]) assert.match(task.waiting, /"Runs on"/)
    const wake = board.wake.bind(board), woken = []
    board.wake = (task, ...rest) => { woken.push(task.id); return wake(task, ...rest) }

    // something of Later's is still going, so its switch waits
    const going = crew.start({ as: 'Later', command: 'sleep 0.3' }, { kind: 'board', id: 'board' })
    assert.equal(board.switchAgent('Later', { cli: 'fake' }).pending, true)
    assert.deepEqual([waited.runs.length, woken.length], [0, 0])
    await until(() => going.status !== 'running' && waited.runs.length === 1, 'the waiting task to start once the switch is made')
    assert.equal(crew.member('Later').cli, 'fake'); assert.equal(waited.waiting, undefined)
    assert.deepEqual(woken, [waited.id], 'woken once')

    // the switch made at once still wakes, and only once
    woken.length = 0
    assert.equal(board.switchAgent('AtOnce', { cli: 'fake' }).applied, true)
    assert.deepEqual(woken, [direct.id], 'not once by the switch and again by its caller')
    await until(() => direct.runs.length === 1, 'the task of the agent switched at once to start')

    // a switch that changes neither tool nor model wakes nothing
    const idle = board.create({ title: 'not assigned yet', by: 'you' })
    idle.assignee = 'Same'; idle.waiting = 'Same has nothing set under "Runs on", so it will not start by itself.'
    woken.length = 0
    board.switchAgent('Same', { cli: 'fake' })
    assert.deepEqual(woken, [])
  } finally { board.stop(); crew.stopAll(); await quiet(crew) }
})

await regression('Wave 9: a proposed move is made only between the two ladder steps it named', async () => {
  const { crew, board } = make()
  try {
    board.setEscalation({ scope: 'collective', ladder: [{ cli: 'fake', model: '' }, { cli: 'fake', model: 'bigger' }, { cli: 'fake', model: 'biggest' }] })
    const task = board.create({ title: 'stuck', by: 'you' })
    task.assignee = 'W1'
    const propose = (fromStep, toStep) => { task.escalationProposal = { id: `${task.id}:E1`, member: 'W1', from: 0, to: 1, fromStep, toStep, kind: 'failed', reason: 'it said twice that the work could not be done', automatic: true } }
    const refused = (fromStep, toStep, why) => {
      propose(fromStep, toStep)
      assert.equal(board.canApplyEscalation(task), false, why)
      assert.equal(board.applyEscalation(task, { by: 'board' }), false, why); assert.equal(board.levelOf(task, crew.member('W1')), 0, 'nothing moved')
    }
    propose({ cli: 'fake', model: '' }, { cli: 'fake', model: 'bigger' })
    assert.equal(board.canApplyEscalation(task), true)
    propose({ cli: 'fake' }, { cli: 'fake', model: 'bigger' })
    assert.equal(board.canApplyEscalation(task), true, 'an empty model and a missing model are the same step')
    refused({ cli: 'fake', model: '' }, { cli: 'fake', model: 'biggest' }, 'the step it would move to is another model now')
    refused({ cli: 'fake', model: '' }, { cli: 'other', model: 'bigger' }, 'the step it would move to is another tool now')
    refused({ cli: 'fake', model: 'smaller' }, { cli: 'fake', model: 'bigger' }, 'the step it would move from is another model now')
    refused({ cli: 'other', model: '' }, { cli: 'fake', model: 'bigger' }, 'the step it would move from is another tool now')
    refused(undefined, { cli: 'fake', model: 'bigger' }, 'no step named to move from')
    refused({ cli: 'fake', model: '' }, undefined, 'no step named to move to')
    // the ladder changed underneath the proposal (another collective's save of the hive ladder, say)
    propose({ cli: 'fake', model: '' }, { cli: 'fake', model: 'bigger' })
    board.settings.escalation.override = [{ cli: 'fake', model: '' }, { cli: 'fake', model: 'swapped' }, { cli: 'fake', model: 'bigger' }]
    assert.equal(board.canApplyEscalation(task), false, 'the ladder has another step there now')
    board.settings.escalation.override = [{ cli: 'fake', model: '' }]
    assert.equal(board.canApplyEscalation(task), false, 'the ladder no longer has that step')
    board.settings.escalation.override = [{ cli: 'fake', model: '' }, { cli: 'fake', model: 'bigger' }]
    board.noWake = true
    try { assert.ok(board.applyEscalation(task, { by: 'board' }), 'with both steps as it named them, the move is made') } finally { board.noWake = false }
    assert.equal(board.levelOf(task, crew.member('W1')), 1)
  } finally { board.stop(); crew.stopAll(); await quiet(crew) }
})

await regression('Wave 9: a wake that was gathering hand-ins does not fire after a stop, a hold or a status change', async () => {
  const { crew, board } = make({ seconds: 0.05 })
  try {
    const WINDOW = 120 // how long the gathered wake has left when it is set, in milliseconds
    board.settings.gatherMinutes = 10
    const get = crew.get.bind(crew)
    crew.get = id => id === 'recent' ? { status: 'done', endedAt: new Date(Date.now() - (10 * 60000 - WINDOW)).toISOString() } : get(id)
    const part = { id: 'T-900', status: 'in_review' }
    board.children = () => [part, { id: 'T-901', status: 'in_progress' }]
    board.busy = child => child.id === 'T-901' // another part is still at work, so the hand-in is gathered
    const wake = board.wake.bind(board)
    let woken = []
    board.wake = (task, ...rest) => { woken.push(task.id) }
    const lead = () => {
      const before = woken.length
      const task = board.create({ title: 'leads the parts', by: 'you' })
      woken.length = before // making a task looks whether it can start: not a gathered wake
      Object.assign(task, { assignee: 'Boss', status: 'in_progress', runs: ['recent'] })
      board.wakeGathered(task, part)
      assert.ok(board.gathering.has(task.id) && Number.isFinite(task.gatherWakeAt), 'a gathered wake is waiting')
      return task
    }
    const cancelled = task => !board.gathering.has(task.id) && task.gatherWakeAt === undefined

    const fires = lead()
    await pause(WINDOW * 3)
    assert.deepEqual(woken, [fires.id], 'left alone, the gathered wake fires')

    woken = []
    const stoppedOne = lead(), stoppedTwo = lead()
    board.stopEverything('you')
    assert.ok(cancelled(stoppedOne) && cancelled(stoppedTwo), 'stop everything cancels every gathered wake')
    const held = lead()
    board.holdForOwner(held, 'stopped by you')
    assert.ok(cancelled(held), 'a hold cancels it')
    const moved = lead()
    board.noWake = true
    try { board.setStatus(moved, 'in_review', 'you') } finally { board.noWake = false }
    assert.ok(cancelled(moved), 'a status change cancels it')
    const blocked = lead(), closed = lead(), heldBefore = lead()
    blocked.status = 'blocked'; closed.status = 'done'; heldBefore.stoppedByOwner = true
    for (const task of [blocked, closed, heldBefore]) { board.wakeOne(task); assert.ok(cancelled(task), `a wake of a ${task.status} or held task cancels it`) }
    await pause(WINDOW * 3)
    assert.deepEqual(woken, [], 'none of them fired afterwards')

    // a wake that could not start anything leaves the gathered wake to come: the agent is paused, or every place is taken
    const paused = lead()
    crew.member('Boss').paused = true
    board.wakeOne(paused)
    assert.equal(paused.waiting, 'Boss is paused'); assert.ok(!cancelled(paused), 'paused: the gathered wake is kept')
    delete crew.member('Boss').paused
    const full = crew.full
    crew.full = () => true
    const noPlace = lead()
    try { board.wakeOne(noPlace) } finally { crew.full = full }
    assert.match(noPlace.waiting, /^Waiting for a free place/); assert.ok(!cancelled(noPlace), 'no free place: the gathered wake is kept')
    await pause(WINDOW * 3)
    assert.deepEqual(woken.sort(), [paused.id, noPlace.id].sort(), 'both still fire')

    // a run that really starts takes the hand-ins with it
    woken = []
    crew.get = get; board.wake = wake
    const started = board.create({ title: 'leads and is woken', by: 'you' })
    Object.assign(started, { assignee: 'Boss', status: 'in_progress' })
    board.gathering.set(started.id, setTimeout(() => { woken.push(started.id) }, WINDOW)); started.gatherWakeAt = Date.now() + WINDOW
    delete noPlace.queued; delete noPlace.waiting; delete paused.waiting
    board.wakeOne(started)
    assert.equal(started.runs.length, 1, 'a run started'); assert.ok(cancelled(started), 'so the gathered wake is cancelled')
    await pause(WINDOW * 3)
    assert.deepEqual(woken, [])
  } finally { board.stop(); crew.stopAll(); await quiet(crew) }
})

await regression('Wave 9: a Claude agent keeps its permission for the collective\'s own commands unless its own flags set permissions', async () => {
  const { crew, board } = make()
  try {
    const usual = ['--allowedTools', 'Bash(collective:*)', '--allowedTools', 'Bash(crew:*)']
    const asked = []
    crew.start = request => { asked.push(request); throw new Error('not started in this check') }
    const given = flags => {
      crew.setTeam([{ name: 'Claudia', cli: 'claude', extraArgs: flags }])
      asked.length = 0
      board.create({ title: `works with ${flags.join(' ') || 'no flags'}`, assignee: 'Claudia', by: 'you' })
      assert.equal(asked.length, 1)
      return asked[0].extra_args
    }
    assert.deepEqual(given([]), usual)
    for (const flags of [['--add-dir', '/somewhere'], ['--settings', 'own.json'], ['--profile', 'p'], ['--mcp-config', 'mcp.json'], ['--cd', '/x'], ['-C', '/x'], ['--patch', 'p.json']]) {
      assert.deepEqual(given(flags), usual, `${flags[0]} does not take the usual permission away`)
    }
    for (const flags of [['--allowedTools', 'Read'], ['--allowed-tools', 'Read'], ['--dangerously-skip-permissions'], ['--permission-mode', 'plan'], ['--always-approve'], ['--auto'], ['--yolo'], ['-y']]) {
      assert.deepEqual(given(flags), [], `${flags[0]} is the agent's own choice of permissions, so nothing is added`)
    }
  } finally { board.stop(); crew.stopAll(); await quiet(crew) }
})

// ---- Wave 16: a task's thread is kept within MAX_THREAD entries
const numbersRise = thread => thread.every((entry, at) => at === 0 || entry.n > thread[at - 1].n)
const entryOf = (n, more = {}) => ({ n, at: '2026-01-01T00:00:00.000Z', by: 'you', kind: 'comment', text: `old ${n}`, ...more })
const savedTask = (id, more = {}) => ({ id, title: id, description: '', status: 'done', createdBy: 'you', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', thread: [], runs: [], sessions: {}, seen: {}, ...more })

await regression('Wave 16: a thread is capped at 300 entries, its first 10 and its newest 290, and counts what it let go', async () => {
  const { crew, board } = make()
  try {
    assert.equal(MAX_THREAD, 300); assert.equal(THREAD_HEAD_KEEP, 10)
    const task = board.create({ title: 'lives long', by: 'you' })
    while (task.thread.length < MAX_THREAD) board.note(task, 'you', 'comment', `word ${task.thread.length + 1}`)
    assert.equal(task.thread.length, 300)
    assert.ok(!('threadTrimmed' in task), 'a thread at the limit was never trimmed, and says nothing')
    const head = task.thread.slice(0, 10).map(entry => ({ ...entry })), all = task.thread.map(entry => entry.n)
    const one = board.note(task, 'you', 'comment', 'word 301')
    assert.equal(one.n, 301)
    assert.equal(task.thread.length, 300); assert.equal(task.threadTrimmed, 1)
    assert.deepEqual(task.thread.map(entry => entry.n), [...all.slice(0, 10), ...all.slice(11), 301], 'the eleventh entry is the one let go')
    for (let n = 302; n <= 700; n++) {
      const entry = board.note(task, n % 3 ? 'you' : 'board', n % 3 ? 'comment' : 'run', `word ${n}`)
      assert.equal(entry.n, n, 'the number of a new entry goes up by one')
      assert.equal(task.thread.length, 300)
    }
    assert.equal(task.threadTrimmed, 400, 'every entry let go is counted, over all the writes')
    assert.deepEqual(task.thread.slice(0, 10), head, 'the first ten are the ones the task began with')
    assert.deepEqual(task.thread.slice(10).map(entry => entry.n), Array.from({ length: 290 }, (_, i) => 411 + i), 'then the newest 290')
    assert.ok(numbersRise(task.thread)); assert.equal(task.thread.at(-1).text, 'word 700')
    assert.equal(task.thread.length + task.threadTrimmed, task.thread.at(-1).n, 'kept and let go add up to every entry ever written')
    assert.equal(trimThread(task), 0, 'nothing more to let go'); assert.equal(task.threadTrimmed, 400)
    assert.equal(trimThread({ thread: [] }), 0); assert.equal(trimThread({}), 0)
  } finally { board.stop(); crew.stopAll(); await quiet(crew) }
})

await regression('Wave 16: threadText, the task page and the summary are right on a trimmed thread', async () => {
  const { crew, board } = make()
  try {
    const short = board.create({ title: 'short', by: 'you' }), task = board.create({ title: 'lives long', by: 'you' })
    board.note(short, 'you', 'comment', 'hello')
    for (let n = task.thread.length + 1; n <= 500; n++) board.note(task, n % 4 ? 'you' : 'board', n % 4 ? 'comment' : 'run', `word ${n} .`)
    assert.equal(task.threadTrimmed, 200)
    const text = board.threadText(task), lines = text.split('\n')
    const shown = task.thread.filter(entry => entry.kind !== 'run'), headShown = task.thread.slice(0, 10).filter(entry => entry.kind !== 'run').length
    assert.equal(lines.length, shown.length + 1, 'every kept message, and one line about the gap')
    assert.equal(lines[headShown], '(200 older entries of this long task are no longer kept here.)', 'the gap is said where it is')
    assert.equal(lines.filter(line => /no longer kept here/.test(line)).length, 1)
    assert.match(lines[0], /you: /); assert.match(lines.at(-1), /word 499 \.$/)
    assert.doesNotMatch(text, /word 50 \./); assert.doesNotMatch(text, /earlier messages? (is|are) left out/)
    // what an agent that has already seen the start is shown has no gap in it
    const seen = task.thread[10].n
    assert.doesNotMatch(board.threadText(task, seen), /no longer kept here/)
    assert.equal(board.threadText(task, seen).split('\n').length, task.thread.filter(entry => entry.n > seen && entry.kind !== 'run').length)
    assert.equal(board.threadText(task, task.thread.at(-1).n), '')
    assert.match(board.threadText(task, task.thread[8].n), /no longer kept here/, 'from before the gap, it is said')
    // a short allowance cuts the start: the line about the gap is not counted as a message
    const few = board.threadText(task, 0, 200)
    assert.match(few, /^\(\d+ earlier messages are left out/); assert.doesNotMatch(few, /no longer kept here/)
    const leftOut = Number(/^\((\d+) earlier/.exec(few)[1])
    assert.equal(leftOut + few.split('\n').length - 1, shown.length, 'left out and shown add up to the messages kept')
    assert.doesNotMatch(board.threadText(short), /no longer kept here/)
    // one entry let go is said in the singular
    const once = board.create({ title: 'once', by: 'you' })
    while (!once.threadTrimmed) board.note(once, 'you', 'comment', 'again')
    assert.match(board.threadText(once), /\(1 older entry of this long task is no longer kept here\.\)/)

    const detail = board.detail(task)
    assert.equal(detail.thread.length, 300); assert.equal(detail.threadTrimmed, 200)
    assert.ok(!('threadTrimmed' in board.detail(short)), 'a task never trimmed has no such key on its page')
    assert.deepEqual(Object.keys(board.summary(task)), Object.keys(board.summary(short)), 'the summary has the keys it always had')
    assert.ok(!('threadTrimmed' in board.summary(task)))
    assert.equal(board.summary(task).comments, task.thread.filter(entry => entry.kind === 'comment').length)
    const before = board.summary(task).updatedAt
    await pause(5); board.note(task, 'you', 'comment', 'one more')
    assert.notEqual(board.summary(task).updatedAt, before, 'a new word on a full thread still renews the summary')
    assert.ok(Buffer.byteLength(JSON.stringify(detail)) < 60_000, 'the page of a long task stays small')
    // a snapshot carries the count, not the thread
    const made = await board.takeBackup()
    const kept = JSON.parse(readFileSync(join(board.backupDir, made.filename), 'utf8')).tasks.find(entry => entry.id === task.id)
    assert.equal(kept.threadTrimmed, 201); assert.ok(!('thread' in kept))
    assert.equal(board.verifyBackup(made.filename).ok, true)
  } finally { board.stop(); crew.stopAll(); await quiet(crew) }
})

await regression('Wave 16: the count of entries let go is saved, read back and carried on', async () => {
  const { crew, board, dir } = make()
  let second, third
  try {
    const short = board.create({ title: 'short', by: 'you' }), task = board.create({ title: 'lives long', by: 'you' })
    for (let n = task.thread.length + 1; n <= 450; n++) board.note(task, 'you', 'comment', `word ${n}`)
    board.saveNow(); board.stop()
    const onDisk = JSON.parse(readFileSync(join(dir, 'board.json'), 'utf8')).tasks
    assert.equal(onDisk.find(entry => entry.id === task.id).threadTrimmed, 150)
    assert.equal(onDisk.find(entry => entry.id === task.id).thread.length, 300)
    assert.ok(!('threadTrimmed' in onDisk.find(entry => entry.id === short.id)), 'a short task is saved as it always was')
    second = new Board(new Crew({ stateDir: dir }))
    const again = second.get(task.id)
    assert.equal(again.threadTrimmed, 150, 'reading it back lets nothing more go'); assert.equal(again.thread.length, 300)
    assert.deepEqual(again.thread, task.thread)
    assert.ok(!('threadTrimmed' in second.get(short.id)))
    for (let n = 451; n <= 500; n++) assert.equal(second.note(again, 'you', 'comment', `word ${n}`).n, n)
    assert.equal(again.threadTrimmed, 200); assert.ok(numbersRise(again.thread))
    second.saveNow(); second.stop()
    third = new Board(new Crew({ stateDir: dir }))
    assert.equal(third.get(task.id).threadTrimmed, 200); assert.equal(third.get(task.id).thread.length, 300)
    assert.equal(third.get(task.id).thread.at(-1).n, 500)
    assert.match(third.threadText(third.get(task.id)), /\(200 older entries of this long task are no longer kept here\.\)/)
  } finally { board.stop(); second?.stop(); third?.stop(); crew.stopAll(); await quiet(crew) }
})

await regression('Wave 16: a board saved before the limit has its long threads trimmed when it is read', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'board-check-'))
  const thread = length => Array.from({ length }, (_, i) => entryOf(i + 1, i % 5 === 4 ? { by: 'board', kind: 'run', text: 'started working' } : {}))
  writeFileSync(join(dir, 'workers.json'), JSON.stringify([{ id: 'w1', name: 'w1', cli: 'fake', member: 'Lone', parent: { kind: 'board', id: 'board' }, root: 'board', status: 'running', startedAt: '2026-01-01T00:00:00.000Z', count: 0, task: 'work' }]))
  writeFileSync(join(dir, 'board.json'), JSON.stringify({ counter: 5, approvals: [], tasks: [
    savedTask('T-1', { thread: thread(1000) }), savedTask('T-2', { thread: thread(300) }), savedTask('T-3', { thread: thread(12) }),
    savedTask('T-4', { thread: thread(650), threadTrimmed: 40 }),
    // its run was going when DSH stopped: the board says so on the thread as it loads, which takes it over the limit
    savedTask('T-5', { status: 'in_progress', assignee: 'Lone', activeRun: 'w1', runs: ['w1'], thread: thread(300) }),
  ] }))
  const crew = new Crew({ stateDir: dir, maxRunning: 0 }), board = new Board(crew)
  try {
    const old = board.get('T-1')
    assert.equal(old.thread.length, 300); assert.equal(old.threadTrimmed, 700)
    assert.deepEqual(old.thread.map(entry => entry.n), [...Array.from({ length: 10 }, (_, i) => i + 1), ...Array.from({ length: 290 }, (_, i) => 711 + i)])
    assert.equal(old.thread[0].text, 'old 1'); assert.equal(old.thread.at(-2).text, 'old 999')
    assert.equal(board.note(old, 'you', 'comment', 'after the restart').n, 1001); assert.equal(old.threadTrimmed, 701)
    assert.match(board.threadText(old), /\(701 older entries of this long task are no longer kept here\.\)/)
    for (const id of ['T-2', 'T-3']) assert.ok(!('threadTrimmed' in board.get(id)), `${id} was within the limit and is left as it was`)
    assert.equal(board.get('T-2').thread.length, 300); assert.equal(board.get('T-3').thread.length, 12)
    assert.equal(board.get('T-4').thread.length, 300); assert.equal(board.get('T-4').threadTrimmed, 390, 'added to what was counted before')
    const cut = board.get('T-5')
    assert.equal(cut.thread.length, 300); assert.equal(cut.threadTrimmed, 1)
    assert.match(cut.thread.at(-1).text, /cut off when DSH restarted/); assert.equal(cut.thread.at(-1).n, 301)
    assert.ok(board.list().every(task => numbersRise(task.thread)))
    assert.equal(board.detail(old).threadTrimmed, 701); assert.equal(board.summary(old).comments, old.thread.filter(entry => entry.kind === 'comment').length)
    board.saveNow()
    const saved = JSON.parse(readFileSync(join(dir, 'board.json'), 'utf8')).tasks
    assert.deepEqual(saved.map(task => [task.thread.length, task.threadTrimmed]), [[300, 701], [300, undefined], [12, undefined], [300, 390], [300, 1]])
  } finally { board.stop(); crew.stopAll(); await quiet(crew); rmSync(dir, { recursive: true, force: true }) }
})

await regression('Wave 16: an unanswered question, what an agent has seen and the run limit still work on a trimmed thread', async () => {
  const { crew, board } = make({ seconds: 0.05 })
  try {
    crew.setMaxRunning?.(0)
    const task = board.create({ title: 'asks late', by: 'you' })
    for (let n = task.thread.length + 1; n <= 400; n++) board.note(task, 'board', 'event', `word ${n}`)
    task.assignee = 'Lone'
    board.ask({ by: 'Lone', taskId: task.id, text: 'which way?' })
    assert.ok(task.threadTrimmed > 100)
    await pause(5)
    assert.equal(board.waitingOnQuestion(task), true, 'its question is on the kept part of the thread')
    for (let i = 0; i < 320; i++) board.note(task, 'Lone', 'comment', `thinking ${i}`)
    assert.ok(!task.thread.some(entry => entry.kind === 'ask'), 'the question itself has been let go')
    assert.equal(board.waitingOnQuestion(task), true, 'the time it was asked still tells what came after it')
    board.note(task, 'Boss', 'comment', 'go left')
    assert.equal(board.waitingOnQuestion(task), false, 'someone else has spoken since')
    // an agent that had seen up to an entry since let go is shown everything newer that is kept, with no gap line
    task.seen.Lone = task.thread[10].n - 5
    const text = board.threadText(task, task.seen.Lone)
    assert.doesNotMatch(text, /no longer kept here/); assert.match(text, /go left$/)
    assert.equal(text.split('\n').length, 290)
  } finally { board.stop(); crew.stopAll(); await quiet(crew) }
})

console.log(`\n${passed} checks passed${failures.length ? `, ${failures.length} failed: ${failures.join('; ')}` : ''}`)
process.exit(failures.length ? 1 : 0)
