// 1.5.12, the brokers: whose fee, whose candles and whose volume a run is on.
import { expect, test } from 'claude-code/testing'

import { LONG, desk } from './fixtures-br'

const last = (s: string): string => s.trim().split('\n').at(-1) ?? ''
const next = (s: string): [string, string] => {
  const m = /^Next: \/(\S+) ?(.*)$/m.exec(s)
  return [m?.[1] ?? '', (m?.[2] ?? '').replace(/ (?:turns it|finds moments|shows|sets|runs|opens).*$/, '')]
}

test("a deep test across coins on a Kraken chart: its next step pays the coin's own fee, as the run did", LONG, async ($, on) => {
  const d = await desk($, on)
  await d.cmd('lab-chart', 'btc kraken 4h')
  const said = await d.cmd('lab-test', 'close > open hold 3 across btc eth deep')
  expect(said).toContain('BTC/USD Kraken 0.8%')
  const [name, args] = next(said)
  expect(name).toBe('lab-test')
  const one = await d.cmd(name, args)
  expect(one).toContain("Fee 0.8% a side (Kraken Pro's starting fee")
  expect(one).not.toContain('as asked')
  expect(said).toMatch(/^Test across 2 coins on 4h, on Binance:/m)
})

test('a deep test of a Hyperliquid coin names no fee in its next step, and pays the same again', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.cmd('lab-chart', 'btc 4h')
  const said = await d.cmd('lab-test', 'close > open hold 3 across btc eth deep')
  expect(said).toContain("Fee 0.05% a side (Binance's fee)")
  const [name, args] = next(said)
  expect(args).not.toContain('fee')
  expect(await d.cmd(name, args)).toContain("Fee 0.05% a side (Binance's fee)")
})

test("a fee for a coin typed alone is the chart's broker's coin, which the test then pays", LONG, async ($, on) => {
  const d = await desk($, on)
  await d.cmd('lab-chart', 'btc kraken 4h')
  expect(await d.cmd('lab-fee', 'btc 0.1')).toContain("BTC/USD Kraken's fee is set: 0.1% a side")
  expect(await d.cmd('lab-fee', 'btc')).toContain('Tests on BTC/USD Kraken pay 0.1%')
  expect(await d.cmd('lab-test', 'btc close > open hold 3')).toContain('Fee 0.1% a side (your fee for BTC/USD Kraken')
  // Hyperliquid's own is named as everywhere else.
  expect(await d.cmd('lab-fee', 'btc hyperliquid 0.03')).toContain("BTC's fee is set: 0.03% a side")
  expect((d.store.get('fees') as { coins: Record<string, number> }).coins).toEqual({ 'kraken:BTC/USD': 0.1, BTC: 0.03 })
})

