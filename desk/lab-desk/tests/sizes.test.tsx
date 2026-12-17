// Sizes: the desktop chart fills a tall pane at any width, a narrow pane shortens its words instead of cutting them,
// crowded labels and tags never cover one another, and the saved pictures grow in a wide window while keeping their
// own size for a page that shows them as an image.

import type { On } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'

import type { Candle, Mark, TradeInfo } from '../types'
import { parseCandles } from '../hooks/data'
import { fitLine, readout } from '../hooks/draw'
import { SOURCE_LINE } from '../hooks/forecast'
import { TEST_TOOL_NAME, shrinksSvg } from '../hooks/register'
import { TAG_ROOM, deskSvg, tradeRow, tradeStep } from '../hooks/svg'
import { addLayers, layerMarks } from '../hooks/layers'
import { TESTER_GROW_W, TESTER_W, testerSvg } from '../hooks/tester'
import { honestTest, parseTest } from '../hooks/honest'
import { parseTestWords } from '../hooks/register'
import { NOW, PANE, candlesFixture, engine, typed } from './fixtures'
import { bars, inputOf, keyOf, tradesLayer, tradesOf } from './fixtures-b2'

type Node = { type: string; props: Record<string, unknown>; children: (Node | string)[] }

const textOf = (n: Node | string): string => (typeof n === 'string' ? n : (n.children ?? []).map(textOf).join(''))
const all = (n: Node | string, pick: (x: Node) => boolean): Node[] => (typeof n === 'string' ? [] : [...(pick(n) ? [n] : []), ...(n.children ?? []).flatMap(c => all(c, pick))])
/** The desktop pane's columns for a width in px, as the pane reads them back (7.7 px a column). */
const colsOf = (px: number) => Math.round(px / 7.7)

