// 1.5.7, where the reader of the open trades (R2) meets what R1 made: this PC's clock set back, Hyperliquid with too many
// requests, the desk's own limit of reads, practice and a reset.
import type { On } from 'claude-code'
import { expect, test } from 'claude-code/testing'

import { SOFT_CAP, weightOf } from '../hooks/budget'
import { INFO_URL } from '../hooks/data'
import { NOW, typed } from './fixtures'
import { H, LONG, MIN, MINE, desk, fill, itsStop, opened, short } from './fixtures-account'
import { FILE, rawState } from './fixtures-live'
import { posRow, stopRow } from './fixtures-r2'

const DAY = { ...LONG, timeoutMs: 300_000, options: { forecast: 'off' } }
type Desk = Awaited<ReturnType<typeof desk>>
const noStop = (d: Desk) => d.s.toasts.filter(t => /no stop on Hyperliquid/.test(t))
const mine = (d: Desk, from = 0) => d.asked.slice(from).filter(a => (MINE as readonly string[]).includes(a.type))

// ---- this PC's clock set back ----------------------------------------------------------------------------------------

for (const [name, back] of [['two hours', 2 * H], ['a minute', MIN]] as const)
  test(`the clock set back ${name}: the open trades are read on, a new one without a stop is told, one that closed goes`, DAY, async ($, on) => {
    const d = await desk($, on)
    await d.beats(12)
    expect(d.row('BTC')).toMatchObject({ state: 'open', since: NOW - 2 * H })
    d.sleep(-back)
    const from = d.now()
    const n = d.asked.length
    d.b.pos = [short(), posRow('ETH', '1', '3400')]
    await d.beats(2)
    // In the list at the first looks; when a trade was opened is Hyperliquid's time and does not move with this PC's clock.
    expect(d.row('ETH')).toMatchObject({ state: 'open' })
    expect(d.row('BTC')).toMatchObject({ state: 'open', stop: { is: 'stop' }, since: NOW - 2 * H })
    while (noStop(d).length === 0 && d.now() - from < 5 * MIN) await d.beats(1)
    expect(noStop(d)).toEqual(['Your ETH long has no stop on Hyperliquid.'])
    expect(d.now() - from).toBeGreaterThanOrEqual(2 * MIN)
    // At its usual pace, not in a hurry and not at rest.
    const looks = (d.now() - from) / 10_000
    expect(mine(d, n).filter(a => a.type === 'clearinghouseState' && a.dex === '').length).toBeGreaterThanOrEqual(looks - 1)
    expect(mine(d, n).filter(a => a.type === 'clearinghouseState' && a.dex === '').length).toBeLessThanOrEqual(looks + 2)
    expect(await d.readTool()).not.toMatch(/Position not read/)
    // Closed by its stop: it goes from the open ones, and stays ten minutes as closed, not two hours.
    Object.assign(d.b, { pos: [posRow('ETH', '1', '3400')], orders: [], fills: [opened, fill({ time: d.now() + 1_000 })] })
    await d.beats(3)
    expect(d.row('BTC')).toMatchObject({ state: 'closed' })
    await d.beats(62)
    expect(d.row('BTC')).toBe(null)
    expect(noStop(d)).toHaveLength(1)
  })

test('the clock set back while the read of the trades is on its way: its late answer does not stand for two hours', DAY, async ($, on) => {
  const held: (() => void)[] = []
  let isHeld = false
  const d = await desk($, on, { delay: body => (isHeld && /clearinghouseState|frontendOpenOrders|userFills/.test(body) ? new Promise<void>(go => held.push(go)) : undefined) })
  await d.beats(12)
  // The look goes out on the old clock; its answers come on the new one.
  isHeld = true
  await d.beats(1)
  expect(held.length).toBeGreaterThan(0)
  d.sleep(-2 * H)
  await d.clock.advance(3_000)
  isHeld = false
  held.splice(0).forEach(go => go())
  await d.clock.advance(7_000)
  d.b.pos = [posRow('ETH', '1', '3400')]
  d.b.fills = [opened, fill({ time: d.now() + 1_000 })]
  await d.beats(6)
  expect(d.row('ETH')).toMatchObject({ state: 'open' })
  expect(d.row('BTC')).toMatchObject({ state: 'closed' })
  expect(d.list()?.positions).toEqual({ state: 'ok', okAt: 0, kind: null })
})

