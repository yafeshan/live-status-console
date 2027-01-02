import { expect, test } from 'claude-code/testing'
import { cellsWide, inLines, isTesting, filled, pieces, isQuiet, stepMarks } from './console'
import { cloudsIn, costIn, endedIn, isShown, joinRun, kindOf, meterArgs, placeOf, psMatch, tasksAfter, tidy } from './extras'
import { factsIn, factsInLogs, restAfter, saidIn, shareOfAll, workOfBranch } from './cloud'
import { picturesNamed } from './pictures'
import { roadmapIn } from './roadmap'
import { FIGURE_COLUMNS, FIGURE_ROWS, cellsOf, figureCells, guestPixels, modelLetter, pixelsOf } from './figure'
import type { Mood, Role } from '../types'

const ROLES: Role[] = ['chef', 'suche', 'code', 'test', 'plan', 'design', 'grafik', 'ton', 'text', 'daten', 'spiel', 'technik', 'allround']
const MOODS: Mood[] = ['arbeitet', 'denkt', 'kaffee', 'fragt', 'fertig', 'fehler', 'schläft']

test('every figure fills its grid, and moves while at work', () => {
  for (const role of ROLES)
    for (const mood of MOODS) {
      const grid = pixelsOf(role, mood, 0)
      expect(grid.length).toBe(FIGURE_ROWS * 2)
      for (const row of grid) expect(row.length).toBe(FIGURE_COLUMNS * 2)
      // Twelve bytes a cell, as base64.
      expect(figureCells(role, mood, 0).length).toBe(Math.ceil((FIGURE_COLUMNS * FIGURE_ROWS * 12) / 3) * 4)
    }
  for (const role of ROLES) expect(figureCells(role, 'arbeitet', 0)).not.toBe(figureCells(role, 'arbeitet', 1))
})

test('a bar shows what is begun, and is full only when it is done', () => {
  expect(filled(0, 20)).toBe(0)
  expect(filled(0.001, 20)).toBe(1)
  expect(filled(0.5, 20)).toBe(10)
  expect(filled(0.999, 20)).toBe(19)
  expect(filled(1, 20)).toBe(20)
  expect(pieces(3, 20)).toEqual([6, 6, 6])
  expect(pieces(7, 40).reduce((a, b) => a + b, 0) + 6).toBe(40)
  expect(pieces(30, 20)).toEqual([])
})

test('the cloud sessions are read from the list, and nothing else in it', () => {
  const listing = [
    'This session is Status bar [283b94] — the name other sessions use.',
    'Peer sessions (3):',
    '  Meter [725b8b]  ·  interactive  ·  idle  ·  started 1d ago',
    '  bakery-12 [2f2424]  ·  cloud  ·  running',
    '  tea shop 3 [6bab0e]  ·  cloud  ·  idle  ·  started 2h ago',
  ].join('\n')
  expect(cloudsIn(listing)).toEqual([
    { name: 'bakery-12', id: '2f2424', state: 'running' },
    { name: 'tea shop 3', id: '6bab0e', state: 'idle' },
  ])
})

test('the usage line gives both costs, or the one it has', () => {
  expect(costIn('10% 5h $40.00 | 1% week $25.00\n')).toEqual({ fiveHour: 40, week: 25 })
  expect(costIn('1% week $25.00')).toEqual({ week: 25 })
  expect(costIn('nothing yet')).toBe(null)
  expect(costIn('11% week $25.00')).toBe(null)
  expect(costIn('110% 5h $40.00')).toBe(null)
  const week = { kind: 'seven_day', percentUsed: 2.7, resetsAt: '2027-01-09T07:00:00Z' }
  expect(meterArgs([week])).toEqual(['-', '-', '2', '1799478000'])
  expect(meterArgs([week, { ...week, kind: 'five_hour', percentUsed: 12 }])).toEqual(['12', '1799478000', '2', '1799478000'])
})