function memStore(on: On): void {
  const m = new Map<string, unknown>()
  on('store.get', (_, e) => ({ value: m.get(e.key) }))
  on('store.set', (_, e) => (m.set(e.key, e.value), { value: undefined }))
  on('store.delete', (_, e) => (m.delete(e.key), { value: undefined }))
  on('store.keys', () => ({ value: [...m.keys()] }))
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const mountAt = ($: any, surface: 'desktop' | 'terminal', columns: number, rows: number) =>
  $.ui.mount({ ...PANE, surface, props: { ...PANE.props, bodyColumns: columns, scroll: { offset: 0, bodyRows: rows } } })

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function chartOpen($: any, on: On, candles = candlesFixture(300)): Promise<void> {
  on('ui.toast', () => ({ value: undefined }))
  engine(on, { candles: () => candles })
  mock.clock(on, { now: NOW })
  memStore(on)
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  await $.command.run(typed('lab-ind', 'ema 20, ema 50, rsi 14'))
  const m = await mountAt($, 'desktop', 94, 34)
  if (await m.find({ key: 'guide-skip' })) await m.press({ key: 'guide-skip' })
  await m.unmount()
}

test('fitLine takes the longest form that fits, else the shortest; the readout drops "N back" before it cuts a price', () => {
  expect(fitLine(20, ['a long form of it', 'short'])).toBe('a long form of it')
  expect(fitLine(10, ['a long form of it', 'short'])).toBe('short')
  expect(fitLine(3, ['a long form of it', 'short'])).toBe('short')
  const cs = parseCandles(candlesFixture(100))
  const narrow = readout(cs, 16, '1h', 40)
  expect(narrow.length).toBeLessThanOrEqual(40)
  expect(narrow).toMatch(/^O [\d,]+ H [\d,]+ L [\d,]+ C [\d,]+$/)
  expect(readout(cs, 16, '1h', 60)).toMatch(/^16 back · O /)
})

test('a trade in fewer words: the Trades row without how it closed, the stepped line in the columns it has', () => {
  const info: TradeInfo = { no: 39, of: 44, side: 'long', entry: 100, exit: 100.5, ret: 0.005, how: 'closed after 2 candles' }
  const t = Date.UTC(2026, 10, 15, 20)
  expect(tradeRow(info, t, false)).toBe('39 · 15 Nov 20:00 · Won 0.5% · after 2 candles')
  expect(tradeRow(info, t, false, true)).toBe('39 · 15 Nov 20:00 · Won 0.5%')
  expect(tradeStep(info)).toBe('Trade 39 of 44 · Won 0.5% · closed after 2 candles')
  expect(tradeStep(info, 45)).toBe('Trade 39 of 44 · Won 0.5% · after 2 candles')
  expect(tradeStep(info, 40)).toBe('Trade 39 of 44 · Won 0.5%')
})

test('desktop: the chart fills a tall pane at any width (no cap at the pane width or at 720 px)', { timeoutMs: 30_000 }, async ($, on) => {
  await chartOpen($, on)
  for (const [px, rows, least] of [
    [360, 70, 900],
    [720, 70, 1000],
    [1400, 70, 1000],
  ] as const) {
    const m = await mountAt($, 'desktop', colsOf(px), rows)
    const svg = all((await m.drawn()) as Node, n => n.type === 'Svg')[0]
    const h = Number(svg?.props.height)
    // Taller than the old caps allowed, and never taller than the pane.
    expect(h).toBeGreaterThan(least)
    expect(h).toBeLessThan(rows * 21)
    await m.unmount()
  }
  // A pane of usual height keeps its chart as before: the caps never bound there.
  const m = await mountAt($, 'desktop', colsOf(720), 34)
  const h = Number(all((await m.drawn()) as Node, n => n.type === 'Svg')[0]?.props.height)
  expect(h).toBeGreaterThan(300)
  expect(h).toBeLessThan(34 * 21)
  await m.unmount()
})

test('desktop: a narrow pane\'s Trades menu drops how each trade closed, so the closed menu fits the pane', { timeoutMs: 60_000 }, async ($, on) => {
  await chartOpen($, on, candlesFixture(600))
  await $.tool.call({ tool: TEST_TOOL_NAME, enter: 'close > open', hold: 2 })
  for (const [px, isShort] of [
    [320, true],
    [720, false],
  ] as const) {
    const m = await mountAt($, 'desktop', colsOf(px), 34)
    const menu = all((await m.drawn()) as Node, n => n.type === 'Select' && n.props.label === 'Trades')[0]
    // 1.5.5: the rows are the trades (their keys), each saying how it closed in the menu's own words.
    const rows = ((menu?.props.options ?? []) as { value: string; label: string }[]).filter(o => /^\d+:\d+:\d+$/.test(o.value))
    expect(rows.length).toBeGreaterThan(0)
    for (const r of rows) expect(/ · (closed (after|by rule|at stop|at take profit)|still open)/.test(r.label)).toBe(!isShort)
    // A picker's px (as the pane counts them) inside the pane.
    if (isShort) for (const r of rows) expect(Math.round((6 + r.label.length) * 7.2 + 52)).toBeLessThanOrEqual(px)
    await m.unmount()
  }
})

test('terminal at 40 columns: the lines keep their instruction and score, the links wrap instead of being cut', { timeoutMs: 60_000 }, async ($, on) => {
  await chartOpen($, on, candlesFixture(600))
  await $.tool.call({ tool: TEST_TOOL_NAME, enter: 'close > open', hold: 2 })
  const m = await mountAt($, 'terminal', 40, 30)
  // Far enough back that the chart looks back.
  for (let k = 0; k < 6; k++) await m.press({ key: 'trade-prev' })
  const tree = (await m.drawn()) as Node
  const lines = all(tree, n => n.type === 'Text' && n.props.wrap === 'truncate-end').map(textOf)
  for (const l of lines) expect(l.length).toBeLessThanOrEqual(40)
  expect(lines.some(l => /^Looking back\. Press Now for live\.$/.test(l))).toBe(true)
  expect(lines.some(l => /^Trade \d+ of \d+ · (Won|Lost|Flat) [\d.]+%/.test(l))).toBe(true)
  expect(lines.some(l => /^READ-ONLY · [\d:]+ UTC · Hyperliquid$/.test(l))).toBe(true)
  // The source line on rows of its own under the buttons, whole.
  const wrapped = all(tree, n => n.type === 'Text' && n.props.wrap === 'wrap').map(textOf)
  expect(wrapped).toContain(SOURCE_LINE)
  await m.unmount()
  // Wide enough: the source line sits beside the buttons, as before.
  const wide = (await (await mountAt($, 'terminal', 120, 30)).drawn()) as Node
  expect(all(wide, n => n.type === 'Text' && n.props.wrap === 'wrap').map(textOf)).not.toContain(SOURCE_LINE)
})

test('terminal at 40 columns in practice: the REPLAY line keeps the score', { timeoutMs: 60_000 }, async ($, on) => {
  await chartOpen($, on)
  const m = await mountAt($, 'terminal', 40, 30)
  await m.press({ key: 'replay' })
  await m.press({ key: 'guess-up' })
  const lines = all((await m.drawn()) as Node, n => n.type === 'Text' && n.props.wrap === 'truncate-end').map(textOf)
  const replay = lines.find(l => l.startsWith('REPLAY'))
  expect(replay).toBeDefined()
  expect((replay ?? '').length).toBeLessThanOrEqual(40)
  expect(replay).toMatch(/^REPLAY · (✓ right|✗ not this time|same price, no score)/)
  await m.unmount()
})

const close = (cs: readonly Candle[], i: number) => (cs[i] as Candle).c

test('a position and a plan in a narrow chart: the price pane grows so their tags never cover one another', () => {
  const cs = parseCandles(candlesFixture(300))
  const last = close(cs, cs.length - 1)
  const plan: Mark = { coin: 'BTC', kind: 'plan', price: last - 300, stop: last - 1200, take: last + 1100, t: (cs[cs.length - 30] as Candle).t, label: 'plan' }
  const position = { side: 'long' as const, entry: last - 200, stops: [last - 900], takes: [last + 600], liquidation: last - 3000, from: (cs[cs.length - 20] as Candle).t }
  const svg = deskSvg({ candles: cs, cursor: 0, fan: null, marks: [plan], position, width: 360, fluid: true, priceH: 160, lowerH: 70 }, '1h', 'BTC', null)
  const H = Number(/viewBox="0 0 [\d.]+ ([\d.]+)"/.exec(svg)?.[1])
  // Seven tags of 16 px under the legend, plus their margins: more than the 160 px asked for.
  expect(H).toBeGreaterThanOrEqual(28 + 26 + 16 * 7 + TAG_ROOM)
  const boxes = [...svg.matchAll(/<rect (?:class="ko?" )?x="([\d.-]+)" y="([\d.-]+)" width="([\d.]+)" height="16" rx="3"/g)].map(m => ({ x: Number(m[1]), y: Number(m[2]), w: Number(m[3]) }))
  // The entry's label, the position's stop, take profit and liquidation on the scale, and the plan's entry: with the
  // last price's tag keeping its place on the scale the plan's stop and take profit have no room there and give way
  // (checkpoint 2a, fix 2); the legend names the position's prices.
  expect(boxes.length).toBeGreaterThanOrEqual(4)
  expect(svg.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')).toMatch(/Your long · stop [\d,]+ · take profit [\d,]+ · liquidation [\d,]+/)
  for (const a of boxes) for (const b of boxes) if (a !== b) expect(a.x < b.x + b.w && b.x < a.x + a.w && Math.abs(a.y - b.y) < 15).toBe(false)

  // One plan counts: five plans in a wide pane leave the chart the height the pane gave it, so the page does not scroll.
  const five = Array.from({ length: 5 }, (_, k) => ({ ...plan, price: plan.price + 150 * k }))
  const wide = deskSvg({ candles: cs, cursor: 0, fan: null, marks: five, position, width: 720, fluid: true, priceH: 300, lowerH: 70 }, '1h', 'BTC', null)
  expect(Number(/viewBox="0 0 [\d.]+ ([\d.]+)"/.exec(wide)?.[1])).toBe(28 + 300 + 26)
})

/** The labels a chart draws in one ink, with the box each takes (12 px text, 6.9 px a character). */
function labelsIn(svg: string, ink: string): { x0: number; x1: number; y: number; text: string }[] {
  const re = new RegExp(`<text class="t" x="([\\d.]+)" y="([\\d.]+)" fill="${ink}" font-size="12" text-anchor="(middle|start|end)"[^>]*>([^<]+)</text>`, 'g')
  return [...svg.matchAll(re)].map(m => {
    const [x, w] = [Number(m[1]), (m[4] as string).length * 6.9]
    const x0 = m[3] === 'middle' ? x - w / 2 : m[3] === 'end' ? x - w : x
    return { x0, x1: x0 + w, y: Number(m[2]), text: m[4] as string }
  })
}
const arrowsIn = (svg: string, ink: string) => svg.split(`l4 6h-8Z" fill="${ink}"/>`).length - 1

test('Lab trades\' pin labels that would run into one another are thinned, the newest kept; other pins keep every label', () => {
  const cs = parseCandles(candlesFixture(300))
  const at = (i: number) => (cs[i] as Candle).t
  const n = cs.length
  // 20 one-candle trades side by side (a layer's most spans), each with its result pinned under its exit candle.
  const ks = Array.from({ length: 20 }, (_, k) => n - 41 + 2 * k)
  const trades = ks.map((i, k) => {
    const ret = k % 3 === 0 ? -0.007 : 0.005
    return { from: at(i), to: at(i + 1), trade: ret > 0 ? 'won' : 'lost', info: { no: k + 1, of: 20, side: 'long', entry: (cs[i] as Candle).c, exit: (cs[i + 1] as Candle).c, ret, how: 'closed after 1 candle' } }
  })
  const pins = ks.map((i, k) => ({ time: at(i + 1), dir: 'up', label: k === 19 ? '+0.9%' : k % 3 === 0 ? '-0.7%' : '+0.5%' }))
  const own = ks.map(i => ({ time: at(i + 1), dir: 'up', label: 'mine' }))
  const lay = addLayers([], 'BTC', [{ name: 'test', color: 'green', spans: trades, pins }, { name: 'own', color: 'orange', pins: own }], cs, NOW).next
  const [tradeInk, ownInk] = ['test', 'own'].map(name => lay.find(l => l.name === name)?.ink ?? '')
  const draw = (width: number, name: string) => deskSvg({ candles: cs, cursor: 0, fan: null, marks: layerMarks(lay.filter(l => l.name === name), 'BTC', cs), width, fluid: true }, '1h', 'BTC', null)
  const svg = draw(360, 'test')
  const kept = labelsIn(svg, tradeInk as string)
  // Fewer labels than pins, and none of them overlapping; every pin keeps its arrow.
  expect(kept.length).toBeGreaterThan(0)
  expect(kept.length).toBeLessThan(arrowsIn(svg, tradeInk as string))
  for (const a of kept) for (const b of kept) if (a !== b) expect(a.x0 < b.x1 + 2 && b.x0 < a.x1 + 2 && Math.abs(a.y - b.y) < 13).toBe(false)
  // The newest trade's label is kept.
  expect(kept.map(l => l.text)).toContain('+0.9%')
  // A member's own pins (no trade under them) keep every label, as before.
  const mine = draw(360, 'own')
  expect(arrowsIn(mine, ownInk as string)).toBe(arrowsIn(svg, tradeInk as string))
  expect(labelsIn(mine, ownInk as string).length).toBe(arrowsIn(mine, ownInk as string))
})

test('the saved chart file grows in a wide window; its width and height stay, and the card does not grow', { timeoutMs: 60_000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(300) })
  mock.clock(on, { now: NOW })
  memStore(on)
  const files = new Map<string, string>()
  on('fs.write', (_, e) => (files.set(e.path, e.text), { value: undefined }))
  on('ui.toast', () => ({ value: undefined }))
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  await $.command.run(typed('lab-chart', 'save'))
  const saved = [...files].filter(([k]) => k.endsWith('.svg'))
  const chart = saved.find(([k]) => !k.endsWith('_card.svg'))?.[1] ?? ''
  const card = saved.find(([k]) => k.endsWith('_card.svg'))?.[1] ?? ''
  const root = /^<svg [^>]*>/.exec(chart)?.[0] ?? ''
  const [, w, h] = /\bwidth="(\d+)" height="(\d+)"/.exec(root) ?? []
  expect(Number(w)).toBeGreaterThan(0)
  expect(root).toContain('style="max-width:100%;height:auto"')
  expect(chart.slice(root.length)).toMatch(new RegExp(`^<style>@media \\(min-width:${Number(w) + 1}px\\)\\{:root\\{width:min\\(100%,[\\d.]+vh\\)\\}\\}</style>`))
  expect(chart.split('max-width:100%').length - 1).toBe(1)
  expect(Number(h)).toBeGreaterThan(0)
  expect(card).toContain('style="max-width:100%;height:auto"')
  // The card never grows (the chart's own hover may still ease, behind its reduced-motion rule).
  expect(card).not.toContain('@media (min-width')
})

