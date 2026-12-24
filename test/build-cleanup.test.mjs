// Ignored target and target-mw build output in idle handed-in/closed task copies is removed without losing source,
// commits, other files, or build output belonging to in-progress/blocked tasks.
// Run with: node test/build-cleanup.test.mjs
import './tidy.mjs'
import assert from 'node:assert/strict'
import childProcess, { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Crew } from '../lib/crew.js'
import { Board } from '../lib/board.js'
import { cleanBuildOutput, copyUsage, makeCopy, sweepIncompleteCopies } from '../lib/workspace.js'

let passed = 0
const ok = name => { passed++; console.log(`ok   ${name}`) }
const until = async (check, what, ms = 8000) => {
  for (const end = Date.now() + ms; Date.now() < end; ) { if (check()) return; await new Promise(resolve => setTimeout(resolve, 25)) }
  assert.fail(`timed out waiting for: ${typeof what === 'function' ? what() : what}`)
}
const quiet = crew => until(() => !crew.running().length, 'every run to end')
const makeRepo = () => {
  const repo = mkdtempSync(join(tmpdir(), 'cleanup-repo-'))
  const git = (...args) => execFileSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { encoding: 'utf8' }).trim()
  git('init', '-q', '-b', 'main')
  writeFileSync(join(repo, '.gitignore'), 'target/\ntarget-mw/\n*.log\n')
  writeFileSync(join(repo, 'a.txt'), 'one\n')
  mkdirSync(join(repo, 'target'), { recursive: true })
  writeFileSync(join(repo, 'target/keep-tracked.txt'), 'tracked in target\n')
  git('add', '.gitignore', 'a.txt')
  git('add', '-f', 'target/keep-tracked.txt')
  git('commit', '-q', '-m', 'start')
  return { repo, git }
}
// The build output was last written an hour ago, so the copy counts as idle.
const age = dir => {
  const old = new Date(Date.now() - 3600000)
  const walk = path => { if (!existsSync(path)) return; for (const entry of readdirSync(path, { withFileTypes: true })) entry.isDirectory() ? walk(join(path, entry.name)) : utimesSync(join(path, entry.name), old, old); utimesSync(path, old, old) }
  walk(join(dir, 'target')); walk(join(dir, 'target-mw'))
}
const make = (script = 'date +%N >> "$CREW_AGENT.txt"; echo report') => {
  const crew = new Crew({ stateDir: mkdtempSync(join(tmpdir(), 'cleanup-check-')) }), board = new Board(crew)
  crew.addRunner({ id: 'fake', bin: 'sh', argv: ['-c', script, '{prompt}'] })
  crew.setTeam([{ name: 'Boss', cli: 'fake' }])
  return { crew, board }
}

