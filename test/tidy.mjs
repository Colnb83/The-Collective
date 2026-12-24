// Imported first by every test file. Everything a test makes in the temporary folder then goes into one folder of
// its own, which is removed when the test ends, so that repeated test runs do not fill the disk.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const root = mkdtempSync(join(tmpdir(), 'collective-test-'))
for (const name of ['TMPDIR', 'TMP', 'TEMP']) process.env[name] = root
/** The owner's secret that the add-on started on this state folder made at its start: what the page's stand-in sends where DSH has no sign-in. */
export const ownerToken = stateDir => readFileSync(join(stateDir, 'owner-token'), 'utf8')
process.on('exit', () => { try { rmSync(root, { recursive: true, force: true, maxRetries: 3 }) } catch { /* a leftover is not a test failure */ } })
