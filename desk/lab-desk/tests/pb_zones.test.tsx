// Trades on the chart: the stop's and the take profit's area goes to its own line, no level hangs loose beside a short
// trade, and with a test's and the Swarm's trades on one chart each entry shows whose it is.

import { expect, test } from 'claude-code/testing'

import { mountAt, svgOf } from './fixtures-d'
import { H, LONG, desk, noisy, rowsOf, wave } from './fixtures-pb'

type Box = { x: number; y: number; w: number; h: number; fill: string }
const boxes = (s: string): Box[] => [...s.matchAll(/<rect x="([\d.-]+)" y="([\d.-]+)" width="([\d.-]+)" height="([\d.-]+)" fill="(#[0-9a-f]{6})" fill-opacity="[^"]+"\/>/g)].map(m => ({ x: Number(m[1]), y: Number(m[2]), w: Number(m[3]), h: Number(m[4]), fill: m[5] as string }))
const levels = (s: string) => [...s.matchAll(/<line x1="([\d.-]+)" x2="([\d.-]+)" y1="([\d.-]+)" y2="\3" stroke="(#[0-9a-f]{6})" stroke-width="1\.5"\/>/g)].map(m => ({ x1: Number(m[1]), x2: Number(m[2]), y: Number(m[3]), ink: m[4] as string }))
/** What the picked trade draws: the last in the trades' own group, after the quiet ones. */
const focusOf = (svg: string) => /<g clip-path="url\(#pp\)" pointer-events="none"><g opacity="\.5">[\s\S]*?<\/g>([\s\S]*?)<\/g>/.exec(svg)?.[1] ?? ''

test('the picked trade: its red area reaches the stop line and its green one the take profit, wherever they lie', LONG, async ($, on) => {
  const d = await desk($, on, { candles: () => rowsOf(noisy(0.004, 2400), H) })
  await d.cmd('lab-chart', 'btc 1h')
  const pane = await mountAt($, 'desktop', 110, 34)
  await svgOf(pane)
  await d.cmd('lab-test', 'rsi < 45 hold 40 stop 2 take 2')
  let seen = 0
  for (let k = 0; k < 12; k++) {
    await d.tool('chart', { trade: k === 0 ? 'newest' : 'prev' })
    const focus = focusOf(await svgOf(pane))
    for (const l of levels(focus)) {
      const mine = boxes(focus).filter(b => b.fill === l.ink)
      const [top, end] = [Math.min(...mine.map(b => b.y)), Math.max(...mine.map(b => b.y + b.h))]
      expect([k, Math.min(Math.abs(top - l.y), Math.abs(end - l.y)) < 1.2]).toEqual([k, true])
      seen++
    }
  }
  expect(seen).toBeGreaterThan(12)
  await pane.unmount()
})

test('short trades: no take profit or stop line without its area', LONG, async ($, on) => {
  const d = await desk($, on, { candles: () => rowsOf(noisy(0.004, 2400), H) })
  await d.cmd('lab-chart', 'btc 1h')
  const pane = await mountAt($, 'desktop', 110, 34)
  await svgOf(pane)
  await d.cmd('lab-test', 'close > open hold 1 stop 1 take 1')
  await d.tool('chart', { trade: 'newest' })
  const focus = focusOf(await svgOf(pane))
  const mine = levels(focus)
  expect(mine).toHaveLength(2)
  expect(mine[0]?.x2).toBeLessThan((mine[0]?.x1 ?? 0) + 24)
  expect(mine.filter(l => !boxes(focus).some(b => Math.abs(b.x - l.x1) < 0.2 && b.fill === l.ink))).toEqual([])
  await pane.unmount()
})

test('a test and a Swarm on one chart: each entry has the colour of its list; one list alone keeps the plain ring', LONG, async ($, on) => {
  const d = await desk($, on, { candles: () => rowsOf(wave(3000, H), H) })
  await d.cmd('lab-chart', 'btc 1h')
  const pane = await mountAt($, 'desktop', 110, 34)
  await svgOf(pane)
  const rings = async () => new Set([...(await svgOf(pane)).matchAll(/<circle cx="[\d.-]+" cy="[\d.-]+" r="3" fill="#[0-9a-f]+" stroke="(#[0-9a-f]+)"/g)].map(m => m[1]))
  await d.cmd('lab-test', 'rsi > 50 hold 3')
  expect((await rings()).size).toBe(1)
  await d.tool('chart_swarm', { rules: ['rsi > 60 hold 5', 'rsi > 60 hold 6', 'rsi < 40 hold 6 short', 'rsi > 55 hold 9'], coin: 'BTC', interval: '1h' })
  const both = await rings()
  // The two lists' colours, as the legend shows them.
  expect([...both].sort()).toEqual(['#8bc34a', '#e040fb'])
  await pane.unmount()
})
