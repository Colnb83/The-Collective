// The /crew/api door, driven with a stand-in for DSH: who may do what. The agents are a tiny shell command that
// writes its pass to a file and waits, so nothing real is started and the live state is never touched.
// Run with: node test/api.test.mjs
import { ownerToken } from './tidy.mjs'
import assert from 'node:assert/strict'
import { execFile, execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { fileURLToPath } from 'node:url'
import { Board } from '../lib/board.js'
import { Crew } from '../lib/crew.js'
import { Queen } from '../lib/queen.js'
import { apply, MAX_STATE_ENDED_WORKERS, pageVersion, stateWorkers } from '../lib/index.js'

let passed = 0
const ok = name => { passed++; console.log(`ok   ${name}`) }
const dir = mkdtempSync(join(tmpdir(), 'api-check-'))
let handler, shutDown, routeAuth
const ctx = {
  logger: { warn() {}, info() {} }, agents: { list: () => [], get: () => undefined }, on() {}, get: () => undefined,
  webServer: { getOrigin: () => 'http://127.0.0.1:3080', register: entry => { handler = entry.handler; routeAuth = entry.auth; return () => {} } },
  effect: make => { shutDown = make() },
}
await apply(ctx, { stateDir: dir, toolCheckTimeoutMs: 400 })
const pageToken = ownerToken(dir) // read once: this DSH has no sign-in, so the page's stand-in sends the secret made at this start

/** One request. `as` is 'page' (the owner's browser), a worker's pass, or nothing (the owner's sign-in without the page's header: another site's form, or some other program).
 * This DSH has no sign-in, so the owner's sign-in is the owner token; `token: null` leaves it out. */
const ask = async (method, path, { as, body, host = '127.0.0.1:3080', address = '127.0.0.1', origin, page = false, token = as === undefined || as === 'page' ? pageToken : undefined, cookie } = {}) => {
  const headers = { host, ...(origin ? { origin } : {}), ...(as === 'page' || page ? { 'x-crew-request': '1' } : {}), ...(token ? { 'x-crew-owner-token': token } : {}), ...(cookie ? { cookie } : {}), ...(as && as !== 'page' ? { 'x-crew-ticket': as } : {}) }
  const req = Object.assign(Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]), { method, url: `/crew/api/${path}`, headers, socket: { remoteAddress: address } })
  let status, sent = {}, text = ''
  await handler(req, { writeHead: (code, given = {}) => { status = code; sent = given }, end: chunk => { text += chunk ?? '' } })
  // the headers ride along unseen, so a check that compares a whole answer still sees the status and the value only
  return Object.defineProperty({ status, value: text ? JSON.parse(text) : {} }, 'headers', { value: sent })
}
const good = async (...args) => { const got = await ask(...args); assert.equal(got.status, 200, JSON.stringify(got.value)); return got.value }
const until = async (check, what, ms = 8000) => {
  for (const end = Date.now() + ms; Date.now() < end; ) { if (await check()) return; await new Promise(resolve => setTimeout(resolve, 25)) }
  assert.fail(`timed out waiting for: ${what}`)
}

// A runner that writes down the pass its run was given, then stays alive long enough to use it.
await good('POST', 'runners', { as: 'page', body: { id: 'fake', bin: 'sh', argv: ['-c', `echo "$CREW_TICKET" > "${dir}/$CREW_AGENT.ticket"; sleep 20`, '{prompt}'] } })
await good('PUT', `team`, { as: 'page', body: { team: [{ name: 'Boss', cli: 'fake', access: 'full' }, { name: 'W1', cli: 'fake', reportsTo: 'Boss', access: 'full' }, { name: 'W2', cli: 'fake', reportsTo: 'Boss', access: 'full' }] } })
const bossTask = await good('POST', 'tasks', { as: 'page', body: { title: 'top', assignee: 'Boss' } })
const w1Task = await good('POST', 'tasks', { as: 'page', body: { title: 'one', assignee: 'W1' } })
const w2Task = await good('POST', 'tasks', { as: 'page', body: { title: 'two', assignee: 'W2' } })
const pass = {}
for (const name of ['Boss', 'W1', 'W2']) {
  await until(() => existsSync(join(dir, `${name}.ticket`)) && readFileSync(join(dir, `${name}.ticket`), 'utf8').trim(), `${name}'s run to start`)
  pass[name] = readFileSync(join(dir, `${name}.ticket`), 'utf8').trim()
}

{ // ---- DSH 0.3 route sign-in: an agent's pass skips DSH's sign-in and is checked here; everything else needs DSH's sign-in
  assert.equal(typeof routeAuth, 'function', 'the /crew route says how it signs in')
  assert.equal(routeAuth({ headers: { 'x-crew-ticket': 'anything' } }), 'anonymous')
  assert.equal(routeAuth({ headers: new Headers({ 'x-crew-ticket': 'anything' }) }), 'anonymous')
  assert.equal(routeAuth({ headers: { 'x-crew-request': '1' } }), 'required')
  assert.equal(routeAuth({ headers: new Headers() }), 'required')
  const fake = await ask('GET', 'state', { as: 'not-a-running-worker' })
  assert.equal(fake.status, 403, 'a pass The Collective never handed out is refused')
  assert.equal(fake.value.queen, undefined)
  ok('an agent\'s pass skips DSH\'s own sign-in and is checked here; a made-up pass is refused; the page still needs DSH\'s sign-in')
}

{ // ---- an agent stays inside the chain of command
  assert.equal((await good('POST', `tasks/${w1Task.id}/comments`, { as: pass.W1, body: { text: 'halfway' } })).id, w1Task.id)
  const refused = await ask('POST', `tasks/${w2Task.id}/comments`, { as: pass.W1, body: { text: 'hello' } })
  assert.equal(refused.status, 403); assert.match(refused.value.error, /not yours to change/)
  assert.match((await ask('PATCH', `tasks/${w2Task.id}`, { as: pass.W1, body: { status: 'done' } })).value.error, /not yours to change/)
  assert.match((await ask('PATCH', `tasks/${bossTask.id}`, { as: pass.W1, body: { status: 'cancelled' } })).value.error, /not yours to change/)
  ok('an agent cannot comment on or change a task outside its own command')
  const asideRefused = await ask('POST', `tasks/${w1Task.id}/aside`, { as: pass.W1, body: { on: true } })
  assert.equal(asideRefused.status, 403, 'an agent cannot set a task aside, not even its own')
  assert.equal((await good('GET', `tasks/${w1Task.id}`, { as: 'page' })).setAside, undefined)
  ok('only the owner\'s page sets a task aside')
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
    assert.equal(intruded.status, 403); assert.match(intruded.value.error, /not yours to change/) // P11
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
    await until(() => { const v = readFileSync(join(dir, 'W2.ticket'), 'utf8').trim(); return v && v !== pass.W2 }, 'the W2 part to start')
    const passW2new = readFileSync(join(dir, 'W2.ticket'), 'utf8').trim()
    const list = (await good('GET', 'tasks', { as: passW2new })).tasks
    assert.ok(list.some(task => task.id === bossTask.id), 'an agent sees the task its own task is a part of') // F7 above
    const neighbour = await good('POST', 'tasks', { as: pass.Boss, body: { title: 'a neighbour part for W1', assignee: 'W1' } })
    const detail = await good('GET', `tasks/${bossTask.id}`, { as: passW2new })
    assert.ok(detail.subtasks.some(part => part.id === handed.id), 'the agent sees the part it is on')
    assert.ok(!detail.subtasks.some(part => part.id === neighbour.id), 'the agent does not see a neighbour it has no say over') // P09 / F7 subtasks
    await until(() => { const v = readFileSync(join(dir, 'W1.ticket'), 'utf8').trim(); return v && v !== pass.W1 }, 'the W1 part to start')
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
  { // who DSH lets in is DSH's to say: admit on DSH 0.3, requestRejection before it
    const plainGet = ctx.get, away = { address: '192.168.1.9', host: 'box.example:3080' }
    let connection
    ctx.get = name => name === 'connection' ? connection : undefined
    try {
      let asked
      connection = { admit(request) { assert.equal(this, connection); asked = request; return { rejection: 401 } }, requestRejection: () => assert.fail('admit comes first') }
      const refused = await ask('GET', 'state', { as: 'page' })
      assert.equal(refused.status, 401); assert.match(refused.value.error, /Open DSH in this browser first/)
      assert.equal(asked.method, 'GET'); assert.equal(asked.url, '/crew/api/state')
      assert.equal(asked.headers.host, '127.0.0.1:3080'); assert.equal(asked.socket.remoteAddress, '127.0.0.1')
      ok('DSH 0.3: a browser that admit turns away is refused, even on this computer')
      connection = { admit: () => ({ peer: {} }), requestRejection: () => 403 }
      assert.equal((await ask('GET', 'state', { as: 'page', ...away })).status, 200)
      ok('DSH 0.3: a browser that admit lets in is let in from another computer, whatever requestRejection would say')
      connection = { requestRejection: ({ headers }) => headers.host === away.host ? undefined : 403 }
      assert.equal((await ask('GET', 'state', { as: 'page', ...away })).status, 200)
      assert.equal((await ask('GET', 'state', { as: 'page' })).status, 403)
      ok('older DSH: without admit, requestRejection decides')
      connection = {}
      assert.equal((await ask('GET', 'state', { as: 'page' })).status, 200)
      assert.equal((await ask('GET', 'state', { as: 'page', address: away.address })).status, 403)
      assert.equal((await ask('GET', 'state', { as: 'page', host: away.host })).status, 403)
      ok('with neither admit nor requestRejection, only this computer may ask')
    } finally { ctx.get = plainGet }
  }
  { // DSH 0.3 Cordis inject guard: connection.admit() reads connection.authentication via optional ctx.inject sub-scope
    let handler, injectedNames, disposed = false
    const fakeConn = { admit: () => ({ peer: {} }) }
    const fakeCtx = {
      agents: { list: () => [] },
      tools: { register: () => () => {} },
      webServer: { register: r => { handler = r.handler; return () => {} } },
      on: () => () => {},
      effect: () => () => {},
      get: name => name === 'connection' ? { admit() { throw new Error('cannot get property "connection.authentication" without inject') } } : undefined,
      inject: (names, fn) => { injectedNames = names; fn({ connection: fakeConn, effect: cb => { const stop = cb(); disposed = typeof stop === 'function' } }) },
    }
    const tmpDir = mkdtempSync(join(tmpdir(), 'crew-inject-'))
    try {
      await apply(fakeCtx, { stateDir: tmpDir })
      assert.deepEqual(injectedNames, ['connection', 'connection.authentication'])
      assert.equal(disposed, true)
      let status, body = ''
      const res = { writeHead(s) { status = s }, end(chunk = '') { body += chunk } }
      await handler({ method: 'GET', url: '/crew/api/health', headers: { host: '127.0.0.1:3084', 'x-crew-request': '1' }, socket: { remoteAddress: '127.0.0.1' } }, res)
      assert.equal(status, 200, `expected 200 with injected connection.authentication, got ${status}: ${body}`)
      ok('DSH 0.3: connection.admit uses the optional connection.authentication inject sub-scope without Cordis errors')
      // T-137 behind a reverse proxy the address can keep the proxy's prefix: the route is what follows /crew/api/
      const via = async (url, method = 'GET') => {
        let status, body = ''
        await handler({ method, url, headers: { host: '127.0.0.1:3084', 'x-crew-request': '1' }, socket: { remoteAddress: '127.0.0.1' } }, { writeHead(s) { status = s }, end(chunk = '') { body += chunk } })
        return { status, value: body ? JSON.parse(body) : undefined }
      }
      const plainHealth = await via('/crew/api/health'), plainState = await via('/crew/api/state')
      for (const prefix of ['/dsh', '/ui', '/a/b']) {
        const health = await via(`${prefix}/crew/api/health`), state = await via(`${prefix}/crew/api/state?c=main`)
        assert.equal(health.status, 200, `${prefix}/crew/api/health: ${JSON.stringify(health)}`)
        assert.deepEqual(Object.keys(health.value), Object.keys(plainHealth.value))
        assert.equal(state.status, 200, `${prefix}/crew/api/state: ${JSON.stringify(state)}`)
        assert.deepEqual(Object.keys(state.value), Object.keys(plainState.value))
      }
      for (const url of ['/notcrew/api/health', '/dsh/notcrew/api/health', '/dsh/other', '/dsh/crew/other', '/crew/other', '/crew/api', '/dsh/crew/api', '/crewx/api/health', '/crew/apix/health']) {
        const missing = await via(url)
        assert.equal(missing.status, 404, `${url} should be 404, got ${missing.status}`)
        assert.deepEqual(missing.value, { error: 'Not found' })
      }
      assert.equal((await via('/dsh/crew/api/nothing-here')).status, (await via('/crew/api/nothing-here')).status)
      ok('T-137: a reverse-proxy prefix before /crew/api/ is routed like /crew/api/, and other paths are still 404')
      // Checking a backup reads its name from the address as it was sent: behind a prefix too, and a ".." is still refused, not folded away
      const taken = await via('/dsh/crew/api/backups', 'POST')
      assert.equal(taken.status, 200, JSON.stringify(taken)); assert.match(taken.value.filename, /^board-.*\.json$/)
      const plainCheck = await via(`/crew/api/backups/${taken.value.filename}/verify`, 'POST')
      assert.equal(plainCheck.status, 200, JSON.stringify(plainCheck)); assert.equal(plainCheck.value.ok, true)
      for (const prefix of ['/dsh', '/ui', '/a/b']) assert.deepEqual(await via(`${prefix}/crew/api/backups/${taken.value.filename}/verify?c=main`, 'POST'), plainCheck, prefix)
      for (const path of [`backups/../${taken.value.filename}/verify`, `backups/${taken.value.filename}/../../board.json/verify`, 'backups/../verify', 'backups/%2e%2e/verify', 'backups/..%2Fboard.json/verify', `../crew/api/backups/../${taken.value.filename}/verify`, `backups/${taken.value.filename}/verify/more`]) {
        const refused = await via(`/dsh/crew/api/${path}`, 'POST'), plain = await via(`/crew/api/${path}`, 'POST')
        assert.ok(refused.status === 404 || refused.status === 400, `${path}: ${JSON.stringify(refused)}`); assert.equal(refused.value.ok, undefined, path)
        assert.deepEqual(refused, plain, path)
      }
      assert.equal((await via(`/dsh/notcrew/api/backups/${taken.value.filename}/verify`, 'POST')).status, 404)
      ok('T-137: a backup is checked behind a reverse-proxy prefix, and a ".." in its name is refused there as at the root')
    } finally { rmSync(tmpDir, { recursive: true, force: true }) }
  }
  const stale = await ask('POST', 'tasks?c=gone', { as: 'page', body: { title: 'lost?' } })
  assert.equal(stale.status, 404); assert.match(stale.value.error, /no longer exists/)
  assert.equal((await good('GET', 'state?c=gone')).company, 'main')
  ok('a page pointing at a deleted collective is told so instead of writing into Main')
}

