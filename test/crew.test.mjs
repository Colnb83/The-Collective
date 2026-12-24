// Drives the real Crew class against a throwaway state dir to prove the runner wiring: load, list, add,
// persist, resolve, refuse. No agent is started and the live state is never touched.
// Run with: node test/crew.test.mjs
import './tidy.mjs'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Crew, dshHome, dshModels, dshPatch, keepImportant, killGroup, readLine, startOf } from '../lib/crew.js'
import { MAX_OUTPUT_BYTES } from '../lib/runners.js'

const dir = mkdtempSync(join(tmpdir(), 'crew-check-'))
const crew = new Crew({ stateDir: dir })

assert.deepEqual(crew.runnerIds(), ['claude', 'kimi', 'grok', 'cursor-agent', 'codex', 'agy', 'hermes', 'dsh'])
console.log(`ok   presets: ${crew.runnerIds().join(', ')}`)

crew.addRunner({ id: 'mine', label: 'My Agent', bin: 'mine', argv: ['-p', '{prompt}', '--model', '{model}'] })
assert.ok(crew.runnerIds().includes('mine'), 'the added runner is listed')
assert.equal(crew.runners.length, 1)
console.log('ok   a runner added to a collective is listed')

const reopened = new Crew({ stateDir: dir })
assert.ok(reopened.runnerIds().includes('mine'), 'the added runner came back after a restart')
assert.equal(reopened.runners[0].label, 'My Agent')
console.log('ok   it survives a restart')

let refused
try { crew.addRunner({ id: 'broken', bin: 'broken' }) } catch (error) { refused = error }
assert.match(refused?.message ?? '', /\{prompt\}/)
assert.ok(!crew.runnerIds().includes('broken'), 'a refused runner is not stored')
console.log('ok   a runner that would never receive the task is refused, and not stored')

{ // ---- a running worker's summary says how many minutes it has been quiet; a finished one does not
  const ago = ms => new Date(Date.now() - ms).toISOString()
  const quiet = worker => crew.summary({ id: 'w-quiet', name: 'Builder', task: 'build it', ...worker })
  const minutes = lastAt => Math.max(0, Math.round((Date.now() - Date.parse(lastAt)) / 60000))
  const long = ago(15 * 60000), justNow = ago(4000), ahead = ago(-120000)
  assert.equal(quiet({ status: 'running', lastAt: long }).quietMinutes, minutes(long)); assert.equal(minutes(long), 15)
  assert.equal(quiet({ status: 'running', lastAt: ago(15 * 60000 + 5000) }).quietMinutes, 15, 'a few seconds past 15 is still 15')
  assert.equal(quiet({ status: 'running', lastAt: justNow }).quietMinutes, 0)
  assert.equal(quiet({ status: 'running', lastAt: ahead }).quietMinutes, 0, 'never below 0')
  for (const lastAt of [undefined, '', 'not a time']) assert.ok(!('quietMinutes' in quiet({ status: 'running', lastAt })), 'no real time, no minutes')
  for (const status of ['done', 'failed', 'stopped']) assert.ok(!('quietMinutes' in quiet({ status, lastAt: ago(3600000), endedAt: ago(3500000) })), 'a finished worker carries none')
  const done = { status: 'done', lastAt: ago(3600000), endedAt: ago(3500000) }
  assert.deepEqual(quiet(done), quiet({ ...done }), 'a finished summary does not move with the clock')
  assert.deepEqual(Object.keys(quiet({ status: 'running', lastAt: long })).slice(0, 25), ['id', 'name', 'role', 'member', 'cli', 'model', 'parent', 'root', 'status', 'startedAt', 'endedAt', 'lastAt', 'lastLine', 'exitCode', 'cwd', 'taskId', 'costUsd', 'tokens', 'usage', 'phase', 'phaseAt', 'steps', 'same', 'circling', 'task'])
  console.log(`ok   a running summary carries quietMinutes: ${JSON.stringify(JSON.parse(JSON.stringify(quiet({ status: 'running', lastAt: long }))))}`)
}

// The rule loop, reached the way the host reaches it: through a team member.
crew.setTeam([{ name: 'Builder', role: 'builds things' }, { name: 'Reviewer' }])
assert.equal(crew.rulesOf('Builder').sections.length, 0)
const made = crew.proposeRule('Builder', { summary: 'rewrote the whole file again', edits: [{ op: 'add', id: 'small-diffs', text: 'Change only the lines the task names.' }] })
assert.equal(crew.ruleSummary().find(entry => entry.name === 'Builder').waiting, 1)
assert.equal(crew.ruleSummary().find(entry => entry.name === 'Reviewer').waiting, 0, 'a proposal belongs to one agent')
crew.adoptRule('Builder', made.version, { lesson: 'he said stop rewriting the file' })
const summary = crew.ruleSummary().find(entry => entry.name === 'Builder')
assert.equal(summary.sections, 1)
assert.equal(summary.waiting, 0)
assert.ok(summary.chars > 0)
console.log('ok   an agent can propose a rule, and only the owner makes it live')

let offTeam
try { crew.proposeRule('Nobody', { summary: 'x', edits: [{ op: 'add', id: 'a', text: 'b' }] }) } catch (error) { offTeam = error }
assert.match(offTeam?.message ?? '', /on the team/)
console.log('ok   a run that is not on the team cannot propose one')

{ // ---- a bad process number is no process: nothing is looked up, so ps never complains about it on the terminal
  const bad = [0, -1, 1.5, '', 'abc', '1 2', null, undefined, true]
  for (const pid of [...bad, NaN, Infinity, '0', '-1', '1.5', ' 1', '1\n', '1e3', '0x1', 'self', [1], {}]) assert.equal(startOf(pid), undefined, `${JSON.stringify(pid)} is not a process number`)
  assert.doesNotThrow(() => startOf(process.pid)); assert.ok(startOf(process.pid)); assert.equal(startOf(String(process.pid)), startOf(process.pid))
  // in a program of its own, with a ps that writes down each call and complains as the real one does
  const bin = mkdtempSync(join(tmpdir(), 'crew-ps-')), calls = join(bin, 'calls')
  writeFileSync(join(bin, 'ps'), `#!/bin/sh\necho "$*" >> '${calls}'\necho 'error: process ID list syntax error' >&2\nexit 1\n`, { mode: 0o755 })
  const look = (list, PATH) => spawnSync(process.execPath, ['--input-type=module', '-e', `import { startOf } from ${JSON.stringify(new URL('../lib/crew.js', import.meta.url).href)}; for (const pid of [${list}]) startOf(pid)`], { encoding: 'utf8', env: { ...process.env, PATH } })
  const list = bad.map(pid => pid === undefined ? 'undefined' : JSON.stringify(pid)).join(', ')
  for (const PATH of [process.env.PATH, `${bin}:${process.env.PATH}`]) {
    const looked = look(list, PATH)
    assert.equal(looked.status, 0, looked.stderr); assert.doesNotMatch(looked.stderr, /process ID list syntax error/)
  }
  assert.equal(existsSync(calls), false, 'ps is not started for any of them')
  assert.equal(look('2147483647', `${bin}:${process.env.PATH}`).status, 0)
  assert.match(readFileSync(calls, 'utf8'), /-p 2147483647/, 'a well-formed number of a program that is gone is still looked up')
  console.log('ok   a bad process number is refused without starting ps')
}

{ // ---- a switch waiting for a run to end is the server's own note: a save of the team keeps it unless the save is itself a switch
  const c = new Crew({ stateDir: mkdtempSync(join(tmpdir(), 'crew-switch-')) }), to = { cli: 'kimi', model: 'new' }
  const base = { name: 'Mover', cli: 'claude', model: 'old', extraArgs: ['--one'] }
  const saved = entry => { c.setTeam([base]); c.member('Mover').pendingSwitch = to; return c.setTeam([entry])[0].pendingSwitch }
  c.setTeam([base]); assert.equal(c.setTeam([{ ...base, pendingSwitch: to }])[0].pendingSwitch, undefined, 'the page cannot set one')
  assert.deepEqual(saved({ ...base, role: 'edited' }), to)
  assert.deepEqual(saved({ ...base, name: 'Renamed', was: 'Mover' }), to)
  assert.deepEqual(saved({ ...base, extraArgs: '--one' }), to, 'the same flags, written as the page writes them')
  for (const change of [{ cli: 'grok' }, { model: 'other' }, { extraArgs: ['--two'] }]) assert.equal(saved({ ...base, ...change }), undefined, JSON.stringify(change))
  console.log('ok   a waiting switch outlives a save of the team, unless that save changes what the agent runs on')
}

// ---- long output keeps its important parts (fixed rules, not a summary)
{
  const lines = Array.from({ length: 5000 }, (_, index) => `step ${index + 1} went fine`)
  lines[2499] = 'ERROR: disk full'
  lines.push('3 failed, 9 passed')
  const long = lines.join('\n')
  const kept = keepImportant(long, 4000)
  assert.ok(kept.length <= 4000, `it is short: ${kept.length}`)
  assert.ok(kept.includes('ERROR: disk full'), 'the error in the middle is kept')
  assert.ok(kept.includes('3 failed, 9 passed'), 'the test count at the end is kept')
  assert.ok(kept.startsWith('step 1 went fine\n'), 'the first line is kept')
  assert.ok(kept.includes('step 2499 went fine') && kept.includes('step 2502 went fine'), 'a line before the error and lines after it are kept')
  assert.match(kept, /… 2,488 lines left out here: none of them mentioned an error, a warning or a failed test …/)
  console.log('ok   5,000 lines come back short with the error in the middle and the test count at the end')
}
{
  const short = 'line one\n  ERROR: something\n\nplan:\n```collective\n{"a": 1}\n```\n'
  assert.equal(keepImportant(short, 4000), short)
  // one very long line with the problem in its middle: the problem is still there after trimming
  const wide = `${'a '.repeat(30000)}Error: the disk is full ${'b '.repeat(30000)}`
  assert.match(keepImportant(wide, 4000), /Error: the disk is full/)
  assert.equal(keepImportant('x'.repeat(4000), 4000), 'x'.repeat(4000))
  console.log('ok   text that fits comes back exactly as it was')
}
{
  const warnings = Array.from({ length: 10000 }, (_, index) => `warning: thing ${index} is old`).join('\n')
  const kept = keepImportant(warnings, 4000)
  assert.ok(kept.length <= 4000, `it stays under the cap: ${kept.length}`)
  assert.match(kept, /… and 9,920 more lines with errors or warnings, left out to keep this short …/)
  assert.ok(kept.includes('warning: thing 0 is old') && kept.includes('warning: thing 9999 is old'), 'the first and last lines stay')
  assert.ok(keepImportant(warnings, 300).length <= 300, 'even a very small cap holds')
  assert.ok(keepImportant('x'.repeat(100000), 1200).length <= 1200, 'one huge line is cut to the cap')
  assert.ok(keepImportant('x'.repeat(100000), 1200).endsWith('x'), 'and keeps its end')
  console.log('ok   10,000 warning lines stay under the cap and say how many were left out')
}
{
  assert.ok(!keepImportant(Array.from({ length: 500 }, (_, index) => `terror ${index}: an errorless, failsafe forewarning`).join('\n'), 2000).includes('… and'), 'whole words only: no line here is important')
  console.log('ok   only whole words count')
}

