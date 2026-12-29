// Recorded-shape answers of the Hyperliquid info API and DaviddTech+ (made up
// numbers, documented shapes), and the engine beneath the plugin in tests.

import type { On } from 'claude-code'

import type { Candle } from '../types'

const HOUR = 3_600_000
/** 16 Nov 2026 12:00 UTC. */
export const NOW = Date.UTC(2026, 10, 16, 12, 0, 0)

/** candleSnapshot: 1h candles, o/c/h/l/v as strings, as the API sends them. */
export function candlesFixture(count = 60, end = NOW): Record<string, unknown>[] {
  const rows: Record<string, unknown>[] = []
  let price = 95_000
  for (let i = count; i >= 1; i--) {
    const t = end - i * HOUR
    const o = price
    const c = o + Math.sin(i) * 400 + (i % 3 === 0 ? -150 : 120)
    const h = Math.max(o, c) + 180
    const l = Math.min(o, c) - 160
    rows.push({ t, T: t + HOUR - 1, s: 'BTC', i: '1h', o: o.toFixed(1), c: c.toFixed(1), h: h.toFixed(1), l: l.toFixed(1), v: (120 + i).toFixed(5), n: 900 + i })
    price = c
  }
  return rows
}

/** metaAndAssetCtxs: [meta, ctxs] in the universe's order; funding is hourly. */
export const CTX_FIXTURE = [
  {
    universe: [
      { name: 'BTC', szDecimals: 5, maxLeverage: 40 },
      { name: 'ETH', szDecimals: 4, maxLeverage: 25 },
      { name: 'SOL', szDecimals: 2, maxLeverage: 20 },
      { name: 'HYPE', szDecimals: 2, maxLeverage: 10 },
      { name: 'kPEPE', szDecimals: 0, maxLeverage: 10 },
    ],
  },
  [
    { funding: '0.0000125', openInterest: '25000.5', markPx: '97123.0', midPx: '97122.5', prevDayPx: '95930.0', dayNtlVlm: '2100000000.0', oraclePx: '97100.0' },
    { funding: '0.00001', openInterest: '600000.0', markPx: '3456.7', midPx: '3456.65', prevDayPx: '3470.6', dayNtlVlm: '900000000.0', oraclePx: '3455.0' },
    { funding: '-0.000005', openInterest: '3000000.0', markPx: '182.35', midPx: '182.34', prevDayPx: '178.6', dayNtlVlm: '300000000.0', oraclePx: '182.3' },
    { funding: '0.0000125', openInterest: '20000000.0', markPx: '24.51', midPx: null, prevDayPx: '25.27', dayNtlVlm: '120000000.0', oraclePx: '24.5' },
    { funding: '0.0000125', openInterest: '9000000000.0', markPx: '0.012345', midPx: '0.012344', prevDayPx: '0.0121', dayNtlVlm: '5000000.0', oraclePx: '0.01234' },
  ],
] as const

/** metaAndAssetCtxs for the xyz dex (markets): live rows, a delisted one that still has a price, and a row without the prefix. */
export const XYZ_FIXTURE = [
  {
    universe: [
      // Each market's fee rule, as the live read gives it: Gold without growth mode (0.09% a side), the others in it.
      { name: 'xyz:GOLD', szDecimals: 4, deployerFeeScale: '1.0' },
      { name: 'xyz:SP500', szDecimals: 3, deployerFeeScale: '1.0', growthMode: 'enabled' },
      { name: 'xyz:NVDA', szDecimals: 3, deployerFeeScale: '1.0', growthMode: 'enabled' },
      { name: 'xyz:EUR', szDecimals: 1, deployerFeeScale: '1.0', growthMode: 'enabled' },
      { name: 'xyz:SMSN', szDecimals: 2, deployerFeeScale: '1.0', growthMode: 'enabled' },
      { name: 'xyz:VIX', szDecimals: 2, isDelisted: true, deployerFeeScale: '1.0', growthMode: 'enabled' },
      { name: 'PLAIN', szDecimals: 2 },
    ],
  },
  [
    { funding: '0.0000049', openInterest: '41000.0', markPx: '3801.1', midPx: '3801.0', prevDayPx: '3787.9', dayNtlVlm: '250000000.0', oraclePx: '3800.5' },
    { funding: '0.0000101', openInterest: '9000.0', markPx: '7314.2', midPx: '7314.0', prevDayPx: '7256.6', dayNtlVlm: '90000000.0', oraclePx: '7313.0' },
    { funding: '-0.000413', openInterest: '800000.0', markPx: '140.96', midPx: '140.95', prevDayPx: '133.7', dayNtlVlm: '120000000.0', oraclePx: '140.9' },
    { funding: '0.0000012', openInterest: '5000000.0', markPx: '1.0819', midPx: '1.0819', prevDayPx: '1.0843', dayNtlVlm: '8000000.0', oraclePx: '1.0818' },
    { funding: '0.0000125', openInterest: '70000.0', markPx: '147.4', midPx: '147.3', prevDayPx: '146.0', dayNtlVlm: '3000000.0', oraclePx: '147.2' },
    { funding: '0.0', openInterest: '0.0', markPx: '20.0', midPx: null, prevDayPx: '20.0', dayNtlVlm: '0.0', oraclePx: '20.0' },
    { funding: '0.0', openInterest: '10.0', markPx: '1.0', midPx: '1.0', prevDayPx: '1.0', dayNtlVlm: '10.0', oraclePx: '1.0' },
  ],
] as const