test("the terminal's task tools make the steps", () => {
  const made = tasksAfter([], 'TaskCreate', { subject: 'Build' }, { task: { id: '1' } })
  expect(made).toEqual([{ content: 'Build', status: 'pending', taskId: '1' }])
  expect(tasksAfter(made, 'TaskUpdate', { taskId: '1', status: 'completed' }, { success: true })[0]?.status).toBe('completed')
  expect(tasksAfter(made, 'TaskUpdate', { taskId: '1', status: 'completed' }, { success: false })).toBe(made)
  expect(tasksAfter(made, 'TaskUpdate', { taskId: '1', status: 'deleted' }, { success: true })).toEqual([])
})

test('a cloud session is known by what the tools say of it', () => {
  const one = '{"id":"session_1","title":"bakery-12","created_at":"2026-12-27T14:10:24Z","environment_kind":"anthropic_cloud","task_summary":"kneading","session_context":{"model":"claude-opus-5-6","effort_level":"medium","outcomes":[{"git_repository":{"git_info":{"branches":["cloud/12-rye-bread"]}}}]}}'
  const made = Date.parse('2026-12-27T14:10:24Z')
  const facts = { id: 'session_1', name: 'bakery-12', made, branch: 'cloud/12-rye-bread', model: 'claude-opus-5-6', effort: 'medium', doing: 'kneading' }
  expect(factsIn(`<other>\nDATA:\n    {"ccr":${one}}\n</other>`)).toEqual([facts])
  expect(factsIn(`{"ccr":{"data":[${one},{"id":"x","title":"local","environment_kind":"bridge"}]}}`)).toEqual([facts])
  expect(factsIn('no session here')).toEqual([])
  expect(workOfBranch('cloud/12-rye-bread', 'bakery-12')).toBe('Rye bread')
  expect(workOfBranch('claude/bakery-12', 'bakery 12')).toBe('')
  expect(workOfBranch(undefined, 'x')).toBe('')
  const events = '[Claude 2026-12-27 17:10 UTC]\n  First.\n\n[tool output 2026-12-27 17:10 UTC]\n  15\n\n[Claude 2026-12-27 17:11 UTC]\n  The dough **rests** now.\n\n[Claude calls Bash 2026-12-27 17:11 UTC]\n  {"command":"x"}\n'
  expect(saidIn(events)).toBe('The dough rests now.')
})

