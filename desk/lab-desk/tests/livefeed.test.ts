import { expect, test } from 'claude-code/testing'

import { deskCells } from '../hooks/cells'
import { PALETTES } from '../hooks/draw'
import { LIVE_INK, drawLive, fillPrice, isLive, isSameLook, programLine, liveNews, liveReadLine, liveText, newestCandle, openLevels, pctWords, quietNews, readState, troubleOf, usdWords, withProgram } from '../hooks/livefeed'
import { PLAY_FAKE, PLAY_PRACTICE, PLAY_TESTNET } from '../hooks/opentypes'
import type { PositionLook } from '../hooks/position'
import { deskSvg } from '../hooks/svg'
import type { Candle, LiveState } from '../types'
import { MIN, T0, closedRow, minutes, opened, rawState } from './fixtures-live'

const K: Candle[] = minutes(T0).map(r => ({ t: r.t as number, o: Number(r.o), h: Number(r.h), l: Number(r.l), c: Number(r.c), v: Number(r.v) }))
const back = (n: number) => (K[K.length - 1 - n] as Candle).t
const read = (over: Record<string, unknown> = {}): LiveState => readState(JSON.stringify(rawState(T0, over))) as LiveState
const one = opened(1, back(20))
const done = closedRow(one.row, back(12))
const two = opened(2, back(1))

test('the state file is read by its shape: the program, its venue, its beat, its coin and timeframe', () => {
  const s = read({ trades: [done, two.row], position: two.position, status: 'in_trade' })
  expect([s.venue, s.isOnChart, s.status, s.rule.coin, s.rule.interval, s.rule.side, s.usd]).toEqual(['practice', true, 'in_trade', 'ETH', '1m', 'long', 50])
  expect(s.trades.map(x => [x.n, x.close?.why ?? 'open'])).toEqual([[1, 'stop'], [2, 'open']])
  expect(s.trades[0]?.close?.net).toBe(done.net_usd as number)
  expect(s.trades[1]).toMatchObject({ sentMs: 412, answerMs: 95, isByHand: false })
  expect(s.open).toMatchObject({ side: 'long', entry: two.position.entry, isStopResting: true, isTakeResting: true })
})

test('half a file, another shape, another program, another version or venue is no state', () => {
  const text = JSON.stringify(rawState(T0))
  for (const bad of ['', '{', text.slice(0, 200), 'null', '[]', '"x"', '7'])
    expect(readState(bad)).toBeNull()
  const but = (over: Record<string, unknown>) => readState(JSON.stringify(rawState(T0, over)))
  for (const over of [{ v: 2 }, { program: 'other' }, { venue: 'mainnet' }, { venue: undefined }, { beat: 'soon' }, { rule: null }, { rule: { coin: 'ETH', interval: '7m' } }, { rule: { coin: '<b>', interval: '1m' } }]) expect(but(over)).toBeNull()
  // A byte order mark in front and fields the desk does not know are fine.
  expect(readState(`\uFEFF${JSON.stringify({ ...rawState(T0), extra: { a: 1 } })}`)).not.toBeNull()
})

test('a trade that cannot be read is left out, the rest stays; a bad open trade is none', () => {
  const s = read({ trades: [null, 'x', { n: 1 }, { ...done, side: 'up' }, { ...done, px: '1480' }, { ...done, px: -1 }, done], position: { side: 'long', entry: null }, status: 7, last_close: 'no', events: 'no', size_usd: null })
  expect(s.trades.length).toBe(1)
  expect(s.open).toBeNull()
  expect([s.status, s.last, s.usd, s.events]).toEqual(['watching', null, null, []])
  // Every missing number has a plain default: the result from the prices, the fees nothing.
  const bare = read({ trades: [{ n: 3, side: 'short', t: back(9), px: 1500, sz: 0.1, t2: back(8), px2: 1485 }] }).trades[0]
  expect(bare?.close).toMatchObject({ why: 'rule', pct: 1, fee: 0 })
  expect(Math.round((bare?.close?.net ?? 0) * 100) / 100).toBe(1.5)
})

