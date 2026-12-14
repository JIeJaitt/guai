import { useEffect, useMemo, useRef, useState } from 'react'

export type PaletteAction = {
  id: string
  label: string
  hint: string
  run: () => void
}

export function CommandPalette({
  open,
  actions,
  onClose
}: {
  open: boolean
  actions: PaletteAction[]
  onClose: () => void
}) {
  const [query, setQuery] = useState('')
  const [cursor, setCursor] = useState(0)
  const field = useRef<HTMLInputElement>(null)
  const matches = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (needle === '') return actions
    return actions.filter((action) => `${action.label} ${action.hint}`.toLowerCase().includes(needle))
  }, [actions, query])

  useEffect(() => {
    if (!open) return
    setQuery('')
    setCursor(0)
    const timer = window.setTimeout(() => field.current?.focus(), 0)
    return () => window.clearTimeout(timer)
  }, [open])

  useEffect(() => {
    setCursor(0)
  }, [query])

  if (!open) return null
  const current = matches[Math.min(cursor, Math.max(matches.length - 1, 0))]

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/20 px-4 pt-[18vh]" onMouseDown={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="快捷动作"
        className="w-full max-w-[520px] overflow-hidden rounded-[12px] border border-line bg-card shadow-[0_16px_40px_rgba(0,0,0,0.12)]"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <input
          ref={field}
          value={query}
          aria-label="筛选动作"
          placeholder="搜索动作"
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault()
              onClose()
              return
            }
            if (event.key === 'ArrowDown') {
              event.preventDefault()
              setCursor((index) => (matches.length === 0 ? 0 : (index + 1) % matches.length))
              return
            }
            if (event.key === 'ArrowUp') {
              event.preventDefault()
              setCursor((index) => (matches.length === 0 ? 0 : (index - 1 + matches.length) % matches.length))
              return
            }
            if (event.key === 'Enter' && current) {
              event.preventDefault()
              current.run()
              onClose()
            }
          }}
          className="h-12 w-full border-b border-line bg-transparent px-4 text-[15px] text-ink placeholder:text-muted"
        />
        <ul className="max-h-[320px] overflow-y-auto py-1">
          {matches.length === 0 ? <li className="px-4 py-3 text-[15px] text-muted">没有这个动作。</li> : null}
          {matches.map((action, index) => (
            <li key={action.id}>
              <button
                type="button"
                onMouseEnter={() => setCursor(index)}
                onClick={() => {
                  action.run()
                  onClose()
                }}
                className={`flex w-full items-center justify-between gap-3 px-4 py-2 text-left ${index === cursor ? 'bg-[#f2f2f2]' : ''}`}
              >
                <span className="min-w-0 truncate text-[15px]">{action.label}</span>
                <span className="shrink-0 text-[13px] text-muted">{action.hint}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
