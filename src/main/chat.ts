import { randomUUID } from 'crypto'
import fs from 'fs'
import { applyReplacement, commitEdit, commitWrite, globWorkspace, grepWorkspace, previewWrite, readWorkspaceFile } from './files'
import { appendEvent, readEvents, sessionPath } from './log'
import { buildSystemPrompt } from './prompt'
import { readRules } from './rules'
import { listSkills, readSkillByName } from './skills'
import { resolveProgram } from './agent-program'
import { localAgentId, planLocalAgentCall } from '../shared/agents'
import { runArgv, runCommand } from './shell'
import { readKey, readState, sessionsDir, userDataDir } from './store'
import { compactByBudget, contextBudget } from '../shared/compact'
import {
  commandConfirmAction,
  completionsUrl,
  matchedSensitivePhrase,
  type KernelEvent,
  type KernelResult,
  type PatchLine
} from '../shared/kernel'
import {
  classifyTask,
  debugFixedText,
  debugOpenText,
  modeSwitchNote,
  parseTaskSpecs,
  rejectionFor,
  stepDebug,
  toolsFor,
  type DebugPhase,
  type PlanAction,
  type SessionMode,
  type TaskSpec,
  type TaskStatus
} from '../shared/mode'
import {
  applyUserText,
  debugPhaseOf,
  modeOf,
  modelTranscript,
  planLeadEvents,
  planOf,
  planUserText,
  tasksOf,
  type SessionEvent,
  type TaggedMessage,
  type TranscriptMessage
} from '../shared/session'
import { scrubText, scrubValue } from '../shared/scrub'
import { claim, hasRun, release, stopTask, stopTree, trackAbort, turnSlots, watchInstead } from './runs'
import {
  addWorktree,
  branchName,
  commitWorktreeFile,
  isGitWorkTree,
  notRepoApartMessage,
  notRepoMessage,
  removeWorktree,
  worktreeDestination,
  worktreeFiles,
  worktreeStat,
  type WorktreeFile
} from './worktree'

type Emit = (event: KernelEvent) => void
type ToolCall = { id: string; name: string; arguments: string }
type PendingSend = { postId: string; turnId: string; userTurnId: string; text: string; mode?: SessionMode }
type TurnOptions = {
  parentId?: string
  workspace?: string
  directWrite?: boolean
  child?: boolean
  surfacePostId?: string
  taskId?: string
  taskTitle?: string
  planText?: string
}
type Held = { kind: 'edit' | 'write' | 'command' | 'agent'; id: string; callId: string }
type Session = { file: string; workspace: string; messages: TaggedMessage[] }
type SkillRoot = { path: string; source: 'workspace' | 'directory' }

const sessions = new Map<string, Session>()
const waiters = new Map<string, (accept: boolean) => void>()
const edits = new Map<string, { root: string; path: string; oldString: string; newString: string }>()
const writes = new Map<string, { root: string; path: string; content: string }>()
const commands = new Map<string, { root: string; command: string; phrases: string[] }>()
const agentCalls = new Map<string, { root: string; file: string; args: string[]; env?: Record<string, string> }>()
const queue: PendingSend[] = []

const imports = new Map<string, { root: string; file: WorktreeFile }>()

