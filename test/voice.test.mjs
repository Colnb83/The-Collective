// Drives the real Voice class: a spoken sentence made with espeak-ng goes in as raw audio and must come back
// as text. Runs the real speech model on this computer; nothing leaves it. Skips when voice is not set up
// (./add-voice.sh) or when espeak-ng / ffmpeg are missing.
// Run with: node test/voice.test.mjs
import './tidy.mjs'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { NOT_INSTALLED, SETUP_SCRIPT, Voice } from '../lib/voice.js'

const skip = why => { console.log(`skip ${why}`); process.exit(0) }
const has = tool => spawnSync(tool, ['--version'], { stdio: 'ignore' }).status === 0 || spawnSync(tool, ['-version'], { stdio: 'ignore' }).status === 0

// A Voice pointed at a folder with nothing installed says so in plain words, and starts nothing.
const empty = mkdtempSync(join(tmpdir(), 'crew-voice-check-'))
const missing = new Voice({ dir: empty })
assert.deepEqual(missing.status(), { installed: false, model: process.env.CREW_VOICE_MODEL || '', ready: false, script: SETUP_SCRIPT })
await assert.rejects(missing.transcribe(Buffer.alloc(32000)), error => error.message === NOT_INSTALLED)
assert.match(NOT_INSTALLED, /add-voice\.sh/)
console.log('ok   not set up: status says so and transcribe explains what to run')

// The installed paths, without a real model: a stand-in install and a tiny worker that fails one request,
// then answers the next. This runs on every machine, so a broken queue or a lost error cannot ship green.
{
  const dir = mkdtempSync(join(tmpdir(), 'crew-voice-fake-'))
  const wasModel = process.env.CREW_VOICE_MODEL
  delete process.env.CREW_VOICE_MODEL
  try {
    const put = (path, bytes = 10) => { mkdirSync(dirname(join(dir, path)), { recursive: true }); writeFileSync(join(dir, path), Buffer.alloc(bytes, 1)) }
    put('node_modules/@huggingface/transformers/package.json')
    put('node_modules/onnxruntime-node/package.json')
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ crew: { model: 'm', files: { 'config.json': 2 } } }))
    put('models/m/config.json', 2)
    writeFileSync(join(dir, 'worker.mjs'), `import { createInterface } from 'node:readline'
process.stdout.write(JSON.stringify({ ready: true, model: 'm' }) + '\\n')
createInterface({ input: process.stdin }).on('line', line => {
  const request = JSON.parse(line)
  if (request.id === 1) process.stdout.write(JSON.stringify({ id: 1, error: 'request one failed' }) + '\\n')
  else process.stdout.write(JSON.stringify({ id: request.id, text: 'tester run test report failed' }) + '\\n')
})
`)
    const trial = new Voice({ dir })
    try {
      assert.equal(trial.status().installed, true, 'the stand-in install counts as installed')
      await assert.rejects(trial.transcribe(Buffer.alloc(32000)), /request one failed/)
      assert.match(trial.status().error, /request one failed/, 'status keeps the failure reason')
      assert.match((await trial.transcribe(Buffer.alloc(32000))).toLowerCase(), /tester/, 'one failure does not poison later requests')
      await assert.doesNotReject(trial.transcribe(Buffer.alloc(8000)), '0.25 s is long enough')
      console.log('ok   a failed request is reported, the next one still runs, and 0.25 s is accepted')
    } finally { trial.stop() }
  } finally {
    if (wasModel === undefined) delete process.env.CREW_VOICE_MODEL; else process.env.CREW_VOICE_MODEL = wasModel
    rmSync(dir, { recursive: true, force: true })
  }
}

