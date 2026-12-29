// What three reviewers of 1.5.11 found (28 Dec 2026), each as the member sees it: a window still on 1.5.10 beside this
// one, saved notes that are silent or busy, times painted from words, and lines that said too much or too little.

import { expect, test } from 'claude-code/testing'

import type { On } from 'claude-code'
import type { Engine } from 'claude-code/testing'

import type { Layer, Mark } from '../types'
import { timeOf } from '../hooks/layers'
import { CHART_TOOL_NAME, RELEASES } from '../hooks/register'
import { NOW } from './fixtures'
import type { WorldOptions } from './fixtures'
import { brokers } from './fixtures-brokers'
import { BANNED } from './fixtures-t'
import { LONG, alert, desk, level, pins } from './fixtures-keep'
import { M15, desk as numbers, fred, hourly, noisy, outSaid, rowsOf, swing, tried, wave } from './fixtures-nums'
import { started } from './fixtures-r1'
import { FEED, WALLET, posRow, stateOf } from './fixtures-r2'

const H = 3_600_000
const model = { name: 'my model', values: [1, 2, 3, 4] }

// ---- A: a window still on 1.5.10 saves its own list alone ------------------------------------------------------------

test('A: marks drawn here stay when a window still on 1.5.10 saves its own list, and the next session has all of them', LONG, async ($, on) => {
  const d = await desk($, on, {})
  await d.say('lab-chart', 'BTC 1h')
  await d.say('lab-mark', '90000 mine')
  d.old('marks', [level('BTC', 95_000)])
  expect(await d.say('lab-mark', 'list')).toMatch(/^BTC marks: 1\. level 90,000 mine · 2\. level 95,000\./)
  expect(d.marks()).toEqual(['BTC 90000 mine', 'BTC 95000'])
  // Its last mark cleared there: an empty list takes nothing away here either.
  d.old('marks', [])
  expect(await d.say('lab-mark', 'list')).toMatch(/^BTC marks: 1\. level 90,000 mine/)
  expect(d.marks()).toContain('BTC 90000 mine')
})

test('A: a layer painted here stays when the 1.5.10 window saves on its own timer, with nothing typed in either', LONG, async ($, on) => {
  const d = await desk($, on, {})
  await d.chart({ coin: 'BTC', interval: '1h', layers: [model] })
  await d.say('lab-mark', '90000')
  d.old('layers', [pins('BTC', 'tv alerts')])
  d.old('marks', [])
  await d.clock.advance(120_000)
  // Saved again by itself, so it is there also when this window is closed now.
  expect(d.layers()).toEqual(['BTC my model', 'BTC tv alerts'])
  expect(d.marks()).toEqual(['BTC 90000'])
  expect(await d.read()).toContain('my model')
  // The old window took its last layer off: [] from it is not "all off".
  d.old('layers', [])
  await d.chart({ layers: [{ ...model, name: 'second' }] })
  expect(d.layers()).toEqual(['BTC my model', 'BTC tv alerts', 'BTC second'])
})

test('A: marks cleared at the very moment the lists are joined stay cleared', LONG, async ($, on) => {
  const d = await desk($, on, {})
  await d.say('lab-chart', 'BTC 1h')
  await d.say('lab-mark', '90000 mine')
  await d.clock.advance(120_000)
  d.old('marks', [level('BTC', 95_000)])
  await Promise.all([d.say('lab-watch'), d.say('lab-mark', 'clear')])
  await d.clock.advance(1_000)
  expect(d.marks()).toEqual([])
})

test('A: 1.5.10 reads the saved lists as before, and what a window of this version takes off stays off', LONG, async ($, on) => {
  const d = await desk($, on, { marks: [level('BTC', 90_000), level('BTC', 91_000)] })
  await d.say('lab-chart', 'BTC 1h')
  await d.say('lab-mark', '92000')
  // 1.5.10 keeps the rows that name a coin (marksFrom, layersFromStore) and saves them without the last row.
  const list = d.kept<Mark[]>('marks') ?? []
  expect(list.filter(m => typeof m.coin === 'string')).toEqual([level('BTC', 90_000), level('BTC', 91_000), level('BTC', 92_000)])
  expect(list.filter(m => typeof m.coin !== 'string')).toHaveLength(1)
  d.other<Mark>('marks', all => all.filter(m => m.price !== 91_000))
  expect(await d.say('lab-mark', 'list')).toMatch(/^BTC marks: 1\. level 90,000 · 2\. level 92,000\./)
  // The alerts need no such row: a window on 1.5.10 brings them together itself, and one it told is told.
  await d.say('lab-alert', 'BTC above 999999')
  expect(d.kept('alerts')).toHaveLength(1)
  d.old('alerts', [alert('ETH', 9000)])
  expect(await d.say('lab-alert')).toMatch(/^Alerts waiting:\n1\. ETH above 9,000/)
})

// ---- B: a saved note whose read never ends ---------------------------------------------------------------------------

/** The engine passes over a hook that takes longer than this: its reply never comes. */
const HOOK_MS = 10_000

for (const key of ['marks', 'layers', 'alerts', 'studies', 'tvCursor', 'tvSince', 'tvAlerts', 'tourStep', '*'])
  test(`B: ${key === '*' ? 'no saved note ever answers' : `the saved "${key}" never answers`} a read: the session starts and every command and question is answered`, { timeoutMs: 120_000 }, async ($, on) => {
    const d = await desk($, on, { marks: [level('BTC', 90_000)], layers: [pins('BTC', 'mine')], alerts: [alert('ETH', 9000)], studies: ['ema 50'], tourStep: 0 }, down => down.silent.add(key))
    const kept = () => JSON.stringify([...d.store].filter(([k]) => (key === '*' ? k !== 'newSeen' : k === key)))
    const before = kept()
    const slow: string[] = d.startMs > HOOK_MS ? [`the start: ${d.startMs} ms`] : []
    const ask = async (what: string, run: () => Promise<unknown>) => {
      const from = d.clock.now()
      const got = await d.within(run(), 30_000)
      if (got === null || d.clock.now() - from > HOOK_MS) slow.push(`${what}: ${got === null ? 'no answer' : `${d.clock.now() - from} ms`}`)
      return got
    }
    await ask('/lab-chart', () => d.say('lab-chart', 'BTC 1h'))
    await ask('a question', () => $.prompt.submit({ text: 'and now?', context: [] } as never))
    await ask('/lab-mark', () => d.say('lab-mark', 'list'))
    await ask('/lab-alert', () => d.say('lab-alert'))
    await ask('/lab-tv', () => d.say('lab-tv'))
    await ask('chart_read', () => d.read())
    // Half a minute later it is asked again, once, and the hooks after it do not wait for it any more.
    await d.clock.advance(31_000)
    await ask('/lab-ind', () => d.say('lab-ind'))
    await ask('the chart tool', () => d.chart({ coin: 'BTC' }))
    expect(slow).toEqual([])
    // What was never read is never written over.
    expect(kept()).toBe(before)
  })

test('B: a silent note is waited for once in half a minute, not by every hook, and is back when it answers', LONG, async ($, on) => {
  const d = await desk($, on, { marks: [level('BTC', 90_000)] }, down => down.silent.add('marks'))
  await d.within(d.say('lab-chart', 'BTC 1h'), 10_000)
  d.asked.length = 0
  const from = d.clock.now()
  for (let k = 0; k < 6; k++) await d.within(d.say('lab-mark', 'list'), 10_000)
  expect({ waited: d.clock.now() - from, asked: d.asked.filter(k => k === 'marks').length }).toEqual({ waited: 0, asked: 0 })
  // Answers again.
  d.down.silent.clear()
  await d.clock.advance(31_000)
  expect(await d.say('lab-mark', 'list')).toMatch(/^BTC marks: level 90,000\./)
})

test('B: a note that answers late, each time, is waited for once in half a minute too', LONG, async ($, on) => {
  const d = await desk($, on, { marks: [level('BTC', 90_000)] }, down => down.silent.add('marks'))
  // The store answers again, but only the next read: the one that hung comes back late.
  const waits: number[] = []
  for (let k = 0; k < 4; k++) {
    const from = d.clock.now()
    await d.within(d.say('lab-mark', 'list'), 10_000)
    waits.push(d.clock.now() - from)
    d.down.late()
    await d.clock.advance(0)
  }
  expect(waits).toEqual([0, 0, 0, 0])
})

// ---- C: written times of painted layers ------------------------------------------------------------------------------

const DAY = Date.UTC(2026, 10, 24)

