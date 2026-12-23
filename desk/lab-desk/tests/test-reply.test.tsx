// What a test says about its trades and the chart (1.5.5): one line, in the place of the old "N of the M unseen trades
// are on the chart (...)" line; with none on the live chart the chart moves to the newest trade; a deep run names
// Binance's prices; a new test says it replaces the last one; never a jump in practice; cases stay "cases".

import { expect, test } from 'claude-code/testing'

import { reachReset } from '../hooks/reach'
import { READ_TOOL_NAME, SWARM_TOOL_NAME, TEST_TOOL_NAME, pinnedWords, tradesSaid } from '../hooks/register'
import { testListReset } from '../hooks/testlist'
import { BANNED, NOW, binance, quietEnd, rangeDesk, typed } from './fixtures-c'


const TRADES_LINE = /unseen trades? (?:is|are) (?:not )?on the (?:live )?chart|pinned on the chart|the ones in view/
const linesOf = (text: string) => text.split('\n').filter(l => TRADES_LINE.test(l))
const fresh = () => {
  reachReset()
  testListReset()
}
const D = Date.UTC(2026, 10, 3, 14)

test('none in view line and jump', { timeoutMs: 120_000 }, async ($, on) => {
  fresh()
  // The words, by the plan.
  expect(tradesSaid({ on: 0, total: 87, newest: D, where: 'desktop', jumped: true })).toBe('None of the 87 unseen trades are on the live chart: the newest one is from 3 Nov, 14:00 UTC. The chart now shows that one. Press Now for the live chart.')
  expect(tradesSaid({ on: 0, total: 1, newest: D, where: 'terminal', jumped: true })).toBe('The 1 unseen trade is not on the live chart: it is from 3 Nov, 14:00 UTC. The chart now shows it. Press Now for the live chart.')
  expect(tradesSaid({ on: 0, total: 87, newest: D, isDaily: true, where: 'desktop', jumped: false })).toBe('None of the 87 unseen trades are on the live chart: the newest one is from 3 Nov. Pick one from Trades above the chart to see it.')
  expect(tradesSaid({ on: 0, total: 87, newest: D, where: 'none', jumped: false })).toBe('None of the 87 unseen trades are on the live chart: the newest one is from 3 Nov, 14:00 UTC.')
  expect(tradesSaid({ on: 0, total: 0, where: 'desktop' })).toBe('')
  // Through the desk: the newest unseen trade is days before the 15m chart's own candles.
  await rangeDesk($, on, 'desktop', { series: quietEnd })
  await $.command.run(typed('lab-chart', 'BTC 15m'))
  const text = String((await $.tool.call({ tool: TEST_TOOL_NAME, enter: 'close > open', hold: 2 } as never)).result ?? '')
  const said = /^None of the (\d+) unseen trades are on the live chart: the newest one is from (\d+ \w{3}), (\d\d:\d\d) UTC\. The chart now shows that one\. Press Now for the live chart\.$/m.exec(text)
  expect(said).not.toBeNull()
  expect(linesOf(text).length).toBe(1)
  expect(text).toMatch(/\nNext: /)
  expect(text).not.toMatch(BANNED)
  // The chart did move: chart_read says it looks back, at that trade, picked.
  const read = String((await $.tool.call({ tool: READ_TOOL_NAME, candles: 1 } as never)).result ?? '')
  expect(read).toMatch(/^Looking back: candles up to \d+ \w{3} \d\d:\d\d UTC, not live\.$/m)
  expect(read).toMatch(new RegExp(`^Picked trade: Trade ${said?.[1]} · in ${said?.[2]} ${said?.[3]} at `, 'm'))
  expect(read).toMatch(new RegExp(`^Newest test trade: Trade ${said?.[1]} · in ${said?.[2]} ${said?.[3]} at `, 'm'))
  // The Swarm says the same line of its strongest rule's trades, and moves the chart the same way.
  const swarm = String((await $.tool.call({ tool: SWARM_TOOL_NAME, rules: ['close > open hold 2', 'close > open hold 3', 'close > open hold 4'], coin: 'BTC', interval: '15m' } as never)).result ?? '')
  const swarmLines = linesOf(swarm)
  expect(swarmLines.length).toBe(1)
  expect(swarmLines[0]).toMatch(/^None of the strongest rule's \d+ unseen trades are on the live chart: the newest one is from \d+ \w{3}, \d\d:\d\d UTC\. The chart now shows that one\. Press Now for the live chart\.$/)
  expect(tradesSaid({ on: 0, total: 41, who: "the strongest rule's", newest: D, where: 'desktop', jumped: true, replaced: 'list', name: 'BTC', run: 'Swarm run' })).toBe(
    "None of the strongest rule's 41 unseen trades are on the live chart: the newest one is from 3 Nov, 14:00 UTC. The chart now shows that one. Press Now for the live chart. This replaces the trades of your last Swarm run on BTC; its list stays in lab-charts/.",
  )
  // A Swarm writes no picture: with no list of its own either (a layer kept by 1.5.4), no file is spoken of.
  expect(tradesSaid({ on: 12, total: 41, who: "the strongest rule's", oldest: D, where: 'none', replaced: 'layer', name: 'BTC', run: 'Swarm run' })).toMatch(/, back to 3 Nov\. This replaces the trades of your last Swarm run on BTC\.$/)
})

test('some in view line replaces the old one (one line only)', { timeoutMs: 120_000 }, async ($, on) => {
  fresh()
  const day = Date.UTC(2026, 11, 4, 9)
  expect(tradesSaid({ on: 12, total: 87, oldest: day, where: 'desktop' })).toBe('12 of the 87 unseen trades are on the chart, back to 4 Dec; the other 75 are in Trades above the chart.')
  expect(tradesSaid({ on: 86, total: 87, oldest: day, where: 'desktop' })).toBe('86 of the 87 unseen trades are on the chart, back to 4 Dec; the other 1 is in Trades above the chart.')
  expect(tradesSaid({ on: 12, total: 87, oldest: day, where: 'terminal' })).toBe('12 of the 87 unseen trades are on the chart, back to 4 Dec; Prev trade and Next trade under the chart step through all 87.')
  expect(tradesSaid({ on: 12, total: 87, oldest: day, where: 'none' })).toBe('12 of the 87 unseen trades are on the chart, back to 4 Dec.')
  // Every one on the chart: never "the other 0".
  expect(tradesSaid({ on: 87, total: 87, oldest: day, where: 'desktop' })).toBe('All 87 unseen trades are on the chart, back to 4 Dec; pick one from Trades above the chart to see it up close.')
  expect(tradesSaid({ on: 1, total: 1, oldest: day, where: 'desktop' })).toBe('The 1 unseen trade is on the chart; pick it from Trades above the chart to see it up close.')
  expect(tradesSaid({ on: 9, total: 41, who: "the strongest rule's", oldest: day, where: 'desktop' })).toBe("9 of the strongest rule's 41 unseen trades are on the chart, back to 4 Dec; the other 32 are in Trades above the chart.")
  // Through the desk: a 1h test with trades on the chart's 300 candles and more before them.
  await rangeDesk($, on)
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const text = String((await $.tool.call({ tool: TEST_TOOL_NAME, enter: 'close > open', hold: 2 } as never)).result ?? '')
  const said = /^(\d+) of the (\d+) unseen trades are on the chart, back to (\d+ \w{3}); the other (\d+) are in Trades above the chart\.$/m.exec(text)
  expect(said).not.toBeNull()
  expect(Number(said?.[1]) + Number(said?.[4])).toBe(Number(said?.[2]))
  // One line only: the judging file's own line is gone, and so are 1.5.4's words for it.
  expect(linesOf(text).length).toBe(1)
  expect(text).not.toMatch(/pinned on the chart|the ones in view|the newest 20|layer "test"\)/)
  // Nothing moved: some are on the live chart.
  expect(String((await $.tool.call({ tool: READ_TOOL_NAME, candles: 1 } as never)).result ?? '')).not.toMatch(/^Looking back|^Picked trade/m)
  expect(text).not.toMatch(BANNED)
})

