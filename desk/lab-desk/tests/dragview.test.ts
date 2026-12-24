// Moving the chart by hand, the pure part (hooks/dragview.ts): the place, the drag, the dates row, the prices, the price
// scale, what fits one drawing, what is handed over, and who wins when the hand and the hooks both move the chart.
import { expect, test } from 'claude-code/testing'
import { fmtPrice, fmtTime } from '../hooks/data'
import { fmtTick, niceTicks } from '../hooks/draw'
import { deskSvgAt, timeTicks } from '../hooks/svg'
import type { DeskInput } from '../hooks/svg'
import * as D from '../hooks/dragview'
import type { Bar, Feed, Hand, HeldBar, Msg, Poke, Settle } from '../hooks/dragview'
import { desk, dice, feedOf, HOUR, mean, walk } from './fixtures-drag'
import type { Desk } from './fixtures-drag'

const S = { cols: 104, rows: 22 }
const near = (a: number, b: number, by = 1e-6) => expect(Math.abs(a - b)).toBeLessThanOrEqual(by)

/** A hand on a chart, with a clock of its own: every event 16 ms after the last. */
function hold(d: Desk, more: Partial<Feed> = {}) {
  const hand = D.newHand()
  const it = {
    d, hand, now: 1_000_000, posts: [] as Msg[], still: false,
    feed: (m: Partial<Feed> = {}) => { D.takeFeed(hand, feedOf(it.d, { ...more, ...m }), it.now, it.still); D.fitView(hand, it.now); return it },
    flush: () => { const p = D.takePost(hand, it.now); if (p) it.posts.push(p) },
    poke: (e: Partial<Poke> & { type: Poke['type']; at?: [number, number] }) => {
      it.now += 16
      const [x, y] = e.at ?? [50, 8]
      D.poke(hand, { x: Math.floor(x), y: Math.floor(y), ...(e.type === 'enter' || e.type === 'leave' ? {} : { fine: { x, y } }), ...e } as Poke, S, it.now, it.still)
      D.fitView(hand, it.now)
      it.flush()
      return it
    },
    down: (x: number, y = 8) => it.poke({ type: 'down', at: [x, y], button: 'left' }),
    move: (x: number, y = 8) => it.poke({ type: 'move', at: [x, y], button: 'left' }),
    up: (x: number, y = 8) => it.poke({ type: 'up', at: [x, y], button: 'left' }),
    run: (ms: number) => {
      for (const end = it.now + ms; it.now < end; ) { it.now += 16; D.tick(hand, it.now, it.still); D.fitView(hand, it.now); it.flush() }
      return it
    },
    /** The hooks take a settle in, as they will: an old one is not followed, its number is said all the same. */
    obey: (m: Settle, news: Partial<Feed> = {}) => {
      const takes = D.takesSettle(m, { seq: it.d.seq, shown: it.d.shown })
      it.d = { ...it.d, shown: Math.max(it.d.shown, m.n), ...(takes ? { ...D.placeFor(it.d.bars, HOUR, m.end, m.gap), across: m.bars, lo: m.lo, hi: m.hi } : {}) }
      return it.feed(news)
    },
    /** The view's right side among all the candles there are. */
    side: () => D.edgeOf(it.d.bars, HOUR, hand.place),
    settles: () => it.posts.filter((p): p is Settle => p.k === 'settle'),
    /** The candle (a number with its part) under column x. */
    under: (x: number) => D.edgeNow(hand) - hand.across + x / D.barCols(hand, S),
    timeUnder: (x: number) => { const v = it.under(x); const i = Math.floor(v); return D.timeOf(hand.bars, D.stepOf(hand), i) + (v - i) * HOUR },
  }
  return it.feed()
}

// ---- The place ------------------------------------------------------------------------------------------------------

test('a place by time and back again: every candle, parts of it, a hole in the candles, and past both ends', () => {
  const bars = walk(200, { gap: 90, gapSteps: 7 })
  for (const edge of [-30, 0.5, 1, 90, 90.25, 91, 92, 199.5, 200, 200.75, 240]) near(D.edgeOf(bars, HOUR, D.placeOf(bars, HOUR, edge)), edge, 1e-6)
  // The hole counts no candles: the 92nd follows the 91st.
  expect(D.indexOf(bars, HOUR, (bars[91] as Bar).t)).toBe(91)
  expect((bars[91] as Bar).t - (bars[90] as Bar).t).toBe(8 * HOUR)
  expect(D.indexOf(bars, HOUR, (bars[91] as Bar).t - 1)).toBe(90)
})

test('the limits: the oldest candle at the left side, a quarter of the chart of room at the right, more for a wider range; asked twice changes nothing', () => {
  expect(D.edgeLimits(3000, 100, 0)).toEqual([100, 3025])
  expect(D.edgeLimits(3000, 100, 0.3)).toEqual([100, 3030])
  expect(D.edgeLimits(40, 100, 0)).toEqual([40, 65])
  expect(D.edgeLimits(3000, 100, 0.3, false)).toEqual([100, 3000])
  const t = hold(desk())
  t.down(50)
  t.move(9000)
  near(D.edgeNow(t.hand), t.hand.across)
  const place = { ...t.hand.place }
  t.move(9000)
  expect(t.hand.place).toEqual(place)
  t.move(-9000)
  near(t.side(), 3025)
  t.move(50 + 5 / (800 / 104))
  near(t.side(), 3000, 1e-6)
})

// ---- The drag -------------------------------------------------------------------------------------------------------

test('the candle under the hand stays under it over 300 moves, also outside the chart', () => {
  for (const seed of [1, 2, 3]) {
    const rnd = dice(seed)
    const t = hold(desk({ past: walk(3000)[1500]?.t ?? 0, across: 60 + rnd() * 200, right: 900 }))
    t.down(50)
    const from = t.timeUnder(50 + 5 / (800 / 104))
    t.move(60)
    for (let k = 0; k < 300; k++) {
      const x = -60 + rnd() * 230
      t.move(x, -9 + rnd() * 50)
      if (Math.abs(x - 50) * (800 / 104) < 5) continue
      near(t.timeUnder(x), from, HOUR * 2e-3)
    }
    // Back where it began: no drift.
    t.move(50 + 5 / (800 / 104))
    near(t.side(), 1501, 1e-6)
  }
})

test('under 5 px nothing moves, and up and down never moves the candles sideways; the start loses only those 5 px', () => {
  const t = hold(desk())
  const u = hold(desk())
  u.down(50).move(50, 3).move(50, 15)
  near(u.side(), 3000)
  t.down(50)
  t.move(50.6)
  t.move(50, 8.2)
  t.move(50.4, 7.9)
  expect(t.hand.mode).toBe('rest')
  expect(t.hand.isShown).toBe(false)
  expect(t.posts).toEqual([])
  // A quick first move of 20 columns is not lost: all of it but 5 px.
  t.move(70)
  near(3000 - t.side(), (20 - 5 / (800 / 104)) / D.barCols(t.hand, S))
})

test('a new candle in a drag moves nothing: with the newest in view, and with it out of view', () => {
  for (const x of [56, 75, 300]) {
    const t = hold(desk({ now: 160 }))
    t.down(50)
    t.move(x)
    const [edge, under, fit] = [D.edgeNow(t.hand), t.timeUnder(x), { ...t.hand.fit }]
    const bars = walk(3001)
    t.d = { ...t.d, bars }
    t.feed()
    near(t.timeUnder(x), under, HOUR * 1e-3)
    near(D.edgeNow(t.hand), edge)
    expect(t.hand.bars.length === 3001 || t.hand.bars.at(-1)?.t === bars[3000]?.t).toBe(true)
    expect(Math.abs(t.hand.fit.lo - fit.lo)).toBeLessThan((fit.hi - fit.lo) * 0.2)
    // And the next move goes on from there.
    t.move(x + 10)
    near(t.timeUnder(x + 10), under, HOUR * 2e-3)
  }
})

test('at rest: with the newest candle in view the chart moves along with a new one, room and all; looking back it stands still', () => {
  const bars = walk(3001)
  for (const [past, gap, moves] of [[null, null, 1], [null, 6, 1], [null, -0.4, 1], [bars[2000]?.t ?? 0, 0, 0], [bars[2000]?.t ?? 0, -0.7, 0]] as const) {
    const t = hold(desk({ past, gap }))
    const end = t.hand.place.end
    t.d = { ...t.d, bars }
    t.feed()
    expect(t.hand.place.end - end).toBe(moves * HOUR)
    expect(t.hand.isShown).toBe(false)
  }
})

test('a new part of older candles in a drag moves nothing, whichever side it comes on and however much is dropped', () => {
  const all = walk(5000)
  const t = hold(desk({ bars: all, past: all[4000]?.t ?? 0, left: 300, right: 100 }))
  const had = t.hand.bars.length
  t.down(10)
  t.move(60)
  const under = t.timeUnder(60)
  t.d = { ...t.d, left: 900, right: 300 }
  t.feed({ part: true, q: t.hand.q })
  expect(t.hand.bars.length).toBeGreaterThan(had)
  near(t.timeUnder(60), under, HOUR * 1e-3)
  t.move(61)
  t.move(60)
  near(t.timeUnder(60), under, HOUR * 1e-3)
  // An ordinary redraw around the old place takes nothing away under the hand.
  t.d = { ...t.d, left: 100, right: 100 }
  t.feed()
  near(t.timeUnder(60), under, HOUR * 1e-3)
  expect(D.indexOf(t.hand.bars, HOUR, t.hand.place.end)).toBeLessThan(t.hand.bars.length)
})

test('candles are joined by time: a shared one from the later read, a hole keeps the run the view is in, never more than 3,000', () => {
  const all = walk(9000).map((b): HeldBar => ({ ...b, x: [] }))
  const [a, b] = [all.slice(100, 400), all.slice(300, 700).map(k => ({ ...k, c: 1 }))]
  const got = D.joinBars(a, b, HOUR, (all[350] as Bar).t)
  expect([got.length, got[199]?.c === 1, got[200]?.c]).toEqual([600, false, 1])
  expect(D.joinBars(a, all.slice(900, 1000), HOUR, (all[380] as Bar).t).length).toBe(300)
  expect(D.joinBars(a, all.slice(900, 1000), HOUR, (all[950] as Bar).t).length).toBe(100)
  // Next to one another without a hole is one run.
  expect(D.joinBars(a, all.slice(400, 500), HOUR, (all[380] as Bar).t).length).toBe(400)
  const many = D.joinBars(all.slice(0, 5000), all.slice(5000, 5100), HOUR, (all[600] as Bar).t)
  expect(many.length).toBe(D.HELD_MAX)
  expect(D.indexOf(many, HOUR, (all[600] as Bar).t)).toBe(600)
})

test('the button let go outside the chart ends the drag where the hand is', () => {
  const t = hold(desk())
  t.down(90)
  t.move(150, -4)
  t.poke({ type: 'leave', at: [103, 0] })
  t.move(170, -30)
  expect(t.hand.mode).toBe('move')
  t.up(170, -30)
  t.run(200)
  expect(t.hand.mode).toBe('wait')
  expect(t.settles().length).toBe(1)
  expect(t.hand.press).toBeNull()
})

test('a way up that was never told: ends when held moves had said the button before; without that the drag goes on; the window losing the focus ends it', () => {
  const t = hold(desk())
  t.down(50)
  t.move(60)
  t.poke({ type: 'move', at: [80, 8] })
  expect([t.hand.mode, t.hand.press]).toEqual(['wait', null])
  t.run(200)
  expect(t.settles().length).toBe(1)
  const u = hold(desk())
  u.poke({ type: 'down', at: [50, 8], button: 'left' })
  u.poke({ type: 'move', at: [60, 8] })
  u.poke({ type: 'move', at: [70, 8] })
  expect(u.hand.mode).toBe('move')
  D.blur(u.hand, S, u.now)
  u.run(200)
  expect(u.settles().length).toBe(1)
  // Another button does nothing, not even in a drag.
  const w = hold(desk())
  w.poke({ type: 'down', at: [50, 8], button: 'right' })
  w.poke({ type: 'move', at: [70, 8], button: 'right' })
  expect(w.hand.mode).toBe('rest')
  w.down(50)
  w.move(70)
  w.poke({ type: 'up', at: [70, 8], button: 'middle' })
  expect(w.hand.mode).toBe('move')
})

