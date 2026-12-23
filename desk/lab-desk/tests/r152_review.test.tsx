// 1.5.2 review: the chart bar counts the candles drawn, replay says no trade count, the deep fallback says only what
// ran, Later to live drops a picked trade, a held funding read counts no alert try, flat candles in the test picture,
// trade zones by candle, old trades when looking back, an open trade's "now at", saved pictures that shrink, the
// tools' pinned lines, and the layers line.

import { expect, mock, test } from 'claude-code/testing'

import type { On } from 'claude-code'
import type { Engine, MockClock } from 'claude-code/testing'

import type { Candle, TradeInfo } from '../types'
import { parseCandles } from '../hooks/data'
import { honestTest, parseTest } from '../hooks/honest'
import type { TestSpec } from '../hooks/honest'
import { compute, specsOf } from '../hooks/indicators'
import { addLayers, layerMarks, layersLine } from '../hooks/layers'
import { CHART_TOOL_NAME, TEST_TOOL_NAME, pinnedWords, tradesSaid } from '../hooks/register'
import { autoPitch, deskCount, deskFarthest, deskPitch, deskSvg, spanWords, tradeLine } from '../hooks/svg'
import type { DeskInput } from '../hooks/svg'
import { testerSvg } from '../hooks/tester'
import { fanFrom } from '../hooks/forecast'
import { BRIEF_FIXTURE, NOW, PANE, candlesFixture, engine, typed } from './fixtures'

const H = 3_600_000
const T0 = Date.UTC(2026, 10, 10, 0, 0, 0)
const wave: Candle[] = Array.from({ length: 80 }, (_, i) => {
  const c = 100 + Math.sin(i / 6) * 8
  return { t: T0 + i * H, o: c - 0.5, h: c + 2, l: c - 2, c, v: 10 }
})
const at = (i: number) => (wave[i] as Candle).t
const close = (i: number) => (wave[i] as Candle).c
const hits = (svg: string) => svg.split('class="hit"').length - 1
const words = (svg: string) => svg.replace(/<[^>]+>/g, '')
const BANNED = /\b(buy|buying|sell|selling|signals?|targets?|edge|expected move)\b/i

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

/** Hourly funding rows from `start` to NOW, 500 a page; `busy(start)` true answers 429 (busy). */
function fundingPages(busy: (start: number) => boolean) {
  return (_coin: string, start: number) => {
    if (busy(start)) return null
    const rows: Record<string, unknown>[] = []
    for (let t = Math.ceil(start / H) * H; t < NOW && rows.length < 500; t += H) rows.push({ coin: 'BTC', fundingRate: '0.0000125', premium: '0', time: t })
    return rows
  }
}

/** A command, moving the mocked clock 100 ms at a time while it runs (a failed funding page waits before it is asked again). */
async function runTicking($: Engine, clock: MockClock, name: string, args: string): Promise<string> {
  let done = false
  const pending = $.command.run(typed(name, args)).then(r => ((done = true), r.text ?? ''))
  for (let k = 0; k < 300 && !done; k++) await clock.advance(100)
  return pending
}

/** A tool call, the clock moving the same way. */
async function callTicking($: Engine, clock: MockClock, input: Record<string, unknown>): Promise<string> {
  let done = false
  const pending = $.tool.call(input as never).then(r => ((done = true), String(r.result ?? '')))
  for (let k = 0; k < 300 && !done; k++) await clock.advance(100)
  return pending
}

const svgOf = async (pane: { find: (q: { type: string }) => Promise<{ props?: Record<string, unknown> } | undefined> }) => String((await pane.find({ type: 'Svg' }))?.props?.source ?? '')

// 1. The chart bar and the chart count the same candles.

