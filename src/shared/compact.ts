// Character budget for the model transcript. This is not a token count.
export const contextBudget = 24_000

export type CompactOptions<T> = {
  budget: number
  textOf: (message: T) => string
  roleOf: (message: T) => string
  keepRatio?: number
  summaryLimit?: number
}

// Folds earlier turns into one summary string and keeps the recent turns.
// A turn starts at each user message so a tool result is not left on its own.
export function compactByBudget<T>(messages: T[], options: CompactOptions<T>): { messages: T[]; summary: string | null } {
  const total = messages.reduce((sum, message) => sum + options.textOf(message).length, 0)
  if (total <= options.budget) return { messages, summary: null }

  const groups: T[][] = []
  for (const message of messages) {
    const role = options.roleOf(message)
    if (role === 'user' || groups.length === 0) groups.push([message])
    else groups[groups.length - 1].push(message)
  }
  if (groups.length <= 1) return { messages, summary: null }

  const keepRatio = options.keepRatio ?? 0.7
  const room = Math.max(1, Math.floor(options.budget * keepRatio))
  let keepFrom = groups.length - 1
  let keptLength = groupLength(groups[keepFrom], options.textOf)
  while (keepFrom > 0) {
    const nextLength = groupLength(groups[keepFrom - 1], options.textOf)
    if (keptLength + nextLength > room) break
    keepFrom -= 1
    keptLength += nextLength
  }

  const dropped = groups.slice(0, keepFrom).flat()
  const kept = groups.slice(keepFrom).flat()
  if (dropped.length === 0) return { messages, summary: null }
  return { messages: kept, summary: renderSummary(dropped, options) }
}

function groupLength<T>(group: T[], textOf: (message: T) => string): number {
  return group.reduce((sum, message) => sum + textOf(message).length, 0)
}

function renderSummary<T>(messages: T[], options: CompactOptions<T>): string {
  const limit = options.summaryLimit ?? 2_000
  const lines = ['此前对话摘要：']
  for (const message of messages) {
    const text = options.textOf(message).replace(/\s+/g, ' ').trim()
    if (text === '') continue
    lines.push(`${options.roleOf(message)}: ${text.slice(0, 180)}`)
    if (lines.join('\n').length >= limit) break
  }
  const summary = lines.join('\n')
  if (summary.length <= limit) return summary
  return `${summary.slice(0, limit - 1)}…`
}
