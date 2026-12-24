// A made-up market for the try count over all timeframes: one price path, read on 1m, 5m, 15m, 1h and 4h as Hyperliquid
// gives them (each timeframe its own newest 5,000 candles or so). Pure noise, or noise with a small known lead.

import type { Candle } from '../types'
import { seededRandom } from '../hooks/honest'

/** 16 Nov 2026 12:00 UTC, as NOW in fixtures.tsx. */
const NOW = Date.UTC(2026, 10, 16, 12, 0, 0)
const MIN = 60_000
/** The timeframes, finest first, with how many of their own candles lie before the part the finer ones cover. */
export const FRAMES = [
  { iv: '1m', step: MIN, own: 5040 },
  { iv: '5m', step: 5 * MIN, own: 3984 },
  { iv: '15m', step: 15 * MIN, own: 3328 },
  { iv: '1h', step: 60 * MIN, own: 3752 },
  { iv: '4h', step: 240 * MIN, own: 3750 },
] as const
export type Frame = (typeof FRAMES)[number]['iv']

/** A lead: on one timeframe, a candle that closed up over `over` (in its usual moves) is followed by one that drifts by `size` of them. */
export type Lead = { iv: Frame; over: number; size: number }

/**
 * One price path as candles on every timeframe. Each finer timeframe covers the newest stretch, and the coarser ones
 * are made of its candles there, so all of them tell the same story, as on a real chart.
 */
export function madeUpMarket(seed: number, lead?: Lead): Record<Frame, Candle[]> {
  const rand = seededRandom(seed)
  const z = () => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand())
  let t = NOW - FRAMES.reduce((sum, f) => sum + f.own * f.step, 0)
  let p = 100
  // The lead's own candle, whichever timeframe the path is made on: when it began, its open, and whether it drifts.
  const lit = lead ? { step: FRAMES.find(f => f.iv === lead.iv)?.step ?? 0, usual: 0, at: -1, open: 100, isOn: false } : null
  if (lit) lit.usual = 0.006 * Math.sqrt(lit.step / (60 * MIN))
  const out = Object.fromEntries(FRAMES.map(f => [f.iv, [] as Candle[]])) as Record<Frame, Candle[]>
  for (let k = FRAMES.length - 1; k >= 0; k--) {
    const { iv, step, own } = FRAMES[k] as (typeof FRAMES)[number]
    // The usual move grows with the square root of the time a candle spans: 0.6% on 1h.
    const sd = 0.006 * Math.sqrt(step / (60 * MIN))
    for (let i = 0; i < own; i++) {
      const o = p
      let drift = 0
      if (lead && lit && step <= lit.step) {
        const at = Math.floor(t / lit.step) * lit.step
        if (at !== lit.at) {
          lit.isOn = lit.at >= 0 && Math.log(p / lit.open) > lead.over * lit.usual
          lit.at = at
          lit.open = p
        }
        // Spread over the finer candles it is made of, so the whole candle drifts by `size` of its usual moves.
        if (lit.isOn) drift = lead.size * lit.usual * (step / lit.step)
      }
      p *= Math.exp(sd * z() + drift)
      const c = { t, o, h: Math.max(o, p) * (1 + sd * 0.3 * rand()), l: Math.min(o, p) * (1 - sd * 0.3 * rand()), c: p, v: 1 }
      t += step
      out[iv].push(c)
      // The coarser timeframes: the candle this one lies in, begun or grown.
      for (let j = k + 1; j < FRAMES.length; j++) {
        const f = FRAMES[j] as (typeof FRAMES)[number]
        const at = Math.floor(c.t / f.step) * f.step
        const row = out[f.iv]
        const open = row.at(-1)
        if (open && open.t === at) {
          open.h = Math.max(open.h, c.h)
          open.l = Math.min(open.l, c.l)
          open.c = c.c
          open.v += 1
        } else row.push({ ...c, t: at })
      }
    }
  }
  return out
}

/** Candles as candleSnapshot sends them. */
export const asSent = (rows: readonly Candle[], coin: string, iv: string, step: number) => rows.map(k => ({ t: k.t, T: k.t + step - 1, s: coin, i: iv, o: String(k.o), c: String(k.c), h: String(k.h), l: String(k.l), v: String(k.v), n: 1 }))
