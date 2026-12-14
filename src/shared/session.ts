import { addUsage, emptyUsage, type PatchLine, type UsageTotals } from './kernel'
import {
  isDebugPhase,
  isPlanAction,
  isSessionMode,
  toolsFor,
  type DebugPhase,
  type PlanAction,
  type SessionMode,
  type TaskSpec,
  type TaskStatus
} from './mode'

export type TranscriptMessage =
  | { role: 'system' | 'user'; content: string }
  | {
      role: 'assistant'
      content: string | null
      tool_calls?: { id: string; type: 'function'; function: { name: string; arguments: string } }[]
    }
  | { role: 'tool'; tool_call_id: string; content: string }

export type SessionEvent =
  | { type: 'meta'; id: string; workspace: string; title: string; excerpt: string; createdAt: string; parentId?: string }
  | { type: 'user'; turnId: string; text: string }
  | { type: 'assistant'; turnId: string; text: string }
  | { type: 'tool'; turnId: string; name: string; detail: string; body: string }
  | { type: 'proposal'; turnId: string; proposalId: string; path: string; lines: PatchLine[] }
  | { type: 'proposal-resolved'; proposalId: string; status: 'applied' | 'rejected' }
  | { type: 'command'; turnId: string; proposalId: string; command: string; sensitive: boolean; phrase: string | null }
  | { type: 'command-resolved'; proposalId: string; status: 'ran' | 'rejected'; output?: string; exitCode?: number }
  | { type: 'error'; turnId: string; message: string }
  | { type: 'summary'; summaryId: string; text: string; keepTurnIds: string[] }
  | { type: 'api'; turnId: string; message: TranscriptMessage }
  | { type: 'usage'; turnId: string; promptTokens: number; completionTokens: number; chars: number; estimated: boolean }
  | { type: 'mode'; mode: SessionMode; at: string }
  | { type: 'plan'; planId: string; text: string }
  | { type: 'plan-resolved'; planId: string; action: PlanAction }
  | { type: 'debug'; phase: DebugPhase }
  | { type: 'tasks'; tasks: TaskSpec[] }
  | {
      type: 'task'
      taskId: string
      worktree: string
      branch: string
      status: TaskStatus
      title?: string
      base?: string
      stat?: string
      detail?: string
      childId?: string
    }

export type ProjectedTurn = {
  id: string
  role: 'user' | 'guai'
  text: string
  tools?: { name: string; detail: string; body: string }[]
  patches?: { path: string; lines: PatchLine[]; proposalId?: string; status?: 'pending' | 'applied' | 'rejected' }[]
  commands?: {
    proposalId: string
    command: string
    sensitive: boolean
    phrase?: string | null
    status: 'pending' | 'confirm' | 'ran' | 'rejected'
    output?: string
    exitCode?: number
  }[]
}

export type ProjectedPlan = { planId: string; text: string; action: PlanAction | null }

export type ProjectedTask = TaskSpec & {
  status?: TaskStatus
  worktree?: string
  branch?: string
  base?: string
  stat?: string
  detail?: string
  childId?: string
}

export type ProjectedPost = {
  id: string
  title: string
  excerpt: string
  date: string
  createdAt?: number
  workspace: string
  parentId?: string
  mode: SessionMode
  debugPhase: DebugPhase | null
  plan: ProjectedPlan | null
  tasks: ProjectedTask[]
  turns: ProjectedTurn[]
}

export type SessionSnapshot = {
  posts: ProjectedPost[]
  usage: Record<string, UsageTotals>
}

export type TaggedMessage = { turnId: string; message: TranscriptMessage }

type SummaryEvent = Extract<SessionEvent, { type: 'summary' }>

export function formatSessionDate(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return `${date.getMonth() + 1} 月 ${date.getDate()} 日`
}

