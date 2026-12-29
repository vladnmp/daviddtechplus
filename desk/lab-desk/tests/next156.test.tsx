// Every Next line runs as typed (1.5.6, stream N, half 1): the chart command and tool, indicators, marks, plans, alerts,
// scans, after and like, test, fee, swarm and workshop, each asked in every state the desk can be in.

import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

import type { On } from 'claude-code'

import { COMMANDS } from '../hooks/help'
import { CHART_TOOL, HISTORY_TOOL, READ_TOOL, SWARM_TOOL, TEST_TOOL, WORKSHOP_TOOL, workshopNext } from '../hooks/register'
import type { Run } from '../hooks/workshop'
import { NOW, candlesFixture, engine, typed } from './fixtures'
import type { World, WorldOptions } from './fixtures'
import { START, memStore, said } from './fixtures-r2'
import { nextSuggestion } from '../hooks/tour'
import { nextOf, nextProblem } from './fixtures-next'

type Form = { at: string; ask: string | Record<string, unknown> }

/** A form for every row of help.ts in this half; `...` rows go on the end of a test. */
const EXTRA: Record<string, string[]> = {
  'lab-chart': ['', 'gold 1h', 'nosuchcoin', 'compare', 'compare nosuchcoin', 'compare gold', 'practice off', 'context off', 'context', 'practice soon', 'next', 'reset everything now', 'BTC 1m'],
  'lab-ind': ['', 'nosuch 5', 'remove nosuch', 'load nosuch', 'forget swing', 'layouts', 'export python', 'macd, adx, atr'],
  'lab-mark': ['', 'plan 47120', 'plan 47120 stop 45235 take 40000', '58000 60000 demand', 'remove 1', 'nonsense words'],
  'lab-alert': ['', 'above', 'gold above 4500', 'gold 4500', 'nosuch above 5', 'BTC above 105000 or gold above 4500', 'above 5 or below 3', 'rsi < 30 and', 'remove 9', 'remove all'],
  'lab-scan': ['', 'nonsense', 'rsi <'],
  'lab-after': ['', 'nonsense', 'oi change 24 > 10', 'gold funding > 20', 'nosuch rsi < 30', 'close > highest 20', 'dow jones rsi < 30'],
  'lab-like': ['nosuch', 'gold'],
  'lab-test': ['', 'nonsense', 'close > open hold 1', 'close < open hold 1', 'BTC close > open hold 1 on 4h', 'rsi < 30', 'rsi < 30 hold 6 fee 2', 'close > ta.highest(high, 20) hold 5', 'rsi < 30 hold 6 across gold sp500', 'rsi < 30 hold 6 across nosuch dow', 'gold rsi < 30 hold 6 deep', 'oi change 24 > 10 hold 5', 'gold oi change 24 > 10 hold 5', 'rsi < 30 hold 6 across BTC ETH SOL deep', 'rsi < 30 hold 6 across BTC'],
  'lab-swarm': ['', 'SOL 4h', 'BTC 1h: close > open hold 1; close > open hold 2', 'BTC 1h: close < open hold 1; close < open hold 2', 'BTC 1h: close > ema 200 hold 10; close > ema 300 hold 10', 'SOL 4h: rsi < 30 hold 6', 'SOL 4h: rsi < 30 hold 6, rsi < 25 hold 12', 'SOL 4h: rsi < 30 hold 6; rsi < 25 hold 12; rsi < 30 hold 5 on 1h', 'BTC 1h: rsi < 30 hold 6 fee 3; rsi < 25 hold 12 fee 3', 'gold 1h: oi change 24 > 10 hold 5; oi change 24 > 5 hold 5', 'gold 1h deep: rsi < 30 hold 6; rsi < 25 hold 12'],
  'lab-workshop': ['', 'check again in a week', 'check again in a minute', 'forget nosuch'],
  'lab-fee': ['2', 'gold 0.06', 'gold', 'net reset', 'nosuch 0.05', 'gold reset', 'nonsense here'],
}
const HALF = Object.keys(EXTRA)
/** The help rows as typed: a placeholder and "https://…" are not. */
function forms(name: string): Form[] {
  const rows = COMMANDS.find(c => c.name === name)?.words.map(([w]) => w) ?? []
  const args = rows.map(w => (name === 'lab-test' && w.startsWith('...') ? `rsi < 30 hold 10${w.slice(3)}` : w.replace('<name>', 'dip').replace('rule; rule', 'rsi < 30 hold 6; rsi < 25 hold 12')))
  return [...new Set([...args, ...(EXTRA[name] ?? [])])].map(a => ({ at: `/${name} ${a}`, ask: a }))
}

