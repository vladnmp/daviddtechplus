// Sentences people type or their AI asks, on a chart of another broker: whose coin each of them becomes. The coin asked for is
// never the one on the chart, for that one is known already and hides a fault.
import { expect, test } from 'claude-code/testing'
import { LONG, desk, withPepe } from './fixtures-br'

const K = 'btc kraken 1h', H = 'btc hyperliquid 1h'
const SAID: readonly [string, string, string][] = [
  [K, 'above 120000', 'Alert set: BTC/USD Kraken above 120,000.'],
  [K, 'rsi < 30', 'Alert set: BTC/USD Kraken when rsi < 30 on 1h.'],
  [K, 'golden cross', 'Alert set: BTC/USD Kraken when sma 50 crosses above sma 200'],
  [K, 'oversold', 'Alert set: BTC/USD Kraken when rsi'],
  [K, 'close > ema 200 and rsi < 40', 'Alert set: BTC/USD Kraken when close > ema 200 and'],
  [K, 'price above 120000', 'Alert set: BTC/USD Kraken above 120,000.'],
  [K, 'eth rsi < 30', 'Alert set: ETH/USD Kraken when rsi < 30 on 1h.'],
  [K, 'eth rsi < 30 on 4h', 'Alert set: ETH/USD Kraken when rsi < 30 on 4h.'],
  [K, 'eth oversold', 'Alert set: ETH/USD Kraken when rsi'],
  [K, 'ETH 9000', 'Alert set: ETH/USD Kraken '],
  [K, '$eth above 9000', 'Alert set: ETH/USD Kraken above 9,000.'],
  [K, 'eth above 9000 breakout', 'Alert set: ETH/USD Kraken above 9,000 (breakout).'],
  [K, 'when eth hits 9000', 'Alert set: ETH/USD Kraken '],
  [K, 'price of eth above 9000', 'Alert set: ETH/USD Kraken above 9,000'],
  [K, 'btc/eur above 120000', 'Alert set: BTC/EUR Kraken above 120,000.'],
  [K, 'eth/eur rsi < 30', 'Alert set: ETH/EUR Kraken when rsi'],
  [K, 'gold above 9000', 'Alert set: Gold above 9,000.'],
  [K, 'eth hyperliquid above 9000', 'Alert set: ETH above 9,000.'],
  [H, 'rsi < 30 on kraken', 'Alert set: BTC/USD Kraken when rsi < 30 on 1h.'],
  [H, 'rsi < 30 on 4h on kraken', 'Alert set: BTC/USD Kraken when rsi < 30 on 4h.'],
  [H, 'kraken above 120000', 'Alert set: BTC/USD Kraken above 120,000.'],
  [H, 'eth above 9000 on kraken', 'Alert set: ETH/USD Kraken above 9,000.'],
  [H, 'eth above 9000 on coinbase', 'Alert set: ETH/USD Coinbase above 9,000.'],
  [H, 'above 120000 on coinbase', 'Alert set: BTC/USD Coinbase above 120,000.'],
  [H, 'when eth hits 9000', 'Alert set: ETH '],
  [H, 'hype above 200 on kraken', 'Kraken has no HYPE pair'],
]
test('alerts typed with a broker, a chart\'s broker or none', LONG, async ($, on) => {
  const d = await desk($, on)
  const wrong: string[] = []
  for (const [chart, words, want] of SAID) {
    await d.cmd('lab-chart', chart)
    await d.cmd('lab-alert', 'clear')
    const said = await d.cmd('lab-alert', words)
    if (!said.slice(0, 200).includes(want) || /\((?:hits|to|of|ETH)/.test(said)) wrong.push(`${chart}: "${words}" => ${said.slice(0, 200)} (wanted ${want})`)
  }
  expect(wrong).toEqual([])
})

/** The same coin asked in every other way, on Kraken's BTC. */
const ASKED: readonly [string, string, Record<string, unknown> | string, string?][] = [
  ['a price alert by the AI', 'chart', { alerts: [{ coin: 'ETH', price: 9000 }] }, 'Alert set: ETH/USD Kraken above 9,000.'],
  ['a price alert by the AI with a side and a note', 'chart', { alerts: [{ coin: 'eth', price: 9000, direction: 'above', note: 'breakout' }] }, 'Alert set: ETH/USD Kraken above 9,000 (breakout).'],
  ['a condition alert by the AI', 'chart', { alerts: [{ coin: 'ETH', when: 'rsi < 30' }] }, 'Alert set: ETH/USD Kraken when rsi < 30'],
  ['a price said as a condition by the AI', 'chart', { alerts: [{ coin: 'ETH', when: 'price above 9000' }] }, 'Alert set: ETH/USD Kraken above 9,000.'],
  ['compare by the AI', 'chart', { compare: 'ETH' }],
  ['a test by the AI', 'chart_test', { coin: 'ETH', enter: 'rsi < 45', hold: 10 }],
  ['after by the AI', 'chart_history', { mode: 'after', coin: 'ETH', when: 'rsi < 45' }],
  ['like by the AI', 'chart_history', { mode: 'like', coin: 'ETH' }],
  ['the chart by the AI', 'chart', { coin: 'ETH' }],
  ['lab-chart', 'lab-chart', 'eth'],
  ['lab-test', 'lab-test', 'eth rsi < 45 hold 10'],
  ['lab-after', 'lab-after', 'eth rsi < 45'],
  ['lab-like', 'lab-like', 'eth'],
]
for (const [name, tool, ask, want = 'ETH/USD Kraken'] of ASKED)
  test(`ETH on Kraken's BTC chart: ${name}`, LONG, async ($, on) => {
    const d = await desk($, on)
    await d.cmd('lab-chart', K)
    const said = typeof ask === 'string' ? await d.cmd(tool, ask) : await d.tool(tool, ask)
    expect(said.slice(0, 600)).toContain(want)
  })
test('a list of coins on Kraken\'s BTC chart is Kraken\'s, each of them', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.cmd('lab-chart', K)
  const said = await d.tool('chart_test', { coins: ['BTC', 'ETH'], enter: 'rsi < 45', hold: 10 })
  for (const coin of ['BTC/USD Kraken', 'ETH/USD Kraken']) expect(said).toContain(coin)
})
test('Kraken does not answer at all and the coin was never opened there: no alert is set on another price than the one named', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.cmd('lab-chart', K)
  d.wrap.f = (url, real) => (/kraken/i.test(url) ? { status: 503, text: 'busy' } : real(url))
  await d.wait(20 * 60_000)
  for (const words of ['sol above 9000', 'sol 9000', 'sol rsi < 30']) expect((await d.cmd('lab-alert', words)).slice(0, 160)).not.toContain('Alert set')
  expect((await d.tool('chart', { alerts: [{ coin: 'SOL', price: 9000 }] })).slice(0, 160)).not.toContain('Alert set')
  expect((await d.cmd('lab-alert', 'sol hyperliquid above 9000')).slice(0, 160)).toContain('Alert set: SOL above 9,000')
  // A test, a chart and a compare of it say that Kraken does not answer; none runs on Hyperliquid's price instead.
  expect((await d.cmd('lab-test', 'sol rsi < 45 hold 4')).slice(0, 200)).toMatch(/SOL\/USD Kraken[^]*(?:just now|again)/)
  expect((await d.cmd('lab-chart', 'compare sol')).slice(0, 200)).toMatch(/SOL\/USD Kraken/)
  expect((await d.tool('chart_test', { coins: ['BTC', 'SOL'], enter: 'rsi < 45', hold: 4 })).split('\nNext:')[0]).not.toMatch(/SOL(?!\/USD Kraken)/)
})
// A coin named alone is the chart's broker's here too, and the answer says which it took.
test('ETH on Kraken\'s BTC chart: the watchlist', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.cmd('lab-chart', K)
  // 1.5.12: the watchlist follows the rule of every other command (README: a coin typed alone stays at the chart's broker).
  expect(await d.cmd('lab-watch', 'eth')).toContain('Watchlist above the prompt: ETH/USD Kraken (')
  expect(await d.cmd('lab-watch', 'eth hyperliquid')).toContain('Watchlist above the prompt: ETH (')
  expect(await d.cmd('lab-watch', 'eth kraken')).toContain('ETH/USD Kraken')
})
test('Kraken\'s price list does not answer for a moment: the alert is on the coin named, or not set, never on another', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.cmd('lab-chart', 'eth kraken 1h')
  await d.cmd('lab-chart', K)
  d.wrap.f = (url, real) => (/Ticker/i.test(url) ? { status: 503, text: 'busy' } : real(url))
  await d.wait(20 * 60_000)
  for (const words of ['eth above 9000', 'eth 9000', 'eth rsi < 30']) expect(await d.cmd('lab-alert', words)).not.toMatch(/Alert set: (?!ETH\/USD Kraken)/)
  expect(await d.cmd('lab-alert', 'list')).not.toMatch(/BTC\/USD Kraken (?:above|below|when)/)
})
for (const who of ['kraken', 'coinbase'])
  for (const [cmd, words, want] of [
    ['lab-swarm', `SOL 1h ${who}: rsi < 30 hold 5; rsi > 70 hold 5`, /^Swarm[^\n]*SOL\/USD/],
    ['lab-swarm', `SOL ${who} 1h: rsi < 30 hold 5; rsi > 70 hold 5`, /^Swarm[^\n]*SOL\/USD/],
    ['lab-swarm', `SOL ${who} 1h rsi < 30 hold 5; rsi > 70 hold 5`, /^Swarm[^\n]*SOL\/USD/],
    ['lab-swarm', `SOL ${who}: Dip: rsi < 30 hold 5; Fade: rsi > 70 hold 5`, /^Swarm[^\n]*SOL\/USD/],
    ['lab-swarm', `SOL ${who} rsi < 30 hold 5; rsi > 70 hold 5`, /^Swarm[^\n]*SOL\/USD/],
    ['lab-scan', `rsi < 90 on ${who}`, /ETH\/USD (?:Kraken|Coinbase)/],
    ['lab-scan', `SOL ${who} rsi < 90`, /SOL\/USD (?:Kraken|Coinbase)/],
    ['lab-test', `SOL close > ema 50 hold 4 on 1h ${who}`, /^Test: SOL\/USD/],
    ['lab-alert', `SOL 90000 ${who}`, /^Alert set: SOL\/USD (?:Kraken|Coinbase) above 90,000\./],
  ] as const)
    test(`BTC on Hyperliquid: /${cmd} ${words}`, LONG, async ($, on) => {
      const d = await desk($, on)
      await d.cmd('lab-chart', H)
      const said = (await d.cmd(cmd, words)).slice(0, 500)
      expect(said).toMatch(want)
      expect(said).not.toMatch(/Not understood|out of place|not part of a formula/)
    })
