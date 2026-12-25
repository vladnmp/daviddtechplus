// Timeframes as one-press buttons (1.5.5, stream D): from 900 px the desktop pane shows them as buttons between the
// Coin and Show pickers, where seven of them fit; below that, and when they would not fit, the Timeframe picker.

import { expect, test } from 'claude-code/testing'

import { TIMEFRAME_BUTTONS_FROM, timeframeRow } from '../hooks/register'
import { settled, typed } from './fixtures-c'
import { all, colsOf, deskD, mountAt, pxOf, rowsOf } from './fixtures-d'
import type { Mounted, Node } from './fixtures-d'

const ivButtons = async (m: Mounted) => (await m.findAll({ type: 'Button' })).filter(b => /^iv-/.test(String(b.props.key)))

test('buttons at 900 and up: the six timeframes, the chart\'s own lit, one press switches', { timeoutMs: 120_000 }, async ($, on) => {
  const w = await deskD($, on)
  for (const px of [905, 1100, 1400]) {
    expect(pxOf(colsOf(px))).toBeGreaterThanOrEqual(TIMEFRAME_BUTTONS_FROM)
    const pane = await mountAt($, 'desktop', colsOf(px), 34)
    const buttons = await ivButtons(pane)
    expect([px, buttons.map(b => b.props.label)]).toEqual([px, ['5m', '15m', '1h', '4h', '1d', '1w']])
    expect(buttons.filter(b => b.props.variant === 'primary').map(b => b.props.label)).toEqual(['1h'])
    expect(await pane.find({ type: 'Select', key: 'interval' })).toBeUndefined()
    // They sit between the Coin and Show pickers, on the pickers' own row.
    const tree = (await pane.drawn()) as Node
    const row = all(tree, n => n.type === 'Box' && n.props.key === 'pickers')[0] as Node
    expect((row.children as Node[]).map(k => String(k.props.key))).toEqual(['coin', 'broker', 'timeframes', 'show'])
    expect(rowsOf(tree, 'pickers', pxOf(colsOf(px)))).toBe(1)
    await pane.unmount()
  }
  const pane = await mountAt($, 'desktop', colsOf(1400), 34)
  const asked = w.reads.length
  await pane.press({ key: 'iv-4h' })
  await settled(() => w.reads.length > asked)
  expect(w.reads.at(-1)?.interval).toBe('4h')
  expect((await ivButtons(pane)).filter(b => b.props.variant === 'primary').map(b => b.props.label)).toEqual(['4h'])
  await pane.unmount()
})

test('7 buttons on a 1m chart or the Select when they do not fit', { timeoutMs: 120_000 }, async ($, on) => {
  await deskD($, on)
  await $.command.run(typed('lab-chart', 'BTC 1m'))
  const pane = await mountAt($, 'desktop', colsOf(1400), 34)
  const buttons = await ivButtons(pane)
  expect(buttons.map(b => b.props.label)).toEqual(['5m', '15m', '1h', '4h', '1d', '1w', '1m'])
  expect(buttons.filter(b => b.props.variant === 'primary').map(b => b.props.label)).toEqual(['1m'])
  await pane.unmount()
  // The row is counted for seven buttons whether the chart has six or seven, so the pickers never jump when 1m comes.
  const six = ['5m', '15m', '1h', '4h', '1d', '1w']
  const seven = [...six, '1m']
  expect(timeframeRow(1400, 98, 218, six).px).toBeGreaterThanOrEqual(timeframeRow(1400, 98, 218, seven).px)
  expect(timeframeRow(1400, 98, 218, six).isButtons).toBe(true)
  expect(timeframeRow(900, 98, 218, seven).isButtons).toBe(true)
  // Pickers too wide to leave the buttons their room: the Timeframe picker instead, never a wrapped row.
  const room = timeframeRow(900, 0, 0, seven).px
  expect(timeframeRow(900, 300, 900 - 300 - room - 32, seven).isButtons).toBe(true)
  expect(timeframeRow(900, 300, 900 - 300 - room - 31, seven).isButtons).toBe(false)
  expect(timeframeRow(undefined, 98, 218, seven).isButtons).toBe(false)
})

test('Select below 900: the Timeframe picker as before, its words in full', { timeoutMs: 120_000 }, async ($, on) => {
  await deskD($, on)
  expect(timeframeRow(899, 98, 218, ['5m', '15m', '1h', '4h', '1d', '1w']).isButtons).toBe(false)
  for (const px of [720, 890]) {
    expect(pxOf(colsOf(px))).toBeLessThan(TIMEFRAME_BUTTONS_FROM)
    const pane = await mountAt($, 'desktop', colsOf(px), 34)
    expect(await ivButtons(pane)).toHaveLength(0)
    const picker = await pane.find({ type: 'Select', key: 'interval' })
    expect(picker?.props.label).toBe('Timeframe')
    expect((picker?.props.options as { value: string; label: string }[]).map(o => o.label)).toEqual(['5 minutes', '15 minutes', '1 hour', '4 hours', '1 day', '1 week'])
    await pane.unmount()
  }
  // The terminal keeps its five timeframe keys.
  const term = await mountAt($, 'terminal', 120, 30)
  const keys = (await ivButtons(term)).map(b => [b.props.label, b.props.hotkey])
  expect(keys).toEqual([['5m', '1'], ['15m', '2'], ['1h', '3'], ['4h', '4'], ['1d', '5']])
  await term.unmount()
})
