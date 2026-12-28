// The newest pictures of the project, the very newest always in the panel. A small child process (photo.ps1) looks for
// them every few seconds (on a Mac photo.sh) and hands them over made small; their bytes stay here, and the state holds only what they are.
import { atom, read, update } from 'claude-code'
import type { EngineInterface } from 'claude-code'

import type { Photo } from '../types'
import { PAD, cardHead, slab, svg, text } from './draw'
import { tr } from './lang'
import { openCommand, osName, stopStream } from './system'

const photos = atom({ plugin: 'live-status-console', key: 'photos' } as const, [] as Photo[])
// The one leafed to; empty while the newest shows.
const leafed = atom({ plugin: 'live-status-console', key: 'leafed' } as const, '')

// A drawing holds at most 131072 characters, the picture and what is drawn around it together.
const MOST = 128_000

const bytes = new Map<string, string>()
const keyOf = (p: Photo): string => `${p.path}|${p.at}`
// What came in since the last list.
const fresh = new Map<string, Photo>()
let watcher: { root: string; stop: () => void } | null = null

/** One line of the child: a picture, or nothing. */
export const photoIn = (line: string): (Photo & { data: string }) | null => {
  const [mark, path, at, width, height, data] = line.trim().split('\t')
  if (mark !== 'BILD' || !path || !data || data.length > MOST || !(Number(width) > 0) || !(Number(height) > 0)) return null
  return { path, at: Number(at), width: Number(width), height: Number(height), data }
}

/** How high a picture is at this width; one taller than 16:10 is cut, a click shows all of it. */
export const heightOf = (p: Photo, W: number): number => Math.round(Math.min(W * 0.625, (W * p.height) / p.width))

export type Shown = Photo & { data: string; index: number; count: number }

/** The picture to draw now, and where it stands among the others; none while its bytes are not here. */
export async function photoNow($: EngineInterface): Promise<Shown | null> {
  const all = (await read($, photos)).filter(p => bytes.has(keyOf(p)))
  const at = await read($, leafed)
  const index = Math.max(0, all.findIndex(p => keyOf(p) === at))
  const p = all[index]
  return p ? { ...p, data: bytes.get(keyOf(p))!, index, count: all.length } : null
}

/** Leafs on by one: 1 to an older picture, -1 back to a newer one. */
export async function leaf($: EngineInterface, by: 1 | -1): Promise<void> {
  const from = await photoNow($)
  const all = (await read($, photos)).filter(p => bytes.has(keyOf(p)))
  const to = from && all[from.index + by]
  if (to) await update($, leafed, () => (from.index + by === 0 ? '' : keyOf(to)))
}

// A picture newer than all the others shows at once, whatever was leafed to.
async function list($: EngineInterface, keys: string[]): Promise<void> {
  const before = await read($, photos)
  const next = keys.map(k => fresh.get(k) ?? before.find(p => keyOf(p) === k)).filter((p): p is Photo => p !== undefined && bytes.has(keyOf(p)))
  for (const k of [...bytes.keys()]) if (!keys.includes(k)) bytes.delete(k)
  fresh.clear()
  if (next[0] && (!before[0] || keyOf(next[0]) !== keyOf(before[0]))) await update($, leafed, () => '')
  await update($, photos, () => next)
}

const CHEVRON = { '-1': 'M17 9.500l-5.500 5.500 5.500 5.500', '1': 'M13 9.500l5.500 5.500-5.500 5.500' }
export const ARROW_W = 46
/** A round arrow at one side of the picture, as high as the picture itself; readable on any picture, so the same in light and dark. */
export const arrowSvg = (by: 1 | -1, H: number): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${ARROW_W}" height="${H}" viewBox="0 0 ${ARROW_W} ${H}"><g transform="translate(8 ${H / 2 - 15})"><circle cx="15" cy="15" r="14.500" fill="#141413" fill-opacity=".62"/><path d="${CHEVRON[by]}" fill="none" stroke="#fff" stroke-width="2.200" stroke-linecap="round" stroke-linejoin="round"/></g></svg>`

/**
 * The picture as a card: round corners, a thin line, and which of how many it is. Drawn within a drawing, since an
 * `Image` is as high as whole rows of text and would leave a gap above and beneath. What does not fit is cut evenly.
 */