/** The broker said in the rule by the AI instead of beside the coin, on Hyperliquid's BTC. */
const RULED: readonly [string, Record<string, unknown>, RegExp][] = [
  ['chart_read', { scan: 'rsi < 90 on kraken' }, /ETH\/USD Kraken/],
  ['chart_read', { scan: 'rsi < 90 on 4h on coinbase' }, /ETH\/USD Coinbase/],
  ['chart_test', { enter: 'rsi < 45 on kraken', hold: 4 }, /^Test: BTC\/USD Kraken 1h/],
  ['chart_test', { coin: 'ETH', enter: 'rsi < 45 on kraken 1h', hold: 4 }, /^Test: ETH\/USD Kraken 1h/],
  ['chart_test', { coins: ['BTC', 'ETH'], enter: 'rsi < 45 on kraken', hold: 4 }, /BTC\/USD Kraken[^]*ETH\/USD Kraken/],
  ['chart_history', { mode: 'after', coin: 'ETH', when: 'rsi < 45 on kraken' }, /ETH\/USD Kraken/],
  ['chart', { alerts: [{ coin: 'ETH', when: 'rsi < 30 on 4h on kraken' }] }, /^Alert set: ETH\/USD Kraken when rsi < 30 on 4h/],
  ['chart_test', { enter: 'rsi < 45 on coinbase', hold: 4 }, /^Test: BTC\/USD Coinbase 1h/],
  ['chart_history', { mode: 'after', when: 'rsi < 45 on coinbase' }, /BTC\/USD Coinbase/],
  ['chart', { alerts: [{ coin: 'ETH', price: 9000, note: 'on kraken' }] }, /^Alert set: ETH\/USD Kraken above 9,000\./],
  ['chart', { alerts: [{ price: 990000, note: 'on kraken' }] }, /^Alert set: BTC\/USD Kraken above 990,000\./],
  ['chart', { alerts: [{ coin: 'ETH', price: 9000, note: 'wick seen on kraken' }] }, /^Alert set: ETH above 9,000 \(wick seen on kraken\)\./],
  ['chart_read', { scan: 'oversold on kraken' }, /ETH\/USD Kraken|0 of|None/],
  ['chart_read', { scan: 'golden cross on binance' }, /BTC\/USDT Binance|0 of|None|No match/],
  ['chart_read', { scan: 'close > bb upper on kraken' }, /^(?![^]*has no \w+ pair)[^]*Scan: close > [^]*(?:Kraken|None|No match)/],
  ['chart', { alerts: [{ when: 'rsi < 30 on coinbase' }] }, /^Alert set: BTC\/USD Coinbase when/],
  ['chart', { alerts: [{ when: 'rsi < 30 on kraken' }, { coin: 'ETH', price: 90000 }] }, /^Alert set: BTC\/USD Kraken when[^]*Alert set: ETH above 90,000/],
]
for (const [tool, ask, want] of RULED)
  test(`the AI names the broker in the rule: ${tool} ${JSON.stringify(ask)}`, LONG, async ($, on) => {
    const d = await desk($, on)
    await d.cmd('lab-chart', H)
    expect((await d.tool(tool, ask)).slice(0, 1500)).toMatch(want)
  })
