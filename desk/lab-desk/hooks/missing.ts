/**
 * What the desk says when a coin's candles did not come, or came and stopped: why, and a next step that works. Words
 * only: nothing here asks anybody.
 */

import type { ChartView, TroubleKind } from '../types'
import { shutSaid } from './brokersay'
import { fmtPrice } from './data'
import { coinState } from './door'
import { isMarket, nameOf } from './markets'
import { homeCoin, isBrokerCoin, venueOf } from './venues'

/** Why a history could not be read: `isRefused` Binance is closed to this place, `isNone` it has no such pair (waiting helps neither), `there` what to ask for instead. */
export type NoHistory = { error: string; isRefused?: boolean; isNone?: boolean; there?: string }

/** Why the last read of a coin's candles failed, by coin and timeframe. */
export const historyMiss = new Map<string, TroubleKind>()

/** "25 Nov 2026". */
export const dayText = (t: number): string => new Date(t).toUTCString().slice(5, 16).replace(/^0/, '')

/** Why a coin's candles did not come when they were asked for: closed to this place, no longer traded, in another form, busy, or no answer. */
export function noCandles(coin: string, interval: string): NoHistory {
  const [by, name, kind] = [venueOf(coin), nameOf(coin), historyMiss.get(`${coin} ${interval}`)]
  if (kind === 'place') return { error: `${shutSaid(by, `the ${name} history could not be read`)}.`, there: 'the same on Kraken' }
  if (kind === 'gone') return { error: `${by} no longer trades ${name}, so there is no history to read.`, there: 'the same on BTC' }
  if (kind === 'changed') return { error: `${by} changed how it sends candles, so the ${name} history could not be read. Not your side: the Lab needs an update.`, there: `the same on ${by === 'Kraken' ? 'Coinbase' : 'Kraken'}` }
  return { error: `Could not read ${name} ${interval} history from ${by} just now${kind === 'busy' ? ` (${by} is busy)` : ''}; try again in a minute.` }
}

/** The same as a whole answer, with its next step. */
export const historyError = (got: NoHistory): string => `${got.error}\nNext: ask Claude "${got.there ?? (got.isRefused || got.isNone ? 'the same without deep' : 'try that again')}"`

/** A coin no longer traded with too few candles left to look at: nothing runs, and a coin that is traded is the next step ('' for any other). */
export const goneSay = (what: string, coin: string, next: string): string =>
  coinState(coin) === 'gone' ? `${what}: ${venueOf(coin)} no longer trades ${nameOf(coin)}, so there are too few candles to look at.\nNext: /${next}` : ''

/**
 * What is wrong with a chart, and one that works as the next step: its coin is no longer traded, or its broker gave
 * nothing at the last read (`trouble`, in the pane's own words). Null when all is well. `isHome`: Hyperliquid has the coin.
 */
export function ailOf(v: ChartView, trouble: string | null, isHome: boolean): { what: string; next: string } | null {
  const last = v.candles.at(-1)
  if (coinState(v.coin) === 'gone') return { what: `Hyperliquid no longer trades ${nameOf(v.coin)}${last ? `: its last price is ${fmtPrice(last.c)}, from ${dayText(last.t)}` : ', and sends no candles of it here'}.`, next: `BTC ${v.interval}` }
  if (trouble === null) return null
  const there = isBrokerCoin(v.coin) ? `${isHome ? homeCoin(v.coin) : 'BTC'} hyperliquid` : `${isMarket(v.coin) ? 'BTC' : v.coin} kraken`
  return { what: last ? `${trouble.replace('so there is no chart', 'so no new candles come')} The candles shown are older ones.` : trouble, next: `${there} ${v.interval}` }
}