/** analyze_asset's structured brief: the fields the overlay reads. */
export const BRIEF_FIXTURE = {
  instrument: { symbol: 'BTC/USD', asset_class: 'crypto' },
  data: { last_session: '2026-11-15', reference_price: 96_500, generated_at: '2026-11-16T00:10:00Z' },
  horizon: { steps: 5, unit: 'days', sessions: ['2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20'] },
  forecast_path: [1, 2, 3, 4, 5].map(step => ({
    step,
    session: `2026-11-${15 + step}`,
    p10: -2.2 * Math.sqrt(step),
    p25: -1.0 * Math.sqrt(step),
    p50: 0.1 * step,
    p75: 1.1 * Math.sqrt(step),
    p90: 2.4 * Math.sqrt(step),
    prob_up: 0.52,
    p50_price: null,
  })),
}

export const PANE = {
  plugin: 'lab-desk',
  component: 'Pane',
  requestId: 'lab-desk-chart',
  props: {
    title: 'BTC 1h',
    isFocused: false,
    bodyColumns: 100,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 34 },
    view: {},
  },
} as const

export const BAND = {
  plugin: 'lab-desk',
  component: 'AbovePrompt',
  requestId: 'band',
  props: {
    hasSurvey: false,
    isCollapsed: false,
    isWorking: false,
    maxRows: 10,
    bodyColumns: 100,
    scroll: { offset: 0, bodyRows: 10 },
    view: {},
  },
} as const

/** The marks or layers in a saved list: each names a coin. The list's own last row (register's JOINED) does not. */
export const rowsIn = <T,>(saved: unknown): T[] => (Array.isArray(saved) ? saved : []).filter((x): x is T => typeof (x as { coin?: unknown } | null)?.coin === 'string')

/** /<command> typed in a 120-column terminal. */
export function typed(command: string, args: string) {
  return { command, args, origin: { kind: 'composer' }, presentation: { isFullscreen: true, columns: 120 } } as const
}

export type World = {
  /** Bodies of every info API request, in order. */
  requests: string[]
  /** "METHOD url" of every HTTP request, in order. */
  fetches: string[]
  opens: string[]
  closes: string[]
  statuses: (string | undefined)[]
  mcpCalls: { server: string; tool: string; args: Record<string, unknown> }[]
  /** Servers asked for get_usage (free), kept apart from mcpCalls. */
  usageCalls: string[]
  /** Texts put in the prompt box. */
  fills: string[]
  /** Whether the pane is open, as `$.ui.panes()` answers. */
  isOpen: boolean
  /**
   * Every request by kind, each with the time it came (WorldOptions.now): a POST under its info type ("l2Book",
   * "metaAndAssetCtxs" for both dexes; the dex is in `requests`), a GET of the TradingView feed under "feed", any other
   * GET under "GET".
   */
  tally: Record<string, number[]>
  /** A coin's mark price as metaAndAssetCtxs answers now. */
  price: (coin: string) => number
  /** Moves a coin's mark and mid price for the next metaAndAssetCtxs read. */
  setPrice: (coin: string, price: number) => void
}

