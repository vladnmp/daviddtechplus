// Review 2 (scratch), batch E: runs on 1.5.4 and 1.5.5 alike.
import { expect, test } from 'claude-code/testing'

import { SWARM_TOOL_NAME, TEST_TOOL_NAME } from '../hooks/register'
import { colsOf, deskD, mountAt, svgOf, wordsOf } from './fixtures-d'

const call = async ($: { tool: { call: (i: never) => Promise<{ result?: unknown }> } }, input: Record<string, unknown>) => String((await $.tool.call(input as never)).result ?? '')

test('RV-E1 with a test and a Swarm run both on the chart, the Trades menu reaches the trades of both (a last row shows the other list)', { timeoutMs: 180_000 }, async ($, on) => {
  const w = await deskD($, on, 'desktop', 'BTC 1h')
  // The test's trades all hold 2 candles, the Swarm's 5: how a row closed tells whose trade it is.
  await call($, { tool: TEST_TOOL_NAME, enter: 'close > open', hold: 2 })
  // A minute later the Swarm runs.
  await w.clock.advance(61_000)
  const swarm = await call($, { tool: SWARM_TOOL_NAME, rules: ['close < open hold 5', 'close < open hold 6', 'close < open hold 7'], coin: 'BTC', interval: '1h' })
  const pane = await mountAt($, 'desktop', colsOf(1400), 34)
  const legend = wordsOf(await svgOf(pane))
  const rowsNow = async () => (((await pane.find({ type: 'Select', key: 'trades' }))?.props?.options ?? []) as { value: string; label: string }[])
  // The menu lists the newer run's trades (the Swarm's), and its last row shows the test's list in their place.
  const first = await rowsNow()
  const other = first.find(o => /^Test trades \(\d+\)$/.test(o.label))
  expect(other?.value).toBe('list:test')
  await pane.select({ key: 'trades', value: 'list:test' })
  const second = await rowsNow()
  const trades = (rows: { value: string; label: string }[]) => rows.filter(o => /^\d+:\d+:\d+$/.test(o.value)).map(o => o.label)
  expect({
    bothDrawn: /Past test trades/.test(legend) && /Past Swarm trades/.test(legend),
    saysTrades: /in Trades above the chart/.test(swarm),
    swarmRows: trades(first).some(l => /after [567] candles/.test(l)) && !trades(first).some(l => /after 2 candles/.test(l)),
    testRows: trades(second).some(l => /after 2 candles/.test(l)) && !trades(second).some(l => /after [567] candles/.test(l)),
    // The way back is the same row the other way; no trade is picked and the chart stays where it was.
    back: second.some(o => o.value === 'list:swarm' && /^Swarm trades \(\d+\)$/.test(o.label)),
    picked: String((await pane.find({ type: 'Select', key: 'trades' }))?.props?.value ?? ''),
    legend: wordsOf(await svgOf(pane)) === legend,
  }).toEqual({ bothDrawn: true, saysTrades: true, swarmRows: true, testRows: true, back: true, picked: 'none', legend: true })
  // The header drops the choice: the newest run's list again.
  await pane.select({ key: 'trades', value: 'none' })
  expect(trades(await rowsNow()).some(l => /after 2 candles/.test(l))).toBe(false)
  // With the test's list chosen, a new Swarm run brings the menu back to its own trades (the ones its reply speaks of).
  await pane.select({ key: 'trades', value: 'list:test' })
  await w.clock.advance(61_000)
  await call($, { tool: SWARM_TOOL_NAME, rules: ['close < open hold 5', 'close < open hold 6', 'close < open hold 7'], coin: 'BTC', interval: '1h' })
  expect(trades(await rowsNow()).some(l => /after 2 candles/.test(l))).toBe(false)
  expect((await rowsNow()).some(o => o.value === 'list:test')).toBe(true)
  await pane.unmount()
})
