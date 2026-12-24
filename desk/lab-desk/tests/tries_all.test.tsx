// One try count for a coin over all its timeframes (1.5.7): the same rule tried on 5m, 15m, 1h and 4h is as many goes at
// looking good, so the reply counts them together and the luck check adds what luck gives on the other timeframes.
// Made-up prices with nothing to find in them (fixtures-tries), and what the member reads.

import type { On } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'

import type { World, WorldOptions } from './fixtures'
import { NOW, engine, typed } from './fixtures'
import type { Frame } from './fixtures-tries'
import { FRAMES, asSent, madeUpMarket } from './fixtures-tries'

type Rows = ReturnType<typeof madeUpMarket>
const LONG = { timeoutMs: 120_000 }
/** Markets with nothing in them where RULE looks good by luck: on 1h (alone about 1.6%), and on 4h (alone about 2.8%). */
const LUCKY = 9
const LUCKY4H = 26
/** One where a small swarm on 1h opens a rule on the unseen part and it has too few trades there: no luck verdict. */
const OPENED = 105

/** The desk on a made-up market: each coin's path, every timeframe of it; `kept` is what the desk saves, `reads` its candle reads. */
function made(on: On, market: (coin: string) => Rows, first: Record<string, unknown> = {}, more: WorldOptions = {}) {
  const kept = new Map<string, unknown>(Object.entries(first))
  const reads: string[] = []
  const w: World = engine(on, {
    get: binance,
    candles: coin => {
      const iv = (JSON.parse(w.requests.at(-1) ?? '{}') as { req?: { interval?: string } }).req?.interval as Frame
      reads.push(`${coin} ${iv}`)
      const f = FRAMES.find(x => x.iv === iv)
      return f ? asSent(market(coin)[iv], coin, iv, f.step) : []
    },
    ...more,
  })
  const clock = mock.clock(on, { now: NOW })
  on('store.get', (_, e) => ({ value: kept.get(e.key) }))
  on('store.set', (_, e) => (kept.set(e.key, e.value), { value: undefined }))
  on('store.delete', (_, e) => (kept.delete(e.key), { value: undefined }))
  return { kept, reads, w, clock }
}

/** Binance's candles for "deep": 1,500 a page on 1h, a steady made-up walk; its funding: none. */
function binance(url: string): { status: number; text: string } | undefined {
  const q = new URL(url)
  if (!q.pathname.endsWith('/klines')) return q.hostname.includes('binance') ? { status: 200, text: '[]' } : undefined
  const from = Math.max(Number(q.searchParams.get('startTime')), NOW - 6000 * 3_600_000)
  const rows: unknown[] = []
  for (let t = Math.ceil(from / 3_600_000) * 3_600_000; t < NOW && rows.length < 1500; t += 3_600_000) {
    const p = 100 + 5 * Math.sin(t / 9e7) + 2 * Math.sin(t / 1.1e7)
    rows.push([t, String(p), String(p + 1), String(p - 1), String(p + Math.sin(t / 4e6)), '10', t + 3_599_999, '0', 1, '0', '0', '0'])
  }
  return { status: 200, text: JSON.stringify(rows) }
}

/** The candle reads but those of the tested timeframe itself. */
const others = (reads: readonly string[], own: string) => reads.filter(x => x !== own)
const luckOf = (text: string) => text.split('\n').find(l => l.startsWith('Luck check')) ?? ''
/** The chance a luck line says, in %. */
const chance = (text: string) => Number(/luck alone gives this (?:about |just over )?([\d.]+)%/.exec(text)?.[1] ?? NaN)
const RULE = 'rsi 7 < 40 hold 4 fee 0'

