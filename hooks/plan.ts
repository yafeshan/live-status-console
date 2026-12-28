// The project's general plan: find the file, read phases and steps from it,
// and match the session's current work to its steps by words. Pure functions.

import type { PlanPhase, PlanStep } from '../types'

const NAME_SCORE: [RegExp, number][] = [
  [/roadmap/i, 3],
  [/plan/i, 3],
  [/milestone/i, 2],
  [/todo/i, 1],
]

/** Scores a tracked file as a plan candidate by its name; 0 means not one. */
export function planNameScore(path: string): number {
  if (!/\.(md|txt)$/i.test(path) || /(^|\/)(node_modules|\.claude|vendor)\//.test(path)) return 0
  const name = path.split('/').pop() ?? path
  // `build_plan.md` is the project's plan, `plan_heating.md` the plan of one thing in it.
  const isOneTopic = /^plan[-_. ]+[a-z]/i.test(name.replace(/\.(md|txt)$/i, ''))
  for (const [re, s] of NAME_SCORE) if (re.test(name)) return isOneTopic ? s - 0.5 : s
  return 0
}

const STEP_NUM = /^(\d+)[.)]\s+(.*)$/
const STEP_BOX = /^\s*[-*+]\s+\[([ xX])\]\s+(.*)$/
const HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/
// Sections whose numbered lists are not plan steps.
const NOT_STEPS = /\b(questions?|notes?|risks?|decisions?|suggestions?|rules?|contradictions?|open issues?|faq|changelog|history|estimates?|re-estimates)\b/i
// Headings that name a phase of the plan.
const PHASE_LIKE = /\b(phase|milestone|stage|sprint|release|version|iteration|week|month|quarter)\s*\d+|^v?\d+(\.\d+)*\b/i

function stepTitle(text: string): string {
  const bold = text.match(/^\*\*(.+?)\*\*/)
  const t = bold ? bold[1] : text.split(/:\s|\.\s/)[0]
  return t.replace(/[:.]\s*$/, '').replace(/\*\*/g, '').trim().slice(0, 80)
}

function stepState(text: string, box?: string): PlanStep['state'] {
  if (box === 'x' || box === 'X' || /\bDONE\b|✔|✅|^~~|\((done|finished)\)/i.test(text) && !/\bnot done\b/i.test(text)) return 'done'
  if (/\b(replaced|dropped|cancell?ed|obsolete)\b/i.test(text)) return 'skipped'
  return 'open'
}

// Sections whose bullets and prose lists are steps too (numbered and
// checkbox items are steps anywhere outside NOT_STEPS).
const BUILD_SECTION = /\b(build( order)?|milestones?|steps|tasks|order of work|deliverables|work items)\b/i

/** Splits a prose list into items: at ';' or '. ', else at commas outside brackets when there are three or more. */
export function splitProse(line: string): string[] {
  const text = line.replace(/\*\*/g, '').trim()
  let parts = text.split(/;\s+|\.\s+(?=[A-Z])/)
  if (parts.length === 1) {
    const out: string[] = []
    let depth = 0
    let cur = ''
    for (const ch of text) {
      if (ch === '(' || ch === '[') depth++
      if (ch === ')' || ch === ']') depth = Math.max(0, depth - 1)
      if (ch === ',' && depth === 0) {
        out.push(cur)
        cur = ''
      } else cur += ch
    }
    out.push(cur)
    if (out.length >= 3) parts = out
  }
  return parts.map(p => p.trim().replace(/^(then|and)\s+/i, '').replace(/[.;]$/, '').trim()).filter(p => p.length >= 3)
}

const phaseNum = (title: string) => {
  const m = title.match(/\b(?:phase|milestone|stage|part|sprint)\s*(\d+)/i) ?? title.match(/^(\d+)\b/)
  return m ? Number(m[1]) : undefined
}

/**
 * Reads phases and steps: a step is a numbered item at the line start or a
 * checkbox item; it belongs to the outermost heading above it, except the
 * file's title (its first heading, when later headings share its level).
 * Lists under a heading such as "Questions" or "Rules" are not steps, and
 * when some headings name phases ("Phase 2", "Milestone 3", "v1.2") only
 * those are kept.
 */
