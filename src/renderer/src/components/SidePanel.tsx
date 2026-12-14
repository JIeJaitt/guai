import { useEffect, useState } from 'react'
import type { DiffResult, FileListResult, PullResult } from '../../../shared/kernel'
import type { Post } from '../sample'

type TabId = 'chat' | 'files' | 'changes' | 'diff' | 'canvas' | 'pr' | 'browser' | 'terminal' | 'plan' | 'tasks' | 'agents'

const tabs: { id: TabId; label: string }[] = [
  { id: 'chat', label: '对话' },
  { id: 'files', label: '文件' },
  { id: 'changes', label: '改动' },
  { id: 'diff', label: 'Diff' },
  { id: 'canvas', label: '画布' },
  { id: 'pr', label: 'PR' },
  { id: 'browser', label: '浏览器' },
  { id: 'terminal', label: '终端' },
  { id: 'plan', label: '计划' },
  { id: 'tasks', label: '任务' },
  { id: 'agents', label: '子代理' }
]

type Patch = NonNullable<Post['turns'][number]['patch']>
type Run = { id: string; command: string; output: string; exitCode?: number; pendingPhrase?: string | null }

function baseName(file: string): string {
  const parts = file.split(/[/\\]/)
  return parts[parts.length - 1] || file
}

function patchesOf(post: Post): Patch[] {
  return post.turns.flatMap((turn) => turn.patches ?? (turn.patch ? [turn.patch] : []))
}

function useStoredText(key: string): [string, (value: string) => void] {
  const [text, setText] = useState('')
  useEffect(() => {
    setText(localStorage.getItem(key) ?? '')
  }, [key])
  function update(value: string) {
    setText(value)
    localStorage.setItem(key, value)
  }
  return [text, update]
}

const panelTabs: { id: TabId | 'now'; label: string }[] = [{ id: 'now', label: '这一步' }, ...tabs]

export function SidePanel({
  post,
  changes,
  workspace,
  width
}: {
  post: Post | null
  changes: DiffResult | null
  workspace: string | null
  width: number
}) {
  const [view, setView] = useState<TabId | 'now'>('now')
  const step = stepOf(post)

  return (
    <aside style={{ width, flexBasis: width }} className="flex shrink-0 flex-col border-l border-line bg-[#f7f8f8]">
      <div className="shrink-0 border-b border-line px-3 py-2">
        <div className="text-[13px] leading-5 text-muted">这一步 · {step}</div>
        <div className="mt-1 flex flex-wrap gap-1">
          {panelTabs.map((item) => (
            <TabButton key={item.id} label={item.label} pressed={view === item.id} onClick={() => setView(item.id)} />
          ))}
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
        {view === 'now' ? (
          <div className="flex flex-col gap-4">
            <DiffPane post={post} />
            <ChangesPane changes={changes} />
          </div>
        ) : null}
        {view === 'chat' ? <ChatPane post={post} /> : null}
        {view === 'files' ? <FilesPane workspace={workspace} /> : null}
        {view === 'changes' ? <ChangesPane changes={changes} /> : null}
        {view === 'diff' ? <DiffPane post={post} /> : null}
        {view === 'canvas' ? <NotePane storageKey={`guai-canvas:${workspace ?? 'none'}`} placeholder="写在这块画布上。只留在这台电脑。" /> : null}
        {view === 'pr' ? <PullPane workspace={workspace} /> : null}
        {view === 'browser' ? <BrowserPane /> : null}
        {view === 'terminal' ? <TerminalPane post={post} workspace={workspace} /> : null}
        {view === 'plan' ? <NotePane storageKey={`guai-plan:${post?.id ?? workspace ?? 'none'}`} placeholder="写下这一轮的做法。" /> : null}
        {view === 'tasks' ? <TasksPane post={post} workspace={workspace} /> : null}
        {view === 'agents' ? <AgentsPane /> : null}
      </div>
    </aside>
  )
}

