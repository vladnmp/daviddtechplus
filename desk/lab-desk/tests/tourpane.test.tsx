// The tour card in the pane (1.5.5): one state with the typed tour and the member's AI. The card's words and the one
// white button follow the step and what is on screen; the terminal shows the same step in one row with its keys.

import { expect, mock, test } from 'claude-code/testing'

import type { On } from 'claude-code'

import { CHART_TOOL_NAME } from '../hooks/register'
import { TOUR, TOUR_DONE, TOUR_TEST_ASK, tourOnPane, tourTermForms, tourTitle } from '../hooks/tour'
import { NOW, PANE, candlesFixture, engine, typed } from './fixtures'

function memStore(on: On, start: Record<string, unknown> = {}): Map<string, unknown> {
  const m = new Map<string, unknown>(Object.entries(start))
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

const banned = /\b(buy|sell|signals?|targets?|edge|expected move)\b/i
type Pane = { findAll: (q: { type: string }) => Promise<{ props?: Record<string, unknown> }[]> }
const whiteOf = async (pane: Pane) => (await pane.findAll({ type: 'Button' })).filter(b => b.props?.variant === 'primary').map(b => String(b.props?.label))

test('the card\'s words: a heading per step, step 2 follows the game, steps 1 and 3 wait for the live chart, none looking back', () => {
  expect([1, 2, 3].map(tourTitle)).toEqual(['Tour · 1 of 3 · Explain', 'Tour · 2 of 3 · Practice', 'Tour · 3 of 3 · Test'])
  expect(tourTitle(0)).toBe('')
  const live = { isPractice: false, isGuessed: false, isBack: false }
  expect(tourOnPane(1, live)).toEqual({ step: 1, text: TOUR[0]?.card, isBackWhite: false })
  expect(tourOnPane(2, { ...live, isPractice: true })).toEqual({ step: 2, text: 'Guess Higher or Lower for the next candle.', isBackWhite: false })
  expect(tourOnPane(2, { ...live, isPractice: true, isGuessed: true })).toEqual({ step: 2, text: 'Press Back to live, or guess again.', isBackWhite: true })
  for (const step of [1, 3]) expect(tourOnPane(step, { ...live, isPractice: true }).step).toBe(0)
  for (const step of [1, 2, 3]) expect(tourOnPane(step, { ...live, isBack: true })).toEqual({ step: 0, text: null, isBackWhite: false })
  expect(tourOnPane(0, live).step).toBe(0)
  // The terminal's row names keys that exist there, longest form first; the shortest fits a 41-column pane beside Skip.
  for (const step of [1, 2, 3]) {
    for (const at of [{ isPractice: false, isGuessed: false }, { isPractice: true, isGuessed: false }, { isPractice: true, isGuessed: true }]) {
      const forms = tourTermForms(step, at)
      expect(forms.length).toBeGreaterThan(1)
      expect((forms.at(-1) ?? '').length).toBeLessThanOrEqual(32)
      for (const f of forms) expect(f).not.toMatch(banned)
    }
  }
  expect(tourTermForms(2, { isPractice: true, isGuessed: true })[0]).toBe('Tour 2 of 3 · press x for Back to live, or guess again.')
  for (const s of TOUR) expect(s.card).not.toMatch(banned)
})

test('desktop: typed, pressed or asked, the card moves; the white button follows it; the first test says Tour done once', { timeoutMs: 60_000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(400) })
  mock.clock(on, { now: NOW })
  const store = memStore(on)
  const asked: string[] = []
  on('prompt.submit', (_, e) => (asked.push(e.text), { text: e.text }))
  on('ui.toast', () => ({ value: undefined }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const white = () => whiteOf(pane)
  const has = async (text: string) => !!(await pane.find({ type: 'Text', text }))
  expect(await has('Tour · 1 of 3 · Explain')).toBe(true)
  expect(await white()).toEqual(['Explain this chart'])
  // A typed step ticks the card (one state): "explain this chart" in the chat.
  await $.prompt.submit({ text: 'explain this chart', origin: { kind: 'composer' }, wait: false } as never)
  expect(await has('Tour · 2 of 3 · Practice')).toBe(true)
  expect(await white()).toEqual(['Practice'])
  // Practice typed: the card goes on with the game, the guess pair white, then Back to live once a guess is in.
  await $.command.run(typed('lab-chart', 'practice 20'))
  expect(await has('Guess Higher or Lower for the next candle.')).toBe(true)
  expect(await white()).toEqual(['Higher ▲', 'Lower ▼'])
  await pane.press({ key: 'guess-up' })
  expect(await has('Press Back to live, or guess again.')).toBe(true)
  expect(await white()).toEqual(['Back to live'])
  await pane.press({ key: 'replay-off' })
  expect(await has('Tour · 3 of 3 · Test')).toBe(true)
  expect(await white()).toEqual(['Test an idea'])
  // Step 3's card is for the live chart only: practice hides it, Back to live brings it back.
  await $.command.run(typed('lab-chart', 'practice 20'))
  expect(await pane.find({ type: 'Box', key: 'guide' })).toBeFalsy()
  expect(await white()).toEqual(['Higher ▲', 'Lower ▼'])
  await $.command.run(typed('lab-chart', 'practice off'))
  expect(await has('Tour · 3 of 3 · Test')).toBe(true)
  // Looking back the card steps aside and Now is the white button; Test an idea still asks for the starter test.
  await pane.press({ key: 'earlier' })
  expect(await pane.find({ type: 'Box', key: 'guide' })).toBeFalsy()
  expect(await white()).toEqual(['Now'])
  await pane.press({ key: 'test' })
  expect(asked.at(-1)).toBe(TOUR_TEST_ASK)
  await pane.press({ key: 'now' })
  expect(await has('Tour · 3 of 3 · Test')).toBe(true)
  // The first test ends the tour: one calm line on the card, with Close, wherever the test puts the chart.
  await $.command.run(typed('lab-test', 'rsi < 35 hold 24 stop 2% take profit 3%'))
  expect(store.get('tourStep')).toBe(0)
  expect(await has(TOUR_DONE)).toBe(true)
  expect((await pane.find({ type: 'Button', key: 'guide-skip' }))?.props?.label).toBe('Close')
  await pane.press({ key: 'guide-skip' })
  expect(await pane.find({ type: 'Box', key: 'guide' })).toBeFalsy()
  expect(await has(TOUR_DONE)).toBe(false)
  await pane.unmount()
  // A later session: no card, no Tour done; the return line instead, the words /lab says, and the render writes nothing.
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const before = JSON.stringify([...store.entries()])
  const later = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await later.find({ type: 'Box', key: 'guide' })).toBeFalsy()
  const back = await later.find({ type: 'Text', text: /^Since last time: / })
  expect(back?.text).toMatch(/^Since last time: last test BTC 1h: rsi < 35 hold 24 stop 2% take profit 3% \(1 try there so far\)\.$/)
  expect(back?.props?.dimColor).toBe(true)
  expect(JSON.stringify([...store.entries()])).toBe(before)
  await later.unmount()
  for (const t of asked) expect(t).not.toMatch(banned)
})