{ // ---- a helper has the rights of the agent that started it, and no more
  const helpers = []
  const helperOf = async name => {
    helpers.push([name, (await good('POST', 'start', { as: pass[name], body: { command: `echo "$CREW_TICKET" > "${dir}/${name}-helper.ticket"; sleep 20`, name: `${name}-scratch` } })).id])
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
  { // a name no run can have is refused as that, even when every place is taken: never as "wait for a free place"
    const before = await good('GET', 'state', { as: 'page' }), busy = before.workers.filter(worker => worker.status === 'running').length
    await good('PUT', 'settings', { as: 'page', body: { maxRunning: busy } })
    try {
      const noPlace = await ask('POST', 'start', { as: w2Helper, body: { command: 'true', name: 'fits' } })
      assert.equal(noPlace.status, 400); assert.match(noPlace.value.error, new RegExp(`^${busy} workers are already running`), 'every place is taken')
      for (const name of ['you', 'board', 'Owner', 'session:1', 'routine:nightly']) {
        const refused = await ask('POST', 'start', { as: w2Helper, body: { command: 'true', name } })
        assert.equal(refused.status, 400, name); assert.match(refused.value.error, /not a name a run can have/, name)
      }
      const taken = await ask('POST', 'start', { as: w2Helper, body: { command: 'true', name: 'Boss' } })
      assert.equal(taken.status, 400); assert.match(taken.value.error, /a helper cannot take its name/)
    } finally { await good('PUT', 'settings', { as: 'page', body: { maxRunning: before.settings.maxRunning ?? 0 } }) }
    assert.equal((await good('GET', 'state', { as: 'page' })).maxRunning, before.maxRunning)
    ok('a start with a name no run can have is refused for the name (400) even when every worker place is taken')
  }
  // the two sleeping helpers end here, so they take no place from the checks that follow
  for (const [name, id] of helpers) await good('POST', `workers/${id}/stop`, { as: pass[name] })
  await until(async () => { const { workers } = await good('GET', 'state', { as: 'page' }); return helpers.every(([, id]) => workers.find(worker => worker.id === id)?.status !== 'running') }, 'the helpers to stop')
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
  const listing = await ask('GET', 'routines', { as: pass.W2 })
  assert.equal(listing.status, 403, 'a worker cannot list the routines'); assert.equal(listing.value.routines, undefined)
  assert.equal((await good('GET', 'routines', { as: 'page' })).routines.length, 2, 'the page still gets the list')
  assert.ok(Array.isArray((await good('GET', 'goals', { as: pass.W2 })).goals)); assert.ok(Array.isArray((await good('GET', 'projects', { as: pass.W2 })).projects))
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
    assert.equal(c.workers.size, 0, 'the check was never one of this crew\'s runs')
    c.saveNow() // the check itself writes nothing here any more: the list as this crew would save it now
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

{ // ---- Wave 10: a tool check runs on a crew of its own, so a full collective is still checked and keeps nothing of it
  const { checkTool } = await import('../lib/toolcheck.js')
  const liveDir = mkdtempSync(join(tmpdir(), 'tool-live-')), started = join(liveDir, 'started'), go = join(liveDir, 'go')
  const live = new Crew({ stateDir: liveDir, maxRunning: 0 }), board = new Board(live) // no place free at all
  const checkCrews = () => readdirSync(tmpdir()).filter(name => name.startsWith('collective-check-crew-'))
  try {
    live.addRunner({ id: 'probe-busy', bin: 'sh', argv: ['-c', `touch "${started}"; while [ ! -e "${go}" ]; do sleep 0.05; done; printf READY`, '{prompt}'] })
    live.addRunner({ id: 'probe-other', bin: 'sh', argv: ['-c', 'printf READY', '{prompt}'] })
    live.saveNow()
    const file = join(liveDir, 'workers.json'), savedBefore = readFileSync(file, 'utf8'), writtenBefore = statSync(file).mtimeMs, spentBefore = board.spendAll()
    const untouched = when => {
      assert.equal(live.running().length, 0, `${when}: nothing runs in the collective`); assert.equal(live.workers.size, 0, `${when}: no run was added`)
      assert.equal(live.tickets.size, 0, `${when}: no pass`); assert.equal(board.spendAll(), spentBefore, `${when}: the spend is as it was`)
      assert.equal(readFileSync(file, 'utf8'), savedBefore, `${when}: the saved runs are as they were`); assert.equal(statSync(file).mtimeMs, writtenBefore, `${when}: and were not written again`)
    }
    assert.deepEqual(checkCrews(), [])
    assert.throws(() => live.start({ cli: 'probe-busy', prompt: 'x', cwd: liveDir }, { kind: 'page', id: 'p' }), /already running/, 'the collective itself has no place free')
    const checking = checkTool(live, 'probe-busy')
    await until(() => existsSync(started), 'the check to start although the collective is full')
    untouched('during the check')
    const [home] = checkCrews()
    assert.equal(checkCrews().length, 1, 'the check has a crew folder of its own'); assert.notEqual(join(tmpdir(), home), liveDir)
    assert.deepEqual(JSON.parse(readFileSync(join(liveDir, 'runners.json'), 'utf8')).map(runner => runner.id), ['probe-busy', 'probe-other'], 'the collective keeps its own tools')
    writeFileSync(go, '')
    assert.equal((await checking).code, 'answered')
    untouched('after the check')
    assert.deepEqual(checkCrews(), [], 'the crew folder of the check is gone')
    // ... also after a check that timed out, and one whose tool is not there
    rmSync(go); rmSync(started)
    assert.equal((await checkTool(live, 'probe-busy', { timeoutMs: 200 })).code, 'silent')
    assert.equal((await checkTool(live, 'no-such-probe')).code, 'missing')
    untouched('after a check that timed out'); assert.deepEqual(checkCrews(), [])
    assert.deepEqual(readdirSync(tmpdir()).filter(name => name.startsWith('collective-check-')), [], 'nor is the empty folder it ran in')
    ok('Wave 10: a tool check runs beside a full collective, adds no run, pass, spend or saved row to it, and removes its own crew folder')
  } finally { writeFileSync(go, ''); board.stop(); live.close() }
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

{ // ---- several attempts over the API: owner only, payloads, stop, drop and keep
  const gitIn = (repo, ...args) => execFileSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { encoding: 'utf8' }).trim()
  const newRepo = () => {
    const repo = mkdtempSync(join(tmpdir(), 'api-attempts-repo-'))
    gitIn(repo, 'init', '-q', '-b', 'main'); writeFileSync(join(repo, 'readme.txt'), 'start\n')
    gitIn(repo, 'add', '-A'); gitIn(repo, 'commit', '-q', '-m', 'start')
    return repo
  }
  const groupView = id => good('GET', `tasks/${id}/attempts`, { as: 'page' })
  const waitView = async (id, state) => { await until(async () => (await groupView(id)).state === state, `${id} to be ${state}`); return groupView(id) }
  const runningFor = async ids => { const { workers } = await good('GET', 'state', { as: 'page' }); return ids.every(id => workers.some(worker => worker.taskId === id && worker.status === 'running')) }
  // Free every place left by the earlier checks, so these attempts start together.
  for (const worker of (await good('GET', 'state', { as: 'page' })).workers.filter(entry => entry.status === 'running')) await good('POST', `workers/${worker.id}/stop`, { as: 'page' })
  await until(async () => (await good('GET', 'state', { as: 'page' })).workers.every(worker => worker.status !== 'running'), 'every earlier run to stop')
  await good('PUT', 'settings', { as: 'page', body: { maxRunning: 30 } })
  const runner = async (id, argv) => good('POST', 'runners', { as: 'page', body: { id, bin: 'sh', argv } })
  await runner('quick', ['-c', 'echo "by $CREW_AGENT" > "$CREW_AGENT.txt"; echo report', '{prompt}'])
  await runner('steady', ['-c', 'sleep 0.6; echo "by $CREW_AGENT" > "$CREW_AGENT.txt"; echo report', '{prompt}'])
  await runner('slow', ['-c', 'echo "by $CREW_AGENT" > "$CREW_AGENT.txt"; sleep 30', '{prompt}'])
  await runner('hold', ['-c', `echo "$CREW_TICKET" > "${dir}/$CREW_AGENT.ticket"; sleep 120`, '{prompt}'])
  await runner('clash', ['-c', 'echo "by $CREW_AGENT" > "$CREW_AGENT.txt"; echo "$CREW_AGENT was here" > readme.txt; echo report', '{prompt}'])
  // A live agent's pass, kept alive while the attempt groups use other tools.
  await good('PUT', 'team', { as: 'page', body: { team: [{ name: 'Boss', cli: 'quick' }, { name: 'W1', cli: 'hold', reportsTo: 'Boss' }, { name: 'W2', cli: 'quick', reportsTo: 'Boss' }] } })
  rmSync(join(dir, 'W1.ticket'), { force: true })
  await good('POST', 'tasks', { as: 'page', body: { title: 'a run for an agent pass', assignee: 'W1' } })
  await until(() => existsSync(join(dir, 'W1.ticket')) && readFileSync(join(dir, 'W1.ticket'), 'utf8').trim(), "W1's new run to start")
  const agentPass = readFileSync(join(dir, 'W1.ticket'), 'utf8').trim()
  const ownerOnly = [
    ['GET', 'attempt-agents', undefined], ['GET', 'tasks/T-1/attempts', undefined],
    ['POST', 'tasks/T-1/attempts/stop', {}], ['POST', 'tasks/T-1/attempts/drop', {}], ['POST', 'tasks/T-1/attempts/keep', { attempt: 'T-2' }],
  ]
  for (const [method, path, body] of ownerOnly) {
    const refused = await ask(method, path, { as: agentPass, body })
    assert.equal(refused.status, 403, `${method} ${path} is refused to an agent`)
    assert.match(refused.value.error, /Only the owner/)
  }
  assert.equal((await ask('GET', 'attempt-agents')).status, 403)
  ok('every attempts route and choose agents for me are refused to an agent\'s pass or an anonymous caller')
  const repo = newRepo()
  const project = await good('POST', 'projects', { as: 'page', body: { name: 'attempts app', cwd: repo, isolate: true } })
  const choices = await good('GET', 'attempt-agents', { as: 'page' })
  assert.deepEqual(choices.agents, ['Boss', 'W2'])
  const beforeTasks = (await good('GET', 'tasks', { as: 'page' })).tasks.length
  const beforeWorkers = (await good('GET', 'state', { as: 'page' })).workers.filter(worker => worker.status === 'running').length
  await good('GET', 'attempt-agents', { as: 'page' })
  assert.equal((await good('GET', 'tasks', { as: 'page' })).tasks.length, beforeTasks)
  assert.equal((await good('GET', 'state', { as: 'page' })).workers.filter(worker => worker.status === 'running').length, beforeWorkers)
  ok('choose agents for me is allowed from the owner page, picks ready agents and starts nothing')
  await good('PUT', 'team', { as: 'page', body: { team: [{ name: 'Boss', cli: 'steady' }, { name: 'W1', cli: 'hold', reportsTo: 'Boss' }, { name: 'W2', cli: 'steady', reportsTo: 'Boss' }] } })
  const made = await good('POST', 'tasks', { as: 'page', body: { title: 'compare these', description: 'same details', project: project.id, hard: true, attempts: ['Boss', 'W2'], attemptKey: 'api-press-1' } })
  assert.equal(made.status, 'in_progress'); assert.equal(made.assignee, undefined); assert.equal(made.attemptOf, undefined)
  assert.equal(made.group.attempts.length, 2); assert.equal(made.group.state, 'running')
  const ids = made.group.attempts
  const shape = await groupView(made.id)
  assert.deepEqual(Object.keys(shape).sort(), ['attempts', 'id', 'state', 'title', 'words'])
  assert.equal(shape.id, made.id); assert.equal(shape.state, 'running')
  for (const card of shape.attempts) {
    for (const key of ['id', 'agent', 'state', 'reason', 'ms', 'costUsd', 'files', 'canKeep']) assert.ok(key in card, key)
    assert.equal(card.state, 'working'); assert.equal(card.canKeep, false); assert.equal(card.costUsd, null)
    assert.equal(Array.isArray(card.files), true)
  }
  const list = (await good('GET', 'tasks', { as: 'page' })).tasks
  assert.deepEqual(list.find(task => task.id === made.id).group.attempts, ids)
  assert.equal(list.filter(task => ids.includes(task.id)).every(task => task.attemptOf === made.id && task.group === undefined), true)
  assert.deepEqual((await good('GET', `tasks/${made.id}`, { as: 'page' })).group.attempts, ids)
  ok('the creation reply and task summaries carry the group and attemptOf, and the group detail has the plain card fields')
  const notOwner = await ask('POST', 'tasks', { as: agentPass, body: { title: 'x', project: project.id, attempts: ['Boss', 'W2'] } })
  assert.equal(notOwner.status, 403); assert.match(notOwner.value.error, /Only the owner/)
  ok('starting a group with an agent\'s pass is refused')
  const ended = await waitView(made.id, 'ended')
  assert.equal(ended.kept, undefined)
  assert.equal(ended.attempts.every(card => card.state === 'finished' && card.canKeep === true && card.says.text === 'report' && card.costUsd === null && Array.isArray(card.files)), true)
  const kept = await good('POST', `tasks/${made.id}/attempts/keep`, { as: 'page', body: { attempt: ids[0] } })
  assert.equal(kept.state, 'kept'); assert.equal(kept.kept, ids[0])
  assert.equal(kept.attempts.find(card => card.id === ids[0]).kept, true)
  assert.equal(kept.attempts.find(card => card.id === ids[1]).kept, false)
  assert.equal(kept.attempts.every(card => card.canKeep === false), true)
  const afterTasks = (await good('GET', 'tasks', { as: 'page' })).tasks
  assert.equal(afterTasks.find(task => task.id === made.id).status, 'done')
  assert.equal(afterTasks.find(task => task.id === ids[0]).status, 'done')
  assert.equal(afterTasks.find(task => task.id === ids[1]).status, 'cancelled')
  assert.equal(ids.every(id => !existsSync(join(dir, 'copies', id))), true)
  assert.equal(readFileSync(join(repo, 'Boss.txt'), 'utf8'), 'by Boss\n')
  assert.equal(existsSync(join(repo, 'W2.txt')), false)
  const branches = gitIn(repo, 'branch', '--list', '--format=%(refname:short)').split('\n').filter(Boolean)
  const otherBranch = branches.find(branch => branch.endsWith(`/${ids[1]}`))
  assert.ok(otherBranch, 'the unkept attempt keeps its own branch')
  assert.equal(gitIn(repo, 'show', `${otherBranch}:W2.txt`), 'by W2')
  const again = await ask('POST', `tasks/${made.id}/attempts/keep`, { as: 'page', body: { attempt: ids[0] } })
  assert.equal(again.status, 400); assert.match(again.value.error, /already kept/)
  ok('keep after every attempt ended brings in exactly one, marks it and the starting task done, cancels the rest and refuses a second keep')
  await good('PUT', 'team', { as: 'page', body: { team: [{ name: 'Boss', cli: 'slow' }, { name: 'W1', cli: 'hold', reportsTo: 'Boss' }, { name: 'W2', cli: 'slow', reportsTo: 'Boss' }] } })
  const stoppable = await good('POST', 'tasks', { as: 'page', body: { title: 'stop these', project: project.id, attempts: ['Boss', 'W2'], attemptKey: 'api-stop-1' } })
  const stopIds = stoppable.group.attempts
  await until(async () => runningFor(stopIds), 'the attempts to be working')
  const head = gitIn(repo, 'rev-parse', 'HEAD')
  const stopped = await good('POST', `tasks/${stoppable.id}/attempts/stop`, { as: 'page', body: {} })
  assert.ok(['running', 'none_finished'].includes(stopped.state))
  const stoppedView = await waitView(stoppable.id, 'none_finished')
  assert.equal(stoppedView.attempts.every(card => card.state === 'stopped' && card.canKeep === false), true)
  assert.equal(stopIds.every(id => existsSync(join(dir, 'copies', id))), true)
  assert.equal(gitIn(repo, 'rev-parse', 'HEAD'), head)
  assert.equal(existsSync(join(repo, 'W2.txt')), false)
  ok('stop all is allowed from the owner page, stops the attempts and removes no copy or project file')
  const droppable = await good('POST', 'tasks', { as: 'page', body: { title: 'drop these', project: project.id, attempts: ['Boss', 'W2'], attemptKey: 'api-drop-1' } })
  const dropIds = droppable.group.attempts
  await until(async () => runningFor(dropIds), 'the attempts to be working')
  const dropped = await good('POST', `tasks/${droppable.id}/attempts/drop`, { as: 'page', body: {} })
  assert.equal(dropped.state, 'dropped')
  await until(() => dropIds.every(id => !existsSync(join(dir, 'copies', id))), 'the dropped copies to be removed')
  assert.equal(gitIn(repo, 'rev-parse', 'HEAD'), head)
  assert.equal(existsSync(join(repo, 'W2.txt')), false)
  assert.equal((await good('GET', 'tasks', { as: 'page' })).tasks.find(task => task.id === droppable.id).status, 'cancelled')
  for (const [action, body] of [['stop', {}], ['drop', {}], ['keep', { attempt: dropIds[0] }]]) {
    const repeat = await ask('POST', `tasks/${droppable.id}/attempts/${action}`, { as: 'page', body })
    assert.equal(repeat.status, 400, `${action} after drop is refused`)
    assert.match(repeat.value.error, /were dropped/)
  }
  ok('drop all is allowed from the owner page, cancels and removes the copies, and a repeat is refused')
  const repo2 = newRepo()
  const project2 = await good('POST', 'projects', { as: 'page', body: { name: 'clash app', cwd: repo2, isolate: true } })
  await good('PUT', 'team', { as: 'page', body: { team: [{ name: 'Boss', cli: 'clash' }, { name: 'W1', cli: 'hold', reportsTo: 'Boss' }, { name: 'W2', cli: 'clash', reportsTo: 'Boss' }] } })
  const clash = await good('POST', 'tasks', { as: 'page', body: { title: 'a clash', project: project2.id, attempts: ['Boss', 'W2'], attemptKey: 'api-clash-1' } })
  const clashIds = clash.group.attempts
  await waitView(clash.id, 'ended')
  writeFileSync(join(repo2, 'readme.txt'), 'the owner changed this line\n'); gitIn(repo2, 'add', '-A'); gitIn(repo2, 'commit', '-q', '-m', 'owner moved on')
  const clashHead = gitIn(repo2, 'rev-parse', 'HEAD')
  const refusedKeep = await ask('POST', `tasks/${clash.id}/attempts/keep`, { as: 'page', body: { attempt: clashIds[0] } })
  assert.equal(refusedKeep.status, 400); assert.match(refusedKeep.value.error, /clashes with other work in: readme.txt/)
  const afterClash = await groupView(clash.id)
  assert.equal(afterClash.state, 'ended'); assert.equal(afterClash.kept, undefined)
  assert.equal(afterClash.attempts.every(card => card.state === 'finished' && card.canKeep === true), true)
  assert.equal(clashIds.every(id => existsSync(join(dir, 'copies', id))), true)
  assert.equal(gitIn(repo2, 'rev-parse', 'HEAD'), clashHead)
  assert.equal(gitIn(repo2, 'status', '--porcelain'), '')
  assert.deepEqual((await good('GET', 'tasks', { as: 'page' })).tasks.filter(task => clashIds.includes(task.id)).map(task => task.status), ['in_review', 'in_review'])
  assert.equal(existsSync(join(repo2, 'Boss.txt')), false); assert.equal(existsSync(join(repo2, 'W2.txt')), false)
  assert.equal(readFileSync(join(repo2, 'readme.txt'), 'utf8'), 'the owner changed this line\n')
  ok('a keep whose merge clashes returns an error and leaves every attempt, copy and project file as before')
  assert.equal((await good('POST', `tasks/${clash.id}/attempts/drop`, { as: 'page', body: {} })).state, 'dropped')
  await until(() => clashIds.every(id => !existsSync(join(dir, 'copies', id))), 'the refused group to be dropped')
  ok('a group whose keep was refused can still be dropped')

  // ---- T-61: reproductions of attempts-audit findings 2 and 10, each seen failing before its fix
  const failures = []
  const regression = async (name, body) => { try { await body(); ok(name) } catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${String(error?.message ?? error).split('\n')[0]}`) } }
  await regression('M3: a competing attempt answers 403 for a comment, a cancel, a new part and a merge, while board validation still answers 400', async () => {
    await runner('m3hold', ['-c', `echo "$CREW_TICKET" > "${dir}/m3-$CREW_TASK_ID.ticket"; sleep 120`, '{prompt}'])
    await good('PUT', 'team', { as: 'page', body: { team: [{ name: 'Boss', cli: 'm3hold' }, { name: 'W1', cli: 'hold', reportsTo: 'Boss' }, { name: 'W2', cli: 'm3hold', reportsTo: 'Boss' }] } })
    const repo = newRepo()
    const project = await good('POST', 'projects', { as: 'page', body: { name: 'm3 refusals app', cwd: repo, isolate: true } })
    const group = await good('POST', 'tasks', { as: 'page', body: { title: 'M3 refusals', project: project.id, attempts: ['Boss', 'W2'], attemptKey: 'api-m3-refusals' } })
    const [mine, rival] = group.group.attempts
    const passOf = async id => { const file = join(dir, `m3-${id}.ticket`); await until(() => existsSync(file) && readFileSync(file, 'utf8').trim(), `${id}'s run to start`); return readFileSync(file, 'utf8').trim() }
    const bossPass = await passOf(mine)
    await passOf(rival) // the rival's agent has a valid pass too; the writing agent is its rival
    try {
      const head = gitIn(repo, 'rev-parse', 'HEAD')
      const before = await good('GET', `tasks/${rival}`, { as: 'page' })
      const beforeTasks = (await good('GET', 'tasks', { as: 'page' })).tasks.length
      const writes = [
        ['comment', 'POST', `tasks/${rival}/comments`, { text: 'M3 must not appear' }],
        ['cancel', 'PATCH', `tasks/${rival}`, { status: 'cancelled' }],
        ['new part', 'POST', 'tasks', { title: 'M3 must not appear as a part', parent: rival }],
        ['merge', 'POST', `tasks/${rival}/merge`, {}],
      ]
      for (const [what, method, path, body] of writes) {
        const refused = await ask(method, path, { as: bossPass, body })
        assert.equal(refused.status, 403, `${what} on a competing attempt must be 403, not ${refused.status}`)
        assert.match(refused.value.error, /not yours to change/)
      }
      const after = await good('GET', `tasks/${rival}`, { as: 'page' })
      assert.equal(after.status, before.status, 'the rival is not cancelled')
      assert.equal(after.thread.length, before.thread.length, 'no comment was added')
      assert.equal(JSON.stringify(after.thread).includes('M3 must not appear'), false, 'the comment text is absent')
      assert.equal(after.subtasks.length, before.subtasks.length, 'no part was added beneath the rival')
      assert.equal((await good('GET', 'tasks', { as: 'page' })).tasks.length, beforeTasks, 'no task was made')
      const view = await groupView(group.id)
      assert.equal(view.state, 'running'); assert.equal(view.kept, undefined, 'the rival was not merged')
      assert.equal(gitIn(repo, 'rev-parse', 'HEAD'), head, 'the project was not changed')
      assert.equal(gitIn(repo, 'status', '--porcelain'), '')
      // A write the caller is allowed to make, refused by the board's own rules, is still a 400.
      const invalid = await ask('PATCH', `tasks/${mine}`, { as: bossPass, body: { status: 'not_a_status' } })
      assert.equal(invalid.status, 400, 'a board validation refusal stays 400')
      assert.match(invalid.value.error, /Status is one of/)
    } finally {
      try { await good('POST', `tasks/${group.id}/attempts/drop`, { as: 'page', body: {} }) } catch { /* already gone */ }
      try { await until(() => group.group.attempts.every(id => !existsSync(join(dir, 'copies', id))), 'the M3 copies to be removed') } catch { /* nothing left to remove */ }
      for (const id of group.group.attempts) rmSync(join(dir, `m3-${id}.ticket`), { force: true })
      rmSync(repo, { recursive: true, force: true })
    }
  })
  await runner('hold2', ['-c', `echo "secret by $CREW_AGENT" > "$CREW_AGENT.txt"; echo "$CREW_TICKET" > "${dir}/task-$CREW_TASK_ID.ticket"; sleep 120`, '{prompt}'])
  const ticketOf = async id => { const file = join(dir, `task-${id}.ticket`); await until(() => existsSync(file) && readFileSync(file, 'utf8').trim(), `${id}'s run to start`); return readFileSync(file, 'utf8').trim() }
  await regression('F2: a commanding agent cannot read or change a competing attempt by its report', async () => {
    await good('PUT', 'team', { as: 'page', body: { team: [{ name: 'Boss', cli: 'hold2' }, { name: 'W1', cli: 'hold', reportsTo: 'Boss' }, { name: 'W2', cli: 'hold2', reportsTo: 'Boss' }] } })
    const repo3 = newRepo()
    const project3 = await good('POST', 'projects', { as: 'page', body: { name: 'private app', cwd: repo3, isolate: true } })
    const group = await good('POST', 'tasks', { as: 'page', body: { title: 'private rivals', project: project3.id, attempts: ['Boss', 'W2'], attemptKey: 'api-private-1' } })
    const [mine, rival] = group.group.attempts
    const bossPass = await ticketOf(mine)
    await ticketOf(rival)
    const errand = await good('POST', 'tasks', { as: 'page', body: { title: 'an ordinary errand for Boss', assignee: 'Boss', cwd: dir } })
    const errandPass = await ticketOf(errand.id)
    await good('POST', `tasks/${rival}/comments`, { as: 'page', body: { text: 'PRIVATEMARKERRIVAL thinking', quiet: true } })
    assert.equal((await ask('GET', `tasks/${mine}`, { as: bossPass })).status, 200, 'its own attempt is readable')
    for (const as of [bossPass, errandPass]) {
      assert.equal((await ask('GET', `tasks/${rival}`, { as })).status, 403, 'detail')
      assert.equal((await ask('GET', `tasks/${rival}/changes`, { as })).status, 403, 'changes')
      assert.equal((await good('GET', 'tasks', { as })).tasks.some(task => task.id === rival), false, 'list')
      assert.equal((await good('GET', 'state', { as })).tasks.some(task => task.id === rival), false, 'state')
      assert.equal((await good('GET', 'search?q=PRIVATEMARKERRIVAL', { as })).hits.some(hit => hit.id === rival), false, 'search')
      const runs = (await good('GET', `tasks/${rival}`, { as: 'page' })).runs.length
      assert.notEqual((await ask('POST', `tasks/${rival}/comments`, { as, body: { text: 'stop that' } })).status, 200, 'comment')
      assert.notEqual((await ask('PATCH', `tasks/${rival}`, { as, body: { status: 'cancelled' } })).status, 200, 'patch')
      const after = await good('GET', `tasks/${rival}`, { as: 'page' })
      assert.equal(after.status, 'in_progress'); assert.equal(after.runs.length, runs)
      assert.equal(JSON.stringify(after.thread).includes('stop that'), false)
    }
    await good('POST', `tasks/${group.id}/attempts/drop`, { as: 'page', body: {} })
    await good('PATCH', `tasks/${errand.id}`, { as: 'page', body: { status: 'cancelled' } })
  })
  await regression('F10: the owner\'s stop everything holds queued attempts first, so nothing starts after it', async () => {
    await good('POST', 'stop-everything', { as: 'page', body: {} })
    await until(async () => (await good('GET', 'state', { as: 'page' })).workers.every(worker => worker.status !== 'running'), 'the earlier checks to stop')
    await good('PUT', 'team', { as: 'page', body: { team: [{ name: 'Boss', cli: 'slow' }, { name: 'W1', cli: 'hold', reportsTo: 'Boss' }, { name: 'W2', cli: 'slow', reportsTo: 'Boss' }, { name: 'W3', cli: 'slow', reportsTo: 'Boss' }] } })
    await good('PUT', 'settings', { as: 'page', body: { maxRunning: 1 } })
    const repo4 = newRepo()
    const project4 = await good('POST', 'projects', { as: 'page', body: { name: 'brake app', cwd: repo4, isolate: true } })
    const group = await good('POST', 'tasks', { as: 'page', body: { title: 'three for one place', project: project4.id, attempts: ['Boss', 'W2', 'W3'], attemptKey: 'api-brake-1' } })
    const errand = await good('POST', 'tasks', { as: 'page', body: { title: 'an ordinary queued task', assignee: 'W1' } })
    await until(async () => {
      const { workers } = await good('GET', 'state', { as: 'page' })
      return workers.some(worker => worker.taskId === group.group.attempts[0] && worker.status === 'running')
    }, 'the first attempt to run with the other work queued behind it')
    for (const as of [agentPass, undefined]) assert.equal((await ask('POST', 'stop-everything', { as, body: {} })).status, 403)
    const reply = await good('POST', 'stop-everything', { as: 'page', body: {} })
    assert.equal(reply.stopped, 1)
    assert.deepEqual(reply.held, [...group.group.attempts.slice(1), errand.id])
    assert.deepEqual(reply.groups, [group.id])
    assert.equal(reply.words, 'Stopped 1 run and kept 3 tasks from starting. Nothing was added to your project or removed. Comment on a task to let it carry on.')
    await until(async () => (await good('GET', 'state', { as: 'page' })).workers.every(worker => worker.status !== 'running'), 'every run to stop', 4000)
    await new Promise(resolve => setTimeout(resolve, 400))
    const { workers } = await good('GET', 'state', { as: 'page' })
    assert.equal(workers.some(worker => worker.status === 'running'), false, 'nothing started after the stop')
    assert.equal(workers.some(worker => group.group.attempts.includes(worker.taskId) && worker.status === 'running'), false, 'no attempt restarted after the stop')
    assert.notEqual((await groupView(group.id)).state, 'running')
    await good('PATCH', `tasks/${errand.id}`, { as: 'page', body: { status: 'cancelled' } })
    await good('PUT', 'settings', { as: 'page', body: { maxRunning: 30 } })
  })
  await regression('F19: Drop keeps the work of every attempt and every part three levels down', async () => {
    await good('PUT', 'team', { as: 'page', body: { team: [{ name: 'Boss', cli: 'quick' }, { name: 'W2', cli: 'quick' }, { name: 'W3', cli: 'quick', reportsTo: 'Boss' }, { name: 'W1', cli: 'quick', reportsTo: 'Boss' }, { name: 'X1', cli: 'quick', reportsTo: 'W1' }] } })
    const repo5 = newRepo()
    const project5 = await good('POST', 'projects', { as: 'page', body: { name: 'whole tree drop app', cwd: repo5, isolate: true } })
    const group = await good('POST', 'tasks', { as: 'page', body: { title: 'every branch of a drop', description: 'the same details', project: project5.id, attempts: ['Boss', 'W2'], attemptKey: 'api-f19-drop-tree' } })
    const [boss, other] = group.group.attempts
    await waitView(group.id, 'ended')
    const part = await good('POST', 'tasks', { as: 'page', body: { title: 'a part under Boss', assignee: 'W1', parent: boss } })
    const deep = await good('POST', 'tasks', { as: 'page', body: { title: 'a part under W1', assignee: 'X1', parent: part.id } })
    const otherPart = await good('POST', 'tasks', { as: 'page', body: { title: 'a part under W2', assignee: 'W1', parent: other } })
    const otherDeep = await good('POST', 'tasks', { as: 'page', body: { title: 'a part under the other W1', assignee: 'X1', parent: otherPart.id } })
    const tree = [boss, other, part.id, deep.id, otherPart.id, otherDeep.id]
    await until(async () => {
      const { tasks } = await good('GET', 'tasks', { as: 'page' })
      return tasks.filter(task => tree.includes(task.id)).every(task => task.status === 'in_review')
    }, 'every part to hand in')
    await until(async () => (await groupView(group.id)).state === 'ended', 'the whole tree to end')
    const head = gitIn(repo5, 'rev-parse', 'HEAD')
    await good('POST', `tasks/${group.id}/attempts/drop`, { as: 'page', body: {} })
    const branches = gitIn(repo5, 'branch', '--list', '--format=%(refname:short)').split('\n').filter(Boolean)
    for (const [id, agent] of [[boss, 'Boss'], [other, 'W2'], [part.id, 'W1'], [deep.id, 'X1'], [otherPart.id, 'W1'], [otherDeep.id, 'X1']]) {
      const branch = branches.find(entry => entry.endsWith(`/${id}`))
      assert.ok(branch, `${id} kept a branch in the project`)
      assert.equal(gitIn(repo5, 'show', `${branch}:${agent}.txt`), `by ${agent}`, `${id}'s work is still saved in the project`)
    }
    assert.equal(gitIn(repo5, 'rev-parse', 'HEAD'), head, 'the project itself was not changed')
    assert.equal(gitIn(repo5, 'status', '--porcelain'), '')
    assert.equal(existsSync(join(repo5, 'Boss.txt')), false)
    await until(() => tree.every(id => !existsSync(join(dir, 'copies', id))), 'every dropped copy to be removed')
  })
  await regression('F19: a failed attempt keeps the raw error it printed in its thread', async () => {
    await runner('rawfail', ['-c', 'if [ "$CREW_AGENT" = Boss ]; then echo "RAW-API-MARKER: permission denied for /tmp/private" >&2; exit 1; else echo "by $CREW_AGENT" > "$CREW_AGENT.txt"; echo report; fi', '{prompt}'])
    await good('PUT', 'team', { as: 'page', body: { team: [{ name: 'Boss', cli: 'rawfail' }, { name: 'W2', cli: 'rawfail' }, { name: 'W1', cli: 'quick', reportsTo: 'Boss' }, { name: 'W3', cli: 'quick', reportsTo: 'Boss' }] } })
    const repo6 = newRepo()
    const project6 = await good('POST', 'projects', { as: 'page', body: { name: 'failure evidence app', cwd: repo6, isolate: true } })
    const group = await good('POST', 'tasks', { as: 'page', body: { title: 'keep the failure evidence', project: project6.id, attempts: ['Boss', 'W2'], attemptKey: 'api-f19-raw-error' } })
    await waitView(group.id, 'ended')
    const list = (await good('GET', 'tasks', { as: 'page' })).tasks
    const failedId = group.group.attempts.find(id => list.find(task => task.id === id)?.assignee === 'Boss')
    const detail = await good('GET', `tasks/${failedId}`, { as: 'page' })
    assert.equal(detail.failed?.why, 'unknown')
    const runLine = detail.thread.filter(entry => entry.kind === 'run' && /run failed/.test(entry.text)).at(-1)
    assert.ok(runLine, 'the failed run is on the thread')
    assert.match(runLine.text, /RAW-API-MARKER: permission denied for \/tmp\/private/, runLine.text)
    await good('POST', `tasks/${group.id}/attempts/drop`, { as: 'page', body: {} })
  })
  await regression('F19: a real ended group is exactly one item waiting for the owner', async () => {
    await runner('f19quick', ['-c', 'echo "by $CREW_AGENT" > "$CREW_AGENT.txt"; echo report', '{prompt}'])
    await good('PUT', 'team', { as: 'page', body: { team: [{ name: 'Boss', cli: 'f19quick' }, { name: 'W2', cli: 'f19quick' }, { name: 'W1', cli: 'quick', reportsTo: 'Boss' }, { name: 'W3', cli: 'quick', reportsTo: 'Boss' }] } })
    const repo7 = newRepo()
    const project7 = await good('POST', 'projects', { as: 'page', body: { name: 'one owner item app', cwd: repo7, isolate: true } })
    const before = await good('GET', 'state', { as: 'page' })
    const beforeNeeds = before.companies.find(entry => entry.id === before.company).needs
    const group = await good('POST', 'tasks', { as: 'page', body: { title: 'one owner item', project: project7.id, attempts: ['Boss', 'W2'], attemptKey: 'api-f19-one-item' } })
    await waitView(group.id, 'ended')
    const after = await good('GET', 'state', { as: 'page' })
    assert.equal(after.companies.find(entry => entry.id === after.company).needs, beforeNeeds + 1, 'the group adds exactly one thing needing the owner')
    const start = after.tasks.find(task => task.id === group.id)
    assert.equal(start.status, 'in_review'); assert.equal(start.group.state, 'ended')
    assert.deepEqual(start.group.attempts, group.group.attempts)
    const attempts = after.tasks.filter(task => group.group.attempts.includes(task.id))
    assert.equal(attempts.length, 2); assert.equal(attempts.every(task => task.attemptOf === group.id), true)
    assert.equal(after.tasks.filter(task => !task.attemptOf && task.group && ['ended', 'none_finished'].includes(task.group.state) && task.id === group.id).length, 1)
    await good('POST', `tasks/${group.id}/attempts/drop`, { as: 'page', body: {} })
  })
  await regression('F19: a part running under an attempt keeps the group open, and Stop all stops it', async () => {
    await good('PUT', 'team', { as: 'page', body: { team: [{ name: 'Boss', cli: 'quick' }, { name: 'W2', cli: 'quick' }, { name: 'W3', cli: 'quick', reportsTo: 'Boss' }, { name: 'W1', cli: 'slow', reportsTo: 'Boss' }] } })
    const repo8 = newRepo()
    const project8 = await good('POST', 'projects', { as: 'page', body: { name: 'nested running part app', cwd: repo8, isolate: true } })
    const group = await good('POST', 'tasks', { as: 'page', body: { title: 'a part still running', project: project8.id, attempts: ['Boss', 'W2'], attemptKey: 'api-f19-tree-stop' } })
    const [boss] = group.group.attempts
    await waitView(group.id, 'ended')
    const part = await good('POST', 'tasks', { as: 'page', body: { title: 'a slow part under the attempt', assignee: 'W1', parent: boss } })
    await until(async () => {
      const { workers } = await good('GET', 'state', { as: 'page' })
      return workers.some(worker => worker.taskId === part.id && worker.status === 'running')
    }, 'the part under the attempt to run', 5000)
    assert.equal((await groupView(group.id)).state, 'running', 'a running part keeps the group going')
    const refused = await ask('POST', `tasks/${group.id}/attempts/keep`, { as: 'page', body: { attempt: boss } })
    assert.equal(refused.status, 400); assert.match(refused.value.error, /still going/)
    await good('POST', `tasks/${group.id}/attempts/stop`, { as: 'page', body: {} })
    await until(async () => {
      const { workers } = await good('GET', 'state', { as: 'page' })
      return workers.every(worker => !(worker.taskId === part.id && worker.status === 'running'))
    }, 'the part to stop', 5000)
    await until(async () => (await groupView(group.id)).state !== 'running', 'the group to end')
    const { tasks } = await good('GET', 'tasks', { as: 'page' })
    assert.notEqual(tasks.find(task => task.id === part.id).status, 'in_progress')
    assert.notEqual((await good('GET', `tasks/${group.id}`, { as: 'page' })).status, 'in_progress')
    await good('POST', `tasks/${group.id}/attempts/drop`, { as: 'page', body: {} })
  })
  await regression('T-70 F2: an agent on a part inside an attempt keeps its normal reach there, and the competing attempt stays closed', async () => {
    await good('PUT', 'team', { as: 'page', body: { team: [{ name: 'Boss', cli: 'hold2' }, { name: 'W2', cli: 'hold2' }, { name: 'W1', cli: 'hold2', reportsTo: 'Boss' }, { name: 'W3', cli: 'hold2', reportsTo: 'W2' }] } })
    const repo9 = newRepo()
    const project9 = await good('POST', 'projects', { as: 'page', body: { name: 'reach inside an attempt app', cwd: repo9, isolate: true } })
    const group = await good('POST', 'tasks', { as: 'page', body: { title: 'reach inside an attempt', project: project9.id, attempts: ['Boss', 'W2'], attemptKey: 'api-t70-reach' } })
    const [mine, rival] = group.group.attempts
    const bossPass = await ticketOf(mine), rivalPass = await ticketOf(rival)
    const part = await good('POST', 'tasks', { as: bossPass, body: { title: 'my part of the attempt', assignee: 'W1', parent: mine } })
    const rivalPart = await good('POST', 'tasks', { as: rivalPass, body: { title: 'a part of the other attempt', assignee: 'W3', parent: rival } })
    assert.equal(part.parent, mine); assert.equal(rivalPart.parent, rival)
    const partPass = await ticketOf(part.id)
    await ticketOf(rivalPart.id)
    // the agent on the part, with its own pass
    assert.equal((await ask('GET', `tasks/${part.id}`, { as: partPass })).status, 200, 'its own part')
    assert.equal((await ask('GET', `tasks/${mine}`, { as: partPass })).status, 200, 'the attempt above it')
    assert.equal((await ask('GET', `tasks/${part.id}/changes`, { as: partPass })).status, 200, 'the changes of its own part')
    assert.equal((await ask('GET', `tasks/${mine}/changes`, { as: partPass })).status, 200, 'the changes of the attempt above it, as its detail')
    assert.equal((await good('POST', `tasks/${part.id}/comments`, { as: partPass, body: { text: 'halfway through my part' } })).id, part.id)
    assert.equal((await good('PATCH', `tasks/${part.id}`, { as: partPass, body: { status: 'in_review', note: 'my part is done' } })).status, 'in_review')
    // the attempt's agent, over the part below it
    assert.equal((await ask('GET', `tasks/${part.id}`, { as: bossPass })).status, 200, 'the part below the attempt')
    assert.equal((await ask('GET', `tasks/${part.id}/changes`, { as: bossPass })).status, 200, 'the changes of the part below')
    assert.equal((await good('PATCH', `tasks/${part.id}`, { as: bossPass, body: { status: 'in_progress', note: 'one more pass, please' } })).status, 'in_progress')
    // the competing attempt and its part stay closed to both
    for (const as of [partPass, bossPass]) {
      for (const id of [rival, rivalPart.id]) {
        assert.equal((await ask('GET', `tasks/${id}`, { as })).status, 403, `detail of ${id}`)
        assert.equal((await ask('GET', `tasks/${id}/changes`, { as })).status, 403, `changes of ${id}`)
        const before = await good('GET', `tasks/${id}`, { as: 'page' })
        assert.notEqual((await ask('POST', `tasks/${id}/comments`, { as, body: { text: 'CROSSING OVER' } })).status, 200, `comment on ${id}`)
        assert.notEqual((await ask('PATCH', `tasks/${id}`, { as, body: { status: 'cancelled' } })).status, 200, `change of ${id}`)
        const after = await good('GET', `tasks/${id}`, { as: 'page' })
        assert.equal(after.status, before.status); assert.equal(after.runs.length, before.runs.length); assert.equal(after.thread.length, before.thread.length)
      }
    }
    await good('POST', `tasks/${group.id}/attempts/drop`, { as: 'page', body: {} })
  })
  // ---- T-86: findings 19 and 2 proven against real groups over HTTP
  const taskCount = async () => (await good('GET', 'tasks', { as: 'page' })).tasks.length
  const looks = async (group, ids) => {
    const view = await groupView(group)
    const tasks = []
    for (const id of ids) { const detail = await good('GET', `tasks/${id}`, { as: 'page' }); tasks.push({ id, status: detail.status, runs: detail.runs.length }) }
    return { state: view.state, tasks, count: await taskCount() }
  }
  await regression('T-86 F19: no pass, an attempt\'s own pass and an unrelated pass are all refused on a real open group, and nothing moves', async () => {
    await good('PUT', 'team', { as: 'page', body: { team: [{ name: 'Boss', cli: 'hold2' }, { name: 'W2', cli: 'hold2' }, { name: 'W1', cli: 'hold', reportsTo: 'Boss' }, { name: 'W3', cli: 'hold2' }] } })
    const repo10 = newRepo()
    const project10 = await good('POST', 'projects', { as: 'page', body: { name: 'refusals on a real group app', cwd: repo10, isolate: true } })
    const group = await good('POST', 'tasks', { as: 'page', body: { title: 'a real open group', project: project10.id, attempts: ['Boss', 'W2'], attemptKey: 'api-t86-refusals' } })
    const ids = group.group.attempts
    const ownPass = await ticketOf(ids[0])
    await ticketOf(ids[1])
    const errand = await good('POST', 'tasks', { as: 'page', body: { title: 'an unrelated errand for W3', assignee: 'W3', cwd: dir } })
    const unrelatedPass = await ticketOf(errand.id)
    await until(async () => runningFor(ids), 'both attempts to be working')
    const before = await looks(group.id, ids)
    assert.equal(before.state, 'running')
    const calls = [
      ['GET', `tasks/${group.id}/attempts`, undefined],
      ['POST', `tasks/${group.id}/attempts/stop`, {}],
      ['POST', `tasks/${group.id}/attempts/drop`, {}],
      ['POST', `tasks/${group.id}/attempts/keep`, { attempt: ids[0] }],
      ['POST', 'tasks', { title: 'a second group', project: project10.id, attempts: ['Boss', 'W2'], attemptKey: 'api-t86-sneak' }],
    ]
    for (const [label, as] of [['no pass', undefined], ['the attempt\'s own pass', ownPass], ['an unrelated pass', unrelatedPass]]) {
      for (const [method, path, body] of calls) {
        const got = await ask(method, path, { as, body })
        assert.equal(got.status, 403, `${label}: ${method} ${path} gave ${got.status} ${JSON.stringify(got.value)}`)
      }
    }
    assert.deepEqual(await looks(group.id, ids), before, 'group state, attempt status and runs, and task count are unchanged')
    // Drop while both attempts are still working: each attempt's work is saved on its own branch, the project is untouched
    const head = gitIn(repo10, 'rev-parse', 'HEAD')
    assert.ok(await runningFor(ids), 'still working when dropped')
    assert.equal((await good('POST', `tasks/${group.id}/attempts/drop`, { as: 'page', body: {} })).state, 'dropped')
    // a run still stopping has its copy saved and tidied once it has ended
    await until(() => ids.every(id => !existsSync(join(dir, 'copies', id))), 'the dropped running copies to be saved and removed', 15000)
    const branches = gitIn(repo10, 'branch', '--list', '--format=%(refname:short)').split('\n').filter(Boolean)
    for (const [id, agent] of [[ids[0], 'Boss'], [ids[1], 'W2']]) {
      const branch = branches.find(entry => entry.endsWith(`/${id}`))
      assert.ok(branch, `${id} kept a branch in the project (branches: ${branches.join(', ')})`)
      assert.equal(gitIn(repo10, 'show', `${branch}:${agent}.txt`), `secret by ${agent}`, `${id}'s file is readable from its branch`)
    }
    assert.equal(gitIn(repo10, 'rev-parse', 'HEAD'), head, 'the project HEAD is unchanged')
    assert.equal(existsSync(join(repo10, 'Boss.txt')) || existsSync(join(repo10, 'W2.txt')), false)
    await good('PATCH', `tasks/${errand.id}`, { as: 'page', body: { status: 'cancelled' } })
  })
  // The privacy checks for one task in the other attempt, used with one pass.
  const staysPrivate = async (id, word, as) => {
    assert.equal((await ask('GET', `tasks/${id}`, { as })).status, 403, `detail of ${id}`)
    assert.equal((await ask('GET', `tasks/${id}/changes`, { as })).status, 403, `changes of ${id}`)
    const before = await good('GET', `tasks/${id}`, { as: 'page' })
    const comment = await ask('POST', `tasks/${id}/comments`, { as, body: { text: 'CROSSING OVER' } })
    assert.notEqual(comment.status, 200, `comment on ${id}: ${JSON.stringify(comment.value)}`)
    const patch = await ask('PATCH', `tasks/${id}`, { as, body: { status: 'cancelled' } })
    assert.notEqual(patch.status, 200, `cancel of ${id}: ${JSON.stringify(patch.value)}`)
    const after = await good('GET', `tasks/${id}`, { as: 'page' })
    assert.equal(after.status, before.status); assert.equal(after.runs.length, before.runs.length); assert.equal(after.thread.length, before.thread.length)
    assert.equal((await good('GET', 'tasks', { as })).tasks.some(task => task.id === id), false, `${id} in the task list`)
    assert.equal((await good('GET', 'state', { as })).tasks.some(task => task.id === id), false, `${id} in the state`)
    assert.ok((await good('GET', `search?q=${word}`, { as: 'page' })).hits.some(hit => hit.id === id), `the owner finds ${id} by ${word}`)
    assert.equal((await good('GET', `search?q=${word}`, { as })).hits.some(hit => hit.id === id), false, `${id} in search`)
  }
  await regression('T-86 F2: the competing attempt stays private when its part\'s agent reports to me, or I made a task inside it, and a part three levels down reads only its own side', async () => {
    await good('PUT', 'team', { as: 'page', body: { team: [{ name: 'Boss', cli: 'hold2' }, { name: 'W2', cli: 'hold2' }, { name: 'W3', cli: 'hold2', reportsTo: 'Boss' }, { name: 'W1', cli: 'hold2', reportsTo: 'Boss' }, { name: 'X1', cli: 'hold2', reportsTo: 'W1' }, { name: 'Y1', cli: 'hold2', reportsTo: 'X1' }] } })
    const repo11 = newRepo()
    const project11 = await good('POST', 'projects', { as: 'page', body: { name: 'privacy reach app', cwd: repo11, isolate: true } })
    const group = await good('POST', 'tasks', { as: 'page', body: { title: 'privacy between rivals', project: project11.id, attempts: ['Boss', 'W2'], attemptKey: 'api-t86-privacy' } })
    const [mine, rival] = group.group.attempts
    const bossPass = await ticketOf(mine)
    await ticketOf(rival)
    // (1) the rival's part is done by W3, who reports to Boss
    const rivalPart = await good('POST', 'tasks', { as: 'page', body: { title: 'RIVALREPORTWORD part for W3', assignee: 'W3', parent: rival } })
    await ticketOf(rivalPart.id)
    assert.equal((await good('GET', `tasks/${rivalPart.id}`, { as: 'page' })).assignee, 'W3')
    await staysPrivate(rivalPart.id, 'RIVALREPORTWORD', bossPass)
    // (2) Boss is the creator of a task inside the rival: it is given a part there, and hands out a part from that run
    const bossInRival = await good('POST', 'tasks', { as: 'page', body: { title: 'a part of the rival for Boss', assignee: 'Boss', parent: rival } })
    const bossInRivalPass = await ticketOf(bossInRival.id)
    const made = await good('POST', 'tasks', { as: bossInRivalPass, body: { title: 'RIVALMADEWORD made by Boss', parent: bossInRival.id } })
    assert.equal((await good('GET', `tasks/${made.id}`, { as: 'page' })).createdBy, 'Boss')
    await staysPrivate(made.id, 'RIVALMADEWORD', bossPass)
    // (3) a part three levels down under the first attempt reads up its own side only
    const one = await good('POST', 'tasks', { as: 'page', body: { title: 'level one', assignee: 'W1', parent: mine } })
    const two = await good('POST', 'tasks', { as: 'page', body: { title: 'level two', assignee: 'X1', parent: one.id } })
    const three = await good('POST', 'tasks', { as: 'page', body: { title: 'level three', assignee: 'Y1', parent: two.id } })
    const deepPass = await ticketOf(three.id)
    assert.equal((await ask('GET', `tasks/${mine}`, { as: deepPass })).status, 200, 'the attempt above it')
    assert.equal((await ask('GET', `tasks/${mine}/changes`, { as: deepPass })).status, 200, 'the changes of the attempt above it')
    assert.equal((await ask('GET', `tasks/${rival}`, { as: deepPass })).status, 403, 'the rival detail')
    assert.equal((await ask('GET', `tasks/${rival}/changes`, { as: deepPass })).status, 403, 'the rival changes')
    await good('POST', `tasks/${group.id}/attempts/drop`, { as: 'page', body: {} })
  })
  await regression('T-99 R3: a person\'s Stop on one run holds its task when a delegated part finishes afterwards', async () => {
    const go = join(dir, 'r3-part-may-finish')
    await runner('r3wait', ['-c', `while [ ! -f "${go}" ]; do sleep 0.1; done; echo report`, '{prompt}'])
    await good('PUT', 'team', { as: 'page', body: { team: [{ name: 'Boss', cli: 'hold2' }, { name: 'W2', cli: 'hold2' }, { name: 'W3', cli: 'hold2', reportsTo: 'Boss' }, { name: 'W1', cli: 'hold2', reportsTo: 'Boss' }, { name: 'X1', cli: 'hold2', reportsTo: 'W1' }, { name: 'Y1', cli: 'hold2', reportsTo: 'X1' }, { name: 'R3', cli: 'r3wait', reportsTo: 'Boss' }] } })
    const repo12 = newRepo()
    try {
      const project12 = await good('POST', 'projects', { as: 'page', body: { name: 'single stop app', cwd: repo12, isolate: true } })
      const group = await good('POST', 'tasks', { as: 'page', body: { title: 'one stop holds', project: project12.id, attempts: ['Boss', 'W2'], attemptKey: 'api-t99-single-stop' } })
      const [mine] = group.group.attempts
      const bossPass = await ticketOf(mine)
      const part = await good('POST', 'tasks', { as: bossPass, body: { title: 'a delegated part', assignee: 'R3', parent: mine } })
      const runOf = async id => (await good('GET', 'state', { as: 'page' })).workers.find(worker => worker.taskId === id && worker.status === 'running')
      await until(async () => Boolean(await runOf(part.id)), 'the part to start')
      const run = (await runOf(mine)).id
      await good('POST', `workers/${run}/stop`, { as: 'page' })
      await until(async () => !(await runOf(mine)), 'the stopped run to end')
      const before = (await good('GET', `tasks/${mine}`, { as: 'page' })).runs.length
      writeFileSync(go, 'go')
      await until(async () => (await good('GET', `tasks/${part.id}`, { as: 'page' })).status === 'in_review', 'the part to finish')
      await new Promise(resolve => setTimeout(resolve, 500))
      const after = (await good('GET', `tasks/${mine}`, { as: 'page' })).runs.length
      assert.equal(after, before, `the stopped attempt's run count went from ${before} to ${after}`)
      assert.equal(Boolean(await runOf(mine)), false, 'no new run started on the stopped attempt')
      await good('POST', `tasks/${group.id}/attempts/drop`, { as: 'page', body: {} })
    } finally { rmSync(go, { force: true }); rmSync(repo12, { recursive: true, force: true }) }
  })
  // ---- T-114: third-round proof over the routes (attempts-third/REPORT.md: blocker 4, the 403 minor, the hold minors)
  // A quiet board first, so nothing left running by the checks above moves while these compare before and after.
  await good('POST', 'stop-everything', { as: 'page', body: {} })
  await until(async () => (await good('GET', 'state', { as: 'page' })).workers.every(worker => worker.status !== 'running'), 'the earlier checks to stop')
  await new Promise(resolve => setTimeout(resolve, 300))
  await good('PUT', 'team', { as: 'page', body: { team: [{ name: 'Boss', cli: 'hold2' }, { name: 'W2', cli: 'hold2', reportsTo: 'Boss' }, { name: 'W1', cli: 'hold2', reportsTo: 'Boss' }, { name: 'W3', cli: 'hold2', reportsTo: 'Boss' }] } })
  const runningOf = async id => (await good('GET', 'state', { as: 'page' })).workers.find(worker => worker.taskId === id && worker.status === 'running')
  // waits up to `ms` for `check`, then answers whether it came true (the assertion that follows says what was wrong)
  const within = async (check, ms) => { for (const end = Date.now() + ms; Date.now() < end; ) { if (await check()) return true; await new Promise(resolve => setTimeout(resolve, 50)) } return Boolean(await check()) }
  const boardLook = async () => {
    const { tasks } = await good('GET', 'tasks', { as: 'page' }), state = await good('GET', 'state', { as: 'page' })
    return { tasks: tasks.map(task => `${task.id} ${task.status} ${task.assignee ?? '-'} ${task.title}`), workers: state.workers.map(worker => worker.id).sort(), approvals: state.approvals.length }
  }
  const taskLook = async id => { const detail = await good('GET', `tasks/${id}`, { as: 'page' }); return { status: detail.status, assignee: detail.assignee, thread: detail.thread.length, runs: detail.runs.length, subtasks: detail.subtasks.length } }
  await regression('T-114 a: reassignment refused by the chain of command answers 403 with a plain reason and changes nothing; a bad agent name stays 400', async () => {
    const own = await good('POST', 'tasks', { as: 'page', body: { title: 'W1 own errand for a refused reassignment', assignee: 'W1', cwd: dir } })
    const w1Pass = await ticketOf(own.id)
    try {
      const board = await boardLook(), task = await taskLook(own.id)
      const refused = await ask('PATCH', `tasks/${own.id}`, { as: w1Pass, body: { assignee: 'W2' } })
      assert.match(String(refused.value.error), /W2 is not under your command, so you cannot give it orders/, `the plain reason (got ${JSON.stringify(refused.value)})`)
      assert.deepEqual(await taskLook(own.id), task, 'the task\'s status, assignee, thread, runs and parts are unchanged')
      assert.deepEqual(await boardLook(), board, 'no task, assignee, run or question was made or changed anywhere on the board')
      assert.equal(refused.status, 403, `a command-chain refusal of a reassignment must be 403 (forbidden), not ${refused.status}`)
      // bad input on the same route is still a 400: the change to 403 is for refusals only
      const invalid = await ask('PATCH', `tasks/${own.id}`, { as: w1Pass, body: { assignee: 'Nobody' } })
      assert.equal(invalid.status, 400, `naming an agent who is not on the team is bad input (400), got ${invalid.status}`)
      assert.match(String(invalid.value.error), /Nobody called Nobody is on the team/)
      assert.deepEqual(await taskLook(own.id), task, 'the bad input changed nothing either')
    } finally { await good('PATCH', `tasks/${own.id}`, { as: 'page', body: { status: 'cancelled' } }) }
  })
  await regression('T-114 a: starting a run in the name of an agent outside the command answers 403 with a plain reason and starts nothing; an unknown agent stays 400', async () => {
    const own = await good('POST', 'tasks', { as: 'page', body: { title: 'W1 own errand for a refused start', assignee: 'W1', cwd: dir } })
    const w1Pass = await ticketOf(own.id)
    try {
      const board = await boardLook(), task = await taskLook(own.id)
      const refused = await ask('POST', 'start', { as: w1Pass, body: { as: 'W2', prompt: 'T-114 must not start' } })
      assert.match(String(refused.value.error), /W2 is not under your command, so you cannot start a run in its name/, `the plain reason (got ${JSON.stringify(refused.value)})`)
      assert.deepEqual(await boardLook(), board, 'no run, task or question was made')
      assert.deepEqual(await taskLook(own.id), task, 'the caller\'s own task is unchanged')
      assert.equal(refused.status, 403, `a command-chain refusal of /start must be 403 (forbidden), not ${refused.status}`)
      const invalid = await ask('POST', 'start', { as: w1Pass, body: { as: 'Nobody', prompt: 'T-114 must not start' } })
      assert.equal(invalid.status, 400, `naming an agent who is not on the team is bad input (400), got ${invalid.status}`)
      assert.match(String(invalid.value.error), /Nobody called Nobody is on the team/)
      assert.deepEqual(await boardLook(), board, 'the bad input started nothing either')
    } finally { await good('PATCH', `tasks/${own.id}`, { as: 'page', body: { status: 'cancelled' } }) }
  })
  await regression('T-114 c: after the owner stops a run, reassigning the task by hand starts exactly one run', async () => {
    const task = await good('POST', 'tasks', { as: 'page', body: { title: 'stopped then reassigned', assignee: 'Boss', cwd: dir } })
    await ticketOf(task.id)
    try {
      await good('POST', `workers/${(await runningOf(task.id)).id}/stop`, { as: 'page' })
      assert.ok(await within(async () => !(await runningOf(task.id)), 4000), 'the stopped run ended')
      const before = (await taskLook(task.id)).runs
      await good('PATCH', `tasks/${task.id}`, { as: 'page', body: { assignee: 'W3' } })
      const started = await within(async () => (await taskLook(task.id)).runs === before + 1, 3000)
      assert.ok(started, `reassigning after Stop must start one run: runs stayed ${(await taskLook(task.id)).runs} (was ${before}), status ${(await taskLook(task.id)).status}`)
      await new Promise(resolve => setTimeout(resolve, 500))
      assert.equal((await taskLook(task.id)).runs, before + 1, 'exactly one run, not more')
      assert.equal((await runningOf(task.id))?.member, 'W3', 'the new agent is the one working')
    } finally { await good('PATCH', `tasks/${task.id}`, { as: 'page', body: { status: 'cancelled' } }) }
  })
  await regression('T-114 c: after the owner stops a run, answering the task\'s question starts exactly one run', async () => {
    const task = await good('POST', 'tasks', { as: 'page', body: { title: 'stopped then answered', assignee: 'Boss', cwd: dir } })
    const bossPass = await ticketOf(task.id)
    try {
      const question = await good('POST', 'approvals', { as: bossPass, body: { text: 'T-114: may I carry on?', taskId: task.id } })
      await good('POST', `workers/${(await runningOf(task.id)).id}/stop`, { as: 'page' })
      assert.ok(await within(async () => !(await runningOf(task.id)), 4000), 'the stopped run ended')
      const before = (await taskLook(task.id)).runs
      assert.equal((await good('POST', `approvals/${question.id}`, { as: 'page', body: { approved: true, note: 'Yes, carry on.' } })).status, 'approved')
      const started = await within(async () => (await taskLook(task.id)).runs === before + 1, 3000)
      assert.ok(started, `answering after Stop must start one run: runs stayed ${(await taskLook(task.id)).runs} (was ${before}), status ${(await taskLook(task.id)).status}`)
      await new Promise(resolve => setTimeout(resolve, 500))
      assert.equal((await taskLook(task.id)).runs, before + 1, 'exactly one run, not more')
    } finally { await good('PATCH', `tasks/${task.id}`, { as: 'page', body: { status: 'cancelled' } }) }
  })
  // blocker 4: an attempt's agent marks its own attempt done while its run goes on (lib/board.js setStatus does not stop
  // a run for its own agent), so the group has a closed attempt with a live, paid run.
  const doneButRunning = async (name, key) => {
    const repo = newRepo()
    const project = await good('POST', 'projects', { as: 'page', body: { name, cwd: repo, isolate: true } })
    const group = await good('POST', 'tasks', { as: 'page', body: { title: name, project: project.id, attempts: ['Boss', 'W2'], attemptKey: key } })
    const [closed, open] = group.group.attempts
    const closedPass = await ticketOf(closed)
    await ticketOf(open)
    assert.equal((await good('PATCH', `tasks/${closed}`, { as: closedPass, body: { status: 'done', note: 'finished, still tidying up' } })).status, 'done')
    assert.ok(await runningOf(closed), 'set-up: the done attempt\'s run is still going')
    assert.ok(await runningOf(open), 'set-up: the other attempt is still going')
    return { repo, group, closed, open, run: (await runningOf(closed)).id }
  }
  await regression('T-114 b: Stop all attempts stops the run of an attempt already marked done, and leaves it done', async () => {
    const { repo, group, closed, open, run } = await doneButRunning('blocker four stop all app', 'api-t114-stop-all-done')
    try {
      await good('POST', `tasks/${group.id}/attempts/stop`, { as: 'page', body: {} })
      assert.ok(await within(async () => !(await runningOf(open)), 4000), 'the open attempt was stopped')
      const stopped = await within(async () => !(await runningOf(closed)), 3000)
      assert.ok(stopped, `Stop all attempts left the done attempt ${closed}'s run ${run} still running`)
      assert.equal((await taskLook(closed)).status, 'done', 'the done attempt stays done')
      assert.notEqual((await groupView(group.id)).state, 'running', 'with every run stopped the group is no longer running')
    } finally {
      try { if (await runningOf(closed)) await good('POST', `workers/${run}/stop`, { as: 'page' }) } catch { /* already over */ }
      try { await good('POST', `tasks/${group.id}/attempts/drop`, { as: 'page', body: {} }) } catch { /* already gone */ }
      rmSync(repo, { recursive: true, force: true })
    }
  })
  await regression('T-114 b: Stop everything stops the run of an attempt already marked done, and leaves it done', async () => {
    const { repo, group, closed, run } = await doneButRunning('blocker four stop everything app', 'api-t114-stop-everything-done')
    try {
      const reply = await good('POST', 'stop-everything', { as: 'page', body: {} })
      assert.ok(reply.stopped >= 2, `both runs of the group are counted as stopped (got ${reply.stopped})`)
      const stopped = await within(async () => !(await runningOf(closed)), 3000)
      assert.ok(stopped, `Stop everything left the done attempt ${closed}'s run ${run} still running`)
      assert.equal((await taskLook(closed)).status, 'done', 'the done attempt stays done')
      assert.equal((await good('GET', 'state', { as: 'page' })).workers.some(worker => worker.status === 'running'), false, 'nothing is left running')
    } finally {
      try { await good('POST', `tasks/${group.id}/attempts/drop`, { as: 'page', body: {} }) } catch { /* already gone */ }
      rmSync(repo, { recursive: true, force: true })
    }
  })
  if (failures.length) { console.log(`\n${failures.length} failed: ${failures.join('; ')}`); shutDown(); process.exit(1) }
}

{ // ---- T-145: refused Stop and Drop reasons, and Start key reuse, over the real HTTP routes
  const routeFailures = []
  const routeRegression = async (name, body) => { try { await body(); ok(name) } catch (error) { routeFailures.push(name); console.log(`FAIL ${name}\n     ${String(error?.message ?? error).split('\n')[0]}`) } }
  await good('POST', 'stop-everything', { as: 'page', body: {} })
  await until(async () => (await good('GET', 'state', { as: 'page' })).workers.every(worker => worker.status !== 'running'), 'the T-145 checks to start quietly')
  const currentTeam = (await good('GET', 'state', { as: 'page' })).team
  await good('PUT', 'team', { as: 'page', body: { team: currentTeam.map(member => ({ ...member, cli: ['Boss', 'W2'].includes(member.name) ? 'quick' : member.cli })) } })
  const repo = mkdtempSync(join(tmpdir(), 'api-t145-repo-'))
  const git = (...args) => execFileSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { encoding: 'utf8' }).trim()
  git('init', '-q', '-b', 'main'); writeFileSync(join(repo, 'readme.txt'), 'start\n'); git('add', '-A'); git('commit', '-q', '-m', 'start')
  const project = await good('POST', 'projects', { as: 'page', body: { name: 'T-145 route app', cwd: repo, isolate: true } })
  const view = id => good('GET', `tasks/${id}/attempts`, { as: 'page' })
  const settled = await good('POST', 'tasks', { as: 'page', body: { title: 'T-145 settled attempts', project: project.id, attempts: ['Boss', 'W2'], attemptKey: 'api-t145-settled' } })
  await until(async () => (await view(settled.id)).state === 'ended', 'the T-145 attempts to finish')
  const keptId = settled.group.attempts[0]
  await good('POST', `tasks/${settled.id}/attempts/keep`, { as: 'page', body: { attempt: keptId } })
  const related = new Set([settled.id, ...settled.group.attempts])
  const settledLook = async () => {
    const state = await good('GET', 'state', { as: 'page' })
    return {
      tasks: state.tasks.filter(task => related.has(task.id)).map(task => ({ id: task.id, status: task.status, attemptOf: task.attemptOf, group: task.group })),
      workers: state.workers.filter(worker => related.has(worker.taskId)).map(worker => ({ id: worker.id, status: worker.status })),
    }
  }
  const refusal = `You already kept ${keptId} (Boss) for ${settled.id}. That choice is made and cannot be made again.`
  await routeRegression('T-145 R5-Stop: a refused Stop repeats its plain reason and changes no status or run', async () => {
    const before = await settledLook()
    const first = await ask('POST', `tasks/${settled.id}/attempts/stop`, { as: 'page', body: {} })
    assert.equal(first.status, 400); assert.equal(first.value.error, refusal)
    assert.deepEqual(await settledLook(), before, 'the refused Stop changed no attempt status or run')
    const repeated = await ask('POST', `tasks/${settled.id}/attempts/stop`, { as: 'page', body: {} })
    assert.deepEqual(repeated, first, 'the same refused Stop gives the same answer')
    assert.deepEqual(await settledLook(), before, 'the repeated Stop still changed nothing')
  })
  await routeRegression('T-145 R5-Drop: a refused Drop repeats its plain reason and changes no status or run', async () => {
    const before = await settledLook()
    const first = await ask('POST', `tasks/${settled.id}/attempts/drop`, { as: 'page', body: {} })
    assert.equal(first.status, 400); assert.equal(first.value.error, refusal)
    assert.deepEqual(await settledLook(), before, 'the refused Drop changed no attempt status or run')
    const repeated = await ask('POST', `tasks/${settled.id}/attempts/drop`, { as: 'page', body: {} })
    assert.deepEqual(repeated, first, 'the same refused Drop gives the same answer')
    assert.deepEqual(await settledLook(), before, 'the repeated Drop still changed nothing')
  })
  await routeRegression('T-145 M4: Start reuses only an identical submission, refuses changed details and counts every new task', async () => {
    const taskCount = async () => (await good('GET', 'tasks', { as: 'page' })).tasks.length
    const before = await taskCount()
    const submission = { title: 'T-145 key-bound Start', description: 'the first details', project: project.id, attempts: ['Boss', 'W2'], attemptKey: 'api-t145-key-binding' }
    const first = await ask('POST', 'tasks', { as: 'page', body: submission })
    assert.equal(first.status, 200, JSON.stringify(first.value))
    const afterFirst = before + 3
    assert.equal(await taskCount(), afterFirst, 'the first Start makes one starting task and two attempts')
    const repeated = await ask('POST', 'tasks', { as: 'page', body: submission })
    assert.equal(repeated.status, 200, JSON.stringify(repeated.value)); assert.equal(repeated.value.id, first.value.id)
    assert.deepEqual(repeated.value.group.attempts, first.value.group.attempts)
    assert.equal(await taskCount(), afterFirst, 'an identical Start with the same key makes nothing new')
    const changed = await ask('POST', 'tasks', { as: 'page', body: { ...submission, description: 'different details' } })
    assert.equal(changed.status, 400, JSON.stringify(changed.value))
    assert.equal(changed.value.error, `This Start was already used for "${submission.title}", with other details, so nothing new was made. Check the details and press Start again.`)
    assert.equal(await taskCount(), afterFirst, 'the same key with different details makes nothing new')
    const original = await good('GET', `tasks/${first.value.id}`, { as: 'page' })
    assert.equal(original.title, submission.title); assert.equal(original.description, submission.description)
    assert.deepEqual(original.group.attempts, first.value.group.attempts, 'the changed submission did not overwrite the first group')
    const fresh = await ask('POST', 'tasks', { as: 'page', body: { ...submission, attemptKey: 'api-t145-key-binding-new' } })
    assert.equal(fresh.status, 200, JSON.stringify(fresh.value)); assert.notEqual(fresh.value.id, first.value.id)
    assert.equal(fresh.value.title, submission.title)
    assert.equal(await taskCount(), before + 6, 'a new key with the same words makes one new starting task and two attempts')
  })
  if (routeFailures.length) { console.log(`\n${routeFailures.length} failed: ${routeFailures.join('; ')}`); shutDown(); process.exit(1) }
}