const tools = [
  {
    type: 'function',
    function: {
      name: 'read_file',
      description: 'Read a UTF-8 text file inside the workspace. Refuses paths outside it, including symlink escapes.',
      parameters: {
        type: 'object',
        properties: { path: { type: 'string', description: 'Path relative to the workspace root.' } },
        required: ['path']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'glob',
      description: 'Find files inside the workspace. * does not cross /, ** does. Skips node_modules and .git.',
      parameters: {
        type: 'object',
        properties: { pattern: { type: 'string', description: 'Glob relative to the workspace, such as src/**/*.ts.' } },
        required: ['pattern']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'grep',
      description: 'Search for a literal string in workspace text files. Skips node_modules and .git.',
      parameters: {
        type: 'object',
        properties: {
          pattern: { type: 'string' },
          path: { type: 'string', description: 'Optional file or directory relative to the workspace.' }
        },
        required: ['pattern']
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
      name: 'write_file',
      description: 'Create or replace a whole UTF-8 text file inside the workspace. Nothing is written until the user approves.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string' },
          content: { type: 'string', description: 'The full new file contents.' }
        },
        required: ['path', 'content']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'run_command',
      description:
        'Run one PowerShell command with the workspace as the working directory. It does not start until the user approves. A sensitive command asks a second time.',
      parameters: {
        type: 'object',
        properties: { command: { type: 'string', description: 'The PowerShell command to run.' } },
        required: ['command']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'call_agent',
      description:
        'Run one enabled local agent (claude, codex, or cursor) in the workspace and return its output. Nothing starts until the user approves once. The agent must be enabled in settings.',
      parameters: {
        type: 'object',
        properties: {
          agent: { type: 'string', description: 'claude, codex, or cursor.' },
          prompt: { type: 'string', description: 'The task to give that agent.' }
        },
        required: ['agent', 'prompt']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'read_skill',
      description: 'Read one skill body by name. Skill bodies are not in the prompt until you call this.',
      parameters: {
        type: 'object',
        properties: { name: { type: 'string' } },
        required: ['name']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'propose_tasks',
      description:
        'Record tasks for parallel work. This does not write files or start commands. Each task has an id, a title, and after: task ids that must finish first. Independent tasks use an empty after list.',
      parameters: {
        type: 'object',
        properties: {
          tasks: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                title: { type: 'string' },
                after: { type: 'array', items: { type: 'string' } }
              },
              required: ['id', 'title']
            }
          }
        },
        required: ['tasks']
      }
    }
  }
]

export { isRunning } from './runs'

export function resetSessions(): void {
  sessions.clear()
}

export function stopRun(postId?: string): void {
  stopTree(postId)
}

export function resolveProposal(proposalId: string, accept: boolean): boolean {
  const resolve = waiters.get(proposalId)
  if (!resolve) return false
  resolve(accept)
  return true
}

function schemasFor(names: readonly string[]) {
  const allow = new Set(names)
  return tools.filter((tool) => allow.has(tool.function.name))
}

export async function runTurn(
  input: { postId: string; turnId: string; userTurnId: string; text: string; mode?: SessionMode },
  emit: Emit,
  options?: TurnOptions
): Promise<KernelResult> {
  const state = readState()
  const key = readKey() ?? ''
  const workspace = options?.workspace ?? state.workspace
  if (!workspace) {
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

  const claimed = claim(input.postId, options?.parentId ?? null, 'turn', options?.taskId)
  if (!claimed.ok) return { ok: false, message: claimed.message }
  if (claimed.queued) {
    queue.push(input)
    return { ok: true, queued: true }
  }
  const controller = claimed.controller
  const signal = controller.signal
  let turnId = input.turnId
  let userTurnId = input.userTurnId
  let note: (event: SessionEvent) => void = () => {}
  let live: Emit = emit
  let flushPending: (message: string) => void = () => {}
  let didStop = false

  try {
    const session = openSession(input.postId, workspace, input.text, key, options?.parentId)
    if (!session) {
      const message = '会话没有写入磁盘。'
      emit({ type: 'error', postId: input.postId, turnId, message })
      return { ok: false, message }
    }

    const warned = { current: false }
    note = (event) => {
      if (appendEvent(session.file, event, key)) return
      if (warned.current) return
      warned.current = true
      emit({ type: 'error', postId: input.postId, turnId, message: '会话没有写入磁盘。' })
    }
    const remember = (owner: string, message: TranscriptMessage) => {
      const clean = scrubValue(message, key)
      session.messages.push({ turnId: owner, message: clean })
      note({ type: 'api', turnId: owner, message: clean })
    }
    const pushUser = (owner: string, text: string) => {
      const clean = scrubText(text, key)
      remember(owner, { role: 'user', content: clean })
      note({ type: 'user', turnId: owner, text: clean })
    }
    const takeQueue = (): PendingSend[] => {
      const pending = queue.filter((item) => item.postId === input.postId)
      for (let index = queue.length - 1; index >= 0; index -= 1) {
        if (queue[index].postId === input.postId) queue.splice(index, 1)
      }
      return pending
    }
    const pull = (): PendingSend | null => {
      const index = queue.findIndex((item) => item.postId === input.postId)
      if (index < 0) return null
      return queue.splice(index, 1)[0] ?? null
    }
    flushPending = (message: string) => {
      for (const item of takeQueue()) {
        pushUser(item.userTurnId, item.text)
        live({ type: 'error', postId: input.postId, turnId: item.turnId, message })
        note({ type: 'error', turnId: item.turnId, message })
      }
    }
    const noteStop = () => {
      if (didStop) return
      didStop = true
      live({ type: 'error', postId: input.postId, turnId, message: '已停止。' })
      note({ type: 'error', turnId, message: '已停止。' })
      flushPending('已停止。')
    }
    const deliver = (item: PendingSend) => {
      turnId = item.turnId
      userTurnId = item.userTurnId
      pushUser(item.userTurnId, item.text)
    }
    if (options?.surfacePostId) {
      const surfacePostId = options.surfacePostId
      const parentSession = sessions.get(surfacePostId)
      const writeNote = note
      note = (event) => {
        writeNote(event)
        if (!parentSession) return
        if (
          event.type === 'command' ||
          event.type === 'command-resolved' ||
          event.type === 'proposal' ||
          event.type === 'proposal-resolved' ||
          event.type === 'error'
        ) {
          appendEvent(parentSession.file, event, key)
        }
      }
      live = (event) => {
        if (
          event.type === 'delta' ||
          event.type === 'usage' ||
          event.type === 'tool' ||
          event.type === 'summary' ||
          event.type === 'mode' ||
          event.type === 'debug' ||
          event.type === 'plan' ||
          event.type === 'plan-resolved' ||
          event.type === 'tasks' ||
          event.type === 'task'
        ) {
          emit(event)
          return
        }
        if ('postId' in event) {
          emit({ ...event, postId: surfacePostId } as KernelEvent)
          return
        }
        emit(event)
      }
    }
    let mode: SessionMode = 'agent'
    let phase: DebugPhase | null = null
    let recorded: TaskSpec[] | null = null
    let fromMultitask = false
    const publishMode = (next: SessionMode) => {
      mode = next
      const at = new Date().toISOString()
      note({ type: 'mode', mode: next, at })
      live({ type: 'mode', postId: input.postId, mode: next })
    }
    const publishPhase = (next: DebugPhase) => {
      phase = next
      note({ type: 'debug', phase: next })
      live({ type: 'debug', postId: input.postId, phase: next })
    }
    const syncPolicy = (requested?: SessionMode) => {
      const events = readEvents(session.file)
      if (options?.child) {
        mode = 'agent'
        phase = null
        if (!events.some((event) => event.type === 'mode')) publishMode('agent')
        return
      }
      const stored = modeOf(events)
      const hasMode = events.some((event) => event.type === 'mode')
      if (!hasMode) publishMode(requested ?? 'agent')
      else if (requested && requested !== stored) publishMode(requested)
      else mode = stored
      const savedPhase = debugPhaseOf(readEvents(session.file))
      phase = mode === 'debug' ? savedPhase : null
      if (mode === 'debug' && savedPhase === null) publishPhase('investigate')
      if (mode === 'debug' && phase) {
        const stepped = stepDebug(phase, { kind: 'user' })
        if (stepped.phase !== phase) publishPhase(stepped.phase)
      }
    }
    const loadContext = () => {
      const roots = skillRoots(session.workspace, state.skillDir)
      return {
        roots,
        system: scrubText(
          buildSystemPrompt({
            workspace: session.workspace,
            rules: readRules(session.workspace),
            skills: listSkills(roots),
            mode,
            phase,
            child: options?.child,
            taskTitle: options?.taskTitle,
            planText: options?.planText
          }),
          key
        )
      }
    }
    const compact = (system: string, keepUser: string, keepReply: string) => {
      const result = compactByBudget(session.messages, {
        budget: Math.max(2_000, contextBudget - system.length),
        textOf: (item) => messageBody(item.message),
        roleOf: (item) => item.message.role
      })
      if (!result.summary) return
      const summaryId = randomUUID()
      const text = scrubText(result.summary, key)
      const keepTurnIds = [...new Set([...result.messages.map((item) => item.turnId), keepUser, keepReply])]
      note({ type: 'summary', summaryId, text, keepTurnIds })
      live({ type: 'summary', postId: input.postId, summaryId, text, keepTurnIds })
      session.messages = [{ turnId: summaryId, message: { role: 'user', content: text } }, ...result.messages]
    }

    const acceptQueued = (item: PendingSend) => {
      deliver(item)
      syncPolicy(item.mode)
    }

    const currentMode = (): SessionMode => mode
    syncPolicy(input.mode)
    pushUser(userTurnId, input.text)
    if (currentMode() === 'multitask' && !options?.child && !isGitWorkTree(session.workspace)) {
      live({ type: 'error', postId: input.postId, turnId, message: notRepoMessage })
      note({ type: 'error', turnId, message: notRepoMessage })
      return { ok: true }
    }

    const runSteps = async () => {
      let steps = 0
      let debugEnded = false
      while (!signal.aborted && !debugEnded) {
        const stepTurnId = turnId
        const stepUserTurnId = userTurnId
        if (steps >= 8) {
          const message = '这一步先停在这里。'
          live({ type: 'error', postId: input.postId, turnId: stepTurnId, message })
          note({ type: 'error', turnId: stepTurnId, message })
          const next = pull()
          if (!next) break
          acceptQueued(next)
          steps = 0
          continue
        }

        const context = loadContext()
        compact(context.system, stepUserTurnId, stepTurnId)
        const phaseAtStep = phase
        let partial = ''
        let streamed: Awaited<ReturnType<typeof complete>>
        try {
          streamed = await complete({
            url,
            key,
            model: state.model,
            messages: [{ role: 'system', content: context.system }, ...session.messages.map((item) => item.message)],
            tools: schemasFor(toolsFor(mode, phase, options?.child ?? false)),
            signal,
            onDelta: (text) => {
              const clean = scrubText(text, key)
              partial += clean
              live({ type: 'delta', postId: input.postId, turnId: stepTurnId, text: clean })
            }
          })
        } catch (error) {
          if (signal.aborted) {
            if (partial) note({ type: 'assistant', turnId: stepTurnId, text: partial })
            break
          }
          throw error
        }
        if (signal.aborted) {
          if (partial) note({ type: 'assistant', turnId: stepTurnId, text: partial })
          break
        }

        steps += 1
        const assistantText = scrubText(streamed.content, key)
        if (assistantText) note({ type: 'assistant', turnId: stepTurnId, text: assistantText })
        const usage = streamed.usage
          ? { promptTokens: streamed.usage.promptTokens, completionTokens: streamed.usage.completionTokens, chars: 0, estimated: false }
          : {
              promptTokens: 0,
              completionTokens: 0,
              chars:
                context.system.length +
                session.messages.reduce((sum, item) => sum + messageBody(item.message).length, 0) +
                streamed.content.length,
              estimated: true
            }
        live({ type: 'usage', postId: input.postId, turnId: stepTurnId, ...usage })
        note({ type: 'usage', turnId: stepTurnId, ...usage })

        if (streamed.toolCalls.length === 0) {
          if (assistantText) remember(stepTurnId, { role: 'assistant', content: assistantText })
          if (mode === 'debug' && phase) {
            const stepped = stepDebug(phase, { kind: 'model' })
            if (stepped.phase !== phase) {
              publishPhase(stepped.phase)
              continue
            }
          }
          break
        }

        const { outputs, held } = applyToolCalls({
          calls: streamed.toolCalls,
          workspace: session.workspace,
          phrases: state.sensitivePhrases,
          roots: context.roots,
          key,
          postId: input.postId,
          turnId: stepTurnId,
          emit: live,
          note,
          mode,
          phase,
          child: options?.child ?? false,
          directWrite: options?.directWrite ?? false,
          onTasks: (tasks) => {
            recorded = tasks
            fromMultitask = currentMode() === 'multitask'
          }
        })
        let heldContent = ''
        let applied = false
        if (held) {
          const outcome = await settleHeld(held, stepTurnId, signal, key, input.postId, live, note)
          if (outcome.stopped || signal.aborted) break
          heldContent = outcome.content
          applied = outcome.applied === true
        }

        remember(stepTurnId, {
          role: 'assistant',
          content: assistantText || null,
          tool_calls: streamed.toolCalls.map((call) => ({
            id: call.id,
            type: 'function' as const,
            function: { name: call.name, arguments: call.arguments }
          }))
        })
        for (const call of streamed.toolCalls) {
          const content = held && call.id === held.callId ? heldContent : (outputs.get(call.id) ?? '')
          remember(stepTurnId, { role: 'tool', tool_call_id: call.id, content })
        }

        if (mode === 'debug' && phase && applied) {
          const stepped = stepDebug(phase, { kind: 'tool', name: 'propose_edit', approved: true })
          if (stepped.ended) debugEnded = true
          if (stepped.phase !== phase) publishPhase(stepped.phase)
        } else if (mode === 'debug' && phase && phase === phaseAtStep) {
          const stepped = stepDebug(phase, { kind: 'model' })
          if (stepped.phase !== phase) publishPhase(stepped.phase)
        }
        if (debugEnded) break

        // A line sent during this tool step is delivered before the next model call, in this same session.
        const next = pull()
        if (next) {
          acceptQueued(next)
          steps = 0
        }
      }
    }

    await runSteps()
    if (!signal.aborted && recorded && fromMultitask && !options?.child) {
      const tasks = recorded
      recorded = null
      watchInstead(input.postId, controller)
      const planText = planOf(readEvents(session.file))?.text || input.text
      await scheduleTasks({
        parentId: input.postId,
        folder: session.workspace,
        tasks,
        planText,
        signal,
        emit,
        note,
        key
      })
    }
    while (!signal.aborted) {
      const next = pull()
      if (!next) break
      acceptQueued(next)
      await runSteps()
    }

    if (signal.aborted) noteStop()
    return { ok: true, stopped: signal.aborted }
  } catch (error) {
    if (signal.aborted) {
      if (!didStop) {
        live({ type: 'error', postId: input.postId, turnId, message: '已停止。' })
        note({ type: 'error', turnId, message: '已停止。' })
        flushPending('已停止。')
      }
      return { ok: true, stopped: true }
    }
    const raw = error instanceof Error && error.message ? error.message : '没有连上模型接口。'
    const message = raw.includes(key) ? '没有连上模型接口。' : raw
    const cleaned = scrubText(message, key)
    live({ type: 'error', postId: input.postId, turnId, message: cleaned })
    note({ type: 'error', turnId, message: cleaned })
    flushPending(cleaned)
    return { ok: false, message: cleaned }
  } finally {
    release(input.postId, controller)
  }
}

function openSession(postId: string, workspace: string, titleText: string, key: string, parentId?: string): Session | null {
  const existing = sessions.get(postId)
  if (existing) return existing
  const file = sessionPath(sessionsDir(), postId)
  if (!file) return null
  if (fs.existsSync(file)) {
    const events = readEvents(file)
    const meta = events.find((event) => event.type === 'meta')
    const session: Session = {
      file,
      workspace: meta && meta.type === 'meta' ? meta.workspace : workspace,
      messages: modelTranscript(events)
    }
    sessions.set(postId, session)
    return session
  }
  const meta: SessionEvent = {
    type: 'meta',
    id: postId,
    workspace,
    title: scrubText(titleText.slice(0, 18) || '会话', key),
    excerpt: scrubText(titleText.slice(0, 500), key),
    createdAt: new Date().toISOString(),
    parentId
  }
  if (!appendEvent(file, meta, key)) return null
  const session: Session = { file, workspace, messages: [] }
  sessions.set(postId, session)
  return session
}

function skillRoots(workspace: string, skillDir: string): SkillRoot[] {
  const roots: SkillRoot[] = []
  if (skillDir.trim()) roots.push({ path: skillDir.trim(), source: 'directory' })
  roots.push({ path: workspace, source: 'workspace' })
  return roots
}

function messageBody(message: TranscriptMessage): string {
  if (message.role === 'tool') return message.content
  if (message.role === 'assistant') {
    const args = message.tool_calls?.map((call) => `${call.function.name} ${call.function.arguments}`).join('\n') ?? ''
    return `${message.content ?? ''}\n${args}`
  }
  return message.content
}

function applyToolCalls(input: {
  calls: ToolCall[]
  workspace: string
  phrases: string[]
  roots: SkillRoot[]
  key: string
  postId: string
  turnId: string
  emit: Emit
  note: (event: SessionEvent) => void
  mode: SessionMode
  phase: DebugPhase | null
  child: boolean
  directWrite: boolean
  onTasks?: (tasks: TaskSpec[]) => void
}): { outputs: Map<string, string>; held: Held | null } {
  const outputs = new Map<string, string>()
  let held: Held | null = null
  const show = (name: string, detail: string, body: string) => {
    const cleanDetail = scrubText(detail, input.key)
    const cleanBody = clip(scrubText(body, input.key))
    input.emit({ type: 'tool', postId: input.postId, turnId: input.turnId, name, detail: cleanDetail, body: cleanBody })
    input.note({ type: 'tool', turnId: input.turnId, name, detail: cleanDetail, body: cleanBody })
  }
  const linesOf = (lines: PatchLine[]): PatchLine[] => lines.map((line) => ({ kind: line.kind, text: scrubText(line.text, input.key) }))

  for (const call of input.calls) {
    const rejection = rejectionFor(input.mode, input.phase, call.name, input.child)
    if (rejection) {
      show('拒绝', call.name, rejection)
      outputs.set(call.id, rejection)
      continue
    }
    if (call.name === 'propose_tasks') {
      const parsed = parseTaskSpecs(argsOf(call))
      if (!parsed) {
        outputs.set(call.id, '任务参数无效。')
        continue
      }
      input.onTasks?.(parsed)
      const body = parsed.map((task) => `${task.id} ${task.title} after:${task.after.join(',') || '-'}`).join('\n')
      show('Tasks', String(parsed.length), body)
      input.note({ type: 'tasks', tasks: parsed })
      input.emit({ type: 'tasks', postId: input.postId, tasks: parsed })
      outputs.set(call.id, `已记录 ${parsed.length} 个任务。`)
      continue
    }
    if (input.directWrite && (call.name === 'propose_edit' || call.name === 'write_file')) {
      const record = argsOf(call)
      if (call.name === 'propose_edit') {
        const requestPath = stringArg(record, 'path')
        const oldString = stringArg(record, 'old_string')
        const newString = stringArg(record, 'new_string')
        if (!requestPath || oldString === null || newString === null) {
          outputs.set(call.id, '修改参数无效。')
          continue
        }
        const wrote = commitEdit(input.workspace, requestPath, oldString, newString)
        show('Edit', requestPath, wrote.ok ? '已直接写入这个检出。' : wrote.error)
        outputs.set(call.id, wrote.ok ? '已写入。' : wrote.error)
        continue
      }
      const requestPath = stringArg(record, 'path')
      const content = stringArg(record, 'content')
      if (!requestPath || content === null) {
        outputs.set(call.id, '写入参数无效。')
        continue
      }
      const wrote = commitWrite(input.workspace, requestPath, content)
      show('Write', requestPath, wrote.ok ? '已直接写入这个检出。' : wrote.error)
      outputs.set(call.id, wrote.ok ? '已写入。' : wrote.error)
      continue
    }
    if (call.name === 'read_file' || call.name === 'glob' || call.name === 'grep' || call.name === 'read_skill') {
      const record = argsOf(call)
      if (call.name === 'read_file') {
        const requestPath = stringArg(record, 'path')
        const read = requestPath ? readWorkspaceFile(input.workspace, requestPath) : { ok: false as const, error: '路径无效。' }
        show('Read', read.ok ? read.display : (requestPath ?? ''), read.ok ? read.text : read.error)
        outputs.set(call.id, read.ok ? clipModel(scrubText(read.text, input.key)) : read.error)
      } else if (call.name === 'glob') {
        const pattern = stringArg(record, 'pattern')
        const found = pattern ? globWorkspace(input.workspace, pattern) : { ok: false as const, error: '要匹配的模式是空的。' }
        show('Glob', found.ok ? found.display : (pattern ?? ''), found.ok ? found.text : found.error)
        outputs.set(call.id, found.ok ? clipModel(scrubText(found.text, input.key)) : found.error)
      } else if (call.name === 'grep') {
        const pattern = stringArg(record, 'pattern')
        const requestPath = stringArg(record, 'path') ?? undefined
        const found = pattern ? grepWorkspace(input.workspace, pattern, requestPath) : { ok: false as const, error: '要搜索的文字是空的。' }
        show('Grep', found.ok ? found.display : (pattern ?? ''), found.ok ? found.text : found.error)
        outputs.set(call.id, found.ok ? clipModel(scrubText(found.text, input.key)) : found.error)
      } else {
        const name = stringArg(record, 'name')
        const skill = name ? readSkillByName(input.roots, name) : { ok: false as const, error: '没有这个技能。' }
        show('Skill', name ?? '', skill.ok ? skill.text : skill.error)
        outputs.set(call.id, skill.ok ? clipModel(scrubText(skill.text, input.key)) : skill.error)
      }
      continue
    }
    if (call.name === 'propose_edit' || call.name === 'write_file' || call.name === 'run_command' || call.name === 'call_agent') {
      if (held) {
        outputs.set(call.id, '一次只批准一个动作。这一步没有执行，可以在下一轮再提出。')
        continue
      }
    }
    if (call.name === 'propose_edit') {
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
      const current = readWorkspaceFile(input.workspace, requestPath)
      if (!current.ok) {
        show('Edit', requestPath, current.error)
        outputs.set(call.id, current.error)
        continue
      }
      const applied = applyReplacement(current.text, oldString, newString)
      if (!applied.ok) {
        show('Edit', current.display, applied.error)
        outputs.set(call.id, applied.error)
        continue
      }
      const proposalId = randomUUID()
      edits.set(proposalId, { root: input.workspace, path: requestPath, oldString, newString })
      held = { kind: 'edit', id: proposalId, callId: call.id }
      const lines = linesOf(applied.lines)
      const detail = scrubText(current.display, input.key)
      input.emit({ type: 'proposal', postId: input.postId, turnId: input.turnId, proposalId, path: detail, lines })
      input.note({ type: 'proposal', turnId: input.turnId, proposalId, path: detail, lines })
      continue
    }
    if (call.name === 'write_file') {
      const record = argsOf(call)
      const requestPath = stringArg(record, 'path')
      const content = stringArg(record, 'content')
      if (!requestPath || content === null) {
        outputs.set(call.id, '写入参数无效。')
        continue
      }
      const preview = previewWrite(input.workspace, requestPath, content)
      if (!preview.ok) {
        show('Write', requestPath, preview.error)
        outputs.set(call.id, preview.error)
        continue
      }
      const proposalId = randomUUID()
      writes.set(proposalId, { root: input.workspace, path: requestPath, content })
      held = { kind: 'write', id: proposalId, callId: call.id }
      const lines = linesOf(preview.lines)
      const detail = scrubText(preview.display, input.key)
      input.emit({ type: 'proposal', postId: input.postId, turnId: input.turnId, proposalId, path: detail, lines })
      input.note({ type: 'proposal', turnId: input.turnId, proposalId, path: detail, lines })
      continue
    }
    if (call.name === 'run_command') {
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
      const phrases = [...input.phrases]
      const phrase = matchedSensitivePhrase(command, phrases)
      commands.set(proposalId, { root: input.workspace, command, phrases })
      held = { kind: 'command', id: proposalId, callId: call.id }
      const shown = scrubText(command, input.key)
      input.emit({
        type: 'command',
        postId: input.postId,
        turnId: input.turnId,
        proposalId,
        command: shown,
        sensitive: phrase !== null,
        phrase
      })
      input.note({ type: 'command', turnId: input.turnId, proposalId, command: shown, sensitive: phrase !== null, phrase })
      continue
    }
    if (call.name === 'call_agent') {
      const record = argsOf(call)
      const agent = localAgentId(stringArg(record, 'agent'))
      const prompt = stringArg(record, 'prompt')
      if (!agent) {
        outputs.set(call.id, '没有这个代理。')
        continue
      }
      if (prompt === null) {
        outputs.set(call.id, '提示词是空的。')
        continue
      }
      const profile = readState().agents.find((item) => item.id === agent)
      const planned = profile ? planLocalAgentCall(profile, prompt) : { ok: false as const, message: '没有这个代理。' }
      if (!planned.ok) {
        outputs.set(call.id, planned.message)
        continue
      }
      const resolved = resolveProgram(planned.file, planned.args)
      if (!resolved.ok) {
        outputs.set(call.id, resolved.error)
        continue
      }
      const proposalId = randomUUID()
      agentCalls.set(proposalId, {
        root: input.workspace,
        file: resolved.program.file,
        args: resolved.program.args,
        env: resolved.program.env
      })
      held = { kind: 'agent', id: proposalId, callId: call.id }
      const shown = scrubText(planned.display, input.key)
      input.emit({
        type: 'command',
        postId: input.postId,
        turnId: input.turnId,
        proposalId,
        command: shown,
        sensitive: false,
        phrase: null
      })
      input.note({ type: 'command', turnId: input.turnId, proposalId, command: shown, sensitive: false, phrase: null })
      continue
    }
    outputs.set(call.id, '没有这个工具。')
  }
  return { outputs, held }
}

async function settleHeld(
  held: Held,
  stepTurnId: string,
  signal: AbortSignal,
  key: string,
  postId: string,
  emit: Emit,
  note: (event: SessionEvent) => void
): Promise<{ content: string; stopped: boolean; applied?: boolean }> {
  if (held.kind === 'command') return settleCommand(held, stepTurnId, signal, key, postId, emit, note)
  if (held.kind === 'agent') return settleAgent(held, stepTurnId, signal, key, postId, emit, note)
  const accept = await waitForDecision(held.id, signal)
  if (signal.aborted) return rejectHeld(held, emit, note)
  if (!accept) {
    edits.delete(held.id)
    writes.delete(held.id)
    emit({ type: 'proposal-resolved', proposalId: held.id, status: 'rejected' })
    note({ type: 'proposal-resolved', proposalId: held.id, status: 'rejected' })
    return { content: '用户没有批准。文件没有改。', stopped: false }
  }
  const wrote = held.kind === 'edit' ? commitStoredEdit(held.id) : commitStoredWrite(held.id)
  if (!wrote.ok) {
    emit({ type: 'error', postId, turnId: stepTurnId, message: wrote.error })
    note({ type: 'error', turnId: stepTurnId, message: wrote.error })
    emit({ type: 'proposal-resolved', proposalId: held.id, status: 'rejected' })
    note({ type: 'proposal-resolved', proposalId: held.id, status: 'rejected' })
    return { content: wrote.error, stopped: false }
  }
  emit({ type: 'proposal-resolved', proposalId: held.id, status: 'applied' })
  note({ type: 'proposal-resolved', proposalId: held.id, status: 'applied' })
  return { content: '已写入。', stopped: false, applied: true }
}

async function settleCommand(
  held: Held,
  stepTurnId: string,
  signal: AbortSignal,
  key: string,
  postId: string,
  emit: Emit,
  note: (event: SessionEvent) => void
): Promise<{ content: string; stopped: boolean }> {
  const stored = commands.get(held.id)
  let accept = await waitForDecision(held.id, signal)
  if (signal.aborted) return rejectHeld(held, emit, note)
  let action = commandConfirmAction(stored?.command ?? '', 'first', accept, stored?.phrases ?? [])
  if (action === 'ask-again' && stored) {
    const phrase = matchedSensitivePhrase(stored.command, stored.phrases) ?? '敏感词'
    emit({ type: 'command-confirm', proposalId: held.id, phrase })
    accept = await waitForDecision(held.id, signal)
    if (signal.aborted) return rejectHeld(held, emit, note)
    action = commandConfirmAction(stored.command, 'second', accept, stored.phrases)
  }
  commands.delete(held.id)
  if (action !== 'run' || !stored) {
    const content = stored ? '用户没有批准。命令没有运行。' : '这次命令已经失效。'
    if (!stored) {
      emit({ type: 'error', postId, turnId: stepTurnId, message: content })
      note({ type: 'error', turnId: stepTurnId, message: content })
    }
    emit({ type: 'command-resolved', proposalId: held.id, status: 'rejected' })
    note({ type: 'command-resolved', proposalId: held.id, status: 'rejected' })
    return { content, stopped: false }
  }
  const ran = await runCommand(stored.root, stored.command, 60_000, signal)
  if (signal.aborted) return rejectHeld(held, emit, note)
  if (!ran.ok) {
    const content = scrubText(ran.error, key)
    emit({ type: 'error', postId, turnId: stepTurnId, message: content })
    note({ type: 'error', turnId: stepTurnId, message: content })
    emit({ type: 'command-resolved', proposalId: held.id, status: 'rejected', output: content })
    note({ type: 'command-resolved', proposalId: held.id, status: 'rejected', output: content })
    return { content, stopped: false }
  }
  const raw = ran.timedOut ? `命令超时，已停掉。\n${ran.output}` : ran.output
  const body = scrubText(raw, key)
  emit({ type: 'command-resolved', proposalId: held.id, status: 'ran', output: clip(body), exitCode: ran.exitCode })
  note({ type: 'command-resolved', proposalId: held.id, status: 'ran', output: clip(body), exitCode: ran.exitCode })
  return { content: `exit code: ${ran.exitCode}\n${body.slice(0, 20_000)}`, stopped: false }
}

async function settleAgent(
  held: Held,
  stepTurnId: string,
  signal: AbortSignal,
  key: string,
  postId: string,
  emit: Emit,
  note: (event: SessionEvent) => void
): Promise<{ content: string; stopped: boolean }> {
  const stored = agentCalls.get(held.id)
  const accept = await waitForDecision(held.id, signal)
  if (signal.aborted) return rejectHeld(held, emit, note)
  agentCalls.delete(held.id)
  if (!accept || !stored) {
    const content = stored ? '用户没有批准。代理没有运行。' : '这次调用已经失效。'
    if (!stored) {
      emit({ type: 'error', postId, turnId: stepTurnId, message: content })
      note({ type: 'error', turnId: stepTurnId, message: content })
    }
    emit({ type: 'command-resolved', proposalId: held.id, status: 'rejected' })
    note({ type: 'command-resolved', proposalId: held.id, status: 'rejected' })
    return { content, stopped: false }
  }
  const ran = await runArgv(stored.root, stored.file, stored.args, 60_000, signal, stored.env)
  if (signal.aborted) return rejectHeld(held, emit, note)
  if (!ran.ok) {
    const content = scrubText(ran.error, key)
    emit({ type: 'error', postId, turnId: stepTurnId, message: content })
    note({ type: 'error', turnId: stepTurnId, message: content })
    emit({ type: 'command-resolved', proposalId: held.id, status: 'rejected', output: content })
    note({ type: 'command-resolved', proposalId: held.id, status: 'rejected', output: content })
    return { content, stopped: false }
  }
  const raw = ran.timedOut ? `代理超时，已停掉。\n${ran.output}` : ran.output
  const body = scrubText(raw, key)
  emit({ type: 'command-resolved', proposalId: held.id, status: 'ran', output: clip(body), exitCode: ran.exitCode })
  note({ type: 'command-resolved', proposalId: held.id, status: 'ran', output: clip(body), exitCode: ran.exitCode })
  return { content: `exit code: ${ran.exitCode}\n${body.slice(0, 20_000)}`, stopped: false }
}

function rejectHeld(held: Held, emit: Emit, note: (event: SessionEvent) => void): { content: string; stopped: true } {
  edits.delete(held.id)
  writes.delete(held.id)
  commands.delete(held.id)
  agentCalls.delete(held.id)
  if (held.kind === 'command' || held.kind === 'agent') {
    emit({ type: 'command-resolved', proposalId: held.id, status: 'rejected' })
    note({ type: 'command-resolved', proposalId: held.id, status: 'rejected' })
  } else {
    emit({ type: 'proposal-resolved', proposalId: held.id, status: 'rejected' })
    note({ type: 'proposal-resolved', proposalId: held.id, status: 'rejected' })
  }
  return { content: '已停止。', stopped: true }
}

function commitStoredEdit(id: string): { ok: true } | { ok: false; error: string } {
  const stored = edits.get(id)
  edits.delete(id)
  if (!stored) return { ok: false, error: '这次修改已经失效。' }
  return commitEdit(stored.root, stored.path, stored.oldString, stored.newString)
}

function commitStoredWrite(id: string): { ok: true } | { ok: false; error: string } {
  const stored = writes.get(id)
  writes.delete(id)
  if (!stored) return { ok: false, error: '这次修改已经失效。' }
  return commitWrite(stored.root, stored.path, stored.content)
}

function waitForDecision(proposalId: string, signal: AbortSignal): Promise<boolean> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve(false)
      return
    }
    let settled = false
    const finish = (accept: boolean) => {
      if (settled) return
      settled = true
      signal.removeEventListener('abort', onAbort)
      waiters.delete(proposalId)
      resolve(accept)
    }
    const onAbort = () => finish(false)
    waiters.set(proposalId, finish)
    signal.addEventListener('abort', onAbort, { once: true })
  })
}

