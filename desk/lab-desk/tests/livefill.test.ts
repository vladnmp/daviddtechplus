// Live-like fills, room for costs, the thin market now, the unseen part without its 3 best trades and the peek note
// (hooks/livefill.ts, 1.5.6): pure, on three order books Hyperliquid answered (tests/fixtures-t.tsx).

import { expect, test } from 'claude-code/testing'
import type { Candle } from '../types'

import type { TestResult, Trade } from '../hooks/honest'
import { runningTotal } from '../hooks/honest'
import { BOOK_WAIT_MS, FILL_SIZE, FUND_LAG_MS, LIVE_NOT_HERE, NO_UNSEEN, SIZE_ALONE, bestLine, fillWords, liveLine, liveTrades, noFillLine, parseBook, peekNote, roomLine, sideTerm, sizeOf, sizeThatFits, studiedAdd, studiedFrom, thinLine, walkCost, withoutBest } from '../hooks/livefill'
import type { Book } from '../hooks/livefill'
import { BANNED, BTC_BOOK, GOLD_BOOK, TRB_BOOK } from './fixtures-t'

const bp = (x: number | null) => (x === null ? null : Math.round(x * 1e6) / 100)
const book = (raw: unknown): Book => {
  const b = parseBook(raw)
  if (!b) throw new Error('no book')
  return b
}

test('parseBook reads l2Book and gives null for anything else', () => {
  const b = book(BTC_BOOK)
  expect(b.coin).toBe('BTC')
  expect(b.mid).toBe(44822.5)
  expect(b.bids).toHaveLength(20)
  expect(b.asks).toHaveLength(20)
  expect(bp(b.half)).toBe(0.11)
  expect(bp(book(TRB_BOOK).half)).toBe(4.43)
  expect(book(GOLD_BOOK).coin).toBe('xyz:GOLD')
  // An unknown coin (null), the frozen fixtures' '[]', an empty or one-sided book, a crossed one: no book.
  for (const raw of [null, [], '[]', {}, { levels: [] }, { levels: [[], []] }, { levels: [BTC_BOOK.levels[0], []] }, { levels: [[{ px: '10', sz: '1' }], [{ px: '9', sz: '1' }]] }]) expect(parseBook(raw)).toBe(null)
})

test('walkCost: the average fill against the mid, half-spread included; null when the book is too small', () => {
  const btc = book(BTC_BOOK)
  const trb = book(TRB_BOOK)
  const gold = book(GOLD_BOOK)
  expect(bp(walkCost(btc.asks, 10_000, btc.mid))).toBe(0.11)
  expect(bp(walkCost(btc.bids, 10_000, btc.mid))).toBe(0.11)
  expect(bp(walkCost(trb.asks, 1_000, trb.mid))).toBe(5.85)
  expect(bp(walkCost(trb.bids, 1_000, trb.mid))).toBe(6.03)
  expect(bp(walkCost(trb.asks, 10_000, trb.mid))).toBe(21.84)
  expect(bp(walkCost(trb.bids, 10_000, trb.mid))).toBe(13.87)
  expect(walkCost(trb.asks, 100_000, trb.mid)).toBe(null)
  expect(walkCost(trb.bids, 100_000, trb.mid)).toBe(null)
  expect(bp(walkCost(gold.asks, 100_000, gold.mid))).toBe(0.34)
  expect(bp(walkCost(gold.bids, 100_000, gold.mid))).toBe(0.54)
  expect(sizeThatFits(trb)).toBe(10_000)
  expect(walkCost(trb.asks, 20_000, trb.mid)).toBe(null)
  expect(FILL_SIZE).toBe(10_000)
  expect(BOOK_WAIT_MS).toBe(1_500)
})

test('B13: the thin-market line from the TRB book, nothing on BTC, and a book too small said as such', () => {
  const trb = book(TRB_BOOK)
  expect(thinLine(trb, 10_000, 0.00045)).toBe('Thin market now: a $10,000 order costs about 0.18% a side, 4 times the fee, from the order book now.')
  expect(thinLine(book(BTC_BOOK), 10_000, 0.00045)).toBe('')
  // At or below the fee: nothing.
  expect(thinLine(trb, 10_000, 0.0018)).toBe('')
  expect(thinLine(trb, 1_000, 0.00045)).toBe('Thin market now: a $1,000 order costs about 0.059% a side, 1.3 times the fee, from the order book now.')
  expect(thinLine(trb, 10_000, 0)).toBe('Thin market now: a $10,000 order costs about 0.18% a side, from the order book now.')
  expect(thinLine(trb, 100_000, 0.00045)).toBe('Thin market now: a $100,000 order does not fill in the order book now (about $19,000 on the thinner side).')
  expect(noFillLine(trb, 100_000)).toBe('Live-like fills: $100,000 does not fill in the order book now (about $19,000 on the thinner side). Size 10000 fits.')
  for (const x of [thinLine(trb, 10_000, 0.00045), noFillLine(trb, 100_000), NO_UNSEEN, SIZE_ALONE, ...Object.values(LIVE_NOT_HERE)]) {
    expect(x).not.toMatch(BANNED)
    expect(x).not.toMatch(/\bbp\b|basis point/)
  }
})