const PLAN = { kind: 'plan', price: 95000, stop: 93000, take: 99000 }
const RULES = 'rsi < 30 hold 6; rsi < 25 hold 12'
/** The chart tool's fields and the other tools' of this half; a schema key with no case fails below. */
const TOOLS: Record<string, Record<string, unknown>[]> = {
  chart: [
    { coin: 'ETH', interval: '4h' }, { coin: 'nosuch' }, { coin: 'Gold', add: ['rsi'] }, { add: ['ema 50', 'nosuch 3'] }, { remove: ['ema 50'] }, { remove: ['nosuch'] }, { clear: true }, { undo: true },
    { marks: [PLAN, { price: 90000, label: 'support' }] }, { marks: [{ kind: 'plan', price: 95000 }] }, { clear_marks: true },
    { alerts: [{ price: 120000 }, { coin: 'Gold', price: 9000 }, { when: 'rsi < 30' }] }, { alerts: [{ coin: 'nosuch', price: 5 }, { when: 'nonsense' }], marks: [PLAN] }, { remove_alerts: ['9'] }, { clear_alerts: true },
    { save_layout: 'swing' }, { layout: 'list' }, { layout: 'nosuch' }, { forget_layout: 'swing' }, { compare: 'ETH' }, { compare: 'Gold' }, { compare: 'off' },
    { layers: [{ name: 'mine', values: [1, 2, 3] }] }, { remove_layers: ['mine'] }, { clear_layers: true }, { save: true }, { view: 'earlier' }, { view: 'now' }, { trade: 'newest' }, { trade: '99' },
    { readout: 3 }, { show_range: true }, { refresh: true }, { fees: 'show' }, { fees: '2' }, { fees: 'gold 0.05' }, { settings: { context: 'on', palette: 'classic' } }, { reset: 'ask' },
    { replay: '20' }, { guess: 'higher' }, { replay: 'next 2' }, { trade: 'newest' }, { show_range: true }, { replay: 'off' }, { close: true }, { save: true },
  ],
  chart_history: [
    { mode: 'after', when: 'rsi < 40', ahead: 5 }, { mode: 'after', when: 'nonsense' }, { mode: 'after', coin: 'Gold', when: 'rsi < 30', deep: true, mark: false }, { mode: 'after', coin: 'Dow Jones', when: 'rsi < 30' },
    { mode: 'after', when: 'rsi < 30', file: 'exports/none.csv' }, { mode: 'after', when: 'rsi < 30', file: 'exports/none.xlsx' }, { mode: 'after', when: 'rsi < 40', file: 'exports/spy.csv', coin: 'SPY' }, { mode: 'after', when: 'close > ema 300', file: 'exports/spy.csv', coin: 'SPY' }, { mode: 'after', when: 'rsi < 40', file: 'exports/short.csv', coin: 'SPY' }, { mode: 'after', when: 'close > ta.highest(high, 20)', file: 'exports/spy.csv', coin: 'SPY' }, { mode: 'like', window: 20, interval: '1h' }, { mode: 'like', coin: 'Gold' },
  ],
  chart_test: [
    { enter: 'rsi < 40', exit: 'rsi > 55', side: 'long', stop: 4, take: 8 }, { enter: 'rsi < 40', hold: 5, fee: 3 }, { enter: 'nonsense' }, { enter: 'rsi < 30', hold: 6, coins: ['BTC', 'ETH'], interval: '1h' },
    { enter: 'rsi < 30', hold: 6, coin: 'Gold', deep: true }, { enter: 'rsi < 30', hold: 6, coin: 'Gold', mark: false }, { enter: 'rsi < 30', hold: 6, file: 'exports/none.csv', coin: 'SPY' }, { enter: 'rsi < 30', hold: 6, fill: 'live', size: 1000 },
    { enter: 'rsi < 30', hold: 6, file: 'exports/none.csv', coins: ['A', 'B'] }, { enter: 'close > ta.highest(high, 20)', hold: 5 }, { enter: 'rsi < 30', hold: 6, coins: ['nosuch', 'dow'] },
    ...['rsi < 30', 'close > open', 'close < open', 'funding < 0'].map(enter => ({ enter, hold: 1, file: 'exports/spy.csv', coin: 'SPY', mark: false })), { enter: 'rsi < 30', hold: 6, file: 'exports/short.csv', coin: 'SPY' }, { enter: 'rsi < 30', hold: 6, file: 'exports/spy.csv' }, { enter: 'rsi < 30', hold: 6, file: 'exports/spy.csv', coin: 'SPY', interval: '1d' }, { enter: 'rsi < 30', hold: 6, file: 'exports/odd.csv', coin: 'SPY' }, { enter: 'rsi < 30', hold: 6, coin: 'SPY (file)' },
  ],
  chart_swarm: [{ rules: RULES, interval: '1h', coin: 'BTC' }, { rules: 'nonsense; more' }, { rules: RULES, fee: 3 }, { rules: RULES, coin: 'Gold', deep: true, mark: false }, { rules: RULES, file: 'exports/none.csv' }, ...['close > open hold 1; close > open hold 2', 'close < open hold 1; close < open hold 2', 'close > ema 200 hold 10; close > ema 300 hold 10', 'rsi < 2 hold 5; rsi < 3 hold 5', 'funding < 0 hold 5; oi change 24 > 5 hold 5'].map(rules => ({ rules, file: 'exports/spy.csv', coin: 'SPY' })), { rules: RULES, file: 'exports/short.csv', coin: 'SPY' }],
  chart_workshop: [
    { action: 'card', name: 'dip', rule: 'rsi < 35 hold 10', idea: 'my dip', source: 'my own', left_out: '', coin: 'BTC', interval: '1h', deep: false }, { action: 'run', name: 'dip' }, { action: 'check' }, { action: 'forget', name: 'dip' },
    { action: 'run', name: 'nosuch' }, { action: 'card', name: 'x', rule: 'nonsense' }, { action: 'card', name: 'x', rule: 'rsi < 30 hold 5 fee 3' }, { action: 'card', name: 'x', rule: 'close > ta.highest(high, 20) hold 5' }, { action: 'card', name: 'x', rule: 'oi change 24 > 5 hold 5', coin: 'Gold' },
  ],
}
/** Fields of the chart tool that are the other half's (the tour, the watchlist, the rules). */
const OTHER_HALF = ['tour', 'watchlist', 'rules']

