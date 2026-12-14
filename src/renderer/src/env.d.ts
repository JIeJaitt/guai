import type { DiffResult, KernelEvent, KernelResult, KernelState, SkillSummary, UsageTotals } from '../../shared/kernel'
import type { SessionSnapshot } from '../../shared/session'
import type { WindowCommand } from '../../shared/window'
import type { Post } from './sample'

interface GuaiBridge {
  shell: 'electron'
  getState: () => Promise<KernelState>
  getHistory: () => Promise<Post[]>
  sessions: () => Promise<SessionSnapshot>
  saveHistory: (input: { workspace: string; posts: Post[] }) => Promise<void>
  saveApi: (input: { baseUrl: string; model: string; key?: string }) => Promise<{ ok: true; state: KernelState } | { ok: false; message: string }>
  saveSensitive: (text: string) => Promise<{ ok: true; state: KernelState } | { ok: false; message: string }>
  saveSkillDir: (dir: string) => Promise<{ ok: true; state: KernelState } | { ok: false; message: string }>
  skills: () => Promise<SkillSummary[]>
  diff: (folder?: string) => Promise<DiffResult>
  stop: () => Promise<{ ok: true }>
  chooseWorkspace: () => Promise<{ path: string | null; message?: string }>
  send: (input: { postId: string; turnId: string; userTurnId?: string; text: string }) => Promise<KernelResult>
  decide: (input: { proposalId: string; accept: boolean }) => Promise<KernelResult>
  command: (name: WindowCommand) => Promise<void>
  onEvent: (listener: (event: KernelEvent) => void) => () => void
}

export type { UsageTotals }

declare global {
  interface Window {
    guai?: GuaiBridge
  }
}

export {}