// A broker's name alone is the chart's coin there, at each of the four; the Coinbase stock is COIN.
for (const [who, is] of [['kraken', 'BTC/USD Kraken'], ['coinbase', 'BTC/USD Coinbase'], ['binance', 'BTC/USDT Binance'], ['bybit', 'BTC/USDT Bybit']] as const)
  test(`${who} alone is the coin on the chart there`, LONG, async ($, on) => {
    const d = await desk($, on)
    await d.cmd('lab-chart', H)
    expect((await d.cmd('lab-alert', `${who} above 200000`)).slice(0, 200)).toContain(`Alert set: ${is} above 200,000`)
    expect((await d.tool('chart', { alerts: [{ coin: who, price: 300000 }] })).slice(0, 200)).toContain(`Alert set: ${is} above 300,000`)
    expect((await d.cmd('lab-test', `${who} rsi < 45 hold 4`)).slice(0, 200)).toContain(`Test: ${is}`)
    expect((await d.cmd('lab-chart', who)).slice(0, 200)).toContain(is)
  })

/**
 * Whatever stands where an alert's coin belongs is a name: a coin the broker has, or nothing is set. ETH is on the chart in
 * all of these and is never the answer unless no coin was named.
 */
const HE = 'eth hyperliquid 1h', KE = 'eth kraken 1h', BE = 'eth binance 1h'
const NAMED: readonly [string | null, string, RegExp][] = [
  [null, 'bitcoin 100000 on kraken', /^Alert set: BTC\/USD Kraken above 100,000\./],
  [null, 'shiba 100000 on kraken', /^Kraken has no SHIBA pair/],
  [null, 'solana 300 on kraken', /^Alert set: SOL\/USD Kraken above 300\./],
  [null, 'when bitcoin hits 100000 on kraken', /^Alert set: BTC\/USD Kraken above 100,000\./],
  [null, 'when shiba hits 100000 on kraken', /^Kraken has no SHIBA pair/],
  [null, 'bitcoin cash above 500 on kraken', /^Kraken has no BCH pair/],
  [null, 'bitcoin rsi < 30 on kraken', /^Alert set: BTC\/USD Kraken when /],
  [null, 'shiba rsi < 30 on kraken', /^Kraken has no SHIBA pair/],
  [null, 'gold 9000 on kraken', /^Kraken has crypto coins, not Gold, so no alert was set\.\nNext: \/lab-alert gold 9000/],
  [null, 's&p 500 9000 on kraken', /^Kraken has crypto coins, not S&P 500/],
  [null, 'eur/usd 1.5 on kraken', /^Kraken has crypto coins, not EUR\/USD/],
  [null, 'nvda 900 on coinbase', /^Coinbase has crypto coins, not NVDA/],
  [null, 'support 5000 on kraken', /^Kraken has no SUPPORT pair/],
  [null, 'not 0.5 on kraken', /^Kraken has no NOT pair/],
  [null, 'bitcoin 100000 on hyperliquid', /^Alert set: BTC above 100,000\./],
  [null, 'shiba 100000 on hyperliquid', /^No Hyperliquid perp named shiba/],
  [null, 'bitcoin above 100000 on hyperliquid', /^Alert set: BTC above 100,000\./],
  [null, 'gold 9000 on hyperliquid', /^Alert set: Gold above 9,000\./],
  [null, 'btc 990000 on hyperliquid', /^Alert set: BTC above 990,000\./],
  [null, 'alert me on kraken when btc hits 90000', /^Alert set: BTC\/USD Kraken above 90,000\./],
  [null, 'on kraken tell me when btc goes above 90000', /^Alert set: BTC\/USD Kraken above 90,000\./],
  [null, 'price of btc above 90000 on kraken', /^Alert set: BTC\/USD Kraken above 90,000\./],
  [null, 'let me know when sol drops below 5 on kraken', /^Alert set: SOL\/USD Kraken below 5/],
  [null, 'btc rsi < 30 on kraken', /^Alert set: BTC\/USD Kraken when rsi/],
  [null, 'golden cross on kraken', /^Alert set: ETH\/USD Kraken when sma/],
  [null, 'oversold on kraken', /^Alert set: ETH\/USD Kraken when rsi/],
  [null, 'above 9000 on kraken', /^Alert set: ETH\/USD Kraken above 9,000\./],
  [null, 'tell me when above 9000 on kraken', /^Alert set: ETH\/USD Kraken above 9,000/],
  [null, 'ta.rsi(close, 14) < 30 on kraken', /^Alert set: ETH\/USD Kraken when rsi/],
  [null, 'btc above 90000 or sol below 5 on kraken', /^Alerts set: BTC\/USD Kraken above 90,000 · SOL\/USD Kraken below 5\./],
  [null, 'tell me when btc hits 900000', /^Alert set: BTC(?:\/USD Kraken)? above 900,000\./],
  [null, 'alert me when rsi drops below 30', /^(?!Alerts? set: BTC)/],
  [null, 'tell me when rsi < 30', /^Alert set: ETH(?:\/USD Kraken)? when rsi < 30/],
  [null, 'tell me when above 9000', /^Alert set: ETH(?:\/USD Kraken)? above 9,000\./],
  [null, 'price > ema 50', /^(?:Alert set: ETH(?:\/USD Kraken)? when|ETH(?:\/USD Kraken)?:) close > ema 50/],
  [null, 'if $sol above 9000', /^Alert set: SOL(?:\/USD Kraken)? above 9,000\./],
  [null, 'me above 2', /^(?!Alerts? set: ETH)/],
  [null, 'btc above 900000 breakout on kraken', /^Alert set: BTC\/USD Kraken above 900,000 \(breakout\)\./],
  [null, 'btc above 900000 breakout on hyperliquid', /^Alert set: BTC above 900,000 \(breakout\)\./],
  [null, 'above 9000 retest on coinbase', /^Alert set: ETH\/USD Coinbase above 9,000 \(retest\)\./],
  [null, 'btc above 90000 on kraken or sol below 5 on coinbase', /^Two brokers in one alert, so none was set\./],
  [null, 'btc kraken above 900000 or eth coinbase below 100', /^Alerts set: BTC\/USD Kraken above 900,000 · ETH\/USD Coinbase below 100\./],
  [null, 'btc kraken above 900000 or eth kraken below 100', /^Alerts set: BTC\/USD Kraken above 900,000 · ETH\/USD Kraken below 100\./],
  [null, 'tell me when btc kraken above 900000 or sol coinbase below 5', /^Alerts set: BTC\/USD Kraken above 900,000 · SOL\/USD Coinbase below 5\./],
  [null, 'btc kraken 900000, sol coinbase 5', /^Alerts set: BTC\/USD Kraken above 900,000 · SOL\/USD Coinbase below 5\./],
  [null, 'btc above 900000 or sol kraken below 5', /^Alerts set: BTC(?:\/USD Kraken)? above 900,000 · SOL\/USD Kraken below 5\./],
  [null, 'btc kraken 900000 on kraken', /^Alert set: BTC\/USD Kraken above 900,000\. /],
  [null, 'btc kraken above 900000', /^Alert set: BTC\/USD Kraken above 900,000\./],
  [null, 'btc/eur kraken above 900000', /^Alert set: BTC\/EUR Kraken above 900,000\./],
  [null, 'kraken btc above 900000', /^Alert set: BTC\/USD Kraken above 900,000\./],
  [null, 'btc at 900000 on kraken', /^Alert set: BTC\/USD Kraken above 900,000\./],
  [null, '900000 btc on kraken', /^Alert set: BTC\/USD Kraken above 900,000\./],
  [null, '9000 sol', /^Alert set: SOL(?:\/USD Kraken)? above 9,000\./],
  [null, 'above 9000 sol', /^Alert set: SOL(?:\/USD Kraken)? above 9,000\./],
  [null, '9000 sol breakout', /^Alert set: SOL(?:\/USD Kraken)? above 9,000 \(breakout\)\./],
  [null, '9000 near the top', /^Alert set: ETH(?:\/USD Kraken)? above 9,000 \(near the top\)\./],
  [null, '9000 gold', /^Alert set: Gold above 9,000\./],
  [null, '9000 breakout', /^Alert set: ETH(?:\/USD Kraken)? above 9,000 \(breakout\)\./],
  [null, 'btc 900000 or sol 9000 on kraken', /^Alerts set: BTC\/USD Kraken above 900,000 · SOL\/USD Kraken above 9,000\./],
  [null, 'when sol hits 9000 on kraken', /^Alert set: SOL\/USD Kraken above 9,000\./],
  [null, 'sol above 9k on kraken', /^Alert set: SOL\/USD Kraken above 9,000\./],
  [KE, 'above sol 9000', /^Alert set: SOL\/USD Kraken above 9,000\./],
  [KE, 'btc above 90000 or sol below 5', /^Alerts set: BTC\/USD Kraken above 90,000 · SOL\/USD Kraken below 5\./],
  [KE, 'btc above 90000 or btc below 100', /^Alerts set: BTC\/USD Kraken above 90,000 · BTC\/USD Kraken below 100\./],
  [KE, 'above 9000 or btc below 100', /^Alerts set: ETH\/USD Kraken above 9,000 · BTC\/USD Kraken below 100\./],
  [KE, 'btc hyperliquid above 990000 or sol below 5', /^Alerts set: BTC above 990,000 · SOL below 5\./],
  [KE, 'btc above 90000 and rsi < 30', /^(?!Alerts? set: ETH)/],
]
// Twenty sentences on one desk: a desk for each made this file run for ten minutes, the most a file may take.
const PER_DESK = 20
const TYPED = NAMED.flatMap(([only, words, want]) => (only === null ? [HE, KE] : [only]).map(chart => [chart, words, want] as const))
for (let from = 0; from < TYPED.length; from += PER_DESK)
  test(`alerts are about the coin they name, sentences ${from + 1} to ${Math.min(TYPED.length, from + PER_DESK)} of ${TYPED.length}`, LONG, async ($, on) => {
    const d = await desk($, on)
    const wrong: string[] = []
    for (const [chart, words, want] of TYPED.slice(from, from + PER_DESK)) {
      await d.cmd('lab-chart', chart)
      await d.cmd('lab-alert', 'clear')
      const said = (await d.cmd('lab-alert', words)).slice(0, 200)
      if (!want.test(said)) wrong.push(`${chart}: "${words}" => ${said} (wanted ${want})`)
    }
    expect(wrong).toEqual([])
  })
