import { expect, test } from 'claude-code/testing'
import { HOUR, LONG, desk } from './fixtures-rev'

// The candles of an open chart are asked for and the answer never comes (the line dropped while it was awaited); then the
// broker answers again. The coin's candles must not wait for that lost answer. Asked for soon: the test engine drops an
// answer it is kept waiting for after 10 s of the PC's own time, which would hide it.
for (const who of ['kraken', 'binance', 'bybit', 'coinbase'])
  test(`one answer of ${who} that never comes: the coin's candles are read again after it`, LONG, async ($, on) => {
    const d = await desk($, on, { step: HOUR, count: 400 })
    await d.cmd('lab-chart', `SOL ${who} 1h`)
    await d.wait(5_000)
    d.hold.get = true
    await d.wait(65_000)
    d.hold.get = false
    await d.wait(120_000)
    const again = await d.within(d.cmd('lab-test', `SOL ${who} rsi < 40 hold 4 on 1h`), 15_000)
    expect((again ?? 'nothing said for 15 seconds').replace(/\s+/g, ' ').slice(0, 200)).toMatch(/^Test: SOL/)
  })
