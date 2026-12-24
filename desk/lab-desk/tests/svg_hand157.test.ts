// The picture under the hand: the place, the prices and the sizes the moving module (hooks/dragview.ts) counts on, so
// that the sharp picture stands where the hand let go.
import { expect, test } from 'claude-code/testing'
import type { Candle, Mark } from '../types'
import { cornerOf, fitPrice, inView } from '../hooks/dragview'
import type { Hand, HeldBar } from '../hooks/dragview'
import { fanFrom, fanRange } from '../hooks/forecast'
import { compute, specsOf } from '../hooks/indicators'
import { MAX_SVG, deskSvg, handInks, plotRoom, scaleWidth, tradeKeyOf } from '../hooks/svg'
import type { DeskInput, PictureNumbers } from '../hooks/svg'
import { BRIEF_FIXTURE } from './fixtures'
import { HOUR, walk } from './fixtures-drag'

const candles: Candle[] = walk(1500)
const N = candles.length
const at = (i: number) => candles[i] as Candle
const six = specsOf(['ema 20', 'ema 50', 'bb 20 2', 'supertrend 10 3', 'rsi 14', 'macd 12 26 9']).map(s => compute(s, candles))
const fan = fanFrom(BRIEF_FIXTURE)
const base: DeskInput = { candles, cursor: 0, fan: null, studies: six, bare: true, fluid: true, plain: true, theme: 'dark', width: 1064, pitch: 9.137, gap: 0, scaleW: scaleWidth(candles) }
const draw = (o: Partial<DeskInput>) => {
  const n = {} as PictureNumbers
  const svg = deskSvg({ ...base, ...o }, '1h', 'BTC', 'next 5d', n)
  return { svg, n }
}
/** Every candle's middle in the picture, left to right. */
const middles = (svg: string): number[] => {
  const paths = svg.slice(svg.indexOf('<path d="M', svg.lastIndexOf('fill-opacity=".22"'))).split('fill="none"/>').slice(0, 2).join('')
  return [...paths.matchAll(/M([\d.-]+) [\d.-]+V[\d.-]+/g)].map(m => Number(m[1])).sort((a, b) => a - b)
}

test('candles stand where the module has them: a part cut off at the right, room at the right, both widths of a candle', () => {
  for (const [back, gap, pitch] of [[0, 0, 9.137], [0, 13.4, 9.137], [200, -0.37, 9.137], [731, -0.9, 3.2], [40, 0, 31.7]] as const) {
    const { svg, n } = draw({ back, gap: gap * pitch, pitch })
    const xs = middles(svg)
    const edge = N - back + gap
    const across = n.right / pitch
    const [i, j] = inView(N - back, edge, across)
    expect(j).toBe(N - back - 1)
    // One candle more than those in view, off the left edge.
    expect(xs.length).toBe(j - i + 2)
    xs.forEach((x, k) => expect(Math.abs(x - (i - 1 + k + 0.5 - (edge - across)) * pitch)).toBeLessThan(0.06))
    expect(xs[0]).toBeLessThan(0)
  }
})

test('the prices fit the candles in view as the module fits them, the range and the position too', () => {
  const lines = six.filter(s => s.pane === 'price').flatMap(s => s.series.map(e => e.values))
  const held = candles.map((b, i): HeldBar => ({ ...b, v: b.v, x: lines.map(l => l[i] ?? null) }))
  const near = lines.map((_, k) => k)
  for (const [back, gap, pitch] of [[0, 0, 9.137], [200, -0.37, 9.137], [731, -0.9, 3.2], [1000, 0, 31.7]] as const) {
    const { n } = draw({ back, gap: gap * pitch, pitch })
    const [i, j] = inView(N - back, N - back + gap, n.right / pitch)
    const want = fitPrice(held, i, j, { near })
    expect(Math.abs(n.lo - want.lo) / want.lo).toBeLessThan(1e-9)
    expect(Math.abs(n.hi - want.hi) / want.hi).toBeLessThan(1e-9)
  }
  const last = at(N - 1).c
  const input = { fan, gap: 'auto' as const, position: { side: 'long' as const, entry: last * 0.99, stops: [last * 0.98], takes: [last * 1.2], liquidation: null, from: null } }
  const { n } = draw(input)
  const now = plotRoom({ ...base, ...input }).ahead
  expect(now).toBeGreaterThan(100)
  const [i, j] = inView(N, N + now / 9.137, n.right / 9.137)
  const [lo, hi] = fan ? fanRange(fan, last) : [0, 0]
  const want = fitPrice(held, i, j, { near, band: { lo, hi }, levels: [last * 0.99, last * 0.98, last * 1.2] })
  expect(Math.abs(n.lo - want.lo) / want.lo).toBeLessThan(1e-9)
  expect(Math.abs(n.hi - want.hi) / want.hi).toBeLessThan(1e-9)
})