test('sideTerm: against the last change adds 0.75 of the half-spread, with it takes it off, none when flat', () => {
  expect(sideTerm('buy', 101, 100, 0.001)).toBe(0.00075)
  expect(sideTerm('buy', 100, 101, 0.001)).toBe(-0.00075)
  expect(sideTerm('sell', 100, 101, 0.001)).toBe(0.00075)
  expect(sideTerm('sell', 101, 100, 0.001)).toBe(-0.00075)
  expect(sideTerm('buy', 100, 100, 0.001)).toBe(0)
})

const H = 3_600_000
const T0 = Date.UTC(2026, 10, 1)
/** Hourly candles: closes as given. */
const candles = (closes: number[]): Candle[] => closes.map((c, k) => ({ t: T0 + k * H, o: c, h: c + 1, l: c - 1, c, v: 1 }))
const trade = (i: number, j: number, ret: number, extra: Partial<Trade> = {}): Trade => ({ i, j, t: T0 + i * H, t2: T0 + j * H, ret, gross: ret, funding: 0, ...extra })

test('liveTrades: each fill pays its own side of the book, the side-of-book term at a close, never under a quarter of the half-spread', () => {
  const trb = book(TRB_BOOK)
  const ask = walkCost(trb.asks, 10_000, trb.mid) as number
  const bid = walkCost(trb.bids, 10_000, trb.mid) as number
  // Entry at candle 2 after a down-tick (a long buys against it), exit at candle 4 after an up-tick (a long sells against it).
  const cs = candles([100, 101, 100, 100, 101, 101])
  const long = liveTrades([trade(2, 4, 0.01)], cs, [], trb, 10_000, 'long')
  const costIn = ask + 0.75 * trb.half
  const costOut = bid + 0.75 * trb.half
  expect(long?.trades[0]?.ret).toBe(0.01 - costIn - costOut)
  expect(long?.cost).toBe((costIn + costOut) / 2)
  // A short enters on the bids and leaves on the asks; a stop inside the candle pays no side-of-book term.
  const short = liveTrades([trade(2, 4, 0.01, { why: 'stop', px: 100 })], cs, [], trb, 10_000, 'short')
  expect(short?.trades[0]?.ret).toBe(0.01 - (bid - 0.75 * trb.half) - ask)
  // Where the term would make a fill cost less than a quarter of the half-spread, it is held there (a book whose walk
  // is 0.1% with a half-spread said as 0.4%): never a gain.
  const wide: Book = { coin: 'X', time: 0, bids: [{ px: 99.9, sz: 1000 }], asks: [{ px: 100.1, sz: 1000 }], mid: 100, half: 0.004 }
  const held = liveTrades([trade(1, 2, 0)], candles([100, 101, 102]), [], wide, 1_000, 'long')
  expect(held?.trades[0]?.ret).toBe(0 - 0 + -0 - 0.25 * 0.004 - ((walkCost(wide.bids, 1_000, 100) as number) + 0.75 * 0.004))
  // Too small a book: null.
  expect(liveTrades([trade(1, 2, 0)], candles([100, 101, 102]), [], trb, 100_000, 'long')).toBe(null)
})

test('L5-3: live-like funding counts from 1 s after the entry close to 1 s after the exit close', () => {
  const cs = candles([100, 100, 100, 100, 100, 100])
  // Entry at the close of candle 1 (T0 + 2h), exit at the close of candle 3 (T0 + 4h).
  const t = trade(1, 3, 0.01, { funding: -0.0003 })
  const entryClose = T0 + 2 * H
  const exitClose = T0 + 4 * H
  // Plain times on both sides of 1 s, so another lag counts other payments.
  expect(FUND_LAG_MS).toBe(1_000)
  const funding = [
    { t: entryClose + 900, rate: 0.0001 },
    { t: entryClose + 1_100, rate: 0.001 },
    { t: entryClose + H, rate: 0.0002 },
    { t: exitClose + 900, rate: 0.0004 },
    { t: exitClose + 1_100, rate: 0.01 },
  ]
  const live = liveTrades([t], cs, funding, book(BTC_BOOK), 10_000, 'long')
  // The first payment is before the live entry and the last after the live exit; the three between are counted.
  expect(live?.trades[0]?.funding).toBe(-(0.001 + 0.0002 + 0.0004))
  const cost = (live?.cost ?? 0) * 2
  expect(Math.abs((live?.trades[0]?.ret ?? 0) - (0.01 + 0.0003 - 0.0016 - cost))).toBeLessThan(1e-15)
})