// ---- a long shell run still holds its end, and says its exit code
{
  const shellDir = mkdtempSync(join(tmpdir(), 'crew-shell-'))
  const shells = new Crew({ stateDir: shellDir })
  const run = shells.start({ command: `yes "$(printf '%0120d' 0)" | head -n 4000; echo "ERROR: boom"; exit 3`, cwd: shellDir }, { kind: 'session', id: 's' })
  await shells.wait([run.id], { timeoutMs: 30000 })
  assert.equal(run.status, 'failed')
  assert.ok(run.result.includes('ERROR: boom'), 'the error after 400,000 characters is kept')
  assert.ok(run.result.endsWith('Exit code: 3'), `it ends with the exit code: …${run.result.slice(-80)}`)
  assert.ok(run.result.includes("The run's recorded activity is still there to look at."))
  assert.ok(!run.result.includes('full output'), 'it does not promise the full output')
  assert.ok(run.result.length < 61000)
  const small = shells.start({ command: 'echo hello; echo there', cwd: shellDir }, { kind: 'session', id: 's' })
  await shells.wait([small.id], { timeoutMs: 30000 })
  assert.equal(small.result, 'hello\nthere\nExit code: 0', 'short output is kept as it was, with its exit code after it')
  assert.ok(shells.report(run).recent.every(line => line.length <= 520))
  shells.close()
  console.log('ok   a shell run printing over 400,000 characters keeps the error at the end and says "Exit code: 3"')
}

{ // a long line of data in an ordinary result stays whole
  const crew = new Crew({ stateDir: mkdtempSync(join(tmpdir(), 'crew-line-')) })
  const worker = crew.start({ command: `printf '{"a":"'; head -c 10000 /dev/zero | tr '\\0' x; printf ' Error: in the middle '; head -c 10000 /dev/zero | tr '\\0' y; echo '"}'` }, { kind: 'session', id: 's' })
  await crew.wait([worker.id], { timeoutMs: 20000 })
  const line = String(worker.result).split('\n').find(text => text.startsWith('{'))
  assert.equal(JSON.parse(line).a.length, 20000 + ' Error: in the middle '.length)
  console.log('ok   a 20,000 character line in a result is kept whole and can still be read as data')
  crew.close()
}

{ // a tool that prints megabytes without a line break must not fill the memory
  const crew = new Crew({ stateDir: mkdtempSync(join(tmpdir(), 'crew-wide-')) })
  const before = process.memoryUsage().rss
  const worker = crew.start({ command: `head -c 500000 /dev/zero | tr '\\0' x; echo; for i in 1 2 3 4 5 6 7 8; do head -c 20000000 /dev/zero | tr '\\0' y; echo; done; echo 'Error: at the end'` }, { kind: 'session', id: 's' })
  await crew.wait([worker.id], { timeoutMs: 60000 })
  assert.equal(worker.status, 'done'); assert.match(String(worker.result), /Error: at the end/)
  assert.ok(String(worker.result).length < 200000, `the result is ${String(worker.result).length} characters`)
  assert.ok(process.memoryUsage().rss - before < 400e6, `memory grew by ${Math.round((process.memoryUsage().rss - before) / 1e6)} MB`)
  console.log('ok   very long lines are cut before they are kept, so a noisy tool cannot fill the memory')
  crew.close()
}

// ---- stop-time cleanup: the pass, the program and the helpers under it (Runner-Audit U2, P01-P03)
{
  const c = new Crew({ stateDir: mkdtempSync(join(tmpdir(), 'crew-stop-')) })
  const parent = c.start({ command: 'sleep 30' }, { kind: 'session', id: 's' })
  const helper = c.start({ command: 'sleep 30' }, { kind: 'worker', id: parent.id })
  const parentPid = parent.pid, helperPid = helper.pid
  const ticket = [...c.tickets].find(([, id]) => id === parent.id)
  const alive = pid => { try { process.kill(pid, 0); return true } catch { return false } }
  try {
    assert.ok(ticket, 'a running run holds a pass')
    assert.ok(alive(helperPid), 'the helper is running under it')
    c.stop(parent.id)
    assert.equal(c.tickets.has(ticket[0]), false, 'a stopped run may not act')
    // stop sends SIGTERM at once, so this settles well inside the 5 s SIGKILL fallback.
    for (let turn = 0; turn < 40 && (alive(parentPid) || alive(helperPid)); turn++) await new Promise(done => setTimeout(done, 25))
    assert.equal(alive(parentPid), false, 'the stopped run is gone')
    assert.equal(alive(helperPid), false, 'the helper under it is gone too')
    assert.equal(helper.status, 'stopped', 'the helper is reported stopped, not still running')
  } finally {
    for (const pid of [parentPid, helperPid]) { try { if (alive(pid)) process.kill(-pid, 'SIGKILL') } catch { /* already gone */ } }
    c.close()
  }
  console.log('ok   stopping a run revokes its pass, and kills the program and the helper under it')
}

// ---- a structured CLI result carries the answer, the session and the cost; a failed turn is an error (U3, P10-P14)
{
  const c = new Crew({ stateDir: mkdtempSync(join(tmpdir(), 'crew-ndjson-')) })
  c.addRunner({ id: 'probe-claude', bin: 'sh', stream: 'ndjson', parse: 'claude', argv: ['-c',
    `echo '{"type":"system","subtype":"init","session_id":"s-1"}'; echo '{"type":"result","result":"done","session_id":"s-1","total_cost_usd":0.25,"num_turns":2,"is_error":false}'`,
    '{prompt}'] })
  try {
    const run = c.start({ cli: 'probe-claude', prompt: 'TASK' }, { kind: 'session', id: 's' })
    await c.wait([run.id], { timeoutMs: 10000 })
    assert.equal(run.status, 'done')
    assert.equal(run.result, 'done', 'the CLI final answer is the run result')
    assert.equal(run.sessionId, 's-1', 'the session id is kept for a follow-up')
    assert.equal(run.costUsd, 0.25, 'the reported cost is counted against the budget')
  } finally { c.close() }
  // The reader is the only place that knows a result marked is_error was a failed turn.
  const { events } = readLine('claude', '{"type":"result","result":"boom","is_error":true}')
  assert.ok(events.some(event => event.kind === 'error'), 'a failed turn is shown as an error')
  console.log('ok   a structured CLI result keeps its answer, session and cost, and a failed turn is an error')
}

// ---- Claude reports its whole conversation's cost so far: a resumed run is charged only what it added,
// and runs saved with running totals are repaired when they load (a month had been counted as $36,207)
{
  const stateDir = mkdtempSync(join(tmpdir(), 'crew-cost-'))
  const c = new Crew({ stateDir })
  const total = join(stateDir, 'total')
  c.addRunner({ id: 'probe-claude', bin: 'sh', stream: 'ndjson', parse: 'claude', argv: ['-c',
    `t=$(cat "${total}"); echo '{"type":"system","subtype":"init","session_id":"s-9"}'; echo "{\\"type\\":\\"result\\",\\"result\\":\\"done\\",\\"session_id\\":\\"s-9\\",\\"total_cost_usd\\":$t,\\"is_error\\":false}"`,
    '{prompt}', '{resume}'] })
  try {
    writeFileSync(total, '1.5')
    const first = c.start({ cli: 'probe-claude', prompt: 'TASK' }, { kind: 'session', id: 's' })
    await c.wait([first.id], { timeoutMs: 10000 })
    writeFileSync(total, '2.25')
    const second = c.start({ cli: 'probe-claude', prompt: 'MORE', resume: 's-9' }, { kind: 'session', id: 's' })
    await c.wait([second.id], { timeoutMs: 10000 })
    assert.equal(first.costUsd, 1.5, 'a new conversation is charged its whole cost')
    assert.equal(second.costUsd, 0.75, 'a resumed run is charged only what it added')
    c.saveNow()
  } finally { c.close() }
  const saved = JSON.parse(readFileSync(join(stateDir, 'workers.json'), 'utf8'))
  for (const worker of saved) delete worker.costTotal
  saved.find(worker => worker.costUsd === 0.75).costUsd = 2.25 // as an older version saved it: the running total
  writeFileSync(join(stateDir, 'workers.json'), JSON.stringify(saved))
  const again = new Crew({ stateDir })
  try {
    const costs = again.list().filter(worker => worker.costUsd).map(worker => worker.costUsd).sort()
    assert.deepEqual(costs, [0.75, 1.5], 'runs saved with running totals count only what each added')
  } finally { again.close() }
  console.log('ok   a Claude conversation is counted once: each run is charged what it added, old totals repaired on load')
}

// ---- a child that ignores SIGTERM is still killed when the run ends (Runner-Audit U5, P05)
{
  const dir = mkdtempSync(join(tmpdir(), 'crew-stubborn-'))
  const c = new Crew({ stateDir: dir })
  let stubborn
  const alive = () => { try { process.kill(stubborn, 0); return true } catch { return false } }
  try {
    const run = c.start({ command: "trap '' TERM; sleep 30 & echo $! > stubborn.pid; echo done", cwd: dir }, { kind: 'session', id: 's' })
    await c.wait([run.id], { timeoutMs: 12000 })
    stubborn = Number(readFileSync(join(dir, 'stubborn.pid'), 'utf8'))
    assert.ok(stubborn > 0, 'the stubborn child wrote its pid')
    for (let turn = 0; turn < 120 && alive(); turn++) await new Promise(done => setTimeout(done, 100))
    assert.equal(alive(), false, 'a child that ignores SIGTERM is still killed')
  } finally {
    if (stubborn) { try { process.kill(stubborn, 'SIGKILL') } catch { /* already gone */ } }
    c.close()
  }
  console.log('ok   a background child that ignores SIGTERM is killed after the run ends')
}

// ---- the new pid is on disk at once, before a crash can lose it (Runner-Audit U6, P08)
{
  const dir = mkdtempSync(join(tmpdir(), 'crew-save-'))
  const c = new Crew({ stateDir: dir })
  try {
    const run = c.start({ command: 'sleep 5' }, { kind: 'session', id: 's' })
    assert.ok(existsSync(join(dir, 'workers.json')), 'the state file exists the moment the run starts')
    const saved = JSON.parse(readFileSync(join(dir, 'workers.json'), 'utf8'))
    assert.ok(saved.some(worker => worker.id === run.id && worker.pid), 'the pid is on disk before the run can be lost')
  } finally { c.close() }
  console.log('ok   a started run is on disk at once, with its pid')
}

