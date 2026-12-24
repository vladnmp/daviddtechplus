// 1.5.7 R1: what an answer of a source means, by itself: each kind from its status and text, a coin that is gone only by
// Hyperliquid's own list, an answer in another form never read as "nothing there", and our own unknown-link answer.

import { expect, test } from 'claude-code/testing'

import { alertText, isDeadAlert } from '../hooks/alerts'
import { HeldBack } from '../hooks/budget'
import { candleRows, coinListOf } from '../hooks/data'
import { OTHERS_MS, candlesIn, clearDoors, clockBack, coinLook, coinState, deepNote, inboxNote, infoAnswer, infoSilent, isRefusing, isUnknownLink, kindOfError, noteList, pricesIn } from '../hooks/door'
import { clearTroubles, openTroubles } from '../hooks/troubles'

const NOW = Date.UTC(2026, 11, 23, 14, 2)
const $ = { clock: { now: async () => NOW } } as never
const PAGE = '<!DOCTYPE html><html><body>Sign in to this network</body></html>'
const FILL = Array.from({ length: 120 }, (_, i) => ({ name: `F${i}` }))
const listOf = (...rows: { name: string; isDelisted?: boolean }[]) => [{ universe: rows }, rows.map(() => ({}))]
const CANDLES = (coin: string) => JSON.stringify({ type: 'candleSnapshot', req: { coin, interval: '1h', startTime: 1, endTime: 2 } })
const kindOf = async (read: Promise<unknown>) => read.then(() => null, (e: unknown) => ({ kind: kindOfError(e), says: (e as Error).message }))

/** A desk that has asked nobody yet. */
const anew = () => {
  clearDoors()
  clearTroubles()
}

test('a coin is gone when the list marks it, or when two whole lists in a row do not have it; never by a list cut short', () => {
  anew()
  expect(coinState('MATIC')).toBeNull()
  noteList(listOf({ name: 'BTC' }, { name: 'MATIC', isDelisted: true }), NOW)
  expect([coinState('MATIC'), coinState('BTC'), coinState('SOL')]).toEqual(['gone', 'traded', null])
  noteList(listOf({ name: 'BTC' }, { name: 'ETH' }), NOW + 1)
  expect(coinState('SOL')).toBeNull()
  noteList(listOf({ name: 'BTC' }, ...FILL), NOW + 2)
  expect(coinState('SOL')).toBeNull()
  noteList(listOf({ name: 'BTC' }, ...FILL), NOW + 3)
  expect(coinState('SOL')).toBe('gone')
  // One that cannot be read changes nothing.
  noteList({ universe: 'soon' }, NOW + 4)
  expect([coinState('SOL'), coinState('BTC')]).toEqual(['gone', 'traded'])
  expect(coinListOf('null', NOW, false)).toBeNull()
})

test('500 with "null" is a coin that is gone only when the list says so; else Hyperliquid did not answer', async () => {
  anew()
  expect(await kindOf(infoAnswer($, CANDLES('MATIC'), 500, 'null', NOW))).toEqual({ kind: 'down', says: 'Hyperliquid answered 500' })
  noteList(listOf({ name: 'BTC' }, { name: 'MATIC', isDelisted: true }), NOW)
  expect(await kindOf(infoAnswer($, CANDLES('MATIC'), 500, 'null', NOW))).toEqual({ kind: 'gone', says: 'Hyperliquid no longer trades MATIC' })
  expect(await kindOf(infoAnswer($, CANDLES('BTC'), 500, 'null', NOW))).toEqual({ kind: 'down', says: 'Hyperliquid answered 500' })
})

test('refused, busy, a web page, another form: each its own kind, in the words the desk has always used for a status', async () => {
  anew()
  expect(await kindOf(infoAnswer($, CANDLES('BTC'), 403, 'Forbidden', NOW))).toEqual({ kind: 'place', says: 'Hyperliquid answered 403' })
  expect(isRefusing('hyperliquid.candles')).toBe(true)
  expect(await kindOf(infoAnswer($, CANDLES('BTC'), 429, 'null', NOW))).toEqual({ kind: 'busy', says: 'Hyperliquid answered 429' })
  expect(isRefusing('hyperliquid.candles')).toBe(false)
  expect((await kindOf(infoAnswer($, CANDLES('BTC'), 200, PAGE, NOW)))?.says).toBe('Hyperliquid answered with a web page')
  // One cut short or empty is a bad moment of theirs, not another form: nobody is told to wait for an update.
  for (const text of ['{"a":', '']) expect(await kindOf(infoAnswer($, CANDLES('BTC'), 200, text, NOW))).toEqual({ kind: 'down', says: 'Hyperliquid sent a broken answer' })
  expect(await infoAnswer($, CANDLES('BTC'), 200, '[]', NOW)).toEqual([])
  expect(kindOfError(new HeldBack('wait'))).toBe('busy')
})

test('a source whose rows nobody checks is well again with its next good answer: one odd answer never stands for the whole session', async () => {
  anew()
  const url = 'https://api.bybit.com/v5/market/open-interest?symbol=BTCUSDT'
  await deepNote($, url, 200, '{"retCode":99999}', NOW)
  expect(openTroubles().map(t => [t.source, t.kind])).toEqual([['bybit.oi', 'changed']])
  await deepNote($, url, 200, '{"retCode":0}', NOW + 1000)
  expect(openTroubles()).toEqual([])
})

test('the PC\'s clock set back: the lists of coins that come after it count', () => {
  anew()
  noteList(listOf({ name: 'BTC' }, { name: 'ZED' }), NOW + 7_200_000)
  clockBack(NOW)
  noteList(listOf({ name: 'BTC' }, { name: 'ZED', isDelisted: true }), NOW + 1000)
  expect(coinState('ZED')).toBe('gone')
  expect(coinLook('ZED').at).toBe(NOW + 1000)
})