test('terminal: the same step in one row with the keys that work there; Explain chart ticks it; the row is counted; Skip ends it', { timeoutMs: 60_000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(120) })
  mock.clock(on, { now: NOW })
  const store = memStore(on)
  on('prompt.submit', (_, e) => ({ text: e.text }))
  on('ui.toast', () => ({ value: undefined }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const term = await $.ui.mount({ ...PANE, surface: 'terminal', props: { ...PANE.props, bodyColumns: 120, scroll: { offset: 0, bodyRows: 40 } } })
  const row = async () => (await term.find({ type: 'Text', text: /^Tour \d/ }))?.text ?? null
  const variant = async (key: string) => (await term.find({ type: 'Button', key }))?.props?.variant
  expect(await row()).toBe('Tour 1 of 3 · type: explain this chart.')
  expect(await variant('explain')).toBe('primary')
  // The terminal's Explain chart ticks the step, as the desktop's button does.
  await term.press({ key: 'explain' })
  expect(store.get('tourStep')).toBe(2)
  expect(await row()).toBe('Tour 2 of 3 · press r for Practice (Replay), guess with u or d, then x for Back to live.')
  expect(await variant('replay')).toBe('primary')
  await term.press({ key: 'replay' })
  expect(await row()).toBe('Tour 2 of 3 · guess with u (Higher) or d (Lower).')
  expect(await variant('guess-up')).toBe('primary')
  await term.press({ key: 'guess-up' })
  expect(await row()).toBe('Tour 2 of 3 · press x for Back to live, or guess again.')
  expect([await variant('guess-up'), await variant('replay-off')]).toEqual([undefined, 'primary'])
  await term.press({ key: 'replay-off' })
  expect(store.get('tourStep')).toBe(3)
  expect(await row()).toBe('Tour 3 of 3 · ask Claude for your first test. Each different test is counted, so luck is judged fairly.')
  // The row is counted: Skip gives its row back to the chart.
  const rowsWith = Number((await term.find({ type: 'Raster' }))?.props?.rows ?? 0)
  await term.unmount()
  // A narrow terminal says the step in fewer words.
  const narrow = await $.ui.mount({ ...PANE, surface: 'terminal', props: { ...PANE.props, bodyColumns: 60, scroll: { offset: 0, bodyRows: 40 } } })
  // Down to 60 columns it still says the tests are counted, and why (fix 2b: owner rule 4).
  expect((await narrow.find({ type: 'Text', text: /^Tour \d/ }))?.text).toBe('Tour 3/3 · ask Claude; tests counted to judge luck')
  await narrow.unmount()
  const again = await $.ui.mount({ ...PANE, surface: 'terminal', props: { ...PANE.props, bodyColumns: 120, scroll: { offset: 0, bodyRows: 40 } } })
  await again.press({ key: 'guide-skip' })
  expect(store.get('tourStep')).toBe(0)
  expect(await again.find({ type: 'Text', text: /^Tour \d/ })).toBeFalsy()
  expect(Number((await again.find({ type: 'Raster' }))?.props?.rows ?? 0)).toBe(rowsWith + 1)
  await again.unmount()
})

