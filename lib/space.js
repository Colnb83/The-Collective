// How full the disks are that the collective writes to: the system temporary folder (which on many computers is held
// in memory) and the folder its own state and task copies live in. Long projects fill these quietly, and when one is
// full every agent starts to fail with errors that do not say why. This only measures; nothing is deleted here.
import { readFileSync, statfsSync } from 'node:fs'
import { freemem, tmpdir, totalmem } from 'node:os'

const GB = 1024 ** 3
/** Free and total bytes of the disk a folder is on, or undefined when it cannot be read. */
export const spaceOf = (dir, statfs = statfsSync) => {
  try {
    const stat = statfs(dir)
    const total = Number(stat.blocks) * Number(stat.bsize), free = Number(stat.bavail) * Number(stat.bsize)
    return total > 0 ? { dir, total, free } : undefined
  } catch { return undefined }
}
/** Nearly full means under 5% free, or under 2 GB on a disk big enough for that to be little. */
export const isLow = space => Boolean(space) && (space.free / space.total < 0.05 || (space.total > 20 * GB && space.free < 2 * GB))
const size = bytes => bytes >= GB ? `${(bytes / GB).toFixed(bytes >= 10 * GB ? 0 : 1)} GB` : `${Math.max(0, Math.round(bytes / 1024 ** 2))} MB`
/** One entry per place, with plain words for the owner when a place is nearly full. */
export const diskState = ({ stateDir, temp = tmpdir(), statfs } = {}) => {
  const places = [{ what: 'the temporary folder', dir: temp }, ...(stateDir ? [{ what: 'the disk the collective keeps its work on', dir: stateDir }] : [])]
  return places.map(place => ({ ...place, space: spaceOf(place.dir, statfs) })).filter(place => place.space).map(({ what, dir, space }) => {
    const low = isLow(space)
    return { what, dir, free: space.free, total: space.total, low,
      words: low ? `Nearly full: ${what} (${dir}) has ${size(space.free)} left of ${size(space.total)}. Agents will start to fail when it runs out. Free some space there, or stop work that is writing to it.` : '' }
  })
}

// ---- memory and swap. Read from the system's own figures where it gives them (Linux); elsewhere only free memory is known.

const meminfo = () => { try { return readFileSync('/proc/meminfo', 'utf8') } catch { return '' } }
const mounts = () => { try { return readFileSync('/proc/mounts', 'utf8') } catch { return '' } }
/** Whether a folder is kept in memory rather than on a disk (a "tmpfs"), so that what is written there uses up memory. */
export const inMemory = (dir, text = mounts()) => {
  let best = ''
  let kind = ''
  for (const line of text.split('\n')) {
    const [, at, type] = line.split(' ')
    if (at && (dir === at || dir.startsWith(at.endsWith('/') ? at : `${at}/`)) && at.length >= best.length) { best = at; kind = type }
  }
  return kind === 'tmpfs' || kind === 'ramfs'
}
/** Memory and swap in bytes: { total, available, swapTotal, swapFree }. */
export const memoryOf = (text = meminfo()) => {
  const read = name => { const found = new RegExp(`^${name}:\\s+(\\d+) kB`, 'm').exec(text); return found ? Number(found[1]) * 1024 : undefined }
  const total = read('MemTotal') ?? totalmem(), available = read('MemAvailable') ?? freemem()
  // `known` is false where the system gives no real figure for memory that is free to use (anything but Linux): the
  // rough figure there counts cache as used and would warn on a healthy computer, so nothing is said about memory.
  return { total, available, swapTotal: read('SwapTotal') ?? 0, swapFree: read('SwapFree') ?? 0, known: read('MemAvailable') !== undefined }
}
/**
 * Everything about this computer that agents can run out of: the disks, memory and swap. One entry per thing, each with
 * `low`, plain `words` for the owner and a `tell` line for an agent's instructions. Nothing is deleted or changed here.
 */
export const machineState = ({ stateDir, temp = tmpdir(), statfs, memory = memoryOf(), mountText } = {}) => {
  const held = inMemory(temp, mountText)
  const out = diskState({ stateDir, temp, statfs }).map(place => ({ ...place,
    words: place.low && place.dir === temp && held ? `${place.words} This folder is held in memory, so what is in it also uses up memory.` : place.words,
    tell: place.low ? `- Warning: ${place.what} (${place.dir}) is nearly full. Do not write there. Make as few temporary files as you can, delete each one as soon as you are done with it, and if a command fails with "no space left", stop and report it: do not retry.` : '' }))
  if (memory.known === false) return out
  if (memory.total > 0) {
    const low = memory.available / memory.total < 0.08
    out.push({ what: 'memory', free: memory.available, total: memory.total, low,
      words: low ? `Nearly out of memory: ${size(memory.available)} is free of ${size(memory.total)}. Programs may be stopped by the computer without warning. Stop some agents, or close other work.` : '',
      tell: low ? '- Warning: this computer is nearly out of memory. Run checks one or two at a time, not side by side, and do not start anything that loads a lot into memory.' : '' })
  }
  if (memory.swapTotal > 0) {
    const used = memory.swapTotal - memory.swapFree, low = used / memory.swapTotal > 0.8
    out.push({ what: 'swap', free: memory.swapFree, total: memory.swapTotal, low,
      words: low ? `Swap is nearly used up: ${size(used)} of ${size(memory.swapTotal)} is in use. The computer has been short of memory and everything on it will be slow. Stop some agents, or close other work.` : '',
      tell: low ? '- Warning: this computer has been short of memory and is running slowly. Run checks one or two at a time, not side by side.' : '' })
  }
  return out
}
