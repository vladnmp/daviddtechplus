// Review 2 (scratch), batch G: the terminal at 60 columns after a test moved the chart.
import { expect, test } from 'claude-code/testing'

import { READ_TOOL_NAME, TEST_TOOL_NAME } from '../hooks/register'
import { quietEnd, settled } from './fixtures-c'
import { all, deskD, mountAt, navRows, rasterOf, textOf } from './fixtures-d'
import type { Node } from './fixtures-d'

const call = async ($: { tool: { call: (i: never) => Promise<{ result?: unknown }> } }, input: Record<string, unknown>) => String((await $.tool.call(input as never)).result ?? '')

test('RV-G1 terminal, 60 columns: after the jump every row fits, and Prev trade, Earlier and Now work', { timeoutMs: 180_000 }, async ($, on) => {
  const w = await deskD($, on, 'terminal', 'BTC 15m', { series: quietEnd })
  const reply = await call($, { tool: TEST_TOOL_NAME, enter: 'close > open', hold: 2 })
  await settled(() => w.reads.some(r => r.interval === '15m' && r.asked > 4000))
  const notes: string[] = [reply.split('\n').find(l => /unseen trades/.test(l)) ?? '']
  for (const [cols, rows] of [[60, 30], [60, 20], [120, 40]] as const) {
    const pane = await mountAt($, 'terminal', cols, rows)
    const look = async (what: string) => {
      const tree = (await pane.drawn()) as Node
      const nav = navRows(tree)
      const wide = nav.map(r => r.reduce((n, l) => n + l.length + 4, 0) + Math.max(0, r.length - 1)).filter(n => n > cols)
      const texts = all(tree, n => n.type === 'Text').map(textOf)
      const raster = await rasterOf(pane)
      const lines = 0
      notes.push(`${cols}x${rows} ${what}: nav ${nav.map(r => r.join(' ')).join(' / ')} | too wide ${wide.length} | raster ${raster.length} rows | ${texts.filter(t => /Looking back|Loading older|Trade \d+/.test(t)).map(t => t.trim()).join(' || ')}${lines}`)
    }
    await look('after the test')
    await pane.press({ key: 'trade-prev' })
    await look('prev trade')
    await pane.press({ key: 'page-back' })
    await look('earlier')
    await pane.press({ key: 'last' })
    await look('now')
    const read = await call($, { tool: READ_TOOL_NAME, candles: 1 })
    notes.push(`read after now: ${read.split('\n').filter(l => /^(Looking back|Picked trade)/.test(l)).join(' ')}`)
    await pane.press({ key: 'trade-next' })
    await pane.unmount()
  }
  expect(notes.filter(n => /too wide [1-9]|raster 0 rows/.test(n))).toEqual([])
})