export type WorldOptions = {
  tools?: string[]
  /** What analyze_asset answers on a server that exists; absent, every server is missing. */
  mcp?: (server: string) => { content: { type: 'text'; text: string }[]; isError: boolean; structuredContent?: unknown } | null
  /** What get_usage answers (structured content) on a server that exists; absent, it answers as `mcp` does. */
  usage?: unknown
  isFetchDown?: boolean
  /** A wait before the info API answers this body (e.g. a mocked clock's sleep), or undefined to answer at once. */
  delay?: (body: string) => Promise<void> | undefined
  /** The candles candleSnapshot answers for a coin; candlesFixture() when absent. */
  candles?: (coin: string) => Record<string, unknown>[]
  /** A failing status candleSnapshot answers for a coin and interval (429: busy), or undefined to answer the candles. */
  candleStatus?: (coin: string, interval: string) => number | undefined
  /** The rows fundingHistory answers for a coin from a time, or null to answer 429 (busy); [] when absent. */
  funding?: (coin: string, startTime: number) => Record<string, unknown>[] | null
  /** What a GET of the TradingView feed answers (url with its cursor), or undefined for 404. */
  feed?: (url: string) => { status: number; body: unknown } | undefined
  /** What a plain GET of another site answers (Binance, Bybit, Deribit, FRED), or undefined for 404. */
  get?: (url: string) => { status: number; text: string } | undefined
  /** The fills userFillsByTime answers for a wallet and window; `aggregate` is the request's aggregateByTime (Hyperliquid's default: false); [] when absent. */
  fills?: (user: string, startTime: number, endTime: number, aggregate: boolean) => Record<string, unknown>[]
  /**
   * What l2Book answers for a coin (xyz:GOLD for Gold), sent as JSON with status 200 (bookFixture() gives the shape);
   * Hyperliquid answers null for a coin it has no book for. '[]' when absent.
   */
  book?: (coin: string) => unknown
  /** A failing status l2Book answers for a coin (429: busy), or undefined to answer the book. */
  bookStatus?: (coin: string) => number | undefined
  /** What orderStatus answers for a wallet and order id, or null for 503; '[]' when absent. Hyperliquid answers {"status":"unknownOid"} for an id it does not know. */
  orderStatus?: (user: string, oid: number | string) => unknown
  /** The time each request is tallied at in `tally`, e.g. () => clock.now() of a mock.clock; absent, every time is NaN (the counts stay right). */
  now?: () => number
  /** What one MCP tool answers, ahead of `mcp`; null passes on to `mcp`. */
  mcpTool?: (server: string, tool: string, args: Record<string, unknown>) => { content: { type: 'text'; text: string }[]; isError: boolean; structuredContent?: unknown } | null
  /** The reason the pane cannot open here; absent, every pane opens. */
  noPane?: string
  /** The xyz dex (markets) answers XYZ_FIXTURE; absent, it answers with no markets, as a dex with none would. */
  markets?: boolean
  /** The xyz dex alone answers 503. */
  isXyzDown?: boolean
  /** What the xyz dex answers with status 200 instead of its usual text, when this gives a string. */
  xyzBody?: () => string | undefined
  /** More main-dex coins, e.g. SPX (a crypto coin) next to the S&P 500 market. */
  mainExtra?: { name: string; markPx: string; prevDayPx: string; isDelisted?: boolean }[]
  /** What clearinghouseState answers for a wallet on a dex (null: the main dex), or null for 503; '[]' when absent. */
  position?: (user: string, dex: string | null) => unknown
  /** What frontendOpenOrders answers for a wallet on a dex, or null for 503; '[]' when absent. */
  orders?: (user: string, dex: string | null) => unknown
}

/** The info type of a request body ("candleSnapshot"), or "?" when it is not JSON with a type. */
function typeOf(body: string): string {
  try {
    const t = (JSON.parse(body) as { type?: unknown } | null)?.type
    return typeof t === 'string' ? t : '?'
  } catch {
    return '?'
  }
}

/** l2Book in Hyperliquid's shape (samples/l2Book_BTC.json): `levels` bids under `mid` and as many asks over it, `step` apart, `size` each; px and sz as strings. */
export function bookFixture(coin: string, mid: number, step = 1, size = 2, levels = 20, time = NOW) {
  const num = (x: number) => x.toFixed(6).replace(/\.?0+$/, '')
  const row = (px: number) => ({ px: num(px), sz: num(size), n: 3 })
  return { coin, time, levels: [Array.from({ length: levels }, (_, i) => row(mid - step * (i + 1))), Array.from({ length: levels }, (_, i) => row(mid + step * (i + 1)))] }
}

