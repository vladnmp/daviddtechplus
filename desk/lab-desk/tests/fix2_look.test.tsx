// Checkpoint 2a fixes (render 2), the trades' look: an older trade the layer keeps without its prices says its result
// in the result's colour, the picked trade's tag and its readout at rest never cover one another, a readout is solid,
// a layer whose trades are all older says where to reach them, the after-test jump frames for the pane's own candles,
// and the terminal marks a trade whose way in is left of the chart and never says "loading" under an error.

import { expect, test } from 'claude-code/testing'
import type { Candle, Layer, Mark } from '../types'
import { EXIT_CELL, deskCells } from '../hooks/cells'
import { candleIndexAt, layoutFor } from '../hooks/draw'
import { addLayers, layerMarks } from '../hooks/layers'
import { reachReset } from '../hooks/reach'
import { CHART_TOOL_NAME, READ_TOOL_NAME, SWARM_TOOL_NAME, TEST_TOOL_NAME, ZOOM_FULL } from '../hooks/register'
import { autoPitch, deskSvg } from '../hooks/svg'
import { testListReset } from '../hooks/testlist'
import { NOW, TF, tradeItems } from './fixtures'
import { barsOf } from './fixtures-fix1'
import { type Leg, TEST_INK, bars, inputOf, keyOf, readoutsOf, tradesLayer, tradesOf } from './fixtures-b2'
import { H, plain, quietEnd, settled, typed } from './fixtures-c'
import { cellRows, colsOf, deskD, hits, menuOf, mountAt, svgOf, textsOf } from './fixtures-d'

const h1 = bars('1h')
const n = h1.length
type Box = { x0: number; x1: number; y0: number; y1: number }
const meet = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1
/** The picked trade's "Trade 9" tag (the one pill with round ends). */
const tagOf = (svg: string): Box | null => {
  const m = /<rect x="([\d.-]+)" y="([\d.-]+)" width="([\d.]+)" height="16" rx="8" fill="[^"]+"\/><text [^>]*>Trade \d+<\/text>/.exec(svg)
  return m ? { x0: Number(m[1]), x1: Number(m[1]) + Number(m[3]), y0: Number(m[2]), y1: Number(m[2]) + 16 } : null
}
/** The plates of the readout at rest. */
const restOf = (svg: string): Box[] => {
  const own = readoutsOf(svg).find(r => r.isPicked)
  return [...(own?.svg ?? '').matchAll(/<rect class="ko" x="([\d.-]+)" y="([\d.-]+)" width="([\d.]+)" height="21" rx="4"\/>/g)].map(m => ({ x0: Number(m[1]), x1: Number(m[1]) + Number(m[3]), y0: Number(m[2]), y1: Number(m[2]) + 21 }))
}
/** Result labels at rest, with the box each takes (12 px text). */
const labelsOf = (svg: string) =>
  [...svg.slice(0, svg.indexOf('<g class="c">')).matchAll(/<text( class="t")? x="([\d.]+)" y="([\d.]+)" fill="(#[0-9a-f]{6})" font-size="12" text-anchor="(middle|start|end)"[^>]*paint-order="stroke">([^<]+)<\/text>/g)].map(m => {
    const [x, w] = [Number(m[2]), (m[6] as string).length * 6.9]
    const x0 = m[5] === 'middle' ? x - w / 2 : m[5] === 'end' ? x - w : x
    // `plain`: drawn with the plain text class, whose colour wins over the attribute wherever the picture's style is read.
    return { x0, x1: x0 + w, y0: Number(m[3]) - 10, y1: Number(m[3]) + 3, text: m[6] as string, fill: m[4] as string, plain: !!m[1] }
  })

