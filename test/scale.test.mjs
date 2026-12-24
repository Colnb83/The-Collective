// A board of thousands of tasks: the index of parts, the monthly totals, and the status answer when nothing has changed.
// Run with: node test/scale.test.mjs
import { ownerToken } from './tidy.mjs'
import assert from 'node:assert/strict'
import childProcess from 'node:child_process'
import fs, { existsSync, mkdirSync, mkdtempSync, promises, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { Board, MAX_THREAD, STATUSES, THREAD_HEAD_KEEP } from '../lib/board.js'
import { Crew } from '../lib/crew.js'
import { apply } from '../lib/index.js'
import { writeJson, writeJsonAsync } from '../lib/store.js'
import { copyUsage } from '../lib/workspace.js'

let passed = 0
const ok = name => { passed++; console.log(`ok   ${name}`) }
const until = async (what, check) => { for (const end = Date.now() + 15_000; !check();) { assert.ok(Date.now() < end, `waited too long for ${what}`); await new Promise(resolve => setImmediate(resolve)) } }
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
  const pageToken = ownerToken(dir)
  const ask = async (method, path, { body, pass, headers: more, expect = 200 } = {}) => {
    const headers = { host: '127.0.0.1:3080', ...(pass ? { 'x-crew-ticket': pass } : { 'x-crew-request': '1', 'x-crew-owner-token': pageToken }), ...more }
    let text = '', status
    await handler(Object.assign(Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []), { method, url: `/crew/api/${path}`, headers, socket: { remoteAddress: '127.0.0.1' } }), { writeHead: code => { status = code }, end: chunk => { text += chunk ?? '' } })
    assert.equal(status, expect, text)
    return JSON.parse(text)
  }
  const first = await ask('GET', 'state'), board = [...boards][0], crew = board.crew
  assert.equal(first.tasks.length, 6000)
  // A new field of the state must also be in stateStamp (lib/index.js), or the page would not hear of its changes.
  // `builder` is only there while the collective builder is open.
  assert.deepEqual(Object.keys(first).sort(), ['agents', 'approvals', 'bulkStart', 'clis', 'companies', 'company', 'copyDisk', 'disk', 'dsh', 'escalation', 'goals', 'loopLimit', 'maxRunMinutes', 'maxRunning', 'modelBook', 'now', 'pageVersion', 'projects', 'queen',
    'quietMinutes', 'rankNames', 'ranks', 'routines', 'rules', 'runners', 'sessions', 'settings', 'spendUsd', 'statuses', 'tag', 'tasks', 'team', 'toolLimits', 'voice', 'workHealth', 'workers'].sort())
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

  // the disk the copies use: measured only when the owner asks for the list, and the state only repeats the result
  const copies = join(dir, 'copies'), readdir = promises.readdir
  let walks = 0
  promises.readdir = (path, ...rest) => { if (path === copies) walks++; return readdir(path, ...rest) }
  for (const [id, size] of [['T-7', 1 << 20], ['T-9999', 2 << 20]]) { mkdirSync(join(copies, id, 'target'), { recursive: true }); writeFileSync(join(copies, id, 'target', 'out'), Buffer.alloc(size)) }
  for (const who of [{ pass: 'pass-of-w2' }, { pass: 'pass-of-w2', headers: { 'x-crew-request': '1' } }, { headers: { 'x-crew-request': '' } }, { headers: { origin: 'http://elsewhere.example' } }]) await ask('GET', 'copies?refresh=1', { ...who, expect: 403 })
  // the health counts: right on a large board, with no summary, no list of agents and no look at the copies
  T('T-11').status = 'blocked'; T('T-12').queued = true; built = summed = 0
  const health = await ask('GET', 'health')
  assert.equal(built + summed, 0, 'health builds no summaries')
  const { uptimeSeconds, stateFiles, recent24h, stalled, workHealth, teamBalance, activeCopies, backups, ...counts } = health
  assert.deepEqual(counts, { tasksByStatus: Object.fromEntries(STATUSES.map(status => [status, board.list().filter(task => task.status === status).length])), running: 1, queued: 1, blocked: 1, maxRunning: crew.maxRunning, toolLimits: {} })
  assert.ok(counts.tasksByStatus.done > 5900 && Number.isInteger(uptimeSeconds)); assert.deepEqual(Object.keys(stateFiles), ['board.json', 'workers.json'])
  for (const key of ['runs', 'done', 'failed', 'stopped']) assert.equal(typeof recent24h[key], 'number', key)
  assert.ok(recent24h.byTool && typeof recent24h.byTool === 'object')
  // the stalled workers and the last day's work, counted once and passed on whole, after everything that was there
  assert.deepEqual(Object.keys(health), ['tasksByStatus', 'running', 'queued', 'blocked', 'maxRunning', 'toolLimits', 'stateFiles', 'uptimeSeconds', 'recent24h', 'stalled', 'workHealth', 'teamBalance', 'activeCopies', 'backups'])
  assert.deepEqual(Object.keys(workHealth), ['stalled', 'workRatio24h']); assert.deepEqual(stalled, workHealth.stalled)
  assert.equal(stalled.length, 1); assert.deepEqual(Object.keys(stalled[0]), ['member', 'runMinutes', 'quietMinutes']); assert.equal(stalled[0].member, 'W2')
  assert.ok(Number.isInteger(stalled[0].runMinutes) && Number.isInteger(stalled[0].quietMinutes) && stalled[0].quietMinutes >= 0)
  assert.deepEqual(workHealth.workRatio24h, { total: 2, done: 1, cancelled: 0, blocked: 0, inReview: 1, docOrTestOnly: 0, productCode: 0 }, 'T-8 was renamed and T-10 went to be checked today; the thousands not touched since January do not count')
  const counting = Board.prototype.workHealth; let counts24h = 0
  Board.prototype.workHealth = function () { counts24h++; return { stalled: [{ member: 'W9', taskId: 'T-3', runMinutes: 95, quietMinutes: 2 }], workRatio24h: { total: 1 } } }
  try {
    const sent = await ask('GET', 'health')
    assert.equal(counts24h, 1, 'health counts once'); assert.deepEqual(sent.stalled, [{ member: 'W9', taskId: 'T-3', runMinutes: 95, quietMinutes: 2 }]); assert.deepEqual(sent.workHealth, { stalled: sent.stalled, workRatio24h: { total: 1 } })
    for (const who of [{ pass: 'pass-of-w2' }, { headers: { 'x-crew-request': '' } }]) { const refused = await ask('GET', 'health', { ...who, expect: 403 }); assert.deepEqual(Object.keys(refused), ['error']) }
    assert.equal(counts24h, 1, 'nobody else has it counted')
  } finally { Board.prototype.workHealth = counting }
  // the snapshots: health repeats what the board last saw, and never looks into the backup folder itself, however often it is asked
  assert.deepEqual(backups, { count: 0, newestAt: null })
  const taken = [await board.takeBackup(), await board.takeBackup({ auto: true })]
  {
    const watched = ['readdirSync', 'existsSync', 'statSync', 'lstatSync', 'readFileSync', 'openSync', 'realpathSync', 'opendirSync', 'accessSync'], was = Object.fromEntries(watched.map(name => [name, fs[name]])), wasAsync = { readdir: promises.readdir, stat: promises.stat, lstat: promises.lstat }
    const inBackups = [], folders = []
    const note = (call, path) => { if (String(path).startsWith(board.backupDir)) inBackups.push(`${call} ${path}`); if (call === 'readdirSync' || call === 'opendirSync') folders.push(`${call} ${path}`) }
    for (const name of watched) fs[name] = (path, ...rest) => { note(name, path); return was[name](path, ...rest) }
    for (const name of Object.keys(wasAsync)) promises[name] = (path, ...rest) => { note(name, path); return wasAsync[name](path, ...rest) }
    syncBuiltinESMExports()
    const listing = board.listBackups; let listed = 0
    board.listBackups = () => { listed++; return listing.call(board) }
    let answers
    try { answers = [await ask('GET', 'health'), await ask('GET', 'health?hours=1'), await ask('GET', 'health/export'), ...await Promise.all(Array.from({ length: 20 }, () => ask('GET', 'health')))] } finally { Object.assign(fs, was); Object.assign(promises, wasAsync); syncBuiltinESMExports(); delete board.listBackups }
    assert.deepEqual(inBackups, [], 'health reads nothing in the backup folder'); assert.deepEqual(folders, [], 'health lists no folder with readdirSync'); assert.equal(listed, 0, 'health does not list the snapshots')
    for (const answer of answers) assert.deepEqual(answer.backups, { count: 2, newestAt: taken[1].createdAt })
    assert.deepEqual(board.listBackups().map(entry => entry.filename), [taken[1].filename, taken[0].filename], 'and the folder holds what health said')
  }
  // the folder changed behind the board's back: health keeps the last count until the board next lists, takes or prunes
  rmSync(join(board.backupDir, taken[1].filename))
  assert.deepEqual((await ask('GET', 'health')).backups, { count: 2, newestAt: taken[1].createdAt })
  assert.equal((await ask('GET', 'backups')).backups.length, 1); assert.deepEqual((await ask('GET', 'health')).backups, { count: 1, newestAt: taken[0].createdAt })
  rmSync(board.backupDir, { recursive: true }); assert.equal(board.pruneBackups(), 0); assert.deepEqual((await ask('GET', 'health')).backups, { count: 0, newestAt: null })
  const stats = { windowMs: 86400000, runs: 4, done: 2, failed: 1, stopped: 1, byTool: { claude: { runs: 4, done: 2, failed: 1, stopped: 1 } } }
  board.recentStats = () => stats; built = summed = 0
  assert.deepEqual((await ask('GET', 'health')).recent24h, stats, 'health passes on what the board counted')
  assert.equal(built + summed, 0, 'the last day is not counted from summaries'); delete board.recentStats
  T('T-11').status = 'done'; delete T('T-12').queued
  crew.get('w2').status = 'done'
  const unmeasured = await ask('GET', 'state'); tag = unmeasured.tag
  assert.equal(unmeasured.copyDisk, null); assert.ok(Array.isArray(unmeasured.disk)); await quiet('nothing measured')
  assert.equal(walks, 0, 'neither a refused request nor the state nor health measures')
  assert.deepEqual(await ask('GET', 'copies'), { copies: [], measuredAt: null, scanning: true, unreadable: false })
  let list
  const listed = async () => { for (const end = Date.now() + 15_000; (list = await ask('GET', 'copies')).scanning;) { assert.ok(Date.now() < end, 'waited too long for the sizes'); await new Promise(resolve => setTimeout(resolve, 2)) } }
  await news('the copies measured', listed, next => { assert.deepEqual(next.copyDisk, { count: 2, totalMb: 3, at: list.measuredAt }); assert.deepEqual(next.disk, unmeasured.disk) })
  assert.deepEqual(list.copies, [{ id: 'T-9999', status: 'no longer on the board', totalMb: 2, targetMb: 2, targetMwMb: 0 }, { id: 'T-7', status: T('T-7').status, totalMb: 1, targetMb: 1, targetMwMb: 0 }])
  assert.equal(walks, 1)
  assert.deepEqual(await ask('GET', 'copies?refresh=1'), { ...list, scanning: true }); await listed(); assert.equal(walks, 2)
  // a folder that cannot be read: the earlier sizes with a note, or an error when there are none
  const before = list
  renameSync(copies, `${copies}-aside`); writeFileSync(copies, ''); await ask('GET', 'copies?refresh=1'); await listed()
  const { note, ...kept } = list
  assert.deepEqual(kept, { ...before, unreadable: true }); assert.match(note, /could not be read/)
  assert.deepEqual((await ask('GET', 'state')).copyDisk, { count: 2, totalMb: 3, at: before.measuredAt })
  rmSync(copies); renameSync(`${copies}-aside`, copies); await ask('GET', 'copies?refresh=1'); await listed()
  assert.equal(list.unreadable, false); assert.equal('note' in list, false)
  writeFileSync(join(dir, 'companies', 'second', 'copies'), '')
  assert.deepEqual(await ask('GET', 'copies?c=second'), { copies: [], measuredAt: null, scanning: true, unreadable: false })
  await until('the second folder to be tried', () => !copyUsage(join(dir, 'companies', 'second', 'copies')).scanning)
  assert.deepEqual(await ask('GET', 'copies?c=second', { expect: 503 }), { error: 'The copies folder could not be read.' })
  promises.readdir = readdir
  Board.prototype.summary = real; Board.prototype.agents = agents
  await shutDown(); rmSync(dir, { recursive: true, force: true })
  ok('an unchanged state is answered without being built; every kind of change sends a new one; an agent never gets the owner\'s answer; only the owner\'s own question measures the copies; health only counts')
}

