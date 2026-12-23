// Looking back past the candles the chart holds. The live chart keeps its last 300 candles; Earlier, a Trades pick and
// a test's own read fill a session cache of closed candles (up to 5,000 a chart, all Hyperliquid gives), and the chart
// looked back on is a window cut out of that cache. Closed candles never change, so the cache only tops up. The render
// reads it and never fetches: only a press (or a tool run) does. Pure but for the cache itself; the engine's parts
// (the clock, the candle read, the atoms, the toast) are passed in.

import type { Candle, PastView, ReachStatus } from '../types'
import { CANDLES_WANTED, INTERVALS } from './data'

/** The most closed candles kept for one chart: what one Hyperliquid read gives. */
export const REACH_MAX = 5000
/** Charts kept at once; the one filled longest ago makes room. */
export const REACH_CHARTS = 8
/** Said on the past line while a press reads older candles. */
export const REACH_LOADING = 'Loading older candles…'
/** Said when the read of older candles failed: nothing moved. */
export const REACH_FAILED = 'The older candles could not be read just now. Press Earlier again in a moment.'
/** Said by Later and Now on a chart that is live already. */
export const LIVE_ALREADY = 'The chart is live.'

type Held = { candles: Candle[]; isAll: boolean; at: number }

/** Closed candles by chart ("BTC 15m"), oldest first, each chart one run with no hole. Apart from the history lab's cache. */
const reachCache = new Map<string, Held>()
/** Reads on their way, one per chart: a second press waits for the first one's answer. */
const flights = new Map<string, Promise<ReachStatus>>()

export const reachKey = (coin: string, interval: string): string => `${coin} ${interval}`
const stepOf = (interval: string): number => INTERVALS[interval] ?? 3_600_000

/** Empties the cache (a test starts clean). */
export function reachReset(): void {
  reachCache.clear()
  flights.clear()
}

/** The closed candles kept for a chart, oldest first; none before a press or a test filled it. */
export function reachHeld(coin: string, interval: string): readonly Candle[] {
  return reachCache.get(reachKey(coin, interval))?.candles ?? []
}

/** What the cache holds for a chart, as the `reach` atom says it; null when it holds nothing. */
export function reachStatus(coin: string, interval: string, isLoading = false): ReachStatus | null {
  const got = reachCache.get(reachKey(coin, interval))
  const first = got?.candles[0]
  if (!got || !first) return isLoading ? { coin, interval, isLoading, from: 0, count: 0, isAll: false } : null
  return { coin, interval, isLoading, from: first.t, count: got.candles.length, isAll: got.isAll }
}

/** Two runs of candles as one, by open time, the later read winning a shared candle; the newest REACH_MAX stay. */
function merged(a: readonly Candle[], b: readonly Candle[]): Candle[] {
  const byT = new Map<number, Candle>()
  for (const c of a) byT.set(c.t, c)
  for (const c of b) byT.set(c.t, c)
  return [...byT.values()].sort((x, y) => x.t - y.t).slice(-REACH_MAX)
}

/**
 * Puts candles a read just gave into the cache, for free: a test's own read, or a fill. Only candles closed at `now`
 * are kept (one still forming would later pass as closed). `isAll`: the read asked for everything Hyperliquid has
 * (5,000 candles back), so nothing older can be read, and joined to the run kept it makes that run whole (the newest
 * 5,000 stay). A run that does not touch the one kept (a hole between them) never joins it: the longer run stays. Only Hyperliquid's own candles belong here, never Binance's or a file's.
 * Returns how many the chart holds now.
 */
export function seedReach(coin: string, interval: string, candles: readonly Candle[], now: number, isAll = false): number {
  const step = stepOf(interval)
  const closed = candles.filter(c => c.t + step <= now)
  const key = reachKey(coin, interval)
  const was = reachCache.get(key)
  if (closed.length === 0) return was?.candles.length ?? 0
  const first = closed[0] as Candle
  const last = closed[closed.length - 1] as Candle
  const a = was?.candles[0]
  const b = was?.candles[was.candles.length - 1]
  let next: Held
  if (!was || !a || !b) next = { candles: closed.slice(-REACH_MAX), isAll, at: now }
  else if (first.t <= b.t + step && last.t + step >= a.t) next = { candles: merged(was.candles, closed), isAll: was.isAll || isAll, at: now }
  else if (closed.length >= was.candles.length) next = { candles: closed.slice(-REACH_MAX), isAll, at: now }
  else next = was
  reachCache.delete(key)
  reachCache.set(key, next)
  if (reachCache.size > REACH_CHARTS) reachCache.delete(reachCache.keys().next().value as string)
  return next.candles.length
}

