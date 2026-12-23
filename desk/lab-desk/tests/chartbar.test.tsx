// 1.5.2: the chart looks back within the candles it holds (the desktop chart bar, the terminal's keys), says so in a
// past line and a PAST tag with no live price, lists a test's trades in a Trades menu, draws each trade as the test
// picture does, and adds a trade's line to the readout of each candle inside it.

import { expect, mock, test } from 'claude-code/testing'

import type { On } from 'claude-code'

import type { Candle, TradeInfo } from '../types'
import { parseCandles } from '../hooks/data'
import { compute, specsOf } from '../hooks/indicators'
import type { Study } from '../hooks/indicators'
import { addLayers, layerMarks, layersFromStore, tradeInfoOf } from '../hooks/layers'
import { SWARM_TOOL_NAME, TEST_TOOL_NAME } from '../hooks/register'
import { MAX_SVG, autoPitch, deskSvg, tradeLine, tradeRow, viewCount } from '../hooks/svg'
import { NOW, PANE, candlesFixture, engine, typed } from './fixtures'

const HOUR = 3_600_000
const T0 = Date.UTC(2026, 10, 10, 0, 0, 0)
const wave: Candle[] = Array.from({ length: 80 }, (_, i) => {
  const c = 100 + Math.sin(i / 6) * 8
  return { t: T0 + i * HOUR, o: c - 0.5, h: c + 2, l: c - 2, c, v: 10 }
})
const at = (i: number) => (wave[i] as Candle).t
const close = (i: number) => (wave[i] as Candle).c
const held = parseCandles(candlesFixture(300))
const hits = (svg: string) => svg.split('class="hit"').length - 1
const words = (svg: string) => svg.replace(/<[^>]+>/g, '')

function memStore(on: On): Map<string, unknown> {
  const m = new Map<string, unknown>()
  on('store.get', (_, e) => ({ value: m.get(e.key) }))
  on('store.set', (_, e) => {
    m.set(e.key, e.value)
    return { value: undefined }
  })
  on('store.delete', (_, e) => {
    m.delete(e.key)
    return { value: undefined }
  })
  on('store.keys', () => ({ value: [...m.keys()] }))
  return m
}

/** A long trade from candle i to j with a 2% stop and a 4% take profit. */
function trade(no: number, i: number, j: number, ret: number, how = 'closed by the rule'): { from: number; to: number; trade: string; info: TradeInfo } {
  return { from: at(i), to: at(j), trade: ret > 0 ? 'won' : 'lost', info: { no, of: 3, side: 'long', entry: close(i), exit: close(j), ret, how, stop: 0.02, take: 0.04 } }
}

test('looking back: the candles end earlier, a muted PAST tag, no live price line or pulse', () => {
  const live = deskSvg({ candles: held, cursor: 0, fan: null, live: true, width: 720, pitch: 8 }, '1h', 'BTC', null)
  const past = deskSvg({ candles: held, cursor: 0, fan: null, live: true, width: 720, pitch: 8, back: 100 }, '1h', 'BTC', null)
  expect(live).not.toContain('>PAST<')
  expect(live).toContain('stroke-dasharray="1 3"')
  expect(past).toContain('>PAST<')
  expect(past).not.toContain('stroke-dasharray="1 3"')
  expect(past).not.toContain('class="lp"')
  // The same picture as the candles that end 100 back, drawn as a chart looking back.
  expect(past).toBe(deskSvg({ candles: held.slice(0, 200), cursor: 0, fan: null, width: 720, pitch: 8, past: true }, '1h', 'BTC', null))
  // viewCount says how many candles a look back shows: what a page and the pane's past line are worked out from.
  expect(hits(past)).toBe(viewCount(held.slice(0, 200), 720, 8))
  // Back 0 is the live chart, unchanged.
  expect(deskSvg({ candles: held, cursor: 0, fan: null, live: true, width: 720, pitch: 8, back: 0 }, '1h', 'BTC', null)).toBe(live)
})

