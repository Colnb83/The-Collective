// The /crew/api door, driven with a stand-in for DSH: who may do what. The agents are a tiny shell command that
// writes its pass to a file and waits, so nothing real is started and the live state is never touched.
// Run with: node test/api.test.mjs
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { apply, pageVersion } from '../lib/index.js'

let passed = 0
const ok = name => { passed++; console.log(`ok   ${name}`) }
const dir = mkdtempSync(join(tmpdir(), 'api-check-'))
let handler, shutDown
const ctx = {
  logger: { warn() {}, info() {} }, agents: { list: () => [], get: () => undefined }, on() {}, get: () => undefined,
  webServer: { getOrigin: () => 'http://127.0.0.1:3080', register: entry => { handler = entry.handler; return () => {} } },
  effect: make => { shutDown = make() },
}
await apply(ctx, { stateDir: dir, toolCheckTimeoutMs: 400 })

/** One request. `as` is 'page' (the owner's browser), a worker's pass, or nothing (some other program on this computer). */
const ask = async (method, path, { as, body, host = '127.0.0.1:3080', address = '127.0.0.1', origin, page = false } = {}) => {
  const headers = { host, ...(origin ? { origin } : {}), ...(as === 'page' || page ? { 'x-crew-request': '1' } : {}), ...(as && as !== 'page' ? { 'x-crew-ticket': as } : {}) }
  const req = Object.assign(Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]), { method, url: `/crew/api/${path}`, headers, socket: { remoteAddress: address } })
  let status, text = ''
  await handler(req, { writeHead: code => { status = code }, end: chunk => { text += chunk ?? '' } })
  return { status, value: text ? JSON.parse(text) : {} }
}
const good = async (...args) => { const got = await ask(...args); assert.equal(got.status, 200, JSON.stringify(got.value)); return got.value }
const until = async (check, what, ms = 8000) => {
  for (const end = Date.now() + ms; Date.now() < end; ) { if (await check()) return; await new Promise(resolve => setTimeout(resolve, 25)) }
  assert.fail(`timed out waiting for: ${what}`)
}

// A runner that writes down the pass its run was given, then stays alive long enough to use it.
await good('POST', 'runners', { as: 'page', body: { id: 'fake', bin: 'sh', argv: ['-c', `echo "$CREW_TICKET" > "${dir}/$CREW_AGENT.ticket"; sleep 20`, '{prompt}'] } })
await good('PUT', 'team', { as: 'page', body: { team: [{ name: 'Boss', cli: 'fake' }, { name: 'W1', cli: 'fake', reportsTo: 'Boss' }, { name: 'W2', cli: 'fake', reportsTo: 'Boss' }] } })
const bossTask = await good('POST', 'tasks', { as: 'page', body: { title: 'top', assignee: 'Boss' } })
const w1Task = await good('POST', 'tasks', { as: 'page', body: { title: 'one', assignee: 'W1' } })
const w2Task = await good('POST', 'tasks', { as: 'page', body: { title: 'two', assignee: 'W2' } })
const pass = {}
for (const name of ['Boss', 'W1', 'W2']) {
  await until(() => existsSync(join(dir, `${name}.ticket`)) && readFileSync(join(dir, `${name}.ticket`), 'utf8').trim(), `${name}'s run to start`)
  pass[name] = readFileSync(join(dir, `${name}.ticket`), 'utf8').trim()
}

