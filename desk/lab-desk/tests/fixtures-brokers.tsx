// Kraken, Coinbase, Binance and Bybit as they answer without a key (recorded 25 Dec 2026), all from one price path: the
// coins they have, their pages, and what each says for a pair it does not have. `how` makes one fail in its own way.
import { NOW } from './fixtures'

const HOUR = 3_600_000
const PRICES: Record<string, number> = { BTC: 50_000, ETH: 1_500, SOL: 80, DOGE: 0.1, XRP: 1.2, '1000PEPE': 0.004 }
const QUOTES: Record<string, readonly string[]> = { kraken: ['USD', 'EUR', 'USDT'], coinbase: ['USD', 'EUR'], binance: ['USDT', 'USDC'], bybit: ['USDT'] }
const STEP: Record<string, number> = { '1m': 60_000, '5m': 300_000, '15m': 900_000, '1h': HOUR, '4h': 4 * HOUR, '1d': 24 * HOUR, '1w': 7 * 24 * HOUR }

/** The price of a pair at a time: a slow wave with a faster one on it, euros at 0.9. */
export function priceAt(base: string, quote: string, t: number): number {
  const p = PRICES[base] ?? 1
  const h = t / HOUR
  return p * (quote === 'EUR' ? 0.9 : 1) * (1 + 0.05 * Math.sin(h / 60) + 0.02 * Math.sin(h / 7) + 0.006 * Math.sin(h * 1.7))
}
const candle = (base: string, quote: string, t: number, step: number) => {
  const o = priceAt(base, quote, t)
  const c = priceAt(base, quote, t + step)
  return { t, o, c, h: Math.max(o, c) * 1.001, l: Math.min(o, c) * 0.999, v: 10 }
}
const span = (from: number, to: number, step: number): number[] => {
  const out: number[] = []
  for (let t = Math.ceil(from / step) * step; t <= to; t += step) out.push(t)
  return out
}

export type BrokerWorld = { urls: string[]; /** Hyperliquid itself answers 503. */ isHomeDown: boolean; /** What the live prices are multiplied by. */ up: number; how: Record<string, { status: number; text: string } | undefined>; now: () => number; since: Record<string, number>; get: (url: string) => { status: number; text: string } | undefined }

