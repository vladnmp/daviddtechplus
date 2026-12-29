// The chart moved by hand, the hooks' side (the module that draws it while it moves: hooks/dragclient.tsx, its arithmetic:
// hooks/dragview.ts). Pure: what the desk remembers of the hand, what it hands the module at a redraw (feedOf), the words
// under the pickers, and the moves the member's AI asks for in words (moveOf), the same ones a hand can make.
import type { Candle, Fan, HandView, Mark } from '../types'
import { fanAt } from './forecast'
import type { Study } from './indicators'
import { priceOf } from './marks'
import { whenWords } from './reach'
import { tradeLine } from './svg'
import type { DrawnLine, PictureNumbers } from './svg'
import { ZOOM, barLimits, needsAll, packBars, packFeed, packLine, pitchFor, sentAfter, tailOf } from './dragview'
import type { Feed, Inks, PackedLine, Says, Sent } from './dragview'

/** The chart moves by hand. Off, the pane is the one with Earlier and Later everywhere. */
export const DRAG = true

/** Two presses on the dates: this many candles across. */
export const AUTO_ACROSS = 90

export const SAYS: Says = { now: 'Now', auto: 'Auto', oldest: 'Oldest candle here', newest: 'Newest candle here', loading: 'Loading older candles…', drawing: 'Drawing the chart…', past: 'PAST' }

/** The line under the pickers while the chart is at Now: what to try next, one after the other. */
export const HINTS = ['Drag the chart to move.', 'Drag the dates or hold − + to zoom.', 'Or ask Claude: show me last Monday.'] as const
export const PRACTICE_STILL = 'In practice the chart stands still.'
/** Said in the row when the older candles could not be read: there is no Earlier to press again. */
export const OLDER_FAILED = 'The older candles could not be read just now. Drag again in a moment.'

export const HAND_NONE: HandView = { of: '', gap: null, lo: null, hi: null, pitch: 0, turn: 0, n: 0 }

/** What the hand set on this chart: its room and its prices are another chart's nothing, its width goes along. */
export function handOn(hand: HandView | null, coin: string, interval: string): HandView {
  const h = hand ?? HAND_NONE
  return h.of === `${coin}|${interval}` ? h : { ...h, of: `${coin}|${interval}`, gap: null, lo: null, hi: null }
}

/**
 * What the desk keeps of the hand in memory, for this session.
 * `can`: whether this PC tells the module where the mouse is between two cells ('ask': the saved note is not read yet;
 * 'try': not known, the module is there to find out; 'no': today's pane with its buttons).
 */
export type HandMemory = {
  can: 'ask' | 'try' | 'yes' | 'no'
  /** Goes up with every move of the chart that the hand did not make; `place` is the place it was counted for. */
  seq: number
  place: string | null
  /** A settle is being written: a redraw in between is no move of the desk's. */
  isTaking: boolean
  /** The number of the last settle seen; a picture says it (HandView.n) once the place is in what it is drawn from. */
  shown: number
  /** This feed's own number. */
  f: number
  sent: Sent | null
  /** The module is in the tree; the number in its key, a new one whenever it comes back. */
  isIn: boolean
  key: number
  /** Failures in a row; while `isDown` the pane is today's. */
  faults: number
  isDown: boolean
  /** The hand holds the chart: no refresh of the candles until this time (ms). */
  holdTo: number
  /** One was left out meanwhile. */
  isDue: boolean
  /** The chart whose older candles could not be read the last time. */
  failed: string | null
  /** Not asked for again before this time (ms): a hand pulls far more often than a button is pressed. */
  againAt: number
  /** The hand moved the chart since the desk did: the tour card stays, so the chart never jumps under it. */
  hasMoved: boolean
  /** The hint shown (HINTS), null before the saved note is read. */
  hint: number | null
  /** The pane's width in px as last drawn, and the lines the picture had then: for a question about older candles. */
  width: number
  lines: DrawnLine[]
  /** The lines over all candles held, kept while nothing they are made of changes. */
  studies: { key: string; list: Study[] } | null
}
export const freshHand = (): HandMemory => ({ can: 'ask', seq: 1, place: null, isTaking: false, shown: 0, f: 0, sent: null, isIn: false, key: 0, faults: 0, isDown: false, holdTo: 0, isDue: false, failed: null, againAt: 0, hasMoved: false, hint: null, width: 0, lines: [], studies: null })

