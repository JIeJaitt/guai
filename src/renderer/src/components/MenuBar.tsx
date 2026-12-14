import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight, Menu, PanelLeft, Search } from 'lucide-react'
import { captionButtonWidth, menuBarHeight, type WindowCommand } from '../../../shared/window'
import type { NavId } from './Sidebar'

type ActionId =
  | WindowCommand
  | 'new'
  | 'open'
  | 'settings'
  | 'search'
  | 'home'
  | 'workspace'
  | 'skills'
  | 'help'
  | 'about'

type Entry = { id: ActionId; label: string; shortcut?: string } | 'sep'

type MenuDef = {
  id: string
  label: string
  items: Entry[]
}

type Notice = { kind: 'help' } | { kind: 'about' } | { kind: 'message'; title: string; body: string }

type Props = {
  title: string
  detail: string
  sidebarOpen: boolean
  canBack: boolean
  canForward: boolean
  onToggleSidebar: () => void
  onBack: () => void
  onForward: () => void
  onNew: () => void
  onOpenFolder: () => Promise<string | void>
  onOpenSettings: () => void
  onFocusSearch: () => void
  onNavigate: (id: NavId) => void
}

const menus: MenuDef[] = [
  {
    id: 'file',
    label: '文件',
    items: [
      { id: 'new', label: '新会话', shortcut: 'Ctrl+N' },
      { id: 'open', label: '打开文件夹', shortcut: 'Ctrl+O' },
      { id: 'settings', label: '设置', shortcut: 'Ctrl+,' },
      'sep',
      { id: 'quit', label: '退出' }
    ]
  },
  {
    id: 'edit',
    label: '编辑',
    items: [
      { id: 'undo', label: '撤销', shortcut: 'Ctrl+Z' },
      { id: 'redo', label: '重做', shortcut: 'Ctrl+Y' },
      'sep',
      { id: 'cut', label: '剪切', shortcut: 'Ctrl+X' },
      { id: 'copy', label: '复制', shortcut: 'Ctrl+C' },
      { id: 'paste', label: '粘贴', shortcut: 'Ctrl+V' },
      'sep',
      { id: 'selectAll', label: '全选', shortcut: 'Ctrl+A' }
    ]
  },
  {
    id: 'view',
    label: '查看',
    items: [
      { id: 'search', label: '搜索', shortcut: 'Ctrl+F' },
      'sep',
      { id: 'home', label: '首页' },
      { id: 'workspace', label: '工作区' },
      { id: 'skills', label: '技能' },
      'sep',
      { id: 'zoomIn', label: '放大' },
      { id: 'zoomOut', label: '缩小' },
      { id: 'zoomReset', label: '实际大小' },
      { id: 'fullscreen', label: '全屏' }
    ]
  },
  {
    id: 'help',
    label: '帮助',
    items: [
      { id: 'help', label: '使用说明' },
      { id: 'about', label: '关于 guai' }
    ]
  }
]

const menuByCode: Record<string, string> = {
  KeyF: 'file',
  KeyE: 'edit',
  KeyV: 'view',
  KeyH: 'help'
}

function nextSelectable(items: Entry[], from: number, dir: 1 | -1): number {
  const count = items.length
  let index = from
  for (let step = 0; step < count; step++) {
    index += dir
    if (index < 0) index = count - 1
    if (index >= count) index = 0
    if (items[index] !== 'sep') return index
  }
  return from
}

function IconButton({
  label,
  pressed,
  disabled,
  filled,
  onClick,
  children
}: {
  label: string
  pressed?: boolean
  disabled?: boolean
  filled?: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={pressed}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className={`window-no-drag flex h-8 w-8 items-center justify-center rounded-[8px] text-[#3f3f3f] disabled:pointer-events-none disabled:opacity-30 ${
        filled ? 'bg-[#ededed] hover:bg-[#e4e4e4]' : pressed ? 'bg-[#ececec]' : 'hover:bg-[#ececec]'
      }`}
    >
      {children}
    </button>
  )
}