// The worker's own contract, without a real model: one request at a time, long recordings split into
// pieces the model can hear, and non-speech markers stripped from what it says.
{
  const here = dirname(fileURLToPath(import.meta.url)), src = join(here, '..', 'voice')
  const dir = mkdtempSync(join(tmpdir(), 'crew-worker-'))
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
  const until = async (check, what, ms = 8000) => {
    for (const end = Date.now() + ms; Date.now() < end;) { if (check()) return; await sleep(20) }
    assert.fail(`timed out waiting for ${what}`)
  }
  let child
  try {
    mkdirSync(join(dir, 'models', 'm'), { recursive: true })
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ crew: { model: 'm', dtype: 'q8' } }))
    writeFileSync(join(dir, 'models', 'm', 'config.json'), '{}')
    copyFileSync(join(src, 'worker.mjs'), join(dir, 'worker.mjs'))
    copyFileSync(join(src, 'pinned.mjs'), join(dir, 'pinned.mjs'))
    mkdirSync(join(dir, 'node_modules', '@huggingface', 'transformers'), { recursive: true })
    writeFileSync(join(dir, 'node_modules', '@huggingface', 'transformers', 'package.json'), '{"type":"module","exports":"./index.js"}')
    writeFileSync(join(dir, 'node_modules', '@huggingface', 'transformers', 'index.js'), `
export const env = {}
let active = 0
export async function pipeline() {
  return async audio => {
    if (++active > 1) console.error('OVERLAP')
    console.error('LEN ' + audio.length)
    await new Promise(resolve => setTimeout(resolve, 100))
    active--
    return { text: '[BLANK_AUDIO] hello' }
  }
}`)
    const pcm = join(dir, 'pcm')
    writeFileSync(pcm, Buffer.alloc(32000 * 2, 1))
    child = spawn(process.execPath, [join(dir, 'worker.mjs')], {
      cwd: dir, env: { ...process.env, CREW_VOICE_OFFLINE: '1' }, stdio: ['pipe', 'pipe', 'pipe'],
    })
    let stderr = ''
    const replies = []
    createInterface({ input: child.stderr }).on('line', line => { stderr += line + '\n' })
    createInterface({ input: child.stdout }).on('line', line => { try { replies.push(JSON.parse(line)) } catch {} })
    await until(() => replies.some(reply => reply.ready), 'the worker to be ready')
    child.stdin.write(JSON.stringify({ id: 1, file: pcm }) + '\n')
    child.stdin.write(JSON.stringify({ id: 2, file: pcm }) + '\n')
    await until(() => replies.some(reply => reply.id === 1) && replies.some(reply => reply.id === 2), 'both short requests')
    assert.ok(replies.some(reply => reply.id === 1) && replies.some(reply => reply.id === 2), 'both requests are answered')
    assert.doesNotMatch(stderr, /OVERLAP/, 'requests are handled one at a time')
    assert.equal(replies.find(reply => reply.id === 1).text, 'hello', 'non-speech markers are stripped')
    const long = join(dir, 'long.pcm')
    writeFileSync(long, Buffer.alloc(16000 * 2 * 40, 1))
    child.stdin.write(JSON.stringify({ id: 3, file: long }) + '\n')
    await until(() => replies.some(reply => reply.id === 3), 'the long recording')
    assert.equal(replies.find(reply => reply.id === 3).text, 'hello hello', 'every piece is transcribed')
    const lengths = [...stderr.matchAll(/LEN (\d+)/g)].map(match => Number(match[1])).filter(length => length > 32000)
    assert.ok(lengths.length >= 2, `a 40 s recording is split into pieces (saw ${lengths.length})`)
    assert.ok(Math.max(...lengths) <= 25 * 16000, `no piece is longer than 25 s (longest ${Math.max(...lengths)})`)
    console.log(`ok   worker: ${lengths.length} pieces, the longest ${(Math.max(...lengths) / 16000).toFixed(1)} s, one request at a time`)
    child.stdin.end()
    await until(() => child.exitCode !== null, 'the worker to exit')
  } finally {
    if (child && child.exitCode === null) child.kill('SIGKILL')
    rmSync(dir, { recursive: true, force: true })
  }
}

const lines = []
const voice = new Voice({ log: line => lines.push(line) })
if (!voice.status().installed) skip('voice is not set up here; run ./add-voice.sh to test it')
if (!has('espeak-ng') || !has('ffmpeg')) skip('espeak-ng and ffmpeg are needed to make the test recording')

const before = voice.status()
assert.equal(before.installed, true)
assert.equal(before.ready, false, 'the model is not loaded until it is first needed')
assert.ok(before.model.length > 0, 'status names the model')
assert.equal('error' in before, false)
console.log(`ok   status before first use: installed, not loaded, model ${before.model}`)

