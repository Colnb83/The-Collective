// A DSH session's choice of collective: remembered across a restart of DSH, and lockable.
// Run with: node test/session.test.mjs
import './tidy.mjs'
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
    const req = Object.assign(Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]), { method, url: `/crew/api/${path}`, headers: { host: '127.0.0.1:3080', 'x-crew-request': '1' }, socket: { remoteAddress: '127.0.0.1' } })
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
console.log(`${passed} checks passed`)
process.exit(0)
