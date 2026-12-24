// The honest test: enter when A, exit when B (or after N candles), long or short, with fees and funding.
// Every result is split into the part the person could tune on ("seen", the first 70%) and the part held back
// ("unseen", the last 30%), checks nearby settings on the seen part only, counts the tries on each coin, and ends
// with one plain line on how likely luck alone is. Pure: no `$`.

import type { Candle } from '../types'
import { MIN_CASES, conditionSeries, conditionWarmup, parseCondition, pct, day } from './history'
import { SERIES, evalFormula, parseFormula, printFormula } from './formula'
import type { Node } from './formula'
import type { Condition } from './history'
import { LOW_POWER, MIN_SCORED, SPA_ALPHA, SPA_DRAWS, barReturns, blockLength, spaTest } from './spa'
import type { Spa } from './spa'

/** Hyperliquid's base taker fee per side (0.045%); the person can give their own. */
export const FEE_DEFAULT = 0.00045
export const SEEN_SHARE = 0.7
export const HOLD_DEFAULT = 10
/** Fewer unseen trades than this and the luck line says so instead of a number. */
export const MIN_UNSEEN = MIN_SCORED
export const MAX_TRIES_KEPT = 300

export type Funding = { t: number; rate: number }

export type TestSpec = {
  enter: Condition
  exit: Condition | null
  /** Exit after this many candles at most (null: only on the exit condition). */
  hold: number | null
  side: 'long' | 'short'
  /** Fee per side as a fraction (0.00045 is 0.045%). */
  fee: number
  /** A stop and a take profit as fractions of the entry price (0.04 is 4%), when the rule sets them. */
  stop?: number
  take?: number
}

/** `open`: still running at the last candle, valued at its close (dropping it would hide the trades that never came back). */
export type Trade = { i: number; j: number; t: number; t2: number; ret: number; gross: number; funding: number; open?: boolean; px?: number; why?: 'stop' | 'take' }

export type PartResult = {
  trades: Trade[]
  n: number
  winShare: number
  avg: number
  total: number
  maxDrawdown: number
  /** Holding the coin (long) or being short it the whole part, for scale. */
  hold: number
  tStat: number
}

/** "enter when rsi < 30, exit when rsi > 50, short, hold 24, fee 0.02%": the spec from words, or an error. */
export function parseTest(o: { enter?: unknown; exit?: unknown; hold?: unknown; side?: unknown; fee?: unknown; stop?: unknown; take?: unknown }): TestSpec | { error: string } {
  if (typeof o.enter !== 'string' || o.enter.trim() === '') return { error: 'Say when to enter, e.g. enter "rsi < 30", and when to exit, e.g. exit "rsi > 50" or hold 10.' }
  const enter = parseCondition(o.enter)
  // "Enter: ta.ema: ...", not "Enter: Scan: ta.ema: ...": the part is said once.
  if ('error' in enter) return { error: `Enter: ${enter.error.replace(/^Scan: /, '')}` }
  let exit: Condition | null = null
  if (typeof o.exit === 'string' && o.exit.trim() !== '') {
    const x = parseCondition(o.exit)
    if ('error' in x) return { error: `Exit: ${x.error.replace(/^Scan: /, '')}` }
    exit = x
  }
  const h = Number(o.hold)
  const hold = Number.isFinite(h) && h >= 1 ? Math.min(1000, Math.round(h)) : exit ? null : HOLD_DEFAULT
  const side = typeof o.side === 'string' && /^short$/i.test(o.side.trim()) ? 'short' : 'long'
  // The fee comes in %, as a word ("0.02%") or a number (0.045 = 0.045%).
  const f = (typeof o.fee === 'string' ? Number(o.fee.replace('%', '')) : Number(o.fee)) / 100
  const fee = feeGiven(o.fee) && Number.isFinite(f) && f >= 0 && f < 0.01 ? f : FEE_DEFAULT
  const stop = stopPct(o.stop)
  const take = stopPct(o.take)
  if (stop === 'bad') return { error: 'Stop: a % under the entry price from 0.1 to 50, e.g. stop 4%.' }
  if (take === 'bad') return { error: 'Take profit: a % past the entry price from 0.1 to 500, e.g. take profit 10%.' }
  if (stop !== null && stop > 0.5) return { error: 'Stop: a % under the entry price from 0.1 to 50, e.g. stop 4%.' }
  return { enter, exit, hold, side, fee, ...(stop !== null ? { stop } : {}), ...(take !== null ? { take } : {}) }
}

/** A stop or take profit in % (a number or "4%") as a fraction; null when not given, 'bad' when it is no such %. */
function stopPct(v: unknown): number | null | 'bad' {
  if (v === undefined || v === null || v === '') return null
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v.replace('%', '').trim()) : NaN
  if (!Number.isFinite(n) || n < 0.1 || n > 500) return 'bad'
  return Number((n / 100).toFixed(6))
}

/** How many % a stop or take profit is, as said back: "4", "2.5". */
export const stopSaid = (f: number) => String(Number((f * 100).toFixed(4)))

/** One interval for the whole test: with two, it would run on one of them and quietly drop the other. Checked where a new test comes in, not on saved ones. */
export function intervalClash(spec: TestSpec, ...asked: unknown[]): string | null {
  const said = asked.map(a => (typeof a === 'string' && a.trim() !== '' ? a.trim().toLowerCase() : null))
  const all = [...new Set([...said, spec.enter.interval, spec.exit?.interval ?? null].filter((x): x is string => x !== null))]
  return all.length > 1 ? `One interval for the whole test, said once at the end, e.g. rsi < 30 exit rsi > 50 on 4h (this one says ${all.join(' and ')}).` : null
}

/**
 * A part no candle can make true, and the form that works: a price past the highest or lowest of candles that include
 * its own ("close > ta.highest(high, 20)"). Checked where a new test comes in, as intervalClash is; null when all can be.
 */
export function neverTrue(spec: TestSpec): { why: string; works: string } | null {
  for (const p of [...spec.enter.parts, ...(spec.exit?.parts ?? [])]) {
    const isOver = p.op === '>' || p.op === 'crosses above'
    if (!isOver && p.op !== '<' && p.op !== 'crosses below') continue
    const [over, under] = isOver ? [p.left, p.right] : [p.right, p.left]
    for (const [own, edge, fn, end, op] of [[over, under, 'ta.highest', 'high', '>='], [under, over, 'ta.lowest', 'low', '<=']] as const) {
      if (edge.t !== 'call' || edge.fn !== fn) continue
      const [src, len] = edge.args.map(a => printFormula(a))
      const isPrice = own.t === 'var' && own.name !== 'volume' && (SERIES as readonly string[]).includes(own.name)
      if (printFormula(own) === src || (isPrice && src === end)) return { why: `${p.text} can never be true, as the last ${len} candles include this one`, works: `${src} ${op} ${printFormula(edge)}` }
    }
  }
  return null
}

/** Whether a fee was given at all: a number, or words with a number in them. null, '' or nothing is "not given" (never 0%). */
export function feeGiven(fee: unknown): boolean {
  return typeof fee === 'number' || (typeof fee === 'string' && fee.replace('%', '').trim() !== '')
}

