// The brokers a chart, a test or an alert can read from besides Hyperliquid (1.5.9): Kraken, Coinbase, Binance, Bybit.
// A coin there is named with its broker in front, "kraken:BTC/USD", as an xyz market is; everything a person reads says
// "BTC/USD Kraken". Here: their names, fees and the words a person types. The reads are in hooks/brokers.ts.
// Pure, and it imports nothing: any file may use it.

export type BrokerId = 'kraken' | 'coinbase' | 'binance' | 'bybit'
export const HOME = 'Hyperliquid'

type Broker = {
  name: string
  /** A perp has funding and can be sold short; spot has neither. */
  isPerp: boolean
  /** The money sides looked for when none is typed, the most used first. */
  quotes: readonly string[]
  /** What a new account pays a side for an order filled at once, in % (each broker's own fee page, read 25 Dec 2026). */
  fee: number
  feeNote: string
  /** The most candles one read gives, and the most reads for one long history. */
  page: number
  pages: number
  hosts: string
}

export const BROKERS: Readonly<Record<BrokerId, Broker>> = {
  kraken: { name: 'Kraken', isPerp: false, quotes: ['USD', 'EUR', 'USDT', 'USDC', 'GBP'], fee: 0.8, feeNote: "Kraken Pro's starting fee", page: 720, pages: 1, hosts: 'api.kraken.com' },
  coinbase: { name: 'Coinbase', isPerp: false, quotes: ['USD', 'EUR', 'USDT', 'USDC', 'GBP'], fee: 0.9, feeNote: "Coinbase Advanced's starting fee in the US; the EU and UK start at 0.5%", page: 300, pages: 68, hosts: 'api.exchange.coinbase.com' },
  binance: { name: 'Binance', isPerp: true, quotes: ['USDT', 'USDC'], fee: 0.05, feeNote: "Binance's starting fee", page: 1500, pages: 8, hosts: 'fapi.binance.com' },
  bybit: { name: 'Bybit', isPerp: true, quotes: ['USDT'], fee: 0.055, feeNote: "Bybit's starting fee", page: 1000, pages: 8, hosts: 'api.bybit.com' },
}
export const BROKER_IDS = Object.keys(BROKERS) as BrokerId[]

const MONEY = 'USD|EUR|USDT|USDC|GBP|CAD|AUD|CHF|JPY|BTC|ETH'
const KEY = new RegExp(`^(kraken|coinbase|binance|bybit):([A-Z0-9.]{1,20})/(${MONEY})$`)

export type BrokerCoin = { id: BrokerId; base: string; quote: string }

/** A broker's coin taken apart ("kraken:BTC/USD"), or null for a Hyperliquid coin or market. */
export function brokerParts(coin: string | null | undefined): BrokerCoin | null {
  const m = typeof coin === 'string' ? KEY.exec(coin) : null
  return m ? { id: m[1] as BrokerId, base: m[2] as string, quote: m[3] as string } : null
}
export const isBrokerCoin = (coin: string | null | undefined): boolean => brokerParts(coin) !== null
export const brokerKey = (c: BrokerCoin): string => `${c.id}:${c.base}/${c.quote}`
/**
 * A coin at a broker written in full ("kraken:ETH/USD"), as the Lab itself writes it after asking there; else null. It is
 * that coin whether its price was read just now or not: taken for an unknown word, an alert on it lands on another coin.
 */
export const fullName = (word: string): string | null => {
  const b = brokerParts(word)
  return b === null ? null : brokerKey(b)
}

/** Where a coin's candles come from, as a person reads it. */
export const venueOf = (coin: string | null | undefined): string => {
  const b = brokerParts(coin)
  return b ? BROKERS[b.id].name : HOME
}

/** "BTC/USD Kraken": a broker's coin as a person reads it. */
export function brokerName(coin: string): string | null {
  const b = brokerParts(coin)
  return b ? `${b.base}/${b.quote} ${BROKERS[b.id].name}` : null
}

