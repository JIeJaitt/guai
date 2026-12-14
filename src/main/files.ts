import fs from 'fs'
import path from 'path'
import type { PatchLine } from '../shared/kernel'

const maxBytes = 512_000

export type FileText = {
  full: string
  display: string
  text: string
}

export type FileFailure = { ok: false; error: string }

function escapes(root: string, target: string): boolean {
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
  if (escapes(rootReal, parentReal)) return { ok: false, error: '只能动工作区里的文件。' }

  if (!fs.existsSync(candidate)) return { ok: false, error: '找不到这个文件。' }
  let full: string
  try {
    full = fs.realpathSync(candidate)
  } catch {
    return { ok: false, error: '找不到这个文件。' }
  }
  if (escapes(rootReal, full)) return { ok: false, error: '只能动工作区里的文件。' }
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
  if (stat.size > maxBytes) return { ok: false, error: '文件太大。' }
  const buffer = fs.readFileSync(resolved.full)
  if (buffer.includes(0)) return { ok: false, error: '这不是文本文件。' }
  return { ok: true, full: resolved.full, display: resolved.display, text: buffer.toString('utf8') }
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
