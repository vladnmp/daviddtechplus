// 1.5.7, stream R1: doors and alerts. An alert a member relies on never dies in silence and never waits for ever
// without a word: a coin Hyperliquid no longer trades, words the desk cannot read, one odd coin among good ones. A
// TradingView link is lost only when our own server says so twice. What could not be read is never "nothing there".

import { expect, test } from 'claude-code/testing'

import { CHART_TOOL_NAME, TEST_TOOL_NAME } from '../hooks/register'
import { BRIEF_FIXTURE, NOW, PANE, candlesFixture } from './fixtures'
import { PAGE, UNKNOWN_LINK, started } from './fixtures-r1'
import type { Ask } from './fixtures-r1'
import { FEED, HOOK, banned } from './fixtures-r2'

const H = 3_600_000
/** An alert as an earlier session kept it. */
const priceAlert = (coin: string, dir: 'above' | 'below', price: number) => ({ coin, dir, price, note: '', at: NOW - H })
const whenAlert = (coin: string, when: string, more: Record<string, unknown> = {}) => ({ coin, dir: 'above', price: 0, note: '', at: NOW - 60_000, when, interval: '1h', ...more })
/** Kept alerts of a window that checked a moment ago: no gap to look back over. */
const waiting = (...alerts: unknown[]) => ({ alerts, alertsSeenAt: NOW })
const FAR = priceAlert('BTC', 'above', 900_000)
const isCandles = (a: Ask, coin: string) => a.type === 'candleSnapshot' && a.coin === coin
const NULL_500 = { status: 500, text: 'null' }
/** The status line's words on the alerts, each once. */
const statusOf = (statuses: readonly (string | undefined)[]) => [...new Set(statuses.filter((s): s is string => !!s && /alert/i.test(s)))]

// ---- a coin that is gone -------------------------------------------------------------------------------------------

test('an alert on a coin Hyperliquid no longer trades is said once, stays on the list with its reason, and goes with the command it names', { timeoutMs: 60_000 }, async ($, on) => {
  const r = await started($, on, {}, waiting(priceAlert('MATIC', 'below', 0.3), FAR), d => void (d.gone = { MATIC: '0.4' }))
  await r.beats(4)
  const told = r.heard.toasts.filter(t => t.includes('MATIC'))
  expect(told).toHaveLength(1)
  expect(told[0]).toMatch(/^Hyperliquid no longer trades MATIC, so its price is frozen and your alert on it can never come\./)
  expect(told[0]).toContain('Your other alert is checked as usual')
  expect(told[0]).toMatch(/Next: \/lab-alert remove MATIC$/)
  expect(r.heard.notes.filter(t => t.includes('MATIC'))).toHaveLength(1)
  // It never takes the other alert with it.
  expect(statusOf(r.w.statuses).filter(s => s.includes('not checked'))).toEqual([])
  const list = await r.run('lab-alert', '')
  expect(list).toMatch(/^1\. MATIC below 0\.3.*can never come/m)
  expect(list).toMatch(/^2\. BTC above 900,000$/m)
  expect(await r.read()).toContain('Your alert on MATIC can never come: Hyperliquid no longer trades it.')
  // The next step runs as it stands, and then nothing is said of it any more.
  expect(await r.run('lab-alert', 'remove MATIC')).toMatch(/^Removed 1 alert on MATIC/)
  await r.beats(1)
  expect(await r.read()).not.toContain('MATIC')
  for (const t of [...told, list]) expect(t).not.toMatch(banned)
})

test('a coin missing from the whole list is gone too; from a list cut short nobody says so, but its alert is said to be not checked', { timeoutMs: 60_000 }, async ($, on) => {
  const r = await started($, on, {}, waiting(priceAlert('OLDIE', 'above', 5), FAR), d => void (d.isShort = true))
  await r.beats(4)
  expect(r.heard.toasts.filter(t => /OLDIE/.test(t))).toEqual([])
  expect(await r.read()).toMatch(/^Alerts not checked for OLDIE since \d\d:\d\d UTC: .*Your other alert is checked as usual\.$/m)
  r.door.isShort = false
  await r.beats(2)
  const told = r.heard.toasts.filter(t => /OLDIE/.test(t))
  expect(told).toHaveLength(1)
  expect(told[0]).toMatch(/^Hyperliquid no longer trades OLDIE/)
  // Off the list, the alert is still found by its coin's name: the step runs.
  expect(told[0]).toMatch(/Next: \/lab-alert remove OLDIE$/)
  expect(await r.run('lab-alert', 'remove OLDIE')).toMatch(/^Removed 1 alert on OLDIE/)
})

