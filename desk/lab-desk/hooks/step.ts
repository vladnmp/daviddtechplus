// The honest test's rule one candle at a time: the same trades runTest (honest.ts) finds, worked out row by row, so a
// later live check can follow a rule as each candle closes. Pure: no `$`. It imports from the pinned judging files and
// changes none of them; tests/step.test.ts holds it to runTest trade for trade, on every row but the last.
//
// The one difference by design: runTest never enters on the last candle (it has no later candle to close on), and a
// step does, since in live use the last candle is simply the newest one. No tick rounding here: that belongs to an
// order layer, and the desk has none.

import type { Candle } from '../types'
import { conditionSeries } from './history'
import { fundingBetween, stopFill } from './honest'
import type { Funding, TestSpec, Trade } from './honest'

/**
 * Where the rule stands: the trade running (its entry row, that candle's time and close, its stop and take profit
 * levels) or null, and `next`, the first row a new entry may take (0 at the start; stepAt also keeps every entry at or
 * after row 1 and ctx.start, as runTest does). stepAt moves it on in place.
 */
export type StepState = { open: null | { i: number; t: number; c: number; stop?: number; take?: number }; next: number }

/**
 * What a step reads: the rule, the candles in hand (oldest first), its entry and exit conditions on those candles (from
 * conditionSeries), the funding rows, `len` the candle length in ms (runTest takes it from the first two candles),
 * `lag` ms added to both ends of each trade's funding window, and `start`, the first row an entry may take.
 */
export type StepCtx = { spec: TestSpec; candles: readonly Candle[]; a: readonly (boolean | null)[]; b: readonly (boolean | null)[] | null; funding: readonly Funding[]; len: number; lag: number; start: number }

/** What one closed candle did: nothing, an entry at its close (with the stop and take profit levels), or an exit (`trade.why` says stop or take profit; otherwise the exit rule or the hold). */
export type StepOut = { kind: 'none' } | { kind: 'enter'; i: number; price: number; stop?: number; take?: number } | { kind: 'exit'; trade: Trade }

/** The trade from its entry to row `j`, priced as runTest prices it: the fill or the close, funding once over the window, two fees. */
function tradeOf(open: NonNullable<StepState['open']>, j: number, x: Candle, fill: { price: number; why: 'stop' | 'take' } | null, ctx: StepCtx, isOpen: boolean): Trade {
  const sign = ctx.spec.side === 'long' ? 1 : -1
  const gross = sign * ((fill ? fill.price : x.c) / open.c - 1)
  const fund = -sign * fundingBetween(ctx.funding, open.t + ctx.len + ctx.lag, x.t + ctx.len + ctx.lag)
  return { i: open.i, j, t: open.t, t2: x.t, gross, funding: fund, ret: gross + fund - 2 * ctx.spec.fee, ...(isOpen ? { open: true } : {}), ...(fill ? { px: fill.price, why: fill.why } : {}) }
}

/**
 * One closed candle, row `q` of ctx.candles, called once per row in order. With a trade running: out at a stop or take
 * profit reached inside the candle (first), else at its close when the exit condition holds or `hold` candles have
 * passed; no entry on the exit row. With none: in at the close when the entry condition holds. No last-row guard.
 * Moves `st` on in place and says what happened.
 */
export function stepAt(st: StepState, q: number, ctx: StepCtx): StepOut {
  const { spec } = ctx
  const k = ctx.candles[q]
  if (k === undefined) return { kind: 'none' }
  const open = st.open
  if (open !== null) {
    if (q <= open.i) return { kind: 'none' }
    // A stop or take profit is reached inside the candle, before its close, so it goes first.
    const fill = spec.stop !== undefined || spec.take !== undefined ? stopFill(spec.side, k, open.stop, open.take) : null
    if (!(fill || (ctx.b && ctx.b[q] === true) || (spec.hold !== null && q - open.i >= spec.hold))) return { kind: 'none' }
    const trade = tradeOf(open, q, k, fill, ctx, false)
    st.open = null
    st.next = q + 1
    return { kind: 'exit', trade }
  }
  if (q < st.next || q < Math.max(1, ctx.start) || ctx.a[q] !== true) return { kind: 'none' }
  const sign = spec.side === 'long' ? 1 : -1
  const stop = spec.stop !== undefined ? k.c * (1 - sign * spec.stop) : undefined
  const take = spec.take !== undefined ? k.c * (1 + sign * spec.take) : undefined
  const levels = { ...(stop !== undefined ? { stop } : {}), ...(take !== undefined ? { take } : {}) }
  st.open = { i: q, t: k.t, c: k.c, ...levels }
  return { kind: 'enter', i: q, price: k.c, ...levels }
}

/** The trade still running, valued at the last candle's close with `open: true` (as runTest keeps it), or null. Leaves `st` as it is. */
export function stepFinish(st: StepState, ctx: StepCtx): Trade | null {
  const open = st.open
  const j = ctx.candles.length - 1
  const x = ctx.candles[j]
  if (open === null || x === undefined || j < open.i) return null
  return tradeOf(open, j, x, null, ctx, true)
}

/** Every row through stepAt, then stepFinish: runTest's trades, plus at most one entered on the last candle. */
export function stepLoop(spec: TestSpec, candles: readonly Candle[], funding: readonly Funding[], start = 0, lag = 0): Trade[] {
  const len = candles.length > 1 ? (candles[1] as Candle).t - (candles[0] as Candle).t : 3_600_000
  const ctx: StepCtx = { spec, candles, a: conditionSeries(spec.enter, candles), b: spec.exit ? conditionSeries(spec.exit, candles) : null, funding, len, lag, start }
  const st: StepState = { open: null, next: 0 }
  const trades: Trade[] = []
  for (let q = 0; q < candles.length; q++) {
    const out = stepAt(st, q, ctx)
    if (out.kind === 'exit') trades.push(out.trade)
  }
  const last = stepFinish(st, ctx)
  if (last) trades.push(last)
  return trades
}