/** One spec as text, the same for the same test: what the try counter counts. */
export function specKey(s: TestSpec): string {
  return [`enter ${s.enter.text}`, s.exit ? `exit ${s.exit.text}` : '', s.hold !== null ? `hold ${s.hold}` : '', s.side, s.stop !== undefined ? `stop ${stopSaid(s.stop)}%` : '', s.take !== undefined ? `take profit ${stopSaid(s.take)}%` : ''].filter(x => x !== '').join(' · ')
}

/** Funding paid by a long over (from, to]: the sum of hourly rates settled in between (a short gets it). */
export function fundingBetween(funding: readonly Funding[], from: number, to: number): number {
  let lo = 0
  let hi = funding.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if ((funding[mid] as Funding).t <= from) lo = mid + 1
    else hi = mid
  }
  let sum = 0
  for (let k = lo; k < funding.length && (funding[k] as Funding).t <= to; k++) sum += (funding[k] as Funding).rate
  return sum
}

/**
 * The candles with funding attached for conditions that read it: the average hourly rate over each candle's hours
 * (after its open, up to its close) as %/yr, so a candle only knows the funding of its own past. null where no rate
 * was read (before the first row, or a gap).
 */
export function withFunding(candles: readonly Candle[], funding: readonly Funding[]): Candle[] {
  const step = candles.length > 1 ? (candles[1] as Candle).t - (candles[0] as Candle).t : 3_600_000
  let k = 0
  return candles.map(c => {
    while (k < funding.length && (funding[k] as Funding).t <= c.t) k++
    let sum = 0
    let n = 0
    for (let q = k; q < funding.length && (funding[q] as Funding).t <= c.t + step; q++) {
      sum += (funding[q] as Funding).rate
      n++
    }
    return { ...c, f: n > 0 ? (sum / n) * 24 * 365 * 100 : null }
  })
}

/** For a condition that reads funding: from when it was read, and a word if Hyperliquid stopped answering early. */
export function fundingNote(candles: readonly Candle[], isComplete: boolean, venue = 'Hyperliquid'): string {
  const first = candles.find(c => c.f !== null && c.f !== undefined)
  if (!first) return 'No funding could be read for these candles, so a condition on funding never holds. Ask again in a minute.'
  const from = first === candles[0] ? '' : `Funding (%/yr) is read from ${day(first.t)} UTC; candles before it don't count. `
  const short = isComplete ? '' : `${venue} stopped answering before all funding was read, so the latest candles without it don't count. `
  return (from + short).trim()
}

/**
 * Runs the test over closed candles: in at the close of a candle where A holds, out at the close of a later candle
 * where B holds or `hold` candles on, one trade at a time. Each trade pays the fee twice; funding is paid (long, rate
 * above 0) or got per hour held, from `funding` where it reaches. Only entries in [start, end) are taken.
 */
export function runTest(spec: TestSpec, candles: readonly Candle[], funding: readonly Funding[], start = 0, end = candles.length): Trade[] {
  const a = conditionSeries(spec.enter, candles)
  const b = spec.exit ? conditionSeries(spec.exit, candles) : null
  const step = candles.length > 1 ? (candles[1] as Candle).t - (candles[0] as Candle).t : 3_600_000
  const sign = spec.side === 'long' ? 1 : -1
  const hasStops = spec.stop !== undefined || spec.take !== undefined
  const trades: Trade[] = []
  let i = Math.max(1, start)
  while (i < end && i < candles.length - 1) {
    if (a[i] !== true) {
      i++
      continue
    }
    const k = candles[i] as Candle
    const stop = spec.stop !== undefined ? k.c * (1 - sign * spec.stop) : undefined
    const take = spec.take !== undefined ? k.c * (1 + sign * spec.take) : undefined
    let j = -1
    let fill: { price: number; why: 'stop' | 'take' } | null = null
    for (let q = i + 1; q < candles.length; q++) {
      // A stop or take profit is reached inside the candle, before its close, so it goes first.
      fill = hasStops ? stopFill(spec.side, candles[q] as Candle, stop, take) : null
      if (fill || (b && b[q] === true) || (spec.hold !== null && q - i >= spec.hold)) {
        j = q
        break
      }
    }
    // A trade still open at the last candle is valued at its close. Leaving it out would drop exactly the trades
    // that went against the rule and never came back, and make any rule look better than it is.
    const open = j < 0
    if (open) j = candles.length - 1
    const x = candles[j] as Candle
    const gross = sign * ((fill ? fill.price : x.c) / k.c - 1)
    const fund = -sign * fundingBetween(funding, k.t + step, x.t + step)
    trades.push({ i, j, t: k.t, t2: x.t, gross, funding: fund, ret: gross + fund - 2 * spec.fee, ...(open ? { open: true } : {}), ...(fill ? { px: fill.price, why: fill.why } : {}) })
    i = j + 1
  }
  return trades
}

/**
 * Where a stop or take profit fills inside one candle, as TradingView's Strategy Tester fills them: through the level
 * at the open, at the open; else the side of the candle nearer its open is taken as reached first. Null when neither.
 */
export function stopFill(side: 'long' | 'short', c: Candle, stop: number | undefined, take: number | undefined): { price: number; why: 'stop' | 'take' } | null {
  const highFirst = Math.abs(c.o - c.h) < Math.abs(c.o - c.l)
  const s = side === 'long' ? 1 : -1
  // "Past" a level: under it for a long's stop or a short's take profit, over it for the others.
  const past = (p: number, level: number, down: boolean) => (down ? p <= level : p >= level)
  const stopDown = s === 1
  if (stop !== undefined && past(c.o, stop, stopDown)) return { price: c.o, why: 'stop' }
  if (take !== undefined && past(c.o, take, !stopDown)) return { price: c.o, why: 'take' }
  const hitStop = stop !== undefined && past(stopDown ? c.l : c.h, stop, stopDown)
  const hitTake = take !== undefined && past(stopDown ? c.h : c.l, take, !stopDown)
  // A long's take profit is up (the high), its stop down (the low); a short's the other way round.
  const takeFirst = stopDown ? highFirst : !highFirst
  if (hitTake && (takeFirst || !hitStop)) return { price: take as number, why: 'take' }
  if (hitStop) return { price: stop as number, why: 'stop' }
  return null
}

/**
 * The running total after one more trade, each trade on all of it: never under 0. A trade that loses more than 100%
 * (a short through a rally that more than doubles) loses everything, and nothing is left to win back or lose again.
 */
export function runningTotal(eq: number, ret: number): number {
  return Math.max(0, eq * (1 + ret))
}

/** Holding the coin while its price moved by `move`, or one short over it: a short can lose no more than all of it (see runningTotal). */
export function holdMade(move: number, side: 'long' | 'short'): number {
  return side === 'long' ? move : Math.max(-1, -move)
}

