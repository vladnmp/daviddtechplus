// The public answers of Kraken, Coinbase, Binance and Bybit turned into Hyperliquid's own forms, so the one door (post in
// hooks/register.tsx) can answer for them and every part of the desk reads them as it reads Hyperliquid.
// Pure: no `$`, no clock; the reads come in as `get`. The names are in hooks/venues.ts.

import type { Candle, CoinCtx } from '../types'
import { BROKERS, brokerKey } from './venues'
import type { BrokerCoin, BrokerId } from './venues'

// ---- their answers, in Hyperliquid's forms --------------------------------------------------------------------------

/** One answer as text; throws when none came. The status tells a refusal from a pair they do not have. */
export type BrokerGet = (id: BrokerId, url: string) => Promise<{ status: number; text: string }>

/** What a broker said no with: `gone` a pair it does not have, `busy`, `place` (it refuses requests from here), `down`, `changed`. */
export class BrokerError extends Error {
  readonly kind: 'gone' | 'busy' | 'place' | 'down' | 'changed'
  constructor(kind: BrokerError['kind'], message: string) {
    super(message)
    this.name = 'BrokerError'
    this.kind = kind
  }
}

const HOUR = 3_600_000
const DAY = 24 * HOUR
const n = (v: unknown): number => (v === null || v === undefined || v === '' ? NaN : Number(v))
const isRow = (c: Candle): boolean => [c.t, c.o, c.h, c.l, c.c].every(Number.isFinite)

/** The same words for every broker's own way to say it (429, Kraken's "EGeneral:Too many requests", Bybit's 10006). */
const busyAt = (name: string): BrokerError => new BrokerError('busy', `${name} is busy (too many requests)`)

/** The JSON of a broker's answer, or its error in one of five kinds. */
export function answerOf(id: BrokerId, status: number, text: string): unknown {
  const name = BROKERS[id].name
  if (status === 429 || status === 418) throw busyAt(name)
  if (status === 451 || status === 403) throw new BrokerError('place', `${name} refuses requests from here`)
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    throw new BrokerError(status >= 400 || text.trim() === '' ? 'down' : 'changed', status >= 400 ? `${name} did not answer` : `${name} gave no prices just now`)
  }
  const o = (raw ?? {}) as { error?: unknown; code?: unknown; msg?: unknown; message?: unknown; retCode?: unknown; retMsg?: unknown }
  const said = Array.isArray(o.error) ? o.error.map(String).join(' ') : ''
  if (id === 'kraken' && /rate limit|too many/i.test(said)) throw busyAt(name)
  if (id === 'kraken' && said !== '') throw new BrokerError(/unknown asset pair/i.test(said) ? 'gone' : /unavailable|busy|internal/i.test(said) ? 'down' : 'changed', `Kraken: ${said.slice(0, 80)}`)
  // A coin it dropped: Coinbase says so with a 400, Binance answers {} (both read 26 Dec 2026).
  if (id === 'binance' && status < 400 && !Array.isArray(raw) && Object.keys(o).length === 0) throw new BrokerError('gone', 'Binance no longer trades it')
  if (id === 'coinbase' && status >= 400) throw new BrokerError(status === 404 || /delisted/i.test(String(o.message)) ? 'gone' : status >= 500 ? 'down' : 'changed', `Coinbase: ${String(o.message ?? status).slice(0, 80)}`)
  if (id === 'binance' && status >= 400) throw new BrokerError(o.code === -1121 ? 'gone' : status >= 500 ? 'down' : 'changed', `Binance: ${String(o.msg ?? status).slice(0, 80)}`)
  if (id === 'bybit' && (o.retCode === 10006 || o.retCode === 10018)) throw busyAt(name)
  if (id === 'bybit' && o.retCode !== 0) throw new BrokerError(o.retCode === 10001 && /symbol/i.test(String(o.retMsg)) ? 'gone' : status >= 500 ? 'down' : 'changed', `Bybit: ${String(o.retMsg ?? status).slice(0, 80)}`)
  if (status >= 400) throw new BrokerError('down', `${name} did not answer`)
  return raw
}

