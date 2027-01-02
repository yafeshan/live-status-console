import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, RenderChildren } from 'claude-code'

import type { Agent, Call, CardId, Item, Phase, Status, Step, Suggestion, Usage } from '../types'
import {
  BAND_H, REDRAW, bandSvg, labelOf,
  HEAD_H, LIMIT_COLOR, PAD, forecastOf, hasRoom, isBookkeeping, isUsing, limitRows, limitsAlt, limitsHeight, limitsSvg, modelName, nameOf, time,
} from './draw'
import {
  FIGURE_W, FOOT_H, ITEM_H, PILL_H, ROLE, ROW_H, brief, figureSvg, footSvg, headSvg, ideaSvg, isBusy, isLingering, itemSvg, nameOfAgent, nextNr, noteSvg, pillSvg, progressIn, reportIn, restText, roleName, roleOf, rowAlt, rowSvg, rowsOf, stateText, stampSteps, suggestionsIn, tallyHeight, tallySvg, workOf,
} from './agents'
import type { Line, Link } from './agents'
import { POLL_MS, afterCall, beforeCall, choosePlan, feedMeter, forgetClouds, forgetRuns, hearLoop, isWatching, learnLength, noteClouds, onRun, poll, roadFiles, startExtras, tasksAfter } from './extras'
import { CONSOLE_COLUMNS, consoleView } from './console'
import { register as clawd } from './clawd/register'
import { chooseLanguage, loadLanguage, percentText, tr } from './lang'
import { apart } from './parts'
import { BELL_W, QUICK, bellSvg, chime, chimesOn, loadChimes, toggleChimes } from './chime'
import { GAP, roomOf, shareOut } from './layout'
import { ARROW_W, EMPTY_H, arrowSvg, emptySvg, heightOf, leaf, openPhoto, photoNow, photoSvg, watchPhotos } from './photo'
import { SHIFT_W, arranged, loadOrder, resetOrder, shift, shiftArrows } from './order'
import type { Telling } from './roadmap'
import { ASK_H, acceptText, askSvg, isWayWide, readRoadmap, roadmapNow, roadmapView, waitingIn, wayAlt, wayCard, widenWay } from './roadmap'

const PANE = 'live-status-console'

const idle: Status = { phase: 'bereit', prompt: '', turnStartedAt: 0, calls: 0, outcome: '' }
const status = atom({ plugin: 'live-status-console', key: 'status' } as const, idle)
const calls = atom({ plugin: 'live-status-console', key: 'calls' } as const, [])
const plan = atom({ plugin: 'live-status-console', key: 'plan' } as const, [])
const agents = atom({ plugin: 'live-status-console', key: 'agents' } as const, [])
const suggestions = atom({ plugin: 'live-status-console', key: 'suggestions' } as const, [])
// Whose figure the person has clicked: its details show beneath it.
const selected = atom({ plugin: 'live-status-console', key: 'selected' } as const, '')
// Whether the steps that are done are all listed, or only counted.
const isWorkWide = atom({ plugin: 'live-status-console', key: 'isWorkWide' } as const, false)
// Whether the person has sent something since the last turn began.
const isNewTask = atom({ plugin: 'live-status-console', key: 'isNewTask' } as const, false)
// How long the last agents of each type took, in milliseconds; kept across sessions in the store.
const typical = atom({ plugin: 'live-status-console', key: 'typical' } as const, {})
const usage = atom({ plugin: 'live-status-console', key: 'usage' } as const, { model: '' })
const now = atom({ plugin: 'live-status-console', key: 'now' } as const, 0)
// Not kept in the session's state: a reload is to bring the panel back.
let hasOpened = false

// When a surface that shows its clocks as text last drew.
let textDrawnAt = 0

const COLOR: Record<Phase, string> = {
  bereit: '#5fbf8f',
  wartet: '#8f8cf4',
  denkt: '#8f8cf4',
  schreibt: '#378ADD',
  tool: '#D97757',
  freigabe: '#e5a50a',
}
const MARK: Record<Call['state'], [string, string]> = {
  läuft: ['●', '#D97757'],
  ok: ['✓', '#5fbf8f'],
  fehler: ['✗', '#D0453F'],
  abgelehnt: ['⊘', '#e5a50a'],
}

const ITEM_MARK: Record<Item['state'], string> = { fertig: '✓', fehler: '✗', offen: '○' }
// The messages that nobody typed.
const AUTOMATIC = [
  'task-notification', 'scheduled-trigger', 'peer', 'peer-send-message', 'coordinator', 'observer', 'observer-activity', 'auto-continuation', 'plugin',
]

// On Windows the app keeps 16 pixels free at the left of the panel and 26 at the right, where its scroll bar shows. The
// cards reach this far into both, and stand in the middle: 12 pixels are left at either side, clear of the scroll bar.
const COLUMN = 7.55
const INTO_LEFT = 4
const INTO_RIGHT = 14

// The tools that change no file: after one of these the road map is still the same.
const ONLY_READS = /^(Read|Grep|Glob|LSP|ToolSearch|WebFetch|WebSearch|AskUserQuestion)$/

// One clean line: a single control character would make the engine refuse the whole drawing.
const short = (s: string, max: number): string => {
  const one = [...s.slice(0, max * 8).replace(/[\s\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Cn}]+/gu, ' ').trim()]
  return one.length > max ? `${one.slice(0, max - 1).join('')}…` : one.join('')
}

const fileName = (p: string): string => p.split(/[\\/]/).slice(-2).join('/')

// The one argument of a call that says what it is doing.
const describe = (input: Record<string, unknown>): string => {
  const str = (k: string): string => (typeof input[k] === 'string' ? (input[k] as string) : '')
  const path = str('file_path') || str('notebook_path')
  if (path) return short(fileName(path), 90)
  const text =
    str('description') || str('command') || str('pattern') || str('query') || str('url') || str('skill') || str('title')
  return short(text, 90)
}

const stepsFrom = (items: unknown[]): Step[] =>
  items.slice(0, 40).map(x => {
    const { content, status } = (x ?? {}) as Partial<Step>
    return {
      content: short(String(content ?? ''), 120),
      status: status === 'completed' || status === 'in_progress' ? status : 'pending',
    }
  })

// Keeps the plan in step with the desktop app's task list and the todo tool.
const planFrom = (prev: Step[], tool: string, input: Record<string, unknown>): Step[] => {
  if (tool === 'TodoWrite' && Array.isArray(input.todos)) return stepsFrom(input.todos)
  // The app checks its list off when the turn is wrapped up.
  if (tool === 'mcp__ccd_turn__wrap_up') return prev.map(s => ({ ...s, status: 'completed' }))
  if (tool !== 'mcp__ccd_turn__update_plan') return prev
  if (Array.isArray(input.items)) return stepsFrom(input.items)
  let list = prev.map(s => ({ ...s }))
  if (input.advance === true) {
    const at = list.findIndex(s => s.status === 'in_progress')
    if (at >= 0) list[at] = { ...list[at]!, status: 'completed' }
    const after = list.findIndex(s => s.status === 'pending')
    if (after >= 0) list[after] = { ...list[after]!, status: 'in_progress' }
  }
  const done = Array.isArray(input.done) ? (input.done as number[]) : []
  list = list.map((s, i) => (done.includes(i + 1) ? { ...s, status: 'completed' } : s))
  if (typeof input.start === 'number') {
    const start = input.start
    list = list.map((s, i) => (i + 1 === start ? { ...s, status: 'in_progress' } : s))
  }
  return list
}

