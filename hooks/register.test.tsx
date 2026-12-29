import { expect, test } from 'claude-code/testing'
import { CARDS, moved, orderIn } from './order'

// The kit has it, but its types leave it out.
declare const setTimeout: (run: (value?: unknown) => void, ms: number) => unknown

const PANE = {
  plugin: 'live-status-console',
  component: 'Pane',
  requestId: 'live-status-console',
  props: {
    title: 'Live-Status',
    isFocused: false,
    bodyColumns: 45,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 40 },
    view: {},
  },
} as const

// What stands beneath the mod in every test: the engine's own answers.
const engine = (
  on: any,
  open: () => unknown = () => ({ value: { isPlaced: true } }),
  rateLimits: unknown[] = [],
  clock: { at: number } = { at: 1000 },
  store: Record<string, unknown> = {},
  panes?: { id: string }[],
) => {
  if (panes) on('ui.panes', () => ({ value: [...panes] }))
  // The tests read German unless one says otherwise, whatever the computer speaks.
  store.language ??= 'de'
  on('clock.every', () => ({ value: undefined }))
  on('clock.now', () => ({ value: clock.at }))
  on('store.get', (_: unknown, e: { key: string }) => ({ value: store[e.key] }))
  on('store.set', (_: unknown, e: { key: string; value: unknown }) => {
    store[e.key] = e.value
    return { value: undefined }
  })
  on('store.keys', () => ({ value: Object.keys(store) }))
  on('store.delete', (_: unknown, e: { key: string }) => {
    delete store[e.key]
    return { value: undefined }
  })
  on('command.register', () => ({ value: { command: 'live-console' } }))
  on('ui.open', open)
  on('session.usage', () => ({
    value: { startedAt: 0, context: { window: 1000000, percent: 12, tokens: 120000 }, rateLimits },
  }))
  on('session.model', () => ({ value: 'claude-opus-5-6' }))
  on('session.start', (_: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  on('turn.start', (_: unknown, e: { turnId: string }) => ({ turnId: e.turnId }))
}

const shown = async ($: any, surface: string): Promise<string> => {
  const ui = await $.ui.mount({ ...PANE, surface })
  // A button's handle is a random number, which could hold any digits a test looks for.
  const tree = JSON.stringify(await ui.drawn()).replace(/"handle":\d+/g, '')
  await ui.unmount()
  return tree
}

test('every surface shows the limits, then the agents, with the steps to come, and no plan, history or tiles', async ($, on) => {
  engine(on)
  on('tool.call', () => ({ result: {} }))

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.tool.call({ tool: 'Bash', command: 'ls', description: 'Dateien auflisten' })
  await $.tool.call({ tool: 'mcp__ccd_turn__update_plan', items: [{ content: 'Erster Schritt', status: 'completed' }, { content: 'Zweiter Schritt', status: 'pending' }] })

  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile']) {
    const tree = await shown($, surface)
    expect(tree).not.toContain('Dateien auflisten')
    expect(tree).not.toContain('Verlauf')
    // The arrows name their card as well, after all that stands in it.
    const said = tree.replace(/[^"]*: nach (oben|unten)/g, '')
    const order = ['Nutzungslimit', 'Agenten', 'Erster Schritt', 'Zweiter Schritt'].map(x => said.lastIndexOf(x))
    expect(order.every((x, i) => x > (order[i - 1] ?? -1))).toBe(true)
    for (const gone of ['Kontext', 'Kosten', 'Aufrufe', 'Plan']) expect(tree).not.toContain(gone)
  }
  expect(await shown($, 'desktop')).toContain('<svg')
})

// A drawing waits for calls in flight, so the events are raised one by one with none open.
test('the approval state ends as soon as the call may run', async ($, on) => {
  engine(on)
  const raise = $ as any
  on('classic.PermissionRequest', () => ({}))
  on('tool.run', () => ({ result: {} }))

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await raise.turn.start({ text: 'Los', turnId: 't1' })
  await raise.classic.PermissionRequest({ tool_name: 'Bash', tool_input: { command: 'ls' } })
  expect(await shown($, 'desktop')).toContain('Freigabe nötig')

  await raise.tool.run({ tool: 'Bash', tool_use_id: 'b1', command: 'ls' })
  const after = await shown($, 'desktop')
  expect(after).not.toContain('Freigabe nötig')
  expect(after).toContain('Wartet auf das Modell')
})

test('hostile text in an agent stays text in the drawing', async ($, on) => {
  withAgents(on, { at: 1000 })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await spawn($, 'echo "<b>&amp;</b>" \u0007 \u0000 x', 'Explore')
  expect(await shown($, 'desktop')).toContain('&lt;b&gt;')
})

test('the panel opens by itself once a window is there, and stays closed once the person closed it', async ($, on) => {
  let hasWindow = false
  let opened = 0
  const panes: { id: string }[] = []
  engine(on, () => {
    if (!hasWindow) throw new Error('no surface is attached')
    opened++
    panes.push({ id: 'live-status-console' })
    return { value: { isPlaced: true } }
  }, undefined, undefined, undefined, panes)
  let waits = 0
  on('clock.after', () => {
    waits++
    return { value: undefined }
  })
  on('command.run', () => ({ text: 'Reloaded' }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  expect(opened).toBe(0)

  hasWindow = true
  await ($ as any).turn.start({ text: 'Los', turnId: 't1' })
  await ($ as any).turn.start({ text: 'Weiter', turnId: 't2' })
  await shown($, 'desktop')
  expect(opened).toBe(1)

  panes.length = 0
  await ($ as any).turn.start({ text: 'Noch mal', turnId: 't3' })
  expect(opened).toBe(1)

  // Reloading the plugins brings it back, even where this one is unchanged and keeps running.
  expect((await ($ as any).command.run({ command: 'reload-plugins', args: '' })).text).toBe('Reloaded')
  expect(waits).toBe(1)
  await ($ as any).turn.start({ text: 'Und weiter', turnId: 't4' })
  expect(opened).toBe(2)
})

test('a fresh load leaves a panel alone that is still open', async ($, on) => {
  let opened = 0
  engine(on, () => {
    opened++
    return { value: { isPlaced: true } }
  }, undefined, undefined, undefined, [{ id: 'live-status-console' }])
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await ($ as any).turn.start({ text: 'Los', turnId: 't1' })
  expect(opened).toBe(0)
})

test('the limits show their percent, and are marked only while the plan is used', async ($, on) => {
  engine(on, undefined, [
    { kind: 'five_hour', percentUsed: 71, resetsAt: new Date(1000 + 43 * 60_000).toISOString() },
    { kind: 'seven_day', percentUsed: 99.7, resetsAt: new Date(1000 + 50 * 3_600_000).toISOString() },
  ])
  on('turn.complete', () => ({ text: '' }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile']) {
    const tree = await shown($, surface)
    expect(tree).toContain('71')
    expect(tree).toContain('99')
    expect(tree).toContain('neu in 43 Min.')
    expect(tree).toContain('neu in 2 T. 2 Std.')
    expect(tree).not.toContain('wird verbraucht')
  }

  await ($ as any).turn.start({ text: 'Los', turnId: 't1' })
  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile']) expect(await shown($, surface)).toContain('wird verbraucht')

  await ($ as any).turn.complete({ turnId: 't1', reason: 'answer', answer: '' })
  expect(await shown($, 'desktop')).not.toContain('wird verbraucht')
})

test('a limit whose reset has passed is empty again, and a moved one is taken over', async ($, on) => {
  engine(on, undefined, [{ kind: 'five_hour', percentUsed: 88, resetsAt: new Date(500).toISOString() }])
  on('session.measure', (_: unknown, e: any) => ({ changed: e.changed }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const over = await shown($, 'terminal')
  expect(over).toContain('zurückgesetzt')
  expect(over).not.toContain('88')

  await ($ as any).session.measure({
    context: { window: 1000000 },
    rateLimits: [{ kind: 'five_hour', percentUsed: 42 }],
    changed: ['rateLimits'],
  })
  expect(await shown($, 'terminal')).toContain('42')
})

// An agent's life, raised one event at a time as the engine does.
const withAgents = (on: any, clock: { at: number }) => {
  const store: Record<string, unknown> = { 'session:alt': {} }
  const spawned: string[] = []
  const filled: any[] = []
  engine(on, undefined, undefined, clock, store)
  on('ui.panes', () => ({ value: [{ id: 'live-status-console' }] }) as any)
  on('prompt.submit', (_: unknown, e: any) => ({ text: e.text }))
  on('prompt.read', () => ({ value: { text: '', cursor: 0 } }))
  on('prompt.fill', (_: unknown, e: any) => {
    filled.push(e)
    return { isFilled: true }
  })
  on('agent.spawn', (_: unknown, e: { prompt: string }) => {
    spawned.push(e.prompt)
    return { model: 'claude-haiku-5-5', agentId: `a${spawned.length}` }
  })
  on('turn.complete', () => ({ text: '' }))
  return { store, spawned, filled }
}

const spawn = ($: any, description: string, subagentType: string, more = {}) =>
  $.agent.spawn({ prompt: 'Aufgabe', description, subagentType, ...more })

test('an agent is shown while it works, celebrates, and is ticked off', async ($, on) => {
  const clock = { at: 1000 }
  const { spawned, store } = withAgents(on, clock)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile']) expect(await shown($, surface)).toContain('niemand aktiv')

  await spawn($, 'Preise recherchieren', 'Explore')
  expect(spawned[0]).toContain('VORSCHLAG:')
  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile']) {
    const tree = await shown($, surface)
    expect(tree).toContain('Preise recherchieren')
    expect(tree).toContain('Rechercheur')
    // The terminal says in a word what somebody is up to; a click tells the rest.
    expect(tree).toContain(surface === 'terminal' ? 'arbeitet · ' : 'Legt gerade los')
    expect(tree).toContain('Restzeit noch offen')
  }

  clock.at = 61_000
  await ($ as any).turn.complete({ turnId: 'x', agentId: 'a1', reason: 'answer', answer: 'Fertig.' })
  expect(await shown($, 'desktop')).toContain('erledigt')
  expect(Object.keys(store).sort()).toEqual(['durations', 'language'])
  expect(store.durations).toEqual({ Explore: [60_000] })

  // Once it has celebrated it is ticked off. A turn that starts by itself changes nothing, the person's message begins anew.
  clock.at = 80_000
  const listed = async (isListed: boolean) => {
    for (const surface of ['terminal', 'desktop', 'vscode', 'mobile']) {
      const tree = await shown($, surface)
      // In the terminal one that is through is only counted.
      expect(tree.includes('Preise recherchieren')).toBe(isListed && surface !== 'terminal')
      expect(tree.includes('1 fertig')).toBe(isListed)
    }
  }
  const say = async (kind: string, turnId: string) => {
    await ($ as any).prompt.submit({ text: 'Weiter', wait: false, origin: { kind } })
    await ($ as any).turn.start({ text: 'Weiter', turnId })
    await listed(kind === 'task-notification')
    await ($ as any).turn.complete({ turnId, reason: 'answer', answer: '' })
  }
  await say('task-notification', 't2')
  await say('composer', 't3')

  // The next of its type is estimated from the last.
  await spawn($, 'Noch eine Suche', 'Explore')
  expect(await shown($, 'desktop')).toContain('noch ≈ 60 s')
  expect(await shown($, 'desktop')).toContain('1 aktiv')
})

test('suggestions can be picked and go to the prompt box, not straight to the model', async ($, on) => {
  const { filled } = withAgents(on, { at: 1000 })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await spawn($, 'Code prüfen', 'general-purpose')
  await ($ as any).turn.complete({
    turnId: 'x',
    agentId: 'a1',
    reason: 'answer',
    answer: 'Alles gut.\n\nVORSCHLAG: Tests für den Login ergänzen.\n- **VORSCHLAG:** Alte Skripte löschen.',
  })
  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile']) {
    expect(await shown($, surface)).toContain('Tests für den Login ergänzen.')
    expect(await shown($, surface)).toContain('Tester · Code prüfen')
  }

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' } as any)
  expect(await ui.find({ key: 'ideas-take' })).toBeUndefined()
  await ui.press({ key: 'pick-a1-1000-1' })
  await ui.press({ key: 'ideas-take' })
  await ui.unmount()
  expect(filled.length).toBe(1)
  expect(filled[0].text).toBe('Bitte setze diesen Vorschlag um: Alte Skripte löschen.')
  const after = await shown($, 'desktop')
  expect(after).toContain('Tests für den Login ergänzen.')
  expect(after).not.toContain('Alte Skripte löschen.')
})

test('a click on a figure shows its task, and a second one hides it', async ($, on) => {
  withAgents(on, { at: 1000 })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await spawn($, 'Code prüfen', 'general-purpose')
  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface } as any)
    expect(await ui.find({ key: 'view-a1' })).toBeUndefined()
    await ui.press({ key: 'look-a1' })
    expect(JSON.stringify(await ui.drawn())).toContain('Aufgabe')
    expect(await ui.find({ key: 'view-a1' })).toBeDefined()
    await ui.press({ key: 'look-a1' })
    expect(await ui.find({ key: 'view-a1' })).toBeUndefined()
    await ui.unmount()
  }
})

test('only the agent that asks is shown waiting for approval', async ($, on) => {
  withAgents(on, { at: 1000 })
  on('classic.PermissionRequest', () => ({}))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await spawn($, 'Eins', 'Explore')
  await spawn($, 'Zwei', 'Explore')
  await ($ as any).classic.PermissionRequest({ tool_name: 'Bash', tool_input: { command: 'ls' }, agent_id: 'a2' })
  const tree = await shown($, 'desktop')
  expect(tree.split('Braucht deine Freigabe').length - 1).toBe(2) // its drawing and its alt text
  expect(tree).toContain('Rechercheur 2: Braucht deine Freigabe. Zwei')
  expect(tree).toContain('1 aktiv · 1 wartet')
})

test("a workflow's agent keeps its task word for word", async ($, on) => {
  const { spawned } = withAgents(on, { at: 1000 })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await spawn($, 'Schritt', 'general-purpose', { workflow: { runId: 'wf_1', agentIndex: 1 } })
  expect(spawned[0]).toBe('Aufgabe')
})

test('a step to come moves into hand, is ticked off with its time, and goes with the next task', async ($, on) => {
  const clock = { at: 1000 }
  withAgents(on, clock)
  on('tool.call', () => ({ result: {} }))
  const raise = $ as any
  const plan = (input: object) => $.tool.call({ tool: 'mcp__ccd_turn__update_plan', ...input } as any)
  const has = async (...wanted: string[]) => {
    for (const surface of ['terminal', 'desktop', 'vscode', 'mobile']) for (const x of wanted) expect(await shown($, surface)).toContain(x)
  }
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await raise.turn.start({ text: 'Los', turnId: 't1' })
  await plan({ items: ['Lesen', 'Bauen', 'Testen'].map((content, i) => ({ content, status: i ? 'pending' : 'in_progress' })) })
  await has('1 aktiv · 2 offen')
  clock.at = 31_000
  await plan({ advance: true })
  await has('1 aktiv · 1 fertig · 1 offen', '30 s', 'Projektleiter', 'Bauen')

  // Left unfinished: what was in hand is open again.
  await raise.turn.complete({ turnId: 't1', reason: 'aborted', answer: '' })
  await has('1 fertig · 2 offen')
  await raise.prompt.submit({ text: 'Weiter', wait: false, origin: { kind: 'composer' } })
  await raise.turn.start({ text: 'Weiter', turnId: 't2' })
  await has('1 aktiv · 1 offen')
  expect(await shown($, 'desktop')).not.toContain('Lesen')
  // The app counts its steps from the first, listed or not.
  await plan({ done: [2], start: 3 })
  await has('1 aktiv · 1 fertig')
  expect(await shown($, 'desktop')).toContain('Bauen')
})

test('a report handed in with a tool counts, not the aside the agent ends on', async ($, on) => {
  withAgents(on, { at: 1000 })
  on('tool.call', () => ({ result: {} }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await spawn($, 'Layout beschreiben', 'general-purpose')
  await $.tool.call({ tool: 'SubagentHandback', agentId: 'a1', message: 'Drei Bereiche gefunden.\n\nVerbesserungsvorschlag: Knopf neben den Text setzen.' } as any)
  await ($ as any).turn.complete({ turnId: 'x', agentId: 'a1', reason: 'answer', answer: 'STATUS: 100 % | fertig' })
  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile']) {
    const tree = await shown($, surface)
    if (surface !== 'terminal') expect(tree).toContain('Drei Bereiche gefunden.')
    expect(tree).toContain('Knopf neben den Text setzen.')
  }
  // In the terminal the report comes with a click.
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' } as any)
  await ui.press({ key: 'look-a1' })
  expect(JSON.stringify(await ui.drawn())).toContain('Drei Bereiche gefunden.')
  await ui.unmount()
})

test('the newest picture of the project shows, the others can be leafed to, and a click opens the one shown', async ($, on) => {
  engine(on, undefined, [], { at: 10 * 60_000 })
  on('session.cwd', () => ({ value: 'D:/Spiel' }))
  on('session.info', () => ({ value: { platform: 'windows' } }) as any)
  on('env.get', () => ({ value: 'Windows_NT' }))
  on('fs.exists', () => ({ value: true }))
  on('process.hookEnv', () => ({ value: { CLAUDE_PLUGIN_ROOT: 'C:/mod' } }))
  let opened = ''
  on('process.run', (_: unknown, e: any) => {
    opened = JSON.stringify(e)
    return { value: { exitCode: 0, stdout: '', stderr: '' } } as any
  })
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='
  on('process.spawn', async function* (_: unknown, __: unknown) {
    yield { stream: 'stdout', text: `BILD\tD:\\Spiel\\Fotos\\alt.png\t60000\t1920\t1080\t${png}\r\n\r\nBILD\tD:\\Spiel\\Fo` }
    yield { stream: 'stdout', text: `tos\\neu.png\t300000\t1920\t1080\t${png}\r\nLISTE\tD:\\Spiel\\Fotos\\neu.png|300000\tD:\\Spiel\\Fotos\\alt.png|60000\r\n` }
    return { value: { code: 0, signal: null } }
  } as any)
  on('tool.call', () => ({ result: {} }))

  await $.session.start({ cwd: 'D:/Spiel', surface: 'desktop', isInteractive: true })
  await $.tool.call({ tool: 'Bash', command: 'ls' })
  const tree = await shown($, 'desktop')
  expect(tree).toContain(png)
  expect(tree.lastIndexOf('Fotos/neu.png')).toBeGreaterThan(tree.lastIndexOf('Agenten'))
  expect(tree.split('neu.png').length).toBe(2)
  expect(tree).not.toContain('alt.png')
  expect(await shown($, 'terminal')).not.toContain(png)

  const ui = await ($ as any).ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'photo-open' })
  expect(opened).toContain('neu.png')
  expect(tree).toContain('Bild 1 von 2')
  expect(tree).not.toContain('photo-newer')

  await ui.press({ key: 'photo-older' })
  const drawn = async () => JSON.stringify(await ui.drawn())
  const older = await drawn()
  expect(older).toContain('Fotos/alt.png')
  expect(older).toContain('Bild 2 von 2')
  expect(older).not.toContain('photo-older')
  await ui.press({ key: 'photo-open' })
  expect(opened).toContain('alt.png')
  await ui.press({ key: 'photo-newer' })
  expect(await drawn()).toContain('Fotos/neu.png')
  await ui.unmount()
})

test('the road map shows what is left of the whole project, and follows its file', async ($, on) => {
  engine(on)
  on('session.cwd', () => ({ value: 'D:/Spiel' }))
  let at = 1
  let isReady = false
  let filled = ''
  on('prompt.read', () => ({ value: { text: '' } }) as any)
  on('prompt.fill', (_: unknown, e: any) => {
    filled = e.text
    return { isFilled: true } as any
  })
  on('fs.stat', () => ({ value: { mtimeMs: at } }) as any)
  on('fs.read', () => ({
    value: JSON.stringify({
      ziel: 'Ein kleines Spiel',
      phasen: [
        { name: 'Laufen', stand: 'fertig' },
        { name: 'Klang', stand: 'abnahme', stunden: [5, 5] },
        { name: 'Pferd', stand: 'läuft', stunden: [2, 4], schritte: [{ name: 'Modell', fertig: isReady }, { name: 'Reiten' }] },
        { name: 'Build', stand: 'offen', stunden: [1, 2] },
      ],
    }),
  }))
  on('tool.call', () => ({ result: {} }))

  await $.session.start({ cwd: 'D:/Spiel', surface: 'desktop', isInteractive: true })
  await $.tool.call({ tool: 'Bash', command: 'ls' })
  for (const surface of ['desktop', 'terminal']) {
    const tree = await shown($, surface)
    for (const x of ['Fahrplan', 'Ein kleines Spiel', 'wartet auf dich', 'Reiten', '3–6 Std.', 'Klang: abnehmen']) expect(tree).toContain(x)
  }

  // The lead shows them as blocks: one in hand, one ahead.
  expect((await shown($, 'terminal')).match(/■/g)?.length).toBe(2)
  // One of four is done, and none of the two steps of the one under way.
  expect(await shown($, 'desktop')).toContain('25 %')
  expect(await shown($, 'desktop')).not.toContain('Laufen')
  const ui = await ($ as any).ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'way' })
  expect(JSON.stringify(await ui.drawn())).toContain('Laufen')
  await ui.press({ key: 'way' })
  await ui.press({ key: 'accept' })
  expect(filled).toBe('Klang ist abgenommen. Weiter mit: Build.')
  await ui.unmount()

  at = 2
  isReady = true
  await $.tool.call({ tool: 'Bash', command: 'ls' })
  expect(await shown($, 'desktop')).toContain('2–4 Std.')
  expect(await shown($, 'desktop')).toContain('38 %')
})

