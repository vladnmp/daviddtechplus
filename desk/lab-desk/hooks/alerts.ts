// Price alerts: "/lab-alert BTC above 65000". The desk checks them against the live market every 30 s while any
// are set and tells the person once (toast and notification), then drops the alert. A level reached while the desk
// was not checking (Claude Code closed, practice) is found on candles and told once the same way. Condition alerts
// ("/lab-alert SOL rsi < 30") are judged at each candle close, or on the forming candle when asked. Pure: no `$`.

import { coinNamed, fullName } from './venues'
import type { Candle, Market, PriceAlert } from '../types'
import { INTERVALS, resolveCoin } from './data'
import { ALIASES, MARKETS_AWAITED, awaitedNames, cmdOf, findMarket, isByThousand, marketAwaited, marketKeyOf, marketWords, nameOf, norm, thousandWords } from './markets'
import { farWords, fmtMark, priceOf } from './marks'
import { expandNamed, hitNumbers, parseScan, plainOps, plainRule } from './scan'
import type { ScanHit } from './scan'
import { numberText, percentFrom, percentWords, roundAt } from './typed'

/** At most this many condition alerts ("SOL rsi < 30"): each reads candles while it waits. */
export const MAX_WHEN = 3

/** Words around a price that add nothing: "BTC when above 65000", "if price goes above 65000", "tell me when". */
const FILLER = /^(?:tell|me|let|know|when|if|once|is|the|price|close|goes|gets|moves|rises|climbs|jumps|drops|falls|dips|sinks)$/i

/** Scan words that are also a market's ticker (BB is BlackBerry): never read as a market at the start of an alert. */
const SCAN_WORDS = /^(bb|macd|stoch|stochrsi|adx|obv|supertrend|keltner|donchian|vwap|dvol|vix|funding|oi|oversold|overbought|uptrend|downtrend|golden|death)$/i

/** Words that start a condition, not a coin name. */
const CONDITION_WORDS = /^(ta\.|math\.|(rsi|ema|sma|hma|wma|rma|vwma|cci|roc|mom|atr|close|open|high|low|price|volume|hl2|hlc3|ohlc4)\b)/i

/** "forming" as a word of its own: "/lab-alert rsi < 30 forming" judges the candle still forming. */
const FORMING_WORD = /(?:^|\s)forming(?=\s|$)/gi

/** What a condition alert on the forming candle says after its condition, in the list and when it comes true. */
export const FORMING_LABEL = ' · on the forming candle'

/**
 * "SOL rsi < 30", "ema 20 crosses above ema 50 on 4h" (the chart's coin): a condition alert, read like /lab-scan and
 * judged at each candle close; with the word "forming", on the candle still forming. Null when the text is a plain
 * price alert ("BTC > 65000", "SOL 200").
 */
export function parseWhenAlert(typed: string, market: Market | null, chartCoin: string | null, chartInterval: string | null, now: number): PriceAlert | { error: string } | null {
  // An alert as the desk says it is read back: "BTC when rsi < 30 on 1h · on the forming candle".
  const text = typed.replace(/(?:\s*·)?\s*on the forming candle\b/i, ' forming')
  const isForming = new RegExp(FORMING_WORD.source, 'i').test(text)
  const a = parseCondition(isForming ? text.replace(FORMING_WORD, ' ') : text, market, chartCoin, chartInterval, now)
  return isForming && a !== null && !('error' in a) ? { ...a, forming: true } : a
}

/** Words a condition begins with ("rsi", "close", "golden cross"): no coin's name stands there. */
export const isRuleStart = (w: string): boolean => CONDITION_WORDS.test(w) || SCAN_WORDS.test(w)