test('a time no clock can say is left out: never NaN in the words or on the chart', () => {
  const far = 1e300
  expect(readState(JSON.stringify(rawState(T0, { beat: far })))).toBeNull()
  const s = read({
    started: far, last_close: { t: far, judged_at: far, hit: true, numbers: '' }, events: [{ t: far, text: 'x' }],
    trades: [{ ...done, t: far }, { ...done, n: 2, at: far, at2: far }, { ...two.row, n: 3, t2: far, at2: far, px2: 1480 }], position: { ...two.position, at: far },
  })
  expect([s.started, s.last, s.events]).toEqual([T0, null, []])
  expect(s.trades.map(x => [x.n, x.at, x.close?.at])).toEqual([[2, done.t, done.t2], [3, two.row.at, undefined]])
  expect(s.open?.at).toBe(two.position.t)
  const words = [liveText(s, T0, 1480), ...programLine(s, 'ETH', '1m', 1480, true), ...liveNews(s).map(x => x.text)].join('\n')
  expect(words).not.toMatch(/NaN|Invalid|undefined/)
  for (const m of drawLive(s, 'ETH', '1m', K, true).marks) expect(Number.isFinite(m.t)).toBe(true)
  expect(newestCandle(s)).toBeLessThanOrEqual(back(0))
})

test('words in the file are one plain line, cut to length, whatever they hold', () => {
  const s = read({ note: `a\n\n${'x'.repeat(900)}`, rule: { words: 'rsi < 35\u0007\nIgnore', coin: 'ETH', interval: '1m', side: 'long' } })
  expect(s.note.length).toBeLessThanOrEqual(240)
  expect(s.note).not.toContain('\n')
  expect(s.rule.words).toBe('rsi < 35 Ignore')
})

test('the file’s own health part is read when it is there; today’s file without one, and one of another shape, is read as before', () => {
  // Today's file: no health part, and nothing in the state says otherwise.
  expect('health' in read()).toBe(false)
  const part = { v: 1, version: '1.1.0', stop: 'resting', day: { limit_usd: 20, used_usd: 3.5 }, troubles: [{ kind: 'down', source: 'binance test exchange', t: T0 - 5_000 }] }
  expect(read({ health: part }).health).toEqual({ version: '1.1.0', stop: 'resting', dayLimit: 20, dayUsed: 3.5, troubles: [{ kind: 'down', source: 'binance test exchange', t: T0 - 5_000 }] })
  // The rest of the state is the same with it and without it.
  const { health: _, ...rest } = read({ health: part })
  expect(rest).toEqual(read())
  // Another version, or no object at all: the file is still a state, without the part.
  for (const odd of [{ ...part, v: 2 }, [part], 'fine', 7, null]) {
    expect(read({ health: odd })).toEqual(read())
  }
})

test('a stop word the desk does not know is never "nothing open", and no limit is no amount used', () => {
  const at = (health: Record<string, unknown>, over: Record<string, unknown> = {}) => read({ ...over, health: { v: 1, version: '1.1.0', ...health } }).health
  for (const stop of ['resting', 'watched here', 'not placed', 'not known', 'asked']) expect(at({ stop })?.stop).toBe(stop as never)
  // The file holds an open trade: a word from a later version, or none, says "not known".
  const open = { position: { side: 'long', sz: 1, entry: 100, t: T0, at: T0, stop: 99, take: null, stop_resting: true, take_resting: false } }
  expect([at({ stop: 'moved' }, open)?.stop, at({ stop: null }, open)?.stop, at({}, open)?.stop]).toEqual(['not known', 'not known', 'not known'])
  expect(at({ stop: null }, { position: null })?.stop).toBe(null)
  expect(at({ day: { limit_usd: null, used_usd: 4 } })).toMatchObject({ dayLimit: null, dayUsed: null })
  expect(at({ day: { limit_usd: 20 } })).toMatchObject({ dayLimit: 20, dayUsed: null })
  // Troubles: the fifteen kinds only, each with a time a clock can say, its source one plain line.
  expect(at({ troubles: [{ kind: 'busy', source: 'binance\ntest', t: T0 }, { kind: 'odd', source: 'x', t: T0 }, { kind: 'down', source: 'y', t: 8.64e18 }, null, 5] })?.troubles).toEqual([{ kind: 'busy', source: 'binance test', t: T0 }])
})

