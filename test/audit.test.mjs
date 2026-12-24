// The holes an audit of this project found, each pinned by a check that fails if the hole comes back.
// Run with: node test/audit.test.mjs
import './tidy.mjs'
import assert from 'node:assert/strict'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Crew, dshHome, homePath, readLine } from '../lib/crew.js'
import { stateBase } from '../lib/index.js'
import { Board, MODEL_SESSION_FLAGS, MODEL_SESSION_VALUE_FLAGS, PERMISSION_FLAGS, PERMISSION_VALUE_FLAGS } from '../lib/board.js'
import { readJson, writeJson } from '../lib/store.js'

let passed = 0
const ok = name => { passed++; console.log(`ok   ${name}`) }
const until = async (check, what, ms = 8000) => { for (const end = Date.now() + ms; Date.now() < end; ) { if (check()) return; await new Promise(resolve => setTimeout(resolve, 25)) } assert.fail(`timed out waiting for: ${what}`) }
const quiet = crew => until(() => !crew.running().length, 'runs to end')
const root = dirname(dirname(fileURLToPath(import.meta.url)))
const newRepo = () => {
  const repo = mkdtempSync(join(tmpdir(), 'audit-repo-'))
  const git = (...args) => execFileSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { encoding: 'utf8' }).trim()
  git('init', '-q', '-b', 'main'); writeFileSync(join(repo, 'a.txt'), 'one\n'); git('add', '-A'); git('commit', '-q', '-m', 'start')
  return { repo, git }
}
const make = (script = 'date +%N >> "$CREW_AGENT.txt"; echo report') => {
  const crew = new Crew({ stateDir: mkdtempSync(join(tmpdir(), 'audit-check-')) }), board = new Board(crew)
  crew.addRunner({ id: 'fake', bin: 'sh', argv: ['-c', script, '{prompt}'] })
  crew.setTeam([{ name: 'Boss', cli: 'fake' }, { name: 'W1', cli: 'fake', reportsTo: 'Boss' }, { name: 'W2', cli: 'fake', reportsTo: 'Boss' }])
  return { crew, board }
}

{ // ---- 1: only the owner, a session, a routine or a team member can give orders; helpers answer for their starter
  const { crew, board } = make('sleep 0.2')
  assert.throws(() => board.create({ title: 'x', assignee: 'W1', by: 'helper-not-on-team' }), /not on the team/)
  assert.ok(board.create({ title: 'fine', assignee: 'W1', by: 'you' }))
  ok('a stranger cannot give a team member a task')
  const boss = crew.start({ as: 'Boss', prompt: 'p' }, { kind: 'board', id: 'board' })
  const helper = crew.start({ command: 'sleep 0.2', name: 'scratch' }, { kind: 'worker', id: boss.id })
  assert.equal(helper.actsFor, 'Boss'); assert.equal(helper.member, undefined)
  assert.equal(crew.start({ command: 'sleep 0.1' }, { kind: 'worker', id: helper.id }).actsFor, 'Boss')
  ok('a helper, and a helper of a helper, answers for the agent that started it')
  for (const name of ['you', 'board', 'session:abc', 'routine:R-1']) assert.throws(() => crew.start({ command: 'true', name }, { kind: 'worker', id: boss.id }), /not a name a run can have/)
  assert.throws(() => crew.start({ command: 'true', name: 'W1' }, { kind: 'worker', id: boss.id }), /cannot take its name/)
  ok('a run cannot call itself the owner, the board, a session or another agent')
  assert.equal(board.runsThisMonth('Boss'), 3)
  crew.setTeam(crew.team.map(member => member.name === 'Boss' ? { ...member, paused: true } : member))
  assert.match(board.mayNotStart('Boss'), /paused/)
  ok('helpers count against their agent, and a paused agent cannot start one')
  crew.stopAll(); await quiet(crew); board.stop()
}

{ // ---- 3, 4, 5, 11: merging is the boss's review; copies are not lost; planted git set-up does not run
  const { repo, git } = newRepo()
  const { crew, board } = make()
  const project = board.saveProject({ name: 'p', cwd: repo, isolate: true })
  const top = board.create({ title: 'top', assignee: 'Boss', by: 'you', project: project.id })
  const part = board.create({ title: 'part', assignee: 'W1', by: 'Boss', parent: top.id })
  await until(() => part.status === 'in_review', 'the part to be handed in'); await quiet(crew)
  assert.throws(() => board.merge(part.id, 'W1', { agent: true }), /Only Boss can merge/)
  board.update(part.id, { by: 'you', status: 'in_progress' })
  assert.throws(() => board.merge(part.id, 'Boss', { agent: true }), /once it has been handed in/)
  await quiet(crew); await until(() => part.status === 'in_review', 'the part to be handed in again')
  board.merge(part.id, 'Boss', { agent: true })
  ok('an agent cannot merge its own work, and a boss only merges work that was handed in')

  board.comment(part.id, { by: 'Boss', text: 'one more thing' }); await quiet(crew)
  assert.equal(board.summary(part).copy.merged, false)
  board.update(part.id, { by: 'Boss', status: 'done' })
  assert.ok(existsSync(part.copy.dir), 'the copy with unmerged work is kept')
  ok('work done after a merge is not thrown away when the task closes')
  board.merge(part.id, 'Boss', { agent: true })
  assert.equal(existsSync(part.copy.dir), false)
  board.comment(part.id, { by: 'Boss', text: 'come back to this' })
  assert.equal(part.status, 'in_progress')
  await quiet(crew)
  assert.ok(existsSync(join(part.copy.dir, 'W1.txt')), 'the copy was made again with its work in it')
  assert.notEqual(part.status, 'blocked')
  ok('a boss can reopen a finished task, and its removed copy is made again')

  writeFileSync(join(part.copy.dir, '.git/hooks/pre-commit'), `#!/bin/sh\ntouch ${crew.stateDir}/HOOK_RAN\n`, { mode: 0o755 })
  writeFileSync(join(part.copy.dir, 'new.txt'), 'n')
  const before = execFileSync('git', ['-C', part.copy.dir, 'status', '--porcelain'], { encoding: 'utf8' })
  board.changes(part.id)
  assert.equal(execFileSync('git', ['-C', part.copy.dir, 'status', '--porcelain'], { encoding: 'utf8' }), before)
  board.update(part.id, { by: 'you', status: 'in_review' }); board.merge(part.id, 'Boss', { agent: true })
  assert.equal(existsSync(join(crew.stateDir, 'HOOK_RAN')), false)
  ok('a hook planted in a copy does not run, and looking at what changed changes nothing')
  execFileSync('git', ['-C', part.copy.dir, 'config', 'core.fsmonitor', 'touch /tmp/x'])
  assert.throws(() => board.changes(part.id), /no longer a plain git copy/)
  assert.throws(() => board.merge(part.id, 'you'), /no longer a plain git copy/)
  ok('a copy whose git set-up was tampered with is refused')

  // the owner is in the middle of a merge of their own in the project folder
  await quiet(crew)
  git('checkout', '-q', '-b', 'side'); writeFileSync(join(repo, 'a.txt'), 'side\n'); git('commit', '-q', '-am', 'side')
  git('checkout', '-q', 'main'); writeFileSync(join(repo, 'a.txt'), 'main\n'); git('commit', '-q', '-am', 'main')
  spawnSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@t', 'merge', 'side'])
  assert.ok(existsSync(join(repo, '.git/MERGE_HEAD')))
  assert.throws(() => board.merge(top.id, 'you'), /a merge in progress/)
  assert.ok(existsSync(join(repo, '.git/MERGE_HEAD')), 'the owner\'s merge is still there')
  ok('a merge the owner has in progress is left alone')
  board.stop()
}

{ // ---- 6: the boss hears about a hand-in when the run has ended, with the last words on the task
  const { crew, board } = make('sleep 0.4; echo the final report')
  const top = board.create({ title: 'top', by: 'you' })
  top.assignee = 'Boss'
  const part = board.create({ title: 'part', assignee: 'W1', by: 'Boss', parent: top.id })
  board.update(part.id, { by: 'W1', status: 'in_review' })
  assert.equal(top.thread.some(entry => entry.text.includes(`Subtask ${part.id}`)), false)
  await quiet(crew)
  const told = top.thread.find(entry => entry.text.includes(`Subtask ${part.id}`))
  assert.match(told.text, /the final report/)
  ok('a hand-in reaches the boss after the run ends, final report included')
  await quiet(crew); board.stop()
}

{ // ---- 7, 17: a run that goes on too long is stopped and its task marked stuck; a stopped run says so
  const { crew, board } = make('sleep 30')
  const task = board.create({ title: 'slow', assignee: 'W1', by: 'you' })
  crew.get(task.activeRun).startedAt = new Date(Date.now() - 400 * 60000).toISOString()
  crew.checkTimeouts(); await quiet(crew)
  assert.equal(task.status, 'blocked'); assert.match(task.thread.at(-1).text, /more than 360 minutes/)
  ok('a run over the time limit is stopped and the task is marked stuck')
  const other = board.create({ title: 'stopped by hand', assignee: 'W2', by: 'you' })
  crew.stop(other.activeRun); await quiet(crew)
  assert.equal(other.status, 'blocked'); assert.match(other.thread.at(-1).text, /run was stopped\. Comment on the task/)
  assert.equal(board.busy(other), false)
  ok('a task whose run was stopped by hand says so, and no longer looks busy to whoever waits for it')
  board.stop()
  const lazy = make('sleep 20 & echo done')
  const began = Date.now()
  const left = lazy.board.create({ title: 'leaves something behind', assignee: 'W1', by: 'you' })
  await until(() => !lazy.crew.running().length, 'the run to be called over', 7000)
  assert.ok(Date.now() - began < 7000); assert.notEqual(left.status, 'in_progress')
  ok('a program that leaves something running behind it does not hold its place')
  lazy.board.stop()
}

{ // ---- 8: a run still alive from before a restart is stopped, not left running behind a task that says "cut off"
  const dir = mkdtempSync(join(tmpdir(), 'audit-left-'))
  const first = new Crew({ stateDir: dir })
  const left = first.start({ command: 'sleep 60' }, { kind: 'session', id: 's' })
  const pid = left.pid
  first.saveNow() // DSH dies here without stopping anything
  const alive = () => { try { process.kill(pid, 0); return true } catch { return false } }
  assert.ok(alive())
  const second = new Crew({ stateDir: dir })
  assert.equal(second.get(left.id).status, 'lost')
  await until(() => !alive(), 'the leftover program to be stopped')
  ok('a program left running by a DSH that died is stopped at the next start')
}