function parseCondition(text: string, market: Market | null, chartCoin: string | null, chartInterval: string | null, now: number): PriceAlert | { error: string } | null {
  const words = marketWords(text.trim())
  const first = words[0] ?? ''
  const found = first !== '' && !CONDITION_WORDS.test(first) ? (resolveCoin(market, first) ?? (SCAN_WORDS.test(first) ? null : findMarket(market, first))) : null
  // A market the markets read could not give just now is that market, never a condition on the chart's coin.
  const isWaiting = !found && first !== '' && !CONDITION_WORDS.test(first) && !SCAN_WORDS.test(first) && marketAwaited(market, first)
  // The chart's own market is read already, so an alert that names it is set, as one with no name is.
  const named = found ?? (isWaiting && chartCoin !== null && marketKeyOf(first) === chartCoin ? chartCoin : null)
  const awaited = isWaiting && named === null
  // Each part on its own, so "oversold and uptrend" reads as two named conditions.
  const typed = named || awaited ? words.slice(1).join(' ') : words.join(' ')
  const said = typed.replace(/^(?:when|if)\s+/i, '').split(/\s+and\s+/i).map(expandNamed).join(' and ')
  // "SOL rsi below 30" reads the plain words as a condition; "BTC above 65000" or "price is over 65k" stays a price alert.
  const plain = plainOps(` ${said}`).trim()
  const rest = /^(?:(?:price|close)\s*)?[<>]=?\s*-?[\d.,]+[km]?$/i.test(plain) ? said : plain
  const op = /\s+crosses\s+(above|below)\s+|\s*(<=|>=|<|>)\s*/i.exec(rest)
  if (!op) return null
  if (awaited) {
    // Read as if the market were listed: a mistyped alert gets its own answer now, never a retry that fails later.
    const r = parseWhenAlert(words.slice(1).join(' '), market, marketKeyOf(first), chartInterval, now)
    if (r === null || 'error' in r) return r
    return { error: `${MARKETS_AWAITED}, so the ${awaitedNames(first)} alert can't be set. Try again in a minute.\nNext: /lab-alert ${[cmdOf(marketKeyOf(first)), ...words.slice(1)].join(' ')}` }
  }
  const before = rest.slice(0, op.index).trim()
  // "BTC > 65000 and rsi < 30": the price part of a condition with "and" is the close, read as one, so no part is
  // dropped (as a price alert it would fire on the price alone).
  // Only when what follows "and" has its own comparison: "BTC > 65000 breakout and retest" stays a price alert with its note.
  if (before === '' && /\s+and\s+/i.test(rest)) {
    const [head = '', ...tail] = rest.split(/\s+and\s+/i)
    const after = tail.join(' and ')
    if (/crosses\s+(?:above|below)|[<>]/i.test(after)) {
      // "> 65,000" or "> 65k": the number read as in a price alert.
      const hm = /^(<=|>=|<|>)\s*(\S+)$/.exec(head.trim())
      const p = hm ? priceOf(hm[2] ?? '') : null
      // "above 65000 and below 70000": two prices, so two alerts, said plainly.
      const hi = /^(?:crosses\s+(above|below)|(<=|>=|<|>))\s*(\S+)$/i.exec(after.trim())
      const p2 = hi ? priceOf(hi[3] ?? '') : null
      if (hm && p !== null && hi && p2 !== null) {
        const side = (o: string) => (/above|>/i.test(o) ? 'above' : 'below')
        const c = named ?? chartCoin ?? 'BTC'
        return { error: `One price per alert: /lab-alert ${cmdOf(c)} ${side(hm[1] ?? '')} ${fmtMark(p)}, then /lab-alert ${cmdOf(c)} ${side(hi[1] ?? hi[2] ?? '')} ${fmtMark(p2)}.` }
      }
      const r = parseWhenAlert(`${named ? `${first} ` : ''}close ${hm && p !== null ? `${hm[1]} ${p}` : head} and ${after}`, market, chartCoin, chartInterval, now)
      // "above 65000 and holds above it": plain words after "and" with no readable right side ("it"), so the note of a
      // price alert; "and rsl below 30" reads as a mistyped condition and is still refused.
      const right = /\s*(?:crosses\s+(?:above|below)|<=|>=|<|>)\s*(.*?)(?:\s+and\s+|$)/i.exec(after)?.[1] ?? ''
      if (r !== null && 'error' in r && plain !== said && !/crosses\s+(?:above|below)|[<>]/i.test(said.split(/\s+and\s+/i).slice(1).join(' and ')) && 'error' in parseScan(`close > ${right}`)) return null
      return r
    }
  }
  if (before === '' || priceOf(before) !== null) return null
  const scan = parseScan(rest)
  // "XYZQ above 5", "BTC when above 65000", "if price goes above 65000": only filler words (or a coin it does not know)
  // before a price, so a price alert, as before plain words; "BTC rsl above 70" still says "rsl" is unknown. With a
  // timeframe or a second condition it is one judged at the close: "when price goes above 65000 on 4h".
  const left = before.split(/\s+/).filter(w => !FILLER.test(w))
  const isPrice = priceOf(rest.slice(op.index + op[0].length).trim().split(/\s+/)[0] ?? '') !== null
  const isFiller = left.length === 0 && ('error' in scan || (/^(?:when|if)\s/i.test(typed) && !scan.interval && !scan.and?.length))
  if (plain !== said && isPrice && (isFiller || ('error' in scan && !named && left.length === 1 && /^[a-z0-9]{1,12}$/i.test(left[0] ?? '')))) return null
  if ('error' in scan) return { error: scan.error.replace(/^Scan: /, 'Alert: ') }
  const coin = named ?? chartCoin ?? 'BTC'
  return { coin, dir: 'above', price: 0, note: '', at: now, when: scan.text, interval: scan.interval ?? chartInterval ?? '1h' }
}

