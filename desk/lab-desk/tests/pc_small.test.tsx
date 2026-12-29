// 1.5.12, the brokers: the small ones. What the header, the foot, a usage line, a toast and an export say on a broker's chart.
import { expect, test } from 'claude-code/testing'

import { NOW } from './fixtures'
import { mountAt, textsOf } from './fixtures-d'
import { LONG, desk } from './fixtures-br'

const nextOf = (s: string): string => s.split('\n').filter(l => l.startsWith('Next: ')).at(-1) ?? 'no Next line'

/** The terminal pane's words for a chart. */
const headOf = async ($: Parameters<typeof mountAt>[0], d: Awaited<ReturnType<typeof desk>>, coin: string): Promise<string> => {
  await d.cmd('lab-chart', `${coin} 1h`)
  const ui = await mountAt($, 'terminal', 140, 40)
  const text = (await textsOf(ui)).join('\n')
  await ui.unmount()
  return text
}

test("the terminal header says a euro pair's volume in euros", LONG, async ($, on) => {
  const d = await desk($, on)
  expect(await headOf($, d, 'btc/eur kraken')).toMatch(/BTC\/EUR Kraken [\d,.]+\s+24h [+-]?[\d.]+%\s+vol [\d.,]+[KMB]? EUR/)
  expect(await headOf($, d, 'btc hyperliquid')).toMatch(/OI \$[\d.,]+[KMB]?\s+vol \$/)
})

test('a spot pair has no open interest, so the header names none', LONG, async ($, on) => {
  const d = await desk($, on)
  const usd = await headOf($, d, 'btc kraken')
  expect(usd).not.toMatch(/OI -/)
  expect(usd).toMatch(/vol \$[\d.,]+[KMB]?/)
})

test("a broker's chart promises no position the desk never draws there", LONG, async ($, on) => {
  const d = await desk($, on)
  expect(await headOf($, d, 'btc kraken')).not.toMatch(/See your own position here/)
  expect(await headOf($, d, 'btc hyperliquid')).toMatch(/See your own position here/)
})

test('a broker typed alone is the coin of the chart there, at all four of them', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.cmd('lab-chart', 'btc hyperliquid 1h')
  for (const [typed, want] of [['coinbase', 'BTC/USD Coinbase'], ['kraken', 'BTC/USD Kraken'], ['bybit', 'BTC/USDT Bybit'], ['binance', 'BTC/USDT Binance']] as const) expect([typed, await d.cmd('lab-chart', typed)]).toEqual([typed, expect.stringMatching(new RegExp(`^${want} 1h chart open`))])
})

test('a broker typed wrong, or a line with too many words, names the brokers and a line that works', LONG, async ($, on) => {
  const d = await desk($, on)
  // The words are the typed-words reader's (nextline.ts brokerSaid): it also answers a broker alone and one the desk has not.
  for (const [typed, next] of [['btc krakn 1h', 'btc kraken 1h'], ['btc binnance', 'btc binance'], ['btc okx 1h', 'btc 1h'], ['btc eth sol', 'BTC']] as const) {
    const said = await d.cmd('lab-chart', typed)
    expect([typed, said]).toEqual([typed, expect.stringMatching(/Hyperliquid, Kraken, Coinbase, Binance(?: and|,) Bybit/)])
    expect([typed, nextOf(said)]).toEqual([typed, `Next: /lab-chart ${next}`])
    expect(await d.cmd('lab-chart', next)).toMatch(/chart open/)
  }
})

test('compare on a broker chart of ETH offers another coin', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.cmd('lab-chart', 'eth kraken 1h')
  expect(await d.cmd('lab-chart', 'compare eth')).toMatch(/compare BTC\./)
})

test('an export says the broker whose candles it asks for', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.cmd('lab-chart', 'eth kraken 1h')
  await d.cmd('lab-ind', 'ema 20')
  const py = await d.cmd('lab-ind', 'export python')
  expect(py).toContain('https://api.kraken.com/0/public/OHLC')
  expect(py).not.toMatch(/Hyperliquid candles/)
  expect(py).toMatch(/fetches the same Kraken candles/)
})

test("Kraken's change of the day is counted from the price at that very moment, not from the end of a five minute candle", LONG, async ($, on) => {
  // Half way through a five minute candle that opened at 40,000 and closed at 50,000.
  const d = await desk($, on, { start: NOW + 150_000 })
  d.wrap.f = (url, real) => {
    const got = real(url)
    if (!/interval=5&/.test(url) || !got) return got
    const raw = JSON.parse(got.text) as { result: Record<string, unknown> }
    for (const [k, rows] of Object.entries(raw.result)) if (k !== 'last') raw.result[k] = (rows as unknown[][]).map(r => [r[0], '40000', '50000', '40000', '50000', ...r.slice(5)])
    return { ...got, text: JSON.stringify(raw) }
  }
  const said = await d.cmd('lab-chart', 'btc kraken 1h')
  const [, price, pct] = /BTC\/USD Kraken ([\d,.]+) · 24h ([+-][\d.]+)%/.exec(said) ?? []
  expect(Math.abs(Number(pct) - (Number(price?.replace(/,/g, '')) / 45_000 - 1) * 100)).toBeLessThan(0.1)
})

test('a long read has a word, one', LONG, async ($, on) => {
  const toasts: string[] = []
  on('ui.toast', (_, e) => { toasts.push(e.text); return { value: undefined } })
  const d = await desk($, on)
  await d.cmd('lab-after', 'sol kraken rsi < 30 on 4h')
  expect(toasts.filter(t => /^Still reading from .*(?:Kraken|Coinbase)/.test(t))).toHaveLength(1)
})

test('the word of a read of years names the coin as a person reads it', LONG, async ($, on) => {
  const toasts: string[] = []
  on('ui.toast', (_, e) => { toasts.push(e.text); return { value: undefined } })
  const d = await desk($, on)
  await d.cmd('lab-after', 'btc kraken rsi < 30 on 1h deep')
  expect(toasts.join('\n')).not.toMatch(/kraken:/)
  expect(toasts.filter(t => /^Reading BTC\/USD Kraken 1h from /.test(t))).toHaveLength(1)
})
