// Times on the chart (1.5.4): everything a Lab layer draws by time sits on the right candle on every timeframe.
// A layer remembers the candle length it was made on (`step`) and whether its times are candle opens of things that
// happened at the close (`anchor: 'close'`). Stored times never change; a mark gets `drawT` / `drawT2` only where the
// candle drawn on is another one. On the layer's own interval nothing changes, byte for byte.

import { expect, mock, test } from 'claude-code/testing'

import type { On } from 'claude-code'

import type { Candle, Layer, Mark } from '../types'
import { deskCells } from '../hooks/cells'
import { anchorIndex, anchorTime, candleIndexAt } from '../hooks/draw'
import { addLayers, intervalWord, layerGhost, layerMarks, layerStudies, layersFromStore, layersLine, madeOn } from '../hooks/layers'
import { CHART_TOOL_NAME, HISTORY_TOOL_NAME, TEST_TOOL_NAME } from '../hooks/register'
import { deskSvg } from '../hooks/svg'
import { NOW, TF, candlesFixture, engine, rollUp, timeframes, tradeItems, typed } from './fixtures'

const { m5, m15, h1, h4, d1 } = timeframes(96)
const at = (cs: readonly Candle[], t: number): Candle => cs[candleIndexAt(cs, t)] as Candle
const H = (i: number): Candle => h1[i] as Candle
const near = (a: number, b: number) => Math.abs(a - b) < 1e-6
const MIN = 60_000

/** A test layer as 1.5.4 keeps it (made on 1h, times at the close); with `made` {} as 1.5.3 kept it. */
function testLayer(legs: readonly (readonly [number, number])[], extra: Record<string, unknown> = {}, made: Record<string, unknown> = { step: TF.h1, anchor: 'close' }): Layer[] {
  return addLayers([], 'BTC', { name: 'test', color: '#8bc34a', ...made, ...tradeItems(h1, legs), ...extra }, h1, NOW).next
}
const trades = (ms: readonly Mark[]) => ms.filter(m => m.kind === 'span' && m.info)
const pins = (ms: readonly Mark[]) => ms.filter(m => m.kind === 'pin')
const moved = (ms: readonly Mark[]) => ms.some(m => m.drawT !== undefined || m.drawT2 !== undefined)

function memStore(on: On): Map<string, unknown> {
  const m = new Map<string, unknown>()
  on('store.get', (_, e) => ({ value: m.get(e.key) }))
  on('store.set', (_, e) => {
    m.set(e.key, e.value)
    return { value: undefined }
  })
  on('store.delete', (_, e) => {
    m.delete(e.key)
    return { value: undefined }
  })
  on('store.keys', () => ({ value: [...m.keys()] }))
  return m
}
const storedLayer = (store: Map<string, unknown>, name: string) =>
  [...store.values()].flatMap(v => (Array.isArray(v) ? v : [])).find(l => l && typeof l === 'object' && (l as { name?: string }).name === name) as Layer | undefined

test('the fixture is one market on every timeframe', () => {
  expect(h1.length).toBe(96)
  expect(m15.length).toBe(96 * 4)
  expect(m5.length).toBe(96 * 12)
  // An hour's close is its last quarter's and its last 5m candle's, and no earlier quarter's range holds it.
  expect(near(H(40).c, at(m15, H(40).t + 45 * MIN).c)).toBe(true)
  expect(near(H(40).c, at(m5, H(40).t + 55 * MIN).c)).toBe(true)
  expect(m15.filter(k => k.t >= H(40).t && k.t < H(40).t + 45 * MIN).some(k => k.l <= H(40).c && H(40).c <= k.h)).toBe(false)
  expect(h4[0]?.t).toBe(H(0).t)
  const day = d1[1] as Candle
  const hours = h1.filter(k => k.t >= day.t && k.t < day.t + TF.d1)
  expect(hours.length).toBe(24)
  expect(day.c).toBe((hours.at(-1) as Candle).c)
  expect(rollUp(m15, TF.h1)).toEqual(h1)
})

