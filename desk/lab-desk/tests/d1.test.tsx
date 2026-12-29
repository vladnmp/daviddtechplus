// D1 (1.5.6): the unseen part without its 3 best trades, from 30 unseen trades on (as the drop range): a line right
// after the drop range in the reply, a small line under the picture's "Average trade", and its own line after the drop
// range in chart_read. The luck line stays as it was and the only one.

import { expect, mock, test } from 'claude-code/testing'

import type { Trade } from '../hooks/honest'
import { honestTest, parseTest, runningTotal, testText } from '../hooks/honest'
import { parseCandles } from '../hooks/data'
import { dropLine, tradesDrop } from '../hooks/drawdown_mc'
import { bestLine, withoutBest } from '../hooks/livefill'
import { CHART_TOOL_NAME, READ_TOOL_NAME, TEST_TOOL_NAME, parseTestWords, withTestLines } from '../hooks/register'
import { resultPct, testerSvg, textWidth } from '../hooks/tester'
import { NOW, candlesFixture, engine, typed } from './fixtures'
import { BANNED, memStore } from './fixtures-t'

/** The honest test of "close > open" with this hold on 3000 hourly candles. */
function tested(hold: number) {
  const raw = parseCandles(candlesFixture(3000))
  const t = parseTestWords(`close > open hold ${hold}`)
  const s = t ? parseTest(t) : null
  if (!s || 'error' in s) throw new Error('spec')
  return { raw, r: honestTest(s, { enter: 'close > open' }, raw, [], 1, { venue: 'Hyperliquid' }) }
}

/** The 3 best left out by hand: the highest results, the first of equal ones; the rest compounded in order. */
function byHand(ts: readonly Trade[]): { without: number; with: number } {
  const order = ts.map((t, k) => ({ k, ret: t.ret })).sort((a, b) => b.ret - a.ret || a.k - b.k)
  const left = new Set(order.slice(0, 3).map(x => x.k))
  let rest = 1
  let all = 1
  ts.forEach((t, k) => {
    all = runningTotal(all, t.ret)
    if (!left.has(k)) rest = runningTotal(rest, t.ret)
  })
  return { without: rest - 1, with: all - 1 }
}

test('the number: the 3 highest results left out, the rest compounded as the test compounds its own total', () => {
  const { r } = tested(3)
  expect(r.unseen.n).toBeGreaterThanOrEqual(30)
  const best = withoutBest(r.unseen.trades)
  expect(best).toEqual(byHand(r.unseen.trades))
  // "with them" is the unseen part's own total.
  expect(Math.abs((best?.with ?? 0) - r.unseen.total)).toBeLessThan(1e-12)
  expect(best?.without ?? 0).toBeLessThan(best?.with ?? 0)
  expect(bestLine(best as NonNullable<typeof best>)).toMatch(/^Without its 3 best trades: [+-]\d+\.\d% all together \(with them [+-]\d+\.\d%\)\.$/)
  // 29 trades: none.
  expect(withoutBest(r.unseen.trades.slice(-29))).toBe(null)
})

test('the luck line is byte-identical with and without the new lines, and stays the only one', () => {
  const { r } = tested(3)
  const plain = testText(r, 'BTC', '1h', 0)
  const drop = tradesDrop(r.unseen.trades)
  const best = withoutBest(r.unseen.trades)
  const said = withTestLines(plain, { unseen: [drop ? dropLine(drop) : '', best ? bestLine(best) : ''], after: ['Room for costs on top of the fee: 0.172% a side across all 478 trades.', 'Thin market now: a $10,000 order costs about 0.18% a side, 4 times the fee, from the order book now.'] })
  const luck = (t: string) => t.split('\n').filter(x => x.startsWith('Luck check'))
  expect(luck(said)).toEqual(luck(plain))
  expect(luck(said)).toHaveLength(1)
  // Only lines added: taken out again, the words are testText's own, in order.
  const added = said.split('\n').filter(x => !plain.split('\n').includes(x))
  expect(added).toHaveLength(4)
  expect(said.split('\n').filter(x => !added.includes(x))).toEqual(plain.split('\n'))
  const lines = said.split('\n')
  const at = lines.findIndex(x => x.startsWith('Unseen (last 30%'))
  expect(lines[at + 2]).toBe(best ? bestLine(best) : '')
  expect(lines[at + 3]).toMatch(/^Seen \(first 70%\)/)
})