test('Binance line on deep', { timeoutMs: 120_000 }, async ($, on) => {
  fresh()
  expect(tradesSaid({ on: 12, total: 87, oldest: Date.UTC(2026, 11, 4), where: 'desktop', isDeep: true })).toBe('12 of the 87 unseen trades are on the chart, back to 4 Dec; the other 75 are in Trades above the chart. These trades ran on Binance prices, a little different from the Hyperliquid chart.')
  await rangeDesk($, on, 'desktop', { get: binance })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const text = String((await $.tool.call({ tool: TEST_TOOL_NAME, enter: 'rsi < 40', hold: 6, deep: true } as never)).result ?? '')
  expect(text).toMatch(/^Test: BTC 1h on Binance/m)
  const lines = linesOf(text)
  expect(lines.length).toBe(1)
  // Still one line: the Binance sentence rides on it.
  expect(lines[0]).toMatch(/ These trades ran on Binance prices, a little different from the Hyperliquid chart\.$/)
  // A test on Hyperliquid's own candles never says it.
  const plain = String((await $.tool.call({ tool: TEST_TOOL_NAME, enter: 'rsi < 40', hold: 6 } as never)).result ?? '')
  expect(plain).not.toMatch(/Binance prices/)
})

test('replace line', { timeoutMs: 120_000 }, async ($, on) => {
  fresh()
  expect(tradesSaid({ on: 12, total: 87, oldest: Date.UTC(2026, 11, 4), where: 'none', replaced: 'list', name: 'BTC' })).toBe('12 of the 87 unseen trades are on the chart, back to 4 Dec. This replaces the trades of your last test on BTC; its picture and list stay in lab-charts/.')
  // A layer kept by 1.5.4 had no list file.
  expect(tradesSaid({ on: 12, total: 87, oldest: Date.UTC(2026, 11, 4), where: 'none', replaced: 'layer', name: 'Gold' })).toBe('12 of the 87 unseen trades are on the chart, back to 4 Dec. This replaces the trades of your last test on Gold; its picture stays in lab-charts/.')
  const w = await rangeDesk($, on)
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const first = String((await $.tool.call({ tool: TEST_TOOL_NAME, enter: 'close > open', hold: 2 } as never)).result ?? '')
  expect(first).not.toMatch(/This replaces/)
  await w.clock.advance(60_000)
  const second = String((await $.tool.call({ tool: TEST_TOOL_NAME, enter: 'close > open', hold: 3 } as never)).result ?? '')
  const lines = linesOf(second)
  expect(lines.length).toBe(1)
  expect(lines[0]).toMatch(/ This replaces the trades of your last test on BTC; its picture and list stay in lab-charts\/\.$/)
  // Both lists are still there as files; the store points at the newest.
  const lists = [...w.files.keys()].filter(k => k.endsWith('_trades.csv'))
  expect(lists.length).toBe(2)
  expect((w.store.get('testlist') as { path: string }[]).map(e => e.path)).toEqual(['/work/lab-charts/btc_1h_test_2026-11-16_1201_trades.csv'])
  // Another coin's first test replaces nothing.
  const eth = String((await $.tool.call({ tool: TEST_TOOL_NAME, enter: 'close > open', hold: 2, coin: 'ETH', interval: '1h' } as never)).result ?? '')
  expect(eth).not.toMatch(/This replaces/)
  void NOW
})

