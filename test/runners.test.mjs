// Checks the runner table without DSH, a model, or a signed-in CLI: only the argv arithmetic.
// Run with: node test/runners.test.mjs
import './tidy.mjs'
import assert from 'node:assert/strict'
import { MAX_OUTPUT_BYTES, PRESETS, boundedOutput, buildArgv, capBytes, commandFor, listModels, normalizeRunner, presetIds, readModels, runnerFor, runnerIds, truncatedNote } from '../lib/runners.js'

let passed = 0
const check = (name, fn) => {
  try { fn(); passed++; console.log(`ok   ${name}`) }
  catch (error) { console.log(`FAIL ${name}\n     ${error.message}`); process.exitCode = 1 }
}

const claude = PRESETS.claude
const hermes = PRESETS.hermes
const codex = PRESETS.codex

check('the presets changed by this edit are all there', () => {
  for (const id of ['claude', 'kimi', 'grok', 'cursor-agent', 'codex', 'agy', 'hermes', 'dsh']) assert.ok(presetIds().includes(id), `${id} is missing`)
  assert.equal(runnerFor('zcode'), undefined, 'zcode was removed')
})

check('every preset but dsh passes its task through', () => {
  for (const id of presetIds()) {
    if (id === 'dsh') continue
    assert.ok(PRESETS[id].argv.some(token => token.includes('{prompt}')), `${id} has no {prompt}`)
  }
})

check('claude: model, resume, extra and the stream flags land in order', () => {
  assert.deepEqual(
    commandFor(claude, { prompt: 'TASK', model: 'opus', resume: 's-1', extra: ['--dangerously-skip-permissions'] }),
    ['claude', '-p', 'TASK', '--model', 'opus', '--resume', 's-1', '--dangerously-skip-permissions', '--output-format', 'stream-json', '--verbose'],
  )
})

check('claude: no model and no resume leaves no dangling flags', () => {
  assert.deepEqual(
    commandFor(claude, { prompt: 'TASK' }),
    ['claude', '-p', 'TASK', '--output-format', 'stream-json', '--verbose'],
  )
})

check('a run that passes its own output format keeps it, and ours is not added', () => {
  assert.deepEqual(
    commandFor(claude, { prompt: 'TASK', extra: ['--output-format', 'json'] }),
    ['claude', '-p', 'TASK', '--output-format', 'json'],
  )
})

check('hermes: single-query mode is a subcommand', () => {
  assert.deepEqual(commandFor(hermes, { prompt: 'TASK', model: 'ignored' }), ['hermes', 'chat', '-q', 'TASK'])
})

check('codex: the resume pair drops together when there is nothing to resume', () => {
  assert.deepEqual(
    commandFor(codex, { prompt: 'TASK' }),
    ['codex', 'exec', '--json', '--skip-git-repo-check', 'TASK'],
  )
  assert.deepEqual(
    commandFor(codex, { prompt: 'TASK', resume: 'th-9' }),
    ['codex', 'exec', '--json', '--skip-git-repo-check', 'resume', 'th-9', 'TASK'],
  )
})

check('cursor-agent asks for plain text, because nothing here reads its stream', () => {
  assert.deepEqual(commandFor(PRESETS['cursor-agent'], { prompt: 'TASK' }), ['cursor-agent', '-p', 'TASK', '-o', 'text'])
})

check('a task with spaces stays one argument', () => {
  const argv = commandFor(hermes, { prompt: 'fix the build -- and then stop' })
  assert.deepEqual(argv, ['hermes', 'chat', '-q', 'fix the build -- and then stop'])
  assert.equal(argv.length, 4)
})

check('{extra} expands to nothing when there is nothing', () => {
  const argv = buildArgv({ argv: ['a', '{extra}', 'b'] }, { prompt: 'T' })
  assert.deepEqual(argv, ['a', 'b'])
})

check('a placeholder glued to a flag drops as a whole', () => {
  const argv = buildArgv({ argv: ['--resume={resume}', '{prompt}'] }, { prompt: 'T' })
  assert.deepEqual(argv, ['T'])
})

check('normalizeRunner refuses a runner that would never receive the task', () => {
  assert.throws(() => normalizeRunner({ id: 'mine', bin: 'mine' }), /\{prompt\}/)
  assert.throws(() => normalizeRunner({ bin: 'mine', argv: ['{prompt}'] }), /runner id/)
  assert.throws(() => normalizeRunner({ id: 'mine' }), /needs "bin"/)
})

