// One-shot flags: the interactive TUI does not exit, so a kernel call would wait until the timeout.
// Claude denies permission questions that have no terminal. Cursor skips its headless trust question.
// User arguments come after these flags, so they can override them. The prompt is one argument after `--`.

export const localAgentIds = ['claude', 'codex', 'cursor'] as const

export type LocalAgentId = (typeof localAgentIds)[number]

export type LocalAgentProfile = {
  id: LocalAgentId
  enabled: boolean
  command: string
  args: string
  model: string
}

type LocalAgentCatalogEntry = {
  id: LocalAgentId
  command: string
  launch: readonly string[]
  modelFlag: '--model'
}

export const localAgentCatalog: readonly LocalAgentCatalogEntry[] = [
  {
    id: 'claude',
    command: 'claude',
    launch: ['--print', '--permission-prompts', 'none'],
    modelFlag: '--model'
  },
  { id: 'codex', command: 'codex', launch: ['exec'], modelFlag: '--model' },
  { id: 'cursor', command: 'cursor-agent', launch: ['--print', '--trust'], modelFlag: '--model' }
]

const maxCommandLength = 8_192
const maxArgsLength = 8_192
const maxModelLength = 512
const maxPromptLength = 16_000

export function defaultLocalAgents(): LocalAgentProfile[] {
  return localAgentCatalog.map((entry) => ({ id: entry.id, enabled: false, command: '', args: '', model: '' }))
}

export function parseLocalAgents(
  value: unknown
): { ok: true; agents: LocalAgentProfile[] } | { ok: false; message: string } {
  if (!Array.isArray(value)) return { ok: false, message: '请求无效。' }
  const byId = new Map<LocalAgentId, LocalAgentProfile>()
  for (const item of value) {
    if (!item || typeof item !== 'object') return { ok: false, message: '请求无效。' }
    const record = item as Record<string, unknown>
    const id = localAgentId(record.id)
    if (!id) continue
    if (typeof record.enabled !== 'boolean') return { ok: false, message: '请求无效。' }
    const command = cleanCommand(record.command)
    if (!command.ok) return command
    const args = cleanArgs(record.args)
    if (!args.ok) return args
    const model = cleanModel(record.model)
    if (!model.ok) return model
    const tokens = tokenizeArgs(args.value)
    if (!tokens.ok) return tokens
    if (tokens.tokens.includes('--')) return { ok: false, message: '参数里不要写 --。提示词会加在它后面。' }
    if (model.value && tokens.tokens.some((token) => token === '--model' || token === '-m')) {
      return { ok: false, message: '模型写在模型一栏。参数里不要再写 --model。' }
    }
    byId.set(id, { id, enabled: record.enabled, command: command.value, args: args.value, model: model.value })
  }
  const agents = localAgentCatalog.map(
    (entry) => byId.get(entry.id) ?? { id: entry.id, enabled: false, command: '', args: '', model: '' }
  )
  return { ok: true, agents }
}

export function planLocalAgentCall(
  profile: LocalAgentProfile,
  prompt: string
): { ok: true; file: string; args: string[]; display: string } | { ok: false; message: string } {
  if (!profile.enabled) return { ok: false, message: '这个代理没有启用。' }
  const text = prompt.trim()
  if (text === '') return { ok: false, message: '提示词是空的。' }
  if (text.includes('\0')) return { ok: false, message: '提示词无效。' }
  if (text.length > maxPromptLength) return { ok: false, message: '提示词太长。' }
  const entry = localAgentCatalog.find((item) => item.id === profile.id)
  if (!entry) return { ok: false, message: '没有这个代理。' }
  const file = profile.command.trim() || entry.command
  const userArgs = tokenizeArgs(profile.args)
  if (!userArgs.ok) return userArgs
  if (userArgs.tokens.includes('--')) return { ok: false, message: '参数里不要写 --。提示词会加在它后面。' }
  if (profile.model && userArgs.tokens.some((token) => token === '--model' || token === '-m')) {
    return { ok: false, message: '模型写在模型一栏。参数里不要再写 --model。' }
  }
  const args = [
    ...entry.launch,
    ...userArgs.tokens,
    ...(profile.model ? [entry.modelFlag, profile.model] : []),
    '--',
    text
  ]
  return { ok: true, file, args, display: displayCommand(file, args) }
}