test('trades as the test picture draws them: zones from 24 px wide, else lines; flat muted; older trades as before', () => {
  const { next } = addLayers([], 'ETH', { name: 'test', color: '#8bc34a', spans: [trade(1, 20, 32, 0.012), trade(2, 50, 52, -0.0004, 'closed at the stop'), trade(3, 60, 70, 0.00001)] }, wave, NOW)
  // The prices and how each closed survive the saved round trip.
  const kept = layersFromStore(JSON.parse(JSON.stringify(next)))
  expect(kept[0]?.spans?.map(s => s.info?.no)).toEqual([1, 2, 3])
  const marks = layerMarks(kept, 'ETH', wave)
  expect(marks.filter(m => m.info).length).toBe(3)
  for (const theme of ['dark', 'light'] as const) {
    const svg = deskSvg({ candles: wave, cursor: 0, fan: null, marks, theme, width: 720, pitch: 8 }, '1h', 'ETH', null)
    // The two wide trades (12 and 10 candles, 96 and 80 px) each get a take profit and a stop zone; the 2-candle one (16 px) none.
    expect(svg.match(new RegExp(`fill-opacity="${theme === 'dark' ? '\\.16' : '\\.12'}"`, 'g'))).toHaveLength(4)
    // Each: the dashed line from entry to exit; the take profit and stop lines; the entry line; never a pointer target.
    expect(svg.match(/stroke-width="1\.5" stroke-dasharray="4 3"/g)).toHaveLength(3)
    expect(svg.match(/<line [^>]*stroke-width="1\.5"\/>/g)?.length).toBeGreaterThanOrEqual(6)
    expect(svg).toContain('<g clip-path="url(#pp)" pointer-events="none">')
    // A result that rounds to nothing is drawn in the muted ink.
    const muted = theme === 'dark' ? '#9198a1' : '#6b7280'
    expect(svg).toContain(`stroke="${muted}" stroke-width="1.5" stroke-dasharray="4 3"`)
  }
  // A trade saved before 1.5.2 (no prices) and one whose prices are off keep the old look.
  const old = addLayers([], 'ETH', { name: 'test', spans: [{ from: at(20), to: at(30), trade: 'won' }, { ...trade(2, 40, 45, -0.01), info: { ...trade(2, 40, 45, -0.01).info, side: 'up' } }] }, wave, NOW).next
  expect(tradeInfoOf({ ...trade(1, 1, 2, 0.01).info, entry: Number.NaN })).toBeNull()
  const oldSvg = deskSvg({ candles: wave, cursor: 0, fan: null, marks: layerMarks(old, 'ETH', wave) }, '1h', 'ETH', null)
  expect(oldSvg.match(/stroke-dasharray="3 2"/g)).toHaveLength(2)
  expect(oldSvg).not.toContain('stroke-width="1.5" stroke-dasharray="4 3"')
})

