// Search over a collective's own work: tasks, what was said on them, and goals. Plain word matching ranked
// with BM25 (the idea is borrowed from benjiyaya/dsh-docindex-lite): no model, no index to keep, nothing to
// install. A board holds hundreds of pieces of text, not millions, so every search simply reads them all.

const STOP = new Set('a an and are as at be but by did do does for from had has have how i if in into is it its of on or so that the their then there these this to was we were what when where which who why will with you your about'.split(' '))

/** Words of a text, lower-cased, without accents, plurals trimmed, common filler words dropped. */
export function words(text) {
  const out = []
  for (const raw of String(text ?? '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').match(/[\p{L}\p{N}]+(?:-\d+)?/gu) ?? []) {
    if (STOP.has(raw)) continue
    // "tests" and "test", "policies" and "policy" should find each other; task ids such as t-12 stay whole
    const word = /^[a-z]{4,}$/.test(raw) ? raw.replace(/ies$/, 'y').replace(/(?<![su])s$/, '') : raw
    out.push(word)
  }
  return out
}

/** The stretch of text around the first place the query words appear, at most about `size` letters. */
export function snippet(text, wanted, size = 220) {
  // markdown marks and table lines are noise in a one-line quote
  const flat = String(text ?? '').replace(/```/g, ' ').replace(/[*`#>|]+|-{3,}/g, ' ').replace(/\s+/g, ' ').trim()
  if (flat.length <= size) return flat
  const lower = flat.toLowerCase()
  let at = -1
  for (const word of wanted) { const found = lower.indexOf(word.slice(0, Math.max(3, word.length - 1))); if (found >= 0 && (at < 0 || found < at)) at = found }
  const start = Math.max(0, (at < 0 ? 0 : at) - Math.round(size / 3))
  const cut = flat.slice(start, start + size)
  return `${start ? '… ' : ''}${cut.replace(/^\S*\s/, start ? '' : '$&').trim()}${start + size < flat.length ? ' …' : ''}`
}

/**
 * Rank pieces of text against a query. `pieces` is [{ text, ...anything }]. Returns the pieces that share at
 * least one word with the query, best first, each with a `score`.
 */
export function rank(pieces, query) {
  const wanted = [...new Set(words(query))]
  if (!wanted.length) return []
  const docs = pieces.map(piece => { const list = words(piece.text); const count = new Map(); for (const word of list) count.set(word, (count.get(word) ?? 0) + 1); return { piece, count, length: list.length } })
  const average = docs.reduce((sum, doc) => sum + doc.length, 0) / (docs.length || 1) || 1
  const k1 = 1.4, b = 0.6
  // how many pieces hold each wanted word, counted once for the whole search
  const holds = new Map(wanted.map(word => [word, 0]))
  for (const doc of docs) for (const word of wanted) if (doc.count.has(word)) holds.set(word, holds.get(word) + 1)
  const hits = []
  for (const doc of docs) {
    let score = 0, matched = 0
    for (const word of wanted) {
      const times = doc.count.get(word)
      if (!times) continue
      matched++
      const holding = holds.get(word)
      const rarity = Math.log(1 + (docs.length - holding + 0.5) / (holding + 0.5))
      score += rarity * (times * (k1 + 1)) / (times + k1 * (1 - b + b * doc.length / average))
    }
    // a piece that holds every word of the question beats one that repeats a single word many times
    if (matched) hits.push({ ...doc.piece, score: score * (0.5 + 0.5 * matched / wanted.length), matched })
  }
  return hits.sort((a, b) => b.score - a.score)
}

/**
 * Search a board. Returns up to `limit` results, one per task or goal, each saying where the words were found.
 * `tasks` are the board's tasks (with thread), `goals` its goals.
 */
export function searchBoard({ tasks = [], goals = [] }, query, limit = 8) {
  const pieces = []
  for (const task of tasks) {
    pieces.push({ text: `${task.title}\n${task.title}\n${task.description ?? ''}`, show: task.description || task.title, kind: 'task', id: task.id, where: 'the task itself', at: task.createdAt })
    const who = by => /^session:/.test(String(by)) ? 'a DSH session' : by
    for (const entry of task.thread ?? []) {
      if (!['comment', 'ask', 'answer'].includes(entry.kind) || !String(entry.text ?? '').trim()) continue
      pieces.push({ text: entry.text, show: entry.text, kind: 'task', id: task.id, where: entry.kind === 'ask' ? `${who(entry.by)} asked` : entry.kind === 'answer' ? `${who(entry.by)} answered` : `${who(entry.by)} wrote`, at: entry.at })
    }
  }
  for (const goal of goals) pieces.push({ text: `${goal.title}\n${goal.title}\n${goal.description ?? ''}`, show: goal.description || goal.title, kind: 'goal', id: goal.id, where: 'the goal itself', at: goal.createdAt })
  const wanted = [...new Set(words(query))]
  // a task number in the question ("T-12") finds that task straight away
  const named = new Set((String(query).match(/\b[TtGg]-\d+\b/g) ?? []).map(id => id.toUpperCase()))
  const best = new Map()
  for (const hit of rank(pieces, query)) {
    const key = hit.id, known = best.get(key)
    if (!known) best.set(key, { ...hit, more: 0 })
    else known.more++
  }
  for (const id of named) if (!best.has(id)) { const piece = pieces.find(entry => entry.id === id); if (piece) best.set(id, { ...piece, score: 0, more: 0 }) }
  const byId = new Map([...tasks.map(task => [task.id, task]), ...goals.map(goal => [goal.id, goal])])
  return [...best.values()]
    .sort((a, b) => (named.has(b.id) - named.has(a.id)) || (b.score + Math.min(b.more, 4) * 0.15) - (a.score + Math.min(a.more, 4) * 0.15))
    .slice(0, Math.max(1, Math.min(50, limit)))
    .map(hit => {
      const item = byId.get(hit.id)
      return { id: hit.id, kind: hit.kind, title: item.title, status: item.status, assignee: item.assignee, where: hit.where, at: hit.at, snippet: snippet(hit.show, wanted), score: Number(hit.score.toFixed(3)), more: hit.more }
    })
}

/** One result as a few plain lines, for a model or the command line. */
export const hitText = hit => `${hit.id} [${hit.status ?? hit.kind}]${hit.assignee ? ` ${hit.assignee}` : ''}: ${hit.title}\n    ${hit.where}${hit.at ? ` on ${String(hit.at).slice(0, 10)}` : ''}: ${hit.snippet}${hit.more ? `\n    (and ${hit.more} more place${hit.more === 1 ? '' : 's'} in ${hit.id})` : ''}`