test('1: a crowded pane-wide chart: the live view and every page of a look back each at one pitch, deskCount the candles drawn', { timeoutMs: 20000 }, () => {
  const cs = parseCandles(candlesFixture(300))
  const spans = Array.from({ length: 20 }, (_, k) => {
    const i = 100 + k * 9
    const ret = k % 3 === 0 ? -0.0123 : 0.0234
    return { from: (cs[i] as Candle).t, to: (cs[i + 6] as Candle).t, trade: ret > 0 ? 'won' : 'lost', info: { no: k + 1, of: 20, side: 'long', entry: (cs[i] as Candle).c, exit: (cs[i + 6] as Candle).c, ret, how: 'closed by the rule', stop: 0.02, take: 0.04 } }
  })
  const pins = Array.from({ length: 200 }, (_, k) => ({ time: (cs[99 + k] as Candle).t, dir: 'up', label: '+1.2%' }))
  const marks = layerMarks(addLayers([], 'BTC', { name: 'test', color: '#8bc34a', spans, pins }, cs, NOW).next, 'BTC', cs)
  const studies = specsOf(['ema 20', 'ema 50', 'bb 20 2', 'supertrend 10 3', 'rsi 14', 'macd 12 26 9']).map(s => compute(s, cs))
  const width = 1400
  for (const fan of [null, fanFrom(BRIEF_FIXTURE)]) {
    const input: DeskInput = { candles: cs, cursor: 0, fan, marks, studies, width, pitch: autoPitch(width), fluid: true, live: true, bare: true }
    const label = fan ? 'next 5d' : null
    const live = deskPitch(input, '1h', 'BTC', label)
    const past = deskPitch({ ...input, back: 1 }, '1h', 'BTC', label)
    // The full drawing is too big at the pane's own pitch, so the candles are drawn wider; a look back (no range at
    // the right, more candles) at least as wide as the live view.
    expect(past).toBeGreaterThan(autoPitch(width))
    expect(past).toBeGreaterThanOrEqual(live)
    // The same pitch for any page further back.
    expect(deskPitch({ ...input, back: 150 }, '1h', 'BTC', label)).toBe(past)
    const far = deskFarthest({ ...input, pitch: past, fitted: true })
    expect(far).toBeGreaterThan(0)
    for (const back of [0, 1, 40, Math.round(far / 2), far]) {
      const drawn: DeskInput = { ...input, pitch: back > 0 ? past : live, fitted: true, back }
      const svg = deskSvg({ ...input, back }, '1h', 'BTC', label)
      // The pane's fitted input draws the very same picture.
      expect(deskSvg(drawn, '1h', 'BTC', label)).toBe(svg)
      expect(hits(svg)).toBeGreaterThan(0)
      expect(hits(svg)).toBe(deskCount(drawn))
    }
    // The farthest look back still fills the chart, and starts at the oldest candle held.
    expect(deskCount({ ...input, pitch: past, fitted: true, back: far })).toBe(cs.length - far)
  }
})

test('1: the desktop pane 1400 px wide with six indicators: the past line, paging and a picked trade agree with the candles drawn', { timeoutMs: 60_000 }, async ($, on) => {
  const rows = candlesFixture(600)
  engine(on, { candles: () => rows })
  mock.clock(on, { now: NOW })
  memStore(on)
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  await $.tool.call({ tool: CHART_TOOL_NAME, add: ['ema 20', 'ema 50', 'bb 20 2', 'supertrend 10 3', 'rsi 14', 'macd 12 26 9'] } as never)
  await $.tool.call({ tool: TEST_TOOL_NAME, enter: 'close > open', hold: 12 } as never)
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop', props: { ...PANE.props, bodyColumns: 182, scroll: { offset: 0, bodyRows: 44 } } })
  // Each candle by the words the past line uses for it.
  const byWords = new Map(parseCandles(rows).map(c => [spanWords(c.t, c.t, false).split(' to ')[0] as string, c.t] as const))
  const times = parseCandles(rows).map(c => c.t)
  const shown = async () => {
    const line = (await pane.find({ type: 'Text', text: /^Looking back: / }))?.text ?? ''
    const m = /^Looking back: (.+) to (.+) UTC\./.exec(line)
    const from = byWords.get(m?.[1] ?? '') ?? NaN
    const to = byWords.get(m?.[2] ?? '') ?? NaN
    return { from, to, count: times.filter(t => t >= from && t <= to).length }
  }
  // Earlier, twice: the candles the past line names are the candles drawn.
  for (let k = 0; k < 2; k++) {
    await pane.press({ key: 'earlier' })
    const svg = await svgOf(pane)
    expect(svg).toContain('>PAST<')
    expect(hits(svg)).toBeGreaterThan(0)
    expect(hits(svg)).toBe((await shown()).count)
  }
  // A trade from the middle of the menu: the chart looks back to put it in the middle of the candles drawn.
  await pane.press({ key: 'now' })
  const options = ((await pane.find({ type: 'Select', key: 'trades' }))?.props.options ?? []) as { value: string; label: string }[]
  const mid = options.slice(1)[Math.floor((options.length - 1) / 2)] as { value: string; label: string }
  await pane.select({ key: 'trades', value: mid.value })
  const svg = await svgOf(pane)
  expect(hits(svg)).toBe((await shown()).count)
  const groups = svg.split('<g class="c">').slice(1)
  const no = mid.label.split(' · ')[0]
  // The candles that show the trade's readout name it in their hover group (q and its readout's number).
  const read = svg.split('<g class="r r').slice(1).find(r => words(r.split('<g class="r ')[0] ?? '').includes(`Trade ${no} · `)) ?? ''
  const q = /^\d+/.exec(read)?.[0] ?? 'none'
  const inside = groups.flatMap((g, i) => (new RegExp(`<g class="h[^"]* q${q}[ "]`).test(g) ? [i] : []))
  expect(inside.length).toBeGreaterThan(1)
  const centre = ((inside[0] as number) + (inside.at(-1) as number)) / 2
  expect(Math.abs(centre - (groups.length - 1) / 2)).toBeLessThanOrEqual(1)
  await pane.unmount()
})

