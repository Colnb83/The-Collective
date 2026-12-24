// The owner's model ladder, driven end to end against throwaway state folders. Every "tool" here is a tiny shell or
// node stand-in: nothing real is started, nothing leaves this computer, and no model is called. Run with:
//   node test/escalation.test.mjs
import { ownerToken } from './tidy.mjs'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { fileURLToPath } from 'node:url'
import { Crew } from '../lib/crew.js'
import { Board } from '../lib/board.js'
import { Queen } from '../lib/queen.js'
import { apply } from '../lib/index.js'

let passed = 0
const ok = name => { passed++; console.log(`ok   ${name}`) }
const until = async (check, what, ms = 10000) => {
  for (const end = Date.now() + ms; Date.now() < end;) { if (await check()) return; await new Promise(resolve => setTimeout(resolve, 25)) }
  assert.fail(`timed out waiting for: ${typeof what === 'function' ? what() : what}`)
}
const pause = ms => new Promise(resolve => setTimeout(resolve, ms))
const quiet = async crew => until(() => !crew.running().length, 'every run to end')

// One stand-in for every tool. It records the prompt, the model and every extra flag it was given, then either
// reports success, prints a fixed failure, or waits to be let go.
const standInSource = `
import { appendFileSync, existsSync, writeFileSync } from 'node:fs'
const [prompt = '', model = '', ...extra] = process.argv.slice(2)
appendFileSync(process.env.STAND_IN_LOG, JSON.stringify({ tool: process.env.STAND_IN_TOOL, model, extra, prompt }) + '\\n')
if (process.env.STAND_IN_FAIL) { console.error(process.env.STAND_IN_FAIL); process.exit(1) }
const hold = process.env.STAND_IN_HOLD
if (hold) {
  writeFileSync(hold + '.started', String(process.pid))
  const wait = new Int32Array(new SharedArrayBuffer(4))
  while (!existsSync(hold + '.release')) Atomics.wait(wait, 0, 0, 20)
}
console.log('report')
`
const ladderOf = (ids, prefix = 'm') => ids.map(id => ({ cli: id, model: `${prefix}-${id}` }))
const FAILS = {
  signin: 'Error: not signed in. Please log in again.',
  limit: 'Error: quota exceeded for this billing period.',
  disk: 'Error: ENOSPC: no space left on device',
  connection: 'Error: fetch failed: ECONNREFUSED',
  model: 'Error: unknown model: not-a-real-model',
  session: 'Error: session not found. Start a new one.',
}
const baseTeam = (extra = []) => [
  { name: 'Boss', cli: 'one' },
  { name: 'W1', cli: 'one', reportsTo: 'Boss' },
  { name: 'W2', cli: 'one', reportsTo: 'Boss' },
  { name: 'Signin', cli: 'signin', reportsTo: 'Boss' },
  { name: 'Limit', cli: 'limit', reportsTo: 'Boss' },
  { name: 'Disk', cli: 'disk', reportsTo: 'Boss' },
  { name: 'Connection', cli: 'connection', reportsTo: 'Boss' },
  { name: 'Model', cli: 'model', reportsTo: 'Boss' },
  { name: 'Session', cli: 'session', reportsTo: 'Boss' },
  { name: 'Missing', cli: 'missing-tool', reportsTo: 'Boss' },
  { name: 'NoRuns', cli: '', reportsTo: 'Boss' },
  ...extra,
]

/** A board on a throwaway state folder, with stand-in tools for every step of the ladder. */
const make = ({ ladder = [], team = baseTeam(), maxRunning = 10 } = {}) => {
  const dir = mkdtempSync(join(tmpdir(), 'escalation-check-'))
  const script = join(dir, 'stand-in.mjs')
  writeFileSync(script, standInSource)
  const log = join(dir, 'calls.ndjson')
  const hold = join(dir, 'hold')
  const crew = new Crew({ stateDir: join(dir, 'state'), maxRunning })
  const board = new Board(crew)
  const add = (id, env = {}) => crew.addRunner({ id, bin: process.execPath, argv: [script, '{prompt}', '{model}', '{extra}'],
    env: { STAND_IN_LOG: log, STAND_IN_TOOL: id, ...env } })
  for (const id of ['one', 'two', 'three', 'four']) add(id)
  add('fail', { STAND_IN_FAIL: 'Error: this run broke for an ordinary reason.' })
  for (const [id, words] of Object.entries(FAILS)) add(id, { STAND_IN_FAIL: words })
  add('hold', { STAND_IN_HOLD: hold })
  // A tool that is not on this computer at all: the program itself cannot be started.
  crew.addRunner({ id: 'missing-tool', bin: join(dir, 'there-is-no-such-program'), argv: ['-p', '{prompt}'] })
  crew.setTeam(team)
  if (ladder.length) board.setEscalation({ scope: 'hive', ladder, cap: null })
  const calls = () => existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map(line => JSON.parse(line)) : []
  const done = async () => { board.stop(); crew.stopAll(); await quiet(crew) }
  return { dir, script, log, hold, crew, board, calls, done,
    arm: () => { rmSync(`${hold}.started`, { force: true }); rmSync(`${hold}.release`, { force: true }) },
    held: () => existsSync(`${hold}.started`),
    release: () => writeFileSync(`${hold}.release`, 'go') }
}

/** The tools a task's runs actually started on, in order. */
const toolsOf = (crew, task) => task.runs.map(id => crew.get(id)).filter(Boolean).map(worker => worker.cli)
const waitRun = async (crew, task, status = 'in_review') => {
  await until(() => task.status === status && !task.activeRun, `the task to be ${status}`)
  await quiet(crew)
}
/** Someone sends the work back. Returns after the next run has ended, or after a proposal was left waiting. */
const sendBack = async ({ crew, board }, task, by = 'you', why = 'Not quite; please have another go.') => {
  const before = task.runs.length
  board.comment(task.id, { by, text: why })
  // At the top of the ladder a send-back may leave neither a new run nor a proposal: nothing more can happen.
  try { await until(() => task.runs.length > before || board.escalationProposal(task), 'a new run or a waiting proposal', 4000) } catch { /* capped */ }
  await until(() => !task.activeRun, 'the run to end')
  await quiet(crew)
}
const movedLines = task => task.thread.filter(entry => /\bMoved from\b/.test(String(entry.text ?? '')))
const MOVE_WORDS = /moved|step(?:ped)? up|went up/i

/**
 * A real loopback HTTP door in front of the add-on's own handler, on a throwaway state folder. A stand-in agent
 * started by this crew gets a real pass and a real URL, so its own `crew` command can be tried exactly as an agent
 * would use it; a page call can be made the same way. Nothing goes outside 127.0.0.1.
 */
const startGate = async ({ stateDir, maxRunning = 12 } = {}) => {
  let handler, shutDown
  const server = createServer((req, res) => {
    if (!handler) { res.writeHead(503); res.end(); return }
    Promise.resolve(handler(req, res)).catch(error => { try { res.writeHead(500); res.end(String(error?.message ?? error)) } catch { /* already answered */ } })
  })
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve) })
  const origin = `http://127.0.0.1:${server.address().port}`
  const ctx = {
    logger: { warn() {}, info() {} }, agents: { list: () => [], get: () => undefined }, on() {}, get: () => undefined,
    webServer: { getOrigin: () => origin, register: entry => { handler = entry.handler; return () => {} } },
    effect: make => { shutDown = make() },
  }
  await apply(ctx, { stateDir, toolCheckTimeoutMs: 100, maxRunning })
  const ask = async (method, path, { body, ticket, page = !ticket, headers = {} } = {}) => {
    const sent = { ...headers }
    if (page) sent['x-crew-request'] = '1'
    if (!ticket) sent['x-crew-owner-token'] = ownerToken(stateDir)
    if (ticket) sent['x-crew-ticket'] = ticket
    if (body !== undefined) sent['content-type'] = 'application/json'
    const response = await fetch(`${origin}/crew/api/${path}`, { method, headers: sent, body: body === undefined ? undefined : JSON.stringify(body) })
    const text = await response.text()
    return { status: response.status, value: text ? JSON.parse(text) : {} }
  }
  const good = async (...args) => { const got = await ask(...args); assert.equal(got.status, 200, JSON.stringify(got.value)); return got.value }
  const close = async () => {
    try { await shutDown?.() } catch { /* already shut down */ }
    server.closeAllConnections?.()
    await new Promise(resolve => server.close(() => resolve()))
  }
  return { origin, ask, good, close }
}

{ // ---- 1. no ladder: no proposal, no move, and a failed run blocks exactly as before
  const made = make()
  const { crew, board } = made
  // An old-style "step up to" list is not a new ladder: it must not bypass the owner's new choice.
  crew.setTeam(crew.team.map(member => member.name === 'W1' ? { ...member, stepUp: [{ cli: 'two', model: 'm-two' }] } : member))
  const task = board.create({ title: 'no ladder yet', assignee: 'W1', by: 'you' })
  await waitRun(crew, task)
  assert.deepEqual(board.escalationView().effective, [])
  assert.ok(!board.escalationProposal(task))
  await sendBack(made, task)
  await sendBack(made, task)
  assert.deepEqual(toolsOf(crew, task), ['one', 'one', 'one'])
  assert.ok(!board.escalationProposal(task))
  assert.equal(crew.member('W1').escalationCount ?? 0, 0)
  assert.equal(movedLines(task).length, 0)
  ok('with no ladder set nothing is proposed, nothing moves, and two send-backs leave the task where it was')

  // The explicit cannot-do path is shut too: with no ladder there is nothing to move to.
  const spoken = board.create({ title: 'no ladder and a cannot-do answer', assignee: 'W1', by: 'you' })
  await waitRun(crew, spoken)
  try { board.recordRunOutcome(spoken, { run: spoken.runs.at(-1), kind: 'cannot-do', capability: true }) } catch { /* no ladder: refused is fine */ }
  board.comment(spoken.id, { by: 'you', text: 'Try once more, then stop if it is still impossible.' })
  await waitRun(crew, spoken)
  try { board.recordRunOutcome(spoken, { run: spoken.runs.at(-1), kind: 'cannot-do', capability: true }) } catch { /* no ladder: refused is fine */ }
  assert.ok(!board.escalationProposal(spoken))
  assert.deepEqual(toolsOf(crew, spoken), ['one', 'one'])
  assert.equal(crew.member('W1').escalationCount ?? 0, 0)
  ok('with no ladder even two explicit cannot-do answers move nothing')

  crew.setTeam(crew.team.map(member => member.name === 'W1' ? { ...member, cli: 'fail' } : member))
  const failed = board.create({ title: 'a run that just breaks', assignee: 'W1', by: 'you' })
  await waitRun(crew, failed, 'blocked')
  assert.equal(failed.runs.length, 1)
  assert.equal(failed.failed?.why, 'unknown')
  assert.ok(!board.escalationProposal(failed))
  await pause(120)
  assert.equal(failed.runs.length, 1, 'nothing tries again by itself')
  assert.equal(failed.status, 'blocked')
  ok('with no ladder a failed run still blocks once and waits for you, exactly as before')
  await made.done()
}

