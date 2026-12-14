import { ArrowLeft, CircleHelp, FolderClosed, Plus, Search, Settings, Sparkles } from 'lucide-react'
import { useEffect, useState, type RefObject } from 'react'
import type { Post } from '../sample'
import { settings, type SettingId } from '../settings/catalog'

const readySettingIds: SettingId[] = ['general', 'api', 'skills', 'agents', 'sensitive']

// The profile picture stays out until it is a real setting.
// import avatar from '../assets/avatar.png'

export type NavId = 'home' | 'new' | 'workspace' | 'skills'

const items: { id: NavId; label: string; icon: typeof FolderClosed }[] = [
  { id: 'skills', label: '技能', icon: Sparkles }
]

type Props = {
  current: NavId
  settingsOpen: boolean
  settingId: SettingId
  posts: Post[]
  openedId: string | null
  workspace: string | null
  hasKey: boolean
  query: string
  searchRef: RefObject<HTMLInputElement | null>
  onQuery: (value: string) => void
  onNavigate: (id: NavId) => void
  onOpen: (id: string) => void
  onNew: () => void
  onOpenSettings: () => void
  onCloseSettings: () => void
  onSelectSetting: (id: SettingId) => void
  onOpenActions?: () => void
  width: number
  fluid?: boolean
}

function SettingButton({
  item,
  active,
  quiet,
  onSelect
}: {
  item: (typeof settings)[number]
  active: boolean
  quiet?: boolean
  onSelect: (id: SettingId) => void
}) {
  const Icon = item.icon
  return (
    <button
      type="button"
      onClick={() => onSelect(item.id)}
      className={`flex items-center gap-3 rounded-[4px] px-3 text-left ${
        quiet ? 'py-1 text-[13px]' : 'py-[7px] text-[15px]'
      } ${active ? 'bg-[#e4e4e4] text-ink' : quiet ? 'text-muted hover:bg-[#e8e8e8]' : 'text-ink hover:bg-[#e8e8e8]'}`}
    >
      <Icon size={quiet ? 14 : 16} strokeWidth={1.7} className="shrink-0" />
      <span className="truncate">{item.label}</span>
    </button>
  )
}

export function Sidebar({
  current,
  settingsOpen,
  settingId,
  posts,
  openedId,
  workspace,
  hasKey,
  query,
  searchRef,
  onQuery,
  onNavigate,
  onOpen,
  onNew,
  onOpenSettings,
  onCloseSettings,
  onSelectSetting,
  onOpenActions,
  width,
  fluid
}: Props) {
  const [helpOpen, setHelpOpen] = useState(false)
  const narrow = useNarrow()
  const readySettings = readySettingIds.map((id) => settings.find((item) => item.id === id)).filter((item) => item !== undefined)
  const laterSettings = settings.filter((item) => !readySettingIds.includes(item.id))

  if (settingsOpen) {
    return (
      <aside
        style={fluid && narrow ? undefined : { width, flexBasis: width }}
        className="flex h-full shrink-0 flex-col border-r border-line bg-aside max-[760px]:h-auto max-[760px]:max-h-[42%] max-[760px]:w-full max-[760px]:min-h-0 max-[760px]:flex-none max-[760px]:border-r-0 max-[760px]:border-b"
      >
        <div className="flex items-center gap-2 px-3 pt-4 pb-2">
          <button
            type="button"
            aria-label="返回"
            onClick={onCloseSettings}
            className="flex h-7 w-7 items-center justify-center rounded-[4px] text-ink hover:bg-white/70"
          >
            <ArrowLeft size={16} strokeWidth={1.7} />
          </button>
          <span className="text-[15px]">设置</span>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-4">
          <div className="flex flex-col gap-0.5">
            {readySettings.map((item) => (
              <SettingButton key={item.id} item={item} active={item.id === settingId} onSelect={onSelectSetting} />
            ))}
          </div>
          <div className="mt-4 px-3 text-[13px] text-muted">以后</div>
          <div className="mt-1 flex flex-col gap-0.5">
            {laterSettings.map((item) => (
              <SettingButton key={item.id} item={item} active={item.id === settingId} quiet onSelect={onSelectSetting} />
            ))}
          </div>
          <div className="mt-5 px-3 text-[13px] text-muted">guai 0.1.0</div>
        </div>
      </aside>
    )
  }

  return (
    <aside style={{ width, flexBasis: width }} className="relative flex h-full shrink-0 flex-col border-r border-line bg-aside">
      {/*
        <div className="flex justify-center pt-6 pb-5">
          <img
            src={avatar}
            alt=""
            className="h-[58px] w-[58px] rounded-full object-cover object-[center_28%] shadow-[0_1px_2px_rgba(0,0,0,0.08)]"
          />
        </div>
      */}
      <div className="px-2 pt-2">
        <div className="relative">
          <Search size={15} strokeWidth={1.7} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-muted" />
          <input
            ref={searchRef}
            value={query}
            aria-label="搜索会话"
            placeholder="搜索"
            onChange={(event) => onQuery(event.target.value)}
            className="h-8 w-full rounded-[6px] bg-card pr-16 pl-8 text-[15px] text-ink placeholder:text-muted"
          />
          <button
            type="button"
            onClick={onOpenActions}
            className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded-[4px] px-1.5 py-0.5 text-[12px] text-muted hover:bg-[#f2f2f2]"
          >
            Ctrl K
          </button>
        </div>
      </div>
      <button type="button" onClick={onNew} className="mx-2 mt-1 flex h-8 items-center gap-2 rounded-[6px] px-2 text-left text-[15px] hover:bg-[#e8e8e8]">
        <Plus size={16} strokeWidth={1.7} />
        新对话
      </button>
      {!hasKey ? (
        <button type="button" onClick={onOpenSettings} className="mx-2 flex h-8 items-center rounded-[6px] px-2 text-left text-[15px] text-muted hover:bg-[#e8e8e8]">
          未保存密钥
        </button>
      ) : null}
      <div className="px-4 pt-3 pb-1 text-[13px] text-muted">项目</div>
      <button
        type="button"
        onClick={() => onNavigate('workspace')}
        title={workspace ?? undefined}
        className={`mx-2 flex h-8 items-center gap-2 rounded-[6px] px-2 text-left text-[15px] hover:bg-[#e8e8e8] ${current === 'workspace' ? 'bg-[#e4e4e4]' : ''}`}
      >
        <FolderClosed size={16} strokeWidth={1.7} className="shrink-0" />
        <span className="truncate">{workspace ? folderName(workspace) : '打开文件夹'}</span>
      </button>
      <div className="px-4 pt-3 pb-1 text-[13px] text-muted">对话</div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        <HistoryList posts={posts} openedId={openedId} workspace={workspace} query={query} onOpen={onOpen} />
      </div>
      <nav className="flex flex-col gap-0.5 px-3">
        {items.map((item) => {
          const Icon = item.icon
          const active = current === item.id
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.id)}
              className={`flex items-center gap-2 rounded-[6px] px-2 py-[7px] text-left text-[15px] text-ink ${
                active ? 'bg-[#e4e4e4]' : 'hover:bg-[#e8e8e8]'
              }`}
            >
              <Icon size={16} strokeWidth={1.7} />
              {item.label}
            </button>
          )
        })}
      </nav>
      <div className="flex items-center justify-between px-3 py-3">
        <button
          type="button"
          onClick={onOpenSettings}
          className="flex items-center gap-2 rounded-[6px] px-2 py-[7px] text-[15px] text-ink hover:bg-[#e8e8e8]"
        >
          <Settings size={16} strokeWidth={1.7} />
          设置
        </button>
        <button
          type="button"
          aria-label="帮助"
          aria-expanded={helpOpen}
          onClick={() => setHelpOpen((open) => !open)}
          className="flex h-7 w-7 items-center justify-center rounded-full text-muted hover:bg-[#e8e8e8]"
        >
          <CircleHelp size={18} strokeWidth={1.6} />
        </button>
      </div>
      {helpOpen ? <p className="px-5 pb-2 text-[13px] leading-6 text-muted">改文件要点写入，跑命令要点运行。</p> : null}
    </aside>
  )
}

