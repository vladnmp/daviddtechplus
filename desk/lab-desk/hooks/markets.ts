// Markets on the desk (1.4.8): Hyperliquid's xyz dex, where stocks, indexes, gold, oil and currencies trade round
// the clock as perps named `xyz:TICKER` (case-sensitive). Stored state keeps the exact name; everything a person
// reads says the plain name (Gold, S&P 500, NVDA). Pure helpers: no reads, no clock.
import type { Market } from '../types'
import { HOME, brokerName, coinNamed, fullName, thousandAt } from './venues'

export const XYZ = 'xyz:'

/** True for an xyz market (a stock, index, commodity or currency), false for a crypto coin. */
export const isMarket = (coin: string | null | undefined): boolean => typeof coin === 'string' && coin.startsWith(XYZ)

/** Lower case with everything but a-z and 0-9 taken out: "S&P 500" -> "sp500", "EUR/USD" -> "eurusd". */
export const norm = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]/g, '')

type Kind = 'index' | 'commodity' | 'currency' | 'stock'

/** Plain names members see, by ticker. Any other market shows its ticker (NVDA, TSLA). */
export const NAMES: Readonly<Record<string, readonly [string, Kind]>> = {
  SP500: ['S&P 500', 'index'],
  XYZ100: ['US Tech 100', 'index'],
  JP225: ['Japan 225', 'index'],
  KR200: ['Korea 200', 'index'],
  NIFTY: ['Nifty 50', 'index'],
  GOLD: ['Gold', 'commodity'],
  SILVER: ['Silver', 'commodity'],
  CL: ['WTI oil', 'commodity'],
  BRENTOIL: ['Brent oil', 'commodity'],
  NATGAS: ['Natural gas', 'commodity'],
  COPPER: ['Copper', 'commodity'],
  PLATINUM: ['Platinum', 'commodity'],
  PALLADIUM: ['Palladium', 'commodity'],
  HO: ['Diesel', 'commodity'],
  EUR: ['EUR/USD', 'currency'],
  JPY: ['USD/JPY', 'currency'],
  GBP: ['GBP/USD', 'currency'],
  SKHY: ['SK hynix', 'stock'],
  SMSN: ['Samsung', 'stock'],
}

/** Nicknames on top of the plain names (no "gas": that is a crypto coin; no "spx": also a crypto coin). "S&P" alone is the S&P 500. */
const EXTRA: Readonly<Record<string, string>> = {
  sp: 'SP500', us500: 'SP500',
  nasdaq: 'XYZ100', nasdaq100: 'XYZ100', ndx: 'XYZ100', ustech: 'XYZ100',
  xau: 'GOLD', xauusd: 'GOLD', xag: 'SILVER', xagusd: 'SILVER',
  oil: 'CL', wti: 'CL', crude: 'CL', usoil: 'CL', brent: 'BRENTOIL', naturalgas: 'NATGAS',
  euro: 'EUR', yen: 'JPY', pound: 'GBP',
  nikkei: 'JP225', nikkei225: 'JP225', n225: 'JP225', kospi: 'KR200', kospi200: 'KR200',
  hynix: 'SKHY', skhynix: 'SKHY',
  nvidia: 'NVDA', apple: 'AAPL', tesla: 'TSLA', microsoft: 'MSFT', google: 'GOOGL', alphabet: 'GOOGL', amazon: 'AMZN', facebook: 'META',
}

/** Every word a person may type for a market (normed) to its exact name. */
export const ALIASES: Readonly<Record<string, string>> = {
  ...Object.fromEntries(Object.entries(NAMES).map(([t, [name]]) => [norm(name), XYZ + t])),
  ...Object.fromEntries(Object.entries(EXTRA).map(([k, t]) => [k, XYZ + t])),
  usdjpy: XYZ + 'JPY',
}

/** US-listed stocks and funds whose market ticker is the listed one (DaviddTech+ reads their ranges), plus PURRDAT. */
export const US_TICKERS: ReadonlySet<string> = new Set(
  ('AAOI AAPL AMAT AMD AMZN ANT ARM ASML AVGO BABA BB BE BIRD BMNR BOT BX CBRS COIN COST CRCL CRWD CRWV CVX DELL DKNG DRAM ' +
    'EBAY EWJ EWT EWY EWZ GEV GLW GME GOOGL HIMS HOOD IBM ICE INTC IREN KORU KSTR LITE LLY LRCX LYTE MAGS META MRNA MRVL MSFT ' +
    'MSTR MU MUU NBIS NCLD NET NFLX NOK NOW NVDA ORCL PANW PLTR QCOM QNT RDDT RIVN RKLB SHAZ SKHY SMH SNDK SNXX SOXL SPCX STRC ' +
    'TLT TQQQ TSLA TSM TTWO TWST UMC URNM USAR WDC XBI XLE ZM').split(' '),
)
/** Markets whose DaviddTech+ symbol differs from the ticker. */
const SYMBOLS: Readonly<Record<string, string>> = { PURRDAT: 'PURR', EUR: 'EUR/USD', JPY: 'USD/JPY', GBP: 'GBP/USD' }

