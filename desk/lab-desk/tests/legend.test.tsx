// Claude's drawings say what they are: the pins and spans a test, the Swarm, history, alerts or trades leave on the
// chart get a plain name in the legend row ("Past test trades"), in their own colour, without values.

import { expect, mock, test } from 'claude-code/testing'

import type { On } from 'claude-code'

import type { Candle, Layer } from '../types'
import { parseCandles } from '../hooks/data'
import { PALETTES } from '../hooks/draw'
import { compute, specsOf } from '../hooks/indicators'
import { addLayers, layerMarks } from '../hooks/layers'
import { CHART_TOOL_NAME, TEST_TOOL_NAME } from '../hooks/register'
import { autoPitch, deskSvg, showPickerLabel, viewCount } from '../hooks/svg'
import { NOW, PANE, TF, candlesFixture, engine, timeframes, tradeItems, typed } from './fixtures'

const HOUR = 3_600_000
const candles = parseCandles(candlesFixture(600))
const trend = specsOf(['ema 20', 'ema 50', 'ema 200']).map(s => compute(s, candles))
const back = (k: number) => (candles[candles.length - 1 - k] as Candle).t

/** The marks of pin layers on these candles: each named layer gets pins `k` candles back, in its own colour. */
function pinMarks(layers: { name: string; color: string; at: number[] }[]) {
  let all: Layer[] = []
  for (const l of layers) all = addLayers(all, 'BTC', { name: l.name, color: l.color, pins: l.at.map(k => ({ time: back(k), dir: 'up' })) }, candles, NOW).next
  return layerMarks(all, 'BTC', candles)
}

const hoverOf = (svg: string) => svg.slice(svg.indexOf('<g class="c">'), svg.indexOf('<g class="def">'))
const valuesOf = (svg: string) => [...svg.slice(svg.indexOf('<g class="def">')).matchAll(/<text x="([\d.]+)" y="(\d+)"><tspan/g)].map(m => `${m[1]},${m[2]}`)
const count = (svg: string, text: string) => svg.split(`>${text}<`).length - 1

function memStore(on: On): { store: Map<string, unknown>; files: Map<string, string> } {
  const store = new Map<string, unknown>()
  const files = new Map<string, string>()
  on('store.get', (_, e) => ({ value: store.get(e.key) }))
  on('store.set', (_, e) => {
    store.set(e.key, e.value)
    return { value: undefined }
  })
  on('store.delete', (_, e) => {
    store.delete(e.key)
    return { value: undefined }
  })
  on('store.keys', () => ({ value: [...store.keys()] }))
  on('fs.write', (_, e) => {
    files.set(e.path, e.text)
    return { value: undefined }
  })
  return { store, files }
}

test('a wide chart names the pins after the lines, once, in their colour; the hover and the values stay as they were', () => {
  const marks = pinMarks([{ name: 'test', color: '#8bc34a', at: [3, 9] }])
  const input = { candles, cursor: 0, fan: null, studies: trend, marks, bare: true, fluid: true, width: 1100, pitch: autoPitch(1100), live: true }
  const base = deskSvg(input, '1h', 'BTC', null)
  const svg = deskSvg({ ...input, named: [{ name: 'Past test trades', ink: '#8bc34a' }] }, '1h', 'BTC', null)
  expect(count(svg, 'Past test trades')).toBe(1)
  expect(count(base, 'Past test trades')).toBe(0)
  expect(svg).toMatch(/<rect x="[\d.]+" y="9" width="10" height="10" rx="2" fill="#8bc34a"\/><text class="t" x="[\d.]+" y="19">Past test trades<\/text>/)
  // It fits on the lines' row, so the chart under the legend does not move: every hover group is the same.
  expect(hoverOf(svg)).toBe(hoverOf(base))
  expect(valuesOf(svg)).toEqual(valuesOf(base))
  expect(svg).not.toMatch(/\b(buy|sell|signals?|targets?|edge)\b/i)
})

