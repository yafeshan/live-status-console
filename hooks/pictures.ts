// The last pictures the session worked on. Few terminals can draw one, so they are listed and open in the person's viewer.
import { atom, read, update } from 'claude-code'
import type { EngineInterface } from 'claude-code'
import type { Picture } from '../types'
import { expandVars } from './external'
import { openPhoto } from './photo'
import { osName } from './system'

export const MOST_PICTURES = 10
const MOST_BYTES = 40_000_000

const pictures = atom({ plugin: 'live-status-console', key: 'pictures' } as const, [] as Picture[])

const absolute = (p: string, dir: string, home: string | undefined): string =>
  home && p.startsWith('~/') ? home + p.slice(1) : p.startsWith('/') ? p : `${dir.replace(/\/+$/, '')}/${p.replace(/^(\.\/)+/, '')}`

const IS_PICTURE = /\.(png|jpe?g|webp|gif|bmp)$/i

/** The pictures a call names: with a shell command those in its text and its output, else what its input points to. */
export const picturesNamed = (input: Record<string, unknown>, output: string, cwd: string, home: string | undefined): string[] => {
  let named: string[]
  let dir = cwd
  if (input.tool === 'Bash') {
    const command = String(input.command ?? '')
    const cd = /^\s*cd\s+(?:"([^"]+)"|'([^']+)'|([^\s;&|]+))/.exec(command)
    if (cd) dir = absolute(expandVars((cd[1] ?? cd[2] ?? cd[3])!, cwd, home), cwd, home)
    named = [...`${command}\n${output.slice(-20_000)}`.matchAll(/"([^"\n]+)"|'([^'\n]+)'|([^\s"'`=,;|&<>()]+)/g)].map(m => (m[1] ?? m[2] ?? m[3])!)
  } else named = Object.entries(input).flatMap(([key, x]) => (key === 'tool' ? [] : Array.isArray(x) ? x : [x])).filter((x): x is string => typeof x === 'string' && x.length < 1000)
  const paths = named.filter(x => IS_PICTURE.test(x) && !/[*?\n]|:\/\//.test(x)).map(x => absolute(expandVars(x, dir, home), dir, home))
  return [...new Set(paths.filter(x => !x.includes('$')))].slice(-30)
}

// The pictures side by side in a folder of their own, as links: so the person's viewer leafs through these and no others.
// Made anew each time, in the folder for temporary files.
const GATHER = `d=$(mktemp -d "\${TMPDIR:-/tmp}/live-status-pictures.XXXXXX") || exit 1
n=0
for f do n=$((n + 1)); ln -s -- "$f" "$d/$(printf '%02d' "$n") \${f##*/}" || exit 1; done
printf '%s' "$d"`

/** Opens the viewer at one of the pictures. */
export async function viewPicture($: EngineInterface, index: number): Promise<void> {
  const list = await read($, pictures)
  const one = list[index]
  if (!one) return
  if ((await osName($)) === 'win32') return openPhoto($, one.path)
  const ran = await $.process.run(['sh', '-c', GATHER, 'sh', ...list.map(x => x.path)], { timeoutMs: 5000 }).catch(() => null)
  await openPhoto($, ran?.exitCode === 0 && ran.stdout ? `${ran.stdout}/${String(index + 1).padStart(2, '0')} ${nameOf(one.path)}` : one.path)
}

const nameOf = (path: string): string => path.split('/').pop() ?? path

/** After a call: the pictures it read or made come to the front. A shell command only counts where it wrote them. */
export async function notePictures($: EngineInterface, input: Record<string, unknown>, output: string, cwd: string, home: string | undefined, since: number): Promise<void> {
  const found: Picture[] = []
  for (const path of picturesNamed(input, output, cwd, home)) {
    const stat = await $.fs.stat(path).catch(() => null)
    if (!stat || stat.size > MOST_BYTES || stat.size === 0) continue
    if (input.tool === 'Bash' && stat.mtimeMs < since - 1000) continue
    found.unshift({ path, at: stat.mtimeMs })
  }
  if (!found.length) return
  await update($, pictures, list => [...found, ...list.filter(x => !found.some(f => f.path === x.path))].slice(0, MOST_PICTURES))
}

export async function picturesNow($: EngineInterface): Promise<{ name: string; at: number }[]> {
  return (await read($, pictures)).map(x => ({ name: nameOf(x.path), at: x.at }))
}
