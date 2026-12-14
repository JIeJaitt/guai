import { contextBridge, ipcRenderer } from 'electron'
import type { KernelEvent, KernelResult, KernelState } from '../shared/kernel'

const guai = {
  shell: 'electron' as const,
  getState: (): Promise<KernelState> => ipcRenderer.invoke('kernel:get-state'),
  saveApi: (input: { baseUrl: string; model: string; key?: string }): Promise<{ ok: true; state: KernelState } | { ok: false; message: string }> =>
    ipcRenderer.invoke('kernel:save-api', input),
  chooseWorkspace: (): Promise<{ path: string | null; message?: string }> => ipcRenderer.invoke('kernel:choose-workspace'),
  send: (input: { postId: string; turnId: string; text: string }): Promise<KernelResult> => ipcRenderer.invoke('kernel:send', input),
  decide: (input: { proposalId: string; accept: boolean }): Promise<KernelResult> => ipcRenderer.invoke('kernel:decide', input),
  onEvent: (listener: (event: KernelEvent) => void): (() => void) => {
    const channel = (_event: unknown, payload: KernelEvent) => listener(payload)
    ipcRenderer.on('kernel:event', channel)
    return () => ipcRenderer.removeListener('kernel:event', channel)
  }
}

contextBridge.exposeInMainWorld('guai', guai)