test('anchorIndex close/inside/moment for a finer, the same, a coarser chart and an unknown step', () => {
  const t = H(40).t
  // Close: on a shorter chart the candle that closes with the layer's own; the same or a longer chart, the one holding it.
  expect(anchorIndex(m15, t, TF.h1, 'close')).toBe(163)
  expect(anchorIndex(m5, t, TF.h1, 'close')).toBe(40 * 12 + 11)
  expect(anchorIndex(h1, t, TF.h1, 'close')).toBe(40)
  expect(anchorIndex(h4, t, TF.h1, 'close')).toBe(10)
  expect(anchorIndex(d1, t, TF.h1, 'close')).toBe(candleIndexAt(d1, t))
  // A layer that does not know its interval, and a moment: the candle holding the time, as 1.5.3.
  expect(anchorIndex(m15, t, undefined, 'close')).toBe(160)
  expect(anchorIndex(m15, t, 0, 'close')).toBe(160)
  expect(anchorIndex(m15, t + 20 * MIN, TF.h1, 'moment')).toBe(161)
  // Inside: the first shorter candle whose range holds the price.
  const second = m15[161] as Candle
  expect(anchorIndex(m15, t, TF.h1, 'inside', (second.o + second.c) / 2)).toBe(161)
  // A gap through the level fills at the hour's open: the first one holds it.
  expect(anchorIndex(m15, t, TF.h1, 'inside', (m15[160] as Candle).o)).toBe(160)
  // No candle holds it (a test on another venue's prices): the last one of the hour.
  expect(anchorIndex(m15, t, TF.h1, 'inside', H(40).h * 2)).toBe(163)
  expect(anchorIndex(h1, t, TF.h1, 'inside', H(40).h * 2)).toBe(40)
  // Off the candles: -1, and by time the candle it would be.
  expect(anchorIndex(m15.slice(0, 162), t, TF.h1, 'close')).toBe(-1)
  expect(anchorIndex(m15.slice(200), t, TF.h1, 'close')).toBe(-1)
  expect(anchorTime(m15.slice(200), t, TF.h1, 'close')).toBe(t + 45 * MIN)
  expect(anchorTime(m15.slice(200), t, TF.h1, 'inside', 1)).toBe(t)
  expect(anchorTime(m15, t, TF.h1, 'close')).toBe(t + 45 * MIN)
  expect(anchorTime(h1, t, TF.h1, 'close')).toBe(t)
})

test('1h test on 15m: drawT is t + 45 min, that candle closes at the entry, and the stored t is unchanged', () => {
  const legs = [[38, 40], [42, 44], [45, 46]] as const
  const layers = testLayer(legs)
  const marks = layerMarks(layers, 'BTC', m15)
  const got = trades(marks)
  expect(got.length).toBe(3)
  got.forEach((m, k) => {
    const [i, j] = legs[k] as readonly [number, number]
    expect(m.t).toBe(H(i).t)
    expect(m.t2).toBe(H(j).t)
    expect(m.drawT).toBe(H(i).t + 45 * MIN)
    expect(m.drawT2).toBe(H(j).t + 45 * MIN)
    expect(near(at(m15, m.drawT as number).c, m.info?.entry as number)).toBe(true)
    expect(near(at(m15, m.drawT2 as number).c, m.info?.exit as number)).toBe(true)
  })
  // The arrow sits on the same candle as the entry dot, under its low; its own time stays the hour's open.
  pins(marks).forEach((p, k) => {
    const i = (legs[k] as readonly [number, number])[0]
    expect(p.t).toBe(H(i).t)
    expect(p.drawT).toBe(H(i).t + 45 * MIN)
    expect(p.price).toBe(at(m15, p.drawT as number).l)
    expect(p.label).toBe(`R${k}`)
  })
  // The stored layer is as it was: its times are the 1h opens.
  expect(layers[0]?.spans?.map(s => [s.t, s.t2])).toEqual(legs.map(([i, j]) => [H(i).t, H(j).t]))
})

test('1h test on 5m, and across a gap in the candles', () => {
  const layers = testLayer([[38, 40]])
  const on5 = trades(layerMarks(layers, 'BTC', m5))[0]
  expect(on5?.drawT).toBe(H(38).t + 55 * MIN)
  expect(near(at(m5, on5?.drawT as number).c, on5?.info?.entry as number)).toBe(true)
  expect(on5?.drawT2).toBe(H(40).t + 55 * MIN)
  // The entry hour's last two quarters never traded: the trade sits on the last candle before its fill.
  const gap = m15.filter(k => k.t < H(38).t + 30 * MIN || k.t >= H(39).t)
  const cut = trades(layerMarks(layers, 'BTC', gap))[0]
  expect(cut?.drawT).toBe(H(38).t + 15 * MIN)
  expect(cut?.drawT2).toBe(H(40).t + 45 * MIN)
  expect(pins(layerMarks(layers, 'BTC', gap))[0]?.drawT).toBe(H(38).t + 15 * MIN)
})

