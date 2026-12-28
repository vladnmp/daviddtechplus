// The doors back to the chart (1.5.7): the pane can show a list in the chart's place (the bell, the open trades). A
// press, a typed word or a tool that changes the chart brings the chart back, so the member sees what they asked for; a
// timer never does, so a list being read stays. The view is the engine's own value ($.state, key "view"), held here
// beneath the desk: every read and write of the desk passes the test, as in a session it passes the host.

import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

import type { On } from 'claude-code'

import { CHART_TOOL_NAME, HISTORY_TOOL_NAME, READ_TOOL_NAME, TEST_TOOL_NAME, TRADES_TOOL_NAME } from '../hooks/register'
import type { DeskView, Layer } from '../types'
import { NOW, candlesFixture, engine, typed } from './fixtures'
import { MIN, liveWorld, opened, rawState } from './fixtures-live'
import { HOOK, START, memStore, said } from './fixtures-r2'

const LONG = { timeoutMs: 120_000 }
const BELL: DeskView = { name: 'bell', tab: 'mine', page: 1 }

/** The desk's view as the host keeps it: `openBell` is the member opening the bell on its second page; `reads` and `writes` are the desk's own. */
type Host = { now: () => DeskView; openBell: () => void; reads: number; writes: number; layers: Layer[] }
function hostOf(on: On): Host {
  let kept: { shape: string; value: DeskView } | undefined
  let version = 0
  const host: Host = {
    now: () => kept?.value ?? { name: 'chart', tab: 'mine', page: 0 },
    openBell: () => {
      kept = { shape: 'view-1', value: BELL }
      version++
    },
    reads: 0,
    writes: 0,
    layers: [],
  }
  on('state.get', { plugin: 'lab-desk', key: 'view' }, () => {
    host.reads++
    return { value: { value: kept, version } } as never
  })
  on('state.set', { plugin: 'lab-desk', key: 'view' }, (_, e) => {
    host.writes++
    kept = (e as unknown as { value: { shape: string; value: DeskView } }).value
    return { value: { isSet: true, version: ++version } } as never
  })
  on('state.set', { plugin: 'lab-desk', key: 'layers' }, (_, e, next) => {
    host.layers = (e as unknown as { value: { value: Layer[] | null } }).value.value ?? []
    return next(e)
  })
  return host
}

type Hand = { type: (command: string, args: string) => Promise<string>; tool: (fields: Record<string, unknown>, name?: string) => Promise<string> }
const handOf = ($: Engine): Hand => ({
  type: async (command, args) => (await $.command.run(typed(command, args))).text ?? '',
  tool: async (fields, name = CHART_TOOL_NAME) => String((await $.tool.call({ tool: name, ...fields } as never)).result ?? ''),
})

/** BTC 1h open with 400 candles, live, the tour done. */
async function desk($: Engine, on: On) {
  const w = engine(on, { candles: () => candlesFixture(400), markets: true })
  // No file on this PC, in the engine's own words.
  on('fs.stat', (_, e) => ({ deny: `stat ${e.path} failed: ENOENT` }) as never)
  const clock = mock.clock(on, { now: NOW })
  const store = memStore(on, { tourStep: 0 })
  const words = said(on)
  const host = hostOf(on)
  await $.session.start(START)
  const hand = handOf($)
  await hand.type('lab-chart', 'BTC 1h')
  return { w, clock, store, words, host, ...hand }
}

type Step = readonly [what: string, act: (h: Hand) => Promise<string>, reply: RegExp]

/** The eight doors, each by a word or a tool that reaches it. */
const EIGHT: readonly Step[] = [
  ['setMarks: a level typed', h => h.type('lab-mark', '95000 support'), /^Drew /],
  ['setLayers: a layer the AI paints', h => h.tool({ layers: [{ name: 'mine', pins: [{ time: new Date(NOW - 5 * 3_600_000).toISOString(), dir: 'up' }] }] }), /Painted mine on BTC\./],
  ['barPress: Earlier for the AI', h => h.tool({ view: 'earlier' }), /Moved one page back\./],
  ['toLive: Now for the AI', h => h.tool({ view: 'now' }), /Back to the live chart\./],
  ['applyChange: an indicator typed', h => h.type('lab-ind', 'rsi'), /^(?:Opened .+ )?Added RSI/],
  ['showChart: another coin typed', h => h.type('lab-chart', 'ETH 1h'), /^ETH 1h chart open/],
  ['showChart: the same coin typed again', h => h.type('lab-chart', 'ETH 1h'), /^ETH 1h chart open/],
  ['startReplay: practice typed', h => h.type('lab-chart', 'practice 50'), /^Practice \(Replay\) from the /],
]

