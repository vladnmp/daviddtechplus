// Bar replay keeps its promise: nothing after the replay point, and not the live price, shows on any surface,
// in any command's answer or in Claude's tools. The hidden candles carry sentinel prices (54,3xx) to look for.

import { expect, mock, test } from 'claude-code/testing'

import type { On } from 'claude-code'

import { CHART_TOOL_NAME, HISTORY_TOOL_NAME, READ_TOOL_NAME, TEST_TOOL_NAME } from '../hooks/register'
import { BAND, NOW, PANE, candlesFixture, engine, typed } from './fixtures'

function memStore(on: On): Map<string, unknown> {
  const m = new Map<string, unknown>()
  on('store.get', (_, e) => ({ value: m.get(e.key) }))
  on('store.set', (_, e) => {
    m.set(e.key, e.value)
    return { value: undefined }
  })
  on('store.delete', (_, e) => {
    m.delete(e.key)
    return { value: undefined }
  })
  on('store.keys', () => ({ value: [...m.keys()] }))
  return m
}

type Node = { text?: unknown; props?: Record<string, unknown>; children?: unknown[] }
/** Every word and string prop under a drawn tree: texts, labels, SVG sources. */
function wordsOf(node: unknown): string {
  if (typeof node === 'string') return node
  if (!node || typeof node !== 'object') return ''
  const n = node as Node
  const own = typeof n.text === 'string' ? n.text : ''
  const props = Object.entries(n.props ?? {})
    .filter(([k, v]) => typeof v === 'string' && k !== 'key')
    .map(([, v]) => v as string)
    .join(' ')
  const kids = (n.children ?? []).map(wordsOf).join(' ')
  return `${own} ${props} ${kids}`
}

const HIDDEN = /54,3\d\d|97,123/

test('nothing after the replay point, nor the live price, shows anywhere', { timeoutMs: 20000 }, async ($, on) => {
  const rows = candlesFixture()
  rows.slice(-10).forEach((r, i) => {
    const p = (54_310 + i).toFixed(1)
    Object.assign(r, { o: p, h: p, l: p, c: p })
  })
  const w = engine(on, { candles: () => rows })
  mock.clock(on, { now: NOW })
  memStore(on)
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run(typed('lab-watch', ''))
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  await $.command.run(typed('lab-ind', 'ema 20, rsi'))
  // A note on a candle that replay will hide.
  await $.tool.call({ tool: CHART_TOOL_NAME, marks: [{ time: new Date(NOW - 3 * 3_600_000).toISOString(), label: 'peekaboo' }] })
  const sawStatus = w.statuses.length
  expect((await $.command.run(typed('lab-chart', 'replay 10'))).text).toMatch(/10 later candles hidden/)

  const said: string[] = []
  for (const [cmd, args] of [
    ['lab-ind', ''],
    ['lab-ind', 'macd'],
    ['lab-ind', 'save practice'],
    ['lab-ind', 'load practice'],
    ['lab-ind', 'export pine'],
    ['lab-mark', ''],
    ['lab-mark', 'fib'],
    ['lab-mark', 'trend lows'],
    ['lab-alert', ''],
    ['lab-after', 'rsi < 50'],
    ['lab-like', ''],
    ['lab-test', 'rsi < 50 exit rsi > 55'],
    ['lab', ''],
  ] as const) said.push(`${cmd} ${args}: ${(await $.command.run(typed(cmd, args))).text ?? ''}`)
  for (const input of [{ add: ['atr'] }, { marks: [{ price: 90_000, label: 'floor' }] }, {}]) {
    const r = await $.tool.call({ tool: CHART_TOOL_NAME, ...input })
    said.push(String(r.result ?? r.deny))
  }
  for (const input of [{ candles: 300 }, { export: 'pine' }, { export: 'python' }]) {
    const r = await $.tool.call({ tool: READ_TOOL_NAME, ...input })
    said.push(String(r.result ?? r.deny))
  }
  for (const input of [{ mode: 'after', when: 'close > 0' }, { mode: 'like', window: 10, ahead: 3 }]) {
    const r = await $.tool.call({ tool: HISTORY_TOOL_NAME, ...input })
    said.push(String(r.result ?? r.deny))
  }
  {
    const r = await $.tool.call({ tool: TEST_TOOL_NAME, enter: 'close > 0', hold: 1 })
    said.push(String(r.result ?? r.deny))
  }
  // After the history tools pinned their layers, the chart and its CSV still end at the replay point.
  {
    const r = await $.tool.call({ tool: READ_TOOL_NAME, candles: 300 })
    said.push(String(r.result ?? r.deny))
  }
  said.push(...w.statuses.slice(sawStatus).map(s => s ?? ''))
  for (const surface of ['terminal', 'desktop'] as const) {
    for (const placement of ['dock', 'widget'] as const) {
      const pane = await $.ui.mount({ ...PANE, surface, props: { ...PANE.props, placement } })
      said.push(...(await pane.findAll({ type: 'Text' })).map(wordsOf))
      said.push(...(await pane.findAll({ type: 'Button' })).map(wordsOf))
      said.push(...(await pane.findAll({ type: 'Svg' })).map(wordsOf))
      await pane.unmount()
    }
  }
  const band = await $.ui.mount({ ...BAND, surface: 'terminal' })
  const bandWords = [...(await band.findAll({ type: 'Text' })), ...(await band.findAll({ type: 'Button' }))].map(wordsOf).join(' ')
  said.push(bandWords)
  await band.unmount()

  const leaks = said.filter(s => HIDDEN.test(s)).map(s => s.slice(Math.max(0, s.search(HIDDEN) - 80), s.search(HIDDEN) + 40))
  expect(leaks).toEqual([])
  // The note on a hidden candle stays hidden too, and the band still shows the other coins.
  expect(said.join('\n')).not.toMatch(/peekaboo/)
  expect(bandWords).toMatch(/ETH/)

  // Switching coin ends the replay and says so.
  expect((await $.command.run(typed('lab-chart', 'ETH'))).text).toMatch(/Practice \(Replay\) ended with the switch\./)
  expect(String((await $.tool.call({ tool: READ_TOOL_NAME })).result ?? '')).not.toMatch(/Bar replay is on|Practice \(Replay\) is on/)
})