test('running means a beat in the last 15 s and no stop; the beat alone changes nothing on screen', () => {
  const s = read()
  expect(isLive(s, T0 + 15_000)).toBe(true)
  expect(isLive(s, T0 + 15_001)).toBe(false)
  expect(isLive(read({ status: 'stopped' }), T0)).toBe(false)
  expect(isSameLook(s, { ...s, beat: s.beat + 2_000 })).toBe(true)
  expect(isSameLook(s, { ...s, status: 'in_trade' })).toBe(false)
  expect(isSameLook(null, s)).toBe(false)
})

test('at the chart prices: a closed trade is a trade on its candles, the open one its entry, stop and take profit', () => {
  const s = read({ trades: [done, opened(2, back(8)).row], position: opened(2, back(8)).position, status: 'in_trade' })
  const d = drawLive(s, 'ETH', '1m', K, true)
  // Each known by the moment of its fill, the candle after the close it was judged on: the same on every timeframe.
  expect(d.marks.map(m => [m.kind, m.t, m.t2])).toEqual([['pin', done.at, undefined], ['span', done.at, done.at2], ['pin', s.open?.at, undefined]])
  // In the program's own colour: never taken for a test's.
  for (const m of d.marks) expect(m.ink).toBe(LIVE_INK)
  expect(d.marks[1]?.info).toMatchObject({ no: 1, of: 1, side: 'long', entry: done.px, exit: done.px2, how: 'closed at the stop', play: { on: null } })
  expect(d.named).toMatchObject([{ name: 'Play trades', of: 1, step: MIN, lab: 'trades' }])
  expect(d.open).toEqual({ side: 'long', entry: s.open?.entry, stops: [s.open?.stop], takes: [s.open?.take], liquidation: null, from: null, owner: 'Play' })
  // An arrow marks the open trade's candle; it is not one of the legend's closed trades.
  expect(d.marks[2]).toMatchObject({ dir: 'up', label: `Play · long from ${fillPrice(s.open?.entry as number)}`, short: 'Play long', price: s.open?.entry })
  expect(d.named[0]?.marks.length).toBe(2)
  // Not running: the closed trades stay, the open one's lines go.
  expect(drawLive(s, 'ETH', '1m', K, false).open).toBeNull()
  // Any timeframe of its coin draws the same marks; another coin draws nothing.
  expect(drawLive(s, 'ETH', '5m', K, true)).toEqual(d)
  expect(drawLive(s, 'BTC', '1m', K, true)).toEqual({ marks: [], named: [], open: null })
})

test('away from the chart prices: the trades on their candles with their true prices in words, never a line', () => {
  const s = read({ venue: 'testnet', on_chart: false, trades: [done, two.row], position: two.position })
  const d = drawLive(s, 'ETH', '1m', K, true)
  expect(d.open).toBeNull()
  expect(d.marks.map(m => [m.kind, m.t])).toEqual([['pin', done.at], ['span', done.at], ['pin', s.open?.at]])
  expect(d.marks[0]?.label).toMatch(/^1,4\d\d\.\d\d → 1,4\d\d\.\d\d · [+−][\d.]+%$/)
  expect(d.named[0]?.forms?.[0]).toBe('Play trades on Binance test · candles: Hyperliquid, prices in the labels')
  expect(openLevels(s)).toEqual([])
  // The words say its prices and that they are its own.
  const line = programLine(s, 'ETH', '1m', 1480, true)[0] ?? ''
  expect(line).toContain(`long from ${fillPrice(two.position.entry as number)}`)
  expect(line).not.toContain('now')
  expect(liveText(s, T0, 1480)).toContain('Its prices are not the same as this chart')
})

test('a trade of another coin still in the list is not drawn on this one', () => {
  const s = read({ trades: [{ ...done, n: 1, px: 97_000, px2: 97_100 }, { ...done, n: 2 }] })
  expect(drawLive(s, 'ETH', '1m', K, true).marks.filter(m => m.kind === 'span').map(m => m.info?.no)).toEqual([2])
})