test('stop exit on 15m: the first candle holding the price; a gap through the open; none holds it gives the last sub-candle', () => {
  const stopped = (exit: number, why: Record<string, unknown> = { why: 'stop' }) => {
    const info = { no: 1, of: 1, side: 'long', entry: H(40).c, exit, ret: exit / H(40).c - 1, how: 'closed at the stop', stop: 0.01, ...why }
    const layers = addLayers([], 'BTC', { name: 'test', step: TF.h1, anchor: 'close', spans: [{ from: H(40).t, to: H(43).t, trade: 'lost', info }] }, h1, NOW).next
    return trades(layerMarks(layers, 'BTC', m15))[0]
  }
  // Hour 43 falls all the way: a price in the middle of its third quarter is held by that quarter only.
  const third = at(m15, H(43).t + 30 * MIN)
  const mid = stopped((third.o + third.c) / 2)
  expect(mid?.drawT2).toBe(H(43).t + 30 * MIN)
  expect(mid?.t2).toBe(H(43).t)
  expect(mid?.drawT).toBe(H(40).t + 45 * MIN)
  // Through the stop at the open: filled at the hour's open, on its first quarter (the stored time, so no drawT2).
  const open = stopped(H(43).o)
  expect(open?.drawT2).toBeUndefined()
  expect(open?.t2).toBe(H(43).t)
  // No candle holds the price (a deep test on Binance prices): the last quarter of the hour.
  expect(stopped(H(43).l * 0.9)?.drawT2).toBe(H(43).t + 45 * MIN)
  // A take profit the same way.
  const tp = stopped((third.o + third.c) / 2, { why: 'take', how: 'closed at the take profit' })
  expect(tp?.drawT2).toBe(H(43).t + 30 * MIN)
  // On the test's own interval nothing moves.
  const own = addLayers([], 'BTC', { name: 'test', step: TF.h1, anchor: 'close', spans: [{ from: H(40).t, to: H(43).t, trade: 'lost', info: { no: 1, of: 1, side: 'long', entry: 1, exit: 1, ret: 0, how: 'closed at the stop', why: 'stop' } }] }, h1, NOW).next
  expect(trades(layerMarks(own, 'BTC', h1)).length).toBe(1)
  expect(moved(layerMarks(own, 'BTC', h1))).toBe(false)
})

test("why comes from the test's own Trade.why; the layer says the interval it was made on", { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(600) })
  mock.clock(on, { now: NOW })
  const store = memStore(on)
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const r = await $.tool.call({ tool: TEST_TOOL_NAME, enter: 'close > open', hold: 6, stop: 0.3, take: 0.6 })
  expect(String(r.result)).toMatch(/on the chart/i)
  const layer = storedLayer(store, 'test')
  expect(layer?.step).toBe(TF.h1)
  expect(layer?.anchor).toBe('close')
  expect(layer?.byCandle).toBeUndefined()
  const infos = (layer?.spans ?? []).map(s => s.info)
  expect(infos.length).toBeGreaterThan(3)
  // Every trade closed at its stop or take profit says so, and no other does.
  expect(infos.some(i => i?.why === 'stop')).toBe(true)
  expect(infos.some(i => i?.why === 'take')).toBe(true)
  for (const i of infos) expect(i?.why ?? 'none').toBe(i?.how === 'closed at the stop' ? 'stop' : i?.how === 'closed at the take profit' ? 'take' : 'none')
})

test("how words place an old layer's stop exit, where the trade carries no why", () => {
  // As 1.5.3 kept it: no step, no anchor, no why. One trade "closed after 2 candles" tells the interval exactly.
  const third = at(m15, H(47).t + 30 * MIN)
  const price = (third.o + third.c) / 2
  const stopInfo = { no: 2, of: 2, side: 'long', entry: H(44).c, exit: price, ret: -0.01, how: 'closed at the stop', stop: 0.01 }
  const spans = [
    { from: H(38).t, to: H(40).t, trade: 'won', info: { no: 1, of: 2, side: 'long', entry: H(38).c, exit: H(40).c, ret: 0.01, how: 'closed after 2 candles' } },
    { from: H(44).t, to: H(47).t, trade: 'lost', info: stopInfo },
  ]
  const old = addLayers([], 'BTC', { name: 'test', spans }, h1, NOW).next
  expect(old[0]?.step).toBeUndefined()
  expect(old[0]?.spans?.[1]?.info?.why).toBeUndefined()
  const got = trades(layerMarks(old, 'BTC', m15))
  expect(got[1]?.drawT2).toBe(H(47).t + 30 * MIN)
  // Any other words are a close: the candle that closes with the exit candle.
  expect(got[0]?.drawT2).toBe(H(40).t + 45 * MIN)
  const ruled = addLayers([], 'BTC', { name: 'test', step: TF.h1, anchor: 'close', spans: [{ from: H(44).t, to: H(47).t, trade: 'lost', info: { ...stopInfo, how: 'closed by the rule' } }] }, h1, NOW).next
  expect(trades(layerMarks(ruled, 'BTC', m15))[0]?.drawT2).toBe(H(47).t + 45 * MIN)
})

