// Layers: Claude's own results painted on the chart. A line (values by time or by candle), pins on candles and
// shaded time spans, under a name, per coin. Lines become studies, so the legend, the CSV, the terminal chart and
// the picture draw them like indicators; pins and spans become marks for the drawing only (never stored as marks).

import type { Candle, Layer, LayerPin, LayerSpan, Mark, TradeInfo } from '../types'
import type { Study } from './indicators'
import { INTERVALS } from './data'
import { anchorIndex, anchorTime, candleStep } from './draw'
import type { AnchorKind, Ghost } from './draw'

export const MAX_LAYERS = 8
export const MAX_POINTS = 2000
export const MAX_PINS = 200
export const MAX_SPANS = 20
/** Layers kept across every coin; the oldest go first. */
export const MAX_ALL_LAYERS = 32
const NAME_MAX = 24

/** Default layer inks, apart from the indicator slot inks and the Compare blue. */
export const LAYER_INKS = ['#2962ff', '#00bcd4', '#e91e63', '#8bc34a', '#ff5722', '#9c27b0'] as const

const NAMED: Record<string, string> = {
  blue: '#2962ff',
  orange: '#ff9800',
  green: '#4caf50',
  red: '#f23645',
  purple: '#9c27b0',
  yellow: '#ffeb3b',
  gray: '#9598a1',
  grey: '#9598a1',
  teal: '#00bcd4',
  cyan: '#00bcd4',
  pink: '#e91e63',
  white: '#d1d4dc',
  lime: '#8bc34a',
}

/** A hex color from "#f80", "#ff8800" or a plain name; null for anything else. */
export function inkOf(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const s = v.trim().toLowerCase()
  if (NAMED[s]) return NAMED[s]
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(s)
  if (short) return `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}`
  return /^#[0-9a-f]{6}$/.test(s) ? s : null
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const MONTH = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)'
const WEEKDAY = /^(?:mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:r(?:s(?:day)?)?)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)(?= )/i
/** A clock time ("08:00", "8:00:15.250 PM") with the zone it names, if any: UTC, GMT, Z, +01:00 or GMT+0100. */
const CLOCK = /(?:^|[\sT,])(\d{1,2}):(\d\d)(?::(\d\d)(?:\.(\d{1,9}))?)?(?:\s*([ap])m)?(?:\s*(?:z|utc|gmt|(?:utc|gmt)?([+-])(\d\d):?(\d\d)))?(?=$|[\s,])/i

/** The day of a written date as [year, month, day], when it has a 4-digit year and says which number is the month; else null. */
function dayOf(s: string): [number, number, number] | null {
  let m = /^(\d{4})([-/.])(\d{1,2})\2(\d{1,2})$/.exec(s)
  if (m) return [Number(m[1]), Number(m[3]), Number(m[4])]
  const month = (word = ''): number => MONTHS.indexOf(word.slice(0, 3).toLowerCase()) + 1
  if ((m = new RegExp(`^${MONTH}\\.? (\\d{1,2}) (\\d{4})$`, 'i').exec(s))) return [Number(m[3]), month(m[1]), Number(m[2])]
  if ((m = new RegExp(`^(\\d{1,2})[ -]${MONTH}\\.?[ -](\\d{4})$`, 'i').exec(s))) return [Number(m[3]), month(m[2]), Number(m[1])]
  if (!(m = /^(\d{1,2})([-/.])(\d{1,2})\2(\d{4})$/.exec(s))) return null
  // "11/24/2026" and "24.11.2026" are one day each; "03/04/2026" is in March for some and in April for others.
  const [a, b, year] = [Number(m[1]), Number(m[3]), Number(m[4])]
  if (a <= 12 && b <= 12 && a !== b) return null
  return a > 12 ? [year, b, a] : [year, a, b]
}

/**
 * A time in ms from ms, seconds, an ISO text or a written date (all UTC when they name no zone). A text with anything
 * else in it (another zone, no year, other words) is null: a time guessed from it would paint hours or years off.
 */
