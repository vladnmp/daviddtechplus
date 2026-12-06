// The chart at a glance: three plain-word tiles (Trend, Mood, Range) worked out from the candles on screen.
// No AI and no forecast: the same numbers anyone reads off the chart, said in words. In practice they see only the
// candles shown, so they never give the hidden ones away.

import type { Candle } from '../types'
import { compute, specsOf } from './indicators'

export type GlanceTone = 'success' | 'error' | 'warning' | null
/** The numbers a tile was worked out from, for Claude: the 50-candle average now and 10 candles ago, RSI, the 50-candle high and low. */
export type GlanceNums = { ema?: number; emaThen?: number; rsi?: number; hi?: number; lo?: number }
export type GlanceTile = { key: 'trend' | 'mood' | 'range'; label: string; value: string; tone: GlanceTone; why: string; nums?: GlanceNums }

/** Candles a glance needs: the 50-candle average and 10 candles of its slope. */
export const GLANCE_MIN = 60

const last = (xs: readonly (number | null | undefined)[]): number | null => {
  for (let i = xs.length - 1; i >= 0; i--) {
    const x = xs[i]
    if (typeof x === 'number' && Number.isFinite(x)) return x
  }
  return null
}

/** The three tiles, or null while there are too few candles. */
export function glanceOf(candles: readonly Candle[]): GlanceTile[] | null {
  if (candles.length < GLANCE_MIN) return null
  const close = candles[candles.length - 1]?.c
  if (close === undefined || !Number.isFinite(close)) return null
  const [emaSpec, rsiSpec] = specsOf(['ema 50', 'rsi 14'])
  if (!emaSpec || !rsiSpec) return null
  const ema = compute(emaSpec, candles).series[0]?.values ?? []
  const eNow = last(ema)
  const eThen = last(ema.slice(0, Math.max(0, ema.length - 10)))
  const rsi = last(compute(rsiSpec, candles).series[0]?.values ?? [])
  if (eNow === null || eThen === null || rsi === null) return null

  // A slope counts when the average moved at least half a usual candle-to-candle move over those 10 candles:
  // a flat market's tiny wobbles stay Sideways.
  const recentMoves = candles.slice(-51).map((k, i, a) => (i === 0 ? 0 : Math.abs(k.c - (a[i - 1] as Candle).c))).slice(1)
  const usual = recentMoves.reduce((a, b) => a + b, 0) / Math.max(1, recentMoves.length)
  const slope = eNow - eThen
  const isUp = close > eNow && slope > usual / 2
  const isDown = close < eNow && slope < -usual / 2
  const trend: GlanceTile = isUp
    ? { key: 'trend', label: 'Trend', value: 'Up ▲', tone: 'success', why: 'the price is above its 50-candle average, and the average is rising' }
    : isDown
      ? { key: 'trend', label: 'Trend', value: 'Down ▼', tone: 'error', why: 'the price is below its 50-candle average, and the average is falling' }
      : { key: 'trend', label: 'Trend', value: 'Sideways', tone: null, why: 'the 50-candle average is flat, or the price and the average point different ways' }

  const r = Math.round(rsi)
  const moodWord = r >= 70 ? 'Very strong' : r >= 60 ? 'Strong' : r > 40 ? 'Calm' : r > 30 ? 'Weak' : 'Very weak'
  const mood: GlanceTile = {
    key: 'mood',
    label: 'Mood',
    value: `${moodWord} (RSI ${r})`,
    tone: r >= 70 || r <= 30 ? 'warning' : null,
    why: r >= 70 ? 'RSI is 70 or over: the price rose fast and is stretched' : r <= 30 ? 'RSI is 30 or under: the price fell fast and is stretched' : r >= 60 ? 'RSI is 60 or over: recent candles rose more than they fell' : r <= 40 ? 'RSI is 40 or under: recent candles fell more than they rose' : 'RSI is between 40 and 60: no strong push either way',
  }

  const recent = candles.slice(-50)
  const hi = Math.max(...recent.map(c => c.h))
  const lo = Math.min(...recent.map(c => c.l))
  const p = hi > lo ? (close - lo) / (hi - lo) : 0.5
  // Thirds, said as thirds: "near the top" would overstate a price two thirds of the way up.
  const range: GlanceTile =
    p >= 2 / 3
      ? { key: 'range', label: 'Range', value: 'In the top third', tone: null, why: 'the price is in the top third of the last 50 candles' }
      : p <= 1 / 3
        ? { key: 'range', label: 'Range', value: 'In the bottom third', tone: null, why: 'the price is in the bottom third of the last 50 candles' }
        : { key: 'range', label: 'Range', value: 'In the middle', tone: null, why: 'the price is in the middle third of the last 50 candles' }

  return [{ ...trend, nums: { ema: eNow, emaThen: eThen } }, { ...mood, nums: { rsi } }, { ...range, nums: { hi, lo } }]
}
