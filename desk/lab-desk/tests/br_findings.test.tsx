// Broker review, 26 Dec 2026: each "BUG" test fails on 2cc5093 and says what a member meets; each "control" beside it passes.
import { expect, test } from 'claude-code/testing'
import { brokerFunding } from '../hooks/brokers'
import { NOW } from './fixtures'
import { DAY, HOUR, LONG, desk, lines, withPepe } from './fixtures-br'
import type { Desk, Wrap } from './fixtures-br'
import { mountAt } from './fixtures-d'

const first = (s: string): string => (s.split('\n')[0] ?? '').slice(0, 160)
const tries = (s: string): string => /(\d+ tr(?:y|ies) on [^).]*? so far)/.exec(s)?.[1] ?? 'no count'
const STEP8 = 8 * HOUR
const isHigh = (t: number): boolean => Math.round(t / STEP8) % 5 === 0

/** Every fifth settlement pays 0.3%, the others -0.01%, at Bybit and at Binance alike. */
const jumpy: Wrap = (url, real) => {
  const got = real(url)
  if (!got || !/funding/i.test(url)) return got
  const o = JSON.parse(got.text)
  for (const r of o.result?.list ?? o) r.fundingRate = isHigh(Number(r.fundingRateTimestamp ?? r.fundingTime)) ? '0.003' : '-0.0001'
  return { status: 200, text: JSON.stringify(o) }
}
/** Entries of the newest trades file made before the high rate they read was settled. */
async function early(d: Desk, ask: string): Promise<string> {
  await d.cmd('lab-test', ask)
  const csv = [...d.files.entries()].filter(([k]) => k.endsWith('_trades.csv')).at(-1)?.[1] ?? ''
  const closes = csv.split('\n').slice(1).filter(l => l.includes(',')).map(l => Date.parse(`${l.split(',')[1]}:00Z`) + HOUR)
  return `${closes.filter(t => !isHigh(Math.floor(t / STEP8) * STEP8)).length} of ${closes.length > 0 ? 'the entries' : 'NO ENTRIES'} came before the rate was settled`
}
test('control 1: with deep, a funding rule enters only once the rate is settled', LONG, async ($, on) => {
  const d = await desk($, on)
  d.wrap.f = jumpy
  expect(await early(d, 'btc bybit funding > 50 hold 2 on 1h deep')).toBe('0 of the entries came before the rate was settled')
})
for (const at of ['bybit', 'binance'])
  test(`BUG 1 (${at}): a funding rule on the broker's own candles reads rates up to 7 hours before they are settled`, LONG, async ($, on) => {
    const d = await desk($, on)
    d.wrap.f = jumpy
    expect(await early(d, `btc ${at} funding > 50 hold 2 on 1h`)).toBe('0 of the entries came before the rate was settled')
  })

/** Coinbase with no trade in the first hour of a 4h candle, as ETC-EUR had in 37 of 75 (read 26 Dec 2026). */
const quietHour = (is: boolean): Wrap => (url, real) => {
  const got = real(url)
  if (!is || !got || got.status !== 200 || !/coinbase.*granularity=3600/.test(url)) return got
  return { status: 200, text: JSON.stringify((JSON.parse(got.text) as number[][]).filter(r => (r[0] as number) * 1000 !== Date.UTC(2026, 10, 16, 12))) }
}
async function noonCandle(d: Desk, openAt: number): Promise<string> {
  while (d.now() < openAt) await d.wait(600_000)
  await d.cmd('lab-chart', 'btc/eur coinbase 4h')
  while (d.now() < Date.UTC(2026, 10, 16, 21, 30)) await d.wait(60_000)
  await d.tool('chart', { refresh: true })
  return (await d.tool('chart_read', { candles: 4 })).split('\n').find(l => l.startsWith('2026-11-16T12:00')) ?? 'none'
}
for (const [name, isQuiet] of [['control 2: every hour traded', false], ['BUG 2: no trade in the first hour', true]] as const)
  test(`${name}, a Coinbase 4h candle seen forming ends as the one read after it closed`, LONG, async ($, on) => {
    const d = await desk($, on)
    d.wrap.f = quietHour(isQuiet)
    const watched = await noonCandle(d, Date.UTC(2026, 10, 16, 14, 30))
    // The same candle put together from the hours Coinbase gives now.
    const hours = (JSON.parse(quietHour(isQuiet)('https://api.exchange.coinbase.com/products/BTC-EUR/candles?granularity=3600&start=2026-11-16T12:00:00.000Z&end=2026-11-16T15:00:00.000Z', u => d.b.get(u), d.now)?.text ?? '[]') as number[][]).sort((a, b) => (a[0] as number) - (b[0] as number))
    const want = { close: hours.at(-1)?.[4], volume: hours.reduce((a, r) => a + (r[5] as number), 0) }
    const [, , , , close, volume] = watched.split(',').map(Number)
    expect({ close, volume }).toEqual(want as { close: number; volume: number })
  })

