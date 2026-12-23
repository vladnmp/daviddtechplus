// Markets on the desk (1.4.8): stocks, indexes, gold and currencies from Hyperliquid's xyz dex, by their plain names.
import { expect, mock, test } from 'claude-code/testing'

import type { On } from 'claude-code'

import { CHART_TOOL_NAME, HISTORY_TOOL_NAME, LOOK_TOOL_NAME, READ_TOOL_NAME, SWARM_TOOL_NAME, TEST_TOOL_NAME, WORKSHOP_TOOL_NAME } from '../hooks/register'
import { BAND, BRIEF_FIXTURE, NOW, PANE, candlesFixture, engine, typed } from './fixtures'

/** $.store and the files written, readable by the test. */
function world(on: On, start: Record<string, unknown> = {}) {
  const store = new Map(Object.entries(start))
  const files = new Map<string, string>()
  on('store.get', (_, e) => ({ value: store.get(e.key) }))
  on('store.set', (_, e) => {
    store.set(e.key, e.value)
    return { value: undefined }
  })
  on('store.delete', (_, e) => {
    store.delete(e.key)
    return { value: undefined }
  })
  on('store.keys', () => ({ value: [...store.keys()] }))
  on('fs.write', (_, e) => {
    files.set(e.path, e.text)
    return { value: undefined }
  })
  return { store, files }
}

const xyzReads = (requests: string[]) => requests.filter(r => r.includes('"dex":"xyz"')).length
const DAVIDDTECH = 'mcp__claude_ai_DaviddTech___analyze_asset'

test('a market chart by its plain name: Gold, its price, what it is, no funding and no xyz: anywhere', { timeoutMs: 20000 }, async ($, on) => {
  const w = engine(on, { markets: true })
  mock.clock(on, { now: NOW })
  const { files } = world(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const r = await $.command.run(typed('lab-chart', 'gold 1h'))
  expect(w.opens).toEqual(['lab-desk-chart'])
  expect(r.text).toContain('Gold 1h chart open')
  expect(r.text).toContain('Gold here is a commodity price, traded round the clock on Hyperliquid')
  expect(r.text).not.toContain('xyz:')
  expect(r.text).not.toContain('funding')
  expect(w.statuses.at(-1)).toMatch(/^Lab desk READ-ONLY · as of 12:00:00 UTC · Gold 3,801/)
  // The candles are asked for by the exact name Hyperliquid uses.
  expect(w.requests.some(b => b.includes('"coin":"xyz:GOLD"') && b.includes('candleSnapshot'))).toBe(true)

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /^Gold / }))?.text).toMatch(/^Gold {2}[\d,.]+$/)
  expect((await ui.find({ type: 'Text', text: /Prices from Hyperliquid/ }))?.text).toContain('Gold trades round the clock here, also when its home market is closed.')
  // Tests on markets too, and no DaviddTech+ question where it has no symbol.
  expect(await ui.find({ type: 'Button', key: 'test' })).toBeDefined()
  expect(await ui.find({ type: 'Button', key: 'next' })).toBeUndefined()
  // The Coin menu: crypto first, then the markets Hyperliquid has live, by name.
  const menu = await ui.find({ type: 'Select', key: 'coin' })
  const labels = ((menu?.props.options ?? []) as { value: string; label: string }[]).map(o => o.label.split(' ')[0])
  expect(labels[0]).toBe('Gold')
  expect(labels).toContain('S&P 500')
  expect(labels).toContain('NVDA')
  expect(labels).toContain('EUR/USD')
  expect(labels.indexOf('S&P 500')).toBeGreaterThan(labels.indexOf('BTC'))
  expect(labels).not.toContain('US Tech 100') // not in this read
  expect(String((await ui.findAll({ type: 'Svg' })).at(-1)?.props.alt)).toContain('Gold 1h candle chart')
  for (const t of await ui.findAll({ type: 'Text' })) expect(t.text).not.toContain('xyz:')
  await ui.unmount()

  // Saved files and the Pine export use the plain word; the Python keeps the exact name it fetches with.
  const saved = (await $.command.run(typed('lab-chart', 'save'))).text ?? ''
  expect(saved).toContain('lab-charts/gold_1h_')
  for (const k of files.keys()) expect(k.replace(/^[A-Za-z]:/, '')).not.toContain(':')
  const pine = String((await $.tool.call({ tool: 'mcp__lab-desk__chart_read', export: 'pine' } as never)).result ?? '')
  expect(pine).toContain('Lab desk · Gold 1h')
  expect(pine).not.toContain('xyz:')
  const py = String((await $.tool.call({ tool: 'mcp__lab-desk__chart_read', export: 'python' } as never)).result ?? '')
  expect(py).toContain('COIN, INTERVAL, CANDLES = "xyz:GOLD", "1h"')
  expect(py).toContain('lab_gold_1h')
})

