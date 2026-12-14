export type PatchLine = {
  kind: 'ctx' | 'add' | 'del'
  text: string
}

export type KernelState = {
  baseUrl: string
  model: string
  hasKey: boolean
  workspace: string | null
}

export type KernelResult = { ok: true } | { ok: false; message: string }

export type KernelEvent =
  | { type: 'delta'; postId: string; turnId: string; text: string }
  | { type: 'tool'; postId: string; turnId: string; name: string; detail: string; body: string }
  | {
      type: 'proposal'
      postId: string
      turnId: string
      proposalId: string
      path: string
      lines: PatchLine[]
    }
  | { type: 'proposal-resolved'; proposalId: string; status: 'applied' | 'rejected' }
  | {
      type: 'command'
      postId: string
      turnId: string
      proposalId: string
      command: string
      sensitive: boolean
    }
  | {
      type: 'command-resolved'
      proposalId: string
      status: 'ran' | 'rejected'
      output?: string
      exitCode?: number
    }
  | { type: 'error'; postId: string; turnId: string; message: string }
  | { type: 'done'; postId: string; turnId: string }

export function completionsUrl(baseUrl: string): string | null {
  let url: URL
  try {
    url = new URL(baseUrl.trim())
  } catch {
    return null
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
  const path = url.pathname.replace(/\/+$/, '')
  if (!path.endsWith('/chat/completions')) {
    url.pathname = `${path}/chat/completions`.replace(/\/{2,}/g, '/')
  }
  return url.toString()
}
