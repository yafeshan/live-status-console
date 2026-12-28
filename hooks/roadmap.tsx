// The way to the end of the whole project: what docs/roadmap.json (or, in German, Docs/fahrplan.json) of the session's
// folder says, read again when it changes.
import { atom, read, update } from 'claude-code'
import type { ElementTable, EngineInterface } from 'claude-code'

import type { Roadmap, Stretch } from '../types'
import { AMBER, BAR_H, CLAY, GREEN, HEAD_H, PAD, RAIL, TEXT_X, cardHead, check, chip, chipWidth, fit, hasRoom, rail, segments, slab, station, svg, text, widthOf, wrap } from './draw'
import { percentText, tr } from './lang'

const roadmap = atom({ plugin: 'live-status-console', key: 'roadmap' } as const, null as Roadmap | null)

// Whether every stretch shows its steps, or only the one that is next.
const isWide = atom({ plugin: 'live-status-console', key: 'isWayWide' } as const, false)

const FILES = ['docs/roadmap.json', 'Docs/roadmap.json', 'Docs/fahrplan.json']
let seen = ''

const clean = (x: unknown, max: number): string => String(x ?? '').replace(/[\s\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Cn}]+/gu, ' ').trim().slice(0, max)
const STATES: Record<string, Stretch['state']> = { fertig: 'fertig', läuft: 'läuft', abnahme: 'abnahme', done: 'fertig', running: 'läuft', review: 'abnahme' }
const stateOf = (x: unknown): Stretch['state'] => STATES[String(x)] ?? 'offen'

/** What the file says, or null where it is no road map. */
export const roadmapIn = (text: string): Roadmap | null => {
  let raw: any
  try {
    raw = JSON.parse(text)
  } catch {
    return null
  }
  // The keys may be English or German.
  const phases = raw?.phases ?? raw?.phasen
  if (!Array.isArray(phases)) return null
  const stretches: Stretch[] = phases.slice(0, 40).map((p: any) => {
    const hours = p?.hours ?? p?.stunden
    const steps = p?.steps ?? p?.schritte
    return {
      name: clean(p?.name, 80),
      state: stateOf(p?.state ?? p?.stand),
      ...(Array.isArray(hours) && hours.length === 2 && hours.every((n: unknown) => typeof n === 'number') && { hours: [hours[0], hours[1]] as [number, number] }),
      steps: (Array.isArray(steps) ? steps : []).slice(0, 20).map((s: any) => ({ name: clean(s?.name, 90), isDone: (s?.done ?? s?.fertig) === true })),
    }
  })
  const scope = clean(raw.scope ?? raw.umfang, 24)
  return { ...(scope && { scope }), goal: clean(raw.goal ?? raw.ziel, 120), stretches }
}

const number = (n: number): string => String(Math.round(n * 2) / 2).replace('.', tr('.', ','))
export const hoursText = ([from, to]: readonly [number, number]): string => `${number(from)}–${number(to)} ${tr('h', 'Std.')}`

/** The work still ahead, in hours: a stretch under way counts for the steps it has left, one that waits for approval for nothing. */
export const hoursLeft = (r: Roadmap): [number, number] =>
  r.stretches.reduce<[number, number]>(
    ([from, to], s) => {
      if (!s.hours || s.state === 'fertig' || s.state === 'abnahme') return [from, to]
      const share = s.steps.length ? s.steps.filter(x => !x.isDone).length / s.steps.length : 1
      return [from + s.hours[0] * share, to + s.hours[1] * share]
    },
    [0, 0],
  )

/** The road map to draw now, if the folder has one. */
export async function roadmapNow($: EngineInterface): Promise<Roadmap | null> {
  return read($, roadmap)
}

export async function isWayWide($: EngineInterface): Promise<boolean> {
  return await read($, isWide)
}

export async function widenWay($: EngineInterface): Promise<void> {
  await update($, isWide, prev => !prev)
}

/** How much of the way is behind, in whole percent: every stretch counts the same, one under way by its steps. */
export const percentOf = (r: Roadmap): number => {
  const sum = r.stretches.reduce((n, s) => n + (s.state === 'fertig' ? 1 : s.state === 'läuft' && s.steps.length ? s.steps.filter(x => x.isDone).length / s.steps.length : 0), 0)
  const percent = r.stretches.length ? (sum / r.stretches.length) * 100 : 0
  // 100 % only once all of it is done.
  return percent < 100 ? Math.min(99, Math.round(percent)) : 100
}

