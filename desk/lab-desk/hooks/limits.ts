// The whole numbers a run takes. One outside is said back with the nearest that runs, never swapped for another.

import { AHEAD_MAX } from './history'

const LIMITS = {
  hold: { from: 1, to: 1000, said: 'hold goes from 1 to 1,000 candles', next: (n: number) => `with hold ${n}` },
  ahead: { from: 1, to: AHEAD_MAX, said: `it looks 1 to ${AHEAD_MAX} candles ahead`, next: (n: number) => `${n} candle${n === 1 ? '' : 's'} ahead` },
  window: { from: 5, to: 200, said: 'a shape is 5 to 200 closes', next: (n: number) => `with a shape of ${n} closes` },
} as const

/** The reply to a number a run cannot take; null when it can, when none is given, or when it is no number. `run`: "Test"; `rule`: which of several rules said it. */
export function outOfRange(run: string, what: keyof typeof LIMITS, given: unknown, rule?: string): string | null {
  const n = given === undefined || given === null || String(given).trim() === '' ? NaN : Math.round(Number(given))
  const l = LIMITS[what]
  if (!Number.isFinite(n) || (n >= l.from && n <= l.to)) return null
  return `${run}: ${l.said}, so ${String(given).trim()}${rule ? ` (${rule.trim()})` : ''} can't run. Nothing ran${what === 'hold' ? ', so no try is counted' : ''}.\nNext: ask Claude "the same ${l.next(n < l.from ? l.from : l.to)}"`
}
