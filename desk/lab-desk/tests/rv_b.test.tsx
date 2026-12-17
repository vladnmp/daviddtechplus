// Review 2 (scratch): the pane and chart_read, through the engine.
import { expect, test } from 'claude-code/testing'

import type { Candle } from '../types'
import { reachReset } from '../hooks/reach'
import { CHART_TOOL_NAME, READ_TOOL_NAME, TEST_TOOL_NAME } from '../hooks/register'
import { testListReset } from '../hooks/testlist'
import { quietEnd, seriesOf, settled, typed } from './fixtures-c'
import { colsOf, deskD, menuOf, mountAt, textsOf } from './fixtures-d'

const fresh = () => {
  reachReset()
  testListReset()
}

test('RV-B1 chart_read says the readings the member sees over the chart while looking back', { timeoutMs: 180_000 }, async ($, on) => {
  fresh()
  const w = await deskD($, on, 'desktop', 'BTC 15m', { series: quietEnd })
  // The newest 900 candles all fall, so the test's trades are older than the chart: the chart moves to the newest one.
  await $.tool.call({ tool: TEST_TOOL_NAME, enter: 'close > open', hold: 2 } as never)
  await settled(() => w.reads.some(r => r.interval === '15m' && r.asked > 4000))
  const pane = await mountAt($, 'desktop', colsOf(1400), 34)
  const texts = await textsOf(pane)
  expect(texts.some(t => /^Looking back: /.test(t))).toBe(true)
  const tiles = texts.map(t => t.replace(/\u00a0/g, ' ').trim()).filter(t => /^(Trend|Mood|Range) \S/.test(t))
  expect(tiles.join(' | ')).toMatch(/Trend .* \| Mood .* \| Range /)
  const read = String((await $.tool.call({ tool: READ_TOOL_NAME, candles: 3 } as never)).result ?? '')
  const line = read.split('\n').find(l => l.startsWith('Readings over the chart')) ?? ''
  expect(line).not.toBe('')
  // Each reading the pane shows ("Trend Falling") is the one chart_read names.
  const said = [...line.matchAll(/(Trend|Mood|Range) ([^,]+), because/g)].map(m => `${m[1]} ${m[2]}`)
  expect({ pane: tiles.join(' | '), chart_read: said.join(' | ') }).toEqual({ pane: tiles.join(' | '), chart_read: tiles.join(' | ') })
  await pane.unmount()
})

test('RV-B3 after a new test the Trades menu opens on its newest trades, whatever page the last list was left on', { timeoutMs: 180_000 }, async ($, on) => {
  fresh()
  await deskD($, on)
  await $.tool.call({ tool: TEST_TOOL_NAME, enter: 'close > open', hold: 2 } as never)
  const pane = await mountAt($, 'desktop', colsOf(1400), 34)
  for (let k = 0; k < 2; k++) await pane.select({ key: 'trades', value: 'older' })
  expect((await menuOf(pane)).options.some(o => o.value === 'newer')).toBe(true)
  // Another idea, tested: its trades take the place of the last test's.
  const reply = String((await $.tool.call({ tool: TEST_TOOL_NAME, enter: 'close < open', hold: 3 } as never)).result ?? '')
  const total = Number(/(\d+) unseen trades/.exec(reply)?.[1])
  expect(total).toBeGreaterThan(60)
  const menu = await menuOf(pane)
  expect(menu.options[0]?.label.startsWith(`${total} trades`)).toBe(true)
  expect({ first: menu.rows[0]?.label.split(' · ')[0], newer: menu.options.some(o => o.value === 'newer') }).toEqual({ first: String(total), newer: false })
  await pane.unmount()
})

test('RV-B8 a layer of the AI\'s own named "test" does not bring the last test\'s list back', { timeoutMs: 180_000 }, async ($, on) => {
  fresh()
  await deskD($, on)
  await $.tool.call({ tool: TEST_TOOL_NAME, enter: 'close > open', hold: 2 } as never)
  await $.tool.call({ tool: CHART_TOOL_NAME, remove_layers: ['test'] } as never)
  const pane = await mountAt($, 'desktop', colsOf(1400), 34)
  expect(await pane.find({ type: 'Select', key: 'trades' })).toBeUndefined()
  const k = seriesOf('1h').at(-20) as Candle
  await $.tool.call({ tool: CHART_TOOL_NAME, layers: [{ name: 'test', pins: [{ time: new Date(k.t).toISOString(), dir: 'up', label: 'mine' }] }] } as never)
  const read = String((await $.tool.call({ tool: READ_TOOL_NAME, candles: 1 } as never)).result ?? '')
  const menu = await pane.find({ type: 'Select', key: 'trades' })
  expect({ read: read.split('\n').filter(l => /^Newest test trade/.test(l)), menu: ((menu?.props?.options ?? []) as { label: string }[]).slice(0, 3).map(o => o.label) }).toEqual({ read: [], menu: [] })
  await pane.unmount()
})
