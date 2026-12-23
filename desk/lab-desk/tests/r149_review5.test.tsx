// Review round 5 for 1.4.9: in bar replay an after question or a test cut too short says the replay line; "etc." is et
// cetera only in the across list; a deep across refused while the markets read is down waits a minute; "open a chart
// first" says one Next that works as typed; SPX given to a one-coin ask says it is a crypto coin; an unknown name's hint
// names markets too; an across's ask Next comes first, so the prompt box offers it. No network.
import { expect, mock, test } from 'claude-code/testing'

import type { On } from 'claude-code'
import type { Engine } from 'claude-code/testing'

import { CHART_TOOL_NAME, HISTORY_TOOL_NAME, LOOK_TOOL_NAME, SWARM_TOOL_NAME, TEST_TOOL_NAME, parseTestWords } from '../hooks/register'
import { nextSuggestion } from '../hooks/tour'
import { BAND, NOW, candlesFixture, engine, typed } from './fixtures'

/** $.store, readable by the test, and the tools as registered; `file` answers a read of a path it knows (a candle file). */
function world(on: On, file?: (path: string) => string | undefined): { store: Map<string, unknown>; regs: { name: string; inputSchema?: unknown }[] } {
  const store = new Map<string, unknown>()
  const files = new Map<string, string>()
  const regs: { name: string; inputSchema?: unknown }[] = []
  const key = (p: string) => p.replaceAll('\\', '/')
  on('store.get', (_, e) => ({ value: store.get(e.key) }))
  on('store.set', (_, e) => (store.set(e.key, e.value), { value: undefined }))
  on('store.delete', (_, e) => (store.delete(e.key), { value: undefined }))
  on('store.keys', () => ({ value: [...store.keys()] }))
  on('process.hookEnv', () => ({ value: { CLAUDE_PLUGIN_DATA: '/data/lab-desk' } }))
  on('fs.write', (_, e) => (files.set(key(e.path), e.text), { value: undefined }))
  on('fs.read', (_, e, next) => {
    const got = files.get(key(e.path)) ?? file?.(key(e.path))
    if (got !== undefined) return { value: got }
    if (key(e.path).startsWith('/data/')) throw new Error(`read ${e.path} failed: ENOENT`)
    return next(e)
  })
  on('ui.toast', () => ({ value: undefined }))
  on('tool.register', (_, e) => {
    regs.push(e as { name: string; inputSchema?: unknown })
    return { value: { tool: `mcp__lab-desk__${e.name}` } }
  })
  return { store, regs }
}

const settle = async ($: Engine) => {
  const b = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await b.unmount()
}

const call = async ($: Engine, tool: string, input: Record<string, unknown>) => String((await $.tool.call({ tool, ...input } as never)).result ?? '')
const run = async ($: Engine, command: string, args: string) => (await $.command.run(typed(command, args))).text ?? ''

/** The tries ledger's coins and intervals. */
const ledgerKeys = (store: Map<string, unknown>) => Object.keys((store.get('ledger') as Record<string, unknown> | undefined) ?? {})

/** Binance refuses this location, as it does for a US member. */
const refused = (url: string) => (url.includes('binance.com') ? { status: 451, text: JSON.stringify({ code: 0, msg: 'Service unavailable from a restricted location.' }) } : undefined)

/** Starts bar replay on the chart open now and gives the line a cut read elsewhere says. */
async function replayLine($: Engine, chart: string): Promise<string> {
  const started = await run($, 'lab-chart', 'replay')
  const at = /it is (\d{4}-\d\d-\d\d \d\d:\d\d) UTC:/.exec(started)?.[1] ?? 'none'
  expect(at).not.toBe('none')
  return `Practice (Replay) is on (${chart}), so this reads only up to ${at} UTC and pins nothing. With practice off, the same ask reads up to now.\nNext: /lab-chart practice off`
}

