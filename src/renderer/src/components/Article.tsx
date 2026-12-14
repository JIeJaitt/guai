import { useEffect, useRef, useState } from 'react'
import { matchedSensitivePhrase } from '../../../shared/kernel'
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
  onDecide?: (proposalId: string, accept: boolean) => void
}

export function Article({ opened, draft, onDraft, onSend, onStop, busy, focusToken, onDecide }: Props) {
  if (opened) {
    return <Detail post={opened} draft={draft} onDraft={onDraft} onSend={onSend} onStop={onStop} busy={busy} onDecide={onDecide} />
  }
  return <Feed draft={draft} onDraft={onDraft} onSend={onSend} onStop={onStop} busy={busy} focusToken={focusToken} />
}

function Feed({
  draft,
  onDraft,
  onSend,
  onStop,
  busy,
  focusToken
}: {
  draft: string
  onDraft: (value: string) => void
  onSend: () => void
  onStop?: () => void
  busy?: boolean
  focusToken?: number
}) {
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex min-h-0 flex-1 items-center justify-center px-8">
        <p className="text-[15px] text-muted">把事情放在这里，它会接着做完。</p>
      </div>
      <div className="shrink-0 px-4 pb-3">
        <Composer draft={draft} onDraft={onDraft} onSend={onSend} onStop={onStop} busy={busy} focusToken={focusToken} />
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
  onDecide
}: {
  post: Post
  draft: string
  onDraft: (value: string) => void
  onSend: () => void
  onStop?: () => void
  busy?: boolean
  onDecide?: (proposalId: string, accept: boolean) => void
}) {
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="flex w-full flex-col gap-4 px-8 py-5">
          {post.turns.map((turn, index) => (
            <TurnBlock key={turn.id} turn={turn} waiting={Boolean(busy) && index === post.turns.length - 1} onDecide={onDecide} />
          ))}
        </div>
      </div>
      <div className="shrink-0 border-t border-line px-4 py-3">
        <Composer draft={draft} onDraft={onDraft} onSend={onSend} onStop={onStop} busy={busy} />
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
      {turn.tools?.map((tool, index) => (
        <ToolBlock key={`${tool.name}-${index}`} name={tool.name} detail={tool.detail} body={tool.body} />
      ))}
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
    <div className="my-3 overflow-hidden rounded-[6px] border border-line">
      <button type="button" onClick={() => setOpen((value) => !value)} className="flex w-full items-center gap-2 px-3 py-2 text-left text-[13px]">
        <span className="font-bold text-ink">{name}</span>
        <span className="truncate text-muted">{detail}</span>
        <span className="ml-auto text-muted">{open ? '收起' : '展开'}</span>
      </button>
      {open ? <pre className="overflow-x-auto border-t border-line bg-[#f7fbfc] px-3 py-2 font-mono text-[13px] leading-6">{body}</pre> : null}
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
  const phrase = command.phrase || matchedSensitivePhrase(command.command)
  const askingAgain = command.status === 'confirm'
  return (
    <div className="my-3 overflow-hidden rounded-[6px] border border-line">
      <div className="border-b border-line px-3 py-2 font-mono text-[13px] text-muted">{command.command}</div>
      {askingAgain ? (
        <p className="px-3 pt-2 text-[13px] text-coral">再确认一次。这条命令包含 {phrase ?? '敏感词'}。</p>
      ) : phrase ? (
        <p className="px-3 pt-2 text-[13px] text-coral">这条命令里有 {phrase}。运行后还会再确认一次。</p>
      ) : null}
      {!phrase && command.sensitive ? <p className="px-3 pt-2 text-[13px] text-coral">这条命令命中了敏感词。运行后还会再确认一次。</p> : null}
      {(command.status === 'pending' || askingAgain) && onDecide ? (
        <div className="flex gap-2 px-3 py-2">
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
  return (
    <div className="my-3 overflow-hidden rounded-[6px] border border-line">
      <div className="border-b border-line px-3 py-2 font-mono text-[13px] text-muted">{path}</div>
      <pre className="overflow-x-auto bg-[#f7fbfc] px-3 py-2 font-mono text-[13px] leading-6">
        {lines.map((line, index) => (
          <div key={index} className={line.kind === 'add' ? 'bg-[#e9f8ef] text-add' : line.kind === 'del' ? 'bg-[#fdecec] text-coral' : ''}>
            {line.kind === 'add' ? '+ ' : line.kind === 'del' ? '- ' : '  '}
            {line.text}
          </div>
        ))}
      </pre>
      {status === 'pending' && onDecide ? (
        <div className="flex gap-2 border-t border-line px-3 py-2">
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

function Composer({
  draft,
  onDraft,
  onSend,
  onStop,
  busy,
  focusToken
}: {
  draft: string
  onDraft: (value: string) => void
  onSend: () => void
  onStop?: () => void
  busy?: boolean
  focusToken?: number
}) {
  const field = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    if (!focusToken) return
    field.current?.focus()
  }, [focusToken])

  return (
    <form
      className="flex w-full flex-col gap-2 rounded-[10px] border border-line bg-card px-3 py-2"
      onSubmit={(event) => {
        event.preventDefault()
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
      <div className="flex justify-end gap-2">
        {busy && onStop ? (
          <button type="button" onClick={onStop} className={quietButton}>
            停止
          </button>
        ) : null}
        <button type="submit" disabled={draft.trim() === ''} className={primaryButton}>
          发送
        </button>
      </div>
    </form>
  )
}

