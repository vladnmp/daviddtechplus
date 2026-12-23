// How deep the drop could have been: the same unseen trades in other orders. Their results are reshuffled 2,000 times
// with the Lab's seeded random and a fixed seed (the same trades always give the same answer), each order is run as
// the Lab's own deepest drop is run (partResult: every trade on all of the running total, never under 0), and the
// middle 90% of those drops is kept, the 5th to the 95th percentile. Next to it, two facts of the real order: the
// longest run of losing trades and the profit factor (all won over all lost). Only from 30 unseen trades, as the luck
// line. It is a range for the drop: never a chance of profit, never a second luck line. No `$`: one memo per list of trades.

import { MIN_UNSEEN, runningTotal, seededRandom } from './honest'

/** How many reshuffled orders are run. */
export const DROP_DRAWS = 2000
/** The fixed seed: the same trades give the same range every time. */
export const DROP_SEED = 1
/** The middle 90%: from the 5th to the 95th percentile of the deepest drop. */
export const DROP_LOW = 0.05
export const DROP_HIGH = 0.95

export type DropRange = {
  /** The trades reshuffled. */
  n: number
  draws: number
  /** The deepest drop of the real order, as partResult gives it: 0 or under, -1 at most. */
  real: number
  /** The middle 90% of the deepest drop over the reshuffled orders, as fractions over 0: the shallow end, the deep end. */
  shallow: number
  deep: number
  /** The longest run of losing trades (a result of 0 or under, as the chart's "lost") in the real order. */
  run: number
  /** All won over all lost, each trade's result added up; null when no trade lost money. */
  factor: number | null
}

/** The deepest drop of one order: the running total from 1, every trade on all of it, the same loop as partResult. */
export function deepestDrop(rets: ArrayLike<number>): number {
  let eq = 1
  let peak = 1
  let dd = 0
  for (let k = 0; k < rets.length; k++) {
    eq = runningTotal(eq, rets[k] as number)
    peak = Math.max(peak, eq)
    dd = Math.min(dd, eq / peak - 1)
  }
  return dd
}

/** The q-th percentile (0 to 1) of numbers sorted low to high, read between the two nearest (as numpy's default). */
export function percentile(sorted: ArrayLike<number>, q: number): number {
  const n = sorted.length
  if (n === 0) return Number.NaN
  const h = (n - 1) * Math.min(1, Math.max(0, q))
  const lo = Math.floor(h)
  const hi = Math.min(n - 1, lo + 1)
  const a = sorted[lo] as number
  return a + (h - lo) * ((sorted[hi] as number) - a)
}

/** The longest run of losing trades in a row (a result of 0 or under). */
export function losingRun(rets: readonly number[]): number {
  let best = 0
  let now = 0
  for (const r of rets) {
    now = r <= 0 ? now + 1 : 0
    best = Math.max(best, now)
  }
  return best
}

/** All won over all lost, each trade's result added up; null when no trade lost money. */
export function profitFactor(rets: readonly number[]): number | null {
  let won = 0
  let lost = 0
  for (const r of rets) {
    if (r > 0) won += r
    else lost -= r
  }
  return lost > 0 ? won / lost : null
}

/**
 * The deepest drop of these trades in `draws` other orders: its middle 90%, with the real order's own drop, longest
 * losing run and profit factor. Null under 30 trades (MIN_UNSEEN), where the luck line says too few as well.
 *
 * Quick enough for a slash command (in the test engine about 75 ms for 500 trades, 150 ms for 1,000): each order is a
 * fresh shuffle of the last one (Fisher-Yates), and while fewer than 2,048 places are left one seeded draw picks two of
 * them (the second from what is left of the first draw's 32 bits, fair to within 0.1%). Each order's drop is
 * partResult's loop written out, the same numbers to the last bit.
 */