/** A condition alert's scan text with its interval, ready for parseScan. */
export function whenScanText(a: PriceAlert): string {
  return `${a.when ?? ''} on ${a.interval ?? '1h'}`
}

/** The candles closed by `now`: a last candle whose close is still ahead (the one forming) is left out. */
export function closedOnly(candles: readonly Candle[], lenMs: number, now: number): Candle[] {
  const last = candles[candles.length - 1]
  return last && last.t + lenMs > now ? candles.slice(0, -1) : candles.slice()
}

/** When the next candle closes after `now`, from the last closed candle (its own times, so a week's candles line up too). */
export function nextCloseAt(closed: readonly Candle[], lenMs: number, now: number): number {
  const last = closed[closed.length - 1]
  let t = last ? last.t + 2 * lenMs : (Math.floor(now / lenMs) + 1) * lenMs
  while (t <= now) t += lenMs
  return t
}

/** A close time in words, UTC: "15:00", with the day on daily and weekly candles ("15 Dec 00:00"). */
export function closeWords(t: number, interval: string): string {
  return (INTERVALS[interval] ?? 0) >= 86_400_000 ? `${dayOf(t)} ${clockOf(t)}` : clockOf(t)
}

/**
 * What the person sees when a condition alert comes true: on closed candles, the close it was true at (`closeAt`, the
 * moment the judged candle closed); on the forming candle, "true now" and its label. Then where to look.
 */
export function whenHitText(a: PriceAlert, hit: NonNullable<ScanHit>, closeAt = 0): string {
  const iv = a.interval ?? '1h'
  const said = a.forming ? `is true now (${hitNumbers(hit)})${FORMING_LABEL}` : `was true at the ${closeWords(closeAt, iv)} close (${hitNumbers(hit)})`
  return `${nameOf(a.coin)}: ${plainRule(a.when ?? '')} on ${iv} ${said}. Next: /lab-chart ${cmdOf(a.coin)} ${iv}`
}

/** At most this many alerts at once, all coins together. */
export const MAX_ALERTS = 10

/** Words of a move, and the side of the price it ends on. */
const DOWN = /\b(?:drops?|dropped|falls?|fell|down|dips?|loses?|lost|declines?|crash(?:es)?|dumps?|sinks?|below|under|lower|minus)\b/gi
const UP = /\b(?:rises?|rose|up|climbs?|gains?|pumps?|jumps?|rall(?:y|ies)|above|over|higher|grows?|plus)\b/gi
/** Words of a condition or a test, where a percent is something else ("funding > 20%"). */
const NO_MOVE = /[<>]|\b(?:rsi|[eshwr]ma|vwma|macd|bb|atr|vwap|stoch\w*|adx|obv|donchian|keltner|supertrend|funding|oi|dvol|vix|change|volume|close|crosses|stop|take|fee)\b/i

