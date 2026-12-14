import { contextBridge, ipcRenderer } from 'electron'
import type { HistoryPost } from '../main/history'
import type { DiffResult, KernelEvent, KernelResult, KernelState, SkillSummary } from '../shared/kernel'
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
  skills: (): Promise<SkillSummary[]> => ipcRenderer.invoke('kernel:skills'),
  diff: (folder?: string): Promise<DiffResult> => ipcRenderer.invoke('kernel:diff', folder),
  stop: (): Promise<{ ok: true }> => ipcRenderer.invoke('kernel:stop'),
  saveApi: (input: { baseUrl: string; model: string; key?: string }): Promise<{ ok: true; state: KernelState } | { ok: false; message: string }> =>
    ipcRenderer.invoke('kernel:save-api', input),
  chooseWorkspace: (): Promise<{ path: string | null; message?: string }> => ipcRenderer.invoke('kernel:choose-workspace'),
  send: (input: { postId: string; turnId: string; userTurnId?: string; text: string }): Promise<KernelResult> =>
    ipcRenderer.invoke('kernel:send', input),
  decide: (input: { proposalId: string; accept: boolean }): Promise<KernelResult> => ipcRenderer.invoke('kernel:decide', input),
  command: (name: WindowCommand): Promise<void> => ipcRenderer.invoke('window:command', name),
  onEvent: (listener: (event: KernelEvent) => void): (() => void) => {
    const channel = (_event: unknown, payload: KernelEvent) => listener(payload)
    ipcRenderer.on('kernel:event', channel)
    return () => ipcRenderer.removeListener('kernel:event', channel)
  }
}

contextBridge.exposeInMainWorld('guai', guai)
