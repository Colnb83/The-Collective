// The rule loop, without DSH, a model, or a CLI. Run with: node test/playbook.test.mjs
import './tidy.mjs'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PLAYBOOK_CHARS, adopt, playbookBlock, playbookView, propose, reject } from '../lib/playbook/index.js'

const stateDir = mkdtempSync(join(tmpdir(), 'crew-rules-'))
const edit = (op, id, text, title) => ({ op, id, text, title })
let passed = 0
const check = (name, fn) => {
  try { fn(); passed++; console.log(`ok   ${name}`) }
  catch (error) { console.log(`FAIL ${name}\n     ${error.message}`); process.exitCode = 1 }
}

check('a new agent has no rules and costs nothing in its prompt', () => {
  assert.equal(playbookBlock(stateDir, 'Builder'), '')
  assert.equal(playbookView(stateDir, 'Builder').sections.length, 0)
})

check('a proposal waits, and changes nothing yet', () => {
  const made = propose(stateDir, 'Builder', { summary: 'kept rewriting the whole file', edits: [edit('add', 'small-diffs', 'Change only what the task asks for. Leave the rest of the file alone.')] })
  assert.equal(made.waiting, 1)
  assert.equal(playbookBlock(stateDir, 'Builder'), '', 'nothing is live before the owner adopts it')
})

check('adopting puts the rule at the top of every run, once', () => {
  const view = playbookView(stateDir, 'Builder')
  adopt(stateDir, 'Builder', view.proposals[0].id, { lesson: 'he said stop rewriting the file' })
  const block = playbookBlock(stateDir, 'Builder')
  assert.match(block, /small-diffs|Change only what the task asks for/)
  assert.equal((block.match(/Change only what the task asks for/g) ?? []).length, 1)
  assert.equal(playbookView(stateDir, 'Builder').proposalCount, 0)
})

check('a second rule adds to the first instead of replacing it', () => {
  const made = propose(stateDir, 'Builder', { summary: 'ran the tests himself', edits: [edit('add', 'no-self-test', 'Never run the tests or claim a pass. The owner tests.')] })
  adopt(stateDir, 'Builder', made.version)
  const block = playbookBlock(stateDir, 'Builder')
  assert.match(block, /Change only what the task asks for/)
  assert.match(block, /Never run the tests/)
})

check('a rule can be tightened by id', () => {
  const made = propose(stateDir, 'Builder', { summary: 'still too broad', edits: [edit('update', 'small-diffs', 'Change only the lines the task names.')] })
  adopt(stateDir, 'Builder', made.version)
  const block = playbookBlock(stateDir, 'Builder')
  assert.match(block, /Change only the lines the task names/)
  assert.doesNotMatch(block, /Change only what the task asks for/)
})

check('a rule can be removed', () => {
  const made = propose(stateDir, 'Builder', { summary: 'not needed any more', edits: [{ op: 'remove', id: 'no-self-test' }] })
  adopt(stateDir, 'Builder', made.version)
  assert.doesNotMatch(playbookBlock(stateDir, 'Builder'), /Never run the tests/)
})

check('turning a proposal down keeps the lesson and stops offering it', () => {
  const made = propose(stateDir, 'Builder', { summary: 'wanted shorter output', edits: [edit('add', 'short-output', 'Answer in one paragraph.')] })
  assert.equal(playbookView(stateDir, 'Builder').proposalCount, 1)
  reject(stateDir, 'Builder', made.version, 'that rule was about his video script, not about code')
  const view = playbookView(stateDir, 'Builder')
  assert.equal(view.proposalCount, 0, 'a turned-down rule is no longer offered')
  assert.equal(view.lessonCount > 0, true, 'the lesson survives')
  assert.doesNotMatch(playbookBlock(stateDir, 'Builder'), /one paragraph/)
})

check('the same proposal twice does not grow the log', () => {
  const before = playbookView(stateDir, 'Builder').versions
  const first = propose(stateDir, 'Builder', { summary: 'same', edits: [edit('add', 'be-brief', 'Be brief.')] })
  const second = propose(stateDir, 'Builder', { summary: 'same', edits: [edit('add', 'be-brief', 'Be brief.')] })
  assert.equal(first.version, second.version)
  assert.equal(second.created, false)
  assert.equal(playbookView(stateDir, 'Builder').versions, before + 1)
})

