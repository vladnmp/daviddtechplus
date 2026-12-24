// The hooks' side of the chart moved by hand, by itself (hooks/hand.ts): what the module is handed, the member's AI's
// words as moves, and the line under the pickers.
import { expect, test } from 'claude-code/testing'

import type { Candle, Mark } from '../types'
import type { Study } from '../hooks/indicators'
import type { PictureNumbers } from '../hooks/svg'
import { HAND_NONE, OLDER_FAILED, answerOf, feedOf, freshHand, handOn, hintAfter, linesOf, moveOf, movesAt, offSide, pitchAt, rowForms, tradesOf, zoomBy } from '../hooks/hand'
import type { FeedIn } from '../hooks/hand'
import { barLimits } from '../hooks/dragview'

const H = 3_600_000
const T0 = Date.UTC(2026, 10, 1)
const bars = (n: number): Candle[] => Array.from({ length: n }, (_, i) => ({ t: T0 + i * H, o: 100 + i, h: 103 + i, l: 98 + i, c: 101 + i, v: 5 }))
const numbers: PictureNumbers = { w: 1000, h: 500, right: 900, top: 28, foot: 474, base: 474, lo: 90, hi: 700, lows: [], lines: [{ id: 'ema 5', name: 'EMA 5', pane: 0, inks: ['#aa0000'], isHist: [false] }], flat: [] }
const line = (cs: readonly Candle[]): Study => ({ id: 'ema 5', label: 'EMA 5', pane: 'price', series: [{ name: 'EMA', values: cs.map(c => c.c) }] }) as unknown as Study
const ink = { text: '#ddd', up: '#0f0', down: '#f00' } as unknown as FeedIn['ink']
const given = (all: Candle[], more: Partial<FeedIn> = {}): FeedIn => ({ id: 'BTC|1h', key: 'hand-1', interval: '1h', all, step: H, end: all.length - 1, across: 90, ahead: 0, gap: null, isFree: false, numbers, studies: [line(all)], marks: [], fan: null, ink, isLoading: false, hasOlder: true, seq: 1, shown: 0, ...more })

test('the module gets all candles around the view once, then only the newest, and all again when a line, the chart or the module is another one', () => {
  const mem = freshHand()
  const all = bars(400)
  const first = feedOf(mem, given(all))
  expect(first.cut?.o.length).toBe(400)
  expect(first.older).toBe('more')
  expect(first.at).toMatchObject({ gap: 0, bars: 90, isNow: true })
  expect(feedOf(mem, given(all)).cut?.o.length).toBe(2)
  // Three candles later: those, and the one that was still open.
  const later = bars(403)
  expect(feedOf(mem, given(later)).cut?.o.length).toBe(4)
  expect(feedOf(mem, given(later, { key: 'hand-2' })).cut?.o.length).toBe(403)
  expect(feedOf(mem, given(later, { key: 'hand-2', id: 'ETH|1h' })).cut?.o.length).toBe(403)
  expect(feedOf(mem, given(later, { key: 'hand-2', id: 'ETH|1h', studies: [] })).lines).toEqual([])
  // Older candles than the ones it has are around the view: all of them again.
  mem.sent = null
  const far = bars(4000)
  const back = feedOf(mem, given(far, { end: 3999 }))
  const from = back.cut?.o.length ?? 0
  expect(from).toBeLessThan(3000)
  expect(feedOf(mem, given(far, { end: 400, gap: 0 })).cut?.o.length ?? 0).toBeGreaterThan(300)
  // Its own question: the candles around its place, under the question's number, nothing of the picture.
  const answer = answerOf(mem, { q: 7, end: far[600]?.t ?? 0, bars: 90 }, { id: 'BTC|1h', all: far, step: H, studies: [line(far)], isLoading: true, hasOlder: true })
  expect(answer).toMatchObject({ f: -7, q: 7, part: true })
  expect(answer.geo).toBe(undefined)
  expect(answer.lines?.length).toBe(1)
})

