// Indicators on the chart: /lab-ind, the saved list, and the two tools Claude calls (chart, chart_read).

import { expect, mock, test } from 'claude-code/testing'

import type { On } from 'claude-code'

import { changeList, MAX_STUDIES } from '../hooks/indicators'
import { CHART_TOOL_NAME, READ_TOOL_NAME } from '../hooks/register'
import { autoPitch } from '../hooks/svg'
import { nextSuggestion } from '../hooks/tour'
import { NOW, PANE, candlesFixture, engine, typed } from './fixtures'

function memStore(on: On): Map<string, unknown> {
  const m = new Map<string, unknown>()
  on('store.get', (_, e) => ({ value: m.get(e.key) }))
  on('store.set', (_, e) => {
    m.set(e.key, e.value)
    return { value: undefined }
  })
  on('store.delete', (_, e) => {
    m.delete(e.key)
    return { value: undefined }
  })
  on('store.keys', () => ({ value: [...m.keys()] }))
  return m
}

test('change list: presets, kind-wide removal, the limits, plain notes', async () => {
  const a = changeList([], { add: ['trend', 'rsi'] })
  expect(a.ids).toEqual(['ema 20', 'ema 50', 'ema 200', 'rsi 14'])
  const b = changeList(a.ids, { remove: ['ema'] })
  expect(b.ids).toEqual(['rsi 14'])
  expect(b.removed).toEqual(['ema 20', 'ema 50', 'ema 200'])
  const c = changeList(['rsi 14', 'macd 12 26 9'], { add: ['atr'] })
  expect(c.ids).toEqual(['rsi 14', 'macd 12 26 9'])
  expect(c.notes.join(' ')).toMatch(/Two lower panes at most/)
  const d = changeList(['sma 1', 'sma 2', 'sma 3', 'sma 4', 'sma 5', 'sma 6'], { add: ['vwap'] })
  expect(d.ids).toHaveLength(MAX_STUDIES)
  expect(d.notes.join(' ')).toMatch(/at most/)
  expect(changeList(['rsi 14'], { add: ['nope'] }).notes.join(' ')).toMatch(/No indicator called "nope"/)
  expect(changeList(['rsi 14'], { remove: ['ema 50'] }).notes).toEqual(['ema 50 is not on the chart.'])
  expect(changeList(['rsi 14', 'vwap'], { clear: true, add: ['ema 9'] }).ids).toEqual(['ema 9'])
})

test('/lab-ind adds, lists, removes and clears; it opens a chart when none is up and saves the list', { timeoutMs: 20000 }, async ($, on) => {
  const w = engine(on)
  mock.clock(on, { now: NOW })
  const store = memStore(on)
  const added = (await $.command.run(typed('lab-ind', 'ema 50, rsi'))).text ?? ''
  expect(added).toMatch(/Opened the BTC 1h chart/)
  expect(added).toMatch(/Added EMA 50 · RSI 14/)
  expect(w.opens).toEqual(['lab-desk-chart'])
  expect(store.get('studies')).toEqual(['ema 50', 'rsi 14'])
  // EMA 50 wants 200 candles of warm-up: the chart asks for 500.
  const last = JSON.parse(w.requests.filter(r => r.includes('candleSnapshot')).at(-1) ?? '{}') as { req: { startTime: number; endTime: number } }
  expect((last.req.endTime - last.req.startTime) / 3_600_000).toBe(500)
  const listed = (await $.command.run(typed('lab-ind', ''))).text ?? ''
  expect(listed).toMatch(/On the chart: EMA 50 · RSI 14\. EMA 50: [\d,.]+ · RSI 14: \d+\.\d/)
  const removed = (await $.command.run(typed('lab-ind', 'remove ema'))).text ?? ''
  expect(removed).toMatch(/Removed EMA 50\. On the chart: RSI 14\./)
  const cleared = (await $.command.run(typed('lab-ind', 'clear'))).text ?? ''
  expect(cleared).toMatch(/On the chart: none\./)
  expect(store.get('studies')).toEqual([])
  const help = (await $.command.run(typed('lab-ind', 'help'))).text ?? ''
  expect(help).toMatch(/supertrend 10 3: /)
})

