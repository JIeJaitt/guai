import { app, safeStorage } from 'electron'
import fs from 'fs'
import path from 'path'
import {
  applyDrafts,
  defaultBaseUrl,
  defaultModel,
  parseApiDrafts,
  parseRetry,
  settleApiProfiles,
  toPublicProfiles,
  type ApiDraft,
  type ApiKind,
  type StoredApiProfile
} from '../shared/apis'
import { defaultLocalAgents, parseLocalAgents, type LocalAgentProfile } from '../shared/agents'
import { completionsUrl, sensitivePhrases, type KernelState } from '../shared/kernel'

type Disk = {
  baseUrl?: string
  model?: string
  key?: string
  workspace?: string
  skillDir?: string
  sensitive?: string[]
  agents?: unknown
  apis?: unknown
  retry?: unknown
}

function filePath(): string {
  return path.join(app.getPath('userData'), 'settings.json')
}

export function userDataDir(): string {
  return app.getPath('userData')
}

export function sessionsDir(): string {
  return path.join(userDataDir(), 'sessions')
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
  const profiles = materialize(disk)
  const active = profiles.find((profile) => profile.kind === 'llm' && profile.enabled) ?? profiles.find((profile) => profile.kind === 'llm')
  return {
    baseUrl: active?.baseUrl || defaultBaseUrl,
    model: active?.model || defaultModel,
    hasKey: decryptKey(active?.key ?? disk.key) !== null,
    workspace: workspaceIfPresent(disk.workspace),
    skillDir: typeof disk.skillDir === 'string' ? disk.skillDir : '',
    sensitivePhrases: phrasesOf(disk),
    agents: agentsOf(disk),
    apis: toPublicProfiles(profiles),
    retry: parseRetry(disk.retry)
  }
}

export function readKey(): string | null {
  const disk = load()
  const profiles = materialize(disk)
  const active = profiles.find((profile) => profile.kind === 'llm' && profile.enabled)
  return decryptKey(active?.key ?? disk.key)
}

function decryptKey(encoded: string | undefined): string | null {
  if (!encoded || !safeStorage.isEncryptionAvailable()) return null
  try {
    const key = safeStorage.decryptString(Buffer.from(encoded, 'base64'))
    return key.trim() ? key : null
  } catch {
    return null
  }
}

function materialize(disk: Disk): StoredApiProfile[] {
  return settleApiProfiles(disk.apis, {
    baseUrl: disk.baseUrl,
    model: disk.model,
    key: disk.key
  })
}

function writeProfiles(disk: Disk, profiles: StoredApiProfile[]): void {
  disk.apis = profiles
  const active = profiles.find((profile) => profile.kind === 'llm' && profile.enabled)
  if (!active) return
  disk.baseUrl = active.baseUrl
  disk.model = active.model
  if (active.key) disk.key = active.key
  else delete disk.key
}

export function saveApi(input: { baseUrl: string; model: string; key?: string }): { ok: true; state: KernelState } | { ok: false; message: string } {
  const baseUrl = input.baseUrl.trim()
  const model = input.model.trim()
  if (!completionsUrl(baseUrl)) return { ok: false, message: '接口地址只接受 http 或 https。' }
  if (model === '' || model.length > 80) return { ok: false, message: '模型名称无效。' }
  const disk = load()
  const profiles = materialize(disk)
  const active = profiles.find((profile) => profile.kind === 'llm' && profile.enabled)
  if (!active) return { ok: false, message: '还没有使用中的语言模型。' }
  active.baseUrl = baseUrl
  active.model = model
  if (input.key !== undefined && input.key.trim() !== '') {
    const key = input.key.trim()
    if (key.length > 500) return { ok: false, message: '密钥太长。' }
    if (!safeStorage.isEncryptionAvailable()) return { ok: false, message: '这台电脑现在不能安全保存密钥。' }
    active.key = safeStorage.encryptString(key).toString('base64')
  }
  writeProfiles(disk, settleApiProfiles(profiles))
  save(disk)
  return { ok: true, state: readState() }
}

export function saveApis(kind: ApiKind, value: unknown): { ok: true; state: KernelState } | { ok: false; message: string } {
  const parsed = parseApiDrafts(kind, value)
  if (!parsed.ok) return parsed
  const disk = load()
  return commitProfiles(disk, materialize(disk), kind, parsed.drafts)
}

export function saveRetry(value: unknown): { ok: true; state: KernelState } | { ok: false; message: string } {
  const disk = load()
  disk.retry = parseRetry(value)
  save(disk)
  return { ok: true, state: readState() }
}

function commitProfiles(
  disk: Disk,
  existing: StoredApiProfile[],
  kind: ApiKind,
  drafts: ApiDraft[]
): { ok: true; state: KernelState } | { ok: false; message: string } {
  if (drafts.some((draft) => draft.key) && !safeStorage.isEncryptionAvailable()) {
    return { ok: false, message: '这台电脑现在不能安全保存密钥。' }
  }
  const profiles = applyDrafts(existing, kind, drafts, (key) => safeStorage.encryptString(key).toString('base64'))
  writeProfiles(disk, profiles)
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

export function saveAgents(value: unknown): { ok: true; state: KernelState } | { ok: false; message: string } {
  const parsed = parseLocalAgents(value)
  if (!parsed.ok) return parsed
  const disk = load()
  disk.agents = parsed.agents
  save(disk)
  return { ok: true, state: readState() }
}

function agentsOf(disk: Disk): LocalAgentProfile[] {
  if (disk.agents === undefined) return defaultLocalAgents()
  const parsed = parseLocalAgents(disk.agents)
  return parsed.ok ? parsed.agents : defaultLocalAgents()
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