test('the whole panel fits its height: the picture and the road map share what the agents leave', async ($, on) => {
  engine(on, undefined, [
    { kind: 'five_hour', percentUsed: 38, resetsAt: new Date(9e6).toISOString() },
    { kind: 'seven_day', percentUsed: 40, resetsAt: new Date(72 * 36e5).toISOString() },
  ])
  on('session.cwd', () => ({ value: 'D:/Spiel' }))
  on('session.info', () => ({ value: { platform: 'windows' } }) as any)
  on('env.get', () => ({ value: 'Windows_NT' }))
  on('fs.exists', () => ({ value: true }))
  on('fs.stat', () => ({ value: { mtimeMs: 7 } }) as any)
  on('fs.read', () => ({
    value: JSON.stringify({
      ziel: 'Ein kleines Spiel, fertig gepackt für Windows und in einer halben Stunde durchgespielt',
      phasen: [
        { name: 'Laufen', stand: 'fertig' },
        { name: 'Klang', stand: 'abnahme' },
        { name: 'Pferd', stand: 'offen', stunden: [2, 4], schritte: ['Entwurf', 'Modell', 'Gangarten', 'Reiten', 'Rufen', 'Abnahme'].map(name => ({ name })) },
        { name: 'Menüs', stand: 'offen', stunden: [1, 2] },
        { name: 'Leistung', stand: 'offen', stunden: [1, 2] },
        { name: 'Build', stand: 'offen', stunden: [1, 2] },
      ],
    }),
  }))
  on('process.hookEnv', () => ({ value: { CLAUDE_PLUGIN_ROOT: 'C:/mod' } }))
  // One picture as wide as a screen, one as tall as a phone.
  on('process.spawn', async function* () {
    yield { stream: 'stdout', text: 'BILD\tD:/a.png\t2\t1920\t1080\t/9j/AAAA\nBILD\tD:/b.png\t1\t1000\t3000\tiVBORAAA\nLISTE\tD:/a.png|2\tD:/b.png|1\n' }
    return { value: { code: 0, signal: null } }
  } as any)
  on('tool.call', () => ({ result: {} }))
  await $.session.start({ cwd: 'D:/Spiel', surface: 'desktop', isInteractive: true })
  await $.tool.call({ tool: 'mcp__ccd_turn__update_plan', items: Array.from({ length: 9 }, (_, i) => ({ content: `Schritt ${i + 1}`, status: 'pending' })) } as any)

  const heightOf = (n: any): number => {
    if (!n || typeof n !== 'object' || n.props?.position === 'absolute') return 0
    if (n.type === 'Svg') return n.props.height
    const parts = (n.children ?? []).map(heightOf).filter((h: number) => h > 0)
    if (n.type === 'Box' && n.props?.flexDirection === 'row') return Math.max(0, ...parts)
    return parts.reduce((a: number, h: number) => a + h, 0) + (n.props?.gap === 'sm' ? 8 * (parts.length - 1) : 0)
  }
  const draw = async (bodyRows: number) => {
    const ui = await ($ as any).ui.mount({ ...PANE, props: { ...PANE.props, scroll: { offset: 0, bodyRows } }, surface: 'desktop' })
    const tree = await ui.drawn()
    await ui.unmount()
    const text = JSON.stringify(tree)
    const photo = /width=\\"(\d+)\\" height=\\"(\d+)\\" preserveAspectRatio/.exec(text)
    return { text, height: heightOf(tree), photo: Number(photo?.[2]) }
  }

  // Room enough: the picture is whole, and each step of the next stretch has its line.
  const tall = await draw(80)
  // 357 pixels wide, 16:9.
  expect(tall.photo).toBe(201)
  expect(tall.text).toContain('data:image/jpeg;base64,/9j/AAAA')
  expect(tall.text).toContain('>Gangarten<')
  expect(tall.text).toContain('Schritt 9')
  // It is never drawn as an Image, which is as high as whole rows of text.
  expect(tall.text).not.toContain('"type":"Image"')
  // What waits for the person stands above the agents.
  expect(tall.text).toContain('Klang wartet auf dich')
  expect(tall.text.indexOf('Klang wartet auf dich')).toBeLessThan(tall.text.indexOf('Agenten: 9 offen'))

  // Less of it: the panel still fits, down to a small window.
  for (const rows of [60, 56, 52, 48, 44, 40]) {
    const { height, photo, text } = await draw(rows)
    expect(height).toBeLessThan(rows * 18 + 1)
    // Never less than three fifths of its height.
    expect(photo).toBeGreaterThanOrEqual(120)
    for (const x of ['Pferd', 'Build', 'Schritt 1']) expect(text).toContain(x)
  }
  expect((await draw(40)).text).toContain('weitere offen')
  // Where the surface does not say how high it is, nothing is left out.
  expect((await draw(0)).height).toBe(tall.height)

  // A tall picture is cut to 16:10.
  const ui = await ($ as any).ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'photo-older' })
  await ui.unmount()
  const older = await draw(90)
  expect(older.photo).toBe(223)
  expect(older.text).toContain('data:image/png;base64,iVBORAAA')
})

