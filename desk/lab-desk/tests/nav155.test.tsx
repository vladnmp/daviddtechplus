// Navigation in 1.5.5 (stream E): the one tour state and its migration, undo after a clear, practice and replay as one
// feature, the return line, the tools' titles and pointer words, the chart riding along with a question, the
// watchlist at a glance for the member's AI, and the test lists back at the start of a session.

import { expect, mock, test } from 'claude-code/testing'

import type { On } from 'claude-code'

import { ALERTS_TOOL, CHART_TOOL, CHART_TOOL_NAME, HISTORY_TOOL, LOOK_TOOL, READ_TOOL, READ_TOOL_NAME, SWARM_TOOL, TEST_TOOL, TRADES_TOOL, WORKSHOP_TOOL } from '../hooks/register'
import { STARTER_ASK, TOUR_TEST_ASK, nextSuggestion } from '../hooks/tour'
import { listCsv } from '../hooks/testlist'
import { NOW, PANE, candlesFixture, engine, typed } from './fixtures'
import { BANNED, H, listOn, plain } from './fixtures-c'

function memStore(on: On, start: Record<string, unknown> = {}): Map<string, unknown> {
  const m = new Map<string, unknown>(Object.entries(start))
  on('store.get', (_, e) => ({ value: m.get(e.key) }))
  on('store.set', (_, e) => (m.set(e.key, e.value), { value: undefined }))
  on('store.delete', (_, e) => (m.delete(e.key), { value: undefined }))
  on('store.keys', () => ({ value: [...m.keys()] }))
  return m
}

const ask = (text: string) => ({ text, origin: { kind: 'composer' }, wait: false }) as never
const run = async ($: { command: { run: (e: never) => Promise<{ text?: string }> } }, command: string, args: string) => (await $.command.run(typed(command, args) as never)).text ?? ''

test('the tour state: a 1.5.4 key (even guideDone) means no tour, a fresh store means step 1, a finished tour stays finished', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(400) })
  mock.clock(on, { now: NOW })
  const store = memStore(on, { guideDone: true })
  on('prompt.submit', (_, e) => ({ text: e.text }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  expect(store.get('tourStep')).toBe(0)
  // Questions and commands never start it again on their own.
  await $.prompt.submit(ask('explain this chart'))
  expect(await run($, 'lab', '')).not.toMatch(/Tour \d/)
  expect(store.get('tourStep')).toBe(0)
})

test('a fresh store starts the tour at step 1; the keys 1.5.5 writes itself do not count as an old member', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(400) })
  mock.clock(on, { now: NOW })
  const store = memStore(on, { tips: { '/lab-watch': 1 }, newSeen: '1.5.5' })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  expect(store.get('tourStep')).toBe(1)
})

test('step 3 of the tour asks for the starter test, not deep, and says first that tests are counted', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(400) })
  mock.clock(on, { now: NOW })
  memStore(on, { tourStep: 3 })
  const sent: string[] = []
  on('prompt.submit', (_, e) => (sent.push(e.text), { text: e.text }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await run($, 'lab-chart', 'BTC 1h')
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await pane.press({ key: 'test' })
  await pane.unmount()
  expect(sent.at(-1)).toBe(TOUR_TEST_ASK)
  expect(TOUR_TEST_ASK).toContain(STARTER_ASK)
  expect(TOUR_TEST_ASK).toContain('Not deep')
  expect(TOUR_TEST_ASK).not.toMatch(/\bdeep (on|true)\b|years of history/i)
  expect(TOUR_TEST_ASK).toMatch(/each different test is counted, so luck is judged fairly; then the unseen part first/)
  expect(TOUR_TEST_ASK).not.toMatch(BANNED)
})