test('C: a written date is read with the zone it names, and never with a year or a zone nobody wrote', async () => {
  const eight = DAY + 8 * H
  const read: Record<string, number> = {
    // As JavaScript, Python and the shell print a date.
    'Tue Nov 24 2026 08:00:00 GMT+0100 (Central European Standard Time)': DAY + 7 * H,
    'Tue Nov 24 2026 08:00:00 GMT-0500 (EST)': DAY + 13 * H,
    'Tue, 24 Nov 2026 08:00:00 GMT': eight,
    'Tue Nov 24 08:00:00 2026': eight,
    'Tue Nov 24 08:00:00 UTC 2026': eight,
    'Tuesday, November 24, 2026 08:00': eight,
    'Nov 24, 2026 8:00 PM': DAY + 20 * H,
    'Nov 24, 2026, 12:05 AM UTC': DAY + 5 * 60_000,
    'Nov 24, 2026 08:00 +05:30': DAY + 2.5 * H,
    '24 November 2026': DAY,
    '2026/11/24 08:00': eight,
    '11/24/2026, 08:00:00': eight,
    '24.11.2026 08:00': eight,
    '2026-11-24T08:00:15.250+01:00': DAY + 7 * H + 15_250,
    '2026-11-24T08:00:00.123456Z': eight + 123,
    '2026-11-24T08:00:00.283Z': eight + 283,
    '2026-11-24T08:00:00.5Z': eight + 500,
    '2026-11-24 24:00': DAY + 24 * H,
  }
  for (const [s, t] of Object.entries(read)) expect([s, timeOf(s)]).toEqual([s, t])
  const not = ['Nov 24, 2026 08:00 EST', 'Nov 24, 2026 08:00 CET', '2026-11-24T08:00 PST', '16 Nov 11:00', 'candle 3', 'Nov 24', '24 Nov 26', 'the open of Nov 24, 2026', 'Nov 24, 2026 about 08:00', 'Feb 30, 2026', '2026-13-01', '2026-11-24 25:00', '2026-11-24 08:61', 'Nov 24, 2026 13:00 PM', '(2026-11-24)', '03/04/2026']
  for (const s of not) expect([s, timeOf(s)]).toEqual([s, null])
})

test('C: a pin whose time names another zone or no year is said, not painted in the year 2001 or hours off', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.say('lab-chart', 'BTC 1h')
  const at = (time: string) => d.chart({ layers: [{ name: 'news', pins: [{ time, dir: 'up' }] }] })
  for (const time of ['Nov 16, 2026 08:00 EST', '16 Nov 11:00', 'candle 3']) expect(await at(time)).toContain('"news": 1 pin(s) had no readable time (use ms or ISO UTC like 2026-11-24T08:00).')
  expect(d.layers()).toEqual([])
  expect(await at('Mon Nov 16 2026 08:00:00 GMT+0100 (Central European Standard Time)')).toContain('Painted news on BTC')
  expect(d.kept<Layer[]>('layers')?.[0]?.pins?.[0]?.t).toBe(Date.UTC(2026, 10, 16, 7))
})

// ---- D: the saved indicators and the watchlist, unread at the start ---------------------------------------------------

for (const how of ['reads', 'silent'] as const) {
  const later = async (d: Awaited<ReturnType<typeof desk>>) => {
    d.down[how].clear()
    // What the last command started in the background ends first, as between two lines a person types.
    await d.clock.advance(1_000)
    // A silent note is asked again half a minute later.
    if (how === 'silent') await d.clock.advance(31_000)
  }

  test(`D: saved indicators that could not be read at the start (${how}) are there again, with what was changed meanwhile`, LONG, async ($, on) => {
    const d = await desk($, on, { studies: ['ema 200', 'rsi 14'], tourStep: 0 }, down => down[how].add('studies'))
    await d.within(d.say('lab-chart', 'BTC 1h'), 10_000)
    const said = await d.say('lab-ind', 'ema 50')
    expect(said).toMatch(/^Added EMA 50\. On the chart: EMA 50\. Your saved indicators could not be read just now, so they stay as they are\. They come back by themselves, with this change\./)
    expect(await d.say('lab-ind', 'list')).toContain('Your saved indicators could not be read just now.')
    expect(d.kept('studies')).toEqual(['ema 200', 'rsi 14'])
    await later(d)
    expect(await d.say('lab-ind', 'list')).toMatch(/^On the chart: EMA 200 · RSI 14 · EMA 50\./)
    expect(d.kept('studies')).toEqual(['ema 200', 'rsi 14', 'ema 50'])
    expect(await d.say('lab-ind', 'list')).not.toContain('could not be read')
  })

  test(`D: with nothing typed meanwhile (${how}), the next change stands beside the saved indicators, not in their place`, LONG, async ($, on) => {
    const d = await desk($, on, { studies: ['ema 200', 'rsi 14'], tourStep: 0 }, down => down[how].add('studies'))
    await later(d)
    await d.chart({ coin: 'BTC', add: ['ema 50'] })
    expect(d.kept('studies')).toEqual(['ema 200', 'rsi 14', 'ema 50'])
    // One taken off, and all of them: as asked.
    await d.say('lab-ind', 'remove rsi')
    expect(d.kept('studies')).toEqual(['ema 200', 'ema 50'])
  })

  test(`D: a saved watchlist that could not be read at the start (${how}) is not replaced by the usual one`, LONG, async ($, on) => {
    const d = await desk($, on, { watch: ['HYPE', 'DOGE'], tourStep: 0 }, down => down[how].add('watch'))
    const said = await d.say('lab-watch')
    expect(said).toContain('Your saved watchlist could not be read just now, so it stays as it is and this is the usual one. Yours comes back by itself.')
    expect(d.kept('watch')).toEqual(['HYPE', 'DOGE'])
    await later(d)
    expect(await d.say('lab-watch')).toMatch(/^Watchlist above the prompt: HYPE, DOGE /)
    expect(d.kept('watch')).toEqual(['HYPE', 'DOGE'])
    await d.clock.advance(1_000)
  })

  // Up to 1.5.11 a list typed then was saved by itself later, over whatever another window had saved in between.
  test(`D: a watchlist typed while the saved one could not be read (${how}) changes nothing, says so, and its own line does it later`, LONG, async ($, on) => {
    const d = await desk($, on, { watch: ['HYPE', 'DOGE'], tourStep: 0 }, down => down[how].add('watch'))
    for (const words of ['ETH SOL', 'add ETH', 'remove HYPE', 'list', 'undo']) expect(await d.say('lab-watch', words)).toBe(`Your saved watchlist could not be read just now, so it stays as it is. Try again in a minute.\nNext: /lab-watch ${words}`)
    expect(d.kept('watch')).toEqual(['HYPE', 'DOGE'])
    await later(d)
    await d.say('lab-chart', 'BTC 1h')
    expect(d.kept('watch')).toEqual(['HYPE', 'DOGE'])
    await d.say('lab-watch', 'ETH SOL')
    expect(d.kept('watch')).toEqual(['ETH', 'SOL'])
    await d.clock.advance(1_000)
  })
}

test('D: a clear typed while the saved indicators could not be read holds once they can be', LONG, async ($, on) => {
  const d = await desk($, on, { studies: ['ema 200', 'rsi 14'], watch: ['HYPE'], tourStep: 0 }, down => (down.reads.add('studies'), down.reads.add('watch')))
  await d.say('lab-ind', 'clear')
  await d.say('lab-ind', 'bb')
  expect(await d.say('lab-watch', 'off')).toContain('Watchlist off.')
  expect([d.kept('studies'), d.kept('watch')]).toEqual([['ema 200', 'rsi 14'], ['HYPE']])
  d.down.reads.clear()
  await d.say('lab-chart', 'BTC 1h')
  // Off hides the watchlist: it stays saved, and so does that it is off.
  expect([d.kept('studies'), d.kept('watch'), d.kept('watchOff')]).toEqual([['bb 20 2'], ['HYPE'], true])
})

// ---- E: marks, alerts and TradingView alerts that could not be read ---------------------------------------------------

const NOTHING = /\bno marks\b|\bno alerts\b|\bno alert \d|\bno TradingView alerts\b|0 kept|nothing to/i
const tvAlert = (id: string, at: number, name: string) => ({ id, at, name, coin: 'BTC', interval: '1h', side: 'long' })
const tvTool = async ($: Engine, fields: Record<string, unknown> = {}) => String((await $.tool.call({ tool: 'mcp__lab-desk__chart_alerts', ...fields } as never)).result ?? '')

