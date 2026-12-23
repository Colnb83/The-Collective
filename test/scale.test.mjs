// A board of thousands of tasks: the index of parts, the monthly totals, and the status answer when nothing has changed.
// Run with: node test/scale.test.mjs
import './tidy.mjs'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { Board } from '../lib/board.js'
import { Crew } from '../lib/crew.js'
import { apply } from '../lib/index.js'

let passed = 0
const ok = name => { passed++; console.log(`ok   ${name}`) }
const at = '2026-01-01T00:00:00.000Z'
const taskOf = (n, parent, more = {}) => ({ id: `T-${n}`, title: `task ${n}`, description: '', status: 'done', assignee: 'W1', parent, createdBy: 'you', createdAt: at, updatedAt: at, thread: [], runs: [], sessions: {}, seen: {}, ...more })
const month = new Date().toISOString().slice(0, 7), earlier = '2020-02'
const runOf = (id, more = {}) => ({ id, name: id, cli: 'fake', parent: { kind: 'board', id: 'board' }, root: 'board', status: 'done', startedAt: `${month}-01T00:00:00.000Z`, count: 0, task: 'work', ...more })
const save = (dir, file, value) => writeFileSync(join(dir, file), JSON.stringify(value))

{ // ---- parts, against a full scan
  const dir = mkdtempSync(join(tmpdir(), 'scale-parts-'))
  // T-1 to T-20 on top, the rest five to a parent, and one chain 200 deep
  const tasks = Array.from({ length: 6000 }, (_, i) => taskOf(i + 1, i < 20 ? undefined : `T-${Math.floor(i / 5)}`))
  for (let n = 6001; n <= 6200; n++) tasks.push(taskOf(n, `T-${n - 1}`))
  save(dir, 'board.json', { tasks, counter: tasks.length })
  const board = new Board(new Crew({ stateDir: dir }))
  const scan = id => board.list().filter(task => task.parent === id)
  const walk = task => { const tree = [task]; for (let i = 0; i < tree.length && tree.length < 5000; i++) tree.push(...scan(tree[i].id)); return tree }
  const ids = list => list.map(task => task.id)
  const same = () => { for (const task of board.list()) if (Number(task.id.slice(2)) % 7 === 0 || Number(task.id.slice(2)) < 60) assert.deepEqual(ids(board.children(task.id)), ids(scan(task.id)), task.id) }
  same()
  for (const id of ['T-1', 'T-4', 'T-19', 'T-6000']) assert.deepEqual(ids(board.treeOf(board.get(id))), ids(walk(board.get(id))), `the tree of ${id}`)
  assert.equal(board.below(board.get('T-6000')).length, 200)
  assert.deepEqual(ids(board.children(undefined)), ids(scan(undefined)), 'the top tasks')

  const part = board.create({ title: 'a new part', parent: 'T-4', by: 'you' })
  assert.equal(board.children('T-4').at(-1), part); same()
  board.children('T-4').length = 0
  assert.ok(board.children('T-4').includes(part), 'the caller gets a list of its own')
  board.tasks.delete(part.id); assert.ok(!board.children('T-4').includes(part)); same()
  const moved = board.get('T-30'); moved.parent = 'T-9'; board.tasks.reindex()
  assert.ok(board.children('T-9').includes(moved)); same()
  board.tasks.set('T-21', { ...board.get('T-21') }); same()
  moved.parent = moved.id; board.tasks.reindex()
  assert.deepEqual(board.treeOf(moved).filter(task => task === moved).length, 1, 'a task under itself is walked once')
  board.stop(); rmSync(dir, { recursive: true, force: true })
  ok('6,200 tasks: parts and trees are what a full scan finds, in the same order, after adding, removing, replacing and moving')
}

