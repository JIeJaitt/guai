import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { resolveProgram } from './agent-program'
import { runArgv } from './shell'
import { defaultLocalAgents, parseLocalAgents, planLocalAgentCall, type LocalAgentProfile } from '../shared/agents'

function profile(patch: Partial<LocalAgentProfile> & Pick<LocalAgentProfile, 'id'>): LocalAgentProfile {
  return { enabled: true, command: '', args: '', model: '', ...patch }
}

test('a disabled agent is not planned and the defaults stay off', () => {
  const agents = defaultLocalAgents()
  assert.deepEqual(
    agents.map((agent) => agent.id),
    ['claude', 'codex', 'cursor']
  )
  assert.equal(agents.every((agent) => agent.enabled === false), true)
  const planned = planLocalAgentCall(agents[0], 'hello')
  assert.equal(planned.ok, false)
})

test('the launch puts user args, then the model, then the prompt after --', () => {
  const claude = planLocalAgentCall(profile({ id: 'claude', args: '--verbose "say \\"hi\\""', model: 'sonnet' }), 'fix the tests')
  assert.equal(claude.ok, true)
  if (!claude.ok) return
  assert.deepEqual(claude.args, ['--print', '--permission-prompts', 'none', '--verbose', 'say "hi"', '--model', 'sonnet', '--', 'fix the tests'])
  assert.equal(claude.file, 'claude')
  assert.match(claude.display, /^claude --print /)

  const codex = planLocalAgentCall(profile({ id: 'codex', command: 'D:\\Tools\\codex.exe' }), 'review')
  assert.equal(codex.ok, true)
  if (!codex.ok) return
  assert.equal(codex.file, 'D:\\Tools\\codex.exe')
  assert.deepEqual(codex.args, ['exec', '--', 'review'])

  const cursor = planLocalAgentCall(profile({ id: 'cursor' }), 'look here')
  assert.equal(cursor.ok, true)
  if (!cursor.ok) return
  assert.equal(cursor.file, 'cursor-agent')
  assert.deepEqual(cursor.args.slice(0, 2), ['--print', '--trust'])
  assert.equal(cursor.args.at(-1), 'look here')
})

test('agent settings reject shell text, a second model flag, and a broken quote', () => {
  const base = defaultLocalAgents().map((agent) => ({ ...agent, enabled: true }))
  const command = parseLocalAgents(base.map((agent) => (agent.id === 'claude' ? { ...agent, command: 'claude --print' } : agent)))
  assert.equal(command.ok, false)

  const model = parseLocalAgents(base.map((agent) => (agent.id === 'codex' ? { ...agent, args: '--model gpt', model: 'other' } : agent)))
  assert.equal(model.ok, false)

  const quote = parseLocalAgents(base.map((agent) => (agent.id === 'cursor' ? { ...agent, args: '"open' } : agent)))
  assert.equal(quote.ok, false)

  const saved = parseLocalAgents([{ id: 'Claude', enabled: false, command: '', args: '', model: '' }])
  assert.equal(saved.ok, true)
  if (saved.ok) {
    assert.equal(saved.agents.length, 3)
    assert.equal(saved.agents[0].enabled, false)
    assert.equal(saved.agents[2].id, 'cursor')
  }
})

test('cursor-agent resolves to its node entry and a cmd script does not', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'guai-agents-'))
  const bin = path.join(root, 'bin')
  const install = path.join(root, 'cursor-agent')
  const version = path.join(install, 'versions', '2026.01.02-abc')
  fs.mkdirSync(bin, { recursive: true })
  fs.mkdirSync(version, { recursive: true })
  fs.writeFileSync(path.join(bin, 'claude.exe'), '')
  fs.writeFileSync(path.join(bin, 'npm.cmd'), '')
  fs.writeFileSync(path.join(install, 'cursor-agent.cmd'), '')
  fs.writeFileSync(path.join(version, 'node.exe'), '')
  fs.writeFileSync(path.join(version, 'index.js'), '')
  const env = { PATH: `${bin};${install}`, LOCALAPPDATA: root } as NodeJS.ProcessEnv

  const claude = resolveProgram('claude', ['--print'], env)
  assert.equal(claude.ok, true)
  if (claude.ok) assert.equal(claude.program.file, path.join(bin, 'claude.exe'))

  const cursor = resolveProgram('cursor-agent', ['--print'], env)
  assert.equal(cursor.ok, true)
  if (cursor.ok) {
    assert.equal(cursor.program.file, path.join(version, 'node.exe'))
    assert.equal(cursor.program.args[0], path.join(version, 'index.js'))
    assert.equal(cursor.program.args[1], '--print')
    assert.equal(cursor.program.env?.CURSOR_INVOKED_AS, 'cursor-agent')
  }

  const script = resolveProgram('npm', [], env)
  assert.equal(script.ok, false)

  fs.rmSync(root, { recursive: true, force: true })
})

test('an argument array starts in the workspace and stops on timeout', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'guai-argv-'))
  const ran = await runArgv(root, process.execPath, ['-e', 'process.stdout.write(process.cwd())'])
  assert.equal(ran.ok, true)
  if (ran.ok) {
    assert.equal(ran.exitCode, 0)
    assert.equal(ran.output.toLowerCase(), fs.realpathSync(root).toLowerCase())
  }

  const timed = await runArgv(root, process.execPath, ['-e', 'setTimeout(() => {}, 30000)'], 400)
  assert.equal(timed.ok, true)
  if (timed.ok) assert.equal(timed.timedOut, true)

  fs.rmSync(root, { recursive: true, force: true })
})