test('a narrow chart puts the names on a row under the stacked lines; the values keep their one column', () => {
  const marks = pinMarks([{ name: 'test', color: '#8bc34a', at: [3] }, { name: 'cases', color: '#ff9800', at: [5] }])
  const input = { candles, cursor: 0, fan: null, studies: trend, marks, bare: true, fluid: true, width: 520, priceH: 420, pitch: autoPitch(520), live: true }
  const base = deskSvg(input, '1h', 'BTC', null)
  const svg = deskSvg({ ...input, named: [{ name: 'Past test trades', ink: '#8bc34a' }, { name: 'Past cases', ink: '#ff9800' }] }, '1h', 'BTC', null)
  expect(valuesOf(svg)).toEqual(valuesOf(base))
  expect(new Set(valuesOf(svg).map(v => v.split(',')[0])).size).toBe(1)
  // The lines take rows 19, 37 and 55; both names share the next one, and the candles start under it.
  expect(svg).toMatch(/<rect x="6" y="63" width="10" height="10" rx="2" fill="#8bc34a"\/><text class="t" x="20" y="73">Past test trades<\/text>/)
  expect(svg).toMatch(/fill="#ff9800"\/><text class="t" x="[\d.]+" y="73">Past cases<\/text>/)
  expect(svg).toContain('<clipPath id="pp"><rect x="0" y="82"')
  expect((svg.match(/<g class="c">/g) ?? []).length).toBe((base.match(/<g class="c">/g) ?? []).length)
  expect(hoverOf(svg)).not.toContain('Past ')
})

test('nothing named, or a layer with no pin on the candles shown, leaves the picture byte for byte as before', () => {
  // 200 candles back is loaded but left of what an 770 px chart shows; a colour no pin wears names nothing either.
  const marks = pinMarks([{ name: 'test', color: '#8bc34a', at: [200, 210] }])
  for (const width of [430, 770, 1100]) {
    const input = { candles, cursor: 0, fan: null, studies: trend, marks, bare: true, fluid: true, width, pitch: autoPitch(width), live: true }
    const base = deskSvg(input, '1h', 'BTC', null)
    expect(deskSvg({ ...input, named: [] }, '1h', 'BTC', null)).toBe(base)
    expect(deskSvg({ ...input, named: [{ name: 'Past test trades', ink: '#8bc34a' }, { name: 'Past cases', ink: '#ff9800' }] }, '1h', 'BTC', null)).toBe(base)
  }
  const plain = { candles, cursor: 0, fan: null }
  expect(deskSvg({ ...plain, named: [] }, '1h', 'BTC', null)).toBe(deskSvg(plain, '1h', 'BTC', null))
  // A layer's own pins on the candles shown name it only while the chart draws them (a crowded chart may leave them out).
  const own = pinMarks([{ name: 'test', color: '#8bc34a', at: [3] }])
  const shown = { candles, cursor: 0, fan: null, studies: trend, bare: true, fluid: true, width: 770, pitch: autoPitch(770), live: true }
  const named = [{ name: 'Past test trades', ink: '#8bc34a', marks: own }]
  expect(deskSvg({ ...shown, marks: [], named }, '1h', 'BTC', null)).toBe(deskSvg({ ...shown, marks: [] }, '1h', 'BTC', null))
  expect(count(deskSvg({ ...shown, marks: own, named }, '1h', 'BTC', null), 'Past test trades')).toBe(1)
})

test('the names wrap at every width and never reach the price scale', () => {
  const layers = [
    { name: 'test', color: '#8bc34a', at: [2] },
    { name: 'swarm', color: '#e040fb', at: [4] },
    { name: 'tv alerts', color: '#ef6c00', at: [6] },
    { name: 'trades', color: '#ab47bc', at: [8] },
  ]
  const named = [
    { name: 'Past test trades', ink: '#8bc34a' },
    { name: 'Past Swarm trades', ink: '#e040fb' },
    { name: 'Your TradingView alerts', ink: '#ef6c00' },
    { name: 'Your trades', ink: '#ab47bc' },
  ]
  const marks = pinMarks(layers)
  for (let width = 280; width <= 1100; width += 41) {
    for (const studies of [[], trend]) {
      const svg = deskSvg({ candles, cursor: 0, fan: null, studies, marks, named, bare: true, fluid: true, width, pitch: autoPitch(width) }, '1h', 'BTC', null)
      const plotRight = Number(/<clipPath id="pp"><rect x="0" y="\d+" width="([\d.]+)"/.exec(svg)?.[1])
      const top = Number(/<clipPath id="pp"><rect x="0" y="(\d+)"/.exec(svg)?.[1])
      const rows = [...svg.matchAll(/<rect x="([\d.]+)" y="(\d+)" width="10" height="10" rx="2" fill="#[0-9a-f]+"\/><text class="t" x="[\d.]+" y="\d+">([^<]+)<\/text>/g)]
      const mine = rows.filter(m => named.some(n => n.name.startsWith(m[3] as string)))
      expect([width, mine.length]).toEqual([width, 4])
      for (const m of mine) {
        expect([width, m[3], Number(m[1]) + 14 + (m[3] as string).length * 7.4 <= plotRight]).toEqual([width, m[3], true])
        // Inside the legend band, over the candles.
        expect([width, m[3], Number(m[2]) + 10 <= top]).toEqual([width, m[3], true])
      }
    }
  }
})