test('an older trade kept without its prices says its result in the result\'s colour, its arrow plain, as the newer ones do', () => {
  // Twelve trades; the layer keeps prices for none of them here (as it does past its newest 20): pins alone.
  const legs: Leg[] = Array.from({ length: 12 }, (_, k) => [n - 120 + 9 * k, n - 116 + 9 * k] as Leg)
  const full = tradesLayer(legs)
  const bare = full.map((l): Layer => ({ ...l, spans: [] }))
  for (const theme of ['dark', 'light'] as const) {
    const [good, bad, text] = theme === 'dark' ? ['#26a69a', '#ef5350', '#9198a1'] : ['#00695c', '#c62828', '#6b7280']
    const svg = deskSvg(inputOf(h1, bare, { width: 1400, theme }), '1h', 'BTC', null)
    const labels = labelsOf(svg)
    expect(labels.length).toBeGreaterThan(6)
    for (const l of labels) {
      const want = /^[−-]/.test(l.text) ? bad : good
      // By its attribute alone, with no plain text class over it (that class's colour would win where the style is read).
      expect(`${theme} ${l.text}: ${l.fill} ${l.plain}`).toBe(`${theme} ${l.text}: ${want} false`)
    }
    expect(labels.some(l => /^[−-]/.test(l.text))).toBe(true)
    // No arrow in the layer's green: a lost trade never reads as a won one.
    expect(svg).not.toMatch(new RegExp(`<path d="M[\\d.]+ [\\d.]+l4 6h-8Z" fill="${TEST_INK}"/>`))
    expect(svg).toMatch(new RegExp(`<path d="M[\\d.]+ [\\d.]+l4 6h-8Z" fill="${text}"/>`))
    // With their prices the same labels are the same colours.
    const whole = labelsOf(deskSvg(inputOf(h1, full, { width: 1400, theme }), '1h', 'BTC', null))
    expect(whole.map(l => `${l.text} ${l.fill} ${l.plain}`)).toEqual(labels.map(l => `${l.text} ${l.fill} ${l.plain}`))
  }
  // A layer of the AI's own keeps its own colour on its labels.
  const mine = addLayers([], 'BTC', { name: 'mine', color: '#ff9800', pins: [{ time: (h1[n - 20] as Candle).t, dir: 'up', label: '−1.2%' }] }, h1, NOW).next
  const own = labelsOf(deskSvg({ candles: h1, cursor: 0, fan: null, marks: layerMarks(mine, 'BTC', h1), named: [{ name: 'mine', ink: '#ff9800', marks: layerMarks(mine, 'BTC', h1) }], bare: true, fluid: true, width: 1400, pitch: autoPitch(1400) }, '1h', 'BTC', null))
  expect(own.map(l => [l.text, l.fill, l.plain])).toEqual([['−1.2%', '#ff9800', true]])
  // No inline style anywhere: the picture at rest is plain attributes.
  expect(deskSvg(inputOf(h1, bare, { width: 1400 }), '1h', 'BTC', null)).not.toContain(' style="')
})

test('the picked trade: its tag is never under it where the readout rests, the readout is solid, and no result label or tag lies under the readout', () => {
  // A long trade with a stop and take profit, picked at every width: its zone runs to the top of the pane at some.
  const legs: Leg[] = [[n - 60, n - 20], [n - 58, n - 50], [n - 44, n - 40], [n - 30, n - 26], [n - 12, n - 8]]
  const layers = tradesLayer(legs)
  const trades = tradesOf(inputOf(h1, layers).marks)
  for (const width of [320, 400, 720, 1100, 1400])
    for (const m of trades) {
      const svg = deskSvg(inputOf(h1, layers, { width, pickedKey: keyOf(m) }), '1h', 'BTC', null)
      const where = `${width} trade ${m.info?.no}`
      const rest = restOf(svg)
      expect(`${where}: ${rest.length > 0}`).toBe(`${where}: true`)
      const pTop = Number(/<clipPath id="pp"><rect x="0" y="([\d.]+)"/.exec(svg)?.[1])
      const tag = tagOf(svg)
      // The tag, when drawn, is inside the pane and clear of the readout; when left out the readout names the trade.
      if (tag) {
        expect(`${where}: tag ${tag.y0 >= pTop}`).toBe(`${where}: tag true`)
        for (const r of rest) expect(`${where}: tag on readout ${meet(tag, r)}`).toBe(`${where}: tag on readout false`)
      } else expect(readoutsOf(svg).find(r => r.isPicked)?.words ?? '').toMatch(new RegExp(`^Trade ${m.info?.no}(?!\\d)`))
      for (const l of labelsOf(svg)) for (const r of rest) expect(`${where}: ${l.text} under readout ${meet(l, r)}`).toBe(`${where}: ${l.text} under readout false`)
      // The picked trade keeps its own result label.
      expect(labelsOf(svg).length).toBeGreaterThan(0)
      // Solid plates: nothing shows through a readout, at rest or hovered.
      expect(svg).not.toMatch(/<rect class="k" [^>]*height="21" rx="4"/)
    }
})

