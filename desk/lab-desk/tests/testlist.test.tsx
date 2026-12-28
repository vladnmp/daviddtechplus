// A test's full list of trades (1.5.5): every unseen trade listed and reached, 30 rows a page, a pick framed from its
// own row wherever it is, the Swarm's list apart from the test's, and the CSV whose full path the store keeps.

import { expect, test } from 'claude-code/testing'

import type { Candle, PickedTrade } from '../types'
import { reachReset, seedReach } from '../hooks/reach'
import { READ_TOOL_NAME, TEST_TOOL_NAME } from '../hooks/register'
import { MENU, TEST_CSV_HEAD, entriesFrom, framePitchFor, listCsv, listFile, makePickTrade, makeStepTrade, menuList, menuOf, menuRow, pageOfRow, parseListCsv, pickedMarks, putTestList, restoreTestLists, rowDrawn, rowKey, rowMarks, testListOf, testListReset, tooOldWords, wonOf } from '../hooks/testlist'
import type { TestRow } from '../hooks/testlist'
import { BANNED, H, M, NOW, listOn, plain, rangeDesk, reader, recorder, typed } from './fixtures-c'

const all1h = plain(2400, H)
const live1h = all1h.slice(-300)
const PITCHES = [3, 5, 8, 13] as const
const countAt = (pitch: number) => Math.floor(640 / pitch)
const fresh = () => {
  reachReset()
  testListReset()
}
const pressOn = (pick: PickedTrade | null = null, page = 0) => ({ coin: 'BTC', interval: '1h', live: live1h, n: 80, pick, page, pitch: 8, pitches: PITCHES, countAt })

test('87 trades listed with none held', () => {
  fresh()
  // 87 trades, 20 candles apart: most are before the chart's own 300 candles, and no layer mark is given at all.
  const list = listOn(all1h, '1h', 87, { gap: 20 })
  putTestList(list)
  expect(list.rows.length).toBe(87)
  expect(wonOf(list)).toBe(58)
  const menu = menuOf(menuList('BTC', null) as never, { inView: r => r.no > 85 })
  expect(menu.header).toBe('87 trades · 58 won')
  expect(menu.options[0]).toEqual({ value: MENU.none, label: '87 trades · 58 won' })
  expect(menu.options[1]).toEqual({ value: MENU.newest, label: 'Newest trade' })
  // Newest first, 30 rows, then the way to the older ones; the row's time is the open of the test's own candle.
  expect(menu.options.length).toBe(2 + 30 + 1)
  const newest = list.rows[86] as TestRow
  expect(menu.options[2]?.value).toBe(rowKey(newest))
  expect(menu.options[2]?.label).toMatch(/^87 · \d+ \w{3} \d\d:00 · Lost 0\.5% · closed at stop · in view$/)
  expect(menu.options[3]?.label).toMatch(/^86 · \d+ \w{3} \d\d:00 · Won 0\.3% · closed by rule · in view$/)
  expect(menu.options[4]?.label).toMatch(/^85 · \d+ \w{3} \d\d:00 · Won 0\.3% · closed after 2 candles$/)
  expect(menu.options.at(-1)).toEqual({ value: MENU.older, label: 'Older trades…' })
  // The row's words, exactly.
  const row: TestRow = { no: 11, t: Date.UTC(2026, 10, 15, 9), t2: Date.UTC(2026, 10, 15, 21), side: 'long', entry: 97_412, exit: 97_607, ret: 0.002, how: 'closed by the rule' }
  expect(menuRow(row, false)).toBe('11 · 15 Nov 09:00 · Won 0.2% · closed by rule')
  expect(menuRow(row, false, true)).toBe('11 · 15 Nov 09:00 · Won 0.2% · closed by rule · in view')
  expect(menuRow({ ...row, how: 'closed at the take profit' }, true)).toBe('11 · 15 Nov · Won 0.2% · closed at take profit')
  expect(menuRow({ ...row, ret: -0.0004, how: 'closed at the stop' }, false, false, true)).toBe('11 · 15 Nov 09:00 · Lost 0.04%')
  for (const o of menu.options) expect(o.label).not.toMatch(BANNED)
})

