/**
 * What the desk says when a coin at another broker could not be had: which command did nothing, and a next step that
 * does not lead back to the broker that is down. Words only: nothing here asks anybody.
 */

import type { BrokerId } from './venues'
import { BROKERS, BROKER_IDS, brokerParts, brokerWords, coinNamed, homeCoin, isBrokerCoin, namesBroker, pairOf } from './venues'

/** A coin that could not be had: `next` a coin at a broker that has it ("BTC kraken"), or a whole line; `down` the broker that gave nothing just now and the coin's name at Hyperliquid. */
export type Missed = { error: string; next?: string; down?: { id: BrokerId; coin: string } }

/** What a command left undone, by its name without the desk's prefix. */
const UNDONE: Readonly<Record<string, string>> = {
  alert: 'No alert was set.',
  watch: 'The watchlist stays as it was.',
  mark: 'Nothing was drawn.',
  test: 'Nothing was tested.',
  swarm: 'Nothing was tested.',
  after: 'Nothing was looked up.',
  like: 'Nothing was looked up.',
}

/** A typed line with one broker's name in it changed for another's. Hyperliquid has dollars only, so a euro there goes. */
export function otherBroker(typed: string, id: BrokerId, to: string): string {
  const out = typed.replace(new RegExp(`\\b${id}:([A-Za-z0-9.]+/[A-Za-z]{3,4})`, 'gi'), `$1 ${id}`).replace(new RegExp(`\\b${id}\\b`, 'gi'), to)
  if (to !== 'hyperliquid') return out
  return out
    .split(/([\s,]+)/)
    .map(w => (/^(?:EUR|GBP)$/.test(pairOf(w).quote ?? '') ? pairOf(w).base.toLowerCase() : w))
    .join('')
}

/** The coins at a broker that keep a fee of their own, said with every fee of that broker, and how to take one off. */
export function keptFees(fees: Readonly<Record<string, number>>, id: BrokerId): string {
  const own = Object.entries(fees).flatMap(([c, pct]) => {
    const b = brokerParts(c)
    return b?.id === id ? [{ pair: `${b.base}/${b.quote}`, pct }] : []
  })
  return own.length === 0 ? '' : ` Set one by one, and kept: ${own.map(x => `${x.pair} ${Number(x.pct.toFixed(5))}%`).join(', ')} (/lab-fee ${own[0]?.pair.toLowerCase()} ${id} reset takes ${own.length === 1 ? 'it' : 'that one'} off).`
}

/** The words of a fee without the ones that are no coin ("btc kraken reset", "binance maker 0.02"): `tail` " reset" when it is to go. */
export function feeTail(typed: string): { rest: string; tail: string } {
  const text = typed.replace(/\b(?:maker|taker)\b/gi, ' ').replace(/\s+/g, ' ').trim()
  const m = namesBroker(text) ? (/^(.*\S)\s+(reset|off|default)[.!]*$/i.exec(text) ?? /^()(reset|off|default)\s+(\S.*)$/i.exec(text)) : null
  return m ? { rest: m[3] ?? (m[1] as string), tail: ` ${m[2]}` } : { rest: text, tail: '' }
}

/**
 * The broker and the coin of an idea in the member's own words: "short btc/eur kraken, looks heavy" is BTC/EUR there, "kraken
 * looks weak, long eth" ETH. `own` is a coin given beside the idea, `said` the one the idea names, `isCoin` whether a word is one.
 */
export function lookPlace(idea: string, own: string, said: string | null, isCoin: (word: string) => boolean): { id: BrokerId | 'home' | null; word: string | null } {
  const at = brokerWords(idea).asked[0]
  const beside = at?.coin && isCoin(pairOf(at.coin).base) ? at.coin : null
  // A pair keeps its money: BTC/EUR is another price than BTC. EUR/USD and the like are markets.
  const pair = [...idea.matchAll(/\b[A-Za-z0-9]{2,10}\/(?:usd[tc]?|eur|gbp)\b/gi)].map(m => m[0]).find(w => isCoin(pairOf(w).base)) ?? null
  return { id: at?.id ?? null, word: own !== '' ? own : (beside ?? pair ?? said) }
}

