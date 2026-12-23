// 1.5.6 L4: a closed minute with no trade yet, missing at the end of a live read, is written flat for the condition
// alerts (hooks/rows.ts flatTail, wired in whenCandles only). The history every test reads is never filled.

import { expect, mock, test } from 'claude-code/testing'

import type { On } from 'claude-code'
import type { Engine } from 'claude-code/testing'

import type { Candle } from '../types'
import { flatTail } from '../hooks/rows'
import { NOW, engine, typed } from './fixtures'

const M = 60_000

const row = (t: number, c: number): Candle => ({ t, o: c - 5, h: c + 10, l: c - 10, c, v: 3 })

test('flatTail: no gap leaves the candles as they are; a 2-minute tail gap gives 2 flat rows at the last close', () => {
  const rows = [row(NOW - 3 * M, 100), row(NOW - 2 * M, 101), row(NOW - M, 102)]
  // The last one closed at NOW: read 10 s later nothing is missing.
  expect(flatTail(rows, M, NOW + 10_000)).toEqual(rows)
  const read = NOW + 2 * M + 10_000
  expect(flatTail(rows, M, read)).toEqual([...rows, { t: NOW, o: 102, h: 102, l: 102, c: 102, v: 0 }, { t: NOW + M, o: 102, h: 102, l: 102, c: 102, v: 0 }])
  // A copy: the candles given are never changed.
  expect(rows).toHaveLength(3)
})

test('flatTail: a minute closed under 3 s before the read gets no row; a gap over maxRows gets none; inside rows are never touched', () => {
  const rows = [row(NOW - 2 * M, 100), row(NOW - M, 101)]
  // NOW's minute closed at NOW + M: 2 s after that is inside the grace, 3 s is not.
  expect(flatTail(rows, M, NOW + M + 2_000)).toHaveLength(2)
  expect(flatTail(rows, M, NOW + M + 3_000)).toHaveLength(3)
  // 61 minutes missing: the market paused, nothing is written (60 are).
  expect(flatTail(rows, M, NOW + 61 * M + 5_000)).toHaveLength(2)
  expect(flatTail(rows, M, NOW + 60 * M + 5_000)).toHaveLength(62)
  expect(flatTail(rows, M, NOW + 61 * M + 5_000, 3_000, 100)).toHaveLength(63)
  // A gap between rows stays a gap: only the tail is written.
  const holed = [row(NOW - 5 * M, 100), row(NOW - M, 104)]
  expect(flatTail(holed, M, NOW + 30_000)).toEqual(holed)
  expect(flatTail([], M, NOW)).toEqual([])
})

/** A 1m price path: near 95,000, then one trade at 97,000 in the 12:03 minute and none after it. */
function closeAt(t: number): number {
  return t < NOW + 3 * M ? 95_000 + 300 * Math.sin(t / M / 5) : 97_000
}

/**
 * candleSnapshot as Hyperliquid answers a live read at `now`: rows up to the minute of the last trade (12:03), the one
 * still forming included. A minute with no trade gets its flat row only after the next trade, so from 12:04 on the read
 * lacks the newest closed minutes.
 */
function liveRows(now: number): Record<string, unknown>[] {
  const last = Math.min(Math.floor(now / M) * M, NOW + 3 * M)
  const out: Record<string, unknown>[] = []
  for (let t = NOW - 400 * M; t <= last; t += M) {
    const c = closeAt(t)
    const o = closeAt(t - M)
    out.push({ t, T: t + M - 1, s: 'BTC', i: '1m', o: o.toFixed(1), c: c.toFixed(1), h: (Math.max(o, c) + 20).toFixed(1), l: (Math.min(o, c) - 20).toFixed(1), v: '4.5', n: 30 })
  }
  return out
}

/** A world on those candles, a quiet toast list, and the clock moved 10 s past 12:00. */
async function liveWorld($: Engine, on: On) {
  engine(on, { candles: () => liveRows(clock.now()) })
  const clock = mock.clock(on, { now: NOW })
  mock.store(on)
  const toasts: string[] = []
  on('ui.toast', (_, e) => {
    toasts.push(e.text)
    return { value: undefined }
  })
  on('ui.notify', () => ({ value: { isSent: true, channel: 'client' as const } }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await clock.advance(10_000)
  return { clock, toasts }
}

// ema 2 after the 12:03 close is near 96,333; with 12:04 written flat at 97,000 it is near 96,778. So the alert can come
// true only on the flat row: on the reads alone it never would in this walk.
const WHEN = 'BTC ema 2 > 96500 on 1m'

test('a 1m condition alert judges the flat row: the newest closed minute missing from the read, the alert says its close', { timeoutMs: 30_000 }, async ($, on) => {
  const { clock, toasts } = await liveWorld($, on)
  const set = (await $.command.run(typed('lab-alert', WHEN))).text ?? ''
  expect(set).toMatch(/^Alert set: BTC when ta\.ema\(close, 2\) > 96500 on 1m\. At the last 1m close: /)
  for (let k = 0; k < 7; k++) await clock.advance(30_000)
  // Up to 12:03:40 nothing: the 12:03 minute is still forming or just closed with ema 2 under 96,500.
  expect(toasts.filter(t => t.startsWith('Alert: '))).toEqual([])
  for (let k = 0; k < 4; k++) await clock.advance(30_000)
  // By 12:05:40 a read made past 12:05:03 lacks 12:04; written flat at 12:03's close, it is judged at the 12:05 close.
  const said = toasts.filter(t => t.startsWith('Alert: '))
  expect(said).toHaveLength(1)
  expect(said[0]).toMatch(/^Alert: BTC: ta\.ema\(close, 2\) > 96500 on 1m was true at the 12:05 close \(/)
})

/** The /lab-test reply at 12:05:40 on those candles, with the 1m alert judging (and filling) on the way or not. */
async function testReply($: Engine, on: On, isAlert: boolean): Promise<string> {
  const { clock, toasts } = await liveWorld($, on)
  if (isAlert) await $.command.run(typed('lab-alert', WHEN))
  for (let k = 0; k < 11; k++) await clock.advance(30_000)
  expect(toasts.filter(t => t.startsWith('Alert: '))).toHaveLength(isAlert ? 1 : 0)
  return (await $.command.run(typed('lab-test', 'BTC rsi < 45 exit rsi > 55 on 1m'))).text ?? ''
}

/** The reply of the world where the alert filled its tail, kept for the next test (the tests of a file run in order). */
let withAlert: string | null = null

test('negative: a 1m alert filling its tail leaves /lab-test as it is, byte for byte (1 of 2: with the alert)', { timeoutMs: 30_000 }, async ($, on) => {
  withAlert = await testReply($, on, true)
  expect(withAlert).toMatch(/^Test: /)
})

test('negative: a 1m alert filling its tail leaves /lab-test as it is, byte for byte (2 of 2: the row simply absent)', { timeoutMs: 30_000 }, async ($, on) => {
  const without = await testReply($, on, false)
  expect(without).toMatch(/^Test: /)
  expect(without).toBe(withAlert ?? 'the first half did not run')
})
