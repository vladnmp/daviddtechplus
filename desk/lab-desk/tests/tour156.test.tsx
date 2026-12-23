// 1.5.6, A1 (settled by the owner): a tour step can be skipped. The chart tool's tour: "next" and typed /lab tour next
// (and /lab guide next) are one move: 1 goes to 2, 2 to 3, 3 stays, off stays off. The reply names the skipped step and
// how to do it later. The card keeps its one button, Skip, which ends the tour.

import { expect, mock, test } from 'claude-code/testing'

import type { On } from 'claude-code'

import { CHART_TOOL_NAME, warmSettled } from '../hooks/register'
import { STARTER_ASK, TOUR_DONE, nextSuggestion, tourAiLine, tourSkipAi, tourSkipText, tourText } from '../hooks/tour'
import { NOW, PANE, candlesFixture, engine, typed } from './fixtures'

function memStore(on: On, start: Record<string, unknown> = {}): { m: Map<string, unknown>; sets: string[] } {
  const m = new Map<string, unknown>(Object.entries(start))
  const sets: string[] = []
  on('store.get', (_, e) => ({ value: m.get(e.key) }))
  on('store.set', (_, e) => {
    sets.push(e.key)
    m.set(e.key, e.value)
    return { value: undefined }
  })
  on('store.delete', (_, e) => {
    m.delete(e.key)
    return { value: undefined }
  })
  on('store.keys', () => ({ value: [...m.keys()] }))
  return { m, sets }
}

const BANNED = /\b(buy|sell|signals?|targets?|edge|expected move)\b/i
/** Writes of the tour's own keys since `from`. */
const tourSets = (sets: string[], from: number) => sets.slice(from).filter(k => k === 'tourStep' || k === 'guideDone')
const tool = async ($: { tool: { call: (i: never) => Promise<{ result?: unknown; deny?: unknown }> } }, input: Record<string, unknown>) => {
  const r = await $.tool.call({ tool: CHART_TOOL_NAME, ...input } as never)
  return String(r.result ?? r.deny ?? '')
}

const SKIP_1 = 'Step 1 (Explain) skipped. You can do it any time: ask Claude "explain this chart".\nTour 2 of 3: press Practice and guess Higher or Lower for the next candle, then press Back to live.\nNext: /lab-chart practice'
const SKIP_2 = `Step 2 (Practice) skipped. You can do it any time: /lab-chart practice.\nTour 3 of 3: your first test, on BTC 1h. Each different test is counted, so luck is judged fairly.\nNext: ask Claude "${STARTER_ASK}"`
const LAST = `Step 3 (Test) is the last step. It ends when your first test runs; /lab tour off ends the tour now.\nNext: ask Claude "${STARTER_ASK}"`
const OFF = 'The tour is off. /lab tour starts it.\nNext: /lab tour'

test('settled: the skip words, for the member and for their AI, are the plan\'s; one Next each that runs as typed', () => {
  expect(tourSkipText(1)).toBe(SKIP_1)
  expect(tourSkipText(2)).toBe(SKIP_2)
  expect(tourSkipText(3)).toBe(LAST)
  expect(tourSkipText(0)).toBe(OFF)
  // Lines 2 and 3 are the step's own tourText, in a terminal too.
  expect(tourSkipText(1, true)).toBe(`Step 1 (Explain) skipped. You can do it any time: ask Claude "explain this chart".\n${tourText(2, true)}`)
  expect(tourSkipText(1, true)).toContain('press r for Practice (Replay)')
  for (const t of [SKIP_1, SKIP_2, LAST, OFF]) {
    expect(t).not.toMatch(BANNED)
    expect(t.split('Next: ')).toHaveLength(2)
    // Bare: nothing after the command, or the whole quoted ask.
    const tail = t.slice(t.lastIndexOf('Next: ') + 6)
    expect(tail.startsWith('ask Claude "') ? `ask Claude "${nextSuggestion(t)}"` : nextSuggestion(t)).toBe(tail)
  }
  expect(tourSkipAi(1)).toBe(`Skipped step 1 of 3 (Explain); the member can still do it any time: ask Claude "explain this chart". Tell them so in one line. ${tourAiLine(2)}`)
  expect(tourSkipAi(2)).toBe(`Skipped step 2 of 3 (Practice); the member can still do it any time: /lab-chart practice. Tell them so in one line. ${tourAiLine(3)}`)
  expect(tourSkipAi(3)).toBe(`Step 3 of 3 (Test) is the last step: it ends when the first test runs; tour: "off" ends the tour now. ${tourAiLine(3)}`)
  expect(tourSkipAi(0)).toBe('')
  // Step 1's line tells the AI how a step is skipped; the later steps do not repeat it.
  expect(tourAiLine(1)).toMatch(/Their next step: ask Claude "explain this chart"\. If they ask to skip a step, call tour: "next"\.$/)
  expect(tourAiLine(2)).not.toMatch(/skip/)
  expect(tourAiLine(3)).not.toMatch(/skip/)
  for (const n of [1, 2, 3]) expect(tourSkipAi(n)).not.toMatch(BANNED)
})

