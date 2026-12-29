// Other brokers' coins (1.5.9): Kraken, Coinbase, Binance and Bybit on the chart, in tests, alerts, fees and the watchlist.
import { expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'
import type { Engine } from 'claude-code/testing'

import { brokerCandles, brokerFunding, glue } from '../hooks/brokers'
import { pythonScript } from '../hooks/export'
import { brokerWords, homeCoin, namesBroker, pairOf } from '../hooks/venues'
import { fileWord, plain } from '../hooks/markets'
import { NOW, candlesFixture, engine, typed } from './fixtures'
import { brokers, priceAt } from './fixtures-brokers'
import type { BrokerWorld } from './fixtures-brokers'
import { mountAt, svgOf, textOf, all } from './fixtures-d'
import type { Node } from './fixtures-d'
import { memStore } from './fixtures-t'

declare const setTimeout: (f: () => void, ms: number) => unknown
const HOUR = 3_600_000

type Desk = { b: BrokerWorld; files: Map<string, string>; store: Map<string, unknown>; cmd: (name: string, args: string) => Promise<string>; tool: (name: string, f: Record<string, unknown>) => Promise<string>; wait: (ms: number) => Promise<void> }

/** The desk with the four brokers behind it; its clock goes on while a call runs, so waits end by themselves. */
async function desk($: Engine, on: On): Promise<Desk> {
  let now = NOW
  const b = brokers(() => now)
  engine(on, { get: b.get, candles: () => candlesFixture(400), markets: true, delay: body => (b.isHomeDown && body.includes('"type"') ? Promise.reject(new Error('down')) : undefined) })
  const clock = mock.clock(on, { now: NOW })
  const m = memStore(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const go = async <T,>(p: Promise<T>): Promise<T> => {
    let is = false
    p.then(() => { is = true }, () => { is = true })
    while (!is) {
      await new Promise<void>(r => setTimeout(() => r(), 1))
      now += 50
      await clock.advance(50)
    }
    return p
  }
  return {
    b, files: m.files, store: m.store,
    cmd: async (name, args) => String(((await go($.command.run(typed(name, args)))) as { text?: string }).text ?? ''),
    tool: async (name, f) => String(((await go($.tool.call({ tool: `mcp__lab-desk__${name}`, ...f } as never))) as { result?: string }).result ?? ''),
    wait: async ms => { now += ms; await clock.advance(ms) },
  }
}

const LONG = { timeoutMs: 60_000 }

test('names: a broker said before, after or with "on" reads as its coin; other words stay', () => {
  expect(namesBroker('btc kraken 1h')).toBe(true)
  expect(namesBroker('rsi < 30 on Coinbase')).toBe(true)
  expect(namesBroker('btc 1h')).toBe(false)
  expect(brokerWords('btc/eur on kraken 4h').asked[0]).toMatchObject({ id: 'kraken', coin: 'btc/eur' })
  expect(brokerWords('kraken:ETH/USD 1h').asked[0]).toMatchObject({ id: 'kraken' })
  // Several coins with a broker each, whatever words come before and after them.
  const read = (s: string) => brokerWords(s).asked.map(x => `${x.id}:${x.coin}`).join(' ')
  for (const s of ['btc kraken eth bybit', 'across btc kraken eth bybit on 4h', 'close > open hold 3 across btc kraken, eth bybit on 4h deep', 'kraken btc bybit eth', 'across kraken btc bybit eth on 1h'])
    expect([s, read(s)]).toEqual([s, 'kraken:btc bybit:eth'])
  expect(read('rsi < 30 across btc kraken eth kraken sol kraken on 1h')).toBe('kraken:btc kraken:eth kraken:sol')
  // 1.5.12: a broker belongs to the coin before it; whether BTC is Kraken's too is asked back, with the commas that say it.
  expect(read('BTC ETH kraken sol')).toBe('kraken:ETH')
  expect(brokerWords('BTC ETH kraken sol').unclear).toBe('BTC, ETH kraken, sol')
  // One broker after a list of coins is the broker of all of them.
  for (const s of ['btc eth sol on kraken', 'btc, eth and sol on kraken', 'rsi < 30 hold 5 across btc eth sol on kraken on 4h', 'across btc eth sol kraken', 'kraken: btc eth sol', 'across kraken btc eth and sol on 4h'])
    expect([s, read(s)]).toEqual([s, 'kraken:btc kraken:eth kraken:sol'])
  expect(read('rsi < 30 exit rsi > 50 on btc kraken')).toBe('kraken:btc')
  expect(pairOf('btc/eur')).toMatchObject({ base: 'btc', quote: 'EUR' })
  expect(homeCoin('kraken:BTC/USD')).toBe('BTC')
  expect(homeCoin('SOL')).toBe('SOL')
  expect(plain('BTC is on kraken:BTC/USD')).toBe('BTC is on BTC/USD Kraken')
  expect(plain('Next: /lab-chart kraken:BTC/USD 1h')).toBe('Next: /lab-chart kraken:BTC/USD 1h')
  expect(fileWord('kraken:BTC/USD')).toBe('kraken_btcusd')
  expect(fileWord('BTC')).toBe('btc')
})

test('readers: each broker gives closed, ordered candles with no hole, and funding where there is some', LONG, async () => {
  const b = brokers()
  const get = async (_id: string, url: string) => b.get(url) ?? { status: 404, text: '' }
  for (const [id, quote] of [['kraken', 'USD'], ['coinbase', 'USD'], ['binance', 'USDT'], ['bybit', 'USDT']] as const)
    for (const [iv, step] of [['1h', HOUR], ['4h', 4 * HOUR], ['1d', 24 * HOUR]] as const) {
      const rows = await brokerCandles(get as never, { id, base: 'BTC', quote }, iv, NOW - 400 * step, NOW)
      expect(rows.length).toBeGreaterThan(395)
      for (let i = 1; i < rows.length; i++) expect((rows[i] as { t: number }).t - (rows[i - 1] as { t: number }).t).toBe(step)
      const c = rows[10] as { t: number; o: number }
      expect(Math.abs(c.o / priceAt('BTC', quote, c.t) - 1)).toBeLessThan(0.001)
    }
  expect((await brokerFunding(get as never, { id: 'binance', base: 'BTC', quote: 'USDT' }, NOW - 90 * 24 * HOUR, NOW)).length).toBeGreaterThan(250)
  expect((await brokerFunding(get as never, { id: 'bybit', base: 'BTC', quote: 'USDT' }, NOW - 90 * 24 * HOUR, NOW)).length).toBeGreaterThan(250)
})

test('gluing: only where 95 of 100 shared closes are within 0.5%, and the older part carries no volume', () => {
  const at = (i: number, k = 1) => ({ t: NOW + i * HOUR, o: 100 * k, h: 101 * k, l: 99 * k, c: 100 * k, v: 7 })
  const own = Array.from({ length: 300 }, (_, i) => at(i))
  const near = glue(own, Array.from({ length: 600 }, (_, i) => at(i - 300, 1.001)), 'BTC/USD Coinbase')
  expect(near.seam).toMatchObject({ at: NOW, from: 'BTC/USD Coinbase' })
  expect(near.rows.length).toBe(600)
  expect((near.rows[0] as { v: number }).v).toBe(0)
  expect((near.rows[300] as { v: number }).v).toBe(7)
  expect(glue(own, Array.from({ length: 600 }, (_, i) => at(i - 300, 1.01)), 'BTC/USD Coinbase').seam).toBeNull()
})

test('the chart opens on Kraken, a coin typed alone stays there, and Hyperliquid is one word away', LONG, async ($, on) => {
  const d = await desk($, on)
  const open = await d.cmd('lab-chart', 'btc kraken 1h')
  expect(open).toContain('BTC/USD Kraken 1h chart open')
  expect(open).toContain('spot on Kraken')
  expect(await d.cmd('lab-chart', 'eth 4h')).toContain('ETH/USD Kraken 4h chart open')
  expect(await d.cmd('lab-chart', 'eth hyperliquid 1h')).toMatch(/^ETH 1h chart open/)
  expect(await d.cmd('lab-chart', 'btc/eur on kraken')).toContain('BTC/EUR Kraken 1h chart open')
  expect(await d.cmd('lab-chart', 'sol')).toContain('SOL/EUR Kraken')
  expect(await d.tool('chart', { coin: 'ETH Coinbase' })).toContain('Chart: ETH/USD Coinbase')
  expect(await d.tool('chart', { coin: 'gold' })).toContain('Chart: Gold')
  expect(await d.tool('chart', { coin: 'NVDA' })).toContain('Chart: NVDA')
  expect(await d.tool('chart_read', { candles: 3 })).toContain('Market data: Hyperliquid public API')
})

test('a pair the broker does not have, and a broker that does not answer, are two different answers', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.cmd('lab-chart', 'btc 1h')
  const gone = await d.cmd('lab-chart', 'zzz kraken')
  expect(gone).toContain('Kraken has no ZZZ pair')
  expect(gone).toMatch(/\nNext: \/lab-chart/)
  d.b.how.kraken = { status: 503, text: '<html>busy</html>' }
  const down = await d.cmd('lab-chart', 'doge kraken')
  expect(down).not.toContain('has no DOGE')
  expect(down).toContain('Kraken')
  expect(await d.tool('chart_read', {})).toContain('Chart: BTC 1h')
})

test('a test on Kraken: its own fee, older candles from Coinbase said, no funding, files named', LONG, async ($, on) => {
  const d = await desk($, on)
  const r = await d.cmd('lab-test', 'btc kraken rsi < 45 hold 10 on 1h')
  expect(r).toContain('Test: BTC/USD Kraken 1h on Kraken + Coinbase')
  expect(r).toContain("Fee 0.8% a side (Kraken Pro's starting fee")
  expect(r).toContain('no funding (spot)')
  expect(r).toMatch(/Candles before 17 Oct 2026 are Coinbase's, .* within 0\.0\d% on 95 of 100/)
  expect(r).toContain('Market data: Kraken public API (older candles: Coinbase)')
  expect(r).toContain('lab-charts/kraken_btcusd_1h_test_')
  expect([...d.files.keys()].some(f => /kraken_btcusd_1h_test_.*_trades\.csv$/.test(f))).toBe(true)
  // A rule on volume runs on Kraken's own candles alone.
  const v = await d.cmd('lab-test', 'btc kraken volume > 5 hold 5 on 1h')
  expect(v).toContain('Test: BTC/USD Kraken 1h on Kraken, long')
  expect(v).toContain("ran on Kraken's own candles alone")
  expect(v).toMatch(/Market data: Kraken public API$/)
  expect(await d.cmd('lab-test', 'eth kraken funding < 0 hold 5')).toContain('ETH/USD Kraken is spot, so it has none')
  expect(await d.cmd('lab-test', 'btc bybit rsi < 45 hold 10 on 1h')).toContain('Fee 0.055% a side')
})

test('years of history: dollar pairs read them and keep their own fee, euro pairs say why not', LONG, async ($, on) => {
  const d = await desk($, on)
  const r = await d.tool('chart_test', { coin: 'BTC Kraken', enter: 'rsi < 45', hold: 10, interval: '1h', deep: true })
  expect(r).toContain('Test: BTC/USD Kraken 1h on Binance')
  expect(r).toContain('Fee 0.8% a side')
  expect(await d.tool('chart_test', { coin: 'BTC/EUR Kraken', enter: 'rsi < 45', deep: true })).toContain("Binance's dollar prices")
})

test('one coin is one count: a rule tried on Hyperliquid and again on Kraken is one try', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.cmd('lab-test', 'btc hyperliquid rsi < 45 hold 10 on 1h')
  expect(await d.cmd('lab-test', 'btc kraken rsi < 45 hold 10 on 1h')).toMatch(/1 try on BTC\/USD Kraken 1h so far/)
  expect(await d.cmd('lab-test', 'btc kraken rsi < 40 hold 10 on 1h')).toMatch(/(?:2 tries on BTC\/USD Kraken 1h|Try 2 )/)
})

test('the Workshop on Kraken pays its fee and checks its other coins there', LONG, async ($, on) => {
  const d = await desk($, on)
  const card = await d.tool('chart_workshop', { action: 'card', rule: 'rsi < 45 hold 10', name: 'dip', idea: 'dips come back', coin: 'BTC Kraken', interval: '1h' })
  expect(card).toContain('Fee: 0.8% a side')
  expect(card).toContain('ETH/USD Kraken, SOL/USD Kraken')
  const euro = await d.tool('chart_workshop', { action: 'card', rule: 'rsi < 45 hold 10', name: 'euro', idea: 'dips come back', coin: 'BTC/EUR Kraken', interval: '1h' })
  expect(euro).toContain("so it uses Kraken's own candles")
  const run = await d.tool('chart_workshop', { action: 'run', name: 'euro' })
  expect(run).toContain('on Kraken + Coinbase, fee 0.8% a side')
  expect(run).toContain('no funding (spot)')
  expect(run).toContain('Market data: Kraken public API')
})

test('fees: one for a whole broker, one for a coin there, and back', LONG, async ($, on) => {
  const d = await desk($, on)
  expect(await d.cmd('lab-fee', 'kraken 0,26')).toContain('Your Kraken fee is set: 0.26% a side')
  expect(await d.cmd('lab-test', 'btc kraken rsi < 45 hold 10 on 1h')).toContain('Fee 0.26% a side (your Kraken fee')
  expect(await d.cmd('lab-fee', 'eth kraken 0.1')).toContain("ETH/USD Kraken's fee is set: 0.1%")
  const all = await d.cmd('lab-fee', '')
  expect(all).toContain('Kraken 0.26% (yours), Coinbase 0.9%, Binance 0.05%, Bybit 0.055%')
  expect(all).toContain('ETH/USD Kraken 0.1%')
  expect(await d.cmd('lab-fee', 'kraken reset')).toContain('pay 0.8% a side')
  expect(await d.cmd('lab-fee', 'kraken 5')).toContain("can't be right")
})

test('alerts, watchlist and compare take a broker\'s coin', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.cmd('lab-chart', 'btc kraken 1h')
  expect(await d.cmd('lab-alert', 'btc above 65000 on kraken')).toContain('Alert set: BTC/USD Kraken above 65,000')
  expect(await d.cmd('lab-alert', 'eth binance rsi < 30')).toContain('Alert set: ETH/USDT Binance when')
  expect(await d.cmd('lab-watch', 'btc kraken, eth binance, sol hyperliquid')).toContain('BTC/USD Kraken, ETH/USDT Binance, SOL ')
  expect(await d.cmd('lab-scan', 'now')).toMatch(/· BTC\/USD Kraken [\d,.]+ · /)
  expect(await d.cmd('lab-chart', 'compare eth coinbase')).toContain('ETH/USD Coinbase is on the BTC/USD Kraken chart')
})

