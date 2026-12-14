import fs from 'fs'
import path from 'path'
import { pathEscapes, walkInside } from './files'

export type SkillHit = {
  name: string
  description: string
  file: string
  root: string
  source: 'workspace' | 'directory'
}

const maxSkillBytes = 64_000

export function listSkills(roots: { path: string; source: 'workspace' | 'directory' }[]): SkillHit[] {
  const byName = new Map<string, SkillHit>()
  for (const root of roots) collect(root.path, root.source, byName)
  return [...byName.values()].sort((left, right) => left.name.localeCompare(right.name))
}

export function readSkillByName(roots: { path: string; source: 'workspace' | 'directory' }[], name: string): { ok: true; text: string } | { ok: false; error: string } {
  const found = listSkills(roots).find((skill) => skill.name === name)
  if (!found) return { ok: false, error: '没有这个技能。' }
  let full: string
  try {
    full = fs.realpathSync(found.file)
  } catch {
    return { ok: false, error: '找不到这个技能。' }
  }
  if (pathEscapes(found.root, full)) return { ok: false, error: '找不到这个技能。' }
  let stat: fs.Stats
  try {
    stat = fs.statSync(full)
  } catch {
    return { ok: false, error: '找不到这个技能。' }
  }
  if (!stat.isFile() || stat.size > maxSkillBytes) return { ok: false, error: '这个技能读不了。' }
  const buffer = fs.readFileSync(full)
  if (buffer.includes(0)) return { ok: false, error: '这个技能读不了。' }
  return { ok: true, text: skillBody(buffer.toString('utf8')).slice(0, 20_000) }
}

function collect(root: string, source: 'workspace' | 'directory', into: Map<string, SkillHit>): void {
  let rootReal: string
  try {
    rootReal = fs.realpathSync(root)
    if (!fs.statSync(rootReal).isDirectory()) return
  } catch {
    return
  }
  walkInside(rootReal, (full) => {
    if (path.basename(full) !== 'SKILL.md') return
    let stat: fs.Stats
    try {
      stat = fs.statSync(full)
    } catch {
      return
    }
    if (!stat.isFile() || stat.size > maxSkillBytes) return
    const buffer = fs.readFileSync(full)
    if (buffer.includes(0)) return
    const text = buffer.toString('utf8')
    const parsed = parseSkill(text, fallbackName(rootReal, full))
    if (parsed.name === '' || parsed.name.length > 80) return
    into.set(parsed.name, { name: parsed.name, description: parsed.description.slice(0, 240), file: full, root: rootReal, source })
  })
}

function fallbackName(rootReal: string, file: string): string {
  const parent = path.dirname(file)
  if (parent === rootReal) return path.basename(rootReal)
  return path.basename(parent)
}

export function parseSkill(text: string, fallback: string): { name: string; description: string } {
  const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/)
  const front = match?.[1] ?? ''
  const body = match ? text.slice(match[0].length) : text
  const name = unquote(frontValue(front, 'name')) || fallback
  const described = frontValue(front, 'description')
  const description = described || firstParagraph(body)
  return { name: name.replace(/\s+/g, ' ').trim(), description: description.replace(/\s+/g, ' ').trim().slice(0, 240) }
}

function frontValue(front: string, key: string): string {
  const lines = front.split(/\r?\n/)
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]
    if (!line.startsWith(`${key}:`)) continue
    const value = line.slice(key.length + 1).trim()
    if (value !== '>' && value !== '>-' && value !== '|') return unquote(value)
    const folded: string[] = []
    for (let next = index + 1; next < lines.length; next += 1) {
      if (lines[next].trim() === '') break
      if (!/^\s/.test(lines[next])) break
      folded.push(lines[next].trim())
    }
    return folded.join(' ')
  }
  return ''
}

function unquote(value: string): string {
  const trimmed = value.trim()
  if ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'"))) {
    return trimmed.slice(1, -1).trim()
  }
  return trimmed
}

function firstParagraph(body: string): string {
  for (const line of body.split(/\r?\n/)) {
    const stripped = line.replace(/^#+\s*/, '').trim()
    if (stripped !== '') return stripped.slice(0, 180)
  }
  return ''
}

function skillBody(text: string): string {
  const match = text.match(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/)
  const body = match ? text.slice(match[0].length).trim() : text.trim()
  return body === '' ? text.trim() : body
}
