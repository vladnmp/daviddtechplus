// Checkpoint 2a fixes (review 2), the logic side: a list is its own layer's, a failed read says so, the other list in
// the Trades menu.
import { expect, test } from 'claude-code/testing'

import type { Candle, PickedTrade } from '../types'
import { layersFromStore } from '../hooks/layers'
import { reachReset } from '../hooks/reach'
import { CHART_TOOL_NAME, READ_TOOL_NAME, TEST_TOOL_NAME } from '../hooks/register'
import { MENU, SWITCH_READ_FAILED, TRADE_READ_FAILED, entriesFrom, listCsv, listPick, listRow, listsOffChart, listsOf, makePickTrade, makeStepTrade, menuList, menuOf, pickedMarks, putTestList, restoreTestLists, rowKey, testListOf, testListReset, tooOldWords } from '../hooks/testlist'
import type { TestRow } from '../hooks/testlist'
import { NOW, listOn, plain, reader, recorder, settled, typed } from './fixtures-c'
import { colsOf, deskD, menuOf as paneMenu, mountAt } from './fixtures-d'

const fresh = () => {
  reachReset()
  testListReset()
}
const call = async ($: { tool: { call: (i: never) => Promise<{ result?: unknown }> } }, input: Record<string, unknown>) => String((await $.tool.call(input as never)).result ?? '')

test('a list shows only for the layer it was pinned with: another layer of the same name, later or restored, never gets it', async () => {
  fresh()
  const all = plain(600)
  const list = { ...listOn(all, '1h', 12, { gap: 20 }), layerAt: 5000 }
  putTestList(list)
  const on = (at: number) => (name: string, mine?: number) => name === 'test' && (mine === undefined || mine === at)
  expect(menuList('BTC', null, on(5000))?.rows.length).toBe(12)
  // A layer named "test" pinned at another time (a later test on 1.5.4 after a rollback, one of the AI's own) is not this list's.
  expect(menuList('BTC', null, on(9000))).toBeNull()
  const pick: PickedTrade = { coin: 'BTC', interval: '1h', key: rowKey(list.rows[3] as TestRow), layer: 'test' }
  expect(pickedMarks(pick, 'BTC', all, [], on(5000)).length).toBe(1)
  expect(pickedMarks(pick, 'BTC', all, [], on(9000))).toEqual([])
  // The saved entry keeps the layer's time, and a new session has it back with the list.
  const csv = listCsv(list)
  const entry = { coin: 'BTC', layer: 'test', interval: '1h', path: '/work/x.csv', n: 12, won: 8, at: list.at, layerAt: 5000 }
  expect(entriesFrom([entry, { ...entry, layerAt: 'x' }])).toEqual([entry])
  testListReset()
  await restoreTestLists({ clock: { now: async () => NOW, after: () => ({ cancel: () => undefined }) }, store: { get: async () => [entry] }, fs: { read: async () => csv } } as never)
  expect(testListOf('BTC', 'test')?.layerAt).toBe(5000)
  expect(menuList('BTC', null, on(9000))).toBeNull()
  // Once its layer left the chart the list stays off it, also for a layer of that name pinned at the very same moment.
  listsOffChart(() => false)
  expect(menuList('BTC', null, on(5000))).toBeNull()
  expect(testListOf('BTC', 'test')?.rows.length).toBe(12)
})

test('of two lists run at the same moment the menu shows the one kept last, and a last row shows the other', async () => {
  fresh()
  const all = plain(600)
  putTestList({ ...listOn(all, '1h', 12, { gap: 20 }), at: NOW })
  putTestList({ ...listOn(all, '1h', 7, { gap: 20, layer: 'swarm' }), at: NOW })
  expect(listsOf('BTC').map(l => l.layer)).toEqual(['swarm', 'test'])
  const swarm = menuList('BTC', null)
  expect(swarm?.layer).toBe('swarm')
  const menu = menuOf(swarm as NonNullable<typeof swarm>, { others: listsOf('BTC') })
  expect(menu.options.at(-1)).toEqual({ value: 'list:test', label: 'Test trades (12)' })
  expect(listRow(swarm as NonNullable<typeof swarm>)).toBe('Swarm trades (7)')
  // The row shows the other list from its newest page: no trade picked, the chart where it was.
  const rec = recorder()
  const press = { coin: 'BTC', interval: '1h', live: all.slice(-300), n: 80, pick: null, page: 2 }
  expect(await makePickTrade({ ...reader(() => all), ...rec })(`${MENU.list}test`, press)).toBeNull()
  expect(rec.state.picked).toEqual(listPick('BTC', '1h', 'test'))
  expect([rec.state.page, rec.state.past]).toEqual([0, undefined])
  expect(menuList('BTC', rec.state.picked as PickedTrade)?.layer).toBe('test')
  expect(pickedMarks(rec.state.picked as PickedTrade, 'BTC', all, [])).toEqual([])
  // Next trade from there steps into that list's newest trade.
  const step = await makeStepTrade({ ...reader(() => all), ...rec })(1, { ...press, pick: rec.state.picked as PickedTrade })
  expect(step?.no).toBe(12)
  expect((rec.state.picked as PickedTrade).layer).toBe('test')
})