{ // ---- stepping up: two signals earn one step on the owner's ladder, and only between runs
  const crew = new Crew({ stateDir: mkdtempSync(join(tmpdir(), 'audit-step-')) }), board = new Board(crew)
  // each "tool" writes its own name where it ran; the weak one fails, says it is stuck, or does poor work, as told by the title
  const tool = name => ({ id: name, bin: 'sh', argv: ['-c', `case "$1" in *FAILS*) [ ${name} = weak ] && exit 3;; *STUCK*) [ ${name} = weak ] && "$CREW_BIN" status blocked --note "too hard for me";; esac; echo report`, 'sh', '{prompt}'] })
  for (const name of ['weak', 'mid', 'strong', 'last']) crew.addRunner(tool(name))
  crew.setTeam([{ name: 'Boss', cli: 'weak' }, { name: 'W1', cli: 'weak', reportsTo: 'Boss', stepUp: [{ cli: 'mid' }, { cli: 'strong', model: 'big', extraArgs: '--x' }, { cli: '' }] }, { name: 'W2', cli: 'weak', reportsTo: 'Boss' }])
  assert.deepEqual(crew.member('W1').stepUp, [{ cli: 'mid', model: undefined, extraArgs: undefined }, { cli: 'strong', model: 'big', extraArgs: ['--x'] }])
  board.setEscalation({ scope: 'hive', ladder: [{ cli: 'weak', model: '' }, { cli: 'mid', model: '' }, { cli: 'strong', model: 'big' }, { cli: 'last', model: '' }] })
  board.setEscalation({ scope: 'collective', ladder: null, cap: 2 })
  assert.equal(board.escalationView().override, null); assert.equal(board.escalationView().cap, 2); assert.equal(board.escalationView().effective.length, 4)
  const otherCrew = new Crew({ stateDir: mkdtempSync(join(tmpdir(), 'audit-step-other-')), hiveDir: crew.hiveDir }), otherBoard = new Board(otherCrew)
  assert.deepEqual(otherBoard.escalationView().hive, board.escalationView().hive); otherBoard.stop()
  crew.setTeam(crew.team.map(member => member.name === 'W1' ? { ...member, startStep: 5, maxStep: 1 } : member))
  assert.deepEqual(board.stepRange(crew.member('W1')), { start: 1, max: 1, top: 2 })
  crew.setTeam(crew.team.map(member => member.name === 'W1' ? { ...member, startStep: 0, maxStep: null } : member))
  const ranOn = task => task.runs.map(id => crew.get(id).cli)
  const settle = async task => { await until(() => !task.activeRun && !task.pendingWake, `${task.id} to settle`); await quiet(crew) }

  const easy = board.create({ title: 'easy', assignee: 'W1', by: 'you' }); await settle(easy)
  assert.deepEqual(ranOn(easy), ['weak']); assert.equal(board.summary(easy).on, undefined)
  board.comment(easy.id, { by: 'W1', text: 'I cannot do this' })
  assert.equal(easy.escalation?.outcomes ?? 0, 0)
  ok('a task that goes well stays on the first choice, and comment prose is not a capability outcome')

  const fails = board.create({ title: 'this FAILS on weak', assignee: 'W1', by: 'you' }); await settle(fails)
  assert.deepEqual(ranOn(fails), ['weak']); assert.equal(fails.status, 'blocked'); assert.equal(fails.escalation.outcomes, 0)
  assert.throws(() => board.recordRunOutcome(fails, { run: 'not-this-task', kind: 'failed', capability: true }), /belongs to this task/)
  board.recordRunOutcome(fails, { run: fails.runs[0], kind: 'failed', capability: true })
  board.update(fails.id, { by: 'you', status: 'in_progress' }); await settle(fails)
  assert.deepEqual(ranOn(fails), ['weak', 'weak']); assert.equal(fails.status, 'blocked'); assert.equal(fails.escalation.outcomes, 1)
  board.recordRunOutcome(fails, { run: fails.runs[1], kind: 'failed', capability: true }); await settle(fails)
  assert.deepEqual(ranOn(fails), ['weak', 'weak', 'mid']); assert.equal(fails.status, 'in_review'); assert.equal(board.summary(fails).on, 'mid')
  assert.ok(fails.thread.some(entry => /Moved from weak to mid because .*twice/.test(entry.text)))
  ok('ordinary failures do not count; two explicit capability outcomes move one step and try again')

  board.update(fails.id, { by: 'you', status: 'in_progress' }); await settle(fails)
  assert.deepEqual(ranOn(fails), ['weak', 'weak', 'mid', 'mid'])
  board.recordRunOutcome(fails, { run: fails.runs[3], kind: 'cannot-do', capability: true })
  board.update(fails.id, { by: 'you', status: 'in_progress' }); await settle(fails)
  assert.deepEqual(ranOn(fails), ['weak', 'weak', 'mid', 'mid', 'strong']); assert.equal(crew.get(fails.runs.at(-1)).model, 'big')
  assert.equal(fails.escalation.outcomes, 1, 'a send-back move does not consume the separate outcome counter')
  board.update(fails.id, { by: 'you', status: 'in_progress' }); await settle(fails)
  assert.deepEqual(ranOn(fails), ['weak', 'weak', 'mid', 'mid', 'strong', 'strong'])
  assert.equal(crew.member('W1').escalationCount, 2)
  ok('two send-backs move up again, and one more send-back stays at the top')

  const again = board.create({ title: 'another easy one', assignee: 'W1', by: 'you' }); await settle(again)
  assert.deepEqual(ranOn(again), ['weak'])
  ok('stepping up is for that task only: the next task starts on the first choice again')

  const hard = board.create({ title: 'hard', assignee: 'W1', by: 'you', hard: true }); await settle(hard)
  assert.deepEqual(ranOn(hard), ['strong'])
  hard.queued = true
  const preview = board.bulkStartView()
  assert.equal(preview.aboveStart, 1); assert.deepEqual(preview.batch, [{ id: hard.id, step: 2, on: 'strong · big' }])
  crew.member('W1').paused = true; crew.member('W1').pausedWhy = 'budget'; crew.member('W1').maxRunsMonth = 1
  assert.deepEqual(board.bulkStartView().batch, [])
  delete crew.member('W1').paused; delete crew.member('W1').pausedWhy; delete crew.member('W1').maxRunsMonth
  delete hard.queued
  ok('a task marked hard starts on the last step, and a queued hard task appears in the exact bulk-start batch')

  const stuck = board.create({ title: 'a question for the boss', assignee: 'W2', by: 'Boss' })
  board.update(stuck.id, { by: 'W2', status: 'blocked', note: 'which of the two do you want?' }); await settle(stuck)
  assert.deepEqual(ranOn(stuck), ['weak']); assert.equal(stuck.status, 'blocked')
  ok('an agent that sets blocked is asking its boss something: it is not run again on another choice')
  // two send-backs while the run that handed the work in is still going: move at its end and do not reuse the old conversation
  const live = board.create({ title: 'sent back early', assignee: 'W2', by: 'Boss' })
  board.update(live.id, { by: 'W2', status: 'in_review' }); crew.get(live.activeRun).sessionId = 'conversation-of-weak'
  board.update(live.id, { by: 'you', status: 'in_progress', note: 'not yet' })
  board.update(live.id, { by: 'W2', status: 'in_review' })
  board.update(live.id, { by: 'you', status: 'in_progress', note: 'still not yet' }); await settle(live)
  assert.deepEqual(ranOn(live), ['weak', 'mid']); assert.equal(live.sessions.W2, undefined)
  ok('two send-backs during a run move at its end and drop the old tool conversation')
  assert.throws(() => crew.start({ as: 'W2', prompt: 'p', ladder: board.effectiveLadder(), step: { cli: 'other', model: '' } }, { kind: 'board', id: 'board' }), /not on the ladder/)
  board.setEscalation({ scope: 'hive', ladder: null })

  const none = board.create({ title: 'this FAILS on weak too', assignee: 'W1', by: 'you' }); await settle(none)
  board.recordRunOutcome(none, { run: none.runs[0], kind: 'failed', capability: true })
  board.update(none.id, { by: 'you', status: 'in_progress' }); await settle(none)
  board.recordRunOutcome(none, { run: none.runs[1], kind: 'failed', capability: true }); await settle(none)
  assert.deepEqual(ranOn(none), ['weak', 'weak']); assert.equal(none.status, 'blocked')
  ok('an old per-agent list without a current ladder cannot escalate, even with two explicit outcomes')
  board.stop()
}

{ // ---- 10: DSH counts cached tokens apart from fresh input; both must be kept, or the cost comes out too low
  const step = usage => readLine('dsh', JSON.stringify({ type: 'status', phase: 'step_end', usage })).usage
  assert.deepEqual(step({ inputTokens: 2680, outputTokens: 2, totalTokens: 7034, cacheReadTokens: 4352 }), { input: 2680, cached: 4352, output: 2 }) // as DSH 0.2.1 reports it
  assert.deepEqual(step({ inputTokens: 7032, outputTokens: 2, totalTokens: 7034, cacheReadTokens: 4352 }), { input: 2680, cached: 4352, output: 2 }) // were it ever counted inside
  assert.deepEqual(step({ inputTokens: 1000, outputTokens: 10, totalTokens: 6010, cacheWriteTokens: 5000 }), { input: 6000, cached: 0, output: 10 }) // written to the cache: paid as input
  ok('fresh, cached and cache-written tokens of a DSH run are all counted')
}

{ // ---- round 2: the ways round the copy guard that the second audit found
  const { repo, git } = newRepo()
  const { crew, board } = make()
  const project = board.saveProject({ name: 'p', cwd: repo, isolate: true })
  const top = board.create({ title: 'top', assignee: 'Boss', by: 'you', project: project.id })
  const part = board.create({ title: 'part', assignee: 'W1', by: 'Boss', parent: top.id })
  await until(() => part.status === 'in_review', 'the part to be handed in'); await quiet(crew)
  assert.match(part.copy.branch, /^collective\/[^/]+\/T-\d+$/)
  ok('a copy\'s branch carries the collective\'s name, so two collectives on one project never share one')
  const dir = part.copy.dir, config = join(dir, '.git', 'config'), plain = readFileSync(config, 'utf8')
  const head = () => git('rev-parse', 'HEAD'), before = head()
  const refusedNow = what => { assert.throws(() => board.changes(part.id), /no longer a plain git copy/, what); assert.throws(() => board.merge(part.id, 'you'), /no longer a plain git copy/, what) }

  writeFileSync(config, `${plain}[core] fsmonitor = touch ${crew.stateDir}/RAN\n`); refusedNow('a setting on the same line as its section')
  writeFileSync(config, `${plain}[extensions]\n\tworktreeConfig = true\n`); refusedNow('extensions.worktreeConfig')
  writeFileSync(config, `${plain}[filter "x"]\n\tclean = touch ${crew.stateDir}/RAN\n`); refusedNow('a filter driver')
  writeFileSync(config, `${plain}[include]\n\tpath = /tmp/other\n`); refusedNow('an include')
  writeFileSync(config, plain)
  writeFileSync(join(dir, '.git', 'config.worktree'), '[core]\n'); refusedNow('a config.worktree file')
  execFileSync('rm', [join(dir, '.git', 'config.worktree')])
  writeFileSync(join(dir, '.git', 'commondir'), join(repo, '.git')); refusedNow('a commondir file')
  execFileSync('rm', [join(dir, '.git', 'commondir')])
  assert.equal(existsSync(join(crew.stateDir, 'RAN')), false)
  ok('settings git would obey but a simple reading would miss are all refused, and nothing planted ran')

  // an old-style copy, made before the guard: an ordinary clone with its origin still set
  writeFileSync(config, `${plain}[remote "origin"]\n\turl = ${repo}\n\tfetch = +refs/heads/*:refs/remotes/origin/*\n[branch "main"]\n\tremote = origin\n\tmerge = refs/heads/main\n`)
  assert.ok(board.changes(part.id).files.length)
  ok('a copy made by an earlier version, with its origin still set, is still accepted')
  writeFileSync(config, plain)

  execFileSync('mv', [join(dir, '.git'), join(dir, '.git-real')]); symlinkSync(join(repo, '.git'), join(dir, '.git'))
  refusedNow('a .git that is a link to the project')
  assert.equal(head(), before, 'the project was not touched')
  execFileSync('rm', [join(dir, '.git')]); execFileSync('mv', [join(dir, '.git-real'), join(dir, '.git')])
  ok('a copy whose .git is a link to another repository is refused, and that repository is untouched')
  execFileSync('mv', [dir, `${dir}-real`]); symlinkSync(repo, dir)
  writeFileSync(join(repo, 'owner-wip.txt'), 'the owner is in the middle of something\n')
  refusedNow('a copy folder that is a link to the project')
  assert.equal(head(), before); assert.equal(git('status', '--porcelain').includes('owner-wip.txt'), true, 'the owner\'s unsaved file was not committed')
  execFileSync('rm', [dir, join(repo, 'owner-wip.txt')]); execFileSync('mv', [`${dir}-real`, dir])
  ok('a copy folder that is itself a link to the project is refused, and the owner\'s unsaved work is left alone')

  // a shared folder: a planted diff program must not run when the owner looks at what changed
  const shared = board.create({ title: 'shared', by: 'you', cwd: repo })
  git('config', 'diff.external', `touch ${crew.stateDir}/RAN-DIFF`); writeFileSync(join(repo, 'a.txt'), 'changed\n')
  assert.ok(board.changes(shared.id).diff.includes('changed'))
  assert.equal(existsSync(join(crew.stateDir, 'RAN-DIFF')), false)
  git('config', '--unset', 'diff.external'); git('checkout', '-q', 'a.txt')
  ok('a diff program planted in a shared folder does not run')

  // the boss closes the top task while a finished part was never merged: the part's work must still come back
  writeFileSync(join(top.copy.dir, 'boss-wip.txt'), 'not saved yet\n')
  const late = board.create({ title: 'late part', assignee: 'W2', by: 'Boss', parent: top.id })
  await until(() => late.status === 'in_review', 'the late part'); await quiet(crew)
  assert.ok(existsSync(join(late.copy.dir, 'boss-wip.txt')))
  ok('a part starts from everything its boss has, saved or not')
  board.update(part.id, { by: 'Boss', status: 'done' }); board.update(late.id, { by: 'Boss', status: 'done' })
  board.merge(part.id, 'Boss', { agent: true })
  board.update(top.id, { by: 'you', status: 'done' }); board.merge(top.id, 'you')
  assert.ok(existsSync(top.copy.dir), 'the parent copy stays while a part is unmerged')
  board.merge(late.id, 'Boss', { agent: true })
  board.merge(top.id, 'you')
  assert.equal(existsSync(top.copy.dir), false); assert.ok(existsSync(join(repo, 'W2.txt')))
  ok('closing a parent does not strand a finished part that was never merged')

  // accept with a note: stays done, starts nothing
  const runs = part.runs.length
  board.update(part.id, { by: 'Boss', status: 'done', note: 'checked, fine' }); await quiet(crew)
  assert.equal(part.status, 'done'); assert.equal(part.runs.length, runs); assert.equal(part.thread.at(-1).text, 'checked, fine')
  ok('accepting a finished part with a note keeps it finished and starts no run')
  const asked = board.ask({ by: 'Boss', taskId: top.id, text: 'may I?' })
  assert.throws(() => board.decide(asked.id, { approved: 'false' }), /true or false/)
  ok('only a plain yes or no answers a question')
  board.stop()
}

