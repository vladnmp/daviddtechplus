// Every reply's Next line runs as typed (1.5.6, stream N, second half): trades, TradingView alerts, the second look, the
// forecast range, the watchlist, settings, rules, layouts, layers, save, practice, the tour, the welcome, help, reset and
// candle files. One Next at most, on its own line, the last one above the data line; what follows "Next: " is a command
// the prompt box offers whole (or one that takes something away, which it never offers), or ask Claude "...".

import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

import type { On } from 'claude-code'

import { COMMANDS } from '../hooks/help'
import { ALERTS_TOOL, ALERTS_TOOL_NAME, CHART_TOOL_NAME, LOOK_TOOL, LOOK_TOOL_NAME, READ_TOOL_NAME, TEST_TOOL_NAME, TRADES_TOOL, TRADES_TOOL_NAME } from '../hooks/register'
import { nextTip } from '../hooks/nextline'
import { nextSuggestion } from '../hooks/tour'
import { NOW, candlesFixture, engine, typed } from './fixtures'
import { UNKNOWN_LINK } from './fixtures-r1'
import { MIN, liveWorld, opened, rawState } from './fixtures-live'
import { HOOK, START, WALLET, banned, memStore, said } from './fixtures-r2'
import { OTHER, desk, posRow, stateOf } from './fixtures-y'

const H = 3_600_000
const LONG = { timeoutMs: 120_000 }

/** The words that take something away (UNDO_WORD in hooks/tour.ts). */
const UNDO = /(?:^|\s)(off|clear|remove|reset|stop|forget|none|undo)(?:\s|$)/i
/** What a reply says when it did not know the words it was given. */
const UNKNOWN = /^Usage: |No perp named|No Hyperliquid perp|not a wallet address|needs a comparison|^No layout called/

