// The context line: a short note on the chart the member sees, sent beside each question they type to Claude
// (prompt.submit), so "is this a good place?" is read against the chart on screen. Off with /lab-chart context off.
// Pure: no `$`; register.tsx reads the atoms and calls it.

import type { Candle } from '../types'
import { glanceOf } from './glance'

export type ContextView = {
  coin: string
  /** The timeframe: 1m 5m 15m 1h 4h 1d 1w. */
  tf: string
  /** The chart's own candles (in practice also the hidden ones: only those up to `replayAt` are read). */
  candles: readonly Candle[]
  /** Looking back: the chart's own newest candles, for the three readings (they are about now, as the pane's tiles). */
  live?: readonly Candle[]
  /** Practice: the open time of the last candle shown; 0 is live. */
  replayAt: number
  /** Looking back: the words for the last candle in view ("15 Nov 09:00"); null is live. */
  backTo: string | null
  /** Numbers the desk could not read again just now: " as of 14:05 UTC"; '' or none while they are fresh. */
  asOf?: string
  studies: readonly string[]
  marks: number
  alerts: number
}

/** The line's most characters: about 300, so it costs little on every question. */
export const CONTEXT_MAX = 320

/**
 * "Lab desk chart on screen: BTC 1h, price 97,412 · Trend Up, Mood Calm (RSI 54), Range In the top third · indicators
 * ema 50, rsi 14 · 2 marks. chart_read has the numbers." In practice it names no later candle: only the ones shown are
 * read, and the line says so first.
 */
export function contextLine(v: ContextView, fmt: (n: number) => string): string {
  const shown = v.replayAt > 0 ? v.candles.filter(k => k.t <= v.replayAt) : v.candles
  const last = shown.at(-1)
  const isBack = v.replayAt === 0 && v.backTo !== null && v.live !== undefined
  const tiles = glanceOf(isBack && v.live ? v.live : shown)
  const parts = [
    `${v.coin} ${v.tf}${last ? `, price ${fmt(last.c)}${isBack || v.replayAt > 0 ? '' : (v.asOf ?? '')}` : ''}`,
    v.replayAt > 0 ? 'Practice (Replay) is on: the later candles are hidden from the member and from you, so never say what came next' : '',
    v.backTo ? `looking back to ${v.backTo} UTC, not live` : '',
    tiles ? `${isBack ? (v.asOf ? `${v.asOf.trim()} ` : 'now ') : ''}${tiles.map(t => `${t.label} ${t.value.replace(/\s*[▲▼]$/, '')}`).join(', ')}` : '',
    v.studies.length > 0 ? `indicators ${v.studies.join(', ')}` : '',
    v.marks > 0 ? `${v.marks} ${v.marks === 1 ? 'mark' : 'marks'}` : '',
    v.alerts > 0 ? `${v.alerts} ${v.alerts === 1 ? 'alert' : 'alerts'} waiting` : '',
  ].filter(x => x !== '')
  const line = `Lab desk chart on screen: ${parts.join(' · ')}. chart_read has the numbers.`
  return line.length > CONTEXT_MAX ? `${line.slice(0, CONTEXT_MAX - 1)}…` : line
}
