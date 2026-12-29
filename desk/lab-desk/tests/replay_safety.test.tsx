// Bar replay never gives the practice away (compare, alerts, saves); the chart never hangs on a missing coin or a slow DaviddTech+; a double press spends one request.

import { expect, mock, test } from 'claude-code/testing'

import type { On } from 'claude-code'

import { CHART_TOOL_NAME, READ_TOOL_NAME } from '../hooks/register'
import { BAND, BRIEF_FIXTURE, NOW, PANE, candlesFixture, engine, typed } from './fixtures'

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
const TOOL = 'mcp__claude_ai_DaviddTech___analyze_asset'

/** BTC candles whose last 10 sit at 54,3xx: anything showing them in replay is a leak. */
function sentinelRows() {
  const rows = candlesFixture(120)
  rows.slice(-10).forEach((r, i) => {
    const p = (54_310 + i).toFixed(1)
    Object.assign(r, { o: p, h: p, l: p, c: p })
  })
  return rows
}

test('compare in bar replay measures over the candles shown, like the read tool', { timeoutMs: 20000 }, async ($, on) => {
  const btc = sentinelRows()
  engine(on, { candles: coin => (coin === 'BTC' ? btc : candlesFixture(120)) })
  mock.clock(on, { now: NOW })
  memStore(on)
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  await $.command.run(typed('lab-chart', 'replay 10'))
  const reply = (await $.command.run(typed('lab-chart', 'compare ETH'))).text ?? ''
  const read = String((await $.tool.call({ tool: READ_TOOL_NAME, candles: 1 })).result ?? '')
  const replyBtc = /vs BTC ([+-][\d.]+%)/.exec(reply)?.[1]
  const readBtc = /vs BTC ([+-][\d.]+%)/.exec(read)?.[1]
  // Both should be measured on the candles the person sees.
  expect({ reply: replyBtc, read: readBtc, text: reply }).toEqual({ reply: readBtc, read: readBtc, text: reply })
})

test('an alert set in bar replay never says the live price', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { candles: () => sentinelRows() })
  mock.clock(on, { now: NOW })
  memStore(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  await $.command.run(typed('lab-chart', 'replay 10'))
  const reply = (await $.command.run(typed('lab-alert', 'BTC above 50000'))).text ?? ''
  expect(reply).not.toMatch(/97,123/)
})

