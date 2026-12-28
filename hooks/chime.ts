// A short bell when Claude is done, and a double one when it needs the person. Off or on for every session, kept in the store.
import { atom, read, update } from 'claude-code'
import type { EngineInterface } from 'claude-code'

import { CLAY, HEAD_H, PAD, slab, svg } from './draw'
import { osName } from './system'

const chimes = atom({ plugin: 'live-status-console', key: 'chimes' } as const, true)
const KEY = 'chimes'
// An answer that comes this quickly finds the person still looking.
export const QUICK = 15_000
let last = 0

const PLAY = '(New-Object Media.SoundPlayer $env:LIVE_STATUS_SOUND).PlaySync()'

export async function loadChimes($: EngineInterface): Promise<void> {
  const isOn = (await $.store.get(KEY)) !== false
  await update($, chimes, () => isOn)
}

export async function chimesOn($: EngineInterface): Promise<boolean> {
  return await read($, chimes)
}

export async function chime($: EngineInterface, what: 'done' | 'ask'): Promise<void> {
  try {
    if (!(await read($, chimes))) return
    const at = await $.clock.now()
    if (at - last < 3000) return
    last = at
    if ((await osName($)) === 'win32') {
      const { CLAUDE_PLUGIN_ROOT: home } = await $.process.hookEnv()
      if (home) await $.process.run(['powershell.exe', '-NoProfile', '-NonInteractive', '-Command', PLAY], { timeoutMs: 10_000, env: { LIVE_STATUS_SOUND: `${home}/sounds/${what}.wav` } })
    } else await (what === 'done' ? $.audio.play({ asset: 'sounds/done.wav' }) : $.audio.play({ asset: 'sounds/ask.wav' }))
  } catch (error) {
    $.ui.log(`Tone: ${error instanceof Error ? error.message : String(error)}`, { to: 'debug' })
  }
}

/** Switches the tone; switched on, it is heard at once. */
export async function toggleChimes($: EngineInterface): Promise<void> {
  const isOn = !(await read($, chimes))
  await update($, chimes, () => isOn)
  await $.store.set(KEY, isOn)
  if (isOn) {
    last = 0
    void chime($, 'done')
  }
}

const BELL = 'M10 3.200a4.600 4.600 0 0 0-4.600 4.600c0 3.900-1.700 5.200-1.700 5.200h12.600s-1.700-1.300-1.700-5.200A4.600 4.600 0 0 0 10 3.200zM8.400 15.600a1.800 1.800 0 0 0 3.200 0'
export const BELL_W = 44
/** The bell at the end of a card's head, as high as the head itself. */
export const bellSvg = (isOn: boolean): string =>
  svg(
    BELL_W,
    HEAD_H,
    { a: isOn ? CLAY : ['#8b8983', '#8a8882'] },
    `${slab(BELL_W, HEAD_H, { top: true, left: false })}<g class="a-l" transform="translate(${BELL_W - PAD - 25} 9)" stroke-width="1.500" stroke-linecap="round" stroke-linejoin="round"><path d="${BELL}"/>${isOn ? '' : '<path d="M3.500 3.500l13 13"/>'}</g>`,
  )