test('after Test an idea the pane names its trades once, and the saved chart says the same', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(600) })
  mock.clock(on, { now: NOW })
  const { files } = memStore(on)
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  await $.command.run(typed('lab-ind', 'ema 20'))
  const r = await $.tool.call({ tool: TEST_TOOL_NAME, enter: 'close > open', hold: 2 })
  expect(String(r.result)).toMatch(/pinned|on the chart/i)
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const svg = String((await pane.find({ type: 'Svg' }))?.props?.source ?? '')
  // The name says how many of the test's trades the chart shows: "Past test trades · 2 of 14 in view".
  const named = (s: string) => s.split('>Past test trades').length - 1
  expect(named(svg)).toBe(1)
  expect(svg).toMatch(/fill="#8bc34a"\/><text class="t" x="[\d.]+" y="\d+">Past test trades · \d+ of \d+ in view<\/text>/)
  expect(hoverOf(svg)).not.toContain('Past test trades')
  await pane.unmount()
  expect((await $.command.run(typed('lab-chart', 'save'))).text).toMatch(/^Saved lab-charts\//)
  const saved = [...files.entries()].find(([k]) => /\d\.svg$/.test(k) && !k.includes('_test_'))?.[1] ?? ''
  expect(named(saved)).toBe(1)
  const card = [...files.entries()].find(([k]) => k.endsWith('_card.svg'))?.[1] ?? ''
  expect(named(card)).toBe(1)
})

test('a line layer keeps its one legend entry; a layer off the candles shown adds nothing; any other name as given', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(600) })
  mock.clock(on, { now: NOW })
  memStore(on)
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.tool.call({ tool: CHART_TOOL_NAME, coin: 'BTC', interval: '1h' })
  const iso = (h: number) => new Date(NOW - h * HOUR).toISOString()
  const r = await $.tool.call({
    tool: CHART_TOOL_NAME,
    layers: [
      { name: 'fair value', points: [{ time: iso(10), value: 95_500 }, { time: iso(5), value: 95_800 }, { time: iso(2), value: 96_000 }] },
      { name: 'model', points: [{ time: iso(9), value: 95_400 }, { time: iso(3), value: 95_600 }], pins: [{ time: iso(4), dir: 'up' }] },
      { name: 'cases', pins: [{ time: iso(6), dir: 'dot' }] },
      { name: 'my dots', pins: [{ time: iso(3), dir: 'down' }] },
      { name: 'old', pins: [{ time: iso(200), dir: 'up' }] },
      { name: 'ancient', pins: [{ time: '2020-01-01T00:00', dir: 'up' }] },
    ],
  })
  expect(String(r.result ?? r.deny)).toMatch(/Painted/)
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const svg = String((await pane.find({ type: 'Svg' }))?.props?.source ?? '')
  expect(count(svg, 'fair value')).toBe(1)
  expect(count(svg, 'model')).toBe(1)
  expect(count(svg, 'Past cases')).toBe(1)
  expect(count(svg, 'cases')).toBe(0)
  expect(count(svg, 'my dots')).toBe(1)
  expect(count(svg, 'old')).toBe(0)
  expect(count(svg, 'ancient')).toBe(0)
  await pane.unmount()
  // The Swarm's, the look-alikes', the TradingView alerts' and the own trades' layers by their plain names.
  await $.tool.call({ tool: CHART_TOOL_NAME, clear_layers: true })
  await $.tool.call({ tool: CHART_TOOL_NAME, layers: ['swarm', 'like now', 'tv alerts', 'trades'].map((name, k) => ({ name, pins: [{ time: iso(2 + k), dir: 'up' }] })) })
  const again = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const named = String((await again.find({ type: 'Svg' }))?.props?.source ?? '')
  for (const name of ['Past Swarm trades', 'Look-alikes', 'Your TradingView alerts', 'Your trades']) expect([name, count(named, name)]).toEqual([name, 1])
  expect(named).not.toMatch(/\b(buy|sell|signals?|targets?|edge)\b/i)
  await again.unmount()
})