test('the picture: a small line beside the big total it is a part of, inside its box; none under 30 trades', () => {
  const { raw, r } = tested(3)
  const best = withoutBest(r.unseen.trades)
  if (!best) throw new Error('best')
  const svg = testerSvg({ result: r, candles: raw, name: 'BTC', interval: '1h', at: NOW })
  const small = `${resultPct(best.without)} without best 3`
  expect(small).not.toMatch(/-/)
  expect(svg.split(`>${small}<`).length - 1).toBe(1)
  const total = resultPct(r.unseen.total)
  const big = new RegExp(`<text x="([\\d.]+)" y="([\\d.]+)" font-size="36" fill="[^"]+" font-weight="700">${total.replace(/[+.]/g, '\\$&')}</text>`).exec(svg)
  const line = new RegExp(`<text x="([\\d.]+)" y="([\\d.]+)" font-size="12" fill="[^"]+">${small.replace(/[+.]/g, '\\$&')}</text>`).exec(svg)
  const box = /<rect x="24" y="[\d.]+" width="(\d+)" height="96"/.exec(svg)
  expect(line?.[2]).toBe(big?.[2])
  expect(Number(line?.[1])).toBeGreaterThan(Number(big?.[1]) + textWidth(total, 36, true))
  // It ends inside the box.
  expect(Number(line?.[1]) + textWidth(small, 12)).toBeLessThan(24 + Number(box?.[1]))
  expect(Number(big?.[1]) + textWidth('−100.0%', 36, true) + 10 + textWidth('−100.0% without best 3', 12)).toBeLessThan(24 + Number(box?.[1]))
  expect(svg.length).toBeLessThan(110_000)
  expect(svg).not.toMatch(BANNED)
  const few = { ...r, unseen: { ...r.unseen, trades: r.unseen.trades.slice(-29), n: 29 } }
  expect(testerSvg({ result: few, candles: raw, name: 'BTC', interval: '1h', at: NOW })).not.toMatch(/without best/)
})

test('the reply: right after the drop range; chart_read says it on its own line while the trades are on the chart', { timeoutMs: 60_000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(3000) })
  mock.clock(on, { now: NOW })
  const mem = memStore(on)
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const text = String((await $.tool.call({ tool: TEST_TOOL_NAME, enter: 'close > open', hold: 3, interval: '1h' })).result ?? '')
  const lines = text.split('\n')
  const at = lines.findIndex(x => x.startsWith('Unseen (last 30%'))
  expect(lines[at + 1]).toMatch(/^In another order these trades/)
  expect(lines[at + 2]).toMatch(/^Without its 3 best trades: [+-]\d+\.\d% all together \(with them [+-]\d+\.\d%\)\.$/)
  // "with them" is the unseen part's own total, as its line says it.
  const total = /all together ([+-][\d.]+%)/.exec(lines[at] ?? '')?.[1]
  expect(lines[at + 2]).toContain(`(with them ${total})`)
  expect(lines.filter(x => x.startsWith('Without its'))).toHaveLength(1)
  expect(lines.filter(x => x.startsWith('Luck check'))).toHaveLength(1)
  expect(text).not.toMatch(BANNED)
  // The picture carries the small line.
  const svg = [...mem.files.entries()].find(([k]) => k.endsWith('.svg'))?.[1] ?? ''
  expect(svg).toMatch(/>[+−]\d+\.\d+% without best 3</)
  const read = String((await $.tool.call({ tool: READ_TOOL_NAME })).result ?? '')
  const rl = read.split('\n')
  const dr = rl.findIndex(x => x.startsWith('Drop range of the last test on BTC 1h'))
  expect(rl[dr + 1]).toBe(lines[at + 2])
  await $.command.run(typed('lab-chart', 'replay 10'))
  expect(String((await $.tool.call({ tool: READ_TOOL_NAME })).result ?? '')).not.toMatch(/Without its 3 best/)
  await $.command.run(typed('lab-chart', 'replay off'))
  expect(String((await $.tool.call({ tool: READ_TOOL_NAME })).result ?? '')).toMatch(/^Without its 3 best/m)
  await $.tool.call({ tool: CHART_TOOL_NAME, clear_layers: true })
  expect(String((await $.tool.call({ tool: READ_TOOL_NAME })).result ?? '')).not.toMatch(/Without its 3 best/)
})

test('under 30 unseen trades: no line in the reply or chart_read', { timeoutMs: 60_000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(3000) })
  mock.clock(on, { now: NOW })
  memStore(on)
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const text = String((await $.tool.call({ tool: TEST_TOOL_NAME, enter: 'close > open', hold: 200, interval: '1h' })).result ?? '')
  expect(text).toMatch(/^Unseen \(last 30%/m)
  expect(text).not.toMatch(/Without its|In another order/)
  expect(String((await $.tool.call({ tool: READ_TOOL_NAME })).result ?? '')).not.toMatch(/Without its/)
})