/** A percent as an alert's words keep it: "2%". */
const PCT = /^\d+(?:\.\d+)?%$/

/** "btc drops 2 percent", "eth up by 5 pct" and "-3% sol" as "btc below 2%": a move from the price now. Other words stay as they are. */
export function moveWords(text: string): string {
  const t = percentWords(text)
  const [all, ...more] = t.match(/(?<![\w.])\d+(?:\.\d+)?%/g) ?? []
  if (all === undefined || more.length > 0 || NO_MOVE.test(t) || marketWords(t).some(w => priceOf(w) !== null)) return text
  const sign = new RegExp(String.raw`([-+])\s?${all.slice(0, -1).replace('.', '\\.')}\s*(?:%|p)`, 'i').exec(text)?.[1]
  const side = sign === '-' || (sign === undefined && DOWN.test(t)) ? 'below ' : sign === '+' || UP.test(t) ? 'above ' : ''
  DOWN.lastIndex = UP.lastIndex = 0
  return t.replace(DOWN, ' ').replace(UP, ' ').replace(/\b(?:by|(?:from|than) (?:here|now)|more|another|moves?)\b/gi, ' ').replace(all, `${side}${all}`).replace(/\s+/g, ' ').trim()
}

/**
 * "BTC above 65000", "eth below 3k", "SOL 200" (above or below from where price is now), "65000" (the chart's
 * coin). An alert that price is already past gives an error that says so.
 */
