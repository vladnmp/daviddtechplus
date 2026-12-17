// The pane wired to the reach and the test list (1.5.5, stream D): Earlier pages on past the candles the chart holds, a
// Trades pick frames a trade wherever it is, the menu pages through the whole list, a timeframe press keeps the pick,
// the chart bar and the picture count the same candles, and the terminal does the same with its keys.

import { expect, test } from 'claude-code/testing'

import type { Candle } from '../types'
import { CHART_TOOL_NAME, TEST_TOOL_NAME } from '../hooks/register'
import { fmtPrice } from '../hooks/data'
import { BRIEF_FIXTURE, PANE } from './fixtures'
import { H, M, quietEnd, seriesOf, settled, typed } from './fixtures-c'
import { colsOf, deskD, gatedDesk, hits, menuOf, mountAt, rasterOf, svgOf, textsOf, wordsOf } from './fixtures-d'
import type { Mounted } from './fixtures-d'
import { hoversOf, readoutsOf } from './fixtures-b2'

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
/** The past line's two candles as times, and how many candles of the series lie between them. */
async function looked(m: Mounted, series: readonly Candle[]): Promise<{ from: number; to: number; count: number } | null> {
  const line = (await textsOf(m)).find(t => /^Looking back: /.test(t)) ?? ''
  const x = /^Looking back: (\d+) (\w{3}) (\d\d):(\d\d) to (\d+) (\w{3}) (\d\d):(\d\d) UTC\. Press Now for the live chart\.$/.exec(line)
  if (!x) return null
  const at = (d: string, mon: string, h: string, min: string) => Date.UTC(2026, MON.indexOf(mon), Number(d), Number(h), Number(min))
  const [from, to] = [at(x[1] as string, x[2] as string, x[3] as string, x[4] as string), at(x[5] as string, x[6] as string, x[7] as string, x[8] as string)]
  return { from, to, count: series.filter(c => c.t >= from && c.t <= to).length }
}
const fills = (reads: { interval: string; asked: number }[], interval: string) => reads.filter(r => r.interval === interval && r.asked > 4000).length

test('Earlier past the held candles through the Pane: one read, the past line and the picture agree, the end says the true reach', { timeoutMs: 180_000 }, async ($, on) => {
  const w = await deskD($, on, 'desktop', 'BTC 15m')
  const all = seriesOf('15m')
  const pane = await mountAt($, 'desktop', colsOf(1400), 34)
  expect(fills(w.reads, '15m')).toBe(0)
  // The chart holds its last 300 candles; six pages back is past them.
  const firstHeld = (all[all.length - 300] as Candle).t
  let last = Infinity
  for (let k = 0; k < 6; k++) {
    await pane.press({ key: 'earlier' })
    await settled(() => fills(w.reads, '15m') > 0)
    const at = await looked(pane, all)
    expect(at).not.toBeNull()
    expect((at?.to ?? Infinity) < last).toBe(true)
    last = at?.to ?? Infinity
    const svg = await svgOf(pane)
    expect(svg).toContain('>PAST<')
    expect(hits(svg)).toBe(at?.count ?? -1)
  }
  expect(last).toBeLessThan(firstHeld)
  // One read of older candles in all, however many presses.
  expect(fills(w.reads, '15m')).toBe(1)
  // Earlier is not dim: more candles are at hand. Later pages toward now, and Now is the live chart again.
  expect((await pane.find({ type: 'Button', key: 'earlier' }))?.props.dimColor).toBe(false)
  await pane.press({ key: 'later' })
  expect(((await looked(pane, all))?.to ?? 0) > last).toBe(true)
  await pane.press({ key: 'now' })
  expect(await looked(pane, all)).toBeNull()
  expect(await svgOf(pane)).not.toContain('>PAST<')
  await pane.unmount()
  // A chart with few candles: Earlier reaches the very first one and says how many there are.
  await $.command.run(typed('lab-chart', 'BTC 4h'))
  const four = await mountAt($, 'desktop', colsOf(1400), 34)
  for (let k = 0; k < 12 && !w.toasts.some(t => /^That is all /.test(t)); k++) await four.press({ key: 'earlier' })
  const total = seriesOf('4h').length
  expect(w.toasts.at(-1)).toMatch(new RegExp(`^That is all ${total} candles of 4h, about \\d+ \\w+: every one there is\\.$`))
  expect((await looked(four, seriesOf('4h')))?.from).toBe((seriesOf('4h')[0] as Candle).t)
  expect((await four.find({ type: 'Button', key: 'earlier' }))?.props.dimColor).toBe(true)
  await four.unmount()
})