test('a Kraken alert is told when its price comes, with the broker in its words', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.cmd('lab-chart', 'btc kraken 1h')
  const at = Math.round(priceAt('BTC', 'USD', NOW) * 1.02)
  expect(await d.cmd('lab-alert', `btc above ${at} on kraken`)).toContain('Alert set: BTC/USD Kraken above')
  await d.wait(30_000)
  expect(await d.tool('chart_read', {})).toContain('Alerts waiting: 1) BTC/USD Kraken above')
  d.b.up = 1.03
  for (let i = 0; i < 8; i++) await d.wait(10_000)
  expect(await d.tool('chart_read', {})).toMatch(/Alerts said lately[\s\S]*BTC\/USD Kraken/)
})

test('the picture: older candles of another broker are shaded and named, and the Broker picker is there', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.cmd('lab-test', 'btc kraken rsi < 45 hold 10 on 1h')
  await d.cmd('lab-chart', 'btc kraken 1h')
  const ui = await mountAt($, 'desktop', 120, 40)
  if (await ui.find({ key: 'guide-skip' })) await ui.press({ key: 'guide-skip' })
  expect(await svgOf(ui)).not.toContain('Coinbase candles')
  const pick = (await ui.find({ key: 'broker' })) as { props: { value: string; options: { value: string; label: string }[] } } | undefined
  expect(pick?.props.value).toBe('kraken')
  expect(pick?.props.options.map(o => o.label)).toEqual(['Hyperliquid', 'Kraken', 'Coinbase', 'Binance', 'Bybit'])
  await ui.unmount()
  await d.tool('chart', { view: new Date(NOW - 28 * 24 * HOUR).toISOString() })
  const back = await mountAt($, 'desktop', 120, 40)
  expect(await svgOf(back)).toContain('Coinbase candles')
  await back.unmount()
})

