export type StoredMessage =
  | { role: 'user'; content: string }
  | {
      role: 'assistant'
      content: string | null
      tool_calls?: { id: string; type: 'function'; function: { name: string; arguments: string } }[]
    }
  | { role: 'tool'; tool_call_id: string; content: string }

export type HistoryLine = { kind: 'ctx' | 'add' | 'del'; text: string }

export type HistoryPatch = {
  path: string
  lines: HistoryLine[]
  proposalId?: string
  status?: 'pending' | 'applied' | 'rejected'
}

export type HistoryCommand = {
  proposalId: string
  command: string
  sensitive: boolean
  status: 'pending' | 'ran' | 'rejected'
  output?: string
  exitCode?: number
}

export type HistoryTurn = {
  id: string
  role: 'user' | 'guai'
  text: string
  tools?: { name: string; detail: string; body: string }[]
  patch?: HistoryPatch
  patches?: HistoryPatch[]
  commands?: HistoryCommand[]
}

export type HistoryPost = {
  id: string
  title: string
  excerpt: string
  date: string
  createdAt?: number
  turns: HistoryTurn[]
}

type Entry = {
  posts: HistoryPost[]
  sessions: Record<string, StoredMessage[]>
}

export type HistoryStore = {
  version: 1
  workspaces: Record<string, Entry>
}

const maxPosts = 40
const maxTurns = 200

export function emptyStore(): HistoryStore {
  return { version: 1, workspaces: {} }
}

export function readStore(raw: string): HistoryStore {
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object') return emptyStore()
    if ((parsed as { version?: unknown }).version !== 1) return emptyStore()
    const workspaces = (parsed as { workspaces?: unknown }).workspaces
    if (!workspaces || typeof workspaces !== 'object') return emptyStore()
    return { version: 1, workspaces: workspaces as HistoryStore['workspaces'] }
  } catch {
    return emptyStore()
  }
}

export function parsePosts(value: unknown): HistoryPost[] {
  if (!Array.isArray(value)) return []
  const posts: HistoryPost[] = []
  for (const item of value) {
    const post = parsePost(item)
    if (!post) continue
    posts.push(post)
    if (posts.length >= maxPosts) break
  }
  return posts
}

// A card left open when the app quit can no longer be approved.
export function closePending(posts: HistoryPost[]): HistoryPost[] {
  return posts.map((post) => ({
    ...post,
    turns: post.turns.map((turn) => ({
      ...turn,
      patch: turn.patch?.status === 'pending' ? { ...turn.patch, status: 'rejected' } : turn.patch,
      patches: turn.patches?.map((patch) => (patch.status === 'pending' ? { ...patch, status: 'rejected' } : patch)),
      commands: turn.commands?.map((command) => (command.status === 'pending' ? { ...command, status: 'rejected' } : command))
    }))
  }))
}

export function postsOf(store: HistoryStore, workspace: string): HistoryPost[] {
  const entry = store.workspaces[workspace]
  if (!entry) return []
  return parsePosts(entry.posts)
}

export function sessionsOf(store: HistoryStore, workspace: string): Record<string, StoredMessage[]> {
  const entry = store.workspaces[workspace]
  if (!entry || !entry.sessions || typeof entry.sessions !== 'object') return {}
  return parseSessions(entry.sessions)
}

export function putPosts(store: HistoryStore, workspace: string, posts: unknown): HistoryStore {
  const kept = parsePosts(posts)
  const ids = new Set(kept.map((post) => post.id))
  const previous = sessionsOf(store, workspace)
  const sessions: Record<string, StoredMessage[]> = {}
  for (const id of ids) {
    if (previous[id]) sessions[id] = previous[id]
  }
  return {
    version: 1,
    workspaces: {
      ...store.workspaces,
      [workspace]: { posts: kept, sessions }
    }
  }
}

export function putSession(store: HistoryStore, workspace: string, postId: string, messages: StoredMessage[]): HistoryStore {
  const entry = store.workspaces[workspace]
  const posts = entry ? parsePosts(entry.posts) : []
  const sessions = entry ? parseSessions(entry.sessions) : {}
  sessions[postId] = sanitizeMessages(messages)
  return {
    version: 1,
    workspaces: {
      ...store.workspaces,
      [workspace]: { posts, sessions }
    }
  }
}

export function sanitizeMessages(value: unknown): StoredMessage[] {
  if (!Array.isArray(value)) return []
  const messages: StoredMessage[] = []
  for (const item of value) {
    const message = parseMessage(item)
    if (!message) break
    messages.push(message)
  }
  return trimDangling(messages)
}

function trimDangling(messages: StoredMessage[]): StoredMessage[] {
  const kept: StoredMessage[] = []
  let index = 0
  while (index < messages.length) {
    const message = messages[index]
    if (message.role === 'user') {
      kept.push(message)
      index += 1
      continue
    }
    if (message.role !== 'assistant') break
    const calls = message.tool_calls ?? []
    if (calls.length === 0) {
      kept.push(message)
      index += 1
      continue
    }
    const expected = new Set(calls.map((call) => call.id))
    const tools: StoredMessage[] = []
    let cursor = index + 1
    while (cursor < messages.length && messages[cursor].role === 'tool') {
      const tool = messages[cursor]
      if (tool.role === 'tool' && expected.has(tool.tool_call_id)) {
        tools.push(tool)
        expected.delete(tool.tool_call_id)
      }
      cursor += 1
    }
    if (expected.size > 0) break
    kept.push(message, ...tools)
    index = cursor
  }
  return kept
}