test('the forms cover every help row of this half and every field of its tools', () => {
  for (const n of HALF) for (const [w] of COMMANDS.find(c => c.name === n)?.words ?? []) expect(forms(n).length > 0 && (w === undefined ? '' : 'has a form')).toBe('has a form')
  const others = COMMANDS.map(c => c.name).filter(n => !HALF.includes(n))
  expect(others).toEqual(['lab', 'lab-watch', 'lab-tv', 'lab-trades', 'lab-second-look', 'lab-rules'])
  for (const [name, tool] of Object.entries({ chart: CHART_TOOL, chart_history: HISTORY_TOOL, chart_test: TEST_TOOL, chart_swarm: SWARM_TOOL, chart_workshop: WORKSHOP_TOOL })) {
    const used = new Set((TOOLS[name] ?? []).flatMap(x => Object.keys(x)))
    expect([name, ...Object.keys(tool.inputSchema.properties).filter(k => !used.has(k))]).toEqual([name, ...(name === 'chart' ? Object.keys(tool.inputSchema.properties).filter(k => OTHER_HALF.includes(k)) : [])])
  }
  expect(Object.keys(READ_TOOL.inputSchema.properties)).toContain('scan')
})

test('the rule itself: old lines fail it, new ones hold', () => {
  const bad = [
    'Alert. Next: ask again in a minute.',
    'Alert.\nNext: in a minute, /lab-chart BTC 1h',
    'A.\nNext: /lab-chart BTC 1h, then /lab-chart save.',
    'A.\nNext: /lab-alert BTC 65000 tells you when price gets there.',
    'A.\nNext: /lab-workshop forget <name>',
    'A.\nNext: /lab-chart BTC 1h\nmore words',
    'A.\nNext: /lab-chart BTC 1h\nNext: /lab-ind list',
    'A.\nNext: /lab-nosuch',
    'A.\nNext: /lab-mark undo brings them back.',
    'A.\nNext: /lab-chart ETH 15m opens another coin or timeframe.',
  ]
  for (const b of bad) expect([b, nextProblem(b) === '']).toEqual([b, false])
  for (const g of ['No step.', 'A.\nNext: /lab-mark undo', 'A.\nNext: ask Claude "try that again"\nMarket data: Hyperliquid (public)', 'A.\nNext: /lab-test ta.roc(close, 1) > 0.5 hold 1 on 1h']) expect([g, nextProblem(g)]).toEqual([g, ''])
})