/** Checks a reply's Next line; the command it names (null: none, or an ask). */
function nextOf(reply: string, where: string): string | null {
  const fail = (why: string): never => {
    throw new Error(`${where}: ${why}\n${reply}`)
  }
  if (reply.trim() === '') fail('an empty reply')
  if (banned.test(reply)) fail('a word the desk never says')
  const lines = reply.split('\n')
  const at = lines.findIndex(l => /(?:^|\s)Next: /.test(l))
  if (at < 0) return null
  if (reply.split(/(?:^|\s)Next: /).length > 2) fail('more than one Next')
  const line = lines[at] as string
  if (!line.startsWith('Next: ')) fail('the Next is not a line of its own')
  if (lines.slice(at + 1).some(l => !/^(Market data: |Source: )/.test(l))) fail('the Next is not the last line above the data line')
  const rest = line.slice('Next: '.length)
  if (/^ask Claude "[^"]+"$/.test(rest)) {
    if (nextSuggestion(reply) !== rest.slice('ask Claude "'.length, -1)) fail('the prompt box offers other words')
    return null
  }
  if (!/^\/lab(-[a-z-]+)?( |$)/.test(rest)) fail('neither a command nor an ask')
  if (!COMMANDS.some(c => rest.split(' ')[0] === `/${c.name}`)) fail('no such command')
  // Tab offers the line whole, or nothing: a line that takes something away, or one with brackets the prompt box can't hold.
  const tip = nextTip(reply)
  if (tip === null) {
    if (!UNDO.test(rest) && !/[()"]|:(?:\s|$)/.test(rest)) fail('the prompt box offers nothing')
    return rest
  }
  if (rest !== tip) fail(`the prompt box offers "${tip}"`)
  return tip
}

type Hand = { run: (name: string, args: string) => Promise<string>; tool: (name: string, input: Record<string, unknown>) => Promise<string>; back: () => Promise<void>; nexts: Set<string> }

/** Typed commands and tool calls, each reply checked as it comes; `back` runs every command a Next line named. */
function hand($: Engine): Hand {
  const nexts = new Set<string>()
  const keep = (reply: string, where: string) => {
    const cmd = nextOf(reply, where)
    if (cmd !== null) nexts.add(cmd)
    return reply
  }
  return {
    nexts,
    run: async (name, args) => keep((await $.command.run(typed(name, args))).text ?? '', `/${name} ${args}`),
    tool: async (name, input) => keep(String((await $.tool.call({ tool: name, ...input } as never)).result ?? ''), `${name.replace('mcp__lab-desk__', '')} ${JSON.stringify(input)}`),
    back: async () => {
      // The ones that take something away last, the wipe at the very end.
      const order = [...nexts].sort((a, b) => Number(UNDO.test(a)) - Number(UNDO.test(b)) || Number(/everything/.test(a)) - Number(/everything/.test(b)))
      for (const cmd of order) {
        const [name = '', ...args] = cmd.slice(1).split(' ')
        const text = (await $.command.run(typed(name, args.join(' ')))).text ?? ''
        if (text.trim() === '' || UNKNOWN.test(text)) throw new Error(`${cmd} does not run as typed:\n${text}`)
      }
    },
  }
}

/** Alerts as the feed keeps them, 12 a name, an hour apart. */
const fired = (name: string, from: number, over: Record<string, unknown> = {}) =>
  Array.from({ length: 12 }, (_, i) => ({ id: String(from + i).padStart(26, '0'), at: NOW - (300 - from - i) * H, name, ticker: 'BTCUSDT', interval: '1h', side: 'long', price: 100, coin: 'BTC', ...over }))

/** Round trips from the public fills; with `isTilted`, one opened right after a loss always loses, so the review finds that leak. */
function tripFills(n: number, isTilted = false): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = []
  let t = NOW - 2000 * H
  let wasLoss = false
  for (let i = 0; i < n; i++) {
    const soon = i % 3 === 0
    t += soon ? H / 2 : 5 * H
    const pnl: number = isTilted && soon && wasLoss ? -90 : i % 3 === 2 ? -30 : 45 + (i % 7)
    out.push({ coin: 'BTC', px: '95000', sz: '0.1', side: 'B', time: t, startPosition: '0', dir: 'Open Long', closedPnl: '0', fee: '1', oid: i, tid: i })
    t += 2 * H
    out.push({ coin: 'BTC', px: '95000', sz: '0.1', side: 'A', time: t, startPosition: '0.1', dir: 'Close Long', closedPnl: String(pnl), fee: '1', oid: i, tid: 10_000 + i })
    wasLoss = pnl < 0
  }
  return out
}

const files = (on: On) => on('fs.write', () => ({ value: undefined }))

test('the words of these commands and the fields of these tools all have a case below', () => {
  // Checked against the help table and the tools' own fields, so a new word or field without a case fails here.
  const cases: Record<string, readonly string[]> = {
    lab: ['', 'help', 'help all', 'tour', 'tour next', 'tour off', 'new'],
    'lab-watch': ['', 'BTC ETH gold', 'add DOGE', 'list', 'off'],
    'lab-tv': ['', 'on', 'link https://…', 'score', 'off', 'clear'],
    'lab-trades': ['0x…', 'week', 'review', 'check', 'check size 0.25', 'notice off', 'off', 'live'],
    'lab-second-look': ['long SOL here'],
    'lab-rules': ['', 'add no new trade within an hour of a loss'],
  }
  for (const [name, words] of Object.entries(cases)) expect({ name, words: COMMANDS.find(c => c.name === name)?.words.map(([w]) => w) }).toEqual({ name, words: [...words] })
  expect(Object.keys(ALERTS_TOOL.inputSchema.properties).sort()).toEqual(['action', 'count', 'link', 'name'])
  expect(Object.keys(TRADES_TOOL.inputSchema.properties).sort()).toEqual(['check', 'days', 'keep', 'live', 'notice', 'position', 'review', 'size', 'wallet'])
  expect(Object.keys(LOOK_TOOL.inputSchema.properties).sort()).toEqual(['coin', 'idea', 'side'])
})