function clip(text: string): string {
  return text.length > 4_000 ? `${text.slice(0, 4_000)}\n…` : text
}

function clipModel(text: string): string {
  return text.slice(0, 200_000)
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

async function complete(input: {
  url: string
  key: string
  model: string
  messages: TranscriptMessage[]
  tools: ReturnType<typeof schemasFor>
  signal: AbortSignal
  onDelta: (text: string) => void
}): Promise<{ content: string; toolCalls: ToolCall[]; usage: { promptTokens: number; completionTokens: number } | null }> {
  const policy = readState().retry
  let emitted = false
  const onDelta = (text: string) => {
    emitted = true
    input.onDelta(text)
  }
  for (let attempt = 0; attempt <= policy.attempts; attempt++) {
    const linked = linkSignal(input.signal, 120_000)
    try {
      let response = await postChat(input, input.tools, true, linked.signal)
      if (response.status === 400 && !input.signal.aborted) {
        await response.text().catch(() => '')
        response = await postChat(input, input.tools, false, linked.signal)
      }
      if (!response.ok) {
        const detail = safeMessage(await response.text(), input.key)
        const status = response.status === 401 ? '密钥没有通过。' : `接口没有接上（${response.status}）。`
        throw new Error(detail ? `${status}${detail}` : status)
      }
      const contentType = response.headers.get('content-type') ?? ''
      if (contentType.includes('application/json')) {
        const payload = await response.json()
        return { ...readJson(payload, onDelta), usage: readUsage(payload) }
      }
      if (!response.body) throw new Error('接口没有返回内容。')
      return await readSse(response.body, onDelta)
    } catch (error) {
      if (input.signal.aborted) throw error
      const failure = error instanceof Error && error.name === 'AbortError' ? new Error('接口超时。') : error
      const again = attempt < policy.attempts && !emitted && canRetryRequest(failure)
      if (!again) throw failure
      await waitForRetry(policy.seconds * 1000, input.signal)
    } finally {
      linked.cancel()
    }
  }
  throw new Error('接口没有接上。')
}

function canRetryRequest(error: unknown): boolean {
  if (!(error instanceof Error)) return true
  if (error.message.startsWith('密钥没有通过')) return false
  return !/接口没有接上（4\d\d）/.test(error.message)
}

function waitForRetry(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }))
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      clearTimeout(timer)
      reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }))
    }
    signal.addEventListener('abort', onAbort, { once: true })
  })
}