/** What everyFake hands back: the periods asked and refused so far, and `allow(n)` to let n more through. */
export type EveryFake = { asked: () => number; refused: () => number; allow: (n: number) => void }

/**
 * The engine's own way of ending an interval (index.d.ts, clock.every: "a refused period ends the interval"): every
 * `clock.every` of `ms` gets `fires` periods, then its next period is refused, so the timer goes quiet while the
 * plugin's handle stays set. `fires` 0: the first period is refused at once. `allow(n)` lets n more periods through,
 * e.g. for a timer the plugin starts again.
 *
 * Register it before mock.clock: a hook added after mock.clock never hears the period. It hooks with a `{ ms }`
 * matcher (a test's `on` takes one plain clock.every hook: mock.clock's), so one fake per period; fakes of different
 * periods live side by side. The count is shared by every timer of that period: the alert check, the watchlist band
 * and a 15m or 1h chart's refresh are all 30,000 ms; a 1m or 5m chart is 15,000; a 4h, 1d or 1w chart and the
 * TradingView feed are 60,000. A refused period shows as "$.clock.every refused" in the engine's report and does not
 * fail the test.
 */
export function everyFake(on: On, ms: number, fires: number): EveryFake {
  let asked = 0
  let refused = 0
  let left = fires
  on('clock.every', { ms }, (_, e, next) => {
    asked++
    if (left > 0) {
      left--
      return next(e)
    }
    refused++
    return { deny: 'the interval ended (everyFake)' }
  })
  return {
    asked: () => asked,
    refused: () => refused,
    allow: n => {
      left += n
    },
  }
}

