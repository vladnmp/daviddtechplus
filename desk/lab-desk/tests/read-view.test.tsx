// chart_read tells the whole view (1.5.5): that the chart looks back and to when, the trade picked, the newest test
// trade with where a chart of another interval draws it, and with trades: true the rows of the test's list, cut at
// the replay point in practice.

import { expect, test } from 'claude-code/testing'

import type { Candle } from '../types'
import { reachReset, seedReach } from '../hooks/reach'
import { CHART_TOOL_NAME, READ_TOOL_NAME, TEST_TOOL_NAME } from '../hooks/register'
import { listReport, madeShownWords, rowLine, testListReset } from '../hooks/testlist'
import type { TestRow } from '../hooks/testlist'
import { BRIEF_FIXTURE } from './fixtures'
import { BANNED, H, M, NOW, listOn, quietEnd, rangeDesk, seriesOf, settled, typed } from './fixtures-c'

const RANGE_TOOL = 'mcp__claude_ai_DaviddTech___analyze_asset'

const fresh = () => {
  reachReset()
  testListReset()
}
const num = (s: string | undefined) => Number((s ?? 'NaN').replace(/,/g, ''))

test('Looking back line', { timeoutMs: 120_000 }, async ($, on) => {
  fresh()
  await rangeDesk($, on, 'desktop', { series: quietEnd, tools: ['Bash', RANGE_TOOL], mcp: server => (server === 'claude_ai_DaviddTech_' ? { content: [{ type: 'text' as const, text: '# BTC/USD brief' }], isError: false, structuredContent: BRIEF_FIXTURE } : null) })
  await $.command.run(typed('lab-chart', 'BTC 15m'))
  // A trend line, said by where it is at the newest candle.
  const [p1, p2] = [quietEnd('15m').at(-60) as Candle, quietEnd('15m').at(-20) as Candle]
  await $.tool.call({ tool: CHART_TOOL_NAME, marks: [{ kind: 'trend', time: new Date(p1.t).toISOString(), price: p1.l, time2: new Date(p2.t).toISOString(), to: p2.l * 1.01 }] } as never)
  const read = async (n = 3) => String((await $.tool.call({ tool: READ_TOOL_NAME, candles: n } as never)).result ?? '')
  // Live: no such line.
  const before = await read()
  expect(before).not.toMatch(/Looking back/)
  const rangeOf = (s: string) => s.split('\n').find(l => l.startsWith('DaviddTech+ forecast range')) ?? ''
  const marksOf = (s: string) => s.split('\n').find(l => l.startsWith('Marks:')) ?? ''
  expect(marksOf(before)).toMatch(/^Marks: /)
  expect(rangeOf(before)).toMatch(/^DaviddTech\+ forecast range on the chart \(the shaded band right of the last candle/)
  // A test moves the chart to its newest trade, days back.
  await $.tool.call({ tool: TEST_TOOL_NAME, enter: 'close > open', hold: 2 } as never)
  const text = await read(300)
  const said = /^Looking back: candles up to (\d+) (\w{3}) (\d\d):(\d\d) UTC, not live\.$/m.exec(text)
  expect(said).not.toBeNull()
  // The line names the last candle of the CSV: the numbers are the view's, not the live chart's.
  const rows = text.split('\n').filter(l => /^\d{4}-\d\d-\d\dT\d\d:\d\d,/.test(l))
  const last = new Date(`${rows.at(-1)?.split(',')[0]}:00Z`)
  expect([String(last.getUTCDate()), last.toISOString().slice(11, 13), last.toISOString().slice(14, 16)]).toEqual([said?.[1] ?? '', said?.[3] ?? '', said?.[4] ?? ''])
  expect(last.getTime()).toBeLessThan((quietEnd('15m').at(-300) as Candle).t)
  // It comes right after the chart line, before the numbers.
  const lines = text.split('\n')
  expect(lines.findIndex(l => l.startsWith('Looking back:'))).toBe(lines.findIndex(l => l.startsWith('Chart: BTC 15m')) + 1)
  expect(text).not.toMatch(BANNED)
  // The range is drawn right of the newest candle: its words stay the live chart's while looking back.
  expect(rangeOf(text)).toBe(rangeOf(before))
  // Marks are said as of now too (a trend line's price at the newest candle, a plan's outcome so far).
  expect(marksOf(text)).toBe(marksOf(before))
})

test('Picked trade line', { timeoutMs: 120_000 }, async ($, on) => {
  fresh()
  await rangeDesk($, on, 'desktop', { series: quietEnd })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  await $.tool.call({ tool: TEST_TOOL_NAME, enter: 'close > open', hold: 2 } as never)
  const text = String((await $.tool.call({ tool: READ_TOOL_NAME, candles: 300 } as never)).result ?? '')
  // The hover's own words for the trade, on the test's own interval: no "on 1h".
  const said = /^Picked trade: Trade (\d+) · in (\d+ \w{3} \d\d:00) at ([\d,.]+) · out (?:\d+ \w{3} )?\d\d:00 at ([\d,.]+) · (Won|Lost|Flat) [\d.]+% · closed after 2 candles\.$/m.exec(text)
  expect(said).not.toBeNull()
  // Its entry is the close of the candle it names, as the CSV shows it.
  const day = said?.[2] ?? ''
  const row = text.split('\n').find(l => /^\d{4}-\d\d-\d\dT\d\d:00,/.test(l) && `${Number(l.slice(8, 10))} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(l.slice(5, 7)) - 1]} ${l.slice(11, 16)}` === day)
  expect(row).toBeDefined()
  expect(Math.abs(Number(row?.split(',')[4]) - num(said?.[3]))).toBeLessThan(1)
  // No trade picked (the live chart after Now, or another coin): no line.
  await $.tool.call({ tool: 'mcp__lab-desk__chart', coin: 'ETH', interval: '1h' } as never)
  expect(String((await $.tool.call({ tool: READ_TOOL_NAME, candles: 1 } as never)).result ?? '')).not.toMatch(/^Picked trade/m)
})

test('Newest test trade line with made on / shown on', { timeoutMs: 120_000 }, async ($, on) => {
  fresh()
  // The words, from a list made on 1h.
  const h1 = seriesOf('1h')
  const m15 = seriesOf('15m')
  const list = listOn(h1, '1h', 9, { gap: 12 })
  const row = list.rows[8] as TestRow
  expect(madeShownWords(list, row, '1h', h1)).toBe('')
  const clock = new Date(row.t + 45 * M).toISOString().slice(11, 16)
  expect(madeShownWords(list, row, '15m', m15.slice(-300))).toBe(`made on 1h, shown on 15m, drawn on the ${clock} candle`)
  expect(clock.endsWith(':45')).toBe(true)
  expect(madeShownWords(list, list.rows[0] as TestRow, '15m', m15.slice(-300))).toBe('made on 1h, shown on 15m, older than the candles on the chart')
  expect(rowLine(list, row, '15m')).toMatch(/^Trade 9 on 1h · in \d+ \w{3} \d\d:00 at [\d,.]+ · out (?:\d+ \w{3} )?\d\d:00 at [\d,.]+ · Lost 0\.4% · closed at the stop$/)
  expect(rowLine(list, row, '1h')).toMatch(/^Trade 9 · in /)
  // Through the desk: a 1h test, read on 1h, then on 15m.
  await rangeDesk($, on)
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  await $.tool.call({ tool: TEST_TOOL_NAME, enter: 'close > open', hold: 2 } as never)
  const read = async () => String((await $.tool.call({ tool: READ_TOOL_NAME, candles: 300 } as never)).result ?? '')
  const on1h = await read()
  const first = /^Newest test trade: (Trade \d+) · (in (\d+ \w{3} \d\d:00) at ([\d,.]+) · .+)\.$/m.exec(on1h)
  expect(first).not.toBeNull()
  expect(first?.[2]).not.toMatch(/made on/)
  expect(on1h).not.toMatch(/^Picked trade|^Looking back/m)
  await $.command.run(typed('lab-chart', 'BTC 15m'))
  const on15 = await read()
  // The same words for the same trade (its times are the test's own candles), now saying where 15m draws it.
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const second = new RegExp(`^Newest test trade: ${first?.[1]} on 1h · ${esc(first?.[2] ?? '')}; made on 1h, shown on 15m, drawn on the (\\d\\d:45) candle\\.$`, 'm').exec(on15)
  expect(second).not.toBeNull()
  // That hh:45 candle closes with the entry's hour, and its close in the CSV is the entry price.
  const entryHour = /in \d+ \w{3} (\d\d):00/.exec(first?.[2] ?? '')?.[1]
  expect(second?.[1]).toBe(`${entryHour}:45`)
  const rows = on15.split('\n').filter(l => /^\d{4}-\d\d-\d\dT\d\d:\d\d,/.test(l) && l.slice(11, 16) === second?.[1])
  expect(rows.some(l => Math.abs(Number(l.split(',')[4]) - num(first?.[4])) < 1)).toBe(true)
  expect(on15).toMatch(/made on 1h, shown on 15m/)
  expect(on15).not.toMatch(BANNED)
})

test('trades: true cut at the replay point', { timeoutMs: 120_000 }, async ($, on) => {
  fresh()
  // The rows, as a list gives them: a header, the column names, then newest first, 30 at most.
  const list = listOn(seriesOf('1h'), '1h', 40, { gap: 6 })
  const rep = listReport(list, list.rows)
  expect(rep[0]).toBe("Test trades on 1h (newest first, 30 of 40; times are the opens of the test's own candles, UTC):")
  expect(rep[1]).toBe('trade,entry_candle_utc,exit_candle_utc,side,entry,exit,result,closed')
  expect(rep.length).toBe(32)
  expect(rep[2]).toMatch(/^40,2026-\d\d-\d\dT\d\d:00,2026-\d\d-\d\dT\d\d:00,long,[\d.]+,[\d.]+,Won 0\.2%,closed after 2 candles$/)
  expect(listReport(list, [])).toEqual([])
  // Through the desk, live: without the field no rows; with it, up to 30.
  await rangeDesk($, on)
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  await $.tool.call({ tool: TEST_TOOL_NAME, enter: 'close > open', hold: 2 } as never)
  const read = async (o: Record<string, unknown>) => String((await $.tool.call({ tool: READ_TOOL_NAME, candles: 1, ...o } as never)).result ?? '')
  expect(await read({})).not.toMatch(/^Test trades on 1h/m)
  const live = await read({ trades: true })
  const head = /^Test trades on 1h \(newest first, (\d+) of (\d+); /m.exec(live)
  expect(head).not.toBeNull()
  expect(Number(head?.[1])).toBe(30)
  const rowsOf = (text: string) => text.split('\n').filter(l => /^\d+,\d{4}-\d\d-\d\dT\d\d:00,\d{4}-\d\d-\d\dT\d\d:00,(long|short),/.test(l))
  expect(rowsOf(live).length).toBe(30)
  const exitOf = (l: string) => Date.parse(`${l.split(',')[2]}:00Z`)
  // In practice, 60 candles back: only trades whose exit candle had closed by then, in the rows and in the newest-trade line.
  await $.command.run(typed('lab-chart', 'replay 60'))
  const at = (seriesOf('1h').at(-61) as Candle).t
  const practice = await read({ trades: true })
  expect(practice).toMatch(/^Bar replay is on/m)
  const cut = rowsOf(practice)
  expect(cut.length).toBeGreaterThan(0)
  expect(Math.max(...cut.map(exitOf))).toBeLessThanOrEqual(at)
  expect(Math.max(...rowsOf(live).map(exitOf))).toBeGreaterThan(at)
  const headCut = /^Test trades on 1h \(newest first, (\d+) of (\d+); /m.exec(practice)
  expect(Number(headCut?.[2])).toBeLessThan(Number(head?.[2]))
  const newest = /^Newest test trade: Trade (\d+) /m.exec(practice)
  expect(Number(newest?.[1])).toBe(Number(cut[0]?.split(',')[0]))
  expect(practice).not.toMatch(/^Picked trade|^Looking back/m)
  void [H, NOW, seedReach, settled]
})
