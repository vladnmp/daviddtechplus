// Price alerts: /lab-alert, the chart tool's alerts, the 30 s check, one toast and notification each.

import { expect, mock, test } from 'claude-code/testing'

import type { On } from 'claude-code'

import type { Market, PriceAlert } from '../types'
import { alertText, hitAlerts, hitText, missedText, parseAlert, reachedSince, saidLine } from '../hooks/alerts'
import { CHART_TOOL_NAME, READ_TOOL_NAME } from '../hooks/register'
import { NOW, PANE, candlesFixture, engine, typed } from './fixtures'
import type { World } from './fixtures'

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

const ctx = (coin: string, price: number) => ({ coin, price, prevDay: price, funding: null, openInterest: null, dayVolume: null })
const market: Market = { at: 0, coins: { BTC: ctx('BTC', 60000), SOL: ctx('SOL', 180) } }

test('typed alerts: coin, direction from where price is, past prices refused', async () => {
  expect(parseAlert('BTC above 65000', market, null, 1)).toEqual({ coin: 'BTC', dir: 'above', price: 65000, note: '', at: 1 })
  expect(parseAlert('sol 150 retest of the low', market, null, 1)).toEqual({ coin: 'SOL', dir: 'below', price: 150, note: 'retest of the low', at: 1 })
  expect(parseAlert('62k', market, 'BTC', 1)).toMatchObject({ coin: 'BTC', dir: 'above', price: 62000 })
  expect(parseAlert('BTC below 65000', market, null, 1)).toEqual({ error: 'BTC is already below 65,000 (now 60,000).' })
  expect(parseAlert('NOPE 5', market, null, 1)).toEqual({ error: 'No Hyperliquid perp named NOPE. E.g. /lab-alert BTC above 65000, or /lab-alert SOL rsi < 30.' })
  expect('error' in parseAlert('BTC above', market, null, 1)).toBe(true)
  const set = [parseAlert('BTC above 61000', market, null, 1), parseAlert('SOL below 170', market, null, 1)].filter(
    (x): x is Exclude<typeof x, { error: string }> => !('error' in x),
  )
  const next: Market = { at: 1, coins: { BTC: ctx('BTC', 61002), SOL: ctx('SOL', 175) } }
  const r = hitAlerts(set, next)
  expect(r.hit.map(h => alertText(h.alert))).toEqual(['BTC above 61,000'])
  expect(r.left.map(alertText)).toEqual(['SOL below 170'])
  expect(hitText(set[0]!, 61002)).toBe('BTC is above 61,000: now 61,002.')
})

test('/lab-alert sets, lists, removes and clears; a reached alert is said once and dropped', { timeoutMs: 20000 }, async ($, on) => {
  const w = engine(on)
  const clock = mock.clock(on, { now: NOW })
  const store = memStore(on)
  const toasts: string[] = []
  const notes: string[] = []
  on('ui.toast', (_, e) => {
    toasts.push(e.text)
    return { value: undefined }
  })
  on('ui.notify', (_, e) => {
    notes.push(e.text)
    return { value: { isSent: true, channel: 'client' as const } }
  })
  const price = w.price('BTC')
  const set = (await $.command.run(typed('lab-alert', `BTC above ${Math.round(price + 100)}`))).text ?? ''
  expect(set).toMatch(/^Alert set: BTC above [\d,]+\. The desk tells you once/)
  await $.command.run(typed('lab-alert', `BTC ${Math.round(price - 5000)} deep dip`))
  const list = (await $.command.run(typed('lab-alert', ''))).text ?? ''
  expect(list).toMatch(/1\. BTC above [\d,]+\n2\. BTC below [\d,]+ \(deep dip\)/)
  expect(store.get('alerts')).toHaveLength(2)
  expect((await $.command.run(typed('lab-alert', 'remove 2'))).text).toMatch(/^Removed BTC below/)
  // Price moves past the level: the next check says it once and drops it.
  w.setPrice('BTC', price + 200)
  await clock.advance(31_000)
  expect(toasts.filter(t => t.startsWith('Alert: BTC is above'))).toHaveLength(1)
  expect(notes.filter(t => t.startsWith('BTC is above'))).toHaveLength(1)
  expect(store.get('alerts')).toEqual([])
  await clock.advance(31_000)
  expect(toasts.filter(t => t.startsWith('Alert:'))).toHaveLength(1)
  for (const t of [set, list, ...toasts, ...notes]) expect(t).not.toMatch(/\b(buy|sell|signals?|targets?|edge)\b/i)
})

