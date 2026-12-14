import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import {
  addWorktree,
  commitWorktreeFile,
  notRepoMessage,
  removeWorktree,
  worktreeDestination,
  worktreeFiles
} from './worktree'

function gitAvailable(): boolean {
  const probe = spawnSync('git', ['--version'], { windowsHide: true })
  return probe.status === 0
}

function git(root: string, args: string[]) {
  return spawnSync('git', ['-C', root, ...args], { windowsHide: true, encoding: 'utf8' })
}

function initRepo(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'guai-wt-'))
  assert.equal(git(root, ['init']).status, 0)
  assert.equal(git(root, ['config', 'core.autocrlf', 'false']).status, 0)
  fs.writeFileSync(path.join(root, 'a.txt'), 'one\n', 'utf8')
  assert.equal(git(root, ['add', 'a.txt']).status, 0)
  const committed = git(root, ['-c', 'user.email=test@example.com', '-c', 'user.name=test', 'commit', '-m', 'init'])
  assert.equal(committed.status, 0, committed.stderr)
  return root
}

test('worktrees isolate edits until an apply is approved, and a second add fails', (t) => {
  if (!gitAvailable()) {
    t.skip('git is not available')
    return
  }
  const root = initRepo()
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'guai-wt-user-'))
  const real = fs.realpathSync(root)
  const firstDest = worktreeDestination(userData, real, 'task-a')
  const secondDest = worktreeDestination(userData, real, 'task-b')
  const first = addWorktree(root, 'task-a', firstDest)
  const second = addWorktree(root, 'task-b', secondDest)
  assert.equal(first.ok, true, first.ok ? '' : first.message)
  assert.equal(second.ok, true, second.ok ? '' : second.message)
  if (!first.ok || !second.ok) return
  const again = addWorktree(root, 'task-a', firstDest)
  assert.equal(again.ok, false)

  fs.writeFileSync(path.join(first.dest, 'a.txt'), 'from-a\n', 'utf8')
  fs.writeFileSync(path.join(second.dest, 'b.txt'), 'from-b\n', 'utf8')
  assert.equal(fs.readFileSync(path.join(root, 'a.txt'), 'utf8'), 'one\n')
  assert.equal(fs.existsSync(path.join(root, 'b.txt')), false)
  assert.equal(git(root, ['status', '--porcelain']).stdout.trim(), '')

  fs.writeFileSync(path.join(root, 'a.txt'), 'local\n', 'utf8')
  const files = worktreeFiles(first.dest, first.base)
  assert.equal(files.ok, true)
  if (!files.ok) return
  const changed = files.files.find((file) => file.path.endsWith('a.txt'))
  assert.ok(changed)
  if (!changed) return
  const overlap = commitWorktreeFile(root, changed)
  assert.equal(overlap.ok, false)
  assert.equal(fs.readFileSync(path.join(root, 'a.txt'), 'utf8'), 'local\n')

  fs.writeFileSync(path.join(root, 'a.txt'), 'one\n', 'utf8')
  const applied = commitWorktreeFile(root, changed)
  assert.equal(applied.ok, true, applied.ok ? '' : applied.error)
  assert.equal(fs.readFileSync(path.join(root, 'a.txt'), 'utf8'), 'from-a\n')
  assert.equal(fs.existsSync(path.join(root, 'b.txt')), false)

  const removed = removeWorktree(root, second.dest, second.branch)
  assert.equal(removed.ok, true, removed.ok ? '' : removed.message)
  assert.equal(fs.existsSync(second.dest), false)
  const listed = git(root, ['branch', '--list', second.branch])
  assert.equal(listed.stdout.trim(), '')
  fs.rmSync(root, { recursive: true, force: true })
  fs.rmSync(userData, { recursive: true, force: true })
})

test('a directory that is not a repository is refused and not copied', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'guai-not-git-'))
  fs.writeFileSync(path.join(root, 'note.txt'), 'keep\n', 'utf8')
  const dest = path.join(root, 'copy')
  const denied = addWorktree(root, 'task-a', dest)
  assert.equal(denied.ok, false)
  if (!denied.ok) assert.equal(denied.message, notRepoMessage)
  assert.equal(fs.existsSync(dest), false)
  assert.equal(fs.readFileSync(path.join(root, 'note.txt'), 'utf8'), 'keep\n')
  const entries = fs.readdirSync(root)
  assert.deepEqual(entries, ['note.txt'])
  fs.rmSync(root, { recursive: true, force: true })
})