{ // ---- an agent stays inside the chain of command
  assert.equal((await good('POST', `tasks/${w1Task.id}/comments`, { as: pass.W1, body: { text: 'halfway' } })).id, w1Task.id)
  const refused = await ask('POST', `tasks/${w2Task.id}/comments`, { as: pass.W1, body: { text: 'hello' } })
  assert.equal(refused.status, 400); assert.match(refused.value.error, /not yours to change/)
  assert.match((await ask('PATCH', `tasks/${w2Task.id}`, { as: pass.W1, body: { status: 'done' } })).value.error, /not yours to change/)
  assert.match((await ask('PATCH', `tasks/${bossTask.id}`, { as: pass.W1, body: { status: 'cancelled' } })).value.error, /not yours to change/)
  ok('an agent cannot comment on or change a task outside its own command')
  const made = await good('POST', 'tasks', { as: pass.Boss, body: { title: 'handed down without naming a parent', assignee: 'W2' } })
  assert.equal(made.parent, bossTask.id)
  assert.equal((await good('POST', 'tasks', { as: pass.Boss, body: { title: 'with an empty parent', assignee: 'W2', parent: '' } })).parent, bossTask.id)
  ok('what an agent hands out while on a task is a part of that task, never new work of its own making')
  const bossCwd = (await good('GET', 'state', { as: 'page' })).workers.find(worker => worker.member === 'Boss' && worker.status === 'running').cwd
  const pinned = await good('POST', 'tasks', { as: pass.Boss, body: { title: 'folder pinned', parent: bossTask.id, cwd: '/' } })
  assert.equal((await good('GET', `tasks/${pinned.id}`, { as: 'page' })).cwd, bossCwd) // P12
  ok('an agent-created part stays in the agent\'s working folder')
  assert.equal((await good('PATCH', `tasks/${w1Task.id}`, { as: pass.W1, body: { status: 'in_review', title: 'renamed by the agent' } })).title, 'one')
  ok('an agent can report where its own task stands, but not rewrite it')
  { // an agent's lists hold its own corner of the board, not the owner's other work or other agents' runs
    const other = await good('POST', 'tasks', { as: 'page', body: { title: 'the owner\'s private errand' } })
    assert.equal((await ask('GET', `tasks/${other.id}`, { as: pass.W1 })).status, 403) // P08 / F7 detail
    const intruded = await ask('POST', 'tasks', { as: pass.W2, body: { title: 'intrude', parent: other.id } })
    assert.equal(intruded.status, 400); assert.match(intruded.value.error, /not yours to change/) // P11
    for (const as of [pass.W1, pass.Boss]) {
      const list = (await good('GET', 'tasks', { as })).tasks, seen = await good('GET', 'state', { as })
      assert.equal(list.some(task => task.id === other.id), false); assert.equal(seen.tasks.some(task => task.id === other.id), false)
      assert.equal(JSON.stringify(seen).includes('private errand'), false); assert.equal(seen.spendUsd, undefined)
    }
    assert.ok((await good('GET', 'tasks', { as: pass.W1 })).tasks.some(task => task.id === w1Task.id), 'its own task is there')
    // searching, and reading the task above its own, show it nothing more
    assert.equal((await good('GET', 'search?q=private%20errand', { as: pass.W1 })).hits.some(hit => hit.id === other.id), false)
    assert.ok((await good('GET', 'search?q=private%20errand', { as: 'page' })).hits.some(hit => hit.id === other.id))
    const seen = await good('GET', 'state', { as: pass.W1 })
    assert.equal(seen.team.every(member => Object.keys(member).every(key => ['name', 'role', 'reportsTo'].includes(key))), true, 'who is who, and nothing of their settings')
    const own = await good('GET', `tasks/${bossTask.id}`, { as: pass.Boss })
    assert.ok(own.subtasks.length >= 1, 'a boss still sees the parts it handed out')
    assert.equal((await good('GET', 'state', { as: pass.W1 })).workers.every(worker => worker.taskId === w1Task.id), true, 'only its own run')
    assert.ok((await good('GET', 'tasks', { as: 'page' })).tasks.some(task => task.id === other.id), 'the owner sees everything')
    ok('an agent\'s task list and state hold only what it has a say over')
    ok('a private task cannot be read directly or used as the parent of injected work') }
  { // ---- F6/F7: ancestors, neighbours, helpers, and the number of agents at work
    const handed = await good('POST', 'tasks', { as: pass.Boss, body: { title: 'a part under the top', assignee: 'W2' } })
    await until(() => readFileSync(join(dir, 'W2.ticket'), 'utf8').trim() !== pass.W2, 'the W2 part to start')
    const passW2new = readFileSync(join(dir, 'W2.ticket'), 'utf8').trim()
    const list = (await good('GET', 'tasks', { as: passW2new })).tasks
    assert.ok(list.some(task => task.id === bossTask.id), 'an agent sees the task its own task is a part of') // F7 above
    const neighbour = await good('POST', 'tasks', { as: pass.Boss, body: { title: 'a neighbour part for W1', assignee: 'W1' } })
    const detail = await good('GET', `tasks/${bossTask.id}`, { as: passW2new })
    assert.ok(detail.subtasks.some(part => part.id === handed.id), 'the agent sees the part it is on')
    assert.ok(!detail.subtasks.some(part => part.id === neighbour.id), 'the agent does not see a neighbour it has no say over') // P09 / F7 subtasks
    await until(() => readFileSync(join(dir, 'W1.ticket'), 'utf8').trim() !== pass.W1, 'the W1 part to start')
    const passW1new = readFileSync(join(dir, 'W1.ticket'), 'utf8').trim()
    await good('POST', 'start', { as: passW1new, body: { command: `echo "$CREW_TICKET" > "${dir}/w1helper.ticket"; sleep 20`, name: 'w1-scratch' } })
    await until(() => existsSync(join(dir, 'w1helper.ticket')) && readFileSync(join(dir, 'w1helper.ticket'), 'utf8').trim(), 'the W1 helper to start')
    const passHelper = readFileSync(join(dir, 'w1helper.ticket'), 'utf8').trim()
    const helperList = (await good('GET', 'tasks', { as: passHelper })).tasks
    assert.ok(helperList.some(task => task.id === bossTask.id), 'a helper sees the task above its starter\'s task') // F7 helper walk
    const bossHelper = await good('POST', 'start', { as: pass.Boss, body: { command: `echo "$CREW_TICKET" > "${dir}/bosshelper.ticket"; sleep 20`, name: 'boss-scratch' } })
    await until(() => existsSync(join(dir, 'bosshelper.ticket')) && readFileSync(join(dir, 'bosshelper.ticket'), 'utf8').trim(), 'the boss helper to start')
    const bossState = await good('GET', 'state', { as: pass.Boss })
    assert.ok(bossState.workers.some(worker => worker.id === bossHelper.id), 'an agent sees the helpers it started in its state') // F7 helper state
    const counted = await good('GET', 'state', { as: 'page' })
    assert.ok(counted.companies.find(entry => entry.id === 'main').working >= 1, 'a collective with agents at work says so') // F6
    ok('an agent sees its ancestors and helpers but not its neighbours, and a collective values its working count') }
  { const early = await ask('PATCH', `tasks/${w1Task.id}`, { as: pass.Boss, body: { status: 'done' } })
    assert.equal(early.status, 400); assert.match(early.value.error, /still working/) // not while its agent is in the middle of it
    const run = (await good('GET', 'state', { as: 'page' })).workers.find(entry => entry.taskId === w1Task.id && entry.status === 'running').id
    await good('POST', `workers/${run}/stop`, { as: 'page' }); for (let turn = 0; turn < 80 && (await good('GET', 'state', { as: 'page' })).workers.find(entry => entry.id === run)?.status === 'running'; turn++) await new Promise(done => setTimeout(done, 100)) }
  assert.equal((await good('PATCH', `tasks/${w1Task.id}`, { as: pass.Boss, body: { status: 'done' } })).status, 'done')
  ok('a boss can accept the work of an agent directly under it')
}

