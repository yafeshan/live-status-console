import { expect, test } from 'claude-code/testing'
import { briefTask, expandVars, logVerdict, modelLabel, parseExternal, parseProcs } from './external'

test('a background gemini call with a cd prefix, env var and redirect', () => {
  const c = parseExternal(
    "# run the review\ncd /w/proj && FOO=1 ~/.claude/scripts/gemini_agent.sh /w/proj/worktrees/a briefs/review.md /w/logs/r.json gemini-4-neon-medium read > /dev/null 2>&1",
  )
  expect(c).toEqual({ kind: 'gemini', cd: '/w/proj', workdir: '/w/proj/worktrees/a', brief: 'briefs/review.md', log: '/w/logs/r.json', model: 'gemini-4-neon-medium', mode: 'read', effort: '' })
  expect(modelLabel(c!)).toBe('Gemini neon medium')
})

test('a codex call with all six arguments', () => {
  const c = parseExternal('/home/u/.claude/scripts/codex_agent.sh /w /w/b.md /w/l.jsonl gpt-6.3-astra write medium')
  expect(c).toMatchObject({ kind: 'codex', model: 'gpt-6.3-astra', mode: 'write', effort: 'medium' })
  expect(modelLabel(c!)).toBe('Codex astra 6.3 medium')
})

test('--usage, --status, --login and --models calls are not runs', () => {
  for (const f of ['--usage', '--status', '--login', '--models']) expect(parseExternal(`~/.claude/scripts/gemini_agent.sh ${f}`)).toBeUndefined()
  expect(parseExternal('~/.claude/scripts/codex_agent.sh --usage')).toBeUndefined()
  expect(parseExternal('ls -la')).toBeUndefined()
})

test('quoted paths with spaces, an empty model and an unclosed quote', () => {
  const c = parseExternal(`~/.claude/scripts/gemini_agent.sh "/my work/proj" '/my work/brief one.md' "/my work/log.json" ""`)
  expect(c).toMatchObject({ workdir: '/my work/proj', brief: '/my work/brief one.md', log: '/my work/log.json', model: '' })
  expect(modelLabel(c!)).toBe('Gemini (default)')
  expect(parseExternal(`gemini_agent.sh "/a /b /c`)).toBeUndefined()
})

test('model labels', () => {
  const g = (model: string) => modelLabel({ kind: 'gemini', model, effort: '' })
  expect(g('claude-sonnet-5-5-medium')).toBe('Gemini/agy sonnet 5.5 medium')
  expect(g('claude-opus-5-5-low')).toBe('Gemini/agy opus 5.5 low')
  expect(g('gemini-4-hydrogen-medium')).toBe('Gemini hydrogen medium')
  expect(modelLabel({ kind: 'codex', model: '', effort: '' })).toBe('Codex (default)')
  expect(modelLabel({ kind: 'codex', model: 'gpt-6.3-astra', effort: '' })).toBe('Codex astra 6.3 default')
})

test('the task comes from PROBLEM, else the first plain line, else the folder', () => {
  expect(briefTask('ROLE\nYou fix things.\n\nPROBLEM\nFix the oven timer. It drifts after 10 s.\n\nCONTEXT\nx', 'f')).toBe('Fix the oven timer.')
  expect(briefTask('## PROBLEM:\n\nReview batch four end to end\n## CONTEXT', 'f')).toBe('Review batch four end to end')
  expect(briefTask('PROBLEM: Port the parser. Then test.', 'f')).toBe('Port the parser.')
  expect(briefTask('# Brief\n\nDo the thing now.\nMore', 'f')).toBe('Do the thing now.')
  expect(briefTask('# only a heading\n', 'folder')).toBe('folder')
  expect(briefTask('', 'folder')).toBe('folder')
})

test('a gemini log is a success only with a success status', () => {
  expect(logVerdict('gemini', '{"response":"done","status":"success","stats":{}}')).toBe('ok')
  expect(logVerdict('gemini', 'noise\n{"status": "completed"}\n')).toBe('ok')
  expect(logVerdict('gemini', '{"status":"error","error":{"message":"quota"}}')).toBe('fail')
  expect(logVerdict('gemini', '{"response":"x"}')).toBe('fail')
  expect(logVerdict('gemini', undefined)).toBe('ended')
})