test('the market read: once at start, again only after a minute unless a market is in play, one flight at a time', { timeoutMs: 20000 }, async ($, on) => {
  const w = engine(on, { markets: true })
  const clock = mock.clock(on, { now: NOW })
  world(on)
  await $.command.run(typed('lab-watch', 'BTC ETH'))
  expect(xyzReads(w.requests)).toBe(1)
  await clock.advance(30_000)
  expect(xyzReads(w.requests)).toBe(1)
  await clock.advance(30_000)
  expect(xyzReads(w.requests)).toBe(2)
  // With Gold on the watchlist, every 30 s band refresh reads it.
  const r = await $.command.run(typed('lab-watch', 'BTC, gold, s&p 500'))
  expect(r.text).toContain('BTC, Gold, S&P 500')
  const before = xyzReads(w.requests)
  await clock.advance(30_000)
  expect(xyzReads(w.requests)).toBe(before + 1)
  const band = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect((await band.find({ type: 'Button', key: 'coin-xyz:GOLD' }))?.text).toMatch(/^Gold 3,801/)
  expect((await band.find({ type: 'Button', key: 'coin-xyz:SP500' }))?.text).toMatch(/^S&P 500 7,314/)
  await band.unmount()
})

test('a market read that hangs never holds up a crypto chart', { timeoutMs: 20000 }, async ($, on) => {
  const w = engine(on, { markets: true, delay: body => (body.includes('"dex":"xyz"') ? new Promise<void>(() => undefined) : undefined) })
  const clock = mock.clock(on, { now: NOW })
  world(on)
  const r = clock.advance(5_000)
  const opened = $.command.run(typed('lab-chart', 'BTC 1h'))
  await r
  expect((await opened).text).toContain('BTC 1h chart open')
  expect(w.statuses.at(-1)).toMatch(/BTC 97,123/)
  expect(w.statuses.at(-1)).not.toContain('stale')
})

test('markets down: crypto works, and a market name is said as waiting, never as not found', { timeoutMs: 20000 }, async ($, on) => {
  const w = engine(on, { isXyzDown: true })
  mock.clock(on, { now: NOW })
  world(on)
  expect((await $.command.run(typed('lab-chart', 'BTC'))).text).toContain('BTC 1h chart open')
  expect((await $.command.run(typed('lab-chart', 'gold'))).text).toBe("The markets read could not be had just now, so Gold can't be opened. Try again in a minute.\nNext: /lab-chart gold 1h")
  expect(w.opens).toHaveLength(1)
})

test('not found with markets live names them; SPX stays the crypto coin and points to the S&P 500', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { markets: true, mainExtra: [{ name: 'SPX', markPx: '1.234', prevDayPx: '1.2' }] })
  mock.clock(on, { now: NOW })
  world(on)
  expect((await $.command.run(typed('lab-chart', 'NOPE'))).text).toBe('No perp named NOPE on Hyperliquid. Try BTC, ETH, SOL or HYPE, or a market: Gold, S&P 500, NVDA.')
  const spx = (await $.command.run(typed('lab-chart', 'SPX'))).text ?? ''
  expect(spx).toContain('SPX 1h chart open')
  expect(spx).toContain('SPX here is a crypto coin; the S&P 500 is /lab-chart sp500.')
  expect((await $.command.run(typed('lab-chart', 'sp500'))).text).toContain('S&P 500 1h chart open')
})