for (const [name, home, there] of [['control 3', 'btc', 'btc'], ['BUG 3', 'kPEPE', 'pepe']] as const)
  test(`${name}: two different rules on ${home}, at Hyperliquid and at Kraken, are two tries`, LONG, async ($, on) => {
    const d = await desk($, on)
    d.wrap.f = withPepe
    await d.cmd('lab-test', `${home} hyperliquid rsi < 45 hold 10 on 1h`)
    expect(tries(await d.cmd('lab-test', `${there} kraken rsi < 40 hold 7 on 1h`))).toMatch(/^2 tries/)
  })

for (const [name, ask] of [['control 4', 'chart tool'], ['BUG 4a', 'typed']] as const)
  test(`${name}: on a Kraken chart, BTC alone in an alert (${ask}) is Kraken's`, LONG, async ($, on) => {
    const d = await desk($, on)
    await d.cmd('lab-chart', 'btc kraken 1h')
    const said = ask === 'typed' ? await d.cmd('lab-alert', 'btc above 120000') : await d.tool('chart', { alerts: [{ coin: 'BTC', price: 120000 }] })
    expect(first(said)).toContain('Alert set: BTC/USD Kraken above 120,000')
  })
test('BUG 4b: removing by the name it was set with takes off that alert, not Hyperliquid\'s', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.cmd('lab-chart', 'btc kraken 1h')
  await d.cmd('lab-alert', 'btc hyperliquid above 200000')
  await d.tool('chart', { alerts: [{ coin: 'BTC', price: 90000 }] })
  expect(first(await d.tool('chart', { remove_alerts: ['BTC'] }))).toContain('Removed BTC/USD Kraken above 90,000')
})
test('BUG 4c: "above 5000 on kraken" with ETH of Hyperliquid on the chart is an alert at Kraken', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.cmd('lab-chart', 'eth hyperliquid 1h')
  expect(first(await d.cmd('lab-alert', 'above 5000 on kraken'))).toContain('Alert set: ETH/USD Kraken above 5,000')
})
test('BUG 4d: a list of coins in a test on a Kraken chart is Kraken\'s', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.cmd('lab-chart', 'btc kraken 1h')
  expect(first(await d.tool('chart_test', { coin: 'ETH', enter: 'rsi < 45', hold: 10 }))).toContain('Test: ETH/USD Kraken')
  expect(lines(await d.tool('chart_test', { coins: ['BTC', 'ETH'], enter: 'rsi < 45', hold: 10 }), /^Market data/)[0]).toContain('Kraken')
})

for (const [name, isBusy] of [['control 5: Coinbase answers', false], ['BUG 5: Coinbase was busy once', true]] as const)
  test(`${name}, half an hour later a Kraken test has its older candles`, LONG, async ($, on) => {
    const d = await desk($, on)
    if (isBusy) {
      d.b.how.coinbase = { status: 429, text: '{"message":"Public rate limit exceeded"}' }
      d.b.how.binance = { status: 429, text: '{"code":-1003,"msg":"Too many requests"}' }
    }
    await d.cmd('lab-test', 'btc kraken rsi < 45 hold 10 on 1h')
    d.b.how = {}
    for (let i = 0; i < 30; i++) await d.wait(60_000)
    const said = await d.cmd('lab-test', 'btc kraken rsi < 44 hold 10 on 1h')
    expect(`${/on Kraken[^,]*/.exec(said)?.[0]}, ${/Unseen \([^)]*\): (\d+ trades)/.exec(said)?.[1]}`).toMatch(/^on Kraken \+ Coinbase, /)
  })