test('a condition alert on a coin that is gone (500 null, or candles that stopped long ago) is said the same way', { timeoutMs: 60_000 }, async ($, on) => {
  const r = await started($, on, {}, waiting(whenAlert('MATIC', 'rsi < 1')), d => {
    d.gone = { MATIC: '0.4' }
    d.how = a => (isCandles(a, 'MATIC') ? NULL_500 : null)
  })
  await r.beats(3)
  expect(r.heard.toasts.filter(t => /^Hyperliquid no longer trades MATIC/.test(t))).toHaveLength(1)
  expect(statusOf(r.w.statuses).filter(s => s.includes('not checked'))).toEqual([])
  await r.run('lab-alert', 'clear')
  // The same coin with candles that end 200 days ago.
  r.door.how = () => null
  r.o.candles = coin => candlesFixture(60, coin === 'MATIC' ? NOW - 200 * 24 * H : NOW)
  r.store.set('alerts', [whenAlert('MATIC', 'rsi < 2', { at: NOW + 1 })])
  // Another window set it: this one takes it in with its next look at the list.
  await r.run('lab-alert', '')
  await r.beats(3)
  expect(r.heard.toasts.filter(t => /^Hyperliquid no longer trades MATIC/.test(t))).toHaveLength(2)
})

test('told in one session, a dead alert is not told again in the next; the coin back on the list, it is checked again', { timeoutMs: 60_000 }, async ($, on) => {
  const kept = [{ ...priceAlert('MATIC', 'below', 0.3), deadAt: NOW - 60_000 }]
  const r = await started($, on, {}, waiting(...kept), d => void (d.gone = { MATIC: '0.4' }))
  await r.beats(3)
  expect(r.heard.toasts.filter(t => /no longer trades/.test(t))).toEqual([])
  expect(await r.run('lab-alert', '')).toMatch(/^1\. MATIC below 0\.3.*can never come/m)
  // Traded again: the alert is a live one, and comes.
  r.door.gone = {}
  r.o.mainExtra?.push({ name: 'MATIC', markPx: '0.2', prevDayPx: '0.4' })
  r.door.how = a => (a.type === 'metaAndAssetCtxs' && a.dex === null ? { status: 200, text: JSON.stringify([{ universe: [{ name: 'BTC' }, { name: 'MATIC' }] }, [{ markPx: '97123.0' }, { markPx: '0.2' }]]) } : null)
  await r.beats(1)
  expect(r.heard.toasts.filter(t => t.startsWith('Alert: MATIC is below 0.3'))).toHaveLength(1)
})

// ---- words the desk cannot read ------------------------------------------------------------------------------------

test('an old alert whose condition the desk cannot read, or that no candle can make true, is said and taken off', { timeoutMs: 60_000 }, async ($, on) => {
  const r = await started($, on, {}, waiting(whenAlert('BTC', 'zzz 14 > 3'), whenAlert('SOL', 'close > highest(high, 20)'), FAR))
  await r.beats(3)
  const told = r.heard.toasts.filter(t => /can never come/.test(t))
  expect(told).toHaveLength(2)
  expect(told[0]).toMatch(/^Your alert "BTC when zzz 14 > 3 on 1h" can never come: the desk cannot read its words\. It is off your list\./)
  expect(told[1]).toMatch(/^Your alert "SOL when close > highest\(high, 20\) on 1h" can never come: close > .* include this one\. It is off your list\. Next: \/lab-alert SOL high >= ta\.highest\(high, 20\) on 1h$/)
  expect(r.store.get('alerts')).toEqual([FAR])
  for (const t of told) expect(t).not.toMatch(banned)
})