{ // ---- 2. a collective override and a collective cap hold the effective ladder and both agent limits
  const made = make({ ladder: ladderOf(['one', 'two', 'three']) })
  const { crew, board } = made
  board.setEscalation({ scope: 'collective', ladder: ladderOf(['one', 'two', 'three', 'four'], 'o'), cap: 2 })
  const view = board.escalationView()
  assert.deepEqual(view.hive.map(step => step.cli), ['one', 'two', 'three'])
  assert.deepEqual(view.override.map(step => step.cli), ['one', 'two', 'three', 'four'])
  assert.equal(view.cap, 2)
  assert.deepEqual(view.effective.map(step => step.cli), ['one', 'two', 'three', 'four'], 'the collective ladder wins')
  crew.setTeam(baseTeam().map(member => member.name === 'W1' ? { ...member, startStep: 1, maxStep: 3 }
    : member.name === 'W2' ? { ...member, startStep: 5, maxStep: 1 } : member))
  const w1 = crew.member('W1'), w2 = crew.member('W2')
  const range1 = board.stepRange(w1), range2 = board.stepRange(w2)
  assert.equal(range1.start, 1)
  assert.equal(range1.max, 2, 'the collective cap lowers the agent’s highest allowed step')
  assert.equal(range2.start, 1, 'a start above the agent’s own top is brought back to that top')
  assert.equal(range2.max, 1)
  assert.ok(Number.isInteger(range1.top) && range1.top >= range1.max, 'the ladder top is reported too')
  ok('the ladder, the owner override, the collective cap and each agent’s two limits are worked out together')

  const task = board.create({ title: 'capped work', assignee: 'W1', by: 'you' })
  await waitRun(crew, task)
  assert.deepEqual(toolsOf(crew, task), ['two'])
  await sendBack(made, task)
  await sendBack(made, task)
  assert.deepEqual(toolsOf(crew, task), ['two', 'two', 'three'], 'two send-backs move exactly one step')
  await sendBack(made, task)
  await sendBack(made, task)
  const cappedTools = toolsOf(crew, task)
  assert.deepEqual(cappedTools.slice(0, 3), ['two', 'two', 'three'], 'the second pair of send-backs moved one step to the cap')
  assert.ok(cappedTools.slice(2).every(tool => tool === 'three'), `the collective cap stops the next move: ${cappedTools.join(', ')}`)
  assert.equal(crew.member('W1').escalationCount, 1)
  ok('a task starts on the agent’s chosen step and never moves past the collective cap')

  const capped = board.create({ title: 'agent cap', assignee: 'W2', by: 'you' })
  await waitRun(crew, capped)
  assert.deepEqual(toolsOf(crew, capped), ['two'])
  await sendBack(made, capped)
  await sendBack(made, capped)
  assert.ok(toolsOf(crew, capped).every(tool => tool === 'two'), 'the agent’s own top is respected')
  assert.equal(crew.member('W2').escalationCount ?? 0, 0)
  ok('the agent’s own highest allowed step is respected too')
  await made.done()
}

{ // ---- 2b. an empty collective ladder is a real override: escalation is off there, and null brings the hive ladder back
  const made = make({ ladder: ladderOf(['one', 'two', 'three']) })
  const { crew, board, dir } = made
  board.setEscalation({ scope: 'collective', ladder: [] })
  let view = board.escalationView()
  assert.deepEqual(view.override, [], 'the empty collective ladder is kept as a real override')
  assert.deepEqual(view.effective, [], 'an empty override means no escalation for this collective')
  assert.deepEqual(view.hive.map(step => step.cli), ['one', 'two', 'three'], 'the hive ladder itself is unchanged')

  // Saving and reading the same state folder again must keep the empty override, not turn it back into the hive ladder.
  board.saveNow()
  const reloadedCrew = new Crew({ stateDir: join(dir, 'state') })
  const reloaded = new Board(reloadedCrew)
  try {
    view = reloaded.escalationView()
    assert.deepEqual(view.override, [], 'the empty override survives a reload')
    assert.deepEqual(view.effective, [], 'the reloaded effective ladder is still empty')
    assert.deepEqual(view.hive.map(step => step.cli), ['one', 'two', 'three'], 'the reloaded hive ladder is unchanged too')
  } finally { reloaded.stop(); reloadedCrew.stopAll() }

  // With escalation off for this collective, ordinary send-backs change nothing.
  const task = board.create({ title: 'escalation is off for this collective', assignee: 'W1', by: 'you' })
  await waitRun(crew, task)
  assert.deepEqual(toolsOf(crew, task), ['one'])
  await sendBack(made, task)
  await sendBack(made, task)
  assert.deepEqual(toolsOf(crew, task), ['one', 'one', 'one'], 'nothing moved while the collective ladder was empty')
  assert.ok(!board.escalationProposal(task))
  assert.equal(movedLines(task).length, 0)
  assert.equal(crew.member('W1').escalationCount ?? 0, 0)

  // Null alone removes the override, so the hive ladder is effective again.
  board.setEscalation({ scope: 'collective', ladder: null })
  view = board.escalationView()
  assert.equal(view.override, null, 'null removes the collective override')
  assert.deepEqual(view.effective.map(step => step.cli), ['one', 'two', 'three'], 'the hive ladder is effective again')
  assert.deepEqual(view.hive.map(step => step.cli), ['one', 'two', 'three'])
  ok('an empty collective ladder is kept as a real override that switches escalation off, and null alone removes it')
  await made.done()
}

{ // ---- 3. two send-backs move one step; the next move needs a fresh run and two more
  const made = make({ ladder: ladderOf(['one', 'two', 'three']) })
  const { crew, board } = made
  const task = board.create({ title: 'sent back again and again', assignee: 'W1', by: 'you' })
  await waitRun(crew, task)
  assert.deepEqual(toolsOf(crew, task), ['one'])
  await sendBack(made, task)
  assert.deepEqual(toolsOf(crew, task), ['one', 'one'], 'one send-back is not enough')
  assert.ok(!board.escalationProposal(task))
  await sendBack(made, task)
  assert.deepEqual(toolsOf(crew, task), ['one', 'one', 'two'], 'the second send-back moves exactly one step')
  assert.equal(crew.member('W1').escalationCount, 1)
  await sendBack(made, task)
  assert.deepEqual(toolsOf(crew, task), ['one', 'one', 'two', 'two'], 'the count starts again after a move')
  await sendBack(made, task)
  assert.deepEqual(toolsOf(crew, task), ['one', 'one', 'two', 'two', 'three'], 'two more send-backs move one more step')
  assert.equal(crew.member('W1').escalationCount, 2)
  ok('two send-backs move the task exactly one step, and the next move needs two more after a fresh run')
  await made.done()
}

{ // ---- 4. an explicit cannot-do outcome counts twice; an unrecognised failure never does
  const made = make({ ladder: ladderOf(['fail', 'one', 'two']), team: [
    { name: 'Boss', cli: 'one' }, { name: 'Failer', cli: 'fail', reportsTo: 'Boss' }, { name: 'W1', cli: 'one', startStep: 1, maxStep: 2, reportsTo: 'Boss' },
  ] })
  const { crew, board } = made

  // Two ordinary failures whose reason the board does not recognise are not proof that the work is too hard.
  const failed = board.create({ title: 'an unrecognised failure is not a reason to move', assignee: 'Failer', by: 'you' })
  await waitRun(crew, failed, 'blocked')
  assert.equal(failed.failed?.why, 'unknown')
  board.comment(failed.id, { by: 'you', text: 'Please try once more.' })
  await waitRun(crew, failed, 'blocked')
  assert.deepEqual(toolsOf(crew, failed), ['fail', 'fail'])
  assert.ok(!board.escalationProposal(failed))
  assert.equal(crew.member('Failer').escalationCount ?? 0, 0)
  ok('an unrecognised failure is not treated as "cannot do it", however many times it happens')

  // A tool can hand in a structured "I cannot do this" tied to its run. Two of those, on two runs, move one step.
  const task = board.create({ title: 'two explicit cannot-do outcomes', assignee: 'W1', by: 'you' })
  await waitRun(crew, task)
  assert.deepEqual(toolsOf(crew, task), ['one'])
  const firstRun = task.runs.at(-1)
  // Not a capability outcome: no capability flag, or a run that is not this task's.
  try { board.recordRunOutcome(task, { run: firstRun, kind: 'cannot-do' }) } catch { /* refused is also fine */ }
  try { board.recordRunOutcome(task, { run: 'w-not-a-run-of-this-task', kind: 'cannot-do', capability: true }) } catch { /* refused is also fine */ }
  assert.ok(!board.escalationProposal(task), 'a call without capability, or with a run not on the task, does not count')
  board.recordRunOutcome(task, { run: firstRun, kind: 'cannot-do', capability: true })
  assert.ok(!board.escalationProposal(task), 'one cannot-do outcome is not enough')
  board.comment(task.id, { by: 'you', text: 'Please try once more.' })
  await waitRun(crew, task)
  assert.deepEqual(toolsOf(crew, task), ['one', 'one'], 'the send-back did not move it by itself')
  board.recordRunOutcome(task, { run: task.runs.at(-1), kind: 'failed', capability: true })
  if (board.escalationProposal(task)) board.applyEscalation(task, { by: 'you' })
  if (!task.activeRun) board.wake(task)
  await until(() => task.runs.length >= 3, 'the next run on the new step')
  await quiet(crew)
  assert.equal(crew.get(task.runs.at(-1))?.cli, 'two')
  assert.equal(crew.member('W1').escalationCount, 1)
  ok('two explicit cannot-do outcomes tied to two runs move exactly one step, and the next run starts there')
  await made.done()
}