function parsePost(value: unknown): HistoryPost | null {
  if (!value || typeof value !== 'object') return null
  const record = value as Record<string, unknown>
  const id = shortText(record.id, 80)
  const title = shortText(record.title, 80)
  const excerpt = text(record.excerpt, 20_000)
  const date = shortText(record.date, 40)
  if (!id || !title || excerpt === null || !date || !Array.isArray(record.turns)) return null
  const turns: HistoryTurn[] = []
  for (const item of record.turns) {
    const turn = parseTurn(item)
    if (!turn) continue
    turns.push(turn)
    if (turns.length >= maxTurns) break
  }
  const createdAt = typeof record.createdAt === 'number' && Number.isFinite(record.createdAt) ? record.createdAt : undefined
  return { id, title, excerpt, date, createdAt, turns }
}

function parseTurn(value: unknown): HistoryTurn | null {
  if (!value || typeof value !== 'object') return null
  const record = value as Record<string, unknown>
  const id = shortText(record.id, 80)
  const role = record.role === 'user' || record.role === 'guai' ? record.role : null
  const body = text(record.text, 100_000)
  if (!id || !role || body === null) return null
  const tools = Array.isArray(record.tools) ? record.tools.map(parseTool).filter((item) => item !== null) : undefined
  const patch = parsePatch(record.patch)
  const patches = Array.isArray(record.patches) ? record.patches.map(parsePatch).filter((item) => item !== null) : undefined
  const commands = Array.isArray(record.commands) ? record.commands.map(parseCommand).filter((item) => item !== null) : undefined
  return { id, role, text: body, tools, patch: patch ?? undefined, patches, commands }
}

function parseTool(value: unknown): { name: string; detail: string; body: string } | null {
  if (!value || typeof value !== 'object') return null
  const record = value as Record<string, unknown>
  const name = shortText(record.name, 40)
  const detail = text(record.detail, 1_000)
  const body = text(record.body, 20_000)
  if (!name || detail === null || body === null) return null
  return { name, detail, body }
}

function parsePatch(value: unknown): HistoryPatch | null {
  if (!value || typeof value !== 'object') return null
  const record = value as Record<string, unknown>
  const file = text(record.path, 1_000)
  if (file === null || !Array.isArray(record.lines)) return null
  const lines: HistoryLine[] = []
  for (const item of record.lines) {
    if (!item || typeof item !== 'object') continue
    const line = item as Record<string, unknown>
    const kind = line.kind === 'ctx' || line.kind === 'add' || line.kind === 'del' ? line.kind : null
    const body = text(line.text, 4_000)
    if (!kind || body === null) continue
    lines.push({ kind, text: body })
    if (lines.length >= 500) break
  }
  const status = record.status === 'pending' || record.status === 'applied' || record.status === 'rejected' ? record.status : undefined
  const proposalId = shortText(record.proposalId, 80) ?? undefined
  return { path: file, lines, proposalId, status }
}

function parseCommand(value: unknown): HistoryCommand | null {
  if (!value || typeof value !== 'object') return null
  const record = value as Record<string, unknown>
  const proposalId = shortText(record.proposalId, 80)
  const command = text(record.command, 8_000)
  const status = record.status === 'pending' || record.status === 'ran' || record.status === 'rejected' ? record.status : null
  if (!proposalId || command === null || !status || typeof record.sensitive !== 'boolean') return null
  const output = record.output === undefined ? undefined : (text(record.output, 20_000) ?? undefined)
  const exitCode = typeof record.exitCode === 'number' && Number.isFinite(record.exitCode) ? record.exitCode : undefined
  return { proposalId, command, sensitive: record.sensitive, status, output, exitCode }
}

function parseSessions(value: unknown): Record<string, StoredMessage[]> {
  if (!value || typeof value !== 'object') return {}
  const sessions: Record<string, StoredMessage[]> = {}
  for (const [id, messages] of Object.entries(value as Record<string, unknown>)) {
    if (id.length === 0 || id.length > 80) continue
    sessions[id] = sanitizeMessages(messages)
  }
  return sessions
}

function parseMessage(value: unknown): StoredMessage | null {
  if (!value || typeof value !== 'object') return null
  const record = value as Record<string, unknown>
  if (record.role === 'user') {
    const content = text(record.content, 20_000)
    return content === null ? null : { role: 'user', content }
  }
  if (record.role === 'tool') {
    const id = shortText(record.tool_call_id, 80)
    const content = text(record.content, 200_000)
    return id && content !== null ? { role: 'tool', tool_call_id: id, content } : null
  }
  if (record.role !== 'assistant') return null
  const content = record.content === null ? null : text(record.content, 100_000)
  if (content === null && record.content !== null) return null
  const toolCalls = Array.isArray(record.tool_calls) ? record.tool_calls.map(parseToolCall).filter((item) => item !== null) : undefined
  return { role: 'assistant', content, tool_calls: toolCalls && toolCalls.length > 0 ? toolCalls : undefined }
}

function parseToolCall(
  value: unknown
): { id: string; type: 'function'; function: { name: string; arguments: string } } | null {
  if (!value || typeof value !== 'object') return null
  const record = value as Record<string, unknown>
  const id = shortText(record.id, 80)
  const fn = record.function
  if (!id || !fn || typeof fn !== 'object') return null
  const name = shortText((fn as Record<string, unknown>).name, 80)
  const args = text((fn as Record<string, unknown>).arguments, 200_000)
  if (!name || args === null) return null
  return { id, type: 'function', function: { name, arguments: args } }
}

function shortText(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (trimmed.length === 0 || trimmed.length > max) return null
  return trimmed
}

function text(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null
  return value.length > max ? value.slice(0, max) : value
}
