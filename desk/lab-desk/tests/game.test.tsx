// The practice game (Higher or Lower, with a score), the first-run guide in the pane, and the at-a-glance tiles.

import { expect, mock, test } from 'claude-code/testing'

import type { On } from 'claude-code'

import { glanceOf } from '../hooks/glance'
import type { Candle } from '../types'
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

const HOUR = 3_600_000
const BANNED = /\b(buy|sell|signals?|targets?|edge)\b|expected move/i
/** Candles whose closes follow `close(i)`, an hour apart. */
type Found = { find: (q: { type: string; key?: string; text?: RegExp | string }) => Promise<{ text?: string; props?: Record<string, unknown> } | undefined> }
/** The three readings as the wide pane shows them: one Text each ("Trend Down ▼"), in the row keyed "tiles". */
const readingsOf = async (pane: Found): Promise<string[]> =>
  Promise.all(['Trend', 'Mood', 'Range'].map(async w => (await pane.find({ type: 'Text', text: new RegExp(`^${w} .+$`) }))?.text ?? ''))
const series = (n: number, close: (i: number) => number): Candle[] =>
  Array.from({ length: n }, (_, i) => {
    const c = close(i)
    return { t: NOW - (n - i) * HOUR, o: c, h: c + 5, l: c - 5, c, v: 1 }
  })

test('the tiles say the chart in plain words: up, down and sideways', () => {
  expect(glanceOf(series(59, i => 100 + i))).toBeNull()
  const up = glanceOf(series(120, i => 100 + i + (i % 2 === 0 ? 0.5 : 0)))
  expect(up?.map(t => t.value)).toEqual(['Up ▲', expect.stringMatching(/^Very strong \(RSI \d+\)$/), 'In the top third'])
  expect(up?.[0]?.tone).toBe('success')
  expect(up?.[1]?.tone).toBe('warning')
  const down = glanceOf(series(120, i => 300 - i - (i % 2 === 0 ? 0.5 : 0)))
  expect(down?.map(t => t.value)).toEqual(['Down ▼', expect.stringMatching(/^Very weak \(RSI \d+\)$/), 'In the bottom third'])
  expect(down?.[0]?.tone).toBe('error')
  // Up and down in turn round one price: no trend, a calm mood, the middle of the range.
  const flat = glanceOf(series(120, i => 100 + (i % 2 === 0 ? 1 : -1)))
  expect(flat?.[0]?.value).toBe('Sideways')
  expect(flat?.[1]?.value).toMatch(/^Calm \(RSI \d+\)$/)
  expect(flat?.[2]?.value).toBe('In the middle')
  for (const t of [...(up ?? []), ...(down ?? []), ...(flat ?? [])]) expect(`${t.label} ${t.value} ${t.why}`).not.toMatch(BANNED)
})

test('the desktop pane shows the tiles over the chart, and one press asks Claude what they mean', async ($, on) => {
  engine(on, { candles: () => candlesFixture(120) })
  mock.clock(on, { now: NOW })
  memStore(on)
  const sent: string[] = []
  on('prompt.submit', (_, e) => (sent.push(e.text), { text: e.text }))
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  // Plain words in one row: no outline (it made them look like a button), no dots between them.
  const row = await pane.find({ type: 'Box', key: 'tiles' })
  expect(row).toBeTruthy()
  expect(row?.props?.borderStyle).toBeUndefined()
  expect(row?.props?.hover).toBeUndefined()
  expect(await pane.find({ type: 'Box', key: 'tiles-frame' })).toBeFalsy()
  expect(await readingsOf(pane)).toEqual([
    expect.stringMatching(/^Trend (Up ▲|Down ▼|Sideways)$/),
    expect.stringMatching(/^Mood .+ \(RSI \d+\)$/),
    expect.stringMatching(/^Range In the (top third|middle|bottom third)$/),
  ])
  // The question at the row's end is a grey button: the white one stays Explain this chart.
  expect((await pane.find({ type: 'Button', key: 'tiles-why' }))?.props?.variant).toBeUndefined()
  // One press asks Claude what the readings mean, with the reasons they were worked out from.
  await pane.press({ key: 'tiles-why' })
  expect(sent.at(-1)).toMatch(/^In plain words, what do the three readings over my Lab desk chart \(BTC 1 hour\) mean right now\? Trend: (Up|Down|Sideways), because .+\. Mood: .+\. Range: .+\. Explain each one for a beginner/)
  expect(sent.at(-1)).not.toMatch(BANNED)
  await pane.unmount()
  // The terminal pane keeps its own layout, without tiles.
  const term = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await term.find({ type: 'Box', key: 'tiles' })).toBeFalsy()
  await term.unmount()
})

