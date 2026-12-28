// Sentences people type or their AI asks, on a chart of another broker: whose coin each of them becomes (more in br_typed).
import { expect, test } from 'claude-code/testing'
import { LONG, desk } from './fixtures-br'

/**
 * Whatever stands where an alert's coin belongs is a name: a coin the broker has, or nothing is set. ETH is on the chart in
 * all of these and is never the answer unless no coin was named.
 */
const HE = 'eth hyperliquid 1h', KE = 'eth kraken 1h'
const NAMED: readonly [string | null, string, RegExp][] = [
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
for (const [only, words, want] of NAMED)
  for (const chart of only === null ? [HE, KE] : [only])
    test(`alert, ${chart}: "${words}" is about the coin it names`, LONG, async ($, on) => {
      const d = await desk($, on)
      await d.cmd('lab-chart', chart)
      expect((await d.cmd('lab-alert', words)).slice(0, 200)).toMatch(want)
    })
