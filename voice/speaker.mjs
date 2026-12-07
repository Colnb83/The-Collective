// Long-lived text-to-speech worker for the Collective. Loads one small model, then speaks on request. Fully
// local: the only network use is the first download of the model and one voice from huggingface.co into ./models.
//
// Protocol: one JSON object per line on stdin and stdout.
//   start    -> {"ready":true,"model":"<id>","voice":"M5"}   or {"ready":false,"error":"..."} and exit 1
//   request  <- {"id":1,"text":"...","file":"/abs/out.wav","voice":"M2"}   voice is optional
//   fetch    <- {"id":2,"voices":["F1","F2"]}             downloads those voices; reply {"id":2,"voices":[...]}
//   reply    -> {"id":1,"seconds":2.4}                      (the WAV is in `file`)   or {"id":1,"error":"..."}
//
// Environment:
//   CREW_SPEAK_MODEL    model id on huggingface.co (default: "crew.speak.model" in package.json)
//   CREW_SPEAK_VOICE    which voice of that model: F1 to F5, M1 to M5 (default: "crew.speak.voice")
//   CREW_SPEAK_SPEED    how fast it talks, 1 is normal (default: "crew.speak.speed")
//   CREW_VOICE_THREADS  CPU threads to use (default: min(4, cores), so a small machine stays usable)
//   CREW_VOICE_OFFLINE  "1" to never touch the network (the model must already be in ./models)
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { availableParallelism } from 'node:os'
import { dirname, join } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { pinTo, pinned } from './pinned.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const defaults = JSON.parse(readFileSync(join(here, 'package.json'), 'utf8')).crew?.speak ?? {}
const model = process.env.CREW_SPEAK_MODEL || defaults.model
const revision = model === defaults.model ? defaults.revision : undefined // the fixed version belongs to the usual model only
const voice = (process.env.CREW_SPEAK_VOICE || defaults.voice || 'F1').replace(/[^A-Za-z0-9_-]/g, '')
const speed = Math.min(2, Math.max(0.5, Number(process.env.CREW_SPEAK_SPEED || defaults.speed) || 1))
const threads = Math.max(1, Number.parseInt(process.env.CREW_VOICE_THREADS ?? '', 10) || Math.min(4, availableParallelism()))
const offline = process.env.CREW_VOICE_OFFLINE === '1'
const MAX_CHARS = 1200

// stdout carries protocol lines only; anything a library prints goes to stderr.
const send = message => process.stdout.write(JSON.stringify(message) + '\n')
console.log = console.info = console.debug = (...parts) => console.error(...parts)

/** The voice is a small file of numbers next to the model. Fetched once, then read from disk. */
const loaded = new Map()
async function loadVoice(models, name) {
  if (loaded.has(name)) return loaded.get(name)
  const voice = String(name).replace(/[^A-Za-z0-9_-]/g, '')
  const file = join(models, model, 'voices', `${voice}.bin`)
  if (!existsSync(file)) {
    if (offline) throw new Error(`The voice ${voice} is not on this computer yet.`)
    const reply = await fetch(pinned(`https://huggingface.co/${model}/resolve/main/voices/${voice}.bin`, model, revision))
    if (!reply.ok) throw new Error(`There is no voice called ${voice} for ${model}.`)
    mkdirSync(dirname(file), { recursive: true })
    // written under another name first, so a download that is cut off never leaves a half voice under the real name
    writeFileSync(`${file}.part`, Buffer.from(await reply.arrayBuffer()))
    renameSync(`${file}.part`, file)
  }
  const bytes = readFileSync(file)
  const numbers = new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength))
  loaded.set(name, numbers)
  return numbers
}