test('the forecast says whether a limit lasts, and names the one that does not', async ($, on) => {
  const H = 3_600_000
  const five = (percentUsed: number, left: number) => ({ kind: 'five_hour', percentUsed, resetsAt: new Date(1000 + left * H).toISOString() })
  let limits = [five(38, 2.5)]
  engine(on, undefined, limits)
  on('session.measure', (_: unknown, e: any) => ({ changed: e.changed }))
  const measure = async (next: typeof limits) => {
    limits = next
    await ($ as any).session.measure({ context: { window: 1000000 }, rateLimits: limits, changed: ['rateLimits'] })
  }
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  expect(await shown($, 'desktop')).toContain('Reicht bei diesem Tempo bis zum Neustart')
  // 80 % in two and a half hours: the last fifth lasts 37 minutes more.
  await measure([five(80, 2.5)])
  for (const surface of ['desktop', 'terminal']) expect(await shown($, surface)).toContain('5 Stunden: bei diesem Tempo voll in ≈ 38 Min.')
  // Only just begun: too early to say.
  await measure([five(3, 4.9)])
  expect(await shown($, 'desktop')).not.toContain('diesem Tempo')
})

test('a tone sounds when Claude is done after a while or asks, and not once it is switched off', async ($, on) => {
  const clock = { at: 100_000 }
  const store: Record<string, unknown> = {}
  engine(on, undefined, [], clock, store)
  on('session.info', () => ({ value: { platform: 'windows' } }) as any)
  on('env.get', () => ({ value: 'Windows_NT' }))
  on('process.hookEnv', () => ({ value: { CLAUDE_PLUGIN_ROOT: 'C:/mod' } }))
  const heard: string[] = []
  on('process.run', (_: unknown, e: any) => {
    const sound = /(done|ask)\.wav/.exec(JSON.stringify(e))
    if (sound) heard.push(sound[1]!)
    return { value: { exitCode: 0, stdout: '', stderr: '' } } as any
  })
  on('turn.complete', () => ({ text: '' }))
  on('classic.PermissionRequest', () => ({}))
  const turn = async (ms: number, reason = 'answer') => {
    await ($ as any).turn.start({ text: 'Los', turnId: 't' })
    clock.at += ms
    await ($ as any).turn.complete({ turnId: 't', reason, answer: '' })
    await new Promise(done => setTimeout(done, 20))
    clock.at += 10_000
  }
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await turn(4_000)
  await turn(60_000, 'aborted')
  expect(heard).toEqual([])
  await turn(60_000)
  expect(heard).toEqual(['done'])
  await ($ as any).classic.PermissionRequest({ tool_name: 'Bash', tool_input: { command: 'ls' } })
  await new Promise(done => setTimeout(done, 20))
  expect(heard).toEqual(['done', 'ask'])

  clock.at += 10_000
  const ui = await ($ as any).ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'chimes' })
  expect(store.chimes).toBe(false)
  await turn(60_000)
  expect(heard).toEqual(['done', 'ask'])
  await ui.unmount()
})

