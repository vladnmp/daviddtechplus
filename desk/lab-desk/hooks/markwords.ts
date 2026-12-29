// lab-desk: whose chart a typed mark is for, and which drawings a typed "remove" means. Pure: register.tsx reads the market and draws.

import type { Mark, Market } from '../types'
import { fmtMark, priceOf, sameMark } from './marks'
import { bareWord, cmdOf, everydayWord, findMarket, isMarket, kindKey, marketWords, nameOf } from './markets'
import type { BrokerId } from './venues'
import { BROKERS, HOME, brokerParts, coinNamed, homeCoin, pairOf } from './venues'

/** Words of a drawing itself, never a coin before its price: what it is, where it stands, and what is done with it. */
const DRAWING = /^(?:support|resistance|demand|supply|range|high|low|top|bottom|pivot|target|stop|entry|breakout|retest|level|line|zone|area|box|at|on|around|near|from|between|the|a|an|my|of|price|to|and|or|fibo?|fibonacci|trend|trendline|trends|plan|position|long|short|enter|sl|tp|take|profit|loss|lows?|highs?|tops|swing|swings|list|undo|clear|off|help|all|everything|marks?|drawings?)$/i
/** Everyday words and what the market is talked about with, all of them a coin's name too: small and behind "on" they are the member's note ("bounce on link", "98000 on top"). */
const NOTE_WORD = /^(?:ace|ai|ant|ape|app|apt|arm|atom|baby|banana|be|bio|bird|blast|blur|bot|cake|chip|coin|comp|copper|core|corn|cost|dot|flow|friend|gas|goat|gram|grass|hype|hyper|ice|io|ip|jelly|layer|link|lit|lite|loom|magic|mask|me|mega|meme|met|meta|moon|move|near|neo|net|nil|not|now|om|omni|one|op|open|ox|people|perp|pixel|prompt|prove|pump|ramp|ray|render|rose|safe|saga|sand|sky|snap|snow|stable|sun|super|syrup|think|time|top|trump|turbo|uni|usual|useless|vine|virtual|vol|wheat|zen)$/i
const BROKER: Readonly<Record<string, BrokerId | 'home'>> = { kraken: 'kraken', coinbase: 'coinbase', binance: 'binance', bybit: 'bybit', hyperliquid: 'home' }
const brokerOf = (w: string | undefined): BrokerId | 'home' | null => (w === undefined ? null : (BROKER[w.toLowerCase().replace(/[.,!:]+$/, '')] ?? null))
/** A word a price begins with: "98000", "$64,500", "58k-60k". */
const isPrice = (w: string): boolean => /^\$?\d[\d,]*(?:\.\d+)?[km]?\$?(?:[-–—]\$?\d.*)?$/i.test(w)
const isLoud = (w: string): boolean => w.startsWith('$') || (/[A-Z]/.test(w) && !/[a-z]/.test(w))

type Place = { broker: BrokerId | 'home' | null; coin: string | null }

/** Whether a coin and a broker named beside a drawing are the chart it is drawn on: the same coin, in the same money and at the same place where they are said. */
export function isSamePlace(here: string, place: Place, m: Market | null): boolean {
  const at = brokerParts(here)
  if (place.broker !== null && place.broker !== (at?.id ?? 'home')) return false
  if (place.coin === null) return true
  const word = bareWord(place.coin)
  const own = brokerParts(word)
  if (own) return own.id === at?.id && own.base === at.base && own.quote === at.quote
  if (word.toLowerCase() === nameOf(here).toLowerCase()) return true
  const { base, quote } = isMarket(here) ? { base: word, quote: null } : pairOf(word)
  const found = findMarket(m, base) ?? coinNamed(base) ?? base.toUpperCase()
  const isDollar = (q: string) => /^USD[TC]?$/.test(q)
  const money = at?.quote ?? 'USD'
  return homeCoin(found) === homeCoin(here) && (quote === null || quote === money || (isDollar(quote) && isDollar(money)))
}