export function projectSession(events: SessionEvent[]): { post: ProjectedPost; usage: UsageTotals; createdAt: string } | null {
  const meta = events.find((event) => event.type === 'meta')
  if (!meta || meta.type !== 'meta') return null
  const summaryAt = lastSummary(events)
  let turns: ProjectedTurn[]
  if (summaryAt >= 0) {
    const summary = events[summaryAt] as SummaryEvent
    const before = projectTurns(events.slice(0, summaryAt)).filter((turn) => summary.keepTurnIds.includes(turn.id))
    const after = projectTurns(events.slice(summaryAt + 1))
    turns = [{ id: summary.summaryId, role: 'guai', text: summary.text }, ...before, ...after]
  } else {
    turns = projectTurns(events)
  }
  closeUnresolved(turns)
  const firstUser = turns.find((turn) => turn.role === 'user')
  const view = projectView(events)
  return {
    createdAt: meta.createdAt,
    usage: usageOf(events),
    post: {
      id: meta.id,
      title: meta.title,
      excerpt: firstUser?.text || meta.excerpt,
      date: formatSessionDate(meta.createdAt),
      createdAt: Date.parse(meta.createdAt),
      workspace: meta.workspace,
      parentId: view.parentId,
      mode: view.mode,
      debugPhase: view.debugPhase,
      plan: view.plan,
      tasks: view.tasks,
      turns
    }
  }
}

export function modeOf(events: SessionEvent[]): SessionMode {
  return projectView(events).mode
}

export function debugPhaseOf(events: SessionEvent[]): DebugPhase | null {
  return projectView(events).debugPhase
}

export function planOf(events: SessionEvent[]): ProjectedPlan | null {
  return projectView(events).plan
}

export function tasksOf(events: SessionEvent[]): ProjectedTask[] {
  return projectView(events).tasks
}

export function policyTools(events: SessionEvent[], child = false): string[] {
  const mode = modeOf(events)
  const phase = mode === 'debug' ? (debugPhaseOf(events) ?? 'investigate') : null
  return toolsFor(mode, phase, child)
}

export function planUserText(action: PlanAction, text: string): string {
  if (action === 'build-here') return `按这个计划在当前文件夹里做：\n${text}`
  if (action === 'build-apart') return `按这个计划拆开做：\n${text}`
  return `按我改过的这段重写计划：\n${text}`
}

export function applyUserText(title: string): string {
  return `把「${title}」拿回来。`
}

export function planLeadEvents(input: { planId: string; text: string; action: PlanAction; at: string }): SessionEvent[] {
  const events: SessionEvent[] = [
    { type: 'plan', planId: input.planId, text: input.text },
    { type: 'plan-resolved', planId: input.planId, action: input.action }
  ]
  if (input.action === 'build-here') events.push({ type: 'mode', mode: 'agent', at: input.at })
  if (input.action === 'build-apart') events.push({ type: 'mode', mode: 'multitask', at: input.at })
  return events
}

function projectView(events: SessionEvent[]): {
  mode: SessionMode
  debugPhase: DebugPhase | null
  plan: ProjectedPlan | null
  tasks: ProjectedTask[]
  parentId?: string
} {
  let mode: SessionMode = 'agent'
  let debugPhase: DebugPhase | null = null
  let plan: ProjectedPlan | null = null
  let specs: TaskSpec[] = []
  const extra = new Map<string, ProjectedTask>()
  let parentId: string | undefined
  for (const event of events) {
    if (event.type === 'meta' && event.parentId) parentId = event.parentId
    else if (event.type === 'mode' && isSessionMode(event.mode)) mode = event.mode
    else if (event.type === 'debug' && isDebugPhase(event.phase)) debugPhase = event.phase
    else if (event.type === 'plan') plan = { planId: event.planId, text: event.text, action: null }
    else if (event.type === 'plan-resolved' && isPlanAction(event.action) && plan && plan.planId === event.planId) {
      plan = { planId: plan.planId, text: plan.text, action: event.action }
    } else if (event.type === 'tasks') specs = event.tasks
    else if (event.type === 'task') {
      const prev = extra.get(event.taskId)
      extra.set(event.taskId, {
        id: event.taskId,
        title: event.title || prev?.title || event.taskId,
        after: prev?.after ?? [],
        status: event.status,
        worktree: event.worktree,
        branch: event.branch,
        base: event.base ?? prev?.base,
        stat: event.stat ?? prev?.stat,
        detail: event.detail ?? prev?.detail,
        childId: event.childId ?? prev?.childId
      })
    }
  }
  const seen = new Set<string>()
  const tasks: ProjectedTask[] = []
  for (const spec of specs) {
    seen.add(spec.id)
    const row = extra.get(spec.id)
    tasks.push({ ...spec, ...row, id: spec.id, title: spec.title, after: spec.after })
  }
  for (const [id, row] of extra) if (!seen.has(id)) tasks.push(row)
  return { mode, debugPhase, plan, tasks, parentId }
}

