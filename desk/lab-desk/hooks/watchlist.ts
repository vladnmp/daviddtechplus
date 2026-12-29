// lab-desk: the watchlist's typed words and what they make of the list. Pure: register.tsx reads the market and saves.
import type { Market } from '../types'
import { silentWords } from './brokersay'
import { isRefusing } from './door'
import { DEFAULT_WATCH, MAX_WATCH } from './data'
import { MARKETS_AWAITED, awaitedNames, bareWord, cmdOf, findMarket, isMarket, kindOf, marketAwaited, marketKeyOf, marketWord, marketWords, nameOf, saidAround } from './markets'
import { nearName } from './typed'
import type { BrokerId } from './venues'
import { COIN_WORDS, brokerParts, coinNamed, homeCoin, isBrokerCoin, pairOf } from './venues'

export type WatchStep = { act: 'show' | 'hide' | 'list' | 'undo' | 'add' | 'remove' | 'set'; coins: string[] }
const ACTS: readonly (readonly [RegExp, WatchStep['act']])[] = [
  [/^(?:add|plus|include)$/i, 'add'],
  [/^(?:remove|rm|del|delete|drop|minus|without)$/i, 'remove'],
  [/^(?:set|only|just)$/i, 'set'],
]
/** Words around the coins that are none ("add doge to my watchlist"), as long as no coin or market is called so (COIN is the Coinbase stock). */
const FILL = /^(?:to|from|the|my|please|watch|watchlist|coins?|also|too|and|&)$/i

/** "+doge -hype" (or "+ doge - hype") as "add doge remove hype"; every other line stays as it is ("btc - eth - sol"). */
export const watchSigns = (args: string): string => (/^\s*[-+]\s*[A-Za-z$]/.test(args) ? args.replace(/(^|[\s,])([-+])\s*(?=[A-Za-z$])/g, (_, gap: string, sign: string) => `${gap}${sign === '+' ? 'add' : 'remove'} `) : args)

const SAYS_ACT = /\b(?:add|plus|include|remove|rm|del|delete|drop|minus|without|set|only|just|take|clear|hide)\b/i
/** Ways to say "remove": "take sol off", "sol off", "clear sol", "hide sol". Alone, or about the whole list, those words hide it. */
function watchTaken(args: string): string {
  const hasCoin = (x: string) => x.split(/[\s,]+/).some(w => /^(?:\$?[A-Z]{2,}|coin)$/.test(w) || (w !== '' && !FILL.test(w) && !/^(?:all|everything|lists?|it|now|for|this|that|them)$/i.test(w)))
  const hasAct = SAYS_ACT.test(args)
  // "to my list" says where, and with no word for it that a coin goes in beside the others; "off my list" that it goes.
  const said = args.replace(/\s+(off|out of|(?:in|on)(?:to)?|to|from)\s+(?:my\s+|the\s+)?(?:watch\s?)?list\b/gi, (_, w: string) => (/^o[fu]/i.test(w) ? ' off' : hasAct ? '' : /^from$/i.test(w) ? ' from list' : ' too')).replace(/\s+please[.!]*$/i, '').trim()
  const [, x = '', more = ''] = /^(?:please\s+)?take\s+(?:(?:off|out)\s+)?(.+?)(?:\s+(?:off|out))?((?:,|\s+and)?\s+(?:add|plus|include)\b.*)?$/i.exec(said) ?? /^(?:off|hide|clear)\s+(.+)$/i.exec(said) ?? (SAYS_ACT.test(said) ? null : /^(.+?)\s+(?:off|out)$/i.exec(said)) ?? []
  return hasCoin(x) && (!/^(?:please\s+)?take\b/i.test(said) || /\b(?:off|out)\b/i.test(said)) ? `remove ${x}${more}` : said
}

const isListed = (m: Market | null, w: string): boolean => findMarket(m, w) !== null || marketWord(w)
/** In capitals or with a $ a listed name is always the coin, whatever else the word means. */
const isNamed = (m: Market | null, w: string): boolean => (w.startsWith('$') || (/[A-Z]/.test(w) && !/[a-z]/.test(w))) && isListed(m, w)