test('another size of the chart in a drag: the hand goes on from where the chart stands, nothing jumps', () => {
  const t = hold(desk())
  t.down(50)
  t.move(70)
  const edge = D.edgeNow(t.hand)
  t.d = { ...t.d, w: 1000 }
  t.feed()
  t.move(71)
  near(D.edgeNow(t.hand), edge)
  t.move(72)
  near(edge - D.edgeNow(t.hand), 1 / D.barCols(t.hand, S))
})

// ---- After letting go -----------------------------------------------------------------------------------------------

test('letting go: the chart stays exactly where it is, at a part of a candle too; within half a candle of Now it is Now', () => {
  const t = hold(desk({ now: 160 }))
  const bc = D.barCols(t.hand, S)
  const px5 = 5 / (800 / 104)
  const newest = (t.d.bars[2999] as Bar).t
  // Now shows 22 candles of range: 10.3 candles to the left of that the newest is still in view, with room.
  t.down(50).move(50 + px5 + 10.3 * bc).up(50 + px5 + 10.3 * bc)
  const side = t.side()
  t.run(40)
  const m = t.settles()[0] as Settle
  expect([m.isNow, m.moved, m.by, m.seq, m.lo, m.hi, m.end === newest]).toEqual([false, -10.3, 'drag', 1, null, null, true])
  near(m.gap as number, (160 / 728) * 100 - 10.3, 1e-3)
  // For the hooks: live, with that room. Nothing in the future is ever kept as a place.
  expect(D.placeFor(t.d.bars, HOUR, m.end, m.gap)).toEqual({ past: null, gap: m.gap })
  expect(D.placeFor(t.d.bars, HOUR, newest + 12 * HOUR)).toEqual({ past: null, gap: 12 })
  expect(D.placeFor(t.d.bars, HOUR, (t.d.bars[2000] as Bar).t)).toEqual({ past: (t.d.bars[2000] as Bar).t, gap: 0 })
  t.obey(m).run(300)
  expect([t.hand.mode, t.hand.isShown]).toEqual(['rest', false])
  near(t.side(), side, 1e-3)
  // Back to within half a candle of Now: that is Now, over there in 80 ms.
  t.down(50).move(50 - px5 - 9.9 * bc).up(50 - px5 - 9.9 * bc)
  t.run(200)
  expect([(t.settles()[1] as Settle).isNow, (t.settles()[1] as Settle).gap]).toEqual([true, null])
  // Further back the newest candle is out of view: the last candle in view, and how much of it is cut off.
  t.obey(t.settles()[1] as Settle).run(300)
  t.down(20).move(20 + px5 + 60.4 * bc).up(20 + px5 + 60.4 * bc)
  t.run(200)
  const back = t.settles()[2] as Settle
  const want = 3000 + (160 / 728) * 100 - 60.4
  expect(back.end).toBe((t.d.bars[Math.ceil(want) - 1] as Bar).t)
  near(back.gap as number, want - Math.ceil(want), 1e-3)
  t.obey(back).run(300)
  near(t.side(), want, 1e-3)
  expect(t.d.past).toBe(back.end)
})

test('a hand that rests with the button down gets the sharp picture, and the next move goes on from there', () => {
  const t = hold(desk())
  t.down(40).move(70.3)
  t.run(120)
  expect(t.settles()).toEqual([])
  t.run(60)
  const m = t.settles()[0] as Settle
  // Said again until it is there; ours stays over the picture a moment longer.
  t.run(500)
  expect(t.settles().map(x => x.n)).toEqual([m.n, m.n])
  t.obey(m).run(100)
  expect([t.hand.mode, t.hand.isShown]).toEqual(['move', true])
  t.run(120)
  expect([t.hand.mode, t.hand.isShown, t.settles().length]).toEqual(['move', false, 2])
  expect(D.clockFor(t.hand)).toBe(0)
  const under = t.timeUnder(70.3)
  t.move(82)
  expect(t.hand.isShown).toBe(true)
  near(t.timeUnder(82), under, HOUR * 1e-2)
  // At rest again there: another number; let go without a move: nothing more to say.
  t.run(200)
  expect(t.settles().length).toBe(3)
  t.obey(t.settles()[2] as Settle).run(300)
  t.up(82).run(300)
  expect([t.settles().length, t.hand.mode, t.hand.isShown]).toEqual([3, 'rest', false])
  // A picture of another place (a new candle moved it along, the member's AI) never shows under a hand that holds the chart.
  t.down(40).move(20)
  t.run(200)
  const k = t.settles().at(-1) as Settle
  t.obey(k).run(300)
  expect(t.hand.isShown).toBe(false)
  const side = t.side()
  t.d = { ...t.d, seq: 5, past: (t.d.bars[1000] as Bar).t, gap: 0 }
  t.feed()
  expect(t.hand.isShown).toBe(true)
  near(t.side(), side, 1e-3)
  t.run(200)
  expect((t.settles().at(-1) as Settle).seq).toBe(5)
})

test('the place of the button coming up counts once more, also when no move told of it; a picture that is right stays', () => {
  const t = hold(desk({ past: walk(3000)[2000]?.t ?? 0 }))
  t.down(40).move(50)
  const under = t.timeUnder(50)
  t.up(57)
  near(t.timeUnder(57), under, HOUR * 1e-3)
  expect(t.hand.mode).toBe('wait')
  const u = hold(desk())
  u.down(100, 8).move(100, 9).up(100, 14)
  const v = hold(desk())
  v.down(100, 8).move(100, 14).up(100, 14)
  near(u.hand.fit.hi, v.hand.fit.hi, 1e-9)
})

test('the width comes back from the hooks as a candle width with three decimals: the picture still counts as the hand\'s own', () => {
  for (const x of [22, 45, 52, 61, 70]) for (const isNow of [true, false]) {
    const t = hold(desk({ across: 230, w: 1500, now: 160, ...(isNow ? {} : { past: walk(3000)[2000]?.t ?? 0 }) }))
    // A zoom, and a pull that rests before the zoom's picture has come.
    t.down(40, 21.5).move(x, 21.5).up(x, 21.5).run(40)
    t.down(50).move(60).run(40).feed({ part: true, q: t.hand.q }).run(200)
    const m = t.settles().at(-1) as Settle
    t.obey({ ...m, bars: t.hand.geo.right / m.pitch }).run(300)
    expect([t.hand.mode, t.hand.isShown]).toEqual(['move', false])
    const n = t.settles().length
    t.up(60).run(300)
    expect([t.settles().length, t.hand.mode]).toEqual([n, 'rest'])
  }
})

test('a drag back to where it began tells the hooks nothing and shows the picture again', () => {
  const t = hold(desk())
  const px5 = 5 / (800 / 104)
  t.down(50).move(70).move(50 + px5).up(50 + px5)
  t.run(400)
  expect(t.settles()).toEqual([])
  expect([t.hand.mode, t.hand.isShown]).toEqual(['rest', false])
})

test('the slide: only when the feed turns it on and from a pull still in motion, never long, stopped by a press', () => {
  const pull = (more: Partial<Feed>, pause = 0, still = false) => {
    const t = hold(desk(), more)
    t.still = still
    t.down(20)
    for (let x = 22; x <= 40; x += 2) t.move(x)
    t.now += pause
    t.up(40)
    return t
  }
  expect(pull({}).hand.mode).toBe('wait')
  expect(pull({ slide: true }, 80).hand.mode).toBe('wait')
  expect(pull({ slide: true }, 0, true).hand.isShown).toBe(true)
  expect(pull({ slide: true }, 0, true).hand.mode).toBe('wait')
  const t = pull({ slide: true })
  expect(t.hand.mode).toBe('slide')
  const edge = D.edgeNow(t.hand)
  t.run(100)
  const on = D.edgeNow(t.hand)
  expect(on).toBeLessThan(edge)
  t.down(60)
  const at = { ...t.hand.place }
  t.run(300)
  expect(t.hand.place).toEqual(at)
  t.up(60)
  t.run(200)
  expect(t.settles().length).toBe(1)
  near(t.side(), D.edgeOf(t.d.bars, HOUR, at), 1e-6)
  // However late the clock, the way is the same: half the speed every 180 ms, over after 1.1 s.
  near(D.slideWay(1, 180), D.slideWay(1, 9999) / 2 / (1 - 2 ** (-1100 / 180)), 1e-9)
  expect(D.slideWay(1, 1100)).toBe(D.slideWay(1, 5000))
  const u = pull({ slide: true })
  u.run(1300)
  expect(u.settles().length).toBe(1)
})

// ---- The dates row, the corner, the prices -----------------------------------------------------------------------------

test('the dates row: the date under the hand stays under it, to the left fewer candles; back at the start the old width', () => {
  const t = hold(desk({ past: walk(3000)[2000]?.t ?? 0 }))
  const px5 = 5 / (800 / 104)
  t.down(40, 21.5)
  // The start point is taken 5 px on, where the pull becomes one.
  const date = t.timeUnder(40 - px5)
  t.move(39, 21.5)
  let was = t.hand.across
  for (const x of [36, 30, 22]) {
    t.move(x, 21.5)
    expect(t.hand.across).toBeLessThan(was)
    was = t.hand.across
    near(t.side(), 2001)
    near(t.timeUnder(x), date, HOUR * 1e-3)
  }
  t.move(40 - px5, 21.5)
  near(t.hand.across, 100, 1e-6)
  t.move(60, 21.5)
  expect(t.hand.across).toBeGreaterThan(100)
  // Pulled past the fixed side: as many as the chart may hold, never without end.
  t.move(104, 21.5)
  expect(t.hand.across).toBe(364)
  t.move(-4000, 21.5)
  near(t.hand.across, 728 / 40)
  expect(t.hand.hover !== null && D.crossAt(t.hand, S) === null).toBe(true)
})

test('at Now a zoom leaves the newest candle where it is, away from it the right side; both by the dates and the corner', () => {
  const share = 160 / 728
  for (const way of ['dates', 'corner'] as const) for (const isNow of [true, false]) {
    const t = hold(desk({ now: 160, ...(isNow ? {} : { past: walk(3000)[2000]?.t ?? 0 }) }))
    const newest = () => (t.side() - 3000) * D.barCols(t.hand, S)
    const [px, edge] = [newest(), t.side()]
    if (way === 'dates') t.down(40, 21.5).move(20, 21.5)
    if (way === 'corner') { const c = D.cornerOf(t.hand, S)[1] as { x: number; y: number }; t.down(c.x + 1, c.y + 0.5).up(c.x + 1, c.y + 0.5); t.run(60) }
    expect(t.hand.across).not.toBe(100)
    if (isNow) { near(newest(), px, 1e-6); near(newest(), share * 94.64, 1e-6) } else near(t.side(), edge, 1e-6)
  }
})

test('at rest nothing is said and no clock runs', () => {
  const t = hold(desk())
  t.poke({ type: 'move', at: [40, 8] })
  expect(D.clockFor(t.hand)).toBe(0)
  t.run(9000)
  t.poke({ type: 'leave' })
  expect(t.posts).toEqual([])
  expect(D.clockFor(t.hand)).toBe(0)
})

test('two quick presses on the dates give the automatic width; one does not, nor does a pull', () => {
  const t = hold(desk({ across: 220 }))
  t.down(40, 21.5).up(40, 21.5)
  t.run(100)
  expect(t.hand.across).toBe(220)
  t.down(40.5, 21.5).up(40.5, 21.5)
  t.run(500)
  expect(t.settles().map(m => [m.by, m.bars])).toEqual([['auto', 100]])
})

