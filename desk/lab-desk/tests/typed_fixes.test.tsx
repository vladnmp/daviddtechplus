// Typed commands with odd input: one line per limit, an indicator already there is said, an unknown coin shows both
// kinds of alert, /lab-test help and a stray "hold" say what to type, and a long watchlist names what it left out.

import { expect, mock, test } from 'claude-code/testing'

import type { On } from 'claude-code'

import type { Market } from '../types'
import { parseAlert } from '../hooks/alerts'
import { changeList } from '../hooks/indicators'
import { NOW, engine, typed } from './fixtures'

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

const ctx = (coin: string, price: number) => ({ coin, price, prevDay: price, funding: null, openInterest: null, dayVolume: null })
const market: Market = { at: 0, coins: { BTC: ctx('BTC', 60000), SOL: ctx('SOL', 180) } }

test('several indicators stopped by one limit: one line, not one each', () => {
  const panes = changeList(['rsi 14', 'macd 12 26 9'], { add: ['adx', 'stoch', 'obv'] })
  expect(panes.notes).toEqual(['Two lower panes at most, so ADX 14 14, Stoch 14 1 3 and OBV were not added; remove RSI 14 or MACD 12 26 9 to make room.'])
  const one = changeList(['rsi 14', 'macd 12 26 9'], { add: ['adx'] })
  expect(one.notes).toEqual(['Two lower panes at most; remove RSI 14 or MACD 12 26 9 to add ADX 14 14.'])
  const full = changeList(['sma 1', 'sma 2', 'sma 3', 'sma 4', 'sma 5', 'sma 6'], { add: ['ema 10', 'ema 20'] })
  expect(full.notes).toEqual(['The chart holds 6 indicators at most, so EMA 10 and EMA 20 were not added; remove one to make room.'])
})

test('an indicator already on the chart is said; the same one twice in one go, or a set, is not', () => {
  expect(changeList(['ema 20'], { add: ['ema20'] }).notes).toEqual(['EMA 20 is already on the chart.'])
  expect(changeList([], { add: ['ema 20', 'ema 20'] }).notes).toEqual([])
  expect(changeList(['ema 20', 'ema 50'], { add: ['trend'] }).notes.filter(n => /already/.test(n))).toEqual([])
})

test('an alert on a coin it does not know shows both kinds of alert', () => {
  expect(parseAlert('NOPE 5', market, null, 1)).toEqual({ error: 'No Hyperliquid perp named NOPE. E.g. /lab-alert BTC above 65000, or /lab-alert SOL rsi < 30.' })
  const tell = parseAlert('tell me when btc hits 70k', market, null, 1)
  expect('error' in tell ? tell.error : '').toMatch(/^No Hyperliquid perp named tell\. E\.g\. /)
})

test('typed: /lab-test help, a stray hold or across, a wrong wallet and a long watchlist say what to type', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { mainExtra: ['DOGE', 'AVAX', 'XRP', 'LINK'].map(name => ({ name, markPx: '10', prevDayPx: '9.9' })) })
  mock.clock(on, { now: NOW })
  memStore(on)
  on('ui.toast', () => ({ value: undefined }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const run = async (c: string, a: string) => (await $.command.run(typed(c, a))).text ?? ''
  expect(await run('lab-test', 'help')).toMatch(/^Try: \/lab-test rsi < 30 exit rsi > 50/)
  expect(await run('lab-test', 'rsi < 30 hold abc')).toBe('Test: "hold" takes a number of candles, e.g. hold 10.\nNext: /lab-test rsi < 30 exit rsi > 50 hold 10')
  expect(await run('lab-test', 'rsi < 30 across')).toMatch(/^Test: "across" takes 2 to 5 coins at the end, e\.g\. across BTC ETH SOL\./)
  expect(await run('lab-test', 'rsi < 30 exit rsi > 50 fee')).toMatch(/^Test: "fee" takes a % a side/)
  expect(await run('lab-trades', '0x123')).toBe('That is not a wallet address (0x and 40 letters or digits). Type /lab-trades and your public Hyperliquid address.\nNext: /lab-trades')
  const w = await run('lab-watch', 'BTC ETH SOL HYPE BTC DOGE AVAX XRP LINK')
  expect(w).toMatch(/^Watchlist above the prompt: BTC, ETH, SOL, HYPE, DOGE, AVAX /)
  expect(w).toContain(' 6 at most, so XRP, LINK were left out.')
  expect(await run('lab-watch', 'BTC ETH')).not.toMatch(/left out/)
  await run('lab-watch', 'off')
})