export function localAgentId(value: unknown): LocalAgentId | null {
  if (typeof value !== 'string') return null
  const folded = value.trim().toLowerCase()
  return localAgentIds.find((id) => id === folded) ?? null
}

export function tokenizeArgs(input: string): { ok: true; tokens: string[] } | { ok: false; message: string } {
  if (input.includes('\0')) return { ok: false, message: '参数里不能有空字符。' }
  if (input.length > maxArgsLength) return { ok: false, message: '参数太长。' }
  const tokens: string[] = []
  let current = ''
  let quote: '"' | "'" | null = null
  let started = false
  for (let index = 0; index < input.length; index += 1) {
    const char = input[index] ?? ''
    if (quote) {
      if (char === quote) {
        quote = null
        started = true
        continue
      }
      if (char === '\\' && quote === '"' && input[index + 1] === '"') {
        current += '"'
        index += 1
        continue
      }
      current += char
      continue
    }
    if (char === '"' || char === "'") {
      quote = char
      started = true
      continue
    }
    if (char === ' ' || char === '\t') {
      if (started) {
        tokens.push(current)
        current = ''
        started = false
      }
      continue
    }
    if (char === '\n' || char === '\r') return { ok: false, message: '参数请写在一行里。' }
    current += char
    started = true
  }
  if (quote) return { ok: false, message: '参数里的引号没有成对。' }
  if (started) tokens.push(current)
  return { ok: true, tokens }
}

function cleanCommand(value: unknown): { ok: true; value: string } | { ok: false; message: string } {
  if (typeof value !== 'string') return { ok: false, message: '请求无效。' }
  const command = value.trim()
  if (command.length > maxCommandLength) return { ok: false, message: '命令太长。' }
  if (/[\0\r\n&|;<>`$"]/.test(command)) return { ok: false, message: '命令只填写程序名或路径。' }
  if (command !== '' && isBareName(command) && /\s/.test(command)) {
    return { ok: false, message: '命令只填写程序名或路径。' }
  }
  if (command !== '' && !isBareName(command) && !isAbsolutePath(command)) {
    return { ok: false, message: '命令请填程序名，或绝对路径。' }
  }
  return { ok: true, value: command }
}

function cleanArgs(value: unknown): { ok: true; value: string } | { ok: false; message: string } {
  if (typeof value !== 'string') return { ok: false, message: '请求无效。' }
  const args = value.trim()
  const tokens = tokenizeArgs(args)
  if (!tokens.ok) return tokens
  return { ok: true, value: args }
}

function cleanModel(value: unknown): { ok: true; value: string } | { ok: false; message: string } {
  if (typeof value !== 'string') return { ok: false, message: '请求无效。' }
  const model = value.trim()
  if (model.length > maxModelLength) return { ok: false, message: '模型名称无效。' }
  if (model !== '' && (model.includes('\0') || /\s/.test(model) || model.startsWith('-'))) {
    return { ok: false, message: '模型名称无效。' }
  }
  return { ok: true, value: model }
}

function isBareName(command: string): boolean {
  return !command.includes('/') && !command.includes('\\') && !command.includes(':')
}

function isAbsolutePath(command: string): boolean {
  return /^[A-Za-z]:[\\/]/.test(command) || command.startsWith('\\\\') || command.startsWith('/')
}

function displayCommand(file: string, args: readonly string[]): string {
  const shown = args.map((arg, index) => {
    const text = index === args.length - 1 && arg.length > 500 ? `${arg.slice(0, 500)}…` : arg
    return quoteArg(text)
  })
  return [quoteArg(file), ...shown].join(' ')
}

function quoteArg(token: string): string {
  if (token === '' || /[\s"]/.test(token)) return `"${token.replace(/"/g, '\\"')}"`
  return token
}