export function partResult(trades: readonly Trade[], candles: readonly Candle[], from: number, to: number, side: 'long' | 'short'): PartResult {
  const rets = trades.map(t => t.ret)
  const n = rets.length
  const avg = n ? rets.reduce((p, q) => p + q, 0) / n : 0
  const sd = n > 1 ? Math.sqrt(rets.reduce((p, q) => p + (q - avg) ** 2, 0) / (n - 1)) : 0
  let eq = 1
  let peak = 1
  let dd = 0
  for (const r of rets) {
    eq = runningTotal(eq, r)
    peak = Math.max(peak, eq)
    dd = Math.min(dd, eq / peak - 1)
  }
  const a = candles[from]
  const b = candles[Math.min(to, candles.length) - 1]
  const hold = a && b ? holdMade(b.c / a.c - 1, side) : 0
  return { trades: [...trades], n, winShare: n ? rets.filter(r => r > 0).length / n : 0, avg, total: eq - 1, maxDrawdown: dd, hold, tStat: sd > 0 ? avg / (sd / Math.sqrt(n)) : 0 }
}

/** The standard normal's upper tail: the chance noise alone gives a t this high (one side). */
export function upperTail(z: number): number {
  // Abramowitz-Stegun 7.1.26 through erfc; good to about 1e-7.
  const x = Math.abs(z) / Math.SQRT2
  const t = 1 / (1 + 0.3275911 * x)
  const erfc = t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429)))) * Math.exp(-x * x)
  return z >= 0 ? erfc / 2 : 1 - erfc / 2
}

/** The chance that the best of `tries` tries looks at least this good when each one alone does so with chance `p`. */
export function luckChance(p: number, tries: number): number {
  return 1 - Math.pow(1 - Math.min(1, Math.max(0, p)), Math.max(1, tries))
}

/** How many shuffled runs the luck check makes. */
export const SHUFFLES = 199

/** A small seeded random source, so the same test on the same candles always gives the same answer. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function seedOf(text: string): number {
  let h = 2166136261
  for (let k = 0; k < text.length; k++) h = Math.imul(h ^ text.charCodeAt(k), 16777619)
  return h >>> 0
}

/**
 * The same candles from `from` on in a random order: each candle kept as its moves from the close before (open,
 * high, low, close) and its volume, the order shuffled, prices rebuilt. Times and everything before `from` stay.
 * Any pattern in the order is gone; the size of the moves and the overall drift are the same.
 */
export function shuffledCandles(candles: readonly Candle[], from: number, rand: () => number): Candle[] {
  const out = candles.slice(0, from)
  const start = Math.max(1, from)
  const moves: { o: number; h: number; l: number; c: number; v: number }[] = []
  for (let i = start; i < candles.length; i++) {
    const prev = (candles[i - 1] as Candle).c
    const k = candles[i] as Candle
    moves.push({ o: k.o / prev, h: k.h / prev, l: k.l / prev, c: k.c / prev, v: k.v })
  }
  for (let k = moves.length - 1; k > 0; k--) {
    const r = Math.floor(rand() * (k + 1))
    const x = moves[k] as (typeof moves)[number]
    moves[k] = moves[r] as (typeof moves)[number]
    moves[r] = x
  }
  if (from < 1 && candles[0]) out.push(candles[0])
  let prev = (out.at(-1) as Candle | undefined)?.c ?? 1
  // Funding stays with its time, like the funding paid: only the order of the price moves is shuffled.
  moves.forEach((m, q) => {
    const src = candles[start + q] as Candle
    const t = src.t
    out.push({ t, o: prev * m.o, h: prev * m.h, l: prev * m.l, c: prev * m.c, v: m.v, ...(src.f !== undefined ? { f: src.f } : {}) })
    prev = prev * m.c
  })
  return out
}

export type Shuffle = { beat: number; runs: number; p: number }

/**
 * The luck check: the same rule, with the same fees and funding, on the unseen candles shuffled into a random order,
 * `runs` times. `p` is the share of runs (counting the real one) that did at least as well on average a trade.
 * If the rule only rode noise, the real order is just one more shuffle, so `p` is fair whatever the trades look like.
 */
export function shuffleCheck(spec: TestSpec, candles: readonly Candle[], funding: readonly Funding[], cut: number, avg: number, runs = SHUFFLES, seed = 1): Shuffle {
  const rand = seededRandom(seed)
  let beat = 0
  for (let r = 0; r < runs; r++) {
    const fake = shuffledCandles(candles, cut, rand)
    const trades = runTest(spec, fake, funding, cut)
    const a = trades.length ? trades.reduce((p, t) => p + t.ret, 0) / trades.length : -Infinity
    if (a >= avg) beat++
  }
  return { beat, runs, p: (beat + 1) / (runs + 1) }
}

/** Numbers in a condition that a person might have tuned, with where they sit in the text. */
function tunables(text: string): { at: number; len: number; value: number }[] {
  const out: { at: number; len: number; value: number }[] = []
  for (const m of text.matchAll(/(?<![\w.])(\d+(?:\.\d+)?)(?![\w.])/g)) {
    const v = Number(m[1])
    const before = text.slice(0, m.index).trimEnd()
    if (/\bon$/i.test(before)) continue
    if (v === 0) continue
    out.push({ at: m.index ?? 0, len: (m[1] ?? '').length, value: v })
  }
  return out
}

export type Nearby = { tried: number; positive: number; worst: number; best: number }

/**
 * Nearby settings, on the seen part only: each number in A, B and the hold moved by -20%, -10%, +10%, +20%, one at
 * a time. A setting whose neighbours mostly lose was likely tuned to noise.
 */
export function nearby(raw: { enter: string; exit?: string; hold: number | null; side: 'long' | 'short'; fee: number; stop?: number; take?: number }, candles: readonly Candle[], funding: readonly Funding[], cut: number): Nearby {
  const variants: { enter: string; exit?: string; hold: number | null }[] = []
  const steps = [0.8, 0.9, 1.1, 1.2]
  const move = (v: number, s: number) => (Number.isInteger(v) ? Math.max(1, Math.round(v * s)) : Number((v * s).toPrecision(4)))
  for (const which of ['enter', 'exit'] as const) {
    const text = which === 'enter' ? raw.enter : raw.exit
    if (!text) continue
    for (const n of tunables(text)) {
      for (const s of steps) {
        const v = move(n.value, s)
        if (v === n.value) continue
        const changed = text.slice(0, n.at) + String(v) + text.slice(n.at + n.len)
        variants.push({ enter: which === 'enter' ? changed : raw.enter, ...(raw.exit !== undefined ? { exit: which === 'exit' ? changed : raw.exit } : {}), hold: raw.hold })
      }
    }
  }
  if (raw.hold !== null) for (const s of steps) {
    const v = move(raw.hold, s)
    if (v !== raw.hold) variants.push({ enter: raw.enter, ...(raw.exit !== undefined ? { exit: raw.exit } : {}), hold: v })
  }
  let positive = 0
  let tried = 0
  let worst = Infinity
  let best = -Infinity
  const seen = candles.slice(0, cut)
  for (const v of variants.slice(0, 40)) {
    const spec = parseTest({ enter: v.enter, exit: v.exit, hold: v.hold ?? undefined, side: raw.side, fee: raw.fee * 100, stop: raw.stop !== undefined ? raw.stop * 100 : undefined, take: raw.take !== undefined ? raw.take * 100 : undefined })
    if ('error' in spec) continue
    const r = partResult(runTest(spec, seen, funding), candles, 0, cut, raw.side)
    if (r.n === 0) continue
    tried++
    if (r.total > 0) positive++
    worst = Math.min(worst, r.total)
    best = Math.max(best, r.total)
  }
  return { tried, positive, worst, best }
}