test('a market with too few candles: tests and the Swarm say so, the Workshop card is refused at the card, and no try is counted', { timeoutMs: 20000 }, async ($, on) => {
  const w = engine(on, { markets: true })
  mock.clock(on, { now: NOW })
  const { store } = world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const keysBefore = [...store.keys()]
  const t = String((await $.tool.call({ tool: TEST_TOOL_NAME, coin: 'Gold', enter: 'rsi < 30', hold: 6, mark: false } as never)).result ?? '')
  expect(t).toBe('Test: Gold 1h has only 60 closed candles so far, too few for seen and unseen parts (202 needed). A shorter timeframe has more candles.\nNext: /lab-test gold rsi < 30 hold 6 on 15m')
  const s = String((await $.tool.call({ tool: SWARM_TOOL_NAME, coin: 'S&P 500', rules: ['rsi < 30 hold 10', 'ema 20 crosses above ema 50 hold 24'], mark: false } as never)).result ?? '')
  // No "deep" offered on a market: Binance has none.
  expect(s).toBe('Swarm: S&P 500 1h has only 60 closed candles, too few to search (300 needed). A shorter timeframe has more.\nNext: ask Claude "the same rules on S&P 500 15m"')
  const k = String((await $.tool.call({ tool: WORKSHOP_TOOL_NAME, action: 'card', name: 'dip', coin: 'gold', rule: 'rsi < 30 hold 10', idea: 'buy the dip', source: 'my own' } as never)).result ?? '')
  // A market reads Hyperliquid's own candles on every interval: too few is said at the card, offering no Binance (it has no markets).
  expect(k).toBe('Workshop: Gold 1h has only 60 closed candles on Hyperliquid, too few to test (300 needed), so no card was made.\nNext: ask Claude "the same idea on 5m"')
  expect(k).not.toMatch(/xyz:|crypto coins for now/)
  const kr = String((await $.tool.call({ tool: WORKSHOP_TOOL_NAME, action: 'run', name: 'dip' } as never)).result ?? '')
  expect(kr).toMatch(/^Workshop: no idea card named "dip"/)
  // Typed, the test runs on the chart's coin: on a Gold chart it says the same.
  await $.command.run(typed('lab-chart', 'gold 1h'))
  const typedTest = (await $.command.run(typed('lab-test', 'rsi < 30 hold 6'))).text ?? ''
  expect(typedTest).toContain('Test: Gold 1h has only 60 closed candles so far')
  const typedSwarm = (await $.command.run(typed('lab-swarm', 'rsi < 30 hold 10; ema 20 crosses above ema 50 hold 24'))).text ?? ''
  expect(typedSwarm).toContain('Swarm: Gold 1h has only 60 closed candles')
  expect(`${t}${s}${typedTest}${typedSwarm}`).not.toMatch(/xyz:|\bdeep\b|crypto coins for now/)
  expect(w.requests.some(b => b.includes('fundingHistory'))).toBe(false)
  expect([...store.keys()].filter(key => !keysBefore.includes(key) && /tries|ledger|bench|workshop/i.test(key))).toEqual([])
})

test('history on a market: after and like run on its own candles; deep, funding and oi words are refused', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { markets: true })
  mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const deep = String((await $.tool.call({ tool: HISTORY_TOOL_NAME, mode: 'after', coin: 'gold', when: 'rsi < 30', deep: true, mark: false } as never)).result ?? '')
  expect(deep).toContain('Years of history are for crypto coins; Gold uses Hyperliquid\'s own candles.')
  const fund = String((await $.tool.call({ tool: HISTORY_TOOL_NAME, mode: 'after', coin: 'gold', when: 'funding > 20', mark: false } as never)).result ?? '')
  expect(fund).toContain("What happened after can't read funding on Gold yet; a test on Gold can.")
  expect(fund).toContain('Next: /lab-after gold rsi < 30')
  const after = String((await $.tool.call({ tool: HISTORY_TOOL_NAME, mode: 'after', coin: 'gold', when: 'rsi < 30', mark: false } as never)).result ?? '')
  expect(after).toContain('Gold')
  expect(after).not.toContain('xyz:')
  expect(after).not.toMatch(/\/lab-test|deep/)
  // 60 candles are too few to count: the Next line names the market, so it runs on it whatever chart is open.
  expect(after).toContain('Next: /lab-after gold rsi < 30 on 15m')
  const like = String((await $.tool.call({ tool: HISTORY_TOOL_NAME, mode: 'like', coin: 'S&P 500', mark: false } as never)).result ?? '')
  expect(like).not.toContain('xyz:')
})

