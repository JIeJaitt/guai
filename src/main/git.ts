import { spawnSync } from 'child_process'
import fs from 'fs'
import type { DiffResult, NumstatFile } from '../shared/kernel'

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