/** Practice, compare and the like change the chart without passing one of the eight. */
const MORE: readonly Step[] = [
  ['the chart asked by the name of the one open', h => h.tool({ coin: 'ETH' }), /ETH 1h/],
  ['the chart tool with nothing but itself', h => h.tool({}), /ETH 1h/],
  ['practice by the AI', h => h.tool({ replay: '50' }), /Practice \(Replay\) from the /],
  ['the next candle typed', h => h.type('lab-chart', 'next'), /still hidden\.$/m],
  ['a guess passed on by the AI', h => h.tool({ guess: 'higher' }), /1 right|right|not this time|same price/i],
  ['practice from the last candle but one', h => h.tool({ replay: '1' }), /Practice \(Replay\) from the /],
  ['the guess that ends it', h => h.tool({ guess: 'lower' }), /The chart is live again\./],
  ['practice once more', h => h.tool({ replay: '50' }), /Practice \(Replay\) from the /],
  ['practice off typed', h => h.type('lab-chart', 'practice off'), /The chart is live again|the chart is live again/],
  ['compare typed', h => h.type('lab-chart', 'compare BTC'), /^BTC is on the ETH chart as a % line\./],
  ['compare off typed', h => h.type('lab-chart', 'compare off'), /^Compare off: BTC taken off the chart\./],
  ['the forecast range asked by the AI', h => h.tool({ show_range: true }), /forecast range/i],
  ['the terminal readout by the AI', h => h.tool({ readout: 3 }), /The terminal readout is on the /],
  ['/lab', h => h.type('lab', ''), /^Lab desk is open: ETH /],
  ['a test by the AI: its trades on the chart', h => h.tool({ enter: 'close > open', hold: 2 }, TEST_TOOL_NAME), /unseen/],
  ['a trade of it by its number', h => h.tool({ trade: '3' }), /Picked trade: Trade 3 /],
  ['Prev trade for the AI', h => h.tool({ trade: 'prev' }), /Picked trade: Trade 2 /],
  ['what came after a condition, pinned', h => h.tool({ mode: 'after', when: 'close crosses above ema 20' }, HISTORY_TOOL_NAME), /pinned/i],
  // None are on this coin here, and the reply says so (audit of 1.5.10); the press is a change of the chart all the same.
  ['the marks cleared', h => h.type('lab-mark', 'clear'), /^(?:Marks cleared|No marks were) on /],
  ['/lab tour', h => h.type('lab', 'tour'), /^Lab desk is open: BTC /],
]

for (const [title, steps] of [['each of the eight doors', EIGHT], ['every other press, word and tool that changes the chart', MORE]] as const) {
  test(`${title} leaves the bell for the chart`, LONG, async ($, on) => {
    const h = await desk($, on)
    if (steps === MORE) await h.type('lab-chart', 'ETH 1h')
    const seen: string[] = []
    for (const [what, act, reply] of steps) {
      h.host.openBell()
      const said = await act(h)
      if (!reply.test(said)) throw new Error(`${what}: not the reply of a change of the chart\n${said}`)
      seen.push(`${what}: ${h.host.now().name}`)
    }
    expect(seen).toEqual(steps.map(([what]) => `${what}: chart`))
  })
}

test('with the chart shown the doors write nothing: the pane is not drawn once more for them', LONG, async ($, on) => {
  const h = await desk($, on)
  for (const [, act] of [...EIGHT, ...MORE.slice(0, 14)]) await act(h)
  expect(h.host.writes).toBe(0)
  // They did ask (the count is not empty for want of a door).
  expect(h.host.reads).toBeGreaterThan(EIGHT.length)
})

