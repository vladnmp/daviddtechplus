// Scan: a condition over the watchlist, on the latest candle, like a small TradingView screener.
// "rsi < 30", "close > ema 200", "ema 20 crosses above ema 50", up to 4 joined by "and". Each side is a formula (Pine) or a short word.
// Pure: no `$`.

import type { Candle } from '../types'
import type { Node } from './formula'
import { evalFormula, formulaWarmup, parseFormula, printFormula } from './formula'
import { shutSaid } from './brokersay'
import { cmdOf, isMarket, nameOf } from './markets'
import { bareRule, oddTime, timeWords } from './typed'
import { homeCoin, venueOf } from './venues'

export type ScanOp = '<' | '>' | '<=' | '>=' | 'crosses above' | 'crosses below'
export type Scan = { left: Node; op: ScanOp; right: Node; text: string; interval: string | null; name?: string; and?: Scan[] }

/** At most this many conditions joined by "and" in one scan or alert. */
export const SCAN_PARTS = 4

/** At most this many coins per scan, one request each, one after another. */
export const SCAN_MAX = 6
export const SCAN_EXAMPLES = ['rsi < 30', 'close > ema 200', 'ema 20 crosses above ema 50', 'rsi 14 > 70 on 4h']
/** The short words a side can be, said when a word is unknown. */
export const SCAN_WORDS = 'price, volume, rsi, ema 50, sma 200, atr, cci, macd, macd avg, macd hist, bb upper, bb lower'

/** Scans by name, for people who don't want to write one: the words most traders use, as the condition they mean. */
export const NAMED_SCANS: Readonly<Record<string, string>> = {
  oversold: 'rsi < 30',
  overbought: 'rsi > 70',
  uptrend: 'close > ema 200',
  downtrend: 'close < ema 200',
  'golden cross': 'sma 50 crosses above sma 200',
  'death cross': 'sma 50 crosses below sma 200',
}

/** "oversold on 4h" → "rsi < 30 on 4h"; anything else as it is. */
export function expandNamed(text: string): string {
  const m = /^\s*([a-z ]+?)(\s+(?:on\s+)?(?:1m|5m|15m|1h|4h|1d|1w))?\s*$/i.exec(text)
  const named = m ? NAMED_SCANS[(m[1] ?? '').toLowerCase().replace(/\s+/g, ' ')] : undefined
  return named ? `${named}${m?.[2] ?? ''}` : text
}

/**
 * The plain words for a comparison: "price above ema 200" and "rsi is under 30" → > and <; "rsi drops below 30",
 * "goes above" and "crosses over" → crosses below or above.
 */
export function plainOps(text: string): string {
  const side = (w: string) => (/^(?:above|over)$/i.test(w) ? 'above' : 'below')
  return text
    .replace(/\s+/g, ' ')
    .replace(/ (?:crosses|goes|gets|moves|rises|climbs|jumps|drops|falls|dips|sinks) (above|over|below|under) /gi, (_, w: string) => ` crosses ${side(w)} `)
    .replace(/(?<! crosses) (?:is )?(above|over|below|under) /gi, (_, w: string) => (side(w) === 'above' ? ' > ' : ' < '))
}

/** The chart's MACD lines in Pine: the MACD line, its avg (TradingView's "signal") or the histogram between them. */
function macdPine(fast: string | undefined, slow: string | undefined, avg: string | undefined, part: string | undefined): string {
  const line = `ta.ema(close, ${fast ?? 12}) - ta.ema(close, ${slow ?? 26})`
  const smooth = `ta.ema(${line}, ${avg ?? 9})`
  return part === 'avg' || part === 'signal' ? smooth : part?.startsWith('hist') ? `(${line} - ${smooth})` : `(${line})`
}

/** The chart's Bollinger lines in Pine: "bb upper" → ta.sma(close, 20) + 2 * ta.stdev(close, 20). */
function bbPine(len: string | undefined, mult: string | undefined, part: string): string {
  const mid = `ta.sma(close, ${len ?? 20})`
  return part === 'upper' ? `(${mid} + ${mult ?? 2} * ta.stdev(close, ${len ?? 20}))` : part === 'lower' ? `(${mid} - ${mult ?? 2} * ta.stdev(close, ${len ?? 20}))` : mid
}