test('paging rows', async () => {
  fresh()
  const list = listOn(all1h, '1h', 87, { gap: 20 })
  putTestList(list)
  const p1 = menuOf(list, { page: 1 })
  expect([p1.page, p1.pages]).toEqual([1, 3])
  expect(p1.options.map(o => o.label).slice(0, 4)).toEqual(['87 trades · 58 won', 'Newest trade', 'Newer trades…', expect.stringMatching(/^57 · /)])
  expect(p1.options.length).toBe(3 + 30 + 1)
  const p2 = menuOf(list, { page: 2 })
  expect(p2.options.length).toBe(3 + 27)
  expect(p2.options.at(-1)?.label).toMatch(/^1 · /)
  // A page past either end stays on the last or the first.
  expect(menuOf(list, { page: 9 }).page).toBe(2)
  expect(menuOf(list, { page: -3 }).page).toBe(0)
  expect(pageOfRow(list, rowKey(list.rows[86] as TestRow))).toBe(0)
  expect(pageOfRow(list, rowKey(list.rows[56] as TestRow))).toBe(1)
  expect(pageOfRow(list, rowKey(list.rows[0] as TestRow))).toBe(2)
  // The two paging rows turn the page and pick nothing.
  const rec = recorder()
  const pick = makePickTrade({ ...reader(() => all1h), ...rec })
  expect(await pick(MENU.older, pressOn(null, 0))).toBeNull()
  expect(rec.state.page).toBe(1)
  await pick(MENU.older, pressOn(null, 2))
  expect(rec.state.page).toBe(2)
  await pick(MENU.newer, pressOn(null, 1))
  expect(rec.state.page).toBe(0)
  expect(rec.calls.some(([name]) => name === 'setPicked' || name === 'setPast')).toBe(false)
})

test('pick frames by stepping the pitch down only', async () => {
  fresh()
  seedReach('BTC', '1h', all1h, NOW, true)
  // 80 candles in view at the member's zoom (8 px), 128 at 5 px, 213 at 3 px. A trade is framed at 60% of the view at most.
  expect(framePitchFor(40, 8, PITCHES, countAt)).toBe(8)
  expect(framePitchFor(70, 8, PITCHES, countAt)).toBe(5)
  expect(framePitchFor(100, 8, PITCHES, countAt)).toBe(3)
  // Longer than any step shows: the smallest step, never a new one. Never a bigger step than the member's.
  expect(framePitchFor(900, 8, PITCHES, countAt)).toBe(3)
  expect(framePitchFor(2, 3, PITCHES, countAt)).toBe(3)
  expect(framePitchFor(900, 3, PITCHES, countAt)).toBe(3)
  for (const [hold, want] of [[4, 0], [70, 5], [100, 3]] as const) {
    const list = listOn(all1h, '1h', 5, { hold, gap: 150, endBack: 500 })
    putTestList(list)
    const rec = recorder()
    const row = list.rows[2] as TestRow
    expect(await makePickTrade({ ...reader(() => all1h), ...rec })(rowKey(row), pressOn())).toBe(row)
    // 0 keeps the member's own zoom.
    expect([hold, rec.state.framePitch]).toEqual([hold, want])
    expect(rec.state.picked).toEqual({ coin: 'BTC', interval: '1h', key: rowKey(row), layer: 'test' })
    // The whole trade is inside the candles in view at that zoom, entry and exit.
    const n = countAt(want || 8)
    const end = (rec.state.past as { end: number }).end
    const endAt = all1h.findIndex(k => k.t === end)
    expect(all1h.findIndex(k => k.t === row.t)).toBeGreaterThan(endAt - n)
    expect(all1h.findIndex(k => k.t === row.t2)).toBeLessThan(endAt)
  }
})