/** The stretch that waits for the person's word, and what comes after it. */
export const waitingIn = (r: Roadmap | null): { stretch: Stretch; next?: Stretch } | null => {
  const at = r ? r.stretches.findIndex(s => s.state === 'abnahme') : -1
  return r && at >= 0 ? { stretch: r.stretches[at]!, next: r.stretches.slice(at + 1).find(s => s.state === 'offen') } : null
}
export const acceptText = ({ stretch, next }: { stretch: Stretch; next?: Stretch }): string =>
  tr(`${stretch.name} is approved.${next ? ` Go on with: ${next.name}.` : ''}`, `${stretch.name} ist abgenommen.${next ? ` Weiter mit: ${next.name}.` : ''}`)

export const ASK_H = 44
const ASK_W = 84
/** Something waits for the person: what it is, and the button. The whole card is pressed. */
export const askSvg = (W: number, { stretch }: { stretch: Stretch }): string => {
  const [head = '', rest = ''] = stretch.name.includes(': ') ? [stretch.name.slice(0, stretch.name.indexOf(': ')), stretch.name.slice(stretch.name.indexOf(': ') + 2)] : [stretch.name, tr('Have a look and say so', 'Schau es dir an und sag Bescheid')]
  const room = W - 14 - 14 - ASK_W - 10
  return svg(
    W,
    ASK_H,
    { a: AMBER },
    `<rect class="a" width="${W}" height="${ASK_H}" rx="10" opacity=".12"/><rect class="a-l" x=".75" y=".75" width="${W - 1.5}" height="${ASK_H - 1.5}" rx="9.500" stroke-width="1.500" opacity=".6"/>
${text(14, 18.5, fit(tr(`${head} waits for you`, `${head} wartet auf dich`), 13, room), { size: 13, weight: 600, cls: 'a' })}
${text(14, 34.5, fit(rest, 12, room), { size: 12, cls: 's' })}
<rect x="${W - 14 - ASK_W}" y="8" width="${ASK_W}" height="28" rx="8" fill="#f2bc4b"/><text x="${W - 14 - ASK_W / 2}" y="26.500" fill="#1f1e1d" font-size="12.500" font-weight="600" text-anchor="middle">${tr('Approve', 'Abnehmen')}</text>`,
  )
}

/** How much the road map tells: every step, those of the stretch that is next as a list or as running text, none, or not even the goal. */
export type Telling = 'all' | 'list' | 'flow' | 'none' | 'bare'

const NODE = 26
const LINE = 18
const FLOW = 16
type NodeLine = { text: string; mark?: 'ok' | 'now' | 'to' }
export type Node = { mark: 'ok' | 'wait' | 'now' | 'to'; title: string; isPlain?: boolean; right?: string; chip?: string; lines: NodeLine[]; flow?: string }

export const nodesOf = (r: Roadmap, telling: Telling): Node[] => {
  const done = r.stretches.filter(s => s.state === 'fertig')
  const ahead = r.stretches.filter(s => s.state !== 'fertig')
  // The one under way shows its steps, or else the first to come.
  const near = ahead.find(s => s.state === 'läuft') ?? ahead.find(s => s.state === 'offen')
  return [
    ...(done.length ? [{ mark: 'ok' as const, title: `${done.length} ${done.length === 1 ? tr('phase done', 'Phase geschafft') : tr('phases done', 'Phasen geschafft')}`, isPlain: true, lines: telling === 'all' ? done.map(s => ({ text: s.name })) : [] }] : []),
    ...ahead.map((s): Node => {
      const through = s.steps.filter(x => x.isDone).length
      const hand = s.state === 'läuft' ? s.steps.findIndex(x => !x.isDone) : -1
      const steps = s.steps.map((x, i): NodeLine => ({ text: x.name, mark: x.isDone ? 'ok' : i === hand ? 'now' : 'to' }))
      const isFlow = telling === 'flow' && s === near
      return {
        mark: s.state === 'abnahme' ? 'wait' : s.state === 'läuft' ? 'now' : 'to',
        title: s.name,
        ...(s.state === 'abnahme' ? { chip: tr('waiting', 'wartet') } : s.state === 'läuft' ? { chip: s.steps.length ? `${through} ${tr('of', 'von')} ${s.steps.length}` : tr('running', 'läuft') } : { right: s.hours ? hoursText(s.hours) : '' }),
        lines: telling === 'all' || (telling === 'list' && s === near) ? steps : isFlow ? steps.filter(x => x.mark === 'now') : [],
        // What is behind is in the chip's count already.
        ...(isFlow && { flow: steps.filter(x => x.mark === 'to').map(x => x.text).join('\u00a0· ') }),
      }
    }),
  ]
}