export function dropRange(rets: readonly number[], draws = DROP_DRAWS, seed = DROP_SEED): DropRange | null {
  const n = rets.length
  if (n < MIN_UNSEEN || draws < 1) return null
  const rand = seededRandom(seed)
  const order = Float64Array.from(rets)
  const drops = new Float64Array(draws)
  for (let d = 0; d < draws; d++) {
    let i = 0
    while (i < n - 1) {
      const m = n - i
      let u = rand() * m
      let j = i + (u | 0)
      let x = order[j] as number
      order[j] = order[i] as number
      order[i] = x
      i++
      if (m <= 2048) {
        u = (u - (u | 0)) * (m - 1)
        j = i + (u | 0)
        x = order[j] as number
        order[j] = order[i] as number
        order[i] = x
        i++
      }
    }
    let eq = 1
    let peak = 1
    let low = 1
    for (let k = 0; k < n; k++) {
      eq = eq * (1 + (order[k] as number))
      if (eq < 0) eq = 0
      if (eq > peak) peak = eq
      else if (eq / peak < low) low = eq / peak
    }
    drops[d] = 1 - low
  }
  drops.sort()
  return { n, draws, real: deepestDrop(rets), shallow: percentile(drops, DROP_LOW), deep: percentile(drops, DROP_HIGH), run: losingRun(rets), factor: profitFactor(rets) }
}

/** Each test's trades, reshuffled once: the reply, chart_read and the picture say the same numbers for the work of one. */
const dropMemo = new WeakMap<readonly { ret: number }[], { n: number; drop: DropRange | null }>()

/** dropRange of a test's trades (TestResult's unseen.trades), worked out once per list of trades. */
export function tradesDrop(trades: readonly { ret: number }[]): DropRange | null {
  const kept = dropMemo.get(trades)
  if (kept && kept.n === trades.length) return kept.drop
  const drop = dropRange(trades.map(t => t.ret))
  dropMemo.set(trades, { n: trades.length, drop })
  return drop
}

/** A drop as a plain % over 0: whole from 10% on, else one decimal ("8.4%", "19%", "0.6%"). */
export function dropPct(v: number): string {
  const a = Math.abs(v) * 100
  return a >= 9.95 ? `${Math.round(a)}%` : `${Number(a.toFixed(1))}%`
}

/** The profit factor in words: "1.3", "0.87", "over 100". */
export function factorText(f: number): string {
  return f >= 100 ? 'over 100' : String(Number(f.toFixed(2)))
}

/** "8% to 19%", or "about 12%" when both ends read the same. */
function rangeText(d: DropRange): string {
  const a = dropPct(d.shallow)
  const b = dropPct(d.deep)
  return a === b ? `about ${b}` : `${a} to ${b}`
}

/** Where the real order sits against the range, when outside it: its losses came together, or kept apart. */
function realWords(d: DropRange): string {
  const real = -d.real
  if (real > d.deep) return '; the real order dropped more than most'
  if (real < d.shallow) return '; the real order dropped less than most'
  return ''
}

/**
 * The one line said after the unseen part of a test: "In another order these trades could have dropped 8% to 19% at
 * the deepest, counted at trade closes. Longest losing run 6 trades; profit factor 1.3."
 */
export function dropLine(d: DropRange): string {
  if (d.factor === null) return 'None of these trades lost money, so no order of them has a drop.'
  return `In another order these trades could have dropped ${rangeText(d)} at the deepest, counted at trade closes${realWords(d)}. Longest losing run ${d.run} trade${d.run === 1 ? '' : 's'}; profit factor ${factorText(d.factor)}.`
}

/** The small line under the test picture's "Deepest drop": "−8% to −19% if reshuffled" (a real minus, as the picture writes it). */
export function dropShort(d: DropRange): string {
  if (d.factor === null) return 'none if reshuffled'
  const a = dropPct(d.shallow)
  const b = dropPct(d.deep)
  const minus = (s: string) => (s === '0%' ? s : `−${s}`)
  return `${a === b ? `about ${minus(b)}` : `${minus(a)} to ${minus(b)}`} if reshuffled`
}
