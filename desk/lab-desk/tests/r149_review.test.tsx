// Review round for 1.4.9: fees asked, kept and said as one number; "across" with market names; plain words on markets;
// Next lines that run on what was tested; market-only refusals while the markets read is down; the Workshop's other
// markets and its verdict's fee words. No network.
import { expect, mock, test } from 'claude-code/testing'

import type { On } from 'claude-code'
import type { Engine } from 'claude-code/testing'

import type { Candle } from '../types'
import { seededRandom } from '../hooks/honest'
import { CHART_TOOL_NAME, HISTORY_TOOL_NAME, LOOK_TOOL_NAME, SWARM_TOOL_NAME, TEST_TOOL_NAME, WORKSHOP_TOOL_NAME } from '../hooks/register'
import { BAND, NOW, XYZ_FIXTURE, candlesFixture, engine, typed } from './fixtures'

const H = 3_600_000
const D = 24 * H

/** A random walk; with `plant`, a candle up more than 0.5% is followed by a push of that size the same way. */
function walk(n: number, seed: number, plant: number | false, step = H): Candle[] {
  const rand = seededRandom(seed)
  const out: Candle[] = []
  let p = 100
  let last = 0
  for (let i = 0; i < n; i++) {
    const o = p
    const z = Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand())
    const r = 0.008 * z + (plant !== false && last > 0.005 ? plant : 0)
    p *= 1 + r
    last = r
    out.push({ t: NOW - (n - i) * step, o, h: Math.max(o, p), l: Math.min(o, p), c: p, v: 1 })
  }
  return out
}

const rowsOf = (c: readonly Candle[], coin: string) => c.map(k => ({ t: k.t, T: k.t + H - 1, s: coin, i: '1h', o: String(k.o), c: String(k.c), h: String(k.h), l: String(k.l), v: '1', n: 1 }))
const seedOf = (coin: string) => [...coin].reduce((a, ch) => a * 31 + ch.charCodeAt(0), 7) % 1000

/** $.store and the files written, readable by the test. */
function world(on: On): { store: Map<string, unknown>; files: Map<string, string> } {
  const store = new Map<string, unknown>()
  const files = new Map<string, string>()
  const key = (p: string) => p.replaceAll('\\', '/')
  on('store.get', (_, e) => ({ value: store.get(e.key) }))
  on('store.set', (_, e) => (store.set(e.key, e.value), { value: undefined }))
  on('store.delete', (_, e) => (store.delete(e.key), { value: undefined }))
  on('store.keys', () => ({ value: [...store.keys()] }))
  on('process.hookEnv', () => ({ value: { CLAUDE_PLUGIN_DATA: '/data/lab-desk' } }))
  on('fs.write', (_, e) => (files.set(key(e.path), e.text), { value: undefined }))
  on('fs.read', (_, e, next) => {
    const got = files.get(key(e.path))
    if (got !== undefined) return { value: got }
    if (key(e.path).startsWith('/data/')) throw new Error(`read ${e.path} failed: ENOENT`)
    return next(e)
  })
  on('ui.toast', () => ({ value: undefined }))
  return { store, files }
}

const fileOf = (m: Map<string, string>, end: string) => [...m.entries()].find(([k]) => k.endsWith(end))?.[1] ?? ''

const settle = async ($: Engine) => {
  const b = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await b.unmount()
}

const call = async ($: Engine, tool: string, input: Record<string, unknown>) => String((await $.tool.call({ tool, ...input } as never)).result ?? '')

/** The tries ledger's words for one coin and interval. */
const ledgerWords = (store: Map<string, unknown>, where: string) => ((store.get('ledger') as Record<string, { w: string }[]> | undefined)?.[where] ?? []).map(r => r.w)

/** A market's row in the markets read. */
const ctx = (px: string, vol: string) => ({ funding: '0.0000100', openInterest: '1000.0', markPx: px, midPx: px, prevDayPx: px, dayNtlVlm: vol, oraclePx: px })

