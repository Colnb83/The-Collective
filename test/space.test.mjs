import './tidy.mjs'
import assert from 'node:assert/strict'
import { chmodSync, linkSync, mkdirSync, mkdtempSync, promises, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { diskState, inMemory, isLow, machineState, memoryOf, spaceOf } from '../lib/space.js'
import { copyUsage, copyUsageSummary } from '../lib/workspace.js'

const GB = 1024 ** 3
const fake = (free, total) => () => ({ blocks: total / 4096, bavail: free / 4096, bsize: 4096 })
assert.equal(isLow({ free: 1.7 * GB, total: 189 * GB }), true, 'a big disk with under 2 GB left is nearly full')
assert.equal(isLow({ free: 30 * GB, total: 189 * GB }), false)
assert.equal(isLow({ free: 0.4 * GB, total: 10 * GB }), true, 'under 5% is nearly full on any disk')
assert.equal(isLow({ free: 1 * GB, total: 10 * GB }), false, 'a small disk is not judged by the 2 GB rule')
assert.equal(isLow(undefined), false)
assert.equal(spaceOf('/nowhere', () => { throw new Error('no') }), undefined, 'a place that cannot be read is left out, not an error')
const full = diskState({ stateDir: '/state', temp: '/tmp', statfs: fake(1.7 * GB, 189 * GB) })
assert.equal(full.length, 2); assert.ok(full.every(place => place.low))
assert.match(full[0].words, /^Nearly full: the temporary folder \(\/tmp\) has 1\.7 GB left of 189 GB\. Agents will start to fail/)
const fine = diskState({ stateDir: '/state', temp: '/tmp', statfs: fake(900 * GB, 3700 * GB) })
assert.ok(fine.every(place => !place.low && place.words === ''))
const real = diskState({})
assert.ok(real.length === 1 && real[0].total > 0, 'the real temporary folder can be measured')
const mountText = 'proc /proc proc rw 0 0\n/dev/nvme0n1p2 / btrfs rw 0 0\ntmpfs /tmp tmpfs rw 0 0\n/dev/sdb1 /tmpdata ext4 rw 0 0\n'
assert.equal(inMemory('/tmp', mountText), true); assert.equal(inMemory('/tmp/x/y', mountText), true)
assert.equal(inMemory('/tmpdata/x', mountText), false, 'a folder whose name only starts the same is not it'); assert.equal(inMemory('/home/me', mountText), false)
const mem = memoryOf('MemTotal:       1000000 kB\nMemAvailable:    50000 kB\nSwapTotal:      200000 kB\nSwapFree:        20000 kB\n')
assert.deepEqual(mem, { total: 1000000 * 1024, available: 50000 * 1024, swapTotal: 200000 * 1024, swapFree: 20000 * 1024, known: true })
const rough = memoryOf('')   // a computer that gives no such figures: only a rough one is known
assert.equal(rough.known, false)
const elsewhere = machineState({ stateDir: '/state', temp: '/tmp', statfs: fake(900 * GB, 3700 * GB), memory: { ...rough, total: 16 * GB, available: 0.2 * GB }, mountText: '' })
assert.equal(elsewhere.some(entry => entry.what === 'memory' || entry.what === 'swap'), false, 'no memory warning where memory cannot be measured properly')
const tight = machineState({ stateDir: '/state', temp: '/tmp', statfs: fake(1.7 * GB, 189 * GB), memory: mem, mountText })
assert.deepEqual(tight.map(entry => entry.what), ['the temporary folder', 'the disk the collective keeps its work on', 'memory', 'swap'])
assert.ok(tight.every(entry => entry.low && entry.words && entry.tell))
assert.match(tight[0].words, /held in memory, so what is in it also uses up memory\.$/)
assert.doesNotMatch(tight[1].words, /held in memory/)
assert.match(tight[2].tell, /one or two at a time, not side by side/); assert.match(tight[3].words, /^Swap is nearly used up/)
const roomy = machineState({ stateDir: '/state', temp: '/tmp', statfs: fake(900 * GB, 3700 * GB), memory: { total: 377 * GB, available: 130 * GB, swapTotal: 0, swapFree: 0 }, mountText })
assert.ok(roomy.every(entry => !entry.low && !entry.words && !entry.tell)); assert.equal(roomy.some(entry => entry.what === 'swap'), false, 'no swap, no swap entry')

// ---- how much disk each task copy takes
const dir = mkdtempSync(join(tmpdir(), 'space-copies-')), root = join(dir, 'copies'), KB = 1024
const put = (path, size) => { mkdirSync(join(path, '..'), { recursive: true }); writeFileSync(path, Buffer.alloc(size)) }
const readdir = promises.readdir, clock = Date.now
const walks = [] // the times the copies folder itself was read: one for each measurement
promises.readdir = (path, ...rest) => { if (String(path).startsWith(dir) && String(path).endsWith('copies')) walks.push(path); return readdir(path, ...rest) }
const statusOf = id => ({ 'T-1': 'done', 'T-12': 'in_progress' })[id]
const measured = async where => { for (const end = clock() + 15_000; copyUsage(where).scanning;) { assert.ok(clock() < end, 'waited too long'); await new Promise(resolve => setTimeout(resolve, 2)) }; return copyUsage(where, { statusOf }) }

for (let n = 1; n <= 12; n++) put(join(root, `T-${n}`, 'src', 'deep', 'file'), n * 100 * KB)
put(join(root, 'T-1', 'target', 'debug', 'deps', 'big'), 3 * 1024 * KB); put(join(root, 'T-1', 'target-mw', 'big'), 1536 * KB)
put(join(root, 'T-12', 'src', 'target', 'nested'), 1024 * KB) // a nested target folder counts in the build figures too
linkSync(join(root, 'T-1', 'target', 'debug', 'deps', 'big'), join(root, 'T-1', 'target', 'debug', 'big'))
put(join(dir, 'outside', 'huge'), 9 * 1024 * KB)
symlinkSync(join(dir, 'outside'), join(root, 'T-2', 'target')); symlinkSync(join(dir, 'outside', 'huge'), join(root, 'T-2', 'huge')); symlinkSync(join(dir, 'outside'), join(root, 'T-99'))
put(join(root, 'not-a-folder'), 5 * 1024 * KB)

assert.equal(copyUsageSummary(root), null); assert.equal(walks.length, 0, 'the summary never starts a measurement')
assert.deepEqual(copyUsage(root), { copies: [], measuredAt: null, scanning: true, unreadable: false }, 'answered before anything is measured')
assert.equal(copyUsage(root, { refresh: true }).scanning, true); assert.equal(copyUsageSummary(root), null)
const usage = await measured(root)
assert.equal(walks.length, 1, 'overlapping calls, a refresh too, share one measurement')
assert.deepEqual(usage.copies.map(row => row.id), ['T-1', 'T-12', 'T-11', 'T-10', 'T-9', 'T-8', 'T-7', 'T-6', 'T-5', 'T-4'], 'the ten largest, largest first')
assert.deepEqual(usage.copies[0], { id: 'T-1', status: 'done', totalMb: 4.6, targetMb: 3, targetMwMb: 1.5 }, 'a file with two names counts once')
assert.deepEqual(usage.copies[1], { id: 'T-12', status: 'in_progress', totalMb: 2.2, targetMb: 1, targetMwMb: 0 })
assert.equal(usage.copies[2].status, 'no longer on the board'); assert.equal(usage.unreadable, false)
assert.deepEqual(copyUsageSummary(root), { count: 12, totalMb: 13.1, at: usage.measuredAt }, 'all twelve count, and nothing behind a link')
assert.equal(new Date(usage.measuredAt).toISOString(), usage.measuredAt)

put(join(root, 'T-3', 'more'), 20 * 1024 * KB)
Date.now = () => clock() + 4.9 * 60_000
assert.deepEqual(copyUsage(root, { statusOf }), usage); assert.equal(walks.length, 1, 'not measured again within five minutes')
assert.equal(copyUsage(root, { statusOf: () => 'cancelled' }).copies[0].status, 'cancelled', 'the status is the one of now')
Date.now = clock
const again = copyUsage(root, { statusOf, refresh: true })
assert.deepEqual(again, { ...usage, scanning: true }, 'a refresh answers at once with what is known')
assert.equal((await measured(root)).copies[0].id, 'T-3'); assert.equal(walks.length, 2)
Date.now = () => clock() + 5.1 * 60_000
assert.equal(copyUsage(root).scanning, true, 'measured again after five minutes'); Date.now = clock
await measured(root); assert.equal(walks.length, 3)

put(join(root, 'T-5.making.123.456', 'file'), 30 * 1024 * KB); put(join(root, 'T-77.making', 'file'), 29 * 1024 * KB)
copyUsage(root, { refresh: true })
const leftovers = await measured(root)
assert.deepEqual(leftovers.copies.slice(0, 2).map(row => [row.id, row.status]), [['T-5.making.123.456', 'left over from a copy that did not finish'], ['T-77.making', 'left over from a copy that did not finish']])
assert.equal(leftovers.copies.length, 10); assert.equal(copyUsage(root, { statusOf: () => 'todo' }).copies[0].status, 'todo', 'the status of a real task comes first')

// a folder that could be read before and now cannot: the sizes stay, and it says so until it can be read again
const summary = copyUsageSummary(root)
renameSync(root, `${root}-aside`); put(root, 1); copyUsage(root, { refresh: true })
assert.deepEqual(await measured(root), { ...leftovers, unreadable: true }); assert.equal(copyUsageSummary(root), summary)
rmSync(root); renameSync(`${root}-aside`, root); copyUsage(root, { refresh: true })
const readable = await measured(root)
assert.equal(readable.unreadable, false); assert.deepEqual(readable.copies, leftovers.copies)

const none = join(dir, 'none', 'copies')
const empty = join(dir, 'empty', 'copies'); mkdirSync(empty, { recursive: true })
for (const where of [none, empty]) {
  const nothing = await measured(where)
  assert.deepEqual(nothing, { copies: [], measuredAt: copyUsageSummary(where).at, scanning: false, unreadable: false }); assert.ok(nothing.measuredAt)
  assert.equal(copyUsageSummary(where).count, 0, 'no copies folder yet, or an empty one: nothing in use')
}
const broken = join(dir, 'broken', 'copies'); put(broken, 1)
assert.deepEqual(await measured(broken), { copies: [], measuredAt: null, scanning: false, unreadable: true }); assert.equal(copyUsageSummary(broken), null, 'a folder that cannot be read is not called empty')
assert.equal(walks.filter(path => path === broken).length, 1, 'and is not tried again at once')
if (process.getuid?.()) { // whoever runs as root may read everything
  const locked = join(dir, 'locked', 'copies'); put(join(locked, 'T-1', 'file'), KB); chmodSync(locked, 0)
  assert.deepEqual(await measured(locked), { copies: [], measuredAt: null, scanning: false, unreadable: true }); assert.equal(copyUsageSummary(locked), null)
  chmodSync(locked, 0o755)
}
promises.readdir = readdir; rmSync(dir, { recursive: true, force: true })
console.log('20 checks passed')