test('the picked trade\'s take profit and stop and the paths ahead make room in the picture, and the module is told of them', () => {
  const held = candles.map((b): HeldBar => ({ ...b, v: b.v, x: [] }))
  const c = at(N - 12)
  const pick = { coin: 'BTC', kind: 'span', price: c.c, price2: at(N - 9).c, t: c.t, t2: at(N - 9).t, trade: true, label: '', info: { n: 1, side: 'long', entry: c.c, exit: at(N - 9).c, ret: 0.01, take: 0.03, stop: 0.02, how: 'take' } } as unknown as Mark
  const ghost = { anchor: N - 1, paths: [[0.01, 0.05], [-0.01, -0.02]], median: [0, 0.01], ink: 0x8bc34a, label: '2 look-alikes' }
  const marks = [pick]
  for (const [o, isWider] of [[{}, false], [{ marks }, false], [{ marks, pickedKey: tradeKeyOf(pick) }, true], [{ ghost }, true], [{ marks, pickedKey: tradeKeyOf(pick), back: 200, gap: 0 }, false]] as const) {
    const { n } = draw({ studies: [], pitch: 31.7, gap: 'auto', ...o } as Partial<DeskInput>)
    const back = 'back' in o ? o.back : 0
    const ahead = back > 0 ? 0 : plotRoom({ ...base, pitch: 31.7, gap: 'auto', ...o } as DeskInput).ahead
    const [i, j] = inView(N - back, N - back + ahead / 31.7, n.right / 31.7)
    const here = (n.fits ?? []).filter(e => e.to >= at(i).t && e.t <= at(j).t)
    const wide = here.filter(e => e.all).flatMap(e => e.p)
    const want = fitPrice(held, i, j, { close: here.filter(e => !e.all).flatMap(e => e.p), band: wide.length > 0 ? { lo: Math.min(...wide), hi: Math.max(...wide) } : null })
    expect(Math.abs(n.lo - want.lo) / want.lo).toBeLessThan(1e-9)
    expect(Math.abs(n.hi - want.hi) / want.hi).toBeLessThan(1e-9)
    const bare = fitPrice(held, i, j, {})
    expect(n.hi - n.lo > (bare.hi - bare.lo) * 1.02).toBe(isWider)
  }
})

test('the picked trade\'s words stand over the small buttons of the chart moved by hand, never under them', () => {
  const [c, out] = [at(N - 20), at(N - 17)]
  const pick = { coin: 'BTC', kind: 'span', price: c.c, price2: out.c, t: c.t, t2: out.t, trade: true, label: '', info: { no: 1, side: 'long', entry: c.c, exit: out.c, ret: 0.01, take: 0.03, stop: 0.02, how: 'take' } } as unknown as Mark
  for (const width of [400, 720, 1064]) {
    const { svg, n } = draw({ width, marks: [pick], pickedKey: tradeKeyOf(pick) })
    const box = cornerOf({ geo: n, feed: { say: { now: 'Now' } }, isAtNow: false, free: null } as unknown as Hand, { cols: Math.floor(width / 8), rows: n.h / 20 })[0] as { y: number }
    // The plates behind its words, one or two rows of them.
    const said = svg.slice(svg.lastIndexOf(' rp"'))
    const lows = [...said.matchAll(/<rect class="ko" x="[\d.]+" y="([\d.]+)" width="[\d.]+" height="([\d.]+)"/g)].map(m => Number(m[1]) + Number(m[2]))
    expect([said.includes('Trade 1 '), lows.length > 0]).toEqual([true, true])
    expect([width, Math.max(...lows) <= box.y * 20]).toEqual([width, true])
  }
})