test('a candle still forming when history was read never joins later as closed, with its half-made values', { timeoutMs: 20000 }, async ($, on) => {
  // The last candle opens at NOW and closes 10 s after the first ask.
  engine(on, { candles: () => candlesFixture(300, NOW + 3_600_000) })
  const clock = mock.clock(on, { now: NOW + 3_600_000 - 10_000 })
  memStore(on)
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const ask = async () => String((await $.tool.call({ tool: HISTORY_TOOL_NAME, mode: 'after', when: 'close > 0', coin: 'BTC', interval: '1h', mark: false })).result ?? '')
  const first = await ask()
  expect(first).toMatch(/ to 2026-11-16 11:00 UTC/)
  // 20 s later, inside the cache's half minute: the candle that closed meanwhile is not taken from the old read.
  await clock.advance(20_000)
  const second = await ask()
  expect(second).toMatch(/ to 2026-11-16 11:00 UTC/)
})

test('earlier tries on DVOL that cannot be read just now are named, not dropped from the luck check in silence', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(400) })
  mock.clock(on, { now: NOW })
  // A try made while DVOL was there (one asked while it is not is held and counts as none).
  memStore(on).set('ledger', { 'BTC 1h': [{ w: 'dvol > 70 hold 5 fee 0.045', u: 1 }] })
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const r = String((await $.tool.call({ tool: TEST_TOOL_NAME, enter: 'close > 0', hold: 1, coin: 'BTC', interval: '1h', mark: false })).result ?? '')
  expect(r).toMatch(/1 earlier try on BTC 1h read DVOL, which could not be read just now, so the luck check leaves it out and is a little kinder than it should be\./)
  expect(r).not.toMatch(/\b(buy|sell|signals?|targets?|edge)\b/i)
})

// ---- 1.5.4: results on another timeframe, cases, and layers kept by 1.5.3 ---------------------------------------------

import type { Candle as TfCandle, Layer as TfLayer } from '../types'
import { addLayers as tfAddLayers, layerMarks as tfLayerMarks, quietLegacy } from '../hooks/layers'
import { deskSvg } from '../hooks/svg'
import { TF, timeframes, tradeItems } from './fixtures'

