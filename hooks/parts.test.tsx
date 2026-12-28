import { expect, test } from 'claude-code/testing'
import { apart } from './parts'

// What stands beneath the mod: just enough for its two parts to start.
const world = (on: any) => {
  const commands: string[] = []
  const opened: string[] = []
  on('clock.every', () => ({ value: undefined }))
  on('clock.now', () => ({ value: 1000 }))
  on('store.get', (_: unknown, e: { key: string }) => ({ value: e.key === 'language' ? 'en' : undefined }))
  on('store.keys', () => ({ value: [] }))
  on('command.register', (_: unknown, e: { name: string }) => {
    commands.push(e.name)
    return { value: { command: e.name } }
  })
  on('ui.open', (_: unknown, e: { id: string }) => {
    opened.push(e.id)
    return { value: { isPlaced: true } }
  })
  on('ui.log', () => ({ value: undefined }))
  on('env.get', () => ({ value: undefined }))
  on('config.list', () => ({ value: [] }))
  on('agent.list', () => ({ value: [] }))
  on('session.cwd', () => ({ value: 'C:\\proj' }))
  on('session.id', () => ({ value: 's1' }))
  on('session.usage', () => ({ value: { startedAt: 0, context: { window: 1000000, percent: 12, tokens: 120000 }, rateLimits: [] } }))
  on('session.model', () => ({ value: 'claude-opus-5-6' }))
  on('session.start', (_: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  on('prompt.submit', (_: unknown, e: { text: string }) => ({ text: e.text }))
  on('turn.start', (_: unknown, e: { turnId: string }) => ({ turnId: e.turnId }))
  on('turn.complete', (_: unknown, e: { answer: string }) => ({ text: e.answer }))
  return { commands, opened }
}

test('the panel and Clawd both start from this one plugin', async ($, on) => {
  const { commands, opened } = world(on)
  let runs = 0
  on('tool.call', () => {
    runs += 1
    return { result: { stdout: '', stderr: '' } }
  })
  const raise = $ as any
  await $.session.start({ cwd: 'C:\\proj', surface: 'desktop', isInteractive: true })
  expect(commands).toEqual(['live-console'])
  // The panel is the only pane that opens by itself.
  expect(opened.filter(id => id !== 'live-status-console')).toEqual([])

  await raise.prompt.submit({ text: 'Los', wait: false, origin: { kind: 'composer' } })
  await raise.turn.start({ text: 'Los', turnId: 't1' })
  await $.tool.call({ tool: 'Bash', command: 'ls' } as any)
  // Two hooks stand on it, and it runs once.
  expect(runs).toBe(1)

  const panel = await $.ui.mount({
    plugin: 'live-status-console', component: 'Pane', requestId: 'live-status-console', surface: 'desktop',
    props: { title: 'Live-Status', isFocused: false, bodyColumns: 45, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} },
  } as any)
  expect(JSON.stringify(await panel.drawn())).toContain('Agents')
  await panel.unmount()

  const beside = await $.ui.mount({
    plugin: 'live-status-console', component: 'BesidePrompt', requestId: 'site:beside-prompt', surface: 'desktop',
    props: { maxColumns: 12, floatRows: 14, floatColumns: 120, isWorking: false, view: {} },
  } as any)
  const clawd = JSON.stringify(await beside.drawn())
  expect(clawd).toContain('hooks/clawd/clawd.tsx')
  // At a command, not idle: he has heard of the same turn as the panel.
  expect(clawd).toContain('"act":"think"')
  await beside.unmount()
})

test('a fault in one part stays there, and what it stood on still happens once', async () => {
  const logged: string[] = []
  const $ = { ui: { log: (line: string) => void logged.push(line) } } as any
  let runs = 0
  const next = async (e: any) => {
    runs += 1
    return { text: `${e.text}!` }
  }
  const fault = () => {
    throw new Error('kaputt')
  }

  expect(await apart($, 'Teil', { text: 'a' }, next, async () => fault())).toEqual({ text: 'a!' })
  expect(await apart($, 'Teil', { text: 'a' }, next, async pass => { await pass({ text: 'b' }); return fault() })).toEqual({ text: 'b!' })
  expect(runs).toBe(2)
  expect(logged).toEqual(['Teil: kaputt', 'Teil: kaputt'])

  // Without a fault its own answer stands, and a failure from beneath goes up as it came.
  expect(await apart($, 'Teil', { text: 'a' }, next, async pass => ({ text: `${(await pass({ text: 'c' })).text}?` }))).toEqual({ text: 'c!?' })
  const deep = new Error('von unten')
  let got: unknown
  await apart($, 'Teil', {}, async (_e: unknown) => { throw deep }, pass => pass({})).catch((error: unknown) => (got = error))
  expect(got).toBe(deep)
  expect(logged.length).toBe(2)
})