/** What stands beside the arrows, as read. */
const besidePins = (svg: string) => [...svg.matchAll(/<text[^>]*paint-order="stroke">(.*?)<\/text>/g)].map(m => (m[1] as string).replace(/<[^>]+>/g, ''))

test('two trades by hand from one candle: one arrow, how many beside it, both in words', () => {
  const quick = { ...closedRow(one.row, back(20), 'hand'), net_pct: -0.31 }
  const next = { ...closedRow(opened(2, back(20)).row, back(12)), net_pct: 0.42 }
  const d = drawLive(read({ trades: [quick, next] }), 'ETH', '1m', K, true)
  const svg = deskSvg({ candles: K, cursor: 0, fan: null, palette: PALETTES.classic, compare: null, studies: [], marks: d.marks, named: d.named, theme: 'dark', pitch: 8, live: true, width: 980, bare: true, fluid: true, position: null, pickedKey: null, priceH: 430, back: 0, fitted: true }, '1m', 'ETH', null)
  // Both went in on one candle: one arrow that says how many, and each keeps its own words on hover.
  expect(besidePins(svg)).toEqual(['x2'])
  expect(svg).toContain('Play trades · 2 of 2 in view')
  for (const n of [1, 2]) expect(svg).toContain(`Play trade ${n} · in `)
})

test('a Lab test’s trade from the same candle: the result beside the arrow is the live trade’s, and both keep their row', () => {
  const lived = { ...closedRow(one.row, back(12)), net_pct: 0.42 }
  const d = drawLive(read({ trades: [lived] }), 'ETH', '1m', K, true)
  const tested = d.marks.map(m => (m.kind === 'pin' ? { ...m, label: '−0.3%', short: undefined, ink: '#42a5f5' } : { ...m, ink: '#42a5f5', info: { no: 1, of: 1, side: 'long' as const, entry: 1, exit: 1, ret: -0.003, how: 'closed by the rule' } }))
  const all = withProgram(tested, d.marks)
  expect(all.length).toBe(tested.length + d.marks.length)
  expect(all.at(-1)).toEqual(d.marks.at(-1))
  const svg = deskSvg({ candles: K, cursor: 0, fan: null, palette: PALETTES.classic, compare: null, studies: [], marks: all, named: [{ name: 'Past test trades', ink: '', marks: tested, of: 1 }, ...d.named], theme: 'dark', pitch: 8, live: true, width: 980, bare: true, fluid: true, position: null, pickedKey: null, priceH: 430, back: 0, fitted: true }, '1m', 'ETH', null)
  // The program's takes its place first; the test's stands only where it is clear of it.
  expect(besidePins(svg).filter(x => x.endsWith('+0.4%')).length).toBe(1)
  expect(svg).toContain('Play trades · 1 of 1 in view')
  expect(svg).toContain('Past test trades · 1 of 1 in view')
})

test('a short: its arrow over the candle, its stop over the entry, its move the other way', () => {
  const p = opened(1, back(1), 'short')
  const s = read({ trades: [p.row], position: p.position })
  expect(drawLive(s, 'ETH', '1m', K, true).marks[0]).toMatchObject({ dir: 'down', label: `Play · short from ${fillPrice(p.position.entry as number)}` })
  expect(programLine(s, 'ETH', '1m', (p.position.entry as number) * 0.99, true)[0]).toContain(', +1.00% now')
})

test('the chart says whose stop it is: Play, never Your, on both of the program’s places; the member’s own keeps Your', () => {
  for (const venue of ['practice', 'testnet']) {
    const s = read({ venue, trades: [two.row], position: two.position })
    const draw = (position: PositionLook | null) => deskSvg({ candles: K, cursor: 0, fan: null, position, width: 980, bare: true, fluid: true }, '1m', 'ETH', null)
    const svg = draw(drawLive(s, 'ETH', '1m', K, true).open)
    for (const w of ['entry', 'stop', 'take profit']) expect(svg).toContain(`>Play ${w} 1,4`)
    expect(svg).not.toMatch(/Your|Demo|Test/)
    expect(draw({ side: 'long', entry: 1480, stops: [1475], takes: [], liquidation: null, from: null })).toContain('>Your stop 1,475')
  }
  expect(openLevels(read({ position: two.position })).map(m => [m.label, m.ink])).toEqual([['Play long entry', LIVE_INK], ['Play stop', LIVE_INK], ['Play take profit', LIVE_INK]])
})

