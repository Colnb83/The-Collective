// Optional, fully local text-to-speech. The model runs in a child process (voice/speaker.mjs) that shares the
// dependencies under voice/node_modules, installed once by add-voice.sh; this file needs nothing but Node.
// Text in, a WAV file (as a Buffer) out.
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { SETUP_SCRIPT } from './voice.js'
import { hasLibrary, hasModel, hasVoice, remembered } from './voicefiles.js'

const REQUEST_TIMEOUT_MS = 120_000
const START_TIMEOUT_MS = 10 * 60_000 // the first start may still have to download the model
const IDLE_MS = 10 * 60_000
export const MAX_TEXT = 4000

export const NO_SPEECH = `The speaking voice is not set up yet. Run ${SETUP_SCRIPT} once, then try again.`

export class Speaker {
  #dir; #log; #model; #voice; #there
  #child = null; #starting = null; #ready = false; #error = undefined
  #pending = null // the one request the worker is busy with: { id, resolve, reject }
  #queue = Promise.resolve(); #nextId = 0; #idleTimer = null; #tmp = null

  constructor({ dir, log } = {}) {
    this.#dir = dir ?? join(dirname(fileURLToPath(import.meta.url)), '..', 'voice')
    this.#log = typeof log === 'function' ? log : () => {}
    let defaults = {}
    try { defaults = JSON.parse(readFileSync(join(this.#dir, 'package.json'), 'utf8')).crew?.speak ?? {} } catch {}
    this.#model = process.env.CREW_SPEAK_MODEL || defaults.model || ''
    this.#voice = process.env.CREW_SPEAK_VOICE || defaults.voice || ''
    // the library, the model's real files, and the voice it speaks in by default (or, with none named, any voice)
    this.#there = remembered(() => hasLibrary(this.#dir) && hasModel(this.#dir, this.#model) && (this.#voice ? hasVoice(this.#dir, this.#model, this.#voice) : this.#voices().length > 0))
  }

  /** Installed means the library is there AND the model was downloaded, so the page never waits on a download. */
  status() {
    const status = {
      installed: this.#there(),
      model: this.#model, voice: this.#voice, voices: this.#voices(), ready: this.#ready,
    }
    if (this.#error) status.error = this.#error
    return status
  }

  /** The voices that are on this computer, by name. */
  #voices() {
    try { return readdirSync(join(this.#dir, 'models', this.#model, 'voices')).filter(name => name.endsWith('.bin')).map(name => name.slice(0, -4)).sort() } catch { return [] }
  }

  /** Resolves with a Buffer holding a WAV file of the text read out, in the voice named (or the usual one). */
  async speak(text, voice) {
    // a voice asked for by name only needs that voice to be there, not the usual one
    if (!(voice && this.#voices().includes(voice) ? hasLibrary(this.#dir) && hasModel(this.#dir, this.#model) && hasVoice(this.#dir, this.#model, voice) : this.status().installed)) throw new Error(NO_SPEECH)
    const words = String(text ?? '').trim()
    if (!words) throw new Error('There was nothing to say.')
    if (words.length > MAX_TEXT) throw new Error(`That is too much to read out at once (${words.length} letters; the most is ${MAX_TEXT}).`)
    // One at a time: each request waits for the one before it, whether that one worked or not.
    if (voice && !this.#voices().includes(voice)) throw new Error(`There is no voice called ${voice} on this computer.`)
    const turn = this.#queue.then(() => this.#run(words, voice || undefined))
    this.#queue = turn.catch(() => {})
    return turn
  }

  stop() {
    clearTimeout(this.#idleTimer)
    this.#idleTimer = null
    this.#kill('The voice was stopped.')
    if (this.#tmp) { try { rmSync(this.#tmp, { recursive: true, force: true }) } catch {} this.#tmp = null }
  }

  async #run(text, voice) {
    clearTimeout(this.#idleTimer)
    this.#idleTimer = null
    this.#tmp ??= mkdtempSync(join(tmpdir(), 'crew-speak-')) // mkdtemp makes it readable by this user only
    const id = ++this.#nextId
    const file = join(this.#tmp, `${id}.wav`)
    try {
      const child = await this.#start()
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          this.#kill('The voice took too long.')
          reject(new Error('The voice took more than two minutes and was stopped. Try something shorter.'))
        }, REQUEST_TIMEOUT_MS)
        const done = settle => value => { clearTimeout(timer); this.#pending = null; settle(value) }
        this.#pending = { id, resolve: done(resolve), reject: done(reject) }
        child.stdin.write(JSON.stringify({ id, text, file, voice }) + '\n')
      })
      this.#error = undefined
      return await readFile(file)
    } catch (error) {
      this.#error = error.message
      throw error
    } finally {
      await rm(file, { force: true }).catch(() => {})
      this.#idleTimer = setTimeout(() => { this.#log('speak: idle for ten minutes, unloading the model'); this.stop() }, IDLE_MS)
      this.#idleTimer.unref()
    }
  }

  // Resolves with a worker that has its model loaded. Starts one if there is none, or if the last one died.
  #start() {
    if (this.#child && this.#ready) return Promise.resolve(this.#child)
    if (this.#starting) return this.#starting
    this.#starting = new Promise((resolve, reject) => {
      const env = { ...process.env, CREW_VOICE_OFFLINE: '1' } // the model is already here; never download from inside DSH
      if (this.#model) env.CREW_SPEAK_MODEL = this.#model
      const child = spawn(process.execPath, [join(this.#dir, 'speaker.mjs')], { cwd: this.#dir, env, stdio: ['pipe', 'pipe', 'pipe'] })
      this.#child = child
      this.#log(`speak: starting the voice model ${this.#model}`)
      let settled = false
      const fail = message => {
        if (!settled) { settled = true; clearTimeout(timer); reject(new Error(message)) }
        if (this.#child !== child) return // an old worker that was already replaced or stopped on purpose
        this.#child = null; this.#ready = false; this.#starting = null
        const pending = this.#pending
        if (pending) pending.reject(new Error(message))
      }
      const timer = setTimeout(() => { child.kill('SIGKILL'); fail('The voice model did not load in time.') }, START_TIMEOUT_MS)
      timer.unref()
      child.stdin.on('error', () => {}) // a dead worker is reported by 'exit', not by a write error
      createInterface({ input: child.stderr }).on('line', line => { if (line.trim()) this.#log(`speak: ${line}`) })
      createInterface({ input: child.stdout }).on('line', line => {
        let message
        try { message = JSON.parse(line) } catch { return }
        if ('ready' in message) {
          if (!message.ready) return fail(`The voice model could not be loaded: ${message.error}`)
          if (settled) return
          settled = true; clearTimeout(timer); this.#starting = null; this.#ready = true
          this.#log(`speak: ready (${message.model}, voice ${message.voice})`)
          return resolve(child)
        }
        const pending = this.#pending
        if (!pending || message.id !== pending.id) return
        if (typeof message.seconds === 'number') pending.resolve(message.seconds)
        else pending.reject(new Error(`The voice could not say that: ${message.error ?? 'no reason given'}`))
      })
      child.on('error', error => fail(`The voice model could not be started: ${error.message}`))
      child.on('exit', (code, signal) => fail(`The voice model stopped unexpectedly (${signal ?? `exit ${code}`}). Try again.`))
    })
    return this.#starting
  }

  #kill(reason) {
    const child = this.#child
    this.#child = null; this.#ready = false; this.#starting = null
    if (child) { try { child.kill('SIGKILL') } catch {} }
    const pending = this.#pending
    if (pending) pending.reject(new Error(reason))
  }
}