test('reveal: a 1h result shows on 15m only once the quarter that closes its exit candle is on the chart', () => {
  const layers = testLayer([[40, 44]])
  const exit = H(44).t
  // 3, 2 and 1 quarters before the exit candle's close: no result, no trade with prices, a plain band up to the last candle.
  for (const q of [0, 1, 2]) {
    const shown = m15.filter(k => k.t <= exit + q * TF.m15)
    const marks = layerMarks(layers, 'BTC', shown)
    expect(pins(marks).map(p => p.label)).toEqual([''])
    expect(trades(marks).length).toBe(0)
    const band = marks.find(m => m.kind === 'span')
    expect(band?.trade).toBeUndefined()
    expect(band?.drawT2 ?? band?.t2).toBe((shown.at(-1) as Candle).t)
    expect(deskSvg({ candles: shown, cursor: 0, fan: null, marks }, '15m', 'BTC', null)).not.toContain('>R0<')
  }
  // The closing quarter is on the chart: the result and the trade.
  const shown = m15.filter(k => k.t <= exit + 3 * TF.m15)
  const marks = layerMarks(layers, 'BTC', shown)
  expect(pins(marks).map(p => p.label)).toEqual(['R0'])
  expect(trades(marks).length).toBe(1)
  expect(deskSvg({ candles: shown, cursor: 0, fan: null, marks }, '15m', 'BTC', null)).toContain('>R0<')
  // The entry arrow is not there before the rule fired (the entry candle's close).
  expect(layerMarks(layers, 'BTC', m15.filter(k => k.t <= H(40).t + 30 * MIN))).toEqual([])
  expect(pins(layerMarks(layers, 'BTC', m15.filter(k => k.t <= H(40).t + 45 * MIN))).length).toBe(1)
  // On the test's own interval the rule is the one 1.5.3 had: the exit candle is on the chart.
  expect(pins(layerMarks(layers, 'BTC', h1.slice(0, 44))).map(p => p.label)).toEqual([''])
  expect(pins(layerMarks(layers, 'BTC', h1.slice(0, 45))).map(p => p.label)).toEqual(['R0'])
  // A stop exit never tells where it was reached before its candle closed: the band runs to the last candle shown.
  const second = at(m15, H(43).t + 15 * MIN)
  const info = { no: 1, of: 1, side: 'long', entry: H(40).c, exit: (second.o + second.c) / 2, ret: -0.01, how: 'closed at the stop', why: 'stop' }
  const stop = addLayers([], 'BTC', { name: 'test', step: TF.h1, anchor: 'close', spans: [{ from: H(40).t, to: H(43).t, trade: 'lost', info }] }, h1, NOW).next
  const cut = m15.filter(k => k.t <= H(43).t + 30 * MIN)
  const band = layerMarks(stop, 'BTC', cut).find(m => m.kind === 'span')
  expect(band?.info).toBeUndefined()
  expect(band?.trade).toBeUndefined()
  expect(band?.drawT2 ?? band?.t2).toBe((cut.at(-1) as Candle).t)
  // Once the hour has closed, the exit sits on the quarter that reached the stop.
  expect(trades(layerMarks(stop, 'BTC', m15))[0]?.drawT2).toBe(H(43).t + 15 * MIN)
})

test('own interval is byte-identical: deskSvg and deskCells equal with and without step and anchor, and no drawT is set', () => {
  const legs = [[10, 12], [30, 36], [38, 40], [42, 44], [45, 46], [90, 93]] as const
  const stopInfo = { no: 7, of: 7, side: 'long', entry: H(60).c, exit: H(63).o, ret: -0.01, how: 'closed at the stop', stop: 0.01, take: 0.02, why: 'stop' }
  const base = tradeItems(h1, legs)
  const items = { pins: base.pins, spans: [...base.spans, { from: H(60).t, to: H(63).t, trade: 'lost', info: stopInfo }, { from: H(70).t, to: H(72).t, label: 'news' }, { from: H(80).t, to: H(82).t, trade: 'won' }] }
  const withStep = addLayers([], 'BTC', { name: 'test', color: '#8bc34a', step: TF.h1, anchor: 'close', ...items }, h1, NOW).next
  const without = addLayers([], 'BTC', { name: 'test', color: '#8bc34a', ...items }, h1, NOW).next
  expect(withStep[0]?.step).toBe(TF.h1)
  expect(withStep[0]?.anchor).toBe('close')
  expect(without[0]?.step).toBeUndefined()
  // Live, looked back, cut by a replay inside a trade, and a window that starts and ends inside trades.
  for (const cs of [h1, h1.slice(0, 92), h1.slice(0, 44), h1.slice(31, 62)]) {
    const a = layerMarks(withStep, 'BTC', cs)
    const b = layerMarks(without, 'BTC', cs)
    expect(a).toEqual(b)
    expect(JSON.stringify(a)).toBe(JSON.stringify(b))
    expect(moved(a)).toBe(false)
    expect(a.length).toBeGreaterThan(3)
    for (const width of [720, 1400]) {
      const svg = deskSvg({ candles: cs, cursor: 0, fan: null, marks: a, width }, '1h', 'BTC', null)
      expect(svg).toBe(deskSvg({ candles: cs, cursor: 0, fan: null, marks: b, width }, '1h', 'BTC', null))
      expect(svg).toContain('stroke-dasharray="4 3"')
    }
    expect(JSON.stringify(deskCells({ candles: cs, cursor: 0, fan: null, studies: [], marks: a }, 120, 30))).toBe(JSON.stringify(deskCells({ candles: cs, cursor: 0, fan: null, studies: [], marks: b }, 120, 30)))
  }
  expect(layerGhost(withStep, 'BTC', h1)).toEqual(layerGhost(without, 'BTC', h1))
})

