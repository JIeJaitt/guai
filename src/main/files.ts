import fs from 'fs'
import path from 'path'
import type { PatchLine } from '../shared/kernel'

export const maxFileBytes = 512_000

const skipDirs = new Set(['node_modules', '.git'])
const walkLimit = 8_000

export type FileText = {
  full: string
  display: string
  text: string
}

export type FileFailure = { ok: false; error: string }

export type SearchText = { ok: true; display: string; text: string } | FileFailure

export function pathEscapes(root: string, target: string): boolean {
  const relative = path.relative(root, target)
  return relative.startsWith('..') || path.isAbsolute(relative)
}

export function resolveInside(root: string, requestPath: string): { ok: true; full: string; display: string } | FileFailure {
  if (typeof requestPath !== 'string' || requestPath.includes('\0') || requestPath.trim() === '') {
    return { ok: false, error: '路径无效。' }
  }
  let rootReal: string
  try {
    rootReal = fs.realpathSync(root)
  } catch {
    return { ok: false, error: '工作区不存在。' }
  }
  if (!fs.statSync(rootReal).isDirectory()) return { ok: false, error: '工作区不是文件夹。' }

  const candidate = path.resolve(rootReal, requestPath)
  const parent = path.dirname(candidate)
  let parentReal: string
  try {
    parentReal = fs.realpathSync(parent)
  } catch {
    return { ok: false, error: '找不到这个路径。' }
  }
  if (pathEscapes(rootReal, parentReal)) return { ok: false, error: '只能动工作区里的文件。' }

  if (!fs.existsSync(candidate)) return { ok: false, error: '找不到这个文件。' }
  let full: string
  try {
    full = fs.realpathSync(candidate)
  } catch {
    return { ok: false, error: '找不到这个文件。' }
  }
  if (pathEscapes(rootReal, full)) return { ok: false, error: '只能动工作区里的文件。' }
  return { ok: true, full, display: path.relative(rootReal, full) }
}

export function readWorkspaceFile(root: string, requestPath: string): { ok: true } & FileText | FileFailure {
  const resolved = resolveInside(root, requestPath)
  if (!resolved.ok) return resolved
  let stat: fs.Stats
  try {
    stat = fs.statSync(resolved.full)
  } catch {
    return { ok: false, error: '找不到这个文件。' }
  }
  if (!stat.isFile()) return { ok: false, error: '这不是文件。' }
  if (stat.size > maxFileBytes) return { ok: false, error: '文件太大。' }
  const buffer = fs.readFileSync(resolved.full)
  if (buffer.includes(0)) return { ok: false, error: '这不是文本文件。' }
  return { ok: true, full: resolved.full, display: resolved.display, text: buffer.toString('utf8') }
}