{ // ---- 5. set-up causes never move: tool missing, sign-in, no place, Runs on, copy failure, disk/limit, connection
  const setupTools = ['one', 'signin', 'limit', 'disk', 'connection', 'model', 'session', 'missing-tool', 'two', 'three']
  const made = make({ ladder: ladderOf(setupTools), team: baseTeam().map(member => {
    const step = setupTools.indexOf(member.cli)
    return step > 0 ? { ...member, startStep: step, maxStep: setupTools.length - 1 } : member
  }) })
  const { crew, board } = made
  const causes = [
    ['Signin', 'signin', 'sign-in'],
    ['Limit', 'limit', 'limit'],
    ['Disk', 'disk', 'disk'],
    ['Connection', 'connection', 'connection'],
    ['Model', 'model', 'model'],
    ['Session', 'session', 'session'],
    ['Missing', 'missing-tool', 'not-found'],
  ]
  for (const [who, cli, why] of causes) {
    const task = board.create({ title: `set-up trouble for ${who}`, assignee: who, by: 'you' })
    await waitRun(crew, task, 'blocked')
    assert.equal(task.failed?.why, why, `${who} is recognised as ${why}`)
    assert.equal(toolsOf(crew, task).at(-1), cli)
    assert.ok(!board.escalationProposal(task))
    // A capability outcome cannot be tied to a run that failed for a set-up cause.
    try { board.recordRunOutcome(task, { run: task.runs.at(-1), kind: 'cannot-do', capability: true }) } catch { /* refused is also fine */ }
    assert.ok(!board.escalationProposal(task), `${who}'s set-up failure never becomes a capability outcome`)
    board.comment(task.id, { by: 'you', text: 'Try again after the set-up trouble.' })
    await waitRun(crew, task, 'blocked')
    assert.equal(task.runs.length, 2, `${who} ran twice`)
    assert.deepEqual(toolsOf(crew, task), [cli, cli], `${who} did not move`)
    assert.ok(!board.escalationProposal(task))
    assert.equal(crew.member(who).escalationCount ?? 0, 0)
  }
  ok('tool missing, sign-in, saved session, disk, limit, model and connection failures never move a task up')

  const noRuns = board.create({ title: 'nothing set under Runs on', assignee: 'NoRuns', by: 'you' })
  assert.equal(noRuns.runs.length, 0)
  assert.match(String(noRuns.waiting), /Runs on/)
  assert.equal(board.setupCause(noRuns), 'runs-on')
  board.comment(noRuns.id, { by: 'you', text: 'Please start.' })
  board.comment(noRuns.id, { by: 'you', text: 'Please start now.' })
  assert.equal(noRuns.runs.length, 0)
  assert.ok(!board.escalationProposal(noRuns))
  ok('nothing set under Runs on is a set-up cause and never becomes a move')
  await made.done()

  // "Every place is taken" is a set-up cause too: it waits, it does not move.
  const busy = make({ ladder: ladderOf(['hold', 'one', 'two']), maxRunning: 1, team: [
    { name: 'Boss', cli: 'one' }, { name: 'Blocker', cli: 'hold', reportsTo: 'Boss' }, { name: 'W1', cli: 'one', startStep: 1, maxStep: 2, reportsTo: 'Boss' },
  ] })
  busy.board.setEscalation({ scope: 'hive', ladder: ladderOf(['hold', 'one', 'two']), cap: null })
  {
    const blocker = busy.board.create({ title: 'takes the only place', assignee: 'Blocker', by: 'you' })
    await until(() => busy.held(), 'the blocking run to take the place')
    const waiting = busy.board.create({ title: 'waits for a place', assignee: 'W1', by: 'you' })
    assert.equal(waiting.runs.length, 0)
    assert.equal(busy.board.setupCause(waiting), 'no-free-place')
    busy.board.comment(waiting.id, { by: 'you', text: 'Try when there is room.' })
    busy.board.comment(waiting.id, { by: 'you', text: 'Try again when there is room.' })
    assert.equal(waiting.runs.length, 0)
    assert.ok(!busy.board.escalationProposal(waiting))
    busy.release()
    await quiet(busy.crew)
    assert.equal(blocker.status, 'in_review')
  }
  await busy.done()
  ok('no free place is a set-up cause: it waits and never moves')

  // A project copy that cannot be made is a set-up cause too: a git repository with nothing saved in it yet.
  const plain = mkdtempSync(join(tmpdir(), 'escalation-empty-repo-'))
  execFileSync('git', ['init', '-q', plain])
  const copyMade = make({ ladder: ladderOf(['one', 'two']) })
  try {
    const project = copyMade.board.saveProject({ name: 'plain folder', cwd: plain, isolate: true })
    const task = copyMade.board.create({ title: 'copy cannot be made', assignee: 'W1', by: 'you', project: project.id })
    await until(() => task.status === 'blocked' && copyMade.board.setupCause(task) === 'copy-failed', 'the copy failure')
    assert.equal(copyMade.board.setupCause(task), 'copy-failed')
    copyMade.board.comment(task.id, { by: 'you', text: 'Please try again.' })
    await pause(120)
    assert.equal(task.runs.length, 0)
    assert.ok(!copyMade.board.escalationProposal(task))
    assert.equal(copyMade.crew.member('W1').escalationCount ?? 0, 0)
  } finally { await copyMade.done() }
  ok('a project copy that cannot be made is a set-up cause and never moves the task')
}

{ // ---- 5b. a direct parent lead may send a subtask back, but an unrelated agent or the Queen may not
  const made = make({ ladder: ladderOf(['one', 'two', 'three']) })
  const { crew, board } = made
  const parent = board.create({ title: 'the lead owns this work', assignee: 'Boss', by: 'you' })
  await waitRun(crew, parent)
  const child = board.create({ title: 'the direct lead sends this back', assignee: 'W1', parent: parent.id, by: 'Boss' })
  await waitRun(crew, child)
  await sendBack(made, child, 'Boss')
  await sendBack(made, child, 'Boss')
  assert.deepEqual(toolsOf(crew, child), ['one', 'one', 'two'], 'two send-backs by the direct parent lead move it one step')
  assert.equal(movedLines(child).length, 1)
  assert.equal(crew.member('W1').escalationCount, 1)
  ok('two send-backs by the lead who owns the direct parent task move that subtask one step')

  const otherParent = board.create({ title: 'another lead owns this work', assignee: 'Boss', by: 'you' })
  await waitRun(crew, otherParent)
  const unrelated = board.create({ title: 'someone else sends this back', assignee: 'W1', parent: otherParent.id, by: 'Boss' })
  await waitRun(crew, unrelated)
  await sendBack(made, unrelated, 'W2')
  await sendBack(made, unrelated, 'W2')
  await sendBack(made, unrelated, 'the Queen')
  await sendBack(made, unrelated, 'the Queen')
  assert.deepEqual(toolsOf(crew, unrelated), ['one', 'one', 'one', 'one', 'one'], 'unrelated send-backs move nothing')
  assert.equal(unrelated.escalation?.sendBacks ?? 0, 0)
  assert.equal((unrelated.escalation?.signals ?? []).filter(signal => signal.kind === 'send-back').length, 0)
  assert.equal(unrelated.escalation?.moves?.length ?? 0, 0)
  assert.ok(!board.escalationProposal(unrelated))
  assert.equal(crew.member('W1').escalationCount, 1, 'only the direct parent lead’s pair was counted')

  // The agent's own manager is not the parent lead of a top-level task, so its comments do not count either.
  const top = board.create({ title: 'the manager is not the parent owner', assignee: 'W1', by: 'you' })
  await waitRun(crew, top)
  await sendBack(made, top, 'Boss')
  await sendBack(made, top, 'Boss')
  assert.deepEqual(toolsOf(crew, top), ['one', 'one', 'one'], 'the manager’s send-backs moved nothing')
  assert.equal(top.escalation?.sendBacks ?? 0, 0)
  assert.equal(top.escalation?.moves?.length ?? 0, 0)
  assert.equal(crew.member('W1').escalationCount, 1)
  ok('an unrelated agent, the agent’s manager and the Queen cannot send a task back for escalation, however many times they comment')
  await made.done()
}

{ // ---- 5c. a set-up fault never counts a send-back, even when the owner reopens the blocked task
  const made = make({ ladder: ladderOf(['limit', 'one', 'two']), team: [
    { name: 'Boss', cli: 'one' }, { name: 'Limit', cli: 'limit', startStep: 0, maxStep: 2, reportsTo: 'Boss' },
  ] })
  const { crew, board } = made
  const task = board.create({ title: 'blocked by a usage limit', assignee: 'Limit', by: 'you' })
  await waitRun(crew, task, 'blocked')
  assert.equal(task.failed?.why, 'limit')
  await sendBack(made, task, 'you')
  assert.equal(task.status, 'blocked')
  await sendBack(made, task, 'you')
  assert.equal(task.status, 'blocked')
  assert.deepEqual(toolsOf(crew, task), ['limit', 'limit', 'limit'], 'the reopened task stayed on the set-up step')
  assert.equal(task.escalation?.sendBacks ?? 0, 0, 'no send-back was counted')
  assert.equal((task.escalation?.signals ?? []).filter(signal => signal.kind === 'send-back').length, 0)
  assert.equal(task.escalation?.moves?.length ?? 0, 0)
  assert.ok(!board.escalationProposal(task))
  assert.equal(crew.member('Limit').escalationCount ?? 0, 0)
  ok('a task blocked by a recognised set-up fault never counts owner send-backs and never moves, however often it is reopened')
  await made.done()
}