test('the corner: − is a quarter more candles, + fewer, both softly; held they go on; Now goes back; a press on Now that turns into a pull is a drag', () => {
  const t = hold(desk({ past: walk(3000)[2800]?.t ?? 0, gap: 0 }))
  const on = (w: { x: number; y: number } | undefined): [number, number] => [(w?.x ?? 0) + 1, (w?.y ?? 0) + 0.5]
  const [out, into, now] = D.cornerOf(t.hand, S)
  t.down(...on(out)).up(...on(out))
  t.run(60)
  expect(t.hand.across > 105 && t.hand.across < 124).toBe(true)
  t.run(400)
  near(t.hand.across, 125, 1e-6)
  expect(t.settles().map(m => [m.by, m.bars, m.moved])).toEqual([['zoom', 125, 0]])
  t.obey(t.settles()[0] as Settle).run(300)
  // Two quick presses are two steps; the button held goes on after 0.28 s, half as many every 0.65 s, until it is up.
  t.down(...on(into)).up(...on(into)).down(...on(into)).up(...on(into))
  t.run(500)
  near(t.hand.across, 80, 1e-6)
  t.obey(t.settles().at(-1) as Settle).run(300)
  t.down(...on(into))
  t.run(280 + 650)
  t.poke({ type: 'move', at: [90, 3], button: 'left' })
  expect(t.hand.across > 28 && t.hand.across < 38).toBe(true)
  expect(t.hand.mode).toBe('zoom')
  expect(t.settles().length).toBe(2)
  t.up(90, 3)
  t.run(500)
  const m = t.settles().at(-1) as Settle
  expect([t.settles().length, Math.abs(m.bars - 32) < 1.5]).toEqual([3, true])
  t.obey(m).run(300)
  // Held on and on it stops at the widest candle.
  t.down(...on(into)).run(5000).up(...on(into)).run(300)
  near((t.settles().at(-1) as Settle).bars, 728 / 40, 1e-3)
  t.obey(t.settles().at(-1) as Settle).run(300)
  near(t.side(), 2801, 1e-6)
  t.down(...on(now)).up(...on(now))
  t.run(600)
  expect([t.settles().at(-1)?.by, t.settles().at(-1)?.isNow]).toEqual(['now', true])
  t.obey(t.settles().at(-1) as Settle).run(300)
  expect(D.cornerOf(t.hand, S).length).toBe(2)
  const u = hold(desk({ past: walk(3000)[2800]?.t ?? 0, gap: 0 }))
  u.down(...on(now)).move((now?.x ?? 0) - 20)
  expect(u.hand.mode).toBe('move')
})

test('up and down: sideways the scale keeps fitting; a clear pull up or down frees it and the price under the hand stays there; Auto, a double press on the prices and Now fit again', () => {
  const t = hold(desk({ past: walk(3000)[2000]?.t ?? 0 }))
  const priceAt = (y: number) => { const g = t.hand.geo; return t.hand.fit.hi - (((y / 22) * g.h - g.top) / (g.foot - g.top)) * (t.hand.fit.hi - t.hand.fit.lo) }
  // A long pull sideways that drifts 40 px down on its way keeps fitting.
  t.down(10, 6)
  for (let k = 1; k <= 40; k++) t.move(10 + k * 1.5, 6 + k * 0.05)
  expect(t.hand.free).toBeNull()
  t.move(71, 9.4)
  expect(t.hand.free === null).toBe(false)
  const held = priceAt(9.4)
  for (const y of [12, 18, 3, -8, 30, 9]) {
    t.move(71 + y / 9, y)
    near(priceAt(y), held, (t.hand.fit.hi - t.hand.fit.lo) * 1e-9)
  }
  // Only the box moves: no new block while the pull stays within one more screen.
  let block = D.buildBlock(t.hand, S, 9000)
  let made = 0
  for (let y = 9; y < 30; y += 0.5) {
    t.move(72, y)
    if (D.isBlockOld(block, t.hand, S)) { block = D.buildBlock(t.hand, S, 9000); made++ }
    const fresh = D.buildBlock(t.hand, S, 9000)
    const [a, b] = [D.rectsOf(block.price.strips[0] as D.Strip), D.rectsOf(fresh.price.strips[0] as D.Strip)]
    const [k, k2] = [a[50] as D.Rect, b[50 + (a.length - b.length)] as D.Rect]
    if (a.length === b.length) near(k.y + D.blockShift(block, t.hand, S)[1], k2.y, 0.021)
  }
  expect(made).toBeLessThan(3)
  t.up(72, 30)
  t.run(100)
  const m = t.settles()[0] as Settle
  near(m.lo as number, t.hand.fit.lo, 1e-3)
  t.obey(m).run(300)
  expect([t.hand.mode, t.hand.isShown, t.hand.free === null]).toEqual(['rest', false, false])
  near(t.hand.fit.hi, m.hi as number, 1e-3)
  // The next pull moves it at once, also by a little; sideways alone the scale stays as it is.
  t.down(40, 9).move(40, 10).move(60, 10)
  near(t.hand.fit.hi - (m.hi as number), ((1 / 22) * 440 - 5) / (t.hand.geo.foot - 28) * ((m.hi as number) - (m.lo as number)), 1e-2)
  t.up(60, 10).run(100)
  t.obey(t.settles().at(-1) as Settle).run(300)
  expect(D.autoOf(t.hand, S)?.text).toBe(' Auto ')
  t.down(100, 21.5).up(100, 21.5).run(100)
  expect([t.settles().at(-1)?.by, t.settles().at(-1)?.lo, t.hand.free]).toEqual(['fit', null, null])
  t.obey(t.settles().at(-1) as Settle).run(300)
  expect(D.autoOf(t.hand, S)).toBeNull()
  // A press there with a fitted scale does nothing.
  const n = t.settles().length
  t.down(100, 21.5).up(100, 21.5).run(100)
  expect([t.settles().length, t.hand.isShown]).toEqual([n, false])
  // At Now with a scale of its own the word Now is there and fits it too.
  const u = hold(desk({ lo: 90_000, hi: 95_000 }))
  const now = D.cornerOf(u.hand, S)[2]
  u.down((now?.x ?? 0) + 1, (now?.y ?? 0) + 0.5).up((now?.x ?? 0) + 1, (now?.y ?? 0) + 0.5).run(600)
  expect([u.settles()[0]?.by, u.settles()[0]?.isNow, u.settles()[0]?.lo, u.hand.free]).toEqual(['now', true, null, null])
})

test('a pull on a pane under the price moves the time only; the prices pulled down squeeze the candles, up stretch them, never without end', () => {
  const t = hold(desk({ h: 600, lows: ['RSI', 'MACD'] }))
  const y = ((t.hand.geo.lows[0]?.top ?? 0) / 600) * 22 + 1
  t.down(40, y).move(50, y + 4).move(50, y - 9)
  expect(t.hand.free).toBeNull()
  const u = hold(desk())
  const [span, mid] = [u.hand.fit.hi - u.hand.fit.lo, (u.hand.fit.hi + u.hand.fit.lo) / 2]
  u.down(100, 8).move(60, 8).move(100, 8.1)
  expect(u.hand.mode).toBe('rest')
  expect(D.crossAt(u.hand, S)).toBeNull()
  u.move(100, 12)
  expect(u.hand.mode).toBe('price')
  expect((u.hand.fit.hi - u.hand.fit.lo) / span).toBeGreaterThan(1.4)
  near((u.hand.fit.hi + u.hand.fit.lo) / 2, mid, 1e-6)
  u.move(100, 4)
  expect((u.hand.fit.hi - u.hand.fit.lo) / span).toBeLessThan(0.7)
  u.move(100, 900)
  near((u.hand.fit.hi - u.hand.fit.lo) / span, D.STRETCH.most, 1e-6)
  u.move(100, 8 + 3 / 20)
  near(u.hand.fit.hi - u.hand.fit.lo, span, span * 1e-9)
  u.move(100, 12).up(100, 12).run(100)
  expect([u.settles()[0]?.by, u.settles()[0]?.isNow, (u.settles()[0]?.lo ?? 0) < u.hand.geo.lo]).toEqual(['price', true, true])
  u.obey(u.settles()[0] as Settle).run(300)
  expect(u.hand.free === null).toBe(false)
  // One press on the prices does nothing, two quick ones fit again.
  u.down(100, 8).up(100, 8).run(600)
  expect(u.settles().length).toBe(1)
  u.down(100, 8).up(100, 8).down(100, 8).up(100, 8).run(100)
  expect([u.settles().length, u.settles()[1]?.by]).toEqual([2, 'fit'])
})

// ---- Candles, one question at a time ----------------------------------------------------------------------------------

test('older candles are asked for at half of what is left of the view, once; an answer that brings none is asked again only every 5 s until some have come', () => {
  const all = walk(5000)
  const t = hold(desk({ bars: all, past: all[4500]?.t ?? 0, left: 400, right: 100 }))
  const left = t.hand.leftAt
  const bc = D.barCols(t.hand, S)
  // The hand goes back to the same place again and again; each pull 40 columns.
  t.down(10)
  t.move(10 + (left * 0.4) * bc)
  expect(t.posts.filter(p => p.k === 'more')).toEqual([])
  t.move(10 + (left * 0.6) * bc)
  t.move(10 + (left * 0.7) * bc)
  t.run(64)
  const asked = t.posts.filter(p => p.k === 'more')
  expect(asked.length).toBe(1)
  // An answer to another question brings nothing in, an answer without candles closes this one for the place.
  const had = t.hand.bars.length
  t.d = { ...t.d, left: 1500 }
  t.feed({ part: true, q: t.hand.q - 1 })
  expect(t.hand.bars.length).toBe(had)
  D.takeFeed(t.hand, { v: 1, f: -5, id: t.d.id, seq: 1, shown: 0, part: true, q: t.hand.q }, t.now)
  t.run(4900)
  expect(t.posts.filter(p => p.k === 'more').length).toBe(1)
  t.run(200)
  expect(t.posts.filter(p => p.k === 'more').length).toBe(2)
  D.takeFeed(t.hand, { v: 1, f: -7, id: t.d.id, seq: 1, shown: 0, part: true, q: t.hand.q }, t.now)
  // Candles that came by a redraw open it again.
  t.feed()
  expect(t.hand.bars.length).toBeGreaterThan(had)
  t.move(10 + (left + 300) * bc)
  t.move(10 + (left + 900) * bc)
  t.run(64)
  expect(t.posts.filter(p => p.k === 'more').length).toBe(3)
  expect((t.posts.filter(p => p.k === 'more')[2] as { q: number }).q).toBeGreaterThan((asked[0] as { q: number }).q)
})

test('while older candles are being read the question comes again each second, a lost one after 3 s, and the oldest candle of all ends it', () => {
  const all = walk(700)
  const t = hold(desk({ bars: all, left: 100, across: 100 }))
  t.down(10).move(90)
  t.run(32)
  const asked = () => t.posts.filter(p => p.k === 'more').length
  expect(asked()).toBe(1)
  t.run(2900)
  expect(asked()).toBe(1)
  t.run(300)
  expect(asked()).toBe(2)
  D.takeFeed(t.hand, { v: 1, f: -6, id: t.d.id, seq: 1, shown: 0, part: true, q: t.hand.q, older: 'loading' }, t.now)
  t.run(900)
  expect(asked()).toBe(2)
  t.run(200)
  expect(asked()).toBe(3)
  t.move(5000)
  expect(D.noteOf(t.hand, t.now)?.text).toBe('Loading older candles…')
  t.d = { ...t.d, left: 900 }
  t.feed({ part: true, q: t.hand.q })
  t.move(9000)
  t.run(5000)
  expect(asked()).toBe(3)
  expect(D.noteOf(t.hand, t.now)).toEqual({ side: 'left', text: 'Oldest candle here' })
})

test('the most a cut may hold: 80,000 characters with 400 candles across and six lines, whole prices back, and what is left out is said', () => {
  for (const [price, digits] of [[100_000, 0], [3000, 1], [0.000012345, 9]] as const) for (const across of [30, 100, 300, 400]) {
    const bars = walk(5000, { price, digits, gap: 4700 })
    const lines = Array.from({ length: 6 }, (_, k) => ({ line: { name: `SMA ${20 + k}`, ink: '#b8860b', pane: 0 as const }, values: mean(bars, 20 + k) }))
    const got = D.packFeed({ bars, step: HOUR, end: 4800, across, lines })
    expect(JSON.stringify(got).length).toBeLessThan(D.FEED_MAX - 5000)
    const back = D.unpackBars(got.cut)
    expect(back.map(b => [b.t, b.o, b.h, b.l, b.c])).toEqual(bars.slice(got.from, got.to).map(b => [b.t, b.o, b.h, b.l, b.c]))
    back.forEach((b, i) => near(b.v, (bars[got.from + i] as Bar).v, 0.6))
    // At least the view and one more of it to the left, else the hand would ask again at once.
    expect(got.from).toBeLessThanOrEqual(Math.max(0, 4801 - 2 * across))
    expect(got.to).toBeGreaterThanOrEqual(4801)
    got.lines.forEach((l, k) => {
      const v = D.unpackLine(l, back.length)
      const [i, want] = [4800 - got.from, lines[k]?.values[4800] as number]
      near(v[i] as number, want, Math.abs(want) * 1e-4)
    })
  }
})

