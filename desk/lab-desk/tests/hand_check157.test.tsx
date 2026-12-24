// The chart moved by hand (1.5.7), what random lives of the whole desk brought out: a price scale that gets wider under
// the hand, Hyperliquid not answering while the hand pulls on, the oldest candles in a wide chart, a coin with few of
// them, and a pane that gets wider at once.
import { expect, test } from 'claude-code/testing'

import type { Candle } from '../types'
import { OLDER_FAILED } from '../hooks/hand'
import { autoPitch } from '../hooks/svg'
import { H, NOW } from './fixtures-c'
import { boxes, chartCall, feedIn, handDesk, handPane, point, pull, pullTo, readText, rowWords, run } from './fixtures-hand'
import type { HandPane } from './fixtures-hand'
import { svgOf } from './fixtures-d'

/** `n` hours up to now, the price at `at(candles before the newest)`. */
const hours = (n: number, at: (back: number) => number): Candle[] =>
  Array.from({ length: n }, (_, i) => {
    const p = at(n - 1 - i) * (1 + Math.sin(i / 9) / 50)
    return { t: Math.floor(NOW / H) * H - (n - 1 - i) * H, o: p, h: p * 1.004, l: p * 0.996, c: p * 1.001, v: 50 }
  })
/** The candles a plain picture draws. */
const drawnIn = (svg: string): number => [...svg.matchAll(/<path d="((?:M[\d.-]+ [\d.-]+V[\d.-]+)+)" stroke/g)].slice(0, 2).reduce((n, m) => n + (m[1] as string).split('M').length - 1, 0)
/** The last candle chart_read gives (open time, UTC), and the last one in the pane. */
const lastRead = async ($: Parameters<typeof readText>[0]): Promise<string> => (await readText($)).split('\n').filter(l => /^\d{4}-\d\d-\d\dT\d\d:\d\d,/.test(l)).at(-1)?.slice(0, 16) ?? ''
const lastSeen = async (ui: HandPane): Promise<string> => new Date((await feedIn(ui)).at?.end ?? 0).toISOString().slice(0, 16)

test('older prices with more digits widen the price scale under a pull: the candles stay under the hand, a resting hand still gets the sharp picture, and an automatic width stays automatic', { timeoutMs: 90_000 }, async ($, on) => {
  // 0.3 now, 0.06 from 450 hours ago on: one digit more on the scale once those are read.
  const w = await handDesk($, on, 'SOL 1h', true, { series: () => hours(3000, back => (back > 450 ? 0.06 : 0.3)) })
  await chartCall($, { add: ['ema 20'] })
  const ui = await handPane($)
  const was = (await feedIn(ui)).geo?.right ?? 0
  await pull(ui, 30, 70)
  await run(w, ui, 1500)
  const now = await feedIn(ui)
  expect(now.geo?.right ?? 0).toBeLessThan(was)
  // The picture of this very place is there and the module's own candles are gone, the button still down.
  expect((await boxes(ui)).length).toBeLessThan(16)
  const drawings = now.f
  await run(w, ui, 1500)
  // The same place is not told again and again.
  expect((await feedIn(ui)).f).toBeLessThan(drawings + 2)
  await ui.pointer(point('up', 70, 8, 'left'))
  await run(w, ui, 500)
  await ui.unmount()
  const wide = await handPane($, 1400, 40)
  const f = await feedIn(wide)
  expect(Math.abs((f.geo?.right ?? 0) / (f.at?.bars ?? 1) - autoPitch(f.geo?.w ?? 0))).toBeLessThan(0.05)
  await wide.unmount()
})

test('Hyperliquid does not answer and the hand pulls on: the older candles are asked for once, then again after a while', { timeoutMs: 90_000 }, async ($, on) => {
  let isDown = true
  const w = await handDesk($, on, 'BTC 1h', true, { fail: (_i: string, asked: number) => isDown && asked > 1000 })
  const ui = await handPane($)
  const asked = (): number => w.reads.filter(r => r.asked > 1000).length
  for (let k = 0; k < 6; k++) await pullTo(w, ui, 5, 12)
  expect(asked()).toBe(1)
  // An old chart says so, whatever else there is to say.
  expect(await rowWords(ui)).toContain('Looking back: ')
  expect(await rowWords(ui)).toContain('not be read')
  await ui.press({ key: 'now' })
  expect(await rowWords(ui)).toBe(OLDER_FAILED)
  // At the newest candle that is old news after half a minute; the pane's next redraw then says what the hand can do.
  await w.clock.advance(80_000)
  await run(w, ui, 200)
  expect(await rowWords(ui)).not.toContain('not be read')
  isDown = false
  await w.clock.advance(10_000)
  await pullTo(w, ui, 5, 40)
  await run(w, ui, 200)
  expect(asked()).toBe(2)
  expect(await rowWords(ui)).toMatch(/^Looking back: [^.]+ UTC$/)
  await ui.unmount()
})