function postChat(
  input: { url: string; key: string; model: string; messages: TranscriptMessage[] },
  selected: ReturnType<typeof schemasFor>,
  includeUsage: boolean,
  signal: AbortSignal
): Promise<Response> {
  const body: Record<string, unknown> = {
    model: input.model,
    messages: input.messages,
    tools: selected,
    stream: true
  }
  if (includeUsage) body.stream_options = { include_usage: true }
  return fetch(input.url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${input.key}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(body),
    signal
  })
}

function linkSignal(parent: AbortSignal, timeoutMs: number): { signal: AbortSignal; cancel: () => void } {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  const onAbort = () => controller.abort()
  if (parent.aborted) controller.abort()
  else parent.addEventListener('abort', onAbort)
  return {
    signal: controller.signal,
    cancel: () => {
      clearTimeout(timer)
      parent.removeEventListener('abort', onAbort)
    }
  }
}

function readUsage(payload: unknown): { promptTokens: number; completionTokens: number } | null {
  const usage = (payload as { usage?: { prompt_tokens?: number; completion_tokens?: number } }).usage
  if (!usage || typeof usage.prompt_tokens !== 'number' || typeof usage.completion_tokens !== 'number') return null
  return { promptTokens: usage.prompt_tokens, completionTokens: usage.completion_tokens }
}