test('the grow rule keeps the root as it was; the test picture grows to 1100 px and keeps its own size for an image', () => {
  const chart = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 450" width="720" height="450" font-size="13"><rect/></svg>'
  const grown = shrinksSvg(chart, 'window')
  expect(grown).toMatch(/^<svg [^>]*width="720" height="450"[^>]* style="max-width:100%;height:auto">/)
  expect(grown).toContain('<style>@media (min-width:721px){:root{width:min(100%,160vh)}}</style>')
  expect(grown.split('max-width:100%').length - 1).toBe(1)
  // The cards keep their own rule: no growing.
  expect(shrinksSvg(chart)).not.toContain('@media')
  const raw = parseCandles(candlesFixture(1500))
  const t = parseTestWords('close > open hold 3')
  const s = t ? parseTest(t) : null
  if (!s || 'error' in s) throw new Error('spec')
  const pic = testerSvg({ result: honestTest(s, { enter: 'close > open' }, raw, [], 1, { venue: 'Hyperliquid' }), candles: raw, name: 'BTC', interval: '1h', at: NOW })
  expect(pic).toMatch(new RegExp(`^<svg [^>]*width="${TESTER_W}" height="\\d+" style="max-width:100%;height:auto"`))
  expect(pic).toContain(`@media (min-width:${TESTER_W + 1}px){:root{width:min(100%,${TESTER_GROW_W}px)}}`)
  expect(TESTER_GROW_W).toBe(1100)
})