// ---- one odd coin --------------------------------------------------------------------------------------------------

test('one coin that gives an error leaves the others judged, and only it is said to be not checked', { timeoutMs: 60_000 }, async ($, on) => {
  const r = await started($, on, {}, waiting(whenAlert('SOL', 'rsi < 1'), FAR, priceAlert('ETH', 'below', 100)), d => void (d.how = a => (isCandles(a, 'SOL') ? NULL_500 : null)))
  await r.beats(5)
  // SOL is on the list and traded: Hyperliquid did not answer for it, it is not gone.
  expect(r.heard.toasts).toEqual([])
  const line = (await r.read()).split('\n').filter(l => /not checked/.test(l))
  expect(line).toHaveLength(1)
  expect(line[0]).toMatch(/^Alerts not checked for SOL since \d\d:\d\d UTC: Hyperliquid did not answer for it\. Your other 2 alerts are checked as usual\.$/)
  expect(statusOf(r.w.statuses).at(-1)).toMatch(/Alerts not checked for SOL since \d\d:\d\d UTC$/)
  // The others really are.
  r.w.setPrice('ETH', 90)
  await r.beats(1)
  expect(r.heard.toasts.filter(t => t.startsWith('Alert: ETH is below 100'))).toHaveLength(1)
  // It answers again: the line goes.
  r.door.how = () => null
  await r.beats(4)
  expect(await r.read()).not.toMatch(/not checked/)
})

test('one coin whose read never ends holds up no other alert', { timeoutMs: 60_000 }, async ($, on) => {
  const r = await started($, on, {}, waiting(whenAlert('SOL', 'rsi < 1', { forming: true }), whenAlert('HYPE', 'close > 1', { forming: true }), priceAlert('ETH', 'below', 3000)), d => void (d.how = a => (isCandles(a, 'SOL') ? 'never' : null)))
  await r.beats(1)
  r.w.setPrice('ETH', 2900)
  await r.beats(2)
  expect(r.heard.toasts.filter(t => /^Alert: .*HYPE/.test(t))).toHaveLength(1)
  expect(r.heard.toasts.filter(t => /^Alert: ETH is below/.test(t))).toHaveLength(1)
  await r.beats(4)
  // And the one that hangs is named.
  expect(await r.read()).toMatch(/^Alerts not checked(?: for SOL)? since \d\d:\d\d UTC/m)
  expect(r.heard.toasts.filter(t => t.startsWith('Alert: '))).toHaveLength(2)
  const told = r.heard.toasts.length
  await r.endHung()
  expect(r.heard.toasts).toHaveLength(told)
})

test('a price reached while the desk was closed is told before its look back counts as done, also beside a read that hangs', { timeoutMs: 60_000 }, async ($, on) => {
  const r = await started($, on, { candles: () => candlesFixture(60).map(c => ({ ...c, h: '99999999' })) }, { alerts: [{ ...priceAlert('ETH', 'above', 9999), at: NOW - 6 * H }, whenAlert('SOL', 'rsi < 1')], alertsSeenAt: NOW - 5 * H }, d => void (d.how = a => (isCandles(a, 'SOL') ? 'never' : null)))
  for (let s = 0; s < 40 && (r.store.get('alertsSeenAt') as number) < NOW; s++) await r.clock.advance(1000)
  // The stamp has moved: closed at this moment, nobody would look back at it again.
  expect(r.store.get('alertsSeenAt')).toBeGreaterThanOrEqual(NOW)
  expect(r.heard.toasts.filter(t => /^Alert: ETH/.test(t))).toHaveLength(1)
  await r.endHung()
})

test('one that can never come is no good check: beside one that hangs, the line keeps the time of the last real check', { timeoutMs: 60_000 }, async ($, on) => {
  const r = await started($, on, {}, { alerts: [priceAlert('MATIC', 'above', 1), whenAlert('SOL', 'rsi < 1', { at: NOW - H })], alertsSeenAt: NOW - 10 * 60_000 }, d => {
    d.gone = { MATIC: '0.4' }
    d.how = a => (isCandles(a, 'SOL') ? 'never' : null)
  })
  await r.beats(8)
  expect(await r.read()).toMatch(/^Alerts not checked since 11:50 UTC: Hyperliquid did not answer\./m)
  await r.endHung()
})