// ---- saving in the background
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const parsed = (...path) => JSON.parse(readFileSync(join(...path), 'utf8'))
const settled = async owner => { await until('the timer', () => owner.saving); await until('the write', () => !owner.saving) }
const leftovers = dir => readdirSync(dir).filter(name => name.includes('.tmp'))
const megabytes = 'x'.repeat(4 << 20)

{ // ---- the store alone
  const dir = mkdtempSync(join(tmpdir(), 'scale-store-')), path = join(dir, 'a.json')
  const order = [], live = { n: 'as asked' }
  const writes = [megabytes, 'short', megabytes.slice(9), 'last'].map((text, n) => writeJsonAsync(path, { n, text }).then(done => { order.push(n); return done }))
  writes.push(writeJsonAsync(path, live).then(done => { order.push(4); return done }))
  live.n = 'as its turn came'
  assert.deepEqual(await Promise.all(writes), [true, true, true, true, true])
  assert.deepEqual(order, [0, 1, 2, 3, 4], 'they settle in the order asked for')
  assert.deepEqual(parsed(path), { n: 'as its turn came' }); assert.deepEqual(parsed(`${path}.bak`), { n: 3, text: 'last' }); assert.deepEqual(leftovers(dir), [])

  let ticks = 0, done = false
  const clock = setInterval(() => { ticks++ }, 0)
  const zero = new Promise(resolve => setTimeout(() => resolve(done), 0))
  const slow = writeJsonAsync(path, megabytes).then(() => { done = true })
  assert.equal(await zero, false, 'a timer runs before the write is over'); await slow; clearInterval(clock); assert.ok(ticks > 0)

  // one under way and one still waiting when the immediate write comes: neither may land on it
  const older = [writeJsonAsync(path, { old: megabytes }), writeJsonAsync(path, { old: 2 })]
  await until('the temporary file', () => existsSync(`${path}.tmp-async`))
  writeJson(path, { now: true }); assert.deepEqual(parsed(path), { now: true })
  assert.deepEqual(await Promise.all(older), [false, false])
  assert.deepEqual(parsed(path), { now: true }); assert.equal(parsed(`${path}.bak`), megabytes); assert.deepEqual(leftovers(dir), [])
  assert.equal(await writeJsonAsync(path, { later: true }), true); assert.deepEqual(parsed(path), { later: true })

  // a write that fails says so, leaves the file alone, and does not hold up the next one
  const failing = writeJsonAsync(path, { big: 1n }), next = writeJsonAsync(path, { after: true })
  await assert.rejects(failing, TypeError); assert.equal(await next, true)
  assert.deepEqual(parsed(path), { after: true }); assert.deepEqual(parsed(`${path}.bak`), { later: true })
  rmSync(dir, { recursive: true, force: true })
  ok('background writes to one path go in order, let timers run, and never replace an immediate write made after them')
}

{ // ---- the board and the crew, through their own save() and saveNow()
  const dir = mkdtempSync(join(tmpdir(), 'scale-saves-')), logged = []
  save(dir, 'team.json', [{ name: 'W1', cli: 'fake' }])
  save(dir, 'board.json', { tasks: Array.from({ length: 2000 }, (_, i) => taskOf(i + 1, undefined, { description: 'y'.repeat(2000) })), counter: 2000 })
  save(dir, 'workers.json', Array.from({ length: 1500 }, (_, i) => runOf(`w${i}`, { task: 'z'.repeat(2000) })))
  const crew = new Crew({ stateDir: dir, log: message => logged.push(message) }), board = new Board(crew)
  const kindsOf = (board, crew) => [
    { what: 'board', owner: board, file: 'board.json', set: text => { board.get('T-1').title = text; board.get('T-2000').title = text }, read: file => { const { tasks } = parsed(dir, file); assert.equal(tasks.length, 2000); assert.equal(tasks[0].title, tasks[1999].title); return tasks[0].title } },
    { what: 'crew', owner: crew, file: 'workers.json', set: text => { crew.get('w0').name = text; crew.get('w1499').name = text }, read: file => { const runs = parsed(dir, file); assert.equal(runs.length, 1500); assert.equal(runs[0].name, runs[1499].name); return runs[0].name } },
  ]
  const kinds = kindsOf(board, crew)
  for (const { what, owner, file, set, read } of kinds) {
    set('first'); owner.saveNow(); assert.equal(read(file), 'first')
    for (let n = 0; n < 20; n++) { set(`burst ${n}`); owner.save() }
    assert.equal(read(file), 'first', `${what}: save() itself writes nothing`)
    await settled(owner)
    assert.equal(read(file), 'burst 19', what); assert.equal(read(`${file}.bak`), 'first', `${what}: the one before is the backup, whole`)

    // changed and saved again while a write is under way
    set('under way'); owner.save(); await until('the timer', () => owner.saving)
    set('newer'); owner.saveInBackground(); set('newest'); owner.saveInBackground()
    await until('both writes', () => !owner.saving)
    assert.equal(read(file), 'newest', what); assert.equal(read(`${file}.bak`), 'under way', `${what}: what piled up is one write`)

    // an immediate save overtakes the one under way, and a later one may replace it
    set('slow'); owner.save(); await until('the timer', () => owner.saving)
    set('at once'); owner.saveNow(); assert.equal(read(file), 'at once', what)
    set('not saved yet'); await until('the write', () => !owner.saving)
    assert.equal(read(file), 'at once', `${what}: the older write did not land on it`); assert.equal(read(`${file}.bak`), 'newest')
    set('afterwards'); owner.save(); await settled(owner)
    assert.equal(read(file), 'afterwards', what)
  }
  const before = board.revision
  board.save(); assert.equal(board.revision, before + 1); await settled(board); assert.equal(board.revision, before + 2, 'the write counts once more')
  board.saveNow(); assert.equal(board.revision, before + 3)
  assert.deepEqual(leftovers(dir), []); assert.deepEqual(logged, [])

  // a write that cannot be made is logged, not thrown, and the next one works
  mkdirSync(join(dir, 'board.json.tmp-async')); board.save(); await settled(board)
  assert.match(logged.join(), /could not save the board/); assert.equal(kinds[0].read('board.json'), 'afterwards')
  rmSync(join(dir, 'board.json.tmp-async'), { recursive: true, force: true })

  // shutting down, with only a timer set and then with a write under way: each on a board and a crew of its own, as
  // nothing is written once they are shut
  const close = { board: owner => owner.stop(), crew: owner => owner.close() }
  for (const { what, owner, file, set, read } of kinds) {
    set('timer set'); owner.save(); close[what](owner); assert.equal(read(file), 'timer set', what)
    set('too late'); owner.save(); assert.ok(!owner.timer && !owner.saveTimer && !owner.saveMaxTimer, `${what}: no timer is set once it is shut`)
    owner.saveNow(); await owner.saveInBackground(); assert.ok(!owner.saving); assert.equal(read(file), 'timer set', `${what}: nothing is written once it is shut`)
  }
  const crewAgain = new Crew({ stateDir: dir, log: message => logged.push(message) })
  for (const { what, owner, file, set, read } of kindsOf(new Board(crewAgain), crewAgain)) {
    set('still open'); owner.save(); await until('the timer', () => owner.saving)
    set('last words'); close[what](owner); assert.equal(read(file), 'last words', what)
    await until('the write', () => !owner.saving); await sleep(20)
    assert.equal(read(file), 'last words', `${what}: nothing lands on it afterwards`)
  }
  assert.deepEqual(leftovers(dir), [])
  rmSync(dir, { recursive: true, force: true })
  ok('the board and the crew: a burst is one whole write, saveNow() wins over a write under way, and shutting down leaves the newest on disk')
}

{ // ---- logs of runs that fall out of workers.json
  const dir = mkdtempSync(join(tmpdir(), 'scale-logs-')), logged = [], log = id => join(dir, 'logs', `${id}.ndjson`)
  const old = { startedAt: `${earlier}-01T00:00:00.000Z` }
  save(dir, 'workers.json', Array.from({ length: 2000 }, (_, i) => runOf(`w${i}`, { ...old, task: 'z'.repeat(1000) })))
  const crew = new Crew({ stateDir: dir, log: message => logged.push(message) })
  mkdirSync(join(dir, 'logs'), { recursive: true })
  for (let i = 0; i < 5; i++) writeFileSync(log(`w${i}`), '{}\n')
  const add = id => crew.workers.set(id, runOf(id, old))
  add('n0'); add('n1'); crew.get('w1').status = 'running'
  crew.save(); await until('the timer', () => crew.saving)
  assert.ok(existsSync(log('w0')), 'the log stays until the file is written')
  await until('the write', () => !crew.saving)
  assert.ok(!existsSync(log('w0')) && !crew.get('w0'), 'dropped after the write'); assert.ok(existsSync(log('w1')) && crew.get('w1'), 'a running one stays')
  assert.ok(!parsed(dir, 'workers.json').some(run => run.id === 'w0'))

  mkdirSync(join(dir, 'workers.json.tmp-async')); add('n2'); crew.save(); await settled(crew)
  assert.match(logged.join(), /could not save crew state/); assert.ok(existsSync(log('w2')) && crew.get('w2'), 'a failed write drops nothing')
  rmSync(join(dir, 'workers.json.tmp-async'), { recursive: true, force: true })

  // w2 is on its way out when a saveNow() keeps it (it counts for this month now): the overtaken write must leave it alone
  crew.save(); await until('the timer', () => crew.saving)
  crew.get('w2').startedAt = `${month}-01T00:00:00.000Z`; crew.saveNow()
  await until('the write', () => !crew.saving)
  assert.ok(existsSync(log('w2')) && crew.get('w2') && parsed(dir, 'workers.json').some(run => run.id === 'w2'), 'what the newer save kept is still there')
  add('n3'); crew.saveNow(); assert.ok(!existsSync(log('w3')) && !crew.get('w3'), 'saveNow() drops at once')
  crew.close(); rmSync(dir, { recursive: true, force: true })
  ok('a run that falls out of workers.json loses its log only after a write that succeeded and was not overtaken')
}

{ // ---- a run still under way is never dropped from workers.json, however many came after it
  const dir = mkdtempSync(join(tmpdir(), 'scale-running-'))
  const old = { startedAt: `${earlier}-01T00:00:00.000Z` }
  save(dir, 'workers.json', [runOf('long', old), runOf('gone', old), ...Array.from({ length: 2100 }, (_, i) => runOf(`w${i}`, old))])
  const crew = new Crew({ stateDir: dir })
  crew.get('long').status = 'running'
  const { kept, dropped } = crew.runsToSave(), all = crew.list().length
  assert.ok(kept.includes(crew.get('long')), 'the running one is kept'); assert.ok(!dropped.includes(crew.get('long')))
  assert.ok(dropped.includes(crew.get('gone')) && !kept.includes(crew.get('gone')), 'a finished one outside the newest 2,000 still goes')
  assert.equal(kept.length, 2001); assert.equal(dropped.length, 101)
  console.log(`     kept with ${all - 1} newer runs after it: ${JSON.stringify((({ id, status, startedAt }) => ({ id, status, startedAt }))(kept[0]))}`)
  crew.saveNow()
  const saved = parsed(dir, 'workers.json')
  assert.equal(saved.length, 2001); assert.ok(saved.some(run => run.id === 'long')); assert.ok(!saved.some(run => run.id === 'gone'))
  assert.ok(crew.get('long') && !crew.get('gone'))
  crew.save(); await settled(crew)
  assert.ok(parsed(dir, 'workers.json').some(run => run.id === 'long'), 'and by a save in the background')
  crew.get('long').status = 'done'; crew.saveNow()
  assert.ok(!parsed(dir, 'workers.json').some(run => run.id === 'long') && !crew.get('long'), 'once it has ended it goes like any other')
  crew.close(); rmSync(dir, { recursive: true, force: true })
  ok('a running worker older than the newest 2,000 runs stays in workers.json; a finished one that old is dropped')
}