for (const how of ['reads', 'silent'] as const) {
  test(`E: marks that could not be read (${how}) are never "no marks": said, left alone, and back when asked again`, LONG, async ($, on) => {
    const d = await desk($, on, { marks: [level('BTC', 90_000)], tourStep: 0 }, down => down[how].add('marks'))
    await d.within(d.say('lab-chart', 'BTC 1h'), 10_000)
    const list = await d.say('lab-mark', 'list')
    const clear = await d.say('lab-mark', 'clear')
    const tool = await d.chart({ clear_marks: true })
    const read = await d.read()
    expect(list).toBe('Your marks could not be read just now. Try again in a minute.\nNext: /lab-mark list')
    expect(clear).toBe('Your marks could not be read just now, so nothing was cleared. Try again in a minute.\nNext: /lab-mark clear')
    expect(tool).toContain('Your marks could not be read just now, so nothing was cleared. Try again in a minute.')
    expect(read).toContain('Your marks could not be read just now. Ask again in a minute.')
    for (const text of [list, clear, tool, read]) expect(text).not.toMatch(NOTHING)
    // Drawn meanwhile: listed, and the others are said to be missing.
    await d.say('lab-mark', '95000')
    expect(await d.say('lab-mark', 'list')).toMatch(/^BTC marks: level 95,000\. Your saved marks could not be read just now, so some may be missing here\./)
    d.down[how].clear()
    await d.clock.advance(31_000)
    expect(await d.say('lab-mark', 'list')).toMatch(/^BTC marks: 1\. level (?:90,000 · 2\. level 95,000|95,000 · 2\. level 90,000)\.\n/)
    expect(d.marks().sort()).toEqual(['BTC 90000', 'BTC 95000'])
  })

  test(`E: price alerts that could not be read (${how}) are never "no alerts": said, left alone, and back when asked again`, LONG, async ($, on) => {
    const d = await desk($, on, { alerts: [alert('ETH', 9000)], tourStep: 0 }, down => down[how].add('alerts'))
    await d.within(d.say('lab-chart', 'BTC 1h'), 10_000)
    expect(await d.say('lab-alert', 'list')).toBe('Your alerts could not be read just now. Try again in a minute.\nNext: /lab-alert list')
    const held = 'Your alerts could not be read just now, so nothing was cleared. Try again in a minute.'
    for (const word of ['clear', 'remove all', 'remove 1', 'remove ETH']) expect(await d.say('lab-alert', word)).toBe(`${held}\nNext: /lab-alert ${word}`)
    for (const fields of [{ clear_alerts: true }, { remove_alerts: ['1'] }, { remove_alerts: ['ETH'] }]) {
      const text = await d.chart(fields)
      expect(text).toContain(held)
      expect(text).not.toMatch(NOTHING)
    }
    expect(await d.read()).toContain('Your alerts could not be read just now. Ask again in a minute.')
    expect(d.alerts()).toEqual(['ETH 9000'])
    d.down[how].clear()
    await d.clock.advance(31_000)
    expect(await d.say('lab-alert', 'list')).toMatch(/^Alerts waiting:\n1\. ETH above 9,000/)
    expect(await d.say('lab-alert', 'clear')).toMatch(/^1 alert cleared\./)
    expect(d.alerts()).toEqual([])
  })

  test(`E: TradingView alerts that could not be read (${how}) are never "none yet", and are back when asked, with no link set too`, LONG, async ($, on) => {
    const d = await desk($, on, { tvAlerts: [tvAlert('1', NOW - 40 * H, 'OLD1'), tvAlert('2', NOW - 30 * H, 'OLD2')], tourStep: 0 }, down => down[how].add('tvAlerts'))
    await d.within(d.say('lab-chart', 'BTC 1h'), 10_000)
    const held = 'Your saved TradingView alerts could not be read just now. Try again in a minute.'
    const said = [await d.say('lab-tv'), await d.say('lab-tv', 'score OLD1'), await tvTool($), await tvTool($, { action: 'score' }), await d.say('lab-tv', 'off')]
    for (const text of said) expect(text).not.toMatch(NOTHING)
    for (const text of said.slice(0, 4)) expect(text).toContain(held)
    expect(said[0]).toMatch(/\nNext: \/lab-tv list$/)
    expect(said[1]).toMatch(/\nNext: \/lab-tv score OLD1$/)
    d.down[how].clear()
    await d.clock.advance(31_000)
    expect(await d.say('lab-tv')).toMatch(/2 kept on this PC\.\n- .*OLD2.*\n- .*OLD1/)
    expect(await tvTool($, { action: 'score' })).toContain('OLD1')
  })
}

// ---- F: the next step after a timeframe or a coin that is not there ---------------------------------------------------

test('F: after an unknown timeframe the next step names a timeframe, after an unknown coin a coin: the ask runs then', LONG, async ($, on) => {
  const d = await desk($, on)
  await d.say('lab-chart', 'SOL 4h')
  const last = (text: string) => text.split('\n').at(-1)
  expect(last(await d.chart({ interval: '45m', add: ['rsi'] }))).toBe('Next: ask Claude "the same on 4h"')
  expect(last(await d.chart({ coin: 'ETH', interval: '7h', add: ['rsi'] }))).toBe('Next: ask Claude "the same on 4h"')
  expect(last(await d.chart({ coin: 'NOPE', add: ['rsi'] }))).toBe('Next: ask Claude "the same on SOL"')
  expect(last(await d.chart({ coin: 'NOPE', interval: '1h' }))).toBe('Next: ask Claude "the same on SOL"')
  expect(d.kept('studies')).toBeUndefined()
})

// ---- G: practice and marks from after its point -----------------------------------------------------------------------

const note = (hoursAgo: number, label: string): Mark => ({ coin: 'BTC', kind: 'note', price: 0, t: NOW - hoursAgo * H, label })

test('G: /lab-mark undo in practice names the marks up to its point and counts the others', LONG, async ($, on) => {
  const d = await desk($, on, { marks: [note(30, 'early'), note(2, 'the big drop'), level('BTC', 90_000)] })
  await d.say('lab-chart', 'BTC 1h')
  await d.say('lab-mark', 'clear')
  await d.say('lab-chart', 'practice 20')
  const undo = await d.say('lab-mark', 'undo')
  expect(undo).not.toContain('big drop')
  expect(undo).toMatch(/^2 marks back on BTC: note 2026-11-15 06:00 early · level 90,000\. 1 mark waits until the chart is live again\.\nNext: \/lab-mark$/)
  expect(await d.say('lab-mark', 'list')).not.toContain('big drop')
  expect(d.marks().length).toBe(3)
  await d.say('lab-chart', 'practice off')
  expect(await d.say('lab-mark', 'list')).toContain('the big drop')
})

test('G: with nothing before the practice point the undo says how many wait, by the tool too', LONG, async ($, on) => {
  const d = await desk($, on, { marks: [note(2, 'the big drop')] })
  await d.say('lab-chart', 'BTC 1h')
  await d.say('lab-mark', 'clear')
  await d.say('lab-chart', 'practice 20')
  const undo = await d.chart({ undo: true })
  expect(undo).not.toContain('big drop')
  expect(undo).toContain('Back on BTC: 1 mark waits until the chart is live again.')
  expect(await d.say('lab-mark', 'list')).toMatch(/^1 mark waits until the chart is live again\.\n/)
})

test('G: a mark drawn in the other window while this one practises is kept, and shown when practice ends', LONG, async ($, on) => {
  const d = await desk($, on, { marks: [level('BTC', 90_000)] })
  await d.say('lab-chart', 'BTC 1h')
  await d.say('lab-chart', 'practice 20')
  // Drawn on the live chart there: its price is one of now.
  d.other<Mark>('marks', all => [...all, level('BTC', 97_123, 'live now')])
  expect(await d.say('lab-mark', 'list')).not.toContain('live now')
  expect(await d.say('lab-mark', '91000')).toMatch(/^Drew level 91,000/)
  expect(await d.read()).not.toContain('live now')
  expect(d.marks()).toEqual(['BTC 90000', 'BTC 97123 live now', 'BTC 91000'])
  // Practice started once more from inside it: still not shown.
  await d.say('lab-chart', 'practice 25')
  expect(await d.say('lab-mark', 'list')).toMatch(/^BTC marks: 1\. level 90,000 · 2\. level 91,000\. 1 mark waits until the chart is live again\./)
  await d.say('lab-chart', 'practice off')
  expect(await d.say('lab-mark', 'list')).toContain('live now')
  // The next practice starts with all that was on the chart before it.
  await d.say('lab-chart', 'practice 20')
  expect(await d.say('lab-mark', 'list')).toContain('live now')
  expect(d.marks()).toEqual(['BTC 90000', 'BTC 97123 live now', 'BTC 91000'])
})

// ---- H: the quiet time of the feed, kept for the next session ----------------------------------------------------------

type Fed = { id: string; at: number; name: string }
/** Our server's feed: it honours `after`. */
const feedOf = (box: () => Fed[]) => (url: string) => ({ status: 200, body: { ok: true, alerts: box().filter(a => parseInt(a.id, 16) > parseInt(new URL(url).searchParams.get('after') ?? '0', 16)).map(a => ({ coin: 'BTC', interval: '1h', side: 'long', ...a })) } })
const whose = /\/tv\/([0-9a-f]{20})/.exec(FEED)?.[1] ?? ''
const loud = (r: { heard: { toasts: string[] } }) => r.heard.toasts.filter(t => /TradingView/.test(t))
const four = [1, 2, 3, 4].map(i => ({ id: String(i), at: NOW - (90 - i) * H, name: `DAYS${i}` }))

