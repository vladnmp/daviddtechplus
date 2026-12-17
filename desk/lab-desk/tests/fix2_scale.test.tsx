// Checkpoint 2a fixes (render 2): a position and plans in a narrow chart. The tags on the price scale keep clear of the
// last price's tag, stand in the order of their prices, stay inside the price pane, and no scale number shows through
// or beside one; the legend names the position's prices and the plans in short words.

import { expect, test } from 'claude-code/testing'
import type { Candle, Mark } from '../types'
import { deskSvg } from '../hooks/svg'
import { spreadTags } from '../hooks/tester'
import { bars, inputOf, wordsOf } from './fixtures-b2'

const num = (s: string) => Number(s.replace(/[^\d.]/g, ''))
/** Every 16 px tag on the price scale (the member's own filled, a plan's outlined), with its price. */
const scaleTags = (svg: string, x: number) =>
  [...svg.matchAll(/<rect (class="ko" )?x="(\d+)" y="(-?\d+)" width="\d+" height="16" rx="3" (?:fill|stroke)="[^"]+"\/>(?:<path[^>]*\/>)?<text[^>]*>([^<]+)<\/text>/g)]
    .map(m => ({ isPlan: !!m[1], x: Number(m[2]), y: Number(m[3]) + 8, price: num(m[4] ?? '') }))
    .filter(t => t.x === x)
const lastTag = (svg: string) => {
  const m = /<rect x="(\d+)" y="([\d.-]+)" width="\d+" height="22" rx="3" fill="[^"]+"\/><text[^>]*font-weight="600"[^>]*>[\d,.]+<\/text>/.exec(svg)
  return { x: Number(m?.[1]), y: Number(m?.[2]) + 11 }
}
/** The scale's own numbers (the grid's prices), with their heights. */
const axisNumbers = (svg: string) => [...svg.matchAll(/<g class="s\d+"><text class="t" x="\d+" y="([\d.]+)">([^<]+)<\/text><\/g>/g)].map(m => ({ y: Number(m[1]) - 4.5, text: m[2] ?? '' }))

for (const iv of ['4h', '1h'] as const) {
  test(`a position and two plans on ${iv} at 320 and 400 px: scale tags clear of the last price, in price order, inside the pane, no number behind one`, () => {
    const cs = bars(iv)
    const last = (cs.at(-1) as Candle).c
    const lo = Math.min(...cs.slice(-80).map(c => c.l))
    const hi = Math.max(...cs.slice(-80).map(c => c.h))
    const entry = Math.round(last - last * 0.002)
    const position = { side: 'long' as const, entry, stops: [Math.round(lo + 100)], takes: [Math.round(hi - 100)], liquidation: Math.round(lo * 0.97), from: (cs.at(-20) as Candle).t }
    const pn = Math.round(last)
    const k3 = cs.at(-20) as Candle
    const pe = Math.round(k3.c)
    const marks: Mark[] = [
      { coin: 'BTC', kind: 'plan', price: pn, stop: Math.round(pn * 0.992), take: Math.round(pn * 1.012), t: (cs.at(-1) as Candle).t, label: 'plan' },
      { coin: 'BTC', kind: 'plan', price: pe, stop: Math.round(pe * 0.99), take: Math.round(pe * 1.01), t: k3.t, label: 'pullback' },
    ]
    for (const width of [320, 400])
      for (const theme of ['dark', 'light'] as const) {
        for (const priceH of [200, 260, 340]) {
          const svg = deskSvg({ ...inputOf(cs, [], { width, theme }), marks, position, priceH, fluid: true }, iv, 'BTC', null)
          const lt = lastTag(svg)
          const tags = scaleTags(svg, lt.x)
          const where = `${iv} ${width} ${theme} ${priceH}`
          // The member's own three prices are always there; a plan's come after them.
          expect(`${where}: ${tags.filter(t => !t.isPlan).map(t => t.price).sort().join(' ')}`).toBe(`${where}: ${[...position.stops, ...position.takes, position.liquidation].sort().join(' ')}`)
          // None under the last price's tag (22 px tall), none on another.
          for (const t of tags) expect(`${where} ${t.price}: ${Math.abs(t.y - lt.y) >= 19}`).toBe(`${where} ${t.price}: true`)
          const byY = [...tags].sort((a, b) => a.y - b.y)
          for (let j = 1; j < byY.length; j++) expect((byY[j] as (typeof byY)[number]).y - (byY[j - 1] as (typeof byY)[number]).y).toBeGreaterThanOrEqual(16)
          // Top to bottom the prices fall: one past the chart's edge never jumps over another.
          expect(`${where}: ${byY.map(t => t.price).join(' ')}`).toBe(`${where}: ${[...tags].sort((a, b) => b.price - a.price || a.y - b.y).map(t => t.price).join(' ')}`)
          // Above the last price's tag the prices over the last price, below it the ones under.
          for (const t of tags) expect(`${where} ${t.price}: ${t.y < lt.y === t.price >= Math.round(last)}`).toBe(`${where} ${t.price}: true`)
          // Inside the price pane, whole: its bottom is where the volume ends (the first lower pane's line or the time axis).
          const H = Number(/viewBox="0 0 [\d.]+ ([\d.]+)"/.exec(svg)?.[1])
          for (const t of tags) expect(t.y - 8 >= 0 && t.y + 8 <= H).toBe(true)
          // No scale number within 12 px of a tag, and a plan's tag is solid (nothing shows through).
          for (const a of axisNumbers(svg)) for (const t of tags) expect(`${where} ${a.text}|${t.price}: ${Math.abs(a.y - t.y) >= 12}`).toBe(`${where} ${a.text}|${t.price}: true`)
          expect(svg).toContain('.ko{fill:')
          expect(svg).not.toMatch(/\.ko\{[^}]*opacity/)
          // The legend says what the position's prices are, and names each plan in a few words on one row.
          const words = wordsOf(svg)
          expect(words).toContain(`Your long · stop ${position.stops[0]?.toLocaleString('en-US')} · take profit ${position.takes[0]?.toLocaleString('en-US')}`.slice(0, 20))
          expect(words).toMatch(/Plan 1 · [\d,]+/)
          expect(words).toMatch(/Plan 2 · [\d,]+/)
          expect(words).not.toContain('a drawing only')
        }
      }
    // From 480 px the legend keeps its full words.
    expect(wordsOf(deskSvg({ ...inputOf(cs, [], { width: 720 }), marks, position }, iv, 'BTC', null))).toContain('a drawing only')
  })
}

test('spreadTags keeps tags in the order of their own heights, also two past the same edge', () => {
  // Given in another order (the position's liquidation before a plan's stop): both below the bottom.
  const out = spreadTags([{ y: 400, s: 'liq' }, { y: 100, s: 'a' }, { y: 330, s: 'stop' }], 16, 9, 300, true)
  expect(out.map(t => t.s)).toEqual(['a', 'stop', 'liq'])
  expect(out.map(t => t.y)).toEqual([100, 284, 300])
})