test('practice is a game: Higher or Lower shows the next candle, says right or not, keeps score; Back to live says the score', async ($, on) => {
  const rows = candlesFixture(120)
  engine(on, { candles: () => rows })
  mock.clock(on, { now: NOW })
  memStore(on)
  const toasts: string[] = []
  on('ui.toast', (_, e) => (toasts.push(String((e as { text?: unknown }).text ?? '')), { value: undefined }))
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  await $.command.run(typed('lab-chart', 'replay 10'))
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await pane.find({ type: 'Button', key: 'guess-up' })).toBeTruthy()
  expect(await pane.find({ type: 'Button', key: 'guess-down' })).toBeTruthy()
  // No tour in practice: only the game's own buttons.
  expect(await pane.find({ type: 'Button', key: 'tour' })).toBeFalsy()
  expect(await pane.find({ type: 'Text', text: /^(✓|✗)/ })).toBeFalsy()

  // The candle shown last is rows[109]; the guess is checked against rows[110].
  const closeOf = (i: number) => Number((rows[i] as { c: string }).c)
  const wentUp = closeOf(110) > closeOf(109)
  await pane.press({ key: 'guess-up' })
  const first = (await pane.find({ type: 'Text', text: /Score:/ }))?.text ?? ''
  expect(first).toMatch(wentUp ? /^✓ Right! It closed higher, at [\d,.]+\. Score: 1 of 1 right\.$/ : /^✗ Not this time: it closed lower, at [\d,.]+\. Score: 0 of 1 right\.$/)
  expect((await pane.find({ type: 'Text', text: /candles are hidden/ }))?.text).toMatch(/ 9 candles are hidden/)

  const wentUp2 = closeOf(111) > closeOf(110)
  await pane.press({ key: 'guess-down' })
  const right = (wentUp ? 1 : 0) + (wentUp2 ? 0 : 1)
  // Two right in a row shows the run, and the best run is kept for the end toast.
  const inRow = !wentUp && !wentUp2 ? ', 2 in a row' : ''
  const scoreText = `Score: ${right} of 2 right${inRow}.`
  expect((await pane.find({ type: 'Text', text: /Score:/ }))?.text?.endsWith(scoreText)).toBe(true)
  // Next candle shows one more without a guess: the score stays, the last result (about another candle) goes.
  await pane.press({ key: 'replay-next' })
  expect((await pane.find({ type: 'Text', text: /candles are hidden/ }))?.text).toMatch(/ 7 candles are hidden/)
  expect((await pane.find({ type: 'Text', text: /Score:/ }))?.text).toBe(scoreText)
  await pane.press({ key: 'replay-off' })
  expect(toasts.at(-1)).toBe(`Practice done: ${right} of 2 right.${inRow ? ' Your best: 2 right in a row.' : ''}`)
  expect(await pane.find({ type: 'Button', key: 'replay' })).toBeTruthy()

  // A new practice starts a new score; guessing to the live candle ends it with the score.
  await pane.press({ key: 'replay' })
  expect(await pane.find({ type: 'Text', text: /Score:/ })).toBeFalsy()
  await pane.unmount()
  await $.command.run(typed('lab-chart', 'next 98'))
  const end = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect((await end.find({ type: 'Text', text: /hidden\. Will/ }))?.text).toMatch(/ 1 candle is hidden/)
  await end.press({ key: 'guess-up' })
  expect(toasts.at(-1)).toMatch(/^Practice done: [01] of 1 right\.( Your best: 2 right in a row\.)? The chart is live again\.$/)
  expect(await end.find({ type: 'Button', key: 'replay' })).toBeTruthy()
  await end.unmount()
  for (const t of toasts) expect(t).not.toMatch(BANNED)
})