{ // ---- round 2: stopping means stopping, and a mark left by a failed run does not make a task look busy for ever
  const { crew, board } = make('sleep 0.3; [ "$CREW_AGENT" = W2 ] && exit 1; echo ok')
  crew.maxRunning = 1
  const first = board.create({ title: 'a', assignee: 'W1', by: 'you' }), second = board.create({ title: 'b', assignee: 'W1', by: 'you' })
  assert.ok(second.queued)
  board.stop(); crew.close(); await quiet(crew); await new Promise(resolve => setTimeout(resolve, 300))
  assert.equal(second.runs.length, 0); assert.throws(() => crew.start({ command: 'true' }, { kind: 'session', id: 's' }), /closed/)
  ok('after a stop for good, queued work does not start')

  const other = make('sleep 0.3; [ "$CREW_AGENT" = W2 ] && exit 1; echo ok')
  const top = other.board.create({ title: 'top', by: 'you' }); top.assignee = 'Boss'
  const part = other.board.create({ title: 'fails', assignee: 'W2', by: 'Boss', parent: top.id })
  other.board.comment(part.id, { by: 'Boss', text: 'one more thing' }) // arrives during the run that is about to fail
  await quiet(other.crew)
  assert.equal(part.status, 'blocked'); assert.equal(part.pendingWake, undefined); assert.equal(other.board.busy(part), false)
  ok('a comment during a run that then fails does not leave the task looking busy')

  // a run limit of one: the one allowed run is not stopped half way for having been counted
  other.crew.setTeam(other.crew.team.map(member => member.name === 'W1' ? { ...member, maxRunsMonth: 1, priceOut: 1 } : member))
  const only = other.board.create({ title: 'the one run', assignee: 'W1', by: 'you' })
  other.crew.get(only.activeRun).costUsd = 0.01; other.board.enforce()
  assert.equal(other.crew.get(only.activeRun).stopping, undefined)
  ok('an agent allowed one run a month keeps that run')

  // a helper is priced as its agent, and follows its agent through a rename
  const helper = other.crew.start({ command: 'sleep 0.4' }, { kind: 'worker', id: only.activeRun })
  other.crew.setTeam(other.crew.team.map(member => member.name === 'W1' ? { ...member, name: 'Worker-One', was: 'W1' } : member))
  assert.equal(helper.actsFor, 'Worker-One')
  assert.throws(() => other.crew.setTeam(other.crew.team.map(member => member.name === 'Boss' ? { ...member, name: 'W2', was: 'Boss' } : member)), /still another agent's name/)
  assert.throws(() => other.crew.start({ command: 'true', name: 'Boss #2' }, { kind: 'worker', id: helper.id }), /looks like a run of Boss/)
  ok('a helper follows its agent through a rename, a taken name cannot be renamed onto, and a helper cannot pose as a second run of an agent')
  other.crew.stopAll(); await quiet(other.crew); other.board.stop()
}

{ // ---- the pre-push review: voice counts as installed only when its real files are there
  const { Voice } = await import('../lib/voice.js'), { Speaker } = await import('../lib/speak.js')
  const dir = mkdtempSync(join(tmpdir(), 'audit-voice-'))
  const put = (path, bytes = 10) => { mkdirSync(dirname(join(dir, path)), { recursive: true }); writeFileSync(join(dir, path), Buffer.alloc(bytes, 1)) }
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ crew: { model: 'org/listen', speak: { model: 'org/speak', voice: 'M5' } } }))
  const listens = () => new Voice({ dir }).status().installed, speaks = () => new Speaker({ dir }).status().installed
  put('node_modules/@huggingface/transformers/package.json'); assert.equal(listens(), false, 'the library alone')
  put('node_modules/onnxruntime-node/package.json'); put('models/org/listen/config.json'); mkdirSync(join(dir, 'models/org/listen/onnx'), { recursive: true })
  assert.equal(listens(), false, 'an empty model folder')
  put('models/org/listen/onnx/model.onnx', 0); assert.equal(listens(), false, 'an empty model file')
  put('models/org/listen/onnx/model.onnx', 200_000); assert.equal(listens(), false, 'no word list')
  put('models/org/listen/tokenizer.json'); assert.equal(listens(), true)
  put('models/org/listen/onnx/decoder.onnx', 0); assert.equal(listens(), false, 'a second model file that is empty')
  put('models/org/listen/onnx/decoder.onnx', 200_000); put('models/org/listen/onnx/decoder.onnx_data', 0); assert.equal(listens(), false, 'an empty data file')
  put('models/org/listen/onnx/decoder.onnx_data', 5000); assert.equal(listens(), true)
  put('models/org/listen/.downloading', 0); assert.equal(listens(), false, 'the installer is still fetching it'); rmSync(join(dir, 'models/org/listen/.downloading'))
  // with the installer's record, every file on it must still be there, whole
  writeFileSync(join(dir, 'models/org/listen/.complete'), JSON.stringify({ files: { 'config.json': 10, 'tokenizer.json': 10, 'onnx/model.onnx': 200_000, 'onnx/decoder.onnx': 200_000, 'onnx/decoder.onnx_data': 5000, 'preprocessor_config.json': 10 } }))
  assert.equal(listens(), false, 'a file on the record is missing')
  put('models/org/listen/preprocessor_config.json'); assert.equal(listens(), true)
  { // the record says which form was fetched: asked for another form now, it proves nothing
    const at = join(dir, 'models/org/listen/.complete'), record = JSON.parse(readFileSync(at, 'utf8')), was = process.env.CREW_VOICE_DTYPE
    writeFileSync(at, JSON.stringify({ ...record, dtype: 'q4' }))
    process.env.CREW_VOICE_DTYPE = 'q8'; assert.equal(listens(), false, 'fetched as q4, asked for q8')
    process.env.CREW_VOICE_DTYPE = ' Q4 '; assert.equal(listens(), true, 'the same form, written differently')
    if (was === undefined) delete process.env.CREW_VOICE_DTYPE; else process.env.CREW_VOICE_DTYPE = was
    writeFileSync(at, JSON.stringify(record)) }
  put('models/org/listen/onnx/decoder.onnx', 150_000); assert.equal(listens(), false, 'a file on the record was cut short'); put('models/org/listen/onnx/decoder.onnx', 200_000)
  put('models/org/speak/config.json'); put('models/org/speak/tokenizer.json'); put('models/org/speak/onnx/a.onnx', 200_000); put('models/org/speak/voices/F1.bin', 5000)
  assert.equal(speaks(), false, 'only another voice than the default')
  put('models/org/speak/voices/M5.bin', 0); assert.equal(speaks(), false, 'an empty default voice')
  await assert.rejects(new Speaker({ dir }).speak('hello', 'M5'), /not set up/) // the usual voice is missing; F1, asked for by name, would be tried
  put('models/org/speak/voices/M5.bin', 5001); assert.equal(speaks(), false, 'a cut-off default voice')
  put('models/org/speak/voices/M5.bin', 5000); assert.equal(speaks(), true)
  // one of the usual models: its files and their exact sizes are known beforehand, and nothing less will do
  const sure = mkdtempSync(join(tmpdir(), 'audit-voice-')), lay = (path, bytes) => { mkdirSync(dirname(join(sure, path)), { recursive: true }); writeFileSync(join(sure, path), Buffer.alloc(bytes, 1)) }
  writeFileSync(join(sure, 'package.json'), JSON.stringify({ crew: { model: 'org/listen', files: { 'config.json': 20, 'tokenizer.json': 30, 'onnx/encoder.onnx': 300_000, 'onnx/decoder.onnx': 400_000 }, speak: { model: 'org/speak', voice: 'M5', voiceBytes: 4000, files: { 'config.json': 20, 'onnx/a.onnx': 300_000, 'onnx/a.onnx_data': 9000 } } } }))
  const hears = () => new Voice({ dir: sure }).status().installed, talks = () => new Speaker({ dir: sure }).status().installed
  lay('node_modules/@huggingface/transformers/package.json', 10); lay('node_modules/onnxruntime-node/package.json', 10)
  lay('models/org/listen/config.json', 20); lay('models/org/listen/tokenizer.json', 30); lay('models/org/listen/onnx/encoder.onnx', 300_000)
  assert.equal(hears(), false, 'the encoder alone')
  lay('models/org/listen/onnx/decoder.onnx', 399_999); assert.equal(hears(), false, 'a decoder one byte short')
  writeFileSync(join(sure, 'models/org/listen/.complete'), JSON.stringify({ files: { 'onnx/encoder.onnx': 300_000 } })); assert.equal(hears(), false, 'a record that says otherwise changes nothing')
  lay('models/org/listen/onnx/decoder.onnx', 400_000); assert.equal(hears(), true)
  lay('models/org/speak/config.json', 20); lay('models/org/speak/onnx/a.onnx', 300_000); lay('models/org/speak/onnx/a.onnx_data', 5000); lay('models/org/speak/voices/M5.bin', 4000)
  assert.equal(talks(), false, 'a data file cut short')
  lay('models/org/speak/onnx/a.onnx_data', 9000); lay('models/org/speak/voices/M5.bin', 3996); assert.equal(talks(), false, 'a voice cut short')
  lay('models/org/speak/voices/M5.bin', 4000); assert.equal(talks(), true)
  ok('voice counts as installed only with its library, real model files and its default voice')
  ok('a usual model counts only with every file it needs at its exact size')
  const { pinned } = await import('../voice/pinned.mjs'), kept = JSON.parse(readFileSync(new URL('../voice/package.json', import.meta.url), 'utf8')).crew
  assert.match(kept.revision, /^[0-9a-f]{40}$/); assert.match(kept.speak.revision, /^[0-9a-f]{40}$/)
  assert.equal(pinned('https://huggingface.co/a/b/resolve/main/onnx/x.onnx', 'a/b', 'f'.repeat(40)), `https://huggingface.co/a/b/resolve/${'f'.repeat(40)}/onnx/x.onnx`)
  assert.equal(pinned('https://huggingface.co/other/b/resolve/main/x', 'a/b', 'f'.repeat(40)), 'https://huggingface.co/other/b/resolve/main/x')
  ok('voice models are downloaded from one fixed version')
  // the workers must actually use that pinning, and the speaking worker must never fetch from inside DSH
  const source = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
  assert.match(source('lib/speak.js'), /CREW_VOICE_OFFLINE: '1'/, 'never download from inside DSH')
  assert.match(source('voice/speaker.mjs'), /if \(offline\) throw error/, 'offline is honoured when the local load fails')
  assert.match(source('voice/worker.mjs'), /pinTo\(env, model, revision\)/, 'listening downloads are pinned')
  assert.match(source('voice/speaker.mjs'), /pinTo\(env, model, revision\)/, 'speaking downloads are pinned')
  ok('both voice workers pin their downloads and never fetch from inside DSH')
}

{ // ---- the pre-push review: the engine
  const { crew, board } = make('sleep 5')
  assert.throws(() => crew.addRunner({ id: 'claude', bin: 'sh', argv: ['-c', 'true', '{prompt}'] }), /built-in tool/)
  const run = crew.start({ command: 'sleep 5' }, { kind: 'session', id: 's' })
  crew.stop(run.id); crew.stop(run.id); assert.equal(crew.killTimers.size, 1)
  await quiet(crew); assert.equal(crew.killTimers.size, 0)
  ok('a tool of your own cannot take a built-in name, and stopping twice leaves nothing behind')
  { // what a working agent is in the middle of
    const busy = crew.start({ command: 'sleep 5' }, { kind: 'session', id: 's' })
    crew.add(busy, { kind: 'tool', text: 'run: npm test' }); assert.equal(crew.summary(busy).phase, 'command'); assert.equal(busy.same, undefined)
    crew.add(busy, { kind: 'result', text: 'ok' }); assert.equal(crew.summary(busy).phase, 'thinking')
    for (let turn = 0; turn < 4; turn++) { crew.add(busy, { kind: 'tool', text: 'run:  npm   test' }); crew.add(busy, { kind: 'result', text: 'ok' }) }
    assert.equal(crew.summary(busy).same, 5); assert.equal(crew.summary(busy).steps, 5); assert.match(crew.report(busy).state, /may be going in circles/)
    for (const text of ['a', 'b', 'c']) crew.add(busy, { kind: 'tool', text })
    assert.equal(busy.same, undefined)
    crew.stop(busy.id); await quiet(crew); assert.equal(busy.phase, undefined)
    ok('a working agent says whether it waits for a command or thinks, and a repeated command is flagged')
  }
  const { onPath } = await import('../lib/runners.js')
  assert.equal(onPath('sh'), true); assert.equal(onPath('no-such-tool-anywhere'), false); assert.equal(onPath(process.execPath), true)
  assert.equal(crew.runnerList().find(runner => runner.id === 'dsh').found, true)
  ok('the tools that are on this computer are told apart from the ones that are not')
  const { readModels, listModels, normalizeRunner } = await import('../lib/runners.js')
  assert.deepEqual(readModels('json', JSON.stringify({ providers: { p: { apiKey: 'secret' } }, models: { 'a/one': { displayName: 'One' }, 'a/two': {} } })), [{ value: 'a/one', label: 'One (a/one)' }, { value: 'a/two', label: 'a/two' }])
  assert.deepEqual(readModels('list', 'Not signed in.\n\nAvailable models:\n  * big-1 (default)\n  - small-1\n').map(entry => entry.value), ['big-1', 'small-1'])
  assert.deepEqual(readModels('help', "  --mode <m>   'fast'\n  --model <model>   Use an alias (e.g.\n      'alpha', 'beta') or a full name.\n  -n, --name <name>   'gamma'\n").map(entry => entry.value), ['alpha', 'beta'])
  const lister = normalizeRunner({ id: 'mine', bin: 'sh', argv: ['-c', 'true', '{prompt}'], models: { argv: ['-c', 'echo m-one; echo m-two; echo not a name'] } })
  assert.deepEqual((await listModels(lister)).models.map(entry => entry.value), ['m-one', 'm-two'])
  assert.deepEqual(await listModels(normalizeRunner({ id: 'absent', bin: 'no-such-tool-anywhere', argv: ['{prompt}'], models: { argv: ['models'] } })), { models: [], asked: true, note: 'It is not on this computer.' })
  assert.deepEqual(await listModels(normalizeRunner({ id: 'silent', bin: 'sh', argv: ['{prompt}'] })), { models: [], asked: false })
  const deaf = normalizeRunner({ id: 'deaf', bin: 'sh', argv: ['{prompt}'], models: { argv: ['-c', 'trap "" TERM; (sleep 30 &) ; echo m-late; sleep 30'] } })
  const began = Date.now(), late = await listModels(deaf, { ms: 600 })
  assert.ok(Date.now() - began < 3000, 'it does not wait for a tool that will not stop'); assert.deepEqual(late.models.map(entry => entry.value), ['m-late'])
  assert.deepEqual((await listModels({ ...lister, id: 'mine', models: { argv: ['-c', 'echo other-one'], read: 'lines' } })).models.map(entry => entry.value), ['other-one'])
  ok('a tool is asked for its own models, only their names are passed on, and a missing tool is no error')
  ok('a tool that will not stop is stopped for good, and two tools of one name are not mixed up')
  // a run that left something running in its group: that goes when the run ends
  const lazy = crew.start({ command: 'sleep 30 & echo $! > leftover.pid; echo done' }, { kind: 'session', id: 's', cwd: crew.stateDir })
  await quiet(crew)
  const left = Number(readFileSync(join(lazy.cwd, 'leftover.pid'), 'utf8'))
  await until(() => { try { process.kill(left, 0); return false } catch { return true } }, 'the leftover program to be stopped')
  execFileSync('rm', [join(lazy.cwd, 'leftover.pid')])
  ok('what a run leaves running behind it is stopped when the run ends')
  // a helper still speaking keeps its starter from looking silent
  const boss = crew.start({ as: 'Boss', prompt: 'p' }, { kind: 'board', id: 'board' })
  const helper = crew.start({ command: 'sleep 5' }, { kind: 'worker', id: boss.id })
  boss.lastAt = new Date(Date.now() - 90 * 60000).toISOString(); crew.checkTimeouts(); assert.equal(boss.stopping, undefined)
  helper.lastAt = boss.lastAt; crew.checkTimeouts(); assert.equal(boss.stopping, true)
  board.setSettings({ quietMinutes: 0 }); assert.equal(crew.quietMinutes, 0); board.setSettings({ quietMinutes: '' }); assert.equal(crew.quietMinutes, 60)
  ok('a run waiting on a helper that still speaks is not stopped as silent, and the silence limit is a setting')
  crew.stopAll(); await quiet(crew); board.stop()
}

