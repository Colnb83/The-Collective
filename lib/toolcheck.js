import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Crew } from './crew.js'
import { onPath, runnerFor } from './runners.js'

const PROMPT = 'Reply with READY and nothing else.'
const RESULTS = {
  answered: { code: 'answered', message: 'Answered. Ready to use.' },
  missing: { code: 'missing', message: 'Not found on this computer. Install it or untick it.' },
  silent: { code: 'silent', message: 'Found, but it did not answer. It may need signing in or setting up. Fix that tool, then press Check again.' },
}

/** The answer is the one word and nothing else: colour codes aside, one line, READY, with marks around it at most, and none of them a question mark. */
export function isReady(text) {
  const lines = String(text ?? '').replace(/\u001b\[[0-9;?]*[A-Za-z]/g, '').split('\n').map(line => line.trim()).filter(Boolean)
  // around the word only marks, never other words: "[READY]" and "✓ READY." count, "READY?" and "not READY" do not
  return lines.length === 1 && !/[?？؟¿‽❓❔⁇⁈⁉]/u.test(lines[0]) && /^[^\p{L}\p{N}]*ready[^\p{L}\p{N}]*$/iu.test(lines[0])
}

export async function checkTool(crew, id, { timeoutMs = 30000 } = {}) {
  const runner = runnerFor(id, crew.runners)
  if (!runner || !onPath(runner.bin)) return { ...RESULTS.missing }
  const given = Number(timeoutMs)
  const limit = Number.isFinite(given) && given > 0 ? given : 30000
  // it runs in an empty folder of its own and without a pass to the board: it is only asked to say one word
  const folder = mkdtempSync(join(tmpdir(), 'collective-check-'))
  // ... and on a crew of its own that lives only as long as the check, so the collective that asked gains no run, takes
  // no place among its working agents, and has nothing of the check in its saved runs or its spend
  const home = mkdtempSync(join(tmpdir(), 'collective-check-crew-'))
  let probe, worker
  try {
    probe = new Crew({ stateDir: home, maxRunning: 1, log: crew.log })
    probe.runners = crew.runners.filter(entry => entry.id === runner.id)
    try { worker = probe.start({ cli: runner.id, prompt: PROMPT, name: 'Tool check', cwd: folder }, { kind: 'page', id: 'tool-check' }) }
    catch { return { ...RESULTS.silent } }
    probe.tickets.clear()
    let expired = false
    await probe.wait([worker.id], { timeoutMs: limit })
    if (worker.status === 'running') {
      expired = true
      probe.stop(worker.id)
      await probe.wait([worker.id], { timeoutMs: 7000 })
    }
    // the word itself, alone on a line: "Not ready, sign in first" and a tool that only repeats the request do not count
    const answered = !expired && worker.status === 'done' && isReady(worker.result)
    return { ...(answered ? RESULTS.answered : RESULTS.silent) }
  } finally {
    try {
      if (worker?.status === 'running') {
        probe.stop(worker.id)
        await probe.wait([worker.id], { timeoutMs: 7000 })
      }
    } catch { /* closing it below stops whatever is left */ }
    try { probe?.close() } catch { /* its folder goes either way */ }
    for (const timers of [probe?.forgetTimers, probe?.killTimers]) for (const timer of timers?.values() ?? []) clearTimeout(timer)
    for (const gone of [folder, home]) { try { rmSync(gone, { recursive: true, force: true, maxRetries: 3 }) } catch { /* nothing of value in it */ } }
  }
}