test('the picture and the terminal chart draw from the draw time: arrows, bands and older trades without prices', () => {
  // Made on 1h: two arrows, a plain stretch, and a trade kept without its prices (a line from close to close).
  const item = { name: 'test', color: '#8bc34a', step: TF.h1, anchor: 'close', pins: [{ time: H(88).t, dir: 'up' }, { time: H(90).t, dir: 'down' }], spans: [{ from: H(80).t, to: H(83).t, label: 'stretch' }, { from: H(86).t, to: H(89).t, trade: 'won' }] }
  const marks = layerMarks(addLayers([], 'BTC', item, h1, NOW).next, 'BTC', m15)
  expect(marks.map(m => [m.kind, m.trade, m.t, m.drawT, m.t2, m.drawT2])).toEqual([
    ['span', undefined, H(80).t, undefined, H(83).t, H(83).t + 45 * MIN],
    ['span', 'won', H(86).t, H(86).t + 45 * MIN, H(89).t, H(89).t + 45 * MIN],
    ['pin', undefined, H(88).t, H(88).t + 45 * MIN, undefined, undefined],
    ['pin', undefined, H(90).t, H(90).t + 45 * MIN, undefined, undefined],
  ])
  // The same marks put straight on the candles drawn on, and as their stored times alone would put them.
  const strip = ({ drawT: _a, drawT2: _b, ...m }: Mark): Mark => m
  const onDrawn = (ms: readonly Mark[]) => ms.map((m): Mark => ({ ...strip(m), ...(m.t !== undefined ? { t: m.drawT ?? m.t } : {}), ...(m.t2 !== undefined ? { t2: m.drawT2 ?? m.t2 } : {}) }))
  const svg = (ms: readonly Mark[]) => deskSvg({ candles: m15, cursor: 0, fan: null, marks: ms, width: 1400 }, '15m', 'BTC', null)
  const cells = (ms: readonly Mark[]) => JSON.stringify(deskCells({ candles: m15, cursor: 0, fan: null, studies: [], marks: ms }, 120, 30))
  for (const part of [marks.filter(m => m.kind === 'pin'), marks.filter(m => m.kind === 'span' && !m.trade), marks.filter(m => m.kind === 'span' && m.trade)]) {
    expect(part.length).toBeGreaterThan(0)
    expect(svg(part)).toBe(svg(onDrawn(part)))
    expect(svg(part)).not.toBe(svg(part.map(strip)))
  }
  // The terminal chart: each arrow in the column of the quarter that closes its hour.
  const arrows = marks.filter(m => m.kind === 'pin')
  expect(cells(arrows)).toBe(cells(onDrawn(arrows)))
  expect(cells(arrows)).not.toBe(cells(arrows.map(strip)))
})

test('4h keeps the newest trades: one that closed inside the last 4h candle keeps its drawing and its result', () => {
  // The last 4h candle opens at hour 92 of 96.
  expect((h4.at(-1) as Candle).t).toBe(H(92).t)
  const layers = testLayer([[80, 82], [90, 92], [93, 94]])
  const marks = layerMarks(layers, 'BTC', h4)
  expect(trades(marks).length).toBe(3)
  expect(pins(marks).map(p => p.label)).toEqual(['R0', 'R1', 'R2'])
  // A longer chart: the candle holding the time, no draw time.
  expect(moved(marks)).toBe(false)
  expect(pins(marks).map(p => p.t)).toEqual([H(80).t, H(88).t, H(92).t])
  // A trade whose exit candle has not closed on the 4h candles shown (a replay) still keeps its result to itself.
  const cut = layerMarks(layers, 'BTC', h4.slice(0, -1))
  expect(trades(cut).length).toBe(1)
  expect(pins(cut).map(p => p.label)).toEqual(['R0', ''])
})

test('layerMarks pin count is per trade on 1d: nothing is merged there', () => {
  const day = (d1[2] as Candle).t
  const i0 = h1.findIndex(k => k.t === day)
  const legs = [[i0 + 1, i0 + 3], [i0 + 5, i0 + 7], [i0 + 9, i0 + 11]] as const
  const marks = layerMarks(testLayer(legs), 'BTC', d1)
  expect(pins(marks).length).toBe(3)
  expect(new Set(pins(marks).map(p => p.t)).size).toBe(1)
  expect(trades(marks).length).toBe(3)
})