test('H: the session after the update, closed at once: what it still has to read without a word is kept', LONG, async ($, on) => {
  // Five kept from another account: whose numbers these are is not known, so all of the last 30 days are read next.
  const r = await started($, on, { feed: feedOf(() => four) }, { tvFeed: FEED, tvAlerts: [{ ...tvAlert('5', NOW - 100 * H, 'OTHERS'), side: 'long' }] })
  await r.clock.advance(11_000)
  expect(r.w.fetches.filter(f => f.includes('/tv/'))).toHaveLength(1)
  const kept = r.store.get('tvCursor') as { of: string; id: unknown; quietTo?: number }
  expect({ of: kept.of, id: kept.id, isQuiet: (kept.quietTo ?? 0) > NOW - H && (kept.quietTo ?? 0) <= r.clock.now() }).toEqual({ of: whose, id: null, isQuiet: true })
  // Left open, the next read brings them in; then nothing is quiet any more.
  await r.clock.advance(30_000)
  expect(loud(r)).toEqual([])
  expect(r.store.get('tvCursor')).toEqual({ of: whose, id: '4' })
})

test('H: the next session reads the days-old alerts of that account without a word, and tells the one that came since', LONG, async ($, on) => {
  const r = await started($, on, { feed: feedOf(() => [...four, { id: '5', at: NOW - 2 * H, name: 'WHILE_CLOSED' }]) }, { tvFeed: FEED, tvAlerts: [tvAlert('5', NOW - 100 * H, 'OTHERS')], tvCursor: { of: whose, id: null, quietTo: NOW - 5 * H } })
  await r.clock.advance(31_000)
  expect(loud(r).map(t => /DAYS\d|WHILE_CLOSED|more/.exec(t)?.[0])).toEqual(['WHILE_CLOSED'])
  expect((r.store.get('tvAlerts') as Fed[]).map(a => a.name)).toEqual(['OTHERS', 'DAYS1', 'DAYS2', 'DAYS3', 'DAYS4', 'WHILE_CLOSED'])
  expect(r.store.get('tvCursor')).toEqual({ of: whose, id: '5' })
})

test('H: a quiet time kept over a feed with nothing in it ends with the first read', LONG, async ($, on) => {
  let box: Fed[] = []
  const r = await started($, on, { feed: feedOf(() => box) }, { tvFeed: FEED, tvAlerts: [], tvCursor: { of: whose, id: null, quietTo: NOW + 60_000 } })
  await r.clock.advance(11_000)
  expect(r.store.get('tvCursor')).toEqual({ of: whose, id: null })
  box = [{ id: '1', at: NOW + 20_000, name: 'NEW' }]
  await r.clock.advance(30_000)
  expect(loud(r)).toHaveLength(1)
})

test('H: a link of another account than the one read last (set by a window on 1.5.10): its days-old alerts come in without a word', LONG, async ($, on) => {
  const r = await started($, on, { feed: feedOf(() => four) }, { tvFeed: FEED, tvAlerts: [], tvCursor: { of: 'f'.repeat(20), id: '9' } })
  await r.clock.advance(31_000)
  expect(loud(r)).toEqual([])
  expect(r.store.get('tvCursor')).toEqual({ of: whose, id: '4' })
})

test('H: with neither the place read to nor the kept alerts readable, days-old ones are not told as new, and one that comes now is', LONG, async ($, on) => {
  on('store.get', {}, async (_, e, next) => {
    if (e.key === 'tvAlerts' || e.key === 'tvCursor') throw new Error('store busy')
    return next(e)
  })
  let box: Fed[] = four
  const r = await started($, on, { feed: feedOf(() => box) }, { tvFeed: FEED, tvAlerts: four, tvCursor: { of: whose, id: '4' } })
  await r.clock.advance(11_000)
  expect(loud(r)).toEqual([])
  box = [...four, { id: '5', at: NOW + 5_000, name: 'NEW' }]
  await r.clock.advance(20_000)
  expect(loud(r)).toHaveLength(1)
  // Nothing is written over what could not be read.
  expect([(r.store.get('tvAlerts') as Fed[]).length, r.store.get('tvCursor')]).toEqual([4, { of: whose, id: '4' }])
})

// ---- I: the numbers --------------------------------------------------------------------------------------------------

/** The unseen part as one coin's test says it, and as its row across coins does: the trades and what they made. */
const ofOne = (t: string) => /^Unseen \(last 30%[^:]*\): (\d+) trades?\b.*?all together (\S+?%)/m.exec(t)?.slice(1) ?? [t]
const ofRow = (t: string, coin: string) => new RegExp(`^· ${coin}: (\\d+) trades?\\b(?:.*?all together (\\S+?%))?`, 'm').exec(t)?.slice(1) ?? [t]
/** The lines on earlier tries and the desk's saved notes. */
const onTries = (t: string) => t.split('\n').filter(l => /earlier tr|saved notes/.test(l) && !/^Luck check/.test(l))

test('I: a funding rule on 15m makes the same trades across coins as on one coin, with one page of funding a coin', LONG, async ($, on) => {
  const d = await numbers($, on, { candles: () => rowsOf(wave(1601, M15), M15), funding: swing })
  const paged = () => d.w.requests.filter(x => x.includes('fundingHistory')).length
  for (const rule of ['funding crosses above 5 hold 8', 'funding < 5 hold 6']) {
    const from = paged()
    const both = await d.cmd('lab-test', `${rule} across LINK DOGE on 15m`)
    expect(paged() - from).toBeLessThanOrEqual(2)
    const alone = ofOne(await d.cmd('lab-test', `avax ${rule} on 15m`))
    expect(Number(alone[0])).toBeGreaterThan(9)
    expect([ofRow(both, 'LINK'), ofRow(both, 'DOGE')]).toEqual([alone, alone])
  }
})

test('I: the same with years of Binance candles, whose funding settles every 8 hours', LONG, async ($, on) => {
  const [cs, S8] = [wave(2403, H), 8 * H]
  let pages = 0
  const get = (u: string) => {
    if (!u.includes('fapi.binance.com')) return undefined
    const start = Number(new URL(u).searchParams.get('startTime') ?? 0)
    if (u.includes('/klines')) return { status: 200, text: JSON.stringify(cs.filter(c => c.t >= start).slice(0, 1500).map(c => [c.t, String(c.o), String(c.h), String(c.l), String(c.c), '10', c.t + H - 1])) }
    pages++
    const rows: unknown[] = []
    for (let t = Math.ceil(Math.max(start, NOW - 2600 * H) / S8) * S8; t < NOW && rows.length < 1000; t += S8) rows.push({ symbol: 'X', fundingTime: t, fundingRate: (t / S8) % 3 === 0 ? '0.0005' : '-0.0001' })
    return { status: 200, text: JSON.stringify(rows) }
  }
  const d = await numbers($, on, { get, candles: () => rowsOf(cs, H), funding: swing })
  for (const [rule, coins, one] of [['funding < 5 hold 3', 'LINK DOGE', 'avax'], ['funding > 5 hold 3', 'SUI NEAR', 'arb']] as const) {
    pages = 0
    const both = await d.cmd('lab-test', `${rule} across ${coins} on 1h deep`)
    expect(pages).toBe(2)
    const alone = ofOne(await d.cmd('lab-test', `${one} ${rule} on 1h deep`))
    expect(Number(alone[0])).toBeGreaterThan(10)
    expect(coins.split(' ').map(c => ofRow(both, c))).toEqual([alone, alone])
  }
})

test('I: a coin some hours old on 5m has missed no payment, so the Swarm says nothing of trades without funding', LONG, async ($, on) => {
  const at = { now: NOW }
  const M5 = 300_000
  const long = noisy(0.006, 405, M5)
  // Its candles begin five minutes after the hour, its first payment comes at the next full hour.
  const young = long.slice(long.findIndex(c => c.t % H === M5))
  const d = await numbers($, on, { candles: () => rowsOf(young, M5), funding: hourly(() => 1e-6, (young[0] as { t: number }).t) }, {}, at)
  const text = await d.cmd('lab-swarm', 'LINK 5m: close crosses above sma 6 hold 7; close crosses above sma 9 hold 6')
  expect(text).toMatch(/^Swarm: 2 rules on LINK 5m/)
  expect(text).not.toMatch(/Funding is counted from|older trades run without/)
})

test('I: tries are said to be left out of the luck check when they are: not while the ledger that holds them is read', LONG, async ($, on) => {
  const d = await numbers($, on, { candles: () => rowsOf(noisy(0.006), H), funding: hourly(() => 1e-6) })
  await d.cmd('lab-test', 'link rsi < 45 hold 9 on 1h')
  await d.cmd('lab-test', 'link rsi < 40 hold 9 on 1h')
  // The counts cannot be read: the earlier two are in the check, this one is not in the count, and that alone is said.
  d.busy.add('tries')
  const counts = await d.cmd('lab-test', 'link close crosses above sma 6 hold 6 on 1h')
  expect(counts).toMatch(/judged with all 3 tries on LINK 1h/)
  expect(onTries(counts)).toEqual(["The desk's saved notes could not be read just now, so this try is not in the count of tries. Run the same again in a minute."])
  // It is, once the same runs again.
  d.busy.clear()
  await d.cmd('lab-test', 'link close crosses above sma 6 hold 6 on 1h')
  expect((d.store.get('triesTotal') as Record<string, number>)['LINK 1h']).toBe(3)
  // What tells how many of the oldest had to go cannot be read.
  d.busy.add('ledgerMeta')
  const oldest = await d.cmd('lab-test', 'link close crosses above sma 6 hold 7 on 1h')
  expect(oldest).toMatch(/judged with all 4 tries on LINK 1h/)
  expect(onTries(oldest)).toEqual(["The desk's saved notes could not be read just now, so the luck check may miss some of your oldest tries on LINK 1h. Run the same again in a minute."])
  // The ledger itself: now they are out of it, and this one was not kept.
  d.busy.clear()
  d.busy.add('ledger')
  const out = await d.cmd('lab-test', 'link close crosses above sma 6 hold 8 on 1h')
  expect(onTries(out)).toEqual(["The desk's saved notes could not be read just now, so the luck check leaves your earlier tries on LINK 1h out and is a little kinder than it should be, and this try was not kept. Run the same again in a minute."])
  for (const t of [counts, oldest, out]) expect(t).not.toMatch(BANNED)
})