export function parsePlan(text: string): PlanPhase[] {
  const lines = text.split('\n')
  const heads = lines.map(l => l.match(HEADING)).filter((m): m is RegExpMatchArray => m !== null)
  const rest = heads.slice(1)
  // The first heading is the document's title when another shares its level, or when phases stand beneath it.
  const isTitled = rest.some(h => h[1].length === heads[0][1].length) || (rest.some(h => PHASE_LIKE.test(h[2])) && heads[0] !== undefined && !PHASE_LIKE.test(heads[0][2]))
  const titleLevel = isTitled ? heads[0][1].length : 0
  let isFirst = true
  const stack: { level: number; title: string; isTitle: boolean }[] = []
  const phases: PlanPhase[] = []
  const byTitle = new Map<string, PlanPhase>()
  const phaseFor = (title: string) => {
    let p = byTitle.get(title)
    if (!p) {
      p = { title, num: phaseNum(title), steps: [] }
      byTitle.set(title, p)
      phases.push(p)
    }
    return p
  }
  // Sections (between headings) that hold numbered or checkbox items: there
  // only those are steps, not the prose or bullets around them.
  const hasItems = new Set<number>()
  let sec = 0
  for (const line of lines) {
    if (HEADING.test(line)) sec++
    else if (STEP_NUM.test(line) || STEP_BOX.test(line)) hasItems.add(sec)
  }
  sec = 0
  let inFence = false

  for (const line of lines) {
    if (/^\s*(```|~~~)/.test(line)) inFence = !inFence
    if (inFence) continue
    const h = line.match(HEADING)
    if (h) {
      sec++
      const level = h[1].length
      while (stack.length > 0 && stack[stack.length - 1].level >= level) stack.pop()
      const isTop = !stack.some(s => !s.isTitle)
      const title = h[2].replace(/\*\*/g, '')
      stack.push({ level, title, isTitle: isFirst && level === titleLevel })
      // a phase-like top heading is a phase even before (or without) steps
      if (isTop && !stack[stack.length - 1].isTitle && PHASE_LIKE.test(title)) phaseFor(title)
      isFirst = false
      continue
    }
    if (stack.some(s => !s.isTitle && NOT_STEPS.test(s.title))) continue
    const n = line.match(STEP_NUM)
    const b = n ? null : line.match(STEP_BOX)
    const inBuild = !hasItems.has(sec) && stack.length > 0 && BUILD_SECTION.test(stack[stack.length - 1].title)
    const bullet = n || b || !inBuild ? null : line.match(/^[-*+]\s+(.*)$/)
    const prose = n || b || bullet || !inBuild || line.trim() === '' || /^\s*(\||>|```|[-*+]\s|\d+[.)]\s)/.test(line) ? null : line
    if (!n && !b && !bullet && !prose) continue
    const owner = stack.find(s => !s.isTitle) ?? stack[0]
    const phase = phaseFor(owner?.title ?? 'Plan')
    const add = (body: string, num?: number, box?: string) =>
      phase.steps.push({ num: num ?? phase.steps.length + 1, title: stepTitle(body), text: body.slice(0, 300), state: stepState(body, box) })
    if (n) add(n[2], Number(n[1]))
    else if (b) add(b[2], undefined, b[1])
    else if (bullet) add(bullet[1])
    else for (const piece of splitProse(prose!)) add(piece)
  }
  const named = phases.filter(p => PHASE_LIKE.test(p.title))
  return named.length > 0 ? named : phases
}

const STOP = new Set(
  'with from that this into then than when have will what which where there their about after before under over each every only also more most some such them they these those make made step steps phase task tasks done first last part fix fixes test tests batch run runs'.split(' '),
)

const words = (s: string) => new Set(s.toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length >= 4 && !STOP.has(w)))

/** A step's address: phase index and step index in it. */
export type StepRef = { phase: number; step: number }

/**
 * The plan steps the current work points at. `texts` are the session's
 * current tasks, running agents' descriptions and the last prompt.
 * Explicit references ("P1 steps 6-7", "phase 2 step 3", "step 4") win;
 * otherwise a step matches when half the words of a text (at least two)
 * are words of the step.
 */
export function matchSteps(phases: PlanPhase[], texts: string[]): StepRef[] {
  const out = new Map<string, StepRef>()
  const add = (phase: number, step: number) => out.set(`${phase}.${step}`, { phase, step })
  const current = Math.max(0, phases.findIndex(p => p.steps.some(s => stepStatus(s) !== 'done' && s.state !== 'skipped')))

  for (const text of texts) {
    let found = false
    const pm = text.match(/\b(?:p|phase\s*)(\d+)\b/i)
    const sm = text.match(/\bsteps?\s+(\d+)(?:\s*(?:-|–|to|and|,)\s*(\d+))?/i)
    if (sm) {
      const pi = pm ? phases.findIndex(p => p.num === Number(pm[1])) : current
      const from = Number(sm[1])
      const to = sm[2] ? Number(sm[2]) : from
      if (pi >= 0) {
        phases[pi].steps.forEach((s, si) => {
          if (s.num >= from && s.num <= to) {
            add(pi, si)
            found = true
          }
        })
      }
    }
    if (found) continue
    const tw = words(text)
    if (tw.size < 2) continue
    let best: { pi: number; si: number; score: number } | undefined
    phases.forEach((p, pi) =>
      p.steps.forEach((s, si) => {
        const sw = words(s.text)
        let common = 0
        for (const w of tw) if (sw.has(w)) common++
        const score = common / Math.min(tw.size, Math.max(1, sw.size))
        if (common >= 2 && score >= 0.5 && (!best || score > best.score)) best = { pi, si, score }
      }),
    )
    if (best) add(best.pi, best.si)
  }
  return [...out.values()]
}