test('#1 in bar replay, an after question left with under 50 candles once cut says too few and the replay line, never "could not read"', { timeoutMs: 120_000 }, async ($, on) => {
  // kPEPE and Gold: 140 candles, so the 100 the replay hides leave about 40.
  engine(on, { markets: true, candles: c => candlesFixture(c === 'kPEPE' || c.endsWith('GOLD') ? 140 : 600) })
  mock.clock(on, { now: NOW })
  const { store } = world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await run($, 'lab-chart', 'ETH 4h')
  const line = await replayLine($, 'ETH 4h')
  const once = (t: string, name: string) => {
    expect(t).toMatch(new RegExp(`^History: ${name} 4h has only \\d+ closed candles so far, too few to ask \\(50 needed\\)\\.\\n`))
    expect(t).toContain(line)
    expect(t).not.toMatch(/Could not read/)
    expect(t.split('Next: ').length).toBe(2)
  }
  once(await call($, HISTORY_TOOL_NAME, { mode: 'after', coin: 'kPEPE', when: 'rsi < 40', interval: '4h' }), 'kPEPE')
  once(await run($, 'lab-after', 'kpepe rsi < 40 on 4h'), 'kPEPE')
  once(await call($, HISTORY_TOOL_NAME, { mode: 'after', coin: 'gold', when: 'rsi < 40', interval: '4h' }), 'Gold')
  expect(ledgerKeys(store)).toEqual([])
  // Back to live: the same ask reads up to now, and no replay line.
  await run($, 'lab-chart', 'replay off')
  const live = await call($, HISTORY_TOOL_NAME, { mode: 'after', coin: 'kPEPE', when: 'rsi < 40', interval: '4h' })
  expect(live).toMatch(/^History: kPEPE 4h, rsi < 40/)
  expect(live).not.toContain('Practice (Replay) is on')
  await settle($)
})

test('#2 "etc." is et cetera only in the across list; before it, it stays as typed', () => {
  // Outside the across list it stays as typed.
  expect(parseTestWords('rsi < 30 hold 5 on etc. 4h')).toEqual({ enter: 'rsi < 30 on etc.', hold: 5, interval: '4h' })
  expect(parseTestWords('rsi < 30 hold 5 etc. 4h')?.enter).toBe('rsi < 30 etc.')
  // In the across list, as round 4 made it.
  expect(parseTestWords('rsi < 30 hold 5 across btc, eth, etc. on 4h')).toEqual({ enter: 'rsi < 30', hold: 5, interval: '4h', coins: ['btc', 'eth'] })
  expect(parseTestWords('rsi < 30 hold 5 on etc. across btc, eth, etc.')).toEqual({ enter: 'rsi < 30 on etc.', hold: 5, coins: ['btc', 'eth'] })
})

test('#2 "on etc. 4h" tests ETC and counts the try there; "etc. 4h" never runs on the chart\'s coin', { timeoutMs: 120_000 }, async ($, on) => {
  engine(on, { mainExtra: [{ name: 'ETC', markPx: '20.5', prevDayPx: '20.1' }], candles: () => candlesFixture(600) })
  mock.clock(on, { now: NOW })
  const { store } = world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await run($, 'lab-chart', 'BTC 1h')
  expect(await run($, 'lab-test', 'rsi < 30 hold 5 on etc. 4h')).toMatch(/^Test: ETC 4h on Hyperliquid/)
  expect(ledgerKeys(store)).toEqual(['ETC 4h'])
  const bare = await run($, 'lab-test', 'rsi < 30 hold 5 etc. 4h')
  expect(bare).not.toMatch(/^Test: BTC/)
  expect(bare).toMatch(/is not part of a formula/)
  expect(ledgerKeys(store)).toEqual(['ETC 4h'])
  await settle($)
})

test('#3 in bar replay, a test "not run" for its averages says the replay line after "Nothing ran"', { timeoutMs: 120_000 }, async ($, on) => {
  // 600 candles: close > ema 90 needs 516, so live it runs; the 100 the replay hides leave 500.
  engine(on, { candles: () => candlesFixture(600) })
  mock.clock(on, { now: NOW })
  const { store } = world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await run($, 'lab-chart', 'ETH 1h')
  const line = await replayLine($, 'ETH 1h')
  const once = (t: string) => {
    expect(t).toMatch(/Not run: its averages take \d+ candles to settle, so this test needs at least \d+ candles and 500 were read\./)
    expect(t).toContain(`Nothing ran, so no try is counted.\n${line}`)
    expect(t.split('Next: ').length).toBe(2)
  }
  once(await call($, TEST_TOOL_NAME, { coin: 'SOL', enter: 'close > ema 90', hold: 5, interval: '1h' }))
  once(await run($, 'lab-test', 'sol close > ema 90 hold 5'))
  expect(ledgerKeys(store)).toEqual([])
  // Back to live it runs: no "not run", no replay line.
  await run($, 'lab-chart', 'replay off')
  const live = await call($, TEST_TOOL_NAME, { coin: 'SOL', enter: 'close > ema 90', hold: 5, interval: '1h', mark: false })
  expect(live).not.toMatch(/Not run|Practice \(Replay\) is on/)
  await settle($)
})