test('practice counts right guesses in a row; a new best run of 3 or more says so and is kept on the PC', async ($, on) => {
  // Every candle closes 100 higher than it opened, so Higher is always right.
  const rows = Array.from({ length: 120 }, (_, k) => {
    const t = NOW - (120 - k) * HOUR
    const o = 90_000 + k * 100
    return { t, T: t + HOUR - 1, s: 'BTC', i: '1h', o: o.toFixed(1), c: (o + 100).toFixed(1), h: (o + 150).toFixed(1), l: (o - 50).toFixed(1), v: '10.0', n: 100 }
  })
  engine(on, { candles: () => rows })
  mock.clock(on, { now: NOW })
  const store = memStore(on)
  const toasts: string[] = []
  on('ui.toast', (_, e) => (toasts.push(String((e as { text?: unknown }).text ?? '')), { value: undefined }))
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  await $.command.run(typed('lab-chart', 'replay 10'))
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const line = async () => (await pane.find({ type: 'Text', text: /Score:/ }))?.text ?? ''
  await pane.press({ key: 'guess-up' })
  expect(await line()).toMatch(/Score: 1 of 1 right\.$/)
  await pane.press({ key: 'guess-up' })
  expect(await line()).toMatch(/Score: 2 of 2 right, 2 in a row\.$/)
  await pane.press({ key: 'guess-up' })
  expect(await line()).toMatch(/^✓ Right! .*Score: 3 of 3 right, 3 in a row\. New best!$/)
  await pane.press({ key: 'guess-up' })
  expect(await line()).toMatch(/Score: 4 of 4 right, 4 in a row\. New best!$/)
  expect(store.get('bestRun')).toBe(4)
  // A wrong guess ends the run; the best stays.
  await pane.press({ key: 'guess-down' })
  expect(await line()).toMatch(/^✗ Not this time: it closed higher, at [\d,.]+\. Score: 4 of 5 right\.$/)
  await pane.press({ key: 'replay-off' })
  expect(toasts.at(-1)).toBe('Practice done: 4 of 5 right. Your best: 4 right in a row.')

  // The next practice has the best to beat: 3 in a row is no new best now.
  await pane.press({ key: 'replay' })
  for (let k = 0; k < 3; k++) await pane.press({ key: 'guess-up' })
  expect(await line()).toMatch(/Score: 3 of 3 right, 3 in a row\.$/)
  expect(store.get('bestRun')).toBe(4)
  await pane.unmount()
  for (const t of toasts) expect(t).not.toMatch(BANNED)
})

test('a first session shows the guide; doing each step moves it on; done, it stays off in later sessions', async ($, on) => {
  engine(on)
  mock.clock(on, { now: NOW })
  const store = memStore(on)
  const toasts: string[] = []
  on('ui.toast', (_, e) => (toasts.push(String((e as { text?: unknown }).text ?? '')), { value: undefined }))
  on('prompt.submit', (_, e) => ({ text: e.text }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await pane.find({ type: 'Text', text: 'New here? Step 1 of 3' })).toBeTruthy()
  expect((await pane.find({ type: 'Text', text: /^This is a live chart/ }))?.text).not.toMatch(BANNED)
  // Next by hand, then each step by doing it.
  await pane.press({ key: 'guide-next' })
  expect(await pane.find({ type: 'Text', text: 'New here? Step 2 of 3' })).toBeTruthy()
  await pane.press({ key: 'explain' })
  expect(await pane.find({ type: 'Text', text: 'New here? Step 3 of 3' })).toBeTruthy()
  expect(await pane.find({ type: 'Button', key: 'guide-done' })).toBeTruthy()
  await pane.press({ key: 'replay' })
  expect(toasts.at(-1)).toBe('All set. Show me around runs a 2-minute tour any time.')
  expect(store.get('guideDone')).toBe(true)
  await pane.press({ key: 'replay-off' })
  expect(await pane.find({ type: 'Box', key: 'guide' })).toBeFalsy()
  await pane.unmount()
  // The next session: no guide.
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const later = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await later.find({ type: 'Box', key: 'guide' })).toBeFalsy()
  await later.unmount()
})