test('the same rule on 1h, then on 4h: the second is try 2 on BTC, and another coin starts over', LONG, async ($, on) => {
  const m = madeUpMarket(7)
  made(on, () => m)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const run = async (args: string) => (await $.command.run(typed('lab-test', args))).text ?? ''
  expect(luckOf(await run(`btc ${RULE} on 1h`))).not.toMatch(/timeframe/)
  expect(luckOf(await run(`btc ${RULE} on 4h`))).toMatch(/ Try 2 on BTC \(1 on 4h, 1 on another timeframe\)\.$/)
  // The same test again adds none; another rule does.
  expect(luckOf(await run(`btc ${RULE} on 4h`))).toMatch(/ Try 2 on BTC \(1 on 4h, 1 on another timeframe\)\.$/)
  expect(luckOf(await run('btc rsi 7 < 35 hold 4 fee 0 on 15m'))).toMatch(/ Try 3 on BTC \(1 on 15m, 2 on other timeframes\)\.$/)
  expect(luckOf(await run(`eth ${RULE} on 1h`))).not.toMatch(/Try|timeframe/)
  // Across coins: each row says its own coin's sum.
  const across = await run(`${RULE} across btc eth on 5m`)
  expect(across).toMatch(/^· BTC: .*\(4 tries, 1 on 5m\)\.$/m)
  expect(across).toMatch(/^· ETH: .*\(2 tries, 1 on 5m\)\.$/m)
})