export function parseAlert(text: string, market: Market | null, chartCoin: string | null, now: number, isPractice = false): PriceAlert | { error: string } {
  const words = marketWords(moveWords(text.trim()))
  let coin: string | null = null
  let dir: 'above' | 'below' | null = null
  let price: number | null = null
  // "2%": the price is known once the coin is.
  let pct: number | null = null
  const rest: string[] = []
  // The price as typed ("1.10525", "65k"), so a Next line repeats it exactly.
  let priceWord = ''
  for (const w of words) {
    const lw = w.toLowerCase()
    // A coin at a broker in full: that is the coin, wherever it stands before the price.
    if (price === null && fullName(w) !== null) coin = w
    else if (price === null && PCT.test(w)) {
      pct = Number(w.slice(0, -1))
      price = pct
      priceWord = w
    }
    else if (price === null && priceOf(w) !== null) {
      price = priceOf(w)
      priceWord = w
    }
    else if (dir === null && ['above', 'over', '>', 'crosses-above'].includes(lw)) dir = 'above'
    else if (dir === null && ['below', 'under', '<', 'crosses-below'].includes(lw)) dir = 'below'
    // "price is over 65k", "BTC goes above 66000": the words before the price are not a coin or a note.
    else if (price === null && /^(?:price|close|is|goes|gets|crosses|drops|falls|rises|climbs|hits?|reach(?:es)?|touch(?:es)?|to|at|when|if|once)$/i.test(w) && (coin !== null || !resolveCoin(market, w))) continue
    // First, a coin or market as typed: "$NVDA", "nvda." and "btc," too.
    else if (coin === null && price === null && (/^[a-z0-9]{1,12}$/i.test(w) || ALIASES[norm(w)] !== undefined || coinNamed(w) !== null || /^xyz:[a-z0-9]{1,12}$/i.test(w) || (rest.length === 0 && (/^[a-z0-9]{1,12}[-/][a-z0-9]{1,12}$/i.test(w) || findMarket(market, w) !== null || marketAwaited(market, w))))) coin = w
    else rest.push(w)
  }
  if (price === null) return { error: 'Give a price: /lab-alert BTC above 65000, or /lab-alert SOL 200.' }
  const typed = coin ?? chartCoin ?? 'BTC'
  const found = findMarket(market, typed)
  if (!found) {
    if (marketAwaited(market, typed)) return { error: `${MARKETS_AWAITED}, so the ${awaitedNames(typed)} alert can't be set. Try again in a minute.\nNext: /lab-alert ${cmdOf(marketKeyOf(typed))}${dir ? ` ${dir}` : ''} ${priceWord}${rest.length > 0 ? ` ${rest.join(' ')}` : ''}` }
    // No prices read at all: the read failed, which says nothing about the coin.
    if (market === null) return { error: `Hyperliquid is not answering just now, so the ${typed} alert was not set. Try again in a minute.\nNext: /lab-alert ${text.trim().replace(/\s+/g, ' ')}` }
    return { error: `No Hyperliquid perp named ${typed}. E.g. /lab-alert BTC above 65000, or /lab-alert SOL rsi < 30.` }
  }

  // In bar replay the live price is never compared or said: the person says the side, and the alert waits for live.
  const last = isPractice ? null : (market?.coins[found]?.price ?? null)
  // The price of one PEPE is no price of kPEPE; a percent counts from the price now, whatever the unit.
  if (coin !== null && pct === null && isByThousand(coin, found)) {
    const k = thousandWords(found, price, last)
    return { error: `${k.why}. So no alert was set.\nNext: /lab-alert ${found}${dir ? ` ${dir}` : ''} ${numberText(k.price)}${rest.length > 0 ? ` ${rest.join(' ')}` : ''}` }
  }
  if (pct !== null) {
    if (last === null) return { error: isPractice ? `In practice the live price stays hidden, so ${priceWord} has nothing to count from. Say a price, or go back to live.\nNext: /lab-chart practice off` : `The price of ${nameOf(found)} could not be read just now, so ${priceWord} has nothing to count from. Try again in a minute.\nNext: /lab-alert ${text.trim()}` }
    if (dir === 'below' && pct >= 100) return { error: `A price can't fall by 100% or more, so no alert was set.\nNext: /lab-alert list` }
    if (dir === null || pct === 0) return { error: `${priceWord} up or down from the price now (${fmtMark(last)})? Say which way.\nNext: /lab-alert ${pct > 0 && pct < 100 ? `${cmdOf(found)} drops ${priceWord}` : 'list'}` }
    price = percentFrom(last, dir === 'above' ? pct : -pct)
    rest.unshift(`${priceWord} ${dir === 'above' ? 'over' : 'under'} ${fmtMark(last)}${rest.length > 0 ? ',' : ''}`)
  }
  if (last !== null && price === last) return { error: `${nameOf(found)} is at ${fmtMark(last)} right now, so there is nothing to wait for. Say above or below, a little away, like /lab-alert ${cmdOf(found)} ${dir ?? 'above'} ${roundAt(last, dir === 'below' ? -1 : 1)}.\nNext: /lab-alert list` }
  if (dir === null) {
    if (last === null) return { error: `Say above or below: /lab-alert ${cmdOf(found)} above ${fmtMark(price)}.` }
    dir = price >= last ? 'above' : 'below'
  }
  if (last !== null && (dir === 'above' ? last >= price : last <= price))
    return { error: `${nameOf(found)} is already ${dir} ${fmtMark(price)} (now ${fmtMark(last)}).` }
  return { coin: found, dir, price, note: rest.join(' ').replace(/^\(((?:[^()]|\([^()]*\))*)\)$/, '$1').slice(0, 40), at: now }
}

