// Where practice starts: from a count of candles or a date, and what to say when the chart cannot start there. The
// start is never moved without a word.

import type { Candle } from '../types'
import { INTERVALS } from './data'
import { whenWords } from './reach'

/** The candles practice keeps before its start, so there is a chart to read. */
const BEFORE = 20

/** A typed date or time (UTC when no zone is written), or NaN. */
export const practiceTime = (w: string): number => Date.parse(/[zZ]$|[+-]\d\d:?\d\d$/.test(w) ? w : `${w.replace(' ', 'T')}Z`)

/** The shortest timeframe whose `held` candles reach back to `t` with room before it, or null. */
function reaches(t: number, now: number, held: number, step: number): string | null {
  return ['5m', '15m', '1h', '4h', '1d', '1w'].find(iv => (INTERVALS[iv] ?? 0) > step && now - t < (held - BEFORE - 1) * (INTERVALS[iv] ?? 0)) ?? null
}

/**
 * The candle practice starts at for what was asked ("" the usual `usual` candles back, "50", "2026-11-20 08:00"), with
 * the words for a start that is not the one asked for; or why it does not start. `command`: the chart command's name.
 */
export function practiceFrom(c: readonly Candle[], asked: string, interval: string, usual: number, now: number, command: string): { i: number; note: string } | { no: string } {
  const [last, isDaily, step] = [c.length - 1, /[dw]$/.test(interval), INTERVALS[interval] ?? 0]
  const oldest = whenWords((c[BEFORE] as Candle).t, isDaily, now)
  const w = asked.trim()
  if (w === '') return { i: Math.max(BEFORE, last - usual), note: '' }
  if (/^\d+$/.test(w)) {
    const n = Number(w)
    if (n < 1) return { no: `Practice starts 1 to ${last - BEFORE} candles back on this chart.\nNext: /${command} practice ${Math.min(usual, last - BEFORE)}` }
    if (n > last - BEFORE) return { i: BEFORE, note: `${n} candles back is further than this ${interval} chart goes, so practice starts at the oldest place it can, ${last - BEFORE} back.\n` }
    return { i: last - n, note: '' }
  }
  const t = practiceTime(w)
  if (!Number.isFinite(t)) return { no: `Practice (Replay) from where? /${command} practice (${usual} candles back), practice 50, or practice 2026-11-20 08:00 (UTC).` }
  if (t >= Math.max(now, (c[last] as Candle).t + step)) return { no: `${whenWords(t, isDaily, now)} has not come yet, and practice goes over candles that have closed.\nNext: /${command} practice ${Math.min(usual, last - BEFORE)}` }
  const i = c.findLastIndex(k => k.t <= t)
  if (i >= BEFORE) return { i: Math.min(last - 1, i), note: '' }
  const iv = reaches(t, now, c.length, step)
  return { i: BEFORE, note: `${whenWords(t, isDaily, now)} is before the ${interval} candles this chart holds, so practice starts at the oldest place it can, ${oldest}.${iv ? ` ${iv} candles go back that far: /${command} ${iv}, then the same practice again.` : ''}\n` }
}
