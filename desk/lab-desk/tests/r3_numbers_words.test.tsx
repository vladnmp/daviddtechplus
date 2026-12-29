// Review round 3, numbers and plain words: /lab-after counts cases only once its averages have settled (no NaN on a
// young coin, and a plain reply when nothing can be counted yet), a chance just over 5% never reads "about 5%", the
// Workshop's result.json lists only the versions that ran, "1 candle" is singular, a rule with "close" keeps its
// suggestion, no "0x…" is suggested, "price is over 125k" is a price alert, and "already on the chart" is said once.

import type { On } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'

import type { Candle, Market } from '../types'
import { parseAlert } from '../hooks/alerts'
import { chanceText, seededRandom } from '../hooks/honest'
import { afterStudy, afterText, parseCondition } from '../hooks/history'
import { changeList } from '../hooks/indicators'
import { nextSuggestion } from '../hooks/tour'
import { NOW, engine, typed } from './fixtures'

const H = 3_600_000
function walk(n: number, seed: number, vol = 0.01): Candle[] {
  const rand = seededRandom(seed)
  const out: Candle[] = []
  let p = 100
  for (let i = 0; i < n; i++) {
    const o = p
    const z = Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand())
    p *= 1 + vol * z
    out.push({ t: NOW - (n - i) * H, o, h: Math.max(o, p), l: Math.min(o, p), c: p, v: 1 })
  }
  return out
}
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
function folders(on: On): Map<string, string> {
  const m = new Map<string, string>()
  const key = (p: string) => p.split(String.fromCharCode(92)).join('/')
  on('process.hookEnv', () => ({ value: { CLAUDE_PLUGIN_DATA: '/data/lab-desk' } }))
  on('fs.write', (_, e) => {
    m.set(key(e.path), e.text)
    return { value: undefined }
  })
  on('fs.read', (_, e, next) => {
    const got = m.get(key(e.path))
    if (got !== undefined) return { value: got }
    if (key(e.path).startsWith('/data/')) throw new Error(`read ${e.path} failed: ENOENT`)
    return next(e)
  })
  return m
}
const rowsOf = (c: readonly Candle[], coin: string) => c.map(k => ({ t: k.t, T: k.t + H - 1, s: coin, i: '1h', o: String(k.o), c: String(k.c), h: String(k.h), l: String(k.l), v: '1', n: 1 }))
const fileOf = (m: Map<string, string>, end: string) => [...m.entries()].find(([k]) => k.endsWith(end))?.[1] ?? ''
const ctx = (coin: string, price: number) => ({ coin, price, prevDay: price, funding: null, openInterest: null, dayVolume: null })
const market: Market = { at: 0, coins: { BTC: ctx('BTC', 97123), SOL: ctx('SOL', 180) } }

test('/lab-after counts cases only from the date it names, never prints NaN, and says "1 candle"', () => {
  for (const [n, ahead] of [[131, 2], [600, 10]] as const) {
    const cs = walk(n, 8)
    const c = parseCondition('rsi < 45')
    if ('error' in c) throw new Error(c.error)
    const a = afterStudy(c, cs, ahead)
    expect(a.cases.filter(x => x.t < a.from).length).toBe(0)
    expect(afterText(c, 'BTC', '1h', ahead, a, 0)).not.toContain('NaN')
  }
  const c = parseCondition('close > sma 20')
  if ('error' in c) throw new Error(c.error)
  expect(afterText(c, 'X', '1h', 1, afterStudy(c, walk(300, 3), 1), 0)).not.toMatch(/ 1 candles /)
})

test('a young coin: its averages need more candles, said with a working Next line and the source', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { candles: coin => rowsOf(walk(131, 8), coin) })
  mock.clock(on, { now: NOW })
  memStore(on)
  on('ui.toast', () => ({ value: undefined }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const text = (await $.command.run(typed('lab-after', 'rsi < 45 ahead 2'))).text ?? ''
  expect(text).not.toContain('NaN')
  expect(text).toMatch(/^History: BTC 1h, rsi < 45: its averages take 140 candles to settle and 131 closed candles were read/)
  expect(nextSuggestion(text)).toBe('/lab-after BTC rsi < 45 on 15m')
  expect(text.match(/^Next: /gm)?.length).toBe(1)
  expect(text).toMatch(/\nMarket data: Hyperliquid public API$/)
})

