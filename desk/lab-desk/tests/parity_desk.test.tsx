// AI parity (1.5.5, stream P): the desk's commands, settings and keys as fields on the tools the AI already has.
// Each field runs the same function as its command or key (watchRun, feeRun, rulesRun, closeChart, resetRun,
// forgetLayout, removeAlertAt, tvOff, tvClear, forgetWallet, learnText), so the words and the state are the same; a
// call with only desk-wide fields opens no chart; every other tool that moved the chart says what it now shows.

import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

import { ALERTS_TOOL_NAME, CHART_TOOL_NAME, DESK_TEACH, READ_TOOL_NAME, TEST_TOOL_NAME, TRADES_TOOL_NAME } from '../hooks/register'
import { rangeDesk, typed } from './fixtures-c'
import { deskD, mountAt, textsOf } from './fixtures-d'
import { BRIEF_FIXTURE, NOW, PANE, engine } from './fixtures'

const BANNED = /\b(buy|sell|signals?|targets?|edge)\b|expected move/i
const call = async ($: Engine, tool: string, fields: Record<string, unknown>): Promise<string> => String((await $.tool.call({ tool, ...fields } as never)).result ?? '')
const chart = ($: Engine, fields: Record<string, unknown>) => call($, CHART_TOOL_NAME, fields)
const readText = ($: Engine, fields: Record<string, unknown> = {}) => call($, READ_TOOL_NAME, fields)
const run = async ($: Engine, cmd: string, args: string): Promise<string> => String((await $.command.run(typed(cmd, args))).text ?? '')
/** The field's words, kept for the test that types the same command on a fresh desk. */
const said: Record<string, string> = {}
/** Fix 2b: a desk-wide tool reply with no chart open says so in one line (before its Next line); the typed command has no such line. */
const NO_CHART = 'No chart is open: chart with a coin opens one.'
const typedWords = (s: string) => s.replace(`\n${NO_CHART}`, '')

test('fees, watchlist and rules with no chart open: their own words, nothing opened, nothing read', { timeoutMs: 60_000 }, async ($, on) => {
  const w = await rangeDesk($, on)
  said.fees = await chart($, { fees: '0.035' })
  expect(said.fees).toMatch(/0\.035%/)
  expect(w.store.has('fees')).toBe(true)
  said.watch = await chart($, { watchlist: 'BTC ETH' })
  expect(said.watch).toMatch(/^Watchlist above the prompt: BTC, ETH \(refreshes every \d+ s\)\./)
  expect(w.store.get('watch')).toEqual(['BTC', 'ETH'])
  said.rules = await chart($, { rules: 'list' })
  expect(said.rules).toMatch(/trading rules/)
  expect(await chart($, { watchlist: 'off' })).toBe(`Watchlist off. /lab-watch brings it back.\n${NO_CHART}`)
  for (const t of [said.fees, said.watch, said.rules]) expect(t).toContain(NO_CHART)
  // Off hides the list and keeps it.
  expect([w.store.get('watch'), w.store.get('watchOff')]).toEqual([['BTC', 'ETH'], true])
  // Nothing opened and no candles read.
  expect(await readText($)).toMatch(/No chart is open\./)
  expect(w.reads.length).toBe(0)
  for (const t of [said.fees, said.watch, said.rules]) expect(t).not.toMatch(BANNED)
})

test('the same words typed: /lab-fee, /lab-watch and /lab-rules say what the fields said', { timeoutMs: 60_000 }, async ($, on) => {
  await rangeDesk($, on)
  expect(await run($, 'lab-fee', '0.035')).toBe(typedWords(said.fees ?? ''))
  expect(await run($, 'lab-watch', 'BTC ETH')).toBe(typedWords(said.watch ?? ''))
  expect(await run($, 'lab-rules', '')).toBe(typedWords(said.rules ?? ''))
})

test('close runs alone and says what was not done; chart_read says the pane is closed until a chart opens again', { timeoutMs: 60_000 }, async ($, on) => {
  await deskD($, on)
  expect(await chart($, { close: true, add: ['rsi'] })).toBe('Chart pane closed.\nNot done in this call: add; ask again for those.\nNext: /lab-chart BTC 1h')
  expect(await readText($)).toMatch(/\nThe chart pane is closed: chart with a coin opens it again\.\n/)
  expect(await readText($)).toMatch(/\nIndicators: none\.\n/)
  await chart($, { coin: 'BTC' })
  expect(await readText($)).not.toMatch(/The chart pane is closed/)
  // The typed command is the same function.
  expect(await run($, 'lab-chart', 'close')).toBe('Chart pane closed.\nNext: /lab-chart BTC 1h')
})