/** The entries of a list a typed word means: "eth" is ETH and every ETH at another broker, "eth kraken" and "eth/eur" only their own. */
function entriesOf(m: Market | null, list: readonly string[], typed: string): string[] {
  const t = typed.trim()
  if (isBrokerCoin(t)) return list.filter(n => n === t)
  const word = bareWord(t)
  const low = word.toLowerCase()
  const { base, quote } = pairOf(word)
  const at = findMarket(m, word)
  const names = [low, base.toLowerCase(), coinNamed(word)?.toLowerCase()]
  return list.filter(n => {
    const b = brokerParts(n)
    if (b) return !/^hyperliquid:/i.test(t) && (quote === null || quote === b.quote) && [b.base, homeCoin(n)].some(x => names.includes(x.toLowerCase()))
    return n === at || n === marketKeyOf(word) || [n, nameOf(n), cmdOf(n), n.replace(/^k(?=[A-Z])/, '')].some(x => x.toLowerCase() === low) || names[2] === n.toLowerCase()
  })
}

/** The words of /lab-watch: "add doge", "remove hype", "+doge -hype", "list", "on", "off", "undo", or the coins of a new list. `own`: the member's list now. */
export function watchSteps(args: string, m: Market | null, own: readonly string[]): WatchStep[] {
  // "doge COIN" is DOGE and the stock, "doge coin" is DOGE.
  const said = watchTaken(watchSigns(args)).split(',').flatMap(marketWords).flatMap(w => (/\sCOIN$/.test(w) ? [w.slice(0, -5), 'COIN'] : [w])).filter(w => /[A-Za-z0-9&]/.test(w))
  const plainOf = (w: string) => w.replace(/[.:;!?]+$/, '')
  const actOf = (w: string | undefined) => (w === undefined || isNamed(m, w) ? undefined : ACTS.find(([re]) => re.test(plainOf(w)))?.[1])
  const isOwn = (w: string) => entriesOf(m, own, w).length > 0
  // "etc." with its dot is et cetera; ETC typed without one is the coin.
  const isFill = (w: string) => /^etc\.$/.test(w) || (FILL.test(plainOf(w)) && !isListed(m, w))
  const isOne = (word: string): WatchStep[] | null => {
    const act = /^(?:|on|show|open|back|show it)$/.test(word) ? 'show' : /^(?:off|hide|close|stop|clear|empty|reset|(?:remove|delete|clear) (?:all|everything|list))$/.test(word) ? 'hide' : /^(?:list|ls|show list|what|which)$/.test(word) ? 'list' : word === 'undo' ? 'undo' : null
    return act === null ? null : [{ act, coins: [] }]
  }
  const words = said.filter(w => !isFill(w))
  const isTaken = actOf(said[0]) === 'remove' && said.slice(1).some(isOwn)
  const alone = isTaken || words.some(w => isNamed(m, w)) ? null : isOne(words.map(plainOf).join(' ').toLowerCase())
  if (alone) return alone
  const steps: WatchStep[] = []
  said.forEach((w, i) => {
    const last = steps.at(-1)
    const act = actOf(w)
    // Behind "remove" a word that stands in the member's own list is that entry, also one that means something else here.
    const isEntry = last?.act === 'remove' && isOwn(w) && (act === undefined || last.coins.length === 0 || i === said.length - 1)
    if (act && !isEntry) steps.push({ act, coins: [] })
    else if (!isEntry && isFill(w)) return
    else if (last) last.coins.push(w)
    else steps.push({ act: 'set', coins: [w] })
  })
  // "doge too", "also doge": beside those that are there, never in their place.
  if (steps.length === 1 && steps[0]?.act === 'set' && actOf(said[0]) === undefined && said.some(w => /^(?:also|too)$/i.test(plainOf(w)) && isFill(w))) return [{ act: 'add', coins: steps[0].coins }]
  // "doge add", "sol remove": the word behind its coins.
  const [one, two] = steps
  if (steps.length === 2 && one?.act === 'set' && two?.coins.length === 0 && actOf(said[0]) === undefined) return [{ act: two.act, coins: one.coins }]
  return steps
}