test('the logs tell who started a cloud session, and how long it took', () => {
  const record = (status: string, updated: string) =>
    `{"ccr":{"id":"session_1", "title":"bakery-12", "session_status":"SESSION_STATUS_${status}", "created_at":"2026-12-27T14:00:00Z", "updated_at":"2026-12-27T${updated}Z", "session_context":{"outcomes":[{"git_repository":{"git_info":{"branches":["cloud/12-rye-bread"]}}}], "model":"claude-opus-5-6", "effort_level":"medium"}, "origin":"claude_code_mcp_seed", "sum`.replace(/"/g, '\\"')
  const made = Date.parse('2026-12-27T14:00:00Z')
  const facts = { id: 'session_1', name: 'bakery-12', made, branch: 'cloud/12-rye-bread', model: 'claude-opus-5-6', effort: 'medium' }
  expect(factsInLogs(`s-1\t${record('IDLE', '14:50:00')}\n`)).toEqual({ facts: [{ ...facts, owner: 's-1' }], lengths: [{ name: 'bakery-12', ms: 3_000_000 }] })
  expect(factsInLogs(`\t${record('RUNNING', '14:50:00')}\nnonsense`)).toEqual({ facts: [facts], lengths: [] })
})

test('the time left goes by those that took longer', () => {
  expect(restAfter(undefined, 5)).toBe(undefined)
  expect(restAfter([10], 5)).toBe(undefined)
  expect(restAfter([10, 20, 30], 5)).toBe(15)
  expect(restAfter([10, 20, 30], 25)).toBe(5)
  expect(restAfter([10, 20, 30], 31)).toBe(0)
})

test('the pictures a call names are found, others are not', () => {
  const named = (input: Record<string, unknown>, output = ''): string[] => picturesNamed(input, output, '/work', '/home/me')
  expect(named({ tool: 'Read', file_path: '/a/loaf.PNG' })).toEqual(['/a/loaf.PNG'])
  expect(named({ tool: 'Read', file_path: '/a/loaf.md' })).toEqual([])
  expect(named({ tool: 'SendUserFile', files: ['one.jpg', '/a/two.webp'] })).toEqual(['/work/one.jpg', '/a/two.webp'])
  expect(named({ tool: 'Bash', command: 'cd out && draw --to="my loaf.png" *.jpg https://x.org/y.png' }, 'wrote /a/b.gif\n')).toEqual(['/work/out/my loaf.png', '/a/b.gif'])
  expect(named({ tool: 'Bash', command: 'draw $PLACE/x.png' })).toEqual([])
})

test('a call says which folder it goes to', () => {
  const place = (input: Record<string, unknown>) => placeOf(input, '/work', '/home/me')
  expect(place({ file_path: '/a/b/c.md' })).toBe('/a/b')
  expect(place({ command: 'cd "/a/my cake" && ls' })).toBe('/a/my cake')
  expect(place({ command: 'cd ~/bread; ls' })).toBe('/home/me/bread')
  expect(place({ command: 'cd oven && ls' })).toBe('/work/oven')
  expect(place({ command: 'cd $X && ls' })).toBe(undefined)
  expect(place({ command: 'ls' })).toBe(undefined)
})

test('a command is known by all its words as `ps` shows them, and a path holds no way out', () => {
  expect(psMatch('\ncargo test --release')).toBe('cargo test --release')
  expect(psMatch('python run.py "first long argument"')).toBe('python run.py first long argument')
  expect(psMatch("a 'b'\n\tc")).toBe('a b c')
  expect(psMatch('""')).toBe('')
  expect(tidy('/work/../other/./x')).toBe('/other/x')
})

test('a command that is over leaves, though another runs in its folder or it was started again', () => {
  const FOLDER = 'cd "/work/my long project folder" && '
  const wait = `${FOLDER}bash wait.sh`
  const pin = `${FOLDER}bash pin.sh >> 'a b.log'`
  const shell = (command: string) => `zsh -c true && eval '${command.replaceAll("'", `'"'"'`).replace(/\n/g, ' ').replace(/\t/g, '?')}' < /dev/null && pwd`
  const row = (id: string, command: string, since: number) => ({ id, owner: 'main', label: id, match: psMatch(command), since })
  const gone = (rows: ReturnType<typeof row>[], ...ps: string[]) => [...endedIn(rows, ps.join('\n'))].sort()
  const waits = [row('w1', wait, 1), row('w2', wait, 2), row('w3', wait, 3)]
  // Another command in the same folder keeps none of them.
  expect(gone([...waits, row('p', pin, 0)], shell(pin))).toEqual(['w1', 'w2', 'w3'])
  // Started again: only the newest is at work, whatever the order of the list. The script's own process is not a second one.
  expect(gone([waits[2]!, waits[0]!, waits[1]!], shell(wait), 'bash wait.sh')).toEqual(['w1', 'w2'])
  // Two at once are two.
  expect(gone(waits, shell(wait), shell(wait))).toEqual(['w1'])
  // Quotes, lines and tabs do not hide one that runs; nor does its length.
  for (const c of [pin, "echo 'it' && \n\tsleep 5", `${FOLDER}run ${'word '.repeat(900)}`]) expect(gone([row('x', c, 1)], shell(c))).toEqual([])
  // Without the shell around it the command itself counts.
  expect(gone([row('x', 'sleep 10', 1)], 'sleep 10')).toEqual([])
  expect(gone([row('x', 'sleep 10', 1)], shell('sleep 1000'))).toEqual(['x'])
})

const COST = '/tmp/usage-line.txt'
test('the terminal draws the cost under the limits, the cloud sessions, the other agents, and figures at any usual width', { options: { usageCostFile: COST, timeEstimates: false } }, async ($, on) => {
  const every: Record<number, () => unknown> = {}
  const LOG = '/work/runs/x.log'
  const store: Record<string, unknown> = { language: 'en' }
  on('clock.every', (_: unknown, e: any) => ((every[e.ms ?? e.intervalMs] = e.run ?? e.callback), { value: undefined }) as any)
  on('clock.now', () => ({ value: 100_000 }) as any)
  on('store.get', (_: unknown, e: any) => ({ value: store[e.key] }) as any)
  on('store.set', () => ({ value: undefined }) as any)
  on('store.keys', () => ({ value: [] }) as any)
  on('ui.panes', () => ({ value: [{ id: 'live-status-console' }] }) as any)
  on('command.register', () => ({ value: { command: 'live-console' } }) as any)
  on('ui.open', () => ({ value: { isPlaced: true } }) as any)
  on('env.get', () => ({ value: '/home/x' }) as any)
  on('session.usage', () => ({ value: { startedAt: 0, context: { window: 1, percent: 1, tokens: 1 }, rateLimits: [{ kind: 'five_hour', percentUsed: 20 }, { kind: 'seven_day', percentUsed: 48 }] } }) as any)
  on('session.model', () => ({ value: 'claude-opus-5-6' }) as any)
  on('session.start', (_: unknown, e: any) => ({ cwd: e.cwd }) as any)
  on('fs.stat', (_: unknown, e: any) => (e.path === COST ? { value: { mtimeMs: 40_000, size: 30 } } : { deny: 'none' }) as any)
  on('fs.read', (_: unknown, e: any) => (e.path === COST ? { value: '10% 5h $40.00 | 1% week $25.00' } : { deny: 'none' }) as any)
  on('process.run', () => ({ value: { exitCode: 0, stdout: '', stderr: '' } }) as any)
  on('tool.call', (_: unknown, e: any) => (e.tool === 'ListAgents' ? { result: { listing: '  bakery-12 [2f2424]  ·  cloud  ·  running' } } : { result: { backgroundTaskId: 'b1' } }) as any)

  await $.session.start({ cwd: '/work', surface: 'terminal', isInteractive: true } as any)
  await $.tool.call({ tool: 'Bash', command: `/s/codex_agent.sh /work/tree /work/brief.md ${LOG} gpt-6.3-astra read medium`, run_in_background: true } as any)

  const drawn = async (bodyColumns: number): Promise<string> => {
    const ui = await $.ui.mount({
      plugin: 'live-status-console', component: 'Pane', requestId: 'live-status-console', surface: 'terminal',
      props: { title: 'x', isFocused: false, bodyColumns, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} },
    } as any)
    const tree = JSON.stringify(await ui.drawn())
    await ui.unmount()
    return tree
  }
  const wide = await drawn(70)
  for (const x of ['$40.00 per 10%', '$25.00 per 1%', 'bakery-12', 'Codex astra 6.3 medium', 'Raster']) expect(wide).toContain(x)
  expect(wide.indexOf('48%')).toBeLessThan(wide.indexOf('$25.00'))
  // The panel's own question for the cloud sessions is nobody's work.
  expect(wide).not.toContain('ListAgents')
  expect(await drawn(23)).toContain('Raster')
  expect(await drawn(18)).not.toContain('Raster')
})