test('legacy layer: without a hold trade it is placed as 1.5.3; "closed after 6 candles" gives madeOn 1h', () => {
  const byRule = addLayers([], 'BTC', { name: 'test', ...tradeItems(h1, [[38, 40], [42, 44]], undefined, () => 'closed by the rule') }, h1, NOW).next
  expect(madeOn(byRule[0] as Layer)).toBeNull()
  const old = layerMarks(byRule, 'BTC', m15)
  expect(moved(old)).toBe(false)
  expect(pins(old).map(p => p.t)).toEqual([H(38).t, H(42).t])
  expect(trades(old).map(m => [m.t, m.t2])).toEqual([[H(38).t, H(40).t], [H(42).t, H(44).t]])
  // Exact evidence: a trade that closed after 6 candles ran 6 hours.
  const held = addLayers([], 'BTC', { name: 'test', ...tradeItems(h1, [[30, 36], [42, 44]], undefined, (i, j) => (j - i === 6 ? 'closed after 6 candles' : 'closed by the rule')) }, h1, NOW).next
  expect(held[0]?.step).toBeUndefined()
  expect(madeOn(held[0] as Layer)).toEqual({ step: TF.h1, anchor: 'close' })
  expect(trades(layerMarks(held, 'BTC', m15)).map(m => m.drawT)).toEqual([H(30).t + 45 * MIN, H(42).t + 45 * MIN])
  // A missing candle only stretches a trade: the shortest length counts.
  const stretched = addLayers([], 'BTC', { name: 'swarm', ...tradeItems(h1, [[30, 38], [42, 44]], undefined, () => 'closed after 2 candles') }, h1, NOW).next
  expect(madeOn(stretched[0] as Layer)).toEqual({ step: TF.h1, anchor: 'close' })
  // A length that is no interval, and any other layer's name: not known, nothing guessed.
  const odd = addLayers([], 'BTC', { name: 'test', spans: [{ from: H(30).t, to: H(30).t + 21 * MIN, trade: 'won', info: { no: 1, of: 1, side: 'long', entry: 1, exit: 2, ret: 1, how: 'closed after 3 candles' } }] }, h1, NOW).next
  expect(madeOn(odd[0] as Layer)).toBeNull()
  const mine = addLayers([], 'BTC', { name: 'my trades', ...tradeItems(h1, [[30, 36]]) }, h1, NOW).next
  expect(madeOn(mine[0] as Layer)).toBeNull()
  // The layer's own word wins over the evidence.
  expect(madeOn({ ...(held[0] as Layer), step: TF.h4 })).toEqual({ step: TF.h4 })
})

test("a trade's key (stored entry time, exit time, number) is the same on 1h, 15m, 5m and 4h", () => {
  const layers = testLayer([[38, 40], [42, 44], [45, 46]])
  const keys = (cs: readonly Candle[]) => trades(layerMarks(layers, 'BTC', cs)).map(m => `${m.t}:${m.t2}:${m.info?.no}`)
  expect(keys(h1).length).toBe(3)
  expect(keys(m15)).toEqual(keys(h1))
  expect(keys(h4)).toEqual(keys(h1))
  expect(keys(m5)).toEqual(keys(h1))
})

test('cases and look-alikes on 15m sit on the closing quarter; paths ahead draw on their own interval only', () => {
  const cases = addLayers([], 'BTC', { name: 'cases', step: TF.h1, anchor: 'close', pins: [{ time: H(50).t, dir: 'up', label: '+1.0%', until: H(60).t, isResult: true }, { time: H(70).t, dir: 'down' }] }, h1, NOW).next
  const cm = pins(layerMarks(cases, 'BTC', m15))
  expect(cm.map(p => p.drawT)).toEqual([H(50).t + 45 * MIN, H(70).t + 45 * MIN])
  expect(cm[0]?.price).toBe(at(m15, H(50).t + 45 * MIN).l)
  expect(cm[1]?.price).toBe(at(m15, H(70).t + 45 * MIN).h)
  // A look-alike: its dot at its candle's close, on the candle that closes there; its band from the stretch's first
  // candle to the last quarter of its last one.
  const like = addLayers([], 'BTC', { name: 'like now', step: TF.h1, anchor: 'close', pins: [{ time: H(50).t, dir: 'dot', price: H(50).c, label: '+0.4%', until: H(60).t }], spans: [{ from: H(31).t, to: H(50).t }] }, h1, NOW).next
  const lm = layerMarks(like, 'BTC', m15)
  const dot = pins(lm)[0]
  expect(dot?.drawT).toBe(H(50).t + 45 * MIN)
  expect(near(at(m15, dot?.drawT as number).c, dot?.price as number)).toBe(true)
  const band = lm.find(m => m.kind === 'span')
  expect([band?.t, band?.drawT, band?.t2, band?.drawT2]).toEqual([H(31).t, undefined, H(50).t, H(50).t + 45 * MIN])
  // Paths ahead made on 1h from the candle that opens with the last 4h candle.
  const anchor = H(92).t
  const ahead = { t: anchor, paths: [[0.01, 0.02, 0.03]], median: [0.01, 0.02, 0.03] }
  const made: Layer = { coin: 'BTC', name: 'like now', pane: 'price', ink: '#00bcd4', at: NOW, step: TF.h1, anchor: 'close', ahead }
  const old: Layer = { coin: 'BTC', name: 'like now', pane: 'price', ink: '#00bcd4', at: NOW, ahead }
  expect(layerGhost([made], 'BTC', h1.filter(k => k.t <= anchor))).not.toBeNull()
  expect(layerGhost([made], 'BTC', h4)).toBeNull()
  expect(layerGhost([made], 'BTC', m15.filter(k => k.t <= anchor))).toBeNull()
  // A layer kept by 1.5.3 does not know its interval: as before.
  expect(layerGhost([old], 'BTC', h4)).not.toBeNull()
})