test('the list comes back in a new session', { timeoutMs: 20000 }, async ($, on) => {
  engine(on)
  mock.clock(on, { now: NOW })
  const store = memStore(on)
  store.set('studies', ['bb 20 2', 'macd 12 26 9'])
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const listed = (await $.command.run(typed('lab-ind', 'list'))).text ?? ''
  expect(listed).toMatch(/On the chart: BB 20 2 · MACD 12 26 9\./)
})

test('Claude\'s chart tool switches coin and interval and paints; chart_read returns values and CSV', { timeoutMs: 20000 }, async ($, on) => {
  const w = engine(on)
  mock.clock(on, { now: NOW })
  memStore(on)
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const r = await $.tool.call({ tool: CHART_TOOL_NAME, coin: 'eth', interval: '4h', add: ['ema 20', 'momentum'] })
  const text = String(r.result ?? r.deny)
  expect(text).toMatch(/Added EMA 20 · RSI 14 · MACD 12 26 9\./)
  expect(text).toMatch(/Chart: ETH 4h/)
  expect(text).toMatch(/MACD 12 26 9: hist [-\d.]+ {2}MACD [-\d.]+ {2}avg 9 [-\d.]+/)
  expect(w.opens.length).toBeGreaterThan(0)
  const read = await $.tool.call({ tool: READ_TOOL_NAME, candles: 5 })
  const csv = String(read.result ?? read.deny).split('\n')
  const head = csv.find(l => l.startsWith('time_utc,'))
  expect(head).toBe('time_utc,open,high,low,close,volume,EMA 20,RSI 14,MACD 12 26 9 hist,MACD 12 26 9 MACD,MACD 12 26 9 avg 9')
  expect(csv.filter(l => /^\d{4}-\d\d-\d\dT/.test(l))).toHaveLength(5)
  const bad = await $.tool.call({ tool: CHART_TOOL_NAME, coin: 'NOPE' })
  expect(String(bad.result ?? bad.deny)).toMatch(/No Hyperliquid perp named NOPE; kept ETH\./)
})

test('/lab opens the chart with a short welcome; /lab help lists what the desk does', { timeoutMs: 20000 }, async ($, on) => {
  const w = engine(on)
  mock.clock(on, { now: NOW })
  memStore(on)
  const text = (await $.command.run(typed('lab', ''))).text ?? ''
  expect(text).toMatch(/^Lab desk is open: BTC 1 hour, live prices, read-only\./)
  // Short: a few lines, and one next step at the end.
  expect(text.split('\n').length).toBeLessThanOrEqual(8)
  // A new member is on the tour's first step (1.5.5): its ask is the one next step, and the prompt box's dim suggestion.
  expect(text.split('\n').at(-1)).toBe('Next: ask Claude "explain this chart"')
  expect(nextSuggestion(text)).toBe('explain this chart')
  expect(w.opens).toEqual(['lab-desk-chart'])
  // /lab help is the short card (five groups); /lab help all has every command and its words.
  const help = (await $.command.run(typed('lab', 'help'))).text ?? ''
  expect(help).toMatch(/^Lab desk · ask in plain words, or type a command\. READ-ONLY\.\n/)
  expect(help.split('\n').filter(l => l.startsWith('Next:')).length).toBe(1)
  const all = (await $.command.run(typed('lab', 'help all'))).text ?? ''
  expect(all).toMatch(/\/lab-ind ema 50, rsi/)
  expect(all.split('\n').filter(l => l.startsWith('Next:')).length).toBe(1)
})