export const symbolAt = (c: BrokerCoin): string => (c.id === 'kraken' ? `${c.base}/${c.quote}` : c.id === 'coinbase' ? `${c.base}-${c.quote}` : `${c.base}${c.quote}`)
const firstOf = (raw: unknown): unknown => {
  const r = (raw as { result?: Record<string, unknown> } | null)?.result ?? {}
  return Object.entries(r).find(([k]) => k !== 'last')?.[1]
}

/**
 * Candles of a shorter timeframe put together into a longer one, read from `from` on: the first goes when the read began
 * inside it (an hour without a trade at its start is no reason); weeks begin on Monday.
 */
export function gather(rows: readonly Candle[], step: number, from: number): Candle[] {
  const shift = step === 7 * DAY ? 4 * DAY : 0
  const at = (t: number) => Math.floor((t - shift) / step) * step + shift
  const out: Candle[] = []
  for (const c of rows) {
    const t = at(c.t)
    const last = out.at(-1)
    if (last && last.t === t) Object.assign(last, { h: Math.max(last.h, c.h), l: Math.min(last.l, c.l), c: c.c, v: last.v + c.v })
    else out.push({ ...c, t })
  }
  return out[0] && out[0].t < from ? out.slice(1) : out
}

/** Coinbase has no 4h, 30m or weekly candles: these are put together from the ones it has. */
const COINBASE_FROM: Readonly<Record<string, readonly [string, number]>> = { '1m': ['1m', 60], '5m': ['5m', 300], '15m': ['15m', 900], '1h': ['1h', 3600], '4h': ['1h', 3600], '1d': ['1d', 86400], '1w': ['1d', 86400] }
const KRAKEN_MIN: Readonly<Record<string, number>> = { '1m': 1, '5m': 5, '15m': 15, '30m': 30, '1h': 60, '4h': 240, '1d': 1440, '1w': 10080 }
const BYBIT_IV: Readonly<Record<string, string>> = { '1m': '1', '3m': '3', '5m': '5', '15m': '15', '30m': '30', '1h': '60', '2h': '120', '4h': '240', '12h': '720', '1d': 'D', '1w': 'W' }
const STEPS: Readonly<Record<string, number>> = { '1m': 60_000, '3m': 180_000, '5m': 300_000, '15m': 900_000, '30m': 1_800_000, '1h': HOUR, '2h': 2 * HOUR, '4h': 4 * HOUR, '8h': 8 * HOUR, '12h': 12 * HOUR, '1d': DAY, '1w': 7 * DAY }

const byTime = (rows: Candle[]): Candle[] => {
  const seen = new Map<number, Candle>()
  for (const c of rows) if (isRow(c)) seen.set(c.t, c)
  return [...seen.values()].sort((a, b) => a.t - b.t)
}

/** The rows of a broker as candles: rows that came and cannot be read are an answer in another form, never "no candles". */
function readable(id: BrokerId, rows: Candle[]): Candle[] {
  const got = byTime(rows)
  if (rows.length > 0 && got.length === 0) throw new BrokerError('changed', `${BROKERS[id].name} sent candles in another form`)
  return got
}

/** A wait of so many ms (the engine's clock; none in a pure test). */
export type Rest = (ms: number) => Promise<unknown>

/**
 * Reads pages a few at a time, the newest first, with a rest between where one is given. A group with nothing in it ends
 * the read (the coin was not traded yet before that); so does the first failure, which is thrown.
 */
async function some<T, R>(list: readonly T[], width: number, run: (x: T) => Promise<R[]>, rest?: () => Promise<unknown>): Promise<R[]> {
  const out: R[] = []
  for (let end = list.length; end > 0; end -= width) {
    if (end < list.length) await rest?.()
    const got = (await Promise.all(list.slice(Math.max(0, end - width), end).map(run))).flat()
    if (got.length === 0) break
    out.push(...got)
  }
  return out
}