test('#4 a deep across refused by Binance while the markets read is down: the Next waits a minute', { timeoutMs: 60_000 }, async ($, on) => {
  const opts = { markets: true, isXyzDown: false, candles: () => candlesFixture(600), get: refused }
  engine(on, opts)
  const clock = mock.clock(on, { now: NOW })
  const { store } = world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await run($, 'lab-chart', 'BTC 1h')
  opts.isXyzDown = true
  await clock.advance(70_000)
  const t = await run($, 'lab-test', 'rsi < 40 hold 10 across hype gold deep')
  expect(t).toContain('does not serve this location')
  expect(t).toMatch(/^Without deep it runs on Hyperliquid's own candles, in a minute\.\nNext: \/lab-test rsi < 40 hold 10 across HYPE gold on 1h$/m)
  expect(t.match(/^Next:/gm)?.length).toBe(1)
  expect(nextSuggestion(t)).toBe('/lab-test rsi < 40 hold 10 across HYPE gold on 1h')
  expect(ledgerKeys(store)).toEqual([])
  // With the markets read back, the same refusal says it without the wait (as round 4 made it).
  opts.isXyzDown = false
  await clock.advance(70_000)
  expect(await run($, 'lab-test', 'rsi < 40 hold 10 across hype gold deep')).toMatch(/^Without deep it runs on Hyperliquid's own candles\.\nNext: \/lab-test rsi < 40 hold 10 across HYPE gold on 1h$/m)
  await settle($)
})

test('#5 with no chart, compare BTC opens ETH first, and the compare after it works', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { markets: true })
  mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const c = await run($, 'lab-chart', 'compare btc')
  expect(c).toBe('Open a chart first, then /lab-chart compare btc.\nNext: /lab-chart ETH 1h')
  expect(nextSuggestion(c)).toBe('/lab-chart ETH 1h')
  expect(await run($, 'lab-chart', 'compare $BTC.')).toBe('Open a chart first, then /lab-chart compare $BTC.\nNext: /lab-chart ETH 1h')
  // Any other name: BTC's chart, as round 4 made it.
  expect(await run($, 'lab-chart', 'compare sol')).toBe('Open a chart first, then /lab-chart compare sol.\nNext: /lab-chart BTC 1h')
  await run($, 'lab-chart', 'ETH 1h')
  expect(await run($, 'lab-chart', 'compare btc')).toMatch(/^BTC is on the ETH chart as a % line\./)
  await settle($)
})

