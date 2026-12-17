// Review 2 (scratch): reach cache and pick proofs, factories called on their own.
import { expect, test } from 'claude-code/testing'

import type { Candle } from '../types'
import { REACH_FAILED, fillReach, makeEarlier, reachReset, reachStatus, seedReach } from '../hooks/reach'
import { makePickTrade, putTestList, rowKey, testListReset } from '../hooks/testlist'
import { textWidth } from '../hooks/tester'
import { M, NOW, listOn, plain, reader, recorder } from './fixtures-c'

const M15 = 15 * M
const all15 = plain(6000, M15)
const live15 = all15.slice(-300)

test('RV-A1 a test run in practice seeds the cache as not whole; a full read later must make it whole, and Earlier must end with the reach words', async () => {
  reachReset()
  // An hour ago, in practice 400 candles back, a test read Hyperliquid's 5,000 candles (cut at the replay point).
  const then = NOW - 4 * M15
  const practiceRead = all15.filter(k => k.t >= then - 5000 * M15 && k.t + M15 <= then - 400 * M15)
  seedReach('BTC', '15m', practiceRead, then, false)
  const io = reader(() => all15)
  const rec = recorder()
  // Practice is over; the member presses Earlier on the live chart: the one full read runs.
  const st = await fillReach(io, 'BTC', '15m', live15)
  expect(io.reads.length).toBe(1)
  expect(st.count).toBe(5000)
  // Everything Hyperliquid has is at hand now.
  const isAll = reachStatus('BTC', '15m')?.isAll
  const earlier = makeEarlier({ ...io, ...rec })
  let end: number | null = null
  let got = ''
  for (let k = 0; k < 200; k++) {
    got = await earlier({ coin: 'BTC', interval: '15m', live: live15, end, n: 80, page: 53 })
    if (got !== 'moved') break
    end = (rec.state.past as { end: number }).end
  }
  expect({ isAll, got, toast: rec.state.toasts.at(-1), reads: io.reads.length }).toEqual({ isAll: true, got: 'end', toast: 'That is all 5,000 candles of 15m, about 7 weeks. 1h goes back about 7 months.', reads: 1 })
})

test('RV-A2 a pick whose read of older candles failed must not say the trade is older than the chart can show', async () => {
  reachReset()
  testListReset()
  const list = listOn(all15.slice(0, 5700), '15m', 5, { hold: 2, gap: 5 })
  putTestList(list)
  const io = reader(() => all15)
  io.state.isDown = true
  const rec = recorder()
  const pick = makePickTrade({ ...io, ...rec })
  const row = list.rows[4] as (typeof list.rows)[number]
  // The trade is 300 candles before the chart's own: well inside the 5,000 Hyperliquid has.
  expect(row.t).toBeGreaterThan((all15[1000] as Candle).t)
  await pick(rowKey(row), { coin: 'BTC', interval: '15m', live: live15, n: 80, pick: null })
  expect(io.reads.length).toBe(1)
  expect(rec.state.toasts.join(' | ')).not.toMatch(/older than the chart can show/)
})

test('RV-A7 the picture\'s drop line fits its quarter of the width without being cut', () => {
  const room = (720 - 48) / 4
  for (const s of ['−8.4% to −9.9% if reshuffled', '−5.3% to −12% if reshuffled', '−10% to −100% if reshuffled', 'about −8.4% if reshuffled']) expect(`${s} ${Math.round(textWidth(s, 12))}<=${room}: ${textWidth(s, 12) <= room}`).toBe(`${s} ${Math.round(textWidth(s, 12))}<=${room}: true`)
})