{ // ---- stopping and starting
  const { workers } = await good('GET', 'state')
  const run = name => workers.find(worker => worker.member === name && worker.status === 'running')
  const refused = await ask('POST', `workers/${run('W2').id}/stop`, { as: pass.Boss })
  assert.equal(refused.status, 403); assert.match(refused.value.error, /only yourself and the helpers you started/)
  ok('an agent cannot stop a run it did not start')
  const helper = await good('POST', 'start', { as: pass.W2, body: { command: 'sleep 20', name: 'helper', taskId: bossTask.id, env: { CREW_AGENT: 'Boss' }, resume: 'someone-elses-session' } })
  const seen = (await good('GET', `workers/${helper.id}`)).worker
  assert.equal(seen.taskId, undefined)
  ok('a helper cannot be tied to another agent\'s task')
  assert.match((await ask('POST', 'start', { as: pass.W2, body: { as: 'W1', prompt: 'x' } })).value.error, /not under your command/)
  ok('an agent cannot start a run in the name of an agent outside its command')
  assert.equal((await good('POST', `workers/${helper.id}/stop`, { as: pass.W2 })).worker.id, helper.id)
  ok('an agent can stop a helper it started')
}

{ // ---- every collective says how much waits for the owner; an agent's pass never sees it
  const other = await good('POST', 'companies', { as: 'page', body: { name: 'Second place' } })
  assert.equal((await good('GET', `state?c=${other.id}`, { as: pass.W2 })).company, 'main') // P03
  assert.equal((await ask('DELETE', `companies/${other.id}`, { as: pass.W2 })).status, 403) // P15
  ok('a worker cannot switch collectives or delete one')
  const count = state => state.approvals.filter(entry => entry.status === 'pending').length
    + state.tasks.filter(task => task.status === 'in_review' && (!task.parent || !state.tasks.some(each => each.id === task.parent))).length
    + state.tasks.filter(task => task.status === 'blocked' && !task.withBoss).length
  const before = await good('GET', 'state', { as: 'page' })
  for (const entry of before.companies) assert.deepEqual(Object.keys(entry).sort(), ['id', 'name', 'needs', 'working'])
  assert.equal(before.companies.find(entry => entry.id === 'main').needs, count(before), 'main counts what its own Inbox shows')
  assert.equal(before.companies.find(entry => entry.id === other.id).needs, 0, 'a new collective has nothing waiting')
  const stuck = await good('POST', `tasks?c=${other.id}`, { as: 'page', body: { title: 'stuck there' } })
  await good('PATCH', `tasks/${stuck.id}?c=${other.id}`, { as: 'page', body: { status: 'blocked' } })
  const ready = await good('POST', `tasks?c=${other.id}`, { as: 'page', body: { title: 'ready there' } })
  await good('PATCH', `tasks/${ready.id}?c=${other.id}`, { as: 'page', body: { status: 'in_review' } })
  const after = await good('GET', 'state', { as: 'page' })
  assert.equal(after.company, 'main')
  assert.equal(after.companies.find(entry => entry.id === other.id).needs, 2, 'the other collective counts while main is open')
  assert.equal(after.companies.find(entry => entry.id === 'main').needs, count(after))
  const there = await good('GET', `state?c=${other.id}`, { as: 'page' })
  assert.equal(there.companies.find(entry => entry.id === other.id).needs, count(there))
  ok('each collective in the state says how many things wait for the owner, counted as its Inbox counts them')
  const seen = await good('GET', 'state', { as: pass.W2 })
  assert.equal(seen.modelBook, undefined, 'this is read as an agent, not the owner')
  assert.ok(seen.companies.length >= 2)
  for (const entry of seen.companies) { assert.ok(!('needs' in entry), 'an agent sees no counts'); assert.ok(entry.id && entry.name) }
  ok('an agent\'s pass gets the collectives without their counts')
}