test('the numbers it gives are the ones it drew with, a whole number of rows tall', () => {
  const position = { side: 'long' as const, entry: at(N - 1).c, stops: [at(N - 1).c * 0.98], takes: [at(N - 1).c * 1.02], liquidation: at(N - 1).c * 0.7, from: null }
  for (const o of [{}, { priceH: 411 }, { width: 420, priceH: 170, position }, { studies: six.slice(0, 5), lowerH: 113 }]) {
    const { svg, n } = draw(o)
    expect(n.h % 20).toBe(0)
    expect(svg).toContain(`viewBox="0 0 ${n.w} ${n.h}"`)
    expect(svg).toContain(`<rect x="0" y="${n.top}" width="${n.right}" height="${n.foot - n.top}"/>`)
    expect(n.w - n.right).toBe(base.scaleW)
    expect(n.base).toBe(n.h - 26)
    expect(n.lows.length).toBe(o.studies ? 1 : 2)
    expect(n.lows[0]?.scale).toBe('fixed')
    expect([n.lows[0]?.lo, n.lows[0]?.hi]).toEqual([0, 100])
    if (!o.studies) expect([n.lows[1]?.scale, (n.lows[1]?.lo ?? 1) + (n.lows[1]?.hi ?? 1)]).toEqual(['even', 0])
    // The lower panes end where the time scale begins.
    expect((n.lows.at(-1)?.foot ?? 0) + 8).toBe(n.base)
  }
  // A pane with a scale of its own fits the candles in view too, not the one drawn left of them.
  const hidden = Math.floor(N - draw({}).n.right / 9.137) - 1
  const values = candles.map((_, i) => (i === hidden ? 9999 : Math.sin(i)))
  const own = draw({ studies: [{ id: 'layer mine', label: 'mine', kind: 'sma', pane: 'lower', series: [{ name: 'mine', values, style: 'line' }] }] }).n.lows[0]
  expect([own?.scale, (own?.hi ?? 0) < 2]).toEqual(['own', true])
  const { n } = draw({})
  expect(n.lines.map(l => [l.id, l.pane, l.inks.length])).toEqual([['ema 20', 0, 1], ['ema 50', 0, 1], ['bb 20 2', 0, 3], ['supertrend 10 3', 0, 1], ['rsi 14', 1, 1], ['macd 12 26 9', 2, 3]])
  expect(n.lines[3]?.sides?.length).toBe(2)
  expect(n.lines[5]?.isHist.filter(Boolean).length).toBe(1)
})

