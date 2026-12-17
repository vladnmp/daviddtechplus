// The terminal pane tidied (1.5.5, stream D): the header's price is the last close, the connector hint is the short
// one at every width, the buttons wrap as units, the wallet line sits beside READ-ONLY, one empty column stands before
// the price scale, the stepped trade has its exit cell and a bracket, and "Now" is the word on both surfaces.

import { expect, test } from 'claude-code/testing'

import type { Candle, Layer, Mark } from '../types'
import { EXIT_CELL, LEGEND_FILL, LEGEND_LINE, deskCells } from '../hooks/cells'
import { fmtPrice } from '../hooks/data'
import { AXIS_GAP, buttonRows, candleIndexAt, layoutFor, unitRows } from '../hooks/draw'
import { CONNECTOR_URL, MISSING_LINES, MISSING_SHORT } from '../hooks/forecast'
import { compute, specsOf } from '../hooks/indicators'
import { addLayers, layerMarks } from '../hooks/layers'
import { READ_TOOL_NAME, TEST_TOOL_NAME, WALLET_LINE } from '../hooks/register'
import { CTX_FIXTURE, NOW, TF, timeframes, tradeItems } from './fixtures'
import { plain, seriesOf, typed } from './fixtures-c'
import { cellRows, deskD, mountAt, navRows, rasterOf, textsOf } from './fixtures-d'
import type { Node } from './fixtures-d'

const { m15, h1, d1 } = timeframes(96)
const INK = '#8bc34a'
/** A test made on 1h, as the desk keeps it; `legs` are [entry, exit] hours. */
const testLayer = (legs: readonly (readonly [number, number])[]): Layer[] => addLayers([], 'BTC', { name: 'test', color: INK, step: TF.h1, anchor: 'close', ...tradeItems(h1, legs) }, h1, NOW).next
const keyOf = (m: Mark) => `${m.t}:${m.t2}:${m.info?.no}`

test('header price equals the last close: the terminal says the chart\'s own last price, as the desktop does', { timeoutMs: 60_000 }, async ($, on) => {
  const w = await deskD($, on, 'terminal')
  const last = seriesOf('1h').at(-1) as Candle
  // The market read says another price than the last candle closed at.
  const mark = Number(CTX_FIXTURE[1][0].markPx)
  expect(mark).toBeGreaterThan(0)
  expect(fmtPrice(mark)).not.toBe(fmtPrice(last.c))
  expect(w.reads.length).toBeGreaterThan(0)
  const term = await mountAt($, 'terminal', 120, 30)
  const head = (await textsOf(term))[0] ?? ''
  expect(head.startsWith(`BTC-PERP ${fmtPrice(last.c)}  24h `)).toBe(true)
  expect(head).not.toContain(fmtPrice(mark))
  // The chart's own tag on the price scale says the same number.
  expect((await rasterOf(term)).join('\n')).toContain(`┤${fmtPrice(last.c)}`)
  await term.unmount()
  const desk = await mountAt($, 'desktop', 94, 34)
  expect((await textsOf(desk))[0]).toBe(`BTC  ${fmtPrice(last.c)}`)
  await desk.unmount()
})

test('hint is MISSING_SHORT at every width; chart_read still gives MISSING_LINES', { timeoutMs: 60_000 }, async ($, on) => {
  await deskD($, on, 'terminal')
  expect(MISSING_SHORT).toEqual(['Add the forecast range: davidd.link/daviddtechplus'])
  for (const [columns, rows] of [[60, 30], [100, 30], [120, 30], [120, 60], [160, 60]] as const) {
    const term = await mountAt($, 'terminal', columns, rows)
    const texts = await textsOf(term)
    expect([columns, rows, texts.filter(t => t === MISSING_SHORT[0]).length]).toEqual([columns, rows, 1])
    expect([columns, rows, texts.some(t => t.includes(CONNECTOR_URL) || /^Add DaviddTech\+/.test(t))]).toEqual([columns, rows, false])
    await term.unmount()
  }
  // Claude still reads the full steps.
  const read = String((await $.tool.call({ tool: READ_TOOL_NAME } as never)).result ?? '')
  expect(read).toContain(`DaviddTech+ forecast range: not connected, so none is drawn. ${MISSING_LINES.join(' ')}`)
})