test('reset: ask shows the list and wipes nothing; everything wipes only after that list, within 10 minutes, once', { timeoutMs: 60_000 }, async ($, on) => {
  const w = await deskD($, on)
  await chart($, { add: ['rsi'] })
  const keys = [...w.store.keys()].sort()
  expect(keys.length).toBeGreaterThan(0)
  // No list shown yet: everything is the ask, nothing wiped.
  const early = await chart($, { reset: 'everything' })
  expect(early).toMatch(/^Nothing was wiped: the person has not seen the list yet\.\nReset clears nothing yet\. Reset everything:\n/)
  expect([...w.store.keys()].sort()).toEqual(keys)
  // The list, then a yes 11 minutes later: still the ask.
  const ask = await chart($, { reset: 'ask' })
  expect(ask).toMatch(/^Reset clears nothing yet\. Reset everything:\n/)
  expect(ask).toMatch(/\nShow the person this list; call chart with reset "everything" only after they say yes\.\nNext: \/lab-chart reset everything$/)
  await w.clock.advance(11 * 60_000)
  expect(await chart($, { reset: 'everything' })).toMatch(/^Nothing was wiped/)
  expect([...w.store.keys()].sort()).toEqual(keys)
  // The list, then the yes: the same wipe as /lab-chart reset everything; a second "everything" asks again.
  await chart($, { reset: 'ask' })
  expect(await chart($, { reset: 'everything' })).toMatch(/^Desk reset: chart closed, watchlist off, \d+ saved items? wiped\./)
  expect(await readText($)).toMatch(/No chart is open\./)
  expect(await chart($, { reset: 'everything' })).toMatch(/^Nothing was wiped/)
})

test('waiting alerts are numbered in chart_read; remove_alerts "2" is /lab-alert remove 2; layouts list and forget; learn', { timeoutMs: 60_000 }, async ($, on) => {
  const w = await deskD($, on)
  await chart($, { alerts: [{ price: 150000 }, { price: 160000 }, { price: 170000 }] })
  expect(await readText($)).toMatch(/\nAlerts waiting: 1\) BTC above 150,000 · 2\) BTC above 160,000 · 3\) BTC above 170,000\.\n/)
  expect(await chart($, { remove_alerts: ['2'] })).toMatch(/^Removed BTC above 160,000\.\n/)
  expect(await readText($)).toMatch(/\nAlerts waiting: 1\) BTC above 150,000 · 2\) BTC above 170,000\.\n/)
  expect(await chart($, { remove_alerts: ['7'] })).toMatch(/^No alert 7\. \/lab-alert lists them\.\n/)
  expect(await run($, 'lab-alert', 'remove 2')).toMatch(/^Removed BTC above 170,000\./)
  // Layouts: list, and forget by name, as /lab-ind layouts and /lab-ind forget.
  await chart($, { add: ['rsi'], save_layout: 'swing' })
  const list = await chart($, { layout: 'list' })
  expect(list).toMatch(/^Layouts \(\/lab-ind load <name>\):\n· swing: /)
  expect(await chart($, { forget_layout: 'swing' })).toMatch(/^Forgot layout "swing"\.\n/)
  expect((w.store.get('layouts') as Record<string, unknown> | undefined)?.swing).toBeUndefined()
  // learn: /lab-ind what rsi.
  const learn = await readText($, { learn: 'rsi' })
  expect(learn.length).toBeGreaterThan(40)
  expect(await run($, 'lab-ind', 'what rsi')).toContain(learn.split('\n')[0] as string)
})

test('no chart open: chart_read still lists the waiting alerts', { timeoutMs: 60_000 }, async ($, on) => {
  await rangeDesk($, on)
  await run($, 'lab-alert', 'BTC above 150000')
  expect(await readText($)).toMatch(/^No chart is open\. Call chart with a coin to open one\.\nAlerts waiting: 1\) BTC above 150,000\./)
})

test('layouts listed or forgotten and alerts removed by number open no chart, as their commands do', { timeoutMs: 60_000 }, async ($, on) => {
  const w = await rangeDesk($, on)
  await run($, 'lab-alert', 'BTC above 150000')
  await run($, 'lab-alert', 'BTC above 160000')
  const reads = w.reads.length
  expect(typedWords(await chart($, { layout: 'list' }))).toBe(await run($, 'lab-ind', 'layouts'))
  expect(typedWords(await chart($, { forget_layout: 'swing' }))).toBe(await run($, 'lab-ind', 'forget swing'))
  expect(await chart($, { layout: 'list' })).toContain(NO_CHART)
  expect(await chart($, { remove_alerts: ['2'] })).toMatch(/^Removed BTC above 160,000\./)
  expect(await readText($)).toMatch(/^No chart is open\. Call chart with a coin to open one\.\nAlerts waiting: 1\) BTC above 150,000\./)
  expect(w.reads.length).toBe(reads)
})