test('#6 SPX given to the chart, test, history and swarm tools (and typed like and swarm) says once it is a crypto coin', { timeoutMs: 120_000 }, async ($, on) => {
  engine(on, { markets: true, mainExtra: [{ name: 'SPX', markPx: '1.2', prevDayPx: '1.1' }], candles: () => candlesFixture(600) })
  mock.clock(on, { now: NOW })
  const { regs } = world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const note = 'SPX here is a crypto coin; the S&P 500 is sp500.'
  const under = (t: string, head: RegExp) => {
    const [first = '', second = ''] = t.split('\n')
    expect(first).toMatch(head)
    expect(second).toBe(note)
    expect(t.split(note).length).toBe(2)
  }
  under(await call($, TEST_TOOL_NAME, { coin: 'SPX', enter: 'rsi < 35', hold: 12, interval: '1h', mark: false }), /^Test: SPX 1h on Hyperliquid/)
  under(await call($, HISTORY_TOOL_NAME, { mode: 'after', coin: 'spx', when: 'rsi < 30', interval: '1h', mark: false }), /^History: SPX 1h/)
  under(await call($, HISTORY_TOOL_NAME, { mode: 'like', coin: 'SPX', interval: '1h', mark: false }), /^Moments like now: SPX 1h/)
  under(await call($, SWARM_TOOL_NAME, { coin: 'SPX', interval: '1h', mark: false, rules: ['rsi < 30 hold 6', 'rsi > 70 hold 6 short'] }), /^Swarm: /)
  under(await run($, 'lab-like', 'spx 1h'), /^Moments like now: SPX 1h/)
  under(await run($, 'lab-swarm', 'spx 1h: rsi < 31 hold 6; rsi > 71 hold 6 short'), /^Swarm: /)
  const chart = await call($, CHART_TOOL_NAME, { coin: 'SPX' })
  expect(chart).toMatch(new RegExp(`^${note.replace(/[.&]/g, m => `\\${m}`)}\\nChart: SPX 1h, `))
  // An across says its own note, once; a typed test says its own, once.
  const across = await call($, TEST_TOOL_NAME, { coin: 'SPX', coins: ['gold', 'eth'], enter: 'rsi < 36', hold: 12, interval: '1h' })
  expect(across.split('SPX here is a crypto coin').length).toBe(2)
  expect((await run($, 'lab-test', 'spx rsi < 37 hold 12 on 1h')).split('SPX here is a crypto coin').length).toBe(2)
  // The S&P 500 itself, and other coins: no note.
  expect(await call($, TEST_TOOL_NAME, { coin: 'S&P 500', enter: 'rsi < 35', hold: 12, interval: '1h', mark: false })).not.toContain('SPX here')
  expect(await call($, TEST_TOOL_NAME, { coin: 'ETH', enter: 'rsi < 35', hold: 12, interval: '1h', mark: false })).not.toContain('SPX here')
  // The tools' coin fields say it too, so Claude asks for the S&P 500 by its name: once among the tools always in the
  // prompt (the chart's own coin), and in each tool that loads by name.
  const spx = 'SPX is a crypto coin, not the index: the S&P 500 is \\"S&P 500\\"'
  const front = ['chart', 'chart_read', 'chart_test', 'chart_history'].map(name => JSON.stringify(regs.find(r => r.name === name)?.inputSchema ?? {})).join('')
  expect(front.split(spx).length).toBe(2)
  for (const name of ['chart', 'chart_swarm']) expect(JSON.stringify(regs.find(r => r.name === name)?.inputSchema ?? {})).toContain(spx)
  await settle($)
})

test('#6 SPX as the test tool\'s lone across entry or named in its rule, and typed as a lone across, says the note once', { timeoutMs: 120_000 }, async ($, on) => {
  engine(on, { markets: true, mainExtra: [{ name: 'SPX', markPx: '1.2', prevDayPx: '1.1' }], candles: () => candlesFixture(600) })
  mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await run($, 'lab-chart', 'BTC 1h')
  const note = 'SPX here is a crypto coin; the S&P 500 is sp500.'
  const under = (t: string) => {
    const [first = '', second = ''] = t.split('\n')
    expect(first).toMatch(/^Test: SPX 1h on Hyperliquid/)
    expect(second).toBe(note)
    expect(t.split('SPX here is a crypto coin').length).toBe(2)
  }
  under(await call($, TEST_TOOL_NAME, { coins: ['SPX'], enter: 'rsi < 34', hold: 12, interval: '1h', mark: false }))
  under(await call($, TEST_TOOL_NAME, { enter: 'rsi < 33 hold 12 on spx 1h', mark: false }))
  under(await call($, TEST_TOOL_NAME, { enter: 'rsi < 32 hold 12 across spx', interval: '1h', mark: false }))
  // An empty coins list is none; the rule's own across wins over the coins field, as the test takes it.
  under(await call($, TEST_TOOL_NAME, { coins: [], enter: 'rsi < 35 hold 12 across spx', interval: '1h', mark: false }))
  under(await call($, TEST_TOOL_NAME, { coins: ['ETH'], enter: 'rsi < 36 hold 12 across spx', interval: '1h', mark: false }))
  const eth = await call($, TEST_TOOL_NAME, { coins: ['SPX'], enter: 'rsi < 37 hold 12 across eth', interval: '1h', mark: false })
  expect(eth).toMatch(/^Test: ETH 1h on Hyperliquid/)
  expect(eth).not.toContain('SPX here')
  under(await run($, 'lab-test', 'rsi < 31 hold 12 across spx'))
  // Another coin named in the rule: no note.
  expect(await call($, TEST_TOOL_NAME, { enter: 'rsi < 33 hold 12 on eth 1h', mark: false })).not.toContain('SPX here')
  await settle($)
})