export type TestResult = {
  spec: TestSpec
  seen: PartResult
  unseen: PartResult
  cut: number
  near: Nearby
  /** The luck check on the unseen part across every try there (null when it had too few trades, or lost). */
  luck: Luck | null
  /** Different tests tried on this coin and interval so far. */
  tries: number
  /** The same on all the coin's timeframes together, when it is more: a rule tried on five of them is five looks. */
  coinTries?: number
  fundingFrom: number | null
  from: number
  to: number
  /** The first unseen candle's time. */
  cutT: number
  /** Earlier tries that count but could not be run again in the luck check. */
  older?: number
  /** The venue stopped answering before the funding was all read: the latest hours count none. */
  isFundingShort?: boolean
  /** An extra series the rule reads (open interest, DVOL, VIX) could not be read just now. */
  isExtraMissing?: boolean
  /** Where the candles and funding came from: Hyperliquid, or Binance for deep history. */
  venue: string
  /** Every trade, seen and unseen, by the market's mood when it opened. */
  moods: MoodRow[]
  /** Not run: the rule's averages are still settling where the unseen part starts (warm-up, candles it needs, candles read). */
  needs?: { warm: number; candles: number; read: number }
}

/** Where the unseen part starts on these candles: the last 30%, the same for every rule, test and swarm. */
export function sealIndex(length: number): number {
  return Math.min(length - 1, Math.max(1, Math.floor(length * SEEN_SHARE)))
}

/** Candles before a rule's first trade: the longest warm-up of its averages, entry or exit. */
export function specWarmup(s: TestSpec): number {
  return Math.max(conditionWarmup(s.enter), s.exit ? conditionWarmup(s.exit) : 0)
}

/**
 * Seen candles a swarm rule needs after its warm-up: each trade takes two candles at least (in at one close, out at a
 * later one, the next in after that), so with fewer it could never reach the MIN_SCORED trades a rule is judged on;
 * and its warm-up would start the seen part that late for every other rule in the swarm too.
 */
export const SEEN_ROOM = 2 * MIN_SCORED

/**
 * Whether a rule with this warm-up fits these candles: `room` seen candles left once its averages have settled.
 * A test needs one (its averages settled before the unseen part starts); a swarm rule SEEN_ROOM.
 */
export function seenFits(warm: number, length: number, room = SEEN_ROOM): boolean {
  return sealIndex(length) - warm >= room
}

/** The fewest candles a rule with this warm-up needs (see seenFits). */
export function candlesNeeded(warm: number, room = SEEN_ROOM): number {
  let n = Math.max(2, Math.ceil((warm + room) / SEEN_SHARE))
  while (!seenFits(warm, n, room)) n++
  while (n > 2 && seenFits(warm, n - 1, room)) n--
  return n
}

/** Where the unseen part starts for a test: the shared seal, never moved by the rule's warm-up. */
export function cutIndex(_spec: TestSpec, length: number): number {
  return sealIndex(length)
}

/** The whole honest test: seen and unseen parts, the nearby check on the seen part, the try count given. */
const share = (x: number) => `${Math.round(x * 100)}%`

/** One market mood and the trades that opened in it. */
export type MoodRow = { name: string; what: string; n: number; avg: number; win: number; sd: number }

const formulaOf = (text: string): Node => parseFormula(text) as Node

/**
 * The trades by the market's mood on the candle each opened at, read from that candle and the ones before only:
 * rising or falling (the close over or under its 200 EMA), calm or wild (the ATR, as a share of price, under or over
 * its own 200-candle average). A trade before either has settled is in no mood.
 */
export function moodSplit(trades: readonly Trade[], candles: readonly Candle[]): MoodRow[] {
  const ema = evalFormula(formulaOf('ta.ema(close, 200)'), candles)
  const vol = evalFormula(formulaOf('ta.atr(14) / close'), candles)
  const usual = evalFormula(formulaOf('ta.sma(ta.atr(14) / close, 200)'), candles)
  const close = (i: number) => (candles[i] as Candle).c
  const both = (a: number | null | undefined, b: number | null | undefined, f: (x: number, y: number) => boolean) => (a === null || a === undefined || b === null || b === undefined ? false : f(a, b))
  const moods: { name: string; what: string; is: (i: number) => boolean }[] = [
    { name: 'rising', what: 'close over its 200 EMA', is: i => both(close(i), ema[i], (x, y) => x > y) },
    { name: 'falling', what: 'close under it', is: i => both(close(i), ema[i], (x, y) => x <= y) },
    { name: 'calm', what: 'ATR under its 200-candle average', is: i => both(vol[i], usual[i], (x, y) => x <= y) },
    { name: 'wild', what: 'ATR over it', is: i => both(vol[i], usual[i], (x, y) => x > y) },
  ]
  return moods.map(m => {
    const rets = trades.filter(t => m.is(t.i)).map(t => t.ret)
    const n = rets.length
    const avg = n ? rets.reduce((a, b) => a + b, 0) / n : 0
    const sd = n > 1 ? Math.sqrt(rets.reduce((a, r) => a + (r - avg) ** 2, 0) / (n - 1)) : 0
    return { name: m.name, what: m.what, n, avg, win: n ? rets.filter(r => r > 0).length / n : 0, sd }
  })
}

/**
 * The mood of a pair the rule made money in, when the other side lost and the gap between them is over twice its
 * standard error (what noise alone rarely gives); null otherwise, so a small wobble around zero is never a verdict.
 */
export function moodCarries(a: MoodRow, b: MoodRow): MoodRow | null {
  if (a.n < MIN_CASES || b.n < MIN_CASES) return null
  const [good, bad] = a.avg >= b.avg ? [a, b] : [b, a]
  if (!(good.avg > 0 && bad.avg < 0)) return null
  const se = Math.sqrt(good.sd ** 2 / good.n + bad.sd ** 2 / bad.n)
  return good.avg - bad.avg > 2 * se ? good : null
}

/** The moods in a line (no numbers under MIN_CASES trades), and a plain word when one mood clearly carries the result. */
export function moodLine(moods: readonly MoodRow[], all: number): string | null {
  if (all < MIN_CASES || moods.every(m => m.n === 0)) return null
  const row = (m: MoodRow) => `${m.name} (${m.what}) ${m.n} trade${m.n === 1 ? '' : 's'}${m.n < MIN_CASES ? ': under 10, no numbers' : `, average ${pct(m.avg)}, ${share(m.win)} won`}`
  // Trades opened before the 200-candle averages settled have no mood; said with their count, only when there are some.
  // The smaller gap: the 200 EMA settles before the 200-candle ATR average, so a trade can have a trend mood and no other.
  const moodless = Math.max(0, Math.min(...[0, 2].map(i => all - (moods[i]?.n ?? 0) - (moods[i + 1]?.n ?? 0))))
  const early = moodless === 0 ? '' : `; ${moodless} opened before the 200-candle averages settled and ${moodless === 1 ? 'has' : 'have'} none`
  const parts = [`Market mood (${all} trades, seen and unseen, by the mood when each opened${early}): ${moods.map(row).join(' · ')}.`]
  const carry = [moods[0] && moods[1] ? moodCarries(moods[0], moods[1]) : null, moods[2] && moods[3] ? moodCarries(moods[2], moods[3]) : null].filter((m): m is MoodRow => m !== null)
  if (carry.length > 0) parts.push(`It made money only while the market was ${carry.map(m => m.name).join(', and only while it was ')}, by more than noise usually gives: it may just ride ${carry.length > 1 ? 'those moods' : 'that mood'}.`)
  return parts.join(' ')
}

