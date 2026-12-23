// What the live check of 1.5.6 in the real app found: an alert that is not set says so, practice draws no alert lines,
// and the last line under the chart keeps its whole height.

import { expect, mock, test } from 'claude-code/testing'

import { CHART_TOOL_NAME } from '../hooks/register'
import { NOW, PANE, engine, typed } from './fixtures'
import { colsOf, deskD, mountAt, paneHeight, pxOf } from './fixtures-d'

type Node = Parameters<typeof paneHeight>[0]
const ROW_PX = 21

test('a condition that is already true says that the alert is not set, on the closed candle and the forming one', { timeoutMs: 20000 }, async ($, on) => {
  engine(on)
  mock.clock(on, { now: NOW })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  for (const [ask, where] of [['SOL close > 1', 'at the 12:00 close'], ['SOL close > 1 forming', 'on the forming candle']] as const) {
    const said = (await $.command.run(typed('lab-alert', ask))).text ?? ''
    expect([ask, said.includes(`is already true ${where}`), said.includes('). The alert is not set. /lab-scan close > 1 on 1h')]).toEqual([ask, true, true])
  }
  expect((await $.command.run(typed('lab-alert', ''))).text ?? '').not.toContain('close > 1 on')
})

test('practice draws no alert line; back to live it is there again', { timeoutMs: 40000 }, async ($, on) => {
  const w = engine(on)
  mock.clock(on, { now: NOW })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  await $.command.run(typed('lab-alert', `BTC above ${Math.round(w.price('BTC') + 20)}`))
  const picture = async () => {
    const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
    const svg = String((await ui.find({ type: 'Svg' }))?.props?.source ?? '')
    await ui.unmount()
    return svg
  }
  expect((await picture()).includes('alert above')).toBe(true)
  await $.tool.call({ tool: CHART_TOOL_NAME, replay: '5' } as never)
  const inPractice = await picture()
  expect([inPractice.length > 1000, inPractice.includes('alert above')]).toEqual([true, false])
  await $.tool.call({ tool: CHART_TOOL_NAME, replay: 'off' } as never)
  expect((await picture()).includes('alert above')).toBe(true)
})

test('the plain pane leaves 40 px of its height free: with 36 the app cut the foot of the last line', { timeoutMs: 60000 }, async ($, on) => {
  await deskD($, on)
  for (const px of [400, 632, 790, 1100]) {
    const pane = await mountAt($, 'desktop', colsOf(px), 50)
    const total = paneHeight((await pane.drawn()) as Node, pxOf(colsOf(px)))
    await pane.unmount()
    expect([px, 50 * ROW_PX - total >= 40]).toEqual([px, true])
  }
})