test('clear then undo: marks, alerts and indicators come back in this session; undo is never the dim next step', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(400) })
  mock.clock(on, { now: NOW })
  memStore(on, { tourStep: 0 })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await run($, 'lab-chart', 'BTC 1h')
  // Marks.
  await run($, 'lab-mark', '65000 resistance')
  const cleared = await run($, 'lab-mark', 'clear')
  expect(cleared).toBe('Marks cleared on BTC.\nNext: /lab-mark undo')
  expect(nextSuggestion(cleared)).toBeNull()
  expect(await run($, 'lab-mark', 'undo')).toMatch(/^1 mark back on BTC: .*65,?000.*\.\nNext: \/lab-mark lists them\.$/)
  expect(await run($, 'lab-mark', 'undo')).toMatch(/^Nothing to bring back: undo brings back what the last clear took off, in this session\.\nNext: /)
  // Alerts.
  await run($, 'lab-alert', 'BTC above 200000')
  const gone = await run($, 'lab-alert', 'clear')
  expect(gone).toBe('1 alert cleared.\nNext: /lab-alert undo')
  expect(nextSuggestion(gone)).toBeNull()
  expect(await run($, 'lab-alert', 'undo')).toMatch(/^1 alert waiting again: .*200,?000.*\.\nNext: \/lab-alert lists them\.$/)
  // Indicators.
  await run($, 'lab-ind', 'ema 50')
  const off = await run($, 'lab-ind', 'clear')
  expect(off).toMatch(/\nNext: \/lab-ind undo$/)
  expect(nextSuggestion(off)).toBeNull()
  expect(await run($, 'lab-ind', 'undo')).toMatch(/EMA 50/)
  // The member's AI has the same undo on the chart tool, and the reply says what the chart now shows.
  await run($, 'lab-mark', '64000 support')
  await $.tool.call({ tool: CHART_TOOL_NAME, clear_marks: true } as never)
  const back = String((await $.tool.call({ tool: CHART_TOOL_NAME, undo: true } as never)).result ?? '')
  expect(back).toMatch(/^2 marks back on BTC: level 65,000 resistance · level 64,000 support\./)
  expect(back).toMatch(/\nChart: BTC 1h, /)
})

test('practice and replay are one feature: the same reply either way', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(400) })
  mock.clock(on, { now: NOW })
  memStore(on, { tourStep: 0 })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await run($, 'lab-chart', 'BTC 1h')
  const a = await run($, 'lab-chart', 'practice 20')
  const aOff = await run($, 'lab-chart', 'practice off')
  const b = await run($, 'lab-chart', 'replay 20')
  const bOff = await run($, 'lab-chart', 'replay off')
  expect(a).toMatch(/^Practice \(Replay\) from the /)
  expect(b).toBe(a)
  expect(bOff).toBe(aOff)
  expect(aOff).toMatch(/^Practice \(Replay\) off: the chart is live again\./)
})

test('the return line: where the member left it, said once what is new, and lastVisit stays small', { timeoutMs: 20000 }, async ($, on) => {
  const w = engine(on, { candles: () => candlesFixture(400) })
  mock.clock(on, { now: NOW })
  const store = memStore(on, { tourStep: 0, lastVisit: { at: NOW - 2 * H, coin: 'ETH', tf: '4h' } })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const first = await run($, 'lab', '')
  const lines = first.split('\n')
  expect(lines[0]).toBe('Lab desk is open: ETH 4 hours, where you left it, live prices, read-only.')
  expect(lines.filter(l => /^New in \d+\.\d+\.\d+: /.test(l)).length).toBe(1)
  // Fix 2b: one "More:" line; the New-in line's own pointer (/lab new) joins it while that line is said.
  expect(lines).toContain('More: /lab help · /lab tour · /lab new')
  expect(lines.filter(l => /More: /.test(l)).length).toBe(1)
  expect(lines.at(-1)).toBe('Next: ask Claude "explain this chart"')
  expect(store.get('newSeen')).toBe('1.5.11')
  // Said once: the next /lab has no "New in" line.
  expect(await run($, 'lab', '')).not.toMatch(/New in /)
  // Closing the pane keeps where it was left, in a few bytes.
  await run($, 'lab-chart', 'SOL 15m')
  await run($, 'lab-chart', 'close')
  const v = store.get('lastVisit') as { coin: string; tf: string; at: number }
  expect([v.coin, v.tf]).toEqual(['SOL', '15m'])
  expect(JSON.stringify(v).length).toBeLessThan(500)
  expect(first).not.toMatch(BANNED)
  expect(w.fetches.length).toBeGreaterThan(0)
})

