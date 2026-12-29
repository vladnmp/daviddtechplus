// 1.5.12, the brokers: the siblings one by one, each a fault of its own in 1.5.11 (their first ones are in the other pc_ files).
import { expect, test } from 'claude-code/testing'

import { LONG, desk } from './fixtures-br'
import type { Desk } from './fixtures-br'
import { mountAt, textsOf } from './fixtures-d'
import { started } from './fixtures-r1'

const nextOf = (s: string): string => s.split('\n').filter(l => l.startsWith('Next: ')).at(-1) ?? 'no Next line'
/** Every address with this word in it answers so. */
const answers = (d: Desk, at: RegExp, status: number, text: string): void => void (d.wrap.f = (url, real) => (at.test(url) ? { status, text } : real(url)))

test('/lab names no live prices while the broker of the chart is down', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.cmd('lab-chart', 'eth kraken 1h')
  answers(d, /kraken/, 503, '')
  await d.wait(40_000)
  expect(await d.cmd('lab', '')).not.toMatch(/, live prices/)
})

test('the status line names the broker that does not answer, never "loading"', LONG, async ($, on) => {
  const d = await desk($, on)
  answers(d, /kraken/, 503, '')
  await d.cmd('lab-chart', 'btc hyperliquid 1h')
  await d.cmd('lab-chart', 'kraken:BTC/USD 1h')
  d.wrap.f = null
  await d.cmd('lab-chart', 'eth kraken 1h')
  answers(d, /kraken/, 503, '')
  await d.wait(40_000)
  await d.wait(40_000)
  expect(String(d.w.statuses.at(-1))).toMatch(/Kraken does not answer/)
})

test('Bybit at its limit is busy, without its own raw words', LONG, async ($, on) => {
  const d = await desk($, on)
  answers(d, /bybit/, 200, '{"retCode":10006,"retMsg":"Too many visits. Exceeded the API Rate Limit."}')
  const said = await d.cmd('lab-chart', 'eth bybit 4h')
  expect(said).toMatch(/^Bybit is busy/)
  expect(said).not.toMatch(/visits/)
})

test('a web page instead of data is no answer "200 with no data"', LONG, async ($, on) => {
  const d = await desk($, on)
  answers(d, /kraken/, 200, '<html>hello</html>')
  const said = await d.cmd('lab-chart', 'sol kraken 4h')
  expect(said).not.toMatch(/200/)
  expect(said).toMatch(/^Kraken gave no prices just now/)
})

test('Hyperliquid at its limit is busy, in /lab and /lab-chart: no "could not be reached", no number', LONG, async ($, on) => {
  on('http.fetch', { url: /hyperliquid/ }, async () => ({ value: { status: 429, ok: false, headers: {}, text: 'null' } }))
  const d = await desk($, on)
  for (const [cmd, args] of [['lab', ''], ['lab-chart', 'eth 15m']] as const) {
    const said = await d.cmd(cmd, args)
    expect([cmd, said]).toEqual([cmd, expect.stringMatching(/Hyperliquid is busy/)])
    expect(said).not.toMatch(/429|could not be reached/)
    expect(nextOf(said)).toMatch(/^Next: /)
  }
})

test('without internet the pane and the chat say so in plain words, not in those of the network', LONG, async ($, on) => {
  let isOff = false
  on('http.fetch', { url: /^https/ }, async (_, e, next) => (isOff ? { deny: 'fetch failed: getaddrinfo ENOTFOUND' } : next(e)))
  const d = await desk($, on)
  await d.cmd('lab-chart', 'btc 5m')
  const ui = await mountAt($, 'desktop', 120, 40)
  isOff = true
  for (let i = 0; i < 6; i++) await d.wait(30_000)
  const pane = (await textsOf(ui)).join('\n')
  await ui.unmount()
  expect(pane).toMatch(/Stale/)
  expect(pane).not.toMatch(/fetch failed|ENOTFOUND/)
  expect(await d.cmd('lab-chart', 'btc 15m')).not.toMatch(/fetch failed|ENOTFOUND/)
})

test('a busy broker is called busy in a look at the past, with a next step', LONG, async ($, on) => {
  const d = await desk($, on)
  d.wrap.f = (url, real) => (/bybit/.test(url) && /kline/.test(url) ? { status: 429, text: '' } : real(url))
  const said = await d.cmd('lab-like', 'sol bybit 1h')
  expect(said).toMatch(/Bybit is busy/)
  expect(nextOf(said)).toMatch(/^Next: /)
})

test('Hyperliquid that takes a question and never answers: the command ends, in one time limit', { timeoutMs: 120_000 }, async ($, on) => {
  const hung: (() => void)[] = []
  let isHung = false
  on('http.fetch', { url: /hyperliquid/ }, async (_, e, next) => (isHung ? new Promise<never>((_ok, fail) => void hung.push(() => fail(new Error('gone')))) : next(e)))
  const d = await desk($, on, { step: 500 })
  await d.cmd('lab-chart', 'btc 1h')
  await d.wait(120_000)
  isHung = true
  let said = ''
  const asked = $.command.run({ command: 'lab-chart', args: 'sol 4h' } as never).then(r => { said = String((r as { text?: string }).text ?? '') }, () => undefined)
  for (let i = 0; i < 60 && said === ''; i++) await d.wait(500)
  isHung = false
  hung.forEach(end => end())
  const inTime = said
  await d.wait(1_000)
  await Promise.race([asked, d.wait(5_000)])
  expect(inTime).toMatch(/Hyperliquid did not answer/)
  expect(inTime).not.toMatch(/refreshing every/)
})