export type WatchNow = {
  /** The member's list as it is saved now, shown or hidden; null: none yet. */ current: string[] | null
  isShown: boolean
  /** The list before the last change of this window, and how that change left it (`left`). */ was: { list: string[]; isShown: boolean; left: string } | null
  /** The broker of the chart on screen; null: Hyperliquid. */ here: BrokerId | null
  /** Whether a coin at another broker has a price of now, asked for just before. */ isPriced: (coin: string) => boolean
}
/** A list as one word: what a change left, to see whether another window changed it since. */
export const watchKey = (list: readonly string[] | null): string => (list ?? []).join()
/** A list to show or hide and what to say of it; or words alone, and nothing changes. */
export type WatchPlan = { say: string } | { names: string[]; isShown: boolean; /** The coin of the list whose chart opens now. */ opens: string; notes: string }

/** What the typed words make of the list. A word that is no coin changes nothing: it is named, with the coin it is near. */
export function watchPlan(args: string, steps: readonly WatchStep[], now: WatchNow, m: Market | null): WatchPlan {
  const { current, was, here } = now
  const act = steps[0]?.act ?? 'show'
  const mine = current ?? [...DEFAULT_WATCH]
  // A line to type names Hyperliquid with its coins while the chart is at a broker, where a coin alone is the one there.
  const typable = (list: readonly string[]) => list.map(c => (here === null || isBrokerCoin(c) || isMarket(c) ? cmdOf(c) : `${c} hyperliquid`)).join(here === null ? ' ' : ', ')
  const line = args.replace(/\bhyperliquid:([^\s,]+)/gi, '$1 hyperliquid').trim()
  const said = (list: readonly string[]) => list.map(nameOf).join(', ')
  const stays = `the watchlist stays as it was${current ? `: ${said(mine)}` : ''}`
  const isLive = (c: string) => m?.coins[c] !== undefined && !m.coins[c]?.isGone
  if (act === 'list') {
    const more = mine.length < MAX_WATCH ? ['DOGE', 'XRP', 'BTC', 'ETH', 'SOL', 'HYPE', 'LINK'].find(c => !mine.some(n => homeCoin(n) === c) && (m === null || isLive(c))) : undefined
    const last = mine.at(-1) as string
    return { say: `${now.isShown ? 'Your watchlist' : current ? 'Your watchlist, hidden now' : 'No watchlist of your own yet; the usual one'}: ${said(mine)}. ${more ? `"/lab-watch add ${more}" puts one more in, ` : ''}"/lab-watch remove ${typable([last])}" takes one out.\nNext: /${now.isShown ? 'lab-scan now' : 'lab-watch'}` }
  }
  const before = (list: readonly string[]) => ` Before: ${said(list)}; /lab-watch undo brings it back.`
  if (act === 'undo') {
    if (!was || (watchKey(was.list) === watchKey(current) && was.isShown === now.isShown)) return { say: `Nothing to undo: ${stays}.\nNext: /lab-watch` }
    if (was.left !== watchKey(current)) return { say: `The watchlist was changed in another window since, so nothing was undone; ${stays}. The one before the last change here was ${said(was.list)}; /lab-watch ${typable(was.list)} brings it back.\nNext: /lab-watch list` }
    return { names: [...was.list], isShown: was.isShown, opens: was.list.find(isLive) ?? 'BTC', notes: current && watchKey(was.list) !== watchKey(current) ? before(current) : '' }
  }
  const empty = steps.length > 1 ? steps.find(x => x.coins.length === 0) : undefined
  if (empty) return { say: `No coin stands with "${empty.act}", so ${stays}.\nNext: /lab-watch list` }
  // A market already saved keeps its exact name when typed again while the markets read is down ("gold" stays xyz:GOLD).
  const exact = (w: string): string => {
    if (isBrokerCoin(w.trim())) return w.trim()
    const c = findMarket(m, w) ?? bareWord(w).toUpperCase()
    return !isMarket(c) && !m?.coins[c] && current?.includes(marketKeyOf(c)) ? marketKeyOf(c) : c
  }
  // With the markets read down, a market is waiting, never "not on Hyperliquid"; a typed one is kept out, so it is
  // never saved under a wrong name, and said. A saved list is kept as it is.
  const waits = (c: string) => !m?.coins[c] && ((isMarket(c) && (m === null || m.xyzAt === undefined)) || marketAwaited(m, c))
  const typed = steps.flatMap(x => (x.act === 'remove' ? [] : x.coins))
  const isTyped = steps.some(x => x.coins.length > 0)
  // With no list of Hyperliquid's to look in, the large coins are known by name.
  const known = [...mine, ...(m ? Object.keys(m.coins).filter(isLive) : COIN_WORDS)]
  const odd = typed.map(w => [bareWord(w).toUpperCase(), exact(w)] as const).filter(([, c]) => !known.includes(c) && !m?.coins[c] && !waits(c) && !isMarket(c) && !isBrokerCoin(c)).map(([w]) => w)
  const nearest = (words: readonly string[], among: readonly string[]) => {
    const near = words.map(w => nearName(w, among))
    const better = line.replace(/[A-Za-z0-9]+/g, w => near[words.indexOf(w.toUpperCase())] ?? w)
    return near.every(n => n !== null) && better !== line ? ` ${better}` : null
  }
  if (odd.length > 0) {
    const among = [...COIN_WORDS.filter(c => isLive(findMarket(m, c) ?? '')), ...known]
    const rest = typed.filter(w => !odd.includes(bareWord(w).toUpperCase()) && !saidAround(w))
    // The same line with the near coins in place; else the coins of the line without the words around them; else nothing is asked for.
    const near = m && nearest(odd, among)
    const isFull = act === 'add' && mine.length + (near ? typed : rest).length > MAX_WATCH
    const next = !m ? ` ${line}` : isFull ? ' list' : (near ?? (rest.length > 0 && steps.length === 1 ? ` ${act === 'set' ? '' : `${act} `}${typable(rest.map(exact))}` : ''))
    const why = `${m ? `No coin called ${odd.join(', ')} here` : `Hyperliquid is not answering just now, so ${odd.join(', ')} could not be looked up`}; ${stays}.`
    // The coins of a new list that a word was wrong in: said as one, never offered in the place of a list that has others. What is not in it yet can go in beside them.
    const want = [...new Set(typed.flatMap(w => (odd.includes(bareWord(w).toUpperCase()) ? (nearName(bareWord(w), among) ?? []) : saidAround(w) ? [] : w)).map(exact))]
    if (m && act === 'set' && current?.some(c => !want.includes(c))) {
      const fresh = want.filter(c => !mine.includes(c))
      return { say: `${why}${want.length > 1 ? ` /lab-watch ${typable(want)} is a new list.` : ''}\nNext: /lab-watch ${fresh.length > 0 && mine.length + fresh.length <= MAX_WATCH ? `add ${typable(fresh)}` : 'list'}` }
    }
    return { say: `${why}\nNext: /lab-watch${next}` }
  }
  let next = [...mine]
  const absent: string[] = []
  for (const x of steps) {
    if (x.act === 'set' && x.coins.length > 0) next = x.coins.map(exact)
    else if (x.act === 'add') next = [...next, ...x.coins.map(exact)]
    else if (x.act === 'remove')
      for (const w of x.coins) {
        const all = entriesOf(m, mine, w)
        // Of two under one name it is the one at the chart's broker, as in every other command; else the member says which.
        const own = all.length > 1 ? all.filter(n => (brokerParts(n)?.id ?? null) === here) : all
        if (all.length > 1 && own.length !== 1) return { say: `${bareWord(w).toUpperCase()} stands in the watchlist as ${all.map(nameOf).join(' and as ')}, so say which one, like /lab-watch remove ${typable(all.slice(0, 1))}; ${stays}.\nNext: /lab-watch list` }
        if (own[0] !== undefined) next = next.filter(n => n !== own[0])
        else if (isNamed(m, w) || !FILL.test(w) || x.coins.length === 1) absent.push(w)
      }
  }
  if (absent.length > 0) {
    const names = absent.map(w => bareWord(w).toUpperCase())
    const own = mine.flatMap(n => [cmdOf(n), homeCoin(n), brokerParts(n)?.base ?? n])
    return { say: `Not in your watchlist: ${absent.map(w => nameOf(exact(w))).join(', ')}; ${stays}.\nNext: /lab-watch${nearest(names, own) ?? ' list'}` }
  }
  // Two words for one market ("gold, xau") are one entry. More than the band holds: the rest are named, not dropped quietly.
  const all = [...new Set(next)]
  const waiting = isTyped ? all.filter(c => !isMarket(c) && waits(c)) : []
  const kept = all.filter(c => !waiting.includes(c))
  if (waiting.length > 0 && (kept.length === 0 || watchKey(kept) === watchKey(mine)))
    return { say: `${MARKETS_AWAITED}, so ${awaitedNames(waiting)} can't be added; the watchlist stays as it was. Try again in a minute.\nNext: /lab-watch ${act !== 'add' && kept.length > 0 ? line : `${act === 'add' ? 'add ' : ''}${[...new Set(waiting.map(c => cmdOf(marketKeyOf(c))))].join(' ')}`}` }
  // Nothing makes room for an added coin by itself.
  const tooMany = kept.length - MAX_WATCH
  if (act !== 'set' && tooMany > 0) return { say: `The watchlist holds ${MAX_WATCH} at most, so ${stays}. ${tooMany < mine.length ? `/lab-watch remove ${typable(mine.slice(-tooMany))} makes room` : `/lab-watch ${typable(kept.slice(0, MAX_WATCH))} is a new list`}.\nNext: /lab-watch list` }
  const names = kept.slice(0, MAX_WATCH)
  const over = kept.slice(MAX_WATCH).map(nameOf)
  // One at another broker with no price just now: that broker does not answer, which says nothing about the coin.
  const silent = names.filter(c => isBrokerCoin(c) && !now.isPriced(c))
  const dead = names.filter(c => m?.coins[c]?.isGone)
  const unknown = m ? names.filter(c => !isBrokerCoin(c) && !m.coins[c] && !waits(c)) : []
  // A word that is said around coins too, typed small and listed: it went in as what it is.
  const small = typed.filter(w => FILL.test(w) && !isNamed(m, w)).map(exact).filter(c => names.includes(c))
  const notes = [
    small.map(c => ` ${nameOf(c)} is ${isMarket(c) ? kindOf(c) : 'a coin'} and is in the list too.`).join(''),
    waiting.length > 0 ? ` ${MARKETS_AWAITED}, so ${awaitedNames(waiting)} ${new Set(waiting.map(marketKeyOf)).size === 1 ? 'was' : 'were'} not added; try again in a minute.` : '',
    silentWords(silent, id => isRefusing(`${id}.data`)),
    dead.length > 0 ? ` No longer traded on Hyperliquid: ${said(dead)}.` : '',
    unknown.length > 0 ? ` Not on Hyperliquid perps: ${unknown.join(', ')}.` : '',
    over.length > 0 ? ` ${MAX_WATCH} at most, so ${over.join(', ')} ${over.length === 1 ? 'was' : 'were'} left out.` : '',
    act === 'set' && current?.some(c => !names.includes(c)) ? before(current) : '',
  ].join('')
  return { names, isShown: names.length > 0, opens: names.find(c => ![...silent, ...dead, ...unknown].includes(c)) ?? 'BTC', notes }
}