test('I: the same in the Swarm and across coins', LONG, async ($, on) => {
  const d = await numbers($, on, { candles: () => rowsOf(noisy(0.006), H), funding: hourly(() => 1e-6) })
  await d.cmd('lab-test', 'sui rsi < 45 hold 9 on 1h')
  await d.cmd('lab-test', 'arb rsi < 45 hold 9 on 1h')
  d.busy.add('triesTotal')
  const uncounted = "The desk's saved notes could not be read just now, so this try is not in the count of tries. Run the same again in a minute."
  expect(onTries(await d.cmd('lab-swarm', 'sui 1h: close crosses above sma 6 hold 7; close crosses above sma 9 hold 6'))).toEqual([uncounted.replace('this try is', 'these tries are')])
  const across = await d.cmd('lab-test', 'close crosses above sma 6 hold 6 across SUI ARB on 1h')
  expect(across).toMatch(/^· SUI: .*luck alone gives this/m)
  expect(onTries(across)).toEqual([uncounted])
  d.busy.clear()
  d.busy.add('ledgerMeta')
  expect(onTries(await d.cmd('lab-test', 'close crosses above sma 6 hold 7 across SUI ARB on 1h'))).toEqual(["The desk's saved notes could not be read just now, so the luck check may miss some of your oldest tries on these coins on 1h. Run the same again in a minute."])
})

test('I: an earlier try that sits out for two reasons is named in one line: a test, the Swarm and across coins', LONG, async ($, on) => {
  const at = { now: NOW }
  const b = brokers(() => at.now)
  let isBusy = true
  const get = (u: string) => (u.includes('fred.stlouisfed') ? (isBusy ? { status: 503, text: '' } : { status: 200, text: fred() }) : b.get(u))
  const d = await numbers($, on, { get, candles: () => rowsOf(noisy(0.006), H), funding: swing, markets: true }, {}, at)
  // On spot: funding is never there, VIX is busy just now, and volume starts with Kraken's own candles.
  const kept = ['funding > 5 and vix > 25 hold 5', 'funding > 5 hold 5', 'vix > 25 hold 5', 'volume > 5 and vix > 25 hold 5', 'volume > 5 and funding > 5 hold 5', 'volume > 5 hold 5'].flatMap(tried)
  d.store.set('ledger', { 'BTC 1h': kept, 'ETH 1h': kept })
  const where = 'BTC/USD Kraken 1h'
  const onVix = (n: string) => `2 earlier tries on ${n} read VIX, which could not be read just now, so the luck check leaves them out and is a little kinder than it should be. Asked again in a minute, all of them count.`
  const late = (n: string) => new RegExp(`^1 earlier try on ${n} reads volume, which the older candles don't carry, so the luck check counts it from .* on and is a little kinder than it should be\\.$`)
  const test1 = onTries(await d.cmd('lab-test', 'btc kraken close crosses above sma 6 hold 8 fee 0 on 1h'))
  expect(test1).toHaveLength(3)
  expect(test1.slice(0, 2)).toEqual([onVix(where), outSaid(where, 3)])
  expect(test1[2]).toMatch(late(where))
  const across = onTries(await d.cmd('lab-test', 'close crosses above sma 6 hold 8 fee 0 across eth kraken, btc kraken on 1h')).filter(l => l.includes('ETH/USD'))
  expect(across).toHaveLength(3)
  expect(across.slice(0, 2)).toEqual([onVix('ETH/USD Kraken 1h'), outSaid('ETH/USD Kraken 1h', 3)])
  // The Swarm judges the seen part, where no candle carries volume here: those sit out for good reason of their own.
  const swarm = onTries(await d.cmd('lab-swarm', 'btc kraken 1h: close crosses above sma 6 hold 7 fee 0; close crosses above sma 9 hold 9 fee 0'))
  const said = swarm.map(l => Number(/^(\d+) earlier/.exec(l)?.[1] ?? NaN)).reduce((x, y) => x + y, 0)
  expect([said, swarm.length]).toEqual([6, swarm.length])
  isBusy = false
})

test('I: a volume rule across Kraken coins and on the bench names Kraken, whose candles it ran on, and no other broker', LONG, async ($, on) => {
  const at = { now: NOW }
  const d = await numbers($, on, { get: brokers(() => at.now).get, candles: () => rowsOf(noisy(0.004), H), funding: hourly(() => 1e-6), markets: true }, {}, at)
  const from = (t: string) => /^Market data: .*$/m.exec(t)?.[0] ?? t
  const one = from(await d.cmd('lab-test', 'btc kraken volume > 5 and rsi < 45 hold 6 on 1h'))
  expect(one).not.toMatch(/Coinbase/)
  expect(from(await d.cmd('lab-test', 'volume > 5 and rsi < 45 hold 6 across btc kraken, eth kraken on 1h'))).toBe(one)
  // A rule on price alone reads the older candles too, and says so.
  expect(from(await d.cmd('lab-test', 'rsi < 45 hold 6 across btc kraken, eth kraken on 1h'))).toMatch(/Coinbase/)
  d.files.set('/data/lab-desk/workshop/bench.json', JSON.stringify([{ name: 'busy', words: 'volume > 5 and rsi < 45 hold 6 fee 0.4', coin: 'kraken:BTC/USD', interval: '1h', deep: false, since: NOW - 10 * 24 * H }]))
  expect(from(await d.cmd('lab-workshop', 'check'))).toBe(one)
  // Beside a rule on years of Binance candles each is named, with the older candles where a rule read them.
  const row = { name: 'years', words: 'rsi < 45 hold 6', coin: 'ETH', interval: '1d', deep: true, since: NOW - 10 * 24 * H }
  const mixed = async (words: string) => (d.files.set('/data/lab-desk/workshop/bench.json', JSON.stringify([{ ...row, name: 'own', words, coin: 'kraken:BTC/USD', interval: '1h', deep: false }, row])), from(await d.cmd('lab-workshop', 'check')))
  expect(await mixed('volume > 5 and rsi < 45 hold 6 fee 0.4')).toMatch(/^Market data: Kraken public API, .*Binance/)
  expect(await mixed('rsi < 45 hold 6 fee 0.4')).toMatch(/^Market data: Kraken public API \(older candles: Coinbase\), .*Binance/)
})

// ---- J: what the entry of 1.5.11 says --------------------------------------------------------------------------------

test('J: the entry of 1.5.11 keeps its form, in plain words, and says no more than the desk does', () => {
  const entry = RELEASES.find(r => r.v === '1.5.11')
  const more = entry?.more ?? []
  expect(more).toHaveLength(4)
  for (const l of [entry?.line ?? '', ...more]) {
    expect(l).not.toMatch(BANNED)
    expect(l).not.toMatch(/\b(only|sealed)\b/i)
    expect(l.length).toBeLessThanOrEqual(300)
  }
  // Practice hides the later prices of its own coin; the other coins of the watchlist stay live.
  expect(more.find(l => l.startsWith('Practice'))).toMatch(/ its own coin\b/)
  // Beside a window still on 1.5.10 a clear made here can come back (item A).
  expect(more.find(l => l.includes('older version'))).toMatch(/a mark or layer you cleared can come back/)
})

test('J: saved lists the PC cannot read for a moment are kept and come back by themselves, with nothing typed', LONG, async ($, on) => {
  const start = { marks: [level('BTC', 90_000, 'mine')], alerts: [alert('BTC', 990_000)], layers: [pins('BTC', 'my pins')], studies: ['ema 50'], watch: ['HYPE', 'DOGE'] }
  const d = await desk($, on, start, down => Object.keys(start).forEach(k => down.reads.add(k)))
  await d.say('lab-chart', 'BTC 1h')
  await d.clock.advance(5_000)
  d.down.reads.clear()
  await d.clock.advance(150_000)
  expect(d.store.size).toBeGreaterThan(4)
  expect([d.marks(), d.alerts(), d.layers(), d.kept('studies')]).toEqual([['BTC 90000 mine'], ['BTC 990000'], ['BTC my pins'], start.studies])
  // As the pane has them, before a word is typed.
  const read = await d.read()
  for (const x of ['EMA 50', '90,000', 'my pins', '990,000']) expect(read).toContain(x)
  expect(await d.say('lab-watch')).toMatch(/^Watchlist above the prompt: HYPE, DOGE /)
  expect(d.kept('watch')).toEqual(['HYPE', 'DOGE'])
  // The row above the prompt reads its prices first, or the file would end under it.
  await d.clock.advance(1_000)
})