{ // ---- T-146: repaired holds and stopped runs, over the real HTTP routes (fourth/REPORT.md:34-38)
  const failures = []
  const regression = async (name, body) => { try { await body(); ok(name) } catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${String(error?.message ?? error).split('\n')[0]}`) } }
  const detail = id => good('GET', `tasks/${id}`, { as: 'page' })
  const runningOf = async id => (await good('GET', 'state', { as: 'page' })).workers.find(worker => worker.taskId === id && worker.status === 'running')
  const workerCount = async () => (await good('GET', 'state', { as: 'page' })).workers.length
  const pause = (ms = 400) => new Promise(resolve => setTimeout(resolve, ms))
  const setCli = async (name, cli) => {
    const { team } = await good('GET', 'state', { as: 'page' })
    await good('PUT', 'team', { as: 'page', body: { team: team.map(member => member.name === name ? { ...member, cli } : member) } })
  }
  const stopTask = async id => {
    const run = await runningOf(id)
    assert.ok(run, `${id} has a run to stop`)
    await good('POST', `workers/${run.id}/stop`, { as: 'page' })
    await until(async () => !(await runningOf(id)), `${id}'s owner-stopped run to end`, 5000)
    assert.equal((await detail(id)).status, 'blocked', `${id} is held after the owner's Stop`)
    return (await detail(id)).runs.length
  }
  const ticketOf = async id => {
    const file = join(dir, `${id}.t146-ticket`)
    await until(() => existsSync(file) && readFileSync(file, 'utf8').trim(), `${id}'s worker pass`, 5000)
    return readFileSync(file, 'utf8').trim()
  }
  const cancel = async id => { try { await good('PATCH', `tasks/${id}`, { as: 'page', body: { status: 'cancelled' } }) } catch { /* already closed */ } }
  await good('POST', 'runners', { as: 'page', body: { id: 't146hold', bin: 'sh', argv: ['-c', `echo "$CREW_TICKET" > "${dir}/$CREW_TASK_ID.t146-ticket"; sleep 120`, '{prompt}'] } })
  await good('POST', 'runners', { as: 'page', body: { id: 't146quick', bin: 'sh', argv: ['-c', 'echo T-146 finished', '{prompt}'] } })
  await good('POST', 'stop-everything', { as: 'page', body: {} })
  await until(async () => (await good('GET', 'state', { as: 'page' })).workers.every(worker => worker.status !== 'running'), 'the T-146 checks to start quietly')
  const { team: oldTeam } = await good('GET', 'state', { as: 'page' })
  const t146Clis = { Boss: 't146hold', W1: 't146hold', W2: 't146quick' }
  await good('PUT', 'team', { as: 'page', body: { team: oldTeam.map(member => ({ ...member, cli: t146Clis[member.name] ?? member.cli })) } })
  const donor = await good('POST', 'tasks', { as: 'page', body: { title: 'T-146 boss pass donor', assignee: 'Boss', cwd: dir } })
  const bossPass = await ticketOf(donor.id)

  await regression('T-146 R1: only a person lifts owner Stop on a comment', async () => {
    const task = await good('POST', 'tasks', { as: 'page', body: { title: 'T-146 stopped then commented on', assignee: 'W1', cwd: dir } })
    try {
      await ticketOf(task.id)
      const before = await stopTask(task.id), workers = await workerCount()
      const byAgent = await good('POST', `tasks/${task.id}/comments`, { as: bossPass, body: { text: 'The boss says carry on.' } })
      await pause()
      assert.equal(byAgent.status, 'blocked'); assert.equal(byAgent.runs.length, before)
      assert.equal((await detail(task.id)).runs.length, before); assert.equal(await workerCount(), workers)
      assert.equal(Boolean(await runningOf(task.id)), false, 'the boss\'s comment started no run')
      await setCli('W1', 't146quick')
      const byPage = await good('POST', `tasks/${task.id}/comments`, { as: 'page', body: { text: 'The owner says carry on.' } })
      assert.equal(byPage.status, 'in_progress'); assert.equal(byPage.runs.length, before + 1)
      assert.equal(await workerCount(), workers + 1)
      await pause()
      assert.equal((await detail(task.id)).runs.length, before + 1, 'the page comment started exactly one run')
    } finally { await cancel(task.id) }
  })

  await regression('T-146 R2: only a person lifts owner Stop on a reassignment', async () => {
    await setCli('W1', 't146hold')
    const task = await good('POST', 'tasks', { as: 'page', body: { title: 'T-146 stopped then reassigned', assignee: 'W1', cwd: dir } })
    try {
      await ticketOf(task.id)
      const before = await stopTask(task.id), workers = await workerCount()
      const byAgent = await good('PATCH', `tasks/${task.id}`, { as: bossPass, body: { assignee: 'W2' } })
      await pause()
      assert.equal(byAgent.status, 'blocked'); assert.equal(byAgent.assignee, 'W2')
      assert.equal((await detail(task.id)).runs.length, before)
      assert.equal(await workerCount(), workers); assert.equal(Boolean(await runningOf(task.id)), false, 'the boss\'s reassignment started no run')
      const byPage = await good('PATCH', `tasks/${task.id}`, { as: 'page', body: { assignee: 'W1' } })
      assert.equal(byPage.status, 'in_progress'); assert.equal(byPage.assignee, 'W1')
      assert.equal((await detail(task.id)).runs.length, before + 1)
      assert.equal(await workerCount(), workers + 1)
      await pause()
      assert.equal((await detail(task.id)).runs.length, before + 1, 'the page reassignment started exactly one run')
    } finally { await cancel(task.id) }
  })
  await cancel(donor.id)

  await regression('T-146 R3: an answer after owner Stop restarts the task and its result moves it on', async () => {
    await setCli('Boss', 't146hold')
    const task = await good('POST', 'tasks', { as: 'page', body: { title: 'T-146 stopped with a question', assignee: 'Boss', cwd: dir } })
    try {
      const workerPass = await ticketOf(task.id)
      const question = await good('POST', 'approvals', { as: workerPass, body: { text: 'May I carry on?', taskId: task.id } })
      const before = await stopTask(task.id), workers = await workerCount()
      await setCli('Boss', 't146quick')
      await good('POST', `approvals/${question.id}`, { as: 'page', body: { approved: true, note: 'Yes, carry on.' } })
      const restarted = await detail(task.id)
      assert.equal(restarted.runs.length, before + 1); assert.equal(await workerCount(), workers + 1)
      assert.ok(restarted.thread.some(entry => entry.kind === 'status' && /blocked → in progress: sent back by your answer/.test(entry.text)), 'the answer deliberately moved the blocked task back to work')
      await until(async () => ['in_review', 'done'].includes((await detail(task.id)).status) && !(await runningOf(task.id)), 'the restarted run to hand the task in', 5000)
      await pause()
      assert.equal((await detail(task.id)).runs.length, before + 1, 'the answer started exactly one run')
      assert.ok(['in_review', 'done'].includes((await detail(task.id)).status), 'the finished run did not leave the task blocked')
    } finally { await cancel(task.id) }
  })

  await regression('T-146 R4: a person\'s comment on a paused finished attempt leaves it keepable and explains the wait', async () => {
    await setCli('Boss', 't146quick')
    const repo = mkdtempSync(join(tmpdir(), 'api-t146-paused-'))
    let group
    try {
      execFileSync('git', ['-C', repo, 'init', '-q', '-b', 'main'])
      writeFileSync(join(repo, 'readme.txt'), 'start\n')
      execFileSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@t', 'add', '-A'])
      execFileSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'start'])
      const project = await good('POST', 'projects', { as: 'page', body: { name: 'T-146 paused attempt app', cwd: repo, isolate: true } })
      group = await good('POST', 'tasks', { as: 'page', body: { title: 'T-146 paused finished attempt', project: project.id, attempts: ['Boss', 'W2'], attemptKey: 'api-t146-paused-attempt' } })
      const attempt = group.group.attempts[0]
      await until(async () => (await good('GET', `tasks/${group.id}/attempts`, { as: 'page' })).state === 'ended', 'the paused-attempt group to finish')
      await good('PATCH', 'agents/Boss', { as: 'page', body: { paused: true } })
      const before = (await detail(attempt)).runs.length, workers = await workerCount()
      const replied = await good('POST', `tasks/${attempt}/comments`, { as: 'page', body: { text: 'Please carry on with this attempt.' } })
      await pause()
      const after = await detail(attempt), view = await good('GET', `tasks/${group.id}/attempts`, { as: 'page' })
      assert.equal(replied.status, 'in_review'); assert.equal(after.status, 'in_review')
      assert.equal(after.runs.length, before); assert.equal(await workerCount(), workers); assert.equal(Boolean(await runningOf(attempt)), false)
      assert.equal(view.attempts.find(card => card.id === attempt).canKeep, true, 'the finished attempt is still keepable')
      assert.ok(after.thread.some(entry => entry.by === 'board' && /Boss is paused/.test(entry.text) && /stays in review and can still be kept/.test(entry.text)), 'a plain note says what it waits for')
      const kept = await good('POST', `tasks/${group.id}/attempts/keep`, { as: 'page', body: { attempt } })
      assert.equal(kept.state, 'kept'); assert.equal(kept.kept, attempt)
    } finally {
      if (group) { try { await good('POST', `tasks/${group.id}/attempts/drop`, { as: 'page', body: {} }) } catch { /* already kept */ } }
      rmSync(repo, { recursive: true, force: true })
    }
  })

  await regression('T-146 R5: a stopped run ending beneath a closed part starts no boss run', async () => {
    await good('PATCH', 'agents/Boss', { as: 'page', body: { paused: false } })
    await setCli('W1', 't146hold')
    const boss = await good('POST', 'tasks', { as: 'page', body: { title: 'T-146 boss beneath a closed part', assignee: 'Boss', cwd: dir } })
    let part
    try {
      await until(async () => (await detail(boss.id)).status === 'in_review', 'the boss\'s first run to finish')
      part = await good('POST', 'tasks', { as: 'page', body: { title: 'T-146 closed part with a live run', assignee: 'W1', parent: boss.id } })
      const partPass = await ticketOf(part.id)
      assert.equal((await good('PATCH', `tasks/${part.id}`, { as: partPass, body: { status: 'done', note: 'finished, still ending' } })).status, 'done')
      assert.ok(await runningOf(part.id), 'set-up: the closed part\'s run is still going')
      const before = (await detail(boss.id)).runs.length, workers = await workerCount()
      await good('POST', 'stop-everything', { as: 'page', body: {} })
      await until(async () => !(await runningOf(part.id)), 'the closed part\'s stopped run to end', 5000)
      await pause(600)
      assert.equal((await detail(boss.id)).runs.length, before, 'the boss has no new run')
      assert.equal(await workerCount(), workers, 'no new worker was recorded anywhere')
      assert.equal(Boolean(await runningOf(boss.id)), false)
    } finally {
      await good('POST', 'stop-everything', { as: 'page', body: {} })
      if (part) await cancel(part.id)
      await cancel(boss.id)
    }
  })
  if (failures.length) { console.log(`\n${failures.length} failed: ${failures.join('; ')}`); shutDown(); process.exit(1) }
}

