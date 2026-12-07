// Long-lived speech-to-text worker for dsh-crew. Loads one model, then transcribes on request. Fully local:
// the only network use is the first download of the model from huggingface.co into ./models.
//
// Protocol: one JSON object per line on stdin and stdout.
//   start    -> {"ready":true,"model":"<id>"}            or {"ready":false,"error":"..."} and exit 1
//   request  <- {"id":1,"file":"/abs/path.pcm"}          raw PCM, signed 16-bit little-endian, 16 kHz, mono
//   reply    -> {"id":1,"text":"..."}                    or {"id":1,"error":"..."}
//
// Environment:
//   CREW_VOICE_MODEL    model id on huggingface.co (default: "crew.model" in package.json)
//   CREW_VOICE_DTYPE    quantization, e.g. "q8", "q4", "fp32", or per file "encoder_model=fp32,decoder_model_merged=q8"
//                       (default: "crew.dtype" in package.json when the model is the default one, else "q8")
//   CREW_VOICE_THREADS  CPU threads to use (default: min(4, cores), so a small machine stays usable)
//   CREW_VOICE_OFFLINE  "1" to never touch the network (the model must already be in ./models)
import { existsSync, readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { availableParallelism } from 'node:os'
import { dirname, join } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { pinTo } from './pinned.mjs'

const RATE = 16000
const here = dirname(fileURLToPath(import.meta.url))
// The default model lives in package.json so that lib/voice.js can name it without loading anything.
const defaults = JSON.parse(readFileSync(join(here, 'package.json'), 'utf8')).crew ?? {}
const model = process.env.CREW_VOICE_MODEL || defaults.model
const revision = model === defaults.model ? defaults.revision : undefined // the fixed version belongs to the usual model only
const dtype = parseDtype(process.env.CREW_VOICE_DTYPE || (model === defaults.model ? defaults.dtype : '') || 'q8')
const threads = Math.max(1, Number.parseInt(process.env.CREW_VOICE_THREADS ?? '', 10) || Math.min(4, availableParallelism()))

// stdout carries protocol lines only; anything a library prints goes to stderr.
const send = message => process.stdout.write(JSON.stringify(message) + '\n')
console.log = console.info = console.debug = (...parts) => console.error(...parts)

function parseDtype(value) {
  if (!value.includes('=')) return value
  return Object.fromEntries(value.split(',').map(pair => pair.split('=').map(part => part.trim())))
}

// Whisper marks non-speech as [BLANK_AUDIO], (silence), [Music], [ Silence ] and the like. A whole bracketed
// group is never something the speaker said, so drop them all; what is left of pure silence is ''.
function clean(text) {
  return String(text ?? '')
    .replace(/\[[^\]\n]{0,40}\]|\([^)\n]{0,40}\)|<\|[^|]*\|>|[♪♫]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

let transcriber
try {
  const { env, pipeline } = await import('@huggingface/transformers')
  const models = join(here, 'models')
  env.cacheDir = models
  env.localModelPath = models
  pinTo(env, model, revision)
  const shown = new Map()
  const load = remote => {
    env.allowLocalModels = !remote
    env.allowRemoteModels = remote
    return pipeline('automatic-speech-recognition', model, {
      dtype,
      device: 'cpu',
      session_options: { intraOpNumThreads: threads, interOpNumThreads: 1, logSeverityLevel: 3 },
      progress_callback(event) {
        if (event.status !== 'progress' || !event.total || event.total < 5e6) return
        const tenth = Math.floor(event.progress / 10) * 10
        if (shown.get(event.file) === tenth) return
        shown.set(event.file, tenth)
        console.error(`${remote ? 'downloading' : 'loading'} ${event.file} ${tenth}%`)
      },
    })
  }
  // A model that is already on disk is loaded without touching the network at all. Only when it is missing
  // or incomplete is it fetched from huggingface.co (never with CREW_VOICE_OFFLINE=1).
  const offline = process.env.CREW_VOICE_OFFLINE === '1'
  if (offline || existsSync(join(models, model, 'config.json'))) {
    try { transcriber = await load(false) } catch (error) { if (offline) throw error }
  }
  transcriber ??= await load(true)
} catch (error) {
  send({ ready: false, error: String(error?.message ?? error) })
  process.exit(1)
}
const whisper = transcriber.model?.config?.model_type === 'whisper'
send({ ready: true, model })

// Loudest 30 ms of the clip, as RMS. Digital silence and a muted microphone stay far below real speech, and
// Whisper invents words ("you", "Thank you.") when handed nothing, so those clips never reach the model.
const QUIET = 0.002
function loudest(audio) {
  const frame = RATE * 0.03
  let peak = 0
  for (let start = 0; start + frame <= audio.length; start += frame) {
    let sum = 0
    for (let index = start; index < start + frame; index++) sum += audio[index] * audio[index]
    peak = Math.max(peak, Math.sqrt(sum / frame))
  }
  return peak
}

// Cuts the recording into pieces the model can take in one go, always in the middle of a pause.
//  - No piece is longer than 25 s (these models hear about 30 s at once): past that, cut at the quietest
//    moment of the last 13 s.
//  - Whisper pads every piece to 30 s, so it gets as few pieces as possible. The other models (Moonshine) cost
//    only as much as the audio is long, but tend to stop writing at a long pause and drop what follows, so
//    they get one piece per phrase: a cut at every pause of 0.6 s or more.
function pieces(audio, splitAtPauses) {
  const frame = RATE * 0.1
  const frames = Math.floor(audio.length / frame)
  if (frames < 30) return [audio]
  const level = new Float32Array(frames)
  let top = 0
  for (let at = 0; at < frames; at++) {
    let sum = 0
    for (let index = at * frame; index < (at + 1) * frame; index++) sum += audio[index] * audio[index]
    top = Math.max(top, level[at] = Math.sqrt(sum / frame))
  }
  const quiet = Math.max(QUIET, top * 0.04)
  const cuts = []
  let from = 0 // first frame of the piece being built
  let pause = 0 // quiet frames in a row, ending at the frame before `at`
  for (let at = 0; at < frames; at++) {
    if (level[at] < quiet) { pause++; continue }
    // Sound again after a pause: cut in the middle of that pause if this model wants phrases.
    if (splitAtPauses && pause >= 6 && at - pause - from >= 10) { from = at - Math.floor(pause / 2); cuts.push(from) }
    pause = 0
    if (at - from >= 250) {
      let best = at
      for (let back = at; back > from + 120; back--) if (level[back] < level[best]) best = back
      from = best
      cuts.push(from)
    }
  }
  const parts = []
  let start = 0
  for (const cut of cuts) { parts.push(audio.subarray(start, cut * frame)); start = cut * frame }
  parts.push(audio.subarray(start))
  return parts
}

async function transcribe(file) {
  const bytes = await readFile(file)
  const count = bytes.length >> 1
  const audio = new Float32Array(count)
  for (let index = 0; index < count; index++) audio[index] = bytes.readInt16LE(index * 2) / 32768
  const heard = []
  for (const part of pieces(audio, !whisper)) {
    if (part.length < RATE * 0.1 || loudest(part) < QUIET) continue
    const result = await transcriber(part)
    heard.push(clean(Array.isArray(result) ? result.map(entry => entry.text).join(' ') : result.text))
  }
  return heard.filter(Boolean).join(' ')
}

// One request at a time, in the order received.
let chain = Promise.resolve()
const lines = createInterface({ input: process.stdin })
lines.on('line', line => {
  if (!line.trim()) return
  let request
  try { request = JSON.parse(line) } catch { return send({ id: null, error: 'That line was not JSON.' }) }
  chain = chain.then(async () => {
    try { send({ id: request.id, text: await transcribe(request.file) }) }
    catch (error) { send({ id: request.id, error: String(error?.message ?? error) }) }
  })
})
lines.on('close', () => chain.then(() => process.exit(0)))
