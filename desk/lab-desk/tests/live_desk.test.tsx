import { expect, test } from 'claude-code/testing'

import type { On } from 'claude-code'

import { PANE, typed } from './fixtures'
import { colsOf, mountAt, paneHeight, pxOf } from './fixtures-d'
import { readState } from '../hooks/livefeed'
import { programNow } from '../hooks/opentypes'
import { ALLOWED_HOSTS, MIN, closeOf, closedRow, liveWorld, opened, rawState } from './fixtures-live'

/** The host's own store of $.state, as the desk writes it, for the readers of hooks/opentypes.ts; a test has none of its own. */
function shared(on: On): Parameters<typeof programNow>[0] {
  const host = new Map<string, unknown>()
  on('state.set', { plugin: 'lab-desk' }, (_, e, next) => {
    const x = e as unknown as { key: string; value: unknown }
    host.set(x.key, x.value)
    return next(e)
  })
  return { state: { get: async (ref: { plugin: string; key: string }) => ({ value: ref.plugin === 'lab-desk' ? host.get(ref.key) : undefined, version: 1 }) } } as unknown as Parameters<typeof programNow>[0]
}
/** What these tests ask of a mounted pane. */
type Pane = { find: (q: { type: 'Svg' }) => Promise<{ props: unknown } | undefined>; findAll: (q: { type: 'Text' }) => Promise<{ text?: unknown }[]> }
/** Room for a busy PC: a pane drawn a few times takes seconds then. */
const LONG = { timeoutMs: 60_000 }
const minute = (now: number, back = 0) => Math.floor(now / MIN) * MIN - back * MIN
const lineOf = async (ui: Pane) => (await ui.findAll({ type: 'Text' })).map(x => String(x.text ?? '')).find(t => /^(Practice account, play money|Binance test, play money|Play)( ·|:)/.test(t))
const svgOf = async (ui: Pane) => String(((await ui.find({ type: 'Svg' }))?.props as { source?: unknown } | undefined)?.source ?? '')
const NOTHING_LIVE = /\bplay\b|Practice account|Binance test/i

test('with no state file there is no 2 s check and nothing drawn: one look with the first command, one with each refresh of the chart', LONG, async ($, on) => {
  const { w, clock, file, toasts, beat } = liveWorld(on)
  await $.command.run(typed('lab-chart', 'ETH 1m'))
  await clock.advance(60_000)
  expect(beat.asked()).toBe(0)
  expect(file.reads).toBe(0)
  expect(file.stats).toBe(6)
  expect(w.requests.filter(r => r.includes('candleSnapshot')).length).toBe(5)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await lineOf(ui)).toBeUndefined()
  expect(await svgOf(ui)).not.toMatch(NOTHING_LIVE)
  await ui.unmount()
  expect(toasts).toEqual([])
})

test('a program that runs is found with the chart; what it did before is drawn and never said', LONG, async ($, on) => {
  const { clock, toasts, put, beat, file } = liveWorld(on)
  const now = clock.now()
  const a = opened(1, minute(now, 20))
  put(rawState(now, { trades: [closedRow(a.row, minute(now, 12))] }))
  await $.command.run(typed('lab-chart', 'ETH 1m'))
  await clock.advance(0)
  expect(beat.asked()).toBe(1)
  expect(file.reads).toBe(1)
  expect(toasts).toEqual([])
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await lineOf(ui)).toMatch(/^Practice account, play money · rsi < 35 .* · watching, no open trade · last close 14:06 UTC: not met/)
  const svg = await svgOf(ui)
  expect(svg).toContain('Play trades · 1 of 1 in view')
  expect(svg).not.toContain('Play stop')
  await ui.unmount()
  const term = await $.ui.mount({ ...PANE, surface: 'terminal' })
  // One row there: the account in one word, the same as on the chart's tags.
  expect(await lineOf(term)).toBe('Play · watching · last close 14:06 UTC: not met')
  expect((await lineOf(term))?.length).toBeLessThanOrEqual(100)
  await term.unmount()
})

