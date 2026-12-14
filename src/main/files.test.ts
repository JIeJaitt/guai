import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { completionsUrl } from '../shared/kernel'
import { applyReplacement, commitEdit, readWorkspaceFile } from './files'

function tempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'guai-'))
}

test('completions url accepts the DeepSeek host and refuses other protocols', () => {
  assert.equal(completionsUrl('https://api.deepseek.com'), 'https://api.deepseek.com/chat/completions')
  assert.equal(completionsUrl('https://api.deepseek.com/v1/'), 'https://api.deepseek.com/v1/chat/completions')
  assert.equal(completionsUrl('https://example.com/v1/chat/completions'), 'https://example.com/v1/chat/completions')
  assert.equal(completionsUrl('file:///tmp/secret'), null)
})

test('replacement requires one exact match and keeps CRLF', () => {
  const once = applyReplacement('keep\nalpha\nkeep\n', 'alpha', 'beta')
  assert.equal(once.ok, true)
  if (!once.ok) return
  assert.equal(once.next, 'keep\nbeta\nkeep\n')
  assert.equal(once.lines.find((line) => line.kind === 'del')?.text, 'alpha')
  assert.equal(once.lines.find((line) => line.kind === 'add')?.text, 'beta')

  const crlf = applyReplacement('a\r\nb\r\n', 'b', 'c')
  assert.equal(crlf.ok, true)
  if (crlf.ok) assert.equal(crlf.next, 'a\r\nc\r\n')

  assert.equal(applyReplacement('a a', 'a', 'b').ok, false)
  assert.equal(applyReplacement('alpha', 'missing', 'beta').ok, false)
  assert.equal(applyReplacement('alpha', 'alpha', 'alpha').ok, false)
})

test('reads stay inside the workspace and writes wait for the same match', () => {
  const root = tempDir()
  const outside = tempDir()
  fs.writeFileSync(path.join(root, 'note.txt'), 'hello\n', 'utf8')
  fs.writeFileSync(path.join(outside, 'secret.txt'), 'secret\n', 'utf8')

  const read = readWorkspaceFile(root, 'note.txt')
  assert.equal(read.ok, true)
  if (read.ok) assert.equal(read.text, 'hello\n')

  assert.equal(readWorkspaceFile(root, '../secret.txt').ok, false)
  assert.equal(readWorkspaceFile(root, path.join(outside, 'secret.txt')).ok, false)

  const wrote = commitEdit(root, 'note.txt', 'hello', 'hi')
  assert.equal(wrote.ok, true)
  assert.equal(fs.readFileSync(path.join(root, 'note.txt'), 'utf8'), 'hi\n')
  assert.equal(commitEdit(root, 'note.txt', 'hello', 'again').ok, false)
  assert.equal(fs.readFileSync(path.join(root, 'note.txt'), 'utf8'), 'hi\n')

  try {
    fs.symlinkSync(path.join(outside, 'secret.txt'), path.join(root, 'link.txt'))
    assert.equal(readWorkspaceFile(root, 'link.txt').ok, false)
  } catch (error) {
    const code = error && typeof error === 'object' && 'code' in error ? error.code : ''
    if (code !== 'EPERM' && code !== 'EACCES' && code !== 'ENOTSUP') throw error
  }

  fs.rmSync(root, { recursive: true, force: true })
  fs.rmSync(outside, { recursive: true, force: true })
})
