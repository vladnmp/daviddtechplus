// A rule that reads volume, in any of its functions, runs on the broker's own candles alone: the older ones of another broker carry none.

import { expect, mock, test } from 'claude-code/testing'

import type { On } from 'claude-code'
import type { Engine } from 'claude-code/testing'

import { NOW, candlesFixture, engine, typed } from './fixtures'
import { brokers } from './fixtures-brokers'
import { memStore } from './fixtures-t'

declare const setTimeout: (f: () => void, ms: number) => unknown

async function desk($: Engine, on: On): Promise<(args: string) => Promise<string>> {
  let now = NOW
  const b = brokers(() => now)
  engine(on, { get: b.get, candles: () => candlesFixture(400), markets: true })
  const clock = mock.clock(on, { now: NOW })
  memStore(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  return async args => {
    let is = false
    const p = $.command.run(typed('lab-test', args))
    p.then(() => { is = true }, () => { is = true })
    while (!is) {
      await new Promise<void>(r => setTimeout(() => r(), 1))
      now += 50
      await clock.advance(50)
    }
    return String(((await p) as { text?: string }).text ?? '')
  }
}

test('vwma, vwap and volume rules on Kraken never read the older candles that carry no volume', { timeoutMs: 60_000 }, async ($, on) => {
  const run = await desk($, on)
  for (const rule of ['volume > 5 hold 5', 'close > vwma 20 hold 5', 'rsi < 45 exit close > vwma 20', 'close > ta.vwma(close, 20) hold 5']) {
    const r = await run(`btc kraken ${rule} on 1h`)
    expect(`${rule}: ${/ran on Kraken's own candles alone/.test(r)}`).toBe(`${rule}: true`)
  }
  expect(await run('btc kraken rsi < 45 hold 10 on 1h')).toContain('Kraken + Coinbase')
})
