// Review round 3 (part b): markets while the markets read is down, the words around them, one Next line per reply.
import { expect, mock, test } from 'claude-code/testing'

import type { On } from 'claude-code'

import type { Market, PriceAlert } from '../types'
import { parseAlert, parseWhenAlert } from '../hooks/alerts'
import { MARKETS_AWAITED, awaitedNames, marketAwaited, marketWords } from '../hooks/markets'
import { CHART_TOOL_NAME, LOOK_TOOL_NAME } from '../hooks/register'
import { BAND, NOW, engine, typed } from './fixtures'

/** $.store, readable by the test. */
function world(on: On, start: Record<string, unknown> = {}) {
  const store = new Map(Object.entries(start))
  on('store.get', (_, e) => ({ value: store.get(e.key) }))
  on('store.set', (_, e) => {
    store.set(e.key, e.value)
    return { value: undefined }
  })
  on('store.delete', (_, e) => {
    store.delete(e.key)
    return { value: undefined }
  })
  on('store.keys', () => ({ value: [...store.keys()] }))
  on('fs.write', () => ({ value: undefined }))
  return { store }
}

const ctx = (coin: string, price: number) => ({ coin, price, prevDay: price, funding: null, openInterest: null, dayVolume: null })
/** A read with the crypto coins only: the markets read could not be had. */
const down: Market = { at: NOW, coins: { BTC: ctx('BTC', 97_123) } }
/** A read with markets in it. */
const live: Market = { at: NOW, xyzAt: NOW, coins: { BTC: ctx('BTC', 97_123), 'xyz:GOLD': ctx('xyz:GOLD', 3801.1), 'xyz:SP500': ctx('xyz:SP500', 7314.2), 'xyz:KR200': ctx('xyz:KR200', 809.9) } }
const nexts = (text: string) => (text.match(/Next:/g) ?? []).length

test('r3b A: the chart tool changes the open market chart when Claude names that market while the markets read is down', { timeoutMs: 20000 }, async ($, on) => {
  const opts = { markets: true, isXyzDown: false }
  engine(on, opts)
  const clock = mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  expect((await $.command.run(typed('lab-chart', 'gold 1h'))).text).toContain('Gold 1h chart open')
  opts.isXyzDown = true
  await clock.advance(70_000)
  const r = String((await $.tool.call({ tool: CHART_TOOL_NAME, coin: 'Gold', interval: '4h', add: ['ema 50'] } as never)).result ?? '')
  expect(r).not.toContain('was not opened')
  expect(r).toContain('Added EMA 50.')
  expect(r).toContain('Chart: Gold 4h')
  // Another market is still not opened while the markets read is down.
  const other = String((await $.tool.call({ tool: CHART_TOOL_NAME, coin: 'S&P 500', add: ['rsi'] } as never)).result ?? '')
  expect(other).toBe('The markets read could not be had just now, so S&P 500 was not opened, and nothing on the chart was changed. Try again in a minute.\nNext: ask Claude "try that again"')
  const b = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await b.unmount()
})

test('r3b C: /lab-watch typed again while the markets read is down keeps a market already saved', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { isXyzDown: true })
  mock.clock(on, { now: NOW })
  const { store } = world(on, { watch: ['BTC', 'xyz:GOLD'] })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const r = (await $.command.run(typed('lab-watch', 'BTC, gold, ETH'))).text ?? ''
  expect(store.get('watch')).toEqual(['BTC', 'xyz:GOLD', 'ETH'])
  expect(r).toContain('Watchlist above the prompt: BTC, Gold, ETH (refreshes')
  expect(r).not.toContain('not added')
  const b = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await b.unmount()
})

test('r3b D/O: the chart tool says one Next line when alerts, or a compare and an alert, on a market wait for the markets read', { timeoutMs: 20000 }, async ($, on) => {
  const opts = { markets: true, isXyzDown: false }
  engine(on, opts)
  const clock = mock.clock(on, { now: NOW })
  const { store } = world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run(typed('lab-chart', 'gold 1h'))
  opts.isXyzDown = true
  await clock.advance(70_000)
  const two = String((await $.tool.call({ tool: CHART_TOOL_NAME, alerts: [{ price: 4000 }, { price: 4100 }] } as never)).result ?? '')
  expect(two).toContain("The markets read could not be had just now, so the Gold alert can't be set.")
  expect(nexts(two)).toBe(1)
  const both = String((await $.tool.call({ tool: CHART_TOOL_NAME, compare: 'S&P 500', alerts: [{ price: 4000 }] } as never)).result ?? '')
  expect(both).toContain("so S&P 500 can't be compared.")
  expect(nexts(both)).toBe(1)
  expect(store.get('alerts') ?? []).toEqual([])
  const b = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await b.unmount()
})