test('pick draws a trade outside the 20 spans', async () => {
  fresh()
  const list = listOn(all1h, '1h', 87, { gap: 20 })
  putTestList(list)
  // The chart's layer keeps the newest 20 with their prices; trade 5 is far before them and before the chart's 300 candles.
  const layerMarks = rowMarks(list, list.rows.slice(-20), live1h)
  const old = list.rows[4] as TestRow
  expect(old.t).toBeLessThan((live1h[0] as Candle).t)
  const io = reader(() => all1h)
  const rec = recorder()
  const got = await makePickTrade({ ...io, ...rec })(rowKey(old), pressOn())
  // One read of older candles finds it; it is picked, on its page, and the place frames it.
  expect(got).toBe(old)
  expect(io.reads.length).toBe(1)
  expect(rec.state.page).toBe(2)
  const pick = rec.state.picked as PickedTrade
  const end = (rec.state.past as { end: number }).end
  expect(end).toBeGreaterThan(old.t2)
  expect(end).toBeLessThan(old.t2 + 80 * H)
  // Drawn from its own row: a trade with its prices, though the layer's marks do not hold it.
  const window = all1h.filter(k => k.t <= end).slice(-300)
  const own = pickedMarks(pick, 'BTC', window, layerMarks)
  expect(own.length).toBe(1)
  expect(own[0]?.info).toEqual({ no: 5, of: 87, side: 'long', entry: old.entry, exit: old.exit, ret: old.ret, how: old.how, stop: 0.04 })
  expect([own[0]?.t, own[0]?.t2, own[0]?.ink]).toEqual([old.t, old.t2, '#8bc34a'])
  // One the layer still holds is not drawn twice; nothing picked, or another coin's pick, draws nothing.
  const newest = list.rows[86] as TestRow
  expect(pickedMarks({ coin: 'BTC', interval: '1h', key: rowKey(newest), layer: 'test' }, 'BTC', live1h, layerMarks)).toEqual([])
  expect(pickedMarks(null, 'BTC', window, [])).toEqual([])
  expect(pickedMarks({ ...pick, coin: 'ETH' }, 'BTC', window, [])).toEqual([])
  // A second pick reads nothing more.
  await makePickTrade({ ...io, ...rec })(rowKey(list.rows[9] as TestRow), pressOn(pick))
  expect(io.reads.length).toBe(1)
  // Older than every candle the chart can read: a toast, and nothing changes.
  fresh()
  const far = listOn(all1h, '1h', 240, { gap: 9, endBack: 20 })
  putTestList(far)
  const short = reader(() => all1h.slice(-500))
  const rec2 = recorder()
  const lost = far.rows[11] as TestRow
  expect(await makePickTrade({ ...short, ...rec2 })(rowKey(lost), pressOn())).toBeNull()
  expect(rec2.state.toasts).toEqual([tooOldWords(lost, 240)])
  expect(tooOldWords({ ...lost, t: Date.UTC(2021, 2, 9) }, 240)).toBe("Trade 12 of 240 is from March 2021, older than the chart can show. It is in the test's list in lab-charts/.")
  expect(rec2.calls.filter(([name]) => name !== 'toast')).toEqual([])
})

test('Swarm pick uses the Swarm list', async () => {
  fresh()
  seedReach('BTC', '1h', all1h, NOW, true)
  // Same candles, same numbers: only the prices tell the two lists apart.
  const testList = listOn(all1h, '1h', 12, { gap: 20 })
  const swarm = { ...listOn(all1h, '1h', 12, { gap: 20, layer: 'swarm' }), ink: '#e040fb', at: NOW - 1000 }
  swarm.rows = swarm.rows.map(r => ({ ...r, entry: r.entry + 7, exit: r.exit + 9, how: 'closed by the rule' }))
  putTestList(testList)
  putTestList(swarm)
  const row = swarm.rows[3] as TestRow
  expect(rowKey(row)).toBe(rowKey(testList.rows[3] as TestRow))
  // With nothing picked the menu is the newest run's (the test's); a Swarm pick keeps the menu on the Swarm's list.
  expect(menuList('BTC', null)?.layer).toBe('test')
  const swarmPick: PickedTrade = { coin: 'BTC', interval: '1h', key: rowKey(swarm.rows[11] as TestRow), layer: 'swarm' }
  expect(menuList('BTC', swarmPick)?.layer).toBe('swarm')
  const rec = recorder()
  const got = await makePickTrade({ ...reader(() => all1h), ...rec })(rowKey(row), pressOn(swarmPick))
  expect(got?.entry).toBe(row.entry)
  expect(rec.state.picked).toEqual({ coin: 'BTC', interval: '1h', key: rowKey(row), layer: 'swarm' })
  // Drawn from the Swarm's row and in its colour, never the test's prices.
  const own = pickedMarks(rec.state.picked as PickedTrade, 'BTC', all1h, [])
  expect([own[0]?.info?.entry, own[0]?.info?.how, own[0]?.ink]).toEqual([row.entry, 'closed by the rule', '#e040fb'])
  // Stepping stays in the Swarm's list too.
  const step = await makeStepTrade({ ...reader(() => all1h), ...rec })(1, pressOn(rec.state.picked as PickedTrade))
  expect(step?.entry).toBe((swarm.rows[4] as TestRow).entry)
  expect((rec.state.picked as PickedTrade).layer).toBe('swarm')
  expect(testListOf('BTC', 'test')?.rows.length).toBe(12)
})