/**
 * The coins Hyperliquid counts by the thousand (PEPE is kPEPE there) and their names on the perps brokers; the spot ones
 * use the plain name. Read from the five exchanges' own lists on 26 Dec 2026.
 */
const THOUSANDS: Readonly<Record<string, { binance: string; bybit: string }>> = {
  PEPE: { binance: '1000PEPE', bybit: '1000PEPE' },
  SHIB: { binance: '1000SHIB', bybit: 'SHIB1000' },
  BONK: { binance: '1000BONK', bybit: '1000BONK' },
  LUNC: { binance: '1000LUNC', bybit: '1000LUNC' },
  FLOKI: { binance: '1000FLOKI', bybit: '1000FLOKI' },
  DOGS: { binance: 'DOGS', bybit: '1000DOGS' },
  NEIRO: { binance: 'NEIRO', bybit: '1000NEIROCTO' },
}
/** One of those coins by any of its names (kPEPE, 1000PEPE, SHIB1000, pepe) as its plain one; null for every other coin. */
function thousandOf(name: string): string | null {
  const up = name.toUpperCase()
  for (const plain of [up, up.replace(/^1000|^K|1000$/, '').replace(/^NEIROCTO$/, 'NEIRO')]) if (Object.hasOwn(THOUSANDS, plain)) return plain
  return null
}
/** How many coins one unit of a broker's name is: 1000 for 1000PEPE and SHIB1000. */
export const unitsOf = (base: string): number => (/^1000(?=[A-Z])|[A-Z]1000$/.test(base) ? 1000 : 1)

/** The same coin on Hyperliquid ("kraken:DOGE/EUR" -> "DOGE"; PEPE at every broker is kPEPE there): one name for one coin, so its tries are counted together. */
export function homeCoin(coin: string): string {
  const b = brokerParts(coin)
  if (!b) return coin
  const plain = thousandOf(b.base)
  if (plain !== null) return `k${plain}`
  const k = /^1000([A-Z]+)$/.exec(b.base)
  return k ? `k${k[1]}` : b.base
}

/** A coin's name at a broker: Hyperliquid's kPEPE is 1000PEPE on the perps brokers and plain PEPE on the spot ones. */
export function baseAt(id: BrokerId, typed: string): string {
  const plain = thousandOf(typed)
  if (plain !== null) return id === 'binance' || id === 'bybit' ? (THOUSANDS[plain] as { binance: string; bybit: string })[id] : plain
  const home = /^k([A-Z0-9]+)$/.exec(typed)
  const up = typed.toUpperCase()
  if (home) return BROKERS[id].isPerp ? `1000${home[1]}` : (home[1] as string)
  return up === 'XBT' ? 'BTC' : up === 'XDG' ? 'DOGE' : up
}

/** What the DaviddTech+ range is for: a coin against dollars. Null for euro and other pairs (another price altogether). */
export function dollarBase(coin: string): string | null {
  const b = brokerParts(coin)
  return b && /^USD[TC]?$/.test(b.quote) ? homeCoin(coin).replace(/^k(?=[A-Z])/, '') : null
}

// ---- the words a person types ---------------------------------------------------------------------------------------