/** The markets read with more markets next to the fixture's (a universe row and its live row each). */
const xyzWith = (more: readonly [Record<string, unknown>, Record<string, unknown>][], edit: (u: Record<string, unknown>) => Record<string, unknown> = u => u) =>
  JSON.stringify([{ universe: [...XYZ_FIXTURE[0].universe.map(u => edit({ ...u })), ...more.map(x => x[0])] }, [...XYZ_FIXTURE[1], ...more.map(x => x[1])]])

/** Binance's klines and funding for a deep read, one candle a `step`, up to NOW. */
const binance = (step: number) => (url: string): { status: number; text: string } | undefined => {
  const q = new URL(url)
  const start = Number(q.searchParams.get('startTime') ?? 0)
  if (q.pathname.endsWith('/klines')) {
    const rows: unknown[] = []
    for (let t = Math.ceil(start / step) * step; t + step <= NOW && rows.length < 1500; t += step) {
      const k = t / step
      const o = 100 + 10 * Math.sin(k / 50) + 3 * Math.sin(k / 3)
      const c = o + 1.2 * Math.sin(k * 1.7)
      rows.push([t, String(o), String(Math.max(o, c) + 0.5), String(Math.min(o, c) - 0.5), String(c), '10', t + step - 1])
    }
    return { status: 200, text: JSON.stringify(rows) }
  }
  if (q.pathname.endsWith('/fundingRate')) {
    const rows: unknown[] = []
    for (let t = Math.ceil(start / (8 * H)) * 8 * H; t < NOW && rows.length < 1000; t += 8 * H) rows.push({ symbol: 'SOLUSDT', fundingTime: t, fundingRate: '0.0001' })
    return { status: 200, text: JSON.stringify(rows) }
  }
  return undefined
}

test('#1 #10 a Workshop card pays the fee it names: fee 0.045 is kept and paid, fee 1 is refused before any card', { timeoutMs: 120_000 }, async ($, on) => {
  engine(on, { markets: true, candles: coin => rowsOf(walk(1200, seedOf(coin), false), coin) })
  mock.clock(on, { now: NOW })
  const { store, files } = world(on)
  await $.session.start({ cwd: '/work', surface: 'terminal', isInteractive: true })
  const card = await call($, WORKSHOP_TOOL_NAME, { action: 'card', name: 'dip', coin: 'gold', interval: '1h', rule: 'rsi < 30 hold 10 fee 0.045' })
  expect(card).toMatch(/^Fee: 0\.045% a side \(as asked\)\.$/m)
  expect(JSON.parse(fileOf(files, '/data/lab-desk/workshop/cards.json')).dip.rule).toBe('rsi < 30 hold 10 fee 0.045')
  const run = await call($, WORKSHOP_TOOL_NAME, { action: 'run', name: 'dip' })
  expect(run).toMatch(/ fee 0\.045% a side \(as asked\) and funding\./)
  expect(JSON.parse(fileOf(files, 'workshop/dip/result.json')).fee).toBe(0.00045)
  // Out of range: said on the card, nothing kept.
  const one = await call($, WORKSHOP_TOOL_NAME, { action: 'card', name: 'big', coin: 'gold', interval: '1h', rule: 'rsi < 30 hold 10 fee 1' })
  expect(one).toBe("Workshop: a fee a side is between 0 and 1%, so 1% can't be right, and no card was made. With no fee given, it pays the usual one.\nNext: ask Claude \"the same idea with fee 0.05\"")
  expect(JSON.parse(fileOf(files, '/data/lab-desk/workshop/cards.json')).big).toBe(undefined)
  // On a coin after /lab-fee 0.035, the asked 0.045 is still the fee paid.
  await $.command.run(typed('lab-fee', '0.035'))
  await call($, WORKSHOP_TOOL_NAME, { action: 'card', name: 'btc dip', coin: 'BTC', interval: '1h', rule: 'rsi < 30 hold 10 fee 0.045', deep: false })
  const btc = await call($, WORKSHOP_TOOL_NAME, { action: 'run', name: 'btc dip' })
  expect(btc).toMatch(/ fee 0\.045% a side \(as asked\) and funding\./)
  expect(store.get('fees')).toEqual({ tier: 0.035, coins: {} })
  await settle($)
})