// Speech -> raw PCM, signed 16-bit little-endian, 16 kHz, mono: what the web page sends.
function speak(sentence) {
  const wav = join(empty, 'say.wav')
  assert.equal(spawnSync('espeak-ng', ['-v', 'en-us', '-s', '150', '-w', wav, sentence]).status, 0, 'espeak-ng made a recording')
  const made = spawnSync('ffmpeg', ['-loglevel', 'error', '-i', wav, '-ar', '16000', '-ac', '1', '-f', 's16le', '-'], { maxBuffer: 64 * 1024 * 1024 })
  assert.equal(made.status, 0, 'ffmpeg converted it')
  return made.stdout
}
const tempFolders = () => readdirSync(tmpdir()).filter(name => name.startsWith('crew-voice-') && !name.startsWith('crew-voice-check-'))
const foldersBefore = tempFolders()

try {
  const spoken = speak('Tell the tester to run every test again and report what failed.')
  const started = Date.now()
  const text = await voice.transcribe(spoken)
  const firstMs = Date.now() - started
  const words = text.toLowerCase()
  // Loose on purpose: synthetic speech is harder than a person, so only the words that carry the meaning.
  for (const word of ['tester', 'run', 'test', 'report', 'failed']) assert.ok(words.includes(word), `"${word}" is in: ${text}`)
  console.log(`ok   heard: "${text}" (${(spoken.length / 32000).toFixed(1)} s of audio, ${firstMs} ms including loading the model)`)

  const after = voice.status()
  assert.equal(after.ready, true)
  assert.equal('error' in after, false)
  console.log(`ok   status after: loaded (${after.model})`)

  // Two at once are answered one after the other, each with its own text.
  const again = Date.now()
  const [first, second] = await Promise.all([voice.transcribe(speak('Open the inbox.')), voice.transcribe(spoken)])
  assert.match(first.toLowerCase(), /inbox/)
  assert.match(second.toLowerCase(), /tester/)
  console.log(`ok   two requests at once both answered: "${first}" / "${second}" (${Date.now() - again} ms for both)`)

  assert.equal(await voice.transcribe(Buffer.alloc(32000 * 2)), '')
  console.log('ok   two seconds of silence come back as an empty string')

  await assert.rejects(voice.transcribe(Buffer.alloc(3200)), /too short/)
  await assert.rejects(voice.transcribe(Buffer.alloc(32000 * 91)), /up to 90 seconds/)
  console.log('ok   0.1 s is refused as too short, 91 s as too long')

  const folder = tempFolders().filter(name => !foldersBefore.includes(name))
  assert.equal(folder.length, 1, 'one private temp folder')
  assert.deepEqual(readdirSync(join(tmpdir(), folder[0])), [], 'recordings are deleted once transcribed')
  console.log('ok   no recording is left behind on disk')

  // A worker that dies is replaced on the next request.
  const pid = Number(spawnSync('pgrep', ['-P', String(process.pid), '-f', 'worker.mjs']).stdout.toString().trim().split('\n')[0])
  if (pid) {
    process.kill(pid, 'SIGKILL')
    for (let tries = 0; tries < 100 && voice.status().ready; tries++) await new Promise(resolve => setTimeout(resolve, 50))
    assert.equal(voice.status().ready, false, 'status notices the worker is gone')
    assert.match((await voice.transcribe(spoken)).toLowerCase(), /tester/)
    console.log('ok   a worker that was killed is started again for the next request')
  } else console.log('skip worker restart check (pgrep not available)')

  voice.stop()
  assert.equal(voice.status().ready, false)
  assert.deepEqual(tempFolders().filter(name => !foldersBefore.includes(name)), [], 'stop() removes the temp folder')
  console.log('ok   stop() unloads the model and removes its temp folder')
} catch (error) {
  if (lines.length) console.log(lines.map(line => `     ${line}`).join('\n'))
  throw error
} finally {
  voice.stop()
  rmSync(empty, { recursive: true, force: true })
}

console.log('\nvoice ok')
