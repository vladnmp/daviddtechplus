// /lab-after on a series that starts later than the candles, stops before them or has a hole (1.5.6): the any-candle
// line counts only the candles where the condition can be told, as the cases do, and the header's dates are the first
// and the last of those. The averages still read every candle, and a condition on prices alone answers as before.

import { expect, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

import type { Candle } from '../types'
import { baseReturns, conditionWarmup, day, parseCondition, pct, spread } from '../hooks/history'
import { BANNED, H, NOW, rangeDesk, settled, typed } from './fixtures-c'

const D = 86_400_000
/** The first daily candle, and the first day DVOL has. */
const T0 = Date.UTC(2025, 5, 1)
const DVOL0 = Date.UTC(2026, 1, 10)
const AHEAD = 10

/** Daily candles: up 1% a day until DVOL starts, then a flat wave. */
const DAYS: Candle[] = []
for (let t = T0, c = 20_000; t + D <= NOW; t += D) {
  const k = (t - T0) / D
  const o = c
  c = t < DVOL0 ? c * 1.01 : c * (1 + Math.sin(k * 1.3) * 0.012)
  DAYS.push({ t, o, h: Math.max(o, c) * 1.002, l: Math.min(o, c) * 0.998, c, v: 10 })
}

/** Binance's daily candles and Deribit's DVOL (none before DVOL0, over 70 for 3 days of every 12). */
function get(url: string): { status: number; text: string } | undefined {
  const q = new URL(url).searchParams
  if (url.includes('deribit.com')) {
    const data: number[][] = []
    for (let s = DVOL0, k = 0; s <= Math.min(NOW, Number(q.get('end_timestamp'))); s += D, k++) if (s >= Number(q.get('start_timestamp'))) data.push([s, 60, 80, 50, k % 12 >= 9 ? 78 : 61])
    return { status: 200, text: JSON.stringify({ result: { data, continuation: null } }) }
  }
  const from = Number(q.get('startTime') ?? 0)
  if (url.includes('/klines')) return { status: 200, text: JSON.stringify(DAYS.filter(k => k.t >= from).slice(0, 1500).map(k => [k.t, String(k.o), String(k.h), String(k.l), String(k.c), '10', k.t + D - 1])) }
  if (url.includes('/fundingRate')) return { status: 200, text: '[]' }
  return undefined
}

const after = async ($: Engine, words: string) => String((await $.command.run(typed('lab-after', words))).text ?? '')
/** The any-candle line over the candles from `first` on. */
const anyLine = (first: number) => {
  const s = spread(baseReturns(DAYS, AHEAD, first))
  return `Any candle, ${AHEAD} on: median ${pct(s.median)}, up ${Math.round(s.up * 100)}% of the time.`
}
const indexOf = (date: string) => DAYS.findIndex(k => new Date(k.t).toISOString().slice(0, 10) === date)

test('DVOL starts long after the candles: the any-candle line and the date start with it', { timeoutMs: 60_000 }, async ($, on) => {
  await rangeDesk($, on, 'desktop', { get })
  const text = await after($, `BTC dvol > 70 on 1d deep`)
  // The desk's own line says from when DVOL counts; the header and the yardstick now start there too.
  const since = /Read: DVOL from (\d{4}-\d\d-\d\d); candles before that don't count for it\./.exec(text)?.[1] ?? ''
  expect(since.startsWith('2026-02-1')).toBe(true)
  const first = indexOf(since)
  expect(text).toMatch(new RegExp(`\\d\\d cases from ${since} 00:00 to `))
  expect(text).toContain(anyLine(first))
  // The years before it rose 1% a day: with them in, the line says something else entirely.
  expect(anyLine(0)).not.toBe(anyLine(first))
  expect(text).toContain('so this could be plain chance.')
  expect(text).not.toMatch(BANNED)
})

test('the averages keep every candle: a slow one with DVOL counts from the later of the two', { timeoutMs: 60_000 }, async ($, on) => {
  await rangeDesk($, on, 'desktop', { get })
  // SMA 100 on prices has settled long before DVOL starts, so DVOL's first day decides; its value there is a full one.
  const text = await after($, 'BTC dvol > 70 and close > sma 100 on 1d deep')
  const since = /Read: DVOL from (\S+);/.exec(text)?.[1] ?? ''
  expect(text).toContain(` from ${since} 00:00 to `)
  const first = indexOf(since)
  const sma = (i: number) => DAYS.slice(i - 99, i + 1).reduce((s, k) => s + k.c, 0) / 100
  const isOn = (i: number) => Math.round(((DAYS[i] as Candle).t - DVOL0) / D) % 12 >= 9 && (DAYS[i] as Candle).c > sma(i)
  let cases = 0
  for (let i = first, next = 0; i + AHEAD < DAYS.length; i++) if (isOn(i) && !(i > first && isOn(i - 1)) && i >= next) [cases, next] = [cases + 1, i + AHEAD]
  expect(text).toContain(` ${cases} case${cases === 1 ? '' : 's'} from `)
})

test('a condition on prices alone counts from where its averages settle, over every candle, as before', { timeoutMs: 60_000 }, async ($, on) => {
  await rangeDesk($, on, 'desktop', { get })
  const cond = parseCondition('close < sma 5')
  if ('error' in cond) throw new Error(cond.error)
  const warm = conditionWarmup(cond)
  const text = await after($, 'BTC close < sma 5 on 1d deep')
  expect(text).toContain(` from ${day((DAYS[warm] as Candle).t)} to `)
  expect(text).toContain(anyLine(warm))
})

// ---- Funding that stops partway, with a hole in it ------------------------------------------------------------------

/** 2,400 hourly candles; Hyperliquid has funding for the first 1,700 but for 200 in the middle, then answers busy. */
const HOURS = 2400
const KNOWN = 1700
const HOLE: [number, number] = [600, 800]
const T1 = NOW - HOURS * H
const hasFunding = (i: number) => i < KNOWN && (i < HOLE[0] || i >= HOLE[1])
/** A flat wave where funding is known; up steadily in the hole and after the last of it. */
const HRS: Candle[] = []
for (let i = 0, c = 20_000; i < HOURS; i++) {
  const o = c
  c = hasFunding(i) ? c * (1 + Math.sin(i * 1.3) * 0.004) : c * 1.001
  HRS.push({ t: T1 + i * H, o, h: Math.max(o, c) * 1.001, l: Math.min(o, c) * 0.999, c, v: 10 })
}
/** One page of funding (500 rows at most) from a time; null (busy) past the last it has. */
function funding(_coin: string, from: number): Record<string, unknown>[] | null {
  const rows: Record<string, unknown>[] = []
  for (let i = Math.max(0, Math.ceil((from - T1) / H)); i < KNOWN && rows.length < 500; i++) if (hasFunding(i)) rows.push({ coin: 'BTC', fundingRate: String(0.00002 * Math.sin(i / 7)), premium: '0', time: T1 + i * H + 40 })
  return rows.length > 0 ? rows : null
}
/** The any-candle line over the hours for which `isIn` holds, each to its close AHEAD hours later. */
const anyHours = (isIn: (i: number) => boolean) => {
  const s = spread(HRS.flatMap((k, i) => (isIn(i) && i + AHEAD < HOURS ? [(HRS[i + AHEAD] as Candle).c / k.c - 1] : [])))
  return `Any candle, ${AHEAD} on: median ${pct(s.median)}, up ${Math.round(s.up * 100)}% of the time.`
}

test('funding that stops partway, with a hole: the any-candle line and the dates keep to the candles that have it', { timeoutMs: 60_000 }, async ($, on) => {
  const w = await rangeDesk($, on, 'desktop', { funding, series: () => HRS })
  // The read waits half a second before it asks the busy page once more.
  const ask = async (words: string) => {
    let text = ''
    void after($, words).then(x => (text = x))
    for (let k = 0; k < 40 && text === ''; k++) {
      await settled(() => text !== '', 5)
      await w.clock.advance(200)
    }
    return text
  }
  const text = await ask('BTC funding > 10 on 1h')
  expect(text).toContain("Hyperliquid stopped answering before all funding was read, so the latest candles without it don't count.")
  expect(text).toContain(anyHours(hasFunding))
  // Counting the hours after the last funding, or the hole, says something else.
  expect(anyHours(() => true)).not.toBe(anyHours(hasFunding))
  expect(anyHours(i => i < KNOWN)).not.toBe(anyHours(hasFunding))
  // The header runs from the first to the last candle that has funding.
  expect(text).toContain(` cases from ${day(T1)} to ${day(T1 + (KNOWN - 1) * H)} UTC `)
  expect(text).toContain('so this could be plain chance.')
  expect(text).not.toMatch(BANNED)
  // With an average in the rule too, both start only once it has settled.
  const cond = parseCondition('funding > 10 and close > ema 20')
  if ('error' in cond) throw new Error(cond.error)
  const warm = conditionWarmup(cond)
  expect(warm).toBeGreaterThan(20)
  const slow = await ask('BTC funding > 10 and close > ema 20 on 1h')
  expect(slow).toContain(` cases from ${day(T1 + warm * H)} to ${day(T1 + (KNOWN - 1) * H)} UTC `)
  expect(slow).toContain(anyHours(i => i >= warm && hasFunding(i)))
})