test('Skip ends the guide at once and points at Show me around; the guide never shows in practice', async ($, on) => {
  engine(on)
  mock.clock(on, { now: NOW })
  const store = memStore(on)
  const toasts: string[] = []
  on('ui.toast', (_, e) => (toasts.push(String((e as { text?: unknown }).text ?? '')), { value: undefined }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  await $.command.run(typed('lab-chart', 'replay 10'))
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await pane.find({ type: 'Box', key: 'guide' })).toBeFalsy()
  await pane.press({ key: 'replay-off' })
  expect(await pane.find({ type: 'Box', key: 'guide' })).toBeTruthy()
  await pane.press({ key: 'guide-skip' })
  expect(await pane.find({ type: 'Box', key: 'guide' })).toBeFalsy()
  expect(toasts.at(-1)).toBe('The guide is off. Show me around runs a 2-minute tour any time.')
  expect(store.get('guideDone')).toBe(true)
  await pane.unmount()
})

test('/lab guide brings the guide back, live, even after it was skipped; /lab help names it', async ($, on) => {
  engine(on)
  mock.clock(on, { now: NOW })
  const store = memStore(on)
  store.set('guideDone', true)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  await $.command.run(typed('lab-chart', 'replay 10'))
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await pane.find({ type: 'Box', key: 'guide' })).toBeFalsy()
  const text = (await $.command.run(typed('lab', 'guide'))).text ?? ''
  expect(text).toMatch(/^The 3-step guide is back at the top of the pane/)
  expect(text).not.toMatch(BANNED)
  expect(await pane.find({ type: 'Text', text: 'New here? Step 1 of 3' })).toBeTruthy()
  expect(await pane.find({ type: 'Button', key: 'guess-up' })).toBeFalsy()
  expect(store.get('guideDone')).toBe(false)
  await pane.unmount()
  expect((await $.command.run(typed('lab', 'help'))).text ?? '').toContain('/lab guide: the 3 first steps again')
})

