// A timeframe switch on the same coin (1.5.5): the picked trade and a looked-back place come along; out of reach, the
// chart is live with a toast saying where the candles start.

import { expect, test } from 'claude-code/testing'

import type { Candle, PastView, PickedTrade } from '../types'
import { makeEarlier, reachAll, reachReset, seedReach, windowOf } from '../hooks/reach'
import { READ_TOOL_NAME, TEST_TOOL_NAME } from '../hooks/register'
import { keepOnSwitch, landSwitch, putTestList, rowDrawn, rowKey, switchLostWords, testListReset } from '../hooks/testlist'
import type { TestRow } from '../hooks/testlist'
import { BANNED, H, M, NOW, listOn, quietEnd, rangeDesk, reader, recorder, seriesOf, settled, typed } from './fixtures-c'

const M15 = 15 * M
const h1 = seriesOf('1h')
const m15 = seriesOf('15m')
const h4 = seriesOf('4h')
const fresh = () => {
  reachReset()
  testListReset()
}

test('pick survives 1h to 15m', { timeoutMs: 120_000 }, async ($, on) => {
  fresh()
  // A 1h test's trade 14 of 40, about 20 days back: before the 15m chart's own 300 candles (3 days).
  const list = listOn(h1, '1h', 40, { gap: 18, hold: 3, endBack: 30 })
  putTestList(list)
  const row = list.rows[13] as TestRow
  const pick: PickedTrade = { coin: 'BTC', interval: '1h', key: rowKey(row), layer: 'test' }
  const kept = keepOnSwitch({ coin: 'BTC', interval: '1h', to: '15m' }, pick, { coin: 'BTC', interval: '1h', end: row.t2 + 10 * H })
  // The key is the same on every interval: only the chart it is picked on changes.
  expect(kept.pick).toEqual({ ...pick, interval: '15m' })
  const live = m15.slice(-300)
  // Before the older 15m candles are read the landing asks for the one fill, and keeps the pick meanwhile.
  const waiting = landSwitch(kept, { coin: 'BTC', interval: '15m', from: '1h', all: reachAll('BTC', '15m', live), isAll: false })
  expect([waiting.needsFill, waiting.pick?.key, waiting.toast]).toEqual([true, pick.key, null])
  seedReach('BTC', '15m', m15.slice(-5000), NOW, true)
  const all = reachAll('BTC', '15m', live)
  const land = landSwitch(kept, { coin: 'BTC', interval: '15m', from: '1h', all, isAll: true, n: 80 })
  expect([land.needsFill, land.toast]).toEqual([false, null])
  expect(land.pick).toEqual({ ...pick, interval: '15m' })
  // Framed where 15m draws it: the quarter that closes with the entry's hour (hh:45), inside the 80 candles in view.
  const drawn = rowDrawn(list, row, all) as [number, number]
  expect(drawn[0]).toBe(row.t + 45 * M)
  const end = (land.past as PastView).end
  const endAt = all.findIndex(k => k.t === end)
  expect(all.findIndex(k => k.t === drawn[0])).toBeGreaterThan(endAt - 80)
  expect(all.findIndex(k => k.t === drawn[1])).toBeLessThanOrEqual(endAt)
  // Nothing is kept in practice, across coins, or when there was nothing to keep.
  expect(keepOnSwitch({ coin: 'BTC', interval: '1h', to: '15m', replay: NOW - H }, pick, null)).toEqual({ pick: null, past: null })
  expect(keepOnSwitch({ coin: 'BTC', interval: '1h', to: '15m', toCoin: 'ETH' }, pick, null)).toEqual({ pick: null, past: null })
  expect(keepOnSwitch({ coin: 'BTC', interval: '1h', to: '15m' }, { ...pick, interval: '4h' }, null)).toEqual({ pick: null, past: null })

  // Through the desk: a test whose newest trade is weeks back moves the 1h chart there, picked; 15m keeps it.
  fresh()
  await rangeDesk($, on, 'desktop', { series: quietEnd })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const text = String((await $.tool.call({ tool: TEST_TOOL_NAME, enter: 'close > open', hold: 2 } as never)).result ?? '')
  expect(text).toMatch(/The chart now shows that one\./)
  const read = async () => String((await $.tool.call({ tool: READ_TOOL_NAME, candles: 1 } as never)).result ?? '')
  const on1h = await read()
  const picked1h = /^Picked trade: (Trade \d+) · (in .+)\.$/m.exec(on1h)
  expect(picked1h).not.toBeNull()
  await $.command.run(typed('lab-chart', 'BTC 15m'))
  const pickedLine = () => new RegExp(`^Picked trade: ${picked1h?.[1]} on 1h · ${(picked1h?.[2] ?? '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\.$`, 'm')
  let on15 = await read()
  // The older 15m candles are read behind the answer; once they land the chart looks back at the same trade.
  for (let k = 0; k < 100 && !/^Looking back: /m.test(on15); k++) {
    await settled(() => false, 2)
    on15 = await read()
  }
  expect(on15).toMatch(/^Chart: BTC 15m, /m)
  expect(on15).toMatch(/^Looking back: candles up to \d+ \w{3} \d\d:\d\d UTC, not live\.$/m)
  // The same trade, its words unchanged but for the interval it was made on.
  expect(on15).toMatch(pickedLine())
  expect(on15).not.toMatch(BANNED)
})

