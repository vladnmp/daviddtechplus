// The desktop pane with the chart that moves by hand in it (1.5.7): the real pane and the real module of the engine's
// test kit, a mouse for it, and what went over between the two. The module goes by this PC's clock, the hooks by the
// test's: run() moves both.
import type { On } from 'claude-code'
import type { Engine } from 'claude-code/testing'

import { CHART_TOOL_NAME, READ_TOOL_NAME } from '../hooks/register'
import type { Feed } from '../hooks/dragview'
import { rangeDesk, typed } from './fixtures-c'
import type { RangeWorld } from './fixtures-c'
import { all, colsOf, mountAt, textOf } from './fixtures-d'
import type { Mounted, Node } from './fixtures-d'

export type Drawn = { type: string; props: Record<string, any>; children?: unknown[]; text?: string }
export type HandPane = Mounted & {
  pointer: (e: Record<string, unknown>) => Promise<void>
  resize: (s: { columns: number; rows: number }) => Promise<void>
  advance: (ms: number) => Promise<void>
  post: (data: unknown) => Promise<void>
  setMotionReduced: (is: boolean) => Promise<void>
  setWindowFocused: (is: boolean) => Promise<void>
  drawn: (scope?: { in: string }) => Promise<unknown>
}

declare const setTimeout: (f: () => void, ms: number) => unknown
export const nap = (ms: number): Promise<void> => new Promise(r => setTimeout(() => r(), ms))
export const chartCall = async ($: Engine, fields: Record<string, unknown>): Promise<string> => String((await $.tool.call({ tool: CHART_TOOL_NAME, ...fields } as never)).result ?? '')
export const readText = async ($: Engine): Promise<string> => String((await $.tool.call({ tool: READ_TOOL_NAME } as never)).result ?? '')

/** A mouse event at a cell of the module's region, with the part of the cell the desktop app gives. */
export const point = (type: string, x: number, y = 8, button?: string): Record<string, unknown> => ({ type, x: Math.floor(x), y: Math.floor(y), ...(type === 'enter' || type === 'leave' ? {} : { fine: { x, y } }), ...(button ? { button } : {}) })

/** The desk on the range market with a chart open and the first-run guide skipped; `isFine`: the mouse was found fine in an earlier session. */
export async function handDesk($: Engine, on: On, chart = 'BTC 1h', isFine = true, opts: Parameters<typeof rangeDesk>[3] = {}): Promise<RangeWorld> {
  const w = await rangeDesk($, on, 'desktop', opts)
  w.store.set('drag.hints', 0)
  await $.command.run(typed('lab-chart', chart))
  const m = (await mountAt($, 'desktop', 94, 34)) as HandPane
  if (await m.find({ key: 'guide-skip' })) await m.press({ key: 'guide-skip' })
  if (isFine) await m.post({ k: 'fine' })
  await m.unmount()
  return w
}

/** The pane at `px` wide and `rows` tall with the module's region measured. */
export async function handPane($: Engine, px = 1000, rows = 40): Promise<HandPane> {
  const ui = (await mountAt($, 'desktop', colsOf(px), rows)) as HandPane
  await fitRegion(ui, px)
  return ui
}

/** The region as the app measures it: 8 px a cell across, 20 px a row. */
export async function fitRegion(ui: HandPane, px = 1000): Promise<void> {
  const c = await client(ui)
  if (c) await ui.resize({ columns: Math.floor(px / 8), rows: Number(c.props.height) })
  await nap(20)
}

export const client = async (ui: HandPane): Promise<Drawn | undefined> => (await ui.find({ type: 'Client' })) as Drawn | undefined
export const keyOf = async (ui: HandPane): Promise<string> => String((await client(ui))?.props.key ?? '')
/** What the module was handed with the last redraw. */
export const feedIn = async (ui: HandPane): Promise<Feed> => (await client(ui))?.props.props as Feed
export const boxes = async (ui: HandPane): Promise<Drawn[]> => (await ui.findAll({ type: 'Box', in: await keyOf(ui) })) as unknown as Drawn[]
/** The module's own words over the picture. */
export const wordsIn = async (ui: HandPane): Promise<string> => (await ui.findAll({ type: 'Text', in: await keyOf(ui) })).map(t => String(t.text ?? '')).join(' | ')
/** The line under the pickers. */
export const rowWords = async (ui: HandPane): Promise<string> => {
  const row = all((await ui.drawn()) as Node, n => n.type === 'Box' && n.props.key === 'hand-row')[0]
  return row ? all(row, n => n.type === 'Text').map(textOf).join(' ') : ''
}
/** A small plate of the module's (−, +, Now, Auto) by its word. */
export const plate = async (ui: HandPane, word: string): Promise<{ left: number; top: number }> => {
  const b = (await boxes(ui)).find(k => k.props.backgroundColor && String((k.children?.[0] as Drawn | undefined)?.children?.[0] ?? '').trim() === word)
  if (!b) throw new Error(`no plate ${word}`)
  return b.props as unknown as { left: number; top: number }
}

/** Both clocks go on. */
export async function run(w: RangeWorld, ui: HandPane, ms: number): Promise<void> {
  for (let t = 0; t < ms; t += 32) {
    await nap(32)
    await w.clock.advance(32)
    await ui.advance(32)
  }
}
/** The button goes down at `from` and the mouse to `to`, both in cells; it stays down. */
export async function pull(ui: HandPane, from: number, to: number, y = 8, steps = 8, yTo = y): Promise<void> {
  await ui.pointer(point('down', from, y, 'left'))
  for (let k = 1; k <= steps; k++) {
    await ui.pointer(point('move', from + ((to - from) * k) / steps, y + ((yTo - y) * k) / steps, 'left'))
    await nap(17)
  }
}
/** A pull held still at its end for a moment, so it does not slide on, then let go; and the new picture has come. */
export async function pullTo(w: RangeWorld, ui: HandPane, from: number, to: number, y = 8, yTo = y): Promise<void> {
  await pull(ui, from, to, y, 8, yTo)
  await nap(180)
  await ui.pointer(point('up', to, yTo, 'left'))
  await run(w, ui, 500)
}
export async function click(w: RangeWorld, ui: HandPane, word: string): Promise<void> {
  const p = await plate(ui, word)
  await ui.pointer(point('down', p.left + 0.6, p.top + 0.5, 'left'))
  await ui.pointer(point('up', p.left + 0.6, p.top + 0.5, 'left'))
  await run(w, ui, 700)
}