test('a run that is refused leaves no row, and its brief is not read', async ($, on) => {
  const read: string[] = []
  on('clock.every', () => ({ value: undefined }) as any)
  on('clock.now', () => ({ value: 1000 }) as any)
  on('store.get', () => ({ value: undefined }) as any)
  on('process.run', (_: unknown, e: any) => (read.push((e.argv ?? []).join(' ')), { value: { exitCode: 0, stdout: 'PROBLEM\nsecret words', stderr: '' } }) as any)
  on('tool.check', () => ({ decision: 'deny', reason: 'no' }) as any)
  on('tool.call', () => ({ result: {} }) as any)
  await $.tool.call({ tool: 'Bash', command: '/s/codex_agent.sh /work /home/x/.secret /tmp/x.log', run_in_background: true } as any).catch(() => undefined)
  expect(read.filter(x => x.includes('.secret'))).toEqual([])
  const ui = await $.ui.mount({
    plugin: 'live-status-console', component: 'Pane', requestId: 'live-status-console', surface: 'terminal',
    props: { title: 'x', isFocused: false, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} },
  } as any)
  expect(JSON.stringify(await ui.drawn())).not.toContain('Codex')
  await ui.unmount()
})

test("the lead's bar is all the work done against all the work there is", () => {
  const over = { elapsed: 60, isOver: true }
  expect(shareOfAll([over, { elapsed: 20, isOver: false, rest: 100 }])!.toFixed(6)).toBe((80 / 180).toFixed(6))
  // Without an estimate it is taken to be as long as the others are on average.
  expect(shareOfAll([over, { elapsed: 30, isOver: false }])!.toFixed(6)).toBe((90 / 120).toFixed(6))
  expect(shareOfAll([{ elapsed: 30, isOver: false }])).toBeUndefined()
  // Longer than usual is not done.
  expect(shareOfAll([{ elapsed: 95, isOver: false, rest: -5 }])!.toFixed(6)).toBe((0.95).toFixed(6))
})