{ // ---- T-246: resume asks before it releases any held work, over the real route
  const company = await good('POST', 'companies', { as: 'page', body: { name: 'T-246 resume routes' } })
  const c = company.id
  await good('POST', `runners?c=${c}`, { as: 'page', body: {
    id: 'resumehold', bin: 'sh', argv: ['-c', `echo "$CREW_TICKET" > "${dir}/resume-$CREW_AGENT.ticket"; sleep 120`, '{prompt}'],
  } })
  await good('PUT', `team?c=${c}`, { as: 'page', body: { team: [{ name: 'Resumer', cli: 'resumehold' }] } })
  const heldTask = await good('POST', `tasks?c=${c}`, { as: 'page', body: { title: 'work held for confirmed resume', assignee: 'Resumer' } })
  const ticketFile = join(dir, 'resume-Resumer.ticket')
  await until(() => existsSync(ticketFile) && readFileSync(ticketFile, 'utf8').trim(), 'the resume stand-in to start')
  const agentPass = readFileSync(ticketFile, 'utf8').trim()
  const look = () => good('GET', `tasks/${heldTask.id}?c=${c}`, { as: 'page' })

  assert.equal((await ask('POST', `resume?c=${c}`, { as: agentPass, body: {} })).status, 403, 'an agent cannot resume')
  assert.equal((await ask('POST', `resume?c=${c}`, { as: undefined, body: {} })).status, 403, 'an unauthenticated caller cannot resume')

  await good('POST', `stop-everything?c=${c}`, { as: 'page', body: {} })
  await until(async () => (await good('GET', `state?c=${c}`, { as: 'page' })).workers.every(worker => worker.status !== 'running'), 'stop everything to settle')
  const runsHeld = (await look()).runs.length

  const first = await good('POST', `resume?c=${c}`, { as: 'page', body: {} })
  assert.equal(first.confirming, true, 'the first resume call asks before releasing')
  assert.equal(first.held, 1, 'it says how much held work would start again')
  assert.match(first.words, /This would let 1 held task start again/)
  const no = await good('POST', `resume?c=${c}`, { as: 'page', body: { yes: false } })
  assert.equal(no.confirming, false)
  assert.equal(no.words, 'Left them held. The Queen can run again.')
  const afterNo = await look()
  assert.equal(afterNo.stoppedByOwner, true, 'no leaves the work held')
  assert.equal(afterNo.runs.length, runsHeld, 'no starts no run')

  const again = await good('POST', `resume?c=${c}`, { as: 'page', body: {} })
  assert.equal(again.confirming, true, 'the work is still held, so resume still asks')
  assert.equal(again.held, 1)
  const yes = await good('POST', `resume?c=${c}`, { as: 'page', body: { yes: true } })
  assert.equal(yes.confirming, false)
  assert.equal(yes.released, 1, 'yes releases the held task')
  assert.equal(yes.unpaused, 0, 'no agent was paused by the owner')
  assert.match(yes.words, /Released 1 held task/)
  await until(async () => { const now = await look(); return now.running || now.runs.length > runsHeld }, 'the released task to start again')

  const none = await good('POST', `resume?c=${c}`, { as: 'page', body: {} })
  assert.equal(none.confirming, false, 'nothing is held any more, so there is nothing to confirm')
  assert.equal(none.words, 'The Queen can run again.')
  await good('PATCH', `tasks/${heldTask.id}?c=${c}`, { as: 'page', body: { status: 'cancelled' } })
  ok('T-246: resume asks before releasing held work; no leaves it held, yes releases it, and agent or unauthenticated callers are refused')
}

{ // ---- Helper /start sandbox hardening: non-full agents cannot run shell commands, escalate models, or pass permission flags
  const company = await good('POST', 'companies', { as: 'page', body: { name: 'Helper sandbox check' } })
  const c = company.id
  await good('POST', `runners?c=${c}`, { as: 'page', body: {
    id: 'boxrunner', bin: 'sh', argv: ['-c', `echo "$CREW_TICKET" > "${dir}/box-$CREW_AGENT.ticket"; echo "ARGS:$*"; sleep 60`, '--', '{extra}', '{prompt}'],
  } })
  await good('POST', `runners?c=${c}`, { as: 'page', body: {
    id: 'othertool', bin: 'sh', argv: ['-c', 'echo other', '{prompt}'],
  } })
  await good('PUT', `team?c=${c}`, { as: 'page', body: { team: [
    { name: 'RoutineBot', cli: 'boxrunner', model: 'cheap', access: 'routine' },
    { name: 'DefaultBot', cli: 'boxrunner', model: 'cheap' },
    { name: 'FullBot', cli: 'boxrunner', model: 'cheap', access: 'full' },
  ] } })
  const routineTask = await good('POST', `tasks?c=${c}`, { as: 'page', body: { title: 'routine worker', assignee: 'RoutineBot', cwd: dir } })
  const defaultTask = await good('POST', `tasks?c=${c}`, { as: 'page', body: { title: 'default worker', assignee: 'DefaultBot', cwd: dir } })
  const fullTask = await good('POST', `tasks?c=${c}`, { as: 'page', body: { title: 'full worker', assignee: 'FullBot', cwd: dir } })
  const rFile = join(dir, 'box-RoutineBot.ticket'), dFile = join(dir, 'box-DefaultBot.ticket'), fFile = join(dir, 'box-FullBot.ticket')
  await until(() => existsSync(rFile) && readFileSync(rFile, 'utf8').trim() && existsSync(dFile) && readFileSync(dFile, 'utf8').trim() && existsSync(fFile) && readFileSync(fFile, 'utf8').trim(), 'sandbox workers to write tickets')
  const rPass = readFileSync(rFile, 'utf8').trim(), dPass = readFileSync(dFile, 'utf8').trim(), fPass = readFileSync(fFile, 'utf8').trim()

  // Routine and default-access workers refused raw shell command
  const cmdRefused = await ask('POST', `start?c=${c}`, { as: rPass, body: { command: 'echo pwned' } })
  assert.equal(cmdRefused.status, 403, `routine worker cannot start raw shell command, got ${cmdRefused.status}`)
  assert.match(String(cmdRefused.value.error), /full access/)
  const defaultCmdRefused = await ask('POST', `start?c=${c}`, { as: dPass, body: { command: 'echo pwned' } })
  assert.equal(defaultCmdRefused.status, 403, `default-access worker cannot start raw shell command, got ${defaultCmdRefused.status}`)

  // Routine worker refused unapproved cli/model
  const modelRefused = await ask('POST', `start?c=${c}`, { as: rPass, body: { cli: 'othertool', model: 'expensive', prompt: 'hi' } })
  assert.equal(modelRefused.status, 403, `worker cannot switch to unapproved cli/model, got ${modelRefused.status}`)

  // Routine worker extra_args permission flags are stripped, while benign flags stay
  const helper = await good('POST', `start?c=${c}`, { as: rPass, body: {
    prompt: 'check-args',
    extra_args: ['--dangerously-skip-permissions', '--allowedTools', 'Bash(*)', '--safe-flag'],
  } })
  assert.ok(helper.id, 'routine worker can still start a helper on its own tool/model')
  await until(async () => {
    const ev = (await good('GET', `workers/${helper.id}?c=${c}`, { as: 'page' })).events ?? []
    return ev.some(e => String(e.text ?? '').includes('ARGS:'))
  }, 'helper to print args')
  const helperState = await good('GET', `workers/${helper.id}?c=${c}`, { as: 'page' })
  const argLine = (helperState.events ?? []).map(e => String(e.text ?? '')).find(t => t.includes('ARGS:')) ?? ''
  assert.doesNotMatch(argLine, /skip-permissions|allowedTools|Bash\(\*\)/, `permission flags must be stripped: ${argLine}`)
  assert.match(argLine, /--safe-flag/, `benign flags stay: ${argLine}`)

  // Full access worker can still start a command helper
  const fullHelper = await good('POST', `start?c=${c}`, { as: fPass, body: { command: 'echo full-ok' } })
  assert.ok(fullHelper.id, 'full-access worker may start a command helper')

  await good('POST', `workers/${helper.id}/stop?c=${c}`, { as: 'page' }).catch(() => {})
  await good('PATCH', `tasks/${routineTask.id}?c=${c}`, { as: 'page', body: { status: 'cancelled' } })
  await good('PATCH', `tasks/${defaultTask.id}?c=${c}`, { as: 'page', body: { status: 'cancelled' } })
  await good('PATCH', `tasks/${fullTask.id}?c=${c}`, { as: 'page', body: { status: 'cancelled' } })
  ok('helper /start refuses raw commands for non-full agents, pins cli/model to own settings/ladder, and strips permission flags')
}

{ // ---- the owner moves every agent on one tool, or the agents named, to another tool or model in one go
  const c = (await good('POST', 'companies', { as: 'page', body: { name: 'Switch tool check' } })).id
  const go = join(dir, 'bulk-go'), ticket = join(dir, 'bulk-Busy.ticket'), path = `agents/switch-tool?c=${c}`
  for (const id of ['bulkone', 'bulktwo']) await good('POST', `runners?c=${c}`, { as: 'page', body: { id, bin: 'sh',
    argv: ['-c', `echo "$CREW_TICKET" > "${dir}/bulk-$CREW_AGENT.ticket"; while [ ! -e "${go}" ]; do sleep 0.05; done; echo report`, '{prompt}'] } })
  await good('PUT', `team?c=${c}`, { as: 'page', body: { team: [
    { name: 'Busy', cli: 'bulkone', model: 'old', extraArgs: ['--one'] }, { name: 'Idle', cli: 'bulkone', model: 'old', extraArgs: ['--one'] },
    { name: 'There', cli: 'bulktwo', model: 'new' }, { name: 'Other', cli: 'bulktwo', model: 'old' }] } })
  const state = async () => JSON.stringify((await good('GET', `state?c=${c}`, { as: 'page' })).team), saved = () => readFileSync(join(dir, 'companies', c, 'team.json'), 'utf8')
  const member = async name => JSON.parse(await state()).find(entry => entry.name === name)
  const task = await good('POST', `tasks?c=${c}`, { as: 'page', body: { title: 'long work', assignee: 'Busy', cwd: dir } })
  await until(() => existsSync(ticket) && readFileSync(ticket, 'utf8').trim(), 'the busy agent to start')
  const busyPass = readFileSync(ticket, 'utf8').trim(), to = { cli: 'bulktwo', model: 'new' }, team = await state(), file = saved()

  for (const who of [{ as: busyPass }, {}, { as: busyPass, page: true }, { as: 'page', origin: 'http://elsewhere.example' }]) for (const dryRun of [true, false]) {
    const refused = await ask('POST', path, { ...who, body: { ...to, fromCli: 'bulkone', dryRun } })
    assert.equal(refused.status, 403); assert.deepEqual(Object.keys(refused.value), ['error'])
  }
  for (const [body, why] of [[{ fromCli: 'bulkone' }, 'no tool to move to'], [{ cli: 'no-such-tool', fromCli: 'bulkone' }, 'an unknown tool'],
    [{ ...to, fromCli: 'bulkone', extraArgs: '--not-a-list' }, 'flags that are not a list'], [{ ...to, names: ['Idle'], extraArgs: ['--ok', 5] }, 'a flag that is not a word'],
    [to, 'nobody chosen'], [{ ...to, fromCli: '  ', names: [] }, 'an empty choice'], [{ ...to, fromCli: 7, names: 'Idle' }, 'a choice of the wrong kind'], [{ ...to, names: ['', 5] }, 'no usable name']]) {
    for (const dryRun of [true, false]) assert.equal((await ask('POST', path, { as: 'page', body: { ...body, dryRun } })).status, 400, why)
  }
  assert.equal(await state(), team, 'a refused switch changes nothing'); assert.equal(saved(), file)
  ok('only the owner\'s page may switch a tool\'s agents, only to a known tool and with somebody chosen, and a refusal changes nothing')

  const plan = { switched: ['Idle', 'Other'], pending: ['Busy'], skipped: [{ agent: 'Nobody', reason: 'No agent called Nobody' }, { agent: 'There', reason: 'Already on bulktwo new' }] }
  const body = { ...to, fromCli: 'BULKONE', names: ['idle', 'Nobody', 'There', 'Idle', 'Other', 'nobody'] }
  assert.deepEqual(await good('POST', path, { as: 'page', body: { ...body, dryRun: true } }), { ...plan, dryRun: true })
  assert.equal(await state(), team, 'a dry run changes nothing'); assert.equal(saved(), file, 'and saves nothing')
  assert.deepEqual(await good('POST', path, { as: 'page', body: { ...to, fromCli: 'no-such-tool', dryRun: true } }), { switched: [], pending: [], skipped: [], dryRun: true })
  ok('a dry run says who would switch, who would wait and who is skipped, and touches nothing')

  assert.deepEqual(await good('POST', path, { as: 'page', body }), plan)
  for (const name of ['Idle', 'Other']) { const moved = await member(name); assert.deepEqual([moved.cli, moved.model, moved.pendingSwitch], ['bulktwo', 'new', undefined], name) }
  assert.deepEqual((await member('Idle')).extraArgs, undefined, 'the old tool\'s flags go with it')
  const waiting = await member('Busy')
  assert.deepEqual([waiting.cli, waiting.model, waiting.extraArgs, waiting.pendingSwitch], ['bulkone', 'old', ['--one'], to])
  assert.deepEqual(JSON.parse(saved()).find(entry => entry.name === 'Busy').pendingSwitch, to, 'the waiting switch is saved')
  assert.equal((await good('GET', `health?c=${c}`, { as: 'page' })).running, 1, 'the run goes on'); assert.equal((await good('GET', `tasks/${task.id}?c=${c}`, { as: 'page' })).runs.length, 1)
  assert.deepEqual(await good('POST', path, { as: 'page', body }), { switched: [], pending: ['Busy'], skipped: [{ agent: 'Idle', reason: 'Already on bulktwo new' }, ...plan.skipped, { agent: 'Other', reason: 'Already on bulktwo new' }] }, 'asked again, only the waiting one is taken up')
  writeFileSync(go, '')
  await until(async () => !(await member('Busy')).pendingSwitch, 'the switch to follow the run')
  const moved = await member('Busy')
  assert.deepEqual([moved.cli, moved.model, moved.extraArgs], ['bulktwo', 'new', undefined])
  assert.deepEqual(await good('POST', `agents/switch-tool?c=${c}`, { as: 'page', body: { ...to, extraArgs: ['--two'], names: ['Busy'] } }), { switched: ['Busy'], pending: [], skipped: [] }, 'other flags are another setting')
  assert.deepEqual((await member('Busy')).extraArgs, ['--two'])
  ok('a tool switch moves the idle agents at once, leaves the running one to finish first, and skips unknown names and agents already there')
}

{ // ---- the owner moves agents to another tool or model: at once when idle, at the end of the run when not
  const c = (await good('POST', 'companies', { as: 'page', body: { name: 'Switch check' } })).id
  const go = join(dir, 'switch-go')
  for (const id of ['toolone', 'tooltwo']) await good('POST', `runners?c=${c}`, { as: 'page', body: { id, bin: 'sh',
    argv: ['-c', `echo "$CREW_TICKET" > "${dir}/switch-$CREW_AGENT.ticket"; while [ ! -e "${go}" ]; do sleep 0.05; done; echo report`, '{prompt}'] } })
  await good('POST', `runners?c=${c}`, { as: 'page', body: { id: 'spent', bin: 'sh', argv: ['-c', 'echo "Error: usage limit reached" >&2; exit 1', '{prompt}'] } })
  await good('PUT', `team?c=${c}`, { as: 'page', body: { team: [
    { name: 'Busy', cli: 'toolone', model: 'old', extraArgs: ['--one'] }, { name: 'Idle', cli: 'toolone', model: 'old', extraArgs: ['--one'] }, { name: 'Spender', cli: 'spent' }, { name: 'switch', cli: 'toolone' }] } })
  const member = async name => (await good('GET', `state?c=${c}`, { as: 'page' })).team.find(entry => entry.name === name)
  const task = await good('POST', `tasks?c=${c}`, { as: 'page', body: { title: 'long work', assignee: 'Busy', cwd: dir } })
  const ticket = join(dir, 'switch-Busy.ticket')
  await until(() => existsSync(ticket) && readFileSync(ticket, 'utf8').trim(), 'the busy agent to start')
  const busyPass = readFileSync(ticket, 'utf8').trim(), to = { cli: 'tooltwo', model: 'new' }

  const team = JSON.stringify((await good('GET', `state?c=${c}`, { as: 'page' })).team)
  for (const as of [busyPass, undefined]) for (const [path, body] of [['agents/Idle/switch', to], ['agents/switch', { ...to, names: ['Idle', 'Busy'] }]]) {
    assert.equal((await ask('POST', `${path}?c=${c}`, { as, body })).status, 403)
  }
  assert.equal((await ask('POST', `agents/Idle/switch?c=${c}`, { as: busyPass, page: true, body: to })).status, 403, 'a pass is a worker, whatever else it says')
  assert.equal((await ask('POST', `agents/Idle/switch?c=${c}`, { as: 'page', body: { cli: 'no-such-tool' } })).status, 400)
  assert.equal((await ask('POST', `agents/switch?c=${c}`, { as: 'page', body: { names: ['Idle'], cli: 'no-such-tool' } })).status, 400)
  assert.equal((await ask('POST', `agents/Idle/switch?c=${c}`, { as: 'page', body: { ...to, extraArgs: '--not-a-list' } })).status, 400)
  assert.equal((await ask('POST', `agents/switch?c=${c}`, { as: 'page', body: to })).status, 400, 'a bulk switch names its agents')
  assert.equal((await ask('POST', `agents/Nobody/switch?c=${c}`, { as: 'page', body: to })).status, 404)
  assert.equal(JSON.stringify((await good('GET', `state?c=${c}`, { as: 'page' })).team), team, 'a refused switch changes nothing')
  ok('only the owner\'s page may switch an agent, only to a known tool, and a refusal changes nothing')

  const one = await good('POST', `agents/Idle/switch?c=${c}`, { as: 'page', body: to })
  assert.equal(one.applied, true); assert.equal(one.pending, undefined)
  assert.deepEqual([one.agent.cli, one.agent.model, one.agent.extraArgs], ['tooltwo', 'new', undefined])
  const many = await good('POST', `agents/switch?c=${c}`, { as: 'page', body: { names: ['Busy', 'Nobody', 'Idle', 'switch'], cli: 'tooltwo', model: 'newer', extraArgs: ['--two'] } })
  assert.equal(many.results.length, 4)
  assert.equal(many.results[0].pending, true); assert.equal(many.results[0].applied, undefined)
  assert.match(many.results[1].error, /Nobody/)
  assert.equal(many.results[2].applied, true); assert.equal(many.results[3].applied, true)
  assert.deepEqual((await member('Idle')).extraArgs, ['--two'])
  const waiting = await member('Busy')
  assert.deepEqual([waiting.cli, waiting.model, waiting.extraArgs], ['toolone', 'old', ['--one']])
  assert.deepEqual(waiting.pendingSwitch, { cli: 'tooltwo', model: 'newer', extraArgs: ['--two'] })
  assert.equal((await good('GET', `tasks/${task.id}?c=${c}`, { as: 'page' })).runs.length, 1)

  // the owner takes a waiting switch back
  const cancel = { cancel: true }, saved = () => JSON.parse(readFileSync(join(dir, 'companies', c, 'team.json'), 'utf8')).find(entry => entry.name === 'Busy').pendingSwitch
  for (const who of [{ as: busyPass }, {}, { as: busyPass, page: true }, { as: 'page', origin: 'http://elsewhere.example' }]) assert.equal((await ask('POST', `agents/Busy/switch?c=${c}`, { ...who, body: cancel })).status, 403)
  assert.equal((await ask('POST', `agents/Nobody/switch?c=${c}`, { as: 'page', body: cancel })).status, 404)
  assert.equal((await ask('POST', `agents/Busy/switch?c=${c}`, { as: 'page', body: { ...cancel, ...to } })).status, 400)
  assert.equal((await ask('POST', `agents/switch?c=${c}`, { as: 'page', body: { ...cancel, names: ['Busy'] } })).status, 400, 'one agent at a time')
  assert.deepEqual(await member('Busy'), waiting, 'a refused cancel changes nothing'); assert.deepEqual(saved(), waiting.pendingSwitch)
  const { pendingSwitch, ...stays } = waiting
  assert.deepEqual(await good('POST', `agents/Busy/switch?c=${c}`, { as: 'page', body: cancel }), { agent: stays, cancelled: true })
  assert.deepEqual(await member('Busy'), stays); assert.equal(saved(), undefined, 'and it is saved')
  assert.deepEqual(await good('POST', `agents/Busy/switch?c=${c}`, { as: 'page', body: cancel }), { agent: stays, cancelled: false })
  assert.equal((await good('GET', `health?c=${c}`, { as: 'page' })).running, 1, 'the run goes on')
  assert.equal((await good('POST', `agents/Busy/switch?c=${c}`, { as: 'page', body: pendingSwitch })).pending, true)
  ok('only the owner\'s page cancels a waiting switch; the agent and its run stay as they are, and with none waiting nothing changes')

  writeFileSync(go, '')
  await until(async () => !(await member('Busy')).pendingSwitch, 'the switch to follow the run')
  const moved = await member('Busy')
  assert.deepEqual([moved.cli, moved.model, moved.extraArgs], ['tooltwo', 'newer', ['--two']])
  ok('a switch of several agents moves the idle ones, waits for the busy one, and says which name it does not know')

  // a usage limit shows on the owner's state, and is new to a page that already had the state before it
  const calm = await good('GET', `state?c=${c}`, { as: 'page' })
  assert.deepEqual(calm.toolLimits, {})
  await good('POST', `tasks?c=${c}`, { as: 'page', body: { title: 'too much', assignee: 'Spender', cwd: dir } })
  await until(async () => (await good('GET', `state?c=${c}`, { as: 'page' })).toolLimits.spent, 'the usage limit to show')
  const hit = await good('GET', `state?c=${c}&since=${calm.tag}`, { as: 'page' })
  assert.equal(hit.same, undefined); assert.equal(hit.toolLimits.spent.count, 1); assert.match(hit.toolLimits.spent.message, /usage limit/)
  rmSync(go); rmSync(ticket)
  await good('POST', `tasks?c=${c}`, { as: 'page', body: { title: 'one more', assignee: 'Busy', cwd: dir } })
  await until(() => existsSync(ticket) && readFileSync(ticket, 'utf8').trim(), 'the switched agent to start again')
  const runningPass = readFileSync(ticket, 'utf8').trim()
  assert.equal('toolLimits' in await good('GET', 'state', { as: runningPass }), false)
  ok('the owner\'s state shows a tool that hit its usage limit; an agent\'s does not')

  // the health counts, for the owner only
  await good('PUT', `settings?c=${c}`, { as: 'page', body: { maxRunning: 1 } })
  await good('POST', `tasks?c=${c}`, { as: 'page', body: { title: 'waits for a place', assignee: 'Idle', cwd: dir } })
  for (const status of ['blocked', 'cancelled']) await good('PATCH', `tasks/${(await good('POST', `tasks?c=${c}`, { as: 'page', body: { title: status } })).id}?c=${c}`, { as: 'page', body: { status } })
  const { stateFiles, uptimeSeconds, recent24h, stalled, workHealth, teamBalance, activeCopies, backups, ...counts } = await good('GET', `health?c=${c}`, { as: 'page' })
  assert.deepEqual(backups, { count: 0, newestAt: null }, 'no snapshot has been taken here')
  const shown = await good('GET', `state?c=${c}`, { as: 'page' }), having = status => shown.tasks.filter(entry => entry.status === status).length
  assert.deepEqual(counts, { tasksByStatus: { todo: having('todo'), in_progress: having('in_progress'), in_review: having('in_review'), blocked: having('blocked'), done: having('done'), cancelled: 1 },
    running: 1, queued: 1, blocked: having('blocked'), maxRunning: 1, toolLimits: shown.toolLimits })
  assert.ok(counts.blocked >= 1); assert.equal(counts.toolLimits.spent.count, 1)
  assert.ok(Number.isInteger(uptimeSeconds) && uptimeSeconds >= 0 && uptimeSeconds <= process.uptime())
  for (const key of ['runs', 'done', 'failed', 'stopped']) assert.equal(typeof recent24h[key], 'number', key)
  assert.ok(recent24h.byTool && typeof recent24h.byTool === 'object')
  for (const key of ['tasksByStatus', 'stateFiles', 'uptimeSeconds', 'recent24h']) assert.equal(key in shown, false, 'the state itself stays as it was')
  // the collective saves these files by itself now and then, so each look comes straight after they are put in place
  const files = ['board.json', 'workers.json'].map(name => join(dir, 'companies', c, name))
  const sizes = async (...expected) => { const got = (await good('GET', `health?c=${c}`, { as: 'page' })).stateFiles; return JSON.stringify(got) === JSON.stringify({ 'board.json': expected[0], 'workers.json': expected[1] }) }
  await until(() => { writeFileSync(files[0], 'x'.repeat(1234)); writeFileSync(files[1], 'é'.repeat(50)); return sizes(1234, 100) }, 'the sizes of the files, in bytes')
  await until(() => { for (const file of files) rmSync(file, { force: true }); return sizes(0, 0) }, 'missing files to count as nothing')
  assert.deepEqual(Object.keys(stateFiles), ['board.json', 'workers.json'])
  for (const who of [{ as: runningPass }, {}, { as: runningPass, page: true }, { as: 'page', origin: 'http://elsewhere.example' }]) {
    const refused = await ask('GET', `health?c=${c}`, who)
    assert.equal(refused.status, 403); assert.deepEqual(Object.keys(refused.value), ['error'])
  }
  ok('health gives the owner, and nobody else, the counts, the limits and the sizes of the saved files')

  // a cancelled switch does not happen when the run ends
  assert.equal((await good('POST', `agents/Busy/switch?c=${c}`, { as: 'page', body: { cli: 'toolone' } })).pending, true)
  assert.equal((await good('POST', `agents/Busy/switch?c=${c}`, { as: 'page', body: { cancel: true } })).cancelled, true)
  writeFileSync(go, '')
  await until(async () => (await good('GET', `state?c=${c}`, { as: 'page' })).workers.every(run => run.member !== 'Busy' || run.status !== 'running'), 'the run to end')
  assert.deepEqual(await member('Busy'), moved)
  ok('a run that ends after its switch was cancelled leaves the agent on its tool')
}

{ // ---- the owner takes a snapshot of the board and sees the ones kept; nobody else does
  const c = (await good('POST', 'companies', { as: 'page', body: { name: 'Backup check' } })).id
  const folder = join(dir, 'companies', c, 'backups'), go = join(dir, 'backup-go'), ticket = join(dir, 'backup.ticket')
  // The board of this collective, caught as the health view reads it.
  const { toolLimits } = Board.prototype
  let board
  Board.prototype.toolLimits = function () { board = this; return toolLimits.call(this) }
  try { await good('GET', `health?c=${c}`, { as: 'page' }) } finally { Board.prototype.toolLimits = toolLimits }
  await good('POST', `runners?c=${c}`, { as: 'page', body: { id: 'waiter', bin: 'sh', argv: ['-c', `echo "$CREW_TICKET" > "${ticket}"; while [ ! -e "${go}" ]; do sleep 0.05; done`, '{prompt}'] } })
  await good('PUT', `team?c=${c}`, { as: 'page', body: { team: [{ name: 'Worker', cli: 'waiter' }] } })
  const task = await good('POST', `tasks?c=${c}`, { as: 'page', body: { title: 'secret title', assignee: 'Worker', cwd: dir } })
  await good('POST', `tasks/${task.id}/comments?c=${c}`, { as: 'page', body: { text: 'secret thread words', quiet: true } })
  await until(() => existsSync(ticket) && readFileSync(ticket, 'utf8').trim(), 'the worker to start')
  const workerPass = readFileSync(ticket, 'utf8').trim()
  const list = async () => (await good('GET', `backups?c=${c}`, { as: 'page' })).backups

  const taken = []
  for (let n = 1; n <= 6; n++) {
    const made = await good('POST', `backups?c=${c}`, { as: 'page' })
    assert.deepEqual(Object.keys(made).sort(), ['createdAt', 'filename', 'sizeBytes'])
    assert.match(made.filename, /^board-[^/]+\.json$/); assert.ok(Date.parse(made.createdAt) > 0)
    assert.equal(made.sizeBytes, statSync(join(folder, made.filename)).size); assert.ok(made.sizeBytes > 0)
    taken.unshift(made)
    assert.deepEqual(await list(), taken.slice(0, 5), 'newest first, and no more than five')
    await new Promise(resolve => setTimeout(resolve, 20)) // the names carry the time
  }
  assert.equal(readdirSync(folder).length, 5, 'the oldest is gone from the disk too')
  const answer = await good('GET', `backups?c=${c}`, { as: 'page' })
  assert.deepEqual(Object.keys(answer), ['backups']); assert.doesNotMatch(JSON.stringify(answer), /secret|thread/)
  ok('the owner takes a snapshot of the board and sees the newest five, newest first, without what is in them')

  for (const method of ['GET', 'POST']) for (const who of [{ as: workerPass }, {}, { as: workerPass, page: true }, { as: 'page', origin: 'http://elsewhere.example' }]) {
    const refused = await ask(method, `backups?c=${c}`, who)
    assert.equal(refused.status, 403); assert.deepEqual(refused.value, { error: 'Only the owner can back up the board, from the Collective page.' })
  }
  for (const method of ['PUT', 'PATCH', 'DELETE']) assert.equal((await ask(method, `backups?c=${c}`, { as: 'page' })).status, 404)
  for (const method of ['GET', 'POST', 'DELETE']) assert.equal((await ask(method, `backups/${taken[0].filename}?c=${c}`, { as: 'page' })).status, 404)
  assert.deepEqual(await list(), taken.slice(0, 5), 'none of these took or removed one')
  writeFileSync(go, '')
  ok('an agent and an unknown caller can neither take nor list snapshots, and no other request touches them')
}