test('Claude sets alerts through the chart tool and sees them in its report', { timeoutMs: 20000 }, async ($, on) => {
  const w = engine(on)
  mock.clock(on, { now: NOW })
  memStore(on)
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const p = w.price('BTC')
  const r = await $.tool.call({ tool: CHART_TOOL_NAME, coin: 'BTC', alerts: [{ price: Math.round(p * 1.1), note: 'range top' }, { price: Math.round(p * 0.5), direction: 'above' }] })
  const text = String(r.result ?? r.deny)
  expect(text).toMatch(/Alert set: BTC above [\d,]+ \(range top\)\./)
  expect(text.split('The desk tells you once when it gets there, while Claude Code is open. A price reached while it was closed is told at the next open.')).toHaveLength(2)
  expect(text).toMatch(/BTC is already above [\d,]+/)
  // 1.5.5 (stream P): the waiting list is numbered, the numbers remove_alerts and /lab-alert remove take.
  expect(text).toMatch(/Alerts waiting: 1\) BTC above [\d,]+ \(range top\)\./)
})

test('the desktop footer counts the alerts still waiting, and says nothing when none wait', { timeoutMs: 20000 }, async ($, on) => {
  const w = engine(on)
  mock.clock(on, { now: NOW })
  memStore(on)
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const price = w.price('BTC')
  const foot = async () => {
    const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
    const text = (await ui.find({ type: 'Text', text: /Prices from Hyperliquid/ }))?.text
    await ui.unmount()
    return text
  }
  expect(await foot()).toBe('READ-ONLY. Prices from Hyperliquid, updated 12:00 UTC.')
  await $.command.run(typed('lab-alert', `BTC above ${Math.round(price + 100)}`))
  expect(await foot()).toBe('READ-ONLY. Prices from Hyperliquid, updated 12:00 UTC. 1 alert waiting.')
  await $.command.run(typed('lab-alert', `BTC below ${Math.round(price - 100)}`))
  expect(await foot()).toBe('READ-ONLY. Prices from Hyperliquid, updated 12:00 UTC. 2 alerts waiting.')
  await $.command.run(typed('lab-alert', 'clear'))
  expect(await foot()).toBe('READ-ONLY. Prices from Hyperliquid, updated 12:00 UTC.')
})

// A level reached while the desk was not checking (Claude Code closed, the PC asleep, practice) is still told once.

const H = 3_600_000

/** BTC-like 1h candles up to NOW (highs under 97,700, lows over 94,500); the one that opened at `at` reaches `high`. */
function rowsWith(at: number, high: number) {
  return candlesFixture(60).map(r => (r.t === at ? { ...r, h: high.toFixed(1) } : r))
}

/** Flat 1h candles at `base` up to NOW; the one that opened at `at` reaches `high`. */
function flatRows(base: number, at: number, high: number) {
  return Array.from({ length: 60 }, (_, k) => {
    const t = NOW - (60 - k) * H
    return { t, T: t + H - 1, s: 'X', i: '1h', o: base.toFixed(2), c: base.toFixed(2), h: (t === at ? high : base).toFixed(2), l: base.toFixed(2), v: '1.0', n: 1 }
  })
}

const candleReads = (w: World) => w.requests.filter(b => b.includes('candleSnapshot')).length

/** What each candle read asked Hyperliquid for. */
const candleAsks = (w: World) =>
  w.requests.filter(b => b.includes('candleSnapshot')).map(b => (JSON.parse(b) as { req: { interval: string; startTime: number } }).req)

function heard(on: On): { toasts: string[]; notes: string[] } {
  const toasts: string[] = []
  const notes: string[] = []
  on('ui.toast', (_, e) => {
    toasts.push(e.text)
    return { value: undefined }
  })
  on('ui.notify', (_, e) => {
    notes.push(e.text)
    return { value: { isSent: true, channel: 'client' as const } }
  })
  return { toasts, notes }
}