test("one coin's own fee at a broker goes with reset, and the broker's fee says which coins keep theirs", LONG, async ($, on) => {
  const d = await desk($, on)
  const own = () => (d.store.get('fees') as { coins: Record<string, number> } | undefined)?.coins ?? {}
  await d.cmd('lab-fee', 'btc kraken 0.1')
  await d.cmd('lab-fee', 'eth/eur kraken 0.2')
  for (const s of ['kraken', 'kraken reset', 'kraken 0.4']) expect([s, await d.cmd('lab-fee', s)]).toEqual([s, expect.stringMatching(/BTC\/USD 0\.1%, ETH\/EUR 0\.2%/)])
  const line = /\/lab-fee (\S+ kraken reset)/.exec(await d.cmd('lab-fee', 'kraken'))?.[1] ?? ''
  expect(await d.cmd('lab-fee', line)).toContain("BTC/USD Kraken's own fee is gone")
  expect(own()).toEqual({ 'kraken:ETH/EUR': 0.2, kraken: 0.4 })
  expect(await d.cmd('lab-fee', 'reset eth/eur kraken')).toContain("ETH/EUR Kraken's own fee is gone")
  expect(own()).toEqual({ kraken: 0.4 })
  // Turned round for 1.5.12's last round: a test fills at once, so a maker fee would make it look better than it is. The line below shows the fee: another one there would take the place of the member's own.
  expect(await d.cmd('lab-fee', 'binance maker 0.02')).toMatch(/a maker fee sets nothing[^]*Next: \/lab-fee binance$/)
  expect(await d.cmd('lab-fee', 'binance taker 0.02')).toContain('Your Binance fee is set: 0.02% a side')
  expect(await d.cmd('lab-fee', 'kraken')).not.toContain('Set one by one')
  expect(await d.cmd('lab-fee', '')).toMatch(/deep runs of Hyperliquid's coins pay Binance's 0\.05%, a coin at another broker keeps that broker's fee/)
})

test("where Binance is closed the answer names the broker whose candles were read, in every command", LONG, async ($, on) => {
  const d = await desk($, on)
  d.wrap.f = (url, real) => (/fapi\.binance\.com/.test(url) ? { status: 451, text: '{"code":0,"msg":"restricted location"}' } : real(url))
  await d.cmd('lab-chart', 'eth kraken 4h')
  const one = await d.cmd('lab-test', 'close > open hold 3 deep')
  expect(one).toContain("so this test ran on Kraken's own candles instead of years of Binance's")
  for (const [name, args] of [['lab-after', 'close > open deep'], ['lab-swarm', 'deep: close > open hold 3; close < open hold 3']] as const) {
    const said = await d.cmd(name, args)
    expect([name, said]).toEqual([name, expect.stringMatching(/the desk reads Kraken's own/)])
    expect(said).not.toContain("Hyperliquid's own")
  }
  const across = await d.cmd('lab-test', 'close > open hold 3 across btc eth deep')
  expect(across).toContain("runs on Kraken's own candles")
  expect(across).not.toContain("Hyperliquid's own")
})

test('a rule on a fixed volume is not sent to years of another broker, and a deep run says whose volume it reads', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.cmd('lab-chart', 'btc kraken 4h')
  const own = await d.cmd('lab-test', 'volume > 9999 hold 3')
  expect(own).not.toMatch(/deep/)
  const deep = await d.cmd('lab-test', 'volume > 5 hold 3 deep')
  expect(deep).toContain("The volume in this run is Binance's, not Kraken's")
  const after = await d.cmd('lab-after', 'volume > 5')
  expect(after).not.toMatch(/deep/)
  const years = await d.cmd('lab-after', 'volume > 5 deep')
  expect(years).toMatch(/^History: BTC\/USD Kraken 4h on Binance,/)
  expect(years).toContain("The volume in this run is Binance's, not Kraken's")
  expect(await d.cmd('lab-swarm', 'deep: volume > 5 hold 3; volume > 7 hold 4')).toContain("The volume in this run is Binance's, not Kraken's")
  // A rule without a fixed volume keeps its offer.
  expect(await d.cmd('lab-after', 'close > open')).toContain('With deep at its end /lab-after reads years of Binance history')
})

test('a coin Binance does not have: the test runs on its own candles and says so; what came after ends with a line that works', LONG, async ($, on) => {
  const d = await desk($, on)
  d.wrap.f = (url, real) => (/fapi\.binance\.com/.test(url) ? { status: 400, text: '{"code":-1121,"msg":"Invalid symbol."}' } : real(url))
  await d.cmd('lab-chart', 'eth kraken 4h')
  const one = await d.cmd('lab-test', 'close > open hold 3 deep')
  expect(one).toMatch(/^Binance has no ETHUSDT perp, so this test ran on Kraken's own candles/)
  const after = await d.cmd('lab-after', 'close > open deep')
  expect(after).toContain('Binance has no ETHUSDT perp')
  expect(last(after)).toBe('Next: ask Claude "the same without deep"')
})