test('the return line: once a session from the store, on both surfaces, stepping aside in a cramped terminal; the AI takes it off', { timeoutMs: 60_000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(400) })
  mock.clock(on, { now: NOW })
  const store = memStore(on, { tourStep: 0, lastVisit: { at: NOW - 3_600_000, coin: 'BTC', tf: '1h', test: 'rsi < 30 hold 12', testOn: 'BTC 1h' }, triesTotal: { 'BTC 1h': 2 } })
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const line = 'Since last time: last test BTC 1h: rsi < 30 hold 12 (2 tries there so far).'
  // The words come from the store only, read at the session's start; showing them writes nothing.
  const before = JSON.stringify([...store.entries()])
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect((await pane.find({ type: 'Text', text: /^Since last time: / }))?.text).toBe(line)
  expect(await pane.find({ type: 'Box', key: 'guide' })).toBeFalsy()
  expect(JSON.stringify([...store.entries()])).toBe(before)
  // Practice is about the game: the line waits for the live chart.
  await $.command.run(typed('lab-chart', 'practice 20'))
  expect(await pane.find({ type: 'Text', text: /^Since last time: / })).toBeFalsy()
  await $.command.run(typed('lab-chart', 'practice off'))
  expect((await pane.find({ type: 'Text', text: /^Since last time: / }))?.text).toBe(line)
  await pane.unmount()
  const term = await $.ui.mount({ ...PANE, surface: 'terminal', props: { ...PANE.props, bodyColumns: 120, scroll: { offset: 0, bodyRows: 40 } } })
  expect((await term.find({ type: 'Text', text: /^Since last time: / }))?.text).toBe(line)
  await term.unmount()
  const cramped = await $.ui.mount({ ...PANE, surface: 'terminal', props: { ...PANE.props, bodyColumns: 120, scroll: { offset: 0, bodyRows: 22 } } })
  expect(await cramped.find({ type: 'Text', text: /^Since last time: / })).toBeFalsy()
  await cramped.unmount()
  // The same words /lab says (its session-start read changed nothing).
  expect(String((await $.command.run(typed('lab', ''))).text ?? '')).toContain(line)
  // The member's AI: the chart tool's tour "off" takes the pane's line off, as the card's Close does, and says so.
  const r = await $.tool.call({ tool: CHART_TOOL_NAME, tour: 'off' } as never)
  expect(String((r as { result?: unknown }).result ?? '')).toContain('The pane\'s "Since last time" line is closed')
  const after = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await after.find({ type: 'Text', text: /^Since last time: / })).toBeFalsy()
  await after.unmount()
  // A new session brings it back; a test run in it makes it out of date, so it goes.
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const next = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await next.find({ type: 'Text', text: /^Since last time: / })).toBeTruthy()
  const ran = String((await $.command.run(typed('lab-test', 'rsi < 30 hold 12'))).text ?? '')
  expect(ran).toMatch(/unseen part/i)
  expect(await next.find({ type: 'Text', text: /^Since last time: / })).toBeFalsy()
  expect(await next.find({ type: 'Box', key: 'guide' })).toBeFalsy()
  await next.unmount()
})

test('the terminal turns compact at the same height with or without the return line; the line steps aside first', { timeoutMs: 120_000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(400) })
  mock.clock(on, { now: NOW })
  const store = memStore(on, { tourStep: 0 })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  /** For each pane height: whether the set chips (full layout) and the return line show. */
  const sweep = async () => {
    const seen: { rows: number; chips: boolean; line: boolean }[] = []
    for (let rows = 16; rows <= 40; rows++) {
      const m = await $.ui.mount({ ...PANE, surface: 'terminal', props: { ...PANE.props, bodyColumns: 120, scroll: { offset: 0, bodyRows: rows } } })
      seen.push({ rows, chips: !!(await m.find({ type: 'Box', key: 'sets' })), line: !!(await m.find({ type: 'Text', text: /^Since last time: / })) })
      await m.unmount()
    }
    return seen
  }
  const without = await sweep()
  expect(without.some(x => x.line)).toBe(false)
  store.set('lastVisit', { at: NOW - 3_600_000, coin: 'BTC', tf: '1h', test: 'rsi < 30 hold 12', testOn: 'BTC 1h' })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const withLine = await sweep()
  const firstFull = (xs: { chips: boolean }[]) => xs.findIndex(x => x.chips)
  expect(firstFull(without)).toBeGreaterThan(0)
  expect(firstFull(withLine)).toBe(firstFull(without))
  // At the first full height the line has no room and steps aside; one row more and it shows. Never in compact.
  expect(withLine[firstFull(withLine)]?.line).toBe(false)
  expect(withLine[firstFull(withLine) + 1]?.line).toBe(true)
  for (const x of withLine) if (x.line) expect(x.chips).toBe(true)
})