const btcAbove = (price: number, at: number): PriceAlert => ({ coin: 'BTC', dir: 'above', price, note: '', at })

test('reachedSince: the first candle since the alert was set and the desk last checked that reached the price', () => {
  const c = (t: number, h: number, l: number) => ({ t, o: (h + l) / 2, h, l, c: (h + l) / 2, v: 1 })
  const up = btcAbove(100_000, NOW - 10 * H)
  const down: PriceAlert = { coin: 'BTC', dir: 'below', price: 90_000, note: '', at: NOW - 10 * H }
  const candles = [c(NOW - 11 * H, 100_500, 89_000), c(NOW - 9 * H, 100_100, 89_900), c(NOW - 5 * H, 100_200, 96_000), c(NOW - 4 * H, 100_900, 89_500), c(NOW - H, 98_000, 97_000)]
  expect(reachedSince(up, candles, NOW - 8 * H)).toEqual({ t: NOW - 5 * H, price: 100_200 })
  expect(reachedSince(down, candles, NOW - 8 * H)).toEqual({ t: NOW - 4 * H, price: 89_500 })
  // Since the last check only: with no check, the 9 h candle counts.
  expect(reachedSince(up, candles, 0)).toEqual({ t: NOW - 9 * H, price: 100_100 })
  // A wick in a candle that opened before the alert was set never counts.
  expect(reachedSince(up, candles.slice(0, 1), 0)).toBe(null)
  expect(reachedSince(down, candles.slice(0, 1), 0)).toBe(null)
  expect(reachedSince({ ...up, at: NOW - 3 * H }, candles, NOW - 8 * H)).toBe(null)
  expect(reachedSince(up, [c(NOW - 2 * H, 99_999, 95_000)], NOW - 8 * H)).toBe(null)
  expect(reachedSince(up, [], NOW - 8 * H)).toBe(null)
  expect(missedText(up, { t: Date.UTC(2026, 11, 6, 3, 10), price: 100_050 }, 98_700)).toBe('BTC got to 100,000 while the desk was not checking (6 Dec, about 03:10 UTC). Now 98,700.')
  expect(missedText({ ...up, note: 'range top' }, { t: NOW - 3 * H, price: 100_050 }, 98_700.5)).toBe('BTC got to 100,000 while the desk was not checking (16 Nov, about 09:00 UTC). Now 98,701. range top.')
})

test('saidLine: the last 24 hours only, newest first, at most 10 with how many there were, nothing when none', () => {
  expect(saidLine([], NOW)).toBe('')
  expect(saidLine([{ text: 'old.', t: NOW - 25 * H }], NOW)).toBe('')
  const said = [1, 2, 3, 4].map(k => ({ text: `T${k}.`, t: NOW - (5 - k) * H }))
  expect(saidLine([{ text: 'old.', t: NOW - 25 * H }, ...said], NOW)).toBe('Alerts said lately: T4. (16 Nov 11:00 UTC) · T3. (16 Nov 10:00 UTC) · T2. (16 Nov 09:00 UTC) · T1. (16 Nov 08:00 UTC)')
  const many = Array.from({ length: 12 }, (_, k) => ({ text: `T${k + 1}.`, t: NOW - (12 - k) * 60_000 }))
  const line = saidLine(many, NOW)
  expect(line).toMatch(/^Alerts said lately \(the newest 10 of 12\): T12\. /)
  expect(line.match(/T\d+\./g)).toHaveLength(10)
})