test('welcome, tour, help, watchlist, rules, second look, reset: each reply\'s Next runs as typed', LONG, async ($, on) => {
  engine(on, { candles: () => candlesFixture(400), markets: true })
  mock.clock(on, { now: NOW })
  memStore(on)
  said(on)
  files(on)
  await $.session.start(START)
  const { run, tool, back, nexts } = hand($)
  // No chart open yet.
  expect(await run('lab-chart', 'practice 50')).toBe('Open a chart first, then /lab-chart practice 50.\nNext: /lab-chart BTC 1h')
  expect(await run('lab-chart', 'save')).toBe('Open a chart first, then /lab-chart save.\nNext: /lab-chart BTC 1h')
  for (const args of ['', 'tour', 'tour next', 'tour next', 'tour next', 'tour off', 'tour next', 'help', 'help all', 'new', '']) await run('lab', args)
  for (const c of COMMANDS) if (c.name !== 'lab') await run(c.name, 'help')
  // The watchlist: its own coin next, never one Hyperliquid does not list.
  expect(await run('lab-watch', '')).toMatch(/ Press a coin in it to open its chart; \/lab-watch off hides it\.\nNext: \/lab-chart BTC$/)
  expect(await run('lab-watch', 'NOPE gold ETH')).toMatch(/^No coin called NOPE here; [^\n]* \/lab-watch gold ETH is a new list\.\nNext: \/lab-watch add gold$/)
  expect(await run('lab-watch', 'gold ETH')).toMatch(/\nNext: \/lab-chart gold$/)
  expect(await run('lab-watch', 'add SOL')).toMatch(/Gold[^\n]*ETH[^\n]*SOL[^]*\nNext: \/lab/)
  expect(await run('lab-watch', 'list')).toMatch(/Gold[^\n]*ETH[^\n]*SOL[^]*\nNext: \/lab/)
  await run('lab-watch', 'off')
  await run('lab', '')
  // Rules: the examples, one added, the list, what the file is for.
  expect(await run('lab-rules', '')).toMatch(/\n\/lab-rules add <rule> adds one; \/lab-second-look then checks every idea against them\.\nNext: ask Claude "help me write my trading rules"$/)
  for (const args of ['add no new trade within an hour of a loss', '', 'add', 'remove 1']) await run('lab-rules', args)
  for (const args of ['', 'long SOL here']) await run('lab-second-look', args)
  for (const input of [{ idea: '' }, { idea: 'long SOL here' }, { idea: 'short it', coin: 'ETH', side: 'short' }]) await tool(LOOK_TOOL_NAME, input)
  expect(await tool(LOOK_TOOL_NAME, { idea: 'long', coin: 'NOPE' })).toBe('Second look: no Hyperliquid perp named NOPE. Name a listed coin or market, e.g. BTC, Gold or S&P 500.\nNext: ask Claude "the same second look on BTC"\nMarket data: Hyperliquid public API')
  // The chart rides along or not.
  for (const args of ['context', 'context off', 'context', 'context on']) await run('lab-chart', args)
  // Practice: what waits for the live chart names the way back.
  await run('lab-chart', 'practice 50')
  expect(await run('lab-second-look', 'long SOL here')).toBe('Second look reads the market now, so it waits while Practice (Replay) is on. Go back to live, then ask again.\nNext: /lab-chart practice off')
  expect(await tool(LOOK_TOOL_NAME, { idea: 'long SOL here' })).toMatch(/\nNext: \/lab-chart practice off$/)
  for (const args of ['next 5', 'practice off', 'practice off', 'next', 'practice nowhere', 'save']) await run('lab-chart', args)
  expect(await run('lab-chart', 'reset')).toMatch(/\nNext: \/lab-chart reset everything$/)
  expect([...nexts]).toContain('/lab-chart reset everything')
  await back()
})