test('a trade whose own candles run along the bottom of the pane has its readout at the top', () => {
  // The market's lowest stretch in view: a short trade there sits where the readout rests.
  const view = h1.slice(-130)
  const low = view.reduce((at, c, i) => (c.l < (view[at] as Candle).l ? i : at), 0)
  const i = Math.max(n - 128, Math.min(n - 8, n - 130 + low - 1))
  const layers = tradesLayer([[i, i + 2]], 'test', h1, {})
  const m = tradesOf(inputOf(h1, layers).marks)[0] as Mark
  const svg = deskSvg(inputOf(h1, layers, { width: 1400, pickedKey: keyOf(m) }), '1h', 'BTC', null)
  const [pTop, pH] = [Number(/<clipPath id="pp"><rect x="0" y="([\d.]+)"/.exec(svg)?.[1]), Number(/<clipPath id="pp"><rect x="0" y="[\d.]+" width="[\d.]+" height="([\d.]+)"/.exec(svg)?.[1])]
  const rest = restOf(svg)
  expect(rest.length).toBe(1)
  expect((rest[0] as Box).y1).toBeLessThan(pTop + pH / 3)
  // Another trade, up in the pane, keeps its readout along the bottom.
  const high = view.reduce((at, c, k) => (c.h > (view[at] as Candle).h ? k : at), 0)
  const j = Math.max(n - 128, Math.min(n - 8, n - 130 + high - 1))
  const up = tradesLayer([[j, j + 2]], 'test', h1, {})
  const top = restOf(deskSvg(inputOf(h1, up, { width: 1400, pickedKey: keyOf(tradesOf(inputOf(h1, up).marks)[0] as Mark) }), '1h', 'BTC', null))
  expect((top[0] as Box).y0).toBeGreaterThan(pTop + (2 * pH) / 3)
})

test('a layer whose trades are all older than the candles says where to reach them, in fewer words in a narrow chart, never the bare name', () => {
  const m15 = bars('15m')
  const entriesOf = (svg: string) => [...svg.slice(0, svg.indexOf('<g class="c">')).matchAll(/<text class="t" x="[\d.]+" y="[\d.]+"[^>]*>(Past test trades[^<]*)<\/text>/g)].map(m => m[1])
  const older = { name: 'Past test trades', ink: '#8bc34a', marks: [], step: TF.h1, lab: 'trades' as const, older: true, inMenu: true }
  const at = (width: number, named: object) => entriesOf(deskSvg({ candles: m15, cursor: 0, fan: null, marks: [], named: [named as never], bare: true, fluid: true, width, pitch: autoPitch(width) }, '15m', 'BTC', null))
  expect(at(1100, older)).toEqual(['Past test trades · 1h · older than these candles, pick one in Trades'])
  expect(at(720, older)).toEqual(['Past test trades · 1h · older than these candles, pick one in Trades'])
  expect(at(400, older)).toEqual(['Past test trades · older, see Trades'])
  expect(at(320, older)).toEqual(['Past test trades · older'])
  // With no list to pick from (a layer kept by 1.5.4), the words name no menu.
  const bare = { ...older, inMenu: false }
  expect(at(1100, bare)).toEqual(['Past test trades · 1h · older than these candles'])
  expect(at(320, bare)).toEqual(['Past test trades · older'])
})