test('out of reach gives the toast and the live chart', { timeoutMs: 120_000 }, async ($, on) => {
  fresh()
  const list = listOn(h1, '1h', 40, { gap: 18, hold: 3, endBack: 30 })
  putTestList(list)
  const row = list.rows[13] as TestRow
  const pick: PickedTrade = { coin: 'BTC', interval: '1h', key: rowKey(row), layer: 'test' }
  const kept = keepOnSwitch({ coin: 'BTC', interval: '1h', to: '15m' }, pick, null)
  // Every 15m candle the desk can read starts after the trade: live chart, and a toast naming the day they start.
  const all = m15.slice(-1200)
  expect((all[0] as Candle).t).toBeGreaterThan(row.t)
  const land = landSwitch(kept, { coin: 'BTC', interval: '15m', from: '1h', all, isAll: true })
  expect([land.pick, land.past, land.needsFill]).toEqual([null, null, false])
  const day = `${new Date((all[0] as Candle).t).getUTCDate()} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][new Date((all[0] as Candle).t).getUTCMonth()]}`
  expect(land.toast).toBe(`Trade 14 is older than the 15m candles the desk can read (they start ${day}). It is on 1h.`)
  expect(switchLostWords(14, '15m', Date.UTC(2026, 9, 26), '1h')).toBe('Trade 14 is older than the 15m candles the desk can read (they start 26 Oct). It is on 1h.')
  // A looked-back place with no pick, out of reach: live too, and the toast says where it still shows.
  const place = landSwitch({ pick: null, past: { coin: 'BTC', interval: '15m', end: row.t } }, { coin: 'BTC', interval: '15m', from: '1h', all, isAll: true })
  expect([place.past, place.needsFill]).toEqual([null, false])
  expect(place.toast).toBe(`The 15m candles the desk can read start ${day}, so the chart is live again. That place is on 1h.`)
  expect(`${land.toast} ${place.toast}`).not.toMatch(BANNED)

  // Through the desk: the 1h chart sits on a trade weeks back; 5m reaches about 17 days, so the switch ends live.
  fresh()
  const w = await rangeDesk($, on, 'desktop', { series: quietEnd })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  await $.tool.call({ tool: TEST_TOOL_NAME, enter: 'close > open', hold: 2 } as never)
  await $.command.run(typed('lab-chart', 'BTC 5m'))
  await settled(() => w.toasts.some(t => /is older than the 5m candles/.test(t)))
  expect(w.toasts.filter(t => /^Trade \d+ is older than the 5m candles the desk can read \(they start \d+ \w{3}\)\. It is on 1h\.$/.test(t)).length).toBe(1)
  const read = String((await $.tool.call({ tool: READ_TOOL_NAME, candles: 1 } as never)).result ?? '')
  expect(read).toMatch(/^Chart: BTC 5m, 300 candles\./m)
  expect(read).not.toMatch(/^Looking back|^Picked trade/m)
  // The switch itself answered without waiting for that read of older candles.
  expect(w.reads.filter(r => r.coin === 'BTC' && r.interval === '5m' && r.asked >= 5000).length).toBe(1)
})

test('Earlier x2 on 1h then 4h keeps the right-hand time', async () => {
  fresh()
  const live = h1.slice(-300)
  const rec = recorder()
  const earlier = makeEarlier({ ...reader(seriesOf), ...rec })
  // Two pages back on 1h, 53 candles each.
  await earlier({ coin: 'BTC', interval: '1h', live, end: null, n: 80, page: 53 })
  await earlier({ coin: 'BTC', interval: '1h', live, end: (rec.state.past as PastView).end, n: 80, page: 53 })
  const past = rec.state.past as PastView
  expect(past.end).toBe((live[299 - 106] as Candle).t)
  // On 4h the view ends on the 4h candle that holds that hour: the same right-hand moment.
  const to4h = keepOnSwitch({ coin: 'BTC', interval: '1h', to: '4h' }, null, past)
  expect(to4h.past).toEqual({ coin: 'BTC', interval: '4h', end: past.end })
  const live4 = h4.slice(-300)
  const win4 = windowOf({ coin: 'BTC', interval: '4h', candles: live4 }, to4h.past)
  const right4 = win4.candles[win4.candles.length - 1 - win4.back] as Candle
  expect(right4.t).toBeLessThanOrEqual(past.end)
  expect(right4.t + 4 * H).toBeGreaterThan(past.end)
  const landed4 = landSwitch(to4h, { coin: 'BTC', interval: '4h', from: '1h', all: live4, isAll: false })
  // Landed, the place is the open of that 4h candle (a real candle of the chart), so the way back to 1h ends inside it
  // and a round trip never drifts later.
  expect([landed4.past, landed4.needsFill, landed4.toast]).toEqual([{ coin: 'BTC', interval: '4h', end: right4.t }, false, null])
  expect((keepOnSwitch({ coin: 'BTC', interval: '4h', to: '1h' }, null, landed4.past).past as PastView).end).toBeLessThan(right4.t + 4 * H)
  // On 15m it ends on the last quarter of that hour, so the hour is still the last thing in view.
  const to15 = keepOnSwitch({ coin: 'BTC', interval: '1h', to: '15m' }, null, past)
  expect(to15.past).toEqual({ coin: 'BTC', interval: '15m', end: past.end + 45 * M })
  seedReach('BTC', '15m', m15.slice(-5000), NOW, true)
  const win15 = windowOf({ coin: 'BTC', interval: '15m', candles: m15.slice(-300) }, to15.past, { n: 80 })
  const right15 = win15.candles[win15.candles.length - 1 - win15.back] as Candle
  expect(right15.t + M15).toBe(past.end + H)
  expect(win15.isShort).toBe(false)
  // And back: 4h to 1h ends on the last hour of the 4h candle.
  expect(keepOnSwitch({ coin: 'BTC', interval: '4h', to: '1h' }, null, { coin: 'BTC', interval: '4h', end: right4.t }).past).toEqual({ coin: 'BTC', interval: '1h', end: right4.t + 3 * H })
})