test('alerts by plain name: kept by the exact name, said by the plain one', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { markets: true })
  mock.clock(on, { now: NOW })
  const { store } = world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const a = (await $.command.run(typed('lab-alert', 's&p 500 above 7400'))).text ?? ''
  expect(a).toContain('S&P 500')
  expect(a).not.toContain('xyz:')
  const g = (await $.command.run(typed('lab-alert', 'gold below 3700'))).text ?? ''
  expect(g).toContain('Gold')
  const kept = (store.get('alerts') ?? []) as { coin: string; price?: number }[]
  expect(kept.map(x => [x.coin, x.price])).toEqual([['xyz:SP500', 7400], ['xyz:GOLD', 3700]])
  const tool = String((await $.tool.call({ tool: CHART_TOOL_NAME, alerts: [{ price: 4000, coin: 'Gold' }] } as never)).result ?? '')
  expect(tool).not.toContain('xyz:')
  expect(((store.get('alerts') ?? []) as { coin: string }[]).filter(x => x.coin === 'xyz:GOLD')).toHaveLength(2)
  const off = (await $.command.run(typed('lab-alert', 'remove gold'))).text ?? ''
  expect(off).not.toContain('xyz:')
  expect(((store.get('alerts') ?? []) as { coin: string }[]).map(x => x.coin)).toEqual(['xyz:SP500'])
})

test('DaviddTech+ ranges: NVDA is asked by its own symbol at the live price; Samsung asks nothing and says so', { timeoutMs: 20000 }, async ($, on) => {
  const OK = { content: [{ type: 'text' as const, text: '# NVDA brief' }], isError: false, structuredContent: { headline: 'none' } }
  const w = engine(on, { markets: true, tools: ['Bash', DAVIDDTECH], mcp: server => (server === 'claude_ai_DaviddTech_' ? OK : null) })
  mock.clock(on, { now: NOW })
  world(on)
  await $.command.run(typed('lab-chart', 'smsn'))
  expect(w.mcpCalls).toEqual([])
  expect(w.usageCalls).toEqual([])
  const term = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await term.find({ type: 'Text', text: 'No DaviddTech+ forecast range for Samsung yet.' })).toBeDefined()
  await term.unmount()
  await $.command.run(typed('lab-chart', 'nvda'))
  expect(w.mcpCalls.map(c => c.args)).toEqual([{ symbol: 'NVDA', horizon: 5, price_now: 140.96 }])
})

test('compare and scan say plain names', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { markets: true })
  mock.clock(on, { now: NOW })
  world(on)
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const c = (await $.command.run(typed('lab-chart', 'compare S&P 500'))).text ?? ''
  expect(c).toContain('S&P 500 is on the BTC chart as a % line.')
  expect(c).not.toContain('xyz:')
  await $.command.run(typed('lab-watch', 'BTC, gold'))
  const s = (await $.command.run(typed('lab-scan', 'rsi < 101'))).text ?? ''
  expect(s).toContain('Gold')
  expect(s).not.toContain('xyz:')
})

test('chart_read on a market: what it is, no funding; the Python export header says the plain name', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { markets: true })
  mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run(typed('lab-chart', 'gold 1h'))
  const r = String((await $.tool.call({ tool: READ_TOOL_NAME, candles: 3 } as never)).result ?? '')
  expect(r).toContain('(a commodity price, traded round the clock on Hyperliquid)')
  expect(r).not.toMatch(/funding [+-]?\d/)
  expect(r).not.toContain('xyz:')
  await $.command.run(typed('lab-ind', 'ema 20'))
  const py = (await $.command.run(typed('lab-ind', 'export python'))).text ?? ''
  expect(py).toMatch(/^Gold 1h: /)
  expect(py).toContain('"xyz:GOLD"')
})