const TOOL = 'mcp__claude_ai_DaviddTech___analyze_asset'
const OK = { content: [{ type: 'text' as const, text: '# BTC/USD brief' }], isError: false, structuredContent: BRIEF_FIXTURE }
const GUEST = { account: 'guest@example.com', tier: 'guest', remaining_today: 2, daily_limit: 3 }
const rangeOf = (text: string) => text.split('\n').filter(x => /range/i.test(x))
const ranged: Record<string, string[]> = {}

test('Show range, pressed: one request, the range on the chart', { timeoutMs: 60_000 }, async ($, on) => {
  const w = engine(on, { tools: [TOOL], mcp: () => OK, usage: GUEST })
  mock.clock(on, { now: NOW })
  mock.store(on)
  await $.command.run(typed('lab-chart', 'BTC'))
  await readText($)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'range' })
  expect(w.mcpCalls).toHaveLength(1)
  ranged.pane = rangeOf(await readText($))
  expect(ranged.pane.some(x => /80% range/.test(x))).toBe(true)
  await ui.unmount()
})

test('show_range through the chart tool: the same one request and the same range; asked again, nothing spent', { timeoutMs: 60_000 }, async ($, on) => {
  const w = engine(on, { tools: [TOOL], mcp: () => OK, usage: GUEST })
  const clock = mock.clock(on, { now: NOW })
  mock.store(on)
  await $.command.run(typed('lab-chart', 'BTC'))
  await readText($)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(w.mcpCalls).toHaveLength(0)
  expect(await chart($, { show_range: true })).toMatch(/^Asked DaviddTech\+ for the forecast range \(1 request\): it is on the chart\.\n/)
  expect(w.mcpCalls).toHaveLength(1)
  expect(await ui.find({ type: 'Text', text: /^80% range/ })).toBeDefined()
  expect(rangeOf(await readText($))).toEqual(ranged.pane)
  await clock.advance(60_000)
  expect(await chart($, { show_range: true })).toMatch(/^The forecast range is on the chart \(read in the last 6 hours: no new request\)\.\n/)
  expect(w.mcpCalls).toHaveLength(1)
  await ui.unmount()
})

test('settings: the /config row changed through config.set, the next draw in its colors; context as /lab-chart context; a deny says so and changes nothing', { timeoutMs: 60_000 }, async ($, on) => {
  const sets: { key: string; value: unknown }[] = []
  let deny = false
  on('config.set', (_, e) => {
    sets.push({ key: e.key, value: e.value })
    return deny ? { deny: 'kept by your organization' } : { value: e.value }
  })
  await deskD($, on)
  const pane = await mountAt($, 'desktop', 120, 34)
  const reply = await chart($, { settings: { palette: 'colorblind' } })
  expect(reply).toMatch(/^Chart colors: colorblind \(blue up, orange down candles\)\.\n/)
  expect(sets).toEqual([{ key: 'lab-desk.palette', value: 'colorblind' }])
  const svg = String((await pane.find({ type: 'Svg' }))?.props?.source ?? '')
  expect(svg.toLowerCase()).toContain('#0072b2')
  // context is the desk's own flag (/lab-chart context), not a /config row: no config.set, the command's first line.
  const ctx = await chart($, { settings: { context: 'off' } })
  expect(ctx).toMatch(/^Context off: questions to Claude carry nothing from the chart; Claude still reads it when you ask about it\.\n/)
  expect(sets.length).toBe(1)
  expect(await run($, 'lab-chart', 'context')).toBe('Context is off: questions to Claude carry nothing from the chart.\nNext: /lab-chart context on')
  expect(await run($, 'lab-chart', 'context on')).toMatch(/^Context on: /)
  deny = true
  expect(await chart($, { settings: { horizon: '20' } })).toMatch(/^The settings menu keeps that one \(horizon\): type \/config\.\n/)
  expect(await chart($, { settings: { palette: 'pink' } })).toMatch(/^palette takes classic or colorblind\.\n/)
  await pane.unmount()
})