// ---- Wave 17: a result over 8 MB, or one runaway event, is cut with a note of the bytes left out; what fits is untouched
{
  const capDir = mkdtempSync(join(tmpdir(), 'crew-cap-'))
  const c = new Crew({ stateDir: capDir })
  const bytes = text => Buffer.byteLength(text)
  // what the cut leaves out of `total` bytes of one-byte letters when at most `max` may stay, the note included
  const omitted = (total, max) => total - (max - bytes(`\n[truncated: ${total} bytes omitted]`))
  c.addRunner({ id: 'probe-big', bin: 'sh', stream: 'ndjson', parse: 'claude', argv: ['-c',
    `printf '{"type":"result","result":"'; yes é | head -n 5000000 | tr -d '\\n'; echo '","is_error":false}'`, '{prompt}'] })
  try {
    assert.equal(MAX_OUTPUT_BYTES, 8 * 1024 * 1024)
    const sleeper = () => c.start({ command: 'sleep 30', cwd: capDir }, { kind: 'session', id: 's' })
    const over = sleeper(), total = MAX_OUTPUT_BYTES + 1024 * 1024
    c.finish(over, 'done', { result: 'x'.repeat(total), after: 'Exit code: 0' })
    assert.ok(over.result.includes(`\n[truncated: ${omitted(total, MAX_OUTPUT_BYTES)} bytes omitted]\n`), `a 9 MB result says what was left out: …${over.result.slice(-160)}`)
    assert.ok(over.result.endsWith('Exit code: 0'), 'the exit code still comes last')
    assert.ok(over.result.length < 61000, 'and it is then trimmed as any long result is')

    const exact = sleeper()
    c.finish(exact, 'done', { result: `${'y'.repeat(MAX_OUTPUT_BYTES - 6)}\nERROR` })
    assert.ok(!exact.result.includes('[truncated:'), 'a result of exactly 8 MB is not cut')
    assert.ok(exact.result.endsWith('ERROR'), 'so its last line is still there')

    const usual = sleeper(), words = `ünïcödé ✓ 日本語\n${'line\n'.repeat(2000)}end`
    c.finish(usual, 'done', { result: words })
    assert.equal(usual.result, words, 'a result of ordinary size is kept byte for byte')

    // one event: 256 KiB at most, in memory and in the log
    const talker = sleeper(), limit = 256 * 1024, fits = `é${'z'.repeat(200 * 1024)}`, runaway = 'w'.repeat(limit + 5000)
    c.add(talker, { kind: 'say', text: fits })
    c.add(talker, { kind: 'say', text: runaway })
    const [kept, cut] = c.eventsOf(talker.id).filter(event => event.kind === 'say')
    assert.equal(kept.text, fits, 'an event under the limit is kept byte for byte')
    assert.ok(bytes(cut.text) <= limit && bytes(cut.text) > limit - 8, `a runaway event is held to the limit, its note included: ${bytes(cut.text)}`)
    assert.ok(cut.text.endsWith(`\n[truncated: ${omitted(limit + 5000, limit)} bytes omitted]`), `and says what was left out: …${cut.text.slice(-60)}`)
    const logged = readFileSync(join(capDir, 'logs', `${talker.id}.ndjson`), 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line))
    assert.equal(logged.find(event => event.n === cut.n).text, cut.text, 'the log holds the same cut event, not the whole of it')
    assert.equal(logged.find(event => event.n === kept.n).text, fits)
    // what is kept beside the event (the last line shown, the record of its last commands) is from the cut text too
    const long = `${'v'.repeat(3 * 1024 * 1024)}\nlast line`
    c.add(talker, { kind: 'say', text: long })
    assert.ok(talker.lastLine.length <= 220 && talker.lastLine.startsWith('vvv'), 'the last line shown comes from the held text')
    c.add(talker, { kind: 'tool', text: long }) // no key: the text itself tells commands apart
    c.add(talker, { kind: 'result', text: long })
    const seen = c.lastTools.get(talker.id)
    for (const held of [...seen.keys, seen.last, ...seen.shown, ...seen.answers.keys()]) assert.ok(bytes(held) <= limit, `nothing over the limit is kept to tell commands apart: ${bytes(held)}`)
    assert.ok(seen.last.endsWith('bytes omitted]'), 'the command is told apart by its cut text')
    assert.ok(bytes(JSON.stringify(c.eventsOf(talker.id))) < 5 * limit + 4096, 'five events, none over the limit')
    c.finish(talker, 'stopped')

    // a real run: one data record whose answer is 10 MB of two-byte letters (5,000,000 characters, so the record is read)
    const run = c.start({ cli: 'probe-big', prompt: 'TASK', cwd: capDir }, { kind: 'session', id: 's' })
    await c.wait([run.id], { timeoutMs: 60000 })
    assert.equal(run.status, 'done')
    const left = /\n\[truncated: (\d+) bytes omitted\]$/.exec(run.result)
    assert.ok(left, `a 10 MB answer from a CLI is cut with the note: …${run.result.slice(-80)}`)
    const most = MAX_OUTPUT_BYTES - bytes(`\n[truncated: 10000000 bytes omitted]`), stays = most - most % 2 // never half a letter
    assert.equal(Number(left[1]), 10000000 - stays, 'the note counts the bytes exactly, and no letter is cut in half')
    assert.ok(!run.result.includes('\uFFFD'), 'no broken letter is left at the cut')
  } finally { c.close(); rmSync(capDir, { recursive: true, force: true }) }
  console.log('ok   Wave 17: a result over 8 MB and a runaway event are cut with "[truncated: N bytes omitted]", and what fits is unchanged')
}

// ---- a run that ends is saved by the timer, not by a rewrite of every run on the spot; close() writes the last word
{
  const dir = mkdtempSync(join(tmpdir(), 'crew-save-')), file = join(dir, 'workers.json')
  const c = new Crew({ stateDir: dir })
  const onDisk = id => JSON.parse(readFileSync(file, 'utf8')).find(worker => worker.id === id)
  try {
    const first = c.start({ command: 'sleep 5' }, { kind: 'session', id: 's' }), started = readFileSync(file, 'utf8')
    c.finish(first, 'stopped')
    assert.equal(readFileSync(file, 'utf8'), started, 'finish() does not rewrite the file before it returns')
    assert.ok(c.saveTimer, 'it leaves the write to the timer')
    for (let turn = 0; turn < 100 && onDisk(first.id).status === 'running'; turn++) await new Promise(done => setTimeout(done, 50))
    assert.equal(onDisk(first.id).status, 'stopped', 'the ended run reaches the disk without anyone asking')

    const run = c.start({ command: 'sleep 5' }, { kind: 'session', id: 's' })
    const early = c.start({ command: 'sleep 5' }, { kind: 'session', id: 's' })
    c.finish(early, 'stopped') // ended a moment before the shutdown: only the timer knows
    c.close()
    const last = readFileSync(file, 'utf8')
    assert.equal(onDisk(early.id).status, 'stopped', 'close() writes what the timer had not yet written')
    assert.ok(onDisk(run.id), 'the file close() wrote still holds the run')
    assert.equal(onDisk(run.id).cutByRestart, true)
    assert.ok(!c.saveTimer && !c.saveMaxTimer, 'no timer is left set')
    c.finish(c.get(run.id), 'failed', { exitCode: 1 }) // the run ends after the shutdown has let go of the files
    assert.equal(c.get(run.id).status, 'failed', 'memory is still updated')
    assert.ok(!c.saveTimer && !c.saveMaxTimer, 'a late finish sets no timer')
    c.save(); c.saveNow(); await c.saveInBackground()
    await new Promise(done => setTimeout(done, 500))
    assert.equal(readFileSync(file, 'utf8'), last, 'a late finish and a late save leave workers.json as close() wrote it')
    assert.equal(readFileSync(join(dir, 'team.json'), 'utf8'), JSON.stringify(c.team, null, 1), 'and team.json too')
    assert.ok(!c.saving)
  } finally { c.close() }
  console.log('ok   a finish is saved by the timer, and after close() a late finish or save does not change workers.json')
}

// ---- a thought is marked as thinking at the source, and ordinary messages still come through
{
  // Claude says a thought in a "thinking" part, and a newer build calls the same part "reasoning".
  const hmm = readLine('claude', '{"type":"assistant","message":{"content":[{"type":"thinking","thinking":"hmm"}]}}')
  assert.deepEqual(hmm.events, [{ kind: 'thinking', text: 'hmm' }], 'claude marks its thinking, and does not show it as a message')
  const why = readLine('claude', '{"type":"assistant","message":{"content":[{"type":"reasoning","text":"why"}]}}')
  assert.deepEqual(why.events, [{ kind: 'thinking', text: 'why' }], 'claude calls the same thing reasoning too')

  // Kimi puts a thought in a "think" part.
  const check = readLine('kimi', '{"role":"assistant","content":[{"type":"think","think":"let me check"}]}')
  assert.deepEqual(check.events, [{ kind: 'thinking', text: 'let me check' }], 'kimi marks its thinking')

  // Codex used to show a reasoning item as plain information; it is a thought.
  const pondering = readLine('codex', '{"type":"item.completed","item":{"type":"reasoning","text":"pondering"}}')
  assert.ok(pondering.events.some(event => event.kind === 'thinking' && event.text === 'pondering'), 'codex marks its thinking')
  assert.ok(!pondering.events.some(event => event.kind === 'info'), 'a codex thought is not shown as plain information')

  // DSH sends a thinking line of its own.
  const working = readLine('dsh', '{"type":"thinking","text":"working it out"}')
  assert.deepEqual(working.events, [{ kind: 'thinking', text: 'working it out' }], 'dsh marks its thinking')

  // Plain output has no fields to read, so a line is always a message: nothing is guessed.
  assert.deepEqual(readLine('plain', 'just some words').events, [{ kind: 'say', text: 'just some words' }], 'plain text is never guessed at')

  // The change must not swallow ordinary messages from any parser.
  for (const [format, line] of [
    ['claude', '{"type":"assistant","message":{"content":[{"type":"text","text":"all done"}]}}'],
    ['kimi', '{"role":"assistant","content":[{"type":"text","text":"all done"}]}'],
    ['codex', '{"type":"item.completed","item":{"type":"agent_message","text":"all done"}}'],
    ['dsh', '{"type":"text","text":"all done"}'],
    ['plain', 'all done'],
  ]) {
    const said = readLine(format, line)
    assert.ok(said.events.some(event => event.kind === 'say' && event.text === 'all done'), `${format} still shows an ordinary message as a message`)
  }
  console.log('ok   a thought is marked as thinking by every parser, and ordinary messages still come through')
}

// ---- a Kimi message can be one string, or a mix of text and thoughts in the order it came
{
  // A bare string is still one ordinary message, not a thought.
  const bare = readLine('kimi', '{"role":"assistant","content":"plain answer"}')
  assert.deepEqual(bare.events, [{ kind: 'say', text: 'plain answer' }], 'kimi content can be one string')
  assert.equal(bare.final, 'plain answer', 'the string is the final answer')

  // A thought that comes first stays first, before the answer it led to.
  const thoughtFirst = readLine('kimi', '{"role":"assistant","content":[{"type":"think","think":"first thought"},{"type":"text","text":"the answer"}]}')
  assert.deepEqual(thoughtFirst.events, [
    { kind: 'thinking', text: 'first thought' },
    { kind: 'say', text: 'the answer' },
  ], 'a thought that came first stays before the answer')
  assert.equal(thoughtFirst.final, 'the answer', 'the thought is not in the final answer')

  // A thought between two pieces of text keeps its place, and the two pieces still make the answer.
  const mixed = readLine('kimi', '{"role":"assistant","content":[{"type":"text","text":"all done"},{"type":"reasoning","text":"a hidden thought"},{"type":"text","text":" now"}]}')
  assert.equal(mixed.final, 'all done now', 'the reasoning text is not in the final answer')
  assert.deepEqual(mixed.events, [
    { kind: 'say', text: 'all done' },
    { kind: 'thinking', text: 'a hidden thought' },
    { kind: 'say', text: ' now' },
  ], 'the text and thought parts keep their order')
  const seen = [...mixed.events.map(event => event.text), mixed.final].join('\n')
  assert.equal(seen.split('a hidden thought').length - 1, 1, 'the reasoning text appears once in total, only as thinking')
  console.log('ok   a kimi message keeps its text and thoughts in order, and a bare string is still one message')
}

// ---- empty and non-text parts make no events, and an empty thought is not shown
{
  const emptyKimi = readLine('kimi', '{"role":"assistant","content":[{"type":"image_url","url":"x"},{"type":"text","text":""},{"type":"think","think":""}]}')
  assert.deepEqual(emptyKimi.events, [], 'an image and empty text or thought make no events')
  assert.equal(emptyKimi.final, undefined, 'no final answer is invented from empty parts')

  const emptyDsh = readLine('dsh', '{"type":"thinking","text":""}')
  assert.deepEqual(emptyDsh.events, [], 'an empty dsh thought is not shown')
  const noTextDsh = readLine('dsh', '{"type":"thinking"}')
  assert.deepEqual(noTextDsh.events, [], 'a dsh thought with no text is not shown')
  console.log('ok   empty and non-text parts make no events, and an empty thought is not shown')
}