export function timeOf(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v < 1e11 ? v * 1000 : v
  if (typeof v !== 'string' || v.trim() === '') return null
  const s = v.trim()
  if (/^\d+(\.\d+)?$/.test(s)) return timeOf(Number(s))
  // JavaScript writes the zone's name behind a date: "GMT+0100 (Central European Standard Time)".
  const text = s.replace(/\s*\([^()]*\)$/, '')
  const at = CLOCK.exec(text)
  const day = dayOf((at ? text.replace(CLOCK, ' ') : text.replace(/\s*(?:utc|gmt)$/i, '')).replace(/[\s,]+/g, ' ').trim().replace(WEEKDAY, '').trim())
  if (!day) return null
  const [year, month, date] = day
  const from = Date.UTC(year, month - 1, date)
  // The 30th of February is no day.
  if (month < 1 || new Date(from).getUTCMonth() !== month - 1 || new Date(from).getUTCDate() !== date) return null
  if (!at) return from
  const [hour, min, sec, zoneHour, zoneMin] = [at[1], at[2], at[3], at[7], at[8]].map(x => Number(x ?? 0)) as [number, number, number, number, number]
  if (at[5] && (hour < 1 || hour > 12)) return null
  const minutes = (at[5] ? (hour % 12) + (at[5].toLowerCase() === 'p' ? 12 : 0) : hour) * 60 + min
  if (min > 59 || sec > 59 || minutes * 60 + sec > 86_400 || zoneHour > 23 || zoneMin > 59) return null
  const off = (at[6] === '-' ? -1 : 1) * (zoneHour * 60 + zoneMin)
  return from + (minutes - off) * 60_000 + sec * 1000 + Number((at[4] ?? '').padEnd(3, '0').slice(0, 3))
}

/** Said when times of a layer could not be read: what is missing on the chart, and the form that works. */
const noTime = (name: string, n: number, what: 'point' | 'pin' | 'span'): string => `"${name}": ${n} ${what}(s) had no readable time (use ms or ISO UTC like 2026-11-24T08:00).`

/** The candle a time falls in (open time ≤ t < next open), or null when it is before the first or after the last. */
/** Paths ahead: at most this many, each at most MAX_AHEAD candles long. */
export const MAX_AHEAD_PATHS = 20
export const MAX_AHEAD = 200

// A month is left out: its candles are 28 to 31 days long, so no one length places a monthly layer on a shorter chart.
// A layer made on 1M does not know its step: it is placed as 1.5.3 did, and practice keeps its results back (quietLegacy).
const KNOWN_STEPS: ReadonlySet<number> = new Set(Object.entries(INTERVALS).filter(([k]) => k !== '1M').map(([, v]) => v))
/**
 * The desk's own chart intervals: the only lengths read out of a layer kept by 1.5.3. A test run on another of
 * Hyperliquid's (2h, say) stays unknown, since a stretched trade on a shorter one would read the same.
 */
const TEST_STEPS: ReadonlySet<number> = new Set(['1m', '5m', '15m', '1h', '4h', '1d', '1w'].map(k => INTERVALS[k] as number))
/** A candle length that is one of Hyperliquid's intervals (but a month's, see above). */
const isKnownStep = (v: unknown): v is number => typeof v === 'number' && KNOWN_STEPS.has(v)
/** A candle length as its interval is written ("1h", "15m"); '' for any other length. */
export const intervalWord = (step: number): string => Object.keys(INTERVALS).find(k => INTERVALS[k] === step) ?? ''

/**
 * The interval a layer was made on, as a candle length, and whether its times are candle opens of things that happened
 * at the close. A layer made by 1.5.4 says so itself. One kept by 1.5.3 does not; a test's or the Swarm's layer still
 * tells it exactly when a trade "closed after N candles": that trade ran N candles from its entry to its exit, so one
 * candle is (t2 - t) / N. The shortest such length counts (a missing candle only stretches a trade), and only when the
 * rest of the layer agrees, so one trade stretched by a gap (a 1d trade held one candle from Friday to Monday, a 1m one
 * over missing minutes) is not read as a longer interval: the length is one of the desk's chart intervals, every time
 * the layer keeps sits on that interval's grid, and the trade that tells it ran two candles or more, or a second trade
 * tells the same. Nothing is guessed from the other times. Null: not known, placed as 1.5.3 did.
 */
