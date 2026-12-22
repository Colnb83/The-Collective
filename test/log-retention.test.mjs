// Log retention follows the workers.json retention rule: when saveNow drops a run record, that run's own ndjson log is
// removed once workers.json is safely written. Retained, running, current-month and unknown logs stay.
// Run with: node test/log-retention.test.mjs
import './tidy.mjs'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Crew } from '../lib/crew.js'

const month = new Date().toISOString().slice(0, 7)
const old = '2020-01-01T00:00:00.000Z'
const current = `${month}-01T00:00:00.000Z`

const make = () => {
  const dir = mkdtempSync(join(tmpdir(), 'log-retention-'))
  const logs = []
  const crew = new Crew({ stateDir: dir, log: message => logs.push(message) })
  const add = (id, startedAt, status = 'done') => {
    const worker = { id, name: id, status, startedAt, count: 0 }
    crew.workers.set(id, worker)
    crew.add(worker, { kind: 'info', text: `${id} started` })
    return worker
  }
  const logPath = id => join(dir, 'logs', `${id}.ndjson`)
  return { dir, logs, crew, add, logPath }
}

{
  const { dir, crew, add, logPath } = make()
  try {
    add('evicted-old', old)
    add('running-old', old, 'running')
    add('month-keep', current)
    for (let index = 0; index < 2000; index++) add(`recent-${index}`, old)
    writeFileSync(logPath('unknown'), '{"n":1}\n')
    assert.ok(existsSync(logPath('evicted-old')), 'the log exists before saveNow')

    crew.saveNow()

    assert.equal(existsSync(logPath('evicted-old')), false, 'the evicted old run lost its log')
    assert.ok(existsSync(logPath('month-keep')), 'a current-month run keeps its log even outside the last 2,000')
    assert.ok(existsSync(logPath('recent-0')), 'the oldest run of the last 2,000 keeps its log')
    assert.ok(existsSync(logPath('recent-1999')), 'the newest run of the last 2,000 keeps its log')
    assert.ok(existsSync(logPath('running-old')), 'an active old run keeps its log')
    assert.ok(existsSync(logPath('unknown')), 'an unknown log is left alone')
    const saved = JSON.parse(readFileSync(join(dir, 'workers.json'), 'utf8')).map(worker => worker.id)
    assert.ok(saved.includes('month-keep') && saved.includes('recent-0') && saved.includes('recent-1999'))
    assert.ok(!saved.includes('evicted-old'), 'the evicted old run is not in workers.json')
  } finally { rmSync(dir, { recursive: true, force: true }) }
  console.log('ok   an old run evicted by the retention rule loses its log; retained, running, current-month and unknown logs stay')
}

{
  const { dir, logs, crew, add, logPath } = make()
  try {
    add('evicted-old', old)
    const ids = ['evicted-old']
    for (let index = 0; index < 2000; index++) { const id = `recent-${index}`; ids.push(id); add(id, old) }
    mkdirSync(join(dir, 'workers.json.tmp'))

    crew.saveNow()

    assert.ok(logs.some(message => /could not save crew state/.test(message)), 'the failed save was reported')
    for (const id of ids) assert.ok(existsSync(logPath(id)), `${id} keeps its log when saving workers.json fails`)
  } finally { rmSync(dir, { recursive: true, force: true }) }
  console.log('ok   a failed workers.json save leaves every log in place')
}
