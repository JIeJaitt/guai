import { Bug, ChevronDown, GitBranch, ListTree, MessageCircleQuestion, MessagesSquare, Paperclip, Plus, Terminal, X } from 'lucide-react'
import { useEffect, useState, useRef } from 'react'
import type { LucideIcon } from 'lucide-react'
import { matchedSensitivePhrase } from '../../../shared/kernel'
import type { PlanAction, SessionMode, TaskStatus } from '../../../shared/mode'
import type { CommandCard, PatchLine, Post, Turn } from '../sample'

const primaryButton =
  'press h-7 shrink-0 rounded-[4px] bg-accent px-4 text-[13px] text-accent-ink disabled:opacity-40'
const quietButton =
  'press h-7 shrink-0 rounded-[4px] px-3 text-[13px] text-ink hover:bg-[#f2f2f2] disabled:opacity-40'

type Props = {
  opened: Post | null
  draft: string
  onDraft: (value: string) => void
  onSend: () => void
  onStop?: () => void
  busy?: boolean
  focusToken?: number
  model: string
  onModel: (model: string) => void
  onPickFile: () => Promise<string | null>
  onDecide?: (proposalId: string, accept: boolean) => void
  gate?: { label: string; action: string; onAction: () => void } | null
  mode: SessionMode
  onMode: (mode: SessionMode) => void
  modeNote?: string
  onPlan?: (action: PlanAction, text: string) => void
  onDebug?: (action: 'fixed' | 'open') => void
  onTask?: (action: 'apply' | 'discard', taskId: string) => void
}

export function Article({
  opened,
  draft,
  onDraft,
  onSend,
  onStop,
  busy,
  focusToken,
  model,
  onModel,
  onPickFile,
  onDecide,
  gate = null,
  mode,
  onMode,
  modeNote,
  onPlan,
  onDebug,
  onTask
}: Props) {
  if (opened) {
    return (
      <Detail
        post={opened}
        draft={draft}
        onDraft={onDraft}
        onSend={onSend}
        onStop={onStop}
        busy={busy}
        model={model}
        onModel={onModel}
        onPickFile={onPickFile}
        onDecide={onDecide}
        gate={gate}
        mode={mode}
        onMode={onMode}
        modeNote={modeNote}
        onPlan={onPlan}
        onDebug={onDebug}
        onTask={onTask}
      />
    )
  }
  return (
    <Feed
      draft={draft}
      onDraft={onDraft}
      onSend={onSend}
      onStop={onStop}
      busy={busy}
      focusToken={focusToken}
      model={model}
      onModel={onModel}
      onPickFile={onPickFile}
      gate={gate}
      mode={mode}
      onMode={onMode}
      modeNote={modeNote}
    />
  )
}

function Feed({
  draft,
  onDraft,
  onSend,
  onStop,
  busy,
  focusToken,
  model,
  onModel,
  onPickFile,
  gate,
  mode,
  onMode,
  modeNote
}: {
  draft: string
  onDraft: (value: string) => void
  onSend: () => void
  onStop?: () => void
  busy?: boolean
  focusToken?: number
  model: string
  onModel: (model: string) => void
  onPickFile: () => Promise<string | null>
  gate: { label: string; action: string; onAction: () => void } | null
  mode: SessionMode
  onMode: (mode: SessionMode) => void
  modeNote?: string
}) {
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 px-8">
        <p className="text-[15px] text-muted">把事情放在这里，它会接着做完。</p>
        {gate ? (
          <>
            <p className="max-w-[42ch] text-center text-[15px] leading-7">{gate.label}</p>
            <button type="button" onClick={gate.onAction} className={primaryButton}>
              {gate.action}
            </button>
          </>
        ) : null}
      </div>
      <div className="shrink-0 px-4 pb-3">
        <Composer
          draft={draft}
          onDraft={onDraft}
          onSend={onSend}
          onStop={onStop}
          busy={busy}
          focusToken={focusToken}
          model={model}
          onModel={onModel}
          onPickFile={onPickFile}
          mode={mode}
          onMode={onMode}
          modeNote={modeNote}
        />
      </div>
    </div>
  )
}