test('#2 a Next line keeps an asked fee of 0.045, on one market and across coins', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { markets: true, candles: () => candlesFixture(600) })
  mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const one = await call($, TEST_TOOL_NAME, { coin: 'gold', interval: '1d', enter: 'rsi < 40', exit: 'rsi > 60', fee: 0.045, mark: false })
  expect(one).toContain('Fee 0.045% a side (as asked)')
  expect(one).toMatch(/^Next: .*rsi < 40 exit rsi > 60 fee 0\.045 on Gold 4h/m)
  await $.command.run(typed('lab-fee', '0.035'))
  const across = await call($, TEST_TOOL_NAME, { coins: ['BTC', 'ETH'], interval: '4h', enter: 'rsi < 50', exit: 'rsi > 55', fee: 0.045 })
  expect(across).toMatch(/^Next: .*\/lab-test rsi < 50 exit rsi > 55 fee 0\.045 on 4h$/m)
  await settle($)
})

test('#3 the Swarm on a market whose fee scale is missing runs when every rule has a fee', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { xyzBody: () => xyzWith([], u => (u.name === 'xyz:GOLD' ? { name: u.name, szDecimals: u.szDecimals } : u)), candles: () => candlesFixture(600) })
  mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const s = await call($, SWARM_TOOL_NAME, { coin: 'gold', interval: '1h', fee: 0.02, rules: ['rsi < 30 hold 10', 'rsi > 70 hold 6 short'], mark: false })
  expect(s).toMatch(/^Swarm: 2 rules on Gold 1h on Hyperliquid/)
  expect(s).toMatch(/^Fee: as each rule gives it\.$/m)
  const each = await call($, SWARM_TOOL_NAME, { coin: 'gold', interval: '1h', rules: ['rsi < 30 hold 10 fee 0.02', 'rsi > 70 hold 6 short fee 0.02'], mark: false })
  expect(each).toMatch(/^Swarm: 2 rules on Gold 1h on Hyperliquid/)
  // With no fee given, the fee is never guessed.
  const none = await call($, SWARM_TOOL_NAME, { coin: 'gold', interval: '1h', rules: ['rsi < 30 hold 10', 'rsi > 70 hold 6 short'], mark: false })
  expect(none).toBe("Hyperliquid's fee for Gold could not be read just now, so Gold can't be tested yet. Try again in a minute.\nNext: ask Claude \"try that again\"")
  await settle($)
})

test('#4 Swarm rows say a fee only when the rule gave one, so typed back they pay the coin\'s own', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(600) })
  mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const s = await call($, SWARM_TOOL_NAME, { coin: 'BTC', interval: '1h', rules: ['rsi < 45 exit rsi > 55', 'rsi > 60 hold 6 short'], mark: false })
  expect(s).toMatch(/^Fee: 0\.045% a side \(Hyperliquid's fee for BTC\)\.$/m)
  expect(s).toMatch(/rsi < 45 exit rsi > 55(?! fee)/)
  expect(s).not.toContain('fee 0.045')
  const given = await call($, SWARM_TOOL_NAME, { coin: 'BTC', interval: '1h', rules: ['rsi < 45 exit rsi > 55 fee 0.02', 'rsi > 60 hold 6 short'], mark: false })
  expect(given).toContain('rsi < 45 exit rsi > 55 fee 0.02')
  expect(given).not.toContain('fee 0.045')
  await settle($)
})