/** Words that join a second price to the first: "or", a comma, "and" with no side ("above X and below Y" is refused before, parseCondition). */
const JOINS = /^(?:or|and|[,;/&–-])$/i
const SIDES = /^(?:(above|over|>|crosses-above)|below|under|<|crosses-below)$/i
/** Words around a second price that add nothing: "or if it drops below 90,000". */
const AROUND = /^(?:it|its|it's|crosses|reaches|hits|back|to|at|also|alert)$/i

/**
 * A typed price alert, or one for each price: "BTC above 105,000 or below 90,000", "BTC 105000, 90000". Both are set or
 * neither: when one can't be, the answer says what to type. A price inside a note ("retest of 140") stays the note's.
 */
export function parseAlerts(text: string, market: Market | null, chartCoin: string | null, now: number, isPractice = false): PriceAlert[] | { error: string } {
  // "btc drops 2 percent" is a move of the price, one word to read.
  text = moveWords(text)
  const one = (list: readonly string[]) => parseAlert(list.join(' '), market, chartCoin, now, isPractice)
  // "105000," is a price and a comma, "or," an "or".
  const words = marketWords(text.trim()).flatMap(w => (/[,;]$/.test(w) && (priceOf(w.slice(0, -1)) !== null || JOINS.test(w.slice(0, -1))) ? [w.slice(0, -1), w.slice(-1)] : [w]))
  const i = words.findIndex(w => priceOf(w) !== null)
  const j = words.findIndex((w, k) => k > i && priceOf(w) !== null)
  const isPlain = (w: string) => JOINS.test(w) || SIDES.test(w) || FILLER.test(w) || AROUND.test(w)
  // "not above 250" is a note, not the coin NOT.
  const isCoin = (w: string) => !isPlain(w) && w !== 'not' && (findMarket(market, w) !== null || marketAwaited(market, w))
  // The words right before the second price that belong to it: its side, its coin and what joins it to the first.
  let k = j
  while (k > i + 1 && (isPlain(words[k - 1] ?? '') || isCoin(words[k - 1] ?? ''))) k--
  const own = words.slice(k, j)
  const isJoined = own.some(w => JOINS.test(w))
  // A price, not a count or a year in a note ("over 2 days"): of the first one's size, or of a coin named with it.
  const ratio = (priceOf(words[j] ?? '') ?? 0) / (priceOf(words[i] ?? '') ?? 1)
  const isPrice = (ratio > 0.2 && ratio < 5) || own.some(isCoin)
  // With no side said ("105,000 or 90,000", "105000, 90000") a comma, a dash or nothing joins it only as the last word.
  const isPlainPrice = isPrice && (j === words.length - 1 || !own.every(w => /^[,;–-]$/.test(w)))
  // "breakout, below 90,000": the comma stands at the end of the first one's note.
  const isListed = k === i + 1 || /[,;]$/.test(words[k - 1] ?? '')
  const isTwo = i >= 0 && j > i && (own.some(w => SIDES.test(w)) ? isJoined || (isListed && isPrice) : k === i + 1 && isPlainPrice)
  const side = SIDES.exec(words.slice(i + 1, j < 0 ? undefined : j).findLast(w => SIDES.test(w)) ?? '')
  const typed = (a: PriceAlert) => `/lab-alert ${cmdOf(a.coin)} ${a.dir} ${fmtMark(a.price)}`
  const first = one(isTwo ? words.slice(0, k).map((w, n) => (n === k - 1 ? w.replace(/[,;]$/, '') : w)) : words.filter((w, n) => n !== i + 1 || !/^[,;]$/.test(w)))
  if (!isTwo) {
    // A condition, or "or" and a price that is not clear: never a note that reads as if it were set.
    if ('error' in first) return first
    const isOr = /^or$/i.test(words[i + 1] ?? '')
    const rest = words.slice(JOINS.test(words[i + 1] ?? '') ? i + 2 : i + 1).join(' ')
    const when = isOr || /[<>]|\b(?:above|below|over|under)\b/i.test(rest) ? parseWhenAlert(`${cmdOf(first.coin)} ${rest}`, market, first.coin, null, now) : null
    if (when !== null && !('error' in when)) return { error: `One alert at a time: ${typed(first)}, then /lab-alert ${cmdOf(first.coin)} ${rest}.` }
    if (!isOr) return [first]
    if (j > i && side && isPrice) return { error: `One price per alert: ${typed(first)}, then /lab-alert ${cmdOf(first.coin)} ${side[1] ? 'above' : 'below'} ${words[j]}.` }
    return side || (j > i && isPrice) ? { error: `The second price can't be read, so nothing is set.\nNext: ${typed(first)}` } : [first]
  }
  // Its own coin when it names one, else the first price's.
  const coin = own.find(isCoin) ?? words.slice(0, i).find(isCoin)
  const near = SIDES.exec(own.findLast(w => SIDES.test(w)) ?? '')
  const more = parseAlerts([coin ?? '', near ? (near[1] ? 'above' : 'below') : '', ...words.slice(j)].join(' '), market, chartCoin, now, isPractice)
  // One of them can't be set ("already below"): neither is, and the other is there to type.
  const neither = (error: string, other: PriceAlert) => ({ error: `${error.replace(/\.$/, '')}, so neither is set.\nNext: ${typed(other)}` })
  const isPast = (error: string) => / is already .*\)\.$/.test(error)
  if ('error' in first) {
    if (!('error' in more) && isPast(first.error)) return neither(first.error, more[0] as PriceAlert)
    // A coin it can't read just now: the answer repeats all that was typed.
    const whole = parseAlert(text, market, chartCoin, now, isPractice)
    return 'error' in whole ? whole : first
  }
  if ('error' in more) {
    if (more.error.startsWith(MARKETS_AWAITED)) return { error: `${MARKETS_AWAITED}, so nothing is set. Try again in a minute.\nNext: /lab-alert ${text.trim()}` }
    if (more.error.startsWith('Say above or below')) return { error: `Say above or below for both: ${typed(first)} or ${own.some(isCoin) ? `${coin} above` : first.dir === 'above' ? 'below' : 'above'} ${words[j]}` }
    return isPast(more.error) ? neither(more.error, first) : more
  }
  // "or below 90,000 range break": the note at the end is for both.
  return [{ ...first, note: first.note || (more[0]?.note ?? '') }, ...more]
}