function Detail({
  post,
  draft,
  onDraft,
  onSend,
  onStop,
  busy,
  model,
  onModel,
  onPickFile,
  onDecide,
  gate,
  mode,
  onMode,
  modeNote,
  onPlan,
  onDebug,
  onTask
}: {
  post: Post
  draft: string
  onDraft: (value: string) => void
  onSend: () => void
  onStop?: () => void
  busy?: boolean
  model: string
  onModel: (model: string) => void
  onPickFile: () => Promise<string | null>
  onDecide?: (proposalId: string, accept: boolean) => void
  gate: { label: string; action: string; onAction: () => void } | null
  mode: SessionMode
  onMode: (mode: SessionMode) => void
  modeNote?: string
  onPlan?: (action: PlanAction, text: string) => void
  onDebug?: (action: 'fixed' | 'open') => void
  onTask?: (action: 'apply' | 'discard', taskId: string) => void
}) {
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="flex w-full flex-col gap-4 px-8 py-5">
          {post.turns.map((turn, index) => (
            <TurnBlock key={turn.id} turn={turn} waiting={Boolean(busy) && index === post.turns.length - 1} onDecide={onDecide} />
          ))}
          {post.mode === 'plan' && !busy ? <PlanBox post={post} onPlan={onPlan} /> : null}
          {post.debugPhase === 'fix' && !busy ? <DebugBox onDebug={onDebug} /> : null}
          {post.tasks && post.tasks.length > 0 ? <TaskList tasks={post.tasks} onTask={onTask} /> : null}
        </div>
      </div>
      <div className="shrink-0 border-t border-line px-4 py-3">
        {gate ? (
          <div className="mb-2 flex items-center justify-between gap-3">
            <p className="text-[13px] leading-6 text-muted">{gate.label}</p>
            <button type="button" onClick={gate.onAction} className={primaryButton}>
              {gate.action}
            </button>
          </div>
        ) : null}
        <Composer
          draft={draft}
          onDraft={onDraft}
          onSend={onSend}
          onStop={onStop}
          busy={busy}
          model={model}
          onModel={onModel}
          onPickFile={onPickFile}
          mode={mode}
          onMode={onMode}
          modeNote={modeNote}
        />
      </div>
    </div>
  )
}

function TurnBlock({
  turn,
  waiting,
  onDecide
}: {
  turn: Turn
  waiting?: boolean
  onDecide?: (proposalId: string, accept: boolean) => void
}) {
  const patches = turn.patches ?? (turn.patch ? [turn.patch] : [])
  const quiet = !turn.text && !turn.tools?.length && patches.length === 0 && !turn.commands?.length
  return (
    <div className={turn.role === 'user' ? 'ml-auto w-fit max-w-[70%] rounded-[10px] bg-[#f2f2f2] px-4 py-3' : 'w-full'}>
      <div className="text-[13px] text-muted">{turn.role === 'user' ? '你' : 'guai'}</div>
      {turn.text ? <p className="mt-1 text-[15px] leading-[1.85] whitespace-pre-wrap">{turn.text}</p> : null}
      {waiting && quiet ? <p className="mt-1 text-[15px] text-muted">…</p> : null}
      {turn.tools && turn.tools.length > 0 ? (
        <div className="my-3 border-l border-line">
          {turn.tools.map((tool, index) => (
            <ToolBlock key={`${tool.name}-${index}`} name={tool.name} detail={tool.detail} body={tool.body} />
          ))}
        </div>
      ) : null}
      {patches.map((patch) => (
        <Patch
          key={patch.proposalId ?? patch.path}
          path={patch.path}
          lines={patch.lines}
          status={patch.status}
          onDecide={patch.proposalId && onDecide ? (accept) => onDecide(patch.proposalId ?? '', accept) : undefined}
        />
      ))}
      {turn.commands?.map((command) => (
        <CommandBlock key={command.proposalId} command={command} onDecide={onDecide} />
      ))}
    </div>
  )
}

function ToolBlock({ name, detail, body }: { name: string; detail: string; body: string }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="relative pl-4">
      <span className="absolute top-2 left-0 h-1.5 w-1.5 rounded-full bg-[#232326]" />
      <button type="button" onClick={() => setOpen((value) => !value)} className="flex w-full items-baseline gap-2 py-1 text-left text-[13px]">
        <span className="font-semibold text-ink">{name}</span>
        <span className="min-w-0 flex-1 truncate text-muted">{detail}</span>
        <span className="shrink-0 text-muted">{open ? '收起' : '过程'}</span>
      </button>
      {open ? <pre className="mb-2 overflow-x-auto rounded-[8px] bg-[#f7f8f8] px-3 py-2 font-mono text-[13px] leading-6">{body}</pre> : null}
    </div>
  )
}