/**
 * The number of the desk's own moves with the chart at `place`: one more when it stands elsewhere than it was left. A
 * drawing of the pane takes a moment, and the hand can let go meanwhile: `since` is the memory as it was when that drawing
 * began. When the chart has moved on since, the drawing is of the place before: no move is counted, and it says the number
 * it began with.
 */
export function movesAt(mem: HandMemory, place: string, since: Pick<HandMemory, 'seq' | 'place'>): number {
  if (mem.isTaking) return since.seq
  if (mem.place === place) return mem.seq
  if (mem.place !== null && mem.place !== since.place) return since.seq
  if (mem.place !== null) {
    mem.seq++
    mem.hasMoved = false
  }
  mem.place = place
  return mem.seq
}

// ---- What the module gets --------------------------------------------------------------------------------------------

type LineIn = { line: Pick<PackedLine, 'name' | 'ink' | 'pane' | 'hist' | 'always'>; values: readonly (number | null | undefined)[] }

/** The picture's lines as the module draws them, over all candles held: a Supertrend is two lines of one name, one a side. */
export function linesOf(drawn: readonly DrawnLine[], studies: readonly Study[]): LineIn[] {
  return drawn.flatMap(d => {
    const s = studies.find(x => x.id === d.id)
    if (!s) return []
    const base = { name: d.name, pane: d.pane, ...(d.isAlways ? { always: true as const } : {}) }
    const sides = d.sides
    const values = s.series[0]?.values ?? []
    if (sides && s.side) return ([1, -1] as const).map((side, k) => ({ line: { ...base, ink: sides[k] as string }, values: values.map((v, i) => (s.side?.[i] === side ? v : null)) }))
    return s.series.map((se, k) => ({ line: { ...base, ink: d.inks[k] ?? '#888888', ...(d.isHist[k] ? { hist: true as const } : {}) }, values: se.values }))
  })
}

/** Arrows and trades near the view, the picked list's words with each: at most this many. */
const MOST_TRADES = 140

/** The trades and arrows of the chart's layers, those nearest the view, for the module: an arrow a candle, a trade's words while the mouse is over it. */
export function tradesOf(marks: readonly Mark[], view: { from: number; to: number }, plain: string, up: string, down: string, isDaily: boolean): NonNullable<Feed['trades']> {
  const out: (NonNullable<Feed['trades']>[number] & { far: number })[] = []
  const farOf = (a: number, b: number): number => (b < view.from ? view.from - b : a > view.to ? a - view.to : 0)
  const trades = marks.filter(m => m.kind === 'span' && m.info !== undefined && m.t !== undefined && m.t2 !== undefined)
  const said = new Set<Mark>()
  const inks = new Set(trades.map(m => m.ink ?? ''))
  const inkOf = (ret: number): string => (ret > 0 ? up : ret < 0 ? down : plain)
  for (const m of marks) {
    if (m.kind !== 'pin' || m.t === undefined || (m.dir !== 'up' && m.dir !== 'down')) continue
    const t = m.drawT ?? m.t
    // A trade's way in: its words go with this arrow.
    const own = trades.find(x => !said.has(x) && x.t === m.t && (x.info?.side === 'long') === (m.dir === 'up') && (x.ink ?? '') === (m.ink ?? ''))
    if (own) said.add(own)
    // An older trade the layer keeps without its prices still has its result in its label ("+1.2%", "−0.3%"), as in the picture.
    const lone = !own && inks.has(m.ink ?? '') ? /^([+−-])?(\d[\d.,]*)%$/.exec(m.label) : null
    out.push({ t, up: m.dir === 'up', ink: own?.info ? inkOf(own.info.ret) : lone ? inkOf(Number((lone[2] as string).replace(/,/g, '')) * (lone[1] === '+' || lone[1] === undefined ? 1 : -1)) : (m.ink ?? plain), ...(own?.info ? { to: own.drawT2 ?? own.t2 ?? t, say: tradeLine(own.info, own.t as number, own.t2 as number, isDaily, true) } : {}), far: farOf(t, own?.drawT2 ?? own?.t2 ?? t) })
  }
  // A trade whose own arrows the layer no longer keeps (it keeps the newest 200).
  for (const x of trades) if (!said.has(x) && x.info) out.push({ t: x.drawT ?? (x.t as number), up: x.info.side === 'long', ink: inkOf(x.info.ret), to: x.drawT2 ?? (x.t2 as number), say: tradeLine(x.info, x.t as number, x.t2 as number, isDaily, true), far: farOf(x.drawT ?? (x.t as number), x.drawT2 ?? (x.t2 as number)) })
  return out.sort((a, b) => a.far - b.far).slice(0, MOST_TRADES).sort((a, b) => a.t - b.t).map(({ far: _far, ...t }) => t)
}