{ // ---- a save never takes the file away, and a value that cannot be written stops nothing
  const dir = mkdtempSync(join(tmpdir(), 'scale-place-')), path = join(dir, 'a.json')
  const names = ['renameSync', 'linkSync'], real = Object.fromEntries(names.map(name => [name, fs[name]])), moves = []
  const watch = (link = real.linkSync) => {
    fs.renameSync = (from, to) => { real.renameSync(from, to); moves.push({ from, to, there: existsSync(path) }) }
    fs.linkSync = (from, to) => { link(from, to); moves.push({ link: from, to, there: existsSync(path) }) }
    syncBuiltinESMExports()
  }
  try {
    writeJson(path, { n: 1 }); watch()
    writeJson(path, { n: 2 })
    assert.ok(existsSync(path)); assert.deepEqual(parsed(path), { n: 2 }); assert.deepEqual(parsed(`${path}.bak`), { n: 1 })
    assert.equal(await writeJsonAsync(path, { n: 3 }), true)
    assert.deepEqual(parsed(path), { n: 3 }); assert.deepEqual(parsed(`${path}.bak`), { n: 2 })
    assert.deepEqual(moves, [{ link: path, to: `${path}.bak`, there: true }, { from: `${path}.tmp`, to: path, there: true }, { link: path, to: `${path}.bak`, there: true }, { from: `${path}.tmp-async`, to: path, there: true }],
      'the backup is a second name for the file, which is never moved away: it is there after every step')
    // no second name can be made (a disk without them): the new file is put in place all the same, over the old one
    moves.length = 0; watch(() => { throw Object.assign(new Error('no links here'), { code: 'EPERM' }) })
    writeJson(path, { n: 4 })
    assert.deepEqual(parsed(path), { n: 4 }); assert.deepEqual(moves, [{ from: `${path}.tmp`, to: path, there: true }])
    // the program dies before the last step: the file is where it was, whole
    moves.length = 0; watch(); fs.renameSync = () => { throw new Error('died here') }; syncBuiltinESMExports()
    assert.throws(() => writeJson(path, { n: 5 }), /died here/)
    assert.ok(existsSync(path)); assert.deepEqual(parsed(path), { n: 4 }); assert.deepEqual(parsed(`${path}.bak`), { n: 4 })
  } finally { Object.assign(fs, real); syncBuiltinESMExports() }
  rmSync(`${path}.tmp`, { force: true })
  const source = readFileSync(new URL('../lib/store.js', import.meta.url), 'utf8'), putInPlace = source.slice(source.indexOf('function putInPlace('), source.indexOf('\n}\n', source.indexOf('function putInPlace(')))
  assert.ok(putInPlace.includes('linkSync(path, `${path}.bak`)'), 'the backup is made with linkSync')
  assert.deepEqual(putInPlace.match(/renameSync\([^)]*\)/g), ['renameSync(temp, path)'], 'renameSync only moves the temporary file onto the file')

  // a writeJson that cannot turn its value into text, in the same turn as a background write: that write still lands
  const waiting = writeJsonAsync(path, { background: true })
  assert.throws(() => writeJson(path, { big: 1n }), TypeError)
  assert.equal(await waiting, true); assert.deepEqual(parsed(path), { background: true }); assert.deepEqual(leftovers(dir), [])
  // one that can still wins over the older background write
  const older = writeJsonAsync(path, { background: 'older' })
  assert.throws(() => writeJson(path, { big: 1n }), TypeError)
  writeJson(path, { now: true })
  assert.equal(await older, false); assert.deepEqual(parsed(path), { now: true }); assert.deepEqual(parsed(`${path}.bak`), { background: true }); assert.deepEqual(leftovers(dir), [])
  rmSync(dir, { recursive: true, force: true })
  ok('a save never leaves the file missing, keeps the one before as .bak, and a writeJson that throws leaves a background write to land')
}

{ // ---- a snapshot is written in the background
  const dir = mkdtempSync(join(tmpdir(), 'scale-snapshot-'))
  save(dir, 'board.json', { tasks: Array.from({ length: 3000 }, (_, i) => taskOf(i + 1, undefined, { description: 'y'.repeat(1000), thread: [{ by: 'you', text: 'secret thread words' }], escalation: { level: 1 } })), counter: 3000 })
  const crew = new Crew({ stateDir: dir }), board = new Board(crew), backups = join(dir, 'backups')
  let done = false
  const asked = board.takeBackup()
  assert.ok(asked instanceof Promise, 'takeBackup() gives a promise')
  const zero = new Promise(resolve => setTimeout(() => resolve(done), 0))
  const made = await asked.then(value => { done = true; return value })
  assert.equal(await zero, false, 'a timer runs before the snapshot is written')
  assert.deepEqual(Object.keys(made), ['filename', 'sizeBytes', 'createdAt']); assert.equal(made.sizeBytes, readFileSync(join(backups, made.filename)).length)
  const text = readFileSync(join(backups, made.filename), 'utf8'), saved = JSON.parse(text)
  assert.equal(saved.takenAt, made.createdAt); assert.equal(saved.tasks.length, 3000); assert.ok(!text.includes('secret thread words'))
  for (const key of ['thread', 'runs', 'escalation']) assert.ok(!(key in saved.tasks[0]), key)
  assert.deepEqual(board.listBackups(), [made]); assert.deepEqual(readdirSync(backups), [made.filename], 'no temporary file is left')
  // several asked for in the same moment: each has its own name, and the newest five are kept
  const many = await Promise.all(Array.from({ length: 6 }, () => board.takeBackup()))
  assert.equal(new Set([made, ...many].map(entry => entry.filename)).size, 7); assert.deepEqual(board.listBackups(), many.slice(1).reverse())
  assert.deepEqual(board.backupSummary(), { count: 5, newestAt: many.at(-1).createdAt }, 'the count follows the pruning')
  // taken by the clock: up to thirty are kept, never more, and one taken by hand afterwards keeps five again
  const auto = []
  for (let n = 0; n < 33; n++) auto.push(await board.takeBackup({ auto: true }))
  assert.equal(board.listBackups().length, 30); assert.deepEqual(board.listBackups().map(entry => entry.filename), auto.slice(-30).reverse().map(entry => entry.filename))
  assert.deepEqual(board.backupSummary(), { count: 30, newestAt: auto.at(-1).createdAt }); assert.equal(readdirSync(backups).length, 30)
  // old ones go from under a snapshot while it prunes: the snapshot is made all the same, the rest still go, and nothing is said
  const rm = fs.rmSync, said = [], log = crew.log; let gone = 0
  crew.log = line => said.push(line)
  fs.rmSync = (path, ...rest) => { if (String(path).startsWith(backups) && gone++ % 2 === 0) { rm(path, ...rest); throw Object.assign(new Error(`ENOENT: no such file or directory, rm '${path}'`), { code: 'ENOENT' }) } return rm(path, ...rest) }; syncBuiltinESMExports()
  let byHand
  try { byHand = await board.takeBackup() } finally { fs.rmSync = rm; syncBuiltinESMExports(); crew.log = log }
  assert.ok(gone >= 26, 'the removing was tried one file at a time'); assert.deepEqual(said, [])
  assert.deepEqual(board.listBackups().map(entry => entry.filename), [byHand, ...auto.slice(-4).reverse()].map(entry => entry.filename)); assert.deepEqual(board.backupSummary(), { count: 5, newestAt: byHand.createdAt })
  // the write does not land: said plainly, and no file is described that is not there
  const next = () => `board-${new Date(board.lastBackupAt + 1).toISOString().replace(/[-:.]/g, '')}.json`, now = Date.now
  Date.now = () => 0 // the next name is then the one after the last
  try {
    const blocked = next()
    mkdirSync(join(backups, `${blocked}.tmp-async`))
    await assert.rejects(board.takeBackup(), { code: 'EISDIR' })
    rmSync(join(backups, `${blocked}.tmp-async`), { recursive: true }); assert.ok(!existsSync(join(backups, blocked)))
    const overtaken = next(), lost = board.takeBackup()
    writeJson(join(backups, overtaken), {}) // something else writes that very file first: the snapshot gives way, and must not pass the other off as its own
    await assert.rejects(lost, { message: `The snapshot ${overtaken} could not be written.` })
    rmSync(join(backups, overtaken))
  } finally { Date.now = now }
  assert.equal(board.listBackups().length, 5); assert.deepEqual(leftovers(backups), [])
  board.stop(); crew.close(); rmSync(dir, { recursive: true, force: true })
  ok('a snapshot of 3,000 tasks is written in the background, without their threads, and one that does not land is an error')
}

{ // ---- who has stalled, and what the last day's work was
  const dir = mkdtempSync(join(tmpdir(), 'scale-health-')), ago = minutes => new Date(Date.now() - minutes * 60000 - 5000).toISOString()
  save(dir, 'team.json', [{ name: 'W1', cli: 'fake' }])
  const lately = ago(60), files = [['README.md'], ['docs/setup.html', 'notes.TXT', 'guide.rst'], ['test/a.mjs', 'lib/__tests__/b.js', 'src/tests/c.js', 'doc/d.png'], ['lib/a.test.mjs', 'web/b.spec.ts'], ['lib/board.js'], ['README.md', 'lib/board.js'], ['lib/contest/a.js'], ['lib/latest.js'], [], [{ path: 'lib/a.js' }], undefined]
  const tasks = Array.from({ length: 4000 }, (_, i) => taskOf(i + 1, undefined, { status: STATUSES[i % 6], updatedAt: i < 2400 ? lately : i < 3000 ? ago(25 * 60) : new Date(Date.now() + 3600000).toISOString(),
    [i % 2 ? 'changedFiles' : 'files']: files[i % files.length] }))
  tasks[0] = taskOf(1, undefined, { status: 'done', updatedAt: lately, changedFiles: ['notes.md'], files: ['lib/ignored.js'] }) // changedFiles comes first
  save(dir, 'board.json', { tasks, counter: tasks.length })
  const running = { status: 'running', startedAt: ago(10), lastAt: ago(1) }
  save(dir, 'workers.json', [
    runOf('fresh', { ...running, member: 'Fresh' }), runOf('long', { ...running, member: 'Long', actsFor: 'Other', taskId: 'T-5', startedAt: ago(90) }), runOf('nearly', { ...running, member: 'Nearly', startedAt: ago(89), lastAt: ago(29) }),
    runOf('silent', { ...running, actsFor: 'Silent', taskId: 'T-6', startedAt: ago(45.5), lastAt: ago(30.5) }), runOf('wordless', { ...running, startedAt: ago(31), lastAt: undefined }),
    runOf('ahead', { ...running, member: 'Ahead', startedAt: ago(-600), lastAt: ago(-600) }), runOf('ended', { member: 'Ended', startedAt: ago(500), lastAt: ago(400), endedAt: ago(399) }),
    ...Array.from({ length: 2500 }, (_, i) => runOf(`w${i}`, { startedAt: ago(5000), lastAt: ago(4000) }))])
  const crew = new Crew({ stateDir: dir }), board = new Board(crew)
  for (const [id, more] of [['fresh', running], ['long', { ...running, startedAt: ago(90) }], ['nearly', { ...running, startedAt: ago(89), lastAt: ago(29) }], ['silent', { ...running, startedAt: ago(45.5), lastAt: ago(30.5) }], ['wordless', { ...running, startedAt: ago(31), lastAt: undefined }], ['ahead', { ...running, startedAt: ago(-600), lastAt: ago(-600) }]]) Object.assign(crew.get(id), more) // however the crew reads runs left running
  const expected = { total: 0, done: 0, cancelled: 0, blocked: 0, inReview: 0, docOrTestOnly: 0, productCode: 0 }
  tasks.forEach((task, i) => {
    const key = { done: 'done', cancelled: 'cancelled', blocked: 'blocked', in_review: 'inReview' }[task.status]
    if (!key || i >= 2400) return
    expected.total++; expected[key]++
    const kind = i === 0 ? 'docOrTestOnly' : [0, 1, 2, 3].includes(i % files.length) ? 'docOrTestOnly' : [4, 5, 6, 7].includes(i % files.length) ? 'productCode' : undefined
    if (kind) expected[kind]++
  })
  const real = { changes: Board.prototype.changes }, git = []
  Board.prototype.changes = function (...args) { git.push(args); return real.changes.apply(this, args) }
  const readdir = fs.readdirSync, exec = childProcess.execFileSync; let looked = 0
  fs.readdirSync = (...args) => { looked++; return readdir(...args) }; childProcess.execFileSync = (...args) => { looked++; return exec(...args) }; syncBuiltinESMExports()
  let health, took = Infinity
  try { for (let n = 0; n < 20; n++) { const start = performance.now(); health = board.workHealth(); took = Math.min(took, performance.now() - start) } } finally { fs.readdirSync = readdir; childProcess.execFileSync = exec; syncBuiltinESMExports(); Board.prototype.changes = real.changes }
  assert.equal(looked + git.length, 0, 'no git, no changes(), no look into a folder')
  assert.ok(took < 20, `well under 20 ms on 4,000 tasks and 2,500 runs: ${took.toFixed(2)} ms`)
  assert.deepEqual(Object.keys(health), ['stalled', 'workRatio24h'])
  assert.deepEqual(JSON.parse(JSON.stringify(health.stalled)), [{ member: 'Long', taskId: 'T-5', runMinutes: 90, quietMinutes: 1 }, { member: 'Silent', taskId: 'T-6', runMinutes: 45, quietMinutes: 30 }, { member: 'wordless', runMinutes: 31, quietMinutes: 31 }])
  assert.deepEqual(health.workRatio24h, expected)
  assert.equal(expected.total, expected.done + expected.cancelled + expected.blocked + expected.inReview); assert.ok(expected.docOrTestOnly > 300 && expected.productCode > 300 && expected.docOrTestOnly + expected.productCode < expected.total)
  // the hours asked for move only which tasks are counted: 600 were last touched 25 hours ago, outside the last day and inside the week
  const inWeek = { total: 0, done: 0, cancelled: 0, blocked: 0, inReview: 0, docOrTestOnly: 0, productCode: 0 }
  tasks.forEach((task, i) => {
    const key = { done: 'done', cancelled: 'cancelled', blocked: 'blocked', in_review: 'inReview' }[task.status]
    if (!key || i >= 3000) return
    inWeek.total++; inWeek[key]++
    const kind = i === 0 ? 'docOrTestOnly' : [0, 1, 2, 3].includes(i % files.length) ? 'docOrTestOnly' : [4, 5, 6, 7].includes(i % files.length) ? 'productCode' : undefined
    if (kind) inWeek[kind]++
  })
  assert.equal(inWeek.total, expected.total + 400, 'four of every six statuses are counted')
  for (const [hours, ratio] of [[1, { ...expected, total: 0, done: 0, cancelled: 0, blocked: 0, inReview: 0, docOrTestOnly: 0, productCode: 0 }], [24, expected], [168, inWeek], [200, inWeek], [0, undefined], [Infinity, expected], ['168', expected]]) {
    let windowed, quickest = Infinity
    for (let n = 0; n < 20; n++) { const start = performance.now(); windowed = board.workHealth(hours); quickest = Math.min(quickest, performance.now() - start) }
    assert.ok(quickest < 20, `well under 20 ms for the last ${hours} hours: ${quickest.toFixed(2)} ms`)
    assert.deepEqual(Object.keys(windowed), ['stalled', 'workRatio24h'], 'the keys are the same whatever the hours')
    assert.deepEqual(windowed.stalled, health.stalled, 'the stalled are not windowed')
    if (ratio) assert.deepEqual(windowed.workRatio24h, ratio, `the last ${hours} hours`)
  }
  assert.deepEqual(board.workHealth(0), board.workHealth(1)); assert.deepEqual(board.workHealth(1.5).workRatio24h, expected, 'an hour and a half is not rounded down: it takes in the work of an hour ago')
  // a clock that went back: the minutes are never below nothing
  crew.get('ahead').lastAt = ago(31); assert.deepEqual(board.workHealth().stalled.at(-1), { member: 'Ahead', taskId: undefined, runMinutes: 0, quietMinutes: 31 })
  console.log(`     workHealth of 4,000 tasks and 2,500 runs in ${took.toFixed(2)} ms: ${JSON.stringify(health)}`)

  board.stop(); crew.close(); rmSync(dir, { recursive: true, force: true })
  ok('workHealth names the stalled workers and counts the last day\'s work by kind, in one quick look at memory')
}