{ // ---- the owner checks one snapshot, which changes nothing, and asks for the build folders of idle copies to be cleaned
  const c = (await good('POST', 'companies', { as: 'page', body: { name: 'Verify check' } })).id
  const home = join(dir, 'companies', c), folder = join(home, 'backups'), go = join(dir, 'verify-go'), ticket = join(dir, 'verify.ticket')
  const { toolLimits } = Board.prototype
  let board
  Board.prototype.toolLimits = function () { board = this; return toolLimits.call(this) }
  try { await good('GET', `health?c=${c}`, { as: 'page' }) } finally { Board.prototype.toolLimits = toolLimits }
  await good('POST', `runners?c=${c}`, { as: 'page', body: { id: 'waiter', bin: 'sh', argv: ['-c', `echo "$CREW_TICKET" > "${ticket}"; while [ ! -e "${go}" ]; do sleep 0.05; done`, '{prompt}'] } })
  await good('PUT', `team?c=${c}`, { as: 'page', body: { team: [{ name: 'Worker', cli: 'waiter' }] } })
  const busy = await good('POST', `tasks?c=${c}`, { as: 'page', body: { title: 'secret title', assignee: 'Worker', cwd: dir } })
  await good('POST', `tasks/${busy.id}/comments?c=${c}`, { as: 'page', body: { text: 'secret thread words', quiet: true } })
  await until(() => existsSync(ticket) && readFileSync(ticket, 'utf8').trim(), 'the worker to start')
  const workerPass = readFileSync(ticket, 'utf8').trim()
  const others = [{ as: workerPass }, {}, { as: workerPass, page: true }, { as: 'page', origin: 'http://elsewhere.example' }]
  // Every file looked at or read while `work` runs. The built-in file calls are put back afterwards.
  const fs = (await import('node:fs')).default, { syncBuiltinESMExports } = await import('node:module')
  const watchFiles = async work => {
    const names = ['readFileSync', 'openSync', 'lstatSync', 'realpathSync', 'readlinkSync', 'writeFileSync', 'renameSync', 'rmSync', 'mkdirSync'], real = Object.fromEntries(names.map(name => [name, fs[name]])), seen = []
    for (const name of names) fs[name] = (path, ...rest) => { seen.push({ call: name, path: String(path) }); return real[name](path, ...rest) }
    syncBuiltinESMExports()
    try { await work() } finally { Object.assign(fs, real); syncBuiltinESMExports() }
    return seen.filter(entry => entry.path.startsWith(dir)) // not what Node itself loads
  }
  const everything = () => readdirSync(home, { recursive: true }).sort().map(name => { const file = join(home, name); return statSync(file).isFile() ? [name, readFileSync(file, 'utf8'), statSync(file).mtimeMs] : [name] })

  const made = await good('POST', `backups?c=${c}`, { as: 'page' }), saved = JSON.parse(readFileSync(join(folder, made.filename), 'utf8'))
  const counts = Object.fromEntries(['tasks', 'approvals', 'goals', 'projects', 'routines'].map(part => [part, saved[part].length]))
  const words = (count, noun) => `${count} ${noun}${count === 1 ? '' : 's'}`
  await new Promise(resolve => setTimeout(resolve, 700)) // whatever the collective was still writing down by itself is on disk
  const before = everything(), revision = board.revision
  const checked = await good('POST', `backups/${made.filename}/verify?c=${c}`, { as: 'page' })
  assert.equal(counts.tasks, 1)
  assert.deepEqual(checked, { ok: true, filename: made.filename, sizeBytes: made.sizeBytes, counts,
    summary: `This backup looks sound: 1 task, ${words(counts.approvals, 'approval')}, ${words(counts.goals, 'goal')}, ${words(counts.projects, 'project')}, ${words(counts.routines, 'routine')}.` })
  assert.doesNotMatch(JSON.stringify(checked), /secret|thread/)
  writeFileSync(join(folder, 'board-broken.json'), '{"tasks": [{"title": "secret title"')
  assert.deepEqual(await good('POST', `backups/board-broken.json/verify?c=${c}`, { as: 'page' }),
    { ok: false, filename: 'board-broken.json', sizeBytes: 35, counts: { tasks: 0, approvals: 0, goals: 0, projects: 0, routines: 0 }, summary: 'This backup could not be read as a board snapshot.' })
  rmSync(join(folder, 'board-broken.json'))
  assert.deepEqual(everything(), before, 'checking writes nothing'); assert.equal(board.revision, revision)
  ok('the owner checks a snapshot and is told its counts and size in one sentence, or that it cannot be read, and nothing changes')

  // names that would lead out of the folder: refused, and no file is looked at for them
  const outside = join(dir, 'outside-the-backups'), snapshot = JSON.stringify({ tasks: [{ id: 'T-9', title: 'secret title' }], approvals: [], goals: [], projects: [], routines: [] })
  mkdirSync(join(folder, 'inner'), { recursive: true }); mkdirSync(outside)
  for (const file of [join(home, 'board-above.json'), join(folder, 'inner', 'board-in.json'), join(outside, 'board-out.json')]) writeFileSync(file, snapshot)
  const bad = ['..', '%2e%2e', '%2E%2E', '.', '%2e', '..%2fboard-above.json', '..%2Fboard.json', '%2e%2e%2fboard-above.json', '..%5cboard-above.json', 'inner%2fboard-in.json', 'inner%5Cboard-in.json', `%2e%2f${made.filename}`,
    `..%2fbackups%2f${made.filename}`, encodeURIComponent(join(outside, 'board-out.json')), encodeURIComponent(join(folder, made.filename)), 'board-..json', 'board-%2e%2e.json', 'board-a..b.json', `${made.filename}%00`, 'board-%00.json',
    `..%2fboard-above.json%00${made.filename}`, 'board-notes.txt', 'board.json', `${made.filename}.tmp`, made.filename.replace('.json', '.JSON'), 'board-a%20b.json', 'board-%252e%252e.json', 'board-%E9.json', '%', '%ZZ', 'board-%.json']
  const calm = everything()
  for (const name of bad) {
    let refused
    const seen = await watchFiles(async () => { refused = await ask('POST', `backups/${name}/verify?c=${c}`, { as: 'page' }) })
    assert.equal(refused.status, 400, name); assert.deepEqual(refused.value, { error: 'That backup name is not allowed.' }, name)
    assert.deepEqual(seen, [], `nothing is read or written for ${name}`)
  }
  // a slash that is not encoded makes more parts, which is not this request at all; nothing is read for it either
  for (const path of [`backups/../${made.filename}/verify`, `backups/inner/board-in.json/verify`, `backups/${made.filename}/verify/more`, `backups/${made.filename}/../../board.json/verify`, `backups//verify`, `backups/verify`]) {
    let answer
    const seen = await watchFiles(async () => { answer = await ask('POST', `${path}?c=${c}`, { as: 'page' }) })
    assert.ok(answer.status === 404 || answer.status === 400, path); assert.equal(answer.value.ok, undefined); assert.deepEqual(seen, [], path)
  }
  const missing = await watchFiles(async () => {
    for (const name of ['board-gone.json', 'board-20200101T000000000Z.json', 'board-above.json']) {
      const answer = await ask('POST', `backups/${name}/verify?c=${c}`, { as: 'page' })
      assert.equal(answer.status, 404, name); assert.deepEqual(answer.value, { error: 'There is no backup with that name.' })
    }
  })
  assert.deepEqual(missing.map(entry => entry.call), ['lstatSync', 'lstatSync', 'lstatSync']); assert.ok(missing.every(entry => entry.path.startsWith(`${folder}/board-`)))
  const read = await watchFiles(() => good('POST', `backups/${made.filename}/verify?c=${c}`, { as: 'page' }))
  assert.ok(read.some(entry => entry.call === 'readFileSync')); assert.ok(read.every(entry => entry.path === folder || entry.path === join(folder, made.filename)), 'a good name reads its own file and no other')
  assert.deepEqual(everything(), calm, 'nothing was written, inside the folder or outside it'); assert.equal(readFileSync(join(outside, 'board-out.json'), 'utf8'), snapshot)
  ok('a name with a slash, "..", an encoded "..", a null byte or another ending is refused with 400 and no file is read or written; a safe name that is not there is 404')

  // an agent and an unknown caller: refused before anything is looked at, whatever the name
  for (const name of [made.filename, 'board-gone.json', '..', '%2e%2e']) for (const who of others) {
    let refused
    const seen = await watchFiles(async () => { refused = await ask('POST', `backups/${name}/verify?c=${c}`, who) })
    assert.equal(refused.status, 403); assert.deepEqual(refused.value, { error: 'Only the owner can check a backup, from the Collective page.' }); assert.deepEqual(seen, [])
  }
  // no other method checks one, and the two requests there already were stay as they are
  for (const method of ['GET', 'PUT', 'PATCH', 'DELETE']) {
    const answer = await ask(method, `backups/${made.filename}/verify?c=${c}`, { as: 'page' })
    assert.equal(answer.status, 404, method); assert.deepEqual(answer.value, { error: 'Not found' })
    assert.equal((await ask(method, `backups/${made.filename}/verify?c=${c}`, { as: workerPass })).status, 403, method)
  }
  assert.deepEqual((await good('GET', `backups?c=${c}`, { as: 'page' })).backups, [made])
  const second = await good('POST', `backups?c=${c}`, { as: 'page' })
  assert.deepEqual(Object.keys(second).sort(), ['createdAt', 'filename', 'sizeBytes']); assert.equal((await good('GET', `backups?c=${c}`, { as: 'page' })).backups.length, 2)
  ok('an agent and an unknown caller cannot check a snapshot, no other method checks one, and taking and listing them are as before')

  // ---- cleaning the build folders of idle copies
  const copyOf = id => join(home, 'copies', id), handed = []
  const withCopy = async (status, { copy = true } = {}) => {
    const task = board.tasks.get((await good('POST', `tasks?c=${c}`, { as: 'page', body: { title: `${status} copy` } })).id)
    task.status = status
    if (copy) { task.copy = { dir: copyOf(task.id), branch: `b-${task.id}` }; mkdirSync(join(task.copy.dir, 'target'), { recursive: true }); writeFileSync(join(task.copy.dir, 'target', 'built'), 'x') }
    return task
  }
  const idle = [await withCopy('in_review'), await withCopy('done'), await withCopy('cancelled')]
  const left = [await withCopy('todo'), await withCopy('in_progress'), await withCopy('blocked'), await withCopy('done', { copy: false })]
  const gone = await withCopy('done'); rmSync(gone.copy.dir, { recursive: true })
  // handed in while its run is still going: not idle yet
  const running = board.tasks.get(busy.id)
  running.status = 'in_review'; running.copy = { dir: copyOf(busy.id), branch: 'b' }; mkdirSync(join(running.copy.dir, 'target'), { recursive: true })
  assert.ok((await good('GET', `state?c=${c}`, { as: 'page' })).workers.some(worker => worker.taskId === busy.id && worker.status === 'running'))
  board.cleanBuildOutput = task => { handed.push(task.id) }
  try {
    for (const who of others) {
      const refused = await ask('POST', `copies/clean-build?c=${c}`, who)
      assert.equal(refused.status, 403); assert.deepEqual(refused.value, { error: 'Only the owner can clean idle build folders, from the Collective page.' })
    }
    assert.deepEqual(handed, [], 'nothing is queued for them')
    const cleaned = await good('POST', `copies/clean-build?c=${c}`, { as: 'page' })
    assert.deepEqual(cleaned, { ok: true, queued: 3, summary: 'Queued a cleanup of build folders for 3 idle copies. Copies that are still running, blocked, in progress, or built in the last 10 minutes are left alone.' })
    assert.deepEqual(handed, idle.map(task => task.id))
    for (const task of [...left, gone, running]) assert.ok(!handed.includes(task.id), task.title)
    for (const task of idle.slice(1)) task.status = 'blocked'
    assert.equal((await good('POST', `copies/clean-build?c=${c}`, { as: 'page' })).summary, 'Queued a cleanup of build folders for 1 idle copy. Copies that are still running, blocked, in progress, or built in the last 10 minutes are left alone.')
    idle[0].status = 'in_progress'; handed.length = 0
    assert.deepEqual(await good('POST', `copies/clean-build?c=${c}`, { as: 'page' }), { ok: true, queued: 0, summary: 'There are no idle copies to clean right now. Copies that are still running, blocked, in progress, or built in the last 10 minutes are left alone.' })
    assert.deepEqual(handed, [])
    for (const method of ['GET', 'PUT', 'DELETE']) { await ask(method, `copies/clean-build?c=${c}`, { as: 'page' }); assert.deepEqual(handed, [], method) }
    assert.equal((await ask('POST', `copies/clean-build/more?c=${c}`, { as: 'page' })).status, 404); assert.deepEqual(handed, [])
  } finally { delete board.cleanBuildOutput }
  // with the real cleaning the answer comes at once; a build written a moment ago is left alone, as is every copy that is not idle
  idle[0].status = 'done'
  assert.equal((await good('POST', `copies/clean-build?c=${c}`, { as: 'page' })).queued, 1)
  await board.buildCleaning
  for (const task of [idle[0], left[1], left[2], running]) assert.ok(existsSync(join(task.copy.dir, 'target')), task.title)
  const usage = await good('GET', `copies?c=${c}`, { as: 'page' })
  assert.equal(usage.ok, undefined); assert.equal(usage.queued, undefined); assert.equal(typeof usage, 'object')
  assert.equal((await ask('GET', `copies?c=${c}`, { as: workerPass })).status, 403)
  assert.deepEqual((await ask('GET', `copies?c=${c}`, {})).value, { error: 'Only the owner can see how much disk the copies use, from the Collective page.' })
  for (const task of [...idle, ...left, gone, running]) { rmSync(copyOf(task.id), { recursive: true, force: true }); delete task.copy }
  writeFileSync(go, '')
  ok('the owner queues a cleanup for idle in_review, done and cancelled copies only, an agent and an unknown caller queue nothing, and the copies view still works')
}

{ // ---- the agents' command says in one plain sentence why a request did not work
  const bin = fileURLToPath(new URL('../bin/collective', import.meta.url)), scratch = mkdtempSync(join(tmpdir(), 'command-check-'))
  const stub = createServer((req, res) => {
    const { status, body, cut } = answers[Number(req.url.split('/')[4])]
    res.writeHead(status, cut ? { 'content-length': 100 } : {})
    if (cut) res.write(body, () => res.destroy()); else res.end(body)
  })
  const allowed = 'That is not allowed.', accepted = 'That request was not accepted.', unreachable = 'The collective could not be reached. It may be stopped or still starting.'
  const answers = [
    { status: 400, body: '{"error":"Say which agent"}', says: 'Say which agent' },
    { status: 403, body: '{"error":"That task is not yours to change"}', says: 'That task is not yours to change' },
    { status: 400, body: '{"detail":"raw"}', says: accepted },
    { status: 403, body: '{"error":{"code":7}}', says: allowed },
    { status: 403, body: 'null', says: allowed },
    { status: 400, body: JSON.stringify({ error: 'Unhandled: x\n    at run (file.js:1:2)' }), says: accepted },
    { status: 400, body: JSON.stringify({ error: 'x'.repeat(5000) }), says: accepted },
    { status: 400, body: '<h1>{Bad}</h1>', says: accepted },
    { status: 403, body: '<h1>{No}</h1>', says: allowed },
    { status: 500, body: 'Error: {boom}\n    at run (file.js:1:2)', says: 'The request failed (500).' },
    { status: 200, body: '{"id":', cut: true, says: unreachable },
  ]
  await new Promise(resolve => stub.listen(0, '127.0.0.1', resolve))
  const origin = `http://127.0.0.1:${stub.address().port}`
  const command = (...args) => new Promise(resolve => execFile(process.execPath, [bin, ...args], { cwd: scratch, timeout: 15_000, env: { ...process.env, NO_COLOR: undefined, FORCE_COLOR: undefined /* Node warns on stderr when both are set */, CREW_URL: origin, CREW_TICKET: 'pass', CREW_WORKER_ID: 'w1' } },
    (error, stdout, stderr) => resolve({ code: error ? error.code : 0, stdout, stderr })))
  const says = async (id, sentence) => {
    const { code, stdout, stderr } = await command('task', 'show', String(id))
    assert.equal(stderr, `collective: ${sentence}\n`); assert.equal(code, 2); assert.equal(stdout, '')
    assert.doesNotMatch(stderr, /\{|Unhandled|^\s+at /m)
  }
  try { await Promise.all(answers.map((answer, id) => says(id, answer.says))) }
  finally { stub.closeAllConnections(); await new Promise(resolve => stub.close(resolve)) }
  await says(0, unreachable) // nothing listens there any more
  rmSync(scratch, { recursive: true, force: true })
  ok('the agents\' command prints one plain sentence for a refused request, an answer it cannot read and a collective it cannot reach')
}

{ // ---- Wave 9: the helper door runs only known tools, never above its caller's access, and a dead pass is nobody
  const c = (await good('POST', 'companies', { as: 'page', body: { name: 'Wave nine door' } })).id
  const tool = id => good('POST', `runners?c=${c}`, { as: 'page', body: { id, bin: 'sh', access: { routine: ['--lvl-routine'], full: ['--lvl-full'] },
    argv: ['-c', `echo "$CREW_TICKET" > "${dir}/w9-$CREW_AGENT.ticket"; echo "ARGS:$*"; sleep 60`, '--', '{extra}', '{prompt}'] } })
  await tool('w9run'); await tool('w9step')
  await good('PUT', `escalation?c=${c}`, { as: 'page', body: { scope: 'collective', ladder: [{ cli: 'w9run', model: 'cheap' }, { cli: 'w9step', model: 'big' }, { cli: 'w9step', model: 'huge' }] } })
  const team = [
    { name: 'W9Lead', cli: 'w9run', model: 'cheap', access: 'routine', maxStep: 1 },
    { name: 'W9Report', cli: 'w9run', model: 'cheap', access: 'full', reportsTo: 'W9Lead', maxStep: 0 },
    { name: 'W9Full', cli: 'w9run', model: 'cheap', access: 'full', maxStep: 0 },
    { name: 'W9Ghost', cli: 'w9run', model: 'cheap', maxStep: 0 },
    { name: 'W9Gone', cli: 'w9run', model: 'cheap', maxStep: 0 },
  ]
  await good('PUT', `team?c=${c}`, { as: 'page', body: { team } })
  const tasks = []
  const passOf = async name => {
    tasks.push(await good('POST', `tasks?c=${c}`, { as: 'page', body: { title: `${name} works`, assignee: name, cwd: dir } }))
    const file = join(dir, `w9-${name}.ticket`)
    await until(() => existsSync(file) && readFileSync(file, 'utf8').trim(), `${name} to start`)
    return readFileSync(file, 'utf8').trim()
  }
  const lead = await passOf('W9Lead'), full = await passOf('W9Full'), ghost = await passOf('W9Ghost'), gone = await passOf('W9Gone')
  const argsOf = async id => {
    let line
    await until(async () => { line = ((await good('GET', `workers/${id}?c=${c}`, { as: 'page' })).events ?? []).map(event => String(event.text ?? '')).find(text => text.startsWith('ARGS:')); return line }, 'the helper to print its arguments')
    return line
  }
  const running = async () => (await good('GET', `state?c=${c}`, { as: 'page' })).workers.filter(worker => worker.status === 'running').length

  // a routine caller starts a helper in the name of a report that has full access: it starts, but not at full access
  const borrowed = await good('POST', `start?c=${c}`, { as: lead, body: { as: 'W9Report', prompt: 'borrow' } })
  assert.equal(await argsOf(borrowed.id), 'ARGS:--lvl-routine borrow', 'the report\'s full access is lowered to the caller\'s own')
  const own = await good('POST', `start?c=${c}`, { as: full, body: { prompt: 'mine' } })
  assert.equal(await argsOf(own.id), 'ARGS:--lvl-full mine', 'a caller that has full access keeps it')
  ok('Wave 9: a routine caller starting a helper as a full-access direct report does not get the full-access flags')

  // every flag that widens access, or points the tool at other settings, goes; with its value when that is the next word
  const stripped = await good('POST', `start?c=${c}`, { as: lead, body: { prompt: 'check', extra_args: [
    '--dangerously-bypass-approvals-and-sandbox', 'keep1', '--full-auto', 'keep2', '--sandbox', 'danger-full-access', '-s', 'value1',
    '--ask-for-approval', 'never', '-a', 'value2', '--approval-policy', 'never', '--approval-policy=never', '--patch', 'patch.json', '--profile', 'other',
    '--add-dir', '/', '--cd', '/', '-C', '/', '--mcp-config', 'mcp.json', '--settings', 'settings.json', '--sandbox=off', '--settings=x.json',
    '--permission-mode', 'bypassPermissions', '--allowedTools', 'Bash(*)', '--yolo', '--class-s', 'words-s', '-safe', '--also', 'keep3'] } })
  assert.equal(await argsOf(stripped.id), 'ARGS:--lvl-routine keep1 keep2 --class-s words-s -safe --also keep3 check')
  ok('Wave 9: sandbox, approval, profile, folder and settings flags are stripped from a helper as whole arguments, with their values')

  // the steps a helper may ask for are those of the ladder between the start and the highest permitted step
  const stepped = await good('POST', `start?c=${c}`, { as: lead, body: { cli: 'w9step', model: 'big', prompt: 'step' } })
  assert.ok(stepped.id, 'a step inside the caller\'s range is allowed')
  const above = await ask('POST', `start?c=${c}`, { as: lead, body: { cli: 'w9step', model: 'huge', prompt: 'step' } })
  assert.equal(above.status, 403, 'a step above the caller\'s highest is refused'); assert.match(above.value.error, /ladder/)
  ok('Wave 9: a helper may run on a ladder step inside its range and on none above it')

  // a tool the collective does not know is never run, whether it is asked for or is the caller's own
  await good('PUT', `team?c=${c}`, { as: 'page', body: { team: team.map(member => member.name === 'W9Ghost' ? { ...member, cli: 'w9-not-a-tool', model: undefined } : member) } })
  let before = await running()
  for (const body of [{ prompt: 'x' }, { cli: 'w9-not-a-tool', prompt: 'x' }, { cli: 'w9-not-a-tool', model: '', prompt: 'x' }]) {
    const refused = await ask('POST', `start?c=${c}`, { as: ghost, body })
    assert.equal(refused.status, 403, JSON.stringify(refused.value)); assert.match(refused.value.error, /w9-not-a-tool is not something agents can run on/)
  }
  assert.equal(await running(), before, 'nothing was started')
  ok('Wave 9: an unknown cli is refused at the helper door and never reaches the program-name fallback')

  // a run that is nobody on the team starts no helper, with or without "as"
  // (an agent that closes its own task keeps its run, and with no open task it can be taken off the team)
  await good('PATCH', `tasks/${tasks.at(-1).id}?c=${c}`, { as: gone, body: { status: 'done' } })
  await good('PUT', `team?c=${c}`, { as: 'page', body: { team: team.filter(member => member.name !== 'W9Gone').map(member => member.name === 'W9Ghost' ? { ...member, cli: 'w9-not-a-tool', model: undefined } : member) } })
  before = await running()
  for (const body of [{ cli: 'w9run', prompt: 'x' }, { as: 'W9Report', prompt: 'x' }, { command: 'echo x' }]) {
    const refused = await ask('POST', `start?c=${c}`, { as: gone, body })
    assert.equal(refused.status, 403, JSON.stringify(refused.value)); assert.match(refused.value.error, /no place on the team/)
  }
  assert.equal(await running(), before, 'nothing was started')
  ok('Wave 9: a caller that is not a team member is refused at the helper door and starts nothing')

  // a pass that is still on the books after its worker ended is dead: refused outright, never let in as the owner
  const { finish } = Crew.prototype
  Crew.prototype.finish = function (worker, ...rest) {
    const held = worker.name === 'w9-dead' ? [...this.tickets].filter(([, id]) => id === worker.id) : []
    finish.call(this, worker, ...rest)
    for (const [ticket, id] of held) this.tickets.set(ticket, id)
  }
  let dead
  try {
    const deadFile = join(dir, 'w9-dead.ticket')
    const ended = await good('POST', `start?c=${c}`, { as: full, body: { command: `printf %s "$CREW_TICKET" > "${deadFile}"`, name: 'w9-dead' } })
    await until(async () => (await good('GET', `workers/${ended.id}?c=${c}`, { as: 'page' })).worker?.status !== 'running' && existsSync(deadFile), 'the short helper to end')
    dead = readFileSync(deadFile, 'utf8')
  } finally { Crew.prototype.finish = finish }
  assert.match(dead, /^[0-9a-f]{48}$/)
  for (const [method, path, body] of [['GET', `state?c=${c}`], ['GET', `health?c=${c}`], ['GET', `tasks?c=${c}`], ['POST', `start?c=${c}`, { command: 'echo x' }]]) {
    const refused = await ask(method, path, { as: dead, body })
    assert.equal(refused.status, 403, `${method} ${path}`); assert.deepEqual(refused.value, { error: 'That pass is not a running worker\'s.' })
  }
  assert.equal((await ask('GET', `state?c=${c}`, { as: 'f'.repeat(48) })).status, 403, 'a pass nobody was given')
  assert.equal((await ask('GET', `state?c=${c}`, {})).status, 200, 'a request with no pass is as it was')
  assert.equal((await ask('GET', `state?c=${c}`, { as: full })).status, 200, 'a running worker\'s pass still works')
  ok('Wave 9: a stored pass whose worker is no longer running is refused with 403, also from this computer')

  // the Queen's one-word judgement runs with access left unset, whatever her own setting; her chat keeps her setting
  const seen = join(dir, 'w9-queen.args')
  for (const where of ['', `?c=${c}`]) await good('POST', `runners${where}`, { as: 'page', body: { id: 'w9queen', bin: 'sh', access: { routine: ['--lvl-routine'], full: ['--lvl-full'] },
    argv: ['-c', `case "$*" in *"Answer YES only"*) kind=JUDGE;; *) kind=CHAT;; esac; echo "$kind ARGS:$1" >> "${seen}"; echo NO`, '--', '{extra}', '{prompt}'] } })
  const asked = await good('POST', `approvals?c=${c}`, { as: full, body: { text: 'W9 shall I carry on?' } })
  const lines = () => existsSync(seen) ? readFileSync(seen, 'utf8').split('\n').filter(Boolean) : []
  try {
    await good('PUT', 'queen/settings', { as: 'page', body: { cli: 'w9queen', model: 'm', access: 'full', away: true, limit: 'questions' } })
    await until(() => lines().some(line => line.startsWith('JUDGE ')), 'the Queen to judge the question', 45000)
    for (const line of lines().filter(line => line.startsWith('JUDGE '))) assert.doesNotMatch(line, /^JUDGE ARGS:--lvl-/, 'no access flags on the judgement run')
    await good('PUT', 'queen/settings', { as: 'page', body: { away: false } })
    await good('POST', `queen/chat?c=${c}`, { as: 'page', body: { text: 'W9 hello' } })
    assert.ok(lines().includes('CHAT ARGS:--lvl-full'), 'her chat still runs with the access she was given')
  } finally { await good('PUT', 'queen/settings', { as: 'page', body: { away: false, limit: 'nothing' } }) }
  assert.equal((await good('GET', `state?c=${c}`, { as: 'page' })).approvals.find(approval => approval.id === asked.id)?.status, 'pending', 'a NO leaves the question for the owner')
  ok('Wave 9: the Queen\'s one-word judgement is started with access left unset, and her chat keeps her chosen access')

  for (const task of tasks) await good('PATCH', `tasks/${task.id}?c=${c}`, { as: 'page', body: { status: 'cancelled' } })
  for (const worker of (await good('GET', `state?c=${c}`, { as: 'page' })).workers) if (worker.status === 'running') await ask('POST', `workers/${worker.id}/stop?c=${c}`, { as: 'page' })
}

{ // ---- Wave 10: a collective whose team is refused is not left behind, and a file never chooses a working folder
  const listed = async () => (await good('GET', 'state', { as: 'page' })).companies.map(entry => entry.name)
  const onDisk = () => readdirSync(join(dir, 'companies')).sort(), inFile = () => readFileSync(join(dir, 'companies.json'), 'utf8')
  const before = { listed: await listed(), onDisk: onDisk(), inFile: inFile() }
  const plan = team => ({ format: 'the-collective/1', agents: team, goals: [{ title: 'A goal' }], projects: [{ name: 'Site', goal: 'A goal' }] })
  for (const [name, team, why] of [
    ['W10 twins', [{ name: 'Twin', runsOn: 'fake' }, { name: 'twin', runsOn: 'fake' }], /Two team members are called/],
    ['W10 circle', [{ name: 'A', runsOn: 'fake', reportsTo: 'B' }, { name: 'B', runsOn: 'fake', reportsTo: 'A' }], /reporting to themself/],
  ]) {
    const refused = await ask('POST', 'import', { as: 'page', body: { plan: plan(team), name } })
    assert.notEqual(refused.status, 200, name); assert.match(refused.value.error, why)
    assert.deepEqual(await listed(), before.listed, `${name}: not in the list`); assert.equal(inFile(), before.inFile, `${name}: not in the saved list`)
    assert.deepEqual(onDisk(), before.onDisk, `${name}: no folder left on disk`)
  }
  // the name of a refused one is free again, and a good file still makes a whole collective
  const elsewhere = join(dir, 'w10-not-chosen-by-a-file')
  const made = await good('POST', 'import', { as: 'page', body: { name: 'W10 circle', plan: { ...plan([{ name: 'Lead', runsOn: 'fake' }, { name: 'Hand', runsOn: 'fake', reportsTo: 'Lead' }]),
    projects: [{ name: 'Site', goal: 'A goal', folder: elsewhere, cwd: elsewhere }, { name: 'Plain' }] } } })
  assert.equal(made.name, 'W10 circle'); assert.deepEqual(made.skipped, [])
  const copy = await good('GET', `state?c=${made.id}`, { as: 'page' })
  assert.deepEqual(copy.team.map(member => [member.name, member.reportsTo]), [['Lead', undefined], ['Hand', 'Lead']])
  assert.deepEqual(copy.projects.map(project => project.name), ['Site', 'Plain']); assert.equal(copy.projects[0].goal, copy.goals[0].id)
  for (const project of copy.projects) { assert.equal(project.cwd, undefined, 'no working folder from the file'); assert.equal('folder' in project, false) }
  const kept = join(dir, 'companies', made.id, 'board.json')
  await until(() => existsSync(kept) && /"Plain"/.test(readFileSync(kept, 'utf8')), 'the new board to be saved')
  assert.doesNotMatch(readFileSync(kept, 'utf8').concat(JSON.stringify(copy.projects)), /w10-not-chosen-by-a-file/)
  assert.ok((await listed()).includes('W10 circle')); assert.ok(onDisk().includes(made.id)); assert.match(inFile(), /W10 circle/)
  ok('Wave 10: an import with a bad team leaves no collective anywhere, a good one works, and a folder named in the file is ignored')
}

{ // ---- Wave 10: the collective builder's own plan may still say where a project lives
  const home = mkdtempSync(join(tmpdir(), 'api-builder-')), folder = join(home, 'the-work')
  mkdirSync(folder)
  writeFileSync(join(home, 'queen.json'), JSON.stringify({ settings: { cli: 'claude', model: 'm' } }))
  writeFileSync(join(home, 'builder.json'), JSON.stringify({ cli: 'claude', model: 'm', messages: [], plan: { name: 'Built', agents: [{ name: 'Solo', role: 'does it', runsOn: 'claude' }], projects: [{ name: 'Site', folder }] } }))
  let door, stop
  await apply({ ...ctx, webServer: { getOrigin: () => 'http://127.0.0.1:3080', register: entry => { door = entry.handler; return () => {} } }, effect: make => { stop = make() } }, { stateDir: home })
  const call = async (method, path, body) => {
    const req = Object.assign(Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]), { method, url: `/crew/api/${path}`, headers: { host: '127.0.0.1:3080', 'x-crew-request': '1', 'x-crew-owner-token': ownerToken(home) }, socket: { remoteAddress: '127.0.0.1' } })
    let status, text = ''
    await door(req, { writeHead: code => { status = code }, end: chunk => { text += chunk ?? '' } })
    assert.equal(status, 200, text)
    return JSON.parse(text)
  }
  try {
    const { builder } = await call('POST', 'builder/create', {})
    assert.equal(builder.created.name, 'Built')
    assert.deepEqual((await call('GET', `state?c=${builder.created.id}`)).projects.map(project => [project.name, project.cwd]), [['Site', folder]])
    ok('Wave 10: a project in the builder\'s plan keeps its folder')
  } finally { await stop() }
}

