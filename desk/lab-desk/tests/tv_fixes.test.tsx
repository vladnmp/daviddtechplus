// The TradingView alerts after the wider audit (22 Dec 2026): a cleared list stays cleared, a dead link is said by the
// reply itself, and the scorecard names every alert it leaves out and why.

import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

import type { On } from 'claude-code'

import { ALERTS_TOOL_NAME } from '../hooks/register'
import { NOW, candlesFixture, engine, typed } from './fixtures'
import { UNKNOWN_LINK } from './fixtures-r1'

const H = 3_600_000
const HOOK = `https://vlad-64070--daviddtech-plus-tv.modal.run/tv/${'0123456789abcdef0123'}${'AbCdEfGhIjKlMnOpQrStUv_-'}`
const banned = /\b(buy|buying|sell|selling|signals?|targets?|edge|expected move)\b/i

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

/** Toasts and notifications, in order. */
function heard(on: On): string[] {
  const said: string[] = []
  on('ui.toast', (_, e) => {
    said.push(e.text)
    return { value: undefined }
  })
  on('ui.notify', (_, e) => {
    said.push(e.text)
    return { value: { isSent: true, channel: 'client' as const } }
  })
  return said
}

const start = async ($: Engine) => void (await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true }))
const tv = async ($: Engine, args: string) => String((await $.command.run(typed('lab-tv', args))).text ?? '')
const alertsTool = async ($: Engine, input: Record<string, unknown>) => String((await $.tool.call({ tool: ALERTS_TOOL_NAME, ...input } as never)).result ?? '')

/** The server's own rule (tvalerts.py, recent): the alerts of 30 days above the cursor, and later than `since`. */
function server(list: { id: string; at: number }[]) {
  return (url: string) => {
    const q = new URL(url).searchParams
    const after = parseInt(q.get('after') ?? '0', 16)
    const since = Number(q.get('since') ?? 0)
    return { status: 200, body: { ok: true, alerts: list.filter(a => parseInt(a.id, 16) > after && a.at > since) } }
  }
}

const dip = (id: number, at: number, over: Record<string, unknown> = {}) => ({ id: id.toString(16), at, name: 'Dip', ticker: 'SOLUSDT', interval: '1h', side: 'long', price: 100, coin: 'SOL', ...over })

test('/lab-tv clear with the feed on: the dropped alerts stay gone, in this session and the next; a new one still comes', { timeoutMs: 60_000 }, async ($, on) => {
  const list = Array.from({ length: 12 }, (_, i) => dip(1000 + i, NOW - (30 - i) * H))
  const w = engine(on, { feed: url => server(list)(url) })
  const clock = mock.clock(on, { now: NOW })
  const store = memStore(on)
  const said = heard(on)
  await start($)
  expect(await tv($, `link ${HOOK}`)).toMatch(/12 alerts from the last 30 days came in\./)
  expect(await tv($, 'clear')).toBe('12 kept alerts dropped from this PC, and their pins.\nNext: /lab-tv')
  await clock.advance(61_000)
  expect(said.filter(t => t.includes('TradingView'))).toEqual([])
  expect(await tv($, '')).toMatch(/^0 kept on this PC\.$/m)
  // The feed is asked only for what came after the last one dropped, not for its 30 days again.
  expect(w.fetches.filter(f => f.includes('/tv/')).at(-1)).toMatch(/\?(?:after|since)=/)
  // A second clear of the empty list forgets nothing of that.
  expect(await tv($, 'clear')).toBe('No TradingView alerts are kept on this PC, so there was nothing to clear.\nNext: /lab-tv')
  expect(await tv($, '')).toMatch(/^0 kept on this PC\.$/m)
  // The next session starts from the store: still gone.
  await start($)
  await clock.advance(61_000)
  expect(store.get('tvAlerts')).toEqual([])
  // One that comes after the clear is said and kept as always, and only that one.
  list.push(dip(1012, NOW + 2 * 60_000, { name: 'Breakout' }))
  await clock.advance(61_000)
  expect(said.filter(t => t.includes('Breakout')).length).toBeGreaterThan(0)
  expect(said.filter(t => t.includes('Dip'))).toEqual([])
  expect((store.get('tvAlerts') as { name: string }[]).map(a => a.name)).toEqual(['Breakout'])
})

test('a clear while the feed is off holds when it goes on again, and reset everything forgets it', { timeoutMs: 60_000 }, async ($, on) => {
  const list = [dip(1, NOW - 5 * H), dip(2, NOW - 4 * H)]
  engine(on, { feed: url => server(list)(url) })
  mock.clock(on, { now: NOW })
  const store = memStore(on)
  heard(on)
  await start($)
  await tv($, `link ${HOOK}`)
  await tv($, 'off')
  await tv($, 'clear')
  await tv($, `link ${HOOK}`)
  expect(store.get('tvAlerts')).toEqual([])
  // Another account's link counts its alerts from 1 again: one that came after the clear is read all the same.
  list.splice(0, 2, dip(1, NOW - 9 * H), dip(2, NOW + 1_000, { name: 'Breakout' }))
  await tv($, '')
  expect((store.get('tvAlerts') as { name: string }[]).map(a => a.name)).toEqual(['Breakout'])
  await $.command.run(typed('lab-chart', 'reset everything'))
  list.splice(0, 2, dip(1, NOW - 9 * H))
  expect(await tv($, `link ${HOOK}`)).toMatch(/ 1 alert from the last 30 days came in\./)
})