test('the first open, with no layers, draws the same picture as before', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(600) })
  mock.clock(on, { now: NOW })
  memStore(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const svg = String((await pane.find({ type: 'Svg' }))?.props?.source ?? '')
  await pane.unmount()
  const [, w = '0', h = '0'] = /viewBox="0 0 (\d+) (\d+)"/.exec(svg) ?? []
  const width = Number(w)
  const shown = parseCandles(candlesFixture(600))
  const base = deskSvg(
    { candles: shown, cursor: 0, fan: null, palette: PALETTES.classic, compare: null, ghost: null, studies: [], marks: [], theme: 'dark', pitch: autoPitch(width), live: true, width, priceH: Number(h) - 54, bare: true, fluid: true },
    '1h',
    'BTC',
    null,
  )
  expect(svg).toBe(base)
})

test('two layers of one colour: only the one with a pin on the candles shown is named, and none after the replay point', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(600) })
  mock.clock(on, { now: NOW })
  memStore(on)
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.tool.call({ tool: CHART_TOOL_NAME, coin: 'BTC', interval: '1h' })
  const iso = (h: number) => new Date(NOW - h * HOUR).toISOString()
  // Both teal: the look-alikes on the newest candles, the other loaded but left of what the chart shows.
  const r = await $.tool.call({
    tool: CHART_TOOL_NAME,
    layers: [
      { name: 'like now', color: 'teal', pins: [{ time: iso(3), dir: 'up' }] },
      { name: 'my look', color: 'teal', pins: [{ time: iso(200), dir: 'up' }] },
    ],
  })
  expect(String(r.result ?? r.deny)).toMatch(/Painted/)
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const svg = String((await pane.find({ type: 'Svg' }))?.props?.source ?? '')
  await pane.unmount()
  expect(count(svg, 'Look-alikes')).toBe(1)
  expect(count(svg, 'my look')).toBe(0)
  // Bar replay hides the newest candles, and with them the look-alikes' pin: nothing is named.
  expect(String((await $.tool.call({ tool: CHART_TOOL_NAME, replay: '12' })).result ?? '')).toMatch(/12 later candles hidden/)
  const held = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const replayed = String((await held.find({ type: 'Svg' }))?.props?.source ?? '')
  await held.unmount()
  expect(replayed).toContain('<svg')
  expect(count(replayed, 'Look-alikes')).toBe(0)
  expect(count(replayed, 'my look')).toBe(0)
  expect(String((await $.tool.call({ tool: CHART_TOOL_NAME, replay: 'off' })).result ?? '')).toMatch(/Practice \(Replay\) off/)
})

