// An alert on another broker's coin is judged on that broker's prices, whatever Hyperliquid does meanwhile: a step
// of the desk sends members there when Hyperliquid is off. And it costs no request while all is well.

import type { On } from 'claude-code'
import { expect, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

import { NOW } from './fixtures'
import { brokers } from './fixtures-brokers'
import { rig } from './fixtures-r1'
import type { Ask, How } from './fixtures-r1'
import { START } from './fixtures-r2'

const farAlert = (coin = 'BTC') => ({ coin, dir: 'above', price: 900_000, note: '', at: NOW - 3_600_000 })
const FULL = {}
type Desk = ReturnType<typeof rig> & { bad: { ask?: (a: Ask) => How }; b: ReturnType<typeof brokers>; sent: () => string[] }
function desk($: Engine, on: On, _: object, kept: Record<string, unknown>): Desk {
  const bad: Desk['bad'] = {}
  const b = brokers(() => r.clock.now())
  const r = rig($, on, { get: url => b.get(url) }, kept)
  r.door.how = a => bad.ask?.(a) ?? null
  let seen = 0
  return Object.assign(r, { bad, b, sent: () => { const now = r.w.fetches.slice(seen); seen = r.w.fetches.length; return now } })
}

const LONG = { timeoutMs: 60_000 }
const KRAKEN = 'kraken:BTC/USD above 55000'
const start = async ($: Engine, on: On, how: (() => How) | null, home = false): Promise<Desk> => {
  const d = desk($, on, FULL, home ? { alerts: [farAlert()], alertsSeenAt: 0 } : {})
  if (how) d.bad.ask = how
  await $.session.start(START)
  await d.run('lab-chart', 'BTC kraken 1h')
  await d.run('lab-alert', KRAKEN)
  return d
}
const FAULTS: readonly (readonly [string, How])[] = [
  ['does not answer', { status: 503, text: 'null' }],
  ['breaks off', 'throw'],
  ['refuses the place', { status: 403, text: '{}' }],
  ['asks to wait', { status: 429, text: 'null' }],
  ['never ends', 'never'],
]
for (const [name, how] of FAULTS)
  for (const isFromStart of [false, true])
    test(`an alert at Kraken comes while Hyperliquid ${name}${isFromStart ? ' from the start' : ''}`, LONG, async ($, on) => {
      const d = await start($, on, isFromStart ? () => how : null, !isFromStart)
      await d.beats(2)
      d.bad.ask = () => how
      await d.beats(2)
      expect(d.heard.toasts.filter(t => /Kraken/.test(t))).toEqual([])
      d.b.up = 1.2
      await d.beats(1)
      await d.clock.advance(6_000)
      expect(d.heard.toasts.filter(t => /^Alert: .*Kraken/.test(t)).length).toBe(1)
      expect(d.heard.notes.filter(t => /Kraken/.test(t)).length).toBe(1)
      if (how === 'never') await d.endHung()
    })

test('while Hyperliquid is well one check of the alerts asks each source once', LONG, async ($, on) => {
  const d = desk($, on, FULL, { alerts: [farAlert(), farAlert('kraken:BTC/USD')], alertsSeenAt: 0 })
  await $.session.start(START)
  await d.beats(4)
  d.sent()
  const urls = d.b.urls.length
  await d.beats(4)
  expect(d.sent().filter(x => x.startsWith('POST')).length).toBeLessThanOrEqual(8)
  expect(d.b.urls.slice(urls).filter(u => u.includes('/Ticker')).length).toBe(4)
})
