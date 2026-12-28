// Pure parsing for the "Other agents" section: runs of non-Claude agents that
// the wrapper scripts gemini_agent.sh / codex_agent.sh start through Bash.

export type ExtKind = 'gemini' | 'codex'
export type ExtCall = { kind: ExtKind; cd?: string; workdir: string; brief: string; log: string; model: string; mode: string; effort: string }
export type Verdict = 'ok' | 'fail' | 'ended'

type Tok = { w: string; op?: true }

// A small shell-word splitter: single and double quotes, backslash, and the
// operators ; & && | || and newline kept apart. Undefined when a quote is open.
function tokenize(s: string): Tok[] | undefined {
  const out: Tok[] = []
  let cur = ''
  let has = false
  let i = 0
  const push = () => {
    if (has) out.push({ w: cur })
    cur = ''
    has = false
  }
  while (i < s.length) {
    const c = s[i]
    if (c === "'") {
      const j = s.indexOf("'", i + 1)
      if (j < 0) return undefined
      cur += s.slice(i + 1, j)
      has = true
      i = j + 1
    } else if (c === '"') {
      i++
      for (;;) {
        if (i >= s.length) return undefined
        const d = s[i]
        if (d === '"') {
          i++
          break
        }
        if (d === '\\' && i + 1 < s.length && '"\\$`'.includes(s[i + 1])) {
          cur += s[i + 1]
          i += 2
        } else {
          cur += d
          i++
        }
      }
      has = true
    } else if (c === '\\' && i + 1 < s.length) {
      if (s[i + 1] !== '\n') {
        cur += s[i + 1]
        has = true
      }
      i += 2
    } else if (c === '\n' || c === ';') {
      push()
      out.push({ w: ';', op: true })
      i++
    } else if (c === '&' || c === '|') {
      push()
      const two = s[i + 1] === c
      out.push({ w: two ? c + c : c, op: true })
      i += two ? 2 : 1
    } else if (/\s/.test(c)) {
      push()
      i++
    } else {
      cur += c
      has = true
      i++
    }
  }
  push()
  return out
}

const SCRIPT_RE = /(^|\/)(gemini|codex)_agent\.sh$/
// What may stand before the script for it to be run, not merely named: settings, an interpreter, or what starts a command.
const STARTS = new Set(['bash', 'sh', 'zsh', 'dash', 'env', 'nohup', 'time', 'timeout', 'setsid', 'nice', 'exec', 'command', 'then', 'do', 'else', 'if', '{', '(', '!'])
const isRun = (before: string[]): boolean =>
  before.every((w, i) => /^[A-Za-z_]\w*=/.test(w) || STARTS.has(w.split('/').pop()!) || (i > 0 && (/^-[A-Za-z-]+$/.test(w) || /^\d+(\.\d+)?[smh]?$/.test(w)))) && !before.includes('-c')
const NOT_A_RUN = new Set(['--usage', '--status', '--login', '--models'])

/** The agent run a Bash command starts, or undefined (no wrapper call, a --usage style call, or unparsable). */
export function parseExternal(command: string): ExtCall | undefined {
  const text = command
    .split('\n')
    .filter(l => !l.trim().startsWith('#'))
    .join('\n')
  const toks = tokenize(text)
  if (!toks) return undefined
  let cd: string | undefined
  let seg: string[] = []
  const segments: string[][] = []
  for (const t of toks) {
    if (t.op) {
      segments.push(seg)
      seg = []
    } else seg.push(t.w)
  }
  segments.push(seg)
  for (const words of segments) {
    if (words[0] === 'cd' && words[1] !== undefined) cd = words[1]
    const idx = words.findIndex(w => SCRIPT_RE.test(w))
    if (idx < 0 || !isRun(words.slice(0, idx))) continue
    const kind = SCRIPT_RE.exec(words[idx])?.[2] as ExtKind
    const args = words.slice(idx + 1)
    const redirect = args.findIndex(a => /^(\d*[<>]|&>)/.test(a))
    const a = redirect < 0 ? args : args.slice(0, redirect)
    return fromArgs(kind, a, cd)
  }
  return undefined
}

function fromArgs(kind: ExtKind, a: string[], cd?: string): ExtCall | undefined {
  if (a.some(x => NOT_A_RUN.has(x)) || a.length < 3) return undefined
  return { kind, cd, workdir: a[0], brief: a[1], log: a[2], model: a[3] ?? '', mode: a[4] ?? '', effort: kind === 'codex' ? (a[5] ?? '') : '' }
}

/** A path as the shell hands it to the wrapper: $PWD / ${PWD} and $HOME / ${HOME} filled in (the batch writes "$PWD/runs/x.log"). */
export function expandVars(p: string, pwd: string | undefined, home: string | undefined): string {
  return p.replace(/\$(\{PWD\}|PWD\b)/g, m => pwd ?? m).replace(/\$(\{HOME\}|HOME\b)/g, m => home ?? m)
}

