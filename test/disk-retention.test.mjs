// Closed-copy retention on a copies disk under 20% free: aged done work is parked on its branch before removal,
// cancelled and orphan copies use the same threshold, and ample space keeps the existing seven-day holds.
// Run with: node test/disk-retention.test.mjs
import './tidy.mjs'
import assert from 'node:assert/strict'
import childProcess, { execFileSync } from 'node:child_process'
import fs, { appendFileSync, chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Crew } from '../lib/crew.js'
import { Board } from '../lib/board.js'
import { dropCopy, parkCopy, sweepIncompleteCopies } from '../lib/workspace.js'

let passed = 0
const ok = name => { passed++; console.log(`ok   ${name}`) }
const until = async (check, what, ms = 8000) => {
  for (const end = Date.now() + ms; Date.now() < end; ) { if (check()) return; await new Promise(resolve => setTimeout(resolve, 25)) }
  assert.fail(`timed out waiting for: ${typeof what === 'function' ? what() : what}`)
}
const quiet = crew => until(() => !crew.running().length, 'every run to end')
const makeRepo = () => {
  const repo = mkdtempSync(join(tmpdir(), 'retention-repo-'))
  const git = (...args) => execFileSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { encoding: 'utf8' }).trim()
  git('init', '-q', '-b', 'main'); writeFileSync(join(repo, 'a.txt'), 'one\n'); git('add', '-A'); git('commit', '-q', '-m', 'start')
  return { repo, git }
}
const make = () => {
  const dir = mkdtempSync(join(tmpdir(), 'retention-check-'))
  const crew = new Crew({ stateDir: dir })
  const board = new Board(crew)
  crew.addRunner({ id: 'fake', bin: 'sh', argv: ['-c', 'date +%N >> "$CREW_AGENT.txt"; echo report', '{prompt}'] })
  crew.setTeam([{ name: 'Boss', cli: 'fake' }])
  return { crew, board, dir }
}
const handedIn = async () => {
  const repoMade = makeRepo()
  const made = make()
  const project = made.board.saveProject({ name: 'p', cwd: repoMade.repo, isolate: true })
  const task = made.board.create({ title: 't', assignee: 'Boss', by: 'you', project: project.id })
  await until(() => task.status === 'in_review', 'the work to be handed in'); await quiet(made.crew)
  return { ...made, ...repoMade, project, task }
}
const cleanup = ({ board, dir, repo }) => { board.stop(); rmSync(dir, { recursive: true, force: true }); rmSync(repo, { recursive: true, force: true }) }

{ // ---- a done unmerged copy two days old is parked and removed at 15% free (the old 10% threshold kept it)
  const made = await handedIn()
  const { board, git, task } = made
  board.update(task.id, { by: 'you', status: 'done' })
  const { dir, branch } = task.copy
  task.updatedAt = new Date(Date.now() - 2 * 86400000).toISOString()
  board.spaceOf = () => ({ free: 150, total: 1000 }) // 15% free
  board.collectedAt = 0; board.collect()
  assert.equal(existsSync(dir), false, 'at 15% free an aged done unmerged copy is removed on its one-day path')
  assert.match(git('show', `${branch}:Boss.txt`), /\d/, 'its work was parked on its branch in the project before removal')
  assert.ok(task.thread.some(entry => /disk is nearly full/.test(entry.text ?? '')), 'the task says why its copy went')
  cleanup(made)
  ok('at 15% free, aged done unmerged work is parked on its branch before its copy is removed')
}

{ // ---- at exactly 20% free the disk is not under 20%, and ample space still keeps a done unmerged copy for seven days
  const made = await handedIn()
  const { board, git, task } = made
  board.update(task.id, { by: 'you', status: 'done' })
  const { dir, branch } = task.copy
  task.updatedAt = new Date(Date.now() - 2 * 86400000).toISOString()
  board.spaceOf = () => ({ free: 200, total: 1000 }) // exactly 20% free, not under
  board.collectedAt = 0; board.collect()
  assert.ok(existsSync(dir), 'at exactly 20% free a two-day-old done unmerged copy is still kept')
  board.spaceOf = () => ({ free: 500, total: 1000 }) // 50% free
  board.collectedAt = 0; board.collect()
  assert.ok(existsSync(dir), 'with ample space a two-day-old done unmerged copy is still kept')
  task.updatedAt = new Date(Date.now() - 8 * 86400000).toISOString()
  board.collectedAt = 0; board.collect()
  assert.equal(existsSync(dir), false, 'with ample space it is removed after the seven-day hold')
  assert.match(git('show', `${branch}:Boss.txt`), /\d/, 'its work is kept on its branch when the seven-day hold ends')
  cleanup(made)
  ok('ample space keeps a done unmerged copy for seven days, and exactly 20% free is not yet the short window')
}