test('a notification that never ends keeps no later alert back', { timeoutMs: 60_000 }, async ($, on) => {
  on('ui.notify', { title: 'Lab desk alert' }, () => (isStuck ? new Promise<never>((_, fail) => void stuck.push(() => fail(new Error('closed')))) : { value: { isSent: true as const, channel: 'client' as const } }))
  let isStuck = true
  const stuck: (() => void)[] = []
  const r = await started($, on, {}, waiting(priceAlert('ETH', 'below', 3000), priceAlert('SOL', 'below', 1)))
  await r.beats(1)
  r.w.setPrice('ETH', 2900)
  await r.beats(2)
  expect(r.heard.toasts.filter(t => /^Alert: ETH/.test(t))).toHaveLength(1)
  r.w.setPrice('SOL', 0.5)
  await r.beats(4)
  expect(r.heard.toasts.filter(t => /^Alert: SOL/.test(t))).toHaveLength(1)
  isStuck = false
  stuck.forEach(end => end())
  await r.beats(2)
  expect(r.heard.toasts.filter(t => /^Alert: /.test(t))).toHaveLength(2)
})

test('looking back over a gap, one coin whose read never ends holds up no other', { timeoutMs: 60_000 }, async ($, on) => {
  const r = await started($, on, { candles: () => candlesFixture(60).map(c => ({ ...c, h: '99999999' })) }, { alerts: [priceAlert('SOL', 'above', 9999), priceAlert('ETH', 'above', 9999)].map(a => ({ ...a, at: NOW - 6 * H })), alertsSeenAt: NOW - 5 * H }, d => void (d.how = a => (isCandles(a, 'SOL') ? 'never' : null)))
  await r.beats(3)
  expect(r.heard.toasts.filter(t => /^Alert: ETH/.test(t))).toHaveLength(1)
  const told = r.heard.toasts.length
  await r.endHung()
  expect(r.heard.toasts).toHaveLength(told)
})

test('a quiet coin that sends no candles is no failure; an answer in another form is one', { timeoutMs: 60_000 }, async ($, on) => {
  const r = await started($, on, { candles: coin => (coin === 'SOL' ? [] : candlesFixture()) }, waiting(whenAlert('SOL', 'rsi < 1')))
  await r.beats(5)
  expect(await r.read()).not.toMatch(/not checked/)
  // Rows came, none can be read: the desk does not take that for "no candles".
  r.door.how = a => (isCandles(a, 'SOL') ? { status: 200, text: JSON.stringify([{ time: NOW, open: '1', close: '2' }]) } : null)
  await r.beats(8)
  expect(await r.read()).toMatch(/^Alerts not checked since \d\d:\d\d UTC: Hyperliquid changed how it sends candles\.$/m)
})

test('why the alerts are not checked is said by its kind: refused, busy, a web page, no answer', { timeoutMs: 90_000 }, async ($, on) => {
  const r = await started($, on, {}, waiting(FAR))
  const why = async (how: { status: number; text: string } | 'throw') => {
    r.door.how = () => null
    await r.beats(10)
    expect(await r.read()).not.toMatch(/not checked/)
    r.door.how = () => how
    await r.beats(4)
    return /^Alerts not checked since \d\d:\d\d UTC: (.*)$/m.exec(await r.read())?.[1]
  }
  expect(await why({ status: 403, text: PAGE })).toBe('Hyperliquid refuses requests from here. Waiting does not help.')
  expect(await why({ status: 429, text: 'null' })).toBe('Hyperliquid asked us to wait.')
  expect(await why({ status: 200, text: PAGE })).toBe('Hyperliquid did not answer.')
  expect(await why(NULL_500)).toBe('Hyperliquid did not answer.')
  expect(await why('throw')).toBe('Hyperliquid did not answer.')
})

// ---- the chart -----------------------------------------------------------------------------------------------------

