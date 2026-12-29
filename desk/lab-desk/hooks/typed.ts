// lab-desk: what a member's typed words ask for, before a command reads its coins and numbers. Pure.

/** One letter wrong, missing, too many, or two swapped: "eht" is near "eth". */
function isNear(a: string, b: string): boolean {
  if (a === b || Math.abs(a.length - b.length) > 1) return false
  let i = 0
  while (i < a.length && a[i] === b[i]) i++
  const [x, y] = [a.slice(i), b.slice(i)]
  return x.slice(1) === y.slice(1) || x.slice(1) === y || x === y.slice(1) || (x.length > 1 && x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2))
}

/** Words a member says to a command, about a fee or a list, or about time: never a coin typed wrong. */
const NO_NAME = /^(?:undo|redo|clear|show|open|edit|close|save|load|lists?|help|reset|remove|delete|change|start|stop|next|back|first|last|this|that|all|none|more|less|new|old|tour|chart|price|coins?|markets?|fees?|rules?|alerts?|hours?|days?|weeks?|months?|years?|today|yesterday|tomorrow|night|morning|sets?|make|use|put|move|keep|want|take|off|out|end|top|too|also|and|the|for|with|not|only|post|both|sides?|round|trips?|maker|taker|spot|perps?)$/i
const TAKEN = ['remove', 'delete', 'clear', 'reset']
/** The coin of `names` a mistyped word is nearest to; null for a word that is none typed wrong ("rmove sol" is no MOVE). */
export const nearName = (typed: string, names: readonly string[]): string | null => (NO_NAME.test(typed) || /^[^a-z\d$]/i.test(typed) || nearOf(typed, TAKEN) ? null : nearOf(typed, names))

/** The one of `names` a mistyped word is nearest to: swapped letters first, then the order of the names (the large coins stand first). Two-letter words are near too much. */
export function nearOf(typed: string, names: readonly string[]): string | null {
  const w = typed.toLowerCase()
  if (w.length < 3) return null
  const near = names.filter(n => n.length > 2 && isNear(w, n.toLowerCase()))
  const letters = (s: string) => [...s.toLowerCase()].sort().join('')
  return near.find(n => letters(n) === letters(w)) ?? near[0] ?? null
}

/** A round price `pct` % away from the one now, for an example a member can type: 48,469 and 3 is 49900. */
export const roundAt = (price: number, pct: number): string => {
  return numberText(Number((price * (1 + pct / 100)).toPrecision(3)))
}

/** A number as a member types it, never as 2e-7. */
export const numberText = (n: number): string => (n >= 1 ? String(n) : n.toFixed(12).replace(/\.?0+$/, ''))

/** The prices the desk's own examples are written with, and how far each stands from the price now. */
const EXAMPLE_PRICES: Readonly<Record<string, number>> = { 65000: 3, 58000: -4, 60000: -2, 47120: 0, 45235: -3, 49005: 6 }

/**
 * The desk's own examples at prices of now, so each works as printed: a drawing ("/lab-mark 65000 resistance", "plan 47120
 * stop 45235 take 49005") at the price of the coin on the chart (`here`), an alert ("/lab-alert BTC above 65000", "SOL 200")
 * a little over the price of its coin. A price the member typed (`typed`) stays, and so does one with nothing to go by.
 */
export function examplesAt(text: string, typed: string, here: number | undefined, of: (coin: string) => number | undefined): string {
  const isTyped = /\b(?:65000|58000|60000|47120|45235|49005|200)\b/.test(typed)
  const at = (n: string, price: number | undefined, pct: number | undefined) => (price === undefined || !(price > 0) || pct === undefined || isTyped ? n : roundAt(price, pct))
  return text
    .replace(/^.*\/lab-mark .*$/gm, line => line.replace(/\b\d{5}\b/g, n => at(n, here, EXAMPLE_PRICES[n])))
    .replace(/^.*\/lab-alert .*$/gm, line => line.replace(/\b(BTC|SOL)( hyperliquid)? (above )?(65000|200)\b/g, (_, coin: string, home: string | undefined, side: string | undefined, n: string) => `${coin}${home ?? ''} ${side ?? ''}${at(n, of(coin), 3)}`))
}

