import assert from 'node:assert/strict'
import test from 'node:test'
import { buildSystemPrompt } from '../main/prompt'
import { classifyTask, debugPhases, rejectionFor, sessionModes, stepDebug, toolsFor, type DebugPhase } from './mode'
import { planLeadEvents, policyTools, type SessionEvent } from './session'

const readOnly = ['read_file', 'glob', 'grep', 'read_skill']
const denied = ['propose_edit', 'write_file', 'run_command', 'call_agent']

test('every mode and debug phase has an explicit tool list', () => {
  assert.deepEqual(toolsFor('agent'), [...readOnly, 'propose_edit', 'write_file', 'run_command', 'call_agent'])
  assert.deepEqual(toolsFor('ask'), readOnly)
  assert.deepEqual(toolsFor('plan'), readOnly)
  assert.deepEqual(toolsFor('multitask'), [...readOnly, 'propose_tasks'])
  assert.deepEqual(toolsFor('agent', null, true), [...readOnly, 'propose_edit', 'write_file', 'run_command'])
  for (const phase of debugPhases) {
    const names = toolsFor('debug', phase)
    if (phase === 'instrument' || phase === 'fix' || phase === 'cleanup') {
      assert.deepEqual(names, [...readOnly, 'propose_edit', 'write_file'])
    } else {
      assert.deepEqual(names, readOnly)
    }
    assert.equal(names.includes('run_command'), false)
    assert.equal(names.includes('call_agent'), false)
  }
  for (const mode of sessionModes) {
    const names = toolsFor(mode, 'wait')
    assert.equal(names.includes('call_agent') && mode !== 'agent', false)
  }
})

test('ask tools exclude writes, commands, and call_agent', () => {
  const names = toolsFor('ask')
  for (const name of [...denied, 'propose_tasks']) assert.equal(names.includes(name), false)
  const message = rejectionFor('ask', null, 'propose_edit', false)
  assert.match(message ?? '', /询问模式不能使用 propose_edit/)
})

test('a denied call names the mode', () => {
  assert.match(rejectionFor('plan', null, 'run_command') ?? '', /计划模式不能使用 run_command/)
  assert.match(rejectionFor('debug', 'wait', 'propose_edit') ?? '', /调试模式的等待复现阶段不能使用 propose_edit/)
  assert.equal(rejectionFor('agent', null, 'propose_edit'), null)
  assert.equal(rejectionFor('debug', 'instrument', 'propose_edit'), null)
  assert.equal(rejectionFor('multitask', null, 'propose_tasks'), null)
  assert.match(rejectionFor('agent', null, 'call_agent', true) ?? '', /现有模式不能使用 call_agent/)
})

test('debug phases walk from investigate to cleanup and reject edits while waiting', () => {
  let phase: DebugPhase = 'investigate'
  assert.equal(toolsFor('debug', phase).includes('propose_edit'), false)
  phase = stepDebug(phase, { kind: 'model' }).phase
  assert.equal(phase, 'instrument')
  assert.equal(toolsFor('debug', phase).includes('propose_edit'), true)
  phase = stepDebug(phase, { kind: 'tool', name: 'propose_edit', approved: true }).phase
  assert.equal(phase, 'wait')
  assert.equal(toolsFor('debug', phase).includes('propose_edit'), false)
  assert.match(rejectionFor('debug', phase, 'propose_edit') ?? '', /等待复现/)
  phase = stepDebug(phase, { kind: 'user' }).phase
  assert.equal(phase, 'fix')
  assert.equal(stepDebug(phase, { kind: 'open' }).phase, 'instrument')
  phase = stepDebug(phase, { kind: 'fixed' }).phase
  assert.equal(phase, 'cleanup')
  assert.equal(toolsFor('debug', phase).includes('write_file'), true)
  const ended = stepDebug(phase, { kind: 'tool', name: 'write_file', approved: true })
  assert.equal(ended.ended, true)
  assert.equal(ended.phase, 'cleanup')
  assert.equal(stepDebug('cleanup', { kind: 'open' }).phase, 'investigate')
  assert.equal(stepDebug('instrument', { kind: 'tool', name: 'propose_edit', approved: false }).phase, 'instrument')
})

test('an edited plan is stored, and the turn after build-here is agent', () => {
  const edited = 'USER_EDITED_PLAN\nleave README alone'
  const lead = planLeadEvents({ planId: 'plan-1', text: edited, action: 'build-here', at: '2026-12-14T00:00:00.000Z' })
  const plan = lead.find((event) => event.type === 'plan')
  assert.equal(plan && plan.type === 'plan' ? plan.text : '', edited)
  const events: SessionEvent[] = [
    { type: 'meta', id: 'post', workspace: 'D:\\Work\\demo', title: '计划', excerpt: '计划', createdAt: '2026-12-14T00:00:00.000Z' },
    { type: 'mode', mode: 'plan', at: '2026-12-14T00:00:00.000Z' },
    ...lead
  ]
  const tools = policyTools(events)
  assert.equal(tools.includes('propose_edit'), true)
  assert.equal(tools.includes('run_command'), true)
  assert.equal(tools.includes('call_agent'), true)
})