{ // ---- monthly totals, against a full recount
  const dir = mkdtempSync(join(tmpdir(), 'scale-totals-'))
  save(dir, 'team.json', [{ name: 'W1', cli: 'fake' }, { name: 'W2', cli: 'fake' }])
  save(dir, 'workers.json', Array.from({ length: 2500 }, (_, i) => runOf(`w${i}`, { [i % 3 ? 'member' : 'actsFor']: i % 2 ? 'W1' : 'W2', costUsd: i % 5 ? i / 1000 : undefined, startedAt: `${i % 4 ? month : earlier}-03T00:00:00.000Z` })))
  const crew = new Crew({ stateDir: dir }), board = new Board(crew)
  const recount = (what, names = ['W1', 'W2', 'Renamed', 'Nobody']) => {
    for (const when of [month, earlier, '2019-12']) {
      const runs = crew.list().filter(worker => worker.startedAt.startsWith(when)), usd = list => list.reduce((sum, worker) => sum + (worker.costUsd || 0), 0)
      assert.equal(board.spendAll(when), usd(runs), `${what}: all, ${when}`)
      for (const name of names) {
        const own = runs.filter(worker => (worker.member ?? worker.actsFor) === name)
        assert.equal(board.spend(name, when), usd(own), `${what}: ${name}, ${when}`); assert.equal(board.runsThisMonth(name, when), own.length, `${what}: runs of ${name}, ${when}`)
      }
    }
  }
  recount('as loaded')
  assert.ok(board.spend('W1') > 0 && board.runsThisMonth('W2') > 0)
  const second = new Board(crew) // another board on the same runs sees the same changes
  crew.get('w1').costUsd = 12.34; recount('a cost changed'); assert.equal(second.spendAll(), board.spendAll())
  crew.workers.set('helper', runOf('helper', { actsFor: 'W1' })); recount('a helper started')
  crew.get('helper').costUsd = 0.1; crew.get('helper').costUsd = 0.3; recount('a helper reported its cost twice')
  crew.setTeam([{ name: 'Renamed', was: 'W1', cli: 'fake' }, { name: 'W2', cli: 'fake' }]); recount('an agent was renamed')
  assert.equal(board.spend('W1'), 0)
  const runs = crew.list().length
  assert.ok(runs < 2501, 'the save let go of old runs'); recount('old runs were let go')
  crew.workers.delete('w1'); recount('a run was removed')
  crew.get('w2').startedAt = `${earlier}-28T23:59:59.999Z`; recount('a run of another month')
  assert.equal(board.spendAll('2099-01'), 0, 'a new month starts at nothing')
  assert.equal(JSON.parse(JSON.stringify(crew.get('helper'))).costUsd, 0.3, 'a watched run is still saved whole')
  let reads = 0
  const list = crew.list; crew.list = () => { reads++; return list.call(crew) }
  for (let i = 0; i < 100; i++) { board.spend('W2'); board.spendAll(); board.runsThisMonth('W2') }
  assert.equal(reads, 0, 'asking again does not go through the runs')
  board.stop(); second.stop(); crew.close(); rmSync(dir, { recursive: true, force: true })
  ok('2,500 runs: spend and run counts equal a full recount after a cost, a helper, a rename, a removed run and a new month')
}

