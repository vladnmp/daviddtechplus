// What a member can see of a mark or a layer just drawn: a price far over or under the candles stays off the price
// scale, and a time that has not come has no candle yet. The answer says so instead of "drawn".

import type { Candle, Layer, Mark } from '../types'
import { fmtMark } from './marks'

/** How far past the candles in view the price scale goes to show a level, as a share of their height (hooks/dragview.ts keeps its own copy). */
export const SCALE_REACH = 0.3

type Seen = {
  /** The candles in view, and the lines over them with a value for each. */
  candles: readonly Candle[]
  lines: readonly (readonly (number | null)[])[]
  /** The forecast range's lowest and highest price, when it is drawn. */
  fan: readonly number[]
  /** Every mark on the chart in its order, and the ones just drawn. */
  marks: readonly Mark[]
  made: readonly Mark[]
  /** Prices set by hand, else null. */
  set: readonly [number, number] | null
  /** The desktop picture widens for what is near; the terminal's keeps to the candles. */
  isDesk: boolean
}

const pricesOf = (m: Mark): number[] => (m.kind === 'plan' ? [m.price, m.stop ?? m.price, m.take ?? m.price] : [m.price, m.price2 ?? m.price])
const isPriced = (m: Mark) => m.kind !== 'note' && m.kind !== 'pin' && m.kind !== 'span'

/** The prices the chart shows, as hooks/svg.ts fits them. */
function scaleOf(o: Seen): [number, number] {
  if (o.set) return [o.set[0], o.set[1]]
  let lo = Math.min(...o.candles.map(c => c.l), ...o.fan)
  let hi = Math.max(...o.candles.map(c => c.h), ...o.fan)
  if (!o.isDesk) return [lo, hi]
  const reach = (hi - lo) * SCALE_REACH
  const [lo0, hi0] = [lo - reach, hi + reach]
  const take = (p: number) => ([lo, hi] = [Math.min(lo, p), Math.max(hi, p)])
  for (const l of o.lines) for (const v of l) if (v !== null && v >= lo0 && v <= hi0) take(v)
  for (const m of o.marks) if (isPriced(m)) for (const p of pricesOf(m)) if (p >= lo - reach && p <= hi + reach) take(p)
  return [lo, hi]
}

const named = (m: Mark) => (m.kind === 'level' ? fmtMark(m.price) : m.kind === 'zone' ? `The zone ${fmtMark(m.price)} to ${fmtMark(m.price2 ?? m.price)}` : `The fib ${fmtMark(m.price)} to ${fmtMark(m.price2 ?? m.price)}`)

/**
 * The levels, zones and Fibonacci lines just drawn that lie wholly over or under the prices the chart shows, in words;
 * on the desktop with the view that shows them too (`ask` writes it from "46500 to 52500"). '' when all can be seen.
 */
export function offScale(o: Seen, ask: (range: string) => string): string {
  if (o.candles.length === 0) return ''
  const [lo, hi] = scaleOf(o)
  const mine = o.made.filter(m => m.kind === 'level' || m.kind === 'zone' || m.kind === 'fib')
  const over = mine.filter(m => Math.min(...pricesOf(m)) > hi)
  const under = mine.filter(m => Math.max(...pricesOf(m)) < lo)
  const said = [['above', over], ['below', under]].flatMap(([side, list]) => (list?.length ? [`${(list as Mark[]).map(named).join(' and ')} ${list.length > 1 ? 'are' : 'is'} ${side as string} the prices shown`] : [])).join(', ')
  if (said === '') return ''
  const [a, b] = [Math.min(lo, ...under.flatMap(pricesOf)), Math.max(hi, ...over.flatMap(pricesOf))]
  // Round prices a little outside: 46500 to 52500.
  const step = 10 ** Math.floor(Math.log10(b - a)) / 2
  const round = (p: number) => String(Number(p.toPrecision(10)))
  const low = Math.floor(a / step - 0.2) * step
  const them = over.length + under.length > 1 ? 'them' : 'it'
  return o.isDesk ? `${said}; ${ask(`${low > 0 ? round(low) : String(Number((a * 0.9).toPrecision(3)))} to ${round(Math.ceil(b / step + 0.2) * step)}`)} shows ${them}.` : `${said}; the chart shows ${them} once the candles get near.`
}

/** The layers just painted that lie wholly after now, in words: they show once their candles are there. */
export function layersToCome(added: readonly Layer[], now: number): string {
  const later = added.filter(l => {
    const ts = [...(l.points ?? []).map(p => p[0]), ...(l.pins ?? []).map(p => p.t), ...(l.spans ?? []).map(s => s.t)]
    return ts.length > 0 && ts.every(t => t > now)
  })
  return later.length > 0 ? `${later.map(l => l.name).join(', ')}: nothing to see yet, as ${later.length > 1 ? 'their' : 'its'} times have not come. ${later.length > 1 ? 'They show' : 'It shows'} once the candles of that time are there.` : ''
}
