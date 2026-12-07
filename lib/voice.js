// Optional, fully local speech-to-text. The model runs in a child process (voice/worker.mjs) that has its own
// dependencies under voice/node_modules, installed once by add-voice.sh; this file needs nothing but Node.
// Audio in: a Buffer of raw PCM, signed 16-bit little-endian, 16 kHz, mono. Text out.
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { rm, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { hasLibrary, hasModel, remembered } from './voicefiles.js'

const BYTES_PER_SECOND = 16000 * 2
const MAX_SECONDS = 90
const MIN_SECONDS = 0.2
const REQUEST_TIMEOUT_MS = 120_000
const START_TIMEOUT_MS = 10 * 60_000 // the first start may still have to download the model
const IDLE_MS = 10 * 60_000

/** Where the setup script really is on this machine, with the home folder shortened to ~. */
export const SETUP_SCRIPT = join(dirname(fileURLToPath(import.meta.url)), '..', 'add-voice.sh').replace(homedir(), '~')
export const NOT_INSTALLED = `Voice is not set up yet. Run ${SETUP_SCRIPT} once, then try again.`

export class Voice {
  #dir; #log; #model; #there
  #child = null; #starting = null; #ready = false; #error = undefined
  #pending = null // the one request the worker is busy with: { id, resolve, reject }
  #queue = Promise.resolve(); #nextId = 0; #idleTimer = null; #tmp = null

  constructor({ dir, log } = {}) {
    this.#dir = dir ?? join(dirname(fileURLToPath(import.meta.url)), '..', 'voice')
    this.#log = typeof log === 'function' ? log : () => {}
    let fallback = ''
    try { fallback = JSON.parse(readFileSync(join(this.#dir, 'package.json'), 'utf8')).crew?.model ?? '' } catch {}
    this.#model = process.env.CREW_VOICE_MODEL || fallback
    this.#there = remembered(() => hasLibrary(this.#dir) && hasModel(this.#dir, this.#model))
  }

  status() {
    const status = {
      // the library AND the listening model's real files: a download that stopped half way is not an install
      installed: this.#there(),
      model: this.#model,
      ready: this.#ready,
      script: SETUP_SCRIPT,
    }
    if (this.#error) status.error = this.#error
    return status
  }

  async transcribe(buffer) {
    if (!this.status().installed) throw new Error(NOT_INSTALLED)
    if (!Buffer.isBuffer(buffer)) throw new Error('Voice needs the recording as raw 16-bit, 16 kHz, mono audio.')
    const seconds = buffer.length / BYTES_PER_SECOND
    if (seconds > MAX_SECONDS) throw new Error(`That recording is ${Math.round(seconds)} seconds long. Voice takes up to ${MAX_SECONDS} seconds at a time.`)
    if (seconds < MIN_SECONDS) throw new Error('That recording is too short to hear anything. Hold the button while you speak.')
    // One at a time: each request waits for the one before it, whether that one worked or not.
    const turn = this.#queue.then(() => this.#run(buffer))
    this.#queue = turn.catch(() => {})
    return turn
  }

  stop() {
    clearTimeout(this.#idleTimer)
    this.#idleTimer = null
    this.#kill('Voice was stopped.')
    if (this.#tmp) { try { rmSync(this.#tmp, { recursive: true, force: true }) } catch {} this.#tmp = null }
  }

  async #run(buffer) {
    clearTimeout(this.#idleTimer)
    this.#idleTimer = null
    this.#tmp ??= mkdtempSync(join(tmpdir(), 'crew-voice-')) // mkdtemp makes it readable by this user only
    const id = ++this.#nextId
    const file = join(this.#tmp, `${id}.pcm`)
    try {
      await writeFile(file, buffer, { mode: 0o600 })
      const child = await this.#start()
      const text = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          this.#kill('Voice took too long.')
          reject(new Error('Voice took more than two minutes and was stopped. Try a shorter recording.'))
        }, REQUEST_TIMEOUT_MS)
        const done = settle => value => { clearTimeout(timer); this.#pending = null; settle(value) }
        this.#pending = { id, resolve: done(resolve), reject: done(reject) }
        child.stdin.write(JSON.stringify({ id, file }) + '\n')
      })
      this.#error = undefined
      return text
    } catch (error) {
      this.#error = error.message
      throw error
    } finally {
      await rm(file, { force: true }).catch(() => {})
      this.#idleTimer = setTimeout(() => { this.#log('voice: idle for ten minutes, unloading the model'); this.stop() }, IDLE_MS)
      this.#idleTimer.unref()
    }
  }

  // Resolves with a worker that has its model loaded. Starts one if there is none, or if the last one died.
  #start() {
    if (this.#child && this.#ready) return Promise.resolve(this.#child)
    if (this.#starting) return this.#starting
    this.#starting = new Promise((resolve, reject) => {
      const env = { ...process.env }
      if (this.#model) env.CREW_VOICE_MODEL = this.#model
      const child = spawn(process.execPath, [join(this.#dir, 'worker.mjs')], { cwd: this.#dir, env, stdio: ['pipe', 'pipe', 'pipe'] })
      this.#child = child
      this.#log(`voice: starting the speech model${this.#model ? ` ${this.#model}` : ''}`)
      let settled = false
      const fail = message => {
        if (!settled) { settled = true; clearTimeout(timer); reject(new Error(message)) }
        if (this.#child !== child) return // an old worker that was already replaced or stopped on purpose
        this.#child = null; this.#ready = false; this.#starting = null
        const pending = this.#pending
        if (pending) pending.reject(new Error(message))
      }
      const timer = setTimeout(() => { child.kill('SIGKILL'); fail('The speech model did not load in time.') }, START_TIMEOUT_MS)
      timer.unref()
      child.stdin.on('error', () => {}) // a dead worker is reported by 'exit', not by a write error
      createInterface({ input: child.stderr }).on('line', line => { if (line.trim()) this.#log(`voice: ${line}`) })
      createInterface({ input: child.stdout }).on('line', line => {
        let message
        try { message = JSON.parse(line) } catch { return }
        if ('ready' in message) {
          if (!message.ready) return fail(`The speech model could not be loaded: ${message.error}`)
          if (settled) return
          settled = true; clearTimeout(timer); this.#starting = null; this.#ready = true
          if (message.model) this.#model = message.model
          this.#log(`voice: ready (${message.model})`)
          return resolve(child)
        }
        const pending = this.#pending
        if (!pending || message.id !== pending.id) return
        if (typeof message.text === 'string') pending.resolve(message.text)
        else pending.reject(new Error(`Voice could not read that recording: ${message.error ?? 'no reason given'}`))
      })
      child.on('error', error => fail(`The speech model could not be started: ${error.message}`))
      child.on('exit', (code, signal) => fail(`The speech model stopped unexpectedly (${signal ?? `exit ${code}`}). Try again.`))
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
