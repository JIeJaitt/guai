import { randomUUID } from 'crypto'
import { applyReplacement, commitEdit, readWorkspaceFile } from './files'
import { commandIsSensitive, runCommand } from './shell'
import { readKey, readState } from './store'
import { completionsUrl, type KernelEvent, type KernelResult } from '../shared/kernel'

type Emit = (event: KernelEvent) => void

type ToolCall = { id: string; name: string; arguments: string }

type ApiMessage =
  | { role: 'system' | 'user'; content: string }
  | {
      role: 'assistant'
      content: string | null
      tool_calls?: { id: string; type: 'function'; function: { name: string; arguments: string } }[]
    }
  | { role: 'tool'; tool_call_id: string; content: string }

type Session = { messages: ApiMessage[] }

const sessions = new Map<string, Session>()
const waiters = new Map<string, (accept: boolean) => void>()
const edits = new Map<string, { root: string; path: string; oldString: string; newString: string }>()
const commands = new Map<string, { root: string; command: string }>()

let running = false

const tools = [
  {
    type: 'function',
    function: {
      name: 'read_file',
      description: 'Read a UTF-8 text file inside the workspace.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Path relative to the workspace root.' }
        },
        required: ['path']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'propose_edit',
      description: 'Propose one exact text replacement. Nothing is written until the user approves.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string' },
          old_string: { type: 'string', description: 'Exact text to replace. It must occur once.' },
          new_string: { type: 'string', description: 'Replacement text. An empty string deletes the match.' }
        },
        required: ['path', 'old_string', 'new_string']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'run_command',
      description: 'Run one PowerShell command with the workspace as the working directory. It does not start until the user approves.',
      parameters: {
        type: 'object',
        properties: {
          command: { type: 'string', description: 'The PowerShell command to run.' }
        },
        required: ['command']
      }
    }
  }
]

export function isRunning(): boolean {
  return running
}

export function resetSessions(): void {
  sessions.clear()
}

export function resolveProposal(proposalId: string, accept: boolean): boolean {
  const resolve = waiters.get(proposalId)
  if (!resolve) return false
  waiters.delete(proposalId)
  resolve(accept)
  return true
}

function systemPrompt(workspace: string): string {
  return [
    '你是 guai，跑在这台电脑上的本地助手。',
    `工作区是：${workspace}`,
    '先用 read_file 看文件，再用 propose_edit 提出一处精确替换。',
    'old_string 必须和文件里的原文一致，并且只出现一次。',
    '需要跑命令时用 run_command。工作目录是这个工作区。',
    'propose_edit 和 run_command 都要等用户批准，批准前不要声称已经写入或已经运行。',
    '一次回复只提出一个需要批准的动作。',
    '用中文回复。'
  ].join('\n')
}

function clip(text: string): string {
  return text.length > 4000 ? `${text.slice(0, 4000)}\n…` : text
}

function safeMessage(body: string, key: string): string {
  let message = ''
  try {
    const parsed = JSON.parse(body) as { error?: { message?: string } }
    if (typeof parsed.error?.message === 'string') message = parsed.error.message
  } catch {
    message = ''
  }
  if (key && message.includes(key)) message = ''
  return message.replace(/\s+/g, ' ').slice(0, 180)
}

async function complete(input: {
  url: string
  key: string
  model: string
  messages: ApiMessage[]
  onDelta: (text: string) => void
}): Promise<{ content: string; toolCalls: ToolCall[] }> {
  const response = await fetch(input.url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${input.key}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      model: input.model,
      messages: input.messages,
      tools,
      stream: true
    }),
    signal: AbortSignal.timeout(120_000)
  })
  if (!response.ok) {
    const detail = safeMessage(await response.text(), input.key)
    const status = response.status === 401 ? '密钥没有通过。' : `接口没有接上（${response.status}）。`
    throw new Error(detail ? `${status}${detail}` : status)
  }
  const contentType = response.headers.get('content-type') ?? ''
  if (contentType.includes('application/json')) {
    return readJson(await response.json(), input.onDelta)
  }
  if (!response.body) throw new Error('接口没有返回内容。')
  return readSse(response.body, input.onDelta)
}

function readJson(payload: unknown, onDelta: (text: string) => void): { content: string; toolCalls: ToolCall[] } {
  const message = (payload as { choices?: { message?: { content?: string | null; tool_calls?: RawToolCall[] } }[] })
    .choices?.[0]?.message
  const content = typeof message?.content === 'string' ? message.content : ''
  if (content) onDelta(content)
  return { content, toolCalls: normalizeTools(message?.tool_calls ?? []) }
}

type RawToolCall = { id?: string; function?: { name?: string; arguments?: string } }

function normalizeTools(calls: RawToolCall[]): ToolCall[] {
  return calls.map((call, index) => ({
    id: call.id || `call_${index}`,
    name: call.function?.name ?? '',
    arguments: call.function?.arguments ?? ''
  }))
}