/**
 * Markets DaviddTech+ has no symbol of its own for, read through a fund that follows them: the fund's % range,
 * placed at the market's live price (never at the fund's own close). Empty this to turn them off.
 */
const FUNDS: Readonly<Record<string, readonly [symbol: string, what: string]>> = {
  SP500: ['SPY', 'an S&P 500 fund'],
  GOLD: ['GLD', 'a gold fund'],
  SILVER: ['SLV', 'a silver fund'],
}

/** The markets the Coin menu offers (when live), in the order members look for them. */
export const MARKET_CHOICES: readonly string[] = ['SP500', 'XYZ100', 'GOLD', 'SILVER', 'CL', 'EUR', 'JPY', 'NVDA', 'AAPL', 'TSLA'].map(t => XYZ + t)

const ticker = (coin: string): string => (isMarket(coin) ? coin.slice(XYZ.length) : coin)

/** What a person reads for a coin: the plain market name, else the bare ticker; crypto unchanged. */
export function nameOf(coin: string): string {
  if (!isMarket(coin)) return brokerName(coin) ?? coin
  const t = ticker(coin)
  return NAMES[t]?.[0] ?? t
}

/** The one word a "Next: /lab-chart …" line or a file name uses: "sp500", "eurusd", "gold", "nvda"; NOW, COIN and the like in capitals, for in small letters they are everyday words; crypto unchanged. */
export function cmdOf(coin: string): string {
  const w = isMarket(coin) ? norm(nameOf(coin)) : coin
  return EVERYDAY_WORDS.has(w) ? w.toUpperCase() : w
}

/** The facts line's words for what a market is. */
export function kindOf(coin: string): string {
  const t = ticker(coin)
  const k = NAMES[t]?.[1]
  if (k === 'index') return 'an index'
  if (k === 'commodity') return 'a commodity price'
  if (k === 'currency') return 'a currency pair'
  if (k === 'stock') return 'a stock'
  if (US_TICKERS.has(t) || t === 'PURRDAT') return 'a US-listed stock or fund'
  return 'a market'
}

/** A market's kind for grouping: index, commodity, currency or stock (US-listed tickers count as stock); 'other' for the rest. */
export function kindKey(coin: string): string {
  const t = ticker(coin)
  return NAMES[t]?.[1] ?? (US_TICKERS.has(t) || t === 'PURRDAT' ? 'stock' : 'other')
}

/**
 * The Workshop's other markets for a market's fairest check: live ones of the same kind with the most 24h volume
 * first, topped up with the most-traded others; only markets whose fee can be read (each pays its own), never the home one.
 */
export function otherMarkets(m: Market | null, home: string, count: number): string[] {
  if (!m) return []
  const live = Object.values(m.coins)
    .filter(c => isMarket(c.coin) && c.coin !== home && c.feeTimes !== undefined)
    .sort((a, b) => (b.dayVolume ?? 0) - (a.dayVolume ?? 0) || (a.coin < b.coin ? -1 : a.coin > b.coin ? 1 : 0))
    .map(c => c.coin)
  const kind = kindKey(home)
  return [...live.filter(c => kindKey(c) === kind), ...live.filter(c => kindKey(c) !== kind)].slice(0, Math.max(0, count))
}

/** DaviddTech+'s symbol for a market, or null when it has none (never a guessed ticker). */
export function marketSymbol(coin: string): string | null {
  const t = ticker(coin)
  return SYMBOLS[t] ?? FUNDS[t]?.[0] ?? (US_TICKERS.has(t) ? t : null)
}

/** The fund a market's DaviddTech+ range is read from (Gold: GLD, a gold fund); null for the rest and for crypto. */
export function fundOf(coin: string): { symbol: string; what: string } | null {
  if (!isMarket(coin)) return null
  const f = FUNDS[ticker(coin)]
  return f ? { symbol: f[0], what: f[1] } : null
}