test('each candle inside a trade shows the trade\'s one readout: whole from 560 px, the short form narrower', () => {
  const marks = layerMarks(addLayers([], 'ETH', { name: 'test', spans: [trade(14, 30, 42, -0.0004, 'closed by the rule')] }, wave, NOW).next, 'ETH', wave)
  const info = marks[0]?.info as TradeInfo
  const long = tradeLine(info, at(30), at(42), false)
  expect(long).toBe(`Trade 14 · in 11 Nov 06:00 at ${long.split(' at ')[1]?.split(' ·')[0]} · out 18:00 at ${long.split(' at ')[2]?.split(' ·')[0]} · Lost 0.04% · closed by the rule`)
  const short = 'Trade 14 · Lost 0.04% · closed by the rule'
  const prices = long.slice('Trade 14 · '.length, long.indexOf(' · Lost'))
  // Wide: the whole line, drawn once in the trade's own readout; the 13 candles from the entry to the exit name it
  // (q0, which the style turns into showing it), none outside.
  const wide = deskSvg({ candles: wave, cursor: 0, fan: null, marks, width: 1000, pitch: 12 }, '1h', 'ETH', null)
  const groups = wide.split('<g class="c">').slice(1)
  const readout = (svg: string) => svg.split('<g class="r r0"')[1]?.split('</g></g>')[0] ?? ''
  expect(words(readout(wide))).toContain(long)
  expect(words(wide).split('Trade 14').length - 1).toBe(1)
  expect(groups.filter(g => /<g class="h[^"]* q0[ "]/.test(g)).length).toBe(13)
  expect(wide).toContain('svg:has(.c:hover>.q0) .r0{display:inline}')
  // The hover takes no pointer of its own: one hit box a candle, as before.
  expect(hits(wide)).toBe(groups.length)
  // 720: the line does not fit in one, so its way in and out takes a second line.
  const mid = readout(deskSvg({ candles: wave, cursor: 0, fan: null, marks, width: 720, pitch: 8 }, '1h', 'ETH', null))
  expect([words(mid).includes(short), words(mid).includes(prices)]).toEqual([true, true])
  const narrow = deskSvg({ candles: wave, cursor: 0, fan: null, marks, width: 480, pitch: 6 }, '1h', 'ETH', null)
  expect(words(narrow)).toContain(short)
  expect(words(narrow)).not.toContain(prices)
})

test('a line of Claude\'s own in a lower pane that covers under a third of the view goes in the legend instead', () => {
  const total = (from: number): Study => ({
    id: 'layer Running total %',
    label: 'Running total %',
    kind: 'plot',
    pane: 'lower',
    series: [{ name: 'Running total %', values: held.map((_, i) => (i >= from ? (i - from) / 10 : null)), style: 'line' }],
    ink: '#8bc34a',
  })
  const sparse = deskSvg({ candles: held, cursor: 0, fan: null, studies: [total(290)], width: 720, pitch: 8 }, '1h', 'BTC', null)
  const full = deskSvg({ candles: held, cursor: 0, fan: null, studies: [total(0)], width: 720, pitch: 8 }, '1h', 'BTC', null)
  const height = (svg: string) => Number(/viewBox="0 0 \d+ (\d+)"/.exec(svg)?.[1])
  expect(height(full) - height(sparse)).toBe(96)
  expect(words(sparse)).toMatch(/Running total % 0\.9/)
})

test('20 trades with stops, 200 pins and five indicators at the narrowest zoom stay under the size limit, trades kept', { timeoutMs: 20000 }, () => {
  const cs = parseCandles(candlesFixture(300))
  const spans = Array.from({ length: 20 }, (_, k) => {
    const i = 100 + k * 9
    const ret = k % 3 === 0 ? -0.0123 : 0.0234
    return { from: (cs[i] as Candle).t, to: (cs[i + 6] as Candle).t, trade: ret > 0 ? 'won' : 'lost', info: { no: k + 1, of: 20, side: 'long', entry: (cs[i] as Candle).c, exit: (cs[i + 6] as Candle).c, ret, how: 'closed at the stop', stop: 0.02, take: 0.04 } }
  })
  const pins = Array.from({ length: 200 }, (_, k) => ({ time: (cs[99 + k] as Candle).t, dir: 'up', label: '+1.2%' }))
  const marks = layerMarks(addLayers([], 'BTC', { name: 'test', color: '#8bc34a', spans, pins }, cs, NOW).next, 'BTC', cs)
  const studies = specsOf(['ema 20', 'ema 50', 'bb 20 2', 'rsi 14', 'macd 12 26 9']).map(s => compute(s, cs))
  for (const width of [720, 1400]) {
    for (const fluid of [false, true]) {
      const svg = deskSvg({ candles: cs, cursor: 0, fan: null, marks, studies, width, pitch: 3, fluid, live: true, named: [{ name: 'Past test trades', ink: '#8bc34a', marks, of: 20 }] }, '1h', 'BTC', null)
      expect(svg.length).toBeLessThanOrEqual(MAX_SVG)
      expect(svg).not.toContain('<script')
      // At the asked width every trade keeps its look; a fluid chart may widen its candles, never drop the trades first.
      if (fluid) expect(svg).toContain('stroke-width="1.5" stroke-dasharray="4 3"')
      else expect(svg.match(/stroke-width="1\.5" stroke-dasharray="4 3"/g)).toHaveLength(20)
    }
  }
})

test('the desktop chart bar: Earlier looks back a page, the past line and Now say how back, − and + zoom, practice hides it', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(300) })
  mock.clock(on, { now: NOW })
  memStore(on)
  const toasts: string[] = []
  on('ui.toast', (_, e) => {
    toasts.push(e.text)
    return { value: undefined }
  })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const svg = async () => String((await pane.find({ type: 'Svg' }))?.props?.source ?? '')
  const button = async (key: string) => (await pane.find({ type: 'Button', key }))?.props as { label?: string; dimColor?: boolean; variant?: string } | undefined
  // Live: Later and Now are off, no past line.
  expect((await button('earlier'))?.label).toBe('◀ Earlier')
  expect((await button('later'))?.dimColor).toBe(true)
  expect((await button('now'))?.dimColor).toBe(true)
  expect(await pane.find({ type: 'Text', text: /^Looking back/ })).toBeUndefined()
  await pane.press({ key: 'later' })
  expect(toasts.at(-1)).toBe('The chart is live.')
  // Earlier: back two thirds of the view; the chart says PAST, the line says from when to when, Now is the one white button.
  const w = 770
  const n = viewCount(held, w, autoPitch(w))
  const page = Math.round((n * 2) / 3)
  await pane.press({ key: 'earlier' })
  expect(await svg()).toContain('>PAST<')
  expect(hits(await svg())).toBe(viewCount(held.slice(0, 300 - page), w, autoPitch(w)))
  const line = (await pane.find({ type: 'Text', text: /^Looking back: / }))?.text ?? ''
  expect(line).toMatch(/^Looking back: \d+ \w{3} \d\d:\d\d to \d+ \w{3} \d\d:\d\d UTC\. Press Now for the live chart\.$/)
  expect((await button('now'))?.variant).toBe('primary')
  expect((await button('explain'))?.variant).toBeUndefined()
  // Later by the same page is the live chart again; so is Now from further back.
  await pane.press({ key: 'later' })
  expect(await svg()).not.toContain('>PAST<')
  await pane.press({ key: 'earlier' })
  await pane.press({ key: 'earlier' })
  expect(hits(await svg())).toBe(viewCount(held.slice(0, 300 - 2 * page), w, autoPitch(w)))
  await pane.press({ key: 'now' })
  expect(await svg()).not.toContain('>PAST<')
  expect(await pane.find({ type: 'Text', text: /^Looking back/ })).toBeUndefined()
  // − shows more candles (the next narrower step), + fewer; the closest step is the last.
  await pane.press({ key: 'zoom-out' })
  await pane.press({ key: 'earlier' })
  expect(hits(await svg())).toBe(viewCount(held.slice(0, 300 - Math.round((viewCount(held, w, 8) * 2) / 3)), w, 8))
  await pane.press({ key: 'now' })
  await pane.press({ key: 'zoom-in' })
  await pane.press({ key: 'zoom-in' })
  expect((await button('zoom-in'))?.dimColor).toBe(true)
  await pane.press({ key: 'zoom-in' })
  expect(toasts.at(-1)).toBe('This is the closest view.')
  // Another coin opens live.
  await pane.press({ key: 'earlier' })
  expect(await svg()).toContain('>PAST<')
  await pane.select({ key: 'coin', value: 'ETH' })
  expect(await svg()).not.toContain('>PAST<')
  // Practice hides the bar, so the two states never look alike.
  await pane.press({ key: 'replay' })
  expect(await button('earlier')).toBeUndefined()
  expect(await pane.find({ type: 'Select', key: 'trades' })).toBeUndefined()
  await pane.unmount()
})