{ // ---- the page, and everybody else
  assert.equal((await ask('POST', 'tasks', { body: { title: 'x' } })).status, 403)
  assert.equal((await ask('POST', 'tasks', { as: 'page', origin: 'http://elsewhere.example', body: { title: 'x' } })).status, 403)
  ok('a change needs the page or a running agent, and the page must be this DSH\'s own')
  assert.equal((await ask('GET', 'state', { host: 'elsewhere.example:3080' })).status, 403)
  assert.equal((await ask('GET', 'state', { address: '192.168.1.9' })).status, 403)
  assert.equal((await ask('GET', 'state', { host: 'localhost:3080' })).status, 200)
  ok('without a DSH sign-in, only this computer may ask, and only by its own name')
  const stale = await ask('POST', 'tasks?c=gone', { as: 'page', body: { title: 'lost?' } })
  assert.equal(stale.status, 404); assert.match(stale.value.error, /no longer exists/)
  assert.equal((await good('GET', 'state?c=gone')).company, 'main')
  ok('a page pointing at a deleted collective is told so instead of writing into Main')
}

{ // ---- a helper has the rights of the agent that started it, and no more
  const helperOf = async name => {
    await good('POST', 'start', { as: pass[name], body: { command: `echo "$CREW_TICKET" > "${dir}/${name}-helper.ticket"; sleep 20`, name: `${name}-scratch` } })
    await until(() => existsSync(join(dir, `${name}-helper.ticket`)) && readFileSync(join(dir, `${name}-helper.ticket`), 'utf8').trim(), `${name}'s helper to start`)
    return readFileSync(join(dir, `${name}-helper.ticket`), 'utf8').trim()
  }
  const bossHelper = await helperOf('Boss'), w2Helper = await helperOf('W2')
  const made = await good('POST', 'tasks', { as: bossHelper, body: { title: 'from the boss\'s helper', assignee: 'W2' } })
  assert.equal(made.parent, bossTask.id, 'a helper\'s task is a part of its starter\'s task')
  assert.equal(made.createdBy, 'Boss')
  assert.match((await ask('POST', 'tasks', { as: w2Helper, body: { title: 'sideways', assignee: 'Boss' } })).value.error, /not under your command/)
  assert.match((await ask('POST', 'start', { as: w2Helper, body: { as: 'Boss', prompt: 'do it' } })).value.error, /not under your command/)
  assert.match((await ask('POST', 'start', { as: w2Helper, body: { command: 'true', name: 'you' } })).value.error, /not a name a run can have/)
  assert.match((await ask('PATCH', `tasks/${bossTask.id}`, { as: w2Helper, body: { status: 'cancelled' } })).value.error, /not yours to change/)
  ok('a helper acts for the agent that started it: same orders allowed, same orders refused')
  // round 2: what a worker may read, where a helper may run, and what work an agent may make for itself
  assert.match((await ask('POST', 'start', { as: pass.Boss, body: { command: 'true', cwd: '/' } })).value.error, /your own folder/)
  assert.match((await ask('POST', 'start', { as: pass.Boss, body: { command: 'true', cwd: '../..' } })).value.error, /your own folder/)
  assert.match((await ask('POST', 'tasks', { as: pass.W2, body: { title: 'work for myself', assignee: 'W2' } })).value.error, /cannot give itself a new task/)
  assert.equal((await ask('GET', `tasks/${bossTask.id}/changes`, { as: pass.W2 })).status, 403)
  assert.equal((await ask('GET', `tasks/${bossTask.id}/changes`, {})).status, 403)
  assert.equal((await ask('GET', `tasks/${bossTask.id}/changes`, { as: 'page' })).status, 200)
  const bossRun = (await good('GET', 'state', { as: 'page' })).workers.find(worker => worker.member === 'Boss' && worker.status === 'running')
  assert.equal((await ask('GET', `workers/${bossRun.id}`, { as: pass.W2 })).status, 403)
  assert.equal((await ask('GET', `workers/${bossRun.id}`, { as: pass.Boss })).status, 200)
  const seen = await good('GET', 'state', { as: pass.W2 })
  assert.equal(seen.builder, undefined); assert.equal(seen.modelBook, undefined); assert.equal(seen.settings.notifyUrl, undefined)
  ok('a worker reads only its own runs and tasks, a helper stays in its starter\'s folder, and an agent cannot make itself work')
}