test('Tour done: typed /lab tour off takes it off; a later test does not bring it back; a restarted tour ends without it', { timeoutMs: 60_000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(400) })
  mock.clock(on, { now: NOW })
  const store = memStore(on, { tourStep: 3 })
  on('prompt.submit', (_, e) => ({ text: e.text }))
  on('ui.toast', () => ({ value: undefined }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  await $.command.run(typed('lab-test', 'rsi < 35 hold 24'))
  expect(store.get('tourStep')).toBe(0)
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await pane.find({ type: 'Text', text: TOUR_DONE })).toBeTruthy()
  await $.command.run(typed('lab', 'tour off'))
  expect(await pane.find({ type: 'Text', text: TOUR_DONE })).toBeFalsy()
  expect(await pane.find({ type: 'Box', key: 'guide' })).toBeFalsy()
  // With the tour off, a test says no Tour done.
  await $.command.run(typed('lab-test', 'rsi < 30 hold 12'))
  expect(await pane.find({ type: 'Text', text: TOUR_DONE })).toBeFalsy()
  // Tour done, then /lab tour: the card at step 1 and no Tour done; Skip leaves neither.
  await $.command.run(typed('lab', 'tour off'))
  await $.command.run(typed('lab', 'tour'))
  expect(store.get('tourStep')).toBe(1)
  expect(await pane.find({ type: 'Text', text: 'Tour · 1 of 3 · Explain' })).toBeTruthy()
  await pane.press({ key: 'guide-skip' })
  expect(store.get('tourStep')).toBe(0)
  expect(await pane.find({ type: 'Box', key: 'guide' })).toBeFalsy()
  expect(await pane.find({ type: 'Text', text: TOUR_DONE })).toBeFalsy()
  await pane.unmount()
})

test('a restarted tour after Tour done: its card replaces the line, and Skip does not bring Tour done back', { timeoutMs: 60_000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(400) })
  mock.clock(on, { now: NOW })
  const store = memStore(on, { tourStep: 3 })
  on('prompt.submit', (_, e) => ({ text: e.text }))
  on('ui.toast', () => ({ value: undefined }))
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  await $.command.run(typed('lab-test', 'rsi < 35 hold 24'))
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await pane.find({ type: 'Text', text: TOUR_DONE })).toBeTruthy()
  await $.tool.call({ tool: CHART_TOOL_NAME, tour: 'start' } as never)
  expect(store.get('tourStep')).toBe(1)
  expect(await pane.find({ type: 'Text', text: TOUR_DONE })).toBeFalsy()
  expect(await pane.find({ type: 'Text', text: 'Tour · 1 of 3 · Explain' })).toBeTruthy()
  await pane.press({ key: 'guide-skip' })
  expect(await pane.find({ type: 'Box', key: 'guide' })).toBeFalsy()
  expect(await pane.find({ type: 'Text', text: TOUR_DONE })).toBeFalsy()
  await pane.unmount()
})

test('a narrow desktop pane counts the card in practice too: Skip gives the chart its room back', { timeoutMs: 60_000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(120) })
  mock.clock(on, { now: NOW })
  memStore(on)
  on('ui.toast', () => ({ value: undefined }))
  on('prompt.submit', (_, e) => ({ text: e.text }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  await $.prompt.submit({ text: 'explain this chart', origin: { kind: 'composer' }, wait: false } as never)
  await $.command.run(typed('lab-chart', 'practice 20'))
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop', props: { ...PANE.props, bodyColumns: 42, scroll: { offset: 0, bodyRows: 35 } } })
  const svgH = async () => Number(/viewBox="0 0 [\d.]+ ([\d.]+)"/.exec(String((await pane.find({ type: 'Svg' }))?.props?.source ?? ''))?.[1] ?? 0)
  expect(await pane.find({ type: 'Text', text: 'Tour · 2 of 3 · Practice' })).toBeTruthy()
  const withCard = await svgH()
  await pane.press({ key: 'guide-skip' })
  const without = await svgH()
  // The card: its outline, heading row with Skip, one line of words and the gap under it.
  expect(without - withCard).toBeGreaterThanOrEqual(80)
  await pane.unmount()
})
