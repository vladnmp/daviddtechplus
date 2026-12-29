// The door to the other brokers (1.5.9): a question in Hyperliquid's own words about a coin of Kraken, Coinbase, Binance
// or Bybit is answered here in Hyperliquid's own form, so the chart, the tests, the alerts and the rest read it as they
// read Hyperliquid. Their candles are kept in memory and topped up; Kraken gives its newest 720 only, so the older ones
// come from another broker when the two agree (glue, hooks/brokers.ts), and where that begins is kept (seamOf).
// Unsigned reads of public prices only: no key, no order.

import type { EngineInterface } from 'claude-code'

import type { Candle, CoinCtx, Market, TroubleKind } from '../types'
import { BrokerError, answerOf, brokerBook, brokerCandles, brokerFunding, brokerPrice, glue } from './brokers'
import type { BrokerGet, Seam } from './brokers'
import { INTERVALS } from './data'
import { DoorError, brokerNote, fetched, kindOfError, nowReading } from './door'
import { marketWord } from './markets'
import { shutSaid } from './brokersay'
import type { Missed } from './brokersay'
import { BROKERS, HOME, brokerKey, brokerName, brokerParts, brokerWords, homeCoin, baseAt, pairOf, unitsOf } from './venues'
import type { BrokerCoin, BrokerId } from './venues'

const HOUR = 3_600_000
const DAY = 24 * HOUR

/** One read of a broker's address, its text as it came. */
function getOf($: EngineInterface): BrokerGet {
  return async (id, url) => {
    const got = await fetched($, BROKERS[id].name, url, { method: 'GET' })
    return { status: got.status, text: got.text }
  }
}

/** Runs a read of a broker and notes how it went; whatever fails comes out as the desk's own DoorError. */
async function noted<T>($: EngineInterface, id: BrokerId, run: () => Promise<T>): Promise<T> {
  const at = await $.clock.now()
  const done = nowReading(BROKERS[id].name, at)
  try {
    const got = await run()
    await brokerNote($, id, null, at)
    return got
  } catch (err) {
    const isSaid = err instanceof BrokerError
    const kind = isSaid ? err.kind : 'down'
    await brokerNote($, id, kind, at, !isSaid)
    throw new DoorError(kind, `${id}.data`, isSaid ? err.message : `${BROKERS[id].name} did not answer`)
  } finally {
    done()
  }
}

// ---- candles --------------------------------------------------------------------------------------------------------

/** What is kept of one coin and timeframe: the broker's own candles since `from`, and the older ones another broker gave. */
type Kept = { own: Candle[]; from: number; readAt: number; older: Candle[]; olderFrom: number; seam: Seam | null; /** Looked for older ones up to here and found none that agree. */ noneAt: number | null; /** Another broker did not answer then: asked again a minute later. */ failedAt: number | null }
const kept = new Map<string, Kept>()
const KEEP = 16
/** One read of a coin and timeframe at a time: the next asker waits and finds it topped up. */
const flights = new Map<string, Promise<unknown>>()
/** Read this lately, the candles are not asked for again. */
const FRESH_MS = 2_500
/** A broker that could not be asked for the older candles is asked again after this long. */
const AGAIN_MS = 60_000
/** Shared candles compared before another broker's candles may stand in for older ones. */
const SHARED = 400
/** More candles than this asked at once is a test's history: it waits for the older ones; a chart draws first and gets them at its next read. */
const CHART_SPAN = 2_000

/** Who stands in for Kraken's older candles, the closest first: the same pair on Coinbase, then dollars there, then the big perps. */
function twinsOf(c: BrokerCoin): BrokerCoin[] {
  const isDollar = /^USD[TC]?$/.test(c.quote)
  const list: BrokerCoin[] = [{ id: 'coinbase', base: c.base, quote: c.quote }]
  if (isDollar && c.quote !== 'USD') list.push({ id: 'coinbase', base: c.base, quote: 'USD' })
  if (isDollar) list.push({ id: 'binance', base: baseAt('binance', homeCoin(brokerKey(c))), quote: 'USDT' })
  return list
}

