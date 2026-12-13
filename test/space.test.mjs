import './tidy.mjs'
import assert from 'node:assert/strict'
import { diskState, inMemory, isLow, machineState, memoryOf, spaceOf } from '../lib/space.js'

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
console.log('10 checks passed')
