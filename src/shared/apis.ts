// One enabled profile per kind is the one a later call would use.
// Chat reads the enabled LLM profile. The other kinds are stored until those calls exist.

export const apiKinds = ['llm', 'image', 'decision', 'embedding', 'rerank'] as const

export type ApiKind = (typeof apiKinds)[number]

export type ApiProfile = {
  id: string
  kind: ApiKind
  name: string
  baseUrl: string
  model: string
  enabled: boolean
  hasKey: boolean
}

export type ApiDraft = {
  id: string
  name: string
  baseUrl: string
  model: string
  enabled: boolean
  key?: string
}

export type StoredApiProfile = {
  id: string
  kind: ApiKind
  name: string
  baseUrl: string
  model: string
  enabled: boolean
  key?: string
}

export type RetryPolicy = {
  attempts: number
  seconds: number
}

export const defaultLlmId = 'llm-default'
export const defaultBaseUrl = 'https://api.deepseek.com'
export const defaultModel = 'deepseek-chat'
export const defaultRetry: RetryPolicy = { attempts: 0, seconds: 2 }

const maxPerKind = 12

export function isApiKind(value: unknown): value is ApiKind {
  return typeof value === 'string' && (apiKinds as readonly string[]).includes(value)
}

export function httpUrl(value: string): boolean {
  try {
    const url = new URL(value.trim())
    return url.protocol === 'http:' || url.protocol === 'https:'
  } catch {
    return false
  }
}

export function activeProfile(profiles: readonly ApiProfile[], kind: ApiKind): ApiProfile | null {
  return profiles.find((profile) => profile.kind === kind && profile.enabled) ?? null
}

export function parseRetry(value: unknown): RetryPolicy {
  const record = value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
  const attempts = typeof record.attempts === 'number' && Number.isInteger(record.attempts) ? record.attempts : defaultRetry.attempts
  const seconds = typeof record.seconds === 'number' && Number.isInteger(record.seconds) ? record.seconds : defaultRetry.seconds
  return {
    attempts: Math.min(3, Math.max(0, attempts)),
    seconds: Math.min(30, Math.max(1, seconds))
  }
}

export function parseApiDrafts(kind: ApiKind, value: unknown): { ok: true; drafts: ApiDraft[] } | { ok: false; message: string } {
  if (!Array.isArray(value)) return { ok: false, message: '接口列表无效。' }
  if (value.length > maxPerKind) return { ok: false, message: '同一类最多 12 份。' }
  if (kind === 'llm' && value.length === 0) return { ok: false, message: '至少留一份语言模型。' }
  const drafts: ApiDraft[] = []
  const seen = new Set<string>()
  for (const item of value) {
    const parsed = parseDraft(item, seen)
    if (!parsed.ok) return parsed
    drafts.push(parsed.draft)
  }
  return { ok: true, drafts }
}

function parseDraft(value: unknown, seen: Set<string>): { ok: true; draft: ApiDraft } | { ok: false; message: string } {
  const record = value && typeof value === 'object' ? (value as Record<string, unknown>) : null
  if (!record) return { ok: false, message: '有一份接口格式不对。' }
  const id = typeof record.id === 'string' ? record.id.trim() : ''
  if (!/^[0-9a-zA-Z-]{8,64}$/.test(id)) return { ok: false, message: '有一份接口的编号无效。' }
  if (seen.has(id)) return { ok: false, message: '有两份接口用了同一个编号。' }
  seen.add(id)
  const name = typeof record.name === 'string' ? record.name.trim() : ''
  if (name === '' || name.length > 40) return { ok: false, message: '名称要在 1 到 40 个字之间。' }
  const baseUrl = typeof record.baseUrl === 'string' ? record.baseUrl.trim() : ''
  if (!httpUrl(baseUrl) || baseUrl.length > 300) return { ok: false, message: '接口地址只接受 http 或 https。' }
  const model = typeof record.model === 'string' ? record.model.trim() : ''
  if (model === '' || model.length > 80) return { ok: false, message: '模型名称无效。' }
  const draft: ApiDraft = {
    id,
    name,
    baseUrl,
    model,
    enabled: record.enabled === true
  }
  if (typeof record.key === 'string' && record.key.trim() !== '') {
    if (record.key.trim().length > 500) return { ok: false, message: '密钥太长。' }
    draft.key = record.key.trim()
  }
  return { ok: true, draft }
}

