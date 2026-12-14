import { BrowserWindow, dialog, ipcMain } from 'electron'
import path from 'path'
import { emptyUsage, matchedSensitivePhrase, type KernelEvent, type KernelResult } from '../shared/kernel'
import { isPlanAction, isSessionMode } from '../shared/mode'
import { applyChildTask, discardChildTask, isRunning, resetSessions, resolveProposal, runTurn, setSessionMode, startDebugChoice, startPlan, stopRun } from './chat'
import { listWorkspaceFiles } from './files'
import { gitNumstat, listPullRequests } from './git'
import { runCommand } from './shell'
import { savePosts } from './history-file'
import { loadSessionSnapshot } from './log'
import { listSkills } from './skills'
import { isApiKind } from '../shared/apis'
import { readState, saveAgents, saveApi, saveApis, saveRetry, saveSensitive, saveSkillDir, saveWorkspace, sessionsDir } from './store'

function text(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (trimmed.length === 0 || trimmed.length > max) return null
  return trimmed
}

function sessionView() {
  const state = readState()
  const snapshot = loadSessionSnapshot(sessionsDir())
  const posts = snapshot.posts.filter((post) => !post.parentId && (!state.workspace || post.workspace === state.workspace))
  const usage: Record<string, typeof emptyUsage> = {}
  for (const post of posts) usage[post.id] = snapshot.usage[post.id] ?? emptyUsage
  return { posts, usage }
}