check('a rule id that does not exist cannot be updated', () => {
  assert.throws(() => propose(stateDir, 'Builder', { summary: 'x', edits: [edit('update', 'no-such-rule', 'text')] }), /no rule called that/)
})

check('the prompt budget is enforced before anything is written', () => {
  const before = playbookView(stateDir, 'Builder').versions
  const chunk = 'x'.repeat(900)
  const edits = [edit('add', 'bulk-a', chunk), edit('add', 'bulk-b', chunk), edit('add', 'bulk-c', chunk)]
  assert.throws(() => propose(stateDir, 'Builder', { summary: 'too big', edits }), /over the /)
  assert.equal(playbookView(stateDir, 'Builder').versions, before, 'nothing was written')
})

check('rules belong to one agent only', () => {
  assert.equal(playbookBlock(stateDir, 'Rebuilder'), '')
  assert.equal(playbookBlock(stateDir, 'builder'), playbookBlock(stateDir, 'Builder'), 'the name is matched case-insensitively')
})

check('a run that is not on the team cannot have rules', () => {
  assert.throws(() => propose(stateDir, '', { summary: 'x', edits: [edit('add', 'a', 'b')] }), /not on the team/)
})

// The Queen's shipped playbook: what running a live hive taught, in plain words that fit any hive.
const shipped = readFileSync(new URL('../lib/queen-playbook.md', import.meta.url), 'utf8')
const section = title => shipped.split(`## ${title}\n`)[1]?.split('\n## ')[0] ?? ''
const bullets = text => text.split(/\n(?=- )/).filter(one => one.startsWith('- ')).map(one => one.replace(/\s+/g, ' '))
const lesson = (title, pattern) => bullets(section(title)).find(one => pattern.test(one)) ?? ''

check('the Queen\'s playbook watches for paperwork and ceremony drift', () => {
  const rule = lesson('Keeping it running', /workRatio24h/)
  assert.match(rule, /health view/); assert.match(rule, /only changed notes or tests/); assert.match(rule, /paperwork and ceremony/)
  assert.match(lesson('Keeping it running', /tiny cards/), /only add tests or notes/)
})

check('the Queen\'s playbook offers keeping the scarcest allowance out of lead seats, as the owner\'s choice', () => {
  const rule = lesson('Building a collective', /optional policy/)
  assert.match(rule, /scarcest, dearest allowance out of managing and lead seats/); assert.match(rule, /owner's choice/)
})

check('the Queen\'s playbook does not trust a timing taken under load', () => {
  const rule = lesson('Keeping it running', /timing/)
  assert.match(rule, /quiet machine/); assert.match(rule, /write the load down/); assert.match(rule, /heavy load/)
})

check('the Queen\'s playbook says this computer alone is not the owner when the host has no sign-in', () => {
  const rule = lesson('Keeping it running', /owner secret/)
  assert.match(rule, /host has no sign-in/); assert.match(rule, /not by that alone the owner/); assert.match(rule, /fresh at each start/)
  assert.match(rule, /never hand the secret to a worker/)
})

check('the Queen\'s playbook keeps task threads and worker results bounded', () => {
  const rule = lesson('Keeping it running', /bounded/)
  assert.match(rule, /task's thread and a worker's result are both capped/); assert.match(rule, /never raise a cap/)
})

check('the Queen\'s playbook stays short and names no model, tool or vendor', () => {
  assert.match(shipped, /no model or tool named/)
  assert.doesNotMatch(shipped, /\b(claude|anthropic|fable|opus|sonnet|haiku|mythos|openai|gpt|codex|chatgpt|gemini|google|grok|xai|llama|ollama|mistral|qwen|deepseek|kimi|copilot|cursor|aider|opencode|github|docker|npm)\b/i)
  assert.doesNotMatch(shipped, /\bWave \d|\bT-\d/, 'a lesson is a rule, not a history of where it came from')
  for (const title of ['Building a collective', 'Keeping it running']) for (const one of bullets(section(title)).filter(one => /optional policy|workRatio24h|timing|owner secret|bounded/.test(one))) assert.ok(one.length <= 360, `kept short: ${one.slice(0, 40)}`)
  assert.ok(shipped.length < 12_000, `the whole playbook stays small (${shipped.length})`)
})

console.log(`\n${passed} checks passed${process.exitCode ? ' - with failures above' : ''}`)
