import { expect, test } from 'claude-code/testing'
import { LONG, desk } from './fixtures-br'

/** A coin said by its name in words, or as a dollar pair, is that coin everywhere a coin is asked for; [the words, on a Hyperliquid chart, on a Kraken chart]. */
const no = /No (?:perp|Hyperliquid perp) named|has no \w+ pair/
const SAY: [string, string, RegExp, RegExp][] = [
  ['lab-chart', 'bitcoin 4h', /^BTC 4h chart open/, /^BTC\/USD Kraken 4h chart open/],
  ['lab-chart', 'solana', /^SOL \w+ chart open/, /^SOL\/USD Kraken 1h chart open/],
  ['lab-chart', 'bitcoin cash 1h', no, no],
  ['lab-chart', 'ethereum classic 1h', no, no],
  ['lab-chart', 'ETH/USDT', /^ETH \w+ chart open/, /^ETH\/USDT Kraken 1h chart open/],
  ['lab-chart', 'btcusdt 15m', /^BTC 15m chart open/, /^BTC\/USDT Kraken 15m chart open/],
  ['lab-chart', 'btc-usd', /^BTC \w+ chart open/, /^BTC\/USD Kraken 1h chart open/],
  ['lab-chart', 'ETH/EUR', no, /^ETH\/EUR Kraken 1h chart open/],
  ['lab-chart', 'solana kraken', /^SOL\/USD Kraken/, /^SOL\/USD Kraken/],
  ['lab-chart', 'bitcoin on coinbase 4h', /^BTC\/USD Coinbase 4h/, /^BTC\/USD Coinbase 4h/],
  ['lab-chart', 'bitcoin cash on kraken', /^Kraken has no BCH pair/, /^Kraken has no BCH pair/],
  ['lab-chart', 'eur/usd', /^EUR\/USD \w+ chart open/, /^EUR\/USD 1h chart open/],
  ['lab-chart', 'gold', /^Gold /, /^Gold /],
  ['lab-alert', 'bitcoin 900000', /^Alert set: BTC above 900,000\. /, /^Alert set: BTC\/USD Kraken above 900,000\. /],
  ['lab-alert', 'bitcoin cash 900000', no, no],
  ['lab-alert', '900000 bitcoin', /^Alert set: BTC above 900,000\. /, /^Alert set: BTC\/USD Kraken above 900,000\. /],
  ['lab-alert', '900000 solana breakout', /^Alert set: SOL above 900,000 \(breakout\)/, /^Alert set: SOL\/USD Kraken above 900,000 \(breakout\)/],
  ['lab-alert', 'tell me when ethereum hits 90000', /^Alert set: ETH above 90,000\. /, /^Alert set: ETH\/USD Kraken above 90,000\. /],
  ['lab-alert', 'eth/usdt above 90000', /^Alert set: ETH above 90,000\. /, /^Alert set: ETH\/USDT Kraken above 90,000\. /],
  ['lab-alert', 'bitcoin 900000 on kraken', /^Alert set: BTC\/USD Kraken above 900,000\. /, /^Alert set: BTC\/USD Kraken above 900,000\. /],
  ['lab-alert', 'bitcoin cash 900000 on kraken', /^Kraken has no BCH pair/, /^Kraken has no BCH pair/],
  ['lab-alert', 'solana rsi < 5', /^Alert set: SOL when /, /^Alert set: SOL\/USD Kraken when /],
  ['lab-alert', 'btc above 900000 or solana below 1', /^Alerts set: BTC above 900,000 · SOL below 1\./, /^Alerts set: BTC\/USD Kraken above 900,000 · SOL\/USD Kraken below 1\./],
  ['lab-alert', 'solana kraken above 9000 or bitcoin coinbase below 1', /^Alerts set: SOL\/USD Kraken above 9,000 · BTC\/USD Coinbase below 1\./, /^Alerts set: SOL\/USD Kraken above 9,000 · BTC\/USD Coinbase below 1\./],
  ['lab-alert', 'btc above 900000 bitcoin crash', /^Alert set: BTC above 900,000 \(bitcoin crash\)/, /^Alert set: BTC\/USD Kraken above 900,000 \(bitcoin crash\)/],
  ['lab-alert', 'ethereum classic above 900000 on hyperliquid', no, no],
  // In the watchlist too a coin typed alone is the chart's broker's (pc_lists.test.tsx).
  ['lab-watch', 'bitcoin ethereum solana', /^Watchlist above the prompt: BTC, ETH, SOL /, /^Watchlist above the prompt: BTC\/USD Kraken, ETH\/USD Kraken, SOL\/USD Kraken /],
  ['lab-test', 'solana rsi < 40 hold 5', /^Test: SOL \w+ on Hyperliquid/, /^Test: SOL\/USD Kraken 1h/],
  ['lab-test', 'bitcoin on kraken rsi < 40 hold 5', /^Test: BTC\/USD Kraken/, /^Test: BTC\/USD Kraken/],
  ['lab-after', 'bitcoin rsi < 40', /^History: BTC /, /^History: BTC\/USD Kraken /],
  ['lab-like', 'solana', /^Moments like now: SOL /, /^Moments like now: SOL\/USD Kraken /],
]
for (const [k, chart] of ['eth hyperliquid 1h', 'doge kraken 1h'].entries())
  test(`coin names in words on ${chart}`, LONG, async ($, on) => {
    const d = await desk($, on)
    const wrong: string[] = []
    for (const [c, s, home, kraken] of SAY) {
      await d.cmd('lab-chart', chart)
      await d.cmd('lab-alert', 'clear')
      const said = (await d.cmd(c, s)).replace(/\s+/g, ' ')
      if (!(k === 0 ? home : kraken).test(said)) wrong.push(`${c} ${s} => ${said.slice(0, 130)}`)
    }
    expect(wrong).toEqual([])
  })

test('coin names in words from Claude: chart, compare, alerts, test', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.cmd('lab-chart', 'doge kraken 1h')
  expect(await d.tool('chart', { coin: 'Bitcoin' })).toMatch(/Chart: BTC/)
  await d.cmd('lab-chart', 'doge kraken 1h')
  expect(await d.tool('chart', { alerts: [{ coin: 'Solana', price: 9000 }, { coin: 'ethereum kraken', price: 90000 }] })).toMatch(/Alert set: SOL[^]*Alert set: ETH\/USD Kraken above 90,000/)
  expect(await d.tool('chart', { alerts: [{ coin: 'bitcoin cash', price: 9000 }] })).not.toMatch(/Alert set/)
  expect(await d.tool('chart', { compare: 'solana' })).toMatch(/SOL(?:\/USD Kraken)? is on the DOGE\/USD Kraken chart/)
  expect(await d.tool('chart_test', { coin: 'Solana', enter: 'rsi < 40', hold: 5, mark: false })).toMatch(/Test: SOL/)
})
