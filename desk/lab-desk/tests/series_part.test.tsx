// VIX, DVOL and open interest files that can not be topped up or read back whole (wider audit, 22 Dec 2026): the last
// value kept is not carried on to today, the reply says up to which day a series goes, and a part read is never saved.

import { expect, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

import type { On } from 'claude-code'

import type { Candle } from '../types'
import { packPoints, parseVix, readDvol, unpackPoints, valuesAtClose, withExtras } from '../hooks/deep'
import type { Point } from '../hooks/deep'
import { BANNED, H, NOW, rangeDesk, typed } from './fixtures-c'

const D = 86_400_000
const M = 60_000
const TODAY = Math.floor(NOW / D) * D
const day = (t: number) => new Date(t).toISOString().slice(0, 10)
const DEEP = 'D:/kept/deep/'

type Answer = { status: number; text: string }

/** The desk with a data folder of its own: `kept` files written `age` ago (the module's own copies are dropped first). */
async function desk($: Engine, on: On, kept: Record<string, Point[]>, get: (url: string) => Answer | undefined, age = 2 * D) {
  const files = new Set<string>()
  on('process.hookEnv', () => ({ value: { CLAUDE_PLUGIN_DATA: 'D:/kept' } }))
  on('fs.stat', (_, e, next) => (files.has(e.path.replaceAll('\\', '/')) ? { value: { kind: 'file' as const, isLink: false, size: 1, mtimeMs: NOW - age } } : next(e)))
  const w = await rangeDesk($, on, 'desktop', { get })
  await $.command.run(typed('lab-chart', 'reset everything'))
  const keep = (name: string, rows: readonly Point[]) => {
    files.add(DEEP + name)
    w.files.set(DEEP + name, packPoints(rows))
  }
  for (const [name, rows] of Object.entries(kept)) keep(name, rows)
  return {
    keep,
    saved: () => [...w.files.keys()].filter(k => k.startsWith(DEEP)),
    text: (name: string) => w.files.get(DEEP + name),
    pass: async (ms: number) => void (await w.clock.advance(ms)),
    after: async (words: string) => String((await $.command.run(typed('lab-after', words))).text ?? ''),
  }
}

const casesOf = (text: string) => Number(/(\d+) cases? from/.exec(text)?.[1] ?? 0)

// ---- VIX ------------------------------------------------------------------------------------------------------------

/** VIX at 28 up to 40 days ago, 15 since: each weekday's close, known the next midnight. */
const CALM = TODAY - 40 * D
const vixDays: Point[] = []
for (let t = TODAY - 400 * D; t < TODAY; t += D) if (new Date(t).getUTCDay() % 6 !== 0) vixDays.push({ t: t + D, v: t < CALM ? 28 : 15 })
const vixCsv = (rows: readonly Point[]) => ['observation_date,VIXCLS', ...rows.map(p => `${day(p.t - D)},${p.v}`)].join('\n')
const vixKept = vixDays.filter(p => p.t <= CALM)
const vixEnd = day((vixKept.at(-1) as Point).t - D)
/** The last day a candle counts with that last value: its own next day while FRED is busy, else 6 days (a long weekend and FRED's delay). */
const vixBusy = `VIX read up to ${vixEnd} (FRED was busy), and its last value counts until ${day((vixKept.at(-1) as Point).t)}; candles after that don't count for it. Ask again in a minute.`
const vixOver = `VIX read up to ${vixEnd}, and its last value counts until ${day((vixKept.at(-1) as Point).t + 6 * D - 1)}; candles after that don't count for it.`
const RULE = 'BTC close crosses above ema 5 and vix > 25 on 1h'

test('FRED does not answer, or sends an error page: the last VIX is not carried on to today, and the reply says where it ends', { timeoutMs: 90_000 }, async ($, on) => {
  const state: { isUp: boolean; down: Answer; asked: number } = { isUp: true, down: { status: 503, text: '' }, asked: 0 }
  const get = (url: string) => (/fred/i.test(url) ? (state.asked++, state.isUp ? { status: 200, text: vixCsv(vixDays) } : state.down) : undefined)
  const d = await desk($, on, { 'vix.json': vixKept }, get)
  const well = await d.after(RULE)
  const cases = casesOf(well)
  expect(cases).toBeGreaterThan(9)
  expect(well).not.toMatch(/read (only )?up to/)
  for (const down of [{ status: 504, text: '<html><body>504 Gateway Time-out</body></html>' }, { status: 200, text: '' }]) {
    await $.command.run(typed('lab-chart', 'reset everything'))
    d.keep('vix.json', vixKept)
    Object.assign(state, { isUp: false, down })
    const text = await d.after(RULE)
    expect(text).toContain(`; candles before that don't count for it. ${vixBusy}`)
    // The same cases as with FRED well: none after VIX fell to 15.
    expect(casesOf(text)).toBe(cases)
    expect(text).not.toMatch(BANNED)
    // The page was no answer: the file is not stamped as read just now, and FRED is asked again as soon as the person asks.
    const asked = state.asked
    state.isUp = true
    await d.pass(M)
    const again = await d.after(RULE)
    expect(state.asked).toBe(asked + 1)
    expect(again).not.toMatch(/read (only )?up to/)
    expect(casesOf(again)).toBe(cases)
  }
})

test('a test across coins says where a series ends as well, once for all of them', { timeoutMs: 90_000 }, async ($, on) => {
  const d = await desk($, on, { 'vix.json': vixKept }, url => (/fred/i.test(url) ? { status: 503, text: '' } : undefined))
  const text = String((await $.command.run(typed('lab-test', 'vix > 25 hold 10 across BTC ETH on 1h'))).text ?? '')
  expect(text).toMatch(/BTC/)
  expect(text.split(vixBusy)).toHaveLength(2)
  expect(text).not.toMatch(BANNED)
  expect(d.text('vix.json')).toBe(packPoints(vixKept))
})

test('FRED answers, but its own series stopped 40 days ago: said the same way, without "busy"', { timeoutMs: 60_000 }, async ($, on) => {
  const d = await desk($, on, {}, url => (/fred/i.test(url) ? { status: 200, text: vixCsv(vixKept) } : undefined))
  const text = await d.after(RULE)
  expect(text).toContain(vixOver)
  expect(text).not.toContain('busy')
  // Nothing newer than 6 days past the end counts, and the reply says so: the last case is dated on a day it names.
  const lastCase = /cases? from \d{4}-\d\d-\d\d \d\d:\d\d to (\d{4}-\d\d-\d\d)/.exec(text)?.[1] ?? ''
  expect(lastCase > vixEnd).toBe(true)
  expect(vixOver.includes(`until ${lastCase};`)).toBe(true)
  expect(casesOf(text)).toBeGreaterThan(9)
})

test('a holiday is blank at FRED: no value that day, never 0, also in a file kept before', { timeoutMs: 60_000 }, async ($, on) => {
  expect(parseVix('observation_date,VIXCLS\n2025-12-24,13.47\n2025-12-25,\n2025-12-26,13.60')).toEqual([
    { t: Date.UTC(2025, 11, 25), v: 13.47 },
    { t: Date.UTC(2025, 11, 27), v: 13.6 },
  ])
  const zeros = vixDays.map((p, i) => (i % 25 === 24 ? { ...p, v: 0 } : { ...p, v: 20 }))
  const d = await desk($, on, { 'vix.json': zeros }, () => undefined, H)
  expect(await d.after('BTC vix < 15 on 4h')).toMatch(/^History: BTC 4h, vix < 15, then 10 candles on\. 0 cases from /)
})

test('a value counts for a long weekend, not for a week: VIX 6 days, DVOL 2, open interest an hour and 3 of its steps', async () => {
  const hours = (n: number): Candle[] => Array.from({ length: n }, (_, i) => ({ t: TODAY + i * H, o: 1, h: 1, l: 1, c: 1, v: 1 }))
  const x = withExtras(hours(200), H, { vix: [{ t: TODAY, v: 17 }], dvol: [{ t: TODAY, v: 60 }], oi: [{ t: TODAY, v: 5 }] })
  const upTo = (k: 'vx' | 'dv' | 'oi') => x.findLastIndex(c => c[k] !== null) + 1
  expect([upTo('vx'), upTo('dv'), upTo('oi')]).toEqual([6 * 24, 2 * 24, 4])
  // With no limits given, as before; `end` is the first close that has no value.
  expect(valuesAtClose(hours(4), [{ t: TODAY, v: 1 }], H)).toEqual([1, 1, 1, 1])
  expect(valuesAtClose(hours(4), [{ t: TODAY, v: 1 }], H, Infinity, TODAY + 3 * H)).toEqual([1, 1, null, null])
})

// ---- DVOL and open interest -----------------------------------------------------------------------------------------

/** Deribit's daily bars, 60 days a page and newest first; `fails` says which read answers "too_many_requests". */
function deribit(first: number, value: (t: number) => number, fails: (nth: number) => boolean) {
  let nth = 0
  return (url: string): Answer => {
    const q = new URL(url).searchParams
    const [a, b] = [Number(q.get('start_timestamp')), Number(q.get('end_timestamp'))]
    if (fails(nth++)) return { status: 429, text: JSON.stringify({ error: { message: 'too_many_requests' } }) }
    const all: number[][] = []
    for (let t = first; t <= b; t += D) if (t >= a) all.push([t, 50, 80, 40, value(t)])
    const data = all.slice(-60)
    return { status: 200, text: JSON.stringify({ result: { data, continuation: data.length < all.length ? Number((data[0] as number[])[0]) - D : null } }) }
  }
}
/** Binance's daily candles since the first of Deribit's, a slow wave. */
function binance(first: number, url: string): Answer | undefined {
  const from = Number(new URL(url).searchParams.get('startTime') ?? 0)
  if (!url.includes('/klines')) return undefined
  const rows: unknown[] = []
  for (let t = Math.max(first, Math.ceil(from / D) * D); t < TODAY && rows.length < 1500; t += D) rows.push([t, '30000', '30400', '29600', String(30_000 + 300 * Math.sin(t / D)), '10', t + D - 1])
  return { status: 200, text: JSON.stringify(rows) }
}
const FEAR = 'BTC dvol > 70 on 1d deep'
/** Over 70 for 3 days of every 12. */
const wave = (t: number) => (Math.round(t / D) % 12 < 3 ? 78 : 61)

test('Deribit stops after its first page: what came is used and said to be a part, not saved, and the rest is read a minute later', { timeoutMs: 90_000 }, async ($, on) => {
  const first = TODAY - 500 * D
  let isUp = false
  const read = deribit(first, wave, nth => nth > 0 && !isUp)
  const d = await desk($, on, {}, url => (url.includes('deribit') ? read(url) : binance(first, url)))
  const part = await d.after(FEAR)
  expect(part).toContain(`Read: DVOL from ${day(TODAY - 59 * D)}; candles before that don't count for it. Deribit stopped partway, so DVOL's older days are not all read; ask again in a minute.`)
  expect(part).not.toMatch(BANNED)
  expect(d.saved().filter(k => /dvol/.test(k))).toEqual([])
  isUp = true
  await d.pass(M)
  const whole = await d.after(FEAR)
  expect(whole).toContain(`Read: DVOL from ${day(first)}; candles before that don't count for it.`)
  expect(whole).not.toContain('partway')
  expect(casesOf(whole)).toBeGreaterThan(casesOf(part) * 3)
  expect(d.saved().filter(k => /dvol/.test(k))).toEqual([`${DEEP}dvol_BTC.json`])
})

test('older days read back only in part: they join the kept ones without a hole, for this answer only', { timeoutMs: 90_000 }, async ($, on) => {
  const first = TODAY - 500 * D
  const kept = Array.from({ length: 300 }, (_, i): Point => ({ t: TODAY - (299 - i) * D, v: wave(TODAY - (300 - i) * D) }))
  const once = deribit(first, wave, nth => nth > 0)
  const back = await readDvol(async url => once(url).text, 'BTC', first, NOW)
  expect('error' in back ? [back.error, back.rows.length] : 'read whole').toEqual(['too_many_requests', 60])
  let isUp = false
  const read = deribit(first, wave, nth => nth > 0 && !isUp)
  const d = await desk($, on, { 'dvol_BTC.json': kept }, url => (url.includes('deribit') ? read(url) : binance(first, url)), H)
  // One page of 60 days came, up to the day the kept ones start.
  const part = await d.after(FEAR)
  expect(part).toContain(`Read: DVOL from ${day(TODAY - 359 * D)}; candles before that don't count for it. Deribit stopped partway, so DVOL's older days are not all read; ask again in a minute.`)
  expect(d.text('dvol_BTC.json')).toBe(packPoints(kept))
  isUp = true
  await d.pass(M)
  const whole = await d.after(FEAR)
  expect(whole).toContain(`Read: DVOL from ${day(first)}; candles before that don't count for it.`)
  expect(whole).not.toContain('partway')
  // Every day once, none missing.
  expect(unpackPoints(d.text('dvol_BTC.json') ?? '').map(p => p.t)).toEqual(Array.from({ length: 500 }, (_, i) => first + (i + 1) * D))
})

test('the newer days only in part: nothing after the kept ones counts, and the kept file stays as it was', { timeoutMs: 90_000 }, async ($, on) => {
  const first = TODAY - 500 * D
  const kept = Array.from({ length: 300 }, (_, i): Point => ({ t: first + (i + 1) * D, v: wave(first + i * D) }))
  const read = deribit(first, wave, nth => nth > 0)
  const d = await desk($, on, { 'dvol_BTC.json': kept }, url => (url.includes('deribit') ? read(url) : binance(first, url)))
  const text = await d.after(FEAR)
  expect(text).toContain(`DVOL read only up to ${day(first + 299 * D)} (Deribit was busy); later candles don't count for it. Ask again in a minute.`)
  expect(d.text('dvol_BTC.json')).toBe(packPoints(kept))
})

test('open interest that can not be topped up ends where the file ends', { timeoutMs: 60_000 }, async ($, on) => {
  const step = 4 * H
  const end = Math.floor((NOW - 10 * D) / step) * step
  // Up 3% in one candle out of every 12, else flat.
  const kept: Point[] = []
  for (let t = end - 500 * step, v = 1000; t <= end; t += step) kept.push({ t, v: (v *= (t / step) % 12 === 0 ? 1.03 : 0.9975) })
  const d = await desk($, on, { 'BTCUSDT_oi_4h.json': kept }, url => (url.includes('bybit') ? { status: 429, text: '{"retCode":10006,"retMsg":"Too many visits!"}' } : undefined))
  const text = await d.after('BTC oi change 1 > 2 on 4h')
  expect(text).toMatch(/^History: BTC 4h, /)
  expect(text).toContain(`Open interest read only up to ${day(end)} (Bybit was busy); later candles don't count for it. Ask again in a minute.`)
  expect(casesOf(text)).toBeGreaterThan(9)
})