test('a values line made on 1h first shows each value on the closing quarter on 15m; on 4h and 1h it is unchanged', () => {
  const plain = addLayers([], 'BTC', { name: 'model', values: h1.map(k => k.c) }, h1, NOW).next
  expect(plain[0]?.byCandle).toBe(true)
  expect(plain[0]?.step).toBeUndefined()
  const stamped = plain.map((l): Layer => ({ ...l, step: TF.h1 }))
  const line = layerStudies(stamped, 'BTC', m15)[0]?.series[0]?.values ?? []
  expect(line.length).toBe(m15.length)
  // Each quarter shows the close of the last hour that had closed by its own close.
  m15.forEach((k, i) => {
    const hour = h1.findLast(h => h.t + TF.h1 <= k.t + TF.m15)
    expect(line[i] ?? null).toBe(hour ? hour.c : null)
  })
  expect(line[40 * 4 + 2]).toBe(H(39).c)
  expect(line[40 * 4 + 3]).toBe(H(40).c)
  // Without the interval (a line kept by 1.5.3) it leads by up to three quarters, as before.
  expect(layerStudies(plain, 'BTC', m15)[0]?.series[0]?.values[40 * 4]).toBe(H(40).c)
  // The same and a longer chart: as it was.
  expect(layerStudies(stamped, 'BTC', h1)).toEqual(layerStudies(plain, 'BTC', h1))
  expect(layerStudies(stamped, 'BTC', h4)).toEqual(layerStudies(plain, 'BTC', h4))
  // Points given by time are moments: an interval on the layer moves nothing.
  const points = addLayers([], 'BTC', { name: 'pts', points: h1.map(k => ({ time: k.t, value: k.c })) }, h1, NOW).next
  expect(points[0]?.byCandle).toBeUndefined()
  expect(layerStudies(points.map((l): Layer => ({ ...l, step: TF.h1 })), 'BTC', m15)).toEqual(layerStudies(points, 'BTC', m15))
})

test('moments do not move: pins and spans by time stay on the candle holding them on every timeframe', () => {
  const t = H(40).t + 20 * MIN
  const item = { name: 'fills', pins: [{ time: t, dir: 'up', label: 'in', until: t + TF.h1 }, { time: H(50).t, dir: 'dot', price: 50_000 }], spans: [{ from: t, to: t + 3 * TF.h1, label: 'news' }] }
  const plain = addLayers([], 'BTC', item, h1, NOW).next
  const stamped = plain.map((l): Layer => ({ ...l, step: TF.h1 }))
  expect(madeOn(stamped[0] as Layer)).toEqual({ step: TF.h1 })
  for (const cs of [m5, m15, h1, h4, d1, m15.filter(k => k.t <= t + 30 * MIN)]) {
    const a = layerMarks(stamped, 'BTC', cs)
    expect(a).toEqual(layerMarks(plain, 'BTC', cs))
    expect(moved(a)).toBe(false)
  }
  expect(pins(layerMarks(stamped, 'BTC', m15))[0]?.t).toBe(H(40).t + 15 * MIN)
  expect(pins(layerMarks(stamped, 'BTC', h4))[0]?.t).toBe(H(40).t)
})

test('store: step, anchor, byCandle, isResult and why survive addLayers and the store; 1.5.3 layers pass unchanged; an unknown step is dropped', () => {
  const info = { no: 1, of: 1, side: 'long', entry: 1, exit: 0.99, ret: -0.01, how: 'closed at the stop', stop: 0.01, why: 'stop' }
  const made = addLayers([], 'BTC', { name: 'cases', step: TF.h1, anchor: 'close', pins: [{ time: H(50).t, dir: 'up', label: '+1.0%', until: H(60).t, isResult: true }, { time: H(51).t, dir: 'up', isResult: 'yes' }], spans: [{ from: H(40).t, to: H(43).t, trade: 'lost', info }] }, h1, NOW).next
  const line = addLayers(made, 'BTC', { name: 'model', values: [1, 2, 3] }, h1, NOW).next
  expect(line[0]?.step).toBe(TF.h1)
  expect(line[0]?.anchor).toBe('close')
  expect(line[0]?.pins?.map(p => p.isResult)).toEqual([true, undefined])
  expect(line[0]?.spans?.[0]?.info?.why).toBe('stop')
  expect(line[1]?.byCandle).toBe(true)
  const back = layersFromStore(JSON.parse(JSON.stringify(line)))
  expect(back).toEqual(line)
  // What addLayers will not keep: a step that is no interval, any other anchor, any other why.
  const bad = addLayers([], 'BTC', { name: 'x', step: 7, anchor: 'open', byCandle: true, spans: [{ from: H(40).t, to: H(43).t, trade: 'lost', info: { ...info, why: 'rule' } }] }, h1, NOW).next
  expect(bad[0]?.step).toBeUndefined()
  expect(bad[0]?.anchor).toBeUndefined()
  expect(bad[0]?.byCandle).toBeUndefined()
  expect(bad[0]?.spans?.[0]?.info?.why).toBeUndefined()
  // A 1.5.3 array: the very same layers come back.
  const old = JSON.parse(JSON.stringify(addLayers([], 'BTC', { name: 'test', ...tradeItems(h1, [[38, 40]]) }, h1, NOW).next)) as Layer[]
  const read = layersFromStore(old)
  expect(read).toEqual(old)
  expect(read[0]).toBe(old[0])
  expect(Object.keys(read[0] as Layer).sort()).toEqual(['at', 'coin', 'ink', 'name', 'pane', 'pins', 'spans'])
  // A saved step that is no interval is left off; the layer stays.
  const off = layersFromStore([{ ...old[0], step: 123_456, anchor: 'close' }, { ...old[0], name: 'b', step: TF.h1, anchor: 'sideways' }])
  expect(off.length).toBe(2)
  expect(off[0]?.step).toBeUndefined()
  expect(off[0]?.anchor).toBe('close')
  expect(off[1]?.step).toBe(TF.h1)
  expect(off[1]?.anchor).toBeUndefined()
  expect(off[0]?.pins).toEqual(old[0]?.pins)
})

