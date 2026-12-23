// Practice reveal: after a guess, the guessed candle is marked on the chart (a soft column, a short line at the close
// before it, a ✓ or ✗), and only while its result shows.

import { expect, mock, test } from 'claude-code/testing'

import type { On } from 'claude-code'

import { parseCandles } from '../hooks/data'
import { PALETTES } from '../hooks/draw'
import { compute, specsOf } from '../hooks/indicators'
import { MAX_SVG, deskSvg } from '../hooks/svg'
import type { Candle } from '../types'
import { NOW, PANE, candlesFixture, engine, typed } from './fixtures'

const HOUR = 3_600_000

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

/** What the reveal drew: its column, its short line and its mark, with where they sit. */
function revealOf(svg: string) {
  const g = /<g class="rv"[^>]*>(.*?)<\/g>/.exec(svg)?.[1] ?? null
  const col = g === null ? null : /<rect x="([\d.-]+)" y="\d+" width="([\d.]+)" height="\d+" fill="#[0-9a-f]{6}" fill-opacity="\.13"\/>/.exec(g)
  const line = g === null ? null : /<line x1="([\d.-]+)" x2="([\d.-]+)" y1="([\d.-]+)" y2="[\d.-]+" stroke="#[0-9a-f]{6}" stroke-opacity="\.6" stroke-width="1"\/>/.exec(g)
  const mark = g === null ? null : /<text class="b m" x="([\d.-]+)" y="([\d.-]+)"[^>]*>(✓|✗)<\/text>/.exec(g)
  return {
    isOn: g !== null,
    column: col ? { x: Number(col[1]), w: Number(col[2]) } : null,
    line: line ? { x1: Number(line[1]), x2: Number(line[2]), y: Number(line[3]) } : null,
    mark: mark ? { x: Number(mark[1]), y: Number(mark[2]), glyph: mark[3] } : null,
    anyGlyph: /[✓✗]/.test(svg),
  }
}

/** The y of the dotted last-price line. */
const lastY = (svg: string) => Number(/<line x1="0" x2="[\d.]+" y1="([\d.-]+)" y2="[\d.-]+" stroke="#[0-9a-f]{6}" stroke-opacity="\.8" stroke-dasharray="1 3"\/>/.exec(svg)?.[1] ?? NaN)

const near = (a: number, b: number, tol = 0.2) => Math.abs(a - b) <= tol

/** Each candle shown, oldest first: its x and the y of its close, read from its hover crosshair. */
const candlesOf = (svg: string) => [...svg.matchAll(/<path class="x" d="M([\d.-]+) [\d.]+V[\d.]+M0 ([\d.-]+)H[\d.]+"\/>/g)].map(m => ({ x: Number(m[1]), y: Number(m[2]) }))

/** The wick of the candle at x (drawn before the reveal): the y of its high and of its low. */
const wickAt = (svg: string, x: number) => {
  const m = new RegExp(`M${String(x).replace('.', '\\.')} ([\\d.-]+)V([\\d.-]+)`).exec(svg.slice(0, svg.indexOf('<g class="rv"')))
  return m ? { high: Number(m[1]), low: Number(m[2]) } : null
}

/** Candles an hour apart whose closes follow `close(i)`. */
const series = (n: number, close: (i: number) => number): Candle[] =>
  Array.from({ length: n }, (_, i) => {
    const c = close(i)
    return { t: NOW - (n - i) * HOUR, o: c - 0.5, h: c + 1, l: c - 1.5, c, v: 1 }
  })