// ---- K: one name in two windows --------------------------------------------------------------------------------------

/** The saved layers with the last value of each. */
const values = (d: Awaited<ReturnType<typeof desk>>) => (d.kept<Layer[]>('layers') ?? []).filter(l => l.name).map(l => `${l.name} ${l.points?.at(-1)?.[1]}`)
/** A layer another window paints now. */
const painted = (d: Awaited<ReturnType<typeof desk>>, name: string, v: number): Layer => ({ coin: 'BTC', name, pane: 'price', ink: '#2962ff', at: d.clock.now(), points: [[NOW - 2 * H, v]] })
const paint = (d: Awaited<ReturnType<typeof desk>>, name: string, v: number) => d.chart({ layers: [{ name, values: [v, v] }] })

test('K: a layer painted again in a window still on 1.5.10 is the one that stays, there two minutes later and after the next one', LONG, async ($, on) => {
  const d = await desk($, on, {})
  await d.say('lab-chart', 'BTC 1h')
  await paint(d, 'model', 1)
  await paint(d, 'mine', 7)
  await d.clock.advance(1_000)
  const theirs = painted(d, 'model', 2)
  d.old('layers', [theirs])
  await d.clock.advance(125_000)
  expect(values(d).sort()).toEqual(['mine 7', 'model 2'])
  await paint(d, 'other', 5)
  expect(values(d).sort()).toEqual(['mine 7', 'model 2', 'other 5'])
  // Painted again here since: that window saves its own older one once more, and the newer one is back.
  await d.clock.advance(1_000)
  await paint(d, 'model', 3)
  d.old('layers', [theirs, painted(d, 'theirs', 9)])
  await d.clock.advance(125_000)
  expect(values(d).sort()).toEqual(['mine 7', 'model 3', 'other 5', 'theirs 9'])
})

test('K: of two windows of this version, too, the layer painted last stays, and one cleared after that is gone', LONG, async ($, on) => {
  const d = await desk($, on, {})
  await d.say('lab-chart', 'BTC 1h')
  await paint(d, 'model', 1)
  await d.clock.advance(1_000)
  d.other<Layer>('layers', all => [...all.filter(l => l.name !== 'model'), painted(d, 'model', 2)])
  await paint(d, 'mine', 7)
  expect(values(d).sort()).toEqual(['mine 7', 'model 2'])
  d.other<Layer>('layers', all => all.filter(l => l.name !== 'model'))
  await paint(d, 'mine', 8)
  expect(values(d)).toEqual(['mine 8'])
})

test('K: a level drawn again with other words in the 1.5.10 window keeps those words, and one drawn again here keeps these', LONG, async ($, on) => {
  const d = await desk($, on, { marks: [level('BTC', 90_000, 'old'), level('BTC', 91_000)] })
  await d.say('lab-chart', 'BTC 1h')
  d.old('marks', [level('BTC', 91_000), level('BTC', 90_000, 'support')])
  await d.clock.advance(125_000)
  expect(await d.say('lab-mark', 'list')).toContain('level 90,000 support')
  await d.say('lab-mark', '91000 mine')
  // The old window saves its own list again, with the words that were there before.
  d.old('marks', [level('BTC', 91_000), level('BTC', 90_000, 'support'), level('BTC', 92_000)])
  await d.clock.advance(125_000)
  expect(d.marks().sort()).toEqual(['BTC 90000 support', 'BTC 91000 mine', 'BTC 92000'])
})

test('K: a level drawn there and drawn again here at once, before anything else was read, keeps the words given here', LONG, async ($, on) => {
  const d = await desk($, on, {})
  await d.say('lab-chart', 'BTC 1h')
  const theirs = level('BTC', 90_000, 'theirs')
  d.old('marks', [theirs])
  await d.say('lab-mark', '90000 mine')
  d.old('marks', [theirs, level('BTC', 92_000)])
  await d.clock.advance(125_000)
  expect(d.marks().sort()).toEqual(['BTC 90000 mine', 'BTC 92000'])
})

test('K: with three windows, what is drawn here stays also when another one has joined the list of 1.5.10 without it', LONG, async ($, on) => {
  const d = await desk($, on, {})
  await d.say('lab-chart', 'BTC 1h')
  await d.say('lab-mark', '90000 mine')
  await paint(d, 'mine', 7)
  await d.clock.advance(1_000)
  d.third('marks', [level('BTC', 95_000)])
  d.third('layers', [painted(d, 'theirs', 2)])
  await d.clock.advance(125_000)
  expect(d.marks().sort()).toEqual(['BTC 90000 mine', 'BTC 95000'])
  expect(values(d).sort()).toEqual(['mine 7', 'theirs 2'])
  // What is taken off after that is off.
  d.other<Mark>('marks', all => all.filter(m => m.price !== 90_000))
  expect(await d.say('lab-mark', 'list')).toMatch(/^BTC marks: level 95,000\./)
  expect(d.marks()).toEqual(['BTC 95000'])
})

// ---- L: what is read once at the start and could not be --------------------------------------------------------------

/** A session on a PC that cannot read what is saved while it starts (`keys`: these; else none), and can from `back` on. */
async function busyStart($: Engine, on: On, kept: Record<string, unknown>, opts: WorldOptions = {}, keys?: string[]) {
  let isBusy = true
  on('store.get', {}, async (_, e, next) => {
    if (isBusy && (!keys || keys.includes(e.key))) throw new Error('store busy')
    return next(e)
  })
  on('store.keys', {}, async (_, e, next) => {
    if (isBusy && !keys) throw new Error('store busy')
    return next(e)
  })
  on('prompt.submit', (_, e) => ({ text: e.text, context: e.context }) as never)
  const r = await started($, on, opts, kept)
  return { ...r, back: () => void (isBusy = false), tool: async (fields: Record<string, unknown>) => String((await $.tool.call({ tool: CHART_TOOL_NAME, ...fields } as never)).result ?? '') }
}
/** What rides along with a question typed to Claude. */
const along = async ($: Engine) => JSON.stringify((await $.prompt.submit({ text: 'and now?', context: [] } as never)) ?? {})

test('L: alerts, the feed and the address the PC could not read at the start come by themselves, with nothing typed and no chart open', LONG, async ($, on) => {
  const box = [...four]
  const r = await busyStart($, on, { tourStep: 0, tvFeed: FEED, tvAlerts: four, tvCursor: { of: whose, id: '4' }, tvWallet: WALLET, alerts: [alert('BTC', 50_000)] }, { feed: feedOf(() => box), position: () => stateOf([posRow('BTC', '0.25', '95000.0')]), orders: () => [] })
  r.back()
  box.push({ id: '5', at: NOW + 20_000, name: 'NEW' })
  await r.clock.advance(4 * 60_000)
  expect(loud(r)).toHaveLength(1)
  expect(r.heard.toasts.filter(t => /BTC is above 50,000/.test(t))).toHaveLength(1)
  // The position watch, too: the trade has no stop.
  expect(r.heard.toasts.filter(t => /no stop/i.test(t))).toHaveLength(1)
  expect(await r.run('lab-trades', '')).not.toMatch(/^Your trades on the chart: \/lab-trades 0x/)
})

test('L: the chart does not ride along while it is not known that the member turned that off, nor after', LONG, async ($, on) => {
  const r = await busyStart($, on, { tourStep: 0, context: false })
  await r.run('lab-chart', 'BTC 1h')
  expect(await along($)).not.toContain('chart on screen')
  r.back()
  await r.clock.advance(65_000)
  expect(await along($)).not.toContain('chart on screen')
  expect(await r.run('lab-chart', 'context')).toMatch(/^Context is off/)
  // Not turned off: it rides along once that is known.
  await r.run('lab-chart', 'context on')
  expect(await along($)).toContain('chart on screen')
})

test('L: a new member still gets the tour when the start could not read whether there was one', LONG, async ($, on) => {
  const r = await busyStart($, on, {})
  r.back()
  await r.clock.advance(35_000)
  expect(await r.run('lab', '')).toContain('Tour 1 of 3')
})

test('L: the line on the last visit comes once it can be read, and the place left is not written over before', LONG, async ($, on) => {
  const visit = { at: NOW - 30 * H, coin: 'SOL', tf: '4h', test: 'rsi < 35 hold 24', testOn: 'SOL 4h' }
  const r = await busyStart($, on, { tourStep: 0, lastVisit: visit, newSeen: RELEASES[0]?.v })
  await r.run('lab-chart', 'ETH 1h')
  await r.run('lab-chart', 'close')
  expect(r.store.get('lastVisit')).toEqual(visit)
  r.back()
  await r.clock.advance(35_000)
  // The pane's line, as closing it names it.
  expect(await r.tool({ tour: 'off' })).toContain('"Since last time" line is closed')
})