/** The engine beneath the plugin: the info API, panes, commands, MCP, status. */
export function engine(on: On, opts: WorldOptions = {}): World {
  const moved: Record<string, number> = {}
  const extra = opts.mainExtra ?? []
  const names = [...CTX_FIXTURE[0].universe.map(u => u.name as string), ...extra.map(x => x.name)]
  const mainRows: Record<string, unknown>[] = [...CTX_FIXTURE[1], ...extra.map(x => ({ funding: '0.00001', openInterest: '1000.0', markPx: x.markPx, midPx: x.markPx, prevDayPx: x.prevDayPx, dayNtlVlm: '1000000.0', oraclePx: x.markPx }))]
  const ctxText = () =>
    JSON.stringify([
      { ...CTX_FIXTURE[0], universe: [...CTX_FIXTURE[0].universe, ...extra.map(x => ({ name: x.name, szDecimals: 1, maxLeverage: 3, ...(x.isDelisted ? { isDelisted: true } : {}) }))] },
      mainRows.map((c, i) => {
        const p = moved[names[i] ?? '']
        return p === undefined ? c : { ...c, markPx: String(p), midPx: String(p) }
      }),
    ])
  const xyzNames = XYZ_FIXTURE[0].universe.map(u => u.name as string)
  const xyzText = () =>
    opts.markets
      ? JSON.stringify([
          XYZ_FIXTURE[0],
          XYZ_FIXTURE[1].map((c, i) => {
            const p = moved[xyzNames[i] ?? '']
            return p === undefined ? c : { ...c, markPx: String(p), midPx: String(p) }
          }),
        ])
      : JSON.stringify([{ universe: [] }, []])
  const w: World = {
    requests: [],
    fetches: [],
    opens: [],
    closes: [],
    statuses: [],
    mcpCalls: [],
    usageCalls: [],
    fills: [],
    isOpen: false,
    tally: {},
    price: coin => moved[coin] ?? Number(mainRows[names.indexOf(coin)]?.markPx ?? XYZ_FIXTURE[1][xyzNames.indexOf(coin)]?.markPx ?? NaN),
    setPrice: (coin, price) => {
      moved[coin] = price
    },
  }
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('http.fetch', async (_, e) => {
    const body = typeof e.init?.body === 'string' ? e.init.body : ''
    w.requests.push(body)
    w.fetches.push(`${e.init?.method ?? 'GET'} ${e.url}`)
    const kind = e.url.includes('/tv/') ? 'feed' : (e.init?.method ?? 'GET') === 'GET' ? 'GET' : typeOf(body)
    w.tally[kind] = [...(w.tally[kind] ?? []), opts.now?.() ?? NaN]
    await opts.delay?.(body)
    const headers: Record<string, string> = { 'content-type': 'application/json' }
    if (opts.isFetchDown) return { value: { status: 503, ok: false, headers, text: 'down' } }
    if (e.url.includes('/tv/')) {
      const got = opts.feed?.(e.url)
      return { value: got ? { status: got.status, ok: got.status < 300, headers, text: JSON.stringify(got.body) } : { status: 404, ok: false, headers, text: 'Not found' } }
    }
    if ((e.init?.method ?? 'GET') === 'GET' && !e.url.includes('hyperliquid')) {
      const got = opts.get?.(e.url)
      return { value: got ? { status: got.status, ok: got.status < 300, headers, text: got.text } : { status: 404, ok: false, headers, text: 'Not found' } }
    }
    const req = JSON.parse(body) as { type: string; dex?: string; req?: { coin?: string; interval?: string }; coin?: string; startTime?: number; endTime?: number; user?: string; aggregateByTime?: boolean; oid?: number | string }
    const failed = req.type === 'candleSnapshot' ? opts.candleStatus?.(req.req?.coin ?? '', req.req?.interval ?? '') : undefined
    if (failed !== undefined) return { value: { status: failed, ok: false, headers, text: 'null' } }
    if (req.type === 'metaAndAssetCtxs' && req.dex === 'xyz') {
      if (opts.isXyzDown) return { value: { status: 503, ok: false, headers, text: 'down' } }
      return { value: { status: 200, ok: true, headers, text: opts.xyzBody?.() ?? xyzText() } }
    }
    for (const [type, answer] of [['clearinghouseState', opts.position], ['frontendOpenOrders', opts.orders]] as const) {
      if (req.type !== type || !answer) continue
      const got = answer(req.user ?? '', req.dex ?? null)
      return { value: got === null ? { status: 503, ok: false, headers, text: 'down' } : { status: 200, ok: true, headers, text: JSON.stringify(got) } }
    }
    if (req.type === 'userFillsByTime') return { value: { status: 200, ok: true, headers, text: JSON.stringify(opts.fills?.(req.user ?? '', req.startTime ?? 0, req.endTime ?? 0, req.aggregateByTime === true) ?? []) } }
    if (req.type === 'l2Book' && opts.book) {
      const failing = opts.bookStatus?.(req.coin ?? '')
      if (failing !== undefined) return { value: { status: failing, ok: false, headers, text: 'null' } }
      return { value: { status: 200, ok: true, headers, text: JSON.stringify(opts.book(req.coin ?? '') ?? null) } }
    }
    if (req.type === 'orderStatus' && opts.orderStatus) {
      const got = opts.orderStatus(req.user ?? '', req.oid ?? '')
      return { value: got === null ? { status: 503, ok: false, headers, text: 'down' } : { status: 200, ok: true, headers, text: JSON.stringify(got) } }
    }
    if (req.type === 'fundingHistory' && opts.funding) {
      const rows = opts.funding(req.coin ?? '', req.startTime ?? 0)
      if (rows === null) return { value: { status: 429, ok: false, headers, text: 'null' } }
      return { value: { status: 200, ok: true, headers, text: JSON.stringify(rows) } }
    }
    const text = req.type === 'metaAndAssetCtxs' ? ctxText() : req.type === 'candleSnapshot' ? JSON.stringify(opts.candles?.(req.req?.coin ?? '') ?? candlesFixture()) : '[]'
    return { value: { status: 200, ok: true, headers, text } }
  })
  on('ui.open', (_, e) => {
    w.opens.push(e.id)
    if (opts.noPane !== undefined) return { value: { isPlaced: false, reason: opts.noPane } }
    w.isOpen = true
    return { value: { isPlaced: true } }
  })
  on('ui.close', (_, e) => {
    w.closes.push(e.id)
    w.isOpen = false
    return { value: undefined }
  })
  on('ui.panes', () => ({
    value: w.isOpen ? [{ id: 'lab-desk-chart', title: 'BTC 1h', isShown: true, isFocused: false, isPlaced: true }] : [],
  }))
  on('ui.status', (_, e) => {
    w.statuses.push(e.text)
    return { value: undefined }
  })
  on('tool.list', () => ({ value: (opts.tools ?? ['Bash', 'Read']).map(name => ({ name, description: name, mcp: name.startsWith('mcp__') })) }))
  on('prompt.fill', (_, e) => {
    w.fills.push(e.text)
    return { isFilled: true }
  })
  on('mcp.call', (_, e) => {
    if (e.tool === 'get_usage') {
      w.usageCalls.push(e.server)
      if (opts.usage !== undefined && opts.mcp?.(e.server)) {
        return { value: { content: [{ type: 'text' as const, text: 'usage' }], isError: false, structuredContent: opts.usage } }
      }
    } else w.mcpCalls.push({ server: e.server, tool: e.tool, args: e.args })
    const answer = opts.mcpTool?.(e.server, e.tool, e.args) ?? opts.mcp?.(e.server) ?? null
    if (!answer) throw new Error(`No MCP server named ${e.server}`)
    return { value: answer }
  })
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine</Text>
  })
  return w
}