{ // ---- an idle handed-in copy loses ignored target/target-mw output but keeps source, tracked target files, other ignored files and unmerged commits
  const { repo } = makeRepo()
  const { crew, board } = make()
  const project = board.saveProject({ name: 'p', cwd: repo, isolate: true })
  const task = board.create({ title: 'standing', assignee: 'Boss', by: 'you', project: project.id })
  await until(() => task.status === 'in_review', 'the standing task to be handed in'); await quiet(crew)
  assert.equal(task.status, 'in_review', 'the standing task is still open')
  const { dir } = task.copy
  assert.ok(existsSync(dir), 'the open task has a copy')

  writeFileSync(join(dir, 'unmerged.txt'), 'unmerged work\n')
  execFileSync('git', ['-C', dir, 'add', 'unmerged.txt'])
  execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'unmerged work'])
  const head = execFileSync('git', ['-C', dir, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
  writeFileSync(join(dir, 'new-source.txt'), 'fresh source\n')
  mkdirSync(join(dir, 'target-mw/debug'), { recursive: true })
  writeFileSync(join(dir, 'target-mw/debug/artifact.bin'), 'build output')
  mkdirSync(join(dir, 'target/classes'), { recursive: true })
  writeFileSync(join(dir, 'target/classes/A.class'), 'compiled')
  writeFileSync(join(dir, 'unrelated.log'), 'keep me\n')

  board.collectedAt = 0; board.collect(); await board.buildCleaning
  assert.ok(existsSync(join(dir, 'target-mw/debug/artifact.bin')) && existsSync(join(dir, 'target/classes/A.class')), 'output written just now is left alone')
  age(dir)
  board.collectedAt = 0; board.collect(); await board.buildCleaning

  assert.equal(existsSync(join(dir, 'target-mw/debug/artifact.bin')), false, 'ignored target-mw output is removed')
  assert.equal(existsSync(join(dir, 'target-mw')), false, 'the emptied target-mw tree is gone')
  assert.equal(existsSync(join(dir, 'target/classes/A.class')), false, 'ignored target output is removed')
  assert.equal(readFileSync(join(dir, 'target/keep-tracked.txt'), 'utf8'), 'tracked in target\n', 'tracked content inside target remains')
  assert.equal(readFileSync(join(dir, 'a.txt'), 'utf8'), 'one\n', 'source from the project remains')
  assert.equal(readFileSync(join(dir, 'new-source.txt'), 'utf8'), 'fresh source\n', 'untracked source remains')
  assert.equal(readFileSync(join(dir, 'unrelated.log'), 'utf8'), 'keep me\n', 'unrelated ignored files remain')
  assert.equal(execFileSync('git', ['-C', dir, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(), head, 'the unmerged commit is untouched')
  assert.equal(execFileSync('git', ['-C', dir, 'show', 'HEAD:unmerged.txt'], { encoding: 'utf8' }), 'unmerged work\n', 'unmerged work is still in the copy')
  assert.ok(existsSync(join(dir, '.git')), 'the copy itself is kept')
  assert.equal(task.status, 'in_review', 'the open task stays open')
  board.stop()
  ok('an idle in_review copy loses ignored target and target-mw output while keeping source, tracked target files, other ignored files and unmerged commits')
  rmSync(repo, { recursive: true, force: true })
}

{ // ---- a blocked or in_progress copy keeps its build output (protects detached long builds and multi-turn caches)
  const { repo } = makeRepo()
  const { crew, board } = make()
  const project = board.saveProject({ name: 'p', cwd: repo, isolate: true })
  const task = board.create({ title: 'detached gate', assignee: 'Boss', by: 'you', project: project.id })
  await until(() => task.status === 'in_review', 'the task to finish first turn'); await quiet(crew)
  const { dir } = task.copy
  mkdirSync(join(dir, 'target-mw/gate-run'), { recursive: true })
  writeFileSync(join(dir, 'target-mw/gate-run/product.log'), 'PASS G1 build\n')
  age(dir)
  task.status = 'blocked'
  board.collectedAt = 0; board.collect(); await board.buildCleaning
  assert.ok(existsSync(join(dir, 'target-mw/gate-run/product.log')), 'blocked copy keeps target-mw build output')
  task.status = 'in_progress'
  board.collectedAt = 0; board.collect(); await board.buildCleaning
  assert.ok(existsSync(join(dir, 'target-mw/gate-run/product.log')), 'in_progress copy keeps target-mw build output')
  board.stop()
  ok('blocked and in_progress copies keep target-mw build output so detached builds are never wiped')
  rmSync(repo, { recursive: true, force: true })
}

{ // ---- a copy with its own run still active is never cleaned
  const { repo } = makeRepo()
  const { crew, board } = make('sleep 20')
  const project = board.saveProject({ name: 'p', cwd: repo, isolate: true })
  const task = board.create({ title: 'busy', assignee: 'Boss', by: 'you', project: project.id })
  await until(() => task.activeRun && crew.get(task.activeRun)?.status === 'running', 'the run to start')
  const { dir } = task.copy
  mkdirSync(join(dir, 'target-mw/debug'), { recursive: true })
  writeFileSync(join(dir, 'target-mw/debug/artifact.bin'), 'while running')
  mkdirSync(join(dir, 'target/classes'), { recursive: true })
  writeFileSync(join(dir, 'target/classes/A.class'), 'while running')
  age(dir)
  board.collectedAt = 0; board.collect(); await board.buildCleaning
  assert.ok(existsSync(join(dir, 'target-mw/debug/artifact.bin')), 'the active copy keeps its target-mw output')
  assert.ok(existsSync(join(dir, 'target/classes/A.class')), 'the active copy keeps its target output')
  crew.stopAll(); await quiet(crew); board.stop()
  ok('an active copy is untouched while its own run is going')
  rmSync(repo, { recursive: true, force: true })
}

{ // ---- a merged done copy is still removed once its work is in, even when it holds build output
  const { repo } = makeRepo()
  const { crew, board } = make()
  const project = board.saveProject({ name: 'p', cwd: repo, isolate: true })
  const task = board.create({ title: 'merged', assignee: 'Boss', by: 'you', project: project.id })
  await until(() => task.status === 'in_review', 'the task to be handed in'); await quiet(crew)
  const { dir } = task.copy
  mkdirSync(join(dir, 'target-mw/debug'), { recursive: true })
  writeFileSync(join(dir, 'target-mw/debug/artifact.bin'), 'build output')
  board.merge(task.id, 'you')
  board.update(task.id, { by: 'you', status: 'done' })
  board.collectedAt = 0; board.collect()
  assert.equal(existsSync(dir), false, 'a merged done copy is still removed whole')
  board.stop()
  ok('existing merged-copy cleanup still works')
  rmSync(repo, { recursive: true, force: true })
}

{ // ---- sweepIncompleteCopies removes leftover .making folders and unrecorded base-less git clones, keeping valid copies and plain folders
  const { repo } = makeRepo()
  const copies = mkdtempSync(join(tmpdir(), 'copies-sweep-'))
  try {
    const valid = join(copies, 'T-1')
    makeCopy({ repo, dir: valid, branch: 'collective/test/T-1' })
    const making1 = join(copies, 'T-2.making')
    const making2 = join(copies, 'T-3.making.99999.12345')
    const partial = join(copies, 'T-4')
    const plain = join(copies, 'T-5')
    mkdirSync(making1, { recursive: true }); writeFileSync(join(making1, 'x'), '1')
    mkdirSync(making2, { recursive: true }); writeFileSync(join(making2, 'x'), '2')
    execFileSync('git', ['clone', '-q', repo, partial]) // has .git, no refs/collective/base
    mkdirSync(join(plain, 'in-the-way'), { recursive: true }) // non-git folder: must not be touched

    const removed = sweepIncompleteCopies(copies, id => id === 'T-1')
    assert.equal(removed, 3, 'swept both .making folders and the half-cloned git copy')
    assert.equal(existsSync(making1), false, 'old .making removed')
    assert.equal(existsSync(making2), false, 'per-pid .making removed')
    assert.equal(existsSync(partial), false, 'unrecorded base-less git copy removed')
    assert.equal(existsSync(valid), true, 'recorded valid copy kept')
    assert.equal(existsSync(plain), true, 'non-git folder left untouched')
    ok('sweepIncompleteCopies cleans leftover .making and base-less clones without touching valid copies')
  } finally {
    rmSync(copies, { recursive: true, force: true })
    rmSync(repo, { recursive: true, force: true })
  }
}

// Copies made by hand, each with `files` old build files in it.
const builtCopies = (repo, root, count, files) => Array.from({ length: count }, (_, index) => {
  const dir = join(root, 'copies', `T-${index + 1}`)
  const copy = makeCopy({ repo, dir, branch: `collective/test/T-${index + 1}` })
  mkdirSync(join(dir, 'target-mw/debug/deps'), { recursive: true })
  for (let n = 0; n < files; n++) writeFileSync(join(dir, `target-mw/debug/deps/${n}.o`), '')
  age(dir)
  return { ...copy, into: repo }
})

{ // ---- many copies are cleaned one at a time in the background, and everything else gets its turn in between
  const { repo } = makeRepo()
  const { board, crew } = make()
  const copies = builtCopies(repo, crew.stateDir, 4, 20)
  copies.forEach((copy, index) => board.tasks.set(`T-${index + 1}`, { id: `T-${index + 1}`, status: 'in_review', thread: [], runs: [], copy }))
  const left = () => copies.filter(({ dir }) => existsSync(join(dir, 'target-mw'))).length
  const seen = []
  let going = true
  const look = () => { seen.push(left()); if (going) setImmediate(look) }
  for (const task of board.tasks.values()) { board.cleanBuildOutput(task); board.cleanBuildOutput(task) }
  assert.equal(left(), 4, 'nothing is removed while the caller waits')
  setImmediate(look)
  await board.buildCleaning; going = false
  assert.equal(left(), 0, 'every idle copy is cleaned in the end')
  for (const many of [3, 2, 1]) assert.ok(seen.includes(many), `other work ran with ${many} copies still to clean (saw ${seen})`)
  assert.equal(board.toClean.size, 0, 'nothing is left waiting')

  // a task that is taken up again while it waits its turn keeps its build output
  const [first, second] = board.tasks.values()
  for (const { copy } of [first, second]) { mkdirSync(join(copy.dir, 'target-mw')); writeFileSync(join(copy.dir, 'target-mw/a.o'), ''); age(copy.dir) }
  board.cleanBuildOutput(first); board.cleanBuildOutput(second); second.status = 'in_progress'
  await board.buildCleaning
  assert.equal(existsSync(join(first.copy.dir, 'target-mw')), false)
  assert.ok(existsSync(join(second.copy.dir, 'target-mw/a.o')), 'a reopened task is not cleaned at its turn')
  board.stop()
  ok('a batch of copies is cleaned one at a time while other work runs, and a task reopened meanwhile is skipped')
  rmSync(repo, { recursive: true, force: true })
}

{ // ---- a copy that a part's copy is being made from is not cleaned meanwhile; when that copy ends, made or given up, it is cleaned again
  const before = process.env.COLLECTIVE_BIG_REPO_BYTES
  process.env.COLLECTIVE_BIG_REPO_BYTES = '-1' // every project counts as big for this block, so the part's copy is made in the background
  const { repo } = makeRepo()
  const { board, crew } = make()
  try {
    const [copy] = builtCopies(repo, crew.stateDir, 1, 5)
    const parent = { id: 'T-1', status: 'in_review', thread: [], runs: [], copy: { ...copy, work: copy.dir } }
    board.tasks.set(parent.id, parent)
    const part = id => { const task = { id, parent: parent.id, cwd: repo, status: 'todo', thread: [], runs: [] }; board.tasks.set(id, task); return task }
    const built = () => existsSync(join(copy.dir, 'target-mw/debug/deps/0.o'))
    // the copies wait behind this, so each is still under way for as long as the test wants
    const hold = () => { let let_go; board.copyQueue = new Promise(resolve => { let_go = resolve }); return let_go }

    let release = hold()
    const first = part('T-2')
    assert.equal(board.copyLater(first), true, "the part's copy is made in the background, from its boss's copy")
    assert.equal(board.copying.get(first.id).reads, copy.dir)
    board.cleanBuildOutput(parent)
    assert.equal(board.toClean?.size ?? 0, 0, 'nothing is queued for a copy that is being read')
    assert.equal(board.cleanIdleBuilds(), 1); await board.buildCleaning
    assert.ok(built(), 'and nothing is removed from it')
    release()
    await until(() => !board.making.has(first.id), "the part's copy to be made")
    assert.ok(existsSync(join(first.copy.dir, 'a.txt')), 'the part has its copy'); assert.equal(first.copy.into, copy.dir)
    assert.ok(built(), 'the build output was there all the time the copy was read')
    age(copy.dir)
    board.cleanBuildOutput(parent)
    assert.equal(board.toClean.size, 1, 'once the copy is made, cleaning is queued as before')
    await board.buildCleaning
    assert.equal(existsSync(join(copy.dir, 'target-mw')), false, 'and the build output goes')

    // a clean that was already waiting its turn when the part's copy began is held back too
    mkdirSync(join(copy.dir, 'target-mw/debug/deps'), { recursive: true }); writeFileSync(join(copy.dir, 'target-mw/debug/deps/0.o'), ''); age(copy.dir)
    board.cleanBuildOutput(parent)
    release = hold()
    const second = part('T-3')
    assert.equal(board.copyLater(second), true)
    await board.buildCleaning
    assert.ok(built(), 'a clean already queued does nothing once a copy starts reading')
    // that copy is given up instead: cleaning works again all the same
    board.copying.get(second.id).stop.abort(); release()
    await until(() => !board.making.has(second.id), "the part's copy to be given up")
    assert.equal(second.copy, undefined); assert.equal(existsSync(join(crew.stateDir, 'copies', second.id)), false)
    assert.deepEqual(readdirSync(join(crew.stateDir, 'copies')).filter(name => /\.making/.test(name)), [])
    age(copy.dir)
    board.cleanBuildOutput(parent); await board.buildCleaning
    assert.equal(existsSync(join(copy.dir, 'target-mw')), false, 'after an aborted copy the boss is cleaned again')

    // and after a copy that fails
    mkdirSync(join(copy.dir, 'target-mw/debug/deps'), { recursive: true }); writeFileSync(join(copy.dir, 'target-mw/debug/deps/0.o'), ''); age(copy.dir)
    release = hold()
    const third = part('T-4')
    assert.equal(board.copyLater(third), true)
    mkdirSync(join(crew.stateDir, 'copies', third.id)) // something appears where the copy should go, so it cannot be moved into place
    release()
    await until(() => !board.making.has(third.id), "the part's copy to fail")
    assert.equal(third.copy, undefined); assert.equal(board.copying.size, 0)
    age(copy.dir)
    board.cleanBuildOutput(parent); await board.buildCleaning
    assert.equal(existsSync(join(copy.dir, 'target-mw')), false, 'after a failed copy the boss is cleaned again')
    ok("a copy is not cleaned while a part's copy is being made from it, and is cleaned again once that ends")
  } finally {
    board.stop(); crew.stopAll(); await quiet(crew)
    if (before === undefined) delete process.env.COLLECTIVE_BIG_REPO_BYTES; else process.env.COLLECTIVE_BIG_REPO_BYTES = before
    rmSync(repo, { recursive: true, force: true })
  }
}

{ // ---- one huge folder yields too, stops when told, and never follows a folder swapped for a link during a pause
  const { repo } = makeRepo()
  const root = mkdtempSync(join(tmpdir(), 'huge-'))
  const [{ dir }] = builtCopies(repo, root, 1, 20000)
  const deps = join(dir, 'target-mw/debug/deps')
  let asked = 0
  await cleanBuildOutput(dir, () => { asked++; return false })
  assert.equal(asked, 1, 'it stops at the first no')
  assert.ok(readdirSync(deps).length > 0, 'the rest is left when it is told to stop')

  const outside = join(root, 'outside')
  mkdirSync(outside)
  for (const name of readdirSync(deps)) writeFileSync(join(outside, name), 'mine')
  const kept = readdirSync(outside).length
  age(dir)
  let swapped = false
  await cleanBuildOutput(dir, () => { if (!swapped) { swapped = true; renameSync(deps, join(root, 'moved')); symlinkSync(outside, deps) } return true })
  assert.ok(swapped, 'the removal paused inside the folder')
  assert.equal(readdirSync(outside).length, kept, 'nothing outside the copy is deleted')

  age(dir)
  await cleanBuildOutput(dir)
  assert.equal(existsSync(join(dir, 'target-mw')), false, 'a later pass finishes the job')
  assert.equal(readdirSync(outside).length, kept, 'the link itself goes, not what it points at')
  ok('a huge build folder is removed bit by bit, stops when told, and stays inside the copy')
  rmSync(root, { recursive: true, force: true }); rmSync(repo, { recursive: true, force: true })
}

{ // ---- the disk figures count build trees at any depth, each file in the outermost tree it is in
  const root = mkdtempSync(join(tmpdir(), 'nested-build-')), MB = 1024 * 1024
  const put = (path, size) => { mkdirSync(join(root, path, '..'), { recursive: true }); writeFileSync(join(root, path), Buffer.alloc(size)) }
  put('T-1/pkg/target/debug/a.o', 2 * MB); put('T-1/apps/web/target-mw/b.o', 3 * MB); put('T-1/src/main.rs', MB)
  put('T-2/target/a.o', 2 * MB); put('T-2/target/target-mw/b.o', MB); put('T-2/target-mw/c.o', MB)
  copyUsage(root)
  await until(() => !copyUsage(root).scanning, 'the copies to be measured')
  const sizes = Object.fromEntries(copyUsage(root).copies.map(({ id, totalMb, targetMb, targetMwMb }) => [id, { totalMb, targetMb, targetMwMb }]))
  assert.deepEqual(sizes['T-1'], { totalMb: 6, targetMb: 2, targetMwMb: 3 }, 'nested build trees are in the total and in the build figures')
  assert.deepEqual(sizes['T-2'], { totalMb: 4, targetMb: 3, targetMwMb: 1 }, 'top-level trees count as before, and a tree inside one stays in its count')
  ok('nested and top-level build trees are both counted in the disk figures')
  rmSync(root, { recursive: true, force: true })
}

{ // ---- the ignored files are listed by a git that is not waited for, in the background and when called directly
  const { repo } = makeRepo()
  const { board, crew } = make()
  const [copy, direct] = builtCopies(repo, crew.stateDir, 2, 5)
  for (const { dir } of [copy, direct]) { mkdirSync(join(dir, 'pkg/target/debug'), { recursive: true }); writeFileSync(join(dir, 'pkg/target/debug/a.o'), ''); writeFileSync(join(dir, 'build.log'), 'ignored, not build output'); age(dir); utimesSync(join(dir, 'pkg/target/debug/a.o'), new Date(0), new Date(0)); utimesSync(join(dir, 'pkg/target/debug'), new Date(0), new Date(0)); utimesSync(join(dir, 'pkg/target'), new Date(0), new Date(0)) }
  const task = { id: 'T-1', status: 'in_review', thread: [], runs: [], copy }
  board.tasks.set(task.id, task)
  const real = { execFile: childProcess.execFile, execFileSync: childProcess.execFileSync }
  const calls = { waited: [], notWaited: [] }
  const lists = args => Array.isArray(args) && args.includes('ls-files') && args.includes('--ignored')
  childProcess.execFileSync = (file, args, ...rest) => { if (file === 'git') calls.waited.push(args); return real.execFileSync(file, args, ...rest) }
  childProcess.execFile = (file, args, ...rest) => { if (file === 'git') calls.notWaited.push(args); return real.execFile(file, args, ...rest) }
  syncBuiltinESMExports()
  let removed, turns = 0, counting = true
  try {
    board.cleanBuildOutput(task)
    const tick = () => { turns++; if (counting) setImmediate(tick) }
    setImmediate(tick)
    await board.buildCleaning; counting = false
    assert.equal(calls.notWaited.filter(lists).length, 1, 'the background clean lists the ignored files once, through execFile')
    assert.equal(calls.waited.filter(lists).length, 0, 'and never through execFileSync')
    assert.ok(calls.notWaited.find(lists).includes(':(glob)**/target-mw/**'), 'it is the same listing of target and target-mw')
    assert.ok(turns > 1, 'other work had its turn while git listed them')
    calls.waited.length = calls.notWaited.length = 0
    removed = await cleanBuildOutput(direct.dir)
    assert.equal(calls.notWaited.filter(lists).length, 1, 'a direct call lists them the same way')
    assert.equal(calls.waited.filter(lists).length, 0)
  } finally { Object.assign(childProcess, real); syncBuiltinESMExports() }
  for (const { dir } of [copy, direct]) {
    assert.equal(existsSync(join(dir, 'target-mw')), false, 'the ignored target-mw tree is removed')
    assert.equal(existsSync(join(dir, 'pkg/target')), false, 'and a nested ignored target tree')
    assert.equal(readFileSync(join(dir, 'target/keep-tracked.txt'), 'utf8'), 'tracked in target\n', 'a tracked file in target stays')
    assert.ok(existsSync(join(dir, 'build.log')) && existsSync(join(dir, 'a.txt')), 'other ignored files and the source stay')
    assert.equal(execFileSync('git', ['-C', dir, 'status', '--porcelain'], { encoding: 'utf8' }), '', 'nothing tracked was touched')
  }
  assert.equal(removed, 2, 'a direct call still answers with how many it removed: the two whole folders')
  assert.equal(await cleanBuildOutput(direct.dir), 0, 'and with nothing left there is nothing to count')

  // a run that starts in the copy while git is listing it keeps its build output
  mkdirSync(join(direct.dir, 'target-mw')); writeFileSync(join(direct.dir, 'target-mw/a.o'), ''); age(direct.dir)
  let asked = 0
  assert.equal(await cleanBuildOutput(direct.dir, () => { asked++; return false }), 0)
  assert.equal(asked, 1); assert.ok(existsSync(join(direct.dir, 'target-mw/a.o')), 'nothing is removed once the copy is no longer idle')
  board.stop()
  ok('the ignored build output is listed through async execFile, never execFileSync, and is still removed')
  rmSync(repo, { recursive: true, force: true })
}

assert.ok(passed >= 9)