test('tools: titles say when to use them, chart_read is read-only, the pointer line gives each tool its words', () => {
  // The traits go to the engine with each spec (an engine that does not know them yet leaves them out).
  const specs = [CHART_TOOL, READ_TOOL, HISTORY_TOOL, TEST_TOOL, SWARM_TOOL, LOOK_TOOL, ALERTS_TOOL, TRADES_TOOL, WORKSHOP_TOOL] as readonly { name: string; title?: string; description: string; isReadOnly?: true }[]
  for (const r of specs) {
    expect((r.title ?? '').length).toBeGreaterThan(5)
    expect((r.title ?? '').length).toBeLessThanOrEqual(64)
    expect(r.description).not.toMatch(/do not use|don't use|never use/i)
    expect(`${r.title} ${r.description}`).not.toMatch(BANNED)
  }
  expect(specs.filter(r => r.isReadOnly === true).map(r => r.name).sort()).toEqual(['chart_read', 'chart_second_look'])
  const pointer = /More desk tools load by name: .*$/.exec(CHART_TOOL.description)?.[0] ?? ''
  expect(CHART_TOOL.description.endsWith(pointer)).toBe(true)
  for (const t of ['chart_swarm', 'chart_workshop', 'chart_second_look', 'chart_alerts', 'chart_trades']) expect(pointer).toMatch(new RegExp(`${t} \\([^)]{8,}\\)`))
  expect(pointer).toMatch(/TradingView alerts.*price and condition alerts/)
})

test('the chart rides along with a question until context is off; off and on are one word each', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(400) })
  mock.clock(on, { now: NOW })
  const store = memStore(on, { tourStep: 0 })
  const context: string[][] = []
  on('prompt.submit', (_, e) => (context.push([...(e.context ?? [])]), { text: e.text }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await run($, 'lab-chart', 'BTC 1h')
  await $.prompt.submit(ask('what is going on here?'))
  expect(context.at(-1)?.[0]).toMatch(/^Lab desk chart on screen: BTC 1h, price [\d,]+ · /)
  expect(await run($, 'lab-chart', 'context off')).toMatch(/^Context off: questions to Claude carry nothing from the chart/)
  expect(store.get('context')).toBe(false)
  await $.prompt.submit(ask('what is going on here?'))
  expect(context.at(-1)).toEqual([])
  await run($, 'lab-chart', 'context on')
  await $.prompt.submit(ask('and now?'))
  expect(context.at(-1)?.[0]).toMatch(/^Lab desk chart on screen: BTC 1h/)
})

test('chart_read watchlist: each watchlist coin at a glance, one Next line, and nothing written', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(400) })
  mock.clock(on, { now: NOW })
  const store = memStore(on, { tourStep: 0 })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await run($, 'lab-chart', 'BTC 1h')
  await run($, 'lab-watch', 'BTC ETH')
  const before = JSON.stringify([...store.entries()])
  const text = String((await $.tool.call({ tool: READ_TOOL_NAME, watchlist: true } as never)).result ?? '')
  expect(text).toMatch(/^Watchlist on 1 hour candles /)
  expect(text).toMatch(/^· BTC [\d,.]+ · (up|down) [\d.]+% in 24h · Trend \w+ · Mood /m)
  expect(text).toMatch(/^· ETH [\d,.]+ · /m)
  expect(text.split('\n').filter(l => l.startsWith('Next: ')).length).toBe(1)
  expect(JSON.stringify([...store.entries()])).toBe(before)
  expect(text).not.toMatch(BANNED)
})

test('a new session reads the test lists of earlier sessions back at its start, before any chart opens, and once', { timeoutMs: 20000 }, async ($, on) => {
  const list = listOn(plain(600, H), '1h', 12, { gap: 20 })
  const path = '/work/lab-charts/btc_1h_test_2026-11-16_1200_trades.csv'
  engine(on, { candles: () => candlesFixture(400) })
  mock.clock(on, { now: NOW })
  memStore(on, { tourStep: 0, testlist: [{ coin: 'BTC', layer: 'test', interval: '1h', path, n: 12, won: 8, at: NOW }] })
  const reads: string[] = []
  const at = (p: string) => p.replaceAll('\\', '/').replace(/^[A-Z]:/, '')
  on('fs.read', (_, e, next) => (reads.push(at(e.path)), at(e.path) === path ? { value: listCsv(list) } : next(e)))
  await $.session.start({ cwd: '/work', surface: 'desktop', isInteractive: true })
  expect(reads).toContain(path)
  await run($, 'lab-chart', 'BTC 1h')
  expect(reads.filter(p => p === path).length).toBe(1)
})
