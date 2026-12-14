import { app, safeStorage } from 'electron'
import fs from 'fs'
import path from 'path'
import { completionsUrl, sensitivePhrases, type KernelState } from '../shared/kernel'

const defaultBaseUrl = 'https://api.deepseek.com'
const defaultModel = 'deepseek-chat'

type Disk = {
  baseUrl?: string
  model?: string
  key?: string
  workspace?: string
  skillDir?: string
  sensitive?: string[]
}

function filePath(): string {
  return path.join(app.getPath('userData'), 'settings.json')
}

export function sessionsDir(): string {
  return path.join(app.getPath('userData'), 'sessions')
}

function load(): Disk {
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath(), 'utf8')) as unknown
    if (!parsed || typeof parsed !== 'object') return {}
    return parsed as Disk
  } catch {
    return {}
  }
}

function save(disk: Disk): void {
  const target = filePath()
  fs.mkdirSync(path.dirname(target), { recursive: true })
  fs.writeFileSync(target, JSON.stringify(disk), 'utf8')
}

function workspaceIfPresent(value: string | undefined): string | null {
  if (!value) return null
  try {
    return fs.statSync(value).isDirectory() ? value : null
  } catch {
    return null
  }
}

function phrasesOf(disk: Disk): string[] {
  if (!Array.isArray(disk.sensitive)) return [...sensitivePhrases]
  const cleaned: string[] = []
  for (const item of disk.sensitive) {
    if (typeof item !== 'string') continue
    const trimmed = item.trim()
    if (trimmed === '' || trimmed.length > 80 || cleaned.includes(trimmed)) continue
    cleaned.push(trimmed)
    if (cleaned.length >= 30) break
  }
  return cleaned.length > 0 ? cleaned : [...sensitivePhrases]
}

export function readState(): KernelState {
  const disk = load()
  const baseUrl = typeof disk.baseUrl === 'string' && disk.baseUrl.trim() ? disk.baseUrl.trim() : defaultBaseUrl
  const model = typeof disk.model === 'string' && disk.model.trim() ? disk.model.trim() : defaultModel
  return {
    baseUrl,
    model,
    hasKey: readKey() !== null,
    workspace: workspaceIfPresent(disk.workspace),
    skillDir: typeof disk.skillDir === 'string' ? disk.skillDir : '',
    sensitivePhrases: phrasesOf(disk)
  }
}

export function readKey(): string | null {
  const encoded = load().key
  if (!encoded || !safeStorage.isEncryptionAvailable()) return null
  try {
    const key = safeStorage.decryptString(Buffer.from(encoded, 'base64'))
    return key.trim() ? key : null
  } catch {
    return null
  }
}

export function saveApi(input: { baseUrl: string; model: string; key?: string }): { ok: true; state: KernelState } | { ok: false; message: string } {
  const baseUrl = input.baseUrl.trim()
  const model = input.model.trim()
  if (!completionsUrl(baseUrl)) return { ok: false, message: '接口地址只接受 http 或 https。' }
  if (model === '' || model.length > 80) return { ok: false, message: '模型名称无效。' }
  const disk = load()
  disk.baseUrl = baseUrl
  disk.model = model
  if (input.key !== undefined) {
    const key = input.key.trim()
    if (key.length > 500) return { ok: false, message: '密钥太长。' }
    if (!safeStorage.isEncryptionAvailable()) return { ok: false, message: '这台电脑现在不能安全保存密钥。' }
    disk.key = safeStorage.encryptString(key).toString('base64')
  }
  save(disk)
  return { ok: true, state: readState() }
}

export function saveWorkspace(folder: string): KernelState {
  const disk = load()
  disk.workspace = folder
  save(disk)
  return readState()
}

export function saveSensitive(text: string): { ok: true; state: KernelState } | { ok: false; message: string } {
  if (text.length > 4_000) return { ok: false, message: '名单太长。' }
  const disk = load()
  disk.sensitive = phrasesOf({ sensitive: text.split(/\r?\n/) })
  save(disk)
  return { ok: true, state: readState() }
}

export function saveSkillDir(dir: string): { ok: true; state: KernelState } | { ok: false; message: string } {
  const trimmed = dir.trim()
  if (trimmed.length > 300) return { ok: false, message: '路径太长。' }
  if (trimmed !== '') {
    try {
      if (!fs.statSync(trimmed).isDirectory()) return { ok: false, message: '技能目录不是文件夹。' }
    } catch {
      return { ok: false, message: '找不到这个目录。' }
    }
  }
  const disk = load()
  disk.skillDir = trimmed
  save(disk)
  return { ok: true, state: readState() }
}
