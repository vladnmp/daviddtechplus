// The last fixes of 1.5.6, one test each: the position reply has one wait, two windows with one address, a busy address
// never holds the alerts back, a check of another address, the price of now for a market, orders with no order type,
// a plan whose trade has closed, a fib in practice, the feed's link, and the load line.

import { expect, test } from 'claude-code/testing'

import { Meter, PEAK_MS, SOFT_CAP, loadLine } from '../hooks/budget'
import { autoFib } from '../hooks/marks'
import { typed } from './fixtures'
import { FEED, WALLET, gate } from './fixtures-r2'
import type { Desk } from './fixtures-y'
import { LONG, OTHER, STOP, T0, TAKE, desk, fill, posRow, stateOf, trigger } from './fixtures-y'

const LONG_RUN = { timeoutMs: 60_000 }
const flat = stateOf([])

/** Asks, and lets the clock go on until the reply is there: the reply and the ms it took (-1: none by `most`). */
async function timed(d: Desk, ask: () => Promise<string>, most = 14_000): Promise<[number, string]> {
  let text = ''
  void ask().then(t => (text = t))
  let ms = 0
  while (text === '' && ms < most) {
    await d.clock.advance(500)
    ms += 500
  }
  return [text === '' ? -1 : ms, text]
}

test('the position reply has one wait of 8 s: a market read that hangs leaves the position said, a position read that hangs says so', LONG_RUN, async ($, on) => {
  const d = await desk($, on, { plan: false })
  await d.clock.advance(11_000)
  const prices = gate()
  d.book.hold = b => (b.includes('metaAndAssetCtxs') ? prices.wait : undefined)
  const [ms, text] = await timed(d, () => d.trades({ position: true }))
  expect(ms).toBe(8_000)
  expect(text).toMatch(/^Your BTC long: 0\.25 BTC/)
  prices.open()
  await d.clock.advance(60_000)
  for (const wallet of [undefined, OTHER]) {
    const pair = gate()
    d.book.hold = b => (b.includes('clearinghouseState') ? pair.wait : undefined)
    await d.clock.advance(35_000)
    const [late, said] = await timed(d, () => d.trades({ position: true, ...(wallet ? { wallet } : {}) }))
    expect(late).toBeGreaterThan(0)
    expect(late).toBeLessThanOrEqual(8_000)
    // Their own: the last good read for two minutes, with its time (1.5.7); another address has none.
    expect(said).toMatch(wallet ? /^Could not read the position from Hyperliquid just now/ : /^Hyperliquid could not be read just now: this is from 14:\d\d:\d\d UTC\.\nYour BTC long: /)
    pair.open()
    await d.clock.advance(1_000)
  }
})

test('the address forgotten or changed in another window: this one stops reading it, tells nothing of it and writes nothing back', LONG_RUN, async ($, on) => {
  const d = await desk($, on, { plan: false })
  d.book.orders = []
  await d.clock.advance(35_000)
  // The other window keeps another address: this one follows.
  d.store.set('tvWallet', OTHER)
  await d.clock.advance(31_000)
  d.asked()
  await d.clock.advance(61_000)
  expect([...new Set(d.asked('clearinghouseState').map(b => b.user))]).toEqual([OTHER])
  // The other window forgets it, with what was told.
  d.store.set('tvWallet', '')
  d.store.delete('noStopTold')
  await d.clock.advance(31_000)
  d.asked()
  const told = d.toasts.length
  await d.clock.advance(180_000)
  expect(d.asked().filter(b => b.user !== undefined)).toEqual([])
  expect(d.toasts).toHaveLength(told)
  expect(d.store.has('noStopTold')).toBe(false)
  expect(await d.trades({ position: true })).toMatch(/address/)
})

test('an address with very many fills: looking for when its position opened never holds an alert back', LONG_RUN, async ($, on) => {
  const all: Record<string, unknown>[] = []
  const from = T0 - 89 * 86_400_000
  const n = 30_000
  for (let i = 0; i < n; i++) all.push(fill(i + 1, Math.floor(from + (i * 88.9 * 86_400_000) / n), '0.01', i % 2 ? '0.26' : '0.25', { side: i % 2 ? 'A' : 'B' }))
  const world = { fills: (_user: string, f: number, t: number) => all.filter(x => Number(x.time) >= f && Number(x.time) <= t).slice(0, 2000) }
  const d = await desk($, on, { plan: false, chart: false, wallet: false, store: { tvWallet: WALLET }, world })
  await $.command.run(typed('lab-alert', 'BTC above 60000'))
  await d.clock.advance(61_000)
  await d.chart({ coin: 'BTC', interval: '1h' })
  d.w.setPrice('BTC', 61_000)
  let s = 0
  while (!d.toasts.some(t => /Alert:/.test(t)) && s < 200) {
    await d.clock.advance(5_000)
    s += 5
  }
  expect(s).toBeLessThanOrEqual(35)
})

test('fills that lead to the position with no open trip: it opened before them, so they are read once and not again', LONG_RUN, async ($, on) => {
  const d = await desk($, on, { plan: false, chart: false, wallet: false, store: { tvWallet: WALLET } })
  d.book.joined = [fill(1, T0 - 7_200_000, '0.01', '0.25'), fill(2, T0 - 3_600_000, '0.01', '0.26', { side: 'A' })]
  await d.chart({ coin: 'BTC', interval: '1h' })
  await d.clock.advance(31_000)
  d.asked()
  await d.clock.advance(300_000)
  expect(d.asked('userFillsByTime')).toEqual([])
})