{ // ---- a cancelled copy goes after half an hour at 15% free, but is kept at ample space
  const made = await handedIn()
  const { board, git, task } = made
  board.update(task.id, { by: 'you', status: 'cancelled' })
  const { dir, branch } = task.copy
  task.updatedAt = new Date(Date.now() - 40 * 60000).toISOString()
  board.spaceOf = () => ({ free: 500, total: 1000 })
  board.collectedAt = 0; board.collect()
  assert.ok(existsSync(dir), 'with ample space a cancelled copy is kept for the week')
  board.spaceOf = () => ({ free: 150, total: 1000 }) // 15% free
  board.collectedAt = 0; board.collect()
  assert.equal(existsSync(dir), false, 'at 15% free a cancelled copy is removed after half an hour')
  assert.match(git('show', `${branch}:Boss.txt`), /\d/, 'its work is kept on its branch in the project')
  cleanup(made)
  ok('at 15% free, a cancelled copy goes after half an hour with its work parked on its branch')
}

{ // ---- an orphaned copy from before a restart uses the same 15% free threshold
  const made = await handedIn()
  const { board, git, task } = made
  board.update(task.id, { by: 'you', status: 'cancelled' })
  const { dir, branch } = task.copy
  writeFileSync(join(dir, 'left.txt'), 'unsaved work')
  delete task.copy
  task.updatedAt = new Date(Date.now() - 40 * 60000).toISOString()
  board.spaceOf = () => ({ free: 500, total: 1000 })
  board.collectedAt = 0; board.collect()
  assert.ok(existsSync(dir), 'with ample space an unrecorded copy is left alone')
  board.spaceOf = () => ({ free: 150, total: 1000 }) // 15% free
  board.collectedAt = 0; board.collect()
  assert.equal(existsSync(dir), false, 'at 15% free an unrecorded copy is removed')
  assert.equal(git('show', `${branch}:left.txt`), 'unsaved work', 'what was in it is kept on its branch')
  cleanup(made)
  ok('at 15% free, an orphan copy is parked on its branch and removed')
}

// A folder nothing can be deleted from, inside a copy that also holds ignored files. Returns the way to open it again.
const lock = dir => {
  appendFileSync(join(dir, '.git/info/exclude'), 'cache/\n')
  mkdirSync(join(dir, 'cache')); writeFileSync(join(dir, 'cache/ignored.bin'), 'ignored')
  const locked = join(dir, 'locked')
  mkdirSync(locked); writeFileSync(join(locked, 'kept.txt'), 'kept'); chmodSync(locked, 0o555)
  return () => chmodSync(locked, 0o755)
}
const REMOVED = /copy of the project (?:was|left from before a restart was) removed/
// root may delete anything, so a removal cannot be made to fail this way
if (process.getuid?.() !== 0) for (const [how, prepare, run] of [
  ['a merged copy', ({ board, task }) => { board.merge(task.id, 'you'); task.status = 'done' }, ({ board, task }) => { const gone = board.dropIfMerged(task); assert.equal(gone, !existsSync(task.copy.dir), 'dropIfMerged says whether the folder went'); return gone }],
  ['a copy kept its full time', ({ board, task }) => { board.update(task.id, { by: 'you', status: 'done' }); task.updatedAt = new Date(Date.now() - 8 * 86400000).toISOString() }, ({ board }) => { board.collectedAt = 0; board.collect() }],
  ['an unkept attempt', ({ board, task }) => board.update(task.id, { by: 'you', status: 'cancelled' }), ({ board, task }) => board.tidyCopy(task)],
  ['an unrecorded copy', ({ board, task }) => { board.update(task.id, { by: 'you', status: 'cancelled' }); delete task.copy; task.updatedAt = new Date(Date.now() - 40 * 60000).toISOString(); board.spaceOf = () => ({ free: 150, total: 1000 }) }, ({ board }) => board.collectOrphans()],
]) {
  const made = await handedIn()
  const { board, crew, git, task } = made
  const { dir, branch } = task.copy
  const open = lock(dir), logged = []
  crew.log = text => logged.push(text)
  prepare(made)
  const recorded = task.copy
  for (let pass = 0; pass < 2; pass++) {
    logged.length = 0
    const said = run(made)
    assert.ok(!said, `${how}: a failed removal is not called a success`)
    assert.ok(existsSync(dir), `${how}: the folder is still there`)
    if (pass === 0) assert.ok(logged.some(text => text.includes(task.id) && /could not be removed/.test(text)), `${how}: the reason is logged (${logged})`)
    assert.equal(task.copy, recorded, `${how}: the task still points at its folder`)
    assert.equal(task.thread.some(entry => REMOVED.test(entry.text ?? '')), false, `${how}: the owner is not told it was removed`)
    assert.match(readFileSync(join(dir, 'Boss.txt'), 'utf8'), /\d/, `${how}: its files are all there`)
    assert.equal(readFileSync(join(dir, 'cache/ignored.bin'), 'utf8'), 'ignored', `${how}: its ignored files are all there too`)
    assert.equal(execFileSync('git', ['-C', dir, 'status', '--porcelain'], { encoding: 'utf8' }), '', `${how}: no deletion is left behind to be saved as work`)
  }
  if (how === 'an unkept attempt') assert.equal(task.thread.filter(entry => /could not be deleted/.test(entry.text ?? '')).length, 1, 'the owner is told once why it is still there')
  open()
  run(made)
  assert.equal(existsSync(dir), false, `${how}: the next tidy removes it`)
  assert.equal(task.copyLeft, undefined)
  assert.deepEqual(readdirSync(join(made.dir, 'copies')), [], `${how}: nothing is left beside it`)
  assert.match(git('show', `${how === 'a merged copy' ? 'main' : branch}:Boss.txt`), /\d/, `${how}: its work is kept`)
  cleanup(made)
  ok(`${how} that cannot be removed is reported, stays recorded and whole, and goes at a later tidy`)
}