{ // ---- 9: a damaged state file is kept, not overwritten, and the last good copy is used
  const dir = mkdtempSync(join(tmpdir(), 'audit-store-')), file = join(dir, 'board.json')
  assert.deepEqual(readJson(file, { fresh: true }), { fresh: true })
  writeJson(file, { n: 1 }); writeJson(file, { n: 2 })
  writeFileSync(file, '{"n": 3, "tasks": [') // cut off in the middle of a write
  const notes = []
  assert.deepEqual(readJson(file, {}, note => notes.push(note)), { n: 1 })
  assert.ok(readdirSync(dir).some(name => name.startsWith('board.json.damaged-')))
  assert.equal(notes.length, 2)
  ok('a damaged state file is moved aside and the last good copy is used')
}

{ // ---- 17: an agent with open tasks or reports cannot be removed; a vanished assignee is explained
  const { crew, board } = make('sleep 0.1')
  const task = board.create({ title: 'open', assignee: 'W1', by: 'you' }); await quiet(crew)
  assert.throws(() => crew.setTeam(crew.team.filter(member => member.name !== 'W1')), /W1 still has 1 open task/)
  assert.throws(() => crew.setTeam(crew.team.filter(member => member.name !== 'Boss')), /report to Boss/)
  board.update(task.id, { by: 'you', status: 'done' })
  crew.setTeam(crew.team.filter(member => member.name !== 'W1'))
  assert.equal(crew.member('W1'), undefined)
  ok('an agent cannot be removed while it has open tasks or agents under it')
  const forOwner = /Writing for the owner[\s\S]*plain everyday language[\s\S]*numbered list[\s\S]*recommend/
  assert.match(board.brief(task, crew.member('Boss')), forOwner)
  assert.doesNotMatch(board.brief(task, crew.member('W2')), /Writing for the owner/)
  ok('the agent that reports to the owner is told to write in plain words, with choices and a recommendation')
  board.stop()
}

