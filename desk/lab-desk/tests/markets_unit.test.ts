import { expect, test } from 'claude-code/testing'

import { chartDataAt, isLiveXyz, parseMarket, resolveCoin, statusText, watchArgs } from '../hooks/data'
import { nextQuestion, symbolFor } from '../hooks/forecast'
import { ALIASES, cmdOf, findMarket, fundOf, isMarket, kindOf, MARKET_CHOICES, marketSymbol, marketWord, marketWords, nameOf, nyOffset, plain, plainOutsideCode, usClosed } from '../hooks/markets'
import { awaitedNames, marketAwaited, marketKeyOf } from '../hooks/markets'
import { EVERYDAY_WORDS, US_TICKERS, everydayWord } from '../hooks/markets'
import { CTX_FIXTURE, NOW, XYZ_FIXTURE } from './fixtures'

const main = parseMarket(CTX_FIXTURE, NOW)
const xyz = parseMarket(XYZ_FIXTURE, NOW, isLiveXyz)
const both = main && xyz ? { at: NOW, xyzAt: NOW, coins: { ...xyz.coins, ...main.coins } } : null

test('the xyz read keeps live markets only: no delisted row, no name without xyz:', async () => {
  expect(xyz).not.toBeNull()
  expect(Object.keys(xyz?.coins ?? {}).sort()).toEqual(['xyz:EUR', 'xyz:GOLD', 'xyz:NVDA', 'xyz:SMSN', 'xyz:SP500'])
  // The main read run through the same filter keeps nothing: a crypto coin is never taken for a market.
  expect(parseMarket(CTX_FIXTURE, NOW, isLiveXyz)).toBeNull()
})

test('names: what a person reads, the one word for commands and files, the kind', async () => {
  expect(nameOf('xyz:GOLD')).toBe('Gold')
  expect(nameOf('xyz:SP500')).toBe('S&P 500')
  expect(nameOf('xyz:NVDA')).toBe('NVDA')
  expect(nameOf('xyz:EUR')).toBe('EUR/USD')
  expect(nameOf('BTC')).toBe('BTC')
  expect(cmdOf('xyz:SP500')).toBe('sp500')
  expect(cmdOf('xyz:EUR')).toBe('eurusd')
  expect(cmdOf('xyz:NVDA')).toBe('nvda')
  expect(cmdOf('kPEPE')).toBe('kPEPE')
  expect(kindOf('xyz:GOLD')).toBe('a commodity price')
  expect(kindOf('xyz:SP500')).toBe('an index')
  expect(kindOf('xyz:EUR')).toBe('a currency pair')
  expect(kindOf('xyz:NVDA')).toBe('a US-listed stock or fund')
  expect(kindOf('xyz:SMSN')).toBe('a stock')
  expect(isMarket('xyz:GOLD')).toBe(true)
  expect(isMarket('BTC')).toBe(false)
  expect(isMarket(null)).toBe(false)
  expect(plain('xyz:GOLD and xyz:NVDA up, BTC flat')).toBe('Gold and NVDA up, BTC flat')
})

test('findMarket: a crypto coin first, then a market by ticker, plain name or nickname, only when live', async () => {
  const cases: [string, string | null][] = [
    ['BTC', 'BTC'], ['eth', 'ETH'],
    ['gold', 'xyz:GOLD'], ['Gold', 'xyz:GOLD'], ['GOLD', 'xyz:GOLD'], ['xyz:gold', 'xyz:GOLD'], ['xau', 'xyz:GOLD'],
    ['S&P 500', 'xyz:SP500'], ['sp500', 'xyz:SP500'], ['us500', 'xyz:SP500'],
    ['nvda', 'xyz:NVDA'], ['nvidia', 'xyz:NVDA'], ['eur/usd', 'xyz:EUR'], ['euro', 'xyz:EUR'], ['samsung', 'xyz:SMSN'],
    // Not in the read (or delisted): nothing, never a guess.
    ['vix', null], ['oil', null], ['nasdaq', null], ['NOPE', null], ['', null], ['xyz:', null],
  ]
  for (const [typed, want] of cases) expect([typed, findMarket(both, typed)]).toEqual([typed, want])
  expect(findMarket(null, 'gold')).toBeNull()
  // Every market round-trips through every name a person might use for it.
  for (const c of Object.keys(xyz?.coins ?? {})) {
    for (const f of [c, c.toLowerCase(), c.slice(4), nameOf(c), cmdOf(c), nameOf(c).toUpperCase()]) expect([f, findMarket(both, f)]).toEqual([f, c])
  }
})

test('a market word never shadows a crypto coin, and free text still resolves crypto only', async () => {
  // resolveCoin (free text) never finds a market: those come only through a coin slot.
  expect(resolveCoin(both, 'gold')).toBeNull()
  expect(resolveCoin(both, 'GOLD')).toBeNull()
  expect(resolveCoin(both, 'BTC')).toBe('BTC')
  // No nickname is a main coin's name: "gas" and "spx" are crypto coins and stay off the list.
  for (const k of ['gas', 'spx', 'stx', 'paxg']) expect(ALIASES[k]).toBeUndefined()
  // A crypto coin with a market's ticker (SPX next to the S&P 500) stays the crypto coin.
  const spx = { ...both!, coins: { ...both!.coins, SPX: both!.coins.BTC! } }
  expect(findMarket(spx, 'SPX')).toBe('SPX')
  expect(findMarket(spx, 'sp500')).toBe('xyz:SP500')
})

