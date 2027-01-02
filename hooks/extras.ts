// What this edition watches beyond the panel it is forked from: the terminal's task list, model and effort of each
// loop, background commands, agents of other makers, cloud sessions, the project's plan, and what a limit costs.
// None of it asks a model anything. The tracking is taken over from the `run-progress` plugin of the same author.
import { atom, read, update } from 'claude-code'
import type { EngineInterface } from 'claude-code'

import type { Background, CloudFacts, CloudSession, Cost, ExtRun, Loop, ProjectPlan, Step } from '../types'
import { factsIn, factsInLogs, saidIn, textIn } from './cloud'
import { notePictures } from './pictures'
import { readRoadmap } from './roadmap'
import { briefTask, expandVars, logVerdict, modelLabel, parseExternal, parseProcs } from './external'
import type { ExtCall } from './external'
import { changelogNameScore, doneEvidence, parsePlan, planNameScore } from './plan'

const loops = atom({ plugin: 'live-status-console', key: 'loops' } as const, {} as Record<string, Loop>)
// Under `backgrounds`, until 0.1.11, stood commands known by a piece of their words only; those are let go.
const backgrounds = atom({ plugin: 'live-status-console', key: 'commands' } as const, [] as Background[])
const others = atom({ plugin: 'live-status-console', key: 'others' } as const, [] as ExtRun[])
const project = atom({ plugin: 'live-status-console', key: 'project' } as const, null as ProjectPlan | null)
// Looked for a plan, and there is none.
const planless = atom({ plugin: 'live-status-console', key: 'planless' } as const, false)
// The folders the session's calls went to, and how often.
const places = atom({ plugin: 'live-status-console', key: 'places' } as const, {} as Record<string, number>)
const clouds = atom({ plugin: 'live-status-console', key: 'clouds' } as const, [] as CloudSession[])
const cost = atom({ plugin: 'live-status-console', key: 'cost' } as const, null as Cost | null)
// How long turns, runs of other makers and background commands took, by kind; kept across sessions in the store.
const lengths = atom({ plugin: 'live-status-console', key: 'lengths' } as const, {} as Record<string, number[]>)

/** All of it, for a drawing: read here, so that the drawing follows each. */
export async function watched($: EngineInterface) {
  return {
    loops: await read($, loops),
    backgrounds: await read($, backgrounds),
    others: await read($, others),
    project: await read($, project),
    planless: await read($, planless),
    clouds: await read($, clouds),
    cost: await read($, cost),
    lengths: await read($, lengths),
  }
}

export const POLL_MS = 3000
// In polls: the plan file is looked for every five minutes, the cloud sessions are listed every minute.
const FIND_PLAN = 100
const LIST_CLOUDS = 20
const KEEP_MS = 10 * 60_000
const KEEP_RUNS = 20
// Without an answer for this long the list of cloud sessions says nothing any more.
const CLOUDS_LAST = 5 * 60_000
// Larger than this no plan or changelog is read.
const LARGEST = 2_000_000

let cwd: string | undefined
let home: string | undefined
let costFile = ''
let isMetering = false
// Where meter/running.py writes.
async function meterLine($: EngineInterface): Promise<string> {
  const own = await $.env.get('USAGE_METER_DIR').catch(() => undefined)
  const config = await $.env.get('CLAUDE_CONFIG_DIR').catch(() => undefined)
  return `${own || `${config || '~/.claude'}/live-status-console/meter`}/line.txt`
}
let polls = 0
let isPolling = false
let polledAt = 0
// Whether the last look was a moment ago: after a pause an end is noticed late.
const isWatched = (at: number): boolean => at - polledAt < 5 * POLL_MS
// The calls of this load that are not through yet: a reload forgets them, and then their runs are followed by `ps`.
const inHand = new Map<string, ExtRun>()

// A key for each kind and each session: sessions that write at the same moment do not undo one another.
const LENGTH = 'length:'
const MOST_KINDS = 80
const CLOUD = 'cloud:'
const FORGET_CLOUDS = 14 * 86_400_000

type Kept = { at: number; ms: number[] }
/** A short name for a text that does not tell the text. */
const digest = (text: string): string => {
  let [a, b] = [0xdeadbeef, 0x41c6ce57]
  for (let i = 0; i < text.length; i++) {
    a = Math.imul(a ^ text.charCodeAt(i), 2654435761)
    b = Math.imul(b ^ text.charCodeAt(i), 1597334677)
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909)
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909)
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36)
}
/** What a command is remembered under: never its words, which may hold a password. Numbers differ from run to run. */
export const kindOf = (command: string): string => `run:${digest(command.replace(/\d+/g, '#').slice(0, 200))}`

/** What cloud sessions are remembered under: those numbered in one row are of one kind. */
export const kindOfCloud = (name: string): string => `cloud:${name.replace(/\d+/g, '#')}`

