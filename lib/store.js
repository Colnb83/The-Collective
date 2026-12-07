// Reading and writing the state files without losing them. A file that is missing is simply new; a file that is
// there but cannot be read is damaged, and must never be quietly replaced by an empty one.
import { closeSync, existsSync, fsyncSync, openSync, readFileSync, renameSync, writeSync } from 'node:fs'

/**
 * Read a JSON file. Missing: `fallback`. Damaged: the file is moved aside (kept, named .damaged-<time>), and the
 * last good copy (.bak) is used if there is one; `log` is told either way.
 */
export function readJson(path, fallback, log = () => {}) {
  let text
  try { text = readFileSync(path, 'utf8') } catch (error) { if (error.code === 'ENOENT') return fromBackup(path, fallback, log, false); throw new Error(`Cannot read ${path}: ${error.message}`) }
  try { return JSON.parse(text) } catch { /* damaged: handled below */ }
  const aside = `${path}.damaged-${new Date().toISOString().replace(/[:.]/g, '-')}`
  try { renameSync(path, aside) } catch (error) { throw new Error(`${path} is damaged and could not be moved aside (${error.message}). Nothing was changed.`) }
  log(`${path} was damaged. It is kept as ${aside}.`)
  return fromBackup(path, fallback, log, true)
}
function fromBackup(path, fallback, log, damaged) {
  if (!existsSync(`${path}.bak`)) return fallback
  try {
    const value = JSON.parse(readFileSync(`${path}.bak`, 'utf8'))
    log(`${path} was ${damaged ? 'damaged' : 'missing'}: carried on from the last good copy (${path}.bak).`)
    return value
  } catch { return fallback }
}

/** Write a JSON file so that a crash leaves either the old file or the new one, and the old one stays as .bak. */
export function writeJson(path, value, space) {
  const temp = `${path}.tmp`
  const file = openSync(temp, 'w')
  try { writeSync(file, JSON.stringify(value, null, space)); fsyncSync(file) } finally { closeSync(file) }
  // The old file becomes the backup by a rename, not a copy: no second write of the whole file. Should the program die
  // between the two renames, the file is missing and the backup is read instead.
  if (existsSync(path)) { try { renameSync(path, `${path}.bak`) } catch { /* no backup this time */ } }
  renameSync(temp, path)
}
