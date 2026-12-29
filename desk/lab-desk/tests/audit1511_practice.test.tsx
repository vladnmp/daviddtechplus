// Practice (Replay) keeps what came after its point to itself, in every list, row, menu and answer (audit of 28 Dec
// 2026: LD-04, LD-05, LD-11), and waits that end: the forecast ask, the tour's reading, the chart tool's refresh
// (LD-08, LD-09, LD-10). Then another account's TradingView link (LD-12) and a candle file's timeframe.

import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On } from 'claude-code'

import { CHART_TOOL_NAME, HISTORY_TOOL_NAME, LOOK_TOOL_NAME, READ_TOOL_NAME, SWARM_TOOL_NAME, TEST_TOOL_NAME, TRADES_TOOL_NAME, candlesUpTo } from '../hooks/register'
import { parseMark } from '../hooks/marks'
import { BAND, BRIEF_FIXTURE, NOW, PANE, candlesFixture, engine, typed } from './fixtures'
import type { World, WorldOptions } from './fixtures'
import { brokers } from './fixtures-brokers'
import type { BrokerWorld } from './fixtures-brokers'
import { started } from './fixtures-r1'
import { FEED, banned } from './fixtures-r2'
import { memStore } from './fixtures-t'

declare const setTimeout: (f: () => void, ms: number) => unknown
const H = 3_600_000
const LONG = { timeoutMs: 60_000 }

type Walk = { b: BrokerWorld; w: World; store: Map<string, unknown>; files: Map<string, string>; now: () => number; cmd: (name: string, args: string) => Promise<string>; tool: (fields: Record<string, unknown>, name?: string) => Promise<string>; wait: (ms: number) => Promise<void> }

/**
 * The desk with the brokers behind it (their live prices three times their candles, so a price that leaks is seen) and
 * a clock that goes on by itself while a call runs, up to `upTo` ms: a call still open then answers "no answer".
 */