test('Trades pick through the Pane frames and highlights: the whole list in pages, a trade older than the candles held found and put in the middle', { timeoutMs: 180_000 }, async ($, on) => {
  const w = await deskD($, on)
  const reply = String((await $.tool.call({ tool: TEST_TOOL_NAME, enter: 'close > open', hold: 2 } as never)).result ?? '')
  const total = Number(/of the (\d+) unseen trades/.exec(reply)?.[1])
  expect(total).toBeGreaterThan(90)
  const pane = await mountAt($, 'desktop', colsOf(1400), 34)
  // The first page: the count, "Newest trade", the newest 30 rows, "Older trades…".
  let menu = await menuOf(pane)
  expect(menu.options[0]).toEqual({ value: 'none', label: `${total} trades · ${/· (\d+) won$/.exec(menu.options[0]?.label ?? '')?.[1]} won` })
  expect(menu.options[1]).toEqual({ value: 'newest', label: 'Newest trade' })
  expect(menu.rows.length).toBe(30)
  expect(menu.rows[0]?.label).toMatch(new RegExp(`^${total} · \\d+ \\w{3} \\d\\d:\\d\\d · (Won|Lost|Flat) [\\d.]+% · closed after 2 candles · in view$`))
  expect(menu.options.at(-1)).toEqual({ value: 'older', label: 'Older trades…' })
  expect(menu.options.some(o => o.value === 'newer')).toBe(false)
  // Three pages on: "Newer trades…" is offered, the rows count on down.
  for (let k = 0; k < 3; k++) await pane.select({ key: 'trades', value: 'older' })
  menu = await menuOf(pane)
  expect(menu.options[2]).toEqual({ value: 'newer', label: 'Newer trades…' })
  expect(menu.rows[0]?.label.startsWith(`${total - 90} · `)).toBe(true)
  // Its last row is older than the 300 candles the chart holds: the pick finds it all the same.
  const old = menu.rows.at(-1) as { value: string; label: string }
  const [t, t2, no] = old.value.split(':').map(Number) as [number, number, number]
  const all = seriesOf('1h')
  expect(t).toBeLessThan((all[all.length - 300] as Candle).t)
  await pane.select({ key: 'trades', value: old.value })
  await settled(() => w.reads.some(r => r.interval === '1h' && r.asked > 4000))
  menu = await menuOf(pane)
  expect(menu.value).toBe(old.value)
  const at = await looked(pane, all)
  expect(at).not.toBeNull()
  const svg = await svgOf(pane)
  expect(hits(svg)).toBe(at?.count ?? -1)
  // The trade sits in the middle of the candles drawn, and its candles carry its line.
  const mid = (t + t2) / 2
  const centre = ((at?.from ?? 0) + (at?.to ?? 0)) / 2
  expect(Math.abs(mid - centre)).toBeLessThanOrEqual(2 * H)
  expect(wordsOf(svg)).toContain(`Trade ${no} · in `)
  // Earlier and Later keep the pick; Now drops it and the menu is back on its first page.
  await pane.press({ key: 'earlier' })
  expect((await menuOf(pane)).value).toBe(old.value)
  await pane.press({ key: 'now' })
  menu = await menuOf(pane)
  expect(menu.value).toBe('none')
  expect(menu.rows[0]?.label.startsWith(`${total} · `)).toBe(true)
  // "Newest trade" picks the newest one.
  await pane.select({ key: 'trades', value: 'newest' })
  menu = await menuOf(pane)
  expect(menu.value).toBe(menu.rows[0]?.value)
  // The count row drops the pick.
  await pane.select({ key: 'trades', value: 'none' })
  expect((await menuOf(pane)).value).toBe('none')
  await pane.unmount()
})

