// 1.5.12, the brokers: one that does not answer, is busy, closed or sends what nobody can read; a coin no longer traded; how long a member waits without a word.
import { expect, test } from 'claude-code/testing'

import { LONG, desk } from './fixtures-br'
import { started } from './fixtures-r1'

const nextOf = (s: string): string => s.split('\n').filter(l => l.startsWith('Next: ')).at(-1) ?? 'no Next line'

test('the reply of /lab-chart and /lab says what the pane says when the broker gave nothing, and leads to a chart that works', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.cmd('lab-chart', 'btc kraken 1h')
  d.wrap.f = (url, real) => (/kraken/.test(url) ? { status: 503, text: '' } : real(url))
  await d.wait(40_000)
  const said = await d.cmd('lab-chart', '4h')
  expect(said).toMatch(/Kraken did not answer\. The chart tries again in 60 s\./)
  expect(said).not.toMatch(/refreshing every/)
  expect(nextOf(said)).toBe('Next: /lab-chart BTC hyperliquid 4h')
  expect(await d.cmd('lab-chart', nextOf(said).slice('Next: /lab-chart '.length))).toMatch(/^BTC 4h chart open, refreshing/)
  d.wrap.f = null
  await d.wait(40_000)
  await d.cmd('lab-chart', 'eth kraken 1h')
  d.wrap.f = (url, real) => (/kraken/.test(url) ? { status: 503, text: '' } : real(url))
  await d.wait(40_000)
  const lab = await d.cmd('lab', '')
  expect(lab).not.toMatch(/, live prices/)
  expect(lab).toMatch(/Kraken did not answer/)
  // The status line says it as well, never "loading".
  await d.wait(40_000)
  expect(String(d.w.statuses.at(-1))).toMatch(/Kraken does not answer · ETH\/USD Kraken/)
})

test('why a read failed is said in plain words: busy, closed, a web page, no internet', LONG, async ($, on) => {
  let answer: 'busy' | 'off' | null = null
  on('http.fetch', { url: /hyperliquid/ }, async (_, e, next) => {
    if (answer === 'busy') return { value: { status: 429, ok: false, headers: {}, text: 'null' } }
    if (answer === 'off') return { deny: 'fetch failed: getaddrinfo ENOTFOUND' }
    return next(e)
  })
  const d = await desk($, on)
  await d.cmd('lab-chart', 'btc 1h')
  const at = async (answer: { status: number; text: string }, line: string) => {
    d.wrap.f = (url, real) => (/kraken|bybit|binance/.test(url) ? answer : real(url))
    const said = await d.cmd('lab-chart', line)
    d.wrap.f = null
    await d.wait(120_000)
    return said
  }
  const busyKraken = await at({ status: 200, text: '{"error":["EGeneral:Too many requests"]}' }, 'eth kraken 4h')
  expect(busyKraken).toMatch(/^Kraken is busy/)
  expect(busyKraken).not.toMatch(/EGeneral/)
  const busyBybit = await at({ status: 200, text: '{"retCode":10006,"retMsg":"Too many visits. Exceeded the API Rate Limit."}' }, 'eth bybit 4h')
  expect(busyBybit).toMatch(/^Bybit is busy/)
  expect(busyBybit).not.toMatch(/visits/)
  const page = await at({ status: 200, text: '<html>hello</html>' }, 'sol kraken 4h')
  expect(page).toMatch(/^Kraken gave no prices just now/)
  expect(await at({ status: 503, text: '<html>hello</html>' }, 'sol kraken 4h')).toMatch(/^Kraken did not answer/)
  for (const [how, want] of [['busy', /Hyperliquid is busy\./], ['off', /(?:No answer from Hyperliquid, check your internet|Hyperliquid did not answer)/]] as const) {
    answer = how
    for (const [cmd, args] of [['lab-chart', 'eth 15m'], ['lab-chart', 'sol 4h']] as const) {
      const said = await d.cmd(cmd, args)
      expect([how, said]).toEqual([how, expect.stringMatching(want)])
      expect(said).not.toMatch(/429|ENOTFOUND|fetch failed/)
      expect(nextOf(said)).toMatch(/^Next: \/lab-chart (?:ETH|SOL|eth|sol)(?: kraken)? (?:15m|4h)$/)
    }
    await d.wait(120_000)
  }
  answer = null
})

test('rows that cannot be read, and none at all for a coin that has a price, are a failed read, never "0 candles so far"', LONG, async ($, on) => {
  const d = await desk($, on)
  d.wrap.f = (url, real) => {
    if (/klines/.test(url)) return { status: 200, text: '[{"open":"1"},{"open":"2"}]' }
    if (/bybit.*kline/.test(url)) return { status: 200, text: '{"retCode":0,"retMsg":"OK","result":{"list":[]}}' }
    return real(url)
  }
  const binance = await d.cmd('lab-chart', 'sol binance 1h')
  expect(binance).toMatch(/Binance changed how it sends candles/)
  const bybit = await d.cmd('lab-chart', 'sol bybit 1h')
  expect(bybit).toMatch(/Bybit gave no candles just now/)
  for (const [cmd, args] of [['lab-test', 'sol binance rsi < 30 hold 10 on 1h'], ['lab-after', 'sol binance rsi < 30 on 1h'], ['lab-like', 'sol binance 1h'], ['lab-test', 'sol bybit rsi < 30 hold 10 on 1h'], ['lab-after', 'sol bybit rsi < 30 on 1h'], ['lab-like', 'sol bybit 1h']] as const) {
    const said = await d.cmd(cmd, args)
    expect([cmd, args, said]).toEqual([cmd, args, expect.stringMatching(/^(?:Binance changed how it sends candles|Could not read SOL\/USDT Bybit 1h history from Bybit just now)/)])
    expect(said).not.toMatch(/closed candles so far|shorter timeframe/i)
    expect(nextOf(said)).toMatch(/^Next: /)
  }
})