function stepOf(post: Post | null): string {
  for (const turn of post?.turns ?? []) {
    const patches = turn.patches ?? (turn.patch ? [turn.patch] : [])
    if (patches.some((patch) => patch.status === 'pending')) return '等你写入'
    if (turn.commands?.some((command) => command.status === 'pending' || command.status === 'confirm')) return '等你运行'
  }
  if (post && patchesOf(post).length > 0) return '这一轮的改动'
  return '还没有改动'
}

function TabButton({ label, pressed, onClick }: { label: string; pressed: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={`h-7 shrink-0 rounded-[6px] px-2 text-[13px] ${pressed ? 'bg-[#e4e4e4] font-bold text-ink' : 'text-muted hover:bg-[#f2f2f2]'}`}
    >
      {label}
    </button>
  )
}

function ChatPane({ post }: { post: Post | null }) {
  if (!post) return <p className="text-[15px] leading-7">还没有打开对话。</p>
  return (
    <ul className="flex flex-col gap-3">
      {post.turns.map((turn) => (
        <li key={turn.id}>
          <p className="text-[13px] text-muted">{turn.role === 'user' ? '你' : 'guai'}</p>
          <p className="mt-1 line-clamp-4 text-[15px] leading-7 whitespace-pre-wrap">{turn.text || '…'}</p>
        </li>
      ))}
    </ul>
  )
}

function FilesPane({ workspace }: { workspace: string | null }) {
  const [result, setResult] = useState<FileListResult | null>(null)
  useEffect(() => {
    const bridge = window.guai
    if (!workspace || !bridge) {
      setResult(null)
      return
    }
    void bridge.files().then(setResult)
  }, [workspace])
  if (!workspace) return <p className="text-[15px] leading-7">还没有文件夹。</p>
  if (!result) return <p className="text-[15px] leading-7">正在列出文件。</p>
  if (!result.ok) return <p className="text-[15px] leading-7">{result.message}</p>
  if (result.paths.length === 0) return <p className="text-[15px] leading-7">这个文件夹里没有文件。</p>
  return (
    <ul className="flex flex-col gap-1">
      {result.paths.map((file) => (
        <li key={file} className="truncate font-mono text-[13px]" title={file}>
          {file}
        </li>
      ))}
    </ul>
  )
}

function ChangesPane({ changes }: { changes: DiffResult | null }) {
  if (!changes) return <p className="text-[15px] leading-7">还没有文件夹。</p>
  if (!changes.ok) return <p className="text-[15px] leading-7">{changes.message}</p>
  if (changes.files.length === 0) return <p className="text-[15px] leading-7">没有未暂存的改动。</p>
  return (
    <ul className="flex flex-col gap-2">
      {changes.files.map((file) => (
        <li key={file.path} className="flex justify-between gap-2 text-[13px]" title={file.path}>
          <span className="min-w-0 truncate">{baseName(file.path)}</span>
          <span className="shrink-0 font-mono">
            <span className="text-add">+{file.add}</span> <span className="text-coral">-{file.del}</span>
          </span>
        </li>
      ))}
    </ul>
  )
}

function DiffPane({ post }: { post: Post | null }) {
  const patches = post ? patchesOf(post) : []
  if (patches.length === 0) return <p className="text-[15px] leading-7">这一轮还没有 diff。</p>
  return (
    <div className="flex flex-col gap-3">
      {patches.map((patch) => (
        <section key={patch.proposalId ?? patch.path}>
          <p className="truncate font-mono text-[13px] text-muted" title={patch.path}>
            {patch.path}
          </p>
          <pre className="mt-1 overflow-x-auto rounded-[6px] bg-[#f7f7f7] px-2 py-2 font-mono text-[13px] leading-6">
            {patch.lines.map((line, index) => (
              <div key={index} className={line.kind === 'add' ? 'text-add' : line.kind === 'del' ? 'text-coral' : ''}>
                {line.kind === 'add' ? '+ ' : line.kind === 'del' ? '- ' : '  '}
                {line.text}
              </div>
            ))}
          </pre>
        </section>
      ))}
    </div>
  )
}

function NotePane({ storageKey, placeholder }: { storageKey: string; placeholder: string }) {
  const [text, setText] = useStoredText(storageKey)
  return (
    <textarea
      value={text}
      onChange={(event) => setText(event.target.value)}
      placeholder={placeholder}
      className="h-full min-h-[240px] w-full resize-none bg-transparent text-[15px] leading-7 text-ink placeholder:text-muted"
    />
  )
}