test('a redraw may bring the newest candles only: the module keeps the others, and one that has none asks for them before it does anything', () => {
  const t = hold(desk())
  const had = t.hand.bars.length
  t.d = { ...t.d, tail: 2, bars: walk(3001) }
  t.feed()
  expect(t.hand.bars.length).toBe(had + 1)
  expect(t.hand.bars.at(-1)).toEqual({ ...(walk(3001)[3000] as Bar), v: t.hand.bars.at(-1)?.v ?? 0, x: t.hand.bars.at(-1)?.x ?? [] })
  expect(t.posts).toEqual([])
  t.down(40).move(60)
  expect(t.hand.mode).toBe('move')
  const { leftAt } = t.hand
  t.feed()
  expect(t.hand.leftAt).toBe(leftAt)
  // A new module (a fault, the pane closed and opened) that gets the short form: asks, draws nothing, follows no hand.
  const u = hold(desk({ tail: 2, past: walk(3000)[1500]?.t ?? 0, gap: -0.3 }))
  expect(D.isReady(u.hand)).toBe(false)
  u.down(40).move(80).up(80)
  u.run(40)
  expect([u.hand.mode, u.hand.isShown, u.posts]).toEqual(['rest', false, [{ k: 'more', id: 'BTC|1h', q: 1, end: walk(3000)[1500]?.t ?? 0, bars: 100 }]])
  u.d = { ...u.d, tail: undefined } as Desk
  u.feed({ part: true, q: 1 })
  expect(D.isReady(u.hand)).toBe(true)
  near(D.edgeOf(u.d.bars, HOUR, u.hand.place), 1500.7, 1e-6)
  // A line that came for its view only stays so when a short redraw does not say it: else it would be drawn with holes.
  const w = hold(desk({ lines: 2 }))
  w.hand.feed = { ...w.hand.feed, lines: (w.hand.feed.lines ?? []).map((l, k) => (k === 1 ? { ...l, still: true } : l)) }
  w.d = { ...w.d, tail: 2 }
  w.feed()
  expect(w.hand.feed.lines?.map(l => l.still === true)).toEqual([false, true])
  w.d = { ...w.d, tail: undefined } as Desk
  w.feed()
  expect(w.hand.feed.lines?.map(l => l.still === true)).toEqual([false, false])
  // For the hooks: the whole cut for another module, other lines or a view beyond what was sent, else the short form.
  const sent = { key: 'chart|BTC|1h|SMA', from: 100, to: 900 }
  expect([D.needsAll(null, 'a', { from: 1, to: 2 }), D.needsAll(sent, 'chart1|BTC|1h|SMA', { from: 200, to: 900 }), D.needsAll(sent, sent.key, { from: 99, to: 300 }), D.needsAll(sent, sent.key, { from: 800, to: 901 }), D.needsAll(sent, sent.key, { from: 100, to: 900 })]).toEqual([true, true, true, true, false])
})

// ---- Who wins ---------------------------------------------------------------------------------------------------------

test('our drawing goes only when the picture of this very place is there: a redraw with an older number changes nothing', () => {
  const t = hold(desk())
  t.down(40).move(80).up(80)
  t.run(200)
  const m = t.settles()[0] as Settle
  const at = { ...t.hand.place }
  // A redraw that was already on its way, still of the old place.
  t.feed()
  t.run(100)
  expect([t.hand.mode, t.hand.isShown]).toEqual(['wait', true])
  expect(t.hand.place).toEqual(at)
  t.obey(m)
  expect(t.hand.mode).toBe('land')
  t.run(120)
  expect(t.hand.isShown).toBe(true)
  // By then it stands on the picture's own numbers.
  near(t.hand.fit.lo, t.hand.geo.lo, 1e-9)
  near(D.edgeNow(t.hand), D.indexOf(t.hand.bars, HOUR, m.end) + 1 + (m.gap as number))
  t.run(100)
  expect([t.hand.mode, t.hand.isShown]).toEqual(['rest', false])
})

test('numbers never start again: a settle older than the last seen, or older than a move of the member\'s AI, is not followed, but said to be seen', () => {
  expect(D.takesSettle({ n: 5, seq: 1 }, { seq: 1, shown: 4 })).toBe(true)
  expect(D.takesSettle({ n: 5, seq: 1 }, { seq: 1, shown: 5 })).toBe(false)
  expect(D.takesSettle({ n: 5, seq: 1 }, { seq: 2, shown: 0 })).toBe(false)
  const t = hold(desk())
  for (let k = 0; k < 3; k++) { t.down(40).move(60).up(60); t.run(200); t.now -= 5000 }
  // The PC's clock was set back in between: nothing waits for it, and the numbers go on up.
  const n = t.settles().map(m => m.n)
  expect(n.length).toBe(3)
  expect(n.every((v, i) => i === 0 || v > (n[i - 1] as number))).toBe(true)
  // The AI moved the chart while the settle was on its way: the chart goes where the AI put it.
  t.d = { ...t.d, seq: 2, past: (t.d.bars[1000] as Bar).t }
  t.obey(t.settles().at(-1) as Settle)
  t.run(300)
  expect([t.hand.mode, t.hand.place.end]).toEqual(['rest', (t.d.bars[1000] as Bar).t])
})

test('a jump of the hooks to a far place: the candles of that place take over, at rest and while a settle waits', () => {
  const all = walk(9000)
  for (const isWaiting of [false, true]) {
    const t = hold(desk({ bars: all, past: all[8500]?.t ?? 0, left: 300, right: 100 }))
    if (isWaiting) { t.down(40).move(60).up(60); t.run(100); expect(t.hand.mode).toBe('wait') }
    t.d = { ...t.d, seq: 2, past: all[700]?.t ?? 0 }
    t.feed().run(300)
    expect([t.hand.mode, t.hand.isShown, D.isReady(t.hand)]).toEqual(['rest', false, true])
    near(D.edgeOf(t.hand.bars, HOUR, t.hand.place), D.indexOf(t.hand.bars, HOUR, all[700]?.t ?? 0) + 1)
    expect((t.hand.bars[0]?.t ?? 0) < (all[601]?.t ?? 0) && (t.hand.bars.at(-1)?.t ?? 0) < (all[8000]?.t ?? 0)).toBe(true)
    expect(t.posts.filter(p => p.k === 'more')).toEqual([])
  }
})

test('while the button is down the hand wins over a move from the hooks, and its settle is then the newer one', () => {
  const t = hold(desk())
  t.down(40).move(80)
  const at = { ...t.hand.place }
  t.d = { ...t.d, seq: 9, past: (t.d.bars[2500] as Bar).t }
  t.feed()
  expect(t.hand.place).toEqual(at)
  expect(t.hand.mode).toBe('move')
  t.up(80)
  t.run(200)
  const m = t.settles()[0] as Settle
  expect(m.seq).toBe(9)
  expect(D.takesSettle(m, t.d)).toBe(true)
  // Without the button the hooks win at once.
  t.d = { ...t.d, seq: 10, past: (t.d.bars[1200] as Bar).t }
  t.feed()
  t.run(250)
  expect([t.hand.isShown, t.hand.place.end]).toEqual([false, (t.d.bars[1200] as Bar).t])
})

test('a settle without an answer is said again twice a second, says why after 1.5 s, and is given up after 15; nothing else is said meanwhile', () => {
  const t = hold(desk())
  t.down(40).move(80).up(80)
  t.run(1000)
  expect(D.noteOf(t.hand, t.now)).toBeNull()
  t.run(1000)
  expect(D.noteOf(t.hand, t.now)?.text).toBe('Drawing the chart…')
  t.run(14_000)
  const k = t.posts.map(p => p.k).filter(p => p !== 'down')
  expect(k.slice(0, -1).every(p => p === 'settle')).toBe(true)
  expect(k.at(-1)).toBe('late')
  expect(k.length).toBeGreaterThan(26)
  expect(new Set(t.settles().map(m => m.n)).size).toBe(1)
  expect(t.hand.isShown).toBe(true)
})

test('after a fault the waits grow to five minutes and never end', () => {
  expect([1, 2, 3, 4, 5, 6, 40].map(D.faultWait)).toEqual([2000, 10_000, 30_000, 60_000, 300_000, 300_000, 300_000])
})

test('one post a frame, the settle first', () => {
  const hand = D.newHand()
  hand.out = [{ k: 'more', id: 'a', q: 1, end: 0, bars: 1 }, { k: 'down', id: 'a' }, { k: 'fine' }]
  const got: (string | undefined)[] = []
  for (let t = 1000; t < 1100; t += 9) got.push(D.takePost(hand, t)?.k)
  expect(got.filter(Boolean)).toEqual(['fine', 'down', 'more'])
  expect(got.slice(0, 3)).toEqual(['fine', undefined, 'down'])
})

test('another chart lets go of everything held; the first mouse move says once whether parts of a cell are told', () => {
  const t = hold(desk())
  t.down(40).move(80)
  t.d = { ...desk({ bars: walk(900, { seed: 5, price: 3000 }) }), id: 'ETH|1h', seq: 2 }
  t.feed()
  expect([t.hand.mode, t.hand.press, t.hand.grab, t.hand.isShown]).toEqual(['rest', null, null, false])
  expect(Math.max(...t.hand.bars.map(b => b.h))).toBeLessThan(20_000)
  const hand = D.newHand()
  D.takeFeed(hand, { v: 1, f: 1, id: 'BTC|1h', seq: 1, shown: 0, probe: true }, 0)
  D.poke(hand, { type: 'enter', x: 4, y: 4 }, S, 10)
  expect(hand.out).toEqual([])
  D.poke(hand, { type: 'move', x: 4, y: 4, fine: { x: 4.4, y: 4.1 } }, S, 20)
  D.poke(hand, { type: 'move', x: 5, y: 4, fine: { x: 5.4, y: 4.1 } }, S, 30)
  expect(hand.out).toEqual([{ k: 'fine' }])
  // Whole cells only, on a chart that thought otherwise: said as well, and nothing is dragged.
  const u = hold(desk())
  u.poke({ type: 'down', at: [40, 8], fine: undefined, button: 'left' } as never)
  u.poke({ type: 'move', at: [60, 8], fine: undefined, button: 'left' } as never)
  expect([u.hand.mode, u.posts.map(p => p.k)]).toEqual(['rest', ['coarse']])
})

test('the way over to the new picture ends on the picture\'s own scale and place, whatever they are', () => {
  const t = hold(desk())
  t.down(40).move(80).up(80)
  t.run(200)
  const m = t.settles()[0] as Settle
  const f = feedOf({ ...t.d, past: m.end, gap: m.gap, shown: m.n })
  const geo = { ...(f.geo as D.Geo), lo: (f.geo as D.Geo).lo - 700, hi: (f.geo as D.Geo).hi + 900, top: 60 }
  D.takeFeed(t.hand, { ...f, geo }, t.now)
  const start = t.hand.fit.lo
  t.run(48)
  expect(t.hand.fit.lo < start && t.hand.fit.lo > geo.lo).toBe(true)
  t.run(80)
  expect(t.hand.isShown).toBe(true)
  near(t.hand.fit.lo, geo.lo, 1e-6)
  near(t.hand.fit.hi, geo.hi, 1e-6)
  near(D.rowOf(t.hand, S, geo.hi), (60 / 440) * 22, 1e-9)
})

test('less motion: no glide, no slide, no way over to the new picture', () => {
  const t = hold(desk(), { slide: true })
  t.still = true
  t.down(40)
  for (let x = 42; x < 60; x += 3) t.move(x)
  t.up(60)
  expect(t.hand.mode).toBe('wait')
  t.obey(t.settles()[0] ?? (t.hand.out.find(o => o.k === 'settle') as Settle))
  near(t.hand.fit.lo, t.hand.geo.lo, 1e-9)
})