test('the Coin menu is a small market board: each other coin with its price and 24h move', async ($, on) => {
  engine(on)
  mock.clock(on, { now: NOW })
  memStore(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const options = ((await pane.find({ type: 'Select', key: 'coin' }))?.props?.options ?? []) as { value: string; label?: string }[]
  const label = (c: string) => options.find(o => o.value === c)?.label
  // The chart's own coin stays plain: its price is in the header.
  expect(label('BTC')).toBe('BTC')
  expect(label('ETH')).toMatch(/^ETH\u00a0\u00a03,456\.\d\u00a0\u00a0▼ 0\.4%$/)
  expect(label('SOL')).toMatch(/^SOL\u00a0\u00a0182\.3\d\u00a0\u00a0▲ 2\.1%$/)
  // A coin the market does not list stays a plain name.
  expect(label('DOGE')).toBe('DOGE')
  await pane.unmount()
})

const svgH = async (pane: { find: (q: { type: string }) => Promise<{ props?: { source?: unknown } } | undefined> }) =>
  Number(/viewBox="0 0 [\d.]+ ([\d.]+)"/.exec(String((await pane.find({ type: 'Svg' }))?.props?.source ?? ''))?.[1] ?? 0)

test('a narrow pane: the tiles are one line of words, their question joins the buttons, the guide fits beside the chart', async ($, on) => {
  engine(on, { candles: () => candlesFixture(120) })
  mock.clock(on, { now: NOW })
  memStore(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  await $.command.run(typed('lab-ind', 'trend'))
  await $.command.run(typed('lab-ind', 'rsi 14'))
  const narrow = { ...PANE, surface: 'desktop' as const, props: { ...PANE.props, bodyColumns: 50, scroll: { offset: 0, bodyRows: 35 } } }
  const pane = await $.ui.mount(narrow)
  const line = (await pane.find({ type: 'Text', text: /^Trend\s.+Range\s/ }))?.text ?? ''
  expect(['line', line]).toEqual(['line', expect.stringMatching(/^Trend\s.+?\s{3}Mood\s.+?\s{3}Range\s/)])
  expect(line).not.toContain('·')
  expect(await pane.find({ type: 'Box', key: 'tiles' })).toBeFalsy()
  expect(await pane.find({ type: 'Button', key: 'tiles-why' })).toBeTruthy()
  // A short name for your own set, so the picker stays inside the pane.
  expect(await pane.find({ type: 'Select', key: 'show' })).toBeTruthy()
  // While the guide shows, the DaviddTech+ set-up line waits.
  expect(await pane.find({ type: 'Box', key: 'guide' })).toBeTruthy()
  expect(['hint-hidden', await pane.find({ type: 'Box', key: 'hint' })]).toEqual(['hint-hidden', undefined])
  const withGuide = await svgH(pane)
  await pane.press({ key: 'guide-skip' })
  const after = await svgH(pane)
  // The chart takes the guide's room back, past its least height (54 + 160 + 70 with one lower pane).
  expect(withGuide).toBeGreaterThanOrEqual(284)
  expect(after).toBeGreaterThan(300)
  expect(['hint-back', await pane.find({ type: 'Box', key: 'hint' })]).toEqual(['hint-back', expect.anything()])
  await pane.unmount()
  // A wide pane puts the readings in one row of words with their question at its end.
  const wide = await $.ui.mount({ ...PANE, surface: 'desktop', props: { ...PANE.props, bodyColumns: 110, scroll: { offset: 0, bodyRows: 35 } } })
  expect(await wide.find({ type: 'Box', key: 'tiles' })).toBeTruthy()
  expect(await wide.find({ type: 'Text', text: /^Trend\s.+Range\s/ })).toBeFalsy()
  expect((await wide.findAll({ type: 'Button', key: 'tiles-why' })).length).toBe(1)
  await wide.unmount()
})

test('the terminal pane plays too: Higher (u) and Lower (d), the result and score in the REPLAY line', async ($, on) => {
  engine(on, { candles: () => candlesFixture(120) })
  mock.clock(on, { now: NOW })
  memStore(on)
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  await $.command.run(typed('lab-chart', 'replay 10'))
  const term = await $.ui.mount({ ...PANE, surface: 'terminal', props: { ...PANE.props, bodyColumns: 120, scroll: { offset: 0, bodyRows: 40 } } })
  expect((await term.find({ type: 'Text', text: /^REPLAY/ }))?.text).toMatch(/10 candles hidden · higher or lower next\?$/)
  await term.press({ key: 'guess-up' })
  expect((await term.find({ type: 'Text', text: /^REPLAY/ }))?.text).toMatch(/9 candles hidden · (✓ right|✗ not this time), [01] of 1 right · higher or lower next\?$/)
  expect(await term.find({ type: 'Button', key: 'guess-down' })).toBeTruthy()
  // Next candle keeps the score and drops the last result.
  await term.press({ key: 'replay-next' })
  expect((await term.find({ type: 'Text', text: /^REPLAY/ }))?.text).toMatch(/8 candles hidden · [01] of 1 right · higher or lower next\?$/)
  await term.unmount()
})

test('a double press on Higher counts once; a double press on Next stops at the last guide step', async ($, on) => {
  engine(on, { candles: () => candlesFixture(120) })
  mock.clock(on, { now: NOW })
  const store = memStore(on)
  on('ui.toast', () => ({ value: undefined }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await pane.press({ key: 'guide-next' })
  await Promise.all([pane.press({ key: 'guide-next' }), pane.press({ key: 'guide-next' })])
  expect(await pane.find({ type: 'Text', text: 'New here? Step 3 of 3' })).toBeTruthy()
  await pane.press({ key: 'guide-done' })
  expect(store.get('guideDone')).toBe(true)
  const r10 = (await $.command.run(typed('lab-chart', 'replay 10'))).text ?? ''
  expect(r10).toMatch(/^Bar replay from/)
  expect(await pane.find({ type: 'Button', key: 'guess-up' })).toBeTruthy()
  const p1 = pane.press({ key: 'guess-up' })
  const p2 = pane.press({ key: 'guess-up' }).catch((err: unknown) => `second: ${String(err)}`)
  await p1
  expect(await p2).toEqual({ element: 'guess-up' })
  expect((await pane.find({ type: 'Text', text: /Score:/ }))?.text).toMatch(/Score: [01] of 1 right\.$/)
  expect((await pane.find({ type: 'Text', text: /candles are hidden/ }))?.text).toMatch(/ 9 candles are hidden/)
  await pane.unmount()
})

test('the live candle is never judged: practice ends before it, and Next candle into it still says the score', async ($, on) => {
  // The last candle opened half an hour ago: it is still forming.
  engine(on, { candles: () => candlesFixture(120, NOW + HOUR / 2) })
  mock.clock(on, { now: NOW })
  memStore(on)
  const toasts: string[] = []
  on('ui.toast', (_, e) => (toasts.push(String((e as { text?: unknown }).text ?? '')), { value: undefined }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  // Two hidden: the first is closed and judged; then only the forming one is left, so practice ends.
  await $.command.run(typed('lab-chart', 'replay 2'))
  await pane.press({ key: 'guess-up' })
  expect(toasts.at(-1)).toMatch(/^Practice done: [01] of 1 right\.( Your best: \d+ right in a row\.)? The chart is live again\.$/)
  expect(await pane.find({ type: 'Button', key: 'replay' })).toBeTruthy()
  // Only the forming candle hidden: nothing is judged.
  await $.command.run(typed('lab-chart', 'replay 1'))
  await pane.press({ key: 'guess-down' })
  expect(toasts.at(-1)).toBe('The newest candle is still forming, so there is nothing to check yet. The chart is live again.')
  expect(await pane.find({ type: 'Button', key: 'replay' })).toBeTruthy()
  // A guess, then Next candle walks into the live candle: the score is said, not lost.
  await $.command.run(typed('lab-chart', 'replay 3'))
  await pane.press({ key: 'guess-up' })
  await pane.press({ key: 'replay-next' })
  await pane.press({ key: 'replay-next' })
  expect(toasts.at(-1)).toMatch(/^Practice done: [01] of 1 right\.( Your best: \d+ right in a row\.)? The chart is live again\.$/)
  await pane.unmount()
  for (const t of toasts) expect(t).not.toMatch(BANNED)
})

test('/lab guide in a terminal points at the tour, which works there', async ($, on) => {
  engine(on)
  mock.clock(on, { now: NOW })
  const store = memStore(on)
  store.set('guideDone', true)
  on('session.surfaces', () => ({ value: ['terminal'] }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  await $.command.run(typed('lab-chart', 'replay 10'))
  const text = (await $.command.run(typed('lab', 'guide'))).text ?? ''
  expect(text).toBe('The 3-step guide shows in the Claude desktop app. Here, /lab tour walks you through the desk in 2 minutes.')
  // Practice goes on, and the guide stays off.
  expect((await $.command.run(typed('lab-chart', 'next'))).text).toMatch(/^Replay at /)
  expect(store.get('guideDone')).toBe(true)
})

test('Claude reads the same three readings as the pane, with their reasons; in practice, from the candles shown', async ($, on) => {
  engine(on, { candles: () => candlesFixture(120) })
  mock.clock(on, { now: NOW })
  memStore(on)
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const readLine = async () =>
    String((await $.tool.call({ tool: 'mcp__lab-desk__chart_read', candles: 1 })).result ?? '')
      .split('\n')
      .find(l => l.startsWith('Readings over the chart in the desktop pane')) ?? ''
  const same = async (pane: Found) => {
    const shown = await readingsOf(pane)
    expect(shown).toEqual([expect.stringMatching(/^Trend /), expect.stringMatching(/^Mood /), expect.stringMatching(/^Range /)])
    const line = await readLine()
    for (const r of shown) expect(line).toContain(`${r}, because `)
    expect(line).toMatch(/When you explain the chart, use these same words\.$/)
    expect(line).not.toMatch(BANNED)
  }
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await same(pane)
  await $.command.run(typed('lab-chart', 'replay 40'))
  await same(pane)
  await pane.unmount()
})

test('a candle is judged only if it had closed when the chart was last read, not just by the clock', async ($, on) => {
  // The last candle was still forming at the last good read; then Hyperliquid stops answering.
  const rows = candlesFixture(120, NOW + HOUR / 2)
  let isDown = false
  engine(on, {
    candles: () => {
      if (isDown) throw new Error('busy')
      return rows
    },
  })
  const clock = mock.clock(on, { now: NOW })
  memStore(on)
  const toasts: string[] = []
  on('ui.toast', (_, e) => (toasts.push(String((e as { text?: unknown }).text ?? '')), { value: undefined }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  await $.command.run(typed('lab-chart', 'replay 2'))
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  isDown = true
  await clock.advance(HOUR)
  // By the clock the last candle has closed, but its close was never read: practice ends with the score instead.
  await pane.press({ key: 'guess-up' })
  expect(toasts.at(-1)).toMatch(/^Practice done: [01] of 1 right\.( Your best: \d+ right in a row\.)? The chart is live again\.$/)
  expect(await pane.find({ type: 'Button', key: 'replay' })).toBeTruthy()
  await pane.unmount()
})

test('in a terminal-only session Claude gets no readings line (nothing draws them there)', async ($, on) => {
  engine(on, { candles: () => candlesFixture(120) })
  mock.clock(on, { now: NOW })
  memStore(on)
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  on('session.surfaces', () => ({ value: ['terminal'] }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const text = String((await $.tool.call({ tool: 'mcp__lab-desk__chart_read', candles: 1 })).result ?? '')
  expect(text).toMatch(/^Chart: BTC 1h/m)
  expect(text).not.toMatch(/Readings over the chart/)
})

test('one hidden candle reads "1 candle": in the replay reply, the next reply and the terminal REPLAY line', async ($, on) => {
  engine(on, { candles: () => candlesFixture(120) })
  mock.clock(on, { now: NOW })
  memStore(on)
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  expect((await $.command.run(typed('lab-chart', 'replay 1'))).text).toMatch(/ UTC: 1 later candle hidden\. /)
  expect((await $.command.run(typed('lab-chart', 'replay 3'))).text).toMatch(/ UTC: 3 later candles hidden\. /)
  expect((await $.command.run(typed('lab-chart', 'next 2'))).text).toMatch(/; 1 candle still hidden\.$/)
  const term = await $.ui.mount({ ...PANE, surface: 'terminal', props: { ...PANE.props, bodyColumns: 120, scroll: { offset: 0, bodyRows: 40 } } })
  expect((await term.find({ type: 'Text', text: /^REPLAY/ }))?.text).toMatch(/ UTC · 1 candle hidden · higher or lower next\?$/)
  await term.unmount()
})

test('Range is said in thirds of the last 50 candles: two thirds up is the top third, a quarter up the bottom third', () => {
  // Closes swing between 100 and 200, so the last 50 candles run from 95 to 205; the last close sets where the price sits.
  const at = (last: number) => glanceOf(series(120, i => (i === 119 ? last : i % 2 === 0 ? 100 : 200)))?.[2]
  expect(at(95 + 110 * 0.7)).toEqual({ key: 'range', label: 'Range', value: 'In the top third', tone: null, why: 'the price is in the top third of the last 50 candles' })
  expect(at(95 + 110 * 0.25)).toEqual({ key: 'range', label: 'Range', value: 'In the bottom third', tone: null, why: 'the price is in the bottom third of the last 50 candles' })
  expect(at(150)).toEqual({ key: 'range', label: 'Range', value: 'In the middle', tone: null, why: 'the price is in the middle third of the last 50 candles' })
})

test('one white button on screen, always the next thing to press: guide steps 1 to 3, after the guide, and in practice', async ($, on) => {
  engine(on, { candles: () => candlesFixture(120) })
  mock.clock(on, { now: NOW })
  memStore(on)
  on('prompt.submit', (_, e) => ({ text: e.text }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const white = async () => (await pane.findAll({ type: 'Button' })).filter(b => b.props?.variant === 'primary').map(b => String(b.props?.label))
  expect(await pane.find({ type: 'Text', text: 'New here? Step 1 of 3' })).toBeTruthy()
  expect(await white()).toEqual(['Next'])
  await pane.press({ key: 'guide-next' })
  expect(await white()).toEqual(['Explain this chart'])
  await pane.press({ key: 'explain' })
  expect(await pane.find({ type: 'Text', text: 'New here? Step 3 of 3' })).toBeTruthy()
  expect(await white()).toEqual(['Practice'])
  await pane.press({ key: 'guide-done' })
  expect(await pane.find({ type: 'Box', key: 'guide' })).toBeFalsy()
  expect(await white()).toEqual(['Explain this chart'])
  // Practice: Higher and Lower are one choice, the pair the white action; the key letters stay off these buttons.
  await pane.press({ key: 'replay' })
  expect(await white()).toEqual(['Higher ▲', 'Lower ▼'])
  for (const key of ['replay-next', 'replay-off']) expect((await pane.find({ type: 'Button', key }))?.props?.hotkey).toBeUndefined()
  await pane.unmount()
  // The terminal keeps its keys.
  const term = await $.ui.mount({ ...PANE, surface: 'terminal', props: { ...PANE.props, bodyColumns: 120, scroll: { offset: 0, bodyRows: 40 } } })
  expect((await term.find({ type: 'Button', key: 'replay-next' }))?.props?.hotkey).toBe('n')
  await term.unmount()
})

test('the practice question is no warning: its facts dim, the question itself plain and bold, no amber', async ($, on) => {
  engine(on, { candles: () => candlesFixture(120) })
  mock.clock(on, { now: NOW })
  memStore(on)
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  await $.command.run(typed('lab-chart', 'replay 10'))
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const ask = await pane.find({ type: 'Text', text: /^It is .+ Will / })
  expect(ask?.text).toMatch(/^It is \d+ \w{3}, \d\d:\d\d UTC\. 10 candles are hidden\. Will the next candle close higher or lower\?$/)
  const facts = await pane.find({ type: 'Text', text: /^It is [^W]+hidden\.\s*$/ })
  expect(facts?.props?.dimColor).toBe(true)
  const q = await pane.find({ type: 'Text', text: /^Will the next candle/ })
  expect(q?.text).toBe('Will the next candle close higher or lower?')
  expect(q?.props?.weight).toBe('bold')
  expect(q?.props?.color).toBeUndefined()
  for (const t of await pane.findAll({ type: 'Text', text: /hidden/ })) expect(t.props?.color).not.toBe('warning')
  await pane.unmount()
})