test('buttons wrap as units at 60 columns: timeframes, Earlier and Later, Prev trade and Next trade each stay on one row', { timeoutMs: 60_000 }, async ($, on) => {
  // The rule on its own: a unit that does not fit starts the next row; one wider than the pane wraps inside itself.
  const w = (s: string) => s.length + 4
  expect(unitRows([['5m', '15m'], ['Earlier', 'Later']], 80, w)).toEqual([['5m', '15m', 'Earlier', 'Later']])
  expect(unitRows([['5m', '15m'], ['Earlier', 'Later']], 30, w)).toEqual([['5m', '15m'], ['Earlier', 'Later']])
  expect(unitRows([['5m', '15m', '1h'], ['Earlier', 'Later']], 26, w)).toEqual([['5m', '15m', '1h'], ['Earlier', 'Later']])
  expect(unitRows([['Prev trade', 'Next trade']], 20, w)).toEqual([['Prev trade'], ['Next trade']])
  expect(unitRows([[], ['a']], 20, w)).toEqual([['a']])
  expect(unitRows([], 20, w)).toEqual([])
  // Units never take fewer rows than plain wrapping.
  const labels = ['5m', '15m', '1h', '4h', '1d', '<', '>', 'Now', 'Earlier', 'Later', 'Prev trade', 'Next trade', 'Replay']
  for (const columns of [40, 60, 80, 120]) expect(unitRows([labels.slice(0, 5), labels.slice(5, 8), labels.slice(8, 10), labels.slice(10, 12), labels.slice(12)], columns, w).length).toBeGreaterThanOrEqual(buttonRows(labels, columns))
  await deskD($, on, 'terminal')
  await $.tool.call({ tool: TEST_TOOL_NAME, enter: 'close > open', hold: 2 } as never)
  for (const columns of [60, 80, 120]) {
    const term = await mountAt($, 'terminal', columns, 50)
    const rows = navRows((await term.drawn()) as Node)
    // Every button once, in its order, no row wider than the pane.
    expect([columns, rows.flat()]).toEqual([columns, labels])
    for (const row of rows) expect([columns, row.reduce((n, l) => n + w(l), 0) + row.length - 1 <= columns]).toEqual([columns, true])
    const rowOf = (label: string) => rows.findIndex(r => r.includes(label))
    expect([columns, rowOf('5m'), rowOf('Earlier'), rowOf('Prev trade')]).toEqual([columns, rowOf('1d'), rowOf('Later'), rowOf('Next trade')])
    await term.unmount()
  }
  const narrow = await mountAt($, 'terminal', 60, 50)
  expect(navRows((await narrow.drawn()) as Node)).toEqual([['5m', '15m', '1h', '4h', '1d', '<', '>', 'Now'], ['Earlier', 'Later', 'Prev trade', 'Next trade'], ['Replay']])
  // The keys are as they were.
  const keys = Object.fromEntries((await narrow.findAll({ type: 'Button' })).filter(b => b.props.hotkey).map(b => [b.props.label, b.props.hotkey]))
  expect(keys).toEqual({ '5m': '1', '15m': '2', '1h': '3', '4h': '4', '1d': '5', '<': 'h', '>': 'l', Earlier: 'b', Later: 'f', 'Prev trade': 'p', 'Next trade': 't', Replay: 'r' })
  await narrow.unmount()
})

