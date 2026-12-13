const text = value => String(value ?? '').trim()
const stamp = value => {
  const parsed = Date.parse(String(value ?? ''))
  return Number.isNaN(parsed) ? 0 : parsed
}
const values = value => value instanceof Map ? [...value.values()] : Array.isArray(value) ? value : Object.values(value ?? {})
const collectiveOf = company => ({ id: text(company?.id), name: text(company?.name) })
const taskIdOf = value => text(value) ? value : undefined
const first = (...choices) => choices.find(value => text(value))
const validAt = value => Boolean(text(value)) && !Number.isNaN(Date.parse(String(value)))
const newest = (thread, match) => Array.isArray(thread) ? thread.findLast(entry => match(entry)) : undefined

export function morningEntry({ company, taskId, what, why, undo, asked, answered } = {}) {
  return {
    at: new Date().toISOString(),
    taskId: taskIdOf(taskId),
    collective: collectiveOf(company),
    what: text(what),
    why: text(why),
    undo: text(undo),
    asked: text(asked),
    answered: text(answered),
  }
}

export function ownerWaiting(companies) {
  const entries = []
  for (const company of values(companies)) {
    const board = company?.board ?? {}
    const collective = collectiveOf(company)
    const tasks = typeof board.list === 'function' ? board.list() : values(board.tasks)
    for (const approval of values(board.approvals)) {
      if (approval?.status !== 'pending') continue
      const taskId = taskIdOf(approval.taskId)
      const task = tasks.find(candidate => taskId && taskIdOf(candidate?.id) === taskId)
      entries.push({
        waiting: true,
        at: first(approval.askedAt, approval.createdAt, approval.at),
        taskId,
        taskTitle: text(task?.title),
        collective,
        what: `${text(approval.by) || 'An agent'} is waiting for your answer.`,
        why: 'Only you can answer it.',
        undo: taskId ? `Open ${taskId} and answer the question.` : 'Answer the question on the Collective page.',
        asked: text(approval.text),
        answered: '',
      })
    }
    for (const task of tasks) {
      if (task?.attemptOf) continue
      if (task.status === 'in_review' && (typeof board.ownersToCheck !== 'function' || board.ownersToCheck(task) === true)) {
        const comment = newest(task.thread, entry => entry?.kind === 'comment' && String(entry.by ?? '').toLowerCase() === String(task.assignee ?? '').toLowerCase())
        const taskId = taskIdOf(task.id)
        entries.push({
          waiting: true,
          at: first(task.updatedAt, task.createdAt, comment?.at),
          taskId,
          taskTitle: text(task.title),
          collective,
          what: `${task.id} is ready for you to check.`,
          why: 'Only you can check it and bring the work in.',
          undo: `Open ${task.id} to check it, then keep the work or send it back.`,
          asked: text(comment?.text),
          answered: '',
        })
      } else if (task.status === 'blocked' && (typeof board.withBoss !== 'function' || board.withBoss(task) !== true)) {
        const status = newest(task.thread, entry => entry?.kind === 'status')
        const statusText = text(status?.text)
        const reason = /→\s*blocked:\s*([\s\S]+)$/.exec(statusText)?.[1] || statusText || text(task.failed?.words) || text(task.waiting) || 'It is stuck and cannot carry on without you.'
        const taskId = taskIdOf(task.id)
        entries.push({
          waiting: true,
          at: first(task.updatedAt, task.createdAt),
          taskId,
          taskTitle: text(task.title),
          collective,
          what: `${task.id} is stuck.`,
          why: reason,
          undo: `Open ${task.id} to see what it needs and say what to do.`,
          asked: reason,
          answered: '',
        })
      }
    }
  }
  return entries.sort((left, right) => {
    const leftValid = validAt(left.at), rightValid = validAt(right.at)
    if (leftValid !== rightValid) return leftValid ? -1 : 1
    return stamp(right.at) - stamp(left.at)
  })
}