test('no jump in practice', { timeoutMs: 120_000 }, async ($, on) => {
  fresh()
  await rangeDesk($, on, 'desktop', { series: quietEnd })
  await $.command.run(typed('lab-chart', 'BTC 15m'))
  await $.command.run(typed('lab-chart', 'replay 40'))
  const text = String((await $.tool.call({ tool: TEST_TOOL_NAME, enter: 'close > open', hold: 2 } as never)).result ?? '')
  expect(text).toMatch(/^Test: BTC 15m/m)
  // No trade is on the practice chart: no line about it, no move, and no way to the Trades menu is named.
  expect(text).not.toMatch(/The chart now shows|Press Now|Trades above the chart|Prev trade/)
  expect(linesOf(text).length).toBe(0)
  const read = String((await $.tool.call({ tool: READ_TOOL_NAME, candles: 1 } as never)).result ?? '')
  expect(read).toMatch(/^Bar replay is on/m)
  expect(read).not.toMatch(/^Looking back|^Picked trade/m)
  // With trades on the practice chart the line counts them and stops there.
  expect(tradesSaid({ on: 3, total: 40, oldest: Date.UTC(2026, 10, 9), where: 'none' })).toBe('3 of the 40 unseen trades are on the chart, back to 9 Nov.')
  // A candle file has no chart on the desk: nothing is pinned, so nothing is said or moved (pinsHere).
  await $.command.run(typed('lab-chart', 'replay off'))
  expect(String((await $.tool.call({ tool: READ_TOOL_NAME, candles: 1 } as never)).result ?? '')).not.toMatch(/^Looking back/m)
})

test('after and workshop say cases', { timeoutMs: 120_000 }, async ($, on) => {
  fresh()
  const within = 'the newest ones, on its last 300 candles'
  // The Workshop's and /lab-after's own lines keep the word "cases", with which ones are pinned.
  expect(pinnedWords('Past cases: the open condition turned true 57 times in the history read, the 12 in view pinned on the chart (layer "cases").', within)).toBe(`Past cases: the open condition turned true 57 times in the history read, the 12 pinned on the chart (${within}, layer "cases").`)
  expect(pinnedWords('A.\n40 of the 90 cases pinned on the chart, the ones in view (layer "cases").', within)).toBe(`A.\n40 of the 90 cases are pinned on the chart (${within}, layer "cases").`)
  // A test's line is never put on a case line, and a case line is never taken for a test's.
  expect(pinnedWords('A.\n40 of the 90 cases pinned on the chart, the ones in view (layer "cases").', within, '')).toBe(`A.\n40 of the 90 cases are pinned on the chart (${within}, layer "cases").`)
  await rangeDesk($, on)
  await $.command.run(typed('lab-chart', 'BTC 15m'))
  // /lab-after reads 5,000 candles and pins the cases on the chart's own 300: said as cases, with which ones.
  const some = (await $.command.run(typed('lab-after', 'close > open'))).text ?? ''
  expect(some).toMatch(/^\d+ of the \d+ cases are pinned on the chart \(the newest ones, on its last 300 candles, layer "cases"\)\.$/m)
  expect(some).not.toMatch(/unseen trades|Trades above the chart|The chart now shows|Press Now/)
  // It never moves the chart and leaves no test list behind.
  expect(String((await $.tool.call({ tool: READ_TOOL_NAME, candles: 1 } as never)).result ?? '')).not.toMatch(/^Looking back|^Picked trade|^Newest test trade/m)
  expect(some).not.toMatch(BANNED)
})