test('a short, crowded chart leaves out the names that would sit on the candles', () => {
  const marks = pinMarks([
    { name: 'test', color: '#8bc34a', at: [2] },
    { name: 'swarm', color: '#e040fb', at: [4] },
    { name: 'cases', color: '#ff9800', at: [6] },
    { name: 'like now', color: '#00bcd4', at: [8] },
    { name: 'tv alerts', color: '#ef6c00', at: [10] },
    { name: 'trades', color: '#ab47bc', at: [12] },
  ])
  const named = [
    { name: 'Past test trades', ink: '#8bc34a' },
    { name: 'Past Swarm trades', ink: '#e040fb' },
    { name: 'Past cases', ink: '#ff9800' },
    { name: 'Look-alikes', ink: '#00bcd4' },
    { name: 'Your TradingView alerts', ink: '#ef6c00' },
    { name: 'Your trades', ink: '#ab47bc' },
  ]
  const sets: [string[], number][] = [
    [['ema 20', 'ema 50', 'ema 200', 'vwap', 'rsi 14', 'macd 12 26 9'], 160],
    [['ema 20', 'ema 50', 'ema 200', 'bb 20 2', 'vwap', 'supertrend 10 3'], 200],
  ]
  let left = 0
  for (const [ids, priceH] of sets) {
    const studies = specsOf(ids).map(s => compute(s, candles))
    for (const width of [300, 360, 430, 520]) {
      const svg = deskSvg({ candles, cursor: 0, fan: null, studies, marks, named, bare: true, fluid: true, width, priceH, lowerH: 70, pitch: autoPitch(width) }, '1h', 'BTC', null)
      const top = Number(/<clipPath id="pp"><rect x="0" y="(\d+)"/.exec(svg)?.[1])
      const mine = [...svg.matchAll(/fill="#[0-9a-f]+"\/><text class="t" x="[\d.]+" y="(\d+)">([^<]+)<\/text>/g)].filter(m => named.some(n => n.name === m[2]))
      expect([width, priceH, mine.length > 0]).toEqual([width, priceH, true])
      // Every name over the candles: the price pane's top is the legend's bottom, not pushed into it.
      for (const m of mine) expect([width, priceH, m[2], Number(m[1]) + 9 <= top]).toEqual([width, priceH, m[2], true])
      left += named.length - mine.length
    }
  }
  expect(left > 0).toBe(true)
})

/** The legend entries in one colour, in order. */
const entriesOf = (svg: string, ink = '#8bc34a') => [...svg.matchAll(new RegExp(`fill="${ink}"/><text class="t" x="[\\d.]+" y="\\d+">([^<]+)</text>`, 'g'))].map(m => m[1])

/** A test made on 1h with these [entry, exit] candles of `cs`, and what the desk gives the chart for it on `on`. */
function testOn(cs: readonly Candle[], legs: readonly (readonly [number, number])[], on: readonly Candle[]) {
  const layers = addLayers([], 'BTC', { name: 'test', color: '#8bc34a', step: TF.h1, anchor: 'close', ...tradeItems(cs, legs) }, cs, NOW).next
  const marks = layerMarks(layers, 'BTC', on)
  return { marks, named: [{ name: 'Past test trades', ink: '#8bc34a', marks, of: legs.length, step: TF.h1, lab: 'trades' as const }] }
}

test('count by pin or span overlap: a trade that runs into the chart from the left is in view; one wholly left of it is not', () => {
  // On a 770 px chart of n candles: one trade wholly left of it, one from left of it to 5 candles from its end (its pin
  // off the chart, its span on it), one wholly on it.
  const last = candles.length - 1
  const n = viewCount(candles, 770, autoPitch(770))
  expect(n < 400).toBe(true)
  const x = testOn(candles, [[last - n - 100, last - n - 50], [last - n - 20, last - 5], [last - 10, last - 8]], candles)
  const svg = deskSvg({ candles, cursor: 0, fan: null, marks: x.marks, named: x.named, bare: true, fluid: true, width: 770, pitch: autoPitch(770) }, '1h', 'BTC', null)
  expect(entriesOf(svg)).toEqual(['Past test trades · 2 of 3 in view'])
  // On 15m a 1h test's trades count where they are drawn, the quarter that closes their hour.
  const { m15, h1 } = timeframes(96)
  const q = testOn(h1, [[80, 84], [88, 90], [92, 94]], m15)
  const on15 = deskSvg({ candles: m15, cursor: 0, fan: null, marks: q.marks, named: q.named, bare: true, fluid: true, width: 1100, pitch: autoPitch(1100) }, '15m', 'BTC', null)
  expect(entriesOf(on15)).toEqual(['Past test trades · 1h · 3 of 3 in view'])
})

