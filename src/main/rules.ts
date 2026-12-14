import { readWorkspaceFile } from './files'

export const rulesCap = 8_000

const names = ['GUAI.md', 'AGENTS.md'] as const

export function readRules(root: string, maxChars = rulesCap): string {
  const parts: string[] = []
  for (const name of names) {
    const read = readWorkspaceFile(root, name)
    if (!read.ok) continue
    const text = read.text.trim()
    if (text === '') continue
    parts.push(`## ${name}\n${text}`)
  }
  if (parts.length === 0) return ''
  const joined = parts.join('\n\n')
  if (joined.length <= maxChars) return joined
  return `${joined.slice(0, Math.max(0, maxChars - 1))}…`
}
