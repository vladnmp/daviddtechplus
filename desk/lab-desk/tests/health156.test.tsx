// 1.5.6 B4: the desk says when it is not checking. After 3 alert checks in a row that could not read what they needed,
// the status line (also with no chart) and chart_read's main reply say since when; never a chart tool reply. The line
// goes at the first good check. A 429 skips the next 1, then 2, then 4 checks. An alert said on this PC only (the
// notification did not go out) is told once in the next chart_read.

import { expect, mock, test } from 'claude-code/testing'

import type { On } from 'claude-code'
import type { Engine } from 'claude-code/testing'

import { CHART_TOOL_NAME, READ_TOOL_NAME } from '../hooks/register'
import { nextSuggestion } from '../hooks/tour'
import { BAND, NOW, candlesFixture, engine, typed } from './fixtures'
import type { WorldOptions } from './fixtures'

/** $.store beneath the plugin, readable by the test. */
function memStore(on: On, start: Record<string, unknown> = {}): Map<string, unknown> {
  const m = new Map(Object.entries(start))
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

/** Toasts (text and how long they stay) kept for the test; a notification goes out unless `isSent` is false. */
function heard(on: On, isSent = true): { text: string; timeoutMs?: number }[] {
  const toasts: { text: string; timeoutMs?: number }[] = []
  on('ui.toast', (_, e) => {
    toasts.push({ text: e.text, timeoutMs: e.timeoutMs })
    return { value: undefined }
  })
  on('ui.notify', () => ({ value: isSent ? { isSent: true, channel: 'client' as const } : { isSent: false, reason: 'no-channel' as const } }))
  return toasts
}

const START = { cwd: '/', surface: 'terminal', isInteractive: true } as const
const LINE = 'Alerts not checked since 12:02 UTC'
const BANNED = /\b(buy|sell|signals?|targets?|edge)\b|expected move/i

/** A world with one far price alert set at 12:00 and four good checks, the last at 12:02; fetches go down after. */
async function setUp($: Engine, on: On, opts: WorldOptions = {}) {
  const o: WorldOptions = { ...opts, now: () => clock.now() }
  const w = engine(on, o)
  const clock = mock.clock(on, { now: NOW })
  const store = memStore(on)
  const toasts = heard(on)
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  await $.session.start(START)
  await $.command.run(typed('lab-alert', `BTC above ${Math.round(w.price('BTC') + 5000)}`))
  for (let k = 0; k < 4; k++) await clock.advance(30_000)
  const readText = async () => String((await $.tool.call({ tool: READ_TOOL_NAME } as never)).result)
  return { w, o, clock, store, toasts, readText }
}

test('B4-1, B4-2: no line after 1 or 2 missed checks; after 3 the status line and chart_read say the last good check', { timeoutMs: 60_000 }, async ($, on) => {
  const { w, o, clock, readText } = await setUp($, on)
  o.isFetchDown = true
  const said = () => w.statuses.filter(s => s?.includes('not checked'))
  await clock.advance(30_000)
  expect(said()).toEqual([])
  expect(await readText()).not.toContain('not checked')
  await clock.advance(30_000)
  expect(said()).toEqual([])
  expect(await readText()).not.toContain('not checked')
  await clock.advance(30_000)
  expect(w.statuses.at(-1)).toBe(`Lab desk READ-ONLY · ${LINE}`)
  const r = await readText()
  expect(r).toContain(`${LINE}: Hyperliquid did not answer.`)
  expect(r.split(LINE)).toHaveLength(2)
  // One Next line, bare, and it runs as typed.
  expect(r.match(/^Next: .*$/gm)).toEqual(['Next: /lab-alert list'])
  expect(nextSuggestion(r)).toBe('/lab-alert list')
  expect(r).not.toMatch(BANNED)
})

test('B4-3: ten missed checks keep the same time; the first good check takes the line away', { timeoutMs: 60_000 }, async ($, on) => {
  const { w, o, clock, readText } = await setUp($, on)
  o.isFetchDown = true
  for (let k = 0; k < 10; k++) await clock.advance(30_000)
  expect(w.statuses.at(-1)).toBe(`Lab desk READ-ONLY · ${LINE}`)
  expect(new Set(w.statuses.filter(s => s?.includes('not checked')))).toEqual(new Set([`Lab desk READ-ONLY · ${LINE}`]))
  expect(await readText()).toContain(`${LINE}: Hyperliquid did not answer.`)
  o.isFetchDown = false
  await clock.advance(30_000)
  expect(w.statuses.at(-1)).toBeUndefined()
  expect(await readText()).not.toContain('not checked')
})

test('with a chart open the words come right after the head of the status line; closing the chart keeps them', { timeoutMs: 60_000 }, async ($, on) => {
  const { w, o, clock, readText } = await setUp($, on)
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  o.isFetchDown = true
  for (let k = 0; k < 3; k++) await clock.advance(30_000)
  expect(w.statuses.at(-1)).toMatch(new RegExp(`^Lab desk READ-ONLY · ${LINE} · `))
  const r = await readText()
  expect(r).toContain(`${LINE}: Hyperliquid did not answer.`)
  // The chart tool's own reply never carries it.
  const chart = String((await $.tool.call({ tool: CHART_TOOL_NAME, coin: 'BTC' } as never)).result)
  expect(chart).not.toContain('not checked')
  await $.command.run(typed('lab-chart', 'close'))
  await clock.settle()
  expect(w.statuses.at(-1)).toBe(`Lab desk READ-ONLY · ${LINE}`)
})

test('removing the last alert while its checks fail takes the line away: nothing is left to check', { timeoutMs: 60_000 }, async ($, on) => {
  const { w, o, clock, readText } = await setUp($, on)
  o.isFetchDown = true
  for (let k = 0; k < 3; k++) await clock.advance(30_000)
  expect(w.statuses.at(-1)).toBe(`Lab desk READ-ONLY · ${LINE}`)
  expect((await $.command.run(typed('lab-alert', 'remove 1'))).text).toMatch(/^Removed BTC above /)
  expect(w.statuses.at(-1)).toBeUndefined()
  expect(await readText()).not.toContain('not checked')
})

test('an alert set after a reset in the middle of failing checks starts its own count: nothing said of the old ones', { timeoutMs: 60_000 }, async ($, on) => {
  const { w, o, clock, readText } = await setUp($, on)
  o.isFetchDown = true
  for (let k = 0; k < 3; k++) await clock.advance(30_000)
  expect(w.statuses.at(-1)).toBe(`Lab desk READ-ONLY · ${LINE}`)
  await $.command.run(typed('lab-chart', 'reset'))
  expect((await $.command.run(typed('lab-chart', 'reset everything'))).text).toMatch(/wiped/)
  expect(w.statuses.at(-1)).toBeUndefined()
  o.isFetchDown = false
  await $.command.run(typed('lab-alert', `BTC above ${Math.round(w.price('BTC') + 5000)}`))
  // Before its first check, no line about the alerts the reset took away.
  expect(await readText()).not.toContain('not checked')
  await clock.advance(30_000)
  expect(w.statuses.filter(s => s?.includes('not checked')).at(-1)).toBe(`Lab desk READ-ONLY · ${LINE}`)
  expect(w.statuses.at(-1)).toBeUndefined()
})

test('the status line with no chart leaves the watchlist band as it is', { timeoutMs: 60_000 }, async ($, on) => {
  const { w, o, clock } = await setUp($, on)
  await $.command.run(typed('lab-watch', ''))
  o.isFetchDown = true
  for (let k = 0; k < 3; k++) await clock.advance(30_000)
  expect(w.statuses.at(-1)).toBe(`Lab desk READ-ONLY · ${LINE}`)
  const band = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect(await band.findAll({ type: 'Button' })).toHaveLength(4)
  expect((await band.find({ type: 'Button', key: 'coin-BTC' }))?.text).toMatch(/^BTC [\d,]+ [+-][\d.]+%$/)
  await band.unmount()
})

test('a 429 skips the next 1, then 2, then 4 checks; each skipped check is a miss, so the line comes on the third', { timeoutMs: 60_000 }, async ($, on) => {
  let isBusy = false
  const w = engine(on, { now: () => clock.now(), candleStatus: () => (isBusy ? 429 : undefined) })
  const clock = mock.clock(on, { now: NOW })
  memStore(on)
  heard(on)
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  await $.session.start(START)
  const set = (await $.command.run(typed('lab-alert', 'BTC close > 9000000 on 1h'))).text ?? ''
  expect(set).toMatch(/^Alert set: /)
  isBusy = true
  const reads = () => (w.tally.candleSnapshot ?? []).filter(t => t > NOW).map(t => (t - NOW) / 1000)
  for (let k = 0; k < 12; k++) await clock.advance(30_000)
  // Kept a minute, the read made when the alert was set serves +30 s; then reads at +60 (429), skip +90, +120 (429),
  // skip +150 and +180, +210 (429), skip four, +360 (429).
  expect(reads()).toEqual([60, 120, 210, 360])
  expect(w.statuses.filter(s => s?.includes('not checked'))[0]).toBe('Lab desk READ-ONLY · Alerts not checked since 12:00 UTC')
  const r = String((await $.tool.call({ tool: READ_TOOL_NAME } as never)).result)
  expect(r).toContain('Alerts not checked since 12:00 UTC: Hyperliquid asked us to wait.')
  isBusy = false
  for (let k = 0; k < 5; k++) await clock.advance(30_000)
  expect(reads().at(-1)).toBe(510)
  expect(w.statuses.at(-1)).toBeUndefined()
})

test('B4-5: an alert said on this PC only is told once in chart_read; a chart call between keeps it and its reply says none of it', { timeoutMs: 60_000 }, async ($, on) => {
  const w = engine(on, { now: () => clock.now() })
  const clock = mock.clock(on, { now: NOW })
  const store = memStore(on)
  const toasts = heard(on, false)
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  await $.session.start(START)
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const p = w.price('BTC')
  const level = Math.round(p + 100)
  await $.command.run(typed('lab-alert', `BTC above ${level}`))
  w.setPrice('BTC', p + 250)
  for (let k = 0; k < 4; k++) await clock.advance(30_000)
  const alert = toasts.filter(t => t.text.startsWith('Alert: BTC'))
  expect(alert).toHaveLength(1)
  expect(alert[0]?.timeoutMs).toBe(15_000)
  const kept = (store.get('alertsUnsent') ?? []) as { text: string; t: number }[]
  expect(kept).toHaveLength(1)
  expect(kept[0]?.t).toBeGreaterThan(NOW)
  const at = new Date(kept[0]?.t ?? 0).toISOString().slice(11, 16)
  const words = `Said on this PC only, not sent as a notification: Alert BTC above ${level.toLocaleString('en-US')} at ${at} UTC.`
  // A chart call first: its reply says none of it and gets no Next from it (in this world it has none of its own); the
  // kept alert waits for chart_read.
  const chart = String((await $.tool.call({ tool: CHART_TOOL_NAME, coin: 'BTC' } as never)).result)
  expect(chart).not.toMatch(/Said on this PC only|not checked|Desk reads:/)
  expect((chart.match(/^Next: /gm) ?? []).length).toBeLessThanOrEqual(1)
  expect(chart).toMatch(/^Chart: BTC 1h/)
  expect(store.get('alertsUnsent')).toHaveLength(1)
  const first = String((await $.tool.call({ tool: READ_TOOL_NAME } as never)).result)
  expect(first).toContain(words)
  expect(first).not.toMatch(BANNED)
  // chart_read itself writes nothing; the next call that is not read-only empties the kept list.
  expect(store.get('alertsUnsent')).toHaveLength(1)
  expect(String((await $.tool.call({ tool: READ_TOOL_NAME } as never)).result)).not.toContain('Said on this PC only')
  await $.command.run(typed('lab-alert', ''))
  expect(store.has('alertsUnsent')).toBe(false)
  expect(String((await $.tool.call({ tool: READ_TOOL_NAME } as never)).result)).not.toContain('Said on this PC only')
})

test('an alert whose notification went out is not kept as said on this PC only', { timeoutMs: 60_000 }, async ($, on) => {
  const w = engine(on, { now: () => clock.now() })
  const clock = mock.clock(on, { now: NOW })
  const store = memStore(on)
  heard(on, true)
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  await $.session.start(START)
  const p = w.price('BTC')
  await $.command.run(typed('lab-alert', `BTC above ${Math.round(p + 100)}`))
  w.setPrice('BTC', p + 250)
  await clock.advance(30_000)
  expect(store.has('alertsUnsent')).toBe(false)
  expect(String((await $.tool.call({ tool: READ_TOOL_NAME } as never)).result)).not.toContain('Said on this PC only')
})

test('alert checks the desk held back (its own reads past 1,000 a minute) are misses too, and say so', { options: { forecast: 'off' }, timeoutMs: 90_000 }, async ($, on) => {
  const heavy = candlesFixture(5_000)
  const w = engine(on, { now: () => clock.now(), candles: coin => (coin === 'BTC' ? candlesFixture(60) : heavy) })
  const clock = mock.clock(on, { now: NOW })
  memStore(on)
  const toasts = heard(on)
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  await $.session.start(START)
  await $.command.run(typed('lab-alert', `BTC above ${Math.round(w.price('BTC') + 5000)}`))
  await clock.advance(30_000)
  // Three rounds of the AI looking through twelve charts of 5,000 candles (asked, never held back): over 1,000 a minute.
  for (let round = 0; round < 3; round++) {
    for (const coin of ['ETH', 'SOL', 'HYPE', 'kPEPE', 'ETH', 'SOL', 'HYPE', 'kPEPE', 'ETH', 'SOL', 'HYPE', 'kPEPE']) await $.tool.call({ tool: CHART_TOOL_NAME, coin, interval: '1h' } as never)
    await clock.advance(30_000)
  }
  expect(w.statuses.at(-1)).toMatch(/^Lab desk READ-ONLY · Alerts not checked since 12:00 UTC · /)
  const r = String((await $.tool.call({ tool: READ_TOOL_NAME } as never)).result)
  expect(r).toContain('Alerts not checked since 12:00 UTC: the desk held back its own reads.')
  expect(r).toMatch(/^Desk reads: [\d,]+ (?:of Hyperliquid's 1,200 a minute for this PC|this minute, over the 1,200 a minute .*) \(top [\d,]+ in the last 10 min\); background reads waited above 600\.$/m)
  expect(toasts.filter(t => /failed|Could not/i.test(t.text))).toEqual([])
})

test('practice: chart_read keeps an unsent alert to itself, not used up, and says it once the chart is live again', { timeoutMs: 60_000 }, async ($, on) => {
  const w = engine(on, { now: () => clock.now() })
  const clock = mock.clock(on, { now: NOW })
  memStore(on)
  heard(on, false)
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  await $.session.start(START)
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const p = w.price('BTC')
  const level = Math.round(p + 100)
  const words = `Said on this PC only, not sent as a notification: Alert BTC above ${level.toLocaleString('en-US')} at `
  await $.command.run(typed('lab-alert', `BTC above ${level}`))
  w.setPrice('BTC', p + 250)
  await clock.advance(30_000)
  const readText = async () => String((await $.tool.call({ tool: READ_TOOL_NAME } as never)).result)
  await $.command.run(typed('lab-chart', 'practice 10'))
  for (let k = 0; k < 2; k++) {
    const r = await readText()
    expect(r).not.toContain('Said on this PC only')
    expect(r).not.toContain(level.toLocaleString('en-US'))
  }
  await $.command.run(typed('lab-chart', 'practice off'))
  expect(await readText()).toContain(words)
  expect(await readText()).not.toContain('Said on this PC only')
})

test('a notification that is refused or fails is not sent: the alert is kept and told once', { timeoutMs: 60_000 }, async ($, on) => {
  const w = engine(on, { now: () => clock.now() })
  const clock = mock.clock(on, { now: NOW })
  const store = memStore(on)
  const toasts: string[] = []
  on('ui.toast', (_, e) => {
    toasts.push(e.text)
    return { value: undefined }
  })
  // A hook that refuses makes $.ui.notify reject (index.d.ts: "Rejects on a hook's { deny }, and on a failed write").
  on('ui.notify', () => ({ deny: 'no notifications here' }))
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  await $.session.start(START)
  const p = w.price('BTC')
  await $.command.run(typed('lab-alert', `BTC above ${Math.round(p + 100)}`))
  w.setPrice('BTC', p + 250)
  await clock.advance(30_000)
  expect(toasts.filter(t => t.startsWith('Alert: BTC'))).toHaveLength(1)
  expect(store.get('alertsUnsent')).toHaveLength(1)
  expect(String((await $.tool.call({ tool: READ_TOOL_NAME } as never)).result)).toContain('Said on this PC only, not sent as a notification: Alert BTC above ')
})

test('a Gold alert is not checked while the markets read is down, though the crypto read works; a BTC alert alone is', { timeoutMs: 60_000 }, async ($, on) => {
  const { w, o, clock, readText } = await setUp($, on, { markets: true })
  o.isXyzDown = true
  // Only the BTC alert waits: its price comes, so every check is a good one.
  for (let k = 0; k < 6; k++) await clock.advance(30_000)
  expect(w.statuses.filter(s => s?.includes('not checked'))).toEqual([])
  o.isXyzDown = false
  await clock.advance(15_000)
  expect((await $.command.run(typed('lab-alert', 'gold 3900'))).text).toMatch(/^Alert set: Gold above 3,900/)
  await clock.advance(15_000)
  // The last markets read is good for a minute, then 3 checks in a row miss Gold.
  o.isXyzDown = true
  for (let k = 0; k < 6; k++) await clock.advance(30_000)
  // The BTC alert goes on being checked, so the line names the other one (1.5.7).
  expect(w.statuses.at(-1)).toMatch(/^Lab desk READ-ONLY · Alerts not checked for Gold since 12:0[56] UTC$/)
  const r = await readText()
  expect(r).toMatch(/Alerts not checked for Gold since 12:0[56] UTC: Hyperliquid did not answer for it\. Your other alert is checked as usual\./)
  expect(r.match(/^Next: .*$/gm)).toEqual(['Next: /lab-alert list'])
  o.isXyzDown = false
  await clock.advance(30_000)
  expect(w.statuses.at(-1)).toBeUndefined()
  expect(await readText()).not.toContain('not checked')
})

/** Answers held for the test: while `isHeld`, every info request waits until `release()`. */
function gate() {
  const waiting: (() => void)[] = []
  const g = {
    isHeld: false,
    delay: () => (g.isHeld ? new Promise<void>(res => void waiting.push(res)) : undefined),
    release: () => {
      g.isHeld = false
      for (const res of waiting.splice(0)) res()
    },
  }
  return g
}

test('reads that never answer are misses too: after 3 of them the line comes; the first good check takes it away', { timeoutMs: 60_000 }, async ($, on) => {
  const g = gate()
  const { w, clock, readText } = await setUp($, on, { delay: g.delay })
  g.isHeld = true
  // The check at 12:02:30 hangs: known at the next beat, so its miss is counted at 12:03:00.
  for (let k = 0; k < 3; k++) await clock.advance(30_000)
  expect(w.statuses.filter(s => s?.includes('not checked'))).toEqual([])
  await clock.advance(30_000)
  expect(w.statuses.at(-1)).toBe(`Lab desk READ-ONLY · ${LINE}`)
  g.release()
  await clock.advance(30_000)
  expect(w.statuses.at(-1)).toBeUndefined()
  expect(await readText()).not.toContain('not checked')
})

test('a check that hung and then failed is one miss, not two', { timeoutMs: 60_000 }, async ($, on) => {
  const g = gate()
  const { w, o, clock } = await setUp($, on, { delay: g.delay })
  g.isHeld = true
  await clock.advance(30_000)
  // From here every read fails at once: the hung check is miss 1 at 12:03:00, that check itself miss 2.
  g.isHeld = false
  o.isFetchDown = true
  await clock.advance(30_000)
  // The hung one ends now, as a failure: counted already.
  g.release()
  await clock.advance(1_000)
  expect(w.statuses.filter(s => s?.includes('not checked'))).toEqual([])
  await clock.advance(29_000)
  expect(w.statuses.at(-1)).toBe(`Lab desk READ-ONLY · ${LINE}`)
})

test('checks that all answer late tell one crossing once; the same level set again later is told again', { timeoutMs: 60_000 }, async ($, on) => {
  const g = gate()
  const w = engine(on, { now: () => clock.now(), delay: g.delay })
  const clock = mock.clock(on, { now: NOW })
  const store = memStore(on)
  const toasts = heard(on)
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  await $.session.start(START)
  const p = w.price('BTC')
  const level = `BTC above ${Math.round(p + 100)}`
  await $.command.run(typed('lab-alert', level))
  await clock.advance(60_000)
  g.isHeld = true
  w.setPrice('BTC', p + 250)
  for (let k = 0; k < 4; k++) await clock.advance(30_000)
  g.release()
  for (let k = 0; k < 2; k++) await clock.advance(30_000)
  const told = () => toasts.filter(t => t.text.startsWith('Alert: ')).length
  expect(told()).toBe(1)
  expect(store.get('alertsSaid')).toHaveLength(1)
  w.setPrice('BTC', p)
  await clock.advance(30_000)
  expect((await $.command.run(typed('lab-alert', level))).text).toMatch(/^Alert set: BTC above/)
  w.setPrice('BTC', p + 250)
  await clock.advance(30_000)
  expect(told()).toBe(2)
})

test('an alert set after the one before it was removed: the line says when it was set, not the last check of the old one', { timeoutMs: 60_000 }, async ($, on) => {
  // The first alert's last good check is at 12:02.
  const { w, o, clock } = await setUp($, on)
  await $.command.run(typed('lab-alert', 'remove 1'))
  await clock.advance(8 * 60_000)
  expect((await $.command.run(typed('lab-alert', `BTC above ${Math.round(w.price('BTC') + 6000)}`))).text).toMatch(/^Alert set: BTC above/)
  o.isFetchDown = true
  for (let k = 0; k < 3; k++) await clock.advance(30_000)
  expect(w.statuses.at(-1)).toBe('Lab desk READ-ONLY · Alerts not checked since 12:10 UTC')
})

for (const [what, seenAt, clockTime] of [
  ['the last check of the session before, 3 hours ago', NOW - 3 * 3_600_000 + 5 * 60_000, '09:05'],
  ['its first check when the last one is over a day old', NOW - 25 * 3_600_000, '12:00'],
] as const) {
  test(`Hyperliquid down from the start of a session: the line says ${what}`, { timeoutMs: 60_000 }, async ($, on) => {
    const w = engine(on, { now: () => clock.now(), isFetchDown: true })
    const clock = mock.clock(on, { now: NOW })
    memStore(on, { alertsSeenAt: seenAt, alerts: [{ coin: 'BTC', dir: 'above', price: 200_000, note: '', at: NOW - 30 * 3_600_000 }] })
    heard(on)
    await $.session.start(START)
    for (let k = 0; k < 3; k++) await clock.advance(30_000)
    expect(w.statuses.at(-1)).toBe(`Lab desk READ-ONLY · Alerts not checked since ${clockTime} UTC`)
  })
}