test('a broker closed to the place is told so also later in the session: waiting does not help', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.cmd('lab-chart', 'btc binance 1h')
  await d.cmd('lab-chart', 'eth binance 1h')
  d.wrap.f = (url, real) => (/binance/.test(url) ? { status: 451, text: '{}' } : real(url))
  await d.wait(120_000)
  const one = await d.cmd('lab-test', 'btc binance rsi < 30 hold 10 on 1h')
  expect(one).toMatch(/^Binance refuses requests from here/)
  expect(one).not.toMatch(/Try again in a minute/i)
  expect(nextOf(one)).toBe('Next: ask Claude "the same on Kraken"')
  const both = await d.cmd('lab-test', 'rsi < 30 hold 10 across btc binance eth binance on 1h')
  expect(both).toMatch(/Binance refuses requests from here/)
  expect(both).not.toMatch(/Try again in a minute/i)
  // Busy is said as busy, with a next step.
  d.wrap.f = (url, real) => (/bybit/.test(url) && /kline/.test(url) ? { status: 429, text: '' } : real(url))
  const busy = await d.cmd('lab-like', 'sol bybit 1h')
  expect(busy).toMatch(/Bybit is busy/)
  expect(nextOf(busy)).toMatch(/^Next: /)
})

test('a broker that keeps silent holds a command up once, not once for each of its reads, and the wait has a word', { timeoutMs: 120_000 }, async ($, on) => {
  const toasts: string[] = []
  const hung: (() => void)[] = []
  const waits: number[] = []
  on('ui.toast', (_, e) => { toasts.push(e.text); return { value: undefined } })
  let hush: RegExp | null = null
  on('http.fetch', { url: /^https/ }, async (_, e, next) => (hush?.test(e.url) ? new Promise<never>((_ok, fail) => void hung.push(() => fail(new Error('gone')))) : next(e)))
  const d = await desk($, on, { step: 500 })
  await d.cmd('lab-chart', 'btc kraken 1h')
  hush = /kraken/
  for (const [cmd, args] of [['lab-chart', 'eth kraken 1h'], ['lab-watch', 'btc kraken eth kraken'], ['lab-chart', 'btc kraken 4h']] as const) {
    await d.wait(60_000)
    toasts.length = 0
    const from = d.now()
    const said = await d.cmd(cmd, args)
    const took = d.now() - from
    waits.push(took)
    expect([cmd, args, took <= 25_000 || took]).toEqual([cmd, args, true])
    expect([cmd, args, toasts.filter(t => /^Still reading from Kraken/.test(t)).length]).toEqual([cmd, args, took > 3_000 ? 1 : 0])
    expect(said).toMatch(/Kraken/)
  }
  expect(Math.max(...waits)).toBeGreaterThan(15_000)
  hush = /hyperliquid/
  await d.wait(60_000)
  toasts.length = 0
  const from = d.now()
  const said = await d.cmd('lab-chart', 'sol hyperliquid 4h')
  expect(d.now() - from <= 25_000 || d.now() - from).toBe(true)
  expect(said).toMatch(/^Hyperliquid did not answer/)
  expect(toasts.filter(t => /^Still reading from Hyperliquid/.test(t))).toHaveLength(1)
  hush = null
  hung.forEach(end => end())
  await d.wait(1_000)
})

test('a coin no longer traded is called so in every reply, with its last price and a coin that is traded as the next step', { timeoutMs: 120_000 }, async ($, on) => {
  const r = await started($, on, {}, {}, d => {
    d.gone = { OLDIE: '0.37' }
    d.how = ask => (ask.type === 'candleSnapshot' && ask.coin === 'OLDIE' ? { status: 200, text: '[]' } : null)
  })
  const chart = await r.run('lab-chart', 'OLDIE 1h')
  expect(chart).toMatch(/Hyperliquid no longer trades OLDIE/)
  expect(chart).not.toMatch(/0\.00%|refreshing every/)
  expect(nextOf(chart)).toBe('Next: /lab-chart BTC 1h')
  await r.beats(1)
  expect(String(r.w.statuses.at(-1))).toMatch(/OLDIE 0\.37\S* - · no longer traded on Hyperliquid/)
  for (const [cmd, args, next] of [
    ['lab-test', 'OLDIE rsi < 30 hold 10 on 1h', 'Next: /lab-test BTC enter rsi < 30 hold 10 on 1h'],
    ['lab-after', 'OLDIE rsi < 30 on 1h', 'Next: /lab-after BTC rsi < 30 on 1h'],
    ['lab-like', 'OLDIE 1h', 'Next: /lab-like BTC 1h'],
  ] as const) {
    const said = await r.run(cmd, args)
    expect([cmd, said]).toEqual([cmd, expect.stringMatching(/Hyperliquid no longer trades OLDIE/)])
    expect(said).not.toMatch(/shorter timeframe|so far/)
    expect(nextOf(said).replace('enter ', '')).toBe(next.replace('enter ', ''))
  }
  const list = await r.run('lab-watch', 'OLDIE BTC')
  expect(list).toMatch(/No longer traded on Hyperliquid: OLDIE\./)
  expect(nextOf(list)).toBe('Next: /lab-chart BTC')
  expect(await r.run('lab-scan', 'now')).not.toMatch(/OLDIE[^\n]*(?:up|down) 0\.0%/)
  expect(String((await $.tool.call({ tool: 'mcp__lab-desk__chart_second_look', idea: 'long oldie', coin: 'OLDIE' } as never)).result)).toMatch(/no longer traded on Hyperliquid/)
})