test('the svg: a column on the last candle, a two-candle line at the close before it, ✓ or ✗ over it; flat has no mark', () => {
  // Falling candles: the last one has room above it.
  const down = series(120, i => 300 - i)
  const right = deskSvg({ candles: down, cursor: 0, fan: null, reveal: { mark: 'right' } }, '1h', 'BTC', null)
  const r = revealOf(right)
  expect(r.isOn).toBe(true)
  expect(r.column).not.toBeNull()
  expect(r.line).not.toBeNull()
  expect(r.mark?.glyph).toBe('✓')
  const col = r.column ?? { x: 0, w: 0 }
  const line = r.line ?? { x1: 0, x2: 0, y: 0 }
  const mark = r.mark ?? { x: 0, y: 0 }
  // The mark is centred on the column; the line spans two candles and ends at the column's right edge.
  expect(near(mark.x, col.x + col.w / 2)).toBe(true)
  expect(near(line.x2, col.x + col.w)).toBe(true)
  expect(near(line.x2 - line.x1, 2 * col.w)).toBe(true)
  // On the real candles: the column and the mark on the last one, the line at the close of the one before, starting
  // half a candle left of it; the mark over the last candle's high.
  const shown = candlesOf(right)
  const lastC = shown.at(-1) ?? { x: NaN, y: NaN }
  const prevC = shown.at(-2) ?? { x: NaN, y: NaN }
  expect(shown.length >= 2).toBe(true)
  expect(near(col.x + col.w / 2, lastC.x)).toBe(true)
  expect(mark.x).toBe(lastC.x)
  expect(line.y).toBe(prevC.y)
  expect(near(line.x1, prevC.x - col.w / 2)).toBe(true)
  expect(mark.y < (wickAt(right, lastC.x)?.high ?? NaN)).toBe(true)
  // The last candle closed lower than the one before: the short line sits over the last price, the mark over both.
  expect(line.y < lastY(right)).toBe(true)
  expect(mark.y < lastY(right)).toBe(true)
  // Neutral ink only: the reveal never wears the candle colors.
  const g = /<g class="rv"[^>]*>(.*?)<\/g>/.exec(right)?.[1] ?? ''
  for (const ink of [PALETTES.classic.up, PALETTES.classic.down]) expect(g).not.toContain('#' + ink.toString(16).padStart(6, '0'))
  expect(g).not.toContain('<animate')

  expect(revealOf(deskSvg({ candles: down, cursor: 0, fan: null, reveal: { mark: 'wrong' } }, '1h', 'BTC', null)).mark?.glyph).toBe('✗')
  const flat = revealOf(deskSvg({ candles: down, cursor: 0, fan: null, reveal: { mark: 'flat' } }, '1h', 'BTC', null))
  expect({ column: flat.column !== null, line: flat.line !== null, mark: flat.mark, anyGlyph: flat.anyGlyph }).toEqual({ column: true, line: true, mark: null, anyGlyph: false })
  // No reveal: nothing of it, and the chart is drawn as before.
  const none = deskSvg({ candles: down, cursor: 0, fan: null }, '1h', 'BTC', null)
  expect(revealOf(none).isOn).toBe(false)
  expect(revealOf(none).anyGlyph).toBe(false)
  // The reveal only adds its own group: without it, the chart with a reveal is the chart without one.
  expect(right.replace(/<g class="rv"[^>]*>.*?<\/g>/, '')).toBe(none)
  // One candle: nothing to measure against, so no reveal.
  expect(revealOf(deskSvg({ candles: down.slice(-1), cursor: 0, fan: null, reveal: { mark: 'right' } }, '1h', 'BTC', null)).isOn).toBe(false)
})

test('the highest candle on the chart puts the mark under its low', () => {
  const up = series(120, i => 100 + i)
  const svg = deskSvg({ candles: up, cursor: 0, fan: null, reveal: { mark: 'wrong' } }, '1h', 'BTC', null)
  const r = revealOf(svg)
  expect(r.mark?.glyph).toBe('✗')
  // Under the low: lower on the chart than the last candle's wick and its last price, still on its column.
  const lastC = candlesOf(svg).at(-1) ?? { x: NaN, y: NaN }
  expect(r.mark?.x).toBe(lastC.x)
  expect((r.mark?.y ?? 0) > (wickAt(svg, lastC.x)?.low ?? NaN)).toBe(true)
  expect((r.mark?.y ?? 0) > lastY(svg)).toBe(true)
  // The close before was lower: the short line sits under the last price.
  expect((r.line?.y ?? 0) > lastY(svg)).toBe(true)
})

test('with 6 indicators the chart stays under the size limit and keeps the reveal', () => {
  const candles = parseCandles(candlesFixture(1500))
  const six = specsOf(['ema 20', 'ema 50', 'bb 20 2', 'supertrend 10 3', 'rsi 14', 'macd 12 26 9']).map(s => compute(s, candles))
  for (const width of [720, 1400]) {
    const svg = deskSvg({ candles, cursor: 0, fan: null, studies: six, width, priceH: 600, lowerH: 100, bare: true, fluid: width > 720, reveal: { mark: 'right' } }, '1h', 'BTC', null)
    expect(svg.length <= MAX_SVG).toBe(true)
    expect(revealOf(svg).column).not.toBeNull()
    expect(revealOf(svg).mark?.glyph).toBe('✓')
  }
})