test('a Supertrend goes over as one line a side, a histogram as one', () => {
  const st = { id: 'st', side: [1, 1, -1], series: [{ name: 'x', values: [10, 11, 12] }] } as unknown as Study
  const macd = { id: 'macd', series: [{ name: 'h', values: [1, 2, 3] }, { name: 'l', values: [4, 5, 6] }] } as unknown as Study
  const got = linesOf([{ id: 'st', name: 'Supertrend', pane: 0, inks: ['#1'], isHist: [false], sides: ['#up', '#dn'] }, { id: 'macd', name: 'MACD', pane: 1, inks: ['#a', '#b'], isHist: [true, false] }, { id: 'gone', name: 'gone', pane: 0, inks: ['#c'], isHist: [false] }], [macd, st])
  expect(got.map(g => [g.line.name, g.line.pane, g.line.ink, g.line.hist, g.values])).toEqual([
    ['Supertrend', 0, '#up', undefined, [10, 11, null]],
    ['Supertrend', 0, '#dn', undefined, [null, null, 12]],
    ['MACD', 1, '#a', true, [1, 2, 3]],
    ['MACD', 1, '#b', undefined, [4, 5, 6]],
  ])
})

test('arrows have their trade\'s result as colour, also the older ones kept without prices; the nearest 140 go over', () => {
  const pin = (k: number, label: string, own = '#8bc34a'): Mark => ({ coin: 'BTC', kind: 'pin', price: 0, t: T0 + k * H, dir: 'up', label, ink: own }) as unknown as Mark
  const span: Mark = { coin: 'BTC', kind: 'span', price: 0, t: T0 + 50 * H, t2: T0 + 52 * H, label: '', ink: '#8bc34a', trade: 'won', info: { no: 3, of: 3, side: 'long', entry: 100, exit: 101, ret: 0.01, how: 'closed after 2 candles' } } as unknown as Mark
  const view = { from: T0, to: T0 + 90 * H }
  const got = tradesOf([pin(10, '−0.3%'), pin(20, '+1.2%'), pin(30, 'x2'), pin(40, 'my own', '#123456'), pin(50, '+1.0%'), span], view, '#plain', '#up', '#down', false)
  expect(got.map(t => t.ink)).toEqual(['#down', '#up', '#8bc34a', '#123456', '#up'])
  expect(got.filter(t => t.say).length).toBe(1)
  expect(got[4]).toMatchObject({ to: T0 + 52 * H, up: true })
  const many = tradesOf(Array.from({ length: 400 }, (_, k) => pin(k, '')), { from: T0 + 300 * H, to: T0 + 390 * H }, '#p', '#u', '#d', false)
  expect(many.length).toBe(140)
  expect(many.at(-1)?.t).toBe(T0 + 399 * H)
})

test('the words of the chart tool\'s view as moves', () => {
  const word = (w: string) => moveOf(w)
  for (const k of ['earlier', 'later', 'zoom in', 'zoom out', 'auto', 'fit'] as const) expect(word(` ${k.toUpperCase()} `)).toEqual({ k })
  expect(word('120 candles')).toEqual({ k: 'bars', n: 120 })
  expect(word('1,200 bars')).toEqual({ k: 'bars', n: 1200 })
  expect(word('prices 61,000 to 58000')).toEqual({ k: 'prices', lo: 58_000, hi: 61_000 })
  expect(word('price 1.05-1.10')).toEqual({ k: 'prices', lo: 1.05, hi: 1.1 })
  expect(word('2026-12-14T16:00')).toEqual({ k: 'end', t: Date.UTC(2026, 11, 14, 16) })
  expect(word('2026-12-14 16:00Z')).toEqual({ k: 'end', t: Date.UTC(2026, 11, 14, 16) })
  expect(word('2026-12-14T16:00+02:00')).toEqual({ k: 'end', t: Date.UTC(2026, 11, 14, 14) })
  expect(word('2026-12-14')).toEqual({ k: 'end', t: Date.UTC(2026, 11, 15) - 1, isDay: true })
  for (const w of ['', 'now', 'sideways', '0 candles', 'candles', 'prices 5 to 5', 'prices a to b', '2026-13-40', '14 Dec', 'last monday']) expect(word(w)).toBe(null)
})

test('the width in words keeps to the hand\'s own limits, and − or + at the end of them says there is no further', () => {
  const [least, most] = barLimits(929)
  expect(929 / pitchAt(929, 90)).toBeLessThan(90.01)
  expect(929 / pitchAt(929, 100_000)).toBeLessThan(most + 0.5)
  expect(929 / pitchAt(929, 1)).toBeGreaterThan(least - 0.5)
  let across = 90
  let k = 0
  for (; k < 40; k++) {
    const p = zoomBy(929, across, 1)
    if (p === null) break
    across = 929 / p
  }
  expect(k).toBeLessThan(12)
  expect(zoomBy(929, across, 1)).toBe(null)
  expect(zoomBy(929, across, -1)).not.toBe(null)
})