test('#5 a fee from your fee times a market\'s rule is one number: said, paid and kept the same', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { markets: true, candles: () => candlesFixture(600) })
  mock.clock(on, { now: NOW })
  const { store } = world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  expect((await $.command.run(typed('lab-fee', '0.0432'))).text).toContain('S&P 500 0.0086%')
  expect((await $.command.run(typed('lab-fee', 'nvda'))).text).toContain('Tests on NVDA pay 0.0086% a side')
  const t = await call($, TEST_TOOL_NAME, { coin: 'NVDA', interval: '1h', enter: 'rsi < 40', exit: 'rsi > 60', mark: false })
  expect(t).toContain('Fee 0.0086% a side')
  expect(ledgerWords(store, 'xyz:NVDA 1h')).toEqual(['rsi < 40 exit rsi > 60 fee 0.0086'])
  await settle($)
})

test('#6 the tries ledger keeps a rule as last run: after /lab-fee the luck check reruns it at the new fee', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(600) })
  mock.clock(on, { now: NOW })
  const { store } = world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await call($, TEST_TOOL_NAME, { coin: 'ETH', interval: '1h', enter: 'rsi < 50', exit: 'rsi > 55', mark: false })
  expect(ledgerWords(store, 'ETH 1h')).toEqual(['rsi < 50 exit rsi > 55 fee 0.045'])
  await $.command.run(typed('lab-fee', '0.02'))
  const again = await call($, TEST_TOOL_NAME, { coin: 'ETH', interval: '1h', enter: 'rsi < 50', exit: 'rsi > 55', mark: false })
  expect(again).toContain('Fee 0.02% a side (your fee, set with /lab-fee)')
  expect(ledgerWords(store, 'ETH 1h')).toEqual(['rsi < 50 exit rsi > 55 fee 0.02'])
  await settle($)
})