test('candles in a form the desk cannot read never empty a good chart, and it says so', { timeoutMs: 60_000 }, async ($, on) => {
  const r = await started($, on, { candles: () => candlesFixture(60) })
  await r.run('lab-chart', 'BTC 1h')
  expect(await r.read()).toMatch(/\d{2},\d{3}/)
  const rows = (t: string) => t.split('\n').filter(l => /^\d{4}-\d\d-\d\d[T ]\d\d:\d\d.*,/.test(l)).length
  const before = rows(await r.read())
  expect(before).toBeGreaterThan(5)
  for (const text of [JSON.stringify([{ time: NOW }]), '{"candles":[]}', '[]', PAGE]) {
    r.door.how = a => (a.type === 'candleSnapshot' ? { status: 200, text } : null)
    await r.beats(1)
    expect([text, rows(await r.read())]).toEqual([text, before])
  }
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: /Pick another coin/ })).toBeUndefined()
  await ui.unmount()
})

test('a chart of a coin Hyperliquid no longer trades says that, not "did not answer, tries again"', { timeoutMs: 60_000 }, async ($, on) => {
  const r = await started($, on, {}, {}, d => {
    d.gone = { MATIC: '0.4' }
    d.how = a => (isCandles(a, 'MATIC') ? NULL_500 : null)
  })
  await r.run('lab-chart', 'MATIC 1h')
  await r.beats(1)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  const said = (await ui.find({ type: 'Text', text: /MATIC.*no longer trades|error 500/ }))?.text ?? ''
  expect(said).toMatch(/no longer trades/)
  expect(said).not.toMatch(/tries again/)
  await ui.unmount()
})

// ---- the TradingView inbox -----------------------------------------------------------------------------------------

const isGone = (t: string) => t.startsWith('Your TradingView link was renewed')

test('one 404 from the TradingView inbox keeps the link; our own "unknown link" twice in a row ends it, and it is said once', { timeoutMs: 60_000 }, async ($, on) => {
  let answer: { status: number; body: unknown } | undefined = { status: 200, body: { ok: true, alerts: [] } }
  const r = await started($, on, { feed: () => answer })
  await r.run('lab-tv', `link ${HOOK}`)
  const ok = answer
  answer = UNKNOWN_LINK
  await r.beats(2)
  expect(r.heard.toasts.filter(isGone)).toEqual([])
  // Looked at again a moment later: that is the same bad moment, not a second word.
  expect(await r.run('lab-tv', '')).toMatch(/^TradingView alerts: on, /m)
  // Good again: an alert that comes now is told.
  answer = { status: 200, body: { ok: true, alerts: [{ id: '1', at: NOW + 90_000, name: 'Breakout', coin: 'BTC' }] } }
  await r.beats(2)
  // The bell is asked first whether another window said it (1.5.7).
  await r.clock.advance(2_000)
  expect(r.heard.toasts.filter(t => t.startsWith('TradingView: Breakout'))).toHaveLength(1)
  // One, a good one, one: never two in a row.
  answer = UNKNOWN_LINK
  await r.beats(2)
  answer = ok
  await r.beats(2)
  answer = UNKNOWN_LINK
  await r.beats(2)
  expect(r.heard.toasts.filter(isGone)).toEqual([])
  await r.beats(2)
  expect(r.heard.toasts.filter(isGone)).toHaveLength(1)
  expect(await r.run('lab-tv', '')).toMatch(/^TradingView alerts: stopped\./)
  await r.beats(4)
  expect(r.heard.toasts.filter(isGone)).toHaveLength(1)
})

test('a 404 that is not our own answer (a server being put up, a network\'s page) never ends the reading', { timeoutMs: 60_000 }, async ($, on) => {
  let body: unknown = null
  const r = await started($, on, { feed: () => (body === null ? { status: 200, body: { ok: true, alerts: [] } } : { status: 404, body }) })
  await r.run('lab-tv', `link ${HOOK}`)
  body = 'modal-http: invalid function call'
  await r.beats(8)
  expect(r.heard.toasts.filter(isGone)).toEqual([])
  expect(await r.read()).toMatch(/TradingView alerts not read since \d\d:\d\d UTC/)
  body = null
  await r.beats(2)
  expect(await r.read()).not.toMatch(/TradingView alerts not read/)
})

