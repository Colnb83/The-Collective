// The board, end to end, against a throwaway state folder. The agents are a tiny shell command that waits a moment
// and prints a report, so nothing real is started and the live state is never touched.
// Run with: node test/board.test.mjs
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Crew } from '../lib/crew.js'
import { Board, whyFailed } from '../lib/board.js'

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
  ok('a task whose run was cut off by a restart says so')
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
  assert.match(top.thread.findLast(entry => entry.text.includes('crew merge')).text, /crew merge T-\d/)
  board.merge(one.id, 'Boss')
  assert.equal(readFileSync(join(top.copy.dir, 'W1.txt'), 'utf8'), 'by W1\n')
  assert.throws(() => board.merge(two.id, 'Boss'), /clashes with other work in: readme.txt/)
  assert.equal(git('-C', top.copy.dir, 'status', '--porcelain'), '')
  ok('a part merges into its boss\'s copy, and a clash is refused and leaves that copy clean')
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
    ['ENOSPC: no space left on device, write', 'disk'], ['write error: No space left on device', 'disk'],
    ['boom', 'unknown'],
  ]
  for (const [text, why] of table) assert.equal(failed(text), why, `"${text}" should be ${why}`)
  for (const text of [
    'I looked at the network settings and the authentication module.',
    'The model works well; the network code is fine.',
    'Updated the billing page and the rate limit docs.',
    'Line 401 of the file has a typo.',
    'The command was found and the disk has room.',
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

// ---- T-107: regression checks for the guards the test audit found unguarded (test-audit/Server-Audit.md 1-11,
// test-audit/Test-Audit.md F1 and F4). Each one fails when its guard in lib/board.js is taken out.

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

console.log(`\n${passed} checks passed`)
process.exit(0)