test('a price scale set by hand: just these prices, and nothing runs over the edges of its pane', () => {
  const c = at(N - 1).c
  const { svg, n } = draw({ range: { lo: c * 0.999, hi: c * 1.004 } })
  expect([n.lo, n.hi]).toEqual([c * 0.999, c * 1.004])
  expect(svg).toContain('<g clip-path="url(#pp)"><path d="M')
  // The newest price off the scale has no line and no tag.
  const off = draw({ range: { lo: c * 1.01, hi: c * 1.02 } }).svg
  expect(off).not.toContain('stroke-dasharray="1 3"/><rect')
  expect(off.match(/font-weight="600" fill="#ffffff"/g)).toBe(null)
  // With today's buttons too, where the hover still gives the values: its line stays in the pane.
  const bar = deskSvg({ ...base, gap: undefined, plain: false, range: { lo: c * 1.01, hi: c * 1.02 } }, '1h', 'BTC', null)
  expect(bar).toContain('<g class="c">')
  const ys = [...bar.matchAll(/class="x" d="M[\d.]+ (\d+)V\d+M0 ([\d.]+)H/g)].map(m => [Number(m[1]), Number(m[2])] as const)
  expect(ys.length).toBeGreaterThan(50)
  expect(ys.every(([top, y]) => y >= top)).toBe(true)
})

test('the range begins behind the last candle at its own width, and is cut at the price scale', () => {
  const now = plotRoom({ ...base, fan }).ahead
  const wide = draw({ fan, gap: 'auto' })
  const x0 = (svg: string) => Number(/<polygon points="([\d.]+),/.exec(svg)?.[1])
  const x1 = (svg: string) => Math.max(...[...(/<polygon points="([^"]+)"/.exec(svg)?.[1] ?? '').matchAll(/([\d.]+),/g)].map(m => Number(m[1])))
  expect(x0(wide.svg)).toBe(wide.n.right - now)
  expect(wide.svg).toContain('next 5d')
  const cut = draw({ fan, gap: 30 })
  expect(x0(cut.svg)).toBe(cut.n.right - 30)
  expect(Math.round(x1(cut.svg) - x0(cut.svg))).toBe(now - 6)
  // No name in 30 px.
  expect(cut.svg).not.toContain('next 5d')
  expect(cut.svg.length).toBeLessThan(MAX_SVG)
})

test('the scale keeps one width wherever the chart is; words name nothing that is not there', () => {
  const t = (i: number) => at(i).t
  const marks: Mark[] = [{ coin: 'BTC', kind: 'pin', price: 0, t: t(100), dir: 'up', label: '', ink: '#8bc34a' }]
  const named = [{ name: 'Past test trades', ink: '#8bc34a', marks, of: 1, step: HOUR, lab: 'trades' as const, inMenu: true }]
  const said = draw({ marks, named }).svg
  expect(said).toContain('none in view, pick one in Trades')
  expect(said).not.toContain('press ')
  // Looking back, a chart without lines says nothing about adding some.
  expect(draw({ studies: [], back: 100 }).svg).not.toContain('Plain candles')
  expect(draw({ studies: [] }).svg).toContain('Plain candles')
  // Prices around 0.1 are 7 characters over it and 8 under it ("0.099900").
  const mixed: Candle[] = walk(1500, { price: 0.115, digits: 7 })
  const width = (scaleW?: number) => new Set([0, 200, 600, 1200, 1400].map(back => draw({ candles: mixed, studies: [], back, scaleW }).n.right)).size
  expect([width(scaleWidth(mixed)), width() > 1]).toEqual([1, true])
  // Two candles off the left edge are not in view: the pin on the hidden one is not counted.
  const { n } = draw({})
  const first = Math.floor(N - n.right / 9.137)
  const pin = (i: number): Mark[] => [{ ...(marks[0] as Mark), t: t(i) }]
  const count = (i: number) => /(\d) of 1 in view/.exec(draw({ marks: pin(i), named: [{ ...(named[0] as (typeof named)[0]), marks: pin(i) }] }).svg)?.[1] ?? 'none'
  expect([count(first), count(first - 1)]).toEqual(['1', 'none'])
})

test('400 candles across with six lines, two panes and the range stay under the limit of a picture; same input, same text', () => {
  const one = draw({ width: 1400, pitch: (1400 - (base.scaleW ?? 0)) / 400, fan, gap: 'auto' })
  expect(one.svg.length).toBeLessThan(MAX_SVG)
  expect(one.n.lines.length).toBe(6)
  expect(draw({ width: 1400, pitch: (1400 - (base.scaleW ?? 0)) / 400, fan, gap: 'auto' }).svg === one.svg).toBe(true)
  expect(one.svg).not.toContain('class="c"')
})

test('the colours of the moving chart are the picture\'s, see-through ones as they look on the panel', () => {
  expect(handInks('dark')).toEqual({ bg: '#16181c', grid: '#23272e', text: '#9198a1', bright: '#d1d4dc', cross: '#9198a1', up: '#26a69a', down: '#ef5350', volUp: '#1a3738', volDown: '#462527', band: '#202d43', bandIn: '#2f4d80', upText: '#ffffff', downText: '#ffffff' })
  expect(handInks('light').bg).toBe('#fafafa')
})
