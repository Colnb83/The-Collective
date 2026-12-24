// A task's own copy of a project, so agents working at the same time do not overwrite each other. It is a local
// git clone on its own branch: cheap to make, and its work comes back with an ordinary merge. Only for folders
// that are git repositories; anything else is left alone.
import { execFile, execFileSync, spawn } from 'node:child_process'
import { accessSync, constants, existsSync, lstatSync, statSync, mkdirSync, mkdtempSync, promises, readdirSync, realpathSync, renameSync, rmdirSync, rmSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'

const MAX_DIFF = 200_000
const git = (dir, args, options = {}) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 60_000, maxBuffer: 16 * 1024 * 1024, ...options }).trim()
// The same, while everything else carries on: for the tidy in the background, which nobody is waiting for.
const run = (args, options) => new Promise((resolve, reject) => {
  const child = execFile('git', args, { encoding: 'utf8', timeout: 60_000, maxBuffer: 16 * 1024 * 1024, ...options }, (error, stdout, stderr) => {
    if (error) { error.stderr = stderr; reject(error) } else resolve(stdout)
  })
  child.stdin?.end()
})
const gitAsync = async (dir, args, options) => (await run(['-C', dir, ...args], options)).trim()
// A commit needs a name; a machine that never set one still has to be able to save an agent's work.
const AS_AGENT = ['-c', 'user.name=The Collective', '-c', 'user.email=collective@localhost']
// A copy belongs to the agent that works in it, so its git set-up cannot be trusted: a hook or a setting planted there
// would run inside DSH. Every git command in a copy therefore runs with hooks and helpers switched off, and a copy
// whose set-up holds anything beyond the plain basics is refused.
const GUARD = ['-c', 'core.hooksPath=/dev/null', '-c', 'core.fsmonitor=false', '-c', 'core.pager=cat', '-c', 'core.editor=true', '-c', 'protocol.ext.allow=never']
// The only settings a copy may hold: what git itself writes when it makes a clone or a branch. Anything else is refused.
const PLAIN_KEY = /^(core\.(repositoryformatversion|filemode|bare|logallrefupdates|ignorecase|precomposeunicode|symlinks|autocrlf|eol|safecrlf|quotepath|sparsecheckout)|user\.(name|email)|branch\..+\.(remote|merge|rebase)|remote\.[^.]+\.(url|fetch)|init\.defaultbranch|pull\.(rebase|ff)|push\.default|merge\.(ff|conflictstyle)|gc\.auto|extensions\.(objectformat|refstorage)|submodule\..+\.(url|active|update)|advice\.[a-z]+|color\.[a-z.]+)$/
const refused = (dir, why) => new Error(`The copy at ${dir} is no longer a plain git copy (${why}), so git will not be run in it. Ask the agent to undo that.`)
const settingsOf = dir => {
  // the copy's own folder must be a real folder where it was made, not a link to some other place
  try { if (!lstatSync(dir).isDirectory() || realpathSync(dir) !== join(realpathSync(dirname(dir)), basename(dir))) throw new Error('a link') } catch { throw refused(dir, 'its folder was replaced by a link or removed') }
  const inside = join(dir, '.git')
  // .git must be a real folder inside the copy: a link, or a pointer file, would make git work on some other repository
  let real
  try { if (!lstatSync(inside).isDirectory()) throw new Error('not a folder'); real = realpathSync(inside) } catch { throw refused(dir, 'its .git folder was replaced or removed') }
  if (real !== join(realpathSync(dir), '.git')) throw refused(dir, 'its .git folder points somewhere else')
  for (const extra of ['commondir', 'config.worktree', 'gitdir']) if (existsSync(join(inside, extra))) throw refused(dir, `its .git folder has a ${extra} file`)
  return ['config', '--file', join(inside, 'config'), '--no-includes', '--list', '--name-only', '-z']
}
const checkSettings = (dir, listed) => {
  for (const key of listed.split('\0').filter(Boolean)) {
    // git gives the section and the name in small letters and leaves the middle part (a branch or remote name) as written
    const name = key.replace(/^([^.]+)/, part => part.toLowerCase()).replace(/([^.]+)$/, part => part.toLowerCase())
    if (!PLAIN_KEY.test(name)) throw refused(dir, `its git settings were changed: ${key}`)
  }
  return dir
}
export function checkCopy(dir) {
  const args = settingsOf(dir)
  // git reads the settings file itself, so there is no second reading of it that could disagree with git's
  let listed
  try { listed = execFileSync('git', args, { cwd: tmpdir(), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 20_000 }) }
  catch { throw refused(dir, 'its git settings cannot be read') }
  return checkSettings(dir, listed)
}
async function checkCopyAsync(dir) {
  const args = settingsOf(dir)
  let listed
  try { listed = await run(args, { cwd: tmpdir(), timeout: 20_000 }) } catch { throw refused(dir, 'its git settings cannot be read') }
  return checkSettings(dir, listed)
}
/** git inside an agent's copy: checked first, and with hooks and helpers off. */
// Which .git folder and settings file a copy has, and the moment that file was last changed, as the system itself records
// it: a program cannot set this back, so a swap made and undone while git runs still shows.
const stamp = dir => { try { const folder = statSync(join(dir, '.git'), { bigint: true }), file = statSync(join(dir, '.git', 'config'), { bigint: true }); return `${folder.ino}|${file.ino}:${file.ctimeNs}` } catch { return 'gone' } }
const copyGit = (dir, args, options) => {
  const before = stamp(checkCopy(dir))
  let out, failed
  try { out = git(dir, [...GUARD, ...args], options) } catch (error) { failed = error }
  // the settings were looked at before git ran; if they were touched while it ran, what git did cannot be trusted
  if (stamp(dir) !== before) { checkCopy(dir); throw refused(dir, 'its git settings were changed while git was working in it') }
  if (failed) throw failed
  return out
}
// The stamp is taken before the check here: other work goes on while the check waits, and a change made then must show too.
const copyGitAsync = async (dir, args, options) => {
  const before = stamp(dir)
  await checkCopyAsync(dir)
  let out, failed
  try { out = await gitAsync(dir, [...GUARD, ...args], options) } catch (error) { failed = error }
  if (stamp(dir) !== before) { await checkCopyAsync(dir); throw refused(dir, 'its git settings were changed while git was working in it') }
  if (failed) throw failed
  return out
}
const isCopy = dir => /[\\/]copies[\\/]T-\d+$/.test(dir)
const gitIn = (dir, args, options) => isCopy(dir) ? copyGit(dir, args, options) : git(dir, args, options)
const gitInAsync = (dir, args, options) => isCopy(dir) ? copyGitAsync(dir, args, options) : gitAsync(dir, args, options)
/** The commit a folder stands on. */
export const headOf = dir => gitIn(dir, ['rev-parse', 'HEAD'])
export const headOfAsync = dir => gitInAsync(dir, ['rev-parse', 'HEAD'])
/** Is a merge, rebase or similar already going on in this folder? Then it is somebody's work in progress and is left alone. */
function busyWith(dir) {
  for (const [mark, what] of [['MERGE_HEAD', 'a merge'], ['CHERRY_PICK_HEAD', 'a cherry-pick'], ['REVERT_HEAD', 'a revert'], ['rebase-merge', 'a rebase'], ['rebase-apply', 'a rebase']]) {
    try { const path = gitIn(dir, ['rev-parse', '--git-path', mark]); if (existsSync(path.startsWith('/') ? path : join(dir, path))) return what } catch { /* not there */ }
  }
  return ''
}
const reason = error => String(error?.stderr || error?.message || error).trim().split('\n').slice(-3).join(' ')

