// The drop range: the unseen trades reshuffled 2,000 times on a fixed seed, the middle 90% of the deepest drop, the
// longest losing run and the profit factor. One line in the test reply after the unseen part, a small line under the
// picture's "Deepest drop", and chart_read while the test's trades are on the chart. Nothing under 30 unseen trades.

import { expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'

import { DROP_DRAWS, DROP_SEED, deepestDrop, dropLine, dropPct, dropRange, dropShort, factorText, losingRun, percentile, profitFactor, tradesDrop } from '../hooks/drawdown_mc'
import { honestTest, parseTest, seededRandom } from '../hooks/honest'
import { parseCandles } from '../hooks/data'
import { CHART_TOOL_NAME, READ_TOOL_NAME, TEST_TOOL_NAME, parseTestWords } from '../hooks/register'
import { testerSvg, textWidth } from '../hooks/tester'
import { NOW, candlesFixture, engine, typed } from './fixtures'

const BANNED = /\b(buy|sell|signals?|targets?|edge|expected move)\b/i

/** 60 trade results from a seeded source: mostly small, a few bigger, a slight lean up. */
function sixty(seed = 7): number[] {
  const rand = seededRandom(seed)
  return Array.from({ length: 60 }, () => (rand() - 0.45) * 0.04)
}

function memFiles(on: On): Map<string, string> {
  const files = new Map<string, string>()
  const store = new Map<string, unknown>()
  on('store.get', (_, e) => ({ value: store.get(e.key) }))
  on('store.set', (_, e) => (store.set(e.key, e.value), { value: undefined }))
  on('store.delete', (_, e) => (store.delete(e.key), { value: undefined }))
  on('store.keys', () => ({ value: [...store.keys()] }))
  on('fs.write', (_, e) => (files.set(e.path, e.text), { value: undefined }))
  return files
}

test('fixed seed: the same trades give the same numbers, 2,000 orders, the middle 90%', () => {
  expect(DROP_DRAWS).toBe(2000)
  expect(DROP_SEED).toBe(1)
  const rets = sixty()
  const d = dropRange(rets)
  if (!d) throw new Error('range')
  expect(dropRange(rets)).toEqual(d)
  expect({ n: d.n, draws: d.draws, real: d.real.toFixed(6), shallow: d.shallow.toFixed(6), deep: d.deep.toFixed(6), run: d.run, factor: d.factor?.toFixed(6) }).toEqual({
    n: 60,
    draws: 2000,
    real: '-0.062220',
    shallow: '0.052866',
    deep: '0.120803',
    run: 6,
    factor: '1.041324',
  })
  expect(dropLine(d)).toBe('In another order these trades could have dropped 5.3% to 12% at the deepest, counted at trade closes. Longest losing run 6 trades; profit factor 1.04.')
  expect(dropShort(d)).toBe('−5.3% to −12% if reshuffled')
  // Another seed reshuffles otherwise; the real order's own numbers stay.
  const other = dropRange(rets, DROP_DRAWS, 2)
  expect(other?.real).toBe(d.real)
  expect(other?.run).toBe(d.run)
  expect(other?.shallow === d.shallow && other?.deep === d.deep).toBe(false)
})

test('a test\'s trades are reshuffled once: the reply, chart_read and the picture share the numbers', () => {
  const trades = sixty().map(ret => ({ ret }))
  const d = tradesDrop(trades)
  expect(d).toEqual(dropRange(sixty()))
  expect(tradesDrop(trades)).toBe(d)
  // Another list of the same trades is worked out again, and a list grown since is too.
  expect(tradesDrop([...trades])).not.toBe(d)
  trades.push({ ret: -0.5 })
  expect(tradesDrop(trades)?.n).toBe(61)
  expect(tradesDrop(trades.slice(0, 29))).toBeNull()
})

test('under 30 trades it says nothing', () => {
  const rets = sixty()
  expect(dropRange(rets.slice(0, 29))).toBeNull()
  expect(dropRange(rets.slice(0, 30))).not.toBeNull()
  expect(dropRange([])).toBeNull()
})

test('the real order is the Lab\'s own deepest drop, and inside the range unless its losses came together', () => {
  // Through the honest test itself: the drop of the real order is the reply's "deepest drop".
  const raw = parseCandles(candlesFixture(3000))
  const t = parseTestWords('close > open hold 3')
  const s = t ? parseTest(t) : null
  if (!s || 'error' in s) throw new Error('spec')
  const r = honestTest(s, { enter: 'close > open' }, raw, [], 1, { venue: 'Hyperliquid' })
  const d = dropRange(r.unseen.trades.map(x => x.ret))
  if (!d) throw new Error('range')
  expect(r.unseen.n).toBeGreaterThanOrEqual(30)
  expect(d.real).toBe(r.unseen.maxDrawdown)
  expect(deepestDrop(r.unseen.trades.map(x => x.ret))).toBe(r.unseen.maxDrawdown)
  // Trades in no particular order: the real drop is one more order, inside the middle 90% here.
  const mixed = dropRange(sixty())
  if (!mixed) throw new Error('range')
  expect(-mixed.real).toBeGreaterThanOrEqual(mixed.shallow)
  expect(-mixed.real).toBeLessThanOrEqual(mixed.deep)
  expect(dropLine(mixed)).not.toMatch(/the real order/)
  // The same trades with every loss first: the real order is about as deep as any order can be, so outside the range,
  // and the line says so (it is not the range that is wrong: few other orders put all the losses together).
  const clustered = [...sixty()].sort((a, b) => a - b)
  const c = dropRange(clustered)
  if (!c) throw new Error('range')
  expect(-c.real).toBeGreaterThan(c.deep)
  expect(dropLine(c)).toMatch(/; the real order dropped more than most\. Longest losing run/)
  // Every loss right after a win, the wins first: gentler than most orders.
  const sorted = [...sixty()].sort((a, b) => b - a)
  const g = dropRange(sorted.flatMap((x, i) => [x, sorted[sorted.length - 1 - i] as number]).slice(0, 60))
  if (!g) throw new Error('range')
  expect(-g.real).toBeLessThan(g.shallow)
  expect(dropLine(g)).toMatch(/; the real order dropped less than most\./)
})

test('fast: 500 trades (twice what a 3-candle rule gives on 5,000 candles) in 2,000 orders under 200 ms, best of three', () => {
  const rand = seededRandom(3)
  const rets = Array.from({ length: 500 }, () => (rand() - 0.48) * 0.03)
  const time = () => {
    const t0 = Date.now()
    expect(dropRange(rets)).not.toBeNull()
    return Date.now() - t0
  }
  expect(Math.min(time(), time(), time())).toBeLessThan(200)
})

test('each order is run as partResult runs it: trades all alike give the real drop in every order, to the last bit', () => {
  for (const r of [-0.013, 0.004]) {
    const d = dropRange(Array.from({ length: 40 }, () => r))
    if (!d) throw new Error('range')
    expect([d.shallow, d.deep]).toEqual([0 - d.real, 0 - d.real])
  }
  // Two kinds of trade, 20 of each: wins first, then every loss in a row, the deepest any order can be (1 - 0.99^20).
  const two = [...Array.from({ length: 20 }, () => 0.02), ...Array.from({ length: 20 }, () => -0.01)]
  const t = dropRange(two)
  if (!t) throw new Error('range')
  expect(Math.abs(t.real - (0.99 ** 20 - 1))).toBeLessThan(1e-12)
  expect(-t.real).toBeGreaterThanOrEqual(t.deep)
  expect(dropLine(t)).toMatch(/; the real order dropped more than most\./)
})

test('the parts: percentile, losing run, profit factor, words at the edges', () => {
  expect(percentile([1, 2, 3, 4, 5], 0.5)).toBe(3)
  expect(percentile([0, 10], 0.05)).toBe(0.5)
  expect(percentile([0, 10], 0.95)).toBe(9.5)
  expect(Number.isNaN(percentile([], 0.5))).toBe(true)
  expect(losingRun([0.01, -0.01, -0.02, 0, 0.03, -0.01])).toBe(3)
  expect(losingRun([0.01, 0.02])).toBe(0)
  expect(Math.abs((profitFactor([0.03, -0.01, 0.01, -0.01]) ?? 0) - 2)).toBeLessThan(1e-12)
  expect(profitFactor([0.01, 0.02])).toBeNull()
  expect(profitFactor([-0.01, -0.02])).toBe(0)
  expect(factorText(1.3)).toBe('1.3')
  expect(factorText(1.2749)).toBe('1.27')
  expect(factorText(250)).toBe('over 100')
  expect([dropPct(-0.084), dropPct(0.19), dropPct(0.0996), dropPct(0.006), dropPct(0)]).toEqual(['8.4%', '19%', '10%', '0.6%', '0%'])
  // No losing trade: no drop in any order, said once, no profit factor.
  const wins = Array.from({ length: 40 }, (_, i) => 0.001 + i * 0.0001)
  const w = dropRange(wins)
  if (!w) throw new Error('range')
  expect({ shallow: w.shallow, deep: w.deep, real: w.real, run: w.run, factor: w.factor }).toEqual({ shallow: 0, deep: 0, real: 0, run: 0, factor: null })
  expect(dropLine(w)).toBe('None of these trades lost money, so no order of them has a drop.')
  expect(dropShort(w)).toBe('none if reshuffled')
  // One trade that loses everything: every order ends at nothing, the drop is all of it.
  const ruin = dropRange([...Array.from({ length: 34 }, () => 0.01), -1.2])
  if (!ruin) throw new Error('range')
  expect([ruin.shallow, ruin.deep, ruin.real]).toEqual([1, 1, -1])
  expect(dropLine(ruin)).toBe('In another order these trades could have dropped about 100% at the deepest, counted at trade closes. Longest losing run 1 trade; profit factor 0.28.')
  expect(dropShort(ruin)).toBe('about −100% if reshuffled')
  // No winning trade: a profit factor of 0, said as such.
  const losses = dropRange(Array.from({ length: 30 }, (_, i) => -0.001 - i * 0.0001))
  expect(losses ? dropLine(losses) : '').toMatch(/profit factor 0\.$/)
  for (const x of [w, ruin, losses]) if (x) expect(`${dropLine(x)} ${dropShort(x)}`).not.toMatch(BANNED)
})

test('the picture: a small line under "Deepest drop", only from 30 trades, inside its column', () => {
  const raw = parseCandles(candlesFixture(3000))
  const t = parseTestWords('close > open hold 3')
  const s = t ? parseTest(t) : null
  if (!s || 'error' in s) throw new Error('spec')
  const r = honestTest(s, { enter: 'close > open' }, raw, [], 1, { venue: 'Hyperliquid' })
  const d = dropRange(r.unseen.trades.map(x => x.ret))
  if (!d) throw new Error('range')
  const svg = testerSvg({ result: r, candles: raw, name: 'BTC', interval: '1h', at: NOW })
  const small = dropShort(d)
  expect(svg).toContain(`>${small}<`)
  expect(svg.split(`>${small}<`).length - 1).toBe(1)
  // Under the deepest drop's own value, in its column, the same x.
  const label = /<text x="([\d.]+)" y="([\d.]+)" font-size="12" fill="[^"]+">Deepest drop<\/text>/.exec(svg)
  const line = new RegExp(`<text x="([\\d.]+)" y="([\\d.]+)" font-size="12" fill="[^"]+">${small}</text>`).exec(svg)
  expect(label?.[1]).toBe(line?.[1])
  expect(Number(line?.[2])).toBe(Number(label?.[2]) + 48)
  // It ends inside its column, where the brand line below ends (720 - 24), the widest words too.
  expect(Number(line?.[1]) + textWidth(small, 12)).toBeLessThanOrEqual(720 - 24)
  expect(Number(line?.[1]) + textWidth('−9.9% to −100% if reshuffled', 12)).toBeLessThanOrEqual(720 - 24)
  // The picture keeps its width and its two grey lines, now 16 px lower.
  expect(svg).toMatch(/^<svg [^>]*width="720" height="\d+" style="max-width:100%;height:auto"/)
  expect(svg).not.toMatch(BANNED)
  // Under 30 unseen trades: no line.
  const few = { ...r, unseen: { ...r.unseen, trades: r.unseen.trades.slice(-29), n: 29 } }
  expect(testerSvg({ result: few, candles: raw, name: 'BTC', interval: '1h', at: NOW })).not.toMatch(/if reshuffled</)
})

