import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { commandConfirmAction } from '../shared/kernel'
import { commandIsSensitive, runCommand } from './shell'

test('sensitive commands match the fixed phrases', () => {
  assert.equal(commandIsSensitive('git push --force origin main'), true)
  assert.equal(commandIsSensitive('RM -RF ./dist'), true)
  assert.equal(commandIsSensitive('npm test'), false)
})

test('a sensitive command asks a second time before it runs', () => {
  assert.equal(commandConfirmAction('git push --force origin main', 'first', true), 'ask-again')
  assert.equal(commandConfirmAction('git push --force origin main', 'second', true), 'run')
  assert.equal(commandConfirmAction('git push --force origin main', 'first', false), 'reject')
  assert.equal(commandConfirmAction('npm test', 'first', true), 'run')
  assert.equal(commandConfirmAction('mkfs.ext4 /dev/sdb', 'second', false), 'reject')
  assert.equal(commandConfirmAction('format c:', 'first', true, ['format ']), 'ask-again')
  assert.equal(commandConfirmAction('format c:', 'second', true, ['format ']), 'run')
})

test('a command starts in the workspace and an empty command does not run', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'guai-shell-'))
  const empty = await runCommand(root, '   ')
  assert.equal(empty.ok, false)

  const ran = await runCommand(root, 'Write-Output (Get-Location).Path')
  assert.equal(ran.ok, true)
  if (ran.ok) {
    assert.equal(ran.exitCode, 0)
    assert.equal(ran.output.trim().toLowerCase(), fs.realpathSync(root).toLowerCase())
  }

  const timed = await runCommand(root, 'Start-Sleep -Seconds 30', 500)
  assert.equal(timed.ok, true)
  if (timed.ok) assert.equal(timed.timedOut, true)

  fs.rmSync(root, { recursive: true, force: true })
})
