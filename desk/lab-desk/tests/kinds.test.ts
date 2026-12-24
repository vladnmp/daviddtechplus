// 1.5.7 Z1: the shared types and the pure rules behind them: the fifteen kinds and their one line form, the three-way
// answer, one entry a trouble, the program's stop, what counts as a new fill, and the empty functions of the other
// streams, which must say "not known" and never "none".

import { expect, test } from 'claude-code/testing'

import type { LiveOpen, LiveState, LiveView, TroubleKind } from '../types'
import { BELL_KEY, bellNote, isBellKey, isBellRow } from '../hooks/bellstore'
import type { BellEvent } from '../hooks/bellstore'
import type { Fill } from '../hooks/fills'
import { KIND_SIDES, PAGE_IS_PLACE_MS, SOURCES, TROUBLE_KINDS, connectorKind, isTroubleKind, readKind, troubleShort, troubleText } from '../hooks/kinds'
import type { SourceAnswer, SourceName, TroubleFill } from '../hooks/kinds'
import { fillName, freshFills, fromAfter, isNewFill, stopState } from '../hooks/openreads'
import { CHART_VIEW, OWN, PLAY, playName, programCause, programStop, rowId } from '../hooks/opentypes'
import { fieldsOf, noRows, notReadable, readRows, rowsIn, withRows } from '../hooks/shape'
import { bookAfter, cleanText, clearTroubles, freshBook, lastGood, openTroubles, trouble, worstFirst } from '../hooks/troubles'

const MIN = 60_000
const H = 60 * MIN
const NOW = Date.UTC(2026, 11, 23, 14, 2)
const BANNED = /\b(buy|buying|sell|selling|signals?|targets?|edge|only|first|not financial advice)\b|expected move/i
/** The one part of the engine these functions ask: the clock. */
const $ = { clock: { now: async () => NOW } } as never

/** One example of each kind as the desk would fill it, with the line it must give. */
const LINES: Record<TroubleKind, [TroubleFill, string]> = {
  internet: [{ source: 'hyperliquid.prices', okAt: NOW }, 'This PC cannot reach Hyperliquid or any other source, so nothing live can be read. Your PC: the internet line, a VPN or a login page. What you see is from 14:02 UTC. (internet)\nNext: ask Claude "why can this PC not reach Hyperliquid"'],
  clock: [{ detail: '14 s behind', off: 'a candle can be judged up to 14 s early or late' }, 'This PC\'s clock is 14 s behind Hyperliquid\'s, so a candle can be judged up to 14 s early or late. Your PC. (clock)\nNext: ask Claude "set this PC\'s clock right"'],
  files: [{ detail: 'the desk\'s saved notes are full' }, 'That was not saved: the desk\'s saved notes are full. Your PC. It works in this window until you close it. (files)\nNext: ask Claude "make room in the Lab\'s saved notes"'],
  claude: [{ detail: 'read a file', off: 'the program is not shown' }, 'Claude Code did not let the Lab read a file, so the program is not shown. Claude Code\'s side. The rest of the desk works. (claude)\nNext: ask Claude "check the Lab desk\'s install"'],
  away: [{ detail: 'from 09:10 to 09:24 UTC', off: '14 closes were not judged', works: 'No new trade is made late' }, 'The program was not running from 09:10 to 09:24 UTC, so 14 closes were not judged. Your PC. No new trade is made late. (away)\nNext: ask Claude "why did the live program stop"'],
  key: [{ source: 'exchange', works: 'Your ETH long\'s stop rests on the exchange' }, 'The test exchange no longer takes your key, so no new trades are made. Your key. Your ETH long\'s stop rests on the exchange. (key)\nNext: ask Claude "help me set a new test key"'],
  words: [{ detail: 'The Lab could not read "rsi under 30ish"', next: '/lab-alert BTC when rsi < 30' }, 'The Lab could not read "rsi under 30ish". (words)\nNext: /lab-alert BTC when rsi < 30'],
  down: [{ source: 'hyperliquid.orders', off: 'your stops cannot be read', works: 'Alerts and tests still work.' }, 'Hyperliquid does not answer, so your stops cannot be read. Not your side. Alerts and tests still work. The Lab tries again by itself. (down)'],
  busy: [{ source: 'bybit.oi', off: 'open interest waits' }, 'Bybit asked us to wait, so open interest waits. Not your side. The Lab asks again by itself. (busy)'],
  place: [{ source: 'binance.candles', off: 'the years of history cannot be read' }, 'Binance refuses requests from here, so the years of history cannot be read. Waiting does not help. (place)\nNext: ask Claude "the same without deep"'],
  gone: [{ source: 'hyperliquid.prices', coin: 'MATIC', off: 'its price is frozen and your alert on it can never come', next: '/lab-alert remove MATIC' }, 'Hyperliquid no longer trades MATIC, so its price is frozen and your alert on it can never come. Not your side. (gone)\nNext: /lab-alert remove MATIC'],
  changed: [{ source: 'hyperliquid.orders' }, 'Hyperliquid changed how it sends orders, so the Lab cannot read that. Not your side: the Lab needs an update. (changed)\nNext: ask Claude "work around it until the update"'],
  order: [{ source: 'exchange', detail: 'the stop: the smallest order is now $20, yours is $15' }, 'The test exchange said no to the stop: the smallest order is now $20, yours is $15. (order)\nNext: ask Claude "what did the test exchange refuse"'],
  update: [{ detail: 'Node on this PC is too old for the program', next: 'ask Claude "update Node for me"' }, 'Node on this PC is too old for the program. (update)\nNext: ask Claude "update Node for me"'],
  lab: [{ detail: 'reading your trades' }, 'The Lab stopped on something it did not expect while reading your trades, so nothing was counted or changed. Our side. (lab)\nNext: ask Claude "check the Lab desk"'],
}

