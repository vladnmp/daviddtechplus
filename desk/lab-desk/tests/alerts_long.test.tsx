// Kraken looked back at with longer candles: what 1.5.11 told with its shorter ones is told too.
import type { On } from 'claude-code'
import { expect, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import { NOW } from './fixtures'
import { brokers } from './fixtures-brokers'
import { rig } from './fixtures-r1'
import { START } from './fixtures-r2'
const M = 60_000, H = 60 * M, D = 24 * H
const LONG = { timeoutMs: 60_000 }
const KR = 'kraken:BTC/USD'
/** Kraken's newest 720 of each length; behind it Coinbase (`isBehind`) or nobody who answers. Touched for a minute at `touchAt`. */
function desk($: Engine, on: On, saved: Record<string, unknown>, touchAt: number, isBehind: boolean) {
  const now = () => r.clock.now() + r.pc.offMs
  const b = brokers(now)
  const high = (t: number, len: number) => (t < touchAt + M && touchAt < t + len ? 950_000 : 48_500)
  const get = (url: string) => {
    const u = new URL(url)
    if (/coinbase|binance|bybit/.test(u.host) && !(isBehind && /coinbase/.test(u.host))) return { status: 503, text: 'down' }
    if (/coinbase/.test(u.host) && /\/candles$/.test(u.pathname)) {
      const len = Number(u.searchParams.get('granularity')) * 1000
      const [from, to] = [Date.parse(u.searchParams.get('start') ?? ''), Math.min(now(), Date.parse(u.searchParams.get('end') ?? ''))]
      const rows: number[][] = []
      for (let t = Math.ceil(from / len) * len; t <= to; t += len) rows.push([t / 1000, 48_500, high(t, len), 48_500, 48_500, 1])
      return { status: 200, text: JSON.stringify(rows.reverse()) }
    }
    if (/kraken/.test(u.host) && /\/OHLC$/.test(u.pathname)) {
      const len = Number(u.searchParams.get('interval')) * M
      const rows: unknown[][] = []
      for (let t = Math.ceil((now() - 720 * len) / len) * len; t <= now(); t += len) rows.push([t / 1000, '48500', String(high(t, len)), '48500', '48500', '48500', '1', 3])
      return { status: 200, text: JSON.stringify({ error: [], result: { XBTCZUSD: rows, last: 1 } }) }
    }
    return b.get(url)
  }
  const r = rig($, on, { get, candles: () => [] }, { alertsSeenAt: NOW, ...saved })
  return r
}
const came = (d: { heard: { toasts: string[] } }) => d.heard.toasts.filter(t => /^Alert: .*Kraken got to 900,000/.test(t)).length
/** A quarter of an hour, four hours or a day begins at Q. */
const Q = Math.floor((NOW - 2 * D) / D) * D
const at = (set: number, last: number) => ({ alerts: [{ coin: KR, dir: 'above', price: 900_000, note: '', at: Q + set }], alertsSeenAt: Q + last })
async function opened(d: ReturnType<typeof desk>, $: Engine, gapFromQ: number): Promise<number> {
  d.pc.offMs = Q + gapFromQ - NOW
  await $.session.start(START)
  await d.beats(5)
  return came(d)
}
test('set a minute into a quarter of an hour, closed at 4, touched at 8, opened 59 hours on, nobody behind Kraken', LONG, async ($, on) => {
  const d = desk($, on, at(M, 4 * M), Q + 8 * M, false)
  expect(await opened(d, $, 59 * H)).toBe(1)
})
test('set at 0:01, closed at 0:30, touched at 1:30, opened 90 days on, Coinbase behind Kraken', LONG, async ($, on) => {
  const d = desk($, on, at(M, 30 * M), Q + 90 * M, true)
  expect(await opened(d, $, 90 * D)).toBe(1)
})
test('set at 0:01, closed at 0:30, touched at 8:30, opened 120 days on, Coinbase behind Kraken', LONG, async ($, on) => {
  const d = desk($, on, at(M, 30 * M), Q + 8.5 * H, true)
  expect(await opened(d, $, 120 * D)).toBe(1)
})
test('as the first, opened 58 hours on: told', LONG, async ($, on) => {
  const d = desk($, on, at(M, 4 * M), Q + 8 * M, false)
  expect(await opened(d, $, 58 * H)).toBe(1)
})