{ // ---- the tidy of old copies, from the clock: everything else gets its turn, and only one is ever under way
  const dir = mkdtempSync(join(tmpdir(), 'scale-tidy-')), repo = mkdtempSync(join(tmpdir(), 'scale-tidy-repo-'))
  const git = (...args) => childProcess.execFileSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { encoding: 'utf8' }).trim()
  git('init', '-q', '-b', 'main'); writeFileSync(join(repo, 'a.txt'), 'one\n'); git('add', '-A'); git('commit', '-q', '-m', 'start')
  // the clock of this board is caught, not waited for
  const setTimer = globalThis.setInterval, clocks = []
  globalThis.setInterval = (callback, ms, ...rest) => { if (ms === 20000) clocks.push(callback); return setTimer(callback, ms, ...rest) }
  const logged = [], crew = new Crew({ stateDir: dir, log: text => logged.push(String(text)) })
  let board
  try { board = new Board(crew) } finally { globalThis.setInterval = setTimer }
  crew.addRunner({ id: 'fake', bin: 'sh', argv: ['-c', 'echo "by $CREW_AGENT" > "$CREW_AGENT.txt"; echo report', '{prompt}'] })
  crew.setTeam([{ name: 'W1', cli: 'fake' }, { name: 'W2', cli: 'fake' }, { name: 'W3', cli: 'fake' }, { name: 'W4', cli: 'fake' }])
  const project = board.saveProject({ name: 'p', cwd: repo, isolate: true })
  const tasks = ['W1', 'W2', 'W3', 'W4'].map(name => board.create({ title: `by ${name}`, assignee: name, by: 'you', project: project.id }))
  await until('the work to be handed in', () => tasks.every(task => task.status === 'in_review') && !crew.running().length)
  for (const task of tasks) { board.update(task.id, { by: 'you', status: 'cancelled' }); task.updatedAt = new Date(Date.now() - 8 * 86400000).toISOString() }
  const [one, two, bad, last] = tasks
  assert.equal(tasks.every(task => existsSync(join(task.copy.dir, `${task.assignee}.txt`))), true)
  childProcess.execFileSync('git', ['-C', bad.copy.dir, 'config', 'core.sshCommand', 'true']) // a copy git is refused in
  const head = git('rev-parse', 'HEAD')

  const real = { tidyGroupsAsync: board.tidyGroupsAsync, collectAsync: board.collectAsync, collect: board.collect, drain: board.drain }
  let sweeps = 0
  board.tidyGroupsAsync = function (...args) { sweeps++; return real.tidyGroupsAsync.apply(this, args) }
  const exec = childProcess.execFileSync; let blocking = 0
  childProcess.execFileSync = (...args) => { if (args[0] === 'git') blocking++; return exec(...args) }; syncBuiltinESMExports()
  let turned = false, first, second, secondDone = false, stillThere
  try {
    board.collectedAt = 0
    setImmediate(() => { turned = true })
    first = board.collectAsync()
    assert.equal(board.collecting, true, 'the guard is up before the first wait')
    const startedAt = board.collectedAt
    assert.ok(startedAt > 0)
    board.collectedAt = 0 // even with the ten minutes long past, a second one does not start while one is under way
    second = board.collectAsync().then(() => { secondDone = true; stillThere = existsSync(one.copy.dir) })
    assert.equal(sweeps, 1, 'one sweep, not two'); assert.equal(board.collectedAt, 0, 'the second did not move the time of the last tidy')
    board.collectedAt = startedAt
    assert.equal(turned, false); assert.equal(existsSync(one.copy.dir), true, 'nothing is removed before the first wait')
    await first
  } finally { childProcess.execFileSync = exec; syncBuiltinESMExports() }
  await second
  assert.equal(turned, true, 'what was waiting for its turn ran before the sweep was done')
  assert.equal(secondDone, true); assert.equal(stillThere, true, 'the second one came back at once, while the first was still at work')
  assert.equal(sweeps, 1); assert.equal(board.collecting, false)
  assert.equal(blocking, 0, 'no git that stops everything else')
  for (const task of [one, two, last]) {
    assert.equal(existsSync(task.copy.dir), false, `${task.id}: its copy is gone`)
    assert.equal(git('show', `${task.copy.branch}:${task.assignee}.txt`), `by ${task.assignee}`, 'its work is kept on its branch')
    assert.match(task.thread.at(-1).text, /its copy of the project was removed: the task was cancelled more than a week ago\. Its work is kept, unmerged, on the branch/)
  }
  assert.equal(existsSync(bad.copy.dir), true, 'the copy git was refused in stays')
  assert.equal(logged.filter(line => line.startsWith(`${bad.id}: `) && /no longer a plain git copy/.test(line)).length > 0, true, 'and the log says why')
  assert.equal(git('rev-parse', 'HEAD'), head, 'nothing was merged'); assert.equal(git('status', '--porcelain'), '')
  ok('collectAsync: no blocking git, a turn for everything else, one sweep at a time, and one refused copy does not stop the rest')

  // not more often than every ten minutes, and a sweep that fails does not leave the guard up
  await board.collectAsync(); assert.equal(sweeps, 1, 'ten minutes have not passed')
  board.tidyGroupsAsync = async () => { throw new Error('the tidy broke') }
  board.collectedAt = 0
  await assert.rejects(board.collectAsync(), /the tidy broke/)
  assert.equal(board.collecting, false, 'the guard is down again')
  board.tidyGroupsAsync = function (...args) { sweeps++; return real.tidyGroupsAsync.apply(this, args) }
  board.collectedAt = 0; await board.collectAsync(); assert.equal(sweeps, 2, 'the next one runs')
  ok('collectAsync keeps the ten minutes between sweeps, and a failed sweep does not block the next')

  // the clock starts the async tidy, does not wait for it, and never the blocking one
  assert.equal(clocks.length, 1)
  let asked = 0, drained = 0
  board.collectAsync = () => { asked++; return new Promise((resolve, reject) => setImmediate(() => reject(new Error('the tidy broke')))) }
  board.collect = () => { throw new Error('the clock must not run the blocking tidy') }
  board.drain = function (...args) { drained++; return real.drain.apply(this, args) }
  logged.length = 0
  clocks[0]()
  assert.equal(asked, 1); assert.equal(drained, 1, 'the rest of the tick did not wait for the tidy')
  assert.deepEqual(logged.filter(line => line.startsWith('routines: ')), [])
  await until('the failed tidy to be logged', () => logged.some(line => line.startsWith('routines: ') && /the tidy broke/.test(line)))
  Object.assign(board, real)
  ok('the clock starts collectAsync without waiting for it, logs its failure, and does not call collect()')

  // collect() itself is as it was: its sweep is done when it returns
  childProcess.execFileSync('git', ['-C', bad.copy.dir, 'config', '--unset', 'core.sshCommand'])
  board.collectedAt = 0; board.collect()
  assert.equal(existsSync(bad.copy.dir), false, 'the sweep is finished when collect() returns')
  assert.equal(git('show', `${bad.copy.branch}:W3.txt`), 'by W3')
  board.stop(); crew.close?.(); rmSync(dir, { recursive: true, force: true }); rmSync(repo, { recursive: true, force: true })
  ok('collect() still finishes its sweep before it returns')
}

{ // ---- the other copies the async tidy takes: work that is already in, an attempt that was not kept, a copy nobody recorded
  const dir = mkdtempSync(join(tmpdir(), 'scale-tidy-kinds-')), repo = mkdtempSync(join(tmpdir(), 'scale-tidy-kinds-repo-'))
  const git = (...args) => childProcess.execFileSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { encoding: 'utf8' }).trim()
  git('init', '-q', '-b', 'main'); writeFileSync(join(repo, 'a.txt'), 'one\n'); git('add', '-A'); git('commit', '-q', '-m', 'start')
  const crew = new Crew({ stateDir: dir }), board = new Board(crew)
  crew.addRunner({ id: 'fake', bin: 'sh', argv: ['-c', 'echo "by $CREW_AGENT" > "$CREW_AGENT.txt"; echo report', '{prompt}'] })
  crew.setTeam([{ name: 'W1', cli: 'fake' }, { name: 'W2', cli: 'fake' }, { name: 'W3', cli: 'fake' }, { name: 'W4', cli: 'fake' }])
  const project = board.saveProject({ name: 'p', cwd: repo, isolate: true })
  const isIn = board.create({ title: 'already in', assignee: 'W1', by: 'you', project: project.id })
  const unrecorded = board.create({ title: 'not recorded', assignee: 'W2', by: 'you', project: project.id })
  const start = board.create({ title: 'two attempts', project: project.id, attempts: ['W3', 'W4'], by: 'you' })
  const attempts = board.attemptsOf(start)
  await until('the work to be handed in', () => isIn.status === 'in_review' && unrecorded.status === 'in_review' && board.groupState(start) === 'ended' && !crew.running().length)
  board.update(isIn.id, { by: 'you', status: 'cancelled' }); board.update(unrecorded.id, { by: 'you', status: 'cancelled' })
  assert.equal(existsSync(isIn.copy.dir), true, 'cancelled just now, and not merged: it stays')
  git('fetch', '-q', isIn.copy.dir, 'HEAD:refs/heads/brought') // its work went into the project another way
  const lost = unrecorded.copy; delete unrecorded.copy; unrecorded.updatedAt = new Date(Date.now() - 40 * 60000).toISOString()
  start.group.closed = 'dropped' // settled, and DSH stopped before the copies went
  const head = git('rev-parse', 'HEAD')
  board.spaceOf = () => ({ free: 50, total: 1000 })
  const exec = childProcess.execFileSync; let blocking = 0
  childProcess.execFileSync = (...args) => { if (args[0] === 'git') blocking++; return exec(...args) }; syncBuiltinESMExports()
  try { board.collectedAt = 0; await board.collectAsync() } finally { childProcess.execFileSync = exec; syncBuiltinESMExports() }
  assert.equal(blocking, 0, 'no git that stops everything else')
  assert.equal(existsSync(isIn.copy.dir), false, 'a copy whose work is all in the project goes'); assert.equal(isIn.copy.merged, true)
  assert.equal(git('show', 'brought:W1.txt'), 'by W1')
  for (const task of attempts) {
    assert.equal(existsSync(task.copy.dir), false, `${task.id}: the copy of an attempt that was not kept goes`)
    assert.equal(git('show', `${task.copy.branch}:${task.assignee}.txt`), `by ${task.assignee}`)
    assert.match(task.thread.at(-1).text, /its copy of the project was removed\. Its work is saved separately in the project folder/)
  }
  assert.equal(existsSync(lost.dir), false, 'on a nearly full disk the copy nobody recorded goes')
  assert.equal(git('show', `${lost.branch}:W2.txt`), 'by W2')
  assert.match(unrecorded.thread.at(-1).text, /a copy of the project left from before a restart was removed/)
  assert.equal(git('rev-parse', 'HEAD'), head, 'nothing was merged'); assert.equal(git('status', '--porcelain'), '')
  board.stop(); crew.close?.(); rmSync(dir, { recursive: true, force: true }); rmSync(repo, { recursive: true, force: true })
  ok('collectAsync also takes a copy whose work is already in, an unkept attempt\'s copy and an unrecorded copy, each with its work kept')
}