export function madeOn(l: Layer): { step: number; anchor?: 'close' } | null {
  if (isKnownStep(l.step)) return { step: l.step, ...(l.anchor === 'close' ? { anchor: 'close' as const } : {}) }
  if (l.name !== 'test' && l.name !== 'swarm') return null
  let step = Infinity
  // How many trades tell this length, and the most candles one of them ran.
  let told = 0
  let most = 0
  for (const s of l.spans ?? []) {
    const n = Number(/^closed after (\d+) candles?$/.exec(tradeInfoOf(s.info)?.how ?? '')?.[1])
    if (!(n > 0) || s.t2 <= s.t) continue
    const len = (s.t2 - s.t) / n
    if (len < step) [step, told, most] = [len, 0, 0]
    if (len === step) [told, most] = [told + 1, Math.max(most, n)]
  }
  if (!TEST_STEPS.has(step) || (told < 2 && most < 2)) return null
  const times = [...(l.pins ?? []).flatMap(p => [p.t, ...(p.until !== undefined ? [p.until] : [])]), ...(l.spans ?? []).flatMap(s => [s.t, s.t2])]
  const t0 = times[0] ?? 0
  return times.every(t => (t - t0) % step === 0) ? { step, anchor: 'close' } : null
}

/** A trade kept by 1.5.3 says how it closed in words only: at the stop or the take profit means inside its exit candle. */
const whyOf = (info: TradeInfo): 'stop' | 'take' | undefined => info.why ?? (info.how === 'closed at the stop' ? 'stop' : info.how === 'closed at the take profit' ? 'take' : undefined)

/**
 * For practice (bar replay) only: a layer that does not know its interval keeps its results to itself. Its times may
 * be candle opens of a longer interval than the chart's, so "is its exit candle on the chart" cannot be told; its pins
 * lose their labels (an arrow that is the result becomes a dot) and its trades fall to plain bands. Past cases and
 * look-alikes kept by 1.5.3 carry no word of when their result was known: there every labelled pin is a result (the
 * label is what came next, an arrow's way up or down too). A layer that knows its interval passes as it is: layerMarks
 * holds its results back by the candle that closes them.
 */
export function quietLegacy(layers: readonly Layer[]): Layer[] {
  return layers.map(l => {
    if (madeOn(l) !== null) return l
    const isCases = l.name === 'cases' || l.name === 'like now'
    const pins = l.pins?.map((p): LayerPin => {
      if (isCases && p.label !== undefined) return { t: p.t, dir: 'dot', ...(p.price !== undefined ? { price: p.price } : {}) }
      return p.until === undefined ? p : { t: p.t, dir: p.isResult ? 'dot' : p.dir, ...(p.price !== undefined ? { price: p.price } : {}) }
    })
    const spans = l.spans?.map((s): LayerSpan => (s.trade === undefined ? s : { t: s.t, t2: s.t2, ...(s.label !== undefined ? { label: s.label } : {}) }))
    const isSame = (pins ?? []).every((p, i) => p === l.pins?.[i]) && (spans ?? []).every((s, i) => s === l.spans?.[i])
    return isSame ? l : { ...l, ...(pins ? { pins } : {}), ...(spans ? { spans } : {}) }
  })
}

/**
 * The newest paths-ahead on this coin whose candle is the last one shown or the one before it (the forming candle
 * after it): drawn to the right of the chart. Older ones are not drawn; the chart has moved on.
 */
export function layerGhost(all: readonly Layer[], coin: string, candles: readonly Candle[]): Ghost | null {
  for (let k = all.length - 1; k >= 0; k--) {
    const l = all[k] as Layer
    if (l.coin !== coin || !l.ahead) continue
    // Each step ahead is one candle of the interval it was made on: on any other interval the paths are not drawn.
    const made = madeOn(l)
    const chartStep = candleStep(candles)
    if (made && chartStep > 0 && made.step !== chartStep) continue
    let i = candles.length - 1
    while (i >= 0 && i >= candles.length - 2 && (candles[i] as Candle).t !== l.ahead.t) i--
    if (i < 0 || i < candles.length - 2) continue
    const ink = Number.parseInt((l.ink ?? '#00bcd4').slice(1), 16)
    const n = l.ahead.paths.length
    return { anchor: i, paths: l.ahead.paths, median: l.ahead.median, ink: Number.isFinite(ink) ? ink : 0x00bcd4, label: n > 0 ? `${n} look-alikes` : 'look-alikes' }
  }
  return null
}

export function candleAt(candles: readonly Candle[], t: number): Candle | null {
  if (candles.length === 0) return null
  const first = candles[0] as Candle
  const last = candles[candles.length - 1] as Candle
  const step = candles.length > 1 ? (candles[1] as Candle).t - first.t : 3_600_000
  if (t < first.t || t >= last.t + step) return null
  let lo = 0
  let hi = candles.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if ((candles[mid] as Candle).t <= t) lo = mid
    else hi = mid - 1
  }
  return candles[lo] ?? null
}