test('room and prices belong to their own chart, the width goes along; the row says the place, else the next thing to try', () => {
  const h = { of: 'BTC|1h', gap: 4, lo: 1, hi: 2, pitch: 7, turn: 3, n: 9 }
  expect(handOn(h, 'BTC', '1h')).toBe(h)
  expect(handOn(h, 'BTC', '4h')).toEqual({ of: 'BTC|4h', gap: null, lo: null, hi: null, pitch: 7, turn: 3, n: 9 })
  expect(handOn(null, 'BTC', '4h')).toEqual({ ...HAND_NONE, of: 'BTC|4h' })
  expect(rowForms(T0, false, T0 + 40 * H, 0, false)[0]).toMatch(/^Looking back: 1 Nov 00:00 UTC$/)
  expect(rowForms(T0, true, T0 + 40 * H, 0, false)[0]).not.toContain('UTC')
  expect(rowForms(null, false, T0, 0, true)[0]).toBe(OLDER_FAILED)
  const shown = [0, 1, 2, 9].map(k => rowForms(null, false, T0, k, false)[0])
  expect(new Set(shown).size).toBe(3)
  expect(shown.every(s => (s ?? '').length <= 50)).toBe(true)
  expect([hintAfter(0, 'drag'), hintAfter(0, 'zoom'), hintAfter(1, 'auto'), hintAfter(2, 'drag'), hintAfter(0, 'now')]).toEqual([1, 2, 2, 2, 0])
})

test('a drawing of the pane that began before the hand let go says the place it shows, not the one told meanwhile', () => {
  const mem = freshHand()
  expect(movesAt(mem, 'a', { seq: 1, place: null })).toBe(1)
  // The hand's own place 'b' is written while a drawing of 'a' is under way.
  const began = { seq: mem.seq, place: mem.place }
  mem.isTaking = true
  expect(movesAt(mem, 'b', began)).toBe(1)
  Object.assign(mem, { place: 'b', isTaking: false, shown: 500 })
  expect(movesAt(mem, 'a', began)).toBe(1)
  expect(mem.place).toBe('b')
  const old = feedOf(mem, given(bars(400), { seq: began.seq, shown: 0 }))
  expect([old.seq, old.shown]).toEqual([1, 0])
  // The next one is of the new place, and no move of the desk's was counted.
  expect(movesAt(mem, 'b', { seq: mem.seq, place: mem.place })).toBe(1)
  // The desk's own move is counted once, however many drawings are under way.
  const next = { seq: mem.seq, place: mem.place }
  expect(movesAt(mem, 'c', next)).toBe(2)
  expect(movesAt(mem, 'c', next)).toBe(2)
  expect(movesAt(mem, 'b', next)).toBe(1)
  expect(mem.seq).toBe(2)
})

test('an old chart says so in the row, also when the older candles could not be read', () => {
  const at = Date.UTC(2026, 10, 3, 14)
  for (const form of rowForms(at, false, T0, 2, true).filter(f => f !== '')) expect(form).toContain('14:00')
  expect(rowForms(at, false, T0, 2, true)[0]).toContain(OLDER_FAILED)
  expect(rowForms(null, false, T0, 2, true)[0]).toBe(OLDER_FAILED)
})

test('a chart pulled empty: the row says where the candles went and what brings them back, in every length', () => {
  const c = (l: number, h: number) => ({ t: T0, o: l, h, l, c: h, v: 1 })
  expect(offSide([c(10, 20), c(12, 22)], 30, 40)).toBe('below')
  expect(offSide([c(50, 60)], 30, 40)).toBe('above')
  expect(offSide([c(10, 20), c(50, 60)], 30, 40)).toBe('outside')
  // One candle that touches the prices shown is enough, and prices that fit by themselves are never empty.
  expect(offSide([c(10, 30), c(50, 60)], 30, 40)).toBe(null)
  expect(offSide([c(10, 20)], null, null)).toBe(null)
  expect(offSide([], 30, 40)).toBe(null)
  expect(rowForms(T0, false, T0 + 40 * H, 0, true, 'below')[0]).toBe('Looking back: 1 Nov 00:00 UTC. The candles are below these prices. Press Auto.')
  expect(rowForms(null, false, T0, 0, true, 'above')[0]).toBe('The candles are above these prices. Press Auto.')
  for (const form of rowForms(T0, true, T0, 2, false, 'outside').filter(f => f !== '')) expect(form).toContain('Press Auto.')
})
