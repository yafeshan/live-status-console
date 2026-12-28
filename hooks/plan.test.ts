import { expect, test } from 'claude-code/testing'
import { changelogNameScore, doneEvidence, matchSteps, parsePlan, planNameScore, splitProse, stepStatus } from './plan'

const PLAN = `# Build plan

## Rules for the whole build
1. Questions first
2. Docs and checks

# Phase 1: garden, kitchen
## Build order
1. **House file: DONE** (2026-11-05): doors, pipes.
2. **Recipe record contract** (new).
3. **Oven heat tables and the fast shopping panel** (T1, T2).
4. **Paper list, first draft**. Replaced by a screen list.

## Phase 1 questions
1. How deep is repair?

# Phase 2: cellar
## Build order
- [x] Back door with outer lock
- [ ] Hand mill without power
`

test('phases and steps are read, other lists are not steps', () => {
  const ph = parsePlan(PLAN)
  expect(ph.map(p => p.title)).toEqual(['Phase 1: garden, kitchen', 'Phase 2: cellar'])
  expect(ph[0].steps.map(s => `${s.num} ${s.state} ${s.title}`)).toEqual([
    '1 done House file: DONE',
    '2 open Recipe record contract',
    '3 open Oven heat tables and the fast shopping panel',
    '4 skipped Paper list, first draft',
  ])
  expect(ph[1].steps.map(s => s.state)).toEqual(['done', 'open'])
})

test('current work matches steps by reference or by words', () => {
  const ph = parsePlan(PLAN)
  expect(matchSteps(ph, ['P1 steps 2-3'])).toEqual([{ phase: 0, step: 1 }, { phase: 0, step: 2 }])
  expect(matchSteps(ph, ['phase 2 step 2'])).toEqual([{ phase: 1, step: 1 }])
  expect(matchSteps(ph, ['build the oven heat tables'])).toEqual([{ phase: 0, step: 2 }])
  expect(matchSteps(ph, ['paint fence posts'])).toEqual([])
})

test('plan-like file names are scored, others are not', () => {
  expect(planNameScore('docs/build_plan.md')).toBe(3)
  expect(planNameScore('ROADMAP.md')).toBe(3)
  expect(planNameScore('plan.md')).toBe(3)
  expect(planNameScore('docs/plan_heating.md')).toBeLessThan(3)
  expect(planNameScore('docs/plan_heating.md')).toBeGreaterThan(planNameScore('docs/todo.md'))
  expect(planNameScore('docs/todo.md')).toBe(1)
  expect(planNameScore('src/planner.rs')).toBe(0)
  expect(planNameScore('node_modules/x/plan.md')).toBe(0)
})

const CHANGELOG = `# Changelog
## 2026-11-07: review of step 3 fixed, steps 2-3 planned
## 2026-11-06: step 2 finished: recipe record
- Steps 3 accepted by the cook and merged.
- Phase 2 step 2 looked at, not finished yet; next week.
## 2026-11-02 (first port, P1 steps 1-4)
`

test('the changelog marks steps done by heading or by a line that says so', () => {
  const ph = parsePlan(PLAN)
  const cl = (since?: string) => [...doneEvidence(ph, CHANGELOG, { defaultPhase: 0, since, namesIn: 'headings' })].sort()
  expect(cl('2026-11-05')).toEqual(['0.1', '0.2'])
  // without the plan's start date the old first port entry counts too
  expect(cl()).toEqual(['0.0', '0.1', '0.2', '0.3'])
  expect(changelogNameScore('CHANGELOG.md')).toBe(1)
  expect(changelogNameScore('docs/changelog_archive.md')).toBe(1)
  expect(changelogNameScore('docs/build_plan.md')).toBe(0)
})

test('a heading names a step by its title; a todo sentence only when it says done', () => {
  const ph = parsePlan(PLAN)
  const heading = '## 2026-11-08: the oven heat tables and fast shopping panel'
  expect([...doneEvidence(ph, heading, { defaultPhase: 0, namesIn: 'headings' })]).toEqual(['0.2'])
  // a changelog bullet naming a step without a step number does not count
  expect([...doneEvidence(ph, '- oven heat tables and fast shopping panel done', { defaultPhase: 0, namesIn: 'headings' })]).toEqual([])
  const todo = 'Oven heat tables and fast shopping panel: done 2026-11-07. Left: hand mill without power.'
  expect([...doneEvidence(ph, todo, { defaultPhase: 0, namesIn: 'done-lines' })]).toEqual(['0.2'])
})

test('the changelog decides; plan or todo alone leave a step unconfirmed', () => {
  const s = { num: 1, title: 'x', text: 'x' }
  expect(stepStatus({ ...s, state: 'open', inChangelog: true })).toBe('done')
  expect(stepStatus({ ...s, state: 'done' })).toBe('unconfirmed')
  expect(stepStatus({ ...s, state: 'open', inTodo: true })).toBe('unconfirmed')
  expect(stepStatus({ ...s, state: 'open' })).toBe('open')
  expect(stepStatus({ ...s, state: 'skipped', inChangelog: true })).toBe('skipped')
})

test('bullets and prose lists under Build order or Milestones are steps; a phase without steps stays', () => {
  const ph = parsePlan(`# Plan

# Phase 1: one
## Build order
1. Numbered step
Prose under numbered items is not a step.

# Phase 2: two
## Build order
Rule gaps for honey, butter; then cellar stairs (O9), hand mill; drying room

# Phase 3: three
## Milestones
- **3A baking:** dough, baker
- **3B tea shop:** designer

# Phase 4: four
## Build
Oven model (power balance, waste heat), smoke field, bread mixer rules

# Phase 5: five
## Modules
| Module | Used |
## Questions for the start of Phase 5
- Where is it?
`)
  expect(ph.map(p => `${p.num}:${p.steps.map(s => s.title).join('|')}`)).toEqual([
    '1:Numbered step',
    '2:Rule gaps for honey, butter|cellar stairs (O9), hand mill|drying room',
    '3:3A baking|3B tea shop',
    '4:Oven model (power balance, waste heat)|smoke field|bread mixer rules',
    '5:',
  ])
  expect(splitProse('one, two')).toEqual(['one, two'])
})

test('a title above the phases is no phase, and only what is said to be done counts', () => {
  const plan = parsePlan('# Roadmap\n\n## Phase 1\n1. A\n2. B\n3. C\n4. D\n5. E\n\n## Phase 2\n1. F\n')
  expect(plan.map(p => [p.title, p.steps.length])).toEqual([['Phase 1', 5], ['Phase 2', 1]])
  const found = (text: string) => [...doneEvidence(plan, text, { defaultPhase: 0, namesIn: 'headings', since: '2026-01-01' })]
  expect(found('- Step 2 not done')).toEqual([])
  expect(found('- Steps 1 and 5 completed')).toEqual(['0.0', '0.4'])
  expect(found('- Steps 1, 2 and 5 completed')).toEqual(['0.0', '0.1', '0.4'])
  expect(found('- Steps 1 to 3 completed')).toEqual(['0.0', '0.1', '0.2'])
  expect(found('## 2024-01-01\n### Step 1 completed\n')).toEqual([])
  expect(found('## 2024-01-01\n### Step 1 completed\n## 2026-02-01\n### Step 2 completed\n')).toEqual(['0.1'])
})
