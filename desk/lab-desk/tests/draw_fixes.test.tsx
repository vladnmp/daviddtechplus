import { expect, mock, test } from 'claude-code/testing'

import type { Candle, Mark } from '../types'
import { deskCells } from '../hooks/cells'
import { fmtPrice, fmtTime, parseCandles } from '../hooks/data'
import { PALETTES, fmtTick, layoutFor, niceTicks, timeAxis } from '../hooks/draw'
import { compute, parseSpec } from '../hooks/indicators'
import type { Study } from '../hooks/indicators'
import { addLayers, layerMarks, layerStudies, layersLine } from '../hooks/layers'
import { INKS, MAX_SVG, deskAlt, deskSvg, deskSvgAt, shareCard, timeTicks } from '../hooks/svg'
import { NOW, candlesFixture, engine, typed } from './fixtures'

const H = 3_600_000
const DAY = 24 * H
const T0 = Date.UTC(2026, 10, 16, 0, 0)
function mk(n: number, f: (i: number) => [number, number, number, number], step = H): Candle[] {
  return Array.from({ length: n }, (_, i) => {
    const [o, h, l, c] = f(i)
    return { t: T0 + i * step, o, h, l, c, v: 10 + (i % 5) }
  })
}
const wave = (n: number, step = H) =>
  mk(
    n,
    i => {
      const b = 100 + 10 * Math.sin(i / 15)
      return [b, b + 0.5, b - 0.5, b + 0.2]
    },
    step,
  )
const study = (spec: string, c: readonly Candle[]): Study => compute(parseSpec(spec) as never, c)
const scaleLabels = (svg: string) => [...svg.matchAll(/<text class="t" x="[\d.]+" y="[\d.]+">([^<]*)<\/text>/g)].map(m => m[1] as string)
const clipTop = (svg: string) => Number(/<clipPath id="pp"><rect x="0" y="([\d.]+)"/.exec(svg)?.[1] ?? NaN)
const text = (cells: [number, number, number][]) => cells.map(c => String.fromCodePoint(c[0])).join('')
// Fields of one CSV line, with quoted cells read as one field.
const csvFields = (line: string) => {
  let n = 1
  let quoted = false
  for (const ch of line) {
    if (ch === '"') quoted = !quoted
    else if (ch === ',' && !quoted) n++
  }
  return n
}

test('ticks end when the range is only float noise', () => {
  expect(niceTicks(1, 1.0000000000000002, 3)).toEqual([1])
  expect(niceTicks(0.3, 0.30000000000000004, 3).length).toBeLessThanOrEqual(2)
  expect(niceTicks(58_000, 64_900, 5)).toEqual([58_000, 60_000, 62_000, 64_000])
})

test('a layer of 0.1 + 0.2 next to 0.3 in its own pane draws', () => {
  const cs = wave(300)
  const lay = addLayers([], 'X', [{ name: 'flat', pane: 'lower', values: cs.map((_, i) => (i % 2 ? 0.1 + 0.2 : 0.3)) }], cs, 0)
  const svg = deskSvgAt({ candles: cs, cursor: 0, fan: null, studies: layerStudies(lay.next, 'X', cs) }, '1h', 'X', null, 'no-hover')
  expect(svg).toContain('>flat</text>')
  expect(svg.endsWith('</svg>')).toBe(true)
})

test('a tick step of 0.000001 or less keeps its decimals', () => {
  expect(fmtTick(0.012345, 0.000001)).toBe('0.012345')
  expect(fmtTick(0.0123455, 0.0000005)).toBe('0.0123455')
  expect(fmtTick(0.00001202, 0.00000002)).toBe('0.00001202')
})

test('kPEPE on 5m: the ATR and MACD scales are not all "0"', () => {
  const kp = mk(
    300,
    i => {
      const b = 0.012345 + Math.round(Math.sin(i / 9) * 2) * 0.000001
      return [b, b + 0.000001, b - 0.000001, b + (i % 2 ? 0.000001 : 0)]
    },
    300_000,
  )
  const svg = deskSvgAt({ candles: kp, cursor: 0, fan: null, studies: [study('atr 14', kp), study('macd 12 26 9', kp)] }, '5m', 'kPEPE', null, 'no-hover')
  // One honest "0": the MACD zero line. The ATR labels and MACD's upper and lower labels carry their digits.
  expect(scaleLabels(svg).filter(t => t === '0' || t === '-0')).toEqual(['0'])
})