test('suffix only when intervals differ: "1h" on 15m, 4h and 1d, nothing on 1h; cases say it the same way; Claude\'s own pins never', () => {
  const { m15, h1, h4, d1 } = timeframes(96)
  const legs = [[86, 88], [90, 91], [92, 94]] as const
  for (const [cs, iv, made] of [[h1, '1h', ''], [m15, '15m', ' · 1h'], [h4, '4h', ' · 1h'], [d1, '1d', ' · 1h']] as const) {
    const x = testOn(h1, legs, cs)
    const svg = deskSvg({ candles: cs, cursor: 0, fan: null, marks: x.marks, named: x.named, bare: true, fluid: true, width: 1100, pitch: autoPitch(1100) }, iv, 'BTC', null)
    expect([iv, entriesOf(svg)]).toEqual([iv, [`Past test trades${made} · 3 of 3 in view`]])
    expect(svg).not.toMatch(/\b(buy|sell|signals?|targets?|edge)\b/i)
  }
  // Past cases (no count): the interval alone. Claude's own pins made on 1h, shown on 15m: their name as given.
  const cases = addLayers([], 'BTC', { name: 'cases', color: '#ff9800', step: TF.h1, anchor: 'close', pins: [{ time: (h1[90] as Candle).t, dir: 'up' }] }, h1, NOW).next
  const mine = addLayers([], 'BTC', { name: 'my dots', color: '#ab47bc', step: TF.h1, pins: [{ time: (h1[91] as Candle).t, dir: 'up' }] }, h1, NOW).next
  const cm = layerMarks(cases, 'BTC', m15)
  const mm = layerMarks(mine, 'BTC', m15)
  const named = [
    { name: 'Past cases', ink: '#ff9800', marks: cm, step: TF.h1, lab: 'cases' as const },
    { name: 'my dots', ink: '#ab47bc', marks: mm, step: TF.h1 },
  ]
  const svg = deskSvg({ candles: m15, cursor: 0, fan: null, marks: [...cm, ...mm], named, bare: true, fluid: true, width: 1100, pitch: autoPitch(1100) }, '15m', 'BTC', null)
  expect(entriesOf(svg, '#ff9800')).toEqual(['Past cases · 1h'])
  expect(entriesOf(svg, '#ab47bc')).toEqual(['my dots'])
  const own = deskSvg({ candles: h1, cursor: 0, fan: null, marks: layerMarks(cases, 'BTC', h1), named: [{ name: 'Past cases', ink: '#ff9800', marks: layerMarks(cases, 'BTC', h1), step: TF.h1, lab: 'cases' as const }], bare: true, fluid: true, width: 1100, pitch: autoPitch(1100) }, '1h', 'BTC', null)
  expect(entriesOf(own, '#ff9800')).toEqual(['Past cases'])
})

test('a Lab layer whose marks are all older than the candles held says so; Claude\'s own old pins still add nothing', () => {
  const { m15, h1 } = timeframes(96)
  const input = { candles: m15, cursor: 0, fan: null, marks: [], bare: true, fluid: true, width: 1100, pitch: autoPitch(1100) }
  const older = { name: 'Past test trades', ink: '#8bc34a', marks: [], step: TF.h1, lab: 'trades' as const, older: true }
  expect(entriesOf(deskSvg({ ...input, named: [older] }, '15m', 'BTC', null))).toEqual(['Past test trades · 1h · older than these candles'])
  expect(entriesOf(deskSvg({ ...input, candles: h1, named: [older] }, '1h', 'BTC', null))).toEqual(['Past test trades · older than these candles'])
  // An entry with no marks that is not the Lab's older layer is left out, byte for byte.
  expect(deskSvg({ ...input, named: [{ name: 'ancient', ink: '#8bc34a', marks: [], step: TF.h1 }] }, '15m', 'BTC', null)).toBe(deskSvg(input, '15m', 'BTC', null))
})