test('preset chips under the chart add a set, light up, and take it off again', { timeoutMs: 20000 }, async ($, on) => {
  engine(on)
  mock.clock(on, { now: NOW })
  const store = memStore(on)
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const term = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await term.find({ type: 'Button', key: 'set-trend' }))?.props?.variant).toBe('secondary')
  await term.press({ key: 'set-momentum' })
  expect(store.get('studies')).toEqual(['rsi 14', 'macd 12 26 9'])
  expect((await term.find({ type: 'Button', key: 'set-momentum' }))?.props?.variant).toBe('primary')
  await term.press({ key: 'set-momentum' })
  expect(store.get('studies')).toEqual([])
  await term.unmount()
  // The desktop: one "Show on chart" picker; a set replaces what is on, Price only clears it.
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const show = async () => (await pane.find({ type: 'Select', key: 'show' }))?.props
  expect((await show())?.value).toBe('none')
  await pane.select({ key: 'show', value: 'momentum' })
  expect(store.get('studies')).toEqual(['rsi 14', 'macd 12 26 9'])
  expect((await show())?.value).toBe('momentum')
  const svg = String((await pane.find({ type: 'Svg' }))?.props?.source ?? '')
  expect(svg).toContain('RSI 14')
  await pane.select({ key: 'show', value: 'trend' })
  expect((await show())?.value).toBe('trend')
  expect(store.get('studies')).not.toContain('rsi 14')
  await $.command.run(typed('lab-ind', 'rsi'))
  // A mix of its own shows as such (by its names where the row has room for them: pd_pickers), and picking it again changes nothing.
  expect((await show())?.value).toBe('mine')
  expect(((await show())?.options as { value: string; label?: string }[]).at(-1)?.label).toMatch(/^Your own/)
  await pane.select({ key: 'show', value: 'none' })
  expect(store.get('studies')).toEqual([])
  await pane.unmount()
})

test('the desktop chart is drawn as wide as its pane, candles sized to it; zoom only in its chart bar', { timeoutMs: 20000 }, async ($, on) => {
  engine(on)
  mock.clock(on, { now: NOW })
  memStore(on)
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const term = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await term.find({ type: 'Button', key: 'zoom-in' })).toBeUndefined()
  await term.unmount()
  for (const cols of [100, 200, 50]) {
    const pane = await $.ui.mount({ ...PANE, surface: 'desktop', props: { ...PANE.props, bodyColumns: cols } })
    // The chart bar has − and +; the picture starts at the pane's own fit.
    expect(await pane.find({ type: 'Button', key: 'zoom-in' })).toBeDefined()
    const svg = String((await pane.find({ type: 'Svg' }))?.props?.source ?? '')
    const w = Math.round(cols * 7.7)
    expect(svg).toContain(`viewBox="0 0 ${w} `)
    // The fixture's 60 candles all show, each as wide as suits that width.
    expect(svg).toMatch(new RegExp(`class="hit" x="[\\d.]+" y="\\d+" width="${autoPitch(w)}"`))
    await pane.unmount()
  }
})

test('Explain chart fills the prompt with a plain question about what is painted', { timeoutMs: 20000 }, async ($, on) => {
  const w = engine(on)
  mock.clock(on, { now: NOW })
  memStore(on)
  await $.command.run(typed('lab-chart', 'ETH 4h'))
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await pane.press({ key: 'explain' })
  expect(w.fills.at(-1)).toBe('Explain my Lab desk chart, ETH 4 hours, in plain words: what the price has been doing lately. Then paint the indicators that fit it best.')
  await pane.unmount()
  await $.command.run(typed('lab-ind', 'ema 50, rsi'))
  const again = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await again.press({ key: 'explain' })
  expect(w.fills.at(-1)).toBe('Explain my Lab desk chart, ETH 4 hours, in plain words: what EMA 50 and RSI 14 show right now. Then add one indicator that would help and say why.')
  for (const f of w.fills) expect(f).not.toMatch(/\b(buy|sell|signals?|targets?|edge)\b/i)
  await again.unmount()
})

test('the VS Code and phone panes draw the new layout: pickers, the chart, the buttons', { timeoutMs: 20000 }, async ($, on) => {
  engine(on)
  mock.clock(on, { now: NOW })
  memStore(on)
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  for (const surface of ['vscode', 'mobile'] as const) {
    const pane = await $.ui.mount({ ...PANE, surface })
    expect(await pane.find({ type: 'Svg' })).toBeDefined()
    expect(await pane.find({ type: 'Select', key: 'interval' })).toBeDefined()
    expect(await pane.find({ type: 'Button', key: 'explain' })).toBeDefined()
    expect(await pane.find({ type: 'Text', text: /^BTC / })).toBeDefined()
    await pane.unmount()
  }
})

