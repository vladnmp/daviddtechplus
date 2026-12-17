// Looking back past the candles the chart holds (1.5.5): the session's cache of closed candles, the window every
// surface reads, the reach words and the Earlier, Later and Now presses. The factories are called on their own.

import { expect, test } from 'claude-code/testing'

import type { Candle } from '../types'
import { compute, specsOf } from '../hooks/indicators'
import { REACH_FAILED, REACH_LOADING, REACH_MAX, aboutSpan, fillReach, makeEarlier, makeLater, makeNow, pastLineOf, reachAll, reachEndWords, reachHeld, reachNeedsFill, reachOf, reachReset, reachStatus, seedReach, windowOf } from '../hooks/reach'
import { CHART_TOOL_NAME, READ_TOOL_NAME, TEST_TOOL_NAME } from '../hooks/register'
import { H, M, NOW, plain, quietEnd, rangeDesk, reader, recorder, seriesOf, typed } from './fixtures-c'

const M15 = 15 * M
/** 6,000 closed 15m candles; Hyperliquid gives the newest 5,000. */
const all15 = plain(6000, M15)
const live15 = all15.slice(-300)
const press = (end: number | null, n = 80, page = 53) => ({ coin: 'BTC', interval: '15m', live: live15, end, n, page })

test('press fills the cache once; a second press reads none', async () => {
  reachReset()
  const io = reader(() => all15)
  const rec = recorder()
  const earlier = makeEarlier({ ...io, ...rec })
  // A page is still at hand in the chart's own 300 candles: the press moves at once and the one read starts beside it.
  expect(await earlier(press(null))).toBe('moved')
  expect(rec.state.past).toEqual({ coin: 'BTC', interval: '15m', end: (live15[299 - 53] as Candle).t })
  await fillReach(io, 'BTC', '15m', live15)
  expect(io.reads.length).toBe(1)
  expect(io.reads[0]).toEqual({ interval: '15m', from: NOW - REACH_MAX * M15, to: NOW })
  expect(reachStatus('BTC', '15m')).toEqual({ coin: 'BTC', interval: '15m', isLoading: false, from: (all15[1000] as Candle).t, count: 5000, isAll: true })
  // More presses, right through the oldest candle the chart itself holds: nothing more is read.
  let end = (rec.state.past as { end: number }).end
  for (let k = 0; k < 8; k++) {
    expect(await earlier(press(end))).toBe('moved')
    end = (rec.state.past as { end: number }).end
  }
  expect(end).toBeLessThan((live15[0] as Candle).t)
  expect(io.reads.length).toBe(1)
  // The pane said "Loading older candles…" while the read ran, then the cache's state.
  expect(io.state.statuses[0]).toEqual({ coin: 'BTC', interval: '15m', isLoading: true, from: 0, count: 0, isAll: false })
  expect(pastLineOf(io.state.statuses[0] as never, 'BTC', '15m', 'Looking back: x')).toBe(REACH_LOADING)
  expect(pastLineOf(io.state.statuses.at(-1) as never, 'BTC', '15m', 'Looking back: x')).toBe('Looking back: x')
  expect(pastLineOf(io.state.statuses[0] as never, 'ETH', '15m', null)).toBeNull()
})

test('at the oldest candle at hand the press waits for the read, then pages on; two presses at once share one read', async () => {
  reachReset()
  const io = reader(() => all15)
  const rec = recorder()
  const earlier = makeEarlier({ ...io, ...rec })
  // The view already ends 79 candles into the chart's 300: no page is at hand without older candles.
  const at = (live15[79] as Candle).t
  const [a, b] = await Promise.all([earlier(press(at)), earlier(press(at))])
  expect([a, b]).toEqual(['moved', 'moved'])
  expect(io.reads.length).toBe(1)
  expect(rec.state.past).toEqual({ coin: 'BTC', interval: '15m', end: at - 53 * M15 })
  // A failed read moves nothing and says so; the next press reads again.
  reachReset()
  io.state.isDown = true
  expect(await earlier(press(at))).toBe('failed')
  expect(rec.state.toasts.at(-1)).toBe(REACH_FAILED)
  io.state.isDown = false
  expect(await earlier(press(at))).toBe('moved')
})