function PullPane({ workspace }: { workspace: string | null }) {
  const [result, setResult] = useState<PullResult | null>(null)
  useEffect(() => {
    const bridge = window.guai
    if (!workspace || !bridge) {
      setResult(null)
      return
    }
    void bridge.pulls().then(setResult)
  }, [workspace])
  if (!workspace) return <p className="text-[15px] leading-7">还没有文件夹。</p>
  if (!result) return <p className="text-[15px] leading-7">正在列出 PR。</p>
  if (!result.ok) return <p className="text-[15px] leading-7">{result.message}</p>
  if (result.pulls.length === 0) return <p className="text-[15px] leading-7">没有打开的 PR。</p>
  return (
    <ul className="flex flex-col gap-3">
      {result.pulls.map((pull) => (
        <li key={pull.number}>
          <a href={pull.url} target="_blank" rel="noreferrer" className="text-[15px] leading-7 text-ink">
            #{pull.number} {pull.title}
          </a>
          {pull.state ? <p className="text-[13px] text-muted">{pull.state}</p> : null}
        </li>
      ))}
    </ul>
  )
}

function BrowserPane() {
  const [address, setAddress] = useState('http://localhost:5173/')
  const [url, setUrl] = useState('')
  return (
    <div className="flex h-full min-h-[280px] flex-col gap-2">
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          const next = address.trim()
          if (next.startsWith('http://') || next.startsWith('https://')) setUrl(next)
        }}
      >
        <input
          value={address}
          aria-label="网址"
          onChange={(event) => setAddress(event.target.value)}
          className="h-8 min-w-0 flex-1 rounded-[6px] border border-line px-2 text-[13px] text-ink"
        />
        <button type="submit" className="h-8 shrink-0 rounded-[6px] bg-accent px-3 text-[13px] text-accent-ink">
          打开
        </button>
      </form>
      {url ? <iframe title="浏览器" src={url} className="min-h-0 w-full flex-1 rounded-[6px] border border-line" /> : <p className="text-[15px] leading-7">输入 http 或 https 地址后打开。</p>}
    </div>
  )
}

function TerminalPane({ post, workspace }: { post: Post | null; workspace: string | null }) {
  const [command, setCommand] = useState('')
  const [runs, setRuns] = useState<Run[]>([])
  const earlier = post ? post.turns.flatMap((turn) => turn.commands ?? []) : []

  async function run(line: string, confirm: boolean) {
    if (line === '' || !window.guai) return
    const result = await window.guai.runTerminal({ command: line, confirm })
    setRuns((items) => items.filter((entry) => !(entry.command === line && entry.pendingPhrase)))
    if (!result.ok && result.needsConfirm) {
      setRuns((items) => [...items, { id: crypto.randomUUID(), command: line, output: '', pendingPhrase: result.phrase }])
      return
    }
    if (!result.ok) {
      setRuns((items) => [...items, { id: crypto.randomUUID(), command: line, output: result.message }])
      return
    }
    setRuns((items) => [...items, { id: crypto.randomUUID(), command: line, output: result.output, exitCode: result.exitCode }])
    setCommand('')
  }

  return (
    <div className="flex flex-col gap-3">
      {earlier.map((item) => (
        <section key={item.proposalId}>
          <p className="truncate font-mono text-[13px]" title={item.command}>
            {item.command}
          </p>
          {item.output ? <pre className="mt-1 overflow-x-auto rounded-[6px] bg-[#243038] px-2 py-2 font-mono text-[13px] leading-6 text-[#d7e2e8]">{item.output}</pre> : null}
        </section>
      ))}
      {runs.map((item) => (
        <section key={item.id}>
          <p className="truncate font-mono text-[13px]">{item.command}</p>
          {typeof item.exitCode === 'number' ? <p className="text-[13px] text-muted">退出码 {item.exitCode}</p> : null}
          {item.pendingPhrase ? <p className="text-[13px] text-coral">这条命令里有 {item.pendingPhrase}</p> : null}
          {item.output ? <pre className="mt-1 overflow-x-auto rounded-[6px] bg-[#243038] px-2 py-2 font-mono text-[13px] leading-6 text-[#d7e2e8]">{item.output}</pre> : null}
          {item.pendingPhrase ? (
            <button type="button" onClick={() => void run(item.command, true)} className="mt-2 h-7 rounded-[4px] bg-accent px-3 text-[13px] text-accent-ink">
              仍要运行
            </button>
          ) : null}
        </section>
      ))}
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          void run(command.trim(), false)
        }}
      >
        <input
          value={command}
          aria-label="命令"
          disabled={!workspace}
          onChange={(event) => setCommand(event.target.value)}
          placeholder={workspace ? 'powershell' : '还没有文件夹'}
          className="h-8 min-w-0 flex-1 rounded-[6px] border border-line bg-transparent px-2 font-mono text-[13px] text-ink placeholder:text-muted"
        />
        <button type="submit" disabled={!workspace || command.trim() === ''} className="h-8 shrink-0 rounded-[6px] bg-accent px-3 text-[13px] text-accent-ink disabled:opacity-40">
          运行
        </button>
      </form>
    </div>
  )
}

