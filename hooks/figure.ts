// The figures for a terminal: Clawd in his clothes as a grid of quarter-block cells, four pixels to a cell.
// Drawn after the figures in `agents.ts` (`WEARS`, `WORKS`, `EYES`), in 17 by 8 pixels. Pure functions.
import type { Mood, Role } from '../types'
import { ROLE } from './agents'

export const FIGURE_COLUMNS = 10
export const FIGURE_ROWS = 4
const WIDTH = FIGURE_COLUMNS * 2
// He is drawn seventeen pixels wide. A quarter of a cell is narrower than it is high, so some columns are drawn twice:
// that gives him the build he has in the desktop panel, and leaves his eyes one pixel wide.
const DRAWN = 17
const STRETCH = [1, 2, 2, 3, 4, 5, 5, 6, 7, 8, 9, 9, 10, 11, 12, 13, 14, 14, 15, 16]
const LEGS = '.C.C...C.C.'
const HEIGHT = FIGURE_ROWS * 2

const INKS: Record<string, number> = {
  C: 0xd97757, H: 0xbf5f3e, K: 0x1f1e1d, W: 0xf4f1ea, Y: 0xf2bd4b, R: 0xc8323c, B: 0x74b3f2, b: 0x2472c8,
  G: 0x5fcb98, g: 0x2f8560, V: 0x5d54c4, v: 0xaba4ff, N: 0x6e4f35, n: 0xa9805b, S: 0x8d94a3, D: 0x3a3f4a,
  P: 0xec92c5, p: 0xb3364f, O: 0xe0a56a, L: 0xcfe5ee,
  i: 0x4f8df7, j: 0x9b72cb, k: 0xd96570, T: 0x19b38a,
}

// Two rows of what he wears, over the twelve columns he stands in.
const WEARS: Record<Role, [string, string]> = {
  chef: ['..Y..YY..Y..', '..YYYRRYYY..'],
  suche: ['...nnnnnn...', '.NNNNNNNNNN.'],
  code: ['..SSSSSSSS..', '.S........S.'],
  test: ['............', '..DDDDDDDD..'],
  plan: ['....YYYY....', '.YYYYYYYYYY.'],
  design: ['..NNNN......', '..NNNNNNNN..'],
  grafik: ['.....p......', '.ppppppppp..'],
  ton: ['..YYYYYYYY..', '.Y........Y.'],
  text: ['..VVVVVVVV..', '.VVVVVVVVVVY'],
  daten: ['............', '.gggggggggg.'],
  spiel: ['...GGGGGG...', '..RRRRBBBB..'],
  technik: ['...RRRRRR...', '.RRRRWWRRR..'],
  allround: ['.....GGg....', '......g.....'],
}
const NIGHTCAP: [string, string] = ['...VVVVVVVW.', '..WWWWWWWW..']

// What stands beside him, in two takes: five columns wide, five rows high, its foot on the ground.
const WORKS: Record<Role, [string, string]> = {
  chef: ['.S...|...S.|bbbb.|bYYbb|bbbb.', '...S.|.S...|bbbb.|bYYbb|bbbb.'],
  suche: ['.LL..|L..L.|.LLN.|...NN|WWWWW', '..LL.|.L..L|..LLN|....N|WWWWW'],
  code: ['DDDDD|DBB.D|DGGGD|DDDDD|SSSSS', 'DDDDD|DBBBD|DG..D|DDDDD|SSSSS'],
  test: ['.LLL.|..L..|.LGL.|LGWGL|GGGGG', '.LLL.|..L..|.LWL.|LGGGL|GWGGG'],
  plan: ['bbbbb|b.W.b|bWWWb|bW.Wb|bbbbb', 'bbbbb|bWWWb|bW.Wb|bW.Wb|bbbbb'],
  design: ['DDDDD|DPPPD|DBYYD|DDDDD|SSSSS', 'DDDDD|DPP.D|DBGGD|DDDDD|SSSSS'],
  grafik: ['WWWWW|WPWBW|WWYWW|WWWWW|N...N', 'WWWWW|WPWBW|WGYYW|WWWWW|N...N'],
  ton: ['.DDD.|.DOD.|.DDD.|DOOOD|.DDD.', '.DDD.|.DOD.|.DDD.|.DOD.|.DDD.'],
  text: ['WWWWv|WSSvW|WWWWW|WSS.W|WWWWW', 'WWWWW|WSSSW|WWWvW|WSvWW|WWWWW'],
  daten: ['DDDDD|D.G.D|DBGYD|DDDDD|SSSSS', 'DDDDD|DB.YD|DBGYD|DDDDD|SSSSS'],
  spiel: ['DDDDD|DW..D|D.Y.W|DDDDD|SSSSS', 'DDDDD|D..YW|DW..D|DDDDD|SSSSS'],
  technik: ['..S..|.SSS.|SSKSS|.SSS.|..S..', '.S.S.|SSSSS|.SKS.|SSSSS|.S.S.'],
  allround: ['DDDDD|DOO.D|DSSSD|DDDDD|SSSSS', 'DDDDD|DOOOD|DS..D|DDDDD|SSSSS'],
}