/**
 * A mark line without the chart's own coin and broker, however they are written and wherever they stand ("btc kraken fib",
 * "48000 floor on kraken", "hyperliquid:BTC 48000"), or the other chart it is for (`other`, and `next` to open it). All
 * from the price on is the member's own note: only a closing "on ETH" or "on kraken" names a place there.
 */
export function markPlace(text: string, here: string, m: Market | null): { text: string } | { other: string; next: string } {
  const words = marketWords(text.trim())
  const isListed = (w: string) => findMarket(m, w) !== null || coinNamed(w) !== null || brokerParts(w) !== null
  const isPair = (w: string) => /^\$?[A-Za-z0-9.]{2,15}[/-](?:usd[tc]?|eur|gbp)$/i.test(w) && isListed(pairOf(w).base)
  const place: Place = { broker: null, coin: null }
  const gone = new Set<number>()
  const take = (i: number, broker: Place['broker'], coin: string | null) => {
    gone.add(i)
    if (broker !== null) place.broker = broker
    if (coin !== null && (place.coin === null || isSamePlace(here, { broker: null, coin: place.coin }, m))) place.coin = coin
    if (/^(?:on|at|from)$/i.test(words[i - 1] ?? '')) gone.add(i - 1)
  }
  /** A word as a broker, a coin, or both in one ("kraken:BTC/USD"). */
  const read = (i: number, isCoin: (w: string) => boolean): boolean => {
    const w = (words[i] ?? '').replace(/[,;]+$/, '')
    const both = /^(kraken|coinbase|binance|bybit|hyperliquid):(.+)$/i.exec(w)
    const broker = both ? brokerOf(both[1]) : brokerOf(w)
    if (broker === null && !isCoin(w)) return false
    take(i, broker, both ? (both[2] as string) : broker === null ? w : null)
    return true
  }
  const price = words.findIndex(isPrice)
  const end = price < 0 ? words.length : price
  // In front of the price: a listed name that is no word of a drawing; "NEAR 2.5" in capitals is the coin.
  for (let i = 0; i < end; i++) read(i, w => (isListed(w) || isPair(w)) && !everydayWord(w) && (!DRAWING.test(bareWord(w)) || (w === 'NEAR' && i === 0)))
  // Behind it: "on" and one or two words that name a place, at the very end.
  const on = words.map(w => w.toLowerCase()).lastIndexOf('on')
  const tail = on < 0 || on < end ? [] : words.slice(on + 1)
  const isNamed = (w: string): boolean => {
    if (!isListed(w) && !isPair(w)) return false
    const found = findMarket(m, w)
    return isLoud(w) || isPair(w) || (!NOTE_WORD.test(bareWord(w)) && !(found !== null && isMarket(found) && kindKey(found) !== 'stock'))
  }
  const before = [words[on - 2], words[on - 1]].map((_, k) => on - 2 + k)
  if (tail.length > 0 && tail.length <= 2) {
    const isBroker = tail.map(w => brokerOf(w) !== null || /^(?:kraken|coinbase|binance|bybit|hyperliquid):/i.test(w))
    // Two words are a place only together: a coin and its broker.
    const isTail = tail.length === 1 ? isBroker[0] || isNamed(tail[0] as string) : isBroker[0] !== isBroker[1] && (isListed(tail[isBroker[0] ? 1 : 0] as string) || isPair(tail[isBroker[0] ? 1 : 0] as string))
    if (isTail) tail.forEach((_, k) => read(on + 1 + k, () => true))
  }
  // "48000 floor on btc on kraken".
  const [a = -1, b = -1] = before
  if (a > price && price >= 0 && gone.has(on) && words[a]?.toLowerCase() === 'on' && place.coin === null && isNamed(words[b] as string)) read(b, () => true)
  if (gone.size === 0) return { text: text.trim() }
  // The chart's own broker at the end of a note stays in it ("47700 floor on kraken").
  if (isSamePlace(here, place, m) && place.coin === null && gone.has(on) && price >= 0 && on > price + 1) gone.clear()
  if (isSamePlace(here, place, m)) return { text: words.filter((_, i) => !gone.has(i)).join(' ') }
  const by = place.broker === null ? '' : place.broker === 'home' ? ' hyperliquid' : ` ${place.broker}`
  const word = place.coin === null ? homeCoin(here) : bareWord(place.coin)
  const { base, quote } = pairOf(word)
  const found = findMarket(m, word) ?? findMarket(m, base) ?? coinNamed(base) ?? base.toUpperCase()
  const said = quote === null || /^USD/.test(quote) ? found : `${base.toUpperCase()}/${quote}`
  const at = place.broker === null || (place.broker === 'home' && !brokerParts(here)) ? '' : ` ${place.broker === 'home' ? HOME : BROKERS[place.broker].name}`
  // Kraken and Coinbase have other money than dollars: such a pair opens at Kraken, unless it was asked for at one of them.
  const isOther = said !== found && !/^(?:kraken|coinbase)$/.test(place.broker ?? brokerParts(here)?.id ?? '')
  return { other: `${nameOf(said)}${at}`, next: `${cmdOf(said)}${isOther ? ' kraken' : by}` }
}