function TasksPane({ post, workspace }: { post: Post | null; workspace: string | null }) {
  const storageKey = `guai-tasks:${workspace ?? 'none'}`
  const [items, setItems] = useState<{ id: string; text: string; done: boolean }[]>([])
  const [draft, setDraft] = useState('')
  useEffect(() => {
    try {
      const parsed = JSON.parse(localStorage.getItem(storageKey) ?? '[]') as unknown
      if (!Array.isArray(parsed)) {
        setItems([])
        return
      }
      setItems(
        parsed.flatMap((item) => {
          if (!item || typeof item !== 'object') return []
          const row = item as Record<string, unknown>
          if (typeof row.id !== 'string' || typeof row.text !== 'string') return []
          return [{ id: row.id, text: row.text, done: row.done === true }]
        })
      )
    } catch {
      setItems([])
    }
  }, [storageKey])

  function save(next: { id: string; text: string; done: boolean }[]) {
    setItems(next)
    localStorage.setItem(storageKey, JSON.stringify(next))
  }

  const pending = post
    ? [
        ...patchesOf(post)
          .filter((patch) => patch.status === 'pending')
          .map((patch) => `写入 ${baseName(patch.path)}`),
        ...post.turns.flatMap((turn) => turn.commands ?? []).filter((command) => command.status === 'pending' || command.status === 'confirm').map((command) => command.command)
      ]
    : []

  return (
    <div className="flex flex-col gap-3">
      {pending.map((text) => (
        <p key={text} className="text-[15px] leading-7">
          {text}
        </p>
      ))}
      <ul className="flex flex-col gap-2">
        {items.map((item) => (
          <li key={item.id}>
            <label className="flex items-start gap-2 text-[15px] leading-7">
              <input
                type="checkbox"
                checked={item.done}
                onChange={() => save(items.map((entry) => (entry.id === item.id ? { ...entry, done: !entry.done } : entry)))}
                className="mt-1.5"
              />
              <span className={item.done ? 'text-muted line-through' : ''}>{item.text}</span>
            </label>
          </li>
        ))}
      </ul>
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          const text = draft.trim()
          if (text === '') return
          save([...items, { id: crypto.randomUUID(), text, done: false }])
          setDraft('')
        }}
      >
        <input
          value={draft}
          aria-label="新任务"
          onChange={(event) => setDraft(event.target.value)}
          placeholder="新任务"
          className="h-8 min-w-0 flex-1 rounded-[6px] border border-line px-2 text-[15px] text-ink placeholder:text-muted"
        />
        <button type="submit" className="h-8 shrink-0 rounded-[6px] bg-accent px-3 text-[13px] text-accent-ink">
          添加
        </button>
      </form>
    </div>
  )
}

function AgentsPane() {
  return <p className="text-[15px] leading-7">这一轮没有子代理。当前只会有一个 guai 在这条对话里工作。</p>
}
