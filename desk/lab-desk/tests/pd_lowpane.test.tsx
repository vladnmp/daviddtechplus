// A low desktop pane: the button the tour or practice asks for is in view without scrolling; everywhere else the
// buttons stay under the picture.

import { expect, test } from 'claude-code/testing'

import { all, colsOf, mountAt, paneHeight, pxOf } from './fixtures-d'
import type { Node } from './fixtures-d'
import { rangeDesk, typed } from './fixtures-c'

const ROW_PX = 21
/** Where the row of buttons ends (px from the pane's top), whether it stands over the picture, and its white buttons. */
const buttonsAt = (tree: Node, width: number) => {
  const kids = tree.children.filter((k): k is Node => typeof k !== 'string')
  let y = 0
  let isChart = false
  for (const k of kids) {
    const h = paneHeight(k, width)
    if (h > 0) y += h + 10
    if (k.props.key === 'actions') return { end: y - 10, isOnTop: !isChart, white: all(k, n => n.type === 'Button' && n.props.variant === 'primary').map(b => String(b.props.label)) }
    if (all(k, n => n.type === 'Svg').length > 0) isChart = true
  }
  throw new Error('no buttons')
}

test('the tour\'s button and practice\'s Higher and Lower are in view from the lowest pane on, at three widths', { timeoutMs: 120_000 }, async ($, on) => {
  await rangeDesk($, on, 'desktop')
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const look = async (px: number, rows: number) => {
    const m = await mountAt($, 'desktop', colsOf(px), rows)
    const got = buttonsAt((await m.drawn()) as Node, pxOf(colsOf(px)))
    await m.unmount()
    return got
  }
  const WHITE = [['Explain this chart'], ['Practice'], ['Test an idea']]
  for (let step = 0; step < 3; step++) {
    for (const px of [640, 720, 1100]) for (const rows of [18, 20, 22, 24, 26, 30, 44]) {
      const b = await look(px, rows)
      expect([step, px, rows, b.white]).toEqual([step, px, rows, WHITE[step]])
      expect([step, px, rows, b.end <= rows * ROW_PX || b.end]).toEqual([step, px, rows, true])
      // With room for all of it the buttons are where they always were.
      if (rows === 44) expect([step, px, b.isOnTop]).toEqual([step, px, false])
    }
    await $.command.run(typed('lab', 'tour next'))
  }
  // The tour is over: a low pane keeps its order.
  await $.command.run(typed('lab', 'tour off'))
  expect(await look(720, 20)).toMatchObject({ isOnTop: false })
  await $.command.run(typed('lab-chart', 'practice'))
  for (const rows of [15, 18, 22, 44]) {
    const b = await look(720, rows)
    expect([rows, b.white, b.end <= rows * ROW_PX || b.end]).toEqual([rows, ['Higher ▲', 'Lower ▼'], true])
  }
  // A guess adds a line of words; the two buttons do not change places under the mouse.
  for (const rows of [15, 18, 20, 21, 22, 23, 24, 25, 26, 27, 28, 30]) {
    const m = await mountAt($, 'desktop', colsOf(720), rows)
    const was = buttonsAt((await m.drawn()) as Node, 720).isOnTop
    await m.press({ key: 'guess-up' })
    expect([rows, buttonsAt((await m.drawn()) as Node, 720).isOnTop]).toEqual([rows, was])
    await m.unmount()
  }
})