test('a market name of several words works in /lab-like and the /lab-swarm head; a rule named Gold stays a name', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { markets: true })
  mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const like = (await $.command.run(typed('lab-like', 's&p 500 1h'))).text ?? ''
  expect(like).not.toContain('No Hyperliquid perp named')
  expect(like).toContain('S&P 500')
  const head = (await $.command.run(typed('lab-swarm', 's&p 500 4h: rsi < 30 hold 10; ema 20 crosses above ema 50 hold 24'))).text ?? ''
  expect(head).toContain('Swarm: S&P 500 4h has only 57 closed candles')
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const named = (await $.command.run(typed('lab-swarm', 'Gold: close > ema 200 hold 10; Fade: rsi > 70 hold 6 short'))).text ?? ''
  expect(named).toContain('BTC 1h')
  expect(named).not.toContain('Gold')
})

test('the watchlist keeps one entry per market, however it was typed', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { markets: true })
  mock.clock(on, { now: NOW })
  const { store } = world(on)
  const r = (await $.command.run(typed('lab-watch', 'gold, xau, btc, s&p 500, sp500'))).text ?? ''
  expect(r).toContain('Watchlist above the prompt: Gold, BTC, S&P 500 (')
  expect(store.get('watch')).toEqual(['xyz:GOLD', 'BTC', 'xyz:SP500'])
  const band = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect(await band.findAll({ type: 'Button', key: 'coin-xyz:GOLD' })).toHaveLength(1)
  await band.unmount()
})

test('a hung market read ends on its own: the next read starts and markets come back', { timeoutMs: 20000 }, async ($, on) => {
  let n = 0
  const w = engine(on, { markets: true, delay: body => (body.includes('"dex":"xyz"') && n++ === 0 ? new Promise<void>(() => undefined) : undefined) })
  const clock = mock.clock(on, { now: NOW })
  world(on)
  const r = clock.advance(5_000)
  const opened = $.command.run(typed('lab-chart', 'BTC 1h'))
  await r
  expect((await opened).text).toContain('BTC 1h chart open')
  expect(xyzReads(w.requests)).toBe(1)
  await clock.advance(20_000)
  const gold = clock.advance(5_000)
  const g = $.command.run(typed('lab-chart', 'gold'))
  await gold
  expect((await g).text).toContain('Gold 1h chart open')
  expect(xyzReads(w.requests)).toBeGreaterThanOrEqual(2)
})

test('second look: "long S&P 500" is the S&P 500, not the coin S', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { markets: true, mainExtra: [{ name: 'S', markPx: '0.5', prevDayPx: '0.5' }] })
  mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const b = String((await $.tool.call({ tool: LOOK_TOOL_NAME, idea: 'long S&P 500 here, it bounced off 6800' } as never)).result ?? '')
  expect(b).toMatch(/S&P 500 7,3\d\d/)
  expect(b).not.toContain('(S, long)')
  expect(b).not.toContain('xyz:')
})

test('second look with markets down: a market word is not called unknown, and no exact name shows', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { isXyzDown: true })
  mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const typedCoin = String((await $.tool.call({ tool: LOOK_TOOL_NAME, idea: 'long here', coin: 'gold' } as never)).result ?? '')
  expect(typedCoin).toContain("Second look: the markets read could not be had just now, so gold can't be checked.")
  const inIdea = String((await $.tool.call({ tool: LOOK_TOOL_NAME, idea: 'long S&P 500 here' } as never)).result ?? '')
  expect(inIdea).toContain("The markets read could not be had just now, so S&P 500 can't be checked and this brief is on BTC")
  expect(inIdea).not.toMatch(/xyz:|XYZ:/)
})

