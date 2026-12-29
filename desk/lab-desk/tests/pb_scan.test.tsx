// The watchlist scan: a coin that could not be read is never one that does not match.

import { expect, test } from 'claude-code/testing'

import { H, LONG, desk, rowsOf, wave } from './fixtures-nums'

test('nothing read is no "no matches": the scan says so, and its next step is the same scan, which then answers', LONG, async ($, on) => {
  const down = new Set<string>()
  const d = await desk($, on, { candles: () => rowsOf(wave(400, H), H), candleStatus: coin => (down.has(coin) ? 503 : undefined) })
  await d.cmd('lab-watch', 'btc eth sol')
  await d.cmd('lab-chart', 'btc 1h')
  for (const c of ['BTC', 'ETH', 'SOL']) down.add(c)
  await d.wait(6 * 60_000)
  for (const words of ['rsi > 101', 'oversold', 'rsi > 0 on 4h']) {
    for (const text of [await d.cmd('lab-scan', words), await d.tool('chart_read', { scan: words })]) {
      expect(text).not.toMatch(/no matches|no candles/i)
      expect(text).toMatch(/BTC, ETH, SOL could not be read just now/)
      expect(text).toContain(`\nNext: /lab-scan ${words}`)
    }
  }
  // One of three answers: "no matches" is said of that one, the others are named as unread.
  down.delete('ETH')
  const part = await d.cmd('lab-scan', 'rsi > 100')
  expect(part).toMatch(/No matches in the 1 coin read\./)
  expect(part).toMatch(/could not be read just now.*: BTC, SOL/i)
  expect(part).toMatch(/\nNext: \/lab-scan rsi > 100$/)
  // A match among those read is still opened.
  const hit = await d.cmd('lab-scan', 'rsi > 0')
  expect(hit).toMatch(/Matches: ETH/)
  expect(hit).toMatch(/could not be read just now.*: BTC, SOL/i)
  expect(hit).toMatch(/\nNext: \/lab-chart ETH 1h/)
  down.clear()
  await d.wait(120_000)
  expect(await d.cmd('lab-scan', 'rsi > 100')).toMatch(/No matches right now\.\nNot now: BTC/)
})
