// Search over a collective's past work: finds the right task, says where, and is not fooled by filler words.
import './tidy.mjs'
import assert from 'node:assert/strict'
import { hitText, rank, searchBoard, snippet, words } from '../lib/search.js'

let checks = 0
const check = (name, run) => { run(); checks++ }

const board = {
  tasks: [
    { id: 'T-1', title: 'Plan the calculator', description: 'Add, subtract, multiply and divide.', status: 'done', assignee: 'Commander', createdAt: '2026-12-01T10:00:00Z', thread: [
      { kind: 'comment', by: 'Commander', at: '2026-12-01T10:05:00Z', text: 'We decided to use Python for the calculator, with no outside libraries.' },
      { kind: 'status', by: 'Commander', at: '2026-12-01T10:06:00Z', text: 'set to done' }] },
    { id: 'T-2', title: 'Write the tests', description: 'Cover division by zero.', status: 'in_review', assignee: 'Tester-One', createdAt: '2026-12-02T10:00:00Z', thread: [
      { kind: 'comment', by: 'Tester-One', at: '2026-12-02T11:00:00Z', text: `${'Setup notes. '.repeat(40)}Division by zero now prints a friendly error instead of crashing. ${'More notes. '.repeat(40)}` },
      { kind: 'ask', by: 'Tester-One', at: '2026-12-02T11:30:00Z', text: 'May I delete the old test folder?' },
      { kind: 'answer', by: 'you', at: '2026-12-02T11:40:00Z', text: 'Yes, delete it.' }] },
    { id: 'T-3', title: 'Write the user guide', description: '', status: 'todo', assignee: 'Builder-Two', createdAt: '2026-12-03T10:00:00Z', thread: [] },
  ],
  goals: [{ id: 'G-1', title: 'Ship a small command-line calculator', description: 'With tests and a guide.', status: 'active', createdAt: '2026-12-01T09:00:00Z' }],
}

