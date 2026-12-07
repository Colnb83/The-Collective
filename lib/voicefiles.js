// Is a downloaded speech model really all there? A folder that exists is not enough: a download that stopped half
// way leaves folders, empty files and half files behind.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

const big = (path, least) => { try { return statSync(path).size >= least } catch { return false } }
/** The speech library with the part that does the sums, both present. */
export const hasLibrary = dir => existsSync(join(dir, 'node_modules', '@huggingface', 'transformers', 'package.json')) && existsSync(join(dir, 'node_modules', 'onnxruntime-node', 'package.json'))
/** What is known beforehand about one of the usual models: { files: { path: bytes }, voiceBytes? }, or undefined. */
const form = value => String(value ?? '').trim().toLowerCase()
const speaks = (dir, model) => { try { return JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).crew?.speak?.model === model } catch { return false } }
function knownFiles(dir, model) {
  try {
    const crew = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).crew ?? {}
    // the list is for the usual form of the model: someone who chose another form of it is judged without the list
    const other = entry => entry === crew && form(process.env.CREW_VOICE_DTYPE) && form(process.env.CREW_VOICE_DTYPE) !== form(crew.dtype)
    for (const entry of [crew, crew.speak ?? {}]) if (entry.model === model && entry.files && Object.keys(entry.files).length && !other(entry)) return entry
  } catch { /* no description: nothing is known */ }
  return undefined
}
/**
 * A model folder that holds a whole model: no "still downloading" marker from the installer, its description, its
 * word list, at least one real model file, and no model file or companion data file that is empty.
 */
export function hasModel(dir, model) {
  if (!model) return false
  const at = join(dir, 'models', model)
  if (existsSync(join(at, '.downloading'))) return false
  // The usual models are fetched from one fixed version, so every file they need and its exact size is known
  // beforehand (kept in voice/package.json). Such a model counts only when each of those files is there, whole.
  const known = knownFiles(dir, model)
  if (known) return Object.entries(known.files).every(([name, size]) => { try { return statSync(join(at, name)).size === size } catch { return false } })
  // A model of your own choosing: nothing is known about it beforehand.
  // The installer's own record of a model it tried and found working: every file, with its size. With that
  // record, the model counts only while each of those files is still there and whole.
  if (existsSync(join(at, '.complete'))) {
    try {
      const record = JSON.parse(readFileSync(join(at, '.complete'), 'utf8')), files = Object.entries(record.files ?? {})
      // the record says which form of the model was fetched and tried; asked for another form now, it proves nothing
      if (record.dtype !== undefined && !speaks(dir, model) && form(record.dtype) !== form(process.env.CREW_VOICE_DTYPE)) return false
      return files.some(([name]) => name.endsWith('.onnx')) && files.every(([name, size]) => !/voices[\\/]/.test(name) ? statSync(join(at, name)).size === size : true)
    } catch { return false }
  }
  // No record: a model put there before records were kept. It is judged by what can be seen.
  if (!big(join(at, 'config.json'), 2) || !big(join(at, 'tokenizer.json'), 2)) return false
  try {
    const files = readdirSync(join(at, 'onnx')).filter(name => name.endsWith('.onnx') || name.endsWith('.onnx_data'))
    return files.some(name => name.endsWith('.onnx') && big(join(at, 'onnx', name), 100_000)) && files.every(name => big(join(at, 'onnx', name), 1000))
  } catch { return false }
}
/** A voice file that is more than an empty or cut-off download. */
export const hasVoice = (dir, model, voice) => {
  const exact = knownFiles(dir, model)?.voiceBytes
  if (exact) { try { return statSync(join(dir, 'models', model, 'voices', `${voice}.bin`)).size === exact } catch { return false } }
  try { const size = statSync(join(dir, 'models', model, 'voices', `${voice}.bin`)).size; return size >= 1000 && size % 4 === 0 } catch { return false } } // whole numbers of four bytes: a cut-off file rarely is
/** Looks once, then remembers the answer for a little while: the page asks many times a minute. */
export function remembered(check, ms = 15000) {
  let at = 0, value = false
  return () => { if (Date.now() - at > ms) { value = check(); at = Date.now() } return value }
}