/** The top folder of the git repository `dir` is in, or undefined when it is not in one. */
export function repoOf(dir) {
  if (!dir || !existsSync(dir)) return undefined
  try { return git(dir, ['rev-parse', '--show-toplevel']) } catch { return undefined }
}
export async function repoOfAsync(dir) {
  if (!dir || !existsSync(dir)) return undefined
  try { return await gitAsync(dir, ['rev-parse', '--show-toplevel']) } catch { return undefined }
}

/**
 * Make (or find again) a copy of the repository at `repo` in `dir`, on a new branch. The copy is a full clone with its
 * own .git inside it, so an agent that may only write inside its own folder can still save its work there.
 */
/**
 * How much history a repository holds, in bytes (its packed and loose objects). A big one is copied in the background,
 * and its copies borrow that history rather than each holding it again. Remembered for one minute.
 */
const sizes = new Map()
export function historySize(repo) {
  const known = sizes.get(repo)
  if (known && Date.now() - known.at < 60000) return known.bytes
  let bytes = 0
  try {
    const objects = join(git(repo, ['rev-parse', '--absolute-git-dir']), 'objects')
    for (const name of readdirSync(join(objects, 'pack'))) { try { bytes += statSync(join(objects, 'pack', name)).size } catch { /* gone meanwhile */ } }
    // loose objects are not counted one by one: a repository with many of them is big enough already if its packs are
  } catch { bytes = 0 }
  sizes.set(repo, { bytes, at: Date.now() })
  return bytes
}
/** Is this a project too big to copy while everything else waits? The limit can be set for tests. */
export const isBig = repo => historySize(repo) > Number(process.env.COLLECTIVE_BIG_REPO_BYTES ?? 300 * 1024 * 1024)

/**
 * Make a first copy of a big repository without holding anything else up: the same result as makeCopy, made in the
 * background. The copy borrows the history of `reference` (the project itself, which is never taken away) instead of
 * holding its own, so it is made quickly and takes far less room; only reading is shared, so a damaged copy still cannot
 * damage the project. It is built under another name and moved into place only when whole, so a half-made copy is never
 * mistaken for a copy.
 */
/**
 * Folders of the project that a copy starts without, so each copy takes far less room. Only plain top-level folder
 * names are accepted. It is git's sparse checkout switched on by hand (one plain setting and a pattern file), never by
 * `git sparse-checkout`, which would add a second settings file the copy guard refuses. The folders stay in git: an
 * agent reads a file with `git show HEAD:<path>`, or exports a sub-folder to scratch with `git archive`.
 */