/** A typed name without a leading $ or closing punctuation: "$NVDA" -> "NVDA", "sol." -> "sol", "btc," -> "btc". */
/** A coin's part of a file name: "btc", "nvda", "kraken_btcusd". */
export const fileWord = (coin: string): string => coin.toLowerCase().replace(/^(kraken|coinbase|binance|bybit):/, '$1_').replace(/[^a-z0-9_]/g, '')
export const bareWord = (typed: string): string => typed.trim().replace(/^hyperliquid:/i, '').replace(/^[$](?=[A-Za-z])/, '').replace(/[.,;:!?]+$/, '')

/**
 * Everyday words that are also a ticker on the markets list (NOW, COIN, BE, NET, COST...). Typed in lower case next to
 * other words ("btc now", "this coin", "to be safe", "net of fees") they are the word, never the stock; capitals or a $
 * name the market (NOW, $coin), and so does one word typed alone (the callers say which).
 */
export const EVERYDAY_WORDS: ReadonlySet<string> = new Set(['ant', 'arm', 'be', 'bird', 'bot', 'coin', 'cost', 'ice', 'lite', 'net', 'now'])

/** A typed word read as an everyday word, not a ticker: lower case (or only a first capital, "Now"), no $. */
export function everydayWord(typed: string): boolean {
  const t = typed.trim()
  const w = bareWord(t)
  return !t.startsWith('$') && w !== w.toUpperCase() && EVERYDAY_WORDS.has(w.toLowerCase())
}

/** The same in a line that holds words that are no coin ("show me btc", "btc eth for now"): ME, MOVE and NOT are crypto coins too, and typed small there they are the word. */
export const saidAround = (typed: string): boolean => everydayWord(typed) || /^(?:me|move|not)$/.test(typed)

function strict(m: Market, typed: string): string | null {
  if (m.coins[typed]) return typed
  const lower = typed.toLowerCase()
  return Object.keys(m.coins).find(name => name.toLowerCase() === lower) ?? null
}

/** A coin typed with its dollars ("ETH/USDT", "btc-usd", "SOLUSDT.P") as the coin alone: the perps here are priced in dollars. Euro and other pairs are another price. */
const dollarPair = (typed: string): string | null => /^([a-z0-9]{2,12}?)(?:[/-])?(?:usdt|usdc|usd)(?:\.p)?$/i.exec(typed)?.[1] ?? null

/**
 * For a coin slot (a command's coin word, a tool's coin field): a crypto coin first, exactly as before, then a
 * market by ticker, plain name or nickname ("gold", "S&P 500", "nvda", "eur/usd", "xyz:NVDA"). Null when the
 * read has no such market. Never used for words picked out of free text.
 */
export function findMarket(m: Market | null, typed: string): string | null {
  // "$sol", "nvda." and "btc," are SOL, NVDA and BTC, a crypto coin as a market.
  const want = bareWord(typed)
  const there = fullName(want)
  if (there !== null) return there
  if (!m || want === '') return null
  // "BTC-PERP" is how the desk itself writes a perp.
  const hit = strict(m, want) ?? (/.[-_/ ]?perp$/i.test(want) ? strict(m, want.replace(/[-_/ ]?perp$/i, '')) : null)
  if (hit) return hit
  // PEPE, SHIB and the like are listed by the thousand there: kPEPE.
  const byThousand = thousandAt(want)
  if (byThousand !== null && m.coins[byThousand]) return byThousand
  const n = norm(want.replace(/^xyz:/i, ''))
  if (n === '') return null
  const k = ALIASES[n] ?? XYZ + n.toUpperCase()
  if (m.coins[k]) return k
  if (ALIASES[n] !== undefined) return null
  const named = coinNamed(want) ?? dollarPair(want) ?? want
  const thousand = thousandAt(named)
  return strict(m, named) ?? (thousand !== null && m.coins[thousand] ? thousand : null)
}

/** Whether a coin was typed by its plain name and is listed by the thousand ("pepe", "PEPE/USDT": kPEPE): a price said for one PEPE is no price of kPEPE. */
export const isByThousand = (typed: string, coin: string): boolean => {
  const plain = dollarPair(bareWord(typed)) ?? bareWord(typed)
  return /^k[A-Z]/.test(coin) && thousandAt(plain) === coin && plain.toUpperCase() === coin.slice(1)
}

