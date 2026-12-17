import { expect, test } from 'claude-code/testing'

import { parseCandles } from '../hooks/data'
import { PALETTES } from '../hooks/draw'
import { fanFrom } from '../hooks/forecast'
import { compute, specsOf } from '../hooks/indicators'
import { INKS, MAX_SVG, autoPitch, deskAlt, deskSvg, deskSvgAt, fmtTick, niceTicks, svgHeight, timeTicks } from '../hooks/svg'
import { BRIEF_FIXTURE, candlesFixture } from './fixtures'

const candles = parseCandles(candlesFixture(1500))
const fan = fanFrom(BRIEF_FIXTURE)
const six = specsOf(['ema 20', 'ema 50', 'bb 20 2', 'supertrend 10 3', 'rsi 14', 'macd 12 26 9']).map(s => compute(s, candles))

test('height grows by one pane per oscillator; the legend, panel and hover layer are there', async () => {
  const svg = deskSvg({ candles, cursor: 0, fan, studies: six }, '1h', 'BTC', 'next 5d')
  expect(svg).toContain(`height="${svgHeight(2)}"`)
  expect(svg).toContain('.c:hover .h{display:inline}')
  expect(svg).toContain('<g class="def">')
  expect((svg.match(/<g class="c">/g) ?? []).length).toBeGreaterThan(50)
  for (const label of ['EMA 20', 'EMA 50', 'BB 20 2', 'Supertrend 10 3', 'RSI 14', 'MACD 12 26 9', 'DaviddTech+']) expect(svg).toContain(label)
  expect(svg.length).toBeLessThan(110_000)
  expect(deskSvg({ candles, cursor: 0, fan: null }, '1h', 'BTC', null)).toContain(`height="${svgHeight(0)}"`)
})

test('stays under the frame limit by dropping hover detail first', async () => {
  const many = specsOf(['bb 20 2', 'donchian 20', 'bb 50 3', 'donchian 55', 'macd 12 26 9', 'macd 5 35 5']).map(s => compute(s, candles))
  const full = deskSvgAt({ candles, cursor: 0, fan, studies: many }, '1h', 'BTC', null, 'full')
  const chosen = deskSvg({ candles, cursor: 0, fan, studies: many }, '1h', 'BTC', null)
  expect(chosen.length).toBeLessThanOrEqual(MAX_SVG)
  expect(chosen.length).toBeLessThanOrEqual(full.length)
})

test('the two palettes use their own inks, and light and dark panels differ', async () => {
  const cb = deskSvg({ candles, cursor: 0, fan: null, studies: six, palette: PALETTES.colorblind }, '1h', 'BTC', null)
  expect(cb).toContain(INKS.colorblind[0])
  expect(cb).not.toContain(INKS.classic[0])
  const dark = deskSvg({ candles, cursor: 0, fan: null, theme: 'dark' }, '1h', 'BTC', null)
  const light = deskSvg({ candles, cursor: 0, fan: null, theme: 'light' }, '1h', 'BTC', null)
  expect(dark).toContain('#16181c')
  expect(light).toContain('#fafafa')
})

test('the cursor draws a crosshair in the default legend', async () => {
  const at0 = deskSvg({ candles, cursor: 0, fan: null }, '1h', 'BTC', null)
  const at5 = deskSvg({ candles, cursor: 5, fan: null }, '1h', 'BTC', null)
  const def = (s: string) => s.slice(s.indexOf('<g class="def">'))
  expect(def(at0)).not.toContain('class="x"')
  expect(def(at5)).toContain('class="x"')
})

test('round ticks and tidy labels', async () => {
  expect(niceTicks(58_000, 64_900, 5)).toEqual([58_000, 60_000, 62_000, 64_000])
  expect(fmtTick(64_000, 2000)).toBe('64,000')
  expect(fmtTick(75, 5)).toBe('75')
  expect(fmtTick(0.0125, 0.0025)).toBe('0.0125')
  expect(fmtTick(-480, 240)).toBe('-480')
  const ticks = timeTicks(candles.slice(-80))
  expect(ticks.length).toBeGreaterThan(2)
  expect(ticks.length).toBeLessThanOrEqual(6)
})

test('alt text names the indicators', async () => {
  expect(deskAlt('BTC', '1h', candles, true, six)).toMatch(/with EMA 20, EMA 50, BB 20 2, Supertrend 10 3, RSI 14, MACD 12 26 9, and the DaviddTech\+ forecast range$/)
})