test('an alert reached overnight is told once on the next check with when it got there, then dropped', { timeoutMs: 20000 }, async ($, on) => {
  const w = engine(on, { candles: () => rowsWith(NOW - 3 * H, 100_050) })
  const clock = mock.clock(on, { now: NOW })
  const store = memStore(on)
  const { toasts, notes } = heard(on)
  // A second BTC alert that is never reached keeps the check running.
  store.set('alerts', [btcAbove(100_000, NOW - 9 * H), btcAbove(120_000, NOW - 9 * H)])
  store.set('alertsSeenAt', NOW - 8 * H)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  // Starting the check for alerts kept from an earlier session keeps the gap.
  expect(store.get('alertsSeenAt')).toBe(NOW - 8 * H)
  await clock.advance(31_000)
  const said = 'BTC got to 100,000 while the desk was not checking (16 Nov, about 09:00 UTC). Now 97,123.'
  expect(toasts.filter(t => t.startsWith('Alert:'))).toEqual([`Alert: ${said}`])
  expect(notes).toEqual([said])
  expect(store.get('alerts')).toEqual([btcAbove(120_000, NOW - 9 * H)])
  // One candle read for the coin, both alerts checked on it: the 8 h gap on 1m candles (its first minutes count too), from before the last check.
  expect(candleReads(w)).toBe(1)
  const ask = candleAsks(w)[0]
  expect({ interval: ask?.interval, isFromSeen: (ask?.startTime ?? Infinity) <= NOW - 8 * H }).toEqual({ interval: '1m', isFromSeen: true })
  expect((store.get('alertsSeenAt') as number) > NOW).toBe(true)
  expect(store.get('alertsSaid')).toEqual([{ text: said, t: store.get('alertsSeenAt'), isMissed: true }])
  // A second check says nothing and, with no gap now, reads no candles.
  await clock.advance(31_000)
  expect(toasts.filter(t => t.startsWith('Alert:'))).toHaveLength(1)
  expect(candleReads(w)).toBe(1)
  expect(store.get('alerts')).toHaveLength(1)
  for (const t of [...toasts, ...notes]) expect(t).not.toMatch(/\b(buy|sell|signals?|targets?|edge)\b/i)
})

test('an alert on a coin Hyperliquid no longer lists reads no candles and never holds the stamp', { timeoutMs: 20000 }, async ($, on) => {
  const w = engine(on)
  const clock = mock.clock(on, { now: NOW })
  const store = memStore(on)
  const { toasts } = heard(on)
  store.set('alerts', [{ coin: 'NOPE', dir: 'above', price: 5, note: '', at: NOW - 9 * H }])
  store.set('alertsSeenAt', NOW - 8 * H)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await clock.advance(31_000)
  expect({ reads: candleReads(w), moved: (store.get('alertsSeenAt') as number) > NOW, said: toasts.filter(t => t.startsWith('Alert:')) }).toEqual({ reads: 0, moved: true, said: [] })
})

test('with no gap since the last check no candles are read, and the reply says it also tells what passed while closed', { timeoutMs: 20000 }, async ($, on) => {
  const w = engine(on)
  const clock = mock.clock(on, { now: NOW })
  const store = memStore(on)
  const { toasts } = heard(on)
  const set = (await $.command.run(typed('lab-alert', `BTC above ${Math.round(w.price('BTC') + 500)}`))).text ?? ''
  expect(set).toMatch(/^Alert set: BTC above [\d,]+\. The desk tells you once when it gets there, while Claude Code is open\. A price reached while it was closed is told at the next open\.\nNext: \/lab-alert list$/)
  // The first alert stamps the time, so the check never reaches back before it.
  expect(store.get('alertsSeenAt')).toBe(NOW)
  for (let k = 0; k < 3; k++) await clock.advance(31_000)
  expect(candleReads(w)).toBe(0)
  expect((store.get('alertsSeenAt') as number) > NOW + 60_000).toBe(true)
  expect(toasts.filter(t => t.startsWith('Alert:'))).toEqual([])
  expect(store.get('alerts')).toHaveLength(1)
})

test('a failed candle read changes nothing: the alert waits, and the next check that reads the gap tells it', { timeoutMs: 20000 }, async ($, on) => {
  let isDown = true
  engine(on, {
    candles: () => {
      if (isDown) throw new Error('busy')
      return flatRows(180, NOW - 3 * H, 205)
    },
  })
  const clock = mock.clock(on, { now: NOW })
  const store = memStore(on)
  const { toasts } = heard(on)
  store.set('alerts', [{ coin: 'SOL', dir: 'above', price: 200, note: 'range top', at: NOW - 8 * H }])
  store.set('alertsSeenAt', NOW - 7 * H)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await clock.advance(31_000)
  expect(toasts.filter(t => t.startsWith('Alert:'))).toEqual([])
  expect(store.get('alerts')).toHaveLength(1)
  expect(store.get('alertsSeenAt')).toBe(NOW - 7 * H)
  isDown = false
  await clock.advance(31_000)
  expect(toasts.filter(t => t.startsWith('Alert:'))).toEqual(['Alert: SOL got to 200 while the desk was not checking (16 Nov, about 09:00 UTC). Now 182.35. range top.'])
  expect(store.get('alerts')).toEqual([])
})