test('the after-test jump and a timeframe switch frame the trade for the candles this pane shows: in a narrow pane it sits in the middle', { timeoutMs: 180_000 }, async ($, on) => {
  reachReset()
  testListReset()
  const w = await deskD($, on, 'desktop', 'BTC 15m', { series: quietEnd })
  for (const px of [320, 400]) {
    const pane = await mountAt($, 'desktop', colsOf(px), 34)
    const reply = String((await $.tool.call({ tool: TEST_TOOL_NAME, enter: 'close > open', hold: 4, interval: '15m' } as never)).result ?? '')
    expect(reply).toMatch(/The chart now shows that one\./)
    await settled(() => w.reads.some(r => r.interval === '15m' && r.asked > 4000))
    const svg = await svgOf(pane)
    const shown = hits(svg)
    expect(shown).toBeLessThan(60)
    // The picked trade's way in, counted in candles from the left edge: near the middle, never at the edge.
    const own = readoutsOf(svg).find(r => r.isPicked)
    const groups = svg.slice(svg.indexOf('<g class="c">'), svg.indexOf('<g class="def">')).split('<g class="c">').slice(1)
    const first = groups.findIndex(g => new RegExp(`<g class="h[^"]* q${own?.k}[ "]`).test(g))
    expect(`${px}: ${first >= Math.floor(shown * 0.3) && first <= Math.ceil(shown * 0.6)} (${first} of ${shown})`).toBe(`${px}: true (${first} of ${shown})`)
    // chart_read tells the same place.
    expect(String((await $.tool.call({ tool: READ_TOOL_NAME, candles: 1 } as never)).result ?? '')).toMatch(/^Looking back: /m)
    await pane.press({ key: 'now' })
    await pane.unmount()
  }
  // A 1h trade picked, then 15m in a narrow pane: its way in is on the chart.
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  await $.tool.call({ tool: TEST_TOOL_NAME, enter: 'close > open', hold: 2, interval: '1h' } as never)
  const pane = await mountAt($, 'desktop', colsOf(400), 34)
  const row = (await menuOf(pane)).rows[6] as { value: string; label: string }
  await pane.select({ key: 'trades', value: row.value })
  await pane.select({ key: 'interval', value: '15m' })
  await settled(() => false, 20)
  const svg = await svgOf(pane)
  const own = readoutsOf(svg).find(r => r.isPicked)
  expect(own?.words ?? '').toMatch(new RegExp(`^Trade ${row.label.split(' · ')[0]}(?!\\d)`))
  const groups = svg.slice(svg.indexOf('<g class="c">'), svg.indexOf('<g class="def">')).split('<g class="c">').slice(1)
  const named = groups.map(g => new RegExp(`<g class="h[^"]* q${own?.k}[ "]`).test(g))
  // Both ends of the short trade are in view, with candles before its way in.
  expect(named.indexOf(true)).toBeGreaterThan(3)
  expect(named.lastIndexOf(true)).toBeLessThan(groups.length - 3)
  await pane.unmount()
})