test('render path never fetches', async () => {
  reachReset()
  // windowOf reads what is kept and takes no reader at all: with nothing kept, a place before the chart's candles is short.
  const past = { coin: 'BTC', interval: '15m', end: (all15[2000] as Candle).t }
  const none = windowOf({ coin: 'BTC', interval: '15m', candles: live15 }, past)
  expect(none.candles).toBe(live15)
  expect([none.back, none.isShort, none.isDeep]).toEqual([299, true, false])
  // Within the chart's own candles it counts as 1.5.4 did.
  const near = windowOf({ coin: 'BTC', interval: '15m', candles: live15 }, { coin: 'BTC', interval: '15m', end: (live15[200] as Candle).t })
  expect([near.candles === live15, near.back, near.end, near.isShort]).toEqual([true, 99, (live15[200] as Candle).t, false])
  // Live, another chart's place, and practice: the chart's own candles, nothing looked back on.
  for (const w of [windowOf({ coin: 'BTC', interval: '15m', candles: live15 }, null), windowOf({ coin: 'BTC', interval: '15m', candles: live15 }, { ...past, interval: '1h' }), windowOf({ coin: 'BTC', interval: '15m', candles: live15 }, past, { replay: NOW - 50 * M15 })]) expect([w.candles === live15, w.back, w.end]).toEqual([true, 0, null])
  // Once a press filled the cache the same call finds the place, with room each side and the warm-up before it.
  seedReach('BTC', '15m', all15.slice(-5000), NOW, true)
  const deep = windowOf({ coin: 'BTC', interval: '15m', candles: live15 }, past, { n: 100, warm: 150 })
  expect(deep.isDeep).toBe(true)
  expect(deep.end).toBe(past.end)
  expect(deep.candles.length).toBe(2 * 100 + 150 + 100)
  expect(deep.back).toBe(100)
  expect((deep.candles[deep.candles.length - 1 - deep.back] as Candle).t).toBe(past.end)
  expect(deep.isShort).toBe(false)
})

test('cache survives historyCache expiry and its 12-entry limit', { timeoutMs: 120_000 }, async ($, on) => {
  const w = await rangeDesk($, on, 'desktop', { series: quietEnd })
  const clock = w.clock
  await $.command.run(typed('lab-chart', 'BTC 15m'))
  // A test's own read (all the closed candles Hyperliquid has) tops the cache up, for free; its newest trade is days
  // before the chart's own 300 candles, so the chart moves there, picked.
  const text = String((await $.tool.call({ tool: TEST_TOOL_NAME, enter: 'close > open', hold: 2 } as never)).result ?? '')
  expect(text).toMatch(/The chart now shows that one\./)
  const whole = () => w.reads.filter(r => r.coin === 'BTC' && r.interval === '15m' && r.asked >= 5000).length
  expect(whole()).toBe(1)
  const lookedBack = async () => /^Looking back: candles up to (.+) UTC, not live\.$/m.exec(String((await $.tool.call({ tool: READ_TOOL_NAME, candles: 1 } as never)).result ?? ''))?.[1]
  const place = await lookedBack()
  expect(place).toBeDefined()
  // Thirteen history reads on other charts push BTC 15m out of the history lab's own 12-entry cache, and an hour passes.
  for (const coin of ['ETH', 'SOL', 'HYPE']) for (const iv of ['1m', '5m', '15m', '4h', '1d']) await $.tool.call({ tool: 'mcp__lab-desk__chart_history', mode: 'after', when: 'rsi < 30', coin, interval: iv, mark: false } as never)
  await clock.advance(H)
  // To 1h and back: the picked trade is found again on 15m, days before the chart's own candles, with no new read of them.
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  await $.command.run(typed('lab-chart', 'BTC 15m'))
  expect(await lookedBack()).toBe(place)
  expect(whole()).toBe(1)
})