test('pick kept after a timeframe press: the buttons at 1400 and the picker at 720 both keep the trade, and the menu offers the test\'s own interval', { timeoutMs: 180_000 }, async ($, on) => {
  const w = await deskD($, on)
  await $.tool.call({ tool: TEST_TOOL_NAME, enter: 'close > open', hold: 2 } as never)
  for (const [px, press] of [
    [1400, async (m: Mounted, iv: string) => m.press({ key: `iv-${iv}` })],
    [720, async (m: Mounted, iv: string) => m.select({ key: 'interval', value: iv })],
  ] as const) {
    const pane = await mountAt($, 'desktop', colsOf(px), 34)
    // The fifth newest: well inside the candles every timeframe can read.
    const pick = (await menuOf(pane)).rows[4] as { value: string; label: string }
    const no = Number(pick.label.split(' · ')[0])
    await pane.select({ key: 'trades', value: pick.value })
    expect((await menuOf(pane)).value).toBe(pick.value)
    await press(pane, '15m')
    await settled(() => w.reads.some(r => r.interval === '15m'))
    let menu = await menuOf(pane)
    expect([px, menu.value]).toEqual([px, pick.value])
    // On 15m the hover names the interval the trade was made on, and the menu's last row goes back to it.
    expect(wordsOf(await svgOf(pane))).toContain(`Trade ${no} on 1h · `)
    expect(menu.options.at(-1)).toEqual({ value: 'all', label: 'All trades on 1h' })
    const asked = w.reads.length
    await pane.select({ key: 'trades', value: 'all' })
    await settled(() => w.reads.length > asked)
    menu = await menuOf(pane)
    expect([px, menu.value]).toEqual([px, pick.value])
    expect(menu.options.some(o => o.value === 'all')).toBe(false)
    expect(wordsOf(await svgOf(pane))).toContain(`Trade ${no} · `)
    await pane.press({ key: 'now' })
    await pane.unmount()
  }
})

test('paging and picked trade agree at 1400 (the r152 rule): six indicators, every page and a pick from the second page count the candles drawn', { timeoutMs: 240_000 }, async ($, on) => {
  await deskD($, on)
  await $.tool.call({ tool: CHART_TOOL_NAME, add: ['ema 20', 'ema 50', 'bb 20 2', 'supertrend 10 3', 'rsi 14', 'macd 12 26 9'] } as never)
  await $.tool.call({ tool: TEST_TOOL_NAME, enter: 'close > open', hold: 2 } as never)
  const all = seriesOf('1h')
  const pane = await mountAt($, 'desktop', colsOf(1400), 44)
  for (let k = 0; k < 4; k++) {
    await pane.press({ key: 'earlier' })
    const at = await looked(pane, all)
    expect(hits(await svgOf(pane))).toBe(at?.count ?? -1)
  }
  await pane.press({ key: 'now' })
  await pane.select({ key: 'trades', value: 'older' })
  const menu = await menuOf(pane)
  const mid = menu.rows[15] as { value: string; label: string }
  await pane.select({ key: 'trades', value: mid.value })
  const at = await looked(pane, all)
  const svg = await svgOf(pane)
  expect(hits(svg)).toBe(at?.count ?? -1)
  const groups = svg.split('<g class="c">').slice(1)
  const no = mid.label.split(' · ')[0]
  // The candles that show the trade's readout name it in their hover group (q and its readout's number), as the
  // picture draws each trade's readout once (1.5.5).
  const read = readoutsOf(svg).find(r => r.words.startsWith(`Trade ${no} · `))
  const inside = groups.flatMap((g, i) => (new RegExp(`<g class="h[^"]* q${read?.k ?? 'none'}[ "]`).test(g) ? [i] : []))
  expect(inside.length).toBeGreaterThan(1)
  expect(Math.abs(((inside[0] as number) + (inside.at(-1) as number)) / 2 - (groups.length - 1) / 2)).toBeLessThanOrEqual(1)
  await pane.unmount()
})