export function MenuBar({
  title,
  detail,
  sidebarOpen,
  canBack,
  canForward,
  onToggleSidebar,
  onBack,
  onForward,
  onNew,
  onOpenFolder,
  onOpenSettings,
  onFocusSearch,
  onNavigate
}: Props) {
  const rootRef = useRef<HTMLDivElement>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const [subId, setSubId] = useState<string | null>(null)
  const [cursor, setCursor] = useState(-1)
  const [notice, setNotice] = useState<Notice | null>(null)
  const desktop = window.guai?.shell === 'electron'
  const icon = { size: 16, strokeWidth: 1.7 }

  function closeMenu() {
    setMenuOpen(false)
    setSubId(null)
    setCursor(-1)
  }

  function run(id: ActionId) {
    closeMenu()
    switch (id) {
      case 'new':
        onNew()
        return
      case 'open':
        void onOpenFolder().then((message) => {
          if (message) setNotice({ kind: 'message', title: '打开文件夹', body: message })
        })
        return
      case 'settings':
        onOpenSettings()
        return
      case 'search':
        onFocusSearch()
        return
      case 'home':
      case 'workspace':
      case 'skills':
        onNavigate(id)
        return
      case 'help':
        setNotice({ kind: 'help' })
        return
      case 'about':
        setNotice({ kind: 'about' })
        return
      default:
        void window.guai?.command(id)
    }
  }

  useEffect(() => {
    if (!menuOpen) return
    function onPointerDown(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) closeMenu()
    }
    window.addEventListener('mousedown', onPointerDown)
    return () => window.removeEventListener('mousedown', onPointerDown)
  }, [menuOpen])

  useEffect(() => {
    function onBlur() {
      closeMenu()
    }
    window.addEventListener('blur', onBlur)
    return () => window.removeEventListener('blur', onBlur)
  }, [])

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.isComposing) return

      if (notice) {
        event.preventDefault()
        event.stopPropagation()
        if (event.key === 'Escape' || event.key === 'Enter') setNotice(null)
        return
      }

      if (event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.repeat) {
        const id = menuByCode[event.code]
        if (id) {
          event.preventDefault()
          event.stopPropagation()
          if (menuOpen && subId === id) {
            closeMenu()
            return
          }
          setMenuOpen(true)
          setSubId(id)
          setCursor(0)
          return
        }
      }

      if (event.ctrlKey && !event.altKey && !event.metaKey && !event.shiftKey && !event.repeat) {
        const key = event.key.toLowerCase()
        if (key === 'n') {
          event.preventDefault()
          event.stopPropagation()
          closeMenu()
          onNew()
          return
        }
        if (key === 'o') {
          event.preventDefault()
          event.stopPropagation()
          closeMenu()
          void onOpenFolder().then((message) => {
            if (message) setNotice({ kind: 'message', title: '打开文件夹', body: message })
          })
          return
        }
        if (event.key === ',' || event.code === 'Comma') {
          event.preventDefault()
          event.stopPropagation()
          closeMenu()
          onOpenSettings()
          return
        }
        if (key === 'f') {
          event.preventDefault()
          event.stopPropagation()
          closeMenu()
          onFocusSearch()
          return
        }
      }

      if (!menuOpen) return
      const menu = menus.find((item) => item.id === subId)

      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        closeMenu()
        return
      }
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        event.preventDefault()
        event.stopPropagation()
        const index = Math.max(0, menus.findIndex((item) => item.id === subId))
        const delta = event.key === 'ArrowRight' ? 1 : -1
        const next = menus[(index + delta + menus.length) % menus.length]
        setSubId(next.id)
        setCursor(0)
        return
      }
      if (!menu) {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault()
          event.stopPropagation()
          setSubId(menus[0].id)
          setCursor(0)
        }
        return
      }
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault()
        event.stopPropagation()
        setCursor((current) => nextSelectable(menu.items, current, event.key === 'ArrowDown' ? 1 : -1))
        return
      }
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault()
        event.stopPropagation()
        const entry = menu.items[cursor]
        if (!entry || entry === 'sep') return
        run(entry.id)
      }
    }

    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [notice, menuOpen, subId, cursor, onNew, onOpenFolder, onOpenSettings, onFocusSearch, onNavigate])

  return (
    <>
      <div
        ref={rootRef}
        className="window-drag relative z-40 grid shrink-0 grid-cols-[1fr_auto_1fr] items-center border-b border-[#e6e6e6] bg-[#fafafa] select-none"
        style={{ height: menuBarHeight, paddingRight: desktop ? captionButtonWidth : 12 }}
      >
        <div className="window-no-drag flex w-fit items-center gap-0.5 justify-self-start pl-1.5">
          <div className="relative">
            <IconButton
              label="菜单"
              pressed={menuOpen}
              onClick={() => {
                if (menuOpen) closeMenu()
                else setMenuOpen(true)
              }}
            >
              <Menu {...icon} />
            </IconButton>
            {menuOpen ? (
              <div
                role="menu"
                aria-label="菜单"
                className="window-no-drag absolute top-full left-0 z-20 mt-1 w-[168px] rounded-[10px] border border-[#e8e8e8] bg-white py-1 text-[13px] text-[#2f2f2f] shadow-[0_8px_28px_rgba(0,0,0,0.12)]"
                onMouseDown={(event) => event.preventDefault()}
              >
                {menus.map((menu) => {
                  const open = subId === menu.id
                  return (
                    <div key={menu.id} className="relative" onMouseEnter={() => { setSubId(menu.id); setCursor(-1) }}>
                      <button
                        type="button"
                        role="menuitem"
                        aria-haspopup="menu"
                        aria-expanded={open}
                        className={`flex w-full items-center justify-between px-3 py-[7px] text-left ${open ? 'bg-[#f2f2f2]' : ''}`}
                      >
                        <span>{menu.label}</span>
                        <ChevronRight size={14} strokeWidth={1.7} className="text-[#8a8a8a]" />
                      </button>
                      {open ? (
                        <div
                          role="menu"
                          aria-label={menu.label}
                          className="window-no-drag absolute top-0 left-[calc(100%-6px)] z-20 min-w-[220px] rounded-[10px] border border-[#e8e8e8] bg-white py-1 shadow-[0_8px_28px_rgba(0,0,0,0.12)]"
                        >
                          {menu.items.map((entry, index) =>
                            entry === 'sep' ? (
                              <div key={`sep-${index}`} role="separator" className="my-1 h-px bg-[#ececec]" />
                            ) : (
                              <button
                                key={entry.id}
                                type="button"
                                role="menuitem"
                                className={`flex w-full items-center justify-between gap-6 px-3 py-[7px] text-left whitespace-nowrap ${
                                  index === cursor ? 'bg-[#f2f2f2]' : ''
                                }`}
                                onMouseEnter={() => setCursor(index)}
                                onMouseDown={(event) => {
                                  event.preventDefault()
                                  run(entry.id)
                                }}
                              >
                                <span>{entry.label}</span>
                                {entry.shortcut ? <span className="text-[12px] text-[#8a8a8a]">{entry.shortcut}</span> : null}
                              </button>
                            )
                          )}
                        </div>
                      ) : null}
                    </div>
                  )
                })}
              </div>
            ) : null}
          </div>
          <IconButton label="侧栏" pressed={sidebarOpen} onClick={onToggleSidebar}>
            <PanelLeft {...icon} />
          </IconButton>
          <IconButton label="后退" disabled={!canBack} onClick={onBack}>
            <ChevronLeft {...icon} />
          </IconButton>
          <IconButton label="前进" disabled={!canForward} onClick={onForward}>
            <ChevronRight {...icon} />
          </IconButton>
          <div className="ml-1.5">
            <IconButton label="搜索" filled onClick={onFocusSearch}>
              <Search {...icon} />
            </IconButton>
          </div>
        </div>
        <div className="pointer-events-none max-w-[40vw] truncate px-3 text-center text-[14px] text-[#3a3a3a]">{title}</div>
        <div className="justify-self-end truncate pr-3 text-[12px] text-muted">{detail}</div>
      </div>
      {notice ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/20" onMouseDown={() => setNotice(null)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="menu-notice-title"
            className="w-[360px] rounded-[10px] bg-white px-5 py-4 text-ink shadow-[0_8px_24px_rgba(0,0,0,0.12)]"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <h2 id="menu-notice-title" className="text-[15px] font-bold">
              {notice.kind === 'help' ? '使用说明' : notice.kind === 'about' ? '关于' : notice.title}
            </h2>
            {notice.kind === 'about' ? (
              <div className="mt-2 text-[14px] leading-7">
                <p>guai</p>
                <p>本地 agent 工作台</p>
                <p className="text-[13px] text-muted">版本 0.1.0</p>
              </div>
            ) : (
              <p className="mt-2 text-[14px] leading-7">
                {notice.kind === 'help'
                  ? '先在工作区选一个文件夹，再在首页写下要做的事。改文件要点写入，跑命令要点运行。'
                  : notice.body}
              </p>
            )}
            <div className="mt-4 flex justify-end">
              <button type="button" className="press h-8 rounded-[6px] bg-accent px-4 text-[13px] text-accent-ink" onClick={() => setNotice(null)}>
                好
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  )
}
