// lab-desk: what could not be read, said as that and never as "nothing there". Pure.

import type { Candle } from '../types'

/** A series whose source did not answer in full just now: which one, and what is missing, in words (busyWords). */
export type BusySeries = { key: 'oi' | 'dvol' | 'vix'; name: string; what: string }

/** "VIX could not be read just now", "open interest was read only up to 2026-10-16": what the same ask in a minute may bring. */
export function busyWords(busy: readonly BusySeries[]): string {
  return [...new Set(busy.map(b => b.what))].map(what => `${busy.filter(b => b.what === what).map(b => b.name).join(', ')} ${what}`).join(', ')
}

/** The same as a sentence before a Next line: "Open interest was read only up to 14 Nov." */
export const busySaid = (busy: readonly BusySeries[]): string => `${busyWords(busy).replace(/^./, c => c.toUpperCase())}.`

/** The series a rule reads that no candle has a value of: why, in words, and whether the same ask in a minute may bring them. */
export type NoSeries = { why: string; isAgain: boolean; names: string }

/** A run held for it: what could not be read, that nothing was judged or counted (`so`), and the same ask, or another without it. */
export const heldSaid = (what: string, no: NoSeries, so: string, again: string, other: string): string => `${what}: ${no.why}, so ${so}.\n${no.isAgain ? again : `Next: ask Claude "${other} without ${no.names}"`}`

const ON_CANDLE = [['oi', 'oi', 'open interest'], ['dvol', 'dv', 'DVOL'], ['vix', 'vx', 'VIX']] as const

/**
 * The gauges and the open interest a rule reads (`used`) that stand on no candle at all: it would read as "it never
 * happened". Null when each has some, whatever is missing before, between or after.
 */
export function noSeries(extra: { candles: readonly Candle[]; busy: readonly BusySeries[]; cut: readonly string[] }, used: { oi: boolean; dvol: boolean; vix: boolean }): NoSeries | null {
  const none = ON_CANDLE.filter(([k, at]) => used[k] && !extra.candles.some(c => typeof c[at] === 'number'))
  if (none.length === 0) return null
  const names = none.map(x => x[2]).join(' and ')
  const busy = extra.busy.filter(b => none.some(([k]) => k === b.key))
  if (busy.length === none.length) return { why: busyWords(busy), isAgain: true, names }
  const lines = extra.cut.filter(line => none.some(([, , name]) => line.toLowerCase().includes(name.toLowerCase())))
  return { why: lines.join(' ').replace(/\.$/, '') || `${names} could not be read`, isAgain: busy.length > 0, names }
}