test('after a test the Trades menu lists its trades, newest first; picking one puts it in view', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(600) })
  mock.clock(on, { now: NOW })
  const store = memStore(on)
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await pane.find({ type: 'Select', key: 'trades' })).toBeUndefined()
  await $.tool.call({ tool: TEST_TOOL_NAME, enter: 'close > open', hold: 2 })
  // The arrows on the chart say each result the same way: +1.2%, −0.04%, with a real minus.
  const saved = [...store.values()].flatMap(v => (Array.isArray(v) ? v : [])).find(l => l && typeof l === 'object' && (l as { name?: string }).name === 'test') as { pins: { label: string }[] }
  expect(saved.pins.every(p => /^([+−]\d+\.\d+|0\.00?)%$/.test(p.label))).toBe(true)
  const menu = await pane.find({ type: 'Select', key: 'trades' })
  const options = (menu?.props.options ?? []) as { value: string; label: string }[]
  expect(menu?.props.label).toBe('Trades')
  // 1.5.5: the menu lists the test's whole list a page at a time: its count first, "Newest trade", the page's rows,
  // then "Older trades…" while there are more.
  expect(options[0]?.value).toBe('none')
  expect(options[0]?.label).toMatch(/^\d+ trades · \d+ won$/)
  expect(options[1]).toEqual({ value: 'newest', label: 'Newest trade' })
  const rows = options.filter(o => /^\d+:\d+:\d+$/.test(o.value))
  expect(rows.length).toBeGreaterThan(5)
  expect(rows.length).toBeLessThanOrEqual(30)
  for (const o of rows) expect(o.label).toMatch(/^\d+ · \d+ \w{3} \d\d:\d\d · (Won|Lost|Flat) \d+\.\d+% · (closed after 2 candles|still open)( · in view)?$/)
  // Newest first: the numbers count down.
  const nos = rows.map(o => Number(o.label.split(' · ')[0]))
  expect(nos).toEqual([...nos].sort((a, b) => b - a))
  // The oldest on the page: the chart looks back to it, and its candles carry its line.
  const oldest = rows.at(-1) as { value: string; label: string }
  await pane.select({ key: 'trades', value: oldest.value })
  expect((await pane.find({ type: 'Select', key: 'trades' }))?.props.value).toBe(oldest.value)
  expect(await pane.find({ type: 'Text', text: /^Looking back: / })).toBeDefined()
  const svg = String((await pane.find({ type: 'Svg' }))?.props?.source ?? '')
  expect(words(svg)).toContain(`Trade ${oldest.label.split(' · ')[0]} · in `)
  expect(words(svg)).toMatch(/Past test trades · \d+ of \d+ in view/)
  // A row is the trade's number, its entry time, its result and how it closed.
  expect(tradeRow({ no: 14, of: 14, side: 'long', entry: 1, exit: 1, ret: -0.0004, how: 'closed at the take profit' }, Date.UTC(2026, 11, 12, 9), false)).toBe('14 · 12 Dec 09:00 · Lost 0.04% · take profit')
  expect(tradeRow({ no: 3, of: 14, side: 'short', entry: 1, exit: 1, ret: 0.012, how: 'closed by the rule' }, Date.UTC(2026, 11, 12), true)).toBe('3 · 12 Dec · Won 1.2% · rule')
  await pane.unmount()
})