test('a button asks Claude in one press, as the person; words already typed stay in the box', { timeoutMs: 20000 }, async ($, on) => {
  const w = engine(on)
  mock.clock(on, { now: NOW })
  memStore(on)
  const sent: { text: string; asUser: boolean }[] = []
  on('prompt.submit', (_, e) => {
    sent.push({ text: e.text, asUser: e.origin?.kind === 'plugin' && e.origin.asUser === true })
    return { text: e.text }
  })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await pane.press({ key: 'explain' })
  await pane.press({ key: 'like' })
  expect(sent).toEqual([
    { text: 'Explain my Lab desk chart, BTC 1 hour, in plain words: what the price has been doing lately. Then paint the indicators that fit it best.', asUser: true },
    { text: "When did BTC 1 hour last look like it does now, and what came after? Use the Lab desk's history and tell me in plain words.", asUser: true },
  ])
  // Sent, so nothing went into the box.
  expect(w.fills).toEqual([])
  for (const s of sent) expect(s.text).not.toMatch(/\b(buy|sell|signals?|targets?|edge)\b/i)
  await pane.unmount()
})

test('where the app takes no prompt from a plugin, the question waits in the box after any typed words', { timeoutMs: 20000 }, async ($, on) => {
  const w = engine(on)
  mock.clock(on, { now: NOW })
  memStore(on)
  let draft = ''
  on('prompt.read', () => ({ value: { text: draft, cursor: draft.length } }))
  on('prompt.submit', () => ({ drop: 'a dialog is open' }))
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await pane.press({ key: 'explain' })
  expect(w.fills.at(-1)).toMatch(/^Explain my Lab desk chart/)
  draft = 'my own words'
  await pane.press({ key: 'explain' })
  expect(w.fills.at(-1)).toMatch(/^\n\nExplain my Lab desk chart/)
  await pane.unmount()
})

test('Practice on a chart with too few candles says why nothing changed', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(20) })
  mock.clock(on, { now: NOW })
  memStore(on)
  const toasts: string[] = []
  on('ui.toast', (_, e) => (toasts.push(String((e as { text?: unknown }).text ?? '')), { value: undefined }))
  await $.command.run(typed('lab-chart', 'BTC 1w'))
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await pane.press({ key: 'replay' })
  expect(toasts.at(-1)).toMatch(/^Practice needs at least 30 candles/)
  // Still live: the Practice button is there, not Next candle.
  expect(await pane.find({ type: 'Button', key: 'replay-next' })).toBeUndefined()
  await pane.unmount()
})

test('with only painted lines on the chart, Explain asks about the price, never "what  show"', { timeoutMs: 20000 }, async ($, on) => {
  engine(on)
  mock.clock(on, { now: NOW })
  memStore(on)
  const sent: string[] = []
  on('prompt.submit', (_, e) => (sent.push(e.text), { text: e.text }))
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  await $.tool.call({ tool: CHART_TOOL_NAME, layers: [{ name: 'my line', values: [1, 2, 3] }] } as never)
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await pane.press({ key: 'explain' })
  expect(sent.at(-1)).toMatch(/what the price has been doing lately/)
  await pane.unmount()
})

test('Test an idea asks Claude for three simple ideas on this chart, then the honest test; the tour is no button, it is /lab tour', { timeoutMs: 20000 }, async ($, on) => {
  engine(on)
  mock.clock(on, { now: NOW })
  memStore(on)
  const sent: string[] = []
  on('prompt.submit', (_, e) => (sent.push(e.text), { text: e.text }))
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await pane.find({ type: 'Button', key: 'tour' })).toBeUndefined()
  await pane.press({ key: 'test' })
  expect(sent.at(-1)).toMatch(/^Suggest three simple ideas I could test on my Lab desk chart \(BTC .+\).+unseen part first and the luck line word for word/)
  expect(sent.at(-1)).not.toMatch(/\b(buy|sell|signals?|targets?|edge)\b|expected move/i)
  await pane.unmount()
})
