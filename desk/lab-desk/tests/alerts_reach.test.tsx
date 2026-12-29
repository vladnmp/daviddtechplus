// A silent broker's coin looked back at from an old place: what the last check would have shown is told too.
import type { On } from 'claude-code'
import { expect, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import { NOW } from './fixtures'
import { brokers } from './fixtures-brokers'
import { rig } from './fixtures-r1'
import { START } from './fixtures-r2'
const M = 60_000, H = 60 * M
const LONG = { timeoutMs: 60_000 }
const CB = 'coinbase:ETH/USD', KR = 'kraken:BTC/USD'
const alert = (coin: string, price: number, at: number) => ({ coin, dir: 'above', price, note: '', at })
function desk($: Engine, on: On, saved: Record<string, unknown>, touchAt: number) {
  const b = brokers(() => r.clock.now() + r.pc.offMs)
  const now = () => r.clock.now() + r.pc.offMs
  const high = (t: number, len: number, p: number) => (t <= touchAt && touchAt < t + len ? 950_000 : p)
  const get = (url: string) => {
    const u = new URL(url)
    if (/coinbase/.test(u.host) && /\/candles$/.test(u.pathname)) {
      const p = /BTC/.test(u.pathname) ? 48_500 : 1500
      const len = Number(u.searchParams.get('granularity')) * 1000
      const [from, to] = [Date.parse(u.searchParams.get('start') ?? ''), Math.min(now(), Date.parse(u.searchParams.get('end') ?? ''))]
      const rows: number[][] = []
      for (let t = Math.ceil(from / len) * len; t <= to; t += len) rows.push([t / 1000, p, high(t, len, p), p, p, 1])
      return { status: 200, text: JSON.stringify(rows.reverse()) }
    }
    if (/kraken/.test(u.host) && /\/OHLC$/.test(u.pathname)) {
      const len = Number(u.searchParams.get('interval')) * M
      const rows: unknown[][] = []
      for (let t = Math.ceil((now() - 720 * len) / len) * len; t <= now(); t += len) rows.push([t / 1000, '48500', String(high(t, len, 48_500)), '48500', '48500', '48500', '1', 3])
      return { status: 200, text: JSON.stringify({ error: [], result: { XBTCZUSD: rows, last: 1 } }) }
    }
    return b.get(url)
  }
  const r = rig($, on, { get, candles: () => [] }, { alertsSeenAt: NOW, ...saved })
  return Object.assign(r, { b })
}
const came = (d: { heard: { toasts: string[] } }, re: RegExp) => d.heard.toasts.filter(t => re.test(t)).length
test('a second alert, set after Coinbase was silent for a day: told 2.7 days on', LONG, async ($, on) => {
  const d = desk($, on, { alerts: [alert(CB, 990_000, NOW - 40 * H), alert(CB, 900_000, NOW - 4 * M)], alertsSeenAt: NOW - 3.5 * M, alertsAway: { [CB]: NOW - 24 * H } }, NOW - 2 * M)
  await $.session.start(START)
  d.pc.offMs = 65 * H
  await d.beats(3)
  expect(came(d, /^Alert: .*Coinbase got to 900,000/)).toBe(1)
})
test('one Kraken alert, Kraken silent for 19 minutes at closing, touched a minute later: told 3 days on', LONG, async ($, on) => {
  const d = desk($, on, { alerts: [alert(KR, 900_000, NOW - 40 * H)], alertsSeenAt: NOW - 3.5 * M, alertsAway: { [KR]: NOW - 22 * M } }, NOW - 2 * M)
  await $.session.start(START)
  d.pc.offMs = 72 * H
  await d.beats(4)
  expect(came(d, /^Alert: .*Kraken got to 900,000/)).toBe(1)
})
test('one Kraken alert, touched an hour after closing: told 14 hours on', LONG, async ($, on) => {
  const d = desk($, on, { alerts: [alert(KR, 900_000, NOW - 40 * H)], alertsSeenAt: NOW - 61 * M }, NOW - 2 * M)
  await $.session.start(START)
  d.pc.offMs = 14 * H
  await d.beats(4)
  expect(came(d, /^Alert: .*Kraken got to 900,000/)).toBe(1)
})