/** Whether a rule holds volume against a number of its own ("volume > 100"): that number is one broker's, and another's volume is many times it. */
export const fixedVolume = (texts: readonly (string | undefined)[]): boolean =>
  texts.some(t => (t ?? '').split(/\s+and\s+/i).some(p => /\bvolume\b/i.test(p) && /(?:^\s*[\d.,]+[km]?\s*(?:[<>]=?|above|below|over|under)|(?:[<>]=?|above|below|over|under)\s*[\d.,]+[km]?\s*$)/i.test(p.trim().replace(/\s+on\s+\d+[mhdw]$/i, ''))))

/**
 * Why a read failed, in plain words for every place that says it (the chart, its stale line, the replies): never the
 * network's or a server's own ("fetch failed: getaddrinfo ENOTFOUND", "answered 503"). `by`: whose answer was waited for.
 */
export function whyWords(error: string, by = 'Hyperliquid'): string {
  const who = /^(Hyperliquid|Kraken|Coinbase|Binance|Bybit)\b/.exec(error)?.[1]
  if (who === undefined) return `No answer from ${by}, check your internet`
  if (/\banswered 429\b|too many requests/i.test(error)) return `${who} is busy`
  if (/\banswered (?:403|451)\b|refuses requests/.test(error)) return `${who} refuses requests from here`
  if (/\banswered \d{3}\b|web page|broken answer|did not answer/.test(error)) return `${who} did not answer`
  return /cannot read$|in another form/.test(error) ? `${who} changed how it sends candles` : error
}

/** A broker closed to the member's country, in the same words everywhere: waiting does not help there, another broker does. */
export const shutSaid = (by: string, so: string): string => `${by} refuses requests from here, so ${so}. Waiting does not help`

/** A read that failed and what was not done for it: with the same line in a minute (`again`), or another broker's (`other`) where this one is closed. */
export function failSaid(err: unknown, by: string, so: string, again: string, other: string): string {
  const why = whyWords(err instanceof Error ? err.message : String(err), by)
  return /refuses requests/.test(why) ? `${why}, so ${so}. Waiting does not help.\nNext: /${other}` : `${why}, so ${so}. Try again in a minute.\nNext: /${again}`
}

/** Words said around a fee that name nothing: "set btc to 0.02", "my fee is 0.02". */
const FEE_FILL = /^(?:set|make|use|put|change|my|is|it|to|the|fees?|please|and)$/i

/**
 * "maker 0.01": a test fills at once and pays the taker fee, so a maker fee is none of its own and would make every test
 * look better than it should. `typed`: the line with the taker fee alone, where both are said; `shows`: what the line names,
 * so its fee can be shown. A fee is never offered here: typed as printed it would take the place of the member's own.
 */
export function makerFee(line: string): { typed: string } | { shows: string } {
  const said = line.replace(/\b(maker|taker)\s*\/\s*(?=maker|taker)/gi, '$1 ').replace(/(\d%?)\s*\/\s*(?=[\d.])/g, '$1 ').replace(/\s*=\s*|:\s*(?=[\s\d.]|$)/g, ' ').trim().split(/\s+/)
  const words = said.some(w => /\d/.test(w)) ? said.filter(w => !FEE_FILL.test(w)) : said
  const typed = words.join(' ')
  const isNum = (w: string) => /^[\d.,]+%?$/.test(w)
  const kinds = words.flatMap(w => (/^(?:maker|taker)$/i.test(w) ? [w.toLowerCase()] : []))
  const nums = words.filter(isNum)
  const BACK = /^(?:reset|off|default)$/i
  // "maker off": there is no maker fee to take off, so the member's own fees stay.
  if (!kinds.includes('maker') || (nums.length === 0 && (kinds.includes('taker') || !words.some(w => BACK.test(w))))) return { typed }
  const name = words.filter(w => !isNum(w) && !/^(?:maker|taker|[,/])$/i.test(w) && (nums.length > 0 || !BACK.test(w))).join(' ')
  const own = nums.length === kinds.length ? nums[kinds.indexOf('taker')] : undefined
  if (own !== undefined) return { typed: `${name} ${own}`.trim() }
  return { shows: name }
}

/** A coin's open interest and day's volume for the chart's header, in the money of its pair; spot has no open interest. */
export function headSizes(coin: string, ctx: { price: number; openInterest: number | null; dayVolume: number | null; isGone?: true }, usd: (v: number | null) => string): string[] {
  if (ctx.isGone) return []
  const b = brokerParts(coin)
  const money = (v: number | null) => (!b || b.quote.startsWith('USD') ? usd(v) : `${usd(v).replace('$', '')} ${b.quote}`)
  return [...(b && !BROKERS[b.id].isPerp ? [] : [`OI ${money(ctx.openInterest === null ? null : ctx.openInterest * ctx.price)}`]), `vol ${money(ctx.dayVolume)}`]
}

