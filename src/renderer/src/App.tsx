import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { Article } from './components/Article'
import { CommandPalette, type PaletteAction } from './components/CommandPalette'
import { MenuBar } from './components/MenuBar'
import { SidePanel } from './components/SidePanel'
import { Sidebar, type NavId } from './components/Sidebar'
import { SettingsPage } from './components/SettingsPage'
import type { FilePatch, Post, Turn } from './sample'
import type { SettingId } from './settings/catalog'
import { addUsage, emptyUsage, formatUsage, type DiffResult, type KernelEvent, type SkillSummary, type UsageTotals } from '../../shared/kernel'
import { debugFixedText, debugOpenText, type PlanAction, type SessionMode } from '../../shared/mode'
import { applyUserText, planUserText } from '../../shared/session'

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
  const [runningIds, setRunningIds] = useState<string[]>([])
  const [composerMode, setComposerMode] = useState<SessionMode>('agent')
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [modeNote, setModeNote] = useState('')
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
  const [sidebarPref, setSidebarPref] = useState(() => readPaneWidth('guai-sidebar-width', 280, 200, 520))
  const [panelPref, setPanelPref] = useState(() => readPaneWidth('guai-panel-width', 380, 240, 720))
  const sidebarPrefRef = useRef(sidebarPref)
  const panelPrefRef = useRef(panelPref)
  sidebarPrefRef.current = sidebarPref
  panelPrefRef.current = panelPref
  const [paneWidth, setPaneWidth] = useState(() => fitPanes(sidebarPref, panelPref, true, true))
  const runningRef = useRef(new Set<string>())
  const modeRef = useRef<SessionMode>('agent')
  const openedIdRef = useRef<string | null>(null)
  const diffRoot = useRef<string | null>(null)
  modeRef.current = composerMode
  openedIdRef.current = openedId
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
    localStorage.setItem('guai-sidebar-width', String(sidebarPref))
  }, [sidebarPref])

  useEffect(() => {
    localStorage.setItem('guai-panel-width', String(panelPref))
  }, [panelPref])

  useEffect(() => {
    function fit() {
      setPaneWidth(fitPanes(sidebarPref, panelPref, sidebarOpen, !settingsOpen))
    }
    fit()
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  }, [sidebarPref, panelPref, sidebarOpen, settingsOpen])

  useEffect(() => {
    if (!openedId) {
      modeRef.current = 'agent'
      setComposerMode('agent')
      setModeNote('')
      return
    }
    const post = listRef.current.find((item) => item.id === openedId)
    if (!post?.mode) return
    modeRef.current = post.mode
    setComposerMode(post.mode)
    setModeNote('')
  }, [openedId])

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

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (!event.ctrlKey || event.altKey || event.metaKey || event.shiftKey || event.repeat) return
      if (event.key.toLowerCase() !== 'k') return
      event.preventDefault()
      setPaletteOpen((open) => !open)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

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

  function setRunning(postId: string, on: boolean) {
    const ids = runningRef.current
    if (on) ids.add(postId)
    else ids.delete(postId)
    setRunningIds([...ids])
  }

  function showTurnError(postId: string, turnId: string, message: string) {
    setList((items) =>
      items.map((post) =>
        post.id === postId
          ? {
              ...post,
              turns: post.turns.map((turn) => (turn.id === turnId && turn.text === '' ? { ...turn, text: message } : turn))
            }
          : post
      )
    )
  }

  function applyEvent(event: KernelEvent) {
    if (event.type === 'done') {
      setRunning(event.postId, false)
      return
    }
    if (event.type === 'mode') {
      setList((items) => items.map((post) => (post.id === event.postId ? { ...post, mode: event.mode } : post)))
      if (event.postId === openedIdRef.current) {
        modeRef.current = event.mode
        setComposerMode(event.mode)
        if (event.note) setModeNote(event.note)
      }
      return
    }
    if (event.type === 'plan') {
      setList((items) =>
        items.map((post) => (post.id === event.postId ? { ...post, plan: { planId: event.planId, text: event.text, action: null } } : post))
      )
      return
    }
    if (event.type === 'plan-resolved') {
      setList((items) =>
        items.map((post) =>
          post.id === event.postId && post.plan ? { ...post, plan: { ...post.plan, action: event.action } } : post
        )
      )
      return
    }
    if (event.type === 'debug') {
      setList((items) => items.map((post) => (post.id === event.postId ? { ...post, debugPhase: event.phase } : post)))
      return
    }
    if (event.type === 'tasks') {
      setList((items) =>
        items.map((post) => {
          if (post.id !== event.postId) return post
          const previous = new Map((post.tasks ?? []).map((task) => [task.id, task]))
          return {
            ...post,
            tasks: event.tasks.map((task) => ({ ...previous.get(task.id), ...task }))
          }
        })
      )
      return
    }
    if (event.type === 'task') {
      setList((items) =>
        items.map((post) => {
          if (post.id !== event.postId) return post
          const tasks = post.tasks ?? []
          const exists = tasks.some((task) => task.id === event.taskId)
          const next = {
            id: event.taskId,
            title: event.title,
            after: tasks.find((task) => task.id === event.taskId)?.after ?? [],
            status: event.status,
            worktree: event.worktree,
            branch: event.branch,
            stat: event.stat,
            detail: event.detail
          }
          return { ...post, tasks: exists ? tasks.map((task) => (task.id === event.taskId ? { ...task, ...next } : task)) : [...tasks, next] }
        })
      )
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
        const exists = post.turns.some((turn) => turn.id === event.turnId)
        const turns = exists ? post.turns : [...post.turns, { id: event.turnId, role: 'guai' as const, text: '' }]
        return {
          ...post,
          turns: turns.map((turn) => {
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
      setComposerMode('agent')
      setModeNote('')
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

  function openSettings(id: SettingId = 'api') {
    setSidebarOpen(true)
    setSettingsOpen(true)
    setSettingId(id)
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
        mode: modeRef.current,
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
    const fresh = opened === null
    const postId = fresh ? crypto.randomUUID() : opened.id
    const queued = runningRef.current.has(postId)
    if (!queued) {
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
    }
    const userTurnId = crypto.randomUUID()
    const turnId = crypto.randomUUID()
    const userTurn: Turn = { id: userTurnId, role: 'user', text }
    const reply: Turn = { id: turnId, role: 'guai', text: '' }
    appendExchange(postId, userTurn, reply, Date.now(), text, fresh)
    setDraft('')
    setModeNote('')
    if (!queued) setRunning(postId, true)
    const result = await bridge.send({ postId, turnId, userTurnId, text, mode: modeRef.current })
    if (!result.ok) {
      showTurnError(postId, turnId, result.message)
      if (!queued) setRunning(postId, false)
    }
  }

  async function chooseMode(next: SessionMode) {
    modeRef.current = next
    setComposerMode(next)
    setModeNote('')
    if (!opened) return
    setList((items) => items.map((post) => (post.id === opened.id ? { ...post, mode: next } : post)))
    const result = await window.guai?.setMode({ postId: opened.id, mode: next })
    if (result?.ok && result.message) setModeNote(result.message)
  }

  async function planAct(action: PlanAction, text: string) {
    if (!opened || !window.guai) return
    const postId = opened.id
    const userTurnId = crypto.randomUUID()
    const turnId = crypto.randomUUID()
    const line = planUserText(action, text)
    appendExchange(postId, { id: userTurnId, role: 'user', text: line }, { id: turnId, role: 'guai', text: '' }, Date.now(), line, false)
    setRunning(postId, true)
    const result = await window.guai.act({ action, postId, text, turnId, userTurnId })
    if (!result.ok) {
      showTurnError(postId, turnId, result.message)
      setRunning(postId, false)
    }
  }

  async function debugAct(action: 'fixed' | 'open') {
    if (!opened || !window.guai) return
    const postId = opened.id
    const userTurnId = crypto.randomUUID()
    const turnId = crypto.randomUUID()
    const line = action === 'fixed' ? debugFixedText : debugOpenText
    appendExchange(postId, { id: userTurnId, role: 'user', text: line }, { id: turnId, role: 'guai', text: '' }, Date.now(), line, false)
    setRunning(postId, true)
    const result = await window.guai.act({
      action: action === 'fixed' ? 'debug-fixed' : 'debug-open',
      postId,
      turnId,
      userTurnId
    })
    if (!result.ok) {
      showTurnError(postId, turnId, result.message)
      setRunning(postId, false)
    }
  }

  async function taskAct(action: 'apply' | 'discard', taskId: string) {
    if (!opened || !window.guai) return
    const postId = opened.id
    if (action === 'discard') {
      const result = await window.guai.act({ action: 'discard-task', postId, taskId })
      if (!result.ok) setModeNote(result.message)
      return
    }
    const title = opened.tasks?.find((task) => task.id === taskId)?.title ?? taskId
    const userTurnId = crypto.randomUUID()
    const turnId = crypto.randomUUID()
    const line = applyUserText(title)
    appendExchange(postId, { id: userTurnId, role: 'user', text: line }, { id: turnId, role: 'guai', text: '' }, Date.now(), line, false)
    setRunning(postId, true)
    const result = await window.guai.act({ action: 'apply-task', postId, taskId, turnId, userTurnId })
    if (!result.ok) {
      showTurnError(postId, turnId, result.message)
      setRunning(postId, false)
    }
  }

  function stop() {
    void window.guai?.stop(opened?.id)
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
      <div className={`flex min-h-0 flex-1 ${settingsOpen ? 'settings-stack max-[760px]:flex-col' : ''}`}>
        {sidebarOpen ? <Sidebar
          width={paneWidth.sidebar}
          fluid={settingsOpen}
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
          onOpenActions={() => setPaletteOpen(true)}
        /> : null}
        {sidebarOpen ? (
          <PaneSplit
            label="调整侧栏宽度"
            value={paneWidth.sidebar}
            min={200}
            max={520}
            onChange={setSidebarPref}
            onReset={() => setSidebarPref(280)}
          />
        ) : null}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="flex min-h-0 flex-1">
          {settingsOpen ? (
            <SettingsPage
              settingId={settingId}
              onOpenApi={() => setSettingId('api')}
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
                busy={opened ? runningIds.includes(opened.id) : false}
                focusToken={composerFocus}
                model={model}
                onModel={(name) => void chooseModel(name)}
                onPickFile={pickFile}
                onDecide={(proposalId, accept) => void decide(proposalId, accept)}
                gate={composerGate()}
                mode={opened?.mode ?? composerMode}
                onMode={(next) => void chooseMode(next)}
                modeNote={modeNote}
                onPlan={(action, text) => void planAct(action, text)}
                onDebug={(action) => void debugAct(action)}
                onTask={(action, taskId) => void taskAct(action, taskId)}
              />
            ) : (
              <div className="min-h-0 min-w-0 flex-1" />
            )
          ) : (
            <SkillsPage onOpen={() => openSettings('skills')} />
          )}
          {settingsOpen ? null : (
            <PaneSplit
              label="调整右栏宽度"
              value={paneWidth.panel}
              min={240}
              max={720}
              invert
              onChange={setPanelPref}
              onReset={() => setPanelPref(380)}
            />
          )}
          {settingsOpen ? null : <SidePanel post={opened} changes={changes} workspace={workspace} width={paneWidth.panel} />}
          </div>
        </div>
      </div>
      <CommandPalette open={paletteOpen} actions={paletteActions()} onClose={() => setPaletteOpen(false)} />
    </div>
  )

  function focusSearch() {
    setSidebarOpen(true)
    setSettingsOpen(false)
    setNav('home')
    window.setTimeout(() => {
      searchRef.current?.focus()
      searchRef.current?.select()
    }, 0)
  }

  function paletteActions(): PaletteAction[] {
    return [
      { id: 'search', label: '搜索会话', hint: 'Ctrl F', run: focusSearch },
      { id: 'new', label: '新对话', hint: 'Ctrl N', run: () => navigate('new') },
      { id: 'folder', label: '打开文件夹', hint: 'Ctrl O', run: () => void chooseWorkspace() },
      { id: 'settings', label: '设置', hint: 'Ctrl ,', run: () => openSettings() },
      { id: 'skills', label: '技能', hint: '', run: () => navigate('skills') },
      { id: 'agent', label: '现有', hint: '改文件或跑命令', run: () => void chooseMode('agent') },
      { id: 'ask', label: '询问', hint: '只回答', run: () => void chooseMode('ask') },
      { id: 'plan', label: '计划', hint: '这一轮只写做法', run: () => void chooseMode('plan') },
      { id: 'debug', label: '调试', hint: '先找原因', run: () => void chooseMode('debug') }
    ]
  }
}

function SkillsPage({ onOpen }: { onOpen: () => void }) {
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
        <>
          <p className="mt-3 max-w-[65ch] text-[15px] leading-[1.85]">还没有技能。工作区或技能目录里的 SKILL.md 会列在这里。</p>
          <button type="button" onClick={onOpen} className="press mt-5 h-8 rounded-[4px] bg-accent px-4 text-[13px] text-accent-ink">
            设置技能目录
          </button>
        </>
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

function readPaneWidth(key: string, initial: number, min: number, max: number): number {
  const saved = Number(localStorage.getItem(key))
  if (!Number.isFinite(saved)) return initial
  return clampPane(saved, min, max)
}

function clampPane(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function fitPanes(sidebarPref: number, panelPref: number, showSidebar: boolean, showPanel: boolean): { sidebar: number; panel: number } {
  const centerMin = 320
  const splitter = 6
  let sidebar = showSidebar ? clampPane(sidebarPref, 200, 520) : 0
  let panel = showPanel ? clampPane(panelPref, 240, 720) : 0
  const chrome = (showSidebar ? splitter : 0) + (showPanel ? splitter : 0)
  let overflow = sidebar + panel + chrome + centerMin - window.innerWidth
  if (overflow > 0 && panel > 0) {
    const cut = Math.min(overflow, Math.max(0, panel - 240))
    panel -= cut
    overflow -= cut
  }
  if (overflow > 0 && sidebar > 0) sidebar = Math.max(160, sidebar - overflow)
  return { sidebar, panel }
}

function PaneSplit({
  label,
  value,
  min,
  max,
  invert,
  onChange,
  onReset
}: {
  label: string
  value: number
  min: number
  max: number
  invert?: boolean
  onChange: (next: number) => void
  onReset: () => void
}) {
  const [active, setActive] = useState(false)

  function drag(event: ReactPointerEvent<HTMLDivElement>) {
    event.preventDefault()
    const startX = event.clientX
    const start = value
    document.body.classList.add('pane-resizing')
    setActive(true)
    const move = (ev: PointerEvent) => {
      const delta = ev.clientX - startX
      onChange(clampPane(start + (invert ? -delta : delta), min, max))
    }
    const up = () => {
      document.body.classList.remove('pane-resizing')
      setActive(false)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={Math.round(value)}
      tabIndex={0}
      data-active={active ? 'true' : 'false'}
      className="pane-split"
      onPointerDown={drag}
      onDoubleClick={onReset}
      onKeyDown={(event) => {
        const step = event.shiftKey ? 32 : 16
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
        event.preventDefault()
        const delta = event.key === 'ArrowRight' ? step : -step
        onChange(clampPane(value + (invert ? -delta : delta), min, max))
      }}
    />
  )
}
