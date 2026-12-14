import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { proposeEditIfAllowed } from './guard'

test('a forced propose_edit in ask mode does not change the fixture', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'guai-guard-'))
  const file = path.join(root, 'a.txt')
  fs.writeFileSync(file, 'keep\n', 'utf8')
  const denied = proposeEditIfAllowed({
    mode: 'ask',
    phase: null,
    root,
    path: 'a.txt',
    oldString: 'keep\n',
    newString: 'changed\n'
  })
  assert.equal(denied.ok, false)
  if (!denied.ok) assert.match(denied.message, /询问模式不能使用 propose_edit/)
  assert.equal(fs.readFileSync(file, 'utf8'), 'keep\n')
  fs.rmSync(root, { recursive: true, force: true })
})

test('a debug session in wait rejects propose_edit without writing', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'guai-guard-wait-'))
  const file = path.join(root, 'a.txt')
  fs.writeFileSync(file, 'keep\n', 'utf8')
  const denied = proposeEditIfAllowed({
    mode: 'debug',
    phase: 'wait',
    root,
    path: 'a.txt',
    oldString: 'keep\n',
    newString: 'changed\n'
  })
  assert.equal(denied.ok, false)
  if (!denied.ok) assert.match(denied.message, /等待复现/)
  assert.equal(fs.readFileSync(file, 'utf8'), 'keep\n')
  fs.rmSync(root, { recursive: true, force: true })
})