async function readSse(body: ReadableStream<Uint8Array>, onDelta: (text: string) => void): Promise<{ content: string; toolCalls: ToolCall[] }> {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let content = ''
  const tools = new Map<number, ToolCall>()
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const lines = buffer.split('\n')
    buffer = lines.pop() ?? ''
    for (const line of lines) {
      const trimmed = line.trim()
      if (!trimmed.startsWith('data:')) continue
      const data = trimmed.slice(5).trim()
      if (data === '' || data === '[DONE]') continue
      let payload: {
        choices?: { delta?: { content?: string | null; tool_calls?: { index?: number; id?: string; function?: { name?: string; arguments?: string } }[] } }[]
      }
      try {
        payload = JSON.parse(data) as typeof payload
      } catch {
        continue
      }
      const delta = payload.choices?.[0]?.delta
      if (!delta) continue
      if (typeof delta.content === 'string' && delta.content) {
        content += delta.content
        onDelta(delta.content)
      }
      for (const call of delta.tool_calls ?? []) {
        const index = typeof call.index === 'number' ? call.index : 0
        const current = tools.get(index) ?? { id: '', name: '', arguments: '' }
        if (call.id) current.id = call.id
        if (call.function?.name) current.name += call.function.name
        if (call.function?.arguments) current.arguments += call.function.arguments
        tools.set(index, current)
      }
    }
  }
  return {
    content,
    toolCalls: [...tools.entries()]
      .sort((left, right) => left[0] - right[0])
      .map(([, call], index) => ({ ...call, id: call.id || `call_${index}` }))
  }
}

function argsOf(call: ToolCall): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(call.arguments) as unknown
    if (!parsed || typeof parsed !== 'object') return null
    return parsed as Record<string, unknown>
  } catch {
    return null
  }
}

function stringArg(record: Record<string, unknown> | null, key: string): string | null {
  const value = record?.[key]
  return typeof value === 'string' ? value : null
}

