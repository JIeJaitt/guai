import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { completionsUrl } from '../shared/kernel'
import { applyReplacement, commitEdit, commitWrite, globWorkspace, grepWorkspace, maxFileBytes, previewWrite, readWorkspaceFile } from './files'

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

test('glob and grep stay inside the workspace, and a whole-file write does too', () => {
  const root = tempDir()
  const outside = tempDir()
  fs.mkdirSync(path.join(root, 'sub'))
  fs.writeFileSync(path.join(root, 'in.txt'), 'inside-marker\n', 'utf8')
  fs.writeFileSync(path.join(root, 'sub', 'nested.txt'), 'nested-marker\n', 'utf8')
  fs.writeFileSync(path.join(outside, 'secret.txt'), 'outside-marker\n', 'utf8')
  fs.writeFileSync(path.join(root, 'bin.txt'), Buffer.from([0x68, 0x00, 0x69]))

  assert.equal(readWorkspaceFile(root, 'bin.txt').ok, false)
  const huge = path.join(root, 'huge.txt')
  fs.writeFileSync(huge, Buffer.alloc(maxFileBytes + 1, 0x61))
  assert.equal(readWorkspaceFile(root, 'huge.txt').ok, false)

  const globbed = globWorkspace(root, '**/*.txt')
  assert.equal(globbed.ok, true)
  if (globbed.ok) {
    assert.match(globbed.text, /in\.txt/)
    assert.match(globbed.text, /nested\.txt/)
    assert.equal(globbed.text.includes('secret.txt'), false)
    assert.equal(globbed.text.includes('outside-marker'), false)
  }
  assert.equal(globWorkspace(root, '../secret.txt').ok, false)

  const found = grepWorkspace(root, 'inside-marker')
  assert.equal(found.ok, true)
  if (found.ok) assert.match(found.text, /in\.txt/)
  const missed = grepWorkspace(root, 'outside-marker')
  assert.equal(missed.ok, true)
  if (missed.ok) assert.equal(missed.text, '没有匹配。')

  try {
    fs.symlinkSync(outside, path.join(root, 'outlink'), 'junction')
  } catch (error) {
    const code = error && typeof error === 'object' && 'code' in error ? error.code : ''
    if (code !== 'EPERM' && code !== 'EACCES' && code !== 'ENOTSUP') throw error
  }
  const escaped = grepWorkspace(root, 'outside-marker')
  assert.equal(escaped.ok, true)
  if (escaped.ok) assert.equal(escaped.text.includes('outside-marker'), false)

  assert.equal(commitWrite(root, path.join('..', 'nope.txt'), 'x').ok, false)
  assert.equal(fs.existsSync(path.join(outside, 'nope.txt')), false)
  assert.equal(commitWrite(root, path.join(outside, 'secret.txt'), 'pwn').ok, false)
  assert.equal(fs.readFileSync(path.join(outside, 'secret.txt'), 'utf8'), 'outside-marker\n')

  const preview = previewWrite(root, path.join('nested', 'new.txt'), 'hello\n')
  assert.equal(preview.ok, true)
  if (preview.ok) assert.equal(preview.lines.some((line) => line.kind === 'add' && line.text === 'hello'), true)
  assert.equal(commitWrite(root, path.join('nested', 'new.txt'), 'hello\n').ok, true)
  assert.equal(fs.readFileSync(path.join(root, 'nested', 'new.txt'), 'utf8'), 'hello\n')

  fs.rmSync(root, { recursive: true, force: true })
  fs.rmSync(outside, { recursive: true, force: true })
})