// ---- a thought stays out of the live last-action line, but stays in the record
{
  const c = new Crew({ stateDir: mkdtempSync(join(tmpdir(), 'crew-thinking-')) })
  try {
    const run = c.start({ command: 'sleep 30' }, { kind: 'session', id: 's' })
    c.add(run, { kind: 'say', text: 'ran the tests' })
    const phase = run.phase
    c.add(run, { kind: 'thinking', text: 'a private thought' })
    assert.equal(run.lastLine, 'ran the tests', 'a thought does not replace the last said or done line')
    assert.equal(run.phase, phase, 'a thought does not change what the run is in the middle of')
    const events = c.eventsOf(run.id)
    assert.ok(events.some(event => event.kind === 'thinking' && event.text === 'a private thought'), 'the thought is still in the recorded activity')
  } finally { c.close() }
  console.log('ok   a thinking event does not replace the live last-action line, and it is still recorded')
}

console.log('\ncrew wiring ok')

// agy (Google Antigravity): lines as agy 1.5.28 printed them, shortened
{
  const init = readLine('agy', '{"event":"init","conversation_id":"c-1","init":{"model":"gemini-4-neon-low","cwd":"/x","tools":["run_command"]}}')
  assert.equal(init.session, 'c-1', 'agy: the conversation id is kept so the next run can carry on')
  assert.ok(init.events.some(event => event.kind === 'info' && event.text === 'started on gemini-4-neon-low'))
  const call = readLine('agy', '{"event":"step_update","step_update":{"conversation_id":"c-1","step_index":2,"state":"ACTIVE","step_type":"tool","tool_name":"run_command","tool_info":{"name":"run_command","parameters":{"CommandLine":"ls /nonexistent-dir"}}}}')
  assert.equal(call.events[0].kind, 'tool')
  assert.match(call.events[0].text, /run_command/)
  assert.match(call.events[0].text, /nonexistent-dir/)
  const failed = readLine('agy', '{"event":"step_update","step_update":{"conversation_id":"c-1","step_index":2,"state":"DONE","step_type":"tool","tool_name":"run_command","tool_info":{"name":"run_command","parameters":{"CommandLine":"ls /nonexistent-dir"},"output":"Command exited with code 2.\\n\\nCommand output:\\nls: cannot access"}}}')
  assert.equal(failed.events[0].kind, 'error', 'agy: a command that exits non-zero is shown as an error')
  const fine = readLine('agy', '{"event":"step_update","step_update":{"state":"DONE","step_type":"tool","tool_name":"run_command","tool_info":{"name":"run_command","parameters":{"CommandLine":"pwd"},"output":"Command exited with code 0.\\n/x"}}}')
  assert.equal(fine.events[0].kind, 'result')
  const fragment = readLine('agy', '{"event":"step_update","step_update":{"state":"ACTIVE","step_type":"agent_response","text_delta":"Running "}}')
  assert.equal(fragment.events.length, 0, 'agy: answer fragments are not shown one by one')
  const spent = readLine('agy', '{"event":"step_update","step_update":{"state":"DONE","step_type":"agent_response","usage":{"input_tokens":2299,"output_tokens":98,"thinking_tokens":59,"cache_read_tokens":8532,"total_tokens":2397}}}')
  assert.deepEqual(spent.usage, { input: 2299, cached: 8532, output: 157 })
  assert.equal(spent.tokens, 2397)
  const done = readLine('agy', '{"event":"result","result":{"conversation_id":"c-1","status":"SUCCESS","response":"all done","num_turns":1}}')
  assert.equal(done.final, 'all done')
  assert.ok(done.events.some(event => event.kind === 'say' && event.text === 'all done'))
  assert.ok(!done.events.some(event => event.kind === 'error'))
  const bad = readLine('agy', '{"event":"result","result":{"conversation_id":"c-1","status":"FAILED","response":""}}')
  assert.ok(bad.events.some(event => event.kind === 'error' && event.text === 'FAILED'), 'agy: a failed result is shown as an error')
}

// grok (Grok Build): lines as grok 1.0.106 printed them, shortened
{
  const init = readLine('grok', '{"type":"system","subtype":"init","apiKeySource":"login","cwd":"/x","session_id":"g-1","model":"grok-4.7-build-fast","permissionMode":"default"}')
  assert.equal(init.session, 'g-1', 'grok: the session id is kept so the next run can carry on')
  assert.ok(init.events.some(event => event.kind === 'info' && event.text === 'started on grok-4.7-build-fast'))
  const thought = readLine('grok', '{"type":"thinking","subtype":"delta","text":"I will run it.","session_id":"g-1"}')
  assert.equal(thought.events[0].kind, 'thinking', 'grok: its thinking is folded away, not shown as speech')
  const said = readLine('grok', '{"type":"assistant","message":{"role":"assistant","content":[{"type":"text","text":"On it."}]},"session_id":"g-1"}')
  assert.deepEqual(said.events.map(event => [event.kind, event.text]), [['say', 'On it.']])
  const call = readLine('grok', '{"type":"tool_call","subtype":"started","call_id":"c","tool_call":{"shellToolCall":{"args":{"command":"ls /nonexistent-dir","description":"x"}}},"session_id":"g-1"}')
  assert.equal(call.events[0].kind, 'tool')
  assert.match(call.events[0].text, /ls \/nonexistent-dir/)
  const failed = readLine('grok', '{"type":"tool_call","subtype":"completed","call_id":"c","tool_call":{"shellToolCall":{"args":{"command":"ls /nonexistent-dir"},"result":{"failure":{"command":"ls /nonexistent-dir","exitCode":2,"stdout":"ls: cannot access","outputTruncated":false}}}},"session_id":"g-1"}')
  assert.equal(failed.events[0].kind, 'error', 'grok: a failed command is shown as an error')
  assert.match(failed.events[0].text, /Exit code: 2$/)
  const fine = readLine('grok', '{"type":"tool_call","subtype":"completed","call_id":"c","tool_call":{"shellToolCall":{"args":{"command":"echo hi"},"result":{"success":{"command":"echo hi","stdout":"hi\\n"}}}},"session_id":"g-1"}')
  assert.equal(fine.events[0].kind, 'result')
  const edit = readLine('grok', '{"type":"tool_call","subtype":"completed","call_id":"c","tool_call":{"function":{"name":"search_replace","arguments":"{\\"file_path\\":\\"/x/notes.txt\\"}","result":{"success":{"type":"SearchReplace","EditsApplied":{"tool_output_for_prompt":"The file /x/notes.txt has been created successfully."}}}}},"session_id":"g-1"}')
  assert.equal(edit.events[0].kind, 'result')
  assert.match(edit.events[0].text, /has been created/)
  const done = readLine('grok', '{"type":"result","subtype":"success","is_error":false,"result":"two","session_id":"g-1","usage":{"inputTokens":9260,"outputTokens":261,"cacheReadTokens":29056,"cacheWriteTokens":0,"reasoningTokens":120}}')
  assert.equal(done.final, 'two')
  assert.deepEqual(done.usage, { input: 9260, cached: 29056, output: 381 })
  assert.ok(!done.events.some(event => event.kind === 'error'))
  const bad = readLine('grok', '{"type":"result","subtype":"error","is_error":true,"result":"","session_id":"g-1"}')
  assert.ok(bad.events.some(event => event.kind === 'error'), 'grok: a failed run is shown as an error')
}

{ // ---- the owner's access choice for an agent reaches its tool in the tool's own words, and nothing else does
  const accessDir = mkdtempSync(join(tmpdir(), 'crew-access-'))
  const c = new Crew({ stateDir: accessDir })
  const write = 'printf "%s\\n" "$@" > started.args'
  c.addRunner({ id: 'echoer', bin: 'sh', argv: ['-c', write, 'echoer', '{prompt}', '{extra}'], access: { routine: ['--routine-mode'], full: ['--everything'] } })
  c.addRunner({ id: 'plainer', bin: 'sh', argv: ['-c', write, 'plainer', '{prompt}', '{extra}'] })
  c.setTeam([{ name: 'Default', cli: 'echoer' }, { name: 'Routine', cli: 'echoer', access: 'routine' }, { name: 'Full', cli: 'echoer', access: 'full', extraArgs: ['--own'] },
    { name: 'Odd', cli: 'echoer', access: 'root' }, { name: 'NoLevels', cli: 'plainer', access: 'full' }])
  assert.equal(c.member('Odd').access, undefined, 'an unknown level is not kept')
  assert.equal(c.member('Routine').access, 'routine')
  const names = ['Default', 'Routine', 'Full', 'NoLevels']
  const seen = {}
  for (const name of names) {
    rmSync(join(accessDir, 'started.args'), { force: true })
    c.start({ as: name, prompt: 'hi', cwd: accessDir }, { kind: 'session', id: 's' })
    for (const end = Date.now() + 8000; Date.now() < end && !existsSync(join(accessDir, 'started.args')); ) await new Promise(resolve => setTimeout(resolve, 50))
    await new Promise(resolve => setTimeout(resolve, 100))
    seen[name] = readFileSync(join(accessDir, 'started.args'), 'utf8')
  }
  assert.ok(!/--routine-mode|--everything/.test(seen.Default), 'the default adds nothing')
  assert.ok(seen.Routine.includes('--routine-mode') && !seen.Routine.includes('--everything'))
  assert.ok(seen.Full.includes('--everything') && seen.Full.includes('--own'), 'full access, and the agent\'s own flags still come too')
  assert.ok(!/--routine-mode|--everything/.test(seen.NoLevels), 'a tool without that level gets nothing added')
  rmSync(join(accessDir, 'started.args'), { force: true })
  c.start({ as: 'Default', prompt: 'hi', cwd: accessDir, inCopy: true }, { kind: 'session', id: 's' })
  for (const end = Date.now() + 8000; Date.now() < end && !existsSync(join(accessDir, 'started.args')); ) await new Promise(resolve => setTimeout(resolve, 50))
  await new Promise(resolve => setTimeout(resolve, 100))
  assert.ok(readFileSync(join(accessDir, 'started.args'), 'utf8').includes('--routine-mode'), 'unset, an agent in its own copy works at routine level')
  assert.deepEqual(c.runnerList().find(runner => runner.id === 'echoer').access, ['routine', 'full'], 'the page is told which levels each tool has')
  assert.deepEqual(c.runnerList().find(runner => runner.id === 'claude').access, ['routine', 'full'])
  assert.deepEqual(c.runnerList().find(runner => runner.id === 'kimi').access, [], 'Kimi has no levels: it refuses --yolo and --auto in prompt mode')
  c.stopAll?.()
  console.log('ok   an agent\'s access level reaches its tool in the tool\'s own words; the default and tools without it add nothing')
}