test('a rule that ran on four other timeframes needs more to beat luck than the same rule on its own', LONG, async ($, on) => {
  // A market where the rule passes on 1h when that is all that was tried: nothing is in these prices, so it is luck.
  const m = madeUpMarket(LUCKY)
  made(on, () => m)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const run = async (args: string) => luckOf((await $.command.run(typed('lab-test', args))).text ?? '')
  const alone = await run(`eth ${RULE} on 1h`)
  expect(alone).toMatch(/so it beats luck/)
  for (const iv of ['1m', '5m', '15m', '4h']) await run(`btc ${RULE} on ${iv}`)
  const fifth = await run(`btc ${RULE} on 1h`)
  expect(chance(fifth)).toBeGreaterThan(chance(alone) * 3)
  expect(fifth).toMatch(/^Luck check \(the first try on BTC 1h to see the unseen part, judged with 4 tries on other timeframes, /)
  expect(fifth).toMatch(/so it does not stand out from luck\. By the tries on BTC 1h alone it would be about [\d.]+%; the other timeframes tried add the rest\./)
  expect(fifth).toMatch(/ Try 5 on BTC \(1 on 1h, 4 on other timeframes\)\.$/)
})

test('deep and plain tests on one coin count together', LONG, async ($, on) => {
  const m = madeUpMarket(7)
  made(on, () => m)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const run = async (args: string) => (await $.command.run(typed('lab-test', args))).text ?? ''
  const deep = await run(`btc ${RULE} on 1h deep`)
  expect(deep).toMatch(/^Test: BTC 1h on Binance/)
  expect(luckOf(await run(`btc ${RULE} on 4h`))).toMatch(/ Try 2 on BTC \(1 on 4h, 1 on another timeframe\)\.$/)
})

const MANY = Array.from({ length: 200 }, (_, i) => `rsi ${5 + (i % 20)} < ${25 + (i % 17)} hold ${3 + (i % 11)} fee 0`)

test('200 swarm rules on 1h, then a test on 4h: judged with all of them as one family, from the candles in memory', LONG, async ($, on) => {
  const m = madeUpMarket(LUCKY4H)
  const d = made(on, () => m)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const run = async (name: string, args: string) => (await $.command.run(typed(name, args))).text ?? ''
  const alone = luckOf(await run('lab-test', `eth ${RULE} on 4h`))
  await run('lab-swarm', `BTC 1h: ${MANY.join('; ')}`)
  const before = d.reads.length
  const text = luckOf(await run('lab-test', `btc ${RULE} on 4h`))
  // The 1h search looked at the last weeks of what 4h holds back; it is in the check, and the count says it.
  expect(text).toMatch(/judged with 200 tries on other timeframes/)
  expect(text).toMatch(/ Try 201 on BTC \(1 on 4h, 200 on other timeframes\)\.$/)
  expect(chance(text)).toBeGreaterThan(chance(alone))
  // Look-alikes as one family: far under 200 times the rule's own chance, which would read 100%.
  expect(chance(text)).toBeLessThan(100)
  // The 1h candles come from memory (the test's own 4h is read for the test and for the chart).
  expect(others(d.reads.slice(before), 'BTC 4h')).toEqual([])
})

test('a swarm on 4h never saw what 1h holds back: counted and said, but not in the 1h luck check', LONG, async ($, on) => {
  const m = madeUpMarket(LUCKY)
  made(on, () => m)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const run = async (name: string, args: string) => (await $.command.run(typed(name, args))).text ?? ''
  const alone = luckOf(await run('lab-test', `eth ${RULE} on 1h`))
  const swarm = await run('lab-swarm', `BTC 4h: ${MANY.slice(0, 40).join('; ')}`)
  expect(swarm).toMatch(/^Honest empty/m)
  const text = luckOf(await run('lab-test', `btc ${RULE} on 1h`))
  expect(chance(text)).toBe(chance(alone))
  // The words agree with the count: 41 tries on BTC, and this is the first of them to see the unseen part.
  expect(text).toMatch(/judged on its own, the first try on BTC to see the unseen part/)
  expect(text).toMatch(/ Try 41 on BTC \(1 on 1h, 40 on other timeframes\)\.$/)
  // The swarm's own reply says the sum too, once there is more than one timeframe.
  expect(await run('lab-swarm', 'BTC 15m: rsi 7 < 40 hold 4; rsi 7 < 30 hold 4')).toMatch(/^Tries on BTC so far: 43 \(2 on 15m, 41 on other timeframes\)\. The luck check counts the 15m ones\.$/m)
})

/** A ledger from an earlier session (the 1.4.6 form: words, and 1 for a look at the unseen part): `n` rules on each timeframe. */
const ledgerOf = (n: number, frames: readonly string[], more: Record<string, unknown> = {}) => ({
  ledger: { ...Object.fromEntries(frames.map(iv => [`BTC ${iv}`, MANY.slice(0, n).map(w => ({ w, u: 1 }))])), ...more },
  triesTotal: Object.fromEntries([...frames.map(iv => [`BTC ${iv}`, n]), ...Object.keys(more).map(k => [k, 5])]),
})

test('after a restart: at most two other timeframes are read, the third counts as ten tries and the rest is said; an old ledger counts from the start', LONG, async ($, on) => {
  const m = madeUpMarket(LUCKY)
  const d = made(on, () => m, ledgerOf(20, ['1m', '5m', '15m']))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const text = (await $.command.run(typed('lab-test', `btc ${RULE} on 1h`))).text ?? ''
  expect(luckOf(text)).toMatch(/judged with 50 tries on other timeframes/)
  expect(luckOf(text)).toMatch(/ Try 61 on BTC \(1 on 1h, 60 on other timeframes\)\.$/)
  expect(text).toMatch(/^10 earlier tries on BTC 15m could not be run again, so the luck check leaves them out and is a little kinder than it should be\.$/m)
  expect(others(d.reads, 'BTC 1h').sort()).toEqual(['BTC 1m', 'BTC 5m'])
  // No old note was rewritten: the other timeframes' rows are as they were.
  expect((d.kept.get('ledger') as Record<string, unknown[]>)['BTC 5m']).toEqual(MANY.slice(0, 20).map(w => ({ w, u: 1 })))
})

test('no room left this minute: the other timeframe is not read, it counts as ten tries, and the rest is said', LONG, async ($, on) => {
  const m = madeUpMarket(LUCKY)
  const d = made(on, () => m, ledgerOf(20, ['5m']))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  // Four coins' candles in the same minute: with the test's own, over what the desk keeps for reads that can wait.
  await $.command.run(typed('lab-test', `${RULE} across eth sol hype kpepe on 1h`))
  await $.command.run(typed('lab-test', `eth ${RULE} on 4h`))
  const text = (await $.command.run(typed('lab-test', `btc ${RULE} on 1h`))).text ?? ''
  expect(d.reads).not.toContain('BTC 5m')
  expect(luckOf(text)).toMatch(/judged with 10 tries on other timeframes/)
  expect(text).toMatch(/^10 earlier tries on BTC 5m could not be run again, so the luck check leaves them out/m)
  // A minute later there is room: the same test again (no new try) has them in.
  await d.clock.set(NOW + 90_000)
  const again = (await $.command.run(typed('lab-test', `btc ${RULE} on 1h`))).text ?? ''
  expect(d.reads).toContain('BTC 5m')
  expect(luckOf(again)).toMatch(/judged with 20 tries on other timeframes/)
  expect(luckOf(again)).toMatch(/ Try 21 on BTC \(/)
  expect(again).not.toMatch(/could not be run again/)
})

test('rules on funding are not in another timeframe\'s family but count one by one; ten tries or fewer count without a read', LONG, async ($, on) => {
  const m = madeUpMarket(LUCKY)
  const mixed = [...MANY.slice(0, 12).map(w => ({ w, u: 1 })), ...[5, 10, 15].map(x => ({ w: `funding > ${x} hold 4 fee 0`, u: 1 }))]
  const d = made(on, () => m, ledgerOf(10, ['15m'], { 'BTC 5m': mixed }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const text = (await $.command.run(typed('lab-test', `btc ${RULE} on 1h`))).text ?? ''
  // 10 on 15m; on 5m 12 as a family and the 3 on funding one by one: all 25, so nothing is left out to be said.
  expect(luckOf(text)).toMatch(/judged with 25 tries on other timeframes/)
  expect(text).not.toMatch(/could not be run again/)
  expect(others(d.reads, 'BTC 1h')).toEqual(['BTC 5m'])
})

test('one more try never makes a verdict kinder: 11 or 60 on each of three timeframes nobody can read cost as much as 10', LONG, async ($, on) => {
  // The market where the rule passes on 1h by luck when nothing else was tried; Hyperliquid answers "busy" for the other timeframes.
  const m = madeUpMarket(LUCKY)
  const coins = { SOL: 10, HYPE: 11, BTC: 60 }
  const all = Object.entries(coins).flatMap(([c, n]) => ['1m', '5m', '15m'].map(iv => [`${c} ${iv}`, n] as const))
  const first = { ledger: Object.fromEntries(all.map(([k, n]) => [k, MANY.slice(0, n).map(w => ({ w, u: 1 }))])), triesTotal: Object.fromEntries(all) }
  made(on, () => m, first, { candleStatus: (_, iv) => (iv === '1h' ? undefined : 429) })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const run = async (coin: string) => (await $.command.run(typed('lab-test', `${coin} ${RULE} on 1h`))).text ?? ''
  expect(luckOf(await run('eth'))).toMatch(/so it beats luck/)
  const ten = await run('sol')
  expect(luckOf(ten)).toMatch(/so it does not stand out from luck/)
  expect(ten).not.toMatch(/could not be run again/)
  for (const [coin, left] of [['hype', 3], ['btc', 150]] as const) {
    const more = await run(coin)
    expect(luckOf(more)).toMatch(/so it does not stand out from luck/)
    expect(chance(more)).toBe(chance(ten))
    expect(more).toMatch(new RegExp(`^${left} earlier tries on ${coin.toUpperCase()} 1m, 5m and 15m could not be run again, so the luck check leaves them out`, 'm'))
  }
})

test('an unseen part without a verdict: no other timeframe is read for it, and nothing is said to be left out', LONG, async ($, on) => {
  const m = madeUpMarket(OPENED)
  const d = made(on, () => m, ledgerOf(20, ['1m', '5m', '15m']))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const text = (await $.command.run(typed('lab-swarm', 'BTC 1h: rsi 7 < 40 hold 4; rsi 14 < 35 hold 6'))).text ?? ''
  expect(text).toMatch(/^Luck check on the unseen part: .* so no luck verdict there yet\.$/m)
  expect(text).toMatch(/^Tries on BTC so far: 62 \(2 on 1h, 60 on other timeframes\)\. The luck check counts the 1h ones\.$/m)
  expect(others(d.reads, 'BTC 1h')).toEqual([])
  expect(text).not.toMatch(/could not be run again/)
})

test('notes from an older desk count, and so do the tries another window adds in between', LONG, async ($, on) => {
  const m = madeUpMarket(LUCKY)
  // As 1.2 kept them: whole words and no ledger, one of them the score of a TradingView alert (a try, but never a look at the unseen part).
  const d = made(on, () => m, { tries: { 'BTC 5m': ['rsi < 30 exit rsi > 55 10 long', 'rsi < 35 exit rsi > 55 10 long', 'alert rule: mine'], 'ETH 5m': ['rsi < 30 10 long'] } })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const run = async () => luckOf((await $.command.run(typed('lab-test', `btc ${RULE} on 1h`))).text ?? '')
  const before = await run()
  expect(before).toMatch(/judged with 2 tries on other timeframes, .* Try 4 on BTC \(1 on 1h, 3 on other timeframes\)\.$/)
  // The other window tests four rules on 4h: this one has them in its next verdict and leaves its notes alone.
  const rows = MANY.slice(0, 4).map(w => ({ w, u: 1 }))
  d.kept.set('ledger', { ...(d.kept.get('ledger') as object), 'BTC 4h': rows })
  d.kept.set('triesTotal', { ...(d.kept.get('triesTotal') as object), 'BTC 4h': 4 })
  const after = await run()
  expect(after).toMatch(/judged with 6 tries on other timeframes, .* Try 8 on BTC \(1 on 1h, 7 on other timeframes\)\.$/)
  expect(chance(after)).toBeGreaterThan(chance(before))
  expect((d.kept.get('ledger') as Record<string, unknown>)['BTC 4h']).toEqual(rows)
})

test('names with a space: the S&P 500 and a candle file count over their own timeframes, a file never with a coin of its name', LONG, async ($, on) => {
  const m = madeUpMarket(LUCKY)
  const d = made(on, () => m, { triesTotal: { 'ETH 5m': 7 } }, { markets: true })
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  const csv = (iv: '1h' | '4h') => ['time,open,high,low,close,volume', ...m[iv].map(k => [k.t / 1000, k.o, k.h, k.l, k.c, 1].join(','))].join('\n')
  on('fs.read', (_, e, next) => {
    const iv = /ETH_(1h|4h)\.csv$/.exec(e.path)?.[1]
    return iv ? { value: csv(iv as '1h' | '4h') } : next(e)
  })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run(typed('lab-test', `sp500 ${RULE} on 4h`))
  expect(luckOf((await $.command.run(typed('lab-test', `sp500 ${RULE} on 1h`))).text ?? '')).toMatch(/^Luck check \(the first try on S&P 500 1h to see the unseen part, judged with 1 try on another timeframe, .* Try 2 on S&P 500 \(1 on 1h, 1 on another timeframe\)\.$/)
  const file = async (iv: string) => luckOf(String((await $.tool.call({ tool: 'mcp__lab-desk__chart_test', enter: 'rsi 7 < 40', hold: 4, fee: 0, coin: 'ETH', file: `lab-charts/ETH_${iv}.csv` } as never)).result ?? ''))
  expect(await file('4h')).not.toMatch(/Try|timeframe/)
  expect(await file('1h')).toMatch(/ Try 2 on ETH \(file\) \(1 on 1h, 1 on another timeframe\)\.$/)
  expect((d.kept.get('triesTotal') as Record<string, number>)['ETH (file) 1h']).toBe(1)
})

test('in practice a try counts as live: the sum over the timeframes is said there too', LONG, async ($, on) => {
  const m = madeUpMarket(7)
  made(on, () => m)
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run(typed('lab-test', `btc ${RULE} on 4h`))
  await $.command.run(typed('lab-chart', 'btc 1h'))
  await $.tool.call({ tool: 'mcp__lab-desk__chart', replay: '100' } as never)
  const text = String((await $.tool.call({ tool: 'mcp__lab-desk__chart_test', enter: 'rsi 7 < 40', hold: 4, fee: 0, coin: 'BTC', interval: '1h' } as never)).result ?? '')
  expect(luckOf(text)).toMatch(/ Try 2 on BTC \(1 on 1h, 1 on another timeframe\)\.$/)
})

/** A data folder and a working folder in memory; the plugin's own files read as they are. */
function folders(on: On): Map<string, string> {
  const m = new Map<string, string>()
  const key = (p: string) => p.replaceAll('\\', '/')
  on('process.hookEnv', () => ({ value: { CLAUDE_PLUGIN_DATA: '/data/lab-desk' } }))
  on('fs.write', (_, e) => (m.set(key(e.path), e.text), { value: undefined }))
  on('fs.read', (_, e, next) => {
    const got = m.get(key(e.path))
    if (got !== undefined) return { value: got }
    if (key(e.path).startsWith('/data/')) throw new Error(`read ${e.path} failed: ENOENT`)
    return next(e)
  })
  return m
}

test('the Workshop and a swarm: tries on other timeframes are counted and said, but not in the luck check, and nothing is read for them', LONG, async ($, on) => {
  // A market with a true lead on 1h, so the card's rule beats luck on the seen part and its unseen part is opened.
  const m = madeUpMarket(5003, { iv: '1h', over: 0.5, size: 0.3 })
  const d = made(on, () => m, ledgerOf(20, ['1m', '5m', '15m']))
  folders(on)
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  await $.session.start({ cwd: '/work', surface: 'terminal', isInteractive: true })
  const call = async (input: Record<string, unknown>) => String((await $.tool.call({ tool: 'mcp__lab-desk__chart_workshop', ...input } as never)).result ?? '')
  const card = await call({ action: 'card', name: 'after-a-rise', rule: 'ta.roc(close, 1) > 0.3 hold 1 fee 0', coin: 'BTC', interval: '1h', deep: false })
  expect(card).not.toMatch(/other timeframes/)
  const run = await call({ action: 'run', name: 'after-a-rise' })
  expect(run).toMatch(/^Luck check on the unseen part, across those \d+: luck alone gives the strongest .* it held where it was never tuned/m)
  expect(run).not.toMatch(/could not be run again/)
  const swarm = (await $.command.run(typed('lab-swarm', 'BTC 1h: ta.roc(close, 1) > 0.3 hold 1; rsi 7 < 40 hold 4'))).text ?? ''
  expect(swarm).toMatch(/^Tries on BTC so far: \d+ \(\d+ on 1h, 60 on other timeframes\)\. The luck check counts the 1h ones\.$/m)
  expect(d.reads.filter(x => /^BTC (1m|5m|15m)$/.test(x))).toEqual([])
})

test('the Workshop judges by the tries on its own timeframe, for the idea and for the other coins, as the Swarm does', LONG, async ($, on) => {
  // A true lead on 1h that every coin has: with no tries there it holds on all three other coins.
  const m = madeUpMarket(5011, { iv: '1h', over: 0.5, size: 0.2 })
  const tried = (coins: readonly string[]) => coins.flatMap(c => ['1m', '5m', '15m', '4h'].map(iv => `${c} ${iv}`))
  const d = made(on, () => m, { ledger: Object.fromEntries(tried(['ETH', 'SOL']).map(k => [k, MANY.slice(0, 10).map(w => ({ w, u: 1 }))])), triesTotal: Object.fromEntries([...tried(['ETH', 'SOL']), 'BTC 4h'].map(k => [k, 10])) })
  const files = folders(on)
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  await $.session.start({ cwd: '/work', surface: 'terminal', isInteractive: true })
  const call = async (input: Record<string, unknown>) => String((await $.tool.call({ tool: 'mcp__lab-desk__chart_workshop', ...input } as never)).result ?? '')
  await call({ action: 'card', name: 'after-a-rise', rule: 'ta.roc(close, 1) > 0.3 hold 1 fee 0', coin: 'BTC', interval: '1h', deep: false })
  expect([...files].find(([p]) => p.endsWith('/idea.md'))?.[1]).toContain('- Every version counts as a try on BTC; the luck check judges them together with every earlier try on BTC 1h.')
  const run = await call({ action: 'run', name: 'after-a-rise' })
  // Tries on the other timeframes of ETH and SOL are counted and said, and turn no card.
  expect(run).toMatch(/^Passed the history checks: your rule beat luck on BTC 1h across every try there, held on the unseen part, and held on 3 of 3 other coins/m)
  expect(run).toMatch(/^Tries on BTC, all intervals: 20 /m)
  // The same verdict as with none of those tries.
  d.kept.set('ledger', {})
  expect(await call({ action: 'run', name: 'after-a-rise' })).toMatch(/^Passed the history checks: your rule beat luck on BTC 1h across every try there, held on the unseen part, and held on 3 of 3 other coins/m)
})
