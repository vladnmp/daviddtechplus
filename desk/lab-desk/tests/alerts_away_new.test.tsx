// A second alert on the very coin whose broker is silent, closed at once and touched two minutes later.
import type { On } from 'claude-code'
import { expect, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import { NOW } from './fixtures'
import { brokers } from './fixtures-brokers'
import { rig } from './fixtures-r1'
import { START } from './fixtures-r2'
const M = 60_000, H = 60 * M
const LONG = { timeoutMs: 60_000 }
const CB = 'coinbase:ETH/USD'
const alert = (coin: string, price: number, at = NOW - H) => ({ coin, dir: 'above', price, note: '', at })
function desk($: Engine, on: On, saved: Record<string, unknown>, touchAt: number) {
  const b = brokers(() => r.clock.now() + r.pc.offMs)
  const get = (url: string) => {
    const u = new URL(url)
    if (!/coinbase/.test(u.host) || !/\/candles$/.test(u.pathname)) return b.get(url)
    const len = Number(u.searchParams.get('granularity')) * 1000
    const [from, to] = [Date.parse(u.searchParams.get('start') ?? ''), Math.min(r.clock.now() + r.pc.offMs, Date.parse(u.searchParams.get('end') ?? ''))]
    const rows: number[][] = []
    for (let t = Math.ceil(from / len) * len; t <= to; t += len) rows.push([t / 1000, 1500, t <= touchAt && touchAt < t + len ? 950_000 : 1500, 1500, 1500, 1])
    return { status: 200, text: JSON.stringify(rows.reverse()) }
  }
  const r = rig($, on, { get, candles: () => [] }, { alertsSeenAt: NOW, ...saved })
  return Object.assign(r, { b })
}
for (const [name, older] of [['beside an older one there', [alert(CB, 990_000)]], ['alone there', []]] as const)
  test(`a new alert on the silent broker's own coin, ${name}: told a day and a half on`, LONG, async ($, on) => {
    const d = desk($, on, { alerts: [...older, alert(CB, 900_000, NOW - 4 * M)], alertsSeenAt: NOW - 3.5 * M, ...(older.length ? { alertsAway: { [CB]: NOW - 8 * M } } : {}) }, NOW - 2 * M)
    await $.session.start(START)
    d.pc.offMs = 36 * H
    await d.beats(3)
    expect(d.heard.toasts.filter(t => /^Alert: .*Coinbase got to 900,000/.test(t)).length).toBe(1)
  })
