// The stamp of the last check stays where it is while an alert was not looked at.
import type { On } from 'claude-code'
import { expect, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import { NOW } from './fixtures'
import { brokers } from './fixtures-brokers'
import { rig } from './fixtures-r1'
import type { Ask, How } from './fixtures-r1'
import { START } from './fixtures-r2'

const M = 60_000
const at = NOW - 60 * M
const alert = (coin: string, more: object = {}) => ({ coin, dir: 'above', price: 900_000, note: '', at, ...more })
/** Hyperliquid's one-minute candles: flat, with 950,000 touched in the minute from `t`. */
const touched = (now: number, t: number) => Array.from({ length: 30 }, (_, i) => Math.floor(now / M) * M - (29 - i) * M).map(x => ({ t: x, T: x + M - 1, s: 'BTC', i: '1m', o: '95000', c: '95000', h: x === t ? '950000' : '95000', l: '95000', v: '1', n: 1 }))
function desk($: Engine, on: On, alerts: unknown[], touchAt: number) {
  const bad: { ask?: (a: Ask) => How } = {}
  const b = brokers(() => r.clock.now())
  const r = rig($, on, { get: url => b.get(url), candles: () => touched(r.clock.now(), touchAt) }, { alerts, alertsSeenAt: NOW })
  r.door.how = a => bad.ask?.(a) ?? null
  return Object.assign(r, { bad, b })
}
const LONG = { timeoutMs: 60_000 }
const beside: [string, unknown][] = [
  ['a price alert at Kraken', alert('kraken:BTC/USD')],
  ['a condition at Kraken', alert('kraken:BTC/USD', { price: 0, when: 'rsi < 1', interval: '1h' })],
  ['no other alert', null],
]
for (const [name, other] of beside)
  test(`touched while Hyperliquid asked to wait, beside ${name}: told once after the pause`, LONG, async ($, on) => {
    // Checks at 30 s and 60 s are well, the one at 90 s gets "too many requests", the one at 120 s is left out; touched from 120 s on.
    const d = desk($, on, [alert('BTC'), ...(other ? [other] : [])], NOW + 2 * M)
    await $.session.start(START)
    await d.beats(2)
    d.bad.ask = () => ({ status: 429, text: 'null' })
    await d.beats(1)
    d.bad.ask = undefined
    await d.beats(4)
    expect(d.heard.toasts.filter(t => /^Alert: BTC got to 900,000/.test(t)).length).toBe(1)
  })

test('without internet a level at a broker is told at the next open, whatever was checked meanwhile', LONG, async ($, on) => {
  // Touched four minutes after the start, while nothing could be read; closed, and opened again with all well.
  const d = desk($, on, [alert('kraken:BTC/USD', { price: 52_000 })], 0)
  await $.session.start(START)
  await d.beats(1)
  d.bad.ask = () => 'throw'
  d.b.how.kraken = { status: 503, text: 'down' }
  await d.beats(14)
  const kept = d.store.get('alertsAway') as Record<string, number> | undefined
  expect(Math.min(...Object.values(kept ?? {}), d.store.get('alertsSeenAt') as number)).toBe(NOW + 30_000)
})

test("only another broker's alert waits: Hyperliquid's \"too many requests\" slows the desk down, and the alert still comes", LONG, async ($, on) => {
  const d = desk($, on, [alert('kraken:BTC/USD')], 0)
  await $.session.start(START)
  await d.beats(2)
  d.bad.ask = () => ({ status: 429, text: 'null' })
  const before = d.w.fetches.length
  await d.beats(12)
  // Twelve checks without a pause ask twelve times and more.
  expect(d.w.fetches.slice(before).filter(x => x.startsWith('POST')).length).toBeLessThanOrEqual(8)
  d.b.up = 20
  await d.beats(2)
  expect(d.heard.toasts.filter(x => /^Alert: .*Kraken/.test(x)).length).toBe(1)
})