function CommandBlock({
  command,
  onDecide
}: {
  command: CommandCard
  onDecide?: (proposalId: string, accept: boolean) => void
}) {
  const [locked, setLocked] = useState(false)
  useEffect(() => {
    setLocked(false)
  }, [command.status])
  const phrase = command.sensitive ? command.phrase || matchedSensitivePhrase(command.command) : null
  const askingAgain = command.status === 'confirm'
  const waiting = command.status === 'pending' || askingAgain
  return (
    <div className="my-3 overflow-hidden rounded-[10px] border border-line bg-card">
      <div className="px-3 pt-3">
        <div className="text-[15px] font-semibold">{waiting ? (askingAgain ? '仍要运行这条命令？' : '运行这条命令？') : '命令'}</div>
        {waiting ? <p className="mt-1 text-[13px] leading-6 text-muted">点运行才会执行。点不跑就停在这里。</p> : null}
      </div>
      <div className="overflow-x-auto px-3 py-2 font-mono text-[13px] text-muted">{command.command}</div>
      {askingAgain ? (
        <p className="px-3 pt-2 text-[13px] text-coral">再确认一次。这条命令包含 {phrase ?? '敏感词'}。</p>
      ) : phrase ? (
        <p className="px-3 pt-2 text-[13px] text-coral">这条命令里有 {phrase}。运行后还会再确认一次。</p>
      ) : null}
      {!phrase && command.sensitive ? <p className="px-3 pt-2 text-[13px] text-coral">这条命令命中了敏感词。运行后还会再确认一次。</p> : null}
      {(command.status === 'pending' || askingAgain) && onDecide ? (
        <div className="flex justify-end gap-2 border-t border-line px-3 py-2">
          <button
            type="button"
            disabled={locked}
            onClick={() => {
              setLocked(true)
              onDecide(command.proposalId, true)
            }}
            className={primaryButton}
          >
            {askingAgain ? '仍要运行' : '运行'}
          </button>
          <button
            type="button"
            disabled={locked}
            onClick={() => {
              setLocked(true)
              onDecide(command.proposalId, false)
            }}
            className={quietButton}
          >
            {askingAgain ? '取消' : '不跑'}
          </button>
        </div>
      ) : null}
      {command.status === 'ran' ? (
        <div className="border-t border-line px-3 py-2 text-[13px] text-muted">
          {typeof command.exitCode === 'number' ? `退出码 ${command.exitCode}` : '已运行'}
        </div>
      ) : null}
      {command.status === 'rejected' ? <div className="border-t border-line px-3 py-2 text-[13px] text-muted">未运行</div> : null}
      {command.output ? (
        <pre className="overflow-x-auto border-t border-line bg-[#243038] px-3 py-2 font-mono text-[13px] leading-6 text-[#d7e2e8]">{command.output}</pre>
      ) : null}
    </div>
  )
}

function Patch({
  path,
  lines,
  status,
  onDecide
}: {
  path: string
  lines: PatchLine[]
  status?: 'pending' | 'applied' | 'rejected'
  onDecide?: (accept: boolean) => void
}) {
  const [locked, setLocked] = useState(false)
  const waiting = status === 'pending'
  return (
    <div className="my-3 overflow-hidden rounded-[10px] border border-line bg-card">
      <div className="px-3 pt-3">
        <div className="text-[15px] font-semibold">{waiting ? '写入这个文件？' : '文件'}</div>
        {waiting ? <p className="mt-1 text-[13px] leading-6 text-muted">点写入才会改这个文件。点不改就留在原地。</p> : null}
      </div>
      <div className="px-3 py-2 font-mono text-[13px] text-muted">{path}</div>
      <pre className="overflow-x-auto bg-[#f7fbfc] px-3 py-2 font-mono text-[13px] leading-6">
        {lines.map((line, index) => (
          <div key={index} className={line.kind === 'add' ? 'bg-[#e9f8ef] text-add' : line.kind === 'del' ? 'bg-[#fdecec] text-coral' : ''}>
            {line.kind === 'add' ? '+ ' : line.kind === 'del' ? '- ' : '  '}
            {line.text}
          </div>
        ))}
      </pre>
      {status === 'pending' && onDecide ? (
        <div className="flex justify-end gap-2 border-t border-line px-3 py-2">
          <button
            type="button"
            disabled={locked}
            onClick={() => {
              setLocked(true)
              onDecide(true)
            }}
            className={primaryButton}
          >
            写入
          </button>
          <button
            type="button"
            disabled={locked}
            onClick={() => {
              setLocked(true)
              onDecide(false)
            }}
            className={quietButton}
          >
            不改
          </button>
        </div>
      ) : null}
      {status === 'applied' ? <div className="border-t border-line px-3 py-2 text-[13px] text-add">已写入</div> : null}
      {status === 'rejected' ? <div className="border-t border-line px-3 py-2 text-[13px] text-muted">未写入</div> : null}
    </div>
  )
}