test('what changes no chart leaves the bell open: lists, reads, alerts, the watchlist, a refusal', LONG, async ($, on) => {
  const h = await desk($, on)
  h.host.openBell()
  const acts: readonly Step[] = [
    ['help', x => x.type('lab', 'help'), /\/lab/],
    ['what is new', x => x.type('lab', 'new'), /1\.5\./],
    ['chart_read', x => x.tool({}, READ_TOOL_NAME), /BTC 1h/],
    ['an alert typed', x => x.type('lab-alert', 'BTC above 199000'), /199,000/],
    ['an alert by the AI', x => x.tool({ alerts: [{ price: 1000, coin: 'BTC' }] }), /1,000/],
    ['the watchlist', x => x.tool({ watchlist: 'BTC ETH' }), /Watchlist/],
    ['the marks listed', x => x.type('lab-mark', ''), /./],
    ['practice next with practice off', x => x.type('lab-chart', 'next'), /is off\./],
    ['no program here', x => x.tool({ live: 'show' }, TRADES_TOOL_NAME), /^No live program here yet/],
  ]
  const seen: string[] = []
  for (const [what, act, reply] of acts) {
    const said = await act(h)
    if (!reply.test(said)) throw new Error(`${what}: another reply\n${said}`)
    seen.push(`${what}: ${h.host.now().name}`)
  }
  expect(seen).toEqual(acts.map(([what]) => `${what}: bell`))
})

test('no timer takes the bell away: the feed’s pins, a price alert, the chart’s refresh, the band and the program’s new trade', LONG, async ($, on) => {
  let list: Record<string, unknown>[] = []
  const live = liveWorld(on, { world: { feed: () => ({ status: 200, body: { ok: true, alerts: list } }) } })
  const { clock, put, run, toasts, w, candleReads } = live
  const host = hostOf(on)
  await $.session.start(START)
  const h = { ...handOf($), host }
  put(rawState(clock.now()))
  await h.type('lab-tv', `link ${HOOK}`)
  await h.type('lab-watch', 'BTC ETH')
  await h.type('lab-chart', 'ETH 1m')
  await h.type('lab-alert', `ETH above ${Math.round(w.price('ETH') + 50)}`)
  await run(4_000, rawState(clock.now()))
  h.host.openBell()
  const [reads, bands] = [candleReads(), w.requests.filter(r => r.includes('metaAndAssetCtxs')).length]
  // The feed brings an alert for the chart's own coin and timeframe, the price passes the alert, the program goes in.
  list = [{ id: '01', at: clock.now() - 2 * MIN, name: 'RSI dip', ticker: 'ETHUSDT', exchange: 'BINANCE', interval: '1m', side: 'long', price: 1480, coin: 'ETH', symbol: 'ETH/USD' }]
  w.setPrice('ETH', w.price('ETH') + 100)
  const open = opened(1, Math.floor(clock.now() / MIN) * MIN - MIN)
  await run(90_000, rawState(clock.now(), { status: 'in_trade', position: { ...open.position, at: clock.now() }, trades: [{ ...open.row, at: clock.now() }] }))
  // All of it happened in the background ...
  expect(host.layers.find(l => l.name === 'tv alerts')?.pins?.length).toBe(1)
  expect(toasts.some(t => /^Alert: ETH/.test(t))).toBe(true)
  expect(toasts.some(t => /RSI dip/.test(t))).toBe(true)
  expect(toasts.some(t => /^Practice account.*: ETH long opened/.test(t))).toBe(true)
  expect(candleReads()).toBeGreaterThan(reads + 3)
  expect(w.requests.filter(r => r.includes('metaAndAssetCtxs')).length).toBeGreaterThan(bands)
  // ... and the bell stands where it was, on its page.
  expect(host.now()).toEqual(BELL)
  // Asked for, the program's own chart comes, though it is the one open already.
  expect(await h.type('lab-trades', 'live')).toMatch(/^Practice account.*: the program is running, in a trade/)
  expect(h.host.now().name).toBe('chart')
})