test('#6 SPX with no S&P 500 listed: no note, as before', { timeoutMs: 60_000 }, async ($, on) => {
  engine(on, { mainExtra: [{ name: 'SPX', markPx: '1.2', prevDayPx: '1.1' }], candles: () => candlesFixture(600) })
  mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  expect(await call($, TEST_TOOL_NAME, { coin: 'SPX', enter: 'rsi < 33', hold: 12, interval: '4h', mark: false })).not.toContain('SPX here')
  expect(await call($, CHART_TOOL_NAME, { coin: 'SPX' })).not.toContain('SPX here')
  await settle($)
})

test('#6 a candle file named SPX is the member\'s own market: no SPX note on its test, history or swarm', { timeoutMs: 60_000 }, async ($, on) => {
  engine(on, { markets: true, mainExtra: [{ name: 'SPX', markPx: '1.2', prevDayPx: '1.1' }] })
  mock.clock(on, { now: NOW })
  const D = 86_400_000
  const rows = Array.from({ length: 400 }, (_, i) => {
    const c = 5000 + Math.sin(i / 3) * 80 + i
    return `${(Date.UTC(2026, 10, 13) - (399 - i) * D) / 1000},${c - 5},${c + 20},${c - 25},${c},1000`
  })
  world(on, p => (p.endsWith('lab-charts/SPX_1d.csv') ? ['time,open,high,low,close,volume', ...rows].join('\n') : undefined))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const file = 'lab-charts/SPX_1d.csv'
  const t = await call($, TEST_TOOL_NAME, { file, coin: 'SPX', enter: 'rsi < 35', hold: 5 })
  expect(t).toMatch(/^Test: SPX \(file\) 1d on your file SPX_1d\.csv/)
  expect(t).not.toContain('SPX here')
  const h = await call($, HISTORY_TOOL_NAME, { mode: 'after', file, coin: 'SPX', when: 'rsi < 40' })
  expect(h).toMatch(/^History: SPX \(file\) 1d/)
  expect(h).not.toContain('SPX here')
  const s = await call($, SWARM_TOOL_NAME, { file, coin: 'SPX', rules: ['rsi < 30 hold 6', 'rsi > 70 hold 6 short'] })
  expect(s).toMatch(/^Swarm: 2 rules on SPX \(file\) 1d/)
  expect(s).not.toContain('SPX here')
  await settle($)
})

test('#7 #8 a name no read knows: with markets listed the hint names markets too; with none, the crypto hint as before', { timeoutMs: 60_000 }, async ($, on) => {
  engine(on, { markets: true })
  mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const hint = 'Name a listed coin or market, e.g. BTC, Gold or S&P 500.\nNext: ask Claude "the same on BTC"'
  expect(await call($, TEST_TOOL_NAME, { coin: 'Dow Jones', enter: 'rsi < 35', hold: 12, interval: '1h' })).toBe(`No Hyperliquid perp named Dow Jones. ${hint}`)
  expect(await call($, TEST_TOOL_NAME, { coin: 'the S&P 500', enter: 'rsi < 35', hold: 12, interval: '1h' })).toBe(`No Hyperliquid perp named the S&P 500. ${hint}`)
  expect(await call($, HISTORY_TOOL_NAME, { mode: 'after', coin: 'Dow Jones', when: 'rsi < 30' })).toBe(`No Hyperliquid perp named Dow Jones. ${hint}`)
  expect(await call($, SWARM_TOOL_NAME, { coin: 'Dow Jones', rules: ['rsi < 30 hold 6', 'rsi > 70 hold 6 short'] })).toBe(`No Hyperliquid perp named Dow Jones. ${hint}`)
  expect(await call($, LOOK_TOOL_NAME, { idea: 'long here', coin: 'Dow Jones' })).toMatch(/^Second look: no Hyperliquid perp named Dow Jones\. Name a listed coin or market, e\.g\. BTC, Gold or S&P 500\.\nNext: ask Claude "the same second look on BTC"\n/)
  await settle($)
})