function readJson(payload: unknown, onDelta: (text: string) => void): { content: string; toolCalls: ToolCall[] } {
  const message = (payload as { choices?: { message?: { content?: string | null; tool_calls?: RawToolCall[] } }[] }).choices?.[0]?.message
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

async function readSse(
  body: ReadableStream<Uint8Array>,
  onDelta: (text: string) => void
): Promise<{ content: string; toolCalls: ToolCall[]; usage: { promptTokens: number; completionTokens: number } | null }> {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let content = ''
  let usage: { promptTokens: number; completionTokens: number } | null = null
  const found = new Map<number, ToolCall>()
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
        usage?: { prompt_tokens?: number; completion_tokens?: number }
        choices?: {
          delta?: { content?: string | null; tool_calls?: { index?: number; id?: string; function?: { name?: string; arguments?: string } }[] }
        }[]
      }
      try {
        payload = JSON.parse(data) as typeof payload
      } catch {
        continue
      }
      const parsed = readUsage(payload)
      if (parsed) usage = parsed
      const delta = payload.choices?.[0]?.delta
      if (!delta) continue
      if (typeof delta.content === 'string' && delta.content) {
        content += delta.content
        onDelta(delta.content)
      }
      for (const call of delta.tool_calls ?? []) {
        const index = typeof call.index === 'number' ? call.index : 0
        const current = found.get(index) ?? { id: '', name: '', arguments: '' }
        if (call.id) current.id = call.id
        if (call.function?.name) current.name += call.function.name
        if (call.function?.arguments) current.arguments += call.function.arguments
        found.set(index, current)
      }
    }
  }
  return {
    content,
    usage,
    toolCalls: [...found.entries()]
      .sort((left, right) => left[0] - right[0])
      .map(([, call], index) => ({ ...call, id: call.id || `call_${index}` }))
  }
}