{ // ---- checkTimeouts does not stop a silent worker while its copy's target-mw build output is actively changing
  const buildDir = mkdtempSync(join(tmpdir(), 'crew-build-quiet-'))
  const stateDir = mkdtempSync(join(tmpdir(), 'crew-build-state-'))
  const c = new Crew({ stateDir, quietMinutes: 1, maxRunMinutes: 60 })
  c.addRunner({ id: 'sleeper', bin: 'sh', argv: ['-c', 'sleep 30', '{prompt}'] })
  c.setTeam([{ name: 'Gate', cli: 'sleeper' }])
  try {
    const w = c.start({ as: 'Gate', prompt: 'build', cwd: buildDir }, { kind: 'session', id: 's' })
    w.lastAt = new Date(Date.now() - 5 * 60_000).toISOString()
    mkdirSync(join(buildDir, 'target-mw', 'gate-run'), { recursive: true })
    writeFileSync(join(buildDir, 'target-mw', 'gate-run', 'product.log'), 'PASS G1 build\n')
    c.checkTimeouts()
    assert.equal(w.stopping, undefined, 'worker with fresh target-mw activity is not stopped for silence')

    // Once build artifacts are gone (no active build), the same silence stops the worker
    rmSync(join(buildDir, 'target-mw'), { recursive: true, force: true })
    c.checkTimeouts()
    assert.equal(w.stopping, true, 'silent worker with no recent build activity is stopped')
    assert.match(w.stopWhy, /gave no sign of life/)
  } finally {
    c.stopAll?.()
    rmSync(buildDir, { recursive: true, force: true })
    rmSync(stateDir, { recursive: true, force: true })
  }
  console.log('ok   checkTimeouts spares a silent run whose target-mw build tree is actively changing, and stops one without build activity')
}

{ // ---- Models-page prices apply to ordinary runs when the agent has no explicit per-agent price
  const stateDir = mkdtempSync(join(tmpdir(), 'crew-model-price-'))
  const c = new Crew({ stateDir })
  c.pricesOf = (cli, model) => cli === 'metered' && model === 'fast' ? { priceIn: 0.30, priceCached: 0.006, priceOut: 1.20 } : undefined
  const jsonLine = JSON.stringify({ type: 'result', result: 'ok', usage: { inputTokens: 1_000_000, cacheReadTokens: 1_000_000, outputTokens: 500_000 } })
  c.addRunner({ id: 'metered', bin: 'sh', stream: 'ndjson', parse: 'grok', argv: ['-c', `printf '%s\\n' '${jsonLine}'`, '{prompt}'] })
  c.setTeam([{ name: 'Meter', cli: 'metered', model: 'fast' }])
  try {
    const w = c.start({ as: 'Meter', prompt: 'hi', cwd: stateDir }, { kind: 'session', id: 's' })
    for (const end = Date.now() + 8000; Date.now() < end && w.status === 'running'; ) await new Promise(resolve => setTimeout(resolve, 25))
    assert.equal(w.status, 'done')
    // 1M * 0.30 + 1M * 0.006 + 0.5M * 1.20 = 0.906
    assert.ok(Math.abs((w.costUsd ?? 0) - 0.906) < 1e-6, `expected Models-page cost 0.906, got ${w.costUsd}`)
  } finally {
    c.stopAll?.()
    rmSync(stateDir, { recursive: true, force: true })
  }
  console.log('ok   Models-page prices price ordinary runs automatically when the agent has no per-agent price')
}

{ // ---- Large log files read only the tail and worker.task stays compact
  const stateDir = mkdtempSync(join(tmpdir(), 'crew-tail-'))
  const c = new Crew({ stateDir })
  c.addRunner({ id: 'echoer', bin: 'sh', argv: ['-c', 'echo ok', '{prompt}'] })
  c.setTeam([{ name: 'Tailer', cli: 'echoer' }])
  try {
    const longPrompt = 'X'.repeat(5000)
    const w = c.start({ as: 'Tailer', prompt: longPrompt, cwd: stateDir }, { kind: 'session', id: 's' })
    assert.ok(w.task.length <= 1050, `worker.task must stay compact (got ${w.task.length})`)
    for (const end = Date.now() + 8000; Date.now() < end && w.status === 'running'; ) await new Promise(resolve => setTimeout(resolve, 25))
    // Write a >4 MB log file for a synthetic finished worker and verify eventsOf reads the tail cleanly
    mkdirSync(join(stateDir, 'logs'), { recursive: true })
    const logPath = join(stateDir, 'logs', 'w-big.ndjson')
    const pad = JSON.stringify({ n: 1, at: '2026-01-01T00:00:00Z', kind: 'say', text: 'A'.repeat(2000) }) + '\n'
    const last = JSON.stringify({ n: 9999, at: '2026-01-01T00:00:01Z', kind: 'say', text: 'TAIL-MARKER' }) + '\n'
    writeFileSync(logPath, pad.repeat(2400) + last)
    const ev = c.eventsOf('w-big')
    assert.ok(ev.length > 0 && ev.at(-1).text === 'TAIL-MARKER', 'large log tail read returns the final event cleanly')
  } finally {
    c.stopAll?.()
    rmSync(stateDir, { recursive: true, force: true })
  }
  console.log('ok   large log files read only the tail and worker.task stays compact')
}

{ // ---- a worker gets what its tool needs of the server's environment, and none of its other secrets
  const dir = mkdtempSync(join(tmpdir(), 'crew-env-')), bin = join(dir, 'bin'), home = join(dir, 'dsh-home')
  mkdirSync(bin); mkdirSync(join(home, 'profiles', 'web'), { recursive: true })
  writeFileSync(join(bin, 'env-tool'), `#!${process.execPath}\nconsole.log(JSON.stringify(process.env))\n`, { mode: 0o755 })
  writeFileSync(join(home, 'profiles', 'web', 'cordis.patch.yml'), '- id: llm-pi-ai\n  config:\n    providers:\n      # apiKeyEnv: CHECK_OLD_KEY\n      mine:\n        apiKeyEnv: "CHECK_PROVIDER_KEY"\n')
  const kept = { DSH_HOME: home, LC_CHECK: 'lc', XDG_CHECK: 'xdg', TZ: 'UTC', https_proxy: 'http://proxy', NO_PROXY: 'localhost', SSH_AUTH_SOCK: '/ssh', ANTHROPIC_API_KEY: 'a', KIMI_API_KEY: 'k', OPENAI_API_KEY: 'o', XAI_API_KEY: 'x', GEMINI_API_KEY: 'g', DEEPSEEK_API_KEY: 'd' }
  const dropped = { AWS_SECRET_ACCESS_KEY: 's', DATABASE_URL: 's', SESSION_COOKIE: 's', GITHUB_TOKEN: 's', CHECK_OLD_KEY: 's', CHECK_PROVIDER_KEY: 'p', CREW_SCRATCH: 's', CHECK_BOTH: 'server' }
  const set = { ...kept, ...dropped, PATH: `${bin}:${process.env.PATH}` }, before = Object.fromEntries(Object.keys(set).map(name => [name, process.env[name]]))
  Object.assign(process.env, set)
  const c = new Crew({ stateDir: join(dir, 'state') })
  try {
    c.url = 'http://board'
    c.addRunner({ id: 'env-tool', bin: 'env-tool', argv: ['{prompt}'], env: { RUNNER_TOKEN: 'runner', TZ: 'Europe/London', CHECK_BOTH: 'runner' } })
    const seen = async request => {
      const worker = c.start({ prompt: 'hello', cwd: dir, ...request }, { kind: 'session', id: 's' }), ticket = [...c.tickets].find(([, id]) => id === worker.id)[0]
      await c.wait([worker.id], { timeoutMs: 20000 })
      return { worker, ticket, env: worker.result ? JSON.parse(worker.result.split('\n')[0]) : undefined }
    }
    const { env, worker, ticket } = await seen({ cli: 'env-tool', env: { REQUEST_TOKEN: 'request', CHECK_BOTH: 'request' } })
    for (const [name, value] of Object.entries(kept)) if (name !== 'TZ') assert.equal(env[name], value, `${name} is passed on`)
    assert.equal(env.HOME, process.env.HOME)
    for (const name of Object.keys(dropped)) if (name !== 'CHECK_BOTH') assert.equal(env[name], undefined, `${name} stays behind`)
    assert.equal(env.RUNNER_TOKEN, 'runner'); assert.equal(env.TZ, 'Europe/London', 'the runner\'s own setting wins over the server\'s')
    assert.equal(env.REQUEST_TOKEN, 'request'); assert.equal(env.CHECK_BOTH, 'request', 'and the request\'s over the runner\'s')
    assert.equal(env.CREW_URL, 'http://board'); assert.equal(env.CREW_WORKER_ID, worker.id); assert.equal(env.CREW_TICKET, ticket)
    assert.equal(env.PATH, `${fileURLToPath(new URL('../bin', import.meta.url))}:${process.env.PATH}`)
    // DSH's settings may keep a provider's key under any name: a DSH run gets the ones named there, and only those
    assert.equal(env.CHECK_PROVIDER_KEY, undefined, 'a run that is not DSH does not get it')
    writeFileSync(join(bin, 'dsh'), `#!${process.execPath}\nrequire('node:fs').writeFileSync(${JSON.stringify(join(dir, 'saw'))}, JSON.stringify(process.env))\n`, { mode: 0o755 })
    await seen({ cli: 'dsh' })
    const own = JSON.parse(readFileSync(join(dir, 'saw'), 'utf8'))
    assert.equal(own.CHECK_PROVIDER_KEY, 'p'); assert.equal(own.CHECK_OLD_KEY, undefined); assert.equal(own.DATABASE_URL, undefined)
  } finally {
    c.close()
    for (const [name, value] of Object.entries(before)) if (value === undefined) delete process.env[name]; else process.env[name] = value
    rmSync(dir, { recursive: true, force: true })
  }
  console.log('ok   a worker gets the listed variables, its runner\'s and its request\'s, and no other secret of the server')
}

{ // ---- a data record too long to read fails the run; it is never taken for something the agent said
  const dir = mkdtempSync(join(tmpdir(), 'crew-long-'))
  const c = new Crew({ stateDir: dir })
  const said = text => JSON.stringify({ role: 'assistant', content: text }), size = said('').length
  const run = async script => {
    writeFileSync(join(dir, 'tool.mjs'), `const said = text => JSON.stringify({ role: 'assistant', content: text })\n${script}`)
    const worker = c.start({ cli: 'talker', prompt: 'hello', cwd: dir }, { kind: 'session', id: 's' })
    await c.wait([worker.id], { timeoutMs: 30000 })
    return { worker, events: c.eventsOf(worker.id) }
  }
  try {
    c.addRunner({ id: 'talker', bin: process.execPath, argv: [join(dir, 'tool.mjs'), '{prompt}'], stream: 'ndjson', parse: 'kimi' })
    for (const [how, end, length] of [['just over', '\\n', 8_000_001], ['far over', '\\n', 20_000_000], ['with no line end', '', 9_000_000]]) {
      const { worker, events } = await run(`process.stdout.write(said('working on it') + '\\n' + said('x'.repeat(${length - size})) + '${end}')`)
      assert.equal(worker.status, 'failed', how); assert.equal(worker.exitCode, 0)
      assert.deepEqual(events.filter(event => event.kind === 'say').map(event => event.text), ['working on it'], how)
      assert.equal(events.filter(event => event.kind === 'error' && event.text.includes(`too long to read (${length.toLocaleString('en')} characters`)).length, 1, how)
      assert.match(worker.result, /too long to read/, 'an earlier message is not passed off as the result')
    }
    const after = await run(`process.stdout.write(said('x'.repeat(9_000_000)) + '\\n' + said('the end') + '\\n')`)
    assert.equal(after.worker.status, 'failed'); assert.equal(after.worker.result, 'the end', 'what comes after it is still read')
    const fits = await run(`process.stdout.write(said('x'.repeat(${8_000_000 - size})) + '\\n')`)
    assert.equal(fits.worker.status, 'done', 'a line of exactly the most is read as before')
    assert.ok(fits.events.some(event => event.kind === 'say')); assert.ok(!fits.events.some(event => event.kind === 'error'))
    const loud = await run(`process.stderr.write('e'.repeat(9_000_000) + '\\n'); process.stdout.write(said('fine') + '\\n')`)
    assert.equal(loud.worker.status, 'done', 'a long line on the error channel fails nothing'); assert.equal(loud.worker.result, 'fine')
  } finally { c.close(); rmSync(dir, { recursive: true, force: true }) }
  console.log('ok   a data record over 8,000,000 characters fails the run and says why, and is never shown as speech')
}

