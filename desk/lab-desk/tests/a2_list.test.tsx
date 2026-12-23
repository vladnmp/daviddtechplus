// Pins and the Trades picker agree (1.5.6, A2). The layer is the truth: a test's or the Swarm's layer whose own list is
// gone (a version before 1.5.5 kept none; a file moved, unreadable, or trimmed from the saved 16) gets a list rebuilt
// from the trades it kept with their prices, so the pane's Trades picker, the trade field and chart_read name the same
// trades wherever the chart looks; the older trades that are pins only are named once; "no test trades yet" is said
// only where the coin has no test or Swarm layer.

import { expect, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

import type { Layer } from '../types'
import { layersFromStore } from '../hooks/layers'
import { isRebuilt, listCsv, listFromLayer, listsOf, ofList, pinsOnlyWords, putTestList, rebuildLists, rowKey, testListReset } from '../hooks/testlist'
import type { TestList } from '../hooks/testlist'
import { nextSuggestion } from '../hooks/tour'
import { BANNED, seriesOf } from './fixtures-c'
import { menuOf, mountAt, svgOf } from './fixtures-d'
import type { Mounted } from './fixtures-d'
import { H, LEGACY_AT, LEGACY_PRICED, LEGACY_TRADES, NOW, call, legacyDesk, legacyLayers, legacyLeg, legacyPriced, realLayer, retOf, typed } from './fixtures-l'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
/** The view's last candle from a chart reply's "Looking back: candles up to 15 Oct 11:00 UTC" (the fixture's year); null when live. */
function endOf(reply: string): number | null {
  const m = /Looking back: candles up to (\d+) (\w{3}) (\d\d):(\d\d) UTC/.exec(reply)
  return m ? Date.UTC(2026, MONTHS.indexOf(m[2] as string), Number(m[1]), Number(m[3]), Number(m[4])) : null
}

/** The pins-only line, as said for the legacy layer (its first priced trade enters on the fixture's 1h candle 1500). */
const PINS_ONLY = /Older trades of this test \(before \d+ \w{3}\) are pins only: their prices were not kept\. Run the test again to list every trade\./g
const pinsOnlyCount = (text: string): number => (text.match(PINS_ONLY) ?? []).length
/** Pin labels the desktop picture draws ("+0.21%", "−0.43%"). */
const pinsIn = (svg: string): number => (svg.match(/>[+\u2212]0\.\d\d%</g) ?? []).length

/** The desktop pane, the first-run guide skipped. */
async function pane($: Engine): Promise<Mounted> {
  const m = await mountAt($, 'desktop', 94, 34)
  if (await m.find({ key: 'guide-skip' })) await m.press({ key: 'guide-skip' })
  return m
}

/**
 * Looks back with the chart bar's Earlier (the chart tool's view field, as the pane presses it) until the pane's whole
 * window (the view and the page kept each side of it) is older than every trade the layer kept with its prices: only
 * pins of older trades are on the candles there. Returns the last reply.
 */
async function backToPins($: Engine): Promise<string> {
  const first = (legacyPriced()[0] as { t: number }).t
  for (let k = 0; k < 40; k++) {
    const reply = await call($, 'chart', { view: 'earlier' })
    const end = endOf(reply)
    if (end !== null && end < first - 400 * H) return reply
  }
  throw new Error('the look back never got past the priced trades')
}

/** The trade numbers met stepping back from the newest with the trade field (prev), as chart replies name the pick. */
async function stepAll($: Engine, steps: number): Promise<number[]> {
  const nos: number[] = []
  const pickOf = (r: string) => Number(/Picked trade: Trade (\d+)/.exec(r)?.[1] ?? NaN)
  nos.push(pickOf(await call($, 'chart', { trade: 'newest' })))
  for (let k = 0; k < steps; k++) nos.push(pickOf(await call($, 'chart', { trade: 'prev' })))
  return nos
}

test('A2-0: looked back to the old pins of a test layer that has no list (kept before 1.5.5), the Trades picker, the trade field and chart_read name its priced trades', { timeoutMs: 30_000 }, async ($, on) => {
  // The cause (scout_leftovers A2, reproduced on the live desk on 21 Dec): the picker, the trade field and chart_read
  // listed trades only from a saved list or from the priced spans on the candles at hand. A layer with no list, looked
  // back past its newest 20 priced trades, still drew its pins while all three said nothing, and the trade field (which
  // read the live chart, not the window the pane shows) said "This chart has no test trades yet".
  testListReset()
  const w = await legacyDesk($, on, { store: { layers: legacyLayers(), tourStep: 0 } })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const m = await pane($)
  await backToPins($)
  expect(pinsIn(await svgOf(m))).toBeGreaterThan(0)
  const menu = await menuOf(m)
  expect(menu.rows.length).toBe(LEGACY_PRICED)
  expect(menu.options[0]?.label).toBe(`${LEGACY_PRICED} trades · ${legacyPriced().filter(r => retOf(r.no) > 0).length} won`)
  const read = await call($, 'chart_read', { trades: true })
  expect(read).toMatch(new RegExp(`^Test trades on 1h \\(newest first, ${LEGACY_PRICED} of ${LEGACY_PRICED};`, 'm'))
  expect(read).toMatch(/^Newest test trade: Trade 60 · in /m)
  expect(pinsOnlyCount(read)).toBe(1)
  const said = await call($, 'chart', { trade: 'newest' })
  expect(said).not.toMatch(/no test trades yet/)
  expect(said).toMatch(/^Picked trade: Trade 60 · in /m)
  expect(pinsOnlyCount(said)).toBe(1)
  expect(said).not.toMatch(BANNED)
  await m.unmount()
  // Memory only: nothing was saved or written for the rebuilt list.
  expect(w.store.get('testlist')).toBeUndefined()
  expect([...w.files.keys()].filter(f => f.endsWith('_trades.csv'))).toEqual([])
})

test('A2-0 case 2: the same with a saved list entry whose file read rejects: the list is rebuilt from the layer, and the file is tried at most twice', { timeoutMs: 30_000 }, async ($, on) => {
  testListReset()
  const path = '/work/lab-charts/btc_1h_test_2026-11-14_1200_trades.csv'
  const entry = { coin: 'BTC', layer: 'test', interval: '1h', path, n: LEGACY_TRADES, won: 40, at: LEGACY_AT, layerAt: LEGACY_AT }
  const w = await legacyDesk($, on, { store: { layers: legacyLayers(), testlist: [entry], tourStep: 0 }, rejects: p => p === path })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const m = await pane($)
  await backToPins($)
  expect(pinsIn(await svgOf(m))).toBeGreaterThan(0)
  expect((await menuOf(m)).rows.length).toBe(LEGACY_PRICED)
  const read = await call($, 'chart_read', { trades: true })
  expect(read).toMatch(/^Test trades on 1h \(newest first, 20 of 20;/m)
  expect(pinsOnlyCount(read)).toBe(1)
  const said = await call($, 'chart', { trade: 'newest' })
  expect(said).toMatch(/^Picked trade: Trade 60 · in /m)
  await m.unmount()
  expect(w.fileReads.filter(p => p === path).length).toBeLessThanOrEqual(2)
  expect(w.fileReads.filter(p => p === path).length).toBeGreaterThanOrEqual(1)
  // The saved entry is as it was: the rebuilt list is never saved in its place.
  expect(w.store.get('testlist')).toEqual([entry])
})

test('a 1.5.5 layer whose list was trimmed from the saved 16: the list is rebuilt, numbered among all of its trades, with the pins-only line once', { timeoutMs: 30_000 }, async ($, on) => {
  testListReset()
  // 150 trades, pinned all, the newest 20 priced, made on 1h (step and anchor, as 1.5.5 keeps a layer).
  const cs = seriesOf('1h')
  const pins: Record<string, unknown>[] = []
  const spans: Record<string, unknown>[] = []
  for (let k = 1; k <= 150; k++) {
    const i = 400 + (k - 1) * 12
    const j = i + 6
    const ret = retOf(k)
    pins.push({ t: cs[i]?.t, dir: 'up', label: `${ret >= 0 ? '+' : '\u2212'}${Math.abs(ret * 100).toFixed(2)}%`, until: cs[j]?.t })
    if (k > 130) spans.push({ t: cs[i]?.t, t2: cs[j]?.t, trade: ret > 0 ? 'won' : 'lost', info: { no: k, of: 150, side: 'long', entry: cs[i]?.c, exit: cs[j]?.c, ret, how: 'closed after 6 candles' } })
  }
  const layer = { coin: 'BTC', name: 'test', pane: 'price', ink: '#8bc34a', at: NOW - 3 * H, step: H, anchor: 'close', pins, spans }
  // The saved 16, none of them this layer's: its own was the oldest and made room.
  const coins = ['ETH', 'SOL', 'HYPE', 'XRP', 'DOGE', 'ADA', 'AVAX', 'LINK', 'DOT', 'LTC', 'BCH', 'ATOM', 'NEAR', 'APT', 'ARB', 'OP']
  const saved = coins.map((coin, n) => ({ coin, layer: 'test', interval: '1h', path: `/work/lab-charts/${coin.toLowerCase()}_1h_test_2026-11-1${n % 6}_1200_trades.csv`, n: 10, won: 5, at: NOW - (20 - n) * H }))
  const w = await legacyDesk($, on, { store: { layers: [layer], testlist: saved, tourStep: 0 } })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const m = await pane($)
  const menu = await menuOf(m)
  expect(menu.rows.length).toBe(20)
  expect(menu.rows.at(0)?.label).toMatch(/^150 · /)
  const read = await call($, 'chart_read', { trades: true })
  expect(read).toMatch(/^Newest test trade: Trade 150 · in /m)
  expect(read).toMatch(/^Test trades on 1h \(newest first, 20 of 20;/m)
  expect(pinsOnlyCount(read)).toBe(1)
  const said = await call($, 'chart', { trade: '131' })
  expect(said).toMatch(/^Picked trade: Trade 131 · in /m)
  expect(pinsOnlyCount(said)).toBe(1)
  // A trade that is a pin only is not in the list: said so, with the pins-only line.
  const old = await call($, 'chart', { trade: '12' })
  expect(old).toMatch(/No Trade 12 here: the list has 20 trades\. chart_read with trades: true lists them\. Older trades of this test \(before \d+ \w{3}\) are pins only/)
  await m.unmount()
  expect(w.store.get('testlist')).toEqual(saved)
  expect([...w.files.keys()].filter(f => f.endsWith('_trades.csv'))).toEqual([])
})

test('on the looked-back window the pane picker, chart_read and the trade steps count the same trades', { timeoutMs: 30_000 }, async ($, on) => {
  testListReset()
  await legacyDesk($, on, { store: { layers: legacyLayers(), tourStep: 0 } })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const m = await pane($)
  await backToPins($)
  const picker = (await menuOf(m)).rows.length
  const read = await call($, 'chart_read', { trades: true })
  const listed = Number(/^Test trades on 1h \(newest first, (\d+) of (\d+);/m.exec(read)?.[2] ?? NaN)
  const csvRows = read.split('\n').filter(l => /^\d+,\d{4}-\d\d-\d\dT/.test(l)).length
  const steps = new Set(await stepAll($, picker + 3))
  await m.unmount()
  expect(picker).toBe(LEGACY_PRICED)
  expect(listed).toBe(picker)
  expect(csvRows).toBe(picker)
  expect(steps.size).toBe(picker)
  expect(Math.min(...steps)).toBe(LEGACY_TRADES - LEGACY_PRICED + 1)
  expect(Math.max(...steps)).toBe(LEGACY_TRADES)
})

test('listFromLayer builds rows only from the trades the layer kept with their prices: no price is made up', () => {
  testListReset()
  const layer = layersFromStore(legacyLayers()).find(l => l.name === 'test') as Layer
  const list = listFromLayer(layer, '4h') as TestList
  expect(list).not.toBeNull()
  // The layer says its own interval (its "closed after 6 candles" trades), so the chart's is not used.
  expect(list.interval).toBe('1h')
  expect(list.rows.map(r => r.no)).toEqual(legacyPriced().map(r => r.no))
  expect(ofList(list)).toBe(LEGACY_TRADES)
  expect(list.pinsOnly).toBe(LEGACY_TRADES - LEGACY_PRICED)
  expect([list.at, list.layerAt, list.ink, list.path]).toEqual([LEGACY_AT, LEGACY_AT, '#8bc34a', undefined])
  for (const r of list.rows) {
    const span = (layer.spans ?? []).find(s => s.info?.no === r.no)
    expect(span).toBeDefined()
    // Each row is its span's own prices and times, keyed as the chart keys its trades (entry, exit, number).
    expect([r.t, r.t2, r.entry, r.exit, r.ret, r.how, r.side]).toEqual([span?.t, span?.t2, span?.info?.entry, span?.info?.exit, span?.info?.ret, span?.info?.how, 'long'])
    expect(rowKey(r)).toBe(`${span?.t}:${span?.t2}:${span?.info?.no}`)
  }
  // A span without prices, or with prices that do not read, gives no row; a layer with none gives no list.
  const broken = { ...layer, spans: [...(layer.spans ?? []).slice(0, 3), { t: 1, t2: 2, trade: 'won' as const }, { t: 3, t2: 4, trade: 'won' as const, info: { no: 99 } as never }] }
  expect((listFromLayer(broken, '1h') as TestList).rows.length).toBe(3)
  expect(listFromLayer({ ...layer, spans: [] }, '1h')).toBeNull()
  expect(listFromLayer({ ...layer, spans: undefined }, '1h')).toBeNull()
  // A layer that cannot tell its interval takes the chart's.
  const ruleOnly = { ...layer, spans: (layer.spans ?? []).map(s => ({ ...s, info: s.info ? { ...s.info, how: 'closed by the rule' } : undefined })) }
  expect((listFromLayer(ruleOnly, '4h') as TestList).interval).toBe('4h')
})

test('the real BTC layer of 15 Dec (saved from the live desk): its 20 priced trades, 91 to 110 of 110, made on 1h, the 90 before 16 Jul pins only', () => {
  testListReset()
  const layer = layersFromStore([realLayer()])[0] as Layer
  expect([layer.pins?.length, layer.spans?.length, layer.step, layer.anchor]).toEqual([110, 20, undefined, undefined])
  // Asked from a 4h chart: the layer's own "closed after 24 candles" trades say 1h.
  const list = listFromLayer(layer, '4h') as TestList
  expect(list.interval).toBe('1h')
  expect(list.rows.map(r => r.no)).toEqual(Array.from({ length: 20 }, (_, k) => 91 + k))
  expect([ofList(list), list.pinsOnly]).toEqual([110, 90])
  expect([list.rows[0]?.entry, list.rows[0]?.exit, list.rows.at(-1)?.entry, list.rows.at(-1)?.exit]).toEqual([64200, 62792.9, 82879.7, 81942.1])
  expect(pinsOnlyWords(list)).toBe('Older trades of this test (before 16 Jul) are pins only: their prices were not kept. Run the test again to list every trade.')
})

test('the pins-only line: once in the trade reply and in chart_read with trades, never in a plain chart reply, and not for a layer whose trades all kept their prices', { timeoutMs: 30_000 }, async ($, on) => {
  testListReset()
  // The legacy layer cut to its newest 20 trades: every one priced, no pins before them.
  const [total, full] = legacyLayers() as [Record<string, unknown>, Record<string, unknown> & { pins: { t: number }[] }]
  const first = (legacyPriced()[0] as { t: number }).t
  const priced = { ...full, pins: full.pins.filter(p => p.t >= first), spans: (full.spans as Record<string, unknown>[]).map(s => ({ ...s, info: { ...(s.info as Record<string, unknown>), of: LEGACY_PRICED } })) }
  await legacyDesk($, on, { store: { layers: [total, priced], tourStep: 0 } })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const m = await pane($)
  expect((await menuOf(m)).rows.length).toBe(LEGACY_PRICED)
  const read = await call($, 'chart_read', { trades: true })
  expect(read).toMatch(/^Test trades on 1h \(newest first, 20 of 20;/m)
  expect(read).not.toMatch(/pins only/)
  expect(await call($, 'chart', { trade: 'newest' })).not.toMatch(/pins only/)
  await m.unmount()
  // Unit: the words, for a test and for the Swarm.
  const layer = layersFromStore(legacyLayers()).find(l => l.name === 'test') as Layer
  const list = listFromLayer(layer, '1h') as TestList
  const day = new Date(list.rows[0]?.t ?? 0)
  expect(pinsOnlyWords(list)).toBe(`Older trades of this test (before ${day.getUTCDate()} ${MONTHS[day.getUTCMonth()]}) are pins only: their prices were not kept. Run the test again to list every trade.`)
  expect(pinsOnlyWords({ ...list, layer: 'swarm' })).toMatch(/^Older trades of this Swarm run \(before \d+ \w{3}\) are pins only: their prices were not kept\. Run the Swarm again to list every trade\.$/)
  expect(pinsOnlyWords(listFromLayer(layersFromStore([priced])[0] as Layer, '1h') as TestList)).toBe('')
  for (const w of [pinsOnlyWords(list), pinsOnlyWords({ ...list, layer: 'swarm' })]) expect(w).not.toMatch(BANNED)
})

test('a plain chart reply on the legacy layer says no pins-only line, and practice says none of the rebuilt trades', { timeoutMs: 30_000 }, async ($, on) => {
  testListReset()
  await legacyDesk($, on, { store: { layers: legacyLayers(), tourStep: 0 } })
  const opened = (await $.command.run(typed('lab-chart', 'BTC 1h'))).text
  expect(opened).not.toMatch(/pins only/)
  expect(await call($, 'chart', { coin: 'BTC' })).not.toMatch(/pins only/)
  // In practice the layer keeps its results to itself, as before: no list is said, and the pane has no Trades picker.
  expect((await $.command.run(typed('lab-chart', 'replay 100'))).text).toMatch(/later candles hidden/)
  const read = await call($, 'chart_read', { trades: true })
  expect(read).not.toMatch(/Newest test trade|Test trades on|pins only/)
  const m = await pane($)
  expect(await m.find({ type: 'Select', key: 'trades' })).toBeUndefined()
  await m.unmount()
})

test('a trade picked from a rebuilt list follows its layer: another layer keeps the pick, remove_layers takes it off, a layer of that name painted over it says none of the old trades', { timeoutMs: 30_000 }, async ($, on) => {
  testListReset()
  await legacyDesk($, on, { store: { layers: legacyLayers(), tourStep: 0 } })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const m = await pane($)
  await call($, 'chart', { trade: 'newest' })
  const picked = (text: string) => text.split('\n').filter(l => l.startsWith('Picked trade: ')).length
  expect(picked(await call($, 'chart_read', {}))).toBe(1)
  // A line of the AI's own beside it: the pick and the picker stay.
  await call($, 'chart', { layers: [{ name: 'my line', values: [1, 2, 3, 4, 5] }] })
  expect(picked(await call($, 'chart_read', {}))).toBe(1)
  expect((await menuOf(m)).rows.length).toBe(LEGACY_PRICED)
  // The test's layer taken off: its trades go from the picker, chart_read and the trade field, as a kept list's do.
  await call($, 'chart', { remove_layers: ['test'] })
  expect(picked(await call($, 'chart_read', {}))).toBe(0)
  expect(await m.find({ type: 'Select', key: 'trades' })).toBeUndefined()
  expect(await call($, 'chart', { trade: 'newest' })).toMatch(/^This chart has no test trades yet\.\n[^]*\nNext: \/lab-test BTC 1h rsi < 30\nMarket data: /)
  await m.unmount()
})

test('a layer named test painted over the rebuilt one: none of the old trades is said or listed', { timeoutMs: 30_000 }, async ($, on) => {
  testListReset()
  await legacyDesk($, on, { store: { layers: legacyLayers(), tourStep: 0 } })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const m = await pane($)
  await call($, 'chart', { trade: 'newest' })
  await call($, 'chart', { layers: [{ name: 'test', pins: [{ time: '2026-11-10T00:00', dir: 'up' }] }] })
  const read = await call($, 'chart_read', { trades: true })
  expect(read).not.toMatch(/Picked trade: |Newest test trade|Test trades on|pins only/)
  expect(await m.find({ type: 'Select', key: 'trades' })).toBeUndefined()
  await m.unmount()
})

test('a second session.start (a reload) with the lists read: no file is read again, and the picker and the trade field keep the rebuilt trades', { timeoutMs: 30_000 }, async ($, on) => {
  testListReset()
  const path = '/work/lab-charts/btc_1h_test_2026-11-14_1200_trades.csv'
  const entry = { coin: 'BTC', layer: 'test', interval: '1h', path, n: LEGACY_TRADES, won: 40, at: LEGACY_AT, layerAt: LEGACY_AT }
  const w = await legacyDesk($, on, { store: { layers: legacyLayers(), testlist: [entry], tourStep: 0 } })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  expect(await call($, 'chart', { trade: 'newest' })).toMatch(/^Picked trade: Trade 60 · in /m)
  const reads = w.fileReads.filter(p => p === path).length
  await $.session.start({ cwd: '/work', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const m = await pane($)
  expect((await menuOf(m)).rows.length).toBe(LEGACY_PRICED)
  expect(await call($, 'chart', { trade: 'newest' })).toMatch(/^Picked trade: Trade 60 · in /m)
  await m.unmount()
  expect(reads).toBe(2)
  expect(w.fileReads.filter(p => p === path).length).toBe(reads)
})

test('a real list that comes back replaces the rebuilt one: the file refused at the start is read at the next need', { timeoutMs: 30_000 }, async ($, on) => {
  testListReset()
  const cs = seriesOf('1h')
  // The test's own full list: all 60 trades with their prices, as the CSV beside its picture keeps them.
  const rows = Array.from({ length: LEGACY_TRADES }, (_, n) => {
    const { i, j, how } = legacyLeg(n + 1)
    return { no: n + 1, t: cs[i]?.t as number, t2: cs[j]?.t as number, side: 'long' as const, entry: cs[i]?.c as number, exit: cs[j]?.c as number, ret: retOf(n + 1), how }
  })
  const real: TestList = { coin: 'BTC', layer: 'test', interval: '1h', rows, at: LEGACY_AT, layerAt: LEGACY_AT }
  const path = '/work/lab-charts/btc_1h_test_2026-11-14_1200_trades.csv'
  let isUp = false
  const entry = { coin: 'BTC', layer: 'test', interval: '1h', path, n: LEGACY_TRADES, won: 40, at: LEGACY_AT, layerAt: LEGACY_AT }
  const w = await legacyDesk($, on, { store: { layers: legacyLayers(), testlist: [entry], tourStep: 0 }, rejects: p => p === path && !isUp })
  // Refused at the session's start (the layer's own list is rebuilt meanwhile); the file is back before the next need.
  expect(w.fileReads.filter(p => p === path).length).toBe(1)
  isUp = true
  w.files.set(path, listCsv(real))
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const m = await pane($)
  const menu = await menuOf(m)
  expect(menu.options[0]?.label).toMatch(/^60 trades · \d+ won$/)
  expect(menu.rows.length).toBe(30)
  const read = await call($, 'chart_read', { trades: true })
  expect(read).toMatch(/^Test trades on 1h \(newest first, 30 of 60;/m)
  expect(read).not.toMatch(/pins only/)
  // A trade only the real list priced (a pin only on the layer) is picked by its number.
  expect(await call($, 'chart', { trade: '5' })).toMatch(/^Picked trade: Trade 5 · in /m)
  await m.unmount()
  expect(w.fileReads.filter(p => p === path).length).toBe(2)
})

test('rebuilt lists follow the layers: a kept list of the same layer wins, a layer taken off takes its rebuilt list, a new layer rebuilds', () => {
  testListReset()
  const [, legacy] = layersFromStore(legacyLayers()) as [Layer, Layer]
  rebuildLists([legacy], 'BTC', '1h')
  expect(listsOf('BTC').map(l => [l.rows.length, isRebuilt(l)])).toEqual([[LEGACY_PRICED, true]])
  // Asked again with nothing changed: the same list (not built anew).
  const before = listsOf('BTC')[0]
  rebuildLists([legacy], 'BTC')
  expect(listsOf('BTC')[0]).toBe(before)
  // A kept list for that very layer takes its place.
  const kept: TestList = { coin: 'BTC', layer: 'test', interval: '1h', rows: (before as TestList).rows.slice(0, 5), at: LEGACY_AT, layerAt: LEGACY_AT }
  putTestList(kept)
  expect(listsOf('BTC')).toEqual([kept])
  // A kept list of an earlier layer of that name does not: the new layer's own trades are rebuilt beside it.
  testListReset()
  putTestList({ ...kept, at: LEGACY_AT - H, layerAt: LEGACY_AT - H })
  rebuildLists([legacy], 'BTC', '1h')
  expect(listsOf('BTC').filter(l => l.layerAt === LEGACY_AT).map(l => [l.rows.length, isRebuilt(l)])).toEqual([[LEGACY_PRICED, true]])
  // The layer taken off: its rebuilt list goes too.
  rebuildLists([], 'BTC', '1h')
  expect(listsOf('BTC').some(isRebuilt)).toBe(false)
  // Other names never get a list; a coin's layers do not touch another coin's lists.
  testListReset()
  rebuildLists([{ ...legacy, name: 'cases' }, { ...legacy, coin: 'ETH' }], 'BTC', '1h')
  expect(listsOf('BTC')).toEqual([])
  expect(listsOf('ETH')).toEqual([])
})

for (const mode of ['missing', 'refused'] as const) {
  test(`a fresh session whose list file is ${mode}: after session.start the pane picker, the trade field and chart_read show the trades rebuilt from the layer`, { timeoutMs: 30_000 }, async ($, on) => {
    testListReset()
    const path = '/work/lab-charts/btc_1h_test_2026-11-14_1200_trades.csv'
    const entry = { coin: 'BTC', layer: 'test', interval: '1h', path, n: LEGACY_TRADES, won: 40, at: LEGACY_AT, layerAt: LEGACY_AT }
    const w = await legacyDesk($, on, { store: { layers: legacyLayers(), testlist: [entry], tourStep: 0 }, ...(mode === 'refused' ? { rejects: (p: string) => p === path } : {}) })
    await $.command.run(typed('lab-chart', 'BTC 1h'))
    const m = await pane($)
    expect((await menuOf(m)).rows.length).toBe(LEGACY_PRICED)
    const said = await call($, 'chart', { trade: 'newest' })
    expect(said).toMatch(/^Picked trade: Trade 60 · in /m)
    const read = await call($, 'chart_read', { trades: true })
    expect(read).toMatch(/^Test trades on 1h \(newest first, 20 of 20;/m)
    expect(pinsOnlyCount(read)).toBe(1)
    for (let k = 0; k < 3; k++) await call($, 'chart_read', { trades: true })
    await m.unmount()
    // Tried at the start and once more, then no more.
    expect(w.fileReads.filter(p => p === path).length).toBe(2)
  })
}

test('the truer "none": "no test trades yet" stays where the coin has no test or Swarm layer', { timeoutMs: 30_000 }, async ($, on) => {
  testListReset()
  // A layer of another name (past cases) is no test: the words stay.
  const cs = seriesOf('1h')
  const cases = { coin: 'BTC', name: 'cases', pane: 'price', ink: '#00bcd4', at: LEGACY_AT, step: H, anchor: 'close', pins: [{ t: cs[2300]?.t, dir: 'up', label: '+1.0%', until: cs[2310]?.t, isResult: true }] }
  await legacyDesk($, on, { store: { layers: [cases], tourStep: 0 } })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  expect(await call($, 'chart', { trade: 'newest' })).toMatch(/^This chart has no test trades yet\.\n[^]*\nNext: \/lab-test BTC 1h rsi < 30\nMarket data: /)
})

test('the truer "none": a Swarm layer that kept pins only, on the candles shown, is named as it is', { timeoutMs: 30_000 }, async ($, on) => {
  testListReset()
  const cs = seriesOf('1h')
  const pins = Array.from({ length: 8 }, (_, k) => ({ t: cs[2300 + k * 10]?.t, dir: 'up', label: '+0.20%', until: cs[2306 + k * 10]?.t }))
  await legacyDesk($, on, { store: { layers: [{ coin: 'BTC', name: 'swarm', pane: 'price', ink: '#e91e63', at: LEGACY_AT, pins }], tourStep: 0 } })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const m = await pane($)
  expect(await m.find({ type: 'Select', key: 'trades' })).toBeUndefined()
  await m.unmount()
  const said = await call($, 'chart', { trade: 'newest' })
  expect(said).toMatch(/^The last Swarm run on BTC \(14 Nov\) has pins only: their prices were not kept\. Run the Swarm again to list every trade\.\n[^]*\nNext: ask Claude "run my last BTC Swarm again"\nMarket data: /)
  const line = said.split('\n')[0] as string
  expect(nextSuggestion(said)).toBe('run my last BTC Swarm again')
  expect(line).not.toMatch(BANNED)
})

test('the truer "none": a test layer with none of its trades on the candles shown names it, with a Next on its own timeframe that runs as typed', { timeoutMs: 30_000 }, async ($, on) => {
  testListReset()
  // A test's layer made on 4h that kept pins only, about 90 days back: none on the 1h chart's own candles.
  const c4 = seriesOf('4h')
  const pins = Array.from({ length: 8 }, (_, k) => ({ t: c4[50 + k * 3]?.t, dir: 'up', label: '+0.20%', until: c4[52 + k * 3]?.t }))
  await legacyDesk($, on, { store: { layers: [{ coin: 'BTC', name: 'test', pane: 'price', ink: '#8bc34a', at: LEGACY_AT, step: 4 * H, anchor: 'close', pins }], tourStep: 0 } })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const said = await call($, 'chart', { trade: 'newest' })
  const line = said.split('\n')[0] as string
  expect(line).toBe('The last test on BTC (14 Nov) has no trades on the candles shown.')
  // The Next line runs as typed: the command and its real args, nothing after them. It stays last, above the data line.
  expect(said).toMatch(/\nNext: \/lab-chart BTC 4h\nMarket data: /)
  expect(nextSuggestion(said)).toBe('/lab-chart BTC 4h')
  expect(line).not.toMatch(BANNED)
})