{ // ---- worker identity, private records, approval authority, and owner-only powers
  assert.equal((await ask('PUT', 'settings', { as: pass.Boss, page: true, body: { budgetUsd: 1 } })).status, 403) // P01
  const workerState = await good('GET', 'state', { as: pass.W2 })
  assert.equal(workerState.agents.every(agent => Object.keys(agent).every(key => ['name', 'role', 'reportsTo', 'paused'].includes(key))), true) // P05
  const question = await good('POST', 'approvals', { as: pass.Boss, body: { text: 'owner decision' } })
  assert.equal((await good('GET', 'state', { as: pass.W2 })).approvals.some(entry => entry.id === question.id), false) // P07
  ok('a worker pass overrides page headers, and agent records and other approvals stay private')
  assert.equal((await ask('GET', `approvals/${question.id}/wait?s=0`, { as: pass.W2 })).status, 403) // P22
  assert.equal((await ask('POST', `approvals/${question.id}`, { as: pass.W2, body: { approved: true } })).status, 403) // P23
  const direct = await ask('POST', 'approvals', { as: pass.W2, body: { text: 'skip the boss' } })
  assert.equal(direct.status, 400); assert.match(direct.value.error, /chain of command/) // P21
  ok('a subordinate cannot skip its boss, wait on another answer, or decide an approval')
  assert.equal((await ask('POST', 'rules/adopt', { as: pass.Boss, body: { agent: 'Boss', version: 1 } })).status, 403) // P14
  assert.equal((await ask('DELETE', 'builder', { as: pass.Boss })).status, 403) // P17
  const ownerState = await good('GET', 'state', { as: 'page' })
  assert.equal((await ask('PUT', 'team', { as: pass.W2, body: { team: ownerState.team } })).status, 403) // P19
  assert.equal((await ask('PATCH', 'agents/W2', { as: pass.Boss, body: { paused: true } })).status, 403) // P20
  assert.equal((await ask('GET', 'export', { as: pass.Boss })).status, 403) // P25
  ok('rules, the builder, team replacement, agent controls, and export remain owner-only')
  await good('PATCH', 'agents/Boss', { as: 'page', body: { paused: true } })
  const barred = await ask('POST', 'start', { as: pass.Boss, body: { command: 'true' } })
  assert.equal(barred.status, 400); assert.match(barred.value.error, /paused/) // P24
  await good('PATCH', 'agents/Boss', { as: 'page', body: { paused: false } })
  ok('a paused agent cannot start a helper')
}