test('end to end: after a 1h test the legend says "1h" on 15m and 4h, the hover names the 1h candle, and on 1m the trades are older', { timeoutMs: 20000 }, async ($, on) => {
  const tf = timeframes(600)
  // The last 12 hours fall every hour, so "close > open" enters no trade there: the newest trade ends 12 hours back.
  const h1 = tf.h1.map((k, i) => (i >= tf.h1.length - 12 ? { ...k, o: Math.max(k.o, k.c), c: Math.min(k.o, k.c) } : k))
  const m1 = Array.from({ length: 300 }, (_, i) => ({ t: NOW - (300 - i) * 60_000, o: 50_000, h: 50_010, l: 49_990, c: 50_000 + (i % 7), v: 1 }))
  const rowsOf = (cs: readonly Candle[], iv: string, ms: number) => cs.map(c => ({ t: c.t, T: c.t + ms - 1, s: 'BTC', i: iv, o: c.o.toFixed(2), c: c.c.toFixed(2), h: c.h.toFixed(2), l: c.l.toFixed(2), v: c.v.toFixed(5), n: 100 }))
  const rows: Record<string, Record<string, unknown>[]> = { '1m': rowsOf(m1, '1m', 60_000), '15m': rowsOf(tf.m15, '15m', TF.m15), '1h': rowsOf(h1, '1h', TF.h1), '4h': rowsOf(tf.h4, '4h', TF.h4) }
  let asked = '1h'
  engine(on, { candleStatus: (_coin, iv) => void (asked = iv), candles: () => rows[asked] ?? rows['1h'] ?? [] })
  mock.clock(on, { now: NOW })
  memStore(on)
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  expect(String((await $.tool.call({ tool: TEST_TOOL_NAME, enter: 'close > open', hold: 1 })).result)).toMatch(/on the chart/i)
  const legendOn = async (iv: string) => {
    await $.command.run(typed('lab-chart', `BTC ${iv}`))
    const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
    const svg = String((await pane.find({ type: 'Svg' }))?.props?.source ?? '')
    await pane.unmount()
    return svg
  }
  const own = await legendOn('1h')
  expect(entriesOf(own).length).toBe(1)
  expect(entriesOf(own)[0]).toMatch(/^Past test trades · \d+ of \d+ in view$/)
  expect(own).not.toContain('candle of')
  for (const iv of ['15m', '4h']) {
    const svg = await legendOn(iv)
    expect([iv, entriesOf(svg).length]).toEqual([iv, 1])
    expect([iv, /^Past test trades · 1h · [1-9]\d* of \d+ in view$/.test(entriesOf(svg)[0] ?? '')]).toEqual([iv, true])
    // On the pane's width the hover's line says it once, for the way in and the way out: "Trade 3 on 1h · ...".
    expect([iv, /Trade \d+ (on 1h · |· 1h candle of \d+ [A-Z][a-z]{2} \d\d:00)/.test(svg)]).toEqual([iv, true])
  }
  const m1svg = await legendOn('1m')
  // The test's list is at hand, so the legend also says where its trades are reached (checkpoint 2a, fix 2).
  expect(entriesOf(m1svg)).toEqual(['Past test trades · 1h · older than these candles, pick one in Trades'])
})

test('1.5.5: plain candles say how to add lines, in the picker button\'s own words; anything on the chart replaces them', () => {
  const plain = (width: number, extra: Record<string, unknown> = {}) => deskSvg({ candles, cursor: 0, fan: null, bare: true, fluid: true, width, pitch: autoPitch(width), ...extra }, '1h', 'BTC', null)
  const def = (svg: string) => svg.slice(svg.indexOf('<g class="def">')).replace(/<[^>]+>/g, '')
  for (const width of [400, 720, 1100]) {
    const svg = plain(width)
    expect(svg).toContain(`Plain candles. Add lines with ${showPickerLabel(width)}.`)
    // Muted words, no swatch: it names nothing on the chart.
    expect(svg).toMatch(/<text class="t"[^>]*>Plain candles\./)
  }
  expect(showPickerLabel(400)).toBe('Show')
  expect(showPickerLabel(1100)).toBe('Show on chart')
  // A line, or pins, take its place.
  expect(def(plain(1100, { studies: trend }))).not.toContain('Plain candles')
  expect(plain(1100, { studies: trend })).not.toContain('Plain candles')
  expect(plain(1100, { marks: pinMarks([{ name: 'test', color: '#8bc34a', at: [5] }]) })).not.toContain('Plain candles')
  // Not on a chart that is not bare (the terminal's, the saved file's).
  expect(deskSvg({ candles, cursor: 0, fan: null, width: 1100 }, '1h', 'BTC', null)).not.toContain('Plain candles')
})
