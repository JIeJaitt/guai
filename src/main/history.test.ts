import assert from 'node:assert/strict'
import test from 'node:test'
import { closePending, emptyStore, parsePosts, putPosts, putSession, readStore, sanitizeMessages, type HistoryPost } from './history'

function post(id: string, status?: 'pending' | 'applied'): HistoryPost {
  return {
    id,
    title: id,
    excerpt: 'hello',
    date: '刚刚',
    createdAt: 1,
    turns: [
      {
        id: `${id}-t`,
        role: 'guai',
        text: 'done',
        patches: status
          ? [{ path: 'a.ts', lines: [{ kind: 'add', text: 'next' }], proposalId: `${id}-p`, status }]
          : undefined
      }
    ]
  }
}

test('a corrupt history file is empty and a valid one round-trips', () => {
  assert.deepEqual(readStore('not json'), emptyStore())
  const stored = putPosts(emptyStore(), 'D:\\Work\\guai', [post('one')])
  const again = readStore(JSON.stringify(stored))
  assert.equal(again.workspaces['D:\\Work\\guai'].posts[0].id, 'one')
})

test('only the newest forty conversations are kept, with their model context', () => {
  const posts = Array.from({ length: 45 }, (_item, index) => post(`p${index}`))
  let store = putPosts(emptyStore(), 'D:\\Work\\guai', posts)
  store = putSession(store, 'D:\\Work\\guai', 'p0', [{ role: 'user', content: 'first' }])
  store = putSession(store, 'D:\\Work\\guai', 'p40', [{ role: 'user', content: 'later' }])
  store = putPosts(store, 'D:\\Work\\guai', posts)
  const kept = store.workspaces['D:\\Work\\guai']
  assert.equal(kept.posts.length, 40)
  assert.equal(kept.posts[0].id, 'p0')
  assert.equal(kept.sessions.p0[0].role, 'user')
  assert.equal(kept.sessions.p40, undefined)
})

test('a half-finished tool call is dropped and the user line stays', () => {
  const messages = sanitizeMessages([
    { role: 'user', content: 'read it' },
    {
      role: 'assistant',
      content: null,
      tool_calls: [{ id: 'call-1', type: 'function', function: { name: 'read_file', arguments: '{}' } }]
    }
  ])
  assert.equal(messages.length, 1)
  assert.equal(messages[0].role, 'user')
})

test('a card that was still waiting is closed', () => {
  const [closed] = closePending(parsePosts([post('one', 'pending')]))
  assert.equal(closed.turns[0].patches?.[0].status, 'rejected')
})
