import assert from 'node:assert/strict'
import test from 'node:test'
import { applyDrafts, defaultLlmId, parseApiDrafts, settleApiProfiles, toPublicProfiles } from '../shared/apis'

test('a missing list becomes one enabled DeepSeek profile', () => {
  const profiles = settleApiProfiles(undefined, { baseUrl: 'https://api.deepseek.com', model: 'deepseek-chat', key: 'cipher' })
  assert.equal(profiles.length, 1)
  assert.equal(profiles[0].id, defaultLlmId)
  assert.equal(profiles[0].enabled, true)
  assert.equal(profiles[0].key, 'cipher')
  assert.equal(toPublicProfiles(profiles)[0].hasKey, true)
})

test('each kind keeps a single enabled profile and drops a bad row', () => {
  const profiles = settleApiProfiles([
    { id: 'llm-alpha', kind: 'llm', name: 'DeepSeek', baseUrl: 'https://api.deepseek.com', model: 'deepseek-chat', enabled: true },
    { id: 'llm-bravo', kind: 'llm', name: 'OpenAI', baseUrl: 'https://api.openai.com', model: 'gpt-4.1', enabled: true },
    { id: 'bad', kind: 'image', name: '', baseUrl: 'nope', model: 'x', enabled: true },
    { id: 'image-one', kind: 'image', name: '画图', baseUrl: 'https://api.openai.com/v1', model: 'gpt-image-1', enabled: false }
  ])
  const llm = profiles.filter((profile) => profile.kind === 'llm')
  assert.deepEqual(
    llm.map((profile) => profile.enabled),
    [true, false]
  )
  const image = profiles.filter((profile) => profile.kind === 'image')
  assert.equal(image.length, 1)
  assert.equal(image[0].enabled, true)
})

test('drafts replace one kind and keep the previous key when none is sent', () => {
  const existing = settleApiProfiles([
    { id: 'llm-default', kind: 'llm', name: 'DeepSeek', baseUrl: 'https://api.deepseek.com', model: 'deepseek-chat', enabled: true, key: 'cipher' }
  ])
  const parsed = parseApiDrafts('llm', [
    { id: 'llm-default', name: 'DeepSeek', baseUrl: 'https://api.deepseek.com', model: 'deepseek-chat', enabled: false },
    { id: 'llm-openai', name: 'OpenAI', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4.1', enabled: true, key: 'sk-new' }
  ])
  assert.equal(parsed.ok, true)
  if (!parsed.ok) return
  const next = applyDrafts(existing, 'llm', parsed.drafts, (key) => `enc:${key}`)
  assert.equal(next.find((profile) => profile.id === 'llm-default')?.key, 'cipher')
  assert.equal(next.find((profile) => profile.id === 'llm-openai')?.key, 'enc:sk-new')
  assert.equal(next.filter((profile) => profile.enabled).length, 1)
})

test('an empty language-model list is rejected', () => {
  const parsed = parseApiDrafts('llm', [])
  assert.equal(parsed.ok, false)
})