test('warm-up comes from the cache', () => {
  reachReset()
  seedReach('BTC', '15m', all15.slice(-5000), NOW, true)
  const end = (all15[3000] as Candle).t
  const win = windowOf({ coin: 'BTC', interval: '15m', candles: live15 }, { coin: 'BTC', interval: '15m', end }, { n: 80, warm: 200 })
  // 200 candles of warm-up lie before the first one a full page back could show: an EMA 200 has a value all through the view.
  const ema = (n: number, cs: readonly Candle[]) => compute(specsOf([`ema ${n}`])[0] as never, cs).series[0]?.values ?? []
  const values = ema(200, win.candles)
  const at = win.candles.length - 1 - win.back
  for (let i = at - 2 * 80 + 1; i <= at; i++) expect(values[i]).not.toBeNull()
  // The same value the whole run of candles gives there: the window is a cut of that run, not a new start.
  expect(Math.abs(Number(ema(20, win.candles)[at]) - Number(ema(20, all15.slice(-5000))[2000]))).toBeLessThan(1e-6)
})

test('end toast names the true reach', async () => {
  reachReset()
  const io = reader(() => all15)
  const rec = recorder()
  const earlier = makeEarlier({ ...io, ...rec })
  // The oldest of the 5,000 candles is at the left edge of 80 in view: nothing older can be shown.
  const oldest = all15.slice(-5000)
  expect(await earlier(press((oldest[79] as Candle).t))).toBe('end')
  expect(rec.state.toasts.at(-1)).toBe('That is all 5,000 candles of 15m, about 7 weeks. 1h goes back about 7 months.')
  expect(rec.state.past).toBeUndefined()
  // One short page before the end moves to the end, the chart still full.
  expect(await earlier(press((oldest[100] as Candle).t))).toBe('moved')
  expect(rec.state.past).toEqual({ coin: 'BTC', interval: '15m', end: (oldest[79] as Candle).t })
  // The words, by interval; a young coin and daily candles say every one there is.
  expect([reachOf('1m'), reachOf('5m'), reachOf('15m'), reachOf('1h'), reachOf('4h'), reachOf('1d'), reachOf('1w')]).toEqual(['about 3 days', 'about 17 days', 'about 7 weeks', 'about 7 months', 'about 2 years', 'all of it', 'all of it'])
  expect(reachEndWords('4h', 5000, NOW - 5000 * 4 * H, NOW)).toBe('That is all 5,000 candles of 4h, about 2 years. 1d goes back to its first day.')
  expect(reachEndWords('1h', 1200, NOW - 1200 * H, NOW)).toBe('That is all 1,200 candles of 1h, about 7 weeks: every one there is.')
  expect(reachEndWords('1d', 900, NOW - 900 * 24 * H, NOW)).toBe('That is all 900 candles of 1d, about 2 years: every one there is.')
  expect(aboutSpan(36 * H)).toBe('about 36 hours')
  for (const s of [...rec.state.toasts, reachEndWords('1m', 5000, NOW - 5000 * M, NOW), REACH_FAILED, REACH_LOADING]) expect(s).not.toMatch(/\b(buy|sell|signals?|targets?|edge|expected move)\b/i)
})