test('absolute path in the store', { timeoutMs: 120_000 }, async ($, on) => {
  fresh()
  const w = await rangeDesk($, on)
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const text = String((await $.tool.call({ tool: TEST_TOOL_NAME, enter: 'close > open', hold: 2, stop: 4 } as never)).result ?? '')
  // The list sits beside the picture, under the same name, and the reply names it for the member's AI.
  expect(text).toMatch(/^Picture: lab-charts\/btc_1h_test_2026-11-16_1200\.svg /m)
  expect(text).toMatch(/^Test trades: lab-charts\/btc_1h_test_2026-11-16_1200_trades\.csv \(every unseen trade, one row each\)\.$/m)
  expect(listFile('BTC', '1h', 'test', NOW)).toBe('lab-charts/btc_1h_test_2026-11-16_1200_trades.csv')
  expect(listFile('S&P 500', '4h', 'swarm', NOW)).toBe('lab-charts/sp500_4h_swarm_2026-11-16_1200_trades.csv')
  // The store keeps the file's full path, so a session started anywhere finds it.
  const entries = entriesFrom(w.store.get('testlist'))
  expect(entries.length).toBe(1)
  const e = entries[0] as (typeof entries)[number]
  expect(e.path).toBe('/work/lab-charts/btc_1h_test_2026-11-16_1200_trades.csv')
  expect([e.coin, e.layer, e.interval, e.at]).toEqual(['BTC', 'test', '1h', NOW])
  const csv = [...w.files.entries()].find(([k]) => k.endsWith('lab-charts/btc_1h_test_2026-11-16_1200_trades.csv'))?.[1] ?? ''
  const lines = csv.trim().split('\n')
  expect(lines[0]).toBe(TEST_CSV_HEAD)
  expect(lines[0]).toContain('entry_candle_utc,exit_candle_utc,interval')
  expect(lines.length - 1).toBe(e.n)
  expect(lines[1]).toMatch(/^1,2026-\d\d-\d\dT\d\d:00,2026-\d\d-\d\dT\d\d:00,1h,long,[\d.]+,[\d.]+,-?\d+\.\d{4},-?[\d.e-]+,closed (after 2 candles|at the stop),4,$/)
  // The file reads back as the very list: every key, every number.
  const back = parseListCsv(csv)
  expect(back?.interval).toBe('1h')
  expect(back?.rows.length).toBe(e.n)
  expect(back?.rows.filter(r => r.ret > 0).length).toBe(e.won)
  expect(listCsv({ coin: 'BTC', layer: 'test', interval: '1h', rows: back?.rows ?? [], at: NOW })).toBe(csv)
  expect(Number(/of the (\d+) unseen trades|All (\d+) unseen trades/.exec(text)?.slice(1).find(x => x !== undefined))).toBe(e.n)
  // A new session (nothing in memory) has the list back from the stored path alone.
  testListReset()
  const fake = { clock: { now: async () => NOW, after: () => ({ cancel: () => undefined }) }, store: { get: async (k: string) => w.store.get(k) }, fs: { read: async (p: string) => (p === e.path ? csv : Promise.reject(new Error('no such file'))) } }
  expect(await restoreTestLists(fake as never)).toEqual(entries)
  expect(testListOf('BTC', 'test')?.rows).toEqual(back?.rows ?? [])
  expect(testListOf('BTC', 'test')?.path).toBe(e.path)
  // A file moved or deleted simply gives no list.
  testListReset()
  expect(await restoreTestLists({ clock: fake.clock, store: fake.store, fs: { read: async () => Promise.reject(new Error('gone')) } } as never)).toEqual([])
  expect(testListOf('BTC', 'test')).toBeNull()
  // A list written by hand in another shape is not taken for one.
  expect(parseListCsv('time,open\n1,2\n')).toBeNull()
  expect(text).not.toMatch(BANNED)
  // A run that leaves the chart as it is (mark: false) still writes its list, as a file only: the store keeps the pinned run's.
  await w.clock.advance(60_000)
  const quiet = String((await $.tool.call({ tool: TEST_TOOL_NAME, enter: 'close > open', hold: 3, mark: false } as never)).result ?? '')
  expect(quiet).toMatch(/^Test trades: lab-charts\/btc_1h_test_2026-11-16_1201_trades\.csv \(every unseen trade, one row each\)\.$/m)
  expect(quiet).not.toMatch(/on the chart|This replaces/)
  expect([...w.files.keys()].some(k => k.endsWith('btc_1h_test_2026-11-16_1201_trades.csv'))).toBe(true)
  expect(entriesFrom(w.store.get('testlist'))).toEqual(entries)
  // chart_read names the pinned run's newest trade; with its layer taken off the chart, the list goes with it.
  const read = async () => String((await $.tool.call({ tool: READ_TOOL_NAME, candles: 1, trades: true } as never)).result ?? '')
  expect(await read()).toMatch(/^Newest test trade: Trade \d+ · /m)
  await $.tool.call({ tool: 'mcp__lab-desk__chart', remove_layers: ['test'] } as never)
  expect(await read()).not.toMatch(/^Newest test trade|^Test trades on/m)
})