const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '')

/** A Lab trade's details as stored with its span, or null when any part is missing or off (an older layer has none). */
export function tradeInfoOf(v: unknown): TradeInfo | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  const num = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x)
  if (!num(o.no) || !num(o.of) || (o.side !== 'long' && o.side !== 'short') || !num(o.entry) || !num(o.exit) || !num(o.ret) || typeof o.how !== 'string') return null
  if ((o.stop !== undefined && !num(o.stop)) || (o.take !== undefined && !num(o.take))) return null
  return { no: o.no, of: o.of, side: o.side, entry: o.entry, exit: o.exit, ret: o.ret, how: clean(o.how, 40), ...(num(o.stop) ? { stop: o.stop } : {}), ...(num(o.take) ? { take: o.take } : {}), ...(o.why === 'stop' || o.why === 'take' ? { why: o.why } : {}) }
}

export type LayerChange = { next: Layer[]; notes: string[] }

/**
 * Applies Claude's `layers` input for `coin`: each item adds a layer, or replaces the one with its name. Values by
 * candle are tied to the times of the candles shown now, so a layer stays put when new candles come.
 */
export function addLayers(all: readonly Layer[], coin: string, raw: unknown, candles: readonly Candle[], now: number): LayerChange {
  const notes: string[] = []
  let next = [...all]
  const items = Array.isArray(raw) ? raw : raw && typeof raw === 'object' ? [raw] : []
  for (const item of items) {
    const o = (item ?? {}) as Record<string, unknown>
    const mine = next.filter(l => l.coin === coin)
    const name = clean(o.name, NAME_MAX) || `layer ${mine.length + 1}`
    const was = mine.find(l => l.name.toLowerCase() === name.toLowerCase())
    if (!was && mine.length >= MAX_LAYERS) {
      notes.push(`${MAX_LAYERS} layers at most on ${coin}; "${name}" was not added (remove_layers makes room).`)
      continue
    }
    // Points: by time, or values lined up with the last candles shown.
    let points: [number, number][] = []
    let badTimes = 0
    let byCandle = false
    if (Array.isArray(o.points)) {
      for (const p of o.points as unknown[]) {
        const q = (p ?? {}) as Record<string, unknown>
        const pair = Array.isArray(p) ? (p as unknown[]) : null
        const t = timeOf(pair ? pair[0] : q.time ?? q.t)
        const v = Number(pair ? pair[1] : q.value ?? q.v)
        if (t === null) badTimes++
        else if (Number.isFinite(v)) points.push([t, v])
      }
    } else if (Array.isArray(o.values)) {
      const vals = o.values as unknown[]
      const from = candles.length - vals.length
      vals.forEach((v, k) => {
        const c = candles[from + k]
        const n = v === null ? NaN : Number(v)
        if (c && Number.isFinite(n)) points.push([c.t, n])
      })
      byCandle = points.length > 0
      if (from < 0) notes.push(`"${name}": ${-from} value(s) before the first candle shown were left out.`)
    }
    points.sort((a, b) => a[0] - b[0])
    if (points.length > MAX_POINTS) {
      notes.push(`"${name}": kept the last ${MAX_POINTS} of ${points.length} points.`)
      points = points.slice(-MAX_POINTS)
    }
    if (badTimes > 0) notes.push(noTime(name, badTimes, 'point'))
    let pins: LayerPin[] = []
    if (Array.isArray(o.pins)) {
      let bad = 0
      for (const p of o.pins as unknown[]) {
        const q = (p ?? {}) as Record<string, unknown>
        const t = timeOf(q.time ?? q.t)
        if (t === null) {
          bad++
          continue
        }
        const dir = q.dir === 'down' || q.dir === 'dot' ? q.dir : 'up'
        const price = Number(q.price)
        const until = q.until === undefined ? null : timeOf(q.until)
        pins.push({ t, dir, ...(Number.isFinite(price) && q.price !== null && q.price !== undefined ? { price } : {}), ...(clean(q.label, NAME_MAX) ? { label: clean(q.label, NAME_MAX) } : {}), ...(until !== null ? { until } : {}), ...(q.isResult === true ? { isResult: true as const } : {}) })
      }
      if (bad > 0) notes.push(noTime(name, bad, 'pin'))
      if (pins.length > MAX_PINS) {
        notes.push(`"${name}": kept the newest ${MAX_PINS} of ${pins.length} pins.`)
        pins = [...pins].sort((a, b) => a.t - b.t).slice(-MAX_PINS)
      }
    }
    let spans: LayerSpan[] = []
    if (Array.isArray(o.spans)) {
      let bad = 0
      for (const p of o.spans as unknown[]) {
        const q = (p ?? {}) as Record<string, unknown>
        const a = timeOf(q.from ?? q.time ?? q.t)
        const b = timeOf(q.to ?? q.time2 ?? q.t2)
        if (a === null || b === null) {
          bad++
          continue
        }
        const isTrade = q.trade === 'won' || q.trade === 'lost'
        const info = isTrade ? tradeInfoOf(q.info) : null
        spans.push({ t: Math.min(a, b), t2: Math.max(a, b), ...(clean(q.label, NAME_MAX) ? { label: clean(q.label, NAME_MAX) } : {}), ...(isTrade ? { trade: q.trade as 'won' | 'lost' } : {}), ...(info ? { info } : {}) })
      }
      if (bad > 0) notes.push(noTime(name, bad, 'span'))
      if (spans.length > MAX_SPANS) {
        notes.push(`"${name}": kept the newest ${MAX_SPANS} of ${spans.length} spans.`)
        spans = [...spans].sort((a, b) => a.t2 - b.t2).slice(-MAX_SPANS)
      }
    }
    let ahead: Layer['ahead'] | undefined
    const ah = o.ahead && typeof o.ahead === 'object' ? (o.ahead as { t?: unknown; paths?: unknown; median?: unknown }) : null
    if (ah) {
      const t = timeOf(ah.t)
      const nums = (x: unknown): number[] | null =>
        Array.isArray(x) && x.length > 0 && x.length <= MAX_AHEAD && x.every(v => typeof v === 'number' && Number.isFinite(v)) ? (x as number[]) : null
      const median = nums(ah.median)
      const paths = Array.isArray(ah.paths) ? (ah.paths as unknown[]).slice(0, MAX_AHEAD_PATHS).map(nums).filter((q): q is number[] => q !== null && q.length === median?.length) : []
      if (t !== null && median) ahead = { t, paths, median }
    }
    if (points.length === 0 && pins.length === 0 && spans.length === 0 && !ahead) {
      notes.push(`"${name}" had nothing to draw: give values (one per candle, oldest first), points [{time, value}], pins [{time}] or spans [{from, to}].`)
      continue
    }
    const color = o.color === undefined ? null : inkOf(o.color)
    if (o.color !== undefined && color === null) notes.push(`"${name}": unknown color ${String(o.color)}; used its own.`)
    const used = new Set(next.filter(l => l.coin === coin && l !== was).map(l => l.ink))
    const ink = color ?? was?.ink ?? LAYER_INKS.find(x => !used.has(x)) ?? LAYER_INKS[mine.length % LAYER_INKS.length] ?? '#ff9800'
    const pane = o.pane === 'lower' || o.pane === 'own' ? 'lower' : o.pane === 'price' ? 'price' : paneFor(points, candles)
    // The interval it was made on and what its times stand for: the Lab's own tools say so (see madeOn); Claude's tool sets them after.
    const made = { ...(isKnownStep(o.step) ? { step: o.step } : {}), ...(o.anchor === 'close' ? { anchor: 'close' as const } : {}), ...(byCandle ? { byCandle: true as const } : {}) }
    const layer: Layer = { coin, name, pane, ink, at: now, ...(points.length > 0 ? { points } : {}), ...(pins.length > 0 ? { pins } : {}), ...(spans.length > 0 ? { spans } : {}), ...(ahead ? { ahead } : {}), ...made }
    next = was ? next.map(l => (l === was ? layer : l)) : [...next, layer]
  }
  if (next.length > MAX_ALL_LAYERS) next = next.slice(-MAX_ALL_LAYERS)
  return { next, notes }
}