export function modelTranscript(events: SessionEvent[]): TaggedMessage[] {
  const summaryAt = lastSummary(events)
  if (summaryAt < 0) return transcriptItems(events)
  const summary = events[summaryAt] as SummaryEvent
  const keep = new Set(summary.keepTurnIds)
  const before = transcriptItems(events.slice(0, summaryAt)).filter((item) => keep.has(item.turnId))
  const after = transcriptItems(events.slice(summaryAt + 1)).filter((item) => item.turnId !== summary.summaryId)
  return [{ turnId: summary.summaryId, message: { role: 'user', content: summary.text } }, ...before, ...after]
}

function lastSummary(events: SessionEvent[]): number {
  let index = -1
  for (let i = 0; i < events.length; i += 1) if (events[i].type === 'summary') index = i
  return index
}

function transcriptItems(events: SessionEvent[]): TaggedMessage[] {
  const items: TaggedMessage[] = []
  for (const event of events) {
    if (event.type === 'api') items.push({ turnId: event.turnId, message: event.message })
    else if (event.type === 'summary') items.push({ turnId: event.summaryId, message: { role: 'user', content: event.text } })
  }
  return items
}

function usageOf(events: SessionEvent[]): UsageTotals {
  return events.reduce((total, event) => {
    if (event.type !== 'usage') return total
    return addUsage(total, {
      promptTokens: event.promptTokens,
      completionTokens: event.completionTokens,
      chars: event.chars,
      estimated: event.estimated
    })
  }, emptyUsage)
}

function projectTurns(events: SessionEvent[]): ProjectedTurn[] {
  const turns: ProjectedTurn[] = []
  const byId = new Map<string, ProjectedTurn>()
  const take = (id: string, role: 'user' | 'guai'): ProjectedTurn => {
    const existing = byId.get(id)
    if (existing) return existing
    const turn: ProjectedTurn = { id, role, text: '' }
    byId.set(id, turn)
    turns.push(turn)
    return turn
  }
  const append = (turn: ProjectedTurn, text: string) => {
    if (text === '') return
    turn.text = turn.text ? `${turn.text}\n${text}` : text
  }

  for (const event of events) {
    if (event.type === 'user') append(take(event.turnId, 'user'), event.text)
    else if (event.type === 'assistant') append(take(event.turnId, 'guai'), event.text)
    else if (event.type === 'error') append(take(event.turnId, 'guai'), event.message)
    else if (event.type === 'tool') {
      const turn = take(event.turnId, 'guai')
      turn.tools = [...(turn.tools ?? []), { name: event.name, detail: event.detail, body: event.body }]
    } else if (event.type === 'proposal') {
      const turn = take(event.turnId, 'guai')
      turn.patches = [...(turn.patches ?? []), { path: event.path, lines: event.lines, proposalId: event.proposalId, status: 'pending' }]
    } else if (event.type === 'proposal-resolved') {
      for (const turn of turns) {
        turn.patches = turn.patches?.map((patch) => (patch.proposalId === event.proposalId ? { ...patch, status: event.status } : patch))
      }
    } else if (event.type === 'command') {
      const turn = take(event.turnId, 'guai')
      turn.commands = [
        ...(turn.commands ?? []),
        {
          proposalId: event.proposalId,
          command: event.command,
          sensitive: event.sensitive,
          phrase: event.phrase,
          status: 'pending'
        }
      ]
    } else if (event.type === 'command-resolved') {
      for (const turn of turns) {
        turn.commands = turn.commands?.map((command) =>
          command.proposalId === event.proposalId
            ? { ...command, status: event.status, output: event.output, exitCode: event.exitCode }
            : command
        )
      }
    } else if (event.type === 'summary') {
      append(take(event.summaryId, 'guai'), event.text)
    }
  }

  return turns.filter((turn) => turn.role === 'user' || turn.text !== '' || turn.tools?.length || turn.patches?.length || turn.commands?.length)
}

// A restarted session has no waiter left, so an unanswered card did not write or run.
function closeUnresolved(turns: ProjectedTurn[]): void {
  for (const turn of turns) {
    turn.patches = turn.patches?.map((patch) => (patch.status === 'pending' ? { ...patch, status: 'rejected' } : patch))
    turn.commands = turn.commands?.map((command) =>
      command.status === 'pending' || command.status === 'confirm' ? { ...command, status: 'rejected' } : command
    )
  }
}