test('All trades on 1h row', async () => {
  fresh()
  const list = listOn(all1h, '1h', 12, { gap: 20 })
  putTestList(list)
  // On the test's own interval there is no such row; on another it is the last one.
  expect(menuOf(list, { chartInterval: '1h' }).options.some(o => o.value === MENU.all)).toBe(false)
  const menu = menuOf(list, { chartInterval: '15m' })
  expect(menu.options.at(-1)).toEqual({ value: MENU.all, label: 'All trades on 1h' })
  const rec = recorder()
  expect(await makePickTrade({ ...reader(() => all1h), ...rec })(MENU.all, { ...pressOn(), interval: '15m' })).toBeNull()
  expect(rec.state.opened).toEqual([['BTC', '1h']])
  // The header drops the pick and gives the member's zoom back.
  await makePickTrade({ ...reader(() => all1h), ...rec })(MENU.none, pressOn({ coin: 'BTC', interval: '1h', key: 'x' }))
  expect([rec.state.picked, rec.state.framePitch]).toEqual([null, 0])
})

test('terminal step walks the full list', async () => {
  fresh()
  seedReach('BTC', '1h', all1h, NOW, true)
  const list = listOn(all1h, '1h', 87, { gap: 20 })
  putTestList(list)
  const rec = recorder()
  const step = makeStepTrade({ ...reader(() => all1h), ...rec })
  const term = (pick: PickedTrade | null) => ({ coin: 'BTC', interval: '1h', live: live1h, n: 100, pick })
  // With none picked, Prev trade and Next trade both go to the newest one.
  expect((await step(-1, term(null)))?.no).toBe(87)
  expect(rec.state.cursor).toBe((list.rows[86] as TestRow).t)
  // Prev trade walks all 87, far past the newest 20 the layer keeps and the chart's own 300 candles.
  const seen = [87]
  for (let k = 0; k < 90; k++) {
    const row = await step(-1, term(rec.state.picked as PickedTrade))
    if (row) seen.push(row.no)
  }
  expect(seen.slice(0, 87)).toEqual(Array.from({ length: 87 }, (_, k) => 87 - k))
  // At the oldest it stays there.
  expect(new Set(seen.slice(87))).toEqual(new Set([1]))
  const first = list.rows[0] as TestRow
  expect(rec.state.picked).toEqual({ coin: 'BTC', interval: '1h', key: rowKey(first), layer: 'test' })
  expect(rec.state.cursor).toBe(first.t)
  expect(rowDrawn(list, first, all1h)).toEqual([first.t, first.t2])
  expect((rec.state.past as { end: number }).end).toBeLessThan((live1h[0] as Candle).t)
  // Next trade walks forward again; no zoom step is touched in the terminal.
  expect((await step(1, term(rec.state.picked as PickedTrade)))?.no).toBe(2)
  expect(rec.state.framePitch).toBe(0)
  void M
})
