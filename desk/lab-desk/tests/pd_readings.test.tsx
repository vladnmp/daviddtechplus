// The three readings over the chart (Trend, Mood, Range): whole at every width, and while the chart looks back they say
// that they are about now.

import { expect, test } from 'claude-code/testing'

import type { Candle } from '../types'
import { glanceOf } from '../hooks/glance'
import { all, mountAt, textOf } from './fixtures-d'
import type { Node } from './fixtures-d'
import { walk } from './fixtures-drag'
import { H, LONG, desk, rowsOf } from './fixtures-nums'

/** Rows a box or a text of words kept together takes at a width: 7.7 px a character and 24 px between in the box, 6.8 px in the text. */
function rowsAt(n: Node, px: number): number {
  if (n.type === 'Box') return n.children.reduce((x, c) => x + 24 + (typeof c !== 'string' && c.type === 'Button' ? String(c.props.label).length * 7.2 + 18 : textOf(c).length * 7.7), -24) <= px + 2 ? 1 : 2
  let rows = 1
  let x = 0
  for (const w of textOf(n).split(' ')) {
    const need = w.replace(/\u00a0+$/, '').length * 6.8
    if (x > 0 && x + need > px) {
      rows++
      x = 0
    }
    x += (w.length + 1) * 6.8
  }
  return rows
}
/** A market whose readings are the short ones: Up or Down, Calm, in the middle. */
const short = (): Candle[] => {
  for (let k = 1; k < 2000; k++) {
    const cs = walk(300, { seed: k })
    const t = glanceOf(cs)
    if (t && /^(Up|Down)/.test(t[0]?.value ?? '') && /^Calm/.test(t[1]?.value ?? '') && t[2]?.value === 'In the middle') return cs.map((c, i) => ({ ...c, t: NOW0 - (cs.length - i) * H }))
  }
  throw new Error('no such market')
}
const NOW0 = Date.UTC(2026, 10, 16, 12)

test('the readings and their button fit the pane at every width, none is cut', LONG, async ($, on) => {
  const d = await desk($, on, { candles: () => rowsOf(short(), H) })
  await d.cmd('lab-chart', 'btc 1h')
  let rows = 0
  for (let columns = 52; columns <= 90; columns++) {
    const m = await mountAt($, 'desktop', columns, 40)
    const tree = (await m.drawn()) as Node
    const row = all(tree, n => n.type === 'Box' && n.props.key === 'tiles')[0]
    if (row) {
      rows++
      const words = row.children.filter(n => (n as Node).type === 'Text').map(textOf)
      const button = String(all(row, n => n.type === 'Button')[0]?.props.label ?? '')
      // As the pane measures: 7.7 px a character, 24 px between, a button 7.2 px a character and 18.
      const need = words.reduce((s, w) => s + w.length * 7.7 + 24, 0) + button.length * 7.2 + 18
      expect(words.length).toBe(3)
      expect(need <= columns * 7.7 + 2 || `${columns * 7.7} px: ${words.join(' | ')} needs ${need}`).toBe(true)
    }
    await m.unmount()
  }
  expect(rows).toBeGreaterThan(5)
})

test('looking back, the readings say at every width that they are of now, and nothing in the pane changes its height; on the live chart they need no word', LONG, async ($, on) => {
  const d = await desk($, on, { candles: () => rowsOf(short(), H) })
  await d.cmd('lab-chart', 'btc 1h')
  const said = async (columns: number) => {
    const m = await mountAt($, 'desktop', columns, 40)
    const tree = (await m.drawn()) as Node
    const box = all(tree, n => n.props.key === 'tiles' || (n.type === 'Text' && /Range/.test(textOf(n)) && /Mood/.test(textOf(n))))[0]
    await m.unmount()
    if (!box) throw new Error(`no readings at ${columns}`)
    const px = Math.max(300, Math.round(columns * 7.7))
    return { words: (box.type === 'Box' ? box.children.map(textOf).join(' ') : textOf(box)).replace(/\u00a0/g, ' ').trim(), kind: box.type, height: rowsAt(box, px) }
  }
  const widths = [40, 44, 48, 52, 56, 60, 61, 62, 66, 72, 76, 78, 80, 84, 90, 110, 130]
  const live = new Map<number, { words: string; kind: string; height: number }>()
  for (const c of widths) live.set(c, await said(c))
  for (const [, l] of live) expect(l.words).toMatch(/^Trend (Up|Down)/)
  await d.tool('chart', { view: '2026-11-10T08:00' })
  for (const c of widths) {
    const back = await said(c)
    expect([c, back.words]).toEqual([c, expect.stringMatching(/^Now(: Trend)? (Up|Down).*Mood Calm.*Range/)])
    expect([c, back.kind, back.height]).toEqual([c, live.get(c)?.kind, live.get(c)?.height])
  }
  await d.tool('chart', { view: 'now' })
  expect((await said(130)).words).toMatch(/^Trend/)
})