test('the terminal: Earlier and Later page, Prev and Next trade step through the trades, Last is live again', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(600) })
  mock.clock(on, { now: NOW })
  memStore(on)
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  await $.tool.call({ tool: TEST_TOOL_NAME, enter: 'close > open', hold: 2 })
  const term = await $.ui.mount({ ...PANE, surface: 'terminal' })
  // The keys the engine takes: a lowercase letter each. No zoom here: the terminal draws one candle a column.
  const keyOf = async (key: string) => ((await term.find({ type: 'Button', key }))?.props as { hotkey?: string } | undefined)?.hotkey
  expect([await keyOf('page-back'), await keyOf('page-fwd'), await keyOf('trade-prev'), await keyOf('trade-next')]).toEqual(['b', 'f', 'p', 't'])
  expect(await term.find({ type: 'Button', key: 'zoom-in' })).toBeUndefined()
  await term.press({ key: 'page-back' })
  expect(await term.find({ type: 'Text', text: /^Looking back: .* UTC\. Press Now for the live chart\.$/ })).toBeDefined()
  await term.press({ key: 'page-fwd' })
  expect(await term.find({ type: 'Text', text: /^Looking back/ })).toBeUndefined()
  // Prev trade from none: the newest; again: the one before it, and the readout on its entry candle.
  await term.press({ key: 'trade-prev' })
  const first = (await term.find({ type: 'Text', text: /^Trade \d+ of \d+ · / }))?.text ?? ''
  expect(first).toMatch(/^Trade (\d+) of \1 · (Won|Lost|Flat) \d+\.\d+% · (closed after 2 candles|still open)$/)
  const no = Number(/^Trade (\d+)/.exec(first)?.[1])
  for (let k = 1; k <= 16; k++) await term.press({ key: 'trade-prev' })
  expect((await term.find({ type: 'Text', text: /^Trade \d+ of \d+ · / }))?.text).toMatch(new RegExp(`^Trade ${no - 16} of ${no} · `))
  expect(await term.find({ type: 'Text', text: /^Looking back: / })).toBeDefined()
  expect(await term.find({ type: 'Text', text: /^\d+ back · / })).toBeDefined()
  await term.press({ key: 'trade-next' })
  expect((await term.find({ type: 'Text', text: /^Trade \d+ of \d+ · / }))?.text).toMatch(new RegExp(`^Trade ${no - 15} of ${no} · `))
  await term.press({ key: 'last' })
  expect(await term.find({ type: 'Text', text: /^Trade \d+ of \d+ · / })).toBeUndefined()
  expect(await term.find({ type: 'Text', text: /^Looking back/ })).toBeUndefined()
  expect(await term.find({ type: 'Text', text: /^last · / })).toBeDefined()
  await term.unmount()
})

