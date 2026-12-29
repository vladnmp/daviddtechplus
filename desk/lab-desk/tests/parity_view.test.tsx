// AI parity (1.5.5, stream P): the chart tool's view field presses the chart bar as the person does. Earlier, Later,
// Now, − and + through the tool leave the chart where the same presses in the pane leave it (the same chart_read words
// and the same picture), and a press that changes nothing says why in the reply, not in a toast.

import { expect, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

import { CHART_TOOL_NAME, NO_ZOOM, READ_TOOL_NAME } from '../hooks/register'
import { seriesOf, typed } from './fixtures-c'
import { colsOf, deskD, mountAt, svgOf } from './fixtures-d'
import type { Mounted } from './fixtures-d'

const chart = async ($: Engine, fields: Record<string, unknown>): Promise<string> => String((await $.tool.call({ tool: CHART_TOOL_NAME, ...fields } as never)).result ?? '')
const readText = async ($: Engine): Promise<string> => String((await $.tool.call({ tool: READ_TOOL_NAME } as never)).result ?? '')
/** What the person and their AI both see: chart_read's words and the picture. */
const state = async ($: Engine, pane: Mounted) => ({ read: await readText($), svg: await svgOf(pane) })
/** chart_read's once-a-session lines (what is new, the visit) said, so the reads after it compare like for like. */
const primed = async ($: Engine) => void (await readText($))

test('view earlier, later and now through the chart tool leave the chart as the bar\'s own presses do', { timeoutMs: 180_000 }, async ($, on) => {
  const w = await deskD($, on, 'desktop', 'BTC 15m')
  await primed($)
  const pane = await mountAt($, 'desktop', colsOf(1400), 34)
  const live = await state($, pane)
  // The person: Earlier twice, then Later.
  await pane.press({ key: 'earlier' })
  await pane.press({ key: 'earlier' })
  await pane.press({ key: 'later' })
  const pressed = await state($, pane)
  expect(pressed.read).toMatch(/\nLooking back: candles up to /)
  await pane.press({ key: 'now' })
  expect(await state($, pane)).toEqual(live)
  // Their AI: the same three presses, one call each, the pane drawn between them as it is for the person.
  const said: string[] = []
  for (const view of ['earlier', 'earlier', 'later']) {
    said.push(await chart($, { view }))
    await svgOf(pane)
  }
  expect(await state($, pane)).toEqual(pressed)
  expect(said[0]).toMatch(/^Moved one page back\.\nChart: BTC 15m/)
  expect(said[2]).toMatch(/^Moved one page on\.\nChart: BTC 15m, \d+ candles\.\nLooking back: candles up to /)
  // Now: the live chart again, said plainly; said again, it is live already.
  expect(await chart($, { view: 'now' })).toMatch(/^Back to the live chart\.\nChart: BTC 15m/)
  expect(await state($, pane)).toEqual(live)
  expect(await chart($, { view: 'now' })).toMatch(/^The chart is live already\./)
  // Later on the live chart changes nothing and says so in the reply, never in a toast.
  const toasts = w.toasts.length
  expect(await chart($, { view: 'later' })).toMatch(/^The chart is live\.\nChart: /)
  expect(w.toasts.length).toBe(toasts)
  await pane.unmount()
})

test('view earlier at the very first candle says the true reach in the reply (no toast), as the bar\'s toast says it', { timeoutMs: 180_000 }, async ($, on) => {
  const w = await deskD($, on, 'desktop', 'BTC 4h')
  const pane = await mountAt($, 'desktop', colsOf(1400), 34)
  const total = seriesOf('4h').length
  let reply = ''
  for (let k = 0; k < 14 && !/^That is all /.test(reply); k++) {
    reply = await chart($, { view: 'earlier' })
    await svgOf(pane)
  }
  expect(reply).toMatch(new RegExp(`^That is all ${total} candles of 4h, about \\d+ \\w+: every one there is\\.\\nChart: BTC 4h`))
  expect(w.toasts.some(t => /^That is all /.test(t))).toBe(false)
  // The pane's own press at the same place says the same words in its toast.
  await pane.press({ key: 'earlier' })
  expect(w.toasts.at(-1)).toBe(reply.split('\n')[0])
  await pane.unmount()
})

/** The picture after one press of + in the pane, kept for the next test (the same desk, from the same start). */
const zoomed: { pane?: string; read?: string } = {}

test('+ in the pane: the picture it draws', { timeoutMs: 180_000 }, async ($, on) => {
  await deskD($, on, 'desktop', 'BTC 1h')
  await primed($)
  const pane = await mountAt($, 'desktop', colsOf(1400), 34)
  const before = await svgOf(pane)
  await pane.press({ key: 'zoom-in' })
  zoomed.pane = await svgOf(pane)
  zoomed.read = await readText($)
  expect(zoomed.pane).not.toBe(before)
  await pane.unmount()
})

test('view zoom in through the chart tool draws the very picture + draws; the closest view says so in the reply', { timeoutMs: 180_000 }, async ($, on) => {
  const w = await deskD($, on, 'desktop', 'BTC 1h')
  await primed($)
  const pane = await mountAt($, 'desktop', colsOf(1400), 34)
  await svgOf(pane)
  expect(await chart($, { view: 'zoom in' })).toMatch(/^Zoomed in: bigger candles, fewer of them\.\nChart: BTC 1h/)
  expect(await svgOf(pane)).toBe(zoomed.pane)
  expect(await readText($)).toBe(zoomed.read)
  // In to the closest step, then once more: the bar's words, in the reply.
  let reply = ''
  for (let k = 0; k < 6 && !/^This is the closest /.test(reply); k++) {
    reply = await chart($, { view: 'zoom in' })
    await svgOf(pane)
  }
  // The zoom's last step; a count asked for goes closer still, and the reply says so.
  expect(reply).toMatch(/^This is the closest zoom in goes; "\d+ candles" goes closer\.\nChart: /)
  expect(w.toasts.some(t => t === 'This is the closest view.')).toBe(false)
  // Out again: more candles.
  expect(await chart($, { view: 'zoom out' })).toMatch(/^Zoomed out: more candles\./)
  await pane.unmount()
})

test('view in a terminal: earlier and later page as b and f do; zoom says the desktop has it; practice turns the bar off', { timeoutMs: 180_000 }, async ($, on) => {
  await deskD($, on, 'terminal', 'BTC 1h')
  await primed($)
  const term = await mountAt($, 'terminal', 120, 40)
  await term.press({ key: 'page-back' })
  const keyed = await readText($)
  expect(keyed).toMatch(/\nLooking back: candles up to /)
  await term.press({ key: 'last' })
  await term.find({ type: 'Text' })
  expect(await chart($, { view: 'earlier' })).toMatch(/^Moved one page back\./)
  expect(await readText($)).toBe(keyed)
  expect(await chart($, { view: 'zoom in' })).toMatch(new RegExp(`^${NO_ZOOM.replace(/[.']/g, m => `\\${m}`)}`))
  // Practice: the later candles stay hidden, so the chart bar is off; the place is kept as it was.
  await $.command.run(typed('lab-chart', 'practice 40'))
  const off = await chart($, { view: 'earlier' })
  expect(off).toMatch(/^Practice \(Replay\) is on: the later candles stay hidden, so the chart stands still and the Trades picker is off\.\n/)
  expect(off).not.toMatch(/Looking back/)
  await term.unmount()
})