export const photoSvg = (p: Shown, W: number, H: number): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="'Segoe UI',sans-serif" font-size="11" text-anchor="middle"><clipPath id="c"><rect width="${W}" height="${H}" rx="10"/></clipPath>
<rect width="${W}" height="${H}" rx="10" fill="#8b8983" fill-opacity=".16"/><text x="${W / 2}" y="${H / 2 + 4}" fill="#8b8983">${tr('Click to open the picture', 'Klicken öffnet das Bild')}</text>
<image href="data:image/${p.data.startsWith('iVBOR') ? 'png' : 'jpeg'};base64,${p.data}" width="${W}" height="${H}" preserveAspectRatio="xMidYMid slice" clip-path="url(#c)"/>
<rect x=".65" y=".65" width="${W - 1.3}" height="${H - 1.3}" rx="9.400" fill="none" stroke="#8b8983" stroke-width="1.300"/>${
    p.count > 1 ? `<rect x="${W - 60}" y="${H - 28}" width="52" height="20" rx="10" fill="#141413" fill-opacity=".62"/><text x="${W - 34}" y="${H - 14}" fill="#fff">${p.index + 1} / ${p.count}</text>` : ''
  }</svg>`

/** The picture itself, in full size, in the system's own viewer. */
export async function openPhoto($: EngineInterface, path: string): Promise<void> {
  const { argv, init } = openCommand(await osName($), path)
  const isOpen = await $.process.run(argv, init).then(run => run.exitCode === 0, () => false)
  if (!isOpen) $.ui.toast(tr('The picture cannot be opened. The file may be gone.', 'Das Bild lässt sich nicht öffnen. Vielleicht gibt es die Datei nicht mehr.'))
}

// Every folder counts, but for the home folder, those around it and a drive as a whole: there the search would go through
// everything.
async function isSearchable($: EngineInterface, root: string, os: 'darwin' | 'win32'): Promise<boolean> {
  // Windows takes either slash and does not tell capitals apart.
  const bare = (p: string): string => (os === 'win32' ? p.replace(/\\/g, '/').toLowerCase() : p).replace(/\/+$/, '')
  const home = bare((os === 'win32' ? await $.env.get('USERPROFILE') : await $.env.get('HOME')) ?? '')
  const at = bare(root)
  return home !== '' && !/^([a-z]:)?$/i.test(at) && !`${home}/`.startsWith(`${at}/`)
}

export const EMPTY_H = 62
/** The card where there is no picture to show. */
export const emptySvg = (W: number): string =>
  svg(
    W,
    EMPTY_H,
    {},
    `${slab(W, EMPTY_H, { top: true, bottom: true })}${cardHead(W - PAD, tr('Project picture', 'Projektbild'), '', '', '')}${text(PAD, 46, tr('No picture found yet', 'Noch kein Bild gefunden'), { size: 12, cls: 's' })}`,
  )

/** Starts looking in the session's folder; called again, it only acts where the folder changed or the child is gone. */
export async function watchPhotos($: EngineInterface): Promise<void> {
  try {
    const root = await $.session.cwd()
    if (watcher?.root === root) return
    if (watcher) {
      watcher.stop()
      watcher = null
      // The pictures of the folder left behind go; a folder without any says nothing of its own.
      await list($, [])
    }
    const os = await osName($)
    if (os === 'linux' || !(await isSearchable($, root, os))) return
    const { CLAUDE_PLUGIN_ROOT: home } = await $.process.hookEnv()
    if (!home || watcher) return
    const argv = os === 'darwin'
      ? ['/bin/zsh', '-f', `${home}/hooks/photo.sh`, root]
      : ['powershell.exe', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', `${home}/hooks/photo.ps1`, '-Root', root]
    const stream = $.process.spawn({ argv })
    const own = { root, stop: () => stopStream(stream) }
    watcher = own
    let rest = ''
    try {
      for await (const chunk of stream) {
        if (watcher !== own) return
        if (chunk.stream !== 'stdout') continue
        const lines = (rest + chunk.text).split('\n')
        rest = lines.pop() ?? ''
        for (const line of lines) {
          const found = photoIn(line)
          if (found) {
            const { data, ...about } = found
            bytes.set(keyOf(about), data)
            fresh.set(keyOf(about), about)
          } else if (line.startsWith('LISTE\t')) await list($, line.trim().split('\t').slice(1))
        }
      }
    } finally {
      if (watcher === own) watcher = null
    }
  } catch (error) {
    $.ui.log(`Picture: ${error instanceof Error ? error.message : String(error)}`, { to: 'debug' })
  }
}