{ // ---- summaries: only the changed task's is built again, and every one equals a summary built afresh
  const dir = mkdtempSync(join(tmpdir(), 'scale-summaries-'))
  save(dir, 'team.json', [{ name: 'W1', cli: 'fake' }, { name: 'W2', cli: 'fake' }, { name: 'Boss', cli: 'codex' }])
  save(dir, 'workers.json', [runOf('w1', { member: 'W1' })])
  save(dir, 'board.json', { tasks: Array.from({ length: 6700 }, (_, i) => taskOf(i + 1, i < 20 ? undefined : `T-${Math.floor(i / 5)}`, { status: i % 3 ? 'done' : 'in_progress' })), counter: 6700 })
  const crew = new Crew({ stateDir: dir }), board = new Board(crew), T = id => board.get(id)
  let built = []
  const build = board.buildSummary
  board.buildSummary = task => { built.push(task.id); return build.call(board, task) }
  let before = board.list().map(task => board.summary(task))
  assert.equal(built.length, 6700)
  // looks at every task again: exactly the ids in `expected` were built, all others are the very same object
  const only = (what, expected, change) => {
    change(); built = []
    const after = board.list().map(task => board.summary(task))
    assert.deepEqual(built, expected, `${what}: only these are built again`)
    after.forEach((view, i) => { if (expected.includes(view.id)) assert.notEqual(view, before[i], what); else assert.equal(view, before[i], `${what}: ${view.id} is reused`) })
    for (const id of new Set([...expected, 'T-1', 'T-6700'])) assert.deepEqual(board.summary(T(id)), build.call(board, T(id)), `${what}: ${id} is right`)
    before = after
  }
  only('nothing', [], () => {})
  only('a save', [], () => { board.save(); board.saveNow() })
  only('a title', ['T-3000'], () => board.update('T-3000', { title: 'renamed', by: 'you' }))
  assert.equal(before[2999].title, 'renamed')
  only('a comment', ['T-3001'], () => board.note(T('T-3001'), 'W1', 'comment', 'hello'))
  assert.equal(before[3000].comments, 1)
  only('waiting', ['T-3002'], () => { T('T-3002').waiting = 'for a place' })
  assert.equal(before[3001].waiting, 'for a place')
  only('no longer waiting', ['T-3002'], () => { delete T('T-3002').waiting })
  only('a run named on the task, not going', ['T-3004'], () => { T('T-3004').activeRun = 'w1' })
  assert.equal(before[3003].running, undefined)
  only('the run going, the task untouched', ['T-3004'], () => { crew.get('w1').status = 'running' })
  assert.equal(before[3003].running, 'w1')
  only('the run over, the task untouched', ['T-3004'], () => { crew.get('w1').status = 'done' })
  assert.equal(before[3003].running, undefined)
  // each field written straight to the task, with no save and no new updatedAt
  const step = model => ({ cli: 'fake', model })
  const proposal = { id: 'E-1', fromStep: step('a'), toStep: step('b'), reason: 'sent back twice', kind: 'send-back', automatic: false }
  for (const [what, change] of Object.entries({
    status: task => { task.status = 'todo' }, assignee: task => { task.assignee = 'W2' }, goal: task => { task.goal = 'G-1' }, project: task => { task.project = 'P-1' }, hard: task => { task.hard = true },
    updatedAt: task => { task.updatedAt = '2026-02-02T00:00:00.000Z' }, copy: task => { task.copy = { branch: 'b1' } }, branch: task => { task.copy.branch = 'b2' }, merged: task => { task.copy.merged = true },
    proposal: task => { task.escalationProposal = proposal }, 'proposal step': task => { proposal.toStep.model = 'c' }, 'no proposal': task => { delete task.escalationProposal },
    'stopped by the owner': task => { task.stoppedByOwner = true }, 'set aside': task => { task.setAside = { at } }, 'taken up again': task => { delete task.setAside },
    blocked: task => { task.status = 'blocked' }, 'its last words': task => { task.thread.push({ n: 1, at, by: 'W2', kind: 'comment', text: 'stuck' }) }, 'other words': task => { task.thread[0].text = 'still stuck' },
    'why it moved': task => { task.thread.push({ n: 2, at, by: 'W2', kind: 'status', text: 'in progress → blocked: no key' }) }, 'a failed run': task => { task.runs.push('w1'); task.failed = { run: 'w1', why: 'disk', words: 'full' } },
    'why it failed': task => { task.failed.words = 'very full' }, 'a later run': task => { task.runs.push('w9') }, parent: task => { task.parent = undefined; board.tasks.reindex() },
  })) only(what, ['T-6699'], () => change(T('T-6699')))
  // what a summary takes from elsewhere: the task above and its agent, the group, the ladder
  only('a part handed in', ['T-6690'], () => { T('T-6690').status = 'in_review' })
  const above = T(T('T-6690').parent)
  only('its boss can check it', [above.id, 'T-6690'], () => { above.status = 'todo'; above.assignee = 'Boss' })
  assert.equal(before[6689].ownersToCheck, undefined)
  only('its boss is paused', ['T-6690'], () => { crew.member('Boss').paused = true })
  assert.equal(before[6689].ownersToCheck, true)
  only('a group', ['T-6601', 'T-6602'], () => { T('T-6601').group = { attempts: ['T-6602'] }; Object.assign(T('T-6602'), { attemptOf: 'T-6601', parent: undefined }); board.tasks.reindex() })
  assert.equal(before[6600].group.state, 'none_finished'); assert.ok(before[6601].acceptWhy)
  only('an attempt waiting for a place', ['T-6601'], () => { T('T-6602').queued = true })
  assert.equal(before[6600].group.state, 'running')
  only('a settled group', ['T-6601', 'T-6602'], () => { T('T-6601').group.closed = 'dropped' })
  assert.ok(before[6601].settledWhy)
  board.settings.escalation = { override: [step('small'), step('big')], cap: null }
  const all = board.list().map(task => board.summary(task))
  assert.equal(all[6698].on, 'fake · big', 'a new ladder shows on a hard task')
  board.list().forEach((task, i) => assert.deepEqual(all[i], build.call(board, task), task.id))
  board.stop(); crew.close(); rmSync(dir, { recursive: true, force: true })
  ok('6,700 tasks: a change, or a run starting or stopping, builds one summary again and hands out the others as they were')
}