/** The road map as one card: how far, how much is left, and the way there as a line of stations. */
export const wayCard = (W: number, r: Roadmap, telling: Telling): { source: string; height: number } => {
  const percent = percentText(percentOf(r))
  const left = hoursLeft(r)
  const done = r.stretches.filter(s => s.state === 'fertig').length
  const title = tr('Roadmap', 'Fahrplan')
  const ahead = left[1] > 0 ? tr(`${hoursText(left)} left`, `noch ${hoursText(left)}`) : done === r.stretches.length ? tr('all done', 'alles geschafft') : tr('waits for you', 'wartet auf dich')
  const note = `${done} ${tr('of', 'von')} ${r.stretches.length} · ${ahead}`
  const isBeside = hasRoom(W, title, note, percent)

  const from = TEXT_X
  let y = HEAD_H + BAR_H + (isBeside ? 0 : 20)
  let above: number | undefined
  const way: string[] = []
  const nodes = nodesOf(r, telling)
  nodes.forEach((n, i) => {
    const cy = y + NODE / 2
    if (above !== undefined) way.push(rail(above + 9, cy - 9))
    above = cy
    way.push(station(n.mark, cy))
    const right = i === 0 && n.mark === 'ok' ? (telling === 'all' ? tr('less', 'weniger') : W < 320 ? tr('all ›', 'alles ›') : tr('show all ›', 'alles anzeigen ›')) : (n.right ?? '')
    const chipW = n.chip ? chipWidth(n.chip) : 0
    const room = W - PAD - from - (n.chip ? chipW : widthOf(right, 12)) - 10
    way.push(text(from, cy + 4.5, fit(n.title, 13, room * 0.95), { size: 13, weight: n.isPlain ? 400 : 600, cls: n.isPlain ? 's' : 't' }))
    if (n.chip) way.push(chip(W - PAD, cy - 9, n.chip, n.mark))
    else if (right) way.push(text(W - PAD, cy + 4.5, right, { size: 12, cls: 'm', end: true }))
    y += NODE
    for (const l of n.lines) {
      const at = y + 11
      if (l.mark === 'ok') way.push(check(from + 5, at - 4.5, 'ok', 0.75, 1.6))
      else if (l.mark === 'now') way.push(`<circle class="now pulse" cx="${from + 5}" cy="${at - 4.5}" r="3.500"/>`)
      else if (l.mark === 'to') way.push(`<circle class="hollow" cx="${from + 5}" cy="${at - 4.5}" r="3" fill="none" stroke-width="1.300"/>`)
      const x = l.mark ? from + 17 : from
      way.push(text(x, at, fit(l.text, 12.5, W - PAD - x), { cls: l.mark === 'now' ? 'now' : l.mark === 'ok' ? 's' : 'm', weight: l.mark === 'now' ? 600 : 400 }))
      y += LINE
    }
    if (n.flow) {
      for (const l of wrap(n.flow, 12, W - PAD - from, 4)) {
        // The dot between two steps does not stand at a line's end.
        way.push(text(from, y + 10, l.replace(/\s·$/, ''), { size: 12, cls: 'm' }))
        y += FLOW
      }
    }
    if (n.lines.length || n.flow) y += 3
  })
  // The end of the way. A number keeps its unit beside it.
  const goal = telling === 'bare' ? [] : wrap((r.goal || tr('Done', 'Fertig')).replace(/(\d) (?=k?m[²³]?(?![\wäöüß]))/g, '$1\u00a0'), 12.5, W - PAD - from, 3)
  const cy = y + NODE / 2
  if (goal.length && above !== undefined) way.push(rail(above + 9, cy - 9))
  if (goal.length) way.push(`<circle class="wait-l" cx="${RAIL}" cy="${cy}" r="8" stroke-width="2"/><path class="wait" d="M${RAIL} ${cy - 4.6}l1.350 2.900 3.150.4-2.300 2.200.6 3.150L${RAIL} ${cy + 2.6}l-2.800 1.450.6-3.150-2.300-2.200 3.150-.4z"/>`)
  goal.forEach((l, i) => way.push(text(from, cy + 4.5 + i * 17, l, { cls: 's' })))
  const H = y + (goal.length ? NODE + (goal.length - 1) * 17 : 0) + 7
  return {
    height: H,
    source: svg(
      W,
      H,
      { ok: GREEN, now: CLAY, wait: AMBER },
      `${slab(W, H, { top: true, bottom: true })}
${cardHead(W - PAD, title, isBeside ? note : '', percent, 'ok')}
${segments(W, HEAD_H, r.stretches.map(s => ({ fertig: 'ok', läuft: 'now', abnahme: 'wait', offen: 'tr' })[s.state]))}
${isBeside ? '' : text(PAD, HEAD_H + BAR_H + 11, fit(note, 12, W - 2 * PAD), { size: 12, cls: 's' })}
${way.join('')}`,
    ),
  }
}

