import { expect, test } from 'claude-code/testing'
import { HOUR, LONG, desk } from './fixtures-rev'

// The broker's name last, after a rule or a price: the same words at each broker; the chart shows another coin.
for (const who of ['kraken', 'binance', 'bybit', 'coinbase'])
  for (const [cmd, words, want] of [
    ['lab-test', 'BTC rsi < 40 hold 4 on 1h', /BTC\/USDT? /],
    ['lab-alert', 'BTC above 90000 on', /BTC\/USDT? /],
    ['lab-after', 'BTC rsi < 40 on 1h', /BTC\/USDT? /],
  ] as const)
    test(`WORDS ${who}: /${cmd} ${words} ${who}, chart on ETH`, LONG, async ($, on) => {
      const d = await desk($, on, { step: HOUR, count: 400 })
      await d.cmd('lab-chart', 'ETH 1h')
      const said = (await d.cmd(cmd, `${words} ${who}`)).replace(/\s+/g, ' ')
      expect(said.slice(0, 270)).toMatch(want)
    })