// ---- One market on every timeframe (1.5.4) -------------------------------------------------------------------------
// A 5m price path rolled up to 15m, 1h, 4h and 1d, so every interval is the same market: a 1h candle's close is the
// close of its last 15m and 5m candle. Each hour climbs (even hours) or falls (odd hours) all the way, so an hour's
// close is never inside the range of its earlier 15m or 5m candles.

export const TF = { m5: 300_000, m15: 900_000, h1: 3_600_000, h4: 14_400_000, d1: 86_400_000 } as const

/** `hours` hours of 5m candles ending at `end`: each hour moves 0.17% a candle, up on even hours, down on odd ones. */
export function path5m(hours: number, end = NOW, p0 = 50_000): Candle[] {
  const out: Candle[] = []
  let p = p0
  const start = end - hours * TF.h1
  for (let h = 0; h < hours; h++) {
    const dir = h % 2 === 0 ? 1 : -1
    for (let q = 0; q < 12; q++) {
      const o = p
      const c = o * (1 + dir * 0.0017)
      out.push({ t: start + h * TF.h1 + q * TF.m5, o, h: Math.max(o, c) * 1.0002, l: Math.min(o, c) * 0.9998, c, v: 10 })
      p = c
    }
  }
  return out
}

/** Candles rolled up to a longer candle of `ms`: first open, highest high, lowest low, last close, volumes added. */
export function rollUp(cs: readonly Candle[], ms: number): Candle[] {
  const out: Candle[] = []
  for (const k of cs) {
    const t = Math.floor(k.t / ms) * ms
    const last = out[out.length - 1]
    if (last && last.t === t) {
      last.h = Math.max(last.h, k.h)
      last.l = Math.min(last.l, k.l)
      last.c = k.c
      last.v += k.v
    } else out.push({ ...k, t })
  }
  return out
}

/** The same 96 hours on 5m, 15m, 1h, 4h and 1d. */
export function timeframes(hours = 96, end = NOW): { m5: Candle[]; m15: Candle[]; h1: Candle[]; h4: Candle[]; d1: Candle[] } {
  const m5 = path5m(hours, end)
  return { m5, m15: rollUp(m5, TF.m15), h1: rollUp(m5, TF.h1), h4: rollUp(m5, TF.h4), d1: rollUp(m5, TF.d1) }
}

/**
 * A test's trades as register.tsx tradeLayer() gives them to a layer: a pin on each entry candle's open with the result
 * as its label, held back until the exit candle; a span from the entry candle's open to the exit candle's, with the
 * closes as its prices. `legs` are [entry index, exit index] into `c`.
 */
export function tradeItems(c: readonly Candle[], legs: readonly (readonly [number, number])[], label = (k: number) => `R${k}`, how = (i: number, j: number) => `closed after ${j - i} candle${j - i === 1 ? '' : 's'}`) {
  const pins = legs.map(([i, j], k) => ({ time: (c[i] as Candle).t, dir: 'up', label: label(k), until: (c[j] as Candle).t }))
  const spans = legs.map(([i, j], k) => {
    const entry = (c[i] as Candle).c
    const exit = (c[j] as Candle).c
    const ret = exit / entry - 1
    return { from: (c[i] as Candle).t, to: (c[j] as Candle).t, trade: ret > 0 ? 'won' : 'lost', info: { no: k + 1, of: legs.length, side: 'long', entry, exit, ret, how: how(i, j) } }
  })
  return { pins, spans }
}
