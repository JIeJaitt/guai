export const sessionModes = ['agent', 'ask', 'plan', 'debug', 'multitask'] as const

export type SessionMode = (typeof sessionModes)[number]

export const debugPhases = ['investigate', 'instrument', 'wait', 'fix', 'cleanup'] as const

export type DebugPhase = (typeof debugPhases)[number]

export type PlanAction = 'build-here' | 'build-apart' | 'revise'

export type TaskStatus = 'running' | 'done' | 'failed' | 'applied' | 'discarded'

export type TaskSpec = { id: string; title: string; after: string[] }

export const modeLabels: Record<SessionMode, string> = {
  agent: '现有',
  ask: '询问',
  plan: '计划',
  debug: '调试',
  multitask: '多任务'
}

const phaseLabels: Record<DebugPhase, string> = {
  investigate: '查原因',
  instrument: '加日志',
  wait: '等待复现',
  fix: '修改',
  cleanup: '清理'
}

export const modeSwitchNote = '这一轮仍用原来的模式结束。'

export const debugFixedText = '已经修好。请删掉调试日志，留下修复。'

export const debugOpenText = '问题还在。请继续加日志检验假设，先不要修复。'

const readOnlyTools = ['read_file', 'glob', 'grep', 'read_skill'] as const
const editTools = ['propose_edit', 'write_file'] as const

export function isSessionMode(value: unknown): value is SessionMode {
  return typeof value === 'string' && (sessionModes as readonly string[]).includes(value)
}

export function isDebugPhase(value: unknown): value is DebugPhase {
  return typeof value === 'string' && (debugPhases as readonly string[]).includes(value)
}

export function isPlanAction(value: unknown): value is PlanAction {
  return value === 'build-here' || value === 'build-apart' || value === 'revise'
}

export function isTaskStatus(value: unknown): value is TaskStatus {
  return value === 'running' || value === 'done' || value === 'failed' || value === 'applied' || value === 'discarded'
}

// Child turns are Agent tools without call_agent or propose_tasks. They cannot nest multitask.
export function toolsFor(mode: SessionMode, phase?: DebugPhase | null, child = false): string[] {
  if (child) return [...readOnlyTools, ...editTools, 'run_command']
  if (mode === 'agent') return [...readOnlyTools, ...editTools, 'run_command', 'call_agent']
  if (mode === 'ask' || mode === 'plan') return [...readOnlyTools]
  if (mode === 'multitask') return [...readOnlyTools, 'propose_tasks']
  const current = phase ?? 'investigate'
  if (current === 'instrument' || current === 'fix' || current === 'cleanup') return [...readOnlyTools, ...editTools]
  return [...readOnlyTools]
}

export function deniedToolMessage(mode: SessionMode, name: string, phase?: DebugPhase | null): string {
  if (mode === 'debug' && phase) return `调试模式的${phaseLabels[phase]}阶段不能使用 ${name}。`
  return `${modeLabels[mode]}模式不能使用 ${name}。`
}

export function rejectionFor(mode: SessionMode, phase: DebugPhase | null, name: string, child = false): string | null {
  if (toolsFor(mode, phase, child).includes(name)) return null
  return deniedToolMessage(mode, name, phase)
}

export type DebugStep =
  | { kind: 'model' }
  | { kind: 'user' }
  | { kind: 'fixed' }
  | { kind: 'open' }
  | { kind: 'tool'; name: string; approved: boolean }

export function stepDebug(phase: DebugPhase, step: DebugStep): { phase: DebugPhase; ended: boolean } {
  if (step.kind === 'model' && phase === 'investigate') return { phase: 'instrument', ended: false }
  if (step.kind === 'user' && phase === 'wait') return { phase: 'fix', ended: false }
  if (step.kind === 'fixed' && phase === 'fix') return { phase: 'cleanup', ended: false }
  if (step.kind === 'open' && phase === 'fix') return { phase: 'instrument', ended: false }
  if (step.kind === 'open' && phase === 'cleanup') return { phase: 'investigate', ended: false }
  if (step.kind === 'tool' && step.approved && (step.name === 'propose_edit' || step.name === 'write_file')) {
    if (phase === 'instrument') return { phase: 'wait', ended: false }
    if (phase === 'cleanup') return { phase: 'cleanup', ended: true }
  }
  return { phase, ended: false }
}

export function classifyTask(task: TaskSpec, status: ReadonlyMap<string, TaskStatus>): 'ready' | 'wait' | 'fail' {
  if (status.has(task.id)) return 'wait'
  for (const id of task.after) {
    const state = status.get(id)
    if (state === 'failed' || state === 'discarded') return 'fail'
    if (state !== 'done' && state !== 'applied') return 'wait'
  }
  return 'ready'
}

export function parseTaskSpecs(value: unknown): TaskSpec[] | null {
  if (!value || typeof value !== 'object') return null
  const raw = (value as { tasks?: unknown }).tasks
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 20) return null
  const tasks: TaskSpec[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') return null
    const row = item as Record<string, unknown>
    const id = typeof row.id === 'string' ? row.id.trim() : ''
    const title = typeof row.title === 'string' ? row.title.trim() : ''
    if (id === '' || title === '' || id.length > 80 || title.length > 200) return null
    const after = Array.isArray(row.after)
      ? row.after.filter((entry): entry is string => typeof entry === 'string' && entry.trim() !== '').map((entry) => entry.trim())
      : []
    tasks.push({ id, title, after })
  }
  if (new Set(tasks.map((task) => task.id)).size !== tasks.length) return null
  return tasks
}