test('marketWords joins a market name of two or three words; other words stay as typed', async () => {
  expect(marketWords('s&p 500 above 7400')).toEqual(['s&p 500', 'above', '7400'])
  expect(marketWords('us tech 100 4h')).toEqual(['us tech 100', '4h'])
  expect(marketWords('nifty 50 1d')).toEqual(['nifty 50', '1d'])
  expect(marketWords('btc 1h ema 50')).toEqual(['btc', '1h', 'ema', '50'])
  expect(marketWords('  gold   1h ')).toEqual(['gold', '1h'])
  expect(watchArgs('btc, s&p 500, gold')).toEqual(['BTC', 'S&P 500', 'GOLD'])
  expect(watchArgs('btc eth s&p 500')).toEqual(['BTC', 'ETH', 'S&P 500'])
})

test('the menu, the symbols DaviddTech+ reads, and the question', async () => {
  expect(MARKET_CHOICES.every(isMarket)).toBe(true)
  expect(MARKET_CHOICES.slice(0, 3)).toEqual(['xyz:SP500', 'xyz:XYZ100', 'xyz:GOLD'])
  expect(marketSymbol('xyz:NVDA')).toBe('NVDA')
  expect(symbolFor('xyz:NVDA')).toBe('NVDA')
  expect(symbolFor('xyz:PURRDAT')).toBe('PURR')
  expect(symbolFor('xyz:EUR')).toBe('EUR/USD')
  expect(symbolFor('xyz:JPY')).toBe('USD/JPY')
  for (const c of ['xyz:XYZ100', 'xyz:SMSN', 'xyz:CL']) expect([c, symbolFor(c)]).toEqual([c, null])
  expect([symbolFor('xyz:GOLD'), symbolFor('xyz:SP500'), symbolFor('xyz:SILVER')]).toEqual(['GLD', 'SPY', 'SLV'])
  expect(fundOf('xyz:GOLD')).toEqual({ symbol: 'GLD', what: 'a gold fund' })
  expect([fundOf('xyz:NVDA'), fundOf('xyz:EUR'), fundOf('BTC'), fundOf('GOLD')]).toEqual([null, null, null, null])
  // Crypto unchanged.
  expect(symbolFor('BTC')).toBe('BTC/USD')
  expect(symbolFor('kPEPE')).toBe('PEPE/USD')
  expect(nextQuestion('xyz:GOLD', 5, 3801.1, p => p.toFixed(1))).toBe('Analyze GLD (a gold fund, read for Gold) with DaviddTech+ for the next 5 trading days at the live price 3801.1 (price_now).')
  expect(nextQuestion('xyz:SMSN', 5, 20, p => p.toFixed(1))).toBeNull()
  expect(nextQuestion('xyz:NVDA', 5, 140.96, p => p.toFixed(2))).toBe('Analyze NVDA with DaviddTech+ for the next 5 trading days at the live price 140.96 (price_now).')
  expect(nextQuestion('kPEPE', 5, 10.6, p => p.toFixed(2))).toBe('Analyze PEPE/USD with DaviddTech+ for the next 5 days at the live price 10.60 (price_now).')
})

test('the status line and data time: a market has no funding and no xyz:, and uses its own read time', async () => {
  const gold = both?.coins['xyz:GOLD']
  const line = statusText('xyz:GOLD', gold, NOW, NOW, 30_000)
  expect(line).toContain('Gold 3,801')
  expect(line).not.toContain('xyz:')
  expect(line).not.toContain('funding')
  // NOW is Monday 07:00 in New York: the S&P 500 says its US market is closed; Gold never does.
  expect(statusText('xyz:SP500', both?.coins['xyz:SP500'], NOW, NOW, 30_000)).toContain('· US market closed')
  expect(line).not.toContain('US market closed')
  expect(statusText('BTC', both?.coins.BTC, NOW, NOW, 30_000)).toContain('funding')
  const m = { at: NOW, xyzAt: NOW - 90_000, coins: both?.coins ?? {} }
  expect(chartDataAt(NOW, m, 'xyz:GOLD')).toBe(NOW - 90_000)
  expect(chartDataAt(NOW, m, 'BTC')).toBe(NOW)
})