/** Short words people type, as Pine: "rsi" → ta.rsi(close, 14), "ema 50" → ta.ema(close, 50), "cci" → ta.cci(hlc3, 20), "price" → close. */
export function expandWords(text: string): string {
  return text
    .toLowerCase()
    // "macd", "macd avg", "macd hist", with the chart's lengths before or after: "macd 8 21 5 avg", "macd avg 8 21 5".
    .replace(/(?<![.\w])macd(?:\s+(\d+)\s+(\d+)(?:\s+(\d+))?)?(?:\s+(avg|signal|hist(?:ogram)?|line))?(?:\s+(\d+)\s+(\d+)(?:\s+(\d+))?)?(?![\w(.])/g,
      (_, a?: string, b?: string, c?: string, part?: string, d?: string, e?: string, f?: string) => macdPine(a ?? d, b ?? e, c ?? f, part))
    // "bb upper", "bb lower", "bb basis", with the length and width before or after: "bb 20 2.5 upper", "bb upper 20 2.5".
    .replace(/(?<![.\w])(?:bb|bollinger)(?:\s+(\d+)(?:\s+(\d+(?:\.\d+)?))?)?\s+(upper|lower|basis|middle|mid)(?:\s+(\d+)(?:\s+(\d+(?:\.\d+)?))?)?(?![\w(.])/g,
      (_, a?: string, b?: string, part = 'basis', c?: string, d?: string) => bbPine(a ?? c, b ?? d, part))
    .replace(/(?<![.\w])price\b/g, 'close')
    .replace(/(?<![.\w])open interest\b/g, 'oi')
    .replace(/(?<![.\w])(oi|dvol|vix|funding)\s+change(?:\s+(\d+))?\b(?!\s*\()/g, (_, s: string, n: string | undefined) => `ta.roc(${s}, ${n ?? 24})`)
    .replace(/(?<![.\w])(ema|sma|hma|wma|rma|vwma)\s+(\d+)\b(?!\s*\()/g, 'ta.$1(close, $2)')
    .replace(/(?<![.\w])cci(?:\s+(\d+))?\b(?!\s*\()/g, (_, n: string | undefined) => `ta.cci(hlc3, ${n ?? 20})`)
    .replace(/(?<![.\w])roc(?:\s+(\d+))?\b(?!\s*\()/g, (_, n: string | undefined) => `ta.roc(close, ${n ?? 9})`)
    .replace(/(?<![.\w])mom(?:\s+(\d+))?\b(?!\s*\()/g, (_, n: string | undefined) => `ta.mom(close, ${n ?? 10})`)
    .replace(/(?<![.\w])rsi(?:\s+(\d+))?\b(?!\s*\()/g, (_, n: string | undefined) => `ta.rsi(close, ${n ?? 14})`)
    .replace(/(?<![.\w])atr(?:\s+(\d+))?\b(?!\s*\()/g, (_, n: string | undefined) => `ta.atr(${n ?? 14})`)
}

/** A rule as the desk keeps it, in the words a member types: "ta.rsi(close, 14) < 30" is "rsi < 30". Words that would not read back as the same rule stay as kept. */
export function plainRule(rule: string): string {
  const said = rule
    .replace(/\bta\.rsi\(close, 14\)/g, 'rsi')
    .replace(/\bta\.atr\(14\)/g, 'atr')
    .replace(/\bta\.(ema|sma|hma|wma|rma|rsi)\(close, (\d+)\)/g, '$1 $2')
    .replace(/\bta\.atr\((\d+)\)/g, 'atr $1')
  if (said === rule) return rule
  const back = parseScan(said, { funding: true })
  return 'error' in back || back.text !== rule ? rule : said
}

/**
 * "rsi < 30 on 4h" → the two sides, the comparison and the interval; or a plain error. "rsi < 30 and close > ema 200"
 * gives the first condition with the rest in `and`; all of them must hold.
 */
export function parseScan(input: string, opts: { funding?: boolean } = {}): Scan | { error: string } {
  // "when rsi < 30", "if close > ema 200": the word joins, as the desk itself says an alert ("BTC when rsi < 30 on 1h").
  const raw = bareRule(plainOps(input))
  // "rsi < 30 and" with nothing after it (or before it): the same plain line as an empty side in the middle.
  if (/(?:^|\s)and\s*$|^\s*and\s/i.test(raw)) return { error: `Scan: say a condition on each side of "and", e.g. rsi < 30 and close > ema 200.` }
  const pieces = raw.split(/\s+and\s+/i).map(x => x.trim())
  if (pieces.length > 1) return parseParts(pieces, opts)
  // In the history lab, "funding > 20%" reads as %/yr, the way the status line shows it.
  const said = opts.funding ? raw.replace(/(\d)\s*%/g, '$1') : raw
  const expanded = expandNamed(said)
  const name = expanded !== said ? said.trim().toLowerCase().replace(/\s+(?:on\s+)?(?:1m|5m|15m|1h|4h|1d|1w)$/, '').replace(/\s+/g, ' ') : undefined
  let text = timeWords(expanded).trim()
  const odd = oddTime(text)
  if (odd) return { error: `Scan: there are no ${odd.said} candles here. Timeframes: 1m 5m 15m 1h 4h 1d 1w.` }
  const usage = `Try: ${SCAN_EXAMPLES.map(x => `/lab-scan ${x}`).join(' · ')} · or by name: ${Object.keys(NAMED_SCANS).join(', ')}`
  if (text === '') return { error: usage }
  let interval: string | null = null
  const iv = /\s+(on\s+)?(1m|5m|15m|1h|4h|1d|1w)\s*$/i.exec(text)
  // "volume > 5m" is five million, not an interval: a bare "5m" right after the comparison is the number.
  const isNumber = iv !== null && iv[1] === undefined && /(?:[<>]=?|crosses\s+(?:above|below))\s*$/i.test(text.slice(0, iv.index))
  if (iv && !isNumber) {
    interval = (iv[2] ?? '').toLowerCase()
    text = text.slice(0, iv.index)
  }
  // "4h rsi < 30": the timeframe said first.
  const lead = interval === null ? /^(?:on\s+)?(1m|5m|15m|1h|4h|1d|1w)\s+(?=[a-z(])/i.exec(text) : null
  if (lead) {
    interval = (lead[1] ?? '').toLowerCase()
    text = text.slice(lead[0].length)
  }
  // "macd crosses above signal": the avg of the MACD said in the same condition, at its lengths.
  const lens = /(?<![.\w])macd((?:\s+\d+){2,3})/i.exec(text)?.[1] ?? ''
  const bare = /(?<![.\w])macd\b/i.test(text) ? /(?<!macd(?:\s+\d+){0,3}\s+)(?<![.\w])(?:avg|signal)\b(?!\s*\()/gi : /(?<!macd(?:\s+\d+){0,3}\s+)(?<![.\w])signal\b(?!\s*\()/gi
  text = text.replace(bare, `macd${lens} avg`)
  const m = /\s+crosses\s+(above|below)\s+|\s*(<=|>=|<|>)\s*/i.exec(text)
  if (!m) return { error: `Compare two things with <, >, <=, >=, "above", "below" or "crosses above/below". ${usage}` }
  const op = (m[1] ? `crosses ${m[1].toLowerCase()}` : m[2]) as ScanOp
  const sides = [text.slice(0, m.index), text.slice(m.index + m[0].length)]
  const nodes: Node[] = []
  for (const side of sides) {
    // "rsi <" with nothing after it: say so, rather than the help for a plot.
    if (side.trim() === '') return { error: `Scan: say what to compare on each side of "${op}", e.g. ${op.startsWith('crosses') ? `ema 20 ${op} ema 50` : `rsi ${op} 30`}.` }
    const n = parseFormula(expandWords(side), { allowConst: true, allowFunding: opts.funding === true })
    // An unknown word ("stoch", "vwap"): the words a scan knows, not the long help for a plot.
    const unknown = 'error' in n ? /^(?:Formula: )?"([a-z_][\w.]*)" is not a series here/i.exec(n.error)?.[1] : undefined
    if (unknown) return { error: `Scan: "${unknown}" isn't a word it knows. Words: ${SCAN_WORDS}${opts.funding ? ', funding, oi change, dvol, vix' : ''}; or Pine, e.g. ta.ema(close, 20) - ta.ema(close, 50).` }
    if ('error' in n) return { error: `${n.error.replace(/^Formula: /, 'Scan: ')}` }
    nodes.push(n)
  }
  const [left, right] = nodes as [Node, Node]
  if (left.t === 'num' && right.t === 'num') return { error: `Scan: one side needs a series, e.g. rsi or close. ${usage}` }
  return { left, op, right, text: `${printFormula(left)} ${op} ${printFormula(right)}`, interval, ...(name ? { name } : {}) }
}

/** "rsi < 30 and close > ema 200 on 4h": each part read alone, one interval for all of them. */
function parseParts(pieces: readonly string[], opts: { funding?: boolean }): Scan | { error: string } {
  if (pieces.some(p => p === '')) return { error: `Scan: say a condition on each side of "and", e.g. rsi < 30 and close > ema 200.` }
  if (pieces.length > SCAN_PARTS) return { error: `Scan: up to ${SCAN_PARTS} conditions joined by "and".` }
  const parts: Scan[] = []
  for (const p of pieces) {
    const s = parseScan(p, opts)
    if ('error' in s) {
      if (!/crosses\s+(?:above|below)|[<>]/i.test(expandNamed(p))) return { error: `Scan: each condition joined by "and" needs its own <, > or crosses, e.g. close > ema 200 and rsi < 40.` }
      return s
    }
    parts.push(s)
  }
  const intervals = [...new Set(parts.map(p => p.interval).filter((x): x is string => x !== null))]
  if (intervals.length > 1) return { error: `Scan: one interval for all the conditions, said once at the end, e.g. rsi < 30 and close > ema 200 on 4h.` }
  const [first, ...rest] = parts as [Scan, ...Scan[]]
  // With "and", the name says each part: "uptrend (close > ta.ema(close, 200)) and ta.rsi(close, 14) > 40".
  const name = parts.some(p => p.name) ? parts.map(p => (p.name ? `${p.name} (${plainRule(p.text)})` : plainRule(p.text))).join(' and ') : undefined
  const one = (p: Scan): Scan => ({ left: p.left, op: p.op, right: p.right, text: p.text, interval: null })
  return { ...one(first), text: parts.map(p => p.text).join(' and '), interval: intervals[0] ?? null, ...(name ? { name } : {}), and: rest.map(one) }
}

/** Every condition in a scan: the first, then the ones joined by "and". */
function partsOf(scan: Scan): Scan[] {
  return [scan, ...(scan.and ?? [])]
}

/** How many candles a scan wants so both sides of every condition have settled. */
export function scanWarmup(scan: Scan): number {
  return Math.max(...partsOf(scan).map(p => Math.max(formulaWarmup(p.left), formulaWarmup(p.right))))
}

/** The first condition's two numbers; with "and", `parts` holds every condition's (null for one still warming up). */
export type ScanHit = { match: boolean; left: number; right: number; parts?: ({ left: number; right: number } | null)[] } | null

/**
 * The scan on the latest candle: true only when every condition holds; null while a side is still warming up. With
 * "and", a condition that is clearly false settles it as false even while another is still warming up.
 */
export function scanCandles(scan: Scan, candles: readonly Candle[]): ScanHit {
  if (!scan.and || scan.and.length === 0) return oneCandles(scan, candles)
  const hits = partsOf(scan).map(p => oneCandles(p, candles))
  const known = hits.filter((h): h is NonNullable<ScanHit> => h !== null)
  const first = known[0]
  if (!first || (known.length < hits.length && known.every(h => h.match))) return null
  return { match: known.length === hits.length && known.every(h => h.match), left: first.left, right: first.right, parts: hits.map(h => (h ? { left: h.left, right: h.right } : null)) }
}

/** One condition on the latest candle (and the one before for a cross). */
function oneCandles(scan: Scan, candles: readonly Candle[]): ScanHit {
  const a = evalFormula(scan.left, candles)
  const b = evalFormula(scan.right, candles)
  const i = candles.length - 1
  const [x, y, px, py] = [a[i], b[i], a[i - 1], b[i - 1]]
  if (x === null || x === undefined || y === null || y === undefined) return null
  switch (scan.op) {
    case '<':
      return { match: x < y, left: x, right: y }
    case '>':
      return { match: x > y, left: x, right: y }
    case '<=':
      return { match: x <= y, left: x, right: y }
    case '>=':
      return { match: x >= y, left: x, right: y }
    case 'crosses above':
    case 'crosses below': {
      if (px === null || px === undefined || py === null || py === undefined) return null
      const up = scan.op === 'crosses above'
      return { match: up ? px <= py && x > y : px >= py && x < y, left: x, right: y }
    }
  }
}

/** A value in a few characters: prices with separators, small numbers with two decimals. */
export function fmtScan(n: number): string {
  const a = Math.abs(n)
  if (a >= 1000) return n.toLocaleString('en-US', { maximumFractionDigits: 0 })
  if (a >= 1) return n.toFixed(2)
  return n.toPrecision(3)
}

/** The numbers behind a hit: "28.40 vs 30", or one pair per condition joined by "; ". */
export function hitNumbers(hit: NonNullable<ScanHit>): string {
  return (hit.parts ?? [hit]).map(p => (p ? `${fmtScan(p.left)} vs ${fmtScan(p.right)}` : 'not enough candles yet')).join('; ')
}

/**
 * The answer: matches first, then the rest with their numbers, then a next step; `open` is the chart open on this
 * interval, `again` the scan as it was typed. "No matches" is said of the coins that were read alone: a coin whose
 * candles could not be read (hit 'error') is named as that, and with none read nothing was scanned. `shut`: those whose
 * broker refuses requests from here, where waiting does not help.
 */
export function scanText(scan: Scan, interval: string, rows: readonly { coin: string; hit: ScanHit | 'error' }[], open: string | null = null, again = `${scan.text} on ${interval}`, shut: readonly string[] = []): string {
  const yes = rows.filter(r => r.hit !== 'error' && r.hit?.match)
  const no = rows.filter(r => r.hit !== 'error' && r.hit && !r.hit.match)
  const [unread, young] = [rows.filter(r => r.hit === 'error'), rows.filter(r => r.hit === null)]
  const namesOf = (list: readonly { coin: string }[]) => list.map(r => nameOf(r.coin)).join(', ')
  const nums = (r: { hit: ScanHit | 'error' }) => (r.hit && r.hit !== 'error' ? hitNumbers(r.hit) : '')
  const label = scan.name ? (scan.and ? scan.name : `${scan.name} (${plainRule(scan.text)})`) : plainRule(scan.text)
  // The scan reads the candle still forming, as a screener does; condition alerts wait for its close.
  const lines = [`Scan: ${label} on ${interval}, latest candle (forming candle), ${rows.length} coin${rows.length === 1 ? '' : 's'}.`]
  const [closed, busy] = [unread.filter(r => shut.includes(r.coin)), unread.filter(r => !shut.includes(r.coin))]
  const by = [...new Set(closed.map(r => venueOf(r.coin)))].join(' and ')
  if (closed.length > 0 && closed.length === rows.length) return `Scan: ${label} on ${interval}: ${shutSaid(by, `the candles of ${namesOf(closed)} could not be read and nothing was scanned`)}.\nNext: /lab-chart ${closed.some(r => isMarket(r.coin)) ? 'BTC' : homeCoin(closed[0]?.coin ?? 'BTC')} ${/Kraken/.test(by) ? 'coinbase' : 'kraken'} ${interval}`
  if (unread.length > 0 && unread.length === rows.length) return `Scan: ${label} on ${interval}: the candles of ${namesOf(unread)} could not be read just now, so nothing was scanned. Try again in a minute.\nNext: /lab-scan ${again}`
  const asked = yes.length + no.length
  if (yes.length > 0) lines.push(`Matches: ${yes.map(r => `${nameOf(r.coin)} (${nums(r)})`).join(', ')}.`)
  else if (asked > 0) lines.push(unread.length > 0 ? `No matches in the ${asked} coin${asked === 1 ? '' : 's'} read.` : 'No matches right now.')
  if (no.length > 0) lines.push(`Not now: ${no.map(r => `${nameOf(r.coin)} (${nums(r)})`).join(', ')}.`)
  if (young.length > 0) lines.push(`Not enough candles yet for this: ${namesOf(young)}.`)
  if (busy.length > 0) lines.push(`Could not be read just now, so not scanned: ${namesOf(busy)}. Try again in a minute.`)
  if (closed.length > 0) lines.push(`${shutSaid(by, `not scanned: ${namesOf(closed)}`)}.`)
  // Only a match is worth opening, and not the chart already open (it is scanned first).
  const first = yes.find(r => r.coin !== open)?.coin
  lines.push(first ? `Next: /lab-chart ${cmdOf(first)} ${interval}` : busy.length > 0 ? `Next: /lab-scan ${again}` : 'Next: /lab-watch')
  return lines.join('\n')
}