test('Tab takes an alert of two prices whole; "or" ends a command only before another one', () => {
  expect(nextSuggestion('So neither is set.\nNext: /lab-alert BTC above 105000 or gold above 4500')).toBe('/lab-alert BTC above 105000 or gold above 4500')
  expect(nextSuggestion('Next: /lab-chart SOL 1h or /lab-watch BTC')).toBe('/lab-chart SOL 1h')
})

/** The notes of the alerts and the labels of the marks: where a tail of words would land. */
const kept = (store: Map<string, unknown>): string[] => {
  const out: string[] = []
  const walk = (x: unknown, key = ''): void => {
    if (typeof x === 'string') {
      if (key === 'note' || key === 'label') out.push(x)
    } else if (Array.isArray(x)) x.forEach(y => walk(y, key))
    else if (x !== null && typeof x === 'object') for (const [k, v] of Object.entries(x)) walk(v, k)
  }
  for (const [k, v] of store) if (/alert|mark/i.test(k) && !/said/i.test(k)) walk(v)
  return out
}

/** Candle files the tools of this half read: enough candles, too few, and one that is no candle file. */
const CSV = (n: number) => ['time,open,high,low,close,volume', ...candlesFixture(n).map(k => [Number(k.t) / 1000, k.o, k.h, k.l, k.c, k.v].join(','))].join('\n')
const EXPORTS: Record<string, string> = { 'spy.csv': CSV(420), 'short.csv': CSV(30), 'odd.csv': 'a,b\n1,2' }
const exported = (path: string): string | undefined => EXPORTS[/exports[\\/]([a-z]+\.csv)$/.exec(path)?.[1] ?? '']

/** Files in memory, so nothing of a test lands on the disk; what is not there is not there. */
function files(on: On): void {
  const m = new Map<string, string>()
  const path = (p: string) => p.replaceAll('\\', '/')
  on('process.hookEnv', () => ({ value: { CLAUDE_PLUGIN_DATA: '/data/lab-desk' } }))
  on('fs.write', (_, e) => (m.set(path(e.path), e.text), { value: undefined }))
  on('fs.stat', (_, e, next) => (exported(e.path) === undefined ? next(e) : { value: { kind: 'file' as const, isLink: false, size: exported(e.path)?.length ?? 0, mtimeMs: NOW } }))
  on('fs.exists', (_, e) => ({ value: m.has(path(e.path)) }))
  on('fs.read', (_, e, next) => {
    const got = m.get(path(e.path)) ?? exported(e.path)
    if (got !== undefined) return { value: got }
    if (/^\/data\/|exports|lab-charts|workshop/.test(path(e.path))) throw new Error(`read ${e.path} failed: ENOENT`)
    return next(e)
  })
}

