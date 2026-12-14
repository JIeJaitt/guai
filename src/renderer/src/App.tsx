import { ChevronDown, Clock } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Article } from './components/Article'
import { Heatmap } from './components/Heatmap'
import { Logo } from './components/Logo'
import { Rail } from './components/Rail'
import { Sidebar, type NavId } from './components/Sidebar'
import { SettingsPage } from './components/SettingsPage'
import { posts as seedPosts, type FilePatch, type Post, type Turn } from './sample'
import type { SettingId } from './settings/catalog'
import type { KernelEvent } from '../../shared/kernel'

const seedIds = new Set(seedPosts.map((post) => post.id))

export default function App() {
  const [nav, setNav] = useState<NavId>('home')
  const [list, setList] = useState<Post[]>(seedPosts)
  const [openedId, setOpenedId] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [query, setQuery] = useState('')
  const [calendarOpen, setCalendarOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [settingId, setSettingId] = useState<SettingId>('api')
  const [workspace, setWorkspace] = useState<string | null>(null)
  const [workspaceHint, setWorkspaceHint] = useState('')
  const [hasKey, setHasKey] = useState(false)
  const [model, setModel] = useState('deepseek-chat')
  const [busy, setBusy] = useState(false)

  const visible = list.filter((post) => post.title.includes(query.trim()) || post.excerpt.includes(query.trim()))
  const opened = list.find((post) => post.id === openedId) ?? null

  useEffect(() => {
    const bridge = window.guai
    if (!bridge) return
    void bridge.getState().then((state) => {
      setWorkspace(state.workspace)
      setHasKey(state.hasKey)
      setModel(state.model)
    })
    return bridge.onEvent(applyEvent)
  }, [])

  function applyEvent(event: KernelEvent) {
    if (event.type === 'done') {
      setBusy(false)
      return
    }
    if (event.type === 'proposal-resolved') {
      setList((items) =>
        items.map((post) => ({
          ...post,
          turns: post.turns.map((turn) => ({
            ...turn,
            patch:
              turn.patch?.proposalId === event.proposalId && turn.patch ? { ...turn.patch, status: event.status } : turn.patch,
            patches: turn.patches?.map((patch) =>
              patch.proposalId === event.proposalId ? { ...patch, status: event.status } : patch
            )
          }))
        }))
      )
      return
    }
    if (event.type === 'command-resolved') {
      setList((items) =>
        items.map((post) => ({
          ...post,
          turns: post.turns.map((turn) => ({
            ...turn,
            commands: turn.commands?.map((command) =>
              command.proposalId === event.proposalId
                ? { ...command, status: event.status, output: event.output, exitCode: event.exitCode }
                : command
            )
          }))
        }))
      )
      return
    }
    setList((items) =>
      items.map((post) => {
        if (!('postId' in event) || post.id !== event.postId) return post
        return {
          ...post,
          turns: post.turns.map((turn) => {
            if (turn.id !== event.turnId) return turn
            if (event.type === 'delta') return { ...turn, text: turn.text + event.text }
            if (event.type === 'tool') {
              return { ...turn, tools: [...(turn.tools ?? []), { name: event.name, detail: event.detail, body: event.body }] }
            }
            if (event.type === 'proposal') {
              const patch: FilePatch = {
                path: event.path,
                lines: event.lines,
                proposalId: event.proposalId,
                status: 'pending'
              }
              return { ...turn, patches: [...(turn.patches ?? []), patch] }
            }
            if (event.type === 'command') {
              return {
                ...turn,
                commands: [
                  ...(turn.commands ?? []),
                  {
                    proposalId: event.proposalId,
                    command: event.command,
                    sensitive: event.sensitive,
                    status: 'pending' as const
                  }
                ]
              }
            }
            if (event.type === 'error') return { ...turn, text: turn.text ? `${turn.text}\n${event.message}` : event.message }
            return turn
          })
        }
      })
    )
  }

  function navigate(id: NavId) {
    setNav(id)
    setOpenedId(null)
    setDraft('')
    setCalendarOpen(false)
    setSettingsOpen(false)
  }

  function openSettings() {
    setSettingsOpen(true)
    setSettingId('api')
    setOpenedId(null)
    setCalendarOpen(false)
  }

  async function chooseWorkspace() {
    const bridge = window.guai
    if (!bridge) return
    const result = await bridge.chooseWorkspace()
    if (result.message) setWorkspaceHint(result.message)
    if (result.path) {
      setWorkspace(result.path)
      setWorkspaceHint('')
    }
  }

  async function send() {
    const text = draft.trim()
    if (text === '' || busy) return
    const bridge = window.guai
    if (!bridge) return
    if (!workspace) {
      setNav('workspace')
      setWorkspaceHint('先选一个文件夹。读文件和改文件都会落在那里。')
      setOpenedId(null)
      return
    }
    if (!hasKey) {
      openSettings()
      return
    }

    const userTurn: Turn = { id: crypto.randomUUID(), role: 'user', text }
    const turnId = crypto.randomUUID()
    const reply: Turn = { id: turnId, role: 'guai', text: '' }
    const fresh = !opened || seedIds.has(opened.id)
    const postId = fresh ? crypto.randomUUID() : opened.id
    if (fresh) {
      const post: Post = {
        id: postId,
        title: text.slice(0, 18),
        excerpt: text,
        date: '刚刚',
        comments: '1 条',
        views: '1',
        turns: [userTurn, reply]
      }
      setList((items) => [post, ...items])
      setOpenedId(postId)
    } else {
      setList((items) => items.map((post) => (post.id === postId ? { ...post, turns: [...post.turns, userTurn, reply] } : post)))
    }
    setDraft('')
    setBusy(true)
    const result = await bridge.send({ postId, turnId, text })
    if (!result.ok) {
      setList((items) =>
        items.map((post) =>
          post.id === postId
            ? {
                ...post,
                turns: post.turns.map((turn) => (turn.id === turnId && turn.text === '' ? { ...turn, text: result.message } : turn))
              }
            : post
        )
      )
      setBusy(false)
    }
  }

  async function decide(proposalId: string, accept: boolean) {
    const result = await window.guai?.decide({ proposalId, accept })
    if (result && !result.ok) {
      setList((items) =>
        items.map((post) => ({
          ...post,
          turns: post.turns.map((turn) =>
            turn.patch?.proposalId === proposalId && turn.patch?.status === 'pending'
              ? { ...turn, text: turn.text ? `${turn.text}\n${result.message}` : result.message }
              : turn
          )
        }))
      )
    }
  }

  const browsing = nav === 'home' || nav === 'new'

  return (
    <div className="relative flex h-full flex-col bg-sky text-ink">
      <header className="window-drag flex h-[50px] shrink-0">
        <div className="flex h-full w-[220px] shrink-0 items-center gap-2 bg-aside px-6 text-[18px] tracking-wide">
          <Logo className="h-7 w-7" />
          guai
        </div>
        <div className="flex min-w-0 flex-1 items-center gap-3 px-7">
          <button
            type="button"
            aria-label="动态日历"
            aria-expanded={calendarOpen}
            onClick={() => setCalendarOpen((open) => !open)}
            className="flex h-8 items-center gap-0.5 rounded-full bg-[#f4f7f8] px-2 text-[#6d7c84]"
          >
            <Clock size={15} strokeWidth={1.7} />
            <ChevronDown size={14} strokeWidth={1.7} className={calendarOpen ? 'rotate-180' : ''} />
          </button>
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索"
            className="h-[32px] w-[220px] rounded-full border border-white/80 bg-[#f4f7f8] px-4 text-[13px] outline-none placeholder:text-[#b0b0b0]"
          />
        </div>
        <div className="flex w-[240px] shrink-0 items-center justify-end truncate pr-4 text-[13px] text-[#8a8a8a]">
          {model} · {workspace ? '文件夹已选' : '未选文件夹'}
        </div>
        <div className="w-[138px] shrink-0" />
      </header>
      {calendarOpen ? (
        <>
          <button type="button" aria-label="关闭动态日历" className="absolute top-[50px] right-0 bottom-0 left-0 z-10 cursor-default" onClick={() => setCalendarOpen(false)} />
          <div className="absolute top-[58px] left-[248px] z-20 rounded-[8px] bg-card px-5 py-4 shadow-[0_8px_24px_rgba(0,0,0,0.08)]">
            <Heatmap />
          </div>
        </>
      ) : null}
      <div className="flex min-h-0 flex-1">
        <Sidebar
          current={opened ? 'home' : nav}
          settingsOpen={settingsOpen}
          settingId={settingId}
          onNavigate={navigate}
          onOpenSettings={openSettings}
          onCloseSettings={() => setSettingsOpen(false)}
          onSelectSetting={setSettingId}
        />
        <div className="flex min-h-0 min-w-0 flex-1 overflow-y-auto">
          {settingsOpen ? (
            <SettingsPage
              settingId={settingId}
              onApiSaved={(state) => {
                setHasKey(state.hasKey)
                setModel(state.model)
              }}
            />
          ) : nav === 'workspace' && !opened ? (
            <WorkspacePage path={workspace} hint={workspaceHint} onChoose={() => void chooseWorkspace()} />
          ) : browsing ? (
            <Article
              posts={visible}
              opened={opened}
              onOpen={setOpenedId}
              draft={draft}
              onDraft={setDraft}
              onSend={() => void send()}
              busy={busy}
              onDecide={(proposalId, accept) => void decide(proposalId, accept)}
            />
          ) : (
            <div className="min-w-0 flex-1 px-7 pt-6">
              <h1 className="text-[22px] font-bold">技能</h1>
              <article className="mt-4 rounded-[6px] bg-card px-5 py-4 text-[15px] leading-[1.85] shadow-[0_1px_3px_rgba(0,0,0,0.05)]">
                还没有技能。仓库里的 SKILL.md 之后会列在这里。
              </article>
            </div>
          )}
          {settingsOpen ? null : <Rail />}
        </div>
      </div>
    </div>
  )
}

function WorkspacePage({ path, hint, onChoose }: { path: string | null; hint: string; onChoose: () => void }) {
  return (
    <div className="min-w-0 flex-1 px-7 pt-6">
      <h1 className="text-[22px] font-bold">工作区</h1>
      <article className="mt-4 rounded-[6px] bg-card px-5 py-4 text-[15px] leading-[1.85] shadow-[0_1px_3px_rgba(0,0,0,0.05)]">
        <p>{path ? '读文件和改文件都落在这个文件夹里。' : '还没有文件夹。选一个之后，读文件和改文件都落在那里。'}</p>
        {path ? <p className="mt-2 font-mono text-[13px] break-all text-[#5d7680]">{path}</p> : null}
        {hint ? <p className="mt-2 text-[14px] text-[#8a8a8a]">{hint}</p> : null}
        <button type="button" onClick={onChoose} className="mt-4 h-8 rounded-[4px] bg-[#6aa8c2] px-4 text-[13px] text-white">
          选择文件夹
        </button>
      </article>
    </div>
  )
}