export function settleApiProfiles(
  value: unknown,
  fallback?: { baseUrl?: string; model?: string; key?: string }
): StoredApiProfile[] {
  const parsed: StoredApiProfile[] = []
  if (Array.isArray(value)) {
    const seen = new Set<string>()
    for (const item of value) {
      const profile = storedProfile(item, seen)
      if (profile) parsed.push(profile)
    }
  }
  const settled: StoredApiProfile[] = []
  for (const kind of apiKinds) {
    const rows = parsed.filter((profile) => profile.kind === kind).slice(0, maxPerKind)
    if (kind === 'llm' && rows.length === 0) {
      settled.push(fallbackLlm(fallback))
      continue
    }
    if (rows.length === 0) continue
    const enabledId = rows.find((profile) => profile.enabled)?.id ?? rows[0].id
    for (const row of rows) settled.push({ ...row, enabled: row.id === enabledId })
  }
  return settled
}

function fallbackLlm(fallback?: { baseUrl?: string; model?: string; key?: string }): StoredApiProfile {
  const baseUrl = fallback?.baseUrl?.trim() && httpUrl(fallback.baseUrl) ? fallback.baseUrl.trim() : defaultBaseUrl
  const model = fallback?.model?.trim() && fallback.model.trim().length <= 80 ? fallback.model.trim() : defaultModel
  const profile: StoredApiProfile = {
    id: defaultLlmId,
    kind: 'llm',
    name: 'DeepSeek',
    baseUrl,
    model,
    enabled: true
  }
  if (fallback?.key) profile.key = fallback.key
  return profile
}

function storedProfile(value: unknown, seen: Set<string>): StoredApiProfile | null {
  const record = value && typeof value === 'object' ? (value as Record<string, unknown>) : null
  if (!record || !isApiKind(record.kind)) return null
  const id = typeof record.id === 'string' ? record.id.trim() : ''
  if (!/^[0-9a-zA-Z-]{8,64}$/.test(id) || seen.has(id)) return null
  const name = typeof record.name === 'string' ? record.name.trim() : ''
  const baseUrl = typeof record.baseUrl === 'string' ? record.baseUrl.trim() : ''
  const model = typeof record.model === 'string' ? record.model.trim() : ''
  if (name === '' || name.length > 40 || !httpUrl(baseUrl) || baseUrl.length > 300 || model === '' || model.length > 80) return null
  seen.add(id)
  const profile: StoredApiProfile = {
    id,
    kind: record.kind,
    name,
    baseUrl,
    model,
    enabled: record.enabled === true
  }
  if (typeof record.key === 'string' && record.key.length > 0 && record.key.length <= 8_000) profile.key = record.key
  return profile
}

export function toPublicProfiles(profiles: readonly StoredApiProfile[]): ApiProfile[] {
  return profiles.map((profile) => ({
    id: profile.id,
    kind: profile.kind,
    name: profile.name,
    baseUrl: profile.baseUrl,
    model: profile.model,
    enabled: profile.enabled,
    hasKey: Boolean(profile.key)
  }))
}

export function applyDrafts(existing: readonly StoredApiProfile[], kind: ApiKind, drafts: readonly ApiDraft[], encrypt: (key: string) => string): StoredApiProfile[] {
  const kept = existing.filter((profile) => profile.kind !== kind)
  const next = drafts.map((draft) => {
    const previous = existing.find((profile) => profile.id === draft.id)
    const profile: StoredApiProfile = {
      id: draft.id,
      kind,
      name: draft.name,
      baseUrl: draft.baseUrl,
      model: draft.model,
      enabled: draft.enabled,
      key: draft.key ? encrypt(draft.key) : previous?.key
    }
    if (!profile.key) delete profile.key
    return profile
  })
  return settleApiProfiles([...kept, ...next])
}