/** A line sits on the price chart when its values live where the candles do, else in a pane of its own. */
function paneFor(points: readonly [number, number][], candles: readonly Candle[]): 'price' | 'lower' {
  if (points.length === 0 || candles.length === 0) return 'price'
  let lo = Infinity
  let hi = -Infinity
  for (const c of candles) {
    lo = Math.min(lo, c.l)
    hi = Math.max(hi, c.h)
  }
  const span = hi - lo || Math.abs(hi) * 0.01 || 1
  return points.every(([, v]) => v >= lo - span && v <= hi + span) ? 'price' : 'lower'
}

/** Removes layers on `coin` by name ("all" or "*" for every one); says what went. */
export function removeLayers(all: readonly Layer[], coin: string, names: readonly string[]): LayerChange {
  const want = names.map(n => n.trim().toLowerCase()).filter(n => n !== '')
  const isAll = want.some(n => n === 'all' || n === '*')
  const gone = all.filter(l => l.coin === coin && (isAll || want.includes(l.name.toLowerCase())))
  const next = all.filter(l => !gone.includes(l))
  return { next, notes: [gone.length > 0 ? `Layers removed on ${coin}: ${gone.map(l => l.name).join(', ')}.` : `No layer named ${names.join(', ')} on ${coin}.`] }
}

