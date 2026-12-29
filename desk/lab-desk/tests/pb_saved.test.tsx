// The saved chart and the card to post: the price on it carries its own time when it is a past one, and a picked trade
// is on them as the pane shows it, with its entry and its stop.

import { expect, test } from 'claude-code/testing'

import type { Candle } from '../types'
import { hits, mountAt, svgOf, wordsOf } from './fixtures-d'
import { D, H, LONG, desk, noisy, rowsOf, wave } from './fixtures-pb'
import type { Desk } from './fixtures-pb'
import { NOW } from './fixtures'
import { fmtPrice } from '../hooks/data'

const saved = (d: Desk) => {
  const all = [...d.files].filter(([k]) => /lab-charts\/btc_1h_\d.*\.svg$/.test(k))
  return { chart: all.find(([k]) => !k.endsWith('_card.svg'))?.[1] ?? '', card: all.find(([k]) => k.endsWith('_card.svg'))?.[1] ?? '' }
}
const stamp = (t: number) => new Date(t).toISOString().slice(0, 16).replace('T', ' ')
/** The big price at the top right of the card, and every time the card writes. */
const bigPrice = (card: string) => [...card.matchAll(/font-size="30" font-weight="700" fill="[^"]+">([\d.,]+)/g)].at(-1)?.[1]

test('the card says of when its price is, wherever it is not the price of now', LONG, async ($, on) => {
  const cs: Candle[] = wave(900, H)
  const at = { now: NOW }
  const d = await desk($, on, { candles: () => rowsOf(cs, H) }, {}, at)
  await d.cmd('lab-chart', 'btc 1h')
  const shows = async (want: Candle | null) => {
    for (const k of [...d.files.keys()]) if (/lab-charts/.test(k)) d.files.delete(k)
    expect(await d.cmd('lab-chart', 'save')).toMatch(/^Saved/)
    const { card } = saved(d)
    const times = [...card.matchAll(/(\d{4}-\d\d-\d\d \d\d:\d\d) UTC/g)].map(m => m[1])
    if (!want) return expect(times).toHaveLength(1)
    // Its own close, beside the price of that very candle; the day it was saved is named as that.
    expect(bigPrice(card)).toBe(fmtPrice(Number(want.c.toFixed(4))))
    expect(times).toContain(stamp(want.t + H))
    expect(card).toMatch(new RegExp(`saved ${stamp(at.now).slice(0, 10)}`))
  }
  await shows(null)
  // Looking back, in practice, and with candles that could not be renewed for hours.
  const pane = await mountAt($, 'desktop', 110, 34)
  await svgOf(pane)
  await d.tool('chart', { view: new Date(NOW - 12 * D).toISOString().slice(0, 16) })
  const last = cs.findLast(c => c.t <= NOW - 12 * D) as Candle
  await shows(last)
  await d.tool('chart', { view: 'now' })
  await d.cmd('lab-chart', 'practice 50')
  await shows(cs[cs.length - 51] as Candle)
  await d.cmd('lab-chart', 'practice off')
  await shows(null)
  await pane.unmount()
})

test('a picked trade is on the saved chart as on the pane: the same candles, its tag, its entry and its stop', LONG, async ($, on) => {
  const cs = noisy(0.004, 2400)
  const d = await desk($, on, { candles: () => rowsOf(cs, H) })
  await d.cmd('lab-chart', 'btc 1h')
  const pane = await mountAt($, 'desktop', 110, 34)
  await svgOf(pane)
  await d.cmd('lab-test', 'rsi < 40 hold 60 stop 2 take 2')
  await d.tool('chart', { trade: '3' })
  const shown = await svgOf(pane)
  expect(wordsOf(shown)).toContain('Trade 3')
  expect(await d.cmd('lab-chart', 'save')).toMatch(/^Saved/)
  const { chart, card } = saved(d)
  // The levels of the trade in focus, as shares of the price pane's height (the focus stands last in the trades' group,
  // after the quiet ones): where they are on the pane they are on both pictures.
  const levels = (svg: string) => {
    const focus = /<g clip-path="url\(#pp\)" pointer-events="none"><g opacity="\.5">[\s\S]*?<\/g>([\s\S]*?)<\/g>/.exec(svg)?.[1] ?? ''
    const [, top, high] = /<clipPath id="pp"><rect[^>]* y="([\d.]+)"[^>]* height="([\d.]+)"/.exec(svg) ?? []
    return [...focus.matchAll(/<line x1="[\d.-]+" x2="[\d.-]+" y1="([\d.-]+)" y2="\1" stroke="#[0-9a-f]{6}" stroke-width="1.5"\/>/g)].map(m => (Number(m[1]) - Number(top)) / Number(high))
  }
  const there = levels(shown)
  expect(there).toHaveLength(2)
  for (const y of there) expect(y > 0 && y < 1).toBe(true)
  for (const svg of [chart, card]) {
    expect(wordsOf(svg)).toContain('Trade 3')
    levels(svg).forEach((y, i) => expect(Math.abs(y - (there[i] as number))).toBeLessThan(0.04))
    expect(levels(svg)).toHaveLength(2)
  }
  expect(Math.abs(hits(chart) - hits(shown))).toBeLessThanOrEqual(1)
  await pane.unmount()
})

test('the Workshop card carries the same number as /lab new', LONG, async ($, on) => {
  const d = await desk($, on, { candles: () => rowsOf(noisy(0.004, 3000, H), H) })
  const v = /\b\d+\.\d+\.\d+\b/.exec(await d.cmd('lab', 'new'))?.[0] ?? 'none'
  await d.tool('chart_workshop', { action: 'card', name: 'dips', rule: 'rsi < 45 hold 6', idea: 'a dip comes back', coin: 'BTC', interval: '1h' })
  await d.tool('chart_workshop', { action: 'run', name: 'dips' })
  const card = [...d.files.entries()].filter(([k]) => /dips[\\/].*card\.(svg|md)$/.test(k)).map(([, x]) => String(x))
  expect(card.length).toBeGreaterThan(0)
  for (const c of card) expect(c).toContain(`Lab desk ${v}`)
})