test('#7 #14 /lab-fee says years of Binance candles pay Binance\'s fee; a deep Workshop card and run say it too', { timeoutMs: 120_000 }, async ($, on) => {
  engine(on, { get: binance(D) })
  mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/work', surface: 'terminal', isInteractive: true })
  expect((await $.command.run(typed('lab-fee', '0.035'))).text).toContain("runs on years of Binance candles (the Workshop's usual on crypto) pay Binance's 0.05%.")
  expect((await $.command.run(typed('lab-fee', 'sol 0.02'))).text).toBe("SOL's fee is set: 0.02% a side for every test on SOL. Other coins and markets keep theirs. Runs on years of Binance candles pay Binance's 0.05%.\nNext: /lab-fee shows the fees the tests use.")
  const card = await call($, WORKSHOP_TOOL_NAME, { action: 'card', name: 'sol dip', coin: 'SOL', interval: '1d', rule: 'rsi < 40 exit rsi > 50' })
  expect(card).toMatch(/^Fee: 0\.05% a side \(Binance's fee, as it runs on years of Binance candles\)\.$/m)
  const run = await call($, WORKSHOP_TOOL_NAME, { action: 'run', name: 'sol dip' })
  expect(run).toMatch(/ on Binance.*, fee 0\.05% a side \(Binance's fee\) and funding\./)
  await settle($)
})

test('#8 #19 #20 /lab-fee reads a decimal comma and "reset" first', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { markets: true })
  mock.clock(on, { now: NOW })
  const { store } = world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  expect((await $.command.run(typed('lab-fee', '0,035'))).text).toMatch(/^Your fee is set: 0\.035% a side on crypto coins\./)
  expect((await $.command.run(typed('lab-fee', 'gold 0,05'))).text).toMatch(/^Gold's fee is set: 0\.05% a side/)
  expect(store.get('fees')).toEqual({ tier: 0.035, coins: { 'xyz:GOLD': 0.05 } })
  expect((await $.command.run(typed('lab-fee', 'reset gold'))).text).toMatch(/^Gold's own fee is gone\. Tests on Gold pay 0\.07% a side/)
  expect(store.get('fees')).toEqual({ tier: 0.035, coins: {} })
})

test('#9 an out-of-range fee on a name that is no coin says so, with a Next line that runs', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { markets: true })
  mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  expect((await $.command.run(typed('lab-fee', 'nope 5'))).text).toBe('No Hyperliquid perp or market named NOPE.\nNext: /lab-fee shows the fees the tests use.')
  expect((await $.command.run(typed('lab-fee', 'gold 5'))).text).toBe("A fee a side is between 0 and 1%, so 5% can't be right.\nNext: /lab-fee gold shows its fee now.")
})

test('#11 #13 #18 typed "across" keeps market names of several words, and markets only are said as markets', { timeoutMs: 60_000 }, async ($, on) => {
  const us100: [Record<string, unknown>, Record<string, unknown>] = [{ name: 'xyz:XYZ100', szDecimals: 2, deployerFeeScale: '1.0', growthMode: 'enabled' }, ctx('25000.0', '70000000.0')]
  engine(on, { xyzBody: () => xyzWith([us100]), candles: () => candlesFixture(600) })
  mock.clock(on, { now: NOW })
  const { store } = world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const test1 = async (args: string) => (await $.command.run(typed('lab-test', args))).text ?? ''
  const sp = await test1('rsi < 50 exit rsi > 55 across gold s&p 500 on 1h')
  expect(sp).toMatch(/^Test across 2 markets on 1h: /)
  expect(sp).toMatch(/^· Gold: /m)
  expect(sp).toMatch(/^· S&P 500: /m)
  expect(sp).toContain("Each market's own fee a side (Gold 0.09%, S&P 500 0.009%: Hyperliquid's) and its real funding.")
  expect(sp).not.toMatch(/\bcoins?\b|xyz:/)
  const eur = await test1('rsi < 50 exit rsi > 55 across gold eur/usd on 1h')
  expect(eur).toMatch(/^· EUR\/USD: /m)
  const tech = await test1('rsi < 50 exit rsi > 55 across gold us tech 100 on 1h')
  expect(tech).toMatch(/^Test across 2 markets on 1h: /)
  expect(tech).toMatch(/^· US Tech 100: /m)
  expect(tech).not.toMatch(/· (US|TECH|100): /)
  // Coins stay coins, with or without commas.
  const coins = await test1('rsi < 50 exit rsi > 55 across BTC, ETH, SOL on 1h')
  expect(coins).toMatch(/^Test across 3 coins on 1h: /)
  // The tool takes them as one string too.
  const tool = await call($, TEST_TOOL_NAME, { coins: 'gold, s&p 500', interval: '1h', enter: 'rsi < 50', exit: 'rsi > 55' })
  expect(tool).toMatch(/^Test across 2 markets on 1h: /)
  expect(Object.keys(store.get('ledger') as Record<string, unknown>)).toEqual(expect.arrayContaining(['xyz:GOLD 1h', 'xyz:SP500 1h', 'xyz:EUR 1h', 'xyz:XYZ100 1h']))
  await settle($)
})

test('#18 a test that holds on a market names a new market as the next step', { timeoutMs: 60_000 }, async ($, on) => {
  engine(on, { markets: true, candles: coin => rowsOf(walk(2500, seedOf(coin), 0.006), coin) })
  mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const t = await call($, TEST_TOOL_NAME, { coin: 'gold', interval: '1h', enter: 'ta.roc(close, 1) > 0.5', hold: 1, mark: false })
  expect(t).toContain('so the next step is a new market or a later stretch.')
  expect(t).not.toMatch(/a new coin/)
  await settle($)
})

test('#12 the Workshop\'s other markets have history enough to be judged: a young one is passed over', { timeoutMs: 20000 }, async ($, on) => {
  const more: [Record<string, unknown>, Record<string, unknown>][] = [
    [{ name: 'xyz:SILVER', szDecimals: 2, deployerFeeScale: '0.5' }, ctx('48.1', '60000000.0')],
    [{ name: 'xyz:COPPER', szDecimals: 2, deployerFeeScale: '1.0', growthMode: 'enabled' }, ctx('4.9', '50000000.0')],
    [{ name: 'xyz:PLATINUM', szDecimals: 2, deployerFeeScale: '1.0' }, ctx('980.0', '500000000.0')],
  ]
  const young = new Set(['xyz:SILVER', 'xyz:COPPER'])
  engine(on, { xyzBody: () => xyzWith(more), candles: coin => rowsOf(walk(young.has(coin) ? 200 : 2500, seedOf(coin), false), coin) })
  mock.clock(on, { now: NOW })
  const { files } = world(on)
  await $.session.start({ cwd: '/work', surface: 'terminal', isInteractive: true })
  const card = await call($, WORKSHOP_TOOL_NAME, { action: 'card', name: 'push', coin: 'gold', interval: '1h', rule: 'ta.roc(close, 1) > 0.5 hold 1' })
  // Silver and Copper are Gold's kind but have 200 candles: Platinum, then the most traded with history enough.
  expect(card).toContain('it is checked on Platinum, NVDA, S&P 500, EUR/USD, each at 2x its own fee, and passes at 3 of 4.')
  expect(JSON.parse(fileOf(files, '/data/lab-desk/workshop/cards.json')).push.others).toEqual(['xyz:PLATINUM', 'xyz:NVDA', 'xyz:SP500', 'xyz:EUR'])
})

test('#15 a test on another coin or market than the chart\'s points its Next line at what was tested', { timeoutMs: 60_000 }, async ($, on) => {
  engine(on, { markets: true, candles: () => candlesFixture(600) })
  mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const sp = await call($, TEST_TOOL_NAME, { coin: 'S&P 500', interval: '4h', enter: 'rsi < 20', hold: 3, mark: false })
  expect(sp).toMatch(/^Next: ask Claude "test rsi < 20 hold 3 on S&P 500 1h"$/m)
  const eth = await call($, TEST_TOOL_NAME, { coin: 'ETH', interval: '1h', enter: 'rsi < 10', hold: 3, mark: false })
  expect(eth).toMatch(/^Next: ask Claude "test rsi < 10 hold 3 on ETH 1h with deep on"$/m)
  // On the chart's own coin and market the typed command stays.
  const btc = await call($, TEST_TOOL_NAME, { coin: 'BTC', interval: '1h', enter: 'rsi < 10', hold: 3, mark: false })
  expect(btc).toMatch(/^Next: \/lab-test rsi < 10 hold 3 deep$/m)
  await $.command.run(typed('lab-chart', 'gold 4h'))
  const gold = await call($, TEST_TOOL_NAME, { coin: 'gold', interval: '4h', enter: 'rsi < 20', hold: 3, mark: false })
  expect(gold).toMatch(/^Next: \/lab-test rsi < 20 hold 3 on 1h$/m)
  await settle($)
})

test('#16 the Workshop verdict says each other coin paid twice its own fee when the fees differ', { timeoutMs: 180_000 }, async ($, on) => {
  engine(on, { candles: coin => rowsOf(walk(2500, seedOf(coin), 0.006), coin) })
  mock.clock(on, { now: NOW })
  const { files } = world(on)
  await $.session.start({ cwd: '/work', surface: 'terminal', isInteractive: true })
  await $.command.run(typed('lab-fee', 'btc 0.02'))
  await call($, WORKSHOP_TOOL_NAME, { action: 'card', name: 'push', coin: 'BTC', interval: '1h', rule: 'ta.roc(close, 1) > 0.5 hold 1', deep: false })
  const text = await call($, WORKSHOP_TOOL_NAME, { action: 'run', name: 'push' })
  expect(text).toMatch(/ of 3 other coins, each at 2x its own fee \(ETH [^,]+, SOL [^,]+, HYPE [^)]+\)/)
  expect(text).not.toContain('at 2x the fee')
  const svg = fileOf(files, 'workshop/push/card.svg')
  expect(svg.replace(/<\/text>\n<text [^>]*>/g, ' ')).toContain('other coins, each at 2x its own fee (')
  // The picture keeps its layout: the verdict wrapped as before, the lines under it in the picture's room.
  const heads = [...svg.matchAll(/<text x="56" y="(\d+)" font-size="23" font-weight="600" fill="[^"]+">([^<]*)<\/text>/g)]
  expect(heads.length).toBeGreaterThan(0)
  heads.forEach((h, i) => expect(Number(h[1])).toBe(184 + i * 32))
  for (const h of heads) expect((h[2] ?? '').length).toBeLessThanOrEqual(94)
  const body = [...svg.matchAll(/<text x="56" y="(\d+)" font-size="17" fill="#9598a1">/g)].map(b => Number(b[1]))
  expect(body.length).toBeGreaterThan(0)
  expect(body[0]).toBe(184 + heads.length * 32 + 18)
  for (const y of body) expect(y).toBeLessThanOrEqual(590)
  await settle($)
})

test('#17 #21 /lab-after on a market: funding is for a test, open interest for crypto coins, said at once while the markets read is down too', { timeoutMs: 20000 }, async ($, on) => {
  const opts = { markets: true, isXyzDown: true, candles: () => candlesFixture(600) }
  engine(on, opts)
  const clock = mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const funding = "What happened after can't read funding on Gold yet; a test on Gold can.\nNext: /lab-after gold rsi < 30"
  const oi = "Open interest words are for crypto coins, so what happened after on Gold can't read them.\nNext: /lab-after gold rsi < 30"
  // Down: the refusals that never need the markets read come at once, not "ask again in a minute".
  expect(await call($, HISTORY_TOOL_NAME, { mode: 'after', coin: 'gold', when: 'funding > 20', mark: false })).toBe(funding)
  expect(await call($, HISTORY_TOOL_NAME, { mode: 'after', coin: 'gold', when: 'oi change 24 > 10', mark: false })).toBe(oi)
  expect(await call($, HISTORY_TOOL_NAME, { mode: 'after', coin: 'gold', when: 'rsi < 30', deep: true, mark: false })).toBe("Years of history are for crypto coins; Gold uses Hyperliquid's own candles.\nNext: ask Claude \"the same without deep\"")
  expect(await call($, TEST_TOOL_NAME, { coin: 'gold', enter: 'rsi < 30', hold: 10, deep: true })).toBe("Gold has no years of history: Binance, where they come from, has no such market.\nNext: ask Claude \"the same on Gold without deep\"")
  expect(await call($, TEST_TOOL_NAME, { coin: 'gold', enter: 'oi change 24 > 10', hold: 10 })).toBe("Open interest words are for crypto coins, so a test on Gold can't read them.\nNext: ask Claude \"the same rule on Gold without the open interest part\"")
  expect(await call($, SWARM_TOOL_NAME, { coin: 'gold', deep: true, rules: ['rsi < 30 hold 10', 'rsi > 70 hold 6 short'] })).toBe("Gold has no years of history: Binance, where they come from, has no such market.\nNext: ask Claude \"the same on Gold without deep\"")
  expect(await call($, WORKSHOP_TOOL_NAME, { action: 'card', name: 'oi', coin: 'gold', interval: '1h', rule: 'oi change 24 > 10 hold 12' })).toBe("Open interest words are for crypto coins, so the Workshop on Gold can't read them.\nNext: ask Claude \"the same rule on Gold without the open interest part\"")
  // An ask the market can take still waits for the markets read.
  expect(await call($, TEST_TOOL_NAME, { coin: 'gold', enter: 'rsi < 30', hold: 10 })).toBe("The markets read could not be had just now, so Gold can't be read. Try again in a minute.\nNext: ask Claude \"try that again\"")
  // Up: the same words.
  opts.isXyzDown = false
  await clock.advance(70_000)
  expect(await call($, HISTORY_TOOL_NAME, { mode: 'after', coin: 'gold', when: 'funding > 20', mark: false })).toBe(funding)
  expect(await call($, HISTORY_TOOL_NAME, { mode: 'after', coin: 'gold', when: 'oi change 24 > 10', mark: false })).toBe(oi)
  expect(await call($, TEST_TOOL_NAME, { coin: 'gold', enter: 'rsi < 30', hold: 10, deep: true })).toBe("Gold has no years of history: Binance, where they come from, has no such market.\nNext: ask Claude \"the same on Gold without deep\"")
  await settle($)
})

test('#22 a second look on "long the S&P 500" is about the S&P 500; "short the dip, then long sol" stays SOL', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { markets: true })
  mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  expect(await call($, LOOK_TOOL_NAME, { idea: 'long the S&P 500' })).toMatch(/^Second look at: long the S&P 500 \(S&P 500, long\)\./m)
  expect(await call($, LOOK_TOOL_NAME, { idea: 'short the s&p 500 here' })).toMatch(/\(S&P 500, short\)\./)
  expect(await call($, LOOK_TOOL_NAME, { idea: 'long the gold here' })).toMatch(/\(Gold, long\)\./)
  expect(await call($, LOOK_TOOL_NAME, { idea: 'short the dip, then long sol' })).toMatch(/^Second look at: short the dip, then long sol \(SOL[,)]/m)
  await settle($)
})