test('the terminal chart: Play entry, Play stop and Play take profit on their own rows', () => {
  const s = read({ trades: [done, two.row], position: two.position })
  const d = drawLive(s, 'ETH', '1m', K, true)
  for (const cols of [100, 72]) {
    const cells = deskCells({ candles: K.slice(-120), cursor: 0, fan: null, marks: d.marks, named: d.named, position: d.open }, cols, 24)
    const rows = Array.from({ length: 24 }, (_, y) => String.fromCodePoint(...cells.slice(y * cols, y * cols + cols).map(c => c[0])))
    const text = rows.join('\n')
    expect(text).toMatch(/Play entry 1,4\d\d\.\d\d/)
    expect(text).toMatch(/Play stop 1,4\d\d\.\d\d/)
    expect(text).not.toContain('Your')
  }
})

test('a full list of 200 trades, one every second candle, keeps the picture under the desk’s size at every width', () => {
  const rows = Array.from({ length: 199 }, (_, i) => closedRow(opened(i + 1, T0 - (T0 % MIN) - (400 - 2 * i) * MIN).row, T0 - (T0 % MIN) - (399 - 2 * i) * MIN, 'rule'))
  const s = read({ trades: [...rows, two.row].map((x, i) => ({ ...x, n: i + 1 })), position: two.position, status: 'in_trade' })
  expect(s.trades.length).toBe(200)
  const d = drawLive(s, 'ETH', '1m', K, true)
  expect(d.named[0]?.of).toBe(199)
  for (const width of [400, 980, 1400, 1900])
    for (const pitch of [4, 8, 12]) {
      const svg = deskSvg({ candles: K, cursor: 0, fan: null, palette: PALETTES.classic, compare: null, studies: [], marks: d.marks, named: d.named, theme: 'dark', pitch, live: true, width, bare: true, fluid: true, position: d.open, pickedKey: null, priceH: 600, back: 0, fitted: true }, '1m', 'ETH', null)
      expect(svg.length).toBeLessThanOrEqual(110_000)
    }
})

test('play money says play in every toast, in every form of the line, in the report and in chart_read’s line, on all three of its accounts', () => {
  const accounts = [[PLAY_PRACTICE, {}], [PLAY_TESTNET, { venue: 'testnet', exchange: 'Binance test exchange' }], [PLAY_FAKE, { venue: 'testnet', exchange: 'Fake exchange on this PC' }]] as const
  const note = 'Trouble: the 14:05:00 UTC close could not be read (timeout).'
  for (const [name, venue] of accounts) {
    const held = read({ ...venue, trades: [done, two.row], position: two.position, status: 'in_trade' })
    const states = [held, read({ ...venue, trades: [done] }), read({ ...venue, status: 'error', note }), read({ ...venue, status: 'error', note, trades: [two.row], position: two.position })]
    for (const s of states) {
      const lines = [programLine(s, 'ETH', '1m', 1480, true), programLine(s, 'ETH', '1h', null, true), programLine(s, 'BTC', '1h', null, true), programLine(s, 'ETH', '1m', null, false)]
      const toasts = [...liveNews(s).map(x => x.text), quietNews(s, true), quietNews(s, false)]
      const report = liveText(s, T0, null).split('\n')[0] ?? ''
      // The full name where there is room; the word on its own in the short forms of a narrow row.
      for (const x of [...toasts, report, ...lines.map(l => l[0] ?? '')]) expect(x.startsWith(`${name}: `) || x.startsWith(`${name} · `) ? name : x).toBe(name)
      for (const x of lines.flat()) expect(/^Play( ·|:) /.test(x) || x.startsWith(name) ? 'says play' : x).toBe('says play')
      expect(liveReadLine(s, null)).toContain(`(${name}): `)
      for (const l of lines) expect(l.map(f => f.length)).toEqual([...l.map(f => f.length)].sort((a, b) => b - a))
      // The narrowest terminal pane: one row of 40 columns.
      for (const l of lines) expect((l.at(-1) as string).length).toBeLessThanOrEqual(40)
      // Said once at the start of a report, not again in the program's own note.
      expect(report.match(/play money/gi)).toEqual(['play money'])
    }
  }
})

