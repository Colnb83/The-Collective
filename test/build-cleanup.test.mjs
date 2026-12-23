// Ignored target and target-mw build output in idle handed-in/closed task copies is removed without losing source,
// commits, other files, or build output belonging to in-progress/blocked tasks.
// Run with: node test/build-cleanup.test.mjs
import './tidy.mjs'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Crew } from '../lib/crew.js'
import { Board } from '../lib/board.js'
import { makeCopy, sweepIncompleteCopies } from '../lib/workspace.js'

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

  board.collectedAt = 0; board.collect()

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
  task.status = 'blocked'
  board.collectedAt = 0; board.collect()
  assert.ok(existsSync(join(dir, 'target-mw/gate-run/product.log')), 'blocked copy keeps target-mw build output')
  task.status = 'in_progress'
  board.collectedAt = 0; board.collect()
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
  board.collectedAt = 0; board.collect()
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

assert.ok(passed >= 5)