test('each pinned trade carries the prices of its own candles: the entry close, the exit close or its stop or take level', { timeoutMs: 60_000 }, async ($, on) => {
  const rows = candlesFixture(1500)
  engine(on, { candles: () => rows })
  mock.clock(on, { now: NOW })
  const store = memStore(on)
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const byT = new Map(parseCandles(rows).map(c => [c.t, c] as const))
  const spansOf = (name: string) =>
    ([...store.values()].flatMap(v => (Array.isArray(v) ? v : [])).find(l => l && typeof l === 'object' && (l as { name?: string }).name === name) as { spans?: { t: number; t2: number; info?: TradeInfo }[] } | undefined)?.spans ?? []
  const check = (name: string) => {
    const spans = spansOf(name).filter(s => s.info)
    expect(spans.length).toBeGreaterThan(0)
    let levels = 0
    for (const s of spans) {
      const info = s.info as TradeInfo
      const inC = byT.get(s.t) as Candle
      const outC = byT.get(s.t2) as Candle
      expect(info.entry).toBe(inC.c)
      if (/stop|take profit/.test(info.how)) {
        levels++
        const sign = info.side === 'long' ? 1 : -1
        const level = /stop/.test(info.how) ? info.entry * (1 - sign * (info.stop ?? NaN)) : info.entry * (1 + sign * (info.take ?? NaN))
        // Filled at the level, or at the open when the candle opened through it.
        expect([level, outC.o].some(p => Math.abs(p - info.exit) < 1e-6)).toBe(true)
      } else expect(info.exit).toBe(outC.c)
    }
    return levels
  }
  // A test with a stop and a take profit: some trades close at a level, the rest at the exit candle's close.
  await $.tool.call({ tool: TEST_TOOL_NAME, enter: 'close > open', hold: 6, stop: 0.3, take: 0.4 })
  expect(check('test')).toBeGreaterThan(0)
  // The Swarm pins the unseen trades of the strongest rule that beat luck, from its own candles.
  const swarm = String((await $.tool.call({ tool: SWARM_TOOL_NAME, rules: ['rsi < 50 exit rsi > 55', 'close > open hold 6', 'rsi > 60 hold 6 short'] } as never)).result ?? '')
  expect(swarm).toMatch(/pinned|on the chart/i)
  check('swarm')
})

