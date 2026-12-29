// A mark or a layer the member cannot see is not reported as simply drawn: prices off the scale come with the view that
// shows them, and a time that has not come gets no place on today's candle.

import { expect, test } from 'claude-code/testing'

import { mountAt, svgOf } from './fixtures-d'
import { D, H, LONG, desk, noisy, rowsOf } from './fixtures-pb'
import type { Desk } from './fixtures-pb'
import { NOW } from './fixtures'
import { fmtMark } from '../hooks/marks'

const cs = noisy(0.004, 600)
const near = cs.slice(-120)
const [low, high] = [Math.min(...near.map(c => c.l)), Math.max(...near.map(c => c.h))]
const cut = (x: number) => Number(x.toPrecision(5))
/** Whether the picture shows this price's tag on the scale at the right. */
const hasTag = (svg: string, p: number) => svg.includes(`>${fmtMark(p)}<`)

test('a level, a zone and a fib off the prices shown: said with the view that shows them, and that view does; a near one is only drawn', LONG, async ($, on) => {
  const d = await desk($, on, { candles: () => rowsOf(cs, H) })
  await d.cmd('lab-chart', 'btc 1h')
  const pane = await mountAt($, 'desktop', 110, 34)
  await svgOf(pane)
  const far = cut(high + (high - low))
  const farther = cut(high + (high - low) * 2)
  const under = cut(low - (high - low))
  // The tool: two over, one under, one inside.
  const inside = cut((low + high) / 2)
  const text = await d.tool('chart', { marks: [{ price: inside, label: 'mid' }, { price: far, label: 'top' }, { price: farther, to: cut(farther * 1.01), label: 'supply' }, { price: under, label: 'low' }] })
  expect(hasTag(await svgOf(pane), far)).toBe(false)
  const clause = text.split('\n').find(l => /above the prices shown/.test(l)) ?? ''
  for (const p of [far, farther, under]) expect(clause).toContain(fmtMark(p))
  expect(clause).not.toContain(fmtMark(inside))
  const view = /view "(prices [\d.]+ to [\d.]+)"/.exec(clause)?.[1]
  expect(view).toBeDefined()
  expect(await d.tool('chart', { view })).toMatch(/set by hand/)
  const shown = await svgOf(pane)
  for (const p of [far, under]) expect([p, hasTag(shown, p)]).toEqual([p, true])
  // Set by hand and all in view: nothing left to say.
  expect(await d.tool('chart', { marks: [{ price: cut(far * 0.9999) }] })).not.toMatch(/prices shown/)
  await d.tool('chart', { view: 'fit' })
  await d.tool('chart', { clear_marks: true })
  // Typed: the printed command runs as it stands.
  expect(await d.cmd('lab-mark', `${inside} mid`)).not.toMatch(/prices shown/)
  const typed = await d.cmd('lab-mark', `${far} far away`)
  const line = /\/lab-chart (prices [\d.]+ to [\d.]+) shows it/.exec(typed)?.[1]
  expect(line).toBeDefined()
  expect(await d.cmd('lab-chart', line ?? '')).toMatch(/set by hand/)
  expect(hasTag(await svgOf(pane), far)).toBe(true)
  await pane.unmount()
})

test('a note, a plan and a layer for a time to come: the note is not drawn on today, the plan says it counts from now, the layer that it waits', LONG, async ($, on) => {
  const d: Desk = await desk($, on, { candles: () => rowsOf(cs, H) })
  await d.cmd('lab-chart', 'btc 1h')
  const day = (t: number) => new Date(t).toISOString().slice(0, 16)
  const note = await d.tool('chart', { marks: [{ time: day(NOW + 30 * D), label: 'Fed meeting' }] })
  expect(note).toMatch(/has not come yet/)
  expect(note.split('\n').find(l => l.startsWith('Marks:')) ?? '').not.toMatch(/Fed meeting/)
  // Now and the hour that is running are no time to come.
  expect(await d.tool('chart', { marks: [{ time: day(NOW - 60_000), label: 'here' }] })).toMatch(/^Marks: .*here/m)
  const last = (cs.at(-1) as { c: number }).c
  const plan = { kind: 'plan', price: last, stop: cut(last * 0.98), take: cut(last * 1.04) }
  expect(await d.tool('chart', { marks: [{ ...plan, time: day(NOW + 8 * D) }] })).toMatch(/has not come yet, so it counts from now/)
  expect(await d.tool('chart', { marks: [{ ...plan, stop: cut(last * 0.97) }] })).not.toMatch(/has not come/)
  const layer = await d.tool('chart', { layers: [{ name: 'fed', spans: [{ from: day(NOW + 30 * D), to: day(NOW + 31 * D) }] }, { name: 'past', pins: [{ time: day(NOW - D), dir: 'up' }] }] })
  expect(layer).toMatch(/fed: nothing to see yet/)
  expect(layer).not.toMatch(/past: nothing|past[^.]*: nothing/)
})