test('a trade opened at a close: one toast, its lines on a candle the chart holds, then one toast when it closes', LONG, async ($, on) => {
  const { clock, toasts, put, run, candleReads } = liveWorld(on)
  put(rawState(clock.now()))
  await $.command.run(typed('lab-chart', 'ETH 1m'))
  // To just before the next close; the usual refresh of a 1m chart is 15 s.
  await run(39_000, rawState(clock.now()))
  const reads = candleReads()
  const T = minute(clock.now()) + MIN
  await run(2_000, rawState(clock.now()))
  const open = opened(1, T - MIN)
  const held = { last_close: { t: T - MIN, judged_at: T + 260, hit: true, numbers: '28.40 vs 35' }, status: 'in_trade', position: open.position, trades: [open.row] }
  await run(2_000, rawState(clock.now(), held))
  expect(toasts).toEqual([`Practice account, play money: ETH long opened at ${closeOf(T - MIN).toLocaleString('en-US', { minimumFractionDigits: 2 })}, stop ${(open.position.stop as number).toLocaleString('en-US', { minimumFractionDigits: 2 })} resting`])
  // Read again for the close, within 4 s of it.
  expect(candleReads()).toBeGreaterThan(reads)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const line = (await lineOf(ui)) ?? ''
  expect(line).toContain('Practice account, play money')
  expect(line).toMatch(/long from [\d,.]+, [+−]?[\d.]+% now · stop [\d,.]+, take profit [\d,.]+ resting$/)
  let svg = await svgOf(ui)
  expect(svg).toContain('>Play stop ')
  expect(svg).toContain('Play take profit ')
  expect(svg).toContain('>Play entry ')
  expect(svg).not.toContain('Your stop')
  // The same state again and again says nothing more.
  await run(20_000, rawState(clock.now(), held))
  expect(toasts.length).toBe(1)
  const done = closedRow(open.row, minute(clock.now()), 'take')
  await run(20_000, rawState(clock.now(), { trades: [{ ...done, at2: clock.now() }] }))
  expect(toasts.length).toBe(2)
  expect(toasts[1]).toMatch(/^Practice account, play money: ETH long closed at the take profit, [\d,.]+: [+−]\$[\d.]+ after fees \([+−][\d.]+%\)$/)
  svg = await svgOf(ui)
  expect(svg).not.toContain('Play stop')
  expect(svg).toContain('Play trades · 1 of 1 in view')
  await ui.unmount()
})

/** candleSnapshot rows of a longer candle over the same market, the last one the candle `now` is in. */
const longer = (now: number, step: number, iv: string, shift = 0, count = 60): Record<string, unknown>[] => {
  const last = Math.floor((now - shift) / step) * step + shift
  return Array.from({ length: count }, (_, i) => {
    const t = last - (count - 1 - i) * step
    return { t, T: t + step - 1, s: 'ETH', i: iv, o: String(closeOf(t)), c: String(closeOf(Math.min(now, t + step - MIN))), h: '1487', l: '1473', v: '900.0', n: 400 }
  })
}

test('the chart on an hour while the program trades each minute: a new trade in a new candle has its arrow within seconds, not at the chart’s next turn', LONG, async ($, on) => {
  const at = Date.UTC(2026, 11, 22, 14, 58, 20)
  let now = () => at
  const { clock, put, run, candleReads } = liveWorld(on, { at, world: { candles: () => longer(now(), 60 * MIN, '1h') } })
  now = () => clock.now()
  put(rawState(clock.now()))
  await $.command.run(typed('lab-chart', 'ETH 1h'))
  // To a second past the hour; this chart's own turns are 30 s apart, ten before the hour and twenty after it.
  await run(100_000, rawState(clock.now()))
  const T = Date.UTC(2026, 11, 22, 15, 0, 0)
  expect(clock.now()).toBe(T)
  await run(1_000, rawState(clock.now()))
  const reads = candleReads()
  const open = opened(1, T - MIN)
  await run(4_000, rawState(clock.now(), { last_close: { t: T - MIN, judged_at: T + 260, hit: true, numbers: '28.40 vs 35' }, status: 'in_trade', position: open.position, trades: [open.row] }))
  expect(candleReads()).toBe(reads + 1)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await svgOf(ui)).toMatch(/>Play · long from [\d,.]+</)
  await ui.unmount()
})

test('a week’s chart beside a program that judges each minute keeps its own pace', LONG, async ($, on) => {
  const at = Date.UTC(2026, 11, 22, 14, 58, 20)
  const week = 7 * 1_440 * MIN
  let now = () => at
  // A week of candles starts on a Monday, not at the epoch's Thursday.
  const { clock, put, run, candleReads } = liveWorld(on, { at, world: { candles: () => longer(now(), week, '1w', 4 * 1_440 * MIN) } })
  now = () => clock.now()
  const judged = () => ({ last_close: { t: minute(clock.now(), 1), judged_at: clock.now(), hit: false, numbers: '44.10 vs 35' } })
  put(rawState(clock.now()))
  await $.command.run(typed('lab-chart', 'ETH 1w'))
  await clock.advance(0)
  const reads = candleReads()
  for (let k = 0; k < 6; k++) await run(30_000, rawState(clock.now(), judged()))
  expect(candleReads() - reads).toBe(3)
})

