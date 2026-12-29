// 1.6: the name of a trend line never stands on another label ("lows" beside a level, a zone or a trade's result).
import { expect, test } from 'claude-code/testing'
import type { Candle, Mark } from '../types'
import { deskSvg, pastInput } from '../hooks/svg'
import { HOUR, walk } from './fixtures-drag'

const candles: Candle[] = walk(160)
const last = candles.length - 1
const at = (i: number) => candles[i] as Candle
const draw = (marks: Mark[]) => deskSvg({ candles, cursor: 0, fan: null, bare: true, width: 900, priceH: 380, studies: [], marks }, '1h', 'BTC', null)
type Box = { x0: number; x1: number; y0: number; y1: number }
const textBox = (svg: string, words: string): Box => {
  const m = new RegExp(`<text class="b" x="([\\d.-]+)" y="([\\d.-]+)"[^>]*>${words}</text>`).exec(svg)
  if (!m) throw new Error(`"${words}" is not drawn`)
  return { x0: Number(m[1]), x1: Number(m[1]) + words.length * 6, y0: Number(m[2]) - 9, y1: Number(m[2]) + 2 }
}
const touch = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1

test('over a level of the same price, in every place along the chart', () => {
  let near = 0
  for (const second of [30, 60, 90, 120, 140, last - 2]) for (const rise of [-0.01, 0, 0.01]) {
    const [a, b] = [at(second - 20), at(second)]
    const price2 = b.c * (1 + rise)
    const trend: Mark = { coin: 'BTC', kind: 'trend', price: a.c, t: a.t, price2, t2: b.t, label: 'swing lows' }
    for (const off of [-0.004, -0.002, 0, 0.002, 0.004]) {
      const level: Mark = { coin: 'BTC', kind: 'level', price: price2 * (1 + off), label: 'my own level with a long name' }
      for (const marks of [[trend, level], [level, trend]]) {
        const svg = draw(marks)
        const [n, l] = [textBox(svg, 'swing lows'), textBox(svg, 'my own level with a long name')]
        expect([second, rise, off, touch(n, l)]).toEqual([second, rise, off, false])
        near++
      }
    }
  }
  expect(near).toBe(180)
})

test('alone on the chart it stands where it always stood: right of its second point', () => {
  const [a, b] = [at(60), at(90)]
  const svg = draw([{ coin: 'BTC', kind: 'trend', price: a.c, t: a.t, price2: b.c, t2: b.t, label: 'swing lows' }])
  const x2 = Math.max(...[...svg.matchAll(/<circle cx="([\d.]+)"/g)].map(m => Number(m[1])))
  expect(Math.abs(textBox(svg, 'swing lows').x0 - (x2 + 6))).toBeLessThan(0.2)
  expect(HOUR).toBe(3_600_000)
})

test('looking back, a plan made later is not on the chart nor in its words; one made on that stretch is', () => {
  const plan = (i: number): Mark => ({ coin: 'BTC', kind: 'plan', price: at(i).c, stop: at(i).c * 0.98, take: at(i).c * 1.03, t: at(i).t, at: at(i).t + 60_000, label: '' })
  const base = { candles, cursor: 0, fan: null, bare: true, width: 900, priceH: 380, studies: [] }
  const say = (marks: Mark[], back: number) => deskSvg(pastInput({ ...base, marks }, back), '1h', 'BTC', null)
  expect(say([plan(last - 10)], 0)).toContain('Plan, just a drawing')
  expect(say([plan(last - 10)], 60)).toBe(say([], 60))
  expect(say([plan(last - 90)], 60)).toContain('Plan, just a drawing')
  // Made in the hour of the last candle shown: it is on that candle.
  expect(say([plan(last - 60)], 60)).toContain('Plan, just a drawing')
})