test('from three on, the steps that are done are counted in one line, and a click lists them', async ($, on) => {
  const clock = { at: 1000 }
  withAgents(on, clock)
  on('tool.call', () => ({ result: {} }))
  const plan = (input: object) => $.tool.call({ tool: 'mcp__ccd_turn__update_plan', ...input } as any)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await ($ as any).turn.start({ text: 'Los', turnId: 't1' })
  await plan({ items: ['Eins', 'Zwei', 'Drei', 'Vier', 'Acht'].map((content, i) => ({ content, status: i < 2 ? 'completed' : i === 2 ? 'in_progress' : 'pending' })) })
  expect(await shown($, 'desktop')).toContain('Eins: fertig')
  await plan({ advance: true })

  const ui = await ($ as any).ui.mount({ ...PANE, surface: 'desktop' })
  const drawn = async () => JSON.stringify(await ui.drawn())
  expect(await drawn()).toContain('3 Schritte geschafft')
  expect(await drawn()).not.toContain('Eins')
  expect(await drawn()).toContain('60 %')
  expect(await drawn()).toContain('Acht: offen')
  await ui.press({ key: 'work' })
  expect(await drawn()).toContain('Eins: fertig')
  await ui.press({ key: 'look-chef' })
  expect(await drawn()).toContain('Los. ')
  await ui.unmount()
})

