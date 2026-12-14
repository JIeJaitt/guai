import { matchedSensitivePhrase, type DiffResult } from '../../../shared/kernel'
import type { Post } from '../sample'

type Patch = NonNullable<Post['turns'][number]['patch']>

function baseName(path: string): string {
  const parts = path.split(/[/\\]/)
  return parts[parts.length - 1] || path
}

function patchesOf(post: Post): Patch[] {
  return post.turns.flatMap((turn) => turn.patches ?? (turn.patch ? [turn.patch] : []))
}

export function Rail({ post, changes }: { post: Post | null; changes: DiffResult | null }) {

  const tools = post ? post.turns.flatMap((turn) => turn.tools ?? []) : []
  const seen = new Set<string>()
  const reads = tools.filter((tool) => {
    const key = `${tool.name}\0${tool.detail}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
  const patches = post ? patchesOf(post) : []
  const pendingPatches = patches.filter((patch) => patch.status === 'pending')
  const applied = patches.filter((patch) => patch.status === 'applied')
  const pendingCommands = post
    ? post.turns.flatMap((turn) => turn.commands ?? []).filter((command) => command.status === 'pending' || command.status === 'confirm')
    : []

  if (!post && !changes) return null
  if (post && reads.length === 0 && pendingPatches.length === 0 && pendingCommands.length === 0 && applied.length === 0 && !changes) return null

  return (
    <aside className="flex w-[240px] shrink-0 flex-col gap-7 overflow-y-auto border-l border-line px-4 pt-6 pb-8">
      {changes ? (
        <section>
          <h2 className="text-[15px] font-bold">本次改动</h2>
          {!changes.ok ? <p className="mt-2 text-[13px] text-muted">{changes.message}</p> : null}
          {changes.ok && changes.files.length === 0 ? <p className="mt-2 text-[13px] text-muted">没有未暂存的改动。</p> : null}
          {changes.ok && changes.files.length > 0 ? (
            <ul className="mt-2 flex flex-col gap-2">
              {changes.files.map((file) => (
                <li key={file.path} className="flex justify-between gap-2 text-[13px]" title={file.path}>
                  <span className="min-w-0 truncate">{baseName(file.path)}</span>
                  <span className="shrink-0 font-mono">
                    <span className="text-add">+{file.add}</span> <span className="text-coral">-{file.del}</span>
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      ) : null}
      {pendingPatches.length > 0 ? (
        <section>
          <h2 className="text-[15px] font-bold">待写入</h2>
          <ul className="mt-2 flex flex-col gap-2">
            {pendingPatches.map((patch) => (
              <li key={patch.proposalId ?? patch.path} className="truncate font-mono text-[13px]" title={patch.path}>
                {baseName(patch.path)}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {pendingCommands.length > 0 ? (
        <section>
          <h2 className="text-[15px] font-bold">待运行</h2>
          <ul className="mt-2 flex flex-col gap-3">
            {pendingCommands.map((command) => {
              const phrase = matchedSensitivePhrase(command.command)
              return (
                <li key={command.proposalId}>
                  <p className="truncate font-mono text-[13px]" title={command.command}>
                    {command.command}
                  </p>
                  {phrase ? <p className="mt-1 text-[13px] text-coral">{phrase}</p> : null}
                </li>
              )
            })}
          </ul>
        </section>
      ) : null}
      {reads.length > 0 ? (
        <section>
          <h2 className="text-[15px] font-bold">读过的文件</h2>
          <ul className="mt-2 flex flex-col gap-2">
            {reads.map((tool) => (
              <li key={`${tool.name}\0${tool.detail}`} className="text-[13px] leading-6">
                <span className="font-bold">{tool.name}</span>
                <span className="block truncate text-muted" title={tool.detail}>
                  {tool.detail}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {applied.length > 0 ? (
        <section>
          <h2 className="text-[15px] font-bold">已写入</h2>
          <ul className="mt-2 flex flex-col gap-2">
            {applied.map((patch) => {
              const add = patch.lines.filter((line) => line.kind === 'add').length
              const del = patch.lines.filter((line) => line.kind === 'del').length
              return (
                <li key={patch.proposalId ?? patch.path} className="flex justify-between gap-2 text-[13px]" title={patch.path}>
                  <span className="min-w-0 truncate">{baseName(patch.path)}</span>
                  <span className="shrink-0 font-mono">
                    <span className="text-add">+{add}</span> <span className="text-coral">-{del}</span>
                  </span>
                </li>
              )
            })}
          </ul>
        </section>
      ) : null}
    </aside>
  )
}