test('L: with the no-stop notice off and that not to be read just now, nothing is told; once it is read, what it says holds', LONG, async ($, on) => {
  const r = await busyStart($, on, { tourStep: 0, tvWallet: WALLET, stopNotice: false }, { position: () => stateOf([posRow('BTC', '0.25', '95000.0')]), orders: () => [] }, ['stopNotice'])
  await r.clock.advance(5 * 60_000)
  expect(r.heard.toasts).toEqual([])
  r.back()
  await r.clock.advance(60_000)
  expect(r.heard.toasts).toEqual([])
  r.store.set('stopNotice', true)
  await r.clock.advance(5 * 60_000)
  expect(r.heard.toasts.filter(t => /no stop/i.test(t))).toHaveLength(1)
})

// ---- M: a save that never ends ---------------------------------------------------------------------------------------

/** What a save of each note rides on. */
const SAVES: Record<string, [string, string][]> = {
  marks: [['lab-mark', '91000'], ['lab-mark', 'clear']],
  layers: [['chart', '']],
  alerts: [['lab-alert', 'BTC above 999999'], ['lab-alert', 'clear']],
  studies: [['lab-ind', 'ema 50']],
  layouts: [['lab-ind', 'ema 50'], ['lab-ind', 'save mine']],
  watch: [['lab-watch', 'ETH SOL'], ['lab-watch', 'off']],
  fees: [['lab-fee', '0.03'], ['lab-fee', 'reset']],
  context: [['lab-chart', 'context off']],
  tvWallet: [['lab-trades', WALLET], ['lab-trades', 'off']],
  stopNotice: [['lab-trades', 'notice off']],
  lastVisit: [['lab-chart', 'close']],
  newSeen: [['lab', '']],
  '*': [['lab-mark', '91000'], ['lab-ind', 'ema 50'], ['lab-watch', 'ETH SOL'], ['lab', ''], ['lab-alert', 'BTC above 999999'], ['lab-chart', 'close'], ['lab-chart', 'reset everything']],
}

for (const [key, words] of Object.entries(SAVES))
  test(`M: a save of ${key === '*' ? 'any note' : `"${key}"`} that never ends holds no reply up`, LONG, async ($, on) => {
    const d = await desk($, on, { tourStep: 0 })
    await d.say('lab-chart', 'BTC 1h')
    d.down.stuck.add(key)
    const slow: string[] = []
    for (const [command, args] of [...words, ...words]) {
      const from = d.clock.now()
      const got = await d.within(command === 'chart' ? d.chart({ layers: [model] }) : d.say(command, args), 30_000)
      const ms = d.clock.now() - from
      // Two seconds for one note; with none of them answering a little more, far under what a hook may take.
      if (got === null || ms > (key === '*' ? 5_000 : 2_500)) slow.push(`${command} ${args}: ${got === null ? 'no answer' : `${ms} ms`}`)
    }
    expect(slow).toEqual([])
  })

test('M: beside a window still on 1.5.10, a joined list whose save never ends holds no question up, and is saved later', LONG, async ($, on) => {
  const d = await desk($, on, {})
  await d.say('lab-chart', 'BTC 1h')
  await d.say('lab-mark', '90000 mine')
  await d.clock.advance(61_000)
  d.down.stuck.add('marks')
  d.old('marks', [level('BTC', 95_000)])
  // The look of the minute finds it first.
  await d.clock.advance(65_000)
  const from = d.clock.now()
  expect(await d.within($.prompt.submit({ text: 'and now?', context: [] } as never), 30_000)).not.toBe(null)
  expect(d.clock.now() - from).toBeLessThanOrEqual(2_500)
  d.down.stuck.clear()
  await d.clock.advance(65_000)
  expect(d.marks().sort()).toEqual(['BTC 90000 mine', 'BTC 95000'])
})

// ---- N: told while it could not be saved -----------------------------------------------------------------------------

const fifth = { id: '5', at: NOW + 60_000, name: 'FIVE' }
const sixth = { id: '6', at: NOW + 90_000, name: 'SIX' }
/** A price alert as the list has it, and as the note of what was said names it. */
const high = alert('BTC', 99_000)
const highOf = `BTC|above|99000|${high.at}||||`

test('N: TradingView alerts that come while they cannot be saved are told once, and kept as soon as they can be', LONG, async ($, on) => {
  let isBusy = false
  on('store.get', {}, async (_, e, next) => {
    if (isBusy && e.key === 'tvSince') throw new Error('store busy')
    return next(e)
  })
  const box: Fed[] = [...four]
  const r = await started($, on, { feed: feedOf(() => box) }, { tourStep: 0, tvFeed: FEED, tvAlerts: four, tvCursor: { of: whose, id: '4' } })
  await r.clock.advance(40_000)
  isBusy = true
  for (const a of [fifth, sixth]) {
    box.push(a)
    await r.clock.advance(35_000)
  }
  expect(loud(r)).toHaveLength(2)
  // The session closed now: the next one reads from before them, without a word up to the last one told.
  expect(r.store.get('tvCursor')).toEqual({ of: whose, id: '4', quietTo: sixth.at + 1 })
  isBusy = false
  await r.clock.advance(35_000)
  expect((r.store.get('tvAlerts') as Fed[]).map(a => a.name).slice(-2)).toEqual(['FIVE', 'SIX'])
  expect(r.store.get('tvCursor')).toEqual({ of: whose, id: '6' })
  expect(loud(r)).toHaveLength(2)
})

test('N: the next session brings those in without a word, and tells the one that came since', LONG, async ($, on) => {
  const box = [...four, { ...fifth, at: NOW - 3 * H }, { ...sixth, at: NOW - 2 * H }, { id: '7', at: NOW - H, name: 'SEVEN' }]
  const r = await started($, on, { feed: feedOf(() => box) }, { tourStep: 0, tvFeed: FEED, tvAlerts: four, tvCursor: { of: whose, id: '4', quietTo: NOW - 2 * H + 1 } })
  await r.clock.advance(31_000)
  expect(loud(r).map(t => /FIVE|SIX|SEVEN|more/.exec(t)?.[0])).toEqual(['SEVEN'])
  expect((r.store.get('tvAlerts') as Fed[]).map(a => a.name).slice(-3)).toEqual(['FIVE', 'SIX', 'SEVEN'])
})

test('N: a price alert told while the list could not be read again is noted as told', LONG, async ($, on) => {
  let isBusy = false
  on('store.get', {}, async (_, e, next) => {
    if (isBusy && e.key === 'alerts') throw new Error('store busy')
    return next(e)
  })
  const r = await started($, on, {}, { tourStep: 0, alerts: [high, alert('BTC', 199_000)] })
  isBusy = true
  r.w.setPrice('BTC', 99_500)
  await r.clock.advance(65_000)
  expect(r.heard.toasts.filter(t => /BTC is above 99,000/.test(t))).toHaveLength(1)
  expect(r.store.get('alerts')).toHaveLength(2)
  expect((r.store.get('alertsSaid') as { of?: string }[]).map(s => s.of)).toEqual([highOf])
})

test('N: and the next session does not tell it again, and takes it off the list', LONG, async ($, on) => {
  const r = await started($, on, {}, { tourStep: 0, alerts: [high, alert('BTC', 199_000)], alertsSaid: [{ text: 'BTC is above 99,000: now 99,500.', t: NOW - 60_000, of: highOf }] })
  r.w.setPrice('BTC', 99_400)
  await r.clock.advance(65_000)
  expect(r.heard.toasts).toEqual([])
  expect((r.store.get('alerts') as { price: number }[]).map(a => a.price)).toEqual([199_000])
})

// ---- O: indicators cleared while the saved ones could not be read ----------------------------------------------------

for (const [what, words, on1, after] of [
  ['/lab-ind clear', 'clear', [], ['ema 200', 'rsi 14']],
  ['a layout', 'load swing', ['ema 50', 'macd 12 26 9'], ['ema 200', 'rsi 14']],
] as const)
  test(`O: ${what} while the saved indicators could not be read says that they go, and undo brings them back`, LONG, async ($, on) => {
    const d = await desk($, on, { studies: ['ema 200', 'rsi 14'], layouts: { swing: ['ema 50', 'macd 12 26 9'] }, tourStep: 0 }, down => down.reads.add('studies'))
    const said = await d.say('lab-ind', words)
    expect(said).toContain('Your saved indicators could not be read just now. They will be cleared as soon as they can be; /lab-ind undo keeps them.')
    expect(said).not.toContain('come back by themselves')
    expect(await d.say('lab-ind')).toContain('They will be cleared as soon as they can be')
    d.down.reads.clear()
    await d.clock.advance(1_000)
    await d.say('lab-chart', 'BTC 1h')
    expect(d.kept('studies')).toEqual(on1)
    expect(await d.say('lab-ind', 'undo')).toMatch(/On the chart: EMA 200 · RSI 14\./)
    expect(d.kept('studies')).toEqual(after)
  })