async function brokerDesk($: Engine, on: On, opts: WorldOptions = {}, upTo = 120_000): Promise<Walk> {
  let now = NOW
  const b = brokers(() => now)
  b.up = 3
  const w = engine(on, { get: b.get, candles: () => candlesFixture(400), markets: true, ...opts })
  const clock = mock.clock(on, { now: NOW })
  const m = memStore(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const step = async (ms: number) => {
    now += ms
    await clock.advance(ms)
  }
  const go = async (p: Promise<unknown>, of: (x: unknown) => string): Promise<string> => {
    let is = false
    p.then(() => { is = true }, () => { is = true })
    // Small steps while a call is quick, larger ones for a long wait (a hook held for 10 real seconds is dropped).
    for (let gone = 0, ms = 50; !is && gone < upTo; gone += ms) {
      await new Promise<void>(r => setTimeout(() => r(), 1))
      if (gone >= 2_000) ms = 500
      await step(ms)
    }
    return is ? of(await p) : 'no answer'
  }
  return {
    b, w, store: m.store, files: m.files, now: () => now, wait: step,
    cmd: (name, args) => go($.command.run(typed(name, args)), x => String((x as { text?: string }).text ?? '')),
    tool: (fields, name = CHART_TOOL_NAME) => go($.tool.call({ tool: name, ...fields } as never), x => String((x as { result?: string }).result ?? '')),
  }
}

const ok = (alerts: unknown[] = []) => ({ status: 200, body: { ok: true, alerts } })
const tvAlert = (id: string, at: number, name: string, price: number) => ({ id, at, name, side: 'long', price, coin: 'BTC', interval: '1h' })

// ---- LD-04: the member's own lists of alerts --------------------------------------------------------------------------

test('practice: the TradingView list, typed and for Claude, holds the alerts up to the practice point and says how many wait', LONG, async ($, on) => {
  const kept = [tvAlert('1', NOW - 40 * H, 'EARLY', 91_234), tvAlert('2', NOW - 2 * H, 'LATE', 97_412)]
  const r = await started($, on, { candles: () => candlesFixture(200), feed: () => ok() }, { tvFeed: FEED, tvAlerts: kept })
  await r.run('lab-chart', 'BTC 1h')
  // Live, both are there.
  expect(await r.tv({ action: 'list' })).toMatch(/97412[\s\S]*91234/)
  await r.run('lab-chart', 'practice 20')
  const said = [await r.tv({ action: 'list' }), await r.run('lab-tv', ''), await r.run('lab-tv', 'list'), await r.run('lab-tv', 'what')]
  for (const text of said) {
    expect(text).toContain('91234')
    expect(text).not.toMatch(/97412|LATE/)
    expect(text).toContain('1 TradingView alert waits until the chart is live again.')
    expect(text).not.toMatch(banned)
  }
  await r.run('lab-chart', 'practice off')
  expect(await r.run('lab-tv', '')).toMatch(/97412[\s\S]*91234/)
})

test('practice: with every TradingView alert after the practice point the list never says that there are none', LONG, async ($, on) => {
  const r = await started($, on, { candles: () => candlesFixture(200), feed: () => ok() }, { tvFeed: FEED, tvAlerts: [tvAlert('1', NOW - 3 * H, 'LATE1', 97_411), tvAlert('2', NOW - 2 * H, 'LATE2', 97_412)] })
  await r.run('lab-chart', 'BTC 1h')
  await r.run('lab-chart', 'practice 20')
  for (const text of [await r.tv({ action: 'list' }), await r.run('lab-tv', ''), await r.run('lab-tv', 'score'), await r.tv({ action: 'score' })]) {
    expect(text).not.toMatch(/9741\d|LATE|No TradingView alerts yet|sets them up/)
    expect(text).toContain('2 TradingView alerts wait until the chart is live again.')
    expect(text).toMatch(/\nNext: /)
  }
})

test('practice: the scorecard counts the alerts up to the practice point alone', LONG, async ($, on) => {
  const kept = [...[90, 70, 50].map((h, i) => tvAlert(String(i + 1), NOW - h * H, 'DIP', 95_000)), tvAlert('4', NOW - 2 * H, 'DIP', 97_412), tvAlert('5', NOW - H, 'LATE', 97_413)]
  const r = await started($, on, { candles: () => candlesFixture(300), feed: () => ok() }, { tvFeed: FEED, tvAlerts: kept })
  await r.run('lab-chart', 'BTC 1h')
  await r.run('lab-chart', 'practice 20')
  const text = await r.run('lab-tv', 'score')
  expect(text).toMatch(/^DIP · BTC 1h · long: 3 alerts /m)
  expect(text).not.toMatch(/LATE|16 Nov/)
  expect(text).toContain('2 TradingView alerts wait until the chart is live again.')
})

test('practice: the price alerts waiting are listed without their price, in the list and in the words of remove and undo', LONG, async ($, on) => {
  const r = await started($, on, { candles: () => candlesFixture(200) })
  await r.run('lab-chart', 'BTC 1h')
  await r.run('lab-alert', 'BTC above 98765')
  await r.run('lab-alert', 'SOL below 123')
  expect(await r.run('lab-alert', '')).toMatch(/1\. BTC above 98,765\n2\. SOL below 123/)
  await r.run('lab-chart', 'practice 20')
  const list = await r.run('lab-alert', '')
  expect(list).toMatch(/^2 alerts wait until the chart is live again\./)
  expect(list).toMatch(/\n1\. BTC above a price\n2\. SOL below a price\n/)
  const gone = [await r.run('lab-alert', 'remove 1'), String((await $.tool.call({ tool: CHART_TOOL_NAME, remove_alerts: ['SOL'] } as never)).result ?? '')]
  expect(gone[0]).toBe('Removed BTC above a price.\nNext: /lab-alert list')
  expect(gone[1]).toContain('Removed SOL below a price.')
  await r.run('lab-alert', 'ETH below 1234')
  await r.run('lab-alert', 'clear')
  gone.push(await r.run('lab-alert', 'undo'))
  expect(gone[2]).toMatch(/^1 alert waiting again: ETH below a price\./)
  for (const text of [list, ...gone]) expect(text).not.toMatch(/98,?765|\b123\b|1,?234/)
})

// ---- LD-05: one coin on two brokers is one market -------------------------------------------------------------------

/** Every string of a drawn tree, the options of its menus too. */
const wordsIn = (tree: unknown): string => JSON.stringify(tree)

for (const [open, watched] of [['BTC kraken 1h', 'BTC ETH'], ['BTC 1h', 'BTC kraken, ETH']] as const)
  test(`practice on ${open}: the same coin of another broker shows no live price in the row above the prompt and the Coin menu`, LONG, async ($, on) => {
    const d = await brokerDesk($, on)
    await d.cmd('lab-watch', watched)
    await d.cmd('lab-chart', open)
    const seen = async () => {
      const out: string[] = []
      for (const columns of [100, 30]) {
        const band = await $.ui.mount({ ...BAND, surface: 'desktop', props: { ...BAND.props, bodyColumns: columns } })
        out.push(wordsIn(await band.drawn()))
        await band.unmount()
      }
      for (const surface of ['desktop', 'terminal'] as const) {
        const pane = await $.ui.mount({ ...PANE, surface })
        out.push(wordsIn((await pane.find({ key: 'coin' }))?.props ?? {}))
        await pane.unmount()
      }
      return out
    }
    // Live, the row and the menu give the coin's price: 97,123 on Hyperliquid, about 150,000 on the made-up Kraken.
    const price = /97,123|1[45]\d,\d{3}/
    const before = await seen()
    expect(before[0]).toMatch(price)
    expect(before[2]).toMatch(price)
    await d.cmd('lab-chart', 'practice 20')
    const now = await seen()
    for (const text of now) expect(text).not.toMatch(price)
    // The other coins keep theirs.
    expect(now[0]).toMatch(/3,456/)
    expect(now[2]).toMatch(/SOL/)
  })

test('practice: the small chart keeps the live funding to itself, and a trend line drawn there is said at the last candle shown', LONG, async ($, on) => {
  const d = await brokerDesk($, on, { candles: () => candlesFixture(200) })
  await d.cmd('lab-chart', 'BTC 1h')
  const small = async () => {
    const pane = await $.ui.mount({ ...PANE, surface: 'desktop', props: { ...PANE.props, placement: 'widget' } })
    const out = wordsIn(await pane.drawn())
    await pane.unmount()
    return out
  }
  expect(await small()).toMatch(/funding \+?[\d.]+%/)
  await d.cmd('lab-chart', 'practice 20')
  expect(await small()).not.toMatch(/funding [+-]?\d/)
  await d.cmd('lab-chart', 'BTC kraken 1h')
  await d.cmd('lab-chart', 'practice 20')
  const drew = await d.cmd('lab-mark', 'trend lows')
  const listed = await d.cmd('lab-mark', '')
  const at = (s: string) => /, now ([\d,.]*\d)/.exec(s)?.[1]
  expect([drew, at(drew)]).toEqual([drew, expect.any(String)])
  expect(at(drew)).toBe(at(listed))
})

// ---- LD-11: practice left open while the market goes on --------------------------------------------------------------

/**
 * 1m candles that go on with the clock: each closes one dollar over the last, so a candle's price is its place in time
 * (60,000 at NOW) and Higher is always right. `cap`: the most the source gives in one read, its newest ones; `isDown`: it answers 503.
 */
type Rising = { opts: WorldOptions; now: () => number; cap: number; isDown: boolean; asked: string[] }
function rising(): Rising {
  const MIN = 60_000
  let req = { coin: 'BTC', startTime: 0, endTime: NOW }
  const m: Rising = {
    now: () => NOW, cap: 5000, isDown: false, asked: [],
    opts: {
      candleStatus: () => (m.isDown ? 503 : undefined),
      delay: body => {
        if (!body.includes('"candleSnapshot"')) return undefined
        req = (JSON.parse(body) as { req: typeof req }).req
        m.asked.push(`${req.coin} ${Math.round((req.endTime - req.startTime) / MIN)}`)
        return undefined
      },
      candles: () => {
        const rows: Record<string, unknown>[] = []
        const end = Math.min(req.endTime, m.now())
        for (let t = Math.ceil(req.startTime / MIN) * MIN; t <= end; t += MIN) {
          const c = 60_000 + (t - NOW) / MIN
          rows.push({ t, T: t + MIN - 1, s: 'BTC', i: '1m', o: String(c - 1), c: String(c), h: String(c), l: String(c - 1), v: '1', n: 1 })
        }
        return rows.slice(-m.cap)
      },
    },
  }
  return m
}
const placeOf = (text: string): string | undefined => /it is (\d{4}-\d\d-\d\d \d\d:\d\d) UTC on the chart/.exec(text)?.[1]

test('candlesUpTo never gives a candle from after the time asked', () => {
  const c = [1, 2, 3, 4].map(t => ({ t }))
  for (const at of [0, 1, 2, 3, 99]) expect(candlesUpTo(c, at).filter(k => k.t > at)).toEqual([])
  expect(candlesUpTo(c, 3)).toHaveLength(3)
})

test('practice left open on 1m until its candles left the usual 300 stays where it was: no later candle, the guess counts, Next is one candle on', { timeoutMs: 120_000 }, async ($, on) => {
  const m = rising()
  const d = await brokerDesk($, on, m.opts)
  m.now = d.now
  await d.cmd('lab-chart', 'BTC 1m')
  // The usual 100 back is out of the 300 after 3 h 20 min; from 270 back after half an hour.
  await d.cmd('lab-chart', 'practice 270')
  expect(await d.tool({ guess: 'higher' })).toMatch(/Right! It closed higher, at 59,7\d\d\. Score: 1 of 1 right/)
  await d.cmd('lab-chart', 'compare ETH')
  const read = async () => await d.tool({ candles: 300 }, READ_TOOL_NAME)
  const before = await read()
  expect(before).toMatch(/^Compare: ETH /m)
  const at = placeOf(before)
  expect(at).toBeTruthy()
  for (let i = 0; i < 9; i++) await d.wait(300_000)
  const after = await read()
  expect(placeOf(after)).toBe(at)
  expect(after).toMatch(/^Compare: ETH /m)
  expect((after.match(/\b(?:59,?[89]|60,?\d)\d\d\b/g) ?? []).slice(0, 3)).toEqual([])
  expect(await d.tool({ guess: 'higher' })).toMatch(/Right! It closed higher, at 59,7\d\d\. Score: 2 of 2 right/)
  await d.cmd('lab-chart', 'next')
  const on2 = Date.parse(`${(placeOf(await read()) ?? '').replace(' ', 'T')}Z`) - Date.parse(`${(at ?? '').replace(' ', 'T')}Z`)
  expect(on2).toBe(2 * 60_000)
  // No read asks for more than it needs: the usual 300 while the chart is up to date; the Compare coin's older ones come once.
  const reads = (coin: string) => m.asked.filter(x => x.startsWith(`${coin} `)).map(x => Number(x.split(' ')[1]))
  expect(Math.max(...reads('BTC'))).toBeLessThanOrEqual(302)
  expect(reads('ETH').filter(n => n > 302).length).toBeLessThanOrEqual(1)
})

test('practice whose candles can no longer be read up to now ends with its score and the reason, never on later candles', { timeoutMs: 120_000 }, async ($, on) => {
  const m = rising()
  const said: string[] = []
  on('ui.toast', (_, e) => (said.push(String((e as { text?: unknown }).text ?? '')), { value: undefined }))
  const d = await brokerDesk($, on, m.opts)
  m.now = d.now
  await d.cmd('lab-chart', 'BTC 1m')
  await d.cmd('lab-chart', 'practice 100')
  await d.tool({ guess: 'higher' })
  said.length = 0
  // Nothing is read for half an hour, and then the source has its newest 20 candles alone.
  m.isDown = true
  for (let i = 0; i < 6; i++) await d.wait(300_000)
  expect(said).toEqual([])
  Object.assign(m, { isDown: false, cap: 20 })
  await d.wait(60_000)
  const text = await d.tool({ candles: 3 }, READ_TOOL_NAME)
  expect(said.filter(s => /^Practice done: 1 of 1 right\./.test(s))).toHaveLength(1)
  expect(said.join('\n')).toMatch(/the chart is live again\./)
  expect(said.join('\n')).not.toMatch(banned)
  expect(text).not.toMatch(/Bar replay is on/)
})

// ---- LD-08: a DaviddTech+ ask that is never answered -----------------------------------------------------------------

test('show_range: an ask that DaviddTech+ never answers ends its wait in words, and two minutes later a new ask goes out', LONG, async ($, on) => {
  let isHung = true
  let asks = 0
  const held: (() => void)[] = []
  on('mcp.call', {}, async (_, e, next) => {
    if ((e as { tool?: string }).tool === 'analyze_asset') asks++
    if (!isHung) return next(e)
    // Let go, it fails: a late failure of an old ask.
    await new Promise<void>(go => void held.push(go))
    throw new Error('the connection was lost')
  })
  const d = await brokerDesk($, on, { tools: ['Bash', 'mcp__claude_ai_DaviddTech_Plus__analyze_asset'], mcp: () => ({ content: [{ type: 'text', text: 'x' }], isError: false, structuredContent: BRIEF_FIXTURE }) }, 40_000)
  await d.cmd('lab-chart', 'BTC 1h')
  const said = await d.tool({ show_range: true })
  expect(said).toMatch(/^DaviddTech\+ has not answered yet\. The forecast range is drawn when it comes; /)
  expect(said).toMatch(/\nNext: ask Claude "/)
  expect(said).not.toMatch(banned)
  // Pressed again at once, it waits on the same ask: no second request.
  const before = asks
  expect(await d.tool({ show_range: true })).toMatch(/^DaviddTech\+ has not answered yet\./)
  expect(asks).toBe(before)
  isHung = false
  await d.wait(120_000)
  expect(await d.tool({ show_range: true })).toMatch(/^Asked DaviddTech\+ for the forecast range \(1 request\): it is on the chart\./)
  // The old asks end only now: the range drawn stays.
  held.splice(0).forEach(go => go())
  await d.wait(1_000)
  expect(await d.tool({}, READ_TOOL_NAME)).toMatch(/DaviddTech\+ forecast range on the chart/)
})

test('a connector that never answers holds up neither /lab-tv on nor an exported script', LONG, async ($, on) => {
  const held: (() => void)[] = []
  // The two the session lists; a name it does not have fails at once, as always.
  on('mcp.call', {}, async (_, e, next) => {
    if (!e.server.startsWith('claude_ai_')) return next(e)
    await new Promise<void>(go => void held.push(go))
    throw new Error('the connection was lost')
  })
  const d = await brokerDesk($, on, { tools: ['Bash', 'mcp__claude_ai_DaviddTech_Plus__analyze_asset', 'mcp__claude_ai_DaviddTech_Plus__tv_alerts', 'mcp__claude_ai_DaviddTech_Aid__check_pine'] }, 40_000)
  const tv = await d.cmd('lab-tv', 'on')
  expect(tv).toMatch(/DaviddTech\+ is connected but did not answer with your TradingView link just now, so nothing changed\./)
  await d.cmd('lab-chart', 'BTC 1h')
  await d.cmd('lab-ind', 'ema 20')
  const code = await d.cmd('lab-ind', 'export pine')
  expect(code).toMatch(/DaviddTech Aid could not check it right now\./)
  held.splice(0).forEach(go => go())
  await d.wait(100)
})

// ---- LD-09: a test never waits for the tour's BTC reading ------------------------------------------------------------

test('chart_test on SOL runs while the tour still reads BTC; on BTC 1h it waits a few seconds at most, typed too', LONG, async ($, on) => {
  let isHeld = false
  const held: (() => void)[] = []
  const d = await brokerDesk($, on, {
    delay: body => (isHeld && body.includes('"fundingHistory"') && body.includes('"BTC"') ? new Promise<void>(go => void held.push(go)) : undefined),
  }, 30_000)
  isHeld = true
  expect(await d.cmd('lab', '')).toMatch(/Tour 1 of 3/)
  await d.wait(1_000)
  expect(held.length).toBeGreaterThan(0)
  // The tour's reading hangs; every other read answers.
  isHeld = false
  const ask = { enter: 'close > open', hold: 5, mark: false }
  const from = d.now()
  expect(await d.tool({ ...ask, coin: 'SOL', interval: '1h' }, TEST_TOOL_NAME)).toMatch(/^Test: SOL 1h /)
  expect(d.now() - from).toBeLessThan(4_000)
  expect(await d.tool({ ...ask, coin: 'BTC', interval: '1h' }, TEST_TOOL_NAME)).toMatch(/^Test: BTC 1h /)
  expect(d.now() - from).toBeLessThan(12_000)
  // Typed, it says that BTC is still being read; not for the rest of the session.
  expect(await d.cmd('lab-test', 'close > open hold 6')).toMatch(/^Still reading BTC history for the test\./)
  await d.wait(60_000)
  expect(await d.cmd('lab-test', 'close > open hold 6')).toMatch(/^Test: BTC 1h /)
  held.splice(0).forEach(go => go())
  await d.wait(100)
})

// ---- LD-10: what the chart tool says it did with the candles ---------------------------------------------------------

test('refresh through the chart tool says that the candles were read when they were, else why not and what to do next', LONG, async ($, on) => {
  let isDown = false
  const d = await brokerDesk($, on, { candleStatus: () => (isDown ? 503 : undefined) })
  await d.cmd('lab-chart', 'BTC 1h')
  expect(await d.tool({ refresh: true })).toMatch(/^Read the candles again\.\n/)
  isDown = true
  const said = await d.tool({ refresh: true })
  expect(said).not.toMatch(/Read the candles again/)
  expect(said).toMatch(/^The candles could not be read again just now, so the chart keeps the ones it had\.\n/)
  expect(said).toMatch(/\nNext: ask Claude "refresh the chart"/)
  expect(said).not.toMatch(banned)
})

for (const isLate of [false, true])
  test(`a coin switch while the old coin's read is on its way: ${isLate ? 'with a read that hangs the fib waits in words' : 'the fib is drawn on the new coin\'s candles'}`, LONG, async ($, on) => {
    let isHeld = false
    const held: (() => void)[] = []
    const d = await brokerDesk($, on, {
      delay: body => (isHeld && body.includes('"candleSnapshot"') && body.includes('"BTC"') ? new Promise<void>(go => void held.push(go)) : undefined),
    }, 20_000)
    await d.cmd('lab-chart', 'BTC 1h')
    d.w.isOpen = true
    isHeld = true
    await d.wait(31_000)
    expect(held.length).toBe(1)
    const from = d.now()
    const free = isLate ? null : (async () => {
      while (d.now() - from < 800) await new Promise<void>(r => setTimeout(() => r(), 1))
      held.splice(0).forEach(go => go())
    })()
    const said = await d.tool({ coin: 'ETH', marks: [{ kind: 'fib' }] })
    await free
    expect(said).not.toMatch(/no clear swing/)
    if (isLate) expect(said).toMatch(/1 mark\(s\) skipped: the ETH 1h candles are not here yet, ask again in a moment\./)
    else expect(said).toMatch(/Marks: fib /)
    held.splice(0).forEach(go => go())
    await d.wait(100)
  })

test('a trend line typed on a chart whose candles are not here yet says so', () => {
  expect(parseMark('BTC', 'trend lows', [])).toEqual({ error: 'Not enough candles for a trend line yet; try again when the chart has loaded.' })
  expect(parseMark('BTC', 'trend lows', [{ t: 1, o: 1, h: 1, l: 1, c: 1, v: 1 }])).toEqual({ error: 'No two swing lows in the recent candles yet; try a longer timeframe.' })
})

// ---- a candle file asked for on a timeframe the desk does not know ---------------------------------------------------

test('a candle file on a timeframe it does not have, one the desk does not know too, is said and never run on another one', LONG, async ($, on) => {
  const d = await brokerDesk($, on)
  const rows = Array.from({ length: 400 }, (_, i) => `${(NOW - (400 - i) * H) / 1000},100,${101 + (i % 5)},99,${100 + (i % 5)},1`)
  d.files.set('SPY_1h.csv', ['time,open,high,low,close,volume', ...rows].join('\n'))
  const file = { file: 'SPY_1h.csv', coin: 'SPY', mark: false }
  const rules = ['close > open hold 3', 'close < open hold 3', 'rsi < 40 hold 5', 'rsi > 60 hold 5']
  const asks: [string, Record<string, unknown>][] = [
    [TEST_TOOL_NAME, { ...file, enter: 'close > open', hold: 3 }],
    [HISTORY_TOOL_NAME, { ...file, mode: 'after', when: 'close > open' }],
    [SWARM_TOOL_NAME, { ...file, rules }],
  ]
  for (const [tool, input] of asks) {
    for (const interval of ['45m', '4h']) {
      const said = await d.tool({ ...input, interval }, tool)
      expect([tool, interval, said]).toEqual([tool, interval, expect.stringMatching(new RegExp(`^Candle file SPY_1h\\.csv has 1h candles, not ${interval}\\.[^]*\\nNext: ask Claude "the same on 1h"$`))])
    }
    // Its own timeframe, given or not, runs.
    for (const interval of ['1h', undefined]) expect(await d.tool({ ...input, ...(interval ? { interval } : {}) }, tool)).not.toMatch(/^Candle file SPY_1h\.csv has/)
  }
})

// ---- LD-12: a TradingView link of another account ---------------------------------------------------------------------

/** Our server's feed for two members, each with its own count from 1: it honours `after` and `since`. */
const feeds = (boxes: Record<string, { id: string; at: number }[]>) => (url: string) => {
  const q = new URL(url).searchParams
  const box = Object.entries(boxes).find(([member]) => url.includes(`/tv/${member}`))?.[1] ?? []
  return ok(box.filter(a => parseInt(a.id, 16) > parseInt(q.get('after') ?? '0', 16) && a.at > Number(q.get('since') ?? 0)))
}
const OTHER = FEED.replace('0123', '9999')
const names = (r: { store: Map<string, unknown> }) => (r.store.get('tvAlerts') as { name: string }[]).map(a => a.name)

test('the link of another account: its alerts come in from its number 1 on, and are told', LONG, async ($, on) => {
  const old = [1, 2, 3, 4, 5].map(i => tvAlert(String(i), NOW - (10 - i) * H, `OLD${i}`, 95_000))
  const boxes: Record<string, ReturnType<typeof tvAlert>[]> = { '0123': old, '9999': [tvAlert('1', NOW - H, 'BEFORE', 96_000)] }
  const r = await started($, on, { feed: feeds(boxes) }, { tvFeed: FEED, tvAlerts: old })
  await r.beats(1)
  expect(await r.run('lab-tv', `link ${OTHER.replace('/recent', '')}`)).toMatch(/ 1 alert from the last 30 days came in\./)
  boxes['9999']?.push(tvAlert('2', r.clock.now() + 5_000, 'NEW', 96_100))
  await r.beats(1)
  await r.clock.advance(2_000)
  expect(names(r)).toEqual(['OLD1', 'OLD2', 'OLD3', 'OLD4', 'OLD5', 'BEFORE', 'NEW'])
  expect(r.heard.toasts.filter(t => t.startsWith('TradingView: ')).join('\n')).toMatch(/^TradingView: NEW · /)
  // Back to the link before, then off and on: nothing comes twice, and a clear stays cleared.
  await r.run('lab-tv', `link ${FEED.replace('/recent', '')}`)
  await r.beats(1)
  expect(names(r)).toHaveLength(7)
  await r.run('lab-tv', 'clear')
  await r.run('lab-tv', 'off')
  await r.run('lab-tv', `link ${OTHER.replace('/recent', '')}`)
  await r.beats(1)
  expect(names(r)).toEqual([])
})

test('another account\'s link set in another window, one of the release before too: this window reads it from its number 1 on', LONG, async ($, on) => {
  const old = [1, 2, 3, 4, 5].map(i => tvAlert(String(i), NOW - (10 - i) * H, `OLD${i}`, 95_000))
  const boxes: Record<string, ReturnType<typeof tvAlert>[]> = { '0123': old, '9999': [] }
  const r = await started($, on, { feed: feeds(boxes) }, { tvFeed: FEED, tvAlerts: old })
  await r.beats(1)
  // The release before keeps the link alone, with no word on whose numbers were read.
  r.store.set('tvFeed', OTHER)
  await r.beats(1)
  boxes['9999']?.push(tvAlert('1', r.clock.now() + 5_000, 'NEW', 96_100))
  await r.beats(1)
  await r.clock.advance(2_000)
  expect(names(r)).toEqual(['OLD1', 'OLD2', 'OLD3', 'OLD4', 'OLD5', 'NEW'])
})

test('a renewed link of the same account goes on where the old one was: nothing twice, nothing told again', LONG, async ($, on) => {
  const old = [1, 2, 3].map(i => tvAlert(String(i), NOW - (10 - i) * H, `OLD${i}`, 95_000))
  const box = [...old]
  const r = await started($, on, { feed: feeds({ '0123': box }) }, { tvFeed: FEED, tvAlerts: old })
  await r.beats(1)
  await r.run('lab-tv', `link ${FEED.replace('/recent', '').slice(0, -4)}ZZZZ`)
  box.push(tvAlert('4', r.clock.now() + 5_000, 'NEW', 96_100))
  await r.beats(1)
  await r.clock.advance(2_000)
  expect(names(r)).toEqual(['OLD1', 'OLD2', 'OLD3', 'NEW'])
  expect(r.heard.toasts.filter(t => t.startsWith('TradingView: '))).toHaveLength(1)
  // The next read goes on after the newest one.
  expect(r.w.fetches.filter(f => f.includes('/tv/')).at(-1)).toMatch(/\?after=4$/)
})

// ---- the rest of the desk in practice --------------------------------------------------------------------------------

test('practice: no later candle and no live price in the other answers, the words that ride with a question, or the files saved', { timeoutMs: 90_000 }, async ($, on) => {
  const rows = candlesFixture(400)
  // The ten candles after the point all close at 54,3xx; the live price is 97,123.
  rows.slice(-10).forEach((r, i) => {
    const p = (54_310 + i).toFixed(1)
    Object.assign(r, { o: p, h: p, l: p, c: p })
  })
  const LATER = /\b54,?3\d\d\b|\b97,?123\b/
  const context: string[] = []
  on('prompt.submit', (_, e) => (context.push(...(e.context ?? []).map(String)), { text: e.text }))
  const d = await brokerDesk($, on, { candles: () => rows })
  await d.cmd('lab-chart', 'BTC 1h')
  await d.cmd('lab-watch', 'BTC ETH')
  await d.cmd('lab-test', 'close > open hold 2')
  // Live they show, so the words below would have them if anything let them through.
  expect(await d.tool({ candles: 20 }, READ_TOOL_NAME)).toMatch(LATER)
  const from = d.w.statuses.length
  await d.cmd('lab-chart', 'practice 10')
  d.files.clear()
  const said: string[] = []
  const add = (what: string, text: string) => void said.push(`${what}: ${text}`)
  for (const [name, args] of [
    ['lab-chart', 'compare ETH'], ['lab-scan', 'rsi < 30'], ['lab-scan', 'now'], ['lab-like', ''], ['lab-after', 'close > open'], ['lab-swarm', 'close > open hold 2; close < open hold 2; rsi < 40 hold 3; rsi > 60 hold 3'],
    ['lab-test', 'close > open hold 3'], ['lab-trades', ''], ['lab-tv', ''], ['lab-fee', ''], ['lab-second-look', 'long BTC here'], ['lab-workshop', 'check'], ['lab-ind', 'what ema 500'], ['lab-ind', 'what rsi'], ['lab-chart', 'context on'], ['lab', ''],
  ] as const) add(`/${name} ${args}`, await d.cmd(name, args))
  for (const input of [{ view: 'now' }, { view: 'fit' }, { readout: 0 }, { trade: 'newest' }, { refresh: true }, { save: true }, { show_range: true }, { layers: [{ name: 'mine', values: rows.slice(-60).map(() => 1) }] }, { compare: 'ETH', save: true }])
    add(`chart ${JSON.stringify(input).slice(0, 60)}`, await d.tool(input))
  for (const input of [{ candles: 300 }, { scan: 'rsi < 30' }, { watchlist: true }, { trades: true }, { learn: 'ema 500' }, { export: 'pine' }, { export: 'python' }])
    add(`chart_read ${JSON.stringify(input)}`, await d.tool(input, READ_TOOL_NAME))
  add('second look', await d.tool({ idea: 'long BTC here' }, LOOK_TOOL_NAME))
  add('trades', await d.tool({}, TRADES_TOOL_NAME))
  await $.prompt.submit({ text: 'explain this chart', origin: { kind: 'composer' } } as never)
  context.forEach(x => add('with the question', x))
  d.w.statuses.slice(from).forEach(x => add('status line', x ?? ''))
  expect([...d.files.keys()].length).toBeGreaterThan(0)
  for (const [file, text] of d.files) if (!/tries|ledger/i.test(file)) add(`file ${file}`, text)
  expect((await d.tool({}, READ_TOOL_NAME))).toMatch(/Bar replay is on/)
  // A scan and the watchlist read live prices: they wait in words, typed and for Claude, and name no coin that matches now.
  const scans = said.filter(x => /^(\/lab-scan|chart_read \{"(scan|watchlist)")/.test(x))
  expect(scans).toHaveLength(4)
  expect(scans.filter(x => !/ waits? while Practice/.test(x) || /3,?456\.7|ETH/.test(x))).toEqual([])
  // Every answer is there and in words, so an empty one hides nothing.
  expect(said.filter(x => / no answer$/.test(x))).toEqual([])
  const leaks = said.filter(x => LATER.test(x)).map(x => `${x.slice(0, 60)} … ${x.slice(Math.max(0, x.search(LATER) - 80), x.search(LATER) + 30)}`)
  expect(leaks).toEqual([])
})

test('alerts read and then cleared in a window of the release before stay cleared, though the place kept here is behind them', LONG, async ($, on) => {
  const old = [1, 2, 3, 4, 5].map(i => tvAlert(String(i), NOW - (10 - i) * H, `OLD${i}`, 95_000))
  const whose = /\/tv\/([0-9a-f]{20})/.exec(FEED)?.[1]
  const r = await started($, on, { feed: feeds({ '0123': old }) }, { tvFeed: FEED, tvAlerts: [], tvSince: old[4]?.at, tvCursor: { of: whose, id: '3' } })
  await r.beats(2)
  expect(r.w.fetches.filter(f => f.includes('/tv/'))[0]).toMatch(/\?after=3$/)
  expect(names(r)).toEqual([])
  expect(r.heard.toasts.filter(t => t.startsWith('TradingView: '))).toEqual([])
})

test('a member of the release before whose link is another account\'s than the alerts kept: they come in after the update, the old ones without a word', LONG, async ($, on) => {
  const old = [1, 2, 3, 4, 5].map(i => tvAlert(String(i), NOW - (30 - i) * H, `OLD${i}`, 95_000))
  const boxes: Record<string, ReturnType<typeof tvAlert>[]> = { '0123': old, '9999': [tvAlert('1', NOW - H, 'BEFORE', 96_000)] }
  const r = await started($, on, { feed: feeds(boxes) }, { tvFeed: OTHER, tvAlerts: old })
  await r.beats(1)
  boxes['9999']?.push(tvAlert('2', r.clock.now() + 5_000, 'NEW', 96_100))
  await r.beats(1)
  await r.clock.advance(2_000)
  expect(names(r)).toEqual(['OLD1', 'OLD2', 'OLD3', 'OLD4', 'OLD5', 'BEFORE', 'NEW'])
  const told = r.heard.toasts.filter(t => t.startsWith('TradingView: '))
  expect(told).toHaveLength(1)
  expect(told[0]).toMatch(/NEW/)
})

test('the same update with the member\'s own alerts: nothing twice, nothing told again, and the reads go on after the newest one', LONG, async ($, on) => {
  const old = [1, 2, 3].map(i => tvAlert(String(i), NOW - (10 - i) * H, `OLD${i}`, 95_000))
  const box = [...old, tvAlert('4', NOW - H, 'WHILE_AWAY', 95_500)]
  const r = await started($, on, { feed: feeds({ '0123': box }) }, { tvFeed: FEED, tvAlerts: old })
  await r.beats(2)
  await r.clock.advance(2_000)
  expect(names(r)).toEqual(['OLD1', 'OLD2', 'OLD3', 'WHILE_AWAY'])
  expect(r.heard.toasts.filter(t => t.startsWith('TradingView: '))).toHaveLength(1)
  expect(r.w.fetches.filter(f => f.includes('/tv/')).at(-1)).toMatch(/\?after=4$/)
})