test('the toast waits for the stop to rest, and says when it does not', LONG, async ($, on) => {
  const { clock, toasts, put, run } = liveWorld(on)
  put(rawState(clock.now()))
  await $.command.run(typed('lab-chart', 'ETH 1m'))
  await clock.advance(0)
  const early = opened(1, minute(clock.now(), 1), 'long', false)
  const at = clock.now() + 500
  await run(2_000, rawState(clock.now(), { position: { ...early.position, at }, trades: [{ ...early.row, at }] }))
  expect(toasts).toEqual([])
  await run(2_000, rawState(clock.now(), { position: { ...early.position, at, stop_resting: true }, trades: [{ ...early.row, at }] }))
  expect(toasts.length).toBe(1)
  expect(toasts[0]).toMatch(/ resting$/)
  const at2 = clock.now() + 500
  const other = { position: { ...early.position, at: at2 }, trades: [closedRow({ ...early.row, at }, minute(clock.now())), { ...early.row, n: 2, at: at2 }] }
  await run(8_000, rawState(clock.now(), other))
  expect(toasts.filter(t => t.includes('opened')).length).toBe(2)
  expect(toasts.at(-1)).toMatch(/ not resting yet$/)
})

test('the test exchange is named with its play money, at its own prices: arrows on the candles, the price in words', LONG, async ($, on) => {
  const { clock, toasts, put, run } = liveWorld(on)
  const base = { venue: 'testnet', exchange: 'Binance test exchange', on_chart: false }
  put(rawState(clock.now(), base))
  await $.command.run(typed('lab-chart', 'ETH 1m'))
  await clock.advance(0)
  const open = opened(1, minute(clock.now(), 1))
  const at = clock.now()
  const far = { ...open.position, entry: 1390.55, stop: 1383.6, take: 1404.46, at }
  await run(2_000, rawState(clock.now(), { ...base, position: far, trades: [{ ...open.row, px: 1390.55, at }] }))
  expect(toasts).toEqual(['Binance test, play money: ETH long opened at 1,390.55, stop 1,383.60 resting'])
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await lineOf(ui)).toMatch(/^Binance test, play money · .*long from 1,390\.55 · stop 1,383\.60, take profit 1,404\.46 resting$/)
  const svg = await svgOf(ui)
  expect(svg).toContain('Play trades on Binance test · candles: Hyperliquid, prices in the labels')
  expect(svg).toContain('>Play · long from 1,390.55<')
  expect(svg).not.toMatch(/Test stop|Play stop|Your stop|1,383|ntry /)
  await run(2_000, rawState(clock.now(), { ...base, on_chart: true, position: { ...open.position, at }, trades: [{ ...open.row, at }] }))
  expect(await svgOf(ui)).toContain('>Play stop ')
  await ui.unmount()
})

test('no beat for 15 s: the program is not running, its open lines go, the check ends; back again, it is found again', LONG, async ($, on) => {
  const { clock, put, run, beat, toasts } = liveWorld(on)
  const a = opened(1, minute(clock.now(), 20))
  const b = opened(2, minute(clock.now(), 1))
  const held = { trades: [closedRow(a.row, minute(clock.now(), 12)), b.row], position: b.position, status: 'in_trade' }
  put(rawState(clock.now(), held))
  await $.command.run(typed('lab-chart', 'ETH 1m'))
  await clock.advance(0)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await svgOf(ui)).toContain('Play stop')
  await clock.advance(18_000)
  expect(await lineOf(ui)).toMatch(/^Practice account, play money: the program is not running\. It was long from [\d,.]+\. \/lab-trades live lists its trades\.$/)
  const svg = await svgOf(ui)
  expect(svg).not.toContain('Play stop')
  expect(svg).toContain('Play trades')
  const asked = beat.asked()
  await clock.advance(60_000)
  expect(beat.asked()).toBe(asked)
  await run(16_000, rawState(clock.now(), held))
  expect(beat.asked()).toBeGreaterThan(asked)
  expect(await lineOf(ui)).toMatch(/^Practice account, play money · /)
  expect(toasts).toEqual([])
  await ui.unmount()
})

test('a program that stops says its last close once and the check ends', LONG, async ($, on) => {
  const { clock, put, run, beat, toasts } = liveWorld(on)
  const a = opened(1, minute(clock.now(), 3))
  put(rawState(clock.now(), { trades: [a.row], position: a.position }))
  await $.command.run(typed('lab-chart', 'ETH 1m'))
  await clock.advance(0)
  const done = { ...closedRow(a.row, minute(clock.now()), 'hand'), at2: clock.now() }
  await run(2_000, rawState(clock.now(), { status: 'stopped', trades: [done] }))
  expect(toasts.length).toBe(1)
  expect(toasts[0]).toContain('closed by hand')
  const asked = beat.asked()
  await clock.advance(30_000)
  expect(beat.asked()).toBe(asked)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await lineOf(ui)).toBe('Practice account, play money: the program is stopped. /lab-trades live lists its trades.')
  await ui.unmount()
})