{ // ---- the async tidy and what goes on meanwhile: a save made in a copy while it is being stored, and a board that is stopped
  const dir = mkdtempSync(join(tmpdir(), 'scale-tidy-meanwhile-')), repo = mkdtempSync(join(tmpdir(), 'scale-tidy-meanwhile-repo-'))
  const gitIn = (where, ...args) => childProcess.execFileSync('git', ['-C', where, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { encoding: 'utf8' }).trim()
  const git = (...args) => gitIn(repo, ...args)
  git('init', '-q', '-b', 'main'); writeFileSync(join(repo, 'a.txt'), 'one\n'); git('add', '-A'); git('commit', '-q', '-m', 'start')
  const logged = [], crew = new Crew({ stateDir: dir, log: text => logged.push(String(text)) }), board = new Board(crew)
  crew.addRunner({ id: 'fake', bin: 'sh', argv: ['-c', 'echo "by $CREW_AGENT" > "$CREW_AGENT.txt"; echo report', '{prompt}'] })
  crew.setTeam(['W1', 'W2', 'W3', 'W4', 'W5'].map(name => ({ name, cli: 'fake' })))
  const project = board.saveProject({ name: 'p', cwd: repo, isolate: true })
  const [early, late, isIn] = ['W1', 'W2', 'W3'].map(name => board.create({ title: `by ${name}`, assignee: name, by: 'you', project: project.id }))
  const start = board.create({ title: 'two attempts', project: project.id, attempts: ['W4', 'W5'], by: 'you' })
  const attempts = board.attemptsOf(start)
  await until('the work to be handed in', () => [early, late, isIn].every(task => task.status === 'in_review') && board.groupState(start) === 'ended' && !crew.running().length)
  for (const task of [early, late, isIn]) board.update(task.id, { by: 'you', status: 'cancelled' })
  const sweep = () => { board.collectedAt = 0; return board.collectAsync() }
  const old = task => { task.updatedAt = new Date(Date.now() - 8 * 86400000).toISOString() }
  // once, just before the first git step of the tidy that matches, a file is saved in the copy
  const run = childProcess.execFile
  const saveDuring = async (task, match) => {
    let saved = false
    childProcess.execFile = (file, args, ...rest) => {
      if (!saved && match(args)) { saved = true; writeFileSync(join(task.copy.dir, 'late.txt'), 'late\n'); gitIn(task.copy.dir, 'add', '-A'); gitIn(task.copy.dir, 'commit', '-q', '-m', 'saved meanwhile') }
      return run(file, args, ...rest)
    }
    syncBuiltinESMExports()
    try { await sweep() } finally { childProcess.execFile = run; syncBuiltinESMExports() }
    assert.equal(saved, true, 'the save was made during the tidy')
  }
  const ontoBranch = task => args => args.includes('update-ref') && args.includes(`refs/heads/${task.copy.branch}`) // its tip is fetched, and not on its branch yet
  const afterStoring = args => args.includes('update-ref') && args.includes('-d') // its branch is written and looked at; the copy is about to go
  const kept = task => {
    assert.equal(existsSync(join(task.copy.dir, 'late.txt')), true, `${task.id}: its copy stays, with the save in it`)
    assert.equal(task.thread.some(entry => /its copy of the project was removed/.test(entry.text)), false)
    assert.throws(() => childProcess.execFileSync('git', ['-C', repo, 'show', `${task.copy.branch}:late.txt`], { stdio: 'ignore' }), 'the save is not on its branch')
  }

  // a board that is stopped while the first unkept attempt is being stored removes neither that copy nor the next
  start.group.closed = 'dropped'
  const stopped = sweep(); board.closed = true; await stopped
  assert.equal(attempts.every(task => existsSync(join(task.copy.dir, `${task.assignee}.txt`))), true, 'no copy is removed once the board is stopped')
  assert.equal(attempts.some(task => task.thread.some(entry => /its copy of the project/.test(entry.text))), false)
  board.closed = true; await board.tidyGroupsAsync(); assert.equal(await board.tidyCopyAsync(attempts[1]), false)
  assert.equal(attempts.every(task => existsSync(task.copy.dir)), true, 'nor by a pass that starts after the stop')
  board.closed = false; await sweep()
  assert.equal(attempts.every(task => !existsSync(task.copy.dir) && git('show', `${task.copy.branch}:${task.assignee}.txt`) === `by ${task.assignee}`), true, 'a board that is running takes them')
  ok('collectAsync: a board stopped during the first unkept attempt removes no copy')

  // a save that lands after the copy's tip was fetched and before it is written onto the branch
  old(early); logged.length = 0
  await saveDuring(early, ontoBranch(early)); kept(early)
  assert.equal(logged.some(line => line.startsWith(`${early.id}: kept its copy: `) && /saved again while its work was being stored/.test(line)), true, 'the log says why')
  await sweep()
  assert.equal(existsSync(early.copy.dir), false); assert.equal(git('show', `${early.copy.branch}:late.txt`), 'late', 'the next tidy stores all of it, and only then the copy goes')
  // a save that lands after the branch was written and looked at: the last look before the removal finds it
  old(late)
  await saveDuring(late, afterStoring); kept(late)
  await sweep()
  assert.equal(existsSync(late.copy.dir), false); assert.equal(git('show', `${late.copy.branch}:late.txt`), 'late')
  // the same in a copy whose work was all in the project: the tip that was not stored is never written down as merged
  git('fetch', '-q', isIn.copy.dir, 'HEAD:refs/heads/brought')
  await saveDuring(isIn, ontoBranch(isIn)); kept(isIn)
  assert.notEqual(isIn.copy.merged, true); assert.equal(isIn.copy.mergedHead, undefined, 'a tip its branch does not hold is not recorded as merged')
  await sweep()
  assert.equal(existsSync(join(isIn.copy.dir, 'late.txt')), true, 'and a later tidy does not take it for merged')
  assert.equal(git('status', '--porcelain'), '')
  board.stop(); crew.close?.(); rmSync(dir, { recursive: true, force: true }); rmSync(repo, { recursive: true, force: true })
  ok('collectAsync: a save made in a copy while it is being stored keeps the copy, is never recorded as merged, and is on the branch before the copy goes')
}

{ // ---- the async tidy and one copy git cannot work in: a lock left behind, or a git that fails once. The rest still go
  const dir = mkdtempSync(join(tmpdir(), 'scale-tidy-lock-')), repo = mkdtempSync(join(tmpdir(), 'scale-tidy-lock-repo-'))
  const gitIn = (where, ...args) => childProcess.execFileSync('git', ['-C', where, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { encoding: 'utf8' }).trim()
  const git = (...args) => gitIn(repo, ...args)
  git('init', '-q', '-b', 'main'); writeFileSync(join(repo, 'a.txt'), 'one\n'); git('add', '-A'); git('commit', '-q', '-m', 'start')
  const logged = [], crew = new Crew({ stateDir: dir, log: text => logged.push(String(text)) }), board = new Board(crew)
  crew.addRunner({ id: 'fake', bin: 'sh', argv: ['-c', 'echo "by $CREW_AGENT" > "$CREW_AGENT.txt"; echo report', '{prompt}'] })
  crew.setTeam(['W1', 'W2', 'W3', 'W4', 'W5', 'W6'].map(name => ({ name, cli: 'fake' })))
  const project = board.saveProject({ name: 'p', cwd: repo, isolate: true })
  // the two that cannot be tidied come first, so that every copy after them shows the sweep went on
  const [locked, flaky, sibling, last] = ['W1', 'W2', 'W3', 'W4'].map(name => board.create({ title: `by ${name}`, assignee: name, by: 'you', project: project.id }))
  const start = board.create({ title: 'two attempts', project: project.id, attempts: ['W5', 'W6'], by: 'you' })
  const [stuck, free] = board.attemptsOf(start)
  await until('the work to be handed in', () => [locked, flaky, sibling, last].every(task => task.status === 'in_review') && board.groupState(start) === 'ended' && !crew.running().length)
  for (const task of [locked, flaky, sibling, last]) { board.update(task.id, { by: 'you', status: 'cancelled' }); task.updatedAt = new Date(Date.now() - 8 * 86400000).toISOString() }
  start.group.closed = 'dropped'
  // a git that stopped half-way left its lock, in a copy that holds work nobody saved and a branch of its own
  const leaveLock = task => {
    writeFileSync(join(task.copy.dir, 'unsaved.txt'), 'not saved yet\n'); gitIn(task.copy.dir, 'branch', 'aside')
    writeFileSync(join(task.copy.dir, '.git/index.lock'), '')
    return { head: gitIn(task.copy.dir, 'rev-parse', 'HEAD'), aside: gitIn(task.copy.dir, 'rev-parse', 'aside'), status: gitIn(task.copy.dir, 'status', '--porcelain') }
  }
  const whole = (task, was) => {
    assert.equal(readFileSync(join(task.copy.dir, '.git/index.lock'), 'utf8'), '', `${task.id}: the lock is not the tidy's to remove`)
    assert.equal(readFileSync(join(task.copy.dir, 'unsaved.txt'), 'utf8'), 'not saved yet\n', `${task.id}: its unsaved work is as it was`)
    assert.deepEqual({ head: gitIn(task.copy.dir, 'rev-parse', 'HEAD'), aside: gitIn(task.copy.dir, 'rev-parse', 'aside'), status: gitIn(task.copy.dir, 'status', '--porcelain') }, was, `${task.id}: nothing was saved, moved or dropped in it`)
    assert.equal(gitIn(task.copy.dir, 'branch', '--show-current'), task.copy.branch)
    assert.throws(() => childProcess.execFileSync('git', ['-C', repo, 'show', `${task.copy.branch}:unsaved.txt`], { stdio: 'ignore' }), 'nothing of it was stored half-way')
  }
  const wasLocked = leaveLock(locked), wasStuck = leaveLock(stuck)
  assert.match(wasLocked.status, /\?\? unsaved\.txt/)
  // and in the next copy git fails once, at its first save, the way a passing fault does
  const run = childProcess.execFile; let failures = 0
  const failing = () => {
    childProcess.execFile = (file, args, ...rest) => args.includes(flaky.copy.dir) && args.includes('add')
      ? (failures++, run(file, ['-C', flaky.copy.dir, 'rev-parse', '--verify', 'refs/heads/a-passing-fault'], ...rest))
      : run(file, args, ...rest)
    syncBuiltinESMExports()
  }
  const sweep = async () => { board.collectedAt = 0; try { await board.collectAsync() } finally { childProcess.execFile = run; syncBuiltinESMExports() } }
  const head = git('rev-parse', 'HEAD')
  failing(); await sweep()
  assert.equal(board.collecting, false, 'the sweep came to its end')
  for (const task of [sibling, last]) {
    assert.equal(existsSync(task.copy.dir), false, `${task.id}: a copy after the two that failed is still collected`)
    assert.equal(git('show', `${task.copy.branch}:${task.assignee}.txt`), `by ${task.assignee}`)
    assert.match(task.thread.at(-1).text, /its copy of the project was removed: the task was cancelled more than a week ago/)
  }
  whole(locked, wasLocked); whole(stuck, wasStuck)
  const about = task => logged.filter(line => line.startsWith(`${task.id}: `))
  assert.equal(about(locked).length, 1, `one line for the locked copy: ${about(locked)}`)
  assert.match(about(locked)[0], /kept its copy: a git lock file is in the way \(.*[\\/]\.git[\\/]index\.lock\)/); assert.equal(about(locked)[0].includes(locked.copy.dir), true, 'the log names the copy and its lock file')
  assert.equal(locked.thread.some(entry => /its copy of the project was removed/.test(entry.text)), false)
  assert.ok(failures > 0, 'git did fail in the next copy'); assert.equal(existsSync(join(flaky.copy.dir, 'W2.txt')), true, 'the copy git failed in stays')
  assert.ok(about(flaky).length > 0 && about(flaky).every(line => /(?:kept its copy|left its copy alone): .*Needed a single revision/.test(line) && !line.includes('\n') && !line.includes('Command failed')), `the log gives the short reason git gave: ${about(flaky)}`)
  assert.equal(flaky.thread.some(entry => /its copy of the project was removed/.test(entry.text)), false)
  // the unkept attempt with the lock says so once, in plain words; the other attempt of the same group still goes
  assert.match(stuck.copyLeft, /^A git lock file \(\.git\/index\.lock\) is in its copy/); assert.match(stuck.copyLeft, /nothing is lost/)
  assert.match(about(stuck).join('\n'), /kept its copy: a git lock file is in the way/)
  assert.equal(existsSync(free.copy.dir), false, 'the attempt after the locked one is tidied'); assert.equal(git('show', `${free.copy.branch}:W6.txt`), 'by W6')
  assert.equal(git('rev-parse', 'HEAD'), head, 'nothing was merged'); assert.equal(git('status', '--porcelain'), '')
  ok('collectAsync: a copy with a leftover .git/index.lock is skipped whole with the reason logged, and the copies after it are still collected')
  ok('collectAsync: a git that fails in one copy keeps that copy, logs the short reason, and does not stop the copies after it')

  // the same sweep again: still skipped, still whole, and the owner is not told a second time
  logged.length = 0; failing(); await sweep()
  whole(locked, wasLocked); whole(stuck, wasStuck)
  assert.equal(about(locked).length, 1); assert.equal(about(stuck).length, 0, 'the log is not told again about the attempt')
  assert.equal(stuck.thread.filter(entry => /could not be removed\. A git lock file/.test(entry.text)).length, 1, 'said once on the task')
  // the fault has passed and the locks are taken away by whoever owns them: the next tidy stores everything and the copies go
  for (const task of [locked, stuck]) rmSync(join(task.copy.dir, '.git/index.lock'))
  logged.length = 0; await sweep()
  for (const task of [locked, stuck, flaky]) assert.equal(existsSync(task.copy.dir), false, `${task.id}: its copy goes at the next tidy`)
  for (const task of [locked, stuck]) assert.equal(git('show', `${task.copy.branch}:unsaved.txt`), 'not saved yet', 'the work nobody had saved is on its branch')
  assert.equal(git('show', `${flaky.copy.branch}:W2.txt`), 'by W2'); assert.equal(stuck.copyLeft, undefined); assert.deepEqual(logged, [])
  assert.equal(git('rev-parse', 'HEAD'), head); assert.equal(git('status', '--porcelain'), '')
  board.stop(); crew.close?.(); rmSync(dir, { recursive: true, force: true }); rmSync(repo, { recursive: true, force: true })
  ok('collectAsync: once the lock is gone and git works again, the next tidy stores the unsaved work and removes the copies')
}

{ // ---- how many agents each tool has and what they are doing: from memory only, and fast on a team of thousands
  const dir = mkdtempSync(join(tmpdir(), 'scale-balance-'))
  const crew = new Crew({ stateDir: dir }), board = new Board(crew)
  assert.deepEqual(board.teamBalance(), { byTool: {}, pendingSwitches: 0 }, 'an empty team')

  const going = (id, more) => crew.workers.set(id, runOf(id, { status: 'running', ...more }))
  crew.team = [
    { name: 'Worker', cli: 'claude' }, { name: 'Helped', cli: 'claude' }, { name: 'Idle', cli: 'claude' }, { name: 'Ended', cli: 'claude' },
    { name: 'Paused', cli: 'claude', paused: true, pausedWhy: 'by you' }, { name: 'PausedAtWork', cli: 'codex', paused: true, pausedWhy: 'budget' },
    { name: 'Switching', cli: 'codex', pendingSwitch: { cli: 'claude' } }, { name: 'SwitchLater', cli: 'codex', pendingSwitch: { cli: 'claude' } },
    { name: 'PausedSwitch', cli: 'claude', paused: true, pendingSwitch: { cli: 'codex' } }, { name: 'Loose' }, { name: 'LooseAtWork', cli: '' }]
  going('r1', { member: 'worker' }); going('r2', { actsFor: 'Helped' }); going('r3', { member: 'PausedAtWork' }); going('r4', { member: 'Switching' }); going('r5', { member: 'LooseAtWork' })
  going('r6', { member: 'Worker' }); going('r7', { member: 'Nobody' }); going('r8', {}); crew.workers.set('r9', runOf('r9', { member: 'Ended' }))
  const balance = board.teamBalance()
  assert.deepEqual(balance, {
    byTool: {
      claude: { total: 6, active: 2, idle: 2, paused: 2, pendingSwitch: 1 },
      codex: { total: 3, active: 1, idle: 1, paused: 1, pendingSwitch: 2 },
      '(none)': { total: 2, active: 1, idle: 1, paused: 0, pendingSwitch: 0 },
    },
    pendingSwitches: 3,
  }, 'a pause wins over a run, a name is matched whatever its case, and a helper counts for whom it works')
  for (const member of crew.team) {
    const state = member.paused ? 'paused' : board.atWork(member.name) ? 'active' : 'idle'
    assert.ok(balance.byTool[member.cli || '(none)'][state] > 0, `${member.name} is counted as ${state}`)
  }
  for (const tool of Object.values(balance.byTool)) assert.equal(tool.active + tool.idle + tool.paused, tool.total, 'everyone is in exactly one of the three')
  assert.equal(typeof balance.pendingSwitches, 'number'); assert.equal(typeof balance.byTool.claude.pendingSwitch, 'number')
  ok('teamBalance: working, idle, paused, waiting to switch and without a tool are each counted once per tool')

  const tools = ['claude', 'codex', 'gemini', undefined]
  crew.workers.clear()
  crew.team = Array.from({ length: 6000 }, (_, i) => ({ name: `Agent${i}`, cli: tools[i % 4], ...(i % 10 === 0 ? { paused: true } : {}), ...(i % 25 === 0 ? { pendingSwitch: { cli: 'codex' } } : {}) }))
  for (let i = 0; i < 300; i++) going(`w${i}`, { member: `agent${i * 20 + 1}` }) // none of these is paused
  for (let i = 0; i < 2500; i++) crew.workers.set(`old${i}`, runOf(`old${i}`, { member: `Agent${i}` }))
  const real = { ...fs }, exec = { execFile: childProcess.execFile, execFileSync: childProcess.execFileSync, spawn: childProcess.spawn, changes: Board.prototype.changes, list: board.list }
  let looked = 0
  const count = call => (...args) => { looked++; return call(...args) }
  const reads = ['statSync', 'lstatSync', 'existsSync', 'readdirSync', 'readFileSync', 'accessSync', 'realpathSync', 'openSync']
  for (const name of reads) fs[name] = count(real[name])
  for (const name of ['execFile', 'execFileSync', 'spawn']) childProcess[name] = count(exec[name])
  Board.prototype.changes = function (...args) { looked++; return exec.changes.apply(this, args) }
  board.list = (...args) => { looked++; return exec.list.apply(board, args) }
  syncBuiltinESMExports()
  let big, took = Infinity
  try { for (let n = 0; n < 50; n++) { const start = performance.now(); big = board.teamBalance(); took = Math.min(took, performance.now() - start) } }
  finally { for (const name of reads) fs[name] = real[name]; Object.assign(childProcess, { execFile: exec.execFile, execFileSync: exec.execFileSync, spawn: exec.spawn }); syncBuiltinESMExports(); Board.prototype.changes = exec.changes; delete board.list }
  assert.equal(looked, 0, 'no file, no folder, no git, no look through the tasks')
  assert.ok(took < 10, `under 10 ms on a team of 6,000 with 300 at work: ${took.toFixed(3)} ms`)
  assert.deepEqual(Object.keys(big.byTool), ['claude', 'codex', 'gemini', '(none)'])
  const sum = key => Object.values(big.byTool).reduce((all, tool) => all + tool[key], 0)
  assert.deepEqual([sum('total'), sum('active'), sum('paused'), sum('idle'), sum('pendingSwitch'), big.pendingSwitches], [6000, 300, 600, 5100, 240, 240])
  assert.deepEqual(big.byTool.codex, { total: 1500, active: 300, idle: 1200, paused: 0, pendingSwitch: 60 }, 'every run was of an agent on that tool')
  board.stop(); crew.close?.(); rmSync(dir, { recursive: true, force: true })
  ok('teamBalance: a team of 6,000 is counted in under a millisecond from memory alone')
}

{ // ---- what the last day cost and why its runs failed: from memory only, and fast on thousands of ended runs
  const dir = mkdtempSync(join(tmpdir(), 'scale-recent-'))
  const crew = new Crew({ stateDir: dir }), board = new Board(crew)
  const none = { runs: 0, done: 0, failed: 0, stopped: 0, costUsd: 0, byReason: {} }
  assert.deepEqual(board.recentStats(), { windowMs: 86400000, ...none, byTool: {} }, 'an empty board')

  const tools = ['claude', 'codex', 'gemini', undefined], whys = ['limit', 'sign-in', 'session', undefined, ''], made = Date.now()
  const ago = hours => new Date(Date.now() - hours * 3600000).toISOString()
  // 6,000 runs of the last day: every fifth failed, every twentieth was stopped, the rest are done, and each cost a quarter of a cent
  for (let i = 0; i < 6000; i++) crew.workers.set(`r${i}`, runOf(`r${i}`, { cli: tools[i % 4], status: i % 5 === 0 ? 'failed' : i % 20 === 1 ? 'stopped' : 'done', endedAt: ago(1 + i % 20), costUsd: 0.0025, ...(i % 5 === 0 ? { failedWhy: whys[i / 5 % 5] } : {}) }))
  for (let i = 0; i < 1000; i++) crew.workers.set(`old${i}`, runOf(`old${i}`, { cli: 'claude', status: 'failed', failedWhy: 'limit', endedAt: ago(30), costUsd: 1 }))
  for (let i = 0; i < 300; i++) crew.workers.set(`w${i}`, runOf(`w${i}`, { cli: 'codex', status: 'running', costUsd: 1 }))
  const real = { ...fs }, exec = { execFile: childProcess.execFile, execFileSync: childProcess.execFileSync, spawn: childProcess.spawn, changes: Board.prototype.changes, list: board.list, events: crew.events.get, save: board.save, crewSave: crew.save }
  let looked = 0
  const count = call => (...args) => { looked++; return call(...args) }
  const reads = ['statSync', 'lstatSync', 'existsSync', 'readdirSync', 'readFileSync', 'accessSync', 'realpathSync', 'openSync', 'writeFileSync', 'renameSync']
  for (const name of reads) fs[name] = count(real[name])
  for (const name of ['execFile', 'execFileSync', 'spawn']) childProcess[name] = count(exec[name])
  Board.prototype.changes = function (...args) { looked++; return exec.changes.apply(this, args) }
  board.list = (...args) => { looked++; return exec.list.apply(board, args) }
  crew.events.get = (...args) => { looked++; return exec.events.apply(crew.events, args) }
  board.save = crew.save = () => { looked++ }
  syncBuiltinESMExports()
  let big, took = Infinity
  try { for (let n = 0; n < 50; n++) { const start = performance.now(); big = board.recentStats(); took = Math.min(took, performance.now() - start) } }
  finally { for (const name of reads) fs[name] = real[name]; Object.assign(childProcess, { execFile: exec.execFile, execFileSync: exec.execFileSync, spawn: exec.spawn }); syncBuiltinESMExports(); Board.prototype.changes = exec.changes; delete board.list; crew.events.get = exec.events; board.save = exec.save; crew.save = exec.crewSave }
  assert.equal(looked, 0, 'no file, no folder, no git, no log, no save, no look through the tasks')
  assert.ok(took < 10, `under 10 ms on 6,000 runs of the last day among 7,300: ${took.toFixed(3)} ms`)
  assert.deepEqual(Object.keys(big), ['windowMs', 'runs', 'done', 'failed', 'stopped', 'costUsd', 'byReason', 'byTool'])
  assert.deepEqual(Object.keys(big.byTool), ['claude', 'codex', 'gemini', '(none)'])
  const { byTool, ...all } = big
  assert.deepEqual(all, { windowMs: 86400000, runs: 6000, done: 4500, failed: 1200, stopped: 300, costUsd: 15, byReason: { limit: 240, 'sign-in': 240, session: 240, other: 480 } }, 'the older and the running ones add neither cost nor reason')
  const sum = key => Object.values(byTool).reduce((total, tool) => total + tool[key], 0)
  assert.deepEqual([sum('runs'), sum('done'), sum('failed'), sum('stopped'), sum('costUsd')], [6000, 4500, 1200, 300, 15])
  for (const [name, tool] of Object.entries(byTool)) {
    assert.deepEqual(Object.keys(tool), ['runs', 'done', 'failed', 'stopped', 'costUsd', 'byReason'], name)
    assert.equal(tool.runs, 1500); assert.equal(tool.costUsd, 3.75, `${name} cost its own 1,500 runs and no more`)
    assert.equal(Object.values(tool.byReason).reduce((total, n) => total + n, 0), tool.failed, `every failed run of ${name} has one reason`)
  }
  for (const why of Object.keys(big.byReason)) assert.equal(Object.values(byTool).reduce((total, tool) => total + (tool.byReason[why] ?? 0), 0), big.byReason[why], why)
  const hour = { ...none, runs: 300, failed: 300, costUsd: 0.75, byReason: { limit: 60, 'sign-in': 60, session: 60, other: 120 } }
  // the newest runs ended an hour before they were made, so the hour is counted as of that moment: a moment later they are just outside it
  const clock = Date.now; Date.now = () => made
  try { assert.deepEqual(board.recentStats(1), { windowMs: 3600000, ...hour, byTool: { claude: hour } }, 'a shorter window, given in hours, takes only its own') } finally { Date.now = clock }
  assert.equal(board.recentStats(1).runs, 0, 'and an hour is an hour, not an hour and a half'); assert.deepEqual(board.recentStats(1.5), { windowMs: 5400000, ...hour, byTool: { claude: hour } }, 'part of an hour is not rounded away')
  // a week takes in the 1,000 runs of 30 hours ago that the last day leaves out, and no window is slower than another
  const week = board.recentStats(168)
  assert.deepEqual(Object.keys(week), Object.keys(big)); assert.equal(week.windowMs, 604800000); assert.equal(week.runs, 7000); assert.equal(week.failed, 2200); assert.equal(week.costUsd, 1015)
  assert.deepEqual(week.byReason, { limit: 1240, 'sign-in': 240, session: 240, other: 480 }); assert.equal(week.byTool.claude.runs, 2500); assert.deepEqual(week.byTool.codex, byTool.codex)
  assert.deepEqual(board.recentStats(200), week, 'more than a week is a week'); assert.deepEqual(board.recentStats(Infinity), big, 'and no number at all is the last day')
  for (const hours of [1, 24, 168]) {
    let quickest = Infinity
    for (let n = 0; n < 50; n++) { const start = performance.now(); board.recentStats(hours); quickest = Math.min(quickest, performance.now() - start) }
    assert.ok(quickest < 10, `under 10 ms for the last ${hours} hours of 7,300 runs: ${quickest.toFixed(3)} ms`)
  }
  board.stop(); crew.close?.(); rmSync(dir, { recursive: true, force: true })
  ok('recentStats: the cost and the failure reasons of 6,000 runs are counted in under a millisecond from memory alone')
}

{ // ---- the agents and the goals of the page: one pass over the tasks and one over the runs, whatever the size of the team
  const dir = mkdtempSync(join(tmpdir(), 'scale-views-'))
  const names = Array.from({ length: 300 }, (_, i) => `Agent${i}`), states = ['todo', 'in_progress', 'in_review', 'done', 'blocked', 'cancelled']
  // 300 goals: G-1 to G-10 on top, the rest five to a parent; G-300 names a parent that is not there
  const goals = Array.from({ length: 300 }, (_, i) => ({ id: `G-${i + 1}`, title: `goal ${i + 1}`, status: 'active', ...(i === 299 ? { parent: 'G-gone' } : i >= 10 ? { parent: `G-${Math.floor(i / 5)}` } : {}) }))
  const projects = Array.from({ length: 40 }, (_, i) => ({ id: `P-${i + 1}`, name: `project ${i + 1}`, ...(i % 4 ? { goal: `G-${i * 7 + 1}` } : {}) }))
  // a goal of its own, the goal of its project, a goal that is not there, or none; an agent, a name in another case, or nobody
  const tasks = Array.from({ length: 6000 }, (_, i) => taskOf(i + 1, undefined, { status: states[i % 6], assignee: i % 11 === 0 ? undefined : i % 13 === 0 ? names[i % 300].toLowerCase() : names[(i * 7) % 300],
    ...(i % 3 === 0 ? { goal: `G-${(i % 310) + 1}` } : {}), ...(i % 2 ? { project: `P-${(i % 45) + 1}` } : {}) }))
  save(dir, 'team.json', names.map((name, i) => ({ name, cli: 'fake', ...(i % 9 === 0 ? { startStep: 1 } : {}) })))
  save(dir, 'workers.json', [
    ...Array.from({ length: 2500 }, (_, i) => runOf(`old${i}`, { member: names[i % 300], costUsd: i / 1000 })),
    // at work: under its own name, as a helper acting for an agent (not counted), under a name in another case (not counted), for nobody
    ...Array.from({ length: 400 }, (_, i) => runOf(`w${i}`, { status: 'running', taskId: `T-${i + 1}`, lastLine: `line ${i}`, ...(i % 5 === 0 ? { actsFor: names[i % 300] } : i % 7 === 0 ? { member: names[i % 300].toLowerCase() } : i % 31 === 0 ? {} : { member: names[(i * 3) % 300] }) })),
  ])
  save(dir, 'board.json', { tasks, goals, projects, counter: tasks.length, ids: { G: 300, P: 40, R: 0 } })
  const crew = new Crew({ stateDir: dir }), board = new Board(crew)
  for (let i = 0; i < 400; i++) Object.assign(crew.get(`w${i}`), { status: 'running', taskId: `T-${i + 1}`, lastLine: `line ${i}` }) // whatever loading made of a run with no program
  assert.equal(crew.running().length, 400); assert.equal(board.goals.size, 300); assert.equal(board.list().length, 6000)

  // the full recount: every run and every task once for each agent, every task once for each goal and again for each goal under it
  const agentsByScan = () => crew.team.map(member => {
    const runs = crew.running().filter(worker => worker.member === member.name), range = board.stepRange(member)
    return { ...member, startStep: range.start, maxStep: range.max, ladderTop: range.top, spendUsd: board.spend(member.name), running: runs.map(worker => ({ id: worker.id, taskId: worker.taskId, lastLine: worker.lastLine })),
      openTasks: board.list().filter(task => task.assignee === member.name && !['done', 'cancelled'].includes(task.status)).length }
  })
  const goalsByScan = () => {
    const all = board.list()
    const direct = id => all.filter(task => (task.goal ?? board.projects.get(task.project)?.goal) === id)
    const under = id => [...direct(id), ...[...board.goals.values()].filter(goal => goal.parent === id).flatMap(goal => under(goal.id))]
    return [...board.goals.values()].map(goal => { const found = under(goal.id); return { ...goal, tasks: found.length, done: found.filter(task => task.status === 'done').length, open: found.filter(task => !['done', 'cancelled'].includes(task.status)).length } })
  }
  const timed = call => { let value, took = Infinity; for (let n = 0; n < 10; n++) { const start = performance.now(); value = call(); took = Math.min(took, performance.now() - start) } return { value, took } }
  const wantAgents = agentsByScan(), wantGoals = goalsByScan()
  assert.ok(wantAgents.some(agent => agent.running.length > 1) && wantAgents.some(agent => !agent.running.length) && wantAgents.some(agent => agent.spendUsd > 0), 'the fixture has agents with several runs, with none, and with spend')
  assert.equal(wantAgents.reduce((sum, agent) => sum + agent.running.length, 0), crew.running().filter(worker => names.includes(worker.member)).length, 'a helper and a name in another case are nobody\'s run')
  assert.ok(wantGoals[1].tasks > wantGoals[1].done + wantGoals[1].open && wantGoals[1].done > 0 && wantGoals[1].open > 0, 'the fixture has goals with tasks of every kind under them')

  // nothing but memory: no file, no folder, no git, no save
  const real = { ...fs }, exec = { execFile: childProcess.execFile, execFileSync: childProcess.execFileSync, spawn: childProcess.spawn }
  let looked = 0
  const count = call => (...args) => { looked++; return call(...args) }
  const reads = ['statSync', 'lstatSync', 'existsSync', 'readdirSync', 'readFileSync', 'accessSync', 'realpathSync', 'openSync', 'writeFileSync', 'renameSync']
  for (const name of reads) fs[name] = count(real[name])
  for (const name of Object.keys(exec)) childProcess[name] = count(exec[name])
  for (const owner of [board, crew]) for (const name of ['save', 'saveNow', 'saveInBackground']) owner[name] = () => { looked++ }
  syncBuiltinESMExports()
  let agents, views
  const revision = board.revision
  try { agents = timed(() => board.agents()); views = timed(() => board.goalViews()) }
  finally { for (const name of reads) fs[name] = real[name]; Object.assign(childProcess, exec); syncBuiltinESMExports(); for (const owner of [board, crew]) for (const name of ['save', 'saveNow', 'saveInBackground']) delete owner[name] }
  assert.equal(looked, 0, 'no file, no folder, no git, no save'); assert.equal(board.revision, revision)
  assert.deepEqual(agents.value, wantAgents, 'agents() is what a full recount finds')
  assert.deepEqual(views.value, wantGoals, 'goalViews() is what a full recount finds')
  assert.ok(agents.took < 10, `agents() on 6,000 tasks, 2,900 runs and 300 agents: ${agents.took.toFixed(2)} ms`)
  assert.ok(views.took < 10, `goalViews() on 6,000 tasks and 300 goals: ${views.took.toFixed(2)} ms`)
  ok(`agents() and goalViews(): 6,000 tasks, 300 agents and 300 goals match a full recount, from memory alone (${agents.took.toFixed(2)} ms and ${views.took.toFixed(2)} ms)`)

  // goals whose parents lead back round: the count ends, and each goal on the round holds the tasks of all of them once
  const own = id => wantGoals.find(goal => goal.id === id), sizes = ['tasks', 'done', 'open']
  const leaf = id => { const goal = board.goals.get(id); assert.ok(![...board.goals.values()].some(other => other.parent === id), `${id} has no goal under it`); return goal }
  const [a, b, c, self] = ['G-290', 'G-291', 'G-292', 'G-293'].map(leaf)
  const outside = wantGoals.filter(goal => !['G-290', 'G-291', 'G-292', 'G-293'].includes(goal.id) && !['G-57', 'G-58', 'G-11', 'G-2', 'G-1'].includes(goal.id))
  a.parent = 'G-292'; b.parent = 'G-290'; c.parent = 'G-291'; self.parent = 'G-293'
  const round = board.goalViews(), now = id => round.find(goal => goal.id === id)
  for (const size of sizes) {
    const sum = own('G-290')[size] + own('G-291')[size] + own('G-292')[size]
    for (const id of ['G-290', 'G-291', 'G-292']) assert.equal(now(id)[size], sum, `${id}: ${size} of the whole round, once`)
    assert.equal(now('G-293')[size], own('G-293')[size], 'a goal under itself counts its own tasks once')
  }
  assert.ok(own('G-290').tasks > 0 && own('G-293').tasks > 0)
  for (const goal of outside) assert.deepEqual(now(goal.id), goal, `${goal.id} is not on the round, and is counted as before`)
  ok('goalViews(): goals whose parents lead back round are counted once each, and the count ends')

  // ---- once stop() has returned, the board file is not written again
  const file = join(dir, 'board.json')
  board.get('T-1').title = 'the last word'; board.save(); board.stop()
  const last = readFileSync(file, 'utf8')
  assert.equal(JSON.parse(last).tasks[0].title, 'the last word', 'stop() writes what was waiting')
  board.get('T-1').title = 'too late'
  board.save(); assert.ok(!board.timer && !board.saveMaxTimer, 'save() sets no timer')
  board.saveNow(); board.saveNowStrict(); await board.saveInBackground(); await sleep(250)
  assert.equal(readFileSync(file, 'utf8'), last, 'save(), saveNow(), saveNowStrict() and the background save leave board.json as stop() wrote it')
  assert.deepEqual(leftovers(dir), [])
  crew.close(); rmSync(dir, { recursive: true, force: true })
  ok('the board: after stop() has returned, no save of any kind writes board.json')
}

{ // ---- the state of a crew with 2,000 ended runs carries a hundred of them; everything counted still counts them all
  const dir = mkdtempSync(join(tmpdir(), 'scale-trim-'))
  const nowMs = Date.now(), stamp = ms => new Date(ms).toISOString(), month = stamp(nowMs).slice(0, 7)
  const began = stamp(Math.max(Date.parse(`${month}-01T00:00:00.000Z`), nowMs - 20 * 3600000)) // always this month, also on the 1st
  const run = (id, more = {}) => runOf(id, { member: 'W1', startedAt: began, lastAt: stamp(nowMs), ...more })
  // five that will run, first in the file; then 2,000 that ended half a minute apart over the last 17 hours. Some
  // failed on a usage limit within the last two hours, but before the newest hundred.
  const live = ['r0', 'r1', 'r2', 'r3', 'r4']
  const ended = Array.from({ length: 2000 }, (_, i) => run(`e${i}`, { member: i % 2 ? 'W1' : 'W2', costUsd: i / 1000, endedAt: stamp(nowMs - (2000 - i) * 30000),
    ...(i % 3 === 0 ? { status: 'failed', failedWhy: i >= 1800 && i < 1860 ? 'limit' : 'crash' } : i % 7 === 0 ? { status: 'stopped' } : {}) }))
  save(dir, 'team.json', [{ name: 'W1', cli: 'fake' }, { name: 'W2', cli: 'fake' }])
  save(dir, 'workers.json', [...live.map(id => run(id, id === 'r4' ? { parent: { kind: 'worker', id: 'e3' } } : {})), ...ended])
  const boards = new Set(), agents = Board.prototype.agents
  Board.prototype.agents = function () { boards.add(this); return agents.call(this) }
  let handler, shutDown
  await apply({
    logger: { warn() {}, info() {} }, agents: { list: () => [], get: () => undefined }, on() {}, get: () => undefined,
    webServer: { getOrigin: () => 'http://127.0.0.1:3080', register: entry => { handler = entry.handler; return () => {} } }, effect: make => { shutDown = make() },
  }, { stateDir: dir, toolCheckTimeoutMs: 400 })
  const pageToken = ownerToken(dir)
  const ask = async path => {
    let text = '', status
    await handler(Object.assign(Readable.from([]), { method: 'GET', url: `/crew/api/${path}`, headers: { host: '127.0.0.1:3080', 'x-crew-request': '1', 'x-crew-owner-token': pageToken }, socket: { remoteAddress: '127.0.0.1' } }), { writeHead: code => { status = code }, end: chunk => { text += chunk ?? '' } })
    assert.equal(status, 200, text)
    return { value: JSON.parse(text), bytes: Buffer.byteLength(text) }
  }
  await ask('state')
  Board.prototype.agents = agents
  const board = [...boards][0], crew = board.crew
  for (const id of live) Object.assign(crew.get(id), { status: 'running', endedAt: undefined })
  assert.equal(crew.workers.size, 2005)
  const listed = crew.list().map(worker => worker.id)
  const spent = crew.list().filter(worker => worker.startedAt.startsWith(month)).reduce((sum, worker) => sum + (worker.costUsd ?? 0), 0)
  const limits = board.toolLimits(), spend = board.spendAll(), stats = board.recentStats()
  assert.equal(limits.fake.count, 20); assert.ok(Math.abs(spend - spent) < 1e-6); assert.ok(Math.abs(spent - 1999) < 1e-6, 'every run was started this month'); assert.equal(stats.runs, 2000)

  const trimmed = await ask('state'), ids = trimmed.value.workers.map(worker => worker.id)
  // the five running, the ended run that a running helper sits under, and the hundred that ended last: in the crew's order
  assert.deepEqual(ids, ['r0', 'r1', 'r2', 'r3', 'r4', 'e3', ...Array.from({ length: 100 }, (_, i) => `e${1900 + i}`)])
  assert.equal(trimmed.value.workers.filter(worker => worker.status === 'running').length, 5)
  const whole = await ask('state?allWorkers=1')
  assert.deepEqual(whole.value.workers.map(worker => worker.id), listed)
  const size = value => Buffer.byteLength(JSON.stringify(value.workers))
  assert.ok(size(trimmed.value) * 15 < size(whole.value), `${size(trimmed.value)} bytes of runs instead of ${size(whole.value)}`)
  assert.ok(whole.bytes - trimmed.bytes > size(whole.value) * 0.9, 'the answer is smaller by the runs left out')
  // nothing in memory moved, and all that is counted is counted from every run
  assert.equal(crew.workers.size, 2005); assert.deepEqual(crew.list().map(worker => worker.id), listed)
  assert.deepEqual(board.toolLimits(), limits); assert.equal(board.spendAll(), spend)
  for (const { value } of [trimmed, whole]) { assert.equal(value.spendUsd, spend); assert.deepEqual(value.toolLimits, limits); assert.equal(value.agents.reduce((sum, agent) => sum + agent.spendUsd, 0).toFixed(6), spend.toFixed(6)) }
  const counted = board.recentStats(), health = (await ask('health')).value
  assert.deepEqual(health.recent24h, counted); assert.deepEqual({ ...counted, windowMs: 0 }, { ...stats, windowMs: 0 }, 'the last day still counts all 2,000')
  assert.equal(health.recent24h.runs, 2000); assert.equal(health.recent24h.failed, 667); assert.equal(health.running, 5); assert.deepEqual(health.toolLimits, limits)
  // the two answers have their own tags, and neither is taken for the other
  assert.notEqual(whole.value.tag, trimmed.value.tag)
  assert.deepEqual((await ask(`state?since=${trimmed.value.tag}`)).value, { same: true, tag: trimmed.value.tag })
  assert.equal((await ask(`state?allWorkers=1&since=${trimmed.value.tag}`)).value.workers.length, 2005)
  assert.deepEqual((await ask(`state?allWorkers=1&since=${whole.value.tag}`)).value, { same: true, tag: whole.value.tag })
  assert.deepEqual((await ask(`state?since=${trimmed.value.tag}`)).value, { same: true, tag: trimmed.value.tag }, 'asking for all left the ordinary poll as it was')
  assert.equal((await ask(`state?since=${whole.value.tag}`)).value.workers.length, 106)
  // a run that left the page still tells it when its figures change: the stamp reads every run
  crew.get('e5').costUsd = 9
  const moved = (await ask(`state?since=${trimmed.value.tag}`)).value
  assert.equal(moved.same, undefined); assert.equal(moved.workers.length, 106); assert.equal(moved.spendUsd, board.spendAll()); assert.ok(moved.spendUsd > spend + 8)
  for (const id of live) crew.get(id).status = 'done'
  await shutDown(); rmSync(dir, { recursive: true, force: true })
  ok('2,000 ended runs: the state carries the running ones and the newest hundred, a fifteenth of the bytes; the crew, the spend, the limits and health count them all')
}

{ // ---- a task that lives for months: thousands of comments and runs, and a thread that stays small
  const dir = mkdtempSync(join(tmpdir(), 'scale-thread-'))
  const file = join(dir, 'board.json'), words = 'x'.repeat(400)
  const entry = n => ({ n, at, by: n % 3 ? 'W1' : 'board', kind: n % 3 ? 'comment' : 'run', text: n % 3 ? `report ${n} ${words}` : 'started working' })
  // T-2 was saved before there was a limit, with 2,500 entries; the other 6,000 tasks are ordinary
  const tasks = Array.from({ length: 6000 }, (_, i) => taskOf(i + 1, i < 20 ? undefined : `T-${Math.floor(i / 5)}`))
  tasks[1].thread = Array.from({ length: 2500 }, (_, i) => entry(i + 1))
  save(dir, 'board.json', { tasks, counter: tasks.length })
  const legacyBytes = Buffer.byteLength(JSON.stringify(tasks[1]))
  const crew = new Crew({ stateDir: dir, maxRunning: 0 }), board = new Board(crew)
  const long = board.get('T-2')
  assert.equal(long.thread.length, MAX_THREAD, 'trimmed as the board was read'); assert.equal(long.threadTrimmed, 2200)
  const head = long.thread.slice(0, THREAD_HEAD_KEEP).map(item => item.n)
  assert.deepEqual(head, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
  // 2,400 more comments and runs, as months of work would add
  let last = long.thread.at(-1).n
  const began = performance.now()
  for (let i = 0; i < 2400; i++) {
    const made = board.note(long, i % 3 ? 'W1' : 'board', i % 3 ? 'comment' : 'run', i % 3 ? `report ${i} ${words}` : 'started working')
    assert.equal(made.n, ++last, 'the number of each new entry goes up by one')
    assert.ok(long.thread.length <= MAX_THREAD)
  }
  const writing = performance.now() - began
  assert.ok(writing < 2000, `2,400 entries on a full thread took ${Math.round(writing)} ms`)
  assert.equal(long.thread.length, MAX_THREAD); assert.equal(long.threadTrimmed, 4600); assert.equal(last, 4900)
  assert.deepEqual(long.thread.slice(0, THREAD_HEAD_KEEP).map(item => item.n), head, 'the opening of the task is still there')
  assert.deepEqual(long.thread.slice(THREAD_HEAD_KEEP).map(item => item.n), Array.from({ length: MAX_THREAD - THREAD_HEAD_KEEP }, (_, i) => 4611 + i), 'and its newest 290')
  for (const task of board.list()) if (task !== long) assert.ok(!('threadTrimmed' in task), `${task.id} was never trimmed`)

  // the task, its page and the board file are all small, and quick to write out
  const taskBytes = Buffer.byteLength(JSON.stringify(long))
  assert.ok(taskBytes < 200_000, `the task is ${taskBytes} bytes`)
  assert.ok(taskBytes * 5 < legacyBytes, `${taskBytes} bytes now, ${legacyBytes} as it was saved`)
  const timed = work => { const from = performance.now(); const value = work(); return [value, performance.now() - from] }
  const [page, pageMs] = timed(() => JSON.stringify(board.detail(long)))
  assert.ok(Buffer.byteLength(page) < 250_000 && pageMs < 100, `the page of the task: ${Buffer.byteLength(page)} bytes in ${Math.round(pageMs)} ms`)
  assert.equal(JSON.parse(page).thread.length, MAX_THREAD); assert.equal(JSON.parse(page).threadTrimmed, 4600)
  const [text, textMs] = timed(() => board.threadText(long))
  assert.ok(text.length < 62_000 && textMs < 100, `threadText: ${text.length} characters in ${Math.round(textMs)} ms`)
  assert.match(text, /report 2399 /)
  const [whole, wholeMs] = timed(() => JSON.stringify(board.toSave()))
  assert.ok(wholeMs < 1000, `the whole board as text took ${Math.round(wholeMs)} ms`)
  const [, saveMs] = timed(() => board.saveNow())
  assert.ok(saveMs < 2000, `saving the board took ${Math.round(saveMs)} ms`)
  const onDisk = readFileSync(file, 'utf8')
  assert.ok(Buffer.byteLength(onDisk) < Buffer.byteLength(whole) * 1.5 + 1000)
  const others = Buffer.byteLength(JSON.stringify(tasks.filter(task => task.id !== 'T-2')))
  assert.ok(Buffer.byteLength(onDisk) < others * 1.5 + 250_000, `board.json is ${Buffer.byteLength(onDisk)} bytes: the long task adds no more than a bounded thread`)
  const saved = JSON.parse(onDisk).tasks.find(task => task.id === 'T-2')
  assert.equal(saved.thread.length, MAX_THREAD); assert.equal(saved.threadTrimmed, 4600)
  assert.equal(JSON.parse(onDisk).tasks.filter(task => 'threadTrimmed' in task).length, 1)
  board.stop()

  // read again: nothing more is let go, the numbering carries on, and the summary of the task is as before
  const [again, loadMs] = timed(() => new Board(new Crew({ stateDir: dir, maxRunning: 0 })))
  assert.ok(loadMs < 3000, `reading the board back took ${Math.round(loadMs)} ms`)
  assert.deepEqual(again.get('T-2').thread, long.thread); assert.equal(again.get('T-2').threadTrimmed, 4600)
  assert.deepEqual(again.summary(again.get('T-2')), board.summary(long))
  assert.equal(again.note(again.get('T-2'), 'you', 'comment', 'still here').n, 4901); assert.equal(again.get('T-2').threadTrimmed, 4601)
  again.stop(); crew.close?.(); rmSync(dir, { recursive: true, force: true })
  ok('a task with 4,900 comments and runs keeps a thread of 300, counts the 4,600 let go, and leaves board.json small and quick to write')
}


console.log(`\n${passed} checks passed`)
process.exit(0)
