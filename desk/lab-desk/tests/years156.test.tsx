// Dates said about a test's trades and about the place the chart is looked back to (1.5.6): a day of another year says
// its year; a day of this year is said as it always was.

import { expect, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

import type { Candle } from '../types'
import { CHART_TOOL_NAME, READ_TOOL_NAME, TEST_TOOL_NAME, tradesSaid } from '../hooks/register'
import { fmtPrice } from '../hooks/data'
import { spanWords } from '../hooks/svg'
import { landSwitch, parseListCsv, putTestList, rowKey, switchLostWords, testListReset } from '../hooks/testlist'
import type { TestRow } from '../hooks/testlist'
import { BANNED, H, NOW, listOn, plain, rangeDesk, settled, typed } from './fixtures-c'
import type { RangeWorld } from './fixtures-c'
import { mountOf, textsOf } from './fixtures-fix1'

const D = 86_400_000
const said = (o: Partial<Parameters<typeof tradesSaid>[0]>) => tradesSaid({ on: 0, total: 3, where: 'desktop', now: NOW, ...o })

test('the newest and the oldest trade say their year when it is not this one', () => {
  // The two dates the audit found (daily candles, the clock in late 2026).
  expect(said({ newest: Date.UTC(2025, 0, 21), isDaily: true })).toMatch(/: the newest one is from 21 Jan 2025\. /)
  expect(said({ newest: Date.UTC(2025, 7, 18), isDaily: true })).toMatch(/: the newest one is from 18 Aug 2025\. /)
  expect(said({ total: 1, newest: Date.UTC(2025, 7, 18, 14), isDaily: false })).toMatch(/: it is from 18 Aug 2025, 14:00 UTC\. /)
  expect(said({ on: 40, total: 87, oldest: Date.UTC(2022, 4, 9), isDaily: true })).toMatch(/are on the chart, back to 9 May 2022; the other 47 /)
  expect(said({ on: 87, total: 87, oldest: Date.UTC(2025, 11, 31), isDaily: true })).toMatch(/are on the chart, back to 31 Dec 2025; /)
  // This year's are as they were.
  expect(said({ newest: Date.UTC(2026, 0, 1), isDaily: true })).toMatch(/: the newest one is from 1 Jan\. /)
  expect(said({ newest: Date.UTC(2026, 9, 3, 6), isDaily: false })).toMatch(/: the newest one is from 3 Oct, 06:00 UTC\. /)
  expect(said({ on: 40, total: 87, oldest: Date.UTC(2026, 4, 9) })).toMatch(/, back to 9 May; /)
})

/** 2,400 daily candles, falling every day since 1 Sep 2025, so a rule that waits for a rising day finds none after it. */
const QUIET = Date.UTC(2025, 8, 1)
const DAYS: Candle[] = plain(2400, D).map(k => (k.t < QUIET ? k : { ...k, o: k.c + 40, h: k.c + 90 }))

const ask = async ($: Engine, tool: string, args: Record<string, unknown>) => String((await $.tool.call({ tool, ...args } as never)).result ?? '')
const listIn = (w: RangeWorld, text: string) => parseListCsv([...w.files].find(([p]) => p.endsWith(/^Test trades: (\S+\.csv) /m.exec(text)?.[1] ?? '?'))?.[1] ?? '')?.rows ?? []

test('a test whose newest trade is more than a year old: the reply, the chart line and the report all give the year', { timeoutMs: 60_000 }, async ($, on) => {
  const rides: string[] = []
  on('prompt.submit', (_, e) => (rides.push(...(e.context ?? [])), { text: e.text }))
  const w = await rangeDesk($, on, 'desktop', { series: () => DAYS })
  await $.command.run(typed('lab-chart', 'BTC 1d'))
  const text = await ask($, TEST_TOOL_NAME, { coin: 'BTC', interval: '1d', enter: 'close > open', hold: 5 })
  const last = listIn(w, text).at(-1)
  expect(new Date(last?.t ?? 0).getUTCFullYear()).toBe(2025)
  const day = `${new Date(last?.t ?? 0).getUTCDate()} Aug 2025`
  expect(text).toContain(`the newest one is from ${day}. The chart now shows that one.`)
  // Where the chart went, in the same reply and in the report for the member's AI.
  expect(text).toMatch(/The chart now shows BTC 1d, looking back to \d+ \w{3} 2025 UTC/)
  expect(await ask($, READ_TOOL_NAME, { candles: 3 })).toMatch(/Looking back: candles up to \d+ \w{3} 2025 UTC, not live\./)
  expect(await ask($, CHART_TOOL_NAME, { readout: 1 })).toMatch(/The terminal readout is on the \d+ \w{3} 2025 UTC candle\./)
  await $.prompt.submit({ text: 'what do you see?' } as never)
  expect(rides.join('\n')).toMatch(/looking back to \d+ \w{3} 2025 UTC, not live/)
  expect(text).not.toMatch(BANNED)
})

test('the readout while looking back: counted from the last candle in view, as the terminal draws it', { timeoutMs: 60_000 }, async ($, on) => {
  await rangeDesk($, on, 'terminal', { series: () => DAYS })
  await $.command.run(typed('lab-chart', 'BTC 1d'))
  await ask($, TEST_TOOL_NAME, { coin: 'BTC', interval: '1d', enter: 'close > open', hold: 5 })
  const end = /Looking back: candles up to (\d+ \w{3} 2025) UTC, not live\./.exec(await ask($, READ_TOOL_NAME, { candles: 1 }))?.[1] ?? ''
  expect(end).not.toBe('')
  expect(await ask($, CHART_TOOL_NAME, { readout: 0 })).toContain(`The terminal readout is on the ${end} UTC candle.`)
  // The terminal pane, five candles back from there, reads out that same candle (its o, h, l, c line).
  const said = /The terminal readout is on the (\d+) (\w{3}) (\d{4}) UTC candle\./.exec(await ask($, CHART_TOOL_NAME, { readout: 5 }))
  const at = Date.parse(`${said?.[1]} ${said?.[2]} ${said?.[3]} 12:00Z`)
  expect(at).toBe(Date.parse(`${end} 12:00Z`) - 5 * D)
  const pane = await mountOf($, 'terminal', 100, 34)
  const words = (await textsOf(pane)).join('\n')
  await pane.unmount()
  expect(words).toContain(fmtPrice((DAYS.find(k => k.t === at) as Candle).c))
})

test('the desk says that year too: a place on 1w from before the 1d candles start, then the 1d chart', { timeoutMs: 60_000 }, async ($, on) => {
  // Weekly candles reach years further back than the daily ones (which start in April 2020).
  const weeks = plain(700, 7 * D)
  const w = await rangeDesk($, on, 'desktop', { series: iv => (iv === '1w' ? weeks : DAYS) })
  await $.command.run(typed('lab-chart', 'BTC 1w'))
  let read = ''
  for (let k = 0; k < 40 && !/candles up to \d+ \w{3} 201\d UTC/.test(read); k++) {
    await ask($, CHART_TOOL_NAME, { view: 'earlier' })
    read = await ask($, READ_TOOL_NAME, { candles: 1 })
  }
  expect(read).toMatch(/Looking back: candles up to \d+ \w{3} 201\d UTC, not live\./)
  await $.command.run(typed('lab-chart', 'BTC 1d'))
  await settled(() => w.toasts.some(t => t.includes('the chart is live again')))
  expect(w.toasts.filter(t => t.includes('the chart is live again'))).toEqual(['The 1d candles the desk can read start 21 Apr 2020, so the chart is live again. That place is on 1w.'])
})

test('a timeframe switch that leaves the place behind says the year the candles start', () => {
  expect(switchLostWords(14, '1d', Date.UTC(2023, 9, 26), '1w', NOW)).toBe('Trade 14 is older than the 1d candles the desk can read (they start 26 Oct 2023). It is on 1w.')
  expect(switchLostWords(14, '15m', Date.UTC(2026, 9, 26), '1h', NOW)).toBe('Trade 14 is older than the 15m candles the desk can read (they start 26 Oct). It is on 1h.')
  const all = DAYS.slice(0, 300)
  const land = landSwitch({ pick: null, past: { coin: 'BTC', interval: '1d', end: (all[0] as Candle).t - 9 * D } }, { coin: 'BTC', interval: '1d', from: '1w', all, isAll: true, now: NOW })
  expect(land.toast).toMatch(/^The 1d candles the desk can read start \d+ \w{3} 2020, so the chart is live again\./)
  // A picked trade left behind says it through the same call.
  testListReset()
  const list = listOn(plain(400, H, Date.UTC(2023, 9, 20)), '1h', 5)
  putTestList(list)
  const row = list.rows[0] as TestRow
  const later = DAYS.filter(k => k.t >= Date.UTC(2023, 9, 26))
  const lost = landSwitch({ pick: { coin: 'BTC', interval: '1d', key: rowKey(row), layer: 'test' }, past: null }, { coin: 'BTC', interval: '1d', from: '1h', all: later, isAll: true, now: NOW })
  expect(lost.toast).toBe('Trade 1 is older than the 1d candles the desk can read (they start 26 Oct 2023). It is on 1h.')
  testListReset()
})

test('the span over a chart looked back on: a year that is not this one, said once when both days are of it', () => {
  const at = (y: number, m: number, d: number, h = 0) => Date.UTC(y, m - 1, d, h)
  expect(spanWords(at(2025, 7, 26), at(2025, 10, 10), true, NOW)).toBe('26 Jul to 10 Oct 2025')
  expect(spanWords(at(2025, 12, 2, 3), at(2025, 12, 4, 9), false, NOW)).toBe('2 Dec 03:00 to 4 Dec 2025 09:00')
  // Over a new year each day says its own, this year's none.
  expect(spanWords(at(2025, 12, 20), at(2026, 2, 3), true, NOW)).toBe('20 Dec 2025 to 3 Feb')
  expect(spanWords(at(2024, 12, 20), at(2025, 2, 3), true, NOW)).toBe('20 Dec 2024 to 3 Feb 2025')
  // This year's are as they were.
  expect(spanWords(at(2026, 7, 26), at(2026, 10, 10), true, NOW)).toBe('26 Jul to 10 Oct')
  expect(spanWords(at(2026, 11, 2, 3), at(2026, 11, 4, 9), false, NOW)).toBe('2 Nov 03:00 to 4 Nov 09:00')
})

/** The pane's "Looking back" line at a width. */
async function pastLineAt($: Engine, surface: 'desktop' | 'terminal', columns: number): Promise<string> {
  const pane = await mountOf($, surface, columns, 34)
  const line = (await textsOf(pane)).find(t => t.startsWith('Looking back')) ?? ''
  await pane.unmount()
  return line
}
const YEARED = '\\d+ \\w{3} 2025'
for (const surface of ['desktop', 'terminal'] as const)
  test(`the pane's own line over an older chart gives the year (${surface})`, { timeoutMs: 60_000 }, async ($, on) => {
    await rangeDesk($, on, surface, { series: () => DAYS })
    await $.command.run(typed('lab-chart', 'BTC 1d'))
    await ask($, TEST_TOOL_NAME, { coin: 'BTC', interval: '1d', enter: 'close > open', hold: 5 })
    // The very day chart_read names is the last one the pane says.
    const end = /Looking back: candles up to (\d+ \w{3} 2025) UTC, not live\./.exec(await ask($, READ_TOOL_NAME, { candles: 1 }))?.[1] ?? '?'
    const line = await pastLineAt($, surface, 100)
    expect(line).toMatch(new RegExp(`^Looking back: \\d+ \\w{3} to ${YEARED} UTC\\. Press Now for the live chart\\.$`))
    expect(line).toContain(` to ${end} UTC.`)
    if (surface === 'desktop') return
    // With no room for the year and the whole line the end gets shorter: the days stay as long as they did before.
    const [full, shorter] = [line.length, line.length - 'the live chart'.length + 'live'.length]
    expect(await pastLineAt($, surface, full)).toMatch(/ UTC\. Press Now for the live chart\.$/)
    for (const columns of [full - 1, full - ' 2025'.length, shorter]) expect(await pastLineAt($, surface, columns)).toMatch(new RegExp(` to ${YEARED} UTC\\. Press Now for live\\.$`))
    expect(await pastLineAt($, surface, shorter - 1)).toBe('Looking back. Press Now for the live chart.')
  })

const dayYear = (t: number) => `${new Date(t).getUTCDate()} ${new Date(t).toUTCString().slice(8, 11)} ${new Date(t).getUTCFullYear()}`

test("chart_read's trade lines give the year as the line above them does", { timeoutMs: 60_000 }, async ($, on) => {
  const w = await rangeDesk($, on, 'desktop', { series: iv => (iv === '1w' ? plain(350, 7 * D) : DAYS) })
  await $.command.run(typed('lab-chart', 'BTC 1d'))
  const rows = listIn(w, await ask($, TEST_TOOL_NAME, { coin: 'BTC', interval: '1d', enter: 'close > open', hold: 5 }))
  const last = rows.at(-1) as TestRow
  const inOut = (r: TestRow) => `Trade ${r.no} · in ${dayYear(r.t)} at ${fmtPrice(r.entry)} · out ${dayYear(r.t2)} at ${fmtPrice(r.exit)} · `
  // The newest one, which the test picked, and an older one picked from the list.
  const read = await ask($, READ_TOOL_NAME, { candles: 1 })
  expect(read).toContain(`\nPicked trade: ${inOut(last)}`)
  expect(read).toContain(`\nNewest test trade: ${inOut(last)}`)
  const old = rows.find(r => new Date(r.t).getUTCFullYear() === 2024 && new Date(r.t2).getUTCFullYear() === 2025) ?? (rows[2] as TestRow)
  await ask($, CHART_TOOL_NAME, { trade: String(old.no) })
  expect(await ask($, READ_TOOL_NAME, { candles: 1 })).toContain(`\nPicked trade: ${inOut(old)}`)
  // On another timeframe: the candle it is drawn on says it too.
  await $.command.run(typed('lab-chart', 'BTC 1w'))
  expect(await ask($, READ_TOOL_NAME, { candles: 1 })).toMatch(new RegExp(`^Newest test trade: Trade ${last.no} on 1d · in ${dayYear(last.t)} .*; made on 1d, shown on 1w, drawn on the ${YEARED} candle\\.$`, 'm'))
})

test('a picked trade of a layer with no list gives the year too', { timeoutMs: 60_000 }, async ($, on) => {
  const weeks = plain(350, 7 * D)
  await rangeDesk($, on, 'desktop', { series: () => weeks })
  await $.command.run(typed('lab-chart', 'BTC 1w'))
  const [a, b] = [(weeks.at(-60) as Candle).t, (weeks.at(-57) as Candle).t]
  const spans = [{ from: a, to: b, trade: 'won', info: { no: 1, of: 1, side: 'long', entry: 50_000, exit: 50_500, ret: 0.01, how: 'closed by the rule' } }]
  await ask($, CHART_TOOL_NAME, { layers: [{ name: 'my trades', spans }] })
  await ask($, CHART_TOOL_NAME, { trade: '1' })
  const read = await ask($, READ_TOOL_NAME, { candles: 1 })
  expect(read).toContain(`\nPicked trade: Trade 1 · in ${dayYear(a)} at 50,000 · out ${dayYear(b)} at 50,500 · `)
  expect(read).not.toContain('Newest test trade')
})

test("a trade of this year is said as it always was", { timeoutMs: 60_000 }, async ($, on) => {
  await rangeDesk($, on)
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  await ask($, TEST_TOOL_NAME, { coin: 'BTC', interval: '1h', enter: 'close > open', hold: 2 })
  await ask($, CHART_TOOL_NAME, { trade: 'newest' })
  const read = await ask($, READ_TOOL_NAME, { candles: 1 })
  expect(read).toMatch(/^Picked trade: Trade \d+ · in \d+ \w{3} \d\d:\d\d at /m)
  expect(read).toMatch(/^Newest test trade: Trade \d+ · in \d+ \w{3} \d\d:\d\d at /m)
})