/** "Alert set: BTC above 65,000." or, for two, "Alerts set: BTC above 105,000 · BTC below 90,000."; a price far from the one now (`m`: null in practice) is said beside it. */
export function setText(got: readonly PriceAlert[], m: Market | null = null): string {
  const far = got.map(a => (a.when ? '' : farWords(a.price, m?.coins[a.coin]?.price))).filter(x => x !== '')
  return [`Alert${got.length > 1 ? 's' : ''} set: ${got.map(alertText).join(' · ')}.`, ...far].join(' ')
}

/** The alerts the market reached, and the ones still waiting. */
export function hitAlerts(alerts: readonly PriceAlert[], market: Market): { hit: { alert: PriceAlert; price: number }[]; left: PriceAlert[] } {
  const hit: { alert: PriceAlert; price: number }[] = []
  const left: PriceAlert[] = []
  for (const a of alerts) {
    // Condition alerts are checked on candles, apart from the price.
    if (a.when) {
      left.push(a)
      continue
    }
    const price = market.coins[a.coin]?.price
    if (price !== undefined && (a.dir === 'above' ? price >= a.price : price <= a.price)) hit.push({ alert: a, price })
    else left.push(a)
  }
  return { hit, left }
}

/** A waiting alert that can never come, its coin no longer traded: when the member was told so. It stays on the list until they take it off. */
export type DeadAlert = PriceAlert & { deadAt?: number }
export const isDeadAlert = (a: PriceAlert): boolean => typeof (a as DeadAlert).deadAt === 'number'

/** "BTC above 65,000" plus its note, and why it can never come when its coin is gone. */
export function alertText(a: PriceAlert): string {
  const dead = isDeadAlert(a) ? ' · can never come, no longer traded' : ''
  if (a.when) return `${nameOf(a.coin)} when ${plainRule(a.when)} on ${a.interval ?? '1h'}${a.forming ? FORMING_LABEL : ''}${dead}`
  return `${nameOf(a.coin)} ${a.dir} ${fmtMark(a.price)}${a.note ? ` (${a.note})` : ''}${dead}`
}

/** What the person sees when one is reached. */
export function hitText(a: PriceAlert, price: number): string {
  return `${nameOf(a.coin)} is ${a.dir} ${fmtMark(a.price)}: now ${fmtMark(price)}.${a.note ? ` ${a.note}.` : ''}`
}

