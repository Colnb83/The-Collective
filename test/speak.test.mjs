// The speaking voice: refuses politely when it is not set up, and (when it is) turns text into a real WAV file
// that the listening model can understand again.
import './tidy.mjs'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { MAX_TEXT, NO_SPEECH, Speaker } from '../lib/speak.js'
import { Voice } from '../lib/voice.js'

assert.equal(MAX_TEXT, 4000, 'the documented text limit is 4000 characters')
const speakTemps = () => readdirSync(tmpdir()).filter(name => name.startsWith('crew-speak-') && !name.startsWith('crew-speak-test-') && !name.startsWith('crew-speak-fake-'))

const empty = mkdtempSync(join(tmpdir(), 'crew-speak-test-'))
try {
  const missing = new Speaker({ dir: empty })
  assert.equal(missing.status().installed, false)
  await assert.rejects(missing.speak('hello'), error => error.message === NO_SPEECH)
  assert.match(NO_SPEECH, /add-voice\.sh/)
} finally { rmSync(empty, { recursive: true, force: true }) }

// The installed paths, without a real model: the real speaker worker with a tiny stand-in library. This runs
// on every machine, so the WAV header and the temp-folder cleanup cannot regress unseen.
const fakeDir = mkdtempSync(join(tmpdir(), 'crew-speak-fake-'))
const fakeBefore = speakTemps()
let trial
try {
  const lay = (path, bytes) => { mkdirSync(dirname(join(fakeDir, path)), { recursive: true }); writeFileSync(join(fakeDir, path), Buffer.alloc(bytes, 1)) }
  writeFileSync(join(fakeDir, 'package.json'), JSON.stringify({ crew: { speak: { model: 'm', voice: 'M5', files: { 'config.json': 2 }, voiceBytes: 4 } } }))
  lay('node_modules/@huggingface/transformers/package.json', 10)
  lay('node_modules/onnxruntime-node/package.json', 10)
  lay('models/m/config.json', 2)
  lay('models/m/voices/M5.bin', 4)
  writeFileSync(join(fakeDir, 'speaker.mjs'), readFileSync(new URL('../voice/speaker.mjs', import.meta.url), 'utf8'))
  writeFileSync(join(fakeDir, 'pinned.mjs'), readFileSync(new URL('../voice/pinned.mjs', import.meta.url), 'utf8'))
  mkdirSync(join(fakeDir, 'node_modules/@huggingface/transformers'), { recursive: true })
  writeFileSync(join(fakeDir, 'node_modules/@huggingface/transformers/package.json'), '{"type":"module","exports":"./index.js"}')
  writeFileSync(join(fakeDir, 'node_modules/@huggingface/transformers/index.js'), `export const env = {}
export async function pipeline() { return async () => ({ audio: new Float32Array(4410), sampling_rate: 44100 }) }`)
  trial = new Speaker({ dir: fakeDir })
  assert.equal(trial.status().installed, true, 'the stand-in install counts as installed')
  const wav = await trial.speak('Hello there.')
  assert.equal(wav.subarray(0, 4).toString(), 'RIFF')
  assert.equal(wav.subarray(8, 12).toString(), 'WAVE')
  const rate = wav.readUInt32LE(24)
  assert.equal(wav.readUInt32LE(28), rate * 2, 'byte rate is sample rate x block align')
  assert.equal(wav.readUInt16LE(32), 2, 'block align is 2 bytes for mono 16-bit')
  assert.equal(wav.readUInt32LE(40), wav.length - 44, 'the data length matches the file')
  trial.stop()
  assert.deepEqual(speakTemps().filter(name => !fakeBefore.includes(name)), [], 'stop() removes generated WAVs')
  console.log('ok   the speaker WAV header is right and stop() removes generated audio')
} finally {
  trial?.stop()
  for (const name of speakTemps().filter(name => !fakeBefore.includes(name))) rmSync(join(tmpdir(), name), { recursive: true, force: true })
  rmSync(fakeDir, { recursive: true, force: true })
}