test('an old file draws nothing by itself; asked for, its trades are listed and drawn', LONG, async ($, on) => {
  const { clock, put, beat } = liveWorld(on)
  const a = opened(1, minute(clock.now(), 20))
  put({ ...rawState(clock.now() - 600_000, { status: 'stopped', trades: [closedRow(a.row, minute(clock.now(), 12))] }) })
  await $.command.run(typed('lab-chart', 'ETH 1m'))
  await clock.advance(30_000)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await lineOf(ui)).toBeUndefined()
  expect(await svgOf(ui)).not.toMatch(NOTHING_LIVE)
  const said = (await $.command.run(typed('lab-trades', 'live'))).text ?? ''
  expect(said).toMatch(/^Practice account, play money: the program is stopped/)
  expect(said).toContain('1. long in ')
  expect(await svgOf(ui)).toContain('Play trades')
  expect(beat.asked()).toBe(0)
  await ui.unmount()
})

test('the file is read under the project folder, wherever a cd in the session’s shell went', LONG, async ($, on) => {
  const { clock, put, run, file } = liveWorld(on)
  const folder = { root: 'D:\\work place\\', cwd: 'D:\\work place' }
  on('session.root', () => ({ value: folder.root }))
  on('session.cwd', () => ({ value: folder.cwd }))
  const b = opened(1, minute(clock.now(), 5))
  const held = { trades: [b.row], position: b.position, status: 'in_trade' }
  put(rawState(clock.now(), held))
  await $.command.run(typed('lab-chart', 'ETH 1m'))
  await clock.advance(0)
  folder.cwd = 'D:\\work place\\docs\\pages'
  await run(20_000, rawState(clock.now(), held))
  expect((await $.command.run(typed('lab-trades', 'live'))).text).toMatch(/^Practice account, play money: the program is running, in a trade/)
  expect(file.reads).toBeGreaterThan(5)
  expect([...file.paths].map(p => p.replaceAll('\\', '/'))).toEqual(['D:/work place/lab-charts/live/state.json'])
})

test('when the engine cannot say the project folder, the file is read in the working folder', LONG, async ($, on) => {
  const { clock, put, file } = liveWorld(on)
  const answers = [{ deny: 'not here' }, { value: '' }]
  on('session.root', () => answers[file.stats % 2] as never)
  const b = opened(1, minute(clock.now(), 5))
  put(rawState(clock.now(), { trades: [b.row], position: b.position, status: 'in_trade' }))
  for (let i = 0; i < 2; i++) expect((await $.command.run(typed('lab-trades', 'live'))).text).toMatch(/^Practice account, play money: the program is running, in a trade/)
  expect(file.stats).toBeGreaterThan(1)
  expect(file.paths.size).toBe(1)
})

test('half a file or a read that fails keeps what was drawn; a file that never was a state says so when asked', LONG, async ($, on) => {
  const { clock, put, run, file, toasts } = liveWorld(on)
  const a = opened(1, minute(clock.now(), 2))
  const held = { trades: [a.row], position: a.position }
  put(JSON.stringify(rawState(clock.now(), held)).slice(0, 300))
  await $.command.run(typed('lab-chart', 'ETH 1m'))
  await clock.advance(0)
  expect((await $.command.run(typed('lab-trades', 'live'))).text).toMatch(/^lab-charts\/live\/state\.json could not be read\. It is the file your program writes; /)
  await run(16_000, rawState(clock.now(), held))
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const before = await lineOf(ui)
  expect(before).toMatch(/^Practice account, play money · /)
  put('{"v":1,"progr')
  await clock.advance(2_000)
  file.isReadDown = true
  put(rawState(clock.now(), held))
  await clock.advance(2_000)
  file.isReadDown = false
  put(null)
  await clock.advance(2_000)
  expect(await lineOf(ui)).toBe(before)
  expect(await svgOf(ui)).toContain('Play stop')
  // It was open before the desk could first read the file: drawn, never said, as with any first look. The next one is.
  expect(toasts).toEqual([])
  const next = opened(2, minute(clock.now(), 1))
  const at = clock.now()
  await run(4_000, rawState(clock.now(), { trades: [closedRow(a.row, minute(clock.now(), 1)), { ...next.row, at }], position: { ...next.position, at } }))
  expect(toasts.filter(t => t.includes('opened')).length).toBe(1)
  await ui.unmount()
})

test('without the pane the check goes on slowly, however it closed, and every 2 s again with the chart', LONG, async ($, on) => {
  const { w, clock, run, put, beat, file } = liveWorld(on)
  put(rawState(clock.now()))
  await $.command.run(typed('lab-chart', 'ETH 1m'))
  await run(6_000, rawState(clock.now()))
  expect(beat.asked()).toBeGreaterThan(2)
  await $.command.run(typed('lab-chart', 'close'))
  // The bell and the list still read what the program says (1.5.7): one look every 30 s, after the one that found the pane gone.
  let [asked, stats] = [beat.asked(), file.stats]
  await run(60_000, rawState(clock.now()))
  expect(beat.asked()).toBe(asked)
  expect(file.stats - stats).toBeLessThanOrEqual(3)
  expect(file.stats).toBeGreaterThan(stats)
  await $.command.run(typed('lab-chart', 'ETH 1m'))
  await run(6_000, rawState(clock.now()))
  expect(beat.asked()).toBeGreaterThan(asked)
  // Gone from the pane list without a close event: the next check ends itself.
  w.isOpen = false
  await run(2_000, rawState(clock.now()))
  ;[asked, stats] = [beat.asked(), file.stats]
  await run(30_000, rawState(clock.now()))
  expect(beat.asked()).toBe(asked)
  expect(file.stats - stats).toBe(1)
})