{ // ---- 6. never mid-run: a send-back while a run is active waits for the next run
  const made = make({ ladder: ladderOf(['one', 'two']), team: [
    { name: 'Boss', cli: 'one' }, { name: 'Slow', cli: 'hold', reportsTo: 'Boss' },
  ] })
  const { crew, board } = made
  board.setEscalation({ scope: 'hive', ladder: ladderOf(['hold', 'two']), cap: null })
  const task = board.create({ title: 'a slow run', assignee: 'Slow', by: 'you' })
  await until(() => made.held(), 'the first slow run')
  made.release()
  await waitRun(crew, task)
  assert.deepEqual(toolsOf(crew, task), ['hold'])

  made.arm()
  board.comment(task.id, { by: 'you', text: 'One more go, please.' })
  await until(() => made.held(), 'the second slow run')
  const active = crew.get(task.activeRun)
  assert.equal(active?.cli, 'hold')
  board.update(task.id, { by: 'you', status: 'in_review' })
  board.update(task.id, { by: 'you', status: 'in_progress', note: 'And this part is still wrong.' })
  assert.ok(board.escalationProposal(task), 'the second send-back leaves a proposal waiting')
  assert.equal(crew.get(task.activeRun)?.cli, 'hold', 'the active run keeps the tool it started on')
  assert.deepEqual(toolsOf(crew, task), ['hold', 'hold'])
  ok('a send-back in the middle of a run leaves a waiting proposal and does not change the active run')

  made.release()
  await waitRun(crew, task)
  const afterMove = toolsOf(crew, task)
  assert.deepEqual(afterMove.slice(0, 3), ['hold', 'hold', 'two'], 'the next run starts on the new step')
  assert.ok(afterMove.slice(2).every(tool => tool === 'two'), 'no later run falls back to the old step')
  assert.ok(!board.escalationProposal(task))
  ok('the next run after the active one ends starts on the new step')
  await made.done()
}

{ // ---- 7. a clean start: old conversation gone, full brief, old tool's flags dropped
  const made = make({ ladder: ladderOf(['one', 'two']), team: [
    { name: 'Boss', cli: 'one' }, { name: 'W1', cli: 'one', extraArgs: ['--old-tool-flag'], reportsTo: 'Boss' },
  ] })
  const { crew, board } = made
  const task = board.create({ title: 'start clean on the new step', assignee: 'W1', by: 'you' })
  await waitRun(crew, task)
  task.sessions.W1 = 'an-old-conversation'
  await sendBack(made, task)
  await sendBack(made, task)
  assert.equal(crew.get(task.runs.at(-1))?.cli, 'two')
  assert.equal(task.sessions.W1, undefined, 'the saved session is forgotten when the tool changes')
  const last = made.calls().at(-1)
  assert.equal(last.tool, 'two')
  assert.equal(last.extra.includes('--old-tool-flag'), false, 'the old tool’s extra flags are not passed to the new one')
  assert.match(String(last.prompt), /Your task is T-\d+/)
  assert.doesNotMatch(String(last.prompt), /There is new activity/, 'the new step gets the whole task, not a continuation')
  ok('after a move the saved session is gone, the next run gets the full task, and the old tool’s flags are dropped')
  await made.done()
}

{ // ---- 8. the history line, the count on the agent, and unchanged budgets, spend and limits
  const made = make({ ladder: ladderOf(['one', 'two']) })
  const { crew, board } = made
  board.setSettings({ budgetUsd: 90, maxRunning: 7 })
  crew.setTeam(baseTeam().map(member => member.name === 'W1' ? { ...member, budgetUsd: 12, maxRunsMonth: 40 } : member))
  const before = {
    settings: { ...board.settings }, budget: crew.member('W1').budgetUsd, runs: crew.member('W1').maxRunsMonth,
    spend: board.spend('W1'), maxRunning: crew.maxRunning,
  }
  const task = board.create({ title: 'one move, same limits', assignee: 'W1', by: 'you' })
  await waitRun(crew, task)
  await sendBack(made, task)
  await sendBack(made, task)
  assert.equal(crew.member('W1').escalationCount, 1)
  const line = movedLines(task)[0]
  assert.ok(line, 'the task history says the task moved')
  assert.match(String(line.text), /Moved from .+ to .+ because /)
  assert.match(String(line.text), /one/)
  assert.match(String(line.text), /two/)
  assert.deepEqual({ ...board.settings }, before.settings, 'collective settings are untouched')
  assert.equal(crew.member('W1').budgetUsd, before.budget)
  assert.equal(crew.member('W1').maxRunsMonth, before.runs)
  assert.equal(crew.maxRunning, before.maxRunning)
  assert.equal(board.spend('W1'), before.spend, 'a move spends no money of its own')
  ok('the move is written in plain words in the history, counted on the agent, and changes no budget or limit')
  await made.done()
}

{ // ---- 9. after the task closes, the next task starts on the agent's start step again
  const made = make({ ladder: ladderOf(['one', 'two', 'three']), team: [
    { name: 'Boss', cli: 'one' }, { name: 'W1', cli: 'one', startStep: 1, maxStep: 2, reportsTo: 'Boss' },
  ] })
  const { crew, board } = made
  const first = board.create({ title: 'moves up then closes', assignee: 'W1', by: 'you' })
  await waitRun(crew, first)
  assert.deepEqual(toolsOf(crew, first), ['two'])
  await sendBack(made, first)
  await sendBack(made, first)
  assert.deepEqual(toolsOf(crew, first), ['two', 'two', 'three'])
  board.update(first.id, { by: 'you', status: 'done' })
  const next = board.create({ title: 'the next task starts low again', assignee: 'W1', by: 'you' })
  await waitRun(crew, next)
  assert.deepEqual(toolsOf(crew, next), ['two'], 'it starts on the chosen start step, not where the old task ended')
  assert.equal(board.stepRange(crew.member('W1')).start, 1)
  ok('when a task closes the agent goes back to its start step for the next task')
  await made.done()
}

{ // ---- 9b. reassignment clears pending signals for the new agent but keeps the move history and totals
  const made = make({ ladder: ladderOf(['one', 'two', 'three']), team: [
    { name: 'Boss', cli: 'one' },
    { name: 'W1', cli: 'one', startStep: 0, maxStep: 2, reportsTo: 'Boss' },
    { name: 'W2', cli: 'one', startStep: 0, maxStep: 2, reportsTo: 'Boss' },
  ] })
  const { crew, board } = made
  const task = board.create({ title: 'moves and then changes hands', assignee: 'W1', by: 'you' })
  await waitRun(crew, task)
  await sendBack(made, task)
  await sendBack(made, task)
  assert.deepEqual(toolsOf(crew, task), ['one', 'one', 'two'])
  const firstMove = task.escalation?.moves?.[0]
  assert.ok(firstMove, 'the first move is recorded')
  const firstMoveRecord = JSON.parse(JSON.stringify(firstMove))
  assert.equal(crew.member('W1').escalationCount, 1)

  // A waiting proposal at the moved-to step: one cannot-do outcome, a fresh run, then a second outcome.
  board.recordRunOutcome(task, { run: task.runs.at(-1), kind: 'cannot-do', capability: true })
  await sendBack(made, task)
  board.recordRunOutcome(task, { run: task.runs.at(-1), kind: 'cannot-do', capability: true })
  assert.ok(board.escalationProposal(task), 'a proposal is waiting before the task changes hands')
  assert.equal(task.escalation.outcomes, 2)
  assert.equal(task.escalation.moves.length, 1)

  const runBefore = task.runs.at(-1)
  board.update(task.id, { by: 'you', assignee: 'W2' })
  await waitRun(crew, task)
  assert.ok(!board.escalationProposal(task), 'the waiting proposal is gone after reassignment')
  assert.ok(!board.summary(task).escalationProposal, 'the task summary no longer shows a waiting proposal')
  assert.equal(task.escalation?.sendBacks ?? 0, 0, 'pending send-backs start again for the new agent')
  assert.equal(task.escalation?.outcomes ?? 0, 0, 'pending outcomes start again for the new agent')
  assert.equal(task.escalation?.moves?.length, 1, 'the move already made is kept')
  assert.deepEqual(task.escalation.moves[0], firstMoveRecord)
  assert.equal(crew.member('W1').escalationCount, 1, 'the earlier agent keeps its total')
  assert.equal(crew.member('W2').escalationCount ?? 0, 0)
  assert.notEqual(task.runs.at(-1), runBefore)
  assert.equal(crew.get(task.runs.at(-1))?.cli, 'one', 'the new agent starts on its own Starts on step')

  // One signal for the new agent must not combine with the old agent's pending signal to make a move.
  await sendBack(made, task)
  assert.equal(task.escalation.moves.length, 1, 'one new send-back is not a pair by itself')
  assert.ok(!board.escalationProposal(task))
  assert.equal(crew.member('W2').escalationCount ?? 0, 0)

  // A second signal for the new agent does move it, and both the old and the new history stay.
  await sendBack(made, task)
  assert.equal(task.escalation.moves.length, 2)
  assert.equal(task.escalation.moves[1].fromStep.cli, 'one')
  assert.equal(task.escalation.moves[1].toStep.cli, 'two')
  assert.equal(crew.member('W1').escalationCount, 1)
  assert.equal(crew.member('W2').escalationCount, 1)
  assert.equal(crew.get(task.runs.at(-1))?.cli, 'two', 'the new agent’s next move uses its own step')
  ok('giving a task to another agent clears its waiting proposal and pending signals, keeps the history and totals, and starts on the new agent’s own step')
  await made.done()
}