test('a coin the broker does not answer for is not set on the chart\'s coin either', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.cmd('lab-chart', KE)
  d.wrap.f = (url, real) => (/kraken/.test(url) ? { status: 500, text: '' } : real(url))
  expect(await d.cmd('lab-alert', 'xmr 200 on kraken')).toMatch(/^Kraken .*could not be opened|^Kraken is not answering/)
  expect(await d.cmd('lab-alert', '')).toMatch(/^No alerts set\./)
})
test('a scan at a broker names the coins it left out, and why', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.cmd('lab-chart', 'btc kraken 1h')
  await d.cmd('lab-watch', 'BTC ETH SOL HYPE')
  expect(await d.cmd('lab-scan', 'rsi < 99 on kraken')).toMatch(/Not on Kraken: HYPE\./)
  await d.wait(120_000)
  d.wrap.f = (url, real) => (/kraken/.test(url) && /ETH|SOL/.test(url) ? { status: 500, text: '' } : real(url))
  const said = await d.cmd('lab-scan', 'rsi < 99 on coinbase')
  expect(said).toMatch(/Not on Coinbase: HYPE\./)
  expect(said).not.toMatch(/did not answer/)
})
test('a scan at a broker that does not answer for some coins says which', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.cmd('lab-chart', 'btc kraken 1h')
  await d.cmd('lab-watch', 'BTC ETH SOL')
  d.wrap.f = (url, real) => (/kraken/.test(url) && /ETH|SOL/.test(url) ? { status: 500, text: '' } : real(url))
  expect(await d.cmd('lab-scan', 'rsi < 99 on kraken')).toMatch(/Not read, Kraken did not answer: ETH, SOL\. Try again in a minute\./)
})
test('kPEPE is a thousand PEPE: never read as the price of one', LONG, async ($, on) => {
  const d = await desk($, on)
  d.wrap.f = withPepe
  await d.cmd('lab-chart', KE)
  expect(await d.cmd('lab-alert', 'kPEPE above 0.014 on kraken')).toMatch(/^Kraken counts PEPE one by one, and kPEPE is a thousand of them, so no alert was set\./)
  expect(await d.cmd('lab-alert', 'kPEPE above 0.014')).not.toMatch(/PEPE\/USD Kraken/)
  expect(await d.cmd('lab-alert', 'pepe above 9000')).toMatch(/^Alert set: PEPE\/USD Kraken above 9,000\./)
  await d.cmd('lab-chart', BE)
  expect(await d.cmd('lab-alert', '')).toMatch(/PEPE\/USD Kraken/)
})