/** Even steps of the range the module draws. */
const BAND_STEPS = 12
const tidy = (p: number): number => Number(p.toPrecision(7))

export type FeedIn = {
  /** "BTC|1h", and the module's key. */
  id: string
  key: string
  interval: string
  /** Every candle held, oldest first; `end`: the last one in view. */
  all: readonly Candle[]
  step: number
  end: number
  across: number
  /** Px of the forecast range or the paths ahead at Now; the hand's room in candles, null as drawn by itself. */
  ahead: number
  gap: number | null
  isFree: boolean
  numbers: PictureNumbers
  studies: readonly Study[]
  marks: readonly Mark[]
  fan: Fan | null
  ink: Inks
  /** Older candles than those held: being read, or there to be read. */
  isLoading: boolean
  hasOlder: boolean
  /** The desk's moves and the last settle this very picture knows of. */
  seq: number
  shown: number
}

const olderOf = (from: number, o: { isLoading: boolean; hasOlder: boolean }): NonNullable<Feed['older']> => (from > 0 ? 'more' : o.isLoading ? 'loading' : o.hasOlder ? 'more' : 'end')

/** The feed of one redraw: all candles around the view, or only the newest ones when the module has the others. Notes in `mem` what it was sent. */
export function feedOf(mem: HandMemory, o: FeedIn): Feed {
  const { all, numbers: n } = o
  const last = all[all.length - 1] as Candle
  const isNow = o.gap === null && o.end >= all.length - 1
  const lines = linesOf(n.lines, o.studies)
  const at = (i: number): number => (all[Math.max(0, Math.min(all.length - 1, Math.round(i)))] as Candle).t
  const view = { from: at(o.end + 1 - o.across), to: at(o.end) }
  const band = o.fan && o.ahead > 0 ? Array.from({ length: BAND_STEPS }, (_, k): [number, number, number, number] => {
    const p = fanAt(o.fan as Fan, last.c, (k + 1) / BAND_STEPS)
    return [tidy(p.p10), tidy(p.p90), tidy(p.p25), tidy(p.p75)]
  }) : null
  const isDaily = /[dwM]$/.test(o.interval)
  const rest: Omit<Feed, 'cut' | 'lines' | 'older'> = {
    v: 1, f: ++mem.f, id: o.id, seq: o.seq, shown: o.shown,
    geo: { w: n.w, h: n.h, right: n.right, now: o.ahead, top: n.top, foot: n.foot, base: n.base, lo: n.lo, hi: n.hi, lows: n.lows },
    at: { end: view.to, gap: isNow ? (o.ahead / n.right) * o.across : (o.gap ?? 0), bars: o.across, isNow, ...(o.isFree ? { free: true as const } : {}) },
    auto: AUTO_ACROSS, newest: last.t, flat: n.flat, ...(n.fits && n.fits.length > 0 ? { fits: n.fits } : {}),
    trades: tradesOf(o.marks, view, o.ink.text, o.ink.up, o.ink.down, isDaily),
    ...(band ? { band } : {}), ink: o.ink, say: SAYS, interval: o.interval, slide: true,
  }
  const key = [o.key, o.id, lines.map(l => `${l.line.pane}${l.line.name}`).join(), n.lows.length].join('|')
  // Candles newer than the last one it was sent are no reason for all of them: the short cut begins with that one.
  const isAll = needsAll(mem.sent, key, { from: view.from, to: Math.min(view.to, mem.sent?.to ?? view.to) })
  const k = isAll || !mem.sent ? 0 : tailOf(mem.sent, all)
  const got = k > 0
    ? { cut: packBars(all.slice(-k), o.step), lines: lines.map(l => packLine(l.line, l.values.slice(-k))), from: all.length - k, to: all.length }
    : packFeed({ bars: all, step: o.step, end: o.end, across: o.across, lines, rest: JSON.stringify(rest).length + 40 })
  mem.sent = sentAfter(mem.sent, key, { from: at(got.from), to: at(got.to - 1) }, last.t, isAll)
  mem.lines = n.lines
  return { ...rest, cut: got.cut, lines: got.lines, older: olderOf(got.from, o) }
}