/**
 * Points per candle: the last point inside each candle, held across gaps no wider than the points' own spacing. With
 * `shift` (ms) every point counts that much later: a value by candle of a longer interval, known at that candle's close.
 */
export function alignPoints(given: readonly [number, number][], candles: readonly Candle[], shift = 0): (number | null)[] {
  const out: (number | null)[] = candles.map(() => null)
  if (given.length === 0 || candles.length === 0) return out
  const points = shift > 0 ? given.map(([t, v]): [number, number] => [t + shift, v]) : given
  const gaps = points.slice(1).map((p, k) => p[0] - (points[k] as [number, number])[0]).filter(g => g > 0).sort((a, b) => a - b)
  const spacing = gaps.length > 0 ? (gaps[Math.floor(gaps.length / 2)] as number) : 0
  const step = candles.length > 1 ? (candles[1] as Candle).t - (candles[0] as Candle).t : 3_600_000
  let k = -1
  candles.forEach((c, i) => {
    const end = c.t + step
    while (k + 1 < points.length && (points[k + 1] as [number, number])[0] < end) k++
    const p = points[k]
    if (!p) return
    if (p[0] >= c.t || c.t - p[0] < spacing) out[i] = p[1]
  })
  // Nothing held past the last point by more than its spacing (a line that stops, stops).
  return out
}

/** The coin's line layers as studies over these candles (only what falls on them: replay hides the rest). */
export function layerStudies(layers: readonly Layer[], coin: string, candles: readonly Candle[]): Study[] {
  if (candles.length === 0) return []
  const chartStep = candleStep(candles)
  // A line of values by candle made on a longer interval: each value shows from the candle that closes with its own
  // (a 1h value on 15m from the hh:45 candle), never before it was known. The same or a longer chart: as it was.
  const shiftOf = (l: Layer): number => {
    const step = l.byCandle ? (madeOn(l)?.step ?? 0) : 0
    return chartStep > 0 && step > chartStep ? step - chartStep : 0
  }
  return layers
    .filter(l => l.coin === coin && (l.points?.length ?? 0) > 0)
    .map(
      (l): Study => ({
        id: `layer ${l.name}`,
        label: l.name,
        kind: 'plot',
        pane: l.pane,
        series: [{ name: l.name, values: alignPoints(l.points ?? [], candles, shiftOf(l)), style: 'line' }],
        ...(l.ink ? { ink: l.ink } : {}),
      }),
    )
    .filter(s => s.series[0]?.values.some(v => v !== null))
}

/**
 * The coin's pins and spans as marks on these candles: pins snapped to their candle; spans cut to the chart.
 *
 * Times on the chart (the rule is anchorIndex's, in draw.ts). A mark keeps the stored times in `t` and `t2`. For a layer
 * whose times are candle opens of things at the close (madeOn says 'close'), on a chart of shorter candles, the mark
 * also gets `drawT` (and `drawT2`): the candle it is drawn on, set only where that is another candle. So on the
 * layer's own interval, on a longer one, and for a layer that does not know its interval, the marks are those of 1.5.3.
 *
 * A result (a pin's label, a trade with its prices) shows only once the whole candle that closed it is on the chart:
 * its open + its own length <= the last candle's open + the chart's candle length. On the layer's own interval that is
 * "its exit candle is on the chart", as before; on a shorter chart (practice on 15m with a 1h test) it waits for the
 * closing quarter; on a longer one the newest trades inside the last candle keep their results.
 */