test('in bar replay a trade whose exit is still hidden says nothing of how it went: no prices, no result, no zone', () => {
  const info: TradeInfo = { no: 3, of: 3, side: 'long', entry: close(40), exit: close(60), ret: 0.0123, how: 'closed at the take profit', take: 0.012 }
  const layers = addLayers([], 'ETH', { name: 'test', color: '#8bc34a', pins: [{ time: at(40), dir: 'up', label: '+1.2%', until: at(60) }], spans: [{ from: at(40), to: at(60), trade: 'won', info }] }, wave, NOW).next
  // The replay shows up to candle 50: the trade opened, its exit is ten candles on.
  const shown = wave.slice(0, 51)
  const marks = layerMarks(layers, 'ETH', shown)
  expect(marks.some(m => m.info !== undefined || m.trade !== undefined)).toBe(false)
  const svg = deskSvg({ candles: shown, cursor: 0, fan: null, marks, width: 720, pitch: 8 }, '1h', 'ETH', null)
  expect(words(svg)).not.toMatch(/Trade 3|Won|Lost|\+1\.2%|take profit/)
  expect(svg).not.toContain('stroke-width="1.5" stroke-dasharray="4 3"')
  // Once its exit candle is shown, the trade is drawn whole.
  const after = layerMarks(layers, 'ETH', wave.slice(0, 61))
  expect(after.some(m => m.info?.no === 3)).toBe(true)
})

test('saved while looking back, the chart file is the view on the screen: PAST, no live price, the same last candle', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(300) })
  mock.clock(on, { now: NOW })
  memStore(on)
  const files = new Map<string, string>()
  on('fs.write', (_, e) => {
    files.set(e.path, e.text)
    return { value: undefined }
  })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await $.command.run(typed('lab-chart', 'save'))
  const chartFile = () => [...files.entries()].filter(([k]) => /\d{4}\.svg$/.test(k)).at(-1)?.[1] ?? ''
  const live = chartFile()
  expect(live).not.toContain('>PAST<')
  expect(live).toContain('stroke-dasharray="1 3"')
  await pane.press({ key: 'earlier' })
  const onScreen = String((await pane.find({ type: 'Svg' }))?.props?.source ?? '')
  files.clear()
  await $.command.run(typed('lab-chart', 'save'))
  const back = chartFile()
  expect(back).toContain('>PAST<')
  expect(back).not.toContain('stroke-dasharray="1 3"')
  // The newest candle drawn is the one the screen ends on.
  const lastTime = (svg: string) => /<g class="c">[\s\S]*<g class="c">[\s\S]*?(\w{3} \d+ \w{3} \d\d:\d\d)/.exec(svg)?.[1]
  expect(lastTime(back)).toMatch(/^\w{3} \d+ \w{3} \d\d:\d\d$/)
  expect(lastTime(back)).toBe(lastTime(onScreen))
  expect(lastTime(back)).not.toBe(lastTime(live))
  await pane.unmount()
})