function HistoryList({
  posts,
  openedId,
  workspace,
  query,
  onOpen
}: {
  posts: Post[]
  openedId: string | null
  workspace: string | null
  query: string
  onOpen: (id: string) => void
}) {
  if (!workspace) return <p className="px-1 text-[15px] leading-[1.85]">打开文件夹后，会列在这里。</p>
  if (posts.length === 0) {
    return <p className="px-2 text-[15px] leading-7">{query.trim() ? '没有匹配的对话。' : '还没有对话。'}</p>
  }
  return (
    <ul className="flex flex-col">
      {posts.map((post) => {
        const active = post.id === openedId
        return (
          <li key={post.id}>
            <button
              type="button"
              onClick={() => onOpen(post.id)}
              title={post.title}
              className={`flex h-8 w-full items-center gap-2 rounded-[6px] px-2 text-left ${active ? 'bg-[#e4e4e4]' : 'hover:bg-[#e8e8e8]'}`}
            >
              <span className="min-w-0 flex-1 truncate text-[15px]">{post.title}</span>
              <span className="shrink-0 text-[13px] text-muted">{post.createdAt ? formatWhen(post.createdAt) : post.date}</span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}

function useNarrow(): boolean {
  const [narrow, setNarrow] = useState(() => window.matchMedia('(max-width: 760px)').matches)
  useEffect(() => {
    const media = window.matchMedia('(max-width: 760px)')
    const apply = () => setNarrow(media.matches)
    media.addEventListener('change', apply)
    return () => media.removeEventListener('change', apply)
  }, [])
  return narrow
}

function folderName(path: string): string {
  const parts = path.split(/[/\\]/)
  return parts[parts.length - 1] || path
}

function formatWhen(time: number): string {
  const delta = Date.now() - time
  if (!Number.isFinite(delta) || delta < 60_000) return '刚刚'
  if (delta < 3_600_000) return `${Math.floor(delta / 60_000)}分`
  if (delta < 86_400_000) return `${Math.floor(delta / 3_600_000)}时`
  if (delta < 7 * 86_400_000) return `${Math.floor(delta / 86_400_000)}天`
  if (delta < 30 * 86_400_000) return `${Math.floor(delta / (7 * 86_400_000))}周`
  return `${Math.floor(delta / (30 * 86_400_000))}月`
}