export async function learnLength($: EngineInterface, kind: string, ms: number): Promise<void> {
  const before = ((await $.store.get(LENGTH + kind)) as Kept | undefined)?.ms ?? []
  const next = [...before, ms].slice(-20)
  await $.store.set(LENGTH + kind, { at: await $.clock.now(), ms: next })
  await update($, lengths, all => ({ ...all, [kind]: next }))
}

async function recallLengths($: EngineInterface): Promise<void> {
  const kept: [string, Kept][] = []
  for (const key of await $.store.keys()) {
    // Until 0.1.10 commands were kept in plain words, all in one value.
    if (key === 'lengths' || key === 'plans') await $.store.delete(key)
    else if (key.startsWith(LENGTH)) {
      const value = (await $.store.get(key)) as Kept | undefined
      if (Array.isArray(value?.ms)) kept.push([key, value])
    }
  }
  kept.sort((a, b) => b[1].at - a[1].at)
  for (const [key] of kept.slice(MOST_KINDS)) await $.store.delete(key)
  await update($, lengths, all => ({ ...all, ...Object.fromEntries(kept.slice(0, MOST_KINDS).map(([key, x]) => [key.slice(LENGTH.length), x.ms])) }))
}

export async function startExtras($: EngineInterface, folder: string, usageCostFile: string, hasMeter: boolean): Promise<void> {
  await recallLengths($)
  // Another meter's figures take the place of the built-in one.
  isMetering = hasMeter && !usageCostFile.trim()
  // The first measurement can come before this.
  if (isMetering) void $.session.usage().then(u => feedMeter($, u.rateLimits)).catch(() => undefined)
  cwd = folder
  home = await $.env.get('HOME').catch(() => undefined)
  const pin = (await $.store.get(PIN + (await $.session.id().catch(() => '')))) as { path?: string } | undefined
  chosen = pin?.path ?? ''
  costFile = usageCostFile.trim() || (hasMeter ? await meterLine($) : '')
  if (!costFile) await update($, cost, () => null)
}

/** A path from the root on, without `.` and `..`. */
export const tidy = (p: string): string => {
  const parts: string[] = []
  for (const part of p.split('/')) {
    if (part === '..') parts.pop()
    else if (part && part !== '.') parts.push(part)
  }
  return `/${parts.join('/')}`
}
const absolute = (p: string, dir: string | undefined): string =>
  tidy(home && (p === '~' || p.startsWith('~/')) ? home + p.slice(1) : p.startsWith('/') ? p : `${dir ?? ''}/${p}`)

// The beginning or the end of a file, however large it is.
async function pieceOf($: EngineInterface, end: 'head' | 'tail', bytes: number, path: string): Promise<string | undefined> {
  return $.process.run([end, '-c', String(bytes), '--', path], { timeoutMs: 5000 }).then(r => (r.exitCode === 0 ? r.stdout : undefined), () => undefined)
}

// --- the terminal's task list -------------------------------------------------

/** The plan after one of the terminal's task tools; the same list where the call changes nothing. */
export const tasksAfter = (prev: Step[], tool: string, input: Record<string, unknown>, result: Record<string, unknown> | undefined): Step[] => {
  if (!result) return prev
  if (tool === 'TaskCreate') {
    const id = (result.task as { id?: string } | undefined)?.id
    return id && typeof input.subject === 'string' ? [...prev, { content: input.subject, status: 'pending', taskId: id }] : prev
  }
  if (tool !== 'TaskUpdate' || result.success === false || !prev.some(x => x.taskId === input.taskId)) return prev
  if (input.status === 'deleted') return prev.filter(x => x.taskId !== input.taskId)
  return prev.map(x =>
    x.taskId !== input.taskId
      ? x
      : {
          ...x,
          content: typeof input.subject === 'string' ? input.subject : x.content,
          status: input.status === 'pending' || input.status === 'in_progress' || input.status === 'completed' ? input.status : x.status,
        },
  )
}

// --- model and effort -----------------------------------------------------------

export async function hearLoop($: EngineInterface, id: string, model: string, effort: unknown): Promise<void> {
  const loop: Loop = { model, ...(effort !== undefined && { effort: String(effort) }) }
  await update($, loops, all => (all[id]?.model === loop.model && all[id]?.effort === loop.effort ? all : { ...all, [id]: loop }))
}

// --- commands in the background, and agents of other makers -----------------------

