import { addUsage, emptyUsage, type PatchLine, type UsageTotals } from './kernel'

export type TranscriptMessage =
  | { role: 'system' | 'user'; content: string }
  | {
      role: 'assistant'
      content: string | null
      tool_calls?: { id: string; type: 'function'; function: { name: string; arguments: string } }[]
    }
  | { role: 'tool'; tool_call_id: string; content: string }

export type SessionEvent =
  | { type: 'meta'; id: string; workspace: string; title: string; excerpt: string; createdAt: string }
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

export type ProjectedPost = {
  id: string
  title: string
  excerpt: string
  date: string
  createdAt?: number
  workspace: string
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
      turns
    }
  }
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
