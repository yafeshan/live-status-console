// The panel as a terminal draws it: the cards of the desktop panel in lines of characters, with Clawd as a grid of cells.
import type { Elements, EngineInterface, RenderChildren } from 'claude-code'

import type { Agent, Limit, Roadmap, Row, Stretch } from '../types'
import { ROLE, isBusy, restText, roleOf } from './agents'
import type { Work } from './agents'
import { restAfter, shareOfAll, workOfBranch } from './cloud'
import type { Piece } from './cloud'
import * as drawn from './draw'
import { LIMIT_COLOR, modelName, time, until } from './draw'
import type { Forecast, LimitRow } from './draw'
import { kindOf, kindOfCloud, watched } from './extras'
import { picturesNow, viewPicture } from './pictures'
import { FIGURE_COLUMNS, FIGURE_ROWS, GUEST_COLOR, cellsOf, figureCells, guestPixels, modelLetter } from './figure'
import { percentText, tr } from './lang'
import { matchSteps, stepStatus } from './plan'
import { hoursLeft, hoursText, nodesOf, percentOf, widenWay } from './roadmap'
import type { Node } from './roadmap'

// The desktop panel's own colors, as it has them on a dark ground.
const CLAY = drawn.CLAY[1]
const GREEN = drawn.GREEN[1]
const RED = drawn.RED[1]
const AMBER = drawn.AMBER[1]
const BLUE = '#74b3f2'
// Some terminals give bold words a color of their own where none is named.
const INK = 'text'
const TRACK = '#5c5b57'
const HOLLOW = '#85837d'
const RAIL = '#67655f'
// A card's ground, by the person's theme.
const GROUND = 'userMessageBackground'
const ON_GREEN = '#16301f'
type Mark = Node['mark'] | 'bad' | 'goal'
const MARK_COLOR: Record<Mark, string> = { ok: GREEN, bad: RED, wait: AMBER, now: CLAY, to: HOLLOW, goal: AMBER }
/** The ground of a pill, for each color of its words. */
const PILL: Record<string, string> = { [CLAY]: '#4a332a', [AMBER]: '#4a3f26', [BLUE]: '#2c3c4c' }
// What the words beside a figure need at the least; with less room there is no figure.
const ROOM_BESIDE = 8
// Above the prompt box a pane is as wide as the window; longer lines than this read badly.
const MOST_COLUMNS = 80
/** The width the pane asks for beside the chat; the person's own choice of width wins. */
export const CONSOLE_COLUMNS = 56

export type Shown = {
  columns: number
  at: number
  limits: LimitRow[]
  raw: Limit[]
  forecast: Forecast | null
  using: boolean
  crew: Row[]
  work: Work
  next: Work['next']
  chosen: string
  look: (id: string) => unknown
  detailsOf: (id: string) => RenderChildren
  asks: { stretch: Stretch } | null | undefined
  accept: () => unknown
  offers: RenderChildren
  way: Roadmap | null
  isWayWide: boolean
  subs: Agent[]
  /** The step of Claude's plan in hand. */
  step: string
  hasEstimates: boolean
  /** Whether the terminal's font has the round ends of the marks. */
  isRound: boolean
}

const SEGMENT = { ended: HOLLOW, ok: GREEN, bad: RED, wait: AMBER, now: CLAY, tr: TRACK }

/** How many of `width` cells a share fills; anything begun shows, and only the whole fills it all. */
export const filled = (share: number, width: number): number => {
  const cells = Math.round(Math.max(0, Math.min(1, share)) * width)
  return share > 0 && cells === 0 ? 1 : share < 1 && cells === width ? width - 1 : cells
}

/** The lengths of the pieces of a bar with a gap after each but the last, together `width` cells. */
export const pieces = (count: number, width: number): number[] => {
  const room = width - (count - 1)
  return room < count ? [] : Array.from({ length: count }, (_, i) => Math.floor(((i + 1) * room) / count) - Math.floor((i * room) / count))
}

/** The cells a text takes: two for a character of East Asian scripts or an emoji, none for a mark on another. */
export const cellsWide = (text: string): number =>
  [...text].reduce((sum, c) => sum + (/\p{M}|\u200d|\ufe0f/u.test(c) ? 0 : /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6]|\p{Emoji_Presentation}/u.test(c) || c.codePointAt(0)! >= 0x20000 ? 2 : 1), 0)

/** Words in lines of at most `width` cells, the last one cut where there are more than `most` lines. */
export const inLines = (words: string, width: number, most: number): string[] => {
  const lines: string[] = ['']
  const cut = (text: string, room: number): string => {
    let out = ''
    for (const c of text) if (cellsWide(out + c) <= room) out += c
      else break
    return out
  }
  for (let word of words.split(' ').filter(Boolean)) {
    const last = lines[lines.length - 1]!
    if (last !== '' && cellsWide(last) + 1 + cellsWide(word) <= width) {
      lines[lines.length - 1] = `${last} ${word}`
      continue
    }
    if (last !== '') lines.push('')
    // Longer than a line, or in a script without spaces: broken where the line ends.
    while (cellsWide(word) > width && lines.length <= most) {
      const part = cut(word, width) || [...word][0]!
      lines[lines.length - 1] = part
      lines.push('')
      word = word.slice(part.length)
    }
    lines[lines.length - 1] = word
  }
  if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop()
  const kept = lines.slice(0, most)
  if (lines.length > most) kept[most - 1] = `${cut(kept[most - 1]!, width - 1)}…`
  return kept
}