{ // ---- the built-in runner: its access flags, fresh and resumed, and the settings of the profile and of DSH's home folder
  const dir = mkdtempSync(join(tmpdir(), 'crew-dsh-')), bin = join(dir, 'bin'), home = join(dir, 'home'), state = join(dir, 'state'), saw = join(dir, 'saw')
  mkdirSync(bin); mkdirSync(join(home, 'profiles', 'web'), { recursive: true })
  writeFileSync(join(bin, 'dsh'), `#!${process.execPath}\nrequire('node:fs').writeFileSync(${JSON.stringify(saw)}, JSON.stringify({ argv: process.argv.slice(2), env: process.env }))\n`, { mode: 0o755 })
  const set = { DSH_HOME: home, PATH: `${bin}:${process.env.PATH}`, CHECK_PROFILE_KEY: 'profile', CHECK_SHARED_KEY: 'shared', CHECK_HOME_KEY: 'home', CHECK_INSERT_KEY: 'insert' }
  const before = Object.fromEntries(Object.keys(set).map(name => [name, process.env[name]]))
  Object.assign(process.env, set)
  const c = new Crew({ stateDir: state })
  try {
    c.setTeam([{ name: 'Default', cli: 'dsh' }, { name: 'Routine', cli: 'dsh', access: 'routine', extraArgs: ['--own'] }, { name: 'Full', cli: 'dsh', access: 'full' }])
    const seen = async request => {
      rmSync(saw, { force: true })
      const worker = c.start({ prompt: '- hello', cwd: dir, ...request }, { kind: 'session', id: 's' })
      await c.wait([worker.id], { timeoutMs: 20000 })
      return JSON.parse(readFileSync(saw, 'utf8'))
    }
    // every argument in its place; the last one is the prompt, with the board's own words around it
    const patch = join(state, 'dsh-agent-default-37a8eec1ce19.patch.yml'), start = ['--profile', 'headless', '--patch', patch]
    const routine = ['--permission-mode', 'workspace-write', '--approval-policy', 'never'], full = ['--permission-mode', 'danger-full-access', '--approval-policy', 'never']
    const resumed = ['--session-id', 'session-1']
    for (const [how, request, want] of [
      ['routine', { as: 'Routine', extra_args: ['--more'] }, [...start, ...routine, '--json', '--own', '--more', '--']],
      ['routine, resumed', { as: 'Routine', resume: 'session-1' }, [...start, ...routine, '--json', ...resumed, '--own', '--']],
      ['full', { as: 'Full' }, [...start, ...full, '--json', '--']],
      ['full, resumed', { as: 'Full', resume: 'session-1' }, [...start, ...full, '--json', ...resumed, '--']],
      ['no level', { as: 'Default' }, [...start, '--json', '--']],
      ['no level, resumed', { as: 'Default', resume: 'session-1' }, [...start, '--json', ...resumed, '--']],
      ['no level, in its own copy', { as: 'Default', inCopy: true }, [...start, ...routine, '--json', '--']],
      ['nobody on the team, with the owner\'s choice', { cli: 'dsh', access: 'full' }, [...start, ...full, '--json', '--']],
    ]) {
      const { argv } = await seen(request)
      assert.deepEqual(argv.slice(0, -1), want, how); assert.match(argv.at(-1), /- hello/, how)
    }
    assert.deepEqual(readdirSync(state).filter(name => name.endsWith('.patch.yml')), ['dsh-agent-default-37a8eec1ce19.patch.yml'], 'no access patch is written')
    console.log('ok   a DSH run gets its access level as flags, fresh or resumed, and none without a level')

    { // two models that read the same once their marks are replaced each get a file of their own
      const patches = mkdtempSync(join(dir, 'patches-'))
      const dash = dshPatch(patches, 'p:a-b'), under = dshPatch(patches, 'p:a_b')
      assert.notEqual(dash, under, 'one file would be written over by the other')
      for (const file of [dash, under]) assert.match(file, /dsh-agent-p_a_b-[0-9a-f]{12}\.patch\.yml$/, 'a readable name, then a short hash of the model')
      assert.match(readFileSync(dash, 'utf8'), /^    model: "a-b"$/m); assert.match(readFileSync(under, 'utf8'), /^    model: "a_b"$/m)
      assert.equal(dshPatch(patches), join(patches, 'dsh-agent-default-37a8eec1ce19.patch.yml'), 'no model: the same name every time')
      for (const file of readdirSync(patches)) assert.equal(statSync(join(patches, file)).mode & 0o777, 0o600, `${file} is the owner's alone`)
      // the same model and the same words again: the file is left exactly as it is
      const long = new Date(Date.now() - 3_600_000)
      utimesSync(dash, long, long)
      const before = statSync(dash).mtimeMs
      assert.equal(dshPatch(patches, 'p:a-b'), dash); assert.equal(statSync(dash).mtimeMs, before, 'nothing was written')
      // other words are put in its place whole, and still the owner's alone
      writeFileSync(dash, 'stale\n')
      assert.equal(dshPatch(patches, 'p:a-b'), dash); assert.match(readFileSync(dash, 'utf8'), /^    model: "a-b"$/m); assert.equal(statSync(dash).mode & 0o777, 0o600)
      assert.deepEqual(readdirSync(patches).sort(), [dash, under, dshPatch(patches)].map(file => file.slice(patches.length + 1)).sort(), 'no half-written file is left beside them')
      console.log('ok   a DSH patch file is named by its model exactly, written whole, private, and left alone when nothing changed')
    }

    const signIns = '- id: credentials\n  disabled: false\n- id: authorization\n  disabled: false\n- id: deepseek-account\n  disabled: false\n'
    const written = model => readFileSync(dshPatch(state, model), 'utf8')
    const provider = (name, model, key) => `      ${name}:\n        apiKeyEnv: ${key}\n        models:\n          - id: ${model}\n`
    const models = (...providers) => `- id: llm-pi-ai\n  config:\n    providers:\n${providers.join('')}`
    const chosen = (name, model) => `- id: agent-default-model\n  config:\n    provider: ${name}\n    model: ${model}\n`
    const explicit = "- id: agent-default-model\n  name: '@deepseek-ai/dsh-agent-default-model'\n  config:\n    provider: \"other\"\n    model: \"m:1\"\n"
    const profileFile = join(home, 'profiles', 'web', 'cordis.patch.yml'), homeFile = join(home, 'cordis.patch.yml')
    assert.equal(written().trimStart(), signIns, 'no settings file at all'); assert.equal(written('other:m:1'), explicit + signIns)
    assert.deepEqual(dshModels(), { models: [], fallback: undefined })

    const oldModels = models(provider('mine', 'old', 'CHECK_PROFILE_KEY')), oldChoice = chosen('mine', 'old')
    writeFileSync(profileFile, `# the profile\n${oldModels}${oldChoice}`)
    const profileOnly = { models: [{ value: 'mine:old', label: 'mine · old' }], fallback: 'mine:old' }
    const same = (text, want, why) => assert.equal(text.replace(/\n+/g, '\n'), want, why)
    assert.deepEqual(dshModels(), profileOnly); same(written(), oldModels + oldChoice + signIns, 'no home file'); same(written('other:m:1'), oldModels + explicit + signIns)
    for (const empty of ['', '# nothing yet\n', '[]\n']) {
      writeFileSync(homeFile, empty)
      assert.deepEqual(dshModels(), profileOnly); same(written(), oldModels + oldChoice + signIns, 'a home file with nothing in it')
    }

    // the home file wins block by block; what only one side has is kept
    writeFileSync(homeFile, oldChoice.replace('old', 'new').trimEnd())
    assert.deepEqual(dshModels(), { models: profileOnly.models, fallback: 'mine:new' })
    same(written(), oldModels + chosen('mine', 'new') + signIns)

    const newModels = models(provider('mine', 'new', 'CHECK_SHARED_KEY'), provider('added', 'extra', 'CHECK_HOME_KEY')), insert = '- insert:\n    - id: tool\n      config:\n        apiKeyEnv: CHECK_INSERT_KEY\n'
    writeFileSync(homeFile, `---\n# the home file\n${insert}${newModels}${insert}${chosen('added', 'extra')}`)
    assert.deepEqual(dshModels(), { models: [{ value: 'mine:new', label: 'mine · new' }, { value: 'added:extra', label: 'added · extra' }], fallback: 'added:extra' })
    same(written(), newModels + chosen('added', 'extra') + signIns, 'and a row that is no `- id:` block is never copied along')
    same(written('other:m:1'), newModels + explicit + signIns, 'a model that was asked for replaces only the default')
    const { env } = await seen({ as: 'Default' })
    assert.equal(env.CHECK_HOME_KEY, 'home', 'a key named only in the home file reaches the run'); assert.equal(env.CHECK_SHARED_KEY, 'shared'); assert.equal(env.CHECK_INSERT_KEY, 'insert')
    assert.equal(env.CHECK_PROFILE_KEY, undefined, 'one named only in a block that was replaced does not')

    writeFileSync(homeFile, oldModels); writeFileSync(profileFile, `${insert}${oldChoice}`)
    assert.deepEqual(dshModels(), profileOnly, 'one block from each'); same(written(), oldModels + oldChoice + signIns)
    rmSync(profileFile); writeFileSync(homeFile, oldModels + oldChoice)
    assert.deepEqual(dshModels(), profileOnly, 'a home file and no profile file')
  } finally {
    c.close()
    for (const [name, value] of Object.entries(before)) if (value === undefined) delete process.env[name]; else process.env[name] = value
    rmSync(dir, { recursive: true, force: true })
  }
  console.log('ok   DSH\'s home settings win over the profile\'s, block by block, and saved sign-ins are on in every patch')
}

{ // ---- the built-in runner is found only when its program is on the PATH
  const bin = mkdtempSync(join(tmpdir(), 'crew-path-')), at = new URL('../lib/crew.js', import.meta.url).href
  // each look is a program of its own: what was found is remembered for a minute, and this one's PATH stays as it is
  const found = () => {
    const look = spawnSync(process.execPath, ['--input-type=module', '-e', `import { Crew } from ${JSON.stringify(at)}
      const crew = new Crew({ stateDir: ${JSON.stringify(join(bin, 'state'))} })
      process.stdout.write(crew.runnerList().find(runner => runner.id === 'dsh').found === true ? 'yes' : 'no'); crew.close()`], { env: { ...process.env, PATH: bin }, encoding: 'utf8', timeout: 20000 })
    assert.equal(look.status, 0, look.stderr)
    return look.stdout // a plain word: console.log would colour a boolean under FORCE_COLOR
  }
  assert.equal(found(), 'no', 'no dsh on the PATH')
  writeFileSync(join(bin, 'dsh'), '#!/bin/sh\nexit 0\n', { mode: 0o755 })
  assert.equal(found(), 'yes', 'a dsh on the PATH')
  rmSync(bin, { recursive: true, force: true })
  console.log('ok   DSH itself is reported as found only when dsh is on the PATH')
}

