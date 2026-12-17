// 1.5.5 stream B2: a plan made on the newest candles of a 4h chart put its tags over those candles (checkpoint 12b).
// Its prices now go on the price scale, clear of the last price's tag; a plan further back keeps its tags in the plot.

import { expect, test } from 'claude-code/testing'
import type { Candle, Mark } from '../types'
import { fmtPrice } from '../hooks/data'
import { deskSvg } from '../hooks/svg'
import { bars, inputOf, wordsOf } from './fixtures-b2'

const h4 = bars('4h')
const k = h4.length
const planAt = (i: number, stop = 0.985, take = 1.02): Mark => {
  const p = Math.round((h4[i] as Candle).c)
  return { coin: 'BTC', kind: 'plan', price: p, stop: Math.round(p * stop), take: Math.round(p * take), t: (h4[i] as Candle).t, label: 'plan' }
}
const draw = (marks: Mark[], width: number, theme: 'dark' | 'light' = 'dark') => deskSvg({ ...inputOf(h4, [], { width, theme }), marks }, '4h', 'BTC', null)
/** The plan's tags on the price scale: outlined, at the scale's left edge. */
const scaleTags = (svg: string) => [...svg.matchAll(/<rect class="ko" x="(\d+)" y="(-?\d+)" width="\d+" height="16" rx="3" stroke="[^"]+"\/>(?:<path[^>]*\/>)?<text[^>]*>([^<]+)<\/text>/g)].map(m => ({ x: Number(m[1]), y: Number(m[2]) + 8, text: m[3] ?? '' }))
/** The last price's tag: where it sits on the scale. */
const lastTag = (svg: string) => {
  const m = /<rect x="(\d+)" y="([\d.-]+)" width="\d+" height="22" rx="3" fill="[^"]+"\/><text[^>]*font-weight="600"[^>]*>[\d,.]+<\/text>/.exec(svg)
  return { x: Number(m?.[1]), y: Number(m?.[2]) + 11 }
}

test('a plan on the newest candles of a 4h chart puts its prices on the price scale, clear of the last price', () => {
  for (const width of [720, 1100, 1400])
    for (const theme of ['dark', 'light'] as const) {
      const plan = planAt(k - 5)
      const svg = draw([plan], width, theme)
      const words = wordsOf(svg)
      // None of its tags over the candles.
      expect(words).not.toContain('Take profit')
      expect(words).not.toMatch(/Entry \d/)
      const tags = scaleTags(svg)
      expect(tags.map(t => t.text).sort()).toEqual([plan.price, plan.stop as number, plan.take as number].map(fmtPrice).sort())
      const last = lastTag(svg)
      for (const t of tags) {
        expect(t.x).toBe(last.x)
        expect(Math.abs(t.y - last.y)).toBeGreaterThanOrEqual(19)
      }
      for (const [a, b] of tags.slice(1).map((t, i) => [tags[i], t] as const)) expect(Math.abs((a?.y ?? 0) - (b?.y ?? 0))).toBeGreaterThanOrEqual(16)
      // Its zones still show where it was made.
      expect(svg).toContain('fill-opacity')
    }
})

test('a plan further back keeps its tags in the plot, and the newest-candle rule leaves it alone', () => {
  const old = planAt(k - 45, 0.99, 1.01)
  const svg = draw([old], 1400)
  expect(wordsOf(svg)).toContain('Take profit')
  expect(scaleTags(svg)).toEqual([])
  // Both on one chart: each keeps its own place.
  const both = draw([old, planAt(k - 5)], 1400)
  expect(wordsOf(both)).toContain('Take profit')
  expect(scaleTags(both).length).toBe(3)
})

test('under 480 px a position and a plan crowd the scale around the last price: tags 16 px apart, none on the last price\'s tag', () => {
  const last = (h4[k - 1] as Candle).c
  const position = { side: 'long' as const, entry: Math.round(last * 1.004), stops: [Math.round(last * 0.997)], takes: [Math.round(last * 1.02)], liquidation: Math.round(last * 0.7), from: (h4[k - 8] as Candle).t }
  for (const width of [360, 400, 470])
    for (const theme of ['dark', 'light'] as const) {
      const svg = deskSvg({ ...inputOf(h4, [], { width, theme }), marks: [planAt(k - 5, 0.995, 1.01)], position }, '4h', 'BTC', null)
      const tags = [...svg.matchAll(/<rect (?:class="ko?" )?x="(\d+)" y="(-?\d+)" width="\d+" height="16" rx="3" (?:fill|stroke)="[^"]+"\/>/g)].map(m => ({ x: Number(m[1]), y: Number(m[2]) + 8 }))
      const lt = lastTag(svg)
      const onScale = tags.filter(t => t.x === lt.x)
      // The stop, take profit and liquidation, and the plan's three prices.
      expect(onScale.length).toBe(6)
      const ys = onScale.map(t => t.y).sort((a, b) => a - b)
      for (let j = 1; j < ys.length; j++) expect((ys[j] as number) - (ys[j - 1] as number)).toBeGreaterThanOrEqual(16)
      for (const y of ys) expect(Math.abs(y - lt.y)).toBeGreaterThanOrEqual(19)
    }
})
