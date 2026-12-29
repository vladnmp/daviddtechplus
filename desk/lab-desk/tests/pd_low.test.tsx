// A low or narrow terminal pane: an indicator it has no room for is said so, in the pane and in every answer that names
// what is on the chart; one that is drawn never is.

import { expect, test } from 'claude-code/testing'

import { PANE_ROWS, deskCells, rowPlan } from '../hooks/cells'
import { compute, specsOf } from '../hooks/indicators'
import { cellRows, deskD, mountAt, rasterOf } from './fixtures-d'
import { typed } from './fixtures'
import { H, wave } from './fixtures-nums'

const LONG = { timeoutMs: 60_000 }
const candles = wave(300, H)
const of = (ids: string[]) => specsOf(ids).map(s => compute(s, candles))
const draw = (ids: string[], columns: number, rows: number) => cellRows(deskCells({ candles, cursor: 0, fan: null, studies: of(ids) }, columns, rows), columns)

test('at every size each lower indicator is either drawn or named as left out, and the chart keeps its rows', { timeoutMs: 60_000 }, () => {
  for (const ids of [['rsi', 'macd'], ['ema 20', 'rsi', 'macd'], ['ema 20', 'bb 20 2', 'supertrend 10 3', 'macd'], ['stochrsi 3 3 14 14', 'adx 14 14']]) for (const columns of [40, 60, 80, 130]) for (let rows = 9; rows <= 34; rows++) {
    const r = draw(ids, columns, rows)
    expect(r.length).toBe(rows)
    const kept = rowPlan(rows, of(ids)).lowers.map(s => s.label)
    for (const s of of(ids).filter(x => x.pane === 'lower')) {
      const isTitled = r.some(l => l.startsWith(`─ ${s.label} `))
      expect([ids, columns, rows, s.label, isTitled]).toEqual([ids, columns, rows, s.label, kept.includes(s.label)])
      if (!isTitled) expect(r.filter(l => /taller pane|hidden/.test(l) && (l.includes(s.label.split(' ')[0] as string) || /\d (more|hidden)/.test(l))).length || `${ids} ${columns}x${rows} ${s.label}\n${r.filter(l => /─ /.test(l)).join('\n')}`).toBe(1)
    }
    if (kept.length === of(ids).filter(x => x.pane === 'lower').length) expect(r.join('\n')).not.toContain('taller pane')
  }
  expect(PANE_ROWS).toBe(6)
})

test('an 80 by 23 terminal: momentum draws RSI, and pane and answers say what MACD needs; a taller one says nothing', LONG, async ($, on) => {
  await deskD($, on, 'terminal')
  const say = async (name: string, args: string) => String(((await $.command.run(typed(name, args))) as { text?: string }).text ?? '')
  const ask = async (tool: string, f: object) => String(((await $.tool.call({ tool: `mcp__lab-desk__${tool}`, ...f } as never)) as { result?: string }).result ?? '')
  let m = await mountAt($, 'terminal', 80, 23)
  await rasterOf(m)
  const added = await say('lab-ind', 'momentum')
  const low = (await rasterOf(m)).join('\n')
  expect(low).toContain('─ RSI 14')
  expect(low).not.toContain('─ MACD 12 26 9 ·')
  const WORD = /MACD 12 26 9 needs a taller pane/
  expect(low).toMatch(WORD)
  for (const text of [added, await say('lab-ind', ''), await say('lab', ''), await ask('chart_read', { candles: 1 })]) expect(text).toMatch(WORD)
  // Claude's call: said in one place of the answer, not twice.
  expect((await ask('chart', { add: ['ema 20'] })).match(/needs? a taller pane/g)?.length).toBe(1)
  await m.unmount()

  // Narrow: the price alone is drawn, and both say so.
  m = await mountAt($, 'terminal', 36, 30)
  expect((await rasterOf(m)).join('\n')).toContain('wider pane')
  expect(await say('lab-ind', '')).toContain('too narrow')
  await m.unmount()

  m = await mountAt($, 'terminal', 80, 44)
  const tall = (await rasterOf(m)).join('\n')
  expect(tall).toContain('─ MACD 12 26 9 ·')
  expect(tall + (await say('lab-ind', '')) + (await ask('chart_read', { candles: 1 }))).not.toMatch(/taller|wider|narrow/)
  await m.unmount()

  // The desktop draws them all, whatever a terminal showed before.
  m = await mountAt($, 'desktop', 94, 24)
  await m.drawn()
  expect(await say('lab-ind', '')).not.toMatch(/taller|wider|narrow/)
})