async function measure($: EngineInterface): Promise<void> {
  const u = await $.session.usage()
  const model = await $.session.model()
  const next: Usage = { model, limits: u.rateLimits }
  const at = await $.clock.now()
  await update($, now, () => at)
  await update($, usage, () => next)
}

// Opens the panel by itself once a session, and once more after each reload. A session can start before its window is
// there, so this is tried again until one shows it; closed by the person, it stays closed.
async function openOnce($: EngineInterface): Promise<void> {
  if (hasOpened) return
  // Set before the first wait: a load and a turn can ask at the same moment.
  hasOpened = true
  try {
    if ((await $.ui.panes()).some(p => p.id === PANE)) return
    hasOpened = (await $.ui.open({ id: PANE, title: tr('Live status', 'Live-Status'), columns: CONSOLE_COLUMNS })).isPlaced
  } catch {
    // No window yet: the next attach or turn tries again.
    hasOpened = false
  }
}

const DURATIONS = 'durations'

const durationsIn = (kept: unknown): Record<string, number[]> => {
  if (!kept || typeof kept !== 'object') return {}
  return Object.fromEntries(
    Object.entries(kept).map(([type, list]) => [type, Array.isArray(list) ? list.filter(n => typeof n === 'number') : []]),
  )
}

// What each agent handed in as its report. Where it does so with a tool, its last answer is empty or a mere aside.
const HANDS_IN = 'SubagentHandback'
const handedIn = new Map<string, string>()

// Remembers how long an agent took, so that the next of its type can be estimated.
async function learn($: EngineInterface, type: string, ms: number): Promise<void> {
  const kept = durationsIn(await $.store.get(DURATIONS))
  const next = { ...kept, [type]: [...(kept[type] ?? []), ms].slice(-15) }
  await $.store.set(DURATIONS, next)
  await update($, typical, () => next)
}

// An agent's own words on how far it is.
async function hearProgress($: EngineInterface, id: string, said: string): Promise<void> {
  const told = progressIn(said)
  if (!told) return
  const at = await $.clock.now()
  const doing = short(told.doing, 90)
  await update($, agents, list =>
    list.map(a =>
      a.id === id && (a.percent !== told.percent || a.doing !== doing)
        ? { ...a, percent: told.percent, percentAt: a.percent === told.percent ? (a.percentAt ?? at) : at, doing }
        : a,
    ),
  )
}

async function collect($: EngineInterface, agent: Agent, answer: string): Promise<void> {
  const known = await read($, suggestions)
  const fresh: Suggestion[] = suggestionsIn(answer)
    .map(s => short(s, 400))
    .filter((s, i, all) => all.indexOf(s) === i && !known.some(k => k.text === s))
    .map((s, i) => ({ id: `${agent.id}-${agent.startedAt}-${i}`, text: s, from: `${nameOfAgent(agent)} · ${agent.description}`, role: agent.role ?? 'allround', isPicked: false }))
  if (!fresh.length) return
  await update($, suggestions, list => [...list, ...fresh].slice(-12))
  const isOpen = (await $.ui.panes()).some(p => p.id === PANE)
  if (!isOpen) $.ui.toast(
    tr(
      `${fresh.length === 1 ? 'A suggestion' : `${fresh.length} suggestions`} from ${nameOfAgent(agent)}: /live-status shows them.`,
      `${fresh.length === 1 ? 'Ein Vorschlag' : `${fresh.length} Vorschläge`} von ${nameOfAgent(agent)}: /live-status zeigt sie.`,
    ),
  )
}

// Puts text in the prompt box, beneath what stands there: the person reads it once more, and sends it.
async function putInPrompt($: EngineInterface, ask: string, note = ''): Promise<boolean> {
  const { text: draft } = await $.prompt.read()
  if (draft.includes(ask)) return true
  const { isFilled } = await $.prompt.fill({ text: draft.trim() ? `\n\n${ask}` : ask, mode: draft.trim() ? 'append' : 'replace' })
  if (!isFilled) $.ui.toast(`${tr('The prompt box cannot be reached right now.', 'Das Eingabefeld ist gerade nicht erreichbar.')}${note}`)
  return isFilled
}

// Puts the picked suggestions in the prompt box: the person reads them once more, and sends them.
async function takePicked($: EngineInterface): Promise<void> {
  const picked = (await read($, suggestions)).filter(s => s.isPicked)
  if (!picked.length) return
  const ask =
    picked.length === 1
      ? `${tr('Please carry out this suggestion:', 'Bitte setze diesen Vorschlag um:')} ${picked[0]!.text}`
      : `${tr('Please carry out these suggestions:', 'Bitte setze diese Vorschläge um:')}\n${picked.map(s => `- ${s.text}`).join('\n')}`
  if (!(await putInPrompt($, ask, tr(' Your choice stays.', ' Deine Auswahl bleibt stehen.')))) return
  const taken = new Set(picked.map(s => s.id))
  await update($, suggestions, list => list.filter(s => !taken.has(s.id)))
}

async function setPhase($: EngineInterface, phase: Phase): Promise<void> {
  const s = await read($, status)
  if (s.phase !== phase) await update($, status, prev => ({ ...prev, phase }))
}

// Ends "waiting for approval" once the asked call runs or is over, a subagent's too.
async function endApproval($: EngineInterface): Promise<void> {
  const isBusy = (await read($, calls)).some(c => c.state === 'läuft' && c.agentId === undefined)
  await update($, status, prev => {
    if (prev.phase !== 'freigabe') return prev
    const isInTurn = prev.turnStartedAt > 0 && prev.turnEndedAt === undefined
    return { ...prev, phase: !isInTurn ? ('bereit' as const) : isBusy ? ('tool' as const) : ('wartet' as const) }
  })
}

// How an agent that no longer works ended, by the status the session lists it with.
const ENDED: Readonly<Record<string, 'fertig' | 'fehler'>> = { completed: 'fertig', idle: 'fertig', failed: 'fehler', killed: 'fehler' }

// Checks the agents shown at work against the session's own list: one can end unheard, such as while this plugin reloads.
// When it ended is not known, so it is ticked off without a time; one the session no longer knows is not listed any more.
async function settleAgents($: EngineInterface): Promise<void> {
  const before = (await read($, agents)).filter(a => a.state === 'läuft')
  if (!before.length) return
  const listed = new Map((await $.agent.list()).map(a => [a.id, a.status as string]))
  const over = new Map(before.filter(a => !listed.has(a.id) || ENDED[listed.get(a.id)!]).map(a => [a.id, a.startedAt]))
  if (!over.size) return
  await update($, agents, list =>
    list.map(a => {
      // Ended or woken again in the meantime, what was heard of it is newer than the list.
      if (a.state !== 'läuft' || over.get(a.id) !== a.startedAt) return a
      const how = ENDED[listed.get(a.id) ?? '']
      return how ? { ...a, state: how } : { ...a, state: 'fehler' as const, isPast: true as const }
    }),
  )
  const working = new Set((await read($, agents)).filter(a => a.state === 'läuft').map(a => a.id))
  await update($, calls, list => list.filter(c => c.state !== 'läuft' || c.agentId === undefined || !over.has(c.agentId) || working.has(c.agentId)))
}