const root = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, ''), installer = join(root, 'add-to-web.sh')
{ // ---- DSH's home folder: one rule for the add-on and for the installer, and the same one DSH has
  const before = { DSH_HOME: process.env.DSH_HOME, HOME: process.env.HOME }, user = mkdtempSync(join(tmpdir(), 'crew-user-'))
  process.env.HOME = user
  try {
    assert.equal(homedir(), user, 'the test has a home folder of its own')
    for (const [named, want] of [[undefined, join(user, '.dsh')], ['', join(user, '.dsh')], [' \t ', join(user, '.dsh')], ['~', user], ['~/hive', join(user, 'hive')], ['~\\hive', join(user, 'hive')], ['/srv/dsh/../hive/', '/srv/hive'], ['some/where', resolve('some/where')], ['~other/hive', resolve('~other/hive')]]) {
      if (named === undefined) delete process.env.DSH_HOME; else process.env.DSH_HOME = named
      assert.equal(dshHome(), want, `the add-on, for ${JSON.stringify(named)}`)
      const script = spawnSync('bash', [installer, '--home'], { env: process.env, encoding: 'utf8' })
      assert.equal(script.stdout, `${want}\n`, `the installer, for ${JSON.stringify(named)}: ${script.stderr}`)
    }
    // the settings are read from there, and one run's own environment does not lead them anywhere else
    const settings = (home, model) => { mkdirSync(join(home, 'profiles', 'web'), { recursive: true }); writeFileSync(join(home, 'profiles', 'web', 'cordis.patch.yml'), `- id: agent-default-model\n  config:\n    provider: p\n    model: ${model}\n`) }
    settings(join(user, 'hive'), 'the-right-one'); settings(join(user, 'elsewhere'), 'the-wrong-one')
    process.env.DSH_HOME = '~/hive'
    assert.match(readFileSync(dshPatch(user), 'utf8'), /the-right-one/)
    const bin = join(user, 'bin'); mkdirSync(bin); writeFileSync(join(bin, 'dsh'), '#!/bin/sh\nexit 0\n', { mode: 0o755 })
    const path = process.env.PATH; process.env.PATH = `${bin}:${path}`
    const c = new Crew({ stateDir: join(user, 'state') })
    try {
      const worker = c.start({ cli: 'dsh', prompt: 'hello', cwd: user, env: { DSH_HOME: join(user, 'elsewhere') } }, { kind: 'session', id: 's' })
      await c.wait([worker.id], { timeoutMs: 8000 })
      const patch = readdirSync(join(user, 'state')).filter(name => name.endsWith('.patch.yml')).map(name => readFileSync(join(user, 'state', name), 'utf8')).join('\n')
      assert.match(patch, /the-right-one/); assert.doesNotMatch(patch, /the-wrong-one/)
    } finally { c.stopAll?.(); process.env.PATH = path }
    // and the whole install, with a ~ in DSH_HOME
    const manifest = join(user, 'hive', 'profiles', 'web', 'package.json')
    writeFileSync(manifest, JSON.stringify({ dsh: { profile: { bundles: [] } } }))
    const added = spawnSync('bash', [installer], { env: process.env, cwd: user, encoding: 'utf8' })
    assert.equal(added.status, 0, added.stdout + added.stderr); assert.deepEqual(JSON.parse(readFileSync(manifest, 'utf8')).dsh.profile.bundles, ['dsh-crew'])
    assert.ok(added.stdout.includes(join(user, 'hive', 'state', 'crew'))); assert.equal(existsSync(join(user, '~')), false)
  } finally { for (const [name, value] of Object.entries(before)) if (value === undefined) delete process.env[name]; else process.env[name] = value }
  console.log('ok   a blank or ~ DSH_HOME leads the add-on, its settings and the installer to the same folder as DSH')
}

{ // ---- the installer leaves another install alone, holds DSH's lock, and puts everything back when it fails
  const home = mkdtempSync(join(tmpdir(), 'crew-install-')), profile = join(home, 'profiles', 'web'), manifest = join(profile, 'package.json'), link = join(profile, 'node_modules', 'dsh-crew')
  const start = `${JSON.stringify({ name: 'p', dependencies: { 'dsh-crew': 'link:/other' }, dsh: { profile: { bundles: ['a', 'dsh-crew'] } } }, null, 2)}\n`
  const env = more => ({ ...process.env, DSH_HOME: home, ...more }), run = (args = [], more) => spawnSync('bash', [installer, ...args], { env: env(more), encoding: 'utf8', timeout: 20000 })
  const files = () => readdirSync(profile).sort().join()
  mkdirSync(join(profile, 'node_modules'), { recursive: true }); writeFileSync(manifest, start)

  const other = join(home, 'other-copy'); mkdirSync(other)
  for (const target of [other, join(home, 'gone')]) {
    symlinkSync(target, link)
    for (const args of [[], ['--remove'], ['--check']]) {
      const refused = run(args)
      assert.equal(refused.status, 1, `${args} ${target}`); assert.match(refused.stdout, /already points at another copy/); assert.ok(refused.stdout.includes(target))
      assert.equal(readlinkSync(link), target, 'the other link is still there'); assert.equal(readFileSync(manifest, 'utf8'), start); assert.equal(files(), 'node_modules,package.json')
    }
    rmSync(link)
  }
  assert.ok(existsSync(other))
  symlinkSync(`${root}/lib/..`, link) // this very checkout, written another way
  assert.equal(run().status, 0); assert.equal(run(['--remove']).status, 0); assert.equal(existsSync(link), false)
  console.log('ok   the installer refuses to replace or remove a link to another copy, and knows its own however it is written')

  rmSync(`${manifest}.bak-crew`); writeFileSync(manifest, start)
  writeFileSync(`${manifest}.lock`, `${process.pid}\n`)
  const waited = run()
  assert.equal(waited.status, 1); assert.match(waited.stdout, new RegExp(`changing this DSH profile right now \\(process ${process.pid}\\)`))
  assert.equal(readFileSync(manifest, 'utf8'), start); assert.equal(existsSync(link), false); assert.equal(readFileSync(`${manifest}.lock`, 'utf8'), `${process.pid}\n`, 'a lock of another program is never removed')
  assert.equal(run(['--check']).status, 0, '--check changes nothing, so it waits for nothing')
  const patient = spawn('bash', [installer], { env: env(), stdio: 'ignore' }), finished = new Promise(resolve => patient.once('exit', resolve))
  await new Promise(resolve => setTimeout(resolve, 500))
  assert.equal(readFileSync(manifest, 'utf8'), start, 'it changes nothing while it waits')
  rmSync(`${manifest}.lock`)
  assert.equal(await finished, 0, 'and carries on once the other is done'); assert.equal(existsSync(`${manifest}.lock`), false)

  // the lock is there, with the installer's own number, while the file is being changed; and a failure there undoes everything
  const bin = join(home, 'bin'), saw = join(home, 'saw'); mkdirSync(bin)
  writeFileSync(join(bin, 'node'), `#!/bin/sh\nif [ "$1" = - ] && [ "$#" -ge 3 ]; then cat "$2.lock" > ${JSON.stringify(saw)}; echo "$PPID" >> ${JSON.stringify(saw)}; echo broken > "$2"; exit 1; fi\nexec ${JSON.stringify(process.execPath)} "$@"\n`, { mode: 0o755 })
  const failing = { PATH: `${bin}:${process.env.PATH}` }
  const installed = readFileSync(manifest, 'utf8'), backup = readFileSync(`${manifest}.bak-crew`, 'utf8')
  const failed = run(['--remove'], failing)
  assert.notEqual(failed.status, 0); assert.match(failed.stdout, /put back as it was/)
  const [holder, script] = readFileSync(saw, 'utf8').trim().split('\n'); assert.equal(holder, script)
  assert.equal(readFileSync(manifest, 'utf8'), installed); assert.equal(readlinkSync(link), root); assert.equal(readFileSync(`${manifest}.bak-crew`, 'utf8'), backup, 'an earlier backup is kept')
  assert.equal(files(), 'node_modules,package.json,package.json.bak-crew')
  rmSync(profile, { recursive: true }); mkdirSync(profile); writeFileSync(manifest, start)
  assert.notEqual(run([], failing).status, 0)
  assert.equal(readFileSync(manifest, 'utf8'), start); assert.equal(files(), 'package.json', 'a backup, a folder and a link made just now are gone again')
  rmSync(home, { recursive: true, force: true })
  console.log('ok   the installer holds the profile lock DSH uses, waits for another holder, and a failure puts everything back')
}

// ---- Wave 9: a group is signalled only by a real process number above 1, and only while it is still the run's own
{
  const realKill = process.kill
  const sent = []
  process.kill = (...args) => { sent.push(args); return true } // nothing is really signalled while the dangerous numbers are tried
  try {
    assert.ok(startOf(1), 'the first program of the system is there to be mistaken for a run')
    for (const pid of [0, 1, -1, -2, 1.5, NaN, Infinity, '4242', null, undefined]) {
      for (const signal of [0, 'SIGTERM', 'SIGKILL']) assert.equal(killGroup(pid, startOf(1), signal), false, `${pid} is never signalled as a group`)
    }
    assert.equal(killGroup(process.pid, undefined, 'SIGTERM'), false, 'with no start time to compare, nothing is signalled')
    assert.equal(killGroup(process.pid, 'not-when-it-started', 'SIGTERM'), false, 'a number now held by another program is left alone')
    assert.deepEqual(sent, [], 'no signal was sent at all')
  } finally { process.kill = realKill }
  console.log('ok   Wave 9: killGroup refuses process numbers 0, 1 and -1, whatever start time it is given')
}
{
  const alive = pid => { try { process.kill(pid, 0); return true } catch { return false } }
  const gone = async pid => { for (let turn = 0; turn < 100 && alive(pid); turn++) await new Promise(done => setTimeout(done, 50)); return !alive(pid) }
  // a bystander in a group of its own: what a reused process number would be
  const bystander = spawn('sleep', ['60'], { detached: true, stdio: 'ignore' })
  const dir = mkdtempSync(join(tmpdir(), 'crew-reused-'))
  const c = new Crew({ stateDir: dir })
  try {
    const born = startOf(bystander.pid)
    assert.ok(born)
    assert.equal(killGroup(bystander.pid, `${born}0`, 'SIGKILL'), false, 'another start time: not the program that was started')
    assert.equal(killGroup(bystander.pid, undefined, 'SIGKILL'), false)
    assert.equal(alive(bystander.pid), true)
    assert.equal(killGroup(bystander.pid, born, 0), true, 'the program that was started is found')

    // a run whose saved number now belongs to the bystander: stopping it, and its ending, leave the bystander alone
    await new Promise(done => setTimeout(done, 100)) // start times are told in hundredths of a second: the two must differ
    const run = c.start({ command: 'sleep 60', cwd: dir }, { kind: 'session', id: 's' })
    const own = run.pid
    assert.ok(own > 1 && run.pidStart); assert.notEqual(run.pidStart, born)
    run.pid = bystander.pid // as if the number had been given out again; pidStart is still the run's own
    c.stop(run.id)
    await c.wait([run.id], { timeoutMs: 8000 })
    assert.equal(run.status, 'stopped'); assert.equal(await gone(own), true, 'the run itself is still stopped, through its own handle')
    await new Promise(done => setTimeout(done, 300))
    assert.equal(alive(bystander.pid), true, 'the program that holds the number now was not signalled')

    // and a run that is the one that was started is stopped with everything in its group
    const whole = c.start({ command: 'sleep 60 & echo $! > child.pid; wait', cwd: dir }, { kind: 'session', id: 's' })
    for (let turn = 0; turn < 100 && !existsSync(join(dir, 'child.pid')); turn++) await new Promise(done => setTimeout(done, 50))
    const child = Number(readFileSync(join(dir, 'child.pid'), 'utf8'))
    c.stop(whole.id)
    await c.wait([whole.id], { timeoutMs: 8000 })
    assert.equal(await gone(child), true, 'the group of a run that is still itself is signalled')

    // after a restart: a saved run whose number another program holds now is marked lost and that program is left alone
    const saved = join(dir, 'restart'); mkdirSync(saved)
    const lost = pidStart => ({ id: 'w-saved', name: 'Saved', status: 'running', pid: bystander.pid, pidStart, parent: { kind: 'session', id: 's' }, startedBy: { kind: 'session', id: 's' } })
    writeFileSync(join(saved, 'workers.json'), JSON.stringify([lost(`${born}0`)]))
    const again = new Crew({ stateDir: saved })
    try { assert.equal(again.get('w-saved').status, 'lost') } finally { again.close() }
    await new Promise(done => setTimeout(done, 300))
    assert.equal(alive(bystander.pid), true, 'a restart does not signal the program that holds the number now')
    // while a saved run that is still the program that was started is stopped, as before
    writeFileSync(join(saved, 'workers.json'), JSON.stringify([lost(born)]))
    const third = new Crew({ stateDir: saved })
    try { assert.equal(third.get('w-saved').status, 'lost') } finally { third.close() }
    await new Promise(done => bystander.once('exit', done))
    assert.equal(killGroup(bystander.pid, born, 0), false, 'gone, with nothing left in its group: no signal')
  } finally { try { process.kill(-bystander.pid, 'SIGKILL') } catch { /* already gone */ } c.stopAll(); c.close(); rmSync(dir, { recursive: true, force: true }) }
  console.log('ok   Wave 9: a reused process number is never signalled as a group; the run itself is still stopped')
}