// Fails until register.tsx quotes the header cells in chartCsv (see the report); the chart code cannot fix it.
test('the saved CSV keeps the header and the rows the same width when a formula has commas', { timeoutMs: 20000 }, async ($, on) => {
  engine(on)
  mock.clock(on, { now: NOW })
  const files = new Map<string, string>()
  on('fs.write', (_, e) => {
    files.set(e.path, e.text)
    return { value: undefined }
  })
  on('store.get', () => ({ value: undefined }))
  on('store.set', () => ({ value: undefined }))
  await $.command.run(typed('lab-ind', 'plot ta.ema(close, 20) - ta.ema(close, 50)'))
  await $.command.run(typed('lab-chart', 'save'))
  const csv = ([...files.entries()].find(([k]) => k.endsWith('.csv'))?.[1] ?? '').trim().split('\n')
  expect(csvFields(csv[0] ?? '')).toBe(csvFields(csv.at(-1) ?? ''))
})

test('a span that starts left of the drawn candles still shades the part on screen', () => {
  const cs = wave(300)
  const lay = addLayers([], 'X', [{ name: 'news', spans: [{ from: cs[50]?.t, to: cs[280]?.t, label: 'event' }] }], cs, 0)
  const marks = layerMarks(lay.next, 'X', cs)
  expect(marks.length).toBe(1)
  const svg = deskSvgAt({ candles: cs, cursor: 0, fan: null, marks }, '1h', 'X', null, 'no-hover')
  expect(svg).toContain('>event</text>')
})

test('a span wholly left of the drawn candles is not drawn', () => {
  const cs = wave(300)
  const lay = addLayers([], 'X', [{ name: 'news', spans: [{ from: cs[10]?.t, to: cs[20]?.t, label: 'early' }] }], cs, 0)
  const svg = deskSvgAt({ candles: cs, cursor: 0, fan: null, marks: layerMarks(lay.next, 'X', cs) }, '1h', 'X', null, 'no-hover')
  expect(svg).not.toContain('>early</text>')
})

test('a Lab trade that starts left of the drawn candles still draws its line, cut at the edge', () => {
  const cs = wave(300)
  const trade = (a: number, b: number): Mark => ({ coin: 'X', kind: 'span', price: 0, t: (cs[a] as Candle).t, t2: (cs[b] as Candle).t, label: '', trade: 'won' })
  const svg = deskSvgAt({ candles: cs, cursor: 0, fan: null, marks: [trade(100, 290)] }, '1h', 'X', null, 'no-hover')
  const line = /<line x1="([-\d.]+)" y1="[-\d.]+" x2="([-\d.]+)"[^>]*stroke-dasharray="3 2"/.exec(svg)
  expect(Number(line?.[1] ?? NaN) < 0).toBe(true)
  expect(Number(line?.[2] ?? NaN) > 0).toBe(true)
  // One wholly left of the drawn candles is left out.
  expect(deskSvgAt({ candles: cs, cursor: 0, fan: null, marks: [trade(10, 20)] }, '1h', 'X', null, 'no-hover')).not.toContain('stroke-dasharray="3 2"')
})

test('a note on the highest candle shows its label inside the price pane', () => {
  const cs = wave(300)
  const vis = cs.slice(-80)
  let top = 0
  vis.forEach((c, i) => {
    if (c.h > (vis[top] as Candle).h) top = i
  })
  const note: Mark = { coin: 'X', kind: 'note', price: 0, t: (vis[top] as Candle).t, label: 'the top' }
  const svg = deskSvgAt({ candles: cs, cursor: 0, fan: null, marks: [note] }, '1h', 'X', null, 'no-hover')
  const y = Number(/<text x="[\d.]+" y="([\d.-]+)"[^>]*>the top<\/text>/.exec(svg)?.[1] ?? NaN)
  // The baseline sits at least one line under the pane's top, or the clip cuts the text away.
  expect(y - 10 >= clipTop(svg)).toBe(true)
})

test('terminal: an up pin on the lowest candle and a note on the highest are both drawn', () => {
  const cs = wave(300)
  const cols = 90
  const L = layoutFor({ candles: cs, cursor: 0, fan: null }, cols)
  let lo = 0
  let hi = 0
  L.shown.forEach((c, i) => {
    if (c.l < (L.shown[lo] as Candle).l) lo = i
    if (c.h > (L.shown[hi] as Candle).h) hi = i
  })
  const pin: Mark = { coin: 'X', kind: 'pin', price: (L.shown[lo] as Candle).l, t: (L.shown[lo] as Candle).t, dir: 'up', label: '' }
  const note: Mark = { coin: 'X', kind: 'note', price: 0, t: (L.shown[hi] as Candle).t, label: 'top' }
  const alone = text(deskCells({ candles: cs, cursor: 0, fan: null }, cols, 20))
  const s = text(deskCells({ candles: cs, cursor: 0, fan: null, marks: [pin, note] }, cols, 20))
  expect(s).toContain('top')
  // The pin's ▲ and the note's marker, both more than on the chart alone.
  const count = (x: string, ch: string) => x.split(ch).length - 1
  expect(count(s, '▲') + count(s, '▼')).toBeGreaterThanOrEqual(count(alone, '▲') + count(alone, '▼') + 2)
})

