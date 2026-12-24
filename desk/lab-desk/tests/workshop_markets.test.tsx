// The Workshop on markets (1.4.9): Gold, the S&P 500 or NVDA on Hyperliquid's own candles, each market's own fee, and
// the fairest check on 4 other markets (its own kind first, then the most traded), each at twice its own fee. No network.

import type { On } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'

import type { Candle } from '../types'
import { NOW, PANE, XYZ_FIXTURE, candlesFixture, engine, typed } from './fixtures'
import { seededRandom } from '../hooks/honest'
import { BANNED_WORDS } from '../hooks/workshop'

const H = 3_600_000
const TOOL = 'mcp__lab-desk__chart_workshop'
const PLANT = 'ta.roc(close, 1) > 0.5 hold 1'

/** A random walk; with `plant`, a candle up more than 0.5% is followed by a push of that size the same way. */
function walk(n: number, seed: number, plant: number | false): Candle[] {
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
    out.push({ t: NOW - (n - i) * H, o, h: Math.max(o, p), l: Math.min(o, p), c: p, v: 1 })
  }
  return out
}

const rowsOf = (c: readonly Candle[], coin: string) => c.map(k => ({ t: k.t, T: k.t + H - 1, s: coin, i: '1h', o: String(k.o), c: String(k.c), h: String(k.h), l: String(k.l), v: '1', n: 1 }))
const seedOf = (coin: string) => [...coin].reduce((a, ch) => a * 31 + ch.charCodeAt(0), 7) % 1000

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

function memStore(on: On): Map<string, unknown> {
  const m = new Map<string, unknown>()
  on('store.get', (_, e) => ({ value: m.get(e.key) }))
  on('store.set', (_, e) => (m.set(e.key, e.value), { value: undefined }))
  on('store.delete', (_, e) => (m.delete(e.key), { value: undefined }))
  on('store.keys', () => ({ value: [...m.keys()] }))
  return m
}

const fileOf = (m: Map<string, string>, end: string) => [...m.entries()].find(([k]) => k.endsWith(end))?.[1] ?? ''

/** A market's row in the markets read. */
const ctx = (px: string, vol: string) => ({ funding: '0.0000100', openInterest: '1000.0', markPx: px, midPx: px, prevDayPx: px, dayNtlVlm: vol, oraclePx: px })

/** More commodities for the markets read: Silver (scale 0.5, so 0.0675% a side), Copper (growth mode, 0.009%), Platinum (0.09%, the most traded). */
const METALS: Record<string, [Record<string, unknown>, Record<string, unknown>]> = {
  SILVER: [{ name: 'xyz:SILVER', szDecimals: 2, deployerFeeScale: '0.5' }, ctx('48.1', '60000000.0')],
  COPPER: [{ name: 'xyz:COPPER', szDecimals: 2, deployerFeeScale: '1.0', growthMode: 'enabled' }, ctx('4.9', '50000000.0')],
  PLATINUM: [{ name: 'xyz:PLATINUM', szDecimals: 2, deployerFeeScale: '1.0' }, ctx('980.0', '500000000.0')],
}

/** The markets read with the metals named next to Gold. */
const metalsOf = (names: readonly string[]) =>
  JSON.stringify([
    { universe: [...XYZ_FIXTURE[0].universe, ...names.map(n => METALS[n]![0])] },
    [...XYZ_FIXTURE[1], ...names.map(n => METALS[n]![1])],
  ])

/** Silver and Copper next to Gold: both trade less than NVDA and the S&P 500, yet come first for Gold: the same kind. */
const withMetals = () => metalsOf(['SILVER', 'COPPER'])