/** Whether what somebody does right now is testing. */
export const isTesting = (doing: string): boolean => /\b(tests?|testing|tested|pytest|nextest|clippy|checks?|checking|verif(y|ies|ying)|prüft|testet)\b/i.test(doing)

/** Whether a command only waits for something or watches over it: whoever it is about has a row already. */
export const isQuiet = (label: string): boolean => /^(wait for|watch)\b/i.test(label)

/** The steps of the road map's phase under way: those behind, the one in hand, those ahead. */
export const stepMarks = (way: Roadmap | null): ('ok' | 'now' | 'tr')[] => {
  const steps = way?.stretches.find(x => x.state === 'läuft')?.steps ?? []
  const done = steps.filter(x => x.isDone).length
  return steps.map((_, i) => (i < done ? 'ok' : i === done ? 'now' : 'tr'))
}

const dollars = (n: number): string => `$${n.toFixed(2)}`

export async function consoleView($: EngineInterface, ui: Elements['terminal'], s: Shown) {
  const { Box, Text, Button, Raster } = ui
  // The frame and the space beside it.
  const W = Math.max(10, Math.min(MOST_COLUMNS, s.columns) - 4)
  const { at } = s
  // In a narrow pane what stands at the right gives way first.
  const isNarrow = W < 36
  const lasted = (ms: number): string => (ms < 3_600_000 ? time(Math.max(0, ms)) : until(ms))
  const { cost: spent, loops: efforts, backgrounds, others: makers, clouds: sessions, project: book, planless: hasNoPlan, lengths: took } = await watched($)
  const pictures = await picturesNow($)
  const commands = backgrounds.filter(b => b.endedAt === undefined && !isQuiet(b.label))

  // Filled like the original's; only what waits for the person has a frame.
  const card = (key: string, children: RenderChildren, frame?: string) => (
    <Box key={`card-${key}`} flexDirection="column" backgroundColor={GROUND} {...(frame ? { borderStyle: 'round' as const, borderColor: frame, paddingX: 1 } : { paddingX: 2, paddingY: 1 })} width={W + 4}>
      {children}
    </Box>
  )
  /** Something at the left that gives way, and something at the right that does not. */
  const line = (key: string, left: RenderChildren, right: RenderChildren) => (
    <Box key={key} flexDirection="row" justifyContent="space-between" gap={1}>
      <Box flexShrink={1}>
        <Text wrap="truncate-end">{left}</Text>
      </Box>
      <Box flexShrink={0}>
        <Text>{right}</Text>
      </Box>
    </Box>
  )
  /** A bar; `knob` puts the blue dot at its end. */
  const bar = (share: number, width: number, color: string, knob = false) => {
    const full = filled(share, width)
    const isDotted = knob && full > 0
    return (
      <Text>
        <Text color={color}>{'━'.repeat(isDotted ? full - 1 : full)}</Text>
        {isDotted && <Text color={BLUE}>●</Text>}
        <Text color={TRACK}>{'━'.repeat(width - full)}</Text>
      </Text>
    )
  }
  /** One piece for each part: through, failed, waiting, at work or still to come. */
  const segments = (parts: (keyof typeof SEGMENT)[]) => {
    if (!parts.length) return null
    // Always one line: with many the gaps shrink to half a cell, and beyond that a cell stands for several.
    const lengths = pieces(parts.length, W)
    const count = Math.min(W, parts.length)
    const shown = lengths.length ? parts : Array.from({ length: count }, (_, i) => parts[Math.floor((i * parts.length) / count)]!)
    const cells = (i: number): string => (lengths.length ? `${'━'.repeat(lengths[i]!)}${i < count - 1 ? ' ' : ''}` : `${'━'.repeat(Math.floor(((i + 1) * W) / count) - Math.floor((i * W) / count) - 1)}╸`)
    return (
      <Box key="segments" marginBottom={1}>
        <Text wrap="truncate">
          {shown.map((x, i) => (
            <Text key={`segment-${i}`} color={SEGMENT[x]}>{cells(i)}</Text>
          ))}
        </Text>
      </Box>
    )
  }
  /** A block for each step, with gaps between them; where there is no room, a small one that leaves a gap itself. */
  const blocks = (parts: ReturnType<typeof stepMarks>, width: number) => (
    <Text key="steps" wrap="truncate">
      {parts.map((x, i) => <Text key={`step-${i}`} color={SEGMENT[x]}>{parts.length * 2 - 1 > width ? '▪' : i < parts.length - 1 ? '■ ' : '■'}</Text>)}
    </Text>
  )
  const [openEnd, closeEnd, openArc, closeArc] = s.isRound ? ['\ue0b6', '\ue0b4', '\ue0b7', '\ue0b5'] : ['(', ')', '(', ')']
  /** A station, three cells wide: a full circle with a tick, a dot in a ring, an empty ring, or a star at the end. */
  const station = (mark: Mark) => {
    const color = MARK_COLOR[mark]
    if (mark === 'ok' || mark === 'bad') {
      const sign = mark === 'ok' ? '✓' : '✗'
      return s.isRound ? <Text><Text color={color}>{openEnd}</Text><Text color={ON_GREEN} backgroundColor={color}>{sign}</Text><Text color={color}>{closeEnd}</Text></Text> : <Text bold color={color}>{`(${sign})`}</Text>
    }
    return <Text color={color}>{`${openArc}${mark === 'to' ? ' ' : mark === 'goal' ? '★' : '●'}${closeArc}`}</Text>
  }
  const pill = (words: string, color: string) => {
    const ground = PILL[color]!
    return s.isRound ? <Text><Text color={ground}>{openEnd}</Text><Text color={color} backgroundColor={ground}>{words}</Text><Text color={ground}>{closeEnd}</Text></Text> : <Text color={color}>{words}</Text>
  }
  const rail = (key: string) => <Text key={key} color={RAIL}>{' │ '}</Text>
  /** Rows with the line of the way between them. */
  const onRail = (rows: { key: string; row: RenderChildren }[]) => rows.flatMap((x, i) => (i > 0 ? [rail(`rail-${x.key}`), x.row] : [x.row]))
  /** A card's name, a few words beside it or, without the room, beneath, and its percentage. */
  const head = (name: string, note: string, percent: string) => {
    const hasRoom = name.length + note.length + percent.length + 4 <= W
    return [
      line('head', <Text><Text bold color={INK}>{name}</Text>{hasRoom ? <Text dimColor>{`  ${note}`}</Text> : ''}</Text>, percent ? <Text bold color={GREEN}>{percent}</Text> : ''),
      !hasRoom && note !== '' && <Text key="note" dimColor wrap="truncate-end">{note}</Text>,
    ]
  }

  // --- limits
  const costOf = (kind: string | undefined): string => {
    if (!spent) return ''
    if (kind === 'five_hour' && spent.fiveHour !== undefined) return tr(`${dollars(spent.fiveHour)} per 10%`, `${dollars(spent.fiveHour)} je 10 %`)
    if (kind === 'seven_day' && spent.week !== undefined) return tr(`${dollars(spent.week)} per 1%`, `${dollars(spent.week)} je 1 %`)
    return ''
  }
  const measured = spent && !isNarrow ? tr(`measured ${until(Math.max(60_000, at - spent.at))} ago`, `gemessen vor ${until(Math.max(60_000, at - spent.at))}`) : ''
  const limitsCard = card('limits', [
    line('limits', <Text bold color={INK}>{tr('Usage limits', 'Nutzungslimit')}</Text>, s.using ? pill(`● ${tr('in use', 'wird verbraucht')}`, BLUE) : ''),
    ...s.limits.map((l, i) => {
      const price = costOf(s.raw[i]?.kind)
      return (
        <Box key={`limit-${l.name}`} flexDirection="column" marginTop={1}>
          {line('name', <Text>{l.name} <Text dimColor>{l.note}</Text></Text>, <Text bold color={LIMIT_COLOR[l.level][1]}>{percentText(l.percent)}</Text>)}
          {bar(l.percent / 100, W, LIMIT_COLOR[l.level][1], s.using)}
          {price !== '' && line('cost', <Text color={AMBER}>{price}</Text>, <Text dimColor>{measured}</Text>)}
        </Box>
      )
    }),
    s.limits.length === 0 && <Text key="none" dimColor>{tr('Comes with the next answer.', 'Kommt mit der nächsten Antwort.')}</Text>,
    s.forecast && <Text key="forecast" color={LIMIT_COLOR[s.forecast.level][1]} wrap="wrap">{s.forecast.text}</Text>,
  ])

  /** How long something has run, and how long it still takes by how long its like took. */
  const clockOf = (elapsed: number, kind: string): string => {
    if (!s.hasEstimates) return lasted(elapsed)
    const ms = restAfter(took[kind], elapsed)
    return `${lasted(elapsed)} · ${ms === undefined ? '≈ ?' : ms <= 0 ? (isNarrow ? tr('overdue', 'überfällig') : tr('longer than usual', 'länger als sonst')) : isNarrow ? `≈ ${lasted(ms)}` : restText({ ms })}`
  }

  // --- agents
  const waitingRows = (owner: string) =>
    commands.filter(b => b.owner === owner).map(b => line(`bg-${b.id}`, <Text color={AMBER}>⏳ {b.label}</Text>, <Text dimColor>{clockOf(at - b.since, kindOf(b.match))}</Text>))
  const hasFigures = W >= FIGURE_COLUMNS + 1 + ROOM_BESIDE
  const wordsWidth = hasFigures ? W - FIGURE_COLUMNS - 1 : W
  const take = Math.floor(at / 1000)
  const isRunning = (state: string): boolean => state === 'running'
  const isAsking = (state: string): boolean => /wait|block|input|action|permission/i.test(state)
  /** How long something still takes, in words. */
  const leftText = (ms: number | undefined): string => (!s.hasEstimates ? '' : ms === undefined ? restText({}) : ms <= 0 ? tr('longer than usual', 'länger als sonst') : restText({ ms }))
  /** The bar beneath somebody at work: how far, or only its beginning where nobody knows. */
  const progress = (share: number | undefined, width: number, color: string) => (share === undefined ? <Text><Text color={color}>{'━'}</Text><Text color={TRACK}>{'━'.repeat(width - 1)}</Text></Text> : bar(share, width, color))
  const shareBy = (elapsed: number, ms: number | undefined): number | undefined => (ms === undefined ? undefined : shareOfAll([{ elapsed, isOver: false, rest: ms }]))

  // Everybody at work or through in the current task: its own agents, those of other makers and its cloud sessions.
  const running = makers.filter(r => r.endedAt === undefined)
  const ended = makers.filter(r => r.endedAt !== undefined)
  const restOfMaker = (r: (typeof makers)[number]): number | undefined => restAfter(took[`agent:${r.what}`], at - r.since)
  const madeAt = (c: (typeof sessions)[number]): number => c.facts?.made || c.since
  const restOfCloud = (c: (typeof sessions)[number]): number | undefined => restAfter(took[kindOfCloud(c.name)], at - madeAt(c))
  const restOfRow = (d: Row): number | undefined => d.rest.ms ?? (d.id === 'chef' && d.ticks !== undefined ? restAfter(took.turn, d.ticks) : undefined)
  const team: Piece[] = [
    ...s.subs.filter(a => a.state !== 'läuft' && !a.isPast).map(a => ({ elapsed: Math.max(0, (a.endedAt ?? a.startedAt) - a.startedAt), isOver: true })),
    ...s.subs.filter(a => a.state === 'läuft').map(a => ({ elapsed: Math.max(0, at - a.startedAt), isOver: false, rest: s.crew.find(d => d.id === a.id)?.rest.ms })),
    ...ended.map(r => ({ elapsed: r.endedAt! - r.since, isOver: true })),
    ...running.map(r => ({ elapsed: at - r.since, isOver: false, rest: restOfMaker(r) })),
    // One at rest is neither work done nor work ahead.
    ...sessions.filter(c => isRunning(c.state)).map(c => ({ elapsed: at - madeAt(c), isOver: false, rest: restOfCloud(c) })),
  ]
  const isTeamAtWork = team.some(p => !p.isOver)
  /** The lead's: all of its agents' work and, while it is at work itself, its own. The agents work side by side, so the longest of them says when. */
  const restOfLead = (d: Row): { ms?: number; share?: number } => {
    const own = restOfRow(d)
    if (!isTeamAtWork) return { ms: own, share: d.rest.share ?? (d.ticks === undefined ? undefined : shareBy(d.ticks, own)) }
    const all = [...team, ...(d.ticks === undefined ? [] : [{ elapsed: d.ticks, isOver: false, rest: own }])]
    const open = all.filter(p => !p.isOver).map(p => p.rest).filter((x): x is number => x !== undefined)
    return { ms: open.length ? Math.max(...open) : undefined, share: shareOfAll(all) }
  }

  /** A figure, and beneath it the line of the way as far as the words beside it go. */
  const figure = (id: string, cells: string, rows: number) => hasFigures && (
    <Box key={`figure-${id}`} flexDirection="column" flexShrink={0}>
      <Raster key={`raster-${id}`} columns={FIGURE_COLUMNS} rows={FIGURE_ROWS} cells={cells} />
      {Array.from({ length: Math.max(0, rows - FIGURE_ROWS) }, (_, i) => rail(`under-${i}`))}
    </Box>
  )
  /** What somebody is up to in a word, and how long it still takes. */
  const state = (word: string, left = ''): string => {
    const full = [word, left].filter(Boolean).join(' · ')
    if (full.length <= wordsWidth || !left) return full
    return `${word} · ${left === restText({}) ? '≈ ?' : left === tr('longer than usual', 'länger als sonst') ? tr('overdue', 'überfällig') : left}`
  }
  const workWord = (doing: string): string => (isTesting(doing) ? tr('testing', 'testet') : tr('working', 'arbeitet'))
  const member = (d: Row) => {
    const isLead = d.id === 'chef'
    const color = d.mood === 'fertig' ? GREEN : d.mood === 'fehler' ? RED : ROLE[d.role].color[1]
    const width = wordsWidth
    const loop = efforts[isLead ? 'main' : d.id]
    const engine = loop ? [modelName(loop.model), loop.effort].filter(Boolean).join(' · ') : ''
    const { ms, share } = isLead ? restOfLead(d) : { ms: d.rest.ms, share: d.rest.share }
    const isAtRest = d.mood === 'schläft' && !(isLead && isTeamAtWork)
    const task = !isLead ? d.note : d.ticks === undefined ? '' : s.step || d.note
    const rest =
      d.mood === 'fertig' ? tr('done', 'erledigt')
      : d.mood === 'fehler' ? tr('stopped', 'abgebrochen')
      : d.mood === 'fragt' ? tr('waits for you', 'wartet auf dich')
      : isAtRest ? tr('idle', 'untätig')
      : d.mood === 'schläft' ? state(tr('waiting', 'wartet'), leftText(ms))
      : state(workWord(`${d.doing} ${d.role === 'test' ? 'test' : ''}`), leftText(ms))
    const plainName = isLead && width < d.name.length + d.clock.length + 2 ? d.name.replace('Claude · ', '') : d.name
    const nameRoom = width - (d.clock ? d.clock.length + 1 : 0)
    const name = plainName.length > nameRoom ? `${plainName.slice(0, Math.max(1, nameRoom - 1))}…` : plainName
    const isEngineBeside = engine !== '' && name.length + engine.length + d.clock.length + 4 <= width
    const steps = isLead ? stepMarks(s.way) : []
    const rows = 1 + (task !== '' ? 1 : 0) + 1 + (isAtRest ? 0 : 1) + (steps.length ? 1 : 0)
    return (
      <Box key={`row-${d.id}`} flexDirection="column">
        <Box flexDirection="row" gap={1}>
          {figure(d.id, figureCells(d.role, d.mood, take, loop?.model), rows)}
          <Box flexDirection="column" width={width} flexShrink={1}>
            <Box flexDirection="row" justifyContent="space-between" gap={1}>
              <Button key={`look-${d.id}`} plain onPress={() => s.look(d.id)}>
                <Text><Text bold color={color}>{name}</Text>{isEngineBeside ? <Text dimColor>{`  ${engine}`}</Text> : ''}</Text>
              </Button>
              <Text dimColor>{d.clock}</Text>
            </Box>
            {task !== '' && <Text wrap="truncate-end">{task}</Text>}
            <Text wrap="truncate-end" bold={!isAtRest} dimColor={isAtRest} color={isAtRest ? undefined : isBusy(d) && d.mood !== 'fragt' ? INK : color}>{rest}</Text>
            {!isAtRest && progress(d.mood === 'fertig' ? 1 : share, width, color)}
            {steps.length > 0 && blocks(steps, width)}
          </Box>
        </Box>
        {waitingRows(isLead ? 'main' : d.id)}
        {s.detailsOf(d.id)}
      </Box>
    )
  }
  const isShown = (owner: string): boolean => s.crew.some(d => (d.id === 'chef' ? 'main' : d.id) === owner)
  // Left running by somebody who is through.
  const orphans = [...new Set(commands.map(b => b.owner).filter(o => !isShown(o)))].flatMap(waitingRows)
  const { work } = s
  // Green for those through, orange for those at work, grey for the idle and for what is still to come.
  const idle = sessions.filter(c => !isRunning(c.state) && !isAsking(c.state))
  const parts: (keyof typeof SEGMENT)[] = [
    ...work.bar.filter(x => x === 'ok' || x === 'bad'),
    ...ended.map(r => (r.verdict === 'fail' ? 'bad' as const : r.verdict === 'ok' ? 'ok' as const : 'ended' as const)),
    ...sessions.filter(c => isAsking(c.state)).map(() => 'wait' as const),
    ...work.bar.filter(x => x === 'now'),
    ...running.map(() => 'now' as const),
    ...sessions.filter(c => isRunning(c.state)).map(() => 'now' as const),
    ...idle.map(() => 'tr' as const),
    ...work.bar.filter(x => x === 'tr'),
  ]
  const through = parts.filter(x => x === 'ok').length
  const waiting = s.crew.filter(d => d.mood === 'fragt').length + sessions.filter(c => isAsking(c.state)).length
  const atWork = s.crew.filter(d => isBusy(d) && d.mood !== 'fragt').length + running.length + sessions.filter(c => isRunning(c.state)).length
  const count = [
    atWork > 0 && `${atWork} ${tr('at work', 'aktiv')}`,
    waiting > 0 && `${waiting} ${tr('waiting', waiting === 1 ? 'wartet' : 'warten')}`,
    idle.length > 0 && `${idle.length} ${tr('idle', 'untätig')}`,
    through > 0 && `${through} ${tr('done', 'fertig')}`,
    work.next.length > 0 && `${work.next.length} ${tr('open', 'offen')}`,
  ].filter(Boolean).join(' · ') || tr('nobody at work', 'niemand aktiv')
  const item = (x: Work['done'][number]) => {
    const mark = station(x.state === 'fertig' ? 'ok' : x.state === 'fehler' ? 'bad' : 'to')
    const { agentId } = x
    if (agentId === undefined) return line(`item-${x.id}`, <Text>{mark} <Text dimColor={x.state !== 'offen'}>{x.title}</Text></Text>, <Text dimColor>{x.clock}</Text>)
    const engine = efforts[agentId] && [modelName(efforts[agentId]!.model), efforts[agentId]!.effort].filter(Boolean).join(' · ')
    return (
      <Box key={`item-${x.id}`} flexDirection="column">
        <Box flexDirection="row" justifyContent="space-between" gap={1}>
          <Button key={`look-${agentId}`} plain onPress={() => s.look(agentId)}>
            <Text wrap="truncate-end">{mark} <Text dimColor>{x.title}</Text></Text>
          </Button>
          <Text dimColor>{x.clock}</Text>
        </Box>
        {engine && <Text dimColor wrap="truncate-end">{`    ${engine}`}</Text>}
        {s.detailsOf(agentId)}
      </Box>
    )
  }
  const more = (key: string, words: string) => ({ key, row: <Text key={key} dimColor>{`    ${words}`}</Text> })
  // An agent that did its work has reported and is gone; one that failed stays until the next task, as steps do.
  const isListed = (x: Work['done'][number]): boolean => x.agentId === undefined || x.state !== 'fertig'
  const kept = work.done.filter(isListed)
  const listed = kept.slice(-10)
  const hidden = kept.length - listed.length
  // With agents at work it is how much of all their work is done, else how many of the pieces are.
  const lead = s.crew.find(d => d.id === 'chef')
  const share = isTeamAtWork && lead ? restOfLead(lead).share : undefined
  const counted = parts.length - idle.length
  const behind = share !== undefined ? Math.min(99, Math.round(100 * share)) : Math.round((through / Math.max(1, counted)) * 100)
  const agentsCard = card('agents', [
    ...head(tr('Agents', 'Agenten'), count, counted > 0 ? percentText(behind) : ''),
    segments(parts),
    ...onRail([
      ...(hidden > 0 ? [more('earlier', `+ ${hidden} ${tr('done earlier', 'frühere fertig')}`)] : []),
      ...listed.map(x => ({ key: x.id, row: item(x) })),
      ...s.crew.map(d => ({ key: d.id, row: member(d) })),
      ...s.next.map(x => ({ key: x.id, row: item(x) })),
      ...(work.next.length > s.next.length ? [more('more', `+ ${work.next.length - s.next.length} ${tr('more open', 'weitere offen')}`)] : []),
    ]),
    ...orphans,
  ])

  // --- agents of other makers
  const byWhom = (owner: string): string => {
    const name = owner === 'main' ? '' : s.crew.find(d => d.id === owner)?.name
    return name ? ` (${tr('by', 'von')} ${name})` : ''
  }
  // Those that are through are gone; one that failed, or whose log does not say how it went, stays until the next task.
  const failed = ended.filter(r => r.verdict !== 'ok')
  const makersCard = running.length + failed.length > 0 && card('others', [
    ...head(tr('Non-Claude agents', 'Andere KI-Agenten'), `${running.length} ${tr('at work', 'aktiv')}`, ''),
    <Text key="air"> </Text>,
    ...onRail([
      ...failed.map(r => ({ key: r.id, row: line(`other-${r.id}`, <Text>{station(r.verdict === 'fail' ? 'bad' : 'to')} <Text dimColor>{r.what} · {r.task}{byWhom(r.owner)}</Text></Text>, r.verdict === 'fail' ? <Text color={RED}>{tr('failed', 'fehler')}</Text> : <Text dimColor>{tr('ended', 'beendet')}</Text>) })),
      ...running.map(r => {
        const ms = restOfMaker(r)
        const color = GUEST_COLOR[r.kind]
        return { key: r.id, row: (
          <Box key={`other-${r.id}`} flexDirection="row" gap={1}>
            {figure(r.id, cellsOf(guestPixels(r.kind, take), modelLetter(r.what)), 4)}
            <Box flexDirection="column" width={wordsWidth} flexShrink={1}>
              {line('name', <Text bold color={color}>{r.what}</Text>, <Text dimColor>{lasted(at - r.since)}</Text>)}
              <Text wrap="truncate-end">{r.task}{byWhom(r.owner)}</Text>
              <Text bold color={INK} wrap="truncate-end">{state(tr('working', 'arbeitet'), leftText(ms))}</Text>
              {progress(shareBy(at - r.since, ms), wordsWidth, color)}
            </Box>
          </Box>
        ) }
      }),
    ]),
  ])

  // --- cloud sessions
  const cloudsCard = sessions.length > 0 && card('clouds', [
    ...head(tr('Cloud sessions', 'Cloud-Sitzungen'), `${sessions.filter(c => isRunning(c.state)).length} ${tr('of', 'von')} ${sessions.length} ${tr('at work', 'aktiv')}`, ''),
    <Text key="air"> </Text>,
    ...onRail(sessions.map(c => {
      const f = c.facts
      const work = workOfBranch(f?.branch, c.name)
      const role = roleOf('', [c.name, work].join(' '), f?.doing ?? '')
      // At rest it is asleep, but for the first minute after its work.
      const mood = isRunning(c.state) ? 'arbeitet' : isAsking(c.state) ? 'fragt' : at - c.since < 60_000 ? 'fertig' : 'schläft'
      const width = wordsWidth
      const engine = f?.model ? [modelName(f.model), f.effort].filter(Boolean).join(' · ') : ''
      const elapsed = at - madeAt(c)
      const ms = f ? restOfCloud(c) : undefined
      const color = mood === 'fertig' ? GREEN : ROLE[role].color[1]
      const rest = isRunning(c.state) ? state(workWord(f?.doing ?? ''), f ? leftText(ms) : '') : mood === 'fragt' ? tr('waits for you', 'wartet auf dich') : c.state === 'idle' ? tr('idle', 'untätig') : c.state
      const rows = 2 + (work !== '' ? 1 : 0) + (mood !== 'schläft' ? 1 : 0)
      return { key: c.id, row: (
        <Box key={`cloud-${c.id}`} flexDirection="row" gap={1}>
          {figure(c.id, figureCells(role, mood, take, f?.model), rows)}
          <Box flexDirection="column" width={width} flexShrink={1}>
            {line('name', <Text><Text bold color={color}>{c.name}</Text>{engine !== '' && c.name.length + engine.length + 12 <= width ? <Text dimColor>{`  ${engine}`}</Text> : ''}</Text>, <Text dimColor>{isRunning(c.state) && f ? lasted(elapsed) : ''}</Text>)}
            {work !== '' && <Text wrap="truncate-end">{work}</Text>}
            <Text wrap="truncate-end" bold={mood !== 'schläft'} dimColor={mood === 'schläft'} color={mood === 'schläft' ? undefined : mood === 'arbeitet' ? INK : color}>{rest}</Text>
            {mood !== 'schläft' && progress(mood === 'fertig' ? 1 : f && isRunning(c.state) ? shareBy(elapsed, ms) : undefined, width, color)}
          </Box>
        </Box>
      ) }
    })),
  ])

  // --- the way to the end: the road map, or the plan document told in the same form
  const wayCard = (key: string, title: string, note: string, percent: number, way: Roadmap) => {
    const nodes = nodesOf(way, s.isWayWide ? 'all' : 'flow')
    const behind = (x: string, i: number) => <Text key={`text-${i}`}><Text color={RAIL}>{' │ '}</Text> <Text dimColor>{x}</Text></Text>
    return card(key, [
      ...(way.scope && title.length + way.scope.length + 12 <= W
        ? head(title, note, tr(`${percentText(percent)} of ${way.scope}`, `${percentText(percent)} von ${way.scope}`))
        : head(title, [note, way.scope].filter(Boolean).join(' · '), percentText(percent))),
      segments(way.stretches.map(x => ({ fertig: 'ok', läuft: 'now', abnahme: 'wait', offen: 'tr' } as const)[x.state])),
      ...onRail([
        ...nodes.map((n, i) => {
          const right = i === 0 && n.mark === 'ok' ? (s.isWayWide ? tr('less', 'weniger') : tr('show all ›', 'alles anzeigen ›')) : (n.right ?? '')
          const end = i === 0 && n.mark === 'ok' ? <Button key="way" plain onPress={() => widenWay($)}><Text dimColor>{right}</Text></Button> : n.chip ? pill(n.chip, MARK_COLOR[n.mark]) : <Text dimColor>{right}</Text>
          const top = (
            <Box key="node" flexDirection="row" justifyContent="space-between" gap={1}>
              <Box flexShrink={1}><Text wrap="truncate-end">{station(n.mark)} <Text bold={!n.isPlain} color={n.isPlain ? undefined : INK} dimColor={n.isPlain}>{n.title}</Text></Text></Box>
              <Box flexShrink={0}>{end}</Box>
            </Box>
          )
          return { key: `node-${i}`, row: (
            <Box key={`node-${i}`} flexDirection="column">
              {top}
              {n.lines.map((l, j) => (
                <Text key={`line-${j}`} wrap="truncate-end">
                  <Text color={RAIL}>{' │ '}</Text> {l.mark && <Text color={l.mark === 'now' ? CLAY : l.mark === 'ok' ? GREEN : HOLLOW}>{l.mark === 'ok' ? '✓ ' : l.mark === 'now' ? '● ' : '○ '}</Text>}
                  <Text bold={l.mark === 'now'} color={l.mark === 'now' ? CLAY : undefined} dimColor={l.mark !== 'now'}>{l.text}</Text>
                </Text>
              ))}
              {n.flow ? inLines(n.flow.replace(/\u00a0/g, ' '), W - 4, 4).map(behind) : null}
            </Box>
          ) }
        }),
        ...(way.goal ? [{ key: 'goal', row: (
          <Box key="goal" flexDirection="column">
            {inLines(way.goal, W - 4, 3).map((l, i) => <Text key={`goal-${i}`}>{i === 0 ? station('goal') : '   '} <Text dimColor>{l}</Text></Text>)}
          </Box>
        ) }] : []),
      ]),
    ])
  }
  const roadmapRows = (way: Roadmap) => {
    const left = hoursLeft(way)
    const done = way.stretches.filter(x => x.state === 'fertig').length
    const ahead = left[1] > 0 ? tr(`${hoursText(left)} left`, `noch ${hoursText(left)}`) : done === way.stretches.length ? tr('all done', 'alles geschafft') : way.stretches.some(x => x.state === 'abnahme') ? tr('waits for you', 'wartet auf dich') : ''
    return wayCard('way', tr('Roadmap', 'Fahrplan'), [`${done} ${tr('of', 'von')} ${way.stretches.length}`, ahead].filter(Boolean).join(' · '), percentOf(way), way)
  }

  // --- the project's plan
  const planRows = () => {
    // The road map says it better.
    if (s.way) return null
    if (!book || book.phases.length === 0) {
      if (!hasNoPlan && !book) return null
      return card('plan', [
        <Text key="plan" bold color={INK}>{tr('Project', 'Projekt')}</Text>,
        <Text key="none" dimColor wrap="wrap">{book ? tr(`No phases or steps found in ${book.file}.`, `In ${book.file} stehen keine Phasen oder Schritte.`) : tr('No plan found. Choose a project with', 'Kein Plan gefunden. Ein Projekt wählen mit')}</Text>,
        <Text key="how" wrap="truncate-end">{tr('/live-console plan <folder>', '/live-console plan <Ordner>')}</Text>,
      ])
    }
    const hits = matchSteps(book.phases, s.crew.filter(isBusy).flatMap(d => [d.doing, d.note]).filter(Boolean))
    const isNow = (phase: number, step: number): boolean => hits.some(h => h.phase === phase && h.step === step)
    const current = hits[0]?.phase ?? Math.max(0, book.phases.findIndex(p => p.steps.some(x => ['open', 'unconfirmed'].includes(stepStatus(x)))))
    const all = book.phases.flatMap(p => p.steps).filter(x => stepStatus(x) !== 'skipped')
    const isThrough = (x: (typeof all)[number]): boolean => stepStatus(x) === 'done'
    const through = all.filter(isThrough).length
    // The hundred is kept for when all is done.
    const whole = all.length === 0 ? 0 : through === all.length ? 100 : Math.min(99, Math.round((through / all.length) * 100))
    const stretches = book.phases.flatMap((p, i): Stretch[] => {
      const steps = p.steps.map((x, j) => ({ x, j })).filter(({ x }) => stepStatus(x) !== 'skipped')
      if (steps.length === 0) return []
      const isDone = steps.every(({ x }) => isThrough(x))
      // What somebody is at stands before what is still to come.
      const order = ({ x, j }: (typeof steps)[number]): number => (isThrough(x) ? 0 : isNow(i, j) ? 1 : 2)
      const name = ({ x }: (typeof steps)[number]): string => `${x.num} ${x.title}${stepStatus(x) === 'unconfirmed' ? ` (${tr('not in the changelog', 'nicht im Changelog')})` : ''}`.trim()
      return [{ name: p.title, state: isDone ? 'fertig' : i === current ? 'läuft' : 'offen', steps: [...steps].sort((a, b) => order(a) - order(b)).map(y => ({ name: name(y), isDone: isThrough(y.x) })) }]
    })
    return wayCard('plan', tr('Project', 'Projekt'), `${book.folder.split('/').pop()} · ${through} ${tr('of', 'von')} ${all.length}`, whole, { goal: '', stretches })
  }

  // The newest are listed; the viewer leafs through all of them.
  const LISTED = 4
  const picturesCard = pictures.length > 0 && card('pictures', [
    line('head', <Text bold color={INK}>{tr('Pictures', 'Bilder')}</Text>, <Text dimColor>{`${pictures.length}`}</Text>),
    <Text key="air"> </Text>,
    ...pictures.slice(0, LISTED).map((p, i) => (
      <Button key={`picture-${i}`} label={`${tr('Open', 'Öffnen')}: ${p.name}`} plain onPress={() => viewPicture($, i)}>
        <Text wrap="truncate-end"><Text color={BLUE}>▣</Text> {p.name}{at - p.at < 86_400_000 ? <Text dimColor>{`  ${lasted(at - p.at)}`}</Text> : ''}</Text>
      </Button>
    )),
    pictures.length > LISTED && <Text key="more" dimColor>{`+ ${pictures.length - LISTED} ${tr('more in the viewer', 'weitere im Betrachter')}`}</Text>,
  ])

  return (
    <Box flexDirection="column" gap={1}>
      {limitsCard}
      {s.asks && card('ask', (
        <Box key="ask" flexDirection="row" justifyContent="space-between" gap={1}>
          <Box flexDirection="column" flexShrink={1}>
            <Text bold color={AMBER} wrap="truncate-end">{tr(`${s.asks.stretch.name.split(': ')[0]} waits for you`, `${s.asks.stretch.name.split(': ')[0]} wartet auf dich`)}</Text>
            <Text dimColor wrap="truncate-end">{s.asks.stretch.name.split(': ').slice(1).join(': ') || tr('Have a look and say so', 'Schau es dir an und sag Bescheid')}</Text>
          </Box>
          <Button key="accept" label={`${s.asks.stretch.name}: ${tr('approve', 'abnehmen')}`} plain onPress={() => s.accept()}>
            <Text bold color="#1f1e1d" backgroundColor={AMBER}>{`  ${tr('Approve', 'Abnehmen')}  `}</Text>
          </Button>
        </Box>
      ), AMBER)}
      {agentsCard}
      {makersCard}
      {cloudsCard}
      {s.offers && card('ideas', s.offers)}
      {picturesCard}
      {planRows()}
      {s.way && roadmapRows(s.way)}
    </Box>
  )
}