// 2. Bar replay says no trade count.

test('2: in bar replay the legend names the test trades without a count of them all', { timeoutMs: 30_000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(600) })
  mock.clock(on, { now: NOW })
  memStore(on)
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  await $.tool.call({ tool: TEST_TOOL_NAME, enter: 'close > open', hold: 2 } as never)
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(words(await svgOf(pane))).toMatch(/Past test trades · \d+ of \d+ in view/)
  await $.command.run(typed('lab-chart', 'replay 60'))
  const replay = words(await svgOf(pane))
  expect(replay).toContain('Past test trades')
  expect(replay).not.toMatch(/\d+ of \d+ in view/)
  await pane.unmount()
})

// 3. The deep fallback says it ran on Hyperliquid only when it did.

const GEO = JSON.stringify({ code: 0, msg: 'Service unavailable from a restricted location.' })
const binance451 = (url: string) => (url.includes('binance.com') ? { status: 451, text: GEO } : undefined)

test('3: a deep test Binance refuses, with too few Hyperliquid candles: it says nothing ran there', { timeoutMs: 30_000 }, async ($, on) => {
  engine(on, { get: binance451, candles: () => candlesFixture(150) })
  mock.clock(on, { now: NOW })
  mock.store(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const one = String((await $.tool.call({ tool: TEST_TOOL_NAME, mark: false, deep: true, enter: 'rsi < 30', hold: 6, coin: 'BTC', interval: '1d' } as never)).result ?? '')
  expect(one).toContain('Binance does not serve this location')
  expect(one).not.toContain("ran on Hyperliquid's own candles")
  expect(one).toContain("the test went to Hyperliquid's own candles instead, and it could not run there either:")
  expect(one).toMatch(/only \d+ closed candles so far, too few/)
  expect(one).not.toMatch(BANNED)
})

test('3: a deep test Binance refuses, with Hyperliquid busy partway through funding: it says nothing ran there', { timeoutMs: 60_000 }, async ($, on) => {
  engine(on, { get: binance451, candles: () => candlesFixture(1100), funding: fundingPages(start => start < NOW - 700 * H) })
  const clock = mock.clock(on, { now: NOW })
  mock.store(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const one = await callTicking($, clock, { tool: TEST_TOOL_NAME, mark: false, deep: true, enter: 'rsi < 50', exit: 'rsi > 55', coin: 'BTC', interval: '1h' })
  expect(one).not.toContain("ran on Hyperliquid's own candles")
  expect(one).toContain('could not run there either:')
  expect(one).toMatch(/busy partway through BTC's funding/)
})

// 4. Later as far as the live chart drops the picked trade.

test('4: the desktop: a picked trade is dropped once Later reaches the live chart', { timeoutMs: 30_000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(600) })
  mock.clock(on, { now: NOW })
  memStore(on)
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  await $.tool.call({ tool: TEST_TOOL_NAME, enter: 'close > open', hold: 2 } as never)
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  // 1.5.5: the oldest trade on the menu's page (the last option may be "Older trades…").
  const options = (((await pane.find({ type: 'Select', key: 'trades' }))?.props.options ?? []) as { value: string }[]).filter(o => /^\d+:\d+:\d+$/.test(o.value))
  const oldest = options.at(-1) as { value: string }
  await pane.select({ key: 'trades', value: oldest.value })
  expect(await pane.find({ type: 'Text', text: /^Looking back: / })).toBeDefined()
  for (let k = 0; k < 20 && (await pane.find({ type: 'Text', text: /^Looking back: / })); k++) await pane.press({ key: 'later' })
  expect(await pane.find({ type: 'Text', text: /^Looking back/ })).toBeUndefined()
  expect((await pane.find({ type: 'Select', key: 'trades' }))?.props.value).toBe('none')
  await pane.unmount()
})

test('4: the terminal: a stepped-to trade is dropped once Later reaches the live chart', { timeoutMs: 30_000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(600) })
  mock.clock(on, { now: NOW })
  memStore(on)
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  await $.tool.call({ tool: TEST_TOOL_NAME, enter: 'close > open', hold: 2 } as never)
  const term = await $.ui.mount({ ...PANE, surface: 'terminal' })
  for (let k = 0; k < 17; k++) await term.press({ key: 'trade-prev' })
  expect(await term.find({ type: 'Text', text: /^Looking back: / })).toBeDefined()
  expect(await term.find({ type: 'Text', text: /^Trade \d+ of \d+ · / })).toBeDefined()
  for (let k = 0; k < 20 && (await term.find({ type: 'Text', text: /^Looking back: / })); k++) await term.press({ key: 'page-fwd' })
  expect(await term.find({ type: 'Text', text: /^Looking back/ })).toBeUndefined()
  expect(await term.find({ type: 'Text', text: /^Trade \d+ of \d+ · / })).toBeUndefined()
  await term.unmount()
})