test('words are put in lines that fit, and the last is cut', () => {
  expect(inLines('Weather · Day and night · Wildlife', 14, 4)).toEqual(['Weather · Day', 'and night ·', 'Wildlife'])
  for (const l of inLines('one two three four five', 7, 2)) expect(l.length).toBeLessThanOrEqual(7)
  expect(inLines('one two three four five', 7, 2)[1]).toContain('…')
})

test('testing is told from other work', () => {
  for (const x of ['Command · cargo test --lib', 'Running the tests', 'checking small runs', 'npx pytest -q']) expect(isTesting(x)).toBe(true)
  for (const x of ['Reading latest.ts', 'Writes the contest page', 'Thinking']) expect(isTesting(x)).toBe(false)
})

test('the figures of the other makers fill their grid and move', () => {
  for (const guest of ['gemini', 'codex'] as const) {
    const grid = guestPixels(guest, 0)
    expect(grid.length).toBe(FIGURE_ROWS * 2)
    for (const row of grid) expect(row.length).toBe(FIGURE_COLUMNS * 2)
    expect(cellsOf(grid)).not.toBe(cellsOf(guestPixels(guest, 1)))
  }
})

test('a road map may say what its percentage is of', () => {
  expect(roadmapIn('{"scope":"phase 1","phases":[]}')?.scope).toBe('phase 1')
  expect(roadmapIn('{"phases":[]}')).not.toHaveProperty('scope')
})

test('a run started with a variable in its command is listed once', () => {
  const run = { id: 'a', owner: 'main', kind: 'codex' as const, what: 'x', task: '$PWD', brief: '/w/$S/b.md', log: '/w/$S/one.log', match: '$S/one.log', bg: true, since: 1 }
  const found = { ...run, id: 'ps:7', task: 'Read it', brief: '/t/b.md', log: '/t/one.log', match: '/t/one.log', since: 9 }
  expect(joinRun([run], found)).toEqual([{ ...found, id: 'a', since: 1 }])
  expect(joinRun([run], { ...found, log: '/t/two.log' }).length).toBe(2)
  expect(joinRun([run], { ...found, kind: 'gemini' as const }).length).toBe(2)
  expect(joinRun([], found)).toEqual([found])
})

