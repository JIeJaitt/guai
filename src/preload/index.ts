import { contextBridge, ipcRenderer } from 'electron'
import type { HistoryPost } from '../main/history'
import type { ApiDraft, ApiKind } from '../shared/apis'
import type { LocalAgentProfile } from '../shared/agents'
import type { DiffResult, FileListResult, KernelEvent, KernelResult, KernelState, PullResult, SkillSummary, TerminalResult } from '../shared/kernel'
import type { PlanAction, SessionMode } from '../shared/mode'
import type { SessionSnapshot } from '../shared/session'
import type { WindowCommand } from '../shared/window'

const guai = {
  shell: 'electron' as const,
  getState: (): Promise<KernelState> => ipcRenderer.invoke('kernel:get-state'),
  getHistory: (): Promise<HistoryPost[]> => ipcRenderer.invoke('kernel:get-history'),
  sessions: (): Promise<SessionSnapshot> => ipcRenderer.invoke('kernel:sessions'),
  saveHistory: (input: { workspace: string; posts: HistoryPost[] }): Promise<void> => ipcRenderer.invoke('kernel:save-history', input),
  saveSensitive: (text: string): Promise<{ ok: true; state: KernelState } | { ok: false; message: string }> =>
    ipcRenderer.invoke('kernel:save-sensitive', text),
  saveSkillDir: (dir: string): Promise<{ ok: true; state: KernelState } | { ok: false; message: string }> =>
    ipcRenderer.invoke('kernel:save-skill-dir', dir),
  saveAgents: (agents: LocalAgentProfile[]): Promise<{ ok: true; state: KernelState } | { ok: false; message: string }> =>
    ipcRenderer.invoke('kernel:save-agents', agents),
  skills: (): Promise<SkillSummary[]> => ipcRenderer.invoke('kernel:skills'),
  diff: (folder?: string): Promise<DiffResult> => ipcRenderer.invoke('kernel:diff', folder),
  files: (): Promise<FileListResult> => ipcRenderer.invoke('kernel:files'),
  pulls: (): Promise<PullResult> => ipcRenderer.invoke('kernel:pulls'),
  runTerminal: (input: { command: string; confirm?: boolean }): Promise<TerminalResult> => ipcRenderer.invoke('kernel:terminal', input),
  stop: (postId?: string): Promise<{ ok: true }> => ipcRenderer.invoke('kernel:stop', postId),
  saveApi: (input: { baseUrl: string; model: string; key?: string }): Promise<{ ok: true; state: KernelState } | { ok: false; message: string }> =>
    ipcRenderer.invoke('kernel:save-api', input),
  saveApis: (input: { kind: ApiKind; profiles: ApiDraft[] }): Promise<{ ok: true; state: KernelState } | { ok: false; message: string }> =>
    ipcRenderer.invoke('kernel:save-apis', input),
  saveRetry: (input: { attempts: number; seconds: number }): Promise<{ ok: true; state: KernelState } | { ok: false; message: string }> =>
    ipcRenderer.invoke('kernel:save-retry', input),
  chooseWorkspace: (): Promise<{ path: string | null; message?: string }> => ipcRenderer.invoke('kernel:choose-workspace'),
  pickFile: (): Promise<{ path: string | null }> => ipcRenderer.invoke('kernel:pick-file'),
  send: (input: { postId: string; turnId: string; userTurnId?: string; text: string; mode?: SessionMode }): Promise<KernelResult> =>
    ipcRenderer.invoke('kernel:send', input),
  setMode: (input: { postId: string; mode: SessionMode }): Promise<KernelResult> => ipcRenderer.invoke('kernel:set-mode', input),
  act: (input: {
    action: PlanAction | 'debug-fixed' | 'debug-open' | 'apply-task' | 'discard-task'
    postId: string
    text?: string
    turnId?: string
    userTurnId?: string
    taskId?: string
  }): Promise<KernelResult> => ipcRenderer.invoke('kernel:act', input),
  decide: (input: { proposalId: string; accept: boolean }): Promise<KernelResult> => ipcRenderer.invoke('kernel:decide', input),
  command: (name: WindowCommand): Promise<void> => ipcRenderer.invoke('window:command', name),
  onEvent: (listener: (event: KernelEvent) => void): (() => void) => {
    const channel = (_event: unknown, payload: KernelEvent) => listener(payload)
    ipcRenderer.on('kernel:event', channel)
    return () => ipcRenderer.removeListener('kernel:event', channel)
  }
}

contextBridge.exposeInMainWorld('guai', guai)
