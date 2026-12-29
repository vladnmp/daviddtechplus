// A broker that gives no price for good must not hold the time of the last check for days: the look back at the next open then reads hourly candles.
import type { On } from 'claude-code'
import { expect, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import { NOW } from './fixtures'
import { brokers } from './fixtures-brokers'
import { rig } from './fixtures-r1'
import { START } from './fixtures-r2'

const M = 60_000
const DAY = 24 * 60 * M
const flat = (now: number) => Array.from({ length: 30 }, (_, i) => Math.floor(now / M) * M - (29 - i) * M).map(t => ({ t, T: t + M - 1, s: 'BTC', i: '1m', o: '95000', c: '95000', h: '95000', l: '95000', v: '1', n: 1 }))
for (const [name, days] of [['a day and a half', 1.5], ['six days', 6]] as const)
  test(`Binance refuses for ${name}, BTC is checked all the same: the time of the last check moves on`, { timeoutMs: 60_000 }, async ($: Engine, on: On) => {
    const b = brokers(() => r.clock.now())
    const alert = (coin: string) => ({ coin, dir: 'above', price: 900_000, note: '', at: NOW - 60 * M })
    const r = rig($, on, { get: url => b.get(url), candles: () => flat(r.clock.now()) }, { alerts: [alert('BTC'), alert('binance:SOL/USDT')], alertsSeenAt: NOW })
    b.how.binance = { status: 403, text: 'no' }
    await $.session.start(START)
    await r.beats(2)
    r.pc.offMs = days * DAY
    await r.beats(4)
    expect((r.store.get('alertsSeenAt') as number) - NOW).toBeGreaterThan(days * DAY)
  })