/** The four brokers behind `get` of the test engine; `now` moves with the test's clock. */
export function brokers(now: () => number = () => NOW): BrokerWorld {
  const w: BrokerWorld = { urls: [], isHomeDown: false, up: 1, how: {}, now, since: {}, get: () => undefined }
  const ok = (x: unknown) => ({ status: 200, text: JSON.stringify(x) })
  const has = (id: string, base: string, quote: string) => PRICES[base] !== undefined && (QUOTES[id] ?? []).includes(quote) && !((id === 'kraken' || id === 'coinbase') && base === '1000PEPE')
  const cut = (sym: string): [string, string] => {
    const m = /^(.+?)[/-]?(USDT|USDC|USD|EUR|GBP)$/.exec(sym)
    return m ? [m[1] as string, m[2] as string] : [sym, '']
  }
  w.get = url => {
    const u = new URL(url)
    const id = u.host.includes('kraken') ? 'kraken' : u.host.includes('coinbase') ? 'coinbase' : u.host.includes('binance') ? 'binance' : u.host.includes('bybit') ? 'bybit' : null
    if (!id) return undefined
    w.urls.push(url)
    const bad = w.how[id]
    if (bad) return bad
    const q = u.searchParams
    const at = w.now()
    if (id === 'kraken') {
      const [base, quote] = cut(q.get('pair') ?? '')
      if (!has(id, base, quote)) return ok({ error: ['EQuery:Unknown asset pair'] })
      const key = `X${base}Z${quote}`
      if (u.pathname.endsWith('/Ticker')) return ok({ error: [], result: { [key]: { c: [String(priceAt(base, quote, at) * w.up), '1'], v: ['100', '200'], p: ['1', String(priceAt(base, quote, at))], o: '1' } } })
      if (u.pathname.endsWith('/Depth')) return ok({ error: [], result: { [key]: { bids: [[String(priceAt(base, quote, at) * 0.9999), '5', 1]], asks: [[String(priceAt(base, quote, at) * 1.0001), '5', 1]] } } })
      const step = Number(q.get('interval')) * 60_000
      const rows = span(Math.max(Number(q.get('since') ?? 0) * 1000 + 1, at - 720 * step), at, step).map(t => candle(base, quote, t, step))
      return ok({ error: [], result: { [key]: rows.map(c => [c.t / 1000, String(c.o), String(c.h), String(c.l), String(c.c), String(c.c), String(c.v), 3]), last: 1 } })
    }
    if (id === 'coinbase') {
      const [base, quote] = cut(u.pathname.split('/')[2] ?? '')
      if (!has(id, base, quote)) return { status: 404, text: '{"message":"NotFound"}' }
      if (u.pathname.endsWith('/stats')) return ok({ last: String(priceAt(base, quote, at) * w.up), open: String(priceAt(base, quote, at - 24 * HOUR)), volume: '500' })
      if (u.pathname.endsWith('/book')) return ok({ bids: [[String(priceAt(base, quote, at) * 0.9999), '5', 1]], asks: [[String(priceAt(base, quote, at) * 1.0001), '5', 1]] })
      const step = Number(q.get('granularity')) * 1000
      const from = Math.max(Date.parse(q.get('start') ?? ''), w.since.coinbase ?? 0)
      const rows = span(from, Math.min(at, Date.parse(q.get('end') ?? '')), step)
      if (rows.length > 300) return { status: 400, text: '{"message":"granularity too small for the requested time range. Count of aggregations requested exceeds 300"}' }
      // Coinbase's closes lie a little off the others'.
      return ok(rows.map(t => candle(base, quote, t, step)).map(c => [c.t / 1000, c.l * 1.0002, c.h * 1.0002, c.o * 1.0002, c.c * 1.0002, c.v]).reverse())
    }
    const [base, quote] = cut(q.get('symbol') ?? '')
    if (id === 'binance') {
      if (!has(id, base, quote)) return { status: 400, text: '{"code":-1121,"msg":"Invalid symbol."}' }
      if (u.pathname.endsWith('/ticker/24hr')) return ok({ lastPrice: String(priceAt(base, quote, at) * w.up), openPrice: String(priceAt(base, quote, at - 24 * HOUR)), quoteVolume: '1000000' })
      if (u.pathname.endsWith('/depth')) return ok({ bids: [[String(priceAt(base, quote, at) * 0.9999), '5']], asks: [[String(priceAt(base, quote, at) * 1.0001), '5']] })
      if (u.pathname.endsWith('/fundingRate')) return ok(span(Number(q.get('startTime')), at, 8 * HOUR).slice(0, 1000).map(t => ({ symbol: `${base}${quote}`, fundingTime: t, fundingRate: '0.0001' })))
      if (!u.pathname.endsWith('/klines')) return undefined
      const step = STEP[q.get('interval') ?? '1h'] ?? HOUR
      return ok(span(Number(q.get('startTime') ?? 0), Math.min(at, Number(q.get('endTime') ?? at)), step).slice(0, Number(q.get('limit') ?? 500)).map(t => candle(base, quote, t, step)).map(c => [c.t, String(c.o), String(c.h), String(c.l), String(c.c), String(c.v), c.t + step - 1, '1', 1, '1', '1', '0']))
    }
    if (!has(id, base, quote)) return ok({ retCode: 10001, retMsg: 'params error: Symbol Invalid', result: {} })
    if (u.pathname.endsWith('/tickers')) return ok({ retCode: 0, result: { list: [{ symbol: `${base}${quote}`, lastPrice: String(priceAt(base, quote, at) * w.up), prevPrice24h: String(priceAt(base, quote, at - 24 * HOUR)), openInterest: '1000', turnover24h: '5000000' }] } })
    if (u.pathname.endsWith('/orderbook')) return ok({ retCode: 0, result: { b: [[String(priceAt(base, quote, at) * 0.9999), '5']], a: [[String(priceAt(base, quote, at) * 1.0001), '5']] } })
    if (u.pathname.endsWith('/funding/history')) return ok({ retCode: 0, result: { list: span(Number(q.get('startTime')), Number(q.get('endTime')), 8 * HOUR).slice(-200).reverse().map(t => ({ fundingRateTimestamp: String(t), fundingRate: '0.0001' })) } })
    if (!u.pathname.endsWith('/kline')) return undefined
    const iv = q.get('interval') ?? '60'
    const step = iv === 'D' ? 24 * HOUR : iv === 'W' ? 7 * 24 * HOUR : Number(iv) * 60_000
    return ok({ retCode: 0, result: { list: span(Number(q.get('start')), Math.min(at, Number(q.get('end'))), step).slice(0, Number(q.get('limit') ?? 200)).map(t => candle(base, quote, t, step)).map(c => [String(c.t), String(c.o), String(c.h), String(c.l), String(c.c), String(c.v), '1']).reverse() } })
  }
  return w
}