test('1.5.5: every trades fixture stays under 110,000 with its hover groups, at 400, 720, 1100 and 1400 px, on every timeframe', { timeoutMs: 60_000 }, () => {
  const h1 = bars('1h')
  const n = h1.length
  const legs = [[n - 120, n - 112], [n - 100, n - 95], [n - 90, n - 80], [n - 85, n - 78], [n - 60, n - 52], [n - 40, n - 38], [n - 30, n - 21, 'short'], [n - 15, n - 9]] as const
  // Many trades too: one every 6 hours over the last 40 days.
  const many = Array.from({ length: 160 }, (_, k) => [n - 970 + 6 * k, n - 967 + 6 * k] as const)
  const layers = [...tradesLayer(legs, 'test', h1), ...tradesLayer([[n - 88, n - 82], [n - 50, n - 44]], 'swarm', h1)]
  const crowd = [...tradesLayer(many, 'test', h1), ...tradesLayer(many.slice(-60).map(([a, b]) => [a + 2, b + 2] as const), 'swarm', h1)]
  const old = tradesLayer([[20, 26], [40, 44]], 'test', h1)
  const h4 = bars('4h')
  const k = h4.length
  const e = Math.round((h4[k - 20] as Candle).c)
  const position = { side: 'long' as const, entry: e, stops: [Math.round(e * 0.98)], takes: [Math.round(e * 1.03)], liquidation: Math.round(e * 0.85), from: (h4[k - 20] as Candle).t }
  const p = Math.round((h4[k - 5] as Candle).c)
  const plans: Mark[] = [{ coin: 'BTC', kind: 'plan', price: p, stop: Math.round(p * 0.985), take: Math.round(p * 1.02), t: (h4[k - 5] as Candle).t, label: 'plan' }]
  for (const width of [400, 720, 1100, 1400])
    for (const theme of ['dark', 'light'] as const) {
      const cases: [string, string][] = []
      for (const iv of ['5m', '15m', '1h', '4h', '1d']) for (const [name, ls] of [['trades', layers], ['crowd', crowd], ['none', old]] as const) cases.push([`${name} ${iv}`, deskSvg(inputOf(bars(iv), ls, { width, theme }), iv, 'BTC', null)])
      for (const ls of [layers, crowd]) {
        const input = inputOf(h1, ls, { width, theme })
        const pick = tradesOf(input.marks).at(-3) as Mark
        cases.push([`picked ${ls.length}`, deskSvg({ ...input, pickedKey: keyOf(pick) }, '1h', 'BTC', null)])
      }
      cases.push(['position and plan 4h', deskSvg({ ...inputOf(h4, [], { width, theme }), marks: plans, position }, '4h', 'BTC', null)])
      for (const [name, svg] of cases) {
        if (svg.length > 110_000 || !svg.includes('<g class="c">')) throw new Error(`${name} at ${width} ${theme}: ${svg.length} characters, hover ${svg.includes('<g class="c">')}`)
        expect(svg.length).toBeLessThanOrEqual(110_000)
      }
    }
})