test('the Workshop on Gold: 4 other markets (its kind first) each at twice its own fee, Gold\'s fee on the run, plain names in every file', { timeoutMs: 180_000 }, async ($, on) => {
  engine(on, { xyzBody: withMetals, candles: coin => rowsOf(walk(2500, seedOf(coin), 0.006), coin) })
  mock.clock(on, { now: NOW })
  const store = memStore(on)
  const files = folders(on)
  const toasts: string[] = []
  on('ui.toast', (_, e) => (toasts.push(e.text), { value: undefined }))
  await $.session.start({ cwd: '/work', surface: 'terminal', isInteractive: true })
  const call = async (input: Record<string, unknown>) => String((await $.tool.call({ tool: TOOL, ...input } as never)).result ?? '')
  // The card, deep left on as by default: a market runs on Hyperliquid's own candles, and says so in one line.
  const card = await call({ action: 'card', name: 'push', rule: PLANT, coin: 'gold', interval: '1h' })
  expect(card).toMatch(/^Workshop idea card: push\. Nothing has run and nothing is counted yet\.$/m)
  expect(card).toMatch(/^Binance, where years of history come from, has no markets, so this card runs on Hyperliquid's own Gold candles\.$/m)
  expect(card).toMatch(/^Rule: ta\.roc\(close, 1\) > 0\.5 hold 1 on Gold 1h, long\.$/m)
  expect(card).toMatch(/^Fee: 0\.09% a side \(Hyperliquid's fee for Gold\)\.$/m)
  expect(card).toContain('each a try on Gold, judged together with every earlier try on Gold 1h (none yet). If the strongest holds on the unseen part, it is checked on Silver, Copper, NVDA, S&P 500, each at 2x its own fee, and passes at 3 of 4.')
  expect(card).not.toMatch(/xyz:|\bdeep\b|crypto coins/)
  expect(card).not.toMatch(BANNED_WORDS)
  expect(store.get('triesTotal')).toBe(undefined)
  const idea = fileOf(files, 'workshop/push/idea.md')
  expect(idea).toMatch(/^- Where: Gold 1h, long, on Hyperliquid, fee 0\.09% a side \(Hyperliquid's fee for Gold\)$/m)
  expect(idea).toContain('and on 3 of Silver, Copper, NVDA, S&P 500 at 2x each one\'s own fee.')

  const text = await call({ action: 'run', name: 'push' })
  expect(text).toMatch(/^Workshop: push, built and tested \(Gold 1h, long\)\.$/m)
  expect(text).toMatch(/^Tested: \d+ versions of your idea \(only its own numbers and hold moved\), .* on Hyperliquid.*, fee 0\.09% a side \(Hyperliquid's fee for Gold\) and funding\./m)
  expect(text).toMatch(/^Passed the history checks: (your rule|the version "[^"]+") beat luck on Gold (1h|4h|1d) across every try there, held on the unseen part, and held on [34] of 4 other markets, each at 2x its own fee \(Silver [^,]+, Copper [^,]+, NVDA [^,]+, S&P 500 [^)]+\)\. Still only history\.$/m)
  expect(text).toMatch(/^Tries on Gold, all intervals: \d+ \(kept for good\)\./m)
  expect(text.match(/^Next: /gm)?.length).toBe(1)
  expect(text).not.toMatch(/xyz:|other coins|\bdeep\b/)
  expect(text).not.toMatch(BANNED_WORDS)
  // What it says while it works names Gold and the other markets plainly.
  expect(toasts.filter(t => /xyz:/.test(t))).toEqual([])
  const said = toasts.filter(t => /^(Workshop: testing|Testing \d)/.test(t))
  expect(said.length).toBe(2)
  expect(said[0]).toMatch(/^Workshop: testing \d+ versions of push on Gold 1h…$/)
  expect(said[1]).toMatch(/^Testing 4 markets: reading history and funding for 4 of them first, about \d+ s, /)
  // Each file names the markets plainly; the fees are Gold's own and twice each other market's own.
  const json = JSON.parse(fileOf(files, 'workshop/push/result.json')) as { coin: string; fee: number; verdict: string; other_coins: { coin: string; fee: number }[] }
  expect(json.coin).toBe('Gold')
  expect(json.fee).toBe(0.0009)
  expect(json.verdict).toBe('passed')
  expect(json.other_coins.map(o => [o.coin, o.fee])).toEqual([['Silver', 0.00135], ['Copper', 0.00018], ['NVDA', 0.00018], ['S&P 500', 0.00018]])
  const md = fileOf(files, 'workshop/push/card.md')
  expect(md).toContain('Each market at 2x its own fee a side (Silver 0.135%, Copper 0.018%, NVDA 0.018%, S&P 500 0.018%) and its real funding.')
  expect(md).toMatch(/^Test across 4 markets on 1h: /m)
  expect(md).not.toMatch(/\bcoins?\b/)
  expect(fileOf(files, 'workshop/push/marker.pine')).toContain('Workshop · push · Gold 1h')
  const strategy = fileOf(files, 'workshop/push/strategy.pine')
  expect(strategy).toContain('strategy("Workshop · push · Gold 1h · Lab fills"')
  expect(strategy).toContain('commission_value = 0.09, slippage = 0')
  const svg = fileOf(files, 'workshop/push/card.svg').replace(/<\/text>\n<text [^>]*>/g, ' ')
  expect(svg).toContain('other markets, each at 2x its own fee')
  expect(svg).not.toMatch(/\bcoins?\b/)
  for (const [path, body] of files) if (path.includes('workshop/push/')) expect(`${path}: ${body.includes('xyz:') ? 'xyz:' : 'plain'}`).toBe(`${path}: plain`)
  // The bench checks a market rule, by its plain name, and counts no try.
  const tries = JSON.stringify(store.get('triesTotal'))
  const check = await call({ action: 'check' })
  expect(check).toMatch(/^· push \(ta\.roc\(close, 1\) > 0\.\d+ hold \d fee 0\.09 on Gold 1h, from .+ UTC\): 0 forward trades so far; numbers at 30\.$/m)
  expect(check).not.toContain('xyz:')
  expect(JSON.stringify(store.get('triesTotal'))).toBe(tries)
  // Forget takes the market card off the bench and the cards; its files stay.
  expect(await call({ action: 'forget', name: 'push' })).toBe('Workshop: "push" is off the bench. Its files in workshop/push/ stay, as they are yours, and the tries it counted stay counted.\nNext: /lab-workshop check scores what is left.')
  expect(Object.keys(JSON.parse(fileOf(files, '/data/lab-desk/workshop/cards.json')) as Record<string, unknown>)).not.toContain('push')
  expect((JSON.parse(fileOf(files, '/data/lab-desk/workshop/bench.json')) as { name: string }[]).map(r => r.name)).not.toContain('push')
  expect(await call({ action: 'check' })).not.toContain('push')
  expect(fileOf(files, 'workshop/push/result.json')).not.toBe('')
})

test('a market rule that gives its own fee checks the other markets at twice that fee, and says so', { timeoutMs: 180_000 }, async ($, on) => {
  engine(on, { xyzBody: withMetals, candles: coin => rowsOf(walk(2500, seedOf(coin), 0.006), coin) })
  mock.clock(on, { now: NOW })
  memStore(on)
  const files = folders(on)
  await $.session.start({ cwd: '/work', surface: 'terminal', isInteractive: true })
  const call = async (input: Record<string, unknown>) => String((await $.tool.call({ tool: TOOL, ...input } as never)).result ?? '')
  const card = await call({ action: 'card', name: 'push', rule: `${PLANT} fee 0.02`, coin: 'gold', interval: '1h' })
  expect(card).toMatch(/^Fee: 0\.02% a side \(as asked\)\.$/m)
  expect(card).toContain('it is checked on Silver, Copper, NVDA, S&P 500 at 2x the fee, and passes at 3 of 4.')
  expect(card).not.toContain('own fee')
  const idea = fileOf(files, 'workshop/push/idea.md')
  expect(idea).toMatch(/^- Where: Gold 1h, long, on Hyperliquid, fee 0\.02% a side \(as asked\)$/m)
  expect(idea).toContain('and on 3 of Silver, Copper, NVDA, S&P 500 at 2x the fee.')
  expect(idea).not.toContain('own fee')
  const text = await call({ action: 'run', name: 'push' })
  expect(text).toMatch(/, fee 0\.02% a side \(as asked\) and funding\./)
  expect(text).toMatch(/ of 4 other markets at 2x the fee \(Silver [^,]+, Copper [^,]+, NVDA [^,]+, S&P 500 [^)]+\)/)
  const md = fileOf(files, 'workshop/push/card.md')
  expect(md).toMatch(/^Test across 4 markets on 1h: .* Fee 0\.040% a side and each market's real funding\. Only each market's unseen last 30% is shown; every market counts as a try on that market\.$/m)
  expect(md).not.toMatch(/\bcoins?\b|own fee/)
  const json = JSON.parse(fileOf(files, 'workshop/push/result.json')) as { fee: number; other_coins: { coin: string; fee: number }[] }
  expect(json.fee).toBe(0.0002)
  expect(json.other_coins.map(o => [o.coin, o.fee])).toEqual([['Silver', 0.0004], ['Copper', 0.0004], ['NVDA', 0.0004], ['S&P 500', 0.0004]])
})

test('a card on NVDA says it runs on Hyperliquid\'s candles, with NVDA\'s fee and the other stock first; open interest words are refused', { timeoutMs: 20000 }, async ($, on) => {
  // Candles enough on 4h: a market with too few is refused at the card.
  engine(on, { markets: true, candles: () => candlesFixture(400) })
  mock.clock(on, { now: NOW })
  memStore(on)
  const files = folders(on)
  await $.session.start({ cwd: '/work', surface: 'terminal', isInteractive: true })
  const call = async (input: Record<string, unknown>) => String((await $.tool.call({ tool: TOOL, ...input } as never)).result ?? '')
  const card = await call({ action: 'card', name: 'nv dip', rule: 'rsi < 30 exit rsi > 50', idea: 'NVDA bounces after a dip', source: 'my own', coin: 'NVDA', interval: '4h' })
  expect(card).toMatch(/^Binance, where years of history come from, has no markets, so this card runs on Hyperliquid's own NVDA candles\.$/m)
  expect(card).toMatch(/^Rule: rsi < 30 exit rsi > 50 on NVDA 4h, long\.$/m)
  expect(card).toMatch(/^Fee: 0\.009% a side \(Hyperliquid's fee for NVDA\)\.$/m)
  // Samsung is the one other stock listed; then the most traded: Gold, the S&P 500, EUR/USD.
  expect(card).toContain('it is checked on Samsung, Gold, S&P 500, EUR/USD, each at 2x its own fee, and passes at 3 of 4.')
  expect(card).not.toMatch(/xyz:|\bdeep\b/)
  expect(JSON.parse(fileOf(files, '/data/lab-desk/workshop/cards.json'))['nv-dip']).toMatchObject({ coin: 'xyz:NVDA', deep: false, others: ['xyz:SMSN', 'xyz:GOLD', 'xyz:SP500', 'xyz:EUR'] })
  // Deep off: no line about Binance, the rest the same.
  const off = await call({ action: 'card', name: 'nv two', rule: 'rsi < 30 exit rsi > 50', coin: 'NVDA', interval: '4h', deep: false })
  expect(off).not.toContain('Binance')
  expect(off).toMatch(/^Fee: 0\.009% a side/m)
  const oi = await call({ action: 'card', name: 'oi', rule: 'oi change 24 > 10 hold 12', coin: 'gold', interval: '1h' })
  expect(oi).toBe("Open interest words are for crypto coins, so the Workshop on Gold can't read them.\nNext: ask Claude \"the same rule on Gold without the open interest part\"")
})

test('a market\'s Workshop waits while the markets read is down (nothing counted), takes the member\'s own fee from /lab-fee, and a rule too rare to judge points to a looser one', { timeoutMs: 120_000 }, async ($, on) => {
  const opts: { markets: boolean; isXyzDown: boolean; candles: (coin: string) => Record<string, unknown>[] } = { markets: true, isXyzDown: false, candles: coin => rowsOf(walk(600, seedOf(coin), false), coin) }
  engine(on, opts)
  const clock = mock.clock(on, { now: NOW })
  const store = memStore(on)
  folders(on)
  await $.session.start({ cwd: '/work', surface: 'terminal', isInteractive: true })
  const call = async (input: Record<string, unknown>) => String((await $.tool.call({ tool: TOOL, ...input } as never)).result ?? '')
  expect((await $.command.run(typed('lab-fee', 'gold 0.05'))).text).toMatch(/^Gold's fee is set: 0\.05% a side/)
  const card = await call({ action: 'card', name: 'dip', rule: 'rsi < 30 hold 10', coin: 'gold', interval: '1h' })
  expect(card).toMatch(/^Fee: 0\.05% a side \(your fee for Gold, set with \/lab-fee\)\.$/m)
  opts.isXyzDown = true
  await clock.advance(70_000)
  expect(await call({ action: 'run', name: 'dip' })).toBe("The markets read could not be had just now, so Gold can't be tested yet. Try again in a minute.\nNext: ask Claude \"try that again\"")
  expect(store.get('triesTotal')).toBe(undefined)
  expect(store.get('ledger')).toBe(undefined)
  // Back up: a rule too rare to judge points to a looser rule or a shorter interval, not to Binance (it has no markets).
  opts.isXyzDown = false
  await clock.advance(70_000)
  await call({ action: 'card', name: 'rare', rule: 'rsi < 3 hold 2', coin: 'gold', interval: '1h' })
  const rare = await call({ action: 'run', name: 'rare' })
  expect(rare).toMatch(/^Not judged: none of the \d+ versions had 30 trades on the seen part\.$/m)
  expect(rare).toMatch(/^After this: a looser open condition or a shorter interval through the Workshop again \(each version counts as a try\), or \/lab-workshop check in a few weeks\.$/m)
  expect(rare).not.toMatch(/Binance|\bdeep\b|xyz:/)
})

test('the pane offers Test an idea on a market too, and what it asks keeps to the market\'s price and indicators', async ($, on) => {
  engine(on, { markets: true })
  mock.clock(on, { now: NOW })
  memStore(on)
  const sent: string[] = []
  on('prompt.submit', (_, e) => (sent.push(e.text), { text: e.text }))
  await $.command.run(typed('lab-chart', 'gold 1h'))
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await pane.press({ key: 'test' })
  expect(sent.at(-1)).toMatch(/^Suggest three simple ideas I could test on my Lab desk chart \(Gold .+\), on its price and indicators, one plain line each, .+unseen part first and the luck line word for word/)
  expect(sent.at(-1)).not.toMatch(/xyz:|\b(buy|sell|signals?|targets?|edge)\b|expected move/i)
  await pane.unmount()
})

test('a crypto Workshop run pays the member\'s own fee from /lab-fee, and its other coins twice theirs', { timeoutMs: 120_000 }, async ($, on) => {
  engine(on, { candles: coin => rowsOf(walk(2500, seedOf(coin), 0.006), coin) })
  mock.clock(on, { now: NOW })
  memStore(on)
  const files = folders(on)
  await $.session.start({ cwd: '/work', surface: 'terminal', isInteractive: true })
  const call = async (input: Record<string, unknown>) => String((await $.tool.call({ tool: TOOL, ...input } as never)).result ?? '')
  expect((await $.command.run(typed('lab-fee', '0.035'))).text).toContain('Tests, the Swarm and the Workshop use it from now on')
  await call({ action: 'card', name: 'push', rule: PLANT, coin: 'BTC', interval: '1h', deep: false })
  const text = await call({ action: 'run', name: 'push' })
  expect(text).toMatch(/, fee 0\.035% a side \(your fee, set with \/lab-fee\) and funding\./)
  expect(text).toMatch(/other coins at 2x the fee \(ETH [^,]+, SOL [^,]+, HYPE [^)]+\)/)
  expect(fileOf(files, 'workshop/push/strategy.pine')).toContain('commission_value = 0.035, slippage = 0')
  const json = JSON.parse(fileOf(files, 'workshop/push/result.json')) as { fee: number; other_coins: { coin: string; fee: number }[] }
  expect(json.fee).toBe(0.00035)
  expect(json.other_coins.map(o => [o.coin, o.fee])).toEqual([['ETH', 0.0007], ['SOL', 0.0007], ['HYPE', 0.0007]])
})

test('held on Gold only: the run checks the card\'s own 4 other markets (topped up when one stops trading) and says one market only is usually luck', { timeoutMs: 180_000 }, async ($, on) => {
  let metals = ['SILVER', 'COPPER']
  engine(on, { xyzBody: () => metalsOf(metals), candles: coin => rowsOf(walk(2500, seedOf(coin), coin === 'xyz:GOLD' ? 0.006 : false), coin) })
  const clock = mock.clock(on, { now: NOW })
  memStore(on)
  const files = folders(on)
  await $.session.start({ cwd: '/work', surface: 'terminal', isInteractive: true })
  const call = async (input: Record<string, unknown>) => String((await $.tool.call({ tool: TOOL, ...input } as never)).result ?? '')
  const others = () => (JSON.parse(fileOf(files, 'workshop/push/result.json')) as { other_coins: { coin: string; fee: number }[] }).other_coins.map(o => [o.coin, o.fee])
  expect(await call({ action: 'card', name: 'push', rule: PLANT, coin: 'gold', interval: '1h' })).toContain('it is checked on Silver, Copper, NVDA, S&P 500, each at 2x its own fee')
  // Platinum is listed after the card and trades the most: the run still checks the card's own four.
  metals = ['SILVER', 'COPPER', 'PLATINUM']
  await clock.advance(70_000)
  const text = await call({ action: 'run', name: 'push' })
  expect(text).toMatch(/^Not passed: (your rule|the version "[^"]+") held on Gold, but on only [0-2] of 4 other markets, each at 2x its own fee \(Silver [^,]+, Copper [^,]+, NVDA [^,]+, S&P 500 [^)]+\); what holds on one market only is usually luck\.$/m)
  expect(text.match(/^Next: /gm)?.length).toBe(1)
  expect(text).not.toMatch(/xyz:|one coin|other coins|Platinum/)
  expect(others()).toEqual([['Silver', 0.00135], ['Copper', 0.00018], ['NVDA', 0.00018], ['S&P 500', 0.00018]])
  const svg = fileOf(files, 'workshop/push/card.svg').replace(/<\/text>\n<text [^>]*>/g, ' ')
  expect(svg).toContain('what holds on one market only is usually luck')
  expect(svg).not.toMatch(/\bcoins?\b/)
  // Copper stops trading: the card's three that still do, topped up with Platinum, the most traded of Gold's kind.
  metals = ['SILVER', 'PLATINUM']
  await clock.advance(70_000)
  const again = await call({ action: 'run', name: 'push' })
  expect(again).toMatch(/ of 4 other markets, each at 2x its own fee \(Silver [^,]+, NVDA [^,]+, S&P 500 [^,]+, Platinum [^)]+\); what holds on one market only/)
  expect(others()).toEqual([['Silver', 0.00135], ['NVDA', 0.00018], ['S&P 500', 0.00018], ['Platinum', 0.0018]])
})