export function leaveOutPatterns(leaveOut) {
  const names = (Array.isArray(leaveOut) ? leaveOut : []).map(name => String(name).trim().replace(/^\/+|\/+$/g, '')).filter(Boolean)
  for (const name of names) if (!/^[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(name) || name === '.git') throw new Error(`"${name}" cannot be left out of copies: give a plain folder name at the top of the project`)
  return names.length ? ['/*', ...names.map(name => `!/${name}/`)] : []
}
const leaveOutIn = (dir, leaveOut, runGit) => {
  const patterns = leaveOutPatterns(leaveOut)
  if (!patterns.length) return
  mkdirSync(join(dir, '.git', 'info'), { recursive: true })
  writeFileSync(join(dir, '.git', 'info', 'sparse-checkout'), patterns.join('\n') + '\n')
  return runGit(['config', 'core.sparseCheckout', 'true'])
}
const COPY_TOO_LONG = "Making this task's own copy of the project took too long and was stopped. Nothing half-made was left behind. Comment on the task to let it try again."
const COPY_ABORTED = "Making this task's own copy of the project was stopped. Nothing half-made was left behind."
/**
 * The whole copy, all its git commands together, has `timeoutMs` to be made; then the git at work is stopped and nothing of it is kept.
 * The same happens when `signal` (an AbortSignal, if one is given) aborts while the copy is being made: the error then has
 * `aborted` set. A copy already moved into place is whole, and is left there.
 */
export function makeCopyLater({ repo, dir, branch, reference, leaveOut, timeoutMs = 30 * 60 * 1000, signal }) {
  const limit = Math.min(Math.ceil(timeoutMs), 2 ** 31 - 1) // a timer set for longer than this would go off at once
  let child, late = false
  // git starts helpers of its own, so it runs as a group and the whole group is stopped
  const kill = () => { if (child?.pid) try { process.kill(-child.pid, 'SIGKILL') } catch { /* already gone */ } }
  const run = (cwd, args) => new Promise((resolve, reject) => {
    if (late) throw new Error(COPY_TOO_LONG)
    if (signal?.aborted) throw new Error(COPY_ABORTED)
    child = spawn('git', ['-C', cwd, ...args], { stdio: ['ignore', 'ignore', 'pipe'], detached: true })
    child.on('error', reject)
    let stderr = ''
    child.stderr.setEncoding('utf8').on('data', text => { stderr = (stderr + text).slice(-20_000) })
    child.on('close', (code, signal) => { child = undefined; if (code === 0) resolve(); else reject(Object.assign(new Error(`git stopped with ${signal ?? `code ${code}`}`), { stderr })) })
  })
  const making = `${dir}.making.${process.pid}.${Date.now()}`
  return (async () => {
    const timer = setTimeout(() => { late = true; kill() }, limit)
    signal?.addEventListener('abort', kill, { once: true })
    try {
      if (signal?.aborted) throw new Error(COPY_ABORTED)
      const start = gitIn(repo, ['rev-parse', 'HEAD'], { timeout: Math.min(60_000, limit) })
      mkdirSync(dirname(dir), { recursive: true })
      rmSync(making, { recursive: true, force: true })
      const source = isCopy(repo) ? checkCopy(repo) : repo
      const borrow = reference && existsSync(reference) ? ['--reference-if-able', reference] : []
      await run(source, [...GUARD, 'clone', '-q', '--no-tags', '--no-checkout', ...borrow, `file://${source}`, making])
      await leaveOutIn(making, leaveOut, args => run(making, [...GUARD, ...args]))
      await run(making, [...GUARD, 'checkout', '-q', '-B', branch, start])
      await run(making, [...GUARD, 'remote', 'remove', 'origin'])
      await run(making, [...GUARD, 'update-ref', 'refs/collective/base', start])
      if (existsSync(dir)) throw new Error('a copy appeared there meanwhile')
      renameSync(making, dir)
      return { dir, branch, base: start }
    } catch (error) {
      rmSync(making, { recursive: true, force: true })
      if (signal?.aborted && !late) throw Object.assign(new Error(COPY_ABORTED), { aborted: true })
      throw new Error(late || error.code === 'ETIMEDOUT' ? COPY_TOO_LONG : `Could not make a separate copy of the project: ${reason(error)}`)
    } finally { clearTimeout(timer); signal?.removeEventListener('abort', kill) }
  })()
}

export function makeCopy({ repo, dir, branch, from, base, leaveOut }) {
  if (existsSync(dir)) return { dir, branch, base: copyGit(dir, ['rev-parse', 'refs/collective/base']) }
  let start
  try { start = gitIn(repo, ['rev-parse', from ?? 'HEAD']) } catch { throw new Error(from ? `The work of this task (${from}) is no longer in the project, so its copy cannot be made again.` : 'The project folder is a git repository with nothing saved in it yet. Make a first commit there, then try again.') }
  mkdirSync(dirname(dir), { recursive: true })
  const source = isCopy(repo) ? checkCopy(repo) : repo
  const making = `${dir}.making.${process.pid}.${Date.now()}`
  rmSync(making, { recursive: true, force: true })
  try {
    // a full copy, sharing no files with the project: an agent that damages its own copy cannot damage the project's history
    git(source, [...GUARD, 'clone', '-q', '--no-hardlinks', '--no-tags', '--no-checkout', source, making], { timeout: 3_600_000 })
    leaveOutIn(making, leaveOut, args => git(making, [...GUARD, ...args]))
    git(making, [...GUARD, 'checkout', '-q', '-B', branch, start], { timeout: 3_600_000 })
    git(making, [...GUARD, 'remote', 'remove', 'origin']) // the copy stands alone: its work comes back by merging, never by pushing
    git(making, [...GUARD, 'update-ref', 'refs/collective/base', base ?? start]) // where the copy started, kept even if the agent moves branches about
    if (existsSync(dir)) throw new Error('a copy appeared there meanwhile')
    renameSync(making, dir)
  } catch (error) { rmSync(making, { recursive: true, force: true }); throw new Error(`Could not make a separate copy of the project: ${reason(error)}`) }
  return { dir, branch, base: base ?? start }
}

const UNFINISHED = /\.making(\.|$)/ // the name of a copy that is not whole: never finished, or on its way out
/** Sweep leftover temporary `.making` folders and unrecorded half-cloned copy folders left behind by a crash. */
export function sweepIncompleteCopies(copiesRoot, isRecorded = () => false) {
  let removed = 0
  if (!copiesRoot || !existsSync(copiesRoot)) return removed
  let entries = []
  try { entries = readdirSync(copiesRoot) } catch { return removed }
  for (const name of entries) {
    const full = join(copiesRoot, name)
    if (UNFINISHED.test(name)) {
      try { rmSync(full, { recursive: true, force: true }); removed++ } catch { /* leave alone */ }
      continue
    }
    if (!/^T-\d+$/.test(name) || isRecorded(name)) continue
    if (!existsSync(join(full, '.git'))) continue // only sweep half-cloned git copies, never arbitrary folders
    let hasBase = false
    try { hasBase = Boolean(git(full, [...GUARD, 'rev-parse', '--verify', 'refs/collective/base'])) } catch { hasBase = false }
    if (!hasBase) {
      try { rmSync(full, { recursive: true, force: true }); removed++ } catch { /* leave alone */ }
    }
  }
  return removed
}

/** Save everything in a copy as a commit, if there is anything to save. Returns true when a commit was made. */
export function saveCopy(dir, message) {
  gitIn(dir, ['add', '-A'])
  try { gitIn(dir, ['diff', '--cached', '--quiet', '--no-ext-diff']); return false } catch { /* there are changes */ }
  gitIn(dir, [...AS_AGENT, 'commit', '-q', '--no-verify', '-m', message])
  return true
}
/** The same save, while everything else carries on. */
export async function saveCopyAsync(dir, message) {
  await gitInAsync(dir, ['add', '-A'])
  try { await gitInAsync(dir, ['diff', '--cached', '--quiet', '--no-ext-diff']); return false } catch { /* there are changes */ }
  await gitInAsync(dir, [...AS_AGENT, 'commit', '-q', '--no-verify', '-m', message])
  return true
}

let fetchSequence = 0
function fetchBranch(copy, into, source = 'HEAD', refuseCollision = false) {
  const temporary = `refs/collective/fetch-${process.pid}-${Date.now()}-${++fetchSequence}`
  try {
    try { gitIn(into, [...GUARD, 'fetch', '-q', '--no-tags', checkCopy(copy.dir), `${source}:${temporary}`]) }
    catch (error) { throw new Error(`Could not read the work in the copy: ${reason(error)}`) }
    try { gitIn(into, ['merge-base', copy.base, temporary]) }
    catch { throw new Error('The copy no longer shares any history with the project, so it cannot be merged. The agent probably started git afresh in its folder. Ask it to redo the work on top of the files it was given.') }
    const ref = `refs/heads/${copy.branch}`
    let previous = ''
    try { previous = gitIn(into, ['rev-parse', '--verify', ref]) } catch { /* this branch is new here */ }
    if (previous) {
      let contained = true
      try { gitIn(into, ['merge-base', '--is-ancestor', previous, temporary]) } catch { contained = false }
      let heldBeforeCopy = false
      if (refuseCollision && contained && previous !== copy.base) {
        try { gitIn(into, ['merge-base', '--is-ancestor', previous, copy.base]); heldBeforeCopy = true } catch { /* the old tip is not in the copy's starting point */ }
      }
      const worktrees = gitIn(into, ['worktree', 'list', '--porcelain'])
      if (worktrees.split('\n').includes(`branch ${ref}`)) throw new Error('This saved work is checked out in another folder, so it was left unchanged.')
      if (!contained || heldBeforeCopy) {
        if (refuseCollision) throw new Error('This saved branch name already holds other saved work that is not part of this copy\'s new work. Nothing was merged, and the old work was left where it is.')
        gitIn(into, ['update-ref', `${ref}-saved-${previous}`, previous])
      }
    }
    gitIn(into, ['update-ref', ref, temporary, previous])
  } finally {
    try { gitIn(into, ['update-ref', '-d', temporary]) } catch { /* the temporary ref is already gone */ }
  }
}

/** Bring another task's saved work into a copy as its own branch, read-only on the other side: an agent may build on
 * or merge work from outside its copy without its tool reaching outside it (which tools hold for a person to approve,
 * and a collective has no person to ask). Only saved commits come; the other copy is not touched. */
export function bringWork({ from, into, branch, merge = false, message = `merge ${branch}` }) {
  if (merge) { const busy = busyWith(into); if (busy) throw new Error(`There is ${busy} in progress in your copy. Settle it first; nothing was brought.`) }
  fetchBranch({ dir: from, branch, base: headOf(into) }, into)
  const head = gitIn(into, ['rev-parse', `refs/heads/${branch}`])
  if (!merge) return { head }
  // The agent's tool keeps git history read-only, so the board merges for it. Its own unsaved work is saved first.
  saveCopy(into, 'work in progress, saved before bringing in other work')
  try { gitIn(into, [...AS_AGENT, 'merge', '--no-ff', '--no-edit', '--no-verify', '-m', message, branch]); return { head, merged: true } }
  catch (error) {
    let clash = ''
    try { clash = gitIn(into, ['diff', '--name-only', '--diff-filter=U', '--no-ext-diff']) } catch { /* not a conflict */ }
    // A clash is left in the files for the agent to settle: its next save (at the end of its run) completes the merge.
    if (clash) return { head, merged: false, clash: clash.split('\n').filter(Boolean) }
    if (busyWith(into) === 'a merge') { try { gitIn(into, ['merge', '--abort']) } catch { /* nothing to undo */ } }
    throw new Error(`The merge could not be made: ${reason(error)}. Nothing was changed.`)
  }
}

/** Bring a copy's work into the folder it came from. Throws, leaving that folder as it was, when the two clash. */
export function mergeCopy({ copy, into, message, saveInto = false }) {
  const busy = busyWith(into)
  if (busy) throw new Error(`There is ${busy} in progress in ${isCopy(into) ? 'the copy this goes into' : 'the project folder'}. Finish or cancel that first, then merge again. Nothing was touched.`)
  saveCopy(copy.dir, message)
  // When the work goes into another agent's copy, what that agent has not saved yet is saved first, so nothing of
  // it can be lost. The owner's own project folder is never committed for them.
  if (saveInto) saveCopy(into, 'work in progress, saved before a merge')
  fetchBranch(copy, into, 'HEAD', true)
  try { gitIn(into, [...AS_AGENT, 'merge', '--no-ff', '--no-edit', '--no-verify', '-m', message, copy.branch]) }
  catch (error) {
    let clash = ''
    try { clash = gitIn(into, ['diff', '--name-only', '--diff-filter=U', '--no-ext-diff']) } catch { /* not a conflict */ }
    // only a merge this call started is undone: the check above made sure there was none before
    if (busyWith(into) === 'a merge') { try { gitIn(into, ['merge', '--abort']) } catch { /* nothing to undo */ } }
    if (/commit your changes or stash them|would be overwritten/i.test(String(error?.stderr ?? ''))) throw new Error('The project folder has changes that are not committed yet in files this would touch. Commit or put them aside first, then merge again. Nothing was merged.')
    throw new Error(clash ? `It clashes with other work in: ${clash.split('\n').join(', ')}. Nothing was merged. Have the agent bring its copy up to date and settle the clash, then try again.` : `The merge did not work: ${reason(error)}`)
  }
  return { into: gitIn(into, ['rev-parse', 'HEAD']), head: headOf(copy.dir) }
}

/** Keep a copy's work on its branch in the folder it came from, without merging it, so the copy itself can go. */
export function parkCopy({ copy, message }) {
  saveCopy(copy.dir, message)
  fetchBranch(copy, copy.into)
}
// The steps of the tidy in the background, each the same as its namesake, while everything else carries on.
async function fetchBranchAsync(copy, into, source = 'HEAD', refuseCollision = false) {
  const temporary = `refs/collective/fetch-${process.pid}-${Date.now()}-${++fetchSequence}`
  try {
    try { await gitInAsync(into, [...GUARD, 'fetch', '-q', '--no-tags', await checkCopyAsync(copy.dir), `${source}:${temporary}`]) }
    catch (error) { throw new Error(`Could not read the work in the copy: ${reason(error)}`) }
    try { await gitInAsync(into, ['merge-base', copy.base, temporary]) }
    catch { throw new Error('The copy no longer shares any history with the project, so it cannot be merged. The agent probably started git afresh in its folder. Ask it to redo the work on top of the files it was given.') }
    const ref = `refs/heads/${copy.branch}`
    let previous = ''
    try { previous = await gitInAsync(into, ['rev-parse', '--verify', ref]) } catch { /* this branch is new here */ }
    if (previous) {
      let contained = true
      try { await gitInAsync(into, ['merge-base', '--is-ancestor', previous, temporary]) } catch { contained = false }
      let heldBeforeCopy = false
      if (refuseCollision && contained && previous !== copy.base) {
        try { await gitInAsync(into, ['merge-base', '--is-ancestor', previous, copy.base]); heldBeforeCopy = true } catch { /* the old tip is not in the copy's starting point */ }
      }
      const worktrees = await gitInAsync(into, ['worktree', 'list', '--porcelain'])
      if (worktrees.split('\n').includes(`branch ${ref}`)) throw new Error('This saved work is checked out in another folder, so it was left unchanged.')
      if (!contained || heldBeforeCopy) {
        if (refuseCollision) throw new Error('This saved branch name already holds other saved work that is not part of this copy\'s new work. Nothing was merged, and the old work was left where it is.')
        await gitInAsync(into, ['update-ref', `${ref}-saved-${previous}`, previous])
      }
    }
    await gitInAsync(into, ['update-ref', ref, temporary, previous])
    // Other work went on meanwhile: a save made in the copy after its tip was read is not on the branch, so the caller
    // must not take the copy for stored.
    if (await gitInAsync(copy.dir, ['rev-parse', '--verify', source]) !== await gitInAsync(into, ['rev-parse', '--verify', ref])) throw new Error('The copy was saved again while its work was being stored, so it was left as it is. The next tidy stores it.')
  } finally {
    try { await gitInAsync(into, ['update-ref', '-d', temporary]) } catch { /* the temporary ref is already gone */ }
  }
}
export async function parkCopyAsync({ copy, message }) {
  await saveCopyAsync(copy.dir, message)
  await fetchBranchAsync(copy, copy.into)
}
export async function carryBranchesAsync(copy, branches) {
  for (const branch of branches) {
    try { await copyGitAsync(copy.dir, ['rev-parse', '--verify', '-q', `refs/heads/${branch}`]) } catch { continue } // that part never came back here
    await fetchBranchAsync({ ...copy, branch }, copy.into, `refs/heads/${branch}`)
  }
}
/** The commit a copy stands on, when its branch in the folder its work goes back to holds exactly that; '' when it does not. */
export async function storedHeadAsync(copy) {
  const stored = await gitInAsync(copy.into, ['rev-parse', '--verify', `refs/heads/${copy.branch}`])
  return await headOfAsync(copy.dir) === stored ? stored : ''
}
export async function workIsInAsync(copy) {
  if (!copy?.into) return false
  const head = await headOfAsync(copy.dir)
  try { await gitInAsync(copy.into, ['cat-file', '-e', `${head}^{commit}`]) } catch { return false }
  const own = `refs/heads/${copy.branch}`
  return (await gitInAsync(copy.into, ['for-each-ref', '--contains', head, '--format=%(refname)', 'refs/heads']))
    .split('\n').some(ref => ref && ref !== own && !ref.startsWith(`${own}-saved-`))
}

/** Before a copy goes: the named branches it holds (its parts' work) are kept in the folder it came from. */
export function carryBranches(copy, branches) {
  for (const branch of branches) {
    try { copyGit(copy.dir, ['rev-parse', '--verify', '-q', `refs/heads/${branch}`]) } catch { continue } // that part never came back here
    fetchBranch({ ...copy, branch }, copy.into, `refs/heads/${branch}`)
  }
}

/**
 * Is everything in a copy already on a branch of the folder its work goes back to, however it got there: a board
 * merge, an agent's `collective bring`, or more commits merged after the first merge? Its own saved branch there
 * does not count, since that is the work parked, not merged.
 */
export function workIsIn(copy) {
  if (!copy?.into) return false
  const head = headOf(copy.dir)
  try { gitIn(copy.into, ['cat-file', '-e', `${head}^{commit}`]) } catch { return false }
  const own = `refs/heads/${copy.branch}`
  return gitIn(copy.into, ['for-each-ref', '--contains', head, '--format=%(refname)', 'refs/heads'])
    .split('\n').some(ref => ref && ref !== own && !ref.startsWith(`${own}-saved-`))
}

// Throws when something in a folder could not be deleted. Asked before anything is, so a refusal leaves it all there.
function checkRemovable(folder) {
  const entries = readdirSync(folder, { withFileTypes: true })
  if (entries.length) accessSync(folder, constants.W_OK | constants.X_OK)
  for (const entry of entries) if (entry.isDirectory()) checkRemovable(join(folder, entry.name))
}
/**
 * Take a copy away once its work has been saved elsewhere. Its branch stays in the project, so nothing is lost. Throws
 * when the folder could not be removed: either nothing in it was touched, or, when the deleting failed half-way, what is
 * left stays under a `.making` name that the sweep at start clears. A half-deleted folder is never put back as the
 * copy: the next tidy would save it, and the missing files would go from the branch too.
 */
export function dropCopy({ dir }) {
  if (!existsSync(dir)) return // already gone
  if (!isCopy(dir)) throw new Error(`${dir} is not a copy made by The Collective, so it was not removed`)
  const aside = `${dir}.making.${process.pid}.${Date.now()}`
  try {
    if (lstatSync(dir).isDirectory()) checkRemovable(dir)
    renameSync(dir, aside)
  } catch (error) { throw new Error(`The copy at ${dir} could not be removed, so it was left as it was: ${reason(error)}`) }
  try {
    rmSync(aside, { recursive: true, force: true })
    if (existsSync(aside)) throw new Error('the folder is still there')
  } catch (error) { throw new Error(`The copy at ${dir} could not be removed completely. What is left of it is in ${aside}: ${reason(error)}`) }
}

// Build output that can be made again, and is safe to remove from an idle copy. Only paths git itself reports as
// ignored and untracked are removed, so tracked files inside these folders, source and other ignored files stay.
const BUILD_TREES = new Set(['target', 'target-mw'])
const inBuildTree = path => path.split('/').some(part => BUILD_TREES.has(part))
// Long work gives everything else a turn after this many milliseconds.
const TURN_MS = 20
/** Remove one build folder bit by bit. False when it had to stop: `goOn` said no, or the folder is not where it was. */
async function removeTree(folder, real, turn, goOn) {
  // looked at again after every pause, so a folder swapped for a link meanwhile never leads a removal outside the copy
  const inPlace = () => { try { return lstatSync(folder).isDirectory() && realpathSync(folder) === real } catch { return false } }
  if (!inPlace()) return false
  let entries = []
  try { entries = readdirSync(folder, { withFileTypes: true }) } catch { /* cannot be read: left alone */ }
  for (const entry of entries) {
    if (Date.now() - turn.at > TURN_MS) {
      await new Promise(resolve => setImmediate(resolve))
      turn.at = Date.now()
      if (!goOn() || !inPlace()) return false
    }
    if (entry.isDirectory()) { if (!await removeTree(join(folder, entry.name), join(real, entry.name), turn, goOn) || !inPlace()) return false }
    else { try { unlinkSync(join(folder, entry.name)) } catch { /* gone meanwhile */ } }
  }
  try { rmdirSync(folder) } catch { /* not empty or already gone */ }
  return true
}
/**
 * Remove git-ignored target and target-mw build output from a copy, pausing often so nothing else waits for it. A copy
 * built in recently is left alone. `goOn` is asked after every pause: false stops it there. Returns the number of
 * files and whole folders removed.
 */
export async function cleanBuildOutput(dir, goOn = () => true) {
  if (!isCopy(dir) || !existsSync(dir) || hasRecentBuildActivity(dir)) return 0
  let realDir
  try { realDir = realpathSync(dir) } catch { return 0 }
  // listed while everything else carries on: in a large copy this git call takes long, and nothing may wait for it
  const listed = await copyGitAsync(dir, ['ls-files', '--others', '--ignored', '--exclude-standard', '--directory', '-z', '--', ':(glob)**/target', ':(glob)**/target/**', ':(glob)**/target-mw', ':(glob)**/target-mw/**'])
  if (!goOn()) return 0 // a run may have started in the copy while it was being listed
  let removed = 0
  const turn = { at: Date.now() }
  for (const raw of listed.split('\0').filter(Boolean)) {
    if (Date.now() - turn.at > TURN_MS) {
      await new Promise(resolve => setImmediate(resolve))
      turn.at = Date.now()
      if (!goOn()) return removed
    }
    const isWholeDir = raw.endsWith('/')
    const rel = isWholeDir ? raw.slice(0, -1) : raw
    if (!inBuildTree(rel) || rel.startsWith('/') || rel.split('/').includes('..')) continue
    const full = join(dir, rel)
    let stat, realParent
    try {
      stat = lstatSync(full)
      realParent = realpathSync(dirname(full))
    } catch { continue } // already gone
    if (realParent !== realDir && !realParent.startsWith(`${realDir}/`)) continue // symlink raced outside copy
    if (stat.isSymbolicLink()) { try { rmSync(full, { force: true }); removed++ } catch { /* gone */ }; continue }
    if (stat.isDirectory()) {
      if (!isWholeDir) continue // only remove wholly-untracked/ignored directories reported by --directory
      if (!await removeTree(full, join(realParent, basename(full)), turn, goOn)) return removed
      if (!existsSync(full)) removed++
    } else {
      try { rmSync(full, { force: true }); removed++ } catch { /* gone meanwhile */ }
    }
    const parts = rel.split('/')
    const tree = parts.reduce((at, part, index) => BUILD_TREES.has(part) ? index : at, -1)
    for (let index = parts.length - 1; index > tree; index--) {
      try { rmdirSync(join(dir, ...parts.slice(0, index))) } catch { /* not empty or already gone */ }
    }
  }
  return removed
}

/** True when a copy's target or target-mw build tree has files or subfolders written recently (an active long build). */
export function hasRecentBuildActivity(dir, atMs = Date.now(), windowMs = 10 * 60_000) {
  if (!dir || !existsSync(dir)) return false
  const cutoff = atMs - windowMs
  const check = (folder, depth) => {
    let st
    try { st = statSync(folder) } catch { return false }
    if (st.mtimeMs >= cutoff) return true
    if (depth <= 0 || !st.isDirectory()) return false
    let entries
    try { entries = readdirSync(folder) } catch { return false }
    for (const name of entries) if (check(join(folder, name), depth - 1)) return true
    return false
  }
  for (const tree of BUILD_TREES) if (check(join(dir, tree), 2)) return true
  return false
}

// ---- how much disk each copy takes, for the owner. Measured in the background and remembered; nothing is changed here.
const USAGE_MS = 5 * 60_000
const usages = new Map() // copies folder -> { triedAt, scanning, unreadable, rows, summary }
const megabytes = bytes => Math.round(bytes / (1024 * 1024) * 10) / 10
/**
 * The bytes in one copy, and in its own target and target-mw. Links are not followed, a file with several names counts
 * once, and what cannot be read is left out. One look at a time, so that saves and everything else get their turn.
 */
async function measureCopy(dir) {
  const bytes = { total: 0, target: 0, 'target-mw': 0 }, seen = new Set(), left = [{ folder: dir }]
  while (left.length) {
    const { folder, tree } = left.pop()
    for (const entry of await promises.readdir(folder, { withFileTypes: true }).catch(() => [])) {
      const path = join(folder, entry.name)
      if (entry.isDirectory()) { left.push({ folder: path, tree: tree ?? (BUILD_TREES.has(entry.name) ? entry.name : undefined) }); continue }
      if (!entry.isFile()) continue
      const stat = await promises.lstat(path).catch(() => undefined) // gone meanwhile
      if (!stat || (stat.nlink > 1 && seen.has(stat.ino))) continue
      if (stat.nlink > 1) seen.add(stat.ino)
      bytes.total += stat.size
      if (tree) bytes[tree] += stat.size
    }
  }
  return bytes
}
async function measureCopies(root, usage) {
  try {
    const entries = await promises.readdir(root, { withFileTypes: true }).catch(error => { if (error.code === 'ENOENT') return []; throw error }) // no copy made yet
    const found = []
    for (const entry of entries) if (entry.isDirectory()) found.push({ id: entry.name, bytes: await measureCopy(join(root, entry.name)) })
    found.sort((left, right) => right.bytes.total - left.bytes.total)
    usage.rows = found.slice(0, 10).map(({ id, bytes }) => ({ id, totalMb: megabytes(bytes.total), targetMb: megabytes(bytes.target), targetMwMb: megabytes(bytes['target-mw']) }))
    usage.summary = { count: found.length, totalMb: megabytes(found.reduce((sum, { bytes }) => sum + bytes.total, 0)), at: new Date().toISOString() }
    usage.unreadable = false
  } catch { usage.unreadable = true /* what was measured before stays */ }
  usage.triedAt = Date.now()
  usage.scanning = false
}
/**
 * The ten largest copies in a copies folder, as last measured. Answers at once: when that is over five minutes old, or
 * `refresh` is asked for, a new measurement is started in the background, never two of one folder at a time.
 * `unreadable`: the last try could not read the folder, so what is given is from before it, or nothing at all.
 */
export function copyUsage(root, { statusOf = () => undefined, refresh = false } = {}) {
  if (!usages.has(root)) usages.set(root, { triedAt: 0, scanning: false, unreadable: false, rows: [], summary: null })
  const usage = usages.get(root)
  if (!usage.scanning && (refresh || Date.now() - usage.triedAt > USAGE_MS)) { usage.scanning = true; measureCopies(root, usage) }
  const leftover = id => UNFINISHED.test(id) ? 'left over from a copy that did not finish' : 'no longer on the board'
  return { copies: usage.rows.map(({ id, ...sizes }) => ({ id, status: statusOf(id) ?? leftover(id), ...sizes })), measuredAt: usage.summary?.at ?? null, scanning: usage.scanning, unreadable: usage.unreadable }
}
/** All copies together, { count, totalMb, at }, as last measured, or null. Only looks in memory and never starts a measurement. */
export const copyUsageSummary = root => usages.get(root)?.summary ?? null

const parseStat = text => text.split('\n').filter(Boolean).map(line => { const [added, removed, ...path] = line.split('\t'); return { path: path.join('\t'), added: added === '-' ? null : Number(added), removed: removed === '-' ? null : Number(removed) } })
const clipDiff = text => text.length > MAX_DIFF ? `${text.slice(0, MAX_DIFF)}\n… (the rest is left out: ${Math.round((text.length - MAX_DIFF) / 1000)} thousand more letters)` : text

/** What a task changed in its own copy since it was made: every file, saved or not, new files included. */
export function copyChanges(copy) {
  const SHOW = ['--no-ext-diff', '--no-textconv']
  if (!existsSync(copy.dir)) {
    // the copy was taken away after its merge: show what its branch holds
    const files = parseStat(gitIn(copy.into, ['diff', ...SHOW, '--numstat', `${copy.base}...${copy.branch}`]))
    return { files, diff: clipDiff(gitIn(copy.into, ['diff', ...SHOW, `${copy.base}...${copy.branch}`])) }
  }
  try { copyGit(copy.dir, ['cat-file', '-e', `${copy.base}^{commit}`]) } catch (error) { if (/plain git copy/.test(error.message)) throw error; throw new Error('The copy no longer shares any history with the project, so its changes cannot be shown.') }
  // Looking must not change anything: the comparison is made with a throwaway list of files, not the copy's own.
  const scratch = mkdtempSync(join(tmpdir(), 'collective-look-'))
  const env = { ...process.env, GIT_INDEX_FILE: join(scratch, 'index') }
  try {
    copyGit(copy.dir, ['read-tree', 'HEAD'], { env })
    copyGit(copy.dir, ['add', '-A'], { env })
    return { files: parseStat(copyGit(copy.dir, ['diff', '--cached', ...SHOW, '--numstat', copy.base], { env })), diff: clipDiff(copyGit(copy.dir, ['diff', '--cached', ...SHOW, copy.base], { env })) }
  } finally { rmSync(scratch, { recursive: true, force: true }) }
}

/** What is not yet saved in a shared folder. It cannot say who changed what. Agents write there too, so git runs guarded. */
export function folderChanges(dir) {
  const SHOW = ['--no-ext-diff', '--no-textconv']
  const files = parseStat(git(dir, [...GUARD, 'diff', ...SHOW, '--numstat', 'HEAD']))
  const fresh = git(dir, [...GUARD, 'ls-files', '--others', '--exclude-standard']).split('\n').filter(Boolean)
  for (const path of fresh.slice(0, 200)) files.push({ path, added: null, removed: null, fresh: true })
  return { files, diff: clipDiff(git(dir, [...GUARD, 'diff', ...SHOW, 'HEAD'])) }
}