// ---- The price scale ----------------------------------------------------------------------------------------------------

const input = (candles: readonly Bar[], more: Partial<DeskInput> = {}): DeskInput =>
  ({ candles, cursor: 0, fan: null, palette: { up: 0x26a69a, down: 0xef5350, upText: 0xffffff, downText: 0xffffff, fan: 0x4c8bf5 }, compare: null, ghost: null, studies: [], marks: [], named: [], theme: 'dark', pitch: 7, live: false, width: 800, bare: true, fluid: true, ...more }) as unknown as DeskInput

/** The picture's own scale, read back from its price labels (value and height). */
function scaleOf(svg: string, h: number): { lo: number; hi: number; top: number; foot: number } {
  const clip = /<clipPath id="pp"><rect x="0" y="([\d.]+)" width="[\d.]+" height="([\d.]+)"/.exec(svg) as RegExpExecArray
  const [top, foot] = [Number(clip[1]), Number(clip[1]) + Number(clip[2])]
  const labels = [...svg.matchAll(/<g class="s\d+"><text class="t" x="[\d.]+" y="([\d.]+)">([^<]+)</g)].map(m => [Number(m[1]) - 4.5, Number((m[2] as string).replace(/,/g, ''))] as const)
  const [a, b] = [labels[0], labels.at(-1)] as [readonly [number, number], readonly [number, number]]
  const per = (b[1] - a[1]) / (b[0] - a[0])
  return { hi: a[1] + (top - a[0]) * per, lo: a[1] + (foot - a[0]) * per, top, foot: Math.min(foot, h) }
}

test('the price range is the picture\'s: candles alone, a line near them, a line far away, a level', () => {
  const bars = walk(400)
  const far = bars.map(b => b.c * 1.4)
  const close = bars.map((b, i) => b.h * (i % 50 === 0 ? 1.006 : 1.001))
  const seen = D.candleSpan(bars, 400 - Math.floor((800 - 72) / 7), 399) as D.Span
  // A flat line a quarter of the range over the candles counts, one at 45% does not.
  const flat = (k: number) => bars.map(() => seen.hi + k * (seen.hi - seen.lo))
  const study = (values: number[]) => ({ id: 'ema 20', label: 'EMA 20', kind: 'ema', pane: 'price', series: [{ values, style: 'line' }] })
  for (const [name, studies, marks] of [['plain', [], []], ['near', [close], []], ['far', [far], []], ['a quarter over', [flat(0.25)], []], ['45% over', [flat(0.45)], []], ['both and a level', [close, far], [1.02]]] as const) {
    const level = marks.map(m => (bars[399] as Bar).c * m)
    const svg = deskSvgAt(input(bars, { studies: studies.map(study), marks: level.map(price => ({ coin: 'BTC', kind: 'level', price, label: '' })) } as never), '1h', 'BTC', null, 'no-hover')
    const n = Math.floor((800 - 72) / 7)
    const held = bars.map((b, i): HeldBar => ({ ...b, x: studies.map(v => v[i] as number) }))
    const fit = D.fitPrice(held, 400 - n, 399, { near: studies.map((_, k) => k), levels: level })
    const got = scaleOf(svg, 1000)
    near(got.lo, fit.lo, (fit.hi - fit.lo) * 2e-3)
    near(got.hi, fit.hi, (fit.hi - fit.lo) * 2e-3)
    expect(name.length).toBeGreaterThan(0)
  }
})

test('the hand\'s own scale is the picture\'s at every place, lines and range counted', () => {
  let wider = 0
  const bars = walk(1300)
  for (let k = 0; k < 24; k++) for (const lines of [0, 4]) {
    const t = hold(desk({ bars, lines, left: 150, right: 100, past: bars[200 + 43 * k]?.t ?? 0, now: k % 2 ? 160 : 0 }))
    Object.assign(t.hand, { isShown: true, isExact: true, fit: { lo: 0, hi: 1, at: 0 } })
    D.fitView(t.hand, t.now)
    // A line's values are handed over a six-thousandth of the range apart.
    near(t.hand.fit.lo, t.hand.geo.lo, (t.hand.geo.hi - t.hand.geo.lo) * 5e-4)
    near(t.hand.fit.hi, t.hand.geo.hi, (t.hand.geo.hi - t.hand.geo.lo) * 5e-4)
    const only = D.fitPrice(t.hand.bars, ...D.inView(t.hand.bars.length, D.edgeNow(t.hand), t.hand.across), {})
    if (lines > 0 && only.hi - only.lo < (t.hand.fit.hi - t.hand.fit.lo) * 0.999) wider++
  }
  expect(wider).toBeGreaterThan(3)
})

test('what the picture makes room for beside its lines counts in the moving chart too, while it is in view', () => {
  const bars = walk(900)
  const [a, b] = [bars[600] as Bar, bars[604] as Bar]
  const seen = bars.slice(520, 621)
  const [lo, hi] = [Math.min(...seen.map(c => c.l)), Math.max(...seen.map(c => c.h))]
  const fitOf = (past: number, p: number, all?: true) => {
    const t = hold(desk({ bars, lines: 0, past: bars[past]?.t ?? 0 }), { flat: [], fits: [{ t: a.t, to: b.t, p: [p], ...(all ? { all } : {}) }] })
    Object.assign(t.hand, { isShown: true, isExact: true, fit: { lo: 0, hi: 1, at: 0 } })
    D.fitView(t.hand, t.now)
    return t.hand.fit.hi
  }
  const plain = fitOf(620, hi)
  expect(fitOf(620, hi + (hi - lo) * 0.2)).toBeGreaterThan(plain)
  // Far away it does not count, unless it is the paths ahead; out of view nothing does.
  expect(fitOf(620, hi + (hi - lo) * 2)).toBe(plain)
  expect(fitOf(620, hi + (hi - lo) * 2, true)).toBeGreaterThan(plain)
  expect(fitOf(800, hi + (hi - lo) * 0.2)).toBe(fitOf(800, hi))
})

test('a wider price scale under the hand: every candle keeps its width and its place, and the picture of that very place is taken', () => {
  const t = hold(desk({ past: walk(3000)[2000]?.t ?? 0 }))
  t.down(50)
  for (let x = 50; x <= 60; x++) t.move(x)
  const [was, wide] = [t.under(60), D.barCols(t.hand, S)]
  t.d = { ...t.d, scale: 78, across: (100 * 722) / 728 }
  t.feed()
  near(t.under(60), was, 1e-6)
  near(D.barCols(t.hand, S), wide, 1e-6)
  t.move(61)
  near(t.under(61), was, 1e-3)
  // The hand rests: its place is told once, and with the picture of it there its own candles go.
  t.run(200)
  const told = t.settles()
  expect(told.length).toBe(1)
  t.obey(told[0] as Settle)
  t.run(400)
  expect(t.settles().length).toBe(1)
  expect(t.hand.isShown).toBe(false)
})

test('the candles stand where the picture has them', () => {
  const bars = walk(400)
  const svg = deskSvgAt(input(bars), '1h', 'BTC', null, 'no-hover')
  const s = scaleOf(svg, 1000)
  const wicks = [...svg.matchAll(/M([\d.]+) ([\d.]+)V([\d.]+)/g)].map(m => [Number(m[1]), Number(m[2]), Number(m[3])] as const).filter(w => w[2] <= s.foot && w[2] - w[1] < s.foot - s.top).sort((a, b) => a[0] - b[0])
  const across = 728 / 7
  const d = desk({ bars, across, lines: 0 })
  const f = feedOf(d)
  const geo = { ...(f.geo as D.Geo), top: s.top, foot: s.foot, h: 440, lo: s.lo, hi: s.hi }
  const hand = D.newHand()
  D.takeFeed(hand, { ...f, geo }, 0)
  hand.isShown = true
  const size = { cols: 800, rows: 440 }
  const block = D.buildBlock(hand, size, 0)
  const mine = block.price.strips.flatMap(D.rectsOf).filter(r => Math.abs(r.w - 1) < 2e-3 && (r.ink === '#26a69a' || r.ink === '#ef5350')).filter(r => r.x >= 0)
  expect(wicks.length).toBe(104)
  const last = mine.slice(-104)
  wicks.forEach((w, i) => {
    near(w[0], (last[i] as D.Rect).x + 0.5, 0.06)
    near(w[1], (last[i] as D.Rect).y, 0.2)
  })
})

test('the scale is fitted anew at once when a candle would be cut off, else rarely: not under 2%, and not twice in 120 ms', () => {
  const has = { lo: 100, hi: 200, at: 1000 }
  expect(D.fitDue(has, { lo: 100.5, hi: 201 }, { lo: 110, hi: 190 }, 5000)).toBe('no')
  expect(D.fitDue(has, { lo: 110, hi: 190 }, { lo: 115, hi: 185 }, 1050)).toBe('later')
  expect(D.fitDue(has, { lo: 110, hi: 190 }, { lo: 115, hi: 185 }, 1130)).toBe('now')
  expect(D.fitDue(has, { lo: 99, hi: 200 }, { lo: 99.5, hi: 190 }, 1001)).toBe('now')
  // In a long drag no candle in view is ever cut off, and most moves keep the scale.
  const t = hold(desk({ past: walk(3000)[1500]?.t ?? 0 }))
  t.down(10)
  let fits = 0
  for (let x = 11; x < 300; x++) {
    const was = t.hand.fit.at
    t.move(x)
    if (t.hand.fit.at !== was) fits++
    const seen = D.candleSpan(t.hand.bars, ...D.inView(t.hand.bars.length, D.edgeNow(t.hand), t.hand.across)) as D.Span
    expect(seen.lo >= t.hand.fit.lo && seen.hi <= t.hand.fit.hi).toBe(true)
  }
  expect(fits).toBeLessThan(80)
})

test('the range counts in the scale and stands at its own width as long as the newest candle is in view, cut off at the price scale', () => {
  const t = hold(desk({ now: 160 }))
  const bands = (b: D.Block) => b.price.rects.filter(r => r.ink === '#1f2a42')
  t.down(50).move(60)
  let b = D.buildBlock(t.hand, S, 0)
  expect(bands(b).length).toBe(12)
  near(bands(b).reduce((s, r) => s + r.w, 0), (160 / 800) * 104, 0.2)
  expect(D.isNewestSeen(t.hand)).toBe(true)
  t.move(200)
  expect(D.isNewestSeen(t.hand)).toBe(false)
  b = D.buildBlock(t.hand, S, 0)
  expect(bands(b).every(r => r.x >= (728 / 800) * 104)).toBe(true)
  expect(D.frameOf(t.hand, S).words.some(w => w.text.includes('PAST'))).toBe(true)
})

test('flat candles, a very cheap coin and a very dear one: a scale, labels that keep off each other, and an end', () => {
  for (const price of [0.0000012345, 1, 97_000]) for (const isFlat of [true, false]) {
    const digits = Math.max(0, 9 - Math.floor(Math.log10(price)))
    const bars = isFlat ? walk(3000).map(b => ({ ...b, o: price, h: price, l: price, c: price })) : walk(3000, { price, digits: Math.min(12, digits) })
    const t = hold(desk({ bars, now: 160 }))
    t.down(40).move(60)
    expect(t.hand.fit.hi).toBeGreaterThan(t.hand.fit.lo)
    const { words } = D.frameOf(t.hand, S)
    const tags = words.filter(w => w.x > D.areaCols(t.hand, S) && !w.text.includes('PAST')).map(w => w.y).sort((a, b) => a - b)
    expect(tags.length).toBeGreaterThan(isFlat ? 0 : 3)
    expect(tags.every((y, i) => i === 0 || y - (tags[i - 1] as number) >= 0.98)).toBe(true)
    expect(D.blockCost(D.buildBlock(t.hand, S, 9000))).toBeLessThan(D.MAX_CHARS)
  }
})

// ---- What fits ------------------------------------------------------------------------------------------------------------