/**
 * The cache's candles and the live chart's as one run, oldest first: the kept ones older than the live chart's first
 * candle, then the live ones (the last may still be forming). When the kept ones end before the live ones start (a
 * hole: the session ran on past what was kept), only the live ones: a chart is never drawn across a hole.
 */
export function reachAll(coin: string, interval: string, live: readonly Candle[]): readonly Candle[] {
  const held = reachHeld(coin, interval)
  const first = live[0]
  if (!first) return held
  const last = held[held.length - 1]
  if (!last || last.t + stepOf(interval) < first.t) return live
  let n = held.length
  while (n > 0 && (held[n - 1] as Candle).t >= first.t) n--
  return n === 0 ? live : [...held.slice(0, n), ...live]
}

/** Whether a press must read before it can show candles older than `live`'s: nothing whole is kept, or a hole lies between. */
export function reachNeedsFill(coin: string, interval: string, live: readonly Candle[]): boolean {
  const got = reachCache.get(reachKey(coin, interval))
  const first = live[0]
  const last = got?.candles[got.candles.length - 1]
  if (!got || !last || !got.isAll) return true
  return first !== undefined && last.t + stepOf(interval) < first.t
}

export type ReachRead = {
  now: () => Promise<number>
  /** Hyperliquid's candles of a chart from one time to another (ms), or null when the read failed. */
  read: (coin: string, interval: string, from: number, to: number) => Promise<Candle[] | null>
  /** Told when a read starts (isLoading) and when it ends: the `reach` atom, so the pane redraws. */
  onStatus?: (s: ReachStatus | null) => Promise<unknown> | unknown
}

/**
 * Fills the cache for a chart, once: a first press reads all 5,000 closed candles in one go; a later press reads
 * nothing, unless the session ran on past the kept ones (`live`, the chart's own candles, start after them), and then
 * only the candles since. A failed read leaves the cache as it was (isAll false tells the caller). Never called by a
 * render or a slash command: by a button press or a tool run.
 */
export function fillReach(deps: ReachRead, coin: string, interval: string, live: readonly Candle[] = []): Promise<ReachStatus> {
  const key = reachKey(coin, interval)
  const flying = flights.get(key)
  if (flying) return flying
  const none: ReachStatus = { coin, interval, isLoading: false, from: 0, count: 0, isAll: false }
  if (!reachNeedsFill(coin, interval, live)) return Promise.resolve(reachStatus(coin, interval) ?? none)
  const run = (async (): Promise<ReachStatus> => {
    try {
      await deps.onStatus?.(reachStatus(coin, interval, true))
      const now = await deps.now()
      const step = stepOf(interval)
      const got = reachCache.get(key)
      const last = got?.candles[got.candles.length - 1]
      // A whole run is kept and only its newest candles are missing: those alone are read.
      const isTopUp = got !== undefined && got.isAll && last !== undefined && now - last.t < REACH_MAX * step
      const from = isTopUp && last ? last.t : Math.max(0, now - REACH_MAX * step)
      const read = await deps.read(coin, interval, from, now).catch(() => null)
      if (read && read.length > 0) seedReach(coin, interval, read, now, !isTopUp)
      return reachStatus(coin, interval) ?? none
    } finally {
      flights.delete(key)
      await Promise.resolve(deps.onStatus?.(reachStatus(coin, interval))).catch(() => undefined)
    }
  })()
  flights.set(key, run)
  return run
}

/** What a chart shows: the candles to draw and work the indicators out on, and where the view ends in them. */
export type ChartWindow = {
  /** Oldest first. The live chart's own candles when it is live or nothing older is kept; else a cut of the cache around the view. */
  candles: readonly Candle[]
  /** Candles right of the view, in `candles`; 0 is the live chart. */
  back: number
  /** Looking back: the open time (ms) of the last candle in view; null on the live chart. */
  end: number | null
  /** The place looked back to is older than every candle at hand: the view sits on the oldest one, and a press may read more. */
  isShort: boolean
  /** The candles came out of the cache (they reach past the live chart's own). */
  isDeep: boolean
}

export type WindowOptions = {
  /** Bar replay's point (ms); above 0 the chart is the practice chart: its own candles, nothing looked back on, nothing from the cache. */
  replay?: number
  /** Candles the indicators need before the first one in view (their warm-up). */
  warm?: number
  /** The most candles in view at once (default 300). */
  n?: number
}