test('Later pages toward now and ends live; Now goes live; both say so on a live chart', async () => {
  reachReset()
  seedReach('BTC', '15m', all15.slice(-5000), NOW, true)
  const rec = recorder()
  const later = makeLater(rec)
  const now = makeNow(rec)
  const all = reachAll('BTC', '15m', live15)
  expect(all.length).toBe(5000)
  expect(await later(press((all[1000] as Candle).t))).toBe('moved')
  expect(rec.state.past).toEqual({ coin: 'BTC', interval: '15m', end: (all[1053] as Candle).t })
  expect(await later(press((all[4990] as Candle).t))).toBe('live')
  expect(rec.state.live).toBe(1)
  expect(await later(press(null))).toBe('none')
  expect(await now({ end: null })).toBe('none')
  expect(rec.state.toasts).toEqual(['The chart is live.', 'The chart is live.'])
  expect(await now({ end: (all[1000] as Candle).t })).toBe('live')
  expect(rec.state.live).toBe(2)
})

test('a hole between the kept candles and the live chart is never drawn across: the press reads only the candles since', async () => {
  reachReset()
  // Kept: 5,000 candles that end 400 candles before now; the chart's own 300 start after them.
  seedReach('BTC', '15m', all15.slice(600, 5600), NOW - 400 * M15, true)
  expect(reachAll('BTC', '15m', live15)).toBe(live15)
  expect(reachNeedsFill('BTC', '15m', live15)).toBe(true)
  const win = windowOf({ coin: 'BTC', interval: '15m', candles: live15 }, { coin: 'BTC', interval: '15m', end: (all15[3000] as Candle).t })
  expect([win.candles === live15, win.isShort]).toEqual([true, true])
  const io = reader(() => all15)
  await fillReach(io, 'BTC', '15m', live15)
  // A top-up: from the newest candle kept to now, not 5,000 candles again.
  expect(io.reads).toEqual([{ interval: '15m', from: (all15[5599] as Candle).t, to: NOW }])
  expect(reachNeedsFill('BTC', '15m', live15)).toBe(false)
  const all = reachAll('BTC', '15m', live15)
  expect(all.length).toBe(5000)
  for (let i = 1; i < all.length; i++) expect((all[i] as Candle).t - (all[i - 1] as Candle).t).toBe(M15)
  // A candle still forming when read is never kept as closed.
  reachReset()
  seedReach('BTC', '15m', [...live15, { ...(live15[299] as Candle), t: NOW }], NOW + 60_000)
  expect(reachHeld('BTC', '15m').at(-1)?.t).toBe(NOW - M15)
})

test('live atom stays at 300', { timeoutMs: 120_000 }, async ($, on) => {
  reachReset()
  const w = await rangeDesk($, on)
  await $.command.run(typed('lab-chart', 'BTC 15m'))
  const chartRead = async () => String((await $.tool.call({ tool: READ_TOOL_NAME, candles: 1 } as never)).result ?? '')
  expect(await chartRead()).toMatch(/^Chart: BTC 15m, 300 candles\./m)
  // A test reads 5,000 candles and fills the cache; the chart itself still holds its 300.
  await $.tool.call({ tool: TEST_TOOL_NAME, enter: 'close > open', hold: 2 } as never)
  expect(w.reads.some(r => r.interval === '15m' && r.asked >= 5000)).toBe(true)
  expect(await chartRead()).toMatch(/^Chart: BTC 15m, 300 candles\./m)
  await $.tool.call({ tool: CHART_TOOL_NAME, coin: 'BTC', interval: '15m' } as never)
  expect(await chartRead()).toMatch(/^Chart: BTC 15m, 300 candles\./m)
  // Every chart refresh asked for 300 candles, never the cache's 5,000.
  const chartAsks = w.reads.filter(r => r.interval === '15m' && r.asked < 5000)
  expect(chartAsks.length).toBeGreaterThan(0)
  for (const r of chartAsks) expect(r.asked).toBe(300)
})

