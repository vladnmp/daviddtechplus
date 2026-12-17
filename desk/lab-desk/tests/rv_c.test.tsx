// Review 2 (scratch), batch C.
import { expect, test } from 'claude-code/testing'

import { makeEarlier, reachReset, reachStatus, seedReach } from '../hooks/reach'
import { CHART_TOOL_NAME, READ_TOOL_NAME, TEST_TOOL_NAME } from '../hooks/register'
import { testListReset } from '../hooks/testlist'
import { M, NOW, plain, recorder, settled, typed } from './fixtures-c'
import { colsOf, deskD, menuOf, mountAt, svgOf, wordsOf } from './fixtures-d'

const fresh = () => {
  reachReset()
  testListReset()
}
const call = async ($: { tool: { call: (i: never) => Promise<{ result?: unknown }> } }, input: Record<string, unknown>) => String((await $.tool.call(input as never)).result ?? '')

test('RV-C3 practice started after a live test: chart_read and the saved chart say nothing past the replay point', { timeoutMs: 180_000 }, async ($, on) => {
  fresh()
  const w = await deskD($, on, 'desktop', 'BTC 1h')
  await call($, { tool: TEST_TOOL_NAME, enter: 'close > open', hold: 2 })
  await call($, { tool: CHART_TOOL_NAME, replay: '120' })
  const read = await call($, { tool: READ_TOOL_NAME, candles: 1, trades: true })
  const at = Date.parse(`${/it is (\d{4}-\d\d-\d\d \d\d:\d\d) UTC on the chart/.exec(read)?.[1]?.replace(' ', 'T')}:00Z`)
  expect(Number.isFinite(at)).toBe(true)
  const rows = read.split('\n').filter(l => /^\d+,\d{4}-/.test(l))
  expect(rows.length).toBeGreaterThan(0)
  const late = rows.filter(l => Date.parse(`${l.split(',')[2]}:00Z`) + 3_600_000 > at)
  expect(late).toEqual([])
  expect(read.split('\n').filter(l => /^(Drop range|Picked trade|Looking back)/.test(l))).toEqual([])
  const pane = await mountAt($, 'desktop', colsOf(1400), 34)
  expect(await pane.find({ type: 'Select', key: 'trades' })).toBeUndefined()
  await pane.unmount()
  await call($, { tool: CHART_TOOL_NAME, save: true })
  const svgName = [...w.files.keys()].find(k => /btc_1h_\d{4}-\d\d-\d\d_\d{4}\.svg$/.test(k)) ?? ''
  const desc = /<desc>([^<]*)<\/desc>/.exec(w.files.get(svgName) ?? '')?.[1] ?? ''
  expect(desc).not.toBe('')
  // The words inside the saved file name the last close shown in practice, as chart_read's replay line does.
  const shown = /close ([\d,.]+)\)/.exec(read.split('\n').find(l => /^Bar replay is on/.test(l)) ?? '')?.[1] ?? '?'
  expect(desc).toContain(`last ${shown}`)
})

test('RV-C5 a picked trade does not stay drawn after its layer is taken off the chart', { timeoutMs: 180_000 }, async ($, on) => {
  fresh()
  await deskD($, on, 'desktop', 'BTC 1h')
  await call($, { tool: TEST_TOOL_NAME, enter: 'close > open', hold: 2 })
  const pane = await mountAt($, 'desktop', colsOf(1400), 34)
  const menu = await menuOf(pane)
  const row = menu.rows[28] as { value: string; label: string }
  await pane.select({ key: 'trades', value: row.value })
  expect(wordsOf(await svgOf(pane))).toMatch(new RegExp(`Trade ${row.label.split(' · ')[0]} · in `))
  await call($, { tool: CHART_TOOL_NAME, remove_layers: ['test'] })
  const words = wordsOf(await svgOf(pane))
  const read = await call($, { tool: READ_TOOL_NAME, candles: 1 })
  expect({ drawn: /Trade \d+ · in /.test(words), menu: (await pane.find({ type: 'Select', key: 'trades' })) !== undefined, read: read.split('\n').filter(l => /^Picked trade/.test(l)) }).toEqual({ drawn: false, menu: false, read: [] })
  await pane.unmount()
})

test('RV-C6 after a test run in practice, Earlier at the oldest candle ends with the reach words (the clock moving on)', async () => {
  reachReset()
  const M15 = 15 * M
  const all15 = plain(6000, M15)
  const live15 = all15.slice(-300)
  const then = NOW - 40 * M15
  seedReach('BTC', '15m', all15.filter(k => k.t >= then - 5000 * M15 && k.t + M15 <= then - 400 * M15), then, false)
  let clock = NOW
  const reads: number[] = []
  const io = { now: async () => clock, read: async (_c: string, _i: string, from: number, to: number) => (reads.push(from), all15.filter(k => k.t >= from && k.t <= to).slice(-5000)) }
  const rec = recorder()
  const earlier = makeEarlier({ ...io, ...rec })
  let end: number | null = null
  const got: string[] = []
  for (let k = 0; k < 200; k++) {
    // A press a minute... each press comes one candle later.
    clock += M15
    const did = await earlier({ coin: 'BTC', interval: '15m', live: live15, end, n: 80, page: 53 })
    await settled(() => true, 1)
    if (did !== 'moved') {
      got.push(did)
      if (got.length >= 3) break
    } else end = (rec.state.past as { end: number }).end
  }
  // The stretch said grows with the clock (the test's runs on two days with the chart's own candles standing still).
  expect({ got, reads: reads.length, isAll: reachStatus('BTC', '15m')?.isAll, toast: (rec.state.toasts.at(-1) ?? '').replace(/about \d weeks/, 'about N weeks') }).toEqual({ got: ['end', 'end', 'end'], reads: 1, isAll: true, toast: 'That is all 5,000 candles of 15m, about N weeks. 1h goes back about 7 months.' })
})

test('RV-C7 a looked-back place comes back to the same candle after 15m, 1h, 15m', { timeoutMs: 180_000 }, async ($, on) => {
  fresh()
  const w = await deskD($, on, 'desktop', 'BTC 15m')
  const pane = await mountAt($, 'desktop', colsOf(1400), 34)
  await pane.press({ key: 'earlier' })
  await settled(() => w.reads.some(r => r.interval === '15m' && r.asked > 4000))
  await pane.press({ key: 'earlier' })
  const at = async () => (await call($, { tool: READ_TOOL_NAME, candles: 1 })).split('\n').find(l => /^Looking back/.test(l)) ?? ''
  const before = await at()
  expect(before).not.toBe('')
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const mid = await at()
  await $.command.run(typed('lab-chart', 'BTC 15m'))
  await settled(() => false, 20)
  const t = (line: string) => Date.parse(`2026 ${/up to (\d+ \w{3} \d\d:\d\d)/.exec(line)?.[1]} UTC`)
  const after = await at()
  // On 1h the view ended with the hour that holds the 15m candle; back on 15m it ends inside that same hour, never later.
  const hourEnd = Math.floor(t(before) / 3_600_000) * 3_600_000 + 45 * 60_000
  expect({ mid: mid !== '', before, after, isInsideTheHour: t(after) <= hourEnd }).toEqual({ mid: true, before, after, isInsideTheHour: true })
  await pane.unmount()
})