test('terminal Earlier past the held candles: the same pages, Prev trade steps through the whole list, Now is the live chart', { timeoutMs: 180_000 }, async ($, on) => {
  const w = await deskD($, on, 'terminal', 'BTC 15m')
  const all = seriesOf('15m')
  const firstHeld = (all[all.length - 300] as Candle).t
  const term = await mountAt($, 'terminal', 120, 30)
  const axisEnd = async () => {
    const line = (await textsOf(term)).find(t => /^Looking back: /.test(t)) ?? ''
    const x = /to (\d+) (\w{3}) (\d\d):(\d\d) UTC/.exec(line)
    return x ? Date.UTC(2026, MON.indexOf(x[2] as string), Number(x[1]), Number(x[3]), Number(x[4])) : NaN
  }
  for (let k = 0; k < 6; k++) {
    await term.press({ key: 'page-back' })
    await settled(() => fills(w.reads, '15m') > 0)
  }
  expect(await axisEnd()).toBeLessThan(firstHeld)
  expect(fills(w.reads, '15m')).toBe(1)
  // The readout is on the last candle in view, an old one.
  const before = await axisEnd()
  await term.press({ key: 'page-fwd' })
  expect(await axisEnd()).toBeGreaterThan(before)
  await term.press({ key: 'last' })
  expect((await textsOf(term)).some(t => /^Looking back/.test(t))).toBe(false)
  expect((await textsOf(term)).some(t => /^last · /.test(t))).toBe(true)
  await term.unmount()
  // A 1h test, then 15m: Prev trade walks back through every trade, far past the 300 candles of 15m.
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const reply = String((await $.tool.call({ tool: TEST_TOOL_NAME, enter: 'close > open', hold: 2 } as never)).result ?? '')
  const total = Number(/of the (\d+) unseen trades/.exec(reply)?.[1])
  await $.command.run(typed('lab-chart', 'BTC 15m'))
  const step = await mountAt($, 'terminal', 120, 30)
  const m15 = new Map(all.map(c => [c.t, c] as const))
  for (let k = 0; k < 40; k++) await step.press({ key: 'trade-prev' })
  const texts = await textsOf(step)
  const line = texts.find(t => /^Trade \d+ of \d+ · /.test(t)) ?? ''
  expect(line.startsWith(`Trade ${total - 39} of ${total} · `)).toBe(true)
  expect(await (async () => {
    const x = /to (\d+) (\w{3}) (\d\d):(\d\d) UTC/.exec(texts.find(t => /^Looking back: /.test(t)) ?? '')
    return x ? Date.UTC(2026, MON.indexOf(x[2] as string), Number(x[1]), Number(x[3]), Number(x[4])) : NaN
  })()).toBeLessThan(firstHeld)
  // The readout sits on the quarter that closes the entry's hour (hh:45), and the way in shows.
  const readout = texts.find(t => /^\d+ back · /.test(t)) ?? ''
  const at = /· \w{3} (\d+) (\w{3}) (\d\d):(\d\d) UTC · /.exec(readout)
  expect(at?.[4]).toBe('45')
  const quarter = m15.get(Date.UTC(2026, MON.indexOf(at?.[2] ?? ''), Number(at?.[1]), Number(at?.[3]), 45))
  expect(quarter).toBeDefined()
  expect((quarter as Candle).t % H).toBe(45 * M)
  expect((await rasterOf(step)).join('')).toContain('▲')
  await step.press({ key: 'last' })
  expect((await textsOf(step)).some(t => /^Trade \d+ of/.test(t))).toBe(false)
  await step.unmount()
})