test('stepped trade has exit cell and bracket: a diamond at the way out, a bracket under the trade\'s candles', { timeoutMs: 60_000 }, async () => {
  // A slow wave of 1h candles, 100 columns: trades from candle 140 to 146 and 170 to 172, all in view.
  const wave = plain(200)
  const layer = addLayers([], 'BTC', { name: 'test', color: INK, step: TF.h1, anchor: 'close', ...tradeItems(wave, [[140, 146], [170, 172]]) }, wave, NOW).next
  const marks = layerMarks(layer, 'BTC', wave)
  const span = marks.find(m => m.kind === 'span' && m.info?.no === 1) as Mark
  const columns = 100
  const L = layoutFor({ candles: wave, cursor: 0, fan: null }, columns)
  const col = (t: number) => L.plot - L.shown.length + candleIndexAt(L.shown, t)
  const before = deskCells({ candles: wave, cursor: 0, fan: null, marks }, columns, 24)
  expect(cellRows(before, columns).join('')).not.toMatch(/[◆└┘]/)
  const stepped = deskCells({ candles: wave, cursor: 0, fan: null, marks, pickedKey: keyOf(span) }, columns, 24)
  const rows = cellRows(stepped, columns)
  // One diamond, on the exit's candle.
  const diamonds = stepped.flatMap((c, i) => (c[0] === EXIT_CELL ? [i] : []))
  expect(diamonds.length).toBe(1)
  expect((diamonds[0] as number) % columns).toBe(col((wave[146] as Candle).t))
  // The bracket: a corner under the way in, one under the way out, a line between, on one row clear of the candles.
  const y = rows.findIndex(r => /└/.test(r))
  expect(y).toBeGreaterThan(0)
  const row = rows[y] as string
  const [a, z] = [row.search(/└/), row.search(/┘/)]
  expect([a, z]).toEqual([col((wave[140] as Candle).t), col((wave[146] as Candle).t)])
  expect(row.slice(a + 1, z)).toMatch(/^─+$/)
  // Nothing else on the chart moved: the same cells but for the diamond and the bracket.
  expect(stepped.filter((c, i) => c[0] !== (before[i] as [number, number, number])[0]).length).toBe(1 + (z - a + 1))
  // The other trade picked: its own diamond and bracket.
  const other = marks.find(m => m.kind === 'span' && m.info?.no === 2) as Mark
  const second = cellRows(deskCells({ candles: wave, cursor: 0, fan: null, marks, pickedKey: keyOf(other) }, columns, 24), columns)
  expect((second.find(r => /└/.test(r)) ?? '').search(/└/)).toBe(col((wave[170] as Candle).t))
  // A trade that begins left of the candles shown: no corner there, the bracket runs in from the left edge.
  const late = wave.slice(143)
  const cut = cellRows(deskCells({ candles: late, cursor: 0, fan: null, marks: layerMarks(layer, 'BTC', late), pickedKey: keyOf(span) }, columns, 24), columns)
  const edge = cut.find(r => /┘/.test(r)) ?? ''
  expect(edge).not.toMatch(/└/)
  expect(edge.includes('─')).toBe(true)
  // A key that is no trade of the chart draws nothing.
  expect(cellRows(deskCells({ candles: wave, cursor: 0, fan: null, marks, pickedKey: '1:2:3' }, columns, 24), columns).join('')).not.toMatch(/[◆└┘]/)
})

test('stepped trade through the pane: Prev trade shows the diamond and the trade\'s line', { timeoutMs: 120_000 }, async ($, on) => {
  await deskD($, on, 'terminal')
  await $.tool.call({ tool: TEST_TOOL_NAME, enter: 'close > open', hold: 2 } as never)
  const term = await mountAt($, 'terminal', 120, 40)
  expect((await rasterOf(term)).join('')).not.toContain('◆')
  await term.press({ key: 'trade-prev' })
  expect((await textsOf(term)).some(t => /^Trade \d+ of \d+ · /.test(t))).toBe(true)
  expect((await rasterOf(term)).join('').split('◆').length - 1).toBe(1)
  await term.press({ key: 'last' })
  expect((await rasterOf(term)).join('')).not.toContain('◆')
  await term.unmount()
})