export function layerMarks(layers: readonly Layer[], coin: string, candles: readonly Candle[]): Mark[] {
  const out: Mark[] = []
  if (candles.length === 0) return out
  const first = candles[0] as Candle
  const last = candles[candles.length - 1] as Candle
  const chartStep = candleStep(candles)
  for (const l of layers.filter(x => x.coin === coin)) {
    const made = chartStep > 0 ? madeOn(l) : null
    // The layer's own candle length when its times are opens of things at the close; 0: moments, or not known.
    const src = made?.anchor === 'close' ? made.step : 0
    // Set on a chart of shorter candles only: there the marks move to the candle that closes with theirs.
    const far = src > chartStep ? src : 0
    const drawOf = (t: number, kind: AnchorKind, price?: number): number => (far > 0 ? anchorTime(candles, t, far, kind, price, chartStep) : t)
    /** The candle opening at `t` has closed on these candles. */
    const isOut = (t: number): boolean => (src > 0 ? t + src <= last.t + chartStep : t <= last.t)
    /** `t` is past the last candle. */
    const isLate = (t: number): boolean => (src > 0 ? t >= last.t + chartStep : t > last.t)
    for (const s of l.spans ?? []) {
      // A trade with its prices is placed by time and price, so one that runs off the chart's edge is drawn up to it.
      // In bar replay one whose exit candle is still hidden keeps its result to itself: it falls to the plain band.
      const info = s.trade !== undefined ? tradeInfoOf(s.info) : null
      const isShown = isOut(s.t2)
      // A trade is entered at its entry candle's close; a plain span (a look-alike's stretch) starts with its first candle.
      const d1 = s.trade !== undefined ? drawOf(s.t, 'close') : s.t
      // A stop or take profit is reached inside the exit candle: on the shorter candle that holds its price, once the
      // result may show (before that the band runs to the last candle and says nothing of where).
      const d2 = drawOf(s.t2, isShown && info && whyOf(info) ? 'inside' : 'close', info?.exit)
      if (info && d2 >= first.t && !isLate(d1) && isShown) {
        out.push({ coin, kind: 'span', price: 0, t: s.t, t2: s.t2, label: s.label ?? '', ...(l.ink ? { ink: l.ink } : {}), trade: s.trade, info, ...(d1 !== s.t ? { drawT: d1 } : {}), ...(d2 !== s.t2 ? { drawT2: d2 } : {}) })
        continue
      }
      const a = candleAt(candles, Math.max(d1, first.t))
      const b = candleAt(candles, Math.min(d2, last.t))
      if (!a || !b || isLate(d1) || d2 < first.t) continue
      // A trade cut by the chart's edge keeps the band: its line would start or end at the wrong close.
      const whole = s.trade !== undefined && d1 >= first.t && isShown
      // The stored times' own candles, as 1.5.3 gave them, with the candles drawn on where those differ.
      const t = far > 0 ? (candleAt(candles, Math.max(s.t, first.t)) ?? a).t : a.t
      const t2 = far > 0 ? (candleAt(candles, Math.min(s.t2, last.t)) ?? b).t : b.t
      out.push({ coin, kind: 'span', price: 0, t, t2, label: s.label ?? '', ...(l.ink ? { ink: l.ink } : {}), ...(whole ? { trade: s.trade } : {}), ...(a.t !== t ? { drawT: a.t } : {}), ...(b.t !== t2 ? { drawT2: b.t } : {}) })
    }
    for (const p of l.pins ?? []) {
      const own = candleAt(candles, p.t)
      // On a chart of shorter candles the pin waits for the candle that closes with its own: not drawn before the rule fired.
      const c = far > 0 ? (candles[anchorIndex(candles, p.t, far, 'close', undefined, chartStep)] ?? null) : own
      if (!c) continue
      // A trade that ends after the last candle shown (a replay) keeps its result to itself; an arrow that is the result
      // itself (a past case, up or down) is a plain dot until then.
      const isHidden = p.until !== undefined && !isOut(p.until)
      const dir = isHidden && p.isResult ? 'dot' : p.dir
      const t = far > 0 ? (own?.t ?? p.t) : c.t
      out.push({ coin, kind: 'pin', price: p.price ?? (dir === 'up' ? c.l : dir === 'down' ? c.h : c.c), t, dir, label: isHidden ? '' : (p.label ?? ''), ...(l.ink ? { ink: l.ink } : {}), ...(c.t !== t ? { drawT: c.t } : {}) })
    }
  }
  return out
}

/**
 * One line per coin for Claude: what each layer holds and where it draws. With the chart's candle length, a layer whose
 * place depends on its own interval says both when they differ: "made on 1h, shown on 15m".
 */