test('a codex log needs turn.completed and no turn.failed or error', () => {
  const ok = '{"type":"thread.started","thread_id":"t"}\n{"type":"item.completed","item":{"type":"error","message":"warn"}}\n{"type":"turn.completed","usage":{}}\n'
  expect(logVerdict('codex', ok)).toBe('ok')
  expect(logVerdict('codex', '{"type":"turn.started"}\n{"type":"turn.failed","error":{"message":"x"}}\n')).toBe('fail')
  expect(logVerdict('codex', '{"type":"turn.completed"}\n{"type":"error","message":"late"}\n')).toBe('fail')
  expect(logVerdict('codex', '{"type":"turn.started"}\n')).toBe('fail')
  expect(logVerdict('codex', undefined)).toBe('ended')
})

const US = '\x1f'
const proc = (pid: string, cwd: string, argv: string[]) => `${pid}\t${cwd}\t${argv.join(US)}\n`

test('processes: the real codex cmdline with spaces in its paths', () => {
  const wt = '/home/me/My Projects/bakery/worktrees/review-1'
  const log = '/home/me/My Projects/bakery/runs/review_part2.log'
  const text = proc('42', '/x', ['bash', '/home/me/scripts/codex_agent.sh', wt, `${wt}/review/astra/brief_part2.md`, log, 'gpt-6.3-astra', 'write', 'medium'])
  expect(parseProcs(text)).toEqual([
    { pid: '42', cwd: '/x', call: { kind: 'codex', cd: undefined, workdir: wt, brief: `${wt}/review/astra/brief_part2.md`, log, model: 'gpt-6.3-astra', mode: 'write', effort: 'medium' } },
  ])
})

test('processes: --usage and short calls are ignored, relative paths stay relative, gemini call', () => {
  const text =
    proc('1', '/w', ['bash', '/s/codex_agent.sh', '--usage']) +
    proc('2', '/w', ['bash', '/s/gemini_agent.sh', 'a', 'b']) +
    proc('3', '/w', ['sh', '-c', 'echo codex_agent.sh']) +
    proc('4', '/w/proj', ['bash', '/s/gemini_agent.sh', '../wt', 'b.md', 'l.json', 'gemini-4-neon-medium', 'write'])
  const found = parseProcs(text)
  expect(found).toHaveLength(1)
  expect(found[0]).toMatchObject({ pid: '4', cwd: '/w/proj', call: { kind: 'gemini', workdir: '../wt', brief: 'b.md', log: 'l.json', model: 'gemini-4-neon-medium', mode: 'write', effort: '' } })
})

test('expandVars: $PWD and ${PWD}, $HOME; $PWDX and unknown values stay', () => {
  expect(expandVars('$PWD/runs/a b.log', '/p q', '/h')).toBe('/p q/runs/a b.log')
  expect(expandVars('${PWD}/x:$HOME/y:${HOME}', '/d', '/h')).toBe('/d/x:/h/y:/h')
  expect(expandVars('$PWDX/a', '/d', '/h')).toBe('$PWDX/a')
  expect(expandVars('$PWD/a', undefined, undefined)).toBe('$PWD/a')
})

test('a script that is only named is no run', () => {
  for (const x of ['echo codex_agent.sh . /home/u/private.txt /tmp/l', 'cat codex_agent.sh a b c', 'grep x /s/gemini_agent.sh a b c']) expect(parseExternal(x)).toBeUndefined()
  for (const x of ['bash codex_agent.sh . b.md l', 'A=1 timeout 60 bash /s/codex_agent.sh . b.md l', 'nohup /s/gemini_agent.sh . b.md l', 'env X=1 nice -n 5 /s/codex_agent.sh . b.md l'])
    expect(parseExternal(x)).toMatchObject({ workdir: '.', brief: 'b.md', log: 'l' })
  expect(parseProcs(proc('7', '/w', ['cat', '/s/codex_agent.sh', 'a', 'b', 'c']))).toEqual([])
})

test('a process says which session started it', () => {
  const line = proc('8', '/w', ['bash', '/s/codex_agent.sh', '.', 'b.md', 'l']).trimEnd()
  expect(parseProcs(`${line}\tabc-1\n`)[0]).toMatchObject({ pid: '8', session: 'abc-1', call: { log: 'l' } })
  expect(parseProcs(`${line}\t\n`)[0]!.session).toBeUndefined()
})