test('a chance over the 5% bar never reads "about 5%"', () => {
  expect(chanceText(0.054973)).toBe('just over 5%')
  expect(chanceText(101 / 2001)).toBe('just over 5%')
  expect(chanceText(0.045977)).toBe('about 5%')
  expect(chanceText(0.05)).toBe('about 5%')
  expect(chanceText(0.03)).toBe('about 3%')
  expect(chanceText(0.06)).toBe('about 6%')
})

test('result.json lists only the versions that ran, as the card says', { timeoutMs: 180_000 }, async ($, on) => {
  engine(on, { candles: coin => rowsOf(walk(700, coin.length * 7 + 3), coin) })
  mock.clock(on, { now: NOW })
  memStore(on)
  const files = folders(on)
  await $.session.start({ cwd: '/work', surface: 'terminal', isInteractive: true })
  const call = async (input: Record<string, unknown>) => String((await $.tool.call({ tool: 'mcp__lab-desk__chart_workshop', ...input } as never)).result ?? '')
  await call({ action: 'card', name: 'slow', rule: 'close > ema 100 hold 10', coin: 'BTC', interval: '1h', deep: false })
  const text = await call({ action: 'run', name: 'slow' })
  const ran = Number(/^Tested: (\d+) of the 25 versions/m.exec(text)?.[1])
  expect(ran).toBe(15)
  const json = JSON.parse(fileOf(files, 'workshop/slow/result.json')) as { tested: string[] }
  expect(json.tested.length).toBe(ran)
  expect(json.tested).not.toContain('close > ema 110 hold 10')
})

test('a rule with "close" keeps its Next suggestion', () => {
  expect(nextSuggestion('Next: /lab-test close > ema 20 hold 10 on 1h turns it into a test with fees and funding, or /lab-like finds moments like now.')).toBe('/lab-test close > ema 20 hold 10 on 1h')
  expect(nextSuggestion('x\nNext: /lab-watch off hides it.')).toBeNull()
})

test('a price said with "price" or a verb is a price alert with no filler note; an unknown first word is still said', () => {
  expect(parseAlert('price is over 125k', market, 'BTC', 1)).toEqual({ coin: 'BTC', dir: 'above', price: 125000, note: '', at: 1 })
  expect(parseAlert('BTC goes above 126000', market, null, 1)).toEqual({ coin: 'BTC', dir: 'above', price: 126000, note: '', at: 1 })
  const tell = parseAlert('tell me when btc hits 70k', market, null, 1)
  expect('error' in tell ? tell.error : '').toMatch(/^No Hyperliquid perp named tell\./)
})

test('the same indicator twice, already on the chart, is said once', () => {
  expect(changeList(['ema 20'], { add: ['ema20', 'ema 20'] }).notes).toEqual(['EMA 20 is already on the chart.'])
  expect(changeList(['ema 20', 'ema 50'], { add: ['trend', 'ema 50'] }).notes.filter(n => /already/.test(n))).toEqual(['EMA 50 is already on the chart.'])
})

test('no 0x… suggestion from /lab-trades; "price is over" sets the alert at the command', { timeoutMs: 20000 }, async ($, on) => {
  const suggested: string[] = []
  on('prompt.suggest', (_, e) => {
    suggested.push(e.text)
    return { isShown: true }
  })
  engine(on)
  const clock = mock.clock(on, { now: NOW })
  memStore(on)
  on('ui.toast', () => ({ value: undefined }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const rv = (await $.command.run(typed('lab-trades', 'review'))).text ?? ''
  expect(rv).toMatch(/Type \/lab-trades and your public Hyperliquid address, then \/lab-trades review\.\nNext: \/lab-trades$/)
  expect(nextSuggestion(rv) ?? '').not.toContain('0x…')
  const none = (await $.command.run(typed('lab-trades', `0x${'a'.repeat(40)}`))).text ?? ''
  expect(none).toMatch(/^No perp trades for /)
  expect(nextSuggestion(none) ?? '').not.toContain('0x…')
  await clock.advance(2000)
  expect(suggested.filter(s => s.includes('0x…'))).toEqual([])
  expect((await $.command.run(typed('lab-alert', 'price is over 125k'))).text).toMatch(/^Alert set: BTC above 125,000\. /)
})