async function scheduleTasks(input: {
  parentId: string
  folder: string
  tasks: TaskSpec[]
  planText: string
  signal: AbortSignal
  emit: Emit
  note: (event: SessionEvent) => void
  key: string
}): Promise<void> {
  const statuses = new Map<string, TaskStatus>()
  const remaining = new Map(input.tasks.map((task) => [task.id, task]))
  const inflight = new Map<string, Promise<void>>()
  let folderReal = input.folder
  try {
    folderReal = fs.realpathSync(input.folder)
  } catch {
    input.emit({ type: 'error', postId: input.parentId, turnId: input.parentId, message: notRepoMessage })
    input.note({ type: 'error', turnId: input.parentId, message: notRepoMessage })
    return
  }
  const userData = userDataDir()
  const write = (
    task: TaskSpec,
    status: TaskStatus,
    fields: { worktree: string; branch: string; base?: string; stat?: string; detail?: string; childId?: string }
  ) => {
    statuses.set(task.id, status)
    input.note({
      type: 'task',
      taskId: task.id,
      title: task.title,
      worktree: fields.worktree,
      branch: fields.branch,
      status,
      base: fields.base,
      stat: fields.stat,
      detail: fields.detail,
      childId: fields.childId
    })
    input.emit({
      type: 'task',
      postId: input.parentId,
      taskId: task.id,
      title: task.title,
      worktree: fields.worktree,
      branch: fields.branch,
      status,
      base: fields.base,
      stat: fields.stat,
      detail: fields.detail,
      childId: fields.childId
    })
  }
  const launch = (task: TaskSpec): Promise<void> => {
    const dest = worktreeDestination(userData, folderReal, task.id)
    const branch = branchName(task.id)
    const added = addWorktree(folderReal, task.id, dest)
    if (!added.ok) {
      write(task, 'failed', { worktree: dest, branch, detail: added.message })
      return Promise.resolve()
    }
    const childId = randomUUID()
    write(task, 'running', { worktree: added.dest, branch: added.branch, base: added.base, childId })
    return runTurn(
      {
        postId: childId,
        turnId: randomUUID(),
        userTurnId: randomUUID(),
        text: `完成这项任务：${task.title}`,
        mode: 'agent'
      },
      input.emit,
      {
        parentId: input.parentId,
        workspace: added.dest,
        directWrite: true,
        child: true,
        surfacePostId: input.parentId,
        taskId: task.id,
        taskTitle: task.title,
        planText: input.planText
      }
    )
      .then((result) => {
        const stat = worktreeStat(added.dest, added.base)
        const baseFields = { worktree: added.dest, branch: added.branch, base: added.base, stat, childId }
        if (!result.ok) {
          write(task, 'failed', { ...baseFields, detail: result.message })
          return
        }
        if (input.signal.aborted || result.stopped) {
          write(task, 'failed', { ...baseFields, detail: '已停止。' })
          return
        }
        write(task, 'done', baseFields)
      })
      .catch(() => {
        write(task, 'failed', { worktree: added.dest, branch: added.branch, base: added.base, detail: '这项没有跑完。', childId })
      })
  }

  while (remaining.size > 0 || inflight.size > 0) {
    if (input.signal.aborted) {
      for (const task of remaining.values()) write(task, 'failed', { worktree: '', branch: branchName(task.id), detail: '已停止。' })
      remaining.clear()
      await Promise.allSettled([...inflight.values()])
      return
    }
    for (const task of [...remaining.values()]) {
      if (turnSlots() >= 3) break
      const kind = classifyTask(task, statuses)
      if (kind === 'wait') continue
      if (kind === 'fail') {
        remaining.delete(task.id)
        write(task, 'failed', { worktree: '', branch: branchName(task.id), detail: '依赖的任务没有完成，这一项没有开始。' })
        continue
      }
      remaining.delete(task.id)
      const promise = launch(task).finally(() => {
        inflight.delete(task.id)
      })
      inflight.set(task.id, promise)
    }
    if (inflight.size === 0) {
      if (turnSlots() >= 3 && remaining.size > 0) {
        await waitForSlot(input.signal)
        continue
      }
      for (const task of remaining.values()) {
        write(task, 'failed', { worktree: '', branch: branchName(task.id), detail: '依赖没有完成，这一项没有开始。' })
      }
      remaining.clear()
      break
    }
    await Promise.race([...inflight.values()])
  }
}

