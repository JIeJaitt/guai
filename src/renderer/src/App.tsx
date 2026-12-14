import { useEffect, useRef, useState } from 'react'
import { Article } from './components/Article'
import { MenuBar } from './components/MenuBar'
import { SidePanel } from './components/SidePanel'
import { Sidebar, type NavId } from './components/Sidebar'
import { SettingsPage } from './components/SettingsPage'
import type { FilePatch, Post, Turn } from './sample'
import type { SettingId } from './settings/catalog'
import { addUsage, emptyUsage, formatUsage, type DiffResult, type KernelEvent, type SkillSummary, type UsageTotals } from '../../shared/kernel'

type Place = { nav: NavId; openedId: string | null; settingsOpen: boolean }

function samePlace(a: Place, b: Place) {
  return a.nav === b.nav && a.openedId === b.openedId && a.settingsOpen === b.settingsOpen
}

export default function App() {
  const [nav, setNav] = useState<NavId>('home')
  const [list, setList] = useState<Post[]>([])
  const [openedId, setOpenedId] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [query, setQuery] = useState('')
  const [composerFocus, setComposerFocus] = useState(0)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [settingId, setSettingId] = useState<SettingId>('api')
  const [workspace, setWorkspace] = useState<string | null>(null)
  const [workspaceHint, setWorkspaceHint] = useState('')
  const [hasKey, setHasKey] = useState(false)
  const [model, setModel] = useState('deepseek-chat')
  const [baseUrl, setBaseUrl] = useState('https://api.deepseek.com')
  const [busy, setBusy] = useState(false)
  const [historyReady, setHistoryReady] = useState(false)
  const [usageByPost, setUsageByPost] = useState<Record<string, UsageTotals>>({})
  const [changes, setChanges] = useState<DiffResult | null>(null)
  const listRef = useRef(list)
  const workspaceRef = useRef(workspace)
  const searchRef = useRef<HTMLInputElement>(null)
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const stackRef = useRef<Place[]>([{ nav: 'home', openedId: null, settingsOpen: false }])
  const indexRef = useRef(0)
  const [historyIndex, setHistoryIndex] = useState(0)
  const [historyLength, setHistoryLength] = useState(1)
  const historyReadyRef = useRef(false)
  const loadGeneration = useRef(0)
  const busyRef = useRef(false)
  const activePostId = useRef<string | null>(null)
  const diffRoot = useRef<string | null>(null)
  listRef.current = list
  workspaceRef.current = workspace
  historyReadyRef.current = historyReady
  diffRoot.current = workspace

  const visible = list.filter((post) => postMatches(post, query))
  const opened = list.find((post) => post.id === openedId) ?? null

  useEffect(() => {
    const bridge = window.guai
    if (!bridge) return
    const stop = bridge.onEvent(applyEvent)
    void loadHistory()
    const flush = () => {
      const folder = workspaceRef.current
      if (!historyReadyRef.current || !folder) return
      void bridge.saveHistory({ workspace: folder, posts: listRef.current })
    }
    window.addEventListener('beforeunload', flush)
    return () => {
      stop()
      window.removeEventListener('beforeunload', flush)
    }
  }, [])

  useEffect(() => {
    if (!historyReady || !workspace) return
    const handle = window.setTimeout(() => {
      void window.guai?.saveHistory({ workspace, posts: list })
    }, 400)
    return () => window.clearTimeout(handle)
  }, [historyReady, workspace, list])

  useEffect(() => {
    const place = { nav, openedId, settingsOpen }
    const current = stackRef.current[indexRef.current]
    if (current && samePlace(current, place)) return
    const next = [...stackRef.current.slice(0, indexRef.current + 1), place].slice(-40)
    stackRef.current = next
    indexRef.current = next.length - 1
    setHistoryIndex(indexRef.current)
    setHistoryLength(next.length)
  }, [nav, openedId, settingsOpen])

  function goHistory(delta: -1 | 1) {
    const place = stackRef.current[indexRef.current + delta]
    if (!place) return
    indexRef.current += delta
    setHistoryIndex(indexRef.current)
    setNav(place.nav)
    setOpenedId(place.openedId)
    setDraft('')
    setSettingsOpen(place.settingsOpen)
  }

  useEffect(() => {
    const bridge = window.guai
    if (!workspace || !bridge) {
      setChanges(null)
      return
    }
    void bridge.diff(workspace).then(setChanges)
  }, [workspace])

  async function loadHistory() {
    const bridge = window.guai
    if (!bridge) return
    const generation = loadGeneration.current + 1
    loadGeneration.current = generation
    try {
      const state = await bridge.getState()
      if (generation !== loadGeneration.current) return
      setWorkspace(state.workspace)
      setHasKey(state.hasKey)
      setModel(state.model)
      setBaseUrl(state.baseUrl)
      const snapshot = await bridge.sessions()
      if (generation !== loadGeneration.current) return
      setList(snapshot.posts)
      setUsageByPost(snapshot.usage)
    } finally {
      if (generation === loadGeneration.current) setHistoryReady(true)
    }
  }

  function refreshDiff() {
    const root = diffRoot.current
    const bridge = window.guai
    if (!root || !bridge) {
      setChanges(null)
      return
    }
    void bridge.diff(root).then(setChanges)
  }

  function applyEvent(event: KernelEvent) {
    if (event.type === 'done') {
      busyRef.current = false
      activePostId.current = null
      setBusy(false)
      return
    }
    if (event.type === 'usage') {
      setUsageByPost((current) => {
        const prev = current[event.postId] ?? emptyUsage
        return {
          ...current,
          [event.postId]: addUsage(prev, {
            promptTokens: event.promptTokens,
            completionTokens: event.completionTokens,
            chars: event.chars,
            estimated: event.estimated
          })
        }
      })
      return
    }
    if (event.type === 'summary') {
      setList((items) =>
        items.map((post) => {
          if (post.id !== event.postId) return post
          const keep = new Set(event.keepTurnIds)
          const kept = post.turns.filter((turn) => keep.has(turn.id))
          const summary: Turn = { id: event.summaryId, role: 'guai', text: event.text }
          return { ...post, turns: [summary, ...kept] }
        })
      )
      return
    }
    if (event.type === 'command-confirm') {
      setList((items) =>
        items.map((post) => ({
          ...post,
          turns: post.turns.map((turn) => ({
            ...turn,
            commands: turn.commands?.map((command) =>
              command.proposalId === event.proposalId ? { ...command, status: 'confirm' as const, phrase: event.phrase } : command
            )
          }))
        }))
      )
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
      if (event.status === 'applied') refreshDiff()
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
      if (event.status === 'ran') refreshDiff()
      return
    }
    setList((items) =>
      items.map((post) => {
        if (!('postId' in event) || !('turnId' in event) || post.id !== event.postId) return post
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
                    phrase: event.phrase,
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

  function openPost(id: string) {
    setNav('home')
    setOpenedId(id)
    setDraft('')
    setSettingsOpen(false)
  }

  function navigate(id: NavId) {
    setNav(id)
    setOpenedId(null)
    setDraft('')
    setSettingsOpen(false)
    if (id === 'new') {
      setQuery('')
      setComposerFocus((value) => value + 1)
    }
  }

  function composerGate(): { label: string; action: string; onAction: () => void } | null {
    if (!workspace) {
      return {
        label: '先选一个文件夹。读文件和改文件都会落在那里。',
        action: '选择文件夹',
        onAction: () => void chooseWorkspace()
      }
    }
    if (!hasKey) {
      return {
        label: '先保存密钥。密钥只留在这台电脑上。',
        action: '保存密钥',
        onAction: openSettings
      }
    }
    return null
  }

  function openSettings() {
    setSidebarOpen(true)
    setSettingsOpen(true)
    setSettingId('api')
    setOpenedId(null)
  }

  async function chooseWorkspace(): Promise<string | void> {
    const bridge = window.guai
    if (!bridge) return
    if (workspace) await bridge.saveHistory({ workspace, posts: listRef.current })
    const result = await bridge.chooseWorkspace()
    if (result.message) {
      setWorkspaceHint(result.message)
      return result.message
    }
    if (result.path) {
      setWorkspaceHint('')
      setOpenedId(null)
      setNav('home')
      await loadHistory()
    }
  }

  async function chooseModel(next: string) {
    const name = next.trim()
    if (name === '' || name === model) return
    const bridge = window.guai
    if (!bridge) {
      setModel(name)
      return
    }
    const result = await bridge.saveApi({ baseUrl, model: name })
    if (!result.ok) return
    setModel(result.state.model)
    setBaseUrl(result.state.baseUrl)
  }

  async function pickFile(): Promise<string | null> {
    const result = await window.guai?.pickFile()
    return result?.path ?? null
  }

  function appendExchange(postId: string, userTurn: Turn, reply: Turn, createdAt: number, text: string, fresh: boolean) {
    if (fresh) {
      const post: Post = {
        id: postId,
        title: text.slice(0, 18),
        excerpt: text,
        date: '刚刚',
        createdAt,
        turns: [userTurn, reply]
      }
      setList((items) => [post, ...items])
      setOpenedId(postId)
      return
    }
    setList((items) => {
      const next = items.map((post) => (post.id === postId ? { ...post, turns: [...post.turns, userTurn, reply] } : post))
      const current = next.find((post) => post.id === postId)
      return current ? [current, ...next.filter((post) => post.id !== postId)] : next
    })
    setOpenedId(postId)
  }

  async function send() {
    const text = draft.trim()
    if (text === '') return
    const bridge = window.guai
    if (!bridge) return
    const userTurnId = crypto.randomUUID()
    const turnId = crypto.randomUUID()
    const userTurn: Turn = { id: userTurnId, role: 'user', text }
    const reply: Turn = { id: turnId, role: 'guai', text: '' }

    if (busyRef.current && activePostId.current) {
      const postId = activePostId.current
      appendExchange(postId, userTurn, reply, Date.now(), text, false)
      setDraft('')
      const result = await bridge.send({ postId, turnId, userTurnId, text })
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
      }
      return
    }
    if (busyRef.current) return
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

    const fresh = opened === null
    const postId = fresh ? crypto.randomUUID() : opened.id
    appendExchange(postId, userTurn, reply, Date.now(), text, fresh)
    setDraft('')
    activePostId.current = postId
    busyRef.current = true
    setBusy(true)
    const result = await bridge.send({ postId, turnId, userTurnId, text })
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
      busyRef.current = false
      activePostId.current = null
      setBusy(false)
    }
  }

  function stop() {
    void window.guai?.stop()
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
  const paneTitle = settingsOpen ? '设置' : nav === 'workspace' && !opened ? '工作区' : !browsing ? '技能' : (opened?.title ?? '新对话')
  const usageText = opened ? formatUsage(usageByPost[opened.id] ?? emptyUsage) : ''

  return (
    <div className="relative flex h-full flex-col bg-sky text-ink">
      <MenuBar
        title={paneTitle}
        detail={usageText}
        sidebarOpen={sidebarOpen}
        canBack={historyIndex > 0}
        canForward={historyIndex < historyLength - 1}
        onToggleSidebar={() => setSidebarOpen((open) => !open)}
        onBack={() => goHistory(-1)}
        onForward={() => goHistory(1)}
        onNew={() => navigate('new')}
        onOpenFolder={chooseWorkspace}
        onOpenSettings={openSettings}
        onFocusSearch={() => {
          setSidebarOpen(true)
          setSettingsOpen(false)
          window.setTimeout(() => {
            searchRef.current?.focus()
            searchRef.current?.select()
          }, 0)
        }}
        onNavigate={navigate}
      />
      <div className={`flex min-h-0 flex-1 ${settingsOpen ? 'max-[760px]:flex-col' : ''}`}>
        {sidebarOpen ? <Sidebar
          current={nav}
          settingsOpen={settingsOpen}
          settingId={settingId}
          posts={visible}
          openedId={openedId}
          workspace={workspace}
          hasKey={hasKey}
          query={query}
          searchRef={searchRef}
          onQuery={(value) => {
            setQuery(value)
            if (value.trim() !== '') setSettingsOpen(false)
          }}
          onNavigate={navigate}
          onOpen={openPost}
          onNew={() => navigate('new')}
          onOpenSettings={openSettings}
          onCloseSettings={() => setSettingsOpen(false)}
          onSelectSetting={setSettingId}
        /> : null}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="flex min-h-0 flex-1">
          {settingsOpen ? (
            <SettingsPage
              settingId={settingId}
              onApiSaved={(state) => {
                setHasKey(state.hasKey)
                setModel(state.model)
                setBaseUrl(state.baseUrl)
              }}
            />
          ) : nav === 'workspace' && !opened ? (
            <WorkspacePage path={workspace} hint={workspaceHint} onChoose={() => void chooseWorkspace()} />
          ) : browsing ? (
            historyReady || !window.guai ? (
              <Article
                opened={opened}
                draft={draft}
                onDraft={setDraft}
                onSend={() => void send()}
                onStop={stop}
                busy={busy}
                focusToken={composerFocus}
                model={model}
                onModel={(name) => void chooseModel(name)}
                onPickFile={pickFile}
                onDecide={(proposalId, accept) => void decide(proposalId, accept)}
                gate={composerGate()}
              />
            ) : (
              <div className="min-h-0 min-w-0 flex-1" />
            )
          ) : (
            <SkillsPage />
          )}
          {settingsOpen || !workspace ? null : <SidePanel post={opened} changes={changes} workspace={workspace} />}
          </div>
        </div>
      </div>
    </div>
  )
}

function SkillsPage() {
  const [skills, setSkills] = useState<SkillSummary[] | null>(null)
  useEffect(() => {
    const bridge = window.guai
    if (!bridge) return
    void bridge.skills().then(setSkills)
  }, [])
  return (
    <div className="min-h-0 min-w-0 flex-1 overflow-y-auto px-7 pt-6">
      <h1 className="text-[22px] font-bold">技能</h1>
      {skills && skills.length > 0 ? (
        <ul className="mt-4 max-w-[640px] divide-y divide-line border-y border-line">
          {skills.map((skill) => (
            <li key={`${skill.source}-${skill.name}`} className="py-3">
              <div className="text-[15px] font-bold">{skill.name}</div>
              <p className="mt-1 text-[15px] leading-[1.85]">{skill.description || '没有说明。'}</p>
              <div className="mt-1 text-[13px] text-muted">{skill.source}</div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 max-w-[65ch] text-[15px] leading-[1.85]">还没有技能。工作区或技能目录里的 SKILL.md 会列在这里。</p>
      )}
    </div>
  )
}

function postMatches(post: Post, raw: string): boolean {
  const query = raw.trim().toLowerCase()
  if (query === '') return true
  const parts = [post.title, post.excerpt]
  for (const turn of post.turns) {
    parts.push(turn.text)
    for (const tool of turn.tools ?? []) parts.push(tool.name, tool.detail, tool.body)
    for (const patch of turn.patches ?? (turn.patch ? [turn.patch] : [])) {
      parts.push(patch.path)
      for (const line of patch.lines) parts.push(line.text)
    }
    for (const command of turn.commands ?? []) parts.push(command.command, command.output ?? '')
  }
  return parts.join('\n').toLowerCase().includes(query)
}

function WorkspacePage({ path, hint, onChoose }: { path: string | null; hint: string; onChoose: () => void }) {
  return (
    <div className="min-h-0 min-w-0 flex-1 overflow-y-auto px-7 pt-6">
      <h1 className="text-[22px] font-bold">工作区</h1>
      <p className="mt-3 max-w-[65ch] text-[15px] leading-[1.85]">
        {path
          ? '读文件和改文件都落在这个文件夹里。批准不是沙箱：你点了运行的命令，能做你在这台电脑上能做的事。'
          : '还没有文件夹。选一个之后，读文件和改文件都落在那里。'}
      </p>
      {path ? <p className="mt-2 font-mono text-[13px] break-all text-muted">{path}</p> : null}
      {hint ? <p className="mt-2 max-w-[65ch] text-[15px] leading-[1.85] text-muted">{hint}</p> : null}
      <button type="button" onClick={onChoose} className="press mt-5 h-8 rounded-[4px] bg-accent px-4 text-[13px] text-accent-ink">
        选择文件夹
      </button>
    </div>
  )
}