test('whatever is asked, the cells stay under the limit, and things go in this order: spare, volume, the lines\' fineness, lines, bodies', () => {
  const rnd = dice(11)
  for (let k = 0; k < 4000; k++) {
    const most = Math.floor(40 + rnd() * 860)
    const ways = Array.from({ length: Math.floor(rnd() * 9) }, () => (rnd() > 0.8 ? null : rnd() * 9))
    const [bars, isNarrow, isLean] = [2 + rnd() * 398, rnd() > 0.5, rnd() > 0.7]
    const p = D.blockPlan(bars, ways, rnd() > 0.3, most, isNarrow, isLean)
    expect(p.cells).toBeLessThanOrEqual(most)
    if (p.lines < ways.length || !p.bodies || p.step > D.STEP_GOOD) expect(p.volume).toBe(false)
    if (p.step > D.STEP_GOOD + 1e-9 && ways.length > 0 && !isLean) expect(p.spare).toBeLessThanOrEqual(Math.max(8, bars * 0.1) + 1)
    expect(p.step).toBeGreaterThanOrEqual(D.STEP_LEAST)
  }
  const at = (bars: number, lines: number) => { const p = D.blockPlan(bars, Array.from({ length: lines }, () => 2), true, 600); return [p.volume, p.lines, p.step < 2.5 ? 'fine' : 'coarse', p.bodies] }
  expect(at(60, 1)).toEqual([true, 1, 'fine', true])
  expect(at(104, 1)).toEqual([true, 1, 'fine', true])
  expect(at(90, 3)).toEqual([false, 3, 'fine', true])
  expect(at(104, 3)).toEqual([false, 3, 'coarse', true])
  expect(at(104, 6)).toEqual([false, 5, 'coarse', true])
  expect(at(200, 6)).toEqual([false, 0, 'fine', true])
  expect(at(300, 6)).toEqual([false, 1, 'coarse', false])
  expect(at(500, 6)).toEqual([false, 0, 'coarse', false])
  // Narrow candles lose their bodies before a line goes, wide ones never.
  expect([true, false].map(narrow => { const p = D.blockPlan(200, [2, 2], true, 640, narrow); return [p.bodies, p.lines] })).toEqual([[false, 2], [true, 1]])
})

test('boxes side by side stand as true at the end of the strip as at its start', () => {
  const s = D.stripOf(3.3333, 0.0777, Array.from({ length: 420 }, (_, k) => ({ w: 0.2611111, y: 1, h: k % 7 === 3 ? 0 : 2, ink: '#fff' })))
  const r = D.rectsOf(s)
  expect(r.length).toBe(360)
  near((r.at(-1) as D.Rect).x, 3.3333 + 419 * 0.2611111, 1e-3)
  expect(s.w).toBeGreaterThan(420 * 0.2611)
})

test('a line keeps to its values: each step holds the way it covers, a hole stays a hole, nothing leaves its pane', () => {
  const rnd = dice(5)
  let y = 10
  const ys: (number | null)[] = Array.from({ length: 200 }, (_, i) => { y += (rnd() - 0.5) * 1.6; return i >= 60 && i < 70 ? null : y })
  let was = Infinity
  for (const q of [0.05, 0.1, 0.25]) {
    const cells = D.lineCells(ys, 0.9, 7, q, 0.1, 2, 18, '#fff')
    near(cells.reduce((sum, c) => sum + c.w, 0), 199 * 0.9, 1e-6)
    expect(cells.length).toBeLessThan(was)
    was = cells.length
    const boxes = D.rectsOf(D.stripOf(0, 0, cells))
    expect(boxes.every(b => b.y >= 1.99 && b.y + b.h <= 18.01)).toBe(true)
    ys.forEach((v, i) => {
      const x = i * 0.9
      const here = boxes.filter(b => b.x <= x + 1e-3 && b.x + b.w >= x - 1e-3)
      if (i > 60 && i < 69) expect(here.length).toBe(0)
      if (v === null || v < 2 || v > 18 || i === 59 || i === 70) return
      expect(here.some(b => b.y - q <= v && b.y + b.h + q >= v)).toBe(true)
    })
  }
  // A flat line is one box, however long.
  expect(D.lineCells(Array.from({ length: 300 }, () => 5), 0.9, 7, 0.05, 0.1, 2, 18, '#fff').length).toBe(1)
})

test('a block is made anew only when it has to be: another width, scale or candles, or the view runs over its end', () => {
  const t = hold(desk({ past: walk(3000)[1500]?.t ?? 0 }))
  t.down(10).move(12)
  let block = D.buildBlock(t.hand, S, 9000)
  let made = 0
  for (let x = 13; x < 150; x++) {
    t.move(x)
    if (D.isBlockOld(block, t.hand, S)) { block = D.buildBlock(t.hand, S, 9000); made++ }
    const [i, j] = D.inView(t.hand.bars.length, D.edgeNow(t.hand), t.hand.across)
    expect(block.from <= i && block.to >= j).toBe(true)
    // Moved by its box alone, a candle is where a new block would have it.
    near((i - (block.edge - t.hand.across)) * D.barCols(t.hand, S) + D.blockShift(block, t.hand, S)[0], (i - (D.edgeNow(t.hand) - t.hand.across)) * D.barCols(t.hand, S), 0.006)
  }
  expect(made).toBeLessThan(30)
})

test('a zoom, which makes every drawing anew, takes a fifth fewer characters than a pull', () => {
  const cost = (mode: Hand['mode'], lines: number) => {
    const t = hold(desk({ across: 90, lines, past: walk(3000)[2000]?.t ?? 0 }))
    Object.assign(t.hand, { mode, isShown: true })
    D.fitView(t.hand, t.now)
    const b = D.buildBlock(t.hand, S, 4000)
    expect(b.plan.lines).toBe(lines)
    return 4000 + D.blockCost(b)
  }
  for (const lines of [1, 3]) for (const mode of ['zoom', 'axis', 'price'] as const) expect(cost(mode, lines)).toBeLessThan(cost('move', lines) * 0.83)
})

test('zoomed out as far as it goes with six lines and volume the drawing stays under its limit', () => {
  for (const cols of [55, 104, 138]) for (const across of [100, 200, 300, 400]) {
    const w = Math.round(cols * 7.7)
    const t = hold(desk({ across, lines: 4, lows: ['RSI', 'MACD'], w, now: 160, h: 600 }))
    const size = { cols, rows: 30 }
    t.hand.isShown = true
    D.fitView(t.hand, t.now)
    const f = D.frameOf(t.hand, size)
    const b = D.buildBlock(t.hand, size, D.costOf(f.rects, f.words))
    expect(D.costOf(f.rects, f.words) + D.blockCost(b) + D.OVER_CHARS).toBeLessThanOrEqual((b.plan.volume ? D.MOST_CHARS : D.MAX_CHARS) + D.CELL_CHARS)
    expect(b.price.strips.flatMap(D.rectsOf).length).toBeGreaterThan(cols === 55 ? 90 : across * 0.7)
    // A zoom draws everything anew at each step: fewer characters, as long as no line goes for them.
    t.hand.mode = 'zoom'
    const z = D.buildBlock(t.hand, size, D.costOf(f.rects, f.words))
    expect(z.plan.lines).toBeGreaterThanOrEqual(b.plan.lines)
    if (across === 100 && cols < 138) expect(D.costOf(f.rects, f.words) + D.blockCost(z)).toBeLessThan(75_000)
    t.hand.mode = 'rest'
    // The hooks may ask for smaller drawings.
    if (cols === 104 && across < 200) expect(b.plan.lines).toBe(t.hand.feed.lines?.length ?? 0)
    t.hand.feed.lines = []
    t.hand.feed.most = 10_000
    const c = D.buildBlock(t.hand, size, D.costOf(f.rects, f.words))
    expect(D.costOf(f.rects, f.words) + D.blockCost(c) + D.OVER_CHARS).toBeLessThanOrEqual(D.LEAST_CHARS + D.CELL_CHARS)
  }
})

// ---- The cross and the words ------------------------------------------------------------------------------------------------

test('the cross: on the middle of the candle under the mouse, the price at its height, no prices where there is no candle yet', () => {
  const t = hold(desk({ now: 160 }))
  t.poke({ type: 'move', at: [30.2, 9] })
  const c = D.crossAt(t.hand, S) as { i: number; x: number; t: number; price: number }
  expect(Math.abs(c.x - 30.2)).toBeLessThanOrEqual(D.barCols(t.hand, S) / 2 + 0.01)
  const share = ((9 / 22) * 440 - 28) / (t.hand.geo.foot - 28)
  near(c.price, t.hand.geo.hi - share * (t.hand.geo.hi - t.hand.geo.lo), 1e-6)
  const head = D.headOf(t.hand, S)
  const b = t.hand.bars[c.i] as Bar
  expect(head[0]?.[0]?.text).toContain(`Open ${fmtPrice(b.o)}  High ${fmtPrice(b.h)}  Low ${fmtPrice(b.l)}  Close ${fmtPrice(b.c)}`)
  expect(head[0]?.[0]?.text).toContain(fmtTime(b.t, '1h'))
  // The line's value goes on in the same row while there is room.
  expect(head[0]?.[1]?.text).toContain('SMA 20 ')
  // In the range right of the newest candle: the time that candle will have, and no prices.
  t.poke({ type: 'move', at: [88, 9] })
  const ahead = D.crossAt(t.hand, S) as { i: number; t: number }
  expect(ahead.t).toBeGreaterThan((t.d.bars[2999] as Bar).t)
  expect(D.headOf(t.hand, S)).toEqual([])
  // On a narrow chart the short form, whole.
  const narrow = hold(desk({ w: 420, across: 50 }))
  narrow.hand.hover = { x: 20, y: 9 }
  const text = D.headOf(narrow.hand, { cols: 55, rows: 22 })[0]?.[0]?.text ?? ''
  expect(text.length).toBeLessThanOrEqual(45)
  expect(/^\d+ \w+ \d\d:\d\d O[\d,]+ H[\d,]+ L[\d,]+ C[\d,]+$/.test(text) || /^\d+ \w+ \d\d:\d\d C[\d,]+$/.test(text)).toBe(true)
})

test('one name for all lines of an indicator: a Supertrend says the side it is on, never a gap', () => {
  const t = hold(desk())
  const [name, ink] = ['Supertrend 10 3', ['#0f0', '#f0f']]
  const old = t.hand.feed.lines ?? []
  t.hand.feed.lines = ink.map(k => ({ ...(old[0] as NonNullable<Feed['lines']>[number]), name, ink: k }))
  t.hand.hover = { x: 30, y: 9 }
  const i = (D.crossAt(t.hand, S) as { i: number }).i
  const say = (x: (number | null)[]) => {
    ;(t.hand.bars[i] as { x: (number | null)[] }).x = x
    return D.headOf(t.hand, S).flat().find(w => w.text.startsWith(name))
  }
  expect(say([null, 61_757])).toEqual({ text: `${name} 61,757`, ink: '#f0f' })
  expect(say([61_757, null])).toEqual({ text: `${name} 61,757`, ink: '#0f0' })
  expect(say([60_001, 60_002])?.text).toBe(`${name} 60,001 · 60,002`)
  expect(say([null, null])?.text).toBe(`${name} …`)
})

test('a trade the mouse is on says how it went', () => {
  const t = hold(desk())
  const k = t.hand.bars.findIndex(b => b.t === (t.hand.feed.trades?.at(-1)?.t ?? 0)) + 2
  t.hand.hover = { x: (k + 0.5 - (D.edgeNow(t.hand) - t.hand.across)) * D.barCols(t.hand, S), y: 9 }
  expect(D.headOf(t.hand, S).flat().some(w => w.text.includes('won 1.2%'))).toBe(true)
  // On a narrow chart whole parts of it, never half a word.
  t.hand.feed.trades = (t.hand.feed.trades ?? []).map(x => ({ ...x, say: 'Trade 109 · Lost 1.1% · closed at the stop' }))
  const said = (cols: number) => {
    const s = { cols, rows: 22 }
    t.hand.hover = { x: (k + 0.5 - (D.edgeNow(t.hand) - t.hand.across)) * D.barCols(t.hand, s), y: 9 }
    return D.headOf(t.hand, s).flat().find(w => w.text.startsWith('Trade'))?.text
  }
  expect([said(52), said(46), said(24)]).toEqual(['Trade 109 · Lost 1.1% · closed at the stop', 'Trade 109 · Lost 1.1%', 'Trade 109'])
})

