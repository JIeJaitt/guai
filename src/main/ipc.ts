import { BrowserWindow, dialog, ipcMain } from 'electron'
import { isRunning, resetSessions, resolveProposal, runTurn } from './chat'
import { readState, saveApi, saveWorkspace } from './store'
import type { KernelEvent } from '../shared/kernel'

function text(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (trimmed.length === 0 || trimmed.length > max) return null
  return trimmed
}

export function registerKernel(): void {
  ipcMain.handle('kernel:get-state', () => readState())

  ipcMain.handle('kernel:save-api', (_event, raw: unknown) => {
    const body = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null
    const baseUrl = text(body?.baseUrl, 300)
    const model = text(body?.model, 80)
    if (!baseUrl || !model) return { ok: false, message: '接口地址或模型无效。' }
    const key = typeof body?.key === 'string' ? body.key : undefined
    return saveApi({ baseUrl, model, key })
  })

  ipcMain.handle('kernel:choose-workspace', async () => {
    if (isRunning()) return { path: null, message: '先处理卡片上的这次修改。' }
    const parent = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
    const result = parent
      ? await dialog.showOpenDialog(parent, { title: '选择工作区', properties: ['openDirectory'] })
      : await dialog.showOpenDialog({ title: '选择工作区', properties: ['openDirectory'] })
    const folder = result.filePaths[0]
    if (result.canceled || !folder) return { path: null }
    resetSessions()
    saveWorkspace(folder)
    return { path: folder }
  })

  ipcMain.handle('kernel:send', async (event, raw: unknown) => {
    const body = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null
    const postId = text(body?.postId, 80)
    const turnId = text(body?.turnId, 80)
    const message = text(body?.text, 20_000)
    if (!postId || !turnId || !message) return { ok: false, message: '请求无效。' }
    const emit = (payload: KernelEvent) => {
      if (!event.sender.isDestroyed()) event.sender.send('kernel:event', payload)
    }
    try {
      return await runTurn({ postId, turnId, text: message }, emit)
    } finally {
      emit({ type: 'done', postId, turnId })
    }
  })

  ipcMain.handle('kernel:decide', (_event, raw: unknown) => {
    const body = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null
    const proposalId = text(body?.proposalId, 80)
    if (!proposalId || typeof body?.accept !== 'boolean') return { ok: false, message: '请求无效。' }
    const accepted = resolveProposal(proposalId, body.accept)
    return accepted ? { ok: true } : { ok: false, message: '这次修改已经处理过了。' }
  })
}