test('chart_alerts off and clear, chart_trades keep: the /lab-tv and /lab-trades words', { timeoutMs: 60_000 }, async ($, on) => {
  const w = await deskD($, on)
  const off = await call($, ALERTS_TOOL_NAME, { action: 'off' })
  expect(off).toBe(await run($, 'lab-tv', 'off'))
  expect(off).toMatch(/^TradingView alerts were not on, and none are kept here\./)
  expect(await call($, ALERTS_TOOL_NAME, { action: 'clear' })).toBe('No TradingView alerts are kept on this PC, so there was nothing to clear.\nNext: /lab-tv')
  const address = `0x${'ab'.repeat(20)}`
  const kept = await call($, TRADES_TOOL_NAME, { wallet: address, keep: true })
  expect(kept).toMatch(/^Kept 0x\S+ on this PC; it is never sent to DaviddTech\.\n/)
  expect(w.store.get('tvWallet')).toBe(address)
  expect(await call($, TRADES_TOOL_NAME, { keep: false })).toBe('Wallet forgotten and its pins taken off the chart.')
  expect(w.store.get('tvWallet')).toBe('')
})

test('a test on another chart says what the chart now shows, before the data line; nothing is said in practice', { timeoutMs: 120_000 }, async ($, on) => {
  await deskD($, on)
  const reply = await call($, TEST_TOOL_NAME, { coin: 'ETH', interval: '1h', enter: 'close > open', hold: 2 })
  expect(reply).toMatch(/\nThe chart now shows ETH 1h, (?:live|looking back to \d+ \w{3} \d\d:\d\d UTC)(?:, Trade \d+ picked)?, with Past test trades\.\n/)
  expect(reply.split('\n').at(-1)).not.toMatch(/The chart now shows/)
  // The chart tool says the whole chart: no extra line, even when it moved the chart.
  expect(await chart($, { coin: 'BTC', interval: '4h' })).not.toMatch(/The chart now shows/)
  // Practice: nothing is pinned, no line.
  await run($, 'lab-chart', 'practice 40')
  expect(await call($, TEST_TOOL_NAME, { enter: 'close > open', hold: 2 })).not.toMatch(/The chart now shows/)
})

test('refresh reads the candles again; show_range waits in practice; readout is the terminal\'s h and l', { timeoutMs: 120_000 }, async ($, on) => {
  const w = await deskD($, on, 'terminal')
  const before = w.reads.length
  expect(await chart($, { refresh: true })).toMatch(/^Read the candles again\.\n/)
  expect(w.reads.length).toBeGreaterThan(before)
  const term = await mountAt($, 'terminal', 120, 30)
  await textsOf(term)
  for (let k = 0; k < 3; k++) await term.press({ key: 'back' })
  const keyed = await textsOf(term)
  for (let k = 0; k < 3; k++) await term.press({ key: 'fwd' })
  expect(await textsOf(term)).not.toEqual(keyed)
  expect(await chart($, { readout: 3 })).toMatch(/^The terminal readout is on the \d+ \w{3} \d\d:\d\d UTC candle\.\n/)
  expect(await textsOf(term)).toEqual(keyed)
  expect(await chart($, { readout: 9999 })).toMatch(/^The terminal readout is on the .+ UTC candle \(\d+ candles in view\)\.\n/)
  await term.unmount()
  await run($, 'lab-chart', 'practice 40')
  expect(await chart($, { show_range: true })).toMatch(/^The forecast range is for now, so it waits while Practice \(Replay\) is on\.\n/)
})

test('the system prompt carries one steady desk section, last and on the session side, in plain allowed words', { timeoutMs: 20000 }, async ($, on) => {
  // The engine's own sections, beneath the plugins: one shared, one session.
  on('prompt.compose', () => ({ sections: [{ id: 'intro', text: 'You are Claude.', scope: 'shared' as const }, { id: 'env_info_simple', text: 'cwd: /work', scope: 'session' as const }] }))
  await rangeDesk($, on)
  const input = { model: 'claude-test', promptModel: 'claude-test', surfaces: ['desktop'] as const, tools: [CHART_TOOL_NAME], outputStyle: null, traits: [] }
  const a = (await $.prompt.compose(input)).sections
  const b = (await $.prompt.compose(input)).sections
  const mine = a.filter(x => x.id === 'lab-desk:desk')
  expect(mine).toEqual([{ id: 'lab-desk:desk', text: DESK_TEACH, scope: 'session' }])
  expect(a.at(-1)?.id).toBe('lab-desk:desk')
  expect(b).toEqual(a)
  expect(DESK_TEACH).not.toMatch(BANNED)
  const firstSession = a.findIndex(x => x.scope === 'session')
  expect(a.slice(firstSession).every(x => x.scope === 'session')).toBe(true)
})
