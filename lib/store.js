// Reading and writing the state files without losing them. A file that is missing is simply new; a file that is
// there but cannot be read is damaged, and must never be quietly replaced by an empty one.
import { closeSync, existsSync, fsyncSync, linkSync, openSync, readFileSync, renameSync, unlinkSync, writeSync } from 'node:fs'
import { open, rm } from 'node:fs/promises'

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

// path -> its background writes: `tail` settles when the last one asked for has; `generation` counts the immediate writes
const lanes = new Map()
function laneOf(path) {
  if (!lanes.has(path)) lanes.set(path, { generation: 0, tail: Promise.resolve() })
  return lanes.get(path)
}

/** Write a JSON file so that a crash leaves either the old file or the new one, and the old one stays as .bak. */
export function writeJson(path, value, space) {
  const text = JSON.stringify(value, null, space) // first: a value that cannot be written must not stop a background write already asked for
  laneOf(path).generation++ // a background write asked for before this one is older: it must not land on top
  const temp = `${path}.tmp`
  const file = openSync(temp, 'w')
  try { writeSync(file, text); fsyncSync(file) } finally { closeSync(file) }
  putInPlace(temp, path)
}
function putInPlace(temp, path) {
  // The old file becomes the backup by a second name for it, not a copy: no second write of the whole file. The file
  // itself is never moved away, so it is there at every moment, and a crash before the rename leaves it as it was.
  if (existsSync(path)) {
    try { unlinkSync(`${path}.bak`) } catch { /* there was none */ }
    try { linkSync(path, `${path}.bak`) } catch { /* no backup this time */ }
  }
  renameSync(temp, path)
}

/**
 * The same as writeJson, with the same promise about a crash, but the program carries on while the disk works. Writes
 * to one path go one after another, in the order asked for; the value is turned into text when its turn comes.
 * Resolves to true once the file is in place, or to false when a writeJson made since has written something newer.
 */
export function writeJsonAsync(path, value, space) {
  const lane = laneOf(path), generation = lane.generation
  const overtaken = () => lane.generation !== generation
  const attempt = lane.tail.then(async () => {
    if (overtaken()) return false
    // Not the name writeJson uses, as the two can be at work together. Always the same one, as only one background write
    // is ever at work on a path: what a crash leaves behind is written over by the next save instead of piling up.
    const temp = `${path}.tmp-async`
    try {
      const text = JSON.stringify(value, null, space)
      const file = await open(temp, 'w')
      try { await file.writeFile(text); await file.sync() } finally { await file.close() }
      if (!overtaken()) { putInPlace(temp, path); return true } // no await in here: nothing can come between the check and the renames
    } catch (error) {
      await rm(temp, { force: true }).catch(() => {})
      if (overtaken()) return false
      throw error
    }
    await rm(temp, { force: true }).catch(() => {})
    return false
  })
  lane.tail = attempt.catch(() => {})
  return attempt
}
