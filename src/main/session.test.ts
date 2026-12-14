import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { compactByBudget } from '../shared/compact'
import { formatUsage } from '../shared/kernel'
import { modelTranscript, projectSession, type SessionEvent } from '../shared/session'
import { appendEvent, loadSessionSnapshot, readEvents } from './log'

test('compaction keeps the latest turn and records the earlier text in the summary', () => {
  const messages = [
    { role: 'user', text: `EARLY_TOKEN ${'a'.repeat(80)}` },
    { role: 'assistant', text: 'b'.repeat(80) },
    { role: 'user', text: `LATE_TOKEN ${'c'.repeat(40)}` },
    { role: 'assistant', text: 'd'.repeat(40) }
  ]
  const same = compactByBudget(messages, { budget: 10_000, textOf: (item) => item.text, roleOf: (item) => item.role })
  assert.equal(same.summary, null)
  assert.equal(same.messages.length, 4)

  const compacted = compactByBudget(messages, { budget: 200, textOf: (item) => item.text, roleOf: (item) => item.role })
  assert.ok(compacted.summary)
  assert.match(compacted.summary ?? '', /EARLY_TOKEN/)
  assert.equal(compacted.messages.some((item) => item.text.includes('LATE_TOKEN')), true)
  assert.equal(compacted.messages.some((item) => item.text.includes('EARLY_TOKEN')), false)
  assert.equal(compacted.messages[0]?.role, 'user')
})

test('a jsonl replay drops the key and keeps the turn', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'guai-log-'))
  const key = 'test-secret-key-value'
  const file = path.join(dir, 'post-1.jsonl')
  const events: SessionEvent[] = [
    { type: 'meta', id: 'post-1', workspace: 'D:\\Work\\demo', title: 'hello', excerpt: 'hello', createdAt: '2026-12-14T00:00:00' },
    { type: 'user', turnId: 'user-1', text: `hello ${key}` },
    { type: 'assistant', turnId: 'reply-1', text: 'ok' },
    { type: 'tool', turnId: 'reply-1', name: 'Read', detail: 'a.ts', body: `body ${key}` },
    {
      type: 'api',
      turnId: 'user-1',
      message: { role: 'user', content: `hello ${key}` }
    },
    { type: 'usage', turnId: 'reply-1', promptTokens: 0, completionTokens: 0, chars: 12, estimated: true }
  ]
  for (const event of events) assert.equal(appendEvent(file, event, key), true)
  const raw = fs.readFileSync(file, 'utf8')
  assert.equal(raw.includes(key), false)
  const loaded = readEvents(file)
  assert.equal(JSON.stringify(loaded).includes(key), false)
  const snapshot = loadSessionSnapshot(dir)
  assert.equal(JSON.stringify(snapshot).includes(key), false)
  assert.equal(snapshot.posts[0]?.turns.some((turn) => turn.text.includes('[redacted]')), true)
  assert.equal(formatUsage(snapshot.usage['post-1']), '用量 约 12 字')
  fs.rmSync(dir, { recursive: true, force: true })
})

test('a summary event replaces earlier turns and stays in the model transcript', () => {
  const events: SessionEvent[] = [
    { type: 'meta', id: 'post-2', workspace: 'D:\\Work\\demo', title: 'kept title', excerpt: 'early', createdAt: '2026-12-14T00:00:00' },
    { type: 'user', turnId: 'u1', text: 'EARLY_TOKEN' },
    { type: 'api', turnId: 'u1', message: { role: 'user', content: 'EARLY_TOKEN' } },
    { type: 'user', turnId: 'u2', text: 'LATE_TOKEN' },
    { type: 'api', turnId: 'u2', message: { role: 'user', content: 'LATE_TOKEN' } },
    { type: 'summary', summaryId: 'sum-1', text: '此前对话摘要： EARLY_TOKEN', keepTurnIds: ['u2'] },
    { type: 'proposal', turnId: 'reply-2', proposalId: 'p1', path: 'a.ts', lines: [{ kind: 'add', text: 'next' }] }
  ]
  const projected = projectSession(events)
  assert.ok(projected)
  assert.equal(projected?.post.title, 'kept title')
  const blob = JSON.stringify(projected?.post.turns)
  assert.match(blob, /此前对话摘要/)
  assert.match(blob, /LATE_TOKEN/)
  assert.equal(blob.includes('EARLY_TOKEN'), true)
  assert.equal(projected?.post.turns.some((turn) => turn.role === 'user' && turn.text === 'EARLY_TOKEN'), false)
  assert.equal(projected?.post.turns.some((turn) => turn.patches?.[0]?.status === 'rejected'), true)

  const transcript = modelTranscript(events).map((item) => item.message)
  assert.equal(transcript[0]?.role, 'user')
  if (transcript[0]?.role === 'user') assert.match(transcript[0].content, /EARLY_TOKEN/)
  assert.equal(transcript.some((message) => message.role === 'user' && message.content === 'EARLY_TOKEN'), false)
  assert.equal(transcript.some((message) => message.role === 'user' && message.content === 'LATE_TOKEN'), true)
})

test('a replay restores the mode, the plan text, and the debug phase', () => {
  const events: SessionEvent[] = [
    { type: 'meta', id: 'post-3', workspace: 'D:\\Work\\demo', title: 'mode', excerpt: 'mode', createdAt: '2026-12-14T00:00:00.000Z' },
    { type: 'mode', mode: 'plan', at: '2026-12-14T00:00:00.000Z' },
    { type: 'plan', planId: 'plan-9', text: 'EDITED_PLAN' },
    { type: 'plan-resolved', planId: 'plan-9', action: 'revise' },
    { type: 'debug', phase: 'wait' },
    { type: 'mode', mode: 'debug', at: '2026-12-14T00:00:01.000Z' },
    { type: 'tasks', tasks: [{ id: 't1', title: 'First', after: [] }] },
    { type: 'task', taskId: 't1', worktree: 'D:\\wt', branch: 'guai/t1', status: 'done', stat: 'a.txt +1 -0' }
  ]
  const projected = projectSession(events)
  assert.equal(projected?.post.mode, 'debug')
  assert.equal(projected?.post.debugPhase, 'wait')
  assert.equal(projected?.post.plan?.text, 'EDITED_PLAN')
  assert.equal(projected?.post.plan?.action, 'revise')
  assert.equal(projected?.post.tasks[0]?.title, 'First')
  assert.equal(projected?.post.tasks[0]?.status, 'done')
  assert.equal(projected?.post.tasks[0]?.stat, 'a.txt +1 -0')
  const fresh = projectSession([
    { type: 'meta', id: 'post-4', workspace: 'D:\\Work\\demo', title: 'plain', excerpt: 'plain', createdAt: '2026-12-14T00:00:00.000Z' }
  ])
  assert.equal(fresh?.post.mode, 'agent')
  assert.equal(fresh?.post.debugPhase, null)
})
