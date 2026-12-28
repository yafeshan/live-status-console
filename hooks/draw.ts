// The desktop drawings: pure functions from values to SVG markup, one per section.
// A running clock goes on by itself (`ticking`), so nothing is redrawn for it. Every other animation lasts
// one second (or divides it), so that a redraw restarts it nearly in phase.
import type { Agent, Call, Limit, Phase, Status, Step } from '../types'
import { percentText, tr } from './lang'
import type { Both } from './lang'

export type Pair = readonly [light: string, dark: string]

const FONT = "'Segoe UI Variable Text','Segoe UI',-apple-system,BlinkMacSystemFont,sans-serif"

const PHASE_COLOR: Record<Phase, Pair> = {
  bereit: ['#1f8a5b', '#5fcb98'],
  wartet: ['#6a5fd8', '#aba4ff'],
  denkt: ['#6a5fd8', '#aba4ff'],
  schreibt: ['#2472c8', '#74b3f2'],
  tool: ['#c4572f', '#f0906b'],
  freigabe: ['#a36500', '#f2bc4b'],
}
export const GREEN: Pair = ['#1f8a5b', '#5fcb98']
export const RED: Pair = ['#c03631', '#f58a84']
export const AMBER: Pair = ['#a36500', '#f2bc4b']

export const CLAY: Pair = PHASE_COLOR.tool

const LABEL: Record<Phase, Both> = {
  bereit: ['Ready', 'Bereit'],
  wartet: ['Waiting for the model', 'Wartet auf das Modell'],
  denkt: ['Thinking', 'Denkt nach'],
  schreibt: ['Writing the answer', 'Schreibt Antwort'],
  tool: ['Working', 'Arbeitet'],
  freigabe: ['Approval needed', 'Freigabe nötig'],
}
export const labelOf = (phase: Phase): string => tr(...LABEL[phase])

const TOOLS: Record<string, Both> = {
  Read: ['Reads', 'Liest'],
  Write: ['Writes', 'Schreibt'],
  Edit: ['Edits', 'Bearbeitet'],
  NotebookEdit: ['Edits', 'Bearbeitet'],
  Bash: ['Command', 'Befehl'],
  PowerShell: ['Command', 'Befehl'],
  Grep: ['Searches', 'Durchsucht'],
  Glob: ['Looks for files', 'Sucht Dateien'],
  ToolSearch: ['Loads tools', 'Lädt Werkzeuge'],
  WebFetch: ['Web page', 'Webseite'],
  WebSearch: ['Web search', 'Websuche'],
  Agent: ['Subagent', 'Subagent'],
  Skill: ['Skill', 'Skill'],
  AskUserQuestion: ['Question for you', 'Frage an dich'],
  SubagentHandback: ['Hands in the report', 'Gibt den Bericht ab'],
}

/** What a tool is called on screen. */
export const nameOf = (tool: string): string => {
  const known = TOOLS[tool]
  if (known) return tr(...known)
  const mcp = /^mcp__(.+?)__(.+)$/.exec(tool)
  if (!mcp) return tool
  const server = (mcp[1] ?? '').replace(/^claude[-_]/i, '').replace(/[-_]+/g, ' ')
  // A connector's id says nothing to a person: only its tool is named.
  const isId = /^[0-9a-f]{8} /.test(server)
  const action = (mcp[2] ?? '').replace(/_/g, ' ')
  return isId ? action : `${server}: ${action}`
}

/** The app's own bookkeeping calls: the plan shows what they say. */
export const isBookkeeping = (tool: string): boolean => tool.startsWith('mcp__ccd_turn__') || tool === 'TodoWrite'

export const time = (ms: number): string => {
  const s = Math.max(0, Math.round(ms / 1000))
  if (ms < 1000) return '< 1 s'
  if (s < 60) return `${s} s`
  const m = Math.floor(s / 60)
  const ss = String(s % 60).padStart(2, '0')
  return m < 60 ? `${m}:${ss}` : `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}:${ss}`
}

