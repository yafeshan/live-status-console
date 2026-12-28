// What is known of the cloud sessions beyond their names. Pure functions.
import type { CloudFacts } from '../types'

/** Every piece of text in a tool's result, whatever its shape. */
export const textIn = (value: unknown): string =>
  typeof value === 'string' ? value : Array.isArray(value) ? value.map(textIn).join('\n') : value && typeof value === 'object' ? Object.values(value).map(textIn).join('\n') : ''

type Raw = {
  id?: unknown; title?: unknown; created_at?: unknown; environment_kind?: unknown; task_summary?: unknown
  post_turn_summary?: { recent_action?: unknown }
  session_context?: { model?: unknown; effort_level?: unknown; outcomes?: { git_repository?: { git_info?: { branches?: unknown[] } } }[] }
}

/** The sessions in what `list_sessions`, `get_session` or `create_session` answered. */
export const factsIn = (text: string): CloudFacts[] => {
  const from = text.indexOf('{"ccr":')
  if (from < 0) return []
  let ccr: Raw & { data?: Raw[] }
  try {
    ccr = (JSON.parse(text.slice(from, text.lastIndexOf('}') + 1)) as { ccr: Raw & { data?: Raw[] } }).ccr
  } catch {
    return []
  }
  const word = (x: unknown): string | undefined => (typeof x === 'string' && x ? x : undefined)
  return (Array.isArray(ccr.data) ? ccr.data : [ccr]).flatMap(r => {
    const id = word(r.id)
    const name = word(r.title)
    if (!id || !name || r.environment_kind !== 'anthropic_cloud') return []
    const facts: CloudFacts = { id, name, made: Date.parse(String(r.created_at)) || 0 }
    const branch = word(r.session_context?.outcomes?.[0]?.git_repository?.git_info?.branches?.[0])
    const model = word(r.session_context?.model)
    const effort = word(r.session_context?.effort_level)
    const doing = word(r.task_summary) ?? word(r.post_turn_summary?.recent_action)
    return [{ ...facts, ...(branch && { branch }), ...(model && { model }), ...(effort && { effort }), ...(doing && { doing }) }]
  })
}

/** What a branch says of the work: `cloud/111-joiner-b` is `Joiner b`; nothing where it only repeats the name. */
export const workOfBranch = (branch: string | undefined, name: string): string => {
  const words = (branch?.split('/').pop() ?? '').replace(/^\d+[-_]/, '').replace(/[-_]+/g, ' ').trim()
  const bare = (x: string): string => x.toLowerCase().replace(/[^a-z0-9]/g, '')
  return !words || bare(words) === bare(name) ? '' : `${words.charAt(0).toUpperCase()}${words.slice(1)}`
}

/** The last thing Claude said in the pages `list_events` answers, as its first paragraph. */
export const saidIn = (text: string): string => {
  const said = [...text.matchAll(/^\[Claude \d{4}-[^\]\n]*\]\n((?:[ \t]+\S.*(?:\n|$))+)/gm)].at(-1)?.[1] ?? ''
  return said.split('\n').map(l => l.trim()).filter(Boolean).join(' ').replace(/[*`]+/g, '').slice(0, 300)
}

const middle = (list: number[]): number => list[Math.floor(list.length / 2)]!

/**
 * How long something still takes, by how long its like took before: of those that lasted longer than this has by now,
 * the middle one. `undefined` with fewer than two to go by, 0 where none ever took this long.
 */
export const restAfter = (lengths: number[] | undefined, elapsed: number): number | undefined => {
  if (!lengths || lengths.length < 2) return undefined
  const longer = lengths.filter(x => x > elapsed).sort((a, b) => a - b)
  return longer.length ? middle(longer) - elapsed : 0
}

/**
 * What Claude Code's own logs on this computer tell of cloud sessions: a line each, `log file TAB record`, the log's name
 * only where that session started it. The records are cut off, so their fields are picked out one by one.
 */
export const factsInLogs = (text: string): { facts: CloudFacts[]; lengths: { name: string; ms: number }[] } => {
  const facts: CloudFacts[] = []
  const lengths: { name: string; ms: number; made: number }[] = []
  for (const row of text.split('\n')) {
    const [owner = '', raw = ''] = row.split('\t')
    const record = raw.replace(/\\"/g, '"')
    const of = (key: string): string | undefined => new RegExp(`"${key}":\\s*"([^"\\\\]+)"`).exec(record)?.[1]
    const id = of('id')
    const name = of('title')
    if (!id || !name || !/"environment_kind":\s*"anthropic_cloud"|"origin":\s*"claude_code/.test(record)) continue
    const made = Date.parse(of('created_at') ?? '') || 0
    const branch = /"branches":\s*\["([^"\\]+)"/.exec(record)?.[1]
    const model = of('model')
    const effort = of('effort_level')
    facts.push({ id, name, made, ...(branch && { branch }), ...(model && { model }), ...(effort && { effort }), ...(owner && { owner }) })
    const ms = (Date.parse(of('updated_at') ?? '') || 0) - made
    if (of('session_status') === 'SESSION_STATUS_IDLE' && made && ms > 0) lengths.push({ name, ms, made })
  }
  facts.sort((a, b) => a.made - b.made)
  return { facts, lengths: lengths.sort((a, b) => a.made - b.made).map(({ name, ms }) => ({ name, ms })) }
}

/** A piece of work: how long it has taken, whether it is over, and how long it still takes as far as that is known. */
export type Piece = { elapsed: number; isOver: boolean; rest?: number }
/**
 * How much of all the work is behind: the time spent against the time it takes altogether. One without an estimate is
 * taken to be as long as the others are on average; with no estimate at all there is no answer.
 */
export const shareOfAll = (pieces: Piece[]): number | undefined => {
  const total = (p: Piece): number | undefined => (p.isOver ? p.elapsed : p.rest === undefined ? undefined : p.rest > 0 ? p.elapsed + p.rest : p.elapsed / 0.95)
  const known = pieces.map(total).filter((x): x is number => x !== undefined)
  if (!known.length) return undefined
  const usual = known.reduce((a, b) => a + b, 0) / known.length
  let spent = 0
  let all = 0
  for (const p of pieces) {
    const whole = total(p) ?? Math.max(usual, p.elapsed / 0.95)
    spent += p.elapsed
    all += whole
  }
  return all > 0 ? spent / all : undefined
}