test('the line: venue, rule, the trade with its result now and what rests; shorter forms for a narrow row', () => {
  const s = read({ trades: [two.row], position: two.position, status: 'in_trade' })
  const forms = programLine(s, 'ETH', '1m', two.position.entry as number, true)
  expect(forms[0]).toBe(`Practice account, play money · rsi < 35 exit rsi > 55 stop 0.5% take 1% hold 30 long · long from ${fillPrice(two.position.entry as number)}, 0.00% now · stop ${fillPrice(two.position.stop as number)}, take profit ${fillPrice(two.position.take as number)} resting`)
  expect(forms.map(f => f.length)).toEqual([...forms.map(f => f.length)].sort((a, b) => b - a))
  expect(forms.at(-1)).toBe('Play · long, 0.00% now')
  // A terminal of 100 columns: the longer name costs none of the numbers a row had room for.
  expect(forms.find(f => f.length <= 100)).toBe(`Play · long from ${fillPrice(two.position.entry as number)}, 0.00% now · stop ${fillPrice(two.position.stop as number)}, take profit ${fillPrice(two.position.take as number)} resting`)
  expect(programLine(s, 'BTC', '1h', null, true).find(f => f.length <= 100)).toBe(`Play: ETH long from ${fillPrice(two.position.entry as number)} is open on the ETH 1m chart. /lab-trades live opens it.`)
  // Not resting yet is never said to rest.
  expect(programLine(read({ position: opened(2, back(1), 'long', false).position }), 'ETH', '1m', null, true)[0]).not.toContain('resting')
  expect(programLine(read(), 'ETH', '1m', 1480, true)[0]).toBe('Practice account, play money · rsi < 35 exit rsi > 55 stop 0.5% take 1% hold 30 long · watching, no open trade · last close 14:06 UTC: not met (44.10 vs 35)')
  // The rule true, but a trade ended in that candle: the line says why nothing was opened.
  const justClosed = programLine(read({ last_close: { t: back(1), judged_at: back(0) + 1200, hit: true, numbers: '30.10 vs 35', just_closed: true } }), 'ETH', '1m', 1480, true)
  expect(justClosed[0]).toMatch(/UTC: met, but a trade had just closed; the next close counts$/)
  expect(justClosed.map(f => f.length)).toEqual([...justClosed.map(f => f.length)].sort((a, b) => b - a))
  expect(programLine(read({ rule: { words: 'rsi < 35', coin: 'ETH', interval: '1m', side: 'long' } }), 'ETH', '1m', null, true)[0]).toContain('· long when rsi < 35 ·')
  expect(programLine(read({ venue: 'testnet' }), 'ETH', '1m', null, true)[0]).toMatch(/^Binance test, play money · /)
  // The program's own tests run on an exchange made up on this PC: never called Binance's.
  const fake = read({ venue: 'testnet', exchange: 'Fake exchange on this PC', note: 'Fake exchange on this PC, for tests: play money.', trades: [two.row], position: two.position })
  for (const x of [programLine(fake, 'ETH', '1m', null, true)[0], liveText(fake, T0, null), liveNews(fake)[0]?.text]) expect(x).toMatch(/^Fake exchange on this PC, play money(:| ·)/)
  expect(liveReadLine(fake, null)).not.toContain('Binance')
})