test('the chart tool\'s own fields: a Next of a note goes under all the chart\'s lines, one at most', LONG, async ($, on) => {
  engine(on, { candles: () => candlesFixture(400), markets: true })
  mock.clock(on, { now: NOW })
  memStore(on, { tourStep: 0 })
  said(on)
  files(on)
  await $.session.start(START)
  const { tool, back } = hand($)
  const chart = (input: Record<string, unknown>) => tool(CHART_TOOL_NAME, input)
  // With no chart open: the desk-wide fields.
  for (const input of [{ watchlist: 'BTC ETH' }, { rules: 'list' }, { settings: { palette: 'colorblind' } }, { layout: 'list' }, { forget_layout: 'swing' }, { tour: 'next' }, { undo: true }]) await chart(input)
  expect(await chart({ watchlist: 'ETH', rules: 'list' })).toMatch(/\nNo chart is open: chart with a coin opens one\.\nNext: \/lab-chart ETH$/)
  await chart({ coin: 'BTC', interval: '1h' })
  // With one open: the Next is the last line above the data line, whatever the call held.
  expect(await chart({ watchlist: 'ETH' })).toMatch(/^Watchlist above the prompt: ETH [^\n]*\nChart: BTC 1h, [^]*\nNext: \/lab-chart ETH\nMarket data: Hyperliquid public API$/)
  expect(await chart({ watchlist: 'ETH', rules: 'add one trade a day' })).toMatch(/\nNext: \/lab-chart ETH\nMarket data: [^\n]*$/)
  await chart({ layers: [{ name: 'mine', values: [1, 2, 3, 4, 5] }] })
  for (const input of [{ add: ['ema 50'], save_layout: 'swing' }, { layout: 'swing' }, { layout: 'nope' }, { layout: 'list' }, { forget_layout: 'swing' }, { remove_layers: ['mine'] }, { clear_layers: true }, { save: true }, { settings: { context: 'off', horizon: '5' } }, { show_range: true }, { refresh: true }]) await chart(input)
  for (const input of [{ tour: 'start' }, { tour: 'next' }, { tour: 'next' }, { tour: 'next' }, { tour: 'off' }]) await chart(input)
  await chart({ replay: '50' })
  expect(await chart({ show_range: true })).toMatch(/^The forecast range is for now, so it waits while Practice \(Replay\) is on\.\n[^]*\nNext: \/lab-chart practice off\nMarket data: /)
  for (const input of [{ guess: 'higher' }, { replay: 'next 5' }, { view: 'earlier' }, { trade: 'newest' }, { replay: 'off' }, { guess: 'lower' }]) await chart(input)
  for (const input of [{}, { new: true }, { watchlist: true }, { learn: 'rsi' }]) await tool(READ_TOOL_NAME, input)
  await chart({ reset: 'everything' })
  await chart({ close: true, watchlist: 'BTC' })
  await back()
})

test('Hyperliquid or its markets away: what can be tried again says so, and its Next is the same thing again', LONG, async ($, on) => {
  const net: Parameters<typeof engine>[1] = { markets: true, isXyzDown: true, candles: () => candlesFixture(400) }
  engine(on, net)
  const clock = mock.clock(on, { now: NOW })
  memStore(on, { tourStep: 0 })
  said(on)
  await $.session.start(START)
  const { run, tool, back } = hand($)
  expect(await run('lab-watch', 'gold sp500')).toBe("The markets read could not be had just now, so Gold and S&P 500 can't be added; the watchlist stays as it was. Try again in a minute.\nNext: /lab-watch gold sp500")
  expect(await tool(LOOK_TOOL_NAME, { idea: 'long', coin: 'gold' })).toBe("Second look: the markets read could not be had just now, so gold can't be checked. Try again in a minute; crypto coins, e.g. BTC, work now.\nNext: ask Claude \"try that again\"\nMarket data: Hyperliquid public API")
  await run('lab-watch', 'BTC gold')
  Object.assign(net, { isFetchDown: true })
  await clock.advance(120_000)
  await run('lab-watch', 'ETH')
  await run('lab', '')
  await tool(LOOK_TOOL_NAME, { idea: 'long SOL here' })
  await tool(CHART_TOOL_NAME, { coin: 'ETH', watchlist: 'BTC' })
  await tool(CHART_TOOL_NAME, { coin: 'ETH' })
  await run('lab-trades', WALLET)
  for (const args of ['', 'week', 'review', 'check']) await run('lab-trades', args)
  for (const input of [{}, { days: 7 }, { review: true }, { position: true }, { check: true }]) await tool(TRADES_TOOL_NAME, input)
  Object.assign(net, { isFetchDown: false, isXyzDown: false })
  await clock.advance(120_000)
  await back()
})

