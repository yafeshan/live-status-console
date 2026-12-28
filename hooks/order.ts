// In which order the cards stand. Two arrows on each card move it up or down; the order is kept for every session.
import { atom, read, update } from 'claude-code'
import type { EngineInterface } from 'claude-code'

import type { CardId } from '../types'
import { svg } from './draw'

export const CARDS: CardId[] = ['limits', 'ask', 'agents', 'ideas', 'photo', 'way']
const KEY = 'order'

const order = atom({ plugin: 'live-status-console', key: 'order' } as const, CARDS)

const isCard = (x: unknown): x is CardId => CARDS.includes(x as CardId)

/** What is stored, made whole: each card once, one it does not know yet where it would stand by itself. */
export const orderIn = (stored: unknown): CardId[] => {
  const known = Array.isArray(stored) ? stored.filter((x, i, all): x is CardId => isCard(x) && all.indexOf(x) === i) : []
  if (!known.length) return CARDS
  const whole = [...known]
  for (const [i, id] of CARDS.entries()) {
    if (whole.includes(id)) continue
    const before = CARDS.slice(0, i).reverse().find(x => whole.includes(x))
    whole.splice(before === undefined ? 0 : whole.indexOf(before) + 1, 0, id)
  }
  return whole
}

/** `id` moved to place `to` among the cards shown; those that do not show at the moment keep their neighbours. */
export const moved = (all: CardId[], shown: CardId[], id: CardId, to: number): CardId[] => {
  const others = shown.filter(x => x !== id)
  const place = Math.max(0, Math.min(others.length, Math.round(to)))
  if (!shown.includes(id) || shown.indexOf(id) === place) return all
  const rest = all.filter(x => x !== id)
  const before = others[place - 1]
  const after = others[place]
  const at = before !== undefined ? rest.indexOf(before) + 1 : after !== undefined ? rest.indexOf(after) : 0
  return [...rest.slice(0, at), id, ...rest.slice(at)]
}

export async function loadOrder($: EngineInterface): Promise<void> {
  const stored = orderIn(await $.store.get(KEY))
  await update($, order, () => stored)
}

export async function resetOrder($: EngineInterface): Promise<void> {
  await $.store.delete(KEY)
  await update($, order, () => CARDS)
}

/** The cards that show, in the order they stand in. */
export async function arranged($: EngineInterface, shown: CardId[]): Promise<CardId[]> {
  return (await read($, order)).filter(x => shown.includes(x))
}

/** One card up or down among those that show. */
export async function shift($: EngineInterface, shown: CardId[], id: CardId, by: 1 | -1): Promise<void> {
  const all = await read($, order)
  const now = all.filter(x => shown.includes(x))
  const next = moved(all, now, id, now.indexOf(id) + by)
  if (next === all) return
  await update($, order, () => next)
  await $.store.set(KEY, next)
}

/** The two arrows at the right end of a card's head, one above the other. */
export const SHIFT_W = 20
const SHIFT_H = 18
type Arrow = { by: 1 | -1; height: number; source: string }

/** One arrow, `above` below the drawing's top. On the picture it stands on a dark ground, to be read on any picture. */
const arrowSvg = (by: 1 | -1, above: number, isOnPicture: boolean, isAlone: boolean): string => {
  const cy = above + (by < 0 ? 12 : 6)
  const line = `<path class="${isOnPicture ? 'w' : 'm'}-l" d="M9.750 ${cy - by * 2}l3.500 ${by * 4} 3.500 ${-by * 4}" stroke-width="1.700" stroke-linecap="round" stroke-linejoin="round"/>`
  // Side by side the two grounds make one, each cut off where the other begins.
  const from = isAlone ? cy - 8 : by < 0 ? above + 3 : above - 8
  const ground = isOnPicture ? `<rect x="5" y="${from}" width="13" height="${isAlone ? 16 : 23}" rx="5" fill="#141312" fill-opacity=".62"/>` : ''
  return svg(SHIFT_W, above + SHIFT_H, { m: ['#8b8983', '#8a8882'], w: ['#fff', '#fff'] }, ground + line)
}

/** The arrows of a card at place `i` of `count`: the first cannot go up, the last cannot go down. They stand level with its title. */
export const shiftArrows = (id: CardId, height: number, i: number, count: number): Arrow[] => {
  const top = id === 'ask' ? height / 2 - SHIFT_H : id === 'photo' ? 5 : 0
  const isOnPicture = id === 'photo'
  const isAlone = i === 0 || i === count - 1
  const arrows: Arrow[] = []
  // One alone stands in the middle of where the two would be.
  const upper = isAlone ? top + 6 : top
  if (i > 0) arrows.push({ by: -1, height: upper + SHIFT_H, source: arrowSvg(-1, upper, isOnPicture, isAlone) })
  const above = i > 0 ? 0 : top + 12
  if (i < count - 1) arrows.push({ by: 1, height: above + SHIFT_H, source: arrowSvg(1, above, isOnPicture, isAlone) })
  return arrows
}