export async function runTurn(input: { postId: string; turnId: string; text: string }, emit: Emit): Promise<KernelResult> {
  if (running) return { ok: false, message: '上一次还没结束。' }
  const state = readState()
  const key = readKey()
  if (!state.workspace) {
    emit({ type: 'error', postId: input.postId, turnId: input.turnId, message: '先选一个文件夹。' })
    return { ok: false, message: '先选一个文件夹。' }
  }
  if (!key) {
    emit({ type: 'error', postId: input.postId, turnId: input.turnId, message: '先在设置里保存密钥。' })
    return { ok: false, message: '先在设置里保存密钥。' }
  }
  const url = completionsUrl(state.baseUrl)
  if (!url) {
    emit({ type: 'error', postId: input.postId, turnId: input.turnId, message: '接口地址无效。' })
    return { ok: false, message: '接口地址无效。' }
  }

  const workspace = state.workspace
  const session = sessions.get(input.postId) ?? { messages: [] }
  session.messages.push({ role: 'user', content: input.text })
  sessions.set(input.postId, session)
  running = true
  try {
    for (let step = 0; step < 8; step += 1) {
      const streamed = await complete({
        url,
        key,
        model: state.model,
        messages: [{ role: 'system', content: systemPrompt(workspace) }, ...session.messages],
        onDelta: (text) => emit({ type: 'delta', postId: input.postId, turnId: input.turnId, text })
      })
      if (streamed.toolCalls.length === 0) return { ok: true }

      const outputs = new Map<string, string>()
      let held: { kind: 'edit' | 'command'; id: string; callId: string } | null = null
      for (const call of streamed.toolCalls) {
        if (call.name === 'read_file') {
          const requestPath = stringArg(argsOf(call), 'path')
          const read = requestPath ? readWorkspaceFile(workspace, requestPath) : { ok: false as const, error: '路径无效。' }
          const body = read.ok ? read.text : read.error
          emit({
            type: 'tool',
            postId: input.postId,
            turnId: input.turnId,
            name: 'Read',
            detail: read.ok ? read.display : (requestPath ?? ''),
            body: clip(body)
          })
          outputs.set(call.id, read.ok ? read.text.slice(0, 200_000) : read.error)
          continue
        }
        if (call.name === 'propose_edit') {
          if (held) {
            outputs.set(call.id, '一次只批准一个动作。这一步没有执行，可以在下一轮再提出。')
            continue
          }
          const record = argsOf(call)
          const requestPath = stringArg(record, 'path')
          const oldString = stringArg(record, 'old_string')
          const newString = stringArg(record, 'new_string')
          if (!requestPath || oldString === null || newString === null) {
            outputs.set(call.id, '修改参数无效。')
            continue
          }
          if (oldString.length > 200_000 || newString.length > 200_000) {
            outputs.set(call.id, '这段替换太长。')
            continue
          }
          const current = readWorkspaceFile(workspace, requestPath)
          if (!current.ok) {
            emit({
              type: 'tool',
              postId: input.postId,
              turnId: input.turnId,
              name: 'Edit',
              detail: requestPath,
              body: current.error
            })
            outputs.set(call.id, current.error)
            continue
          }
          const applied = applyReplacement(current.text, oldString, newString)
          if (!applied.ok) {
            emit({
              type: 'tool',
              postId: input.postId,
              turnId: input.turnId,
              name: 'Edit',
              detail: current.display,
              body: applied.error
            })
            outputs.set(call.id, applied.error)
            continue
          }
          const proposalId = randomUUID()
          edits.set(proposalId, { root: workspace, path: requestPath, oldString, newString })
          held = { kind: 'edit', id: proposalId, callId: call.id }
          emit({
            type: 'proposal',
            postId: input.postId,
            turnId: input.turnId,
            proposalId,
            path: current.display,
            lines: applied.lines
          })
          continue
        }
        if (call.name === 'run_command') {
          if (held) {
            outputs.set(call.id, '一次只批准一个动作。这一步没有执行，可以在下一轮再提出。')
            continue
          }
          const command = stringArg(argsOf(call), 'command')
          if (command === null || command.trim() === '') {
            outputs.set(call.id, '命令是空的。')
            continue
          }
          if (command.length > 8_000) {
            outputs.set(call.id, '命令太长。')
            continue
          }
          const proposalId = randomUUID()
          commands.set(proposalId, { root: workspace, command })
          held = { kind: 'command', id: proposalId, callId: call.id }
          emit({
            type: 'command',
            postId: input.postId,
            turnId: input.turnId,
            proposalId,
            command,
            sensitive: commandIsSensitive(command)
          })
          continue
        }
        outputs.set(call.id, '没有这个工具。')
      }

      session.messages.push({
        role: 'assistant',
        content: streamed.content || null,
        tool_calls: streamed.toolCalls.map((call) => ({
          id: call.id,
          type: 'function',
          function: { name: call.name, arguments: call.arguments }
        }))
      })

      if (held) {
        const pending = held
        const accept = await new Promise<boolean>((resolve) => {
          waiters.set(pending.id, resolve)
        })
        let content = pending.kind === 'edit' ? '用户没有批准。文件没有改。' : '用户没有批准。命令没有运行。'
        if (pending.kind === 'edit') {
          const stored = edits.get(pending.id)
          edits.delete(pending.id)
          if (!accept) {
            emit({ type: 'proposal-resolved', proposalId: pending.id, status: 'rejected' })
          } else if (!stored) {
            content = '这次修改已经失效。'
            emit({ type: 'error', postId: input.postId, turnId: input.turnId, message: content })
            emit({ type: 'proposal-resolved', proposalId: pending.id, status: 'rejected' })
          } else {
            const wrote = commitEdit(stored.root, stored.path, stored.oldString, stored.newString)
            if (!wrote.ok) {
              emit({ type: 'error', postId: input.postId, turnId: input.turnId, message: wrote.error })
              emit({ type: 'proposal-resolved', proposalId: pending.id, status: 'rejected' })
              content = wrote.error
            } else {
              emit({ type: 'proposal-resolved', proposalId: pending.id, status: 'applied' })
              content = '已写入。'
            }
          }
        } else {
          const stored = commands.get(pending.id)
          commands.delete(pending.id)
          if (!accept) {
            emit({ type: 'command-resolved', proposalId: pending.id, status: 'rejected' })
          } else if (!stored) {
            content = '这次命令已经失效。'
            emit({ type: 'error', postId: input.postId, turnId: input.turnId, message: content })
            emit({ type: 'command-resolved', proposalId: pending.id, status: 'rejected' })
          } else {
            const ran = await runCommand(stored.root, stored.command)
            if (!ran.ok) {
              emit({ type: 'error', postId: input.postId, turnId: input.turnId, message: ran.error })
              emit({ type: 'command-resolved', proposalId: pending.id, status: 'rejected', output: ran.error })
              content = ran.error
            } else {
              const body = ran.timedOut ? `命令超时，已停掉。\n${ran.output}` : ran.output
              emit({
                type: 'command-resolved',
                proposalId: pending.id,
                status: 'ran',
                output: clip(body),
                exitCode: ran.exitCode
              })
              content = `exit code: ${ran.exitCode}\n${body.slice(0, 20_000)}`
            }
          }
        }
        for (const call of streamed.toolCalls) {
          session.messages.push({
            role: 'tool',
            tool_call_id: call.id,
            content: call.id === pending.callId ? content : (outputs.get(call.id) ?? '')
          })
        }
        continue
      }

      for (const call of streamed.toolCalls) {
        session.messages.push({ role: 'tool', tool_call_id: call.id, content: outputs.get(call.id) ?? '' })
      }
    }
    emit({ type: 'error', postId: input.postId, turnId: input.turnId, message: '这一步先停在这里。' })
    return { ok: true }
  } catch (error) {
    const message = error instanceof Error && error.message ? error.message : '没有连上模型接口。'
    const cleaned = key && message.includes(key) ? '没有连上模型接口。' : message
    emit({ type: 'error', postId: input.postId, turnId: input.turnId, message: cleaned })
    return { ok: false, message: cleaned }
  } finally {
    running = false
  }
}