test('in English no German word is left on any surface, and the command changes the language for good', async ($, on) => {
  const H = 3_600_000
  const clock = { at: 1000 }
  const store: Record<string, unknown> = { language: 'en' }
  const reset = (hours: number) => new Date(1000 + hours * H).toISOString()
  engine(
    on,
    undefined,
    [
      { kind: 'five_hour', percentUsed: 80, resetsAt: reset(2.5) },
      { kind: 'seven_day', percentUsed: 10, resetsAt: reset(50) },
      { kind: 'spend_limit', percentUsed: 5, resetsAt: new Date(500).toISOString() },
    ],
    clock,
    store,
  )
  let invalidated = 0
  on('ui.invalidate', () => {
    invalidated += 1
    return { value: undefined }
  })
  on('ui.panes', () => ({ value: [{ id: 'live-status-console' }] }) as any)
  on('ui.toast', () => ({ value: undefined }))
  on('ui.log', () => ({ value: undefined }))
  on('env.get', () => ({ value: undefined }))
  on('session.info', () => ({ value: { platform: 'windows' } }) as any)
  on('fs.exists', () => ({ value: false }))
  on('fs.list', () => ({ value: [] }))
  on('process.hookEnv', () => ({ value: {} }))
  on('session.cwd', () => ({ value: 'D:/game' }))
  on('fs.stat', () => ({ value: { mtimeMs: 1 } }) as any)
  on('fs.read', () => ({
    value: JSON.stringify({
      goal: 'A small game',
      phases: [
        { name: 'Walking', state: 'done' },
        { name: 'Sound', state: 'review' },
        { name: 'Horse', state: 'running', hours: [2.5, 4], steps: [{ name: 'Model', done: true }, { name: 'Riding' }] },
        { name: 'Build', state: 'open', hours: [1, 2], steps: [{ name: 'Pack' }] },
      ],
    }),
  }))
  let spawned = 0
  const prompts: string[] = []
  on('agent.spawn', (_: unknown, e: { prompt: string }) => {
    prompts.push(e.prompt)
    return { model: 'claude-haiku-5-5', agentId: `a${++spawned}` }
  })
  on('turn.complete', () => ({ text: '' }))
  on('tool.call', () => ({ result: {} }))
  on('classic.PermissionRequest', () => ({}))
  const raise = $ as any

  const seen: string[] = []
  const look = async () => {
    for (const surface of ['terminal', 'desktop', 'vscode', 'mobile']) {
      const ui = await raise.ui.mount({ ...PANE, props: { ...PANE.props, title: 'Live status' }, surface })
      seen.push(JSON.stringify(await ui.drawn()))
      await ui.unmount()
      const band = await raise.ui.mount({ plugin: 'live-status-console', component: 'AbovePrompt', requestId: 'band', surface, props: { hasSurvey: false, bodyColumns: 100, view: {} } }).catch(() => undefined)
      if (band) {
        seen.push(JSON.stringify(await band.drawn()))
        await band.unmount()
      }
    }
  }
  await $.session.start({ cwd: 'D:/game', surface: 'desktop', isInteractive: true })
  await look()
  await raise.turn.start({ text: 'Go', turnId: 't1' })
  await $.tool.call({ tool: 'mcp__ccd_turn__update_plan', items: ['One', 'Two', 'Three', 'Four', 'Five'].map((content, i) => ({ content, status: i < 3 ? 'completed' : i === 3 ? 'in_progress' : 'pending' })) } as any)
  await $.tool.call({ tool: 'Read', file_path: 'a.ts' } as any)
  await spawn($, 'Check the login', 'general-purpose', { prompt: 'Task' })
  await spawn($, 'Find prices', 'Explore', { prompt: 'Task' })
  await look()
  await raise.classic.PermissionRequest({ tool_name: 'Bash', tool_input: { command: 'ls' }, agent_id: 'a2' })
  await look()
  await raise.turn.complete({ turnId: 'x', agentId: 'a1', reason: 'answer', answer: 'All good.\n\nSUGGESTION: Add tests.' })
  await raise.turn.complete({ turnId: 'x', agentId: 'a2', reason: 'error', answer: '' })
  const ui = await raise.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'pick-a1-1000-0' })
  await ui.press({ key: 'look-a1' })
  await ui.press({ key: 'work' })
  await ui.press({ key: 'way' })
  seen.push(JSON.stringify(await ui.drawn()))
  await ui.unmount()
  await look()
  await raise.turn.complete({ turnId: 't1', reason: 'answer', answer: '' })
  await look()

  const all = seen.join('\n').replaceAll('"title":"Live-Status"', '')
  const german = /[äöüÄÖÜß]|\b(?:und|der|die|das|noch|nicht|kein|keine|wartet|warten|fertig|offen|weitere|alle|alles|weniger|geschafft|Schritte?|Stunden|Std|Min|Woche|Ausgaben|Agenten|Fahrplan|Nutzungslimit|Liest|Befehl|Arbeitet|Bereit|Restzeit|Ergebnis|Aufrufe|Vorschlag|Auftrag|Gewählt|von|bis|neu|Bild|Projektleiter|Rechercheur|abnehmen|Ende)\b/
  expect(german.exec(all)?.[0]).toBeUndefined()
  for (const x of ['Usage limits', 'Week', '80%', 'resets in 2 h 30 min', '5 hours: full in ≈ 38 min at this pace', 'Agents', 'Project lead', 'Researcher', 'Needs your approval', 'show all ›', '3 steps done', 'Chosen', 'Sound waits for you', 'Approve', 'Roadmap', '2.5–4 h', '1 phase done', 'View conversation', 'Last task finished'])
    expect(all).toContain(x)
  expect(prompts[0]).toContain('SUGGESTION: <one self-contained sentence in English')

  const command = async (args: string): Promise<string> => (await raise.command.run({ command: 'live-console', args, origin: { kind: 'composer' } })).text
  const before = invalidated
  expect(await command('klingon')).toContain('Unknown language')
  expect(await command('de')).toContain('spricht Deutsch')
  expect(store.language).toBe('de')
  expect(invalidated).toBeGreaterThan(before)
  expect(await shown($, 'desktop')).toContain('Nutzungslimit')
  expect(await command('English')).toContain('speaks English')
  expect(await shown($, 'desktop')).toContain('Usage limits')
})