test('loading flag: while a press reads older candles the past line says "Loading older candles…", on the desktop and in the terminal; the render reads nothing', { timeoutMs: 120_000 }, async ($, on) => {
  const w = await gatedDesk($, on, 'desktop', 'BTC 15m')
  const all = seriesOf('15m')
  const pane = await mountAt($, 'desktop', colsOf(1400), 34)
  // Mounting and drawing read no older candles: only a press does.
  expect(w.big()).toBe(0)
  await pane.press({ key: 'earlier' })
  await settled(() => w.big() > 0)
  expect(w.big()).toBe(1)
  // The first press moved the chart at once (a page was at hand); the one read of older candles runs beside it.
  expect(await svgOf(pane)).toContain('>PAST<')
  expect((await textsOf(pane)).filter(t => /^Looking back|^Loading/.test(t))).toEqual(['Loading older candles…'])
  const term = await mountAt($, 'terminal', 120, 30)
  expect((await textsOf(term)).filter(t => /^Looking back|^Loading/.test(t))).toEqual(['Loading older candles…'])
  // More presses while it runs start no second read.
  await term.press({ key: 'page-back' })
  await pane.press({ key: 'earlier' })
  expect(w.big()).toBe(1)
  w.open()
  await settled(() => false, 20)
  const line = (await textsOf(pane)).find(t => /^Looking back|^Loading/.test(t)) ?? ''
  expect(line).toMatch(/^Looking back: .* UTC\. Press Now for the live chart\.$/)
  expect((await textsOf(term)).some(t => /^Looking back: /.test(t))).toBe(true)
  // And now the pages go on past the chart's own candles.
  for (let k = 0; k < 6; k++) await pane.press({ key: 'earlier' })
  expect(((await looked(pane, all))?.to ?? Infinity) < (all[all.length - 300] as Candle).t).toBe(true)
  expect(w.big()).toBe(1)
  await term.unmount()
  await pane.unmount()
})

test('the after-test jump lands in view in a narrow pane and a narrow terminal, and a surface with no way back stays live', { timeoutMs: 180_000 }, async ($, on) => {
  // The newest 15m candles all fall: a test on rising candles has no trade on the live chart, so the chart moves to the newest one.
  await deskD($, on, 'desktop', 'BTC 15m', { series: quietEnd })
  const narrow = await mountAt($, 'desktop', colsOf(320), 34)
  const reply = String((await $.tool.call({ tool: TEST_TOOL_NAME, enter: 'close > open', hold: 4, interval: '15m' } as never)).result ?? '')
  expect(reply).toMatch(/^None of the \d+ unseen trades are on the live chart: .* The chart now shows that one\. Press Now for the live chart\.$/m)
  const total = Number(/None of the (\d+) unseen/.exec(reply)?.[1])
  // About 50 candles are in view at 320 px: the trade is among them, its readout the one at rest (in the narrow form,
  // "Trade 75" over its result when one line does not fit) and named by the candles it is on.
  const jumped = await svgOf(narrow)
  expect(hits(jumped)).toBeLessThan(60)
  const read = readoutsOf(jumped).find(r => r.isPicked)
  expect(read?.words ?? '').toMatch(new RegExp(`^Trade ${total}(?!\\d)`))
  expect(hoversOf(jumped).some(h => h.names.includes(read?.k ?? -1))).toBe(true)
  expect((await menuOf(narrow)).value).toMatch(new RegExp(`:${total}$`))
  await narrow.unmount()
  // The same in a 60-column terminal: the way in and the way out both on the chart.
  const term = await mountAt($, 'terminal', 60, 30)
  await term.press({ key: 'last' })
  await $.tool.call({ tool: TEST_TOOL_NAME, enter: 'close > open', hold: 4, interval: '15m' } as never)
  expect((await textsOf(term)).some(t => t.startsWith(`Trade ${total} of ${total} · `))).toBe(true)
  const raster = (await rasterOf(term)).join('')
  expect(raster).toContain('◆')
  expect(raster).toContain('▲')
  await term.unmount()
  // A surface without the chart bar or the terminal's keys cannot come back from a look back: it draws the live chart.
  const last = quietEnd('15m').at(-1) as Candle
  for (const surface of ['vscode', 'mobile'] as const) {
    const other = (await $.ui.mount({ ...PANE, surface, props: { ...PANE.props, bodyColumns: 94, scroll: { offset: 0, bodyRows: 34 } } })) as unknown as Mounted
    const svg = await svgOf(other)
    expect([surface, svg.includes('>PAST<'), (await textsOf(other)).some(t => /^Looking back/.test(t))]).toEqual([surface, false, false])
    expect([surface, wordsOf(svg).includes(fmtPrice(last.c))]).toEqual([surface, true])
    await other.unmount()
  }
})