/**
 * The window a chart shows, read from the cache and never fetched. Live, in practice, or looked back on another
 * chart: the chart's own candles. Looked back with nothing older kept: the chart's own candles and how many lie right
 * of the view, as 1.5.4 counted them. Looked back with older candles kept: a cut of the cache and the live candles
 * together, with room for the view, the indicators' warm-up and a page each way, so every surface (the pane, the
 * terminal, a saved chart, chart_read) pages through one and the same run of candles.
 */
export function windowOf(view: { coin: string; interval: string; candles: readonly Candle[] }, past: PastView | null, o: WindowOptions = {}): ChartWindow {
  const live = view.candles
  if ((o.replay ?? 0) > 0 || !past || past.coin !== view.coin || past.interval !== view.interval || live.length === 0) return { candles: live, back: 0, end: null, isShort: false, isDeep: false }
  const all = reachAll(view.coin, view.interval, live)
  const found = all.findLastIndex(k => k.t <= past.end)
  const e = Math.max(0, found)
  const isShort = found < 0
  if (all === live || all.length === live.length) return { candles: live, back: live.length - 1 - e, end: (live[e] as Candle).t, isShort, isDeep: false }
  const n = Math.max(1, Math.round(o.n ?? CANDLES_WANTED))
  const lo = Math.max(0, e + 1 - 2 * n - Math.max(0, Math.round(o.warm ?? 0)))
  const hi = Math.min(all.length, e + 1 + n)
  const candles = lo === 0 && hi === all.length ? all : all.slice(lo, hi)
  return { candles, back: hi - 1 - e, end: (all[e] as Candle).t, isShort, isDeep: true }
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
/** A day in words, UTC: "3 Nov"; with the time now given, a day of another year says it: "3 Nov 2025". */
export const dayWords = (t: number, now = t): string => `${new Date(t).getUTCDate()} ${MONTHS[new Date(t).getUTCMonth()] ?? ''}${new Date(t).getUTCFullYear() === new Date(now).getUTCFullYear() ? '' : ` ${new Date(t).getUTCFullYear()}`}`
/** A candle's open in words, UTC: "3 Nov 14:00"; the day alone on daily and weekly candles; the year as in dayWords. */
export const whenWords = (t: number, isDaily = false, now = t): string => (isDaily ? dayWords(t, now) : `${dayWords(t, now)} ${new Date(t).toISOString().slice(11, 16)}`)

/** A stretch of time in round words: "about 3 days", "about 7 weeks", "about 7 months", "about 2 years". */
export function aboutSpan(ms: number): string {
  const days = ms / 86_400_000
  const said = (n: number, unit: string) => `about ${Math.max(1, Math.round(n))} ${unit}${Math.max(1, Math.round(n)) === 1 ? '' : 's'}`
  if (days < 2) return said(days * 24, 'hour')
  if (days < 21) return said(days, 'day')
  if (days < 90) return said(days / 7, 'week')
  if (days < 600) return said(days / 30.44, 'month')
  return said(days / 365.25, 'year')
}

/** The next longer chart interval, for the hint at the end of the reach. */
const LONGER: Record<string, string> = { '1m': '5m', '5m': '15m', '15m': '1h', '1h': '4h', '4h': '1d', '1d': '1w' }
/** Intervals whose 5,000 candles are longer than any coin's life on Hyperliquid: every candle there is. */
const WHOLE = new Set(['1d', '3d', '1w', '1M'])

/** How far back a chart interval reaches with 5,000 candles: "about 7 weeks"; "all of it" on daily and weekly candles. */
export function reachOf(interval: string): string {
  return WHOLE.has(interval) ? 'all of it' : aboutSpan(REACH_MAX * stepOf(interval))
}

const commas = (n: number): string => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',')

/**
 * The toast at the oldest candle a chart can show, with the true count and stretch: "That is all 5,000 candles of 15m,
 * about 7 weeks. 1h goes back about 7 months." A coin younger than that, and daily or weekly candles: "That is all
 * 412 candles of 1d, about 14 months: every one there is."
 */
export function reachEndWords(interval: string, count: number, from: number, now: number): string {
  const head = `That is all ${commas(count)} candle${count === 1 ? '' : 's'} of ${interval}, ${aboutSpan(Math.max(0, now - from))}`
  const longer = LONGER[interval]
  if (WHOLE.has(interval) || count < REACH_MAX - 2 || !longer) return `${head}: every one there is.`
  return `${head}. ${longer} goes back ${WHOLE.has(longer) ? 'to its first day' : reachOf(longer)}.`
}