check('normalizeRunner defaults to plain unless it names a reader', () => {
  const plain = normalizeRunner({ id: 'mine', bin: 'mine', argv: ['-p', '{prompt}'], stream: 'ndjson', parse: 'curl' })
  assert.equal(plain.parse, 'plain', 'an unknown reader falls back to plain')
  assert.equal(plain.stream, 'ndjson')
  const known = normalizeRunner({ id: 'mine2', bin: 'mine', argv: ['-p', '{prompt}'], stream: 'ndjson', parse: 'claude' })
  assert.equal(known.parse, 'claude')
})

check('normalizeRunner keeps a collective runner\'s environment, with every value as text', () => {
  const runner = normalizeRunner({ id: 'mine', bin: 'mine', argv: ['{prompt}'], env: { TOKEN: 'x', N: 1 } })
  assert.deepEqual(runner.env, { TOKEN: 'x', N: '1' }, 'the env map reaches the child environment')
  assert.deepEqual(normalizeRunner({ id: 'mine2', bin: 'mine', argv: ['{prompt}'], env: ['not', 'a', 'map'] }).env, {}, 'a list is not an environment')
})

check('a collective runner shows up in the list, and cannot shadow a preset id twice', () => {
  const ids = runnerIds([{ id: 'mine' }, { id: 'claude' }, { id: 'mine' }])
  assert.equal(ids.filter(id => id === 'mine').length, 1)
  assert.equal(ids.filter(id => id === 'claude').length, 1)
  assert.ok(ids.indexOf('mine') > ids.indexOf('dsh'), 'collective runners come after the presets')
})

check('a collective runner is found by id and by label, before the presets', () => {
  const custom = [normalizeRunner({ id: 'mine', label: 'My Agent', bin: 'mine', argv: ['{prompt}'] })]
  assert.equal(runnerFor('mine', custom).bin, 'mine')
  assert.equal(runnerFor('My Agent', custom).id, 'mine')
  assert.equal(runnerFor('CLAUDE').id, 'claude', 'labels and ids are case-insensitive')
})

// ---- Wave 17: output is held to 8 MB, with a note of the bytes left out
const size = text => Buffer.byteLength(text)

check('the cap is 8 MB and the note names the bytes left out', () => {
  assert.equal(MAX_OUTPUT_BYTES, 8 * 1024 * 1024)
  assert.equal(truncatedNote(42), '[truncated: 42 bytes omitted]')
})

check('capBytes: text that fits comes back exactly as it was', () => {
  for (const text of ['', 'hello', 'ünïcödé ✓ 日本語 🙂\n'.repeat(500), 'x'.repeat(100)]) assert.equal(capBytes(text, Math.max(100, size(text))), text)
  const exact = 'x'.repeat(MAX_OUTPUT_BYTES)
  assert.equal(capBytes(exact), exact, 'exactly 8 MB is not cut')
  assert.equal(capBytes(undefined), ''); assert.equal(capBytes(12), '12')
})

check('capBytes: text over the cap keeps its start and says how many bytes went', () => {
  const cut = capBytes('x'.repeat(MAX_OUTPUT_BYTES + 1))
  const note = `\n${truncatedNote(MAX_OUTPUT_BYTES + 1 - (MAX_OUTPUT_BYTES - size(`\n${truncatedNote(MAX_OUTPUT_BYTES + 1)}`)))}`
  assert.ok(cut.endsWith(note), `the note is exact: …${cut.slice(-50)}`)
  assert.ok(size(cut) <= MAX_OUTPUT_BYTES && size(cut) > MAX_OUTPUT_BYTES - 8, `the note counts toward the cap: ${size(cut)}`)
  assert.equal(capBytes('a'.repeat(1000), 100), `${'a'.repeat(68)}\n[truncated: 932 bytes omitted]`)
})