export const wayAlt = (r: Roadmap): string => {
  const left = hoursLeft(r)
  const next = r.stretches.find(s => s.state !== 'fertig')?.name
  return tr(
    `Roadmap: ${percentText(percentOf(r))} done${left[1] > 0 ? `, about ${hoursText(left)} of work left` : ''}. Next: ${next ?? 'nothing more'}`,
    `Fahrplan: ${percentText(percentOf(r))} geschafft${left[1] > 0 ? `, noch etwa ${hoursText(left)} Arbeit` : ''}. Als Nächstes: ${next ?? 'nichts mehr'}`,
  )
}

/** Reads the road map again where it changed: the files given, or without any the usual places in the session's own folder. */
export async function readRoadmap($: EngineInterface, files: string[] = []): Promise<void> {
  try {
    const own = await $.session.root().catch(() => $.session.cwd())
    let path = ''
    let mark = ''
    for (const file of files.length ? files.filter(Boolean) : FILES.map(f => `${own}/${f}`)) {
      path = file
      mark = await $.fs.stat(path).then(s => `${path}|${s.mtimeMs}`, () => '')
      if (mark) break
    }
    if (mark === seen && Boolean(mark) === Boolean(await read($, roadmap))) return
    seen = mark
    const next = mark ? roadmapIn(String(await $.fs.read(path))) : null
    await update($, roadmap, () => next)
  } catch (error) {
    $.ui.log(`Roadmap: ${error instanceof Error ? error.message : String(error)}`, { to: 'debug' })
  }
}

const MARK: Record<Stretch['state'], [string, string]> = {
  fertig: ['✓', '#5fbf8f'],
  läuft: ['●', '#D97757'],
  abnahme: ['●', '#e5a50a'],
  offen: ['○', '#8a8a8a'],
}

/** What is done as one line, then every stretch to come with its steps, and how much work that is. */
export const roadmapView = ({ Box, Text }: ElementTable, r: Roadmap) => {
  const done = r.stretches.filter(s => s.state === 'fertig')
  const ahead = r.stretches.filter(s => s.state !== 'fertig')
  const left = hoursLeft(r)
  return (
    <Box flexDirection="column" gap={1}>
      <Box flexDirection="column">
        <Box flexDirection="row" justifyContent="space-between">
          <Text weight="semibold">{tr('Roadmap', 'Fahrplan')}</Text>
          <Text dimColor>
            {tr(`${done.length} of ${r.stretches.length} done`, `${done.length} von ${r.stretches.length} fertig`)}
          </Text>
        </Box>
        {left[1] > 0 && <Text wrap="wrap">{tr(`About ${hoursText(left)} of work left, and your approvals`, `Noch etwa ${hoursText(left)} Arbeit, dazu deine Abnahmen`)}</Text>}
        {left[1] === 0 && ahead.length === 0 && <Text>{tr('All done', 'Alles fertig')}</Text>}
        {r.goal ? <Text dimColor wrap="wrap">{r.goal}</Text> : null}
      </Box>
      {done.length > 0 && (
        <Box flexDirection="column">
          {done.map((s, i) => (
            <Text key={`done-${i}`} dimColor wrap="truncate-end">
              <Text color={MARK.fertig[1]}>{MARK.fertig[0]}</Text> {s.name}
            </Text>
          ))}
        </Box>
      )}
      {ahead.map((s, i) => (
        <Box key={`ahead-${i}`} flexDirection="column">
          <Box flexDirection="row" justifyContent="space-between" gap={1}>
            <Text weight="semibold" wrap="wrap">
              <Text color={MARK[s.state][1]}>{MARK[s.state][0]}</Text> {s.name}
            </Text>
            <Text dimColor>{s.state === 'abnahme' ? tr('waits for you', 'wartet auf dich') : s.state === 'läuft' ? tr('running', 'läuft') : s.hours ? hoursText(s.hours) : ''}</Text>
          </Box>
          {s.steps.map((x, j) => (
            <Box key={`step-${j}`} paddingLeft={2}>
              <Text dimColor wrap="wrap">
                {x.isDone ? '✓' : '·'} {x.name}
              </Text>
            </Box>
          ))}
        </Box>
      ))}
    </Box>
  )
}