test('layersLine says "made on 1h, shown on 15m" only when the intervals differ', () => {
  const layers = testLayer([[38, 40]])
  const own = layersLine(layers, 'BTC', [])
  expect(own).toBe('Layers: test (1 pin, trades as dashed lines: entry, exit).')
  expect(layersLine(layers, 'BTC', [], TF.h1)).toBe(own)
  expect(layersLine(layers, 'BTC', [], TF.m15)).toBe('Layers: test (1 pin, trades as dashed lines: entry, exit, made on 1h, shown on 15m).')
  expect(layersLine(layers, 'BTC', [], TF.h4)).toBe('Layers: test (1 pin, trades as dashed lines: entry, exit, made on 1h, shown on 4h).')
  // A 1.5.3 layer whose hold trade tells its interval says it too.
  expect(layersLine(testLayer([[38, 40]], {}, {}), 'BTC', [], TF.m15)).toBe('Layers: test (1 pin, trades as dashed lines: entry, exit, made on 1h, shown on 15m).')
  // A layer that does not know its interval, and Claude's own pins by time (moments): nothing added.
  expect(layersLine(testLayer([[38, 40]], tradeItems(h1, [[38, 40]], undefined, () => 'closed by the rule'), {}), 'BTC', [], TF.m15)).toBe(own)
  expect(layersLine(testLayer([[38, 40]], tradeItems(h1, [[38, 40]], undefined, () => 'closed by the rule'), { step: TF.h1 }), 'BTC', [], TF.m15)).toBe(own)
  expect(intervalWord(TF.h1)).toBe('1h')
  expect(intervalWord(TF.m15)).toBe('15m')
  expect(intervalWord(1234)).toBe('')
})

test("the Lab's tools stamp their layers: cases at the close with results held back, Claude's values by candle, Claude's pins as moments", { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(600) })
  mock.clock(on, { now: NOW })
  const store = memStore(on)
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  await $.tool.call({ tool: HISTORY_TOOL_NAME, mode: 'after', when: 'close > open', ahead: 5 })
  const cases = storedLayer(store, 'cases')
  expect(cases?.step).toBe(TF.h1)
  expect(cases?.anchor).toBe('close')
  expect((cases?.pins ?? []).length).toBeGreaterThan(10)
  // Each case's result is known five candles on.
  for (const p of cases?.pins ?? []) {
    expect(p.isResult).toBe(true)
    expect(p.until).toBe(p.t + 5 * TF.h1)
  }
  await $.tool.call({ tool: HISTORY_TOOL_NAME, mode: 'like', window: 10, ahead: 3 })
  const like = storedLayer(store, 'like now')
  expect(like?.step).toBe(TF.h1)
  expect(like?.anchor).toBe('close')
  expect((like?.pins ?? []).length).toBeGreaterThan(0)
  for (const p of like?.pins ?? []) expect(p.label === undefined || p.until === p.t + 3 * TF.h1).toBe(true)
  // Claude's own layers: the chart's candle length; a values line by candle; pins by time stay moments whatever is asked.
  const when = new Date(NOW - 5 * TF.h1).toISOString()
  await $.tool.call({ tool: CHART_TOOL_NAME, layers: [{ name: 'model', values: [1, 2, 3, 4] }, { name: 'mine', step: 60_000, anchor: 'close', pins: [{ time: when, dir: 'up' }] }] })
  const model = storedLayer(store, 'model')
  expect(model?.step).toBe(TF.h1)
  expect(model?.byCandle).toBe(true)
  expect(model?.anchor).toBeUndefined()
  const mine = storedLayer(store, 'mine')
  expect(mine?.step).toBe(TF.h1)
  expect(mine?.anchor).toBeUndefined()
  expect(mine?.byCandle).toBeUndefined()
  // The layers painted before keep theirs.
  expect(storedLayer(store, 'cases')?.anchor).toBe('close')
})