// A failed voice download must not appear under the real voice name: the real speaker worker runs with a
// stand-in library and fetch, and the staging name is made a directory so the write must fail.
{
  const here = dirname(fileURLToPath(import.meta.url)), src = join(here, '..', 'voice')
  const dir = mkdtempSync(join(tmpdir(), 'speaker-atomic-'))
  let child
  try {
    mkdirSync(join(dir, 'models', 'm', 'voices'), { recursive: true })
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ crew: { speak: { model: 'm', voice: 'M5', revision: 'f'.repeat(40) } } }))
    writeFileSync(join(dir, 'models', 'm', 'voices', 'M5.bin'), Buffer.alloc(4))
    mkdirSync(join(dir, 'models', 'm', 'voices', 'F2.bin.part')) // the staging write must fail
    copyFileSync(join(src, 'speaker.mjs'), join(dir, 'speaker.mjs'))
    copyFileSync(join(src, 'pinned.mjs'), join(dir, 'pinned.mjs'))
    mkdirSync(join(dir, 'node_modules', '@huggingface', 'transformers'), { recursive: true })
    writeFileSync(join(dir, 'node_modules', '@huggingface', 'transformers', 'package.json'), '{"type":"module","exports":"./index.js"}')
    writeFileSync(join(dir, 'node_modules', '@huggingface', 'transformers', 'index.js'), `
export const env = {}
export async function pipeline() {
  return async () => ({ audio: new Float32Array(100), sampling_rate: 44100 })
}`)
    writeFileSync(join(dir, 'fetch.mjs'), 'globalThis.fetch = async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(64) })\n')
    child = spawn(process.execPath, ['--import', pathToFileURL(join(dir, 'fetch.mjs')).href, join(dir, 'speaker.mjs')], {
      cwd: dir,
      env: { ...process.env, CREW_SPEAK_MODEL: 'm', CREW_SPEAK_VOICE: 'M5', CREW_VOICE_OFFLINE: '' },
      stdio: ['pipe', 'pipe', 'pipe'],
    })
    const messages = []
    createInterface({ input: child.stdout }).on('line', line => messages.push(JSON.parse(line)))
    const until = async (check, what, ms = 5000) => {
      for (const end = Date.now() + ms; Date.now() < end;) {
        if (check()) return
        await new Promise(resolve => setTimeout(resolve, 20))
      }
      assert.fail(`timed out waiting for ${what}; got ${JSON.stringify(messages)}`)
    }
    await until(() => messages.some(message => message.ready), 'the worker to be ready')
    child.stdin.write(JSON.stringify({ id: 1, text: 'hello', file: join(dir, 'out.wav'), voice: 'F2' }) + '\n')
    await until(() => messages.some(message => message.id === 1), 'the download attempt to finish')
    const reply = messages.find(message => message.id === 1)
    assert.ok(reply.error, `the blocked download must fail, got ${JSON.stringify(reply)}`)
    assert.equal(existsSync(join(dir, 'models', 'm', 'voices', 'F2.bin')), false, 'a failed download must not appear under the real voice name')
    console.log('ok   a failed voice download never appears under the real voice name')
  } finally {
    if (child) child.kill('SIGKILL')
    rmSync(dir, { recursive: true, force: true })
  }
}

const speaker = new Speaker()
if (!speaker.status().installed) { console.log('speak ok (the voice is not installed here, so only the refusals were checked)'); process.exit(0) }
const realBefore = speakTemps()
try {
  await assert.rejects(speaker.speak('   '), /nothing to say/)
  await assert.rejects(speaker.speak('a'.repeat(MAX_TEXT + 1)), /too much/)
  const wav = await speaker.speak('The **tests** pass. Twelve checks ran and none failed.')
  assert.equal(wav.subarray(0, 4).toString(), 'RIFF')
  assert.equal(wav.subarray(8, 12).toString(), 'WAVE')
  const rate = wav.readUInt32LE(24), samples = (wav.length - 44) / 2
  assert.equal(wav.readUInt32LE(28), rate * 2, 'byte rate is sample rate x block align')
  assert.equal(wav.readUInt16LE(32), 2, 'block align is 2 bytes for mono 16-bit')
  assert.ok(samples / rate > 1.5 && samples / rate < 15, `a sensible length, got ${(samples / rate).toFixed(1)} s`)
  assert.equal(speaker.status().ready, true)
  // Another voice gives a different recording; a voice that does not exist is refused.
  const voices = speaker.status().voices
  assert.ok(voices.includes(speaker.status().voice), 'the usual voice is on disk')
  await assert.rejects(speaker.speak('hello', 'Nobody'), /no voice called Nobody/)
  const other = voices.find(name => name !== speaker.status().voice)
  if (other) assert.notDeepEqual(await speaker.speak('The **tests** pass. Twelve checks ran and none failed.', other), wav)
  // Round trip: what it said, heard back by the listening model.
  const voice = new Voice()
  if (voice.status().installed) {
    try {
      const step = rate / 16000, pcm = Buffer.alloc(Math.floor(samples / step) * 2)
      for (let index = 0; index < pcm.length / 2; index++) pcm.writeInt16LE(wav.readInt16LE(44 + Math.floor(index * step) * 2), index * 2)
      const heard = (await voice.transcribe(pcm)).toLowerCase()
      assert.match(heard, /pass/, `heard: ${heard}`) // the listening model sometimes blurs the first words
      assert.match(heard, /check/, `heard: ${heard}`); assert.match(heard, /failed/, `heard: ${heard}`) // each run sounds a little different, and "none" is sometimes heard as "a nun"
    } finally { voice.stop() }
  }
  speaker.stop()
  assert.deepEqual(speakTemps().filter(name => !realBefore.includes(name)), [], 'stop() removes generated WAVs')
  console.log('ok   stop() removes generated WAVs')
} finally { speaker.stop() }
console.log('speak ok')
