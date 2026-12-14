import type { ApiDraft, ApiKind } from '../../shared/apis'
import type { LocalAgentProfile } from '../../shared/agents'
import type { DiffResult, FileListResult, KernelEvent, KernelResult, KernelState, PullResult, SkillSummary, TerminalResult, UsageTotals } from '../../shared/kernel'
import type { PlanAction, SessionMode } from '../../shared/mode'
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
  saveApis: (input: { kind: ApiKind; profiles: ApiDraft[] }) => Promise<{ ok: true; state: KernelState } | { ok: false; message: string }>
  saveRetry: (input: { attempts: number; seconds: number }) => Promise<{ ok: true; state: KernelState } | { ok: false; message: string }>
  saveSensitive: (text: string) => Promise<{ ok: true; state: KernelState } | { ok: false; message: string }>
  saveSkillDir: (dir: string) => Promise<{ ok: true; state: KernelState } | { ok: false; message: string }>
  saveAgents: (agents: LocalAgentProfile[]) => Promise<{ ok: true; state: KernelState } | { ok: false; message: string }>
  skills: () => Promise<SkillSummary[]>
  diff: (folder?: string) => Promise<DiffResult>
  files: () => Promise<FileListResult>
  pulls: () => Promise<PullResult>
  runTerminal: (input: { command: string; confirm?: boolean }) => Promise<TerminalResult>
  stop: (postId?: string) => Promise<{ ok: true }>
  chooseWorkspace: () => Promise<{ path: string | null; message?: string }>
  pickFile: () => Promise<{ path: string | null }>
  send: (input: { postId: string; turnId: string; userTurnId?: string; text: string; mode?: SessionMode }) => Promise<KernelResult>
  setMode: (input: { postId: string; mode: SessionMode }) => Promise<KernelResult>
  act: (input: {
    action: PlanAction | 'debug-fixed' | 'debug-open' | 'apply-task' | 'discard-task'
    postId: string
    text?: string
    turnId?: string
    userTurnId?: string
    taskId?: string
  }) => Promise<KernelResult>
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