test('two arrows on each card move it up and down, and the order is kept', async ($, on) => {
  const clock = { at: 1000 }
  const store: Record<string, unknown> = {}
  engine(on, undefined, [{ kind: 'five_hour', percentUsed: 38, resetsAt: new Date(9e6).toISOString() }], clock, store)
  on('session.cwd', () => ({ value: 'D:/Spiel' }))
  on('session.info', () => ({ value: { platform: 'windows' } }) as any)
  on('env.get', () => ({ value: 'Windows_NT' }))
  on('fs.exists', () => ({ value: true }))
  on('fs.stat', () => ({ value: { mtimeMs: 7 } }) as any)
  on('fs.read', () => ({ value: JSON.stringify({ ziel: 'Ein Spiel', phasen: [{ name: 'Laufen', stand: 'fertig' }, { name: 'Pferd', stand: 'offen' }] }) }))
  on('process.hookEnv', () => ({ value: { CLAUDE_PLUGIN_ROOT: 'C:/mod' } }))
  on('process.spawn', async function* () {
    yield { stream: 'stdout', text: 'BILD\tD:/a.png\t2\t1920\t1080\t/9j/AAAA\nLISTE\tD:/a.png|2\n' }
    return { value: { code: 0, signal: null } }
  } as any)
  on('tool.call', () => ({ result: {} }))
  await $.session.start({ cwd: 'D:/Spiel', surface: 'desktop', isInteractive: true })
  // The picture comes from a program of its own, a moment after the start.
  await $.tool.call({ tool: 'Bash', command: 'ls' })

  const ui = await ($ as any).ui.mount({ ...PANE, props: { ...PANE.props, scroll: { offset: 0, bodyRows: 60 } }, surface: 'desktop' })
  const order = async (): Promise<string[]> => [...JSON.stringify(await ui.drawn()).matchAll(/"card-(\w+)"/g)].map(m => m[1]!)
  expect(await order()).toEqual(['limits', 'agents', 'photo', 'way'])

  // The first card cannot go up, the last one not down.
  const arrows = async (): Promise<string[]> => [...JSON.stringify(await ui.drawn()).matchAll(/"((?:up|down)-\w+)"/g)].map(m => m[1]!)
  expect(await arrows()).toEqual(['down-limits', 'up-agents', 'down-agents', 'up-photo', 'down-photo', 'up-way'])
  expect(JSON.stringify(await ui.drawn())).toContain('Projektbild: nach oben')

  await ui.press({ key: 'up-photo' })
  expect(await order()).toEqual(['limits', 'photo', 'agents', 'way'])
  await ui.press({ key: 'up-photo' })
  expect(await order()).toEqual(['photo', 'limits', 'agents', 'way'])
  expect(await arrows()).toEqual(['down-photo', 'up-limits', 'down-limits', 'up-agents', 'down-agents', 'up-way'])
  // The cards that do not show at the moment keep their place among the others.
  expect(store.order).toEqual(['photo', 'limits', 'ask', 'agents', 'ideas', 'way'])
  await ui.press({ key: 'down-limits' })
  expect(await order()).toEqual(['photo', 'agents', 'limits', 'way'])
  await ui.unmount()

  const said = async (args: string): Promise<string> => (await ($ as any).command.run({ command: 'live-console', args })).text
  expect(await said('reset')).toContain('ursprünglichen Reihenfolge')
  expect(store.order).toBe(undefined)
  const again = await ($ as any).ui.mount({ ...PANE, props: { ...PANE.props, scroll: { offset: 0, bodyRows: 60 } }, surface: 'desktop' })
  expect([...JSON.stringify(await again.drawn()).matchAll(/"card-(\w+)"/g)].map(m => m[1])).toEqual(['limits', 'agents', 'photo', 'way'])
  await again.unmount()
})