export function registerKernel(): void {
  ipcMain.handle('kernel:get-state', () => readState())

  ipcMain.handle('kernel:get-history', () => sessionView().posts)

  ipcMain.handle('kernel:sessions', () => sessionView())

  ipcMain.handle('kernel:save-history', (_event, raw: unknown) => {
    const body = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null
    const workspace = text(body?.workspace, 1024)
    if (!workspace) return
    savePosts(workspace, body?.posts)
  })

  ipcMain.handle('kernel:save-api', (_event, raw: unknown) => {
    const body = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null
    const baseUrl = text(body?.baseUrl, 300)
    const model = text(body?.model, 80)
    if (!baseUrl || !model) return { ok: false, message: '接口地址或模型无效。' }
    const key = typeof body?.key === 'string' ? body.key : undefined
    return saveApi({ baseUrl, model, key })
  })

  ipcMain.handle('kernel:save-apis', (_event, raw: unknown) => {
    const body = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null
    if (!body || !isApiKind(body.kind)) return { ok: false, message: '接口种类无效。' }
    return saveApis(body.kind, body.profiles)
  })

  ipcMain.handle('kernel:save-retry', (_event, raw: unknown) => saveRetry(raw))

  ipcMain.handle('kernel:save-sensitive', (_event, raw: unknown) => {
    if (typeof raw !== 'string') return { ok: false, message: '请求无效。' }
    return saveSensitive(raw)
  })

  ipcMain.handle('kernel:save-skill-dir', (_event, raw: unknown) => {
    if (typeof raw !== 'string') return { ok: false, message: '请求无效。' }
    return saveSkillDir(raw)
  })

  ipcMain.handle('kernel:save-agents', (_event, raw: unknown) => saveAgents(raw))

  ipcMain.handle('kernel:skills', () => {
    const state = readState()
    const roots: { path: string; source: 'workspace' | 'directory' }[] = []
    if (state.skillDir.trim()) roots.push({ path: state.skillDir.trim(), source: 'directory' })
    if (state.workspace) roots.push({ path: state.workspace, source: 'workspace' })
    return listSkills(roots).map((skill) => ({
      name: skill.name,
      description: skill.description,
      source: skill.source === 'workspace' ? '工作区' : '技能目录'
    }))
  })

  ipcMain.handle('kernel:files', () => {
    const folder = readState().workspace
    if (!folder) return { ok: false as const, message: '还没有文件夹。' }
    return listWorkspaceFiles(folder)
  })

  ipcMain.handle('kernel:pulls', () => {
    const folder = readState().workspace
    if (!folder) return { ok: false as const, message: '还没有文件夹。' }
    return listPullRequests(folder)
  })

  ipcMain.handle('kernel:terminal', async (_event, raw: unknown) => {
    const body = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null
    const command = text(body?.command, 8_000)
    if (!command) return { ok: false as const, message: '命令是空的。' }
    const folder = readState().workspace
    if (!folder) return { ok: false as const, message: '还没有文件夹。' }
    const phrase = matchedSensitivePhrase(command, readState().sensitivePhrases)
    if (phrase && body?.confirm !== true) return { ok: false as const, message: `这条命令里有 ${phrase}`, needsConfirm: true, phrase }
    const ran = await runCommand(folder, command)
    if (!ran.ok) return { ok: false as const, message: ran.error }
    return { ok: true as const, exitCode: ran.exitCode, output: ran.output.slice(0, 20_000) }
  })

  ipcMain.handle('kernel:diff', (_event, raw: unknown) => {
    const folder = typeof raw === 'string' && raw.trim() ? raw.trim() : readState().workspace
    if (!folder) return { ok: false as const, message: '还没有文件夹。' }
    return gitNumstat(folder)
  })

  ipcMain.handle('kernel:stop', (_event, raw: unknown) => {
    const postId = typeof raw === 'string' ? text(raw, 80) ?? undefined : undefined
    stopRun(postId)
    return { ok: true as const }
  })

  ipcMain.handle('kernel:pick-file', async () => {
    const workspace = readState().workspace
    const parent = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
    const properties: Array<'openFile'> = ['openFile']
    const options = {
      title: '附加文件',
      defaultPath: workspace ?? undefined,
      properties
    }
    const result = parent ? await dialog.showOpenDialog(parent, options) : await dialog.showOpenDialog(options)
    const picked = result.filePaths[0]
    if (result.canceled || !picked) return { path: null as string | null }
    if (!workspace) return { path: picked }
    const relative = path.relative(workspace, picked)
    if (relative && !relative.startsWith('..') && !path.isAbsolute(relative)) return { path: relative }
    return { path: picked }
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
    const userTurnId = text(body?.userTurnId, 80) ?? `${turnId}-user`
    const mode = isSessionMode(body?.mode) ? body.mode : undefined
    const emit = (payload: KernelEvent) => {
      if (!event.sender.isDestroyed()) event.sender.send('kernel:event', payload)
    }
    let result: KernelResult = { ok: false, message: '没有连上模型接口。' }
    try {
      result = await runTurn({ postId, turnId, userTurnId, text: message, mode }, emit)
      return result
    } finally {
      if (!(result.ok && result.queued)) emit({ type: 'done', postId, turnId })
    }
  })

  ipcMain.handle('kernel:set-mode', (event, raw: unknown) => {
    const body = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null
    const postId = text(body?.postId, 80)
    if (!postId || !isSessionMode(body?.mode)) return { ok: false, message: '请求无效。' }
    const result = setSessionMode(postId, body.mode)
    if (result.ok && !event.sender.isDestroyed()) {
      const payload: KernelEvent = { type: 'mode', postId, mode: body.mode, note: result.message }
      event.sender.send('kernel:event', payload)
    }
    return result
  })

  ipcMain.handle('kernel:act', async (event, raw: unknown) => {
    const body = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null
    const postId = text(body?.postId, 80)
    const action = typeof body?.action === 'string' ? body.action : ''
    if (!postId) return { ok: false, message: '请求无效。' }
    const emit = (payload: KernelEvent) => {
      if (!event.sender.isDestroyed()) event.sender.send('kernel:event', payload)
    }
    if (action === 'build-here' || action === 'build-apart' || action === 'revise') {
      if (!isPlanAction(action)) return { ok: false, message: '请求无效。' }
      const planText = typeof body?.text === 'string' ? body.text.slice(0, 20_000) : ''
      const turnId = text(body?.turnId, 80)
      const userTurnId = text(body?.userTurnId, 80)
      if (!turnId || !userTurnId || planText.trim() === '') return { ok: false, message: '请求无效。' }
      let result: KernelResult = { ok: false, message: '没有连上模型接口。' }
      try {
        result = await startPlan({ postId, action, text: planText, turnId, userTurnId }, emit)
        return result
      } finally {
        if (!(result.ok && result.queued)) emit({ type: 'done', postId, turnId })
      }
    }
    if (action === 'debug-fixed' || action === 'debug-open') {
      const turnId = text(body?.turnId, 80)
      const userTurnId = text(body?.userTurnId, 80)
      if (!turnId || !userTurnId) return { ok: false, message: '请求无效。' }
      const choice = action === 'debug-fixed' ? 'fixed' : 'open'
      let result: KernelResult = { ok: false, message: '没有连上模型接口。' }
      try {
        result = await startDebugChoice({ postId, action: choice, turnId, userTurnId }, emit)
        return result
      } finally {
        if (!(result.ok && result.queued)) emit({ type: 'done', postId, turnId })
      }
    }
    if (action === 'apply-task') {
      const taskId = text(body?.taskId, 80)
      const turnId = text(body?.turnId, 80)
      const userTurnId = text(body?.userTurnId, 80)
      if (!taskId || !turnId || !userTurnId) return { ok: false, message: '请求无效。' }
      let result: KernelResult = { ok: false, message: '没有连上模型接口。' }
      try {
        result = await applyChildTask({ postId, taskId, turnId, userTurnId }, emit)
        return result
      } finally {
        if (!(result.ok && result.queued)) emit({ type: 'done', postId, turnId })
      }
    }
    if (action === 'discard-task') {
      const taskId = text(body?.taskId, 80)
      if (!taskId) return { ok: false, message: '请求无效。' }
      return discardChildTask(postId, taskId, emit)
    }
    return { ok: false, message: '请求无效。' }
  })

  ipcMain.handle('kernel:decide', (_event, raw: unknown) => {
    const body = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null
    const proposalId = text(body?.proposalId, 80)
    if (!proposalId || typeof body?.accept !== 'boolean') return { ok: false, message: '请求无效。' }
    const accepted = resolveProposal(proposalId, body.accept)
    return accepted ? { ok: true } : { ok: false, message: '这次修改已经处理过了。' }
  })
}