test('a layer that finds both lower panes taken by RSI and MACD is not drawn, and Claude is told so', () => {
  const cs = wave(300)
  const lay = addLayers([], 'X', [{ name: 'score', values: cs.map((_, i) => i % 7) }], cs, 0)
  const studies = [study('rsi 14', cs), study('macd 12 26 9', cs), ...layerStudies(lay.next, 'X', cs)]
  const svg = deskSvgAt({ candles: cs, cursor: 0, fan: null, studies }, '1h', 'X', null, 'no-hover')
  expect(svg).not.toContain('>score</text>')
  expect(layersLine(lay.next, 'X', studies)).toContain('not drawn')
})

test('a layer in a free lower pane is drawn and named as its own pane', () => {
  const cs = wave(300)
  const lay = addLayers([], 'X', [{ name: 'score', values: cs.map((_, i) => i % 7) }], cs, 0)
  const studies = [study('rsi 14', cs), ...layerStudies(lay.next, 'X', cs)]
  const svg = deskSvgAt({ candles: cs, cursor: 0, fan: null, studies }, '1h', 'X', null, 'no-hover')
  expect(svg).toContain('>score</text>')
  const line = layersLine(lay.next, 'X', studies)
  expect(line).toContain('own pane')
  expect(line).not.toContain('not drawn')
})

test('a note made on the 1h chart still shows after switching to 4h', () => {
  const h4 = mk(120, i => [100 + Math.sin(i), 101 + Math.sin(i), 99 + Math.sin(i), 100.5 + Math.sin(i)], 4 * H)
  // Made at 13:00 on the 1h chart, inside the 4h candle of 12:00 to 16:00.
  const note: Mark = { coin: 'X', kind: 'note', price: 0, t: (h4[100] as Candle).t + H, label: 'breakout' }
  const svg = deskSvgAt({ candles: h4, cursor: 0, fan: null, marks: [note] }, '4h', 'X', null, 'no-hover')
  expect(svg).toContain('>breakout</text>')
  // The terminal finds the same candle: the note at 13:00 draws as the note at 12:00 does.
  const cellsAt = (t: number) => text(deskCells({ candles: h4, cursor: 0, fan: null, marks: [{ ...note, t }] }, 90, 20))
  expect(cellsAt(note.t as number)).toBe(cellsAt((h4[100] as Candle).t))
  expect(cellsAt(note.t as number)).toContain('▼')
})

test('1w: the time scale has ticks on the left half too, named by month and year', () => {
  const wk = mk(80, i => [100 + i, 101 + i, 99 + i, 100.5 + i], 7 * DAY)
  expect((timeTicks(wk, 9)[0]?.i ?? 99) < 40).toBe(true)
  const svg = deskSvgAt({ candles: wk, cursor: 0, fan: null }, '1w', 'X', null, 'no-hover')
  expect(svg).toMatch(/>[A-Z][a-z]{2} 20\d\d<\/text>/)
  const long = mk(300, i => [100 + i, 101 + i, 99 + i, 100.5 + i], 7 * DAY)
  expect(deskSvgAt({ candles: long, cursor: 0, fan: null, width: 1200, pitch: 3 }, '1w', 'X', null, 'no-hover')).toMatch(/>20\d\d<\/text>/)
})

test('the share card on 1d: "24h" is the last day, not the last two', () => {
  // Each day opens at the last close and gains 5%, so the last 24 hours are +5.00%.
  const d1 = mk(
    30,
    i => {
      const o = 100 * 1.05 ** i
      return [o, o * 1.06, o * 0.99, o * 1.05]
    },
    DAY,
  )
  const card = shareCard('<svg height="300"></svg>', d1, 'BTC', '1d', 'x')
  expect(/> ([^<]*) 24h</.exec(card)?.[1]).toBe('+5.00%')
})

test('1w: the share card and the alt text leave out the 24h change', () => {
  const wk = mk(60, i => [100 + i, 101 + i, 99 + i, 100.5 + i], 7 * DAY)
  expect(shareCard('<svg height="300"></svg>', wk, 'BTC', '1w', 'x')).not.toContain(' 24h<')
  expect(deskAlt('BTC', '1w', wk, false, [])).not.toContain('24 hours')
  expect(deskAlt('BTC', '1h', wave(60), false, [])).toContain('over 24 hours')
  // Under a day of candles: no 24h figure either.
  expect(deskAlt('BTC', '1h', wave(10), false, [])).not.toContain('24 hours')
})

