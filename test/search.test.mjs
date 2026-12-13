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
console.log(`${checks} checks passed`)