test('across with one coin is that coin, a market too; on a market chart an across where none ran names the coins asked', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { markets: true })
  mock.clock(on, { now: NOW })
  const { store } = world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const one = String((await $.tool.call({ tool: TEST_TOOL_NAME, coins: ['gold'], enter: 'rsi < 30', hold: 6, mark: false } as never)).result ?? '')
  expect(one).toBe('Test: Gold 1h has only 60 closed candles so far, too few for seen and unseen parts (202 needed). A shorter timeframe has more candles.\nNext: /lab-test gold rsi < 30 hold 6 on 15m')
  const typedOne = (await $.command.run(typed('lab-test', 'rsi < 30 hold 6 across gold'))).text ?? ''
  expect(typedOne).toContain('Test: Gold 1h has only 60 closed candles so far')
  expect([...store.keys()].filter(key => /tries|ledger/i.test(key))).toEqual([])
  await $.command.run(typed('lab-chart', 'gold 1h'))
  const across = (await $.command.run(typed('lab-test', 'rsi < 30 hold 6 across btc eth'))).text ?? ''
  // No row ran and Gold (the chart's) was not asked: the Next line names the two asked, never the bare test on Gold.
  expect(across).toContain('A shorter timeframe has more candles.\nNext: /lab-test rsi < 30 hold 6 across BTC ETH on 15m')
  expect(across).not.toContain('/lab-chart')
})

test('Compare through the chart tool is said once', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { markets: true })
  mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const r = String((await $.tool.call({ tool: CHART_TOOL_NAME, coin: 'BTC', compare: 'S&P 500' } as never)).result ?? '')
  expect(r).toContain('S&P 500 is on the BTC chart as a % line.')
  expect(r.split('Compare: S&P 500').length - 1).toBe(1)
  const off = String((await $.tool.call({ tool: CHART_TOOL_NAME, compare: 'off' } as never)).result ?? '')
  expect(off).toContain('Compare off: S&P 500 taken off the chart.')
})

test('after on a market with enough candles: the Next line points to /lab-like on that market', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { markets: true, candles: () => candlesFixture(400) })
  mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const after = String((await $.tool.call({ tool: HISTORY_TOOL_NAME, mode: 'after', coin: 'gold', when: 'rsi < 30', mark: false } as never)).result ?? '')
  expect(after).toContain('Next: /lab-like gold 1h finds moments like now on its chart.')
  expect(after).not.toContain('xyz:')
})

test('round 2: second look with markets down never swaps in another coin; a swarm head of several words needs no colon; a line break keeps S&P 500', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { isXyzDown: true })
  mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const down = String((await $.tool.call({ tool: LOOK_TOOL_NAME, idea: 'long S&P 500 here, BTC is lagging' } as never)).result ?? '')
  expect(down).toContain("S&P 500 can't be checked")
  const slot = String((await $.tool.call({ tool: LOOK_TOOL_NAME, idea: 'long gold, ETH weak' } as never)).result ?? '')
  expect(slot).toContain("gold can't be checked")
  expect(slot).not.toContain('(ETH, long)')
})

test('round 2: /lab-swarm s&p 500 4h without a colon is the S&P 500; a two-line idea still reads the S&P 500', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { markets: true, mainExtra: [{ name: 'S', markPx: '0.5', prevDayPx: '0.5' }] })
  mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const head = (await $.command.run(typed('lab-swarm', 's&p 500 4h rsi < 30 hold 10; ema 20 crosses above ema 50 hold 24; rsi > 70 hold 6 short'))).text ?? ''
  expect(head).toContain('Swarm: S&P 500 4h has only 57 closed candles')
  const b = String((await $.tool.call({ tool: LOOK_TOOL_NAME, idea: 'long S&P 500 here\nit bounced off 6800' } as never)).result ?? '')
  expect(b).toMatch(/S&P 500 7,3\d\d/)
  expect(b).not.toContain('(S, long)')
})