test('settled: the tool\'s tour: "next" skips step 1, then 2, stays on 3, and never says Tour done', { timeoutMs: 60_000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(120) })
  mock.clock(on, { now: NOW })
  const { m: store, sets } = memStore(on)
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  on('ui.toast', () => ({ value: undefined }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const has = async (text: string) => !!(await pane.find({ type: 'Text', text }))
  expect(await has('Tour · 1 of 3 · Explain')).toBe(true)
  expect(store.get('tourStep')).toBe(1)
  const one = await tool($, { tour: 'next' })
  expect(one.startsWith(tourSkipAi(1))).toBe(true)
  // The reply says what the chart now shows.
  expect(one).toMatch(/\nChart: BTC 1h, /)
  expect(store.get('tourStep')).toBe(2)
  expect(await has('Tour · 2 of 3 · Practice')).toBe(true)
  const two = await tool($, { tour: 'next' })
  expect(two.startsWith(tourSkipAi(2))).toBe(true)
  expect(two).toContain('Say that to them in one line before you run it.')
  expect(store.get('tourStep')).toBe(3)
  expect(await has('Tour · 3 of 3 · Test')).toBe(true)
  // The last step stays, says so, and writes nothing of the tour.
  const at = sets.length
  const three = await tool($, { tour: 'next' })
  expect(three.startsWith(tourSkipAi(3))).toBe(true)
  expect(tourSets(sets, at)).toEqual([])
  expect(store.get('tourStep')).toBe(3)
  expect(store.get('guideDone')).toBeUndefined()
  expect(await has('Tour · 3 of 3 · Test')).toBe(true)
  // No Tour done on the way, and each reply says the step once.
  expect(await has(TOUR_DONE)).toBe(false)
  for (const t of [one, two, three]) {
    expect(t).not.toMatch(/Tour done|Tour: done/)
    expect(t.split('is open for the member').length).toBe(2)
    expect(t).not.toMatch(BANNED)
  }
  // The card still has one button, Skip.
  expect((await pane.find({ type: 'Button', key: 'guide-skip' }))?.props?.label).toBe('Skip')
  expect(await pane.find({ type: 'Button', key: 'guide-next' })).toBeFalsy()
  await pane.unmount()
})

test('settled: with the tour off, tour: "next" and /lab tour next say so and write nothing', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(120) })
  mock.clock(on, { now: NOW })
  const { m: store, sets } = memStore(on, { tourStep: 0, watch: ['BTC'] })
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const at = sets.length
  // No chart is open: neither opens one.
  const said = await tool($, { tour: 'next' })
  expect(said).toMatch(/^The tour is off; \/lab tour \(or tour: "start"\) starts it\./)
  expect(said).not.toMatch(/\nChart: /)
  expect((await $.command.run(typed('lab', 'tour next'))).text).toBe(OFF)
  expect((await $.command.run(typed('lab', 'guide next'))).text).toBe(OFF)
  expect(tourSets(sets, at)).toEqual([])
  expect(store.get('tourStep')).toBe(0)
  expect(store.get('lastVisit')).toBeUndefined()
  // Its Next starts the tour.
  expect((await $.command.run(typed('lab', 'tour'))).text ?? '').toMatch(/\nTour 1 of 3: /)
  expect(store.get('tourStep')).toBe(1)
})

test('settled: typed /lab tour next and /lab guide next give the same steps and move the pane card', { timeoutMs: 60_000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(120) })
  mock.clock(on, { now: NOW })
  const { m: store, sets } = memStore(on)
  on('ui.toast', () => ({ value: undefined }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const has = async (text: string) => !!(await pane.find({ type: 'Text', text }))
  expect(await has('Tour · 1 of 3 · Explain')).toBe(true)
  expect((await $.command.run(typed('lab', 'tour next'))).text).toBe(SKIP_1)
  expect(store.get('tourStep')).toBe(2)
  expect(await has('Tour · 2 of 3 · Practice')).toBe(true)
  expect((await $.command.run(typed('lab', 'Guide  Next'))).text).toBe(SKIP_2)
  expect(store.get('tourStep')).toBe(3)
  expect(await has('Tour · 3 of 3 · Test')).toBe(true)
  const at = sets.length
  expect((await $.command.run(typed('lab', 'tour next'))).text).toBe(LAST)
  expect(tourSets(sets, at)).toEqual([])
  expect(store.get('tourStep')).toBe(3)
  expect(await has(TOUR_DONE)).toBe(false)
  // The replies after it say no second tour step (the skip was said in its own reply).
  expect((await $.command.run(typed('lab-ind', 'ema 20'))).text ?? '').not.toMatch(/Tour \d/)
  expect((await pane.find({ type: 'Button', key: 'guide-skip' }))?.props?.label).toBe('Skip')
  await pane.unmount()
})

