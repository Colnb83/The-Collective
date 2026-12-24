// A DSH session's choice of collective: remembered across a restart of DSH, and lockable.
// Run with: node test/session.test.mjs
import { ownerToken } from './tidy.mjs'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { apply } from '../lib/index.js'

let passed = 0
const ok = name => { passed++; console.log(`ok   ${name}`) }
const dir = mkdtempSync(join(tmpdir(), 'session-check-'))

/** Start the add-on with one pretend session in it, and hand back that session's tools and the page's door. */
const start = async () => {
  const tools = {}
  let handler, shutDown
  const agent = { id: 'session-one', status: 'idle', session: { header: {} }, ctx: { tools: { register: tool => { tools[tool.name] = tool; return () => {} } } } }
  await apply({
    logger: { warn() {}, info() {} }, agents: { list: () => [agent], get: () => agent }, on() {}, get: () => undefined,
    webServer: { getOrigin: () => 'http://127.0.0.1:3080', register: entry => { handler = entry.handler; return () => {} } },
    effect: make => { shutDown = make() },
  }, { stateDir: dir })
  const page = async (method, path, body) => {
    const req = Object.assign(Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]), { method, url: `/crew/api/${path}`, headers: { host: '127.0.0.1:3080', 'x-crew-request': '1', 'x-crew-owner-token': ownerToken(dir) }, socket: { remoteAddress: '127.0.0.1' } })
    let text = ''
    await handler(req, { writeHead() {}, end: chunk => { text += chunk ?? '' } })
    return JSON.parse(text || '{}')
  }
  return { use: args => tools.company_use.execute(args, {}), make: args => tools.task_create.execute(args, {}), page, stop: () => shutDown() }
}

let dsh = await start()
await dsh.page('POST', 'companies', { name: 'Reverse Works' })
assert.equal((await dsh.use({})).company, 'Main')
assert.equal((await dsh.use({ name: 'Reverse Works', lock: true })).locked, true)
await assert.rejects(() => dsh.use({ name: 'Main' }), /locked to the collective "Reverse Works"/)
assert.equal((await dsh.use({})).company, 'Reverse Works')
ok('a locked session cannot be switched to another collective')
dsh.stop()

dsh = await start() // DSH restarted
assert.deepEqual(await dsh.use({}), { company: 'Reverse Works', locked: true, team: [] })
await dsh.make({ title: 'after the restart' })
assert.equal((await dsh.page('GET', 'state?c=main')).tasks.length, 0)
assert.equal((await dsh.page('GET', 'state?c=reverse-works')).tasks[0].title, 'after the restart')
ok('after a restart the session is still in its collective, and its tasks land there, not in Main')
assert.equal((await dsh.use({ unlock: true })).locked, false)
assert.equal((await dsh.use({ name: 'Main' })).company, 'Main')
ok('unlocking lets it switch again')
dsh.stop()

{ // ---- closed sessions are forgotten after an hour, so the map does not grow for as long as DSH runs
  const HOUR = 60 * 60 * 1000, realNow = Date.now
  let ahead = 0
  Date.now = () => realNow() + ahead // the clock is moved, nobody waits an hour
  const tools = {}, on = {}, live = new Map()
  const agentOf = (id, parentSession) => ({ id, status: 'idle', session: { header: { parentSession } }, ctx: { tools: { register: tool => { (tools[id] ??= {})[tool.name] = tool; return () => {} } } } })
  const open = async (id, parent) => { live.set(id, agentOf(id, parent)); await on['agent/created']({ agent: live.get(id) }) }
  const close = id => { on['agent/disposed']({ agent: live.get(id) }); live.delete(id) }
  let handler, shutDown, home
  const start = async (stateDir, config = {}) => {
    live.clear(); live.set('root', agentOf('root')); home = stateDir
    await apply({
      logger: { warn() {}, info() {} }, agents: { list: () => [...live.values()], get: id => live.get(id) }, on: (name, listener) => { on[name] = listener }, get: () => undefined,
      webServer: { getOrigin: () => 'http://127.0.0.1:3080', register: entry => { handler = entry.handler; return () => {} } },
      effect: make => { shutDown = make() },
    }, { stateDir, ...config })
  }
  const page = async (method, path, body) => {
    const req = Object.assign(Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]), { method, url: `/crew/api/${path}`, headers: { host: '127.0.0.1:3080', 'x-crew-request': '1', 'x-crew-owner-token': ownerToken(home) }, socket: { remoteAddress: '127.0.0.1' } })
    let text = ''
    await handler(req, { writeHead() {}, end: chunk => { text += chunk ?? '' } })
    return JSON.parse(text || '{}')
  }
  const seen = async () => (await page('GET', 'state')).sessions
  const ids = async () => (await seen()).map(session => session.id).sort()
  /** A run under the root session: the state lists only the sessions that have one. */
  const run = async () => {
    await page('POST', 'runners', { id: 'hold', bin: 'sh', argv: ['-c', 'sleep 20', '{prompt}'] })
    await tools.root.worker_start.execute({ cli: 'hold', prompt: 'sit', wait_s: 0 }, {})
  }

  // every session below sits under 'root', which has the run
  await start(mkdtempSync(join(tmpdir(), 'session-prune-')))
  await run()
  await open('young', 'root'); await open('old', 'root'); await open('parent', 'root'); await open('child', 'parent')
  close('old'); close('parent')
  ahead += HOUR - 60000
  close('young')
  assert.deepEqual(await ids(), ['child', 'old', 'parent', 'root', 'young'])
  assert.deepEqual((await seen()).find(session => session.id === 'old'), { id: 'old', parent: 'root', status: 'closed', root: 'root' }, 'and nothing but id, parent, status and root is sent')
  ok('a session closed less than an hour ago is still in the state')

  ahead += 2 * 60000 // 'old' and 'parent' were closed 61 minutes ago, 'young' two
  assert.deepEqual(await ids(), ['child', 'parent', 'root', 'young'])
  ok('a session closed more than an hour ago is forgotten')
  assert.deepEqual((await seen()).find(session => session.id === 'child'), { id: 'child', parent: 'parent', status: 'idle', root: 'root' })
  ok('a closed parent stays for as long as a session under it does, so the root is still found')

  await open('old', 'root') // the same id, opened again
  close('old'); await open('old', 'root')
  ahead += 10 * HOUR
  assert.deepEqual(await ids(), ['child', 'old', 'parent', 'root'])
  ok('an open session is never forgotten however old it is, nor is one that was closed and opened again')

  close('child')
  assert.deepEqual(await ids(), ['child', 'old', 'parent', 'root'], 'the child has only just closed')
  ahead += HOUR
  assert.deepEqual(await ids(), ['old', 'root'])
  ok('the closed parent goes once the child has closed and aged out too')
  shutDown()

  await start(mkdtempSync(join(tmpdir(), 'session-prune-')), { closedSessionTtlMs: 5000 })
  await run()
  await open('brief', 'root'); close('brief')
  ahead += 4000
  assert.deepEqual(await ids(), ['brief', 'root'])
  ahead += 1000
  await open('next', 'root')
  assert.deepEqual(await ids(), ['next', 'root'])
  ok('closedSessionTtlMs sets another age')
  shutDown()
  Date.now = realNow
}
console.log(`${passed} checks passed`)
process.exit(0)
