// lab-desk: the "Next:" line of a reply, as both doors send it: one command alone, and one on every reply. Pure.

import type { Market } from '../types'
import { intervalOf } from './data'
import { COMMANDS } from './help'
import { ALIASES, cmdOf, everydayWord, findMarket, isMarket } from './markets'
import { chartWords } from './testwords'
import { nextSuggestion } from './tour'
import { changeList } from './indicators'
import { nearName, nearOf, oddTime } from './typed'
import { COIN_WORDS, moneyBeside, namesBroker, pairOf } from './venues'

/**
 * Every Next line as it is typed or copied whole. Where a Next line is made nothing is written
 * behind its command, so all that stands there is the command and the member's own words, and neither is ever cut.
 */
export const nextAlone = (text: string): string => text.replace(/^Next: (ask Claude "[^"]+").+$/gm, 'Next: $1')

/** Words that take something away, where a command says them; in the member's own words they are words. */
const TAKES_AWAY = /\s(?:off|clear|remove|reset|stop|forget|none|undo)(?=\s|$)/i
const OWN_WORDS = /^\/lab-(?:rules add|second-look|test|after|scan|swarm|alert(?! (?:remove|clear|undo|off)\b)|mark(?! (?:remove|clear|undo|off)\b)|workshop(?! (?:check|list|forget)\b)) /

/** What Tab offers of a reply: its Next line's command whole. None that takes something away, has a gap to fill in or brackets the prompt box can't hold. */
export function nextTip(text: string): string | null {
  const line = [...text.matchAll(/^Next: (\/lab.*)$/gm)].at(-1)?.[1]
  if (line === undefined) return nextSuggestion(text)
  return /<[a-z]+>|…|:(?:\s|$)|[()"]/i.test(line) || (!OWN_WORDS.test(line) && TAKES_AWAY.test(line)) ? null : line
}

/** Whether a refusal's Next line is the very line just typed, with no word that a second try helps: then it leads nowhere. One that did its work may be asked again (/lab-trades check). */
export const isSameAgain = (command: string, args: string, text: string): boolean => {
  const one = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase()
  const line = [...text.matchAll(/^Next: \/(.+)$/gm)].at(-1)?.[1]
  return line !== undefined && one(line) === one(`${command} ${args}`) && (REFUSED.test(text) || /\bnothing was\b|\bstays? as it was\b/i.test(text)) && !/\b(?:again|moment|minutes?|later|just now|busy)\b|not answering/i.test(text)
}

/** An indicator is offered while the chart has room for all of it: else the line below shows those that are there (`ids`). */
export const indRoom = (text: string, ids: readonly string[]): string =>
  text.replace(/^Next: \/lab-ind (?!(?:list|layouts|load|save|forget|remove|undo|clear|what|export)\b)(.+)$/m, (all, add: string) => {
    const got = changeList(ids, { add: /^plot\b/i.test(add) ? [add] : add.split(/,\s*/) })
    return got.notes.length > 0 || got.added.length === 0 ? 'Next: /lab-ind list' : all
  })

/** The desk now, for a reply that names no step: the chart's coin as commands take it. */
export type NextAt = { coin: string | null; interval: string; isPractice: boolean }

/** A refusal's words for a coin that is not there, and the coin in them. */
const NO_COIN = /\b[Nn]o (?:Hyperliquid )?perp(?: or market)? named ([^\s.;,]+)/

/** The listed coin a refused name is near to ("etherum" is ETH, "slo" is SOL), as commands take it; null when none is, when the word is no name or a coin that is there, or nothing was refused. */
export function nearCoin(text: string, m: Market | null): { said: string; near: string } | null {
  const said = NO_COIN.exec(text)?.[1]?.replace(/^hyperliquid:/i, '')
  if (!m || said === undefined || findMarket(m, said) !== null) return null
  const listed = Object.keys(m.coins)
  const isTraded = (c: string | null) => c !== null && m.coins[c]?.isGone !== true
  const names = [...COIN_WORDS, ...listed.filter(c => !isMarket(c)), ...Object.keys(ALIASES), ...listed.filter(isMarket).map(cmdOf)].filter(c => isTraded(findMarket(m, c)))
  const near = nearName(said, names)
  return near === null ? null : { said, near: cmdOf(findMarket(m, near) as string) }
}

/** The typed line with the near name in the place of the refused one; null for a chart or fee line whose other words say nothing either ("slo please"). */
export function nearLine(command: string, args: string, near: { said: string; near: string }): string | null {
  const line = args.replace(new RegExp(near.said.replace(/\W/g, '\\$&'), 'i'), near.near).replace(/\s+/g, ' ').trim()
  const own = command === 'lab-chart' ? /^(?:on|at|compare)$/i : command === 'lab-fee' ? /^(?:on|at|taker|reset|off|default|[\d.,]+%?)$/i : null
  const isRead = own === null || line.split(' ').every(w => w === near.near || (command === 'lab-chart' && intervalOf(w) !== null) || namesBroker(w) || own.test(w))
  return isRead ? `/${command} ${line}` : null
}

/** A refused line with the one thing changed that it was refused for; null when that is not plain. */
export function repaired(args: string, text: string): string | null {
  const swap = (from: RegExp, to: string) => (from.test(args) ? args.replace(from, to).replace(/\s+/g, ' ').trim() : null)
  if (/without "deep" the desk reads/.test(text)) return swap(/\s*\b(?:deep|years)\b/i, '')
  const odd = /there are no (\S+) candles here/.exec(text) ? oddTime(args) : null
  if (odd) return swap(new RegExp(String.raw`\b${/^\d+/.exec(odd.said)?.[0]}\s?${odd.said.replace(/^\d+\s?/, '')}\b`), odd.near)
  // All that this reader would refuse, at once: the line printed runs. "2 atr(14)", "2 atr 14": the length goes with it.
  const atr = /\b(stop(?:\s+loss)?|take(?:\s+profit)?)\s+(?:at\s+)?[\d.]+\s*(?:x\s*)?atr\b(?:\s*\(\s*\d+\s*\)|\s+\d+(?![\w.%]))?/gi
  const out = args.replace(/\btrailing\s+/i, '').replace(atr, '$1 4%').replace(/\blong\s+(?:and|or)\s+short\b/i, 'long')
  return out === args ? null : out.replace(/,(?=\s+(?:stop|take|hold|exit|short|long|on|fee|deep)\b)/gi, '').replace(/\s+/g, ' ').trim()
}

/** Words that read as a question or an ask already, so Claude gets them as they are. */
const SENTENCE = /^(?:what|when|why|how|where|which|who|show|test|tell|is|are|does|do|did|can|go|find|scan|paint|draw|explain|give|compare|open|make|try|check|build|look)\b/i

/** The member's words as a question for Claude, who takes them in any form. */
export function askLine(command: string, args: string): string {
  const said = args.replace(/["\r\n]+/g, ' ').replace(/\s+/g, ' ').trim()
  const lead: Record<string, string> = { 'lab-alert': 'tell me when this happens: ', 'lab-test': 'test this: ', 'lab-after': 'what came after this: ', 'lab-scan': 'scan my watchlist for this: ', 'lab-ind': 'paint this on my chart: ', 'lab-swarm': 'try these rules in a swarm: ', 'lab-mark': 'draw this on my chart: ' }
  const mean = command === 'lab-ind' ? /^what\s+(.+)$/i.exec(said)?.[1] : undefined
  if (mean) return `ask Claude "what does ${mean} mean on my chart?"`
  return `ask Claude "${SENTENCE.test(said) ? '' : (lead[command] ?? '')}${said}"`
}

/** Replies that go on elsewhere: the prompt box is filled, or the words for Claude are there. */
const GOES_ON = /in the prompt box|^Ask Claude: |^Next: /m

/** How the readers of a rule, an indicator or a drawing begin when they could not read the words. */
const REFUSED = /^(?:Alert|Scan|Enter|Exit|Test|Condition|Formula|Swarm|Usage): |^(?:Compare two things|One interval|Up to \d parts|Say a condition|Give a price|No indicator called)|isn't (?:a word it knows|an indicator)|is out of place/m
/** Words of the commands' own that are no rule to hand on. */
const DONE = /^(?:list|clear|undo|help|save|remove\b.*|load\b.*|forget\b.*|layouts|export\b.*)$/i

/** The step a command's reply ends with when it named none: one that runs as printed here, and never what was just typed. */
export function stepFor(command: string, args: string, text: string, at: NextAt): string | null {
  if (GOES_ON.test(text)) return null
  const whole = args.trim().replace(/\s+/g, ' ')
  const typed = `/${command} ${whole}`.trim().toLowerCase()
  // The same line once more, or the words for Claude where the prompt box can't hold the line.
  const again = () => (/[:()"]/.test(whole) ? askLine(command, whole) : `/${command} ${whole}`.trim())
  // Not answered just now: the same line again. Refused: the line with the one thing changed, else the words for Claude.
  if (/\b(?:try|ask) (?:again|the rest) in a (?:minute|moment)|\bis not answering\b/i.test(text)) return again()
  const said = /^One (?:price per alert|alert at a time): (\/lab-alert .+?), then \//.exec(text)?.[1] ?? /\. (\/lab-scan .+) checks it on every coin\./.exec(text)?.[1]
  if (said) return said
  if (/^(?:Chart pane closed|No chart was open)/.test(text)) return `/lab-chart ${at.coin ?? 'BTC'} ${at.interval}`
  if (command === 'lab-trades' && /^Your trades on the chart: /.test(text)) return '/lab-rules'
  if (command === 'lab-chart' && NO_COIN.test(text)) return `/lab-chart ${at.coin === 'BTC' ? 'ETH' : 'BTC'} ${at.interval}`
  if (whole !== '' && !DONE.test(whole)) {
    const line = repaired(whole, text)
    if (line !== null) return `/${command} ${line}`
    // "clear btc", "remove the last one", said in a way it does not know: the list shows what is there.
    if (/^(?:clear|remove|delete|take off|undo|off)\b/i.test(whole) && /^lab-(?:alert|mark|ind|watch)$/.test(command)) return `/${command} list`
    if (REFUSED.test(text) && /^lab-(?:test|after|scan|ind|swarm|mark|alert)$/.test(command)) return askLine(command, whole)
  }
  const coin = at.coin ?? 'BTC'
  const chart = `/lab-chart ${coin} ${at.interval}`
  const look = '/lab-after rsi < 30'
  const test = '/lab-test rsi < 30 hold 10'
  const steps: Record<string, string[]> = {
    lab: ['/lab help'],
    'lab-chart': at.coin === null ? [chart, '/lab help'] : at.isPractice ? ['/lab-chart next', '/lab-chart practice off'] : ['/lab-ind trend', look],
    'lab-ind': ['/lab-ind list', look],
    // A line that saves holds the member's own numbers alone, so none stands here: those that show what is there do.
    'lab-mark': ['/lab-mark list', '/lab-alert list'],
    'lab-watch': ['/lab-watch list', '/lab-scan now'],
    'lab-alert': [...(/\bNo alert is set\b|\bnot set\b/.test(text) ? [] : ['/lab-alert list']), '/lab-scan now'],
    'lab-scan': ['/lab-scan now', '/lab-watch list'],
    'lab-tv': ['/lab-tv', '/lab-alert list'],
    'lab-after': [look, test],
    'lab-like': ['/lab-like', look],
    'lab-test': [test, look],
    'lab-swarm': [test],
    'lab-workshop': ['/lab-workshop check', '/lab-workshop list'],
    'lab-fee': ['/lab-fee', test],
    'lab-trades': ['/lab-trades', '/lab-rules'],
    'lab-rules': ['/lab-rules', `/lab-second-look long ${coin} here`],
    'lab-second-look': [`/lab-second-look long ${coin} here`, '/lab-rules'],
  }
  return (steps[command] ?? ['/lab help']).find(s => s.toLowerCase() !== typed && !(s.endsWith(' list') && s === `/${command} list` && typed === `/${command}`)) ?? '/lab help'
}

/** The coin, its broker and the timeframe named somewhere in a line ("show ETH 4h with RSI" is "ETH 4h"), as /lab-chart takes them; null when no coin is. */
export function chartIn(text: string, m: Market | null): string | null {
  const broker = /\b(kraken|coinbase|binance|bybit|hyperliquid)\b(?!:)/i.exec(text)?.[1]
  const words = chartWords((broker ? moneyBeside(text.replace(new RegExp(`\\b${broker}\\b`, 'gi'), ' ')) : text).replace(/["'?!,;]+/g, ' '))
  // At a broker a pair keeps its money: "btc/eur kraken".
  const pair = (w: string): string | null => { const p = pairOf(w); return broker && p.quote !== null && findMarket(m, p.base) !== null ? `${p.base.toUpperCase()}/${p.quote}` : null }
  const at = words.findIndex(w => !intervalOf(w) && !/^[a-z]{1,2}$/.test(w) && !everydayWord(w) && !/^(?:show|open|with|the|chart|near|link|move|me|not|now|please|how|see|look|want|and|on|for|rsi|ema|sma|macd|vwap)$/i.test(w) && (findMarket(m, w) ?? pair(w)) !== null)
  if (at < 0) return null
  const tf = words.find(w => intervalOf(w) !== null)
  return `${pair(words[at] as string) ?? cmdOf(findMarket(m, words[at] as string) as string)}${broker ? ` ${broker.toLowerCase()}` : ''}${tf ? ` ${intervalOf(tf)}` : ''}`
}

const MENU = ['help', 'help all', 'tour', 'tour next', 'tour off', 'new', 'guide']
/** Words said to /lab that belong to another command. */
const ELSEWHERE: Readonly<Record<string, string>> = { close: '/lab-chart close', exit: '/lab-chart close', quit: '/lab-chart close', reset: '/lab-chart reset', practice: '/lab-chart practice', replay: '/lab-chart practice', live: '/lab-chart practice off', save: '/lab-chart save', undo: '/lab-chart undo', off: '/lab-chart close', stop: '/lab-chart close' }

/**
 * The line for a word after /lab that it does not know: the word it is near to ("tuor": /lab tour), the command it belongs
 * to ("close", "alert btc 100000"), a chart ("ethereum 4h"), else the short help. Null when /lab knows it.
 */
export function menuStep(sub: string, typed: string, isTour: boolean, chartOf: (words: string) => Promise<string | null>): Promise<string> | null {
  if (sub === '' || MENU.includes(sub) || /^(?:tour|guide) (?:off|stop|end|skip|next)$|^(?:open|start|on|show)$/.test(sub)) return null
  const [first = '', ...rest] = sub.split(' ')
  const own = ELSEWHERE[first]
  const name = `lab-${first}`
  // "kraken", "btc kraken 4h": a chart there.
  const broker = sub.split(' ').find(w => /^(?:kraken|coinbase|binance|bybit|hyperliquid)$/.test(w))
  const line = async () => {
    if (broker !== undefined) return `/lab-chart ${(await chartOf(typed)) ?? broker}`
    if (isTour && /^(?:skip|next)$/.test(first)) return '/lab tour next'
    if (own && rest.length < 2) return own
    if (COMMANDS.some(c => c.name === name)) return `/${name}${rest.length > 0 ? ` ${typed.split(/\s+/).slice(1).join(' ')}` : ''}`
    const near = rest.length === 0 ? nearOf(first, ['help', 'tour', 'new', 'guide']) : null
    if (near) return `/lab ${near}`
    const chart = await chartOf(typed)
    return chart ? `/lab-chart ${chart}` : rest.length > 1 && !/^(?:help|commands?)\b/.test(sub) ? askLine('lab', typed) : '/lab help'
  }
  return line()
}

const BROKER_NAMES = ['Hyperliquid', 'Kraken', 'Coinbase', 'Binance', 'Bybit']
/** Exchanges and brokers a member may name that the desk has no charts from. */
const OTHERS = /^(?:okx|okex|bitget|kucoin|gate(?:\.?io)?|mexc|bitstamp|gemini|bitfinex|htx|huobi|bitmex|deribit|dydx|robinhood|ibkr|etoro)$/i

/** A broker's name typed wrong ("krakn"), or one the desk has not ("okx"): what to say, and the line that works. */
export function brokerSaid(words: readonly string[]): { why: string; line: string } | null {
  const has = `The desk has charts from ${BROKER_NAMES.slice(0, -1).join(', ')} and ${BROKER_NAMES.at(-1)}`
  for (const w of words) {
    const near = OTHERS.test(w) ? null : nearOf(w, BROKER_NAMES)
    if (near !== null ? near.toLowerCase() === w.toLowerCase() : !OTHERS.test(w)) continue
    const line = words.map(x => (x === w ? (near ?? '') : x)).join(' ').replace(/\s+/g, ' ').trim().toLowerCase()
    return { why: `${has}, not from ${w}.`, line: line === '' ? 'BTC 1h' : line }
  }
  return null
}