test('a check of another address with no plan is about the chart\'s coin, not about the member\'s own position', LONG_RUN, async ($, on) => {
  const d = await desk($, on, { plan: false })
  Object.assign(d.book, { main: stateOf([posRow('ETH', '1', '3000', null)]), orders: [] })
  await d.clock.advance(180_000)
  expect(await d.trades({ check: true })).toMatch(/^No plan drawn on ETH yet/)
  Object.assign(d.book, { main: LONG, orders: [STOP, TAKE] })
  expect(await d.trades({ check: true, wallet: OTHER })).toMatch(/^No plan drawn on BTC yet[^\n]*\n[^\n]*BTC long/)
})

test('a check about Gold with the chart on BTC reads the price of now, never one from up to a minute ago', LONG_RUN, async ($, on) => {
  const d = await desk($, on, { plan: false })
  Object.assign(d.book, { main: flat, xyz: stateOf([posRow('xyz:GOLD', '2', '4000', null)]), orders: [] })
  await d.chart({ coin: 'Gold' })
  await d.clock.advance(180_000)
  await d.chart({ coin: 'BTC' })
  await d.clock.advance(5_000)
  await d.trades({ check: true })
  const was = d.w.price('xyz:GOLD')
  d.w.setPrice('xyz:GOLD', was * 1.1)
  await d.clock.advance(45_000)
  d.asked()
  const text = await d.trades({ check: true })
  expect(d.asked('metaAndAssetCtxs').some(b => b.dex === 'xyz')).toBe(true)
  expect(text).toMatch(/^No plan drawn on Gold yet/)
  expect(text).toContain((was * 1.1).toLocaleString('en-US', { maximumFractionDigits: 1, minimumFractionDigits: 1 }))
})

test('a stop with no order type: the check says it could not read it, it never guesses (until 1.5.6 it sorted such a row by the price)', LONG_RUN, async ($, on) => {
  const d = await desk($, on, { plan: false })
  await d.chart({ coin: 'ETH', marks: [{ kind: 'plan', price: 3000, stop: 2900, take: 3300 }] })
  d.w.setPrice('ETH', 3200)
  await d.clock.advance(31_000)
  await d.chart({ coin: 'BTC' })
  Object.assign(d.book, { main: stateOf([posRow('ETH', '1', '3000', null)]), orders: [trigger('ETH', 'A', '3050', 'Stop Market', { orderType: undefined }), trigger('ETH', 'A', '3300', 'Take Profit Market')] })
  await d.clock.advance(11_000)
  d.book.hold = b => (b.includes('metaAndAssetCtxs') ? Promise.reject(new Error('net')) : undefined)
  const text = await d.trades({ check: true })
  expect(text).toMatch(/^Could not read your position from Hyperliquid just now\./)
  expect(text).not.toMatch(/No resting stop|Another take profit|3,050/)
})

test('a plan whose trade ran and closed: the check says what is there now, never that the plan has not started', LONG_RUN, async ($, on) => {
  const d = await desk($, on)
  expect(await d.trades({ check: true })).toMatch(/matches your plan/)
  Object.assign(d.book, { main: flat, orders: [] })
  await d.clock.advance(600_000)
  const text = await d.trades({ check: true })
  expect(text).toMatch(/^No open BTC position now, and no entry order waiting for your plan from 47,120\.\n/)
  expect(text).not.toMatch(/not started| yet/)
})

test('a fib over the recent swing is hidden in practice when its swing ends after the practice point', LONG_RUN, async ($, on) => {
  const at = (i: number, l: number, h: number) => ({ t: T0 + i * 3_600_000, o: l, h, l, c: h, v: 1 })
  expect(autoFib('BTC', [at(0, 10, 11), at(1, 11, 20), at(2, 5, 9)])).toMatchObject({ price: 20, price2: 5, t: T0 + 3_600_000, t2: T0 + 2 * 3_600_000 })
  const d = await desk($, on, { plan: false, wallet: false })
  await $.command.run(typed('lab-mark', 'fib'))
  expect(await d.read()).toMatch(/fib [\d,.]+ → /)
  await d.chart({ replay: '200' })
  expect(await d.read()).not.toMatch(/fib [\d,.]+ → /)
  await d.chart({ replay: 'off' })
  expect(await d.read()).toMatch(/fib [\d,.]+ → /)
})

test('the alerts link taken away in another window is not written back when an alert comes in', LONG_RUN, async ($, on) => {
  let alerts: unknown[] = []
  const d = await desk($, on, { plan: false, chart: false, wallet: false, store: { tvFeed: FEED }, world: { feed: () => ({ status: 200, body: { ok: true, alerts } }) } })
  await d.clock.advance(61_000)
  d.store.set('tvFeed', '')
  alerts = [{ id: '2', at: T0 + 90_000, name: 'dip', coin: 'BTC', interval: '1h', side: 'long', price: 47000 }]
  await d.clock.advance(120_000)
  // Switched off there, this window reads the old link no more and keeps nothing of it (1.5.7).
  expect(d.store.get('tvAlerts') ?? []).toEqual([])
  expect(d.store.get('tvFeed')).toBe('')
})

test('the load line never says a read waited beside a top that is under the cap', () => {
  const m = new Meter()
  m.add(700, 0)
  m.note(50_000)
  const now = 50_000 + PEAK_MS - 1
  expect(m.peak(now)).toBe(700)
  expect(m.peak(now)).toBeGreaterThan(SOFT_CAP)
  expect(loadLine(0, m.peak(now), true)).toMatch(/top 700 in the last 10 min\); background reads waited/)
  expect(m.peak(now + 1)).toBe(0)
})