const WORD: Readonly<Record<string, BrokerId | 'home'>> = { kraken: 'kraken', coinbase: 'coinbase', binance: 'binance', bybit: 'bybit', hyperliquid: 'home' }
const NAMES_RE = 'kraken|coinbase|binance|bybit|hyperliquid'
const NAME = new RegExp(`^(?:${NAMES_RE})$`, 'i')
const TF = /^\d{1,2}[mhdwM]$/
/** A pair as typed: BTC, btc/eur, BTC-USD, BTCUSDT.P, XBT/USD, $sol. */
const PAIR = /^\$?[A-Za-z0-9.]{2,20}(?:[/-][A-Za-z]{3,4})?$/
/** Words that never are the coin next to a broker's name. */
const NOT_A_COIN = /^(?:tell|let|know|alert|notify|oversold|overbought|uptrend|downtrend|upper|lower|avg|hist|signal|on|at|in|from|to|with|and|or|the|a|an|for|of|my|me|now|vs|here|chart|test|off|over|under|above|below|next|by|is|was|deep|fill|live|size|fee|exit|enter|hold|long|short|stop|take|across|compare|candles?|data|price|prices|hits?|reach(?:es)?|touch(?:es)?|gets|goes|drops|falls|rises|breaks|account|perps?|spot|futures|pro|advanced|show|open|switch|to|did|do|does|what|how|when|then|it|this|that|crosses|rsi|ema|sma|atr|macd|vwap|close|high|low|volume|funding|\d+(?:\.\d+)?k?|\d{1,2}[mhdwM])$/i

export type Asked = { id: BrokerId | 'home'; /** The coin as typed, or null: the one on the chart. */ coin: string | null; /** Taken along from a list of words beside the coin ("btc eth sol on kraken"): it stays as typed when the broker has no such coin. */ isListed?: boolean }

/** A typed pair as its coin and money side: "btc/eur", "BTC-USD", "BTCUSDT.P", "xbt". */
export function pairOf(typed: string): { base: string; quote: string | null } {
  const t = typed.trim().replace(/^\$/, '').replace(/\.p$/i, '')
  const cut = /^([A-Za-z0-9.]+)[/-]([A-Za-z]{3,4})$/.exec(t)
  if (cut) return { base: cut[1] as string, quote: (cut[2] as string).toUpperCase() }
  const glued = /^([A-Z0-9.]{2,16}?)(USDT|USDC|USD|EUR|GBP)$/.exec(t.toUpperCase())
  return glued ? { base: t.slice(0, (glued[1] as string).length), quote: glued[2] as string } : { base: t, quote: null }
}

type Word = { gap: string; head: string; body: string; tail: string }

/**
 * Every broker a text names, each with the coin beside it, and the text with the full names in their place: "kraken btc
 * 1h", "btc/eur on kraken", "btc 1h kraken", "KRAKEN:BTCUSD", or the broker alone ("kraken 4h": the coin on the chart).
 */