test('with the DaviddTech+ range on the chart the live view is narrower: a long trade framed at the live edge still shows its way in', { timeoutMs: 240_000 }, async ($, on) => {
  const TOOL = 'mcp__claude_ai_DaviddTech___analyze_asset'
  const OK = { content: [{ type: 'text' as const, text: '# BTC/USD brief' }], isError: false, structuredContent: BRIEF_FIXTURE }
  await deskD($, on, 'desktop', 'BTC 1h', { tools: ['Bash', TOOL], mcp: (server: string) => (server === 'claude_ai_DaviddTech_' ? OK : null) })
  const all = seriesOf('1h')
  // A line of Claude's own on every candle: a wider view of this chart would be too big a picture to keep its hover
  // values, so the frame keeps the member's zoom (with the range alone it steps out: the next test).
  await $.tool.call({ tool: CHART_TOOL_NAME, layers: [{ name: 'model', values: all.slice(-300).map(c => Math.round(c.c * 1.01 * 100) / 100) }] } as never)
  await $.tool.call({ tool: TEST_TOOL_NAME, enter: 'close > open', hold: 100 } as never)
  const pane = await mountAt($, 'desktop', colsOf(1400), 34)
  // The range takes room right of the candles, so the live view draws fewer than a page of a look back.
  const live = hits(await svgOf(pane))
  await pane.press({ key: 'earlier' })
  const page = hits(await svgOf(pane))
  await pane.press({ key: 'now' })
  expect(live).toBeLessThan(page)
  // A trade that ends near now and went in between the two counts back: framed for a page it would sit at the live
  // chart's edge, its way in left of the candles the live view draws.
  const backOf = (value: string) => all.filter(c => c.t > Number(value.split(':')[0])).length
  const row = (await menuOf(pane)).rows.find(r => backOf(r.value) >= live && backOf(r.value) < page - 6)
  expect(row).toBeDefined()
  await pane.select({ key: 'trades', value: (row as { value: string }).value })
  const t = Number((row as { value: string }).value.split(':')[0])
  const at = await looked(pane, all)
  // The chart looks back by a candle, a full page: the way in is on it.
  expect(at).not.toBeNull()
  expect([(at?.from ?? Infinity) <= t, t <= (at?.to ?? -Infinity)]).toEqual([true, true])
  expect(hits(await svgOf(pane))).toBe(page)
  expect((await menuOf(pane)).value).toBe((row as { value: string }).value)
  await pane.unmount()
})

