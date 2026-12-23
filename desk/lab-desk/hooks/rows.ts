// Candle rows as a live read gets them. Hyperliquid writes a minute with no trade (open = high = low = close = the last
// close, volume 0) only once the next trade comes, so a live read can lack the newest closed minute or minutes; a
// later history read has them flat. Gaps are at the tail only. Pure: no `$`, no network.

import type { Candle } from '../types'

/**
 * The closed candles of a live read with a missing tail written flat: for each `t = last.t + k * len` that closed at
 * least `graceMs` before the read (`t + len + graceMs <= readAt`), a row at the last close with volume 0. A tail gap of
 * more than `maxRows` is a market that paused: nothing is written. Rows already there are never touched, so the
 * candles come back as they were when nothing is missing. For the condition alerts' reads only (whenCandles); the
 * history every test reads is never filled.
 */
export function flatTail(candles: readonly Candle[], len: number, readAt: number, graceMs = 3_000, maxRows = 60): Candle[] {
  const last = candles[candles.length - 1]
  if (!last || !(len > 0) || !Number.isFinite(readAt)) return candles.slice()
  const missing = Math.floor((readAt - graceMs - len - last.t) / len)
  if (missing <= 0 || missing > maxRows) return candles.slice()
  const c = last.c
  const tail: Candle[] = []
  for (let k = 1; k <= missing; k++) tail.push({ t: last.t + k * len, o: c, h: c, l: c, c, v: 0 })
  return [...candles, ...tail]
}
