import { expect, test } from 'claude-code/testing'
import { LONG, desk } from './fixtures-pa'

/** Everyday forms of words, the desk's own words explained, rules said back in words, and fields nobody could read (finds 18, 36, 92, 19, 7, 121, M23, 127, 89). */
const next = (s: string) => s.split('\n').findLast(l => l.startsWith('Next: '))?.slice(6) ?? ''

test('/lab-chart takes the view words, usual timeframes and names with a word too many; a broker typed wrong is named', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.cmd('lab-chart', 'btc 1h')
  const wrong: string[] = []
  for (const [args, want] of [
    ['btc 4 h', /^BTC 4h chart open/],
    ['btc 60m', /^BTC 1h chart open/],
    ['doge coin', /^DOGE 1h chart open/],
    ['nvda stock 4h', /^NVDA 4h chart open/],
    ['btc 1h', /^BTC 1h chart open/],
    ['earlier', /^Moved one page back/],
    ['now', /^Back to the live chart/],
    ['back to live', /^The chart is live already/],
    ['2026-11-10', /^(?!No perp)/],
    ['live', /^Back to the live chart/],
    ['practise', /^Practice \(Replay\) from the /],
    ['live', /^Live again|^Back to (?:the )?live|^Practice/],
    ['practice yesterday', /^Practice \(Replay\) from the 2026-11-1\d/],
    ['practice off', /./],
  ] as const) {
    const said = await d.cmd('lab-chart', args)
    if (!want.test(said)) wrong.push(`${args} => ${said.slice(0, 160)}`)
  }
  expect(wrong).toEqual([])
  const krakn = await d.cmd('lab-chart', 'btc krakn 4h')
  expect(krakn).toMatch(/Hyperliquid, Kraken, Coinbase, Binance and Bybit, not from krakn/)
  expect(next(krakn)).toBe('/lab-chart btc kraken 4h')
  expect(await d.type(next(krakn))).toMatch(/^BTC\/USD Kraken 4h chart open/)
  const okx = await d.cmd('lab-chart', 'eth okx')
  expect(okx).toMatch(/not from okx/)
  expect(await d.type(next(okx))).toMatch(/^ETH/)
})

test('the desk explains its own words, and a rule is said back in the words a member types', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.cmd('lab-chart', 'btc 1h')
  const wrong: string[] = []
  for (const [args, want] of [
    ['what funding', /pays the other every hour/],
    ['what is a perp', /no end date/],
    ['what is open interest?', /all perp positions/],
    ['what spot', /the coin itself/],
    ['what mood', /RSI 14/],
    ['what does rsi mean', /^RSI/],
    ['whats rsi?', /^RSI/],
    ['moving average 50', /SMA 50/],
  ] as const) {
    const said = await d.cmd('lab-ind', args)
    if (!want.test(said)) wrong.push(`${args} => ${said.slice(0, 160)}`)
  }
  expect(wrong).toEqual([])
  expect(await d.tool('chart_read', { learn: 'funding' })).toMatch(/pays the other every hour/)
  // No reply about a rule in short words shows it as code.
  for (const said of [await d.cmd('lab-alert', 'btc rsi under 30'), await d.cmd('lab-alert', 'list'), await d.cmd('lab-scan', 'oversold'), await d.cmd('lab-scan', 'close > ema 200 and rsi < 40'), await d.tool('chart_read', { scan: 'rsi < 60' })]) {
    expect(said).not.toMatch(/ta\.\w+\(/)
    expect(said).toMatch(/\brsi < (?:30|40|60)/)
  }
  // It is kept as it was, so a window of an older version reads it.
  expect(JSON.stringify(d.store.get('alerts'))).toContain('ta.rsi(close, 14) < 30')
  // A formula of the member's own stays as they wrote it.
  expect(await d.cmd('lab-scan', 'ta.ema(close, 20) - ta.ema(close, 50) > 0')).toMatch(/^Scan: (?:ta\.ema\(close, 20\) - ta\.ema\(close, 50\)|ema 20 - ema 50) > 0/)
})