// 5. The alert scorecard holds a rule's backtest when funding stops partway.

const TOKEN = '0123456789abcdef0123' + 'AbCdEfGhIjKlMnOpQrStUv_-'
const HOOK = `https://vlad-64070--daviddtech-plus-tv.modal.run/tv/${TOKEN}`

test('5: /lab-tv score with funding busy partway holds the rule\'s backtest and counts no try', { timeoutMs: 60_000 }, async ($, on) => {
  let isBusy = true
  const alerts = Array.from({ length: 12 }, (_, i) => ({ id: (i + 1).toString(16), at: NOW - 380 * H + i * 25 * H + 30 * 60_000, name: 'Cheap funding', ticker: 'BTCUSDT.P', exchange: 'BINANCE', interval: '1h', side: 'long', coin: 'BTC', symbol: 'BTC/USD', rule: 'funding < 20' }))
  engine(on, { feed: () => ({ status: 200, body: { ok: true, alerts } }), candles: () => candlesFixture(1100), funding: fundingPages(start => isBusy && start < NOW - 700 * H) })
  const clock = mock.clock(on, { now: NOW })
  memStore(on)
  on('ui.toast', () => ({ value: undefined }))
  on('ui.notify', () => ({ value: { isSent: true, channel: 'client' as const } }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run(typed('lab-tv', `link ${HOOK}`))
  const text = await runTicking($, clock, 'lab-tv', 'score')
  expect(text).toMatch(/^Cheap funding · BTC 1h · long: 12 alerts from /)
  expect(text).toMatch(/Backtest of the rule "funding < 20": Hyperliquid was busy partway through BTC's funding, so nothing is judged yet and no try is counted/)
  expect(text).toMatch(/^Next: (?:ask Claude "try that again"|\/lab-tv score)/m)
  expect(text).not.toMatch(BANNED)
  // No try was counted: the next test on BTC 1h is the first.
  isBusy = false
  const next = (await $.command.run(typed('lab-test', 'rsi < 45 exit rsi > 55'))).text ?? ''
  expect(next).toMatch(/the first try on BTC 1h|\b1 try on BTC 1h so far/)
})

// 6. Flat candles in the test picture.

test('6: the test picture of flat candles draws its trade with numbers, never NaN', () => {
  const T = Date.UTC(2025, 0, 1)
  const flat: Candle[] = Array.from({ length: 1200 }, (_, i) => ({ t: T + i * H, o: 100, h: 100, l: 100, c: 100, v: 1 }))
  const s = parseTest({ enter: 'close > 50', hold: 3 })
  if ('error' in s) throw new Error(s.error)
  const r = honestTest(s as TestSpec, { enter: 'close > 50' }, flat, [], 1, { venue: 'Hyperliquid' })
  expect(r.unseen.n).toBeGreaterThan(0)
  const svg = testerSvg({ result: r, candles: flat, name: 'BTC', interval: '1h', at: NOW })
  expect(svg).toMatch(/The last (\d+ trades|trade)/)
  expect(svg).not.toContain('NaN')
  expect(svg).not.toContain('Infinity')
})

// 7. Trade zones by candle, not by time.

test('7: a trade after a gap in the candles is drawn on its own entry and exit candles', () => {
  // Five hours missing from the candles (an exchange pause): time and candle count part ways after it.
  const gapped = wave.filter((_, i) => i < 20 || i >= 25)
  const info: TradeInfo = { no: 1, of: 1, side: 'long', entry: close(40), exit: close(50), ret: 0.012, how: 'closed by the rule' }
  const marks = layerMarks(addLayers([], 'ETH', { name: 'test', spans: [{ from: at(40), to: at(50), trade: 'won', info }] }, gapped, NOW).next, 'ETH', gapped)
  const svg = deskSvg({ candles: gapped, cursor: 0, fan: null, marks, width: 720, pitch: 8 }, '1h', 'ETH', null)
  const hitX = [...svg.matchAll(/<rect class="hit" x="([\d.-]+)"/g)].map(m => Number(m[1]))
  expect(hitX.length).toBe(gapped.length)
  const i = gapped.findIndex(c => c.t === at(40))
  const j = gapped.findIndex(c => c.t === at(50))
  const line = /<line x1="([\d.-]+)" y1="[\d.-]+" x2="([\d.-]+)" y2="[\d.-]+" stroke="[^"]+" stroke-width="1\.5" stroke-dasharray="4 3"\/>/.exec(svg)
  expect(Math.abs(Number(line?.[1]) - ((hitX[i] as number) + 4))).toBeLessThan(0.11)
  expect(Math.abs(Number(line?.[2]) - ((hitX[j] as number) + 4))).toBeLessThan(0.11)
})

// 8. Old trades when looking back.

test('8: looking back, a 1.5.1 trade with no prices whose exit is right of the chart keeps a band to the chart\'s edge', () => {
  const old = addLayers([], 'ETH', { name: 'test', color: '#8bc34a', spans: [{ from: at(60), to: at(70), trade: 'won' }] }, wave, NOW).next
  const marks = layerMarks(old, 'ETH', wave)
  // Live: the box from the entry close to the exit close, as before.
  expect(deskSvg({ candles: wave, cursor: 0, fan: null, marks, width: 720, pitch: 8 }, '1h', 'ETH', null)).toContain('stroke-dasharray="3 2"')
  // 15 back: the chart ends at candle 64, inside the trade.
  for (const theme of ['dark', 'light'] as const) {
    const svg = deskSvg({ candles: wave, cursor: 0, fan: null, marks, width: 720, pitch: 8, back: 15, theme }, '1h', 'ETH', null)
    expect(svg).toContain('>PAST<')
    expect(svg).toMatch(new RegExp(`<g clip-path="url\\(#pp\\)" pointer-events="none"><rect [^>]*fill="#8bc34a" fill-opacity="${theme === 'dark' ? '\\.09' : '\\.07'}"/></g>`))
  }
})

// 9. An open trade's hover.

test('9: the hover of a trade still open says where it was when the test ran: "now at"', () => {
  const info: TradeInfo = { no: 5, of: 5, side: 'long', entry: close(70), exit: close(79), ret: 0.012, how: 'still open' }
  const line = tradeLine(info, at(70), at(79), false)
  expect(line).toMatch(/^Trade 5 · in \d+ \w{3} \d\d:\d\d at [\d,.]+ · now at [\d,.]+ · Won 1\.2% · still open$/)
  expect(line).not.toContain(' · out ')
  const closed = tradeLine({ ...info, how: 'closed by the rule' }, at(70), at(79), false)
  expect(closed).toContain(' · out ')
})

// 10. Saved pictures shrink to a narrow viewer.

test('10: the saved chart and its card shrink to a narrow viewer', { timeoutMs: 20000 }, async ($, on) => {
  engine(on)
  mock.clock(on, { now: NOW })
  const files = new Map<string, string>()
  on('fs.write', (_, e) => (files.set(e.path, e.text), { value: undefined }))
  on('store.get', () => ({ value: undefined }))
  on('store.set', () => ({ value: undefined }))
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  await $.command.run(typed('lab-chart', 'save'))
  const svgs = [...files.entries()].filter(([k]) => k.endsWith('.svg'))
  expect(svgs).toHaveLength(2)
  for (const [, text] of svgs) {
    const open = /^<svg [^>]*>/.exec(text)?.[0] ?? ''
    expect(open).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/)
    expect(open).toContain('style="max-width:100%;height:auto"')
    // Once, on the outer picture only.
    expect(text.split('max-width:100%').length - 1).toBe(1)
  }
})

// 11. The tools' pinned lines say what is on the chart.

test('11: a test\'s pinned line says which trades are on the chart and where to pick one; never "the ones in view"', { timeoutMs: 30_000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(600) })
  mock.clock(on, { now: NOW })
  memStore(on)
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  on('session.surfaces', () => ({ value: ['desktop'] }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const text = String((await $.tool.call({ tool: TEST_TOOL_NAME, enter: 'close > open', hold: 2 } as never)).result ?? '')
  expect(text).not.toMatch(/in view/)
  // 1.5.5: one line, "N of the M … back to <day>; the other K are in Trades above the chart." or "All M … pick one from Trades …".
  const said = /^(?:(\d+) of the (\d+) unseen trades are on the chart, back to \d+ \w+; the other \d+ (?:is|are) in Trades above the chart|All (\d+) unseen trades are on the chart, back to \d+ \w+; pick one from Trades above the chart to see it up close)\.$/m.exec(text)
  expect(said).not.toBeNull()
  expect(text.split('\n').filter(l => /unseen trades? (?:is|are) (?:not )?on the (?:live )?chart|pinned on the chart/.test(l)).length).toBe(1)
  expect(text).not.toMatch(BANNED)
  // The legend counts the same trades in all, and the Trades menu lists the ones the line says.
  const onChart = Number(said?.[1] ?? said?.[3])
  const total = Number(said?.[2] ?? said?.[3])
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const legend = /Past test trades · \d+ of (\d+) in view/.exec(words(await svgOf(pane)))
  expect(Number(legend?.[1])).toBe(total)
  // 1.5.5: the Trades menu lists every trade of the test, a page of 30 at a time, and marks the ones on the candles shown.
  const options = ((await pane.find({ type: 'Select', key: 'trades' }))?.props.options ?? []) as { value: string; label: string }[]
  const listedRows = options.filter(o => /^\d+:\d+:\d+$/.test(o.value))
  expect(listedRows.length).toBe(Math.min(30, total))
  expect(options[0]?.label).toMatch(new RegExp(`^${total} trades · \\d+ won$`))
  expect(listedRows.filter(o => / · in view$/.test(o.label)).length).toBeGreaterThan(0)
  expect(listedRows.filter(o => / · in view$/.test(o.label)).length).toBeLessThanOrEqual(onChart)
  await pane.unmount()
})

test('11: the pinned lines in the terminal, in replay, for history and the Workshop', () => {
  const within = 'the newest ones, on its last 300 candles'
  const day = Date.UTC(2026, 11, 4, 9)
  // 1.5.5: the test's own line makes room for the one line tradesSaid gives (all trades are reached, not the newest 20).
  const term = tradesSaid({ on: 21, total: 53, oldest: day, where: 'terminal' })
  expect(term).toBe('21 of the 53 unseen trades are on the chart, back to 4 Dec; Prev trade and Next trade under the chart step through all 53.')
  expect(pinnedWords('Luck: x.\n21 of the 53 unseen trades pinned on the chart, the ones in view (layer "test").', within, term)).toBe(`Luck: x.\n${term}`)
  expect(pinnedWords('12 unseen trades pinned on the chart (layer "test").', within, tradesSaid({ on: 12, total: 12, oldest: day, where: 'terminal' }))).toBe('All 12 unseen trades are on the chart, back to 4 Dec; Prev trade and Next trade under the chart step through them.')
  // In replay and where no pane draws them: no place to pick one is named.
  expect(pinnedWords('1 unseen trade pinned on the chart (layer "test").', within, tradesSaid({ on: 1, total: 1, oldest: day, where: 'none' }))).toBe('The 1 unseen trade is on the chart.')
  // No trade on the chart: the test said no line, so the one line goes at the end; '' takes the test's line out.
  expect(pinnedWords('Luck: x.', within, 'None of the 87 unseen trades are on the live chart.')).toBe('Luck: x.\nNone of the 87 unseen trades are on the live chart.')
  expect(pinnedWords('Luck: x.\n3 unseen trades pinned on the chart (layer "test").', within, '')).toBe('Luck: x.')
  expect(pinnedWords('A.\n40 of the 90 cases pinned on the chart, the ones in view (layer "cases").', within)).toBe(`A.\n40 of the 90 cases are pinned on the chart (${within}, layer "cases").`)
  expect(pinnedWords('Past cases: the open condition turned true 57 times in the history read, the 12 in view pinned on the chart (layer "cases").', within)).toBe(
    `Past cases: the open condition turned true 57 times in the history read, the 12 pinned on the chart (${within}, layer "cases").`,
  )
  // Every case on the chart already says so plainly.
  expect(pinnedWords('9 cases pinned on the chart (layer "cases").', within)).toBe('9 cases pinned on the chart (layer "cases").')
})

test('11: in the terminal the line points to Prev trade and Next trade; in replay to nothing', { timeoutMs: 30_000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(600) })
  mock.clock(on, { now: NOW })
  memStore(on)
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  on('session.surfaces', () => ({ value: ['terminal'] }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const text = String((await $.tool.call({ tool: TEST_TOOL_NAME, enter: 'close > open', hold: 2 } as never)).result ?? '')
  expect(text).toMatch(/ on the chart, back to \d+ \w+; Prev trade and Next trade under the chart step through (them|all \d+)\.$/m)
  await $.command.run(typed('lab-chart', 'replay 60'))
  const replay = String((await $.tool.call({ tool: TEST_TOOL_NAME, enter: 'close > open', hold: 3 } as never)).result ?? '')
  expect(replay).not.toMatch(/Prev trade|Trades above/)
  expect(replay).not.toMatch(/in view/)
})

// 12. The layers line.

test('12: the layers line says trades as the chart draws them', () => {
  const info: TradeInfo = { no: 1, of: 2, side: 'long', entry: close(20), exit: close(30), ret: 0.01, how: 'closed by the rule', stop: 0.02, take: 0.04 }
  const zones = addLayers([], 'ETH', { name: 'test', spans: [{ from: at(20), to: at(30), trade: 'won', info }, { from: at(40), to: at(45), trade: 'lost', info: { ...info, no: 2, ret: -0.01 } }] }, wave, NOW).next
  expect(layersLine(zones, 'ETH', [])).toContain('trades as dashed lines: entry, exit, stop and take profit zones on the trade in focus')
  const plain = addLayers([], 'ETH', { name: 'test', spans: [{ from: at(20), to: at(30), trade: 'won', info: { ...info, stop: undefined, take: undefined } }] }, wave, NOW).next
  expect(layersLine(plain, 'ETH', [])).toContain('trades as dashed lines: entry, exit')
  const old = addLayers([], 'ETH', { name: 'test', spans: [{ from: at(20), to: at(30), trade: 'won' }] }, wave, NOW).next
  expect(layersLine(old, 'ETH', [])).toContain('trades as boxes from entry to exit close')
  for (const l of [zones, plain, old]) {
    expect(layersLine(l, 'ETH', [])).not.toContain('as lines')
    expect(layersLine(l, 'ETH', [])).not.toMatch(BANNED)
  }
})