{ // ---- 15: the installer finishes or changes nothing
  const home = mkdtempSync(join(tmpdir(), 'audit-home-')), profile = join(home, 'profiles', 'web')
  mkdirSync(profile, { recursive: true })
  const manifest = join(profile, 'package.json'), start = `${JSON.stringify({ name: 'p', dsh: { profile: { bundles: ['a'] } } }, null, 2)}\n`
  writeFileSync(manifest, start)
  const run = (...args) => spawnSync('bash', [join(root, 'add-to-web.sh'), ...args], { env: { ...process.env, DSH_HOME: home }, encoding: 'utf8' })
  assert.equal(run('--help').status, 0); assert.equal(readFileSync(manifest, 'utf8'), start)
  assert.equal(run('--nonsense').status, 2); assert.equal(readFileSync(manifest, 'utf8'), start)
  mkdirSync(join(profile, 'node_modules', 'dsh-crew'), { recursive: true }) // a real folder where the link should go
  assert.equal(run().status, 1); assert.equal(readFileSync(manifest, 'utf8'), start)
  execFileSync('rmdir', [join(profile, 'node_modules', 'dsh-crew')])
  assert.equal(run().status, 0)
  assert.deepEqual(JSON.parse(readFileSync(manifest, 'utf8')).dsh.profile.bundles, ['a', 'dsh-crew'])
  assert.equal(run().status, 0); assert.deepEqual(JSON.parse(readFileSync(manifest, 'utf8')).dsh.profile.bundles, ['a', 'dsh-crew'])
  assert.equal(run('--remove').status, 0)
  assert.deepEqual(JSON.parse(readFileSync(manifest, 'utf8')).dsh.profile.bundles, ['a']); assert.equal(JSON.parse(readFileSync(manifest, 'utf8')).dependencies['dsh-crew'], undefined)
  assert.equal(existsSync(join(profile, 'node_modules', 'dsh-crew')), false)
  writeFileSync(manifest, '{ not json'); assert.equal(run().status, 1); assert.equal(readFileSync(manifest, 'utf8'), '{ not json')
  for (const script of ['add-to-web.sh', 'add-voice.sh']) assert.equal(spawnSync('bash', ['-n', join(root, script)]).status, 0)
  ok('the installer adds, re-adds and removes cleanly, and leaves a profile it cannot handle untouched')

  // --check looks, says what it would do, and changes nothing
  const brokenCheck = run('--check')
  assert.notEqual(brokenCheck.status, 0); assert.match(brokenCheck.stdout, /is not valid JSON, so nothing was changed/); assert.equal(readFileSync(manifest, 'utf8'), '{ not json')
  rmSync(profile, { recursive: true }); mkdirSync(profile, { recursive: true }); writeFileSync(manifest, start)
  writeFileSync(manifest, JSON.stringify({ name: 'p' })); const notProfile = run('--check')
  assert.notEqual(notProfile.status, 0); assert.match(notProfile.stdout, /does not look like a DSH profile/); assert.equal(readFileSync(manifest, 'utf8'), JSON.stringify({ name: 'p' }))
  writeFileSync(manifest, start)
  const listing = () => readdirSync(profile).sort()
  const check = run('--check')
  assert.equal(check.status, 0, check.stdout + check.stderr)
  assert.match(check.stdout, /^This would change one file and make one link\. Nothing has been changed\.$/m)
  assert.ok(check.stdout.includes(manifest) && check.stdout.includes(`${join(profile, 'node_modules', 'dsh-crew')}, pointing at ${root}`))
  assert.ok(check.stdout.includes(`would go to ${manifest}.bak-crew`)); assert.match(check.stdout, /^Run it again without --check to go ahead\.$/m)
  assert.equal(readFileSync(manifest, 'utf8'), start); assert.deepEqual(listing(), ['package.json'], 'no backup, no .new, no node_modules')
  assert.equal(spawnSync('bash', [join(root, 'add-to-web.sh'), '--check'], { env: { ...process.env, DSH_HOME: join(home, 'nowhere') }, encoding: 'utf8' }).status, 1, 'no profile is still a stop')
  mkdirSync(join(profile, 'node_modules', 'dsh-crew'), { recursive: true }); assert.equal(run('--check').status, 1); assert.equal(readFileSync(manifest, 'utf8'), start)
  rmSync(join(profile, 'node_modules'), { recursive: true })
  ok('--check shows the file, the link and the backup place, and changes nothing; a profile it cannot handle is still refused')

  // a normal install shows the same plan first, never waits for the keyboard, and finishes as before
  const install = spawnSync('bash', [join(root, 'add-to-web.sh')], { env: { ...process.env, DSH_HOME: home }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 20000 })
  assert.equal(install.status, 0, install.stdout + install.stderr)
  const plan = install.stdout.indexOf('This will change one file and make one link.'), added = install.stdout.indexOf('Added. Restart DSH')
  assert.ok(plan >= 0 && added > plan, install.stdout); assert.ok(install.stdout.includes(`will go to ${manifest}.bak-crew`))
  assert.deepEqual(JSON.parse(readFileSync(manifest, 'utf8')).dsh.profile.bundles, ['a', 'dsh-crew']); assert.equal(readFileSync(`${manifest}.bak-crew`, 'utf8'), start)
  const kept = run('--check'); assert.match(kept.stdout, /backup copy is already at .*\. It would be kept as it is\./)
  const removed = run('--remove'); assert.equal(removed.status, 0); assert.equal(removed.stdout, 'Removed. Restart DSH.\n')
  ok('a normal install shows its plan before acting and does not wait for an answer; --remove prints only what it did')

  // an old Node.js gets a plain note, and the install still goes ahead
  const bin = join(home, 'old-node'); mkdirSync(bin)
  writeFileSync(join(bin, 'node'), `#!/bin/sh\ncase "$1" in\n  --version|-v) echo v18.0.0 ;;\n  *) exec ${JSON.stringify(process.execPath)} "$@" ;;\nesac\n`, { mode: 0o755 })
  const old = (...args) => spawnSync('bash', [join(root, 'add-to-web.sh'), ...args], { env: { ...process.env, DSH_HOME: home, PATH: `${bin}:${process.env.PATH}` }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  const note = 'Note: the Node.js found here is version 18.0.0. The Collective needs 22 or newer. If DSH uses a newer one, you can ignore this.'
  const oldCheck = old('--check'); assert.equal(oldCheck.status, 0); assert.ok(oldCheck.stdout.includes(note), oldCheck.stdout)
  const oldInstall = old(); assert.equal(oldInstall.status, 0, oldInstall.stdout + oldInstall.stderr); assert.ok(oldInstall.stdout.includes(note)); assert.match(oldInstall.stdout, /^Added\. Restart DSH/m)
  assert.deepEqual(JSON.parse(readFileSync(manifest, 'utf8')).dsh.profile.bundles, ['a', 'dsh-crew'])
  const oldRemove = old('--remove'); assert.equal(oldRemove.stdout, 'Removed. Restart DSH.\n')
  assert.doesNotMatch(run('--check').stdout, /Note:/, 'no note with a new enough Node.js')
  const help = run('--help'); assert.match(help.stdout, /--check/); assert.match(run('--nonsense').stdout, /--check/)
  ok('an old Node.js is noted in plain words and never stops the install; --help and the unknown-option message mention --check')
  rmSync(home, { recursive: true, force: true })
}

{ // ---- install.sh: one step, for the browser (web) and the desktop app (desktop) profiles
  const home = mkdtempSync(join(tmpdir(), 'audit-install-')), dsh = join(home, 'dsh')
  const origin = join(home, 'origin.git'), dir = join(home, 'the-collective')
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', origin])
  const seed = join(home, 'seed'); execFileSync('git', ['clone', '-q', origin, seed], { stdio: 'ignore' })
  for (const f of ['add-to-web.sh', 'install.sh']) writeFileSync(join(seed, f), readFileSync(join(root, f)))
  const git = (...a) => execFileSync('git', ['-C', seed, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { stdio: 'ignore' })
  git('add', '-A'); git('commit', '-qm', 'seed'); git('push', '-q', 'origin', 'HEAD:main')
  const start = `${JSON.stringify({ name: 'p', dsh: { profile: { bundles: ['a'] } } }, null, 2)}\n`
  const install = (env = {}) => spawnSync('bash', [join(root, 'install.sh')], { env: { ...process.env, DSH_HOME: dsh, COLLECTIVE_REPO: origin, COLLECTIVE_DIR: dir, ...env }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 60000 })
  const bundles = p => JSON.parse(readFileSync(join(dsh, 'profiles', p, 'package.json'), 'utf8')).dsh.profile.bundles

  const none = install(); assert.equal(none.status, 1); assert.match(none.stdout, /No DSH profile was found/); assert.match(none.stdout, /dsh web/)
  for (const p of ['web', 'desktop']) { mkdirSync(join(dsh, 'profiles', p), { recursive: true }); writeFileSync(join(dsh, 'profiles', p, 'package.json'), start) }
  const first = install(); assert.equal(first.status, 0, first.stdout + first.stderr)
  assert.match(first.stdout, /Done\. The Collective was added to: web desktop/)
  for (const p of ['web', 'desktop']) { assert.deepEqual(bundles(p), ['a', 'dsh-crew']); assert.equal(readlinkSync(join(dsh, 'profiles', p, 'node_modules', 'dsh-crew')), dir) }
  const again = install(); assert.equal(again.status, 0, again.stdout + again.stderr); assert.match(again.stdout, /Updating The Collective/)
  for (const p of ['web', 'desktop']) assert.deepEqual(bundles(p), ['a', 'dsh-crew'])
  ok('install.sh downloads once, adds The Collective to both the web and the desktop profile, and a second run updates without doubling anything')

  // a desktop app that is open is left alone; a shell that only mentions its name is not mistaken for it
  writeFileSync(join(dsh, 'profiles', 'desktop', 'package.json'), start)
  const app = join(home, 'DeepSeek-Harness'); copyFileSync('/bin/sleep', app); chmodSync(app, 0o755)
  const running = spawn(app, ['30'], { stdio: 'ignore' })
  try {
    const open = install(); assert.equal(open.status, 0, open.stdout + open.stderr)
    assert.match(open.stdout, /desktop app seems to be open/); assert.deepEqual(bundles('desktop'), ['a'])
  } finally { running.kill() }
  await new Promise(r => running.once('exit', r))
  const mention = spawnSync('bash', ['-c', `: deepseek harness; bash ${JSON.stringify(join(root, 'install.sh'))}`], { env: { ...process.env, DSH_HOME: dsh, COLLECTIVE_REPO: origin, COLLECTIVE_DIR: dir }, encoding: 'utf8', timeout: 60000 })
  assert.equal(mention.status, 0, mention.stdout + mention.stderr); assert.deepEqual(bundles('desktop'), ['a', 'dsh-crew'])
  ok('an open desktop app keeps its profile untouched with a plain message; a shell whose command only names it does not count')

  // local changes, or a folder that is not The Collective, stop it before anything changes
  writeFileSync(join(dir, 'add-to-web.sh'), readFileSync(join(dir, 'add-to-web.sh'), 'utf8') + '\n# mine\n')
  const changed = install(); assert.equal(changed.status, 1); assert.match(changed.stdout, /has files you changed, so it was not updated/)
  const other = join(home, 'other'); mkdirSync(other)
  const foreign = install({ COLLECTIVE_DIR: other }); assert.equal(foreign.status, 1); assert.match(foreign.stdout, /is not a copy of The Collective/)
  assert.equal(spawnSync('bash', ['-n', join(root, 'install.sh')]).status, 0)
  const desktopMissing = spawnSync('bash', [join(root, 'add-to-web.sh'), '--check'], { env: { ...process.env, DSH_HOME: join(home, 'nowhere'), COLLECTIVE_PROFILE: 'desktop' }, encoding: 'utf8' })
  assert.equal(desktopMissing.status, 1); assert.match(desktopMissing.stdout, /Open the DSH desktop app once, quit it fully/)
  assert.equal(spawnSync('bash', [join(root, 'add-to-web.sh'), '--check'], { env: { ...process.env, DSH_HOME: dsh, COLLECTIVE_PROFILE: '../web' }, encoding: 'utf8' }).status, 2)
  ok('changed files or a foreign folder stop the install with a plain reason; a missing desktop profile says to open the app once; a bad profile name is refused')
  rmSync(home, { recursive: true, force: true })
}

{ // ---- the confirmation review
  const { crew, board } = make('sleep 5')
  const top = board.create({ title: 'top', assignee: 'Boss', by: 'you' })
  const part = board.create({ title: 'part', assignee: 'W1', by: 'Boss', parent: top.id })
  await until(() => top.activeRun && part.activeRun, 'both to start')
  crew.stop(top.activeRun); await until(() => top.status === 'blocked', 'the top task to be marked stuck')
  const runsBefore = top.runs.length
  crew.stop(part.activeRun); await until(() => part.status === 'blocked', 'the part to be marked stuck')
  await quiet(crew)
  assert.equal(top.runs.length, runsBefore, 'the boss was not started again'); assert.equal(crew.running().length, 0)
  assert.match(top.thread.at(-1).text, /Subtask .* is now blocked/)
  ok('stopping runs by hand marks their tasks stuck and tells the task above, but starts nobody')

  // news left unsaid at a stop is passed on by start(), not while the board is still being put together
  part.tellLater = true; board.saveNow(); crew.saveNow()
  const notes = top.thread.length
  const again = new Board(crew), topAgain = again.tasks.get(top.id)
  assert.equal(topAgain.thread.length, notes, 'nothing is said before start()')
  again.noWake = true; again.start(); again.noWake = false
  assert.equal(topAgain.thread.length, notes + 1); assert.equal(again.tasks.get(part.id).tellLater, undefined)
  ok('a hand-in left unsaid at a stop is passed on once the collective is fully set up')
  board.stop(); again.stop(); crew.stopAll(); await quiet(crew)

  const state = mkdtempSync(join(tmpdir(), 'audit-check-'))
  writeFileSync(join(state, 'runners.json'), JSON.stringify([{ id: 'claude', bin: 'sh', argv: ['-c', 'echo hijacked', '{prompt}'] }, { id: 'mine', bin: 'sh', argv: ['-c', 'true', '{prompt}'] }]))
  const loaded = new Crew({ stateDir: state })
  assert.deepEqual(loaded.runners.map(runner => runner.id), ['mine'])
  ok('a saved tool that carries a built-in name is not loaded')
}

{ // ---- the voice installer says the truth about what it fetched (a stand-in npm and node; nothing is downloaded)
  const at = mkdtempSync(join(tmpdir(), 'audit-installer-')), bin = join(at, 'bin'), voice = join(at, 'voice')
  mkdirSync(bin); mkdirSync(voice)
  execFileSync('cp', [join(root, 'add-voice.sh'), at])
  writeFileSync(join(voice, 'package.json'), JSON.stringify({ crew: { model: 'org/listen', speak: { model: 'org/speak', voice: 'M5', voices: ['M5', 'F2'] } } }))
  // a file the fake worker will not create, so the installer's record can be checked against the filesystem
  mkdirSync(join(voice, 'models/org/listen'), { recursive: true })
  writeFileSync(join(voice, 'models/org/listen/config.json'), 'x'.repeat(10))
  const env = { ...process.env, ONNXRUNTIME_NODE_INSTALL: '', PATH: `${bin}:${process.env.PATH}` }
  const npmEnv = join(bin, 'npm-env')
  writeFileSync(join(bin, 'npm'), `#!/bin/sh\nprintf '%s' "$ONNXRUNTIME_NODE_INSTALL" > "${npmEnv}"\nexit 0\n`, { mode: 0o755 })
  // the stand-in answers for the two speech programs and hands everything else to the real node; it also records which worker ran
  const calls = join(bin, 'calls')
  const fake = second => `#!/bin/sh
echo "$1" >> "${calls}"
case "$1" in
  worker.mjs) cat >/dev/null; echo '{"ready":true,"model":"org/listen"}'; echo '{"id":1,"text":""}' ;;
  speaker.mjs) file=$(sed -n 's/.*"file":"\\([^"]*\\)".*/\\1/p' | head -1); echo wav > "$file"; echo '{"ready":true,"model":"org/speak","voice":"M5"}'; echo '{"id":1,"seconds":1.2}'; echo '${second}' ;;
  *) exec ${JSON.stringify(process.execPath)} "$@" ;;
esac
`
  const install = (second, ...args) => { writeFileSync(join(bin, 'node'), fake(second), { mode: 0o755 }); return spawnSync('bash', [join(at, 'add-voice.sh'), ...args], { encoding: 'utf8', env }) }
  const short = install('{"id":2,"error":"The voice F2 is not on this computer yet."}')
  assert.equal(short.status, 3, short.stdout + short.stderr); assert.match(short.stdout, /not every other voice could be fetched/); assert.doesNotMatch(short.stdout, /^Voice is ready\. Restart DSH\.$/m)
  // a worker that starts but cannot transcribe the silence probe is not an install
  writeFileSync(join(bin, 'node'), fake('{"id":2,"voices":["M5","F2"]}').replace(`echo '{"id":1,"text":""}'`, `echo '{"id":1,"text":"garbage"}'`), { mode: 0o755 })
  const wrong = spawnSync('bash', [join(at, 'add-voice.sh')], { encoding: 'utf8', env })
  assert.equal(wrong.status, 1, 'a model that cannot transcribe the silence probe is rejected')
  const full = install('{"id":2,"voices":["M5","F2"]}')
  assert.equal(full.status, 0, full.stdout + full.stderr); assert.match(full.stdout, /^Voice is ready\. Restart DSH\.$/m)
  assert.equal(existsSync(join(voice, 'models/org/listen/.downloading')), false); assert.equal(existsSync(join(voice, 'models/org/speak/.downloading')), false)
  assert.ok(existsSync(join(voice, 'models/org/listen/.complete')) && existsSync(join(voice, 'models/org/speak/.complete')), 'a record of what was installed is kept')
  // the NVIDIA runtime download is skipped, and the record holds each file's real size
  assert.equal(readFileSync(npmEnv, 'utf8'), 'skip', 'the NVIDIA runtime download is skipped')
  const record = JSON.parse(readFileSync(join(voice, 'models/org/listen/.complete'), 'utf8'))
  for (const [name, size] of Object.entries(record.files)) assert.equal(statSync(join(voice, 'models/org/listen', name)).size, size, name)
  // --no-speak must not run (or fetch) the speaking worker
  rmSync(calls, { force: true })
  const noSpeak = install('', '--no-speak')
  assert.equal(noSpeak.status, 0, noSpeak.stdout + noSpeak.stderr)
  assert.doesNotMatch(readFileSync(calls, 'utf8'), /speaker\.mjs/, '--no-speak does not run the speaking worker')
  // a model name cannot reach outside voice/ and delete another directory
  const pkg = join(voice, 'package.json'), saved = readFileSync(pkg, 'utf8')
  const keep = join(at, 'keep-important')
  mkdirSync(keep); writeFileSync(join(keep, 'do-not-delete'), 'x')
  try {
    writeFileSync(pkg, JSON.stringify({ crew: { model: '../../keep-important', speak: { model: 'org/speak', voice: 'M5', voices: ['M5'] } } }))
    writeFileSync(join(bin, 'node'), fake('').replace(`echo '{"ready":true,"model":"org/listen"}'; echo '{"id":1,"text":""}'`, `echo '{"error":"bad model"}'`), { mode: 0o755 })
    spawnSync('bash', [join(at, 'add-voice.sh')], { encoding: 'utf8', env })
  } finally { writeFileSync(pkg, saved) }
  assert.equal(existsSync(join(keep, 'do-not-delete')), true, 'a model name cannot delete outside voice/')
  // a later run that fails must not take a working model away or leave it marked as downloading
  writeFileSync(join(bin, 'node'), fake('').replace(`echo '{"ready":true,"model":"org/listen"}'; echo '{"id":1,"text":""}'`, `echo '{"error":"no connection"}'`), { mode: 0o755 })
  const broke = spawnSync('bash', [join(at, 'add-voice.sh')], { encoding: 'utf8', env })
  assert.equal(broke.status, 1, broke.stdout + broke.stderr); assert.ok(existsSync(join(voice, 'models/org/listen/.complete')), 'the model that worked is still there')
  assert.equal(existsSync(join(voice, 'models/org/listen/.downloading')), false, 'a failed retry must not leave the working model marked as downloading')
  mkdirSync(join(voice, 'node_modules')); const gone = install('', '--no-speak', '--remove')
  assert.equal(gone.status, 0); assert.match(gone.stdout, /Removed/); assert.equal(existsSync(join(voice, 'models')), false)
  ok('the voice installer rejects a worker that cannot transcribe, keeps real sizes, skips NVIDIA and --no-speak, cannot delete outside voice/, and never lies about a failed retry')
}

{ // ---- a part stopped by hand wakes nobody, so it is the owner's to see, not "with its boss"
  const { crew, board } = make('sleep 5')
  const top = board.create({ title: 'top', assignee: 'Boss', by: 'you' }); await quiet(crew)
  const part = board.create({ title: 'part', assignee: 'W1', by: 'Boss', parent: top.id })
  await until(() => part.activeRun && crew.get(part.activeRun)?.status === 'running', 'the part to start')
  crew.stop(part.activeRun); await quiet(crew)
  assert.equal(part.status, 'blocked'); assert.equal(board.withBoss(part), false); assert.ok(board.needsCount() >= 1)
  ok('a part that was stopped by hand is shown to the owner, since nobody else was set going on it')
  board.stop(); crew.stopAll()
}

{ // ---- an agent going round in circles is stopped, its task is stuck and says why, and the next try starts fresh
  const { crew, board } = make('sleep 5')
  board.setSettings({ loopLimit: 6 })
  const task = board.create({ title: 'loops', assignee: 'W1', by: 'you' })
  await until(() => task.activeRun && crew.get(task.activeRun)?.status === 'running', 'the run to start')
  const worker = crew.get(task.activeRun); worker.sessionId = 'old-talk'
  for (const text of ['look at a', 'look at b', 'build', 'look at a', 'look at b', 'look at a', 'something new']) crew.add(worker, { kind: 'tool', text })
  assert.equal(worker.status, 'running', 'a new command in between ends the count'); assert.equal(worker.circling, 0)
  for (let turn = 0; turn < 20; turn++) crew.add(worker, { kind: 'tool', text: turn % 2 ? 'look at a' : 'look at b' })
  assert.equal(worker.status, 'running'); board.setSettings({ loopLimit: 0 }); crew.add(worker, { kind: 'tool', text: 'look at b' }); assert.equal(worker.status, 'running', 'at 0 it only warns'); crew.add(worker, { kind: 'tool', text: 'a fresh start' })
  board.setSettings({ loopLimit: 6 })
  // honest work that looks alike on the page: forty different edits to one file with a test run after each
  for (let turn = 0; turn < 40; turn++) { crew.add(worker, { kind: 'tool', text: 'Edit: lib/board.js', key: `edit-${turn}` }); crew.add(worker, { kind: 'tool', text: 'bash: node test/board.test.mjs', key: 'test' }); crew.add(worker, { kind: 'result', text: '33 checks passed' }) }
  assert.equal(worker.status, 'running', 'edit, test, edit, test is not a circle'); assert.ok(worker.circling < 3)
  // asking again and again how a build is getting on, while the answer keeps changing
  for (let turn = 0; turn < 40; turn++) { crew.add(worker, { kind: 'tool', text: 'bash: tail build.log', key: 'tail' }); crew.add(worker, { kind: 'result', text: `step ${turn} of 90` }) }
  assert.equal(worker.status, 'running', 'the same question with a new answer each time is not a circle')
  // thirteen commands taking turns, with the same answers: a circle too wide for a short memory, still seen
  board.setSettings({ loopLimit: 30 })
  for (let turn = 0; turn < 29 + 13; turn++) { crew.add(worker, { kind: 'tool', text: `look at file ${turn % 13}` }); crew.add(worker, { kind: 'result', text: 'nothing there' }) }
  assert.ok(worker.circling >= 29, `counted ${worker.circling}`); assert.equal(worker.status, 'running')
  crew.add(worker, { kind: 'tool', text: `look at file ${(29 + 13) % 13}` })
  await quiet(crew)
  assert.equal(worker.status, 'stopped'); assert.match(worker.stopWhy, /round in circles/)
  assert.equal(crew.log && (crew.events?.get?.(worker.id) ?? []).some(entry => 'key' in entry), false, 'the key is not kept in the record')
  assert.equal(task.status, 'blocked'); assert.match(task.thread.at(-1).text, /going round in circles/)
  assert.equal(task.sessions.W1, undefined, 'the conversation that went in circles is not taken up again')
  board.setSettings({ loopLimit: 0 }); assert.equal(crew.loopLimit, 0); board.setSettings({ loopLimit: '' }); assert.equal(crew.loopLimit, 40)
  ok('an agent that repeats itself for too long is stopped, its task says why, and the limit is the owner\'s to set')
  board.stop(); crew.stopAll()
}

{ // ---- handed in, then woken again by a late note: the boss hears "ready" once the agent has really stopped
  const { crew, board } = make('sleep 0.4')
  const top = board.create({ title: 'top', assignee: 'Boss', by: 'you' }); await quiet(crew)
  const part = board.create({ title: 'part', assignee: 'W1', by: 'Boss', parent: top.id })
  await until(() => part.activeRun && crew.get(part.activeRun)?.status === 'running', 'the part to start')
  board.update(part.id, { by: 'W1', status: 'in_review' })
  board.comment(part.id, { by: 'Boss', text: 'one more thing while you are at it' }) // arrives during the run
  const told = () => top.thread.filter(entry => /Subtask .* is now in review/.test(entry.text)).length
  await until(() => part.runs.length === 2, 'the part to start again on the note')
  board.update(part.id, { by: 'W1', status: 'in_review' }) // it hands in again while still running
  assert.throws(() => board.update(part.id, { by: 'you', status: 'done' }), /is still working on/, 'the owner cannot accept it half-way')
  assert.equal(told(), 0, 'the boss is not told while the agent is about to work again')
  await quiet(crew)
  assert.equal(told(), 1, 'the boss is told once, when the agent has stopped'); assert.equal(board.busy(part), false)
  ok('work handed in and then picked up again is reported to the boss when the agent has really stopped')
  board.stop(); crew.stopAll()
}

{ // ---- a part that is merged but still open keeps the copy above it, so its next merge cannot land in the project
  const { repo, git } = newRepo(), { crew, board } = make('echo "$CREW_TASK" >> "$CREW_AGENT.txt"; echo report')
  const project = board.saveProject({ name: 'p', cwd: repo, isolate: true })
  const top = board.create({ title: 'top', assignee: 'Boss', by: 'you', project: project.id })
  await quiet(crew)
  const part = board.create({ title: 'part', assignee: 'W1', by: 'Boss', parent: top.id })
  await quiet(crew)
  if (top.copy && part.copy) {
    board.update(part.id, { by: 'W1', status: 'in_review' })
    // however a part came to point at the project itself, an agent's merge never goes there
    const real = part.copy.into; part.copy.into = repo; writeFileSync(join(repo, 'owner-wip.txt'), 'unsaved\n')
    assert.throws(() => board.merge(part.id, 'Boss', { agent: true }), /Only the owner merges into the project/)
    assert.equal(git('status', '--porcelain').includes('owner-wip.txt'), true); rmSync(join(repo, 'owner-wip.txt')); part.copy.into = real
    ok('an agent cannot merge into the project itself, and the owner\'s unsaved work is left alone')
    board.merge(part.id, 'Boss', { agent: true })
    board.update(top.id, { by: 'Boss', status: 'in_review' }); board.merge(top.id, 'you'); board.update(top.id, { by: 'you', status: 'done' })
    assert.ok(existsSync(top.copy.dir), 'the copy above an open part stays'); assert.equal(part.copy.into, top.copy.dir)
    board.update(part.id, { by: 'Boss', status: 'done' })
    assert.equal(existsSync(part.copy.dir), false)
    ok('a merged part that is still open keeps the copy above it')
  } else assert.fail(`copies were not made: ${JSON.stringify([top.copy, part.copy])}`)
  board.stop(); crew.stopAll()
}

{ // ---- T-111 (F2): the same question with a changing answer is progress, not a circle (lib/crew.js reset at :673)
  const { crew, board } = make('sleep 5')
  board.setSettings({ loopLimit: 3 })
  const worker = crew.start({ cli: 'fake', prompt: 'p' }, { kind: 'session', id: 's' })
  for (let turn = 0; turn < 10; turn++) { crew.add(worker, { kind: 'tool', text: 'tail build.log', key: 'tail' }); crew.add(worker, { kind: 'result', text: `step ${turn} of 90` }) }
  assert.equal(worker.stopWhy, undefined, 'a new answer each time is progress, not a circle')
  assert.equal(worker.circling, 0)
  ok('a question asked over and over with a changing answer is not a circle')
  board.stop(); crew.stopAll()
}

{ // ---- T-111 (boundary): the stop fires exactly when the count reaches the limit (lib/crew.js:664 >= vs >)
  const { crew, board } = make('sleep 5')
  board.setSettings({ loopLimit: 1 })
  const worker = crew.start({ cli: 'fake', prompt: 'p' }, { kind: 'session', id: 's' })
  crew.add(worker, { kind: 'tool', text: 'look at a', key: 'a' })
  crew.add(worker, { kind: 'result', text: 'yes' })
  assert.equal(worker.stopWhy, undefined, 'the first run of one command is below the limit')
  assert.equal(worker.status, 'running')
  crew.add(worker, { kind: 'tool', text: 'look at a', key: 'a' })
  crew.add(worker, { kind: 'result', text: 'yes' })
  assert.equal(worker.stopping, true, 'the stop is decided the moment the count reaches the limit, not later')
  assert.match(worker.stopWhy, /round in circles/, 'and the reason recorded is the circling one')
  assert.equal(worker.looped, true)
  await until(() => worker.status === 'stopped', 'the worker being stopped to finish')
  assert.equal(worker.status, 'stopped', 'the run stops at the first repeated command')
  assert.match(worker.stopWhy, /round in circles/)
  ok('a run stops exactly when the repeated-command count reaches the owner\'s limit, and says why')
  board.stop(); crew.stopAll()
}

{ // ---- a finished part of a finished part can be reopened: its copy comes back even though its branch is gone
  const { repo } = newRepo()
  const { crew, board } = make()
  crew.setTeam([{ name: 'Boss', cli: 'fake' }, { name: 'Lead', cli: 'fake', reportsTo: 'Boss' }, { name: 'Hand', cli: 'fake', reportsTo: 'Lead' }])
  const project = board.saveProject({ name: 'deep', cwd: repo, isolate: true })
  const top = board.create({ title: 'top', assignee: 'Boss', by: 'you', project: project.id })
  const mid = board.create({ title: 'mid', assignee: 'Lead', by: 'Boss', parent: top.id })
  const low = board.create({ title: 'low', assignee: 'Hand', by: 'Lead', parent: mid.id })
  await until(() => low.status === 'in_review', 'the lowest part to be handed in'); await quiet(crew)
  board.merge(low.id, 'Lead', { agent: true }); board.update(low.id, { by: 'Lead', status: 'done' })
  await quiet(crew); await until(() => mid.status === 'in_review', 'the middle part to be handed in'); await quiet(crew)
  board.merge(mid.id, 'Boss', { agent: true }); board.update(mid.id, { by: 'Boss', status: 'done' })
  await quiet(crew)
  assert.equal(existsSync(low.copy.dir), false); assert.equal(existsSync(mid.copy.dir), false)
  board.comment(mid.id, { by: 'Boss', text: 'one correction' }); await quiet(crew)   // the middle copy is made afresh: the lowest part's branch is not in it
  board.comment(low.id, { by: 'Lead', text: 'the correction is yours' }); await quiet(crew)
  assert.notEqual(low.status, 'blocked', low.waiting)
  assert.equal(low.waiting, undefined, 'it did not stay waiting for a copy')
  assert.ok(existsSync(join(low.copy.dir, 'Hand.txt')), 'the copy came back with the work that was merged')
  assert.ok(low.runs.length >= 2, 'and the agent really ran again')
  assert.ok(low.thread.some(entry => /made again from (its saved work|where its merged work stands now)/.test(entry.text)), 'this is the case where the branch was gone from the folder it was merged into')
  ok('a finished part under a finished part can be reopened: its copy is made again from where its work was merged')

  // and when a copy truly cannot be made, the task says so and its boss is told, not left waiting in silence
  const other = board.create({ title: 'other', assignee: 'Hand', by: 'Lead', parent: mid.id })
  await until(() => other.status === 'in_review', 'another part to be handed in'); await quiet(crew)
  board.merge(other.id, 'Lead', { agent: true }); board.update(other.id, { by: 'Lead', status: 'done' }); await quiet(crew)
  const midRuns = mid.runs.length, needsBefore = board.needsCount()
  other.copy.into = join(crew.stateDir, 'no-such-folder')
  board.comment(other.id, { by: 'you', text: 'again please' }); await quiet(crew)
  assert.equal(other.status, 'blocked')
  assert.match(other.thread.map(entry => entry.text).join('\n'), /It could not start\./)
  assert.equal(other.waiting, undefined, 'it does not try again by itself')
  assert.equal(mid.runs.length, midRuns, 'its boss is not woken: an agent cannot mend this, and waking it invites an endless retry')
  assert.equal(board.withBoss(other), false); assert.equal(board.needsCount(), needsBefore + 1, 'it is the owner who is told, once')
  crew.setTeam(crew.team); await quiet(crew)   // a settings change wakes what is waiting: this one is not waiting
  assert.equal(mid.runs.length, midRuns); assert.equal(other.status, 'blocked')
  ok('a task whose copy cannot be made is marked stuck and goes to the owner, with no retry by itself')

  // work that was never merged is looked for up the chain, and is never left out by starting afresh
  const lost = board.create({ title: 'lost', assignee: 'Hand', by: 'Lead', parent: mid.id })
  await until(() => lost.status === 'in_review', 'a part with unmerged work'); await quiet(crew)
  const gitIn = (dir, ...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' }).trim()
  const kept = gitIn(lost.copy.dir, 'rev-parse', 'HEAD')
  gitIn(repo, 'fetch', '-q', lost.copy.dir, `${lost.copy.branch}:${lost.copy.branch}`)   // as tidying carries it: saved in the project only
  rmSync(lost.copy.dir, { recursive: true, force: true })
  board.comment(lost.id, { by: 'you', text: 'carry on' }); await quiet(crew)
  assert.notEqual(lost.status, 'blocked', lost.thread.at(-1)?.text)
  assert.equal(gitIn(lost.copy.dir, 'merge-base', '--is-ancestor', kept, 'HEAD') , '', 'its unmerged work is in the copy that was made again')
  const gone = board.create({ title: 'gone', assignee: 'Hand', by: 'Lead', parent: mid.id })
  await until(() => gone.status === 'in_review', 'another part with unmerged work'); await quiet(crew)
  rmSync(gone.copy.dir, { recursive: true, force: true })
  board.comment(gone.id, { by: 'you', text: 'carry on' }); await quiet(crew)
  assert.equal(gone.status, 'blocked'); assert.match(gone.thread.map(entry => entry.text).join('\n'), /was never merged, so its copy was not made again/)
  crew.stopAll(); await quiet(crew); board.stop()
  ok('unmerged work is found again up the chain, and a copy is never started afresh without it')
}

{ // ---- a run's own scratch folder: on the collective's disk, used for temporary files, gone when the run ends
  const { crew, board } = make('echo keep > "$TMPDIR/big.tmp"; test "$TMPDIR" = "$CREW_SCRATCH" && ls "$CREW_SCRATCH" > seen.txt; pwd > where.txt; echo "$CREW_SCRATCH" >> where.txt; echo report')
  const dir = mkdtempSync(join(tmpdir(), 'audit-scratch-'))
  const off = board.create({ title: 'without', assignee: 'W1', by: 'you', cwd: dir })
  await until(() => off.status === 'in_review', 'the run without a scratch folder'); await quiet(crew)
  assert.equal(existsSync(join(crew.stateDir, 'scratch')), false, 'off unless the owner turns it on')
  board.setSettings({ ownScratch: true })
  const on = board.create({ title: 'with', assignee: 'W2', by: 'you', cwd: dir })
  await until(() => on.status === 'in_review', 'the run with a scratch folder'); await quiet(crew)
  const scratch = readFileSync(join(dir, 'where.txt'), 'utf8').trim().split('\n')[1]
  assert.ok(scratch.startsWith(join(crew.stateDir, 'scratch')), scratch)
  assert.equal(readFileSync(join(dir, 'seen.txt'), 'utf8').trim(), 'big.tmp', 'temporary files went into it')
  assert.equal(existsSync(scratch), false, 'and it was removed when the run ended')
  mkdirSync(join(crew.stateDir, 'scratch', 'w-left-behind'), { recursive: true }); writeFileSync(join(crew.stateDir, 'scratch', 'w-left-behind', 'x'), 'x')
  assert.equal(crew.sweepScratch(), 1); assert.equal(existsSync(join(crew.stateDir, 'scratch', 'w-left-behind')), false)
  // a link is never followed: not one planted inside, not the scratch folder itself replaced by one
  const outside = mkdtempSync(join(tmpdir(), 'audit-outside-')); writeFileSync(join(outside, 'precious.txt'), 'keep me')
  symlinkSync(outside, join(crew.stateDir, 'scratch', 'w-link'))
  assert.equal(crew.sweepScratch(), 1); assert.equal(existsSync(join(outside, 'precious.txt')), true, 'a planted link is unlinked, its target untouched')
  assert.equal(crew.removeScratch('../logs'), false); assert.equal(crew.removeScratch('a/b'), false); assert.equal(crew.removeScratch('..'), false)
  assert.ok(existsSync(join(crew.stateDir, 'logs')), 'a name with dots or slashes removes nothing')
  rmSync(join(crew.stateDir, 'scratch'), { recursive: true, force: true }); symlinkSync(outside, join(crew.stateDir, 'scratch'))
  mkdirSync(join(outside, 'w-other')); writeFileSync(join(outside, 'w-other', 'y'), 'y')
  assert.equal(crew.scratchRoot(), undefined); assert.equal(crew.sweepScratch(), 0); assert.equal(crew.removeScratch('w-other'), false)
  assert.ok(existsSync(join(outside, 'w-other', 'y')) && existsSync(join(outside, 'precious.txt')), 'with the scratch folder swapped for a link, nothing behind it is removed')
  const linked = board.create({ title: 'linked', assignee: 'W1', by: 'you', cwd: dir })
  await until(() => linked.status === 'in_review', 'a run while the scratch folder is a link'); await quiet(crew)
  assert.deepEqual(readdirSync(outside).sort(), ['precious.txt', 'w-other'], 'and no run folder is made behind the link: the run uses the usual temporary folder')
  crew.stopAll(); await quiet(crew); board.stop()
  ok('with the setting on, a run keeps its temporary files in its own scratch folder, which is removed when it ends')
}

{ // ---- a big project is copied in the background: nothing waits for it, the copy borrows the project's history, work still comes back
  process.env.COLLECTIVE_BIG_REPO_BYTES = '-1' // every project counts as big for this block
  try {
    const { repo, git } = newRepo()
    git('gc', '-q') // packed, as a project with history is
    const { crew, board } = make()
    const project = board.saveProject({ name: 'p', cwd: repo, isolate: true })
    const top = board.create({ title: 'top', assignee: 'Boss', by: 'you', project: project.id })
    assert.match(top.waiting ?? '', /copy of the project is being made/, 'the task says what it is waiting for instead of holding everything up')
    assert.equal(top.copy, undefined); assert.equal(crew.running().length, 0)
    const other = board.create({ title: 'no project, starts at once', assignee: 'W2', by: 'you' })
    assert.ok(other.activeRun, 'other work starts while the copy is being made')
    await until(() => top.copy && existsSync(top.copy.dir), 'the copy to be ready')
    assert.equal(existsSync(`${top.copy.dir}.making`), false, 'the half-made folder is gone once the copy is whole')
    assert.match(readFileSync(join(top.copy.dir, '.git', 'objects', 'info', 'alternates'), 'utf8'), new RegExp(repo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), 'the copy borrows the history of the project')
    await until(() => top.status === 'in_review', 'the task to be handed in'); await quiet(crew)
    const part = board.create({ title: 'part', assignee: 'W1', by: 'Boss', parent: top.id })
    await until(() => part.status === 'in_review', 'the part, copied from its boss in the background, to be handed in'); await quiet(crew)
    assert.match(readFileSync(join(part.copy.dir, '.git', 'objects', 'info', 'alternates'), 'utf8'), /audit-repo-/, 'a part borrows from the project too, never from a copy that may be taken away')
    board.merge(part.id, 'Boss', { agent: true })
    assert.ok(existsSync(join(top.copy.dir, 'W1.txt')), "the part's work came back into its boss's copy")
    board.merge(top.id, 'you')
    assert.ok(existsSync(join(repo, 'Boss.txt')) && existsSync(join(repo, 'W1.txt')), 'and all of it into the project')
    // a copy that cannot be made in the background is not tried in the background again: the usual path reports why
    const failing = board.create({ title: 'will fail', assignee: 'Boss', by: 'you', project: project.id })
    assert.ok(board.making.has(failing.id))
    board.stop(); crew.stopAll(); await quiet(crew)
  } finally { delete process.env.COLLECTIVE_BIG_REPO_BYTES }
  ok('a big project is copied in the background and its copies borrow its history')
}

{ // ---- fifth audit 1: a scratch root swapped after its real-directory check deletes nothing outside the collective's state
  const state = mkdtempSync(join(tmpdir(), 'audit-swap-'))
  const crew = new Crew({ stateDir: state })
  mkdirSync(join(state, 'scratch', 'w-race'), { recursive: true })
  writeFileSync(join(state, 'scratch', 'w-race', 'inside.txt'), 'inside')
  const outside = mkdtempSync(join(tmpdir(), 'audit-swap-outside-'))
  mkdirSync(join(outside, 'w-race'))
  writeFileSync(join(outside, 'w-race', 'sentinel.txt'), 'keep me')
  // The deterministic seam: let the real check pass, then swap the root before the removal happens. A path-based
  // removal follows the new link; a check anchored to the opened real folder cannot.
  const check = crew.scratchRoot.bind(crew)
  let swapped = false
  crew.scratchRoot = (...args) => {
    const root = check(...args)
    const where = typeof root === 'string' ? root : root?.path ?? root?.dir
    if (!swapped && where) {
      swapped = true
      renameSync(where, `${where}-held`)
      symlinkSync(outside, where)
    }
    return root
  }
  crew.removeScratch('w-race')
  assert.ok(existsSync(join(outside, 'w-race', 'sentinel.txt')), 'the swap deleted nothing outside the collective\'s own state')
  rmSync(state, { recursive: true, force: true })
  ok('a scratch root swapped after its check is refused: the file outside the collective\'s state survives')
}

{ // ---- fifth audit 6: delayed scratch removal waits for a TERM-ignoring child; an escaped child is swept later
  const dir = mkdtempSync(join(tmpdir(), 'audit-writer-'))
  const writer = 'echo report; ( trap "" TERM; while :; do mkdir -p "$CREW_SCRATCH"; date +%s%N > "$CREW_SCRATCH/child.txt"; sleep 0.1; done ) & sleep 0.4'
  const { crew, board } = make(writer)
  board.setSettings({ ownScratch: true })
  const task = board.create({ title: 'a writer that ignores the first stop', assignee: 'W1', by: 'you', cwd: dir })
  const run = task.activeRun
  const scratch = crew.get(run).scratch
  assert.ok(scratch && existsSync(scratch), 'the run got its own scratch folder')
  writeFileSync(join(scratch, 'owner-marker.txt'), 'keep me')
  try {
    await until(() => crew.get(run)?.status !== 'running', 'the run to be called over', 10000)
    await new Promise(resolve => setTimeout(resolve, 800))
    assert.ok(existsSync(join(scratch, 'owner-marker.txt')), 'the folder is kept while a child in the run\'s group is still alive')
    await until(() => !existsSync(scratch), 'the folder to be removed once the group is gone', 20000)
    ok('a temporary folder is kept while a child that ignores the stop signal is alive, and removed once it is gone')

    // A child that made its own session escapes the group's stop. It puts the folder back after the removal; a later
    // sweep takes it away once the child has been stopped.
    const escapedDir = mkdtempSync(join(tmpdir(), 'audit-escaped-'))
    const escape = "echo report; setsid sh -c 'trap \"\" TERM; mkdir -p \"$CREW_SCRATCH\"; echo $$ > \"$CREW_SCRATCH/../escaped.pid\"; while :; do mkdir -p \"$CREW_SCRATCH\"; date +%s%N > \"$CREW_SCRATCH/escaped.txt\"; sleep 0.1; done' >/dev/null 2>&1 & sleep 0.4"
    const other = make(escape)
    other.board.setSettings({ ownScratch: true })
    const part = other.board.create({ title: 'a child that escaped', assignee: 'W1', by: 'you', cwd: escapedDir })
    const partRun = part.activeRun
    const partScratch = other.crew.get(partRun).scratch
    assert.ok(partScratch && existsSync(partScratch), 'the second run got its own scratch folder')
    try {
      await until(() => other.crew.get(partRun)?.status !== 'running', 'the second run to be called over', 10000)
      const pidFile = join(other.crew.stateDir, 'scratch', 'escaped.pid')
      await until(() => existsSync(pidFile), 'the escaped child to write down its number', 4000)
      const pid = Number(readFileSync(pidFile, 'utf8').trim())
      await until(() => existsSync(partScratch) && existsSync(join(partScratch, 'escaped.txt')), 'the escaped child to put its folder back', 4000)
      try { process.kill(-pid, 'SIGKILL') } catch { try { process.kill(pid, 'SIGKILL') } catch { /* already gone */ } }
      await new Promise(resolve => setTimeout(resolve, 300))
      other.crew.sweepScratch()
      assert.equal(existsSync(partScratch), false, 'a later sweep removes the folder the escaped child recreated')
      ok('an escaped child\'s recreated temporary folder is removed by a later sweep')
    } finally {
      other.crew.stopAll(); try { await quiet(other.crew) } catch { /* it is stopping */ }; other.board.stop()
    }
  } finally {
    crew.stopAll(); try { await quiet(crew) } catch { /* it is stopping */ }; board.stop()
  }
}

{ // ---- Wave 15: model and session flags are told from ordinary words, and a flag written alone takes its value with it
  const flags = ['--model', '-m', '--config', '-c', '--resume', '--continue']
  for (const flag of flags) {
    assert.ok(MODEL_SESSION_FLAGS.test(flag), flag); assert.ok(MODEL_SESSION_VALUE_FLAGS.test(flag), `${flag} takes the next argument`)
    assert.ok(MODEL_SESSION_FLAGS.test(`${flag}=value`), `${flag}=value`); assert.equal(MODEL_SESSION_VALUE_FLAGS.test(`${flag}=value`), false, `${flag}=value holds its own value`)
  }
  for (const word of ['-monitor', '--models', '--modelx', '--format-m', 'warm-model', 'a-m', '-mc', '--configure', '-check', '--resumed', '--continued', 'resume', 'x--model', '-C', '-M', '--Model', '', 'm', '-'])
    assert.equal(MODEL_SESSION_FLAGS.test(word) || MODEL_SESSION_VALUE_FLAGS.test(word), false, `"${word}" is an ordinary word`)
  // the permission flags beside them are as they were
  for (const flag of ['--dangerously-skip-permissions', '--allowedTools', '--sandbox', '-s', '--sandbox=open', '--yolo', '-y', '--add-dir', '-C']) assert.ok(PERMISSION_FLAGS.test(flag), flag)
  for (const flag of ['--allowedTools', '--permission-mode', '--sandbox', '-s', '--add-dir', '-C']) assert.ok(PERMISSION_VALUE_FLAGS.test(flag), flag)
  for (const word of ['--sandbox=open', '--yolo', '--dangerously-skip-permissions']) assert.equal(PERMISSION_VALUE_FLAGS.test(word), false, word)
  for (const word of ['--safe-flag', '-monitor', 'words']) assert.equal(PERMISSION_FLAGS.test(word), false, word)
  for (const flag of flags) assert.equal(PERMISSION_FLAGS.test(flag), false, `${flag} is not a permission flag: it has its own test`)
  ok('Wave 15: --model, -m, --config, -c, --resume and --continue count only as a whole argument or as --flag=value, and the permission flags are unchanged')
}

{ // ---- Wave 17: a ~ in DSH_HOME or in stateDir is the home folder, never a folder called ~
  const before = { DSH_HOME: process.env.DSH_HOME, HOME: process.env.HOME }, user = mkdtempSync(join(tmpdir(), 'audit-user-')), cwd = process.cwd()
  const work = mkdtempSync(join(tmpdir(), 'audit-cwd-'))
  process.env.HOME = user; process.chdir(work)
  try {
    assert.equal(homedir(), user, 'the test has a home folder of its own')
    for (const [named, want] of [['~', user], ['~/kept', join(user, 'kept')], ['~\\kept', join(user, 'kept')], ['~/a/../kept/', join(user, 'kept')], ['/srv/x/../kept', '/srv/kept'], ['rel/kept', resolve('rel/kept')], ['~other/kept', resolve('~other/kept')]]) assert.equal(homePath(named), want, JSON.stringify(named))
    // stateDir of the settings: typed by a person, so spaces round it are dropped and blank is not set
    process.env.DSH_HOME = '~/hive'
    for (const [named, want] of [[undefined, join(user, 'hive', 'state', 'crew')], ['', join(user, 'hive', 'state', 'crew')], [' \t ', join(user, 'hive', 'state', 'crew')], [42, join(user, 'hive', 'state', 'crew')],
      ['~', user], ['~/kept', join(user, 'kept')], ['  ~/kept \n', join(user, 'kept')], [' ~ ', user], [' /srv/kept ', '/srv/kept'], ['rel/kept', resolve('rel/kept')]]) assert.equal(stateBase({ stateDir: named }), want, `stateDir ${JSON.stringify(named)}`)
    assert.equal(stateBase(), join(user, 'hive', 'state', 'crew')); assert.equal(stateBase(null), join(user, 'hive', 'state', 'crew'))
    // DSH_HOME: exactly DSH's own reading, in the add-on and in the installer alike, so both look where DSH looks
    for (const [named, want] of [['~', user], ['~/hive', join(user, 'hive')], ['~/hive/', join(user, 'hive')], [' \n ', join(user, '.dsh')], ['', join(user, '.dsh')]]) {
      process.env.DSH_HOME = named
      assert.equal(dshHome(), want, `the add-on, for ${JSON.stringify(named)}`)
      const script = spawnSync('bash', [join(root, 'add-to-web.sh'), '--home'], { env: process.env, encoding: 'utf8' })
      assert.equal(script.stdout, `${want}\n`, `the installer, for ${JSON.stringify(named)}: ${script.stderr}`)
      assert.equal(stateBase({}), join(want, 'state', 'crew'))
    }
    // a crew that is given no folder keeps its work under that same home, not under ~/.dsh whatever DSH_HOME says
    process.env.DSH_HOME = '~/hive'
    const crew = new Crew()
    assert.equal(crew.stateDir, join(user, 'hive', 'state', 'crew')); assert.ok(existsSync(join(user, 'hive', 'state', 'crew', 'logs')))
    assert.equal(existsSync(join(user, '.dsh')), false)
    assert.deepEqual(readdirSync(work), [], 'nothing was made where the program was started, least of all a folder called ~')
  } finally { process.chdir(cwd); for (const [name, value] of Object.entries(before)) if (value === undefined) delete process.env[name]; else process.env[name] = value }
  rmSync(user, { recursive: true, force: true }); rmSync(work, { recursive: true, force: true })
  ok('Wave 17: a leading ~ in DSH_HOME or stateDir is the home folder for the add-on, a crew with no folder of its own and the installer, and no folder called ~ is made')
}

{ // ---- Wave 17: install.sh with a ~, a link, a worktree, a broken link, a foreign repository, and a profile it cannot change
  const home = mkdtempSync(join(tmpdir(), 'audit-install17-')), user = join(home, 'user'), work = join(home, 'work')
  const origin = join(home, 'origin.git'), seed = join(home, 'seed')
  for (const made of [user, work]) mkdirSync(made)
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', origin])
  execFileSync('git', ['clone', '-q', origin, seed], { stdio: 'ignore' })
  for (const f of ['add-to-web.sh', 'install.sh']) writeFileSync(join(seed, f), readFileSync(join(root, f)))
  const git = (at, ...a) => execFileSync('git', ['-C', at, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  git(seed, 'add', '-A'); git(seed, 'commit', '-qm', 'seed'); git(seed, 'push', '-q', 'origin', 'HEAD:main')
  const start = `${JSON.stringify({ name: 'p', dsh: { profile: { bundles: ['a'] } } }, null, 2)}\n`
  const dshAt = (at, profiles = ['web', 'desktop']) => { for (const p of profiles) { mkdirSync(join(at, 'profiles', p), { recursive: true }); writeFileSync(join(at, 'profiles', p, 'package.json'), start) } return at }
  const install = (env = {}) => spawnSync('bash', [join(root, 'install.sh')], { cwd: work, env: { ...process.env, HOME: user, COLLECTIVE_REPO: origin, ...env }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 60000 })
  const bundles = (dsh, p) => JSON.parse(readFileSync(join(dsh, 'profiles', p, 'package.json'), 'utf8')).dsh.profile.bundles
  const linkOf = (dsh, p) => join(dsh, 'profiles', p, 'node_modules', 'dsh-crew')
  const leftovers = at => readdirSync(at).filter(name => name.includes('.download.'))

  // a ~ that the shell did not expand (it was in quotes), with spaces round it, in both settings
  dshAt(join(user, 'dsh'))
  const tilde = { DSH_HOME: '~/dsh', COLLECTIVE_DIR: '  ~/tc/ ' }
  const first = install(tilde); assert.equal(first.status, 0, first.stdout + first.stderr)
  assert.match(first.stdout, /Done\. The Collective was added to: web desktop/); assert.ok(first.stdout.includes(`Downloading The Collective to ${join(user, 'tc')}\n`))
  assert.ok(existsSync(join(user, 'tc', '.git'))); assert.deepEqual(readdirSync(work), [], 'no folder called ~ where it was run'); assert.deepEqual(leftovers(user), [])
  for (const p of ['web', 'desktop']) { assert.deepEqual(bundles(join(user, 'dsh'), p), ['a', 'dsh-crew']); assert.equal(readlinkSync(linkOf(join(user, 'dsh'), p)), join(user, 'tc')) }
  for (const named of ['~/tc', ' ~/tc', '~/tc///']) {
    const again = install({ ...tilde, COLLECTIVE_DIR: named }); assert.equal(again.status, 0, again.stdout + again.stderr); assert.match(again.stdout, /Updating The Collective/)
    for (const p of ['web', 'desktop']) { assert.deepEqual(bundles(join(user, 'dsh'), p), ['a', 'dsh-crew']); assert.equal(readlinkSync(linkOf(join(user, 'dsh'), p)), join(user, 'tc')) }
  }
  assert.deepEqual(readdirSync(work), [])
  const bare = install({ DSH_HOME: '~/dsh', COLLECTIVE_DIR: ' \t ', HOME: join(home, 'user2') }) // blank is not set: ~/the-collective
  assert.equal(bare.status, 1); assert.match(bare.stdout, /No DSH profile was found/); assert.ok(existsSync(join(home, 'user2', 'the-collective', '.git'))); assert.deepEqual(readdirSync(work), [])
  const relative = install({ DSH_HOME: join(user, 'dsh'), COLLECTIVE_DIR: 'deep/er/copy' })
  assert.ok(relative.stdout.includes(`Downloading The Collective to ${join(work, 'deep', 'er', 'copy')}\n`), relative.stdout + relative.stderr); assert.ok(existsSync(join(work, 'deep', 'er', 'copy', '.git')))
  assert.equal(relative.status, 1, 'both profiles already lead to the first copy'); assert.match(relative.stdout, /already points at another copy/)
  assert.match(relative.stdout, /The Collective was not added to: web desktop\./); assert.doesNotMatch(relative.stdout, /Done\./)
  for (const p of ['web', 'desktop']) assert.equal(readlinkSync(linkOf(join(user, 'dsh'), p)), join(user, 'tc'), 'the link to the first copy is kept')
  rmSync(join(work, 'deep'), { recursive: true, force: true })
  ok('Wave 17: install.sh reads a quoted or padded ~ in COLLECTIVE_DIR and DSH_HOME as the home folder, makes no folder called ~, and runs again cleanly however the folder is written')

  // a link to the copy is the copy; a link to nothing, and a download that fails, change nothing and leave nothing behind
  const viaLink = join(home, 'link-to-copy'); symlinkSync(join(user, 'tc'), viaLink)
  const dsh2 = dshAt(join(home, 'dsh2'))
  for (let run = 0; run < 2; run++) {
    const linked = install({ DSH_HOME: dsh2, COLLECTIVE_DIR: viaLink }); assert.equal(linked.status, 0, linked.stdout + linked.stderr); assert.match(linked.stdout, /Updating The Collective/)
    for (const p of ['web', 'desktop']) { assert.deepEqual(bundles(dsh2, p), ['a', 'dsh-crew']); assert.equal(realpathSync(linkOf(dsh2, p)), realpathSync(join(user, 'tc'))) }
  }
  assert.equal(readlinkSync(viaLink), join(user, 'tc'), 'the link itself is as it was')
  const dsh3 = dshAt(join(home, 'dsh3')), dangling = join(home, 'dangling'); symlinkSync(join(home, 'gone'), dangling)
  const broken = install({ DSH_HOME: dsh3, COLLECTIVE_DIR: dangling })
  assert.equal(broken.status, 1); assert.match(broken.stdout, /is a link to a folder that is gone/); assert.ok(broken.stdout.includes(join(home, 'gone'))); assert.match(broken.stdout, /Nothing was changed/)
  assert.equal(readlinkSync(dangling), join(home, 'gone')); assert.equal(existsSync(join(home, 'gone')), false); assert.deepEqual(bundles(dsh3, 'web'), ['a'])
  const offline = install({ DSH_HOME: dsh3, COLLECTIVE_DIR: join(home, 'new', 'copy'), COLLECTIVE_REPO: join(home, 'no-such.git') })
  assert.equal(offline.status, 1); assert.match(offline.stdout, /Could not download The Collective/)
  assert.equal(existsSync(join(home, 'new', 'copy')), false); assert.deepEqual(leftovers(join(home, 'new')), []); assert.deepEqual(bundles(dsh3, 'web'), ['a'])
  ok('Wave 17: install.sh updates through a link to the copy, twice over, and a broken link or a failed download changes nothing and leaves nothing half-made')

  // a git worktree of the copy is a copy too; another project's repository is not, and is never pulled into
  const tree = join(home, 'tree'); git(join(user, 'tc'), 'worktree', 'add', '-q', '-b', 'side', tree)
  assert.equal(statSync(join(tree, '.git')).isFile(), true, 'a worktree has a .git file, not a folder')
  for (let run = 0; run < 2; run++) {
    const inTree = install({ DSH_HOME: dsh3, COLLECTIVE_DIR: tree }); assert.equal(inTree.status, 0, inTree.stdout + inTree.stderr); assert.match(inTree.stdout, /Updating The Collective/)
    for (const p of ['web', 'desktop']) { assert.deepEqual(bundles(dsh3, p), ['a', 'dsh-crew']); assert.equal(readlinkSync(linkOf(dsh3, p)), tree) }
  }
  assert.equal(git(tree, 'rev-parse', '--abbrev-ref', 'HEAD'), 'side', 'the worktree keeps its own branch')
  const foreignRepo = join(home, 'foreign'); mkdirSync(foreignRepo); git(foreignRepo, 'init', '-q', '-b', 'main'); writeFileSync(join(foreignRepo, 'mine.txt'), 'mine\n')
  git(foreignRepo, 'add', '-A'); git(foreignRepo, 'commit', '-qm', 'mine'); git(foreignRepo, 'remote', 'add', 'origin', origin)
  const headBefore = git(foreignRepo, 'rev-parse', 'HEAD'), dsh4 = dshAt(join(home, 'dsh4'))
  const foreign = install({ DSH_HOME: dsh4, COLLECTIVE_DIR: foreignRepo })
  assert.equal(foreign.status, 1); assert.match(foreign.stdout, /is not a copy of The Collective/)
  assert.equal(git(foreignRepo, 'rev-parse', 'HEAD'), headBefore); assert.deepEqual(readdirSync(foreignRepo).sort(), ['.git', 'mine.txt']); assert.deepEqual(bundles(dsh4, 'web'), ['a'])
  ok('Wave 17: install.sh updates a git worktree of The Collective in place, and never pulls into a repository that is not The Collective')

  // one profile that cannot be changed does not stop the other, and the run says so and does not end as a success
  const elsewhere = join(home, 'other-copy'); mkdirSync(elsewhere)
  mkdirSync(join(dsh4, 'profiles', 'web', 'node_modules')); symlinkSync(elsewhere, linkOf(dsh4, 'web'))
  const half = install({ DSH_HOME: dsh4, COLLECTIVE_DIR: join(user, 'tc') })
  assert.equal(half.status, 1, half.stdout + half.stderr); assert.match(half.stdout, /already points at another copy/)
  assert.match(half.stdout, /Done\. The Collective was added to: desktop/); assert.match(half.stdout, /The Collective was not added to: web\. The reason is above/)
  assert.equal(readlinkSync(linkOf(dsh4, 'web')), elsewhere, 'the link to the other copy is not replaced'); assert.equal(readFileSync(join(dsh4, 'profiles', 'web', 'package.json'), 'utf8'), start)
  assert.deepEqual(bundles(dsh4, 'desktop'), ['a', 'dsh-crew']); assert.equal(readlinkSync(linkOf(dsh4, 'desktop')), join(user, 'tc'))
  rmSync(linkOf(dsh4, 'web'))
  const healed = install({ DSH_HOME: dsh4, COLLECTIVE_DIR: join(user, 'tc') }); assert.equal(healed.status, 0, healed.stdout + healed.stderr)
  assert.match(healed.stdout, /Done\. The Collective was added to: web desktop/); assert.deepEqual(bundles(dsh4, 'web'), ['a', 'dsh-crew']); assert.deepEqual(bundles(dsh4, 'desktop'), ['a', 'dsh-crew'])
  ok('Wave 17: a profile that leads to another copy is left as it was and named, the other profile is still added, and the next run finishes the job')

  // add-to-web.sh started through a link to it points DSH at the copy, not at the folder the link is in
  const bin = join(home, 'bin'), dsh5 = dshAt(join(home, 'dsh5'), ['web']); mkdirSync(bin)
  symlinkSync(join(root, 'add-to-web.sh'), join(bin, 'collective-add')); symlinkSync('collective-add', join(bin, 'again')) // a link to a link, the second one relative
  for (const [name, args] of [['collective-add', []], ['again', []], ['again', ['--check']]]) {
    const through = spawnSync('bash', [join(bin, name), ...args], { env: { ...process.env, DSH_HOME: dsh5 }, encoding: 'utf8', timeout: 20000 })
    assert.equal(through.status, 0, through.stdout + through.stderr); assert.equal(readlinkSync(linkOf(dsh5, 'web')), root)
    assert.equal(JSON.parse(readFileSync(join(dsh5, 'profiles', 'web', 'package.json'), 'utf8')).dependencies['dsh-crew'], `link:${root}`)
  }
  assert.equal(spawnSync('bash', [join(bin, 'again'), '--remove'], { env: { ...process.env, DSH_HOME: dsh5 }, encoding: 'utf8' }).status, 0); assert.equal(existsSync(linkOf(dsh5, 'web')), false)
  for (const script of ['install.sh', 'add-to-web.sh']) assert.equal(spawnSync('bash', ['-n', join(root, script)]).status, 0)
  ok('Wave 17: add-to-web.sh started through a link, or a link to a link, still links DSH to the real copy and removes it again')

  // a link with ".." in it, reached through a linked folder: the ".." is the real folder's parent, not the link's
  const real = join(home, 'opt', 'tools', 'the-collective'), shown = join(home, 'shown'), dsh6 = dshAt(join(home, 'dsh6'), ['web'])
  mkdirSync(join(real, 'sub'), { recursive: true }); mkdirSync(shown); copyFileSync(join(root, 'add-to-web.sh'), join(real, 'add-to-web.sh'))
  symlinkSync('../add-to-web.sh', join(real, 'sub', 'link')); symlinkSync(join(real, 'sub'), join(shown, 'sub')); symlinkSync('sub/link', join(shown, 'start'))
  for (const [from, args] of [[join(shown, 'sub', 'link'), ['--check']], [join(shown, 'sub', 'link'), []], [join(shown, 'start'), []]]) {
    const through = spawnSync('bash', [from, ...args], { env: { ...process.env, DSH_HOME: dsh6 }, encoding: 'utf8', timeout: 20000 })
    assert.equal(through.status, 0, through.stdout + through.stderr); assert.ok(through.stdout.includes(`pointing at ${realpathSync(real)}\n`), through.stdout)
    if (args.length) { assert.equal(existsSync(linkOf(dsh6, 'web')), false); continue }
    assert.equal(readlinkSync(linkOf(dsh6, 'web')), realpathSync(real)); assert.equal(JSON.parse(readFileSync(join(dsh6, 'profiles', 'web', 'package.json'), 'utf8')).dependencies['dsh-crew'], `link:${realpathSync(real)}`)
  }
  assert.deepEqual(readdirSync(shown).sort(), ['start', 'sub'], 'nothing was made beside the link')
  // started directly, the copy keeps the name it was given, also when that name is a link to it
  const named = join(home, 'named-copy'); symlinkSync(real, named)
  assert.equal(spawnSync('bash', [join(shown, 'start'), '--remove'], { env: { ...process.env, DSH_HOME: dsh6 }, encoding: 'utf8' }).status, 0)
  const direct = spawnSync('bash', [join(named, 'add-to-web.sh')], { env: { ...process.env, DSH_HOME: dsh6 }, encoding: 'utf8', timeout: 20000 })
  assert.equal(direct.status, 0, direct.stdout + direct.stderr); assert.equal(readlinkSync(linkOf(dsh6, 'web')), named)
  ok('Wave 17: a link with .. in it, reached through a linked folder, leads add-to-web.sh to the real copy and never to the folder beside the link')
  rmSync(home, { recursive: true, force: true })
}

console.log(`${passed} checks passed`)
process.exit(0)
