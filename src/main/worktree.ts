import { spawnSync } from 'child_process'
import crypto from 'crypto'
import fs from 'fs'
import path from 'path'
import { commitWrite, readWorkspaceFile, resolveWriteTarget } from './files'
import { parseNumstat } from './git'

export const notRepoMessage = '这个文件夹不是 Git 仓库，多任务停在这里。没有复制目录。'

export const notRepoApartMessage = '这个文件夹不是 Git 仓库，所以不能分开做。没有复制目录。'

export type WorktreeFile = {
  path: string
  status: 'A' | 'M' | 'D'
  before: string
  after: string
}

type GitOk = { ok: true; stdout: string }
type GitFail = { ok: false; stdout: string; stderr: string }

function git(cwd: string, args: string[]): GitOk | GitFail {
  const result = spawnSync('git', args, {
    cwd,
    timeout: 30_000,
    encoding: 'utf8',
    windowsHide: true,
    maxBuffer: 4_000_000
  })
  if (result.error || result.status !== 0) {
    const stderr = `${result.stderr ?? ''}\n${result.stdout ?? ''}\n${result.error?.message ?? ''}`.trim()
    return { ok: false, stdout: result.stdout ?? '', stderr }
  }
  return { ok: true, stdout: result.stdout ?? '' }
}

export function repoKey(realPath: string): string {
  return crypto.createHash('sha256').update(realPath).digest('hex').slice(0, 16)
}

export function taskSlug(id: string): string {
  const cleaned = id.replace(/[^A-Za-z0-9._-]/g, '').slice(0, 48)
  if (cleaned.length > 0) return cleaned
  return crypto.createHash('sha256').update(id).digest('hex').slice(0, 12)
}

export function branchName(id: string): string {
  return `guai/${taskSlug(id)}`
}

export function worktreeDestination(userData: string, repoReal: string, id: string): string {
  return path.join(userData, 'worktrees', repoKey(repoReal), taskSlug(id))
}

export function isGitWorkTree(root: string): boolean {
  let cwd = root
  try {
    cwd = fs.realpathSync(root)
    if (!fs.statSync(cwd).isDirectory()) return false
  } catch {
    return false
  }
  const result = git(cwd, ['rev-parse', '--is-inside-work-tree'])
  return result.ok && result.stdout.trim() === 'true'
}

export function addWorktree(
  repo: string,
  id: string,
  dest: string
): { ok: true; branch: string; base: string; dest: string } | { ok: false; message: string } {
  if (!isGitWorkTree(repo)) return { ok: false, message: notRepoMessage }
  let repoReal: string
  try {
    repoReal = fs.realpathSync(repo)
  } catch {
    return { ok: false, message: notRepoMessage }
  }
  if (fs.existsSync(dest)) return { ok: false, message: '这个子任务的路径已经存在。' }
  const head = git(repoReal, ['rev-parse', 'HEAD'])
  if (!head.ok) return { ok: false, message: '读不到 HEAD。' }
  const branch = branchName(id)
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  const added = git(repoReal, ['worktree', 'add', '-b', branch, dest, 'HEAD'])
  if (!added.ok) {
    fs.rmSync(dest, { recursive: true, force: true })
    const detail = added.stderr.replace(/\s+/g, ' ').slice(0, 240)
    return { ok: false, message: detail || '这个子任务的分支或路径已经存在。' }
  }
  return { ok: true, branch, base: head.stdout.trim(), dest }
}

function branchCheckedOut(repo: string, branch: string): boolean {
  const listed = git(repo, ['worktree', 'list', '--porcelain'])
  if (!listed.ok) return true
  return listed.stdout.split(/\r?\n/).some((line) => line.trim() === `branch refs/heads/${branch}`)
}

export function removeWorktree(repo: string, dest: string, branch: string): { ok: true } | { ok: false; message: string } {
  let repoReal: string
  try {
    repoReal = fs.realpathSync(repo)
  } catch {
    return { ok: false, message: '找不到仓库。' }
  }
  const removed = git(repoReal, ['worktree', 'remove', '--force', dest])
  if (!removed.ok) {
    const detail = removed.stderr.replace(/\s+/g, ' ').slice(0, 240)
    return { ok: false, message: detail || '删不掉这个检出。' }
  }
  if (!branchCheckedOut(repoReal, branch)) {
    const deleted = git(repoReal, ['branch', '-d', branch])
    if (!deleted.ok && !/checked out/i.test(deleted.stderr)) git(repoReal, ['branch', '-D', branch])
  }
  return { ok: true }
}