test('r3b E: two words for one market while the markets read is down are said once', { timeoutMs: 20000 }, async ($, on) => {
  expect(awaitedNames(['gold', 'xau'])).toBe('Gold')
  expect(awaitedNames(['s&p 500', 'sp500', 'nvda'])).toBe('S&P 500 and NVDA')
  engine(on, { isXyzDown: true })
  mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  expect((await $.command.run(typed('lab-watch', 'gold, xau'))).text).toBe("The markets read could not be had just now, so Gold can't be added; the watchlist stays as it was. Try again in a minute.\nNext: /lab-watch gold")
  const mixed = (await $.command.run(typed('lab-watch', 'BTC, s&p 500, sp500'))).text ?? ''
  expect(mixed).toContain('The markets read could not be had just now, so S&P 500 was not added; try again in a minute.')
  const b = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await b.unmount()
})

test('r3b F/P: the price-alert Next line while the markets read is down repeats the price as typed and keeps the note', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { isXyzDown: true })
  mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  expect((await $.command.run(typed('lab-alert', 'eur/usd above 1.10525'))).text).toContain('Try again in a minute.\nNext: /lab-alert eurusd above 1.10525')
  expect((await $.command.run(typed('lab-alert', 'xau 4000 breakout'))).text).toContain('Try again in a minute.\nNext: /lab-alert gold 4000 breakout')
})

test('r3b G: second look reads the market after a later long/short on another line', { timeoutMs: 20000 }, async ($, on) => {
  const opts = { markets: true, isXyzDown: false }
  engine(on, opts)
  const clock = mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const idea = 'Was long here.\nNow short S&P 500, ETH weak'
  const up = String((await $.tool.call({ tool: LOOK_TOOL_NAME, idea } as never)).result ?? '')
  expect(up).toContain('ETH weak (S&P 500).')
  expect(up).toMatch(/S&P 500 7,3\d\d/)
  opts.isXyzDown = true
  await clock.advance(70_000)
  const off = String((await $.tool.call({ tool: LOOK_TOOL_NAME, idea } as never)).result ?? '')
  expect(off).toContain("so S&P 500 can't be checked and this brief is on BTC")
  expect(off).not.toContain('(ETH')
})

test('r3b H: second look with the markets read down never swaps a $market for another coin', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { isXyzDown: true })
  mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const nvda = String((await $.tool.call({ tool: LOOK_TOOL_NAME, idea: 'long $NVDA, ETH weak' } as never)).result ?? '')
  expect(nvda).toContain("The markets read could not be had just now, so NVDA can't be checked and this brief is on BTC")
  expect(nvda).not.toContain('(ETH')
  const gold = String((await $.tool.call({ tool: LOOK_TOOL_NAME, idea: '$gold looks ready here, ETH is lagging' } as never)).result ?? '')
  expect(gold).toContain("so gold can't be checked")
  expect(gold).not.toContain('(ETH')
  // A crypto coin in the long/short slot still wins.
  const sol = String((await $.tool.call({ tool: LOOK_TOOL_NAME, idea: 'long SOL, $gold weak' } as never)).result ?? '')
  expect(sol).toContain('(SOL, long)')
  expect(sol).not.toContain("can't be checked")
})

test('r3b I: the markets-down line in a second look says a market without the comma after it', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { isXyzDown: true })
  mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const b = String((await $.tool.call({ tool: LOOK_TOOL_NAME, idea: 'long S&P 500, BTC lagging' } as never)).result ?? '')
  expect(b).toContain("so S&P 500 can't be checked and this brief is on BTC; ask again in a minute for S&P 500.")
  expect(b).not.toContain("S&P 500, can't be checked")
})

test('r3b J: /lab-swarm with deep or years before a market of several words reads that market', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { markets: true })
  mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const rules = 'rsi < 30 hold 10; ema 20 crosses above ema 50 hold 24; rsi > 70 hold 6 short'
  for (const lead of ['deep', 'years']) {
    const r = (await $.command.run(typed('lab-swarm', `${lead} s&p 500 4h ${rules}`))).text ?? ''
    expect([lead, r]).toEqual([lead, 'S&P 500 has no years of history: Binance, where they come from, has no such market.\nNext: ask Claude "the same on S&P 500 without deep"'])
  }
  const b = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await b.unmount()
})