test('the words are the picture\'s own: prices, times, price and date labels', () => {
  const rnd = dice(3)
  for (let k = 0; k < 400; k++) {
    const p = (rnd() - 0.2) * 10 ** (rnd() * 14 - 8)
    expect(D.priceWords(p)).toBe(fmtPrice(p))
    const [lo, hi] = [p, p + Math.abs(p) * rnd() + 1e-9]
    const ticks = D.priceTicks(lo, hi, 5 + (k % 5))
    expect(ticks).toEqual(niceTicks(lo, hi, 5 + (k % 5)))
    for (const v of ticks) expect(D.tickWords(v, (ticks[1] ?? hi) - (ticks[0] ?? lo))).toBe(fmtTick(v, (ticks[1] ?? hi) - (ticks[0] ?? lo)))
    const t = Date.UTC(2020, 0, 1) + Math.floor(rnd() * 3e11)
    expect(D.timeWords(t, false)).toBe(fmtTime(t, '1h'))
    expect(D.timeWords(t, true)).toBe(fmtTime(t, '1d'))
  }
  for (const step of [HOUR / 60, HOUR / 4, HOUR, 4 * HOUR, 24 * HOUR, 168 * HOUR]) for (const n of [20, 100, 400]) {
    const bars = walk(n, { step })
    expect(D.dateTicks(bars, 0, n - 1, 0, n - 1, 10, step >= 24 * HOUR).slice(-10).map(d => [d.i, d.isDay])).toEqual(timeTicks(bars, 10).map(d => [d.i, d.isDay]))
  }
  expect([D.crossWords(Date.UTC(2026, 11, 21, 7), false), D.crossWords(Date.UTC(2026, 11, 21), true)]).toEqual(["Mon 21 Dec '26  07:00", "Mon 21 Dec '26"])
  expect(D.dateTicks(walk(60), 0, 59, 0, 59, 10, false).map(d => d.text).slice(0, 5)).toEqual(['06:00', '12:00', '18:00', '3 Mar', '06:00'])
})

// ---- Found by random lives (23 December): each of these went wrong once ------------------------------------------------

test('a picture still on its way never takes back a later press: Auto, Now, and − followed by +', () => {
  const past = walk(3000)[2000]?.t ?? 0
  const corner = (t: ReturnType<typeof hold>, k: number) => { const c = D.cornerOf(t.hand, S)[k] as { x: number; y: number }; t.down(c.x + 1, c.y + 0.5).up(c.x + 1, c.y + 0.5) }
  // Prices pulled free and let go; Auto before that picture is there.
  const t = hold(desk({ past }))
  t.down(98, 8).move(98, 14).up(98, 14).run(64)
  const first = t.settles()[0] as Settle
  expect(first.lo === null).toBe(false)
  t.down(98, 21.5).up(98, 21.5).run(64)
  expect(t.hand.free).toBeNull()
  expect(t.settles().length).toBe(2)
  t.obey(first).run(400)
  expect([t.hand.isShown, t.hand.free]).toEqual([true, null])
  t.obey(t.settles().at(-1) as Settle).run(400)
  expect([t.hand.mode, t.hand.free, t.d.lo]).toEqual(['rest', null, null])
  // Away from Now and back by the word, before the picture of the pull is there.
  const u = hold(desk())
  u.down(40).move(80).up(80).run(64)
  corner(u, 2)
  u.run(700)
  expect(u.settles().map(m => m.isNow)).toEqual([false, true])
  u.obey(u.settles()[0] as Settle).run(400)
  expect([u.hand.isShown, u.hand.isAtNow]).toEqual([true, true])
  u.obey(u.settles().at(-1) as Settle).run(400)
  expect([u.hand.mode, u.hand.isAtNow, u.d.past]).toEqual(['rest', true, null])
  // One step out and one in: the old width again, and it stays.
  const w = hold(desk({ past }))
  corner(w, 0)
  w.run(700)
  corner(w, 1)
  w.run(420)
  const seen = w.settles().filter((m, i, all) => i === 0 || m.n !== all[i - 1]?.n)
  expect(seen.map(m => Math.round(m.bars))).toEqual([125, 100])
  w.obey(seen[0] as Settle).obey(seen[1] as Settle).run(400)
  near(w.hand.across, 100, 0.06)
})

test('an answer about another chart changes nothing of the one that is here now', () => {
  const t = hold(desk())
  t.d = { ...t.d, id: 'ETH|1h', bars: walk(400, { seed: 3, price: 3000 }) }
  t.feed()
  const held = t.hand.bars.map(b => b.c)
  const late = feedOf(desk({ past: walk(3000)[900]?.t ?? 0 }))
  D.takeFeed(t.hand, { v: 1, f: -9, id: 'BTC|1h', seq: 1, shown: 0, part: true, q: 1, ...(late.cut ? { cut: late.cut } : {}), lines: late.lines ?? [], older: 'more' }, t.now)
  expect([t.hand.feed.id, D.isReady(t.hand), t.hand.bars.length]).toEqual(['ETH|1h', true, held.length])
  expect(t.hand.bars.map(b => b.c)).toEqual(held)
})

test('the picture at Now is not taken for the end of an older run of candles: the newest ones are asked for first', () => {
  const all = walk(9000)
  const t = hold(desk({ bars: all, past: all[4000]?.t ?? 0, left: 300, right: 100 }))
  // Now pressed far back; the redraw brings the newest two only.
  const c = D.cornerOf(t.hand, S)[2] as { x: number; y: number }
  t.down(c.x + 1, c.y + 0.5).up(c.x + 1, c.y + 0.5).run(64)
  t.d = { ...t.d, tail: 2 }
  t.obey(t.settles()[0] as Settle).run(64)
  expect([t.hand.mode, t.hand.isShown, D.isReady(t.hand)]).toEqual(['rest', false, false])
  expect(t.posts.filter(p => p.k === 'more').map(p => (p as { end: number }).end)).toEqual([all[8999]?.t])
  t.d = { ...t.d, tail: undefined } as Desk
  t.feed({ part: true, q: t.hand.q })
  expect([D.isReady(t.hand), t.hand.bars.at(-1)?.t]).toEqual([true, all[8999]?.t])
})

test('the chart is never dead: with more room than candles across, and for a hand that rests while older candles are still missing', () => {
  // The AI zoomed in with room set by the hand: no candle in view, but it can be pulled.
  const t = hold(desk({ gap: 24, across: 20 }))
  expect(D.isReady(t.hand)).toBe(true)
  t.down(40).move(60)
  expect(t.hand.mode).toBe('move')
  // 300 candles held, 364 across, older ones not read yet: the hand rests, gets the picture, and goes on.
  const u = hold(desk({ bars: walk(900), held: 300, across: 364 }), { older: 'loading' })
  expect(D.isReady(u.hand)).toBe(true)
  u.down(40).move(36)
  u.feed({ older: 'more' })
  u.hand.isShown = false
  u.move(60)
  near(u.hand.grab?.lastX ?? 0, 60)
  u.up(60)
  expect(u.hand.press).toBeNull()
})

test('after a clock that was set back a new module\'s first word still counts', () => {
  const t = hold(desk({ shown: 9_000_000 }))
  t.down(40).move(80).up(80).run(64)
  const m = t.settles()[0] as Settle
  expect(D.takesSettle(m, { seq: t.d.seq, shown: t.d.shown })).toBe(true)
})

test('the pane changes in a pull: a lower pane comes, other rows, another width, more candles on the left', () => {
  const past = walk(3000)[2000]?.t ?? 0
  // Another lower edge of the prices: the block is made anew, else the candles stand off their prices.
  const t = hold(desk({ past }))
  t.down(40).move(60)
  const block = D.buildBlock(t.hand, S, 9000)
  t.hand.geo = { ...t.hand.geo, foot: t.hand.geo.foot - 70 }
  expect(D.isBlockOld(block, t.hand, S)).toBe(true)
  // Another height only: not a hair is lost sideways.
  const u = hold(desk({ past }))
  u.down(40).move(50)
  const held = u.timeUnder(50)
  u.d = { ...u.d, h: 400 }
  u.feed()
  u.move(62)
  near(u.timeUnder(62), held, 1)
  // The dates pulled out over the oldest candle held: once older ones are here the date is under the hand again.
  const w = hold(desk({ past, left: 100, right: 50 }))
  w.down(40, 21.5)
  const date = w.timeUnder(40 + 5 / (800 / 104))
  w.move(72, 21.5)
  expect(Math.abs(w.timeUnder(72) - date)).toBeGreaterThan(HOUR)
  w.d = { ...w.d, left: 900 }
  w.feed()
  near(w.timeUnder(72), date, HOUR * 1e-3)
  // Another width: the pull of the dates goes on from there.
  const v = hold(desk({ past }))
  v.down(40, 21.5).move(30, 21.5)
  const across = v.hand.across
  v.d = { ...v.d, w: 1200 }
  v.feed()
  v.move(29, 21.5)
  near(v.hand.across, across, 1)
})

test('for the hooks: a short redraw begins at the candle that was the newest last time, and room is never wider than the hand may make it', () => {
  const bars = walk(100)
  const t = (i: number) => bars[i]?.t ?? 0
  const sent = D.sentAfter(null, 'a', { from: t(20), to: t(99) }, t(95), true)
  expect(sent).toEqual({ key: 'a', from: t(20), to: t(95) })
  expect([D.tailOf({ ...sent, to: t(99) }, bars), D.tailOf({ ...sent, to: t(98) }, bars), D.tailOf(sent, bars), D.tailOf({ ...sent, to: 0 }, bars)]).toEqual([2, 2, 5, 100])
  expect(D.sentAfter(sent, 'a', { from: t(94), to: t(99) }, t(99), false)).toEqual({ key: 'a', from: t(20), to: t(99) })
  // All around a place far back, which does not reach the newest: that one is still owed its close.
  expect(D.sentAfter(sent, 'a', { from: t(2), to: t(40) }, t(99), true)).toEqual({ key: 'a', from: t(2), to: t(95) })
  expect(D.sentAfter(sent, 'b', { from: t(2), to: t(40) }, t(99), true)).toEqual({ key: 'b', from: t(2), to: t(99) })
  expect([D.roomFor(null, 9, 0), D.roomFor(12, 9, 0), D.roomFor(12, 100, 0), D.roomFor(30, 100, 0.28), D.roomFor(-0.4, 9, 0)]).toEqual([null, 2.25, 12, 28.000000000000004, -0.4])
})

test('when not all lines fit, an indicator stays or goes as a whole, no pane under the price is emptied for a fourth one over it, and bodies go first', () => {
  const l = (name: string, pane: 0 | 1 | 2, still = false) => ({ name, pane, ...(still ? { still: true as const } : {}) })
  const six = [l('EMA 20', 0), l('EMA 50', 0), l('EMA 200', 0), l('BB', 0), l('BB', 0), l('BB', 0), l('RSI', 1), l('MACD', 2), l('MACD', 2), l('MACD', 2)]
  expect(D.lineGroups(six)).toEqual([[0], [6], [1], [2], [7, 8, 9], [3, 4, 5]])
  // One of a band that was sent for its view only: the band stays away while the chart moves.
  expect(D.lineGroups([l('BB', 0), l('BB', 0, true), l('EMA 20', 0)])).toEqual([[2]])
  expect(D.lineGroups([])).toEqual([])
  // Three averages and a band of three: all of the band or nothing of it.
  const seen = new Set<number>()
  for (const across of [60, 80, 100, 120, 140, 170, 200, 240]) {
    const t = hold(desk({ w: 1064, h: 640, across, lines: 6, past: walk(3000)[2000]?.t ?? 0 }))
    t.hand.feed.lines = (t.hand.feed.lines ?? []).map((l, k) => (k > 2 ? { ...l, name: 'BB' } : l))
    t.hand.isShown = true
    t.hand.mode = 'move'
    seen.add(D.buildBlock(t.hand, { cols: 141, rows: 32 }, 9000).plan.lines)
  }
  expect([...seen].filter(n => ![0, 1, 2, 3, 6].includes(n))).toEqual([])
  expect(seen.has(6) && seen.has(3)).toBe(true)
  // Three averages, the RSI and MACD's bars with 240 candles on 1,400 px: before, none of the lines was left.
  for (const [w, across, least] of [[1400, 240, 3], [1064, 160, 5], [1064, 110, 4]] as const) {
    const size = { cols: Math.round(w / 7.55), rows: 32 }
    const t = hold(desk({ w, h: 640, across, lines: 3, lows: ['RSI', 'MACD'], past: walk(3000)[2000]?.t ?? 0 }))
    D.poke(t.hand, { type: 'down', x: 20, y: 8, fine: { x: 20, y: 8 }, button: 'left' }, size, t.now)
    D.poke(t.hand, { type: 'move', x: 30, y: 8, fine: { x: 30, y: 8 }, button: 'left' }, size, t.now + 16)
    const f = D.frameOf(t.hand, size)
    const b = D.buildBlock(t.hand, size, D.costOf(f.rects, f.words))
    expect(b.plan.lines).toBeGreaterThanOrEqual(least)
    expect(D.costOf(f.rects, f.words) + D.blockCost(b) + D.OVER_CHARS).toBeLessThanOrEqual(D.MAX_CHARS + D.CELL_CHARS)
    // The RSI is there each time.
    expect(b.flat.lines.length).toBeGreaterThanOrEqual(1)
  }
})