{ // ---- a copy already gone is a success; a folder that is not a copy is never removed and never called removed
  const dir = mkdtempSync(join(tmpdir(), 'not-a-copy-'))
  dropCopy({ dir: join(dir, 'copies', 'T-1') })
  assert.throws(() => dropCopy({ dir }), /not a copy/)
  assert.ok(existsSync(dir))
  rmSync(dir, { recursive: true, force: true })
  ok('dropCopy accepts a copy already gone and refuses a folder that is not a copy')
}

// The deleting fails and git cannot mend the copy either (a stale index.lock). Whether that is seen before anything is
// deleted or only half-way, the next tidy must not save the missing files as deletions on the branch.
if (process.getuid?.() !== 0) for (const seen of [true, false]) {
  const made = await handedIn()
  const { board, git, task } = made
  board.update(task.id, { by: 'you', status: 'done' })
  task.updatedAt = new Date(Date.now() - 8 * 86400000).toISOString()
  const { copy } = task, { dir, branch } = copy, copies = join(made.dir, 'copies')
  writeFileSync(join(dir, 'fresh.txt'), 'fresh work')
  const open = lock(dir)
  parkCopy({ copy, message: 'parked before the removal' })
  const files = git('ls-tree', '-r', '--name-only', branch)
  assert.ok(['a.txt', 'fresh.txt', 'Boss.txt', 'locked/kept.txt'].every(name => files.split('\n').includes(name)), files)
  writeFileSync(join(dir, '.git/index.lock'), '')
  const { accessSync } = fs
  if (!seen) { fs.accessSync = () => {}; syncBuiltinESMExports() } // the look beforehand finds nothing wrong
  try { assert.throws(() => dropCopy(copy), /could not be removed/) } finally { fs.accessSync = accessSync; syncBuiltinESMExports() }
  assert.equal(existsSync(dir), seen, 'only an untouched copy stays in its place')
  if (seen) {
    assert.equal(readFileSync(join(dir, 'cache/ignored.bin'), 'utf8'), 'ignored')
    rmSync(join(dir, '.git/index.lock'))
  } else assert.match(readdirSync(copies).join(), /^T-\d+\.making\.[\d.]+$/, 'what is left is off the path of the copy')
  board.collectedAt = 0; board.collect()
  assert.equal(git('ls-tree', '-r', '--name-only', branch), files, 'the parked branch still holds every file after the next tidy')
  assert.equal(git('show', `${branch}:fresh.txt`), 'fresh work')
  if (seen) open()
  else { chmodSync(join(copies, readdirSync(copies)[0], 'locked'), 0o755); sweepIncompleteCopies(copies) }
  board.collectedAt = 0; board.collect()
  assert.deepEqual(readdirSync(copies), [], 'once it can be deleted it goes')
  assert.equal(git('ls-tree', '-r', '--name-only', branch), files)
  cleanup(made)
  ok(`a removal that fails ${seen ? 'before anything is deleted' : 'half-way'}, with a stale index.lock, never takes files off the parked branch`)
}