/**
 * Each rule's chance of looking this good by luck, adjusted stepwise: the chance its verdict stands on. The luck check
 * names the rules that beat luck step by step (those clear of the strongest of all the rules first, then those clear
 * of the strongest of the rest, and so on), so each rule is measured against the rules still in play at the step that
 * judged it, never against ones already shown to beat luck; and no rule reads lower than a stronger one. So a rule
 * that beats luck reads SPA_ALPHA or under and one that does not reads over it. spaTest's own `adjusted` measures every
 * rule against all of them at once, which can read "71% of the time" next to a rule that beat luck at a later step.
 * Each step is spaTest again on the rules left, with the same draws, block and seed (the same reshuffles), so it
 * repeats spaTest's own steps exactly. `need`: the rules that beat luck whose chance is wanted; the steps stop once
 * those are settled (none: no step past the first, so every chance is spaTest's own). A rule that does not beat luck
 * reads its chance at the last step run, over SPA_ALPHA at every step.
 */
export function stepChances(rows: readonly Float64Array[], opts: { draws?: number; block: number; seed?: number }, full: Spa = spaTest(rows, opts), need: readonly number[] = full.survivors): number[] {
  const B = full.draws
  // The most reshuffles at or past a rule's score that still let it beat luck at a step: spaTest's own cut.
  const most = B - 1 - Math.min(B - 1, Math.ceil((1 - SPA_ALPHA) * (B + 1)) - 1)
  const judged = rows.map(() => 1)
  const done = new Set<number>()
  let rest = rows.map((_, k) => k)
  let s = full
  for (;;) {
    const over: number[] = []
    rest.forEach((k, j) => {
      const c = s.adjusted[j] ?? 1
      judged[k] = c
      if ((full.t[k] ?? 0) > 0 && Math.round(c * (B + 1)) - 1 <= most) over.push(k)
    })
    if (over.length === 0) break
    for (const k of over) done.add(k)
    rest = rest.filter(k => !done.has(k))
    if (rest.length === 0 || need.every(k => done.has(k))) break
    s = spaTest(rest.map(k => rows[k] as Float64Array), opts)
  }
  const out = rows.map(() => 1)
  let top = 0
  for (const k of rows.map((_, q) => q).sort((a, b) => (full.t[b] ?? 0) - (full.t[a] ?? 0))) {
    top = Math.max(top, judged[k] as number)
    out[k] = top
  }
  return out
}

/** The luck check's answer for one rule, judged together with every other try on the same unseen candles. */
export type Luck = {
  /** This rule's chance of looking this good by luck, out of all the tries (adjusted for them, stepwise: see stepChances). */
  p: number
  /** It beats luck stepwise at SPA_ALPHA. */
  survives: boolean
  /** Tries in the check (this one included) that traded on these candles. */
  family: number
  draws: number
  block: number
  /** Under LOW_POWER trades: a real effect can still be missed. */
  isLowPower: boolean
} & Added

/** What the coin's other timeframes did to a verdict (nothing here when no try there looked at the unseen part). */
export type Added = {
  /** Tries there that are in the chance. */
  away?: number
  /** Tries there that could not be run again, so they are not in it, by timeframe. */
  left?: { interval: string; n: number }[]
  /** The chance by the tries on this timeframe alone, when it beat luck by those and no longer does with the others. */
  own?: number
}

/** Up to this many tries on another timeframe count one by one; more are run there as one family, or still count as this many when they can't be. */
export const ONE_BY_ONE = 10
/** Draws for a rule judged alone: finer than SPA_DRAWS, as its chance is taken times the tries. */
export const ALONE_DRAWS = 10_000

/**
 * The tries on one other timeframe of the coin that looked at the unseen part: `n` are in the check, those of `family`
 * run again together on that timeframe's own candles, the others one by one; `left` could not be run again and are not in it.
 */
export type Elsewhere = { interval: string; n: number; left: number; family?: { specs: readonly TestSpec[]; candles: readonly Candle[] } }

/** A judged rule: its trades on candles [cut, end). */
export type Judged = { spec: TestSpec; trades: readonly Trade[]; candles: readonly Candle[]; cut: number }

/**
 * The chance that luck gives a rule its strength on the coin's other timeframes, all added up: a rule tried on five of
 * them had five goes at looking good. The sum is never under the true chance of them all together, so it is a little
 * strict, never kind. A few tries on a timeframe count one by one, each with the rule's own chance alone; more are run
 * as one family there (its unseen part, the market's own drift taken off, no funding), so 200 near-copies cost what the
 * best of them could reach by luck, not 200 times.
 */
export function chanceElsewhere(rule: Judged, elsewhere: readonly Elsewhere[]): number {
  if (!elsewhere.some(e => e.n > 0)) return 0
  const { spec, trades, candles, cut } = rule
  const row = barReturns(trades, candles, cut, candles.length, spec.side, spec.fee, true)
  const block = blockLength(stepOf(candles), trades.map(t => t.j - t.i), candles.length - cut)
  const alone = spaTest([row], { draws: ALONE_DRAWS, block, seed: seedOf(`${specKey(spec)}|${candles.length}|${candles.at(-1)?.t ?? 0}`) })
  const strength = alone.t[0] ?? 0
  if (!(strength > 0)) return 1
  let sum = 0
  for (const e of elsewhere) {
    if (e.family) sum += familyChance(e.family.specs, e.family.candles, strength)
    sum += Math.max(0, e.n - (e.family?.specs.length ?? 0)) * alone.p
  }
  return sum
}

/** The chance luck gives the best of these rules this strength on the unseen part of these candles. */
function familyChance(specs: readonly TestSpec[], candles: readonly Candle[], strength: number): number {
  const cut = sealIndex(candles.length)
  const holds: number[] = []
  const rows = specs.map(s => {
    const trades = runTest(s, candles, [], cut)
    for (const t of trades) holds.push(t.j - t.i)
    return barReturns(trades, candles, cut, candles.length, s.side, s.fee, true)
  })
  const seed = seedOf(`${specs.map(specKey).join('|')}|${candles.length}|${candles.at(-1)?.t ?? 0}`)
  return spaTest(rows, { block: blockLength(stepOf(candles), holds, candles.length - cut), seed }).chance(strength)
}

/** The time one candle spans. */
const stepOf = (candles: readonly Candle[]): number => (candles.length > 1 ? (candles[1] as Candle).t - (candles[0] as Candle).t : 3_600_000)