{ // ---- 10. the Queen may move only when away is on and her limit lets her; a board move is not repeated
  const made = make({ ladder: ladderOf(['one', 'two']) })
  const { crew, board, dir } = made
  const queenDir = join(dir, 'queen')
  mkdirSync(queenDir, { recursive: true })
  const queen = new Queen({
    baseDir: queenDir, companies: new Map([['main', { id: 'main', name: 'Main', board, crew }]]),
    runnerIds: () => crew.runnerIds(), tools: () => [], models: () => [],
  })
  queen.setSettings({ cli: 'one', model: 'm-one', away: true, limit: 'reports' })
  const morning = () => queen.view().morning
  const proposalFor = async title => {
    const task = board.create({ title, assignee: 'W1', by: 'you' })
    await waitRun(crew, task)
    board.recordRunOutcome(task, { run: task.runs.at(-1), kind: 'cannot-do', capability: true })
    board.comment(task.id, { by: 'you', text: 'Please try once more.' })
    await waitRun(crew, task)
    board.recordRunOutcome(task, { run: task.runs.at(-1), kind: 'cannot-do', capability: true })
    assert.ok(board.escalationProposal(task), 'two explicit cannot-do outcomes leave a proposal waiting')
    return task
  }

  const moved = await proposalFor('the Queen may move this')
  await queen.watch()
  assert.equal(movedLines(moved).length, 1, 'with away on and reports allowed, the Queen moves it one step')
  assert.ok(!board.escalationProposal(moved), 'the waiting proposal is used up by the move')
  if (!board.runningNow(moved)) board.wake(moved)
  await until(() => crew.get(moved.runs.at(-1))?.cli === 'two' && !board.runningNow(moved), 'the next run on the Queen-moved step')
  const note = morning().find(entry => entry.taskId === moved.id && MOVE_WORDS.test(String(entry.what)))
  assert.ok(note, 'the Queen writes the move in her morning list')
  assert.match(String(note.what), MOVE_WORDS)
  assert.match(String(note.what), new RegExp(`Moved .* from .* to .*|moved .* from .* to .*`, 'i'))
  assert.match(String(note.what), /sent back|send-back|could not do|could not be done|twice/i)
  assert.ok(note.escalationMove, 'the morning note is linked to the move that made it')
  assert.ok(String(note.undo).trim(), 'the morning note says how to undo it')
  const after = morning().filter(entry => entry.taskId === moved.id && MOVE_WORDS.test(String(entry.what))).length
  await queen.watch()
  assert.equal(morning().filter(entry => entry.taskId === moved.id && MOVE_WORDS.test(String(entry.what))).length, after, 'the same move is not recorded twice')
  assert.equal(movedLines(moved).length, 1)
  ok('with away on and reports allowed the Queen moves a waiting proposal once and writes a plain morning note')

  queen.setSettings({ away: false, limit: 'nothing' })
  const waiting = await proposalFor('the Queen may only propose this')
  await queen.watch()
  assert.equal(crew.get(waiting.runs.at(-1))?.cli, 'one', 'away off: the task does not move')
  const proposed = morning().find(entry => entry.taskId === waiting.id && /move|step|ladder|strong/i.test(String(entry.what)))
  assert.ok(proposed, 'the waiting proposal is in the morning list for the owner to decide')
  assert.equal(movedLines(waiting).length, 0)

  queen.setSettings({ away: true, limit: 'nothing' })
  const held = await proposalFor('nothing is allowed while away')
  await queen.watch()
  assert.equal(crew.get(held.runs.at(-1))?.cli, 'one', 'limit nothing: the task does not move')
  assert.ok(morning().some(entry => entry.taskId === held.id && /move|step|ladder|strong/i.test(String(entry.what))),
    'the waiting proposal is still shown to the owner')
  assert.equal(movedLines(held).length, 0)

  queen.setSettings({ away: true, limit: 'questions' })
  const asked = await proposalFor('questions limit may also move it')
  await queen.watch()
  assert.equal(movedLines(asked).length, 1, 'questions also permits moving a waiting proposal')
  if (!board.runningNow(asked)) board.wake(asked)
  await until(() => crew.get(asked.runs.at(-1))?.cli === 'two' && !board.runningNow(asked), 'the next run on the questions-moved step')
  assert.ok(morning().some(entry => entry.taskId === asked.id && MOVE_WORDS.test(String(entry.what))))
  ok('away off or limit nothing leaves the proposal waiting for the owner; the questions limit may also move it')

  // A move the board made by itself is still written into the morning list, exactly once, and the Queen adds nothing.
  const byBoard = board.create({ title: 'the board moves this one itself', assignee: 'W1', by: 'you' })
  await waitRun(crew, byBoard)
  await sendBack(made, byBoard)
  await sendBack(made, byBoard)
  assert.equal(crew.get(byBoard.runs.at(-1))?.cli, 'two')
  const boardMoves = () => morning().filter(entry => entry.taskId === byBoard.id && MOVE_WORDS.test(String(entry.what)))
  await queen.watch()
  assert.equal(boardMoves().length, 1, 'a board-triggered move has exactly one linked morning entry')
  assert.ok(boardMoves()[0].escalationMove, 'the board move has its own linked morning entry')
  await queen.watch()
  assert.equal(boardMoves().length, 1, 'the Queen does not write the same move again')
  assert.equal(movedLines(byBoard).length, 1)
  ok('a move the board made is written once in the morning list and is never made or recorded again by the Queen')
  queen.stop()
  await made.done()
}

{ // ---- 11. the owner is asked once, with an exact count, before a bulk start above the first step
  const dir = mkdtempSync(join(tmpdir(), 'escalation-route-'))
  const script = join(dir, 'hold.mjs')
  writeFileSync(script, standInSource)
  let handler, shutDown
  const ctx = {
    logger: { warn() {}, info() {} }, agents: { list: () => [], get: () => undefined }, on() {}, get: () => undefined,
    webServer: { getOrigin: () => 'http://127.0.0.1:3080', register: entry => { handler = entry.handler; return () => {} } },
    effect: make => { shutDown = make() },
  }
  try {
    await apply(ctx, { stateDir: dir, toolCheckTimeoutMs: 100 })
    const ask = async (method, path, { body } = {}) => {
      const headers = { host: '127.0.0.1:3080', 'x-crew-request': '1', 'x-crew-owner-token': ownerToken(dir) }
      const req = Object.assign(Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]), { method, url: `/crew/api/${path}`, headers, socket: { remoteAddress: '127.0.0.1' } })
      let status, text = ''
      await handler(req, { writeHead: code => { status = code }, end: chunk => { text += chunk ?? '' } })
      return { status, value: text ? JSON.parse(text) : {} }
    }
    const good = async (...args) => { const got = await ask(...args); assert.equal(got.status, 200, JSON.stringify(got.value)); return got.value }
    const detail = id => good('GET', `tasks/${id}?c=main`, {})
    const running = async id => {
      const task = await detail(id)
      return task.status === 'in_progress' || task.activeRun
    }
    const aboveStart = value => value.aboveStart ?? value.bulkStart?.aboveStart ?? value.bulkStartView?.aboveStart
      ?? value.bulk?.aboveStart ?? value.confirming?.aboveStart
    // A tool that takes a place and keeps it until stopped, so Stop everything really holds live work.
    for (const id of ['route-one', 'route-two', 'route-three']) {
      await good('POST', 'runners?c=main', { body: { id, bin: 'sh', argv: ['-c', 'sleep 60', '{prompt}'] } })
    }
    await good('PUT', 'escalation?c=main', { body: { scope: 'hive', ladder: ladderOf(['route-one', 'route-two', 'route-three']), cap: null } })
    const ladderView = await good('GET', 'escalation?c=main', {})
    assert.deepEqual(ladderView.escalation.hive.map(step => step.cli), ['route-one', 'route-two', 'route-three'])
    assert.deepEqual((await good('GET', 'state?c=main', {})).escalation.hive.map(step => step.cli), ['route-one', 'route-two', 'route-three'])
    await good('PUT', 'escalation?c=main', { body: { scope: 'collective', ladder: ladderOf(['route-one', 'route-two']), cap: 1 } })
    assert.deepEqual((await good('GET', 'escalation?c=main', {})).escalation.effective.map(step => step.cli), ['route-one', 'route-two'])
    await good('PUT', 'escalation?c=main', { body: { scope: 'collective', ladder: null } })
    assert.equal((await good('GET', 'escalation?c=main', {})).escalation.override, null)
    const teamSave = await good('PUT', 'team?c=main', { body: { team: [
      { name: 'Boss', cli: 'route-one' },
      { name: 'W1', cli: 'route-one', reportsTo: 'Boss', startStep: 1, maxStep: 2, escalationCount: 4 },
    ] } })
    const saved = teamSave.agents.find(agent => agent.name === 'W1')
    assert.equal(saved.startStep, 1, 'the agent view carries the starting step')
    assert.equal(saved.maxStep, 2, 'the agent view carries the highest allowed step')
    assert.equal(saved.escalationCount, 4, 'the agent view carries the move count')
    await good('PUT', 'settings?c=main', { body: { maxRunning: 1 } })
    const first = await good('POST', 'tasks?c=main', { body: { title: 'starts above zero', assignee: 'W1' } })
    await until(async () => await running(first.id), 'the first task to start above the first step')
    const second = await good('POST', 'tasks?c=main', { body: { title: 'also starts above zero', assignee: 'W1' } })
    const third = await good('POST', 'tasks?c=main', { body: { title: 'queued above zero', assignee: 'W1' } })
    await until(async () => !(await running(second.id)) && !(await running(third.id)), 'the next two tasks to queue')
    await good('POST', 'stop-everything?c=main', {})
    await until(async () => !(await running(first.id)) && !(await running(second.id)) && !(await running(third.id)), 'all three held tasks to stop')
    const runsBefore = (await detail(first.id)).runs.length + (await detail(second.id)).runs.length + (await detail(third.id)).runs.length

    const direct = await ask('POST', 'resume?c=main', { body: { yes: true } })
    assert.notEqual(direct.status, 200, 'a direct yes cannot skip the one confirmation')
    await pause(150)
    assert.equal((await detail(first.id)).runs.length + (await detail(second.id)).runs.length + (await detail(third.id)).runs.length, runsBefore, 'the refused direct yes released nothing')

    const preview = await good('POST', 'resume?c=main', { body: {} })
    assert.equal(aboveStart(preview), 3, 'the preview counts the running task and the queued ones that would start above step zero')
    await good('POST', 'resume?c=main', { body: { yes: true } })
    const heldRuns = async () => (await detail(first.id)).runs.length + (await detail(second.id)).runs.length + (await detail(third.id)).runs.length
    await until(async () => await heldRuns() > runsBefore, 'one preview approval to release the held tasks')
    const afterRelease = await heldRuns()
    const again = await ask('POST', 'resume?c=main', { body: { yes: true } })
    assert.notEqual(again.status, 200, 'the one approval is not reused for a second bulk start')
    await pause(150)
    assert.equal(await heldRuns(), afterRelease)
    ok('the page gets the exact number above the first step, a direct yes is refused, and one preview approval releases once')

    // The batch changed after the preview, so the old approval must not release it.
    await until(async () => (await running(first.id)) || (await running(second.id)) || (await running(third.id)), 'the released tasks to start again')
    await good('POST', 'stop-everything?c=main', {})
    await until(async () => !(await running(first.id)) && !(await running(second.id)) && !(await running(third.id)), 'the released tasks to be held again')
    const runsAtSecondStop = await heldRuns()
    const stalePreview = await good('POST', 'resume?c=main', { body: {} })
    assert.equal(aboveStart(stalePreview), 3, 'the second preview sees the same three tasks')
    await good('PUT', 'team?c=main', { body: { team: [
      { name: 'Boss', cli: 'route-one' },
      { name: 'W1', cli: 'route-one', reportsTo: 'Boss', startStep: 2, maxStep: 2 },
    ] } })
    const changed = await ask('POST', 'resume?c=main', { body: { yes: true } })
    assert.notEqual(changed.status, 200, 'a changed batch cannot use the old preview approval')
    await pause(150)
    assert.equal(await heldRuns(), runsAtSecondStop, 'the changed batch released nothing')
    const freshPreview = await good('POST', 'resume?c=main', { body: {} })
    assert.equal(aboveStart(freshPreview), 3, 'the fresh preview sees the changed batch')
    await good('POST', 'resume?c=main', { body: { yes: true } })
    await until(async () => await heldRuns() > runsAtSecondStop, 'the fresh approval to release the changed batch')
    ok('a batch that changes after its preview needs a fresh approval and releases nothing until then')
  } finally {
    try { await shutDown?.() } catch { /* already shut down */ }
    rmSync(dir, { recursive: true, force: true })
  }
}