test('silent is "no internet" only when every other source is silent too', async () => {
  anew()
  expect((await infoSilent($, CANDLES('BTC'), new Error('fetch failed'), NOW)).kind).toBe('down')
  await deepNote($, 'https://api.bybit.com/v5/market/open-interest?symbol=BTCUSDT', null, '', NOW)
  expect((await infoSilent($, CANDLES('BTC'), new Error('fetch failed'), NOW)).kind).toBe('internet')
  await deepNote($, 'https://api.bybit.com/v5/market/open-interest?symbol=BTCUSDT', 200, '{"retCode":0}', NOW)
  expect((await infoSilent($, CANDLES('BTC'), new Error('fetch failed'), NOW)).kind).toBe('down')
  // What another one did long ago says nothing of now.
  expect((await infoSilent($, CANDLES('BTC'), new Error('fetch failed'), NOW + OTHERS_MS + 1)).kind).toBe('down')
})

test('no candles is an answer, rows in another form are not "no candles"; a good answer after them closes the trouble', async () => {
  anew()
  const good = { t: NOW, T: NOW + 1, s: 'BTC', i: '1h', o: '1', h: '2', l: '1', c: '2', v: '3', n: 1 }
  expect(candleRows([]).is).toBe('none')
  expect(candleRows([{ time: 1 }]).is).toBe('unreadable')
  expect(candleRows(null).is).toBe('unreadable')
  expect(await candlesIn($, [], 'BTC', NOW)).toEqual([])
  expect(await kindOf(candlesIn($, [{ time: 1, open: 2 }], 'BTC', NOW))).toEqual({ kind: 'changed', says: 'Hyperliquid sent candles the desk cannot read' })
  // The next answer comes, but nobody has read its rows yet: still open.
  await infoAnswer($, CANDLES('BTC'), 200, '[]', NOW + 1)
  expect(openTroubles().map(t => [t.source, t.kind])).toEqual([['hyperliquid.candles', 'changed']])
  expect(await candlesIn($, [good], 'BTC', NOW + 2)).toHaveLength(1)
  expect(openTroubles()).toEqual([])
  // Prices nobody can read are noted as that, and given on as none.
  expect(await pricesIn($, null, NOW + 3)).toBeNull()
  expect(openTroubles().map(t => [t.source, t.kind])).toEqual([['hyperliquid.prices', 'changed']])
})

test('one coin that fails among good ones is no trouble of the source, and never opens and closes it in turn; two that fail are', async () => {
  anew()
  const good = { t: NOW, T: NOW + 1, s: 'X', i: '1h', o: '1', h: '2', l: '1', c: '2', v: '3', n: 1 }
  const ok = async (coin: string, at: number) => candlesIn($, await infoAnswer($, CANDLES(coin), 200, JSON.stringify([good]), at), coin, at)
  const bad = async (coin: string, at: number) => kindOf(infoAnswer($, CANDLES(coin), 500, 'null', at))
  await ok('ETH', NOW)
  for (let k = 1; k < 5; k++) {
    // The reader hears of it all the same.
    expect((await bad('SOL', NOW + k * 30_000))?.kind).toBe('down')
    expect(openTroubles()).toEqual([])
    expect((await kindOf(candlesIn($, [{ time: 1 }], 'HYPE', NOW + k * 30_000)))?.kind).toBe('changed')
    expect(openTroubles()).toEqual([])
    await ok('ETH', NOW + k * 30_000 + 1)
    expect(openTroubles()).toEqual([])
  }
  await bad('ETH', NOW + 200_000)
  await bad('SOL', NOW + 200_001)
  expect(openTroubles().map(t => [t.source, t.kind, t.since, t.misses])).toEqual([['hyperliquid.candles', 'down', NOW + 200_000, 2]])
  // Refused and "wait" are the source's own word, whatever other coins gave.
  await ok('ETH', NOW + 210_000)
  await kindOf(infoAnswer($, CANDLES('SOL'), 403, 'Forbidden', NOW + 210_001))
  expect(openTroubles().map(t => t.kind)).toEqual(['place'])
  // A desk with one coin says at once that its read failed.
  anew()
  await ok('BTC', NOW)
  await bad('BTC', NOW + 1)
  expect(openTroubles().map(t => t.kind)).toEqual(['down'])
})

test('only our own server\'s answer for a link it does not know counts as one; the inbox says its kind', async () => {
  anew()
  const ours = '{"ok":false,"error":"Unknown alert link."}'
  expect(isUnknownLink(404, ours)).toBe(true)
  for (const [status, text] of [[200, ours], [404, ''], [404, PAGE], [404, 'modal-http: invalid function call'], [404, '{"ok":false}'], [404, 'null'], [500, ours]] as const) expect(isUnknownLink(status, text)).toBe(false)
  await inboxNote($, 200, '{"ok":true,"items":[]}', true, NOW)
  expect(openTroubles().map(t => [t.source, t.kind])).toEqual([['tv.inbox', 'changed']])
  await inboxNote($, 200, '{"ok":true,"alerts":[]}', false, NOW + 1)
  expect(openTroubles()).toEqual([])
})

test('an alert that can never come says so wherever it is listed', () => {
  anew()
  const a = { coin: 'MATIC', price: 1, dir: 'above' as const, note: '', at: NOW }
  expect(isDeadAlert(a)).toBe(false)
  expect(alertText(a)).not.toContain('never')
  expect(isDeadAlert({ ...a, deadAt: NOW } as never)).toBe(true)
  expect(alertText({ ...a, deadAt: NOW } as never)).toMatch(/ · can never come, no longer traded$/)
})