test('a price still past the level now gets the live words, not the missed ones', { timeoutMs: 20000 }, async ($, on) => {
  const w = engine(on, { candles: () => rowsWith(NOW - 3 * H, 100_050) })
  const clock = mock.clock(on, { now: NOW })
  const store = memStore(on)
  const { toasts } = heard(on)
  store.set('alerts', [btcAbove(96_000, NOW - 6 * H)])
  store.set('alertsSeenAt', NOW - 5 * H)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await clock.advance(31_000)
  expect(toasts.filter(t => t.startsWith('Alert:'))).toEqual(['Alert: BTC is above 96,000: now 97,123.'])
  expect(candleReads(w)).toBe(0)
  expect(store.get('alerts')).toEqual([])
})

test('chart_read says the alerts said lately after one, nothing with none, and reset forgets both keys', { timeoutMs: 20000 }, async ($, on) => {
  const w = engine(on)
  const clock = mock.clock(on, { now: NOW })
  const store = memStore(on)
  heard(on)
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const readNow = async () => String((await $.tool.call({ tool: READ_TOOL_NAME, candles: 1 })).result ?? '')
  expect(await readNow()).not.toMatch(/Alerts said lately/)
  const price = w.price('BTC')
  const level = Math.round(price + 100)
  await $.command.run(typed('lab-alert', `BTC above ${level}`))
  w.setPrice('BTC', price + 200)
  await clock.advance(31_000)
  const said = `BTC is above ${level.toLocaleString('en-US')}: now ${(price + 200).toLocaleString('en-US')}. (16 Nov 12:00 UTC)`
  const lines = (await readNow()).split('\n')
  expect(lines.filter(l => l.startsWith('Alerts said lately'))).toEqual([`Alerts said lately: ${said}`])
  expect({ said: store.has('alertsSaid'), seen: store.has('alertsSeenAt') }).toEqual({ said: true, seen: true })
  await $.command.run(typed('lab-chart', 'reset everything'))
  expect({ said: store.has('alertsSaid'), seen: store.has('alertsSeenAt') }).toEqual({ said: false, seen: false })
})

test('a gap over 5 days is read on 1h candles; an empty answer (a coin no longer traded) is read, so the stamp moves and the alert waits', { timeoutMs: 20000 }, async ($, on) => {
  const w = engine(on, { candles: () => [] })
  const clock = mock.clock(on, { now: NOW })
  const store = memStore(on)
  const { toasts } = heard(on)
  store.set('alerts', [btcAbove(100_000, NOW - 158 * H)])
  store.set('alertsSeenAt', NOW - 150 * H)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await clock.advance(31_000)
  const ask = candleAsks(w)[0]
  expect({
    interval: ask?.interval,
    isFromSeen: (ask?.startTime ?? Infinity) <= NOW - 150 * H,
    moved: (store.get('alertsSeenAt') as number) > NOW,
    waiting: (store.get('alerts') as unknown[]).length,
    said: toasts.filter(t => t.startsWith('Alert:')),
  }).toEqual({ interval: '1h', isFromSeen: true, moved: true, waiting: 1, said: [] })
})

test('an hour read says the hour as a span', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { candles: () => rowsWith(NOW - 3 * H, 100_050) })
  const clock = mock.clock(on, { now: NOW })
  const store = memStore(on)
  const { toasts } = heard(on)
  store.set('alerts', [btcAbove(100_000, NOW - 158 * H)])
  store.set('alertsSeenAt', NOW - 150 * H)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await clock.advance(31_000)
  expect(toasts.filter(t => t.startsWith('Alert:'))).toEqual(['Alert: BTC got to 100,000 while the desk was not checking (16 Nov, between 09:00 and 10:00 UTC). Now 97,123.'])
})