{ // ---- 12. a real run hands in cannot-do with its own crew command; two of them leave a proposal the owner applies
  const dir = mkdtempSync(join(tmpdir(), 'escalation-real-outcome-'))
  const gate = await startGate({ stateDir: join(dir, 'state') })
  try {
    const crewBin = fileURLToPath(new URL('../bin/collective', import.meta.url))
    const outcomeScript = join(dir, 'say-cannot.mjs')
    writeFileSync(outcomeScript, `
import { execFileSync } from 'node:child_process'
execFileSync(process.execPath, [process.env.STAND_IN_BIN, 'outcome', 'cannot-do'], { env: process.env, stdio: 'inherit' })
`)
    await gate.good('POST', 'runners?c=main', { body: { id: 'outcome-one', bin: process.execPath, argv: [outcomeScript, '{prompt}'],
      env: { STAND_IN_BIN: crewBin } } })
    await gate.good('POST', 'runners?c=main', { body: { id: 'after', bin: 'sh', argv: ['-c', 'sleep 1', '{prompt}'] } })
    await gate.good('PUT', 'team?c=main', { body: { team: [
      { name: 'Boss', cli: 'outcome-one' },
      { name: 'W1', cli: 'outcome-one', reportsTo: 'Boss', startStep: 0, maxStep: 1 },
    ] } })
    await gate.good('PUT', 'escalation?c=main', { body: { scope: 'hive', ladder: ladderOf(['outcome-one', 'after'], 'x'), cap: null } })
    const made = await gate.good('POST', 'tasks?c=main', { body: { title: 'a real cannot-do answer', assignee: 'W1' } })
    const detail = () => gate.good('GET', `tasks/${made.id}?c=main`, {})
    const ended = async count => {
      await until(async () => {
        const task = await detail()
        if (task.status === 'blocked' && task.failed) assert.fail(`run ${count} failed instead of handing in: ${task.failed.words}`)
        return task.runs.length >= count && task.status === 'in_review' && !task.running
      }, `run ${count} to hand in through the crew command`)
      return detail()
    }

    const first = await ended(1)
    assert.equal(first.escalation?.outcomes, 1, 'the route recorded exactly one capability outcome')
    assert.ok(first.escalation?.signals?.some(signal => signal.kind === 'cannot-do' && signal.capability === true && signal.run === first.runs[0].id),
      'the outcome is tied to the real run that handed it in')
    assert.ok(!first.escalationProposal, 'one cannot-do answer is not enough')

    await gate.good('POST', `tasks/${made.id}/comments?c=main`, { body: { text: 'Please try once more.' } })
    const second = await ended(2)
    assert.equal(second.escalation?.outcomes, 2)
    const proposal = second.escalationProposal
    assert.ok(proposal, 'two real cannot-do answers leave a proposal waiting')
    assert.equal(proposal.kind, 'cannot-do')
    assert.equal(proposal.automatic, false, 'a cannot-do proposal waits for the owner')
    assert.deepEqual(proposal.fromStep, { cli: 'outcome-one', model: 'x-outcome-one' })
    assert.deepEqual(proposal.toStep, { cli: 'after', model: 'x-after' })
    assert.match(String(proposal.reason), /could not|cannot|can't/i)

    const listed = (await gate.good('GET', 'tasks?c=main', {})).tasks.find(task => task.id === made.id)
    assert.ok(listed?.escalationProposal, 'the task summary the page refreshes carries the waiting proposal')
    assert.equal(listed.escalationProposal.id, proposal.id)
    assert.deepEqual(listed.escalationProposal.fromStep, proposal.fromStep)
    assert.deepEqual(listed.escalationProposal.toStep, proposal.toStep)

    const applied = await gate.good('POST', `tasks/${made.id}/escalation?c=main`, { body: {} })
    assert.ok(!applied.task.escalationProposal, 'the owner route used up the waiting proposal')
    const before = second.runs.length
    await until(async () => { const task = await detail(); return task.runs.length > before && task.runs.at(-1)?.cli === 'after' },
      'the next run to start one step higher')
    const moved = await detail()
    assert.equal(moved.on, 'after · x-after', 'the next run starts on the next choice')
    assert.equal(moved.escalation?.moves?.length, 1)
    assert.ok(!moved.escalationProposal)
    const agents = (await gate.good('GET', 'state?c=main', {})).agents
    assert.equal(agents.find(agent => agent.name === 'W1')?.escalationCount, 1)
    ok('a real run records cannot-do through its own crew command twice, the summary shows the waiting proposal, and the owner applies it to start the next run one step higher')
  } finally { await gate.close(); rmSync(dir, { recursive: true, force: true }) }
}

{ // ---- 13. the outcome route refuses a page, another agent's task, a helper, a made-up run and an unknown kind
  const dir = mkdtempSync(join(tmpdir(), 'escalation-outcome-refusals-'))
  const gate = await startGate({ stateDir: join(dir, 'state') })
  try {
    const ticketScript = join(dir, 'hold-with-pass.mjs')
    writeFileSync(ticketScript, `
import { appendFileSync } from 'node:fs'
appendFileSync(process.env.STAND_IN_LOG, JSON.stringify({ ticket: process.env.CREW_TICKET, worker: process.env.CREW_WORKER_ID,
  task: process.env.CREW_TASK_ID, agent: process.env.CREW_AGENT }) + '\\n')
const wait = new Int32Array(new SharedArrayBuffer(4))
for (;;) Atomics.wait(wait, 0, 0, 60000)
`)
    const passesFile = join(dir, 'passes.ndjson')
    await gate.good('POST', 'runners?c=main', { body: { id: 'ticket-holder', bin: process.execPath, argv: [ticketScript, '{prompt}'],
      env: { STAND_IN_LOG: passesFile } } })
    await gate.good('POST', 'runners?c=main', { body: { id: 'after', bin: 'sh', argv: ['-c', 'sleep 1', '{prompt}'] } })
    await gate.good('PUT', 'team?c=main', { body: { team: [
      { name: 'Boss', cli: 'ticket-holder' },
      { name: 'W1', cli: 'ticket-holder', reportsTo: 'Boss' },
      { name: 'W2', cli: 'ticket-holder', reportsTo: 'Boss' },
    ] } })
    await gate.good('PUT', 'escalation?c=main', { body: { scope: 'hive', ladder: ladderOf(['ticket-holder', 'after'], 'y'), cap: null } })
    const one = await gate.good('POST', 'tasks?c=main', { body: { title: 'holder one', assignee: 'W1' } })
    const two = await gate.good('POST', 'tasks?c=main', { body: { title: 'holder two', assignee: 'W2' } })
    const passes = () => existsSync(passesFile) ? readFileSync(passesFile, 'utf8').trim().split('\n').filter(Boolean).flatMap(line => {
      try { return [JSON.parse(line)] } catch { return [] } // a line still being written is read next time
    }) : []
    await until(() => passes().some(entry => entry.task === one.id) && passes().some(entry => entry.task === two.id), 'both runs and their passes')
    const onePass = passes().find(entry => entry.task === one.id).ticket
    const twoTaskId = two.id

    const helper = await gate.good('POST', 'start?c=main', { ticket: onePass, body: { cli: 'ticket-holder', prompt: 'a helper' } })
    await until(() => passes().some(entry => entry.worker === helper.id), 'the helper and its pass')
    const helperPass = passes().find(entry => entry.worker === helper.id).ticket

    const detail = id => gate.good('GET', `tasks/${id}?c=main`, {})
    const beforeOne = await detail(one.id), beforeTwo = await detail(two.id)
    const refused = [
      ['a page call', await gate.ask('POST', 'outcome?c=main', { body: { kind: 'cannot-do' }, page: true })],
      ['another agent\'s task', await gate.ask('POST', 'outcome?c=main', { ticket: onePass, body: { kind: 'cannot-do', taskId: twoTaskId } })],
      ['a helper acting for an agent', await gate.ask('POST', 'outcome?c=main', { ticket: helperPass, body: { kind: 'cannot-do', taskId: one.id } })],
      ['an arbitrary run id', await gate.ask('POST', 'outcome?c=main', { ticket: onePass, body: { kind: 'cannot-do', run: 'w-not-a-real-run' } })],
      ['an unknown kind', await gate.ask('POST', 'outcome?c=main', { ticket: onePass, body: { kind: 'unknown' } })],
    ]
    for (const [what, got] of refused) {
      assert.notEqual(got.status, 200, `${what} is refused`)
      assert.ok(String(got.value.error ?? '').trim(), `${what} says why`)
    }
    const afterOne = await detail(one.id), afterTwo = await detail(two.id)
    for (const [before, after, name] of [[beforeOne, afterOne, 'the caller\'s task'], [beforeTwo, afterTwo, 'the other agent\'s task']]) {
      assert.equal(after.runs.length, before.runs.length, `${name} ran nothing new`)
      assert.equal(after.status, before.status, `${name} stayed where it was`)
      assert.equal(after.escalation?.outcomes ?? 0, 0, `${name} has no capability outcome`)
      assert.equal(after.escalation?.moves?.length ?? 0, 0, `${name} did not move`)
      assert.ok(!after.escalationProposal, `${name} has no waiting proposal`)
    }
    ok('the outcome route refuses a page call, another agent\'s task, a helper, an arbitrary run and an unknown kind, and changes nothing')
  } finally { await gate.close(); rmSync(dir, { recursive: true, force: true }) }
}

{ // ---- 14. the bulk-start words name the exact count and choice, and group mixed choices by count
  const dir = mkdtempSync(join(tmpdir(), 'escalation-bulk-words-'))
  const gate = await startGate({ stateDir: join(dir, 'state') })
  try {
    await gate.good('POST', 'runners?c=main', { body: { id: 'hold-a', bin: 'sh', argv: ['-c', 'sleep 30', '{prompt}'] } })
    await gate.good('POST', 'runners?c=main', { body: { id: 'hold-b', bin: 'sh', argv: ['-c', 'sleep 30', '{prompt}'] } })
    await gate.good('PUT', 'settings?c=main', { body: { maxRunning: 1 } })
    const team = steps => [
      { name: 'Boss', cli: 'hold-a' },
      { name: 'W1', cli: 'hold-a', reportsTo: 'Boss', startStep: steps[0], maxStep: 2 },
      { name: 'W2', cli: 'hold-a', reportsTo: 'Boss', startStep: steps[1], maxStep: 2 },
      { name: 'W3', cli: 'hold-a', reportsTo: 'Boss', startStep: steps[2], maxStep: 2 },
    ]
    await gate.good('PUT', 'team?c=main', { body: { team: team([1, 1, 1]) } })
    await gate.good('PUT', 'escalation?c=main', { body: { scope: 'hive', ladder: [
      { cli: 'hold-a', model: 'base' }, { cli: 'hold-a', model: 'first' }, { cli: 'hold-b', model: 'second' },
    ], cap: null } })
    const made = []
    for (const [index, name] of ['W1', 'W2', 'W3'].entries()) {
      made.push(await gate.good('POST', 'tasks?c=main', { body: { title: `held task ${index + 1}`, assignee: name } }))
    }
    await until(async () => {
      const state = await gate.good('GET', 'state?c=main', {})
      return made.some(task => state.workers.some(worker => worker.taskId === task.id))
    }, 'the first held task to start')
    await gate.good('POST', 'stop-everything?c=main', { body: {} })

    const same = (await gate.good('GET', 'escalation?c=main', {})).bulkStart
    assert.equal(same.aboveStart, 3, 'three held tasks would start above the first step')
    assert.equal(same.words, '3 agents will start on hold-a · first.', 'one exact plain line with the count and the choice')
    const samePreview = await gate.good('POST', 'resume?c=main', { body: {} })
    assert.equal(samePreview.confirming, true)
    assert.equal(samePreview.words, same.words, 'the resume preview returns the same exact words')

    await gate.good('PUT', 'team?c=main', { body: { team: team([1, 2, 2]) } })
    const mixed = (await gate.good('GET', 'escalation?c=main', {})).bulkStart
    assert.equal(mixed.aboveStart, 3)
    assert.match(mixed.words, /1 agent will start on hold-a · first/)
    assert.match(mixed.words, /2 agents will start on hold-b · second/)
    assert.equal((mixed.words.match(/will start on/g) ?? []).length, 2, 'the mixed batch is grouped into two choices, not one line per task')
    const mixedPreview = await gate.good('POST', 'resume?c=main', { body: {} })
    assert.equal(mixedPreview.words, mixed.words, 'the mixed resume preview returns the grouped words')
    ok('the bulk-start words name the exact count and choice, and group mixed choices with the right counts')
  } finally { await gate.close(); rmSync(dir, { recursive: true, force: true }) }
}

{ // ---- 15. several attempts above the first step need one matching bulk approval; one or none needs none
  const dir = mkdtempSync(join(tmpdir(), 'escalation-attempts-approval-'))
  const gate = await startGate({ stateDir: join(dir, 'state') })
  try {
    const repo = join(dir, 'repo')
    mkdirSync(repo)
    const git = (...args) => execFileSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { encoding: 'utf8' }).trim()
    git('init', '-q', '-b', 'main'); writeFileSync(join(repo, 'readme.txt'), 'start\n'); git('add', '-A'); git('commit', '-q', '-m', 'start')
    await gate.good('POST', 'runners?c=main', { body: { id: 'attempt', bin: 'sh', argv: ['-c', 'sleep 20', '{prompt}'] } })
    await gate.good('PUT', 'team?c=main', { body: { team: [
      { name: 'Boss', cli: 'attempt' },
      { name: 'W1', cli: 'attempt', reportsTo: 'Boss', startStep: 1, maxStep: 2 },
      { name: 'W2', cli: 'attempt', reportsTo: 'Boss', startStep: 1, maxStep: 2 },
      { name: 'W3', cli: 'attempt', reportsTo: 'Boss', startStep: 0, maxStep: 2 },
    ] } })
    await gate.good('PUT', 'escalation?c=main', { body: { scope: 'hive', ladder: [
      { cli: 'attempt', model: 'base' }, { cli: 'attempt', model: 'one' }, { cli: 'attempt', model: 'two' },
    ], cap: null } })
    const project = await gate.good('POST', 'projects?c=main', { body: { name: 'approval project', cwd: repo, isolate: true } })
    const tasks = async () => (await gate.good('GET', 'tasks?c=main', {})).tasks
    const count = async () => (await tasks()).length
    const attemptBody = (title, attempts, key) => ({ title, description: 'same work for each attempt', project: project.id, attempts, attemptKey: key })

    const before = await count()
    const missing = await gate.ask('POST', 'tasks?c=main', { body: attemptBody('two above the first step', ['W1', 'W2'], 'bulk-two') })
    assert.equal(missing.status, 409, 'no approval means no attempt group')
    assert.equal(missing.value.confirmation, true)
    assert.equal(typeof missing.value.token, 'string')
    assert.ok(missing.value.token)
    assert.equal(missing.value.batch?.length, 2)
    assert.match(String(missing.value.words), /2 agents will start on attempt · one/)
    assert.equal(await count(), before, 'the refused request created nothing')

    // The batch changes after the first ask: the old token must not release it.
    await gate.good('PUT', 'team?c=main', { body: { team: [
      { name: 'Boss', cli: 'attempt' },
      { name: 'W1', cli: 'attempt', reportsTo: 'Boss', startStep: 1, maxStep: 2 },
      { name: 'W2', cli: 'attempt', reportsTo: 'Boss', startStep: 2, maxStep: 2 },
      { name: 'W3', cli: 'attempt', reportsTo: 'Boss', startStep: 0, maxStep: 2 },
    ] } })
    const changed = await gate.ask('POST', 'tasks?c=main', { body: { ...attemptBody('two above the first step', ['W1', 'W2'], 'bulk-two'), bulkApproval: missing.value.token } })
    assert.equal(changed.status, 409, 'a changed batch cannot reuse the old token')
    assert.equal(changed.value.confirmation, true)
    assert.equal(typeof changed.value.token, 'string')
    assert.ok(changed.value.token, 'a changed batch is offered a token for its own preview')
    assert.equal(await count(), before, 'the stale token created nothing')

    const created = await gate.good('POST', 'tasks?c=main', { body: { ...attemptBody('two above the first step', ['W1', 'W2'], 'bulk-two'), bulkApproval: changed.value.token } })
    assert.equal(created.group?.attempts?.length, 2, 'the matching token creates once')
    const createdCount = await count()
    assert.equal(createdCount, before + 3, 'one starting task and two attempts were made')
    const again = await gate.ask('POST', 'tasks?c=main', { body: { ...attemptBody('two above the first step', ['W1', 'W2'], 'bulk-two'), bulkApproval: changed.value.token } })
    if (again.status === 200) assert.equal(again.value.id, created.id)
    else assert.notEqual(again.status, 200)
    assert.equal(await count(), createdCount, 'the same token is not used to make a second group')

    const oneAbove = await gate.good('POST', 'tasks?c=main', { body: attemptBody('only one above the first step', ['W1', 'W3'], 'bulk-one') })
    assert.equal(oneAbove.group?.attempts?.length, 2, 'a batch with only one above-first attempt needs no token')
    await gate.good('PUT', 'escalation?c=main', { body: { scope: 'hive', ladder: null } })
    const noLadder = await gate.good('POST', 'tasks?c=main', { body: attemptBody('no ladder at all', ['W1', 'W2'], 'bulk-none') })
    assert.equal(noLadder.group?.attempts?.length, 2, 'a batch with no ladder needs no token either')
    ok('several attempts need a matching bulk approval when two or more would start above the first step; a changed batch is refused, one above-first and no-ladder batches need none')
  } finally { await gate.close(); rmSync(dir, { recursive: true, force: true }) }
}