test('a link the server does not know: the reply says nothing is being read, and so does the status', { timeoutMs: 60_000 }, async ($, on) => {
  let isGone = true
  const w = engine(on, { feed: () => (isGone ? UNKNOWN_LINK : { status: 200, body: { ok: true, alerts: [] } }) })
  const clock = mock.clock(on, { now: NOW })
  memStore(on)
  heard(on)
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  await start($)
  const typedSays = await tv($, `link ${HOOK}`)
  const toolSays = await alertsTool($, { action: 'on', link: HOOK })
  for (const t of [typedSays, toolSays]) {
    expect(t).not.toMatch(/alerts on|every 10 seconds/)
    expect(t).toMatch(/^TradingView alerts: that link no longer works, so nothing is being read\. \/lab-tv on asks DaviddTech\+ for the new one\.\nNext: \/lab-tv on$/)
    expect(t).not.toMatch(banned)
  }
  const reads = w.fetches.filter(f => f.includes('/tv/')).length
  await clock.advance(5 * 61_000)
  expect(w.fetches.filter(f => f.includes('/tv/'))).toHaveLength(reads)
  const status = await tv($, '')
  expect(status).toMatch(/^TradingView alerts: stopped\. The link was renewed, so nothing is being read: \/lab-tv on picks up the new one\.\n/)
  expect(status).not.toMatch(/every 10 seconds/)
  // A link that works is on again, in the same words as ever.
  isGone = false
  expect(await tv($, `link ${HOOK}`)).toMatch(/^TradingView alerts on: the desk reads them every 10 seconds/)
  expect(await tv($, '')).toMatch(/^TradingView alerts: on, reading https:/)
})

test('a link renewed later: the status says stopped, not on', { timeoutMs: 60_000 }, async ($, on) => {
  let isGone = false
  engine(on, { feed: () => (isGone ? UNKNOWN_LINK : { status: 200, body: { ok: true, alerts: [] } }) })
  const clock = mock.clock(on, { now: NOW })
  memStore(on)
  heard(on)
  await start($)
  expect(await tv($, `link ${HOOK}`)).toMatch(/^TradingView alerts on: /)
  isGone = true
  // Two reads in a row say so (1.5.7).
  await clock.advance(2 * 61_000)
  expect(await tv($, '')).toMatch(/^TradingView alerts: stopped\./)
  // The member's AI, which never sees the toast, reads it in the list.
  expect(await alertsTool($, { action: 'list' })).toMatch(/^TradingView alerts \(0 kept\)\. The link was renewed, so nothing new is being read: \/lab-tv on picks up the new one\.$/m)
})

/** Nine rules with 12 alerts each, 26 hours apart, over BTC, ETH and SOL. */
const NINE = Array.from({ length: 9 * 12 }, (_, i) => {
  const rule = Math.floor(i / 12)
  const coin = (['BTC', 'ETH', 'SOL'] as const)[rule % 3] as string
  return dip(i + 1, NOW - 380 * H + (i % 12) * 26 * H + rule * 60_000, { name: `Rule ${rule + 1}`, coin, ticker: `${coin}USDT` })
})

test('/lab-tv score names the alerts over the six shown, and those whose candles could not be read', { timeoutMs: 60_000 }, async ($, on) => {
  let isEthDown = false
  engine(on, { candles: () => candlesFixture(400), candleStatus: coin => (isEthDown && coin === 'ETH' ? 429 : undefined) })
  const clock = mock.clock(on, { now: NOW })
  memStore(on, { tvAlerts: NINE })
  heard(on)
  await start($)
  const all = await tv($, 'score')
  expect(all.match(/^- Rule \d/gm)).toEqual(['- Rule 1', '- Rule 2', '- Rule 3', '- Rule 4', '- Rule 5', '- Rule 6'])
  expect(all).toMatch(/^Not shown, 6 at most: Rule 7 · BTC 1h, Rule 8 · ETH 1h, Rule 9 · SOL 1h\. \/lab-tv score <name> shows one\.$/m)
  // Every rule the desk kept is in the reply.
  for (let k = 1; k <= 9; k++) expect(all).toContain(`Rule ${k}`)
  expect(await alertsTool($, { action: 'score' })).toMatch(/^Not shown, 6 at most: Rule 7/m)
  isEthDown = true
  await clock.advance(5 * 60_000)
  const some = await tv($, 'score')
  expect(some.match(/^- Rule \d/gm)).toEqual(['- Rule 1', '- Rule 3', '- Rule 4', '- Rule 6'])
  expect(some).toMatch(/^Not read just now, Hyperliquid was busy: Rule 2 · ETH 1h, Rule 5 · ETH 1h\. Ask again in a minute\.$/m)
  expect(some).toMatch(/^Not shown, 6 at most: Rule 7/m)
  for (const t of [all, some]) expect(t).not.toMatch(banned)
  // One rule asked by name, its candles refused: the reason stays the busy read.
  expect((await tv($, 'score Rule 2')).split('\n')[0]).toBe('Hyperliquid was busy, so Rule 2 · ETH 1h could not be read. Ask again in a minute.')
})