/** Why a price said for such a coin is not taken: its unit is not known. `last` (its price now) tells which of the two was meant. */
export function thousandWords(coin: string, price: number, last: number | null): { why: string; price: number } {
  const off = (p: number) => Math.abs(Math.log(p / (last ?? p)))
  return { why: `${HOME} counts ${coin.slice(1)} by the thousand: one ${coin} is 1,000 ${coin.slice(1)}, and so is its price`, price: last !== null && price > 0 && off(price * 1000) < off(price) ? Number((price * 1000).toPrecision(12)) : price }
}

/** The same said once where such a coin was opened by its plain name; '' for every other. */
export const thousandNote = (typed: string | null, coin: string): string => (typed !== null && isByThousand(typed, coin) ? ` ${thousandWords(coin, 0, null).why}.` : '')

/**
 * Splits typed words on spaces, joining two to four neighbours when together they make a market's name, the longest
 * first: "s&p 500 above 7400" -> ["s&p 500", "above", "7400"], "S & P 500" -> ["S & P 500"]. Every other word is left as it was.
 */
export function marketWords(text: string): string[] {
  const words = text.split(/\s+/).filter(w => w !== '')
  const out: string[] = []
  for (let i = 0; i < words.length; i++) {
    // A window starts and ends on a word with a letter or digit, so "gold >" never swallows the '>'; inside it only
    // "/", "&" or "-" may stand alone ("eur / usd", "S & P500"), so "kospi > 200" stays three words.
    const n = [4, 3, 2].find(n => i + n <= words.length && words.slice(i, i + n).every((w, k) => norm(w) !== '' || (k > 0 && k < n - 1 && /^[/&-]$/.test(w))) && (ALIASES[norm(words.slice(i, i + n).join(' '))] !== undefined || coinNamed(words.slice(i, i + n).join(' ')) !== null))
    if (n) { out.push(words.slice(i, i + n).join(' ')); i += n - 1 } else out.push(words[i] ?? '')
  }
  return out
}

/**
 * Rewrites any exact market name left in a reply to its plain name: the belt under every screen spot. A ticker
 * starts with a letter and the name stands on its own, so a host and port ("api.hyperliquid.xyz:443") stays.
 */