/** One broker's own candles from `from` to `to`, oldest first (the forming one last). Kraken gives its newest 720 only. */
export async function brokerCandles(get: BrokerGet, c: BrokerCoin, interval: string, from: number, to: number, rest: Rest = async () => undefined): Promise<Candle[]> {
  const step = STEPS[interval]
  if (step === undefined) throw new BrokerError('gone', `${BROKERS[c.id].name} has no ${interval} candles`)
  const ask = async (url: string): Promise<unknown> => {
    const r = await get(c.id, url)
    return answerOf(c.id, r.status, r.text)
  }
  const sym = encodeURIComponent(symbolAt(c))
  const b = BROKERS[c.id]
  if (c.id === 'kraken') {
    const min = KRAKEN_MIN[interval]
    if (min === undefined) throw new BrokerError('gone', `Kraken has no ${interval} candles`)
    // Topping up asks for what is new alone ("since"); without it, all it gives: the newest 720.
    const since = to - from < 100 * step ? `&since=${Math.max(0, Math.floor((from - step) / 1000))}` : ''
    const rows = firstOf(await ask(`https://api.kraken.com/0/public/OHLC?pair=${sym}&interval=${min}${since}`))
    if (!Array.isArray(rows)) throw new BrokerError('changed', 'Kraken sent candles in another form')
    return readable(c.id, (rows as unknown[][]).map(r => ({ t: n(r[0]) * 1000, o: n(r[1]), h: n(r[2]), l: n(r[3]), c: n(r[4]), v: n(r[6]) || 0 }))).filter(x => x.t + step > from && x.t <= to)
  }
  // The others give a page between two times: every page asked by its own start.
  const [readIv, readSec] = c.id === 'coinbase' ? (COINBASE_FROM[interval] ?? ['', 0]) : [interval, step / 1000]
  const len = readSec * 1000
  if (len === 0 || (c.id === 'bybit' && BYBIT_IV[interval] === undefined)) throw new BrokerError('gone', `${b.name} has no ${interval} candles`)
  const last = Math.floor(to / len) * len
  // The last page may be all in the future of a quiet pair, never the whole group: the walk back starts at `to`.
  const first = Math.max(Math.floor(from / len) * len, last - (b.page * b.pages - 1) * len)
  const starts: number[] = []
  for (let t = first; t <= last; t += b.page * len) starts.push(t)
  // Coinbase takes about 10 reads a second (measured 25 Dec 2026: 4 at a time with 0.3 s between, 32 of 32 fine).
  const pages = await some(starts, 4, async start => {
    const end = Math.min(last, start + (b.page - 1) * len)
    if (c.id === 'coinbase') {
      const rows = await ask(`https://api.exchange.coinbase.com/products/${sym}/candles?granularity=${readSec}&start=${new Date(start).toISOString()}&end=${new Date(end).toISOString()}`)
      if (!Array.isArray(rows)) throw new BrokerError('changed', 'Coinbase sent candles in another form')
      return (rows as unknown[][]).map(r => ({ t: n(r[0]) * 1000, l: n(r[1]), h: n(r[2]), o: n(r[3]), c: n(r[4]), v: n(r[5]) || 0 }))
    }
    if (c.id === 'binance') {
      const rows = await ask(`https://fapi.binance.com/fapi/v1/klines?symbol=${sym}&interval=${interval}&startTime=${start}&endTime=${end + len - 1}&limit=${b.page}`)
      if (!Array.isArray(rows)) throw new BrokerError('changed', 'Binance sent candles in another form')
      return (rows as unknown[][]).map(r => ({ t: n(r[0]), o: n(r[1]), h: n(r[2]), l: n(r[3]), c: n(r[4]), v: n(r[5]) || 0 }))
    }
    const rows = ((await ask(`https://api.bybit.com/v5/market/kline?category=linear&symbol=${sym}&interval=${BYBIT_IV[interval]}&start=${start}&end=${end + len - 1}&limit=${b.page}`)) as { result?: { list?: unknown } }).result?.list
    if (!Array.isArray(rows)) throw new BrokerError('changed', 'Bybit sent candles in another form')
    return (rows as unknown[][]).map(r => ({ t: n(r[0]), o: n(r[1]), h: n(r[2]), l: n(r[3]), c: n(r[4]), v: n(r[5]) || 0 }))
  }, c.id === 'coinbase' ? () => rest(300) : undefined)
  const rows = readable(c.id, pages)
  return (readIv === interval ? rows : gather(rows, step, first)).filter(x => x.t + step > from && x.t <= to)
}

