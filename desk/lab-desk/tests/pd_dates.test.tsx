// The times under the chart: as many as have room under the candles there are, however few those are (a coin listed
// yesterday, the start of practice), on the picture, on the saved files and under the hand.

import { expect, test } from 'claude-code/testing'

import type { Candle } from '../types'
import * as D from '../hooks/dragview'
import { deskSvg, deskSvgAt } from '../hooks/svg'
import { desk as handDesk, feedOf, walk } from './fixtures-drag'
import { H, LONG, desk, rowsOf, wave } from './fixtures-nums'

/** The words of the time row: where each starts and ends (px), 7.4 px a character. */
const dates = (svg: string) => {
  const h = Number(/viewBox="0 0 [\d.]+ ([\d.]+)"/.exec(svg)?.[1])
  return [...svg.matchAll(/<text class="(?:b|t) ta" x="([\d.]+)" y="([\d.]+)"[^>]*>([^<]+)</g)].filter(m => Number(m[2]) === h - 9).map(m => ({ a: Number(m[1]) - (m[3] as string).length * 3.7, b: Number(m[1]) + (m[3] as string).length * 3.7, s: m[3] as string })).sort((x, y) => x.a - y.a)
}
const touching = (row: { a: number; b: number; s: string }[]) => row.filter((d, i) => i > 0 && d.a < (row[i - 1] as { b: number }).b + 2).map(d => d.s)

test('however few the candles, no time lies on another, at any width and timeframe', () => {
  for (const [interval, step] of [['5m', H / 12], ['1h', H], ['4h', 4 * H], ['1d', 24 * H], ['1w', 168 * H]] as const) for (const n of [3, 8, 14, 21, 26, 40, 60]) for (const width of [320, 480, 720, 1300]) {
    const svg = deskSvgAt({ candles: wave(n, step), cursor: 0, fan: null, width, bare: true }, interval, 'WIF', null, 'no-hover')
    expect([interval, n, width, touching(dates(svg))]).toEqual([interval, n, width, []])
  }
  // Candles enough for a whole chart: the times as before, one about every 70 px.
  const full = dates(deskSvgAt({ candles: wave(300, H), cursor: 0, fan: null, width: 720, bare: true }, '1h', 'BTC', null, 'no-hover'))
  expect(full.length).toBeGreaterThan(5)
  // And with room for them the few candles still say when they are.
  expect(dates(deskSvgAt({ candles: wave(21, H), cursor: 0, fan: null, width: 720, bare: true }, '1h', 'BTC', null, 'no-hover')).length).toBeGreaterThan(0)
})

test('under the hand: the times of a young coin stand apart there too', () => {
  for (const n of [8, 15, 21, 26, 40]) {
    const hand = D.newHand()
    D.takeFeed(hand, feedOf(handDesk({ bars: walk(n), across: 100, lines: 0 })), 0)
    D.fitView(hand, 0)
    const px = 800 / 100
    const row = D.buildBlock(hand, { cols: 100, rows: 22 }, 0).flat.words.map(w => ({ a: (w.x + 6) * px - w.text.length * 3.7, b: (w.x + 6) * px + w.text.length * 3.7, s: w.text })).sort((x, y) => x.a - y.a)
    expect([n, touching(row)]).toEqual([n, []])
  }
})

test('a coin 26 hours old, saved: the chart and the card to post have times one can read', LONG, async ($, on) => {
  const young: Candle[] = wave(26, H)
  const d = await desk($, on, { candles: () => rowsOf(young, H) })
  await d.cmd('lab-chart', 'sol 1h')
  expect(await d.cmd('lab-chart', 'save')).toMatch(/^Saved/)
  const chart = [...d.files].find(([k]) => /sol_1h_[^/]*(?<!_card)\.svg$/.test(k))?.[1] ?? ''
  expect(dates(chart).length).toBeGreaterThan(0)
  expect(touching(dates(chart))).toEqual([])
  expect(deskSvg({ candles: young, cursor: 0, fan: null }, '1h', 'SOL', null)).toContain('ta"')
})