/** The answer to the module's question for older candles: those around its own place `end`, nothing of the picture. */
export function answerOf(mem: HandMemory, m: { q: number; end: number; bars: number }, o: { id: string; all: readonly Candle[]; step: number; studies: readonly Study[]; isLoading: boolean; hasOlder: boolean }): Feed {
  const got = packFeed({ bars: o.all, step: o.step, end: Math.max(0, o.all.findLastIndex(c => c.t <= m.end)), across: m.bars, lines: linesOf(mem.lines, o.studies), rest: 400 })
  return { v: 1, f: -m.q, id: o.id, seq: mem.seq, shown: mem.shown, part: true, q: m.q, cut: got.cut, lines: got.lines, older: olderOf(got.from, o), newest: (o.all[o.all.length - 1] as Candle).t }
}

/** The module's first form: it draws nothing and says what a mouse move brings. */
export const probeOf = (mem: HandMemory, id: string): Feed => ({ v: 1, f: 0, id, seq: mem.seq, shown: mem.shown, probe: true })

// ---- The row under the pickers ---------------------------------------------------------------------------------------

/** Where the candles in view lie when none of them is at the prices shown (a pull up or down, or prices asked for): below, above, or on both sides. Null when one is. */
export function offSide(seen: readonly Candle[], lo: number | null, hi: number | null): 'below' | 'above' | 'outside' | null {
  if (lo === null || hi === null || seen.length === 0 || seen.some(c => c.l <= hi && c.h >= lo)) return null
  return seen.every(c => c.h < lo) ? 'below' : seen.every(c => c.l > hi) ? 'above' : 'outside'
}

/**
 * Where the chart stands, in the longest words that fit: `end` the last candle in view while looking back, null at the
 * newest one. An empty chart comes first (`off`): it says where its candles went and that Auto, on the chart, brings them back.
 */
export function rowForms(end: number | null, isDaily: boolean, now: number, hint: number, isFailed: boolean, off: ReturnType<typeof offSide> = null): string[] {
  if (off) {
    const gone = `The candles are ${off} these prices. Press Auto.`
    return [...(end === null ? [] : [`Looking back: ${whenWords(end, isDaily, now)}${isDaily ? '' : ' UTC'}. ${gone}`]), gone, `Candles ${off}. Press Auto.`, 'Press Auto.', '']
  }
  if (end === null && isFailed) return [OLDER_FAILED, 'Older candles not read. Drag again.', 'Drag again']
  if (end === null) return [HINTS[Math.max(0, Math.min(HINTS.length - 1, hint))] as string, hint >= 2 ? 'Or ask Claude.' : hint === 1 ? 'Drag the dates to zoom.' : 'Drag to move.', '']
  const when = whenWords(end, isDaily, now)
  const back = `Looking back: ${when}${isDaily ? '' : ' UTC'}`
  return [...(isFailed ? [`${back}. ${OLDER_FAILED}`, `${back}. Older candles could not be read.`] : []), back, `Back: ${when}`, when, '']
}