test('an inbox that answers without its list of alerts is not "no new alerts"', { timeoutMs: 60_000 }, async ($, on) => {
  let body: unknown = { ok: true, alerts: [] }
  const r = await started($, on, { feed: () => ({ status: 200, body }) })
  await r.run('lab-tv', `link ${HOOK}`)
  await r.beats(2)
  for (const odd of [{ ok: true, items: [] }, { ok: true, alerts: [{ no: 1, when: 'today' }, { no: 2, when: 'today' }] }]) {
    body = odd
    await r.beats(8)
    expect(await r.read()).toMatch(/TradingView alerts not read since \d\d:\d\d UTC/)
    body = { ok: true, alerts: [] }
    await r.beats(2)
    expect(await r.read()).not.toMatch(/TradingView alerts not read/)
  }
})

test('switched off, reset or given another link in another window: this one stops reading the old link and keeps nothing more of it', { timeoutMs: 60_000 }, async ($, on) => {
  let n = 0
  const r = await started($, on, { feed: () => ({ status: 200, body: { ok: true, alerts: [{ id: String(++n), at: NOW + n * 60_000, name: `A${n}`, coin: 'BTC' }] } }) })
  await r.run('lab-tv', `link ${HOOK}`)
  await r.beats(2)
  // The bell is asked first whether another window said it (1.5.7).
  await r.clock.advance(2_000)
  const kept = () => (r.store.get('tvAlerts') as unknown[] | undefined)?.length ?? 0
  const reads = () => r.w.tally.feed?.length ?? 0
  // The other window's /lab-tv off writes an empty link.
  r.store.set('tvFeed', '')
  const [k, f, t] = [kept(), reads(), r.heard.toasts.length]
  await r.beats(6)
  expect({ kept: kept(), reads: reads(), toasts: r.heard.toasts.length, feed: r.store.get('tvFeed') }).toEqual({ kept: k, reads: f, toasts: t, feed: '' })
  expect(await r.run('lab-tv', '')).toMatch(/^TradingView alerts: off\./)
  // On again here, then renewed there: this window reads the new link and never writes the old one back.
  await r.run('lab-tv', `link ${HOOK}`)
  const other = FEED.replace('0123', '9999')
  r.store.set('tvFeed', other)
  const from = r.w.fetches.length
  await r.beats(4)
  const asked = r.w.fetches.slice(from).filter(u => u.includes('/tv/'))
  expect(asked.length).toBeGreaterThan(0)
  expect(asked.every(u => u.includes('/tv/9999'))).toBe(true)
  expect(r.store.get('tvFeed')).toBe(other)
  // A reset there takes the key away altogether.
  r.store.delete('tvFeed')
  r.store.delete('tvAlerts')
  const g = reads()
  await r.beats(4)
  expect({ reads: reads(), kept: r.store.has('tvAlerts') }).toEqual({ reads: g, kept: false })
})

test('/lab-tv score with names that only sent closes reads no history for them', { timeoutMs: 60_000 }, async ($, on) => {
  const closes = [1, 2, 3].map(k => ({ id: String(k), at: NOW - k * 24 * H, name: 'Exit', side: 'close', coin: 'HYPE', interval: '1h' }))
  const r = await started($, on, { feed: () => ({ status: 200, body: { ok: true, alerts: closes } }) })
  await r.run('lab-tv', `link ${HOOK}`)
  const from = r.w.requests.length
  const text = await r.run('lab-tv', 'score')
  expect(text).toMatch(/^Exit · HYPE 1h: nothing to grade \(3 closes left out\)\.$/m)
  expect(r.w.requests.slice(from).filter(b => /candleSnapshot|fundingHistory/.test(b))).toEqual([])
})

// ---- the forecast range --------------------------------------------------------------------------------------------