/** The past line over a chart looked back on, while a press reads older candles; else the line the surface made. */
export function pastLineOf(status: ReachStatus | null, coin: string, interval: string, line: string | null): string | null {
  return status && status.isLoading && status.coin === coin && status.interval === interval ? REACH_LOADING : line
}

/** What an Earlier, Later or Now press knows: the chart, the window drawn, and how far the view pages. */
export type PagePress = {
  coin: string
  interval: string
  /** The live chart's own candles (the chart atom's). */
  live: readonly Candle[]
  /** The open time (ms) of the last candle in view; null on the live chart. */
  end: number | null
  /** Candles in view. */
  n: number
  /** Candles one press moves the view by. */
  page: number
}

export type PageDeps = ReachRead & {
  /** Sets the looked-back place: the chart and the open time of the last candle in view. */
  setPast: (p: PastView) => Promise<unknown>
  /** Back to the live chart: nothing looked back on, no trade picked. */
  toLive: () => Promise<unknown>
  toast: (text: string) => unknown
}

/** Where the view ends now among all the candles at hand: the index of its last candle. */
const endIndex = (all: readonly Candle[], end: number | null): number => (end === null ? all.length - 1 : Math.max(0, all.findLastIndex(k => k.t <= end)))

/**
 * The Earlier press, for the pane's chart bar and the terminal alike: one page back through the candles at hand. The
 * first press starts the one read of older candles and does not wait for it while a page is still at hand; at the
 * oldest candle at hand it waits for that read (the past line says REACH_LOADING meanwhile), then pages on. At the very
 * end the toast names the true reach. Returns what it did.
 */
export function makeEarlier(deps: PageDeps): (p: PagePress) => Promise<'moved' | 'end' | 'failed'> {
  return async p => {
    // The farthest look back leaves the oldest candle at the left edge, the chart still full.
    const target = (all: readonly Candle[]) => {
      const at = endIndex(all, p.end)
      return { at, to: Math.max(Math.min(p.n, all.length) - 1, at - Math.max(1, Math.round(p.page))) }
    }
    let all = reachAll(p.coin, p.interval, p.live)
    let move = target(all)
    let isFailed = false
    if (reachNeedsFill(p.coin, p.interval, p.live)) {
      const fill = fillReach(deps, p.coin, p.interval, p.live)
      if (move.to >= move.at || move.at - move.to < Math.max(1, Math.round(p.page))) {
        isFailed = !(await fill.catch(() => null))?.isAll
        all = reachAll(p.coin, p.interval, p.live)
        move = target(all)
      } else void fill.catch(() => undefined)
    }
    const to = all[move.to]
    if (!to || move.to >= move.at) {
      if (isFailed) {
        deps.toast(REACH_FAILED)
        return 'failed'
      }
      deps.toast(reachEndWords(p.interval, Math.min(REACH_MAX, all.length), all[0]?.t ?? 0, await deps.now()))
      return 'end'
    }
    await deps.setPast({ coin: p.coin, interval: p.interval, end: to.t })
    return 'moved'
  }
}

/** The Later press: one page toward now; at the newest candle the chart is live again (no trade stays picked). */
export function makeLater(deps: Pick<PageDeps, 'setPast' | 'toLive' | 'toast'>): (p: PagePress) => Promise<'moved' | 'live' | 'none'> {
  return async p => {
    if (p.end === null) {
      deps.toast(LIVE_ALREADY)
      return 'none'
    }
    const all = reachAll(p.coin, p.interval, p.live)
    const to = endIndex(all, p.end) + Math.max(1, Math.round(p.page))
    const k = all[to]
    if (to >= all.length - 1 || !k) {
      await deps.toLive()
      return 'live'
    }
    await deps.setPast({ coin: p.coin, interval: p.interval, end: k.t })
    return 'moved'
  }
}

/** The Now press: the live chart, the member's own zoom, no trade picked. */
export function makeNow(deps: Pick<PageDeps, 'toLive' | 'toast'>): (p: Pick<PagePress, 'end'>) => Promise<'live' | 'none'> {
  return async p => {
    if (p.end === null) {
      deps.toast(LIVE_ALREADY)
      return 'none'
    }
    await deps.toLive()
    return 'live'
  }
}