test('practice never reads past the replay point', { timeoutMs: 120_000 }, async ($, on) => {
  reachReset()
  await rangeDesk($, on)
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  await $.command.run(typed('lab-chart', 'replay 60'))
  const at = (seriesOf('1h').at(-61) as Candle).t
  // A test in practice reads only up to the replay point, and what it leaves in the cache ends there too.
  await $.tool.call({ tool: TEST_TOOL_NAME, enter: 'close > open', hold: 2 } as never)
  // A read cut at the replay point is not the whole run: kept as a part, it never passes for "nothing more to read".
  seedReach('BTC', '4h', plain(200, 4 * H, at), at + 4 * H, false)
  expect(reachStatus('BTC', '4h')?.isAll).toBe(false)
  expect(reachNeedsFill('BTC', '4h', [])).toBe(true)
  // The window in practice is the practice chart's own candles: nothing from the cache, nothing looked back on.
  seedReach('BTC', '1h', seriesOf('1h'), NOW, true)
  const shown = seriesOf('1h').slice(-300, -60)
  const win = windowOf({ coin: 'BTC', interval: '1h', candles: shown }, { coin: 'BTC', interval: '1h', end: (seriesOf('1h')[100] as Candle).t }, { replay: at })
  expect(win.candles).toBe(shown)
  expect([win.back, win.end, win.isDeep]).toEqual([0, null, false])
  const text = String((await $.tool.call({ tool: READ_TOOL_NAME, candles: 300, trades: true } as never)).result ?? '')
  expect(text).toMatch(/^Bar replay is on/m)
  expect(text).not.toMatch(/^Looking back/m)
  const times = [...text.matchAll(/^(\d{4}-\d\d-\d\dT\d\d:\d\d),/gm)].map(x => Date.parse(`${x[1]}:00Z`))
  expect(times.length).toBeGreaterThan(100)
  expect(Math.max(...times)).toBe(at)
})

test('saveChart and chart_read use the looked-back window', { timeoutMs: 120_000 }, async ($, on) => {
  reachReset()
  const w = await rangeDesk($, on, 'desktop', { series: quietEnd })
  await $.command.run(typed('lab-chart', 'BTC 15m'))
  // A test whose newest trade is days before the chart's 300 candles: the chart moves there (the cache has the candles).
  const text = String((await $.tool.call({ tool: TEST_TOOL_NAME, enter: 'close > open', hold: 2 } as never)).result ?? '')
  if (!/None of the \d+ unseen trades are on the live chart/.test(text)) throw new Error(`the test did not leave the live chart empty:\n${text}`)
  const read = String((await $.tool.call({ tool: READ_TOOL_NAME, candles: 5 } as never)).result ?? '')
  const said = /^Looking back: candles up to (\d+ \w+ \d\d:\d\d) UTC, not live\.$/m.exec(read)
  expect(said).not.toBeNull()
  // The CSV's last row is the last candle in view, before the chart's own 300 candles.
  const lastRow = read.trim().split('\n').filter(l => /^\d{4}-\d\d-\d\dT/.test(l)).at(-1) ?? ''
  const lastT = Date.parse(`${lastRow.split(',')[0]}:00Z`)
  expect(lastT).toBeLessThan((quietEnd('15m').at(-300) as Candle).t)
  // The saved chart is that same window: it says PAST and its numbers hold the candle the view ends on.
  const saved = (await $.command.run(typed('lab-chart', 'save'))).text ?? ''
  expect(saved).toMatch(/^Saved lab-charts\/btc_15m_/)
  const svg = [...w.files.entries()].find(([k]) => /btc_15m_[\d_-]+\.svg$/.test(k))?.[1] ?? ''
  expect(svg).toContain('PAST')
  const csv = [...w.files.entries()].find(([k]) => /btc_15m_[\d_-]+\.csv$/.test(k) && !k.includes('_trades'))?.[1] ?? ''
  expect(csv).toContain(`${new Date(lastT).toISOString().slice(0, 16)},`)
  // Back on the live chart both are the live ones again.
  await $.tool.call({ tool: CHART_TOOL_NAME, coin: 'ETH', interval: '15m' } as never)
  expect(String((await $.tool.call({ tool: READ_TOOL_NAME, candles: 1 } as never)).result ?? '')).not.toMatch(/^Looking back/m)
})