{ // ---- GET state when nothing has changed
  const dir = mkdtempSync(join(tmpdir(), 'scale-state-'))
  save(dir, 'team.json', [{ name: 'W1' }, { name: 'W2' }])
  save(dir, 'workers.json', [runOf('w1', { member: 'W1', costUsd: 1 }), runOf('w2', { member: 'W2' })])
  save(dir, 'board.json', { tasks: Array.from({ length: 6000 }, (_, i) => taskOf(i + 1, i < 20 ? undefined : `T-${Math.floor(i / 5)}`)), counter: 6000 })
  const boards = new Set(), real = Board.prototype.summary, agents = Board.prototype.agents
  let built = 0, summed = 0
  Board.prototype.summary = function (task) { summed++; return real.call(this, task) }
  Board.prototype.agents = function () { built++; boards.add(this); return agents.call(this) }
  let handler, shutDown
  await apply({
    logger: { warn() {}, info() {} }, agents: { list: () => [], get: () => undefined }, on() {}, get: () => undefined,
    webServer: { getOrigin: () => 'http://127.0.0.1:3080', register: entry => { handler = entry.handler; return () => {} } }, effect: make => { shutDown = make() },
  }, { stateDir: dir, toolCheckTimeoutMs: 400 })
  const ask = async (method, path, { body, pass } = {}) => {
    const headers = { host: '127.0.0.1:3080', ...(pass ? { 'x-crew-ticket': pass } : { 'x-crew-request': '1' }) }
    let text = '', status
    await handler(Object.assign(Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []), { method, url: `/crew/api/${path}`, headers, socket: { remoteAddress: '127.0.0.1' } }), { writeHead: code => { status = code }, end: chunk => { text += chunk ?? '' } })
    assert.equal(status, 200, text)
    return JSON.parse(text)
  }
  const first = await ask('GET', 'state'), board = [...boards][0], crew = board.crew
  assert.equal(first.tasks.length, 6000)
  // A new field of the state must also be in stateStamp (lib/index.js), or the page would not hear of its changes.
  assert.deepEqual(Object.keys(first).sort(), ['agents', 'approvals', 'builder', 'bulkStart', 'clis', 'companies', 'company', 'disk', 'dsh', 'escalation', 'goals', 'loopLimit', 'maxRunMinutes', 'maxRunning', 'modelBook', 'now', 'pageVersion', 'projects', 'queen',
    'quietMinutes', 'rankNames', 'ranks', 'routines', 'rules', 'runners', 'sessions', 'settings', 'spendUsd', 'statuses', 'tag', 'tasks', 'team', 'voice', 'workers'].filter(key => key in first).sort())
  let tag = first.tag
  const quiet = async what => { built = summed = 0; assert.deepEqual(await ask('GET', `state?since=${tag}`), { same: true, tag }, what); assert.equal(built + summed, 0, `${what}: the state was not built`) }
  const news = async (what, change, check) => {
    await change()
    const next = await ask('GET', `state?since=${tag}`)
    assert.equal(next.same, undefined, `${what}: a new state is sent`); assert.notEqual(next.tag, tag); check?.(next)
    tag = next.tag; await quiet(`after ${what}`)
  }
  await quiet('nothing changed')
  const T = id => board.get(id)
  await news('a comment', () => ask('POST', 'tasks/T-7/comments', { body: { text: 'hello', quiet: true } }), next => assert.equal(next.tasks[6].comments, 1))
  await news('a title', () => ask('PATCH', 'tasks/T-8', { body: { title: 'renamed' } }), next => assert.equal(next.tasks[7].title, 'renamed'))
  await news('a new task', () => ask('POST', 'tasks', { body: { title: 'one more' } }), next => assert.equal(next.tasks.length, 6001))
  await news('a field moved without a save', () => { T('T-9').waiting = 'for something' }, next => assert.equal(next.tasks[8].waiting, 'for something'))
  await news('a cost', () => { crew.get('w1').costUsd = 2.5 }, next => { assert.equal(next.spendUsd, 2.5); assert.equal(next.agents[0].spendUsd, 2.5) })
  await news('a run\'s activity', () => crew.add(crew.get('w2'), { kind: 'say', text: 'half way' }), next => assert.equal(next.workers[1].lastLine, 'half way'))
  await news('a run going', () => { crew.get('w2').status = 'running' }, next => assert.equal(next.companies[0].working, 1))
  await news('a running run\'s phase', () => { crew.get('w2').phase = 'thinking' }, next => assert.equal(next.workers[1].phase, 'thinking'))
  crew.get('w2').status = 'done'; tag = (await ask('GET', 'state')).tag
  await news('the queen\'s view', () => ask('PUT', 'queen/settings', { body: { instructions: 'Be brief.' } }), next => assert.equal(next.queen.settings.instructions, 'Be brief.'))
  await news('something to check, on the queen\'s list', () => ask('PATCH', 'tasks/T-10', { body: { status: 'in_review' } }), next => assert.ok(next.queen.morning.some(entry => entry.taskId === 'T-10')))
  await news('a question to the queen', () => ask('POST', 'queen/chat', { body: { text: 'stop everything' } }), next => assert.equal(next.queen.confirming, true))
  await news('another collective', () => ask('POST', 'companies', { body: { name: 'Second' } }), next => assert.equal(next.companies.length, 2))
  await news('a task stuck in another collective', async () => { const { id } = await ask('POST', 'tasks?c=second', { body: { title: 'elsewhere' } }); await ask('PATCH', `tasks/${id}?c=second`, { body: { status: 'blocked' } }) }, next => assert.equal(next.companies[1].needs, 1))
  const approval = { id: 'A-1', by: 'W1', kind: 'ask', text: 'May I?', status: 'pending', at }
  await news('a question', () => { board.approvals.set('A-1', approval) }, next => assert.equal(next.approvals.length, 1))
  await news('its answer', () => { approval.status = 'approved'; approval.answeredAt = new Date().toISOString() }, next => assert.equal(next.approvals[0].status, 'approved'))
  await news('an answer a day old', () => { approval.answeredAt = at }, next => assert.equal(next.approvals.length, 0))
  await news('the settings', () => ask('PUT', 'settings', { body: { budgetUsd: 50 } }), next => assert.equal(next.settings.budgetUsd, 50))
  await news('the team', () => ask('PUT', 'team', { body: { team: [{ name: 'W1', role: 'Lead' }, { name: 'W2' }] } }), next => assert.equal(next.team[0].role, 'Lead'))
  await news('a goal', () => ask('POST', 'goals', { body: { title: 'Ship it' } }), next => assert.equal(next.goals.length, 1))

  // an agent sees only its corner, so the owner's tag never answers it, nor its tag the owner
  crew.get('w2').status = 'running'; crew.tickets.set('pass-of-w2', 'w2')
  const owners = await ask('GET', 'state')
  const agents2 = await ask('GET', `state?since=${owners.tag}`, { pass: 'pass-of-w2' })
  assert.equal(agents2.same, undefined); assert.equal(agents2.queen, undefined); assert.notEqual(agents2.tag, owners.tag)
  tag = owners.tag; await quiet('after an agent asked')
  assert.equal((await ask('GET', `state?since=${agents2.tag}`)).same, undefined)
  assert.deepEqual(await ask('GET', `state?since=${agents2.tag}`, { pass: 'pass-of-w2' }), { same: true, tag: agents2.tag })
  crew.get('w2').status = 'done'
  Board.prototype.summary = real; Board.prototype.agents = agents
  await shutDown(); rmSync(dir, { recursive: true, force: true })
  ok('an unchanged state is answered without being built; every kind of change sends a new one; an agent never gets the owner\'s answer')
}

console.log(`\n${passed} checks passed`)
process.exit(0)