export function worktreeStat(worktree: string, base: string): string {
  const result = git(worktree, ['diff', '--numstat', base])
  const listed = git(worktree, ['ls-files', '--others', '--exclude-standard'])
  const parts: string[] = []
  if (result.ok) {
    for (const file of parseNumstat(result.stdout).slice(0, 8)) parts.push(`${file.path} +${file.add} -${file.del}`)
  }
  if (listed.ok) {
    for (const line of listed.stdout.split(/\r?\n/)) {
      if (line.trim() === '') continue
      parts.push(`${line.trim()} 新文件`)
      if (parts.length >= 8) break
    }
  }
  if (parts.length === 0) return '没有改动'
  return parts.join('，')
}

function sameText(left: string, right: string): boolean {
  return left.replace(/\r\n/g, '\n') === right.replace(/\r\n/g, '\n')
}

function showAt(repo: string, base: string, relativePath: string): string | null {
  const spec = `${base}:${relativePath.split(path.sep).join('/')}`
  const result = git(repo, ['show', spec])
  if (!result.ok) return null
  return result.stdout
}

export function worktreeFiles(worktree: string, base: string): { ok: true; files: WorktreeFile[] } | { ok: false; message: string } {
  let root: string
  try {
    root = fs.realpathSync(worktree)
  } catch {
    return { ok: false, message: '找不到这个检出。' }
  }
  const named = git(root, ['diff', '--name-status', '--relative', base])
  if (!named.ok) return { ok: false, message: '读不到这个检出的差异。' }
  const files: WorktreeFile[] = []
  const seen = new Set<string>()
  for (const line of named.stdout.split(/\r?\n/)) {
    if (line.trim() === '') continue
    const parts = line.split('\t')
    const status = parts[0] ?? ''
    if (status.startsWith('R') || status.startsWith('C')) {
      const from = parts[1]
      const to = parts[2]
      if (from) files.push(deletedFile(root, base, from))
      if (to) {
        const added = addedOrModified(root, base, to, 'A')
        if (added) files.push(added)
      }
      continue
    }
    const relative = parts[1]
    if (!relative) continue
    if (status === 'D') {
      files.push(deletedFile(root, base, relative))
      seen.add(relative)
      continue
    }
    const kind = status === 'A' ? 'A' : 'M'
    const row = addedOrModified(root, base, relative, kind)
    if (row) {
      files.push(row)
      seen.add(relative)
    }
  }
  const others = git(root, ['ls-files', '--others', '--exclude-standard'])
  if (others.ok) {
    for (const line of others.stdout.split(/\r?\n/)) {
      const relative = line.trim()
      if (relative === '' || seen.has(relative)) continue
      const row = addedOrModified(root, base, relative, 'A')
      if (row) files.push(row)
    }
  }
  return { ok: true, files }
}

function deletedFile(root: string, base: string, relative: string): WorktreeFile {
  return { path: relative, status: 'D', before: showAt(root, base, relative) ?? '', after: '' }
}

function addedOrModified(root: string, base: string, relative: string, status: 'A' | 'M'): WorktreeFile | null {
  const current = readWorkspaceFile(root, relative)
  if (!current.ok) return null
  const before = status === 'A' ? '' : (showAt(root, base, relative) ?? '')
  return { path: relative.split(path.sep).join('/'), status, before, after: current.text }
}

// Writes only when the open file still matches the worktree base. A mismatch leaves the file as it is.
export function commitWorktreeFile(openRoot: string, file: WorktreeFile): { ok: true } | { ok: false; error: string } {
  const requestPath = file.path.split(path.sep).join('/')
  if (file.status === 'D') {
    const current = readWorkspaceFile(openRoot, requestPath)
    if (!current.ok) return current
    if (!sameText(current.text, file.before)) return { ok: false, error: '原文对不上，没有写入。' }
    fs.unlinkSync(current.full)
    return { ok: true }
  }
  if (file.status === 'M') {
    const current = readWorkspaceFile(openRoot, requestPath)
    if (!current.ok) return current
    if (!sameText(current.text, file.before)) return { ok: false, error: '原文对不上，没有写入。' }
    return commitWrite(openRoot, requestPath, file.after)
  }
  const target = resolveWriteTarget(openRoot, requestPath)
  if (!target.ok) return target
  if (target.exists) {
    const current = readWorkspaceFile(openRoot, requestPath)
    if (!current.ok) return current
    if (!sameText(current.text, file.before) && file.before !== '') return { ok: false, error: '原文对不上，没有写入。' }
    if (file.before === '' && !sameText(current.text, file.after)) return { ok: false, error: '原文对不上，没有写入。' }
  }
  return commitWrite(openRoot, requestPath, file.after)
}
