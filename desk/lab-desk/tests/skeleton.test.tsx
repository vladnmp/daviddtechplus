// 1.5.5 stream B2: while the candles load, and when they could not be read, the chart keeps its frame: the panel, its
// grid and scale edge, as tall as the chart it stands for, with the words in the middle of the price pane.

import { expect, test } from 'claude-code/testing'
import { compute, specsOf } from '../hooks/indicators'
import { deskSvg, skeletonSvg, svgHeight } from '../hooks/svg'
import { bars, inputOf } from './fixtures-b2'

const boxOf = (svg: string) => /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg)?.slice(1).map(Number)
const textsOf = (svg: string) => [...svg.matchAll(/<text x="([\d.]+)" y="([\d.]+)"[^>]*>([^<]*)<\/text>/g)].map(m => ({ x: Number(m[1]), y: Number(m[2]), text: m[3] ?? '', svg: m[0] }))

test('loading and error frames keep the chart\'s height and width, with and without lower panes, on both themes', { timeoutMs: 30_000 }, () => {
  const h1 = bars('1h')
  for (const width of [400, 720, 1100, 1400])
    for (const ids of [[], ['rsi 14'], ['rsi 14', 'macd 12 26 9']])
      for (const theme of ['dark', 'light'] as const) {
        const studies = specsOf(ids).map(s => compute(s, h1))
        const lower = studies.filter(s => s.pane !== 'price').length
        const chart = deskSvg(inputOf(h1, [], { width, theme, studies }), '1h', 'BTC', null)
        for (const isError of [false, true]) {
          const frame = skeletonSvg({ words: isError ? 'Hyperliquid did not answer in time. Press Try again, or wait a minute.' : 'Loading candles…', isError, theme, width, lower, fluid: true })
          expect(boxOf(frame)).toEqual(boxOf(chart))
          // It fills its frame as the chart does, and draws nothing that moves or hovers.
          expect(frame).toContain('width="100%" height="100%" preserveAspectRatio="none"')
          expect(frame).not.toMatch(/<style|class="c"|<script|animation/)
          expect(frame.length).toBeLessThan(2_000)
        }
      }
  // Its own sizes too: a taller price pane and lower panes, as the pane asks.
  expect(boxOf(skeletonSvg({ words: 'Loading candles…', width: 900, priceH: 420, lowerH: 120, lower: 2 }))).toEqual([900, svgHeight(2, 420, 120)])
})

test('the words sit in the middle of the price pane, wrapped to the plot; a trouble in the bright ink, its first line bold', () => {
  for (const theme of ['dark', 'light'] as const) {
    const wait = skeletonSvg({ words: 'Loading candles…', theme, width: 720, fluid: true })
    const [w] = textsOf(wait)
    expect(w?.text).toBe('Loading candles…')
    expect(wait).not.toContain('font-weight="600"')
    const trouble = skeletonSvg({ words: 'Hyperliquid did not answer in time. Press Try again, or wait a minute.', isError: true, theme, width: 400, fluid: true })
    const lines = textsOf(trouble)
    expect(lines.length).toBe(2)
    expect(lines.map(l => l.text).join(' ')).toBe('Hyperliquid did not answer in time. Press Try again, or wait a minute.')
    expect(lines[0]?.svg).toContain('font-weight="600"')
    expect(lines[1]?.svg).not.toContain('font-weight="600"')
    // Brighter than the wait's words, both centred on the same middle, 20 px apart.
    const ink = (s: string) => /fill="(#[0-9a-f]+)"/.exec(s)?.[1]
    expect(ink(lines[0]?.svg ?? '')).not.toBe(ink(w?.svg ?? ''))
    expect(lines[0]?.x).toBe(lines[1]?.x)
    expect((lines[1]?.y ?? 0) - (lines[0]?.y ?? 0)).toBe(20)
  }
})

test('a trouble bolds its first sentence only, also where a narrow frame wraps inside the second one (checkpoint 2a, fix 2)', () => {
  const words = 'Hyperliquid is busy. The chart tries again in 60 s.'
  const narrow = skeletonSvg({ words, isError: true, width: 320, fluid: true })
  const lines = [...narrow.matchAll(/<text [^>]*>(.*?)<\/text>/g)].map(m => ({ open: m[0].slice(0, m[0].indexOf('>') + 1), body: m[1] ?? '' }))
  expect(lines.map(l => l.body.replace(/<[^>]+>/g, '')).join(' ')).toBe(words)
  // The first line holds the sentence and the next one's first word: the sentence alone is bold.
  expect(lines[0]?.body).toBe('<tspan font-weight="600">Hyperliquid is busy.</tspan> The')
  expect(lines[0]?.open).not.toContain('font-weight')
  expect(lines.slice(1).some(l => /font-weight/.test(l.open + l.body))).toBe(false)
  // A first sentence longer than a line is bold on each of its lines, and stops where it ends.
  const long = skeletonSvg({ words: 'Hyperliquid did not answer in time. Press Try again, or wait a minute.', isError: true, width: 320, fluid: true })
  const bolds = [...long.matchAll(/<text [^>]*>(.*?)<\/text>/g)].map(m => (/^<text [^>]*font-weight="600"/.test(m[0]) ? (m[1] ?? '') : (/<tspan font-weight="600">([^<]*)<\/tspan>/.exec(m[1] ?? '')?.[1] ?? '')))
  expect(bolds.filter(Boolean).join(' ')).toBe('Hyperliquid did not answer in time.')
  // One line wide enough for both sentences: the first is bold, the second plain.
  expect(skeletonSvg({ words, isError: true, width: 1400, fluid: true })).toContain('<tspan font-weight="600">Hyperliquid is busy.</tspan> The chart tries again in 60 s.</text>')
  // Loading words are never bold.
  expect(skeletonSvg({ words: 'Loading candles…', width: 320, fluid: true })).not.toContain('font-weight')
})