function waitForSlot(signal: AbortSignal): Promise<void> {
  if (signal.aborted || turnSlots() < 3) return Promise.resolve()
  return new Promise((resolve) => {
    const timer = setInterval(() => {
      if (signal.aborted || turnSlots() < 3) {
        clearInterval(timer)
        resolve()
      }
    }, 200)
  })
}

export function setSessionMode(postId: string, mode: SessionMode): KernelResult {
  const key = readKey() ?? ''
  const file = sessionPath(sessionsDir(), postId)
  if (!file || !fs.existsSync(file)) return { ok: true }
  const events = readEvents(file)
  const current = modeOf(events)
  const has = events.some((event) => event.type === 'mode')
  if (has && current === mode) return hasRun(postId) ? { ok: true, message: modeSwitchNote } : { ok: true }
  if (!appendEvent(file, { type: 'mode', mode, at: new Date().toISOString() }, key)) {
    return { ok: false, message: '会话没有写入磁盘。' }
  }
  return hasRun(postId) ? { ok: true, message: modeSwitchNote } : { ok: true }
}

export async function startPlan(
  input: { postId: string; action: PlanAction; text: string; turnId: string; userTurnId: string },
  emit: Emit
): Promise<KernelResult> {
  const state = readState()
  const key = readKey() ?? ''
  if (!state.workspace) return { ok: false, message: '先选一个文件夹。' }
  const session = openSession(input.postId, state.workspace, input.text, key)
  if (!session) return { ok: false, message: '会话没有写入磁盘。' }
  const planId = randomUUID()
  const at = new Date().toISOString()
  const note = (event: SessionEvent) => {
    appendEvent(session.file, event, key)
  }
  if (input.action === 'build-apart' && !isGitWorkTree(session.workspace)) {
    note({ type: 'plan', planId, text: input.text })
    note({ type: 'user', turnId: input.userTurnId, text: scrubText(planUserText(input.action, input.text), key) })
    emit({ type: 'plan', postId: input.postId, planId, text: input.text })
    emit({ type: 'error', postId: input.postId, turnId: input.turnId, message: notRepoApartMessage })
    note({ type: 'error', turnId: input.turnId, message: notRepoApartMessage })
    return { ok: true }
  }
  for (const event of planLeadEvents({ planId, text: input.text, action: input.action, at })) {
    note(event)
    if (event.type === 'plan') emit({ type: 'plan', postId: input.postId, planId: event.planId, text: event.text })
    else if (event.type === 'plan-resolved') emit({ type: 'plan-resolved', postId: input.postId, planId: event.planId, action: event.action })
    else if (event.type === 'mode') emit({ type: 'mode', postId: input.postId, mode: event.mode })
  }
  const mode: SessionMode = input.action === 'build-here' ? 'agent' : input.action === 'build-apart' ? 'multitask' : 'plan'
  return runTurn(
    { postId: input.postId, turnId: input.turnId, userTurnId: input.userTurnId, text: planUserText(input.action, input.text), mode },
    emit
  )
}