export const register: Register = (on, options) => {
  clawd(on, options)

  on('session.start', ($, e, next) => apart($, 'Panel', e, next, async pass => {
    const started = await pass(e)
    await loadLanguage($)
    await $.command.register({
      name: 'live-console',
      description: tr('Show or hide the live status panel; plan <folder> chooses the project it shows; en, de or auto sets its language, reset puts the cards back in order', 'Live-Status-Panel ein- oder ausblenden; plan <Ordner> wählt das gezeigte Projekt; en, de oder auto stellt die Sprache ein, reset die Reihenfolge der Karten zurück'),
      argumentHint: '[plan <folder>|en|de|auto|reset]',
    })
    await measure($)
    const learned = durationsIn(await $.store.get(DURATIONS))
    await update($, typical, () => learned)
    // Version 0.4 kept what each session did under these keys.
    for (const key of await $.store.keys()) if (key.startsWith('session:')) await $.store.delete(key)
    void openOnce($)
    void watchPhotos($)
    void readRoadmap($, roadFiles())
    void settleAgents($).catch(() => undefined)
    await loadChimes($)
    await loadOrder($)
    // A shell command may have moved the session elsewhere by the time the plugin is loaded anew.
    const root = await $.session.root().catch(() => e.cwd)
    await startExtras($, root, String(options.usageCostFile ?? ''), options.usageMeter === true)
    void forgetClouds($).catch(() => undefined)
    // Only the terminal's drawing shows what this finds.
    if (e.surface === 'terminal') {
      $.clock.every(POLL_MS, () => void poll($, PANE))
      void poll($, PANE)
    }
    // A drawn clock runs by itself, one in text needs every second. When nothing runs, once a minute does for the limits.
    $.clock.every(1000, () => {
      void (async () => {
        const s = await read($, status)
        const list = await read($, agents)
        const at = await $.clock.now()
        const before = await read($, now)
        const isIdle = s.phase === 'bereit' && !list.some(a => a.state === 'läuft' || isLingering(a, at - 2000)) && !(await isWatching($))
        const isText = at - textDrawnAt < 3000
        const hasCelebrated = list.some(a => isLingering(a, before) && !isLingering(a, at))
        if (at - before < (isIdle ? 60_000 : isText || hasCelebrated ? 0 : REDRAW)) return
        await update($, now, () => at)
      })()
    })
    return started
  }))

  // A limit moved a whole point.
  on('session.measure', async ($, e, next) => {
    if (e.changed.includes('rateLimits')) {
      await update($, usage, prev => ({ ...prev, limits: e.rateLimits }))
      void feedMeter($, e.rateLimits).catch(() => undefined)
    }
    return next(e)
  })

  on('session.attach', async ($, e, next) => {
    const attached = await next(e)
    void openOnce($)
    return attached
  })

  // A reload that finds this plugin unchanged may keep it running, and then nothing here starts anew.
  on('command.run', { command: 'reload-plugins' }, ($, e, next) => {
    hasOpened = false
    $.clock.after(1500, () => void openOnce($))
    return next(e)
  })

  on('command.run', { command: 'live-console' }, async ($, e) => {
    if (e.args.trim().toLowerCase() === 'reset') {
      await resetOrder($)
      return { text: tr('The cards are back in their first order.', 'Die Karten stehen wieder in der ursprünglichen Reihenfolge.') }
    }
    const named = /^plan(?:\s+(.*))?$/is.exec(e.args.trim())
    if (named) {
      const shown = await choosePlan($, named[1] ?? '')
      return {
        text: shown
          ? tr(`This session now shows ${shown}`, `Diese Sitzung zeigt jetzt ${shown}`)
          : tr('No plan found there. Name a folder of a git project, or a plan file: /live-console plan <folder or file>', 'Dort wurde kein Plan gefunden. Nenne einen Ordner eines Git-Projekts oder eine Plandatei: /live-console plan <Ordner oder Datei>'),
      }
    }
    if (e.args.trim())
      return {
        text: (await chooseLanguage($, e.args))
          ? tr('The live status panel speaks English.', 'Das Live-Status-Panel spricht Deutsch.')
          : tr('Unknown language. Try: /live-console en, /live-console de, /live-console auto or /live-console reset', 'Unbekannte Sprache. Möglich sind: /live-console en, /live-console de, /live-console auto oder /live-console reset'),
      }
    const isOpen = (await $.ui.panes()).some(p => p.id === PANE)
    if (isOpen) await $.ui.close({ id: PANE })
    else await $.ui.open({ id: PANE, title: tr('Live status', 'Live-Status'), columns: CONSOLE_COLUMNS })
    return { text: isOpen ? tr('Live status hidden.', 'Live-Status ausgeblendet.') : tr('Live status shown.', 'Live-Status eingeblendet.') }
  })

  // A turn also starts by itself, when a background agent reports: only the person's own message begins a new list.
  on('prompt.submit', ($, e, next) => apart($, 'Panel', e, next, async pass => {
    const isPersons = !AUTOMATIC.includes(e.origin.kind)
    if (isPersons && !e.isMeta && !e.command) await update($, isNewTask, () => true)
    return pass(e)
  }))

  on('turn.start', ($, e, next) => apart($, 'Panel', e, next, async pass => {
    if (e.agentId === undefined) {
      void openOnce($)
      void watchPhotos($)
      void readRoadmap($, roadFiles())
      void settleAgents($).catch(() => undefined)
      const at = await $.clock.now()
      await update($, now, () => at)
      // Of the last turn's own calls none still runs: one that seems to ended unheard.
      await update($, calls, list => (list.some(c => c.state === 'läuft' && c.agentId === undefined) ? list.filter(c => c.state !== 'läuft' || c.agentId !== undefined) : list))
      if (await read($, isNewTask)) {
        await update($, isNewTask, () => false)
        await update($, agents, list => list.map(a => (a.state === 'läuft' ? a : { ...a, isPast: true as const })))
        await forgetRuns($)
        // A finished plan goes; of an unfinished one what is left stays.
        await update($, plan, prev =>
          prev.every(x => x.status === 'completed') ? [] : prev.map(x => (x.status === 'completed' ? { ...x, isPast: true as const } : x)),
        )
      }
      const stepsBefore = (await read($, plan)).filter(x => x.status === 'completed').length
      await update($, status, prev => ({
        phase: 'wartet' as const,
        prompt: short(e.text, 140) || prev.prompt,
        turnStartedAt: at,
        calls: 0,
        outcome: '',
        stepsBefore,
      }))
    } else {
      // An agent woken by a message starts a new run.
      const at = await $.clock.now()
      await update($, agents, list =>
        list.map(a => {
          if (a.id !== e.agentId || a.state === 'läuft') return a
          const { endedAt: _ended, percent: _percent, percentAt: _at, doing: _doing, isPast, ...rest } = a
          // Back from an earlier task, its number may be taken by now.
          return { ...rest, ...(isPast && { nr: nextNr(list, a) }), startedAt: at, state: 'läuft' as const, last: '' }
        }),
      )
    }
    return pass(e)
  }))

  on('turn.step', async function* ($, e, next) {
    const isMain = e.agentId === undefined
    await hearLoop($, e.agentId ?? 'main', e.model, e.effort)
    if (isMain) await setPhase($, 'wartet')
    const stream = next(e)
    let item = await stream.next()
    let seen: Phase = 'wartet'
    let said = ''
    while (!item.done) {
      const kind = item.value.kind
      const phase: Phase | null = kind === 'thinking' ? 'denkt' : kind === 'text' ? 'schreibt' : null
      if (isMain && phase && phase !== seen) {
        seen = phase
        await setPhase($, phase)
      }
      if (!isMain && item.value.kind === 'text') said += item.value.text
      yield item.value
      item = await stream.next()
    }
    if (e.agentId !== undefined) await hearProgress($, e.agentId, said)
    if (isMain) await measure($)
    return item.value
  })

  on('tool.call', ($, e, next) => apart($, 'Panel', e, next, async pass => {
    const input = e as unknown as Record<string, unknown>
    const at = await $.clock.now()
    const call: Call = {
      id: e.tool_use_id,
      tool: e.tool,
      detail: describe(input),
      agentId: e.agentId,
      startedAt: at,
      state: 'läuft',
    }
    await update($, calls, list => [...list, call].slice(-100))
    await update($, now, () => at)
    if (String(e.tool) === 'AskUserQuestion') void chime($, 'ask')
    if (e.agentId === undefined) {
      await update($, status, prev => ({ ...prev, phase: 'tool' as const, calls: prev.calls + (isBookkeeping(e.tool) ? 0 : 1) }))
      const doneOf = (list: Step[]): number => list.filter(x => x.status === 'completed').length
      const before = await read($, plan)
      const planned = planFrom(before, e.tool, input)
      if (planned !== before) {
        const after = stampSteps(before, planned, at)
        await update($, plan, () => after)
        // A new list starts the count anew; a finished step sets the pace.
        const isNew = Array.isArray(input.items) && !before.some(x => after.some(y => y.content === x.content))
        await update($, status, prev => ({
          ...prev,
          ...(isNew && { stepsBefore: doneOf(after) }),
          ...(doneOf(after) !== doneOf(before) && { stepAt: at }),
        }))
      }
    } else {
      const last = [nameOf(e.tool), call.detail].filter(Boolean).join(' · ')
      await update($, agents, list => list.map(a => (a.id === e.agentId ? { ...a, last } : a)))
    }

    const owner = e.agentId ?? 'main'
    beforeCall(e.tool_use_id, owner, input, at)
    let state: Call['state'] = 'fehler'
    let result: Record<string, unknown> | undefined
    try {
      const ran = await pass(e)
      result = (ran as { result?: Record<string, unknown> }).result
      if (!ran.isError) void noteClouds($, String(e.tool), result, input).catch(() => undefined)
      state = ran.deny !== undefined ? 'abgelehnt' : ran.isError ? 'fehler' : 'ok'
      if (state === 'ok' && e.agentId !== undefined && String(e.tool) === HANDS_IN && typeof input.message === 'string') handedIn.set(e.agentId, input.message)
      return ran
    } finally {
      const end = await $.clock.now()
      await afterCall($, e.tool_use_id, owner, input, result, at, state === 'fehler')
      // The terminal's list: a task has its number only once the call is through.
      if (state === 'ok' && (String(e.tool) === 'TaskCreate' || String(e.tool) === 'TaskUpdate')) {
        // Several of these can end at once: each builds on what is there by then.
        await update($, plan, list => stampSteps(list, tasksAfter(list, String(e.tool), input, result), end))
        if (input.status === 'completed') await update($, status, prev => ({ ...prev, stepAt: end }))
      }
      await update($, calls, list => list.map(c => (c.id === call.id ? { ...c, state, endedAt: end } : c)))
      if (e.agentId === undefined) {
        if (!ONLY_READS.test(e.tool) && !isBookkeeping(e.tool)) await readRoadmap($, roadFiles())
        const open = (await read($, calls)).some(c => c.state === 'läuft' && c.agentId === undefined)
        await update($, status, prev => ({
          ...prev,
          phase: prev.phase === 'bereit' ? prev.phase : open ? ('tool' as const) : ('wartet' as const),
        }))
      } else {
        await endApproval($)
      }
    }
  }))

  // Fires once a call is allowed: the wait for the person is over, and the clock counts the run alone.
  on('tool.run', async ($, e, next) => {
    const at = await $.clock.now()
    await update($, calls, list => list.map(c => (c.id === e.tool_use_id ? { ...c, startedAt: at } : c)))
    await onRun($, e.tool_use_id, at)
    await endApproval($)
    return next(e)
  })

  on('classic.PermissionRequest', async ($, e, next) => {
    const askedBy = e.agent_id
    await update($, status, ({ askedBy: _before, ...prev }) => ({ ...prev, phase: 'freigabe' as const, ...(askedBy !== undefined && { askedBy }) }))
    void chime($, 'ask')
    return next(e)
  })

  on('agent.spawn', async ($, e, next) => {
    // A workflow's agents answer to a script and a resumed one has its task already: neither is asked for more.
    const isAsked = options.agentNotes !== false && e.workflow === undefined && e.resume === undefined
    const started = await next(isAsked ? { ...e, prompt: `${e.prompt}${brief()}` } : e)
    if (started.deny !== undefined) return started
    const at = await $.clock.now()
    const agent: Agent = {
      id: started.agentId ?? e.tool_use_id,
      description: short(e.description || e.subagentType, 90),
      model: started.model,
      startedAt: at,
      state: 'läuft',
      last: '',
      type: e.subagentType,
      role: roleOf(e.subagentType, e.description, e.prompt),
      task: short(e.prompt, 280),
    }
    await update($, agents, list => [...list.filter(a => a.id !== agent.id), { ...agent, nr: nextNr(list, agent) }].slice(-30))
    return started
  })

  on('turn.complete', ($, e, next) => apart($, 'Panel', e, next, async pass => {
    const at = await $.clock.now()
    const id = e.agentId
    if (id !== undefined) {
      const answer = handedIn.get(id) ?? e.answer
      handedIn.delete(id)
      const agent = (await read($, agents)).find(a => a.id === id)
      if (agent && e.reason === 'answer') {
        await collect($, agent, answer)
        await learn($, agent.type ?? 'general-purpose', at - agent.startedAt)
      }
      await update($, agents, list =>
        list.map(a =>
          a.id === id ? { ...a, endedAt: at, state: e.reason === 'answer' ? ('fertig' as const) : ('fehler' as const), report: short(reportIn(answer), 160) } : a,
        ),
      )
    } else {
      const outcome = { answer: 'fertig', aborted: 'abgebrochen', refusal: 'abgelehnt', error: 'API-Fehler' }[e.reason]
      const { turnStartedAt } = await read($, status)
      if (e.reason === 'answer' && turnStartedAt > 0) await learnLength($, 'turn', at - turnStartedAt)
      await update($, status, prev => ({ ...prev, phase: 'bereit' as const, turnEndedAt: at, outcome }))
      // With helpers still at work it is not over yet.
      const isOver = e.reason !== 'aborted' && !(await read($, agents)).some(a => a.state === 'läuft')
      if (isOver && at - turnStartedAt >= QUICK) void chime($, 'done')
      await measure($)
    }
    await update($, now, () => at)
    return pass(e)
  }))

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const ui = $.ui.resolve(e)
    const { Box, Text } = ui
    const s = await read($, status)
    const all = (await read($, calls)).filter(c => !isBookkeeping(c.tool))
    const steps = await read($, plan)
    const allSubs = await read($, agents)
    const u = await read($, usage)
    // Reading `now` has the panel redrawn with it; the time itself is asked for, since the last tick may be a while ago.
    const at = Math.max(await read($, now), await $.clock.now(), s.turnStartedAt)
    if (e.surface !== 'desktop') textDrawnAt = at

    const limits = limitRows(u.limits ?? [], at)
    const forecast = forecastOf(u.limits ?? [], at)
    const using = isUsing(s, allSubs)

    const running = all.filter(c => c.state === 'läuft').reverse()
    const crew = rowsOf(s, steps, running, allSubs, await read($, typical), at, e.surface === 'terminal' ? Infinity : undefined)
    const waiting = crew.filter(d => d.mood === 'fragt').length
    const atWork = crew.filter(isBusy).length - waiting
    const work = workOf(allSubs, steps, crew[0]?.mood !== 'schläft', at)
    const done = work.done.slice(-10)
    const next = work.next.slice(0, 10)
    const finished = work.bar.filter(x => x === 'ok').length
    const open = work.next.length
    const count = [
        atWork > 0 && `${atWork} ${tr('at work', 'aktiv')}`,
        waiting > 0 && `${waiting} ${tr('waiting', waiting === 1 ? 'wartet' : 'warten')}`,
        finished > 0 && `${finished} ${tr('done', 'fertig')}`,
        open > 0 && `${open} ${tr('open', 'offen')}`,
      ].filter(Boolean).join(' · ') || tr('nobody at work', 'niemand aktiv')

    const row = (c: Call) => (
      <Text key={c.id} wrap="truncate-end">
        <Text color={MARK[c.state][1]}>{MARK[c.state][0]}</Text> <Text weight="semibold">{nameOf(c.tool)}</Text>{' '}
        <Text dimColor>
          {c.detail} · {time((c.endedAt ?? Math.max(at, c.startedAt)) - c.startedAt)}
        </Text>
      </Text>
    )

    // A click on a figure: what it was asked, and what it did last.
    const chosen = await read($, selected)
    const look = (id: string) => update($, selected, prev => (prev === id ? '' : id))
    const about = (id: string) => {
      const isMain = id === 'chef'
      const agent = allSubs.find(a => a.id === id)
      const own = all.filter(c => (isMain ? c.agentId === undefined : c.agentId === id))
      const model = isMain ? u.model : (agent?.model ?? '')
      return { isMain, agent, own, model }
    }
    const viewAgent = async (id: string) => {
      const { deny } = await $.ui.view({ agentId: id })
      if (deny) $.ui.toast(tr("This agent's conversation cannot be opened here.", 'Das Gespräch dieses Agenten lässt sich hier nicht öffnen.'))
    }
    const detailsOf = (id: string) => {
      if (id !== chosen) return null
      const { isMain, agent, own, model } = about(id)
      return (
        <Box flexDirection="column" paddingLeft={1}>
          <Text wrap="wrap">{(isMain ? s.prompt : agent?.task) || tr('No task text known.', 'Kein Auftragstext bekannt.')}</Text>
          <Text dimColor>
            {modelName(model)} · {isMain ? s.calls : own.length} {tr('calls', 'Aufrufe')}
          </Text>
          {agent?.report ? <Text wrap="wrap">{tr('Result', 'Ergebnis')}: {agent.report}</Text> : null}
          {own.slice(-3).reverse().map(row)}
          {!isMain && (
            <Button
              key={`view-${id}`}
              label={tr('View conversation', 'Gespräch ansehen')}
              onPress={() => viewAgent(id)}
            />
          )}
        </Box>
      )
    }

    const way = await roadmapNow($)
    const asks = waitingIn(way)
    const accept = (x: NonNullable<typeof asks>) => putInPrompt($, acceptText(x))
    const ideas = await read($, suggestions)
    const picked = ideas.filter(x => x.isPicked).length
    const { Button } = ui
    const ideasTitle = tr("The agents' suggestions", 'Vorschläge der Agenten')
    const pickLabel = (isPicked: boolean): string => (isPicked ? tr('✓ Chosen', '✓ Gewählt') : tr('Choose', 'Auswählen'))
    const discard = tr('Discard all', 'Alle verwerfen')
    const take = tr(`${picked} into the prompt box`, `${picked} ins Eingabefeld`)
    const offers = ideas.length > 0 && (
      <Box flexDirection="column" gap={1}>
        <Text weight="semibold">{ideasTitle}</Text>
        {ideas.map(x => (
          <Box key={`idea-${x.id}`} flexDirection="row" gap={1} alignItems="flex-start" justifyContent="space-between">
            <Box flexDirection="column" flexShrink={1}>
              <Text wrap="wrap" weight={x.isPicked ? 'semibold' : undefined}>
                {x.text}
              </Text>
              <Text dimColor wrap="truncate-end">
                {x.from}
              </Text>
            </Box>
            <Button
              key={`pick-${x.id}`}
              label={pickLabel(x.isPicked)}
              onPress={() => update($, suggestions, list => list.map(y => (y.id === x.id ? { ...y, isPicked: !y.isPicked } : y)))}
            />
          </Box>
        ))}
        <Box flexDirection="row" gap={1} justifyContent="flex-end">
          <Button key="ideas-clear" label={discard} plain dimColor onPress={() => update($, suggestions, () => [])} />
          {picked > 0 && (
            <Button key="ideas-take" label={take} variant="primary" onPress={() => takePicked($)} />
          )}
        </Box>
      </Box>
    )

    if (e.surface === 'desktop' && 'Svg' in ui) {
      const { Svg } = ui
      // How wide a column of the pane is depends on the system's font: about 9 pixels on a Mac, a little over 7.5 on Windows
      // (measured: 51 columns are 388 pixels, 65 are 493). Drawn too wide, a card is made smaller or cut off at the right.
      // Where the system is another or not known, 8 is a guess.
      const { platform } = (await $.session.info().catch(() => undefined)) ?? {}
      const isWindows = platform === 'windows'
      const columns = e.props.bodyColumns || 40
      const W = Math.max(240, platform === 'macos' ? Math.min(1600, columns * 9 - 2) : isWindows ? Math.min(1600, Math.floor(columns * COLUMN) + INTO_LEFT + INTO_RIGHT) : Math.min(720, columns * 8 - 8))
      const words = W - FIGURE_W
      const picture = await photoNow($)
      const isLoud = await chimesOn($)

      // The line through the task: what is behind, who is at work, what is to come.
      const isWide = await read($, isWorkWide)
      const ticked = work.done.filter(x => x.state === 'fertig').length
      const isFolded = ticked > 2
      const through = tr(`${ticked} steps done`, `${ticked} Schritte geschafft`)
      const behind = isFolded && !isWide ? work.done.filter(x => x.state !== 'fertig') : work.done.slice(-30)
      const agentsTitle = tr('Agents', 'Agenten')
      const agentsPercent = work.bar.length ? percentText(Math.round((finished / work.bar.length) * 100)) : ''
      const isBeside = hasRoom(W - BELL_W + PAD, agentsTitle, count, agentsPercent)
      const countBelow = isBeside ? '' : count
      const noteOf = (id: string, link: Link) => {
        const { isMain, agent, own, model } = about(id)
        const lines: Line[] = [
          { text: (isMain ? s.prompt : agent?.task) || tr('No task text known.', 'Kein Auftragstext bekannt.'), most: 8 },
          { text: `${modelName(model)} · ${isMain ? s.calls : own.length} ${tr('calls', 'Aufrufe')}`, look: 'dim' },
          ...(agent?.report ? [{ text: `${tr('Result', 'Ergebnis')}: ${agent.report}`, most: 8 }] : []),
          ...own.slice(-3).reverse().map(
            (c): Line => ({
              text: [`${MARK[c.state][0]} ${nameOf(c.tool)}`, c.detail, c.endedAt !== undefined && time(c.endedAt - c.startedAt)].filter(Boolean).join(' · '),
              look: ({ läuft: 'now', ok: 'dim', fehler: 'bad', abgelehnt: 'wait' } as const)[c.state],
            }),
          ),
        ]
        return { ...noteSvg(W, lines, link), isMain, alt: lines.map(l => l.text).join('. ') }
      }
      const notesOf = (id: string, link: Link) => {
        if (id !== chosen) return null
        const { isMain, ...note } = noteOf(id, link)
        return (
          <Box flexDirection="column">
            <Svg source={note.source} alt={note.alt} width={W} height={note.height} />
            {!isMain && (
              <Button key={`view-${id}`} label={tr('View conversation', 'Gespräch ansehen')} plain onPress={() => viewAgent(id)}>
                <Svg source={pillSvg(W, tr('View conversation', 'Gespräch ansehen'), { link })} alt={tr('View conversation', 'Gespräch ansehen')} width={W} height={PILL_H} />
              </Button>
            )}
          </Box>
        )
      }
      const TAKE_W = 160
      const offered = ideas.map(x => ({ ...x, ...ideaSvg(W, x) }))

      // The height each card takes, and what is left for the picture and the road map.
      const room = roomOf(e.props.scroll?.bodyRows)
      const isAll = await isWayWide($)
      const tellings: Telling[] = isAll ? ['all'] : ['list', 'flow', 'none', 'bare']
      const ways = way ? tellings.map(telling => wayCard(W, way, telling)) : []
      const full = picture ? heightOf(picture, W) : 0
      // On a Mac and on Windows the picture's card always stands, with a word where there is none.
      const isEmpty = !picture && (platform === 'macos' || isWindows)
      const rows = (isFolded ? 1 : 0) + behind.length
      const isNoted = crew.some(d => d.id === chosen) || behind.some(x => x.agentId !== undefined && x.agentId === chosen)
      const noted = isNoted ? noteOf(chosen, { up: true, down: true }) : null
      const agentsHeight = HEAD_H + tallyHeight(work.bar, countBelow) + rows * ITEM_H + crew.length * ROW_H + FOOT_H + (noted ? noted.height + (noted.isMain ? 0 : PILL_H) : 0)
      const ideasHeight = offered.length ? HEAD_H + offered.reduce((n, x) => n + x.height, 0) + PILL_H + FOOT_H : 0
      const heights = [limitsHeight(limits, forecast), asks ? ASK_H : 0, agentsHeight, ideasHeight, isEmpty ? EMPTY_H : 0].filter(h => h > 0)
      const others = heights.reduce((n, h) => n + h, 0) + GAP * (heights.length - 1 + (picture ? 1 : 0) + (way ? 1 : 0))
      const least = Math.round(full * 0.6) + (ways.at(-1)?.height ?? 0)
      // Of a long plan the next steps show, as many as there is room for, two in any case; the rest is one line.
      const fitting = Math.max(2, Math.min(10, Math.floor((room - others - least) / ITEM_H)))
      const next = work.next.slice(0, work.next.length > fitting ? fitting - 1 : fitting)
      const more = work.next.length - next.length
      const free = room - others - (next.length + (more > 0 ? 1 : 0)) * ITEM_H
      // With every step of the road map asked for it scrolls anyway: then the picture stays whole.
      const share = isAll ? { picture: full, way: 0 } : shareOut(free, full, ways.map(c => c.height))
      const card = ways[share.way]
      const last = rows + crew.length + next.length + (more > 0 ? 1 : 0) - 1
      const linkAt = (i: number): Link => ({ up: i > 0, down: i < last })

      const cards: Record<CardId, { height: number; draw: () => RenderChildren } | null> = {
        limits: {
          height: limitsHeight(limits, forecast),
          draw: () => (
            <Svg source={limitsSvg(W, limits, using, forecast)} alt={limitsAlt(limits, using, forecast)} width={W} height={limitsHeight(limits, forecast)} />
          ),
        },
        ask: asks && {
          height: ASK_H,
          draw: () => (
            <Button key="accept" label={`${asks.stretch.name}: ${tr('approve', 'abnehmen')}`} plain onPress={() => accept(asks)}>
              <Svg source={askSvg(W, asks)} alt={tr(`${asks.stretch.name} waits for you`, `${asks.stretch.name} wartet auf dich`)} width={W} height={ASK_H} />
            </Button>
          ),
        },
        agents: {
          height: agentsHeight + (next.length + (more > 0 ? 1 : 0)) * ITEM_H,
          draw: () => (
          <Box flexDirection="column">
            <Box flexDirection="row">
              <Svg source={headSvg(W - BELL_W, agentsTitle, agentsPercent, { note: isBeside ? count : '', isOpen: true })} alt={isBeside ? `${agentsTitle}: ${count}` : agentsTitle} width={W - BELL_W} height={HEAD_H} />
              <Box>
                <Button key="chimes" label={isLoud ? tr('Turn the tone off', 'Hinweiston ausschalten') : tr('Turn the tone on', 'Hinweiston einschalten')} plain onPress={() => toggleChimes($)}>
                  <Svg source={bellSvg(isLoud)} alt={isLoud ? tr('Tone on', 'Hinweiston an') : tr('Tone off', 'Hinweiston aus')} width={BELL_W} height={HEAD_H} />
                </Button>
              </Box>
            </Box>
            {tallyHeight(work.bar, countBelow) > 0 && <Svg source={tallySvg(W, work.bar, countBelow)} alt={count} width={W} height={tallyHeight(work.bar, countBelow)} />}
            {isFolded && (
              <Button key="work" label={isWide ? tr('Show fewer steps', 'Weniger Schritte zeigen') : tr('Show all steps', 'Alle Schritte zeigen')} plain onPress={() => update($, isWorkWide, prev => !prev)}>
                <Svg source={itemSvg(W, { title: through, state: 'fertig', right: isWide ? tr('less', 'weniger') : W < 320 ? tr('all ›', 'alle ›') : tr('show all ›', 'alle anzeigen ›') }, linkAt(0))} alt={through} width={W} height={ITEM_H} />
              </Button>
            )}
            {behind.map((x, i) => {
              const link = linkAt((isFolded ? 1 : 0) + i)
              const line = <Svg source={itemSvg(W, { ...x, right: x.clock }, link)} alt={`${x.title}: ${stateText(x.state)}`} width={W} height={ITEM_H} />
              const { agentId } = x
              return (
                <Box key={`item-${x.id}`} flexDirection="column">
                  {agentId === undefined ? (
                    line
                  ) : (
                    <Button key={`look-${agentId}`} label={`${x.title}: Details`} plain onPress={() => look(agentId)}>
                      {line}
                    </Button>
                  )}
                  {agentId === undefined ? null : notesOf(agentId, link)}
                </Box>
              )
            })}
            {crew.map((d, i) => {
              const link = linkAt((isFolded ? 1 : 0) + behind.length + i)
              return (
                <Box key={`row-${d.id}`} flexDirection="column">
                  <Button key={`look-${d.id}`} label={`${d.name}: Details`} plain onPress={() => look(d.id)}>
                    <Box flexDirection="row">
                      <Svg source={figureSvg(d.role, d.mood, link)} alt={`Clawd, ${roleName(d.role)}`} width={FIGURE_W} height={ROW_H} />
                      <Svg source={rowSvg(words, d)} alt={rowAlt(d)} width={words} height={ROW_H} />
                    </Box>
                  </Button>
                  {notesOf(d.id, link)}
                </Box>
              )
            })}
            {next.map((x, i) => (
              <Box key={`item-${x.id}`} flexDirection="column">
                <Svg source={itemSvg(W, x, linkAt((isFolded ? 1 : 0) + behind.length + crew.length + i))} alt={`${x.title}: ${stateText(x.state)}`} width={W} height={ITEM_H} />
              </Box>
            ))}
            {more > 0 && <Svg source={itemSvg(W, { title: tr(`${more} more open`, `${more} weitere offen`), state: 'offen' }, linkAt(last))} alt={tr(`${more} more open`, `${more} weitere offen`)} width={W} height={ITEM_H} />}
            <Svg source={footSvg(W)} alt={tr('End of the list', 'Ende der Liste')} width={W} height={FOOT_H} />
          </Box>
          ),
        },
        ideas: offered.length > 0 ? {
          height: ideasHeight,
          draw: () => (
            <Box flexDirection="column">
              <Svg source={headSvg(W, ideasTitle, picked ? `${picked} ${tr('chosen', 'gewählt')}` : '')} alt={ideasTitle} width={W} height={HEAD_H} />
              {offered.map(x => (
                  <Button
                    key={`pick-${x.id}`}
                    label={`${pickLabel(x.isPicked)}: ${x.text}`}
                    plain
                    onPress={() => update($, suggestions, list => list.map(y => (y.id === x.id ? { ...y, isPicked: !y.isPicked } : y)))}
                  >
                    <Svg source={x.source} alt={`${x.text} ${x.from}`} width={W} height={x.height} />
                  </Button>
              ))}
              <Box flexDirection="row">
                <Box>
                  <Button key="ideas-clear" label={discard} plain onPress={() => update($, suggestions, () => [])}>
                    <Svg source={pillSvg(picked ? W - TAKE_W : W, tr('Discard', 'Verwerfen'), { right: picked === 0 })} alt={discard} width={picked ? W - TAKE_W : W} height={PILL_H} />
                  </Button>
                </Box>
                {picked > 0 && (
                  <Box>
                    <Button key="ideas-take" label={take} plain onPress={() => takePicked($)}>
                      <Svg source={pillSvg(TAKE_W, tr('Into the prompt', 'Ins Eingabefeld'), { isMain: true, isEnd: true, left: false })} alt={take} width={TAKE_W} height={PILL_H} />
                    </Button>
                  </Box>
                )}
              </Box>
              <Svg source={footSvg(W)} alt={tr('End of the suggestions', 'Ende der Vorschläge')} width={W} height={FOOT_H} />
            </Box>
          ),
        } : null,
        photo: !picture ? (isEmpty ? { height: EMPTY_H, draw: () => <Svg source={emptySvg(W)} alt={tr('Project picture: none found yet', 'Projektbild: noch keines gefunden')} width={W} height={EMPTY_H} /> } : null) : {
          height: share.picture,
          draw: () => (
            <Box flexDirection="column">
              <Button key="photo-open" label={tr('Open the picture in full size', 'Bild groß öffnen')} plain onPress={() => openPhoto($, picture.path)}>
                <Svg source={photoSvg(picture, W, share.picture)} alt={`${tr('Project picture', 'Projektbild')}: ${fileName(picture.path)}${picture.count > 1 ? `. ${tr(`Picture ${picture.index + 1} of ${picture.count}`, `Bild ${picture.index + 1} von ${picture.count}`)}` : ''}`} width={W} height={share.picture} />
              </Button>
              {picture.index > 0 && (
                <Box position="absolute" left={0} top={0}>
                  <Button key="photo-newer" label={tr('Newer picture', 'Neueres Bild')} plain onPress={() => leaf($, -1)}>
                    <Svg source={arrowSvg(-1, share.picture)} alt={tr('Newer picture', 'Neueres Bild')} width={ARROW_W} height={share.picture} />
                  </Button>
                </Box>
              )}
              {picture.index < picture.count - 1 && (
                <Box position="absolute" right={0} top={0}>
                  <Button key="photo-older" label={tr('Older picture', 'Älteres Bild')} plain onPress={() => leaf($, 1)}>
                    <Svg source={arrowSvg(1, share.picture)} alt={tr('Older picture', 'Älteres Bild')} width={ARROW_W} height={share.picture} />
                  </Button>
                </Box>
              )}
            </Box>
          ),
        },
        way: way && card ? {
          height: card.height,
          draw: () => (
            <Button key="way" label={wayAlt(way)} plain onPress={() => widenWay($)}>
              <Svg source={card.source} alt={wayAlt(way)} width={W} height={card.height} />
            </Button>
          ),
        } : null,
      }
      const shown = (Object.keys(cards) as CardId[]).filter(id => cards[id])
      const ids = await arranged($, shown)
      const names: Record<CardId, string> = {
        limits: tr('Usage limits', 'Nutzungslimit'),
        ask: tr('Approval', 'Abnahme'),
        agents: tr('Agents', 'Agenten'),
        ideas: tr('Suggestions', 'Vorschläge'),
        photo: tr('Project picture', 'Projektbild'),
        way: tr('Roadmap', 'Fahrplan'),
      }
      const labelOf = (id: CardId, by: 1 | -1): string => `${names[id]}: ${by < 0 ? tr('move up', 'nach oben') : tr('move down', 'nach unten')}`

      return (
        <Box flexDirection="column" gap="sm" {...(isWindows ? { alignItems: 'center' as const, marginLeft: -INTO_LEFT / COLUMN, marginRight: -INTO_RIGHT / COLUMN } : {})}>
          {ids.map((id, i) => (
            <Box key={`card-${id}`} flexDirection="column">
              {cards[id]?.draw()}
              <Box position="absolute" right={0} top={0} flexDirection="column">
                {shiftArrows(id, cards[id]?.height ?? 0, i, ids.length).map(({ by, height, source }) => (
                  <Button key={`${by < 0 ? 'up' : 'down'}-${id}`} label={labelOf(id, by)} plain onPress={() => shift($, shown, id, by)}>
                    <Svg source={source} alt={labelOf(id, by)} width={SHIFT_W} height={height} />
                  </Button>
                ))}
              </Box>
            </Box>
          ))}
        </Box>
      )
    }

    if (e.surface === 'terminal')
      return await consoleView($, $.ui.resolve(e), {
        columns: e.props.bodyColumns, at, limits, raw: u.limits ?? [], forecast, using, crew, work, next, chosen, look, detailsOf,
        asks, accept: () => asks && accept(asks), offers, way, isWayWide: await isWayWide($), subs: allSubs, step: steps.find(x => x.status === 'in_progress')?.content ?? '', hasEstimates: options.timeEstimates !== false, isRound: options.roundMarks !== false,
      })

    // VS Code and phones: the same content as text.
    return (
      <Box flexDirection="column" gap={1}>
        <Box flexDirection="column">
          <Text weight="semibold" color={using ? '#378ADD' : undefined}>
            {tr('Usage limits', 'Nutzungslimit')}{using ? ` ● ${tr('in use', 'wird verbraucht')}` : ''}
          </Text>
          {limits.map(l => (
            <Text key={`limit-${l.name}`}>
              {l.name}{' '}
              <Text weight="semibold" color={LIMIT_COLOR[l.level][1]}>
                {percentText(l.percent)}
              </Text>{' '}
              <Text dimColor>{l.note}</Text>
            </Text>
          ))}
          {limits.length === 0 && <Text dimColor>{tr('Comes with the next answer.', 'Kommt mit der nächsten Antwort.')}</Text>}
          {forecast && <Text color={LIMIT_COLOR[forecast.level][1]}>{forecast.text}</Text>}
        </Box>
        <Box flexDirection="column">
          <Text weight="semibold">{tr('Agents', 'Agenten')} · {count}</Text>
          {crew.map(d => (
            <Box key={`row-${d.id}`} flexDirection="column">
              <Text wrap="truncate-end">
                <Text weight="semibold" color={ROLE[d.role].color[1]}>
                  {d.mood === 'fertig' ? '✓' : d.mood === 'fehler' ? '✗' : '●'} {d.name}
                </Text>{' '}
                <Text dimColor>{d.clock}</Text>
              </Text>
              <Text wrap="truncate-end">{d.doing}</Text>
              <Text dimColor wrap="truncate-end">
                {d.note}
                {isBusy(d) && d.mood !== 'fragt' ? ` · ${restText(d.rest)}` : ''}
              </Text>
              <Button key={`look-${d.id}`} label={d.id === chosen ? tr('Less', 'Weniger') : 'Details'} plain dimColor onPress={() => look(d.id)} />
              {detailsOf(d.id)}
            </Box>
          ))}
          {work.done.length > done.length && <Text dimColor>+ {work.done.length - done.length} {tr('done earlier', 'frühere fertig')}</Text>}
          {[...done, ...next].map(x => {
            const line = [`${ITEM_MARK[x.state]} ${x.title}`, x.clock].filter(Boolean).join(' · ')
            const { agentId } = x
            if (agentId === undefined)
              return (
                <Text key={`item-${x.id}`} dimColor={x.state !== 'offen'} wrap="truncate-end">
                  {line}
                </Text>
              )
            return (
              <Box key={`item-${x.id}`} flexDirection="column">
                <Button key={`look-${agentId}`} label={line} plain dimColor onPress={() => look(agentId)} />
                {detailsOf(agentId)}
              </Box>
            )
          })}
          {work.next.length > next.length && <Text dimColor>+ {work.next.length - next.length} {tr('more open', 'weitere offen')}</Text>}
        </Box>
        {offers}
        {asks && <Button key="accept" label={`${asks.stretch.name}: ${tr('approve', 'abnehmen')}`} variant="primary" onPress={() => accept(asks)} />}
        {way && roadmapView(ui, way)}
      </Box>
    )
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const s = await read($, status)
    if (e.props.hasSurvey || s.phase === 'bereit') return next(e)
    // Other mods' bands stay beneath this row; the engine's own placeholder is never nested.
    const drawn = await Promise.resolve(next(e)).catch(() => null)
    const below = drawn && typeof drawn === 'object' && (drawn as { type?: string }).type !== 'engine' ? drawn : null

    const ui = $.ui.resolve(e)
    const { Box, Text, Button } = ui
    const all = await read($, calls)
    const current = all.filter(c => c.state === 'läuft' && !isBookkeeping(c.tool) && c.agentId === undefined).at(-1)
    const steps = await read($, plan)
    const at = Math.max(await read($, now), await $.clock.now(), s.turnStartedAt)
    if (e.surface !== 'desktop') textDrawnAt = at
    const helpers = (await read($, agents)).filter(a => a.state === 'läuft').length
    const crew = helpers ? `${helpers} ${helpers === 1 ? 'Agent' : tr('agents', 'Agenten')}` : ''
    const doing = current ? [nameOf(current.tool), current.detail].filter(Boolean).join(' · ') : ''
    const details = (
      <Button key="live-status-open" label="Details" plain onPress={() => void $.ui.open({ id: PANE, title: tr('Live status', 'Live-Status'), columns: CONSOLE_COLUMNS })} />
    )

    if (e.surface === 'desktop' && 'Svg' in ui) {
      const { Svg } = ui
      // Leaves room for the button beside it: a wider row would wrap.
      const W = Math.max(200, Math.min(1600, (e.props.bodyColumns || 100) * 8 - 110))
      return (
        <Box flexDirection="column">
          <Box flexDirection="row" alignItems="center" gap={1}>
            <Svg source={bandSvg(W, s, current, steps, at, crew)} alt={`${labelOf(s.phase)}. ${doing}`} width={W} height={BAND_H} />
            {details}
          </Box>
          {below}
        </Box>
      )
    }
    return (
      <Box flexDirection="column">
        <Box flexDirection="row" gap={1}>
          <Text weight="semibold" color={COLOR[s.phase]}>
            ● {labelOf(s.phase)}
          </Text>
          <Text dimColor wrap="truncate-end">
            {doing ? `${doing} · ` : ''}
            {time(at - s.turnStartedAt)}
          </Text>
          {details}
        </Box>
        {below}
      </Box>
    )
  })
}
