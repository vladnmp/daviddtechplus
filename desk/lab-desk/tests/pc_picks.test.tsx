// 1.5.12, the brokers: the Coin and Broker menus while a broker is slow. The last pick wins, and what was picked before it is not lost.
import { expect, test } from 'claude-code/testing'

import { LONG, desk } from './fixtures-br'
import { mountAt } from './fixtures-d'

test('the last pick wins, however slow a broker is, and a later coin or timeframe holds', LONG, async ($, on) => {
  let gate: Promise<void> | null = null
  let open = (): void => undefined
  // Kraken takes its time; the others answer at once.
  on('http.fetch', { url: /kraken/ }, async (_, e, next) => {
    if (gate) await gate
    return next(e)
  })
  const slow = () => { gate = new Promise(done => { open = () => { gate = null; done() } }) }
  const toasts: string[] = []
  on('ui.toast', (_, e) => { toasts.push(e.text); return { value: undefined } })
  const d = await desk($, on)
  const at = async () => /Chart: (.+?), \d+ candles/.exec(await d.tool('chart_read', {}))?.[1]
  const picks = async (from: string, list: readonly (readonly [string, string])[]) => {
    await d.cmd('lab-chart', from)
    const ui = await mountAt($, 'desktop', 120, 40)
    if (await ui.find({ key: 'guide-skip' })) await ui.press({ key: 'guide-skip' })
    // Prices read a moment ago are not asked for again: old ones, so Kraken is waited for each time.
    await d.wait(60_000)
    slow()
    for (const [key, value] of list) {
      if (key === 'interval') await ui.press({ key: `iv-${value}` })
      else await ui.select({ key, value })
      await d.wait(400)
    }
    open()
    await d.wait(3_000)
    await ui.unmount()
    return [await at(), ...toasts.splice(0).filter(t => /no |not /.test(t))].join(' | ')
  }
  expect(await picks('btc hyperliquid 1h', [['broker', 'kraken'], ['broker', 'bybit']])).toBe('BTC/USDT Bybit 1h')
  expect(await picks('btc hyperliquid 1h', [['broker', 'kraken'], ['broker', 'home']])).toBe('BTC 1h')
  expect(await picks('btc hyperliquid 1h', [['broker', 'kraken'], ['interval', '4h']])).toBe('BTC/USD Kraken 4h')
  expect(await picks('btc hyperliquid 1h', [['broker', 'kraken'], ['coin', 'SOL']])).toBe('SOL/USD Kraken 1h')
  expect(await picks('btc bybit 1h', [['broker', 'kraken'], ['coin', 'bybit:ETH/USDT'], ['interval', '15m']])).toBe('ETH/USDT Kraken 15m')
  // One pick alone goes on as before.
  expect(await picks('btc hyperliquid 1h', [['broker', 'kraken']])).toBe('BTC/USD Kraken 1h')
  expect(await picks('eth kraken 1h', [['coin', 'kraken:SOL/USD']])).toBe('SOL/USD Kraken 1h')
  expect(await picks('eth hyperliquid 1h', [['coin', 'xyz:GOLD']])).toBe('Gold 1h')
})