check('words drops filler and trims plurals', () => {
  assert.deepEqual(words('What did we decide about the Tests?'), ['decide', 'test'])
  assert.deepEqual(words('policies for T-12'), ['policy', 't-12'])
})
check('a decision is found in a comment, and the result says who wrote it', () => {
  const [first] = searchBoard(board, 'what did we decide about python')
  assert.equal(first.id, 'T-1'); assert.equal(first.where, 'Commander wrote'); assert.match(first.snippet, /Python/)
})
check('the snippet is cut around the words, not from the start', () => {
  const [first] = searchBoard(board, 'friendly error instead of crashing')
  assert.equal(first.id, 'T-2'); assert.match(first.snippet, /friendly error/); assert.ok(first.snippet.length < 260)
})
check('questions to the owner and the answers are searched too', () => {
  assert.equal(searchBoard(board, 'delete old folder')[0].id, 'T-2')
})
check('a title match finds a task with nothing else written on it', () => {
  assert.equal(searchBoard(board, 'user guide')[0].id, 'T-3')
})
check('goals are found and marked as goals', () => {
  const hit = searchBoard(board, 'ship command-line').find(entry => entry.id === 'G-1')
  assert.equal(hit.kind, 'goal')
})
check('a task number goes straight to that task', () => {
  assert.equal(searchBoard(board, 'T-3')[0].id, 'T-3')
})
check('one result per task, however many places match', () => {
  const hits = searchBoard(board, 'calculator')
  assert.equal(new Set(hits.map(hit => hit.id)).size, hits.length)
})
check('nothing to find gives nothing, and only filler words gives nothing', () => {
  assert.deepEqual(searchBoard(board, 'spaceship engines'), [])
  assert.deepEqual(searchBoard(board, 'what is the'), [])
  assert.deepEqual(rank([{ text: 'hello' }], ''), [])
})
check('a result reads as plain lines', () => {
  assert.match(hitText(searchBoard(board, 'python')[0]), /^T-1 \[done\] Commander: Plan the calculator\n    Commander wrote on 2026-12-01: /)
})
check('a quote has no markdown marks or table lines in it', () => {
  assert.equal(snippet('| A | **bold** |\n|---|---|\n`code` # title', ['bold']), 'A bold code title')
})
check('snippet leaves short text alone', () => { assert.equal(snippet('short text', ['text']), 'short text') })
// The same search written out plainly, keeping nothing: every text split and counted again each time.
const fullScan = ({ tasks, goals }, query, limit) => {
  const pieces = []
  for (const task of tasks) {
    pieces.push({ id: task.id, where: 'the task itself', text: `${task.title}\n${task.title}\n${task.description}` })
    for (const entry of task.thread) if (['comment', 'ask', 'answer'].includes(entry.kind) && entry.text.trim()) pieces.push({ id: task.id, where: `${entry.by} ${{ comment: 'wrote', ask: 'asked', answer: 'answered' }[entry.kind]}`, text: entry.text })
  }
  for (const goal of goals) pieces.push({ id: goal.id, where: 'the goal itself', text: `${goal.title}\n${goal.title}\n${goal.description}` })
  const wanted = [...new Set(words(query))], lists = pieces.map(piece => words(piece.text))
  const average = lists.reduce((sum, list) => sum + list.length, 0) / lists.length
  const holding = wanted.map(word => lists.filter(list => list.includes(word)).length)
  const best = new Map()
  pieces.map((piece, i) => {
    let score = 0, matched = 0
    wanted.forEach((word, w) => {
      const times = lists[i].filter(other => other === word).length
      if (!times) return
      matched++
      score += Math.log(1 + (pieces.length - holding[w] + 0.5) / (holding[w] + 0.5)) * (times * 2.4) / (times + 1.4 * (1 - 0.6 + 0.6 * lists[i].length / average))
    })
    return { ...piece, matched, score: score * (0.5 + 0.5 * matched / wanted.length) }
  }).filter(piece => piece.matched).sort((a, b) => b.score - a.score)
    .forEach(hit => { if (best.has(hit.id)) best.get(hit.id).more++; else best.set(hit.id, { ...hit, more: 0 }) })
  const total = hit => hit.score + Math.min(hit.more, 4) * 0.15
  return [...best.values()].sort((a, b) => total(b) - total(a)).slice(0, limit).map(({ id, where, score, more }) => ({ id, where, score: Number(score.toFixed(3)), more }))
}
check('6,700 tasks: a second search splits no text again, finds a changed text, and always equals a full scan', () => {
  const some = 'parser cache board worker worker search ranking merge file errors policies café t-12 retry'.split(' ')
  const say = (n, length) => Array.from({ length }, (_, i) => some[(n * 7 + i * i + (n >> 4)) % some.length]).join(' ')
  const at = '2026-12-01T10:00:00Z'
  const big = {
    tasks: Array.from({ length: 6700 }, (_, i) => ({ id: `T-${i + 1}`, title: `task ${say(i, 2)}`, description: say(i + 3, i % 9), status: 'done', createdAt: at,
      thread: Array.from({ length: i % 4 }, (_, k) => ({ kind: ['comment', 'ask', 'status', 'answer'][(i + k) % 4], by: 'W1', at, text: say(i * 3 + k, 5 + i % 11) })) })),
    goals: Array.from({ length: 20 }, (_, i) => ({ id: `G-${i + 1}`, title: say(i, 3), description: '', status: 'active', createdAt: at })),
  }
  const real = String.prototype.normalize
  let split = 0
  const search = (query, limit) => {
    split = 0
    String.prototype.normalize = function (...args) { if (String(this) !== query.toLowerCase()) split++; return real.apply(this, args) }
    try { return searchBoard(big, query, limit) } finally { String.prototype.normalize = real }
  }
  const same = (query, what) => { const hits = search(query, 50); assert.deepEqual(hits.map(({ id, where, score, more }) => ({ id, where, score, more })), fullScan(big, query, 50), `${what}: ${query}`); return hits }
  same('parser cache', 'first'); assert.ok(split > 6700, 'the first search reads everything')
  for (const query of ['parser cache', 'worker', 'worker worker policy', 'cafe errors retry nowhere', 'task']) { assert.equal(same(query, 'kept').length, 50); assert.equal(split, 0, 'no text was split again') }
  const hits = search('worker', 50); assert.ok(hits.some((hit, i) => hit.score === hits[i + 1]?.score && hit.more === hits[i + 1].more), 'ties are among them')

  assert.deepEqual(same('zeppelin', 'before'), [])
  big.tasks[4000].description = 'a zeppelin with a parser'
  assert.deepEqual(same('zeppelin', 'a changed description').map(hit => hit.id), ['T-4001']); assert.equal(split, 1, 'only the changed text')
  same('parser cache', 'a changed description')
  big.tasks[4000].thread.push({ kind: 'comment', by: 'W1', at, text: 'Zeppelin, zeppelin zeppelins.' })
  assert.deepEqual(same('zeppelin', 'a new comment').map(hit => [hit.id, hit.where, hit.more]), [['T-4001', 'W1 wrote', 1]]); assert.equal(split, 1)
  big.tasks[4000].thread.at(-1).text = 'gone'; big.tasks[4000].description = ''
  assert.deepEqual(same('zeppelin', 'taken out again'), []); assert.equal(split, 2)
  big.goals[3].title = 'Zeppelin'
  assert.deepEqual(same('zeppelin', 'a changed goal').map(hit => hit.id), ['G-4']); assert.equal(split, 1)
  big.tasks.splice(10, 5)
  same('parser cache', 'tasks removed'); assert.equal(split, 0)
})
console.log(`${checks} checks passed`)