test('rules that cannot be read or written: nothing is changed, and Tab never keeps a cut rule', LONG, async ($, on) => {
  engine(on, { candles: () => candlesFixture(400) })
  mock.clock(on, { now: NOW })
  const mode = { read: true, write: true }
  const kept = new Map<string, unknown>()
  on('store.get', (_, e) => {
    if (e.key === 'myRules' && !mode.read) throw new Error('busy')
    return { value: kept.get(e.key) }
  })
  on('store.set', (_, e) => {
    if (e.key === 'myRules' && !mode.write) throw new Error('busy')
    kept.set(e.key, e.value)
    return { value: undefined }
  })
  on('store.delete', (_, e) => (kept.delete(e.key), { value: undefined }))
  on('store.keys', () => ({ value: [...kept.keys()] }))
  await $.session.start(START)
  const { run } = hand($)
  mode.read = false
  expect(await run('lab-rules', '')).toBe('Could not read your rules just now; nothing was changed. Try again in a moment.\nNext: /lab-rules')
  Object.assign(mode, { read: true, write: false })
  const no = 'Could not write the rules just now; nothing was changed. Try again in a moment.\nNext: '
  expect(await run('lab-rules', 'add max 3 trades a day')).toBe(`${no}/lab-rules add max 3 trades a day`)
  // Words once cut at a verb, a comma or a bracket: the line is the whole rule, so half a rule is never kept.
  for (const rule of ['no trade when price opens far away', 'one trade, then rest', 'risk 1% (never more)', 'no trade after a stop']) expect(await run('lab-rules', `add ${rule}`)).toBe(`${no}/lab-rules add ${rule}`)
  expect(kept.has('myRules')).toBe(false)
})

test('your trades: every word and field, with no address, with one, with a leak, with another\'s address', LONG, async ($, on) => {
  let fills: Record<string, unknown>[] = []
  engine(on, { candles: () => candlesFixture(400), fills: (user, start) => (user === WALLET ? fills : []).filter(f => Number(f.time) >= start), position: () => stateOf([]), orders: () => [] })
  const clock = mock.clock(on, { now: NOW })
  memStore(on, { tourStep: 0 })
  said(on)
  await $.session.start(START)
  const { run, tool, back } = hand($)
  const trades = (input: Record<string, unknown>) => tool(TRADES_TOOL_NAME, input)
  const every = async () => {
    for (const args of ['', 'week', 'month', '3 days', 'review', 'check', 'check size 0.25', 'check size big', 'check now', 'notice', 'notice off', 'notice', 'notice on', 'live', 'yesterday', '0x12']) await run('lab-trades', args)
    for (const input of [{}, { days: 7 }, { review: true }, { check: true }, { size: 0.25 }, { notice: 'show' }, { notice: 'off' }, { notice: 'on', check: true }, { live: 'show' }, { wallet: 'nope' }]) await trades(input)
  }
  await every()
  await run('lab-trades', WALLET)
  await every()
  fills = tripFills(6)
  await clock.advance(10 * 60_000)
  await every()
  expect(await run('lab-trades', 'review')).toMatch(/\nNext: \/lab-trades\n/)
  fills = tripFills(150, true)
  await clock.advance(10 * 60_000)
  await every()
  // A leak that stands out: the rule is the member's own, so Claude helps with the words.
  expect(await run('lab-trades', 'review')).toMatch(/\nIf "[^"\n]+" rings true, make it a rule in your own words: \/lab-second-look then checks every idea against it\.\nNext: ask Claude "help me write a rule for this leak: [^"\n]+"\nMarket data: Hyperliquid public API$/)
  // An address read once: said above the Next, which stays last.
  for (const input of [{}, { days: 7 }, { review: true }, { check: true }, { position: true }]) {
    const once = await trades({ ...input, wallet: OTHER })
    expect(once).toMatch(/\(0xcdcd…cdcd was read once and not kept; their own address stays 0x12ab…9f3c\.\)\n/)
  }
  await trades({ keep: true, wallet: WALLET })
  await back()
  await trades({ keep: false })
  await run('lab-trades', 'off')
})