let speaker, models
try {
  const { env, pipeline } = await import('@huggingface/transformers')
  models = join(here, 'models')
  env.cacheDir = models
  env.localModelPath = models
  pinTo(env, model, revision)
  const load = remote => {
    env.allowLocalModels = !remote
    env.allowRemoteModels = remote
    return pipeline('text-to-speech', model, { device: 'cpu', session_options: { intraOpNumThreads: threads, interOpNumThreads: 1, logSeverityLevel: 3 } })
  }
  // Try what is on disk first, so a computer that is offline still speaks once the model is there.
  try { speaker = await load(false) } catch (error) { if (offline) throw error; speaker = await load(true) }
  await loadVoice(models, voice)
  send({ ready: true, model, voice })
} catch (error) {
  send({ ready: false, error: String(error?.message ?? error) })
  process.exit(1)
}

/** What gets read out: no markdown marks, links or code blocks, and not more than a minute or so. */
function plain(text) {
  let words = String(text ?? '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, ' link ')
    .replace(/^[#>\-*\s]+/gm, '')
    .replace(/[*_~|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (words.length > MAX_CHARS) words = `${words.slice(0, MAX_CHARS).replace(/\s+\S*$/, '')}. That is the first part.`
  return words
}

/** Short pieces sound better and keep memory small: cut at sentence ends, then at commas, then anywhere. */
function sentences(text) {
  const parts = []
  for (const sentence of text.match(/[^.!?\n]+[.!?]*/g) ?? []) {
    let rest = sentence.trim()
    while (rest.length > 280) {
      const cut = Math.max(rest.lastIndexOf(', ', 280), rest.lastIndexOf(' ', 280))
      const at = cut > 80 ? cut + 1 : 280
      parts.push(rest.slice(0, at).trim()); rest = rest.slice(at).trim()
    }
    if (rest) parts.push(rest)
  }
  return parts
}

function wav(chunks, rate) {
  const count = chunks.reduce((sum, chunk) => sum + chunk.length, 0)
  const out = Buffer.alloc(44 + count * 2)
  out.write('RIFF', 0); out.writeUInt32LE(36 + count * 2, 4); out.write('WAVEfmt ', 8)
  out.writeUInt32LE(16, 16); out.writeUInt16LE(1, 20); out.writeUInt16LE(1, 22); out.writeUInt32LE(rate, 24)
  out.writeUInt32LE(rate * 2, 28); out.writeUInt16LE(2, 32); out.writeUInt16LE(16, 34); out.write('data', 36); out.writeUInt32LE(count * 2, 40)
  let at = 44
  for (const chunk of chunks) for (let index = 0; index < chunk.length; index++, at += 2) out.writeInt16LE(Math.round(Math.max(-1, Math.min(1, chunk[index])) * 32767), at)
  return out
}

async function speak(text, file, name) {
  const embedding = await loadVoice(models, name || voice)
  const words = plain(text)
  if (!words) throw new Error('There was nothing to say.')
  const chunks = []
  let rate = 44100
  for (const part of sentences(words)) {
    const result = await speaker(part, { speaker_embeddings: embedding, num_inference_steps: 5, speed })
    rate = result.sampling_rate
    chunks.push(result.audio, new Float32Array(Math.round(rate * 0.12))) // a short breath between sentences
  }
  await writeFile(file, wav(chunks, rate), { mode: 0o600 })
  return chunks.reduce((sum, chunk) => sum + chunk.length, 0) / rate
}

// One request at a time, in the order received.
let chain = Promise.resolve()
const lines = createInterface({ input: process.stdin })
lines.on('line', line => {
  if (!line.trim()) return
  let request
  try { request = JSON.parse(line) } catch { return send({ id: null, error: 'That line was not JSON.' }) }
  chain = chain.then(async () => {
    try {
      if (Array.isArray(request.voices)) { for (const name of request.voices) await loadVoice(models, name); send({ id: request.id, voices: request.voices }) }
      else send({ id: request.id, seconds: Number((await speak(request.text, request.file, request.voice)).toFixed(2)) })
    }
    catch (error) { send({ id: request.id, error: String(error?.message ?? error) }) }
  })
})
lines.on('close', () => chain.then(() => process.exit(0)))