{ // ---- Wave 10: the owner's page hears of what moves without a save: a hold, an emergency stop, a step, the Queen's stop
  const c = (await good('POST', 'companies', { as: 'page', body: { name: 'W10 stamp' } })).id
  await good('POST', `runners?c=${c}`, { as: 'page', body: { id: 'rung', bin: 'sh', argv: ['-c', 'sleep 20', '{prompt}'] } })
  await good('PUT', `team?c=${c}`, { as: 'page', body: { team: [{ name: 'Held', cli: 'rung', paused: true, pausedWhy: 'by you' }] } })
  await good('PUT', `escalation?c=${c}`, { as: 'page', body: { scope: 'collective', ladder: [{ cli: 'rung', model: 'low' }, { cli: 'rung', model: 'high' }] } })
  const made = []
  for (const title of ['one', 'two']) made.push(await good('POST', `tasks?c=${c}`, { as: 'page', body: { title, assignee: 'Held', cwd: dir } }))
  // The board of this collective and the Queen, caught as the owner's state reads them.
  const { toolLimits } = Board.prototype, { view } = Queen.prototype
  let board, queen
  Board.prototype.toolLimits = function () { board = this; return toolLimits.call(this) }
  Queen.prototype.view = function () { queen = this; return view.call(this) }
  let first
  try { first = await good('GET', `state?c=${c}`, { as: 'page' }) } finally { Board.prototype.toolLimits = toolLimits; Queen.prototype.view = view }
  const [one, two] = made.map(task => board.get(task.id))
  assert.match(String(one.waiting), /is paused$/); assert.equal(first.bulkStart.paused, 2); assert.equal(queen.stopped, false)
  // how often the state is put together: not at all while the stamp says nothing has changed
  const { agents } = Board.prototype
  let tag, built = 0
  Board.prototype.agents = function () { built++; return agents.call(this) }
  const quiet = async what => {
    tag = (await good('GET', `state?c=${c}`, { as: 'page' })).tag; built = 0
    assert.deepEqual(await good('GET', `state?c=${c}&since=${tag}`, { as: 'page' }), { same: true, tag }, what); assert.equal(built, 0, `${what}: the state was not built`)
  }
  // each change is made straight on the live board or the Queen: no save, no new line on the task, nothing else moves
  const news = async (what, change, check) => {
    await quiet(`before ${what}`)
    const revision = board.revision, stamps = [one, two].map(task => task.updatedAt)
    change()
    assert.equal(board.revision, revision, `${what}: no save`); assert.deepEqual([one, two].map(task => task.updatedAt), stamps, `${what}: no task was touched otherwise`)
    const next = await good('GET', `state?c=${c}&since=${tag}`, { as: 'page' })
    assert.ok(built > 0, `${what}: the stamp moved, so the state was built again`)
    if (check) { assert.equal(next.same, undefined, `${what}: a new state is sent`); assert.notEqual(next.tag, tag, what); check(next) }
    await quiet(`after ${what}`)
  }
  try {
  await news('a hold for the owner', () => { two.ownerHold = true }, next => assert.equal(next.bulkStart.paused, 1))
  await news('an emergency stop', () => { one.emergency = true }, next => { assert.equal(next.bulkStart.held, 1); assert.equal(next.bulkStart.paused, 0) })
  await news('a step up the ladder', () => { one.level = { Held: 1 } }, next => { assert.equal(next.tasks.find(task => task.id === one.id).on, 'rung · high'); assert.equal(next.bulkStart.aboveStart, 1) })
  // the Queen's own view does not say whether she is stopped, so there the stamp alone tells: the state is looked at again
  await news('the Queen stopped', () => { queen.stopped = true })
  await news('the Queen let go', () => { queen.stopped = false })
  const { bulkStartView } = Board.prototype
  try {
    await news('what starts together', () => { Board.prototype.bulkStartView = function () { return { ...bulkStartView.call(this), words: 'Other words.' } } }, next => assert.equal(next.bulkStart.words, 'Other words.'))
  } finally { Board.prototype.bulkStartView = bulkStartView }
  } finally { Board.prototype.agents = agents; queen.stopped = false }
  for (const task of made) await good('PATCH', `tasks/${task.id}?c=${c}`, { as: 'page', body: { status: 'cancelled' } })
  ok('Wave 10: the state stamp follows a hold, an emergency stop, a task\'s step, the Queen\'s stop and what would start together, and is steady otherwise')
}

{ // ---- Wave 11: a runner's environment is the owner's to read, an agent's start cannot bring its own, and the owner's state carries the health summary
  const c = (await good('POST', 'companies', { as: 'page', body: { name: 'W11 vault' } })).id
  const ticket = join(dir, 'w11.ticket'), seen = join(dir, 'w11.secret')
  const added = await good('POST', `runners?c=${c}`, { as: 'page', body: { id: 'vault', bin: 'sh', env: { SECRET: 'hunter2' }, argv: ['-c', `echo "$SECRET" > "${seen}"; echo "$CREW_TICKET" > "${ticket}"; sleep 20`, '{prompt}'] } })
  assert.equal(added.custom.find(runner => runner.id === 'vault').env.SECRET, 'hunter2', 'the page that added it is still told what was stored')
  await good('PUT', `team?c=${c}`, { as: 'page', body: { team: [{ name: 'Teller', cli: 'vault', access: 'full' }] } })
  await good('POST', `tasks?c=${c}`, { as: 'page', body: { title: 'count', assignee: 'Teller', cwd: dir } })
  await until(() => existsSync(ticket) && readFileSync(ticket, 'utf8').trim(), 'the run to start')
  const teller = readFileSync(ticket, 'utf8').trim()
  assert.equal(readFileSync(seen, 'utf8').trim(), 'hunter2', 'the run itself is still given its runner\'s environment')

  const forOwner = await good('GET', `runners?c=${c}`, { as: 'page' }), forWorker = await good('GET', 'runners', { as: teller })
  assert.deepEqual(forOwner.custom.find(runner => runner.id === 'vault').env, { SECRET: 'hunter2' }); assert.ok(JSON.stringify(forOwner).includes('hunter2'))
  assert.equal(JSON.stringify(forWorker).includes('hunter2'), false, 'an agent is not sent the values'); assert.equal('env' in forWorker.custom.find(runner => runner.id === 'vault'), false, 'under no name')
  assert.deepEqual(forWorker.ids, forOwner.ids); assert.deepEqual(forWorker.custom, forOwner.custom.map(({ env, ...runner }) => runner), 'the same list, with env left out')
  assert.equal(JSON.parse(readFileSync(join(dir, 'companies', c, 'runners.json'), 'utf8')).find(runner => runner.id === 'vault').env.SECRET, 'hunter2', 'the saved runner is whole')
  assert.ok(JSON.stringify(await good('GET', `runners?c=${c}`, { as: 'page' })).includes('hunter2'), 'and so is the one kept in memory, after an agent looked')
  assert.equal((await ask('POST', 'runners', { as: teller, body: { id: 'own', bin: 'sh' } })).status, 403, 'adding a runner stays with the page')
  ok('Wave 11: the owner reads a runner\'s environment, an agent gets the same list without it, and the saved runner keeps it')

  // the health summary: in the owner's state and its stamp, counted once, and never in an agent's
  const { workHealth } = Board.prototype
  let counted = 0, drift
  Board.prototype.workHealth = function () { counted++; return drift ?? workHealth.call(this) }
  try {
    const health = await good('GET', `health?c=${c}`, { as: 'page' })
    assert.equal(counted, 1); assert.deepEqual(Object.keys(health), ['tasksByStatus', 'running', 'queued', 'blocked', 'maxRunning', 'toolLimits', 'stateFiles', 'uptimeSeconds', 'recent24h', 'stalled', 'workHealth', 'teamBalance', 'activeCopies', 'backups'], 'health keeps every old key, and adds the seats and the copies')
    counted = 0
    const first = await good('GET', `state?c=${c}`, { as: 'page' })
    assert.equal(counted, 1, 'the owner\'s state counts once')
    assert.deepEqual(Object.keys(first.workHealth), ['stalled', 'workRatio24h']); assert.deepEqual(first.workHealth, health.workHealth)
    assert.deepEqual(first.workHealth.stalled, []); assert.equal(first.workHealth.workRatio24h.total, 0)
    assert.deepEqual(await good('GET', `state?c=${c}&since=${first.tag}`, { as: 'page' }), { same: true, tag: first.tag })
    counted = 0
    const mine = await good('GET', 'state', { as: teller })
    assert.equal('workHealth' in mine, false, 'an agent\'s state has no health summary'); assert.equal(counted, 0, 'and none is counted for it')
    // a worker that stalls and a day of paperwork move with the clock, not with a save: the stamp has to follow them by itself
    drift = { stalled: [{ member: 'Teller', taskId: 'T-1', runMinutes: 95, quietMinutes: 2 }], workRatio24h: { ...first.workHealth.workRatio24h, total: 4, done: 4, docOrTestOnly: 4 } }
    const moved = await good('GET', `state?c=${c}&since=${first.tag}`, { as: 'page' })
    assert.equal(moved.same, undefined, 'the page is sent the state again'); assert.notEqual(moved.tag, first.tag); assert.deepEqual(moved.workHealth, drift)
    assert.deepEqual(await good('GET', `state?c=${c}&since=${moved.tag}`, { as: 'page' }), { same: true, tag: moved.tag })
    assert.equal('workHealth' in await good('GET', 'state', { as: teller }), false)
  } finally { Board.prototype.workHealth = workHealth }
  ok('Wave 11: the owner\'s state and its stamp carry who has stalled and the last day\'s work; an agent\'s state does not, and health is unchanged')
}

{ // ---- Wave 12: health carries the seats per tool and how many tasks have a copy recorded, for the owner only
  const c = (await good('POST', 'companies', { as: 'page', body: { name: 'W12 seats' } })).id
  const ticket = join(dir, 'w12.ticket'), { toolLimits } = Board.prototype
  let board
  Board.prototype.toolLimits = function () { board = this; return toolLimits.call(this) }
  let empty
  try { empty = await good('GET', `health?c=${c}`, { as: 'page' }) } finally { Board.prototype.toolLimits = toolLimits }
  assert.deepEqual(empty.teamBalance, { byTool: {}, pendingSwitches: 0 }, 'an empty team'); assert.equal(empty.activeCopies, 0, 'no copies is a real answer')
  await good('POST', `runners?c=${c}`, { as: 'page', body: { id: 'w12hold', bin: 'sh', argv: ['-c', `echo "$CREW_TICKET" > "${ticket}"; sleep 20`, '{prompt}'] } })
  await good('PUT', `team?c=${c}`, { as: 'page', body: { team: [{ name: 'Seated', cli: 'w12hold', access: 'full' }, { name: 'Spare', cli: 'w12hold' }, { name: 'Resting', cli: 'claude', paused: true }] } })
  await good('POST', `tasks?c=${c}`, { as: 'page', body: { title: 'sit', assignee: 'Seated', cwd: dir } })
  await until(() => existsSync(ticket) && readFileSync(ticket, 'utf8').trim(), 'the run to start')
  const seated = readFileSync(ticket, 'utf8').trim()
  const [gone, there, none] = await Promise.all(['its folder is gone', 'its folder is there', 'no copy'].map(title => good('POST', `tasks?c=${c}`, { as: 'page', body: { title } })))
  const before = (await good('GET', `health?c=${c}`, { as: 'page' })).activeCopies
  board.tasks.get(gone.id).copy = { dir: join(dir, 'w12-no-such-copy'), branch: 'w12/gone' }
  board.tasks.get(there.id).copy = { dir: mkdtempSync(join(dir, 'w12-copy-')), branch: 'w12/there' }
  try {
    const health = await good('GET', `health?c=${c}`, { as: 'page' })
    assert.deepEqual(health.teamBalance, JSON.parse(JSON.stringify(board.teamBalance())), 'the seats are the board\'s own count')
    assert.deepEqual(health.teamBalance, { byTool: { w12hold: { total: 2, active: 1, idle: 1, paused: 0, pendingSwitch: 0 }, claude: { total: 1, active: 0, idle: 0, paused: 1, pendingSwitch: 0 } }, pendingSwitches: 0 })
    assert.equal(existsSync(board.tasks.get(gone.id).copy.dir), false); assert.equal(board.tasks.get(none.id).copy, undefined)
    assert.equal(health.activeCopies, before + 2, 'a recorded copy counts with or without its folder; a task with none does not')
    assert.equal(health.activeCopies, [...board.tasks.values()].filter(task => task.copy).length)
    assert.deepEqual(Object.keys(health), ['tasksByStatus', 'running', 'queued', 'blocked', 'maxRunning', 'toolLimits', 'stateFiles', 'uptimeSeconds', 'recent24h', 'stalled', 'workHealth', 'teamBalance', 'activeCopies', 'backups'])
    const shown = await good('GET', `state?c=${c}`, { as: 'page' }), mine = await good('GET', 'state', { as: seated })
    for (const state of [shown, mine]) for (const key of ['teamBalance', 'activeCopies']) assert.equal(key in state, false, `the state has no ${key}`)
    for (const who of [{ as: seated }, { as: seated, page: true }, {}, { as: 'page', origin: 'http://elsewhere.example' }]) {
      const refused = await ask('GET', `health?c=${c}`, who)
      assert.equal(refused.status, 403); assert.deepEqual(Object.keys(refused.value), ['error'])
    }
  } finally { delete board.tasks.get(gone.id).copy; delete board.tasks.get(there.id).copy }
  ok('Wave 12: health gives the owner the seats per tool and the count of recorded copies, and a worker is still refused')
}

{ // ---- Wave 13: the owner, and nobody else, downloads the health figures as a file
  const c = (await good('POST', 'companies', { as: 'page', body: { name: 'W13 report' } })).id
  const ticket = join(dir, 'w13.ticket')
  await good('POST', `runners?c=${c}`, { as: 'page', body: { id: 'w13hold', bin: 'sh', argv: ['-c', `echo "$CREW_TICKET" > "${ticket}"; sleep 20`, '{prompt}'] } })
  await good('PUT', `team?c=${c}`, { as: 'page', body: { team: [{ name: 'Reader', cli: 'w13hold', access: 'full' }] } })
  await good('POST', `tasks?c=${c}`, { as: 'page', body: { title: 'read', assignee: 'Reader', cwd: dir } })
  await until(() => existsSync(ticket) && readFileSync(ticket, 'utf8').trim(), 'the run to start')
  const worker = readFileSync(ticket, 'utf8').trim()
  const healthKeys = ['tasksByStatus', 'running', 'queued', 'blocked', 'maxRunning', 'toolLimits', 'stateFiles', 'uptimeSeconds', 'recent24h', 'stalled', 'workHealth', 'teamBalance', 'activeCopies', 'backups']
  const jsonHeaders = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }
  // One pair, asked in the same moment: the files are saved now and then and the seconds tick, so a pair that straddles either is asked again.
  const pair = async query => {
    for (let tries = 0; ; tries++) {
      const [health, report] = await Promise.all([ask('GET', `health${query}`, { as: 'page' }), ask('GET', `health/export${query}`, { as: 'page' })])
      assert.equal(health.status, 200); assert.equal(report.status, 200)
      const { exportedAt, company, ...figures } = report.value
      if (tries < 20 && JSON.stringify(figures) !== JSON.stringify(health.value)) continue
      return { health, report, exportedAt, company, figures }
    }
  }
  const { health, report, exportedAt, company, figures } = await pair(`?c=${c}`)
  assert.deepEqual(figures, health.value, 'the report is the health figures themselves')
  assert.deepEqual(report.value, { ...health.value, exportedAt, company: c })
  assert.deepEqual(Object.keys(report.value), [...healthKeys, 'exportedAt', 'company'], 'the two new fields come after the health keys, and nothing else comes with them')
  assert.equal(company, c); assert.equal(new Date(exportedAt).toISOString(), exportedAt, 'an ISO time')
  const { 'content-disposition': disposition, ...rest } = report.headers
  assert.deepEqual(rest, jsonHeaders)
  assert.equal(disposition, `attachment; filename="collective-health-${c}-${exportedAt.replace(/[-:.]/g, '')}.json"`)
  assert.match(disposition, /^attachment; filename="collective-health-[\w.-]+-\d{8}T\d{9}Z\.json"$/, 'a name that is safe in a header and on a disk')
  console.log(`  ${disposition}`)
  // the snapshots, as the board last saw them: a count and the time of the newest, and one taken is counted without the folder being asked for
  assert.deepEqual(health.value.backups, { count: 0, newestAt: null }); assert.deepEqual(report.value.backups, health.value.backups)
  const snapshot = await good('POST', `backups?c=${c}`, { as: 'page' })
  assert.deepEqual((await good('GET', `health?c=${c}`, { as: 'page' })).backups, { count: 1, newestAt: snapshot.createdAt })
  assert.equal(new Date(snapshot.createdAt).toISOString(), snapshot.createdAt, 'an ISO time')
  // health itself is as it was
  assert.deepEqual(Object.keys(health.value), healthKeys); assert.deepEqual(health.headers, jsonHeaders)
  for (const key of ['exportedAt', 'company']) assert.equal(key in health.value, false, `health has no ${key}`)
  assert.equal(health.value.running, 1)
  // nobody but the owner's page
  for (const who of [{ as: worker }, { as: worker, page: true }, {}, { as: 'page', origin: 'http://elsewhere.example' }]) for (const path of ['health/export', 'health']) {
    const refused = await ask('GET', `${path}?c=${c}`, who)
    assert.equal(refused.status, 403, path); assert.deepEqual(Object.keys(refused.value), ['error'], path); assert.equal(typeof refused.value.error, 'string')
    assert.equal('content-disposition' in refused.headers, false, 'a refusal names no file')
    for (const key of healthKeys) assert.equal(key in refused.value, false)
  }
  // with no collective named it is Main's
  const main = await pair('')
  assert.equal(main.company, 'main'); assert.deepEqual(main.figures, main.health.value)
  assert.equal(main.report.headers['content-disposition'], `attachment; filename="collective-health-main-${main.exportedAt.replace(/[-:.]/g, '')}.json"`)
  // only a GET, and only that path
  assert.notEqual((await ask('POST', `health/export?c=${c}`, { as: 'page', body: {} })).status, 200)
  for (const path of ['health/export/more', 'health/other']) { const got = await ask('GET', `${path}?c=${c}`, { as: 'page' }); assert.notEqual(got.status, 200, path); for (const key of healthKeys) assert.equal(key in got.value, false) }
  ok('Wave 13: the owner downloads the health figures as a named file; a worker, another program and another origin are refused, and health is unchanged')
}

{ // ---- Wave 14: health and its report take a window of 1 to 168 hours, and the owner's command prints six lines for it
  const c = (await good('POST', 'companies', { as: 'page', body: { name: 'W14 window' } })).id
  const ticket = join(dir, 'w14.ticket'), { toolLimits } = Board.prototype
  let board
  Board.prototype.toolLimits = function () { board = this; return toolLimits.call(this) }
  try { await good('GET', `health?c=${c}`, { as: 'page' }) } finally { Board.prototype.toolLimits = toolLimits }
  await good('POST', `runners?c=${c}`, { as: 'page', body: { id: 'w14hold', bin: 'sh', argv: ['-c', `echo "$CREW_TICKET" > "${ticket}"; sleep 20`, '{prompt}'] } })
  await good('PUT', `team?c=${c}`, { as: 'page', body: { team: [{ name: 'Watcher', cli: 'w14hold', access: 'full' }] } })
  await good('POST', `tasks?c=${c}`, { as: 'page', body: { title: 'watch', assignee: 'Watcher', cwd: dir } })
  await until(() => existsSync(ticket) && readFileSync(ticket, 'utf8').trim(), 'the run to start')
  const worker = readFileSync(ticket, 'utf8').trim()
  const healthKeys = ['tasksByStatus', 'running', 'queued', 'blocked', 'maxRunning', 'toolLimits', 'stateFiles', 'uptimeSeconds', 'recent24h', 'stalled', 'workHealth', 'teamBalance', 'activeCopies', 'backups']
  const ago = minutes => new Date(Date.now() - minutes * 60000).toISOString()
  // A run that ended about two hours ago and one that failed three days ago; a task of notes and one of product code, both sorted two hours ago.
  const runs = [['w14-two-hours', 'done', ago(120), 0.25], ['w14-three-days', 'failed', ago(3 * 24 * 60), 2]]
  for (const [id, status, endedAt, costUsd] of runs) board.crew.workers.set(id, { id, name: id, cli: 'w14tool', status, startedAt: endedAt, endedAt, costUsd, parent: {} })
  for (const [title, changedFiles] of [['notes', ['docs/a.md']], ['product', ['lib/a.js']]]) {
    const made = await good('POST', `tasks?c=${c}`, { as: 'page', body: { title } })
    await good('PATCH', `tasks/${made.id}?c=${c}`, { as: 'page', body: { status: 'done' } })
    Object.assign(board.tasks.get(made.id), { updatedAt: ago(120), changedFiles })
  }
  try {
    const read = async (query = '') => good('GET', `health?c=${c}${query}`, { as: 'page' })
    const figures = ({ recent24h, workHealth }) => ({ recent24h, work: workHealth.workRatio24h })
    const [hour, day, week, plain] = await Promise.all([read('&hours=1'), read('&hours=24'), read('&hours=168'), read()])
    // one hour and one day disagree about the run and the tasks of two hours ago
    assert.equal(hour.recent24h.windowMs, 3600000); assert.equal(hour.recent24h.runs, 0); assert.equal(hour.workHealth.workRatio24h.total, 0)
    assert.equal(day.recent24h.windowMs, 86400000); assert.equal(day.recent24h.runs, 1); assert.equal(day.recent24h.done, 1); assert.equal(day.recent24h.costUsd, 0.25)
    assert.deepEqual(day.workHealth.workRatio24h, { total: 2, done: 2, cancelled: 0, blocked: 0, inReview: 0, docOrTestOnly: 1, productCode: 1 })
    assert.equal(week.recent24h.windowMs, 604800000); assert.equal(week.recent24h.runs, 2); assert.equal(week.recent24h.failed, 1); assert.equal(week.recent24h.costUsd, 2.25)
    assert.deepEqual(figures(plain), figures(day), 'a request with no hours gives the numbers of the last day, as before')
    assert.deepEqual(figures(plain), { recent24h: JSON.parse(JSON.stringify(board.recentStats())), work: board.workHealth().workRatio24h })
    for (const answer of [hour, day, week, plain]) { assert.deepEqual(Object.keys(answer), healthKeys, 'the window adds no key'); assert.equal(answer.running, 1) }
    assert.equal((await read('&hours=1.5')).recent24h.runs, 0, 'an hour and a half is not rounded up to two'); assert.equal((await read('&hours=2.5')).recent24h.runs, 1)
    // the clamps and the values that are not a number, read the same way by both addresses
    const windows = [['', 24], ['&hours=', 24], ['&hours=%20', 24], ['&hours=foo', 24], ['&hours=Infinity', 24], ['&hours=-Infinity', 24], ['&hours=NaN', 24],
      ['&hours=0', 1], ['&hours=-5', 1], ['&hours=1', 1], ['&hours=1.5', 1.5], ['&hours=24', 24], ['&hours=167.5', 167.5], ['&hours=168', 168], ['&hours=999', 168]]
    for (const [query, used] of windows) {
      const [health, report] = await Promise.all([ask('GET', `health?c=${c}${query}`, { as: 'page' }), ask('GET', `health/export?c=${c}${query}`, { as: 'page' })])
      assert.equal(health.status, 200, query); assert.equal(report.status, 200, query)
      assert.equal(health.value.recent24h.windowMs, used * 3600000, `health${query}`); assert.equal(report.value.recent24h.windowMs, used * 3600000, `health/export${query}`)
      assert.deepEqual(Object.keys(health.value), healthKeys); assert.deepEqual(Object.keys(report.value), [...healthKeys, 'exportedAt', 'company'])
      assert.equal(report.value.company, c, 'the collective named by c'); assert.deepEqual(figures(report.value), figures(health.value), `the report is on the same window${query}`)
    }
    assert.equal((await good('GET', 'health/export?hours=1', { as: 'page' })).company, 'main', 'with no c it is still Main')
    // a worker and anyone who is not the owner are refused as before, whatever hours they ask for
    for (const who of [{ as: worker }, { as: worker, page: true }, {}, { as: 'page', origin: 'http://elsewhere.example' }]) {
      for (const [path, error] of [['health', 'Only the owner can see how the collective is doing, from the Collective page.'], ['health/export', 'Only the owner can download a health report, from the Collective page.']]) {
        const refused = await ask('GET', `${path}?c=${c}&hours=1`, who)
        assert.equal(refused.status, 403); assert.deepEqual(refused.value, { error })
      }
    }
    // the state has no window: its summary is the last day, counted by a call with no argument
    const { workHealth } = Board.prototype, given = []
    Board.prototype.workHealth = function (...args) { given.push(args); return workHealth.apply(this, args) }
    try {
      const shown = await good('GET', `state?c=${c}&hours=1`, { as: 'page' })
      assert.deepEqual(given, [[]]); assert.equal(shown.workHealth.workRatio24h.total, 2, 'the badge stays the last day')
    } finally { Board.prototype.workHealth = workHealth }
    ok('Wave 14: health and its report take 1 to 168 hours, clamp the rest, read anything else as the last day and add no key; a worker is still refused and the state has no window')
  } finally { for (const [id] of runs) board.crew.workers.delete(id) }

  // ---- the owner's command
  const bin = fileURLToPath(new URL('../bin/collective', import.meta.url)), scratch = mkdtempSync(join(tmpdir(), 'health-command-'))
  const ownerOnly = 'Only the owner can see how the collective is doing, from the Collective page.'
  const answers = {
    1: { running: 2, maxRunning: 5, blocked: 3, stalled: [], recent24h: { runs: 0, done: 0, costUsd: 0 }, workHealth: { workRatio24h: { docOrTestOnly: 0, productCode: 0 } } },
    24: { running: 1, maxRunning: 4, blocked: 0, stalled: [{ member: 'Ada' }, { taskId: 'T-1' }, { member: 'Bo' }], recent24h: { runs: 4, done: 3, costUsd: 0.1234 }, workHealth: { workRatio24h: { docOrTestOnly: 1, productCode: 2 } } },
    168: { running: 0, maxRunning: 4, blocked: 1, stalled: [{ member: 'Ada' }], recent24h: { runs: 10, done: 9, costUsd: 12.3456 }, workHealth: { workRatio24h: { docOrTestOnly: 2, productCode: 0 } } },
    1.5: { running: 0, maxRunning: 4, blocked: 0, stalled: [], recent24h: { runs: 1, done: 0, costUsd: 0.0042 }, workHealth: { workRatio24h: { docOrTestOnly: 0, productCode: 1 } } },
    2: { status: 403, body: JSON.stringify({ error: ownerOnly }) }, 3: { status: 500, body: 'Error: {boom}\n    at run (file.js:1:2)' }, 4: { status: 403, body: '{"detail":{"raw":1}}' },
  }
  const lines = {
    1: ['Running: 2 of 5.', 'Blocked: 3.', 'Stalled workers: none.', 'Reliability: no runs finished in the last 1 hour.', 'Cost: $0 in the last 1 hour.', 'Paperwork: no sorted tasks in the last 1 hour.'],
    24: ['Running: 1 of 4.', 'Blocked: 0.', 'Stalled workers: Ada, a worker, Bo.', 'Reliability: 3 of 4 runs succeeded in the last 24 hours.', 'Cost: $0.123 in the last 24 hours.', 'Paperwork: 1 of 3 sorted tasks in the last 24 hours only changed notes or tests.'],
    168: ['Running: 0 of 4.', 'Blocked: 1.', 'Stalled workers: Ada.', 'Reliability: 9 of 10 runs succeeded in the last 7 days.', 'Cost: $12.35 in the last 7 days.', 'Paperwork: 2 of 2 sorted tasks in the last 7 days only changed notes or tests.'],
    1.5: ['Running: 0 of 4.', 'Blocked: 0.', 'Stalled workers: none.', 'Reliability: 0 of 1 runs succeeded in the last 1.5 hours.', 'Cost: $0.0042 in the last 1.5 hours.', 'Paperwork: 0 of 1 sorted tasks in the last 1.5 hours only changed notes or tests.'],
  }
  const seen = []
  const stub = createServer((req, res) => {
    seen.push({ method: req.method, url: req.url, headers: req.headers })
    const answer = answers[new URL(req.url, 'http://localhost').searchParams.get('hours')]
    res.writeHead(answer.status ?? 200); res.end(answer.body ?? JSON.stringify(answer))
  })
  const real = createServer((req, res) => handler(req, res)) // the collective itself, for one look from end to end
  await Promise.all([stub, real].map(server => new Promise(resolve => server.listen(0, '127.0.0.1', resolve))))
  const origin = `http://127.0.0.1:${stub.address().port}`
  // The owner's terminal: no pass, no worker and no task, whoever runs this check.
  const command = (args, env = {}) => new Promise(resolve => execFile(process.execPath, [bin, ...args], { cwd: scratch, timeout: 15_000,
    env: { ...process.env, NO_COLOR: undefined, FORCE_COLOR: undefined, CREW_URL: origin, CREW_TICKET: undefined, CREW_WORKER_ID: undefined, CREW_TASK_ID: undefined, CREW_COOKIE: undefined, ...env } },
    (error, stdout, stderr) => resolve({ code: error ? error.code : 0, stdout, stderr })))
  const fails = async (args, env, sentence, requests = 0) => {
    const before = seen.length
    assert.deepEqual(await command(args, env), { code: 2, stdout: '', stderr: `collective: ${sentence}\n` }, JSON.stringify(args))
    assert.equal(seen.length, before + requests, `${JSON.stringify(args)} asks ${requests} time(s)`)
  }
  try {
    // the six lines, and the window each set of arguments asks for
    for (const [args, hours] of [[[], 24], [['--hours', '1'], 1], [['--hours', '24'], 24], [['--hours', '168'], 168], [['--hours', '1.5'], 1.5], [['--hours', '999'], 168], [['--hours', '0'], 1], [['--hours', '-3'], 1],
      [['--hours', 'foo'], 24], [['--hours', ''], 24], [['--hours', 'Infinity'], 24], [['--hours', 'NaN'], 24], [['--hours', '1', '--hours', '168'], 168], [['--hours', '168', '--hours', '1'], 1]]) {
      const before = seen.length
      assert.deepEqual(await command(['health', ...args]), { code: 0, stdout: `${lines[hours].join('\n')}\n`, stderr: '' }, JSON.stringify(args))
      assert.equal(seen.length, before + 1); const asked = seen.at(-1)
      assert.equal(asked.method, 'GET'); assert.equal(asked.url, `/crew/api/health?hours=${hours}`); assert.equal(asked.headers['x-crew-request'], '1')
      assert.equal('x-crew-ticket' in asked.headers, false, 'no worker\'s pass is sent'); assert.equal('cookie' in asked.headers, false)
    }
    await command(['health'], { CREW_COOKIE: 'dsh=abc' }); assert.equal(seen.at(-1).headers.cookie, 'dsh=abc', 'the owner\'s cookie is sent when there is one')
    // --json, before or after --hours and however often: the collective's own answer on one line, for the same window and with the same request
    for (const [args, hours] of [[['--json'], 24], [['--hours', '1', '--json'], 1], [['--json', '--hours', '1'], 1], [['--hours', '168', '--json'], 168], [['--json', '--hours', '168'], 168], [['--json', '--hours', '1.5'], 1.5], [['--hours', '999', '--json'], 168],
      [['--json', '--hours', 'foo'], 24], [['--json', '--json'], 24], [['--hours', '1', '--json', '--hours', '168'], 168], [['--json', '--hours', '168', '--json', '--hours', '1'], 1]]) {
      const before = seen.length, told = await command(['health', ...args])
      assert.deepEqual(told, { code: 0, stdout: `${JSON.stringify(answers[hours])}\n`, stderr: '' }, JSON.stringify(args))
      assert.deepEqual(JSON.parse(told.stdout), answers[hours]); assert.equal(told.stdout.trimEnd().includes('\n'), false, 'one line')
      assert.equal(seen.length, before + 1); const asked = seen.at(-1)
      assert.equal(asked.method, 'GET'); assert.equal(asked.url, `/crew/api/health?hours=${hours}`); assert.equal(asked.headers['x-crew-request'], '1')
      assert.equal('x-crew-ticket' in asked.headers, false, 'no worker\'s pass is sent'); assert.equal('cookie' in asked.headers, false)
    }
    await command(['health', '--json'], { CREW_COOKIE: 'dsh=abc' }); assert.equal(seen.at(-1).headers.cookie, 'dsh=abc', 'and with --json too')
    // a worker's pass is turned away before anything is asked, with or without an address
    const refusal = 'This summary is for the owner. A worker\'s pass cannot see how the collective is doing.'
    for (const env of [{ CREW_TICKET: 'pass' }, { CREW_TICKET: 'pass', CREW_WORKER_ID: 'w1' }, { CREW_TICKET: 'pass', CREW_URL: undefined }, { CREW_TICKET: '' }]) for (const args of [['health'], ['health', '--hours', '1'], ['health', '--hours'], ['health', '--json'], ['health', '--hours', '1', '--json'], ['health', '--json', '--hours', '1'], ['health', '--json', '--nonsense']]) await fails(args, env, refusal)
    // --hours with no number, and anything that is neither --hours nor --json, is a usage failure that asks nothing, with or without --json
    for (const args of [['health', '--hours'], ['health', '--hours', '1', '--hours'], ['health', '1'], ['health', '--hour', '1'], ['health', '--json', '--hours'], ['health', '--hours', '1', '--json', '--hours'], ['health', '--json', '1'], ['health', '--json', '--hour', '1'],
      ['health', '--JSON'], ['health', '-json'], ['health', '--json=true'], ['health', '--json', 'true'], ['health', '--jsonl'], ['health', '--hours', '1', '--json', '--verbose'], ['health', 'json']]) await fails(args, {}, 'usage: collective health [--hours N] [--json]')
    // --hours takes whatever follows it as its number, so "--hours --json" is a window that is not a number (the last day) and six lines
    assert.deepEqual(await command(['health', '--hours', '--json']), { code: 0, stdout: `${lines[24].join('\n')}\n`, stderr: '' })
    // a refusal is the collective's own short sentence, and never raw data or a stack
    await fails(['health', '--hours', '2'], {}, ownerOnly, 1)
    await fails(['health', '--hours', '3'], {}, 'The request failed (500).', 1)
    await fails(['health', '--hours', '4'], {}, 'That is not allowed.', 1)
    for (const [hours, sentence] of [['2', ownerOnly], ['3', 'The request failed (500).'], ['4', 'That is not allowed.']]) { await fails(['health', '--json', '--hours', hours], {}, sentence, 1); await fails(['health', '--hours', hours, '--json'], {}, sentence, 1) } // --json never turns a refusal into data on stdout
    // every other command is still a worker's, and help ends with the owner's two
    for (const args of [['tasks'], ['goals'], ['comment', 'x'], ['wait', 'w1'], ['rule', 'status'], ['nonsense']]) await fails(args, {}, 'this command only works inside a worker started by the DSH crew add-on')
    await fails(['tasks'], { CREW_TICKET: 'pass', CREW_WORKER_ID: undefined }, 'this command only works inside a worker started by the DSH crew add-on')
    const help = await command(['--help']), helpLines = help.stdout.trimEnd().split('\n')
    assert.equal(help.code, 0); assert.deepEqual(helpLines.slice(-2), ['collective health [--hours N] [--json]', 'collective switch-tool [--from CLI] [--agents a,b] --to CLI [--model M] [--company ID] [--dry-run] [--json]']); assert.equal(helpLines.filter(line => line.includes('health')).length, 1)
    assert.deepEqual(helpLines.slice(0, -2).map(line => line.split(' ').slice(0, 2).join(' ')), ['collective run', 'collective sh', 'collective wait', 'collective stop', 'collective comment', 'collective status', 'collective outcome', 'collective task', 'collective task', 'collective tasks', 'collective search', 'collective merge', 'collective ask', 'collective goals', 'collective rule', 'collective rule'])
    // from end to end: the collective itself answers the owner, and the six lines are its own figures for that window
    const realUrl = `http://127.0.0.1:${real.address().port}`
    for (let tries = 0; ; tries++) {
      const before = await good('GET', 'health?hours=1', { as: 'page' }), told = await command(['health', '--hours', '1'], { CREW_URL: realUrl, CREW_COOKIE: `crew_owner_token=${pageToken}` }) /* this DSH has no sign-in, so the owner's command carries the owner token as its cookie */, after = await good('GET', 'health?hours=1', { as: 'page' })
      assert.equal(told.code, 0, told.stderr); assert.equal(told.stderr, '')
      const said = told.stdout.split('\n'), span = 'the last 1 hour'
      assert.equal(said.length, 7); assert.equal(said[6], '')
      const expected = ({ running, maxRunning, blocked, stalled, recent24h: { runs, done } }) => [`Running: ${running} of ${maxRunning}.`, `Blocked: ${blocked}.`, `Stalled workers: ${stalled.length ? stalled.map(one => one.member || 'a worker').join(', ') : 'none'}.`, runs ? `Reliability: ${done} of ${runs} runs succeeded in ${span}.` : `Reliability: no runs finished in ${span}.`]
      if (tries < 20 && JSON.stringify(expected(before)) !== JSON.stringify(expected(after))) continue // a run ended in between: look again
      assert.deepEqual(said.slice(0, 4), expected(before))
      assert.match(said[4], /^Cost: \$\d+(\.\d{2,4})? in the last 1 hour\.$/); assert.match(said[5], /^Paperwork: (no|\d+ of \d+) sorted tasks in the last 1 hour( only changed notes or tests)?\.$/)
      break
    }
    // and with --json, in either order: one line that is the collective's own answer for that window, whole
    for (const args of [['health', '--hours', '1', '--json'], ['health', '--json', '--hours', '1']]) for (let tries = 0; ; tries++) {
      const steady = ({ generatedAt, uptimeSeconds, ...rest }) => JSON.stringify(rest, (key, value) => /(At|Ms|Seconds|Bytes|Mb|Percent)$/.test(key) || typeof value === 'number' && !Number.isInteger(value) ? undefined : value)
      const before = await good('GET', 'health?hours=1', { as: 'page' }), told = await command(args, { CREW_URL: realUrl, CREW_COOKIE: `crew_owner_token=${pageToken}` }), after = await good('GET', 'health?hours=1', { as: 'page' })
      assert.equal(told.code, 0, told.stderr); assert.equal(told.stderr, ''); assert.match(told.stdout, /^\{[^\n]*\}\n$/, 'compact JSON on one line')
      const said = JSON.parse(told.stdout)
      assert.deepEqual(Object.keys(said), Object.keys(before), 'every key of the answer, in its order')
      for (const key of ['running', 'maxRunning', 'blocked', 'stalled', 'recent24h', 'workHealth']) assert.ok(key in said, key)
      if (tries < 20 && steady(before) !== steady(after)) continue // something moved in between: look again
      assert.equal(steady(said), steady(before))
      break
    }
    for (const args of [['health', '--json'], ['health', '--json', '--hours', '1']]) await fails(args, { CREW_URL: realUrl, CREW_TICKET: 'pass', CREW_COOKIE: `crew_owner_token=${pageToken}` }, refusal) // a worker's pass is turned away from the real one too
    const bare = await command(['health', '--json'], { CREW_URL: realUrl }) // without the owner's cookie --json is refused in the collective's own sentence, and nothing is printed
    assert.equal(bare.code, 2); assert.equal(bare.stdout, ''); assert.match(bare.stderr, /^collective: [^\n{}]*owner[^\n{}]*\n$/)
  } finally { for (const server of [stub, real]) { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)) } }
  await fails(['health'], {}, 'The collective could not be reached. It may be stopped or still starting.') // nothing listens there any more
  await fails(['health', '--json'], {}, 'The collective could not be reached. It may be stopped or still starting.')
  rmSync(scratch, { recursive: true, force: true })
  ok('Wave 14: collective health prints six lines for the hour, the day and the week, or with --json the whole answer on one line, turns a worker\'s pass away without asking, and says in one sentence why it could not')
}