test('the member\'s own program: waiting, in a trade, with trades behind it, and in practice, the Next runs as typed', LONG, async ($, on) => {
  const { clock, put } = liveWorld(on)
  const { run, tool, back } = hand($)
  const both = async () => [await run('lab-trades', 'live'), await tool(TRADES_TOOL_NAME, { live: 'show' })]
  put('not a state')
  await both()
  put(rawState(clock.now()))
  await both()
  const a = opened(1, Math.floor(clock.now() / MIN) * MIN - 5 * MIN)
  put(rawState(clock.now(), { position: a.position, trades: [a.row], status: 'in_trade' }))
  await clock.advance(60_000)
  await both()
  await run('lab-chart', 'practice 50')
  for (const reply of await both()) expect(reply).toMatch(/\nNext: \/lab-chart practice off$/)
  await back()
})

test('your open position: its Next runs as typed and stands last, under the resting orders too', LONG, async ($, on) => {
  const d = await desk($, on, { plan: false })
  const reply = await d.trades({ position: true })
  // Since 1.5.7 the resting orders stand before it.
  expect(reply).toContain('Resting orders: ')
  expect(nextOf(reply, 'with resting orders')).toBe('/lab-second-look long BTC here')
  // So does every other state of it: another coin's position, none at all, a plan drawn.
  d.book.main = stateOf([posRow('ETH', '2', '3100.0', null)])
  await d.clock.advance(60_000)
  expect(nextOf(await d.trades({ position: true }), 'position on another coin')).toBe('/lab-chart ETH')
  Object.assign(d.book, { main: stateOf([]), orders: [] })
  await d.clock.advance(60_000)
  expect(nextOf(await d.trades({ position: true }), 'no position')).toBe('/lab-trades')
  await d.chart({ marks: [{ kind: 'plan', price: 47120, stop: 45235, take: 49005 }] })
  for (const input of [{ position: true }, { check: true }, { check: true, size: 0.25 }]) nextOf(await d.trades(input), `a plan drawn, ${JSON.stringify(input)}`)
  await d.chart({ replay: '50' })
  for (const input of [{ position: true }, { check: true }]) nextOf(await d.trades(input), `practice, ${JSON.stringify(input)}`)
})