test('Now on both surfaces: the terminal\'s way back to the live chart is "Now", as the desktop\'s', { timeoutMs: 60_000 }, async ($, on) => {
  await deskD($, on, 'terminal')
  const term = await mountAt($, 'terminal', 120, 40)
  const now = await term.find({ type: 'Button', key: 'last' })
  expect(now?.props.label).toBe('Now')
  expect((await term.findAll({ type: 'Button' })).some(b => b.props.label === 'Last')).toBe(false)
  await term.press({ key: 'page-back' })
  expect((await textsOf(term)).find(t => /^Looking back/.test(t))).toMatch(/^Looking back: .* UTC\. Press Now for the live chart\.$/)
  await term.press({ key: 'last' })
  expect((await textsOf(term)).some(t => /^Looking back/.test(t))).toBe(false)
  // In practice the same button only puts the readout back on the last candle shown, so it keeps the word "Last":
  // Back to live is the way out there.
  await term.press({ key: 'replay' })
  expect((await term.find({ type: 'Button', key: 'last' }))?.props.label).toBe('Last')
  expect((await term.findAll({ type: 'Button' })).some(b => b.props.label === 'Now')).toBe(false)
  await term.press({ key: 'replay-off' })
  expect((await term.find({ type: 'Button', key: 'last' }))?.props.label).toBe('Now')
  await term.unmount()
  // A narrow terminal says it shorter, the same word.
  const narrow = await mountAt($, 'terminal', 40, 40)
  await narrow.press({ key: 'page-back' })
  expect((await textsOf(narrow)).some(t => t === 'Looking back. Press Now for live.')).toBe(true)
  await narrow.press({ key: 'last' })
  await narrow.unmount()
  const desk = await mountAt($, 'desktop', 94, 34)
  expect((await desk.find({ type: 'Button', key: 'now' }))?.props.label).toBe('Now')
  await desk.press({ key: 'earlier' })
  expect((await textsOf(desk)).find(t => /^Looking back/.test(t))).toMatch(/Press Now for the live chart\.$/)
  await desk.unmount()
})

test('1h trade on 15m cells sits on the hh:45 column; on a daily chart two of one day are one arrow "x2"', () => {
  const columns = 120
  const marks = layerMarks(testLayer([[80, 84]]), 'BTC', m15)
  const L = layoutFor({ candles: m15, cursor: 0, fan: null }, columns)
  const col = (t: number) => L.plot - L.shown.length + candleIndexAt(L.shown, t)
  const span = marks.find(m => m.kind === 'span') as Mark
  const cells = deskCells({ candles: m15, cursor: 0, fan: null, marks, pickedKey: keyOf(span) }, columns, 30)
  // The way in: the quarter that closes the entry's hour, where the entry price is the close.
  const entryT = (h1[80] as Candle).t + 45 * 60_000
  const up = cells.findIndex(c => c[0] === 0x25b2)
  expect(up % columns).toBe(col(entryT))
  expect((m15.find(c => c.t === entryT) as Candle).c).toBe((h1[80] as Candle).c)
  // The way out: the quarter that closes the exit's hour.
  const out = cells.findIndex(c => c[0] === EXIT_CELL)
  expect(out % columns).toBe(col((h1[84] as Candle).t + 45 * 60_000))
  // Daily candles: hours 26 and 32 enter on one day. One arrow there, "x2" beside it; the single one two days on has none.
  const daily = layerMarks(testLayer([[26, 28], [32, 33], [74, 76]]), 'BTC', d1)
  const named = [{ step: TF.h1, marks: daily }]
  const day = cellRows(deskCells({ candles: d1, cursor: 0, fan: null, marks: daily, named }, 100, 24), 100)
  expect(day.join('').split('▲').length - 1).toBe(2)
  expect(day.join('\n')).toMatch(/▲x2|x2▲/)
  expect(day.join('').split('x2').length - 1).toBe(1)
  expect(daily.filter(m => m.kind === 'pin').length).toBe(3)
  // Only a layer made on shorter candles merges (as on the desktop): two fills of the member's own in one candle, or a
  // layer that does not say its interval, keep one glyph and no count.
  expect(cellRows(deskCells({ candles: d1, cursor: 0, fan: null, marks: daily }, 100, 24), 100).join('')).not.toMatch(/x\d/)
  expect(cellRows(deskCells({ candles: d1, cursor: 0, fan: null, marks: daily, named: [{ step: TF.d1, marks: daily }] }, 100, 24), 100).join('')).not.toMatch(/x\d/)
  // On the test's own interval nothing merges and nothing is counted.
  const hourly = layerMarks(testLayer([[26, 28], [32, 33], [74, 76]]), 'BTC', h1)
  const own = cellRows(deskCells({ candles: h1, cursor: 0, fan: null, marks: hourly, named: [{ step: TF.h1, marks: hourly }] }, 120, 24), 120)
  expect(own.join('').split('▲').length - 1).toBe(3)
  expect(own.join('')).not.toMatch(/x\d/)
})