const mix = (over: number, under: number, share: number): number =>
  [16, 8, 0].reduce((sum, shift) => sum | (Math.round(((over >> shift) & 255) * share + ((under >> shift) & 255) * (1 - share)) << shift), 0)

/** The pixels of one figure, row by row; `take` counts the seconds, so that he moves. */
export const pixelsOf = (role: Role, mood: Mood, take: number): number[][] => {
  const ground = mix(parseInt(ROLE[role].color[1].slice(1), 16), 0x262624, 0.18)
  const grid = Array.from({ length: HEIGHT }, () => Array<number>(DRAWN).fill(ground))
  const put = (x: number, y: number, rows: readonly string[]): void =>
    rows.forEach((row, dy) => [...row].forEach((ink, dx) => {
      const color = INKS[ink]
      if (color !== undefined && grid[y + dy]?.[x + dx] !== undefined) grid[y + dy]![x + dx] = color
    }))
  const isEven = take % 2 === 0
  const eyes = {
    arbeitet: take % 5 === 4 ? '..CCCCCCCC..' : '..CCKCCKCC..',
    denkt: '..CKCCKCCC..',
    kaffee: '..CCKCCKCC..',
    fragt: '..CCKCCKCC..',
    fertig: '..CKKCCKKC..',
    fehler: '..CKCCCCKC..',
    schläft: '..CNNCCNNC..',
  }[mood]
  const arms = '.HCCCCCCCCH.'
  const plain = '..CCCCCCCC..'
  const isUp = mood === 'fertig' || (mood === 'fragt' && isEven)
  put(0, 0, mood === 'schläft' ? NIGHTCAP : WEARS[role])
  put(0, 2, [
    isUp ? arms : plain,
    eyes,
    isUp || (mood === 'arbeitet' && isEven) ? plain : arms,
    mood === 'arbeitet' && isEven ? arms : plain,
    '..C.C..C.C..',
    '..C.C..C.C..',
  ])
  // He wears his glasses and his headphones over the face.
  if (role === 'test' && mood !== 'schläft') put(0, 3, ['...LKLLKL...'])
  if ((role === 'ton' || role === 'code') && mood !== 'schläft') put(0, 3, ['.D........D.'])
  if (mood === 'fertig') put(12, 0, isEven ? ['Y..B.', '..P..', 'G...Y'] : ['..G..', 'Y...P', '.B...'])
  if (mood === 'fragt') put(13, 0, ['.Y.', '.Y.', '.Y.', '...', '.Y.'])
  else if (mood === 'schläft') put(12, 0, isEven ? ['.vvv.', '..v..', '.vvv.'] : ['.....', '.vvv.', '..v..', '.vvv.'])
  else if (mood === 'denkt') put(12, 1, ['WWWWW', isEven ? 'WVWVW' : 'WWVWW', 'WWWWW', 'W....'])
  else if (mood === 'kaffee') put(12, 2, [isEven ? '.S...' : '..S..', '.....', 'WWWW.', 'WWWWW', 'WWWW.', '.WW..'])
  else if (mood !== 'fertig') put(12, 3, WORKS[role][isEven ? 0 : 1].split('|'))
  return grid.map((row, y) => {
    const wide = STRETCH.map(x => row[x]!)
    if (y >= HEIGHT - 2) [...LEGS].forEach((ink, x) => (wide[x + 1] = INKS[ink] ?? ground))
    return wide
  })
}