/** "number 2" and "# 2" as "#2". */
const withHash = (typed: string): string => typed.replace(/\b(?:number|no\.?|nr\.?)\s+(?=\d)|#\s+(?=\d)/gi, '#')

/** Each coin's marks as this window last numbered them: another window's change moves the numbers without a word here. */
const numbered = new Map<string, readonly Mark[]>()
/** The mark a member saw: at its price, with its note. Another note put there since is another drawing. */
const isSeen = (a: Mark, b: Mark) => sameMark(a, b) && a.label === b.label
const isSameList = (a: readonly Mark[], b: readonly Mark[]) => a.length === b.length && a.every((m, i) => isSeen(m, b[i] as Mark))
/** The list of a coin was shown with its numbers. */
export const numbersShown = (coin: string, all: readonly Mark[]): void => void numbered.set(coin, all.filter(m => m.coin === coin))
/** The desk starts anew: nothing was numbered yet. */
export const numbersGone = (): void => numbered.clear()
/** A change made here: its numbers are known, unless another window's change came with it. */
export function numbersMoved(before: readonly Mark[], after: readonly Mark[]): void {
  for (const coin of new Set([...before, ...after].map(m => m.coin))) {
    const known = numbered.get(coin)
    if (!known || isSameList(known, before.filter(m => m.coin === coin))) numbersShown(coin, after)
  }
}
/** Whether these words meant another mark in the list this window showed last than in the one there is now; a number that was not in it means none. */
export function meantOther(coin: string, typed: string, off: readonly Mark[], isShown: (m: Mark) => boolean): boolean {
  const known = numbered.get(coin)
  if (!known) return false
  const was = marksNamed(known.filter(isShown), typed)
  const isNumber = /(?:^|[\s#])\d{1,2}(?![\d.,km])/i.test(typed)
  const isIt = isNumber ? isSeen : sameMark
  return 'ask' in was || ((was.off.length > 0 || isNumber) && (was.off.length !== off.length || was.off.some(m => !off.some(x => isIt(x, m)))))
}

/** What takes this mark off again, as typed: its price or its kind where that is this one alone, for it stays right when others go; else its number. */
export function removalOf(list: readonly Mark[], mark: Mark): string {
  const isOne = (w: string) => {
    const got = marksNamed(list, w)
    return 'off' in got && got.off.length === 1 && sameMark(got.off[0] as Mark, mark)
  }
  const word = mark.kind === 'level' ? String(Number(mark.price.toPrecision(10))) : mark.kind
  return isOne(word) ? word : `#${list.findIndex(x => sameMark(x, mark)) + 1}`
}

const KIND: Readonly<Record<string, string>> = { fibo: 'fib', fibonacci: 'fib', trendline: 'trend', 'trend line': 'trend', position: 'plan' }
/** Words around a drawing's name that say nothing of it. */
const AROUND = /^(?:the|my|this|that|a|an|at|of|from|chart|please|mark|marks|drawing|drawings)$/

/**
 * Which of a coin's marks "remove 1", "remove 1, 2", "remove 47700", "remove 48000-49000", "remove the fib" or "remove
 * support" means: by the number in the list, a price of it, its kind or its label. `ask`: what to say when it is not
 * certain; then nothing comes off. "#2" is always the number in the list.
 */
export function marksNamed(list: readonly Mark[], typed: string): { off: Mark[] } | { ask: string } {
  const text = withHash(typed.toLowerCase().replace(/[.!?;]+$/, ''))
  const near = (m: Mark, p: number) => [m.price, m.price2, m.stop, m.take].some(x => x !== undefined && (Math.abs(x - p) <= x * 1e-6 || fmtMark(x) === fmtMark(p)))
  /** One name: a range, a number, a price, a kind, a label, or some of them together ("support 48000"). */
  const one = (part: string): Mark[] | { ask: string } | null => {
    const words = part.replace(/(\d[km]?)\s*(?:[-–—]|\bto\b)\s*(?=\$?\d)/g, '$1 ').split(/[\s,]+(?!\d{3}(?!\d))/).filter(w => w !== '' && !AROUND.test(w))
    if (words.length === 0) return null
    const label = words.join(' ')
    const byLabel = list.filter(m => m.label !== '' && [label, part.trim()].includes(m.label.toLowerCase()))
    if (byLabel.length > 0) return byLabel
    const numbers = words.filter(w => /^#?\$?[\d.,]+[km]?$/.test(w))
    const rest = words.filter(w => !numbers.includes(w)).join(' ').replace(/^levels?$/, 'level')
    const kind = KIND[rest] ?? rest
    const named = rest === '' ? [...list] : list.some(m => m.kind === kind) ? list.filter(m => m.kind === kind) : list.filter(m => m.label.toLowerCase().includes(rest))
    if (numbers.length === 0) return named
    const at = (w: string): Mark | undefined => (/^#?\d+$/.test(w) ? list[Number(w.replace('#', '')) - 1] : undefined)
    const prices = numbers.map(w => (w.startsWith('#') ? null : priceOf(w)))
    const both = named.filter(m => prices.every(p => p !== null && near(m, p)))
    if (numbers.length > 1) return both
    const [w = ''] = numbers
    const byPlace = at(w)
    if (w.startsWith('#')) return byPlace && named.includes(byPlace) ? [byPlace] : []
    const priced = both.filter(m => m !== byPlace)
    if (byPlace && named.includes(byPlace)) {
      if (priced.length > 0) return { ask: `${w} is number ${w} in the list and the price of number ${priced.map(m => list.indexOf(m) + 1).join(' and ')}, so nothing was taken off. "remove #${w}" or "remove #${list.indexOf(priced[0] as Mark) + 1}" says which` }
      return [byPlace]
    }
    return both
  }
  const whole = one(text)
  if (whole === null) return { ask: 'Which one? Its number in the list, its price or its name says it, so nothing was taken off' }
  if ('ask' in whole) return whole
  if (whole.length === 1) return { off: whole }
  // Several in one line: each one named by itself.
  const parts = text.split(/\s*(?:,(?!\d{3}(?!\d))|&|\band\b)\s*/).flatMap(p => (/^(?:#?\d+\s+)+#?\d+$/.test(p) ? p.split(/\s+/) : [p])).filter(p => p !== '')
  if (whole.length === 0 && parts.length > 1) {
    const each = parts.map(p => ({ p, hit: one(p) }))
    const bad = each.find(x => x.hit === null || 'ask' in x.hit || x.hit.length !== 1)
    if (!bad) return { off: [...new Set(each.flatMap(x => x.hit as Mark[]))] }
    if (bad.hit !== null && 'ask' in bad.hit) return bad.hit
    return { ask: `${bad.hit !== null && bad.hit.length > 1 ? `${bad.hit.length} marks fit "${bad.p}"` : `No mark "${bad.p}" here`}, so nothing was taken off` }
  }
  return whole.length > 1 ? { ask: `${whole.length} marks fit "${typed}", so nothing was taken off` } : { off: [] }
}
