// Review round 3, drawing: narrow lower-pane legends keep their values in view, a warming-up value has a colour, and a
// trend line's name stays inside the plot.

import { expect, test } from 'claude-code/testing'

import { parseCandles } from '../hooks/data'
import { compute, specsOf } from '../hooks/indicators'
import { markFrom } from '../hooks/marks'
import { autoPitch, deskSvg } from '../hooks/svg'
import { candlesFixture } from './fixtures'

const candles = parseCandles(candlesFixture(400))

test('F1: on a 300 px pane the lower-pane legend values stay inside the chart', () => {
  for (const id of ['macd 12 26 9', 'adx 14 14', 'stochrsi 3 3 14 14', 'stoch 14 1 3']) {
    const st = specsOf([id]).map(s => compute(s, candles))
    const svg = deskSvg({ candles, cursor: 0, fan: null, bare: true, fluid: true, live: true, width: 300, priceH: 300, lowerH: 110, pitch: autoPitch(300), studies: st }, '1h', 'BTC', null)
    const def = svg.slice(svg.indexOf('<g class="def">'))
    const m = /<text x="([\d.]+)" y="([\d.]+)">([\s\S]*?)<\/text>/.exec(def)
    expect(m).not.toBeNull()
    const text = (m?.[3] ?? '').replace(/<[^>]*>/g, '')
    const end = Number(m?.[1]) + text.length * 7.4
    expect(end <= 300).toBe(true)
  }
  const sr = specsOf(['stochrsi 3 3 14 14']).map(s => compute(s, candles))
  const narrow = deskSvg({ candles, cursor: 0, fan: null, bare: true, width: 300, priceH: 300, lowerH: 110, pitch: autoPitch(300), studies: sr }, '1h', 'BTC', null)
  expect(narrow).toContain('>Stoch RSI 3 3 14 14</text>')
  const wide = deskSvg({ candles, cursor: 0, fan: null, bare: true, width: 900, priceH: 430, lowerH: 110, pitch: autoPitch(900), studies: sr }, '1h', 'BTC', null)
  expect(wide).toContain('>Mood swings (Stoch RSI 3 3 14 14)</text>')
})

test('F3: a warming-up legend value is drawn in the text colour, not the default black', () => {
  const young = candles.slice(-120)
  const st = specsOf(['sma 200']).map(s => compute(s, young))
  const svg = deskSvg({ candles: young, cursor: 0, fan: null, bare: true, width: 900, priceH: 430, pitch: autoPitch(900), studies: st, theme: 'dark' }, '1h', 'BTC', null)
  const def = svg.slice(svg.indexOf('<g class="def">'))
  expect(def).toContain('…')
  expect(svg).not.toMatch(/<text x="[\d.]+" y="[\d.]+">…<\/text>/)
})

test('F4: a trend line ending on the last candle keeps its name inside the plot', () => {
  const last = candles[candles.length - 1]
  const a = candles[candles.length - 20]
  if (!last || !a) throw new Error('fixture')
  for (const t2 of [last.t, last.t + 6 * 3_600_000]) {
    const m = markFrom('BTC', { kind: 'trend', time: new Date(a.t).toISOString(), price: a.l, time2: new Date(t2).toISOString(), to: last.l, label: 'uptrend' }, candles)
    expect(m).not.toBeNull()
    for (const width of [300, 430, 900]) {
      const svg = deskSvg({ candles, cursor: 0, fan: null, bare: true, width, priceH: 400, pitch: autoPitch(width), studies: [], marks: m ? [m] : [] }, '1h', 'BTC', null)
      const clipRight = Number(/<clipPath id="pp"><rect x="0" y="[\d.]+" width="([\d.]+)"/.exec(svg)?.[1])
      const lab = /<text class="b" x="([\d.-]+)" y="[\d.-]+" fill-opacity=".85">uptrend<\/text>/.exec(svg)
      expect(lab).not.toBeNull()
      const x = Number(lab?.[1])
      expect(x >= 0 && x + 'uptrend'.length * 7.4 <= clipRight).toBe(true)
    }
  }
})