/** The close may be this far off, in %, on 95 of 100 shared candles for another broker's candles to stand in for older ones. */
export const TWIN_OFF = 0.5
/** Fewer shared candles than this decide nothing. */
const TWIN_MIN = 100

export type Seam = { /** The first candle that is the broker's own. */ at: number; from: string; /** How far off the close is on 95 of 100 shared candles, in %. */ off: number }

/** How far apart two brokers' closes are on 95 of 100 candles both have, in %; null with too few to say. */
export function twinOff(own: readonly Candle[], twin: readonly Candle[]): number | null {
  const at = new Map(twin.map(c => [c.t, c.c]))
  const off = own.flatMap(c => (at.has(c.t) && c.c > 0 ? [Math.abs((at.get(c.t) as number) / c.c - 1) * 100] : [])).sort((a, b) => a - b)
  return off.length < TWIN_MIN ? null : (off[Math.floor(off.length * 0.95)] as number)
}

/** The broker's own candles with older ones of another in front (never mixed), when the two agree closely enough. */
export function glue(own: readonly Candle[], twin: readonly Candle[], from: string): { rows: Candle[]; seam: Seam | null } {
  const first = own[0]
  const off = twinOff(own, twin)
  const older = first ? twin.filter(c => c.t < first.t) : []
  if (!first || off === null || off > TWIN_OFF || older.length === 0) return { rows: [...own], seam: null }
  // Another broker's volume is another number: the filled part carries none.
  return { rows: [...older.map(c => ({ ...c, v: 0 })), ...own], seam: { at: first.t, from, off } }
}

/** A coin's price now, a day ago and its day's trading at a broker, as the desk keeps every coin; and its live funding, an hour's. */
export async function brokerPrice(get: BrokerGet, c: BrokerCoin, dayAgo: number | null): Promise<CoinCtx> {
  const ask = async (url: string): Promise<unknown> => {
    const r = await get(c.id, url)
    return answerOf(c.id, r.status, r.text)
  }
  const sym = encodeURIComponent(symbolAt(c))
  const coin = brokerKey(c)
  let row: CoinCtx
  if (c.id === 'kraken') {
    const x = firstOf(await ask(`https://api.kraken.com/0/public/Ticker?pair=${sym}`)) as { c?: unknown[]; v?: unknown[]; p?: unknown[] } | undefined
    row = { coin, price: n(x?.c?.[0]), prevDay: dayAgo, funding: null, openInterest: null, dayVolume: n(x?.v?.[1]) * n(x?.p?.[1]) }
  } else if (c.id === 'coinbase') {
    const x = (await ask(`https://api.exchange.coinbase.com/products/${sym}/stats`)) as { last?: unknown; open?: unknown; volume?: unknown }
    row = { coin, price: n(x.last), prevDay: n(x.open), funding: null, openInterest: null, dayVolume: n(x.volume) * n(x.last) }
  } else if (c.id === 'binance') {
    const x = (await ask(`https://fapi.binance.com/fapi/v1/ticker/24hr?symbol=${sym}`)) as { lastPrice?: unknown; openPrice?: unknown; quoteVolume?: unknown }
    row = { coin, price: n(x.lastPrice), prevDay: n(x.openPrice), funding: null, openInterest: null, dayVolume: n(x.quoteVolume) }
  } else {
    const x = ((await ask(`https://api.bybit.com/v5/market/tickers?category=linear&symbol=${sym}`)) as { result?: { list?: Record<string, unknown>[] } }).result?.list?.[0]
    if (x === undefined) throw new BrokerError('gone', 'Bybit no longer trades it')
    row = { coin, price: n(x?.lastPrice), prevDay: n(x?.prevPrice24h), funding: null, openInterest: n(x?.openInterest), dayVolume: n(x?.turnover24h) }
  }
  if (!(row.price > 0)) throw new BrokerError('changed', `${BROKERS[c.id].name} sent a price the desk cannot read`)
  const fine = (v: number | null): number | null => (v !== null && Number.isFinite(v) ? v : null)
  return { ...row, prevDay: fine(row.prevDay), openInterest: fine(row.openInterest), dayVolume: fine(row.dayVolume) }
}