test('a trade before the candles at hand: a failed read says so, a whole run of candles says it is too old', async () => {
  fresh()
  const all = plain(6000)
  const list = listOn(all.slice(0, 5700), '1h', 5, { hold: 2, gap: 5 })
  putTestList(list)
  const row = list.rows[4] as TestRow
  const io = reader(() => all)
  io.state.isDown = true
  const rec = recorder()
  const press = { coin: 'BTC', interval: '1h', live: all.slice(-300), n: 80, pick: null }
  expect(await makePickTrade({ ...io, ...rec })(rowKey(row), press)).toBeNull()
  expect(rec.state.toasts).toEqual([TRADE_READ_FAILED])
  expect(rec.state.picked).toBeUndefined()
  // The read works again: the same pick finds the trade.
  io.state.isDown = false
  expect((await makePickTrade({ ...io, ...rec })(rowKey(row), press))?.no).toBe(row.no)
  // A trade older than all 5,000 candles is the one that is too old.
  const old: TestRow = { ...(list.rows[0] as TestRow), t: (all[10] as Candle).t, t2: (all[12] as Candle).t, no: 1 }
  putTestList({ ...list, rows: [old, ...list.rows.slice(1)] })
  expect(await makePickTrade({ ...io, ...rec })(rowKey(old), press)).toBeNull()
  expect(rec.state.toasts.at(-1)).toBe(tooOldWords(old, 5))
})

test('a timeframe switch whose read of older candles fails goes live and says why', { timeoutMs: 180_000 }, async ($, on) => {
  fresh()
  const w = await deskD($, on, 'desktop', 'BTC 1h', { fail: (interval, asked) => interval === '15m' && asked > 4000 })
  const pane = await mountAt($, 'desktop', colsOf(1400), 34)
  // Three pages back on 1h is well before the 300 candles of 15m the chart holds.
  for (let k = 0; k < 3; k++) await pane.press({ key: 'earlier' })
  expect(await call($, { tool: READ_TOOL_NAME, candles: 1 })).toMatch(/^Looking back/m)
  await $.command.run(typed('lab-chart', 'BTC 15m'))
  await settled(() => w.toasts.includes(SWITCH_READ_FAILED))
  expect(w.toasts.filter(t => t === SWITCH_READ_FAILED).length).toBe(1)
  expect(await call($, { tool: READ_TOOL_NAME, candles: 1 })).not.toMatch(/^Looking back/m)
  await pane.unmount()
})

test('a new test drops the trade picked from the list it replaces, and the menu shows the other run by its last row', { timeoutMs: 180_000 }, async ($, on) => {
  fresh()
  await deskD($, on, 'desktop', 'BTC 1h')
  await call($, { tool: TEST_TOOL_NAME, enter: 'close > open', hold: 2 })
  const pane = await mountAt($, 'desktop', colsOf(1400), 34)
  const row = (await paneMenu(pane)).rows[5] as { value: string; label: string }
  await pane.select({ key: 'trades', value: row.value })
  expect((await paneMenu(pane)).value).toBe(row.value)
  expect(await call($, { tool: READ_TOOL_NAME, candles: 1 })).toMatch(/^Picked trade: /m)
  await call($, { tool: TEST_TOOL_NAME, enter: 'close < open', hold: 3 })
  expect((await paneMenu(pane)).value).toBe('none')
  expect(await call($, { tool: READ_TOOL_NAME, candles: 1 })).not.toMatch(/^Picked trade: /m)
  // One list on the chart: no row for another.
  expect((await paneMenu(pane)).options.some(o => o.value.startsWith('list:'))).toBe(false)
  // A layer of the AI's own named "swarm" is no list either.
  const k = plain(30).at(-5) as Candle
  await call($, { tool: CHART_TOOL_NAME, layers: [{ name: 'swarm', pins: [{ time: new Date(k.t).toISOString(), dir: 'up', label: 'mine' }] }] })
  expect((await paneMenu(pane)).options.some(o => o.value.startsWith('list:'))).toBe(false)
  await pane.unmount()
})

test('after a restart the saved list still belongs to the saved layer: the store keeps the layer\'s own time on both, and the list read back is that layer\'s', { timeoutMs: 180_000 }, async ($, on) => {
  fresh()
  const w = await deskD($, on, 'desktop', 'BTC 1h')
  await call($, { tool: TEST_TOOL_NAME, enter: 'close > open', hold: 2 })
  // What a new session reads: the layers as the store holds them, and the list's entry with its file.
  const layers = layersFromStore(w.store.get('layers'))
  const layer = layers.find(l => l.coin === 'BTC' && l.name === 'test')
  const entries = entriesFrom(w.store.get('testlist'))
  expect(entries.length).toBe(1)
  expect(typeof layer?.at).toBe('number')
  expect(entries[0]?.layerAt).toBe(layer?.at)
  const n = entries[0]?.n ?? 0
  expect(n).toBeGreaterThan(30)
  // Nothing in memory (a new session): the list comes back from its file with the layer's time, and is that layer's.
  testListReset()
  // The file as it was written (found by its name; the entry keeps the full path).
  const nameOf = (p: string) => p.replaceAll('\\', '/').split('/').at(-1) ?? ''
  const fileOf = (p: string) => [...w.files.entries()].find(([k]) => nameOf(k) === nameOf(p))?.[1]
  await restoreTestLists({ clock: { now: async () => NOW, after: () => ({ cancel: () => undefined }) }, store: { get: async (k: string) => w.store.get(k) }, fs: { read: async (p: string) => fileOf(p) ?? Promise.reject(new Error('no such file')) } } as never)
  const has = (name: string, at?: number) => layers.some(l => l.coin === 'BTC' && l.name === name && (at === undefined || l.at === at))
  expect(testListOf('BTC', 'test')?.layerAt).toBe(layer?.at)
  expect(menuList('BTC', null, has)?.rows.length).toBe(n)
  // A layer of that name pinned at another time (a later test on 1.5.4 after a rollback) would not get it.
  expect(menuList('BTC', null, (name, at) => name === 'test' && at === (layer?.at ?? 0) + 60_000)).toBeNull()
})