/** A verdict (its chance, whether it beats luck) with the coin's other timeframes added: it beats luck only while the sum is under the bar. */
export function addElsewhere(p: number, survives: boolean, rule: Judged, elsewhere: readonly Elsewhere[]): { p: number; survives: boolean } & Added {
  const left = elsewhere.filter(e => e.left > 0).map(e => ({ interval: e.interval, n: e.left }))
  const gone = left.length > 0 ? { left } : {}
  const away = elsewhere.reduce((a, e) => a + e.n, 0)
  if (away === 0) return { p, survives, ...gone }
  const all = Math.min(1, p + chanceElsewhere(rule, elsewhere))
  const isStill = survives && all <= SPA_ALPHA
  return { p: all, survives: isStill, away, ...(survives && !isStill ? { own: p } : {}), ...gone }
}

/** A test's result with the tries on the coin's other timeframes in its luck check (as it was when nothing was judged). */
export function testElsewhere(r: TestResult, candles: readonly Candle[], elsewhere: readonly Elsewhere[]): TestResult {
  if (!r.luck) return r
  return { ...r, luck: { ...r.luck, ...addElsewhere(r.luck.p, r.luck.survives, { spec: r.spec, trades: r.unseen.trades, candles, cut: r.cut }, elsewhere) } }
}

export type HonestOptions = {
  /** Bootstrap draws (SPA_DRAWS unless given). */
  draws?: number
  /** Every other try on this coin and interval that has looked at the unseen part, run again here on the same candles. */
  others?: readonly TestSpec[]
  venue?: string
}

/**
 * The luck check on candles [cut, end) for `spec` and the `others`: each as per-candle returns with the market's
 * own drift taken off, then Hansen's SPA across them all. Index 0 is `spec`.
 */
export function luckAcross(spec: TestSpec, others: readonly TestSpec[], candles: readonly Candle[], funding: readonly Funding[], cut: number, draws: number, first?: readonly Trade[]): Luck {
  const all = [spec, ...others]
  const holds: number[] = []
  const rows = all.map((s, k) => {
    const trades = k === 0 && first ? first : runTest(s, candles, funding, cut)
    if (k === 0) for (const t of trades) holds.push(t.j - t.i)
    return barReturns(trades, candles, cut, candles.length, s.side, s.fee, true)
  })
  const step = candles.length > 1 ? (candles[1] as Candle).t - (candles[0] as Candle).t : 3_600_000
  const block = blockLength(step, holds, candles.length - cut)
  const how = { draws, block, seed: seedOf(`${specKey(spec)}|${candles.length}|${candles.at(-1)?.t ?? 0}`) }
  const r = spaTest(rows, how)
  return { p: stepChances(rows, how, r, r.survivors.filter(k => k === 0))[0] ?? 1, survives: r.survivors.includes(0), family: Math.max(1, r.used), draws: r.draws, block: r.block, isLowPower: holds.length < LOW_POWER }
}

export function honestTest(spec: TestSpec, raw: { enter: string; exit?: string }, candles: readonly Candle[], funding: readonly Funding[], tries: number, opts: number | HonestOptions = {}): TestResult {
  const o: HonestOptions = typeof opts === 'number' ? { draws: opts } : opts
  const warm = specWarmup(spec)
  const cut = cutIndex(spec, candles.length)
  // Averages still settling when the unseen part starts: nothing is run, and the text says how many candles the rule
  // needs (no seen part from 1970, no unseen trades taken while they still settle). A test with any seen candles runs.
  if (!seenFits(warm, candles.length, 1)) {
    const none = partResult([], candles, 0, 0, spec.side)
    return {
      spec,
      seen: none,
      unseen: none,
      luck: null,
      cut,
      near: { tried: 0, positive: 0, worst: 0, best: 0 },
      tries,
      fundingFrom: funding[0]?.t ?? null,
      from: candles[0]?.t ?? 0,
      to: candles.at(-1)?.t ?? 0,
      cutT: (candles[cut] as Candle | undefined)?.t ?? 0,
      moods: [],
      venue: o.venue ?? 'Hyperliquid',
      needs: { warm, candles: candlesNeeded(warm, 1), read: candles.length },
    }
  }
  // The seen part never looks past the cut: its trades run on candles before it only.
  const seenTrades = runTest(spec, candles.slice(0, cut), funding, warm)
  const unseenTrades = runTest(spec, candles, funding, cut)
  const unseen = partResult(unseenTrades, candles, cut, candles.length, spec.side)
  const others = (o.others ?? []).filter(x => specKey(x) !== specKey(spec))
  const luck = unseen.n >= MIN_SCORED && unseen.avg > 0 ? luckAcross(spec, others, candles, funding, cut, o.draws ?? SPA_DRAWS, unseenTrades) : null
  return {
    spec,
    seen: partResult(seenTrades, candles, warm, cut, spec.side),
    unseen,
    luck,
    cut,
    near: nearby({ enter: raw.enter, ...(raw.exit ? { exit: raw.exit } : {}), hold: spec.hold, side: spec.side, fee: spec.fee, ...(spec.stop !== undefined ? { stop: spec.stop } : {}), ...(spec.take !== undefined ? { take: spec.take } : {}) }, candles, funding, cut),
    tries,
    fundingFrom: funding[0]?.t ?? null,
    from: (candles[warm] as Candle | undefined)?.t ?? 0,
    to: candles.at(-1)?.t ?? 0,
    cutT: (candles[cut] as Candle | undefined)?.t ?? 0,
    moods: moodSplit([...seenTrades, ...unseenTrades], candles),
    venue: o.venue ?? 'Hyperliquid',
  }
}

/** A test as words the desk reads back (the try ledger keeps these to run every try again): the fee always given. */
export function specWords(s: TestSpec): string {
  return `${s.enter.said}${s.exit ? ` exit ${s.exit.said}` : ''}${s.hold !== null ? ` hold ${s.hold}` : ''}${s.side === 'short' ? ' short' : ''}${stopWords(s)} fee ${Number((s.fee * 100).toFixed(4))}`
}

/** A rule's stop and take profit as words, " stop 4% take profit 10%", or nothing. */
export function stopWords(s: { stop?: number; take?: number }): string {
  return `${s.stop !== undefined ? ` stop ${stopSaid(s.stop)}%` : ''}${s.take !== undefined ? ` take profit ${stopSaid(s.take)}%` : ''}`
}

// A chance just over the bar never rounds down to it: "about 5%" next to "did not beat luck" reads as a pass.
export const chanceText = (c: number) => (c < 0.001 ? 'under 0.1%' : c < 0.01 ? `about ${(c * 100).toFixed(1)}%` : c > SPA_ALPHA && Math.round(c * 100) <= SPA_ALPHA * 100 ? `just over ${SPA_ALPHA * 100}%` : `about ${Math.round(c * 100)}%`)


function partLine(name: string, r: PartResult, side: 'long' | 'short', isSeen = false): string {
  if (r.n === 0) return `${name}: no trades.`
  // The seen part ends before now: a trade still running there is cut, not open.
  const open = r.trades.some(t => t.open) ? (isSeen ? ' (the last one cut where the seen part ends, valued there)' : ' (the last still open, valued at the latest close)') : ''
  if (r.n < MIN_CASES) return `${name}: ${r.n} trade${r.n === 1 ? '' : 's'}${open}: under ${MIN_CASES}, no numbers (${side === 'long' ? 'just holding' : 'just staying short'}: ${pct(r.hold, 1)}).`
  return `${name}: ${r.n} trade${r.n === 1 ? '' : 's'}${open}, ${share(r.winShare)} won, average ${pct(r.avg)} a trade, all together ${pct(r.total, 1)}, deepest drop ${pct(r.maxDrawdown, 1)}, counted at trade closes (${side === 'long' ? 'just holding' : 'just staying short'}: ${pct(r.hold, 1)}).`
}