test('round 2: with the markets read down a market is said as waiting everywhere; nothing changes and nothing is saved under a wrong name', { timeoutMs: 20000 }, async ($, on) => {
  const w = engine(on, { isXyzDown: true })
  mock.clock(on, { now: NOW })
  const { store } = world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  expect((await $.command.run(typed('lab-chart', 'BTC 4h'))).text).toContain('BTC 4h chart open')
  expect((await $.command.run(typed('lab-chart', 's&p 500'))).text).toBe("The markets read could not be had just now, so S&P 500 can't be opened. Try again in a minute.\nNext: /lab-chart sp500 4h")
  expect((await $.command.run(typed('lab-chart', 'compare gold'))).text).toBe("The markets read could not be had just now, so Gold can't be compared. Try again in a minute.\nNext: /lab-chart compare gold")
  expect((await $.command.run(typed('lab-alert', 'gold above 4000'))).text).toContain("The markets read could not be had just now, so the Gold alert can't be set. Try again in a minute.\nNext: /lab-alert gold above 4000")
  expect((await $.command.run(typed('lab-alert', 'gold rsi < 30'))).text).toContain("The markets read could not be had just now, so the Gold alert can't be set. Try again in a minute.\nNext: /lab-alert gold rsi < 30")
  expect((await $.command.run(typed('lab-alert', 'gold > 4000 and rsi < 30'))).text).toContain('so the Gold alert can\'t be set.')
  expect(store.get('alerts') ?? []).toEqual([])
  const tool = String((await $.tool.call({ tool: CHART_TOOL_NAME, coin: 'Gold', add: ['ema 50'], alerts: [{ price: 4000 }] } as never)).result ?? '')
  expect(tool).toBe('The markets read could not be had just now, so Gold was not opened, and nothing on the chart was changed. Try again in a minute.\nNext: ask Claude "try that again"')
  expect(w.opens).toHaveLength(1)
  expect(store.get('alerts') ?? []).toEqual([])
  const toolAlert = String((await $.tool.call({ tool: CHART_TOOL_NAME, alerts: [{ coin: 'gold', price: 4000 }] } as never)).result ?? '')
  expect(toolAlert).toContain('The markets read could not be had just now, so the Gold alert was not set.')
  expect(toolAlert).not.toContain('No Hyperliquid perp named')
  const like = String((await $.tool.call({ tool: HISTORY_TOOL_NAME, mode: 'like', coin: 'gold', mark: false } as never)).result ?? '')
  expect(like).toContain("The markets read could not be had just now, so Gold can't be read. Try again in a minute.\nNext: ask Claude \"try that again\"")
  expect((await $.command.run(typed('lab-watch', 'gold'))).text).toBe("The markets read could not be had just now, so Gold can't be added; the watchlist stays as it was. Try again in a minute.\nNext: /lab-watch gold")
  expect(store.get('watch')).toBeUndefined()
  const mixed = (await $.command.run(typed('lab-watch', 'BTC, gold, s&p 500'))).text ?? ''
  expect(mixed).toContain('Watchlist above the prompt: BTC (refreshes')
  expect(mixed).toContain('The markets read could not be had just now, so Gold and S&P 500 were not added; try again in a minute.')
  expect(mixed).not.toContain('Not on Hyperliquid perps')
  expect(store.get('watch')).toEqual(['BTC'])
  const band = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect(await band.find({ type: 'Button', key: 'coin-BTC' })).toBeDefined()
  await band.unmount()
})

test('round 2: with the markets read down a saved market alert is removed by its name, and a saved watchlist keeps its market', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { isXyzDown: true })
  mock.clock(on, { now: NOW })
  const { store } = world(on, { alerts: [{ coin: 'xyz:GOLD', dir: 'above', price: 5000, note: '', at: NOW - 3_600_000 }], watch: ['BTC', 'xyz:GOLD'] })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const shown = (await $.command.run(typed('lab-watch', ''))).text ?? ''
  expect(shown).not.toContain('Not on Hyperliquid perps')
  expect(store.get('watch')).toEqual(['BTC', 'xyz:GOLD'])
  const off = (await $.command.run(typed('lab-alert', 'remove gold'))).text ?? ''
  expect(off).toContain('Removed 1 alert on Gold')
  expect(store.get('alerts')).toEqual([])
  const band = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect(await band.find({ type: 'Button', key: 'coin-BTC' })).toBeDefined()
  await band.unmount()
})