/** A gap longer than this since the last live check (they come every 30 s) is read on candles: Claude Code was closed, the PC slept, or practice. */
export const MISSED_GAP_MS = 45_000

/** Up to this gap the candles read are 1m (1442 at most). */
export const MISSED_MINUTE_MS = 24 * 3_600_000

/** Under this gap the candles read are 5m (a weekend fits: 1442 candles at most), else 1h. */
export const MISSED_FINE_MS = 5 * 24 * 3_600_000

/** How many candles back Kraken's own reach in a look back, of any length: it gives its newest 720 and no more. */
export const KRAKEN_REACH = 719

/** How many said alerts are kept, for Claude's "Alerts said lately" and the count since the last visit. */
export const SAID_KEEP = 50
/** How many of them "Alerts said lately" lists (as many as can wait at once); with more it says so. */
const SAID_SHOWN = 10

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** "6 Dec" in UTC. */
function dayOf(t: number): string {
  const d = new Date(t)
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()] ?? ''}`
}

/** "03:10" in UTC. */
function clockOf(t: number): string {
  const d = new Date(t)
  return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`
}

/**
 * The first candle that opened since the alert was set and since the desk last checked (`after`) and reached the
 * alert's price: its open time and its high (above) or low (below). A candle that opened earlier never counts.
 */
export function reachedSince(a: PriceAlert, candles: readonly Candle[], after: number): { t: number; price: number } | null {
  if (a.when) return null
  const from = Math.max(typeof a.at === 'number' ? a.at : after, after)
  let first: { t: number; price: number } | null = null
  for (const c of candles) {
    if (c.t < from || (first !== null && c.t >= first.t)) continue
    if (a.dir === 'above' ? c.h >= a.price : c.l <= a.price) first = { t: c.t, price: a.dir === 'above' ? c.h : c.l }
  }
  return first
}

/** What the person sees when an alert was reached while the desk was not checking, with the price now; `len` is the candle read (an hour says its span). */
export function missedText(a: PriceAlert, hit: { t: number; price: number }, priceNow: number, len = 300_000): string {
  const when = len >= 24 * 3_600_000 ? '' : len > 300_000 ? `, between ${clockOf(hit.t)} and ${clockOf(hit.t + len)} UTC` : `, about ${clockOf(hit.t)} UTC`
  return `${nameOf(a.coin)} got to ${fmtMark(a.price)} while the desk was not checking (${dayOf(hit.t)}${when}). Now ${fmtMark(priceNow)}.${a.note ? ` ${a.note}.` : ''}`
}

/** An alert the desk said, and when. `of`: which one (alertKeyOf), when the list it is off could not be saved then. `isMissed`: it came while the desk was not checking. */
export type SaidAlert = { text: string; t: number; of?: string; isMissed?: true }

/** The said alerts as saved: only well-formed entries. */
export function saidFrom(raw: unknown): SaidAlert[] {
  if (!Array.isArray(raw)) return []
  return (raw as unknown[]).filter((x): x is SaidAlert => {
    const o = x as Partial<SaidAlert> | null
    return !!o && typeof o.text === 'string' && typeof o.t === 'number'
  })
}

/** How many came true since the last visit without the member there: those told live in this sitting (from `sitting` on) are not news. */
export function cameSince(said: readonly SaidAlert[], from: number, now: number, sitting: number): number {
  return said.filter(s => s.t > from && s.t <= now && (s.t < sitting || s.isMissed === true)).length
}

/** For Claude: the alerts said in the last 24 hours, newest first, at most 10 and then how many there were; '' when none. */
export function saidLine(said: readonly SaidAlert[], now: number): string {
  const recent = said.filter(s => s.t <= now && now - s.t <= 24 * 3_600_000).sort((x, y) => y.t - x.t)
  if (recent.length === 0) return ''
  const shown = recent.slice(0, SAID_SHOWN)
  return `Alerts said lately${recent.length > shown.length ? ` (the newest ${shown.length} of ${recent.length})` : ''}: ${shown.map(s => `${s.text} (${dayOf(s.t)} ${clockOf(s.t)} UTC)`).join(' · ')}`
}