test('r3b K: a sign between two words never joins them into a name', () => {
  expect(marketWords('kospi > 200')).toEqual(['kospi', '>', '200'])
  expect(marketWords('nikkei > 225')).toEqual(['nikkei', '>', '225'])
  expect(marketWords('eur / usd above 1.1')).toEqual(['eur / usd', 'above', '1.1'])
  expect(marketWords('S & P500 above 7400')).toEqual(['S & P500', 'above', '7400'])
  const r = parseAlert('kospi > 200', live, null, 1)
  expect('error' in r ? r.error : '').toContain('Korea 200 is already above 200')
})

test('r3b L: with the markets read down a mistyped market alert gets its own answer, never a retry that fails', () => {
  for (const said of ['gold rsl < 30', 'gold above 4000 and below 4100', 's&p 500 crosses above 7400 and rsi < 30']) {
    const now = parseWhenAlert(said, down, null, '1h', 1)
    expect([said, now]).toEqual([said, parseWhenAlert(said, live, null, '1h', 1)])
    expect(now !== null && 'error' in now && now.error.startsWith(MARKETS_AWAITED)).toBe(false)
  }
  expect(parseWhenAlert('gold above 4000 and below 4100', down, null, '1h', 1)).toEqual({ error: 'One price per alert: /lab-alert gold above 4,000, then /lab-alert gold below 4,100.' })
  // "$4000" is no price: the price alert says so, as it does with markets live.
  expect(parseWhenAlert('gold above $4000', down, null, '1h', 1)).toBe(null)
  // A good condition still waits.
  for (const said of ['gold rsi < 30', 'gold 4h rsi < 30']) {
    const good = parseWhenAlert(said, down, null, '1h', 1)
    expect(good !== null && 'error' in good && good.error.startsWith(MARKETS_AWAITED)).toBe(true)
  }
})

test('r3b M: the chart tool removes a waiting market alert by its plain name while the markets read is down', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { isXyzDown: true })
  mock.clock(on, { now: NOW })
  const gold = (price: number): PriceAlert => ({ coin: 'xyz:GOLD', dir: 'above', price, note: '', at: NOW - 3_600_000 })
  const btc: PriceAlert = { coin: 'BTC', dir: 'above', price: 120_000, note: '', at: NOW - 3_600_000 }
  const { store } = world(on, { alerts: [gold(5000), gold(5100), btc] })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const r = String((await $.tool.call({ tool: CHART_TOOL_NAME, remove_alerts: ['gold'] } as never)).result ?? '')
  expect(r).toContain('Removed Gold above 5,000, Gold above 5,100.')
  expect(store.get('alerts')).toEqual([btc])
  const b = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await b.unmount()
})

test('r3b N: an exact market name waits while the markets read is down, also one missing from the name lists', () => {
  expect(marketAwaited(down, 'xyz:PURRDAT')).toBe(true)
  expect(marketAwaited(null, 'xyz:PURRDAT')).toBe(true)
  expect(marketAwaited(live, 'xyz:PURRDAT')).toBe(false)
  expect(marketAwaited(down, 'PURRDATX')).toBe(false)
  const r = parseAlert('above 5', down, 'xyz:PURRDAT', 1)
  expect('error' in r ? r.error : '').toBe("The markets read could not be had just now, so the PURRDAT alert can't be set. Try again in a minute.\nNext: /lab-alert purrdat above 5")
})

test('r3b Q: on a market chart with the markets read down, the chart tool sets a condition alert as typed /lab-alert does', { timeoutMs: 20000 }, async ($, on) => {
  const opts = { markets: true, isXyzDown: false }
  engine(on, opts)
  const clock = mock.clock(on, { now: NOW })
  const { store } = world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run(typed('lab-chart', 'gold 1h'))
  opts.isXyzDown = true
  await clock.advance(70_000)
  const r = String((await $.tool.call({ tool: CHART_TOOL_NAME, alerts: [{ when: 'rsi > 99' }] } as never)).result ?? '')
  expect(r).toContain('Alert set: Gold when rsi > 99 on 1h.')
  expect((store.get('alerts') as PriceAlert[]).map(a => [a.coin, a.when])).toEqual([['xyz:GOLD', 'ta.rsi(close, 14) > 99']])
  const b = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await b.unmount()
})