test('round 2: a markets answer that cannot be read keeps the last good read until it is a minute old', { timeoutMs: 20000 }, async ($, on) => {
  let body: string | undefined
  const w = engine(on, { markets: true, xyzBody: () => body })
  const clock = mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  expect((await $.command.run(typed('lab-chart', 'gold'))).text).toContain('Gold 1h chart open')
  const reads = xyzReads(w.requests)
  body = '{"error":"busy"}'
  await clock.advance(30_000)
  expect((await $.command.run(typed('lab-chart', 'gold 4h'))).text).toContain('Gold 4h chart open')
  expect(xyzReads(w.requests)).toBeGreaterThan(reads)
  await clock.advance(31_000)
  // Once the read is too old, a market that is not open waits; the one already open stays open (round 3 #14).
  expect((await $.command.run(typed('lab-chart', 'nvda 1d'))).text).toBe("The markets read could not be had just now, so NVDA can't be opened. Try again in a minute.\nNext: /lab-chart nvda 1d")
  expect((await $.command.run(typed('lab-chart', 'gold 1d'))).text).toContain('Gold 1d chart open')
  body = undefined
  await clock.advance(30_000)
  expect((await $.command.run(typed('lab-chart', 'gold 1d'))).text).toContain('Gold 1d chart open')
})

test('Gold and the S&P 500 get the DaviddTech+ range of their fund (GLD, SPY), placed at the live price and named', { timeoutMs: 20000 }, async ($, on) => {
  // A fund's close near the market's price (3,500 against Gold at about 3,800) must not move the range.
  const GLD = { content: [{ type: 'text' as const, text: '# GLD brief' }], isError: false, structuredContent: { ...BRIEF_FIXTURE, instrument: { symbol: 'GLD' }, data: { ...BRIEF_FIXTURE.data, reference_price: 3500 } } }
  const goldRows = () => candlesFixture(60).map(r => ({ ...r, s: 'xyz:GOLD', o: String(Number(r.o) / 25), c: String(Number(r.c) / 25), h: String(Number(r.h) / 25), l: String(Number(r.l) / 25) }))
  const w = engine(on, { markets: true, tools: ['Bash', DAVIDDTECH], mcp: server => (server === 'claude_ai_DaviddTech_' ? GLD : null), candles: coin => (coin === 'xyz:GOLD' ? goldRows() : candlesFixture(60)) })
  mock.clock(on, { now: NOW })
  const { files } = world(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-chart', 'gold'))
  expect(w.mcpCalls.map(c => c.args)).toEqual([{ symbol: 'GLD', horizon: 5, price_now: 3801.1 }])
  const term = await $.ui.mount({ ...PANE, surface: 'terminal' })
  const cap = (await term.find({ type: 'Text', text: /^80% range/ }))?.text ?? ''
  const lo = Number((/^80% range ([\d,.]+)/.exec(cap)?.[1] ?? '0').replace(/,/g, ''))
  expect(lo).toBeGreaterThan(3550)
  expect(lo).toBeLessThan(3801.1)
  expect((await term.find({ type: 'Text', text: /^Darker shade/ }))?.text).toContain('from the latest price')
  // The fund comes first, so a narrow terminal pane cuts the data words at the end, never GLD.
  expect(await term.find({ type: 'Text', text: /^READ-ONLY · range from GLD · / })).toBeDefined()
  await term.unmount()
  // The saved chart and the card to post name the fund on the band.
  await $.command.run(typed('lab-chart', 'save'))
  const pics = [...files.entries()].filter(([k]) => k.endsWith('.svg'))
  expect(pics.length).toBe(2)
  for (const [, svg] of pics) expect(svg).toContain('from GLD')
  const desk = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await desk.find({ type: 'Text', text: /The DaviddTech\+ range is read from GLD, a gold fund\./ })).toBeDefined()
  await desk.unmount()
  const said = String((await $.tool.call({ tool: READ_TOOL_NAME } as never)).result ?? '')
  expect(said).toContain("read from GLD, a gold fund, as its % moves placed at Gold's price")
  expect(said).not.toContain('xyz:')
  await $.command.run(typed('lab-chart', 's&p 500'))
  expect(w.mcpCalls.map(c => (c.args as { symbol: string }).symbol)).toEqual(['GLD', 'SPY'])
})