test('the clock set back: the member asks for the position now and gets it as it is now', DAY, async ($, on) => {
  const d = await desk($, on)
  await d.beats(12)
  expect(await d.position()).toContain('BTC short')
  d.sleep(-2 * H)
  d.b.pos = [posRow('BTC', '0.05', '97000')]
  await d.beats(4)
  expect(await d.position()).toMatch(/BTC long: 0\.05/)
})

test('the clock set back with no chart open: the member’s own program started after it is found within a minute', DAY, async ($, on) => {
  const file = { text: null as string | null }
  on('fs.stat', (_, e, next) => {
    if (!e.path.replaceAll('\\', '/').endsWith(FILE)) return next(e)
    return (file.text === null ? { deny: `stat ${e.path} failed: ENOENT` } : { value: { kind: 'file' as const, isLink: false, size: file.text.length, mtimeMs: 1 } }) as never
  })
  on('fs.read', (_, e, next) => (file.text !== null && e.path.replaceAll('\\', '/').endsWith(FILE) ? { value: file.text } : next(e)))
  const feeds: unknown[] = []
  on('state.set', { plugin: 'lab-desk', key: 'liveFeed' }, (_, e, next) => (feeds.push((e as unknown as { value: { value: unknown } }).value.value), next(e)))
  const d = await desk($, on)
  await d.beats(12)
  d.sleep(-2 * H)
  await d.beats(1)
  expect(feeds.filter(x => x !== null)).toEqual([])
  file.text = JSON.stringify(rawState(d.now() + MIN))
  await d.beats(6)
  expect(feeds.at(-1)).toMatchObject({ isRunning: true })
})

// ---- the desk’s own limit, and Hyperliquid’s -----------------------------------------------------------------------------

const STEP: Record<string, number> = { '1m': MIN, '5m': 5 * MIN, '15m': 15 * MIN, '1h': H }
type Ask = { type: string; dex: string; at: number; weight: number; isGood: boolean; interval: string }

/** Hyperliquid with a limit of its own a minute (`limit`; over it it answers `refusal`), and as many candles as were asked for. */
function hyperliquid(on: On) {
  const h = { limit: Infinity, refusal: 429, asks: [] as Ask[], now: () => NOW as number }
  on('http.fetch', { url: INFO_URL }, async (_, e, next) => {
    const o = JSON.parse(typeof e.init?.body === 'string' ? e.init.body : '{}') as { type: string; dex?: string; req?: { coin: string; interval: string; startTime: number; endTime: number } }
    const at = h.now()
    const step = STEP[o.req?.interval ?? ''] ?? H
    const rows = o.type === 'candleSnapshot' && o.req ? Math.floor((Math.min(o.req.endTime, at) - o.req.startTime) / step) + 1 : 0
    const weight = weightOf(o.type, rows)
    const isGood = h.asks.filter(a => a.isGood && at - a.at < MIN).reduce((sum, a) => sum + a.weight, 0) + weight <= h.limit
    h.asks.push({ type: o.type, dex: o.dex ?? '', at, weight, isGood, interval: o.req?.interval ?? '' })
    if (!isGood) return { value: { status: h.refusal, ok: false, headers: {}, text: 'null' } }
    if (o.type !== 'candleSnapshot') return next(e)
    const last = Math.floor(at / step) * step
    const text = JSON.stringify(Array.from({ length: rows }, (_, i) => {
      const t = last - (rows - 1 - i) * step
      return { t, T: t + step - 1, s: o.req?.coin, i: o.req?.interval, o: '97005', c: String(97000 + (i % 2) * 10), h: '97020', l: '96980', v: '1', n: 1 }
    }))
    return { value: { status: 200, ok: true, headers: {}, text } }
  })
  return h
}
/** A BTC short and a Gold long with their stops, a 1m chart, a full watchlist and ten alerts (the most there are), some on candles. */
async function full($: Parameters<typeof desk>[0], on: On) {
  const h = hyperliquid(on)
  const d = await desk($, on, { xyzPos: [posRow('GOLD', '1', '3800')], xyzOrders: [stopRow('GOLD', 'A', '3700')] })
  h.now = d.now
  await $.command.run(typed('lab-chart', 'BTC 1m'))
  await $.command.run(typed('lab-watch', 'BTC ETH SOL GOLD NVDA HYPE'))
  for (const a of ['BTC rsi < 1 on 1m', 'ETH close > ema 200 and rsi < 1 on 5m', 'SOL rsi < 1 on 15m', 'BTC 200000', 'ETH 200000', 'SOL 200000', 'HYPE 200000', 'GOLD 900000', 'NVDA 900000', 'kPEPE 5'])
    expect((await $.command.run(typed('lab-alert', a))).text).toMatch(/^Alert set/)
  await d.beats(18)
  return { h, d }
}