/** Reads the older candles of another broker for a coin that has only its newest, and keeps them with where they end. */
async function fillOlder($: EngineInterface, c: BrokerCoin, interval: string, step: number, from: number, k: Kept): Promise<void> {
  const first = k.own[0]
  if (!first) return
  const to = (k.own[Math.min(SHARED, k.own.length - 1)] as Candle).t
  let isAnswered = true
  k.failedAt = null
  for (const twin of twinsOf(c)) {
    const rows = await noted($, twin.id, () => brokerCandles(getOf($), twin, interval, from, to, ms => $.clock.sleep(ms).catch(() => undefined))).catch((err: unknown) => {
      if (!(err instanceof DoorError && err.kind === 'gone')) isAnswered = false
      return []
    })
    // Binance counts PEPE by the thousand, Kraken one by one.
    const per = unitsOf(c.base) / unitsOf(twin.base)
    const got = glue(k.own, per === 1 ? rows : rows.map(x => ({ ...x, o: x.o * per, h: x.h * per, l: x.l * per, c: x.c * per, v: x.v / per })), brokerName(brokerKey(twin)) ?? '')
    if (!got.seam) continue
    k.older = got.rows.filter(x => x.t < first.t && x.t + step > from)
    k.olderFrom = from
    k.seam = got.seam
    k.noneAt = null
    return
  }
  if (isAnswered) k.noneAt = from
  else k.failedAt = await $.clock.now()
}

/** A broker's candles between two times, kept and topped up; older ones from another broker in front where it gives none itself. */
async function candlesOf($: EngineInterface, c: BrokerCoin, interval: string, from: number, to: number): Promise<Candle[]> {
  const key = `${brokerKey(c)} ${interval}`
  const step = INTERVALS[interval] ?? HOUR
  const read = async (): Promise<Kept> => {
    const now = await $.clock.now()
    let k = kept.get(key)
    // The clock was set back: what was read "later" is read anew.
    if (k && k.readAt > now + step) k = undefined
    const ask = (a: number, b: number) => noted($, c.id, () => brokerCandles(getOf($), c, interval, a, b, ms => $.clock.sleep(ms).catch(() => undefined)))
    if (!k) {
      // Kraken gives its newest 720 whatever is asked: all of them are kept.
      const own = await ask(c.id === 'kraken' ? 0 : from, Math.max(to, now))
      // No candle at all of a coin that has a price: a bad moment of theirs, never "no candles yet" (and never kept).
      if (own.length === 0 && prices.has(brokerKey(c))) throw new DoorError('down', `${c.id}.data`, `${BROKERS[c.id].name} gave no candles just now`)
      k = { own, from, readAt: now, older: [], olderFrom: Infinity, seam: null, noneAt: null, failedAt: null }
    } else {
      if (now - k.readAt > FRESH_MS && to > k.readAt - step) {
        const last = k.own.at(-1)
        const add = await ask(last ? last.t : from, now)
        const start = add[0]
        // Away for long (the PC slept), what came may not reach what is kept: then it starts anew, never with a hole.
        const isJoined = !last || (start !== undefined && start.t <= last.t + step)
        if (start !== undefined && isJoined) k.own = [...k.own.filter(x => x.t < start.t), ...add]
        else if (start !== undefined) k = { own: add, from: start.t, readAt: now, older: [], olderFrom: Infinity, seam: null, noneAt: null, failedAt: null }
        k.readAt = now
      }
      if (from < k.from && c.id !== 'kraken') {
        const head = k.own[0]
        k.own = [...(await ask(from, (head?.t ?? now) - 1)).filter(x => !head || x.t < head.t), ...k.own]
        k.from = from
      }
    }
    kept.delete(key)
    kept.set(key, k)
    if (kept.size > KEEP) kept.delete(kept.keys().next().value as string)
    return k
  }
  const inTurn = async <T,>(run: () => Promise<T>): Promise<T> => {
    const before = flights.get(key)
    const mine = (before ?? Promise.resolve()).catch(() => undefined).then(run)
    flights.set(key, mine)
    try {
      return await mine
    } finally {
      if (flights.get(key) === mine) flights.delete(key)
    }
  }
  const k = await inTurn(read)
  const first = k.own[0]
  const isDue = async () => from < Math.min(k.olderFrom, k.noneAt ?? Infinity) && (k.failedAt === null || Math.abs((await $.clock.now()) - k.failedAt) > AGAIN_MS)
  // Weeks: Kraken's newest 720 are all it has, and its week opens on another day than the others' does.
  if (c.id === 'kraken' && interval !== '1w' && first && from < first.t && k.own.length >= SHARED / 2 && (await isDue())) {
    const fill = inTurn(async () => ((await isDue()) ? fillOlder($, c, interval, step, from, k) : Promise.resolve()))
    // A chart is drawn from its own candles at once; whoever asks for more, or for older ones alone, waits.
    if ((to - from) / step > CHART_SPAN || to < first.t) await fill.catch(() => undefined)
    else fill.catch(() => undefined)
  }
  return [...k.older, ...k.own].filter(x => x.t + step > from && x.t <= to)
}

