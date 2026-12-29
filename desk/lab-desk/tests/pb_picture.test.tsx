// The test's picture says what the reply says: no numbers of a part with under 10 trades, and every number under the
// name of what it is.

import { expect, test } from 'claude-code/testing'

import { honestTest, parseTest, testText } from '../hooks/honest'
import type { TestResult, TestSpec } from '../hooks/honest'
import { resultPct, testerSvg } from '../hooks/tester'
import { H, LONG, desk, noisy, rowsOf } from './fixtures-pb'
import { NOW } from './fixtures'

const cs = noisy(0.004, 3000)
const run = (words: Record<string, unknown>): TestResult => {
  const spec = parseTest(words as never)
  if ('error' in spec) throw new Error(spec.error)
  return honestTest(spec as TestSpec, { enter: String(words.enter) }, cs, [], 1, { venue: 'Hyperliquid' })
}
const draw = (r: TestResult) => testerSvg({ result: r, candles: cs, name: 'BTC', interval: '1h', at: NOW })
type Word = { x: number; y: number; size: number; s: string }
const words = (svg: string): Word[] => [...svg.matchAll(/<text x="([\d.]+)" y="([\d.]+)" font-size="(\d+)"[^>]*>([^<]*)</g)].map(m => ({ x: Number(m[1]), y: Number(m[2]), size: Number(m[3]), s: m[4] as string }))
/** Every signed % on the picture outside the trades up close, holding's own left out. */
const numbers = (svg: string, r: TestResult) => {
  const all = words(svg)
  const from = all.find(w => /^The last .*up close/.test(w.s))?.y ?? Infinity
  const to = all.find(w => w.s === 'Trades')?.y ?? Infinity
  return all.filter(w => (w.y < from || w.y >= to - 1) && /[+−]?\d+(?:\.\d+)?%/.test(w.s) && !/^The earlier 70%.*(?:no trades|no numbers)\.$/.test(w.s) && !/^(?:0|[+−][\d.]+)%$/.test(w.s) || (w.size >= 22 && /%| of /.test(w.s) && (w.y < from || w.y >= to - 1))).map(w => w.s)
    .filter(s => !/Fees|24h|Enter when|Holding|Short [+−]/.test(s) && s !== resultPct(r.unseen.hold))
}

test('under 10 trades on the part it never saw: how many, and none of the numbers the reply holds back', () => {
  // RSI under a low bar: a handful of trades.
  let r: TestResult | null = null
  for (const bar of [20, 18, 16, 15, 14, 13, 12, 10]) {
    const x = run({ enter: `rsi < ${bar}`, hold: 10 })
    if (x.unseen.n > 0 && x.unseen.n < 10) { r = x; break }
  }
  if (!r) throw new Error('no such rule on these candles')
  expect(testText(r, 'BTC', '1h', 0)).toMatch(/^Unseen .*: \d+ trades?.*: under 10, no numbers/m)
  const svg = draw(r)
  const seen = numbers(svg, r)
  if (r.seen.n < 10) expect(seen).toEqual([])
  for (const v of [r.unseen.total, r.unseen.avg, r.unseen.maxDrawdown]) for (const round of [false, true]) expect(words(svg).filter(w => w.size !== 22 || !/^(?:Won|Lost|Flat)/.test(w.s)).map(w => w.s.replace(/^Rule /, ''))).not.toContain(resultPct(v, round))
  expect(svg).not.toMatch(/>\d+ of \d+</)
  expect(words(svg).filter(w => w.size === 36).map(w => w.s)[0]).toBe(`${r.unseen.n} trade${r.unseen.n === 1 ? '' : 's'}`)
  // The seen part goes by its own count.
  const few = draw({ ...r, seen: { ...r.seen, n: 9, trades: r.seen.trades.slice(0, 9) } })
  expect(few).toMatch(/The earlier 70%, seen while making the rule: 9 trades, under 10/)
  expect(few).not.toMatch(/% won\./)
})

test('no trades: no average of nothing', () => {
  const r = run({ enter: 'close > 1000000', hold: 5 })
  expect(r.unseen.n).toBe(0)
  expect(words(draw(r)).map(w => w.s)).not.toContain('0.0%')
})

test('30 trades and more: what stands in the column of the average trade is the average, and the total without the best 3 is beside the total', () => {
  const r = run({ enter: 'rsi < 45', hold: 6 })
  expect(r.unseen.n).toBeGreaterThan(29)
  const all = words(draw(r))
  const label = all.find(w => w.s === 'Average trade') as Word
  const under = all.filter(w => w.x === label.x && w.y > label.y && w.y < label.y + 62).map(w => w.s)
  expect(under).toEqual([resultPct(r.unseen.avg)])
  const without = all.find(w => /without best 3$/.test(w.s)) as Word
  const total = all.find(w => w.size === 36) as Word
  expect(total.s).toBe(resultPct(r.unseen.total))
  expect(without.y).toBe(total.y)
  expect(all.find(w => w.s === 'Trades won')).toBeDefined()
})

test('/lab-test saves the same picture: the reply and the file agree on having no numbers', LONG, async ($, on) => {
  const d = await desk($, on, { candles: () => rowsOf(cs, H) })
  await d.cmd('lab-chart', 'btc 1h')
  let n = 0
  for (const bar of [20, 18, 16, 15, 14, 13, 12]) {
    for (const k of [...d.files.keys()]) if (/_test_.*\.svg$/.test(k)) d.files.delete(k)
    n = Number(/^Unseen .*?: (\d+) trades?.*under 10, no numbers/m.exec(await d.cmd('lab-test', `rsi < ${bar} hold 10`))?.[1] ?? 0)
    if (n > 0) break
  }
  expect(n).toBeGreaterThan(0)
  const svg = [...d.files].find(([k]) => /_test_.*\.svg$/.test(k))?.[1] ?? ''
  expect(words(svg).filter(w => w.size === 36).map(w => w.s)[0]).toBe(`${n} trade${n === 1 ? '' : 's'}`)
})