test('a check the engine ended is started again by the chart’s own refresh', LONG, async ($, on) => {
  const { clock, run, put, beat, toasts } = liveWorld(on, { beats: 2 })
  put(rawState(clock.now()))
  await $.command.run(typed('lab-chart', 'ETH 1m'))
  await run(8_000, rawState(clock.now()))
  expect(beat.refused()).toBe(1)
  beat.allow(1_000)
  const a = opened(1, minute(clock.now(), 1))
  const at = clock.now()
  await run(16_000, rawState(clock.now(), { trades: [{ ...a.row, at }], position: { ...a.position, at } }))
  expect(toasts.length).toBe(1)
  const asked = beat.asked()
  await run(6_000, rawState(clock.now()))
  expect(beat.asked()).toBeGreaterThan(asked)
})

test('a check the engine ended is started again by the member’s next word, long before a slow chart’s own refresh', LONG, async ($, on) => {
  const { clock, put, toasts, beat, w } = liveWorld(on, { beats: 2 })
  put(rawState(clock.now()))
  // A 4h chart is read every 60 s, so its refresh alone would leave the program unread for that long.
  await $.command.run(typed('lab-chart', 'BTC 4h'))
  await clock.advance(6_000)
  expect(beat.refused()).toBe(1)
  await clock.advance(4_000)
  const reads = w.requests.length
  beat.allow(1_000)
  await $.command.run(typed('lab', 'help'))
  expect(w.requests.length).toBe(reads)
  const a = opened(1, minute(clock.now()) - MIN)
  put(rawState(clock.now(), { status: 'in_trade', position: { ...a.position, at: clock.now() }, trades: [{ ...a.row, at: clock.now() }] }))
  await clock.advance(2_000)
  expect(toasts.length).toBe(1)
  expect(toasts[0]).toMatch(/^Practice account, play money: ETH long opened at /)
})

test('near the desk’s own limit of reads a new trade is said, and its candle waits for the chart’s next turn', LONG, async ($, on) => {
  const { clock, put, toasts, candleReads } = liveWorld(on)
  put(rawState(clock.now()))
  // A minute with many charts opened by the member: each is read, none held back.
  for (let i = 0; i < 30; i++) await $.command.run(typed('lab-chart', i % 2 === 0 ? 'BTC 1m' : 'ETH 1m'))
  await clock.advance(2_000)
  const reads = candleReads()
  const a = opened(1, minute(clock.now()) - MIN)
  put(rawState(clock.now(), { status: 'in_trade', position: { ...a.position, at: clock.now() }, trades: [{ ...a.row, at: clock.now() }] }))
  await clock.advance(2_000)
  expect(toasts.length).toBe(1)
  expect(toasts[0]).toMatch(/^Practice account, play money: ETH long opened at /)
  expect(candleReads()).toBe(reads)
})

test('the program’s line takes its room from the chart, so the pane’s last line stays whole', LONG, async ($, on) => {
  const { clock, put } = liveWorld(on)
  const b = opened(1, minute(clock.now(), 5))
  const heights = async () => {
    const free: Record<string, unknown> = {}
    for (const px of [400, 632, 790, 1100]) {
      const pane = await mountAt($, 'desktop', colsOf(px), 50)
      free[px] = 50 * 21 - paneHeight((await pane.drawn()) as Parameters<typeof paneHeight>[0], pxOf(colsOf(px)))
      await pane.unmount()
    }
    const term = await mountAt($, 'terminal', 120, 40)
    const rows = Number((await term.findAll({ type: 'Raster' }))[0]?.props.rows ?? 0)
    await term.unmount()
    return { free, rows }
  }
  await $.command.run(typed('lab-chart', 'ETH 1m'))
  const without = await heights()
  expect(without.rows).toBeGreaterThan(8)
  put(rawState(clock.now(), { trades: [b.row], position: b.position, status: 'in_trade' }))
  await clock.advance(16_000)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await lineOf(ui)).toMatch(/^Practice account/)
  await ui.unmount()
  const withLine = await heights()
  expect(withLine.rows).toBe(without.rows - 1)
  for (const px of [400, 632, 790, 1100]) expect([px, Number(withLine.free[px]) >= 40]).toEqual([px, true])
})