/** The hint after this word of the hand: each is shown until its move was made once. */
export const hintAfter = (hint: number, by: string): number => (by === 'zoom' || by === 'auto' ? 2 : by === 'drag' ? Math.max(hint, 1) : hint)

// ---- The same moves in words, for the member's AI -------------------------------------------------------------------

export type Move =
  | { k: 'earlier' | 'later' | 'zoom in' | 'zoom out' | 'auto' | 'fit' }
  | { k: 'bars'; n: number }
  | { k: 'end'; t: number; isDay?: true }
  | { k: 'prices'; lo: number; hi: number }

export const VIEW_WORDS = 'view: now, earlier, later, zoom in, zoom out, auto, "120 candles", a UTC time to end at ("2026-12-14T16:00"), "prices 58000 to 61000", or fit.'

/** Words typed after /lab-chart that move the view: "now", "back to live", "earlier", "2026-12-14", "120 candles". Null for any other, and for a coin's own ticker ("NOW", "$FIT"). */
export function viewWord(text: string): string | null {
  const w = text.trim().replace(/\s+/g, ' ')
  if (/^\$|^[A-Z]+$/.test(w)) return null
  if (/^(?:go |back )?(?:to )?(?:the )?(?:now|live)(?: chart)?$/i.test(w)) return 'now'
  return moveOf(w) ? w : null
}

/** The chart tool's view word as a move; null when it is none. */
export function moveOf(text: string): Move | null {
  const w = text.trim().toLowerCase().replace(/\s+/g, ' ')
  if (/^fit (?:the )?prices?$/.test(w)) return { k: 'fit' }
  if (w === 'earlier' || w === 'later' || w === 'zoom in' || w === 'zoom out' || w === 'auto' || w === 'fit') return { k: w }
  const n = /^([\d,]+) ?(?:candles?|bars?)$/.exec(w)
  if (n) {
    const count = Number((n[1] as string).replace(/,/g, ''))
    return count >= 1 ? { k: 'bars', n: count } : null
  }
  const p = /^(?:prices? )(?:from )?(\S+) ?(?:to|-|–|and) ?(\S+)$/.exec(w)
  if (p) {
    const [a, b] = [priceOf(p[1] as string), priceOf(p[2] as string)]
    return a !== null && b !== null && a !== b ? { k: 'prices', lo: Math.min(a, b), hi: Math.max(a, b) } : null
  }
  if (!/^\d{4}-\d\d-\d\d/.test(w)) return null
  const isDay = w.length === 10
  const t = Date.parse((/z$|[+-]\d\d:?\d\d$/.test(w.slice(10)) || isDay ? w : `${w}z`).replace(' ', 't').toUpperCase())
  if (!Number.isFinite(t)) return null
  // A day alone: the whole of it in view.
  return isDay ? { k: 'end', t: t + 86_400_000 - 1, isDay } : { k: 'end', t }
}

/** A press of − or + (`by` -1 in, 1 out), or this many candles across: px a candle on a chart `right` px wide, in the hand's own limits and as finely as the hand tells it. */
export const pitchAt = (right: number, bars: number): number => Math.round(pitchFor(right, right / Math.max(1, bars)) * 1000) / 1000
export function zoomBy(right: number, across: number, by: 1 | -1): number | null {
  const [lo, hi] = barLimits(right)
  const want = Math.max(lo, Math.min(hi, across * ZOOM.step ** by))
  return Math.abs(want - across) < 0.5 ? null : pitchAt(right, want)
}