test('wallet line beside READ-ONLY, one empty column before the price scale, and the legend\'s glyphs', { timeoutMs: 60_000 }, async ($, on) => {
  await deskD($, on, 'terminal')
  // Wide: one row holds READ-ONLY and the wallet line; narrow: the wallet line on the row under it.
  const wide = await mountAt($, 'terminal', 140, 50)
  const tree = (await wide.drawn()) as Node
  const texts = await textsOf(wide)
  expect(texts.filter(t => t === WALLET_LINE).length).toBe(1)
  const foot = JSON.stringify(tree).indexOf('READ-ONLY')
  expect(foot).toBeGreaterThan(0)
  const footRow = (await wide.find({ type: 'Box', key: 'foot' })) as { props: Record<string, unknown> } | undefined
  expect(footRow?.props.flexDirection).toBe('row')
  // The first thing under the header is the chart: no wallet line pushes it down.
  expect(texts.indexOf(WALLET_LINE)).toBeGreaterThan(texts.findIndex(t => /^READ-ONLY/.test(t)))
  await wide.unmount()
  const narrow = await mountAt($, 'terminal', 60, 50)
  expect(await narrow.find({ type: 'Box', key: 'foot' })).toBeUndefined()
  const lines = await textsOf(narrow)
  expect(lines.filter(t => t === WALLET_LINE).length).toBe(1)
  expect(lines.indexOf(WALLET_LINE)).toBe(lines.findIndex(t => /^READ-ONLY/.test(t)) + 1)
  await narrow.unmount()
  // A cramped terminal with no room beside READ-ONLY leaves the line out, as before.
  const cramped = await mountAt($, 'terminal', 60, 20)
  expect((await textsOf(cramped)).includes(WALLET_LINE)).toBe(false)
  await cramped.unmount()
  await $.command.run(typed('lab-ind', 'ema 20, bb 20 2'))
  const term = await mountAt($, 'terminal', 120, 40)
  const rows = await rasterOf(term)
  // The legend: a line for the average, a square for the band.
  expect(rows[0]).toMatch(/^━EMA 20 [\d,.]+ {2}▪BB 20 2 /)
  expect([LEGEND_LINE, LEGEND_FILL]).toEqual([0x2501, 0x25aa])
  // The column before the scale's rule holds no candle on any row.
  const rule = (rows[1] as string).search(/[│┤]/)
  expect(rule).toBeGreaterThan(60)
  for (const r of rows.slice(1)) expect(/[ ┈]/.test(r[rule - AXIS_GAP] ?? '')).toBe(true)
  expect(rows.slice(1).some(r => /[┃╿╽╻╹│╵╷]/.test(r[rule - AXIS_GAP - 1] ?? ''))).toBe(true)
  await term.unmount()
  // The layout says so: candles, the gap, the scale.
  const cs = seriesOf('1h').slice(-300)
  const L = layoutFor({ candles: cs, cursor: 0, fan: null }, 120)
  expect(L.plot + AXIS_GAP + L.axis).toBe(120)
  const studies = specsOf(['ema 20']).map(s => compute(s, cs))
  const cells = cellRows(deskCells({ candles: cs, cursor: 0, fan: null, studies }, 120, 24), 120)
  for (const r of cells.slice(1)) expect(/[ ┈]/.test(r[L.plot] ?? '')).toBe(true)
})