/** "6 on other timeframes", "1 on another timeframe". */
export const onOthers = (n: number) => `${n} on ${n === 1 ? 'another timeframe' : 'other timeframes'}`
/** "6 tries on other timeframes", "1 try on another timeframe": where no tries are named before it. */
const triesOnOthers = (n: number) => onOthers(n).replace(' on ', n === 1 ? ' try on ' : ' tries on ')

/**
 * The tries on a coin over all its timeframes, "Try 9 on BTC (3 on 1h, 6 on other timeframes).", or '' when all of them
 * were on this one (the line then says "3 tries on BTC 1h so far", as before). `where` is the coin and the interval;
 * `many`: after a whole swarm, "Tries on BTC so far: 212 (200 on 4h, 12 on other timeframes).".
 */
export function triesSaid(r: { tries: number; coinTries?: number }, where: string, many = false): string {
  const all = r.coinTries ?? r.tries
  if (all <= r.tries) return ''
  const at = where.lastIndexOf(' ')
  const coin = where.slice(0, at)
  return `${many ? `Tries on ${coin} so far: ${all}` : `Try ${all} on ${coin}`} (${r.tries} on ${where.slice(at + 1)}, ${onOthers(all - r.tries)}).`
}

/** The plain luck line, from the unseen part only. */
export function luckLine(r: TestResult, where: string): string {
  const u = r.unseen
  // On more than one timeframe the count over all of them ends the line; else the tries here, in brackets.
  const all = triesSaid(r, where)
  const tail = all === '' ? '' : ` ${all}`
  // Judged alone though there are tries on other timeframes: none of them saw the unseen part, so the coin is named alone.
  const first = `the first try on ${all === '' ? where : where.slice(0, where.lastIndexOf(' '))} to see the unseen part`
  const tries = `${r.tries} ${r.tries === 1 ? 'try' : 'tries'} on ${where} so far`
  const here = all === '' ? ` (${tries})` : ''
  if (u.n < MIN_SCORED) return `Luck check: ${u.n} unseen trade${u.n === 1 ? '' : 's'}, too few to judge (${MIN_SCORED} needed${all === '' ? `; ${tries}` : ''}).${r.isExtraMissing ? '' : r.venue === 'Binance' ? ' A looser entry or a shorter interval gives more.' : ' A looser entry, a shorter interval or "deep" for years of candles gives more.'}${tail}`
  if (u.total <= 0 || u.avg <= 0) return `Luck check: on the unseen part it lost (${pct(u.total, 1)}), so whatever the seen part showed did not carry over${here}.${tail}`
  const l = r.luck
  if (!l) return `Luck check: not run${here}.${tail}`
  const away = l.away ?? 0
  const family =
    l.family > 1
      ? `judged with all ${l.family} tries on ${where} that saw the unseen part${away > 0 ? ` and ${onOthers(away)}` : ''}`
      : away > 0
        ? r.older
          ? `judged with ${triesOnOthers(away)} (earlier tries on ${where} could not be run again)`
          : `the first try on ${where} to see the unseen part, judged with ${triesOnOthers(away)}`
        : r.older
          ? 'judged on its own (earlier tries could not be run again)'
          : `judged on its own, ${first}`
  // It passed by the tries here and not with the others: said, so a changed verdict has its reason beside it.
  const raised = l.own !== undefined ? ` By the tries on ${where} alone it would be ${chanceText(l.own)}; the other timeframes tried add the rest.` : ''
  const how = `Luck check (${family}, the market's own drift taken off, ${l.draws} reshuffles in blocks of ${l.block} candles)`
  return l.survives
    ? `${how}: luck alone gives this ${chanceText(l.p)} of the time, so it beats luck${l.isLowPower ? ` (under ${LOW_POWER} trades, so a weak check)` : ''}. Still only history, so the next step is a new coin or a later stretch.${tail}`
    : `${how}: luck alone gives this ${chanceText(l.p)} of the time, so it does not stand out from luck.${raised}${l.isLowPower ? ` With under ${LOW_POWER} trades a real effect can still be missed.` : ''}${tail}`
}

/** Why a rule was not run, in a line: its averages need more candles than were read (see seenFits). */
export function needsLine(needs: NonNullable<TestResult['needs']>, venue: string, interval = ''): string {
  // On 1w "deep" adds nothing: Binance's weekly candles start in 2019, fewer than Hyperliquid already gives.
  const more = venue.startsWith('your file') ? '; a longer export has more' : venue === 'Binance' || interval === '1w' ? '; a shorter interval reads more candles' : '; "deep" reads years of candles'
  return `Not run: its averages take ${needs.warm} candles to settle, so this test needs at least ${needs.candles} candles and ${needs.read} were read. A shorter average needs fewer${more}.`
}

/** The nearby-settings verdict: most neighbours (3 in 4) made money, about half, or most lose. */
export function nearWords(share: number): string {
  if (share < 0.5) return ': most neighbours lose, so this setting looks tuned to noise'
  if (share < 0.75) return ': mixed, so the result leans on these exact numbers'
  return ': it holds up around this setting'
}

export function testText(r: TestResult, coin: string, interval: string, onChart: number): string {
  const s = r.spec
  const exitText = [s.exit ? `exit when ${s.exit.said}` : '', s.hold !== null ? `${s.exit ? 'or ' : 'exit '}after ${s.hold} candle${s.hold === 1 ? '' : 's'}` : ''].filter(x => x).join(' ') + stopWords(s).replace(' take profit', ', take profit').replace(/^ stop/, ', stop').replace(/^ take/, ', take')
  if (r.needs) return `Test: ${coin} ${interval} on ${r.venue}, ${s.side}, enter when ${s.enter.said}, ${exitText}.\n${needsLine(r.needs, r.venue, interval)}`
  const lines = [
    `Test: ${coin} ${interval} on ${r.venue}, ${s.side}, enter when ${s.enter.said}, ${exitText}. Fee ${(s.fee * 100).toFixed(3)}% a side${r.fundingFrom === null ? (r.isFundingShort ? `, funding not read (${r.venue} was busy; ask again in a minute)` : ', funding not counted (no history)') : `, funding from ${day(r.fundingFrom).slice(0, 10)} on${r.isFundingShort ? ` (${r.venue} was busy, so the latest hours count none; ask again in a minute for all of it)` : ''}`}. ${day(r.from)} to ${day(r.to)} UTC; unseen part from ${day(r.cutT)} on.`,
    partLine('Unseen (last 30%, the part that counts)', r.unseen, s.side),
    partLine('Seen (first 70%)', r.seen, s.side, true),
  ]
  if (r.unseen.n > 0) {
    const fees = r.unseen.trades.length * 2 * s.fee
    const fund = r.unseen.trades.reduce((p, t) => p + t.funding, 0)
    lines.push(`Unseen costs: fees ${pct(-fees, 2)}, funding ${pct(fund, 2)} (summed over trades).`)
    if (s.stop !== undefined || s.take !== undefined) {
      const at = (w: 'stop' | 'take') => r.unseen.trades.filter(t => t.why === w).length
      const rest = r.unseen.n - at('stop') - at('take')
      lines.push(`Unseen exits: ${[s.stop !== undefined ? `${at('stop')} at the stop` : '', s.take !== undefined ? `${at('take')} at the take profit` : '', `${rest} by the rule`].filter(x => x).join(', ')}.`)
    }
  }
  if (r.near.tried > 0)
    lines.push(`Nearby settings (seen part, each number moved 10-20%): ${r.near.positive} of ${r.near.tried} made money, from ${pct(r.near.worst, 1)} to ${pct(r.near.best, 1)}${nearWords(r.near.positive / r.near.tried)}.`)
  const mood = moodLine(r.moods, r.seen.n + r.unseen.n)
  if (mood) lines.push(mood)
  lines.push(luckLine(r, `${coin} ${interval}`))
  if (onChart > 0)
    lines.push(
      onChart < r.unseen.n
        ? `${onChart} of the ${r.unseen.n} unseen trades pinned on the chart, the ones in view (layer "test").`
        : `${onChart} unseen trade${onChart === 1 ? '' : 's'} pinned on the chart (layer "test").`,
    )
  return lines.join('\n')
}