test('a fib level names itself on the left, under the legend band; the range label is never cut', () => {
  // A fib over the candles on show and no range beside them, so its levels spread down the whole price pane.
  const last = candles.slice(-60)
  const hi = Math.max(...last.map(c => c.h))
  const lo = Math.min(...last.map(c => c.l))
  const fib = { coin: 'BTC', kind: 'fib' as const, price: lo, price2: hi, label: 'fib' }
  const svg = deskSvgAt({ candles, cursor: 0, fan: null, studies: six.slice(0, 3), marks: [fib] }, '1h', 'BTC', null, 'full')
  // The x of the <text> that holds a label.
  const xOf = (label: string) => {
    const at = svg.indexOf(`>${label}<`)
    const open = svg.lastIndexOf('<text', at)
    return at < 0 ? NaN : Number(/x="([\d.]+)"/.exec(svg.slice(open, at))?.[1] ?? NaN)
  }
  const top = /\>(0 \([\d,.]+\))</.exec(svg)?.[1] ?? ''
  const one = /\>(1 \([\d,.]+\))</.exec(svg)?.[1] ?? ''
  expect(top).not.toBe('')
  // The legend has its own band over the candles, so even the top level's label sits on the left edge, below the band.
  expect(xOf(top) < 20).toBe(true)
  expect(xOf(one) < 20).toBe(true)
  const yOf = (label: string) => {
    const at = svg.indexOf(`>${label}<`)
    const open = svg.lastIndexOf('<text', at)
    return Number(/y="([\d.]+)"/.exec(svg.slice(open, at))?.[1] ?? NaN)
  }
  const band = Number(/<clipPath id="pp"><rect x="0" y="([\d.]+)"/.exec(svg)?.[1] ?? NaN)
  expect(band).toBeGreaterThan(28)
  expect(yOf(top) > band).toBe(true)
  expect(deskSvgAt({ candles, cursor: 0, fan, studies: six.slice(0, 3), marks: [fib] }, '1h', 'BTC', 'next 5d', 'full')).toMatch(/>DaviddTech\+ · next 5d</)
  // A level right on a fib level: its label moves to the right end instead of covering the fib's.
  const l236 = lo + (hi - lo) * (1 - 0.236)
  const both = deskSvgAt({ candles, cursor: 0, fan: null, studies: [], marks: [fib, { coin: 'BTC', kind: 'level', price: l236, label: 'resistance' }] }, '1h', 'BTC', null, 'full')
  // The backing box drawn just before a label's text.
  const box = (label: string) => {
    const at = both.indexOf(`>${label}`)
    const r = both.slice(both.lastIndexOf('<rect class="k"', at), at)
    const n = (k: string) => Number(new RegExp(`${k}="([\\d.]+)"`).exec(r)?.[1] ?? NaN)
    return { x: n('x'), y: n('y'), w: n('width'), h: n('height') }
  }
  const a = box('resistance')
  const b = box('0.236 (')
  expect([a.x, a.y, b.x, b.y].every(Number.isFinite)).toBe(true)
  const overlap = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
  expect(overlap).toBe(false)
})

test('a pane-wide desktop chart keeps its hover values: fewer, wider candles first, and never over the limit', async () => {
  const two = specsOf(['ema 50', 'ema 200']).map(s => compute(s, candles))
  for (const width of [385, 1263, 2310]) {
    const svg = deskSvg({ candles, cursor: 0, fan: null, studies: two, width, priceH: 420, bare: true, fluid: true, pitch: autoPitch(width) }, '1h', 'BTC', null)
    expect(svg.length).toBeLessThanOrEqual(110_000)
    expect(svg).toContain(`viewBox="0 0 ${width} `)
    // A hovered candle shows the EMA values in the legend, not the names alone.
    expect(/<g class="h">.*?<text x="[\d.]+" y="19"><tspan fill="[^"]+">[\d,]+<\/tspan><\/text>/.test(svg)).toBe(true)
  }
  // Six studies on a wide pane fit the frame and still show every value on hover: the candles get wider instead.
  for (const width of [1300, 1850, 2310]) {
    const wide = deskSvg({ candles, cursor: 0, fan, studies: six, width, priceH: 600, lowerH: 100, bare: true, fluid: true, pitch: autoPitch(width) }, '1h', 'BTC', 'next 5d')
    expect(wide.length).toBeLessThanOrEqual(110_000)
    const hovers = wide.match(/<g class="c"><rect class="hit"[^]*?<\/g><\/g>/g) ?? []
    expect(hovers.length).toBeGreaterThan(60)
    // The hovered candle's legend has a row of values per indicator, not the candle's close alone.
    expect(((hovers.at(-1) ?? '').match(/<text x="[\d.]+" y="[\d.]+"><tspan/g) ?? []).length).toBeGreaterThanOrEqual(4)
  }
})

test('a narrow chart still names the DaviddTech+ range, under the legend band', () => {
  const ema = specsOf(['ema 50']).map(s => compute(s, candles))
  const svg = deskSvg({ candles, cursor: 0, fan, studies: ema, width: 385, priceH: 300, bare: true, fluid: true }, '1h', 'BTC', 'next 5d')
  const name = svg.match(/<text class="t" x="[\d.]+" y="([\d.]+)" font-size="[\d.]+">DaviddTech\+<\/text>/)
  expect(name).not.toBeNull()
  expect(svg).toContain('>next 5d</text>')
  // The EMA's legend is in the band over the candles (its row at y 19): the name sits below the band.
  const band = Number(/<clipPath id="pp"><rect x="0" y="([\d.]+)"/.exec(svg)?.[1] ?? NaN)
  expect(band).toBeGreaterThanOrEqual(28)
  expect(Number(name?.[1])).toBeGreaterThan(band)
})