test('the terminal marks the way out of a trade whose way in is left of the chart', () => {
  const wave = plain(200)
  const INK = '#8bc34a'
  const columns = 60
  const L = layoutFor({ candles: wave, cursor: 0, fan: null }, columns)
  const firstAt = wave.length - L.shown.length
  // One trade from before the first candle shown to ten candles in; one wholly in view.
  const layer = addLayers([], 'BTC', { name: 'test', color: INK, step: TF.h1, anchor: 'close', ...tradeItems(wave, [[firstAt - 6, firstAt + 10], [firstAt + 20, firstAt + 24]]) }, wave, NOW).next
  const marks = layerMarks(layer, 'BTC', wave)
  const cells = deskCells({ candles: wave, cursor: 0, fan: null, marks }, columns, 24)
  const col = (t: number) => L.plot - L.shown.length + candleIndexAt(L.shown, t)
  const diamonds = cells.flatMap((c, i) => (c[0] === EXIT_CELL ? [i % columns] : []))
  // One diamond, on the candle the cut trade closed on; the trade wholly in view keeps its arrow alone.
  expect(diamonds).toEqual([col((wave[firstAt + 10] as Candle).t)])
  expect(cellRows(cells, columns).join('')).toContain('▲')
  // With no trade cut by the left edge nothing is added.
  const inView = layerMarks(addLayers([], 'BTC', { name: 'test', color: INK, step: TF.h1, anchor: 'close', ...tradeItems(wave, [[firstAt + 20, firstAt + 24]]) }, wave, NOW).next, 'BTC', wave)
  expect(deskCells({ candles: wave, cursor: 0, fan: null, marks: inView }, columns, 24).some(c => c[0] === EXIT_CELL)).toBe(false)
})

test('the terminal\'s foot line says "no candles yet" when the read failed, "loading" only while it runs', { timeoutMs: 120_000 }, async ($, on) => {
  await deskD($, on, 'terminal', 'BTC 1h', { fail: interval => interval === '4h' })
  await $.command.run(typed('lab-chart', 'BTC 4h'))
  await settled(() => false, 20)
  for (const cols of [60, 120]) {
    const term = await mountAt($, 'terminal', cols, 30)
    const foot = (await textsOf(term)).find(t => /^READ-ONLY/.test(t)) ?? ''
    expect(foot).toMatch(/^READ-ONLY · no candles yet · /)
    expect(foot).not.toContain('loading')
    await term.unmount()
  }
})

test('a chart with much on it: − says so where a wider view would draw no more candles, and every view keeps its hover', { timeoutMs: 180_000 }, async ($, on) => {
  reachReset()
  testListReset()
  const w = await deskD($, on, 'desktop', 'BTC 1h')
  await $.tool.call({ tool: CHART_TOOL_NAME, add: ['bb 20 2', 'keltner 20 2 10', 'donchian 20', 'supertrend 10 3', 'rsi 14', 'macd 12 26 9'] } as never)
  await $.tool.call({ tool: TEST_TOOL_NAME, enter: 'close > open', hold: 2 } as never)
  await $.tool.call({ tool: SWARM_TOOL_NAME, rules: ['close < open hold 2', 'close < open hold 3', 'close < open hold 4'], coin: 'BTC', interval: '1h' } as never)
  const pane = await mountAt($, 'desktop', colsOf(1400), 40)
  const seen: number[] = [hits(await svgOf(pane))]
  for (let k = 0; k < 5; k++) {
    await pane.press({ key: 'zoom-out' })
    const svg = await svgOf(pane)
    expect(svg.length).toBeLessThanOrEqual(110_000)
    seen.push(hits(svg))
  }
  // Every view answers a hover, and a press that would change nothing says why instead.
  expect(seen.every(n => n > 0)).toBe(true)
  expect(w.toasts).toContain(ZOOM_FULL)
  for (let k = 1; k < seen.length; k++) expect(seen[k] as number).toBeGreaterThanOrEqual(seen[k - 1] as number)
  await pane.unmount()
})