/** The chance at least k of m independent checks pass a bar of p by luck alone. */
export function binomTail(k: number, m: number, p: number): number {
  if (k <= 0) return 1
  let total = 0
  let c = 1
  for (let i = 0; i <= m; i++) {
    if (i > 0) c = (c * (m - i + 1)) / i
    if (i >= k) total += c * p ** i * (1 - p) ** (m - i)
  }
  return Math.min(1, total)
}

/** One coin of a test across coins: its result, or why there is none. */
export type CoinRow = { coin: string; r: TestResult | null; note?: string }

/** The bar each coin's luck check has to pass. */
export const LUCK_BAR = 0.05

/**
 * Whether a rule held on a coin's unseen part: enough trades to judge, made money all together and on average, and
 * beat luck. The one rule the cross-coin line and the Workshop both count by.
 */
export function coinHeld(r: TestResult): boolean {
  const u = r.unseen
  return u.n >= MIN_UNSEEN && u.total > 0 && u.avg > 0 && r.luck?.survives === true
}

/** The same test on several coins: each coin's unseen part in a line, then how many held and how likely luck gives that. */
export function acrossText(rows: readonly CoinRow[], interval: string): string {
  const ok = rows.filter((x): x is CoinRow & { r: TestResult } => x.r !== null)
  const first = ok[0]?.r.spec
  const lines: string[] = []
  if (first) {
    const exitText = [first.exit ? `exit when ${first.exit.said}` : '', first.hold !== null ? `${first.exit ? 'or ' : 'exit '}after ${first.hold} candle${first.hold === 1 ? '' : 's'}` : ''].filter(x => x).join(' ') + stopWords(first).replace(' take profit', ', take profit').replace(/^ stop/, ', stop').replace(/^ take/, ', take')
    lines.push(`Test across ${rows.length} coins on ${interval}: ${first.side}, enter when ${first.enter.said}, ${exitText}. Fee ${(first.fee * 100).toFixed(3)}% a side and each coin's real funding. Only each coin's unseen last 30% is shown; every coin counts as a try on that coin.`)
  }
  let passed = 0
  let made = 0
  // Coins with numbers (MIN_CASES unseen trades or more): the only ones "made money" counts.
  let counted = 0
  let unrun = 0
  for (const row of rows) {
    if (!row.r) {
      lines.push(`· ${row.coin}: ${row.note ?? 'no result'}.`)
      continue
    }
    const u = row.r.unseen
    const all = row.r.coinTries ?? row.r.tries
    // On more than one timeframe: the coin's tries on all of them, then those on this one.
    const tries = all > row.r.tries ? `${all} tries, ${row.r.tries} on ${interval}` : `${row.r.tries} ${row.r.tries === 1 ? 'try' : 'tries'}`
    if (row.r.needs) {
      unrun++
      lines.push(`· ${row.coin}: not run, its averages take ${row.r.needs.warm} candles to settle, so it needs at least ${row.r.needs.candles} candles and ${row.r.needs.read} were read.`)
      continue
    }
    if (u.n === 0) {
      lines.push(`· ${row.coin}: no unseen trades (${tries}).`)
      continue
    }
    if (u.n >= MIN_CASES) {
      counted++
      if (u.total > 0) made++
    }
    const head = `· ${row.coin}: ${u.n} trade${u.n === 1 ? '' : 's'}, ${share(u.winShare)} won, average ${pct(u.avg)} a trade, all together ${pct(u.total, 1)}`
    const l = row.r.luck
    if (u.n < MIN_CASES) lines.push(`· ${row.coin}: ${u.n} trade${u.n === 1 ? '' : 's'}: under ${MIN_CASES}, no numbers (${tries}).`)
    else if (u.n < MIN_UNSEEN) lines.push(`${head}; too few trades to judge (${MIN_UNSEEN} needed, ${tries}).`)
    else if (u.total <= 0 || u.avg <= 0 || !l) lines.push(`${head}; lost, so no luck check (${tries}).`)
    else {
      if (coinHeld(row.r)) passed++
      lines.push(`${head}; luck alone gives this ${chanceText(l.p)} of the time, judged with ${l.family} ${l.family === 1 ? 'try' : 'tries'} there${l.away ? ` and ${onOthers(l.away)}` : ''}${l.left ? ` (${l.left.reduce((a, x) => a + x.n, 0)} more could not be run again)` : ''}${l.survives ? ': beats luck' : ''} (${tries}).`)
    }
  }
  // Coins actually run: one whose averages need more candles than it has was never tested, so it is no chance for luck.
  const m = ok.length - unrun
  if (m > 0) {
    lines.push(
      counted === m
        ? `Made money on the unseen part on ${made} of ${m} coin${m === 1 ? '' : 's'}.`
        : counted === 0
          ? `No coin had ${MIN_CASES} unseen trades or more, so none counts as making money or not.`
          : `Made money on the unseen part on ${made} of the ${counted} coin${counted === 1 ? '' : 's'} with ${MIN_CASES} unseen trades or more.`,
    )
    if (passed === 0) lines.push(`Luck check: no coin passed it on its own, so nothing here stands out from luck.`)
    else {
      const tail = binomTail(passed, m, LUCK_BAR)
      const chance = tail < 0.01 ? 'under 1%' : `about ${Math.round(tail * 100)}%`
      lines.push(
        `Luck check: ${passed} of ${m} coin${m === 1 ? '' : 's'} passed it (luck alone under ${Math.round(LUCK_BAR * 100)}% on that coin). With ${m} coins tried, luck alone gives ${passed === 1 ? 'at least one' : `${passed} or more`} like that ${chance} of the time${tail < LUCK_BAR ? ': it holds across coins, still only history' : ', so across coins it could well be luck'}.`,
      )
    }
  }
  return lines.join('\n')
}