test('a weekend gap reads 5m candles; alerts kept from 1.4.6 (no stamp yet) are read from when each was set', { timeoutMs: 20000 }, async ($, on) => {
  const w = engine(on, { candles: () => rowsWith(NOW - 3 * H, 100_050) })
  const clock = mock.clock(on, { now: NOW })
  const store = memStore(on)
  const { toasts } = heard(on)
  store.set('alerts', [btcAbove(100_000, NOW - 72 * H)])
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await clock.advance(31_000)
  const ask = candleAsks(w)[0]
  expect({
    interval: ask?.interval,
    isFromSet: (ask?.startTime ?? Infinity) <= NOW - 72 * H,
    said: toasts.filter(t => t.startsWith('Alert:')),
    waiting: store.get('alerts'),
    moved: (store.get('alertsSeenAt') as number) > NOW,
  }).toEqual({
    interval: '5m',
    isFromSet: true,
    said: ['Alert: BTC got to 100,000 while the desk was not checking (16 Nov, about 09:00 UTC). Now 97,123.'],
    waiting: [],
    moved: true,
  })
})

test('chart_read tells the alerts said lately even before a chart is open', { timeoutMs: 20000 }, async ($, on) => {
  engine(on)
  mock.clock(on, { now: NOW })
  const store = memStore(on)
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  store.set('alertsSaid', [{ text: 'SOL got to 200 while the desk was not checking (16 Nov, about 09:00 UTC). Now 182.35.', t: NOW - H }])
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const lines = String((await $.tool.call({ tool: READ_TOOL_NAME, candles: 1 })).result ?? '').split('\n')
  expect(lines).toEqual([
    'No chart is open. Call chart with a coin to open one.',
    'Alerts said lately: SOL got to 200 while the desk was not checking (16 Nov, about 09:00 UTC). Now 182.35. (16 Nov 11:00 UTC)',
    // The return line /lab says, read from the store only, once a session (1.5.5).
    'Since last time: 1 alert came true.',
    expect.stringMatching(/^New in \d+\.\d+\.\d+: /),
  ])
})

test('a candle read slower than the 30 s check never tells an alert twice', { timeoutMs: 20000 }, async ($, on) => {
  let held = 0
  const clock = mock.clock(on, { now: NOW })
  engine(on, {
    candles: () => rowsWith(NOW - 3 * H, 100_050),
    // The first candle read hangs past the next check, which reads again and tells it.
    delay: body => (body.includes('candleSnapshot') && held++ === 0 ? clock.sleep(45_000) : undefined),
  })
  const store = memStore(on)
  const { toasts, notes } = heard(on)
  store.set('alerts', [btcAbove(100_000, NOW - 9 * H)])
  store.set('alertsSeenAt', NOW - 8 * H)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  for (let k = 0; k < 4; k++) await clock.advance(31_000)
  expect({ held, said: toasts.filter(t => t.startsWith('Alert:')).length, notes: notes.length, waiting: store.get('alerts') }).toEqual({ held: 2, said: 1, notes: 1, waiting: [] })
})

test('a failed read of when the desk last checked holds the gap: the alert waits, then is told', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { candles: () => rowsWith(NOW - 3 * H, 100_050) })
  const clock = mock.clock(on, { now: NOW })
  const store = new Map<string, unknown>()
  let isBusy = true
  on('store.get', (_, e) => {
    if (e.key === 'alertsSeenAt' && isBusy) throw new Error('store busy')
    return { value: store.get(e.key) }
  })
  on('store.set', (_, e) => (store.set(e.key, e.value), { value: undefined }))
  on('store.delete', (_, e) => (store.delete(e.key), { value: undefined }))
  on('store.keys', () => ({ value: [...store.keys()] }))
  const { toasts } = heard(on)
  store.set('alerts', [btcAbove(100_000, NOW - 9 * H)])
  store.set('alertsSeenAt', NOW - 8 * H)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await clock.advance(31_000)
  const first = { said: toasts.filter(t => t.startsWith('Alert:')), seenAt: store.get('alertsSeenAt') }
  isBusy = false
  await clock.advance(31_000)
  expect({ first, said: toasts.filter(t => t.startsWith('Alert:')) }).toEqual({
    first: { said: [], seenAt: NOW - 8 * H },
    said: ['Alert: BTC got to 100,000 while the desk was not checking (16 Nov, about 09:00 UTC). Now 97,123.'],
  })
})

