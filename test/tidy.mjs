// Imported first by every test file. Everything a test makes in the temporary folder then goes into one folder of
// its own, which is removed when the test ends, so that repeated test runs do not fill the disk.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const root = mkdtempSync(join(tmpdir(), 'collective-test-'))
for (const name of ['TMPDIR', 'TMP', 'TEMP']) process.env[name] = root
process.on('exit', () => { try { rmSync(root, { recursive: true, force: true, maxRetries: 3 }) } catch { /* a leftover is not a test failure */ } })