test('a stored order is made whole, and hidden cards stay with their neighbours', () => {
  expect(orderIn(undefined)).toEqual(CARDS)
  expect(orderIn(['way', 'fremd', 'way', 'limits'])).toEqual(['way', 'limits', 'ask', 'agents', 'ideas', 'photo'])
  expect(moved(CARDS, ['limits', 'agents', 'way'], 'way', 0)).toEqual(['way', 'limits', 'ask', 'agents', 'ideas', 'photo'])
  expect(moved(CARDS, ['limits', 'agents', 'way'], 'limits', 9)).toEqual(['ask', 'agents', 'ideas', 'photo', 'way', 'limits'])
  expect(moved(CARDS, ['limits', 'agents', 'way'], 'agents', 1)).toBe(CARDS)
})

test('an agent that ended unheard while the plugin reloaded is not shown at work for ever', async ($, on) => {
  const clock = { at: 1000 }
  withAgents(on, clock)
  let listed: { id: string; status: string }[] = []
  on('agent.list', () => ({ value: listed }) as any)
  const start = { cwd: '/', surface: 'desktop', isInteractive: true } as const
  await $.session.start(start)
  await ($ as any).turn.start({ text: 'Los', turnId: 't1' })
  const ids: string[] = []
  for (const name of ['Alpha suchen', 'Beta suchen', 'Gamma suchen', 'Delta suchen']) ids.push((await spawn($, name, 'Explore')).agentId)
  expect(new Set(ids).size).toBe(4)
  expect(await shown($, 'desktop')).toContain('5 aktiv')

  // One goes on, one is through, one failed, and one the session no longer knows.
  listed = [{ id: ids[0]!, status: 'running' }, { id: ids[1]!, status: 'completed' }, { id: ids[2]!, status: 'failed' }]
  clock.at = 60_000
  await $.session.start(start)
  const tree = await shown($, 'desktop')
  expect(tree).toContain('2 aktiv')
  expect(tree).toContain('Alpha suchen')
  expect(tree).toMatch(/Beta suchen: fertig/)
  expect(tree).toMatch(/Gamma suchen: fehler/)
  expect(tree).not.toContain('Delta suchen')

  // One that waits is still in the middle of its turn.
  listed = [{ id: ids[0]!, status: 'waiting' }]
  await ($ as any).turn.start({ text: 'Weiter', turnId: 't2' })
  expect(await shown($, 'desktop')).toContain('Alpha suchen')
})