export function walkInside(root: string, visit: (full: string, relativePath: string) => boolean | void): { ok: true } | FileFailure {
  let rootReal: string
  try {
    rootReal = fs.realpathSync(root)
  } catch {
    return { ok: false, error: '工作区不存在。' }
  }
  if (!fs.statSync(rootReal).isDirectory()) return { ok: false, error: '工作区不是文件夹。' }

  const seen = new Set<string>()
  const state = { n: 0, stop: false }
  const walk = (dirReal: string) => {
    if (state.stop || state.n > walkLimit) return
    if (seen.has(dirReal)) return
    seen.add(dirReal)
    let entries: fs.Dirent[]
    try {
      entries = fs.readdirSync(dirReal, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (state.stop || state.n > walkLimit) return
      if (entry.name === '.' || entry.name === '..') continue
      state.n += 1
      const full = path.join(dirReal, entry.name)
      let real: string
      try {
        real = fs.realpathSync(full)
      } catch {
        continue
      }
      if (pathEscapes(rootReal, real)) continue
      let stat: fs.Stats
      try {
        stat = fs.statSync(real)
      } catch {
        continue
      }
      if (stat.isDirectory()) {
        if (skipDirs.has(entry.name)) continue
        walk(real)
        continue
      }
      if (!stat.isFile()) continue
      const relativePath = path.relative(rootReal, real)
      if (visit(real, relativePath) === false) state.stop = true
    }
  }
  walk(rootReal)
  return { ok: true }
}

export function listWorkspaceFiles(root: string, limit = 300): { ok: true; paths: string[] } | { ok: false; message: string } {
  const paths: string[] = []
  const walked = walkInside(root, (_full, relativePath) => {
    paths.push(relativePath.split(path.sep).join('/'))
    if (paths.length >= limit) return false
  })
  if (!walked.ok) return { ok: false, message: walked.error }
  paths.sort((left, right) => left.localeCompare(right))
  return { ok: true, paths }
}

export function globWorkspace(root: string, pattern: string): SearchText {
  if (typeof pattern !== 'string' || pattern.includes('\0') || pattern.trim() === '' || pattern.length > 200) {
    return { ok: false, error: '要匹配的模式是空的。' }
  }
  const trimmed = pattern.trim()
  if (path.isAbsolute(trimmed) || trimmed.split(/[/\\]/).includes('..')) {
    return { ok: false, error: '只能搜工作区里的文件。' }
  }
  const regex = globToRegExp(trimmed)
  const matches: string[] = []
  const walked = walkInside(root, (_full, relativePath) => {
    const posix = relativePath.split(path.sep).join('/')
    if (regex.test(posix)) matches.push(relativePath)
    if (matches.length >= 200) return false
  })
  if (!walked.ok) return walked
  return { ok: true, display: trimmed, text: matches.length > 0 ? matches.join('\n') : '没有匹配。' }
}

export function grepWorkspace(root: string, pattern: string, requestPath?: string): SearchText {
  if (typeof pattern !== 'string' || pattern.includes('\0') || pattern === '' || pattern.length > 200) {
    return { ok: false, error: '要搜索的文字是空的。' }
  }
  let prefix = ''
  if (requestPath !== undefined && requestPath !== '') {
    const resolved = resolveInside(root, requestPath)
    if (!resolved.ok) return resolved
    prefix = resolved.display
  }
  const matches: string[] = []
  const walked = walkInside(root, (full, relativePath) => {
    if (prefix !== '' && relativePath !== prefix && !relativePath.startsWith(`${prefix}${path.sep}`)) return
    let stat: fs.Stats
    try {
      stat = fs.statSync(full)
    } catch {
      return
    }
    if (!stat.isFile() || stat.size > maxFileBytes) return
    const buffer = fs.readFileSync(full)
    if (buffer.includes(0)) return
    const lines = buffer.toString('utf8').split(/\r?\n/)
    for (let index = 0; index < lines.length; index += 1) {
      if (!lines[index].includes(pattern)) continue
      matches.push(`${relativePath}:${index + 1}:${lines[index].slice(0, 200)}`)
      if (matches.length >= 80) return false
    }
  })
  if (!walked.ok) return walked
  const text = matches.length > 0 ? matches.join('\n') : '没有匹配。'
  return { ok: true, display: pattern, text: text.slice(0, 20_000) }
}

export function resolveWriteTarget(
  root: string,
  requestPath: string
): { ok: true; full: string; display: string; exists: boolean } | FileFailure {
  if (typeof requestPath !== 'string' || requestPath.includes('\0') || requestPath.trim() === '') {
    return { ok: false, error: '路径无效。' }
  }
  let rootReal: string
  try {
    rootReal = fs.realpathSync(root)
  } catch {
    return { ok: false, error: '工作区不存在。' }
  }
  if (!fs.statSync(rootReal).isDirectory()) return { ok: false, error: '工作区不是文件夹。' }

  const candidate = path.resolve(rootReal, requestPath)
  if (pathEscapes(rootReal, candidate)) return { ok: false, error: '只能动工作区里的文件。' }

  let cursor = candidate
  while (!fs.existsSync(cursor)) {
    const parent = path.dirname(cursor)
    if (parent === cursor) return { ok: false, error: '找不到这个路径。' }
    cursor = parent
  }
  let ancestorReal: string
  try {
    ancestorReal = fs.realpathSync(cursor)
  } catch {
    return { ok: false, error: '找不到这个路径。' }
  }
  if (pathEscapes(rootReal, ancestorReal)) return { ok: false, error: '只能动工作区里的文件。' }

  if (!fs.existsSync(candidate)) {
    return { ok: true, full: candidate, display: path.relative(rootReal, candidate), exists: false }
  }
  let full: string
  try {
    full = fs.realpathSync(candidate)
  } catch {
    return { ok: false, error: '找不到这个文件。' }
  }
  if (pathEscapes(rootReal, full)) return { ok: false, error: '只能动工作区里的文件。' }
  if (!fs.statSync(full).isFile()) return { ok: false, error: '这不是文件。' }
  return { ok: true, full, display: path.relative(rootReal, full), exists: true }
}

export function previewWrite(
  root: string,
  requestPath: string,
  content: string
): { ok: true; display: string; lines: PatchLine[] } | FileFailure {
  if (content.includes('\0')) return { ok: false, error: '这不是文本文件。' }
  if (Buffer.byteLength(content) > maxFileBytes) return { ok: false, error: '文件太大。' }
  const target = resolveWriteTarget(root, requestPath)
  if (!target.ok) return target
  const before = target.exists ? fs.readFileSync(target.full) : Buffer.alloc(0)
  if (before.includes(0)) return { ok: false, error: '这不是文本文件。' }
  const previous = before.toString('utf8')
  if (previous.replace(/\r\n/g, '\n') === content.replace(/\r\n/g, '\n')) return { ok: false, error: '内容没有变化。' }
  return { ok: true, display: target.display, lines: diffLines(previous, content) }
}

export function commitWrite(root: string, requestPath: string, content: string): { ok: true } | FileFailure {
  if (content.includes('\0')) return { ok: false, error: '这不是文本文件。' }
  if (Buffer.byteLength(content) > maxFileBytes) return { ok: false, error: '文件太大。' }
  const target = resolveWriteTarget(root, requestPath)
  if (!target.ok) return target
  fs.mkdirSync(path.dirname(target.full), { recursive: true })
  const checked = resolveWriteTarget(root, requestPath)
  if (!checked.ok) return checked
  fs.writeFileSync(checked.full, content, 'utf8')
  return { ok: true }
}

export function applyReplacement(
  content: string,
  oldString: string,
  newString: string
): { ok: true; next: string; lines: PatchLine[] } | FileFailure {
  if (oldString === '') return { ok: false, error: '要替换的原文是空的。' }
  const crlf = content.includes('\r\n')
  const text = content.replace(/\r\n/g, '\n')
  const oldText = oldString.replace(/\r\n/g, '\n')
  const newText = newString.replace(/\r\n/g, '\n')
  if (oldText === newText) return { ok: false, error: '替换前后一样。' }

  const start = text.indexOf(oldText)
  if (start < 0) return { ok: false, error: '原文对不上，没有写入。' }
  if (text.indexOf(oldText, start + oldText.length) >= 0) return { ok: false, error: '这段原文出现了多次，没有写入。' }

  const nextLf = text.slice(0, start) + newText + text.slice(start + oldText.length)
  const lineStart = text.lastIndexOf('\n', start - 1) + 1
  const endOfMatch = start + oldText.length
  const lineEndBreak = text.indexOf('\n', endOfMatch)
  const lineEnd = lineEndBreak === -1 ? text.length : lineEndBreak
  const newBlock = text.slice(lineStart, start) + newText + text.slice(endOfMatch, lineEnd)
  const firstLine = text.slice(0, start).split('\n').length - 1
  const lastLine = text.slice(0, endOfMatch).split('\n').length - 1
  const sourceLines = text.split('\n')
  const lines: PatchLine[] = [
    ...sourceLines.slice(Math.max(0, firstLine - 2), firstLine).map((line) => ({ kind: 'ctx' as const, text: line })),
    ...sourceLines.slice(firstLine, lastLine + 1).map((line) => ({ kind: 'del' as const, text: line })),
    ...newBlock.split('\n').map((line) => ({ kind: 'add' as const, text: line })),
    ...sourceLines.slice(lastLine + 1, lastLine + 3).map((line) => ({ kind: 'ctx' as const, text: line }))
  ]
  return { ok: true, next: crlf ? nextLf.replace(/\n/g, '\r\n') : nextLf, lines }
}

export function commitEdit(root: string, requestPath: string, oldString: string, newString: string): { ok: true } | FileFailure {
  const current = readWorkspaceFile(root, requestPath)
  if (!current.ok) return current
  const applied = applyReplacement(current.text, oldString, newString)
  if (!applied.ok) return applied
  fs.writeFileSync(current.full, applied.next, 'utf8')
  return { ok: true }
}

function globToRegExp(pattern: string): RegExp {
  const source = pattern.replace(/\\/g, '/').replace(/^\.\//, '')
  let regex = ''
  for (let i = 0; i < source.length; i += 1) {
    const char = source[i]
    if (char === '*') {
      if (source[i + 1] === '*') {
        if (source[i + 2] === '/') {
          regex += '(?:.*/)*'
          i += 2
        } else {
          regex += '.*'
          i += 1
        }
      } else {
        regex += '[^/]*'
      }
      continue
    }
    if (char === '?') {
      regex += '[^/]'
      continue
    }
    regex += char.replace(/[.+^${}()|[\]\\]/g, '\\$&')
  }
  return new RegExp(`^${regex}$`, process.platform === 'win32' ? 'i' : '')
}

function diffLines(before: string, after: string): PatchLine[] {
  const oldLines = before === '' ? [] : before.replace(/\r\n/g, '\n').split('\n')
  const newLines = after === '' ? [] : after.replace(/\r\n/g, '\n').split('\n')
  if (oldLines.length === 0) {
    const added: PatchLine[] = newLines.slice(0, 80).map((text) => ({ kind: 'add', text }))
    if (newLines.length > 80) added.push({ kind: 'ctx', text: '…' })
    return added
  }
  if (oldLines.length * newLines.length > 160_000) {
    return [
      { kind: 'del', text: `旧文件 ${oldLines.length} 行` },
      ...newLines.slice(0, 40).map((text) => ({ kind: 'add' as const, text })),
      { kind: 'ctx', text: '差异较大，只显示开头。' }
    ]
  }
  const n = oldLines.length
  const m = newLines.length
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0))
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      dp[i][j] = oldLines[i] === newLines[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1])
    }
  }
  const lines: PatchLine[] = []
  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (oldLines[i] === newLines[j]) {
      lines.push({ kind: 'ctx', text: oldLines[i] })
      i += 1
      j += 1
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      lines.push({ kind: 'del', text: oldLines[i] })
      i += 1
    } else {
      lines.push({ kind: 'add', text: newLines[j] })
      j += 1
    }
  }
  while (i < n) lines.push({ kind: 'del', text: oldLines[i++] })
  while (j < m) lines.push({ kind: 'add', text: newLines[j++] })
  return collapseContext(lines).slice(0, 160)
}

function collapseContext(lines: PatchLine[]): PatchLine[] {
  const keep = new Set<number>()
  lines.forEach((line, index) => {
    if (line.kind === 'ctx') return
    for (let i = index - 2; i <= index + 2; i += 1) if (i >= 0 && i < lines.length) keep.add(i)
  })
  const result: PatchLine[] = []
  let skipped = false
  lines.forEach((line, index) => {
    if (!keep.has(index)) {
      skipped = true
      return
    }
    if (skipped) {
      result.push({ kind: 'ctx', text: '…' })
      skipped = false
    }
    result.push(line)
  })
  return result
}