/** "2 percent", "2 pct" and "-2 %" as "2%": which way it goes is said by the words around it. */
export const percentWords = (text: string): string => text.replace(/[-+]?(\d+(?:\.\d+)?)\s*(?:%|(?:percent|per cent|pct)\b)/gi, '$1%')

/** The price `pct` % away from another, in full digits. */
export const percentFrom = (price: number, pct: number): number => Number((price * (1 + pct / 100)).toPrecision(6))

const TF_WORDS: Readonly<Record<string, string>> = { hourly: '1h', daily: '1d', weekly: '1w' }

/** Timeframes in words, inside a rule: "daily", "on the 4 hour chart" and "on 15 min" as "on 1d", "on 4h" and "on 15m". A count to hold or to look ahead stays. */
export function timeWords(text: string): string {
  return text
    .replace(/(\b(?:hold|for|after|ahead|last|next)\s+)?(?:\bon\s+)?(?:\bthe\s+)?\b(\d+)[\s-]*(minutes?|mins?|hours?|hrs?|days?|weeks?|wks?)\b(?:\s+(?:chart|candles?|timeframe)\b)?/gi, (all, held: string | undefined, n: string, unit: string) => {
      const tf = `${n}${(unit[0] ?? '').toLowerCase()}`
      return held !== undefined || !/^(?:1m|5m|15m|1h|4h|1d|1w)$/.test(tf) ? all : `on ${tf}`
    })
    .replace(/(?:\bon\s+)?(?:\bthe\s+)?\b(hourly|daily|weekly)\b(?:\s+(?:chart|candles?|timeframe)\b)?/gi, (_, w: string) => `on ${TF_WORDS[w.toLowerCase()]}`)
}

/** "when rsi < 30", "if rsi < 30": the word joins, the rule is what stands behind it. */
export const bareRule = (rule: string): string => rule.replace(/^\s*(?:when|if)\s+/i, '')
/** A rule with its timeframe last, as every reply says it: "4h rsi < 30" and "when rsi < 30 on 4h" are "rsi < 30 on 4h". */
export const timeLast = (rule: string): string => bareRule(timeWords(rule).trim()).replace(/^(?:on\s+)?(1m|5m|15m|1h|4h|1d|1w)\s+(?=[a-z(])(.*)$/is, (all, tf: string, rest: string) => (/\s(?:1m|5m|15m|1h|4h|1d|1w)\s*$/i.test(rest) ? all : `${rest} on ${tf.toLowerCase()}`))

/** A timeframe no chart here has ("30m", "2h"), said on its own in a rule; a number after a comparison ("volume > 30m") is a number. */
export function oddTime(text: string): { said: string; near: string } | null {
  for (const m of text.matchAll(/(^|\S+\s+)(?<![\w.])(\d+)\s?(m|h|d|w|minutes?|mins?|hours?|hrs?|days?|weeks?)(?![\w.])/gi)) {
    if (/(?:[<>]=?|above|below|over|under|hold|for|after|ahead)\s+$/i.test(m[1] ?? '')) continue
    const u = (m[3]?.[0] ?? '').toLowerCase()
    const mins = Number(m[2]) * (u === 'm' ? 1 : u === 'h' ? 60 : u === 'd' ? 1440 : 10_080)
    const near = ([[10_080, '1w'], [1440, '1d'], [240, '4h'], [60, '1h'], [15, '15m'], [5, '5m'], [1, '1m']] as const).find(([k]) => k <= mins)
    if (near && near[0] !== mins) return { said: `${m[2]}${m[3]}`, near: near[1] }
  }
  return null
}