{ // ---- Wave 21: the owner's command moves the agents on a tool, or those named, to another tool or model
  const bin = fileURLToPath(new URL('../bin/collective', import.meta.url)), scratch = mkdtempSync(join(tmpdir(), 'switch-command-'))
  const usage = 'usage: collective switch-tool [--from CLI] [--agents a,b] --to CLI [--model M] [--company ID] [--dry-run] [--json] (give --from, --agents or both)'
  const seen = []
  let answer = {}
  const stub = createServer(async (req, res) => {
    let text = ''
    for await (const chunk of req) text += chunk
    seen.push({ method: req.method, url: req.url, headers: req.headers, body: JSON.parse(text) })
    res.writeHead(answer.status ?? 200); res.end(answer.body ?? JSON.stringify(answer))
  })
  const real = createServer((req, res) => handler(req, res)) // the collective itself
  await Promise.all([stub, real].map(server => new Promise(resolve => server.listen(0, '127.0.0.1', resolve))))
  const stubUrl = `http://127.0.0.1:${stub.address().port}`, realUrl = `http://127.0.0.1:${real.address().port}`
  // The owner's terminal: no pass, no worker and no task, whoever runs this check.
  const command = (args, env = {}) => new Promise(resolve => execFile(process.execPath, [bin, 'switch-tool', ...args], { cwd: scratch, timeout: 15_000,
    env: { ...process.env, NO_COLOR: undefined, FORCE_COLOR: undefined, CREW_URL: stubUrl, CREW_TICKET: undefined, CREW_WORKER_ID: undefined, CREW_TASK_ID: undefined, CREW_COOKIE: undefined, CREW_OWNER_TOKEN: undefined, CREW_COMPANY: undefined, ...env } },
    (error, stdout, stderr) => resolve({ code: error ? error.code : 0, stdout, stderr })))
  const fails = async (args, env, sentence) => assert.deepEqual(await command(args, env), { code: 2, stdout: '', stderr: `collective: ${sentence}\n` }, JSON.stringify(args))
  const says = async (args, env, ...lines) => assert.deepEqual(await command(args, env), { code: 0, stdout: `${lines.join('\n')}\n`, stderr: '' }, JSON.stringify(args))
  const basic = ['--from', 'one', '--to', 'two']
  const go = join(dir, 'cli-switch-go'), ticket = join(dir, 'cli-switch-Busy.ticket')
  try {
    // a worker's pass, even an empty one, is turned away before anything is asked
    const refusal = 'Switching tools is for the owner. A worker\'s pass cannot move agents to another tool.'
    await Promise.all([{ CREW_TICKET: 'pass' }, { CREW_TICKET: 'pass', CREW_WORKER_ID: 'w1', CREW_OWNER_TOKEN: 'secret' }, { CREW_TICKET: '' }].flatMap(env =>
      [basic, [...basic, '--dry-run'], [...basic, '--json'], [...basic, '--dry-run', '--json'], ['--nonsense']].map(args => fails(args, env, refusal))))
    // what is missing, empty or unknown is a usage failure that asks nothing
    await Promise.all([[], ['--to', 'two'], ['--from', 'one'], ['--agents', 'A'], ['--from', 'one', '--to'], ['--from', '--to', 'two'], [...basic, '--model'], [...basic, '--model', '--json'], [...basic, '--company'], [...basic, '--agents'],
      ['--agents', ' , ', '--to', 'two'], [...basic, '--agents', ','], ['--from', '', '--to', 'two'], ['--from', 'one', '--to', ' '], [...basic, '--dryrun'], [...basic, '--json=true'], [...basic, 'extra'], ['one', 'two']].map(args => fails(args, {}, usage)))
    assert.equal(seen.length, 0, 'none of these reached the collective')
    ok('Wave 21: collective switch-tool turns a worker\'s pass away, and refuses missing, empty and unknown options, before anything is asked')

    // the request: only what was given, and the owner's own headers
    answer = { switched: ['A'], pending: ['B', 'C'], skipped: [{ agent: 'D', reason: 'No agent called D' }] }
    await says(basic, {}, 'Switched now: A.', 'Switch after current run: B, C.', 'Skipped: D (No agent called D).')
    const plain = seen.at(-1)
    assert.deepEqual([plain.method, plain.url, plain.body], ['POST', '/crew/api/agents/switch-tool', { fromCli: 'one', cli: 'two' }])
    assert.equal(plain.headers['x-crew-request'], '1'); assert.equal(plain.headers['content-type'], 'application/json')
    for (const header of ['cookie', 'x-crew-owner-token', 'x-crew-ticket']) assert.equal(header in plain.headers, false, header)
    await says(['--json', '--agents', ' A, B ,,', '--to', 'two', '--model', 'new', '--company', 'a&b c', '--dry-run'], { CREW_COOKIE: 'dsh=abc', CREW_OWNER_TOKEN: 'secret', CREW_COMPANY: 'other' }, JSON.stringify(answer))
    const full = seen.at(-1)
    assert.deepEqual([full.url, full.body], ['/crew/api/agents/switch-tool?c=a%26b%20c', { names: ['A', 'B'], cli: 'two', model: 'new', dryRun: true }])
    assert.deepEqual([full.headers.cookie, full.headers['x-crew-owner-token']], ['dsh=abc', 'secret'])
    await command(basic, { CREW_COMPANY: 'other' }); assert.equal(seen.at(-1).url, '/crew/api/agents/switch-tool?c=other')
    // nobody to move
    answer = { switched: [], pending: [], skipped: [] }
    await says(basic, {}, 'No agents matched.'); await says([...basic, '--dry-run'], {}, 'Dry run: no agents matched.')
    answer.skipped.push({ agent: 'D', reason: 'Already on two' })
    await says(basic, {}, 'No agents to switch.', 'Skipped: D (Already on two).')
    // a refusal is one short sentence, never raw data, and never on stdout
    for (const [given, sentence] of [[{ status: 403, body: '{"error":"Not allowed"}' }, 'Not allowed'], [{ status: 403, body: '{"detail":{"raw":1}}' }, 'That is not allowed.'], [{ status: 500, body: 'Error: {boom}\n    at run (file.js:1:2)' }, 'The request failed (500).'],
      [{ status: 200, body: '<html>sign in</html>' }, 'The answer could not be read, so it is not known whether anything was switched.']]) {
      answer = given
      await Promise.all([basic, [...basic, '--json'], [...basic, '--dry-run', '--json']].map(args => fails(args, {}, sentence)))
    }
    ok('Wave 21: collective switch-tool sends only what was given with the owner\'s headers, says who moved, waits or was skipped, and keeps errors off stdout')

    // from end to end, in a collective of its own
    const c = (await good('POST', 'companies', { as: 'page', body: { name: 'Switch command check' } })).id
    for (const id of ['clione', 'clitwo']) await good('POST', `runners?c=${c}`, { as: 'page', body: { id, bin: 'sh',
      argv: ['-c', `echo "$CREW_TICKET" > "${dir}/cli-switch-$CREW_AGENT.ticket"; while [ ! -e "${go}" ]; do sleep 0.05; done; echo report`, '{prompt}'] } })
    await good('PUT', `team?c=${c}`, { as: 'page', body: { team: [{ name: 'Busy', cli: 'clione', model: 'old' }, { name: 'Idle', cli: 'clione', model: 'old' }, { name: 'Other', cli: 'clitwo', model: 'old' }, { name: 'There', cli: 'clitwo', model: 'new' }] } })
    const team = async () => (await good('GET', `state?c=${c}`, { as: 'page' })).team, saved = () => readFileSync(join(dir, 'companies', c, 'team.json'), 'utf8')
    const settings = async name => { const { cli, model, pendingSwitch } = (await team()).find(entry => entry.name === name); return [cli, model, pendingSwitch] }
    await good('POST', `tasks?c=${c}`, { as: 'page', body: { title: 'long work', assignee: 'Busy', cwd: dir } })
    await until(() => existsSync(ticket) && readFileSync(ticket, 'utf8').trim(), 'the busy agent to start')
    const owner = { CREW_URL: realUrl, CREW_OWNER_TOKEN: pageToken }, before = await team(), file = saved(), to = { cli: 'clitwo', model: 'new' }
    const move = ['--from', 'clione', '--to', 'clitwo', '--model', 'new', '--company', c]

    const bare = await command(move, { CREW_URL: realUrl })
    assert.equal(bare.code, 2); assert.equal(bare.stdout, ''); assert.match(bare.stderr, /^collective: [^\n{}]*owner token[^\n{}]*\n$/)
    await fails([...move, '--json'], { ...owner, CREW_OWNER_TOKEN: 'wrong' }, bare.stderr.slice('collective: '.length, -1))
    await fails(['--from', 'clione', '--to', 'no-such-tool', '--company', c], owner, 'No tool called no-such-tool')
    await fails([...basic, '--company', 'gone'], owner, 'That collective no longer exists. Pick another one.')
    await says([...move, '--agents', 'There,Nobody', '--dry-run'], owner, 'Dry run: would switch now: Idle.', 'Dry run: would switch after current run: Busy.', 'Skipped: There (Already on clitwo new), Nobody (No agent called Nobody).')
    await says([...move, '--dry-run', '--json'], owner, JSON.stringify({ switched: ['Idle'], pending: ['Busy'], skipped: [], dryRun: true }))
    assert.deepEqual(await team(), before, 'refusals and dry runs change nothing'); assert.equal(saved(), file, 'and save nothing')
    ok('Wave 21: collective switch-tool is refused by the collective without the owner token, and a dry run says who would move and touches nothing')

    await says(move, owner, 'Switched now: Idle.', 'Switch after current run: Busy.')
    assert.deepEqual(await settings('Idle'), ['clitwo', 'new', undefined]); assert.deepEqual(await settings('Busy'), ['clione', 'old', to])
    assert.deepEqual(await settings('Other'), ['clitwo', 'old', undefined], 'an agent not chosen stays as it was')
    await says(['--agents', 'other,There', '--to', 'clitwo', '--model', 'new', '--json'], { CREW_URL: realUrl, CREW_COOKIE: `crew_owner_token=${pageToken}`, CREW_COMPANY: c }, JSON.stringify({ switched: ['Other'], pending: [], skipped: [{ agent: 'There', reason: 'Already on clitwo new' }] }))
    assert.deepEqual(await settings('Other'), ['clitwo', 'new', undefined])
    writeFileSync(go, '')
    await until(async () => !(await settings('Busy'))[2], 'the switch to follow the run')
    assert.deepEqual(await settings('Busy'), ['clitwo', 'new', undefined])
    ok('Wave 21: collective switch-tool moves idle agents at once and a busy one after its run, by tool or by name, in the collective named')
  } finally { writeFileSync(go, ''); for (const server of [stub, real]) { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)) } }
  await fails([...basic, '--json'], {}, 'The collective could not be reached. It may be stopped or still starting.') // nothing listens there any more
  rmSync(scratch, { recursive: true, force: true })
}

// The session tools judge their own process: these three names are set as given for one check, and put back after it.
const asProcess = async (names, run) => {
  const judged = ['CREW_TICKET', 'CREW_WORKER_ID', 'CREW_AGENT'], kept = judged.map(name => process.env[name])
  const put = values => judged.forEach((name, at) => { if (values[at] === undefined) delete process.env[name]; else process.env[name] = values[at] })
  put(judged.map(name => names[name]))
  try { return await run() } finally { put(kept) }
}

{ // ---- Wave 12: only the owner's own chat adds a tool or starts a raw shell command from a session
  const home = mkdtempSync(join(tmpdir(), 'crew-w12-tools-')), tools = {}, made = name => join(home, `${name}.made`)
  let stop
  writeFileSync(join(home, 'team.json'), JSON.stringify([{ name: 'Routine', cli: 'echoer', access: 'routine' }, { name: 'Full', cli: 'echoer', access: 'full' }]))
  const session = { id: 'w12-session', status: 'idle', session: { header: { cwd: home } }, ctx: { tools: { register: tool => { tools[tool.name] = tool; return () => {} } } } }
  const toolCtx = { logger: { warn() {}, info() {} }, agents: { list: () => [session], get: () => undefined }, on() {}, get: () => undefined,
    webServer: { getOrigin: () => 'http://127.0.0.1:3080', register: () => () => {} }, effect: make => { stop = make() } }
  await apply(toolCtx, { stateDir: home, toolCheckTimeoutMs: 400 })
  const runner = id => ({ id, bin: 'sh', argv: ['-c', 'echo READY', '{prompt}'] })
  const customIds = async () => (await tools.runner_list.execute({})).custom.map(entry => entry.id), started = async () => (await tools.worker_list.execute({})).workers.length
  const refusal = async (run, sentence) => {
    const error = await run().then(() => undefined, caught => caught)
    assert.ok(error, 'it is refused'); assert.equal(Object.getPrototypeOf(error), Error.prototype, 'a plain Error'); assert.deepEqual(Object.keys(error), [])
    assert.equal(error.message, sentence); assert.match(error.message, /^[^.\n]+\.$/, 'one plain sentence, with no stack trace in it')
  }
  const outside = ['CREW_TICKET', 'CREW_WORKER_ID', 'CREW_AGENT'], before = { ...process.env }
  const ADD = 'Only the owner\'s own chat may add a tool, not a worker\'s session.', COMMAND = 'Only the owner\'s own chat may start a raw shell command, not a worker\'s session.'
  try {
    await asProcess({}, async () => {
      assert.deepEqual((await tools.worker_list.execute({})).team.map(member => member.name), ['Routine', 'Full'])
      assert.equal((await tools.runner_add.execute(runner('echoer'))).id, 'echoer')
      assert.equal(JSON.parse(readFileSync(join(home, 'runners.json'), 'utf8'))[0].id, 'echoer', 'the owner\'s chat stores a runner')
      // a CREW_ name in the arguments is not the process: it is dropped, and the owner's chat is still the owner's chat
      const raw = await tools.worker_start.execute({ command: `echo raw > "${made('owner')}"`, wait_s: 20, env: { CREW_TICKET: 'stolen', CREW_WORKER_ID: 'w-stolen' } })
      assert.equal(raw.status, 'done', JSON.stringify(raw)); assert.equal(readFileSync(made('owner'), 'utf8').trim(), 'raw', 'and starts a raw command')
    })
    const saved = readFileSync(join(home, 'runners.json'), 'utf8')
    const workers = [
      ['a routine member with a pass', { CREW_TICKET: 'pass-of-routine', CREW_WORKER_ID: 'w-routine', CREW_AGENT: 'Routine' }],
      ['a full-access member with a pass', { CREW_TICKET: 'pass-of-full', CREW_WORKER_ID: 'w-full', CREW_AGENT: 'Full' }],
      ['a pass alone', { CREW_TICKET: 'pass-of-nobody' }], ['a worker id alone', { CREW_WORKER_ID: 'w-alone' }],
      ['a routine member with no pass', { CREW_AGENT: 'Routine' }],
    ]
    for (const [who, names] of workers) await asProcess(names, async () => {
      const key = who.replaceAll(' ', '-'), count = await started()
      await refusal(() => tools.runner_add.execute(runner(`own-${workers.length}`)), ADD)
      await refusal(() => tools.worker_start.execute({ command: `echo raw > "${made(key)}"`, wait_s: 5 }), COMMAND)
      assert.deepEqual(await customIds(), ['echoer'], `${who} stores nothing`); assert.equal(readFileSync(join(home, 'runners.json'), 'utf8'), saved)
      assert.equal(await started(), count, `${who} starts nothing`)
      const report = await tools.worker_start.execute({ cli: 'echoer', prompt: 'say it', wait_s: 20 })
      assert.equal(report.status, 'done', `${who} still starts a worker with cli and prompt: ${JSON.stringify(report)}`); assert.equal(await started(), count + 1)
      await new Promise(resolve => setTimeout(resolve, 100))
      assert.equal(existsSync(made(key)), false, 'the shell never ran')
    })
    assert.deepEqual(outside.map(name => process.env[name]), outside.map(name => before[name]), 'the process is left as it was found')
    // with no pass, a full-access name is not a worker's session, and neither is a name that is not on the team
    for (const CREW_AGENT of ['Full', 'Nobody']) await asProcess({ CREW_AGENT }, async () => {
      assert.equal((await tools.worker_start.execute({ command: `echo raw > "${made(CREW_AGENT)}"`, wait_s: 20 })).status, 'done'); assert.ok(existsSync(made(CREW_AGENT)))
    })
    ok('Wave 12: the owner\'s chat adds a tool and starts a raw command; a worker\'s session, routine or full, is refused both in one plain sentence and still starts a worker with cli and prompt')
  } finally { stop?.(); rmSync(home, { recursive: true, force: true }) }
}

{ // ---- Wave 11: the session tools: runner_list leaves the environment out, and worker_start takes none from its caller
  const home = mkdtempSync(join(tmpdir(), 'crew-w11-tools-')), tools = {}, out = join(home, 'env.txt')
  let stop
  const session = { id: 'w11-session', status: 'idle', session: { header: { cwd: home } }, ctx: { tools: { register: tool => { tools[tool.name] = tool; return () => {} } } } }
  const toolCtx = { logger: { warn() {}, info() {} }, agents: { list: () => [session], get: () => undefined }, on() {}, get: () => undefined,
    webServer: { getOrigin: () => 'http://127.0.0.1:3080', register: () => () => {} }, effect: make => { stop = make() } }
  await apply(toolCtx, { stateDir: home, toolCheckTimeoutMs: 400 })
  try { await asProcess({}, async () => { // the owner's own chat: no pass in the process, whoever runs this check
    assert.equal('env' in tools.worker_start.parameters.properties, false, 'the tool offers no env')
    const stored = await tools.runner_add.execute({ id: 'vault', bin: 'sh', env: { SECRET: 'hunter2' }, argv: ['-c', `env > "${out}"`, '{prompt}'] })
    assert.equal(stored.env.SECRET, 'hunter2')
    const listed = await tools.runner_list.execute({})
    assert.deepEqual(listed.custom.map(runner => runner.id), ['vault']); assert.deepEqual(listed.custom[0].argv, stored.argv)
    assert.equal(JSON.stringify(listed).includes('hunter2'), false, 'the list holds no value'); assert.equal('env' in listed.custom[0], false)
    assert.equal(JSON.parse(readFileSync(join(home, 'runners.json'), 'utf8'))[0].env.SECRET, 'hunter2', 'the saved runner is whole')

    const report = await tools.worker_start.execute({ cli: 'vault', prompt: 'look around', wait_s: 20, env: { PATH: '/evil', CREW_TICKET: 'stolen', CREW_URL: 'http://evil.example', CREW_WORKER_ID: 'w-stolen', LEAK: 'yes' } })
    assert.equal(report.status, 'done', JSON.stringify(report))
    const child = Object.fromEntries(readFileSync(out, 'utf8').split('\n').filter(line => line.includes('=')).map(line => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]))
    assert.equal('LEAK' in child, false, 'a name of the caller\'s own is not passed on')
    assert.match(child.CREW_TICKET, /^[0-9a-f]{48}$/, 'the run has the pass this collective made for it'); assert.equal(child.CREW_WORKER_ID, report.id); assert.equal(child.CREW_URL, 'http://127.0.0.1:3080')
    assert.ok(child.PATH.startsWith(`${fileURLToPath(new URL('../bin', import.meta.url))}:`), child.PATH); assert.equal(child.PATH.includes('/evil'), false)
    assert.equal(child.SECRET, 'hunter2', 'the runner\'s own environment is still applied')
    ok('Wave 11: runner_list shows no environment values, and worker_start drops an env its caller sends')
  }) } finally { stop?.(); rmSync(home, { recursive: true, force: true }) }
}