test('settled: in a terminal the typed skip names the keys of the step it opens', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(120) })
  mock.clock(on, { now: NOW })
  memStore(on)
  on('session.surfaces', () => ({ value: ['terminal'] }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  expect((await $.command.run(typed('lab', 'tour next'))).text).toBe(tourSkipText(1, true))
})

test('settled: a skipped step done later never moves the tour back; practice then still moves it on', { timeoutMs: 60_000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(120) })
  mock.clock(on, { now: NOW })
  const { m: store } = memStore(on)
  on('prompt.submit', (_, e) => ({ text: e.text }))
  on('ui.toast', () => ({ value: undefined }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await $.command.run(typed('lab', 'tour next'))
  expect(store.get('tourStep')).toBe(2)
  // Explain, the skipped step, typed and pressed: still step 2.
  await $.prompt.submit({ text: 'explain this chart', origin: { kind: 'composer' }, wait: false } as never)
  expect(store.get('tourStep')).toBe(2)
  await pane.press({ key: 'explain' })
  expect(store.get('tourStep')).toBe(2)
  expect(await pane.find({ type: 'Text', text: 'Tour · 2 of 3 · Practice' })).toBeTruthy()
  // Step 2 done the usual way moves on to 3.
  await pane.press({ key: 'replay' })
  await pane.press({ key: 'guess-up' })
  await pane.press({ key: 'replay-off' })
  expect(store.get('tourStep')).toBe(3)
  // Skipping past both, then explaining: still step 3.
  await $.prompt.submit({ text: 'explain this chart', origin: { kind: 'composer' }, wait: false } as never)
  expect(store.get('tourStep')).toBe(3)
  await pane.unmount()
})

test('settled: skip to step 3, then the first test says Tour done; skipped steps do not block the end', { timeoutMs: 60_000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(400) })
  mock.clock(on, { now: NOW })
  const { m: store } = memStore(on)
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  on('ui.toast', () => ({ value: undefined }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab', ''))
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await tool($, { tour: 'next' })
  expect((await $.command.run(typed('lab', 'tour next'))).text).toBe(SKIP_2)
  expect(store.get('tourStep')).toBe(3)
  await warmSettled()
  const ran = (await $.command.run(typed('lab-test', 'rsi < 35 hold 24 stop 2% take profit 3%'))).text ?? ''
  expect(ran).toMatch(/\nTour done\. You ran your first test\.\nNext: /)
  expect(store.get('tourStep')).toBe(0)
  expect(await pane.find({ type: 'Text', text: TOUR_DONE })).toBeTruthy()
  await pane.unmount()
})

test('settled: a new session keeps the skipped-to step', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(120) })
  mock.clock(on, { now: NOW })
  const { m: store } = memStore(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  await $.command.run(typed('lab', 'tour next'))
  expect(store.get('tourStep')).toBe(2)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const again = (await $.command.run(typed('lab', ''))).text ?? ''
  expect(again).toMatch(/\nTour 2 of 3: press Practice and guess Higher or Lower/)
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await pane.find({ type: 'Text', text: 'Tour · 2 of 3 · Practice' })).toBeTruthy()
  expect(store.get('tourStep')).toBe(2)
  await pane.unmount()
})

test('settled: /lab tour skip and the tool\'s tour: "skip" still end the tour; the card\'s one button is Skip', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(120) })
  mock.clock(on, { now: NOW })
  const { m: store } = memStore(on)
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  on('ui.toast', () => ({ value: undefined }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const guide = await pane.find({ type: 'Box', key: 'guide' })
  expect(guide).toBeTruthy()
  expect((await pane.find({ type: 'Button', key: 'guide-skip' }))?.props?.label).toBe('Skip')
  for (const key of ['guide-next', 'guide-done', 'guide-back']) expect(await pane.find({ type: 'Button', key })).toBeFalsy()
  expect((await $.command.run(typed('lab', 'tour skip'))).text).toBe('Tour off. /lab tour starts it again.\nNext: /lab help')
  expect(store.get('tourStep')).toBe(0)
  expect(store.get('guideDone')).toBe(true)
  expect(await pane.find({ type: 'Box', key: 'guide' })).toBeFalsy()
  // Started again and ended by the tool's skip.
  await $.command.run(typed('lab', 'tour'))
  expect(store.get('tourStep')).toBe(1)
  expect(await tool($, { tour: 'skip' })).toMatch(/^Tour off for good; \/lab tour starts it again\./)
  expect(store.get('tourStep')).toBe(0)
  await pane.unmount()
})

test('settled: the chart tool\'s tour field says next skips a step', { timeoutMs: 20000 }, async ($, on) => {
  engine(on)
  mock.clock(on, { now: NOW })
  let words = ''
  on('tool.register', (_, e) => {
    if (e.name === 'chart') words = String((e as unknown as { inputSchema: { properties: { tour: { description: string } } } }).inputSchema.properties.tour.description)
    return { value: { tool: `mcp__lab-desk__${e.name}` } }
  })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  expect(words).toBe('The tour (/lab tour): start (or guide) opens it on BTC 1h, next skips a step, off or skip ends it')
})
