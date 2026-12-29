// Sentences people type or their AI asks, on a chart of another broker: whose coin each of them becomes (more in br_typed).
import { expect, test } from 'claude-code/testing'
import { LONG, desk } from './fixtures-br'

/**
 * Whatever stands where an alert's coin belongs is a name: a coin the broker has, or nothing is set. ETH is on the chart in
 * all of these and is never the answer unless no coin was named.
 */
const HE = 'eth hyperliquid 1h', KE = 'eth kraken 1h'
const NAMED: readonly [string | null, string, RegExp][] = [
  [null, 'bitcoin 100000 on kraken', /^Alert set: BTC\/USD Kraken above 100,000\./],
  [null, 'solana 300 on kraken', /^Alert set: SOL\/USD Kraken above 300\./],
  [null, 'when bitcoin hits 100000 on kraken', /^Alert set: BTC\/USD Kraken above 100,000\./],
  [null, 'bitcoin cash above 500 on kraken', /^Kraken has no BCH pair/],
  [null, 'bitcoin rsi < 30 on kraken', /^Alert set: BTC\/USD Kraken when rsi < 30 on 1h\./],
  [null, 'gold 9000 on kraken', /^Kraken has crypto coins, not Gold, so no alert was set\.\nNext: \/lab-alert gold 9000/],
  [null, 's&p 500 9000 on kraken', /^Kraken has crypto coins, not S&P 500/],
  [null, 'eur/usd 1.5 on kraken', /^Kraken has crypto coins, not EUR\/USD/],
  [null, 'nvda 900 on coinbase', /^Coinbase has crypto coins, not NVDA/],
  [null, 'support 5000 on kraken', /^Kraken has no SUPPORT pair/],
  [null, 'not 0.5 on kraken', /^Kraken has no NOT pair/],
  [null, 'bitcoin 100000 on hyperliquid', /^Alert set: BTC above 100,000\./],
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
]
for (const [only, words, want] of NAMED)
  for (const chart of only === null ? [HE, KE] : [only])
    test(`alert, ${chart}: "${words}" is about the coin it names`, LONG, async ($, on) => {
      const d = await desk($, on)
      await d.cmd('lab-chart', chart)
      expect((await d.cmd('lab-alert', words)).slice(0, 200)).toMatch(want)
    })