test('liveLine says how much worse a side and the unseen part both ways', () => {
  const part = (total: number, n = 40) => ({ trades: [], n, winShare: 0.5, avg: 0, total, maxDrawdown: 0, hold: 3, tStat: 0 })
  expect(liveLine(part(0.021), part(0.017), 0.00011, 10_000)).toBe('Live-like fills, 0.011% a side worse (order book now, $10,000): unseen +1.7% instead of +2.1%.')
  expect(liveLine(part(0.004), part(-0.012), 0.0000004, 1_000)).toBe('Live-like fills, under 0.001% a side worse (order book now, $1,000): unseen -1.2% instead of +0.4%.')
  // Under 10 unseen trades the test holds its numbers back, and so does this line; from 10 on it says them.
  expect(liveLine(part(0.16, 9), part(0.14, 9), 0.00179, 10_000)).toBe('Live-like fills, 0.179% a side worse (order book now, $10,000); under 10 unseen trades, no numbers.')
  expect(liveLine(part(0.16, 1), part(0.14, 1), 0.00179, 10_000)).not.toMatch(/14|16/)
  expect(liveLine(part(0.16, 10), part(0.14, 10), 0.00179, 10_000)).toBe('Live-like fills, 0.179% a side worse (order book now, $10,000): unseen +14.0% instead of +16.0%.')
})

/** A test result with these trade results, seen and unseen. */
const result = (seen: number[], unseen: number[], extra: Partial<TestResult> = {}): TestResult =>
  ({ seen: { trades: seen.map((r, k) => trade(k, k + 1, r)), n: seen.length }, unseen: { trades: unseen.map((r, k) => trade(k, k + 1, r)), n: unseen.length }, ...extra }) as unknown as TestResult

test('B12: room for costs over all trades, halved; left out at or below zero and with no verdict', () => {
  expect(roomLine(result(Array(13).fill(0.00024), Array(30).fill(0.00024)))).toBe('Room for costs on top of the fee: 0.012% a side across all 43 trades.')
  expect(roomLine(result(Array(13).fill(0.00024), Array(30).fill(-0.00024)))).toBe('')
  expect(roomLine(result(Array(13).fill(0), Array(30).fill(0)))).toBe('')
  // Under 30 unseen trades the luck check gives no verdict: no line.
  expect(roomLine(result(Array(40).fill(0.001), Array(29).fill(0.001)))).toBe('')
  expect(roomLine(result(Array(13).fill(0.00024), Array(30).fill(0.00024), { needs: { warm: 1, candles: 1, read: 1 } }))).toBe('')
  expect(roomLine(result(Array(1000).fill(0.0000001), Array(300).fill(0.0000001)))).toBe('Room for costs on top of the fee: under 0.001% a side across all 1,300 trades.')
})

test('D1: without the 3 best trades, the rest compounded in their own order; none under 30 trades', () => {
  const rets = Array.from({ length: 40 }, (_, k) => (k % 5 === 0 ? 0.03 : -0.001 * (k % 3)))
  rets[7] = 0.05
  const ts = rets.map((r, k) => trade(k, k + 1, r))
  const best = withoutBest(ts)
  // The 3 highest: 0.05 and the first two 0.03s (indexes 7, 0, 5); the rest compounded in order.
  const left = new Set([7, 0, 5])
  let rest = 1
  let all = 1
  rets.forEach((r, k) => {
    all = runningTotal(all, r)
    if (!left.has(k)) rest = runningTotal(rest, r)
  })
  expect(best).toEqual({ without: rest - 1, with: all - 1 })
  expect(bestLine({ without: -0.012, with: 0.043 })).toBe('Without its 3 best trades: -1.2% all together (with them +4.3%).')
  expect(bestLine({ without: 0.0049, with: 0.051 })).toBe('Without its 3 best trades: +0.5% all together (with them +5.1%).')
  expect(withoutBest(ts.slice(0, 29))).toBe(null)
  expect(bestLine({ without: -0.012, with: 0.043 })).not.toMatch(BANNED)
})