type Desk = { w: World; store: Map<string, unknown>; say: (f: Form) => Promise<string> }
async function desk($: Engine, on: On, world: WorldOptions): Promise<Desk> {
  const w = engine(on, { markets: true, ...world })
  const clock = mock.clock(on, { now: NOW })
  const store = memStore(on, { tourStep: 0 })
  said(on)
  files(on)
  await $.session.start(START)
  return {
    w,
    store,
    say: async f => {
      let isDone = false
      const got = (typeof f.ask === 'string' ? $.command.run(typed(f.at.slice(1).split(' ')[0] ?? '', f.ask)).then(r => r.text ?? '') : $.tool.call({ tool: `mcp__lab-desk__${f.at}`, ...f.ask } as never).then(r => String(r.result ?? ''))).finally(() => (isDone = true))
      for (let k = 0; k < 600 && !isDone; k++) await clock.advance(50)
      return got
    },
  }
}

/** A reply to words the desk did not know. */
const LOST = /not understood|unknown word|did not read|No Hyperliquid perp named|can't read "/i

/** Asks every form, keeps what breaks the rule, then runs each command the Next lines named (once each). */
async function sweep(d: Desk, list: Form[], before?: () => Promise<void>): Promise<{ bad: string[]; seen: number }> {
  const bad: string[] = []
  const next = new Map<string, string>()
  const label = (f: Form) => (typeof f.ask === 'string' ? f.at : `${f.at} ${JSON.stringify(f.ask)}`)
  let seen = 0
  for (const f of list) {
    await before?.()
    const text = await d.say(f)
    const why = nextProblem(text)
    if (why !== '') bad.push(`${label(f)}: ${why}`)
    const n = nextOf(text)
    if (n) seen++
    if (n?.command) next.set(n.command, label(f))
  }
  for (const [cmd, from] of next) {
    // The other half's commands (the watchlist, the trades, a second look, the rules) have their own closure test.
    if (!HALF.includes(/^\/([a-z-]+)/.exec(cmd)?.[1] ?? '')) continue
    const tails = kept(d.store).length
    const text = await d.say({ at: cmd, ask: cmd.replace(/^\/[a-z-]+ ?/, '') })
    const why = nextProblem(text)
    if (why !== '') bad.push(`${cmd} (from ${from}): ${why}`)
    if (LOST.test(text)) bad.push(`${cmd} (from ${from}) was not known: ${text.slice(0, 160)}`)
    // Words after a command must not land in an alert's note or a mark's label.
    for (const note of kept(d.store).slice(tails)) if (/\b(tells?|opens?|shows?|brings?|them|then|again|minute)\b/i.test(note)) bad.push(`${cmd} (from ${from}) left the words "${note}"`)
  }
  return { bad, seen }
}

const typedForms = HALF.flatMap(forms)
const toolForms = Object.entries(TOOLS).flatMap(([at, asks]) => asks.map(ask => ({ at, ask })))
const long = () => candlesFixture(1300)

test('the chart open: every command form ends in at most one Next line that runs as typed', { timeoutMs: 280_000 }, async ($, on) => {
  const d = await desk($, on, { candles: long })
  await d.say({ at: '/lab-chart', ask: 'BTC 1h' })
  const { bad, seen } = await sweep(d, typedForms)
  expect(bad).toEqual([])
  expect(seen).toBeGreaterThan(60)
})