test('all of it at once: ten alerts, a 1m chart, the watchlist and a trade on a market stay under the desk’s own limit; nothing waits', DAY, async ($, on) => {
  const { h, d } = await full($, on)
  const from = d.now()
  await d.beats(30)
  const mineNow = h.asks.filter(a => a.at > from)
  const top = Math.max(...mineNow.map(a => h.asks.filter(x => x.at <= a.at && a.at - x.at < MIN).reduce((sum, x) => sum + x.weight, 0)))
  expect(top).toBeLessThan(SOFT_CAP)
  const of = (type: string, dex: string) => mineNow.filter(a => a.type === type && a.dex === dex).length
  // Five minutes: the positions every 10 s, the orders every 30 s, on both dexes.
  for (const dex of ['', 'xyz']) expect([of('clearinghouseState', dex), of('frontendOpenOrders', dex)]).toEqual([30, 10])
  expect(await d.readTool()).not.toMatch(/background reads waited|not read since|not checked since/)
})

for (const limit of [400, 300, 200, 120])
  test(`Hyperliquid gives this PC only ${limit} a minute: the trades and their stops come before the chart, and the chart goes on`, DAY, async ($, on) => {
    const { h, d } = await full($, on)
    h.limit = limit
    await d.beats(6)
    const from = d.now()
    // The stop of the Gold trade is gone.
    d.b.xyzOrders = []
    while (noStop(d).length === 0 && d.now() - from < 15 * MIN) await d.beats(1)
    expect(noStop(d)).toEqual(['Your Gold long has no stop on Hyperliquid.'])
    expect(d.now() - from).toBeLessThanOrEqual(5 * MIN)
    await d.beats(Math.max(0, 90 - (d.now() - from) / 10_000))
    const good = (is: (a: Ask) => boolean) => h.asks.filter(a => a.at > from && a.isGood && is(a)).map(a => a.at)
    const wait = (at: number[]) => Math.max(...[...at, d.now()].map((x, i) => x - (at[i - 1] ?? from)))
    // Never long without a good read of the orders of either dex; the chart is slower, not still, and says what it waits for.
    for (const dex of ['', 'xyz']) expect(wait(good(a => a.type === 'frontendOpenOrders' && a.dex === dex))).toBeLessThanOrEqual(3 * MIN)
    expect(good(a => a.type === 'candleSnapshot' && a.interval === '1m').length).toBeGreaterThanOrEqual(3)
    expect(d.w.statuses.some(s => /\bstale\b/i.test(s ?? ''))).toBe(true)
  })