export function plain(text: string): string {
  // "BTC/USD Kraken 1h on Kraken" says it twice: the broker once.
  const said = text.replace(/\bhyperliquid:(?=[A-Za-z])/g, '').replace(/(?<![\w.])xyz:([A-Z][A-Z0-9]{0,11})\b/g, (_, t: string) => nameOf(XYZ + t))
  if (!/\b(?:kraken|coinbase|binance|bybit):[A-Z0-9.]+\//.test(said)) return said
  // A broker's coin reads "BTC/USD Kraken"; in a command to type ("/lab-chart kraken:BTC/USD 1h") its exact name stays, one word.
  return said
    .split('\n')
    .map(line => {
      const at = line.search(/\/(?:lab|pv)\b/)
      const words = (s: string) => s.replace(/\b(?:kraken|coinbase|binance|bybit):[A-Z0-9.]{1,20}\/[A-Z]{3,4}\b/g, c => nameOf(c))
      return at < 0 ? words(line) : words(line.slice(0, at)) + line.slice(at)
    })
    .join('\n')
}

/** Whether a text still holds an exact name (xyz:GOLD, kraken:BTC/USD) for plain to say in words. */
export const hasExact = (text: string): boolean => text.includes('xyz:') || /\bhyperliquid:[A-Za-z]/.test(text) || /\b(?:kraken|coinbase|binance|bybit):[A-Z0-9.]+\//.test(text)

/** The belt outside code: a fenced block (the Python export's COIN, which must stay exact) is left as written. */
export function plainOutsideCode(text: string): string {
  return text
    .split(/(```[\s\S]*?```)/)
    .map(part => (part.startsWith('```') ? part : plain(part)))
    .join('')
}

/** A word a person may mean as a market (a plain name, nickname, ticker or exact name), listed now or not. */
export function marketWord(w: string): boolean {
  const t = bareWord(w).replace(/^xyz:/i, '')
  if (t === '') return false
  return ALIASES[norm(t)] !== undefined || NAMES[t.toUpperCase()] !== undefined || US_TICKERS.has(t.toUpperCase())
}

/** The start of every reply about a market the markets read could not give just now. */
export const MARKETS_AWAITED = 'The markets read could not be had just now'

/** Hyperliquid's fee a side in % at its base tier: its crypto perps charge this; each market scales it by its own rule. */
export const HL_FEE_PCT = 0.045

/**
 * A market's fee factor from its row in the markets read, by Hyperliquid's rule for these markets: its deployer fee
 * scale s gives s + 1 under 1, else 2s, and growth mode takes 90% off (Gold: 2, so 0.09%; NVDA in growth mode: 0.2,
 * so 0.009%). Null when the scale can't be read: a fee is never guessed.
 */
export function feeTimesOf(row: { deployerFeeScale?: unknown; growthMode?: unknown } | null | undefined): number | null {
  const raw = row?.deployerFeeScale
  const s = typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : Number.NaN
  if (!Number.isFinite(s) || s < 0) return null
  return (s < 1 ? s + 1 : s * 2) * (row?.growthMode === 'enabled' ? 0.1 : 1)
}

/**
 * A fee in % kept to 4 decimals, so 0.045 x 0.2 is 0.009 and not 0.009000000000000001, and a fee paid is the fee every
 * reply, the ledger and the Workshop's files say (they write 4 decimals): 0.0432 x 0.2 is 0.0086.
 */
export const feeRound = (pct: number): number => Number(pct.toFixed(4))

/**
 * A coin's fee a side in % when the ask gives none: the tier fee (Hyperliquid's base 0.045%, or the member's own) on
 * a crypto coin, the tier fee times the market's own factor on a market. Null for a market whose factor is not known.
 * The Workshop and anything else that tests on Hyperliquid can use it too.
 */
export function marketFeePct(coin: string, ctx: { feeTimes?: number } | null | undefined, tier = HL_FEE_PCT): number | null {
  if (!isMarket(coin)) return feeRound(tier)
  const f = ctx?.feeTimes
  return typeof f === 'number' && Number.isFinite(f) && f >= 0 ? feeRound(tier * f) : null
}

/** A fee a side as said: "0.09%", "0.045%", "0.009%" (no trailing zeros). */
export function feeWords(pct: number): string {
  return `${Number(pct.toFixed(5))}%`
}

/** The exact name a typed market word stands for, listed now or not: "gold" -> "xyz:GOLD", "s&p 500" -> "xyz:SP500". */
export function marketKeyOf(typed: string): string {
  const n = norm(typed.trim().replace(/^xyz:/i, ''))
  return ALIASES[n] ?? XYZ + n.toUpperCase()
}

/** A market word not found only because the markets read is missing just now (down, or no read at all). An exact name ("xyz:PURRDAT") is a market even when no list here names it. */
export function marketAwaited(m: Market | null, typed: string): boolean {
  return (m === null || m.xyzAt === undefined) && (/^xyz:[a-z0-9]+$/i.test(typed.trim()) || marketWord(typed))
}

/** The plain names of typed market words, each once: ["gold", "s&p 500", "xau"] -> "Gold and S&P 500". */
export function awaitedNames(typed: string | readonly string[]): string {
  const names = [...new Set((typeof typed === 'string' ? [typed] : [...typed]).map(t => nameOf(marketKeyOf(t))))]
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : (names[0] ?? '')
}

const HOUR = 3_600_000

/** New York's offset from UTC in hours by the US rule (2nd Sunday of March 07:00 UTC to 1st Sunday of November 06:00 UTC). */
export function nyOffset(ms: number): number {
  const y = new Date(ms).getUTCFullYear()
  const sunday = (month: number, nth: number) => {
    const first = new Date(Date.UTC(y, month, 1)).getUTCDay()
    return Date.UTC(y, month, 1 + ((7 - first) % 7) + 7 * (nth - 1))
  }
  return ms >= sunday(2, 2) + 7 * HOUR && ms < sunday(10, 1) + 6 * HOUR ? -4 : -5
}

/** A US market (the S&P 500, US Tech 100 or a US-listed stock or fund) outside Mon-Fri 9:30-16:00 New York. Holidays are not known. */
export function usClosed(coin: string, ms: number): boolean {
  if (!isMarket(coin)) return false
  const t = ticker(coin)
  if (t !== 'SP500' && t !== 'XYZ100' && t !== 'PURRDAT' && !US_TICKERS.has(t)) return false
  // SK hynix and Samsung trade at home in Seoul: no US hours for them.
  if (NAMES[t]?.[1] === 'stock') return false
  const ny = new Date(ms + nyOffset(ms) * HOUR)
  const day = ny.getUTCDay()
  const mins = ny.getUTCHours() * 60 + ny.getUTCMinutes()
  return !(day >= 1 && day <= 5 && mins >= 570 && mins < 960)
}