test('#8 with no markets listed, an unknown name\'s hint stays crypto only', { timeoutMs: 60_000 }, async ($, on) => {
  engine(on)
  mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  expect(await call($, TEST_TOOL_NAME, { coin: 'Dow Jones', enter: 'rsi < 35', hold: 12, interval: '1h' })).toBe('No Hyperliquid perp named Dow Jones. Name a listed coin, e.g. BTC, ETH or SOL.\nNext: ask Claude "the same on BTC"')
  expect(await call($, LOOK_TOOL_NAME, { idea: 'long here', coin: 'Dow Jones' })).toMatch(/^Second look: no Hyperliquid perp named Dow Jones\. Name a listed coin, e\.g\. BTC, ETH or SOL\.\nNext: ask Claude "the same second look on BTC"\n/)
  await settle($)
})

test('#9 with no chart, replay, save and export say "Open a chart first." and one Next with what was typed', { timeoutMs: 20000 }, async ($, on) => {
  engine(on)
  mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const r = await run($, 'lab-chart', 'replay')
  expect(r).toBe('Open a chart first, then /lab-chart practice.\nNext: /lab-chart BTC 1h')
  expect(nextSuggestion(r)).toBe('/lab-chart BTC 1h')
  expect(await run($, 'lab-chart', 'replay 50')).toBe('Open a chart first, then /lab-chart practice 50.\nNext: /lab-chart BTC 1h')
  expect(await run($, 'lab-chart', 'replay 2026-11-14 08:00')).toBe('Open a chart first, then /lab-chart practice 2026-11-14 08:00.\nNext: /lab-chart BTC 1h')
  // Words replay would not take are not said back.
  expect(await run($, 'lab-chart', 'replay soon')).toBe('Open a chart first, then /lab-chart practice.\nNext: /lab-chart BTC 1h')
  const s = await run($, 'lab-chart', 'save')
  expect(s).toBe('Open a chart first, then /lab-chart save.\nNext: /lab-chart BTC 1h')
  expect(nextSuggestion(s)).toBe('/lab-chart BTC 1h')
  expect(await run($, 'lab-ind', 'export pine')).toBe('Open a chart first, then /lab-ind export pine.\nNext: /lab-chart BTC 1h')
  expect(await run($, 'lab-ind', 'export python')).toBe('Open a chart first, then /lab-ind export python.\nNext: /lab-chart BTC 1h')
  expect(await run($, 'lab-ind', 'export')).toBe('Open a chart first, then /lab-ind export.\nNext: /lab-chart BTC 1h')
  await settle($)
})

test('#10 an across without the chart\'s coin: the Next starts with the ask, so the prompt box offers it', { timeoutMs: 120_000 }, async ($, on) => {
  engine(on, { markets: true, candles: () => candlesFixture(600) })
  mock.clock(on, { now: NOW })
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await run($, 'lab-chart', 'BTC 1h')
  const g = await run($, 'lab-test', 'rsi < 35 hold 12 across gold, sp500')
  expect(g).toMatch(/^Next: ask Claude "test rsi < 35 hold 12 on Gold 1h"$/m)
  expect(nextSuggestion(g)).toBe('test rsi < 35 hold 12 on Gold 1h')
  const c = await run($, 'lab-test', 'rsi < 35 hold 12 across eth sol')
  expect(c).toMatch(/^Next: ask Claude "test rsi < 35 hold 12 on ETH 1h"$/m)
  expect(nextSuggestion(c)).toBe('test rsi < 35 hold 12 on ETH 1h')
  // The chart's coin among them: the typed test, as before.
  expect(nextSuggestion(await run($, 'lab-test', 'rsi < 35 hold 12 across btc eth'))).toBe('/lab-test rsi < 35 hold 12 on 1h')
  await settle($)
})