export const modelName = (id: string): string => {
  const m = /(fable|mythos|opus|sonnet|haiku)-(\d+)(?:-(\d{1,2})(?!\d))?/i.exec(id)
  const [, family = '', major = '', minor] = m ?? []
  if (!family) return id
  return `${family.charAt(0).toUpperCase()}${family.slice(1).toLowerCase()} ${major}${minor ? `.${minor}` : ''}`
}

// --- text ------------------------------------------------------------------

const xml = (s: string): string =>
  s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c)

// Rough advance of system UI text, in em.
const charEm = (ch: string): number =>
  (ch.codePointAt(0) ?? 0) > 0x2e7f ? 1.05 : /[\s.,:;'|!iljtfrI()[\]/\\]/.test(ch) ? 0.34 : /[A-ZÄÖÜmw@%_]/.test(ch) ? 0.74 : 0.56
export const widthOf = (s: string, size: number): number => [...s].reduce((w, ch) => w + charEm(ch) * size, 0)

export const fit = (s: string, size: number, max: number): string => {
  if (widthOf(s, size) <= max) return s
  let out = ''
  for (const ch of s) {
    if (widthOf(`${out}${ch}…`, size) > max) break
    out += ch
  }
  return out ? `${out.trimEnd()}…` : ''
}

/** The words on lines of this width, the last one cut where there are more than `most`. */
export const wrap = (s: string, size: number, max: number, most: number): string[] => {
  const lines: string[] = []
  let line = ''
  for (const word of s.split(/[ \n\t]+/)) {
    if (line && widthOf(`${line} ${word}`, size) > max) {
      lines.push(line)
      line = word
    } else line = line ? `${line} ${word}` : word
  }
  if (line) lines.push(line)
  // A single word can be wider than the line.
  if (lines.length <= most) return lines.map(l => fit(l, size, max))
  return [...lines.slice(0, most - 1).map(l => fit(l, size, max)), fit(lines.slice(most - 1).join(' '), size, max)]
}

type TextLook = { size?: number; weight?: number; cls?: string; end?: boolean; extra?: string }
export const text = (x: number, y: number, s: string, look: TextLook = {}): string =>
  `<text class="${look.cls ?? 't'}" x="${x}" y="${y}" font-size="${look.size ?? 12.5}" font-weight="${look.weight ?? 400}"${look.end ? ' text-anchor="end"' : ''}${look.extra ?? ''}>${xml(s)}</text>`

/** How often the panel is redrawn while something runs, for what no clock says: the time left, the bars. */
export const REDRAW = 10_000
const FRAMES = REDRAW / 1000 + 4

/**
 * A clock that runs without a redraw: its next seconds lie on top of each other, each shown in its turn. The last one
 * stays until the redraw that must have come by then. `say` puts more around the clock. It runs with reduced motion too:
 * nothing moves, a number changes.
 */
export const ticking = (x: number, y: number, ms: number, look: TextLook, say: (clock: string) => string = c => c): string => {
  // `time` rounds: the first second shown is the rest of the one under way.
  const first = 1000 - ((ms + 500) % 1000)
  const shown = Array.from({ length: FRAMES }, (_, i) => i)
  const rules = shown.map(i => `.k${i}{animation:tk ${i === 0 ? first : i === FRAMES - 1 ? 9_999_000 : 1000}ms linear ${i === 0 ? 0 : first + (i - 1) * 1000}ms}`).join('')
  return `<style>.k{opacity:0}@keyframes tk{from,to{opacity:1}}${rules}</style>${shown
    .map(i => text(x, y, say(time(ms + i * 1000)), { ...look, cls: `${look.cls ?? 't'} k k${i}` }))
    .join('')}`
}

// --- frame -----------------------------------------------------------------

// `colors` names classes: `<name>` fills with the color, `<name>-l` strokes with it.
export const svg = (W: number, H: number, colors: Record<string, Pair>, body: string): string => {
  const rules = (i: 0 | 1): string =>
    Object.entries(colors)
      .map(([name, pair]) => `.${name}{fill:${pair[i]}}.${name}-l{fill:none;stroke:${pair[i]}}`)
      .join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="${FONT}" font-variant-numeric="tabular-nums">
<style>
.t{fill:#21201e}.s{fill:#62605b}.m{fill:#8b8983}.card{fill:#f5f4f1}.tr{fill:#e4e2dc}.ln{stroke:#dedcd5}.hollow{stroke:#c9c6bd}.tick{stroke:#fff}.tick-t{fill:#fff}
${rules(0)}
@media (prefers-color-scheme:dark){.t{fill:#f0efec}.s{fill:#b3b1ab}.m{fill:#8a8882}.card{fill:#2a2a28}.tr{fill:#3e3d3a}.ln{stroke:#403f3b}.hollow{stroke:#5a5853}.tick{stroke:#16301f}.tick-t{fill:#1f1e1d}${rules(1)}}
.spin{animation:sp 1s linear infinite}.pulse{animation:pu 1s ease-in-out infinite}
.d2{animation-delay:-.8s}.d3{animation-delay:-.6s}
@keyframes sp{to{transform:rotate(360deg)}}@keyframes pu{50%{opacity:.3}}
@media (prefers-reduced-motion:reduce){.spin,.pulse{animation:none}}
</style>
${body}</svg>`
}

export const check = (x: number, y: number, cls: string, k = 1, width = 1.8): string =>
  `<path class="${cls}-l" d="M${x - 4 * k} ${y + 0.2 * k}l${2.8 * k} ${2.8 * k} ${5.2 * k}-${5.8 * k}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`

const spinner = (x: number, y: number, r: number, cls: string, width: number): string => {
  const round = 2 * Math.PI * r
  return `<circle class="${cls}-l" cx="${x}" cy="${y}" r="${r}" stroke-width="${width}" opacity=".22"/>
<circle class="${cls}-l spin" cx="${x}" cy="${y}" r="${r}" stroke-width="${width}" stroke-linecap="round" stroke-dasharray="${(round * 0.28).toFixed(1)} ${round.toFixed(1)}" style="transform-origin:${x}px ${y}px"/>`
}

// --- what every card shares ------------------------------------------------

/** The room at a card's edge, the height of a bar, and where the line with the stations and the words beside it run. */
export const PAD = 14
export const BAR = 7
export const RAIL = PAD + 9
export const TEXT_X = PAD + 28

/** A card, or a piece of one: pieces laid edge to edge read as one card, so only the corners at its real ends are round. */
export const slab = (W: number, H: number, ends: { top?: boolean; bottom?: boolean; left?: boolean; right?: boolean } = {}): string => {
  const { top = false, bottom = false, left = true, right = true } = ends
  const [x, y] = [left ? 0 : -12, top ? 0 : -12]
  return `<rect class="card" x="${x}" y="${y}" width="${W - x + (right ? 0 : 12)}" height="${H - y + (bottom ? 0 : 12)}" rx="10"/>`
}

/** A piece of the line from one station to the next. */
export const rail = (from: number, to: number): string => `<path class="ln" d="M${RAIL} ${from}V${to}" stroke-width="2" fill="none"/>`

export type Mark = 'ok' | 'bad' | 'wait' | 'now' | 'to'
/** A station: behind, failed, waiting for the person, in hand or still to come. */
export const station = (mark: Mark, cy: number): string =>
  mark === 'ok'
    ? `<circle class="ok" cx="${RAIL}" cy="${cy}" r="9"/><path d="M${RAIL - 4} ${cy + 0.2}l2.800 2.800 5.200-5.800" class="tick" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`
    : mark === 'bad'
      ? `<circle class="bad" cx="${RAIL}" cy="${cy}" r="9"/><path d="M${RAIL - 3} ${cy - 3}l6 6M${RAIL + 3} ${cy - 3}l-6 6" class="tick" fill="none" stroke-width="2" stroke-linecap="round"/>`
      : mark === 'to'
        ? `<circle class="hollow" cx="${RAIL}" cy="${cy}" r="8" fill="none" stroke-width="2"/>`
        : `<circle class="${mark}-l" cx="${RAIL}" cy="${cy}" r="8" stroke-width="2"/><circle class="${mark}${mark === 'now' ? ' pulse' : ''}" cx="${RAIL}" cy="${cy}" r="4"/>`

/** How high the top of a card is, up to its bar, and how much a bar with the room under it adds. */
export const HEAD_H = 34
export const BAR_H = 14

/** Whether a few words fit between a card's name and what stands at its right end. */
export const hasRoom = (W: number, title: string, note: string, right: string): boolean =>
  2 * PAD + widthOf(title, 15) * 1.05 + 9 + widthOf(note, 12) + (right ? 12 + widthOf(right, 15) * 1.1 : 0) <= W
/** The top of a card: its name, a few words beside it where they fit, and a number at the right end. */
export const cardHead = (end: number, title: string, note: string, right: string, cls: string): string =>
  `${text(PAD, 24, title, { size: 15, weight: 600 })}${note ? text(PAD + widthOf(title, 15) * 1.05 + 9, 24, note, { size: 12, cls: 's' }) : ''}${right ? text(end, 24, right, { size: 15, weight: 700, cls, end: true }) : ''}`

export const chipWidth = (s: string, hasDot = false): number => widthOf(s, 11.5) * 1.08 + 16 + (hasDot ? 11 : 0)
/** A word on a tinted pill, its right end at `end`. */
export const chip = (end: number, y: number, s: string, cls: string, hasDot = false): string => {
  const w = chipWidth(s, hasDot)
  return `<rect class="${cls}" x="${(end - w).toFixed(1)}" y="${y}" width="${w.toFixed(1)}" height="18" rx="9" opacity=".17"/>${hasDot ? `<circle class="${cls} pulse" cx="${(end - w + 11).toFixed(1)}" cy="${y + 9}" r="3.500"/>` : ''}${text(end - (w - (hasDot ? 11 : 0)) / 2, y + 13, s, { size: 11.5, weight: 600, cls, extra: ' text-anchor="middle"' })}`
}

/** One segment for each part of a whole. */
export const segments = (W: number, y: number, parts: string[]): string => {
  const gap = parts.length > 20 ? 1 : 3
  const w = (W - 2 * PAD - gap * (parts.length - 1)) / Math.max(1, parts.length)
  return parts.map((cls, i) => `<rect class="${cls === 'now' ? 'now pulse' : cls}" x="${(PAD + i * (w + gap)).toFixed(1)}" y="${y}" width="${w.toFixed(1)}" height="${BAR}" rx="${Math.min(3.5, w / 2).toFixed(1)}"/>`).join('')
}

// --- plan limits -----------------------------------------------------------

const LIMIT_NAME: Record<string, Both> = {
  five_hour: ['5 hours', '5 Stunden'],
  seven_day: ['Week', 'Woche'],
  seven_day_opus: ['Week · Opus', 'Woche · Opus'],
  seven_day_sonnet: ['Week · Sonnet', 'Woche · Sonnet'],
  spend_limit: ['Spending', 'Ausgaben'],
}
const limitName = (kind: string): string => {
  const known = LIMIT_NAME[kind]
  return known ? tr(...known) : kind.replace(/_/g, ' ')
}

export const until = (ms: number): string => {
  const min = Math.max(1, Math.ceil(ms / 60000))
  if (min < 60) return tr(`${min} min`, `${min} Min.`)
  const h = Math.floor(min / 60)
  if (h < 24) return tr(`${h} h ${min % 60} min`, `${h} Std. ${min % 60} Min.`)
  return tr(`${Math.floor(h / 24)} d ${h % 24} h`, `${Math.floor(h / 24)} T. ${h % 24} Std.`)
}

export type LimitRow = { name: string; percent: number; level: 'low' | 'mid' | 'high'; note: string }

/** The limits as a person reads them; a window whose reset has passed is empty again. */
export const limitRows = (limits: Limit[], at: number): LimitRow[] =>
  limits.map(l => {
    const left = l.resetsAt ? Date.parse(l.resetsAt) - at : NaN
    const isOver = left <= 0
    const used = isOver ? 0 : Math.max(0, l.percentUsed)
    // 100 % only once the limit is really reached.
    const percent = used < 100 ? Math.min(99, Math.round(used)) : Math.round(used)
    return {
      name: limitName(l.kind),
      percent,
      level: percent >= 85 ? 'high' : percent >= 65 ? 'mid' : 'low',
      note: isOver ? tr('reset', 'zurückgesetzt') : Number.isFinite(left) ? tr(`resets in ${until(left)}`, `neu in ${until(left)}`) : '',
    }
  })

const HOUR = 3_600_000
// How long a window lasts, where that is known.
const windowOf = (kind: string): number | undefined => (kind === 'five_hour' ? 5 * HOUR : kind.startsWith('seven_day') ? 168 * HOUR : undefined)

export type Forecast = { text: string; short: string; level: 'low' | 'mid' }

/**
 * Whether the limits last until they start anew, at the average pace since each began. The first tenth of a window says
 * too little about it; the one that is used up first is named.
 */
export const forecastOf = (limits: Limit[], at: number): Forecast | null => {
  const known = limits.flatMap(l => {
    const whole = windowOf(l.kind)
    const left = l.resetsAt ? Date.parse(l.resetsAt) - at : NaN
    if (whole === undefined || !(left > 0) || l.percentUsed >= 100) return []
    const gone = whole - left
    return gone < whole / 10 ? [] : [{ name: limitName(l.kind), left, full: l.percentUsed > 0 ? ((100 - l.percentUsed) * gone) / l.percentUsed : Infinity }]
  })
  if (!known.length) return null
  const first = known.filter(x => x.full < x.left).sort((a, b) => a.full - b.full)[0]
  if (first) {
    const full = until(first.full)
    return {
      text: `${first.name}: ${tr(`full in ≈ ${full} at this pace`, `bei diesem Tempo voll in ≈ ${full}`)}`,
      short: `${first.name}: ${tr(`full in ≈ ${full}`, `voll in ≈ ${full}`)}`,
      level: 'mid',
    }
  }
  const lasts = known.length < limits.length ? `${known.map(x => x.name).join(', ')}: ${tr('lasts', 'reicht')}` : tr('Lasts', 'Reicht')
  return {
    text: `${lasts} ${tr('until the reset at this pace', 'bei diesem Tempo bis zum Neustart')}`,
    short: `${lasts} ${tr('until the reset', 'bis zum Neustart')}`,
    level: 'low',
  }
}

export const LIMIT_COLOR = { low: GREEN, mid: AMBER, high: RED } as const

/** Whether the plan is being used up right now: a turn or a subagent runs, and nothing waits for the person. */
export const isUsing = (s: Status, agents: Agent[]): boolean =>
  (s.phase !== 'bereit' && s.phase !== 'freigabe') || agents.some(a => a.state === 'läuft')

const LIMIT_H = 34
export const limitsHeight = (rows: LimitRow[], forecast: Forecast | null = null): number => 36 + Math.max(1, rows.length) * LIMIT_H + (forecast ? 16 : 0)

export const limitsAlt = (rows: LimitRow[], using: boolean, forecast: Forecast | null = null): string =>
  `${tr('Usage limits', 'Nutzungslimit')}${using ? tr(', in use right now', ', wird gerade verbraucht') : ''}: ${rows.map(r => `${r.name} ${percentText(r.percent)}`).join(', ') || tr('no values yet', 'noch keine Werte')}${forecast ? `. ${forecast.text}` : ''}`

/** One bar per limit, colored by how full it is; a blue chip and a dot on each bar say that the plan is being used. */
export const limitsSvg = (W: number, rows: LimitRow[], using: boolean, forecast: Forecast | null = null): string => {
  const H = limitsHeight(rows, forecast)
  const bar = W - 2 * PAD
  const body = rows
    .map((r, i) => {
      const y = 32 + i * LIMIT_H
      const value = percentText(r.percent)
      const from = PAD + widthOf(r.name, 13) * 1.05 + 8
      const w = r.percent ? Math.max(7, (bar * Math.min(100, r.percent)) / 100) : 0
      return `${text(PAD, y + 13, r.name, { size: 13, weight: 600 })}
${text(from, y + 13, fit(r.note, 12, W - PAD - from - widthOf(value, 13) - 10), { size: 12, cls: 'm' })}
${text(W - PAD, y + 13, value, { size: 13, weight: 700, cls: r.level, end: true })}
<rect class="tr" x="${PAD}" y="${y + 19}" width="${bar}" height="${BAR}" rx="3.500"/><rect class="${r.level}" x="${PAD}" y="${y + 19}" width="${w.toFixed(1)}" height="${BAR}" rx="3.500"/>
${using && w ? `<circle class="use pulse" cx="${(PAD + w - 3.5).toFixed(1)}" cy="${y + 22.5}" r="5"/>` : ''}`
    })
    .join('')
  return svg(
    W,
    H,
    { ...LIMIT_COLOR, use: PHASE_COLOR.schreibt },
    `${slab(W, H, { top: true, bottom: true })}${cardHead(W - PAD, tr('Usage limits', 'Nutzungslimit'), '', '', 't')}
${using ? chip(W - PAD, 10, tr('in use', 'wird verbraucht'), 'use', true) : text(W - PAD, 24, tr('not in use', 'kein Verbrauch'), { size: 12, cls: 'm', end: true })}
${body || text(PAD, 50, fit(tr('Comes with the next answer.', 'Kommt mit der nächsten Antwort.'), 12, bar), { size: 12, cls: 'm' })}
${forecast ? text(PAD, H - 12, fit(widthOf(forecast.text, 12) > bar * 0.95 ? forecast.short : forecast.text, 12, bar * 0.95), { size: 12, weight: 600, cls: forecast.level }) : ''}`,
  )
}

export const BAND_H = 26

/** The row above the prompt: state, what is being done, the clock. */
export const bandSvg = (W: number, s: Status, call: Call | undefined, steps: Step[], at: number, crew: string): string => {
  const label = labelOf(s.phase)
  const step = steps.length ? `${steps.filter(x => x.status === 'completed').length}/${steps.length}` : ''
  const ms = at - s.turnStartedAt
  const say = (clock: string): string => [crew, step && `Plan ${step}`, clock].filter(Boolean).join('  ·  ')
  const right = say(time(ms))
  const from = 27 + widthOf(label, 12.5) * 1.05 + 8
  const doing = call ? `${nameOf(call.tool)}${call.detail ? ` · ${call.detail}` : ''}` : ''
  const mark = s.phase === 'freigabe' ? '<circle class="a pulse" cx="13" cy="13" r="4.500"/>' : spinner(13, 13, 5.5, 'a', 2)
  return svg(
    W,
    BAND_H,
    { a: PHASE_COLOR[s.phase] },
    `<rect class="a" width="${W}" height="${BAND_H}" rx="13" opacity=".1"/>${mark}
${text(27, 17.5, label, { weight: 600, cls: 'a' })}
${text(from, 17.5, fit(doing, 12, W - from - widthOf(right, 11.5) - 24), { size: 12, cls: 's' })}
${ticking(W - 12, 17.5, ms, { size: 11.5, cls: 's', end: true }, say)}`,
  )
}
