// The narrow desktop pane (under 480 px, 1.5.5, stream D): the three pickers in fewer words, the readings on one line,
// the Trades picker on the chart bar's own row, and the room the pane gives its chart counted from the rows it draws.

import { expect, test } from 'claude-code/testing'

import { TEST_TOOL_NAME, shortReading } from '../hooks/register'
import { colsOf, deskD, menuOf, mountAt, paneHeight, pxOf, rowsOf, textOf, all } from './fixtures-d'
import type { Node } from './fixtures-d'

const ROW_PX = 21
/** The chart's smallest height in the desktop pane: 200 px of candles and its own frame. */
const SMALLEST = 254

test('three pickers on one row under 480: "Time" and "Show" name them in fewer words; wider, the full names', { timeoutMs: 120_000 }, async ($, on) => {
  await deskD($, on)
  for (const px of [400, 440, 479]) {
    const pane = await mountAt($, 'desktop', colsOf(px), 34)
    const tree = (await pane.drawn()) as Node
    const labels = all(tree, n => n.type === 'Select').map(n => String(n.props.label))
    expect([px, labels]).toEqual([px, ['Coin', 'Time', 'Show']])
    // The timeframe is said as on the chart ("1h"), so the picker stays small.
    const time = all(tree, n => n.type === 'Select' && n.props.key === 'interval')[0] as Node
    expect((time.props.options as { value: string; label: string }[]).every(o => o.label === o.value)).toBe(true)
    expect([px, rowsOf(tree, 'pickers', pxOf(colsOf(px)))]).toEqual([px, 1])
    await pane.unmount()
  }
  // A pane narrower than that wraps them, never cuts them; from 480 px the full names are back.
  const tight = await mountAt($, 'desktop', colsOf(320), 34)
  expect(rowsOf((await tight.drawn()) as Node, 'pickers', pxOf(colsOf(320)))).toBe(2)
  await tight.unmount()
  const wide = await mountAt($, 'desktop', colsOf(720), 34)
  const names = all((await wide.drawn()) as Node, n => n.type === 'Select').map(n => String(n.props.label))
  expect(names).toEqual(['Coin', 'Broker', 'Timeframe', 'Show on chart'])
  await wide.unmount()
})

test('tiles on one line: under 480 px each reading is said in fewer words and the three share a line', { timeoutMs: 120_000 }, async ($, on) => {
  expect(shortReading('Calm (RSI 54)')).toBe('Calm')
  expect(shortReading('Very strong (RSI 71)')).toBe('Very strong')
  expect(shortReading('In the top third')).toBe('Top third')
  expect(shortReading('In the bottom third')).toBe('Bottom third')
  expect(shortReading('In the middle')).toBe('Middle')
  expect(shortReading('Up ▲')).toBe('Up ▲')
  expect(shortReading('Sideways')).toBe('Sideways')
  await deskD($, on)
  for (const px of [320, 360, 400]) {
    const pane = await mountAt($, 'desktop', colsOf(px), 34)
    const text = all((await pane.drawn()) as Node, n => n.type === 'Text').map(textOf).find(t => /^Trend/.test(t) && /Range/.test(t)) ?? ''
    expect(text).toMatch(/^Trend\u00a0\S.*\u00a0\u00a0 Mood\u00a0\S.*\u00a0\u00a0 Range\u00a0\S/)
    expect(text).not.toMatch(/RSI|In the/)
    // One line of 14 px text (6.8 px a character) inside the pane.
    expect([px, text.length * 6.8 <= pxOf(colsOf(px))]).toEqual([px, true])
    await pane.unmount()
  }
  // Wider, the readings say it all: the RSI number and "In the top third".
  const wide = await mountAt($, 'desktop', colsOf(720), 34)
  const words = all((await wide.drawn()) as Node, n => n.type === 'Text').map(textOf).join(' | ')
  expect(words).toMatch(/\(RSI \d+\)/)
  expect(words).toMatch(/In the (top third|bottom third|middle)/)
  await wide.unmount()
})

test('around budget matches the rows drawn at 320/360/400: the chart takes the room the rows around it leave, no more', { timeoutMs: 180_000 }, async ($, on) => {
  await deskD($, on)
  const measure = async (px: number, rows: number, act?: (m: Awaited<ReturnType<typeof mountAt>>) => Promise<void>) => {
    const pane = await mountAt($, 'desktop', colsOf(px), rows)
    if (act) await act(pane)
    const tree = (await pane.drawn()) as Node
    const width = pxOf(colsOf(px))
    const out = { total: paneHeight(tree, width), chart: Number((await pane.find({ type: 'Svg' }))?.props?.height ?? 0), bar: rowsOf(tree, 'chart-bar', width), tree }
    if (act) await pane.press({ key: 'now' })
    await pane.unmount()
    return out
  }
  for (const state of ['plain', 'trades', 'picked'] as const) {
    if (state === 'trades') await $.tool.call({ tool: TEST_TOOL_NAME, enter: 'close > open', hold: 2 } as never)
    const act = state === 'picked' ? async (m: Awaited<ReturnType<typeof mountAt>>) => m.select({ key: 'trades', value: (await menuOf(m)).rows[20]?.value ?? 'newest' }) : undefined
    for (const px of [320, 360, 400]) {
      const short = await measure(px, 34, act)
      const tall = await measure(px, 50, act)
      // Everything drawn fits the pane's height, and (where the chart is over its smallest size) fills it to within
      // a row or two of words: a row the budget forgot would push the foot out, one it counted twice would leave a gap.
      const isSmallest = short.chart <= SMALLEST
      expect([state, px, tall.total <= 50 * ROW_PX, tall.total >= 50 * ROW_PX - 60]).toEqual([state, px, true, true])
      // 34 rows at 320 px with a trade picked is more than the pane holds: the chart keeps its smallest size and the
      // foot scrolls. Every other state fits.
      if (!(state === 'picked' && px === 320)) expect([state, px, short.total <= 34 * ROW_PX]).toEqual([state, px, true])
      if (!isSmallest) expect([state, px, short.total >= 34 * ROW_PX - 60]).toEqual([state, px, true])
      // 16 more rows of pane are 16 more rows of chart.
      if (!isSmallest) expect([state, px, tall.chart - short.chart]).toEqual([state, px, 16 * ROW_PX])
      // The Trades picker shares the chart bar's row while no trade is picked (its count said in fewer words).
      if (state === 'trades') expect([px, short.bar]).toEqual([px, 1])
      if (state === 'trades') {
        const menu = all(short.tree, n => n.type === 'Select' && n.props.key === 'trades')[0] as Node
        const head = (menu.props.options as { value: string; label: string }[])[0]?.label ?? ''
        expect([px, /^\d+( trades)?( · \d+ won)?$/.test(head)]).toEqual([px, true])
      }
    }
  }
  // The chart at 400 px by 34 rows is taller than 1.5.4 drew it (295 px there).
  const at400 = await measure(400, 34)
  expect(at400.chart).toBeGreaterThanOrEqual(295 + 60)
})