test('a field the desk cannot read is said; one in a near shape is read', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.cmd('lab-chart', 'btc 1h')
  expect(await d.tool('chart', { marks: 'support at 90000' })).toMatch(/^marks not read: give a list, like/m)
  expect(await d.tool('chart', { alerts: 90000 })).toMatch(/^alerts not read: give a list, like/m)
  expect(await d.tool('chart', { clear_marks: 'maybe' })).toMatch(/^clear_marks not read: give true or false\./m)
  expect(await d.tool('chart', { alerts: { price: 90000 } })).toMatch(/Alert set: BTC below 90,000/)
  expect(await d.tool('chart', { marks: [{ price: 90000, label: 'mine' }] })).toContain('mine')
  expect(await d.tool('chart', { clear_marks: 'true' })).toMatch(/cleared/i)
  expect(await d.tool('chart', { watchlist: ['BTC', 'SOL'] })).toMatch(/BTC[^\n]*SOL/)
  expect(await d.tool('chart', { interval: 240 })).toMatch(/^Chart: BTC 4h/m)
  expect(await d.tool('chart', { coin: ['ETH'] })).toMatch(/^Chart: ETH 4h/m)
  // A call in the right shape says nothing of the kind.
  expect(await d.tool('chart', { coin: 'BTC', add: ['ema 20'], clear: false, readout: 0 })).not.toMatch(/not read:/)
})

test('switched off or cleared when nothing was on: said so; a coin its broker does not have is named, and the list before comes back', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.cmd('lab-chart', 'btc 1h')
  expect(await d.cmd('lab-tv', 'off')).toMatch(/were not on/)
  expect(await d.cmd('lab-tv', 'clear')).toMatch(/nothing to clear/)
  await d.cmd('lab-watch', 'btc eth')
  const said = await d.cmd('lab-watch', 'btc kraken, matic binance')
  // One way for both repairs of this find: the coins that are there are watched, the other is named, nothing is lost.
  expect(said).toMatch(/Before: BTC, ETH; \/lab-watch undo brings it back\./)
  expect(said).toMatch(/Binance has no MATIC pair/)
  expect(await d.type(next(said))).toMatch(/^BTC\/USD Kraken [^\n]*chart open/)
  await d.cmd('lab-watch', 'undo')
  expect(d.store.get('watch')).toEqual(['BTC', 'ETH'])
})

test('no reply a member meets in a day holds a word of the never-list', LONG, async ($, on) => {
  const d = await desk($, on)
  const NEVER = /\b(?:buy|sell|signals?|targets?|edge|expected move|sealed|first|only)\b/i
  // "read-only", and words of the judging files (honest.ts, history.ts, swarm.ts), which stay as they are. The rules file's example is known by its text in files saved before.
  const JUDGE = /\bread-only\b|^3\. Only with the 1d trend|\bfirst 70%|first candle of each run|\bfirst half\b/gim
  const found: string[] = []
  for (const line of ['/lab-chart btc 1h', '/lab', '/lab help', '/lab help all', '/lab new', '/lab tour', '/lab tour next', '/lab tour next', '/lab tour off', '/lab-mark support', '/lab-mark 90000 floor', '/lab-mark plan 97000 stop 95000 take 101000', '/lab-mark', '/lab-mark help', '/lab-mark fib', '/lab-alert', '/lab-alert btc 120000', '/lab-alert list', '/lab-alert rsi < 30', '/lab-watch', '/lab-watch list', '/lab-scan now', '/lab-scan rsi < 40', '/lab-ind', '/lab-ind trend', '/lab-ind what rsi', '/lab-ind undo', '/lab-ind export pine', '/lab-fee', '/lab-fee help', '/lab-rules', '/lab-rules add no trades at night', '/lab-trades', '/lab-tv', '/lab-after rsi < 45', '/lab-like', '/lab-test close > ema 20 hold 5', '/lab-test rsi < 0 hold 5', '/lab-second-look long btc here', '/lab-workshop', '/lab-workshop list', '/lab-chart practice', '/lab-chart next', '/lab-chart practice off', '/lab-chart save', '/lab-chart compare eth', '/lab-chart undo', '/lab-chart reset', '/lab-chart nonsense words here', '/lab nonsense'])
    for (const l of (await d.type(line)).replace(JUDGE, '').split('\n')) if (NEVER.test(l)) found.push(`${line}: ${l.slice(0, 200)}`)
  expect(found).toEqual([])
})