test('a price line near the candles widens the scale; one far away stays off the chart', () => {
  const few = candles.slice(-60)
  const lo = Math.min(...few.map(c => c.l))
  const hi = Math.max(...few.map(c => c.h))
  const ema = specsOf(['ema 50']).map(s => compute(s, few))[0]
  if (!ema) throw new Error('no ema')
  const at = (v: number) => ({ ...ema, series: ema.series.map(se => ({ ...se, values: few.map(() => v) })) })
  const top = (svg: string) => Math.max(...[...svg.matchAll(/<text class="t" x="[\d.]+" y="[\d.]+">([\d,.]+)<\/text>/g)].map(m => Number((m[1] ?? '').replace(/,/g, ''))))
  const plain = top(deskSvg({ candles: few, cursor: 0, fan: null }, '1h', 'BTC', null))
  const near = top(deskSvg({ candles: few, cursor: 0, fan: null, studies: [at(hi + (hi - lo) * 0.25)] }, '1h', 'BTC', null))
  const far = top(deskSvg({ candles: few, cursor: 0, fan: null, studies: [at(hi + (hi - lo) * 3)] }, '1h', 'BTC', null))
  expect(near).toBeGreaterThan(plain)
  expect(far).toBe(plain)
})

test('no time label is cut: one too close to the left edge or the price scale keeps only its grid line', async () => {
  // Every width from narrow to wide, and every shift of the candles under the ticks.
  for (let width = 300; width <= 900; width += 23) {
    for (let shift = 0; shift < 24; shift += 5) {
      const some = candles.slice(0, candles.length - shift)
      const svg = deskSvgAt({ candles: some, cursor: 0, fan: null, width, fluid: true }, '1h', 'BTC', null, 'no-hover')
      for (const m of svg.matchAll(/<text class="[tb] ta" x="([\d.]+)"[^>]*>([^<]+)<\/text>/g)) {
        const half = ((m[2] as string).length * 7.4) / 2
        expect(['left', width, shift, Number(m[1]) - half >= 0]).toEqual(['left', width, shift, true])
        expect(['right', width, shift, Number(m[1]) + half <= width]).toEqual(['right', width, shift, true])
      }
    }
  }
})

test('a narrow chart says the short names side by side, a row after another (1.5.5); Supertrend\'s swatch shows both sides', () => {
  const trend = specsOf(['ema 20', 'ema 50', 'ema 200']).map(s => compute(s, candles))
  const svg = deskSvg({ candles, cursor: 0, fan: null, bare: true, width: 430, priceH: 330, pitch: autoPitch(430), studies: trend }, '1h', 'BTC', null)
  const def = svg.slice(svg.indexOf('<g class="def">'))
  const at = [...def.matchAll(/<text x="([\d.]+)" y="(19|37|55)"><tspan/g)].map(m => [Number(m[1]), m[2]] as const)
  expect(at).toHaveLength(3)
  // The first row holds two, left to right; the short names (EMA 20), never the long ones.
  expect(at.filter(a => a[1] === '19').map(a => a[0])).toEqual([...at.filter(a => a[1] === '19').map(a => a[0])].sort((a, b) => a - b))
  expect(at.filter(a => a[1] === '19').length).toBeGreaterThanOrEqual(2)
  expect(svg).toMatch(/>EMA 20</)
  expect(svg).not.toContain('Short average')
  const st = specsOf(['supertrend 10 3']).map(s => compute(s, candles))
  const withSt = deskSvg({ candles, cursor: 0, fan: null, bare: true, width: 900, priceH: 430, pitch: autoPitch(900), studies: st }, '1h', 'BTC', null)
  expect(withSt).toMatch(/rx="2" fill="[^"]+"\/><path d="M[^"]+" fill="[^"]+"\/><text class="t"[^>]*>Trailing line \(Supertrend 10 3\)/)
})

test('a study with several values shows a dim dot between them, so the bands\' three numbers do not run together', () => {
  const bb = specsOf(['bb 20 2']).map(s => compute(s, candles))
  const svg = deskSvg({ candles, cursor: 0, fan: null, bare: true, width: 900, priceH: 430, pitch: autoPitch(900), studies: bb }, '1h', 'BTC', null)
  const def = svg.slice(svg.indexOf('<g class="def">'))
  expect(def).toMatch(/<tspan fill="[^"]+">[\d,.]+<\/tspan><tspan fill="[^"]+"> · <\/tspan><tspan fill="[^"]+">[\d,.]+<\/tspan><tspan fill="[^"]+"> · <\/tspan><tspan fill="[^"]+">[\d,.]+<\/tspan>/)
})