test('a save in bar replay leaves the DaviddTech+ range off, as the pane does, and no hidden candle reaches a file', { timeoutMs: 20000 }, async ($, on) => {
  const brief = { ...BRIEF_FIXTURE, at_your_price: { price_now: 97_123, range_80_at_horizon: [90_000, 104_000], central_path_at_horizon: 97_200 } }
  engine(on, { tools: [TOOL], mcp: () => ({ content: [{ type: 'text' as const, text: '# brief' }], isError: false, structuredContent: brief }), candles: () => sentinelRows() })
  mock.clock(on, { now: NOW })
  memStore(on)
  const files = new Map<string, string>()
  on('fs.write', (_, e) => (files.set(e.path, e.text), { value: undefined }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  await $.command.run(typed('lab-chart', 'save'))
  const liveSvg = [...files.entries()].find(([k]) => k.endsWith('.svg') && !k.endsWith('_card.svg'))?.[1] ?? ''
  files.clear()
  await $.command.run(typed('lab-chart', 'replay 10'))
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const paneSvg = String((await pane.find({ type: 'Svg' }))?.props?.source ?? '')
  await pane.unmount()
  await $.command.run(typed('lab-chart', 'save'))
  const replaySvg = [...files.entries()].find(([k]) => k.endsWith('.svg') && !k.endsWith('_card.svg'))?.[1] ?? ''
  expect({ liveHasFan: /next 5d/.test(liveSvg), paneHasFan: /next 5d/.test(paneSvg) }).toEqual({ liveHasFan: true, paneHasFan: false })
  const sentinelIn = [...files.entries()].filter(([, t]) => /5431\d/.test(t)).map(([k]) => k)
  expect({ replaySaveHasRange: /next 5d/.test(replaySvg), csvSaved: [...files.keys()].some(k => k.endsWith('.csv')), sentinelIn }).toEqual({ replaySaveHasRange: false, csvSaved: true, sentinelIn: [] })
})

test('a coin Hyperliquid sends no candles for says so, never "Loading candles…" for ever', { timeoutMs: 20000 }, async ($, on) => {
  engine(on, { candles: coin => (coin === 'FOO' ? [] : candlesFixture(120)), mainExtra: [{ name: 'FOO', markPx: '1', prevDayPx: '1' }] })
  const clock = mock.clock(on, { now: NOW })
  memStore(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  await $.command.run(typed('lab-watch', 'BTC FOO'))
  const band = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await band.press({ key: 'coin-FOO' })
  await band.unmount()
  await clock.advance(5 * 60_000)
  const seen: string[] = []
  for (const surface of ['desktop', 'terminal'] as const) {
    const pane = await $.ui.mount({ ...PANE, surface })
    const loading = await pane.find({ type: 'Text', text: /Loading candles/ })
    seen.push(`${surface}: ${loading?.text ?? 'none'}`)
    await pane.unmount()
  }
  expect(seen).toEqual(['desktop: none', 'terminal: none'])
})

test('a double press on Show range spends one guest request, not two', { timeoutMs: 20000 }, async ($, on) => {
  const brief = BRIEF_FIXTURE
  const w = engine(on, { tools: [TOOL], mcp: () => ({ content: [{ type: 'text' as const, text: '# brief' }], isError: false, structuredContent: brief }), usage: { tier: 'guest', remaining_today: 3, daily_limit: 3 } })
  mock.clock(on, { now: NOW })
  memStore(on)
  await $.command.run(typed('lab-chart', 'BTC'))
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await Promise.all([ui.press({ key: 'range' }), ui.press({ key: 'range' }).catch(() => null)])
  await ui.unmount()
  expect(w.mcpCalls.filter(c => c.tool === 'analyze_asset')).toHaveLength(1)
})

test('on 1d the practice line says when the last shown candle closed, not when it opened', { timeoutMs: 20000 }, async ($, on) => {
  const DAY = 24 * HOUR
  const rows = Array.from({ length: 120 }, (_, k) => {
    const t = Date.UTC(2026, 10, 16) - (120 - k) * DAY
    const o = 90_000 + (k % 7) * 300
    return { t, T: t + DAY - 1, s: 'BTC', i: '1d', o: o.toFixed(1), c: (o + 120).toFixed(1), h: (o + 300).toFixed(1), l: (o - 200).toFixed(1), v: '10.0', n: 100 }
  })
  engine(on, { candles: () => rows })
  mock.clock(on, { now: NOW })
  memStore(on)
  await $.command.run(typed('lab-chart', 'BTC 1d'))
  const r = (await $.command.run(typed('lab-chart', 'replay 10'))).text ?? ''
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const ask = (await pane.find({ type: 'Text', text: /^It is / }))?.text ?? ''
  await pane.unmount()
  // The last shown daily candle opened 5 Nov 00:00 and closed 6 Nov 00:00: it is 6 Nov, 00:00.
  expect(ask).toBe('It is 6 Nov, 00:00 UTC. Will the next candle close higher or lower?')
  expect(r).toMatch(/^Practice \(Replay\) from the 2026-11-05 00:00 candle; it is 2026-11-06 00:00 UTC: 10 later candles hidden\./)
})

test('the /lab-chart reply and the drawn pane never wait on a slow DaviddTech+ answer', { timeoutMs: 20000 }, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  let answered = false
  // Wrap the fixture's own mcp.call hook: analyze_asset answers after 25 s, as a cold connector might.
  const slowOn = ((name: string, ...rest: unknown[]) => {
    if (name !== 'mcp.call') return (on as (...a: unknown[]) => unknown)(name, ...rest)
    const h = rest[rest.length - 1] as (...a: unknown[]) => unknown
    return (on as (...a: unknown[]) => unknown)(name, ...rest.slice(0, -1), async ($$: unknown, e: { tool: string }, next: unknown) => {
      if (e.tool === 'analyze_asset') {
        await clock.sleep(25_000)
        answered = true
      }
      return h($$, e, next)
    })
  }) as unknown as On
  engine(slowOn, { tools: [TOOL], mcp: () => ({ content: [{ type: 'text' as const, text: '# brief' }], isError: false, structuredContent: BRIEF_FIXTURE }) })
  memStore(on)
  let replied = false
  const p = $.command.run(typed('lab-chart', 'BTC 1h')).then(r => ((replied = true), r))
  await clock.settle()
  await clock.advance(3_000)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const drawn = Boolean(await ui.find({ type: 'Svg' }))
  await ui.unmount()
  const before = { replied, answered, drawn }
  await clock.advance(30_000)
  const r = await p
  expect({ before, text: r.text }).toEqual({ before: { replied: true, answered: false, drawn: true }, text: r.text })
})

test('the chart tool in bar replay: compare, alerts and save use neither the hidden candles nor the live price', { timeoutMs: 20000 }, async ($, on) => {
  const btc = sentinelRows()
  engine(on, { candles: coin => (coin === 'BTC' ? btc : candlesFixture(120)) })
  mock.clock(on, { now: NOW })
  memStore(on)
  const files = new Map<string, string>()
  on('fs.write', (_, e) => (files.set(e.path, e.text), { value: undefined }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  await $.command.run(typed('lab-chart', 'replay 10'))
  const cmp = String((await $.tool.call({ tool: CHART_TOOL_NAME, compare: 'ETH' })).result ?? '')
  const alertPrice = String((await $.tool.call({ tool: CHART_TOOL_NAME, alerts: [{ price: 50000, direction: 'above' }] })).result ?? '')
  const alertWhen = String((await $.tool.call({ tool: CHART_TOOL_NAME, alerts: [{ when: 'close > 60000' }] })).result ?? '')
  await $.tool.call({ tool: CHART_TOOL_NAME, save: true })
  const leaks = {
    compareSaysHidden: /-4\d\.\d\d%/.test(cmp),
    alertPriceSaysLive: /97,123/.test(alertPrice),
    alertWhenSaysLive: /54,3\d\d/.test(alertWhen),
    savedFilesWithHidden: [...files.entries()].filter(([, t]) => /5431\d/.test(t)).map(([k]) => k),
  }
  expect({ leaks, cmp: cmp.slice(0, 400), alertPrice: alertPrice.slice(0, 300), alertWhen: alertWhen.slice(0, 300) }).toEqual({
    leaks: { compareSaysHidden: false, alertPriceSaysLive: false, alertWhenSaysLive: false, savedFilesWithHidden: [] },
    cmp: cmp.slice(0, 400),
    alertPrice: alertPrice.slice(0, 300),
    alertWhen: alertWhen.slice(0, 300),
  })
})

test('an alert reached unseen stays quiet in bar replay and the stamp holds; back to live it is told', { timeoutMs: 20000 }, async ($, on) => {
  // BTC 1h candles whose 09:00 candle (3 h before now) reaches 100,050; the rest stay under 97,700.
  const rows = candlesFixture(120).map(r => (r.t === NOW - 3 * HOUR ? { ...r, h: '100050.0' } : r))
  engine(on, { candles: () => rows })
  const clock = mock.clock(on, { now: NOW })
  const store = memStore(on)
  const toasts: string[] = []
  on('ui.toast', (_, e) => (toasts.push(e.text), { value: undefined }))
  on('ui.notify', () => ({ value: { isSent: true, channel: 'client' as const } }))
  store.set('alerts', [{ coin: 'BTC', dir: 'above', price: 100_000, note: '', at: NOW - 7 * HOUR }])
  store.set('alertsSeenAt', NOW - 6 * HOUR)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  await $.command.run(typed('lab-chart', 'replay 10'))
  await clock.advance(31_000)
  expect({ said: toasts.filter(t => t.startsWith('Alert:')), seenAt: store.get('alertsSeenAt'), waiting: (store.get('alerts') as unknown[]).length }).toEqual({ said: [], seenAt: NOW - 6 * HOUR, waiting: 1 })
  await $.command.run(typed('lab-chart', 'replay off'))
  await clock.advance(31_000)
  expect(toasts.filter(t => t.startsWith('Alert:'))).toEqual(['Alert: BTC got to 100,000 while the desk was not checking (16 Nov, about 09:00 UTC). Now 97,123.'])
  expect(store.get('alerts')).toEqual([])
})

test('in bar replay Claude is not told the alerts said lately (they carry live prices); back to live it is', { timeoutMs: 20000 }, async ($, on) => {
  const w = engine(on, { candles: () => candlesFixture(120) })
  const clock = mock.clock(on, { now: NOW })
  memStore(on)
  on('ui.toast', () => ({ value: undefined }))
  on('ui.notify', () => ({ value: { isSent: true, channel: 'client' as const } }))
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const price = w.price('BTC')
  await $.command.run(typed('lab-alert', `BTC above ${Math.round(price + 100)}`))
  w.setPrice('BTC', price + 200)
  await clock.advance(31_000)
  const isSaid = async () => String((await $.tool.call({ tool: READ_TOOL_NAME, candles: 1 })).result ?? '').includes('Alerts said lately')
  const live = await isSaid()
  await $.command.run(typed('lab-chart', 'replay 10'))
  const practice = await isSaid()
  await $.command.run(typed('lab-chart', 'replay off'))
  expect({ live, practice, back: await isSaid() }).toEqual({ live: true, practice: false, back: true })
})