test('in practice nothing live is drawn or said with a price; a trade then is one plain line', LONG, async ($, on) => {
  const { clock, put, run, toasts } = liveWorld(on)
  const a = opened(1, minute(clock.now(), 30))
  put(rawState(clock.now(), { trades: [closedRow(a.row, minute(clock.now(), 25))] }))
  await $.command.run(typed('lab-chart', 'ETH 1m'))
  await clock.advance(0)
  await $.command.run(typed('lab-chart', 'practice'))
  const b = opened(2, minute(clock.now(), 1))
  const at = clock.now()
  await run(4_000, rawState(clock.now(), { trades: [closedRow(a.row, minute(clock.now(), 25)), { ...b.row, at }], position: { ...b.position, at } }))
  expect(toasts).toContain('Practice account, play money: a trade opened while you practise; /lab-trades live shows it when you are done.')
  expect(toasts.join('\n')).not.toMatch(/opened at/)
  for (const surface of ['desktop', 'terminal'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect(await lineOf(ui)).toBeUndefined()
    if (surface === 'desktop') expect(await svgOf(ui)).not.toMatch(NOTHING_LIVE)
    await ui.unmount()
  }
  expect((await $.command.run(typed('lab-trades', 'live'))).text).toBe('Practice (Replay) is on, so the play trades stay off the chart until it ends.\nNext: /lab-chart practice off')
  expect(String((await $.tool.run({ tool: 'mcp__lab-desk__chart_read' } as never)).result)).not.toContain('Their own program')
})

test('on another chart one short line; /lab-trades live and chart_trades open its own chart and say it all', LONG, async ($, on) => {
  const { clock, put, w } = liveWorld(on)
  const a = opened(1, minute(clock.now(), 20))
  const b = opened(2, minute(clock.now(), 5))
  put(rawState(clock.now(), { trades: [closedRow(a.row, minute(clock.now(), 12)), b.row], position: b.position, status: 'in_trade' }))
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  await clock.advance(0)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await lineOf(ui)).toMatch(/^Practice account, play money: ETH long from [\d,.]+ is open on the ETH 1m chart\. \/lab-trades live opens it\.$/)
  expect(await svgOf(ui)).not.toMatch(NOTHING_LIVE)
  const read = String((await $.tool.run({ tool: 'mcp__lab-desk__chart_read' } as never)).result)
  expect(read.split('\n').filter(l => l.startsWith('Their own program trades a rule live on ETH 1m (Practice account, play money): long open from ')).length).toBe(1)
  const said = (await $.command.run(typed('lab-trades', 'live'))).text ?? ''
  expect(said).toMatch(/^Practice account, play money: the program is running, in a trade/)
  expect(said).toMatch(/^Open now: ETH long 0\.0337 from /m)
  expect(said).toMatch(/^2\. long in .* still open · close to order 412 ms, answer after 95 ms$/m)
  expect(said).toMatch(/^1\. long in .* · fees \$0\.0\d · net /m)
  expect(said).toContain('The chart shows ETH 1m. The desk only reads the program\'s file.')
  expect(said.match(/^Next: .+$/gm)).toEqual(['Next: ask Claude "Explain my last play trade on the chart"'])
  expect(await svgOf(ui)).toContain('Play stop')
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const tool = String((await $.tool.run({ tool: 'mcp__lab-desk__chart_trades', live: 'show' } as never)).result)
  expect(tool).toMatch(/^Practice account, play money: the program is running, in a trade/)
  expect(w.requests.some(r => r.includes('candleSnapshot') && r.includes('"ETH"') && r.includes('"1m"'))).toBe(true)
  await ui.unmount()
})

test('a saved chart has the closed live trades as the pane shows them, but never the lines of the open one, as with the member’s own; none in practice or on another chart', LONG, async ($, on) => {
  const { clock, put, file } = liveWorld(on)
  const a = opened(1, minute(clock.now(), 20))
  const b = opened(2, minute(clock.now(), 5))
  put(rawState(clock.now(), { trades: [closedRow(a.row, minute(clock.now(), 12)), b.row], position: b.position, status: 'in_trade' }))
  await $.command.run(typed('lab-chart', 'ETH 1m'))
  await clock.advance(0)
  const save = async () => {
    file.texts.clear()
    expect((await $.command.run(typed('lab-chart', 'save'))).text).toMatch(/^Saved lab-charts\//)
    return [...file.texts].filter(([p]) => p.endsWith('.svg')).map(([, text]) => text)
  }
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await svgOf(ui)).toContain('>Play stop ')
  await ui.unmount()
  const both = await save()
  expect(both.length).toBe(2)
  for (const svg of both) {
    expect(svg).toContain('Play trades · 1 of 1 in view')
    // A picture may be posted: what is open, where its stop rests and its way out stay on the pane.
    expect(svg).not.toMatch(/Play (stop|take profit|entry)/)
    // Nor its arrow, whose words are its side and entry ("Play · long from 2,134.50").
    expect(svg).not.toMatch(/(long|short) from/)
    expect(svg).not.toMatch(/Your (stop|take profit|long)/)
  }
  await $.command.run(typed('lab-chart', 'practice'))
  for (const svg of await save()) expect(svg).not.toMatch(NOTHING_LIVE)
  await $.command.run(typed('lab-chart', 'practice off'))
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  for (const svg of await save()) expect(svg).not.toMatch(NOTHING_LIVE)
})