test('the reply: one line right after the unseen part; chart_read says the same numbers while the trades are on the chart, not in replay', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(3000) })
  mock.clock(on, { now: NOW })
  memFiles(on)
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const text = String((await $.tool.call({ tool: TEST_TOOL_NAME, enter: 'close > open', hold: 3, interval: '1h' })).result ?? '')
  const lines = text.split('\n')
  const at = lines.findIndex(x => x.startsWith('Unseen (last 30%'))
  expect(at).toBeGreaterThan(0)
  expect(lines[at + 1]).toMatch(/^In another order these trades could have dropped [\d.]+% to [\d.]+% at the deepest(; the real order dropped (more|less) than most)?\. Longest losing run \d+ trades?; profit factor [\d.]+\.$/)
  // How drops are counted is said once, on the unseen part's own line.
  expect(lines.filter(x => x.includes('counted at trade closes')).map(x => x.slice(0, 16))).toEqual(['Unseen (last 30%'])
  expect(lines.filter(x => /In another order/.test(x))).toHaveLength(1)
  expect(lines[at + 3]).toMatch(/^Seen \(first 70%\)/)
  // Never a second luck line, never a chance of profit.
  expect(lines.filter(x => /^Luck check/.test(x))).toHaveLength(1)
  expect(lines[at + 1]).not.toMatch(/chance|luck|likely/i)
  expect(text).not.toMatch(BANNED)
  expect(lines.filter(x => x.startsWith('Next: '))).toHaveLength(1)
  // chart_read: the same line, named as the last test's.
  const read = String((await $.tool.call({ tool: READ_TOOL_NAME })).result ?? '')
  const said = (/^Drop range of the last test on BTC 1h \(its (\d+) unseen trades reshuffled 2,000 times, the middle 90%\): (.*)$/m.exec(read) ?? []).slice(1)
  // Alone here, it says itself how drops are counted.
  expect(said[1]).toContain('at the deepest, counted at trade closes')
  expect(said[1]?.replace(', counted at trade closes', '')).toBe(lines[at + 1])
  expect(Number(said[0])).toBeGreaterThanOrEqual(30)
  expect(read).not.toMatch(BANNED)
  // Bar replay: its trades run past the point, so not a word.
  await $.command.run(typed('lab-chart', 'replay 10'))
  expect(String((await $.tool.call({ tool: READ_TOOL_NAME })).result ?? '')).not.toMatch(/Drop range|In another order/)
  await $.command.run(typed('lab-chart', 'replay off'))
  expect(String((await $.tool.call({ tool: READ_TOOL_NAME })).result ?? '')).toMatch(/^Drop range of the last test on BTC 1h/m)
  // The trades taken off the chart: the line goes with them.
  await $.tool.call({ tool: CHART_TOOL_NAME, clear_layers: true })
  expect(String((await $.tool.call({ tool: READ_TOOL_NAME })).result ?? '')).not.toMatch(/Drop range/)
})

test('under 30 unseen trades: no line in the reply, the picture or chart_read', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(3000) })
  mock.clock(on, { now: NOW })
  const files = memFiles(on)
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  // A rule that holds each trade 200 candles: a few unseen trades, under 30.
  const text = String((await $.tool.call({ tool: TEST_TOOL_NAME, enter: 'close > open', hold: 200, interval: '1h' })).result ?? '')
  expect(text).toMatch(/too few to judge/)
  expect(text).not.toMatch(/In another order/)
  expect([...files.entries()].filter(([k]) => k.endsWith('.svg')).map(([, v]) => v).join('')).not.toMatch(/if reshuffled/)
  expect(String((await $.tool.call({ tool: READ_TOOL_NAME })).result ?? '')).not.toMatch(/Drop range/)
})