test('the oldest candles and then more of them across: chart_read, the row and the pane name the same last candle', { timeoutMs: 90_000 }, async ($, on) => {
  const w = await handDesk($, on, 'BTC 1h', true, { series: () => hours(1500, () => 60_000) })
  const ui = await handPane($)
  expect(await chartCall($, { view: '2020-01-01T00:00' })).toContain('as far back as this chart goes')
  await run(w, ui, 300)
  expect(await lastRead($)).toBe(await lastSeen(ui))
  await chartCall($, { view: '400 candles' })
  await run(w, ui, 300)
  expect((await feedIn(ui)).at?.bars).toBeGreaterThan(390)
  expect(await lastRead($)).toBe(await lastSeen(ui))
  await ui.unmount()
})

test('a coin with few candles, all of them in view: the pane is live and chart_read says so', { timeoutMs: 90_000 }, async ($, on) => {
  const w = await handDesk($, on, 'BTC 1h', true, { series: () => hours(45, () => 60_000) })
  const ui = await handPane($)
  expect(await chartCall($, { view: '20 candles' })).toContain('23 candles across. This chart takes 23 to 400.')
  await run(w, ui, 200)
  await chartCall($, { view: 'earlier' })
  await run(w, ui, 300)
  expect(await readText($)).toContain('Looking back')
  await chartCall($, { view: 'auto' })
  await run(w, ui, 300)
  expect((await feedIn(ui)).at?.end).toBe((await feedIn(ui)).newest)
  expect(await rowWords(ui)).not.toContain('Looking back')
  expect(await readText($)).not.toContain('Looking back')
  await ui.unmount()
})

test('a pane that gets much wider at once shows a full chart, not one with a hole at its left', { timeoutMs: 90_000 }, async ($, on) => {
  const w = await handDesk($, on)
  const ui = await handPane($, 720, 40)
  await pullTo(w, ui, 10, 60)
  await chartCall($, { view: '250 candles' })
  await chartCall($, { view: 'now' })
  await run(w, ui, 300)
  await ui.unmount()
  const wide = await handPane($, 1400, 40)
  const bars = (await feedIn(wide)).at?.bars ?? 0
  expect(bars).toBeGreaterThan(390)
  expect(drawnIn(await svgOf(wide))).toBeGreaterThan(bars - 2)
  await wide.unmount()
})

test('the member\'s AI pages back while Hyperliquid does not answer: its reply names no button that is not there', { timeoutMs: 90_000 }, async ($, on) => {
  const w = await handDesk($, on, 'BTC 1h', true, { series: () => hours(45, () => 60_000), fail: (_i: string, asked: number) => asked > 1000 })
  const ui = await handPane($)
  await run(w, ui, 200)
  const said = (await chartCall($, { view: 'earlier' })).split('\n')[0]
  expect(said).toBe('The older candles could not be read just now. Ask again in a moment.')
  await ui.unmount()
})

test('pulled up until no candle is left: the row, chart_read and the answer say so, and Auto or fit brings them back', { timeoutMs: 90_000 }, async ($, on) => {
  const w = await handDesk($, on, 'BTC 1h', true)
  const ui = await handPane($)
  const full = await svgOf(ui)
  await chartCall($, { view: 'prices 1000000 to 1100000' })
  expect(await rowWords(ui)).toBe('The candles are below these prices. Press Auto.')
  expect(await readText($)).toContain('No candle in view is at those prices: they are below them, so the chart looks empty. view "fit" shows them again.')
  await chartCall($, { view: 'prices 1 to 2' })
  expect(await rowWords(ui)).toContain('The candles are above these prices.')
  await chartCall($, { view: 'fit' })
  expect(await rowWords(ui)).not.toContain('Auto')
  expect(await readText($)).not.toContain('No candle in view')
  expect(await svgOf(ui)).toBe(full)
  await ui.unmount()
  void w
})