test('the chart open: every tool field ends in at most one Next line that runs as typed', { timeoutMs: 280_000 }, async ($, on) => {
  const d = await desk($, on, { candles: long })
  await d.say({ at: '/lab-chart', ask: 'BTC 1h' })
  const { bad, seen } = await sweep(d, toolForms)
  expect(bad).toEqual([])
  expect(seen).toBeGreaterThan(20)
})

test('no chart open and too few candles: the same', { timeoutMs: 280_000 }, async ($, on) => {
  const d = await desk($, on, {})
  const { bad } = await sweep(d, [...typedForms, ...toolForms], async () => {
    await d.say({ at: '/lab-chart', ask: 'close' })
  })
  expect(bad).toEqual([])
})

test('Hyperliquid down from the start: the same', { timeoutMs: 280_000 }, async ($, on) => {
  const d = await desk($, on, { isFetchDown: true })
  const { bad, seen } = await sweep(d, [...typedForms, ...toolForms])
  expect(bad).toEqual([])
  expect(seen).toBeGreaterThan(20)
})

test('the markets read down: the same', { timeoutMs: 280_000 }, async ($, on) => {
  const d = await desk($, on, { isXyzDown: true })
  await d.say({ at: '/lab-chart', ask: 'BTC 1h' })
  const { bad } = await sweep(d, [...typedForms, ...toolForms])
  expect(bad).toEqual([])
})

test('Practice (Replay) on: the same', { timeoutMs: 280_000 }, async ($, on) => {
  const d = await desk($, on, { candles: long })
  const { bad } = await sweep(d, [...typedForms, ...toolForms].filter(f => !/close/.test(JSON.stringify(f.ask))), async () => {
    await d.say({ at: '/lab-chart', ask: 'BTC 1h' })
    await d.say({ at: '/lab-chart', ask: 'practice 20' })
  })
  expect(bad).toEqual([])
})

test('a Workshop run: the card keeps its own words as "After this", then one line that runs, by the verdict', () => {
  const other = (held: boolean) => ({ coin: 'ETH', r: null, isHeld: held }) as never
  const cases: [string, Record<string, unknown>, boolean, string][] = [
    ['passed', {}, false, '/lab-workshop check'],
    ['home-only', { others: [] }, false, 'ask Claude "go again through the Workshop"'],
    ['home-only', { others: [other(false)], unread: true }, false, 'ask Claude "go again through the Workshop"'],
    ['home-only', { others: [other(false)] }, false, 'ask Claude "a different idea through the Workshop"'],
    ['unseen-no', {}, false, 'ask Claude "a different idea through the Workshop"'],
    ['seen-no', {}, true, 'ask Claude "a different idea through the Workshop"'],
    ['few', {}, true, 'ask Claude "the same idea through the Workshop on years of Binance history"'],
    ['few', {}, false, 'ask Claude "the same idea through the Workshop on a shorter timeframe"'],
    ['unseen-few', {}, true, 'ask Claude "the same idea through the Workshop on years of Binance history"'],
    ['unseen-few', {}, false, 'ask Claude "the same idea through the Workshop on a shorter timeframe"'],
    ['history', {}, true, 'ask Claude "the same idea through the Workshop on years of Binance history"'],
    ['history', {}, false, 'ask Claude "the same idea through the Workshop with shorter averages"'],
  ]
  for (const [kind, more, moreHistory, want] of cases) {
    const run = { name: 'dip', rule: 'rsi < 30 hold 10', coin: 'SOL', interval: '4h', side: 'long', venue: 'Hyperliquid', versions: 40, tries: 40, moreHistory, marker: null, notes: [], verdict: { kind, others: [], held: 0, best: null, ...more } } as unknown as Run
    const card = `Workshop: dip\nNext: the card's own words, or /lab-workshop check in a week.`
    const reply = workshopNext(card, run as never)
    expect([kind, reply]).toEqual([kind, `Workshop: dip\nAfter this: the card's own words, or /lab-workshop check in a week.\nNext: ${want}`])
    expect(nextProblem(reply)).toBe('')
  }
})