// The tidy in the background meets a copy git cannot work in: a lock a stopped git left behind, or a git that fails once.
// That copy stays whole and says why; the copy after it is tidied all the same.
for (const [how, tidy, said] of [
  ['an unkept attempt', ({ board, task }) => board.tidyCopyAsync(task), /kept its copy: /],
  ['an unrecorded copy', ({ board }) => board.collectOrphansAsync(), /kept its unrecorded copy: /],
]) for (const fault of ['a leftover index.lock', 'a git that fails once']) {
  const made = await handedIn()
  const { board, crew, git, task, project } = made
  const next = board.create({ title: 'next', assignee: 'Boss', by: 'you', project: project.id })
  await until(() => next.status === 'in_review', 'the next work to be handed in'); await quiet(crew)
  const logged = []; crew.log = text => logged.push(String(text))
  const copies = [task, next].map(each => each.copy), [{ dir, branch }] = copies
  for (const each of [task, next]) {
    board.update(each.id, { by: 'you', status: 'cancelled' })
    if (how === 'an unrecorded copy') { delete each.copy; each.updatedAt = new Date(Date.now() - 40 * 60000).toISOString() }
  }
  board.spaceOf = () => ({ free: 150, total: 1000 })
  writeFileSync(join(dir, 'unsaved.txt'), 'not saved yet\n')
  const head = execFileSync('git', ['-C', dir, 'rev-parse', 'HEAD'], { encoding: 'utf8' })
  if (fault === 'a leftover index.lock') writeFileSync(join(dir, '.git/index.lock'), '')
  const run = childProcess.execFile
  const pass = async failing => {
    logged.length = 0
    if (failing) { childProcess.execFile = (file, args, ...rest) => run(file, args.includes(dir) && args.includes('add') ? ['-C', dir, 'rev-parse', '--verify', 'refs/heads/a-passing-fault'] : args, ...rest); syncBuiltinESMExports() }
    try { const first = await tidy({ ...made, task }); if (how === 'an unkept attempt') return [first, await tidy({ ...made, task: next })]; return [] }
    finally { childProcess.execFile = run; syncBuiltinESMExports() }
  }
  for (let again = 0; again < 2; again++) {
    const told = await pass(fault !== 'a leftover index.lock')
    if (how === 'an unkept attempt') assert.deepEqual(told, [false, true], `${how}, ${fault}: only the copy that failed is called kept`)
    assert.equal(readFileSync(join(dir, 'unsaved.txt'), 'utf8'), 'not saved yet\n', `${how}, ${fault}: its unsaved work is still in its copy`)
    assert.equal(execFileSync('git', ['-C', dir, 'rev-parse', 'HEAD'], { encoding: 'utf8' }), head, `${how}, ${fault}: nothing was saved over it`)
    assert.equal(execFileSync('git', ['-C', dir, 'branch', '--show-current'], { encoding: 'utf8' }).trim(), branch, `${how}, ${fault}: it is on its own branch still`)
    if (fault === 'a leftover index.lock') assert.equal(existsSync(join(dir, '.git/index.lock')), true, `${how}: the lock is left to whoever owns it`)
    assert.equal(existsSync(copies[1].dir), false, `${how}, ${fault}: the copy after it is tidied`)
    assert.match(git('show', `${copies[1].branch}:Boss.txt`), /\d/, `${how}, ${fault}: with its work kept`)
    assert.equal(task.thread.some(entry => REMOVED.test(entry.text ?? '')), false, `${how}, ${fault}: the owner is not told it was removed`)
    const lines = logged.filter(line => line.startsWith(`${task.id}: `))
    if (how === 'an unkept attempt' && again) { assert.deepEqual(lines, [], 'said once, not at every tidy'); continue }
    assert.equal(lines.length, 1, `${how}, ${fault}: one line in the log (${logged})`)
    assert.match(lines[0], said); assert.equal(lines[0].includes('\n') || lines[0].includes('Command failed'), false, 'a short reason, on one line')
    assert.match(lines[0], fault === 'a leftover index.lock' ? /a git lock file is in the way \(.*\.git[\\/]index\.lock\)/ : /Needed a single revision/)
  }
  if (how === 'an unkept attempt') {
    assert.match(task.copyLeft, fault === 'a leftover index.lock' ? /^A git lock file \(\.git\/index\.lock\) is in its copy.*nothing is lost/ : /could not be saved safely.*Nothing is lost/)
    assert.equal(task.thread.filter(entry => /its copy of the project could not be removed/.test(entry.text ?? '')).length, 1, 'the owner is told once why it is still there')
  }
  rmSync(join(dir, '.git/index.lock'), { force: true })
  await pass(false)
  assert.equal(existsSync(dir), false, `${how}, ${fault}: the next tidy removes it`); assert.equal(task.copyLeft, undefined)
  assert.equal(git('show', `${branch}:unsaved.txt`), 'not saved yet', `${how}, ${fault}: with the unsaved work on its branch`)
  assert.deepEqual(logged, [])
  cleanup(made)
  ok(`${how} with ${fault} stays whole and says why, the copy after it is still tidied, and it goes at a later tidy`)
}

assert.equal(passed, 15, 'every check ran (the failed removals cannot be tried as root)')
