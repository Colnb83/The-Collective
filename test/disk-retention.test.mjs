// Closed-copy retention on a copies disk under 20% free: aged done work is parked on its branch before removal,
// cancelled and orphan copies use the same threshold, and ample space keeps the existing seven-day holds.
// Run with: node test/disk-retention.test.mjs
import './tidy.mjs'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Crew } from '../lib/crew.js'
import { Board } from '../lib/board.js'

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

assert.ok(passed >= 4)