{ // ---- 16. the builder's first tasks: if its plan cannot start them above the first step, they honestly need no token
  const dir = mkdtempSync(join(tmpdir(), 'escalation-builder-first-tasks-'))
  const stateDir = join(dir, 'state')
  const companyId = 'builder-first-work'
  mkdirSync(join(stateDir, 'companies', companyId), { recursive: true })
  writeFileSync(join(stateDir, 'companies', companyId, 'runners.json'), JSON.stringify([
    { id: 'builder-tool', bin: 'sh', argv: ['-c', 'sleep 30', '{prompt}'] },
  ]))
  // The step and hard fields are probes: if the builder can carry them, its first-task batch must ask for the token
  // below; if it cannot, every first task honestly starts on the first step and no token is needed.
  const plan = {
    name: 'Builder First Work',
    agents: [
      { name: 'First', role: 'private', runsOn: 'builder-tool', startStep: 1, maxStep: 1 },
      { name: 'Second', role: 'private', runsOn: 'builder-tool', startStep: 1, maxStep: 1 },
    ],
    firstTasks: [
      { title: 'first builder task', assignee: 'First', hard: true },
      { title: 'second builder task', assignee: 'Second', hard: true },
    ],
  }
  writeFileSync(join(stateDir, 'builder.json'), JSON.stringify({
    cli: 'builder-tool', model: 'm-builder', messages: [], busy: false,
    startedAt: new Date().toISOString(), company: 'main', plan,
  }))
  const gate = await startGate({ stateDir })
  try {
    await gate.good('POST', 'runners?c=main', { body: { id: 'builder-tool', bin: 'sh', argv: ['-c', 'sleep 30', '{prompt}'] } })
    await gate.good('PUT', 'escalation?c=main', { body: { scope: 'hive', ladder: [
      { cli: 'builder-tool', model: 'base' }, { cli: 'builder-tool', model: 'one' },
    ], cap: null } })
    await gate.good('PUT', 'queen/settings?c=main', { body: { cli: 'builder-tool', model: 'm-builder' } })
    const companies = async () => (await gate.good('GET', 'state?c=main', {})).companies.length
    const before = await companies()
    const asked = await gate.ask('POST', 'builder/create?c=main', { body: { startTasks: true } })

    if (asked.status === 409) {
      assert.equal(asked.value.confirmation, true)
      assert.equal(typeof asked.value.token, 'string')
      assert.ok(asked.value.token)
      assert.ok(Array.isArray(asked.value.batch) && asked.value.batch.length >= 2)
      assert.match(String(asked.value.words), /2 agents will start on builder-tool · one/)
      assert.equal(await companies(), before, 'the missing token created no collective')
      const created = await gate.good('POST', 'builder/create?c=main', { body: { startTasks: true, bulkApproval: asked.value.token } })
      const id = created.builder?.created?.id
      assert.ok(id, 'the matching token created the collective once')
      const tasks = (await gate.good('GET', `tasks?c=${id}`, {})).tasks
      assert.equal(tasks.length, 2)
      assert.ok(tasks.every(task => task.on), 'both first tasks started above the first step')
      const after = await companies()
      const again = await gate.ask('POST', 'builder/create?c=main', { body: { startTasks: true, bulkApproval: asked.value.token } })
      if (again.status === 200) assert.equal(again.value.builder?.created?.id, id)
      else assert.notEqual(again.status, 200)
      assert.equal(await companies(), after, 'the same token does not create the collective twice')
      ok('the builder refuses to start two first tasks above the first step without a matching bulk approval, then starts them once with it')
    } else {
      assert.equal(asked.status, 200, JSON.stringify(asked.value))
      const id = asked.value.builder?.created?.id
      assert.ok(id, 'the builder created the collective without a token')
      const tasks = (await gate.good('GET', `tasks?c=${id}`, {})).tasks
      assert.equal(tasks.length, 2)
      assert.ok(tasks.every(task => !task.on), 'with this plan model every first task honestly starts on the first step')
      ok('the builder plan cannot put first tasks above the first step, so every first task starts there and no bulk approval is asked')
    }
  } finally { await gate.close(); rmSync(dir, { recursive: true, force: true }) }
}

