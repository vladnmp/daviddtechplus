// AI parity (1.5.5, stream P): the chart tool's trade field is the Trades picker and the Prev trade / Next trade keys.
// A trade picked by its number, the newest, a step back or on, a page of the picker and "none" through the tool leave
// the chart where the same pick or key leaves it (the same chart_read words, the same picture, the same picker).

import { expect, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

import { CHART_TOOL_NAME, READ_TOOL_NAME, TEST_TOOL_NAME } from '../hooks/register'
import { typed } from './fixtures-c'
import { colsOf, deskD, menuOf, mountAt, svgOf, textsOf } from './fixtures-d'
import type { Mounted } from './fixtures-d'

const chart = async ($: Engine, fields: Record<string, unknown>): Promise<string> => String((await $.tool.call({ tool: CHART_TOOL_NAME, ...fields } as never)).result ?? '')
const readText = async ($: Engine): Promise<string> => String((await $.tool.call({ tool: READ_TOOL_NAME } as never)).result ?? '')
const state = async ($: Engine, pane: Mounted) => ({ read: await readText($), svg: await svgOf(pane), menu: await menuOf(pane) })
/** A test on the chart with many trades, its list in the Trades picker; chart_read's once-a-session lines said. */
async function listed($: Engine): Promise<number> {
  const reply = String((await $.tool.call({ tool: TEST_TOOL_NAME, enter: 'close > open', hold: 2 } as never)).result ?? '')
  await readText($)
  return Number(/of the (\d+) unseen trades/.exec(reply)?.[1])
}

test('trade "<number>", newest, older and none through the chart tool are the Trades picker\'s own picks', { timeoutMs: 180_000 }, async ($, on) => {
  await deskD($, on)
  const total = await listed($)
  expect(total).toBeGreaterThan(90)
  const pane = await mountAt($, 'desktop', colsOf(1400), 34)
  await svgOf(pane)
  const live = await state($, pane)
  // The person picks Trade (total - 5) from the picker.
  const row = (await menuOf(pane)).rows[5] as { value: string; label: string }
  const no = Number(row.value.split(':')[2])
  expect(no).toBe(total - 5)
  await pane.select({ key: 'trades', value: row.value })
  const picked = await state($, pane)
  expect(picked.read).toMatch(new RegExp(`\\nPicked trade: Trade ${no} · `))
  await pane.press({ key: 'now' })
  expect(await state($, pane)).toEqual(live)
  // Their AI names the same trade by the number chart_read gives.
  const reply = await chart($, { trade: String(no) })
  expect(reply).toMatch(new RegExp(`^Chart: BTC 1h, \\d+ candles\\.\\n(?:Looking back: .+\\n)?[\\s\\S]*\\nPicked trade: Trade ${no} · `))
  expect(await state($, pane)).toEqual(picked)
  // Newest: the picker's "Newest trade".
  await pane.select({ key: 'trades', value: 'newest' })
  const newest = await state($, pane)
  await pane.press({ key: 'now' })
  await chart($, { trade: 'newest' })
  expect(await state($, pane)).toEqual(newest)
  // Older: the picker's next page, said in the reply.
  expect(await chart($, { trade: 'older' })).toMatch(/^Trades picker: page 2 of \d+, newest first\.\n/)
  // (The picked trade's own row stays first while its page is not shown.)
  expect((await menuOf(pane)).rows.some(r => r.label.startsWith(`${total - 30} · `))).toBe(true)
  // None: no trade picked, the chart where it is.
  expect(await chart($, { trade: 'none' })).toMatch(/^No trade picked now\.\n/)
  expect((await menuOf(pane)).value).toBe('none')
  // A number the list does not have changes nothing and says how many there are.
  const before = await state($, pane)
  expect(await chart($, { trade: String(total + 40) })).toMatch(new RegExp(`^No Trade ${total + 40} here: the list has ${total} trades\\. chart_read with trades: true lists them\\.\\n`))
  expect(await state($, pane)).toEqual(before)
  // No Swarm list here: said, nothing changed.
  expect(await chart($, { trade: 'swarm' })).toMatch(/^No Swarm list on this chart\.\n/)
  await pane.unmount()
})

test('trade prev and next through the chart tool step as the terminal\'s p and t keys do, the readout on the entry', { timeoutMs: 180_000 }, async ($, on) => {
  await deskD($, on, 'terminal', 'BTC 1h')
  const total = await listed($)
  const term = await mountAt($, 'terminal', 120, 30)
  await textsOf(term)
  for (let k = 0; k < 3; k++) await term.press({ key: 'trade-prev' })
  const keyed = await readText($)
  const keyedTexts = await textsOf(term)
  expect(keyedTexts.find(t => /^Trade \d+ of \d+ · /.test(t))?.startsWith(`Trade ${total - 2} of ${total} · `)).toBe(true)
  await term.press({ key: 'last' })
  await textsOf(term)
  for (let k = 0; k < 3; k++) {
    await chart($, { trade: 'prev' })
    await textsOf(term)
  }
  expect(await readText($)).toBe(keyed)
  expect(await textsOf(term)).toEqual(keyedTexts)
  // Next steps on toward the newest.
  expect(await chart($, { trade: 'next' })).toMatch(new RegExp(`\\nPicked trade: Trade ${total - 1} · `))
  await term.unmount()
})

test('a chart with no test trades says so with a runnable Next; practice turns the Trades picker off', { timeoutMs: 120_000 }, async ($, on) => {
  await deskD($, on)
  expect(await chart($, { trade: 'newest' })).toMatch(/^This chart has no test trades yet\.\n[^]*\nNext: \/lab-test BTC 1h rsi < 30\nMarket data: /)
  await listed($)
  await $.command.run(typed('lab-chart', 'practice 40'))
  expect(await chart($, { trade: '3' })).toMatch(/^Practice \(Replay\) is on: the later candles stay hidden, so the chart stands still and the Trades picker is off\./)
  expect(await readText($)).not.toMatch(/Picked trade/)
})
