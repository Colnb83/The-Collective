// The command line: what a typed or spoken order is taken to mean. Runs the page's own code without a browser.
import './tidy.mjs'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

let passed = 0
const check = (name, ok, detail = '') => { if (!ok) { console.error(`FAIL: ${name} ${detail}`); process.exitCode = 1 } else passed++ }

// The page registers itself with DSH's loader; stand in for the loader and for the few browser things it touches on load.
let made
const store = new Map()
globalThis.localStorage = { getItem: key => store.get(key) ?? null, setItem: (key, value) => store.set(key, String(value)) }
globalThis.window = { __ModuleLoader__: { load: ({ factory }) => { made = factory(() => ({ createElement: () => null, useEffect() {}, useMemo() {}, useRef() {}, useState() {}, Fragment: 'fragment' })) } } }
new Function(readFileSync(fileURLToPath(new URL('../lib/client.js', import.meta.url)), 'utf8'))()
const { interpret, setPrefs } = made

const state = {
  company: 'main',
  companies: [{ id: 'main', name: 'Main' }, { id: 'reverse-works', name: 'Reverse Works' }, { id: 'reverse-works-two', name: 'Reverse Works Two' }],
  agents: [{ name: 'Manager', cli: 'dsh' }, { name: 'Test-Lead', reportsTo: 'Manager', cli: 'dsh' }, { name: 'Tester', reportsTo: 'Test-Lead', cli: 'dsh' }, { name: 'Tester-2', reportsTo: 'Test-Lead', cli: 'dsh' }],
  tasks: [{ id: 'T-3', title: 'Count the files' }, { id: 'T-18', title: 'Three checks' }],
  workers: [{ id: 'w1', status: 'running' }, { id: 'w2', status: 'done' }],
}
const means = (words, expected) => {
  const got = interpret(words, state)
  for (const [key, value] of Object.entries(expected)) check(`"${words}" → ${key}`, JSON.stringify(got?.[key]) === JSON.stringify(value), `got ${JSON.stringify(got)}`)
}

check('nothing typed means nothing', interpret('   ', state) === null)
// screens, by the names people use, with the filler words speech adds
means('open inbox', { kind: 'nav', nav: { tab: 'inbox' } })
means('Open the inbox.', { kind: 'nav', nav: { tab: 'inbox' } })
means('please go to the collective', { kind: 'nav', nav: { tab: 'live' } })
means('show me tasks', { kind: 'nav', nav: { tab: 'tasks' } })
means('Team', { kind: 'nav', nav: { tab: 'live' } })
means('runs page', { kind: 'nav', nav: { tab: 'runs' } })
// tasks by number, however it was heard
means('t3', { kind: 'nav', nav: { tab: 'tasks', task: 'T-3' } })
means('open task T-18', { kind: 'nav', nav: { tab: 'tasks', task: 'T-18' } })
means('accept t 18', { kind: 'accept', id: 'T-18' })
means('open T-999', { kind: 'none' })
// stopping, modes, help, new things
means('stop everything', { kind: 'stopall' })
means('Halt!', { kind: 'stopall' })
means('full view', { kind: 'mode', mode: 'full' })
means('keep it simple', { kind: 'mode', mode: 'simple' })
means('help', { kind: 'help' })
means('new agent', { kind: 'nav', nav: { tab: 'org', agent: '+' } })
means('add a goal', { kind: 'nav', nav: { tab: 'goals', goal: '+' } })
means('new company', { kind: 'nav', nav: { tab: 'builder' } })
// companies
means('switch to reverse works', { kind: 'company', id: 'reverse-works' })
means('Reverse Works Two company', { kind: 'company', id: 'reverse-works-two' })
means('Reverse Works Two collective', { kind: 'company', id: 'reverse-works-two' })
means('switch to collective reverse works', { kind: 'company', id: 'reverse-works' })
means('new collective', { kind: 'nav', nav: { tab: 'builder' } })
// search
means('find the python decision', { kind: 'search', query: 'the python decision' })
means('search for division by zero', { kind: 'search', query: 'division by zero' })
means('What did we decide about the tests?', { kind: 'search', query: 'the tests' })
means('build a collective', { kind: 'nav', nav: { tab: 'builder' } })
// a task for a named agent; the longest name wins, and a spoken name has no dash
means('tell test lead to run every test again', { kind: 'task', assignee: 'Test-Lead', words: 'Run every test again' })
means('Tell Tester-2 to check the installer', { kind: 'task', assignee: 'Tester-2', words: 'Check the installer' })
means('tell tester 2 to check the installer', { kind: 'task', assignee: 'Tester-2', words: 'Check the installer' })
means('Give the Manager a task: count the files in the home folder.', { kind: 'task', assignee: 'Manager', words: 'Count the files in the home folder.' })
means('Tester, run uname', { kind: 'task', assignee: 'Tester', words: 'Run uname' })
means('task for Tester: say hello', { kind: 'task', assignee: 'Tester', words: 'Say hello' })
// anything else goes to the top agent, word for word
means('write me a poem about cubes', { kind: 'task', assignee: 'Manager', words: 'write me a poem about cubes' })
means('Manager needs a holiday', { kind: 'task', assignee: 'Manager', words: 'Manager needs a holiday' })
means('Stop', { kind: 'stopall' })
// the owner picked someone else on Home
check('the chosen agent gets it', interpret('do the thing', state, 'Tester')?.assignee === 'Tester')
// no agents yet: point at the builder instead of making a task nobody can take
check('no agents → builder', interpret('do the thing', { ...state, agents: [] })?.nav?.tab === 'builder')
// nothing running
check('stop everything still reaches the server when no run is visible', interpret('stop everything', { ...state, workers: [] })?.kind === 'stopall')
// the simple view calls the screens by their plain names
setPrefs({ mode: 'simple' }); check('simple name', interpret('open inbox', state)?.say === 'Open Needs you')
setPrefs({ mode: 'full' }); check('full name', interpret('open inbox', state)?.say === 'Open Inbox')

// ---- hands-free: what a spoken answer does
{
  const { hearSpoken, asked } = made
  const calls = []
  const deps = { answer: async (id, body) => { calls.push(['answer', id, body]) }, run: async meaning => { calls.push(['run', meaning.kind]) }, off: () => calls.push(['off']) }
  const at = (company, approvals) => ({ ...state, company, team: state.agents, now: new Date().toISOString(), approvals, tasks: state.tasks.map(task => ({ ...task, status: 'in_progress' })) })
  const one = [{ id: 'A-1', by: 'Manager', text: 'May I delete the old branch?', status: 'pending' }]
  const hear = async (words, where) => { calls.length = 0; return hearSpoken(words, where, deps) }

  asked(null)
  let reply = await hear('approve', at('main', one))
  check('nothing was read out: approve answers nothing', !calls.some(call => call[0] === 'answer'), JSON.stringify(calls))
  asked({ company: 'main', id: 'A-1' })
  reply = await hear('Approve.', at('main', one))
  check('approve answers the question read out', JSON.stringify(calls) === JSON.stringify([['answer', 'A-1', { approved: true, note: '' }]]), JSON.stringify(calls))
  check('the reply names the question', /May I delete the old branch/.test(reply) && /Manager carries on/.test(reply), reply)
  check('an answered question is forgotten', asked() === undefined)
  // every collective has its own A-1: one read out in Main must not be approved in another
  asked({ company: 'main', id: 'A-1' })
  await hear('approve', at('reverse-works', [{ id: 'A-1', by: 'Planner', text: 'May I force-push to main?', status: 'pending' }]))
  check('approve does not reach another collective\'s question', !calls.some(call => call[0] === 'answer'), JSON.stringify(calls))
  asked({ company: 'main', id: 'A-1' })
  await hear('no because it is still needed', at('main', one))
  check('deny carries the reason', calls[0]?.[0] === 'answer' && calls[0][2].approved === false && /still needed/.test(calls[0][2].note), JSON.stringify(calls))
  asked({ company: 'main', id: 'A-1' })
  await hear('option two', at('main', one))
  check('a numbered choice is passed on', calls[0]?.[2]?.note === 'Option 2.', JSON.stringify(calls))
  // the brake always works, with or without a question waiting
  asked({ company: 'main', id: 'A-1' })
  await hear('stop everything', at('main', one))
  check('stop everything stops', JSON.stringify(calls) === JSON.stringify([['run', 'stopall']]), JSON.stringify(calls))
  asked(null)
  await hear('stop', at('main', []))
  check('stop stops', JSON.stringify(calls) === JSON.stringify([['run', 'stopall']]), JSON.stringify(calls))
  // politeness is not an order
  for (const words of ['thank you', 'okay', 'great']) { await hear(words, at('main', [])); check(`"${words}" starts nothing`, calls.length === 0, JSON.stringify(calls)) }
  reply = await hear('Okay, open inbox', at('main', []))
  check('an opening "okay" is not part of the order', JSON.stringify(calls) === JSON.stringify([['run', 'nav']]), JSON.stringify(calls) + reply)
  for (const words of ['stop all agents now', 'halt everything', 'please stop them', 'Okay stop it', 'stop stop stop', 'everybody stop', 'emergency stop', 'no no stop', 'shut it down', 'shut everything down']) { await hear(words, at('main', [])); check(`"${words}" is the brake`, JSON.stringify(calls) === JSON.stringify([['run', 'stopall']]), JSON.stringify(calls)) }
  for (const words of ['stop the presses on the report for Manager', 'thank you very much for all of that', 'thanks Manager that was great work today', 'well done everyone that is lovely']) { await hear(words, at('main', [])); check(`"${words}" makes no task`, !calls.some(call => call[0] === 'run'), JSON.stringify(calls)) }
  for (const words of ['okay thank you very much', 'right, thanks a lot everyone', 'so thank you for that', 'give me a second', 'hang on a second', 'just a moment please', 'let me think about it', 'that looks good to me', 'no that is all for now', 'cancel that']) { await hear(words, at('main', [])); check(`"${words}" starts nothing`, calls.length === 0, JSON.stringify(calls)) }
  for (const words of ['stop Tester', 'stop that now Manager']) { await hear(words, at('main', [])); check(`"${words}" does not stop everyone`, calls.length === 0, JSON.stringify(calls)) }
  // while a question is open, what is said is an answer or nothing: never a task
  for (const [words, approved] of [['yes please go ahead', true], ['yes that is fine thanks', true], ['no do not do that', false], ['do not do that', false]]) {
    asked({ company: 'main', id: 'A-1' }); await hear(words, at('main', one))
    check(`"${words}" answers the open question`, calls.length === 1 && calls[0][0] === 'answer' && calls[0][2].approved === approved, JSON.stringify(calls))
  }
  for (const words of ['wait let me think about it', 'hmm let me think', 'yes but only the old one']) { asked({ company: 'main', id: 'A-1' }); await hear(words, at('main', one)); check(`"${words}" neither answers nor starts work`, calls.length === 0, JSON.stringify(calls)) }
  asked({ company: 'main', id: 'A-1' }); await hear('no stop', at('main', one))
  check('the brake works while a question is open', JSON.stringify(calls) === JSON.stringify([['run', 'stopall']]), JSON.stringify(calls))
  asked(null)
  await hear('tell Manager to count the files again please', at('main', []))
  check('a real order still becomes a task', JSON.stringify(calls) === JSON.stringify([['run', 'task']]), JSON.stringify(calls))
  await hear('stop listening', at('main', []))
  check('stop listening switches hands-free off', JSON.stringify(calls) === JSON.stringify([['off']]), JSON.stringify(calls))
}

// ---- "What now?": the sentence at the top of a task and the steps that move it on
{
  const { taskNext, stepWords } = made
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
  const task = more => ({ id: 'T-3', title: 'Count the files', status: 'todo', assignee: 'Tester', subtasks: [], ...more })
  let got = taskNext(task({ assignee: undefined }))
  check('nobody: the words say so', /^Nobody has this task yet\. Nothing happens until you give it to someone\.$/.test(got.words), got.words)
  check('nobody: give, then cancel', same(got.steps, ['give', 'cancel']), JSON.stringify(got.steps))
  got = taskNext(task({ status: 'in_review' }))
  check('ready to check: names the agent', got.words === 'Tester says this is finished. Check it, then accept it or say what is wrong.', got.words)
  check('ready to check: accept comes first, then reply and cancel', same(got.steps, ['accept', 'reply', 'cancel']), JSON.stringify(got.steps))
  got = taskNext(task({ status: 'in_progress', running: 'w1' }))
  check('running: names the agent', got.words === 'Tester is working on this now. You do not need to do anything.', got.words)
  check('running: stop, then cancel', same(got.steps, ['stop', 'cancel']), JSON.stringify(got.steps))
  got = taskNext(task({ status: 'in_review', running: 'w1' }))
  check('running wins over ready to check', same(got.steps, ['stop', 'cancel']) && /is working on this now/.test(got.words), JSON.stringify(got))
  got = taskNext(task({ status: 'blocked' }))
  check('stuck: the words say who', got.words === 'Tester is stuck and needs a word from you.', got.words)
  check('stuck: reply comes first, then give and cancel', same(got.steps, ['reply', 'give', 'cancel']), JSON.stringify(got.steps))
  const reason = 'Tester is paused'
  got = taskNext(task({ waiting: reason }))
  check('cannot start: the reason is passed on word for word', got.words === 'This task is waiting. ' + reason, got.words)
  check('cannot start: give, then reply and cancel', same(got.steps, ['give', 'reply', 'cancel']), JSON.stringify(got.steps))
  check('cannot start: the reply button names the agent', stepWords('reply', task({ waiting: reason })) === 'Reply to Tester', stepWords('reply', task({ waiting: reason })))
  const cut = 'Tester was cut off when DSH restarted. Comment on the task to let it carry on.'
  got = taskNext(task({ status: 'in_review', waiting: cut }))
  check('ready to check with a reason: the reason is still shown, word for word', got.words === 'Tester says this is finished. Check it, then accept it or say what is wrong. ' + cut && same(got.steps, ['accept', 'reply', 'cancel']), JSON.stringify(got))
  got = taskNext(task({ status: 'blocked', waiting: cut }))
  check('stuck with a reason: the reason is still shown, word for word', got.words === 'Tester is stuck and needs a word from you. ' + cut && same(got.steps, ['reply', 'give', 'cancel']), JSON.stringify(got))
  const part = status => ({ id: 'T-9', title: 'A part', status })
  got = taskNext(task({ status: 'in_progress', subtasks: [part('todo'), part('in_progress'), part('done')] }))
  check('waiting for parts: counts the open ones', got.words === 'Tester is waiting for 2 parts of this task to finish.', got.words)
  check('waiting for parts: only cancel', same(got.steps, ['cancel']), JSON.stringify(got.steps))
  got = taskNext(task({ status: 'in_progress', subtasks: [part('in_review'), part('done'), part('cancelled')] }))
  check('one open part reads "1 part"', got.words === 'Tester is waiting for 1 part of this task to finish.', got.words)
  got = taskNext(task({ status: 'in_progress' }))
  check('has an agent, not running: says a reply wakes it', got.words === 'Tester has this task but is not working on it right now. A reply wakes Tester.', got.words)
  check('has an agent, not running: reply comes first', same(got.steps, ['reply', 'give', 'cancel']), JSON.stringify(got.steps))
  got = taskNext(task({ status: 'in_progress', subtasks: [part('done')] }))
  check('finished parts are not waited for', got.steps[0] === 'reply', JSON.stringify(got))
  got = taskNext(task({ status: 'done' }))
  check('done: only reopen', got.words === 'This task is finished.' && same(got.steps, ['reopen']), JSON.stringify(got))
  got = taskNext(task({ status: 'cancelled', running: 'w1', waiting: reason }))
  check('cancelled: only reopen, whatever else is set', got.words === 'This task was cancelled. Nobody is working on it.' && same(got.steps, ['reopen']), JSON.stringify(got))
  let threw = ''
  try { got = taskNext({ id: 'T-3', title: 'Count the files', status: 'in_progress', assignee: 'Tester' }) } catch (error) { threw = String(error) }
  check('a task with no list of parts does not throw', !threw && got.steps[0] === 'reply', threw)
  const names = ['give', 'cancel', 'reopen', 'accept', 'stop', 'reply']
  for (const status of ['todo', 'in_progress', 'in_review', 'blocked', 'done', 'cancelled']) for (const assignee of ['Tester', undefined]) {
    got = taskNext(task({ status, assignee }))
    const said = [got.words, ...got.steps.map(step => stepWords(step, task({ status, assignee })))]
    check(`${status}, ${assignee ?? 'nobody'}: plain words and at least one known step`,
      got.words.trim() && got.steps.length > 0 && got.steps.every(step => names.includes(step)) && said.every(words => words && !/todo|in_progress|in_review|blocked|_|undefined|null/.test(words)), JSON.stringify(said))
  }
  // the words on the buttons
  const says = (step, more, words) => check(`the ${step} button says "${words}"`, stepWords(step, task(more)) === words, stepWords(step, task(more)))
  says('give', { assignee: undefined }, 'Give it to…')
  says('give', {}, 'Give it to someone else')
  says('cancel', {}, 'Cancel this task')
  says('reopen', { status: 'cancelled' }, 'Start it again')
  says('reopen', { status: 'done' }, 'Not finished after all')
  says('accept', { status: 'in_review' }, 'Accept as done')
  says('stop', { running: 'w1' }, 'Stop the work')
  says('reply', { status: 'in_review' }, 'Say what is wrong')
  says('reply', { status: 'blocked' }, 'Reply to Tester')
}

// ==== T-15: failure recovery (Try again) and the Inbox review cards. New checks for this feature go here. ====
{
  const { failedHelp, reviewCard, tryAgain, TRY_AGAIN } = made
  const now = '2026-12-07T12:00:00.000Z', at = minutes => new Date(Date.parse(now) - minutes * 60000).toISOString()
  const SIGN_IN = 'The tool it runs on could not sign in. Sign in to that tool again on this computer, then comment on the task to let it try again.'
  const stuckFailed = { id: 'T-3', title: 'Count the files', status: 'blocked', assignee: 'Builder', updatedAt: at(5),
    failed: { why: 'sign-in', words: SIGN_IN }, note: { by: 'board', at: at(5), text: `Builder's run failed: ${SIGN_IN.charAt(0).toLowerCase()}${SIGN_IN.slice(1)}`, more: false } }
  const stuckPlain = { id: 'T-4', title: 'Fix the installer', status: 'blocked', assignee: 'Tester', updatedAt: at(90), note: { by: 'Tester', at: at(90), text: 'I need the password for the test server.', more: false } }
  const labels = card => card.actions.map(action => action.label)

  // the command line: "try T-3 again"
  const tries = { ...state, tasks: [stuckFailed, stuckPlain, { id: 'T-5', title: 'Done thing', status: 'in_review', assignee: 'Tester' }] }
  for (const words of ['try T-3 again', 'Try t3 again', 'retry T-3', 'try again T-3']) {
    const got = interpret(words, tries)
    check(`"${words}" tries the failed task again`, got?.kind === 'retry' && got.id === 'T-3' && /Builder/.test(got.say), JSON.stringify(got))
  }
  for (const id of ['T-4', 'T-5']) {
    const got = interpret(`try ${id} again`, tries)
    check(`"try ${id} again" on a task not stuck after a failed run says so`, got?.kind === 'none' && /not stuck after a failed run/.test(got.say), JSON.stringify(got))
  }
  check('"try T-99 again" names a missing task', interpret('try T-99 again', tries)?.kind === 'none' && /no task T-99/.test(interpret('try T-99 again', tries).say))
  { const nobody = interpret('try T-3 again', { ...tries, tasks: [{ ...stuckFailed, assignee: undefined }] })
    check('a retry of a task nobody has is refused in plain words', nobody?.kind === 'none' && /Nobody has T-3/.test(nobody.say), JSON.stringify(nobody)) }
  check('no "try all again"', interpret('try all again', tries)?.kind !== 'retry' && interpret('try them all again', tries)?.kind !== 'retry')

  // the failure block on a task
  const help = failedHelp(stuckFailed)
  check('failure: plain sentence', help?.words === "Builder's run failed: the tool it runs on could not sign in. Sign in to that tool again on this computer. Then press Try again.", help?.words)
  check('failure: three actions', JSON.stringify(labels(help)) === JSON.stringify(['Try again', "Open Builder's settings", 'See what the tool said']), JSON.stringify(help))
  check('failure: the settings are the failed agent\'s', help.agent === 'Builder')
  check('no failure block without a failed run', failedHelp(stuckPlain) === null && failedHelp({ ...stuckFailed, status: 'in_progress' }) === null)
  const unknown = failedHelp({ ...stuckFailed, note: undefined, failed: { why: 'unknown', words: 'It stopped with an error The Collective does not recognise. The last lines it printed are kept on the task; look at them, then comment on the task to let it try again.' } })
  check('failure: an unknown error is not guessed', /^Builder's run failed: it stopped with an error The Collective does not recognise\..*Then press Try again\.$/.test(unknown.words), unknown.words)
  check('no word names a model, tool or price', !/claude|gpt|codex|gemini|\$|price/i.test(JSON.stringify([help, unknown])))

  // the review card
  const review = { id: 'T-14', title: 'Count the files', status: 'in_review', assignee: 'Tester', updatedAt: at(12), says: { by: 'Tester', at: at(12), text: 'There are 42 files.', more: false } }
  let card = reviewCard(review, now)
  check('review: head line', card.head === 'T-14 Count the files · Tester · 12 minutes ago', card.head)
  check('review: "Tester says:", never a report', card.label === 'Tester says:' && card.text === 'There are 42 files.' && !/report/i.test(JSON.stringify(card)), JSON.stringify(card))
  check('review: Accept, Send back…, Open', JSON.stringify(labels(card)) === JSON.stringify(['Accept', 'Send back…', 'Open']), JSON.stringify(card))
  card = reviewCard({ ...review, says: { ...review.says, text: 'A long one …', more: true } }, now)
  check('review: more offers Show all of it', card.more && labels(card).at(-1) === 'Show all of it', JSON.stringify(card))
  card = reviewCard({ ...review, says: undefined }, now)
  check('review without words still has its actions', card.label === '' && card.text === '' && JSON.stringify(labels(card)) === JSON.stringify(['Accept', 'Send back…', 'Open']), JSON.stringify(card))
  card = reviewCard(stuckFailed, now)
  check('stuck after a failure: the reason and Try again', card.text === help.words && JSON.stringify(labels(card)) === JSON.stringify(['Try again', 'Send to Builder', 'Open']), JSON.stringify(card))
  card = reviewCard(stuckPlain, now)
  check('stuck without a failure: why it stopped, a reply, Open', card.label === 'Why it stopped:' && card.text === 'I need the password for the test server.' && JSON.stringify(labels(card)) === JSON.stringify(['Send to Tester', 'Open']) && /1 hour ago$/.test(card.head), JSON.stringify(card))
  check('no card for other work', reviewCard({ ...review, status: 'todo' }, now) === null)

  // Try again: one comment request, with the fixed sentence
  const sent = []
  await tryAgain('T-3', async (...call) => { sent.push(call); return {} })
  check('Try again sends exactly one comment', JSON.stringify(sent) === JSON.stringify([['tasks/T-3/comments', 'POST', { text: TRY_AGAIN }]]), JSON.stringify(sent))

  // Render the real components with a stand-in React and a stand-in server: nothing is sent on render, one press sends one request.
  let page
  const calls = []
  globalThis.fetch = async (url, options) => { calls.push({ url, options }); return { ok: true, json: async () => ({ id: 'T-3', status: 'in_progress', thread: [] }) } }
  globalThis.window.__ModuleLoader__ = { load: ({ factory }) => { page = factory(() => ({ Fragment: 'fragment',
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat() }),
    useState: start => [typeof start === 'function' ? start() : start, () => {}], useRef: start => ({ current: start }), useEffect() {}, useMemo: make => make() })) } }
  new Function(readFileSync(fileURLToPath(new URL('../lib/client.js', import.meta.url)), 'utf8'))()
  const expand = node => {
    if (!node || typeof node !== 'object') return node
    if (typeof node.type === 'function' && ['TryAgain', 'FailedHelp', 'SendBack'].includes(node.type.name)) return expand(node.type({ ...node.props, children: node.children }))
    return { ...node, children: (node.children ?? []).map(expand) }
  }
  const all = (node, out = []) => { if (node && typeof node === 'object') { out.push(node); for (const child of node.children ?? []) all(child, out) } return out }
  const text = node => typeof node === 'string' ? node : node && typeof node === 'object' ? (node.children ?? []).map(text).join('') : ''
  const buttons = tree => all(tree).filter(node => node.type === 'button')
  const gone = []
  const tree = expand(page.FailedHelp({ task: { ...stuckFailed, thread: [{ n: 1, kind: 'run', run: 'w9', text: 'run failed: …\n401 Unauthorized' }] }, go: to => gone.push(to), done: () => {} }))
  check('failure block: nothing is sent on render', calls.length === 0, JSON.stringify(calls))
  check('failure block shows the sentence', all(tree).some(node => node.type === 'p' && text(node) === help.words))
  const names = buttons(tree).map(text)
  check('failure block buttons', JSON.stringify(names) === JSON.stringify(['Try again', "Open Builder's settings", 'See what the tool said']), JSON.stringify(names))
  buttons(tree).find(node => text(node) === "Open Builder's settings").props.onClick()
  check('settings go to the agent', JSON.stringify(gone) === JSON.stringify([{ tab: 'org', agent: 'Builder' }]), JSON.stringify(gone))
  const press = buttons(tree).find(node => text(node) === 'Try again')
  check('Try again does not fire by itself', calls.length === 0)
  press.props.onClick(); press.props.onClick()
  await new Promise(resolve => setTimeout(resolve, 10))
  check('a double press sends one comment request', calls.length === 1 && /\/crew\/api\/tasks\/T-3\/comments\?/.test(calls[0].url) && calls[0].options.method === 'POST' && JSON.parse(calls[0].options.body).text === TRY_AGAIN, JSON.stringify(calls))
  calls.length = 0
  const cardTree = expand(page.ReviewCard({ task: stuckFailed, state: { now }, go: () => {} }))
  check('stuck card: nothing is sent on render', calls.length === 0)
  check('stuck card offers Try again and Open', buttons(cardTree).map(text).includes('Try again') && buttons(cardTree).map(text).includes('Open'), JSON.stringify(buttons(cardTree).map(text)))
}

// ==== T-17: setup tool checks and the updated-page notice. ====
{
  const { toolCheckWords, toolCheckSummary, checkChosenTools, pageNotice, dismissPageNotice, PAGE_UPDATED } = made
  check('tool check words: answered', toolCheckWords({ code: 'answered' }) === 'Answered. Ready to use.')
  check('tool check words: missing', toolCheckWords({ code: 'missing' }) === 'Not found on this computer. Install it or untick it.')
  check('tool check words: silent', toolCheckWords({ code: 'silent' }) === 'Found, but it did not answer. It may need signing in or setting up. Fix that tool, then press Check again.')
  check('tool check words: the server\'s own words are kept', toolCheckWords({ code: 'answered', message: 'Answered in the server\'s words.' }) === 'Answered in the server\'s words.')
  check('tool check summary', toolCheckSummary({ one: { code: 'answered' }, two: { code: 'silent' }, three: { code: 'answered' } }) === '2 of 3 tools answered. You can still continue.')
  check('tool check summary: one tool', toolCheckSummary({ one: { code: 'missing' } }) === '0 of 1 tool answered. You can still continue.')

  const runners = [{ id: 'one' }, { id: 'two' }, { id: 'three' }, { id: 'not-ticked' }]
  const ticks = { one: true, two: true, three: true, 'not-ticked': false }, before = JSON.stringify(ticks)
  const calls = [], progress = []
  let active = 0, most = 0
  const results = await checkChosenTools(runners, ticks, async runner => {
    calls.push(runner.id); active++; most = Math.max(most, active)
    await new Promise(resolve => setTimeout(resolve, 2))
    active--
    if (runner.id === 'two') throw new Error('Another tool check is still running. Wait for it to finish, then try again.')
    return { code: runner.id === 'one' ? 'answered' : 'silent' }
  }, (id, result) => progress.push([id, result.checking ? 'checking' : result.code]))
  check('tool checks run in ticked order and leave the others alone', JSON.stringify(calls) === JSON.stringify(['one', 'two', 'three']), JSON.stringify(calls))
  check('tool checks never overlap', most === 1, `most at once: ${most}`)
  check('a failed tool check leaves every owner tick unchanged', JSON.stringify(ticks) === before, JSON.stringify(ticks))
  check('a request error is put beside that tool and the rest are checked', results.two.code === 'error' && /Another tool check is still running/.test(results.two.message) && results.three.code === 'silent', JSON.stringify(results))
  check('checking is announced one tool at a time', JSON.stringify(progress.slice(0, 4)) === JSON.stringify([['one', 'checking'], ['one', 'answered'], ['two', 'checking'], ['two', 'error']]), JSON.stringify(progress))

  let notice = pageNotice(undefined, undefined)
  check('update notice: none when the first version is missing', !notice.show && notice.first === undefined, JSON.stringify(notice))
  notice = pageNotice(notice, 'page-one')
  check('update notice: none on the first answer', !notice.show && notice.first === 'page-one', JSON.stringify(notice))
  notice = pageNotice(notice, 'page-one')
  check('update notice: none for the same version', !notice.show, JSON.stringify(notice))
  notice = pageNotice(notice, 'page-two')
  check('update notice: the exact words on a new version', notice.show && PAGE_UPDATED === 'The Collective has been updated. Copy anything you are typing. Restart DSH, then press Reload to use the new page. Your agents and tasks are kept.', JSON.stringify(notice))
  notice = dismissPageNotice(notice)
  check('update notice: Not now hides this version', !notice.show && notice.dismissed === 'page-two', JSON.stringify(notice))
  notice = pageNotice(notice, 'page-two')
  check('update notice: the dismissed version stays hidden', !notice.show, JSON.stringify(notice))
  notice = pageNotice(notice, 'page-three')
  check('update notice: another version shows again', notice.show, JSON.stringify(notice))
  notice = pageNotice(notice, undefined)
  check('update notice: none while the version is missing', !notice.show, JSON.stringify(notice))
}

// ==== T-21: What now and the failed-run help work together, and the merged features are still there. ====
{
  // Render the real components with a stand-in React and a stand-in server, as the T-15 block does above.
  let page
  const calls = []
  globalThis.fetch = async (url, options) => { calls.push({ url, options }); return { ok: true, json: async () => ({ id: 'T-3', status: 'in_progress', thread: [] }) } }
  globalThis.window.__ModuleLoader__ = { load: ({ factory }) => { page = factory(() => ({ Fragment: 'fragment',
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat() }),
    useState: start => [typeof start === 'function' ? start() : start, () => {}], useRef: start => ({ current: start }), useEffect() {}, useMemo: make => make() })) } }
  new Function(readFileSync(fileURLToPath(new URL('../lib/client.js', import.meta.url)), 'utf8'))()
  calls.length = 0
  const { taskNext, stepWords, WhatNow, FailedHelp, failedHelp, reviewCard, ReviewCard, TRY_AGAIN, SetupCard, toolCheckWords, pageNotice, PAGE_UPDATED } = page
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
  const expand = node => {
    if (!node || typeof node !== 'object') return node
    if (typeof node.type === 'function' && ['WhatNow', 'TryAgain', 'FailedHelp', 'SendBack', 'ReviewCard', 'SetupCard'].includes(node.type.name)) return expand(node.type({ ...node.props, children: node.children }))
    return { ...node, children: (node.children ?? []).map(expand) }
  }
  const all = (node, out = []) => { if (node && typeof node === 'object') { out.push(node); for (const child of node.children ?? []) all(child, out) } return out }
  const text = node => typeof node === 'string' ? node : node && typeof node === 'object' ? (node.children ?? []).map(text).join('') : ''
  const buttons = tree => all(tree).filter(node => node.type === 'button')

  const SIGN_IN = 'The tool it runs on could not sign in. Sign in to that tool again on this computer, then comment on the task to let it try again.'
  const failed = { id: 'T-3', title: 'Count the files', status: 'blocked', assignee: 'Builder', updatedAt: '2026-12-07T12:00:00.000Z',
    failed: { why: 'sign-in', words: SIGN_IN }, note: { by: 'board', at: '2026-12-07T12:00:00.000Z', text: `Builder's run failed: ${SIGN_IN.charAt(0).toLowerCase()}${SIGN_IN.slice(1)}`, more: false } }
  const plain = { ...failed, id: 'T-4', failed: undefined, note: { by: 'Builder', at: '2026-12-07T12:00:00.000Z', text: 'I need the password for the test server.', more: false } }
  const help = failedHelp(failed)
  const waiting = 'The tool needs you to sign in before it can start.'
  const cases = [
    ['failed', failed],
    ['failed and waiting', { ...failed, waiting }],
    ['failed with nobody', { ...failed, assignee: undefined, note: undefined }],
    ['stuck without a failure', plain],
    ['failed and running again', { ...failed, running: 'w9' }],
    ['failed but in review', { ...failed, status: 'in_review' }],
    ['failed but done', { ...failed, status: 'done' }],
    ['failed but cancelled', { ...failed, status: 'cancelled' }],
  ]
  const outcomes = cases.map(([, task]) => taskNext(task))
  const spoken = cases.flatMap(([, task], at) => [outcomes[at].words, ...outcomes[at].steps.map(step => stepWords(step, task))])

  // 1. a task stuck after a failed run leads with Try again
  check('T-21 stuck after a failure repeats the failed-run help', outcomes[0].words === help.words, JSON.stringify(outcomes[0]))
  check('T-21 stuck after a failure: Try again, reply, give, cancel', same(outcomes[0].steps, ['retry', 'reply', 'give', 'cancel']), JSON.stringify(outcomes[0].steps))
  check('T-21 the waiting reason follows word for word', outcomes[1].words === `${help.words} ${waiting}`, outcomes[1].words)
  check('T-21 with nobody on it, Try again still comes first', same(outcomes[2].steps, ['retry', 'give', 'cancel']), JSON.stringify(outcomes[2].steps))
  check('T-21 the retry button says Try again', stepWords('retry', failed) === 'Try again', stepWords('retry', failed))

  // 2. the other task states are as they were
  check('T-21 a stuck task without a failure still asks for a reply', outcomes[3].words === 'Builder is stuck and needs a word from you.' && same(outcomes[3].steps, ['reply', 'give', 'cancel']), JSON.stringify(outcomes[3]))
  check('T-21 a failed task that is running again can only be stopped', outcomes[4].words === 'Builder is working on this now. You do not need to do anything.' && same(outcomes[4].steps, ['stop', 'cancel']), JSON.stringify(outcomes[4]))
  check('T-21 in review is unchanged', same(outcomes[5], { words: 'Builder says this is finished. Check it, then accept it or say what is wrong.', steps: ['accept', 'reply', 'cancel'] }), JSON.stringify(outcomes[5]))
  check('T-21 done is unchanged', same(outcomes[6], { words: 'This task is finished.', steps: ['reopen'] }), JSON.stringify(outcomes[6]))
  check('T-21 cancelled is unchanged', same(outcomes[7], { words: 'This task was cancelled. Nobody is working on it.', steps: ['reopen'] }), JSON.stringify(outcomes[7]))

  // 3. the strip itself: the sentence, the buttons, and one press
  let replies = 0
  const tree = expand(WhatNow({ task: failed, state: { team: [{ name: 'Builder' }, { name: 'Tester' }], now: '2026-12-07T12:10:00.000Z' },
    patch: () => {}, accept: () => {}, stop: () => {}, toReply: () => { replies++ }, done: () => {} }))
  check('T-21 What now: nothing is sent on render', calls.length === 0, JSON.stringify(calls))
  check('T-21 What now shows the failed-run sentence', all(tree).some(node => node.type === 'p' && text(node) === help.words), text(tree))
  const stripButtons = buttons(tree).map(text)
  check('T-21 What now buttons, in order', same(stripButtons, ['Try again', 'Reply to Builder', 'Give it to someone else', 'Cancel this task']), JSON.stringify(stripButtons))
  const mainButtons = buttons(tree).filter(node => node.props['data-main'] === 'true').map(text)
  check('T-21 only Try again is the main button', same(mainButtons, ['Try again']), JSON.stringify(mainButtons))
  buttons(tree).find(node => text(node) === 'Reply to Builder').props.onClick()
  check('T-21 Reply calls the page\'s reply action', replies === 1, String(replies))
  const retry = buttons(tree).find(node => text(node) === 'Try again')
  retry.props.onClick(); retry.props.onClick()
  await new Promise(resolve => setTimeout(resolve, 10))
  check('T-21 a double press on Try again sends one comment request', calls.length === 1 && /\/crew\/api\/tasks\/T-3\/comments\?/.test(calls[0].url) && calls[0].options.method === 'POST' && JSON.parse(calls[0].options.body).text === TRY_AGAIN, JSON.stringify(calls))

  // 4. above the strip the help keeps only what the strip does not show
  const gone = []
  const part = expand(FailedHelp({ task: { ...failed, thread: [{ n: 1, kind: 'run', run: 'w9', text: 'run failed: …\n401 Unauthorized' }] }, go: to => gone.push(to), done: () => {}, above: true }))
  const partButtons = buttons(part).map(text)
  check('T-21 the help above What now does not repeat the sentence', !all(part).some(node => node.type === 'p' && text(node) === help.words), text(part))
  check('T-21 the help above What now keeps settings and the tool\'s words', same(partButtons, ["Open Builder's settings", 'See what the tool said']), JSON.stringify(partButtons))
  buttons(part).find(node => text(node) === "Open Builder's settings").props.onClick()
  check('T-21 the settings still go to the agent', same(gone, [{ tab: 'org', agent: 'Builder' }]), JSON.stringify(gone))
  check('T-21 What now and the help above it hold exactly one Try again', [...buttons(tree), ...buttons(part)].filter(node => text(node) === 'Try again').length === 1)
  const full = expand(FailedHelp({ task: failed, go: () => {}, done: () => {} }))
  check('T-21 on its own the help still says why and offers Try again', all(full).some(node => node.type === 'p' && text(node) === help.words) && buttons(full).some(node => text(node) === 'Try again'), JSON.stringify(buttons(full).map(text)))

  // 5. the other merged features are still there
  const review = { id: 'T-14', title: 'Count the files', status: 'in_review', assignee: 'Tester', updatedAt: '2026-12-07T12:00:00.000Z', says: { by: 'Tester', at: '2026-12-07T12:00:00.000Z', text: 'There are 42 files.', more: false } }
  const reviewTree = expand(ReviewCard({ task: review, state: { now: '2026-12-07T12:10:00.000Z' }, go: () => {} }))
  check('T-21 review cards still offer Accept, Send back… and Open', same(buttons(reviewTree).map(text), ['Accept', 'Send back…', 'Open']), JSON.stringify(buttons(reviewTree).map(text)))
  check('T-21 the failed task\'s card still lists Try again', reviewCard(failed, '2026-12-07T12:10:00.000Z').actions.some(action => action.label === 'Try again'), JSON.stringify(reviewCard(failed, '2026-12-07T12:10:00.000Z')))
  check('T-21 tool checks still hand out their words', toolCheckWords({ code: 'answered' }) === 'Answered. Ready to use.', toolCheckWords({ code: 'answered' }))
  check('T-21 the updated-page notice still shows on a new version', pageNotice(pageNotice(undefined, 'page-one'), 'page-two').show === true && PAGE_UPDATED.startsWith('The Collective has been updated.'), PAGE_UPDATED)
  const setup = expand(SetupCard({ state: { runners: [{ id: 'dsh', label: 'DSH itself', found: true }], dsh: { models: [] }, modelBook: { models: [], uses: [] } }, refresh: () => {}, go: () => {}, close: () => {} }))
  check('T-21 setup still starts by asking which tools are here', all(setup).some(node => /Getting started, 1 of 2/.test(text(node))) && buttons(setup).some(node => text(node) === 'Check these tools'), JSON.stringify(buttons(setup).map(text)))

  // 6. every word a user would see here is plain
  const pageWords = [...spoken, text(tree), text(part), text(full), text(reviewTree)].join(' ')
  check('T-21 these states use words, never an internal status', !/todo|in_progress|in_review|blocked|_|undefined|null/.test(pageWords), pageWords)
  check('T-21 these states name no model, tool or price', !/claude|gpt|codex|gemini|openai|anthropic|\$|price/i.test(pageWords), pageWords)
}

// ==== T-24: main action buttons are not announced as already pressed. ====
{
  let page
  globalThis.window.__ModuleLoader__ = { load: ({ factory }) => { page = factory(() => ({ Fragment: 'fragment',
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat() }),
    useState: start => [typeof start === 'function' ? start() : start, () => {}], useRef: start => ({ current: start }), useEffect() {}, useMemo: make => make() })) } }
  new Function(readFileSync(fileURLToPath(new URL('../lib/client.js', import.meta.url)), 'utf8'))()
  const { TryAgain, ReviewCard, FailedHelp } = page
  const expand = node => {
    if (!node || typeof node !== 'object') return node
    if (typeof node.type === 'function' && ['TryAgain', 'FailedHelp', 'SendBack', 'ReviewCard'].includes(node.type.name)) return expand(node.type({ ...node.props, children: node.children }))
    return { ...node, children: (node.children ?? []).map(expand) }
  }
  const all = (node, out = []) => { if (node && typeof node === 'object') { out.push(node); for (const child of node.children ?? []) all(child, out) } return out }
  const text = node => typeof node === 'string' ? node : node && typeof node === 'object' ? (node.children ?? []).map(text).join('') : ''
  const buttons = tree => all(tree).filter(node => node.type === 'button')
  const mainWithoutPressed = node => node.props['data-main'] === 'true' && !Object.prototype.hasOwnProperty.call(node.props, 'aria-pressed')
  const task = { id: 'T-3', title: 'Count the files', status: 'in_review', assignee: 'Tester', updatedAt: '2026-12-07T12:00:00.000Z', says: { by: 'Tester', text: 'There are 42 files.' } }
  const retry = buttons(expand(TryAgain({ task }))).find(node => text(node) === 'Try again')
  check('T-24 Try again is a main button without aria-pressed', mainWithoutPressed(retry), JSON.stringify(retry.props))
  const failed = { ...task, status: 'blocked', failed: { words: 'The run stopped.' }, note: { text: "Tester's run failed: the run stopped." } }
  const send = buttons(expand(ReviewCard({ task: failed, state: { now: '2026-12-07T12:10:00.000Z' }, go: () => {} }))).find(node => text(node) === 'Send to Tester')
  check('T-24 Send is a main button without aria-pressed', mainWithoutPressed(send), JSON.stringify(send.props))
  const accept = buttons(expand(ReviewCard({ task, state: { now: '2026-12-07T12:10:00.000Z' }, go: () => {} }))).find(node => text(node) === 'Accept')
  check('T-24 Accept is a main button without aria-pressed', mainWithoutPressed(accept), JSON.stringify(accept.props))
  const raw = buttons(expand(FailedHelp({ task: failed, go: () => {}, done: () => {} }))).find(node => text(node) === 'See what the tool said')
  check('T-24 the raw-output button keeps aria-expanded', raw.props['aria-expanded'] === false, JSON.stringify(raw.props))
}

// ==== T-35: the agent's latest words, or why the task stopped, straight under What now. ====
{
  let page
  const calls = []
  globalThis.fetch = async (url, options) => { calls.push({ url, options }); return { ok: true, json: async () => ({}) } }
  globalThis.window.__ModuleLoader__ = { load: ({ factory }) => { page = factory(() => ({ Fragment: 'fragment',
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat() }),
    useState: start => [typeof start === 'function' ? start() : start, () => {}], useRef: start => ({ current: start }), useEffect() {}, useMemo: make => make() })) } }
  new Function(readFileSync(fileURLToPath(new URL('../lib/client.js', import.meta.url)), 'utf8'))()
  const { latestWords, foldWords, LatestWords, reviewCard } = page
  const all = (node, out = []) => { if (node && typeof node === 'object') { out.push(node); for (const child of node.children ?? []) all(child, out) } return out }
  const text = node => typeof node === 'string' ? node : node && typeof node === 'object' ? (node.children ?? []).map(text).join('') : ''
  const now = '2026-12-07T12:30:00.000Z'
  const at = minute => `2026-12-07T12:${String(minute).padStart(2, '0')}:00.000Z`
  const comment = (by, words, minute) => ({ kind: 'comment', by, text: words, at: at(minute) })
  const moved = (words, minute, by = 'Tester') => ({ kind: 'status', by, text: words, at: at(minute) })
  const ready = { id: 'T-3', title: 'Count the files', status: 'in_review', assignee: 'Tester', updatedAt: at(20),
    thread: [comment('owner', 'Please count the files.', 1), comment('Tester', 'Started counting.', 5), comment('Tester', 'There are 42 files.', 10), moved('in progress → in review', 11), comment('owner', 'Thank you.', 15), comment('Manager', 'Looks right to me.', 20)] }

  // 1. the agent's newest message, with its own time
  const said = latestWords(ready)
  check('T-35 ready to check: the agent\'s newest message, its name and its own time', said?.text === 'There are 42 files.' && said.label === 'Tester says' && said.group === 'What Tester said last' && said.at === at(10), JSON.stringify(said))
  { const noted = latestWords({ ...ready, thread: [comment('Tester', 'Started counting.', 5), { kind: 'status', by: 'Tester', at: at(11), text: 'in progress → in review: 42 files, list attached' }] })
    check('what the agent said with the hand-in itself is its latest word', noted?.text === '42 files, list attached' && noted.at === at(11), JSON.stringify(noted)) }
  // 2. in full, however long
  const long = 'word '.repeat(400)
  const full = latestWords({ ...ready, thread: [comment('Tester', long, 10)] })
  check('T-35 a 2,000 character message is given whole, with nothing added', long.length === 2000 && full?.text === long && !full.text.includes('…'), String(full?.text.length))
  // 3. capitals do not matter
  check('T-35 the agent is found whatever the capitals', latestWords({ ...ready, assignee: 'tester' })?.text === 'There are 42 files.' && latestWords({ ...ready, thread: [comment('TESTER', 'Done.', 9)] })?.label === 'TESTER says')
  // 4. stuck, with a reason
  const stuck = { ...ready, status: 'blocked', thread: [comment('Tester', 'Half way there.', 5), moved('in progress → blocked: I need the password', 12)] }
  const why = latestWords(stuck)
  check('T-35 stuck with a reason: Why the task stopped, word for word', why?.label === 'Why the task stopped' && why.group === 'Why this task stopped' && why.text === 'I need the password' && why.at === at(12), JSON.stringify(why))
  // 5. stuck, no reason
  const bare = latestWords({ ...stuck, thread: [comment('Tester', 'Half way there.', 5), moved('in progress → blocked', 12)] })
  check('T-35 stuck with no reason falls back to what the agent said', bare?.label === 'Tester says' && bare.text === 'Half way there.' && bare.at === at(5), JSON.stringify(bare))
  // 6. a failed run has its own help
  check('T-35 stuck after a failed run shows nothing', latestWords({ ...stuck, failed: { why: 'crashed', words: 'The run stopped.' } }) === null)
  // 7. running wins
  check('T-35 nothing while the agent is working', latestWords({ ...ready, running: 'w1' }) === null && latestWords({ ...stuck, running: 'w1' }) === null)
  // 8. every status, with and without an agent
  const statuses = ['todo', 'in_progress', 'in_review', 'blocked', 'done', 'cancelled']
  const results = statuses.flatMap(status => [ready.assignee, undefined].flatMap(assignee => [ready.thread, stuck.thread, []].map(thread => ({ status, got: latestWords({ ...ready, status, assignee, thread }) }))))
  check('T-35 other states show nothing, and what is shown always has plain words',
    results.every(({ status, got }) => (['in_review', 'blocked'].includes(status) || got === null) && (got === null || (got.label && got.text && got.group && !/undefined|null|in_review|blocked|_/.test(`${got.label} ${got.group}`)))), JSON.stringify(results))
  // 9. no thread at all
  let threw = false, card, none, note
  try {
    card = latestWords({ id: 'T-3', status: 'in_review', assignee: 'Tester', says: { by: 'Tester', at: at(10), text: 'There are 42 files.' } })
    none = [latestWords({ id: 'T-3', status: 'in_review', assignee: 'Tester' }), latestWords({ id: 'T-3', status: 'blocked' }), latestWords(undefined), latestWords({})]
    note = latestWords({ id: 'T-3', status: 'blocked', assignee: 'Tester', note: { by: 'Tester', at: at(12), text: 'I need the password' } })
  } catch { threw = true }
  check('T-35 no thread: never throws, uses the words the card has, else nothing', !threw && card?.text === 'There are 42 files.' && card.label === 'Tester says' && none.every(got => got === null) && note?.label === 'Why the task stopped' && note.text === 'I need the password', JSON.stringify({ threw, card, none, note }))
  // 10. the card and the block show the same message
  const withSays = { ...ready, says: { by: 'Tester', at: at(10), text: 'There are 42 files.', more: false } }
  check('T-35 the block and the review card agree on the message', latestWords(withSays).text === reviewCard(withSays, now).text && `${latestWords(withSays).label}:` === reviewCard(withSays, now).label)
  // 11. folding
  const exact = 'a'.repeat(1500), over = 'a'.repeat(1501)
  check('T-35 folding: 1,500 stays whole, 1,501 folds to 1,500, whole never folds',
    foldWords(exact).folded === false && foldWords(exact).shown === exact && foldWords(over).folded === true && foldWords(over).shown.length === 1500 && foldWords(over, true).folded === false && foldWords(over, true).shown === over && foldWords(undefined).shown === '')
  // 12. drawn: a real button that says what it does
  const longTask = { ...ready, thread: [comment('Tester', long, 10)] }
  const folded = LatestWords({ task: longTask, now, whole: false }), open = LatestWords({ task: longTask, now, whole: true })
  const button = tree => all(tree).find(node => node.type === 'button'), words = tree => all(tree).find(node => node.type === 'p')
  check('T-35 drawn: Show the rest / Show less, tied to the text, nothing pressed, nothing sent',
    text(button(folded)) === 'Show the rest' && button(folded).props['aria-expanded'] === false && button(folded).props['aria-controls'] === words(folded).props.id && Boolean(words(folded).props.id) && text(words(folded)).length === 1500
    && text(button(open)) === 'Show less' && button(open).props['aria-expanded'] === true && text(words(open)) === long
    && folded.props.role === 'group' && folded.props['aria-label'] === 'What Tester said last' && text(folded).includes('Tester says') && text(folded).includes('20 minutes ago')
    && ![...all(folded), ...all(open)].some(node => 'aria-pressed' in node.props || 'aria-live' in node.props || node.props.role === 'status' || node.props.autoFocus)
    && !button(LatestWords({ task: ready, now })) && calls.length === 0, JSON.stringify({ button: button(folded)?.props, calls }))
  // 13. drawn for a running task
  check('T-35 drawn: nothing while the agent is working', LatestWords({ task: { ...longTask, running: 'w1' }, now, whole: true }) === null)
}

// ==== T-40: only work for the owner counts, and every collective shows its waiting count. ====
{
  let page
  globalThis.window.__ModuleLoader__ = { load: ({ factory }) => { page = factory(() => ({ Fragment: 'fragment',
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat() }),
    useState: start => [typeof start === 'function' ? start() : start, () => {}], useRef: start => ({ current: start }), useEffect() {}, useMemo: make => make() })) } }
  new Function(readFileSync(fileURLToPath(new URL('../lib/client.js', import.meta.url)), 'utf8'))()
  const { inboxOf, collectiveLabel, Inbox, CompanyPicker, Home, ReviewCard, hearSpoken, asked } = page
  const all = (node, out = []) => { if (node && typeof node === 'object') { out.push(node); for (const child of node.children ?? []) all(child, out) } return out }
  const text = node => typeof node === 'string' || typeof node === 'number' ? String(node) : node && typeof node === 'object' ? (node.children ?? []).map(text).join('') : ''
  const now = '2026-12-07T13:00:00.000Z'
  const ready = { id: 'T-ready', title: 'Ready work', status: 'in_review', assignee: 'Tester', updatedAt: now }
  const owner = { id: 'T-owner', title: 'Owner work', status: 'blocked', parent: 'T-closed', assignee: 'Tester', updatedAt: now, note: { text: 'The parent is closed.' } }
  const handled = { id: 'T-handled', title: 'Handled work', status: 'blocked', parent: 'T-open', withBoss: true, assignee: 'Tester', updatedAt: now, note: { text: 'The boss is dealing with this.' } }
  const pageState = {
    ...state,
    now,
    companies: [
      { id: 'main', name: 'Main', needs: 99 },
      { id: 'zero', name: 'Zero', needs: 0 },
      { id: 'missing', name: 'Missing' },
      { id: 'one', name: 'One', needs: 1 },
      { id: 'two', name: 'Reverse Works', needs: 2 },
    ],
    approvals: [{ id: 'A-1', by: 'Manager', text: 'May I carry on?', status: 'pending' }, { id: 'A-2', status: 'answered' }],
    tasks: [{ id: 'T-closed', status: 'done' }, { id: 'T-open', status: 'in_progress' }, ready, owner, handled],
    agents: [{ name: 'Manager', cli: 'dsh' }],
    team: [{ name: 'Manager', cli: 'dsh' }],
    workers: [],
  }

  const box = inboxOf(pageState)
  check('T-40 inboxOf keeps stuck work without withBoss in Stuck', box.blocked.map(task => task.id).join(',') === 'T-owner', JSON.stringify(box.blocked))
  check('T-40 inboxOf keeps withBoss work reachable in the handled list', box.handled.length === 1 && box.handled[0] === handled)
  check('T-40 inboxOf counts questions, ready work and owner stuck work only', box.needs === 3, JSON.stringify({ needs: box.needs, asks: box.asks.length, review: box.review.length, blocked: box.blocked.length }))
  check('T-40 a closed parent does not hide a stuck part from the owner count', box.blocked.includes(owner) && box.needs === 3)
  const falseMark = inboxOf({ ...pageState, tasks: [...pageState.tasks, { ...owner, id: 'T-false', withBoss: false }] })
  check('T-40 only a true withBoss mark moves work out of Stuck', falseMark.blocked.some(task => task.id === 'T-false') && !falseMark.handled.some(task => task.id === 'T-false'))

  asked(null)
  const spoken = await hearSpoken('what needs me', pageState, { answer: async () => {}, run: async () => {}, off: () => {} })
  check('T-40 the spoken answer uses the same owner-work count', spoken === 'Waiting for you: 1 question, 1 ready to check, 1 stuck. Manager asks: May I carry on? Say approve, deny, or the number of a choice.', spoken)
  asked(null)

  const gone = []
  const inbox = Inbox({ state: pageState, go: to => gone.push(to) })
  const nodes = all(inbox)
  const details = nodes.find(node => node.type === 'details')
  const summary = details && all(details).find(node => node.type === 'summary')
  check('T-40 the handled section is a closed, labelled details section', details && !details.props.open && text(summary) === 'Being handled by their boss (1)', text(details))
  check('T-40 the handled section follows Stuck', nodes.findIndex(node => node.type === 'div' && text(node).startsWith('Stuck1')) < nodes.indexOf(details))
  const handledCard = details?.children.find(node => node?.type === ReviewCard)
  check('T-40 the handled section holds the handled task', handledCard?.props.task === handled)
  const open = handledCard && all(ReviewCard(handledCard.props)).find(node => node.type === 'button' && text(node) === 'Open')
  open?.props.onClick()
  check('T-40 a handled task still opens with one press', JSON.stringify(gone) === JSON.stringify([{ tab: 'tasks', task: 'T-handled' }]), JSON.stringify(gone))
  const withoutHandled = Inbox({ state: { ...pageState, tasks: pageState.tasks.filter(task => task !== handled) }, go: () => {} })
  check('T-40 the handled section is absent at zero', !all(withoutHandled).some(node => node.type === 'details' || text(node).includes('Being handled by their boss')))

  { const { inRank } = page
    const team = [{ name: 'Tester', reportsTo: 'Build-Lead' }, { name: 'Chief' }, { name: 'Writer', reportsTo: 'ideas-lead' }, { name: 'Build-Lead', reportsTo: 'Chief' }, { name: 'Ideas-Lead', reportsTo: 'Chief' }, { name: 'Stray', reportsTo: 'Nobody-Here' }, { name: 'Coder', reportsTo: 'Build-Lead' }]
    const order = inRank(team).map(({ member, depth }) => `${depth}:${member.name}`).join(' ')
    check('agents are listed in the order of the chain of command, each under its boss', order === '0:Chief 1:Build-Lead 2:Tester 2:Coder 1:Ideas-Lead 2:Writer 0:Stray', order)
    const some = inRank(team.filter(member => member.name !== 'Build-Lead'), team).map(({ member, depth }) => `${depth}:${member.name}`).join(' ')
    check('with one agent left out, its people keep their place', some === '0:Chief 2:Tester 2:Coder 1:Ideas-Lead 2:Writer 0:Stray', some)
    const ring = inRank([{ name: 'A', reportsTo: 'B' }, { name: 'B', reportsTo: 'A' }]).map(({ member }) => member.name).join(' ')
    check('agents caught in a circle of bosses are still listed', ring === 'A B', ring) }
  check('a collective with agents at work says so', collectiveLabel(pageState, { ...pageState.companies[4], working: 3 }) === 'Reverse Works — 2 need you · 3 working' && collectiveLabel(pageState, { ...pageState.companies[1], working: 1 }) === 'Zero · 1 working')
  check('T-40 picker label at zero is only the name', collectiveLabel(pageState, pageState.companies[1]) === 'Zero')
  check('T-40 picker label with a missing count is only the name', collectiveLabel(pageState, pageState.companies[2]) === 'Missing')
  check('T-40 picker label at one says needs you', collectiveLabel(pageState, pageState.companies[3]) === 'One — 1 needs you')
  check('T-40 picker label at two says need you', collectiveLabel(pageState, pageState.companies[4]) === 'Reverse Works — 2 need you')
  check('T-40 the open collective uses its own Inbox number, not a stale server count', collectiveLabel(pageState, pageState.companies[0]) === `Main — ${box.needs} need you`)
  const picker = CompanyPicker({ state: pageState, change: () => {} })
  const options = all(picker).filter(node => node.type === 'option').map(text)
  check('T-40 the real picker shows every waiting count and no zero or missing count', JSON.stringify(options) === JSON.stringify(['Main — 3 need you', 'Zero', 'Missing', 'One — 1 needs you', 'Reverse Works — 2 need you', 'New collective…']), JSON.stringify(options))

  const homeState = { ...pageState, agents: [...pageState.agents, { name: 'Paused', paused: true }], modelBook: { models: [{}] } }
  const home = Home({ state: homeState, go: () => {}, actions: { run: () => {} }, refresh: () => {}, change: () => {} })
  const homeButtons = all(home).filter(node => node.type === 'button' && Object.prototype.hasOwnProperty.call(node.props, 'aria-current')).map(text)
  check('T-40 Home collective buttons use the same labels', homeButtons.some(words => words.includes('Reverse Works — 2 need you')) && homeButtons.some(words => words.startsWith('Main — 3 need you')) && homeButtons.some(words => words.startsWith('Zeroyou are here') || words.startsWith('Zeroswitch')), JSON.stringify(homeButtons))
  const needsHead = all(home).find(node => node.type === 'h2' && text(node).startsWith('Needs you'))
  check('T-40 Home agrees with Inbox and does not add handled work or paused agents', text(needsHead).startsWith('Needs you3') && box.needs === 3, text(needsHead))
  check('T-40 Home does not list handled work as needing the owner', !all(home).some(node => node.type === ReviewCard && node.props.task === handled))
  const circlingWorker = { id: 'w-circle', name: 'Worker', member: 'Tester', status: 'running', taskId: 'T-open', startedAt: now, lastAt: now, phase: 'command', phaseAt: now, steps: 9, circling: 9 }
  const circlingHome = Home({ state: { ...pageState, workers: [circlingWorker] }, go: () => {}, actions: { run: () => {} }, refresh: () => {}, change: () => {} })
  check('T-105 (Test-Audit F5) a working agent going round in circles is warned about on the page', text(circlingHome).includes('round in circles'), text(circlingHome))
}

// ==== T-42 feature 3: Home can reopen setup with the saved choices, and paused agents still count as something to see. ====
{
  let page, active
  const calls = []
  globalThis.fetch = async (url, options) => { calls.push({ url, options }); return { ok: true, json: async () => ({}) } }
  globalThis.window.__ModuleLoader__ = { load: ({ factory }) => { page = factory(() => ({ Fragment: 'fragment',
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat() }),
    useState: start => { const at = active.at++; if (!(at in active.hooks)) active.hooks[at] = typeof start === 'function' ? start() : start; return [active.hooks[at], value => { active.hooks[at] = typeof value === 'function' ? value(active.hooks[at]) : value }] },
    useRef: start => { const at = active.at++; if (!(at in active.hooks)) active.hooks[at] = { current: start }; return active.hooks[at] },
    useEffect() {}, useMemo: make => make() })) } }
  new Function(readFileSync(fileURLToPath(new URL('../lib/client.js', import.meta.url)), 'utf8'))()
  const { Home, SetupCard, setPrefs: setPagePrefs } = page
  const all = (node, out = []) => { if (node && typeof node === 'object') { out.push(node); for (const child of node.children ?? []) all(child, out) } return out }
  const text = node => typeof node === 'string' || typeof node === 'number' ? String(node) : node && typeof node === 'object' ? (node.children ?? []).map(text).join('') : ''
  const buttons = tree => all(tree).filter(node => node.type === 'button')
  const mount = Component => { const hooks = []; return props => { active = { hooks, at: 0 }; return Component(props) } }
  const models = [{ cli: 'dsh', model: '' }, { cli: 'dsh', model: 'saved-model' }, { cli: 'two', model: 'typed-model' }]
  const homeState = {
    company: 'main', companies: [{ id: 'main', name: 'Main' }], agents: [], team: [], tasks: [], approvals: [], workers: [], now: '2026-12-07T14:00:00.000Z',
    runners: [{ id: 'dsh', label: 'DSH itself', found: true }, { id: 'two', label: 'Second tool', found: false }, { id: 'three', label: 'Unused tool', found: true }],
    dsh: { models: [{ value: 'saved-model', label: 'Saved model' }] }, modelBook: { models: [], uses: [] },
  }
  const homeProps = state => ({ state, go: () => {}, actions: { run: () => {} }, refresh: () => {}, change: () => {} })
  for (const mode of ['simple', 'full']) {
    setPagePrefs({ mode, hints: { setup: false } })
    const renderHome = mount(Home)
    const home = renderHome(homeProps(homeState))
    check(`T-42 Home setup button is present in ${mode} view after setup was skipped`, buttons(home).some(node => text(node) === 'Set up or check my tools'), text(home))
    check(`T-42 Home explains setup in ${mode} view`, text(home).includes('Choose the tools and models you want to use, or check them again. Nothing starts until you give an agent a task.'), text(home))
  }

  setPagePrefs({ mode: 'simple', hints: { setup: false } })
  const savedState = { ...homeState, modelBook: { models, uses: [] } }
  const renderHome = mount(Home)
  let home = renderHome(homeProps(savedState))
  calls.length = 0
  buttons(home).find(node => text(node) === 'Set up or check my tools').props.onClick()
  home = renderHome(homeProps(savedState))
  const setupNode = all(home).find(node => node.type === SetupCard)
  check('T-42 opening setup shows the existing setup card and sends zero requests', Boolean(setupNode) && calls.length === 0, JSON.stringify(calls))
  setupNode.props.close()
  home = renderHome(homeProps(savedState))
  check('T-42 closing setup returns to Home with the button still there', buttons(home).some(node => text(node) === 'Set up or check my tools'))

  const renderSetup = mount(SetupCard)
  let setup = renderSetup({ state: savedState, refresh: () => {}, go: () => {}, close: () => {} })
  const toolTick = name => all(setup).find(node => node.type === 'label' && text(node).includes(name))?.children.find(node => node?.type === 'input')?.props.checked
  check('T-42 setup opens with saved tools ticked, without choosing an extra found tool', toolTick('DSH itself') === true && toolTick('Second tool') === true && toolTick('Unused tool') === false, text(setup))
  buttons(setup).find(node => text(node) === 'Next').props.onClick()
  setup = renderSetup({ state: savedState, refresh: () => {}, go: () => {}, close: () => {} })
  const savedModelLabel = all(setup).find(node => node.type === 'label' && text(node).includes('Saved model'))
  check('T-42 setup shows the saved known model ticked and the saved typed model intact', savedModelLabel?.children.find(node => node?.type === 'input')?.props.checked === true && all(setup).some(node => node.type === 'input' && node.props.value === 'typed-model'), text(setup))
  check('T-42 moving through the saved setup still starts no tool check', calls.length === 0, JSON.stringify(calls))
  buttons(setup).find(node => text(node) === 'Save 3 to my models').props.onClick()
  await new Promise(resolve => setTimeout(resolve, 10))
  const savedBody = calls.length === 1 ? JSON.parse(calls[0].options.body) : undefined
  check('T-42 saving the same setup again neither wipes nor duplicates tools or models', calls.length === 1 && JSON.stringify(savedBody) === JSON.stringify({ models, uses: [] }), JSON.stringify(calls))

  calls.length = 0
  const paused = { name: 'Paused', paused: true, running: [], cli: 'dsh' }
  const pausedState = { ...savedState, agents: [paused], team: [paused] }
  const renderPausedHome = mount(Home)
  const pausedHome = renderPausedHome(homeProps(pausedState))
  check('T-42 a paused agent keeps its Resume button without a false all-in-order sentence above it', buttons(pausedHome).some(node => text(node) === 'Resume') && !text(pausedHome).includes('Nothing needs you. The collective is in order.'), text(pausedHome))
  const ready = { name: 'Ready', paused: false, running: [], cli: 'dsh' }
  const readyHome = renderPausedHome(homeProps({ ...pausedState, agents: [ready], team: [ready] }))
  check('T-42 the all-in-order sentence still appears when no paused agent is listed', text(readyHome).includes('Nothing needs you. The collective is in order.'), text(readyHome))
}

// ==== T-42 feature 4: plain agent-form labels, screen names and failure recovery; saving is unchanged. ====
{
  let page, active
  const calls = []
  globalThis.fetch = async (url, options) => { calls.push({ url, options }); return { ok: true, json: async () => ({ saved: true }) } }
  globalThis.window.__ModuleLoader__ = { load: ({ factory }) => { page = factory(() => ({ Fragment: 'fragment',
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat() }),
    useState: start => { const at = active.at++; if (!(at in active.hooks)) active.hooks[at] = typeof start === 'function' ? start() : start; return [active.hooks[at], value => { active.hooks[at] = typeof value === 'function' ? value(active.hooks[at]) : value }] },
    useRef: start => { const at = active.at++; if (!(at in active.hooks)) active.hooks[at] = { current: start }; return active.hooks[at] },
    useEffect() {}, useMemo: make => make() })) } }
  new Function(readFileSync(fileURLToPath(new URL('../lib/client.js', import.meta.url)), 'utf8'))()
  const { AgentPanel, OrgTab, TasksTab, LiveTab, failedHelp, taskNext, setPrefs: setPagePrefs } = page
  const all = (node, out = []) => { if (node && typeof node === 'object') { out.push(node); for (const child of node.children ?? []) all(child, out) } return out }
  const text = node => typeof node === 'string' || typeof node === 'number' ? String(node) : node && typeof node === 'object' ? (node.children ?? []).map(text).join('') : ''
  const buttons = tree => all(tree).filter(node => node.type === 'button')
  const mount = Component => { const hooks = []; return props => { active = { hooks, at: 0 }; return Component(props) } }
  const expand = node => {
    if (!node || typeof node !== 'object') return node
    if (typeof node.type === 'function' && node.type.name === 'Fold') return expand(node.type({ ...node.props, children: node.children }))
    return { ...node, children: (node.children ?? []).map(expand) }
  }
  const manager = { name: 'Manager', role: 'Leads', reportsTo: '', cli: 'two', model: 'manager-model', extraArgs: [], stepUp: [], instructions: '', running: [], paused: false }
  const helper = { name: 'Helper', role: 'Checks work', reportsTo: 'Manager', cli: 'two', model: 'chosen-model', extraArgs: ['--careful'], stepUp: [], instructions: 'Check everything.', running: [], paused: false }
  const agentState = {
    company: 'main', companies: [{ id: 'main', name: 'Main' }], agents: [manager, helper], team: [manager, helper], tasks: [], approvals: [], workers: [], now: '2026-12-07T15:00:00.000Z',
    runners: [{ id: 'two', label: 'Second tool' }], clis: ['two'], dsh: { models: [] }, modelBook: { models: [], uses: [] }, rules: [], goals: [], projects: [], statuses: [],
  }
  const agentProps = { name: 'Helper', state: agentState, go: () => {}, refresh: () => {} }
  const simpleLabels = ['What is this agent for?', 'Who does it answer to?', 'Which tool should it use?', 'Which model? (optional)', 'Extra options for the tool']
  const fullLabels = ['Role', 'Reports to', 'Runs on', 'Model', 'Extra flags for the CLI']
  const simpleHints = ['leave empty to use the tool\'s usual model', 'leave empty to use the tool\'s usual model', 'leave empty unless the tool\'s own instructions tell you to add something']
  const fullHints = ['provider:model as DSH knows it — empty for your DSH default', 'leave empty for the CLI\'s own default', 'for example permission flags']
  const savedByView = {}
  for (const mode of ['simple', 'full']) {
    setPagePrefs({ mode })
    const renderAgent = mount(AgentPanel)
    let form = expand(renderAgent(agentProps))
    for (const label of mode === 'simple' ? simpleLabels : fullLabels) check(`T-42 ${mode} agent form keeps the exact label "${label}"`, all(form).some(node => node.type === 'span' && text(node) === label), text(form))
    const otherLabels = mode === 'simple' ? fullLabels : simpleLabels
    check(`T-42 ${mode} agent form does not mix in the other view's labels`, !all(form).some(node => node.type === 'span' && otherLabels.includes(text(node))), text(form))
    const dshHelper = { ...helper, cli: 'dsh' }
    const dshState = { ...agentState, agents: [manager, dshHelper], team: [manager, dshHelper] }
    const dshForm = expand(mount(AgentPanel)({ ...agentProps, state: dshState }))
    const hints = mode === 'simple' ? simpleHints : fullHints
    const placeholder = (tree, value) => all(tree).some(node => node.type === 'input' && node.props.placeholder === value)
    check(mode === 'simple' ? 'T-42 Simple agent hints use plain words' : 'T-42 Full agent hints stay word for word',
      placeholder(dshForm, hints[0]) && placeholder(form, hints[1]) && placeholder(form, hints[2]) && placeholder(dshForm, hints[2]), `${text(dshForm)} ${text(form)}`)
    form = expand(renderAgent(agentProps))
    calls.length = 0
    all(form).find(node => node.type === 'input' && node.props.value === 'Checks work').props.onChange({ target: { value: 'Checks the finished work' } })
    form = expand(renderAgent(agentProps))
    buttons(form).find(node => text(node) === 'Save').props.onClick()
    await new Promise(resolve => setTimeout(resolve, 10))
    savedByView[mode] = calls.length === 1 ? JSON.parse(calls[0].options.body) : undefined
    check(`T-42 ${mode} form saves one ordinary team request`, calls.length === 1 && /\/crew\/api\/team\?/.test(calls[0].url) && calls[0].options.method === 'PUT', JSON.stringify(calls))
  }
  check('T-42 the same input saves an identical agent object in Simple and Full views', JSON.stringify(savedByView.simple) === JSON.stringify(savedByView.full), JSON.stringify(savedByView))
  const savedAgent = savedByView.simple?.team.find(member => member.name === 'Helper')
  check('T-42 wording changes leave saved field names and values alone', savedAgent?.role === 'Checks the finished work' && savedAgent.reportsTo === 'Manager' && savedAgent.cli === 'two' && savedAgent.model === 'chosen-model' && savedAgent.extraArgs === '--careful' && savedAgent.instructions === 'Check everything.', JSON.stringify(savedAgent))

  const emptyState = { ...agentState, agents: [], team: [] }
  for (const mode of ['simple', 'full']) {
    setPagePrefs({ mode })
    const org = text(mount(OrgTab)({ state: emptyState, nav: {}, go: () => {}, refresh: () => {} }))
    const tasks = text(mount(TasksTab)({ state: emptyState, nav: {}, go: () => {} }))
    const live = text(mount(LiveTab)({ state: emptyState, go: () => {} }))
    if (mode === 'simple') {
      check('T-42 Simple empty screens use Agents and Work, not Org and Tasks', org.includes('No agents yet') && org.includes('what it is for') && tasks.includes('No work yet') && tasks.includes('Agents page') && live.includes('Agents page') && !/Org page|No tasks yet|which CLI/.test(`${org} ${tasks} ${live}`), `${org} ${tasks} ${live}`)
    } else {
      check('T-42 Full empty screens keep their technical names', org.includes('which CLI it runs on') && tasks.includes('No tasks yet') && tasks.includes('Org page') && live.includes('Org page'), `${org} ${tasks} ${live}`)
    }
  }

  const failed = { id: 'T-3', status: 'blocked', assignee: 'Helper', failed: { words: 'The tool could not sign in. Sign in again, then comment on the task to let it try again.' } }
  const help = failedHelp(failed)
  check('T-42 a failure with Try again ends with the separate recovery sentence and never asks for a comment', help.words.endsWith('. Then press Try again.') && !/comment/i.test(help.words) && help.actions.some(action => action.label === 'Try again'), help.words)
  const waiting = 'Helper was cut off. Comment on the task to let it carry on.'
  const withoutRetry = taskNext({ id: 'T-4', title: 'Other work', status: 'in_review', assignee: 'Helper', subtasks: [], waiting })
  check('T-42 a reason without Try again stays word for word unchanged', withoutRetry.words.endsWith(waiting) && !withoutRetry.steps.includes('retry'), JSON.stringify(withoutRetry))
}

// ==== T-56: several attempts, keep one — what the owner sees on the page. ====
{
  let page, active, effects = []
  const calls = []
  const ok = (value = {}) => ({ ok: true, json: async () => value })
  const fail = message => ({ ok: false, json: async () => ({ error: message }) })
  let reply = async () => ok()
  globalThis.fetch = async (url, options) => { calls.push({ url, options }); return reply(url, options) }
  globalThis.window.__ModuleLoader__ = { load: ({ factory }) => { page = factory(() => ({ Fragment: 'fragment',
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat() }),
    useState: start => { const at = active.at++, hooks = active.hooks; if (!(at in hooks)) hooks[at] = typeof start === 'function' ? start() : start; return [hooks[at], value => { hooks[at] = typeof value === 'function' ? value(hooks[at]) : value }] },
    useRef: start => { const at = active.at++, hooks = active.hooks; if (!(at in hooks)) hooks[at] = { current: start }; return hooks[at] },
    useEffect: fn => { effects.push(fn) },
    useMemo: make => make() })) } }
  new Function(readFileSync(fileURLToPath(new URL('../lib/client.js', import.meta.url)), 'utf8'))()
  const { attemptChoice, attemptCostWords, attemptStateWords, attemptMs, keepQuestionWords, NewTask, CompareAttempts, TaskDetail, reviewCard, inboxOf, Inbox } = page
  const all = (node, out = []) => { if (node && typeof node === 'object') { out.push(node); for (const child of node.children ?? []) all(child, out) } return out }
  const text = node => typeof node === 'string' || typeof node === 'number' ? String(node) : node && typeof node === 'object' ? (node.children ?? []).map(text).join('') : ''
  const buttons = tree => all(tree).filter(node => node.type === 'button')
  const inputs = tree => all(tree).filter(node => node.type === 'input')
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
  const settle = () => new Promise(resolve => setTimeout(resolve, 10))
  const expand = node => {
    if (!node || typeof node !== 'object') return node
    if (typeof node.type === 'function') return expand(node.type({ ...node.props, children: node.children }))
    return { ...node, children: (node.children ?? []).map(expand) }
  }
  const mount = Component => { const hooks = []; return props => { active = { hooks, at: 0 }; effects = []; return expand(Component(props)) } }
  const runEffects = () => { const waiting = effects; effects = []; return waiting.map(fn => fn()).filter(cleanup => typeof cleanup === 'function') }
  const buttonBy = (tree, words) => buttons(tree).find(node => text(node) === words)
  const labelBy = (tree, words) => all(tree).find(node => node.type === 'label' && text(node).replace(/\s+/g, ' ').trim() === words)
  const agentBox = (tree, name) => all(tree).find(node => node.type === 'label' && all(node).some(child => child?.type === 'input' && child.props.type === 'checkbox') && text(node).includes(name))?.children.find(child => child?.type === 'input' && child.props.type === 'checkbox')
  const attemptCards = tree => all(tree).filter(node => node.type === 'div' && node.props.role === 'group' && /'s attempt$/.test(String(node.props['aria-label'] ?? '')))
  const at = minute => `2026-12-07T12:${String(minute).padStart(2, '0')}:00.000Z`
  const now = at(0)

  // ---- the words that protect the owner: cost, copies, the existing limits
  const costWords = count => `This uses ${count} runs, one for each agent, so it may cost about ${count} times as much as giving it to one agent. It can be more if an agent gives work to its own team.`
  check('T-56 cost words are exact with N filled in', attemptCostWords(2) === costWords(2) && attemptCostWords(3) === costWords(3) && attemptCostWords(4) === costWords(4), JSON.stringify([attemptCostWords(2), attemptCostWords(3), attemptCostWords(4)]))
  check('T-56 cost words invent no money estimate', !/\$|price|dollar|pound|euro/i.test(attemptCostWords(3)), attemptCostWords(3))

  const stateWords = { waiting: 'waiting to start', working: 'still working', finished: 'finished', failed: 'failed', stopped: 'stopped', cancelled: 'cancelled' }
  check('T-56 every attempt state has plain words', Object.entries(stateWords).every(([state, words]) => attemptStateWords({ state }) === words), JSON.stringify(Object.fromEntries(Object.keys(stateWords).map(state => [state, attemptStateWords({ state })]))))
  check('T-56 a settled attempt reads kept or not kept, and an unknown state waits', attemptStateWords({ state: 'finished', kept: true }) === 'kept' && attemptStateWords({ state: 'cancelled', kept: false }) === 'not kept' && attemptStateWords({}) === 'waiting to start', JSON.stringify([attemptStateWords({ state: 'finished', kept: true }), attemptStateWords({ state: 'cancelled', kept: false }), attemptStateWords({})]))

  check('T-56 running time adds the live part only while working',
    attemptMs({ state: 'working', ms: 61000, startedAt: at(0) }, at(1)) === 121000 &&
    attemptMs({ state: 'finished', ms: 61000, startedAt: at(0) }, at(1)) === 61000 &&
    attemptMs({ state: 'working', ms: 1500 }, at(1)) === 1500 &&
    attemptMs({ state: 'working', ms: 1500, startedAt: at(1) }, at(0)) === 1500 &&
    attemptMs({}) === 0,
    JSON.stringify([attemptMs({ state: 'working', ms: 61000, startedAt: at(0) }, at(1)), attemptMs({ state: 'finished', ms: 61000, startedAt: at(0) }, at(1)), attemptMs({})]))

  check('T-56 keep question counts changed files and says what happens to the others', keepQuestionWords({ agent: 'Gamma', files: ['a.js', 'b.js'] }) === 'Its 2 changed files go into your project. All other attempts are cancelled. Their work is saved separately and is not added to your project.', keepQuestionWords({ agent: 'Gamma', files: ['a.js', 'b.js'] }))
  check('T-57 keep question uses goes for one changed file', keepQuestionWords({ agent: 'Gamma', files: ['a.js'] }) === 'Its 1 changed file goes into your project. All other attempts are cancelled. Their work is saved separately and is not added to your project.', keepQuestionWords({ agent: 'Gamma', files: ['a.js'] }))
  check('T-56 keep question handles no files and unknown files', keepQuestionWords({ agent: 'Gamma', files: [] }) === "Gamma's attempt changed no files, so nothing is added to your project. All other attempts are cancelled. Their work is saved separately and is not added to your project." && keepQuestionWords({ agent: 'Gamma' }) === 'Its changed files go into your project. All other attempts are cancelled. Their work is saved separately and is not added to your project.', JSON.stringify([keepQuestionWords({ agent: 'Gamma', files: [] }), keepQuestionWords({ agent: 'Gamma' })]))

  // ---- Try with several agents is offered only where attempts can be kept apart
  const projects = [
    { id: 'P-own', name: 'Own copy project', cwd: '/home/user/own-copy', isolate: true },
    { id: 'P-shared', name: 'Shared project', cwd: '/home/user/shared', isolate: false },
    { id: 'P-nofolder', name: 'No folder project', isolate: true },
    { id: 'P-old', name: 'Old project', cwd: '/home/user/old', isolate: true, archived: true },
  ]
  const team = ['Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon'].map(name => ({ name, role: `${name} work`, cli: 'dsh' }))
  const pageState = { company: 'main', companies: [{ id: 'main', name: 'Main' }], agents: team, team, tasks: [], approvals: [], workers: [], projects, goals: [], statuses: [], now, runners: [], dsh: { models: [] }, cli: ['dsh'], modelBook: { models: [], uses: [] } }
  const allowed = attemptChoice(pageState, 'P-own'), shared = attemptChoice(pageState, 'P-shared'), noFolder = attemptChoice(pageState, 'P-nofolder'), missing = attemptChoice(pageState, 'P-nope'), archived = attemptChoice(pageState, 'P-old')
  check('T-56 several agents are allowed only for an own-copy project with a folder', allowed.allowed === true && allowed.why === '' && allowed.project === projects[0], JSON.stringify(allowed))
  check('T-56 a shared folder is refused in plain words', shared.allowed === false && /own copy/i.test(shared.why) && !/isolate|P-shared|undefined|null|_/.test(shared.why), shared.why)
  check('T-56 a project without a folder is refused in plain words', noFolder.allowed === false && /project folder/i.test(noFolder.why) && !/cwd|undefined|null|_/.test(noFolder.why), noFolder.why)
  check('T-56 a missing or archived project is refused in plain words', missing.allowed === false && /Choose a project/i.test(missing.why) && archived.allowed === false && /Choose a project/i.test(archived.why), JSON.stringify([missing.why, archived.why]))
  check('T-56 the several-agents reasons name no particular tool, model or price', !/claude|gpt|codex|gemini|openai|anthropic|\$|price/i.test([shared.why, noFolder.why, missing.why].join(' ')))

  // ---- New task: one agent stays the default, ticks are bounded, Start sends once
  const newTask = mount(NewTask)
  const newProps = { state: pageState, go: () => {}, presetFor: 'P-own' }
  let tree = newTask(newProps)
  const radios = inputs(tree).filter(node => node.props.type === 'radio')
  check('T-56 one agent is still the default on New task', radios.length === 2 && radios[0].props.checked === true && radios[1].props.checked === false && buttonBy(tree, 'Create task') && !buttonBy(tree, 'Try with several agents'), JSON.stringify(radios.map(radio => radio.props)))
  check('T-56 several agents are offered for an own-copy project with a folder', radios[1].props.disabled === false && !all(tree).some(node => node.type === 'small'), text(tree))

  for (const [project, words] of [['P-shared', /own copy/i], ['P-nofolder', /project folder/i], ['', /Choose a project/i]]) {
    const one = mount(NewTask)({ ...newProps, presetFor: project })
    const several = inputs(one).filter(node => node.props.type === 'radio')[1]
    check(`T-56 several agents is disabled with a plain reason for ${project || 'no project'}`, several.props.disabled === true && words.test(text(one)), `${JSON.stringify(several.props)} ${text(one)}`)
  }

  all(tree).find(node => node.type === 'input' && node.props['aria-label'] === 'Title').props.onChange({ target: { value: 'Try it three ways' } })
  tree = newTask(newProps)
  labelBy(tree, 'Try with several agents').children.find(child => child?.type === 'input').props.onChange()
  tree = newTask(newProps)
  check('T-56 the New task ticks say two to four and show the exact cost and copy words', text(tree).includes('Each extra attempt adds its own run and its own cost. Work an agent hands to its own team adds more cost.') && text(tree).includes('Each attempt gets its own separate copy of your project. Your project stays unchanged until you keep one.'), text(tree))
  check('T-56 the New task ticks say the existing limits apply to every attempt and extra ones wait', text(tree).includes('Your existing budgets, the limit on agents working at once, run time limits and the going-round-in-circles stop apply separately to every attempt. Extra attempts wait their turn.'), text(tree))
  check('T-56 with no ticks Start is disabled and asks for two agents', buttonBy(tree, 'Start attempts')?.props.disabled === true && text(tree).includes('Tick at least two agents.'), text(tree))

  const tick = name => { agentBox(tree, name).props.onChange({ target: { checked: true } }); tree = newTask(newProps) }
  tick('Alpha')
  check('T-56 one tick still cannot start', buttonBy(tree, 'Start attempts')?.props.disabled === true && text(tree).includes('Tick at least two agents.'), text(tree))
  tick('Beta')
  check('T-56 two ticks can start and the cost words use N = 2', buttonBy(tree, 'Start 2 attempts') && buttonBy(tree, 'Start 2 attempts').props.disabled === false && text(tree).includes(costWords(2)), text(tree))
  tick('Gamma'); tick('Delta')
  check('T-56 four ticks start and say four is the most', buttonBy(tree, 'Start 4 attempts')?.props.disabled === false && text(tree).includes('Four at most, so they fit side by side and your computer keeps up.'), text(tree))
  check('T-56 a fifth agent cannot be ticked', agentBox(tree, 'Epsilon').props.disabled === true && agentBox(tree, 'Epsilon').props.checked === false, JSON.stringify(agentBox(tree, 'Epsilon')?.props))
  agentBox(tree, 'Epsilon').props.onChange({ target: { checked: true } })
  tree = newTask(newProps)
  check('T-56 ticking a fifth agent leaves four ticks and no fifth', inputs(tree).filter(node => node.props.type === 'checkbox' && node.props.checked).length === 4 && buttonBy(tree, 'Start 4 attempts') && !agentBox(tree, 'Epsilon').props.checked, JSON.stringify(inputs(tree).filter(node => node.props.type === 'checkbox').map(node => node.props.checked)))

  // Choose agents for me fills two ticks and starts nothing
  const choose = mount(NewTask)
  const chooseProps = { ...newProps, go: to => { throw new Error(`choosing went to ${JSON.stringify(to)}`) } }
  let chooseTree = choose(chooseProps)
  all(chooseTree).find(node => node.type === 'input' && node.props['aria-label'] === 'Title').props.onChange({ target: { value: 'Try it three ways' } })
  chooseTree = choose(chooseProps)
  labelBy(chooseTree, 'Try with several agents').children.find(child => child?.type === 'input').props.onChange()
  chooseTree = choose(chooseProps)
  calls.length = 0
  reply = async url => /attempt-agents/.test(url) ? ok({ agents: ['Beta', 'Gamma'] }) : ok()
  buttonBy(chooseTree, 'Choose agents for me').props.onClick()
  await settle()
  chooseTree = choose(chooseProps)
  check('T-56 Choose agents for me fills two ticks from the server reply', agentBox(chooseTree, 'Beta')?.props.checked === true && agentBox(chooseTree, 'Gamma')?.props.checked === true && /Ticked Beta and Gamma\. You can change the ticks before starting\./.test(text(chooseTree)), text(chooseTree))
  check('T-56 Choose agents for me sends only its one GET and no task-creating request', calls.length === 1 && calls[0].options.method === 'GET' && /\/crew\/api\/attempt-agents\?/.test(calls[0].url) && !calls.some(call => call.options?.method === 'POST'), JSON.stringify(calls))

  calls.length = 0
  const noChoice = mount(NewTask)
  const noChoiceProps = { ...newProps, go: () => {} }
  let noChoiceTree = noChoice(noChoiceProps)
  labelBy(noChoiceTree, 'Try with several agents').children.find(child => child?.type === 'input').props.onChange()
  noChoiceTree = noChoice(noChoiceProps)
  reply = async url => /attempt-agents/.test(url) ? ok({ agents: [], note: 'Two agents that are ready to work could not be found. Only Alpha is ready now. Tick the agents yourself, or try again later.' }) : ok()
  buttonBy(noChoiceTree, 'Choose agents for me').props.onClick()
  await settle()
  noChoiceTree = noChoice(noChoiceProps)
  check('T-56 Choose agents for me shows the server note when none are ready', text(noChoiceTree).includes('Two agents that are ready to work could not be found. Only Alpha is ready now. Tick the agents yourself, or try again later.') && inputs(noChoiceTree).filter(node => node.props.type === 'checkbox' && node.props.checked).length === 0, text(noChoiceTree))
  check('T-56 Choose agents for me with no reply starts no task', !calls.some(call => call.options?.method === 'POST'), JSON.stringify(calls))

  // Start: exactly one POST, with attempts and an attemptKey, disabled while it is on its way
  const start = mount(NewTask)
  let startTree = start(newProps)
  all(startTree).find(node => node.type === 'input' && node.props['aria-label'] === 'Title').props.onChange({ target: { value: 'Try it three ways' } })
  startTree = start(newProps)
  labelBy(startTree, 'Try with several agents').children.find(child => child?.type === 'input').props.onChange()
  startTree = start(newProps)
  agentBox(startTree, 'Alpha').props.onChange({ target: { checked: true } })
  startTree = start(newProps)
  agentBox(startTree, 'Beta').props.onChange({ target: { checked: true } })
  startTree = start(newProps)
  calls.length = 0
  let finishStart
  reply = (url, options) => /\/crew\/api\/tasks\?/.test(url) && options.method === 'POST' ? new Promise(resolve => { finishStart = () => resolve(ok({ id: 'T-100', status: 'in_progress', thread: [] })) }) : ok()
  const started = []
  const startButton = () => buttons(startTree).find(node => text(node) === 'Start 2 attempts')
  startButton().props.onClick(); startButton().props.onClick()
  check('T-56 Start sends exactly one POST with the two attempts and an attemptKey', calls.length === 1 && /\/crew\/api\/tasks\?/.test(calls[0].url) && calls[0].options.method === 'POST' && same(JSON.parse(calls[0].options.body).attempts, ['Alpha', 'Beta']) && typeof JSON.parse(calls[0].options.body).attemptKey === 'string' && JSON.parse(calls[0].options.body).attemptKey.length > 0 && JSON.parse(calls[0].options.body).project === 'P-own' && JSON.parse(calls[0].options.body).assignee === undefined, JSON.stringify(calls))
  startTree = start(newProps)
  check('T-56 Start is disabled and says Starting… while the request runs', buttonBy(startTree, 'Starting…')?.props.disabled === true, JSON.stringify(buttons(startTree).map(node => [text(node), node.props.disabled])))
  finishStart()
  await settle()

  // ---- comparing: fixed order, every plain state, words, time, cost, files, never a merge button
  const attempt = (id, agent, state, more = {}) => ({ id, agent, state, reason: '', says: undefined, startedAt: undefined, ms: 0, costUsd: null, files: null, filesNote: 'Its own copy has not been made yet, so there are no changed files to show.', canKeep: false, ...more })
  const waiting = attempt('T-101', 'Alpha', 'waiting', { reason: 'Waiting to start.' })
  const working = attempt('T-102', 'Beta', 'working', { says: { text: 'Half way there.', at: at(5) }, startedAt: at(0), ms: 61000, costUsd: 0.0123, files: ['src/a.js'] })
  const finished = attempt('T-103', 'Gamma', 'finished', { says: { text: 'It is done.', at: at(1) }, ms: 125000, costUsd: 0.5, files: ['a.js', 'b.js'], canKeep: true })
  const failed = attempt('T-104', 'Delta', 'failed', { reason: 'The tool could not sign in.', ms: 500, files: [] })
  const stopped = attempt('T-105', 'Epsilon', 'stopped', { reason: 'Stopped by you.', ms: 2000, costUsd: 0, filesNote: 'Its changed files cannot be shown right now.' })
  const cancelled = attempt('T-106', 'Zeta', 'cancelled', { reason: 'Not kept: another attempt was kept instead.', ms: 100, files: ['c.js'] })
  const attempts = [waiting, working, finished, failed, stopped, cancelled]
  const startTask = { id: 'T-100', title: 'Try it three ways', status: 'in_review', updatedAt: now, group: { attempts: attempts.map(entry => entry.id), state: 'ended' } }
  const attemptTasks = attempts.map(entry => ({ id: entry.id, title: 'Try it three ways', status: 'in_review', assignee: entry.agent, updatedAt: now, copy: { branch: `collective/${entry.id}`, merged: false } }))
  const compareState = { ...pageState, tasks: [startTask, ...attemptTasks] }
  const endedData = { id: 'T-100', title: 'Try it three ways', state: 'ended', words: 'Every attempt has ended. Compare them and keep the one you want; the project stays unchanged until you do.', attempts }
  const compareProps = data => ({ id: 'T-100', state: compareState, go: () => {}, changed: () => {}, initial: data })
  let compare = mount(CompareAttempts)
  let compareTree = compare(compareProps(endedData))
  calls.length = 0
  let cards = attemptCards(compareTree)
  check('T-56 compare shows one card per attempt in the order they were ticked', same(cards.map(card => card.props['aria-label']), ["Alpha's attempt", "Beta's attempt", "Gamma's attempt", "Delta's attempt", "Epsilon's attempt", "Zeta's attempt"]), JSON.stringify(cards.map(card => card.props['aria-label'])))
  check('T-56 every card names its agent and its plain state', same(cards.map(card => text(all(card).find(node => node.props?.className === 'crew-chip'))), ['waiting to start', 'still working', 'finished', 'failed', 'stopped', 'cancelled']), JSON.stringify(cards.map(card => text(all(card).find(node => node.props?.className === 'crew-chip')))))
  check('T-56 every card shows its reason where there is one', text(cards[0]).includes('Waiting to start.') && text(cards[3]).includes('The tool could not sign in.') && text(cards[4]).includes('Stopped by you.') && text(cards[5]).includes('Not kept: another attempt was kept instead.'), attempts.map(entry => text(cards[attempts.indexOf(entry)])).join(' '))
  check('T-56 each card shows the latest words, or says there are none yet', text(cards[1]).includes('Beta says') && text(cards[1]).includes('Half way there.') && text(cards[2]).includes('Gamma says') && text(cards[2]).includes('It is done.') && text(cards[0]).includes('No words yet.'), text(cards[1]) + text(cards[0]))
  check('T-56 the group explains where it stands', text(compareTree).includes(endedData.words), text(compareTree))
  check('T-56 each card shows its whole-tree running time', cards.every(card => /Running time, including work it gave its team: [0-9]/.test(text(card))) && text(cards[2]).includes('Running time, including work it gave its team: 2m 05s') && text(cards[0]).includes('Running time, including work it gave its team: 0s') && !/Running time.*(NaN|undefined|null)/.test(text(compareTree)), text(cards[2]))
  check('T-56 each card shows the whole-tree cost so far or exactly not reported', all(cards[2]).some(node => node.type === 'p' && text(node) === 'Cost so far, including work it gave its team: $0.500') && all(cards[0]).some(node => node.type === 'p' && text(node) === 'Cost so far, including work it gave its team: not reported') && all(cards[3]).some(node => node.type === 'p' && text(node) === 'Cost so far, including work it gave its team: not reported'), text(cards[2]))
  check('T-56 each card shows how many files changed and their names', text(cards[2]).includes('2 files changed') && text(cards[2]).includes('a.js') && text(cards[2]).includes('b.js') && text(cards[1]).includes('1 file changed') && text(cards[1]).includes('src/a.js'), text(cards[2]))
  check('T-56 each card shows the files note when the names are not known', text(cards[0]).includes('Its own copy has not been made yet, so there are no changed files to show.') && text(cards[4]).includes('Its changed files cannot be shown right now.') && text(cards[3]).includes('No files were changed.'), text(cards[0]))
  check('T-56 compare shows no merge button anywhere', !buttons(compareTree).some(node => /merge/i.test(text(node))), JSON.stringify(buttons(compareTree).map(text)))
  check('T-56 each card has Open this attempt and What changed', cards.every(card => buttons(card).some(node => text(node) === 'Open this attempt') && buttons(card).some(node => text(node) === 'What changed')), JSON.stringify(cards.map(card => buttons(card).map(text))))
  const went = []
  compareTree = compare({ ...compareProps(endedData), go: to => went.push(to) })
  cards = attemptCards(compareTree)
  buttons(cards[2]).find(node => text(node) === 'Open this attempt').props.onClick()
  check('T-56 Open this attempt opens that attempt and sends nothing', same(went, [{ tab: 'tasks', task: 'T-103' }]) && calls.length === 0, JSON.stringify({ went, calls }))
  calls.length = 0
  reply = async url => /\/tasks\/T-103\/changes\?/.test(url) ? ok({ files: [], note: '', diff: '' }) : ok()
  buttons(cards[2]).find(node => text(node) === 'What changed').props.onClick()
  await settle()
  check('T-56 What changed loads only that attempt\'s changes, never a merge', calls.length === 1 && calls[0].options.method === 'GET' && /\/crew\/api\/tasks\/T-103\/changes\?/.test(calls[0].url) && !/merge/i.test(calls[0].url), JSON.stringify(calls))
  check('T-56 compare uses plain words, never an internal state or a named tool', !/todo|in_progress|in_review|blocked|_|undefined|null|claude|gpt|codex|gemini|openai|anthropic|price/i.test(text(compareTree)), text(compareTree))

  const none = { ...endedData, state: 'none_finished', words: 'Every attempt has ended, but none finished its work, so there is nothing to keep. Nothing was put into the project.', attempts: [failed, stopped, cancelled] }
  const noneTree = mount(CompareAttempts)(compareProps(none))
  check('T-56 none finished says nothing was put into the project', text(noneTree).includes('Nothing was put into the project.') && !buttons(noneTree).some(node => text(node) === 'Keep this one'), text(noneTree))
  const endedCard = reviewCard({ ...startTask, group: { attempts: startTask.group.attempts, state: 'none_finished' } }, at(10))
  check('T-56 the ended-group review card says nothing was put into the project', endedCard?.label === '6 attempts to compare' && /Nothing was put into your project\./.test(endedCard.text) && same(endedCard.actions.map(action => action.label), ['Open']), JSON.stringify(endedCard))

  // ---- Stop all and Drop all ask first, and send nothing until the owner confirms
  const runningData = { ...endedData, state: 'running', words: '2 of 2 attempts are still going. You can keep one once every attempt has ended.', attempts: [waiting, working] }
  const stop = mount(CompareAttempts)
  let stopTree = stop(compareProps(runningData))
  calls.length = 0
  check('T-56 Stop all attempts is shown while the group is running', buttonBy(stopTree, 'Stop all attempts') && buttonBy(stopTree, 'Drop all attempts') && text(stopTree).includes(runningData.words), JSON.stringify(buttons(stopTree).map(text)))
  buttonBy(stopTree, 'Stop all attempts').props.onClick()
  stopTree = stop(compareProps(runningData))
  check('T-56 Stop all asks first and sends nothing', calls.length === 0 && text(stopTree).includes('Stop all 2 attempts? Any attempt still working is stopped. What they have done so far is kept so you can still look at it.'), text(stopTree))
  buttonBy(stopTree, 'No, let them work').props.onClick()
  stopTree = stop(compareProps(runningData))
  check('T-56 No, let them work sends nothing and closes the question', calls.length === 0 && !text(stopTree).includes('Stop all 2 attempts?') && buttonBy(stopTree, 'Stop all attempts'), text(stopTree))
  buttonBy(stopTree, 'Drop all attempts').props.onClick()
  stopTree = stop(compareProps(runningData))
  check('T-56 Drop all asks first and sends nothing', calls.length === 0 && text(stopTree).includes("Drop all 2 attempts? Anything still working will stop. Your project stays as it is. The attempts' work is saved separately but is not added to it."), text(stopTree))
  buttonBy(stopTree, 'No, go back').props.onClick()
  stopTree = stop(compareProps(runningData))
  check('T-56 No, go back sends nothing and closes the drop question', calls.length === 0 && !text(stopTree).includes('Drop all 2 attempts?') && buttonBy(stopTree, 'Drop all attempts'), text(stopTree))

  reply = async () => ok({ ...runningData, state: 'ended', words: 'Every attempt has ended. Compare them and keep the one you want; the project stays unchanged until you do.' })
  buttonBy(stopTree, 'Stop all attempts').props.onClick()
  stopTree = stop(compareProps(runningData))
  calls.length = 0
  buttonBy(stopTree, 'Yes, stop them').props.onClick()
  await settle()
  check('T-56 confirming Stop all sends one stop request', calls.length === 1 && calls[0].options.method === 'POST' && /\/crew\/api\/tasks\/T-100\/attempts\/stop\?/.test(calls[0].url), JSON.stringify(calls))

  const drop = mount(CompareAttempts)
  let dropTree = drop(compareProps(runningData))
  reply = async () => ok({ ...runningData, state: 'dropped', words: 'You dropped all attempts. Nothing was put into the project, and their work is kept unmerged on their own branches.' })
  buttonBy(dropTree, 'Drop all attempts').props.onClick()
  dropTree = drop(compareProps(runningData))
  calls.length = 0
  buttonBy(dropTree, 'Yes, drop them all').props.onClick()
  await settle()
  check('T-56 confirming Drop all sends one drop request', calls.length === 1 && calls[0].options.method === 'POST' && /\/crew\/api\/tasks\/T-100\/attempts\/drop\?/.test(calls[0].url), JSON.stringify(calls))
  dropTree = drop(compareProps(runningData))
  check('T-56 Stop all is not shown once every attempt has ended', !buttons(mount(CompareAttempts)(compareProps(endedData))).some(node => text(node) === 'Stop all attempts'), JSON.stringify(buttons(mount(CompareAttempts)(compareProps(endedData))).map(text)))

  // ---- Keep this one: only where it can be kept, confirmed, refused safely, and settled afterwards
  const keep = mount(CompareAttempts)
  let keepTree = keep(compareProps(endedData))
  calls.length = 0
  check('T-56 Keep this one is shown only where canKeep is true', buttons(keepTree).filter(node => text(node) === 'Keep this one').length === 1 && buttons(attemptCards(keepTree)[2]).some(node => text(node) === 'Keep this one') && buttons(attemptCards(keepTree)[1]).every(node => text(node) !== 'Keep this one'), JSON.stringify(attemptCards(keepTree).map(card => buttons(card).map(text))))
  buttons(attemptCards(keepTree)[2]).find(node => text(node) === 'Keep this one').props.onClick()
  keepTree = keep(compareProps(endedData))
  check('T-56 Keep this one asks first, names the agent and says it cannot be undone', text(keepTree).includes("Keep Gamma's work?") && text(keepTree).includes('Its 2 changed files go into your project. All other attempts are cancelled. Their work is saved separately and is not added to your project.') && text(keepTree).includes('This cannot be undone from this page.') && buttonBy(keepTree, 'No, go back') && buttonBy(keepTree, 'Yes, keep this one'), text(keepTree))
  check('T-56 opening the keep question sends nothing', calls.length === 0, JSON.stringify(calls))
  buttonBy(keepTree, 'No, go back').props.onClick()
  keepTree = keep(compareProps(endedData))
  check('T-56 No, go back sends nothing and closes the question', calls.length === 0 && !text(keepTree).includes("Keep Gamma's work?") && buttonBy(attemptCards(keepTree)[2], 'Keep this one'), text(keepTree))

  const keptData = { ...endedData, state: 'kept', kept: 'T-103', words: 'You kept T-103 (Gamma). Its work is in the project; the other attempts were cancelled and their copies removed, and their work is kept unmerged on their own branches.', attempts: endedData.attempts.map(entry => ({ ...entry, kept: entry.id === 'T-103', canKeep: false })) }
  calls.length = 0
  let finishKeep
  reply = (url, options) => /\/crew\/api\/tasks\/T-100\/attempts\/keep\?/.test(url) ? new Promise(resolve => { finishKeep = () => resolve(ok(keptData)) }) : ok()
  buttons(attemptCards(keepTree)[2]).find(node => text(node) === 'Keep this one').props.onClick()
  keepTree = keep(compareProps(endedData))
  buttonBy(keepTree, 'Yes, keep this one').props.onClick()
  check('T-56 Yes, keep this one sends exactly one keep request with that attempt', calls.length === 1 && calls[0].options.method === 'POST' && /\/crew\/api\/tasks\/T-100\/attempts\/keep\?/.test(calls[0].url) && same(JSON.parse(calls[0].options.body), { attempt: 'T-103' }), JSON.stringify(calls))
  keepTree = keep(compareProps(endedData))
  check('T-56 the keep buttons are disabled while the keep request runs', buttonBy(keepTree, 'Keeping…')?.props.disabled === true && buttonBy(keepTree, 'No, go back')?.props.disabled === true, JSON.stringify(buttons(keepTree).map(node => [text(node), node.props.disabled])))
  buttonBy(keepTree, 'Keeping…').props.onClick()
  check('T-56 a double press on Yes, keep this one sends one request', calls.length === 1, JSON.stringify(calls))
  finishKeep()
  await settle()
  keepTree = keep(compareProps(endedData))
  cards = attemptCards(keepTree)
  check('T-56 after keep the cards read kept and not kept', text(all(cards[2]).find(node => node.props?.className === 'crew-chip')) === 'kept' && cards.filter((card, index) => index !== 2).every(card => text(all(card).find(node => node.props?.className === 'crew-chip')) === 'not kept'), JSON.stringify(cards.map(card => text(all(card).find(node => node.props?.className === 'crew-chip')))))
  check('T-56 after keep no keep, stop or drop buttons remain', !buttons(keepTree).some(node => ['Keep this one', 'Stop all attempts', 'Drop all attempts'].includes(text(node))), JSON.stringify(buttons(keepTree).map(text)))

  const refused = 'T-103 (Gamma) did not finish its work, so it cannot be kept. Choose an attempt that finished.'
  const refusal = mount(CompareAttempts)
  let refusalTree = refusal(compareProps(endedData))
  reply = async url => /\/attempts\/keep\?/.test(url) ? fail(refused) : ok()
  buttons(attemptCards(refusalTree)[2]).find(node => text(node) === 'Keep this one').props.onClick()
  refusalTree = refusal(compareProps(endedData))
  calls.length = 0
  buttonBy(refusalTree, 'Yes, keep this one').props.onClick()
  await settle()
  refusalTree = refusal(compareProps(endedData))
  check('T-56 a server refusal is shown and the cards stay', text(refusalTree).includes(refused) && attemptCards(refusalTree).length === 6, text(refusalTree))

  // Loading the compare view only reads: one GET, no merge, no keep
  calls.length = 0
  reply = async url => /\/crew\/api\/tasks\/T-100\/attempts\?/.test(url) ? ok(endedData) : ok()
  const loading = mount(CompareAttempts)
  const loadingTree = loading({ id: 'T-100', state: compareState, go: () => {}, changed: () => {} })
  const cleanups = runEffects()
  check('T-56 loading the compare view sends only GET requests, never a merge or a keep', calls.length === 1 && calls.every(call => call.options.method === 'GET' && /\/crew\/api\/tasks\/T-100\/attempts\?/.test(call.url) && !/merge|keep/.test(call.url)), JSON.stringify(calls))
  await settle()
  cleanups.forEach(cleanup => cleanup())
  const loadedTree = loading({ id: 'T-100', state: compareState, go: () => {}, changed: () => {} })
  check('T-56 the loaded compare view draws its cards', attemptCards(loadedTree).length === 6, String(attemptCards(loadedTree).length))

  // An attempt's own task page links back, and offers no merge of its own
  const attemptPage = { ...attemptTasks[0], status: 'in_review', createdBy: 'you', createdAt: now, thread: [], subtasks: [], attemptOf: 'T-100', project: 'P-own', description: '' }
  const detailState = { ...compareState, tasks: [{ ...startTask, group: { attempts: ['T-101', 'T-102'], state: 'ended' } }, ...attemptTasks] }
  calls.length = 0
  reply = async url => /\/crew\/api\/tasks\/T-101\?/.test(url) ? ok(attemptPage) : ok()
  const detail = mount(TaskDetail)
  const detailTree = detail({ id: 'T-101', state: detailState, go: to => went.push(to), whole: false })
  const detailCleanups = runEffects()
  await settle()
  detailCleanups.forEach(cleanup => cleanup())
  went.length = 0
  const loadedDetail = detail({ id: 'T-101', state: detailState, go: to => went.push(to), whole: false })
  check('T-56 an attempt page links back to its starting task', text(loadedDetail).includes('One of 2 attempts at T-100.') && buttonBy(loadedDetail, 'Compare attempts'), text(loadedDetail))
  buttonBy(loadedDetail, 'Compare attempts').props.onClick()
  check('T-56 the attempt page link opens the starting task', same(went, [{ tab: 'tasks', task: 'T-100' }]), JSON.stringify(went))
  check('T-56 an attempt page has no merge button', !buttons(loadedDetail).some(node => /merge/i.test(text(node))), JSON.stringify(buttons(loadedDetail).map(text)))

  // The Inbox needs the owner once, for the starting task, never once per attempt
  const groupStart = { id: 'T-100', title: 'Try it three ways', status: 'in_review', updatedAt: now, group: { attempts: ['T-101', 'T-102'], state: 'ended' } }
  const groupAttempts = [
    { id: 'T-101', title: 'Try it three ways', status: 'in_review', assignee: 'Alpha', attemptOf: 'T-100', updatedAt: now },
    { id: 'T-102', title: 'Try it three ways', status: 'blocked', assignee: 'Beta', attemptOf: 'T-100', updatedAt: now },
  ]
  const inboxState = { ...pageState, tasks: [groupStart, ...groupAttempts], approvals: [], agents: [], workers: [] }
  const box = inboxOf(inboxState)
  check('T-56 the inbox counts an ended group once, as its starting task', box.review.length === 1 && box.review[0] === groupStart && box.blocked.length === 0 && box.needs === 1, JSON.stringify({ review: box.review.map(task => task.id), blocked: box.blocked.map(task => task.id), needs: box.needs }))
  check('T-56 the inbox never lists an attempt as separate review work', !box.review.some(task => task.attemptOf) && !box.blocked.some(task => task.attemptOf), JSON.stringify({ review: box.review.map(task => task.id), blocked: box.blocked.map(task => task.id) }))
  const inboxTree = expand(Inbox({ state: inboxState, go: to => went.push(to) }))
  check('T-56 the inbox draws one card for the starting task', all(inboxTree).filter(node => node.type === 'div' && node.props.role === 'group' && node.props['aria-label'] === 'T-100 Try it three ways').length === 1 && text(inboxTree).includes('2 attempts to compare') && text(inboxTree).includes('Compare the attempts on the starting task, then keep one or drop them all.'), text(inboxTree))
  check('T-56 the inbox does not show the attempts as separate items', !text(inboxTree).includes('T-101') && !text(inboxTree).includes('T-102'), text(inboxTree))
  went.length = 0
  buttonBy(inboxTree, 'Open').props.onClick()
  check('T-56 the group card opens the starting task', same(went, [{ tab: 'tasks', task: 'T-100' }]), JSON.stringify(went))
  const endedCardText = reviewCard(groupStart, at(10))
  check('T-56 an ended group card asks for the comparison, not several separate reviews', endedCardText?.label === '2 attempts to compare' && endedCardText.text === 'Compare the attempts on the starting task, then keep one or drop them all.' && same(endedCardText.actions.map(action => action.label), ['Open']), JSON.stringify(endedCardText))
}

// ==== T-105 (T-108): what the buttons do — destructive steps ask first, failed replies keep the words, saving keeps spending limits, Give and Accept do the right thing, and the What now strip is announced and focused. From test-audit/Page-Audit.md. ====
{
  let page, active
  const calls = []
  let failNext = false
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options })
    if (failNext) { failNext = false; return { ok: false, status: 500, json: async () => ({ error: 'The server is down' }) } }
    return { ok: true, json: async () => (/tasks\/T-9\?/.test(url) && (options?.method ?? 'GET') === 'GET' ? { id: 'T-9', title: 'Write the report', status: 'blocked', assignee: 'Helper', thread: [], subtasks: [] } : { saved: true }) }
  }
  const realTimeout = globalThis.setTimeout
  globalThis.setTimeout = (fn, ms, ...rest) => ms === 1500 ? 0 : realTimeout(fn, ms, ...rest) // the task page's 1.5 s poll stays off in the test
  globalThis.window.__ModuleLoader__ = { load: ({ factory }) => { page = factory(() => ({ Fragment: 'fragment',
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat() }),
    useState: start => { const hooks = active.hooks, at = active.at++; if (!(at in hooks)) hooks[at] = typeof start === 'function' ? start() : start; return [hooks[at], value => { hooks[at] = typeof value === 'function' ? value(hooks[at]) : value }] },
    useRef: start => { const at = active.at++; if (!(at in active.hooks)) active.hooks[at] = { current: start }; return active.hooks[at] },
    useEffect: fn => { const at = active.at++; if (!(at in active.hooks)) { active.hooks[at] = true; fn() } }, useMemo: make => make() })) } }
  new Function(readFileSync(fileURLToPath(new URL('../lib/client.js', import.meta.url)), 'utf8'))()
  const { WhatNow, AgentPanel, ReviewCard, CompanyPicker, TasksTab } = page
  const all = (node, out = []) => { if (node && typeof node === 'object') { out.push(node); for (const child of node.children ?? []) all(child, out) } return out }
  const text = node => typeof node === 'string' || typeof node === 'number' ? String(node) : node && typeof node === 'object' ? (node.children ?? []).map(text).join('') : ''
  const mount = Component => { const hooks = []; return props => { active = { hooks, at: 0 }; return Component(props) } }
  // child components keep their own hooks between renders
  const kept = new Map()
  const expand = (node, path = 'r') => {
    if (!node || typeof node !== 'object') return node
    if (typeof node.type === 'function') { const key = `${path}/${node.type.name}`; if (!kept.has(key)) kept.set(key, []); const outer = active; active = { hooks: kept.get(key), at: 0 }; const out = node.type({ ...node.props, children: node.children }); active = outer; return expand(out, key) }
    return { ...node, children: (node.children ?? []).map((child, at) => expand(child, `${path}.${at}`)) }
  }
  const button = (tree, words) => all(tree).find(node => node.type === 'button' && text(node) === words)
  const settle = () => new Promise(resolve => realTimeout(resolve, 10))

  // What now: Cancel asks first, and Give hands the task to the person shown in the list
  const team = [{ name: 'Helper' }, { name: 'Checker' }]
  const task = { id: 'T-9', title: 'Write the report', status: 'blocked', assignee: 'Helper', subtasks: [] }
  const patches = []
  const nowProps = { task, state: { team }, patch: change => { patches.push(change); return Promise.resolve() }, accept: () => {}, stop: () => {}, toReply: () => {}, done: () => {} }
  kept.clear(); let renderNow = mount(WhatNow), now = expand(renderNow(nowProps))
  button(now, 'Cancel this task')?.props.onClick(); now = expand(renderNow(nowProps))
  check('T-105 Cancel this task only asks; nothing is changed until Yes', patches.length === 0 && Boolean(button(now, 'Yes, cancel it')), JSON.stringify(patches))
  check('T-105 What now announces where the task stands', all(now).some(node => node.props?.className === 'crew-now-words' && node.props.role === 'status'))
  check('T-105 the cancel question puts the keyboard on No, keep it', Boolean(button(now, 'No, keep it')?.props.ref), JSON.stringify(button(now, 'No, keep it')?.props))
  button(now, 'Yes, cancel it')?.props.onClick()
  check('T-105 Yes, cancel it cancels', JSON.stringify(patches) === JSON.stringify([{ status: 'cancelled' }]), JSON.stringify(patches))
  patches.length = 0; kept.clear(); renderNow = mount(WhatNow); now = expand(renderNow(nowProps))
  button(now, 'Give it to someone else')?.props.onClick(); now = expand(renderNow(nowProps))
  const shown = all(now).find(node => node.type === 'select')?.props.value
  button(now, 'Give')?.props.onClick()
  check('T-105 Give hands the task to the agent shown in the list', shown === 'Checker' && JSON.stringify(patches) === JSON.stringify([{ assignee: 'Checker' }]), JSON.stringify({ shown, patches }))

  // the agent form: saving keeps a pause and every other agent's limits; Remove agent asks first and removes only that agent
  const boss = { name: 'Manager', role: '', reportsTo: '', cli: 'two', model: '', extraArgs: [], stepUp: [], instructions: '', budgetUsd: 5, maxRunsMonth: 10, paused: false }
  const helper = { name: 'Helper', role: 'Checks', reportsTo: 'Manager', cli: 'two', model: '', extraArgs: [], stepUp: [], instructions: '', paused: true, pausedWhy: 'over budget' }
  const agentState = { company: 'main', companies: [{ id: 'main', name: 'Main' }], agents: [boss, helper], team: [boss, helper], tasks: [], approvals: [], workers: [], runners: [{ id: 'two', label: 'Two' }], clis: ['two'], rules: [], goals: [], projects: [], statuses: ['todo', 'in_progress', 'in_review', 'blocked', 'done', 'cancelled'], dsh: { models: [] }, modelBook: { models: [], uses: [] } }
  const agentProps = { name: 'Helper', state: agentState, go: () => {}, refresh: () => {} }
  calls.length = 0; kept.clear()
  button(expand(mount(AgentPanel)(agentProps)), 'Save')?.props.onClick(); await settle()
  const saved = calls.length === 1 ? JSON.parse(calls[0].options.body).team : []
  check('T-105 saving a paused agent keeps it paused', saved.find(m => m.name === 'Helper')?.paused === true && saved.find(m => m.name === 'Helper')?.pausedWhy === 'over budget', JSON.stringify(saved))
  check('T-105 saving one agent keeps the others\' budget and run limits', saved.find(m => m.name === 'Manager')?.budgetUsd === 5 && saved.find(m => m.name === 'Manager')?.maxRunsMonth === 10, JSON.stringify(saved))
  calls.length = 0; kept.clear()
  const renderAgent = mount(AgentPanel); let form = expand(renderAgent(agentProps))
  button(form, 'Remove agent')?.props.onClick(); await settle()
  check('Remove agent asks first: the first press sends nothing', calls.length === 0, String(calls.length))
  form = expand(renderAgent(agentProps))
  check('the question names the agent and offers a way back', Boolean(button(form, 'Yes, remove')) && Boolean(button(form, 'Keep')) && /Remove \S+\? Its role, instructions and limits are lost\./.test(text(form)), text(form).slice(-300))
  button(form, 'Yes, remove')?.props.onClick(); await settle()
  const removed = calls.length ? JSON.parse(calls.at(-1).options.body).team.map(m => m.name) : null
  check('T-105 Remove agent sends only the other agents', JSON.stringify(removed) === JSON.stringify(['Manager']), JSON.stringify(removed))

  // Inbox card Accept marks the task done
  calls.length = 0; kept.clear()
  const review = { id: 'T-9', title: 'Write the report', status: 'in_review', assignee: 'Helper', updatedAt: '2026-12-07T12:00:00.000Z' }
  button(expand(mount(ReviewCard)({ task: review, state: { now: '2026-12-07T12:10:00.000Z' }, go: () => {}, refresh: () => {} })), 'Accept')?.props.onClick(); await settle()
  check('T-105 Accept on a review card marks the task done', calls.length === 1 && calls[0].options.method === 'PATCH' && JSON.parse(calls[0].options.body).status === 'done', JSON.stringify(calls))

  // words the owner typed survive a failed send: on a stuck card and on the task page
  const stuck = { ...review, status: 'blocked', note: { text: 'I need the password.' } }
  const cardProps = { task: stuck, state: { now: '2026-12-07T12:10:00.000Z' }, go: () => {}, refresh: () => {} }
  calls.length = 0; kept.clear()
  const renderCard = mount(ReviewCard); let card = expand(renderCard(cardProps))
  all(card).find(node => node.type === 'input' && /Reply to Helper/.test(node.props['aria-label'] ?? ''))?.props.onChange({ target: { value: 'The password is in the vault' } })
  card = expand(renderCard(cardProps)); failNext = true
  button(card, 'Send to Helper')?.props.onClick(); await settle(); card = expand(renderCard(cardProps))
  check('T-105 a failed reply on a stuck card keeps what the owner typed', all(card).some(node => node.type === 'input' && node.props.value === 'The password is in the vault'), text(card))
  calls.length = 0; kept.clear()
  const tabProps = { state: { ...agentState, tasks: [stuck], approvals: [] }, nav: { tab: 'tasks', task: 'T-9' }, go: () => {} }
  const renderTab = mount(TasksTab); expand(renderTab(tabProps)); await settle()
  let tab = expand(renderTab(tabProps))
  const box = () => all(tab).find(node => node.type === 'textarea' && node.props['aria-label'] === 'Reply')
  box()?.props.onChange({ target: { value: 'Use the staging server' } }); tab = expand(renderTab(tabProps)); failNext = true
  button(tab, 'Send to Helper')?.props.onClick(); await settle(); tab = expand(renderTab(tabProps))
  check('T-105 a failed reply on the task page keeps what the owner typed', box()?.props.value === 'Use the staging server', JSON.stringify(box()?.props.value))

  // deleting a collective asks first
  calls.length = 0; kept.clear()
  const pickState = { company: 'other', companies: [{ id: 'main', name: 'Main' }, { id: 'other', name: 'Other' }], tasks: [], approvals: [], agents: [], workers: [], now: '2026-12-07T12:00:00.000Z' }
  const renderPicker = mount(CompanyPicker); let picker = expand(renderPicker({ state: pickState, change: () => {} }))
  button(picker, 'Delete collective')?.props.onClick(); await settle(); picker = expand(renderPicker({ state: pickState, change: () => {} }))
  check('T-105 Delete collective only asks; nothing is deleted until Yes, delete', calls.length === 0 && Boolean(button(picker, 'Yes, delete')), JSON.stringify(calls))
  globalThis.setTimeout = realTimeout
}

// ==== T-65: page-side repairs for the several-attempts audit. ====
{
  let page, active, effects = []
  const calls = []
  const ok = (value = {}) => ({ ok: true, json: async () => value })
  let reply = async () => ok()
  globalThis.fetch = async (url, options) => { calls.push({ url, options }); return reply(url, options) }
  globalThis.window.__ModuleLoader__ = { load: ({ factory }) => { page = factory(() => ({ Fragment: 'fragment',
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat() }),
    useState: start => { const hooks = active.hooks, at = active.at++; if (!(at in hooks)) hooks[at] = typeof start === 'function' ? start() : start; return [hooks[at], value => { hooks[at] = typeof value === 'function' ? value(hooks[at]) : value }] },
    useRef: start => { const at = active.at++; if (!(at in active.hooks)) active.hooks[at] = { current: start }; return active.hooks[at] },
    useEffect: (fn, deps) => { fn.deps = deps; effects.push(fn) }, useMemo: make => make() })) } }
  new Function(readFileSync(fileURLToPath(new URL('../lib/client.js', import.meta.url)), 'utf8'))()
  const { TaskDetail, interpret, hearSpoken, asked, setPrefs: setPagePrefs } = page
  const all = (node, out = []) => { if (node && typeof node === 'object') { out.push(node); for (const child of node.children ?? []) all(child, out) } return out }
  const text = node => typeof node === 'string' || typeof node === 'number' ? String(node) : node && typeof node === 'object' ? (node.children ?? []).map(text).join('') : ''
  const buttons = tree => all(tree).filter(node => node.type === 'button')
  const buttonBy = (tree, words) => buttons(tree).find(node => text(node) === words)
  const kept = new Map()
  const expand = (node, path = 'r') => {
    if (!node || typeof node !== 'object') return node
    if (typeof node.type === 'function') { const key = `${path}/${node.type.name}`; if (!kept.has(key)) kept.set(key, []); const outer = active; active = { hooks: kept.get(key), at: 0 }; const out = node.type({ ...node.props, children: node.children }); active = outer; return expand(out, key) }
    return { ...node, children: (node.children ?? []).map((child, at) => expand(child, `${path}.${at}`)) }
  }
  const mount = Component => { const hooks = []; return props => { active = { hooks, at: 0 }; effects = []; return expand(Component(props)) } }
  const settle = () => new Promise(resolve => setTimeout(resolve, 10))
  const runEffects = () => { const waiting = effects; effects = []; return waiting.map(fn => fn()).filter(cleanup => typeof cleanup === 'function') }
  setPagePrefs({ mode: 'full' })

  // Finding 5: an open group's attempt is settled only from Compare attempts.
  const acceptWhy = 'T-2 is one of several attempts at T-1, so it is not accepted on its own. Open T-1 and use Compare attempts to keep the one you want.'
  const openAttempt = { id: 'T-2', title: 'Try two ways', status: 'in_review', assignee: 'Alpha', attemptOf: 'T-1', acceptWhy, createdBy: 'you', createdAt: '2026-12-07T12:00:00.000Z', thread: [], subtasks: [] }
  const openStart = { id: 'T-1', title: 'Try two ways', status: 'in_review', group: { attempts: ['T-2', 'T-3'], state: 'ended' } }
  const commandState = { ...state, tasks: [openStart, openAttempt], approvals: [], team: [{ name: 'Alpha', cli: 'dsh' }] }
  const accepted = interpret('accept T-2', commandState)
  check('T-65 finding 5: typed Accept on an open attempt gives the server direction instead', accepted?.kind === 'none' && accepted.say === acceptWhy, JSON.stringify(accepted))
  asked(null)
  const spokenRuns = []
  const spokenAccept = await hearSpoken('accept T-2', commandState, { answer: async () => {}, run: async meaning => { spokenRuns.push(meaning.kind) }, off: () => {} })
  check('T-65 finding 5: spoken Accept gives the same direction and runs nothing', spokenAccept === acceptWhy && spokenRuns.length === 0, JSON.stringify({ spokenAccept, spokenRuns }))
  calls.length = 0
  reply = async url => /\/crew\/api\/tasks\/T-2\?/.test(url) ? ok(openAttempt) : ok()
  kept.clear()
  const openDetail = mount(TaskDetail)
  const openProps = { id: 'T-2', state: { ...commandState, approvals: [], statuses: ['todo', 'in_progress', 'in_review', 'blocked', 'done', 'cancelled'] }, go: () => {}, whole: false }
  openDetail(openProps)
  const openCleanups = runEffects()
  await settle()
  openCleanups.forEach(cleanup => cleanup())
  const openTree = openDetail(openProps)
  check('T-65 finding 5: an open attempt page shows acceptWhy and no Accept button', text(openTree).includes(acceptWhy) && !buttons(openTree).some(node => /^Accept/.test(text(node))) && Boolean(buttonBy(openTree, 'Compare attempts')), text(openTree))

  // Finding 6: a settled attempt, and a part under one, can take a note but cannot be started again.
  const settledAttemptWhy = 'T-2 is one of the attempts at T-1. You have already kept one or dropped them all, so it cannot be reopened or started again. Create a new task to do more work.'
  const settledAttempt = { ...openAttempt, acceptWhy: undefined, settledWhy: settledAttemptWhy, status: 'done' }
  const settledWhy = 'T-4 is part of one of the attempts at T-1. You have already kept one or dropped them all, so it cannot be reopened or started again. Create a new task to do more work.'
  const settledPart = { ...openAttempt, id: 'T-4', parent: 'T-2', attemptOf: undefined, acceptWhy: undefined, settledWhy, status: 'done', assignee: 'Beta' }
  calls.length = 0
  reply = async url => /\/crew\/api\/tasks\/T-2\?/.test(url) ? ok(settledAttempt) : /\/crew\/api\/tasks\/T-4\?/.test(url) ? ok(settledPart) : ok()
  kept.clear()
  const settledDetail = mount(TaskDetail)
  const settledProps = { id: 'T-4', state: { ...commandState, tasks: [openStart, settledAttempt, settledPart], approvals: [], statuses: ['todo', 'in_progress', 'in_review', 'blocked', 'done', 'cancelled'] }, go: () => {}, whole: false }
  const settledAttemptProps = { ...settledProps, id: 'T-2' }
  settledDetail(settledAttemptProps)
  const settledAttemptCleanups = runEffects()
  await settle()
  settledAttemptCleanups.forEach(cleanup => cleanup())
  const settledAttemptTree = settledDetail(settledAttemptProps)
  settledDetail(settledProps)
  const settledCleanups = runEffects()
  await settle()
  settledCleanups.forEach(cleanup => cleanup())
  const settledTree = settledDetail(settledProps)
  check('T-65 finding 6: settled work explains itself and has no reopen, Send-back, status or agent control', [[settledAttemptTree, settledAttemptWhy, 'Alpha'], [settledTree, settledWhy, 'Beta']].every(([tree, why, agent]) => text(tree).includes(why) && !buttonBy(tree, 'Not finished after all') && !buttonBy(tree, `Send to ${agent}`) && !all(tree).some(node => node.type === 'select' && ['Status', 'Assigned to'].includes(node.props['aria-label'])) && text(tree).includes(`given to ${agent}`) && Boolean(buttonBy(tree, 'Add a note'))), `${text(settledAttemptTree)}\n${text(settledTree)}`)
  let settledReply = all(settledTree).find(node => node.type === 'textarea' && node.props['aria-label'] === 'Reply')
  settledReply.props.onChange({ target: { value: 'A quiet note.' } })
  const settledNoteTree = settledDetail(settledProps)
  settledReply = all(settledNoteTree).find(node => node.type === 'textarea' && node.props['aria-label'] === 'Reply')
  calls.length = 0
  settledReply.props.onKeyDown({ key: 'Enter', ctrlKey: true })
  await settle()
  check('T-65 finding 6: the settled reply box offers only a note and Ctrl+Enter wakes nobody', settledReply.props.placeholder === 'Add a note. This choice is final, so nobody is woken.' && calls.length === 1 && JSON.parse(calls[0].options.body).quiet === true, JSON.stringify({ placeholder: settledReply.props.placeholder, calls }))

  // Finding 10: the one server operation decides what stopped; the page repeats only its answer.
  globalThis.window.addEventListener = () => {}
  globalThis.window.removeEventListener = () => {}
  globalThis.document = { hidden: false }
  const stopState = {
    company: 'main', companies: [{ id: 'main', name: 'Main' }], agents: [{ name: 'Manager', cli: 'dsh', running: [] }], team: [{ name: 'Manager', cli: 'dsh' }],
    tasks: [], approvals: [], workers: [{ id: 'w1', status: 'running' }], projects: [], goals: [], routines: [], statuses: ['todo', 'in_progress', 'in_review', 'blocked', 'done', 'cancelled'],
    runners: [], rules: [], dsh: { models: [] }, modelBook: { models: [], uses: [] }, settings: {}, now: '2026-12-07T12:00:00.000Z', voice: { installed: false },
  }
  calls.length = 0
  reply = async url => /\/crew\/api\/state\?/.test(url) ? ok(stopState) : ok()
  const pageHooks = []
  const renderPage = props => { active = { hooks: pageHooks, at: 0 }; effects = []; return page.Page(props) }
  renderPage({})
  const pageCleanups = runEffects()
  await settle()
  pageCleanups.forEach(cleanup => cleanup())
  const pageTree = renderPage({})
  const homeNode = all(pageTree).find(node => node.type === page.Home)
  const stopWords = 'Stopped 1 run and kept 2 tasks from starting. Nothing was added to your project or removed. Comment on a task to let it carry on.'
  calls.length = 0
  reply = async url => /\/crew\/api\/stop-everything\?/.test(url) ? ok({ stopped: 1, held: 2, groups: ['T-1'], words: stopWords }) : ok()
  kept.clear()
  const stopCommand = mount(page.CommandBar)
  const stopProps = { state: stopState, actions: homeNode.props.actions, big: true, focusRef: { current: null }, micRef: { current: null } }
  let stopTree = stopCommand(stopProps)
  all(stopTree).find(node => node.type === 'textarea' && node.props['aria-label'] === 'Say or type what you want').props.onChange({ target: { value: 'stop everything' } })
  stopTree = stopCommand(stopProps)
  buttonBy(stopTree, 'Send').props.onClick()
  await settle()
  stopTree = stopCommand(stopProps)
  check('T-65 finding 10: typed stop everything calls stop-everything once and shows the server words', calls.length === 1 && /\/crew\/api\/stop-everything\?/.test(calls[0].url) && calls[0].options.method === 'POST' && !calls[0].options.body && text(stopTree).includes(stopWords), JSON.stringify({ calls, words: text(stopTree) }))
  calls.length = 0
  asked(null)
  const spokenStop = await hearSpoken('stop everything', stopState, { answer: async () => {}, run: homeNode.props.actions.run, off: () => {} })
  check('T-65 finding 10: spoken stop everything calls the server once and says exactly its words', spokenStop === stopWords && calls.length === 1 && /\/crew\/api\/stop-everything\?/.test(calls[0].url), JSON.stringify({ spokenStop, calls }))
  calls.length = 0
  reply = async () => ({ ok: false, status: 500, json: async () => ({ error: 'The stop could not be completed.' }) })
  let stopFailure = ''
  try { await hearSpoken('stop everything', stopState, { answer: async () => {}, run: homeNode.props.actions.run, off: () => {} }) } catch (error) { stopFailure = String(error.message ?? error) }
  check('T-65 finding 10: a failed stop never reports success', stopFailure === 'The stop could not be completed.' && calls.length === 1, JSON.stringify({ stopFailure, calls }))

  // Finding 11: a lost reply is retried with the same key; edits and success start a fresh submission.
  const startState = { ...stopState, workers: [], agents: [{ name: 'Alpha', cli: 'dsh', running: [] }, { name: 'Beta', cli: 'dsh', running: [] }], team: [{ name: 'Alpha', cli: 'dsh' }, { name: 'Beta', cli: 'dsh' }], projects: [{ id: 'P-own', name: 'Own copies', cwd: '/project', isolate: true }] }
  const startTask = mount(page.NewTask)
  const startProps = { state: startState, go: () => {}, presetFor: 'P-own' }
  let startTree = startTask(startProps)
  const titleInput = tree => all(tree).find(node => node.type === 'input' && node.props['aria-label'] === 'Title')
  const agentTick = (tree, name) => all(tree).find(node => node.type === 'label' && text(node).includes(name))?.children.find(child => child?.type === 'input' && child.props.type === 'checkbox')
  titleInput(startTree).props.onChange({ target: { value: 'Try this safely' } })
  startTree = startTask(startProps)
  all(startTree).find(node => node.type === 'input' && node.props.type === 'radio' && !node.props.checked).props.onChange()
  startTree = startTask(startProps)
  agentTick(startTree, 'Alpha').props.onChange({ target: { checked: true } })
  startTree = startTask(startProps)
  agentTick(startTree, 'Beta').props.onChange({ target: { checked: true } })
  startTree = startTask(startProps)
  const startKeys = []
  reply = async (url, options) => {
    if (!/\/crew\/api\/tasks\?/.test(url)) return ok()
    startKeys.push(JSON.parse(options.body).attemptKey)
    if (startKeys.length <= 3) throw new Error('The reply was lost.')
    return ok({ id: `T-${100 + startKeys.length}`, status: 'in_progress', thread: [] })
  }
  const pressStart = async () => { buttonBy(startTree, 'Start 2 attempts').props.onClick(); await settle(); startTree = startTask(startProps) }
  await pressStart()
  await pressStart()
  check('T-65 finding 11: Start again after a lost reply reuses the same attempt key', startKeys.length === 2 && startKeys[0] === startKeys[1], JSON.stringify(startKeys))
  titleInput(startTree).props.onChange({ target: { value: 'Try this changed submission' } })
  startTree = startTask(startProps)
  await pressStart()
  check('T-65 finding 11: changing the submission renews the attempt key', startKeys.length === 3 && startKeys[2] !== startKeys[1], JSON.stringify(startKeys))
  await pressStart()
  check('T-65 finding 11: the unchanged submission still reuses its key on the successful retry', startKeys.length === 4 && startKeys[3] === startKeys[2], JSON.stringify(startKeys))
  titleInput(startTree).props.onChange({ target: { value: 'A fresh submission' } })
  startTree = startTask(startProps)
  await pressStart()
  check('T-65 finding 11: a success clears the old key before the next submission', startKeys.length === 5 && startKeys[4] !== startKeys[3], JSON.stringify(startKeys))

  // Finding 12 (narrow order): only the exact short order about attempts is refused on the page; anything longer is ordinary work,
  // one task, with a warning first where it could be mistaken for a choice between attempts. Real Enter and real hearSpoken, requests counted.
  const attemptDirection = 'Open T-1 and use Compare attempts to keep, stop or drop them.'
  {
    const savedReply = reply
    reply = async (url, options) => /\/crew\/api\/tasks\?/.test(url) && options?.method === 'POST' ? ok({ id: 'T-500', status: 'in_progress', thread: [] }) : ok()
    const taskSends = () => calls.filter(call => call.options?.method === 'POST' && /\/crew\/api\/tasks\?/.test(call.url))
    const stopEverythingSends = () => calls.filter(call => /\/crew\/api\/stop-everything/.test(call.url))
    const tasks12 = { ...commandState, team: [...commandState.team, { name: 'Manager', cli: 'dsh' }] }
    const enterWords = async words => {
      kept.clear()
      const bar = mount(page.CommandBar), props = { state: tasks12, actions: homeNode.props.actions, big: true, focusRef: { current: null }, micRef: { current: null } }
      let tree = bar(props)
      const box = () => all(tree).find(node => node.type === 'textarea' && node.props['aria-label'] === 'Say or type what you want')
      box().props.onChange({ target: { value: words } })
      tree = bar(props)
      const preview = text(tree), before = taskSends().length
      box().props.onKeyDown({ key: 'Enter', preventDefault() {}, target: { blur() {} } })
      await settle()
      return { preview, before, after: taskSends().length, shown: text(bar(props)) }
    }
    const speak = words => hearSpoken(words, tasks12, { answer: async () => {}, run: homeNode.props.actions.run, off: () => {} })
    // the exact narrow shape: verb, one target, allowed tails only; polite words or an agent name may come first
    for (const words of ['stop all attempts', 'keep T-2', 'drop all attempts', 'keep attempt T-2', 'drop attempt T-2', 'stop attempt 2', 'keep both attempts', 'pick task number 2 please', 'Manager, cancel T-2 now', 'please choose number 2 for me', 'merge attempt number 2 as done']) {
      const meaning = interpret(words, tasks12)
      check(`T-65 finding 12: "${words}" points to Compare attempts instead of making a task`, meaning?.kind === 'none' && meaning.say === attemptDirection, JSON.stringify(meaning))
      calls.length = 0
      const typed = await enterWords(words)
      check(`T-65 finding 12: typed "${words}" with Enter sends no task and shows the direction`, typed.after === 0 && typed.shown.includes(attemptDirection), JSON.stringify({ calls: calls.map(call => `${call.options?.method} ${call.url}`), typed }))
      calls.length = 0
      asked(null)
      const answer = await speak(words)
      check(`T-65 finding 12: spoken "${words}" sends no task and gives the same direction`, answer === attemptDirection && taskSends().length === 0, JSON.stringify({ answer, calls: calls.map(call => `${call.options?.method} ${call.url}`) }))
    }
    // longer or different words that meet the safety net: one task, warned first; spoken waits for yes
    for (const words of ['drop the attempt T-2', 'keep this attempt', 'drop attempts for T-1', 'keep all the attempts', 'keep T-2 right now', 'keep T-2 thanks', 'go with T-2 and drop T-3']) {
      const meaning = interpret(words, tasks12)
      check(`T-65 finding 12: "${words}" is ordinary work with the attempts warning`, meaning?.kind === 'task' && meaning.assignee === 'Manager' && meaning.words === words && /^No attempts will be kept, dropped or stopped\./.test(meaning.caution ?? ''), JSON.stringify(meaning))
      calls.length = 0
      const typed = await enterWords(words)
      check(`T-65 finding 12: typed "${words}" shows the warning with no task, then Enter sends exactly one`, typed.before === 0 && typed.preview.includes(meaning?.caution) && typed.after === 1 && JSON.parse(taskSends()[0].options.body).assignee === 'Manager', JSON.stringify({ calls: calls.map(call => `${call.options?.method} ${call.url}`), typed }))
      calls.length = 0
      asked(null)
      const warning = await speak(words)
      const waited = taskSends().length
      const confirmed = await speak('yes')
      check(`T-65 finding 12: spoken "${words}" warns and sends nothing until yes, then exactly one task`, waited === 0 && warning.includes(meaning?.caution) && /Say yes/.test(warning) && taskSends().length === 1 && JSON.parse(taskSends()[0].options.body).assignee === 'Manager', JSON.stringify({ warning, waited, confirmed, calls: calls.map(call => `${call.options?.method} ${call.url}`) }))
    }
    // different words without any of the order words: one task, no warning; never the attempts direction or stop everything
    for (const words of ['compare attempts', 'compare the attempts', 'compare the attempts and write a short summary', 'halt that attempt', 'abort that attempt', 'kill that attempt']) {
      const meaning = interpret(words, tasks12)
      check(`T-65 finding 12: "${words}" is ordinary work without a warning`, meaning?.kind === 'task' && meaning.kind !== 'stopall' && meaning.assignee === 'Manager' && meaning.words === words && !meaning.caution && stopEverythingSends().length === 0, JSON.stringify(meaning))
      calls.length = 0
      const typed = await enterWords(words)
      check(`T-65 finding 12: typed "${words}" with Enter sends exactly one task`, typed.before === 0 && typed.after === 1 && !typed.preview.includes('No attempts will be') && stopEverythingSends().length === 0, JSON.stringify({ calls: calls.map(call => `${call.options?.method} ${call.url}`), typed }))
    }
    // spoken: four words or more is one task at once; under four words is too short to be an order and is asked again, never refused as an attempt order
    calls.length = 0
    asked(null)
    const spokenLong = await speak('compare the attempts and write a short summary')
    check('T-65 finding 12: spoken "compare the attempts and write a short summary" sends exactly one task with no warning', taskSends().length === 1 && !/No attempts will be/.test(spokenLong), JSON.stringify({ spokenLong, calls: calls.map(call => `${call.options?.method} ${call.url}`) }))
    for (const words of ['compare attempts', 'compare the attempts']) {
      calls.length = 0
      asked(null)
      const answer = await speak(words)
      check(`T-65 finding 12: spoken "${words}" is too short to send and is not the attempts direction`, taskSends().length === 0 && answer !== attemptDirection && /did not catch who/.test(answer), JSON.stringify({ answer, calls: calls.map(call => `${call.options?.method} ${call.url}`) }))
    }
    for (const words of ['halt that attempt', 'abort that attempt', 'kill that attempt']) {
      calls.length = 0
      asked(null)
      const answer = await speak(words)
      check(`T-65 finding 12: spoken "${words}" opens no task, gives no attempts warning and never runs stop everything`, taskSends().length === 0 && stopEverythingSends().length === 0 && answer !== attemptDirection && !/No attempts will be/.test(answer) && /did not catch what to stop/.test(answer), JSON.stringify({ answer, calls: calls.map(call => `${call.options?.method} ${call.url}`) }))
    }
    calls.length = 0
    reply = savedReply
  }
  const workWithAttempt = interpret('tell Tester to attempt the upload again', commandState)
  check('T-65 finding 12: work for an agent containing attempt still becomes a task', workWithAttempt?.kind === 'task' && workWithAttempt.assignee === 'Tester' && workWithAttempt.words === 'Attempt the upload again', JSON.stringify(workWithAttempt))

  // Finding 13: the starting task has no actions the server refuses, and a comparison never offers a stale choice.
  calls.length = 0
  const startDetail = { ...openStart, createdBy: 'you', createdAt: '2026-12-07T12:00:00.000Z', thread: [], subtasks: [] }
  reply = async url => /\/crew\/api\/tasks\/T-1\?/.test(url) ? ok(startDetail) : ok()
  kept.clear()
  const startingDetail = mount(TaskDetail)
  const startingProps = { id: 'T-1', state: { ...commandState, approvals: [], statuses: ['todo', 'in_progress', 'in_review', 'blocked', 'done', 'cancelled'] }, go: () => {}, whole: false }
  startingDetail(startingProps)
  const startingCleanups = runEffects()
  await settle()
  startingCleanups.forEach(cleanup => cleanup())
  const startingTree = startingDetail(startingProps)
  check('T-65 finding 13: a starting task shows status and agent as read-only text and no Accept', !buttonBy(startingTree, 'Accept as done') && !all(startingTree).some(node => node.type === 'select' && ['Status', 'Assigned to'].includes(node.props['aria-label'])) && text(startingTree).includes('given to nobody yet'), text(startingTree))

  const cardAttempts = [
    { id: 'T-2', agent: 'Alpha', state: 'finished', reason: '', ms: 1000, costUsd: 1, files: ['a.js'], canKeep: true },
    { id: 'T-3', agent: 'Beta', state: 'finished', reason: '', ms: 2000, costUsd: 2, files: ['b.js'], canKeep: true },
  ]
  const endedComparison = { id: 'T-1', title: 'Try two ways', state: 'ended', words: 'Every attempt has ended. Compare them and keep one.', attempts: cardAttempts }
  const comparisonState = { ...commandState, tasks: [openStart, { ...openAttempt, acceptWhy: undefined }, { ...openAttempt, id: 'T-3', assignee: 'Beta' }] }
  const comparisonProps = { id: 'T-1', state: comparisonState, go: () => {}, changed: () => {}, initial: endedComparison }
  const cards = tree => all(tree).filter(node => node.type === 'div' && node.props.role === 'group' && /'s attempt$/.test(String(node.props['aria-label'] ?? '')))
  const realTimeout = globalThis.setTimeout
  const delays = []
  globalThis.setTimeout = (fn, ms, ...rest) => { delays.push(ms); return realTimeout(fn, 100000, ...rest) }
  calls.length = 0
  reply = async url => /\/crew\/api\/tasks\/T-1\/attempts\?/.test(url) ? ok(endedComparison) : ok()
  kept.clear()
  const polling = mount(page.CompareAttempts)
  polling(comparisonProps)
  const pollingCleanups = runEffects()
  await new Promise(resolve => realTimeout(resolve, 10))
  pollingCleanups.forEach(cleanup => cleanup())
  globalThis.setTimeout = realTimeout
  check('T-65 finding 13: an ended comparison keeps refreshing while it waits to be settled', delays.includes(5000), JSON.stringify(delays))

  kept.clear()
  const oneQuestion = mount(page.CompareAttempts)
  let questionTree = oneQuestion(comparisonProps)
  buttonBy(cards(questionTree)[0], 'Keep this one').props.onClick()
  questionTree = oneQuestion(comparisonProps)
  buttonBy(cards(questionTree)[1], 'Keep this one').props.onClick()
  questionTree = oneQuestion(comparisonProps)
  check('T-65 finding 13: only one Keep question is open at a time', buttons(questionTree).filter(node => text(node) === 'Yes, keep this one').length === 1 && text(questionTree).includes("Keep Beta's work?") && !text(questionTree).includes("Keep Alpha's work?"), text(questionTree))
  calls.length = 0
  reply = async (url, options) => /\/attempts\/keep\?/.test(url) ? { ok: false, json: async () => ({ error: 'You already kept T-2 (Alpha).' }) } : /\/attempts\?/.test(url) ? ok({ ...endedComparison, state: 'kept', kept: 'T-2', words: 'You kept T-2 (Alpha).', attempts: cardAttempts.map(attempt => ({ ...attempt, canKeep: false, kept: attempt.id === 'T-2' })) }) : ok()
  buttonBy(questionTree, 'Yes, keep this one').props.onClick()
  await settle()
  questionTree = oneQuestion(comparisonProps)
  const refusalCleanups = runEffects()
  await settle()
  refusalCleanups.forEach(cleanup => cleanup())
  questionTree = oneQuestion(comparisonProps)
  check('T-65 finding 13: a refused Keep refreshes and replaced data closes the old question', calls.some(call => call.options.method === 'GET' && /\/crew\/api\/tasks\/T-1\/attempts\?/.test(call.url)) && !buttonBy(questionTree, 'Yes, keep this one') && !buttonBy(questionTree, 'Keep this one') && text(questionTree).includes('You kept T-2 (Alpha).'), JSON.stringify({ calls, words: text(questionTree) }))

  kept.clear()
  const stableQuestion = mount(page.CompareAttempts)
  let stableTree = stableQuestion(comparisonProps)
  buttonBy(cards(stableTree)[0], 'Keep this one').props.onClick()
  stableTree = stableQuestion(comparisonProps)
  const refreshComparison = async next => {
    const load = effects[0], before = effects[1].deps[0]
    reply = async url => /\/crew\/api\/tasks\/T-1\/attempts\?/.test(url) ? ok(next) : ok()
    const cleanup = load()
    await settle()
    cleanup?.()
    stableTree = stableQuestion(comparisonProps)
    const after = effects[1].deps[0]
    if (after !== before) effects[1]() // the stand-in runs this effect only when its data dependency changed
    stableTree = stableQuestion(comparisonProps)
  }
  await refreshComparison(JSON.parse(JSON.stringify(endedComparison)))
  check('T-65 finding 13: an unchanged refresh keeps the open Keep question', Boolean(buttonBy(stableTree, 'Yes, keep this one')) && text(stableTree).includes("Keep Alpha's work?"), text(stableTree))
  if (!buttonBy(stableTree, 'Yes, keep this one')) { buttonBy(cards(stableTree)[0], 'Keep this one').props.onClick(); stableTree = stableQuestion(comparisonProps) }
  await refreshComparison({ ...endedComparison, state: 'kept', kept: 'T-2', words: 'You kept T-2 (Alpha).', attempts: cardAttempts.map(attempt => ({ ...attempt, canKeep: false, kept: attempt.id === 'T-2' })) })
  check('T-65 finding 13: a genuinely changed refresh closes the open Keep question', !buttonBy(stableTree, 'Yes, keep this one') && !buttonBy(stableTree, 'Keep this one') && text(stableTree).includes('You kept T-2 (Alpha).'), text(stableTree))

  const sharedComparison = { ...endedComparison, state: 'running', words: '2 of 2 attempts are still going.' }
  const sharedProps = { ...comparisonProps, initial: sharedComparison }
  const openConfirmations = tree => buttons(tree).filter(node => ['Yes, keep this one', 'Yes, stop them', 'Yes, drop them all'].includes(text(node))).map(text)
  kept.clear()
  const sharedQuestion = mount(page.CompareAttempts)
  let sharedTree = sharedQuestion(sharedProps)
  buttonBy(cards(sharedTree)[0], 'Keep this one').props.onClick()
  sharedTree = sharedQuestion(sharedProps)
  buttonBy(sharedTree, 'Drop all attempts').props.onClick()
  sharedTree = sharedQuestion(sharedProps)
  check('T-65 finding 13: Drop all closes an open Keep question and is the only question', JSON.stringify(openConfirmations(sharedTree)) === JSON.stringify(['Yes, drop them all']) && !text(sharedTree).includes("Keep Alpha's work?"), text(sharedTree))
  buttonBy(cards(sharedTree)[1], 'Keep this one').props.onClick()
  sharedTree = sharedQuestion(sharedProps)
  check('T-65 finding 13: Keep closes an open Drop question and is the only question', JSON.stringify(openConfirmations(sharedTree)) === JSON.stringify(['Yes, keep this one']) && text(sharedTree).includes("Keep Beta's work?") && !text(sharedTree).includes('Drop all 2 attempts?'), text(sharedTree))
  buttonBy(sharedTree, 'Stop all attempts').props.onClick()
  sharedTree = sharedQuestion(sharedProps)
  check('T-65 finding 13: Stop all closes an open Keep question and is the only question', JSON.stringify(openConfirmations(sharedTree)) === JSON.stringify(['Yes, stop them']) && !text(sharedTree).includes("Keep Beta's work?"), text(sharedTree))
  buttonBy(cards(sharedTree)[0], 'Keep this one').props.onClick()
  sharedTree = sharedQuestion(sharedProps)
  check('T-65 finding 13: Keep closes an open Stop question and is the only question', JSON.stringify(openConfirmations(sharedTree)) === JSON.stringify(['Yes, keep this one']) && text(sharedTree).includes("Keep Alpha's work?") && !text(sharedTree).includes('Stop all 2 attempts?'), text(sharedTree))

  // Finding 14: the server's whole-tree figures say so, and not_started has plain words and its reason.
  const notStarted = { id: 'T-4', agent: 'Gamma', state: 'not_started', reason: 'This attempt did not start. Gamma is paused.', ms: 0, costUsd: null, files: null, filesNote: 'Its own copy has not been made yet.', canKeep: false }
  const treeCost = { id: 'T-5', agent: 'Delta', state: 'finished', reason: '', ms: 2000, costUsd: 3.5, files: [], canKeep: false }
  kept.clear()
  const costTree = mount(page.CompareAttempts)({ ...comparisonProps, initial: { ...endedComparison, attempts: [notStarted, treeCost] } })
  const notStartedCard = cards(costTree)[0], treeCostCard = cards(costTree)[1]
  check('T-65 finding 14: not_started is plain and its reason is shown', text(all(notStartedCard).find(node => node.props?.className === 'crew-chip')) === 'did not start' && text(notStartedCard).includes('This attempt did not start. Gamma is paused.') && !text(notStartedCard).includes('not_started'), text(notStartedCard))
  check('T-65 finding 14: cost and time are labelled as including work the attempt gave its team', text(notStartedCard).includes('Running time, including work it gave its team: 0s') && text(notStartedCard).includes('Cost so far, including work it gave its team: not reported') && text(treeCostCard).includes('Running time, including work it gave its team: 2s') && text(treeCostCard).includes('Cost so far, including work it gave its team: $3.50'), text(costTree))

  // Finding 16: a copy left behind is explained in the server's words, never claimed removed by the page.
  const copyLeft = "This attempt's work is still being used in another folder, so its copy was kept. Once that folder stops using it, the copy will be removed automatically."
  const copyWords = 'You kept T-2 (Alpha). Its work is in the project. The copy of T-3 (Beta) could not be removed. No work is lost.'
  const copyData = { ...endedComparison, state: 'kept', kept: 'T-2', words: copyWords, attempts: [{ ...cardAttempts[0], canKeep: false, kept: true }, { ...cardAttempts[1], canKeep: false, kept: false, copyLeft }] }
  kept.clear()
  const copyTree = mount(page.CompareAttempts)({ ...comparisonProps, initial: copyData })
  check('T-65 finding 16: copyLeft is shown and the settled words come from the server', text(copyTree).includes(copyLeft) && text(copyTree).includes(copyWords) && !text(copyTree).includes('Their copies were removed.'), text(copyTree))

  // Finding 17: cost, plurals and the questions at the decision all tell the truth.
  const addedCost = 'Each extra attempt adds its own run and its own cost. Work an agent hands to its own team adds more cost.'
  check('T-65 finding 17: below two ticks the cost wording is general, never zero runs or zero times', page.attemptCostWords(0) === addedCost && page.attemptCostWords(1) === addedCost && !/0 runs|0 times/.test(page.attemptCostWords(0) + page.attemptCostWords(1)), JSON.stringify([page.attemptCostWords(0), page.attemptCostWords(1)]))
  const keepWords = 'Its 2 changed files go into your project. All other attempts are cancelled. Their work is saved separately and is not added to your project.'
  check('T-65 finding 17: Keep says work not kept is saved separately and not added to the project', page.keepQuestionWords({ agent: 'Alpha', files: ['a.js', 'b.js'] }) === keepWords, page.keepQuestionWords({ agent: 'Alpha', files: ['a.js', 'b.js'] }))
  kept.clear()
  const wordingTask = mount(page.NewTask)
  const wordingProps = { state: startState, go: () => {}, presetFor: 'P-own' }
  let wordingTree = wordingTask(wordingProps)
  all(wordingTree).find(node => node.type === 'input' && node.props.type === 'radio' && !node.props.checked).props.onChange()
  wordingTree = wordingTask(wordingProps)
  const startAttempts = buttonBy(wordingTree, 'Start attempts')
  agentTick(wordingTree, 'Alpha').props.onChange({ target: { checked: true } })
  wordingTree = wordingTask(wordingProps)
  check('T-65 finding 17: below two ticks Start has no zero or singular attempt count', startAttempts?.props.disabled === true && buttonBy(wordingTree, 'Start attempts')?.props.disabled === true && !buttons(wordingTree).some(node => /Start [01] attempts/.test(text(node))), buttons(wordingTree).map(text).join(' | '))

  const runningComparison = { ...endedComparison, state: 'running', words: '2 of 2 attempts are still going.', attempts: cardAttempts.map(attempt => ({ ...attempt, state: 'working', canKeep: false })) }
  const runningProps = { ...comparisonProps, initial: runningComparison }
  kept.clear()
  const confirmations = mount(page.CompareAttempts)
  let confirmationTree = confirmations(runningProps)
  buttonBy(confirmationTree, 'Stop all attempts').props.onClick()
  confirmationTree = confirmations(runningProps)
  const stopQuestion = 'Stop all 2 attempts? Any attempt still working is stopped. What they have done so far is kept so you can still look at it.'
  check('T-65 finding 17: Stop says attempts still working are stopped', text(confirmationTree).includes(stopQuestion), text(confirmationTree))
  buttonBy(confirmationTree, 'No, let them work').props.onClick()
  confirmationTree = confirmations(runningProps)
  buttonBy(confirmationTree, 'Drop all attempts').props.onClick()
  confirmationTree = confirmations(runningProps)
  const dropQuestion = "Drop all 2 attempts? Anything still working will stop. Your project stays as it is. The attempts' work is saved separately but is not added to it."
  check('T-65 finding 17: Drop says what stops and that work not kept is not deleted', text(confirmationTree).includes(dropQuestion), text(confirmationTree))

  // ==== T-97: the second audit's page and voice findings (attempts-check/REPORT.md). ====
  const fullStatuses = ['todo', 'in_progress', 'in_review', 'blocked', 'done', 'cancelled']
  const selects = tree => all(tree).filter(node => node.type === 'select' && ['Status', 'Assigned to'].includes(node.props['aria-label']))
  const detailOf = async (task, tasks = [openStart, task]) => {
    calls.length = 0
    reply = async url => new RegExp(`/crew/api/tasks/${task.id}\\?`).test(url) ? ok(task) : ok()
    kept.clear()
    const render = mount(TaskDetail), props = { id: task.id, state: { ...commandState, tasks, approvals: [], statuses: fullStatuses }, go: () => {}, whole: false }
    render(props)
    const cleanups = runEffects()
    await settle()
    cleanups.forEach(cleanup => cleanup())
    return render(props)
  }
  const failedAttempt = { ...openAttempt, status: 'blocked', failed: { words: 'alpha could not sign in to its tool. Comment on the task to let it try again.' }, note: { text: "Alpha's run failed: alpha could not sign in to its tool." } }
  const stuckAttempt = { ...openAttempt, status: 'blocked' }
  const runningAttempt = { ...openAttempt, status: 'in_progress', running: 'w9' }
  const failedTree = await detailOf(failedAttempt), stuckTree = await detailOf(stuckAttempt), runningTree = await detailOf(runningAttempt), handedTree = await detailOf(openAttempt)

  // R1: on an open attempt the status and the agent are words, never a control that can make failed work keepable.
  check('T-97 R1: an open attempt shows status and agent as plain text in the full view, whatever its state', [[failedTree, 'stuck'], [stuckTree, 'stuck'], [runningTree, 'being worked on'], [handedTree, 'ready for you to check']].every(([tree, words]) => selects(tree).length === 0 && text(tree).includes('given to Alpha') && all(tree).some(node => node.props?.className === 'crew-chip' && text(node) === words)), [failedTree, stuckTree, runningTree, handedTree].map(tree => selects(tree).length).join(','))
  const ordinaryTree = await detailOf({ ...openAttempt, id: 'T-9', attemptOf: undefined, acceptWhy: undefined }, [openStart, openAttempt])
  check('T-97 R1: an ordinary task keeps its Status and Assigned to controls in the full view', selects(ordinaryTree).length === 2 && Boolean(buttonBy(ordinaryTree, 'Accept as done')), String(selects(ordinaryTree).length))

  // S5: an open attempt says what failed, that it is stuck or running, and offers Try again; Accept and giving it away are left out.
  const noAcceptOrGive = tree => !buttons(tree).some(node => /^Accept|^Give it to|^Start it again|^Not finished/.test(text(node)))
  check('T-97 S5: a failed open attempt says what failed and offers Try again', text(failedTree).includes("Alpha's run failed: alpha could not sign in to its tool. Then press Try again.") && Boolean(buttonBy(failedTree, 'Try again')) && Boolean(buttonBy(failedTree, 'Reply to Alpha')) && Boolean(buttonBy(failedTree, 'Cancel this task')) && noAcceptOrGive(failedTree), text(failedTree))
  check('T-97 S5: a stuck open attempt says it needs a word from you', text(stuckTree).includes('Alpha is stuck and needs a word from you.') && Boolean(buttonBy(stuckTree, 'Reply to Alpha')) && noAcceptOrGive(stuckTree), text(stuckTree))
  check('T-97 S5: a running open attempt says so and offers Stop the work', text(runningTree).includes('Alpha is working on this now. You do not need to do anything.') && Boolean(buttonBy(runningTree, 'Stop the work')) && noAcceptOrGive(runningTree), text(runningTree))
  check('T-97 S5: acceptWhy is shown only for handed-in work', text(handedTree).includes(acceptWhy) && !buttonBy(handedTree, 'Accept as done') && [failedTree, stuckTree, runningTree].every(tree => !text(tree).includes(acceptWhy)), [failedTree, stuckTree, runningTree].map(tree => text(tree).includes(acceptWhy)).join(','))
  check('T-97 S5: the steps of an open attempt never include accept, give or reopen', [failedAttempt, stuckAttempt, runningAttempt, openAttempt, { ...openAttempt, status: 'cancelled' }, { ...openAttempt, status: 'todo' }].every(task => !page.taskNext(task).steps.some(step => ['accept', 'give', 'reopen'].includes(step))) && page.taskNext({ ...failedAttempt, acceptWhy: undefined }).steps.includes('give') && page.taskNext({ ...openAttempt, acceptWhy: undefined }).steps.includes('accept'), JSON.stringify(page.taskNext(failedAttempt)))

  // R5: why a Keep, Stop or Drop was refused stays on screen through the repair refresh and the 5-second polling, until the next action.
  const copyRefusal = "T-2's work cannot be brought into the project right now because another folder is still using it. Stop using this attempt's work there, then press Keep this one again. Nothing was changed."
  let keepWorks = false
  calls.length = 0
  reply = async url => /\/attempts\/keep\?/.test(url) ? (keepWorks ? ok({ ...endedComparison, state: 'kept', kept: 'T-2', words: 'You kept T-2 (Alpha).', attempts: cardAttempts.map(attempt => ({ ...attempt, canKeep: false, kept: attempt.id === 'T-2' })) }) : { ok: false, json: async () => ({ error: copyRefusal }) }) : /\/attempts\?/.test(url) ? ok(JSON.parse(JSON.stringify(endedComparison))) : ok()
  kept.clear()
  const refusedKeep = mount(page.CompareAttempts)
  let refusedTree = refusedKeep(comparisonProps)
  const pressKeep = async () => { buttonBy(cards(refusedTree)[0], 'Keep this one').props.onClick(); refusedTree = refusedKeep(comparisonProps); buttonBy(refusedTree, 'Yes, keep this one').props.onClick(); await settle(); refusedTree = refusedKeep(comparisonProps) }
  const pollOnce = async () => { const cleanup = effects[0](); await settle(); cleanup?.(); refusedTree = refusedKeep(comparisonProps) }
  await pressKeep()
  check('T-97 R5: a refused Keep shows the server reason', text(refusedTree).includes(copyRefusal), text(refusedTree))
  await pollOnce()
  check('T-97 R5: the refusal survives the refresh the refused action starts', calls.some(call => call.options.method === 'GET' && /\/attempts\?/.test(call.url)) && text(refusedTree).includes(copyRefusal), text(refusedTree))
  await pollOnce()
  await pollOnce()
  check('T-97 R5: the refusal survives the 5-second polling', text(refusedTree).includes(copyRefusal) && Boolean(buttonBy(cards(refusedTree)[0], 'Keep this one')), text(refusedTree))
  let pollFails = true
  const refusalReply = reply
  reply = async (url, options) => pollFails && /\/attempts\?/.test(url) ? { ok: false, json: async () => ({ error: 'The page lost touch.' }) } : refusalReply(url, options)
  await pollOnce()
  check('T-97 R5: a polling error is shown beside the refusal, not in its place', text(refusedTree).includes(copyRefusal) && text(refusedTree).includes('The page lost touch.'), text(refusedTree))
  pollFails = false
  await pollOnce()
  check('T-97 R5: a polling success clears only the polling error', text(refusedTree).includes(copyRefusal) && !text(refusedTree).includes('The page lost touch.'), text(refusedTree))
  keepWorks = true
  await pressKeep()
  check('T-97 R5: the next action clears the old refusal', !text(refusedTree).includes(copyRefusal) && text(refusedTree).includes('You kept T-2 (Alpha).'), text(refusedTree))

  // R4: only the exact narrow order is refused; longer ordinary work warns before typed Enter and waits for spoken yes when it meets the safety net.
  const taskPosts = () => calls.filter(call => call.options?.method === 'POST' && /\/crew\/api\/tasks\?/.test(call.url))
  const voiceState = { ...stopState, workers: [], agents: [{ name: 'Boss', cli: 'dsh', running: [] }, { name: 'W2', reportsTo: 'Boss', cli: 'dsh', running: [] }], team: [{ name: 'Boss', cli: 'dsh' }, { name: 'W2', reportsTo: 'Boss', cli: 'dsh' }],
    tasks: [openStart, openAttempt, { ...openAttempt, id: 'T-3', assignee: 'W2', acceptWhy: acceptWhy.replace('T-2', 'T-3') }, { id: 'T-4', title: 'A part', status: 'in_progress', assignee: 'W2', parent: 'T-2' }, { id: 'T-99', title: 'An ordinary errand', status: 'todo', assignee: 'Boss' }] }
  const typeOrder = async (words, preview = false, inState = voiceState) => {
    kept.clear()
    const bar = mount(page.CommandBar), props = { state: inState, actions: homeNode.props.actions, big: true, focusRef: { current: null }, micRef: { current: null } }
    let tree = bar(props)
    const box = () => all(tree).find(node => node.type === 'textarea' && node.props['aria-label'] === 'Say or type what you want')
    const enter = () => box().props.onKeyDown({ key: 'Enter', preventDefault() {}, target: { blur() {} } })
    box().props.onChange({ target: { value: words } })
    tree = bar(props)
    if (preview) {
      const shown = text(tree), still = box()?.props.value, before = taskPosts().length
      enter()
      await settle()
      return { shown, still, before, after: text(bar(props)) }
    }
    enter()
    await settle()
    return text(bar(props))
  }
  const sayOrder = async (words, inState = voiceState) => { asked(null); return hearSpoken(words, inState, { answer: async () => {}, run: homeNode.props.actions.run, off: () => {} }) }
  reply = async url => /\/crew\/api\/tasks\?/.test(url) ? ok({ id: 'T-500', status: 'in_progress', thread: [] }) : /\/crew\/api\/stop-everything\?/.test(url) ? ok({ words: 'Stopped.' }) : ok()
  const narrowOrders = ['keep T-2 now', 'stop all attempts now', 'keep both attempts', 'keep the attempts', 'keep T-2 for me', 'keep attempt T-2 now', 'drop T-2 for me', 'cancel all attempts', 'merge T-2', 'keep task T-2', 'keep task T-2 please', 'Stop all attempts please', 'please keep T-2 now', 'choose T-2', 'pick T-2 for me', 'okay, keep T-2 for me please', 'I want to keep T-2', 'tell Boss to keep T-2 now', 'tell W2 to keep T-2 now', 'Boss, drop all attempts', 'keep 2', 'keep number 2', 'keep task 2', 'keep task number 2', 'keep attempt 2', 'keep attempt number 2']
  for (const words of narrowOrders) {
    const meaning = interpret(words, voiceState)
    check(`T-97 R4: "${words}" is a narrow refusal and is not a task`, meaning?.kind === 'none' && meaning.say === attemptDirection, JSON.stringify(meaning))
    calls.length = 0
    const shown = await typeOrder(words)
    check(`T-97 R4: typed "${words}" with Enter sends no request at all`, calls.length === 0 && shown.includes(attemptDirection), JSON.stringify({ calls: calls.map(call => call.url), shown }))
    calls.length = 0
    const answer = await sayOrder(words)
    check(`T-97 R4: spoken "${words}" sends no request and gives the direction`, calls.length === 0 && answer === attemptDirection, JSON.stringify({ calls: calls.map(call => call.url), answer }))
  }
  const openCaution = 'No attempts will be kept, dropped or stopped. To do that yourself, open T-1 and use Compare attempts.'
  const checkOrdinaryWithCaution = async (label, words, assignee, inState = voiceState, caution = openCaution) => {
    const meaning = interpret(words, inState)
    check(`${label}: "${words}" is ordinary work with a warning`, meaning?.kind === 'task' && meaning.assignee === assignee && meaning.caution === caution && page.attemptOrder(words, inState) === null, JSON.stringify(meaning))
    calls.length = 0
    const typed = await typeOrder(words, true, inState)
    check(`${label}: typed "${words}" preview warns and sends no task before Enter`, typed.before === 0 && typed.shown.includes(caution) && typed.still === words, JSON.stringify({ before: typed.before, shown: typed.shown, still: typed.still }))
    check(`${label}: typed "${words}" with Enter sends exactly one task`, taskPosts().length === 1 && JSON.parse(taskPosts()[0].options.body).assignee === assignee, JSON.stringify({ posts: taskPosts().map(call => call.options.body), after: typed.after }))
    calls.length = 0
    const warning = await sayOrder(words, inState)
    const before = taskPosts().length
    const confirmed = await sayOrder('yes', inState)
    check(`${label}: spoken "${words}" warns and sends no task before spoken yes`, before === 0 && warning.includes(caution), JSON.stringify({ before, warning }))
    check(`${label}: spoken "${words}" then yes sends exactly one task`, taskPosts().length === 1 && JSON.parse(taskPosts()[0].options.body).assignee === assignee && confirmed === `Given to ${assignee}.`, JSON.stringify({ posts: taskPosts().map(call => call.options.body), confirmed }))
  }
  for (const [words, assignee] of [['drop the failed attempt', 'Boss'], ['stop attempts on T-1', 'Boss'], ['keep the second attempt', 'Boss'], ['keep the attempt by Alpha', 'Boss'], ['keep T-2 right now', 'Boss'], ['keep T-2 thanks', 'Boss']]) await checkOrdinaryWithCaution('T-97 R4', words, assignee)
  for (const [words, assignee] of [['drop them all', 'Boss'], ['keep this one', 'Boss'], ['use T-2', 'Boss'], ['go with T-2', 'Boss'], ['throw away all attempts', 'Boss'], ['discard T-2', 'Boss'], ['keep the first one', 'Boss']]) {
    const meaning = interpret(words, voiceState)
    check(`T-97 R4: "${words}" is a plain task with no warning`, meaning?.kind === 'task' && meaning.assignee === assignee && !meaning.caution && page.attemptOrder(words, voiceState) === null, JSON.stringify(meaning))
    calls.length = 0
    const shown = await typeOrder(words)
    check(`T-97 R4: typed "${words}" sends exactly one task with no warning`, taskPosts().length === 1 && JSON.parse(taskPosts()[0].options.body).assignee === assignee && shown.includes(`Given to ${assignee}`), JSON.stringify({ calls: calls.map(call => call.url), shown }))
  }
  for (const words of ['drop them all', 'keep this one', 'use T-2', 'go with T-2', 'discard T-2']) {
    calls.length = 0
    const bare = await sayOrder(words)
    check(`T-97 R4: short spoken "${words}" sends no task and is not the comparison direction`, taskPosts().length === 0 && bare.includes('I did not catch who that is for') && bare !== attemptDirection, JSON.stringify({ calls: calls.map(call => call.url), bare }))
    calls.length = 0
    const answer = await sayOrder(`tell Boss to ${words}`)
    check(`T-97 R4: spoken "tell Boss to ${words}" sends exactly one task with no warning`, taskPosts().length === 1 && JSON.parse(taskPosts()[0].options.body).assignee === 'Boss' && answer === 'Given to Boss.', JSON.stringify({ calls: calls.map(call => call.url), answer }))
  }
  for (const words of ['throw away all attempts', 'keep the first one']) {
    calls.length = 0
    const answer = await sayOrder(words)
    check(`T-97 R4: spoken "${words}" sends exactly one task with no warning`, taskPosts().length === 1 && JSON.parse(taskPosts()[0].options.body).assignee === 'Boss' && answer === 'Given to Boss.', JSON.stringify({ calls: calls.map(call => call.url), answer }))
  }
  // ordinary work that merely contains the word, or names an ordinary task for an agent, is still a task
  for (const [words, assignee, order] of [['tell W2 to attempt the upload again', 'W2', 'Attempt the upload again'], ['attempt the login fix', 'Boss', 'attempt the login fix'], ['make the login allow three attempts before it locks', 'Boss', 'make the login allow three attempts before it locks'], ['tell W2 to attempt the login fix', 'W2', 'Attempt the login fix'], ['write up what T-2 changed', 'Boss', 'write up what T-2 changed']]) {
    const meaning = interpret(words, voiceState)
    check(`T-97 R4: "${words}" is still a task`, meaning?.kind === 'task' && meaning.assignee === assignee && meaning.words === order, JSON.stringify(meaning))
  }
  calls.length = 0
  const givenTyped = await typeOrder('tell W2 to attempt the upload again')
  check('T-97 R4: typed ordinary work with the word attempt is still sent as one task', taskPosts().length === 1 && JSON.parse(taskPosts()[0].options.body).assignee === 'W2' && givenTyped.includes('Given to W2'), JSON.stringify({ calls: calls.map(call => call.url), givenTyped }))
  calls.length = 0
  const givenSpoken = await sayOrder('tell W2 to attempt the upload again')
  check('T-97 R4: spoken ordinary work with the word attempt is still given', taskPosts().length === 1 && givenSpoken === 'Given to W2.', JSON.stringify({ calls: calls.map(call => call.url), givenSpoken }))
  // T-105: extra words make these ordinary work for W2, with the same warning and confirmation as other safety-net tasks.
  for (const words of ['tell W2 to please keep attempt T-2 for me right now if you can', 'W2, drop T-2 when you get a minute', 'ask W2 to merge T-2 into the main work']) await checkOrdinaryWithCaution('T-105 R4', words, 'W2')
  for (const [words, assignee] of [['tell W2 to attempt the login fix', 'W2'], ['write up what T-2 changed', 'Boss']]) {
    calls.length = 0
    const shown = await typeOrder(words)
    check(`T-105 R4: typed "${words}" is still sent as one task`, taskPosts().length === 1 && JSON.parse(taskPosts()[0].options.body).assignee === assignee && shown.includes(`Given to ${assignee}`), JSON.stringify({ calls: calls.map(call => call.url), shown }))
    calls.length = 0
    const answer = await sayOrder(words)
    check(`T-105 R4: spoken "${words}" is still given`, taskPosts().length === 1 && JSON.parse(taskPosts()[0].options.body).assignee === assignee && answer === `Given to ${assignee}.`, JSON.stringify({ calls: calls.map(call => call.url), answer }))
  }
  check('T-97 R4: the brake is still the brake while attempts are open', ['stop everything', 'stop', 'stop them all', 'halt all'].every(words => interpret(words, voiceState)?.kind === 'stopall'), JSON.stringify(['stop everything', 'stop', 'stop them all', 'halt all'].map(words => interpret(words, voiceState)?.kind)))
  // the second guard, by itself: exact narrow orders are distinct from every kind of ordinary work above
  check('T-97 R4: the guard before a spoken fallback task knows an attempt order from ordinary work', narrowOrders.every(words => page.attemptOrder(words, voiceState)?.kind === 'none') && ['drop the failed attempt', 'stop attempts on T-1', 'keep the second attempt', 'keep the attempt by Alpha', 'keep T-2 right now', 'keep T-2 thanks', 'drop them all', 'keep this one', 'use T-2', 'go with T-2', 'throw away all attempts', 'discard T-2', 'keep the first one', 'attempt the login fix', 'write up what T-2 changed', 'tidy the kitchen'].every(words => page.attemptOrder(words, voiceState) === null), JSON.stringify(['keep T-2 for me', 'drop the failed attempt', 'use T-2'].map(words => page.attemptOrder(words, voiceState))))

  // S6: by voice, Accept on a starting task or on a settled attempt explains itself and sends nothing.
  const settledState = { ...voiceState, tasks: [{ ...openStart, status: 'done', group: { attempts: ['T-2', 'T-3'], state: 'kept', kept: 'T-3' } }, settledAttempt, { ...settledAttempt, id: 'T-3', settledWhy: settledAttemptWhy.replace('T-2', 'T-3') }, settledPart, { id: 'T-99', title: 'An ordinary errand', status: 'in_review', assignee: 'Boss' }] }
  const settledGroupWords = 'You already kept one attempt or dropped them all. Open T-1 to see your choice.'
  const sayIn = async (words, inState) => { asked(null); return hearSpoken(words, inState, { answer: async () => {}, run: homeNode.props.actions.run, off: () => {} }) }
  reply = async () => ok({ id: 'T-500', status: 'done', thread: [] })
  for (const [words, inState, expected] of [['accept T-1', voiceState, attemptDirection], ['accept T-2', settledState, settledAttemptWhy], ['accept T-4', settledState, settledWhy], ['accept T-1', settledState, settledGroupWords]]) {
    const meaning = interpret(words, inState)
    calls.length = 0
    const answer = await sayIn(words, inState)
    check(`T-97 S6: "${words}" ${inState === voiceState ? 'on a starting task' : 'after the choice was made'} explains itself and sends nothing`, meaning?.kind === 'none' && meaning.say === expected && answer === expected && calls.length === 0, JSON.stringify({ meaning, answer, calls: calls.map(call => call.url) }))
  }
  calls.length = 0
  const ordinaryAccept = interpret('accept T-99', settledState)
  await sayIn('accept T-99', settledState)
  check('T-97 S6: Accept on an ordinary task still marks it done', ordinaryAccept?.kind === 'accept' && calls.length === 1 && calls[0].options.method === 'PATCH' && /\/crew\/api\/tasks\/T-99\?/.test(calls[0].url), JSON.stringify({ ordinaryAccept, calls: calls.map(call => call.url) }))

  // M2: a named ordinary task is never pointed to somebody else's group; ancestors resolve; settled groups say so.
  const notAttempt = 'T-99 is not one of several attempts. Name an attempt or its starting task.'
  const direction = (words, inState) => interpret(words, inState)
  check('T-97 M2: a named ordinary task is not pointed to an unrelated group', direction('keep T-99', voiceState)?.kind === 'none' && direction('keep T-99', voiceState).say === notAttempt && direction('drop T-99 for me', voiceState)?.say === notAttempt, JSON.stringify(direction('keep T-99', voiceState)))
  check('T-97 M2: a task number that does not exist is said to be missing', direction('keep T-77', voiceState)?.kind === 'none' && direction('keep T-77', voiceState).say === 'There is no task T-77 in this collective.', JSON.stringify(direction('keep T-77', voiceState)))
  check('T-97 M2: the open group is the fallback only when no task is named', direction('keep both attempts', voiceState)?.say === attemptDirection && direction('drop all attempts', voiceState)?.say === attemptDirection, JSON.stringify(direction('keep both attempts', voiceState)))
  check('T-97 M2: a part under an attempt resolves to the group above it', direction('keep T-4', voiceState)?.say === attemptDirection && direction('drop T-4 now', { ...voiceState, tasks: [{ ...openStart, id: 'T-50' }, ...voiceState.tasks] })?.say === attemptDirection, JSON.stringify(direction('keep T-4', voiceState)))
  check('T-97 M2: a named attempt or part of a settled group gives the settled words', direction('keep T-2', settledState)?.say === settledAttemptWhy && direction('drop T-4', settledState)?.say === settledWhy, JSON.stringify([direction('keep T-2', settledState), direction('drop T-4', settledState)]))
  const settledCaution = 'No attempts will be kept, dropped or stopped. Your choice on T-1 stays as it is.'
  await checkOrdinaryWithCaution('T-97 M2', 'stop attempts on T-1', 'Boss', settledState, settledCaution)
  const noneOpen = 'There are no open attempts. Start a new task with several agents to compare them.'
  check('T-97 M2: with no task named and no open group, it says there are no open attempts', direction('keep all attempts', settledState)?.say === noneOpen && direction('stop all attempts now', { ...voiceState, tasks: [] })?.say === noneOpen && direction('stop all attempts now', { ...voiceState, tasks: [] }).kind === 'none', JSON.stringify(direction('keep all attempts', settledState)))
  for (const words of ['keep T-99', 'keep T-99 now', 'keep all attempts', 'stop all attempts now', 'keep T-77', 'keep T-2', 'drop T-4 now', 'merge T-99']) {
    calls.length = 0
    const answer = await sayIn(words, settledState)
    check(`T-97 M2: spoken "${words}" sends nothing`, calls.length === 0 && Boolean(answer), JSON.stringify({ answer, calls: calls.map(call => call.url) }))
  }

  // M4: the retry key belongs to what is submitted, not to the form: it survives edit-and-change-back and leaving New task.
  const retryKeys = []
  let retryLost = true
  reply = async (url, options) => {
    if (!/\/crew\/api\/tasks\?/.test(url)) return ok()
    retryKeys.push(JSON.parse(options.body).attemptKey)
    if (retryLost) throw new Error('The reply was lost.')
    return ok({ id: `T-${200 + retryKeys.length}`, status: 'in_progress', thread: [] })
  }
  const openNewTask = title => {
    kept.clear()
    const render = mount(page.NewTask), props = { state: startState, go: () => {}, presetFor: 'P-own' }
    let tree = render(props)
    const form = { retitle: value => { titleInput(tree).props.onChange({ target: { value } }); tree = render(props) }, press: async () => { buttonBy(tree, 'Start 2 attempts').props.onClick(); await settle(); tree = render(props) } }
    form.retitle(title)
    all(tree).find(node => node.type === 'input' && node.props.type === 'radio' && !node.props.checked).props.onChange()
    tree = render(props)
    for (const name of ['Alpha', 'Beta']) { agentTick(tree, name).props.onChange({ target: { checked: true } }); tree = render(props) }
    return form
  }
  let retryForm = openNewTask('Paint the fence')
  await retryForm.press()
  retryForm.retitle('Paint the fence blue')
  retryForm.retitle('Paint the fence')
  await retryForm.press()
  check('T-97 M4: editing a field and changing it back keeps the same retry key', retryKeys.length === 2 && Boolean(retryKeys[0]) && retryKeys[0] === retryKeys[1], JSON.stringify(retryKeys))
  retryForm = openNewTask('Paint the fence')
  await retryForm.press()
  check('T-97 M4: leaving New task and coming back keeps the same retry key', retryKeys.length === 3 && retryKeys[2] === retryKeys[0], JSON.stringify(retryKeys))
  retryForm.retitle('Paint the gate')
  await retryForm.press()
  check('T-97 M4: a really changed submission gets a new key', retryKeys.length === 4 && Boolean(retryKeys[3]) && retryKeys[3] !== retryKeys[0], JSON.stringify(retryKeys))
  retryLost = false
  await retryForm.press()
  check('T-97 M4: the unchanged retry that succeeds still uses its key', retryKeys.length === 5 && retryKeys[4] === retryKeys[3], JSON.stringify(retryKeys))
  retryForm = openNewTask('Paint the gate')
  await retryForm.press()
  check('T-97 M4: after a success the same words start a new group with a new key', retryKeys.length === 6 && retryKeys[5] !== retryKeys[4], JSON.stringify(retryKeys))
  // ==== T-112: third-round regression proof (attempts-third/REPORT.md blockers 1, 2, 3, M2 and the client should-fixes). ====
  // Everything goes through the real Enter key of the CommandBar and the real hearSpoken with the Page's own actions.run;
  // only fetch is faked, and requests are counted.
  const patchesTo = id => calls.filter(call => call.options?.method === 'PATCH' && new RegExp(`/crew/api/tasks/${id}\\?`).test(call.url))
  const typeIn = async (words, inState, confirm = false) => {
    kept.clear()
    const bar = mount(page.CommandBar), props = { state: inState, actions: homeNode.props.actions, big: true, focusRef: { current: null }, micRef: { current: null } }
    let tree = bar(props)
    const box = () => all(tree).find(node => node.type === 'textarea' && node.props['aria-label'] === 'Say or type what you want')
    const enter = () => box()?.props.onKeyDown({ key: 'Enter', preventDefault() {}, target: { blur() {} } })
    box().props.onChange({ target: { value: words } })
    tree = bar(props)
    enter()
    await settle()
    tree = bar(props)
    const first = { shown: text(tree), posts: taskPosts().length, still: box()?.props.value }
    if (!confirm) return first
    // the confirmation: a button that says to go ahead anyway, or else Enter again on the same words
    const yes = buttons(tree).find(node => /anyway|^yes\b/i.test(text(node)))
    if (yes) yes.props.onClick(); else enter()
    await settle()
    tree = bar(props)
    return { ...first, after: text(tree) }
  }
  const taskReply = async (url, options) => /\/crew\/api\/tasks\?/.test(url) && options?.method === 'POST' ? ok({ id: 'T-500', status: 'in_progress', thread: [] }) : /\/crew\/api\/stop-everything\?/.test(url) ? ok({ words: 'Stopped.' }) : ok({ id: 'T-500', status: 'done', thread: [] })
  reply = taskReply

  // The owner's narrow order (lib/client.js attemptOrder, attemptCaution): only the exact shape is refused on the page.
  // Anything longer or different is ordinary work: one task, with a warning first when it meets the safety net.
  const cautionWords = /No attempts will be kept, dropped or stopped/
  const asSpoken = words => /^(boss|w2|tell )/i.test(words) ? words : `tell Boss to ${words}`
  // typed: the warning shows in the bar before Enter and nothing is sent; Enter on the warned words is the owner going ahead
  const typeWarned = async (words, inState) => {
    kept.clear()
    const bar = mount(page.CommandBar), props = { state: inState, actions: homeNode.props.actions, big: true, focusRef: { current: null }, micRef: { current: null } }
    let tree = bar(props)
    const box = () => all(tree).find(node => node.type === 'textarea' && node.props['aria-label'] === 'Say or type what you want')
    box().props.onChange({ target: { value: words } })
    tree = bar(props)
    const preview = text(tree), before = taskPosts().length
    box().props.onKeyDown({ key: 'Enter', preventDefault() {}, target: { blur() {} } })
    await settle()
    tree = bar(props)
    return { preview, before, after: taskPosts().length, shown: text(tree) }
  }
  // spoken: the warning is said and nothing is sent; "yes" straight after sends it
  const sayWarned = async (words, inState) => {
    asked(null)
    const warning = await hearSpoken(words, inState, { answer: async () => {}, run: homeNode.props.actions.run, off: () => {} })
    const before = taskPosts().length
    const confirmed = await hearSpoken('yes', inState, { answer: async () => {}, run: homeNode.props.actions.run, off: () => {} })
    return { warning, before, after: taskPosts().length, confirmed }
  }
  const bodyOf = () => taskPosts().map(call => call.options.body)
  const assigneeIs = assignee => taskPosts().length === 1 && JSON.parse(taskPosts()[0].options.body).assignee === assignee
  // ordinary work with no warning: exactly one task straight away, typed with Enter and spoken
  const checkStraight = async (label, words, spoken, inState, assignee) => {
    calls.length = 0
    const typed = await typeWarned(words, inState)
    check(`${label}: typed "${words}" sends exactly one task to ${assignee} straight away, with no warning`, typed.before === 0 && !cautionWords.test(typed.preview) && assigneeIs(assignee), JSON.stringify({ posts: bodyOf(), preview: typed.preview, shown: typed.shown }))
    calls.length = 0
    const answer = await sayIn(spoken, inState)
    check(`${label}: spoken "${spoken}" sends exactly one task to ${assignee} straight away, with no warning`, assigneeIs(assignee) && answer === `Given to ${assignee}.`, JSON.stringify({ posts: bodyOf(), answer }))
  }
  // ordinary work that meets the safety net: a warning, zero tasks before the owner goes ahead, exactly one after
  const checkWarned = async (label, words, spoken, inState, assignee) => {
    calls.length = 0
    const typed = await typeWarned(words, inState)
    check(`${label}: typed "${words}" warns and sends no task before Enter`, typed.before === 0 && cautionWords.test(typed.preview), JSON.stringify(typed))
    check(`${label}: typed "${words}" sends exactly one task to ${assignee} once the owner presses Enter`, typed.after === 1 && assigneeIs(assignee), JSON.stringify({ posts: bodyOf(), shown: typed.shown }))
    calls.length = 0
    const said = await sayWarned(spoken, inState)
    check(`${label}: spoken "${spoken}" warns and sends no task before the owner says yes`, said.before === 0 && cautionWords.test(String(said.warning ?? '')), JSON.stringify(said))
    check(`${label}: spoken "${spoken}" then "yes" sends exactly one task to ${assignee}`, said.after === 1 && assigneeIs(assignee), JSON.stringify({ posts: bodyOf(), confirmed: said.confirmed }))
  }
  const plainTasks = [{ id: 'T-4', title: 'The login page', status: 'in_progress', assignee: 'W2' }, { id: 'T-6', title: 'The signup page', status: 'in_review', assignee: 'W2' }, { id: 'T-99', title: 'An ordinary errand', status: 'todo', assignee: 'Boss' }]
  const noGroupState = { ...voiceState, tasks: plainTasks }

  // Blocker 1: the narrow order is refused on the page (kind none) and never becomes a task, typed with Enter or spoken.
  // Every one of the eight verbs with every kind of target, the polite words and agent names in front, and only the tails now, please, for me, as done.
  const attemptOrders = new Set()
  for (const verb of ['keep', 'drop', 'stop', 'cancel', 'choose', 'pick', 'merge', 'accept']) {
    for (const target of ['all attempts', 'both attempts', 'the attempts', 'T-2', '2', 'number 2', 'task 2', 'task number 2', 'attempt 2', 'attempt number 2', 'attempt T-2']) attemptOrders.add(`${verb} ${target}`)
  }
  for (const front of ['please', 'kindly', 'could you', 'okay', 'Boss', 'Boss please', 'Boss could you', 'Boss I would like you to', 'tell Boss to', 'tell Boss to kindly', 'W2 please']) { attemptOrders.add(`${front} keep both attempts`); attemptOrders.add(`${front} drop T-2`) }
  for (const tail of ['now', 'please', 'for me', 'as done', 'now please']) { attemptOrders.add(`keep task number 2 ${tail}`); attemptOrders.add(`Boss please drop all attempts ${tail}`); attemptOrders.add(`pick attempt T-3 ${tail}`) }
  for (const words of attemptOrders) {
    const meaning = interpret(words, voiceState)
    check(`T-112 blocker 1: "${words}" is refused on the page`, meaning?.kind === 'none', JSON.stringify(meaning))
    calls.length = 0
    const typed = await typeIn(words, voiceState)
    check(`T-112 blocker 1: typed "${words}" with Enter sends no task`, taskPosts().length === 0, JSON.stringify({ posts: calls.map(call => `${call.options?.method} ${call.url}`), shown: typed.shown }))
    calls.length = 0
    const answer = await sayIn(words, voiceState)
    check(`T-112 blocker 1: spoken "${words}" sends no task`, taskPosts().length === 0, JSON.stringify({ posts: calls.map(call => `${call.options?.method} ${call.url}`), answer }))
  }
  // Not the narrow shape, so ordinary work: other verbs (use, go with, throw away, discard), "the first one", and the tails "right now" and "thanks".
  const notOrders = ['use T-2', 'go with T-2', 'throw away all attempts', 'keep the first one', 'use attempt number 3', 'go with attempt number 3', 'discard T-3', 'discard attempt number 3', 'keep task number 2 right now', 'keep task number 2 thanks', 'Boss please drop all attempts right now', 'Boss please drop all attempts thanks']
  for (const words of notOrders) {
    check(`T-112 blocker 1: "${words}" is ordinary work, not a refusal`, interpret(words, voiceState)?.kind === 'task', JSON.stringify(interpret(words, voiceState)))
    await checkStraight('T-112 blocker 1 (no attempt group)', words, asSpoken(words), noGroupState, 'Boss')
  }
  // with a group open, words with none of the eight verbs, or with no group task and no attempt word, still go straight through
  for (const words of ['use T-2', 'go with T-2', 'use T-3', 'discard T-3', 'use attempt number 3', 'go with attempt number 3', 'discard attempt number 3', 'throw away all attempts', 'keep the first one']) {
    await checkStraight('T-112 blocker 1 (open group, outside the safety net)', words, asSpoken(words), voiceState, 'Boss')
  }
  // with a group open, one of the eight verbs and a group task or the word attempt: the warning first
  for (const words of ['keep task number 2 right now', 'keep task number 2 thanks', 'keep T-2 right now', 'pick attempt number 3 thanks', 'Boss please drop all attempts right now', 'Boss please drop all attempts thanks']) {
    await checkWarned('T-112 blocker 1 (open group, safety net)', words, asSpoken(words), voiceState, 'Boss')
  }

  // Safety net: "the best one" and "the better one" name no group task and say no attempt word, so no warning: one task straight away.
  for (const [words, assignee] of [['tell Boss to keep the best one', 'Boss'], ['tell W2 to go with the better one', 'W2']]) await checkStraight('T-112 safety net', words, words, voiceState, assignee)
  // phrases that really meet the safety net: a warning, zero before the owner goes ahead, exactly one after
  for (const [words, assignee] of [['tell Boss to keep the best of the attempts', 'Boss'], ['tell W2 to pick the faster of T-2 and T-3', 'W2'], ['tell Boss to keep T-2 short and clear', 'Boss']]) {
    await checkWarned('T-112 safety net', words, words, voiceState, assignee)
  }
  // ==== T-128: only the eight verbs warn ====
  // halt, abort and kill are not among the owner's eight (keep, drop, stop, cancel, choose, pick, merge, accept), so a longer
  // instruction with one of them is a plain new task even when it names a real open attempt (T-2, T-3): no warning, exactly one
  // task typed and exactly one spoken, and never the brake.
  const stopEverything = () => calls.filter(call => /\/crew\/api\/stop-everything\?/.test(call.url))
  for (const [words, assignee] of [
    ['tell W2 to halt the work on T-2 and write down why', 'W2'],
    ['tell Boss to halt the checks on task number 3 and say what was left', 'Boss'],
    ['tell Boss to abort the upload in attempt 2 and note the reason', 'Boss'],
    ['tell W2 to abort the build for attempt T-3 and send me the log', 'W2'],
    ['tell W2 to kill the stuck script in T-3 and report back', 'W2'],
    ['tell Boss to kill the old server on task 2 and restart it cleanly', 'Boss'],
    ['tell Boss to halt 2 of the slow jobs and write down which', 'Boss'],
    ['tell Boss to abort the login attempts check and write a summary', 'Boss']
  ]) {
    const meaning = interpret(words, voiceState)
    check(`T-128 extra verbs: "${words}" is a plain task for ${assignee} with no caution`, meaning?.kind === 'task' && meaning.assignee === assignee && !meaning.caution, JSON.stringify(meaning))
    calls.length = 0
    const typed = await typeWarned(words, voiceState)
    check(`T-128 extra verbs: typed "${words}" shows no attempts warning and sends exactly one task to ${assignee}, and no stop-everything`, typed.before === 0 && !/No attempts will be/.test(typed.preview) && taskPosts().length === 1 && assigneeIs(assignee) && stopEverything().length === 0, JSON.stringify({ calls: calls.map(call => `${call.options?.method} ${call.url}`), preview: typed.preview, shown: typed.shown }))
    calls.length = 0
    const answer = await sayIn(words, voiceState)
    check(`T-128 extra verbs: spoken "${words}" says no attempts warning and sends exactly one task to ${assignee}, and no stop-everything`, !/No attempts will be/.test(String(answer ?? '')) && taskPosts().length === 1 && assigneeIs(assignee) && answer === `Given to ${assignee}.` && stopEverything().length === 0, JSON.stringify({ calls: calls.map(call => `${call.options?.method} ${call.url}`), answer }))
  }

  // Blocker 2: ordinary instructions create exactly one task each, with or without attempt groups.
  // The stop sentence says "attempts", so with a group open it meets the safety net and waits for the owner; with no group it goes straight through.
  const withGroupState = { ...voiceState, tasks: [openStart, openAttempt, { ...openAttempt, id: 'T-3', assignee: 'W2', acceptWhy: acceptWhy.replace('T-2', 'T-3') }, ...plainTasks] }
  // [typed words, spoken words, who gets it, whether it warns while a group is open]: the spoken stop sentence names its agent, since a short spoken sentence with "stop" is the brake by design
  const ordinaryWork = [
    ['keep working on T-4', 'keep working on T-4', 'Boss', false],
    ['tell Boss to pick up T-4', 'tell Boss to pick up T-4', 'Boss', false],
    ['compare T-4 with T-6 and write a summary', 'compare T-4 with T-6 and write a summary', 'Boss', false],
    ['merge the notes from T-4 into the README', 'merge the notes from T-4 into the README', 'Boss', false],
    ['stop the login attempts flooding the log', 'tell Boss to stop the login attempts flooding the log', 'Boss', true],
    ['tell W2 to keep T-99 short and clear', 'tell W2 to keep T-99 short and clear', 'W2', false],
  ]
  for (const [typedWords, spokenWords, assignee, warns] of ordinaryWork) {
    await (warns ? checkWarned : checkStraight)('T-112 blocker 2 (with an open attempt group)', typedWords, spokenWords, withGroupState, assignee)
    await checkStraight('T-112 blocker 2 (no attempt groups)', typedWords, spokenWords, noGroupState, assignee)
  }

  // M2 and the several-open-groups should-fix: "attempt number N" finds its own group, a missing attempt is said to be missing,
  // and the unnumbered "drop all attempts", with two groups open, names both instead of picking the first.
  const secondStart = { id: 'T-5', title: 'Try the report two ways', status: 'in_progress', group: { attempts: ['T-6', 'T-7'], state: 'running' } }
  const twoGroupState = { ...voiceState, tasks: [openStart, openAttempt, { ...openAttempt, id: 'T-3', assignee: 'W2', acceptWhy: acceptWhy.replace('T-2', 'T-3') }, secondStart, { ...openAttempt, id: 'T-6', attemptOf: 'T-5', status: 'in_progress', acceptWhy: undefined }, { ...openAttempt, id: 'T-7', attemptOf: 'T-5', assignee: 'W2', status: 'in_progress', acceptWhy: undefined }] }
  const twoGroupCases = [
    ['keep attempt number 6', say => say.includes('T-5') && !say.includes('T-1'), 'points to T-5, never the first open group T-1'],
    ['keep attempt 6', say => say.includes('T-5') && !say.includes('T-1'), 'points to T-5, never the first open group T-1'],
    ['keep attempt 99', say => /99/.test(say) && !say.includes('T-1'), 'says attempt 99 is missing, never points to T-1'],
    ['drop all attempts', say => say.includes('T-1') && say.includes('T-5'), 'names both open groups instead of picking the first'],
  ]
  for (const [words, good, why] of twoGroupCases) {
    const group = /\d/.test(words) ? 'M2' : 'several groups'
    const meaning = interpret(words, twoGroupState)
    check(`T-112 ${group}: "${words}" ${why}`, meaning?.kind === 'none' && good(String(meaning.say ?? '')), JSON.stringify(meaning))
    calls.length = 0
    const typed = await typeIn(words, twoGroupState)
    check(`T-112 ${group}: typed "${words}" with Enter and two open groups sends no task and ${why}`, taskPosts().length === 0 && good(typed.shown), JSON.stringify({ calls: calls.map(call => call.url), shown: typed.shown }))
    calls.length = 0
    const answer = await sayIn(words, twoGroupState)
    check(`T-112 ${group}: spoken "${words}" with two open groups sends no task and ${why}`, taskPosts().length === 0 && good(String(answer ?? '')), JSON.stringify({ answer, calls: calls.map(call => call.url) }))
  }
  // "keep this one" is not the narrow shape: ordinary work, one task, and with no attempt word or group task there is no warning
  check('T-112 several groups: "keep this one" is ordinary work, not a refusal', interpret('keep this one', twoGroupState)?.kind === 'task', JSON.stringify(interpret('keep this one', twoGroupState)))
  await checkStraight('T-112 several groups', 'keep this one', 'tell Boss to keep this one', twoGroupState, 'Boss')

  // Blocker 3: Accept with ordinary tails. On a starting task, a settled attempt or a settled part: no task and no PATCH.
  // On ordinary work: no task and exactly one PATCH.
  const acceptForms = n => [`accept T-${n} for me`, `accept task T-${n} now`, `could you accept T-${n} now`, `accept task ${n}`, `accept number ${n}`]
  for (const [what, inState, n] of [['a starting task', voiceState, 1], ['a settled attempt', settledState, 2], ['a settled part', settledState, 4]]) {
    for (const words of acceptForms(n)) {
      calls.length = 0
      const typed = await typeIn(words, inState)
      check(`T-112 blocker 3: typed "${words}" on ${what} sends no task and no PATCH`, taskPosts().length === 0 && patchesTo(`T-${n}`).length === 0, JSON.stringify({ calls: calls.map(call => `${call.options?.method} ${call.url}`), shown: typed.shown }))
      calls.length = 0
      const answer = await sayIn(words, inState)
      check(`T-112 blocker 3: spoken "${words}" on ${what} sends no task and no PATCH`, taskPosts().length === 0 && patchesTo(`T-${n}`).length === 0, JSON.stringify({ calls: calls.map(call => `${call.options?.method} ${call.url}`), answer }))
    }
  }
  for (const words of acceptForms(99)) {
    calls.length = 0
    const typed = await typeIn(words, settledState)
    check(`T-112 blocker 3: typed "${words}" on ordinary work sends no task and exactly one PATCH`, taskPosts().length === 0 && patchesTo('T-99').length === 1 && JSON.parse(patchesTo('T-99')[0].options.body).status === 'done', JSON.stringify({ calls: calls.map(call => `${call.options?.method} ${call.url}`), shown: typed.shown }))
    calls.length = 0
    const answer = await sayIn(words, settledState)
    check(`T-112 blocker 3: spoken "${words}" on ordinary work sends no task and exactly one PATCH`, taskPosts().length === 0 && patchesTo('T-99').length === 1 && JSON.parse(patchesTo('T-99')[0].options.body).status === 'done', JSON.stringify({ calls: calls.map(call => `${call.options?.method} ${call.url}`), answer }))
  }

  // Should-fix: a refusal is cleared when the group is settled elsewhere, as seen on the next refresh or poll.
  const elsewhereRefusal = 'Some work is still going under T-2. Nothing was changed.'
  const keptElsewhere = { ...endedComparison, state: 'kept', kept: 'T-3', words: 'You kept T-3 (Beta).', attempts: cardAttempts.map(attempt => ({ ...attempt, canKeep: false, kept: attempt.id === 'T-3' })) }
  let settledByOtherTab = false
  calls.length = 0
  reply = async url => /\/attempts\/keep\?/.test(url) ? { ok: false, json: async () => ({ error: elsewhereRefusal }) } : /\/attempts\?/.test(url) ? ok(JSON.parse(JSON.stringify(settledByOtherTab ? keptElsewhere : endedComparison))) : ok()
  kept.clear()
  const elsewhere = mount(page.CompareAttempts)
  let elsewhereTree = elsewhere(comparisonProps)
  buttonBy(cards(elsewhereTree)[0], 'Keep this one').props.onClick(); elsewhereTree = elsewhere(comparisonProps)
  buttonBy(elsewhereTree, 'Yes, keep this one').props.onClick(); await settle(); elsewhereTree = elsewhere(comparisonProps)
  { const cleanup = effects[0](); await settle(); cleanup?.(); elsewhereTree = elsewhere(comparisonProps) }
  check('T-112 should-fix: a refused Keep shows its reason before anything else happens', text(elsewhereTree).includes(elsewhereRefusal), text(elsewhereTree))
  settledByOtherTab = true
  { const cleanup = effects[0](); await settle(); cleanup?.(); elsewhereTree = elsewhere(comparisonProps) }
  // let every effect of the new render run once, as React would after the data changed
  { const cleanups = runEffects(); await settle(); cleanups.forEach(cleanup => cleanup()); elsewhereTree = elsewhere(comparisonProps) }
  check('T-112 should-fix: the refusal is cleared once a poll shows the group was settled elsewhere', text(elsewhereTree).includes('You kept T-3 (Beta).') && !text(elsewhereTree).includes(elsewhereRefusal), text(elsewhereTree))

  // Should-fix: a request that never reaches DSH is told in plain words, never the browser's raw "Failed to fetch".
  calls.length = 0
  reply = async url => { if (/\/attempts\/keep\?/.test(url)) throw new TypeError('Failed to fetch'); return /\/attempts\?/.test(url) ? ok(JSON.parse(JSON.stringify(endedComparison))) : ok() }
  kept.clear()
  const offline = mount(page.CompareAttempts)
  let offlineTree = offline(comparisonProps)
  buttonBy(cards(offlineTree)[0], 'Keep this one').props.onClick(); offlineTree = offline(comparisonProps)
  buttonBy(offlineTree, 'Yes, keep this one').props.onClick(); await settle(); offlineTree = offline(comparisonProps)
  const offlineAlert = all(offlineTree).find(node => node.props?.role === 'alert')
  check('T-112 should-fix: a Keep that cannot reach DSH says so in plain words, not "Failed to fetch"', !text(offlineTree).includes('Failed to fetch') && Boolean(offlineAlert) && text(offlineAlert).trim().length > 0, text(offlineTree))

  // Should-fix: Start keeps a key per lost submission, so A, then B, then A again reuses A's first key.
  retryKeys.length = 0
  retryLost = true
  reply = async (url, options) => {
    if (!/\/crew\/api\/tasks\?/.test(url)) return ok()
    retryKeys.push(JSON.parse(options.body).attemptKey)
    if (retryLost) throw new Error('The reply was lost.')
    return ok({ id: `T-${300 + retryKeys.length}`, status: 'in_progress', thread: [] })
  }
  const abForm = openNewTask('Sweep the yard')
  await abForm.press()
  abForm.retitle('Sweep the porch')
  await abForm.press()
  abForm.retitle('Sweep the yard')
  await abForm.press()
  check('T-112 should-fix: Start A, then B, then A again reuses the first key for A', retryKeys.length === 3 && Boolean(retryKeys[0]) && retryKeys[1] !== retryKeys[0] && retryKeys[2] === retryKeys[0], JSON.stringify(retryKeys))
  retryLost = false
  await abForm.press()
  check('T-112 should-fix: the successful retry of A still uses A\'s first key', retryKeys.length === 4 && retryKeys[3] === retryKeys[0], JSON.stringify(retryKeys))

  // ==== T-128: bare numbers ====
  // lib/client.js NAMED_NUMBER: a bare number straight after a warning verb ("keep 2 for later") names task T-2.
  // Through the real Enter key of the CommandBar and the real hearSpoken; only fetch is faked, and task requests are counted.
  reply = taskReply
  const bareTyped = 'keep 2 for later', bareSpoken = 'tell Boss to keep 2 for later'
  const bareNewTask = 'Open a new task for Boss', bareOpenGroup = /open T-1 and use Compare attempts/
  // (1) T-2 is a real attempt at T-1, whose attempts are still open: the words warn, and name the new task and the starting task
  for (const words of [bareTyped, bareSpoken]) {
    const meaning = interpret(words, voiceState)
    check(`T-128 bare numbers: "${words}" with T-2 a real attempt is a task for Boss with the warning naming T-1`, meaning?.kind === 'task' && meaning.assignee === 'Boss' && meaning.say === bareNewTask && bareOpenGroup.test(String(meaning.caution ?? '')), JSON.stringify(meaning))
  }
  calls.length = 0
  const bareWarnedTyped = await typeWarned(bareTyped, voiceState)
  check(`T-128 bare numbers: typed "${bareTyped}" shows the warning, the new task for Boss and T-1, and sends no task before Enter`, bareWarnedTyped.before === 0 && cautionWords.test(bareWarnedTyped.preview) && bareWarnedTyped.preview.includes(bareNewTask) && bareOpenGroup.test(bareWarnedTyped.preview), JSON.stringify(bareWarnedTyped))
  check(`T-128 bare numbers: typed "${bareTyped}" sends exactly one task to Boss once the owner presses Enter`, bareWarnedTyped.after === 1 && assigneeIs('Boss'), JSON.stringify({ posts: bodyOf(), shown: bareWarnedTyped.shown }))
  calls.length = 0
  const bareWarnedSaid = await sayWarned(bareSpoken, voiceState)
  check(`T-128 bare numbers: spoken "${bareSpoken}" says the warning naming T-1 and sends no task before yes`, bareWarnedSaid.before === 0 && cautionWords.test(String(bareWarnedSaid.warning ?? '')) && bareOpenGroup.test(String(bareWarnedSaid.warning ?? '')) && String(bareWarnedSaid.warning ?? '').includes('This would open a new task for Boss'), JSON.stringify(bareWarnedSaid))
  check(`T-128 bare numbers: spoken "${bareSpoken}" then "yes" sends exactly one task to Boss`, bareWarnedSaid.after === 1 && assigneeIs('Boss'), JSON.stringify({ posts: bodyOf(), confirmed: bareWarnedSaid.confirmed }))
  // (2) no relevant group: T-2 absent, or T-2 a plain task with no attempts; the same words go straight through, no warning
  const barePlainState = { ...voiceState, tasks: [...plainTasks, { id: 'T-2', title: 'A plain errand', status: 'todo', assignee: 'W2' }] }
  for (const [where, inState] of [['T-2 absent', noGroupState], ['T-2 a plain task', barePlainState]]) {
    for (const words of [bareTyped, bareSpoken]) {
      const meaning = interpret(words, inState)
      check(`T-128 bare numbers (${where}): "${words}" is a task for Boss with no warning`, meaning?.kind === 'task' && meaning.assignee === 'Boss' && !meaning.caution && !/No attempts will be/.test(String(meaning.detail ?? '')), JSON.stringify(meaning))
    }
    await checkStraight(`T-128 bare numbers (${where})`, bareTyped, bareSpoken, inState, 'Boss')
  }
  // ==== T-138: fourth-look repairs (fourth/REPORT.md Job 1 items 1-3 and the Accept and warning-before-approval follow-ups) ====
  // Real Enter in the CommandBar and real hearSpoken with the Page's own actions.run; only fetch is faked, and requests are counted.
  reply = taskReply
  const titlesOf = () => taskPosts().map(call => JSON.parse(call.options.body).title)
  const oneTaskOf = (title, assignee = 'Boss') => taskPosts().length === 1 && titlesOf()[0] === title && assigneeIs(assignee)
  const answersGiven = []
  const sayNext = (words, inState) => hearSpoken(words, inState, { answer: async (id, body) => { answersGiven.push([id, body]) }, run: homeNode.props.actions.run, off: () => {} })
  const warnedSpoken = 'tell Boss to keep T-2 short and clear', warnedTitle = 'Keep T-2 short and clear'
  const warnFirst = async () => {
    asked(null); calls.length = 0; answersGiven.length = 0
    const warning = await sayNext(warnedSpoken, voiceState)
    return { warning, held: taskPosts().length === 0 && cautionWords.test(String(warning ?? '')) }
  }

  // (1) While a warning waits, what is said next is only its answer.
  // a yes, with its polite words: the warned task, with its own words, exactly once (the same yes said again opens nothing more)
  for (const yes of ['sure', 'yes go ahead', 'go ahead please', 'yes please go ahead', 'Yes, please go ahead.', 'okay do it', 'yeah', 'yes please']) {
    const warned = await warnFirst()
    const answer = await sayNext(yes, voiceState)
    const once = oneTaskOf(warnedTitle)
    const again = await sayNext(yes, voiceState)
    check(`T-138 warning: "${yes}" after the warning sends no task before it and exactly one task, the warned words, after it`, warned.held && once && answer === 'Given to Boss.' && taskPosts().length === 1, JSON.stringify({ warned, answer, again, titles: titlesOf() }))
  }
  // a no: nothing is opened, by the no or by a yes said afterwards
  for (const no of ['no', 'no keep it as it is', 'No, keep it as it is.', 'no thanks', 'nope leave it', 'cancel']) {
    const warned = await warnFirst()
    const answer = await sayNext(no, voiceState)
    const after = taskPosts().length
    const late = await sayNext('yes', voiceState)
    check(`T-138 warning: "${no}" after the warning sends no request at all, and a later yes opens nothing`, warned.held && after === 0 && /^Left it\. No task was opened\./.test(answer) && calls.length === 0, JSON.stringify({ warned, answer, late, calls: calls.map(call => `${call.options?.method} ${call.url}`) }))
  }
  // anything else: the warning is said again and still waits; it never becomes a task of its own, and yes then opens the warned one
  for (const other of ['write a poem about the sea today', 'tell W2 to tidy the garden shed this week', 'yes but make it much shorter', 'what needs me', 'keep T-3 tidy as well', 'two', 'please']) {
    const warned = await warnFirst()
    const again = await sayNext(other, voiceState)
    const between = calls.length
    const answer = await sayNext('yes go ahead', voiceState)
    check(`T-138 warning: "${other}" after the warning sends no request and repeats the warning, which keeps waiting`, warned.held && between === 0 && cautionWords.test(String(again ?? '')) && String(again).includes('Keep T-2 short and clear') && /still waiting for a yes or a no/.test(again), JSON.stringify({ warned, again, between }))
    check(`T-138 warning: after "${other}", yes sends exactly one task: the warned words, not the other ones`, oneTaskOf(warnedTitle) && answer === 'Given to Boss.', JSON.stringify({ answer, titles: titlesOf() }))
  }
  // T-150: only a clear yes or a clear no answers a pending warning. Real hearSpoken; every run, answer and off call is counted,
  // and so is every request the Page's own actions.run sends.
  {
    const seen = { run: [], answer: [], off: 0 }
    const deps = { answer: async (id, body) => { seen.answer.push([id, body]) }, run: async meaning => { seen.run.push(meaning); return homeNode.props.actions.run(meaning) }, off: () => { seen.off++ } }
    const say = words => hearSpoken(words, voiceState, deps)
    const warn = async () => {
      asked(null); calls.length = 0; seen.run.length = 0; seen.answer.length = 0; seen.off = 0
      const warning = await say(warnedSpoken)
      return taskPosts().length === 0 && calls.length === 0 && seen.run.length === 0 && seen.answer.length === 0 && seen.off === 0 && cautionWords.test(String(warning ?? ''))
    }
    const counts = () => ({ run: seen.run.map(meaning => `${meaning.kind}:${meaning.words ?? ''}`), answer: seen.answer.length, off: seen.off, requests: calls.map(call => `${call.options?.method} ${call.url}`), titles: titlesOf() })
    const oneWarnedRun = () => seen.run.length === 1 && seen.run[0].kind === 'task' && seen.run[0].words === warnedTitle && seen.run[0].assignee === 'Boss' && oneTaskOf(warnedTitle) && calls.length === 1 && seen.answer.length === 0 && seen.off === 0
    const nothingDone = () => seen.run.length === 0 && seen.answer.length === 0 && seen.off === 0 && calls.length === 0
    // confirm is a yes: the warned task once, and a yes afterwards opens nothing more
    for (const yes of ['confirm', 'Confirm.', 'yes confirm', 'confirm please', 'confirm go ahead', 'confirm do it']) {
      const held = await warn()
      const answer = await say(yes)
      const once = oneWarnedRun()
      const late = await say('yes')
      check(`T-150 warning: "${yes}" is a yes: exactly one run, the warned task with its own words, and a later yes runs nothing more`, held && once && answer === 'Given to Boss.' && oneWarnedRun(), JSON.stringify({ held, answer, late, ...counts() }))
    }
    // stop is a no: nothing runs, nothing is stopped, listening stays on, and a yes afterwards opens nothing
    for (const no of ['stop', 'Stop.', 'no stop', 'stop please']) {
      const held = await warn()
      const answer = await say(no)
      const quiet = nothingDone()
      const late = await say('yes')
      check(`T-150 warning: "${no}" is a no: no run, no answer, no off and no request, and a later yes opens nothing`, held && quiet && /^Left it\. No task was opened\.$/.test(answer) && nothingDone(), JSON.stringify({ held, answer, late, ...counts() }))
    }
    // everything else, the two old exceptions included, does nothing and is asked again; a plain yes then runs the warned task once
    for (const other of ['stop everything', 'Stop everything!', 'stop listening', 'hands free off', 'that is all', 'go to sleep', 'halt', 'stop them all', 'stop it', 'confirm T-3', 'stop T-2']) {
      const held = await warn()
      const again = await say(other)
      const quiet = nothingDone() && stopEverything().length === 0
      check(`T-150 warning: "${other}" while the warning waits runs nothing, answers nothing, switches nothing off and sends no request`, held && quiet, JSON.stringify({ held, again, ...counts() }))
      check(`T-150 warning: "${other}" gets the still-waiting reply with the warned words`, typeof again === 'string' && again.startsWith('I am still waiting for a yes or a no. This would open a new task for Boss: ') && again.includes(warnedTitle) && cautionWords.test(again), JSON.stringify({ again }))
      const answer = await say('yes')
      check(`T-150 warning: after "${other}", a plain yes runs exactly one task with the original warned words`, oneWarnedRun() && stopEverything().length === 0 && answer === 'Given to Boss.', JSON.stringify({ answer, ...counts() }))
    }
    // said twice in a row it still waits, and the yes after both still opens only the warned task
    {
      const held = await warn()
      const first = await say('stop everything')
      const second = await say('stop listening')
      const quiet = nothingDone()
      const answer = await say('yes')
      check('T-150 warning: "stop everything" then "stop listening" both wait, and the yes after them runs the warned task once', held && quiet && /^I am still waiting for a yes or a no\. /.test(first) && /^I am still waiting for a yes or a no\. /.test(second) && oneWarnedRun() && answer === 'Given to Boss.', JSON.stringify({ first, second, answer, ...counts() }))
    }
    // with no warning waiting, both still do what they always did
    {
      asked(null); calls.length = 0; seen.run.length = 0; seen.answer.length = 0; seen.off = 0
      const brake = await say('stop everything')
      check('T-150: with no warning waiting, "stop everything" is still the brake, once', seen.run.length === 1 && seen.run[0].kind === 'stopall' && stopEverything().length === 1 && seen.off === 0 && taskPosts().length === 0, JSON.stringify({ brake, ...counts() }))
      calls.length = 0; seen.run.length = 0
      const quiet = await say('stop listening')
      check('T-150: with no warning waiting, "stop listening" still switches hands-free off, once', seen.off === 1 && seen.run.length === 0 && calls.length === 0 && quiet === 'Hands-free is off.', JSON.stringify({ quiet, ...counts() }))
    }
  }
  // a warning is answered before a question from an agent: one yes answers the warning only, and says so
  {
    const pendState = { ...voiceState, approvals: [{ id: 'A-9', by: 'W2', text: 'May I delete the old branch?', status: 'pending' }] }
    const warned = await warnFirst()
    asked({ company: pendState.company, id: 'A-9' })
    const answer = await sayNext('yes', pendState)
    check('T-138 warning before approval: one yes sends exactly one task, the warned words, and answers no question', warned.held && oneTaskOf(warnedTitle) && answersGiven.length === 0, JSON.stringify({ answer, titles: titlesOf(), answersGiven }))
    check('T-138 warning before approval: the reply says the warning was answered first and the question still waits', /answered the warning first/.test(answer) && /W2's question is still waiting/.test(answer) && asked()?.id === 'A-9', JSON.stringify({ answer, asked: asked() }))
    const second = await sayNext('yes', pendState)
    check('T-138 warning before approval: the next yes answers the question once and opens no second task', taskPosts().length === 1 && answersGiven.length === 1 && answersGiven[0][0] === 'A-9' && answersGiven[0][1].approved === true && /^Approved/.test(second), JSON.stringify({ second, answersGiven, titles: titlesOf() }))
    await warnFirst()
    asked({ company: pendState.company, id: 'A-9' })
    const refused = await sayNext('no', pendState)
    check('T-138 warning before approval: one no leaves the task unopened and denies no question', calls.length === 0 && answersGiven.length === 0 && /^Left it\. No task was opened\./.test(refused) && /answered the warning first/.test(refused) && asked()?.id === 'A-9', JSON.stringify({ refused, answersGiven }))
    asked(null)
  }

  // (2) Marks next to an attempt's number do not hide it from the safety net; the task keeps the words exactly as given.
  for (const [words, title] of [['keep T-2\'s changes', 'keep T-2\'s changes'], ['pick the better of T-2/T-3', 'pick the better of T-2/T-3'], ['pick T-2,T-3 whichever is faster', 'pick T-2,T-3 whichever is faster'], ['tell Boss to accept T-2,please', 'Accept T-2,please']]) {
    const meaning = interpret(words, voiceState)
    check(`T-138 punctuation: "${words}" is a task for Boss with the warning`, meaning?.kind === 'task' && meaning.assignee === 'Boss' && cautionWords.test(String(meaning.caution ?? '')) && meaning.words === title, JSON.stringify(meaning))
    calls.length = 0
    const typed = await typeWarned(words, voiceState)
    check(`T-138 punctuation: typed "${words}" warns and sends no task before Enter`, typed.before === 0 && cautionWords.test(typed.preview), JSON.stringify(typed))
    check(`T-138 punctuation: typed "${words}" with Enter sends exactly one task with the words as given`, typed.after === 1 && oneTaskOf(title), JSON.stringify({ titles: titlesOf(), shown: typed.shown }))
    calls.length = 0
    const said = await sayWarned(words, voiceState)
    check(`T-138 punctuation: spoken "${words}" warns and sends no task before yes`, said.before === 0 && cautionWords.test(String(said.warning ?? '')), JSON.stringify(said))
    check(`T-138 punctuation: spoken "${words}" then "yes" sends exactly one task with the words as given`, said.after === 1 && oneTaskOf(title) && said.confirmed === 'Given to Boss.', JSON.stringify({ titles: titlesOf(), confirmed: said.confirmed }))
  }
  // the exact order shapes are no wider than before: these stay refused on the page, and a longer instruction stays a task
  for (const words of ['accept T-2 please', 'keep T-2', 'tell Boss to drop T-2 now']) {
    calls.length = 0
    const typed = await typeIn(words, voiceState)
    const answer = await sayIn(words, voiceState)
    check(`T-138 punctuation: "${words}" with T-2 in an open group is still refused, typed and spoken, with no request`, interpret(words, voiceState)?.kind === 'none' && calls.length === 0, JSON.stringify({ shown: typed.shown, answer, calls: calls.map(call => call.url) }))
  }

  // (3) Where nobody has started several attempts and no attempt is named, the short numbered words are ordinary work:
  // exactly one task with the words as given and no warning, typed and spoken.
  for (const words of ['keep T-4', 'cancel T-4', 'stop T-4', 'drop T-4', 'pick 4', 'keep T-77']) {
    const meaning = interpret(words, noGroupState)
    check(`T-138 no group: "${words}" is a plain task for Boss, with no warning and no refusal`, meaning?.kind === 'task' && meaning.assignee === 'Boss' && meaning.words === words && !meaning.caution, JSON.stringify(meaning))
    calls.length = 0
    const typed = await typeWarned(words, noGroupState)
    check(`T-138 no group: typed "${words}" with Enter sends exactly one task with the words as given, and no warning`, typed.before === 0 && !cautionWords.test(typed.preview) && !/attempt/i.test(typed.preview) && oneTaskOf(words) && stopEverything().length === 0, JSON.stringify({ titles: titlesOf(), preview: typed.preview, shown: typed.shown }))
    calls.length = 0
    const answer = await sayIn(words, noGroupState)
    check(`T-138 no group: spoken "${words}" sends exactly one task with the words as given, and no warning`, oneTaskOf(words) && answer === 'Given to Boss.' && stopEverything().length === 0, JSON.stringify({ titles: titlesOf(), answer }))
    calls.length = 0
    const late = await sayIn('yes', noGroupState)
    check(`T-138 no group: nothing was left waiting after spoken "${words}"`, calls.length === 0, JSON.stringify({ late }))
  }
  {
    calls.length = 0
    const typed = await typeWarned('tell W2 to keep T-4', noGroupState)
    const typedOne = typed.before === 0 && !cautionWords.test(typed.preview) && oneTaskOf('Keep T-4', 'W2')
    calls.length = 0
    const answer = await sayIn('tell W2 to keep T-4', noGroupState)
    check('T-138 no group: "tell W2 to keep T-4" sends exactly one task to W2, typed and spoken', typedOne && oneTaskOf('Keep T-4', 'W2') && answer === 'Given to W2.', JSON.stringify({ typed, answer, titles: titlesOf() }))
  }
  // with a group open, or a choice already made, the same words are still answered on the page and send nothing
  for (const [where, inState, words, good] of [
    ['an open group, naming an attempt', withGroupState, 'keep T-2', say => say.includes('Open T-1 and use Compare attempts')],
    ['an open group, naming ordinary work', withGroupState, 'keep T-4', say => say.includes('T-4 is not one of several attempts')],
    ['an open group, naming a missing task', withGroupState, 'keep T-77', say => say.includes('There is no task T-77')],
    ['an open group, naming no number', withGroupState, 'drop all attempts', say => say.includes('Open T-1 and use Compare attempts')],
    ['a settled group, naming an attempt', settledState, 'keep T-2', say => say.length > 0],
    ['a settled group, naming ordinary work', settledState, 'drop T-99', say => say.includes('T-99 is not one of several attempts')],
    ['a settled group, naming a missing task', settledState, 'pick 77', say => say.includes('There is no task T-77')],
    ['no group, naming no number', noGroupState, 'keep all attempts', say => say.includes('There are no open attempts')],
  ]) {
    const meaning = interpret(words, inState)
    calls.length = 0
    const typed = await typeIn(words, inState)
    const answer = await sayIn(words, inState)
    check(`T-138 refusals kept: "${words}" with ${where} is refused in the same words, typed and spoken, with no request`, meaning?.kind === 'none' && good(String(meaning.say ?? '')) && typed.shown.includes(meaning.say) && answer === meaning.say && calls.length === 0, JSON.stringify({ meaning, shown: typed.shown, answer, calls: calls.map(call => call.url) }))
  }
  // short talk that is not that numbered shape is still not taken for an order by voice
  for (const words of ['keep going', 'pick one', 'thanks a lot', 'drop it', 'good job team', 'keep the change', 'T-4 looks good']) {
    calls.length = 0
    const answer = await sayIn(words, noGroupState)
    check(`T-138 short chatter: spoken "${words}" with no groups is still refused and sends no request`, calls.length === 0 && /did not catch/.test(String(answer ?? '')), JSON.stringify({ answer, calls: calls.map(call => call.url) }))
  }
  // a yes or a no with nothing waiting (said late, or twice) is never work either
  for (const words of ['yes please go ahead', 'no keep it as it is', 'sure go ahead and do it', 'yes go ahead please thanks']) {
    asked(null); calls.length = 0
    const answer = await sayNext(words, voiceState)
    check(`T-138 stray answer: spoken "${words}" with nothing waiting sends no request`, calls.length === 0 && /Nothing is waiting for a yes or a no/.test(String(answer ?? '')), JSON.stringify({ answer, calls: calls.map(call => call.url) }))
  }

  // (4) Accept with more polite endings: never a task. Ordinary work is marked done once; a starting task or a settled attempt changes nothing.
  const acceptTails = n => [`accept T-${n} thanks`, `accept T-${n} thank you`, `accept T-${n} right now`, `accept T-${n} right away`, `approve T-${n} please`, `approve T-${n} for me`, `Boss please accept task ${n} now thanks`, `finish T-${n} now`]
  for (const words of acceptTails(99)) {
    calls.length = 0
    const typed = await typeIn(words, settledState)
    check(`T-138 Accept tails: typed "${words}" on ordinary work sends no task and exactly one PATCH to done`, taskPosts().length === 0 && calls.length === 1 && patchesTo('T-99').length === 1 && JSON.parse(patchesTo('T-99')[0].options.body).status === 'done', JSON.stringify({ calls: calls.map(call => `${call.options?.method} ${call.url}`), shown: typed.shown }))
    calls.length = 0
    const answer = await sayIn(words, settledState)
    check(`T-138 Accept tails: spoken "${words}" on ordinary work sends no task and exactly one PATCH to done`, taskPosts().length === 0 && calls.length === 1 && patchesTo('T-99').length === 1 && JSON.parse(patchesTo('T-99')[0].options.body).status === 'done', JSON.stringify({ calls: calls.map(call => `${call.options?.method} ${call.url}`), answer }))
  }
  for (const [what, inState, n] of [['a starting task', voiceState, 1], ['an open attempt', voiceState, 2], ['a settled attempt', settledState, 2]]) {
    for (const words of acceptTails(n)) {
      calls.length = 0
      const typed = await typeIn(words, inState)
      const answer = await sayIn(words, inState)
      check(`T-138 Accept tails: "${words}" on ${what} sends no request at all, typed and spoken`, calls.length === 0, JSON.stringify({ calls: calls.map(call => `${call.options?.method} ${call.url}`), shown: typed.shown, answer }))
    }
  }
  // the other seven verbs did not gain those endings: with a group open they are still warned work, never a silent refusal
  await checkWarned('T-138 Accept tails (other verbs unchanged)', 'keep T-2 thanks', 'tell Boss to keep T-2 thanks', voiceState, 'Boss')

  // T-156 item 3: "T-2s" and "T2s" are the same apostrophe-less possessive as "T-2's": the warning comes first,
  // and yes opens exactly one task with the words as given.
  const posted = () => { const posts = taskPosts(); return posts.length === 1 ? JSON.parse(posts[0].options.body) : undefined }
  for (const words of ['keep T-2s changes for the next round', 'accept T-2s work as it stands', 'pick T2s version over the other one', 'keep T2s result and drop the rest']) {
    const meaning = interpret(words, voiceState)
    check(`T-156 T-2s: "${words}" is warned work naming T-2`, meaning?.kind === 'task' && cautionWords.test(String(meaning.caution ?? '')) && meaning.words === words, JSON.stringify(meaning))
    calls.length = 0
    const typed = await typeWarned(words, voiceState)
    check(`T-156 T-2s: typed "${words}" warns before Enter, then sends the original words once`, typed.before === 0 && cautionWords.test(typed.preview) && typed.after === 1 && posted()?.title === words, JSON.stringify({ typed, posts: bodyOf() }))
    calls.length = 0
    const said = await sayWarned(words, voiceState)
    check(`T-156 T-2s: spoken "${words}" posts nothing before yes, then exactly one original task`, said.before === 0 && cautionWords.test(String(said.warning ?? '')) && said.after === 1 && posted()?.title === words && said.confirmed === 'Given to Boss.', JSON.stringify({ said, posts: bodyOf() }))
  }
  // The control: the same number-and-letter boundary must not turn T-21 into T-2.
  const t21State = { ...voiceState, tasks: [...voiceState.tasks, { id: 'T-21', title: 'The control task', status: 'todo', assignee: 'Boss' }] }
  const control = interpret('keep T-21', t21State)
  check('T-156 T-21 control: "keep T-21" still names task T-21, never task T-2', control?.kind === 'none' && /T-21/.test(String(control.say ?? '')) && !/T-2\b/.test(String(control.say ?? '')), JSON.stringify(control))
}

// ==== T-168: the Queen is the owner's helper, never a team member, and her morning list comes first on Home. ====
{
  let page, active
  const source = readFileSync(fileURLToPath(new URL('../lib/client.js', import.meta.url)), 'utf8')
  globalThis.fetch = async () => ({ ok: true, json: async () => ({}) })
  globalThis.window.__ModuleLoader__ = { load: ({ factory }) => { page = factory(() => ({ Fragment: 'fragment',
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat() }),
    useState: start => { const at = active.at++, hooks = active.hooks; if (!(at in hooks)) hooks[at] = typeof start === 'function' ? start() : start; return [hooks[at], value => { hooks[at] = typeof value === 'function' ? value(hooks[at]) : value }] },
    useRef: start => { const at = active.at++; if (!(at in active.hooks)) active.hooks[at] = { current: start }; return active.hooks[at] },
    useEffect() {}, useMemo: make => make() })) } }
  new Function(source)()
  const all = (node, out = []) => { if (node && typeof node === 'object') { out.push(node); for (const child of node.children ?? []) all(child, out) } return out }
  const text = node => typeof node === 'string' || typeof node === 'number' ? String(node) : node && typeof node === 'object' ? (node.children ?? []).map(text).join('') : ''
  const mount = Component => { const hooks = []; return props => { active = { hooks, at: 0 }; return Component(props) } }
  const options = tree => all(tree).filter(node => node.type === 'option')
  const buttons = tree => all(tree).filter(node => node.type === 'button')
  const buttonBy = (tree, words) => buttons(tree).find(node => text(node) === words)
  const expand = node => {
    if (!node || typeof node !== 'object') return node
    if (typeof node.type === 'function') return expand(node.type({ ...node.props, children: node.children }))
    return { ...node, children: (node.children ?? []).map(expand) }
  }
  const draw = (render, props) => expand(render(props))
  const settle = () => new Promise(resolve => setTimeout(resolve, 10))
  const declarations = pattern => [...source.matchAll(pattern)].map(match => match[0]).join('\n')
  const queenSource = declarations(/function Queen\w*\s*\([^)]*\)\s*\{[\s\S]*?\n  \}/g)
  const morningSource = declarations(/function MorningList\s*\([^)]*\)\s*\{[\s\S]*?\n  \}/g) + '\n' + declarations(/const morning(?:List|Of)\s*=[\s\S]*?(?=\n  (?:function|const) )/g)

  // The chat and away controls are checked through their public rendering and requests, not their source layout.
  const chatCalls = []
  globalThis.fetch = async (url, options) => { chatCalls.push({ url, options }); return { ok: true, json: async () => ({}) } }
  const chatState = { queen: { settings: { cli: 'chosen-tool', model: 'chosen-model' }, chat: [] } }
  const chatProps = { state: chatState }, renderChat = mount(page.QueenChat)
  let chat = draw(renderChat, chatProps)
  const question = all(chat).find(node => node.type === 'textarea')
  check('T-168 Queen has a chat panel with a typed-or-spoken box', Boolean(question) && buttons(chat).some(node => String(node.props.className ?? '').includes('crew-mic')), text(chat))
  question?.props.onChange({ target: { value: 'What is happening?' } })
  chat = draw(renderChat, chatProps)
  all(chat).find(node => node.type === 'form')?.props.onSubmit({ preventDefault() {} })
  await settle()
  const chatPosts = chatCalls.filter(call => call.options?.method === 'POST')
  check('T-168 Queen chat sends POST queen/chat with text, not a project task', chatPosts.length === 1 && /\/crew\/api\/queen\/chat\?/.test(chatPosts[0].url) && JSON.parse(chatPosts[0].options.body).text === 'What is happening?' && !chatCalls.some(call => /\/crew\/api\/tasks\?/.test(call.url)), JSON.stringify(chatCalls))

  const originalInstructions = `First instruction.\n${'The whole instruction book stays intact. '.repeat(80)}`
  const settingsState = {
    queen: { settings: { cli: 'chosen-tool', model: 'chosen-model', away: false, limit: 'nothing', instructions: originalInstructions } },
    runners: [{ id: 'chosen-tool', label: 'Chosen tool', found: true }],
    modelBook: { models: [{ cli: 'chosen-tool', model: 'chosen-model', label: 'Chosen model' }], uses: [] },
  }
  const settingsProps = { state: settingsState, refresh: () => {} }, renderSettings = mount(page.QueenSettings)
  let settings = draw(renderSettings, settingsProps)
  const away = all(settings).find(node => node.type === 'input' && node.props.type === 'checkbox')
  check('T-168 away switch says "While I am away, decide for me"', text(settings).includes('While I am away, decide for me'), text(settings))
  const limit = all(settings).find(node => node.type === 'select' && all(node).some(child => child.type === 'option' && child.props.value === 'nothing'))
  check('T-168 away decisions start off and keep everything for the owner by default', away?.props.checked === false && limit?.props.value === 'nothing', JSON.stringify({ away: away?.props.checked, limit: limit?.props.value }))
  const limitWords = all(limit ?? { children: [] }).filter(node => node.type === 'option').map(text)
  for (const words of ['accept routine reports', 'answer questions that only ask whether to carry on', 'nothing, keep everything for me']) {
    check(`T-168 away limits include "${words}"`, limitWords.some(label => label.includes(words)), JSON.stringify(limitWords))
  }
  check('T-168 Queen wording names no particular model, tool or price', !/claude|gpt|codex|gemini|openai|anthropic|price/i.test(`${text(chat)} ${text(settings)}`), `${text(chat)} ${text(settings)}`)

  // The instruction book comes from public settings, and edits and resets use the Queen routes with the whole text.
  const instructionEditor = all(settings).find(node => node.type === 'textarea')
  check('T-168 Queen instruction book shows the full current settings.instructions', instructionEditor?.props.value === originalInstructions && instructionEditor?.props.maxLength === undefined, JSON.stringify({ length: instructionEditor?.props.value?.length, expected: originalInstructions.length, maxLength: instructionEditor?.props.maxLength }))
  const editedInstructions = `${originalInstructions}\nOne final owner instruction.`
  instructionEditor?.props.onChange({ target: { value: editedInstructions } })
  settings = draw(renderSettings, settingsProps)
  chatCalls.length = 0
  buttons(settings).find(node => text(node) !== 'Put back the original')?.props.onClick()
  await settle()
  const instructionSave = chatCalls.find(call => call.options?.method === 'PUT' && /\/crew\/api\/queen\/settings\?/.test(call.url))
  check('T-168 Queen instruction edits save the whole text with PUT queen/settings', Boolean(instructionSave) && JSON.parse(instructionSave.options.body).instructions === editedInstructions, JSON.stringify(chatCalls))
  chatCalls.length = 0
  globalThis.window.confirm = () => true
  buttonBy(settings, 'Put back the original')?.props.onClick()
  await settle()
  check('T-168 "Put back the original" restores shipped bytes through POST queen/playbook/reset', chatCalls.length === 1 && /\/crew\/api\/queen\/playbook\/reset\?/.test(chatCalls[0].url) && chatCalls[0].options.method === 'POST', JSON.stringify(chatCalls))

  // The morning list keeps the server's newest-first order and makes every decision traceable and reversible.
  const older = { id: 'Q-1', at: '2026-12-08T07:00:00.000Z', what: 'Older decision', task: 'T-1', collective: 'Main', why: 'The older reason', undo: 'Undo the older decision' }
  const newer = { id: 'Q-2', at: '2026-12-08T08:00:00.000Z', what: 'Newer decision', task: 'T-2', collective: 'Reverse Works', why: 'The newer reason', undo: 'Undo the newer decision' }
  const morning = draw(mount(page.QueenMorning), { queen: { morning: [newer, older] }, refresh: () => {} })
  const morningWords = text(morning)
  for (const [field, words] of [['collective', 'Reverse Works'], ['task', 'T-2'], ['why', 'The newer reason'], ['undo', 'Undo the newer decision']]) {
    check(`T-168 morning list shows ${field}`, morningWords.includes(words), morningWords)
  }
  check('T-168 morning list is newest first', morningWords.indexOf('Newer decision') >= 0 && morningWords.indexOf('Newer decision') < morningWords.indexOf('Older decision'), morningWords)

  const actionQuestion = 'Should I accept the weekly report?\nIt covers Monday and Tuesday.\nThe figures have been checked.'
  const queenAnswer = 'I accepted the weekly report.\nThe task is ready for you to check.\nNo other task was changed.'
  const waitingReport = 'The nightly backup stopped.\nThe external disk was not found.\nTell me whether to try again or wait.'
  const actionMorning = { id: 'Q-action', at: '2026-12-08T08:30:00.000Z', what: 'Accepted the weekly report.', taskId: 'T-action', collective: 'Main', why: 'The report was checked.', undo: 'Open T-action and send it back.', asked: actionQuestion, answered: queenAnswer }
  const waitingMorning = { id: 'Q-waiting', at: '2026-12-08T09:00:00.000Z', what: 'Builder is waiting for your answer.', waiting: true, taskId: 'T-waiting', collective: 'Main', why: 'Only you can answer it.', undo: 'Open T-waiting and answer the question.', asked: waitingReport, answered: '' }
  const askedMorning = draw(mount(page.QueenMorning), { queen: { morning: [waitingMorning, actionMorning] }, refresh: () => {} })
  const askedMorningWords = text(askedMorning)
  const askedMorningItems = all(askedMorning).filter(node => node.type === 'li')
  const actionWords = text(askedMorningItems[1]), waitingWords = text(askedMorningItems[0])
  check('T-219 action morning item leads with the first two Asked lines', actionWords.includes('Asked: Should I accept the weekly report?\nIt covers Monday and Tuesday.') && !actionWords.includes('The figures have been checked.') && buttonBy(askedMorningItems[1], 'Show all'), actionWords)
  const queenAnswerLabel = actionWords.match(/Queen answered:/i)?.[0]
  check('T-219 action morning item shows the exact Queen answer after Answered', Boolean(queenAnswerLabel) && actionWords.includes(`${queenAnswerLabel} ${queenAnswer}`), actionWords)
  check('T-219 waiting morning item leads with the first two Asked lines', waitingWords.includes('Asked: The nightly backup stopped.\nThe external disk was not found.') && !waitingWords.includes('Tell me whether to try again or wait.') && buttonBy(askedMorningItems[0], 'Show all'), waitingWords)
  check('T-219 waiting morning item says it is waiting for the owner', /waiting for you/i.test(waitingWords), waitingWords)
  check('T-219 waiting morning item invents no Queen answer', !/Answered:/i.test(waitingWords) && !waitingWords.includes(queenAnswer), waitingWords)
  check('T-219 asked and answered morning items stay newest first', askedMorningItems.length === 2 && askedMorningWords.indexOf(waitingMorning.what) >= 0 && askedMorningWords.indexOf(waitingMorning.what) < askedMorningWords.indexOf(actionMorning.what), askedMorningWords)
  check('T-219 morning items show words rather than JSON', !/[{[]/.test(askedMorningWords) && !/"(?:asked|answered)"\s*:/.test(askedMorningWords), askedMorningWords)

  // Queen controls expose none of the owner's project, merge, deletion or collective-setting powers.
  const queenControls = `${queenSource}\n${morningSource}`
  check('T-168 Queen controls expose no merge, drop, delete, project-work or general settings power', Boolean(queenControls.trim()) && !/attempts\/(?:keep|drop)|\/merge|api\(\s*[`'"](?:settings|team|projects|companies)(?:[`'"]|[/$])|api\(\s*[`'"]tasks[`'"]\s*,\s*['"]POST['"]/.test(queenControls), 'Expected Queen-only requests, with no direct project or destructive owner powers')

  // Setup discovers real models even with an empty model book, and cannot finish before two available choices exist.
  let discoveryPage, discoveryActive, discoveryEffects = []
  globalThis.window.__ModuleLoader__ = { load: ({ factory }) => { discoveryPage = factory(() => ({ Fragment: 'fragment',
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat() }),
    useState: start => { const at = discoveryActive.at++, hooks = discoveryActive.hooks; if (!(at in hooks)) hooks[at] = typeof start === 'function' ? start() : start; return [hooks[at], value => { hooks[at] = typeof value === 'function' ? value(hooks[at]) : value }] },
    useRef: start => { const at = discoveryActive.at++; if (!(at in discoveryActive.hooks)) discoveryActive.hooks[at] = { current: start }; return discoveryActive.hooks[at] },
    useEffect: fn => { discoveryEffects.push(fn) }, useMemo: make => make() })) } }
  new Function(source)()
  const discoveryCalls = []
  globalThis.fetch = async (url, options) => {
    discoveryCalls.push({ url, options })
    const value = /\/tools\/available\/models\?/.test(url) ? { models: [{ value: 'discovered-model', label: 'Discovered model' }] } : {}
    return { ok: true, json: async () => value }
  }
  const mountDiscovery = Component => { const hooks = []; return props => { discoveryActive = { hooks, at: 0 }; discoveryEffects = []; return expand(Component(props)) } }
  const runDiscoveryEffects = async () => { const waiting = discoveryEffects; discoveryEffects = []; for (const effect of waiting) await effect() }
  const setupState = {
    queen: { settings: { cli: '', model: '', away: false, limit: 'nothing', instructions: '' } },
    runners: [{ id: 'available', label: 'Available tool', found: true, lists: true }, { id: 'missing', label: 'Missing tool', found: false }, { id: 'unavailable', label: 'Unavailable tool', available: false }],
    modelBook: { models: [], uses: [] },
  }
  const setupProps = { state: setupState, refresh: () => {} }, renderSetup = mountDiscovery(discoveryPage.QueenSetup ?? discoveryPage.QueenOnboarding)
  let setup = renderSetup(setupProps)
  await runDiscoveryEffects()
  setup = renderSetup(setupProps)
  let setupSelects = all(setup).filter(node => node.type === 'select')
  const setupSave = () => buttons(setup).find(node => /Save|Continue|Finish/.test(text(node)))
  check('T-168 Queen setup assumes neither tool nor model and offers only available tools', setupSelects[0]?.props.value === '' && setupSelects[1]?.props.value === '' && JSON.stringify(options(setupSelects[0]).map(node => node.props.value)) === JSON.stringify(['', 'available']), JSON.stringify(setupSelects.map(node => ({ value: node.props.value, options: options(node).map(option => option.props.value) }))))
  check('T-168 Queen setup cannot finish until both tool and model are chosen', setupSave()?.props.disabled === true, JSON.stringify(setupSave()?.props))
  setupSelects[0]?.props.onChange({ target: { value: 'available' } })
  setup = renderSetup(setupProps)
  await runDiscoveryEffects()
  await settle()
  setup = renderSetup(setupProps)
  setupSelects = all(setup).filter(node => node.type === 'select')
  const discovered = options(setupSelects[1]).some(node => node.props.value === 'discovered-model')
  check('T-168 Queen setup discovers actual models without a populated modelBook', discovered && discoveryCalls.some(call => call.options?.method === 'GET' && /\/crew\/api\/tools\/available\/models\?/.test(call.url)), JSON.stringify({ options: options(setupSelects[1]).map(node => [node.props.value, text(node)]), calls: discoveryCalls }))
  check('T-168 choosing only a tool still leaves setup unfinished', setupSave()?.props.disabled === true, JSON.stringify(setupSave()?.props))
  if (discovered) {
    setupSelects[1].props.onChange({ target: { value: 'discovered-model' } })
    setup = renderSetup(setupProps)
    setupSave()?.props.onClick()
    await settle()
  }
  const setupSaveCall = discoveryCalls.find(call => call.options?.method === 'PUT' && /\/crew\/api\/queen\/settings\?/.test(call.url))
  check('T-168 Queen setup saves both discovered choices with PUT queen/settings', Boolean(setupSaveCall) && JSON.parse(setupSaveCall.options.body).cli === 'available' && JSON.parse(setupSaveCall.options.body).model === 'discovered-model', JSON.stringify(discoveryCalls))

  // New collectives can keep the hive choice or explicitly choose another, then use the existing Queen conversation and plan.
  globalThis.window.__ModuleLoader__ = { load: ({ factory }) => { page = factory(() => ({ Fragment: 'fragment',
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat() }),
    useState: start => { const at = active.at++, hooks = active.hooks; if (!(at in hooks)) hooks[at] = typeof start === 'function' ? start() : start; return [hooks[at], value => { hooks[at] = typeof value === 'function' ? value(hooks[at]) : value }] },
    useRef: start => { const at = active.at++; if (!(at in active.hooks)) active.hooks[at] = { current: start }; return active.hooks[at] },
    useEffect() {}, useMemo: make => make() })) } }
  new Function(source)()
  const builderState = {
    queen: { settings: { cli: 'hive-tool', model: 'hive-model', away: false, limit: 'nothing', instructions: '' } },
    runners: [{ id: 'hive-tool', label: 'Hive tool', found: true }, { id: 'other-tool', label: 'Other tool', found: true }],
    modelBook: { models: [{ cli: 'hive-tool', model: 'hive-model' }, { cli: 'other-tool', model: 'other-model' }], uses: [] },
    dsh: { models: [] }, ranks: {}, rankNames: [],
  }
  const choices = [], choiceProps = { state: builderState, onChoose: choice => choices.push(choice) }, renderChoice = mount(page.QueenCollectiveChoice)
  let choice = draw(renderChoice, choiceProps)
  buttons(choice).find(node => /keep/i.test(text(node)))?.props.onClick()
  check('T-168 new-collective setup keeps queen.settings cli and model with one click', JSON.stringify(choices) === JSON.stringify([{ cli: 'hive-tool', model: 'hive-model' }]), JSON.stringify(choices))
  buttons(choice).find(node => /choose (?:another|a different)|different tool/i.test(text(node)))?.props.onClick()
  choice = draw(renderChoice, choiceProps)
  let choiceSelects = all(choice).filter(node => node.type === 'select')
  choiceSelects[0]?.props.onChange({ target: { value: 'other-tool' } })
  choice = draw(renderChoice, choiceProps)
  choiceSelects = all(choice).filter(node => node.type === 'select')
  choiceSelects[1]?.props.onChange({ target: { value: 'other-model' } })
  choice = draw(renderChoice, choiceProps)
  buttons(choice).find(node => !node.props.disabled && text(node) !== 'Back')?.props.onClick()
  check('T-168 new-collective setup permits an explicitly different tool and model', JSON.stringify(choices.at(-1)) === JSON.stringify({ cli: 'other-tool', model: 'other-model' }), JSON.stringify(choices))

  const builderCalls = []
  globalThis.fetch = async (url, options) => { builderCalls.push({ url, options }); return { ok: true, json: async () => ({}) } }
  const builderProps = { state: builderState, refresh: () => {}, change: () => {} }, renderBuilder = mount(page.BuilderTab)
  let builder = draw(renderBuilder, builderProps)
  buttons(builder).find(node => /keep/i.test(text(node)))?.props.onClick()
  builder = draw(renderBuilder, builderProps)
  all(builder).find(node => node.type === 'textarea')?.props.onChange({ target: { value: 'Make a small team' } })
  builder = draw(renderBuilder, builderProps)
  buttons(builder).find(node => node.props['data-main'] === 'true' || node.props['aria-pressed'] === true)?.props.onClick()
  await settle()
  const builderStart = builderCalls.find(call => call.options?.method === 'POST' && /\/crew\/api\/builder\/start\?/.test(call.url))
  const builderStartBody = builderStart ? JSON.parse(builderStart.options.body) : {}
  check('T-168 builder/start sends the chosen cli as well as model and first words', builderStartBody.cli === 'hive-tool' && builderStartBody.model === 'hive-model' && builderStartBody.first === 'Make a small team', JSON.stringify(builderCalls))
  page.setPrefs({ mode: 'simple', hints: { setup: false } })
  check('T-168 the simple screen is called New collective', page.screenName('builder') === 'New collective', page.screenName('builder'))
  page.setPrefs({ mode: 'full', hints: { setup: false } })
  check('T-168 the full screen is called Queen', page.screenName('builder') === 'Queen', page.screenName('builder'))

  const conversation = { cli: 'server-tool', model: 'server-model', messages: [{ role: 'assistant', text: 'Here is the plan.' }], busy: false }
  const conversationProps = { state: { ...builderState, builder: conversation }, refresh: () => {}, change: () => {} }
  let conversationTree = draw(mount(page.BuilderTab), conversationProps)
  check('T-168 builder view shows the cli and model returned by the server', text(conversationTree).includes('server-tool') && text(conversationTree).includes('server-model'), text(conversationTree))
  check('T-168 the existing collective builder is presented only under Queen\'s name', /Queen/.test(text(conversationTree)) && !/Collective Builder|second assistant/i.test(text(conversationTree)), text(conversationTree))
  const renderConversation = mount(page.BuilderTab)
  conversationTree = draw(renderConversation, conversationProps)
  all(conversationTree).find(node => node.type === 'textarea')?.props.onChange({ target: { value: 'Please add a tester' } })
  conversationTree = draw(renderConversation, conversationProps)
  builderCalls.length = 0
  buttons(conversationTree).find(node => node.props['data-main'] === 'true' || node.props['aria-pressed'] === true)?.props.onClick()
  await settle()
  check('T-168 Queen collective chat retains replies', builderCalls.length === 1 && /\/crew\/api\/builder\/message\?/.test(builderCalls[0].url) && JSON.parse(builderCalls[0].options.body).text === 'Please add a tester', JSON.stringify(builderCalls))
  builderCalls.length = 0
  buttons(conversationTree).find(node => /Start over/.test(text(node)))?.props.onClick()
  await settle()
  check('T-168 Queen collective chat retains starting over', builderCalls.length === 1 && /\/crew\/api\/builder\?/.test(builderCalls[0].url) && builderCalls[0].options.method === 'DELETE', JSON.stringify(builderCalls))

  const plan = {
    name: 'A small team', agents: [{ name: 'Leader', role: 'Leads', reportsTo: '', runsOn: 'chosen-tool', model: 'chosen-model' }],
    goals: [{ title: 'A goal' }], projects: [{ name: 'A project' }], routines: [{ title: 'A routine', assignee: 'Leader', minutes: 60 }], firstTasks: [{ title: 'A first task', assignee: 'Leader' }],
  }
  const planProps = { state: { ...builderState, builder: { ...conversation, plan } }, refresh: () => {}, change: () => {} }, renderPlan = mount(page.BuilderTab)
  let planTree = draw(renderPlan, planProps)
  check('T-168 Queen collective plan keeps agents, goals, projects, routines and first tasks', ['Leader', 'A goal', 'A project', 'A routine', 'A first task'].every(words => text(planTree).includes(words)), text(planTree))
  all(planTree).find(node => node.type === 'input' && node.props.type === 'checkbox')?.props.onChange({ target: { checked: true } })
  planTree = draw(renderPlan, planProps)
  builderCalls.length = 0
  buttonBy(planTree, 'Create this collective')?.props.onClick()
  await settle()
  check('T-168 Queen collective plan retains explicit first-task creation', builderCalls.length === 1 && /\/crew\/api\/builder\/create\?/.test(builderCalls[0].url) && JSON.parse(builderCalls[0].options.body).startTasks === true, JSON.stringify(builderCalls))

  // Even if bad server data puts Queen in a team list, no Org node, map node, assignee option or spoken fallback may treat her as an agent.
  const queen = { name: 'Queen', role: 'Runs the whole hive', cli: 'dsh', running: [] }
  const manager = { name: 'Manager', role: 'Leads', cli: 'dsh', running: [] }
  const tester = { name: 'Tester', role: 'Checks', reportsTo: 'Manager', cli: 'dsh', running: [] }
  const team = [queen, manager, tester]
  const queenState = {
    company: 'main', companies: [{ id: 'main', name: 'Main' }], agents: team, team, tasks: [], approvals: [], workers: [], sessions: [],
    projects: [{ id: 'P-own', name: 'Own copies', cwd: '/project', isolate: true }], goals: [], routines: [], rules: [], statuses: ['todo', 'in_progress', 'in_review', 'blocked', 'done', 'cancelled'], runners: [], clis: ['dsh'],
    dsh: { models: [] }, modelBook: { models: [], uses: [] }, settings: {}, now: '2026-12-08T09:00:00.000Z', voice: { installed: false },
  }
  page.setPrefs({ mode: 'full', hints: { setup: false } })
  const morningHome = mount(page.Home)({ state: { ...queenState, queen: { settings: { cli: 'chosen-tool', model: 'chosen-model' }, morning: [newer, older] } }, go: () => {}, actions: { run: () => {} }, refresh: () => {}, change: () => {} })
  const homeNodes = all(morningHome)
  const morningAt = homeNodes.findIndex(node => typeof node.type === 'function' && /^(?:QueenMorning|MorningList)$/.test(node.type.name)), helloAt = homeNodes.findIndex(node => node.props?.className === 'crew-hello')
  check('T-168 a non-empty morning list is the first thing on Home', morningAt >= 0 && helloAt >= 0 && morningAt < helloAt, `Morning list at ${morningAt}, Home greeting at ${helloAt}`)
  check('T-168 the chain-of-command chooser data leaves Queen out', page.inRank(team).every(({ member }) => member.name !== 'Queen'), JSON.stringify(page.inRank(team).map(({ member }) => member.name)))
  const org = mount(page.OrgTab)({ state: queenState, nav: {}, go: () => {}, refresh: () => {} })
  check('T-168 Org has no Queen agent node', !all(org).some(node => node.type === 'button' && /Queen/.test(text(node))), text(org))
  const live = mount(page.LiveTab)({ state: queenState, go: () => {} })
  check('T-168 the team map has no Queen agent node', !/Queen/.test(text(live)), text(live))

  const newTask = mount(page.NewTask)({ state: queenState, go: () => {} })
  check('T-168 New task Give it to has no Queen assignee', options(newTask).every(node => node.props.value !== 'Queen' && !/Queen/.test(text(node))), JSON.stringify(options(newTask).map(node => [node.props.value, text(node)])))
  const renderAttempts = mount(page.NewTask), attemptProps = { state: queenState, go: () => {}, presetFor: 'P-own' }
  let attempts = renderAttempts(attemptProps)
  all(attempts).filter(node => node.type === 'input' && node.props.type === 'radio')[1]?.props.onChange()
  attempts = renderAttempts(attemptProps)
  check('T-168 several-agent project work is never offered to Queen', !all(attempts).some(node => node.type === 'label' && /Queen/.test(text(node))), text(attempts))
  const command = mount(page.CommandBar)({ state: queenState, actions: { run: () => {} }, big: true, focusRef: { current: null }, micRef: { current: null } })
  check('T-168 Home Give it to has no Queen assignee', options(command).every(node => node.props.value !== 'Queen' && !/Queen/.test(text(node))), JSON.stringify(options(command).map(node => [node.props.value, text(node)])))
  const agent = mount(page.AgentPanel)({ name: 'Manager', state: queenState, go: () => {}, refresh: () => {} })
  check('T-168 an agent cannot report to Queen', options(agent).every(node => node.props.value !== 'Queen' && !/Queen/.test(text(node))), JSON.stringify(options(agent).map(node => [node.props.value, text(node)])))

  const nowProps = { task: { id: 'T-1', title: 'Check the report', status: 'todo', subtasks: [] }, state: queenState, patch: () => {}, accept: () => {}, stop: () => {}, toReply: () => {}, done: () => {} }
  const renderNow = mount(page.WhatNow)
  let now = renderNow(nowProps)
  buttonBy(now, 'Give it to…')?.props.onClick()
  now = renderNow(nowProps)
  check('T-168 What now Give it to has no Queen assignee', options(now).every(node => node.props.value !== 'Queen' && !/Queen/.test(text(node))), JSON.stringify(options(now).map(node => [node.props.value, text(node)])))
  const fallback = page.interpret('write me a poem about cubes', queenState)
  check('T-168 ordinary words are never assigned to Queen', fallback?.kind !== 'task' || fallback.assignee !== 'Queen', JSON.stringify(fallback))
  const named = page.interpret('tell Queen to merge T-1', queenState)
  check('T-168 an order addressed to Queen never becomes a project task', named?.kind !== 'task', JSON.stringify(named))

  // Public Page behavior: the documented fresh-hive flag leaves Queen setup as the only action available.
  {
    let freshPage, freshActive
    const freshState = { ...queenState, queen: { setupRequired: true, settings: { cli: '', model: '', instructions: '' } } }
    globalThis.fetch = async () => ({ ok: true, json: async () => freshState })
    const realTimeout = globalThis.setTimeout
    globalThis.setTimeout = (fn, ms, ...rest) => ms === 1500 ? 0 : realTimeout(fn, ms, ...rest)
    globalThis.window.__ModuleLoader__ = { load: ({ factory }) => { freshPage = factory(() => ({ Fragment: 'fragment',
      createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat() }),
      useState: start => { const at = freshActive.at++, hooks = freshActive.hooks; if (!(at in hooks)) hooks[at] = typeof start === 'function' ? start() : start; return [hooks[at], value => { hooks[at] = typeof value === 'function' ? value(hooks[at]) : value }] },
      useRef: start => { const at = freshActive.at++; if (!(at in freshActive.hooks)) freshActive.hooks[at] = { current: start }; return freshActive.hooks[at] },
      useEffect: fn => { const at = freshActive.at++; if (!(at in freshActive.hooks)) { freshActive.hooks[at] = true; fn() } }, useMemo: make => make() })) } }
    new Function(source)()
    const hooks = [], render = () => { freshActive = { hooks, at: 0 }; return freshPage.Page({}) }
    render()
    await new Promise(resolve => realTimeout(resolve, 10))
    const tree = render(), nodes = all(tree)
    const setup = nodes.some(node => typeof node.type === 'function' && /Queen(?:Setup|Onboarding)/.test(node.type.name))
    const ordinaryUnits = [freshPage.Home, freshPage.CompanyPicker, freshPage.CommandBar, freshPage.OrgTab, freshPage.TasksTab, freshPage.NewTask].filter(Boolean)
    const ordinary = nodes.filter(node => ordinaryUnits.includes(node.type)).map(node => node.type.name)
    const otherActions = buttons(tree).map(text).filter(words => ['Settings', 'Help', 'Delete collective', 'Build a collective'].includes(words))
    check('T-168 fresh-hive setupRequired shows Queen setup and no other page action', setup && ordinary.length === 0 && otherActions.length === 0, JSON.stringify({ setup, ordinary, otherActions }))
    globalThis.setTimeout = realTimeout
  }
}

// ==== T-231: every Queen morning waiting item is clear and opens in its own collective. ====
{
  let page, active
  const calls = [], confirmations = []
  globalThis.fetch = async (url, options) => { calls.push({ url, options }); return { ok: true, json: async () => ({}) } }
  globalThis.window.confirm = words => { confirmations.push(words); return true }
  globalThis.window.__ModuleLoader__ = { load: ({ factory }) => { page = factory(() => ({ Fragment: 'fragment',
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat() }),
    useState: start => { const at = active.at++, hooks = active.hooks; if (!(at in hooks)) hooks[at] = typeof start === 'function' ? start() : start; return [hooks[at], value => { hooks[at] = typeof value === 'function' ? value(active.hooks[at]) : value }] },
    useRef: start => ({ current: start }), useEffect() {}, useMemo: make => make() })) } }
  new Function(readFileSync(fileURLToPath(new URL('../lib/client.js', import.meta.url)), 'utf8'))()
  const all = (node, out = []) => { if (node && typeof node === 'object') { out.push(node); for (const child of node.children ?? []) all(child, out) } return out }
  const text = node => typeof node === 'string' || typeof node === 'number' ? String(node) : node && typeof node === 'object' ? (node.children ?? []).map(text).join('') : ''
  const buttons = tree => all(tree).filter(node => node.type === 'button')
  const buttonBy = (tree, words) => buttons(tree).find(node => text(node) === words)
  const mount = Component => { const hooks = []; return props => { active = { hooks, at: 0 }; return Component(props) } }
  const settle = () => new Promise(resolve => setTimeout(resolve, 10))
  const longReport = 'The disk needs your attention before the backup can carry on. '.repeat(12)
  const action = { id: 'Q-action', at: '2026-12-08T08:00:00.000Z', what: 'Accepted the weekly report.', taskId: 'T-2', collective: { id: 'main', name: 'Main' }, why: 'It was a routine report.', undo: 'Open T-2 and send it back.', asked: 'Routine report.', answered: 'I accepted it.' }
  const design = { id: 'Q-design', at: '2026-12-08T09:00:00.000Z', waiting: true, what: 'T-41 is ready for you to check.', taskId: 'T-41', taskTitle: 'Design the morning page', collective: { id: 'design-lab', name: 'Design Lab' }, why: 'Only you can check it.', undo: 'Open T-41 and check it.', asked: '# Backup report\n**The backup stopped.**\n- Check the disk.\n[Open the notes](https://example.test/notes)' }
  const main = { id: 'Q-main', at: '2026-12-08T08:30:00.000Z', waiting: true, what: 'T-41 is stuck.', taskId: 'T-41', taskTitle: 'Check the backup disk', collective: { id: 'main', name: 'Main' }, why: 'It needs your answer.', undo: 'Open T-41 and reply.', asked: longReport }
  const gone = [], changed = []
  let refreshed = 0
  const render = mount(page.QueenMorning)
  const props = { queen: { morning: [action, design, main] }, company: 'main', go: to => gone.push(to), change: id => changed.push(id), refresh: () => { refreshed++ } }
  let tree = render(props)
  let items = all(tree).filter(node => node.type === 'li')
  const words = text(tree)
  const waitingHead = words.indexOf('Waiting for you'), didHead = words.indexOf('What the Queen did')
  check('T-231 Waiting for you is its own first section, then What the Queen did', waitingHead >= 0 && didHead > waitingHead && text(items[0]).includes('Design the morning page') && text(items[2]).includes('Accepted the weekly report.'), words)
  check('T-231 waiting headings lead with real titles and name their collective while Main is open', all(items[0]).some(node => node.type === 'h4' && text(node).startsWith('Design the morning page — in Design Lab')) && all(items[1]).some(node => node.type === 'h4' && text(node).startsWith('Check the backup disk — in Main')), words)
  check('T-231 the task number follows the title with the exact collective context', text(items[0]).indexOf('Design the morning page') < text(items[0]).indexOf('Task: T-41') && text(items[0]).includes('Collective: Design Lab · Task: T-41') && !all(items[0]).find(node => node.type === 'h4').children[0].startsWith('T-41'), text(items[0]))
  check('T-231 every waiting item has an Open task-number button and completed entries do not', buttonBy(items[0], 'Open T-41') && buttonBy(items[1], 'Open T-41') && !buttons(items[2]).some(node => /^Open /.test(text(node))), JSON.stringify(items.map(item => buttons(item).map(text))))
  check('T-231 the collision fixture has T-41 in both Main and Design Lab', design.taskId === main.taskId && design.collective.id !== main.collective.id && props.company === main.collective.id, JSON.stringify({ design, main, company: props.company }))

  buttonBy(items[0], 'Open T-41').props.onClick()
  check('T-231 Design Lab T-41 wins over same-numbered Main T-41 by switching collective before opening', JSON.stringify(changed) === JSON.stringify(['design-lab']) && JSON.stringify(gone) === JSON.stringify([{ tab: 'tasks', task: 'T-41' }]), JSON.stringify({ changed, gone }))
  buttonBy(items[1], 'Open T-41').props.onClick()
  check('T-231 same-collective Main T-41 opens without another switch', JSON.stringify(changed) === JSON.stringify(['design-lab']) && JSON.stringify(gone.at(-1)) === JSON.stringify({ tab: 'tasks', task: 'T-41' }), JSON.stringify({ changed, gone }))

  check('T-239 a mixed list introduces waiting and completed work without the old actions-only sentence', words.includes('What needs you and what the Queen did. Newest first in each section.') && !words.includes('What she did, newest first.'), words)
  check('T-231 a mixed list keeps the reviewed Clear wording and explains that waiting items stay', buttonBy(tree, 'Clear Queen’s action list') && words.includes('Clear removes only What the Queen did. Waiting for you items stay until you deal with them.'), words)
  check('T-231 completed entries keep their answer, reason and undo words', ['Queen answered: I accepted it.', 'Why: It was a routine report.', 'How to undo: Open T-2 and send it back.'].every(part => text(items[2]).includes(part)), text(items[2]))
  check('T-231 waiting entries say What to do rather than How to undo', items.slice(0, 2).every(item => text(item).includes('What to do:') && !text(item).includes('How to undo:')), words)
  check('T-231 a short Asked report stays whole with no expansion button', text(items[2]).includes('Asked: Routine report.') && !buttonBy(items[2], 'Show all'), text(items[2]))

  const designWords = text(items[0])
  check('T-231 a long Asked report shows its first two plain-text lines', designWords.includes('Asked: Backup report\nThe backup stopped.') && !designWords.includes('Check the disk.') && !/[#*`\[]/.test(designWords), designWords)
  check('T-231 each shortened report has a distinct accessible Show all name and state', buttonBy(items[0], 'Show all')?.props['aria-label'] === 'Show all for Design the morning page' && buttonBy(items[1], 'Show all')?.props['aria-label'] === 'Show all for Check the backup disk' && buttonBy(items[0], 'Show all')?.props['aria-expanded'] === false && Boolean(buttonBy(items[0], 'Show all')?.props['aria-controls']), JSON.stringify(items.slice(0, 2).map(item => buttonBy(item, 'Show all')?.props)))
  buttonBy(items[0], 'Show all').props.onClick()
  tree = render(props); items = all(tree).filter(node => node.type === 'li')
  check('T-231 Show all reveals the whole report and Show less keeps its distinct accessible name', text(items[0]).includes('Check the disk.') && text(items[0]).includes('Open the notes (https://example.test/notes)') && !/[#*`\[]/.test(text(items[0])) && buttonBy(items[0], 'Show less')?.props['aria-label'] === 'Show less for Design the morning page', text(items[0]))
  buttonBy(items[0], 'Show less').props.onClick()
  tree = render(props); items = all(tree).filter(node => node.type === 'li')
  check('T-231 Show less returns to the two-line report', !text(items[0]).includes('Check the disk.') && buttonBy(items[0], 'Show all'), text(items[0]))
  check('T-231 a long one-line Asked report is also shortened', text(items[1]).includes('…') && !text(items[1]).includes(longReport) && buttonBy(items[1], 'Show all'), text(items[1]))

  calls.length = 0
  buttonBy(tree, 'Clear Queen’s action list').props.onClick()
  await settle()
  tree = render(props)
  check('T-231 Clear uses the exact confirmation and success words', JSON.stringify(confirmations) === JSON.stringify(['Clear the Queen’s action list? Waiting items and tasks stay. The removed notes cannot be brought back.']) && text(tree).includes('Queen’s action list cleared.'), JSON.stringify({ confirmations, words: text(tree) }))
  check('T-231 Clear on a mixed list still sends the existing request and refreshes', calls.length === 1 && /\/crew\/api\/queen\/morning\/clear\?/.test(calls[0].url) && calls[0].options.method === 'POST' && refreshed === 1, JSON.stringify({ calls, refreshed }))

  const onlyWaiting = mount(page.QueenMorning)({ queen: { morning: [design] }, company: 'main', go: () => {}, change: () => {}, refresh: () => {} })
  check('T-231 Clear is hidden when the list contains only waiting items', !buttonBy(onlyWaiting, 'Clear Queen’s action list') && !text(onlyWaiting).includes('What the Queen did') && buttonBy(onlyWaiting, 'Open T-41'), text(onlyWaiting))
  const noTask = mount(page.QueenMorning)({ queen: { morning: [{ ...design, id: 'Q-no-task', taskId: undefined }] }, company: 'main', go: () => {}, change: () => {}, refresh: () => {} })
  check('T-231 no Open button is shown when a waiting item has no task number', !buttons(noTask).some(node => /^Open /.test(text(node))) && text(noTask).includes('What to do:'), text(noTask))
}

// ==== T-139: voice upload and Listen use the page's plain no-answer words. ====
{
  let page, active
  globalThis.window.__ModuleLoader__ = { load: ({ factory }) => { page = factory(() => ({ Fragment: 'fragment',
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat() }),
    useState: start => { const at = active.at++, hooks = active.hooks; if (!(at in hooks)) hooks[at] = typeof start === 'function' ? start() : start; return [hooks[at], value => { hooks[at] = typeof value === 'function' ? value(hooks[at]) : value }] },
    useRef: start => { const at = active.at++, hooks = active.hooks; if (!(at in hooks)) hooks[at] = { current: start }; return hooks[at] },
    useEffect() {}, useMemo: make => make() })) } }
  const source = readFileSync(fileURLToPath(new URL('../lib/client.js', import.meta.url)), 'utf8')
    .replace('let voiceInfo = { installed: false }', 'let voiceInfo = { installed: false }\n  const setVoiceInfo = value => { voiceInfo = value }')
    .replace('return { inRank, apply, inject, interpret,', 'return { Mic, Listen, setVoiceInfo, inRank, apply, inject, interpret,')
  new Function(source)()
  page.setVoiceInfo({ installed: true, speech: { installed: true, voices: [] } })
  page.setPrefs({ listen: true, speak: false })
  delete globalThis.window.speechSynthesis

  const all = (node, out = []) => { if (node && typeof node === 'object') { out.push(node); for (const child of node.children ?? []) all(child, out) } return out }
  const text = node => typeof node === 'string' || typeof node === 'number' ? String(node) : node && typeof node === 'object' ? (node.children ?? []).map(text).join('') : ''
  const mount = Component => { const hooks = []; return props => { active = { hooks, at: 0 }; return Component(props) } }
  const settle = () => new Promise(resolve => setTimeout(resolve, 10))
  const NO_ANSWER = 'The page got no answer. Check that The Collective is still running, then try again.'
  const emptyFailure = () => ({ ok: false, status: 500, json: async () => ({}) })

  class Recorder {
    constructor() { this.mimeType = 'audio/webm'; this.state = 'inactive'; Recorder.last = this }
    start() { this.state = 'recording' }
    stop() { this.state = 'inactive'; this.ondataavailable({ data: new Blob(['voice']) }); this.onstop() }
  }
  class AudioContext {
    createAnalyser() { return { fftSize: 0, getFloatTimeDomainData: values => values.fill(1) } }
    createMediaStreamSource() { return { connect() {} } }
    async decodeAudioData() { return { duration: 0.001 } }
    async close() {}
  }
  class OfflineAudioContext {
    constructor() { this.destination = {} }
    createBufferSource() { return { connect() {}, start() {} } }
    async startRendering() { return { getChannelData: () => new Float32Array([0.1]) } }
  }
  globalThis.MediaRecorder = globalThis.window.MediaRecorder = Recorder
  globalThis.AudioContext = globalThis.window.AudioContext = AudioContext
  globalThis.OfflineAudioContext = OfflineAudioContext
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { mediaDevices: { getUserMedia: async () => ({ getTracks: () => [{ stop() {} }] }) } } })

  const voiceNote = async reply => {
    const calls = []
    globalThis.fetch = async (url, options) => { calls.push({ url, options }); return reply() }
    const control = { current: null }, render = mount(page.Mic), props = { onText() {}, micRef: control }
    render(props)
    control.current.toggle()
    await settle()
    Recorder.last.stop()
    await settle()
    return { words: text(render(props)), call: calls[0] }
  }
  const offlineVoice = await voiceNote(() => { throw new TypeError('Failed to fetch') })
  check('T-139 voice upload: a failed request shows only the plain no-answer words', offlineVoice.words === NO_ANSWER && offlineVoice.call?.url === '/crew/api/voice', JSON.stringify(offlineVoice))
  const bareVoice = await voiceNote(emptyFailure)
  check('T-139 voice upload: an empty error response shows no status code', bareVoice.words === NO_ANSWER, JSON.stringify(bareVoice))
  const voiceServerWords = 'The voice service is busy. Try again.'
  const serverVoice = await voiceNote(() => ({ ok: false, status: 500, json: async () => ({ error: voiceServerWords }) }))
  check('T-139 voice upload: the server\'s own error words are kept', serverVoice.words === voiceServerWords, JSON.stringify(serverVoice))

  const listenNote = async reply => {
    const calls = []
    globalThis.fetch = async (url, options) => { calls.push({ url, options }); return reply() }
    const render = mount(page.Listen), props = { text: 'The work is finished.' }
    const tree = render(props)
    all(tree).find(node => node.type === 'button').props.onClick()
    await settle()
    return { words: text(render(props)), call: calls[0] }
  }
  const offlineListen = await listenNote(() => { throw new TypeError('Failed to fetch') })
  check('T-139 Listen: a failed request shows the plain no-answer words', offlineListen.words.includes(NO_ANSWER) && !offlineListen.words.includes('Failed to fetch') && offlineListen.call?.url === '/crew/api/speak?c=main', JSON.stringify(offlineListen))
  const bareListen = await listenNote(emptyFailure)
  check('T-139 Listen: an empty error response shows no status code', bareListen.words.includes(NO_ANSWER) && !/Request failed|500/.test(bareListen.words), JSON.stringify(bareListen))
  const listenServerWords = 'The speaker is busy. Try again.'
  const serverListen = await listenNote(() => ({ ok: false, status: 500, json: async () => ({ error: listenServerWords }) }))
  check('T-139 Listen: the server\'s own error words are kept', serverListen.words.includes(listenServerWords) && !serverListen.words.includes(NO_ANSWER), JSON.stringify(serverListen))

  // DSH can serve the page under a prefix: every kind of request follows the page's base address, and at the root nothing changes
  const documentBefore = globalThis.document
  for (const [baseURI, prefix] of [['http://box:3080/', ''], ['https://box/ui/', '/ui'], ['https://box/a/b/', '/a/b']]) {
    globalThis.document = { hidden: false, baseURI }
    const voice = await voiceNote(emptyFailure), listen = await listenNote(emptyFailure), calls = []
    globalThis.fetch = async url => { calls.push(url); return { ok: true, json: async () => ({ words: '' }) } }
    await page.tryAgain('T-3')
    check(`T-4 requests from ${baseURI} go to ${prefix}/crew/api/`, voice.call.url === `${prefix}/crew/api/voice` && listen.call.url === `${prefix}/crew/api/speak?c=main` && calls.length > 0 && calls.every(url => url.startsWith(`${prefix}/crew/api/tasks/T-3`) && url.endsWith('c=main')), JSON.stringify([voice.call.url, listen.call.url, calls]))
  }
  // T-137 behind a reverse proxy the base address can be the Collective page's own, with or without a closing slash: the
  // proxy's prefix is kept and crew/ is never said twice
  for (const [path, prefix] of [['/', ''], ['/crew', ''], ['/crew/', ''], ['/ui/', '/ui'], ['/ui/crew', '/ui'], ['/ui/crew/', '/ui'], ['/dsh/', '/dsh'], ['/dsh/crew', '/dsh'], ['/dsh/crew/', '/dsh'], ['/a/b/', '/a/b'], ['/a/b/crew/', '/a/b'], ['/dsh/crew/?tab=tasks#T-3', '/dsh'], ['//dsh//crew/', '/dsh']]) {
    globalThis.document = { hidden: false, baseURI: `https://box:8443${path}` }
    const voice = await voiceNote(emptyFailure), listen = await listenNote(emptyFailure), calls = []
    globalThis.fetch = async url => { calls.push(url); return { ok: true, json: async () => ({ words: '' }) } }
    await page.tryAgain('T-3')
    const urls = [voice.call.url, listen.call.url, ...calls]
    check(`T-137 requests from ${path} go to ${prefix}/crew/api/`, voice.call.url === `${prefix}/crew/api/voice` && listen.call.url === `${prefix}/crew/api/speak?c=main` && calls.length > 0 && calls.every(url => url.startsWith(`${prefix}/crew/api/tasks/T-3/comments?`) && url.endsWith('c=main')) && urls.every(url => !url.includes('/crew/crew/') && !url.includes('//')), JSON.stringify(urls))
  }
  // T-137 with no base address the page's own address is used: whole (href), or only its path
  const locationBefore = Object.getOwnPropertyDescriptor(globalThis, 'location')
  for (const [location, prefix] of [[{ href: 'https://box/dsh/crew/?tab=tasks', pathname: '/wrong/' }, '/dsh'], [{ pathname: '/dsh/crew/' }, '/dsh'], [{ pathname: '/ui/crew' }, '/ui'], [{ pathname: '/crew' }, ''], [{}, ''], [undefined, '']]) {
    globalThis.document = { hidden: false }
    Object.defineProperty(globalThis, 'location', { value: location, configurable: true, writable: true })
    const calls = []
    globalThis.fetch = async url => { calls.push(url); return { ok: true, json: async () => ({ words: '' }) } }
    await page.tryAgain('T-3')
    check(`T-137 with no base address, a page at ${JSON.stringify(location)} asks ${prefix}/crew/api/`, calls.length > 0 && calls.every(url => url === `${prefix}/crew/api/tasks/T-3/comments?c=main`), JSON.stringify(calls))
  }
  if (locationBefore) Object.defineProperty(globalThis, 'location', locationBefore); else delete globalThis.location
  globalThis.document = documentBefore
}

// The Layout choice (Today / Improved): saved like the look, off unless turned on, and with it off the page is drawn as before.
{
  const source = readFileSync(fileURLToPath(new URL('../lib/client.js', import.meta.url)), 'utf8')
  let page, active
  const load = () => {
    globalThis.window.__ModuleLoader__ = { load: ({ factory }) => { page = factory(() => ({ Fragment: 'fragment',
      createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat() }),
      useState: start => { const at = active.at++; if (!(at in active.hooks)) active.hooks[at] = typeof start === 'function' ? start() : start; return [active.hooks[at], value => { active.hooks[at] = typeof value === 'function' ? value(active.hooks[at]) : value }] },
      useRef: start => { const at = active.at++; if (!(at in active.hooks)) active.hooks[at] = { current: start }; return active.hooks[at] },
      useEffect() {}, useMemo: make => make() })) } }
    new Function(source)()
    return page
  }
  const all = (node, out = []) => { if (node && typeof node === 'object') { out.push(node); for (const child of node.children ?? []) all(child, out) } return out }
  const text = node => typeof node === 'string' || typeof node === 'number' ? String(node) : node && typeof node === 'object' ? (node.children ?? []).map(text).join('') : ''
  const mount = Component => { const hooks = []; return props => { active = { hooks, at: 0 }; return Component(props) } }
  const PREFS = 'dsh-crew-prefs'
  const before = store.get(PREFS)

  // Today is what you get when nothing was ever chosen, and when what was saved has no layout in it (saved before the choice existed)
  store.delete(PREFS)
  check('Layout: Today when nothing was ever saved', load().improved() === false)
  store.set(PREFS, JSON.stringify({ mode: 'full', look: 'paper', motion: true }))
  check('Layout: Today when the saved choices have no layout', load().improved() === false)
  // the choice is saved, and read back by a page that opens later
  page.setPrefs({ layout: 'next' })
  check('Layout: Improved is saved beside the look', JSON.parse(store.get(PREFS)).layout === 'next' && JSON.parse(store.get(PREFS)).look === 'paper', store.get(PREFS))
  check('Layout: Improved counts at once', page.improved() === true)
  check('Layout: Improved is read back when the page opens again', load().improved() === true)
  page.setPrefs({ layout: '' })
  check('Layout: Today is saved again', JSON.parse(store.get(PREFS)).layout === '' && page.improved() === false && load().improved() === false, store.get(PREFS))
  store.set(PREFS, JSON.stringify({ layout: 'something else' }))
  check('Layout: anything that is not Improved is Today', load().improved() === false)

  // the marker on the page's frame: none at all with Today, data-layout="next" with Improved, in every look
  store.set(PREFS, JSON.stringify({ mode: 'simple' }))
  load()
  const frameOf = () => mount(page.Page)({ ctx: {} })
  const looks = ['ice', 'borg', 'amber', 'alert', 'neon', 'midnight', 'paper', 'contrast', 'plain']
  const marks = layout => looks.map(look => { page.setPrefs({ look, layout }); const frame = frameOf(); return frame.props['data-look'] === look && frame.props.className === 'crew' ? frame.props['data-layout'] : 'not the frame' })
  check('Layout: with Today the frame has no data-layout, in all nine looks', marks('').every(mark => mark === undefined), JSON.stringify(marks('')))
  check('Layout: with Improved the frame has data-layout="next", in all nine looks', marks('next').every(mark => mark === 'next'), JSON.stringify(marks('next')))
  page.setPrefs({ look: 'ice', layout: '' })
  check('Layout: Today adds no class to the frame', frameOf().props.className === 'crew')

  // Home's order follows the choice
  const lead = { name: 'Lead', paused: false, running: [], cli: 'dsh' }
  const homeState = { company: 'main', companies: [{ id: 'main', name: 'Main' }], agents: [lead], team: [lead], workers: [], now: '2026-12-07T14:00:00.000Z', runners: [], dsh: { models: [] }, modelBook: { models: [{ cli: 'dsh', model: '' }], uses: [] },
    tasks: [{ id: 'T-1', title: 'Count the chairs', status: 'in_review', assignee: 'Lead', updatedAt: '2026-12-07T13:00:00.000Z' }], approvals: [{ id: 'A-1', by: 'Lead', status: 'pending', text: 'Wooden or metal?' }] }
  const quietState = { ...homeState, tasks: [], approvals: [] }
  const homeProps = state => ({ state, go: () => {}, actions: { run: () => {} }, refresh: () => {}, change: () => {} })
  const partOf = node => node.props.className === 'crew-hello' ? 'hello' : all(node).some(inner => inner.type === page.CommandBar) ? 'order box'
    : text(node).startsWith('Needs you') ? 'needs you' : text(node).startsWith('Working now') ? 'working' : text(node).includes('Set up or check my tools') ? 'tools' : 'other'
  const orderOf = (state, layout) => { page.setPrefs({ mode: 'simple', layout, hints: { setup: false } }); const home = mount(page.Home)(homeProps(state)); return home.children.filter(Boolean).find(part => Array.isArray(part.children) && part.children.some(inner => inner?.props?.className === 'crew-hello')).children.filter(Boolean).map(partOf).filter(part => part !== 'other').join(' > ') }
  check('Layout: Today keeps Home in the order it has always had', orderOf(homeState, '') === 'hello > tools > order box > needs you > working', orderOf(homeState, ''))
  check('Layout: Today keeps that order when nothing needs you', orderOf(quietState, '') === 'hello > tools > order box > needs you > working', orderOf(quietState, ''))
  check('Layout: Improved puts Needs you first on Home, the order box under it and the tools last', orderOf(homeState, 'next') === 'needs you > hello > order box > working > tools', orderOf(homeState, 'next'))
  check('Layout: Improved leaves Needs you under the order box while nothing needs you', orderOf(quietState, 'next') === 'hello > order box > needs you > working > tools', orderOf(quietState, 'next'))
  const cards = layout => { page.setPrefs({ layout }); const home = mount(page.Home)(homeProps(homeState)); return all(home).filter(node => typeof node.type === 'function' && ['Ask', 'ReviewCard'].includes(node.type.name)).length }
  check('Layout: the same cards are under Needs you either way', cards('') === 2 && cards('next') === 2)

  // the Needs you screen: its own class for styling with Improved only
  const inboxClass = layout => { page.setPrefs({ layout }); return mount(page.Inbox)({ state: homeState, go: () => {} }).props.className }
  check('Layout: the Needs you screen has its own class with Improved only', inboxClass('') === 'crew-scroll' && inboxClass('next') === 'crew-scroll crew-inbox', `${inboxClass('')} | ${inboxClass('next')}`)

  // the What now box says what it is with Improved only, and a card has one main button
  const nowTask = { id: 'T-1', title: 'Count the chairs', status: 'in_review', assignee: 'Lead' }
  const nowWords = layout => { page.setPrefs({ layout }); return text(mount(page.WhatNow)({ task: nowTask, state: { team: [lead] }, patch: () => {}, accept: () => {}, stop: () => {}, toReply: () => {} })) }
  check('Layout: the What now box carries its heading with Improved only', !nowWords('').includes('What now') && nowWords('next').startsWith('What now'), `${nowWords('')} | ${nowWords('next')}`)
  const failedTask = { id: 'T-2', title: 'Print the list', status: 'blocked', failed: true, assignee: 'Lead', updatedAt: '2026-12-07T13:00:00.000Z', note: { text: 'run failed' } }
  const mainOnCard = layout => {
    page.setPrefs({ layout })
    const card = mount(page.ReviewCard)({ task: failedTask, state: homeState, go: () => {}, refresh: () => {} })
    return all(card).filter(node => typeof node.type === 'function').map(node => node.type === page.TryAgain ? 'Try again' : node.props.main === false ? '' : 'Send').filter(Boolean).join(' + ')
  }
  check('Layout: a stuck card has two main buttons today and one (Try again) with Improved', mainOnCard('') === 'Try again + Send' && mainOnCard('next') === 'Try again', `${mainOnCard('')} | ${mainOnCard('next')}`)

  // the Team map: a mark for each state with Improved only; where the squares sit does not change
  const worker = { id: 'w1', status: 'running', member: 'Busy', startedAt: '2026-12-07T13:59:00.000Z' }
  const crewOf = [{ name: 'Top', cli: 'dsh', running: [], paused: false }, { name: 'Busy', reportsTo: 'Top', cli: 'dsh', running: [worker], paused: false }, { name: 'Held', reportsTo: 'Top', cli: 'dsh', running: [], paused: true },
    { name: 'Lost', reportsTo: 'Top', cli: 'dsh', running: [], paused: false }, { name: 'Loose', reportsTo: 'Top', cli: '', running: [], paused: false }]
  const mapState = { ...quietState, agents: crewOf, workers: [worker], tasks: [{ id: 'T-9', title: 'Find the key', status: 'blocked', assignee: 'Lost' }] }
  const mapOf = layout => { page.setPrefs({ layout }); const map = mount(page.LiveTab)({ state: mapState, go: () => {}, mini: true }); const called = agent => text(all(agent).find(node => node.type === 'title')).split(' · ')[0]; const order = mapState.agents.map(agent => agent.name); return all(map).filter(node => node.type === 'g' && node.props.className === 'agent').sort((left, right) => order.indexOf(called(left)) - order.indexOf(called(right))) } // in the team's order: the New layout draws working agents last, so their words lie on top
  const markOf = agent => { const inner = all(agent); const mark = inner.find(node => /^mark/.test(node.props.className ?? '')); const core = inner.find(node => node.props.className === 'core'); return mark ? (mark.props.d ?? mark.props.className) : `core ${core.props.width}` }
  const today = mapOf(''), next = mapOf('next')
  check('Layout: today every agent on the map has the one small square and no mark', today.map(markOf).join(' | ') === 'core 12 | core 12 | core 12 | core 12 | core 12', today.map(markOf).join(' | '))
  check('Layout: Improved marks working (lit square), paused (two bars), stuck (cross) and not linked (slash)', next.map(markOf).join(' | ') === 'core 12 | core 16 | mark bars | M-9-9L9 9M9-9L-9 9 | M-10 10L10-10', next.map(markOf).join(' | '))
  check('Layout: the squares sit in the same places either way', today.map(agent => agent.props.transform).join(' ') === next.map(agent => agent.props.transform).join(' ') && today.length === 5)
  check('Layout: the name on the map has its own class with Improved only', today.every(agent => !all(agent).some(node => node.props.className === 'name' || node.props.className === 'words')) && next.every(agent => all(agent).filter(node => node.props.className === 'name').length === 1 && all(agent).filter(node => node.props.className === 'words').length === 1))
  const wordsOn = agent => all(agent).filter(node => node.type === 'text' || node.type === 'title').map(text).sort().join(' / ')
  check('Layout: the same words are on the map either way', today.map(wordsOn).join('|') === next.map(wordsOn).join('|'), `${today.map(wordsOn).join('|')}\n${next.map(wordsOn).join('|')}`)

  // the styles: one marked block, after the phone rule and before the two "stay still" rules, and every rule in it is for Improved only
  const css = /const CSS = `([\s\S]*?)\n`/.exec(source)[1]
  const begin = css.indexOf('/* ---- Layout: Improved (begin)'), endMark = '/* ---- Layout: Improved (end) */', end = css.indexOf(endMark)
  check('Layout: the styles have one marked block', begin > 0 && end > begin && css.indexOf('/* ---- Layout: Improved (begin)', begin + 1) === -1 && css.indexOf(endMark, end + 1) === -1)
  const after = css.slice(end + endMark.length).trim().split('\n')
  check('Layout: the two "stay still" rules are still the last rules of the page', after.length === 2 && after[0].startsWith(".crew[data-still='true'] *") && after[1].startsWith('@media (prefers-reduced-motion: reduce)') && after.every(line => line.includes('animation: none !important')), after.join('\n'))
  check('Layout: the marked block comes after the phone rule', css.lastIndexOf('@container (max-width: 520px)', begin) > 0 && css.slice(0, begin).trimEnd().endsWith('}'))
  // every rule, also inside @media / @container / @supports, must start with the marker; @keyframes are left alone
  const rulesOf = (block, found = []) => {
    let at = 0
    while (at < block.length) {
      const open = block.indexOf('{', at)
      if (open === -1) break
      let depth = 1, close = open + 1
      while (close < block.length && depth) { if (block[close] === '{') depth++; else if (block[close] === '}') depth--; close++ }
      const head = block.slice(at, open).trim(), body = block.slice(open + 1, close - 1)
      if (/^@(-webkit-)?keyframes\b/.test(head)) { /* movement steps have no selector of the page's in them */ }
      else if (head.startsWith('@')) rulesOf(body, found)
      else found.push(...head.split(',').map(one => one.trim()))
      at = close
    }
    return found
  }
  const selectors = rulesOf(css.slice(begin, end).replace(/\/\*[\s\S]*?\*\//g, ''))
  const stray = selectors.filter(one => !one.startsWith(".crew[data-layout='next']"))
  check('Layout: every rule in the marked block starts with .crew[data-layout=\'next\']', selectors.length > 0 && stray.length === 0, stray.join(' ; '))
  check('Layout: the rule check itself sees rules inside @container and skips @keyframes', rulesOf("@container (max-width: 520px) { .a, .b { x: 1; } @media print { .c { y: 2; } } } @keyframes k { from { o: 0; } to { o: 1; } } .d { z: 3; }").join(' ') === '.a .b .c .d')
  check('Layout: no rule outside the marked block speaks of the layout', !(css.slice(0, begin) + css.slice(end)).replace(/\/\*[\s\S]*?\*\//g, '').includes('data-layout'))

  // round two's styling, all under the marker: readable sizes, the machine-only parts, the phone, and the parts round two never saw
  const marked = css.slice(begin, end).replace(/\/\*[\s\S]*?\*\//g, ''), NEXT = ".crew[data-layout='next']", TECH = `${NEXT}[data-deco='tech']`
  const small = [...marked.matchAll(/font-size:\s*([\d.]+)px/g)].map(found => Number(found[1])).filter(size => size < 12)
  check('Layout: Improved sets no text under 12px', small.length === 0 && marked.includes('--fs-small: 12px'), small.join(' '))
  check('Layout: Improved writes colours by hand only where a look gets its own values', marked.split('\n').filter(line => /#[0-9a-f]{3,8}\b|rgba?\(/i.test(line)).every(line => line.startsWith(`${NEXT}[data-look='`)))
  check('Layout: Improved gives the five machine looks their own brighter lines and quiet text', ['borg', 'amber', 'ice', 'alert', 'neon'].every(look => new RegExp(`^${NEXT.replace(/[.[\]]/g, '\\$&')}\\[data-look='${look}'\\] \\{ --line: `, 'm').test(marked)))
  const glows = [...marked.matchAll(/([^{}]+)\{([^{}]*var\(--glow(?:-soft|-warn|-text)?\)[^{}]*)\}/g)].flatMap(found => found[1].split(',').map(one => one.trim())).filter(one => !one.startsWith(TECH))
  check('Layout: with Improved only the machine looks glow', glows.length === 0 && marked.includes(`${NEXT} { --fs-small`) && /--glow-soft: none; --glow-warn: none; --glow-text: none;/.test(marked), glows.join(' ; '))
  check('Layout: Improved styles Needs you, the order box, the What now box and the warning frame', [`${TECH} .crew-panel[data-k='alert'] {`, `${TECH} .crew-panel:has(> div > .crew-cmd) {`, `${TECH} .crew-now:has(> .crew-now-title) {`, `${TECH} .crew-inbox .crew-card {`, `${NEXT} .crew-now .crew-now-title {`].every(piece => marked.includes(piece)))
  check('Layout: Improved styles the attempts, the disk warning, the chain of command and the folded map', [`${NEXT} .crew-steps > .crew-card {`, `${NEXT} .crew-update[data-kind='disk'] {`, `${NEXT} .crew-kids {`, `${NEXT} .crew-live .agent .fold {`].every(piece => marked.includes(piece)))
  const phone = /@container \(max-width: 520px\) \{([\s\S]*?)\n\}/.exec(marked)?.[1] ?? ''
  check('Layout: Improved makes every press area on a phone 44px or more', phone.includes(`${NEXT} .crew-btn, ${NEXT} .crew-nav,`) && /\{ min-height: 44px; \}/.test(phone) && phone.includes('50% - 22px') && phone.includes(`${NEXT} select, ${NEXT} input[type=text]`))
  check('Layout: Improved puts Help and Settings on the title row of a phone', phone.includes(`${NEXT} .crew-top > .crew-inline { flex: 1 1 100%; order: 3; }`))

  // the Design-Director's points: warnings are not What now, the quiet fold stays quiet, a stuck agent stays red, press areas on the map
  check('Layout: only the real What now box (the one with the heading) gets the live frame; an "are you sure" box gets the warning edge', marked.includes(`${TECH} .crew-now:has(> .crew-now-title) { border: 2px solid var(--live);`) && marked.includes(`${TECH} .crew-now:not(:has(> .crew-now-title)) { border: 1px solid var(--warn);`) && marked.includes(`${NEXT} .crew-now:not(:has(> .crew-now-title)) { border-left-color: var(--warn); }`) && !marked.includes(`${TECH} .crew-now {`))
  check('Layout: the What now heading is drawn in one place only, the What now box itself', source.split("className: 'crew-now-title'").length === 2 && /function WhatNow\([\s\S]{0,2600}className: 'crew-now-title'/.test(source))
  check('Layout: "Yes, keep this one" is filled in the danger colour with the words in the colour made for filled buttons', marked.includes(`${NEXT} .crew-btn.crew-danger[data-main='true'], ${NEXT} .crew-btn.crew-danger[data-main='true']:hover { color: var(--on-live); background: var(--bad);`))
  check('Layout: what a boss is handling stays quiet on Needs you: no warning edge, no glow', marked.includes(`${TECH} .crew-inbox > details.crew-card, ${TECH} .crew-inbox > details.crew-card > .crew-card { border: 1px solid var(--line); background: var(--panel-quiet); box-shadow: none; }`))
  check('Layout: a stuck agent keeps its thick red outline, red centre and red words in the machine looks', marked.includes(`${TECH} .crew-live .agent[data-s='stuck'] .disc { stroke: var(--bad); stroke-width: 2.5; stroke-dasharray: 9 5; }`) && marked.includes(`${TECH} .crew-live .agent[data-s='stuck'] .core { fill: var(--bad); }`) && marked.includes(`${TECH} .crew-live .agent[data-s='stuck'] text.sub, ${TECH} .crew-live .agent[data-in='stuck'] text.within { fill: var(--bad); }`))
  check('Layout: on an attempt card an open "What changed" is not a second filled button', marked.includes(`${NEXT} .crew-steps > .crew-card .crew-btn[aria-pressed='true']:not([data-main='true'])`))
  const hits = agent => all(agent).filter(node => node.props.className === 'hit').length
  check('Layout: today no agent on the map has a press area drawn; with Improved every agent has one', today.every(agent => hits(agent) === 0) && next.every(agent => hits(agent) >= 1) && marked.includes(`${NEXT} .crew-live .agent > .hit { transform-origin: 0 0;`))
  check('Layout: the look the page starts with is still Ice, and the looks keep their order', /look: 'ice', layout: '', motion: true/.test(source) && [.../const LOOKS = \[([\s\S]*?)\n  \]/.exec(source)[1].matchAll(/^    \['([a-z]+)'/gm)].map(found => found[1]).join(' ') === 'ice borg amber alert neon midnight paper contrast plain')

  // the size of the unseen press areas on the map: what a thumb needs when there is room, less when agents sit close, never overlapping
  const far = [{ x: 0, y: 0, fold: false }, { x: 190, y: 0, fold: true }, { x: -95, y: 165, fold: true }], close = [{ x: 0, y: 0, fold: false }, { x: 70, y: 0, fold: false }]
  check('Layout: an empty placeholder line with no words draws nothing under Improved', /\.crew\[data-layout='next'\] \.crew-empty:empty \{ display: none; \}/.test(source))
  {
    const size = box => [box[2] - box[0], box[3] - box[1]].map(side => Math.round(side * 100) / 100).join('x')
    const over = (one, other) => Math.min(one[2], other[2]) - Math.max(one[0], other[0]) > 0.01 && Math.min(one[3], other[3]) - Math.max(one[1], other[1]) > 0.01
    const flat = areas => areas.flatMap(area => [area.agent, ...(area.fold ? [area.fold] : [])])
    const clear = areas => flat(areas).every((one, index, all) => all.slice(index + 1).every(other => !over(one, other)))
    const apart = page.mapPressAreas([{ x: 0, y: 0 }, { x: 190, y: 0, fold: [40, 40] }, { x: -95, y: 165, fold: [40, 40] }], 84)
    check('Layout: a press area on the map is as large as a thumb needs when the agents sit far enough apart, and none lies over another', flat(apart).every(box => size(box) === '84x84') && clear(apart) && page.mapPressAreas([], 300).length === 0, flat(apart).map(size).join())
    check('Layout: an agent with room all round has its press area centred on its square; beside its own fold mark it grows the other way', apart[0].agent.join() === '-42,-42,42,42' && apart[1].agent[2] === 218 && apart[1].fold[0] === 218 && apart[1].fold[3] === -20, JSON.stringify(apart[1]))
    const small = page.mapPressAreas(far, 30)
    check('Layout: a press area on the map is never smaller than the square it belongs to', small.every(area => size(area.agent) === '52x52'), small.map(area => size(area.agent)).join())
    const tight = page.mapPressAreas(close, 200)
    check('Layout: where agents sit close together each press area takes the room there is and they meet half way, never one over the other', clear(tight) && Math.abs(tight[0].agent[2] - 35) < 5 && Math.abs(tight[1].agent[0] - tight[0].agent[2]) < 0.01 && size(tight[0].agent) === size(tight[1].agent) && tight[0].agent[3] - tight[0].agent[1] === 200 && tight[0].agent[2] - tight[0].agent[0] > 150, JSON.stringify(tight))
    // a ring of sixty drawn small: every area is at least its square, some get more, none overlaps
    const ring = Array.from({ length: 44 }, (_, index) => ({ x: Math.cos(index / 44 * Math.PI * 2) * 570, y: Math.sin(index / 44 * Math.PI * 2) * 570 }))
    const many = page.mapPressAreas(ring, 44 * 4)
    check('Layout: on a crowded ring every press area is at least the square, larger where there is room, and none lies over another', clear(many) && many.every(area => area.agent[2] - area.agent[0] >= 52 && area.agent[3] - area.agent[1] >= 52) && many.some(area => (area.agent[2] - area.agent[0]) * (area.agent[3] - area.agent[1]) > 52 * 52 * 2), many.slice(0, 3).map(area => size(area.agent)).join())
    check('Layout: the press areas are sized one by one by the page, and the styles draw them from those numbers', marked.includes(`${NEXT} .crew-live .agent > .hit { transform-origin: 0 0; transform: translate(calc(var(--press-x, 0) * 1px), calc(var(--press-y, 0) * 1px)) scale(calc(var(--press-w, 52) / 52), calc(var(--press-h, 52) / 52)); }`) && marked.includes(`${NEXT} .crew-live .fold > .hit { transform-origin: left bottom; transform: scale(calc(var(--press-w, 22) / 22 / var(--map-k, 1)), calc(var(--press-h, 22) / 22 / var(--map-k, 1))); }`) && !source.includes('--map-press'))
    // which fold marks are drawn
    const fold = (box, owner, ring = 1) => ({ box, owner, ring })
    const marks = [fold([30, 0, 60, 20], 0), fold([130, 0, 160, 20], 1), fold([230, 0, 250, 20], 2, 2)]
    const drawn = (folds, around) => [...page.mapFolds(folds, around)].sort((left, right) => left - right).join()
    check('Layout map fold marks: marks that touch nothing are all drawn, also beside their own square', drawn(marks) === '0,1,2' && drawn(marks, { squares: [[0, 10, 29, 40, 0]] }) === '0,1,2' && drawn([]) === '')
    check('Layout map fold marks: where a mark would lie on another agent\'s square, no mark of that ring is drawn, and none further out', drawn(marks, { squares: [[50, 10, 80, 40, 5]] }) === '' && drawn(marks, { squares: [[240, 10, 270, 40, 5]] }) === '0,1')
    check('Layout map fold marks: two marks keep 2px from each other', drawn([fold([0, 0, 30, 20], 0), fold([31, 0, 60, 20], 1)]) === '' && drawn([fold([0, 0, 30, 20], 0), fold([32, 0, 60, 20], 1)]) === '0,1')
    check('Layout map fold marks: a mark under the map\'s title or buttons is left out by itself', drawn(marks, { covers: [[120, 15, 200, 60]] }) === '0,2')
    check('Layout: a fold mark that is not drawn is hidden and takes no press, and neither does a word that is not drawn', marked.includes(`${NEXT} .crew-live .fold[data-quiet] { opacity: 0; }`) && marked.includes(`${NEXT} .crew-live .fold[data-quiet], ${NEXT} .crew-live .fold[data-quiet] > .hit, ${NEXT} .crew-live text[data-quiet] { pointer-events: none; }`))
  }
  check('Layout: folding the map is the same with Today and with Improved', /const big = agents\.length > 24, tops = under\(undefined\)/.test(source))

  // the words on the Team map under Improved: one calm size on the screen at any width and zoom, and never touching anything
  {
    const rule = piece => marked.includes(piece)
    check('Layout: the words on the map are drawn at one size on the screen: the page says how many map units a screen pixel is, with no upper or lower stop', source.includes("const k = Math.max(view[2] / edge.width, view[3] / edge.height)") && source.includes("box.style.setProperty('--map-k', k.toFixed(3))") && !/Math\.min\(1\.25/.test(source) && rule(`${NEXT} .crew-live .words { transform: translate(0, 32px) scale(var(--map-k, 1)); }`))
    check('Layout: a name on the map is 13 to 15px on the screen and the lines under it 12 to 12.5px, in every look', rule(`${NEXT} .crew-live text.name, ${TECH} .crew-live text.name { font-size: clamp(13px, calc(19px - 3px * var(--map-k, 1)), 15px); font-weight: 600;`) && rule(`${NEXT} .crew-live .agent .fold text { font-size: clamp(12px, calc(13.5px - .75px * var(--map-k, 1)), 12.5px); }`) && !/crew-live text\.name \{ font-size: 20px/.test(marked) && !/\.crew-live text\.(sub|doing)[^{]*\{[^}]*font-size: 13px/.test(marked))
    check('Layout: a word that is taken off the map is only made unseen, with no movement, and only under Improved', rule(`${NEXT} .crew-live text[data-quiet] { opacity: 0; }`) && !css.slice(0, begin).includes('data-quiet') && /if \(!improved\(\)\) \{ if \(tidied\.current\) \{ tidied\.current = false; mapUntidy\(box\) \} return \}/.test(source))
    // which lines are drawn, and where: a folded lead of a big team, not the small map
    const kids = Array.from({ length: 24 }, (_, index) => ({ name: `Hand-${index + 1}`, reportsTo: 'Lead', cli: 'dsh', running: index === 0 ? [worker] : [], paused: false }))
    const bigState = { ...quietState, agents: [{ name: 'Top', cli: 'dsh', running: [], paused: false }, { name: 'Lead', reportsTo: 'Top', cli: 'dsh', running: [], paused: false, openTasks: 2 }, ...kids], workers: [{ ...worker, member: 'Hand-1' }], tasks: [] }
    const leadOf = layout => { page.setPrefs({ layout }); const map = mount(page.LiveTab)({ state: bigState, go: () => {} }); return all(map).filter(node => node.type === 'g' && node.props.className === 'agent')[1] }
    const linesOf = agent => all(agent).filter(node => node.type === 'text').map(node => `${node.props.className ?? 'name'}@${node.props.y}:${text(node)}`).join(' | ')
    const oldLead = leadOf(''), newLead = leadOf('next')
    check('Layout: today the words of a folded lead sit where they always sat', linesOf(oldLead) === 'sub@-52:2 of 26 | name@68:Lead | undefined@-32:+24 | within@122:1 working inside | model@86:DSH default | sub@104:2 open'.replace('undefined', 'name'), linesOf(oldLead))
    check('Layout: with Improved what the agent runs on comes right under its name, then the other lines, one under the other with no gap', linesOf(newLead) === 'sub@-7:2 of 26 | name@-31.5:+24 | name@14:Lead | sub@45:2 open | within@60:1 working inside | model@30:DSH default', linesOf(newLead))
    const badge = agent => all(agent).filter(node => node.type === 'rect' && node.props.y < -40 && node.props.height <= 22).map(node => `${node.props.width}x${node.props.height}`).join()
    check('Layout: with Improved the fold mark is only as wide as its number; today it is as it was', badge(oldLead) === '46x22' && badge(newLead) === '38x20', `${badge(oldLead)} ${badge(newLead)}`)
    page.setPrefs({ layout: 'next' })
    const flatState = { ...bigState, agents: [bigState.agents[0], ...kids.slice(0, 9).map(kid => ({ ...kid, reportsTo: 'Top' }))] }
    const quietOne = all(mount(page.LiveTab)({ state: flatState, go: () => {} })).filter(node => node.type === 'g' && node.props.className === 'agent').find(agent => text(all(agent).find(node => node.type === 'title')).startsWith('Hand-2 '))
    check('Layout: an agent with nothing to say has its model right under its name, not after an empty line', linesOf(quietOne).endsWith('name@14:Hand-2 | sub@undefined: | model@30:DSH default'), linesOf(quietOne))

    // mapWords: which words are drawn. Boxes are [left, top, right, bottom] on the screen.
    const { mapWords } = page
    const word = (box, rank, owner, more = {}) => ({ box, rank, owner, first: 0, ring: 1, stack: true, ...more })
    const shown = (words, around) => [...mapWords(words, around)].sort((left, right) => left - right).join()
    const two = [word([0, 0, 50, 14], 0, 'a'), word([0, 15, 50, 28], 1, 'a'), word([100, 0, 150, 14], 0, 'b'), word([100, 15, 150, 28], 1, 'b')]
    check('Layout map words: words that touch nothing are all drawn', shown(two) === '0,1,2,3' && shown([]) === '')
    check('Layout map words: a name that would touch a square is left out with every line under it; the others stay', shown(two, { fixed: [[40, 5, 60, 25]] }) === '2,3')
    const pair = box => shown([word([0, 0, 50, 14], 0, 'a'), word(box, 0, 'b')])
    check('Layout map words: words of two agents keep a clear gap of one letter (8px) from each other to the left and right', pair([57, 0, 90, 14]) === '0' && pair([58, 0, 90, 14]) === '0,1')
    check('Layout map words: ... and above, below and corner to corner as well', pair([0, 21, 50, 35]) === '0' && pair([0, 22, 50, 36]) === '0,1' && pair([57, 21, 90, 35]) === '0' && pair([58, 21, 90, 35]) === '0,1' && pair([-40, -21, -7, -7]) === '0')
    check('Layout map words: a word keeps that gap from another agent\'s square or fold mark, but sits under its own as it is drawn', shown([word([0, 0, 50, 14], 0, 'a')], { fixed: [[10, -30, 40, -4, 'b']] }) === '' && shown([word([0, 0, 50, 14], 0, 'a')], { fixed: [[10, -30, 40, -4, 'a']] }) === '0' && shown([word([0, 0, 50, 14], 0, 'a')], { fixed: [[10, -30, 40, -4]] }) === '')
    check('Layout map words: the lines of one agent sit right under each other', shown([word([0, 0, 50, 14], 0, 'a'), word([0, 14, 50, 27], 1, 'a'), word([0, 27, 50, 40], 2, 'a')]) === '0,1,2')
    check('Layout map words: a word keeps the gap from the words of the map\'s title, and only has to stay off the bar of buttons', shown([word([0, 30, 50, 44], 0, 'a')], { titles: [[0, 0, 200, 24]] }) === '' && shown([word([0, 32, 50, 46], 0, 'a')], { titles: [[0, 0, 200, 24]] }) === '0' && shown([word([0, 30, 50, 44], 0, 'a')], { covers: [[0, 0, 200, 24]] }) === '0')
    check('Layout map words: on a map that cannot be moved a name cut off by the edge is left out; on one that can be dragged it stays', shown([word([-5, 30, 50, 44], 0, 'a')], { room: [0, 0, 300, 200], still: true }) === '' && shown([word([-5, 30, 50, 44], 0, 'a')], { room: [0, 0, 300, 200] }) === '0')
    const stack = [word([0, 0, 50, 14], 0, 'a'), word([0, 15, 70, 28], 1, 'a'), word([0, 29, 50, 42], 2, 'a'), word([0, 43, 50, 56], 4, 'a'), word([60, 20, 110, 34], 0, 'b', { first: 5 })]
    check('Layout map words: a lesser line gives way to a name, and the lines stacked under it go with it, so the stack has no gap', shown(stack) === '0,4')
    const peers = [word([0, 0, 50, 14], 0, 'a'), word([-20, 15, 70, 28], 1, 'a'), word([80, 0, 130, 14], 0, 'b'), word([60, 15, 150, 28], 1, 'b'), word([300, 0, 350, 14], 0, 'c'), word([280, 15, 370, 28], 1, 'c')]
    check('Layout map words: a lesser line is drawn for all agents of the same standing or for none of them', shown(peers) === '0,2,4')
    check('Layout map words: an agent of higher standing keeps its line where those of lower standing lose theirs', shown(peers.map((one, index) => index < 2 ? { ...one, first: -1 } : one)) === '0,1,2,4')
    const rest = [word([0, 0, 50, 14], 0, 'a'), word([0, 15, 50, 28], 4, 'a'), word([100, 0, 150, 14], 0, 'b'), word([100, 15, 150, 28], 4, 'b'), word([0, -20, 50, -6], 5, 'a', { stack: false }), word([100, -20, 150, -6], 5, 'b', { stack: false })]
    check('Layout map words: what an agent runs on and its number in the team are drawn for everyone in view or for no one', shown(rest) === '0,1,2,3,4,5' && shown(rest, { fixed: [[120, 23, 130, 40]] }) === '0,2,4,5' && shown(rest, { fixed: [[120, -30, 130, -10]] }) === '0,1,2,3')
    const room = [0, 0, 400, 300], covers = [[0, 250, 200, 300]]
    const edge = [word([10, 200, 60, 214], 0, 'a'), word([10, 255, 60, 268], 1, 'a'), word([300, 200, 350, 214], 0, 'b'), word([300, 215, 350, 228], 1, 'b'), word([380, 100, 430, 114], 0, 'c'), word([370, 115, 440, 128], 1, 'c'), word([100, 260, 150, 274], 0, 'd')]
    check('Layout map words: nothing is drawn under the map\'s buttons, and a lesser line cut off by the edge of the map is left out by itself', shown(edge, { room, covers }) === '0,2,3,4')
    const ringOf = fits => [word([0, 0, 50, 14], 0, 'lead'), ...Array.from({ length: 6 }, (_, index) => word([index < fits ? 100 + index * 60 : 0, index < fits ? 50 : 5, index < fits ? 150 + index * 60 : 50, index < fits ? 64 : 19], 0, `hand-${index}`, { ring: 2, first: 20 })), word([0, 100, 50, 114], 0, 'far', { ring: 3, first: 30 })]
    check('Layout map words: on a ring where fewer than half of the names find room none is drawn, and none further out', shown(ringOf(3)) === '0,1,2,3,7' && shown(ringOf(2)) === '0')
    // whatever the boxes, nothing that is drawn touches anything else that is drawn, a square or the buttons
    let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648
    const touching = (one, other) => Math.min(one[2], other[2]) - Math.max(one[0], other[0]) > 0 && Math.min(one[3], other[3]) - Math.max(one[1], other[1]) > 0
    let clean = true, some = 0
    for (let round = 0; round < 60; round++) {
      const fixed = Array.from({ length: 30 }, () => { const x = rnd() * 600, y = rnd() * 500; return [x, y, x + 26, y + 26] })
      const words = Array.from({ length: 30 }, (_, owner) => { const x = rnd() * 600, y = rnd() * 500, ring = Math.floor(rnd() * 4); return [0, 1, 2, 3, 4].map(rank => word([x - 40 - rnd() * 40, y + rank * 15, x + 40 + rnd() * 40, y + rank * 15 + 14], rank, owner, { ring, first: ring * 10 + Math.floor(rnd() * 3) })) }).flat()
      const keep = [...mapWords(words, { fixed, covers: [[0, 440, 300, 500]], room: [0, 0, 600, 500] })].map(index => words[index].box)
      some += keep.length
      if (keep.some((one, index) => fixed.some(other => touching(one, other)) || touching(one, [0, 440, 300, 500]) || keep.slice(index + 1).some(other => touching(one, other)))) clean = false
    }
    check('Layout map words: whatever the map, no word that is drawn touches another word, a square or the map\'s buttons', clean && some > 100, String(some))
    // ... and words of different agents are never closer than the clear gap, in any direction
    {
      const closer = (one, other) => Math.min(one[2], other[2]) - Math.max(one[0], other[0]) > -8 && Math.min(one[3], other[3]) - Math.max(one[1], other[1]) > -8
      let apart = true, count = 0
      for (let round = 0; round < 60; round++) {
        const fixed = Array.from({ length: 20 }, (_, owner) => { const x = rnd() * 600, y = rnd() * 500; return [x, y, x + 26, y + 26, owner] })
        const words = fixed.flatMap((square, owner) => { const ring = Math.floor(rnd() * 4), x = square[0] + 13, y = square[3] + 5; return [0, 1, 2, 3, 4].map(rank => word([x - 30 - rnd() * 40, y + rank * 15, x + 30 + rnd() * 40, y + rank * 15 + 14], rank, owner, { ring, first: ring * 10 + Math.floor(rnd() * 3) })) })
        const keep = [...mapWords(words, { fixed, room: [-100, -100, 800, 700] })].map(index => words[index])
        count += keep.length
        if (keep.some((one, index) => fixed.some(other => other[4] !== one.owner && closer(one.box, other)) || keep.slice(index + 1).some(other => other.owner !== one.owner && closer(one.box, other.box)))) apart = false
      }
      check('Layout map words: whatever the map, words of two agents are never closer than 8px in any direction, nor a word to another agent\'s square', apart && count > 100, String(count))
    }
    // mapTidy: the whole tidy-up runs from what is on the page alone, so the page can run it after any draw, the first
    // one too, and with movement switched off. A made-up map: 300 wide on the screen, 600 map units across (2 units a pixel).
    {
      const attrs = start => { const held = new Map(Object.entries(start)); return { getAttribute: name => held.get(name) ?? null, setAttribute: (name, value) => held.set(name, String(value)), removeAttribute: name => held.delete(name), has: name => held.has(name) } }
      const styled = () => { const held = new Map(); return { setProperty: (name, value) => held.set(name, String(value)), removeProperty: name => held.delete(name), get: name => held.get(name) } }
      const rect = (left, top, right, bottom) => ({ getBoundingClientRect: () => ({ left, top, right, bottom, width: right - left, height: bottom - top }) })
      const agentAt = (x, y, state, name, wide) => {
        const sx = 150 + x / 2, sy = 100 + y / 2
        const group = { ...attrs({ transform: `translate(${x} ${y})`, 'data-s': state }) }
        const disc = rect(sx - 13, sy - 13, sx + 13, sy + 13), hit = { parentNode: group, style: styled() }
        const label = { ...attrs({ class: 'name' }), ...rect(sx - wide / 2, sy + 18, sx + wide / 2, sy + 32), textContent: name, parentNode: {} }
        group.querySelector = () => null
        group.querySelectorAll = query => query === '.disc' ? [disc] : query === '.hit' ? [hit] : query === '.words > text' ? [label] : query === 'text' ? [label] : []
        return { group, hit, label }
      }
      const one = agentAt(-100, 0, 'idle', 'Alder', 60), two = agentAt(40, 0, 'idle', 'Birch', 60), three = agentAt(200, 0, 'stuck', 'Cedar', 60)
      const made = [one, two, three]
      const svg = { ...attrs({ viewBox: '-300 -200 600 400' }), ...rect(0, 0, 300, 200), style: styled(), parentNode: { querySelectorAll: () => [] }, querySelectorAll: query => query === 'g.agent' ? made.map(entry => entry.group) : [] }
      const crew = { ...attrs({}), querySelector: () => null, querySelectorAll: query => query === '.crew-live svg' ? [svg] : [] }
      page.setPrefs({ layout: 'next', motion: false })
      page.apply.movement.moveAfterDraw(crew, 'main/home')
      // Alder's name ends at 130 and Birch's begins at 140 on the screen: 10px apart, so both stay. Cedar is stuck and is served first.
      check('Layout map tidy: with movement off, the first draw already sets the size of the words, the press areas and which words are drawn', svg.style.get('--map-k') === '2.000' && made.every(entry => !entry.label.has('data-quiet')) && one.hit.style.get('--press-w') === '88.00' && one.hit.style.get('--press-h') === '88.00', `${svg.style.get('--map-k')} ${one.hit.style.get('--press-w')} ${made.map(entry => entry.label.has('data-quiet')).join()}`)
      const near = agentAt(30, 0, 'idle', 'Birch', 60) // now 5px from Alder's name, and nearer the middle than Alder
      made[1] = near
      page.apply.movement.moveAfterDraw(crew, 'main/home')
      check('Layout map tidy: a name closer than the clear gap to another agent\'s name is not drawn, with movement off as well', one.label.has('data-quiet') && !near.label.has('data-quiet') && !three.label.has('data-quiet')) // the one nearer the middle keeps its name
      check('Layout map tidy: two squares 70 map units apart share the room between them: neither press area lies over the other', Number(one.hit.style.get('--press-w')) === 88 && Number(near.hit.style.get('--press-w')) <= 88 && page.mapTidy(svg) === true)
      page.setPrefs({ layout: '' })
      const before = svg.style.get('--map-k'); svg.style.setProperty('--map-k', 'kept')
      page.apply.movement.moveAfterDraw(crew, 'main/home')
      check('Layout map tidy: with Today nothing on the map is measured or changed', page.mapTidy(svg) === false && svg.style.get('--map-k') === 'kept' && before === '2.000')
      page.setPrefs({ layout: 'next', motion: true })
      check('Layout map tidy: the page runs it after every draw before it asks whether movement is on, and the map runs it after its own draws and when its size changes', /const moveAfterDraw = [\s\S]{0,700}for \(const map of crew\.querySelectorAll\('\.crew-live svg'\)\) mapTidy\(map\)\n\s+const on = moveOn\(crew\)/.test(source) && source.includes('tidied.current = mapTidy(box) || tidied.current') && source.includes('new ResizeObserver(() => mapTidy(box))') && !/const mapTidy = [\s\S]{0,400}moveOn/.test(source))
    }
    // the last fixes: a card for a group of attempts, the choice of agents inside another card, the folded line on a phone
    {
      const now = '2026-12-07T14:30:00.000Z'
      const group = { id: 'T-50', title: 'Write the poster', status: 'in_review', updatedAt: now, group: { state: 'ended', attempts: [{ id: 'T-51' }, { id: 'T-52' }] } }
      const plain = { id: 'T-42', title: 'Write the newsletter', status: 'in_review', assignee: 'Lead', updatedAt: now, says: { by: 'Lead', at: now, text: 'It is ready.' } }
      const mains = (layout, task) => { page.setPrefs({ layout }); return all(mount(page.ReviewCard)({ task, state: { now }, go: () => {} })).filter(node => node.type === 'button' && node.props['data-main'] === 'true').map(text).join() }
      check('Layout: on a card for a group of attempts Open is the one main button; today it is as it was', mains('next', group) === 'Open' && mains('', group) === '' && page.reviewCard(group, now).label === '2 attempts to compare')
      check('Layout: on a card with Accept, Open stays an ordinary button', mains('next', plain) === 'Accept' && mains('', plain) === 'Accept')
      page.setPrefs({ layout: 'next' })
      check('Layout: the choice of agents inside another card has no frame of its own, only one thin line above it', marked.includes(`${NEXT} .crew-card .crew-form > .crew-card.crew-card { border: 0; border-top: 1px solid var(--line); border-radius: 0; background: transparent; box-shadow: none; padding: 14px 0 0;`))
      check('Layout: on a phone the line that opens what a boss is handling is 44 high', marked.includes(`@container (max-width: 760px) { ${NEXT} .crew-inbox > details.crew-card > summary { min-height: 44px; padding: 12px 0; line-height: 20px; } }`))
    }
  }

  // leave the saved choices as the tests above left them
  if (before === undefined) store.delete(PREFS); else store.set(PREFS, before)
}

// Layout: Improved, the movement (step 3 of 3). It runs only with Layout on Improved, stops under the page's own
// Movement switch and when the computer asks for less movement, hides nothing, and with Today adds nothing at all.
{
  const source = readFileSync(fileURLToPath(new URL('../lib/client.js', import.meta.url)), 'utf8')
  const PREFS = 'dsh-crew-prefs', saved = store.get(PREFS)
  const css = /const CSS = `([\s\S]*?)\n`/.exec(source)[1]
  const begin = css.indexOf('/* ---- Layout: Improved (begin)'), end = css.indexOf('/* ---- Layout: Improved (end) */')
  const block = css.slice(begin, end).replace(/\/\*[\s\S]*?\*\//g, '')
  const NEXT = ".crew[data-layout='next']"

  // -- the styles
  // every rule of the block with the @media / @container it sits in; @keyframes are read apart
  const frames = {}
  const bare = block.replace(/@keyframes ([\w-]+) \{((?:[^{}]*\{[^{}]*\})*)\s*\}/g, (_, name, steps) => { frames[name] = steps; return '' })
  const rules = []
  {
    const within = []
    let rest = bare
    for (;;) {
      const open = rest.indexOf('{'), close = rest.indexOf('}')
      if (close === -1) break
      if (open !== -1 && open < close) {
        const head = rest.slice(0, open).trim()
        if (head.startsWith('@')) { within.push(head); rest = rest.slice(open + 1); continue }
        rules.push({ selector: head, body: rest.slice(open + 1, close).trim(), within: within.join(' ') }); rest = rest.slice(close + 1)
      } else { within.pop(); rest = rest.slice(close + 1) }
    }
  }
  const moving = rules.filter(rule => /(^|[;\s])(animation|transition)(-[\w]+)?\s*:/.test(rule.body))
  const starts = moving.filter(rule => /(^|[;\s])animation:\s*crew-/.test(rule.body))
  check('Layout movement: the block has movement in it, and every rule of it starts with the marker', starts.length >= 8 && moving.every(rule => rule.selector.split(',').every(one => one.trim().startsWith(NEXT))), String(starts.length))
  check('Layout movement: no rule of the block uses !important on animation or transition, so the stay-still rules win', !/(animation|transition)[\w-]*\s*:[^;{}]*!important/.test(block))
  check('Layout movement: the block uses no transition, so nothing waits on a press', !/(^|[;\s{])transition(-[\w]+)?\s*:/.test(bare))
  // the two stay-still rules after the block reach every element (not ::before / ::after) and carry !important
  const after = css.slice(end).split('\n').slice(1).filter(Boolean)
  const stops = line => /animation: none !important; transition: none !important;/.test(line)
  check('Layout movement: the switch rule and the reduced-motion rule come after the block and stop every element', after.length === 2 && after[0].startsWith(".crew[data-still='true'] *") && stops(after[0]) && after[1].startsWith('@media (prefers-reduced-motion: reduce) { .crew *') && stops(after[1]))
  const pseudo = rule => /::(before|after)/.test(rule.selector)
  const onElements = starts.filter(rule => !pseudo(rule)), onPseudo = starts.filter(pseudo)
  check('Layout movement: movement on real elements sits on something inside the page frame, where the stay-still rules reach it', onElements.length > 0 && onElements.every(rule => rule.selector.split(',').every(one => /^\.crew\[data-layout='next'\](\[[^\]]+\])* \S/.test(one.trim()))), onElements.map(rule => rule.selector).join(' ; '))
  check('Layout movement: movement on ::before and ::after is only switched on while the page is not still and the computer does not ask for less', onPseudo.length === 1 && onPseudo.every(rule => rule.within === '@media (prefers-reduced-motion: no-preference)' && rule.selector.split(',').every(one => one.trim().startsWith(`${NEXT}:not([data-still='true']) `))), onPseudo.map(rule => `${rule.within} ${rule.selector}`).join(' ; '))
  const covers = rules.filter(rule => /visibility:\s*hidden|content:\s*attr\(data-count\)/.test(rule.body))
  check('Layout movement: a running number covers the true one only while the page moves; still or reduced, the true number shows', covers.length === 2 && covers.every(rule => rule.within === '@media (prefers-reduced-motion: no-preference)' && rule.selector.startsWith(`${NEXT}:not([data-still='true']) [data-count]`)), covers.map(rule => rule.selector).join(' ; '))
  // nothing loops for ever except the three "working" indicators
  const endless = starts.filter(rule => /infinite/.test(rule.body)).map(rule => /animation:\s*([\w-]+)/.exec(rule.body)?.[1]).sort()
  check('Layout movement: under Improved the endless movement it starts itself is only the working cube and the working dot (the map keeps its own, as the owner asked on 2026-12-08)', JSON.stringify(endless) === JSON.stringify(['crew-turn', 'crew-work']) && starts.filter(rule => /infinite/.test(rule.body)).every(rule => /data-busy='true'|data-s='running'/.test(rule.selector)), endless.join(', '))
  check("Layout movement: today's endless blinking is switched off under Improved, but the map keeps its movement", [`${NEXT} .crew-cube i { animation: none; }`, `${NEXT} .crew-stat[data-alert='true'] { animation: none; }`, `${NEXT} .crew-dot[data-s='running'] { animation: none;`].every(piece => block.includes(piece)) && !block.includes(`${NEXT} .crew-live .link.on { animation: none; }`) && !block.includes(`${NEXT} .crew-live .ping { animation: none; }`))
  // T-57: nothing plays when a screen is only just opened, and a new Transmissions line has no coloured background behind it
  const outside = css.slice(0, begin)
  check("Layout first opening: with Today the map's ring and the Transmissions line are as they were", outside.includes('.crew-live .ping { fill: none; stroke: var(--live); stroke-width: 2; opacity: 0; transform-box: fill-box; transform-origin: center; animation: crew-ping 1.1s ease-out 1; }\n') && outside.includes('.crew-feed-line.new { animation: crew-arrive .8s ease-out 1; }\n') && outside.includes('@keyframes crew-ping { 0% { opacity: .9; transform: scale(1); } 100% { opacity: 0; transform: scale(1.9); } }\n') && outside.includes('@keyframes crew-arrive { 0% { background: var(--active); } 100% { background: transparent; } }\n'))
  check("Layout first opening: no rule of the block starts today's map ring or today's coloured line again", !/crew-ping|crew-arrive/.test(block))
  const newLine = rules.filter(rule => /\.crew-feed-line\.new$/.test(rule.selector))
  check('Layout Transmissions: a new line plays one short movement that ends by itself, with nothing held after it', newLine.length === 1 && newLine[0].selector === `${NEXT} .crew-feed-line.new` && newLine[0].body.trim() === 'animation: crew-line 240ms ease-out 1;' && newLine[0].within === '', JSON.stringify(newLine))
  const lineSteps = [...(frames['crew-line'] ?? '').matchAll(/([\w%, ]+?)\s*\{([^{}]*)\}/g)].map(([, at, body]) => [at.trim(), body.trim()])
  check('Layout Transmissions: that movement changes how strong the line is drawn and nothing else: no background, never hidden, full strength at the end', lineSteps.length === 1 && lineSteps[0][0] === 'from' && /^opacity: (\.[5-9]\d?);$/.test(lineSteps[0][1]), JSON.stringify(lineSteps))
  check('Layout Transmissions: a line is only called new when it arrives after the screen was opened', source.includes("isNew: !first })") && source.includes("className: `crew-feed-line${line.isNew ? ' new' : ''}`"))
  // every piece the script lays on the page: see-through unless its movement runs, never in the way of a press, plays a fixed number of times
  const pieces = rules.filter(rule => /\.crew-(flash|scan > i|trace|spark|ring)$/.test(rule.selector) && /animation: crew-/.test(rule.body))
  check('Layout movement: every laid-on piece is see-through when its movement does not run, and plays once (the flash three times)', pieces.length === 6 && pieces.every(rule => /opacity: 0;/.test(rule.body) && !/infinite/.test(rule.body)) && /animation: crew-flash 300ms ease-in-out 3;/.test(block), pieces.map(rule => rule.selector).join(' ; '))
  const laid = rules.filter(rule => /\.crew-(flash|scan|trace|spark|ring)$/.test(rule.selector) && !/crew-trace \{ display: none/.test(`${rule.selector} { ${rule.body}`) && rule.selector.split(' ').length <= 4 && !/> \.crew-/.test(rule.selector))
  check('Layout movement: no laid-on piece can take a press', laid.length >= 5 && laid.every(rule => /pointer-events: none;/.test(rule.body)), laid.filter(rule => !/pointer-events: none;/.test(rule.body)).map(rule => rule.selector).join(' ; '))
  const used = [...new Set(starts.map(rule => /animation:\s*([\w-]+)/.exec(rule.body)?.[1]))].filter(name => name !== 'crew-spin')
  check('Layout movement: every movement of the block is made of transform and opacity only', used.length >= 8 && used.every(name => name in frames && [...frames[name].matchAll(/([\w-]+)\s*:/g)].every(([, key]) => key === 'transform' || key === 'opacity')), used.filter(name => !(name in frames)).join(', '))
  const durations = starts.filter(rule => !/infinite/.test(rule.body)).map(rule => Number(/animation: [\w-]+ (\d+)ms/.exec(rule.body)?.[1]))
  check('Layout movement: every one-off movement is short (60 to 440 ms)', durations.length >= 7 && durations.every(ms => ms >= 60 && ms <= 440), durations.join(', '))
  const newMark = rules.find(rule => rule.selector === `${NEXT} .crew-new`)
  check("Layout movement: the 'new' mark is plain words in every look and does not move", Boolean(newMark) && !/animation|transition|opacity|visibility/.test(newMark.body) && /color: var\(--ink\)/.test(newMark.body) && /font-size: 12px/.test(newMark.body))

  // -- the script, run without a browser
  let page, reduced = false
  globalThis.window.matchMedia = query => ({ matches: reduced && /prefers-reduced-motion: reduce/.test(query) })
  globalThis.window.__ModuleLoader__ = { load: ({ factory }) => { page = factory(() => ({ Fragment: 'fragment', createElement: () => null, useState: start => [start, () => {}], useRef: start => ({ current: start }), useEffect() {}, useMemo: make => make() })) } }
  new Function(source)()
  const { moveOn, countText, countTo, moveTemp, sparkOn, ringOn, moveClear, moveAfterDraw } = page.apply.movement
  const doc = { createElement: tag => node(tag), createElementNS: (space, tag) => node(tag) }
  const within = (root, out = []) => { for (const kid of root.kids) { out.push(kid); within(kid, out) } return out }
  const matches = (item, selector) => selector.split(',').some(part => { const last = part.trim().split(/[\s>]+/).pop(); const [, tag, name, key, value] = /^([a-z0-9]+)?(?:\.([\w-]+))?(?:\[([\w-]+)(?:='([^']*)')?\])?$/.exec(last) ?? []; return (tag || name || key) !== undefined && (!tag || item.tag === tag) && (!name || String(item.attrs.class ?? '').split(' ').includes(name)) && (!key || (key in item.attrs && (value === undefined || item.attrs[key] === value))) })
  function node(tag, attrs = {}, text = '') {
    const self = { tag, attrs: { ...attrs }, kids: [], parentNode: null, textContent: text, ownerDocument: doc,
      style: { props: {}, setProperty(key, value) { this.props[key] = String(value) } },
      getAttribute: key => self.attrs[key] ?? null, setAttribute: (key, value) => { self.attrs[key] = String(value) }, removeAttribute: key => { delete self.attrs[key] },
      appendChild: kid => { kid.parentNode = self; self.kids.push(kid); return kid },
      insertBefore: (kid, before) => { kid.parentNode = self; self.kids.splice(self.kids.indexOf(before), 0, kid); return kid },
      remove: () => { if (self.parentNode) self.parentNode.kids = self.parentNode.kids.filter(kid => kid !== self); self.parentNode = null },
      querySelectorAll: selector => within(self).filter(item => matches(item, selector)), querySelector: selector => within(self).find(item => matches(item, selector)) ?? null,
      contains: item => within(self).includes(item), closest: () => null }
    return self
  }
  // the whole of a drawn page as one text: every element, attribute, style value and word, in order
  const written = item => `<${item.tag}${Object.keys(item.attrs).sort().map(key => ` ${key}="${item.attrs[key]}"`).join('')}${Object.keys(item.style.props).sort().map(key => ` ${key}:${item.style.props[key]}`).join('')}>${item.textContent}${item.kids.map(written).join('')}</${item.tag}>`
  const frameOf = (extra = {}) => node('div', { class: 'crew', 'data-layout': 'next', 'data-deco': 'tech', ...extra })
  // the three ways movement is off: the owner's switch, the still mark on the page frame, the computer asking for less
  const offs = [
    ['the Movement switch is off', () => { page.setPrefs({ layout: 'next', motion: false }); reduced = false; return frameOf({ 'data-still': 'true' }) }],
    ['the page frame says still', () => { page.setPrefs({ layout: 'next', motion: true }); reduced = false; return frameOf({ 'data-still': 'true' }) }],
    ['the computer asks for reduced motion', () => { page.setPrefs({ layout: 'next', motion: true }); reduced = true; return frameOf() }],
  ]
  const turnOn = () => { page.setPrefs({ layout: 'next', motion: true }); reduced = false; return frameOf() }
  const today = () => { page.setPrefs({ layout: '', motion: true }); reduced = false; const crew = frameOf(); delete crew.attrs['data-layout']; return crew }
  const never = () => { throw new Error('nothing may be started here') }

  check('Layout movement: moveOn says yes only with Improved and when nothing asks for stillness', moveOn(turnOn()) === true && offs.every(([, make]) => moveOn(make()) === false) && moveOn(today()) === false)
  page.setPrefs({ layout: 'next', motion: true }); reduced = false
  check('Layout movement: countText runs between two numbers and keeps their shape', countText('03', '07', 0) === '03' && countText('03', '07', 0.2) === '05' && countText('$1.20', '$2.00', 0) === '$1.20' && /^\$1\.\d\d$/.test(countText('$1.20', '$2.00', 0.3)) && countText('09', '10', 0) === '09' && countText('4', '12', 0) === '4')
  check('Layout movement: countText gives the new text at the end, and at once for anything it cannot count or that would not fit', countText('03', '07', 1) === '07' && countText('03', '07', 2) === '07' && countText('', '4', 0) === '4' && countText('3 open', 'all quiet', 0) === 'all quiet' && countText('03', '07', NaN) === '07' && countText('12', '9', 0) === '9')

  // movement on: the number runs, then the running text is taken away and the true number is all there is
  {
    const crew = turnOn(), number = node('b', {}, '07'), queued = [], timers = []
    let time = 0
    const tools = { frame: step => queued.push(step), now: () => time, wait: (fn, ms) => timers.push([fn, ms]) }
    const started = countTo(number, '03', '07', crew, tools)
    check('Layout movement: with movement on a changed number starts from the old one, and the true number is in the page all along', started === true && number.attrs['data-count'] === '03' && number.textContent === '07' && queued.length === 1)
    time = 60; queued.shift()()
    const midway = number.attrs['data-count']
    time = 300; queued.shift()()
    check('Layout movement: the count passes through the middle and ends on the true number in 300 ms', midway === '05' && !('data-count' in number.attrs) && number.textContent === '07' && queued.length === 0, midway)
    check('Layout movement: a count is ended by a timer too, for a page that draws no frames', timers.length === 1 && timers[0][1] <= 400)
    countTo(number, '03', '07', crew, tools); timers[1][0]()
    check('Layout movement: that timer uncovers the true number even if no frame was ever drawn', !('data-count' in number.attrs) && number.textContent === '07')
    queued.length = 0
    // the switch goes off in the middle of a count: the very next step ends it
    countTo(number, '03', '07', crew, tools); time = 350
    page.setPrefs({ motion: false }); queued.shift()()
    check('Layout movement: switching movement off in the middle of a count ends it at once', !('data-count' in number.attrs) && queued.length === 0)
  }
  for (const [why, make] of offs) {
    const crew = make(), number = node('b', { 'data-count': '03' }, '07'), queued = []
    const started = countTo(number, '03', '07', crew, { frame: step => queued.push(step), now: () => 0, wait: never })
    check(`Layout movement: when ${why}, a changed number is the final number at once`, started === false && !('data-count' in number.attrs) && number.textContent === '07' && queued.length === 0)
    const host = node('g', { class: 'agent' }), line = node('line', { x1: '0', y1: '0', x2: '190', y2: '40' })
    host.appendChild(line)
    const piece = moveTemp(crew, host, 'crew-flash', 960, { wait: never }), light = sparkOn(crew, line, { wait: never }), ring = ringOn(crew, host, 'bad', 0, { wait: never })
    check(`Layout movement: when ${why}, no flash, travelling light or ring is put on the page`, piece === null && light === null && ring === null && host.kids.length === 1)
  }
  {
    const crew = turnOn(), svg = node('svg'), line = node('line', { class: 'link on', x1: '10', y1: '-20', x2: '190', y2: '40' }), agent = node('g', { class: 'agent' }), timers = []
    svg.appendChild(line); svg.appendChild(agent)
    const light = sparkOn(crew, line, { wait: (fn, ms) => timers.push([fn, ms]) })
    check('Layout movement: the light runs along the existing map line, from the lead to the agent, in the map\'s own measure', light?.parentNode === svg && light.style.props['--x0'] === '10px' && light.style.props['--y0'] === '-20px' && light.style.props['--x1'] === '190px' && light.style.props['--y1'] === '40px' && light.attrs['aria-hidden'] === 'true')
    const ring = ringOn(crew, agent, 'bad', 0, { wait: (fn, ms) => timers.push([fn, ms]) })
    check('Layout movement: the ring opens from the agent\'s own square and says what happened by its colour', ring?.parentNode === agent && ring.attrs['data-k'] === 'bad' && ring.attrs.width === '52' && ring.attrs['aria-hidden'] === 'true')
    timers.forEach(([fn]) => fn())
    check('Layout movement: the light and the ring take themselves off the page', timers.every(([, ms]) => ms <= 800) && svg.kids.length === 2 && agent.kids.length === 0)
  }

  // the whole pass over a drawn page: Home with the numbers at the top, the Needs you panel, a working row, and a small map
  const drawHome = crew => {
    const add = (parent, tag, attrs, text) => parent.appendChild(node(tag, attrs, text))
    const stat = (name, value, attrs = {}) => { const button = add(crew, 'button', { class: 'crew-stat', ...attrs }); add(button, 'small', {}, name); return add(button, 'b', {}, value) }
    const working = stat('Working', '01'), needs = stat('Needs you', '00')
    const view = add(crew, 'div', { class: 'crew-view' }), panel = add(view, 'div', { class: 'crew-panel' })
    const old = add(panel, 'div', { class: 'crew-item' }), oldRow = add(old, 'span', { class: 'crew-line' })
    add(oldRow, 'span', { class: 'crew-name' }, 'Picture-Maker'); add(oldRow, 'span', { class: 'crew-role' }, 'T-47')
    const map = add(view, 'div', { class: 'crew-live' }), svg = add(map, 'svg'), line = add(svg, 'line', { class: 'link', x1: '0', y1: '0', x2: '190', y2: '0' })
    const agent = add(svg, 'g', { class: 'agent', 'data-s': 'idle' }), other = add(svg, 'g', { class: 'agent', 'data-s': 'running' }), lead = add(svg, 'g', { class: 'agent', 'data-s': 'idle' })
    const arrive = () => {
      working.textContent = '02'; needs.textContent = '01'; needs.parentNode.attrs['data-alert'] = 'true'; line.attrs.class = 'link on'
      agent.attrs['data-s'] = 'running'; other.attrs['data-s'] = 'idle'; lead.attrs['data-in'] = 'stuck'
      const item = add(panel, 'div', { class: 'crew-item' }), row = add(item, 'span', { class: 'crew-line' })
      add(row, 'span', { class: 'crew-name' }, 'Story-Writer'); add(row, 'span', { class: 'crew-role' }, 'T-51'); add(row, 'span', { class: 'crew-meta' }, '0s')
      const card = add(panel, 'div', { class: 'crew-card', 'aria-label': 'T-46 Order the paper' }); add(card, 'div', { class: 'crew-rc-head' })
      const done = add(panel, 'button', { class: 'crew-node' }), doneRow = add(done, 'span', { class: 'crew-line' })
      add(doneRow, 'span', { class: 'crew-dot', 'data-s': 'done' }); add(doneRow, 'span', { class: 'crew-name' }, 'T-39')
      return { item, row, card, done }
    }
    return { working, needs, svg, panel, old, agent, other, lead, arrive }
  }
  const quiet = { frame: () => {}, now: () => 0, wait: () => {}, clock: () => 1000 }
  const facts = { stuck: new Set(['T-46']) }
  const movingIn = crew => within(crew).filter(found => /crew-move/.test(found.attrs.class ?? '') || 'data-count' in found.attrs)
  for (const [why, make] of offs) {
    const crew = make(), home = drawHome(crew)
    moveAfterDraw(crew, 'main/home', facts, quiet)
    const { item, row, card } = home.arrive()
    moveAfterDraw(crew, 'main/home', facts, quiet)
    check(`Layout movement: when ${why}, a redraw adds nothing that moves and the numbers are final`, movingIn(crew).length === 0 && home.working.textContent === '02' && home.needs.textContent === '01')
    const mark = row.kids.find(kid => kid.attrs.class === 'crew-new')
    check(`Layout movement: when ${why}, what arrived still carries the word 'new', and a stuck task says so`, mark?.textContent === 'new' && row.kids.indexOf(mark) === row.kids.length - 2 && item.querySelectorAll('.crew-new').length === 1 && card.querySelector('.crew-new')?.textContent === 'new · stuck')
  }
  {
    const crew = turnOn(), home = drawHome(crew)
    moveAfterDraw(crew, 'main/home', facts, quiet)
    check('Layout movement: the first draw of a screen moves nothing and calls nothing new', within(crew).every(found => !/crew-move|crew-new/.test(found.attrs.class ?? '') && !('data-count' in found.attrs)))
    const { item, card, done } = home.arrive()
    moveAfterDraw(crew, 'main/home', facts, quiet)
    const kinds = within(crew).filter(found => /crew-move/.test(found.attrs.class ?? '')).map(found => `${found.attrs.class.split(' ')[0]}${found.attrs['data-k'] ? `:${found.attrs['data-k']}` : ''}`).sort()
    check('Layout movement: with movement on, what happened gets its flash, its pass over each arrival, the link light, the rings and counting numbers', JSON.stringify(kinds) === JSON.stringify(['crew-flash', 'crew-ring', 'crew-ring:bad', 'crew-ring:good', 'crew-scan', 'crew-scan:bad', 'crew-scan:good', 'crew-spark']) && home.working.attrs['data-count'] === '01' && home.needs.attrs['data-count'] === '00', kinds.join(', '))
    check('Layout movement: the ring of an agent that starts waits for the light to land; stuck and finished show at once', home.agent.kids[0]?.style.props['--move-wait'] === '320ms' && home.other.kids[0]?.attrs['data-k'] === 'good' && !('--move-wait' in home.other.kids[0].style.props) && home.lead.kids[0]?.attrs['data-k'] === 'bad')
    check("Layout movement: each arrival carries one 'new' mark in the colour of what it is, and what was there before carries none", item.querySelector('.crew-new') && !item.querySelector('.crew-new').attrs['data-k'] && card.querySelector('.crew-new')?.attrs['data-k'] === 'bad' && done.querySelector('.crew-new')?.attrs['data-k'] === 'good' && home.old.querySelectorAll('.crew-new').length === 0 && crew.querySelectorAll('.crew-new').length === 3)
    const count = movingIn(crew).length
    moveAfterDraw(crew, 'main/home', facts, quiet)
    check('Layout movement: drawing the same page again repeats no movement and keeps one mark each', movingIn(crew).length === count && crew.querySelectorAll('.crew-new').length === 3)
    // the page draws the panel afresh (new elements, same words): that is not news
    const again = node('div', { class: 'crew-item' }), againRow = again.appendChild(node('span', { class: 'crew-line' }))
    againRow.appendChild(node('span', { class: 'crew-name' }, 'Picture-Maker')); againRow.appendChild(node('span', { class: 'crew-role' }, 'T-47'))
    home.old.remove(); home.panel.appendChild(again)
    moveAfterDraw(crew, 'main/home', facts, quiet)
    check('Layout movement: something drawn afresh with the same words is not taken for news', again.querySelectorAll('.crew-new, .crew-scan').length === 0)
    moveAfterDraw(crew, 'main/home', facts, { ...quiet, clock: () => 1000 + 6 * 60 * 1000 })
    check("Layout movement: the 'new' marks go after a few minutes", crew.querySelectorAll('.crew-new').length === 0)
    // the mark also goes by its own timer, because the page is only drawn again when something changes
    const timed = turnOn(), there = drawHome(timed), timers = []
    moveAfterDraw(timed, 'main/home', facts, quiet); there.arrive(); moveAfterDraw(timed, 'main/home', facts, { ...quiet, wait: (fn, ms) => timers.push([fn, ms]) })
    const longest = timers.filter(([, ms]) => ms === 5 * 60 * 1000)
    longest.forEach(([fn]) => fn())
    check("Layout movement: a 'new' mark takes itself off after five minutes without a redraw", longest.length === 3 && timed.querySelectorAll('.crew-new').length === 0)
    // a calm look: the same events, the pass over an arrival is a wash (same piece, styled by the look), no tracing lines
    const plain = turnOn(); delete plain.attrs['data-deco']
    const calm = drawHome(plain)
    moveAfterDraw(plain, 'main/home', facts, quiet); calm.arrive(); moveAfterDraw(plain, 'main/home', facts, quiet); moveAfterDraw(plain, 'main/inbox', facts, quiet)
    const plainKinds = [...new Set(within(plain).filter(found => /crew-move/.test(found.attrs.class ?? '')).map(found => found.attrs.class.split(' ')[0]))].sort()
    check('Layout movement: a look that is not machine-style gets the same events and no tracing lines; a change of screen takes the marks away', JSON.stringify(plainKinds) === JSON.stringify(['crew-flash', 'crew-ring', 'crew-scan', 'crew-spark']) && plain.querySelectorAll('.crew-new').length === 0, plainKinds.join(', '))
    // T-57: the map on a screen that is only just opened, on another screen, and when a branch is opened: no ring. A ring only when an agent's state changes while you look.
    for (const [look, deco] of [['a machine look', 'tech'], ['a calm look', undefined]]) {
      const opened = turnOn(); if (!deco) delete opened.attrs['data-deco']
      const live = opened.appendChild(node('div', { class: 'crew-live' }))
      const squares = ['running', 'running', 'running', 'idle', 'stuck'].map(state => live.appendChild(node('g', { class: 'agent', 'data-s': state })))
      const lines = squares.map((square, index) => live.appendChild(node('line', { class: index < 3 ? 'link on' : 'link' })))
      const laidOn = () => within(opened).filter(found => /crew-(ring|spark|ping)/.test(found.attrs.class ?? '')).length
      moveAfterDraw(opened, 'main/home', facts, quiet)
      const first = laidOn()
      moveAfterDraw(opened, 'main/home', facts, quiet)
      const again = laidOn()
      moveAfterDraw(opened, 'main/live', facts, quiet)
      const otherScreen = laidOn()
      const branch = [live.appendChild(node('g', { class: 'agent', 'data-s': 'running', 'data-in': 'running' })), live.appendChild(node('line', { class: 'link on' }))]
      moveAfterDraw(opened, 'main/live', facts, quiet)
      const branchOpened = laidOn()
      check(`Layout first opening: in ${look} the map lays on no ring and no light when a screen is first opened, drawn again, changed, or a branch is opened`, first === 0 && again === 0 && otherScreen === 0 && branchOpened === 0 && branch.every(piece => piece.kids.length === 0) && lines.length === 5, `${first} ${again} ${otherScreen} ${branchOpened}`)
      squares[3].attrs['data-s'] = 'running'
      moveAfterDraw(opened, 'main/live', facts, quiet)
      check(`Layout first opening: in ${look} an agent that starts working while you look gets exactly one ring, on its own square`, laidOn() === 1 && squares[3].kids.length === 1 && /^crew-ring /.test(squares[3].kids[0].attrs.class) && squares.filter(square => square.kids.length).length === 1, String(laidOn()))
    }
    // another screen in a machine look: the panels trace, and nothing there is called new
    const next = turnOn(), other = drawHome(next)
    moveAfterDraw(next, '', facts, quiet); moveAfterDraw(next, 'main/home', facts, quiet)
    check('Layout movement: nothing traces when the page first opens', within(next).every(found => !/crew-trace/.test(found.attrs.class ?? '')))
    other.arrive(); moveAfterDraw(next, 'main/inbox', facts, quiet)
    const traced = within(next).filter(found => /crew-trace/.test(found.attrs.class ?? ''))
    check('Layout movement: on a change of screen the outlines trace once each, and a change of screen is not taken for an arrival', traced.length === 3 && traced.every(piece => piece.kids.length === 4) && traced.map(piece => piece.parentNode.attrs.class).sort().join(' ') === 'crew-card crew-live crew-panel' && within(next).every(found => !/crew-new|crew-scan/.test(found.attrs.class ?? '')))
    // movement is switched off while pieces are on the page: the next draw takes them all off, the marks stay
    const live = turnOn(), busy = drawHome(live)
    moveAfterDraw(live, 'main/home', facts, quiet); busy.arrive(); moveAfterDraw(live, 'main/home', facts, quiet)
    page.setPrefs({ motion: false }); live.attrs['data-still'] = 'true'
    moveAfterDraw(live, 'main/home', facts, { ...quiet, wait: never, frame: never })
    check('Layout movement: switching movement off takes every moving piece off at the next draw and keeps the words', movingIn(live).length === 0 && live.querySelectorAll('.crew-new').length === 3 && busy.needs.textContent === '01')
    // Layout goes back to Today: everything the movement put on the page is taken off again
    page.setPrefs({ layout: 'next', motion: true }); delete live.attrs['data-still']
    busy.working.textContent = '03'; moveAfterDraw(live, 'main/home', facts, quiet)
    moveClear(live)
    check("Layout movement: going back to Today takes off every piece, running number and 'new' mark", movingIn(live).length === 0 && live.querySelectorAll('.crew-new').length === 0)
  }

  // -- with Layout on Today the hook does nothing at all: the drawn page is the same, element for element
  {
    const untouched = today(), plainHome = drawHome(untouched); plainHome.arrive()
    const crew = today(), home = drawHome(crew)
    const first = written(crew)
    moveAfterDraw(crew, 'main/home', facts, { frame: never, now: never, wait: never, clock: never })
    check('Layout movement: with Today the first pass over a drawn page changes nothing', written(crew) === first)
    home.arrive()
    moveAfterDraw(crew, 'main/home', facts, { frame: never, now: never, wait: never, clock: never })
    moveAfterDraw(crew, 'main/inbox', facts, { frame: never, now: never, wait: never, clock: never })
    check('Layout movement: with Today, after something arrives and the screen changes, the page is the same as one the hook never saw', written(crew) === written(untouched) && !/crew-new|crew-move|data-count|crew-flash|crew-scan|crew-ring|crew-spark|crew-trace/.test(written(crew)))
    const number = node('b', {}, '07'), host = node('g'), line = host.appendChild(node('line', { class: 'link on' }))
    check('Layout movement: with Today no single piece can be started either', countTo(number, '03', '07', crew, { frame: never, now: never, wait: never }) === false && !('data-count' in number.attrs) && moveTemp(crew, host, 'crew-flash', 960, { wait: never }) === null && sparkOn(crew, line, { wait: never }) === null && ringOn(crew, host, '', 0, { wait: never }) === null && host.kids.length === 1)
    // even on a frame that wrongly carried the marker, the saved choice decides
    const marked = frameOf(), markedHome = drawHome(marked), start = written(marked)
    moveAfterDraw(marked, 'main/home', facts, quiet); markedHome.arrive(); const arrived = written(marked); moveAfterDraw(marked, 'main/home', facts, quiet)
    check('Layout movement: the saved Layout choice decides, not what the page frame says', start !== arrived && written(marked) === arrived)
  }
  // the page's own call: its first line leaves when the Layout is Today, before anything is read or made
  const hook = /afterDraw\(\(\) => \{\n\s*if \(!improved\(\)\) return undefined\n/.test(source)
  const firstLines = ['const moveAfterDraw = (crew, screen, facts = {}, tools = {}) => {\n    if (!improved() ||', 'const countTo = (el, from, to, crew, tools = {}) => {\n    if (!improved()) return false', "const moveTemp = (crew, host, name, ms, { kind, parts = 0, svg, wait = (fn, time) => setTimeout(fn, time) } = {}) => {\n    if (!improved() ||"]
  check('Layout movement: the hook in the page and every piece of it leave on their first line when the Layout is Today', hook && firstLines.every(piece => source.includes(piece)) && (source.match(/afterDraw\(/g) ?? []).length === 1)
  check('Layout movement: the script asks the same three things before it moves anything: Improved, the Movement switch, the computer', source.includes("const moveOn = crew => improved() && prefs.motion !== false && crew?.getAttribute?.('data-still') !== 'true' && !reducedMotion()") && source.includes("window.matchMedia?.('(prefers-reduced-motion: reduce)')"))

  if (saved === undefined) store.delete(PREFS); else store.set(PREFS, saved)
}


// ==== T-238: pause, stop and resume are immediate owner actions. ====
{
  let page, active
  let effects = []
  const source = readFileSync(fileURLToPath(new URL('../lib/client.js', import.meta.url)), 'utf8')
  globalThis.document = { hidden: false }
  globalThis.window.__ModuleLoader__ = { load: ({ factory }) => { page = factory(() => ({ Fragment: 'fragment',
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat() }),
    useState: start => { const at = active.at++, hooks = active.hooks; if (!(at in hooks)) hooks[at] = typeof start === 'function' ? start() : start; return [hooks[at], value => { hooks[at] = typeof value === 'function' ? value(hooks[at]) : value }] },
    useRef: start => { const at = active.at++; if (!(at in active.hooks)) active.hooks[at] = { current: start }; return active.hooks[at] },
    useEffect: (fn, deps) => { fn.deps = deps; effects.push(fn) }, useMemo: make => make() })) } }
  new Function(source)()
  const all = (node, out = []) => { if (node && typeof node === 'object') { out.push(node); for (const child of node.children ?? []) all(child, out) } return out }
  const text = node => typeof node === 'string' || typeof node === 'number' ? String(node) : node && typeof node === 'object' ? (node.children ?? []).map(text).join('') : ''
  const buttons = tree => all(tree).filter(node => node.type === 'button')
  const buttonBy = (tree, words) => buttons(tree).find(node => text(node) === words)
  const mount = Component => { const hooks = []; return props => { active = { hooks, at: 0 }; return Component(props) } }
  const draw = node => {
    if (!node || typeof node !== 'object') return node
    if (typeof node.type === 'function') return draw(node.type({ ...node.props, children: node.children }))
    return { ...node, children: (node.children ?? []).map(draw) }
  }
  const settle = () => new Promise(resolve => setTimeout(resolve, 20))
  const runEffects = () => { const waiting = effects; effects = []; return waiting.map(fn => fn()).filter(cleanup => typeof cleanup === 'function') }
  const { interpret, hearSpoken, asked, Page, CommandBar, QueenChat } = page
  const base = { ...state, team: state.agents, approvals: [] }

  // The exact short words, for the collective that is selected now. Typed or spoken.
  for (const words of ['pause', 'pause work', 'pause the work', 'stop work', 'pause everything']) {
    const got = interpret(words, base)
    check(`T-238 "${words}" is the owner stop for this collective`, got?.kind === 'stopall' && !got.company && typeof got.say === 'string' && got.say.trim().length > 0, JSON.stringify(got))
  }
  for (const words of ['resume', 'resume work', 'resume everything', 'resume all', 'resume now', 'resume please']) {
    const got = interpret(words, base)
    check(`T-238 "${words}" is the owner resume, with the plain words`, got?.kind === 'resume' && !got.company && got.say === 'Let the Queen run again', JSON.stringify(got))
  }
  for (const words of ['pause the report', 'resume the report', 'resume writing the notes', 'stop Tester', 'carry on', 'continue']) {
    const got = interpret(words, base)
    check(`T-238 "${words}" is ordinary work, never a stop or a resume`, got?.kind === 'task' && !got.company, JSON.stringify(got))
  }
  for (const words of ['pause reverse works', 'resume reverse works']) {
    const named = interpret(words, base)
    check(`T-238 "${words}" does not target another collective`, named?.kind === 'task' && !named.company, JSON.stringify(named))
  }

  // Hands-free reaches exactly one owner action and never makes a task of it.
  {
    const calls = []
    const stopWords = 'Stopped 1 run and kept 1 task from starting. Nothing was added to your project or removed.'
    const resumeWords = 'Everything you stopped can carry on.'
    const deps = { answer: async () => {}, run: async meaning => { calls.push(['run', meaning.kind]); return meaning.kind === 'resume' ? resumeWords : stopWords }, off: () => {} }
    asked(null)
    const spokenStop = await hearSpoken('pause work', base, deps)
    check('T-238 spoken "pause work" runs exactly one stop and says the server words', JSON.stringify(calls) === JSON.stringify([['run', 'stopall']]) && spokenStop === stopWords, JSON.stringify({ calls, spokenStop }))
    calls.length = 0
    asked(null)
    const spokenResume = await hearSpoken('resume work', base, deps)
    check('T-238 spoken "resume work" runs exactly one resume and says the server words', JSON.stringify(calls) === JSON.stringify([['run', 'resume']]) && spokenResume === resumeWords, JSON.stringify({ calls, spokenResume }))
    calls.length = 0
    asked(null)
    await hearSpoken('carry on', base, deps)
    check('T-238 spoken "carry on" is not a hidden resume', calls.length === 0, JSON.stringify(calls))
  }

  // The page's own actions and the command bar, with only fetch faked, as a browser would use them.
  const pageState = {
    company: 'main', companies: [{ id: 'main', name: 'Main' }],
    agents: [{ name: 'Manager', cli: 'dsh', running: [] }], team: [{ name: 'Manager', cli: 'dsh' }],
    tasks: [], approvals: [], workers: [{ id: 'w1', status: 'running' }],
    projects: [], goals: [], routines: [], statuses: ['todo', 'in_progress', 'in_review', 'blocked', 'done', 'cancelled'],
    runners: [], rules: [], dsh: { models: [] }, modelBook: { models: [], uses: [] }, settings: {}, now: '2026-12-07T12:00:00.000Z', voice: { installed: false },
  }
  const calls = []
  const stopWords = 'Stopped 1 run and kept 1 task from starting. Nothing was added to your project or removed. Comment on a task to let it carry on.'
  const resumeWords = 'Everything you stopped can carry on.'
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options })
    if (/\/crew\/api\/state\?/.test(url)) return { ok: true, json: async () => pageState }
    if (/\/crew\/api\/stop-everything\?/.test(url)) return { ok: true, json: async () => ({ stopped: 1, held: 1, groups: [], words: stopWords }) }
    if (/\/crew\/api\/resume\?/.test(url)) return { ok: true, json: async () => ({ resumed: 1, words: resumeWords }) }
    return { ok: true, json: async () => ({}) }
  }
  const pageHooks = []
  const renderPage = props => { active = { hooks: pageHooks, at: 0 }; effects = []; return Page(props) }
  renderPage({})
  const pageCleanups = runEffects()
  await settle()
  pageCleanups.forEach(cleanup => cleanup())
  effects = []
  const pageTree = renderPage({})
  const homeNode = all(pageTree).find(node => node.type === page.Home)
  check('T-238 the page gives the command bar its real actions', Boolean(homeNode?.props?.actions?.run), JSON.stringify({ found: Boolean(homeNode), type: homeNode?.type?.name }))
  const bar = mount(CommandBar)
  const barProps = { state: pageState, actions: homeNode.props.actions, big: true, focusRef: { current: null }, micRef: { current: null } }
  const typeIn = (tree, label, value) => all(tree).find(node => (node.type === 'input' || node.type === 'textarea') && node.props['aria-label'] === label).props.onChange({ target: { value } })

  calls.length = 0
  typeIn(bar(barProps), 'Say or type what you want', 'pause work')
  buttonBy(bar(barProps), 'Send').props.onClick()
  await settle()
  const pausePosts = calls.filter(call => call.options?.method === 'POST')
  check('T-238 typed "pause work" posts the stop once, makes no task, and shows the server words',
    pausePosts.length === 1 && /\/crew\/api\/stop-everything\?/.test(pausePosts[0].url) && !calls.some(call => /\/crew\/api\/tasks\?/.test(call.url) && call.options?.method === 'POST') && text(bar(barProps)).includes(stopWords),
    JSON.stringify({ posts: pausePosts.map(call => call.url), shown: text(bar(barProps)) }))

  calls.length = 0
  typeIn(bar(barProps), 'Say or type what you want', 'resume work')
  buttonBy(bar(barProps), 'Send').props.onClick()
  await settle()
  const resumePosts = calls.filter(call => call.options?.method === 'POST')
  check('T-238 typed "resume work" posts the resume once, makes no task, and shows the server words',
    resumePosts.length === 1 && /\/crew\/api\/resume\?/.test(resumePosts[0].url) && !calls.some(call => /\/crew\/api\/tasks\?/.test(call.url) && call.options?.method === 'POST') && text(bar(barProps)).includes(resumeWords),
    JSON.stringify({ posts: resumePosts.map(call => call.url), shown: text(bar(barProps)) }))

  // Queen chat sends these even while the Queen has no tool or model; ordinary questions wait for set-up.
  const offChat = { queen: { off: true, settings: { cli: '', model: '' }, chat: [] } }
  const chat = mount(QueenChat)
  const ask = async words => {
    let tree = draw(chat(offChat))
    typeIn(tree, 'Your question for the Queen', words)
    tree = draw(chat(offChat))
    all(tree).find(node => node.type === 'form').props.onSubmit({ preventDefault() {} })
    await settle()
  }
  calls.length = 0
  await ask('pause work')
  const pauseChat = calls.filter(call => call.options?.method === 'POST')
  check('T-238 Queen chat sends "pause work" even when the Queen is off, and sends no task',
    pauseChat.length === 1 && /\/crew\/api\/queen\/chat\?/.test(pauseChat[0].url) && JSON.parse(pauseChat[0].options.body).text === 'pause work' && !calls.some(call => /\/crew\/api\/tasks\?/.test(call.url) && call.options?.method === 'POST'),
    JSON.stringify(pauseChat.map(call => ({ url: call.url, body: call.options.body }))))
  calls.length = 0
  await ask('What is happening?')
  check('T-238 Queen chat still sends no ordinary question while the Queen is off', calls.filter(call => call.options?.method === 'POST').length === 0, JSON.stringify(calls.map(call => call.url)))
}

// ==== T-242: pause and yes pass a waiting ordinary answer, and a late answer cannot hide the stop. ====
{
  let page, active
  const source = readFileSync(fileURLToPath(new URL('../lib/client.js', import.meta.url)), 'utf8')
  globalThis.document = { hidden: false }
  globalThis.window.__ModuleLoader__ = { load: ({ factory }) => { page = factory(() => ({ Fragment: 'fragment',
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat() }),
    useState: start => { const at = active.at++, hooks = active.hooks; if (!(at in hooks)) hooks[at] = typeof start === 'function' ? start() : start; return [hooks[at], value => { hooks[at] = typeof value === 'function' ? value(hooks[at]) : value }] },
    useRef: start => { const at = active.at++; if (!(at in active.hooks)) active.hooks[at] = { current: start }; return active.hooks[at] },
    useEffect() {}, useMemo: make => make() })) } }
  new Function(source)()
  const all = (node, out = []) => { if (node && typeof node === 'object') { out.push(node); for (const child of node.children ?? []) all(child, out) } return out }
  const text = node => typeof node === 'string' || typeof node === 'number' ? String(node) : node && typeof node === 'object' ? (node.children ?? []).map(text).join('') : ''
  const buttons = tree => all(tree).filter(node => node.type === 'button')
  const mount = Component => { const hooks = []; return props => { active = { hooks, at: 0 }; return Component(props) } }
  const draw = node => {
    if (!node || typeof node !== 'object') return node
    if (typeof node.type === 'function') return draw(node.type({ ...node.props, children: node.children }))
    return { ...node, children: (node.children ?? []).map(draw) }
  }
  const settle = () => new Promise(resolve => setTimeout(resolve, 20))
  const { QueenChat } = page

  // An on Queen. The first ordinary question never answers on its own: only this test can release it.
  const settings = { cli: 'chosen-tool', model: 'chosen-model' }
  const ordinaryQuestion = 'What is happening?'
  const warningWords = 'This would stop every running agent and hold every waiting task in this collective. Say yes to do it, or no to leave it.'
  const stopWords = 'Stopped 2 runs and held 1 task. Nothing was added to your project or removed.'
  const lateWords = 'The team is busy with the ordinary answer that must not hide the stop.'
  const pauseChat = [{ from: 'you', text: ordinaryQuestion }, { from: 'Queen', text: warningWords }]
  const pauseQueen = { settings, chat: pauseChat, confirming: true }
  const yesChat = [...pauseChat, { from: 'you', text: 'yes' }, { from: 'Queen', text: stopWords }]
  const yesQueen = { settings, chat: yesChat, confirming: false }
  const lateQueen = { settings, chat: [{ from: 'Queen', text: lateWords }], confirming: false }
  const calls = []
  let releaseOrdinary
  globalThis.fetch = (url, options) => {
    calls.push({ url, options })
    const body = options?.body ? JSON.parse(options.body) : {}
    if (body.text === 'pause work') return Promise.resolve({ ok: true, json: async () => ({ queen: pauseQueen }) })
    if (body.text === 'yes') return Promise.resolve({ ok: true, json: async () => ({ queen: yesQueen }) })
    return new Promise(resolve => { releaseOrdinary = () => resolve({ ok: true, json: async () => ({ queen: lateQueen }) }) })
  }

  const onState = { queen: { settings: { ...settings }, chat: [] } }
  const onProps = { state: onState }
  const chat = mount(QueenChat)
  const ask = words => {
    let tree = draw(chat(onProps))
    all(tree).find(node => node.type === 'textarea' && node.props['aria-label'] === 'Your question for the Queen').props.onChange({ target: { value: words } })
    tree = draw(chat(onProps))
    all(tree).find(node => node.type === 'form').props.onSubmit({ preventDefault() {} })
    return draw(chat(onProps))
  }
  const posts = () => calls.filter(call => call.options?.method === 'POST')
  const bodyOf = call => JSON.parse(call.options.body)

  let tree = ask(ordinaryQuestion)
  await settle()
  check('T-242 an ordinary question is one POST and the chat stays asking while it waits',
    posts().length === 1 && /\/crew\/api\/queen\/chat\?/.test(posts()[0].url) && bodyOf(posts()[0]).text === ordinaryQuestion && buttons(tree).some(node => text(node) === 'Asking…') && buttons(tree).some(node => node.props.type === 'submit' && node.props.disabled === true), JSON.stringify({ posts: posts().map(call => ({ url: call.url, body: call.options.body })), shown: text(tree) }))

  // Pause must go through while that ordinary answer is still outstanding.
  tree = ask('pause work')
  await settle()
  tree = draw(chat(onProps))
  check('T-242 Queen chat sends "pause work" while an ordinary answer is outstanding and makes no task',
    posts().length === 2 && bodyOf(posts()[1]).text === 'pause work' && !calls.some(call => /\/crew\/api\/tasks\?/.test(call.url)),
    JSON.stringify({ posts: posts().map(call => ({ url: call.url, body: call.options.body })), shown: text(tree) }))

  check('T-242 the pause answer asks for a yes before anything stops', text(tree).includes('Say yes to do it'), text(tree))

  // Yes must also go through while the ordinary answer is still outstanding.
  tree = ask('yes')
  await settle()
  tree = draw(chat(onProps))
  check('T-242 Queen chat sends "yes" while the ordinary answer is outstanding and makes no task',
    posts().length === 3 && bodyOf(posts()[2]).text === 'yes' && !calls.some(call => /\/crew\/api\/tasks\?/.test(call.url)),
    JSON.stringify({ posts: posts().map(call => ({ url: call.url, body: call.options.body })), shown: text(tree) }))
  check('T-242 the stop result is shown before the ordinary answer returns', text(tree).includes(stopWords), text(tree))

  // The ordinary answer now arrives late. It must not replace the stop the owner just made.
  if (typeof releaseOrdinary === 'function') releaseOrdinary()
  await settle()
  await settle()
  tree = draw(chat(onProps))
  check('T-242 a late ordinary answer does not hide the stop result',
    text(tree).includes(stopWords) && !text(tree).includes(lateWords) && text(tree).includes('Stopped 2 runs'),
    JSON.stringify({ shown: text(tree), released: typeof releaseOrdinary === 'function' }))
}

// ==== T-250: a new Queen conversation keeps the returned history and cannot overlap chat requests. ====
{
  let page, active
  const source = readFileSync(fileURLToPath(new URL('../lib/client.js', import.meta.url)), 'utf8')
  globalThis.window.__ModuleLoader__ = { load: ({ factory }) => { page = factory(() => ({ Fragment: 'fragment',
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat() }),
    useState: start => { const at = active.at++, hooks = active.hooks; if (!(at in hooks)) hooks[at] = typeof start === 'function' ? start() : start; return [hooks[at], value => { hooks[at] = typeof value === 'function' ? value(hooks[at]) : value }] },
    useRef: start => { const at = active.at++; if (!(at in active.hooks)) active.hooks[at] = { current: start }; return active.hooks[at] },
    useEffect() {}, useMemo: make => make() })) } }
  new Function(source)()
  const all = (node, out = []) => { if (node && typeof node === 'object') { out.push(node); for (const child of node.children ?? []) all(child, out) } return out }
  const text = node => typeof node === 'string' || typeof node === 'number' ? String(node) : node && typeof node === 'object' ? (node.children ?? []).map(text).join('') : ''
  const buttons = tree => all(tree).filter(node => node.type === 'button')
  const buttonBy = (tree, words) => buttons(tree).find(node => text(node) === words)
  const mount = Component => { const hooks = []; return props => { active = { hooks, at: 0 }; return Component(props) } }
  const draw = node => {
    if (!node || typeof node !== 'object') return node
    if (typeof node.type === 'function') return draw(node.type({ ...node.props, children: node.children }))
    return { ...node, children: (node.children ?? []).map(draw) }
  }
  const settle = () => new Promise(resolve => setTimeout(resolve, 20))
  const settings = { cli: 'chosen-tool', model: 'chosen-model' }
  const earlier = [{ from: 'you', text: 'Keep this question readable.' }, { from: 'Queen', text: 'Keep this answer readable.' }]
  const ordinaryQueen = { settings, chat: [...earlier, { from: 'you', text: 'What is happening?' }, { from: 'Queen', text: 'The ordinary answer.' }] }
  const freshQueen = { settings, chat: [...ordinaryQueen.chat, { from: 'Queen', text: 'This is a fresh tool session.' }] }
  const calls = []
  let releaseOrdinary, releaseNew
  globalThis.fetch = (url, options) => {
    calls.push({ url, options })
    if (/\/crew\/api\/queen\/chat\/new\?/.test(url)) return new Promise(resolve => { releaseNew = () => resolve({ ok: true, json: async () => ({ queen: freshQueen }) }) })
    return new Promise(resolve => { releaseOrdinary = () => resolve({ ok: true, json: async () => ({ queen: ordinaryQueen }) }) })
  }
  const props = { state: { queen: { settings, chat: earlier } } }
  const chat = mount(page.QueenChat)
  let tree = draw(chat(props))
  const start = () => buttons(tree).find(node => text(node) === 'Start a new conversation' || text(node) === 'Starting…')
  check('T-250 Queen chat has the exact plain-language new-conversation control', buttonBy(tree, 'Start a new conversation')?.props.type === 'button' && start()?.props.disabled === false, JSON.stringify(start()?.props))
  check('T-250 the history reassurance is persistent plain language', text(tree).includes('Your earlier messages will still be here to read.'), text(tree))

  all(tree).find(node => node.type === 'textarea' && node.props['aria-label'] === 'Your question for the Queen').props.onChange({ target: { value: 'What is happening?' } })
  tree = draw(chat(props))
  all(tree).find(node => node.type === 'form').props.onSubmit({ preventDefault() {} })
  tree = draw(chat(props))
  check('T-250 new conversation is disabled while a Queen question is in flight', start()?.props.disabled === true && calls.length === 1 && text(tree).includes('Keep this answer readable.'), JSON.stringify({ disabled: start()?.props.disabled, calls: calls.map(call => call.url) }))
  start().props.onClick()
  check('T-250 the in-flight guard sends no new-conversation request', calls.length === 1, JSON.stringify(calls.map(call => call.url)))

  releaseOrdinary()
  await settle()
  tree = draw(chat(props))
  check('T-250 new conversation becomes available after the Queen answer', start()?.props.disabled === false && text(tree).includes('The ordinary answer.'), text(tree))
  let focused = 0
  const questionField = all(tree).find(node => node.type === 'textarea' && node.props['aria-label'] === 'Your question for the Queen')
  questionField.props.ref.current = { focus: () => { focused++ } }
  start().props.onClick()
  tree = draw(chat(props))
  const newPosts = calls.filter(call => call.options?.method === 'POST' && /\/crew\/api\/queen\/chat\/new\?/.test(call.url))
  check('T-250 the control sends POST queen/chat/new', newPosts.length === 1 && calls.length === 2, JSON.stringify(calls.map(call => ({ url: call.url, method: call.options?.method }))))
  check('T-250 its own request shows Starting and disables the control without erasing visible messages', buttonBy(tree, 'Starting…')?.props.disabled === true && !buttonBy(tree, 'Start a new conversation') && earlier.every(entry => text(tree).includes(entry.text)) && text(tree).includes('Your earlier messages will still be here to read.'), text(tree))
  start().props.onClick()
  check('T-250 its own in-flight guard prevents a duplicate request', calls.filter(call => /\/crew\/api\/queen\/chat\/new\?/.test(call.url)).length === 1, JSON.stringify(calls.map(call => call.url)))

  releaseNew()
  await settle()
  tree = draw(chat(props))
  check('T-250 the returned Queen view keeps earlier messages and shows the fresh session', earlier.every(entry => text(tree).includes(entry.text)) && text(tree).includes('The ordinary answer.') && text(tree).includes('This is a fresh tool session.') && start()?.props.disabled === false && text(tree).includes('Your earlier messages will still be here to read.'), text(tree))
  check('T-250 success focuses the existing question field', focused === 1 && buttonBy(tree, 'Start a new conversation')?.props.disabled === false, JSON.stringify({ focused, shown: text(tree) }))
}

// ==== T-272: typed or button yes/no finishes a confirmed resume, and only an explicit answer can finish it. ====
{
  let page, active, effects = []
  const source = readFileSync(fileURLToPath(new URL('../lib/client.js', import.meta.url)), 'utf8')
  globalThis.window.__ModuleLoader__ = { load: ({ factory }) => { page = factory(() => ({ Fragment: 'fragment',
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat() }),
    useState: start => { const at = active.at++, hooks = active.hooks; if (!(at in hooks)) hooks[at] = typeof start === 'function' ? start() : start; return [hooks[at], value => { hooks[at] = typeof value === 'function' ? value(hooks[at]) : value }] },
    useRef: start => { const at = active.at++, hooks = active.hooks; if (!(at in hooks)) hooks[at] = { current: start }; return hooks[at] },
    useEffect: (fn, deps) => { fn.deps = deps; effects.push(fn) }, useMemo: make => make() })) } }
  new Function(source)()
  const all = (node, out = []) => { if (node && typeof node === 'object') { out.push(node); for (const child of node.children ?? []) all(child, out) } return out }
  const text = node => typeof node === 'string' || typeof node === 'number' ? String(node) : node && typeof node === 'object' ? (node.children ?? []).map(text).join('') : ''
  const buttons = tree => all(tree).filter(node => node.type === 'button')
  const buttonBy = (tree, words) => buttons(tree).find(node => text(node) === words)
  const mount = Component => { const hooks = []; return props => { active = { hooks, at: 0 }; effects = []; return Component(props) } }
  const settle = () => new Promise(resolve => setTimeout(resolve, 20))
  const runEffects = () => { const waiting = effects; effects = []; return waiting.map(fn => fn()).filter(cleanup => typeof cleanup === 'function') }
  const ok = value => ({ ok: true, json: async () => value })
  const deferred = value => { let release; const promise = new Promise(resolve => { release = () => resolve(ok(value)) }); return { promise, release } }
  const pageState = {
    company: 'main', companies: [{ id: 'main', name: 'Main' }, { id: 'other', name: 'Other' }],
    agents: [{ name: 'Manager', cli: 'dsh', running: [] }], team: [{ name: 'Manager', cli: 'dsh' }],
    tasks: [], approvals: [], workers: [], projects: [], goals: [], routines: [], statuses: ['todo', 'in_progress', 'in_review', 'blocked', 'done', 'cancelled'],
    runners: [], rules: [], dsh: { models: [] }, modelBook: { models: [], uses: [] }, settings: {}, now: '2026-12-08T12:00:00.000Z', voice: { installed: false },
  }
  const calls = []
  let resumeReply = async () => ok({ confirming: false, words: 'The Queen can run again.' })
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options })
    if (/\/crew\/api\/state\?/.test(url)) return ok(pageState)
    if (/\/crew\/api\/resume\?/.test(url)) return resumeReply(url, options)
    return ok({})
  }
  const pageHooks = []
  const renderPage = props => { active = { hooks: pageHooks, at: 0 }; effects = []; return page.Page(props) }
  renderPage({})
  const pageCleanups = runEffects()
  await settle()
  pageCleanups.forEach(cleanup => cleanup())
  effects = []
  const pageTree = renderPage({})
  const homeNode = all(pageTree).find(node => node.type === page.Home)
  const actions = homeNode.props.actions
  const makeBar = () => {
    const bar = mount(page.CommandBar)
    const props = { state: pageState, actions, big: true, focusRef: { current: null }, micRef: { current: null } }
    let tree
    const draw = (next = props) => { tree = bar(next); return tree }
    const box = () => all(tree).find(node => node.type === 'textarea' && node.props['aria-label'] === 'Say or type what you want')
    const type = words => { box().props.onChange({ target: { value: words } }); return draw() }
    const enter = () => box().props.onKeyDown({ key: 'Enter', preventDefault() {}, target: { blur() {} } })
    draw()
    return { draw, type, enter, props, box: () => box() }
  }
  const resumes = () => calls.filter(call => /\/crew\/api\/resume\?/.test(call.url))
  const bodies = () => resumes().map(call => call.options.body === undefined ? undefined : JSON.parse(call.options.body))
  const noOtherAction = () => !calls.some(call => (/\/crew\/api\/tasks\?/.test(call.url) && call.options?.method === 'POST') || /\/crew\/api\/queen\/chat/.test(call.url))

  const yesBar = makeBar()
  const firstYes = deferred({ confirming: true, held: 2, words: 'This would let 2 held tasks start again. Some will wait for a free place. Send yes to release them, or no to leave them held.' })
  resumeReply = () => firstYes.promise
  calls.length = 0
  yesBar.type('resume')
  buttonBy(yesBar.draw(), 'Send').props.onClick()
  buttonBy(yesBar.draw(), 'Send')?.props.onClick()
  let tree = yesBar.draw()
  check('T-272 resume starts once, with no request body, and shows a clear waiting state', resumes().length === 1 && bodies()[0] === undefined && text(tree).includes('Checking what is waiting to start…') && yesBar.box().props.disabled === true, JSON.stringify({ bodies: bodies(), shown: text(tree) }))
  firstYes.release()
  await settle()
  tree = yesBar.draw()
  const capacityWords = 'This would let 2 held tasks start again. Some will wait for a free place. Send yes to release them, or no to leave them held.'
  check('T-272 the confirmation shows the combined count and the server capacity words without sending again', resumes().length === 1 && text(tree).includes('2 stopped tasks or paused agents') && text(tree).includes(capacityWords) && text(tree).includes('Choose yes or no.'), text(tree))
  check('T-272 explicit yes and no controls and typed answers are offered while resume waits', buttonBy(tree, 'Yes, let them carry on')?.props.disabled === false && buttonBy(tree, 'No, leave them as they are')?.props.disabled === false && !buttonBy(tree, 'Send') && yesBar.box().props.disabled === false, JSON.stringify(buttons(tree).map(node => [text(node), node.props.disabled])))

  yesBar.type('start a task')
  yesBar.enter()
  check('T-272 other input while the question waits sends no resume, task or Queen chat', resumes().length === 1 && noOtherAction(), JSON.stringify(calls.map(call => ({ url: call.url, body: call.options.body }))))
  const confirmedYes = deferred({ confirming: false, released: 2, words: 'Released 2 held tasks and unpaused 0 agents. Some will wait for a free place.' })
  resumeReply = () => confirmedYes.promise
  yesBar.type('yes')
  yesBar.enter()
  tree = yesBar.draw()
  yesBar.enter()
  buttonBy(tree, 'Yes, let them carry on').props.onClick()
  tree = yesBar.draw()
  check('T-272 typed yes sends exactly one follow-up with exactly yes true despite typed and button duplicates', resumes().length === 2 && JSON.stringify(bodies()) === JSON.stringify([undefined, { yes: true }]), JSON.stringify(bodies()))
  check('T-272 both answers and the input are disabled and the question stays clear while yes is sent', buttonBy(tree, 'Yes, let them carry on')?.props.disabled === true && buttonBy(tree, 'No, leave them as they are')?.props.disabled === true && yesBar.box().props.disabled === true && text(tree).includes('Starting them…') && text(tree).includes(capacityWords), text(tree))
  confirmedYes.release()
  await settle()
  buttonBy(tree, 'Yes, let them carry on').props.onClick()
  tree = yesBar.draw()
  check('T-272 yes shows the final server words, closes the question and ignores an old button', resumes().length === 2 && text(tree).includes('Released 2 held tasks and unpaused 0 agents. Some will wait for a free place.') && !buttonBy(tree, 'Yes, let them carry on') && !buttonBy(tree, 'No, leave them as they are') && noOtherAction(), JSON.stringify({ shown: text(tree), calls: calls.map(call => call.url) }))
  check('T-272 both resume requests stay in the same collective', resumes().every(call => /[?&]c=main$/.test(call.url)), JSON.stringify(resumes().map(call => call.url)))

  const noBar = makeBar()
  const firstNo = deferred({ confirming: true, held: 1, words: 'This would let 1 held task start again. Send yes to release it, or no to leave it held.' })
  resumeReply = () => firstNo.promise
  calls.length = 0
  noBar.type('resume')
  buttonBy(noBar.draw(), 'Send').props.onClick()
  firstNo.release()
  await settle()
  tree = noBar.draw()
  check('T-272 one held item uses the singular combined count and keeps the exact server words', text(tree).includes('1 stopped task or paused agent') && text(tree).includes('This would let 1 held task start again. Send yes to release it, or no to leave it held.'), text(tree))
  const confirmedNo = deferred({ confirming: false, words: 'Left them held. The Queen can run again.' })
  resumeReply = () => confirmedNo.promise
  noBar.type('no')
  noBar.enter()
  tree = noBar.draw()
  noBar.enter()
  buttonBy(tree, 'No, leave them as they are').props.onClick()
  check('T-272 typed no sends exactly one follow-up with exactly yes false despite typed and button duplicates', resumes().length === 2 && JSON.stringify(bodies()) === JSON.stringify([undefined, { yes: false }]), JSON.stringify(bodies()))
  check('T-272 no uses the reviewed in-progress words', text(tree).includes('Leaving them as they are…'), text(tree))
  confirmedNo.release()
  await settle()
  tree = noBar.draw()
  check('T-272 no shows the server refusal words and makes no task or Queen chat request', text(tree).includes('Left them held. The Queen can run again.') && !buttonBy(tree, 'Yes, let them carry on') && noOtherAction(), JSON.stringify({ shown: text(tree), calls: calls.map(call => call.url) }))

  const staleBar = makeBar()
  const staleQuestion = deferred({ confirming: true, held: 3, words: 'This would let 3 held tasks start again.' })
  resumeReply = () => staleQuestion.promise
  calls.length = 0
  staleBar.type('resume')
  buttonBy(staleBar.draw(), 'Send').props.onClick()
  staleQuestion.release()
  await settle()
  const staleYes = deferred({ confirming: false, words: 'This late answer must not be shown.' })
  resumeReply = () => staleYes.promise
  staleBar.type('yes')
  staleBar.enter()
  const otherProps = { ...staleBar.props, state: { ...pageState, company: 'other' } }
  tree = staleBar.draw(otherProps)
  staleYes.release()
  await settle()
  tree = staleBar.draw(otherProps)
  check('T-272 a late confirmation from another collective is ignored', !text(tree).includes('This late answer must not be shown.') && !text(tree).includes('3 stopped tasks or paused agents') && !buttonBy(tree, 'Yes, let them carry on') && resumes().length === 2 && noOtherAction(), JSON.stringify({ shown: text(tree), calls: calls.map(call => call.url) }))

  const modelBar = makeBar(), modelWords = '2 agents will start on First tool · Second model'
  resumeReply = async () => ok({ confirming: true, held: 2, words: modelWords })
  calls.length = 0
  modelBar.type('resume')
  buttonBy(modelBar.draw(), 'Send').props.onClick()
  await settle()
  const modelTree = modelBar.draw(), modelStatus = all(modelTree).find(node => node.type === 'span' && node.props.role === 'status')
  check('T-289 Resume visibly renders the exact model-count warning with both owner choices', text(modelStatus).includes(`2 stopped tasks or paused agents — ${modelWords}`) && buttonBy(modelTree, 'Yes, let them carry on')?.props.disabled === false && buttonBy(modelTree, 'No, leave them as they are')?.props.disabled === false && resumes().length === 1, text(modelTree))
}


// ==== T-259: consecutive thinking folds in every run readout. ====
{
  let page, active
  const source = readFileSync(fileURLToPath(new URL('../lib/client.js', import.meta.url)), 'utf8')
  globalThis.window.__ModuleLoader__ = { load: ({ factory }) => { page = factory(() => ({ Fragment: 'fragment',
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat() }),
    useState: start => { const at = active.at++, hooks = active.hooks; if (!(at in hooks)) hooks[at] = typeof start === 'function' ? start() : start; return [hooks[at], value => { hooks[at] = typeof value === 'function' ? value(hooks[at]) : value }] },
    useRef: start => { const at = active.at++; if (!(at in active.hooks)) active.hooks[at] = { current: start }; return active.hooks[at] },
    useEffect() {}, useMemo: make => make() })) } }
  new Function(source)()
  const { isThinking, activityGroups, visibleActivityCount, visibleLastLine, thinkingLineCount, ActivityEvents, setPrefs: setPagePrefs } = page
  const all = (node, out = []) => { if (node && typeof node === 'object') { out.push(node); for (const child of node.children ?? []) all(child, out) } return out }
  const text = node => typeof node === 'string' || typeof node === 'number' ? String(node) : node && typeof node === 'object' ? (node.children ?? []).map(text).join('') : ''
  const draw = node => {
    if (!node || typeof node !== 'object') return node
    if (typeof node.type === 'function') return draw(node.type({ ...node.props, children: node.children }))
    return { ...node, children: (node.children ?? []).map(draw) }
  }
  const mount = Component => { const hooks = []; return props => { active = { hooks, at: 0 }; return draw(Component(props)) } }
  const event = (n, kind, words, more = {}) => ({ n, kind, text: words, at: `2026-12-08T12:00:${String(n).padStart(2, '0')}.000Z`, ...more })
  const details = tree => all(tree).filter(node => node.type === 'details')
  const thinkingOf = tree => details(tree).find(node => /crew-thinking/.test(node.props.className ?? ''))
  const resultOf = tree => details(tree).find(node => /crew-result-fold/.test(node.props.className ?? ''))

  check('T-259 new thinking and legacy notes fold, while every ordinary activity kind stays visible',
    isThinking(event(1, 'thinking', 'a fragment')) && isThinking(event(1, 'thinking', 'Error: still a thinking event')) && isThinking(event(1, 'note', 'I should check the files'))
    && ['say', 'tool', 'result', 'info', 'error'].every(kind => !isThinking(event(1, kind, 'Error: never infer thinking from another kind'))))
  check('T-259 only the reviewed anchored legacy-note exceptions stay visible', [
    'Error: 401 Unauthorized', 'Fatal: stopped', 'Exception: failed', 'Warning: check this', 'Warn: check this', 'warning: capitals do not matter',
    'Traceback (most recent call last):', 'I cannot do that', "I can't do that", 'I can’t do that', 'I will not do that', "I won't do that", 'I won’t do that', 'I am unable to do that',
    'Sorry, I cannot do that', "Sorry but I can't do that", "I'm sorry, but I won’t do that", 'I’m sorry I am unable to do that', 'I am sorry, but I will not do that',
    'Session abc-123 was created under a different directory',
  ].every(words => !isThinking(event(1, 'note', words))))
  check('T-259 unconfirmed legacy-note shapes fold instead of becoming new exceptions', [
    '[WARNING] bracketed', 'npm WARN unconfirmed', '401 Unauthorized', 'Warning without a colon', 'Traceback (most recent call last): extra',
    'Refused: permission denied', 'Refusal: unsafe request', 'Failed: no space left', 'I decline to do that', 'Sorry, I refuse to do that', 'Session two words was created under a different directory',
    'The error handling needs another look', 'ordinary side output without a clear owner',
  ].every(words => isThinking(event(1, 'note', words))))

  const sequence = [
    event(1, 'say', 'answer'), event(2, 'thinking', 'one'), event(3, 'note', 'two'),
    event(4, 'note', 'Error: visible'), event(5, 'note', 'Session old was created under a different directory'),
    event(6, 'note', 'Warning: visible'), event(7, 'note', 'three'), event(8, 'tool', 'read files'),
    event(9, 'result', 'files read'), event(10, 'info', 'finished'), event(11, 'error', 'visible failure'),
  ]
  const grouped = activityGroups(sequence)
  const shape = grouped.map(group => group.thinking ? `thinking:${group.events.length}` : group.event.kind)
  check('T-259 only consecutive thinking events join a group', JSON.stringify(shape) === JSON.stringify(['say', 'thinking:2', 'note', 'note', 'note', 'thinking:1', 'tool', 'result', 'info', 'error']), JSON.stringify(shape))
  check('T-259 grouping preserves every event and its exact order', JSON.stringify(grouped.flatMap(group => group.thinking ? group.events : [group.event])) === JSON.stringify(sequence))
  check('T-259 visible activity count ignores every folded fragment', visibleActivityCount(sequence) === sequence.length - 3 && visibleActivityCount([...sequence, event(12, 'thinking', 'four')]) === visibleActivityCount(sequence))
  check('T-259 run summaries never expose a marked thought as the latest action',
    visibleLastLine({ lastKind: 'thinking', lastLine: 'private fragment' }) === '' && visibleLastLine({ lastLineKind: 'note', lastLine: 'legacy fragment' }) === ''
    && visibleLastLine({ lastKind: 'note', lastLine: 'Error: visible failure' }) === 'Error: visible failure' && visibleLastLine({ lastLine: 'Visible answer' }) === 'Visible answer')

  const resultText = `Result begins ${'x'.repeat(180)} RESULT_TAIL`
  const shown = [
    event(1, 'say', 'A visible answer'), event(4, 'result', resultText), event(5, 'tool', 'read the files'),
    event(6, 'info', 'Run started'), event(7, 'error', 'A visible failure'),
    event(2, 'thinking', 'THOUGHT_ONE'), event(3, 'note', 'THOUGHT_TWO'),
  ]
  setPagePrefs({ mode: 'simple' })
  const renderLog = mount(ActivityEvents)
  let log = renderLog({ events: shown })
  let thinking = thinkingOf(log), result = resultOf(log)
  check('T-259 closed thinking is one quiet native disclosure with the exact line count',
    details(log).length === 2 && thinking?.props.open === false && text(all(thinking).find(node => node.type === 'summary')) === 'Thinking · 2 lines' && !text(thinking).includes('THOUGHT_ONE') && !all(thinking).some(node => node.props?.className === 'crew-ev'), text(log))
  const multiLineEvents = [event(20, 'thinking', 'first\n\nthird'), event(21, 'note', 'fourth\nfifth')]
  const multiLineTree = mount(ActivityEvents)({ events: multiLineEvents })
  check('T-259 fold labels count source lines, including blank lines and totals across events',
    thinkingLineCount(multiLineEvents) === 5 && text(all(thinkingOf(multiLineTree)).find(node => node.type === 'summary')) === 'Thinking · 5 lines', text(multiLineTree))
  const singularTree = mount(ActivityEvents)({ events: [event(22, 'note', 'one source line')] })
  check('T-259 one source line uses the singular accessible label without extra toggle wording',
    thinkingLineCount([event(22, 'note', 'one source line')]) === 1 && text(all(thinkingOf(singularTree)).find(node => node.type === 'summary')) === 'Thinking · 1 line', text(singularTree))
  check('T-259 said, tool, info and error lines remain visible while Simple results start closed',
    ['A visible answer', '▸ read the files', 'Run started', 'A visible failure'].every(words => text(log).includes(words)) && result?.props.open === false && !text(log).includes('RESULT_TAIL'), text(log))

  const grown = [...shown, event(8, 'thinking', 'THOUGHT_THREE')]
  const beforeVisible = visibleActivityCount(shown)
  log = renderLog({ events: grown })
  thinking = thinkingOf(log)
  check('T-259 a growing final group updates its count without adding visible activity or hidden lines',
    text(all(thinking).find(node => node.type === 'summary')) === 'Thinking · 3 lines' && visibleActivityCount(grown) === beforeVisible && !text(log).includes('THOUGHT_THREE'), text(log))
  thinking.props.onToggle({ currentTarget: { open: true } })
  log = renderLog({ events: grown })
  const openedLines = all(all(log).find(node => node.props?.className === 'crew-thinking-lines')).filter(node => node.props?.className === 'crew-ev').map(node => text(all(node).find(child => child.type === 'span')))
  check('T-259 opening the native disclosure renders every thought once and in order', JSON.stringify(openedLines) === JSON.stringify(['THOUGHT_ONE', 'THOUGHT_TWO', 'THOUGHT_THREE']), JSON.stringify(openedLines))

  resultOf(log).props.onToggle({ currentTarget: { open: true } })
  log = renderLog({ events: grown })
  check('T-259 a Simple tool result opens on demand and keeps its whole text', resultOf(log).props.open === true && text(log).includes('RESULT_TAIL'))

  setPagePrefs({ mode: 'full' })
  const fullLog = mount(ActivityEvents)({ events: shown })
  check('T-259 Full differs only in results starting open; thinking always starts closed',
    resultOf(fullLog).props.open === true && thinkingOf(fullLog).props.open === false && text(fullLog).includes('RESULT_TAIL') && !text(fullLog).includes('THOUGHT_ONE'), text(fullLog))

  setPagePrefs({ mode: 'simple' })
  const feedEvents = [
    event(1, 'say', 'Feed answer', { id: 'w1', key: 'w1:1', name: 'Tester' }),
    event(2, 'thinking', 'FEED_THOUGHT_ONE', { id: 'w1', key: 'w1:2', name: 'Tester' }),
    event(3, 'note', 'FEED_THOUGHT_TWO', { id: 'w1', key: 'w1:3', name: 'Tester' }),
    event(4, 'result', 'Feed result', { id: 'w1', key: 'w1:4', name: 'Tester' }),
  ]
  const gone = [], renderFeed = mount(ActivityEvents)
  const feedProps = { events: feedEvents, feed: true, go: to => gone.push(to), runOf: id => ({ id, taskId: 'T-3' }) }
  let feed = renderFeed(feedProps)
  check('T-259 Transmissions uses the same closed fold and keeps visible feed lines openable',
    text(thinkingOf(feed)).startsWith('Thinking · 2 lines') && !text(feed).includes('FEED_THOUGHT_ONE') && all(feed).some(node => node.type === 'button' && text(node).includes('Feed answer')), text(feed))
  thinkingOf(feed).props.onToggle({ currentTarget: { open: true } })
  feed = renderFeed(feedProps)
  const feedThoughts = all(all(feed).find(node => node.props?.className === 'crew-thinking-lines')).filter(node => node.type === 'button')
  feedThoughts[0].props.onClick()
  check('T-259 opened Transmissions thoughts preserve their run navigation', feedThoughts.length === 2 && JSON.stringify(gone) === JSON.stringify([{ tab: 'tasks', task: 'T-3' }]), JSON.stringify(gone))
  resultOf(feed).props.onToggle({ currentTarget: { open: true } })
  feed = renderFeed(feedProps)
  all(feed).find(node => node.type === 'button' && text(node) === 'Open task').props.onClick()
  check('T-259 an opened Transmissions result keeps its task navigation', gone.length === 2 && gone[1].task === 'T-3', JSON.stringify(gone))

  const mixedRuns = [
    event(30, 'thinking', 'RUN_ONE', { id: 'w1' }),
    event(31, 'thinking', 'NO_RUN_ONE'),
    event(32, 'note', 'NO_RUN_TWO', { id: null }),
    event(33, 'thinking', 'RUN_ONE_AFTER_ID_LESS', { id: 'w1' }),
    event(34, 'thinking', 'RUN_TWO', { id: 'w2' }),
    event(35, 'note', 'RUN_TWO_AGAIN', { id: 'w2' }),
  ]
  const mixedGroups = activityGroups(mixedRuns)
  check('T-264 mixed and different run ids stay apart, while id-less events and equal defined ids still join',
    JSON.stringify(mixedGroups.map(group => group.events.length)) === JSON.stringify([1, 2, 1, 2])
    && JSON.stringify(mixedGroups.flatMap(group => group.events)) === JSON.stringify(mixedRuns), JSON.stringify(mixedGroups))
  const sameRunControl = activityGroups([
    event(36, 'thinking', 'SAME_RUN_ONE', { id: 'w1' }),
    event(37, 'note', 'SAME_RUN_TWO', { id: 'w1' }),
  ])
  check('T-264 adjacent thinking from the same defined run remains one group',
    sameRunControl.length === 1 && sameRunControl[0].events.length === 2
    && JSON.stringify(sameRunControl[0].events.map(item => item.text)) === JSON.stringify(['SAME_RUN_ONE', 'SAME_RUN_TWO']), JSON.stringify(sameRunControl))

  const separateRuns = [
    event(40, 'thinking', 'W1_THOUGHT_ONE', { id: 'w1', key: 'w1:40', name: 'Worker One' }),
    event(41, 'note', 'W1_THOUGHT_TWO', { id: 'w1', key: 'w1:41', name: 'Worker One' }),
    event(42, 'thinking', 'W2_THOUGHT_ONE', { id: 'w2', key: 'w2:42', name: 'Worker Two' }),
    event(43, 'note', 'W2_THOUGHT_TWO', { id: 'w2', key: 'w2:43', name: 'Worker Two' }),
  ]
  const separateGone = [], renderSeparateRuns = mount(ActivityEvents)
  const separateProps = { events: separateRuns, feed: true, go: to => separateGone.push(to), runOf: id => ({ id }) }
  let separateFeed = renderSeparateRuns(separateProps)
  let separateFolds = details(separateFeed).filter(node => /crew-thinking/.test(node.props.className ?? ''))
  check('T-264 Transmissions counts consecutive w1 and w2 thoughts as two separate two-line groups',
    separateFolds.length === 2 && separateFolds.every(fold => text(all(fold).find(node => node.type === 'summary')) === 'Thinking · 2 lines'), text(separateFeed))
  separateFolds[0].props.onToggle({ currentTarget: { open: true } })
  separateFeed = renderSeparateRuns(separateProps)
  separateFolds = details(separateFeed).filter(node => /crew-thinking/.test(node.props.className ?? ''))
  const w1Thoughts = all(separateFolds[0]).filter(node => node.type === 'button')
  w1Thoughts[0].props.onClick()
  check('T-264 the first Transmissions fold retains only w1 events and opens w1',
    JSON.stringify(w1Thoughts.map(node => node.props.title)) === JSON.stringify(['W1_THOUGHT_ONE', 'W1_THOUGHT_TWO'])
    && JSON.stringify(separateGone) === JSON.stringify([{ tab: 'runs', run: 'w1' }]), JSON.stringify({ lines: w1Thoughts.map(node => node.props.title), gone: separateGone }))
  separateFolds[1].props.onToggle({ currentTarget: { open: true } })
  separateFeed = renderSeparateRuns(separateProps)
  separateFolds = details(separateFeed).filter(node => /crew-thinking/.test(node.props.className ?? ''))
  const w2Thoughts = all(separateFolds[1]).filter(node => node.type === 'button')
  w2Thoughts[1].props.onClick()
  check('T-264 the second Transmissions fold retains only w2 events and opens w2',
    JSON.stringify(w2Thoughts.map(node => node.props.title)) === JSON.stringify(['W2_THOUGHT_ONE', 'W2_THOUGHT_TWO'])
    && JSON.stringify(separateGone) === JSON.stringify([{ tab: 'runs', run: 'w1' }, { tab: 'runs', run: 'w2' }]), JSON.stringify({ lines: w2Thoughts.map(node => node.props.title), gone: separateGone }))

  const many = Array.from({ length: 1000 }, (_, index) => event(index + 1, 'thinking', `FRAGMENT_${index}`))
  const manyTree = mount(ActivityEvents)({ events: many })
  check('T-259 a thousand closed fragments produce one summary and no individual line nodes',
    activityGroups(many).length === 1 && text(thinkingOf(manyTree)) === 'Thinking · 1000 lines' && !all(manyTree).some(node => node.props?.className === 'crew-ev'), text(manyTree))
  check('T-259 all three surfaces use the shared renderer and only visible activity triggers automatic scrolling',
    ['h(ActivityEvents, { events: data.events })', 'h(ActivityEvents, { events })', 'h(ActivityEvents, { events: feed, feed: true, go, runOf })',
      '[visibleActivityCount(data.events)]', '[visibleActivityCount(events)]', '[visibleActivityCount(feed)]'].every(piece => source.includes(piece)))
}

// ==== T-279: owner-chosen shared model steps, agent bounds, move counts and bulk-start warning. ====
{
  let page, active, effects = []
  const source = readFileSync(fileURLToPath(new URL('../lib/client.js', import.meta.url)), 'utf8')
  const calls = []
  let answer = async () => ({ ok: true, json: async () => ({ saved: true }) })
  globalThis.fetch = async (url, options) => { calls.push({ url, options }); return answer(url, options) }
  globalThis.window.__ModuleLoader__ = { load: ({ factory }) => { page = factory(() => ({ Fragment: 'fragment',
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat() }),
    useState: start => { const at = active.at++, hooks = active.hooks; if (!(at in hooks)) hooks[at] = typeof start === 'function' ? start() : start; return [hooks[at], value => { hooks[at] = typeof value === 'function' ? value(hooks[at]) : value }] },
    useRef: start => { const at = active.at++, hooks = active.hooks; if (!(at in hooks)) hooks[at] = { current: start }; return hooks[at] },
    useEffect: fn => { effects.push(fn) }, useMemo: make => make() })) } }
  new Function(source)()
  const all = (node, out = []) => { if (node && typeof node === 'object') { out.push(node); for (const child of node.children ?? []) all(child, out) } return out }
  const text = node => typeof node === 'string' || typeof node === 'number' ? String(node) : node && typeof node === 'object' ? (node.children ?? []).map(text).join('') : ''
  const buttons = tree => all(tree).filter(node => node.type === 'button')
  const inputs = tree => all(tree).filter(node => node.type === 'input')
  const selects = tree => all(tree).filter(node => node.type === 'select')
  const options = tree => all(tree).filter(node => node.type === 'option')
  const buttonBy = (tree, words) => buttons(tree).find(node => text(node) === words)
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
  const settle = () => new Promise(resolve => setTimeout(resolve, 10))
  const expand = node => {
    if (!node || typeof node !== 'object') return node
    if (typeof node.type === 'function') return expand(node.type({ ...node.props, children: node.children }))
    return { ...node, children: (node.children ?? []).map(expand) }
  }
  const mount = Component => { const hooks = []; return props => { active = { hooks, at: 0 }; effects = []; return expand(Component(props)) } }
  const runEffects = async () => { const waiting = effects; effects = []; for (const effect of waiting) await effect() }
  const runners = [{ id: 'first-tool', label: 'First tool', found: true }, { id: 'second-tool', label: 'Second tool', found: true }]
  const modelBook = { models: [
    { cli: 'first-tool', model: 'first-model', label: 'First model' },
    { cli: 'first-tool', model: 'second-model', label: 'Second model' },
    { cli: 'second-tool', model: 'third-model', label: 'Third model' },
  ], uses: [] }
  const ladder = [{ cli: 'first-tool', model: 'first-model' }, { cli: 'first-tool', model: 'second-model' }, { cli: 'second-tool', model: 'third-model' }]
  const escalation = { hive: ladder, override: ladder.slice(0, 2), cap: 1, effective: ladder.slice(0, 2) }
  const base = { company: 'main', companies: [{ id: 'main', name: 'Main' }], runners, modelBook, dsh: { models: [] }, escalation }

  const gotState = page.escalationOf(base)
  check('T-279 current-collective state keeps hive, override, cap and effective ladders', same(gotState, escalation), JSON.stringify(gotState))
  check('T-279 missing or malformed ladder state is safe and means no escalation', same(page.escalationOf({}), { hive: [], override: null, cap: null, effective: [] }) && same(page.escalationOf({ escalation: { hive: {}, override: 'bad', cap: 2.5, effective: null } }), { hive: [], override: null, cap: null, effective: [] }))

  const boundsState = { ...base, escalation: { ...escalation, cap: null, effective: ladder } }
  check('T-279 agent start and highest step default to first and highest permitted', same(page.agentStepBounds(boundsState, {}), { start: 0, max: 2, highest: 2 }), JSON.stringify(page.agentStepBounds(boundsState, {})))
  check('T-279 agent start and highest step retain valid owner choices', same(page.agentStepBounds(boundsState, { startStep: 1, maxStep: 1 }), { start: 1, max: 1, highest: 2 }))
  check('T-279 negative and too-large steps are bounded', same(page.agentStepBounds(boundsState, { startStep: -4, maxStep: 99 }), { start: 0, max: 2, highest: 2 }) && same(page.agentStepBounds(boundsState, { startStep: 99, maxStep: 99 }), { start: 2, max: 2, highest: 2 }))
  check('T-279 a start cannot be above the agent highest step', same(page.agentStepBounds(boundsState, { startStep: 2, maxStep: 0 }), { start: 0, max: 0, highest: 2 }))
  check('T-279 the collective cap is already reflected in effective bounds', same(page.agentStepBounds(base, {}), { start: 0, max: 1, highest: 1 }))
  check('T-279 the lower collective cap wins even if a response also lists later effective entries', same(page.agentStepBounds({ ...boundsState, escalation: { ...boundsState.escalation, cap: 0 } }, { startStep: 2, maxStep: 2 }), { start: 0, max: 0, highest: 0 }))
  check('T-279 the lower agent cap wins over the collective cap', same(page.agentStepBounds(boundsState, { startStep: 2, maxStep: 1 }), { start: 1, max: 1, highest: 2 }))
  check('T-279 move counts are visible plain words and safe at zero', page.escalationMoveWords({ escalationCount: 3 }) === 'Model moves: 3' && page.escalationMoveWords({}) === 'Model moves: 0' && page.escalationMoveWords({ escalationCount: -2 }) === 'Model moves: 0')

  // Dynamic choices come from available runners, the model book, DSH choices and the tool's own list.
  let dynamicPage, dynamicActive, dynamicEffects = []
  globalThis.window.__ModuleLoader__ = { load: ({ factory }) => { dynamicPage = factory(() => ({ Fragment: 'fragment',
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat() }),
    useState: start => { const at = dynamicActive.at++, hooks = dynamicActive.hooks; if (!(at in hooks)) hooks[at] = typeof start === 'function' ? start() : start; return [hooks[at], value => { hooks[at] = typeof value === 'function' ? value(hooks[at]) : value }] },
    useRef: start => { const at = dynamicActive.at++, hooks = dynamicActive.hooks; if (!(at in hooks)) hooks[at] = { current: start }; return hooks[at] },
    useEffect: fn => { dynamicEffects.push(fn) }, useMemo: make => make() })) } }
  new Function(source)()
  const mountDynamic = Component => { const hooks = []; return props => { dynamicActive = { hooks, at: 0 }; dynamicEffects = []; return expand(Component(props)) } }
  const runDynamicEffects = async () => { const waiting = dynamicEffects; dynamicEffects = []; for (const effect of waiting) await effect() }
  calls.length = 0
  answer = async () => ({ ok: true, json: async () => ({ models: [{ value: 'listed-model', label: 'Listed model' }] }) })
  const dynamicState = { ...base, runners: [{ ...runners[0], lists: true }, { ...runners[1], lists: true }, { id: 'missing-tool', found: false }], dsh: { models: [{ value: 'dsh-choice', label: 'DSH choice' }] } }
  const renderDynamic = mountDynamic(dynamicPage.ModelLadderFields), dynamicProps = { state: dynamicState, ladder: [{ cli: 'first-tool', model: 'first-model' }], onChange: () => {} }
  let dynamic = renderDynamic(dynamicProps)
  await runDynamicEffects(); await settle()
  dynamic = renderDynamic(dynamicProps)
  const dynamicTool = selects(dynamic)[0], dynamicModel = selects(dynamic)[1]
  check('T-279 ladder tools are available server choices, never hardcoded', same(options(dynamicTool).map(node => node.props.value), ['', 'first-tool', 'second-tool']), JSON.stringify(options(dynamicTool).map(node => node.props.value)))
  check('T-279 ladder models combine saved choices with the tool list', options(dynamicModel).some(node => node.props.value === 'first-model') && options(dynamicModel).some(node => node.props.value === 'listed-model') && calls.some(call => /\/crew\/api\/tools\/first-tool\/models\?/.test(call.url)), JSON.stringify({ options: options(dynamicModel).map(node => node.props.value), calls }))
  const dshDynamic = dynamicPage.QueenToolModelFields({ state: { ...dynamicState, runners: [{ id: 'dsh', label: 'DSH itself', found: true }] }, cli: 'dsh', model: '', onChange: () => {} })
  check('T-279 ladder model choices also include DSH choices', options(dshDynamic).some(node => node.props.value === 'dsh-choice'))
  check('T-279 generalized fields keep Queen wording by default', text(dynamicPage.QueenToolModelFields({ state: dynamicState, cli: '', model: '', onChange: () => {} })).includes('Queen tool') && text(dynamicPage.QueenToolModelFields({ state: dynamicState, cli: '', model: '', onChange: () => {} })).includes('Queen model'))

  // The real settings component sends the shared, override-removal and cap contracts.
  globalThis.window.__ModuleLoader__ = { load: ({ factory }) => { page = factory(() => ({ Fragment: 'fragment',
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat() }),
    useState: start => { const at = active.at++, hooks = active.hooks; if (!(at in hooks)) hooks[at] = typeof start === 'function' ? start() : start; return [hooks[at], value => { hooks[at] = typeof value === 'function' ? value(hooks[at]) : value }] },
    useRef: start => { const at = active.at++, hooks = active.hooks; if (!(at in hooks)) hooks[at] = { current: start }; return hooks[at] },
    useEffect() {}, useMemo: make => make() })) } }
  new Function(source)()
  answer = async () => ({ ok: true, json: async () => ({ saved: true }) })
  const renderSettings = mount(page.EscalationSettings)
  let settings = renderSettings({ state: base, refresh: () => {} })
  check('T-279 settings use the exact plain explanation', text(settings).includes('Later choices usually cost more. You choose every entry.'), text(settings))
  check('T-279 settings show the current effective steps and collective cap', text(settings).includes('Step 1: First tool · First model') && text(settings).includes('Step 2: First tool · Second model') && selects(settings).some(node => node.props.value === 1), text(settings))
  calls.length = 0
  buttonBy(settings, 'Save shared ladder').props.onClick(); await settle()
  check('T-279 saving the shared ladder sends the exact hive PUT', calls.length === 1 && /\/crew\/api\/escalation\?/.test(calls[0].url) && calls[0].options.method === 'PUT' && same(JSON.parse(calls[0].options.body), { scope: 'hive', ladder }), JSON.stringify(calls))
  calls.length = 0
  buttonBy(settings, 'Save this collective’s ladder').props.onClick(); await settle()
  check('T-279 saving a collective ladder sends its override', calls.length === 1 && same(JSON.parse(calls[0].options.body), { scope: 'collective', ladder: ladder.slice(0, 2) }), JSON.stringify(calls))
  calls.length = 0
  buttonBy(settings, 'Remove this collective’s ladder').props.onClick(); await settle()
  check('T-279 removing an override sends a null collective ladder', calls.length === 1 && same(JSON.parse(calls[0].options.body), { scope: 'collective', ladder: null }), JSON.stringify(calls))
  const noOverride = mount(page.EscalationSettings)({ state: { ...base, escalation: { ...escalation, override: null, cap: null } }, refresh: () => {} })
  check('T-279 no override says the shared ladder is used and offers a different one', text(noOverride).includes('This collective uses the shared ladder.') && Boolean(buttonBy(noOverride, 'Use a different ladder for this collective')), text(noOverride))
  check('T-279 a non-empty override replaces rather than appends to the shared ladder', text(settings).includes('It replaces the shared ladder.'), text(settings))
  const emptyOverride = mount(page.EscalationSettings)({ state: { ...base, escalation: { hive: ladder, override: [], cap: null, effective: [] } }, refresh: () => {} })
  check('T-279 an explicitly empty override disables escalation without falling back to the shared ladder', text(emptyOverride).includes('This collective has no steps, so agents stay on their starting model. The shared ladder is not used.') && buttonBy(emptyOverride, 'Save this collective’s ladder')?.props.disabled === false, text(emptyOverride))
  calls.length = 0; buttonBy(emptyOverride, 'Save this collective’s ladder').props.onClick(); await settle()
  check('T-279 an empty override saves as an empty collective ladder', calls.length === 1 && same(JSON.parse(calls[0].options.body), { scope: 'collective', ladder: [] }), JSON.stringify(calls))
  const capped = mount(page.EscalationSettings)({ state: { ...base, escalation: { hive: ladder, override: null, cap: 0, effective: ladder.slice(0, 1) } }, refresh: () => {} })
  check('T-279 cap choices use the full collective ladder, not only its currently effective part', options(selects(capped).find(node => node.props.value === 0)).length === 4)
  // Use one persistent mount for the cap edit so its value reaches the request.
  const renderCap = mount(page.EscalationSettings), capProps = { state: { ...base, escalation: { ...escalation, override: null, cap: null } }, refresh: () => {} }
  let capTree = renderCap(capProps)
  selects(capTree).find(node => node.props.value === '' && options(node).some(option => option.props.value === 0)).props.onChange({ target: { value: '0' } })
  capTree = renderCap(capProps); calls.length = 0
  buttonBy(capTree, 'Save highest step').props.onClick(); await settle()
  check('T-279 cap save sends zero-based cap without replacing the ladder', calls.length === 1 && same(JSON.parse(calls[0].options.body), { scope: 'collective', ladder: null, cap: 0 }), JSON.stringify(calls))
  const topCap = mount(page.EscalationSettings)({ state: { ...base, escalation: { ...escalation, cap: null } }, refresh: () => {} })
  calls.length = 0; buttonBy(topCap, 'Save highest step').props.onClick(); await settle()
  check('T-279 top-step cap sends null', calls.length === 1 && same(JSON.parse(calls[0].options.body), { scope: 'collective', ladder: ladder.slice(0, 2), cap: null }), JSON.stringify(calls))
  calls.length = 0; buttonBy(settings, 'Remove shared ladder')?.props.onClick(); await settle()
  check('T-279 shared ladder removal sends an empty hive ladder', calls.length === 1 && same(JSON.parse(calls[0].options.body), { scope: 'hive', ladder: [] }), JSON.stringify(calls))

  // Agent controls use the effective ladder, save through the existing team PUT and keep move counts on every agent view.
  const legacySteps = [
    { cli: 'first-tool', model: 'legacy-model', extraArgs: ['--keep'], note: 'Keep this note' },
    { cli: '', model: 'kept-without-a-tool', extraArgs: 'unchanged' },
    { cli: 'first-tool', model: 'first-model' },
  ]
  const otherLegacySteps = [{ cli: 'legacy-tool', model: 'other-legacy', extraArgs: ['--other'], kept: { exactly: true } }]
  const agent = { name: 'Alpha', role: 'Builds', reportsTo: '', cli: 'first-tool', model: 'first-model', extraArgs: [], stepUp: legacySteps, instructions: '', running: [], paused: false, escalationCount: 4 }
  const other = { name: 'Beta', role: 'Checks', reportsTo: 'Alpha', cli: 'first-tool', model: 'first-model', extraArgs: [], stepUp: otherLegacySteps, instructions: '', running: [], paused: false, escalationCount: 0 }
  const agentState = { ...base, agents: [agent, other], team: [agent, other], tasks: [], approvals: [], workers: [], clis: ['first-tool'], rules: [], goals: [], projects: [], statuses: [], now: '2026-12-09T12:00:00.000Z', sessions: [] }
  const renderAgent = mount(page.AgentPanel), agentProps = { name: 'Alpha', state: boundsStateFor(agentState, ladder), go: () => {}, refresh: () => {} }
  function boundsStateFor(value, effective) { return { ...value, escalation: { ...value.escalation, cap: null, effective } } }
  let agentTree = renderAgent(agentProps)
  const startControl = selects(agentTree).find(node => node.props['aria-label'] === 'Starts on'), maxControl = selects(agentTree).find(node => node.props['aria-label'] === 'May go up to')
  check('T-279 agent form defaults start and highest step from the effective ladder', startControl?.props.value === 0 && maxControl?.props.value === 2 && options(startControl).length === 3 && options(maxControl).length === 3, JSON.stringify({ start: startControl?.props, max: maxControl?.props }))
  check('T-279 people see one-based step numbers while the control values stay zero-based', same(options(startControl).map(text), ['1', '2', '3']) && same(options(startControl).map(node => node.props.value), [0, 1, 2]) && same(options(maxControl).map(text), ['1', '2', '3']), JSON.stringify({ shown: options(startControl).map(text), values: options(startControl).map(node => node.props.value) }))
  check('T-279 agent detail shows its move count', text(agentTree).includes('Model moves: 4'), text(agentTree).slice(0, 500))
  check('T-293 legacy step-up controls, score warnings and movement promises are gone', !/If it gets stuck|By your own scores|when its run fails|sent back|stronger one is then used/.test(text(agentTree)) && !all(agentTree).some(node => /^Step \d+ (runs on|model|extra flags)$/.test(String(node.props?.['aria-label'] ?? ''))) && !buttons(agentTree).some(node => text(node) === 'remove'), text(agentTree))
  startControl.props.onChange({ target: { value: '1' } }); agentTree = renderAgent(agentProps)
  all(agentTree).find(node => node.type === 'input' && node.props.value === 'Builds').props.onChange({ target: { value: 'Builds and reviews' } }); agentTree = renderAgent(agentProps)
  calls.length = 0; buttonBy(agentTree, 'Save').props.onClick(); await settle()
  const savedTeam = calls.length === 1 ? JSON.parse(calls[0].options.body).team : []
  check('T-279 start and highest step save through one team PUT', calls.length === 1 && calls[0].options.method === 'PUT' && /\/crew\/api\/team\?/.test(calls[0].url) && savedTeam[0]?.startStep === 1 && savedTeam[0]?.maxStep === 2, JSON.stringify(calls))
  check('T-293 an unrelated edit preserves every legacy step object for the edited agent and other members', savedTeam[0]?.role === 'Builds and reviews' && JSON.stringify(savedTeam[0]?.stepUp) === JSON.stringify(legacySteps) && JSON.stringify(savedTeam[1]?.stepUp) === JSON.stringify(otherLegacySteps), JSON.stringify(savedTeam))
  const boundedAgent = mount(page.AgentPanel)({ ...agentProps, state: { ...agentProps.state, agents: [{ ...agent, startStep: 99, maxStep: -2 }, other], team: [{ ...agent, startStep: 99, maxStep: -2 }, other] } })
  check('T-279 loaded out-of-bounds agent values are shown within bounds', selects(boundedAgent).find(node => node.props['aria-label'] === 'Starts on')?.props.value === 0 && selects(boundedAgent).find(node => node.props['aria-label'] === 'May go up to')?.props.value === 0)
  const org = mount(page.OrgTab)({ state: agentState, nav: {}, go: () => {}, refresh: () => {} })
  check('T-279 Agents list shows every move count', text(org).includes('Model moves: 4') && text(org).includes('Model moves: 0'), text(org))
  const live = mount(page.LiveTab)({ state: agentState, go: () => {} })
  check('T-279 live agent view includes its move count without changing map text rows', all(live).filter(node => node.type === 'title').some(node => text(node).includes('Model moves: 4')) && !all(live).filter(node => node.type === 'text').some(node => text(node).includes('Model moves:')), text(live))

  // Several attempts: the server returns the exact batch to approve; only that reply can lead to one confirmation and one retry.
  const project = { id: 'P-own', name: 'Own copies', cwd: '/project', isolate: true }
  const taskState = team => ({ ...agentState, team, agents: team, projects: [project], goals: [], escalation: { ...escalation, cap: null, effective: ladder } })
  const setTitle = tree => all(tree).find(node => node.type === 'input' && node.props['aria-label'] === 'Title').props.onChange({ target: { value: 'Try several ways' } })
  const several = tree => all(tree).find(node => node.type === 'input' && node.props.type === 'radio' && !node.props.checked).props.onChange()
  const tick = (tree, name) => all(tree).find(node => node.type === 'label' && text(node).includes(name) && all(node).some(child => child?.type === 'input' && child.props.type === 'checkbox'))?.children.find(child => child?.type === 'input').props.onChange({ target: { checked: true } })
  const confirmations = []
  globalThis.window.confirm = words => { confirmations.push(words); return true }
  const raisedTeam = [{ ...agent, startStep: 1, maxStep: 2 }, { ...other, startStep: 2, maxStep: 2 }]
  const raisedBatch = 'server-owned-batch'
  const raisedWent = []
  const renderRaised = mount(page.NewTask), raisedProps = { state: taskState(raisedTeam), go: to => raisedWent.push(to), presetFor: 'P-own' }
  let raised = renderRaised(raisedProps); setTitle(raised); raised = renderRaised(raisedProps); several(raised); raised = renderRaised(raisedProps); tick(raised, 'Alpha'); raised = renderRaised(raisedProps); tick(raised, 'Beta'); raised = renderRaised(raisedProps)
  const expectedWarning = '2 agents will start above the first step: 1 on First tool · Second model; 1 on Second tool · Third model'
  check('T-279 a mixed batch names each choice with its count', page.escalationStartWarning(taskState(raisedTeam), ['Alpha', 'Beta']) === expectedWarning, page.escalationStartWarning(taskState(raisedTeam), ['Alpha', 'Beta']))
  check('T-279 queued agents above the first step are included', page.escalationStartWarning(taskState(raisedTeam.map(member => ({ ...member, waiting: 'Waiting for a free place' }))), ['Alpha', 'Beta']) === expectedWarning)
  check('T-279 one raised agent in a proposed batch is not many and needs no warning', page.escalationStartWarning(taskState([raisedTeam[0], { ...other, startStep: 0, maxStep: 2 }]), ['Alpha', 'Beta']) === '')
  const sixteen = Array.from({ length: 16 }, (_entry, index) => ({ name: `Agent ${index + 1}`, startStep: 1, maxStep: 2 }))
  check('T-279 the same-choice warning is the exact count-and-choice line', page.escalationStartWarning(taskState(sixteen), sixteen.map(member => member.name)) === '16 agents will start on First tool · Second model')
  const grouped = [...raisedTeam, { ...other, name: 'Gamma', startStep: 1, maxStep: 2 }]
  check('T-279 a mixed batch groups equal choices and counts each group', page.escalationStartWarning(taskState(grouped), ['Alpha', 'Beta', 'Gamma']) === '3 agents will start above the first step: 2 on First tool · Second model; 1 on Second tool · Third model')
  let raisedPosts = 0, finishRaised
  const serverWarning = '1 agent will start on first-tool · second-model, and 1 agent will start on second-tool · third-model.'
  answer = async () => {
    raisedPosts++
    if (raisedPosts === 1) return { ok: false, status: 409, json: async () => ({ error: 'Starting these agents above the first step needs your confirmation. Nothing was created.', confirmation: true, token: 'one-use-token', batch: raisedBatch, words: serverWarning }) }
    return new Promise(resolve => { finishRaised = () => resolve({ ok: true, json: async () => ({ id: 'T-raised', status: 'in_progress' }) }) })
  }
  calls.length = 0; buttonBy(raised, 'Start 2 attempts').props.onClick(); buttonBy(raised, 'Start 2 attempts').props.onClick()
  check('T-297 the unapproved request is sent before any confirmation', calls.length === 1 && confirmations.length === 0 && JSON.parse(calls[0].options.body).bulkApproval === undefined, JSON.stringify({ confirmations, calls }))
  await settle()
  check('T-297 one bulk action shows the server words exactly once even with two raised agents and a double press', raisedPosts === 2 && confirmations.length === 1 && confirmations[0] === serverWarning && confirmations[0] !== expectedWarning, JSON.stringify(confirmations))
  raised = renderRaised(raisedProps)
  check('T-297 Start stays disabled during the approval retry', buttonBy(raised, 'Starting…')?.props.disabled === true, buttons(raised).map(text).join(' | '))
  buttonBy(raised, 'Starting…').props.onClick(); await settle()
  check('T-297 a press during the second phase sends no third request', raisedPosts === 2 && confirmations.length === 1, JSON.stringify({ raisedPosts, confirmations, calls }))
  finishRaised(); await settle()
  const raisedCalls = calls.filter(call => call.options?.method === 'POST' && /\/crew\/api\/tasks\?/.test(call.url))
  const firstRaisedBody = raisedCalls.length ? JSON.parse(raisedCalls[0].options.body) : {}, secondRaisedBody = raisedCalls.length > 1 ? JSON.parse(raisedCalls[1].options.body) : {}
  const { bulkApproval: raisedApproval, ...retriedRaisedBody } = secondRaisedBody
  check('T-293 an accepted warning retries the matching 409 once with only bulkApproval added', raisedCalls.length === 2 && raisedApproval === 'one-use-token' && same(firstRaisedBody, retriedRaisedBody) && firstRaisedBody.bulkApproval === undefined, JSON.stringify(raisedCalls))
  check('T-293 the approval retry creates and opens only one batch', raisedPosts === 2 && same(raisedWent, [{ tab: 'tasks', task: 'T-raised' }]), JSON.stringify({ raisedPosts, raisedWent, calls }))
  answer = async () => ({ ok: true, json: async () => ({ saved: true }) })

  const warnedForm = (go = () => {}) => {
    const render = mount(page.NewTask), props = { state: taskState(raisedTeam), go, presetFor: 'P-own' }
    let tree = render(props); setTitle(tree); tree = render(props); several(tree); tree = render(props); tick(tree, 'Alpha'); tree = render(props); tick(tree, 'Beta'); tree = render(props)
    return { render, props, tree }
  }
  const staleWent = [], staleForm = warnedForm(to => staleWent.push(to))
  let stalePosts = 0
  answer = async () => {
    stalePosts++
    if (stalePosts === 1) return { ok: false, status: 409, json: async () => ({ error: 'Confirmation is needed.', confirmation: true, token: 'stale-token', batch: raisedBatch, words: 'Two agents need confirmation.' }) }
    return { ok: false, status: 409, json: async () => ({ error: 'This approval is stale or the batch changed. Nothing was created.', confirmation: true, token: 'new-token', batch: raisedBatch, words: 'Two agents need confirmation.' }) }
  }
  confirmations.length = 0; calls.length = 0; buttonBy(staleForm.tree, 'Start 2 attempts').props.onClick(); await settle()
  const staleAfter = staleForm.render(staleForm.props), staleCalls = calls.filter(call => call.options?.method === 'POST' && /\/crew\/api\/tasks\?/.test(call.url))
  check('T-293 a stale or changed retry refusal stops after two requests and one prompt', staleCalls.length === 2 && confirmations.length === 1 && JSON.parse(staleCalls[1].options.body).bulkApproval === 'stale-token' && staleWent.length === 0, JSON.stringify({ confirmations, staleCalls, staleWent }))
  check('T-293 the second refusal shows the plain server error through the existing action error', all(staleAfter).some(node => node.props?.className === 'crew-error' && text(node) === 'This approval is stale or the batch changed. Nothing was created.'), text(staleAfter))

  const changedWent = [], changedForm = warnedForm(to => changedWent.push(to))
  let changedPosts = 0
  answer = async () => {
    changedPosts++
    if (changedPosts === 1) return { ok: false, status: 409, json: async () => ({ error: 'Confirmation is needed.', confirmation: true, token: 'changed-batch-token', batch: 'batch-before', words: 'Two agents need confirmation.' }) }
    return { ok: false, status: 409, json: async () => ({ error: 'The batch changed. Nothing was created.', confirmation: true, token: 'replacement-token', batch: 'batch-after', words: 'Two different agents need confirmation.' }) }
  }
  confirmations.length = 0; calls.length = 0; buttonBy(changedForm.tree, 'Start 2 attempts').props.onClick(); await settle()
  const changedAfter = changedForm.render(changedForm.props), changedCalls = calls.filter(call => call.options?.method === 'POST' && /\/crew\/api\/tasks\?/.test(call.url))
  check('T-293 a changed-batch refusal on the retry stops after two requests and one prompt', changedCalls.length === 2 && confirmations.length === 1 && JSON.parse(changedCalls[1].options.body).bulkApproval === 'changed-batch-token' && changedWent.length === 0, JSON.stringify({ confirmations, changedCalls, changedWent }))
  check('T-293 the changed-batch server error is shown without a third request', changedPosts === 2 && all(changedAfter).some(node => node.props?.className === 'crew-error' && text(node) === 'The batch changed. Nothing was created.'), text(changedAfter))

  const ordinaryForm = warnedForm()
  answer = async () => ({ ok: false, status: 500, json: async () => ({ error: 'The task could not be created.' }) })
  confirmations.length = 0; calls.length = 0; buttonBy(ordinaryForm.tree, 'Start 2 attempts').props.onClick(); await settle()
  const ordinaryAfter = ordinaryForm.render(ordinaryForm.props)
  check('T-297 an ordinary error is displayed without a prompt or retry', calls.length === 1 && confirmations.length === 0 && all(ordinaryAfter).some(node => node.props?.className === 'crew-error' && text(node) === 'The task could not be created.'), JSON.stringify({ confirmations, calls, words: text(ordinaryAfter) }))
  const validConfirmation = { confirmation: true, token: 'documented-token', batch: raisedBatch, words: 'The documented server warning.' }
  const incompleteConfirmations = [
    ['a different status', 400, validConfirmation],
    ['confirmation not true', 409, { ...validConfirmation, confirmation: false }],
    ['an empty token', 409, { ...validConfirmation, token: '' }],
    ['no batch', 409, { confirmation: true, token: 'documented-token', words: 'The documented server warning.' }],
    ['empty words', 409, { ...validConfirmation, words: '' }],
  ]
  for (const [label, status, details] of incompleteConfirmations) {
    const refusal = `Server refusal: ${label}.`
    answer = async () => ({ ok: false, status, json: async () => ({ error: refusal, ...details }) })
    confirmations.length = 0; calls.length = 0; buttonBy(ordinaryForm.tree, 'Start 2 attempts').props.onClick(); await settle()
    const after = ordinaryForm.render(ordinaryForm.props)
    check(`T-297 ${label} cannot trigger confirmation or a retry`, calls.length === 1 && confirmations.length === 0 && all(after).some(node => node.props?.className === 'crew-error' && text(node) === refusal), JSON.stringify({ confirmations, calls, words: text(after) }))
  }
  answer = async () => ({ ok: true, json: async () => ({ saved: true }) })

  confirmations.length = 0; globalThis.window.confirm = words => { confirmations.push(words); return false }
  const hardTeam = [{ ...agent, startStep: 0, maxStep: 2 }, { ...other, startStep: 0, maxStep: 2 }, { ...other, name: 'Gamma', startStep: 0, maxStep: 2 }]
  const hardWent = []
  const renderHard = mount(page.NewTask), hardProps = { state: taskState(hardTeam), go: to => hardWent.push(to), presetFor: 'P-own' }
  let hard = renderHard(hardProps); setTitle(hard); hard = renderHard(hardProps); several(hard); hard = renderHard(hardProps); tick(hard, 'Alpha'); hard = renderHard(hardProps); tick(hard, 'Beta'); hard = renderHard(hardProps)
  const hardBox = all(hard).find(node => node.type === 'label' && text(node).includes('This is a hard one'))?.children.find(node => node?.type === 'input' && node.props.type === 'checkbox')
  hardBox.props.onChange({ target: { checked: true } }); hard = renderHard(hardProps)
  const hardWarning = 'The server says these two top-step agents need approval.'
  let hardPosts = 0
  answer = async () => {
    hardPosts++
    const count = hardPosts === 1 ? 2 : 3
    return { ok: false, status: 409, json: async () => ({ error: 'Confirmation is needed. Nothing was created.', confirmation: true, token: `hard-token-${count}`, batch: `hard-batch-${count}`, words: hardPosts === 1 ? hardWarning : 'The server now says three top-step agents need approval.' }) }
  }
  calls.length = 0; buttonBy(hard, 'Start 2 attempts').props.onClick(); await settle()
  const hardAfter = renderHard(hardProps), hardFirstBody = calls.length === 1 ? JSON.parse(calls[0].options.body) : {}
  check('T-297 Cancel after the first 409 sends one unapproved request and no approved retry', hardPosts === 1 && calls.length === 1 && hardFirstBody.bulkApproval === undefined && hardFirstBody.hard === true && confirmations.length === 1 && confirmations[0] === hardWarning, JSON.stringify({ confirmations, calls }))
  check('T-297 Cancel creates and opens nothing and leaves no technical error', hardWent.length === 0 && !all(hardAfter).some(node => node.props?.className === 'crew-error'), `${JSON.stringify(hardWent)} ${text(hardAfter)}`)
  tick(hard, 'Gamma'); hard = renderHard(hardProps)
  buttonBy(hard, 'Start 3 attempts').props.onClick(); await settle()
  check('T-297 a changed batch after Cancel gets a fresh server prompt and still sends no approval', hardPosts === 2 && calls.length === 2 && confirmations.length === 2 && confirmations[1] === 'The server now says three top-step agents need approval.' && calls.every(call => JSON.parse(call.options.body).bulkApproval === undefined) && hardWent.length === 0, JSON.stringify({ confirmations, calls, hardWent }))

  const legacyOnlyTeam = [{ ...agent, startStep: 0, maxStep: 0 }, { ...other, startStep: 0, maxStep: 0 }]
  const legacySingle = mount(page.NewTask)({ state: taskState(legacyOnlyTeam), go: () => {}, preset: 'Alpha' })
  const renderLegacyBatch = mount(page.NewTask), legacyBatchProps = { state: taskState(legacyOnlyTeam), go: () => {}, presetFor: 'P-own' }
  let legacyBatch = renderLegacyBatch(legacyBatchProps); several(legacyBatch); legacyBatch = renderLegacyBatch(legacyBatchProps); tick(legacyBatch, 'Alpha'); legacyBatch = renderLegacyBatch(legacyBatchProps); tick(legacyBatch, 'Beta'); legacyBatch = renderLegacyBatch(legacyBatchProps)
  check('T-293 legacy steps alone never enable a hard single task or batch', !text(legacySingle).includes('This is a hard one') && !text(legacyBatch).includes('This is a hard one'), `${text(legacySingle)} ${text(legacyBatch)}`)

  const zeroTeam = [{ ...agent, startStep: 0, maxStep: 2 }, { ...other, startStep: 0, maxStep: 2 }]
  check('T-279 no warning is needed when every effective start is zero', page.escalationStartWarning(taskState(zeroTeam), ['Alpha', 'Beta']) === '' && page.escalationStartWarning(taskState(zeroTeam), ['Alpha', 'Beta'], false) === '')
  check('T-279 no ladder never produces a warning', page.escalationStartWarning({ team: raisedTeam }, ['Alpha', 'Beta']) === '')
  const zeroWent = []
  const renderZero = mount(page.NewTask), zeroProps = { state: taskState(zeroTeam), go: to => zeroWent.push(to), presetFor: 'P-own' }
  let zero = renderZero(zeroProps); setTitle(zero); zero = renderZero(zeroProps); several(zero); zero = renderZero(zeroProps); tick(zero, 'Alpha'); zero = renderZero(zeroProps); tick(zero, 'Beta'); zero = renderZero(zeroProps)
  answer = async () => ({ ok: true, json: async () => ({ id: 'T-zero', status: 'in_progress' }) })
  confirmations.length = 0; calls.length = 0; buttonBy(zero, 'Start 2 attempts').props.onClick(); await settle()
  check('T-297 a successful first request for an unraised batch needs no prompt and opens its task once', confirmations.length === 0 && calls.filter(call => call.options?.method === 'POST').length === 1 && same(zeroWent, [{ tab: 'tasks', task: 'T-zero' }]), JSON.stringify({ confirmations, calls, zeroWent }))

  const renderSingle = mount(page.NewTask), singleProps = { state: taskState(raisedTeam), go: () => {}, preset: 'Alpha' }
  let single = renderSingle(singleProps); setTitle(single); single = renderSingle(singleProps)
  confirmations.length = 0; calls.length = 0; buttonBy(single, 'Create task').props.onClick(); await settle()
  check('T-297 ordinary single-task starts never show the bulk warning', confirmations.length === 0 && calls.filter(call => call.options?.method === 'POST').length === 1 && JSON.parse(calls.find(call => call.options?.method === 'POST').options.body).assignee === 'Alpha', JSON.stringify({ confirmations, calls }))
  const singleRefusalWent = []
  const renderSingleRefusal = mount(page.NewTask), singleRefusalProps = { state: taskState(raisedTeam), go: to => singleRefusalWent.push(to), preset: 'Alpha' }
  let singleRefusal = renderSingleRefusal(singleRefusalProps); setTitle(singleRefusal); singleRefusal = renderSingleRefusal(singleRefusalProps)
  answer = async () => ({ ok: false, status: 409, json: async () => ({ error: 'This single task was not created.', confirmation: true, token: 'not-for-a-single-task', batch: raisedBatch, words: 'This must not become a bulk prompt.' }) })
  confirmations.length = 0; calls.length = 0; buttonBy(singleRefusal, 'Create task').props.onClick(); await settle()
  singleRefusal = renderSingleRefusal(singleRefusalProps)
  check('T-297 a single task never enters confirmation even for a qualifying 409', calls.length === 1 && confirmations.length === 0 && singleRefusalWent.length === 0 && all(singleRefusal).some(node => node.props?.className === 'crew-error' && text(node) === 'This single task was not created.'), JSON.stringify({ confirmations, calls, singleRefusalWent, words: text(singleRefusal) }))
  answer = async () => ({ ok: true, json: async () => ({ saved: true }) })

  // ---- T-285: adjacent ladder moves and one shared-ladder warning for Builder first tasks.
  const renderReorder = mount(page.EscalationSettings), reorderProps = { state: base, refresh: () => {} }
  let reorder = renderReorder(reorderProps)
  const earlier = buttons(reorder).filter(node => text(node) === 'Move earlier'), later = buttons(reorder).filter(node => text(node) === 'Move later')
  check('T-285 ladder move controls are disabled only at the shared ladder ends', earlier.length === 5 && later.length === 5 && earlier[0].props.disabled === true && later[2].props.disabled === true && earlier[1].props.disabled === false && later[1].props.disabled === false, JSON.stringify({ earlier: earlier.map(node => node.props.disabled), later: later.map(node => node.props.disabled) }))
  earlier[1].props.onClick()
  reorder = renderReorder(reorderProps)
  const reordered = [ladder[1], ladder[0], ladder[2]]
  check('T-285 moving a step earlier swaps whole choices without losing either', selects(reorder)[1]?.props.value === 'second-model' && selects(reorder)[3]?.props.value === 'first-model', JSON.stringify(selects(reorder).slice(0, 4).map(node => node.props.value)))
  buttons(reorder).filter(node => text(node) === 'Move later')[0].props.onClick()
  reorder = renderReorder(reorderProps)
  check('T-285 moving a step later swaps the adjacent choices back', selects(reorder)[1]?.props.value === 'first-model' && selects(reorder)[3]?.props.value === 'second-model', JSON.stringify(selects(reorder).slice(0, 4).map(node => node.props.value)))
  buttons(reorder).filter(node => text(node) === 'Move earlier')[1].props.onClick()
  reorder = renderReorder(reorderProps)
  calls.length = 0
  buttonBy(reorder, 'Save shared ladder').props.onClick(); await settle()
  check('T-285 saving after a move sends the reordered shared ladder', calls.length === 1 && same(JSON.parse(calls[0].options.body), { scope: 'hive', ladder: reordered }), JSON.stringify(calls))

  const planned = [
    { name: 'Alpha', role: 'Builds', runsOn: 'first-tool', model: 'second-model', startStep: 1, maxStep: 2 },
    { name: 'Beta', role: 'Checks', runsOn: 'second-tool', model: 'third-model', startStep: 2, maxStep: 2 },
  ]
  const mixedPlan = {
    name: 'Planned team', agents: planned,
    firstTasks: [
      { title: 'One', assignee: 'Alpha' }, { title: 'Two', assignee: 'Alpha' }, { title: 'Three', assignee: 'Beta' },
      { title: 'Unassigned' }, { title: 'Unknown', assignee: 'Nobody' },
    ],
  }
  const builderPropsFor = (plan, hive = ladder) => ({
    state: {
      ...base,
      team: [{ name: 'Current agent', cli: 'first-tool', startStep: 2, maxStep: 2 }],
      escalation: { hive, override: [ladder[0]], cap: 0, effective: [ladder[0]] },
      builder: { messages: [], busy: false, plan },
    },
    refresh: () => {}, change: () => {},
  })
  const expectedMixed = '2 agents will start above the first step: 1 on First tool · Second model; 1 on Second tool · Third model'
  check('T-285 Builder warning uses only the shared ladder and counts duplicate task assignments once', page.builderStartWarning(builderPropsFor(mixedPlan).state, mixedPlan) === expectedMixed, page.builderStartWarning(builderPropsFor(mixedPlan).state, mixedPlan))
  const sameChoicePlan = { ...mixedPlan, agents: planned.map(agent => ({ ...agent, startStep: 1 })) }
  check('T-285 Builder same-choice warning exactly matches New task wording', page.builderStartWarning(builderPropsFor(sameChoicePlan).state, sameChoicePlan) === '2 agents will start on First tool · Second model')
  const boundedPlan = { ...mixedPlan, agents: planned.map(agent => ({ ...agent, startStep: 99, maxStep: 99 })) }
  check('T-285 Builder plan bounds use the shared ladder rather than the collective cap', page.builderStartWarning(builderPropsFor(boundedPlan).state, boundedPlan) === '2 agents will start on Second tool · Third model')
  const oneAffected = { ...mixedPlan, firstTasks: [{ title: 'Only one', assignee: 'Alpha' }] }
  const zeroPlan = { ...mixedPlan, agents: planned.map(agent => ({ ...agent, startStep: 0, maxStep: 2 })) }
  check('T-285 Builder warning helper covers all no-warning conditions', page.builderStartWarning(builderPropsFor(oneAffected).state, oneAffected) === '' && page.builderStartWarning(builderPropsFor(mixedPlan, []).state, mixedPlan) === '' && page.builderStartWarning(builderPropsFor(zeroPlan).state, zeroPlan) === '')

  answer = async () => ({ ok: true, json: async () => ({ created: true }) })
  const builderPosts = () => calls.filter(call => call.options?.method === 'POST' && /\/crew\/api\/builder\/create\?/.test(call.url))
  confirmations.length = 0; globalThis.window.confirm = words => { confirmations.push(words); return true }
  let createProps = builderPropsFor(mixedPlan)
  const renderCreate = mount(page.BuilderTab)
  let createTree = renderCreate(createProps)
  const startChoice = tree => all(tree).find(node => node.type === 'input' && node.props.type === 'checkbox')
  startChoice(createTree).props.onChange({ target: { checked: true } }); createTree = renderCreate(createProps)
  calls.length = 0
  buttonBy(createTree, 'Create this collective').props.onClick(); buttonBy(createTree, 'Create this collective').props.onClick(); await settle()
  check('T-285 one Builder action asks once and a rapid double press creates once', confirmations.length === 1 && confirmations[0] === expectedMixed && builderPosts().length === 1, JSON.stringify({ confirmations, calls }))
  check('T-285 accepted Builder creation keeps the T-168 startTasks request', JSON.parse(builderPosts()[0].options.body).startTasks === true, JSON.stringify(builderPosts()))

  createTree = renderCreate(createProps); buttonBy(createTree, 'Create this collective').props.onClick(); await settle()
  check('T-285 approval is not cached across Create clicks', confirmations.length === 2 && builderPosts().length === 2, JSON.stringify({ confirmations, calls: builderPosts() }))
  startChoice(createTree).props.onChange({ target: { checked: false } }); createTree = renderCreate(createProps)
  buttonBy(createTree, 'Create this collective').props.onClick(); await settle()
  check('T-285 changing startTasks off needs no warning and still creates once', confirmations.length === 2 && builderPosts().length === 3 && JSON.parse(builderPosts().at(-1).options.body).startTasks === false, JSON.stringify({ confirmations, calls: builderPosts() }))
  startChoice(createTree).props.onChange({ target: { checked: true } }); createTree = renderCreate(createProps)
  buttonBy(createTree, 'Create this collective').props.onClick(); await settle()
  check('T-285 changing startTasks back on requires fresh confirmation', confirmations.length === 3 && builderPosts().length === 4, JSON.stringify({ confirmations, calls: builderPosts() }))
  createTree = renderCreate(createProps)
  const changedPlan = { ...mixedPlan, name: 'A changed plan' }
  createProps = builderPropsFor(changedPlan)
  createTree = renderCreate(createProps)
  buttonBy(createTree, 'Create this collective').props.onClick(); await settle()
  check('T-285 a changed plan requires fresh confirmation', confirmations.length === 4 && builderPosts().length === 5, JSON.stringify({ confirmations, calls: builderPosts() }))

  confirmations.length = 0; globalThis.window.confirm = words => { confirmations.push(words); return false }
  const cancelProps = builderPropsFor(mixedPlan), renderCancel = mount(page.BuilderTab)
  let cancelTree = renderCancel(cancelProps)
  startChoice(cancelTree).props.onChange({ target: { checked: true } }); cancelTree = renderCancel(cancelProps)
  calls.length = 0
  buttonBy(cancelTree, 'Create this collective').props.onClick(); await settle()
  check('T-285 cancelling the Builder warning sends no create request', confirmations.length === 1 && builderPosts().length === 0, JSON.stringify({ confirmations, calls }))

  globalThis.window.confirm = words => { confirmations.push(words); return true }
  for (const [name, plan, hive, start] of [
    ['startTasks off', mixedPlan, ladder, false],
    ['fewer than two affected agents', oneAffected, ladder, true],
    ['no shared ladder', mixedPlan, [], true],
    ['all starts at zero', zeroPlan, ladder, true],
  ]) {
    const props = builderPropsFor(plan, hive), render = mount(page.BuilderTab)
    let tree = render(props)
    if (start) { startChoice(tree).props.onChange({ target: { checked: true } }); tree = render(props) }
    calls.length = 0; confirmations.length = 0
    buttonBy(tree, 'Create this collective').props.onClick(); await settle()
    check(`T-285 Builder has no warning with ${name}`, confirmations.length === 0 && builderPosts().length === 1, JSON.stringify({ confirmations, calls }))
  }

  let finishCreate
  answer = () => new Promise(resolve => { finishCreate = () => resolve({ ok: true, json: async () => ({ created: true }) }) })
  const pendingProps = builderPropsFor(mixedPlan), renderPending = mount(page.BuilderTab)
  let pendingTree = renderPending(pendingProps)
  startChoice(pendingTree).props.onChange({ target: { checked: true } }); pendingTree = renderPending(pendingProps)
  calls.length = 0; confirmations.length = 0
  buttonBy(pendingTree, 'Create this collective').props.onClick(); buttonBy(pendingTree, 'Create this collective').props.onClick()
  pendingTree = renderPending(pendingProps)
  check('T-285 an in-flight Builder create disables the button and duplicates neither confirmation nor request', buttonBy(pendingTree, 'Create this collective').props.disabled === true && confirmations.length === 1 && builderPosts().length === 1, JSON.stringify({ confirmations, calls }))
  finishCreate(); await settle()
  answer = async () => ({ ok: true, json: async () => ({ saved: true }) })
}

// ==== T-289: the owner approves a suggested model move on the task itself. ====
{
  let page, active, effects = [], currentTask
  const calls = []
  const ok = (value = {}) => ({ ok: true, json: async () => value })
  let postReply = async () => ok({ moved: true })
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options })
    if (/\/crew\/api\/tasks\/T-289\?/.test(url)) return ok(currentTask)
    if (/\/crew\/api\/tasks\/T-289\/escalation\?/.test(url)) return postReply()
    return ok({})
  }
  globalThis.window.__ModuleLoader__ = { load: ({ factory }) => { page = factory(() => ({ Fragment: 'fragment',
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat() }),
    useState: start => { const at = active.at++, hooks = active.hooks; if (!(at in hooks)) hooks[at] = typeof start === 'function' ? start() : start; return [hooks[at], value => { hooks[at] = typeof value === 'function' ? value(hooks[at]) : value }] },
    useRef: start => { const at = active.at++; if (!(at in active.hooks)) active.hooks[at] = { current: start }; return active.hooks[at] },
    useEffect: fn => { effects.push(fn) }, useMemo: make => make() })) } }
  new Function(readFileSync(fileURLToPath(new URL('../lib/client.js', import.meta.url)), 'utf8'))()
  const all = (node, out = []) => { if (node && typeof node === 'object') { out.push(node); for (const child of node.children ?? []) all(child, out) } return out }
  const text = node => typeof node === 'string' || typeof node === 'number' ? String(node) : node && typeof node === 'object' ? (node.children ?? []).map(text).join('') : ''
  const buttons = tree => all(tree).filter(node => node.type === 'button')
  const buttonBy = (tree, words) => buttons(tree).find(node => text(node) === words)
  const cards = tree => all(tree).filter(node => node.props['data-escalation-proposal'] === 'true')
  const mount = Component => { const hooks = []; return props => { active = { hooks, at: 0 }; effects = []; return Component(props) } }
  const runEffects = () => { const waiting = effects; effects = []; return waiting.map(fn => fn()).filter(cleanup => typeof cleanup === 'function') }
  const settle = () => new Promise(resolve => setTimeout(resolve, 10))
  const posts = () => calls.filter(call => call.options?.method === 'POST' && /\/crew\/api\/tasks\/T-289\/escalation\?/.test(call.url))
  const gets = () => calls.filter(call => call.options?.method === 'GET' && /\/crew\/api\/tasks\/T-289\?/.test(call.url))
  page.setPrefs({ mode: 'full' })

  const reason = 'The first choice could not finish the JSON repair after two tries.'
  const proposal = { member: 'Builder', reason, from: 0, to: 1, fromStep: { cli: 'first-tool', model: 'first-model' }, toStep: { cli: 'first-tool', model: 'second-model' } }
  const proposalTask = { id: 'T-289', title: 'Repair the file', status: 'blocked', assignee: 'Builder', createdBy: 'you', createdAt: '2026-12-09T12:00:00.000Z', thread: [], subtasks: [], escalationProposal: proposal }
  const detailState = {
    company: 'main', tasks: [proposalTask], approvals: [], statuses: ['todo', 'in_progress', 'in_review', 'blocked', 'done', 'cancelled'],
    team: [{ name: 'Builder', cli: 'first-tool' }], projects: [], goals: [], now: '2026-12-09T12:05:00.000Z',
    runners: [{ id: 'first-tool', label: 'First tool' }],
    modelBook: { models: [{ cli: 'first-tool', model: 'first-model', label: 'First model' }, { cli: 'first-tool', model: 'second-model', label: 'Second model' }] },
    escalation: { hive: [], override: null, cap: null, effective: [{ cli: 'first-tool', model: 'first-model' }, { cli: 'first-tool', model: 'second-model' }] },
  }
  const open = async task => {
    currentTask = task
    const render = mount(page.TaskDetail), gone = [], props = { id: task.id, state: detailState, go: to => gone.push(to), whole: false }
    render(props)
    const cleanups = runEffects()
    await settle()
    const tree = render(props)
    effects = []
    cleanups.forEach(cleanup => cleanup())
    return { render, props, gone, tree }
  }

  const ordinary = { ...proposalTask, escalationProposal: undefined }
  const noProposal = await open(ordinary)
  check('T-289 no proposal renders no owner approval card', cards(noProposal.tree).length === 0 && !buttonBy(noProposal.tree, 'Move on the next run'), text(noProposal.tree))

  const approved = await open(proposalTask), card = cards(approved.tree)[0]
  const approvedMoveWords = `Move Builder from Step 1: First tool · First model to Step 2: First tool · Second model because ${reason}`
  check('T-289 the proposal uses the one approved sentence with the member, dynamic choices and verbatim reason', cards(approved.tree).length === 1 && all(card).some(node => node.type === 'h3' && text(node) === 'Suggested model move') && all(card).some(node => node.type === 'p' && text(node) === approvedMoveWords) && !all(card).some(node => node.type === 'p' && text(node) === reason), text(card))
  check('T-291 numeric Board indexes choose both effective steps instead of indexing with step objects', text(card).includes('Step 1: First tool · First model') && text(card).includes('Step 2: First tool · Second model') && !text(card).includes('Step NaN') && !text(card).includes('not chosen'), text(card))
  check('T-289 the nothing-changed, next-run and cost explanation is exact', all(card).some(node => node.type === 'p' && text(node) === 'Nothing has changed yet. If you choose this move, it will happen on the next run and may cost more.'), text(card))
  const bareReason = 'The first choice needs more context'
  const bareReasonTree = (await open({ ...proposalTask, escalationProposal: { ...proposal, reason: bareReason } })).tree
  const bareReasonWords = `Move Builder from Step 1: First tool · First model to Step 2: First tool · Second model because ${bareReason}.`
  check('T-289 a reason without punctuation gets one full stop', all(bareReasonTree).some(node => node.type === 'p' && text(node) === bareReasonWords), text(bareReasonTree))
  check('T-289 the card offers exactly one Move on the next run button', buttons(card).length === 1 && buttons(card).filter(node => text(node) === 'Move on the next run').length === 1, JSON.stringify(buttons(card).map(text)))

  let finishMove
  postReply = () => new Promise(resolve => { finishMove = () => resolve(ok({ moved: true })) })
  calls.length = 0
  const move = buttonBy(approved.tree, 'Move on the next run')
  move.props.onClick(); move.props.onClick()
  const waitingTree = approved.render(approved.props)
  effects = []
  check('T-289 one press sends one bodyless POST and an in-flight duplicate is prevented', posts().length === 1 && posts()[0].options.body === undefined && buttonBy(waitingTree, 'Move on the next run')?.props.disabled === true, JSON.stringify(posts()))
  currentTask = ordinary
  finishMove(); await settle()
  check('T-289 success reopens the same task', JSON.stringify(approved.gone) === JSON.stringify([{ tab: 'tasks', task: 'T-289' }]), JSON.stringify(approved.gone))
  approved.render(approved.props)
  const refreshedCleanups = runEffects()
  await settle()
  refreshedCleanups.forEach(cleanup => cleanup())
  const refreshedTree = approved.render(approved.props)
  effects = []
  check('T-289 success refreshes TaskDetail through its own bump and shows the refreshed task', gets().length === 1 && cards(refreshedTree).length === 0, JSON.stringify(calls.map(call => `${call.options?.method} ${call.url}`)))

  const running = await open({ ...proposalTask, running: 'w-current' })
  calls.length = 0
  const runningMove = buttonBy(running.tree, 'Move on the next run')
  runningMove.props.onClick()
  check('T-289 running work cannot be moved and the current run must stop first', runningMove.props.disabled === true && all(cards(running.tree)[0]).some(node => node.type === 'p' && text(node) === 'Stop the current run first. Then you can choose this move for the next run.') && posts().length === 0, text(running.tree))

  postReply = async () => ({ ok: false, status: 409, json: async () => ({ error: 'The move could not be saved. Try again.' }) })
  const failed = await open(proposalTask)
  calls.length = 0
  buttonBy(failed.tree, 'Move on the next run').props.onClick()
  await settle()
  const failedTree = failed.render(failed.props)
  effects = []
  check('T-289 failure keeps the proposal and shows the existing plain error without navigating', cards(failedTree).length === 1 && Boolean(buttonBy(failedTree, 'Move on the next run')) && all(failedTree).some(node => node.type === 'p' && node.props.className === 'crew-error' && text(node) === 'The move could not be saved. Try again.') && failed.gone.length === 0 && gets().length === 0, text(failedTree))
}

{
  // Team map: boss-held (withBoss) or owner set-aside blocked tasks show amber "on hold: waiting" instead of red "stuck: needs a look"
  const src = readFileSync(fileURLToPath(new URL('../lib/client.js', import.meta.url)), 'utf8')
  check('Team map styles define amber hold outline, core and text', src.includes(".crew-live .agent[data-s='hold'] .disc { stroke: var(--warn);") && src.includes(".crew-live .agent[data-s='hold'] .core { fill: var(--warn); }") && src.includes(".crew-live .agent[data-s='hold'] text.sub { fill: var(--warn); }"))
  check('Team map classifies boss-held and set-aside blocked tasks as hold, keeping stuck for owner-facing blocks only', src.includes("!task.withBoss && !task.setAside") && src.includes("(task.withBoss || task.setAside)") && src.includes("holdNames.has(agent.name) ? 'hold'") && src.includes("stateOf(agent) === 'hold' ? 'on hold: waiting'"))
}

// ==== T-4: the Team map and the lists are worked out again only when what they are made from changed. ====
{
  let page, active, layouts = 0, effects = []
  globalThis.window.__ModuleLoader__ = { load: ({ factory }) => { page = factory(() => ({ Fragment: 'fragment',
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat() }),
    useState: start => { const { hooks } = active, at = active.at++; if (!(at in hooks)) hooks[at] = typeof start === 'function' ? start() : start; return [hooks[at], value => { hooks[at] = typeof value === 'function' ? value(hooks[at]) : value }] },
    useRef: start => { const { hooks } = active, at = active.at++; return hooks[at] ??= { current: start } },
    useEffect: fn => { effects.push(fn) },
    // as React does it: made again only when one of the things it depends on is another one
    useMemo: (make, deps) => { const { hooks } = active, at = active.at++, old = hooks[at]; if (old && deps.every((dep, index) => Object.is(dep, old.deps[index]))) return old.value; const value = make(); if (value?.ringRadii) layouts++; hooks[at] = { deps, value }; return value } })) } }
  new Function(readFileSync(fileURLToPath(new URL('../lib/client.js', import.meta.url)), 'utf8')
    .replace('OrgTab, TasksTab, LiveTab, screenName', 'OrgTab, TasksTab, RunsTab, LiveTab, screenName'))()
  page.setPrefs({ mode: 'full', layout: '', hints: { setup: false } })
  const all = (node, out = []) => { if (node && typeof node === 'object') { out.push(node); for (const child of node.children ?? []) all(child, out) } return out }
  const text = node => typeof node === 'string' || typeof node === 'number' ? String(node) : node && typeof node === 'object' ? (node.children ?? []).map(text).join('') : ''
  const mount = Component => { const hooks = []; return props => { active = { hooks, at: 0 }; return Component(props) } }

  const agent = (name, reportsTo, more = {}) => ({ name, reportsTo, role: 'works', cli: 'dsh', running: [], paused: false, ...more })
  const team = [agent('Top'), agent('Lead', 'Top'), agent('Hand', 'Lead'), agent('Other', 'Top')]
  const stateWith = (agents, more = {}) => structuredClone({ company: 'main', companies: [{ id: 'main', name: 'Main' }], agents, team: agents, tasks: [], workers: [], approvals: [], sessions: [], goals: [], projects: [], routines: [], runners: [], dsh: { models: [] }, now: '2026-12-07T15:00:00.000Z', ...more })
  const squares = tree => all(tree).filter(node => node.type === 'g' && node.props.className === 'agent')
  const seats = tree => squares(tree).map(node => node.props.transform).join()
  const map = mount(page.LiveTab), draw = (agents, more) => map({ state: stateWith(agents, more), go: () => {} })

  const first = draw(team), firstSeats = seats(first)
  check('T-4 map: the first look works out where everyone sits', layouts === 1 && squares(first).length === 4, String(layouts))
  // another look: new objects throughout, a run started, someone paused, someone stuck; nobody came, went or moved
  const run = { id: 'w1', name: 'w1', member: 'Hand', status: 'running', startedAt: '2026-12-07T14:59:00.000Z', parent: { kind: 'board', id: 'board' }, root: 'board' }
  const later = draw([team[0], agent('Lead', 'Top', { paused: true, openTasks: 4 }), agent('Hand', 'Lead', { running: [run] }), team[3]], { workers: [run], now: '2026-12-07T15:00:02.000Z', tasks: [{ id: 'T-1', title: 'x', status: 'blocked', assignee: 'Other' }] })
  check('T-4 map: a look that leaves the team as it was works nothing out again', layouts === 1 && seats(later) === firstSeats, String(layouts))
  const showing = tree => Object.fromEntries(squares(tree).map(node => [text(all(node).find(part => part.type === 'title')).split(' · ')[0], node.props['data-s']]))
  check('T-4 map: what each agent is doing is still shown as it is now', JSON.stringify(showing(later)) === JSON.stringify({ Top: 'idle', Lead: 'paused', Hand: 'running', Other: 'stuck' }) && all(later).filter(node => node.type === 'line' && node.props.className === 'link on').length === 1, JSON.stringify(showing(later)))
  const joined = draw([...team, agent('New', 'Lead')])
  check('T-4 map: someone who joins gets a place', layouts === 2 && squares(joined).length === 5 && seats(joined) !== firstSeats, String(layouts))
  const left = draw(team)
  check('T-4 map: someone who leaves is gone', layouts === 3 && seats(left) === firstSeats, String(layouts))
  const moved = draw([team[0], team[1], agent('Hand', 'Other'), team[3]])
  check('T-4 map: someone with another boss is moved', layouts === 4 && seats(moved) !== firstSeats, String(layouts))
  draw(team); layouts = 0
  all(draw(team)).find(node => node.props.className === 'fold').props.onClick({ stopPropagation() {} })
  const folded = draw(team)
  check('T-4 map: a folded branch closes, once', layouts === 1 && squares(folded).length === 3 && text(folded).includes('+1'), `${layouts} ${squares(folded).length}`)
  draw(team); check('T-4 map: and stays closed without being worked out again', layouts === 1)
  // the 34-agent spacing, and a team that reports in a circle
  const wide = page.mapLayout([{ name: 'Top', index: 0 }, ...Array.from({ length: 33 }, (_, at) => ({ name: `A${at}`, reportsTo: 'Top', index: at + 1 }))], {})
  const gaps = wide.nodes.slice(1).map((node, at, ring) => Math.hypot(node.x - ring[(at + 1) % 33].x, node.y - ring[(at + 1) % 33].y))
  check('T-4 map: 34 agents keep their room on the ring', wide.nodes.length === 34 && Math.min(...gaps) > 160 && wide.maxRadius === Math.round(33 * 165 / (2 * Math.PI)), `${Math.min(...gaps)} ${wide.maxRadius}`)
  check('T-4 map: agents that report to each other in a circle do not hang it', page.mapLayout([{ name: 'A', reportsTo: 'B', index: 0 }, { name: 'B', reportsTo: 'A', index: 1 }], {}).nodes.length === 0)

  // the lists, through the page's own polling
  const sorted = [], realSort = Array.prototype.sort
  const sorting = work => { sorted.length = 0; Array.prototype.sort = function (...args) { if (this[0]?.updatedAt) sorted.push('tasks'); else if (this[0]?.endedAt || this[0] === 'board') sorted.push('runs'); return realSort.apply(this, args) }; try { return work() } finally { Array.prototype.sort = realSort } }
  const task = (id, status, minute, more = {}) => ({ id, title: `Job ${id}`, status, assignee: 'Hand', updatedAt: `2026-12-07T14:${minute}:00.000Z`, createdAt: '2026-12-07T10:00:00.000Z', comments: 0, ...more })
  const ended = (id, minute) => ({ id, name: id, member: 'Hand', status: 'done', root: 'board', parent: { kind: 'board', id: 'board' }, startedAt: '2026-12-07T13:00:00.000Z', lastAt: `2026-12-07T14:${minute}:00.000Z`, endedAt: `2026-12-07T14:${minute}:00.000Z` })
  const tasks = [task('T-1', 'todo', 10), task('T-2', 'todo', 30), task('T-3', 'in_review', 20), task('T-4', 'done', 5), task('T-5', 'todo', 20)]
  const workers = [ended('w8', 10), ended('w9', 20)]
  const realFetch = globalThis.fetch, realTimer = globalThis.setTimeout, documentBefore = globalThis.document
  let answer, poll
  globalThis.document = { hidden: false, baseURI: 'http://box/' }
  globalThis.fetch = async () => ({ ok: true, json: async () => structuredClone(answer) })
  globalThis.setTimeout = fn => { poll = fn; return 0 } // the page's next look comes when the test says so
  try {
    const renderPage = mount(page.Page), pageNow = () => renderPage({ ctx: {} })
    const look = async (more = {}) => { answer = { ...stateWith(team, { tasks, workers }), ...more }; await poll(); return pageNow() }
    effects = []; pageNow()
    const started = effects.find(fn => String(fn).includes('state?since')); answer = stateWith(team, { tasks, workers })
    started(); await new Promise(resolve => setImmediate(resolve))
    const goTo = (tree, name) => { all(tree).find(node => node.props.className === 'crew-nav' && text(node).slice(2).startsWith(name)).props.onClick(); return pageNow() }
    const taskScreen = mount(page.TasksTab), runScreen = mount(page.RunsTab)
    const listOf = tree => { const found = all(tree).find(node => node.type === page.TasksTab); return all(taskScreen(found.props)).filter(node => node.type?.name === 'TaskRow').map(node => `${node.props.task.id}:${node.props.task.title}`).join() }
    const runsOf = tree => { const found = all(tree).find(node => node.type === page.RunsTab); return runScreen(found.props) }

    let tree = goTo(pageNow(), 'Tasks'), before
    before = listOf(tree)
    check('T-4 lists: tasks stand by status, the latest change first', before === 'T-3:Job T-3,T-2:Job T-2,T-5:Job T-5,T-1:Job T-1', before)
    // a run writes something and time passes: the tasks are the same ones, so nothing about them is sorted or filtered again
    const kept = all(tree).find(node => node.type === page.TasksTab).props.state.tasks
    const busy = { ...run, usage: { output: 50 }, tokens: 50 }
    tree = await look({ workers: [...workers, busy], now: '2026-12-07T15:00:03.000Z' })
    check('T-4 lists: a look with the same tasks in it keeps the very same list', all(tree).find(node => node.type === page.TasksTab).props.state.tasks === kept && all(tree).find(node => node.type === page.TasksTab).props.state.workers.length === 3)
    const again = sorting(() => listOf(pageNow()))
    check('T-4 lists: unchanged tasks are not sorted again, and read the same', again === before && !sorted.includes('tasks'), `${again} ${sorted}`)
    // each kind of change is seen at once: status, words, order, one more, one fewer
    for (const [what, changed, want] of [
      ['status', tasks.map(entry => entry.id === 'T-1' ? { ...entry, status: 'in_review' } : entry), 'T-3:Job T-3,T-1:Job T-1,T-2:Job T-2,T-5:Job T-5'],
      ['title', tasks.map(entry => entry.id === 'T-5' ? { ...entry, title: 'Renamed' } : entry), 'T-3:Job T-3,T-2:Job T-2,T-5:Renamed,T-1:Job T-1'],
      ['time of change', tasks.map(entry => entry.id === 'T-1' ? { ...entry, updatedAt: '2026-12-07T14:59:00.000Z' } : entry), 'T-3:Job T-3,T-1:Job T-1,T-2:Job T-2,T-5:Job T-5'],
      ['new task', [...tasks, task('T-6', 'todo', 40)], 'T-3:Job T-3,T-6:Job T-6,T-2:Job T-2,T-5:Job T-5,T-1:Job T-1'],
      ['removed task', tasks.slice(1), 'T-3:Job T-3,T-2:Job T-2,T-5:Job T-5'],
    ]) { const now = listOf(await look({ tasks: changed })); check(`T-4 lists: a changed ${what} shows at the next look`, now === want, now) }
    const inbox = page.inboxOf(all(await look({ tasks: tasks.map(entry => entry.id === 'T-2' ? { ...entry, status: 'blocked' } : entry) })).find(node => node.type === page.TasksTab).props.state)
    check('T-4 lists: Needs you counts a task that just got stuck', inbox.needs === 2 && inbox.blocked[0].id === 'T-2', String(inbox.needs))
    // Show finished is a filter of its own
    tree = await look(); all(taskScreen(all(tree).find(node => node.type === page.TasksTab).props)).find(node => node.type === 'input' && node.props.type === 'checkbox').props.onChange({ target: { checked: true } })
    check('T-4 lists: Show finished adds the finished ones', listOf(tree).endsWith('T-4:Job T-4'), listOf(tree))

    // runs
    tree = goTo(await look(), 'Runs'); runsOf(tree)
    tree = await look({ now: '2026-12-07T15:00:09.000Z', tasks: tasks.slice(1) })
    sorting(() => runsOf(tree))
    check('T-4 lists: unchanged runs are not sorted again', !sorted.includes('runs'), String(sorted))
    const running = [...workers, { ...run, root: 's2', parent: { kind: 'session', id: 's2' } }]
    const leadsOf = shown => all(shown).filter(node => node.type?.name === 'SessionNode').map(node => `${node.props.session.id}:${node.props.state.workers.map(worker => worker.id)}`).join(' ')
    tree = await look({ workers: running })
    check('T-4 lists: a new run shows, and the lead that worked last comes first', leadsOf(runsOf(tree)) === 's2:w8,w9,w1 board:w8,w9,w1', leadsOf(runsOf(tree)))
    all(runsOf(tree)).find(node => node.type === 'input').props.onChange({ target: { checked: true } })
    check('T-4 lists: Running only leaves the running ones', leadsOf(runsOf(tree)) === 's2:w1', leadsOf(runsOf(tree)))
    tree = await look({ workers: running.map(worker => worker.id === 'w1' ? { ...worker, status: 'done', endedAt: '2026-12-07T15:00:00.000Z' } : worker) })
    check('T-4 lists: and a run that ends leaves them', leadsOf(runsOf(tree)) === '', leadsOf(runsOf(tree)))

    // T-20: who is working now, by tool, on the strip at the top
    const toolsOf = tree => all(tree).filter(node => node.props.className === 'crew-tools').map(text).join('|')
    const workingOf = tree => all(tree).filter(node => node.props.className === 'crew-stat').map(text).find(words => words.startsWith('Working'))
    const titleOf = tree => text(all(tree).find(node => node.props.className === 'crew-title'))
    const going = (...tools) => tools.map((cli, at) => ({ ...run, id: `r${at}`, name: `r${at}`, cli }))
    const ownTitle = titleOf(await look())
    const mixed = [...going('grok', 'claude', 'dsh', 'claude', 'agy', 'grok', 'claude', undefined), { ...ended('w11', 30), cli: 'codex' }]
    tree = await look({ workers: mixed })
    check('T-20 header: the tools at work, the most first, then by name', toolsOf(tree) === 'claude: 3 · grok: 2 · agy: 1 · dsh: 1', toolsOf(tree))
    check('T-20 header: Working still counts every running worker, one with no tool too', workingOf(tree) === 'Working08' && titleOf(tree) === 'The Collective8 working', `${workingOf(tree)} ${titleOf(tree)}`)
    const strip = sorting(() => toolsOf(pageNow()))
    check('T-20 header: drawing the line sorts no tasks and no runs', strip === toolsOf(tree) && !sorted.length, String(sorted))
    tree = await look({ workers: mixed.map(worker => worker.cli === 'claude' ? { ...worker, status: 'done', endedAt: '2026-12-07T15:00:00.000Z' } : worker) })
    check('T-20 header: the line follows the next look', toolsOf(tree) === 'grok: 2 · agy: 1 · dsh: 1' && workingOf(tree) === 'Working05', `${toolsOf(tree)} ${workingOf(tree)}`)
    tree = await look({ workers: going(undefined) })
    check('T-20 header: no line when no running worker names a tool', !all(tree).some(node => node.props.className === 'crew-tools') && workingOf(tree) === 'Working01', workingOf(tree))
    tree = await look()
    check('T-20 header: no line when nobody is working', !all(tree).some(node => node.props.className === 'crew-tools') && workingOf(tree) === 'Working00' && titleOf(tree) === ownTitle, `${toolsOf(tree)} ${titleOf(tree)}`)

    // the latest runs under the map: a run that is still writing does not sort the ended ones again
    const old = tree => all(tree).filter(node => node.props['data-k'] === 'old').map(node => text(all(node).find(part => part.type === 'time'))).length
    const live = mount(page.LiveTab), liveOf = tree => live({ ...all(tree).find(node => node.type === page.LiveTab).props })
    tree = goTo(await look({ workers: [...workers, busy] }), 'Collective'); liveOf(tree)
    tree = await look({ workers: [...workers, { ...busy, tokens: 90 }] })
    const written = sorting(() => liveOf(tree))
    check('T-4 lists: a run that writes on does not sort the ended runs again', old(written) === 2 && !sorted.includes('runs') && text(written).includes('90 tok'), `${old(written)} ${sorted}`)
    check('T-4 lists: one more ended run is listed', old(liveOf(await look({ workers: [...workers, ended('w10', 50)] }))) === 3)
  } finally { globalThis.fetch = realFetch; globalThis.setTimeout = realTimer; globalThis.document = documentBefore }
}

// ==== T-13: finished tasks are drawn a page at a time, and a folder picked at the Queen's desk is turned down. ====
{
  let page, active, effects = []
  globalThis.window.__ModuleLoader__ = { load: ({ factory }) => { page = factory(() => ({ Fragment: 'fragment',
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat() }),
    useState: start => { const { hooks } = active, at = active.at++; if (!(at in hooks)) hooks[at] = typeof start === 'function' ? start() : start; return [hooks[at], value => { hooks[at] = typeof value === 'function' ? value(hooks[at]) : value }] },
    useRef: start => { const { hooks } = active, at = active.at++; return hooks[at] ??= { current: start } },
    useEffect: fn => { effects.push(fn) }, useMemo: make => make() })) } }
  new Function(readFileSync(fileURLToPath(new URL('../lib/client.js', import.meta.url)), 'utf8')
    .replace('OrgTab, TasksTab, LiveTab, screenName', 'OrgTab, TasksTab, QueenConversation, desk, LiveTab, screenName'))()
  page.setPrefs({ mode: 'full' })
  const all = (node, out = []) => { if (node && typeof node === 'object') { out.push(node); for (const child of node.children ?? []) all(child, out) } return out }
  const text = node => typeof node === 'string' || typeof node === 'number' ? String(node) : node && typeof node === 'object' ? (node.children ?? []).map(text).join('') : ''
  const mount = Component => { const hooks = []; return props => { active = { hooks, at: 0 }; return Component(props) } }

  const many = (count, status, from) => Array.from({ length: count }, (_, at) => ({ id: `T-${from + at}`, title: `Job ${from + at}`, status, assignee: 'Hand', updatedAt: new Date(Date.UTC(2026, 11, 7) - (from + at) * 60000).toISOString(), createdAt: '2026-12-01T10:00:00.000Z', comments: 0 }))
  const open = ['in_review', 'blocked', 'in_progress', 'todo'].flatMap((status, at) => many(status === 'todo' ? 250 : 5, status, 1 + at * 1000))
  const tasks = [...open, ...many(390, 'done', 5000), ...many(60, 'cancelled', 6000)]
  const props = { state: { company: 'main', companies: [{ id: 'main', name: 'Main' }], agents: [], team: [], tasks, workers: [], approvals: [], sessions: [], goals: [], projects: [], routines: [], runners: [], statuses: [], dsh: { models: [] }, now: '2026-12-07T15:00:00.000Z' }, nav: {}, go: () => {} }
  const render = mount(page.TasksTab), draw = () => render(props)
  const rows = tree => all(tree).filter(node => node.type?.name === 'TaskRow').map(node => node.props.task)
  const drawn = (tree, ...statuses) => rows(tree).filter(task => statuses.includes(task.status)).length
  const more = tree => all(tree).find(node => node.type === 'button' && text(node) === 'Show more')
  const counts = tree => all(tree).filter(node => node.props.className === 'crew-count').map(text).join()
  const allOpen = tree => { const ids = new Set(rows(tree).map(task => task.id)); return open.every(task => ids.has(task.id)) }
  const showFinished = checked => { all(draw()).find(node => node.type === 'input' && node.props.type === 'checkbox').props.onChange({ target: { checked } }); return draw() }

  let tree = draw()
  check('T-13 finished tasks stay hidden at first, with nothing to show more of', rows(tree).length === open.length && allOpen(tree) && !more(tree), String(rows(tree).length))
  tree = showFinished(true)
  check('T-13 Show finished draws only the first 200 finished tasks', drawn(tree, 'done') === 200 && drawn(tree, 'cancelled') === 0 && Boolean(more(tree)), `${drawn(tree, 'done')} ${drawn(tree, 'cancelled')}`)
  check('T-13 the latest finished tasks come first', rows(tree).some(task => task.id === 'T-5199') && !rows(tree).some(task => task.id === 'T-5200'))
  check('T-13 every open task is drawn, however many are finished', allOpen(tree) && drawn(tree, 'todo') === 250, String(drawn(tree, 'todo')))
  check('T-13 the counts are the real totals', counts(tree) === '5,5,5,250,390,60', counts(tree))
  more(tree).props.onClick(); tree = draw()
  check('T-13 Show more draws the next 200, done and cancelled together', drawn(tree, 'done') === 390 && drawn(tree, 'cancelled') === 10 && allOpen(tree) && Boolean(more(tree)), `${drawn(tree, 'done')} ${drawn(tree, 'cancelled')}`)
  more(tree).props.onClick(); tree = draw()
  check('T-13 with every finished task drawn the button is gone', rows(tree).length === tasks.length && !more(tree), String(rows(tree).length))
  showFinished(false); tree = showFinished(true)
  check('T-13 Show finished starts from the first 200 again', drawn(tree, 'done', 'cancelled') === 200, String(drawn(tree, 'done', 'cancelled')))

  // ==== T-20: the pills above the list, each with its real total, over the same pages of finished tasks ====
  showFinished(false)
  const pills = tree => all(tree).find(node => node.props.className === 'crew-inline crew-pills').children
  const pillCounts = tree => pills(tree).map(pill => `${pill.children[0]}:${text(pill.children[1])}`).join()
  const pressed = tree => pills(tree).filter(pill => pill.props['aria-pressed']).map(pill => pill.children[0]).join()
  const choose = name => { pills(draw()).find(pill => pill.children[0] === name).props.onClick(); return draw() }
  const ids = tree => rows(tree).map(task => task.id).join()
  tree = draw()
  const atFirst = ids(tree)
  check('T-20 pills carry the real totals, finished tasks among them', pillCounts(tree) === 'All:715,Working:5,Ready:5,Stuck:5,Done:450', pillCounts(tree))
  check('T-20 All is chosen at first and hides finished work', pressed(tree) === 'All' && rows(tree).length === open.length && allOpen(tree) && !more(tree), `${pressed(tree)} ${rows(tree).length}`)
  for (const [name, status] of [['Working', 'in_progress'], ['Ready', 'in_review'], ['Stuck', 'blocked']]) {
    tree = choose(name)
    check(`T-20 ${name} shows only its own status, all of it`, pressed(tree) === name && rows(tree).length === 5 && drawn(tree, status) === 5 && !more(tree), `${pressed(tree)} ${ids(tree)}`)
    check(`T-20 ${name} leaves the counts as they were`, pillCounts(tree) === 'All:715,Working:5,Ready:5,Stuck:5,Done:450', pillCounts(tree))
  }
  tree = showFinished(true)
  check('T-20 Show finished adds nothing to Stuck', rows(tree).length === 5 && drawn(tree, 'blocked') === 5 && !more(tree), ids(tree))
  showFinished(false); tree = choose('Done')
  check('T-20 Done shows the first 200 finished tasks with Show finished off', all(tree).find(node => node.type === 'input' && node.props.type === 'checkbox').props.checked === false && rows(tree).length === 200 && drawn(tree, 'done') === 200 && Boolean(more(tree)), String(rows(tree).length))
  check('T-20 Done counts every finished task, not the ones drawn', pillCounts(tree).endsWith('Done:450') && counts(tree) === '390,60', `${pillCounts(tree)} ${counts(tree)}`)
  more(tree).props.onClick(); tree = draw()
  check('T-20 Show more under Done draws the next 200, cancelled after done', rows(tree).length === 400 && drawn(tree, 'done') === 390 && drawn(tree, 'cancelled') === 10 && Boolean(more(tree)), String(rows(tree).length))
  tree = choose('Done')
  check('T-20 pressing the chosen pill again keeps the pages already open', rows(tree).length === 400, String(rows(tree).length))
  more(tree).props.onClick(); tree = draw()
  check('T-20 with every finished task drawn under Done the button is gone', rows(tree).length === 450 && !more(tree), String(rows(tree).length))
  tree = choose('All')
  check('T-20 back to All is the list as it was', ids(tree) === atFirst && !more(tree), String(rows(tree).length))
  tree = showFinished(true)
  check('T-20 Show finished still draws the first 200 after the pills', allOpen(tree) && drawn(tree, 'done', 'cancelled') === 200 && Boolean(more(tree)), String(rows(tree).length))
  more(tree).props.onClick(); tree = draw()
  check('T-20 and Show more still draws the next 200', allOpen(tree) && drawn(tree, 'done', 'cancelled') === 400 && Boolean(more(tree)), String(rows(tree).length))
  // the next look brings a changed status: the counts and the chosen list follow
  choose('Working')
  const allTasks = props.state.tasks
  props.state = { ...props.state, tasks: allTasks.map(task => task.id === 'T-1' ? { ...task, status: 'in_progress' } : task.status === 'blocked' ? { ...task, status: 'done' } : task) }
  tree = draw()
  check('T-20 a changed status moves the counts', pillCounts(tree) === 'All:715,Working:6,Ready:4,Stuck:0,Done:455', pillCounts(tree))
  check('T-20 and the task joins the chosen list', rows(tree).length === 6 && rows(tree).some(task => task.id === 'T-1'), ids(tree))
  tree = choose('Stuck')
  check('T-20 an empty pill says so', rows(tree).length === 0 && text(tree).includes('Nothing here right now.'))
  props.state = { ...props.state, tasks: allTasks }

  // ==== T-130: waiting and on-hold tasks carry an amber badge, and one button shows only those ====
  {
    const plain = rows(choose('All')).length
    const heldButton = tree => all(tree).find(node => node.type === 'button' && node.props['data-k'] === 'hold')
    const badgeOf = task => { const row = all(draw()).find(node => node.type?.name === 'TaskRow' && node.props.task.id === task) ?? { type: all(draw()).find(node => node.type?.name === 'TaskRow').type, props: { task: props.state.tasks.find(entry => entry.id === task), go: () => {} } }; return all(row.type(row.props)).filter(node => node.props.className === 'crew-chip') }
    check('T-130 with nothing waiting or on hold there is no filter button and no badge', !heldButton(draw()) && rows(draw()).every(task => badgeOf(task.id).length === 0))
    const mark = { 'T-3001': { waiting: 'Waiting for a free place: 12 agents are already working. It starts by itself when one finishes.' }, 'T-2001': { waiting: 'Ada is paused' }, 'T-2002': { waiting: 'old words', running: 'w-9' }, 'T-1001': { withBoss: true }, 'T-1002': { setAside: '2026-12-07T10:00:00.000Z' }, 'T-1': { setAside: '2026-12-07T10:00:00.000Z' }, 'T-2': { withBoss: true }, 'T-5000': { waiting: 'left over', setAside: '2026-12-07T10:00:00.000Z' }, 'T-6000': { waiting: 'left over' } }
    const heldState = { ...props.state, tasks: allTasks.map(task => mark[task.id] ? { ...task, ...mark[task.id] } : task) }
    props.state = heldState
    tree = draw()
    const badge = id => badgeOf(id).map(chip => `${chip.props['data-s']}:${text(chip)}`).join()
    check('T-130 a task with the server\'s reason to wait carries the amber waiting badge', badge('T-3001') === 'hold:waiting' && badge('T-2001') === 'hold:waiting', `${badge('T-3001')} ${badge('T-2001')}`)
    check('T-130 the waiting badge keeps the server\'s reason, word for word', badgeOf('T-3001')[0].props.title === mark['T-3001'].waiting)
    check('T-130 a stuck task with its boss, and one set aside, carry the amber on hold badge', badge('T-1001') === 'hold:on hold' && badge('T-1002') === 'hold:on hold' && badge('T-1') === 'hold:on hold', `${badge('T-1001')} ${badge('T-1002')} ${badge('T-1')}`)
    check('T-130 a task being worked on, a review only said to be with its boss, and a plain task carry no badge', badge('T-2002') === '' && badge('T-2') === '' && badge('T-1003') === '' && badge('T-3002') === '', `${badge('T-2002')}|${badge('T-2')}`)
    check('T-130 a finished task never carries the badge', badge('T-5000') === '' && badge('T-6000') === '')
    check('T-130 the badge sits between the title and who has the task', (() => { const row = all(tree).find(node => node.type?.name === 'TaskRow' && node.props.task.id === 'T-3001'), line = row.type(row.props).children[0].children.filter(Boolean).map(part => part.props.className); return line.join() === 'crew-dot,crew-name,crew-role,crew-chip,crew-meta' })())
    check('T-130 the filter button shows with the real count, not pressed', text(heldButton(tree)) === 'Waiting or on hold5' && heldButton(tree).props['aria-pressed'] === false, text(heldButton(tree)))
    check('T-130 the filter button is no pill and leaves the pill counts alone', pillCounts(tree) === 'All:715,Working:5,Ready:5,Stuck:5,Done:450' && rows(tree).length === plain && allOpen(tree), `${pillCounts(tree)} ${rows(tree).length}`)
    const went = []; props.go = to => went.push(to)
    heldButton(tree).props.onClick(); tree = draw()
    check('T-130 pressing it shows only the waiting and on-hold tasks, under their own headings', ids(tree) === 'T-1,T-1001,T-1002,T-2001,T-3001' && heldButton(tree).props['aria-pressed'] === true && counts(tree) === '1,2,1,1', `${ids(tree)} ${counts(tree)}`)
    check('T-130 the pills still count every task while it is on', pillCounts(tree) === 'All:715,Working:5,Ready:5,Stuck:5,Done:450', pillCounts(tree))
    tree = choose('Stuck')
    check('T-130 a pill narrows the filtered list further', ids(tree) === 'T-1001,T-1002', ids(tree))
    tree = choose('Done')
    check('T-130 a pill with nothing waiting in it says so', rows(tree).length === 0 && text(tree).includes('Nothing is waiting or on hold here right now.') && !text(tree).includes('Nothing here right now.'))
    tree = choose('All')
    const sameList = rows(tree)
    props.state = { ...heldState, now: '2026-12-07T15:00:02.000Z' }
    let filtered = 0; const realFilter = Array.prototype.filter
    Array.prototype.filter = function (...given) { if (this === heldState.tasks) filtered++; return realFilter.apply(this, given) }
    try { tree = draw() } finally { Array.prototype.filter = realFilter }
    check('T-130 a look with the same tasks does not pick them out again', filtered === 0 && rows(tree).every((task, at) => task === sameList[at]) && rows(tree).length === 5, String(filtered))
    props.state = { ...heldState, tasks: heldState.tasks.map(task => task.id === 'T-3001' ? { ...task, waiting: undefined } : task) }
    tree = draw()
    check('T-130 a task that starts leaves the filtered list and the count', ids(tree) === 'T-1,T-1001,T-1002,T-2001' && text(heldButton(tree)) === 'Waiting or on hold4', ids(tree))
    props.state = { ...props.state, tasks: allTasks }
    tree = draw()
    check('T-130 with the filter on and nothing left, the button stays so it can be switched off', rows(tree).length === 0 && text(heldButton(tree)) === 'Waiting or on hold0' && heldButton(tree).props['aria-pressed'] === true)
    heldButton(tree).props.onClick(); tree = draw()
    check('T-130 switching it off brings every open task back and takes the button away', rows(tree).length === plain && allOpen(tree) && !heldButton(tree), String(rows(tree).length))
    check('T-130 pressing the button itself goes nowhere', went.length === 0, JSON.stringify(went))

    // the overview: its own amber panel, and a link that opens the list already filtered
    const moves = [], home = state => mount(page.Home)({ state: { ...state, approvals: [] }, go: to => moves.push(to), actions: { run: () => {} }, refresh: () => {}, change: () => {} })
    const panelOf = tree => all(tree).find(node => node.props.className === 'crew-panel' && node.children[0]?.type === 'h2' && text(node.children[0]).startsWith('Waiting or on hold'))
    check('T-130 the overview has no waiting panel when nothing waits', !panelOf(home(props.state)))
    const panel = panelOf(home(heldState)), heading = panel.children[0]
    check('T-130 the overview counts what is waiting or on hold on an amber badge', all(heading).some(node => node.props.className === 'crew-chip' && node.props['data-s'] === 'hold' && text(node) === '5'), text(heading))
    check('T-130 the overview lists them as task rows', all(panel).filter(node => node.type?.name === 'TaskRow').map(node => node.props.task.id).sort().join() === 'T-1,T-1001,T-1002,T-2001,T-3001')
    all(heading).find(node => node.type === 'button' && text(node) === 'show all').props.onClick()
    check('T-130 show all goes to the task list with the filter asked for', JSON.stringify(moves) === JSON.stringify([{ tab: 'tasks', held: true }]) && 'task' in moves[0], JSON.stringify(moves))
    const more = { ...heldState, tasks: heldState.tasks.map(task => task.status === 'todo' ? { ...task, waiting: 'Ada is paused' } : task) }
    check('T-130 the overview draws five rows at most, with the whole count', all(panelOf(home(more))).filter(node => node.type?.name === 'TaskRow').length === 5 && text(panelOf(home(more)).children[0]).includes('254'), text(panelOf(home(more)).children[0]))
    const arriving = mount(page.TasksTab), arrive = nav => arriving({ ...props, state: heldState, nav })
    check('T-130 arriving from the overview shows the list already filtered', rows(arrive({ held: true })).length === 5 && heldButton(arrive({ held: true })).props['aria-pressed'] === true)
    effects = []; went.length = 0; arrive({ held: true }); for (const effect of effects) effect()
    check('T-130 the asking is forgotten once taken up, so leaving and coming back starts unfiltered', went.length === 1 && 'held' in went[0] && went[0].held === undefined && rows(arrive({ held: undefined })).length === 5 && rows(mount(page.TasksTab)({ ...props, state: heldState, nav: {} })).length === open.length, JSON.stringify(went))
    effects = []; went.length = 0; mount(page.TasksTab)({ ...props, state: heldState, nav: {} }); for (const effect of effects) effect()
    check('T-130 arriving without the asking sends nothing', !went.some(to => 'held' in to), JSON.stringify(went))
    effects = []
    check('T-130 arriving any other way shows every open task', rows(mount(page.TasksTab)({ ...props, state: heldState, nav: {} })).length === open.length)
    const css = readFileSync(fileURLToPath(new URL('../lib/client.js', import.meta.url)), 'utf8')
    check('T-130 the badge and the filter button are drawn in the warning colour', css.includes(".crew-chip[data-s='hold'] { flex: none; color: var(--warn-text, var(--warn)); border-color: var(--warn); font-weight: 700; }") && css.includes(".crew-btn[data-k='hold'] { color: var(--warn-text, var(--warn)); border-color: var(--warn); }") && css.includes(".crew[data-layout='next'][data-deco='tech'] .crew-chip[data-s='hold'] { color: var(--on-warn); background: var(--warn); border-color: var(--warn); }"))
    // the pressed button is amber in every layout: each rule that paints a pressed button green is answered by a later, stronger one
    const weight = selector => (selector.match(/\.[\w-]+|\[[^\]]+\]|:(?!not\b)[\w-]+/g) ?? []).length
    const rules = [...css.slice(0, css.indexOf('</style>') < 0 ? undefined : css.indexOf('</style>')).matchAll(/^\s*([^{}\n@]+)\{([^}]*)\}/gm)].flatMap(([, selectors, body], at) => selectors.split(',').map(selector => ({ selector: selector.trim(), body, at })))
    const HOLD = ".crew-btn[data-k='hold']", AMBER = 'color: var(--on-warn, var(--on-live)); background: var(--warn); border-color: var(--warn);'
    const beats = (mine, other) => weight(mine.selector) > weight(other.selector) || (weight(mine.selector) === weight(other.selector) && mine.at > other.at)
    const rule = selector => rules.find(each => each.selector === selector)
    const pressedHold = rule(`${HOLD}[aria-pressed='true']`), paneHold = rule(`.crew[data-layout='next'] .crew-pane .crew-inline > ${HOLD}[aria-pressed='true']`), techHold = rule(`.crew[data-layout='next'][data-deco='tech'] ${HOLD}[aria-pressed='true']`), techPlain = rule(`.crew[data-layout='next'][data-deco='tech'] ${HOLD}`)
    check('T-130 the pressed filter button is filled amber with dark words, in each layout', [pressedHold, paneHold, techHold].every(found => found?.body.includes(AMBER)), [pressedHold, paneHold, techHold].map(found => found?.body).join('|'))
    check('T-130 in the Today layout the amber fill beats the green of any pressed button', beats(pressedHold, rule(".crew-btn[aria-pressed='true']")) && beats(rule(`${HOLD}[aria-pressed='true']:hover`), rule(".crew-btn[aria-pressed='true']:hover")) && pressedHold.body.includes('box-shadow: none'))
    const green = rules.filter(each => /\.crew-btn\[aria-pressed='true'\](:hover|:active)?$/.test(each.selector) && !each.selector.includes('data-k') && !/crew-steps|crew-hands|crew-card|crew-voice/.test(each.selector) && /(^|[;\s])(color|background):/.test(each.body))
    const answer = each => rule(`.crew[data-layout='next'] .crew-pane .crew-inline > ${HOLD}[aria-pressed='true']${/:hover$/.test(each.selector) ? ':hover' : ''}`)
    check('T-130 every rule that colours a pressed button is beaten where the filter button sits', green.length >= 6 && green.every(each => each.selector === ".crew-btn[aria-pressed='true']" || each.selector === ".crew-btn[aria-pressed='true']:hover" || beats(answer(each), each)), green.filter(each => !beats(answer(each), each)).map(each => each.selector).join(' ; '))
    check('T-130 in the Improved tech layout the unpressed button keeps its amber words', techPlain?.body.includes('color: var(--warn-text, var(--warn))') && beats(techPlain, rule(".crew[data-layout='next'][data-deco='tech'] .crew-btn")))
    check('T-130 and pressed there it is amber, at rest, under the pointer and while pressed', ['', ':hover', ':active'].every(state => beats(rule(`.crew[data-layout='next'][data-deco='tech'] ${HOLD}[aria-pressed='true']${state}`), rule(`.crew[data-layout='next'][data-deco='tech'] .crew-btn[aria-pressed='true']${state || ':hover'}`))) && techHold.body.includes('box-shadow: none'))
    props.go = () => {}
  }
  choose('Done') // the search below must not be narrowed by it

  // search asks the server and shows all it answers, a finished task past the first 200 among them
  const realFetch = globalThis.fetch, realTimer = globalThis.setTimeout, documentBefore = globalThis.document
  let went
  globalThis.document = { hidden: false, baseURI: 'http://box/' }
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ hits: many(250, 'done', 5140).map(task => ({ ...task, kind: 'task', where: 'title', snippet: task.title })) }) })
  globalThis.setTimeout = fn => { fn(); return 0 }
  try {
    props.go = to => { went = to }
    all(tree).find(node => node.props['aria-label'] === 'Search past work').props.onChange({ target: { value: 'Job' } })
    effects = []; draw(); for (const effect of effects) effect()
    await new Promise(resolve => setImmediate(resolve))
    tree = draw()
    const hits = all(tree).filter(node => node.props.className === 'crew-node crew-hit')
    check('T-13 search shows every hit, with no Show more', hits.length === 250 && !more(tree), String(hits.length))
    hits.find(node => text(node).includes('T-5389'))?.props.onClick()
    check('T-13 a finished task past the first 200 opens from search', went?.tab === 'tasks' && went.task === 'T-5389', JSON.stringify(went))
    props.nav = { task: 'T-5389' }
    check('T-13 and its page is shown', all(draw()).some(node => node.type?.name === 'TaskDetail' && node.props.id === 'T-5389'))
  } finally { globalThis.fetch = realFetch; globalThis.setTimeout = realTimer; globalThis.document = documentBefore }

  // DSH drops the picked folder's name only when the pick is refused, so the handler must reject
  let slotProps, picks = 0, refusal
  page.QueenConversation({ sessionId: 's1', useSession: pick => pick({ blank: true, openState: 'open' }), useConversation: pick => pick({ activeTargets: new Set() }), useSessions: pick => pick({ byId: {} }), renderFactorySlot: (_, given) => { slotProps = given } })
  page.desk.picked = () => { picks++ }
  await slotProps.onWorkspaceSelected('elsewhere').catch(error => { refusal = error })
  page.desk.picked = undefined
  check('T-13 a folder picked at the Queen\'s desk is noted and refused', picks === 1 && refusal instanceof Error, `${picks} ${refusal}`)
}

// ==== T-26: a tool at its usage limit, a change of model that waits for the run to end, and the copies on the disk. ====
{
  let page, active, effects = []
  globalThis.window.__ModuleLoader__ = { load: ({ factory }) => { page = factory(() => ({ Fragment: 'fragment',
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat() }),
    useState: start => { const { hooks } = active, at = active.at++; if (!(at in hooks)) hooks[at] = typeof start === 'function' ? start() : start; return [hooks[at], value => { hooks[at] = typeof value === 'function' ? value(hooks[at]) : value }] },
    useRef: start => { const { hooks } = active, at = active.at++; return hooks[at] ??= { current: start } },
    // as React does it: run after the first draw, and again only when something it depends on is another one
    useEffect: (fn, deps) => { const { hooks } = active, at = active.at++, old = hooks[at]; if (!old || !deps || deps.some((dep, index) => !Object.is(dep, old[index]))) effects.push(fn); hooks[at] = deps ?? [] },
    useLayoutEffect() {}, useMemo: make => make() })) } }
  new Function(readFileSync(fileURLToPath(new URL('../lib/client.js', import.meta.url)), 'utf8'))()
  page.setPrefs({ mode: 'full', layout: '', hints: { setup: false } })
  const all = (node, out = []) => { if (node && typeof node === 'object') { out.push(node); for (const child of node.children ?? []) all(child, out) } return out }
  const text = node => typeof node === 'string' || typeof node === 'number' ? String(node) : node && typeof node === 'object' ? (node.children ?? []).map(text).join('') : ''
  const mount = Component => { const hooks = []; return props => { active = { hooks, at: 0 }; return Component(props) } }
  const settle = () => new Promise(resolve => setImmediate(resolve))
  const buttonsOf = tree => all(tree).filter(node => node.type === 'button' && text(node) === 'Copies & disk')
  const bands = (tree, kind) => all(tree).filter(node => node.props.className === 'crew-update' && node.props['data-kind'] === kind)

  const agent = (name, more = {}) => ({ name, role: 'works', cli: 'claude', model: 'opus', running: [], paused: false, ...more })
  const agents = [agent('Top', { pendingSwitch: { cli: 'grok', model: 'grok-4.7', extraArgs: [] } }), agent('Hand', { reportsTo: 'Top', pendingSwitch: { cli: 'claude', model: '', extraArgs: [] } }), agent('Still', { reportsTo: 'Top' })]
  const base = { company: 'main', companies: [{ id: 'main', name: 'Main' }], agents, team: agents, tasks: [{ id: 'T-7', title: 'Build the tool', status: 'in_progress' }], workers: [], approvals: [], sessions: [], goals: [], projects: [], routines: [], runners: [], statuses: [], dsh: { models: [] }, now: '2026-12-23T15:00:00.000Z' }

  // a waiting change of model, on the Org row and on the map
  const rowOf = (tree, name) => text(all(tree).find(node => node.type === 'button' && node.props.className === 'crew-node' && all(node).some(part => part.props.className === 'crew-name' && text(part) === name)))
  const org = mount(page.OrgTab)({ state: base, nav: {}, go() {}, refresh() {} })
  check('T-26 the Org row names the model an agent changes to', rowOf(org, 'Top').includes('switching to grok-4.7 after this run'), rowOf(org, 'Top'))
  check('T-26 the Org row names the tool when no model is set', rowOf(org, 'Hand').includes('switching to claude after this run'), rowOf(org, 'Hand'))
  check('T-26 the Org row still shows what the agent runs on now', rowOf(org, 'Top').includes('claude · opus'), rowOf(org, 'Top'))
  check('T-26 an agent with no change waiting says nothing of it', !rowOf(org, 'Still').includes('switching'), rowOf(org, 'Still'))
  for (const layout of ['', 'next']) {
    page.setPrefs({ layout })
    const squares = all(mount(page.LiveTab)({ state: base, go() {} })).filter(node => node.type === 'g' && node.props.className === 'agent')
    const titleOf = square => text(all(square).find(node => node.type === 'title')), square = name => squares.find(node => titleOf(node).startsWith(`${name} · `))
    const lines = name => all(square(name)).filter(node => node.type === 'text')
    const words = 'switching to grok-4.7 after this run', view = layout ? 'New' : 'Original'
    check(`T-26 ${view} map: the hover text and the accessible name tell of the change`, titleOf(square('Top')).includes(words) && square('Top').props['aria-label'].includes(words), titleOf(square('Top')))
    check(`T-26 ${view} map: the model line stays`, lines('Top').some(node => node.props.className === 'model' && text(node) === 'opus · claude'))
    check(`T-26 ${view} map: the sentence is drawn only where there is room for a line`, lines('Top').some(node => text(node) === words) === (layout === 'next'))
    check(`T-26 ${view} map: no two lines of an agent share a height`, new Set(lines('Top').map(node => node.props.y)).size === lines('Top').length)
    check(`T-26 ${view} map: an agent with no change waiting is as before`, !titleOf(square('Still')).includes('switching') && square('Still').props['aria-label'] === undefined && !lines('Still').some(node => text(node).includes('switching')))
  }
  page.setPrefs({ layout: '' })

  // the page itself, fed by a fake server
  const realFetch = globalThis.fetch, realTimer = globalThis.setTimeout, realClear = globalThis.clearTimeout, documentBefore = globalThis.document, listenerBefore = globalThis.window.addEventListener
  const asked = []
  let served = base, copies, poll
  globalThis.document = { hidden: false, baseURI: 'http://box/' }
  globalThis.window.addEventListener = () => {}
  globalThis.setTimeout = fn => { poll = fn; return 0 }
  globalThis.clearTimeout = () => {}
  globalThis.fetch = async url => { asked.push(url); return /\/copies\?/.test(url) ? copies() : { ok: true, json: async () => structuredClone(served) } }
  const copyCalls = () => asked.filter(url => /\/copies\?/.test(url)).length
  const run = async () => { const due = effects; effects = []; for (const effect of due) effect(); await settle() }
  const openPage = async more => { served = { ...base, ...more }; effects = []; const render = mount(page.Page), draw = () => render({ ctx: {} }); draw(); await run(); const tree = draw(); await run(); return { draw, tree } }
  const drawer = tree => all(tree).find(node => node.type === page.CopiesPop)
  const openDrawer = async node => { const render = mount(page.CopiesPop), draw = () => render(node.props); const first = draw(); await run(); return { first, tree: draw() } }
  try {
    const limits = async toolLimits => bands((await openPage({ toolLimits })).tree, 'limit').map(band => text(all(band).find(node => node.type === 'p')))
    const hit = { count: 2, at: '2026-12-23T14:30:00.000Z', message: 'limit reached' }
    const one = await limits({ claude: hit }), two = await limits({ claude: hit, grok: hit }), three = await limits({ claude: hit, grok: hit, kimi: hit })
    check('T-26 a tool at its limit is named in one plain warning', one.join('|') === 'claude hit its usage limit recently — switch agents or reset allowance', one.join('|'))
    check('T-26 two tools share one warning that names both', two.join('|') === 'claude and grok hit their usage limits recently — switch agents or reset allowance', two.join('|'))
    check('T-26 and so do three', three.length === 1 && three[0].startsWith('claude, grok and kimi hit '), three.join('|'))
    check('T-26 no limit, no warning', (await limits({})).length === 0 && (await limits(undefined)).length === 0)

    // T-154: the warning names each tool with how often it hit its limit, and one press shows the agents on it
    const actions = tree => bands(tree, 'limit').flatMap(band => all(band).filter(node => node.type === 'button'))
    const single = await openPage({ toolLimits: { claude: hit } })
    check('T-154 a tool at its limit gets one button naming the tool and its count', actions(single.tree).map(text).join('|') === 'Show claude agents · 2 hits' && bands(single.tree, 'limit')[0].props.role === 'status', actions(single.tree).map(text).join('|'))
    const several = await openPage({ toolLimits: { claude: hit, grok: { ...hit, count: 1 }, kimi: { at: hit.at } } })
    check('T-154 several tools share one warning with a button and a count each', bands(several.tree, 'limit').length === 1 && actions(several.tree).map(text).join('|') === 'Show claude agents · 2 hits|Show grok agents · 1 hit|Show kimi agents · 1 hit', actions(several.tree).map(text).join('|'))
    check('T-154 no limit, no button', actions((await openPage({})).tree).length === 0)
    const orgOf = tree => all(tree).find(node => node.type === page.OrgTab)
    check('T-154 the Team view is not open before the press', !orgOf(several.tree))
    actions(several.tree)[1].props.onClick()
    let team = orgOf(several.draw())
    check('T-154 the button opens the Team view filtered to that tool', team?.props.nav.tab === 'org' && team.props.nav.tool === 'grok', JSON.stringify(team?.props.nav))
    team.props.go({ tab: 'org', agent: 'Top' })
    team = orgOf(several.draw())
    check('T-154 picking an agent keeps the filter', team.props.nav.tool === 'grok' && team.props.nav.agent === 'Top', JSON.stringify(team.props.nav))
    const filteredTeam = mount(page.OrgTab)(team.props)
    all(filteredTeam).find(node => node.props['data-kind'] === 'filter').children.find(node => node.type === 'button').props.onClick()
    team = orgOf(several.draw())
    check('T-154 clearing the filter on the page leaves the Team view open on the same agent', team.props.nav.tab === 'org' && team.props.nav.tool === undefined && team.props.nav.agent === 'Top', JSON.stringify(team.props.nav))

    const disk = [{ what: 'home', words: 'The disk is nearly full.' }, { what: 'tmp', words: 'The temporary folder is nearly full.' }]
    const quiet = await openPage({}), full = await openPage({ disk, toolLimits: { claude: hit } })
    const warned = bands(full.tree, 'disk')
    check('T-26 the disk warnings keep their words and their frame beside a limit warning', warned.map(band => text(all(band).find(node => node.type === 'p'))).join('|') === disk.map(place => place.words).join('|') && warned.every(band => band.props.role === 'status') && bands(full.tree, 'limit').length === 1)
    check('T-26 one Copies & disk button stands beside the disk warnings, and none without them', buttonsOf(full.tree).length === 1 && buttonsOf(warned[0]).length === 1 && buttonsOf(quiet.tree).length === 0)
    await poll(); full.draw(); await run()
    check('T-26 opening the page and its usual looks never ask for the copies', copyCalls() === 0 && asked.length > 1 && !drawer(full.tree), asked.join())

    copies = async () => ({ ok: true, json: async () => ({ copies: [{ id: 'T-7', status: 'in_progress', totalMb: 640, targetMb: 410, targetMwMb: 75 }, { id: 'T-9', status: 'done', totalMb: 12, targetMb: 0, targetMwMb: 0 }], measuredAt: '2026-12-23T14:59:00.000Z', scanning: false }) })
    buttonsOf(full.tree)[0].props.onClick()
    let tree = full.draw()
    check('T-26 the button by the warnings opens the drawer', Boolean(drawer(tree)))
    let shown = await openDrawer(drawer(tree))
    check('T-26 opening the drawer asks for the copies once', copyCalls() === 1 && text(shown.first).includes('Loading'), String(copyCalls()))
    const listed = text(shown.tree)
    check('T-26 each copy shows its task, status and sizes', ['T-7 · Build the tool', 'being worked on', '640 MB', 'target: 410 MB', 'target-mw: 75 MB', 'T-9', 'done', '12 MB'].every(words => listed.includes(words)), listed)
    drawer(tree).props.close(); tree = full.draw()
    check('T-26 closing the drawer leaves the page as it was', !drawer(tree) && bands(tree, 'disk').length === 2 && bands(tree, 'limit').length === 1)

    all(quiet.tree).find(node => node.type === 'button' && text(node) === 'Settings').props.onClick()
    const settings = all(quiet.draw()).find(node => node.type === page.SettingsPop)
    const settingsButtons = buttonsOf(mount(page.SettingsPop)(settings.props)); effects = []
    check('T-26 Settings has the Copies & disk button, and showing it asks for nothing', settingsButtons.length === 1 && copyCalls() === 1)
    settingsButtons[0].props.onClick()
    const fromSettings = drawer(quiet.draw())
    check('T-26 the button in Settings opens the same drawer', Boolean(fromSettings))

    copies = async () => ({ ok: true, json: async () => ({ copies: [], measuredAt: null, scanning: true }) })
    shown = await openDrawer(fromSettings)
    check('T-26 an empty list that is still being measured says so', text(shown.tree).includes('Measuring the copies now.') && !text(shown.tree).includes('There are no copies'), text(shown.tree))
    copies = async () => ({ ok: true, json: async () => ({ copies: [], measuredAt: '2026-12-23T14:59:00.000Z', scanning: false }) })
    shown = await openDrawer(fromSettings)
    check('T-26 an empty list that was measured says there are none', text(shown.tree).includes('There are no copies on this computer.'), text(shown.tree))
    copies = async () => ({ ok: false, status: 500, json: async () => ({ error: 'EACCES' }) })
    shown = await openDrawer(fromSettings)
    check('T-26 a failed call says so in plain words', text(shown.tree).includes('The list of copies could not be loaded.') && !text(shown.tree).includes('EACCES'), text(shown.tree))

    // T-40: the health figures, asked for only when their drawer opens
    const stateFetch = globalThis.fetch, healthCalls = () => asked.filter(url => /\/health\?/.test(url)).length
    const figures = { tasksByStatus: {}, running: 3, queued: 5, blocked: 2, maxRunning: 12, toolLimits: {}, stateFiles: { 'board.json': 2621440, 'workers.json': 41984 }, uptimeSeconds: 97200, recent24h: { byTool: { claude: { runs: 9, done: 7 }, grok: { runs: 1, done: 0 } } } }
    let health = async () => ({ ok: true, json: async () => figures }), backups = async () => ({ ok: true, json: async () => ({ backups: [] }) })
    const backupCalls = []
    globalThis.fetch = async (url, options) => /\/health\?/.test(url) ? (asked.push(url), health()) : /\/backups\?/.test(url) ? (backupCalls.push(options), backups(options.method)) : stateFetch(url)
    const healthButton = tree => all(tree).find(node => node.type === 'button' && text(node) === 'Collective health')
    const healthDrawer = tree => all(tree).find(node => node.type === page.HealthPop)
    const openHealth = async node => { const render = mount(page.HealthPop), draw = () => render(node.props); const first = draw(); await run(); const tree = draw(); await run(); return { first, tree, draw } }
    const well = await openPage({})
    all(well.tree).find(node => node.type === 'button' && text(node) === 'Settings').props.onClick()
    const wellSettings = mount(page.SettingsPop)(all(well.draw()).find(node => node.type === page.SettingsPop).props); effects = []
    check('T-40 Settings shows the Collective health button beside Copies & disk', Boolean(healthButton(wellSettings)) && buttonsOf(wellSettings).length === 1)
    const looksBefore = asked.length
    await poll(); well.draw(); await run()
    check('T-40 the ordinary refresh and Settings never ask for health', asked.length > looksBefore && healthCalls() === 0, asked.join())
    healthButton(wellSettings).props.onClick()
    const healthNode = healthDrawer(well.draw())
    check('T-40 the button opens the health drawer', Boolean(healthNode))
    const healthy = await openHealth(healthNode), told = text(healthy.tree)
    check('T-40 the drawer is a dialog titled Collective health', healthy.tree.props.role === 'dialog' && healthy.tree.props['aria-label'] === 'Collective health' && told.startsWith('Collective health'))
    check('T-40 opening the drawer asks for health once', healthCalls() === 1 && text(healthy.first).includes('Loading'), String(healthCalls()))
    check('T-40 the drawer shows the size of both state files', told.includes('board.json: 2.5 MB') && told.includes('workers.json: 41 KB'), told)
    check('T-40 the drawer shows how long the collective has been up', told.includes('Up for: 1 day 3 hours'), told)
    check('T-40 the drawer shows what is working, queued and blocked', ['Working: 3', 'Queued: 5', 'Blocked: 2'].every(words => told.includes(words)), told)
    check('T-40 the drawer shows each tool\'s successes out of its runs', told.includes('claude: 7 of 9 runs succeeded') && told.includes('grok: 0 of 1 run succeeded'), told)
    await poll(); well.draw(); await run(); healthy.draw(); await run()
    check('T-40 an open drawer does not ask again at the next refresh', healthCalls() === 1, String(healthCalls()))
    healthNode.props.close()
    const shut = well.draw(); await run()
    check('T-40 closing the drawer takes it away and asks for nothing', !healthDrawer(shut) && healthCalls() === 1)
    health = async () => ({ ok: true, json: async () => ({ ...figures, recent24h: undefined, uptimeSeconds: 40 }) })
    const partial = text((await openHealth(healthNode)).tree)
    check('T-40 opening it again asks again', healthCalls() === 2)
    check('T-40 without the 24 hour figures the others still show, with one plain line', ['board.json: 2.5 MB', 'Up for: less than a minute', 'Working: 3', 'Queued: 5', 'Blocked: 2'].every(words => partial.includes(words)) && partial.split('The 24 hour figures are not in this answer.').length === 2, partial)
    health = async () => ({ ok: true, json: async () => ({ ...figures, recent24h: { byTool: {} } }) })
    check('T-40 a day without runs says so', text((await openHealth(healthNode)).tree).includes('No runs in the last 24 hours.'))
    health = async () => ({ ok: false, status: 500, json: async () => ({ error: '{"code":"EACCES"}' }) })
    const broken = text((await openHealth(healthNode)).tree)
    check('T-40 a failed call says so in plain words', broken.includes('The health figures could not be loaded.') && !broken.includes('EACCES') && !broken.includes('Loading'), broken)

    // T-60: stalled workers and the last day's work
    const drawerWith = async more => { health = async () => ({ ok: true, json: async () => ({ ...figures, ...more }) }); return (await openHealth(healthNode)).tree }
    const linesOf = tree => all(tree).filter(node => node.type === 'p').map(text)
    const warningsOf = tree => all(tree).filter(node => node.props.role === 'status' && node.props.style?.border?.includes('--warn')).flatMap(linesOf)
    for (const [what, stalled] of [['no stalled list', undefined], ['an empty stalled list', []]]) {
      const tree = await drawerWith({ stalled })
      check(`T-60 ${what} says no workers look stalled`, text(tree).includes('Stalled workersNo workers look stalled.') && warningsOf(tree).length === 0, text(tree))
    }
    const stuck = await drawerWith({ stalled: [{ member: 'Ada', taskId: 'T-12', runMinutes: 95, quietMinutes: 40 }, { member: 'Ada', runMinutes: 95, quietMinutes: 40 }, { member: 'Bob', taskId: 'T-3', runMinutes: 1, quietMinutes: 1 }] })
    check('T-60 each stalled worker has one warning line, with its task when it has one, and one minute is singular', warningsOf(stuck).join('|') === 'Ada on T-12 has been running for 95 minutes and quiet for 40 minutes.|Ada has been running for 95 minutes and quiet for 40 minutes.|Bob on T-3 has been running for 1 minute and quiet for 1 minute.' && !text(stuck).includes('No workers look stalled.'), warningsOf(stuck).join('|'))
    check('T-60 the drawer still shows the other figures', ['Up for: 1 day 3 hours', 'Working: 3', 'claude: 7 of 9 runs succeeded', 'board.json: 2.5 MB'].every(words => text(stuck).includes(words)), text(stuck))
    const ratio = { total: 18, done: 12, cancelled: 2, blocked: 1, inReview: 3, docOrTestOnly: 4, productCode: 8 }
    for (const [what, workHealth, line] of [
      ['no work health', undefined, 'The 24 hour work summary is not in this answer.'],
      ['no 24 hour object', {}, 'The 24 hour work summary is not in this answer.'],
      ['both kinds of work', { workRatio24h: ratio }, 'In the last 24 hours: 12 done, 2 cancelled, 1 blocked, and 3 waiting for you to check. 4 only changed notes or tests. 8 changed the product.'],
      ['product work only', { workRatio24h: { ...ratio, docOrTestOnly: 0 } }, 'In the last 24 hours: 12 done, 2 cancelled, 1 blocked, and 3 waiting for you to check. 0 only changed notes or tests. 8 changed the product.'],
      ['neither kind known', { workRatio24h: { ...ratio, done: 1, docOrTestOnly: 0, productCode: 0 } }, 'In the last 24 hours: 1 done, 2 cancelled, 1 blocked, and 3 waiting for you to check.'],
    ]) { const lines = linesOf(await drawerWith({ workHealth })); check(`T-60 the 24 hour summary with ${what}`, lines.includes(line), lines.join('|')) }

    // T-83: who is on each tool, and how many tasks have their own copy
    const underHeading = (tree, title) => {
      const nodes = all(tree).filter(node => node.type === 'h3' || node.type === 'p'), from = nodes.findIndex(node => node.type === 'h3' && text(node) === title)
      const rest = nodes.slice(from + 1), end = rest.findIndex(node => node.type === 'h3')
      return from < 0 ? 'no such heading' : rest.slice(0, end < 0 ? undefined : end).map(text).join('|')
    }
    const claudeSeats = { total: 4, active: 2, idle: 1, paused: 1, pendingSwitch: 0 }, noTool = { total: 1, active: 0, idle: 1, paused: 0, pendingSwitch: 2 }
    const CLAUDE = 'claude: 4 seats, 2 working, 1 idle, 1 paused, 0 waiting to switch.', NO_TOOL = 'no tool: 1 seat, 0 working, 1 idle, 0 paused, 2 waiting to switch.'
    for (const [what, teamBalance, lines] of [
      ['two tools, one of them no tool', { byTool: { '(none)': noTool, claude: claudeSeats }, pendingSwitches: 2 }, `${CLAUDE}|${NO_TOOL}|Waiting to switch: 2.`],
      ['tools out of order', { byTool: { kimi: claudeSeats, claude: claudeSeats }, pendingSwitches: 0 }, `${CLAUDE}|${CLAUDE.replace('claude', 'kimi')}|Waiting to switch: 0.`],
      ['no number waiting to switch', { byTool: { claude: claudeSeats } }, CLAUDE],
      ['nobody on a tool', { byTool: {}, pendingSwitches: 0 }, 'Nobody is on a tool yet.|Waiting to switch: 0.'],
      ['no balance', undefined, 'The model balance is not in this answer.'],
    ]) {
      const before = healthCalls(), tree = await drawerWith({ teamBalance }), shown = underHeading(tree, 'Model balance')
      check(`T-83 the model balance with ${what}`, shown === lines, shown)
      check(`T-83 the drawer with ${what} asks for health once and shows no raw names`, healthCalls() === before + 1 && !/teamBalance|byTool|pendingSwitch|activeCopies|\(none\)|undefined|\bcli\b|[{}]/.test(text(tree)), text(tree))
    }
    for (const [activeCopies, line] of [
      [0, 'No task has its own copy right now.'],
      [1, '1 task has its own copy of a project right now.'],
      [3, '3 tasks have their own copy of a project right now.'],
      [undefined, 'The copy count is not in this answer.'],
    ]) { const shown = underHeading(await drawerWith({ activeCopies }), 'Copies'); check(`T-83 the copy count when it is ${activeCopies ?? 'missing'}`, shown === line, shown) }

    // T-67: a calm note when most of the last day's sorted work was only notes or tests
    const DRIFT = 'Most of the last day\'s sorted work only changed notes or tests.'
    for (const [what, workHealth, shows] of [
      ['4 of 5', { workRatio24h: { ...ratio, docOrTestOnly: 4, productCode: 1 } }, true],
      ['5 and no product number', { workRatio24h: { ...ratio, docOrTestOnly: 5, productCode: undefined } }, true],
      ['exactly 60%', { workRatio24h: { ...ratio, docOrTestOnly: 3, productCode: 2 } }, false],
      ['only 4 sorted tasks', { workRatio24h: { ...ratio, docOrTestOnly: 4, productCode: 0 } }, false],
      ['4 and 8', { workRatio24h: ratio }, false],
      ['no 24 hour object', {}, false],
      ['no work health', undefined, false],
    ]) {
      const tree = await drawerWith({ workHealth }), notes = all(tree).filter(node => node.type === 'p' && text(node) === DRIFT), lines = linesOf(tree)
      check(`T-67 the paperwork note with ${what} ${shows ? 'shows once' : 'does not show'}`, notes.length === (shows ? 1 : 0) && text(tree).includes(DRIFT) === shows, lines.join('|'))
      if (shows) check(`T-67 the paperwork note with ${what} is a calm amber line right after the summary`, lines[lines.indexOf(DRIFT) - 1].startsWith('In the last 24 hours: ') && notes[0].props.style.color.includes('--warn') && !notes[0].props.role && !notes[0].props.className && warningsOf(tree).length === 0, JSON.stringify(notes[0].props))
    }

    // T-94: a stalled worker's task, the last day's cost and failures, and the report to keep
    {
      const moves = [], rowNode = { props: { close: () => moves.push('close'), go: next => moves.push(next) } }
      health = async () => ({ ok: true, json: async () => ({ ...figures, stalled: [{ member: 'Ada', taskId: 'T-12', runMinutes: 95, quietMinutes: 40 }, { member: 'Bob', runMinutes: 95, quietMinutes: 40 }] }) })
      const rows = all((await openHealth(rowNode)).tree).filter(node => node.type === 'p' && text(node).includes('has been running for')), controls = rows.map(row => all(row).filter(node => node.type === 'button' || node.props?.onClick))
      check('T-94 a stalled worker with a task is one button holding the whole sentence', controls[0].length === 1 && controls[0][0].type === 'button' && text(controls[0][0]) === 'Ada on T-12 has been running for 95 minutes and quiet for 40 minutes.')
      check('T-94 a stalled worker without a task is plain text', controls[1].length === 0 && text(rows[1]) === 'Bob has been running for 95 minutes and quiet for 40 minutes.')
      check('T-94 drawing the rows moves nothing', moves.length === 0)
      controls[0][0].props.onClick()
      check('T-94 pressing the row opens that task and closes the drawer', JSON.stringify(moves) === JSON.stringify([{ tab: 'tasks', task: 'T-12' }, 'close']), JSON.stringify(moves))

      const { draw: drawPage, tree: before } = await openPage({ tasks: [{ id: 'T-12', title: 'Stuck', status: 'in_progress' }] })
      all(before).find(node => node.type === 'button' && text(node) === 'Health').props.onClick()
      const inPage = healthDrawer(drawPage())
      all((await openHealth(inPage)).tree).find(node => node.type === 'button' && text(node).startsWith('Ada on T-12')).props.onClick()
      const after = drawPage(), tasksTab = all(after).find(node => node.type === page.TasksTab)
      check('T-94 on the page itself the drawer shuts and the tasks screen has that task open', !healthDrawer(after) && tasksTab?.props.nav?.task === 'T-12')
      effects = []

      // T-130: the runs that failed in the chosen window, each a way straight to its task
      {
        const FAILED = 'Recent failed runs', now = '2026-12-07T12:00:00.000Z', back = minutes => new Date(Date.parse(now) - minutes * 60000).toISOString()
        const ran = (id, status, minutes, more = {}) => ({ id, name: `${id}-run`, member: 'Ada', status, startedAt: back(minutes + 5), endedAt: back(minutes), parent: { kind: 'board' }, ...more })
        const workers = [ran('w1', 'failed', 5, { taskId: 'T-12', failedWhy: 'limit' }), ran('w2', 'done', 4, { taskId: 'T-13' }), ran('w3', 'failed', 90, { member: 'Bob', taskId: 'T-3', failedWhy: 'other' }), ran('w4', 'lost', 30, { member: undefined, taskId: 'T-4' }), ran('w5', 'failed', 2, { member: 'Cy', failedWhy: 'sign-in' }), ran('w6', 'failed', 3000, { taskId: 'T-6', failedWhy: 'not-found' }), ran('w7', 'running', 1, { taskId: 'T-7', endedAt: undefined }), ran('w8', 'stopped', 1, { taskId: 'T-8' }), ran('w9', 'failed', 1, { name: 'Queen', member: 'Queen', taskId: 'T-9' })]
        const fresh = () => { const moves = []; return { moves, node: { props: { close: () => moves.push('close'), go: next => moves.push(next), workers, now } } } }
        const sectionOf = tree => all(tree).find(node => node.props['data-k'] === 'failed-runs'), rowsOf = tree => sectionOf(tree)?.children.filter(Boolean) ?? []
        health = async () => ({ ok: true, json: async () => figures })
        for (const [what, node] of [['no runs handed over', rowNode], ['no failed run among the runs', { props: { ...rowNode.props, workers: [workers[1], workers[6], workers[7]], now } }], ['an empty list from the server', undefined]]) {
          const tree = node ? (await openHealth(node)).tree : await (async () => { health = async () => ({ ok: true, json: async () => ({ ...figures, failedRuns: [] }) }); return (await openHealth(fresh().node)).tree })()
          check(`T-130 ${what} says no runs failed, with no warning box`, underHeading(tree, FAILED) === 'No runs failed in the last 24 hours.' && !sectionOf(tree), underHeading(tree, FAILED))
        }
        health = async () => ({ ok: true, json: async () => figures })
        const day = fresh(), opened = await openHealth(day.node)
        check('T-130 the failed runs of the last 24 hours are listed, the latest first, with why when that is known', underHeading(opened.tree, FAILED) === 'Cy failed 2m 00s ago: sign-in.|Ada on T-12 failed 5m 00s ago: usage limit.|w4-run on T-4 failed 30m 00s ago: lost when DSH restarted.|Bob on T-3 failed 1h 30m ago.', underHeading(opened.tree, FAILED))
        check('T-130 the list sits in the amber box, under Stalled workers', sectionOf(opened.tree).props.style.border === '1px solid var(--warn)' && text(opened.tree).indexOf('Stalled workers') < text(opened.tree).indexOf(FAILED) && text(opened.tree).indexOf(FAILED) < text(opened.tree).indexOf('Model balance'))
        const controls = rowsOf(opened.tree).map(row => all(row).filter(node => node.type === 'button' || node.props?.onClick))
        check('T-130 a failed run with a task is one button holding the whole sentence', controls[1].length === 1 && controls[1][0].type === 'button' && controls[1][0].props.className === 'crew-link' && text(controls[1][0]) === 'Ada on T-12 failed 5m 00s ago: usage limit.' && controls[1][0].props.title === 'Open T-12')
        check('T-130 a failed run without a task is plain text', controls[0].length === 0 && text(rowsOf(opened.tree)[0]) === 'Cy failed 2m 00s ago: sign-in.')
        check('T-130 drawing the failed runs moves nothing', day.moves.length === 0)
        controls[1][0].props.onClick()
        check('T-130 pressing a failed run opens its task and closes the drawer', JSON.stringify(day.moves) === JSON.stringify([{ tab: 'tasks', task: 'T-12' }, 'close']), JSON.stringify(day.moves))
        check('T-130 the stalled workers are still told apart from the failed runs', underHeading(opened.tree, 'Stalled workers') === 'No workers look stalled.')

        const windowButton = (tree, label) => all(tree).find(node => node.type === 'button' && text(node) === label)
        windowButton(opened.tree, '1h').props.onClick(); await run(); let narrowed = opened.draw(); await run(); narrowed = opened.draw()
        check('T-130 the 1h window keeps only the runs that failed in the last hour', underHeading(narrowed, FAILED) === 'Cy failed 2m 00s ago: sign-in.|Ada on T-12 failed 5m 00s ago: usage limit.|w4-run on T-4 failed 30m 00s ago: lost when DSH restarted.', underHeading(narrowed, FAILED))
        windowButton(narrowed, '7d').props.onClick(); await run(); let wide = opened.draw(); await run(); wide = opened.draw()
        check('T-130 the 7d window brings back the older ones', underHeading(wide, FAILED).endsWith('Bob on T-3 failed 1h 30m ago.|Ada on T-6 failed 50h 00m ago: tool not found.') && rowsOf(wide).length === 5, underHeading(wide, FAILED))
        store.delete('dsh-crew-health-window:main') // the 7d pressed above is kept for this collective; what follows is about a drawer opened as new
        const quiet = { props: { ...fresh().node.props, workers: [workers[5]] } }
        check('T-130 a window with no failed run names that window', underHeading((await openHealth(quiet)).tree, FAILED) === 'No runs failed in the last 24 hours.')

        // the server's own list, when its answer carries one, is used as it is
        health = async () => ({ ok: true, json: async () => ({ ...figures, failedRuns: [{ id: 'x1', member: 'Dee', taskId: 'T-40', endedAt: back(10), reason: 'model' }, null, { id: 'x2', name: 'lone-run', endedAt: back(1), failedWhy: 'odd-new-kind' }, { id: 'x3', member: 'Eve', taskId: 'T-41' }] }) })
        const sent = fresh(), fromServer = await openHealth(sent.node)
        check('T-130 a list in the health answer is shown and not the runs on the page', underHeading(fromServer.tree, FAILED) === 'lone-run failed 1m 00s ago: odd new kind.|Dee on T-40 failed 10m 00s ago: model name.|Eve on T-41 failed.', underHeading(fromServer.tree, FAILED))
        all(rowsOf(fromServer.tree)[1]).find(node => node.type === 'button').props.onClick()
        health = async () => ({ ok: true, json: async () => ({ ...figures, failedRuns: [{ id: 'q1', name: 'Queen', member: 'Queen', taskId: 'T-50', endedAt: back(1) }, { id: 'x1', member: 'Dee', taskId: 'T-40', endedAt: back(10) }] }) })
        check('T-130 the Queen\'s own runs are left out of the server\'s list too', underHeading((await openHealth(fresh().node)).tree, FAILED) === 'Dee on T-40 failed 10m 00s ago.')
        check('T-130 its rows open their tasks the same way', JSON.stringify(sent.moves) === JSON.stringify([{ tab: 'tasks', task: 'T-40' }, 'close']), JSON.stringify(sent.moves))
        health = async () => ({ ok: true, json: async () => ({ ...figures, failedRuns: 'none' }) })
        check('T-130 a field that is not a list falls back to the runs on the page', rowsOf((await openHealth(fresh().node)).tree).length === 4)

        health = async () => ({ ok: true, json: async () => figures })
        const crowd = { props: { ...fresh().node.props, workers: Array.from({ length: 11 }, (_, at) => ran(`c${at}`, 'failed', at + 1, { taskId: `T-${at}` })) } }, crowded = (await openHealth(crowd)).tree
        check('T-130 only the latest eight are drawn, and the rest are counted', all(sectionOf(crowded)).filter(node => node.type === 'button').length === 8 && underHeading(crowded, FAILED).endsWith('|And 3 more.') && underHeading(crowded, FAILED).startsWith('Ada on T-0 failed 1m 00s ago.'), underHeading(crowded, FAILED))
        health = async () => ({ ok: false, status: 500, json: async () => ({}) })
        check('T-130 when the figures cannot be loaded no failed runs are claimed', !text((await openHealth(fresh().node)).tree).includes(FAILED))

        health = async () => ({ ok: true, json: async () => figures })
        const { draw: drawPage, tree: before } = await openPage({ now, tasks: [{ id: 'T-12', title: 'Broke', status: 'blocked' }], workers: workers.map(worker => ({ root: worker.id, ...worker })) })
        all(before).find(node => node.type === 'button' && text(node) === 'Health').props.onClick()
        const inPage = healthDrawer(drawPage())
        check('T-130 the page hands the drawer its runs and its clock', inPage.props.workers.length === 8 && inPage.props.now === now, String(inPage.props.workers?.length))
        all((await openHealth(inPage)).tree).find(node => node.type === 'button' && text(node).startsWith('Ada on T-12 failed')).props.onClick()
        const after = drawPage()
        check('T-130 on the page itself a failed run shuts the drawer and opens its task', !healthDrawer(after) && all(after).find(node => node.type === page.TasksTab)?.props.nav?.task === 'T-12')
        effects = []
      }

      const dayOf = async recent24h => underHeading(await drawerWith({ recent24h }), 'Last 24 hours, by tool')
      const byTool = figures.recent24h.byTool, PLAIN = 'claude: 7 of 9 runs succeeded|grok: 0 of 1 run succeeded'
      for (const [what, recent24h, lines] of [
        ['cost and reasons', { costUsd: 1.25, byReason: { limit: 2, 'sign-in': 1, disk: 0 }, byTool: { claude: { runs: 9, done: 7, costUsd: 1.25, byReason: { limit: 2, model: 0 } }, grok: { runs: 1, done: 0, costUsd: 0, byReason: { 'sign-in': 1 } } } },
          'claude: 7 of 9 runs succeeded. Spent $1.25. Failures: 2 usage limit.|grok: 0 of 1 run succeeded. Failures: 1 sign-in.|Spent $1.25 in the last 24 hours.|Failures in the last 24 hours: 2 usage limit, 1 sign-in.'],
        ['every reason in plain words', { byTool, byReason: { limit: 1, 'sign-in': 2, session: 3, other: 4, disk: 5, 'not-found': 6, model: 7, connection: 8, unknown: 9, 'some-new-kind': 10 } },
          `${PLAIN}|Failures in the last 24 hours: 1 usage limit, 2 sign-in, 3 saved session, 4 another reason, 5 disk full, 6 tool not found, 7 model name, 8 connection, 9 unrecognised error, 10 some new kind.`],
        ['neither', { byTool }, PLAIN],
        ['zeros', { costUsd: 0, byReason: { limit: 0 }, byTool: { claude: { ...byTool.claude, costUsd: 0, byReason: { limit: 0 } }, grok: { ...byTool.grok, byReason: {} } } }, PLAIN],
        ['a cost that is not a number', { costUsd: '1.25', byTool: { claude: { ...byTool.claude, costUsd: null }, grok: { ...byTool.grok, costUsd: '2' } } }, PLAIN],
        ['no runs', { costUsd: 0, byReason: {}, byTool: {} }, 'No runs in the last 24 hours.'],
        ['no figures', undefined, 'The 24 hour figures are not in this answer.'],
      ]) { const shown = await dayOf(recent24h); check(`T-94 the last day by tool with ${what}`, shown === lines, shown) }

      const drawerFetch = globalThis.fetch, urlBefore = { create: URL.createObjectURL, revoke: URL.revokeObjectURL }, saved = [], exports = []
      const control = tree => all(tree).filter(node => text(node) === 'Download health report' && node.props.onClick)
      let answerExport
      globalThis.fetch = async (url, options) => /health\/export/.test(url) ? (exports.push({ url, options }), answerExport()) : drawerFetch(url, options)
      globalThis.document.createElement = () => { const link = { click: () => saved.push({ href: link.href, name: link.download }) }; return link }
      URL.createObjectURL = blob => `blob:${blob}`; URL.revokeObjectURL = () => {}
      const file = disposition => async () => ({ ok: true, headers: new Headers(disposition ? { 'content-disposition': disposition } : {}), blob: async () => 'report' })
      try {
        const opened = await openHealth(rowNode)
        health = async () => ({ ok: false, status: 500, json: async () => ({}) })
        const failing = await openHealth(rowNode)
        check('T-94 the download shows while the figures load, when they show and when they fail', [opened.first, opened.tree, failing.tree].every(tree => control(tree).length === 1) && text(failing.tree).includes('The health figures could not be loaded.'))
        check('T-94 its address is the export of the open collective', control(opened.tree)[0].props.href === '/crew/api/health/export?c=main&hours=24', control(opened.tree)[0].props.href)
        check('T-94 opening the drawer never asks for the export', exports.length === 0)
        moves.length = 0
        const press = async view => { let stopped = false; control(view.draw())[0].props.onClick({ preventDefault: () => { stopped = true } }); await settle(); return stopped }
        answerExport = file('attachment; filename="health-main.json"')
        const stopped = await press(opened)
        check('T-94 pressing it asks once for that address with the page header, and the browser does not go there', stopped && exports.length === 1 && exports[0].url === '/crew/api/health/export?c=main&hours=24' && exports[0].options.headers['x-crew-request'] === '1', JSON.stringify(exports))
        check('T-94 the file is saved under the name the server gave', JSON.stringify(saved) === JSON.stringify([{ href: 'blob:report', name: 'health-main.json' }]), JSON.stringify(saved))
        answerExport = file(''); await press(opened)
        check('T-94 without a name from the server it is saved under a plain one', saved[1]?.name === 'collective-health.json', saved[1]?.name)
        const FAILED = 'The health report could not be downloaded.'
        for (const [what, reply] of [['refused', async () => ({ ok: false, status: 403, headers: new Headers() })], ['lost', async () => { throw new TypeError('Failed to fetch') }]]) {
          answerExport = reply; await press(opened)
          const told = text(opened.draw())
          check(`T-94 a ${what} download says so in one plain sentence and the drawer stays open`, told.split(FAILED).length === 2 && !told.includes('Failed to fetch') && saved.length === 2 && moves.length === 0, told)
        }
        answerExport = file(''); await press(opened)
        check('T-94 a later download that works takes the sentence away', saved.length === 3 && !text(opened.draw()).includes(FAILED))
        globalThis.document.baseURI = 'http://box/ui/'
        check('T-94 a page under a prefix keeps it in the address', control(opened.draw())[0].props.href === '/ui/crew/api/health/export?c=main&hours=24')
      } finally { globalThis.document.baseURI = 'http://box/'; globalThis.fetch = drawerFetch; delete globalThis.document.createElement; URL.createObjectURL = urlBefore.create; URL.revokeObjectURL = urlBefore.revoke }
    }

    // T-101: the last hour, day or week in the health drawer
    {
      const healthUrls = () => asked.filter(url => /\/health\?/.test(url)), since = healthUrls().length, lookedFor = () => healthUrls().slice(since).map(url => new URL(url, 'http://box').searchParams.get('hours')).join()
      const windowButton = (tree, label) => all(tree).find(node => node.type === 'button' && text(node) === label)
      const pressed = tree => ['1h', '24h', '7d'].filter(label => windowButton(tree, label)?.props['aria-pressed'] === true).join()
      const reportOf = tree => all(tree).find(node => node.type === 'a' && text(node) === 'Download health report').props.href
      const pick = (view, label) => windowButton(view.draw(), label).props.onClick()
      const work = { workRatio24h: { done: 6, cancelled: 0, blocked: 1, inReview: 2, docOrTestOnly: 5, productCode: 1 } }
      const answerOf = (runs, more = {}) => ({ ok: true, json: async () => ({ ...figures, workHealth: work, recent24h: { costUsd: 1.25, byReason: { limit: 2 }, byTool: { claude: { runs, done: 1 } } }, ...more }) })
      const sentences = (heading, last, whose) => [heading, `In the ${last}: 6 done, 0 cancelled, 1 blocked, and 2 waiting for you to check. 5 only changed notes or tests. 1 changed the product.`, `Most of the ${whose} sorted work only changed notes or tests.`, `${heading}, by tool`, `Spent $1.25 in the ${last}.`, `Failures in the ${last}: 2 usage limit.`]
      const shows = (tree, words) => words.every(line => all(tree).some(node => ['p', 'h3'].includes(node.type) && text(node) === line))
      const DAY = sentences('Last 24 hours', 'last 24 hours', 'last day\'s')

      health = async () => answerOf(24); backupCalls.length = 0
      const view = await openHealth(healthNode)
      check('T-101 the drawer opens on 24h, with that one button pressed', pressed(view.first) === '24h' && pressed(view.tree) === '24h' && ['1h', '7d'].every(label => windowButton(view.tree, label).props['aria-pressed'] === false))
      check('T-101 opening asks once with hours=24 and names the collective', lookedFor() === '24' && /[?&]c=main(&|$)/.test(healthUrls().at(-1)), healthUrls().at(-1))
      check('T-101 the 24 hour sentences are as they were', shows(view.tree, DAY), text(view.tree))
      await poll(); well.draw(); await run(); view.draw(); await run(); pick(view, '24h'); await settle()
      check('T-101 a refresh, or pressing the chosen window, does not ask again', lookedFor() === '24', lookedFor())
      for (const [label, hours, ...words] of [['1h', 1, 'Last 1 hour', 'last 1 hour', 'last 1 hour\'s'], ['7d', 168, 'Last 7 days', 'last 7 days', 'last 7 days\''], ['24h', 24, 'Last 24 hours', 'last 24 hours', 'last day\'s']]) {
        const before = lookedFor()
        health = async () => answerOf(hours); pick(view, label)
        const waiting = view.draw(); await run(); const tree = view.draw(); await run()
        check(`T-101 choosing ${label} asks once for hours=${hours}`, lookedFor() === `${before},${hours}` && pressed(tree) === label, lookedFor())
        check(`T-101 no older figures stand under ${label} while its own load`, pressed(waiting) === label && text(waiting).includes('Loading the figures…') && !text(waiting).includes('runs succeeded'), text(waiting))
        check(`T-101 the ${label} sentences and figures are of that window`, shows(tree, sentences(...words)) && text(tree).includes(`claude: 1 of ${hours} `) && (hours === 24 || !/24 hour|last day/.test(text(tree))), text(tree))
        check(`T-101 the download address follows ${label}`, reportOf(tree) === `/crew/api/health/export?c=main&hours=${hours}`, reportOf(tree))
      }
      check('T-101 changing the window never asks for the backups again', backupCalls.length === 1, String(backupCalls.length))

      for (const [label, missing] of [['1h', '1 hour'], ['7d', '7 day']]) {
        health = async () => answerOf(1, { workHealth: undefined, recent24h: undefined }); pick(view, label); await settle()
        check(`T-101 figures missing from the ${label} answer are named by that window`, shows(view.draw(), [`The ${missing} work summary is not in this answer.`, `The ${missing} figures are not in this answer.`]), text(view.draw()))
        health = async () => answerOf(1, { recent24h: { byTool: {} } }); pick(view, '24h'); pick(view, label); await settle()
        check(`T-101 a ${label} window without runs says so`, text(view.draw()).includes(label === '1h' ? 'No runs in the last 1 hour.' : 'No runs in the last 7 days.'), text(view.draw()))
      }

      const slowAnswer = () => { let answer; const wait = new Promise(resolve => { answer = resolve }); return { wait, answer } }
      for (const [what, early] of [['answer', answerOf(111)], ['failure', { ok: false, status: 500, json: async () => ({}) }]]) {
        const hour = slowAnswer(), week = slowAnswer(), raced = await openHealth(healthNode)
        health = () => hour.wait; pick(raced, '1h')
        health = () => week.wait; pick(raced, '7d')
        week.answer(answerOf(777)); await settle(); hour.answer(early); await settle()
        const tree = raced.draw()
        check(`T-101 a slow ${what} for an earlier window does not replace the later one`, pressed(tree) === '7d' && text(tree).includes('claude: 1 of 777 ') && !/of 111 |could not be loaded/.test(text(tree)), text(tree))
      }

      const FAILED = 'The health figures could not be loaded. Close this and open it again to try once more.'
      health = async () => ({ ok: false, status: 500, json: async () => ({}) }); pick(view, '24h'); await settle()
      check('T-101 a failed window says the same plain sentence and keeps the switch', text(view.draw()).includes(FAILED) && pressed(view.draw()) === '24h', text(view.draw()))
      health = async () => answerOf(24); pick(view, '24h'); await settle()
      check('T-101 pressing it again tries again and takes the sentence away', !text(view.draw()).includes(FAILED) && shows(view.draw(), DAY), text(view.draw()))
    }

    // T-76: the Health button in the top bar, marked from the state alone
    const topHealth = tree => all(all(tree).find(node => node.props?.className === 'crew-top')).filter(node => node.type === 'button' && text(node) === 'Health')
    const marksOf = node => all(node).filter(part => part.type === 'span')
    const STALLED = 'a worker looks stalled', PAPERWORK = 'most of the day\'s sorted work only changed notes or tests'
    const ada = { member: 'Ada', taskId: 'T-12', runMinutes: 95, quietMinutes: 40 }, sorted = (docOrTestOnly, productCode) => ({ ...ratio, docOrTestOnly, productCode })
    const callsBefore = healthCalls()
    for (const [what, workHealth, name] of [
      ['one stalled worker', { stalled: [ada], workRatio24h: sorted(0, 0) }, `Health: ${STALLED}`],
      ['4 of 5 on paperwork', { stalled: [], workRatio24h: sorted(4, 1) }, `Health: ${PAPERWORK}`],
      ['both at once', { stalled: [ada], workRatio24h: sorted(4, 1) }, `Health: ${STALLED}, and ${PAPERWORK}`],
      ['exactly 60% paperwork', { stalled: [], workRatio24h: sorted(3, 2) }, undefined],
      ['only 4 sorted tasks', { stalled: [], workRatio24h: sorted(4, 0) }, undefined],
      ['a quiet day', { stalled: [], workRatio24h: ratio }, undefined],
      ['no work health', undefined, undefined],
    ]) {
      const { draw, tree } = await openPage({ workHealth }), found = topHealth(tree), marks = marksOf(found[0])
      check(`T-76 ${what}: one Health button, ${name ? 'with one amber mark and a name that says why' : 'with no mark'}`, found.length === 1 && found[0].props['aria-label'] === name && marks.length === (name ? 1 : 0) && marks.every(mark => mark.props.className === 'crew-dot' && mark.props['data-s'] === 'stopped'), JSON.stringify(found))
      await poll(); draw(); await run()
      check(`T-76 ${what}: the button and a refresh never ask for health`, healthCalls() === callsBefore, String(healthCalls()))
      found[0].props.onClick()
      const opened = draw()
      check(`T-76 ${what}: the button opens the health drawer`, Boolean(healthDrawer(opened)))
      topHealth(opened)[0].props.onClick()
      check(`T-76 ${what}: pressing it again closes the drawer`, !healthDrawer(draw()))
    }
    const marked = await openPage({ workHealth: { stalled: [ada], workRatio24h: sorted(4, 1) } })
    all(marked.tree).find(node => node.type === 'button' && text(node) === 'Settings').props.onClick()
    const inSettings = healthButton(mount(page.SettingsPop)(all(marked.draw()).find(node => node.type === page.SettingsPop).props)); effects = []
    check('T-76 the Collective health button in Settings carries no mark', Boolean(inSettings) && marksOf(inSettings).length === 0)

    // T-60: what the page asks the server after a refresh, and after a change of collective
    const stateAsks = () => asked.filter(url => /\/state\?/.test(url)), lastAsk = () => new URL(stateAsks().at(-1), 'http://box/').searchParams
    const linked = await openPage({ tag: 'tag-one' })
    const homeOf = tree => all(tree).find(node => node.type === page.Home)
    check('T-60 the first look asks for everything', !lastAsk().has('since'), stateAsks().at(-1))
    served = { same: true, tag: 'tag-one' }
    const beforeRefresh = stateAsks().length
    homeOf(linked.tree).props.refresh()
    const during = linked.draw(); await run()
    check('T-60 a refresh asks at once, with the tag already received', stateAsks().length === beforeRefresh + 1 && lastAsk().get('since') === 'tag-one', stateAsks().at(-1))
    check('T-60 a refresh keeps the page that is shown, before and after the answer', Boolean(homeOf(during)) && Boolean(homeOf(linked.draw())))
    const sinces = []
    for (let n = 0; n < 20; n++) { await poll(); sinces.push(lastAsk().has('since')) }
    check('T-60 after 20 unchanged answers, the refresh among them, everything is asked for', sinces.slice(0, 19).every(Boolean) && sinces[19] === false, sinces.join())
    served = { ...base, tag: 'tag-two' }; await poll(); await poll()
    check('T-60 a changed state brings the next tag', lastAsk().get('since') === 'tag-two', stateAsks().at(-1))
    served = { ...base, company: 'second', tag: 'tag-second' }
    homeOf(linked.draw()).props.change('second')
    check('T-60 a change of collective goes back to linking', text(linked.draw()).includes('Linking to the collective…'))
    await run()
    check('T-60 and asks for everything, without the tag of the collective before', lastAsk().get('c') === 'second' && !lastAsk().has('since'), stateAsks().at(-1))
    check('T-60 and shows the other collective', homeOf(linked.draw())?.props.state.company === 'second')
    served = { ...base, tag: 'tag-main' }
    all(linked.draw()).find(node => node.type === 'button' && node.props.className === 'crew-nav' && text(node).includes('Queen')).props.onClick()
    all(linked.draw()).find(node => node.type === page.BuilderTab).props.change('main')
    linked.draw(); await run()
    check('T-60 opening a collective the Queen made sends no old tag either', lastAsk().get('c') === 'main' && !lastAsk().has('since'), stateAsks().at(-1))

    // T-67: an action stays with the collective that was open when it started, whatever is opened while it waits
    {
      const fetchBefore = globalThis.fetch, sent = [], held = {}
      globalThis.fetch = async (url, options = {}) => {
        const at = new URL(url, 'http://box/'), path = at.pathname.replace('/crew/api/', ''), method = options.method ?? 'GET'
        if (path === 'state') { served = { ...base, company: at.searchParams.get('c'), tag: '' }; return fetchBefore(url, options) }
        const call = `${method} ${path}`
        sent.push(`${call} ${at.searchParams.get('c')}`)
        if (held[call]) await held[call]
        return { ok: true, json: async () => path === 'import' ? { id: 'loaded', name: 'Loaded' } : path === 'backups' && method === 'GET' ? { backups: [] } : { filename: 'board-9.json', summary: 'Done.' } }
      }
      const gate = () => { let open; const wait = new Promise(resolve => { open = resolve }); return { wait, open } }
      const turns = async () => { for (let turn = 0; turn < 3; turn++) await settle() }
      const switchTo = async id => { homeOf(linked.draw()).props.change(id); linked.draw(); await run() }
      const settingsOf = more => { const render = mount(page.SettingsPop); return render({ state: { ...base, ...more }, refresh() {}, change() {}, close() {}, openCopies() {}, openHealth() {} }) }
      const press = (tree, words) => all(tree).find(node => node.type === 'button' && text(node) === words).props.onClick()
      try {
        const file = gate(), picker = all(settingsOf()).find(node => node.type === 'input' && node.props.type === 'file')
        picker.props.onChange({ target: { files: [{ text: () => file.wait }], value: 'x' } })
        await switchTo('second')
        check('T-67 nothing is loaded while the file is still being read', sent.length === 0, sent.join())
        file.open('{"name":"Loaded"}'); await turns()
        check('T-67 a file goes to the collective that was open when it was chosen', sent.join() === 'POST import main', sent.join())
        homeOf(linked.draw()).props.refresh(); linked.draw(); await run()
        check('T-67 a refresh after the switch asks for the new collective', lastAsk().get('c') === 'second', stateAsks().at(-1))
        await poll()
        check('T-67 and so does the usual look after it', lastAsk().get('c') === 'second', stateAsks().at(-1))

        await switchTo('main'); sent.length = 0
        const saved = gate(); held['PUT settings'] = saved.wait
        press(settingsOf({ settings: { notifyUrl: 'https://ntfy.sh/x' } }), 'Send a test')
        await switchTo('second'); saved.open(); await turns()
        check('T-67 a test message saves and sends in the collective it was pressed in', sent.join() === 'PUT settings main,POST settings/notify-test main', sent.join())

        await switchTo('main')
        const drawn = await openHealth({ props: { close() {} } }), made = gate(); held['POST backups'] = made.wait; sent.length = 0
        press(drawn.tree, 'Back up board now')
        await switchTo('second'); made.open(); await turns()
        check('T-67 a backup and the list after it stay with the collective it was pressed in', sent.join() === 'POST backups main,GET backups main', sent.join())
        await switchTo('main')
      } finally { globalThis.fetch = fetchBefore }
    }

    // T-47: the backups in the health drawer
    const reply = value => ({ ok: true, json: async () => value }), refused = { ok: false, status: 500, json: async () => ({ error: '{"code":"EACCES"}' }) }
    const older = { filename: 'board-1.json', sizeBytes: 41984, createdAt: '2026-12-22T09:05:00.000Z' }, newer = { filename: 'board-2.json', sizeBytes: 2621440, createdAt: '2026-12-23T09:05:00.000Z' }, fresh = { filename: 'board-3.json', sizeBytes: 900, createdAt: '2026-12-24T09:05:00.000Z' }
    const BACK_UP = 'Back up board now', backUpButton = (tree, words = BACK_UP) => all(tree).find(node => node.type === 'button' && text(node) === words)
    const methods = () => backupCalls.map(call => call.method).join(), figuresShown = words => ['Up for: 1 day 3 hours', 'Working: 3', 'board.json: 2.5 MB'].every(part => words.includes(part))
    const inOrder = (words, ...names) => names.every((name, at) => words.includes(name) && (!at || words.indexOf(names[at - 1]) < words.indexOf(name)))
    health = async () => reply(figures)
    backupCalls.length = 0
    await poll(); well.draw(); await run()
    check('T-47 the ordinary refresh never asks for backups', backupCalls.length === 0)
    let kept = [older, newer]
    backups = async method => { if (method === 'POST') { kept = [...kept, fresh]; return reply(fresh) } return reply({ backups: kept }) }
    let view = await openHealth(healthNode), seenWords = text(view.tree)
    check('T-47 opening health asks once for the backups, with the owner header', methods() === 'GET' && backupCalls[0].headers['x-crew-request'] === '1', methods())
    check('T-47 the backups show newest first, each with its size and time', inOrder(seenWords, 'board-2.json: 2.5 MB, ', 'board-1.json: 41 KB, ') && /board-1\.json: 41 KB, .*\d:\d\d/.test(seenWords) && !seenWords.includes('2026-12-22T'), seenWords)
    const press = backUpButton(view.tree).props.onClick
    press(); press()
    const busy = backUpButton(view.draw(), 'Backing up…')
    check('T-47 the button is busy while a backup is made', busy?.props.disabled === true && !backUpButton(view.draw()))
    busy?.props.onClick(); await settle()
    check('T-47 pressing it several times makes one backup, sent with no body, and then asks for the list again', methods() === 'GET,POST,GET' && backupCalls[1].body === undefined, methods())
    seenWords = text(view.draw())
    check('T-47 the new backup leads the list and the button is ready again', inOrder(seenWords, 'board-3.json: 900 bytes, ', 'board-2.json', 'board-1.json') && seenWords.split('board-3.json').length === 2 && backUpButton(view.draw()).props.disabled === false, seenWords)
    backups = async method => method === 'POST' ? refused : reply({ backups: [older] })
    view = await openHealth(healthNode); backUpButton(view.tree).props.onClick(); await settle()
    seenWords = text(view.draw())
    check('T-47 a failed backup says so in plain words and keeps the figures and the list', seenWords.includes('The board could not be backed up.') && figuresShown(seenWords) && seenWords.includes('board-1.json') && !/EACCES|500/.test(seenWords) && backUpButton(view.draw()).props.disabled === false, seenWords)
    backups = async () => refused
    seenWords = text((await openHealth(healthNode)).tree)
    check('T-47 a failed list says so in plain words and keeps the figures', seenWords.includes('The list of backups could not be loaded.') && figuresShown(seenWords) && !/EACCES|500|no backups yet/.test(seenWords), seenWords)
    let late
    backups = method => method === 'POST' ? Promise.resolve(refused) : new Promise(resolve => { late = resolve })
    view = await openHealth(healthNode)
    backups = async method => reply(method === 'POST' ? fresh : { backups: [fresh, older] })
    backUpButton(view.tree).props.onClick(); await settle(); late(reply({ backups: [older] })); await settle()
    check('T-47 a slow first list does not hide the new backup', text(view.draw()).includes('board-3.json'), text(view.draw()))

    // T-53: an old backup error does not outlive a good backup
    const LIST_FAILED = 'The list of backups could not be loaded. Close this and open it again to try once more.', SAVE_FAILED = 'The board could not be backed up. Try again in a moment.'
    const slow = () => { let answer; const wait = new Promise(resolve => { answer = resolve }); return { wait, answer } }
    let list = slow(), save = slow()
    backups = method => method === 'POST' ? save.wait : list.wait
    view = await openHealth(healthNode); backUpButton(view.tree).props.onClick()
    list.answer(refused); await settle()
    check('T-53 a list that fails while a backup is being made says so', text(view.draw()).includes(LIST_FAILED), text(view.draw()))
    backups = async () => reply({ backups: [fresh, older] }); save.answer(reply(fresh)); await settle()
    seenWords = text(view.draw())
    check('T-53 the good backup then clears that error and is shown', !seenWords.includes('could not be') && seenWords.includes('board-3.json'), seenWords)
    backups = async () => refused
    view = await openHealth(healthNode)
    check('T-53 a failed list shows its error', text(view.draw()).includes(LIST_FAILED))
    list = slow(); backups = method => method === 'POST' ? Promise.resolve(reply(fresh)) : list.wait
    backUpButton(view.draw()).props.onClick(); await settle()
    seenWords = text(view.draw())
    check('T-53 a later good backup clears it before the new list is in', !seenWords.includes('could not be') && seenWords.includes('board-3.json'), seenWords)
    list = slow(); view = await openHealth(healthNode)
    backups = async method => reply(method === 'POST' ? fresh : { backups: [fresh, older] })
    backUpButton(view.tree).props.onClick(); await settle(); list.answer(refused); await settle()
    seenWords = text(view.draw())
    check('T-53 a slow list that fails after the good backup does not bring the error back', !seenWords.includes('could not be') && seenWords.includes('board-3.json'), seenWords)
    list = slow(); backups = method => method === 'POST' ? Promise.resolve(refused) : list.wait
    view = await openHealth(healthNode); backUpButton(view.tree).props.onClick(); await settle(); list.answer(refused); await settle()
    check('T-53 a failed backup keeps its own words when the list fails too', text(view.draw()).includes(SAVE_FAILED), text(view.draw()))

    // T-53: checking one backup
    const odd = { filename: 'board 4?.json', sizeBytes: 900, createdAt: '2026-12-21T09:05:00.000Z' }, posts = []
    let verified = slow()
    const healthFetch = globalThis.fetch
    globalThis.fetch = async (url, options) => /\/(verify|clean-build)\?/.test(url) ? (posts.push({ url, ...options }), verified.wait) : healthFetch(url, options)
    backups = async () => reply({ backups: [newer, older, odd] })
    view = await openHealth(healthNode)
    const verifyButtons = () => all(view.draw()).filter(node => node.type === 'button' && text(node) === 'Verify')
    const verifyOf = name => verifyButtons().find(node => node.props['aria-label'] === `Verify ${name}`)
    const rowText = name => text(all(view.draw()).find(node => node.type === 'div' && node.props.key === name))
    const CHECK_FAILED = 'That backup could not be checked. Try again in a moment.', summary = 'This backup is good: 212 tasks, 3 approvals, 4 goals, 2 projects and 5 routines.'
    const otherBefore = rowText('board-1.json')
    check('T-53 each backup has a Verify button named after its file', verifyButtons().length === 3 && [newer, older, odd].every(backup => verifyOf(backup.filename)))
    const verifyPress = verifyOf('board-2.json').props.onClick
    verifyPress(); verifyPress()
    check('T-53 only the backup being checked is busy', verifyOf('board-2.json').props.disabled === true && verifyOf('board-1.json').props.disabled === false && backUpButton(view.draw()).props.disabled === false)
    check('T-53 Verify sends one request for that file, with the owner header and no body', posts.length === 1 && posts[0].method === 'POST' && posts[0].url.startsWith('/crew/api/backups/board-2.json/verify?') && posts[0].headers['x-crew-request'] === '1' && posts[0].body === undefined, JSON.stringify(posts))
    verified.answer(reply({ ok: true, summary })); await settle()
    check('T-53 the result stands by that backup, and the other is unchanged', rowText('board-2.json').includes(summary) && rowText('board-1.json') === otherBefore && verifyOf('board-2.json').props.disabled === false, rowText('board-2.json'))
    verified = slow(); verifyOf('board-1.json').props.onClick(); verified.answer(refused); await settle()
    check('T-53 a failed check says so in plain words, and each backup keeps its own result', rowText('board-1.json').includes(CHECK_FAILED) && !/EACCES|500/.test(text(view.draw())) && rowText('board-2.json').includes(summary) && !text(view.draw()).includes(SAVE_FAILED), text(view.draw()))
    verified = slow(); verifyOf(odd.filename).props.onClick(); verified.answer(reply({ ok: false, summary: 'This backup cannot be read.' })); await settle()
    check('T-53 an odd filename stays one part of the path', posts.at(-1).url.startsWith('/crew/api/backups/board%204%3F.json/verify?'), posts.at(-1).url)
    check('T-53 a bad backup shows its summary as a plain note', rowText(odd.filename).includes('This backup cannot be read.') && !all(view.draw()).some(node => node.props.className === 'crew-error' && text(node).includes('cannot be read')))

    // T-53: cleaning idle build folders
    const CLEAN = 'Clean idle build folders', cleanedWords = 'Cleaned 3 idle build folders and freed 1,240 MB.'
    copies = async () => reply({ copies: [], measuredAt: '2026-12-23T14:59:00.000Z', scanning: false })
    const cleanRender = mount(page.CopiesPop), cleanDraw = () => cleanRender(fromSettings.props), cleanButton = () => all(cleanDraw()).find(node => node.type === 'button' && text(node) === CLEAN)
    effects = []; cleanDraw(); await run()
    const copyCallsBefore = copyCalls()
    posts.length = 0; verified = slow()
    const cleanPress = cleanButton().props.onClick
    cleanPress(); cleanPress()
    check('T-53 the clean button is busy while it works', cleanButton().props.disabled === true)
    check('T-53 cleaning sends one request, with the owner header and no body', posts.length === 1 && posts[0].method === 'POST' && posts[0].url.startsWith('/crew/api/copies/clean-build?') && posts[0].headers['x-crew-request'] === '1' && posts[0].body === undefined, JSON.stringify(posts))
    verified.answer(reply({ summary: cleanedWords })); await settle()
    check('T-53 the clean summary is shown and the button is ready again', text(cleanDraw()).includes(cleanedWords) && cleanButton().props.disabled === false && copyCalls() === copyCallsBefore, text(cleanDraw()))
    verified = slow(); cleanButton().props.onClick(); verified.answer(refused); await settle()
    seenWords = text(cleanDraw())
    check('T-53 a failed clean says so in plain words', seenWords.includes('Idle build folders could not be cleaned. Try again in a moment.') && !/EACCES|500/.test(seenWords) && !seenWords.includes(cleanedWords) && seenWords.includes('There are no copies'), seenWords)
    globalThis.fetch = healthFetch

    // T-53: a running worker that has been quiet for a while
    const pulseWith = (more, onOrg) => {
      const worker = { id: 'w-1', name: 'Top', member: 'Top', taskId: 'T-7', status: 'running', startedAt: '2026-12-23T14:00:00.000Z', lastAt: '2026-12-23T14:59:50.000Z', phase: 'command', phaseAt: '2026-12-23T14:59:00.000Z', ...more }
      // Home leaves finished runs out; the Org row hands any run it is given to the pulse line
      return onOrg ? mount(page.OrgTab)({ state: { ...base, agents: [agent('Top', { running: [worker] })] }, nav: {}, go() {}, refresh() {} })
        : mount(page.Home)({ state: { ...base, workers: [worker] }, go() {}, actions: { run() {} }, refresh() {}, change() {} })
    }
    const noisy = pulseWith({ quietMinutes: 15 })
    check('T-53 fifteen quiet minutes are noted beside the pulse words, calmly', text(noisy).includes('waiting for a command to finish, 60 s') && text(noisy).includes('Quiet for 15 minutes.') && !text(noisy).includes('⚠'), text(noisy))
    for (const [what, more] of [['fourteen minutes', { quietMinutes: 14 }], ['none', { quietMinutes: 0 }], ['no figure', { lastAt: '2026-12-23T14:20:00.000Z' }]]) {
      check(`T-53 no quiet note for ${what}`, !text(pulseWith(more)).includes('Quiet for'), text(pulseWith(more)))
    }
    check('T-53 a finished run has no quiet note', text(pulseWith({ quietMinutes: 40 }, true)).includes('Quiet for 40 minutes.') && [true, false].every(onOrg => !text(pulseWith({ quietMinutes: 40, status: 'done' }, onOrg)).includes('Quiet for')))

    // T-47: "/" and Escape, sent to the page's own key listener
    let onKey, listeners = 0
    globalThis.window.addEventListener = (kind, fn) => { if (kind === 'keydown') { onKey = fn; listeners++ } }
    const desk = await openPage({})
    let screen = desk.tree, focused = 0, blurred = 0
    const redraw = async () => { screen = desk.draw(); await run(); screen = desk.draw() }
    const tabIs = () => all(screen).some(node => node.type === page.TasksTab) ? 'tasks' : 'other'
    const searchField = { focus: () => { focused++ } }
    // the field is on the page only while the tasks screen is drawn, as in a browser
    screen.props.ref.current = { offsetParent: {}, contains: () => true, querySelectorAll: () => [], querySelector: selector => {
      const tasks = all(screen).find(node => node.type === page.TasksTab)
      const label = tasks && all(mount(page.TasksTab)(tasks.props)).find(node => node.type === 'input' && selector === `input[aria-label="${node.props['aria-label']}"]`)
      return label ? searchField : null } }
    const key = async (name, target = { tagName: 'BODY' }) => { let stopped = false; onKey({ key: name, target, preventDefault: () => { stopped = true } }); await redraw(); return stopped }
    const field = tagName => ({ tagName, blur: () => { blurred++ } }), editable = { ...field('DIV'), isContentEditable: true }
    check('T-47 the page has one key listener', listeners === 1, String(listeners))
    for (const target of [field('INPUT'), field('TEXTAREA'), field('SELECT'), editable]) {
      const stopped = await key('/', target)
      check(`T-47 "/" in a text field (${target.tagName}) is typed there: no focus moved, no change of screen`, !stopped && focused === 0 && tabIs() === 'other')
    }
    const stopped = await key('/')
    check('T-47 "/" on another screen opens Tasks and focuses the search field, without typing the slash', stopped && focused === 1 && tabIs() === 'tasks', `${focused} ${tabIs()}`)
    await redraw()
    check('T-47 a later draw does not take the focus again', focused === 1)
    check('T-47 "/" on the tasks screen focuses the search field', await key('/') && focused === 2, String(focused))

    const popOf = () => all(screen).find(node => [page.SettingsPop, page.HealthPop, page.CopiesPop].includes(node.type) || node.type?.name === 'HelpPop')
    const openPop = async kind => {
      if (kind === 'help') return key('?')
      all(screen).find(node => node.type === 'button' && text(node) === 'Settings').props.onClick(); await redraw()
      if (kind !== 'settings') { popOf().props[kind === 'health' ? 'openHealth' : 'openCopies'](); await redraw() }
    }
    for (const kind of ['settings', 'health', 'copies', 'help']) {
      await openPop(kind)
      const was = popOf()
      await key('Escape'); const closed = !popOf()
      await redraw()
      check(`T-47 one Escape closes the ${kind} drawer and it stays closed`, Boolean(was) && closed && !popOf())
    }
    await openPop('health')
    await key('Escape', field('INPUT'))
    check('T-47 Escape in a text field leaves the field and not the drawer', blurred === 1 && Boolean(popOf()))
    await key('Escape')
    await key('?')
    const help = text(popOf().type(popOf().props))
    check('T-47 Help says "/" jumps to search', help.includes('/jump to search') && !help.includes('jump to the command line'), help)
  } finally { globalThis.fetch = realFetch; globalThis.setTimeout = realTimer; globalThis.clearTimeout = realClear; globalThis.document = documentBefore; globalThis.window.addEventListener = listenerBefore }
}

// ==== T-33: the open agent can be moved to another model after its run, and a waiting switch can be cancelled. ====
{
  let page, active, effects = []
  globalThis.window.__ModuleLoader__ = { load: ({ factory }) => { page = factory(() => ({ Fragment: 'fragment',
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat() }),
    useState: start => { const { hooks } = active, at = active.at++; if (!(at in hooks)) hooks[at] = typeof start === 'function' ? start() : start; return [hooks[at], value => { hooks[at] = typeof value === 'function' ? value(hooks[at]) : value }] },
    useRef: start => { const { hooks } = active, at = active.at++; return hooks[at] ??= { current: start } },
    useEffect: (fn, deps) => { const { hooks } = active, at = active.at++, old = hooks[at]; if (!old || !deps || deps.some((dep, index) => !Object.is(dep, old[index]))) effects.push(fn); hooks[at] = deps ?? [] },
    useLayoutEffect() {}, useMemo: make => make() })) } }
  new Function(readFileSync(fileURLToPath(new URL('../lib/client.js', import.meta.url)), 'utf8'))()
  page.setPrefs({ mode: 'full', layout: '', hints: { setup: false } })
  const all = (node, out = []) => { if (node && typeof node === 'object') { out.push(node); for (const child of node.children ?? []) all(child, out) } return out }
  const text = node => typeof node === 'string' || typeof node === 'number' ? String(node) : node && typeof node === 'object' ? (node.children ?? []).map(text).join('') : ''
  const mount = Component => { const hooks = []; return props => { active = { hooks, at: 0 }; return Component(props) } }
  const settle = async () => { for (let turn = 0; turn < 3; turn++) await new Promise(resolve => setImmediate(resolve)) }
  const button = (tree, words) => all(tree).find(node => node.type === 'button' && text(node) === words)
  const fieldOf = (tree, label) => all(all(tree).find(node => node.type === 'label' && text(node.children[0]) === label)).find(node => node.type === 'select' || node.type === 'input')

  const agent = (name, more = {}) => ({ name, role: 'works', cli: 'claude', model: 'opus', extraArgs: ['--old'], running: [], paused: false, ...more })
  const stateOf = (...agents) => ({ company: 'main', companies: [{ id: 'main', name: 'Main' }], agents, team: agents, tasks: [], workers: [], approvals: [], sessions: [], goals: [], projects: [], routines: [], statuses: [], rules: [],
    runners: [{ id: 'claude', label: 'Claude' }, { id: 'grok', label: 'Grok' }, { id: 'dsh', label: 'DSH' }], clis: ['claude', 'grok', 'dsh'], dsh: { models: [{ value: 'local:small', label: 'Small' }] }, modelBook: { models: [], uses: [] }, now: '2026-12-23T15:00:00.000Z' })
  // T-154: the Team view filtered to one tool, and the chip that clears the filter
  {
    const crew = [agent('Top'), agent('Hand', { reportsTo: 'Top', cli: 'grok', model: 'grok-4.7' }), agent('Deep', { reportsTo: 'Hand', cli: 'Grok', model: 'grok-4.7' }), agent('Leaf', { reportsTo: 'Deep' }), agent('Still', { reportsTo: 'Top' }), agent('Manual', { cli: '' })]
    const went = [], view = nav => mount(page.OrgTab)({ state: stateOf(...crew), nav, go: next => went.push(next), refresh() {} })
    const namesIn = tree => all(tree).filter(node => node.props.className === 'crew-name').map(text).filter(name => name !== 'You')
    const kidsOf = (tree, name) => namesIn(all(tree).find(node => node.type === 'li' && text(all(node).find(part => part.props.className === 'crew-name')) === name)).slice(1)
    const chipOf = tree => all(tree).find(node => node.props.className === 'crew-chip' && node.props['data-kind'] === 'filter')
    const whole = view({})
    check('T-154 with no filter every agent is listed and there is no chip', namesIn(whole).join() === 'Top,Hand,Deep,Leaf,Still,Manual' && !chipOf(whole), namesIn(whole).join())
    const grok = view({ tool: 'grok' })
    check('T-154 a tool filter lists only the agents on that tool, whatever the case', namesIn(grok).join() === 'Hand,Deep', namesIn(grok).join())
    check('T-154 a matching agent under a boss on another tool is still shown, with its own matching reports', kidsOf(grok, 'Hand').join() === 'Deep' && kidsOf(grok, 'Deep').length === 0)
    const claude = view({ tool: 'CLAUDE', agent: 'Leaf' })
    check('T-154 an agent whose whole chain of bosses is filtered away moves to the top', namesIn(claude).join() === 'Top,Still,Leaf' && kidsOf(claude, 'Top').join() === 'Still', namesIn(claude).join())
    check('T-154 the agent that was open stays open under a filter', all(claude).find(node => node.type?.name === 'AgentPanel')?.props.name === 'Leaf')
    const chip = chipOf(claude), clear = chip?.children.find(node => node.type === 'button')
    check('T-154 a chip names the tool being shown', text(chip).startsWith('Tool: CLAUDE') && /Clear the CLAUDE filter/.test(clear?.props['aria-label']), text(chip))
    clear.props.onClick()
    check('T-154 one press on the chip clears the filter and keeps the open agent', went.length === 1 && went[0].tab === 'org' && 'tool' in went[0] && went[0].tool === undefined && went[0].agent === 'Leaf', JSON.stringify(went))
    all(grok).find(node => node.type === 'button' && node.props.className === 'crew-node').props.onClick()
    check('T-154 picking an agent says nothing of the filter, so it stays', went[1].agent === 'Hand' && !('tool' in went[1]), JSON.stringify(went[1]))
    const none = view({ tool: 'kimi' })
    check('T-154 a tool nobody runs on says so, and still offers the way back', namesIn(none).length === 0 && text(none).includes('No agents run on kimi. Clear the filter to see everyone.') && Boolean(chipOf(none)), text(none))
    check('T-154 an empty team keeps its own words under a filter', !text(mount(page.OrgTab)({ state: stateOf(), nav: { tool: 'kimi' }, go() {}, refresh() {} })).includes('No agents run on'))
    check('T-154 a blank filter is no filter', namesIn(view({ tool: ' ' })).length === crew.length && !chipOf(view({ tool: '' })))
    const css = readFileSync(fileURLToPath(new URL('../lib/client.js', import.meta.url)), 'utf8')
    check('T-154 the limit warning is amber in the default layout too', /\n\.crew-update\[data-kind='limit'\] \{[^}]*var\(--warn\)/.test(css) && css.includes(".crew-chip[data-kind='filter']"))
  }
  // the panel that opens in the Org view, and the switch card inside it, each keeping its own state between draws
  const open = name => {
    let refreshed = 0, panel, card
    const org = mount(page.OrgTab), drawn = {}
    const flush = () => { const due = effects; effects = []; for (const effect of due) effect() }
    const draw = state => {
      const once = () => {
        const inOrg = all(org({ state, nav: { agent: name }, go() {}, refresh: () => { refreshed++ } })).find(node => node.type?.name === 'AgentPanel')
        drawn.panel = (panel ??= mount(inOrg.type))(inOrg.props)
        const inPanel = all(drawn.panel).find(node => node.type?.name === 'SwitchCard')
        drawn.card = inPanel && (card ??= mount(inPanel.type))(inPanel.props)
      }
      once(); flush(); once(); flush()
      return drawn
    }
    return { draw, refreshed: () => refreshed }
  }

  const realFetch = globalThis.fetch
  let calls = [], answer = {}
  globalThis.fetch = async (url, options) => { calls.push({ path: String(url).replace(/^.*\/crew\/api\//, '').replace(/\?.*$/, ''), method: options.method, body: options.body && JSON.parse(options.body) }); return answer.error ? { ok: false, status: 400, json: async () => answer } : { ok: true, json: async () => answer } }
  const press = async (tree, words) => { calls = []; button(tree, words).props.onClick(); await settle() }
  try {
    const name = 'Top & Co', busy = stateOf(agent(name)), waiting = stateOf(agent(name, { pendingSwitch: { cli: 'grok', model: 'grok-4.7' } }))
    const view = open(name)
    let { card, panel } = view.draw(busy)
    check('T-33 the open agent shows "Switch after run" under its heading', Boolean(button(card, 'Switch after run')) && text(all(card).find(node => node.type === 'h3')) === 'Switch after this run')
    check('T-33 the help says nothing is stopped and no money is spent', ['finishes what it is doing', 'an idle agent moves now', 'Nothing that is running is stopped', 'does not spend money'].every(words => text(card).includes(words)), text(card))
    check('T-33 no Cancel switch when nothing waits', !button(card, 'Cancel switch'))
    check('T-33 the choices start from what the agent runs on now', fieldOf(card, 'Runs on').props.value === 'claude' && fieldOf(card, 'Model').props.value === 'opus')
    const listed = tree => all(fieldOf(tree, 'Runs on')).filter(node => node.type === 'option' && node.props.value).map(node => node.props.value).join()
    check('T-33 the tools are the ones the settings offer', listed(card) === 'claude,grok,dsh' && listed(card) === listed(panel), listed(card))
    const adding = open('+').draw(busy)
    check('T-33 the Add-agent form has no switch', !adding.card && Boolean(button(adding.panel, 'Add agent')) && !button(adding.panel, 'Switch after run'))

    fieldOf(card, 'Runs on').props.onChange({ target: { value: 'grok' } }); ({ card } = view.draw(busy))
    check('T-33 another tool does not keep the old tool\'s model', fieldOf(card, 'Model').props.value === '')
    answer = { pending: true }
    await press(card, 'Switch after run')
    check('T-33 no model chosen is sent as an empty string', JSON.stringify(calls[0].body) === '{"cli":"grok","model":""}', JSON.stringify(calls))
    fieldOf(card, 'Model').props.onChange({ target: { value: 'grok-4.7' } }); ({ card } = view.draw(busy))
    const before = view.refreshed()
    await press(card, 'Switch after run')
    check('T-33 the press posts the chosen tool and model to that agent, and nothing else', JSON.stringify(calls) === JSON.stringify([{ path: `agents/${encodeURIComponent(name)}/switch`, method: 'POST', body: { cli: 'grok', model: 'grok-4.7' } }]), JSON.stringify(calls))
    check('T-33 the page refreshes after the press', view.refreshed() === before + 1);
    ({ card } = view.draw(waiting))
    check('T-33 a waiting switch is told in a note', text(card).includes('It will switch after this run.'), text(card))

    answer = { cancelled: true }
    await press(card, 'Cancel switch')
    check('T-33 Cancel switch sends only the cancel', JSON.stringify(calls) === JSON.stringify([{ path: `agents/${encodeURIComponent(name)}/switch`, method: 'POST', body: { cancel: true } }]), JSON.stringify(calls))
    check('T-33 the page refreshes after a cancel, and the note says so', view.refreshed() === before + 2 && text(view.draw(busy).card).includes('The waiting switch is cancelled.'))
    answer = { cancelled: false }
    await press(view.draw(waiting).card, 'Cancel switch')
    check('T-33 a cancel that came too late says nothing was waiting', text(view.draw(waiting).card).includes('There was no switch waiting.'))
    answer = { applied: true }
    await press(view.draw(busy).card, 'Switch after run')
    check('T-33 an idle agent is told to have switched', text(view.draw(busy).card).includes('It has switched.'))
    answer = { error: 'No tool called grok' }
    await press(view.draw(busy).card, 'Switch after run')
    check('T-33 a refused switch shows why', text(view.draw(busy).card).includes('No tool called grok') && !text(view.draw(busy).card).includes('It has switched.'))

    answer = { ok: true }
    const saving = open(name)
    await press(saving.draw(busy).panel, 'Save')
    check('T-33 Save still saves the team and fires no switch', calls.length === 1 && calls[0].path === 'team' && calls[0].method === 'PUT', JSON.stringify(calls))
    // the run ended while the settings were open: the agent is on its new model, and Save must not take it back
    answer = { pending: true }
    await press(saving.draw(busy).card, 'Switch after run')
    saving.draw(waiting)
    const moved = saving.draw(stateOf(agent(name, { cli: 'grok', model: 'grok-4.7', extraArgs: undefined })))
    check('T-33 the waiting note goes once the switch has happened', !text(moved.card).includes('It will switch after this run.'))
    answer = { ok: true }
    await press(moved.panel, 'Save')
    const kept = calls[0].body.team[0]
    check('T-33 Save after a switch keeps the new tool and model, without the old flags', kept.cli === 'grok' && kept.model === 'grok-4.7' && kept.extraArgs === '', JSON.stringify(kept))

    // T-40: several agents moved to one tool in a single request
    const team = stateOf(agent('Ann'), agent('Bob & Co'), agent('Cat'), agent('Dan')), label = 'Switch several agents...'
    let bulkRefreshed = 0
    const orgView = mount(page.OrgTab), drawOrg = () => orgView({ state: team, nav: {}, go() {}, refresh: () => { bulkRefreshed++ } })
    const formIn = tree => all(tree).find(node => node.type?.name === 'SwitchSeveral')
    check('T-40 the Org list has the button beside Add agent, with the form closed', Boolean(button(drawOrg(), label)) && Boolean(button(drawOrg(), 'Add agent')) && !formIn(drawOrg()))
    button(drawOrg(), label).props.onClick()
    const formNode = formIn(drawOrg()), form = mount(formNode.type), drawForm = (state = team) => form({ ...formNode.props, state })
    const tickBox = name => all(all(drawForm()).find(node => node.type === 'label' && text(node).startsWith(`${name} · `))).find(node => node.type === 'input')
    const tick = (name, checked = true) => tickBox(name).props.onChange({ target: { checked } })
    const APPLY = 'Switch ticked agents', off = () => button(drawForm(), APPLY).props.disabled === true
    check('T-40 the form offers the tools a single switch offers', listed(drawForm()) === 'claude,grok,dsh', listed(drawForm()))
    await press(drawForm(), APPLY)
    check('T-40 with nothing chosen the button is off and sends nothing', off() && calls.length === 0)
    tick('Ann')
    await press(drawForm(), APPLY)
    check('T-40 with a tick but no tool the button is off and sends nothing', off() && calls.length === 0)
    tick('Ann', false)
    fieldOf(drawForm(), 'Runs on').props.onChange({ target: { value: 'grok' } })
    await press(drawForm(), APPLY)
    check('T-40 with a tool but no tick the button is off and sends nothing', off() && calls.length === 0)
    fieldOf(drawForm(), 'Model').props.onChange({ target: { value: 'grok-4.7' } })
    tick('Cat'); tick('Bob & Co')
    check('T-40 a tool and a tick turn the button on', !off() && tickBox('Cat').props.checked && !tickBox('Ann').props.checked)
    answer = { results: [{ agent: agent('Bob & Co'), applied: true }, { agent: agent('Cat'), pending: true }] }
    await press(drawForm(), APPLY)
    check('T-40 one press sends one request with the ticked names, the tool and the model, and nothing else', JSON.stringify(calls) === JSON.stringify([{ path: 'agents/switch', method: 'POST', body: { names: ['Bob & Co', 'Cat'], cli: 'grok', model: 'grok-4.7' } }]), JSON.stringify(calls))
    check('T-40 the page refreshes after the press', bulkRefreshed === 1)
    tick('Dan')
    answer = { results: [{ agent: agent('Bob & Co'), applied: true }, { agent: agent('Cat'), pending: true }, { agent: 'Dan', error: 'No agent called Dan' }] }
    await press(drawForm(), APPLY)
    const lines = all(all(drawForm()).find(node => node.props.role === 'status')).filter(node => node.type === 'p').map(text)
    check('T-40 each agent gets its own line: switched, waiting, or why not', lines.join('|') === 'Bob & Co: switched now|Cat: will switch after the current run|Dan: No agent called Dan', lines.join('|'))
    calls = []
    const twice = button(drawForm(), APPLY).props.onClick
    twice(); const during = button(drawForm(), 'Switching…')
    during?.props.onClick(); await settle()
    check('T-40 a second press while the first is on its way sends nothing', during?.props.disabled === true && calls.length === 1, JSON.stringify(calls))
    calls = []
    button(drawForm({ ...team, agents: team.agents.filter(one => one.name !== 'Dan') }), APPLY).props.onClick(); await settle()
    check('T-40 an agent removed meanwhile is not sent', calls[0].body.names.join() === 'Bob & Co,Cat', JSON.stringify(calls))
    answer = { error: 'No tool called grok' }
    await press(drawForm(), APPLY)
    check('T-40 a refused request shows why and leaves the button usable', text(drawForm()).includes('No tool called grok') && !text(drawForm()).includes('switched now') && !off())
    button(drawOrg(), label).props.onClick()
    check('T-40 the same button closes the form', !formIn(drawOrg()))
  } finally { globalThis.fetch = realFetch }
}

// ==== T-120: the state lists only the newest ended runs, and a run it no longer lists still opens from a link. ====
{
  let page, active
  globalThis.window.__ModuleLoader__ = { load: ({ factory }) => { page = factory(() => ({ Fragment: 'fragment',
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat() }),
    useState: start => { const at = active.at++, hooks = active.hooks; if (!(at in hooks)) hooks[at] = typeof start === 'function' ? start() : start; return [hooks[at], value => { hooks[at] = typeof value === 'function' ? value(hooks[at]) : value }] },
    useRef: start => { const at = active.at++, hooks = active.hooks; if (!(at in hooks)) hooks[at] = { current: start }; return hooks[at] },
    useEffect() {}, useMemo: make => make() })) } }
  new Function(readFileSync(fileURLToPath(new URL('../lib/client.js', import.meta.url)), 'utf8'))()
  const all = (node, out = []) => { if (node && typeof node === 'object') { out.push(node); for (const child of node.children ?? []) all(child, out) } return out }
  const text = node => typeof node === 'string' || typeof node === 'number' ? String(node) : node && typeof node === 'object' ? (node.children ?? []).map(text).join('') : ''
  const run = (id, more = {}) => ({ id, name: id, status: 'done', parent: { kind: 'board', id: 'board' }, root: 'board', startedAt: '2026-01-01T00:00:00.000Z', endedAt: '2026-01-01T00:01:00.000Z', lastAt: '2026-01-01T00:01:00.000Z', ...more })
  const runsState = { company: 'main', companies: [{ id: 'main', name: 'Main' }], agents: [], team: [], tasks: [], sessions: [], routines: [], now: '2026-01-02T00:00:00.000Z',
    workers: [run('w-new'), run('w-live', { status: 'running' }), run('w-queen', { name: 'Queen', member: 'Queen' })] }
  const went = []
  const draw = nav => { active = { hooks: [], at: 0 }; return page.RunsTab({ state: runsState, nav, go: to => went.push(to), ctx: { get: () => undefined } }) }
  const detailOf = tree => all(tree).find(node => node.type === page.Detail)
  check('T-120 the runs page and the run it opens are there to check', typeof page.RunsTab === 'function' && typeof page.Detail === 'function')
  const listed = detailOf(draw({ tab: 'runs', run: 'w-new' }))
  check('T-120 a run the state lists opens as before', listed?.props.id === 'w-new')
  const old = draw({ tab: 'runs', run: 'w-old' }), opened = detailOf(old)
  check('T-120 a run older than the ones the state lists still opens', opened?.props.id === 'w-old' && opened.props.key === 'w-old' && Array.isArray(opened.props.state.workers), JSON.stringify(opened?.props.id))
  check('T-120 ... and the page does not ask to pick a run instead', !text(old).includes('Pick a run on the left'))
  // Detail reads the run by its id and draws while it waits, with a state that does not hold the run
  active = { hooks: [], at: 0 }
  check('T-120 the run opened that way draws while it is being fetched', Boolean(opened) && text(page.Detail({ id: 'w-old', state: opened.props.state })).includes('Loading…'))
  const none = draw({ tab: 'runs' })
  check('T-120 no run named: none is open', !detailOf(none) && text(none).includes('Pick a run on the left'))
  const hidden = draw({ tab: 'runs', run: 'w-queen' })
  check('T-120 a run the state lists but the page leaves out stays closed', !detailOf(hidden) && text(hidden).includes('Pick a run on the left'))
  all(old).find(node => typeof node.type === 'function' && node.props.select)?.props.select('w-live')
  check('T-120 picking a run on the left still goes to it', JSON.stringify(went) === JSON.stringify([{ tab: 'runs', run: 'w-live' }]), JSON.stringify(went))
}

// ==== T-146: a dropped link is retried ever more slowly, says so in the top bar, and comes back with everything. ====
{
  let page, active, effects = []
  globalThis.window.__ModuleLoader__ = { load: ({ factory }) => { page = factory(() => ({ Fragment: 'fragment',
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat() }),
    useState: start => { const { hooks } = active, at = active.at++; if (!(at in hooks)) hooks[at] = typeof start === 'function' ? start() : start; return [hooks[at], value => { hooks[at] = typeof value === 'function' ? value(hooks[at]) : value }] },
    useRef: start => { const { hooks } = active, at = active.at++; return hooks[at] ??= { current: start } },
    useEffect: (fn, deps) => { const { hooks } = active, at = active.at++, old = hooks[at]; if (!old || !deps || deps.some((dep, index) => !Object.is(dep, old[index]))) effects.push(fn); hooks[at] = deps ?? [] },
    useLayoutEffect() {}, useMemo: make => make() })) } }
  new Function(readFileSync(fileURLToPath(new URL('../lib/client.js', import.meta.url)), 'utf8'))()
  page.setPrefs({ mode: 'full', layout: '', hints: { setup: false } })
  const all = (node, out = []) => { if (node && typeof node === 'object') { out.push(node); for (const child of node.children ?? []) all(child, out) } return out }
  const text = node => typeof node === 'string' || typeof node === 'number' ? String(node) : node && typeof node === 'object' ? (node.children ?? []).map(text).join('') : ''
  const settle = async () => { for (let turn = 0; turn < 3; turn++) await new Promise(resolve => setImmediate(resolve)) }

  const delays = [0, 1, 2, 3, 4, 5, 6, 40].map(page.reconnectDelay)
  check('T-146 the wait doubles from one second and stops at fifteen', delays.join() === '1000,2000,4000,8000,15000,15000,15000,15000', delays.join())
  check('T-146 a count that is no count waits one second', [undefined, null, NaN, -3, 'x', 0.9].every(attempt => page.reconnectDelay(attempt) === 1000) && page.reconnectDelay(Infinity) === 15000 && page.reconnectDelay(1.7) === 2000)
  check('T-146 the pill in the top bar is amber', /\.crew-reconnect \{[^}]*border: 1px solid var\(--warn\)[^}]*color: var\(--warn-text, var\(--warn\)\)/.test(readFileSync(fileURLToPath(new URL('../lib/client.js', import.meta.url)), 'utf8')))

  const agents = [{ name: 'Top', role: 'works', cli: 'claude', model: 'opus', running: [], paused: false }]
  const base = { company: 'main', companies: [{ id: 'main', name: 'Main' }], agents, team: agents, tasks: [{ id: 'T-7', title: 'Build the tool', status: 'todo' }], workers: [], approvals: [], sessions: [], goals: [], projects: [], routines: [], runners: [], statuses: [], dsh: { models: [] }, now: '2026-12-24T15:00:00.000Z' }
  const realFetch = globalThis.fetch, realTimer = globalThis.setTimeout, realClear = globalThis.clearTimeout, documentBefore = globalThis.document, listenBefore = globalThis.window.addEventListener, unlistenBefore = globalThis.window.removeEventListener
  const asked = [], waits = [], cleared = [], heard = new Set()
  let served = { ...base, tag: 'tag-one' }, poll
  const DOWN = Symbol('down')
  globalThis.document = { hidden: false, baseURI: 'http://box/' }
  globalThis.window.addEventListener = (kind, fn) => { if (kind === 'online') heard.add(fn) }
  globalThis.window.removeEventListener = (kind, fn) => { if (kind === 'online') heard.delete(fn) }
  globalThis.setTimeout = (fn, wait) => { poll = fn; waits.push(wait); return waits.length }
  globalThis.clearTimeout = id => { cleared.push(id) }
  globalThis.fetch = async url => { asked.push(url); if (served === DOWN) throw new TypeError('Failed to fetch'); return typeof served === 'function' ? served() : { ok: true, json: async () => structuredClone(served) } }
  try {
    const hooks = [], draw = () => { active = { hooks, at: 0 }; return page.Page({ ctx: {} }) }
    const stops = []
    const run = async () => { const due = effects; effects = []; for (const effect of due) { const stop = effect(); if (typeof stop === 'function' && String(effect).includes('state?since')) stops.push(stop) } await settle() }
    const stateAsks = () => asked.filter(url => /\/state\?/.test(url)), since = () => new URL(stateAsks().at(-1), 'http://box/').searchParams.get('since')
    const pills = tree => all(all(tree).find(node => node.props?.className === 'crew-top')).filter(node => node.props?.className === 'crew-reconnect')
    const step = async () => { await poll(); await settle(); return draw() }

    // nothing wrong: the page asks as it always did
    served = DOWN; draw(); await run()
    check('T-146 a server that is not there at the first look is asked again at the usual pace, with no pill', waits.at(-1) === 1500 && !all(draw()).some(node => node.props?.className === 'crew-reconnect') && text(draw()).includes('The page got no answer'), `${waits.at(-1)}`)
    served = { ...base, tag: 'tag-one' }
    let tree = await step()
    check('T-146 a page that loads shows no pill and looks again in a second and a half', pills(tree).length === 0 && waits.at(-1) === 1500 && since() === null, `${waits.at(-1)} ${since()}`)
    check('T-146 the page listens for the network coming back, once', heard.size === 1, String(heard.size))
    served = { same: true, tag: 'tag-one' }
    tree = await step()
    check('T-146 an unchanged answer on a healthy link changes nothing', pills(tree).length === 0 && waits.at(-1) === 1500 && since() === 'tag-one', `${waits.at(-1)} ${since()}`)
    const quiet = stateAsks().length
    for (const fn of heard) fn()
    await settle()
    check('T-146 the network coming back on a healthy link asks for nothing', stateAsks().length === quiet && cleared.length === 0, `${stateAsks().length - quiet}`)
    globalThis.document.hidden = true; await step()
    check('T-146 a hidden page still looks every six seconds', waits.at(-1) === 6000, String(waits.at(-1)))
    globalThis.document.hidden = false

    // the link drops
    served = DOWN
    const backoff = []
    for (let n = 0; n < 7; n++) { tree = await step(); backoff.push(waits.at(-1)) }
    check('T-146 a dropped link is tried again after 1, 2, 4 and 8 seconds, then every 15', backoff.join() === '1000,2000,4000,8000,15000,15000,15000', backoff.join())
    const pill = pills(tree)
    check('T-146 the top bar says Reconnecting, as a status', pill.length === 1 && pill[0].props.role === 'status' && text(pill[0]) === 'Reconnecting…', JSON.stringify(pill))
    check('T-146 the page that was shown stays, under the sentence that says why', Boolean(all(tree).find(node => node.type === page.Home)) && text(tree).includes('The page got no answer'))
    check('T-146 after the first failure everything is asked for, with no tag', stateAsks().slice(-6).every(url => !/since=/.test(url)), stateAsks().slice(-6).join(' '))

    // the network comes back: no waiting out the 15 seconds
    served = { ...base, tag: 'tag-two', tasks: [{ id: 'T-8', title: 'Fresh after the drop', status: 'todo' }] }
    const beforeOnline = stateAsks().length, timerId = waits.length
    for (const fn of heard) fn()
    await settle(); tree = draw()
    check('T-146 the network coming back asks at once, for everything, and drops the wait', stateAsks().length === beforeOnline + 1 && since() === null && cleared.includes(timerId), `${stateAsks().length - beforeOnline} ${since()} ${cleared.join()}`)
    check('T-146 the answer takes the pill and the error away and shows the fresh state', pills(tree).length === 0 && !text(tree).includes('The page got no answer') && all(tree).find(node => node.type === page.Home)?.props.state.tasks[0].id === 'T-8')
    check('T-146 and the page looks again at the usual pace, with the new tag', waits.at(-1) === 1500 && (await step(), since()) === 'tag-two', `${waits.at(-1)} ${since()}`)

    // a second drop starts the count again, and an "unchanged" answer is not taken for a recovery
    served = DOWN; tree = await step()
    check('T-146 the next drop starts again at one second', waits.at(-1) === 1000 && pills(tree).length === 1, String(waits.at(-1)))
    tree = await step()
    const answers = [{ same: true, tag: 'tag-two' }, { ...base, tag: 'tag-three' }]
    served = () => ({ ok: true, json: async () => structuredClone(answers.shift() ?? { ...base, tag: 'tag-three' }) })
    const beforeSame = stateAsks().length, timersBefore = waits.length
    tree = await step()
    check('T-146 "unchanged" while reconnecting is followed at once by a look at everything', stateAsks().length === beforeSame + 2 && stateAsks().slice(-2).every(url => !/since=/.test(url)) && waits.length === timersBefore + 1, `${stateAsks().length - beforeSame} ${waits.length - timersBefore}`)
    check('T-146 which ends the reconnecting', pills(tree).length === 0 && waits.at(-1) === 1500)
    served = DOWN; await step()
    served = { same: true, tag: 'tag-three' }
    const beforeStuck = stateAsks().length
    tree = await step()
    check('T-146 a server that only ever says "unchanged" is asked twice, then waited for: no tight loop', stateAsks().length === beforeStuck + 2 && waits.at(-1) === 2000 && pills(tree).length === 1, `${stateAsks().length - beforeStuck} ${waits.at(-1)}`)

    // a slow answer and the network event do not start a second round of looking
    let answer
    served = () => new Promise(resolve => { answer = resolve })
    const slow = poll(); await settle()
    const beforeBusy = stateAsks().length
    for (const fn of heard) fn()
    await settle()
    check('T-146 the network coming back while an answer is on its way asks for nothing more', stateAsks().length === beforeBusy)
    answer({ ok: true, json: async () => ({ ...base, tag: 'tag-four' }) }); await slow; await settle()
    check('T-146 the slow answer still ends the reconnecting', pills(draw()).length === 0 && waits.at(-1) === 1500)

    // the page goes away
    const timers = waits.length
    for (const stop of stops) stop()
    check('T-146 a page that is closed stops listening for the network', heard.size === 0, String(heard.size))
    served = DOWN; await poll(); await settle()
    check('T-146 and sets no further look', waits.length === timers, `${waits.length - timers}`)
  } finally { globalThis.fetch = realFetch; globalThis.setTimeout = realTimer; globalThis.clearTimeout = realClear; globalThis.document = documentBefore; globalThis.window.addEventListener = listenBefore; globalThis.window.removeEventListener = unlistenBefore }
}

// ==== T-147 (Wave 19 Slice 3): the health window and the tasks pill are kept for each collective, and the health summary is copied in one press. ====
{
  const realFetch = globalThis.fetch, realStorage = globalThis.localStorage, realNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator'), keptCompany = store.get('dsh-crew-company')
  const forget = () => { for (const key of [...store.keys()]) if (/^dsh-crew-(health-window|tasks-pill):/.test(key)) store.delete(key) }
  let active, effects = []
  const makePage = at => {
    let page
    store.set('dsh-crew-company', at)
    globalThis.window.__ModuleLoader__ = { load: ({ factory }) => { page = factory(() => ({ Fragment: 'fragment',
      createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat() }),
      useState: start => { const at = active.at++, hooks = active.hooks; if (!(at in hooks)) hooks[at] = typeof start === 'function' ? start() : start; return [hooks[at], value => { hooks[at] = typeof value === 'function' ? value(hooks[at]) : value }] },
      useRef: start => { const at = active.at++, hooks = active.hooks; if (!(at in hooks)) hooks[at] = { current: start }; return hooks[at] },
      useEffect: fn => { effects.push(fn) }, useMemo: make => make() })) } }
    new Function(readFileSync(fileURLToPath(new URL('../lib/client.js', import.meta.url)), 'utf8'))()
    page.setPrefs({ mode: 'full' })
    return page
  }
  const all = (node, out = []) => { if (node && typeof node === 'object') { out.push(node); for (const child of node.children ?? []) all(child, out) } return out }
  const text = node => typeof node === 'string' || typeof node === 'number' ? String(node) : node && typeof node === 'object' ? (node.children ?? []).map(text).join('') : ''
  const mount = Component => { const hooks = []; return props => { active = { hooks, at: 0 }; return Component(props) } }
  const settle = async () => { for (let turn = 0; turn < 10; turn++) await new Promise(resolve => setImmediate(resolve)) }
  const button = (tree, words) => all(tree).find(node => node.type === 'button' && node.children[0] === words)
  try {
    forget()
    // ---- the two helpers ----
    const page = makePage('alpha')
    const { keptChoice, keepChoice, healthSummaryText } = page
    check('T-147 the helpers and the summary are handed out for the tests', [keptChoice, keepChoice, healthSummaryText].every(each => typeof each === 'function'))
    check('T-147 nothing kept gives the usual choice', keptChoice('tasks-pill', 'alpha', ['All', 'Done'], 'All') === 'All')
    keepChoice('tasks-pill', 'alpha', 'Done')
    check('T-147 a kept choice is read back for its own collective only', keptChoice('tasks-pill', 'alpha', ['All', 'Done'], 'All') === 'Done' && keptChoice('tasks-pill', 'beta', ['All', 'Done'], 'All') === 'All' && store.get('dsh-crew-tasks-pill:alpha') === 'Done')
    check('T-147 a kept value that is not on offer is not believed', keptChoice('tasks-pill', 'alpha', ['All', 'Stuck'], 'All') === 'All')
    for (const name of ['constructor', 'toString', '__proto__', '']) { store.set('dsh-crew-tasks-pill:alpha', name); check(`T-147 a kept ${JSON.stringify(name)} is not believed`, keptChoice('tasks-pill', 'alpha', ['All', 'Done'], 'All') === 'All') }
    globalThis.localStorage = { getItem() { throw new Error('denied') }, setItem() { throw new Error('denied') } }
    let threw = false, usual
    try { keepChoice('tasks-pill', 'alpha', 'Done'); usual = keptChoice('tasks-pill', 'alpha', ['All', 'Done'], 'All') } catch { threw = true }
    check('T-147 a browser that refuses storage gives the usual choice and never throws', !threw && usual === 'All')
    delete globalThis.localStorage
    try { keepChoice('tasks-pill', 'alpha', 'Done'); usual = keptChoice('tasks-pill', 'alpha', ['All', 'Done'], 'Stuck') } catch { threw = true }
    check('T-147 no storage at all is the same', !threw && usual === 'Stuck')
    globalThis.localStorage = realStorage; forget()

    // ---- the tasks pill ----
    const task = (id, status) => ({ id, title: `Job ${id}`, status, assignee: 'Hand', updatedAt: '2026-12-07T10:00:00.000Z', createdAt: '2026-12-01T10:00:00.000Z', comments: 0 })
    const board = (company, tasks) => ({ company, companies: [{ id: 'alpha', name: 'Alpha' }, { id: 'beta', name: 'Beta' }], agents: [], team: [], tasks, workers: [], approvals: [], sessions: [], goals: [], projects: [], routines: [], runners: [], statuses: [], dsh: { models: [] }, now: '2026-12-07T15:00:00.000Z' })
    const alpha = board('alpha', [task('T-1', 'in_progress'), task('T-2', 'blocked'), task('T-3', 'done'), { ...task('T-4', 'blocked'), waiting: 'Ada is paused' }])
    const beta = board('beta', [task('T-7', 'in_review'), task('T-8', 'blocked')])
    const went = [], go = to => went.push(to)
    const pills = tree => all(tree).find(node => node.props.className === 'crew-inline crew-pills').children
    const pressed = tree => pills(tree).filter(pill => pill.props['aria-pressed']).map(pill => pill.children[0]).join()
    const press = (tree, name) => pills(tree).find(pill => pill.children[0] === name).props.onClick()
    const ids = tree => all(tree).filter(node => node.type?.name === 'TaskRow').map(node => node.props.task.id).join()
    let screen = mount(page.TasksTab)
    check('T-147 the tasks board opens on All when nothing is kept', pressed(screen({ state: alpha, nav: {}, go })) === 'All')
    press(screen({ state: alpha, nav: {}, go }), 'Stuck')
    check('T-147 pressing a pill shows it and keeps it for that collective', pressed(screen({ state: alpha, nav: {}, go })) === 'Stuck' && ids(screen({ state: alpha, nav: {}, go })) === 'T-2,T-4' && store.get('dsh-crew-tasks-pill:alpha') === 'Stuck' && !store.has('dsh-crew-tasks-pill:beta'), `${pressed(screen({ state: alpha, nav: {}, go }))} ${ids(screen({ state: alpha, nav: {}, go }))}`)
    check('T-147 the same screen on another collective shows that one\'s own pill, not the one just pressed', pressed(screen({ state: beta, nav: {}, go })) === 'All' && ids(screen({ state: beta, nav: {}, go })) === 'T-7,T-8', pressed(screen({ state: beta, nav: {}, go })))
    press(screen({ state: beta, nav: {}, go }), 'Ready')
    check('T-147 a pill pressed there is kept for there', pressed(screen({ state: beta, nav: {}, go })) === 'Ready' && ids(screen({ state: beta, nav: {}, go })) === 'T-7' && store.get('dsh-crew-tasks-pill:beta') === 'Ready' && store.get('dsh-crew-tasks-pill:alpha') === 'Stuck')
    check('T-147 going back shows the first collective\'s pill again', pressed(screen({ state: alpha, nav: {}, go })) === 'Stuck' && ids(screen({ state: alpha, nav: {}, go })) === 'T-2,T-4')
    screen = mount(page.TasksTab)
    check('T-147 a board opened afresh starts on the kept pill', pressed(screen({ state: alpha, nav: {}, go })) === 'Stuck' && pressed(mount(page.TasksTab)({ state: beta, nav: {}, go })) === 'Ready')
    press(screen({ state: alpha, nav: {}, go }), 'All')
    check('T-147 going back to All is kept too', store.get('dsh-crew-tasks-pill:alpha') === 'All' && pressed(mount(page.TasksTab)({ state: alpha, nav: {}, go })) === 'All')
    store.set('dsh-crew-tasks-pill:alpha', 'Everything')
    check('T-147 a kept pill that is not one of the five opens on All and still draws', pressed(mount(page.TasksTab)({ state: alpha, nav: {}, go })) === 'All' && ids(mount(page.TasksTab)({ state: alpha, nav: {}, go })) === 'T-2,T-4,T-1')
    // heldOnly stays for the visit only (T-130)
    forget()
    const before = [...store.keys()].sort().join()
    screen = mount(page.TasksTab)
    const hold = tree => all(tree).find(node => node.type === 'button' && node.props['data-k'] === 'hold')
    hold(screen({ state: alpha, nav: {}, go })).props.onClick()
    check('T-147 Waiting or on hold narrows the list but is not kept anywhere', hold(screen({ state: alpha, nav: {}, go })).props['aria-pressed'] === true && ids(screen({ state: alpha, nav: {}, go })) === 'T-4' && [...store.keys()].sort().join() === before, [...store.keys()].join())
    check('T-147 ... so a board opened afresh shows every open task', hold(mount(page.TasksTab)({ state: alpha, nav: {}, go })).props['aria-pressed'] === false && ids(mount(page.TasksTab)({ state: alpha, nav: {}, go })) === 'T-2,T-4,T-1')
    globalThis.localStorage = { getItem() { throw new Error('denied') }, setItem() { throw new Error('denied') } }
    screen = mount(page.TasksTab); threw = false
    try { press(screen({ state: alpha, nav: {}, go }), 'Done') } catch { threw = true }
    check('T-147 with storage refused the pills still work for the visit', !threw && pressed(screen({ state: alpha, nav: {}, go })) === 'Done' && ids(screen({ state: alpha, nav: {}, go })) === 'T-3')
    globalThis.localStorage = realStorage

    // ---- the summary in words ----
    const figures = { running: 3, queued: 5, blocked: 2, uptimeSeconds: 97200, stateFiles: {},
      stalled: [{ member: 'Ada', taskId: 'T-12', runMinutes: 95, quietMinutes: 40 }, { member: 'Bob', runMinutes: 70, quietMinutes: 31 }],
      workHealth: { workRatio24h: { done: 6, cancelled: 0, blocked: 1, inReview: 2, docOrTestOnly: 5, productCode: 3 } },
      recent24h: { costUsd: 1.25, byReason: { limit: 2, 'sign-in': 1, other: 0 }, byTool: { claude: { runs: 9, done: 6 } } },
      teamBalance: { byTool: { claude: { total: 3, active: 2, idle: 1, paused: 0, pendingSwitch: 0 }, '(none)': { total: 1, active: 0, idle: 1, paused: 0, pendingSwitch: 0 } }, pendingSwitches: 1 } }
    const day = { label: '24h', hours: 24, last: 'last 24 hours', whose: 'last day\'s', kind: '24 hour' }, week = { label: '7d', hours: 168, last: 'last 7 days', whose: 'last 7 days\'', kind: '7 day' }
    const full = healthSummaryText(figures, day, 4)
    check('T-147 the summary says it all in plain lines', full === [
      'Collective health, last 24 hours.',
      'Working: 3. Queued: 5. Blocked: 2.',
      'Stalled workers: 2 (Ada on T-12, Bob).',
      'Paperwork: 5 of 8 sorted tasks only changed notes or tests (63%).',
      'Spent $1.25 in the last 24 hours.',
      'Failed runs in the last 24 hours: 4 (2 usage limit, 1 sign-in).',
      'Model balance: claude: 3 seats, 2 working, 1 idle, 0 paused, 0 waiting to switch. no tool: 1 seat, 0 working, 1 idle, 0 paused, 0 waiting to switch. Waiting to switch: 1.',
    ].join('\n'), full)
    const leaks = words => /teamBalance|byTool|byReason|workRatio24h|workHealth|recent24h|docOrTestOnly|productCode|costUsd|pendingSwitch|undefined|null|NaN|\[object|[{}]/.test(words)
    check('T-147 the summary carries no raw keys, braces or undefined', !leaks(full))
    check('T-147 the summary names the window it was asked for', healthSummaryText(figures, week, 4).includes('Collective health, last 7 days.') && healthSummaryText(figures, week, 4).includes('Spent $1.25 in the last 7 days.') && healthSummaryText(figures, week, 4).includes('Failed runs in the last 7 days: 4'))
    check('T-147 with no window named it is the last 24 hours', healthSummaryText(figures).startsWith('Collective health, last 24 hours.'))
    check('T-147 with no count handed in, the failures are the ones the answer sorted by reason', healthSummaryText(figures, day).includes('Failed runs in the last 24 hours: 3 (2 usage limit, 1 sign-in).'))
    const bare = healthSummaryText({}, day)
    check('T-147 an answer with nothing in it still reads as sentences', bare === ['Collective health, last 24 hours.', 'Working: not known. Queued: not known. Blocked: not known.', 'No workers look stalled.', 'The 24 hour work summary is not in this answer.', 'The 24 hour figures are not in this answer.', 'No runs failed in the last 24 hours.', 'The model balance is not in this answer.'].join('\n') && !leaks(bare), bare)
    const still = healthSummaryText({ running: 0, queued: 0, blocked: 0, stalled: [], workHealth: { workRatio24h: { done: 1 } }, recent24h: { byTool: {} }, teamBalance: { byTool: {} } }, day, 0)
    check('T-147 a quiet collective is told as quiet', still === ['Collective health, last 24 hours.', 'Working: 0. Queued: 0. Blocked: 0.', 'No workers look stalled.', 'Paperwork: no sorted work in the last 24 hours.', 'No spend recorded in the last 24 hours.', 'No runs failed in the last 24 hours.', 'Model balance: Nobody is on a tool yet.'].join('\n'), still)
    check('T-147 one sorted task and one stalled worker without a name read properly', healthSummaryText({ stalled: [{ taskId: 'T-9' }], workHealth: { workRatio24h: { docOrTestOnly: 1 } } }, day).includes('Stalled workers: 1 (A worker on T-9).') && healthSummaryText({ workHealth: { workRatio24h: { docOrTestOnly: 1 } } }, day).includes('Paperwork: 1 of 1 sorted task only changed notes or tests (100%).'))
    check('T-147 the larger of the runs listed and the runs the answer counted is told', healthSummaryText(figures, day, 0).includes('Failed runs in the last 24 hours: 3 (2 usage limit, 1 sign-in).') && healthSummaryText({ recent24h: { byTool: {} } }, day, 2).includes('Failed runs in the last 24 hours: 2.'))
    check('T-147 no answer yet gives nothing to copy', healthSummaryText(undefined, day) === '')

    // ---- the drawer: the kept window and the Copy summary button ----
    const asked = []
    let answer = figures
    globalThis.fetch = async url => { asked.push(String(url)); return { ok: true, status: 200, headers: { get: () => null }, json: async () => /\/backups/.test(url) ? { backups: [] } : answer } }
    const hoursAsked = () => asked.filter(url => /\/health\?/.test(url)).map(url => new URL(url, 'http://box').searchParams.get('hours')).join()
    const openHealth = async (from = page, props = {}) => {
      effects = []
      const render = mount(from.HealthPop), draw = () => render({ close: () => {}, go: () => {}, workers: [], now: '2026-12-07T15:00:00.000Z', ...props })
      const first = draw(), cleanups = effects.map(effect => effect()); effects = []
      await settle()
      return { first, draw, shut: () => { for (const cleanup of cleanups) cleanup?.() } }
    }
    const windowOf = tree => ['1h', '24h', '7d'].filter(label => button(tree, label)?.props['aria-pressed'] === true).join()
    const copyButton = tree => all(tree).find(node => node.type === 'button' && node.props['data-k'] === 'copy-summary')
    forget(); asked.length = 0
    let view = await openHealth()
    check('T-147 the health drawer opens on 24h when nothing is kept', windowOf(view.first) === '24h' && hoursAsked() === '24', hoursAsked())
    button(view.draw(), '7d').props.onClick(); await settle()
    check('T-147 choosing a window keeps it for the open collective', windowOf(view.draw()) === '7d' && store.get('dsh-crew-health-window:alpha') === '7d' && hoursAsked() === '24,168', hoursAsked())
    asked.length = 0
    button(view.draw(), '7d').props.onClick(); await settle()
    check('T-147 pressing the chosen window again asks for nothing', hoursAsked() === '')
    view = await openHealth()
    check('T-147 the drawer opened again starts on the kept window and asks for it at once', windowOf(view.first) === '7d' && hoursAsked() === '168' && text(view.draw()).includes('No runs failed in the last 7 days.'), hoursAsked())
    const other = makePage('beta'); asked.length = 0
    const there = await openHealth(other)
    check('T-147 another collective keeps its own window', windowOf(there.first) === '24h' && hoursAsked() === '24', hoursAsked())
    button(there.draw(), '1h').props.onClick(); await settle()
    check('T-147 ... and choosing one there leaves the first alone', store.get('dsh-crew-health-window:beta') === '1h' && store.get('dsh-crew-health-window:alpha') === '7d' && windowOf((await openHealth(page)).first) === '7d' && windowOf((await openHealth(other)).first) === '1h')
    for (const kept of ['forever', '168', 'toString', '']) {
      store.set('dsh-crew-health-window:alpha', kept); asked.length = 0
      check(`T-147 a kept window of ${JSON.stringify(kept)} is not believed`, windowOf((await openHealth()).first) === '24h' && hoursAsked() === '24', hoursAsked())
    }
    globalThis.localStorage = { getItem() { throw new Error('denied') }, setItem() { throw new Error('denied') } }
    threw = false; asked.length = 0
    try { view = await openHealth(); button(view.draw(), '1h').props.onClick(); await settle() } catch { threw = true }
    check('T-147 with storage refused the windows still work for the visit', !threw && windowOf(view.draw()) === '1h' && hoursAsked() === '24,1', hoursAsked())
    globalThis.localStorage = realStorage; forget()

    // one press copies
    const clips = []
    Object.defineProperty(globalThis, 'navigator', { configurable: true, writable: true, value: { clipboard: { writeText: async words => { clips.push(words) } } } })
    const failedRun = { id: 'w9', member: 'Cy', status: 'failed', taskId: 'T-5', parent: { kind: 'board', id: 'board' }, root: 'board', startedAt: '2026-12-07T14:00:00.000Z', endedAt: '2026-12-07T14:58:00.000Z', failedWhy: 'limit' }
    effects = []
    const loading = mount(page.HealthPop)({ close: () => {}, go: () => {}, workers: [], now: '2026-12-07T15:00:00.000Z' })
    check('T-147 Copy summary waits for the figures', copyButton(loading)?.props.disabled === true && text(copyButton(loading)) === 'Copy summary')
    view = await openHealth(page, { workers: [failedRun] })
    let drawn = view.draw()
    check('T-147 the drawer has one Copy summary button, ready once the figures are in', all(drawn).filter(node => node.type === 'button' && text(node) === 'Copy summary').length === 1 && copyButton(drawn).props.disabled === false && !text(drawn).includes('Summary copied.'))
    await copyButton(drawn).props.onClick(); await settle(); drawn = view.draw()
    check('T-147 one press puts the summary on the clipboard', clips.length === 1 && clips[0] === healthSummaryText(figures, day, 1) && clips[0].includes('Failed runs in the last 24 hours: 3 (2 usage limit, 1 sign-in).') && !leaks(clips[0]), clips[0])
    const said = all(drawn).find(node => node.type === 'p' && text(node) === 'Summary copied.')
    check('T-147 ... and says so', said?.props.role === 'status' && !all(drawn).some(node => node.type === 'textarea'))
    button(drawn, '7d').props.onClick(); await settle(); drawn = view.draw()
    check('T-147 a new window takes the confirmation away', !text(drawn).includes('Summary copied.'))
    await copyButton(drawn).props.onClick(); await settle()
    check('T-147 the next press copies the window now shown', clips.length === 2 && clips[1].startsWith('Collective health, last 7 days.'), clips[1])
    // a browser that will not copy: said plainly, with the words to copy by hand
    for (const [what, value] of [['refuses the clipboard', { clipboard: { writeText: async () => { throw new Error('NotAllowedError') } } }], ['has no clipboard', {}]]) {
      Object.defineProperty(globalThis, 'navigator', { configurable: true, writable: true, value })
      forget(); view = await openHealth(); threw = false
      try { await copyButton(view.draw()).props.onClick(); await settle() } catch { threw = true }
      drawn = view.draw()
      const notice = all(drawn).find(node => node.type === 'p' && node.props.role === 'alert'), box = all(drawn).find(node => node.type === 'textarea')
      check(`T-147 a browser that ${what} says so in plain words`, !threw && text(notice) === 'The summary could not be copied from here. Select the words below and copy them yourself.' && !text(drawn).includes('NotAllowedError') && !text(drawn).includes('Summary copied.'), text(notice))
      check(`T-147 ... and shows the summary to copy by hand (${what})`, box?.props.readOnly === true && box.props.value === healthSummaryText(figures, day, 0) && box.props['aria-label'] === 'Health summary')
    }
    // a drawer shut while the copy was on its way is left alone
    let finish
    Object.defineProperty(globalThis, 'navigator', { configurable: true, writable: true, value: { clipboard: { writeText: () => new Promise(resolve => { finish = resolve }) } } })
    view = await openHealth()
    const waiting = copyButton(view.draw()).props.onClick(); view.shut(); finish(); await waiting
    check('T-147 a drawer shut before the copy finished is not written to', !text(view.draw()).includes('Summary copied.'))
  } finally {
    globalThis.fetch = realFetch; globalThis.localStorage = realStorage; forget()
    if (realNavigator) Object.defineProperty(globalThis, 'navigator', realNavigator); else delete globalThis.navigator
    if (keptCompany === undefined) store.delete('dsh-crew-company'); else store.set('dsh-crew-company', keptCompany)
  }
}

// ==== T-161: Team view, "Switch tool...": preview who would move, then move them only on Confirm. ====
{
  let page, active
  const calls = []
  let answer = { switched: [], pending: [], skipped: [] }, failure = ''
  globalThis.fetch = async (url, options) => { calls.push({ url, options }); const bad = failure; return { ok: !bad, status: bad ? 400 : 200, json: async () => bad ? { error: bad } : answer } }
  globalThis.window.__ModuleLoader__ = { load: ({ factory }) => { page = factory(() => ({ Fragment: 'fragment',
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat() }),
    useState: start => { const at = active.at++, hooks = active.hooks; if (!(at in hooks)) hooks[at] = typeof start === 'function' ? start() : start; return [hooks[at], value => { hooks[at] = typeof value === 'function' ? value(hooks[at]) : value }] },
    useRef: start => { const at = active.at++; if (!(at in active.hooks)) active.hooks[at] = { current: start }; return active.hooks[at] },
    useEffect() {}, useMemo: make => make() })) } }
  new Function(readFileSync(fileURLToPath(new URL('../lib/client.js', import.meta.url)), 'utf8'))()
  const { OrgTab } = page
  const all = (node, out = []) => { if (node && typeof node === 'object') { out.push(node); for (const child of node.children ?? []) all(child, out) } return out }
  const text = node => typeof node === 'string' || typeof node === 'number' ? String(node) : node && typeof node === 'object' ? (node.children ?? []).map(text).join('') : ''
  const buttonBy = (tree, words) => all(tree).find(node => node.type === 'button' && text(node) === words)
  const settle = () => new Promise(resolve => setTimeout(resolve, 10))
  // hooks are kept for each component and key, so a new key starts that component afresh, as React does
  const kept = new Map()
  const expand = (node, path = 'r') => {
    if (!node || typeof node !== 'object') return node
    if (typeof node.type === 'function') {
      if (node.type.name !== 'SwitchTool') return node
      const key = `${path}/${node.props.key}`; if (!kept.has(key)) kept.set(key, [])
      const outer = active; active = { hooks: kept.get(key), at: 0 }; const out = node.type(node.props); active = outer
      return expand(out, key)
    }
    return { ...node, children: (node.children ?? []).map((child, at) => expand(child, `${path}.${at}`)) }
  }
  const orgHooks = []
  let refreshed = 0
  const team = [{ name: 'Ann', cli: 'claude', running: [] }, { name: 'Bob', cli: 'Claude', running: [] }, { name: 'Cy', cli: 'codex', running: [] }]
  const orgState = { company: 'main', agents: team, team, tasks: [], workers: [], now: '2026-12-24T12:00:00.000Z',
    runners: [{ id: 'claude', label: 'Claude Code' }, { id: 'codex', label: 'Codex' }, { id: 'gemini', label: 'Gemini' }], dsh: { models: [] }, modelBook: { models: [], uses: [] } }
  let nav = { tab: 'org' }
  const draw = () => { active = { hooks: orgHooks, at: 0 }; return expand(OrgTab({ state: orgState, nav, go: () => {}, refresh: () => { refreshed++ } })) }
  const card = () => all(draw()).find(node => node.type === 'div' && node.props.className === 'crew-card' && text(node).startsWith('Switch tool'))
  const selects = () => all(card()).filter(node => node.type === 'select')
  const from = () => selects()[0], to = () => selects()[1]
  const pick = (select, value) => select.props.onChange({ target: { value } })
  const typeModel = value => all(card()).find(node => node.type === 'input').props.onChange({ target: { value } })
  const press = async words => { buttonBy(card(), words).props.onClick(); await settle() }
  const sent = () => calls.map(call => ({ path: call.url.split('?')[0], method: call.options.method, body: JSON.parse(call.options.body) }))
  const shown = () => text(card())

  check('T-161 the bar is closed until asked for', !card() && buttonBy(draw(), 'Switch tool...')?.props['aria-pressed'] === false)
  buttonBy(draw(), 'Switch tool...').props.onClick()
  check('T-161 the button opens the bar', card() && buttonBy(draw(), 'Switch tool...').props['aria-pressed'] === true && calls.length === 0, shown())
  check('T-161 without a filter no tool is chosen and Preview waits', from().props.value === '' && buttonBy(card(), 'Preview').props.disabled === true)
  buttonBy(draw(), 'Switch tool...').props.onClick()
  check('T-161 the button closes the bar again', !card())
  buttonBy(draw(), 'Switch tool...').props.onClick()

  nav = { tab: 'org', tool: 'claude' }
  check('T-161 the tool filter fills in the tool to move from', from().props.value === 'claude', String(from().props.value))
  const offered = all(from()).filter(node => node.type === 'option').map(node => node.props.value)
  check('T-161 tools in use and tools available are offered once each', JSON.stringify(offered) === JSON.stringify(['', 'claude', 'codex', 'gemini']), JSON.stringify(offered))
  check('T-161 Preview waits for a target tool', buttonBy(card(), 'Preview').props.disabled === true)
  pick(to(), 'codex'); typeModel(' gpt-x ')
  answer = { switched: ['Ann'], pending: ['Bob'], skipped: [{ agent: 'Cy', reason: 'Already on codex gpt-x' }], dryRun: true }
  await press('Preview')
  const body = { fromCli: 'claude', cli: 'codex', model: 'gpt-x' }
  check('T-161 Preview asks for a dry run only', JSON.stringify(sent()) === JSON.stringify([{ path: '/crew/api/agents/switch-tool', method: 'POST', body: { ...body, dryRun: true } }]) && refreshed === 0, JSON.stringify(sent()))
  check('T-161 the preview counts are in plain words', shown().includes('1 switches now, 1 switches after its current run.'), shown())
  check('T-161 the preview lists who is skipped and why', shown().includes('1 skipped: Cy (Already on codex gpt-x)'), shown())
  check('T-161 the preview offers Confirm and Cancel', buttonBy(card(), 'Confirm') && buttonBy(card(), 'Cancel') && !buttonBy(card(), 'Preview'))

  calls.length = 0
  await press('Cancel')
  check('T-161 Cancel sends nothing and takes the preview away', calls.length === 0 && !shown().includes('switches now') && buttonBy(card(), 'Preview'), shown())
  await press('Preview')
  typeModel('other')
  check('T-161 changing a choice takes the preview away, so Confirm never differs from it', !buttonBy(card(), 'Confirm') && !shown().includes('switches now'), shown())

  typeModel('')
  answer = { switched: ['Ann', 'Dee'], pending: ['Bob', 'Eve'], skipped: [], dryRun: true }
  await press('Preview')
  check('T-161 several agents are counted in the plural', shown().includes('2 switch now, 2 switch after their current run.') && !shown().includes('skipped'), shown())
  calls.length = 0
  answer = { switched: ['Ann', 'Dee'], pending: ['Bob'], skipped: [] }
  await press('Confirm')
  check('T-161 Confirm sends the live switch once, with what was previewed', JSON.stringify(sent().map(call => call.body)) === JSON.stringify([{ fromCli: 'claude', cli: 'codex', model: '', dryRun: false }]), JSON.stringify(sent()))
  check('T-161 Confirm says what happened and refreshes the Team view', shown().includes('Done: 2 switched now, 1 will switch after its current run.') && refreshed === 1 && !buttonBy(card(), 'Confirm'), shown())

  answer = { switched: [], pending: [], skipped: [{ agent: 'Ann', reason: 'Already on codex' }], dryRun: true }
  await press('Preview')
  check('T-161 when nobody would move it says so, with no Confirm', shown().includes('No agents would switch.') && shown().includes('1 skipped: Ann (Already on codex)') && !buttonBy(card(), 'Confirm') && buttonBy(card(), 'Cancel'), shown())
  await press('Cancel')

  failure = 'No tool called codex'
  await press('Preview')
  check('T-161 a refused preview shows why and offers no Confirm', all(card()).some(node => node.props.role === 'alert' && text(node) === failure) && !buttonBy(card(), 'Confirm') && buttonBy(card(), 'Preview').props.disabled === false && refreshed === 1, shown())
  failure = ''
  answer = { switched: ['Ann'], pending: [], skipped: [], dryRun: true }
  await press('Preview')
  check('T-161 the old error goes once a preview works', !all(card()).some(node => node.props.role === 'alert'), shown())
  failure = 'Could not save the team'
  await press('Confirm')
  check('T-161 a failed switch shows why, can be tried again and still refreshes', all(card()).some(node => node.props.role === 'alert' && text(node) === failure) && buttonBy(card(), 'Confirm')?.props.disabled === false && !shown().includes('Done:') && refreshed === 2, shown())
  failure = ''

  nav = { tab: 'org', tool: 'codex' }
  check('T-161 a new filter starts again from that tool', from().props.value === 'codex' && to().props.value === '' && !buttonBy(card(), 'Confirm'), shown())
}

if (!process.exitCode) console.log(`${passed} checks passed`)
