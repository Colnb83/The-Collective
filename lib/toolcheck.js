import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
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

function forget(crew, worker) {
  clearTimeout(crew.forgetTimers.get(worker.id))
  crew.forgetTimers.delete(worker.id)
  crew.workers.delete(worker.id)
  crew.events.delete(worker.id)
  crew.lastTools.delete(worker.id)
  crew.children.delete(worker.id)
  for (const [ticket, id] of crew.tickets) if (id === worker.id) crew.tickets.delete(ticket)
  try { rmSync(join(crew.stateDir, 'logs', `${worker.id}.ndjson`), { force: true }) } catch { /* the run is already out of the page's state */ }
  crew.saveNow()
}

export async function checkTool(crew, id, { timeoutMs = 30000 } = {}) {
  const runner = runnerFor(id, crew.runners)
  if (!runner || !onPath(runner.bin)) return { ...RESULTS.missing }
  const given = Number(timeoutMs)
  const limit = Number.isFinite(given) && given > 0 ? given : 30000
  // it runs in an empty folder of its own and without a pass to the board: it is only asked to say one word
  const folder = mkdtempSync(join(tmpdir(), 'collective-check-'))
  let worker
  try { worker = crew.start({ cli: runner.id, prompt: PROMPT, name: 'Tool check', cwd: folder }, { kind: 'page', id: 'tool-check' }) }
  catch { rmSync(folder, { recursive: true, force: true }); return { ...RESULTS.silent } }
  for (const [ticket, id] of crew.tickets) if (id === worker.id) crew.tickets.delete(ticket)
  let expired = false
  try {
    await crew.wait([worker.id], { timeoutMs: limit })
    if (worker.status === 'running') {
      expired = true
      crew.stop(worker.id)
      await crew.wait([worker.id], { timeoutMs: 7000 })
    }
    // the word itself, alone on a line: "Not ready, sign in first" and a tool that only repeats the request do not count
    const answered = !expired && worker.status === 'done' && isReady(worker.result)
    return { ...(answered ? RESULTS.answered : RESULTS.silent) }
  } finally {
    if (worker.status === 'running') {
      crew.stop(worker.id)
      await crew.wait([worker.id], { timeoutMs: 7000 })
    }
    if (worker.status !== 'running') forget(crew, worker)
    try { rmSync(folder, { recursive: true, force: true }) } catch { /* nothing of value in it */ }
  }
}