test('revise stays on plan tools and build-apart moves to multitask tools', () => {
  const revise = planLeadEvents({ planId: 'plan-2', text: 'revised', action: 'revise', at: '2026-12-14T00:00:00.000Z' })
  const reviseEvents: SessionEvent[] = [
    { type: 'meta', id: 'post', workspace: 'D:\\Work\\demo', title: '计划', excerpt: '计划', createdAt: '2026-12-14T00:00:00.000Z' },
    { type: 'mode', mode: 'plan', at: '2026-12-14T00:00:00.000Z' },
    ...revise
  ]
  assert.deepEqual(policyTools(reviseEvents), readOnly)
  const apart = planLeadEvents({ planId: 'plan-3', text: 'split me', action: 'build-apart', at: '2026-12-14T00:00:00.000Z' })
  const apartEvents: SessionEvent[] = [
    { type: 'meta', id: 'post', workspace: 'D:\\Work\\demo', title: '计划', excerpt: '计划', createdAt: '2026-12-14T00:00:00.000Z' },
    ...apart
  ]
  assert.equal(policyTools(apartEvents).includes('propose_tasks'), true)
  assert.equal(policyTools(apartEvents).includes('propose_edit'), false)
})

test('a task waits for after and does not start when a dependency failed', () => {
  const ready = { id: 'a', title: 'A', after: [] as string[] }
  const later = { id: 'b', title: 'B', after: ['a'] }
  assert.equal(classifyTask(ready, new Map()), 'ready')
  assert.equal(classifyTask(later, new Map()), 'wait')
  assert.equal(classifyTask(later, new Map([['a', 'running']])), 'wait')
  assert.equal(classifyTask(later, new Map([['a', 'done']])), 'ready')
  assert.equal(classifyTask(later, new Map([['a', 'applied']])), 'ready')
  assert.equal(classifyTask(later, new Map([['a', 'failed']])), 'fail')
  assert.equal(classifyTask(later, new Map([['a', 'done'], ['b', 'running']])), 'wait')
})

test('agent prompt keeps the current sentences and other modes do not offer writes', () => {
  const workspace = 'D:\\Work\\demo'
  const agent = buildSystemPrompt({ workspace, rules: '', skills: [] })
  const named = buildSystemPrompt({ workspace, rules: '', skills: [], mode: 'agent' })
  assert.equal(agent, named)
  assert.match(agent, /先用 read_file、glob、grep/)
  assert.match(agent, /call_agent 只问一次/)
  assert.match(agent, /用户的批准不是沙箱/)
  const ask = buildSystemPrompt({ workspace, rules: '', skills: [], mode: 'ask' })
  assert.match(ask, /不要声称文件已改或命令已跑/)
  assert.equal(ask.includes('propose_edit'), false)
  assert.equal(ask.includes('call_agent'), false)
  const plan = buildSystemPrompt({ workspace, rules: '', skills: [], mode: 'plan' })
  assert.match(plan, /哪些不动/)
  const investigate = buildSystemPrompt({ workspace, rules: '', skills: [], mode: 'debug', phase: 'investigate' })
  assert.match(investigate, /不止一条假设/)
  assert.match(investigate, /不要修复/)
  const instrument = buildSystemPrompt({ workspace, rules: '', skills: [], mode: 'debug', phase: 'instrument' })
  assert.match(instrument, /日志行/)
  const fix = buildSystemPrompt({ workspace, rules: '', skills: [], mode: 'debug', phase: 'fix' })
  assert.match(fix, /复现/)
  const cleanup = buildSystemPrompt({ workspace, rules: '', skills: [], mode: 'debug', phase: 'cleanup' })
  assert.match(cleanup, /删掉调试时加的日志/)
  const child = buildSystemPrompt({
    workspace,
    rules: '',
    skills: [],
    mode: 'agent',
    child: true,
    taskTitle: 'Rename the label',
    planText: 'PARENT_PLAN'
  })
  assert.match(child, /Rename the label/)
  assert.match(child, /PARENT_PLAN/)
  assert.match(child, /直接写进这个工作区/)
  assert.match(child, /不要调用 call_agent/)
  assert.match(child, /用户的批准不是沙箱/)
  const multitask = buildSystemPrompt({ workspace, rules: '', skills: [], mode: 'multitask' })
  assert.match(multitask, /propose_tasks/)
  assert.match(multitask, /HEAD/)
})
