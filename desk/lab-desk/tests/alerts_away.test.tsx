// A broker that is silent keeps a place of its own ("alertsAway"): the time of the last check moves on for all others, and
// what that broker's coin reached meanwhile is told at the next open.
import type { On } from 'claude-code'
import { expect, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import { NOW } from './fixtures'
import { brokers } from './fixtures-brokers'
import { rig } from './fixtures-r1'
import { START } from './fixtures-r2'

const M = 60_000
const H = 60 * M
const LONG = { timeoutMs: 60_000 }
const KR = 'kraken:BTC/USD'
const alert = (coin: string, price: number, at = NOW - H) => ({ coin, dir: 'above', price, note: '', at })
const STEP: Record<string, number> = { '1m': M, '5m': 5 * M, '15m': 15 * M, '1h': H }
/** Hyperliquid's newest 600 candles of the length asked: flat at 95,000, with 950,000 touched for a second at `t`. */
const candles = (now: number, iv: string, t: number) => {
  const len = STEP[iv] ?? H
  return Array.from({ length: 600 }, (_, i) => (Math.floor(now / len) - 599 + i) * len).map(x => ({ t: x, T: x + len - 1, s: 'BTC', i: iv, o: '95000', c: '95000', h: x <= t && t < x + len ? '950000' : '95000', l: '95000', v: '1', n: 1 }))
}
function desk($: Engine, on: On, saved: Record<string, unknown>, touchAt = 0) {
  let iv = '1h'
  const b = brokers(() => r.clock.now())
  const r = rig($, on, { get: url => b.get(url), candles: () => candles(r.clock.now() + r.pc.offMs, iv, touchAt) }, { alertsSeenAt: NOW, ...saved })
  r.door.how = a => ((iv = a.type === 'candleSnapshot' ? a.interval : iv), null)
  return Object.assign(r, { b })
}
const away = (d: { store: Map<string, unknown> }) => (d.store.get('alertsAway') ?? {}) as Record<string, number>

test('Kraken silent for some minutes: the last check moves on for BTC, Kraken keeps the place where it was last seen, and that note goes when Kraken answers', LONG, async ($, on) => {
  const d = desk($, on, { alerts: [alert(KR, 900_000), alert('BTC', 900_000)] })
  await $.session.start(START)
  await d.beats(1)
  d.b.how.kraken = { status: 503, text: 'down' }
  await d.beats(10)
  expect(d.store.get('alertsSeenAt')).toBe(NOW + 11 * 30_000)
  expect(away(d)).toEqual({ [KR]: NOW + 30_000 })
  delete d.b.how.kraken
  await d.beats(4)
  expect(away(d)).toEqual({})
})

test('opened again: what Kraken reached while it was silent and the desk was closed is told once, from its own place on', LONG, async ($, on) => {
  // Hyperliquid was checked until a moment ago, Kraken was last seen two hours ago; the price there is over the level all along.
  const d = desk($, on, { alerts: [alert(KR, 1_000, NOW - 3 * H), alert('BTC', 900_000)], alertsAway: { [KR]: NOW - 2 * H } })
  await $.session.start(START)
  await d.beats(3)
  expect(d.heard.toasts.filter(t => /Kraken/.test(t)).length).toBe(1)
  expect(away(d)).toEqual({})
})

test('a damaged note stops nothing: Kraken starts at the last check, BTC goes on', LONG, async ($, on) => {
  const d = desk($, on, { alerts: [alert(KR, 900_000), alert('BTC', 900_000)], alertsAway: { [KR]: 'x', foo: null } })
  d.b.how.kraken = { status: 503, text: 'down' }
  await $.session.start(START)
  await d.beats(3)
  expect(d.store.get('alertsSeenAt')).toBe(NOW + 90_000)
  expect(away(d)).toEqual({ [KR]: NOW })
})

test('a new alert set beside a silent broker, closed at once and touched two minutes later: told a day and a half on', LONG, async ($, on) => {
  const d = desk($, on, { alerts: [alert(KR, 900_000), alert('BTC', 900_000, NOW - 30_000)], alertsAway: { [KR]: NOW - 8 * M } }, NOW + 2 * M)
  await $.session.start(START)
  d.pc.offMs = 36 * H
  await d.beats(2)
  expect(d.heard.toasts.filter(t => /^Alert: BTC got to 900,000/.test(t)).length).toBe(1)
})

test('everything reset while Kraken is silent: the same alert set anew keeps a place of its own again', LONG, async ($, on) => {
  const d = desk($, on, { alerts: [alert(KR, 900_000), alert('BTC', 900_000)] })
  await $.session.start(START)
  await d.run('lab-chart', 'btc kraken 1h')
  await d.beats(1)
  d.b.how.kraken = { status: 503, text: 'down' }
  await d.beats(4)
  expect(Object.keys(away(d))).toEqual([KR])
  await d.run('lab-chart', 'reset everything')
  expect(d.store.has('alertsAway')).toBe(false)
  const setAt = d.clock.now()
  expect(await d.run('lab-alert', 'btc kraken above 900000')).toMatch(/^Alert set: BTC\/USD Kraken above 900,000/)
  await d.beats(4)
  expect(Object.keys(away(d))).toEqual([KR])
  expect(away(d)[KR] ?? 0).toBeGreaterThanOrEqual(setAt)
})