test('with the DaviddTech+ range alone a long trade picked at the live edge steps the zoom out: the live chart draws its way in, and Now gives back the member\'s own zoom', { timeoutMs: 240_000 }, async ($, on) => {
  const TOOL = 'mcp__claude_ai_DaviddTech___analyze_asset'
  const OK = { content: [{ type: 'text' as const, text: '# BTC/USD brief' }], isError: false, structuredContent: BRIEF_FIXTURE }
  await deskD($, on, 'desktop', 'BTC 1h', { tools: ['Bash', TOOL], mcp: (server: string) => (server === 'claude_ai_DaviddTech_' ? OK : null) })
  await $.tool.call({ tool: TEST_TOOL_NAME, enter: 'close > open', hold: 100 } as never)
  const all = seriesOf('1h')
  const pane = await mountAt($, 'desktop', colsOf(1400), 34)
  const live = hits(await svgOf(pane))
  await pane.press({ key: 'earlier' })
  const page = hits(await svgOf(pane))
  await pane.press({ key: 'now' })
  expect(live).toBeLessThan(page)
  // The same trade as above: it ends near now and went in between the two counts back.
  const backOf = (value: string) => all.filter(c => c.t > Number(value.split(':')[0])).length
  const row = (await menuOf(pane)).rows.find(r => backOf(r.value) >= live && backOf(r.value) < page - 6)
  expect(row).toBeDefined()
  const value = (row as { value: string }).value
  await pane.select({ key: 'trades', value })
  // The picture draws each trade's readout once, so the wider view still has every hover value: the chart steps out
  // to more candles than a page, stays live, and the trade's way in is among them, its readout the one at rest.
  const svg = await svgOf(pane)
  expect(await looked(pane, all)).toBeNull()
  expect(hits(svg)).toBeGreaterThan(page)
  expect(backOf(value)).toBeLessThan(hits(svg))
  expect(svg.length).toBeLessThanOrEqual(110_000)
  expect(readoutsOf(svg).find(r => r.isPicked)?.words ?? '').toMatch(new RegExp(`^Trade ${(row as { label: string }).label.split(' · ')[0]} · `))
  expect((await menuOf(pane)).value).toBe(value)
  // Now drops the pick and its frame: the live chart at the member's own zoom.
  await pane.press({ key: 'now' })
  expect(hits(await svgOf(pane))).toBe(live)
  await pane.unmount()
})

test('a trade picked from the list that the layer no longer keeps reads as the test\'s own: no colour swatch, the test\'s row, the interval it was made on named on 15m', { timeoutMs: 180_000 }, async ($, on) => {
  const w = await deskD($, on)
  await $.tool.call({ tool: TEST_TOOL_NAME, enter: 'close > open', hold: 2 } as never)
  const pane = await mountAt($, 'desktop', colsOf(1400), 34)
  // The second page of the menu: trades older than the newest 20 the layer keeps, drawn from their own rows.
  await pane.select({ key: 'trades', value: 'older' })
  const pick = (await menuOf(pane)).rows.at(-1) as { value: string; label: string }
  const no = pick.label.split(' · ')[0]
  await pane.select({ key: 'trades', value: pick.value })
  const svg = await svgOf(pane)
  // One layer of trades: its readouts have no colour swatch (that is only for the test and the Swarm side by side),
  // and the picked one is on the test's own row like the others.
  const reads = readoutsOf(svg)
  const read = reads.find(r => r.isPicked)
  expect(read?.words ?? '').toMatch(new RegExp(`^Trade ${no} · `))
  expect(svg).not.toContain('width="8" height="8" rx="2"')
  const rowOf = (r: { svg: string }) => Number(/<text class="b q" x="[\d.]+" y="([\d.]+)"/.exec(r.svg)?.[1] ?? NaN)
  const others = reads.filter(r => !r.isPicked && !/^\d+ rp/.test(r.svg))
  if (others.length > 0) expect(rowOf(read as { svg: string })).toBe(Math.max(...others.map(rowOf)))
  // On 15m the same trade says the interval it was made on.
  await pane.press({ key: 'iv-15m' })
  await settled(() => w.reads.some(r => r.interval === '15m'))
  expect((await menuOf(pane)).value).toBe(pick.value)
  expect(readoutsOf(await svgOf(pane)).find(r => r.isPicked)?.words ?? '').toMatch(new RegExp(`^Trade ${no} on 1h · `))
  await pane.press({ key: 'now' })
  await pane.unmount()
})