test('TradingView alerts: off, on with none, on with some, a dead link, and a score by a name that runs whole', LONG, async ($, on) => {
  let list: Record<string, unknown>[] = []
  let isGone = false
  engine(on, { candles: () => candlesFixture(400), feed: () => (isGone ? UNKNOWN_LINK : { status: 200, body: { ok: true, alerts: list } }) })
  const clock = mock.clock(on, { now: NOW })
  memStore(on, { tourStep: 0 })
  said(on)
  await $.session.start(START)
  const { run, tool, back, nexts } = hand($)
  const every = async () => {
    for (const args of ['', 'list', 'score', 'score nope', 'later']) await run('lab-tv', args)
    for (const input of [{ action: 'list' }, { action: 'list', count: 3 }, { action: 'score' }, { action: 'score', name: 'nope' }]) await tool(ALERTS_TOOL_NAME, input)
  }
  await every()
  await run('lab-tv', 'on')
  await run('lab-tv', 'link nope')
  // On with nothing fired yet: the score has nothing to say, so the list is next.
  expect(await run('lab-tv', `link ${HOOK}`)).toMatch(/\nOnce a few have fired, \/lab-tv score shows what came after each\.\nNext: \/lab-tv list$/)
  expect(await run('lab-tv', '')).toMatch(/\nPaste the link into a TradingView alert; it shows here within about 10 seconds once it fires\.\nNext: ask Claude "help me set up a TradingView alert with my link"$/)
  await every()
  // Names with a bracket, a verb or a stop word in them: as much of the name as runs whole, and the score finds it by that.
  list = [...fired('Dip (4h) opens', 1), ...fired('Break sets up', 101, { coin: 'ETH', ticker: 'ETHUSDT' })]
  await clock.advance(61_000)
  const all = await run('lab-tv', 'score')
  expect(all).toMatch(/\nNext: \/lab-tv score (?:Dip|Break)\n/)
  const one = [...nexts].find(x => /^\/lab-tv score ./.test(x)) as string
  expect(await run('lab-tv', one.replace('/lab-tv ', ''))).toMatch(/^(?:Dip \(4h\) opens · BTC|Break sets up · ETH) 1h /)
  expect(await tool(ALERTS_TOOL_NAME, { action: 'list' })).toMatch(/\nNext: ask Claude "how did my alerts do\?"$/)
  await every()
  // The link again, its alerts kept already: the scorecard is next.
  await run('lab-tv', 'off')
  expect(await run('lab-tv', `link ${HOOK}`)).toMatch(/\nNext: \/lab-tv score$/)
  await back()
  isGone = true
  await clock.advance(61_000)
  await every()
  expect(await run('lab-tv', `link ${HOOK}`)).toBe('TradingView alerts: that link no longer works, so nothing is being read. /lab-tv on asks DaviddTech+ for the new one.\nNext: /lab-tv on')
  for (const input of [{ action: 'on' }, { action: 'on', link: HOOK }, { action: 'off' }, { action: 'clear' }]) await tool(ALERTS_TOOL_NAME, input)
  for (const args of ['off', 'clear', 'clear']) await run('lab-tv', args)
})

test('a candle file that cannot be used: the Next says what Claude does about it', LONG, async ($, on) => {
  engine(on, { candles: () => candlesFixture(400) })
  mock.clock(on, { now: NOW })
  memStore(on, { tourStep: 0 })
  const day = (i: number) => new Date(Date.UTC(2026, 0, 1) + i * 86_400_000).toISOString().slice(0, 10)
  const texts: Record<string, string> = {
    'SPY_1d.csv': ['time,open,high,low,close,volume', ...Array.from({ length: 300 }, (_, i) => `${day(i)},${100 + (i % 9)},${102 + (i % 9)},${99 + (i % 9)},${101 + (i % 9)},5`)].join('\n'),
    'bad.csv': 'date;price\n2026-01-01;5\n2026-01-02;6',
  }
  on('fs.read', (_, e, next) => {
    const name = e.path.replace(/^.*[\\/]/, '')
    if (name === 'missing.csv') throw new Error('no such file')
    return name in texts ? { value: texts[name] as string } : next(e)
  })
  await $.session.start(START)
  const { tool } = hand($)
  const ask = (input: Record<string, unknown>) => tool(TEST_TOOL_NAME, { enter: 'rsi < 40', hold: 5, ...input })
  for (const input of [
    { file: 'notes.txt', coin: 'SPY' },
    { file: 'SPY_1d.csv' },
    { file: 'missing.csv', coin: 'SPY' },
    { file: 'bad.csv', coin: 'SPY' },
    { file: 'SPY_1d.csv', coin: 'SPY', interval: '4h' },
    { file: 'SPY_1d.csv', coin: 'SPY', enter: 'funding < 0' },
    { file: 'SPY_1d.csv', coin: 'SPY', enter: 'oi change 24 > 10' },
    { coin: 'SPY (file)' },
  ]) {
    const reply = await ask(input)
    expect(reply).toMatch(/\nNext: ask Claude "[^"]+"$/)
  }
})