test('US hours: closed outside Mon-Fri 9:30-16:00 New York, by the US clock change; other markets never', async () => {
  expect(usClosed('xyz:SP500', Date.parse('2026-11-14T12:00:00Z'))).toBe(true) // Saturday
  expect(usClosed('xyz:SP500', Date.parse('2026-07-14T14:00:00Z'))).toBe(false) // Tue 10:00 NY
  expect(usClosed('xyz:SP500', Date.parse('2026-07-14T13:00:00Z'))).toBe(true) // Tue 09:00 NY
  expect(usClosed('xyz:NVDA', Date.parse('2026-12-07T14:29:00Z'))).toBe(true) // Mon 09:29 NY
  expect(usClosed('xyz:NVDA', Date.parse('2026-12-07T14:30:00Z'))).toBe(false)
  expect(usClosed('xyz:NVDA', Date.parse('2026-12-07T21:00:00Z'))).toBe(true) // 16:00 NY
  // 8 March 2026: New York moves to -4 at 07:00 UTC; 1 November back to -5 at 06:00 UTC.
  expect(nyOffset(Date.parse('2026-03-08T06:59:00Z'))).toBe(-5)
  expect(nyOffset(Date.parse('2026-03-08T07:00:00Z'))).toBe(-4)
  expect(nyOffset(Date.parse('2026-11-01T05:59:00Z'))).toBe(-4)
  expect(nyOffset(Date.parse('2026-11-01T06:00:00Z'))).toBe(-5)
  expect(usClosed('xyz:SP500', Date.parse('2026-03-09T13:45:00Z'))).toBe(false) // Mon 09:45 NY (summer time)
  expect(usClosed('xyz:SP500', Date.parse('2026-03-02T14:15:00Z'))).toBe(true) // Mon 09:15 NY (winter time)
  for (const c of ['xyz:GOLD', 'xyz:EUR', 'xyz:SMSN', 'xyz:SKHY', 'BTC']) expect(usClosed(c, Date.parse('2026-11-14T12:00:00Z'))).toBe(false)
})

test('the belt: plain names outside code only; a host and port stays; market words are known when unlisted', async () => {
  expect(plain('api.hyperliquid.xyz:443 did not answer')).toBe('api.hyperliquid.xyz:443 did not answer')
  expect(plain('foo.xyz:ABC')).toBe('foo.xyz:ABC')
  expect(plain('(xyz:SP500) and xyz:EUR.')).toBe('(S&P 500) and EUR/USD.')
  const fence = '```'
  const reply = `xyz:GOLD 1h as Python.\n${fence}python\nCOIN = "xyz:GOLD"\n${fence}\nSaved xyz:GOLD.`
  expect(plainOutsideCode(reply)).toBe(`Gold 1h as Python.\n${fence}python\nCOIN = "xyz:GOLD"\n${fence}\nSaved Gold.`)
  for (const w of ['gold', 'S&P 500', 'xau', 'NVDA', 'xyz:GOLD', 'eur/usd']) expect([w, marketWord(w)]).toEqual([w, true])
  for (const w of ['BTC', 'here', '', 'xyz:']) expect([w, marketWord(w)]).toEqual([w, false])
})

test('round 2: a name never swallows a sign; Nikkei 225 and KOSPI 200 are one name each', async () => {
  expect(marketWords('gold > 3500')).toEqual(['gold', '>', '3500'])
  expect(marketWords('s&p 500 > 7000')).toEqual(['s&p 500', '>', '7000'])
  expect(marketWords('oil < 70')).toEqual(['oil', '<', '70'])
  expect(marketWords('nikkei 225 50000')).toEqual(['nikkei 225', '50000'])
  expect(marketWords('kospi 200 above 450')).toEqual(['kospi 200', 'above', '450'])
  expect(marketWords('eur / usd 1.10')[0]).toBe('eur / usd')
  expect(marketWord('nikkei 225')).toBe(true)
})

test('round 2: a market word waits while the markets read is down; its plain name and command word are said', async () => {
  expect([marketKeyOf('gold'), marketKeyOf('s&p 500'), marketKeyOf('NVDA'), marketKeyOf('xyz:GOLD')]).toEqual(['xyz:GOLD', 'xyz:SP500', 'xyz:NVDA', 'xyz:GOLD'])
  expect(awaitedNames('gold')).toBe('Gold')
  expect(awaitedNames(['GOLD', 'S&P 500', 'nvda'])).toBe('Gold, S&P 500 and NVDA')
  const down = main ? { at: NOW, coins: main.coins } : null
  expect([marketAwaited(down, 'gold'), marketAwaited(null, 's&p 500'), marketAwaited(down, 'BTC'), marketAwaited(down, 'NOPE'), marketAwaited(both, 'gold')]).toEqual([true, true, false, false, false])
})

test('round 7: everyday words are real tickers typed in lower case; capitals, a $ and real market words are not them', async () => {
  // Every one is a ticker on the markets list, so leaving it out never drops anything else.
  for (const w of EVERYDAY_WORDS) expect(US_TICKERS.has(w.toUpperCase())).toBe(true)
  expect(['now', 'Now', 'now.', 'coin,', 'be', 'net', 'cost', 'Coin'].map(everydayWord)).toEqual([true, true, true, true, true, true, true, true])
  // Capitals or a $ name the market; tickers people type in lower case on purpose, plain names and coins are no everyday words.
  expect(['NOW', 'COIN', '$now', '$coin', 'nvda', 'tsla', 'aapl', 'meta', 'hood', 'gold', 'oil', 'euro', 'ho', 'btc', 'sol', 'for', 'this'].map(everydayWord)).toEqual(
    [false, false, false, false, false, false, false, false, false, false, false, false, false, false, false, false, false],
  )
})