const EXIT_DOTS = /<circle cx="([\d.-]+)" cy="[\d.-]+" r="3" fill="#[0-9a-f]{6}"\/>/g
/** Whether a trade's exit dot sits on one of the last four candles drawn (their x from the two wick paths). */
function exitAtEnd(svg: string): boolean {
  const m = /<path d="([^"]*)" stroke="#[0-9a-f]{6}" fill="none"\/><path d="([^"]*)" stroke="#[0-9a-f]{6}" fill="none"\/>/i.exec(svg)
  const xs = [...`${m?.[1] ?? ''}${m?.[2] ?? ''}`.matchAll(/M([\d.-]+) [\d.-]+V/g)].map(x => Number(x[1])).sort((a, b) => a - b)
  const from = xs[xs.length - 4] ?? Infinity
  return xs.length > 4 && [...svg.matchAll(EXIT_DOTS)].some(d => Number(d[1]) > from - 0.11)
}

test('1h result hidden on 15m practice: a trade shows its exit only once the quarter that closes its exit hour is on the chart', { timeoutMs: 20000 }, async ($, on) => {
  // One market on both intervals; even hours climb, so "close > open, hold 1" enters at each even hour's close and
  // exits at the next hour's close. The trade here exits with the 09:00 hour, at 10:00.
  const { m15, h1 } = timeframes(600)
  const rowsOf = (cs: readonly TfCandle[], iv: string, ms: number) => cs.map(c => ({ t: c.t, T: c.t + ms - 1, s: 'BTC', i: iv, o: c.o.toFixed(2), c: c.c.toFixed(2), h: c.h.toFixed(2), l: c.l.toFixed(2), v: c.v.toFixed(5), n: 100 }))
  const rows: Record<string, Record<string, unknown>[]> = { '15m': rowsOf(m15, '15m', TF.m15), '1h': rowsOf(h1, '1h', TF.h1) }
  let asked = '1h'
  engine(on, { candleStatus: (_coin, iv) => void (asked = iv), candles: () => rows[asked] ?? rows['1h'] ?? [] })
  mock.clock(on, { now: NOW })
  memStore(on)
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  expect(String((await $.tool.call({ tool: TEST_TOOL_NAME, enter: 'close > open', hold: 1 })).result)).toMatch(/on the chart/i)
  await $.command.run(typed('lab-chart', 'BTC 15m'))
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const source = async () => String((await pane.find({ type: 'Svg' }))?.props?.source ?? '')
  // Live, the newest trade's exit (the 11:45 quarter closes its hour) is on the last candle.
  expect(exitAtEnd(await source())).toBe(true)
  // Practice from the 09:15 candle (10 later candles hidden): 15 minutes into the exit hour. The trade before it
  // exited with the 07:45 quarter, so no exit belongs on the last four candles; 1.5.3 drew this one on 09:00.
  expect((await $.command.run(typed('lab-chart', 'replay 10'))).text).toMatch(/10 later candles hidden/)
  expect([...(await source()).matchAll(EXIT_DOTS)].length).toBeGreaterThan(0)
  expect(exitAtEnd(await source())).toBe(false)
  // 09:30: still inside the hour.
  await $.tool.call({ tool: CHART_TOOL_NAME, replay: 'next' })
  expect(exitAtEnd(await source())).toBe(false)
  // 09:45, the quarter that closes the hour: the trade's exit is on the chart, on that candle.
  await $.tool.call({ tool: CHART_TOOL_NAME, replay: 'next' })
  expect(exitAtEnd(await source())).toBe(true)
  await pane.unmount()
})

test('case labels hidden in practice: a case whose candles ahead are not all on the chart is a plain dot with no words', () => {
  const { h1 } = timeframes(96)
  const k = (i: number) => h1[i] as TfCandle
  // As /lab-after pins them: an arrow up or down with the move 10 candles on, known when that candle has closed.
  const pins = [
    { time: k(30).t, dir: 'up', label: '+1.2%', until: k(40).t, isResult: true },
    { time: k(50).t, dir: 'down', label: '-0.8%', until: k(60).t, isResult: true },
  ]
  const { next } = tfAddLayers([], 'BTC', { name: 'cases', step: TF.h1, anchor: 'close', pins }, h1, NOW)
  // Practice at candle 55: the first case's 10 candles are on the chart, the second's are not.
  const shown = h1.slice(0, 56)
  const marks = tfLayerMarks(next, 'BTC', shown).filter(m => m.kind === 'pin')
  expect(marks.map(m => [m.dir, m.label])).toEqual([['up', '+1.2%'], ['dot', '']])
  // The dot sits at its candle's close, not over its high where a down arrow would.
  expect(marks[1]?.price).toBe(k(50).c)
  // Once candle 60 is on the chart it says its result.
  expect(tfLayerMarks(next, 'BTC', h1.slice(0, 61)).filter(m => m.kind === 'pin').map(m => [m.dir, m.label])).toEqual([['up', '+1.2%'], ['down', '-0.8%']])
  // A trade's arrow is its side, not its result: it stays an arrow while its label waits.
  const trade = tfAddLayers([], 'BTC', { name: 'test', step: TF.h1, anchor: 'close', ...tradeItems(h1, [[50, 60]]) }, h1, NOW).next
  expect(tfLayerMarks(trade, 'BTC', shown).filter(m => m.kind === 'pin').map(m => [m.dir, m.label])).toEqual([['up', '']])
})