/** Runs found among running processes. Input: one line per process, `pid TAB cwd TAB argv joined by U+001F`, and TAB the session that started it where it is known (from /proc/<pid>/cmdline). */
export function parseProcs(text: string): { pid: string; cwd: string; call: ExtCall; session?: string }[] {
  const out: { pid: string; cwd: string; call: ExtCall; session?: string }[] = []
  for (const line of text.split('\n')) {
    const [pid, cwd, argv, session] = line.split('\t')
    const words = (argv ?? '').split('\x1f')
    const idx = words.findIndex(w => SCRIPT_RE.test(w))
    if (!pid || !cwd || idx < 0 || !isRun(words.slice(0, idx))) continue
    const call = fromArgs(SCRIPT_RE.exec(words[idx])?.[2] as ExtKind, words.slice(idx + 1))
    if (call) out.push({ pid, cwd, call, ...(session && { session }) })
  }
  return out
}

const EFFORTS = new Set(['minimal', 'low', 'medium', 'high', 'xhigh', 'max'])
const isVersion = (p: string) => /^\d+(\.\d+)*$/.test(p)

/** `Codex astra 6.3 medium`, `Gemini neon medium`, `Gemini/agy sonnet 5.5 medium`, `Gemini (default)`. */
export function modelLabel(c: Pick<ExtCall, 'kind' | 'model' | 'effort'>): string {
  if (c.kind === 'codex') {
    const eff = c.effort || 'default'
    if (!c.model) return c.effort ? `Codex (default) ${eff}` : 'Codex (default)'
    const parts = c.model.split('-').filter(p => p !== 'gpt')
    const ver = parts.filter(isVersion)
    const name = parts.filter(p => !isVersion(p))
    return `Codex ${[...name, ...ver].join(' ') || c.model} ${eff}`
  }
  if (!c.model) return 'Gemini (default)'
  const parts = c.model.split('-')
  const eff = EFFORTS.has(parts[parts.length - 1]) ? parts.pop() : undefined
  let label: string
  if (parts[0] === 'claude') {
    const rest = parts.slice(1)
    label = `Gemini/agy ${[rest.find(p => !isVersion(p)) ?? '', rest.filter(isVersion).join('.')].filter(Boolean).join(' ')}`
  } else if (parts[0] === 'gemini') {
    label = `Gemini ${parts.slice(1).filter(p => !isVersion(p)).join(' ') || parts.join('-')}`
  } else label = `Gemini ${parts.join('-')}`
  return eff ? `${label} ${eff}` : label
}

const sentence = (s: string) => {
  const t = s.replace(/[*`]/g, '').replace(/\s+/g, ' ').trim()
  return (/^(.+?[.!?])(\s|$)/.exec(t)?.[1] ?? t).slice(0, 100)
}

/** The task in a brief: first sentence after PROBLEM, else the first non-heading line, else the fallback. */
export function briefTask(text: string, fallback: string): string {
  const lines = text.split('\n').map(l => l.trim())
  const at = lines.findIndex(l => /^(#+\s*)?\**PROBLEM\b/.test(l))
  if (at >= 0) {
    const same = lines[at].replace(/^(#+\s*)?\**PROBLEM\b\**\s*:?\**\s*/, '')
    const next = same !== '' ? same : lines.slice(at + 1).find(l => l !== '' && !l.startsWith('#')) ?? ''
    if (sentence(next) !== '') return sentence(next)
  }
  const first = lines.find(l => l !== '' && !l.startsWith('#'))
  return first ? sentence(first) : fallback
}

/** Success or failure from the tail of a run's log; ended when it says nothing readable. */
export function logVerdict(kind: ExtKind, text: string | undefined): Verdict {
  if (text === undefined || text.trim() === '') return 'ended'
  if (kind === 'gemini') {
    let status: unknown
    try {
      status = (JSON.parse(text.trim()) as { status?: unknown }).status
    } catch {
      const all = [...text.matchAll(/"status"\s*:\s*"([^"]*)"/g)]
      status = all.length > 0 ? all[all.length - 1][1] : undefined
    }
    return typeof status === 'string' && /^(success|completed|ok|done)$/i.test(status) ? 'ok' : 'fail'
  }
  let done = false
  let bad = false
  for (const line of text.split('\n')) {
    try {
      const t = (JSON.parse(line) as { type?: unknown }).type
      if (t === 'turn.completed') done = true
      if (t === 'turn.failed' || t === 'error') bad = true
    } catch {
      // not a JSON line (or a cut first line)
    }
  }
  return done && !bad ? 'ok' : 'fail'
}
