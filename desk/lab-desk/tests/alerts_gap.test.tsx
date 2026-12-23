// What the desk missed while it was not checking (wider audit, 22 Dec 2026): a price reached at any minute of a gap is
// told, the first minutes too, and a condition alert on 1m judges every close however the checks fall.

import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

import type { On } from 'claude-code'

import type { PriceAlert } from '../types'
import { INTERVALS } from '../hooks/data'
import { NOW, engine, typed } from './fixtures'

const S = 1000
const M = 60 * S
const H = 60 * M
const D = 24 * H

type Spike = { t: number; ms: number; price: number }
type Ask = { interval: string; from: number; to: number }

/**
 * The desk on a market that is flat at 97,000 but for one spike. Candle reads answer the range asked, from Hyperliquid's
 * newest 5,000 of that interval only. `store` holds what an earlier session left.
 */
async function desk($: Engine, on: On, now: number, spike: Spike, store: Map<string, unknown>) {
  const asks: Ask[] = []
  const time = { now }
  /** What a price read does: wait a few ms, or fail. */
  const net = { wait: 0, isDown: false }
  const over = (t: number, len: number) => spike.t < t + len && spike.t + spike.ms > t
  engine(on, {
    delay: body => {
      if (body.includes('metaAndAssetCtxs')) {
        if (net.isDown) throw new Error('down')
        return net.wait > 0 ? clock.sleep(net.wait) : undefined
      }
      if (!body.includes('"candleSnapshot"')) return undefined
      const { req } = JSON.parse(body) as { req: { interval: string; startTime: number; endTime: number } }
      asks.push({ interval: req.interval, from: req.startTime, to: req.endTime })
      return undefined
    },
    candles: coin => {
      const { interval, from, to } = asks.at(-1) as Ask
      const len = INTERVALS[interval] ?? H
      const rows: Record<string, unknown>[] = []
      const first = Math.max(Math.ceil(from / len) * len, (Math.floor(time.now / len) - 4999) * len)
      for (let t = first; t <= Math.min(to, time.now); t += len) rows.push({ t, T: t + len - 1, s: coin, i: interval, o: '97000', c: '97000', l: '96990', h: String(over(t, len) ? spike.price : 97_010), v: '1', n: 5 })
      return rows
    },
  }).setPrice('BTC', 97_000)
  const clock = mock.clock(on, { now })
  const toasts: string[] = []
  on('store.get', (_, e) => ({ value: store.get(e.key) }))
  on('store.set', (_, e) => (store.set(e.key, e.value), { value: undefined }))
  on('store.delete', (_, e) => (store.delete(e.key), { value: undefined }))
  on('store.keys', () => ({ value: [...store.keys()] }))
  on('ui.toast', (_, e) => (toasts.push(e.text), { value: undefined }))
  on('ui.notify', () => ({ value: { isSent: true, channel: 'client' as const } }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  return {
    asks,
    net,
    pass: async (ms: number) => {
      time.now += ms
      await clock.advance(ms)
    },
    told: () => toasts.filter(t => t.startsWith('Alert:')),
    run: async (command: string, args: string) => String((await $.command.run(typed(command, args))).text ?? ''),
  }
}

const above = (at: number): PriceAlert => ({ coin: 'BTC', dir: 'above', price: 98_000, note: '', at })
const clockOf = (t: number) => new Date(t).toISOString().slice(11, 16)

/** Closed for `gap`, the price reached for 40 seconds `after` the last check, which was 23 s into a minute; the reads it takes. */
const CLOSED: [string, number, number, string[]][] = [
  ['90 seconds, reached after 20', 90 * S, 20 * S, ['1m']],
  ['4 minutes, reached after 1', 4 * M, 1 * M, ['1m']],
  ['4 minutes, reached after 3', 4 * M, 3 * M, ['1m']],
  ['12 minutes, reached after 1', 12 * M, 1 * M, ['1m']],
  ['an hour, reached after 2 minutes', H, 2 * M, ['1m']],
  ['an hour, reached after 20 minutes', H, 20 * M, ['1m']],
  ['23 hours, reached after 2 minutes', 23 * H, 2 * M, ['1m']],
  ['3 days, reached after 2 minutes', 3 * D, 2 * M, ['5m', '1m']],
  ['10 days, reached after 12 minutes', 10 * D, 12 * M, ['1h', '5m']],
  ['30 days, reached after 25 minutes', 30 * D, 25 * M, ['1h', '15m']],
  // Past what Hyperliquid keeps of the finer ones: hours only, and nothing more is asked.
  ['60 days, reached after 5 hours', 60 * D, 5 * H, ['1h']],
]
CLOSED.forEach(([name, gap, after, reads], k) => {
  test(`closed ${name}: told at the next open`, { timeoutMs: 60_000 }, async ($, on) => {
    // Its own day, so no read kept from another case is used; 31 minutes past, so the last check falls inside every candle.
    const now = NOW + k * 7 * D + 31 * M
    const seen = Math.floor((now - gap) / M) * M + 23 * S
    const store = new Map<string, unknown>([['alerts', [above(seen - 5 * H)]], ['alertsSeenAt', seen]])
    const d = await desk($, on, now, { t: seen + after, ms: 40 * S, price: 98_500 }, store)
    await d.pass(31 * S)
    expect(d.told()).toHaveLength(1)
    expect(d.told()[0]).toMatch(/^Alert: BTC got to 98,000 while the desk was not checking \(/)
    // The minute the reach began, or the next one when the minute of the last check is all it had left.
    if (reads.includes('1m')) expect(d.told()[0]).toContain(`about ${clockOf(seen + after)} UTC`)
    expect(d.asks.map(x => x.interval)).toEqual(reads)
    expect(store.get('alerts')).toEqual([])
    expect(store.get('alertsSeenAt') as number).toBeGreaterThan(now)
  })
})

/** Reached before the last check, or before the alert was set: never told as if it came after. */
const OLD: [string, number, number, number][] = [
  ['an hour closed, reached 3 minutes before the last check', H, -3 * M, 5 * H],
  ['an hour closed, set in the very minute of the last check and reached before that', H, -18 * S, 5 * S],
  ['10 days closed, reached 20 minutes before the last check in the same hour', 10 * D, -20 * M, 5 * H],
]
OLD.forEach(([name, gap, after, setBack], k) => {
  test(`${name}: nothing is told`, { timeoutMs: 60_000 }, async ($, on) => {
    const now = NOW + (k + 20) * 7 * D + 31 * M
    const seen = Math.floor((now - gap) / M) * M + 23 * S
    const store = new Map<string, unknown>([['alerts', [above(seen - setBack)]], ['alertsSeenAt', seen]])
    const d = await desk($, on, now, { t: seen + after, ms: 10 * S, price: 98_500 }, store)
    await d.pass(31 * S)
    expect({ told: d.told(), waits: (store.get('alerts') as unknown[]).length }).toEqual({ told: [], waits: 1 })
  })
})

test('a 4-minute practice round: a price reached in its first minute is told once live again', { timeoutMs: 60_000 }, async ($, on) => {
  const now = NOW + 30 * 7 * D + 23 * S
  const store = new Map<string, unknown>()
  const d = await desk($, on, now, { t: now + 100 * S, ms: 40 * S, price: 98_500 }, store)
  await d.run('lab-chart', 'BTC 1h')
  await d.run('lab-alert', 'BTC above 98000')
  await d.pass(61 * S)
  await d.run('lab-chart', 'replay 20')
  for (let i = 0; i < 8; i++) await d.pass(30 * S)
  expect(d.told()).toEqual([])
  await d.run('lab-chart', 'replay off')
  await d.pass(31 * S)
  expect(d.told()).toHaveLength(1)
  expect(d.told()[0]).toMatch(/^Alert: BTC got to 98,000 while the desk was not checking \(.*about \d\d:0[12] UTC\)\. Now 97,000\.$/)
})

test('two gaps of just under a minute: the second is read anew, never from the candles kept for the first', { timeoutMs: 60_000 }, async ($, on) => {
  const now = NOW + 36 * 7 * D + 13 * S
  const spike: Spike = { t: Infinity, ms: 5 * S, price: 98_500 }
  const store = new Map<string, unknown>([['alerts', [above(now - 5 * H)]], ['alertsSeenAt', now - 25 * S]])
  const d = await desk($, on, now, spike, store)
  // Read 55 s after the last check; the next check fails, and the one after it comes a few ms under a minute after the first.
  d.net.wait = 20
  await d.pass(31 * S)
  expect(d.asks).toHaveLength(1)
  d.net.isDown = true
  await d.pass(30 * S)
  Object.assign(d.net, { wait: 3, isDown: false })
  spike.t = now + 55 * S
  await d.pass(30 * S)
  expect(d.told()).toHaveLength(1)
})

test('checked every 30 s as usual, a little late now and then: no candles are read', { timeoutMs: 60_000 }, async ($, on) => {
  const now = NOW + 32 * 7 * D
  const d = await desk($, on, now, { t: 0, ms: 0, price: 0 }, new Map())
  await d.run('lab-alert', 'BTC above 98000')
  for (let i = 0; i < 20; i++) await d.pass((i % 5) * 700 + 30 * S)
  expect(d.asks).toEqual([])
})

test('a condition alert on 1m: a close that lasts one minute is told wherever the checks fall', { timeoutMs: 180_000 }, async ($, on) => {
  // Two checks are 60 s apart but for the few ms the price read before them takes, so a candle read kept 60 s was now and
  // then still kept at the second one, and the next came at 90 s: a cross that held for the close between was never judged.
  const now = NOW + 40 * 7 * D + 7 * S
  const crosses = new Set<number>()
  let last: Ask = { interval: '1m', from: 0, to: 0 }
  let nth = 0
  engine(on, {
    delay: body => {
      if (body.includes('metaAndAssetCtxs')) return clock.sleep(1 + ((nth++ * 7) % 11))
      if (!body.includes('"candleSnapshot"')) return undefined
      const { req } = JSON.parse(body) as { req: { interval: string; startTime: number; endTime: number } }
      last = { interval: req.interval, from: req.startTime, to: req.endTime }
      return undefined
    },
    candles: coin => {
      const rows: Record<string, unknown>[] = []
      for (let t = Math.ceil(last.from / M) * M; t <= last.to; t += M) {
        const c = crosses.has(t) ? 98_500 : 97_000
        rows.push({ t, T: t + M - 1, s: coin, i: '1m', o: '97000', c: String(c), l: '96990', h: String(c + 10), v: '1', n: 5 })
      }
      return rows
    },
  }).setPrice('BTC', 97_000)
  const clock = mock.clock(on, { now })
  mock.store(on)
  const toasts: string[] = []
  on('ui.toast', (_, e) => (toasts.push(e.text), { value: undefined }))
  on('ui.notify', () => ({ value: { isSent: true, channel: 'client' as const } }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const run = async (args: string) => {
    const said = $.command.run(typed('lab-alert', args))
    await clock.advance(200)
    return String((await said).text ?? '')
  }
  expect(await run('BTC above 200000')).toMatch(/^Alert set: /)
  const missed: number[] = []
  let time = now + 200
  for (let round = 0; round < 24; round++) {
    toasts.length = 0
    expect(await run('BTC close crosses above 98000 on 1m')).toMatch(/^Alert set: /)
    time += 200
    crosses.add((Math.floor(time / M) + 3 + (round % 4)) * M)
    await clock.advance(8 * M)
    time += 8 * M
    if (!toasts.some(t => t.startsWith('Alert:'))) {
      missed.push(round)
      await run('remove 2')
      time += 200
    }
  }
  expect(missed).toEqual([])
})
