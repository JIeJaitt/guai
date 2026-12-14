export const maxConcurrentTurns = 3

export const busyTurnMessage = '上一次还没结束。'

type Entry = {
  controller: AbortController
  parentId: string | null
  role: 'turn' | 'watch'
  taskId?: string
}

const entries = new Map<string, Entry>()
const sides = new Map<string, Set<AbortController>>()

export type ClaimResult =
  | { ok: true; queued: false; controller: AbortController }
  | { ok: true; queued: true }
  | { ok: false; message: string }

export function resetRunsForTests(): void {
  entries.clear()
}

export function hasRun(postId: string): boolean {
  return entries.has(postId)
}

export function turnSlots(): number {
  let count = 0
  for (const entry of entries.values()) if (entry.role === 'turn') count += 1
  return count
}

export function isRunning(): boolean {
  return entries.size > 0
}

export function claim(postId: string, parentId: string | null, role: 'turn' | 'watch', taskId?: string): ClaimResult {
  if (entries.has(postId)) return { ok: true, queued: true }
  if (role === 'turn' && turnSlots() >= maxConcurrentTurns) return { ok: false, message: busyTurnMessage }
  const controller = new AbortController()
  entries.set(postId, { controller, parentId, role, taskId })
  return { ok: true, queued: false, controller }
}

export function watchInstead(postId: string, controller: AbortController): void {
  const entry = entries.get(postId)
  if (entry && entry.controller === controller) entry.role = 'watch'
}

export function release(postId: string, controller: AbortController): void {
  const entry = entries.get(postId)
  if (entry && entry.controller === controller) entries.delete(postId)
}

export function trackAbort(postId: string, controller: AbortController): () => void {
  const set = sides.get(postId) ?? new Set<AbortController>()
  set.add(controller)
  sides.set(postId, set)
  return () => {
    set.delete(controller)
    if (set.size === 0) sides.delete(postId)
  }
}

export function stopTree(postId?: string): void {
  const ids = new Set<string>()
  if (!postId) {
    for (const id of entries.keys()) ids.add(id)
    for (const id of sides.keys()) ids.add(id)
  } else {
    ids.add(postId)
    for (const [id, entry] of entries) if (entry.parentId === postId) ids.add(id)
  }
  for (const id of ids) {
    entries.get(id)?.controller.abort()
    const extra = sides.get(id)
    if (!extra) continue
    for (const controller of extra) controller.abort()
  }
}

export function stopTask(parentId: string, taskId: string): void {
  for (const entry of entries.values()) {
    if (entry.parentId === parentId && entry.taskId === taskId) entry.controller.abort()
  }
}