test('a position with two plans on 4h at 720, 1100 and 1400 px: the fill\'s label covers no tag of the position or a plan', { timeoutMs: 180_000 }, async ($, on) => {
  const WALLET = '0x12ab000000000000000000000000000000009f3c'
  const stateOf = (rows: Record<string, unknown>[]) => ({ marginSummary: {}, crossMarginSummary: {}, withdrawable: '0', time: NOW, assetPositions: rows.map(position => ({ type: 'oneWay', position })) })
  const posRow = (coin: string, szi: string, entryPx: string, liquidationPx: string | null) => ({ coin, szi, entryPx, liquidationPx, unrealizedPnl: '0', positionValue: '0', returnOnEquity: '0', leverage: { type: 'cross', value: 10 }, marginUsed: '0' })
  const trigger = (coin: string, side: 'A' | 'B', triggerPx: string) => ({ coin, side, limitPx: triggerPx, sz: '0.0', oid: 1, timestamp: NOW, triggerCondition: 'Price below', isTrigger: true, triggerPx, children: [], isPositionTpsl: true, reduceOnly: true, orderType: 'Stop Market', origSz: '0.0', tif: null, cloid: null })
  const cs = barsOf('1h')
  const last = (cs.at(-1) as Candle).c
  const lo = Math.min(...cs.slice(-80).map(c => c.l))
  const hi = Math.max(...cs.slice(-80).map(c => c.h))
  const entry = Math.round(last - last * 0.002)
  const w = await deskD($, on, 'desktop', 'BTC 1h', {
    series: barsOf as never,
    markets: true,
    position: (user: string, dex: string | null) => (user === WALLET && dex !== 'xyz' ? stateOf([posRow('BTC', '0.25', String(entry), String(Math.round(lo * 0.97)))]) : stateOf([])),
    orders: (user: string, dex: string | null) => (user === WALLET && dex === null ? [trigger('BTC', 'A', String(Math.round(lo + 100))), trigger('BTC', 'A', String(Math.round(hi - 100)))] : []),
    fills: (user: string) => (user === WALLET ? [{ coin: 'BTC', px: String(entry), sz: '0.25', side: 'B', time: NOW - 20 * H + 60_000, startPosition: '0', dir: 'Open Long', closedPnl: '0', fee: '1', oid: 1, tid: 1 }] : []),
  } as never)
  await $.command.run(typed('lab-trades', WALLET))
  await w.clock.advance(31_000)
  const pn = Math.round(last)
  await $.command.run(typed('lab-mark', `plan ${pn} stop ${Math.round(pn * 0.992)} take ${Math.round(pn * 1.012)}`))
  const k3 = cs.at(-20) as Candle
  const pe = Math.round(k3.c)
  await $.tool.call({ tool: CHART_TOOL_NAME, marks: [{ kind: 'plan', time: new Date(k3.t).toISOString(), price: pe, stop: Math.round(pe * 0.99), take: Math.round(pe * 1.01), label: 'pullback' }] } as never)
  await w.clock.advance(1_000)
  await $.command.run(typed('lab-chart', 'BTC 4h'))
  await settled(() => w.reads.some(x => x.interval === '4h'), 100)
  let seen = 0
  for (const px of [720, 1100, 1400]) {
    const pane = await mountAt($, 'desktop', colsOf(px), 34)
    const svg = await svgOf(pane)
    await pane.unmount()
    const lab = /<text class="t" x="([\d.]+)" y="([\d.]+)" fill="#[0-9a-f]{6}" font-size="12" text-anchor="(middle|start|end)"[^>]*>(long 0\.250)<\/text>/.exec(svg)
    const tags = [...svg.matchAll(/<rect (?:class="ko?" )?x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="16" rx="3"(?: fill="#[0-9a-f]{6}")?\/>(?:<path [^>]*\/>)?<text [^>]*>([^<]+)<\/text>/g)].map(x => ({ x: Number(x[1]), y: Number(x[2]), w: Number(x[3]), s: x[4] as string }))
    expect([px, tags.some(t => /^Liquidation /.test(t.s)), tags.some(t => /^Entry /.test(t.s))]).toEqual([px, true, true])
    if (!lab) continue
    seen++
    const wd = 'long 0.250'.length * 6.9
    const x0 = lab[3] === 'middle' ? Number(lab[1]) - wd / 2 : lab[3] === 'end' ? Number(lab[1]) - wd : Number(lab[1])
    const y0 = Number(lab[2]) - 10
    expect([px, tags.filter(t => x0 < t.x + t.w && x0 + wd > t.x && y0 < t.y + 16 && y0 + 13 > t.y).map(t => t.s)]).toEqual([px, []])
  }
  expect(seen).toBe(3)
})