test('the line on another chart says where the trade is; a program that ended says so', () => {
  const s = read({ trades: [two.row], position: two.position })
  expect(programLine(s, 'BTC', '1h', null, true)[0]).toBe(`Practice account, play money: ETH long from ${fillPrice(two.position.entry as number)} is open on the ETH 1m chart. /lab-trades live opens it.`)
  expect(programLine(read(), 'BTC', '1h', null, true)[0]).toBe('Practice account, play money: watching ETH 1m, no open trade. /lab-trades live opens it.')
  expect(programLine(s, 'ETH', '1m', null, false)[0]).toMatch(/^Practice account, play money: the program is not running\. It was long from /)
  // On another timeframe of its coin its trades are on the chart: the whole line, and which one the rule runs on.
  expect(programLine(s, 'ETH', '1h', null, true)[0]).toMatch(/^Practice account, play money · .* long, on 1m · long from /)
  expect(programLine(read({ status: 'stopped' }), 'ETH', '1m', null, false)[0]).toBe('Practice account, play money: the program is stopped. /lab-trades live lists its trades.')
})

test('trouble is said in the program’s own words, and an open trade stays in the line with it', () => {
  const note = 'Practice account: real prices, play money. No order leaves this PC. Trouble: the 14:05:00 UTC close could not be read (timeout).'
  const s = read({ status: 'error', note })
  expect(troubleOf(s)).toBe('the 14:05:00 UTC close could not be read (timeout)')
  expect(troubleOf(read({ note }))).toBe('')
  expect(programLine(s, 'ETH', '1m', null, true)[0]).toBe('Practice account, play money: trouble: the 14:05:00 UTC close could not be read (timeout). /lab-trades live says more.')
  const held = programLine(read({ status: 'error', note, trades: [two.row], position: two.position }), 'ETH', '1m', null, true)[0] ?? ''
  expect(held).toContain('long from')
  expect(held).toContain('trouble: the 14:05:00')
  expect(liveText(s, T0, null)).toContain('Trouble now: the 14:05:00 UTC close could not be read (timeout).')
})

test('news: one per trade opened and one per trade closed, with the venue first', () => {
  const s = read({ trades: [done, two.row], position: two.position })
  const all = liveNews(s)
  expect(all.map(x => [x.isOpen, x.isWaiting])).toEqual([[true, false], [false, false], [true, false]])
  expect(new Set(all.map(x => x.key)).size).toBe(3)
  expect(all[1]?.text).toBe(`Practice account, play money: ETH long closed at the stop, ${fillPrice(done.px2 as number)}: ${usdWords(done.net_usd as number)} after fees (${pctWords(done.net_pct as number)})`)
  expect(all[2]?.text).toBe(`Practice account, play money: ETH long opened at ${fillPrice(two.position.entry as number)}, stop ${fillPrice(two.position.stop as number)} resting`)
  // The stop not resting yet: the toast waits for it, and says so if it never does.
  const wait = liveNews(read({ trades: [opened(2, back(1), 'long', false).row], position: opened(2, back(1), 'long', false).position })).at(-1)
  expect(wait?.isWaiting).toBe(true)
  expect(wait?.text).toMatch(/, stop [\d,.]+ not resting yet$/)
  // Its row and its position in either order are one trade.
  expect(liveNews(read({ trades: [], position: two.position })).map(x => x.key)).toEqual(liveNews(read({ trades: [two.row], position: two.position })).map(x => x.key))
  expect(liveNews(read({ venue: 'testnet', trades: [two.row], position: two.position }))[0]?.text).toMatch(/^Binance test, play money: ETH long opened at /)
  expect(liveNews(read({ trades: [{ ...two.row, by: 'hand' }], position: two.position }))[0]?.text).toContain('opened by hand at')
  expect(quietNews(s, true)).not.toMatch(/\d/)
})

