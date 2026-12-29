// Compare: one number and one start, the leftmost candle the chart shows, in the reply, the pane, chart_read, the saved
// picture and the card, also when the same call has just changed the view or the timeframe. Counted by hand here.

import { expect, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

import type { On } from 'claude-code'

import type { Candle } from '../types'
import { hits, mountAt, rasterOf, svgOf } from './fixtures-d'
import type { Mounted } from './fixtures-d'
import { H, LONG, desk, rowsOf, wave } from './fixtures-nums'
import { chartCall, client, handDesk, handPane, nap, pullTo, readText } from './fixtures-hand'
import type { HandPane } from './fixtures-hand'
import { COMPARE_INK } from '../hooks/indicators'

/** BTC a wave; ETH the same candles on a slow swing of their own, so every start gives another number. */
const BTC: Candle[] = wave(900, H)
const ETH: Candle[] = BTC.map((c, i) => {
  const k = (x: number) => 0.05 * x * (1 + 0.09 * Math.sin((i + 0.4) / 29) + 0.0004 * i)
  return { ...c, o: k(c.o), h: k(c.h) * 1.001, l: k(c.l) * 0.999, c: k(c.c) }
})
const start = async ($: Engine, on: On) => {
  const d = await desk($, on, { candles: coin => rowsOf(coin === 'ETH' ? ETH : BTC, H) })
  await d.cmd('lab-chart', 'BTC 1h')
  return d
}
const word = (x: number) => `${x >= 0 ? '+' : ''}${(x * 100).toFixed(2)}%`
/** ETH's move over the last `n` candles drawn, from the leftmost one's close, as the desk writes it. */
const moved = (n: number, back = 0) => {
  const [a, b] = [ETH[ETH.length - back - n] as Candle, ETH[ETH.length - back - 1] as Candle]
  return word(Number(b.c.toFixed(4)) / Number(a.c.toFixed(4)) - 1)
}
const said = (text: string) => ({ pct: /Compare: ETH ([+-]\d+\.\d\d%)/.exec(text)?.[1], n: Number(/over the last (\d+) candles/.exec(text)?.[1]) })
/** The legend's number of a picture (the default legend is the last one with it). */
const legend = (svg: string) => [...svg.matchAll(/fill="#29b6f6">([+-]\d+\.\d\d%)</g)].at(-1)?.[1]

test('the number asked for with a view in the same call is the one of that view, everywhere', LONG, async ($, on) => {
  const d = await start($, on)
  const pane: Mounted = await mountAt($, 'desktop', 130, 40)
  for (const f of [{ compare: 'ETH', view: '168 candles', save: true }, { view: '60 candles', save: true }, { view: 'zoom out', save: true }, { view: '130 candles', add: ['rsi'], save: true }]) {
    d.files.clear()
    const reply = await d.tool('chart', f)
    const svg = await svgOf(pane)
    const n = hits(svg)
    expect(n).toBeGreaterThan(40)
    const want = moved(n)
    expect(legend(svg)).toBe(want)
    expect(said(reply)).toEqual({ pct: want, n })
    expect(said(await d.tool('chart_read', { candles: 1 }))).toEqual({ pct: want, n })
    const saved = [...d.files].filter(([k]) => /lab-charts.*\.svg$/.test(k))
    expect(saved).toHaveLength(2)
    for (const [, text] of saved) expect(text).toContain(want)
  }
  await pane.unmount()
})

test('a narrow pane and a zoom by its buttons: the legend counts from the leftmost candle drawn, never from one left of the picture', LONG, async ($, on) => {
  const d = await start($, on)
  await d.cmd('lab-chart', 'compare eth')
  const pane: Mounted = await mountAt($, 'desktop', 70, 34)
  const seen = new Set<number>()
  for (const press of [null, 'zoom-in', 'zoom-in', 'earlier', 'now', 'zoom-out']) {
    if (press) await pane.press({ key: press })
    const svg = await svgOf(pane)
    const n = hits(svg)
    seen.add(n)
    if (press === 'earlier') {
      const text = await d.tool('chart_read', { candles: 1 })
      expect(legend(svg)).toBe(said(text).pct)
      expect(said(text).n).toBe(n)
      continue
    }
    expect(legend(svg)).toBe(moved(n))
    expect(said(await d.tool('chart_read', { candles: 1 }))).toEqual({ pct: moved(n), n })
  }
  expect(seen.size).toBeGreaterThan(1)
  await pane.unmount()
})

test('the terminal and practice count from their own leftmost candle too', LONG, async ($, on) => {
  const d = await start($, on)
  await d.cmd('lab-chart', 'compare eth')
  const t = await mountAt($, 'terminal', 90, 30)
  const row = (await rasterOf(t)).join(' ')
  const inRow = /ETH ([+-]\d+\.\d\d%)/.exec(row)?.[1]
  const text = said(await d.tool('chart_read', { candles: 1 }))
  expect(text.n).toBeLessThan(90)
  expect(text.pct).toBe(moved(text.n))
  expect(inRow).toBe(text.pct)
  await t.unmount()
  const pane = await mountAt($, 'desktop', 70, 34)
  await d.cmd('lab-chart', 'practice 40')
  const svg = await svgOf(pane)
  const n = hits(svg)
  const back = 40
  expect(legend(svg)).toBe(moved(n, back))
  expect(said(await d.tool('chart_read', { candles: 1 }))).toEqual({ pct: moved(n, back), n })
  await pane.unmount()
})

test('moved by hand: the words count the candles of the place the chart stands on', { timeoutMs: 60_000 }, async ($, on) => {
  const w = await handDesk($, on)
  await readText($)
  const ui = (await handPane($)) as HandPane
  await chartCall($, { compare: 'ETH' })
  for (const back of [0, 1, 2]) {
    if (back > 0) await pullTo(w, ui, 20, 90)
    await nap(40)
    const text = await readText($)
    const n = said(text).n
    const across = Number(/The pane shows (\d+) candles across/.exec(text)?.[1])
    // At now the range or the room right of the last candle takes some of them; looking back the chart is full.
    expect(n).toBeLessThanOrEqual(across)
    if (back > 0) expect(across - n).toBeLessThanOrEqual(1)
    expect(await svgOf(ui)).toContain(COMPARE_INK)
  }
  expect(await client(ui)).toBeDefined()
  await ui.unmount()
})