test('eight layers of labelled pins and spans still fit under the frame limit', () => {
  const cs = parseCandles(candlesFixture(1500))
  const recent = cs.slice(-200)
  const raw = Array.from({ length: 8 }, (_, k) => ({
    name: `layer ${k + 1}`,
    values: cs.slice(-300).map(c => c.c * (1 + k * 0.001)),
    pins: recent.map((c, i) => ({ time: c.t, dir: i % 2 ? 'up' : 'down', label: `pin ${k}-${i}` })),
    spans: Array.from({ length: 20 }, (_, i) => ({ from: recent[i * 10]?.t, to: recent[i * 10 + 4]?.t, label: `span ${i}` })),
  }))
  const lay = addLayers([], 'BTC', raw, cs, 0)
  const input = { candles: cs, cursor: 0, fan: null, studies: layerStudies(lay.next, 'BTC', cs), marks: layerMarks(lay.next, 'BTC', cs) }
  // The least detail of the old steps is over the limit here, so the later steps are what keep it.
  expect(deskSvgAt(input, '1h', 'BTC', null, 'no-hover').length).toBeGreaterThan(MAX_SVG)
  expect(deskSvg(input, '1h', 'BTC', null).length).toBeLessThanOrEqual(MAX_SVG)
})

test('the 5th and 6th line studies get their own inks, in both palettes', () => {
  const cs = parseCandles(candlesFixture(500))
  const six = ['ema 20', 'ema 50', 'bb 20 2', 'rsi 14', 'vwap', 'sma 100'].map(s => study(s, cs))
  for (const p of ['classic', 'colorblind'] as const) {
    const svg = deskSvg({ candles: cs, cursor: 0, fan: null, studies: six, palette: PALETTES[p] }, '1h', 'BTC', null)
    expect(svg).toContain(INKS[p][6])
    expect(svg).toContain(INKS[p][7])
  }
})

test('the terminal time line shows a single candle\'s time once', () => {
  const one = mk(1, () => [100, 101, 99, 100.5])
  const line = timeAxis({ candles: one, cursor: 0, fan: null }, '1h', 60, null)
  const stamp = fmtTime((one[0] as Candle).t, '1h')
  expect(line.split(stamp).length - 1).toBe(1)
})

test('with fewer candles than columns, the terminal time line starts over the first candle', () => {
  const few = mk(50, i => [100 + i, 101 + i, 99 + i, 100.5 + i])
  const L = layoutFor({ candles: few, cursor: 0, fan: null }, 90)
  const line = timeAxis({ candles: few, cursor: 0, fan: null }, '1h', 90, null)
  expect(line.indexOf(fmtTime((few[0] as Candle).t, '1h'))).toBe(L.plot - L.shown.length)
})

test('terminal: a price over a billion keeps its full labels; a tick label that would be cut is left out', () => {
  const rows = (scale: number) => {
    const cs = mk(300, i => {
      const b = scale * (100 + 10 * Math.sin(i / 15))
      return [b, b + 0.5 * scale, b - 0.5 * scale, b + 0.2 * scale]
    })
    const s = text(deskCells({ candles: cs, cursor: 0, fan: null }, 90, 20))
    return { cs, rows: Array.from({ length: 20 }, (_, y) => [...s].slice(y * 90, (y + 1) * 90).join('')) }
  }
  const big = rows(1.5e7)
  expect(big.rows.some(r => r.includes('1,600,000,000'))).toBe(true)
  expect(big.rows.some(r => r.includes(fmtPrice((big.cs.at(-1) as Candle).c)))).toBe(true)
  // Far past what the scale can hold: only the last price is written, no cut tick labels.
  expect(rows(1.2e13).rows.filter(r => /┤\d/.test(r)).length).toBe(1)
})

test('terminal: a very quiet BTC still gets round price levels, fewer and rounder when the fine ones would not fit', () => {
  const cs = mk(300, i => {
    const b = 97120 + 0.2 * Math.sin(i / 15)
    return [b, b + 0.1, b - 0.1, b + 0.03]
  })
  const s = text(deskCells({ candles: cs, cursor: 0, fan: null }, 90, 20))
  const rows = Array.from({ length: 20 }, (_, y) => [...s].slice(y * 90, (y + 1) * 90).join(''))
  // The last price plus at least one level, and no level cut short.
  expect(rows.filter(r => /┤\d/.test(r)).length).toBeGreaterThanOrEqual(2)
  expect(rows.some(r => /┤[\d,]+\.\s/.test(r))).toBe(false)
})
