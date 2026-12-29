// The charts of 1.5.6 stay as they are, character for character, when none of the hand's fields (gap, range, plain,
// scaleTop) is asked for: the numbers below are the pictures of the svg.ts before those fields came. A picture that is
// meant to change changes its number here, on purpose.
import { expect, test } from 'claude-code/testing'
import type { Candle, Mark } from '../types'
import { PALETTES } from '../hooks/draw'
import { fanFrom } from '../hooks/forecast'
import { compute, specsOf } from '../hooks/indicators'
import { deskSvg } from '../hooks/svg'
import type { DeskInput } from '../hooks/svg'
import { BRIEF_FIXTURE } from './fixtures'
import { HOUR, walk } from './fixtures-drag'

const candles: Candle[] = walk(900)
const t = (i: number) => (candles[i] as Candle).t
const c = (i: number) => (candles[i] as Candle).c
const studies = (words: string[]) => specsOf(words).map(s => compute(s, candles))
const six = studies(['ema 20', 'ema 50', 'bb 20 2', 'supertrend 10 3', 'rsi 14', 'macd 12 26 9'])
const obv = studies(['sma 200', 'vwap', 'obv', 'atr 14'])
const trades: Mark[] = [120, 480, 700, 790, 850, 880].flatMap((i, k) => {
  const [a, b] = [i, i + 6]
  const ret = (c(b) - c(a)) / c(a)
  const info = { no: k + 1, of: 6, side: 'long' as const, entry: c(a), exit: c(b), ret, how: 'closed after 6 candles', stop: 0.01, take: 0.02 }
  const ink = '#8bc34a'
  return [
    { coin: 'BTC', kind: 'pin' as const, price: 0, t: t(a), dir: 'up' as const, label: `${ret > 0 ? '+' : '−'}${Math.abs(ret * 100).toFixed(1)}%`, ink },
    { coin: 'BTC', kind: 'span' as const, price: 0, t: t(a), t2: t(b), label: '', ink, trade: ret > 0 ? 'won' as const : 'lost' as const, info },
  ]
})
const named = [{ name: 'Past test trades', ink: '#8bc34a', marks: trades, of: 6, step: HOUR, lab: 'trades' as const }]
const drawn: Mark[] = [
  { coin: 'BTC', kind: 'level', price: c(899) * 1.004, label: 'my level' },
  { coin: 'BTC', kind: 'zone', price: c(899) * 0.99, price2: c(899) * 0.994, label: 'demand' },
  { coin: 'BTC', kind: 'note', price: c(870), t: t(870), label: 'look here' },
  { coin: 'BTC', kind: 'trend', price: c(840), price2: c(880), t: t(840), t2: t(880), label: 'trend' },
  { coin: 'BTC', kind: 'fib', price: c(860) * 0.99, price2: c(860) * 1.01, label: 'fib' },
  { coin: 'BTC', kind: 'plan', price: c(899), stop: c(899) * 0.98, take: c(899) * 1.03, t: t(890), label: '' },
]
const position = { side: 'long' as const, entry: c(875), stops: [c(875) * 0.985], takes: [c(875) * 1.02], liquidation: c(875) * 0.7, from: t(875) }
const other = walk(900, { seed: 11, price: 3000, digits: 2 })
const base: DeskInput = { candles, cursor: 0, fan: null, studies: six, bare: true, fluid: true, theme: 'dark', width: 1064, pitch: 9 }

const CASES: Record<string, DeskInput> = {
  live: { ...base, live: true, fan: fanFrom(BRIEF_FIXTURE) },
  light: { ...base, theme: 'light', live: true, fan: fanFrom(BRIEF_FIXTURE), width: 720 },
  narrow: { ...base, width: 420, fan: fanFrom(BRIEF_FIXTURE), position, orders: [{ side: 'long', price: c(899) * 0.995, count: 2 }] },
  plain: { ...base, studies: [] },
  colorblind: { ...base, palette: PALETTES.colorblind, studies: obv, marks: drawn },
  back: { ...base, back: 200 },
  far: { ...base, back: 780, width: 720, marks: trades, named },
  trades: { ...base, marks: trades, named },
  picked: { ...base, marks: trades, named, pickedKey: `${t(790)}:${t(796)}:4`, back: 60, framePitch: 12 },
  away: { ...base, studies: [], marks: trades.slice(0, 2), named: [{ ...(named[0] as (typeof named)[0]), marks: trades.slice(0, 2), of: 1 }] },
  drawn: { ...base, marks: drawn, position, orders: [{ side: 'short', price: c(899) * 1.006, count: 1 }], width: 900 },
  compare: { ...base, studies: six.slice(0, 2), compare: { coin: 'ETH', candles: other, from: t(820) } },
  ghost: { ...base, studies: [], ghost: { anchor: 899, paths: [[0.001, 0.004, 0.006], [-0.002, -0.004, -0.003]], median: [0, 0.001, 0.002], ink: 0x8bc34a, label: '3 look-alikes' } },
  practice: { ...base, studies: six.slice(0, 1), reveal: { mark: 'right' }, width: 720 },
  out: { ...base, pitch: 3, width: 1400, marks: trades, named },
  saved: { ...base, bare: false, fluid: false, width: 720, pitch: 8 },
  cursor: { ...base, bare: false, fluid: false, width: undefined, pitch: undefined, cursor: 5, priceH: 420, lowerH: 120 },
  few: { ...base, candles: candles.slice(0, 20), studies: [] },
  none: { ...base, candles: [], studies: [] },
}
/** A short number for a long text (cyrb53). */
const sum = (s: string): string => {
  let [a, b] = [0xdeadbeef, 0x41c6ce57]
  for (let i = 0; i < s.length; i++) {
    const k = s.charCodeAt(i)
    a = Math.imul(a ^ k, 2654435761)
    b = Math.imul(b ^ k, 1597334677)
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909)
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909)
  return `${s.length} ${(4294967296 * (2097151 & b) + (a >>> 0)).toString(36)}`
}

const WAS: Record<string, string> = {
  live: '102424 8aw5z03a2',
  light: '79711 1dym3m2to3l',
  narrow: '43935 1ft9eu1himj',
  plain: '57723 hrk1eel9ea',
  // 1.5.12: the names of marks stand clear of one another (here a trend line's, a fib's and a zone's),
  // and a plan says "just a drawing".
  colorblind: '97093 170ngdu2ufc',
  back: '105019 88v746plt6',
  far: '101553 26mjkmws9pj',
  trades: '99279 1ni9a3r2ei3',
  picked: '98208 20qw7g53k95',
  away: '57840 4w4pddgsli',
  drawn: '103696 8kodmg8t5k',
  compare: '82778 3a2xbwm9br',
  ghost: '52372 1nlbrxen71v',
  practice: '44563 251xnwgpmg9',
  out: '103473 12pw6x7gywr',
  saved: '69998 1xlixtxzjld',
  cursor: '70765 f20edv4v0z',
  // 1.5.12: twenty candles had their times on top of each other.
  few: '12807 suif8j047b',
  none: '2662 r2ft9v9quh',
}

test('without the hand every picture is the one it was, character for character', { timeoutMs: 40000 }, () => {
  const now = Object.fromEntries(Object.entries(CASES).map(([k, v]) => [k, sum(deskSvg(v, '1h', 'BTC', v.fan ? 'next 5d' : null))]))
  expect(now).toEqual(WAS)
})