const composerModes: { id: SessionMode; label: string; hint: string; icon: LucideIcon }[] = [
  { id: 'agent', label: '现有', hint: '可以改文件，也可以跑命令', icon: MessagesSquare },
  { id: 'ask', label: '询问', hint: '只回答，不改文件也不跑命令', icon: MessageCircleQuestion },
  { id: 'plan', label: '计划', hint: '先写出做法，先不改文件', icon: ListTree },
  { id: 'debug', label: '调试', hint: '找出原因，先不改文件', icon: Bug },
  { id: 'multitask', label: '多任务', hint: '各自在独立检出里做，做完再拿回来', icon: GitBranch }
]

function latestGuaiText(post: Post): string {
  for (let index = post.turns.length - 1; index >= 0; index -= 1) {
    const turn = post.turns[index]
    if (turn?.role === 'guai' && turn.text.trim() !== '') return turn.text
  }
  return ''
}

function planSeed(post: Post): string {
  if (post.plan?.action === 'revise' && post.plan.text) return post.plan.text
  return latestGuaiText(post) || post.plan?.text || ''
}

function PlanBox({ post, onPlan }: { post: Post; onPlan?: (action: PlanAction, text: string) => void }) {
  const seed = planSeed(post)
  const [text, setText] = useState(seed)
  const [seedKey, setSeedKey] = useState('')
  useEffect(() => {
    const nextKey = `${post.id}:${post.turns.length}:${post.plan?.planId ?? ''}:${post.plan?.action ?? ''}:${latestGuaiText(post).length}`
    if (nextKey === seedKey) return
    setSeedKey(nextKey)
    setText(planSeed(post))
  }, [post, seedKey])
  return (
    <div className="rounded-[6px] border border-line px-3 py-3">
      <div className="text-[13px] text-muted">计划</div>
      <textarea
        value={text}
        onChange={(event) => setText(event.target.value)}
        rows={8}
        className="mt-2 max-h-80 min-h-[120px] w-full resize-y rounded-[6px] border border-line bg-card px-3 py-2 text-[15px] leading-7 text-ink"
      />
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" disabled={text.trim() === ''} onClick={() => onPlan?.('build-here', text)} className={primaryButton}>
          在这里做
        </button>
        <button type="button" disabled={text.trim() === ''} onClick={() => onPlan?.('build-apart', text)} className={quietButton}>
          分开做
        </button>
        <button type="button" disabled={text.trim() === ''} onClick={() => onPlan?.('revise', text)} className={quietButton}>
          再改
        </button>
      </div>
    </div>
  )
}

function DebugBox({ onDebug }: { onDebug?: (action: 'fixed' | 'open') => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      <button type="button" onClick={() => onDebug?.('open')} className={quietButton}>
        仍有问题
      </button>
      <button type="button" onClick={() => onDebug?.('fixed')} className={primaryButton}>
        修好了
      </button>
    </div>
  )
}

function taskStatusLabel(status?: TaskStatus): string {
  if (status === 'running') return '进行中'
  if (status === 'done') return '已完成'
  if (status === 'failed') return '失败'
  if (status === 'applied') return '已拿回'
  if (status === 'discarded') return '已丢掉'
  return '等待'
}