test('fillWords takes "fill live" and "size" out anywhere; a malformed one stays for the stray-word guard', () => {
  expect(fillWords('rsi < 30 exit rsi > 50 on 1h fill live size 1000')).toEqual({ text: 'rsi < 30 exit rsi > 50 on 1h', fill: 'live', size: 1000 })
  expect(fillWords('rsi < 30 exit rsi > 50 fill live on gold 1h')).toEqual({ text: 'rsi < 30 exit rsi > 50 on gold 1h', fill: 'live' })
  expect(fillWords('rsi < 30 size $25,000 exit rsi > 50 fill close')).toEqual({ text: 'rsi < 30 exit rsi > 50', fill: 'close', size: 25_000 })
  expect(fillWords('rsi < 30 exit rsi > 50 size 10k')).toEqual({ text: 'rsi < 30 exit rsi > 50', size: 10_000 })
  expect(fillWords('rsi < 30 exit rsi > 50 FILL LIVE.')).toEqual({ text: 'rsi < 30 exit rsi > 50 .', fill: 'live' })
  // A comma next to the words goes with them; one inside an across list or a formula stays.
  for (const s of ['rsi < 30 hold 3, fill live, size 1,000', 'rsi < 30 hold 3 fill live, size 1000', 'rsi < 30, size 1000, hold 3, fill live', 'rsi < 30 hold 3 fill live,size 1000', 'rsi < 30 fill live , size 1000 , hold 3']) expect(fillWords(s)).toEqual({ text: 'rsi < 30 hold 3', fill: 'live', size: 1000 })
  expect(fillWords('rsi < 30 across btc, eth, size 5000')).toEqual({ text: 'rsi < 30 across btc, eth', size: 5000 })
  expect(fillWords('ta.ema(close, 20) > close hold 3, fill live')).toEqual({ text: 'ta.ema(close, 20) > close hold 3', fill: 'live' })
  for (const s of ['rsi < 30 exit rsi > 50', 'rsi < 30, exit rsi > 50', 'rsi < 30 size 1,000abc', 'rsi < 30 exit rsi > 50 size abc', 'rsi < 30 exit rsi > 50 fill fast', 'rsi < 30 exit rsi > 50 fill']) expect(fillWords(s)).toEqual({ text: s })
  expect(sizeOf(undefined)).toBe(null)
  expect(sizeOf(2500)).toBe(2500)
  expect(sizeOf('$1,000')).toBe(1000)
  for (const v of [0, -5, 'abc', Number.NaN, 0.5]) expect(sizeOf(v)).toBe('bad')
})

test('D2: the studies kept per coin and interval, capped, the newest same condition replacing the older; the note only when it read into the unseen part', () => {
  let s = studiedFrom(undefined)
  for (let k = 0; k < 25; k++) s = studiedAdd(s, 'BTC 1h', { c: `rsi < ${k}`, t: 1000 + k, at: 2000 + k })
  expect(s['BTC 1h']).toHaveLength(20)
  expect(s['BTC 1h']?.[0]?.c).toBe('rsi < 5')
  s = studiedAdd(s, 'BTC 1h', { c: 'rsi < 10', t: 5000, at: 6000 })
  expect(s['BTC 1h']?.filter(x => x.c === 'rsi < 10')).toEqual([{ c: 'rsi < 10', t: 5000, at: 6000 }])
  for (let k = 0; k < 35; k++) s = studiedAdd(s, `C${k} 1h`, { c: 'rsi < 30', t: 1, at: 10_000 + k })
  expect(Object.keys(s)).toHaveLength(30)
  expect(s['BTC 1h']).toBe(undefined)
  expect(studiedFrom({ 'BTC 1h': [{ c: 'rsi < 30', t: 1, at: 2 }, { c: 5 }], bad: 'x' })).toEqual({ 'BTC 1h': [{ c: 'rsi < 30', t: 1, at: 2 }] })
  const at = Date.UTC(2026, 11, 12, 9)
  const kept = studiedAdd({}, 'BTC 1h', { c: 'rsi < 30', t: 500, at })
  expect(peekNote(kept, 'BTC 1h', 'rsi < 30', 400, 'BTC 1h', 'rsi < 30')).toBe('On 12 Dec you studied what came after rsi < 30 on BTC 1h, the unseen part included.')
  expect(peekNote(kept, 'BTC 1h', 'rsi < 30', 501, 'BTC 1h', 'rsi < 30')).toBe('')
  expect(peekNote(kept, 'BTC 4h', 'rsi < 30', 400, 'BTC 4h', 'rsi < 30')).toBe('')
  expect(peekNote(kept, 'BTC 1h', 'rsi < 40', 400, 'BTC 1h', 'rsi < 40')).toBe('')
})