{ // ---- Wave 10: a new shared ladder also reaches the other collectives that follow it, and not one with its own
  const dir = mkdtempSync(join(tmpdir(), 'ladder-siblings-'))
  const gate = await startGate({ stateDir: join(dir, 'state') })
  // each collective's live board, caught as its ladder is read
  const boards = new Map(), { escalationView } = Board.prototype
  Board.prototype.escalationView = function () { boards.set(this.crew.stateDir, this); return escalationView.call(this) }
  try {
    const ids = {}
    for (const name of ['Follows', 'Also follows', 'Own way']) ids[name] = (await gate.good('POST', 'companies', { body: { name } })).id
    const all = ['main', ...Object.values(ids)]
    for (const c of all) for (const id of ['rung-a', 'rung-b', 'rung-c']) await gate.good('POST', `runners?c=${c}`, { body: { id, bin: 'sh', argv: ['-c', 'sleep 1', '{prompt}'] } })
    const old = ladderOf(['rung-a', 'rung-b'], 'old'), fresh = ladderOf(['rung-b', 'rung-c'], 'new'), own = ladderOf(['rung-a', 'rung-c'], 'own')
    await gate.good('PUT', 'escalation?c=main', { body: { scope: 'hive', ladder: old } })
    await gate.good('PUT', `escalation?c=${ids['Own way']}`, { body: { scope: 'collective', ladder: own } })
    // a proposal made for the old ladder waits on a task in every collective, with the counts that led to it
    const proposal = () => ({ id: 'E-1', from: 0, to: 1, fromStep: { ...old[0] }, toStep: { ...old[1] }, reason: 'Sent back twice.', kind: 'send-back', automatic: false })
    const waiting = {}
    for (const c of all) {
      const made = await gate.good('POST', `tasks?c=${c}`, { body: { title: `waits in ${c}` } })
      assert.deepEqual((await gate.good('GET', `escalation?c=${c}`, {})).escalation.effective, c === ids['Own way'] ? own : old)
      const board = boards.get(c === 'main' ? join(dir, 'state') : join(dir, 'state', 'companies', c)), task = board.get(made.id)
      task.escalationProposal = proposal()
      Object.assign(board.escalationState(task), { sendBacks: 2, outcomes: 1, awaitingRun: true, lastOutcomeKind: 'failed' })
      waiting[c] = { board, task, revision: board.revision }
    }
    // every collective read the shared file a moment ago; the change is made at once, within that same second
    const saved = await gate.good('PUT', 'escalation?c=main', { body: { scope: 'hive', ladder: fresh } })
    assert.deepEqual(saved.escalation.hive, fresh)
    const SKIP = 'The ladder changed, so the earlier proposal was not applied.'
    for (const c of ['main', ids.Follows, ids['Also follows']]) {
      const { board, task, revision } = waiting[c], state = task.escalation
      assert.equal(task.escalationProposal, undefined, `${c}: the stale proposal is gone`)
      assert.deepEqual([state.skipped.at(-1).kind, state.skipped.at(-1).reason], ['ladder', SKIP], c); assert.equal(state.skipped.length, 1, `${c}: said once`)
      assert.deepEqual([state.sendBacks, state.outcomes, state.awaitingRun, 'lastOutcomeKind' in state], [0, 0, false, false], `${c}: the counts start again`)
      assert.ok(board.revision > revision, `${c}: and it is saved`)
      const seen = (await gate.good('GET', `escalation?c=${c}`, {})).escalation
      assert.deepEqual(seen.hive, fresh, `${c}: reads the new shared ladder at once`); assert.deepEqual(seen.effective, fresh, c); assert.equal(seen.override, null, c)
      assert.equal((await gate.good('GET', `state?c=${c}`, {})).tasks.find(entry => entry.id === task.id).escalationProposal, undefined, `${c}: the page no longer offers it`)
    }
    { // the one with a ladder of its own keeps its proposal, its counts and its ladder
      const { board, task, revision } = waiting[ids['Own way']], state = task.escalation
      assert.deepEqual(task.escalationProposal, proposal())
      assert.deepEqual([state.sendBacks, state.outcomes, state.awaitingRun, state.lastOutcomeKind, state.skipped.length], [2, 1, true, 'failed', 0])
      assert.equal(board.revision, revision, 'nothing of it was saved again')
      assert.deepEqual((await gate.good('GET', `escalation?c=${ids['Own way']}`, {})).escalation.effective, own)
      assert.equal((await gate.good('GET', `state?c=${ids['Own way']}`, {})).tasks.find(entry => entry.id === task.id).escalationProposal.id, 'E-1')
    }
    // a change to one collective's own ladder is that collective's alone, and a follower with nothing to clear is not saved
    const quiet = waiting[ids.Follows].board.revision
    await gate.good('PUT', `escalation?c=${ids['Own way']}`, { body: { scope: 'collective', ladder: ladderOf(['rung-c', 'rung-a'], 'own') } })
    assert.equal(waiting[ids['Own way']].task.escalationProposal, undefined, 'its own change clears its own proposal')
    await gate.good('PUT', 'escalation?c=main', { body: { scope: 'hive', ladder: old } })
    assert.equal(waiting[ids.Follows].board.revision, quiet, 'a follower with no proposal and no counts is left unsaved')
    assert.deepEqual((await gate.good('GET', `escalation?c=${ids.Follows}`, {})).escalation.effective, old, 'and still reads the newest shared ladder')
    assert.deepEqual(JSON.parse(readFileSync(join(dir, 'state', 'escalation.json'), 'utf8')).hive, old, 'the shared file holds what was last saved, once')
    ok('Wave 10: a new shared ladder clears stale proposals in every collective that follows it and is read there at once; one with its own ladder is untouched')
  } finally { Board.prototype.escalationView = escalationView; await gate.close(); rmSync(dir, { recursive: true, force: true }) }
}

console.log(`\n${passed} checks passed`)