for (const [refusal, words] of [[429, 'Hyperliquid asked us to wait'], [403, 'Hyperliquid refuses requests from here. Waiting does not help'], [503, 'Hyperliquid did not answer']] as const)
  test(`every read ends in ${refusal}: the line of the position gives the same reason as the line of the alerts`, DAY, async ($, on) => {
    const h = hyperliquid(on)
    const d = await desk($, on)
    h.now = d.now
    await $.command.run(typed('lab-alert', 'BTC 200000'))
    await d.beats(6)
    Object.assign(h, { limit: 0, refusal })
    await d.beats(24)
    const said = await d.readTool()
    expect(said).toMatch(new RegExp(`^Alerts not checked since .*: ${words}`, 'm'))
    expect(said).toMatch(new RegExp(`^Position not read since .*: ${words}\\.$`, 'm'))
  })

test('the positions come in a form nobody can read while the orders do not come: the line speaks of an answer, not of prices', DAY, async ($, on) => {
  const d = await desk($, on)
  await d.beats(6)
  Object.assign(d.b, { pos: [{ odd: 1 }], orders: null })
  await d.beats(24)
  expect(await d.readTool()).toMatch(/^Position not read since .*: Hyperliquid's answer could not be read\.$/m)
})

test('the address goes while its reads are refused: nobody is read first any more, so the chart waits no longer', DAY, async ($, on) => {
  const h = hyperliquid(on)
  const d = await desk($, on)
  h.now = d.now
  await $.command.run(typed('lab-chart', 'BTC 1m'))
  await d.beats(12)
  h.limit = 0
  await d.beats(4)
  h.limit = Infinity
  await $.command.run(typed('lab-trades', 'off'))
  const n = h.asks.length
  await d.beats(2)
  expect(h.asks.slice(n).filter(a => a.type === 'candleSnapshot' && a.isGood).length).toBeGreaterThanOrEqual(1)
})

// ---- practice -----------------------------------------------------------------------------------------------------------

test('practice, the clock set back in the middle of it: nothing is read or said of the trades; live again, a new one without a stop is told', DAY, async ($, on) => {
  const d = await desk($, on)
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  await d.beats(12)
  await $.command.run(typed('lab-chart', 'practice'))
  await d.beats(1)
  const n = d.asked.length
  const said = d.s.toasts.length
  d.b.pos = [short(), posRow('ETH', '1', '3400')]
  await d.beats(6)
  d.sleep(-2 * H)
  await d.beats(12)
  expect(mine(d, n)).toEqual([])
  expect(d.s.toasts.slice(said)).toEqual([])
  expect(await d.readTool()).not.toMatch(/ETH (long|short)|not read since/)
  await $.command.run(typed('lab-chart', 'practice off'))
  const from = d.now()
  while (noStop(d).length === 0 && d.now() - from < 5 * MIN) await d.beats(1)
  expect(noStop(d)).toEqual(['Your ETH long has no stop on Hyperliquid.'])
  expect(d.now() - from).toBeGreaterThanOrEqual(2 * MIN)
})

// ---- a reset ------------------------------------------------------------------------------------------------------------

test('a reset while the trades cannot be read: nothing read, written or said after it', DAY, async ($, on) => {
  const d = await desk($, on)
  Object.assign(d.b, { pos: null, orders: null, fills: null })
  await d.beats(70)
  expect(await d.readTool()).toMatch(/Position not read since/)
  await $.command.run(typed('lab-chart', 'reset everything'))
  const n = d.asked.length
  const wrote = d.writes.length
  Object.assign(d.b, { pos: [short()], orders: [], fills: [opened] })
  await d.beats(20)
  expect(mine(d, n)).toEqual([])
  expect(d.writes.slice(wrote)).toEqual([])
  expect(d.list()?.trades ?? []).toEqual([])
  expect(noStop(d)).toEqual([])
  expect(await d.readTool()).not.toMatch(/Position not read since/)
})