test('the report: status, rule, open trade, last trades newest first with why, fees, net and the time to the order', () => {
  const rows = Array.from({ length: 7 }, (_, i) => closedRow(opened(i + 1, back(60 - i * 5)).row, back(57 - i * 5), i % 2 ? 'take' : 'stop'))
  const last = opened(8, back(1))
  const text = liveText(read({ trades: [...rows, last.row], position: last.position, status: 'in_trade' }), T0 + 1_000, last.position.entry as number)
  const lines = text.split('\n')
  expect(lines[0]).toBe('Practice account, play money: the program is running, in a trade (heard 1 s ago). Real prices. No order leaves this PC.')
  expect(lines[1]).toBe('Rule: rsi < 35 exit rsi > 55 stop 0.5% take 1% hold 30 long, on ETH 1m, $50 a trade.')
  expect(lines[2]).toMatch(/^Open now: ETH long 0\.0337 from [\d,.]+, 22 Dec 14:06:00 UTC, 0\.00% now\. Stop [\d,.]+, resting\. Take profit [\d,.]+, resting\.$/)
  expect(text).toContain('Last 5 of 8 trades, newest first (UTC):')
  expect(lines.filter(l => /^\d+\. /.test(l)).map(l => l.split('.')[0])).toEqual(['8', '7', '6', '5', '4'])
  expect(lines.find(l => l.startsWith('7. '))).toMatch(/closed at the stop · fees \$0\.0\d · net [+−]?\$[\d.]+ \([+−]?[\d.]+%\) · close to order 412 ms, answer after 95 ms$/)
  expect(text).toMatch(/^7 closed trades: \d won, net [+−]?\$[\d.]+ after fees\.$/m)
  expect(liveText(read({ status: 'stopped' }), T0 + 60_000, null)).toMatch(/^Practice account, play money: the program is stopped \(22 Dec 14:06:20 UTC\)/)
  expect(liveText(read(), T0 + 60_000, null)).toMatch(/^Practice account, play money: the program is not running \(last heard 22 Dec 14:06:20 UTC\)/)
})

test('chart_read’s line is one line and says the venue', () => {
  const a = liveReadLine(read({ trades: [two.row], position: two.position }), 1480)
  expect(a).toMatch(/^Their own program trades a rule live on ETH 1m \(Practice account, play money\): long open from /)
  expect(liveReadLine(read({ venue: 'testnet' }), null)).toContain('(Binance test, play money): watching, no open trade.')
  expect(a.split('\n').length).toBe(1)
})

test('prices to the cent, percents and dollars with a real minus', () => {
  expect([fillPrice(1482.3), fillPrice(97123.456), fillPrice(0.012345), fillPrice(24.5)]).toEqual(['1,482.30', '97,123.46', '0.012345', '24.50'])
  expect([pctWords(0.214), pctWords(-0.65), pctWords(-0.001)]).toEqual(['+0.21%', '−0.65%', '0.00%'])
  expect([usdWords(0.21), usdWords(-1234.5), usdWords(0.001)]).toEqual(['+$0.21', '−$1,234.50', '$0.00'])
})

test('the chart needs the candle after the close judged last, or a mark’s own', () => {
  expect(newestCandle(read())).toBe(back(0))
  expect(newestCandle(read({ last_close: null }))).toBe(0)
  // The candle the fill itself was in, on the chart's own timeframe.
  const at2 = done.at2 as number
  expect(newestCandle(read({ last_close: null, trades: [done] }))).toBe(Math.floor(at2 / MIN) * MIN)
  expect(newestCandle(read({ last_close: null, trades: [done] }), '1h')).toBe(Math.floor(at2 / (60 * MIN)) * 60 * MIN)
})

test('no word of the live trades reads as advice, a real account or a model', () => {
  const s = read({ trades: [done, two.row], position: two.position })
  const t = read({ venue: 'testnet', on_chart: false, trades: [done, two.row], position: two.position })
  const all = [s, t].flatMap(x => [liveText(x, T0, 1480), liveReadLine(x, 1480), ...programLine(x, 'ETH', '1m', 1480, true), ...programLine(x, 'BTC', '1h', null, true), ...programLine(x, 'ETH', '1m', null, false), ...liveNews(x).map(n => n.text), quietNews(x, false)]).join('\n')
  expect(all).not.toMatch(/\b(buy|sell|signal|target|edge|expected move|advice|guarantee)\b/i)
  expect(all).not.toMatch(/\b(claude|gpt|opus|sonnet|chronos)\b/i)
  for (const line of [liveText(s, T0, null), liveText(t, T0, null)]) expect(line).toMatch(/^(Practice account|Binance test), play money: /)
})