check('capBytes: a letter is never cut in half, and every byte is accounted for', () => {
  for (const [letter, max] of [['é', 101], ['日', 100], ['🙂', 103], ['é', 5], ['🙂', 0]]) {
    const text = letter.repeat(400), cut = capBytes(text, max), found = /^([^]*)\n\[truncated: (\d+) bytes omitted\]$/.exec(cut)
    assert.ok(found, `${letter} at ${max}: ${cut.slice(-40)}`)
    assert.ok(!cut.includes('\uFFFD') && text.startsWith(found[1]), 'only whole letters from the start are kept')
    assert.equal(size(found[1]) + Number(found[2]), size(text), 'kept and omitted add up to the whole')
    if (max >= 40) assert.ok(size(cut) <= max, `never longer than ${max} bytes`)
  }
})

check('boundedOutput: pieces under the cap are joined untouched', () => {
  const output = boundedOutput(100)
  for (const piece of ['one\n', 'twö\n', '', '三\n']) output.add(piece)
  assert.equal(output.text(), 'one\ntwö\n三\n'); assert.equal(output.omitted, 0)
})

check('boundedOutput: past the cap pieces are only counted, and the note counts toward the cap', () => {
  const output = boundedOutput(40)
  output.add('abcdef'); output.add('ghé日'); output.add('more'); output.add('x'.repeat(1000))
  assert.equal(output.size, 6 + 7 + 4 + 1000)
  assert.equal(output.text(), `abcdefgh\n${truncatedNote(1009)}`, 'the held text makes room for the note, at a whole letter')
  assert.equal(output.omitted, 1009); assert.equal(size(output.text()), 40)
  const late = boundedOutput(34); late.add('abcdef'.repeat(6)); late.add('z')
  assert.equal(late.text(), `abcd\n${truncatedNote(33)}`, 'a short piece after the cut does not slip in')
  const empty = boundedOutput(10); assert.equal(empty.size, 0); assert.equal(empty.text(), '')
})

check('boundedOutput: text() never exceeds the cap, and kept and omitted add up to all that arrived', () => {
  for (const [max, piece, times] of [[100, 'x', 101], [100, 'é', 70], [64, '🙂日', 40], [1000, 'line of output\n', 5000], [MAX_OUTPUT_BYTES, 'y'.repeat(65536), 129]]) {
    const output = boundedOutput(max)
    for (let index = 0; index < times; index++) output.add(piece)
    const text = output.text(), total = size(piece) * times, found = /^([^]*)\n\[truncated: (\d+) bytes omitted\]$/.exec(text)
    assert.ok(found, `${max}: it ends with the note`)
    assert.ok(size(text) <= max, `${max}: ${size(text)} bytes is over the cap`)
    assert.equal(output.size, total); assert.equal(Number(found[2]), output.omitted)
    assert.equal(size(found[1]) + output.omitted, total, `${max}: kept and omitted add up`)
    assert.ok(!text.includes('\uFFFD') && piece.repeat(Math.ceil(max / size(piece))).startsWith(found[1]), 'only whole letters from the start')
  }
  const exact = boundedOutput(100); exact.add('x'.repeat(60)); exact.add('y'.repeat(40))
  assert.equal(exact.text(), 'x'.repeat(60) + 'y'.repeat(40), 'exactly the cap is not cut'); assert.equal(exact.omitted, 0)
})

// a tool that prints 12 MB when asked for its models: all of it is read, 8 MB is held, and the models at the start are found
const flood = await listModels(normalizeRunner({ id: 'flood', bin: 'sh', argv: ['{prompt}'], models: { argv: ['-c', 'echo m-one; echo m-two; head -c 12000000 /dev/zero | tr "\\0" " "'], read: 'lines' } }))
check('listModels: a runaway listing is cut at 8 MB and still read', () => {
  assert.deepEqual(flood.models.map(entry => entry.value), ['m-one', 'm-two'])
})

console.log(`\n${passed} checks passed${process.exitCode ? ' - with failures above' : ''}`)

// agy lists its models as name, tab, label, under a heading line
{
  const listed = readModels('columns', 'Fetching available models...\ngemini-4-neon-low\tGemini 4 Neon (Low)\nclaude-sonnet-5-5-medium\tClaude Sonnet 5.5 (Medium)\n')
  assert.deepEqual(listed.map(entry => entry.value), ['gemini-4-neon-low', 'claude-sonnet-5-5-medium'])
  assert.equal(listed[0].label, 'Gemini 4 Neon (Low) (gemini-4-neon-low)')
  assert.equal(normalizeRunner({ id: 'mine', bin: 'x', argv: ['{prompt}'], models: { argv: ['models'], read: 'columns' } }).models.read, 'columns')
}