/** The agents of other makers: a star for Gemini, a flower for Codex. Drawn for this panel, they are not the makers' own. */
export type Guest = 'gemini' | 'codex'
export const GUEST_COLOR: Record<Guest, string> = { gemini: '#8ab4f8', codex: '#3cc9a3' }
const GUESTS: Record<Guest, string[]> = {
  gemini: ['.......i.......', '......iii......', '....iiiiiii....', 'iiiiiKiiiKjjjjj', 'iiiijjjjjjjkkkk', '....jjjjjkk....', '......jjk......', '.......k.......'],
  codex: ['...TTTT.TTTT...', '.TTTTTTTTTTTTT.', '.TTTTTTTTTTTTT.', 'TTTTTKTTTKTTTTT', 'TTTTTTTTTTTTTTT', '.TTTTTWWWTTTTT.', '.TTTTTTTTTTTTT.', '...TTTT.TTTT...'],
}
// Beside them something moves while they work.
const GUEST_WORKS: Record<Guest, [string[], string[]]> = {
  gemini: [['..W.', '.WWW', '..W.', '....', 'W...'], ['W...', '....', '..W.', '.WWW', '..W.']],
  codex: [['W...', '.W..', 'W...', '..WW'], ['W...', '.W..', 'W...', '....']],
}
export const guestPixels = (guest: Guest, take: number): number[][] => {
  const ground = mix(parseInt(GUEST_COLOR[guest].slice(1), 16), 0x262624, 0.18)
  const grid = Array.from({ length: HEIGHT }, () => Array<number>(WIDTH).fill(ground))
  const put = (x: number, y: number, rows: string[]): void =>
    rows.forEach((row, dy) => [...row].forEach((ink, dx) => {
      if (INKS[ink] !== undefined && grid[y + dy]?.[x + dx] !== undefined) grid[y + dy]![x + dx] = INKS[ink]!
    }))
  // Every fifth second the eyes are shut.
  put(0, 0, GUESTS[guest].map(row => (take % 5 === 4 ? row.replace(/K/g, guest === 'gemini' ? 'i' : 'T') : row)))
  put(16, 2, GUEST_WORKS[guest][take % 2]!)
  return grid
}

// By which quarters stand in front: upper left 1, upper right 2, lower left 4, lower right 8.
const QUARTERS = [0x20, 0x2598, 0x259d, 0x2580, 0x2596, 0x258c, 0x259e, 0x259b, 0x2597, 0x259a, 0x2590, 0x259c, 0x2584, 0x2599, 0x259f, 0x2588]
const apart = (a: number, b: number): number => [16, 8, 0].reduce((sum, shift) => sum + (((a >> shift) & 255) - ((b >> shift) & 255)) ** 2, 0)

/** The letter for a model, by its id or by the name of another maker's run: `o` for Opus, `a` for `Codex astra 6.3`. */
export const modelLetter = (model: string): string => (/fable|mythos|opus|sonnet|haiku/i.exec(model)?.[0] ?? /^\S+ ([a-z])/i.exec(model)?.[1] ?? '').charAt(0).toLowerCase()

/**
 * A grid of pixels as a `Raster` wants it. A cell has two colors: of more, the two that come nearest to all four pixels.
 * The letter stands in the lower left corner, where every figure leaves room.
 */
export const cellsOf = (grid: number[][], letter = ''): string => {
  const words = new Uint32Array(FIGURE_COLUMNS * FIGURE_ROWS * 3)
  for (let row = 0; row < FIGURE_ROWS; row++)
    for (let x = 0; x < FIGURE_COLUMNS; x++) {
      const four = [grid[row * 2]![x * 2]!, grid[row * 2]![x * 2 + 1]!, grid[row * 2 + 1]![x * 2]!, grid[row * 2 + 1]![x * 2 + 1]!]
      const inks = [...new Set(four)]
      let [front, back, least] = [inks[0]!, inks[0]!, Infinity]
      for (const a of inks)
        for (const b of inks) {
          const off = four.reduce((sum, p) => sum + Math.min(apart(p, a), apart(p, b)), 0)
          if (off < least) [front, back, least] = [a, b, off]
        }
      const shape = four.reduce((sum, p, i) => sum + (apart(p, front) <= apart(p, back) ? 1 << i : 0), 0)
      words.set([QUARTERS[shape]!, front, back], (row * FIGURE_COLUMNS + x) * 3)
    }
  if (letter) words.set([letter.charCodeAt(0), INKS.W!, grid[HEIGHT - 1]![0]!], (FIGURE_ROWS - 1) * FIGURE_COLUMNS * 3)
  return (new Uint8Array(words.buffer) as Uint8Array & { toBase64(): string }).toBase64()
}
export const figureCells = (role: Role, mood: Mood, take: number, model = ''): string => cellsOf(pixelsOf(role, mood, take), modelLetter(model))