test('quietLegacy hides results of an unknown-step layer: in practice a layer kept by 1.5.3 says no result on any timeframe', () => {
  const { m15, h1 } = timeframes(96)
  const k = (i: number) => h1[i] as TfCandle
  // A 1h test as 1.5.3 kept it, every trade closed by the rule: nothing tells the interval it was made on.
  const old = tfAddLayers([], 'BTC', { name: 'test', ...tradeItems(h1, [[30, 34], [40, 44]], undefined, () => 'closed by the rule') }, h1, NOW).next
  // Practice on 15m, 15 minutes into the second trade's exit hour. As 1.5.3 read it, the exit candle "is on the chart".
  const shown = m15.filter(c => c.t <= k(44).t)
  const leaky = tfLayerMarks(old, 'BTC', shown)
  expect(leaky.filter(m => m.kind === 'pin').map(m => m.label)).toEqual(['R0', 'R1'])
  expect(leaky.filter(m => m.kind === 'span' && m.info).length).toBe(2)
  // Quiet: arrows without labels, plain bands without prices or a won/lost colour.
  const quiet = quietLegacy(old)
  const marks = tfLayerMarks(quiet, 'BTC', shown)
  expect(marks.filter(m => m.kind === 'pin').map(m => [m.dir, m.label])).toEqual([['up', ''], ['up', '']])
  expect(marks.filter(m => m.kind === 'span').map(m => [m.trade, m.info])).toEqual([[undefined, undefined], [undefined, undefined]])
  const svg = deskSvg({ candles: shown, cursor: 0, fan: null, marks }, '15m', 'BTC', null)
  expect(svg).not.toMatch(/>R[01]</)
  expect([...svg.matchAll(EXIT_DOTS)].length).toBe(0)
  // The stored layer is not touched.
  expect(old[0]?.pins?.map(p => p.label)).toEqual(['R0', 'R1'])
  expect(old[0]?.spans?.every(s => s.info !== undefined)).toBe(true)
  // An old layer of past cases: a result arrow becomes a dot.
  const cases: TfLayer = { coin: 'BTC', name: 'cases', pane: 'price', at: NOW, pins: [{ t: k(30).t, dir: 'down', label: '-0.8%', until: k(40).t, isResult: true }, { t: k(31).t, dir: 'up' }] }
  expect(quietLegacy([cases])[0]?.pins).toEqual([{ t: k(30).t, dir: 'dot' }, { t: k(31).t, dir: 'up' }])
  // A layer that knows its interval (stamped, or told exactly by a hold trade), and one with no results, pass as they are.
  const made = tfAddLayers([], 'BTC', { name: 'test', step: TF.h1, anchor: 'close', ...tradeItems(h1, [[30, 34]], undefined, () => 'closed by the rule') }, h1, NOW).next
  const held = tfAddLayers([], 'BTC', { name: 'test', ...tradeItems(h1, [[30, 34]]) }, h1, NOW).next
  const plain = tfAddLayers([], 'BTC', { name: 'news', pins: [{ time: k(30).t, dir: 'up', label: 'CPI' }], spans: [{ from: k(30).t, to: k(34).t, label: 'window' }] }, h1, NOW).next
  expect(quietLegacy(made)[0]).toBe(made[0])
  expect(quietLegacy(held)[0]).toBe(held[0])
  expect(quietLegacy(plain)[0]).toBe(plain[0])
  // And a stamped layer holds its own results back by the candle that closes them (layerMarks).
  expect(tfLayerMarks(made, 'BTC', m15.filter(c => c.t <= k(34).t)).filter(m => m.kind === 'pin').map(m => m.label)).toEqual([''])
})
