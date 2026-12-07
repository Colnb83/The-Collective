// The command line: what a typed or spoken order is taken to mean. Runs the page's own code without a browser.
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
check('nothing to stop', interpret('stop everything', { ...state, workers: [] })?.kind === 'none')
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

if (!process.exitCode) console.log(`${passed} checks passed`)