{ // ---- the owner's own model list and rankings: only the page may change them, and they are kept as given
  assert.equal((await ask('PUT', 'models', { as: pass.Boss, body: { models: [] } })).status, 403)
  const saved = await good('PUT', 'models', { as: 'page', body: { models: [{ cli: 'fake', model: 'small', score: '40', priceIn: 0.1, priceCached: '', priceOut: 'x', note: ' quick ' }, { cli: 'fake', model: 'big', score: 90 }, { cli: 'fake', model: 'small' }, { cli: '' }],
    uses: [{ name: 'Checking', order: ['fake|big', 'fake|small', 'fake|gone', 'fake|big'] }, { name: 'checking', order: [] }, { name: '' }] } })
  assert.deepEqual(saved.modelBook, { models: [{ cli: 'fake', model: 'small', note: 'quick', score: 40, priceIn: 0.1 }, { cli: 'fake', model: 'big', score: 90 }], uses: [{ name: 'Checking', order: ['fake|big', 'fake|small'] }] })
  assert.deepEqual((await good('GET', 'state', { as: 'page' })).modelBook, saved.modelBook)
  assert.match((await ask('PUT', 'models', { as: 'page', body: { models: [{ cli: 'nonsense' }] } })).value.error, /not something agents can run on/)
  ok('the owner\'s model list and rankings are saved as given, by the page only')
}

{ // ---- saving a collective as a file and making a new one from it; its own settings
  await good('POST', 'routines', { as: 'page', body: { title: 'every two hours', assignee: 'W1', minutes: 120, enabled: false } })
  await good('POST', 'routines', { as: 'page', body: { title: 'each morning', assignee: 'W1', dailyAt: '07:30', enabled: false } })
  assert.deepEqual((await good('GET', 'state', { as: pass.W2 })).routines, []) // P06
  const routine = (await good('GET', 'routines', { as: 'page' })).routines.find(entry => entry.title === 'every two hours')
  assert.equal((await ask('POST', `routines/${routine.id}/run`, { as: pass.W2, body: {} })).status, 403) // P18
  ok('a worker cannot see routines or run one')
  const saved = await good('GET', 'export', { as: 'page' })
  assert.deepEqual(saved.routines.map(routine => routine.minutes ?? routine.dailyAt), [120, '07:30'])
  assert.equal(saved.format, 'the-collective/1')
  assert.deepEqual(saved.agents.map(agent => agent.name), ['Boss', 'W1', 'W2'])
  assert.equal(saved.agents[1].reportsTo, 'Boss')
  assert.equal((await ask('GET', 'export')).status, 403)
  const made = await good('POST', 'import', { as: 'page', body: { plan: saved, name: 'Copy' } })
  assert.equal(made.name, 'Copy')
  const copy = await good('GET', `state?c=${made.id}`)
  assert.deepEqual(copy.team.map(member => member.name), ['Boss', 'W1', 'W2'])
  assert.equal(copy.tasks.length, 0)
  assert.deepEqual(copy.routines.map(routine => routine.every.minutes ?? routine.every.dailyAt), [120, '07:30'])
  assert.match((await ask('POST', 'import', { as: 'page', body: { plan: { nope: true } } })).value.error, /not a saved collective/)
  ok('a collective can be saved as a file and loaded as a new one, without its tasks')
  assert.equal((await good('PUT', 'settings', { as: 'page', body: { budgetUsd: 25, notifyUrl: 'https://example.invalid/topic' } })).settings.budgetUsd, 25)
  assert.equal((await good('GET', 'state')).settings.notifyUrl, 'https://example.invalid/topic')
  assert.equal((await ask('POST', 'settings/notify-test', { as: pass.W2, body: {} })).status, 403) // P16
  ok('a worker cannot trigger a notification request')
  assert.match((await ask('PUT', 'settings', { as: 'page', body: { notifyUrl: 'ftp://nope' } })).value.error, /must start with http/)
  assert.equal((await good('PUT', 'settings', { as: 'page', body: { budgetUsd: '', notifyUrl: '' } })).settings.budgetUsd, undefined)
  assert.equal((await ask('PUT', 'settings', { as: pass.Boss, body: { budgetUsd: 1 } })).status, 403)
  ok('the collective\'s budget and notification address are the owner\'s to set')
}