export function layersLine(layers: readonly Layer[], coin: string, studies: readonly Study[], chartStep = 0): string {
  const mine = layers.filter(l => l.coin === coin)
  if (mine.length === 0) return ''
  const shown = new Set(studies.map(s => s.id))
  // The chart draws two panes under the price: the first two studies that want one, in the order added (indicators
  // before layers). A layer after them is kept but not drawn.
  const panes = new Set(studies.filter(s => s.pane === 'lower').slice(0, 2).map(s => s.id))
  const where = (l: Layer): string => {
    const id = `layer ${l.name}`
    if (!shown.has(id)) return `${l.pane === 'price' ? 'on the price chart' : 'own pane'}, none on the candles shown`
    if (l.pane === 'price') return 'on the price chart'
    return panes.has(id) ? 'own pane' : 'own pane, not drawn: the chart has two panes under the price and earlier ones take them'
  }
  const parts = mine.map(l => {
    const bits: string[] = []
    if (l.points?.length) bits.push(`line, ${l.points.length} points, ${where(l)}`)
    if (l.pins?.length) bits.push(`${l.pins.length} pin${l.pins.length === 1 ? '' : 's'}`)
    const trades = (l.spans ?? []).filter(s => s.trade)
    const plain = (l.spans?.length ?? 0) - trades.length
    // No count or tally: in a replay some of these trades end after the candles shown. Drawn as the chart draws them: a
    // dashed line from the entry to the exit, the stop and take profit zones (when the rule had them) on the trade in
    // focus only; older ones without their prices keep a box between their entry and exit closes.
    if (trades.length > 0) {
      const infos = trades.map(s => tradeInfoOf(s.info))
      const levels = [...(infos.some(i => i?.stop !== undefined) ? ['stop'] : []), ...(infos.some(i => i?.take !== undefined) ? ['take profit'] : [])]
      bits.push(infos.every(i => i === null) ? 'trades as boxes from entry to exit close' : `trades as dashed lines: entry, exit${levels.length > 0 ? `, ${levels.join(' and ')} zones on the trade in focus` : ''}`)
    }
    if (plain > 0) bits.push(`${plain} span${plain === 1 ? '' : 's'}`)
    const made = madeOn(l)
    if (made && chartStep > 0 && made.step !== chartStep && (made.anchor === 'close' || l.byCandle) && intervalWord(made.step) && intervalWord(chartStep)) bits.push(`made on ${intervalWord(made.step)}, shown on ${intervalWord(chartStep)}`)
    return `${l.name} (${bits.join(', ')})`
  })
  return `Layers: ${parts.join(' · ')}.`
}

/**
 * Saved layers read back: whatever does not fit the shape is dropped. A layer kept by 1.5.3 passes as it is; a candle
 * length that is not one of Hyperliquid's intervals, or an anchor that is not 'close', is left off (the layer stays).
 */
export function layersFromStore(saved: unknown): Layer[] {
  if (!Array.isArray(saved)) return []
  const sound = (x: unknown): unknown => {
    const o = x as (Partial<Layer> & Record<string, unknown>) | null
    if (!o || typeof o !== 'object') return x
    const isBadStep = o.step !== undefined && !isKnownStep(o.step)
    const isBadAnchor = o.anchor !== undefined && o.anchor !== 'close'
    const isBadBy = o.byCandle !== undefined && o.byCandle !== true
    if (!isBadStep && !isBadAnchor && !isBadBy) return x
    const { step, anchor, byCandle, ...rest } = o
    return { ...rest, ...(isBadStep ? {} : step !== undefined ? { step } : {}), ...(isBadAnchor ? {} : anchor !== undefined ? { anchor } : {}), ...(isBadBy ? {} : byCandle !== undefined ? { byCandle } : {}) }
  }
  return (saved as unknown[]).map(sound).filter((x): x is Layer => {
    const o = x as Partial<Layer> | null
    return (
      !!o &&
      typeof o.coin === 'string' &&
      typeof o.name === 'string' &&
      (o.pane === 'price' || o.pane === 'lower') &&
      (o.points === undefined || (Array.isArray(o.points) && o.points.every(p => Array.isArray(p) && p.length === 2 && p.every(n => typeof n === 'number')))) &&
      (o.pins === undefined || Array.isArray(o.pins)) &&
      (o.spans === undefined || Array.isArray(o.spans))
    )
  })
}