/** Where a coin's older candles come from another broker: the first candle that is its own, whose the older ones are, and how closely the two agree. */
export function seamOf(coin: string, interval: string): Seam | null {
  const c = brokerParts(coin)
  return c ? (kept.get(`${brokerKey(c)} ${interval}`)?.seam ?? null) : null
}

/** Why Kraken's candles have no older ones in front: nobody to ask answered (`busy`), or none agrees closely enough (`none`); null when they are there or were not asked for. */
export function olderMissing(coin: string, interval: string): 'busy' | 'none' | null {
  const c = brokerParts(coin)
  const k = c?.id === 'kraken' ? kept.get(`${brokerKey(c)} ${interval}`) : undefined
  return !k || k.seam ? null : k.failedAt !== null ? 'busy' : k.noneAt !== null ? 'none' : null
}

// ---- the questions of the one door ------------------------------------------------------------------------------------

type Ask = { type?: unknown; coin?: unknown; startTime?: unknown; endTime?: unknown; req?: { coin?: unknown; interval?: unknown; startTime?: unknown; endTime?: unknown } }

/** The answer to a question about a broker's coin, in Hyperliquid's form; null when it is about none (Hyperliquid's own question). */
export async function brokerAnswer($: EngineInterface, body: string): Promise<{ raw: unknown } | null> {
  if (!/"(?:kraken|coinbase|binance|bybit):/.test(body)) return null
  const ask = JSON.parse(body) as Ask
  const c = brokerParts(String(ask.req?.coin ?? ask.coin ?? ''))
  if (!c) return null
  const now = await $.clock.now()
  if (ask.type === 'candleSnapshot') {
    const interval = String(ask.req?.interval ?? '1h')
    const step = INTERVALS[interval] ?? HOUR
    const rows = await candlesOf($, c, interval, Number(ask.req?.startTime) || 0, Number(ask.req?.endTime) || now)
    return { raw: rows.map(x => ({ t: x.t, T: x.t + step - 1, s: brokerKey(c), i: interval, o: String(x.o), c: String(x.c), h: String(x.h), l: String(x.l), v: String(x.v), n: 0 })) }
  }
  if (ask.type === 'l2Book') return { raw: { coin: brokerKey(c), time: now, ...(await noted($, c.id, () => brokerBook(getOf($), c))) } }
  if (ask.type === 'fundingHistory') {
    const from = Number(ask.startTime) || 0
    // Asked again from the last row on, page after page, as Hyperliquid is: everything came at once, so the second page is empty.
    const rows = await noted($, c.id, () => brokerFunding(getOf($), c, from, Number(ask.endTime) || now))
    return { raw: rows.map(x => ({ coin: brokerKey(c), ...x })) }
  }
  return null
}

// ---- prices ---------------------------------------------------------------------------------------------------------

/** The price rows of the brokers' coins in play, each with when it was read. */
const prices = new Map<string, { at: number; row: CoinCtx }>()
/** A price this old is no price of now. */
const PRICE_KEEP_MS = 30_000
const PRICE_FRESH_MS = 8_000
const PRICES_MAX = 24
/** Why a coin's last price could not be read; gone with the next good one. */
const missed = new Map<string, TroubleKind>()
/** The kind behind a price that is missing now, or null. */
export const priceMissed = (coin: string): TroubleKind | null => missed.get(coin) ?? null
/** Kraken's prices of the last day, a candle every 5 minutes: its day's change is counted from them. */
const dayRows = new Map<string, Candle[]>()

const FIVE = 300_000

async function dayAgo($: EngineInterface, c: BrokerCoin, now: number): Promise<number | null> {
  if (c.id !== 'kraken') return null
  const key = brokerKey(c)
  const at = now - DAY
  const find = (rows: readonly Candle[]): number | null => {
    const row = rows.filter(x => x.t <= at).at(-1)
    // A quiet pair has holes: the last trade before counts, up to an hour back. Inside its candle the price at that
    // moment lies between the open and the close, by the share of its minutes that had passed.
    return row && at - row.t < HOUR ? row.o + (row.c - row.o) * Math.min(1, (at - row.t) / FIVE) : null
  }
  const had = dayRows.get(key)
  const was = had && (had.at(-1)?.t ?? 0) > at ? find(had) : null
  if (was !== null) return was
  const r = await getOf($)('kraken', `https://api.kraken.com/0/public/OHLC?pair=${encodeURIComponent(`${c.base}/${c.quote}`)}&interval=5&since=${Math.floor((at - HOUR) / 1000)}`)
  const list = Object.entries((answerOf('kraken', r.status, r.text) as { result?: Record<string, unknown> }).result ?? {}).find(([k]) => k !== 'last')?.[1]
  const rows = (Array.isArray(list) ? (list as unknown[][]) : []).map(x => ({ t: Number(x[0]) * 1000, o: Number(x[1]), h: Number(x[2]), l: Number(x[3]), c: Number(x[4]), v: 0 })).filter(x => Number.isFinite(x.t) && x.c > 0)
  dayRows.set(key, rows)
  if (dayRows.size > PRICES_MAX) dayRows.delete(dayRows.keys().next().value as string)
  return find(rows)
}

/** One coin's price at its broker, read now and kept; throws a DoorError (kind `gone`: it has no such pair). */
export async function readPrice($: EngineInterface, c: BrokerCoin): Promise<CoinCtx> {
  const now = await $.clock.now()
  const row = await noted($, c.id, async () => brokerPrice(getOf($), c, await dayAgo($, c, now).catch(err => {
    if (err instanceof BrokerError && err.kind === 'gone') throw err
    return null
  })))
  missed.delete(row.coin)
  prices.delete(row.coin)
  prices.set(row.coin, { at: now, row })
  if (prices.size > PRICES_MAX) prices.delete(prices.keys().next().value as string)
  return row
}

/** Reads the prices of these coins that are not fresh, all at once; one that fails keeps nobody waiting and is simply missing. */
export async function readPrices($: EngineInterface, coins: readonly string[]): Promise<void> {
  const now = await $.clock.now()
  const due = [...new Set(coins)].flatMap(coin => {
    const c = brokerParts(coin)
    const had = prices.get(coin)
    return c && !(had && now >= had.at && now - had.at < PRICE_FRESH_MS) ? [c] : []
  })
  await Promise.all(due.slice(0, PRICES_MAX).map(c => readPrice($, c).catch((err: unknown) => void missed.set(brokerKey(c), kindOfError(err)))))
}

/** The market with the brokers' prices of now in it: a price too old is left out, never shown as one of now. */
export function withBrokers(m: Market | null, now: number): Market | null {
  if (!m || prices.size === 0) return m
  const rows = [...prices].filter(([, x]) => now >= x.at && now - x.at < PRICE_KEEP_MS)
  return rows.length === 0 ? m : { ...m, coins: { ...m.coins, ...Object.fromEntries(rows.map(([coin, x]) => [coin, x.row])) } }
}

// ---- the names a person types ------------------------------------------------------------------------------------------

/** The pairs found so far, by broker and what was typed: a pair does not come and go within a session. */
const found = new Map<string, string>()

/** Whether a pair is known to be there: asked for this session and found, or its price read. */
export const isFound = (coin: string): boolean => prices.has(coin) || [...found.values()].includes(coin)

/** `next`: the same coin at a broker that does answer here, as typed ("BTC kraken"). */
export type Resolved = { coin: string } | (Missed & { isGone: boolean })

/** A typed coin at a broker as its full name ("btc", "kraken" -> "kraken:BTC/USD"), its price read, so it is known to be there. */
export async function brokerCoin($: EngineInterface, id: BrokerId, typed: string): Promise<Resolved> {
  const b = BROKERS[id]
  const pair = pairOf(typed)
  const base = baseAt(id, pair.base)
  const key = `${id} ${base}/${pair.quote ?? ''}`
  const known = found.get(key)
  if (known) {
    await readPrices($, [known])
    return { coin: known }
  }
  // The money side asked for, else the usual ones in turn. A perps broker's "USD" is its USDT pair.
  const quotes = pair.quote === null ? b.quotes : pair.quote === 'USD' && !b.quotes.includes('USD') ? ['USDT'] : [pair.quote]
  for (const quote of quotes) {
    const c = brokerParts(`${id}:${base}/${quote}`)
    if (!c) continue
    try {
      const { coin } = await readPrice($, c)
      found.set(key, coin)
      // Known by its full name as well: a moment without an answer later on does not make it unknown again.
      found.set(`${id} ${base}/${quote}`, coin)
      return { coin }
    } catch (err) {
      // Closed to the member's country (Binance and Bybit in the US): waiting does not help, another broker does.
      if (err instanceof DoorError && err.kind === 'place') {
        const other = id === 'kraken' ? 'coinbase' : 'kraken'
        const both = id === 'kraken' || id === 'coinbase' ? BROKERS[other].name : 'Kraken or Coinbase'
        return { error: `${shutSaid(b.name, `${base} could not be opened there`)}. Try ${both}.`, isGone: false, next: `${base} ${other}`, down: { id, coin: homeCoin(brokerKey(c)) } }
      }
      if (!(err instanceof DoorError) || err.kind !== 'gone') {
        return { error: `${err instanceof Error ? err.message : String(err)}, so ${base} on ${b.name} could not be opened. Try again in a minute.`, isGone: false, down: { id, coin: homeCoin(brokerKey(c)) } }
      }
    }
  }
  // Asked in a money it lacks there: the pair it has, in its own.
  const own = pair.quote === null ? null : await brokerCoin($, id, pair.base)
  const got = own && 'coin' in own ? brokerParts(own.coin) : null
  return { error: `${b.name} has no ${base} pair the Lab can read (looked for ${quotes.join(', ')}).${got ? ` It has ${got.base}/${got.quote}.` : ''}`, isGone: true, ...(got ? { next: `${pair.base.toUpperCase()} ${id}` } : {}) }
}

/**
 * A text with every broker's coin in it by its full name ("btc 1h on kraken" -> "kraken:BTC/USD 1h"); a broker alone is
 * the coin on the chart there, "hyperliquid" the same coin back home. `error` when one could not be found: nothing is
 * guessed. A pair Coinbase does not have leaves the text as it was typed: "nvda coinbase" are two stocks, but not where
 * one coin is asked for (`isOne`). `left` (a list of coins): one its broker does not have is left out and named there.
 */
export async function brokerText($: EngineInterface, text: string, chartCoin: string | null, isOne = false, left?: string[]): Promise<{ text: string } | Missed> {
  const { asked, fill, unclear } = brokerWords(text)
  if (asked.length === 0) return { text }
  if (unclear !== null) return { error: `That list can be read in two ways: which coins are at which broker? Commas between the coins make it clear, like "${unclear}".` }
  const names: string[] = []
  for (const a of asked) {
    const typed = a.coin ?? (chartCoin === null ? null : homeCoin(chartCoin))
    if (a.id === 'home') {
      // Every price there is in dollars: ETH/EUR would be another price than the one asked for. EUR/USD and USD/JPY are markets of their own.
      const pair = a.coin === null || marketWord(a.coin) ? null : pairOf(a.coin)
      if (pair?.quote && !/^USD[TC]?$/.test(pair.quote)) return { error: `${HOME} has ${pair.base.toUpperCase()} in dollars only, not in ${pair.quote}.`, next: `${pair.base.toUpperCase()} ${HOME.toLowerCase()}` }
      if (a.coin !== null && pair === null) {
        names.push(`hyperliquid:${a.coin}`)
        continue
      }
      // Said in full, so the chart's broker does not take it back ("eth hyperliquid" on a Kraken chart).
      names.push(`hyperliquid:${typed === null ? 'BTC' : a.coin === null ? typed : pairOf(typed).base}`)
      continue
    }
    if (typed !== null && typed.startsWith('xyz:')) return { error: `${BROKERS[a.id].name} has crypto coins, and the chart shows a market it does not have. Name a coin with it, like BTC.` }
    // The broker alone: the chart's coin there, in the chart's own money where it has that (euros stay euros).
    const money = a.coin === null ? brokerParts(chartCoin)?.quote : undefined
    const inMoney = money !== undefined && !/^USD/.test(money) && BROKERS[a.id].quotes.includes(money) ? await brokerCoin($, a.id, `${typed}/${money}`) : null
    const got = inMoney && 'coin' in inMoney ? inMoney : await brokerCoin($, a.id, typed ?? 'BTC')
    if ('error' in got) {
      if (got.isGone && a.isListed && a.coin !== null) {
        names.push(a.coin)
        continue
      }
      if (got.isGone && a.id === 'coinbase' && a.coin !== null && !isOne) {
        if (asked.length === 1) return { text }
        names.push(`${a.coin} coinbase`)
        continue
      }
      if (got.isGone && a.coin !== null && left) {
        left.push(got.error)
        names.push('')
        continue
      }
      return got
    }
    names.push(got.coin)
  }
  return { text: fill(names) }
}

/** A desk registered anew keeps nothing of the brokers. */
export function clearBrokers(): void {
  kept.clear()
  flights.clear()
  prices.clear()
  missed.clear()
  dayRows.clear()
  found.clear()
}