export async function startDebugChoice(
  input: { postId: string; action: 'fixed' | 'open'; turnId: string; userTurnId: string },
  emit: Emit
): Promise<KernelResult> {
  const state = readState()
  const key = readKey() ?? ''
  if (!state.workspace) return { ok: false, message: '先选一个文件夹。' }
  const session = openSession(input.postId, state.workspace, '调试', key)
  if (!session) return { ok: false, message: '会话没有写入磁盘。' }
  if (debugPhaseOf(readEvents(session.file)) !== 'fix') return { ok: false, message: '现在不能这么选。' }
  const phase = input.action === 'fixed' ? 'cleanup' : 'instrument'
  const text = input.action === 'fixed' ? debugFixedText : debugOpenText
  if (!appendEvent(session.file, { type: 'debug', phase }, key)) return { ok: false, message: '会话没有写入磁盘。' }
  emit({ type: 'debug', postId: input.postId, phase })
  return runTurn({ postId: input.postId, turnId: input.turnId, userTurnId: input.userTurnId, text, mode: 'debug' }, emit)
}

export async function applyChildTask(
  input: { postId: string; taskId: string; turnId: string; userTurnId: string },
  emit: Emit
): Promise<KernelResult> {
  const state = readState()
  const key = readKey() ?? ''
  if (!state.workspace) return { ok: false, message: '先选一个文件夹。' }
  const session = openSession(input.postId, state.workspace, '拿回来', key)
  if (!session) return { ok: false, message: '会话没有写入磁盘。' }
  const task = tasksOf(readEvents(session.file)).find((item) => item.id === input.taskId)
  if (!task?.worktree || !task.base) return { ok: false, message: '找不到这个子任务。' }
  if (task.status !== 'done') return { ok: false, message: '这个子任务还不能拿回来。' }
  const diff = worktreeFiles(task.worktree, task.base)
  if (!diff.ok) return { ok: false, message: diff.message }
  const note = (event: SessionEvent) => {
    appendEvent(session.file, event, key)
  }
  note({ type: 'user', turnId: input.userTurnId, text: scrubText(applyUserText(task.title), key) })
  if (diff.files.length === 0) {
    const message = '没有可以拿回来的改动。'
    emit({ type: 'error', postId: input.postId, turnId: input.turnId, message })
    note({ type: 'error', turnId: input.turnId, message })
    return { ok: true }
  }
  const controller = new AbortController()
  const untrack = trackAbort(input.postId, controller)
  let failed = false
  let declined = false
  try {
    for (const file of diff.files) {
      if (controller.signal.aborted) break
      const preview = file.status === 'D' ? deletePreview(file) : previewWrite(session.workspace, file.path, file.after)
      if (!preview.ok) {
        if (preview.error === '内容没有变化。') continue
        failed = true
        emit({ type: 'error', postId: input.postId, turnId: input.turnId, message: preview.error })
        note({ type: 'error', turnId: input.turnId, message: preview.error })
        continue
      }
      const proposalId = randomUUID()
      imports.set(proposalId, { root: session.workspace, file })
      const lines = preview.lines.map((item) => ({ kind: item.kind, text: scrubText(item.text, key) }))
      const shown = scrubText(preview.display, key)
      emit({ type: 'proposal', postId: input.postId, turnId: input.turnId, proposalId, path: shown, lines })
      note({ type: 'proposal', turnId: input.turnId, proposalId, path: shown, lines })
      const accept = await waitForDecision(proposalId, controller.signal)
      imports.delete(proposalId)
      if (!accept || controller.signal.aborted) {
        if (!controller.signal.aborted) declined = true
        emit({ type: 'proposal-resolved', proposalId, status: 'rejected' })
        note({ type: 'proposal-resolved', proposalId, status: 'rejected' })
        if (controller.signal.aborted) break
        continue
      }
      const wrote = commitWorktreeFile(session.workspace, file)
      if (!wrote.ok) {
        failed = true
        emit({ type: 'error', postId: input.postId, turnId: input.turnId, message: wrote.error })
        note({ type: 'error', turnId: input.turnId, message: wrote.error })
        emit({ type: 'proposal-resolved', proposalId, status: 'rejected' })
        note({ type: 'proposal-resolved', proposalId, status: 'rejected' })
        continue
      }
      emit({ type: 'proposal-resolved', proposalId, status: 'applied' })
      note({ type: 'proposal-resolved', proposalId, status: 'applied' })
    }
  } finally {
    untrack()
  }
  if (!failed && !declined && !controller.signal.aborted) {
    note({
      type: 'task',
      taskId: task.id,
      title: task.title,
      worktree: task.worktree,
      branch: task.branch ?? '',
      status: 'applied',
      base: task.base,
      stat: task.stat,
      childId: task.childId
    })
    emit({
      type: 'task',
      postId: input.postId,
      taskId: task.id,
      title: task.title,
      worktree: task.worktree,
      branch: task.branch ?? '',
      status: 'applied',
      base: task.base,
      stat: task.stat,
      childId: task.childId
    })
  }
  return { ok: true }
}

function deletePreview(file: WorktreeFile): { ok: true; display: string; lines: PatchLine[] } {
  const lines = file.before
    .split(/\r?\n/)
    .slice(0, 80)
    .map((text) => ({ kind: 'del' as const, text }))
  return { ok: true, display: file.path, lines: lines.length > 0 ? lines : [{ kind: 'del', text: file.path }] }
}

export function discardChildTask(postId: string, taskId: string, emit: Emit): KernelResult {
  const state = readState()
  const key = readKey() ?? ''
  if (!state.workspace) return { ok: false, message: '先选一个文件夹。' }
  const file = sessionPath(sessionsDir(), postId)
  if (!file || !fs.existsSync(file)) return { ok: false, message: '找不到这个子任务。' }
  const task = tasksOf(readEvents(file)).find((item) => item.id === taskId)
  if (!task) return { ok: false, message: '找不到这个子任务。' }
  if (task.status === 'discarded') return { ok: false, message: '这个子任务已经丢掉。' }
  stopTask(postId, taskId)
  if (task.worktree && task.branch) {
    const removed = removeWorktree(state.workspace, task.worktree, task.branch)
    if (!removed.ok) return { ok: false, message: removed.message }
  }
  const event: SessionEvent = {
    type: 'task',
    taskId: task.id,
    title: task.title,
    worktree: task.worktree ?? '',
    branch: task.branch ?? '',
    status: 'discarded',
    base: task.base,
    childId: task.childId
  }
  if (!appendEvent(file, event, key)) return { ok: false, message: '会话没有写入磁盘。' }
  emit({
    type: 'task',
    postId,
    taskId: task.id,
    title: task.title,
    worktree: event.worktree,
    branch: event.branch,
    status: 'discarded',
    base: task.base,
    childId: task.childId
  })
  return { ok: true }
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
