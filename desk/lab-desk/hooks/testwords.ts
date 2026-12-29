// lab-desk: the words of a typed test ("rsi < 30 exit rsi > 50 hold 20 short fee 0.02 on 4h"), and the timeframes in them. Pure.

import { INTERVALS } from './data'
import { bareWord, marketWord, marketWords } from './markets'
import { timeWords } from './typed'

/** "/lab-test rsi < 30 exit rsi > 50 hold 20 short fee 0.02 on 4h" as the test tool's input; null when empty. */
export function parseTestWords(args: string): { enter: string; exit?: string; hold?: number; side?: string; fee?: number; stop?: number; take?: number; interval?: string; coins?: string[] } | null {
  // "etc." with its dot is et cetera in the across list ("across btc, eth, sol, etc."), as /lab-watch takes it; ETC typed
  // without one, or anywhere before the last "across" ("on etc. 4h"), is the coin. It goes first, before the closing
  // marks would leave "etc" behind.
  const acrossAt = [...args.matchAll(/(?:^|\s)across(?=\s)/gi)].at(-1)?.index ?? -1
  const said = acrossAt < 0 ? args : args.slice(0, acrossAt) + args.slice(acrossAt).replace(/(?:\s*,\s*|\s+)etc\.(?=[\s,.!?]|$)/gi, '')
  // A closing mark ("... across btc eth on 4h!", "... on 4h.") is no part of the words: the interval stays the interval.
  let text = ` ${timeWords(said).trim().replace(/[\s.!?]+$/, '')} `
  const out: { enter: string; exit?: string; hold?: number; side?: string; fee?: number; stop?: number; take?: number; interval?: string; coins?: string[] } = { enter: '' }
  const iv = /\s(on\s+)?(1m|5m|15m|1h|4h|1d|1w)\s*$/i.exec(text)
  // "exit volume > 5m" is five million, not an interval, as in a scan.
  const isNumber = iv !== null && iv[1] === undefined && /(?:[<>]=?|(?<![\w.])(?:above|over|below|under))\s*$/i.test(text.slice(0, iv.index))
  if (iv && !isNumber) {
    out.interval = (iv[2] ?? '').toLowerCase()
    text = text.slice(0, iv.index) + ' '
  }
  // "4h rsi < 30": the timeframe said first, as after a coin's name.
  const lead = out.interval === undefined ? /^\s*(?:on\s+)?(1m|5m|15m|1h|4h|1d|1w)\s+(?=[a-z(])/i.exec(text) : null
  if (lead) {
    out.interval = (lead[1] ?? '').toLowerCase()
    text = ` ${text.slice(lead[0].length)}`
  }
  const side = /\s(long|short)\s/i.exec(text)
  if (side) {
    out.side = (side[1] ?? '').toLowerCase()
    text = text.slice(0, side.index) + ' ' + text.slice(side.index + side[0].length)
  }
  const fee = /\sfee\s+([\d.]+)%?\s/i.exec(text)
  if (fee) {
    // To 4 decimals, as every reply and the ledger say it back, so the fee paid is the fee said.
    out.fee = Number(Number(fee[1]).toFixed(4))
    text = text.slice(0, fee.index) + ' ' + text.slice(fee.index + fee[0].length)
  }
  // "stop 4%", "stop loss 4%", "sl 4" and "take profit 10%", "tp 10": a stop and a take profit, in % of the entry price.
  for (const [k, re] of [
    ['stop', /\s(?:stop(?:[\s-]*loss)?|sl)\s+(?:at\s+)?([\d.]+)\s*%?(?=\s)/i],
    ['take', /\s(?:take(?:[\s-]*profit)?|tp)\s+(?:at\s+)?([\d.]+)\s*%?(?=\s)/i],
  ] as const) {
    const m = re.exec(text)
    if (!m) continue
    out[k] = Number(Number(m[1]).toFixed(4))
    text = text.slice(0, m.index) + ' ' + text.slice(m.index + m[0].length)
  }
  const hold = /\s(?:hold|after)\s+(\d+)(?:\s+(?:candles?|bars?))?\s/i.exec(text)
  if (hold) {
    out.hold = Number(hold[1])
    text = text.slice(0, hold.index) + ' ' + text.slice(hold.index + hold[0].length)
  }
  // "across BTC ETH SOL" at the end (after side, fee and hold are taken out): the same test on each coin. A market's
  // name of several words stays whole ("across gold s&p 500", "across eur/usd us tech 100"); a closing full stop is no name,
  // "$NVDA" is NVDA and "and" joins names ("across BTC, ETH, and SOL").
  const across = /\sacross\s+([$A-Za-z0-9][$A-Za-z0-9&/:.,\s-]*?)[\s.,!?]*$/i.exec(text)
  if (across) {
    out.coins = acrossNames(across[1] ?? '')
    text = text.slice(0, across.index) + ' '
  }
  const ex = /\sexit(?:\s+(?:when|if))?\s/i.exec(text)
  const enter = (ex ? text.slice(0, ex.index) : text).replace(/^\s*(?:enter(?:\s+(?:when|if))?|when|if)\s+/i, '').trim()
  if (ex) out.exit = text.slice(ex.index + ex[0].length).trim()
  if (enter === '') return null
  out.enter = enter
  return out
}

/** "rsi < 30 hold 5 on btc, eth kraken": a list of coins behind "on" is the test across them. */
export const onList = (text: string): string => {
  const name = String.raw`(?!\d{1,2}[mhdw]\b)\$?[A-Za-z][A-Za-z0-9&/:.-]*(?:\s+(?:on\s+)?(?:kraken|coinbase|binance|bybit|hyperliquid))?`
  return text.replace(new RegExp(String.raw`\son\s+(${name}(?:\s*,\s*(?:and\s+)?${name})+(?:\s+and\s+${name})?(?:\s+(?:on\s+)?\d{1,2}[mhdw])?[\s.!?]*)$`, 'i'), ' across $1')
}

/**
 * The names in "across", one each: commas and "and" join them, "$NVDA" is NVDA ("$now" is NOW, in capitals: the stock,
 * not the word), a market of several words stays whole.
 */
export function acrossNames(text: string): string[] {
  return marketWords(text.replace(/,/g, ' '))
    .map(w => w.replace(/^[$]([A-Za-z].*)$/, (_, t: string) => t.toUpperCase()))
    .filter(w => w !== '' && !/^(?:and|&)$/i.test(w))
}

/** "daily", "1 day", "4 hours", "15 min" as the chart's intervals (1d, 4h, 15m); the rest as typed. */
export function chartWords(text: string): string[] {
  const named: Record<string, string> = { hourly: '1h', hour: '1h', daily: '1d', day: '1d', weekly: '1w', week: '1w' }
  const unit: Record<string, string> = { min: 'm', mins: 'm', minute: 'm', minutes: 'm', hr: 'h', hrs: 'h', hour: 'h', hours: 'h', day: 'd', days: 'd', wk: 'w', week: 'w', weeks: 'w' }
  // A market's name of several words stays one word ("s&p 500 4h" -> "s&p 500", "4h").
  const words = marketWords(text.replace(/\b(\d+)\s*(minutes?|mins?|hours?|hrs?|days?|weeks?|wk|[mhdw])\b/gi, (_, n: string, u: string) => `${n}${unit[u.toLowerCase()] ?? u}`))
    // "btc 15", "eth 240", "btc 60m": minutes after the coin, as TradingView writes them.
    .map((w, i) => named[w.toLowerCase()] ?? (i > 0 ? MINUTES[w.replace(/(\d)m$/, '$1')] : undefined) ?? w)
  // "doge coin", "apple stock": the name. COIN is the Coinbase stock: in capitals or with a $ always, in small letters where no other coin stands ("4h coin").
  const isWord = (w: string) => /^(?:coin|stock|token|chart|please)$/i.test(w)
  const isOther = words.some(w => !isWord(w) && !/^\d{1,2}[mhdw]$/i.test(w))
  return words.filter((w, i) => i === 0 || !isWord(w) || (marketWord(w) && (!isOther || w === bareWord(w).toUpperCase())))
}

const MINUTES: Readonly<Record<string, string>> = { 1: '1m', 5: '5m', 15: '15m', 60: '1h', 240: '4h', 1440: '1d' }

/** "hold 12 hours" as the candles it is on this timeframe ("hold 3" on 4h); one that is no whole number of candles stays as typed. */
export function holdWords(text: string, chartTf: string): string {
  const tf = /\bon\s+(1m|5m|15m|1h|4h|1d|1w)\b|^\s*(?:\S+\s+)?(1m|5m|15m|1h|4h|1d|1w)\s/i.exec(timeWords(text))
  const step = INTERVALS[(tf?.[1] ?? tf?.[2] ?? chartTf).toLowerCase()] ?? 0
  return text.replace(/\b(hold|after)(?:\s+for)?\s+(\d+)\s*(minutes?|mins?|m|hours?|hrs?|h|days?|d|weeks?|w)\b/gi, (all, verb: string, n: string, unit: string) => {
    const candles = (Number(n) * (INTERVALS[`1${(unit[0] ?? '').toLowerCase()}`] ?? 0)) / step
    return Number.isInteger(candles) && candles > 0 ? `${verb} ${candles}` : all
  })
}

/** Whether a rule that opened no trade needs a looser entry rather than more candles: none in 1,000 or more, or an RSI asked under 0 or over 100. */
export const neverMet = (words: string, candles: number): boolean => candles >= 1000 || /\brsi(?: \d+)? *(?:<=? *0(?:\.0*)?(?![\d.])|< *-|>=? *(?:100|1\d\d)\b)/.test(words)