test('/lab-tv score on a coin with few candles says that, not that Hyperliquid was busy', { timeoutMs: 60_000 }, async ($, on) => {
  engine(on, { candles: coin => candlesFixture(coin === 'HYPE' ? 25 : 400) })
  mock.clock(on, { now: NOW })
  memStore(on, { tvAlerts: [...NINE.slice(0, 12), dip(900, NOW - 5 * H, { name: 'New one', coin: 'HYPE', ticker: 'HYPEUSDT' })] })
  heard(on)
  await start($)
  const both = await tv($, 'score')
  expect(both).toMatch(/^Rule 1 · BTC 1h/)
  expect(both).toMatch(/^Too few candles yet \(60 needed\): New one · HYPE 1h \(25\)\.$/m)
  const one = await tv($, 'score New one')
  expect(one).not.toMatch(/Could not read/)
  expect(one).toMatch(/^Nothing to grade yet\.\nToo few candles yet \(60 needed\): New one · HYPE 1h \(25\)\.$/m)
})

test('the line for alerts the desk cannot grade names all of them', { timeoutMs: 60_000 }, async ($, on) => {
  engine(on, { candles: () => candlesFixture(400) })
  mock.clock(on, { now: NOW })
  const stocks = ['AAPL', 'MSFT', 'AMZN', 'GOOG', 'META', 'TSLA'].map((t, i) => dip(500 + i, NOW - (9 - i) * H, { name: `${t} high`, coin: undefined, ticker: t }))
  memStore(on, { tvAlerts: [...NINE.slice(0, 12), ...stocks] })
  heard(on)
  await start($)
  const text = await tv($, 'score')
  expect(text).toMatch(/^6 alerts not graded here, not a crypto coin on Hyperliquid: AAPL high \(AAPL\), MSFT high \(MSFT\), AMZN high \(AMZN\), GOOG high \(GOOG\), META high \(META\), TSLA high \(TSLA\)\./m)
})

test('/lab-tv score: names that only sent closes take no place, are named once, and none of their history is read', { timeoutMs: 60_000 }, async ($, on) => {
  const w = engine(on, { candles: () => candlesFixture(400) })
  mock.clock(on, { now: NOW })
  // Six exits first, on HYPE; then two rules with longs.
  const exits = Array.from({ length: 18 }, (_, i) => dip(i + 1, NOW - 385 * H + i * H, { name: `Exit ${(i % 6) + 1}`, side: 'close', coin: 'HYPE', ticker: 'HYPEUSDT', rule: undefined }))
  memStore(on, { tvAlerts: [...exits, ...NINE.slice(0, 24).map((a, i) => ({ ...a, id: String(100 + i).padStart(26, '0') }))] })
  heard(on)
  await start($)
  const all = await tv($, 'score')
  expect(all.match(/^- Rule \d/gm)).toEqual(['- Rule 1', '- Rule 2'])
  expect(all).toMatch(/^Closes only, so nothing to grade: (?:Exit \d · HYPE 1h(?:, |\.$)){6}/m)
  expect(all).not.toContain('Not shown')
  expect(all).toMatch(/^Next: \/lab-tv score Rule 1$/m)
  expect(w.requests.filter(r => r.includes('candleSnapshot') && r.includes('HYPE'))).toEqual([])
  // Asked for by name, it says what was left out, as before.
  expect(await tv($, 'score Exit 2')).toMatch(/^Exit 2 · HYPE 1h: nothing to grade \(3 closes left out\)\.$/m)
  expect(all).not.toMatch(banned)
})

test('with no alert kept the next step is one that leads somewhere: a TradingView alert, or the new link', { timeoutMs: 60_000 }, async ($, on) => {
  let isGone = false
  engine(on, { feed: () => (isGone ? UNKNOWN_LINK : { status: 200, body: { ok: true, alerts: [] } }) })
  const clock = mock.clock(on, { now: NOW })
  memStore(on)
  heard(on)
  await start($)
  await tv($, `link ${HOOK}`)
  const paste = 'Next: ask Claude "help me set up a TradingView alert with my link"'
  expect((await tv($, '')).split('\n').at(-1)).toBe(paste)
  expect((await alertsTool($, { action: 'list' })).split('\n').at(-1)).toBe(paste)
  isGone = true
  // Two reads in a row say so (1.5.7).
  await clock.advance(2 * 61_000)
  expect((await tv($, '')).split('\n').at(-1)).toBe('Next: /lab-tv on')
  expect((await alertsTool($, { action: 'list' })).split('\n').at(-1)).toBe('Next: /lab-tv on')
})