export function brokerWords(text: string): { asked: Asked[]; fill: (names: readonly string[]) => string } {
  // "kraken: btc" is the broker and its coin; "btc 1h kraken: rsi < 30 hold 5" ends the coin there and its colon stays.
  const words: Word[] = [...text.replace(new RegExp(`^(\\s*(?:${NAMES_RE})):\\s+(?=[A-Za-z$])`, 'i'), '$1 ').matchAll(/(\s*)([("'[]*)([^\s]*?)((?:'s)?[)\]"',;:!?.]*)(?=\s|$)/g)]
    .filter(m => m[0] !== '')
    .map(m => ({ gap: m[1] ?? '', head: m[2] ?? '', body: m[3] ?? '', tail: m[4] ?? '' }))
  const asked: Asked[] = []
  /** What a word became: a mark (the number of the ask), or gone (its coin or its broker took its place). */
  const now = new Map<number, number | 'gone'>()
  const isCoin = (i: number): boolean => {
    const w = words[i]
    // "golden cross on kraken" is a rule, not the coin CROSS.
    if (/^cross$/i.test(w?.body ?? '') && /^(?:golden|death)$/i.test(words[i - 1]?.body ?? '')) return false
    return w !== undefined && !now.has(i) && PAIR.test(w.body) && !NOT_A_COIN.test(w.body) && !NAME.test(w.body)
  }
  const idOf = (w: string): Asked['id'] => WORD[w.toLowerCase()] as Asked['id']
  const bare = (i: number, re: RegExp): boolean => words[i] !== undefined && !now.has(i) && re.test((words[i] as Word).body) && (words[i] as Word).tail === ''
  words.forEach((w, i) => {
    const at = new RegExp(`^(${NAMES_RE}):(.+)$`, 'i').exec(w.body)
    if (!at || !PAIR.test((at[2] as string).replace(/\.p$/i, ''))) return
    now.set(i, asked.push({ id: idOf(at[1] as string), coin: at[2] as string }) - 1)
  })
  const brokers = words.flatMap((w, i) => (!now.has(i) && NAME.test(w.body) ? [i] : []))
  /** The coin before a broker's name: beside it, with "on" or a timeframe between ("btc 1h on kraken"). */
  const before = (i: number): { coin: number; on: number | null } | null => {
    const on = bare(i - 1, /^(?:on|at|from)$/i) ? i - 1 : null
    let k = (on ?? i) - 1
    if (bare(k, TF)) k -= 1
    return isCoin(k) && (words[k] as Word).tail === '' ? { coin: k, on } : null
  }
  /** The words beside a coin that may be coins too, one way along the text ("and" between them is fine), and where they end. */
  const listed = (from: number, step: 1 | -1): { list: number[]; end: number } => {
    const list: number[] = []
    let k = from + step
    while (isCoin(k) || (bare(k, /^and$/i) && isCoin(k + step))) {
      if (isCoin(k)) list.push(k)
      k += step
    }
    return { list, end: k }
  }
  const first = brokers[0]
  // "btc kraken eth coinbase on 4h": the coins and brokers in a row end on a broker, so each has its coin before it.
  // "BTC ETH kraken sol": they end on a coin, so it is the coin after.
  let end = first ?? 0
  while (words[end + 1] !== undefined && (isCoin(end + 1) || NAME.test((words[end + 1] as Word).body))) end++
  const isAfterFirst = first !== undefined && isCoin(first + 1) && !NAME.test((words[end] as Word).body) && !bare(first - 1, /^(?:on|at|from)$/i)
  for (const i of brokers) {
    const next = isCoin(i + 1) && (words[i] as Word).tail === '' ? i + 1 : null
    const prev = before(i)
    const id = idOf((words[i] as Word).body)
    if (prev && !(isAfterFirst && next !== null)) {
      // "btc eth sol on kraken", "across btc, eth and sol kraken": one broker after a list of coins is the broker of all of them.
      if (brokers.length === 1) {
        const { list, end: k } = listed(prev.coin, -1)
        if (k < 0 || bare(k, /^across$/i)) for (const c of list.reverse()) now.set(c, asked.push({ id, coin: (words[c] as Word).body, isListed: true }) - 1)
      }
      now.set(prev.coin, asked.push({ id, coin: (words[prev.coin] as Word).body }) - 1)
      now.set(i, 'gone')
      if (prev.on !== null) now.set(prev.on, 'gone')
    } else if (next !== null) {
      const { list } = brokers.length === 1 && (i === 0 || bare(i - 1, /^across$/i)) ? listed(next, 1) : { list: [] }
      now.set(next, asked.push({ id, coin: (words[next] as Word).body }) - 1)
      now.set(i, 'gone')
      for (const c of list) now.set(c, asked.push({ id, coin: (words[c] as Word).body, isListed: true }) - 1)
    } else {
      now.set(i, asked.push({ id, coin: null }) - 1)
    }
  }
  const fill = (names: readonly string[]): string =>
    words
      .map((w, i) => {
        const x = now.get(i)
        if (x === 'gone') return w.tail.replace(/^'s/, '')
        return `${w.gap}${w.head}${x === undefined ? w.body : (names[x] ?? w.body)}${w.tail}`
      })
      .join('')
      .replace(/^\s+/, '')
  return { asked, fill }
}

/** Whether a text names a broker at all: the quick look before anything else is done. */
export const namesBroker = (text: string): boolean => new RegExp(`\\b(?:${NAMES_RE})\\b`, 'i').test(text)