/** ETH beside a chart, or BTC beside ETH, at the chart's own broker and in its money, as a command takes it. */
export function besideAt(coin: string): string {
  const b = brokerParts(coin)
  const other = homeCoin(coin) === 'ETH' ? 'BTC' : 'ETH'
  if (!b) return other
  const [usual, ...more] = BROKERS[b.id].quotes
  return `${other}${b.quote !== usual && more.includes(b.quote) ? `/${b.quote}` : ''} ${b.id}`
}

/** The coins of a list whose brokers gave no price just now, each under its own broker's name; they stay where they are. */
export const silentWords = (coins: readonly string[], isShut: (id: BrokerId) => boolean): string =>
  BROKER_IDS.flatMap(id => {
    const own = coins.map(c => brokerParts(c)).filter(b => b?.id === id)
    return own.length === 0 ? [] : [` ${BROKERS[id].name} ${isShut(id) ? 'refuses requests from here' : 'does not answer just now'}: ${own.map(b => `${b?.base}/${b?.quote}`).join(', ')}. ${own.length === 1 ? 'It stays' : 'They stay'} in the list.`]
  }).join('')

/**
 * A line to type names Hyperliquid with its own coin while the chart is at another broker, where a coin typed alone is
 * the one there: "Next: /lab-chart ETH 1h" would open ETH at Kraken, not the one just spoken of. A coin the member
 * `typed` alone in this line is that broker's, so it stays as it is, and so does a line that names its broker itself
 * ("/lab-alert BTC above 65000 on kraken").
 */
export function homeNext(text: string, here: string | null, listed: Readonly<Record<string, unknown>>, typed = ''): string {
  if (!isBrokerCoin(here)) return text
  const own = namesBroker(typed) ? [] : typed.split(/\s+/).map(w => (coinNamed(w) ?? w).replace(/[^A-Za-z0-9]/g, '').toUpperCase())
  return text.replace(/^Next: .*$/gm, line =>
    namesBroker(line) ? line : line.replace(/(\/[a-z]+-(?:chart|test|after|like|alert|swarm|workshop|mark) )([A-Za-z0-9]{2,15})(?=[ :]|$)(?! (?:hyperliquid|kraken|coinbase|binance|bybit)\b)/g, (all: string, cmd: string, c: string) => (listed[c] && !own.includes(c.toUpperCase()) ? `${cmd}${c} hyperliquid` : all)),
  )
}

/**
 * The answer of a command whose coin could not be had: what it did not do, and the same line at a broker that answers
 * (`listed`: the coins Hyperliquid has just now).
 */
export function noCoinText(command: string, typed: string, m: Missed, listed: Readonly<Record<string, unknown>>): string {
  const name = command.replace(/^[a-z]+-/, '')
  const done = UNDONE[name]
  const said = done && !/\bset\b|stays as it was/.test(m.error) ? `${m.error} ${done}` : m.error
  // A broker closed to this country names one that is open; for one that is down it is the same coin at Hyperliquid.
  const there = m.next ?? (m.down && listed[m.down.coin] ? `${m.down.coin} hyperliquid` : undefined)
  // A list of the member's own: at another broker the same line would take another coin, or all the others. Only adding is safe.
  const isOwn = name === 'watch' ? !/^\s*add\b/i.test(typed) : name === 'alert' && /^\s*(?:remove|rm|del|delete|erase|cancel|clear|drop|take)\b|\b(?:off|remove)\s*$/i.test(typed)
  const line =
    there?.startsWith('/') ? there
    : isOwn ? `/${command} list`
    // The Swarm wants its rules with it.
    : (name !== 'swarm' || typed.includes(':')) && name !== 'chart' && m.down && there && new RegExp(`\\b${m.down.id}\\b`, 'i').test(typed) ? `/${command} ${otherBroker(typed.trim(), m.down.id, there.split(' ').pop() as string)}`
    : `/${command.slice(0, -name.length)}chart ${there ?? (m.down ? 'BTC hyperliquid' : 'BTC')} 1h`
  return `${said}\nNext: ${line}`
}