test('what a command is remembered under does not tell its words', () => {
  const kind = kindOf('curl -H "Authorization: Bearer abcdefghijklmnop" https://example.org')
  expect(kind).toMatch(/^run:[0-9a-z]+$/)
  expect(kindOf('sleep 10')).toBe(kindOf('sleep 25'))
  expect(kindOf('sleep 10')).not.toBe(kindOf('make 10'))
})

test('a command is told from one that only begins like it', () => {
  expect(isShown("zsh -c eval 'sleep 10' < /dev/null", 'sleep 10')).toBe(true)
  expect(isShown("zsh -c eval 'sleep 1000' < /dev/null", 'sleep 10')).toBe(false)
  expect(isShown('nosleep 10', 'sleep 10')).toBe(false)
  expect(isShown('sleep 1000\nsleep 10', 'sleep 10')).toBe(true)
})

test('lines are measured in cells', () => {
  expect(cellsWide('ab')).toBe(2)
  expect(cellsWide('\u6f22\u5b57')).toBe(4)
  for (const l of inLines('\u6f22'.repeat(15), 15, 3)) expect(cellsWide(l)).toBeLessThanOrEqual(15)
  expect(inLines('\u6f22'.repeat(15), 15, 3).join('')).toBe('\u6f22'.repeat(15))
  expect(inLines('\u{1f600}'.repeat(20), 9, 2).join('')).not.toMatch(/[\ud800-\udbff](?![\udc00-\udfff])/)
})

test('the steps of the phase under way are told by their marks', () => {
  const way = (state: string, ...done: boolean[]) => roadmapIn(JSON.stringify({ phases: [{ name: 'A', state: 'done', steps: [{ name: 'x', done: true }] }, { name: 'B', state, steps: done.map(d => ({ name: 's', done: d })) }] }))
  // Those behind first, then the one in hand, then those ahead, in whatever order they were done.
  expect(stepMarks(way('running', true, false, true, false))).toEqual(['ok', 'ok', 'now', 'tr'])
  expect(stepMarks(way('running', true, true))).toEqual(['ok', 'ok'])
  expect(stepMarks(way('running'))).toEqual([])
  expect(stepMarks(way('open', false))).toEqual([])
  expect(stepMarks(null)).toEqual([])
})

test('a command that only waits or watches has no row of its own', () => {
  for (const x of ['Wait for new replies from the cloud sessions', "Watch the batch's health in the background"]) expect(isQuiet(x)).toBe(true)
  for (const x of ['Run the long tests', 'Build and wait for the server', 'Watchdog tests', 'Waiter']) expect(isQuiet(x)).toBe(false)
})

test('a figure bears the letter of its model, in a corner no figure uses', () => {
  const letters = { 'claude-opus-5-6': 'o', 'claude-sonnet-5-6': 's', 'claude-haiku-5-5': 'h', 'claude-fable-5-2': 'f', 'Gemini neon medium': 'n', 'Codex astra 6.3 medium': 'a', 'Codex sol 6.3 medium': 's', 'Gemini/agy sonnet 5.5 medium': 's', 'Codex (default)': '', '': '' }
  for (const [model, letter] of Object.entries(letters)) expect(modelLetter(model)).toBe(letter)
  const corner = (cells: string): number[] => [...new Uint32Array(Uint8Array.from(atob(cells), c => c.charCodeAt(0)).buffer)].slice((FIGURE_ROWS - 1) * FIGURE_COLUMNS * 3).slice(0, 3)
  expect(corner(figureCells('code', 'arbeitet', 0, 'claude-opus-5-6'))[0]).toBe('o'.charCodeAt(0))
  for (const role of ROLES)
    for (const mood of MOODS)
      for (const take of [0, 1, 4]) {
        const [, front, back] = corner(figureCells(role, mood, take))
        expect(front).toBe(back)
      }
})