// ---- Wave 11: a run whose group has already gone books no later kill; any other outcome of the first signal still does
{
  const dir = mkdtempSync(join(tmpdir(), 'crew-finish-'))
  const c = new Crew({ stateDir: dir })
  const realKill = process.kill, realTimeout = globalThis.setTimeout
  const bystander = spawn('sleep', ['60'], { detached: true, stdio: 'ignore' })
  const own = []
  /** End a run by hand with the system answering the first signal as told; what was signalled and the kills booked for later. */
  const ending = (answer, change = () => {}) => {
    const run = c.start({ command: 'sleep 60', cwd: dir }, { kind: 'session', id: 's' })
    own.push(run.pid); assert.ok(run.pid > 1 && run.pidStart)
    change(run)
    const group = run.pid, sent = [], booked = []
    process.kill = (...args) => { sent.push(args); return answer() }
    globalThis.setTimeout = (fn, ms, ...rest) => ms === 3000 ? (booked.push(fn), { unref() {} }) : realTimeout(fn, ms, ...rest) // the later kill is caught, never waited for
    try {
      c.finish(run, 'done', { exitCode: 0 })
      const first = [...sent]
      for (const later of booked) later()
      return { run, group, first, sent, booked }
    } finally { process.kill = realKill; globalThis.setTimeout = realTimeout }
  }
  const refuse = code => () => { throw Object.assign(new Error(`kill ${code}`), { code }) }
  try {
    const gone = ending(refuse('ESRCH'))
    assert.equal(gone.run.status, 'done'); assert.deepEqual(gone.first, [[-gone.group, 'SIGTERM']], 'the group is signalled once')
    assert.equal(gone.booked.length, 0, 'no such group any more: no later kill is booked'); assert.deepEqual(gone.sent, gone.first)

    const there = ending(() => true)
    assert.deepEqual(there.first, [[-there.group, 'SIGTERM']])
    assert.equal(there.booked.length, 1, 'a signal that was delivered is followed by the hard stop, 3000 ms later')
    assert.deepEqual(there.sent, [[-there.group, 'SIGTERM'], [-there.group, 'SIGKILL']], 'and the hard stop goes to the same group')

    const denied = ending(refuse('EPERM'))
    assert.equal(denied.booked.length, 1, 'a signal refused for another reason is not taken for a group that has gone')
    assert.deepEqual(denied.sent, [[-denied.group, 'SIGTERM'], [-denied.group, 'SIGKILL']])

    const born = startOf(bystander.pid)
    assert.ok(born)
    // start times are told in hundredths of a second: wait until a program started now gets another one than the bystander
    for (let turn = 0, same = true; same && turn < 100; turn++) {
      await new Promise(done => setTimeout(done, 20))
      const probe = spawn('sleep', ['60'], { stdio: 'ignore' })
      same = startOf(probe.pid) === born
      probe.kill('SIGKILL')
    }
    const reused = ending(() => true, run => { assert.notEqual(run.pidStart, born); run.pid = bystander.pid }) // as if the number had been given out again
    assert.equal(reused.group, bystander.pid); assert.equal(reused.booked.length, 1, 'a number held by another program is not a group that has gone: the later look is still booked')
    assert.deepEqual(reused.sent, [], 'and the program that holds the number now is signalled neither at once nor later')

    const unnumbered = ending(() => true, run => { delete run.pidStart })
    assert.equal(unnumbered.booked.length, 1); assert.deepEqual(unnumbered.sent, [], 'with no start time to compare, nothing is signalled')
  } finally {
    process.kill = realKill; globalThis.setTimeout = realTimeout
    for (const pid of [...own, bystander.pid]) { try { process.kill(-pid, 'SIGKILL') } catch { /* already gone */ } }
    c.close(); rmSync(dir, { recursive: true, force: true })
  }
  console.log('ok   Wave 11: the end of a run books its hard stop unless the group has already gone (ESRCH), and never signals a reused number')
}

// ---- Wave 9: a save that changes an agent's tool or its model is a switch; flags alone, or a new agent, are not
{
  const dir = mkdtempSync(join(tmpdir(), 'crew-switched-'))
  const c = new Crew({ stateDir: dir })
  try {
    const save = (...team) => { c.setTeam(team); return c.switched }
    assert.deepEqual(save({ name: 'A', cli: 'claude', model: 'one' }, { name: 'B', cli: 'claude' }, { name: 'C', cli: 'claude', model: 'kept', extraArgs: ['--x'] }), [], 'new people have nobody to compare with')
    assert.deepEqual(save({ name: 'A', cli: 'claude', model: 'two' }, { name: 'B', cli: 'claude' }, { name: 'C', cli: 'claude', model: 'kept', extraArgs: ['--x'] }), ['A'], 'a model replaced')
    assert.deepEqual(save({ name: 'A', cli: 'claude', model: 'two' }, { name: 'B', cli: 'claude', model: 'added' }, { name: 'C', cli: 'claude', model: 'kept', extraArgs: ['--x'] }), ['B'], 'a model added')
    assert.deepEqual(save({ name: 'A', cli: 'claude' }, { name: 'B', cli: 'claude', model: 'added' }, { name: 'C', cli: 'claude', model: 'kept', extraArgs: ['--y', '--z'] }), ['A'], 'a model removed; flags alone are not a switch')
    assert.deepEqual(save({ name: 'A', cli: 'kimi' }, { name: 'B', cli: 'claude', model: 'added' }, { name: 'C', cli: 'claude', model: 'kept', role: 'edited' }, { name: 'D', cli: 'claude', model: 'new' }), ['A'], 'a tool changed; a new agent and an edited role are not switches')
    assert.deepEqual(save({ name: 'A2', was: 'A', cli: 'kimi', model: 'renamed-and-moved' }, { name: 'B', cli: 'claude', model: 'added' }), ['A2'], 'a renamed agent is compared with what it was')
  } finally { c.close(); rmSync(dir, { recursive: true, force: true }) }
  console.log('ok   Wave 9: setTeam marks a model-only change as a switch, and not a flags-only change or a new agent')
}

// ---- Wave 9: after a restart, what a run left in its group is stopped even when its own program has gone; a reused number is not
{
  const alive = pid => { try { process.kill(pid, 0); return true } catch { return false } }
  const gone = async pid => { for (let turn = 0; turn < 100 && alive(pid); turn++) await new Promise(done => setTimeout(done, 50)); return !alive(pid) }
  const dir = mkdtempSync(join(tmpdir(), 'crew-restart-group-'))
  const saved = (pid, pidStart) => writeFileSync(join(dir, 'workers.json'), JSON.stringify([{ id: 'w-saved', name: 'Saved', status: 'running', pid, pidStart, parent: { kind: 'session', id: 's' }, startedBy: { kind: 'session', id: 's' } }]))
  const restart = () => { const crew = new Crew({ stateDir: dir }); try { assert.equal(crew.get('w-saved').status, 'lost') } finally { crew.close() } }
  // a run's own program that ends and leaves a child behind in its group
  const leader = spawn('sh', ['-c', `sleep 60 & echo $! > "${join(dir, 'left.pid')}"; sleep 0.5`], { detached: true, stdio: 'ignore' })
  const bystander = spawn('sleep', ['60'], { detached: true, stdio: 'ignore' })
  let left
  try {
    const born = startOf(leader.pid), other = startOf(bystander.pid)
    assert.ok(born && other)
    await new Promise(done => leader.once('exit', done))
    left = Number(readFileSync(join(dir, 'left.pid'), 'utf8'))
    assert.equal(startOf(leader.pid), undefined, 'the run\'s own program has gone'); assert.equal(alive(left), true, 'and what it left behind is still going')

    saved(bystander.pid, `${other}0`) // the number belongs to another program now
    restart()
    await new Promise(done => setTimeout(done, 300))
    assert.equal(alive(bystander.pid), true, 'a reused number is not signalled after a restart')
    saved(leader.pid, undefined) // no start time was saved: nothing to tell it by
    restart()
    await new Promise(done => setTimeout(done, 300))
    assert.equal(alive(left), true, 'without a saved start time nothing is signalled')

    saved(leader.pid, born)
    restart()
    assert.equal(await gone(left), true, 'the group a run left behind is stopped after a restart')
  } finally { for (const pid of [left, bystander.pid]) { try { process.kill(pid, 'SIGKILL') } catch { /* already gone */ } } rmSync(dir, { recursive: true, force: true }) }
  console.log('ok   Wave 9: a restart stops the group a run left behind after its own program ended, and never a reused number')
}

{ // ---- a request that is wrong in itself is refused for that, however busy the collective is: "wait for a place" is for sound requests only
  const dir = mkdtempSync(join(tmpdir(), 'crew-order-'))
  const busy = new Crew({ stateDir: dir, maxRunning: 0 }) // no place free at all
  try {
    busy.team = [{ name: 'Boss', cli: 'claude' }]
    const page = { kind: 'session', id: 's1' }, run = { kind: 'worker', id: 'w-none' }
    assert.equal(busy.full(), true)
    for (const name of ['you', 'Board', 'owner', 'session:1', 'routine:nightly']) assert.throws(() => busy.start({ command: 'true', name }, page), /not a name a run can have/, name)
    assert.throws(() => busy.start({ command: 'true', name: 'Boss' }, run), /a helper cannot take its name/)
    assert.throws(() => busy.start({ command: 'true', name: 'Boss #2' }, run), /looks like a run of Boss/)
    assert.throws(() => busy.start({ as: 'Nobody', prompt: 'x' }, page), /Nobody called Nobody is on the team/)
    assert.throws(() => busy.start({ as: 'Boss', prompt: 'x', step: { cli: 'grok' } }, page), /not on the ladder/)
    assert.throws(() => busy.start({ prompt: 'x' }, page), /Say which CLI to use/)
    assert.throws(() => busy.start({ cli: 'claude' }, page), /A worker needs a prompt/)
    assert.throws(() => busy.start({ command: 'true', name: 'fits' }, page), /^Error: 0 workers are already running; wait for one or stop one$/)
    assert.equal(busy.list().length, 0, 'nothing was started')
    console.log('ok   Wave 18: a full collective still refuses a wrong name, agent, step or prompt for what is wrong with it')
  } finally { busy.close(); rmSync(dir, { recursive: true, force: true }) }
}