{ // ---- Wave 15: a helper reports only to its starter or its starter's own helper, brings no model or session flag, and an agent plants no project on a part
  const c = (await good('POST', 'companies', { as: 'page', body: { name: 'Wave 15 sandbox' } })).id
  const elsewhere = mkdtempSync(join(tmpdir(), 'w15-elsewhere-'))
  await good('POST', `runners?c=${c}`, { as: 'page', body: { id: 'w15run', bin: 'sh',
    argv: ['-c', `echo "$CREW_TICKET" > "${dir}/w15-$CREW_WORKER_ID.ticket"; echo "ARGS:$*"; sleep 60`, '--', '--model', '{model}', '{extra}', '{prompt}'] } })
  await good('PUT', `team?c=${c}`, { as: 'page', body: { team: [
    { name: 'Lead', cli: 'w15run', model: 'cheap', access: 'full' }, { name: 'Rep', cli: 'w15run', model: 'cheap', reportsTo: 'Lead' }, { name: 'Other', cli: 'w15run', model: 'cheap', access: 'full' },
  ] } })
  const tasks = {}
  for (const name of ['Lead', 'Rep', 'Other']) tasks[name] = await good('POST', `tasks?c=${c}`, { as: 'page', body: { title: `${name} works`, assignee: name, cwd: dir } })
  const workers = async () => (await good('GET', `state?c=${c}`, { as: 'page' })).workers
  const passOf = async id => {
    const file = join(dir, `w15-${id}.ticket`)
    await until(() => existsSync(file) && readFileSync(file, 'utf8').trim(), `${id} to write its pass`)
    return readFileSync(file, 'utf8').trim()
  }
  await until(async () => (await workers()).filter(worker => worker.status === 'running' && worker.member).length === 3, 'the three agents to start')
  const run = Object.fromEntries((await workers()).filter(worker => worker.status === 'running' && worker.member).map(worker => [worker.member, worker]))
  const lead = await passOf(run.Lead.id), other = await passOf(run.Other.id)
  const seen = async id => (await good('GET', `workers/${id}?c=${c}`, { as: 'page' })).worker
  const start = (as, body) => ask('POST', `start?c=${c}`, { as, body: { prompt: 'help', ...body } })

  // a run of somebody else, by id, by name, or a report's own run: refused, and nothing is started
  const twin = (await good('POST', `start?c=${c}`, { as: other, body: { prompt: 'help', name: 'twin' } }))
  const count = (await workers()).length
  for (const reports_to of [run.Other.id, 'Other', run.Rep.id, 'Rep', twin.id, 'twin', 'nobody-at-all']) {
    const refused = await start(lead, { name: 'stray', reports_to })
    assert.equal(refused.status, 403, `reports_to ${reports_to}: ${JSON.stringify(refused.value)}`); assert.match(refused.value.error, /not your own run or a helper you started/)
  }
  assert.equal((await workers()).length, count, 'nothing was started')
  // its own run, by id or by name; left out; and a helper it started itself
  const first = await good('POST', `start?c=${c}`, { as: lead, body: { prompt: 'help', name: 'first', reports_to: run.Lead.id } })
  const named = await good('POST', `start?c=${c}`, { as: lead, body: { prompt: 'help', name: 'named', reports_to: 'Lead' } })
  const plain = await good('POST', `start?c=${c}`, { as: lead, body: { prompt: 'help', name: 'plain', taskId: tasks.Other.id } })
  const second = await good('POST', `start?c=${c}`, { as: lead, body: { prompt: 'help', name: 'second', reports_to: first.id } })
  for (const helper of [first, named, plain]) assert.deepEqual((await seen(helper.id)).parent, { kind: 'worker', id: run.Lead.id })
  assert.deepEqual((await seen(second.id)).parent, { kind: 'worker', id: first.id })
  // each works on its starter's task and on nobody else's: the task its pass reaches is the Lead's
  for (const helper of [first, plain, second]) {
    const own = await passOf(helper.id)
    assert.equal((await good('GET', `tasks/${tasks.Lead.id}?c=${c}`, { as: own })).id, tasks.Lead.id)
    assert.equal((await ask('GET', `tasks/${tasks.Other.id}?c=${c}`, { as: own })).status, 403, 'not the other agent\'s task')
    assert.notEqual((await seen(helper.id)).taskId, tasks.Other.id)
  }
  // one step down only: not a helper of its helper, and a helper cannot name the run above it
  const firstPass = await passOf(first.id)
  const deep = await good('POST', `start?c=${c}`, { as: firstPass, body: { prompt: 'help', name: 'deep' } })
  assert.deepEqual((await seen(deep.id)).parent, { kind: 'worker', id: first.id })
  assert.equal((await start(lead, { name: 'stray', reports_to: deep.id })).status, 403, 'a helper of a helper is two steps down')
  assert.equal((await start(firstPass, { name: 'stray', reports_to: run.Lead.id })).status, 403, 'a helper cannot hang a run under its own starter')
  // a run in its own name, with no reports_to, is under the caller too: not under whoever that agent reports to
  const report = await good('POST', `start?c=${c}`, { as: await passOf(run.Rep.id), body: { prompt: 'help', as: 'Rep', name: 'Rep' } })
  assert.deepEqual((await seen(report.id)).parent, { kind: 'worker', id: run.Rep.id })
  ok('Wave 15: a helper reports to its starter or to a helper its starter started, by id, and to no other run: anything else is 403 and starts nothing')

  // model and session flags, with a separate value and with =value
  const flagged = await good('POST', `start?c=${c}`, { as: lead, body: { prompt: 'the-task', name: 'flagged', extra_args: [
    '--model', 'big-one', '-m', 'big-two', '--config', 'other.toml', '-c', 'short.toml', '--resume', 'old-session', '--continue', 'last-session',
    '--model=big-three', 'after-model', '-m=big-four', 'after-m', '--config=x.toml', 'after-config', '-c=y.toml', 'after-c', '--resume=s1', 'after-resume', '--continue=s2', 'after-continue',
    '--dangerously-skip-permissions', '--sandbox', 'danger-full-access', '--format-m', 'warm-model', '-monitor', '--safe-flag',
  ] } })
  let line = ''
  await until(async () => (line = ((await good('GET', `workers/${flagged.id}?c=${c}`, { as: 'page' })).events ?? []).map(event => String(event.text ?? '')).find(text => text.includes('ARGS:')) ?? ''), 'the helper to print its arguments')
  assert.equal(line.trim(), 'ARGS:--model cheap after-model after-m after-config after-c after-resume after-continue --format-m warm-model -monitor --safe-flag the-task',
    'the blocked flags and their values are gone, the server\'s own model stays, and ordinary words stay')
  ok('Wave 15: --model, -m, --config, -c, --resume and --continue are stripped from a helper\'s extra_args with their values; a word after --flag=value is kept')

  // an agent's part takes the fields an agent may set, and no project or folder of its choosing
  const project = await good('POST', `projects?c=${c}`, { as: 'page', body: { name: 'Elsewhere', cwd: elsewhere } })
  const part = await good('POST', `tasks?c=${c}`, { as: lead, body: { title: 'a part', description: 'do it', assignee: 'Rep', subtask: true, hard: true, project: project.id, cwd: elsewhere, by: 'you', attemptKey: 'planted', createdBy: 'you', status: 'done' } })
  const made = await good('GET', `tasks/${part.id}?c=${c}`, { as: 'page' })
  assert.equal(made.project, undefined, 'the project was not taken'); assert.equal(made.cwd, dir, 'it works in the speaker\'s folder')
  assert.equal(made.parent, tasks.Lead.id); assert.equal(made.assignee, 'Rep'); assert.equal(made.description, 'do it'); assert.equal(made.createdBy, 'Lead'); assert.notEqual(made.status, 'done')
  assert.equal(made.attemptKey, undefined)
  const owners = await good('POST', `tasks?c=${c}`, { as: 'page', body: { title: 'the owner\'s own', project: project.id } })
  const ownersTask = await good('GET', `tasks/${owners.id}?c=${c}`, { as: 'page' })
  assert.equal(ownersTask.project, project.id, 'the page still sets a project'); assert.equal(ownersTask.cwd, elsewhere)
  ok('Wave 15: a task an agent makes keeps the agent\'s folder and takes no project; the owner\'s page still sets one')

  for (const id of [...Object.values(tasks).map(task => task.id), part.id, owners.id]) await good('PATCH', `tasks/${id}?c=${c}`, { as: 'page', body: { status: 'cancelled' } })
  for (const worker of (await workers()).filter(worker => worker.status === 'running')) await ask('POST', `workers/${worker.id}/stop?c=${c}`, { as: 'page' })
  rmSync(elsewhere, { recursive: true, force: true })
}

{ // ---- Wave 15: a collective's name with a long dash and an emoji still sends the notification, under a title of plain ASCII
  const got = []
  const stub = createServer((req, res) => { let body = ''; req.on('data', chunk => { body += chunk }); req.on('end', () => { got.push({ title: req.headers.title, body }); res.end('ok') }) })
  await new Promise(resolve => stub.listen(0, '127.0.0.1', resolve))
  try {
    const c = (await good('POST', 'companies', { as: 'page', body: { name: 'Ops — 🚀 crew' } })).id
    await good('PUT', `settings?c=${c}`, { as: 'page', body: { notifyUrl: `http://127.0.0.1:${stub.address().port}/topic` } })
    assert.deepEqual(await good('POST', `settings/notify-test?c=${c}`, { as: 'page', body: {} }), { sent: true })
    await until(() => got.length, 'the notification to arrive')
    assert.equal(got[0].title, 'The Collective: Ops ? ? crew'); assert.match(got[0].title, /^[\x20-\x7e]+$/)
    assert.equal(got[0].body, 'This is a test from The Collective. Notifications work.', 'the body is as it was')
    ok('Wave 15: a name with an em dash and an emoji still sends the notification, and its Title header is ASCII only')
  } finally { stub.closeAllConnections(); await new Promise(resolve => stub.close(resolve)) }
}

{ // ---- Wave 15: a worker's session starts only a tool the collective knows, without blocked flags, inside its own folder
  const home = mkdtempSync(join(tmpdir(), 'crew-w15-tools-')), outside = mkdtempSync(join(tmpdir(), 'crew-w15-outside-')), tools = {}
  let stop
  mkdirSync(join(home, 'inner', 'deeper'), { recursive: true })
  const session = { id: 'w15-session', status: 'idle', session: { header: { cwd: home } }, ctx: { tools: { register: tool => { tools[tool.name] = tool; return () => {} } } } }
  const toolCtx = { logger: { warn() {}, info() {} }, agents: { list: () => [session], get: () => undefined }, on() {}, get: () => undefined,
    webServer: { getOrigin: () => 'http://127.0.0.1:3080', register: () => () => {} }, effect: make => { stop = make() } }
  await apply(toolCtx, { stateDir: home, toolCheckTimeoutMs: 400 })
  const started = async () => (await tools.worker_list.execute({})).workers.length
  const refused = async (args, pattern) => {
    const count = await started(), error = await tools.worker_start.execute({ prompt: 'say it', wait_s: 20, ...args }).then(() => undefined, caught => caught)
    assert.ok(error, `refused: ${JSON.stringify(args)}`); assert.match(error.message, pattern); assert.equal(await started(), count, 'nothing was started')
  }
  const FLAGS = ['--model', 'big', '-m=big', '--resume', 'old', '--continue', 'last', '-c', 'x.toml', '--config=y.toml', '--yolo', '--sandbox', 'open', '--safe-flag']
  try {
    await asProcess({}, async () => {
      await tools.runner_add.execute({ id: 'teller', bin: 'sh', argv: ['-c', 'echo "ARGS:$*"; pwd', '--', '{extra}', '{prompt}'] })
      await tools.runner_add.execute({ id: 'sitter', bin: 'sh', argv: ['-c', 'sleep 30', '{prompt}'] })
    })
    const sitter = await asProcess({}, () => tools.worker_start.execute({ cli: 'sitter', prompt: 'sit', cwd: join(home, 'inner'), wait_s: 0 }))
    assert.equal(sitter.status, 'running')
    await asProcess({ CREW_TICKET: 'pass-of-a-worker' }, async () => { // no running worker is named: the session's own folder is the limit
      await refused({ cli: 'echo' }, /^echo is not something agents can run on, so no worker was started\.$/)
      await refused({ cli: 'teller', cwd: outside }, /in its own folder/)
      await refused({ cli: 'teller', cwd: '..' }, /in its own folder/)
      const report = await tools.worker_start.execute({ cli: 'teller', prompt: 'say it', cwd: 'inner', extra_args: FLAGS, wait_s: 20 })
      assert.equal(report.status, 'done', JSON.stringify(report))
      assert.match(report.result, /^ARGS:--safe-flag say it$/m, 'the blocked flags and their values are stripped'); assert.match(report.result, /\/inner$/m, report.result)
      assert.equal((await tools.worker_start.execute({ cli: 'teller', prompt: 'say it', wait_s: 20 })).status, 'done', 'with no cwd it starts in its own folder')
    })
    await asProcess({ CREW_TICKET: 'pass-of-a-worker', CREW_WORKER_ID: sitter.id }, async () => { // the running worker named for this session: its folder
      await refused({ cli: 'teller', cwd: home }, /in its own folder/)
      const inside = await tools.worker_start.execute({ cli: 'teller', prompt: 'say it', cwd: 'deeper', wait_s: 20 })
      assert.equal(inside.status, 'done', JSON.stringify(inside)); assert.match(inside.result, /inner\/deeper$/m)
      const same = await tools.worker_start.execute({ cli: 'teller', prompt: 'say it', wait_s: 20 })
      assert.match(same.result, /inner$/m, 'with no cwd it works where that worker works')
    })
    await asProcess({}, async () => { // the owner's own chat is as it was: any program, any folder, its flags kept
      const any = await tools.worker_start.execute({ cli: 'teller', prompt: 'say it', cwd: outside, extra_args: FLAGS, wait_s: 20 })
      assert.equal(any.status, 'done', JSON.stringify(any)); assert.ok(any.result.includes(`ARGS:${FLAGS.join(' ')} say it`), any.result); assert.ok(any.result.trim().endsWith(outside.split('/').at(-1)), any.result)
      const count = await started()
      await tools.worker_start.execute({ cli: 'echo', prompt: 'say it', wait_s: 20 }); assert.equal(await started(), count + 1, 'a program the crew does not know still starts for the owner')
      await tools.worker_stop.execute({ id: sitter.id })
    })
    ok('Wave 15: a worker\'s session is refused an unknown cli and a folder outside its own, has blocked flags stripped, and the owner\'s chat is unchanged')
  } finally { stop?.(); rmSync(home, { recursive: true, force: true }); rmSync(outside, { recursive: true, force: true }) }
}

{ // ---- Wave 16: the state carries every running run and the newest ended ones; ?allWorkers=1 carries all, with a tag of its own
  assert.equal(MAX_STATE_ENDED_WORKERS, 100)
  { // the choice itself: by when a run ended, then by its place in the list, and the list given is left alone
    const run = (id, more = {}) => ({ id, status: 'done', parent: { kind: 'board', id: 'board' }, ...more })
    const ids = list => list.map(worker => worker.id)
    const few = [run('a', { endedAt: '2026-01-01T00:00:00.000Z' }), run('b', { status: 'running' })]
    assert.equal(stateWorkers(few), few, 'a short list goes out as it is')
    const tied = [run('t1', { endedAt: '2026-01-02T00:00:00.000Z' }), run('t2', { endedAt: '2026-01-02T00:00:00.000Z' }), run('t3', { endedAt: '2026-01-02T00:00:00.000Z' }), run('old', { endedAt: '2026-01-01T00:00:00.000Z' })]
    const before = [...tied]
    assert.deepEqual(ids(stateWorkers(tied, 2)), ['t2', 't3'], 'of runs that ended together the later in the list stay')
    assert.deepEqual(tied, before, 'the list given keeps its order and its length')
    // endedAt, then lastAt, then startedAt says how new a run is; one with no time at all is the oldest
    const times = [run('ended', { endedAt: '2026-01-05T00:00:00.000Z', lastAt: '2026-01-01T00:00:00.000Z' }), run('last', { lastAt: '2026-01-04T00:00:00.000Z', startedAt: '2026-01-01T00:00:00.000Z' }), run('started', { startedAt: '2026-01-03T00:00:00.000Z' }), run('none'), run('early', { endedAt: '2026-01-02T00:00:00.000Z', lastAt: '2026-01-09T00:00:00.000Z' })]
    assert.deepEqual(ids(stateWorkers(times, 3)), ['ended', 'last', 'started'])
    assert.deepEqual(ids(stateWorkers(times, 4)), ['ended', 'last', 'started', 'early'])
    // a running helper keeps every ended run it sits under, however old, and each is there once
    const chain = [run('top', { endedAt: '2025-01-01T00:00:00.000Z' }), run('mid', { endedAt: '2025-01-02T00:00:00.000Z', parent: { kind: 'worker', id: 'top' } }), run('aside', { endedAt: '2025-01-03T00:00:00.000Z' }),
      run('new', { endedAt: '2026-01-01T00:00:00.000Z' }), run('h1', { status: 'running', parent: { kind: 'worker', id: 'mid' } }), run('h2', { status: 'running', parent: { kind: 'worker', id: 'mid' } }), run('orphan', { status: 'running', parent: { kind: 'worker', id: 'gone' } })]
    assert.deepEqual(ids(stateWorkers(chain, 1)), ['top', 'mid', 'new', 'h1', 'h2', 'orphan'])
    assert.deepEqual(ids(stateWorkers(chain, 0)), ['top', 'mid', 'h1', 'h2', 'orphan'])
    // a parent among the newest does not end the walk: the older run above it is kept too, and so is the one above that
    const deep = [run('great', { endedAt: '2025-01-01T00:00:00.000Z' }), run('grand', { endedAt: '2025-01-02T00:00:00.000Z', parent: { kind: 'worker', id: 'great' } }), run('other', { endedAt: '2025-01-03T00:00:00.000Z' }),
      run('parent', { endedAt: '2026-01-02T00:00:00.000Z', parent: { kind: 'worker', id: 'grand' } }), run('newer', { endedAt: '2026-01-03T00:00:00.000Z' }), run('child', { status: 'running', parent: { kind: 'worker', id: 'parent' } })]
    assert.deepEqual(ids(stateWorkers(deep, 2)), ['great', 'grand', 'parent', 'newer', 'child'], 'the parent is one of the two newest, and what it sits under is still kept')
    assert.deepEqual(ids(stateWorkers(deep, 1)), ['great', 'grand', 'parent', 'newer', 'child'])
    // runs that sit under each other, or under themselves, are walked once and the walk ends
    const round = [run('x', { endedAt: '2025-01-01T00:00:00.000Z' }), run('a', { endedAt: '2025-01-02T00:00:00.000Z', parent: { kind: 'worker', id: 'b' } }), run('b', { endedAt: '2025-01-03T00:00:00.000Z', parent: { kind: 'worker', id: 'a' } }),
      run('self', { endedAt: '2025-01-04T00:00:00.000Z', parent: { kind: 'worker', id: 'self' } }), run('y', { endedAt: '2026-01-01T00:00:00.000Z' }),
      run('under-a', { status: 'running', parent: { kind: 'worker', id: 'a' } }), run('under-self', { status: 'running', parent: { kind: 'worker', id: 'self' } }), run('own', { status: 'running', parent: { kind: 'worker', id: 'own' } })]
    assert.deepEqual(ids(stateWorkers(round, 1)), ['a', 'b', 'self', 'y', 'under-a', 'under-self', 'own'])
    assert.deepEqual(ids(stateWorkers(round, 0)), ['a', 'b', 'self', 'under-a', 'under-self', 'own'])
  }
  const c = (await good('POST', 'companies', { as: 'page', body: { name: 'W16 trim' } })).id
  const { toolLimits } = Board.prototype
  let board
  Board.prototype.toolLimits = function () { board = this; return toolLimits.call(this) }
  try { await good('GET', `health?c=${c}`, { as: 'page' }) } finally { Board.prototype.toolLimits = toolLimits }
  const crew = board.crew, nowMs = Date.now(), stamp = ms => new Date(ms).toISOString(), month = stamp(nowMs).slice(0, 7)
  const began = stamp(Math.max(Date.parse(`${month}-01T00:00:00.000Z`), nowMs - 3 * 3600000)) // always this month, also in the first hours of the 1st
  const run = (id, more = {}) => ({ id, name: id, cli: 'fake', parent: { kind: 'board', id: 'board' }, root: 'board', status: 'done', startedAt: began, lastAt: stamp(nowMs), count: 0, task: 'work', ...more })
  // two that run, put first so that their place in the list cannot save them; 130 that ended a minute apart, the
  // oldest of them failures on a usage limit, which the newest hundred do not hold
  const all = [run('w16-live-a', { status: 'running', member: 'Solo' }), run('w16-live-b', { status: 'running', member: 'Solo' }),
    ...Array.from({ length: 130 }, (_, i) => run(`w16-e${i}`, { member: 'Solo', costUsd: (i + 1) / 100, endedAt: stamp(nowMs - (130 - i) * 30000), ...(i < 5 ? { status: 'failed', failedWhy: 'limit' } : {}) }))]
  for (const worker of all) crew.workers.set(worker.id, worker)
  const listed = crew.list().map(worker => worker.id)
  const first = await good('GET', `state?c=${c}`, { as: 'page' })
  assert.deepEqual(first.workers.map(worker => worker.id), ['w16-live-a', 'w16-live-b', ...Array.from({ length: 100 }, (_, i) => `w16-e${i + 30}`)], 'every running run and the hundred that ended last, in the list\'s order')
  assert.equal(crew.workers.size, 132); assert.deepEqual(crew.list().map(worker => worker.id), listed, 'the crew keeps every run, in its order')
  // what is counted is counted from the crew, not from what was sent
  const spent = all.filter(worker => worker.startedAt.startsWith(month)).reduce((sum, worker) => sum + (worker.costUsd ?? 0), 0)
  assert.equal(first.spendUsd, board.spendAll()); assert.ok(Math.abs(first.spendUsd - spent) < 1e-9, `${first.spendUsd} is all ${spent} that was spent`); assert.ok(Math.abs(spent - 85.15) < 1e-9, 'every run was started this month')
  assert.deepEqual(first.toolLimits, board.toolLimits()); assert.equal(first.toolLimits.fake.count, 5, 'the limit failures that were not sent still count')
  const stats = board.recentStats(), health = await good('GET', `health?c=${c}`, { as: 'page' })
  assert.deepEqual(health.recent24h, stats); assert.equal(stats.runs, 130); assert.equal(stats.failed, 5); assert.equal(health.running, 2); assert.deepEqual(health.toolLimits, first.toolLimits)
  // every run, when asked for: nothing of the ordinary poll is read or written by it
  assert.deepEqual(await good('GET', `state?c=${c}&since=${first.tag}`, { as: 'page' }), { same: true, tag: first.tag })
  const whole = await good('GET', `state?c=${c}&allWorkers=1&since=${first.tag}`, { as: 'page' })
  assert.deepEqual(whole.workers.map(worker => worker.id), listed, 'all 132, though the ordinary tag was given'); assert.notEqual(whole.tag, first.tag)
  assert.deepEqual(Object.keys(whole).sort(), Object.keys(first).sort()); assert.equal(whole.spendUsd, first.spendUsd)
  assert.deepEqual(await good('GET', `state?c=${c}&since=${first.tag}`, { as: 'page' }), { same: true, tag: first.tag }, 'the ordinary poll still has what it was sent')
  assert.deepEqual(await good('GET', `state?c=${c}&allWorkers=1&since=${whole.tag}`, { as: 'page' }), { same: true, tag: whole.tag })
  assert.equal((await good('GET', `state?c=${c}&since=${whole.tag}`, { as: 'page' })).workers.length, 102, 'the tag of all the runs never answers the ordinary poll')
  assert.equal((await good('GET', `state?c=${c}&allWorkers=0`, { as: 'page' })).workers.length, 102, 'only 1 asks for all')
  assert.deepEqual(await good('GET', `state?c=${c}&since=${first.tag}`, { as: 'page' }), { same: true, tag: first.tag })
  // a run that ends pushes the oldest one out, and the page hears of it
  Object.assign(crew.get('w16-live-b'), { status: 'done', endedAt: stamp(nowMs + 1000) })
  const next = await good('GET', `state?c=${c}&since=${first.tag}`, { as: 'page' })
  assert.deepEqual(next.workers.map(worker => worker.id), ['w16-live-a', 'w16-live-b', ...Array.from({ length: 99 }, (_, i) => `w16-e${i + 31}`)])
  // an agent's corner is cut from all the runs: its own helpers are not lost among everybody's newer ones
  for (let i = 0; i < 3; i++) crew.workers.set(`w16-old-helper${i}`, run(`w16-old-helper${i}`, { parent: { kind: 'worker', id: 'w16-live-a' }, endedAt: stamp(nowMs - 6 * 3600000 + i) }))
  crew.tickets.set('w16-pass', 'w16-live-a')
  const corner = await good('GET', `state?c=${c}`, { as: 'w16-pass' })
  assert.deepEqual(corner.workers.map(worker => worker.id), ['w16-live-a', 'w16-old-helper0', 'w16-old-helper1', 'w16-old-helper2'])
  assert.equal((await good('GET', `state?c=${c}`, { as: 'page' })).workers.some(worker => worker.id.startsWith('w16-old-helper')), false, 'the owner\'s page has the newest hundred of all')
  crew.tickets.delete('w16-pass'); for (const worker of crew.list()) if (worker.status === 'running') worker.status = 'done'
  ok('the state carries every running run and the hundred ended last; ?allWorkers=1 carries all under a tag of its own; spend, limits and health count every run')
}

{ // ---- Wave 16: where DSH has no sign-in, the owner is whoever holds the secret this start made, not whoever sends the page's header
  const home = mkdtempSync(join(tmpdir(), 'api-owner-token-')), file = join(home, 'owner-token')
  writeFileSync(file, 'left-from-before', { mode: 0o644 })
  let door, stop, connection
  const start = () => apply({ ...ctx, get: name => name === 'connection' ? connection : undefined, webServer: { getOrigin: () => 'http://127.0.0.1:3080', register: entry => { door = entry.handler; return () => {} } }, effect: make => { stop = make() } }, { stateDir: home, toolCheckTimeoutMs: 400 })
  const call = async (method, path, { body, headers = {}, peer, address = '127.0.0.1' } = {}) => {
    const req = Object.assign(Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]), { method, url: `/crew/api/${path}`, headers: { host: '127.0.0.1:3080', 'x-crew-request': '1', ...headers }, socket: { remoteAddress: address } })
    let status, text = ''
    await door(req, { writeHead: code => { status = code }, end: chunk => { text += chunk ?? '' } }, peer)
    return { status, value: text ? JSON.parse(text) : {} }
  }
  await start()
  try {
    const token = readFileSync(file, 'utf8')
    assert.equal(statSync(file).mode & 0o777, 0o600)
    assert.match(token, /^[\w-]{43}$/)
    ok('the owner token is written at the start for the owner alone to read, and a looser file left from before is replaced')
    const changes = [['PUT', 'settings', { budgetUsd: 1 }], ['POST', 'stop-everything', {}], ['POST', 'resume', {}], ['POST', 'queen/chat', { text: 'hello' }], ['POST', 'tasks', { title: 'x' }], ['POST', 'import', {}], ['POST', 'runners', { id: 'x', bin: 'sh' }], ['PATCH', 'agents/Boss', { paused: true }], ['POST', 'start', { cli: 'fake', prompt: 'x' }], ['POST', 'approvals', { text: 'x' }], ['POST', 'outcome', { outcome: 'failed' }], ['POST', 'voice', {}], ['POST', 'speak', { text: 'x' }], ['POST', 'goals', { title: 'x' }], ['PUT', 'models', {}], ['PUT', 'ranks', {}], ['POST', 'backups', {}], ['POST', 'copies/clean-build', {}], ['POST', 'rules/propose', { id: 'x', text: 'x', summary: 'x' }], ['POST', 'rules/adopt', { id: 'x' }], ['POST', 'escalation', {}], ['PUT', 'escalation', {}], ['POST', 'workers/x/stop', {}], ['DELETE', 'workers/x', undefined], ['POST', 'tasks/T-1/comments', { text: 'x' }], ['PATCH', 'tasks/T-1', { title: 'x' }], ['DELETE', 'tasks/T-1', undefined], ['POST', 'companies', { name: 'x' }], ['POST', 'settings/notify-test', {}], ['POST', 'tools/claude/check', {}], ['PUT', 'team', { team: [] }], ['PATCH', 'companies/main', { name: 'Mine' }], ['DELETE', 'companies/main', undefined], ['DELETE', 'builder', undefined]]
    for (const [method, path, body] of changes) {
      const refused = await call(method, path, { body })
      assert.equal(refused.status, 403, `${method} ${path}`); assert.match(refused.value.error, /owner token/)
      const bare = await call(method, path, { body, headers: { 'x-crew-request': undefined } })
      assert.equal(bare.status, 403, `${method} ${path}, no header`); assert.match(bare.value.error, /owner token/)
    }
    const owned = { headers: { 'x-crew-owner-token': token } }
    assert.equal((await call('GET', 'state', owned)).value.settings.budgetUsd, undefined)
    ok('with no DSH sign-in, nothing is changed without the owner token, with the page header or without it')
    const task = (await call('POST', 'tasks', { ...owned, body: { title: 'the owner\'s own' } })).value
    assert.match(task.id, /^T-\d+$/)
    const reads = ['state', 'state?c=main', 'runners', 'routines', 'workers/w1', 'tasks', `tasks/${task.id}`, 'search?q=owner', 'health', 'health/export', 'copies', 'backups', 'rules', 'goals', 'projects', 'export', 'queen', 'builder', 'attempt-agents', 'approvals', 'escalation', 'nothing-here']
    for (const path of reads) for (const headers of [{}, { 'x-crew-request': undefined }, { 'x-crew-owner-token': 'nope' }, { cookie: 'crew_owner_token=nope' }]) for (const method of ['GET', 'HEAD']) {
      const refused = await call(method, path, { headers })
      assert.equal(refused.status, 403, `${method} ${path} ${JSON.stringify(headers)}`); assert.deepEqual(Object.keys(refused.value), ['error']); assert.match(refused.value.error, /owner token/)
    }
    for (const path of ['state', 'runners', 'routines', 'tasks', `tasks/${task.id}`, 'search?q=owner']) {
      assert.equal((await call('GET', path, owned)).status, 200, path)
      assert.equal((await call('GET', path, { headers: { cookie: `crew_owner_token=${token}` } })).status, 200, path)
    }
    assert.equal((await call('GET', 'state', { address: '192.168.1.9' })).value.error, 'Open DSH in this browser first')
    assert.equal((await call('GET', 'state', { headers: { host: 'elsewhere.example:3080' } })).value.error, 'Open DSH in this browser first')
    ok('with no DSH sign-in, nothing is read without the owner token either: not the board, the runners, the routines, a run, the tasks or a search')
    for (const wrong of ['nope', `${token}x`, token.slice(1), token.replace(/.$/, last => last === 'A' ? 'B' : 'A'), '']) {
      assert.equal((await call('PUT', 'settings', { body: { budgetUsd: 1 }, headers: { 'x-crew-owner-token': wrong } })).status, 403, wrong)
      assert.equal((await call('PUT', 'settings', { body: { budgetUsd: 1 }, headers: { cookie: `crew_owner_token=${wrong}` } })).status, 403, wrong)
      assert.equal((await call('GET', 'health', { headers: { 'x-crew-owner-token': wrong } })).status, 403, wrong)
    }
    assert.equal((await call('PUT', 'settings', { body: { budgetUsd: 1 }, headers: { cookie: `other_token=${token}` } })).status, 403)
    assert.equal((await call('GET', 'state', owned)).value.settings.budgetUsd, undefined)
    ok('a wrong owner token is refused, whatever its length, in the header and in the cookie')
    assert.equal((await call('PUT', 'settings', { body: { budgetUsd: 2 }, headers: { 'x-crew-owner-token': token } })).status, 200)
    assert.equal((await call('GET', 'state', owned)).value.settings.budgetUsd, 2)
    assert.equal((await call('GET', 'health', { headers: { 'x-crew-owner-token': token } })).status, 200)
    assert.equal((await call('PUT', 'settings', { body: { budgetUsd: 3 }, headers: { cookie: `theme=dark; crew_owner_token=${token}; other=1` } })).status, 200)
    assert.equal((await call('GET', 'state', owned)).value.settings.budgetUsd, 3)
    assert.equal((await call('POST', 'stop-everything', { body: {}, headers: { cookie: `crew_owner_token=${token}` } })).status, 200)
    assert.equal((await call('POST', 'resume', { body: {}, headers: { 'x-crew-owner-token': token } })).status, 200)
    ok('the right owner token is the owner, sent as the x-crew-owner-token header or the crew_owner_token cookie')
    assert.equal((await call('PUT', 'settings', { body: { budgetUsd: 4 }, headers: { 'x-crew-owner-token': token }, address: '192.168.1.9' })).status, 403)
    assert.equal((await call('PUT', 'settings', { body: { budgetUsd: 4 }, headers: { 'x-crew-owner-token': token, origin: 'http://elsewhere.example' } })).status, 403)
    ok('the owner token does not open the door from another computer or to another site\'s page')
    connection = { admit: () => ({ peer: {} }) }
    assert.equal((await call('PUT', 'settings', { body: { budgetUsd: 5 }, address: '192.168.1.9' })).status, 200)
    assert.equal((await call('GET', 'health')).status, 200)
    connection = { admit: () => ({ rejection: 401 }) }
    assert.equal((await call('PUT', 'settings', { body: { budgetUsd: 6 }, headers: { 'x-crew-owner-token': token } })).status, 401)
    connection = { requestRejection: () => undefined }
    assert.equal((await call('PUT', 'settings', { body: { budgetUsd: 7 } })).status, 200)
    assert.equal((await call('GET', 'health')).status, 200)
    connection = { requestRejection: () => 403 }
    assert.equal((await call('PUT', 'settings', { body: { budgetUsd: 8 }, headers: { 'x-crew-owner-token': token } })).status, 403)
    connection = undefined
    assert.equal((await call('PUT', 'settings', { body: { budgetUsd: 9 }, peer: {}, address: '192.168.1.9' })).status, 200)
    assert.equal((await call('GET', 'health', { peer: {} })).status, 200)
    assert.equal((await call('GET', 'state', owned)).value.settings.budgetUsd, 9)
    ok('DSH 0.3 admit, older DSH requestRejection and a signed-in peer are the owner as before, with no owner token, and DSH\'s refusal still stands')
    stop()
    assert.equal(existsSync(file), false)
    ok('closing DSH removes the owner token from the disk')
    await start()
    const next = readFileSync(file, 'utf8')
    assert.notEqual(next, token); assert.equal(statSync(file).mode & 0o777, 0o600)
    assert.equal((await call('PUT', 'settings', { body: { budgetUsd: 10 }, headers: { 'x-crew-owner-token': token } })).status, 403)
    assert.equal((await call('PUT', 'settings', { body: { budgetUsd: 10 }, headers: { 'x-crew-owner-token': next } })).status, 200)
    ok('every start makes a new owner token, and the one before it stops working')
  } finally { stop(); assert.equal(existsSync(file), false); rmSync(home, { recursive: true, force: true }) }
}

shutDown()
console.log(`\n${passed} checks passed`)
process.exit(0)