/** Every candle closes 100 over its open, and opens at the close before: Higher is always right. Candle `flatAt` closes where it opened. */
function steps(flatAt = -1): Record<string, unknown>[] {
  let o = 90_000
  return Array.from({ length: 120 }, (_, k) => {
    const t = NOW - (120 - k) * HOUR
    const c = k === flatAt ? o : o + 100
    const row = { t, T: t + HOUR - 1, s: 'BTC', i: '1h', o: o.toFixed(1), c: c.toFixed(1), h: (Math.max(o, c) + 50).toFixed(1), l: (o - 50).toFixed(1), v: '10.0', n: 100 }
    o = c
    return row
  })
}

const paneSvg = async (pane: { find: (q: { type: string }) => Promise<{ props?: Record<string, unknown> } | undefined> }) => String((await pane.find({ type: 'Svg' }))?.props?.source ?? '')

test('the pane marks a right guess with ✓ over the guessed candle; the header is unchanged', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { candles: () => steps() })
  mock.clock(on, { now: NOW })
  memStore(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  await $.command.run(typed('lab-chart', 'replay 10'))
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  // Before a guess: nothing marked.
  expect(revealOf(await paneSvg(pane)).isOn).toBe(false)
  await pane.press({ key: 'guess-up' })
  const right = revealOf(await paneSvg(pane))
  expect({ column: right.column !== null, line: right.line !== null, glyph: right.mark?.glyph }).toEqual({ column: true, line: true, glyph: '✓' })
  // The header is unchanged: the practice title and the result line say the rest.
  expect(await pane.find({ type: 'Text', text: 'BTC practice' })).toBeTruthy()
  expect((await pane.find({ type: 'Text', text: /^✓ Right! It closed higher/ }))?.text).toBeTruthy()
  await pane.unmount()
})

test('a save while a result shows is the plain chart: no column, line or mark in the picture or the card', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { candles: () => steps() })
  mock.clock(on, { now: NOW })
  memStore(on)
  const files = new Map<string, string>()
  on('fs.write', (_, e) => (files.set(e.path, e.text), { value: undefined }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  await $.command.run(typed('lab-chart', 'replay 10'))
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await pane.press({ key: 'guess-up' })
  expect(revealOf(await paneSvg(pane)).isOn).toBe(true)
  await pane.unmount()
  await $.command.run(typed('lab-chart', 'save'))
  const saved = [...files.entries()].filter(([k]) => k.endsWith('.svg'))
  expect(saved.length).toBe(2)
  for (const [, text] of saved) expect({ isOn: revealOf(text).isOn, anyGlyph: revealOf(text).anyGlyph }).toEqual({ isOn: false, anyGlyph: false })
})

test('a wrong guess is marked ✗; after Next candle nothing is marked', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { candles: () => steps() })
  mock.clock(on, { now: NOW })
  memStore(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  await $.command.run(typed('lab-chart', 'replay 10'))
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await pane.press({ key: 'guess-down' })
  expect(revealOf(await paneSvg(pane)).mark?.glyph).toBe('✗')

  // Next candle: a candle with no guess, so nothing is marked.
  await pane.press({ key: 'replay-next' })
  const next = revealOf(await paneSvg(pane))
  expect({ isOn: next.isOn, anyGlyph: next.anyGlyph }).toEqual({ isOn: false, anyGlyph: false })

  await pane.unmount()
})

test('Back to live after a guess: the live chart has none of it', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { candles: () => steps() })
  mock.clock(on, { now: NOW })
  memStore(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  await $.command.run(typed('lab-chart', 'replay 10'))
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await pane.press({ key: 'guess-up' })
  expect(revealOf(await paneSvg(pane)).isOn).toBe(true)
  await pane.press({ key: 'replay-off' })
  const live = revealOf(await paneSvg(pane))
  expect({ isOn: live.isOn, anyGlyph: live.anyGlyph }).toEqual({ isOn: false, anyGlyph: false })
  await pane.unmount()
})

test('a candle that closed at the same price: the column and the line, no mark', { timeoutMs: 20000 }, async ($, on) => {
  // replay 10 shows candle 109 last; the guess is checked against candle 110, which closes where it opened.
  engine(on, { candles: () => steps(110) })
  mock.clock(on, { now: NOW })
  memStore(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  await $.command.run(typed('lab-chart', 'replay 10'))
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await pane.press({ key: 'guess-up' })
  expect((await pane.find({ type: 'Text', text: /^It closed at the same price/ }))?.text).toBeTruthy()
  const flat = revealOf(await paneSvg(pane))
  expect({ column: flat.column !== null, line: flat.line !== null, mark: flat.mark, anyGlyph: flat.anyGlyph }).toEqual({ column: true, line: true, mark: null, anyGlyph: false })
  await pane.unmount()
})