test('a coin no longer traded: its status line, the look at the past, the watchlist and the second look say so', { timeoutMs: 120_000 }, async ($, on) => {
  const r = await started($, on, {}, {}, d => {
    d.gone = { OLDIE: '0.37' }
    d.how = ask => (ask.type === 'candleSnapshot' && ask.coin === 'OLDIE' ? { status: 200, text: '[]' } : null)
  })
  const said: Record<string, boolean> = {}
  for (const [cmd, args] of [['lab-test', 'OLDIE rsi < 30 hold 10 on 1h'], ['lab-after', 'OLDIE rsi < 30 on 1h'], ['lab-like', 'OLDIE 1h'], ['lab-watch', 'OLDIE BTC']] as const) said[cmd] = /no longer traded?s? /i.test(await r.run(cmd, args))
  said.look = /no longer traded/.test(String((await $.tool.call({ tool: 'mcp__lab-desk__chart_second_look', idea: 'long oldie', coin: 'OLDIE' } as never)).result))
  await r.run('lab-chart', 'OLDIE 1h')
  await r.beats(1)
  said.status = /no longer traded/.test(String(r.w.statuses.at(-1)))
  expect(said).toEqual({ 'lab-test': true, 'lab-after': true, 'lab-like': true, 'lab-watch': true, look: true, status: true })
})

test('what came after, over years, names Binance in its headline', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.cmd('lab-chart', 'btc kraken 4h')
  expect(await d.cmd('lab-after', 'close > open deep')).toMatch(/^History: BTC\/USD Kraken 4h on Binance,/)
})

test('a test across coins, over years, names Binance in its headline', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.cmd('lab-chart', 'btc 4h')
  expect(await d.cmd('lab-test', 'close > open hold 3 across btc eth deep')).toMatch(/^Test across 2 coins on 4h, on Binance:/m)
})

test('what came after a fixed volume at Kraken is not sent to years of Binance', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.cmd('lab-chart', 'btc kraken 4h')
  expect(await d.cmd('lab-after', 'volume > 5')).not.toMatch(/deep/)
})

test("the list of fees says whose coins pay Binance's in a run over years", LONG, async ($, on) => {
  const d = await desk($, on)
  expect(await d.cmd('lab-fee', '')).toMatch(/deep runs of Hyperliquid's coins pay Binance's 0\.05%, a coin at another broker keeps that broker's fee/)
})

test("one coin's own fee at a broker goes with reset", LONG, async ($, on) => {
  const d = await desk($, on)
  await d.cmd('lab-fee', 'btc kraken 0.1')
  await d.cmd('lab-fee', 'btc kraken reset')
  expect((d.store.get('fees') as { coins: Record<string, number> } | undefined)?.coins ?? {}).toEqual({})
})

test('where Binance is closed what came after and a test across coins name Kraken, whose candles are read', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.cmd('lab-chart', 'eth kraken 4h')
  answers(d, /fapi\.binance\.com/, 451, '{"code":0,"msg":"restricted location"}')
  const said = [await d.cmd('lab-after', 'close > open deep'), await d.cmd('lab-test', 'close > open hold 3 across btc eth deep')]
  expect(said.map(s => /Hyperliquid's own/.test(s))).toEqual([false, false])
})

test('what came after, over years, for a coin Binance does not have ends with a line that works', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.cmd('lab-chart', 'eth kraken 4h')
  answers(d, /fapi\.binance\.com/, 400, '{"code":-1121,"msg":"Invalid symbol."}')
  expect(nextOf(await d.cmd('lab-after', 'close > open deep'))).toBe('Next: ask Claude "the same without deep"')
})

test("a Workshop idea with a broker's name goes to Claude in the member's own words", LONG, async ($, on) => {
  const d = await desk($, on)
  await d.cmd('lab-chart', 'btc kraken 1h')
  await d.cmd('lab-workshop', 'dips on kraken after midnight')
  expect(String(d.w.fills.at(-1))).toContain('dips on kraken after midnight')
})

test('a timeframe pressed while the picked broker is looked up holds', LONG, async ($, on) => {
  let gate: Promise<void> | null = null
  let open = (): void => undefined
  on('http.fetch', { url: /kraken/ }, async (_, e, next) => {
    if (gate) await gate
    return next(e)
  })
  const d = await desk($, on)
  await d.cmd('lab-chart', 'btc hyperliquid 1h')
  const ui = await mountAt($, 'desktop', 120, 40)
  if (await ui.find({ key: 'guide-skip' })) await ui.press({ key: 'guide-skip' })
  await d.wait(60_000)
  gate = new Promise(done => { open = () => { gate = null; done() } })
  await ui.select({ key: 'broker', value: 'kraken' })
  await d.wait(400)
  await ui.press({ key: 'iv-4h' })
  await d.wait(400)
  open()
  await d.wait(3_000)
  await ui.unmount()
  expect(/Chart: (.+?), \d+ candles/.exec(await d.tool('chart_read', {}))?.[1]).toBe('BTC/USD Kraken 4h')
})