function TaskList({
  tasks,
  onTask
}: {
  tasks: NonNullable<Post['tasks']>
  onTask?: (action: 'apply' | 'discard', taskId: string) => void
}) {
  return (
    <div className="rounded-[6px] border border-line px-3 py-3">
      <p className="text-[13px] leading-6 text-muted">子任务从 HEAD 开始，不包含打开文件夹里未提交的修改。批准不是沙箱。</p>
      <div className="mt-2 flex flex-col gap-3">
        {tasks.map((task) => (
          <div key={task.id} className="border-t border-line pt-2">
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-[15px]">{task.title}</span>
              <span className="shrink-0 text-[13px] text-muted">{taskStatusLabel(task.status)}</span>
            </div>
            {task.stat ? <p className="mt-1 font-mono text-[13px] text-muted">{task.stat}</p> : null}
            {task.detail ? <p className="mt-1 text-[13px] text-muted">{task.detail}</p> : null}
            {task.status === 'done' || task.status === 'running' || task.status === 'failed' || task.status === 'applied' ? (
              <div className="mt-2 flex gap-2">
                {task.status === 'done' ? (
                  <button type="button" onClick={() => onTask?.('apply', task.id)} className={primaryButton}>
                    拿回来
                  </button>
                ) : null}
                <button type="button" onClick={() => onTask?.('discard', task.id)} className={quietButton}>
                  丢掉
                </button>
              </div>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  )
}

const modelChoices = ['deepseek-chat', 'deepseek-reasoner']

function Composer({
  draft,
  onDraft,
  onSend,
  onStop,
  busy,
  focusToken,
  model,
  onModel,
  onPickFile,
  mode,
  onMode,
  modeNote
}: {
  draft: string
  onDraft: (value: string) => void
  onSend: () => void
  onStop?: () => void
  busy?: boolean
  focusToken?: number
  model: string
  onModel: (model: string) => void
  onPickFile: () => Promise<string | null>
  mode: SessionMode
  onMode: (mode: SessionMode) => void
  modeNote?: string
}) {
  const field = useRef<HTMLTextAreaElement>(null)
  const formRef = useRef<HTMLFormElement>(null)
  const [menu, setMenu] = useState<'plus' | 'model' | null>(null)
  const [customModel, setCustomModel] = useState('')
  const choices = Array.from(new Set([model, ...modelChoices].filter((item) => item.trim() !== '')))

  useEffect(() => {
    if (!focusToken) return
    field.current?.focus()
  }, [focusToken])

  useEffect(() => {
    if (!menu) return
    function onPointer(event: MouseEvent) {
      if (!formRef.current?.contains(event.target as Node)) setMenu(null)
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') setMenu(null)
    }
    window.addEventListener('mousedown', onPointer)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', onPointer)
      window.removeEventListener('keydown', onKey)
    }
  }, [menu])

  function writeDraft(next: string) {
    onDraft(next)
    window.setTimeout(() => field.current?.focus(), 0)
  }

  const activeMode = composerModes.find((item) => item.id === mode) ?? composerModes[0]

  async function attachFile() {
    setMenu(null)
    const picked = await onPickFile()
    if (!picked) return
    const line = `文件：${picked}`
    writeDraft(draft.includes(line) ? draft : draft.trim() ? `${draft.trim()}\n${line}` : line)
  }

  function attachCommand() {
    const line = '请运行：'
    writeDraft(draft.trim().endsWith(line) ? draft : draft.trim() ? `${draft.trim()}\n${line}` : line)
    setMenu(null)
  }

  return (
    <form
      ref={formRef}
      className="relative flex w-full flex-col gap-2 rounded-[10px] border border-line bg-card px-3 py-2"
      onSubmit={(event) => {
        event.preventDefault()
        setMenu(null)
        onSend()
      }}
    >
      <textarea
        ref={field}
        value={draft}
        onChange={(event) => onDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault()
            onSend()
          }
        }}
        rows={2}
        placeholder="写下来…"
        className="max-h-40 min-h-[56px] w-full resize-none bg-transparent text-[15px] leading-7 text-ink placeholder:text-muted"
      />
      {modeNote ? <p className="text-[13px] leading-6 text-muted">{modeNote}</p> : null}
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1">
          <button
            type="button"
            aria-label="追加"
            aria-haspopup="menu"
            aria-expanded={menu === 'plus'}
            onClick={() => setMenu((current) => (current === 'plus' ? null : 'plus'))}
            className="flex h-8 w-8 items-center justify-center rounded-full text-ink hover:bg-[#f2f2f2]"
          >
            <Plus size={18} strokeWidth={1.7} />
          </button>
          <button
            type="button"
            aria-label={mode === 'agent' ? '当前模式现有' : `退出${activeMode.label}`}
            onClick={() => {
              if (mode !== 'agent') onMode('agent')
            }}
            className="flex h-7 max-w-[140px] items-center gap-1 rounded-[6px] bg-[#f2f2f2] px-2 text-[13px] text-ink"
          >
            <span className="truncate">{activeMode.label}</span>
            {mode !== 'agent' ? <X size={12} strokeWidth={1.8} /> : null}
          </button>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-label="当前模型"
            aria-haspopup="listbox"
            aria-expanded={menu === 'model'}
            onClick={() => setMenu((current) => (current === 'model' ? null : 'model'))}
            className="flex h-8 max-w-[220px] items-center gap-1 rounded-[6px] px-2 text-[13px] text-ink hover:bg-[#f2f2f2]"
          >
            <span className="truncate">{model}</span>
            <ChevronDown size={14} strokeWidth={1.7} className="shrink-0" />
          </button>
          {busy && onStop ? (
            <button type="button" onClick={onStop} className={quietButton}>
              停止
            </button>
          ) : null}
          <button type="submit" disabled={draft.trim() === ''} className={primaryButton}>
            发送
          </button>
        </div>
      </div>
      {menu === 'plus' ? (
        <div role="menu" aria-label="追加" className="absolute bottom-full left-3 z-20 mb-2 w-[280px] rounded-[10px] border border-line bg-card py-1 shadow-[0_8px_24px_rgba(0,0,0,0.08)]">
          {composerModes.map((item) => {
            const Icon = item.icon
            return (
              <button
                key={item.id}
                type="button"
                role="menuitem"
                onClick={() => {
                  onMode(item.id)
                  setMenu(null)
                }}
                className={`flex w-full items-start gap-2 px-3 py-2 text-left hover:bg-[#f2f2f2] ${item.id === mode ? 'font-bold' : ''}`}
              >
                <Icon size={16} strokeWidth={1.7} className="mt-0.5 shrink-0" />
                <span>
                  <span className="block text-[15px]">{item.label}</span>
                  <span className="block text-[13px] text-muted">{item.hint}</span>
                </span>
              </button>
            )
          })}
          <button type="button" role="menuitem" onClick={() => void attachFile()} className="flex w-full items-start gap-2 px-3 py-2 text-left hover:bg-[#f2f2f2]">
            <Paperclip size={16} strokeWidth={1.7} className="mt-0.5 shrink-0" />
            <span>
              <span className="block text-[15px]">附加文件</span>
              <span className="block text-[13px] text-muted">把路径写进这句话</span>
            </span>
          </button>
          <button type="button" role="menuitem" onClick={attachCommand} className="flex w-full items-start gap-2 px-3 py-2 text-left hover:bg-[#f2f2f2]">
            <Terminal size={16} strokeWidth={1.7} className="mt-0.5 shrink-0" />
            <span>
              <span className="block text-[15px]">命令</span>
              <span className="block text-[13px] text-muted">在这句话里写上要跑的命令</span>
            </span>
          </button>
        </div>
      ) : null}
      {menu === 'model' ? (
        <div role="listbox" aria-label="当前模型" className="absolute right-3 bottom-full z-20 mb-2 w-[240px] rounded-[10px] border border-line bg-card py-1 shadow-[0_8px_24px_rgba(0,0,0,0.08)]">
          {choices.map((choice) => (
            <button
              key={choice}
              type="button"
              role="option"
              aria-selected={choice === model}
              onClick={() => {
                onModel(choice)
                setMenu(null)
              }}
              className={`block w-full truncate px-3 py-2 text-left text-[15px] hover:bg-[#f2f2f2] ${choice === model ? 'font-bold' : ''}`}
            >
              {choice}
            </button>
          ))}
          <label className="block px-3 py-2">
            <span className="text-[13px] text-muted">其他模型</span>
            <input
              value={customModel}
              onChange={(event) => setCustomModel(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== 'Enter') return
                event.preventDefault()
                const name = customModel.trim()
                if (name === '') return
                onModel(name)
                setCustomModel('')
                setMenu(null)
              }}
              placeholder="输入名称后回车"
              className="mt-1 h-8 w-full rounded-[6px] border border-line px-2 text-[15px] text-ink placeholder:text-muted"
            />
          </label>
        </div>
      ) : null}
    </form>
  )
}