test('O: an undo typed before the saved indicators could be read keeps them, with what else was added', LONG, async ($, on) => {
  const d = await desk($, on, { studies: ['ema 200', 'rsi 14'], tourStep: 0 }, down => down.reads.add('studies'))
  await d.say('lab-ind', 'ema 50')
  await d.say('lab-ind', 'clear')
  await d.say('lab-ind', 'bb')
  expect(await d.say('lab-ind', 'undo')).toMatch(/^Nothing is cleared\. On the chart: EMA 50 · .*They come back by themselves\./)
  d.down.reads.clear()
  await d.clock.advance(1_000)
  await d.say('lab-chart', 'BTC 1h')
  expect(d.kept('studies')).toEqual(['ema 200', 'rsi 14', 'ema 50', 'bb 20 2'])
})

test('O: a clear and its undo, both before the saved indicators could be read: they come back on the chart as they were', LONG, async ($, on) => {
  const d = await desk($, on, { studies: ['ema 200', 'rsi 14'], tourStep: 0 }, down => down.reads.add('studies'))
  await d.say('lab-ind', 'clear')
  await d.chart({ undo: true })
  d.down.reads.clear()
  await d.clock.advance(1_000)
  await d.say('lab-chart', 'BTC 1h')
  expect(await d.say('lab-ind', 'list')).toMatch(/On the chart: EMA 200 · RSI 14\./)
  expect(d.kept('studies')).toEqual(['ema 200', 'rsi 14'])
})

// ---- P: what could not be read is never said as empty or off ---------------------------------------------------------

/** Everything the member saved, and a store that gives nothing back. */
const full = {
  tourStep: 0,
  layers: [pins('BTC', 'model')],
  watch: ['DOGE', 'SOL'],
  tvFeed: FEED,
  tvAlerts: four,
  tvCursor: { of: whose, id: '4' },
  tvWallet: WALLET,
  stopNotice: false,
  context: false,
} as const
const UNREAD = /could not be read just now/
const ask = async ($: Engine, name: string, fields: Record<string, unknown>) => String((await $.tool.call({ tool: `mcp__lab-desk__chart_${name}`, ...fields } as never)).result ?? '')

test('P: an address, a link, a notice and a watchlist that could not be read are said so, never as none or off', LONG, async ($, on) => {
  const d = await desk($, on, { ...full }, down => down.reads.add('*'))
  await d.say('lab-chart', 'BTC 1h')
  const all: [string, string][] = []
  for (const [name, args] of [['lab-trades', ''], ['lab-trades', 'week'], ['lab-trades', 'review'], ['lab-trades', 'check'], ['lab-trades', 'notice'], ['lab-tv', ''], ['lab-chart', 'context'], ['lab-ind', 'save swing'], ['lab-scan', 'now'], ['lab-scan', 'rsi < 30']] as const) all.push([`/${name} ${args}`, await d.say(name, args)])
  for (const [what, said] of all) {
    expect([what, UNREAD.test(said)]).toEqual([what, true])
    expect([what, /No address|public Hyperliquid address|alerts: off|The no-stop notice is o|Context is o/.exec(said)?.[0]]).toEqual([what, undefined])
    expect([what, said.match(/^Next: /gm)?.length]).toEqual([what, 1])
  }
  expect(all[1]?.[1]).toBe('Your Hyperliquid address could not be read just now. Try again in a minute.\nNext: /lab-trades week')
})

test('P: the tools say the same, and layers that could not be read are not said as none', LONG, async ($, on) => {
  const d = await desk($, on, { ...full }, down => down.reads.add('*'))
  await d.say('lab-chart', 'BTC 1h')
  const held = 'Your layers could not be read just now, so nothing was cleared. Try again in a minute.'
  const cleared = await d.chart({ clear_layers: true })
  expect(cleared).toContain(held)
  expect(cleared.match(/Your layers could not be/g)).toHaveLength(1)
  expect(await d.chart({ remove_layers: ['model'] })).toContain(held)
  expect(await d.chart({ coin: 'BTC' })).toContain('Your layers could not be read just now. Ask again in a minute.')
  const trades = await ask($, 'trades', {})
  expect(trades).toMatch(UNREAD)
  expect(trades).not.toContain('No wallet set')
  const look = await ask($, 'second_look', { idea: 'long BTC', coin: 'BTC', side: 'long' })
  expect(look).toContain('Their Hyperliquid address could not be read just now')
  const list = await ask($, 'alerts', { action: 'list' })
  expect(list).toMatch(UNREAD)
  expect(list).not.toContain('are off')
  expect((d.kept('layers') as unknown[]).length).toBe(1)
})

for (const what of ['/lab-tv', 'chart_alerts'])
  test(`P: ${what} as the first thing asked, with no link and everything read, says off`, LONG, async ($, on) => {
    const d = await desk($, on, { tourStep: 0 })
    const said = what === '/lab-tv' ? await d.say('lab-tv', '') : await ask($, 'alerts', { action: 'list' })
    expect(said).toMatch(/TradingView alerts(: | are )off/)
    expect(said).not.toMatch(UNREAD)
  })

test('P: with everything read, the same questions are answered as before', LONG, async ($, on) => {
  const d = await desk($, on, { tourStep: 0 })
  await d.say('lab-chart', 'BTC 1h')
  expect(await d.say('lab-trades', '')).toContain('/lab-trades 0x… with your public Hyperliquid address')
  expect(await d.say('lab-tv', '')).toContain('TradingView alerts: off.')
  expect(await d.say('lab-trades', 'notice')).toContain('The no-stop notice is on.')
  expect(await d.say('lab-chart', 'context')).toContain('Context is on')
  expect(await d.chart({ clear_layers: true })).toContain('No layers were on BTC.')
  expect(await d.say('lab-scan', 'now')).not.toMatch(UNREAD)
  expect(await ask($, 'trades', {})).toContain('No wallet set.')
})

// ---- Q: twelve marks a coin, the newest stay -------------------------------------------------------------------------

const twelve = Array.from({ length: 12 }, (_, i) => level('BTC', 80_000 + i * 1_000, 'old'))
const pricesOf = (d: Awaited<ReturnType<typeof desk>>) => d.marks().map(m => Number(m.split(' ')[1]))
const FULL = /BTC keeps 12 marks, so the oldest came off\./

test('Q: a mark drawn while the saved ones could not be read is the newest of the twelve', LONG, async ($, on) => {
  const toasts: string[] = []
  on('ui.toast', {}, (_, e, next) => (toasts.push(String(e.text)), next(e)))
  const d = await desk($, on, { marks: twelve, tourStep: 0 }, down => down.reads.add('marks'))
  await d.say('lab-chart', 'BTC 1h')
  await d.say('lab-mark', '97500 new')
  d.down.reads.clear()
  await d.clock.advance(65_000)
  expect(pricesOf(d)).toEqual([...twelve.slice(1).map(m => m.price), 97_500])
  expect(toasts.filter(t => FULL.test(t))).toHaveLength(1)
  // The next one takes the oldest off, not that one.
  await d.say('lab-mark', '98500 newer')
  expect(pricesOf(d)).toEqual([...twelve.slice(2).map(m => m.price), 97_500, 98_500])
})

test('Q: the same with a list this version saved, and the words come once, also while nothing can be saved', LONG, async ($, on) => {
  const toasts: string[] = []
  on('ui.toast', {}, (_, e, next) => (toasts.push(String(e.text)), next(e)))
  const d = await desk($, on, { marks: [...twelve, { joined: 0 }], tourStep: 0 }, down => down.reads.add('marks'))
  await d.say('lab-chart', 'BTC 1h')
  await d.say('lab-mark', '97500 new')
  d.down.reads.clear()
  d.down.writes.add('marks')
  await d.clock.advance(5 * 60_000)
  expect(await d.say('lab-mark', 'list')).toMatch(/11\. level 91,000 old · 12\. level 97,500 new\./)
  expect(toasts.filter(t => FULL.test(t))).toHaveLength(1)
  d.down.writes.clear()
  await d.clock.advance(65_000)
  expect(pricesOf(d)).toEqual([...twelve.slice(1).map(m => m.price), 97_500])
  expect(toasts.filter(t => FULL.test(t))).toHaveLength(1)
})

test('Q: a full list joined with the one of a window on 1.5.10 keeps twelve, and says that the oldest came off', LONG, async ($, on) => {
  const toasts: string[] = []
  on('ui.toast', {}, (_, e, next) => (toasts.push(String(e.text)), next(e)))
  const d = await desk($, on, { marks: twelve, tourStep: 0 })
  await d.say('lab-chart', 'BTC 1h')
  await d.say('lab-mark', '92000 mine')
  // That window still has the first one, and draws two.
  d.old('marks', [twelve[0], level('BTC', 70_000, 'theirs'), level('BTC', 71_000, 'theirs'), level('ETH', 3_000, 'theirs')])
  await d.clock.advance(65_000)
  expect(pricesOf(d).filter(p => p !== 3_000)).toEqual([...twelve.slice(3).map(m => m.price), 92_000, 70_000, 71_000])
  expect(toasts.filter(t => FULL.test(t))).toHaveLength(1)
  await d.clock.advance(120_000)
  expect(toasts.filter(t => FULL.test(t))).toHaveLength(1)
})
