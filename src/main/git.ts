import { spawnSync } from 'child_process'
import fs from 'fs'
import type { DiffResult, NumstatFile, PullResult } from '../shared/kernel'

export function parseNumstat(text: string): NumstatFile[] {
  const files: NumstatFile[] = []
  for (const line of text.split(/\r?\n/)) {
    if (line.trim() === '') continue
    const parts = line.split('\t')
    if (parts.length < 3) continue
    const add = parts[0] === '-' ? 0 : Number(parts[0])
    const del = parts[1] === '-' ? 0 : Number(parts[1])
    if (!Number.isFinite(add) || !Number.isFinite(del)) continue
    files.push({ path: parts.slice(2).join('\t'), add, del })
  }
  return files
}

// Unstaged changes only, the same set as `git diff --numstat`.
export function gitNumstat(root: string): DiffResult {
  let cwd: string
  try {
    cwd = fs.realpathSync(root)
    if (!fs.statSync(cwd).isDirectory()) return { ok: false, message: '读不到这次改动。' }
  } catch {
    return { ok: false, message: '读不到这次改动。' }
  }
  const result = spawnSync('git', ['--no-pager', 'diff', '--numstat'], {
    cwd,
    timeout: 10_000,
    encoding: 'utf8',
    windowsHide: true,
    maxBuffer: 1_000_000
  })
  if (result.error || result.status !== 0) return { ok: false, message: '读不到这次改动。' }
  return { ok: true, files: parseNumstat(result.stdout ?? '').slice(0, 200) }
}

export function listPullRequests(root: string): PullResult {
  let cwd: string
  try {
    cwd = fs.realpathSync(root)
    if (!fs.statSync(cwd).isDirectory()) return { ok: false, message: '列不出 PR。' }
  } catch {
    return { ok: false, message: '列不出 PR。' }
  }
  const result = spawnSync('gh', ['pr', 'list', '--limit', '20', '--json', 'number,title,url,state'], {
    cwd,
    timeout: 15_000,
    encoding: 'utf8',
    windowsHide: true,
    maxBuffer: 1_000_000
  })
  if (result.error) return { ok: false, message: '这台电脑没有 gh，列不出 PR。' }
  if (result.status !== 0) {
    const detail = (result.stderr || result.stdout || '列不出 PR。').trim().slice(0, 180)
    return { ok: false, message: detail || '列不出 PR。' }
  }
  try {
    const parsed = JSON.parse(result.stdout ?? '[]') as unknown
    if (!Array.isArray(parsed)) return { ok: false, message: '列不出 PR。' }
    const pulls = parsed.flatMap((item) => {
      if (!item || typeof item !== 'object') return []
      const row = item as Record<string, unknown>
      if (typeof row.number !== 'number' || typeof row.title !== 'string' || typeof row.url !== 'string') return []
      return [{ number: row.number, title: row.title, url: row.url, state: typeof row.state === 'string' ? row.state : '' }]
    })
    return { ok: true, pulls }
  } catch {
    return { ok: false, message: '列不出 PR。' }
  }
}