{ // ---- one-tool checks answer through the runner, then leave no task, agent or run behind
  const before = await good('GET', 'state', { as: 'page' })
  const standIns = [
    { id: 'check-ready', bin: 'sh', argv: ['-c', '[ "$0" = "Reply with READY and nothing else." ] && printf READY', '{prompt}'] },
    { id: 'check-ready-word', bin: 'sh', argv: ['-c', 'printf "Ready."', '{prompt}'] },
    { id: 'check-sign-in', bin: 'sh', argv: ['-c', 'printf "Please sign in to continue"', '{prompt}'] },
    { id: 'check-not-signed-in', bin: 'sh', argv: ['-c', 'printf "Error: not signed in"', '{prompt}'] },
    { id: 'check-already', bin: 'sh', argv: ['-c', 'printf "ALREADY READYNESS"', '{prompt}'] },
    { id: 'check-not-ready', bin: 'sh', argv: ['-c', 'printf "Not ready. Please sign in."', '{prompt}'] },
    { id: 'check-echo', bin: 'sh', argv: ['-c', 'printf "%s" "$0"', '{prompt}'] },
    { id: 'check-where', bin: 'sh', argv: ['-c', `pwd > "${dir}/check-where.txt"; echo "$CREW_TICKET" > "${dir}/check-ticket.txt"; echo READY`, '{prompt}'] },
    { id: 'check-error', bin: 'sh', argv: ['-c', 'exit 1', '{prompt}'] },
    { id: 'check-silent', bin: 'sh', argv: ['-c', `echo $$ > "${dir}/silent-check.pid"; sleep 30`, '{prompt}'] },
    { id: 'check-missing', bin: join(dir, 'not-installed'), argv: ['-c', 'exit 0', '{prompt}'] },
  ]
  for (const runner of standIns) await good('POST', 'runners', { as: 'page', body: runner })
  { const { isReady } = await import('../lib/toolcheck.js')
    for (const yes of ['READY', 'ready.', '\u001b[32mREADY\u001b[0m', '"Ready"\n', '[READY]', '✓ READY.']) assert.equal(isReady(yes), true, yes)
    for (const no of ['READY\nActually no, sign in first', 'READY?', 'READY？', '¿READY', '❓ READY', 'Not ready', 'pas READY', 'Reply with READY and nothing else.', '']) assert.equal(isReady(no), false, no) }
  assert.equal((await ask('POST', 'tools/check-ready/check')).status, 403)
  assert.equal((await ask('POST', 'tools/check-ready/check', { as: pass.Boss })).status, 403)
  const unknown = await ask('POST', 'tools/no-such-tool/check', { as: 'page' })
  assert.equal(unknown.status, 404); assert.match(unknown.value.error, /No tool called no-such-tool/)
  assert.deepEqual(await good('POST', 'tools/check-ready/check', { as: 'page' }), { code: 'answered', message: 'Answered. Ready to use.' })
  assert.deepEqual(await good('POST', 'tools/check-ready-word/check', { as: 'page' }), { code: 'answered', message: 'Answered. Ready to use.' })
  assert.deepEqual(await good('POST', 'tools/check-missing/check', { as: 'page' }), { code: 'missing', message: 'Not found on this computer. Install it or untick it.' })
  const silentWords = { code: 'silent', message: 'Found, but it did not answer. It may need signing in or setting up. Fix that tool, then press Check again.' }
  assert.deepEqual(await good('POST', 'tools/check-error/check', { as: 'page' }), silentWords)
  assert.deepEqual(await good('POST', 'tools/check-sign-in/check', { as: 'page' }), silentWords)
  assert.deepEqual(await good('POST', 'tools/check-not-signed-in/check', { as: 'page' }), silentWords)
  assert.deepEqual(await good('POST', 'tools/check-already/check', { as: 'page' }), silentWords)
  assert.deepEqual(await good('POST', 'tools/check-not-ready/check', { as: 'page' }), silentWords) // "Not ready" is not READY
  assert.deepEqual(await good('POST', 'tools/check-echo/check', { as: 'page' }), silentWords) // a tool that only repeats the request
  assert.equal((await good('POST', 'tools/check-where/check', { as: 'page' })).code, 'answered')
  const where = readFileSync(join(dir, 'check-where.txt'), 'utf8').trim(), ticket = readFileSync(join(dir, 'check-ticket.txt'), 'utf8').trim()
  assert.match(where, /collective-check-/); assert.equal(existsSync(where), false, 'its folder is gone afterwards')
  assert.ok(ticket.length > 8); assert.notEqual((await ask('POST', `tasks/${bossTask.id}/comments`, { as: ticket, body: { text: 'from a tool check' } })).status, 200, 'its pass opens nothing')
  const started = Date.now()
  const waiting = ask('POST', 'tools/check-silent/check', { as: 'page' })
  await until(() => existsSync(join(dir, 'silent-check.pid')), 'the silent tool to start')
  const busy = await ask('POST', 'tools/check-ready/check', { as: 'page' })
  assert.equal(busy.status, 409); assert.match(busy.value.error, /Another tool check is still running/)
  assert.deepEqual(await waiting, { status: 200, value: silentWords })
  assert.ok(Date.now() - started < 3000, 'the silent check stops within its short limit')
  const pid = Number(readFileSync(join(dir, 'silent-check.pid'), 'utf8'))
  assert.throws(() => process.kill(pid, 0), /ESRCH/)
  const after = await good('GET', 'state', { as: 'page' })
  assert.equal(after.tasks.length, before.tasks.length)
  assert.equal(after.agents.length, before.agents.length)
  assert.equal(after.team.length, before.team.length)
  assert.equal(after.workers.length, before.workers.length)
  assert.equal(after.workers.filter(worker => worker.name.startsWith('Tool check')).length, 0)
  ok('tool checks are page-only, tell all outcomes apart, refuse overlap and leave no work or process behind')
}