test('no file: /lab-trades live says so with the way on; the wallet words are untouched', LONG, async ($, on) => {
  liveWorld(on)
  const said = (await $.command.run(typed('lab-trades', 'live'))).text ?? ''
  expect(said).toContain('there is no lab-charts/live/state.json')
  expect(said.split('\n').at(-1)).toBe('Next: /lab-trades')
  expect((await $.command.run(typed('lab-trades', ''))).text).toContain('Your trades on the chart: /lab-trades 0x…')
})

test('without a chart: a program that runs is taken up at the session\'s start and followed every 30 s, nothing is said; the chart opened later says only what comes then', LONG, async ($, on) => {
  const { clock, run, put, beat, toasts, w } = liveWorld(on)
  const reader = shared(on)
  put(rawState(clock.now()))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  expect(await programNow(reader)).toMatchObject({ isRunning: true, state: { status: 'watching' } })
  const a = opened(1, minute(clock.now()))
  const at = clock.now()
  const held = { status: 'in_trade', trades: [{ ...a.row, at }], position: { ...a.position, at } }
  await run(32_000, rawState(clock.now(), held))
  expect(await programNow(reader)).toMatchObject({ isRunning: true, state: { status: 'in_trade' } })
  expect([beat.asked(), toasts.length, w.requests.length]).toEqual([0, 0, 0])
  await $.command.run(typed('lab-chart', 'ETH 1m'))
  await run(6_000, rawState(clock.now(), held))
  expect(toasts).toEqual([])
  expect(beat.asked()).toBeGreaterThan(0)
  // Its last word 15 s old: the shared state says it does not run.
  await clock.advance(62_000)
  expect(await programNow(reader)).toMatchObject({ isRunning: false })
})

test('a file with an open trade is taken up although the program does not run: "not running" shows in a new session', LONG, async ($, on) => {
  const { clock, put, run, beat } = liveWorld(on)
  const b = opened(2, minute(clock.now(), 60))
  const held = { status: 'in_trade', trades: [b.row], position: b.position }
  put(rawState(clock.now() - 3_600_000, held))
  await $.command.run(typed('lab-chart', 'ETH 1m'))
  await clock.advance(1_000)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await lineOf(ui)).toMatch(/^Practice account, play money: the program is not running\. It was long from /)
  expect(beat.asked()).toBe(0)
  // Started again, it is found with the next refresh.
  await run(18_000, rawState(clock.now(), held))
  expect(await lineOf(ui)).toMatch(/^Practice account, play money · /)
  expect(beat.asked()).toBeGreaterThan(0)
  await ui.unmount()
})

test('the other modules read the very state the desk last read: one value, written in one file and read in another', LONG, async ($, on) => {
  const { clock, put, run } = liveWorld(on)
  const reader = shared(on)
  expect(await programNow(reader)).toBeNull()
  const a = opened(1, minute(clock.now(), 2))
  const held = { status: 'in_trade', position: a.position, trades: [a.row] } as const
  put(rawState(clock.now(), held))
  await $.command.run(typed('lab-chart', 'ETH 1m'))
  await run(4_000, rawState(clock.now(), held))
  expect(await programNow(reader)).toMatchObject({ isRunning: true, state: { venue: 'practice', status: 'in_trade', rule: { coin: 'ETH', interval: '1m' } } })
  // It stops beating: the same value says so.
  await clock.advance(40_000)
  expect(await programNow(reader)).toMatchObject({ isRunning: false })
})

test('a file that is there but whose look is refused is "could not be read", never "no program here"', LONG, async ($, on) => {
  const { clock, put, file } = liveWorld(on)
  const a = opened(1, minute(clock.now(), 2))
  put(rawState(clock.now(), { trades: [a.row], position: a.position }))
  file.refused = 99
  const said = (await $.command.run(typed('lab-trades', 'live'))).text ?? ''
  expect(said).not.toMatch(/No live program|there is no /)
  expect(said).toMatch(/could not be read/)
  expect(said.split('\n').at(-1)).toBe('Next: /lab-trades live')
  // One look refused in the moment the program swaps its file: the look is made again and the program is shown.
  file.refused = 1
  expect((await $.command.run(typed('lab-trades', 'live'))).text).toMatch(/^Practice account.*: the program is running, in a trade/)
  // Refused later on: what was read last stays, with its time; nothing says it is gone.
  file.refused = 99
  expect((await $.command.run(typed('lab-trades', 'live'))).text).toMatch(/^Practice account.*: the program is running, in a trade/)
  // The file is gone for real: that is said.
  file.refused = 0
  put(null)
  expect((await $.command.run(typed('lab-trades', 'live'))).text).toMatch(/^No live program here yet: there is no /)
})