test('the Broker picker keeps the coin and the timeframe', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.cmd('lab-chart', 'eth 4h')
  const ui = await mountAt($, 'desktop', 120, 40)
  if (await ui.find({ key: 'guide-skip' })) await ui.press({ key: 'guide-skip' })
  await ui.select({ key: 'broker', value: 'kraken' })
  await d.wait(3_000)
  expect(await d.tool('chart_read', {})).toContain('Chart: ETH/USD Kraken 4h')
  await ui.select({ key: 'broker', value: 'home' })
  await d.wait(3_000)
  expect(await d.tool('chart_read', {})).toContain('Chart: ETH 4h')
  await ui.unmount()
})

test('Hyperliquid down: a coin at another broker still opens, is tested and carded', LONG, async ($, on) => {
  const d = await desk($, on)
  d.b.isHomeDown = true
  await d.wait(60_000)
  expect(await d.cmd('lab-chart', 'btc kraken 1h')).toContain('BTC/USD Kraken 1h chart open')
  expect(await d.cmd('lab-chart', 'eth')).toContain('ETH/USD Kraken 1h chart open')
  expect(await d.cmd('lab-test', 'rsi < 45 hold 10')).toContain('Test: ETH/USD Kraken 1h on Kraken + Coinbase')
  expect(await d.cmd('lab-alert', 'sol above 500 on kraken')).toContain('Alert set: SOL/USD Kraken above 500')
  expect(await d.cmd('lab-watch', 'btc kraken')).toContain('Watchlist above the prompt: BTC/USD Kraken')
  expect(await d.cmd('lab-after', 'btc kraken rsi < 40')).toContain('History: BTC/USD Kraken 1h')
  expect(await d.tool('chart_workshop', { action: 'card', rule: 'rsi < 45 hold 10', name: 'dip', idea: 'dips', coin: 'BTC Kraken', interval: '1h' })).toContain('Workshop idea card: dip')
  expect(await d.tool('chart_second_look', { idea: 'long btc on kraken' })).toContain('BTC/USD Kraken')
  expect(await d.cmd('lab-chart', 'hyperliquid eth')).toContain('Hyperliquid')
})

