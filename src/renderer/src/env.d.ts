import type { KernelEvent, KernelResult, KernelState } from '../../shared/kernel'

interface GuaiBridge {
  shell: 'electron'
  getState: () => Promise<KernelState>
  saveApi: (input: { baseUrl: string; model: string; key?: string }) => Promise<{ ok: true; state: KernelState } | { ok: false; message: string }>
  chooseWorkspace: () => Promise<{ path: string | null; message?: string }>
  send: (input: { postId: string; turnId: string; text: string }) => Promise<KernelResult>
  decide: (input: { proposalId: string; accept: boolean }) => Promise<KernelResult>
  onEvent: (listener: (event: KernelEvent) => void) => () => void
}

declare global {
  interface Window {
    guai?: GuaiBridge
  }
}

export {}
