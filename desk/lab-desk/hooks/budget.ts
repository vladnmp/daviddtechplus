// The desk's own count of what it asks Hyperliquid's public info address (hooks/register.tsx post), so its background
// reads never use up this PC's share. Hyperliquid allows about 1,200 request weight a minute per address; the weight
// table below is from the study (Hyperliquid's docs as recorded in ws156), not checked live. Pure: no `$`, no network.

/** Background reads (a chart refresh, the band's and the chart's prices, the idle markets read) wait from this many a minute. */
export const SOFT_CAP = 600
/** Reads the member set up to run on their own (alert checks, the position watch) wait from this many a minute. */
export const SET_CAP = 1000
/** Hyperliquid's limit a minute for one address (this PC). */
export const IP_LIMIT = 1200
/** The sliding window the limit is counted over. */
export const WINDOW_MS = 60_000
/** How far back the busiest minute is kept, for the chart_read line. */
export const PEAK_MS = 10 * 60_000

/**
 * Who a read is for: `asked` (a command, a tool call, a press: never held back), `set` (what the member set to run on
 * its own: alert checks, the position watch; held back from SET_CAP) or `wait` (a background refresh: held back from
 * SOFT_CAP).
 */
export type Tier = 'asked' | 'set' | 'wait'

/** The light request types: weight 2. */
const LIGHT = new Set(['clearinghouseState', 'orderStatus', 'l2Book', 'exchangeStatus', 'allMids'])
/** Types whose answer adds 1 for every 20 rows started. */
const PER_20 = new Set(['fundingHistory', 'userFills', 'userFillsByTime'])

/** The weight of one request as it goes out, by its type: 2 for the light ones, 20 for every other. */
export function baseWeight(type: string): number {
  return LIGHT.has(type) ? 2 : 20
}

/** The weight its answer adds, by the rows in it: candles 1 for every 60 started, funding and fills 1 for every 20 started. */
export function itemWeight(type: string, items: number): number {
  const n = Number.isFinite(items) && items > 0 ? Math.floor(items) : 0
  if (type === 'candleSnapshot') return Math.ceil(n / 60)
  if (PER_20.has(type)) return Math.ceil(n / 20)
  return 0
}

/** One request's whole weight: what it costs going out and what its answer of `items` rows adds. */
export function weightOf(type: string, items = 0): number {
  return baseWeight(type) + itemWeight(type, items)
}

/** The request type of a body sent to the info address ('' when it can't be read). */
export function typeOf(body: string): string {
  try {
    const o = JSON.parse(body) as { type?: unknown } | null
    return o && typeof o.type === 'string' ? o.type : ''
  } catch {
    return ''
  }
}

/** How many rows an answer holds (its length when it is a list), for itemWeight. */
export function itemsOf(raw: unknown): number {
  return Array.isArray(raw) ? raw.length : 0
}

/** The cap a tier waits at: never for `asked`. */
export function capOf(tier: Tier): number {
  return tier === 'wait' ? SOFT_CAP : tier === 'set' ? SET_CAP : Infinity
}

/**
 * A read the desk held back itself (`post` threw it before any request went out): skip this round, never a failure.
 * `isBusy`: not for the desk's own cap but because Hyperliquid has just refused a read of the member's open trades as
 * too many (GIVE_WAY_MS). Its message is then Hyperliquid's own, and whoever shows how old its data is says so.
 */
export class HeldBack extends Error {
  readonly tier: Tier
  readonly isBusy: boolean
  constructor(tier: Tier, isBusy = false) {
    super(isBusy ? 'Hyperliquid answered 429' : `held back (${tier}): the desk's own reads are near Hyperliquid's limit`)
    this.tier = tier
    this.isBusy = isBusy
  }
}

/** The reads of the member's own trades: positions, resting orders, fills. */
const TRADE_READS = new Set(['clearinghouseState', 'frontendOpenOrders', 'userFillsByTime', 'orderStatus'])
export const isTradeRead = (type: string): boolean => TRADE_READS.has(type)

/** After Hyperliquid refused one of those as too many, the background reads of anything else wait this long: its minute, so the next one gets through. */
export const GIVE_WAY_MS = WINDOW_MS

/** The weight sent, as a sliding one-minute sum, and the busiest minute of the last ten. */
export class Meter {
  private sent: { at: number; w: number }[] = []
  private tops: { at: number; sum: number }[] = []

  /** Counts `w` sent at `at`. */
  add(w: number, at: number): void {
    if (!(w > 0) || !Number.isFinite(at)) return
    this.sent.push({ at, w })
    this.sent = this.sent.filter(x => at - x.at < WINDOW_MS)
    this.note(at)
  }

  /** Keeps the minute up to `at` as a top: with each read sent, and when a read waited, so the line never says "waited" beside a lower top. */
  note(at: number): void {
    this.tops.push({ at, sum: this.used(at) })
    this.tops = this.tops.filter(x => at - x.at < PEAK_MS)
  }

  /** The weight sent in the minute before `now`. */
  used(now: number): number {
    let sum = 0
    for (const x of this.sent) if (now - x.at < WINDOW_MS && x.at <= now) sum += x.w
    return sum
  }

  /** The busiest one-minute sum in the ten minutes before `now`. */
  peak(now: number): number {
    let top = this.used(now)
    for (const x of this.tops) if (now - x.at < PEAK_MS && x.at <= now && x.sum > top) top = x.sum
    return top
  }
}

/** A beat (a timer of the desk) is stale when it has not run for more than 3 of its periods: the engine ended it, or it hung. */
export function isBeatStale(lastAt: number, now: number, periodMs: number): boolean {
  return now - lastAt > 3 * periodMs
}

/** After the nth Hyperliquid 429 in a row, how many checks are skipped: 1, then 2, then 4, at most 2 minutes of them. */
export function backoffTicks(n: number, periodMs: number): number {
  const most = Math.max(1, Math.floor(120_000 / Math.max(1, periodMs)))
  return n <= 0 ? 0 : Math.min(most, 2 ** Math.min(n - 1, 10))
}

/** Whether an error is Hyperliquid's "too many requests" answer, as `post` words it. */
export function isTooMany(err: unknown): boolean {
  return err instanceof Error && /\banswered 429\b/.test(err.message)
}

/** "1,200": a whole number with thousands commas. */
function whole(n: number): string {
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

/**
 * For the member's AI in chart_read, only when the busiest minute of the last ten passed SOFT_CAP or a background
 * read waited; else ''.
 */
export function loadLine(used: number, peak: number, isWaited: boolean): string {
  if (!(peak > SOFT_CAP) && !isWaited) return ''
  const waited = isWaited ? `; background reads waited above ${whole(SOFT_CAP)}` : ''
  if (used > IP_LIMIT) return `Desk reads: ${whole(used)} this minute, over the ${whole(IP_LIMIT)} a minute Hyperliquid allows one PC, so it may refuse reads for a minute; they come back by themselves (top ${whole(peak)} in the last 10 min)${waited}.`
  return `Desk reads: ${whole(used)} of Hyperliquid's ${whole(IP_LIMIT)} a minute for this PC (top ${whole(peak)} in the last 10 min)${waited}.`
}