test('DaviddTech+ connected but not answering is not "Add DaviddTech+"; an answer the desk cannot read is not "no range"', { timeoutMs: 60_000 }, async ($, on) => {
  let how: 'throw' | 'odd' = 'throw'
  const r = await started($, on, {
    tools: ['Bash', 'mcp__claude_ai_DaviddTech_Plus__analyze_asset'],
    mcp: () => (how === 'throw' ? null : { content: [{ type: 'text', text: 'x' }], isError: false, structuredContent: { path: [] } }),
  })
  await r.run('lab-chart', 'BTC 1h')
  await r.clock.settle()
  const down = await r.read()
  expect(down).not.toMatch(/Add DaviddTech\+/)
  expect(down).toMatch(/DaviddTech\+ did not answer/)
  how = 'odd'
  await r.run('lab-chart', 'ETH 1h')
  await r.clock.settle()
  const odd = await r.read()
  expect(odd).not.toMatch(/Add DaviddTech\+|has no forecast range/)
  expect(odd).toMatch(/DaviddTech\+ .*(?:cannot|can't) (?:be )?read/)
})

test('DaviddTech+ does not answer for a while: the pane says that it is waited for, and the range is drawn when it comes, asked for once', { timeoutMs: 60_000 }, async ($, on) => {
  const held: (() => void)[] = []
  let isSlow = true
  on('mcp.call', {}, async (_, e, next) => {
    if (isSlow) await new Promise<void>(go => void held.push(go))
    return next(e)
  })
  const r = await started($, on, {
    tools: ['Bash', 'mcp__claude_ai_DaviddTech_Plus__analyze_asset'],
    candles: () => candlesFixture(60),
    mcp: () => ({ content: [{ type: 'text', text: 'x' }], isError: false, structuredContent: BRIEF_FIXTURE }),
  })
  // The chart itself waits a moment and is open.
  const open = r.run('lab-chart', 'BTC 1h')
  await r.clock.advance(2000)
  expect(await open).toMatch(/^BTC 1h chart open/)
  await r.beats(3)
  const slow = (await r.read()).split('\n').filter(l => /DaviddTech\+/.test(l))
  expect(slow.join('\n')).toMatch(/DaviddTech\+ has not answered yet\. The forecast range is drawn when it comes; the rest of the desk works\./)
  isSlow = false
  held.splice(0).forEach(go => go())
  await r.beats(1)
  const after = await r.read()
  expect(after).not.toMatch(/has not answered yet/)
  expect(after).toMatch(/80% range|forecast range/i)
  expect(r.w.mcpCalls.filter(c => /analyze_asset/.test(JSON.stringify(c)))).toHaveLength(1)
})

// ---- a source that refuses from here -------------------------------------------------------------------------------

test('a source that refuses requests from here says so, and never "ask again in a minute"', { timeoutMs: 90_000 }, async ($, on) => {
  const r = await started($, on, { candles: () => candlesFixture(400), get: url => (url.includes('bybit') ? { status: 403, text: PAGE } : undefined) })
  const ask = async () => String((await $.tool.call({ tool: TEST_TOOL_NAME, coin: 'BTC', interval: '1h', enter: 'oi change 24 > 1', hold: 6, mark: false } as never)).result ?? '')
  const said = await ask()
  expect(said).toMatch(/Bybit refuses requests from here/)
  expect(said).not.toMatch(/open interest[^\n]*ask again in a minute|Bybit was busy/i)
  void CHART_TOOL_NAME
})

// ---- a day without a check -----------------------------------------------------------------------------------------

test('alerts not checked for a day: the chart\'s foot says the day too', { timeoutMs: 300_000 }, async ($, on) => {
  const r = await started($, on, {}, { alerts: [{ coin: 'BTC', dir: 'above', price: 900_000, note: '', at: NOW - 3_600_000 }], alertsSeenAt: NOW })
  await r.run('lab-chart', 'BTC 1d')
  await r.beats(2)
  r.door.how = a => (a.type === 'metaAndAssetCtxs' ? { status: 200, text: '{"coins":[]}' } : null)
  await r.beats(4)
  for (let i = 0; i < 25; i++) await r.clock.advance(3_600_000)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /alert waiting/ }))?.text).toMatch(/ 1 alert waiting, not checked since 2026-11-16 12:01 UTC\.$/)
  await ui.unmount()
})