for (const [platform, narrow, wide] of [['macos', 403, 1078], ['windows', 357, 924]] as const)
  test(`the cards are as wide as the pane of the app (${platform})`, async ($, on) => {
    engine(on)
    on('session.info', () => ({ value: { platform } }) as any)
    await $.session.start({ cwd: '/game', surface: 'desktop', isInteractive: true })
    // 45 columns, and a wide pane of 120: it is filled as well.
    const tree = await shown($, 'desktop')
    expect(tree).toContain(`"width":${narrow}`)
    // On Windows the cards stand in the middle, so that both margins are the same.
    expect(tree.includes('"alignItems":"center","marginLeft":-')).toBe(platform === 'windows')
    const ui = await ($ as any).ui.mount({ ...PANE, props: { ...PANE.props, bodyColumns: 120 }, surface: 'desktop' })
    expect(JSON.stringify(await ui.drawn())).toContain(`"width":${wide}`)
    await ui.unmount()
  })

test('on a Mac the pictures are looked for by the shell script, and a wide pane is filled', async ($, on) => {
  engine(on)
  on('session.cwd', () => ({ value: '/game' }))
  on('session.info', () => ({ value: { platform: 'macos' } }) as any)
  on('env.get', () => ({ value: '/Users/me' }))
  on('process.hookEnv', () => ({ value: { CLAUDE_PLUGIN_ROOT: '/mod' } }))
  let started = ''
  on('process.spawn', async function* (_: unknown, e: any) {
    started = JSON.stringify(e)
    return { value: { code: 0, signal: null } }
  } as any)
  await $.session.start({ cwd: '/game', surface: 'desktop', isInteractive: true })
  expect(started).toContain('/bin/zsh')
  expect(started).toContain('/mod/hooks/photo.sh')
  const ui = await ($ as any).ui.mount({ ...PANE, props: { ...PANE.props, bodyColumns: 120 }, surface: 'desktop' })
  // 120 columns of 9 pixels, less 2.
  expect(JSON.stringify(await ui.drawn())).toContain('"width":1078')
  await ui.unmount()
})

test('on a Mac the picture card stands without a picture, and the home folder is not searched', async ($, on) => {
  engine(on)
  on('session.cwd', () => ({ value: '/Users/me' }))
  on('session.info', () => ({ value: { platform: 'macos' } }) as any)
  on('env.get', () => ({ value: '/Users/me' }))
  let started = 0
  on('process.spawn', async function* () {
    started++
    return { value: { code: 0, signal: null } }
  } as any)
  await $.session.start({ cwd: '/Users/me', surface: 'desktop', isInteractive: true })
  expect(await shown($, 'desktop')).toMatch(/No picture found yet|Noch kein Bild gefunden/)
  expect(started).toBe(0)
})

test('on Windows every folder is searched, but not the home folder or a whole drive', async ($, on) => {
  engine(on)
  let cwd = 'D:\\Notes'
  on('session.cwd', () => ({ value: cwd }))
  on('session.info', () => ({ value: { platform: 'windows' } }) as any)
  on('env.get', () => ({ value: 'C:\\Users\\Me' }))
  on('process.hookEnv', () => ({ value: { CLAUDE_PLUGIN_ROOT: 'C:/mod' } }))
  on('tool.call', () => ({ result: {} }))
  const roots: string[] = []
  on('process.spawn', async function* (_: unknown, e: any) {
    roots.push(JSON.stringify(e))
    return { value: { code: 0, signal: null } }
  } as any)
  await $.session.start({ cwd, surface: 'desktop', isInteractive: true })
  expect(await shown($, 'desktop')).toMatch(/No picture found yet|Noch kein Bild gefunden/)
  expect(roots.length).toBe(1)
  for (const no of ['c:/users/me/', 'C:\\Users', 'D:\\']) {
    cwd = no
    await $.tool.call({ tool: 'Bash', command: 'ls' })
  }
  expect(roots.length).toBe(1)
})