test('#23 while the markets read is down, an alert that names the chart\'s own market is set, as one with no name is', { timeoutMs: 20000 }, async ($, on) => {
  const opts = { markets: true, isXyzDown: false }
  engine(on, opts)
  const clock = mock.clock(on, { now: NOW })
  const { store } = world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run(typed('lab-chart', 'gold 1h'))
  opts.isXyzDown = true
  await clock.advance(70_000)
  const tool = String((await $.tool.call({ tool: CHART_TOOL_NAME, alerts: [{ coin: 'Gold', when: 'rsi > 99' }] } as never)).result ?? '')
  expect(tool).toContain('Alert set: Gold when')
  expect((await $.command.run(typed('lab-alert', 'gold rsi < 30'))).text).toMatch(/^Alert set: Gold when /)
  // Another market still waits for the markets read.
  expect((await $.command.run(typed('lab-alert', 's&p 500 rsi < 30'))).text).toMatch(/^The markets read could not be had just now, so the S&P 500 alert can't be set\./)
  expect(((store.get('alerts') as { coin: string }[] | undefined) ?? []).map(a => a.coin)).toEqual(['xyz:GOLD', 'xyz:GOLD'])
  await settle($)
})

test('#11 a full stop after the last name in "across" is not part of it', { timeoutMs: 60_000 }, async ($, on) => {
  engine(on, { markets: true, candles: () => candlesFixture(600) })
  mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const t = (await $.command.run(typed('lab-test', 'rsi < 30 exit rsi > 50 across BTC ETH.'))).text ?? ''
  expect(t).toMatch(/^Test across 2 coins on 1h: /)
  expect(t).toMatch(/^· ETH: /m)
  expect(t).not.toContain('ETH.')
  const m = (await $.command.run(typed('lab-test', 'rsi < 30 exit rsi > 50 across gold s&p 500.'))).text ?? ''
  expect(m).toMatch(/^· S&P 500: /m)
  await settle($)
})

test('#24 "across" with one market said two ways is that market\'s own test', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { markets: true, candles: () => candlesFixture(600) })
  mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  expect(await call($, TEST_TOOL_NAME, { coin: 'S&P 500', coins: ['sp500'], enter: 'rsi < 30', hold: 5, mark: false })).toMatch(/^Test: S&P 500 1h on Hyperliquid/)
  expect(await call($, TEST_TOOL_NAME, { coin: 'xau', coins: ['gold'], enter: 'rsi < 30', hold: 5, mark: false })).toMatch(/^Test: Gold 1h on Hyperliquid/)
  // Two different ones are still refused.
  expect(await call($, TEST_TOOL_NAME, { coin: 'gold', coins: ['sp500'], enter: 'rsi < 30', hold: 5, mark: false })).toMatch(/^Test: across takes 2 to 5 coins/)
  await settle($)
})