test('the Python file reads the broker, never Hyperliquid', () => {
  for (const [coin, host] of [['kraken:BTC/EUR', 'api.kraken.com'], ['coinbase:BTC/USD', 'api.exchange.coinbase.com'], ['binance:ETH/USDT', 'fapi.binance.com'], ['bybit:SOL/USDT', 'api.bybit.com']] as const) {
    const py = pythonScript(['ema 20'], coin, '4h')
    expect(py).toContain(host)
    expect(py).not.toContain('hyperliquid')
    expect(py).toMatch(/(?:interval|granularity)=\{(?:interval|step|name)/)
  }
  expect(pythonScript(['ema 20'], 'BTC', '4h')).toContain('api.hyperliquid.xyz')
})

test('one 24h number: the card to post says the same change as the chart, at each broker and on each timeframe', LONG, async ($, on) => {
  const d = await desk($, on)
  for (const ask of ['btc 1h', 'btc 1d', 'btc kraken 1h', 'btc kraken 1d', 'eth coinbase 4h']) {
    await d.cmd('lab-chart', ask)
    const pane = await mountAt($, 'desktop', 120, 40)
    const head = /([▲▼]) ([\d.]+%) in 24h/.exec(textOf((await pane.drawn()) as Node))
    await pane.unmount()
    const said = head ? `${head[1] === '▲' ? '+' : '-'}${head[2]}` : 'no header'
    expect([ask, /^[+-][\d.]+%$/.test(said)]).toEqual([ask, true])
    const before = new Set(d.files.keys())
    await d.cmd('lab-chart', 'save')
    const card = [...d.files.entries()].find(([k]) => k.endsWith('_card.svg') && !before.has(k))?.[1] ?? ''
    expect([ask, /> ([^<]*) 24h</.exec(card)?.[1]]).toEqual([ask, said])
    expect(card).toContain(`${said} over 24 hours`)
  }
})

test('a date near the oldest candle held reads the older ones for its window: never "as far back as this chart goes" while there is more', LONG, async ($, on) => {
  const d = await desk($, on)
  for (const coin of ['BTC kraken', 'BTC coinbase']) {
    await d.cmd('lab-chart', `${coin} 1h`)
    // 700 hours back: held, but fewer candles stand before it than a chart shows.
    const said = await d.tool('chart', { view: new Date(NOW - 700 * HOUR).toISOString() })
    expect([coin, said]).toEqual([coin, expect.stringContaining('Moved to ')])
    expect(said).not.toContain('as far back as this chart goes')
  }
})

test('a broker closed to the member\'s country says so and names one that answers there, never "try again in a minute"', LONG, async ($, on) => {
  const d = await desk($, on)
  d.b.how.binance = { status: 451, text: '{"code":0,"msg":"Service unavailable from a restricted location"}' }
  d.b.how.bybit = { status: 403, text: 'The distribution is configured to block access from your country.' }
  for (const [name, args, who, next] of [['lab-chart', 'btc binance', 'Binance', 'lab-chart BTC kraken 1h'], ['lab-test', 'eth bybit rsi < 30 hold 10', 'Bybit', 'lab-test eth kraken rsi < 30 hold 10'], ['lab-alert', 'sol above 500 on binance', 'Binance', 'lab-alert sol above 500 on kraken']] as const) {
    const said = await d.cmd(name, args)
    expect(said).toContain(`${who} refuses requests from here`)
    expect(said).toContain('Waiting does not help. Try Kraken or Coinbase.')
    // 1.5.12: the next step is the line asked for, at a broker that answers; not always the chart.
    expect(said).toContain(`Next: /${next}`)
    expect(said).not.toContain('Try again')
  }
  expect(await d.tool('chart', { coin: 'BTC Binance' })).toContain('Next: ask Claude "the same on Kraken"')
  expect(await d.cmd('lab-chart', 'BTC kraken 1h')).toContain('BTC/USD Kraken 1h chart open')
  // A broker that is only down for the moment: asking again is right.
  d.b.how.coinbase = { status: 503, text: '' }
  expect(await d.cmd('lab-chart', 'btc coinbase')).toContain('Try again in a minute')
})

test('spot pays no funding: years of a Kraken coin run on Binance candles without Binance funding; a perp broker keeps it', LONG, async ($, on) => {
  const d = await desk($, on)
  const spot = await d.cmd('lab-test', 'btc kraken 4h close > open hold 3 deep')
  expect(spot).toContain('no funding (spot)')
  expect(spot).toContain('Market data: Binance public API (candles)')
  expect(spot).not.toMatch(/funding [+-]\d/)
  const perp = await d.cmd('lab-test', 'btc bybit 4h close > open hold 3 deep')
  expect(perp).toMatch(/funding -\d+\.\d\d% \(summed over trades\)/)
  expect(perp).toContain('Market data: Binance public API (candles, funding)')
  // Across: said once for all spot, and marked where only some are.
  expect(await d.cmd('lab-test', 'close > open hold 3 across btc kraken eth kraken on 4h')).toContain("BTC/USD Kraken 0.8%, ETH/USD Kraken 0.8%: Kraken's), no funding (spot).")
  expect(await d.cmd('lab-test', 'close > open hold 3 across btc kraken eth bybit on 4h')).toContain('and its real funding (none on spot).')
})

test('the count kept for good is one count for a coin, at whichever broker it was tried', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.cmd('lab-test', 'sol 4h close > open hold 3')
  await d.cmd('lab-test', 'sol kraken 4h close > open hold 3')
  await d.cmd('lab-test', 'sol kraken 4h close > open hold 4')
  await d.tool('chart_workshop', { action: 'card', name: 'one count', coin: 'SOL Kraken', interval: '4h', idea: 'x', rule: 'close < open hold 2', source: 'my own', left_out: '' })
  const run = await d.tool('chart_workshop', { action: 'run', name: 'one count' })
  const versions = Number(/Tested: (\d+) versions/.exec(run)?.[1])
  expect(versions).toBeGreaterThan(1)
  expect(run).toContain(`Tries on SOL/USD Kraken, all intervals: ${versions + 2} (kept for good)`)
})

test('one broker for a list of coins; a word that is no coin there stays a word', LONG, async ($, on) => {
  const d = await desk($, on)
  const across = await d.cmd('lab-test', 'close > open hold 3 across btc eth sol on kraken on 4h')
  expect(across).toContain('Test across 3 coins on 4h')
  for (const c of ['BTC', 'ETH', 'SOL']) expect(across).toContain(`${c}/USD Kraken 0.8%`)
  expect(await d.cmd('lab-watch', 'btc, eth and sol on bybit')).not.toMatch(/could not|no .* pair/)
  expect(d.store.get('watch')).toEqual(['bybit:BTC/USDT', 'bybit:ETH/USDT', 'bybit:SOL/USDT'])
  await d.cmd('lab-watch', 'btc hyperliquid, eth hyperliquid and sol hyperliquid')
  expect(d.store.get('watch')).toEqual(['BTC', 'ETH', 'SOL'])
  const said = await d.cmd('lab-chart', 'nopex btc on kraken')
  expect(said).not.toContain('has no NOPEX pair')
})