{ // ---- U1/U7/U8: a check has no live pass, failed tools are not ready, and deletion reaches disk
  const { Crew } = await import('../lib/crew.js')
  const { checkTool } = await import('../lib/toolcheck.js')
  const passDir = mkdtempSync(join(tmpdir(), 'tool-pass-'))
  const c = new Crew({ stateDir: passDir })
  try {
    const ticketFile = join(passDir, 'ticket.txt')
    c.addRunner({ id: 'probe-pass', bin: 'sh', argv: ['-c', `printf '%s' "$CREW_TICKET" > "${ticketFile}"; printf READY; sleep 2`, '{prompt}'] })
    const checking = checkTool(c, 'probe-pass')
    await until(() => existsSync(ticketFile), 'the tool-check pass probe to start')
    assert.equal(c.tickets.size, 0, 'a tool check gets no live board pass') // U1
    assert.equal((await checking).code, 'answered')
    ok('a running tool check has no board pass')
    const saved = JSON.parse(readFileSync(join(c.stateDir, 'workers.json'), 'utf8'))
    assert.equal(saved.some(worker => worker.name.startsWith('Tool check')), false) // U8
    ok('a forgotten tool check is absent from the saved workers')
    c.addRunner({ id: 'probe-crash', bin: 'sh', argv: ['-c', 'printf READY; exit 1', '{prompt}'] })
    assert.equal((await checkTool(c, 'probe-crash')).code, 'silent') // U7 exit status
    c.addRunner({ id: 'probe-timeout', bin: 'sh', argv: ['-c', 'printf READY; sleep 30', '{prompt}'] })
    assert.equal((await checkTool(c, 'probe-timeout', { timeoutMs: 300 })).code, 'silent') // U7 timeout
    ok('READY from a crashed or timed-out tool does not make it ready')
  } finally { c.close() }
}

{ // ---- the page version is steady until the file on disk changes
  const first = await good('GET', 'state', { as: 'page' })
  const second = await good('GET', 'state', { as: 'page' })
  assert.equal(typeof first.pageVersion, 'string'); assert.ok(first.pageVersion.length > 0)
  assert.equal(second.pageVersion, first.pageVersion)
  const temporary = join(dir, 'page-version.txt')
  writeFileSync(temporary, 'first page')
  const original = pageVersion(temporary)
  assert.equal(pageVersion(temporary), original)
  writeFileSync(temporary, 'changed page')
  utimesSync(temporary, new Date(1000), new Date(1000))
  assert.notEqual(pageVersion(temporary), original)
  const changed = pageVersion(temporary)
  rmSync(temporary)
  assert.equal(pageVersion(temporary), changed)
  assert.equal(pageVersion(join(dir, 'never-existed.txt')), undefined)
  ok('state carries a steady page version and a changed temporary file gets a new one')
  ok('a missing page file returns the last known version, or undefined if none is known')
}

shutDown()
console.log(`\n${passed} checks passed`)
process.exit(0)