for (const kind of Object.keys(LINES) as TroubleKind[]) {
  test(`the line of a trouble: ${kind}`, () => {
    const [fill, line] = LINES[kind]
    expect(troubleText(kind, fill)).toBe(line)
    // With nothing filled in it is still one whole line that ends with its kind, and at most one step.
    for (const text of [line, troubleText(kind), ...(Object.keys(SOURCES) as SourceName[]).map(source => troubleText(kind, { source }))]) {
      const [first, ...rest] = text.split('\n')
      expect(first).toMatch(new RegExp(`^[A-Z].*\\. \\(${kind}\\)$`))
      expect(first).not.toMatch(/undefined|\.\.|\. \.|,,/)
      expect(rest.length).toBeLessThan(2)
      if (rest[0] !== undefined) expect(rest[0]).toMatch(/^Next: (ask Claude "[^"]+"|\/lab[a-z-]*( .+)?)$/)
      expect(text).not.toMatch(BANNED)
    }
    expect(troubleText(kind, { ...fill, next: '' })).toBe(line.split('\n')[0] as string)
    for (const source of Object.keys(SOURCES) as SourceName[]) expect(troubleShort(kind, source)).not.toMatch(BANNED)
    expect(troubleShort(kind)).toMatch(/^[A-Z][^.]+$/)
  })
}

test('fifteen kinds, each with a side; other words are no kind', () => {
  expect(TROUBLE_KINDS).toHaveLength(15)
  expect(TROUBLE_KINDS).toEqual(Object.keys(LINES) as TroubleKind[])
  expect([KIND_SIDES.key, KIND_SIDES.gone, KIND_SIDES.files, KIND_SIDES.lab]).toEqual(['you', 'them', 'pc', 'us'])
  expect([isTroubleKind('down'), isTroubleKind('toString'), isTroubleKind(null)]).toEqual([true, false, false])
  expect(troubleText('busy', { source: 'hyperliquid.orders', detail: 'own', off: 'your orders wait', okAt: NOW })).toBe('The Lab is pausing its own reads to stay under Hyperliquid\'s limit, so your orders wait. What you see is from 14:02 UTC. (busy)')
  expect(troubleText('internet', { detail: 'page' })).toContain('gets a web page')
  expect(troubleText('key', { source: 'daviddtech.connector' })).toBe('DaviddTech+ is added but signed out, so no forecast range is drawn. Your sign-in. The rest of the desk works. (key)\nNext: ask Claude "sign me in to DaviddTech+ again"')
  expect(troubleShort('changed', 'hyperliquid.orders')).toBe('Hyperliquid: orders can\'t be read')
})

test('an answer is told to be its kind, and nothing is guessed', () => {
  const page = '<!DOCTYPE html><title>Sign in</title>'
  const cases: [Omit<SourceAnswer, 'source'> & { source?: SourceName }, TroubleKind | null][] = [
    [{ status: 200, text: '[]' }, null],
    [{ isHeld: true }, 'busy'],
    // No answer at all: this PC's line only when every other source is silent too.
    [{}, 'down'],
    [{ others: 'answer' }, 'down'],
    [{ others: 'silent' }, 'internet'],
    [{ status: 429 }, 'busy'],
    [{ status: 418 }, 'busy'],
    [{ status: 403 }, 'place'],
    [{ status: 451, text: page }, 'place'],
    [{ status: 502, text: page }, 'down'],
    // One web page is not the end of the internet.
    [{ status: 200, text: page }, 'down'],
    [{ status: 200, text: page, others: 'page' }, 'internet'],
    [{ status: 200, text: page, others: 'answer', pageMs: PAGE_IS_PLACE_MS - 1 }, 'down'],
    [{ status: 200, text: page, others: 'answer', pageMs: PAGE_IS_PLACE_MS }, 'place'],
    // "500 null": gone by the coin list alone.
    [{ status: 500, text: 'null' }, 'down'],
    [{ status: 500, text: 'null', coin: 'traded' }, 'down'],
    [{ status: 500, text: 'null', coin: 'gone' }, 'gone'],
    // A good empty answer of a coin that is gone is still a good answer.
    [{ status: 200, text: '[]', coin: 'gone' }, null],
    [{ status: 422 }, 'down'],
    [{ status: 422, isBtcFine: true }, 'lab'],
    [{ status: 422, isBtcFine: false }, 'changed'],
    [{ status: 404, source: 'tv.inbox' }, 'down'],
    [{ status: 200, isOdd: true, source: 'hyperliquid.orders' }, 'changed'],
    [{ status: 200, isOdd: true, isBtcFine: true }, 'lab'],
    [{ status: 401, code: -2015, source: 'exchange' }, 'key'],
    [{ status: 400, code: -1121, source: 'binance.candles' }, 'gone'],
    [{ status: 200, code: 0, source: 'bybit.oi' }, null],
    [{ status: 200, code: 10001, source: 'bybit.oi' }, 'gone'],
    [{ status: 200, code: 10006, source: 'bybit.oi' }, 'busy'],
    [{ status: 200, code: 10016, source: 'bybit.oi' }, 'changed'],
  ]
  expect(cases.map(([a, want]) => ({ a, kind: readKind({ source: 'hyperliquid.candles', ...a }), want })).filter(x => x.kind !== x.want)).toEqual([])
  expect(['auth', 'disabled', 'policy', 'unapproved', 'failed', 'unlisted', 'connected'].map(connectorKind)).toEqual(['key', 'claude', 'claude', 'claude', 'down', null, null])
})

test('rows, none or not readable, and never one for another', () => {
  const rowOf = (x: unknown) => (x === 'spot' ? ('skip' as const) : typeof x === 'object' && x !== null && 'px' in x ? Number((x as { px: string }).px) : null)
  const list = (good: number, bad: number) => [...Array.from({ length: good }, (_, i) => ({ px: String(i + 1) })), ...Array.from({ length: bad }, () => ({ price: '1' }))]
  const read = (raw: unknown) => readRows('hyperliquid.orders', raw, rowOf, ['px'])
  expect(read([])).toEqual({ is: 'none' })
  expect(read(['spot'])).toEqual({ is: 'none' })
  expect(read([{ px: '7' }, 'spot'])).toEqual({ is: 'rows', rows: [7], dropped: 0 })
  expect(read(list(9, 1))).toMatchObject({ is: 'rows', dropped: 1 })
  expect(read(list(8, 1))).toMatchObject({ is: 'unreadable', kind: 'changed', source: 'hyperliquid.orders', seen: { rowsIn: 9, rowsRead: 8, fields: ['px'], wanted: ['px'] } })
  expect(read(list(0, 4))).toEqual({ is: 'unreadable', kind: 'changed', source: 'hyperliquid.orders', seen: { body: 'a list', fields: ['price'], wanted: ['px'], rowsIn: 4, rowsRead: 0 } })
  expect([null, {}, 'x', '<html>'].map(raw => read(raw))).toMatchObject([{ is: 'unreadable', seen: { body: 'nothing' } }, { is: 'unreadable', seen: { body: 'an object' } }, { is: 'unreadable', seen: { body: 'text' } }, { is: 'unreadable', seen: { body: 'a web page' } }])
  expect([rowsIn(noRows()), rowsIn(withRows([1])), rowsIn(notReadable('tv.inbox', 'down'))]).toEqual([[], [1], null])
  expect(fieldsOf([{ coin: 1, '0x12ab000000000000000000000000000000009f3c': 1, id_7: 1 }])).toEqual(['coin'])
})

test('one entry a source: opened, counted, closed by a good read, worst first', () => {
  let b = freshBook()
  b = bookAfter(b, { source: 'hyperliquid.orders', kind: null }, NOW)
  expect(b).toEqual({ open: [], okAt: { 'hyperliquid.orders': NOW } })
  b = bookAfter(b, { source: 'hyperliquid.orders', kind: 'down' }, NOW + MIN)
  b = bookAfter(b, { source: 'hyperliquid.orders', kind: 'changed' }, NOW + 2 * MIN)
  expect(b.open).toEqual([{ key: 'hyperliquid.orders', source: 'hyperliquid.orders', kind: 'changed', since: NOW + MIN, lastAt: NOW + 2 * MIN, okAt: NOW, misses: 2 }])
  // An answer that comes late says nothing about now.
  expect(bookAfter(b, { source: 'hyperliquid.orders', kind: null }, NOW + MIN)).toBe(b)
  b = bookAfter(b, { source: 'hyperliquid.candles', kind: 'gone', coin: 'MATIC' }, NOW)
  b = bookAfter(b, { source: 'hyperliquid.candles', kind: null, coin: 'SOL' }, NOW + MIN)
  b = bookAfter(b, { source: 'daviddtech.connector', kind: 'key' }, NOW)
  expect(worstFirst(b.open).map(t => t.key)).toEqual(['hyperliquid.orders', 'hyperliquid.candles:MATIC', 'daviddtech.connector'])
  expect(bookAfter(b, { source: 'hyperliquid.orders', kind: null }, NOW + 3 * MIN).open).toHaveLength(2)
})

test('what may be shown or copied holds no address, link, long code or name of a folder', () => {
  // All made up.
  const dirty = 'see https://api.example.com/x?k=1 for 0x12ab000000000000000000000000000000009f3c or 0x12ab…9f3c at 10.0.0.12:80, fe80:0:0:0:1:2:3:4, C:\\Users\\Some Body\\desk.json, /home/some/desk.json, me@example.com, id Zx81kfPq02mNvBtr55LsQ'
  const clean = cleanText(dirty)
  expect(clean).not.toMatch(/example|0x12ab|9f3c|10\.0\.0|fe80|Some|some|Zx81/)
  expect(clean).toContain('~\\desk.json')
  expect(cleanText('BTC long 0.05 from 97,480, stop 45,235 at 2026-12-23T14:02:00Z, isPositionTpsl, 1798024800000')).toBe('BTC long 0.05 from 97,480, stop 45,235 at 2026-12-23T14:02:00Z, isPositionTpsl, 1798024800000')
})

test('the program\'s stop: today\'s file and the newer one, running and not', () => {
  const open: LiveOpen = { side: 'long', size: 0.0329, entry: 1519.31, t: NOW, at: NOW, stop: 1516.27, take: 1525.39, isStopResting: true, isTakeResting: true }
  const state = (more: Partial<LiveState>): LiveState => ({ venue: 'testnet', isFake: false, isOnChart: false, started: NOW, beat: NOW, status: 'in_trade', note: '', rule: { words: '', coin: 'ETH', interval: '1m', side: 'long', stopPct: 0.2, takePct: 0.4, hold: 3 }, usd: 50, last: null, open, trades: [], events: [], ...more })
  const is = (more: Partial<LiveState>, isRunning = true) => programStop({ state: state(more), isRunning } satisfies LiveView)
  const px = 1516.27
  const health = (stop: NonNullable<LiveState['health']>['stop']) => ({ health: { version: '1', stop, dayLimit: null, dayUsed: null, troubles: [] } })
  expect(is({})).toEqual({ is: 'stop', px, count: 1 })
  expect(is({}, false)).toEqual({ is: 'kept', px })
  expect(is({ open: { ...open, isStopResting: false } })).toEqual({ is: 'unset', px })
  expect(is({ venue: 'practice' })).toEqual({ is: 'watched', px })
  expect(is({ venue: 'practice' }, false)).toEqual({ is: 'unwatched', px })
  expect(is({ open: { ...open, stop: null } })).toEqual({ is: 'none' })
  expect(is({ open: null })).toBeNull()
  // The newer file says it itself, and is believed over the older field.
  expect(is({ open: null, ...health('asked') })).toEqual({ is: 'asked' })
  expect(is(health('not placed'))).toEqual({ is: 'unset', px })
  expect(is(health('not known'))).toEqual({ is: 'unread', px })
  expect(is(health('watched here'), false)).toEqual({ is: 'unwatched', px })
  expect([programCause('hold'), programCause('stop')]).toEqual(['time', 'stop'])
  expect([playName(state({})), playName(state({ venue: 'practice' })), playName(state({ isFake: true }))].every(n => /\bplay\b/.test(n))).toBe(true)
  expect([rowId(OWN, 'BTC', 'short'), rowId(PLAY, 'ETH', 'long'), rowId(OWN, 'HYPE', null)]).toEqual(['|BTC|short', 'play|ETH|long', '|HYPE|'])
  expect(CHART_VIEW).toEqual({ name: 'chart', tab: 'mine', page: 0 })
})

test('a new fill is one after what was read, whatever this PC\'s clock says', () => {
  const fill = (oid: number, time: number): Fill => ({ coin: 'ETH', px: 1500, sz: 1, side: 'B', time, start: 0, dir: '', closedPnl: 0, fee: 0, oid })
  for (const off of [-2 * H, 0, 2 * H]) {
    // No fills at the first look: the note stands at the look's own start, and the first trade ever is new.
    const from = fromAfter(null, 'x', [], NOW + off - 7 * 24 * H, NOW + off)
    const news = fill(1, NOW + MIN)
    expect(isNewFill(from, news)).toBe(true)
    const next = fromAfter(from, 'x', [news], 0, NOW + off + MIN)
    expect([isNewFill(next, news), next.start, next.at]).toEqual([false, NOW + off - 7 * 24 * H, NOW + off + MIN])
  }
  const old = [fill(1, NOW - H), fill(2, NOW)]
  const from = fromAfter(null, 'x', old, NOW - 7 * 24 * H, NOW)
  expect(from).toMatchObject({ t: NOW, ids: [fillName(fill(2, NOW))] })
  expect([...old, fill(3, NOW)].filter(f => isNewFill(from, f)).map(f => f.oid)).toEqual([3])
  // It never moves back, and the names of the same moment are kept.
  expect(fromAfter(from, 'x', [fill(1, NOW - H)], 0, NOW + 1)).toMatchObject({ t: NOW, ids: from.ids })
  expect(fromAfter(from, 'x', [fill(3, NOW)], 0, NOW + 1).ids).toHaveLength(2)
})

test('the empty functions of the other streams load, and say "not known", never "none"', async () => {
  expect(stopState('BTC')).toEqual({ coin: 'BTC', side: null, at: 0, stop: { is: 'unread' }, last: null, kind: null, failedAt: 0 })
  expect(await freshFills($)).toMatchObject({ at: 0, answer: { is: 'unreadable' }, news: [] })
  const closed: BellEvent = { kind: 'closed', coin: 'BTC', side: 'short', at: NOW, oid: 8, size: 0.02, px: 99_000, cause: 'stop', money: -30.5, pct: -1.6, openedAt: null }
  expect(await bellNote($, closed)).toEqual(['unsaved'])
  expect(await bellNote($, [closed, { kind: 'link', at: NOW }])).toEqual(['unsaved', 'unsaved'])
  expect([isBellKey(`${BELL_KEY}closed:BTC:8:1`), isBellKey('bellFrom'), isBellKey('alerts')]).toEqual([true, true, false])
  expect([isBellRow({ v: 1, kind: 'tv', at: NOW, by: 'x', dot: true, words: ['a', '', ''] }), isBellRow({ v: 2 }), isBellRow(null)]).toEqual([true, false, false])
  // The list of open troubles is filled by whoever reads.
  clearTroubles()
  expect(await trouble($, { source: 'hyperliquid.positions', kind: 'down' })).toMatchObject({ since: NOW, okAt: 0, misses: 1 })
  expect(openTroubles()).toHaveLength(1)
  expect(await trouble($, { source: 'hyperliquid.positions', kind: null, at: NOW + 1 })).toBeNull()
  expect([openTroubles().length, lastGood('hyperliquid.positions'), lastGood('hyperliquid.orders')]).toEqual([0, NOW + 1, 0])
})