/** The order book in Hyperliquid's form: { levels: [bids, asks] }, each { px, sz, n }, the best first. */
export async function brokerBook(get: BrokerGet, c: BrokerCoin): Promise<{ levels: { px: string; sz: string; n: number }[][] }> {
  const sym = encodeURIComponent(symbolAt(c))
  const url = {
    kraken: `https://api.kraken.com/0/public/Depth?pair=${sym}&count=100`,
    coinbase: `https://api.exchange.coinbase.com/products/${sym}/book?level=2`,
    binance: `https://fapi.binance.com/fapi/v1/depth?symbol=${sym}&limit=100`,
    bybit: `https://api.bybit.com/v5/market/orderbook?category=linear&symbol=${sym}&limit=200`,
  }[c.id]
  const r = await get(c.id, url)
  const raw = answerOf(c.id, r.status, r.text)
  const x = (c.id === 'kraken' ? firstOf(raw) : c.id === 'bybit' ? (raw as { result?: unknown }).result : raw) as Record<string, unknown> | undefined
  const [bids, asks] = c.id === 'bybit' ? [x?.b, x?.a] : [x?.bids, x?.asks]
  const side = (rows: unknown): { px: string; sz: string; n: number }[] => (Array.isArray(rows) ? (rows as unknown[][]).slice(0, 200).map(l => ({ px: String(l[0]), sz: String(l[1]), n: 1 })) : [])
  return { levels: [side(bids), side(asks)] }
}

/** Funding from `from` on, each settlement as the broker gives it (every 8, 4 or 1 hours); none for a spot pair. */
export async function brokerFunding(get: BrokerGet, c: BrokerCoin, from: number, to: number): Promise<{ time: number; fundingRate: string }[]> {
  if (!BROKERS[c.id].isPerp) return []
  const sym = encodeURIComponent(symbolAt(c))
  const rows: { t: number; rate: number }[] = []
  if (c.id === 'binance') {
    for (let at = from, k = 0; at < to && k < 12; k++) {
      const r = await get(c.id, `https://fapi.binance.com/fapi/v1/fundingRate?symbol=${sym}&startTime=${at}&limit=1000`)
      const list = answerOf(c.id, r.status, r.text)
      if (!Array.isArray(list)) throw new BrokerError('changed', 'Binance sent funding in another form')
      const add = (list as { fundingTime?: unknown; fundingRate?: unknown }[]).map(x => ({ t: n(x.fundingTime), rate: n(x.fundingRate) })).filter(x => Number.isFinite(x.t) && Number.isFinite(x.rate))
      rows.push(...add)
      if (list.length < 1000 || add.length === 0) break
      at = (add.at(-1) as { t: number }).t + 1
    }
  } else {
    // Bybit gives the newest 200 before a time.
    for (let end = to, k = 0; end > from && k < 40; k++) {
      const r = await get(c.id, `https://api.bybit.com/v5/market/funding/history?category=linear&symbol=${sym}&startTime=${from}&endTime=${end}&limit=200`)
      const list = (answerOf(c.id, r.status, r.text) as { result?: { list?: unknown } }).result?.list
      if (!Array.isArray(list)) throw new BrokerError('changed', 'Bybit sent funding in another form')
      const add = (list as { fundingRateTimestamp?: unknown; fundingRate?: unknown }[]).map(x => ({ t: n(x.fundingRateTimestamp), rate: n(x.fundingRate) })).filter(x => Number.isFinite(x.t) && Number.isFinite(x.rate))
      rows.push(...add)
      if (list.length < 200 || add.length === 0) break
      end = Math.min(...add.map(x => x.t)) - 1
    }
  }
  const sorted = [...new Map(rows.map(x => [x.t, x])).values()].sort((a, b) => a.t - b.t)
  return sorted.filter(x => x.t >= from).map(x => ({ time: x.t, fundingRate: String(x.rate) }))
}