test('an answer made before the last redraw and coming after it puts no old close back, and takes no newer candle away', () => {
  const all = walk(400)
  const was = all.slice(0, 399)
  const forming = was[398] as Bar
  const later = { ...forming, c: forming.c + 40, h: Math.max(forming.h, forming.c + 40) }
  const close = (h: Hand, t: number) => h.bars.find(b => b.t === t)?.c
  const t = hold(desk({ bars: was, lines: 1 }))
  // Made now; the candle goes on, a redraw brings it, and only then the answer comes.
  const answer = { ...feedOf(t.d), part: true as const, q: t.hand.q, f: -900 }
  t.d = { ...t.d, bars: [...was.slice(0, 398), later] }
  t.feed()
  expect(close(t.hand, forming.t)).toBe(later.c)
  const line = t.hand.bars[398]?.x[0]
  D.takeFeed(t.hand, answer, t.now)
  expect(close(t.hand, forming.t)).toBe(later.c)
  expect(t.hand.bars[398]?.x[0]).toBe(line)
  // The same with a new candle since: the one before keeps its real close, and the newest stays the newest.
  t.d = { ...t.d, bars: [...was.slice(0, 398), later, all[399] as Bar] }
  t.feed()
  D.takeFeed(t.hand, { ...answer, f: -901 }, t.now)
  expect([close(t.hand, forming.t), t.hand.feed.newest, t.hand.bars.length]).toEqual([later.c, all[399]?.t, 400])
  // An answer that knows more than the last redraw is taken whole.
  const u = hold(desk({ bars: was, lines: 1 }))
  D.takeFeed(u.hand, { ...feedOf({ ...u.d, bars: [...was.slice(0, 398), later, all[399] as Bar] }), part: true, q: u.hand.q, f: -902 }, u.now)
  expect([close(u.hand, forming.t), u.hand.bars.length]).toEqual([later.c, 400])
})

test('with room right of the newest candle, the next one after a hole stands beside it: nothing jumps by the hole under the hand', () => {
  const bars = walk(400, { gap: 398, gapSteps: 7 })
  // Let go with room there, the picture still on its way; and a pull that began with room there.
  for (const isPull of [false, true]) {
    const t = hold(desk({ bars: bars.slice(0, 399), across: 100, ...(isPull ? { gap: 8 } : {}) }))
    t.down(60).move(54)
    if (!isPull) t.up(54)
    const [side, last] = [D.edgeNow(t.hand), t.hand.bars.length]
    expect(side).toBeGreaterThan(last + 1)
    t.d = { ...t.d, bars }
    t.feed()
    expect(t.hand.bars.length).toBe(last + 1)
    near(D.edgeNow(t.hand), side, 1e-6)
    if (isPull) near(D.edgeNow(t.move(52).hand), side + 2 / D.barCols(t.hand, S), 1e-6)
  }
  // The same while minus is still zooming, and while the chart glides to its place.
  for (const way of ['zoom', 'glide'] as const) {
    const run = (from: Bar[], to: Bar[]) => {
      const t = hold(desk({ bars: from, across: 100, gap: 8 }))
      if (way === 'zoom') { const c = D.cornerOf(t.hand, S)[0]; t.move(50, 8).down((c?.x ?? 0) + 1, (c?.y ?? 0) + 0.5) }
      else t.down(60).move(20).up(20)
      if (way === 'glide') t.hand.glide = { t: t.now, ms: 400, to: D.placeOf(t.hand.bars, HOUR, D.edgeNow(t.hand) - 3), gap: 3 }
      expect(way === 'zoom' ? t.hand.zoom : t.hand.glide).not.toBe(null)
      t.run(48)
      t.d = { ...t.d, bars: to }
      t.feed().run(64)
      return D.edgeNow(t.hand)
    }
    const whole = walk(400)
    near(run(bars.slice(0, 399), bars), run(whole.slice(0, 399), whole), 1e-6)
  }
})

test('other rows in the middle of a pull: the prices are taken hold of anew, they do not jump', () => {
  const t = hold(desk({ past: walk(3000)[2000]?.t ?? 0 }))
  t.down(60, 6).move(58, 8).move(56, 14)
  expect(t.hand.free).not.toBe(null)
  const more = { cols: S.cols, rows: 30 }
  const move = (y: number) => { t.now += 16; D.poke(t.hand, { type: 'move', x: 56, y: Math.floor(y), fine: { x: 56, y }, button: 'left' }, more, t.now); D.fitView(t.hand, t.now) }
  const fit = { ...t.hand.fit }
  move(14)
  near(t.hand.fit.lo, fit.lo, (fit.hi - fit.lo) * 1e-9)
  near(t.hand.fit.hi, fit.hi, (fit.hi - fit.lo) * 1e-9)
  // From there on one row is one of the new ones.
  move(15)
  const { geo } = t.hand
  near(t.hand.fit.hi - fit.hi, ((geo.h / more.rows) / (geo.foot - geo.top)) * (fit.hi - fit.lo), (fit.hi - fit.lo) * 1e-9)
})

test('a redraw that was never drawn here: the candle that closed in between is asked for, once, and gets its real close', () => {
  const all = walk(403)
  const forming = all[400] as Bar
  const early = { ...forming, c: forming.c - 60, l: Math.min(forming.l, forming.c - 60) }
  const close = (h: Hand) => h.bars.find(b => b.t === forming.t)?.c
  const t = hold(desk({ bars: [...all.slice(0, 400), early], lines: 1 }))
  // Nothing lost: a short redraw begins at that candle, and nothing is asked.
  const fine = hold(desk({ bars: [...all.slice(0, 400), early], lines: 1 }))
  fine.d = { ...fine.d, bars: all.slice(0, 402), tail: 2 }
  fine.feed().flush()
  expect([close(fine.hand), fine.hand.doubt, fine.posts.length]).toEqual([forming.c, null, 0])
  // Its short redraw was lost, the one after it begins a candle later.
  t.d = { ...t.d, bars: all.slice(0, 403), tail: 2 }
  t.feed().flush()
  expect([close(t.hand), t.hand.doubt]).toEqual([early.c, forming.t])
  const ask = t.posts.at(-1)
  expect(ask).toEqual({ k: 'more', id: t.d.id, q: t.hand.q, end: forming.t, bars: 100 })
  // An answer made before it closed proves nothing; the real one ends it, and nothing more is asked.
  const { tail: _, ...whole } = t.d
  D.takeFeed(t.hand, { ...feedOf({ ...whole, bars: [...all.slice(0, 400), early] }), part: true, q: t.hand.q, f: -910 }, t.now)
  expect([close(t.hand), t.hand.doubt]).toEqual([early.c, forming.t])
  D.takeFeed(t.hand, { ...feedOf(whole), part: true, q: t.hand.q, f: -911 }, t.now)
  expect([close(t.hand), t.hand.doubt, t.hand.bars.length]).toEqual([forming.c, null, 403])
  const count = t.posts.length
  t.feed().run(8000)
  t.feed().flush()
  expect(t.posts.length).toBe(count)
})

test('a pane made narrow while the chart moves: under a pixel a candle no box pushes the next one along', () => {
  let seen = 0
  for (const [w, across, n, most] of [[240, 180, 3000, 75_000], [310, 256, 3000, 96_000], [310, 256, 7, 96_000], [900, 400, 3000, 75_000]] as const) {
    const t = hold(desk({ bars: walk(n), w: 1064, h: 640, across, lines: 0, past: n > 100 ? walk(n)[2000]?.t ?? 0 : null }), { most })
    t.down(20).move(28)
    t.hand.geo = { ...t.hand.geo, w, right: w - 72 }
    const size = { cols: Math.round(w / 7.55), rows: 34 }
    const b = D.buildBlock(t.hand, size, 5000)
    const slot = D.barCols(t.hand, size)
    if (b.plan.bodies && slot * 7.55 < 1) seen++
    for (const s of b.price.strips) {
      expect(s.gap).toBeGreaterThanOrEqual(0)
      const last = s.cells.reduce((x, c) => x + c.w + s.gap, s.x) - s.gap - (s.cells.at(-1)?.w ?? 0) / 2
      near(last, (b.to + 0.5 - (D.edgeNow(t.hand) - t.hand.across)) * slot, 0.01)
    }
  }
  // Wicks and bodies under a pixel a candle: this is the case.
  expect(seen).toBeGreaterThanOrEqual(2)
})

test('a width no pane should show: the hooks keep it in the limits, and the drawing stays under the engine\'s size in any case', () => {
  // A narrow pane settled at 1.07 px a candle; wide again that were 1,121 candles.
  expect([D.pitchFor(1204, 1.074), D.pitchFor(404, 1.074), D.pitchFor(1204, 9), D.pitchFor(1204, 500), D.pitchFor(1204, 0)]).toEqual([3.01, 2, 9, 40, 0])
  for (const across of [380, 700, 1121, 2500]) for (const w of [476, 1276]) {
    const t = hold(desk({ bars: walk(3000), w: 1276, h: 600, across: 400, lines: 6, lows: ['RSI', 'MACD'] }))
    const size = { cols: Math.round(w / 7.55), rows: 30 }
    t.hand.geo = { ...t.hand.geo, w, right: w - 72 }
    t.hand.across = across
    for (const mode of ['move', 'zoom', 'land'] as const) {
      t.hand.mode = mode
      t.hand.isShown = true
      const f = D.frameOf(t.hand, size)
      const taken = D.costOf(f.rects, f.words)
      const b = D.buildBlock(t.hand, size, taken)
      expect(taken + D.blockCost(b) + D.OVER_CHARS).toBeLessThanOrEqual(D.MAX_CHARS + D.CELL_CHARS)
      // The newest candle in view is always there.
      expect(b.to).toBeGreaterThanOrEqual(D.inView(t.hand.bars.length, D.edgeNow(t.hand), across)[1])
      expect(b.to - b.from).toBeGreaterThan(300)
    }
  }
})

test('one pull so long that the newest candles are let go: holes among those shift nothing under the hand', () => {
  const bars = walk(5200, { gap: 5000, gapSteps: 24 })
  const t = hold(desk({ bars, past: bars[5100]?.t ?? 0, across: 400 }))
  let x = 20
  const has = () => t.side() - t.hand.across + x / D.barCols(t.hand, S)
  const answer = () => {
    const m = t.posts.at(-1)
    if (m?.k !== 'more' || t.hand.open?.q !== m.q) return
    D.takeFeed(t.hand, { ...feedOf({ ...t.d, past: m.end, gap: 0, across: m.bars }), part: true, q: m.q, f: -m.q }, t.now)
  }
  t.down(x)
  x = 26
  t.move(x)
  const from = has()
  const go = (by: number, n: number) => { for (let k = 0; k < n; k++) { x += by; t.move(x); answer() } }
  go(6, 90)
  // The place where the hand took hold is not held any more.
  expect(t.hand.bars.length).toBe(D.HELD_MAX)
  expect(t.hand.grab?.place.end ?? 0).toBeGreaterThan(t.hand.bars.at(-1)?.t ?? Infinity)
  near(has(), from, 1e-3)
  // And back again, with the newest coming in once more.
  go(-6, 85)
  near(has(), from, 1e-3)
})