test('BUG 6: PEPE and SHIB, whose names differ by exchange, are found from every side', LONG, async ($, on) => {
  const d = await desk($, on)
  // Bybit's SHIB perp is SHIB1000USDT; 1000SHIBUSDT answers "symbol invalid" (read 26 Dec 2026).
  d.wrap.f = (url, real, now) => withPepe(url.replace('symbol=SHIB1000USDT', 'symbol=1000PEPEUSDT'), real, now)
  const got: string[] = []
  got.push(`deep: ${first(await d.cmd('lab-test', 'pepe kraken rsi < 40 hold 7 on 4h deep')).slice(0, 60)}`)
  await d.cmd('lab-chart', 'pepe kraken 1h')
  got.push(`hyperliquid: ${first(await d.cmd('lab-chart', 'hyperliquid')).slice(0, 60)}`)
  await d.cmd('lab-chart', 'pepe kraken 1h')
  const ui = await mountAt($, 'desktop', 120, 40)
  if (await ui.find({ key: 'guide-skip' })) await ui.press({ key: 'guide-skip' })
  await ui.select({ key: 'broker', value: 'home' })
  await d.wait(3_000)
  await ui.unmount()
  got.push(`Broker menu to Hyperliquid: ${lines(await d.tool('chart_read', {}), /^Chart/)[0]?.slice(0, 30)}`)
  got.push(`typed: ${first(await d.cmd('lab-chart', 'pepe binance 1h')).slice(0, 60)}`)
  got.push(`bybit: ${first(await d.cmd('lab-chart', 'kSHIB bybit 1h')).slice(0, 60)}`)
  expect(got).toEqual([expect.stringMatching(/^deep: Test: PEPE/), expect.stringMatching(/^hyperliquid: kPEPE/), expect.stringMatching(/Hyperliquid: Chart: kPEPE/), expect.stringMatching(/^typed: 1000PEPE/), expect.stringMatching(/^bybit: SHIB1000/)])
})

/** What each broker says of MATIC, gone since it became POL (read 26 Dec 2026). */
const GONE: Record<string, [number, string]> = { coinbase: [400, '{"message":"Not allowed for delisted products"}'], binance: [200, '{}'], bybit: [200, '{"retCode":0,"retMsg":"OK","result":{"category":"linear","list":[]},"retExtInfo":{},"time":1798259786770}'], kraken: [200, '{"error":["EQuery:Unknown asset pair"],"result":{}}'] }
for (const id of ['kraken', 'coinbase', 'binance', 'bybit'])
  test(`${id === 'kraken' ? 'control' : 'BUG'} 7 (${id}): a coin the broker dropped is "no such pair", never "try again in a minute"`, LONG, async ($, on) => {
    const d = await desk($, on)
    d.wrap.f = (url, real) => (url.includes(id) && url.includes('MATIC') ? { status: (GONE[id] as [number, string])[0], text: (GONE[id] as [number, string])[1] } : real(url))
    expect(first(await d.cmd('lab-chart', `matic ${id}`))).toMatch(/has no MATIC pair/)
  })

for (const [name, coin] of [['control 8', 'btc'], ['BUG 8', 'xmr']] as const)
  test(`${name}: "${coin} above ... on kraken" sets the alert, whether Hyperliquid lists ${coin} or not`, LONG, async ($, on) => {
    const d = await desk($, on)
    d.wrap.f = (url, real) => real(url.replace(/XMR(%2F|-)(USD)/, 'DOGE$1$2'))
    expect(first(await d.cmd('lab-alert', `${coin} above 65000 on kraken`))).toContain(`Alert set: ${coin.toUpperCase()}/USD Kraken above 65,000`)
  })

for (const [name, ask, want] of [['control 9', '1h kraken', /^BTC\/USD Kraken 1h chart open/], ['BUG 9', 'on kraken', /^BTC\/USD Kraken 1h chart open/], ['BUG 9', '1h on kraken', /^BTC\/USD Kraken 1h chart open/]] as const)
  test(`${name}: "${ask}" opens the chart's coin there`, LONG, async ($, on) => {
    const d = await desk($, on)
    await d.cmd('lab-chart', 'btc 1h')
    expect(first(await d.cmd('lab-chart', ask))).toMatch(want)
  })
test('BUG 10: "on kraken" with a euro pair of Kraken on the chart keeps the euros', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.cmd('lab-chart', 'btc/eur kraken 1h')
  expect(first(await d.cmd('lab-test', 'rsi < 45 hold 10 on kraken'))).toContain('Test: BTC/EUR Kraken')
})

for (const hours of [8, 4])
  test(`${hours === 8 ? 'control' : 'BUG'} 11: funding topped up by one settlement every ${hours} h is paid whole`, async () => {
    const T = Math.floor(NOW / (hours * HOUR)) * hours * HOUR
    const get = async () => ({ status: 200, text: JSON.stringify({ retCode: 0, result: { list: [{ fundingRateTimestamp: String(T), fundingRate: '0.0008' }] } }) })
    const rows = await brokerFunding(get as never, { id: 'bybit', base: 'BTC', quote: 'USDT' }, T - hours * HOUR + 1, T + 60_000)
    expect(Number(rows.reduce((a, r) => a + Number(r.fundingRate), 0).toFixed(6))).toBe(0.0008)
  })