/** Scores a tracked file as a changelog by its name; 0 means not one. */
export function changelogNameScore(path: string): number {
  if (!/\.(md|txt)$/i.test(path) || /(^|\/)(node_modules|\.claude|vendor)\//.test(path)) return 0
  return /changelog|changes|history|release.?notes/i.test(path.split('/').pop() ?? path) ? 1 : 0
}

const DONE_WORDS = /\b(done|finished|complete|completed|merged|accepted|shipped|implemented|landed|released|built)\b/i
const NOT_DONE_WORDS = /\b(planned|in progress|next|todo|to do|waits?|waiting|postponed|started|starts|proposed)\b/i
const NEGATED = /\b(?:not|never)\s+(?:yet\s+|fully\s+|quite\s+)?(?:done|finished|completed?|merged|accepted|shipped|implemented|landed|released|built)\b/i
const STEP_REFS = /\b(?:(?:p|phase\s*)(\d+)\s+)?steps?\s+(\d+(?:\s*(?:-|–|to|and|,)\s*\d+)*)/gi

/** The step numbers of a reference: `1-3` and `1 to 3` run through, `1, 2 and 5` are those three. */
function stepNumbers(text: string): (n: number) => boolean {
  const spans = text.split(/\s*(?:and|,)\s*/).map(part => part.split(/\s*(?:-|–|to)\s*/).map(Number))
  return n => spans.some(s => n >= (s[0] ?? 0) && n <= (s[s.length - 1] ?? 0))
}

/** Where a done step was found. */
export type EvidenceOpts = {
  /** The phase a reference without one means, when the entry named none. */
  defaultPhase: number
  /** Skip entries whose heading date (YYYY-MM-DD) is before this. */
  since?: string
  /** Name matches only in headings (a changelog's entry titles) or in any line that says done (a todo list). */
  namesIn: 'headings' | 'done-lines'
}

/**
 * The plan steps a text (a changelog or a todo list) reports done.
 * By reference: a line names steps ("Phase 1 step 5", "steps 6-7", "step 7";
 * without a phase, the one named earlier in that entry, else defaultPhase);
 * a heading counts unless it says planned / in progress / next, another line
 * only when it also says done, finished, merged, accepted, built or similar.
 * By name (the second check): the heading, or a sentence of the line that
 * says done, holds at least three words and 80 % of the words of the step's
 * title (shorter titles match by number only: two common words such as
 * "engine rules" match too much). Returns the keys `phase.step` found.
 */
export function doneEvidence(phases: PlanPhase[], text: string, o: EvidenceOpts): Set<string> {
  const done = new Set<string>()
  const titles = phases.map(p => p.steps.map(s => words(s.title)))
  let entryPhase: number | undefined
  let skip = false
  // The heading that opened the entry: what stands under it belongs to it.
  let entryLevel = 0
  for (const line of text.split('\n')) {
    const h = line.match(HEADING)
    if (h) {
      const date = line.match(/\b(\d{4}-\d{2}-\d{2})\b/)?.[1]
      if (date !== undefined || entryLevel === 0 || h[1].length <= entryLevel) {
        skip = o.since !== undefined && date !== undefined && date < o.since
        entryLevel = date === undefined ? 0 : h[1].length
        entryPhase = undefined
      }
    }
    if (skip) continue
    const pm = line.match(/\b(?:p|phase\s*)(\d+)\b/i)
    if (pm) entryPhase = phases.findIndex(p => p.num === Number(pm[1]))
    if (NOT_DONE_WORDS.test(line) || NEGATED.test(line) || (!h && !DONE_WORDS.test(line))) continue
    for (const m of line.matchAll(STEP_REFS)) {
      const pi = m[1] ? phases.findIndex(p => p.num === Number(m[1])) : (entryPhase ?? o.defaultPhase)
      if (pi < 0 || pi >= phases.length) continue
      const isMeant = stepNumbers(m[2])
      phases[pi].steps.forEach((s, si) => {
        if (isMeant(s.num)) done.add(`${pi}.${si}`)
      })
    }
    if (o.namesIn === 'headings' && !h) continue
    // A name counts only in a sentence that itself says done (a heading
    // counts whole), so a line that lists what is left does not mark it.
    for (const part of h ? [line] : line.split(/[.;]\s+|\*\*/)) {
      if (!h && (!DONE_WORDS.test(part) || NOT_DONE_WORDS.test(part))) continue
      const lw = words(part)
      titles.forEach((ts, pi) =>
        ts.forEach((tw, si) => {
          let common = 0
          for (const w of tw) if (lw.has(w)) common++
          if (common >= 3 && common / tw.size >= 0.8) done.add(`${pi}.${si}`)
        }),
      )
    }
  }
  return done
}

/** A step's standing across the sources: the changelog decides, the plan file and the todo list cross-check. */
export function stepStatus(s: PlanStep): 'done' | 'unconfirmed' | 'open' | 'skipped' {
  if (s.state === 'skipped') return 'skipped'
  if (s.inChangelog) return 'done'
  if (s.state === 'done' || s.inTodo) return 'unconfirmed'
  return 'open'
}
