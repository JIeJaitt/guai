import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { gitNumstat, parseNumstat } from './git'
import { skillIndexText } from './prompt'
import { readRules } from './rules'
import { listSkills, readSkillByName } from './skills'

test('numstat parses added, deleted, and binary rows', () => {
  const files = parseNumstat('1\t2\tsrc/a.ts\n-\t-\tbin.dat\n')
  assert.deepEqual(files, [
    { path: 'src/a.ts', add: 1, del: 2 },
    { path: 'bin.dat', add: 0, del: 0 }
  ])
})

test('rules and skill indexes stay capped and omit skill bodies', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'guai-rules-'))
  fs.writeFileSync(path.join(root, 'GUAI.md'), 'Use English commit subjects.', 'utf8')
  fs.writeFileSync(path.join(root, 'AGENTS.md'), 'Keep the scope small.', 'utf8')
  const rules = readRules(root, 1000)
  assert.match(rules, /GUAI.md/)
  assert.match(rules, /English commit subjects/)
  assert.match(rules, /AGENTS.md/)
  const capped = readRules(root, 24)
  assert.ok(capped.length <= 24)
  assert.match(capped, /…$/)

  fs.mkdirSync(path.join(root, 'demo'))
  fs.writeFileSync(
    path.join(root, 'demo', 'SKILL.md'),
    '---\nname: demo\ndescription: Short label\n---\nUNIQUE_BODY_SENTENCE\n',
    'utf8'
  )
  const skills = listSkills([{ path: root, source: 'workspace' }])
  assert.equal(skills[0]?.name, 'demo')
  assert.equal(skills[0]?.description, 'Short label')
  const index = skillIndexText(skills)
  assert.equal(index.includes('UNIQUE_BODY_SENTENCE'), false)
  assert.match(index, /Short label/)
  const body = readSkillByName([{ path: root, source: 'workspace' }], 'demo')
  assert.equal(body.ok, true)
  if (body.ok) assert.match(body.text, /UNIQUE_BODY_SENTENCE/)
  fs.rmSync(root, { recursive: true, force: true })
})

test('git numstat lists unstaged changes in the workspace', (t) => {
  const probe = spawnSync('git', ['--version'], { windowsHide: true })
  if (probe.status !== 0) {
    t.skip('git is not available')
    return
  }
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'guai-git-'))
  fs.writeFileSync(path.join(root, 'a.txt'), 'one\n', 'utf8')
  const git = (args: string[]) => spawnSync('git', ['-C', root, ...args], { windowsHide: true, encoding: 'utf8' })
  assert.equal(git(['init']).status, 0)
  assert.equal(git(['add', 'a.txt']).status, 0)
  const committed = git(['-c', 'user.email=test@example.com', '-c', 'user.name=test', 'commit', '-m', 'init'])
  assert.equal(committed.status, 0, committed.stderr)
  fs.writeFileSync(path.join(root, 'a.txt'), 'one\ntwo\n', 'utf8')
  const diff = gitNumstat(root)
  assert.equal(diff.ok, true)
  if (diff.ok) {
    assert.equal(diff.files.length, 1)
    assert.match(diff.files[0]?.path ?? '', /a\.txt/)
    assert.equal(diff.files[0]?.add, 1)
  }
  fs.rmSync(root, { recursive: true, force: true })
})