test('a program whose file could not be looked at when the chart opened: what it did before is not said as new', LONG, async ($, on) => {
  const { clock, put, run, file, toasts } = liveWorld(on)
  const now = clock.now()
  const a = opened(1, minute(now, 1))
  const held = { status: 'in_trade', position: { ...a.position, at: now }, trades: [{ ...a.row, at: now }] } as const
  put(rawState(now, held))
  file.refused = 2
  await $.command.run(typed('lab-chart', 'ETH 1m'))
  // The first two looks are refused, a later one is good: with the desk's next read of the chart.
  await run(34_000, rawState(now, held))
  expect(file.reads).toBeGreaterThan(0)
  expect(toasts).toEqual([])
})

test('after a reload one refused look does not say the program is gone', LONG, async ($, on) => {
  const { clock, put, file } = liveWorld(on)
  const a = opened(1, minute(clock.now(), 2))
  const raw = rawState(clock.now(), { status: 'in_trade', trades: [a.row], position: a.position })
  // The pane's value outlives a reload of the desk; what the desk itself had read does not.
  let kept: unknown = { shape: 'live-1', value: { state: readState(JSON.stringify(raw)), isRunning: true } }
  const said: unknown[] = []
  let version = 1
  on('state.get', { plugin: 'lab-desk', key: 'liveFeed' }, () => ({ value: { value: kept, version } }) as never)
  on('state.set', { plugin: 'lab-desk', key: 'liveFeed' }, (_, e) => {
    kept = (e as unknown as { value: unknown }).value
    said.push((kept as { value: { isRunning: boolean } | null }).value?.isRunning)
    return { value: { isSet: true, version: ++version } } as never
  })
  put(raw)
  file.refused = 1
  await $.command.run(typed('lab-chart', 'ETH 1m'))
  await clock.advance(1_000)
  expect(said).not.toContain(false)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await lineOf(ui)).toMatch(/^Practice account, play money · /)
  await ui.unmount()
  // Gone for real, it is said.
  put(null)
  await clock.advance(40_000)
  expect(said.at(-1)).toBe(false)
})

test('the member’s own open position keeps its look; the program’s levels stand beside it in their own words', LONG, async ($, on) => {
  const wallet = `0x${'ab'.repeat(20)}`
  const { clock, put } = liveWorld(on, {
    world: { position: () => ({ assetPositions: [{ position: { coin: 'ETH', szi: '0.5', entryPx: '1479.0', liquidationPx: '1200.0', unrealizedPnl: '1.0' } }], time: 0 }), orders: () => [] },
  })
  const b = opened(1, minute(clock.now(), 5))
  put(rawState(clock.now(), { trades: [b.row], position: b.position }))
  await $.command.run(typed('lab-trades', wallet))
  await $.command.run(typed('lab-chart', 'ETH 1m'))
  await clock.advance(15_000)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const svg = await svgOf(ui)
  expect(svg).toContain('>Entry 1,479')
  expect(svg).toContain('>Play stop<')
  expect(svg).toContain('>Play long entry<')
  await ui.unmount()
})

test('the live trades ask no new address, start no process and write no file', LONG, async ($, on) => {
  const { w, clock, put, run, file } = liveWorld(on)
  const ran: string[] = []
  on('process.run', () => (ran.push('run'), { deny: 'no' }))
  on('process.spawn', async function* (_, e, next) {
    ran.push('spawn')
    return yield* next(e)
  })
  const b = opened(1, minute(clock.now(), 5))
  const held = { trades: [b.row], position: b.position, status: 'in_trade' }
  put(rawState(clock.now(), held))
  await $.command.run(typed('lab-chart', 'ETH 1m'))
  await run(70_000, rawState(clock.now(), held))
  await $.command.run(typed('lab-trades', 'live'))
  await $.tool.run({ tool: 'mcp__lab-desk__chart_trades', live: 'show' } as never)
  await $.tool.run({ tool: 'mcp__lab-desk__chart_read' } as never)
  expect(ran).toEqual([])
  expect(file.writes).toEqual([])
  expect([...new Set(w.fetches)]).toEqual(ALLOWED_HOSTS)
  const types = new Set(w.requests.map(r => (JSON.parse(r) as { type: string }).type))
  expect([...types].sort()).toEqual(['candleSnapshot', 'metaAndAssetCtxs'])
  // The engine takes the desk's own pictures and the program's file to the same lab-charts/ in the working folder.
  await $.command.run(typed('lab-test', 'rsi < 45 hold 5 on 1m'))
  const slashed = (p: string) => p.replaceAll('\\', '/')
  const saved = slashed(file.writes.find(p => /_test_.*\.svg$/.test(p)) ?? '')
  expect(saved).toContain('/lab-charts/')
  expect([...file.paths].map(slashed)).toEqual([`${saved.slice(0, saved.lastIndexOf('/'))}/live/state.json`])
})
