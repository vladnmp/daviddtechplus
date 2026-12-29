// lab-desk: the coin a second look is about, read from the idea in the member's own words. Pure.

import type { Market } from '../types'
import { resolveCoin } from './data'
import { bareWord, everydayWord, findMarket, isMarket, marketWord, marketWords } from './markets'
import { COIN_WORDS, coinNamed } from './venues'

/** Tickers that are words of an idea when typed small: "too much hype", "near support". */
const PLAIN = /^(?:hype|link|dot|uni|near|go|going|me|not|now|still|all|in|im|my|super|very|one|people|move|moves|gas|w|be|coin)$/

/** The side an idea takes: the one said of now. "shorted" and "longed" are a past trade, taken only where nothing else is said; null for none or both. */
export function sideInIdea(idea: string): 'long' | 'short' | null {
  const said = (re: RegExp) => [...new Set([...idea.matchAll(re)].map(x => (x[1] as string).toLowerCase() as 'long' | 'short'))]
  const now = said(/\b(long|short)(?:ing)?\b(?![- ]?term)/gi)
  const sides = now.length > 0 ? now : said(/\b(long|short)ed\b/gi)
  return sides.length === 1 ? (sides[0] as 'long' | 'short') : null
}

/** Markets are missing from this read because the markets read could not be had (not because none is listed). */
export const marketsDown = (m: Market | null): boolean => m !== null && m.xyzAt === undefined

/**
 * The coin an idea names: the word right after long/short ("short sol here"), one with a $ ("$hype") or one in
 * capitals ("SOL"); never an everyday word in a sentence ("too much hype", "not sure"). And a word in the long/short
 * slot that is no coin at all, to say so.
 */
export function coinInIdea(names: Market | null, idea: string): { said: string | null; unknown: string | null; maybe?: string | null } {
  const find = (w: string) => resolveCoin(names, w) ?? resolveCoin(names, `k${w}`)
  // The long/short slot and a $word may name a market too ("long gold", "$nvda"); capitals in a sentence stay coins only.
  // "coin" or "be" in lower case ("long coin here", "long be here") is the word there: a crypto coin only, as in 1.4.7.
  // The other everyday words have no such reading after long or short: "long arm here", "short net" are the stocks.
  const slotWord = (w: string) => everydayWord(w) && /^(?:coin|be)$/i.test(bareWord(w))
  const findAny = (w: string) => find(w) ?? findMarket(names, w)
  const findSlot = (w: string) => (slotWord(w) ? find(w) : findAny(w))
  const isMarketWord = (w: string) => marketWord(w) && !slotWord(w)
  const STOP = /^(here|it|now|the|this|that|again|at|on|in|from|a|an|some|more|and|or|if|is|too|then|when|after|before|into|position|trade|term|bias|side|only|here's)$/i
  // The first long/short, on any line, whose next word is no everyday word ("Was long here.\nNow short S&P 500").
  const after = [...idea.matchAll(/\b(?:long|short)\s+(?:on\s+)?(?=(.+))/gi)]
    .map(x => x[1] as string)
    // "long the S&P 500", "short the gold here": the article is skipped when a coin or market comes after it ("short the
    // dip, then long sol" stays SOL).
    .map(a => {
      const rest = /^(?:the|a|an)\s+(?=(.+))/i.exec(a)?.[1]
      const w = rest === undefined ? '' : (marketWords(rest)[0] ?? '').replace(/[^A-Za-z0-9]+$/, '')
      return rest !== undefined && w !== '' && (findSlot(w) !== null || isMarketWord(w)) ? rest : a
    })
    .find(a => {
      const w = /^[A-Za-z][A-Za-z0-9]{0,9}\b/.exec(a)?.[0]
      return w !== undefined && !STOP.test(w)
    })
  // A market of two or three words right after it ("long S&P 500", "short brent oil") is read whole, without the comma after it.
  const whole = after ? marketWords(after)[0]?.replace(/[^A-Za-z0-9]+$/, '') : undefined
  // One word with & or / is read whole too when it is a market ("short S&P500", "long USD/JPY"); "long BTC/USDT" stays BTC.
  const isSym = whole !== undefined && /[&/]/.test(whole) && (findMarket(names, whole) !== null || marketWord(whole))
  const multi = whole !== undefined && (/\s/.test(whole) || isSym) ? whole : null
  const slot = multi || after === undefined ? undefined : /^[A-Za-z][A-Za-z0-9]{0,9}\b/.exec(after)?.[0]
  const inSlot = slot && !STOP.test(slot) ? slot : null
  const dollar = [...idea.matchAll(/\$([A-Za-z][A-Za-z0-9]{0,9})\b/g)].map(x => x[1] as string)
  // The word before or after a side in other words ("sol long 60", "shorting gold", "longed eth"), and a name nothing else has ("solana looks weak").
  const plain = (w: string | undefined) => (w === undefined || STOP.test(w) || PLAIN.test(w) || everydayWord(w) ? null : findAny(w))
  const lines = marketWords(idea.replace(/[,.;:!?]+(?=\s|$)/g, ' '))
  const beside = lines.map((w, k) => (/^(?:long|short)$/i.test(lines[k + 1] ?? '') || /^(?:shorting|longing|shorted|longed|buying|selling)$/i.test(lines[k - 1] ?? '') ? plain(w) : null))
  const large = lines.map(w => (coinNamed(w) !== null || (COIN_WORDS.includes(w.toUpperCase()) && !PLAIN.test(w)) || (marketWord(w) && !/^[a-z]{1,4}$/.test(w)) ? plain(w) : null))
  const caps = (idea.match(/\b[A-Z][A-Z0-9]{1,9}\b/g) ?? []).filter(w => !/^(UTC|ATH|ATL|RSI|EMA|SMA|MA|TP|SL|PNL|ETF|USD|USDT|FOMO|IMO|FUD|CPI|FED|OK|AM|PM|IF|NO)$/.test(w))
  // A market the markets read could not give just now is said as unknown, never swapped for another coin in the idea.
  if (marketsDown(names)) {
    if (multi && !findMarket(names, multi)) return { said: null, unknown: multi }
    if (inSlot && !find(inSlot) && isMarketWord(inSlot) && !findMarket(names, inSlot)) return { said: null, unknown: inSlot }
    // A $market ("$NVDA") waits too, unless a crypto coin comes first: in the slot, or as an earlier $word.
    const d = inSlot && find(inSlot) ? undefined : dollar.find(w => find(w) !== null || marketWord(w))
    if (d && !find(d) && !findMarket(names, d)) return { said: null, unknown: d }
  }
  const said = [multi ? findMarket(names, multi) : null, inSlot ? findSlot(inSlot) : null, ...dollar.map(findAny), ...beside, ...caps.map(find)].find(c => c !== null) ?? null
  if (said) return { said, unknown: null }
  if (multi) return { said, unknown: multi }
  // A listed market in capitals in a sentence ("NVDA long here") is not taken, but said, so Claude can ask which.
  const maybe = caps.map(w => findMarket(names, w)).find(c => c !== null && isMarket(c)) ?? null
  // A word in the long or short slot that is no coin is said, never another word taken for it.
  const other = inSlot || maybe ? null : (large.find(c => c !== null) ?? null)
  if (other) return { said: other, unknown: null }
  return { said, unknown: inSlot && (inSlot === inSlot.toUpperCase() || isMarketWord(inSlot)) ? inSlot : null, maybe }
}