/** Whether `ps` shows the command itself, not one that merely begins or ends like it: `sleep 10` is not `sleep 1000`. */
export const isShown = (ps: string, match: string): boolean => {
  const isWord = (c: string | undefined): boolean => c !== undefined && /[\w.-]/.test(c)
  for (let i = ps.indexOf(match); i >= 0; i = ps.indexOf(match, i + 1))
    if (!(isWord(match[0]) && isWord(ps[i - 1])) && !(isWord(match.at(-1)) && isWord(ps[i + match.length]))) return true
  return false
}
// Quotes are written differently inside eval '...', and `ps` shows line ends, tabs and foreign letters in its own way.
const plainWords = (text: string): string => text.replace(/[^\x21-\x7e]|['"?]/g, ' ').replace(/ +/g, ' ').trim()
const LONGEST_MATCH = 2000
/** All the words of a command, to be found in what `ps` shows: a piece of it, such as its folder, may stand in others too. */
export const psMatch = (command: string): string => plainWords(command).slice(0, LONGEST_MATCH)

/** The commands that are over. The same one started again looks the same in `ps`: as many of the newest are at work as it shows. */
export const endedIn = (commands: Background[], ps: string): Set<string> => {
  const lines = ps.split('\n').map(l => ({ words: plainWords(l), isShell: l.includes("eval '") }))
  const over = new Set<string>()
  for (const match of new Set(commands.map(b => b.match))) {
    const hits = lines.filter(l => (match.length >= LONGEST_MATCH ? l.words.includes(match) : isShown(l.words, match)))
    // Claude Code's shell and the command in it are one.
    const shells = hits.filter(l => l.isShell).length
    const same = commands.filter(b => b.match === match).sort((x, y) => y.since - x.since)
    for (const b of same.slice(shells || hits.length)) over.add(b.id)
  }
  return over
}

const folderName = (p: string): string => p.replace(/\/+$/, '').split('/').pop() || p

const withRun = (list: ExtRun[], run: ExtRun): ExtRun[] => {
  const ended = list.filter(r => r.endedAt !== undefined)
  const old = new Set(ended.slice(0, Math.max(0, ended.length - KEEP_RUNS)).map(r => r.id))
  return [...list.filter(r => r.id !== run.id && !old.has(r.id)), run]
}

async function endRuns($: EngineInterface, ended: ExtRun[], at: number, hasFailed = false): Promise<void> {
  const verdicts = new Map<string, NonNullable<ExtRun['verdict']>>()
  for (const r of ended) verdicts.set(r.id, hasFailed ? 'fail' : logVerdict(r.kind, await pieceOf($, 'tail', 200_000, r.log)))
  await update($, others, list => list.map(r => (verdicts.has(r.id) && r.endedAt === undefined ? { ...r, endedAt: at, verdict: verdicts.get(r.id)! } : r)))
  // Only what was seen to end tells how long it took.
  for (const r of ended) if (verdicts.get(r.id) === 'ok' && isWatched(at)) await learnLength($, `agent:${r.what}`, at - r.since)
}

/** Before a Bash call: whether it is to start an agent of another maker. Nothing is read or shown until it may run. */
export function beforeCall(id: string, owner: string, input: Record<string, unknown>, at: number): void {
  const call = input.tool === 'Bash' && typeof input.command === 'string' ? parseExternal(input.command) : undefined
  if (!call) return
  const dir = call.cd ? absolute(call.cd, cwd) : cwd
  const x = (p: string): string => expandVars(p, dir, home)
  inHand.set(id, {
    id, owner, kind: call.kind, what: modelLabel(call), task: folderName(x(call.workdir)), brief: absolute(x(call.brief), dir),
    log: absolute(x(call.log), dir), match: x(call.log), bg: input.run_in_background === true, since: at,
  })
}

/** The call was allowed: now its brief may be read, and its row shows. */
export async function onRun($: EngineInterface, id: string, at: number): Promise<void> {
  const run = inHand.get(id)
  if (!run) return
  const task = briefTask((await pieceOf($, 'head', 20_000, run.brief)) ?? '', run.task)
  if (inHand.has(id)) await update($, others, list => withRun(list, { ...run, task, since: at }))
}

export async function afterCall($: EngineInterface, id: string, owner: string, input: Record<string, unknown>, result: Record<string, unknown> | undefined, since: number, hasFailed = false): Promise<void> {
  const task = typeof result?.backgroundTaskId === 'string' ? result.backgroundTaskId : undefined
  const at = await $.clock.now()
  if (result && cwd) void notePictures($, input, input.tool === 'Bash' ? textIn(result) : '', cwd, home, since).catch(() => undefined)
  if (result) await notePlace($, input)
  const run = inHand.get(id)
  inHand.delete(id)
  if (run) {
    // Sent to the background, by the call itself or on the way, it is followed by `ps`. Never allowed, it has no row.
    if (task) await update($, others, list => list.map(r => (r.id === id ? { ...r, bg: true } : r)))
    else await endRuns($, (await read($, others)).filter(r => r.id === id), at, hasFailed)
  } else if (task && input.tool === 'Bash' && typeof input.command === 'string') {
    const match = psMatch(input.command)
    if (!match) return
    const label = typeof input.description === 'string' && input.description ? input.description : match
    const command: Background = { id: task, owner, label, match, since: at }
    await update($, backgrounds, list => [...list.filter(b => b.endedAt === undefined || at - b.endedAt < KEEP_MS), command])
  }
}

/** Whether something runs whose time is shown. */
export async function isWatching($: EngineInterface): Promise<boolean> {
  return (await read($, backgrounds)).some(b => b.endedAt === undefined) || (await read($, others)).some(r => r.endedAt === undefined) || (await read($, clouds)).some(c => c.state === 'running')
}

// One line a process: `pid TAB cwd TAB argv TAB session`, the session being the one of Claude Code that started it; the NULs between the arguments turned into U+001F.
const SCAN = `for p in $(pgrep -U "$(id -u)" -f '(gemini|codex)_agent[.]sh'); do printf '%s\\t%s\\t' "$p" "$(readlink /proc/$p/cwd)"; tr '\\0' '\\037' < /proc/$p/cmdline; printf '\\t%s\\n' "$(tr '\\0' '\\n' < /proc/$p/environ 2>/dev/null | sed -n 's/^CLAUDE_CODE_SESSION_ID=//p' | head -n 1)"; done`

/**
 * A run found by its process, among those that are listed. One whose command names its log by a variable the panel
 * cannot read is the same run: it takes over what the process says, and is not listed a second time.
 */
export const joinRun = (list: ExtRun[], found: ExtRun): ExtRun[] => {
  const base = (p: string): string => p.split('/').pop() ?? p
  const isSame = (r: ExtRun): boolean => r.endedAt === undefined && r.kind === found.kind && (r.log === found.log || (r.log.includes('$') && (base(r.log) === base(found.log) || base(r.log).includes('$'))))
  const twin = list.find(isSame)
  if (!twin) return withRun(list, found)
  return list.map(r => (r === twin ? { ...r, what: found.what, task: found.task, brief: found.brief, log: found.log, match: found.match } : r))
}

// Runs that a script or an agent started: found by their processes. One of another session is not shown; one that
// does not say whose it is counts where it works in this session's folder.
async function findRuns($: EngineInterface, at: number): Promise<void> {
  if (!cwd) return
  const { stdout } = await $.process.run(['sh', '-c', SCAN], { timeoutMs: 5000 })
  const known = new Set((await read($, others)).filter(r => r.endedAt === undefined).map(r => r.log))
  const root = cwd.replace(/\/+$/, '')
  const own = await $.session.id().catch(() => '')
  const found: ExtRun[] = []
  for (const { pid, cwd: dir, call, session } of parseProcs(stdout)) {
    const log = absolute(call.log, dir)
    const folder = absolute(call.workdir, dir).replace(/\/+$/, '')
    if (known.has(log) || !(session ? session === own : folder === root || folder.startsWith(`${root}/`))) continue
    known.add(log)
    const brief = absolute(call.brief, dir)
    const task = briefTask((await pieceOf($, 'head', 20_000, brief)) ?? '', folderName(folder))
    found.push({ id: `ps:${pid}:${at}`, owner: 'main', kind: call.kind, what: modelLabel(call), task, brief, log, match: call.log, bg: true, since: at })
  }
  if (found.length) await update($, others, list => found.reduce(joinRun, list))
}

async function watchProcesses($: EngineInterface, at: number): Promise<void> {
  // Who is asked about comes first: what starts while `ps` runs is not in its answer.
  const commands = (await read($, backgrounds)).filter(b => b.endedAt === undefined)
  const running = (await read($, others)).filter(r => r.endedAt === undefined && !inHand.has(r.id))
  const ps = (await $.process.run(['ps', '-eo', 'args=', '-ww'], { timeoutMs: 5000 })).stdout
  if (!ps) return
  const gone = endedIn(commands, ps)
  if (gone.size) await update($, backgrounds, list => list.map(b => (gone.has(b.id) ? { ...b, endedAt: at } : b)))
  if (isWatched(at)) for (const b of commands) if (gone.has(b.id)) await learnLength($, kindOf(b.match), at - b.since)
  const lines = ps.split('\n')
  const ended = running.filter(r => !lines.some(l => l.includes(`${r.kind}_agent.sh`) && l.includes(r.match)))
  if (ended.length) await endRuns($, ended, at)
  const known = (await read($, others)).filter(r => r.endedAt === undefined)
  if (lines.some(l => /(^|[ /])(gemini|codex)_agent\.sh \S/.test(l) && !known.some(r => l.includes(r.match)))) await findRuns($, at)
}

// --- cloud sessions -----------------------------------------------------------------

/** The person's cloud sessions, from what the `ListAgents` tool answers: `name [ref]  ·  cloud  ·  running`. */
export const cloudsIn = (listing: string): { id: string; name: string; state: string }[] =>
  listing.split('\n').flatMap(line => {
    const m = /^\s*(.+?) \[(\w+)\]\s+·\s+cloud\s+·\s+([^·]+?)\s*(?:·.*)?$/.exec(line)
    return m ? [{ name: m[1]!, id: m[2]!, state: m[3]! }] : []
  })

/** Set while the panel itself asks for the list: that call is nobody's work. */
let isListing = false

/** Any session that lists, opens or looks up cloud sessions tells the panels of all sessions on this computer who they are. */
export async function noteClouds($: EngineInterface, tool: string, result: unknown, input: Record<string, unknown> = {}): Promise<void> {
  // One written to that is not shown here yet: this session goes on with another's work, so the logs are read again.
  if (tool === 'SendMessage') {
    const to = String(input.to ?? '').replace(/ \[\w+\]$/, '')
    const name = [...logged.values()].find(f => f.id === to)?.name ?? to
    if (logged.has(name) && !(await read($, clouds)).some(c => c.name === name)) looked.clear()
    return
  }
  if (!/^mcp__claude-code-remote__(list_sessions|get_session|create_session)$/.test(tool)) return
  for (const facts of factsIn(textIn(result))) {
    const old = (await $.store.get(CLOUD + facts.name)) as CloudFacts | undefined
    // Of two with one name the later one counts.
    if (!old || old.id === facts.id || facts.made > old.made) await $.store.set(CLOUD + facts.name, old?.id === facts.id ? { ...old, ...facts } : facts)
  }
}

/** With the person's next message the runs that are over have been seen. */
export async function forgetRuns($: EngineInterface): Promise<void> {
  await update($, others, list => list.filter(r => r.endedAt === undefined))
}

export async function forgetClouds($: EngineInterface): Promise<void> {
  const at = await $.clock.now()
  for (const key of await $.store.keys())
    if (key.startsWith(CLOUD) && at - (((await $.store.get(key)) as CloudFacts | undefined)?.made ?? 0) > FORGET_CLOUDS) await $.store.delete(key)
}

const EVENTS = 'mcp__claude-code-remote__list_events'
const MOST_HEARD = 8
let deafness = 0

const MOST_LOOKS = 3
const looked = new Map<string, number>()
const logged = new Map<string, CloudFacts>()

// Reads the logs where a session is new, and twice more: whom it works for may be told a moment after it was started.
async function lookUpClouds($: EngineInterface, ids: string[]): Promise<void> {
  const unknown = ids.filter(n => (looked.get(n) ?? 0) < MOST_LOOKS)
  if (!unknown.length) return
  for (const n of unknown) looked.set(n, (looked.get(n) ?? 0) + 1)
  const { CLAUDE_PLUGIN_ROOT: root } = await $.process.hookEnv()
  if (!root) return
  const ran = await $.process.run(['sh', `${root}/hooks/clouds.sh`], { timeoutMs: 60_000 })
  const { facts, lengths: past } = factsInLogs(ran.stdout)
  logged.clear()
  // The oldest come first, so of two with one name the later one counts.
  for (const f of facts) logged.set(f.name, f)
  const byKind: Record<string, number[]> = {}
  for (const { name, ms } of past) (byKind[kindOfCloud(name)] ??= []).push(ms)
  for (const kind of Object.keys(byKind)) byKind[kind] = byKind[kind]!.slice(-20)
  if (past.length) await update($, lengths, all => ({ ...all, ...byKind }))
}

// The sessions open on this computer. Whoever's starter is closed is shown everywhere.
async function openSessions($: EngineInterface): Promise<string> {
  return (await $.process.run(['sh', '-c', 'cat "${CLAUDE_CONFIG_DIR:-$HOME/.claude}"/sessions/*.json 2>/dev/null'], { timeoutMs: 5000 })).stdout
}

// What each says it is doing, from its own latest words. Where this session has no such tool, what is remembered stands.
async function hearClouds($: EngineInterface): Promise<void> {
  for (const c of (await read($, clouds)).slice(0, MOST_HEARD)) {
    if (!c.facts || deafness >= 3 || (c.state !== 'running' && heard.has(c.id))) continue
    const ran = (await $.tool.call({ tool: EVENTS, session_id: c.facts.id, limit: 40 } as never)) as { isError?: boolean; deny?: unknown; result?: unknown }
    const isHeard = !ran.isError && ran.deny === undefined
    deafness = isHeard ? 0 : deafness + 1
    const doing = isHeard ? saidIn(textIn(ran.result)) : ''
    if (c.state !== 'running') heard.add(c.id)
    else heard.delete(c.id)
    if (doing) await update($, clouds, list => list.map(x => (x.id === c.id && x.facts ? { ...x, facts: { ...x.facts, doing } } : x)))
  }
}
// Those at rest whose last words are known.
const heard = new Set<string>()

let askedAt = 0
let heardAt = 0

// Not waited for: an answer that never comes must not hold up the rest.
async function listClouds($: EngineInterface, at: number): Promise<void> {
  // After a reload the rows of before get their five minutes too.
  if (!heardAt) heardAt = at
  if (at - heardAt > CLOUDS_LAST) await update($, clouds, list => (list.length ? [] : list))
  if (isListing && at - askedAt < CLOUDS_LAST) return
  isListing = true
  askedAt = at
  try {
    const ran = (await $.tool.call({ tool: 'ListAgents' } as never)) as { isError?: boolean; deny?: unknown; result?: { listing?: unknown } }
    const listing = ran.result?.listing
    // An answer that came after a newer question says nothing.
    if (askedAt !== at) return
    // Without an answer the last list stands.
    if (ran.isError || ran.deny !== undefined || typeof listing !== 'string') return
    heardAt = at
    const listed = cloudsIn(listing)
    await lookUpClouds($, listed.map(c => c.id)).catch(() => undefined)
    const own = await $.session.id().catch(() => '')
    const open = await openSessions($).catch(() => '')
    const known = new Map<string, CloudFacts>()
    for (const c of listed) {
      const facts = { ...logged.get(c.name), ...((await $.store.get(CLOUD + c.name)) as CloudFacts | undefined) }
      const owner = logged.get(c.name)?.owner
      if (facts.id) known.set(c.name, { ...(facts as CloudFacts), owner: owner ?? '' })
    }
    const isMine = (name: string): boolean => {
      const owners = known.get(name)?.owner?.split(' ').filter(Boolean) ?? []
      return owners.includes(own) || !owners.some(x => open.includes(x))
    }
    if (askedAt !== at) return
    await update($, clouds, prev =>
      listed.filter(c => isMine(c.name)).map(c => {
        const old = prev.find(x => x.id === c.id)
        const facts = known.get(c.name)
        const doing = old?.facts?.doing ?? facts?.doing
        return { ...c, since: old ? (old.state === c.state ? old.since : at) : (facts?.made || at), ...(facts && { facts: { ...facts, ...(doing && { doing }) } }) }
      }),
    )
    await hearClouds($)
  } finally {
    if (askedAt === at) isListing = false
  }
}

// --- the project's plan ---------------------------------------------------------------

// The project a session was told to show, by the session's id.
const PIN = 'plan:'
const FORGET_PINS = 60 * 86_400_000
let chosen = ''
let mustFind = false
let rounds = 0

/** Shows the plan of another folder, or of a file, in this session; with nothing named the panel chooses again. What it shows then, or nothing. */
export async function choosePlan($: EngineInterface, said: string): Promise<string> {
  const named = said.trim().replace(/^(["'])(.*)\1$/, '$2')
  chosen = named ? absolute(named, cwd) : ''
  const own = await $.session.id()
  const at = await $.clock.now()
  if (chosen) await $.store.set(PIN + own, { at, path: chosen })
  else await $.store.delete(PIN + own)
  for (const key of await $.store.keys())
    if (key.startsWith(PIN) && at - (((await $.store.get(key)) as { at?: number } | undefined)?.at ?? 0) > FORGET_PINS) await $.store.delete(key)
  mustFind = true
  await readPlan($)
  return found ? `${found.top}/${found.road || found.plan}` : ''
}

/** The road map of the project shown; before it was looked for, the usual places. */
export const roadFiles = (): string[] => (found?.road ? [`${found.top}/${found.road}`] : found && chosen ? [''] : [])

/** The folder a call goes to, if it says so. */
export const placeOf = (input: Record<string, unknown>, dir: string, home: string | undefined): string | undefined => {
  const path = input.file_path ?? input.notebook_path
  if (typeof path === 'string' && path.startsWith('/')) return path.replace(/\/[^/]*$/, '') || '/'
  const cd = typeof input.command === 'string' ? /^\s*cd\s+(?:"([^"]+)"|'([^']+)'|([^\s;&|]+))/.exec(input.command) : null
  const to = cd && expandVars((cd[1] ?? cd[2] ?? cd[3])!, dir, home)
  return !to || to.includes('$') ? undefined : to.startsWith('~/') && home ? home + to.slice(1) : to.startsWith('/') ? to : `${dir}/${to}`
}

export async function notePlace($: EngineInterface, input: Record<string, unknown>): Promise<void> {
  const place = cwd && placeOf(input, cwd, home)
  if (!place) return
  if (!found && (await read($, places))[place] === undefined) mustFind = true
  await update($, places, all => Object.fromEntries(Object.entries({ ...all, [place]: (all[place] ?? 0) + 1 }).sort((a, b) => b[1] - a[1]).slice(0, 40)))
}

type Found = { top: string; plan: string; road: string; changelogs: string[]; todo?: string; since?: string }
let found: Found | undefined

async function findPlan($: EngineInterface): Promise<Found | undefined> {
  if (chosen) return planIn($, chosen)
  if (!cwd) return undefined
  const own = await planIn($, cwd)
  if (own || (await topOf($, cwd))) return own
  // Started outside of any project: the one it works in most.
  const often = new Map<string, number>()
  for (const [place, count] of Object.entries(await read($, places))) {
    const top = await topOf($, place)
    if (top) often.set(top, (often.get(top) ?? 0) + count)
  }
  for (const [top] of [...often].sort((a, b) => b[1] - a[1]).slice(0, 5)) {
    const other = await planIn($, top)
    if (other) return other
  }
  return undefined
}

// Whether a file is there and lies in the project, also where a link leads to it: what a project names is read unasked.
async function isOwn($: EngineInterface, top: string, file: string): Promise<boolean> {
  const real = (p: string): Promise<string> => $.process.run(['realpath', '--', p], { timeoutMs: 5000 }).then(ran => (ran.exitCode === 0 ? ran.stdout.replace(/\n$/, '') : ''), () => '')
  const [root, path] = [await real(top), await real(`${top}/${file}`)]
  return root !== '' && path.startsWith(`${root}/`)
}

async function topOf($: EngineInterface, place: string): Promise<string> {
  return $.process.run(['git', '-C', place, 'rev-parse', '--show-toplevel'], { timeoutMs: 10_000 }).then(ran => ran.stdout.trim(), () => '')
}

// `place` is a folder in the project, or the plan itself.
async function planIn($: EngineInterface, place: string): Promise<Found | undefined> {
  const git = async (args: string[], dir: string): Promise<string> => (await $.process.run(['git', ...args], { cwd: dir, timeoutMs: 10_000 })).stdout
  const isFile = /\.(md|markdown|txt|json)$/i.test(place)
  if (isFile && !(await $.fs.stat(place).then(() => true, () => false))) return undefined
  const folder = isFile ? place.replace(/\/[^/]*$/, '') : place
  const top = await topOf($, folder)
  const isRoad = /\.json$/i.test(place)
  if (!top) return isFile ? { top: folder, plan: isRoad ? '' : folderName(place), road: isRoad ? folderName(place) : '', changelogs: [] } : undefined
  // A road map counts also before it is committed; of several the one nearest to the top.
  const roads = (await git(['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', '*roadmap.json', '*Roadmap.json', '*fahrplan.json'], top)).split('\0').filter(Boolean)
  const depth = (p: string): number => p.split('/').length
  let road = isRoad ? place.slice(top.length + 1) : ''
  if (!isRoad)
    for (const file of roads.filter(f => /^(roadmap|fahrplan)\.json$/i.test(folderName(f))).sort((a, b) => depth(a) - depth(b) || a.length - b.length).slice(0, 20))
      if (await isOwn($, top, file)) {
        road = file
        break
      }
  const files = (await git(['ls-files', '-z'], top)).split('\0').filter(Boolean)
  const largest = async (list: string[]): Promise<string | undefined> => {
    let pick: { file: string; size: number } | undefined
    for (const file of list) {
      // Tracked, but not there: deleted, or left out of a sparse checkout.
      const size = await $.fs.stat(`${top}/${file}`).then(s => s.size, () => -1)
      if (size >= 0 && size <= LARGEST && (!pick || size > pick.size) && (await isOwn($, top, file))) pick = { file, size }
    }
    return pick?.file
  }
  let plan = isFile && !isRoad && place.startsWith(`${top}/`) ? place.slice(top.length + 1) : ''
  if (!plan) plan = await $.fs.read(`${top}/.claude/progress-plan`).then(t => String(t).split('\n')[0]!.trim(), () => '')
  // The file named there is one of the repository's own.
  if (plan && !(isFile && !isRoad) && !(await isOwn($, top, plan))) plan = ''
  if (!plan) {
    const best = files.reduce((most, f) => Math.max(most, planNameScore(f)), 0)
    plan = (best > 0 && (await largest(files.filter(f => planNameScore(f) === best)))) || ''
  }
  if (!plan) return road ? { top, plan, road, changelogs: [] } : undefined
  const todo = await largest(files.filter(f => f !== plan && planNameScore(f) > 0 && /todo/i.test(folderName(f))))
  const since = (await git(['log', '--format=%as', '--reverse', '--', plan], top)).split('\n')[0]!.trim()
  const changelogs: string[] = []
  for (const f of files.filter(x => changelogNameScore(x) > 0).slice(0, 40)) if (await isOwn($, top, f)) changelogs.push(f)
  return { top, plan, road, changelogs, ...(todo && { todo }), ...(/^\d{4}-\d{2}-\d{2}$/.test(since) && { since }) }
}

async function readPlan($: EngineInterface): Promise<void> {
  if (rounds++ % FIND_PLAN === 0 || mustFind) {
    mustFind = false
    found = await findPlan($).catch(() => undefined)
    await update($, planless, () => !found)
    await readRoadmap($, roadFiles())
  }
  const had = await read($, project)
  if (!found?.plan) {
    if (had) await update($, project, () => null)
    return
  }
  const { top, plan, changelogs, todo, since } = found
  const stamps: string[] = []
  for (const p of [plan, ...changelogs, ...(todo ? [todo] : [])]) stamps.push(`${p}@${await $.fs.stat(`${top}/${p}`).then(s => s.mtimeMs, () => 0)}`)
  const stamp = stamps.join('|')
  if (had?.stamp === stamp && had.folder === top) return
  const textOf = async (p: string): Promise<string> => {
    const size = await $.fs.stat(`${top}/${p}`).then(s => s.size, () => -1)
    return size < 0 || size > LARGEST ? '' : $.fs.read(`${top}/${p}`).then(String, () => '')
  }
  const text = await textOf(plan)
  if (!text) {
    // Gone since it was found, or empty: looked for anew in half a minute.
    found = undefined
    rounds = FIND_PLAN - 10
    await update($, planless, () => true)
    await update($, project, () => null)
    return
  }
  const phases = parsePlan(text)
  const defaultPhase = Math.max(0, phases.findIndex(p => p.steps.some(s => s.state === 'open')))
  const mark = (keys: Set<string>, field: 'inChangelog' | 'inTodo'): void => {
    for (const key of keys) {
      const [phase = 0, step = 0] = key.split('.').map(Number)
      const steps = phases[phase]?.steps
      if (steps?.[step]) steps[step] = { ...steps[step], [field]: true }
    }
  }
  // The changelog decides what is done; the to-do list only cross-checks.
  for (const c of changelogs) mark(doneEvidence(phases, await textOf(c), { defaultPhase, namesIn: 'headings', ...(since && { since }) }), 'inChangelog')
  if (todo) mark(doneEvidence(phases, await textOf(todo), { defaultPhase, namesIn: 'done-lines' }), 'inTodo')
  await update($, project, () => ({ folder: top, file: plan, changelogs, stamp, phases, ...(todo && { todo }) }))
}

// --- what a limit costs ------------------------------------------------------------------

/** The line a usage meter writes: `10% 5h $40.00 | 1% week $25.00`; either part may be missing. */
export const costIn = (line: string): Omit<Cost, 'at'> | null => {
  const five = /(?<![\d.])10\s*%\s*5h\s*\$\s*(\d+(?:\.\d+)?)/i.exec(line)?.[1]
  const week = /(?<![\d.])1\s*%\s*week\s*\$\s*(\d+(?:\.\d+)?)/i.exec(line)?.[1]
  return five || week ? { ...(five && { fiveHour: Number(five) }), ...(week && { week: Number(week) }) } : null
}

/** What the meter is told: percentage and reset of the 5-hour limit and of the week, `-` for one the plan does not have. */
export const meterArgs = (limits: { kind: string; percentUsed: number; resetsAt?: string }[]): string[] =>
  ['five_hour', 'seven_day'].flatMap(kind => {
    const l = limits.find(x => x.kind === kind)
    const resets = l?.resetsAt ? Date.parse(l.resetsAt) : NaN
    return l && Number.isFinite(resets) ? [String(Math.floor(l.percentUsed)), String(Math.round(resets / 1000))] : ['-', '-']
  })

/** Hands the official percentages to the meter, which reckons a row whenever a step is passed. */
export async function feedMeter($: EngineInterface, limits: { kind: string; percentUsed: number; resetsAt?: string }[]): Promise<void> {
  if (!isMetering) return
  const numbers = meterArgs(limits)
  const { CLAUDE_PLUGIN_ROOT: root } = await $.process.hookEnv()
  if (numbers.every(n => n === '-') || !root) return
  const ran = await $.process.run(['python3', `${root}/meter/usage_meter.py`, 'feed', ...numbers], { timeoutMs: 120_000 })
  if (ran.exitCode !== 0) $.ui.log(`Meter: ${ran.stderr.slice(-300)}`, { to: 'debug' })
}

let costPath = ''
async function readCost($: EngineInterface): Promise<void> {
  if (!costFile) return
  const path = absolute(costFile, cwd)
  const at = await $.fs.stat(path).then(s => s.mtimeMs, () => undefined)
  const had = await read($, cost)
  if (at === had?.at && path === costPath) return
  costPath = path
  const next = at === undefined ? null : costIn(String(await $.fs.read(path)))
  await update($, cost, () => (next && at !== undefined ? { ...next, at } : null))
}

/** One round of looking around; a round that takes long is not overtaken by the next. */
export async function poll($: EngineInterface, pane: string): Promise<void> {
  if (isPolling) return
  isPolling = true
  try {
    // Hidden, the panel looks at nothing.
    if (!(await $.ui.panes()).some(p => p.id === pane)) return
    const at = await $.clock.now()
    const failed = (what: string) => (error: unknown) => $.ui.log(`${what}: ${error instanceof Error ? error.message : String(error)}`, { to: 'debug' })
    await readCost($).catch(failed('Cost'))
    await readPlan($).catch(failed('Plan'))
    await watchProcesses($, at).catch(failed('Processes'))
    // Just after the start the terminal may not know of them yet.
    const isEarly = (polls === 2 || polls === 5) && (await read($, clouds)).length === 0
    if (polls % LIST_CLOUDS === 0 || isEarly) void listClouds($, at).catch(failed('Cloud sessions'))
    polls++
    polledAt = at
  } finally {
    isPolling = false
  }
}