test('a market alert reached while the desk was not checking is told even when the markets read is down at the check', { timeoutMs: 20000 }, async ($, on) => {
  const w = engine(on, { isXyzDown: true, candles: coin => (coin === 'xyz:GOLD' ? flatRows(3800, NOW - 3 * H, 4050) : candlesFixture(60)) })
  const clock = mock.clock(on, { now: NOW })
  const store = memStore(on)
  const { toasts } = heard(on)
  store.set('alerts', [{ coin: 'xyz:GOLD', dir: 'above', price: 4000, note: '', at: NOW - 9 * H }, { coin: 'xyz:GOLD', dir: 'above', price: 5000, note: '', at: NOW - 9 * H }])
  store.set('alertsSeenAt', NOW - 8 * H)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await clock.advance(31_000)
  expect(candleReads(w)).toBe(1)
  expect(toasts.filter(t => t.startsWith('Alert:'))).toEqual(['Alert: Gold got to 4,000 while the desk was not checking (16 Nov, about 09:00 UTC). Now 3,800.'])
  expect(store.get('alerts')).toEqual([{ coin: 'xyz:GOLD', dir: 'above', price: 5000, note: '', at: NOW - 9 * H }])
})

test('r3b B: while a market alert holds the stamp, a crypto alert checked live is never told as missed on a wick', { timeoutMs: 20000 }, async ($, on) => {
  const M5 = 300_000
  // A BTC candle that opened a minute after the last check reached 98,500; the live price stays 97,123 at every check.
  const btc = () =>
    Array.from({ length: 30 }, (_, k) => {
      const t = NOW - 20 * M5 + k * M5 + 60_000
      return { t, T: t + M5 - 1, s: 'BTC', i: '5m', o: '97000.0', c: '97000.0', h: (k === 20 ? 98_500 : 97_100).toFixed(1), l: '96900.0', v: '1.0', n: 1 }
    })
  engine(on, { isXyzDown: true, candles: coin => (coin === 'BTC' ? btc() : flatRows(3800, NOW - 3 * H, 3900)) })
  const clock = mock.clock(on, { now: NOW })
  const store = memStore(on)
  const { toasts } = heard(on)
  store.set('alerts', [{ coin: 'xyz:GOLD', dir: 'above', price: 5000, note: '', at: NOW - H }, btcAbove(98_000, NOW - H)])
  store.set('alertsSeenAt', NOW)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  for (let k = 0; k < 6; k++) await clock.advance(31_000)
  expect(toasts.filter(t => t.startsWith('Alert:'))).toEqual([])
  expect((store.get('alerts') as PriceAlert[]).map(a => a.coin)).toEqual(['xyz:GOLD', 'BTC'])
  // The market alert still holds its stamp, so its gap is read once markets are back.
  expect(store.get('alertsSeenAt')).toBe(NOW)
})

test('round 2: while the markets read is down a waiting market alert holds the stamp; once markets are back the stamp moves on', { timeoutMs: 20000 }, async ($, on) => {
  const opts = { isXyzDown: true, markets: true, candles: (coin: string) => (coin === 'xyz:GOLD' ? flatRows(3800, NOW - 3 * H, 3900) : candlesFixture(60)) }
  engine(on, opts)
  const clock = mock.clock(on, { now: NOW })
  const store = memStore(on)
  const { toasts } = heard(on)
  store.set('alerts', [{ coin: 'xyz:GOLD', dir: 'above', price: 5000, note: '', at: NOW - 9 * H }])
  store.set('alertsSeenAt', NOW - 8 * H)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await clock.advance(31_000)
  expect(store.get('alertsSeenAt')).toBe(NOW - 8 * H)
  opts.isXyzDown = false
  await clock.advance(61_000)
  expect(store.get('alertsSeenAt')).toBeGreaterThan(NOW)
  expect(toasts.filter(t => t.startsWith('Alert:'))).toEqual([])
  expect((store.get('alerts') as PriceAlert[]).map(a => a.coin)).toEqual(['xyz:GOLD'])
})