test('the member moves on while the feed’s new alert is about to be pinned: the chart is not moved back, the bell stays', LONG, async ($, on) => {
  const list = [{ id: '01', at: NOW - 5 * 3_600_000, name: 'RSI dip', ticker: 'BTCUSDT', exchange: 'BINANCE', interval: '1h', side: 'long', price: 95_000, coin: 'BTC', symbol: 'BTC/USD' }]
  const feed = { isNew: false, isAnswered: false }
  engine(on, { candles: () => candlesFixture(400), feed: () => ((feed.isAnswered = feed.isNew), { status: 200, body: { ok: true, alerts: feed.isNew ? list : [] } }) })
  const clock = mock.clock(on, { now: NOW })
  memStore(on, { tourStep: 0 })
  said(on)
  const host = hostOf(on)
  // The one gap there is: the feed's minute has read which chart is open, and reads the markets next. That read is held.
  let release: () => void = () => undefined
  let isHeld = false
  let last = ''
  on('state.get', { plugin: 'lab-desk', key: 'chart' }, (_, e, next) => {
    last = 'chart'
    return next(e)
  })
  on('state.get', { plugin: 'lab-desk', key: 'market' }, async (_, e, next) => {
    const isGap = feed.isAnswered && !isHeld && last === 'chart'
    last = 'market'
    if (isGap) {
      isHeld = true
      await new Promise<void>(done => (release = done))
    }
    return next(e)
  })
  await $.session.start(START)
  const h = { ...handOf($), host }
  await h.type('lab-tv', `link ${HOOK}`)
  await h.type('lab-chart', 'BTC 1h')
  feed.isNew = true
  await clock.advance(61_000)
  expect(isHeld).toBe(true)
  await h.type('lab-chart', 'ETH 4h')
  h.host.openBell()
  release()
  await clock.advance(1_000)
  expect(await h.tool({}, READ_TOOL_NAME)).toMatch(/ETH 4h/)
  expect(h.host.now()).toEqual(BELL)
  // Back on its own chart the alert is pinned.
  await h.type('lab-chart', 'BTC 1h')
  expect(host.layers.find(l => l.name === 'tv alerts')?.pins?.length).toBe(1)
})

test('the bell opened while another chart still loads stays: the old chart’s alert pins come off without a door', LONG, async ($, on) => {
  const list = [{ id: '01', at: NOW - 5 * 3_600_000, name: 'RSI dip', ticker: 'BTCUSDT', exchange: 'BINANCE', interval: '1h', side: 'long', price: 95_000, coin: 'BTC', symbol: 'BTC/USD' }]
  let release: () => void = () => undefined
  const gate = new Promise<void>(done => (release = done))
  let isAsked = false
  engine(on, {
    candles: () => candlesFixture(400),
    feed: () => ({ status: 200, body: { ok: true, alerts: list } }),
    delay: body => (body.includes('"candleSnapshot"') && body.includes('"4h"') ? ((isAsked = true), gate) : undefined),
  })
  const clock = mock.clock(on, { now: NOW })
  memStore(on, { tourStep: 0 })
  said(on)
  const host = hostOf(on)
  await $.session.start(START)
  const h = { ...handOf($), host }
  await h.type('lab-tv', `link ${HOOK}`)
  await h.type('lab-chart', 'BTC 1h')
  await clock.advance(61_000)
  expect(host.layers.find(l => l.name === 'tv alerts')?.pins?.length).toBe(1)
  // The switch waits for its candles; the member opens the bell in the meantime.
  const moved = h.type('lab-chart', 'BTC 4h')
  await clock.advance(1_000)
  expect(isAsked).toBe(true)
  h.host.openBell()
  release()
  await clock.advance(5_000)
  expect(await moved).toMatch(/^BTC 4h chart open/)
  expect(host.layers.some(l => l.name === 'tv alerts')).toBe(false)
  expect(h.host.now()).toEqual(BELL)
})

test('reset everything puts the view back to the chart', LONG, async ($, on) => {
  const h = await desk($, on)
  await h.type('lab-chart', 'reset')
  h.host.openBell()
  expect(await h.type('lab-chart', 'reset everything')).toMatch(/^Desk reset: /)
  expect(h.host.now().name).toBe('chart')
})
