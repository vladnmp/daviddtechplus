// Stream T (1.5.6) test helpers: three order books Hyperliquid's public info endpoint answered (l2Book, 20 levels a
// side, read for the 1.5.6 study: BTC deep, TRB thin, Gold a market), in its own shape, and an in-memory store and
// file system whose store writes can be made to fail.

import type { On } from 'claude-code'

import { NOW } from './fixtures'

const H = 3_600_000
const D = 86_400_000

type Rows = readonly (readonly [string, string])[]

/** A book in l2Book's shape: `{coin, time, levels: [bids, asks]}`, each level `{px, sz, n}` with px and sz as strings. */
function shape(coin: string, time: number, bids: Rows, asks: Rows) {
  const level = ([px, sz]: readonly [string, string]) => ({ px, sz, n: 1 })
  return { coin, time, levels: [bids.map(level), asks.map(level)] }
}

/** BTC: half-spread 0.11 bp, $10,000 walks 0.11 bp on either side. */
export const BTC_BOOK = shape(
  'BTC',
  1797876677983,
  [['44822.0', '14.96421'], ['44821.0', '0.98956'], ['44820.0', '3.571'], ['44819.0', '14.89242'], ['44818.0', '15.30376'], ['44817.0', '1.52462'], ['44816.0', '2.88471'], ['44815.0', '1.06505'], ['44814.0', '1.89618'], ['44813.0', '6.25286'], ['44812.0', '37.48172'], ['44811.0', '5.75223'], ['44810.0', '15.24509'], ['44809.0', '3.82083'], ['44808.0', '19.47172'], ['44807.0', '26.23471'], ['44806.0', '23.63825'], ['44805.0', '3.82089'], ['44804.0', '2.43696'], ['44803.0', '9.49728']],
  [['44823.0', '4.40145'], ['44824.0', '23.99349'], ['44825.0', '1.19117'], ['44826.0', '0.98353'], ['44827.0', '0.10592'], ['44828.0', '0.94441'], ['44829.0', '0.74616'], ['44830.0', '1.55542'], ['44831.0', '1.96865'], ['44832.0', '3.84733'], ['44833.0', '1.30013'], ['44834.0', '4.02495'], ['44835.0', '3.9142'], ['44836.0', '4.51337'], ['44837.0', '5.28674'], ['44838.0', '14.88846'], ['44839.0', '1.07563'], ['44840.0', '1.95151'], ['44841.0', '1.08404'], ['44842.0', '10.92919']],
)

/** TRB: half-spread 4.43 bp; $10,000 walks 21.84 bp on the asks and 13.87 bp on the bids; $100,000 does not fill ($19,257 of asks). */
export const TRB_BOOK = shape(
  'TRB',
  1797876678548,
  [['11.275', '35.48'], ['11.273', '35.48'], ['11.27', '71.08'], ['11.267', '35.5'], ['11.266', '443.09'], ['11.262', '45.69'], ['11.257', '124.98'], ['11.256', '15.83'], ['11.255', '443.09'], ['11.254', '62.96'], ['11.245', '8.87'], ['11.24', '97.86'], ['11.238', '66.93'], ['11.232', '117.97'], ['11.229', '8.87'], ['11.215', '8.87'], ['11.204', '123.24'], ['11.187', '8.87'], ['11.184', '1.03'], ['11.173', '158.3']],
  [['11.285', '35.45'], ['11.287', '35.44'], ['11.289', '72.96'], ['11.292', '35.42'], ['11.294', '20.0'], ['11.295', '35.41'], ['11.302', '24.18'], ['11.303', '66.37'], ['11.304', '58.65'], ['11.311', '443.09'], ['11.316', '8.87'], ['11.32', '117.41'], ['11.322', '540.95'], ['11.327', '60.83'], ['11.331', '8.87'], ['11.355', '8.87'], ['11.359', '117.96'], ['11.364', '1.02'], ['11.369', '8.87'], ['11.386', '1.09']],
)

/** Gold (xyz:GOLD), a market: half-spread 0.14 bp; $100,000 walks 0.34 bp on the asks and 0.54 bp on the bids. */
export const GOLD_BOOK = shape(
  'xyz:GOLD',
  1797876841992,
  [['3617.2', '3.6408'], ['3617.1', '10.7062'], ['3617.0', '10.0841'], ['3616.9', '4.7001'], ['3616.8', '0.3286'], ['3616.6', '3.0907'], ['3616.5', '18.0883'], ['3616.4', '76.6633'], ['3616.3', '33.2787'], ['3616.2', '16.8351'], ['3616.1', '20.952'], ['3616.0', '6.1322'], ['3615.9', '9.377'], ['3615.8', '85.5105'], ['3615.7', '24.7693'], ['3615.6', '12.6816'], ['3615.4', '19.511'], ['3615.3', '0.5289'], ['3615.2', '26.9619'], ['3615.1', '83.0406']],
  [['3617.3', '15.175'], ['3617.4', '7.3293'], ['3617.5', '2.8155'], ['3617.6', '31.2171'], ['3617.7', '14.7573'], ['3617.8', '0.9317'], ['3617.9', '19.9'], ['3618.0', '3.257'], ['3618.1', '88.8229'], ['3618.2', '6.1523'], ['3618.3', '70.028'], ['3618.4', '1.5005'], ['3618.5', '13.0113'], ['3618.6', '28.6983'], ['3618.7', '94.7237'], ['3618.8', '31.6809'], ['3618.9', '6.3671'], ['3619.0', '12.8427'], ['3619.2', '9.5307'], ['3619.3', '2.6158']],
)

/**
 * An in-memory store and file system (paths with forward slashes, no drive letter; a file put in `files` as
 * "lab-charts/x.csv" is found under any folder). A key in `failing` refuses every write (a full store).
 */
export function memStore(on: On): { store: Map<string, unknown>; files: Map<string, string>; failing: Set<string> } {
  const store = new Map<string, unknown>()
  const files = new Map<string, string>()
  const failing = new Set<string>()
  const key = (p: string) => p.replaceAll('\\', '/').replace(/^[A-Za-z]:/, '')
  const find = (p: string) => [...files.keys()].find(f => key(p) === f || key(p).endsWith(`/${f}`))
  on('store.get', (_, e) => ({ value: store.get(e.key) }))
  on('store.set', (_, e) => {
    if (failing.has(e.key)) throw new Error('The store is full')
    store.set(e.key, e.value)
    return { value: undefined }
  })
  on('store.delete', (_, e) => (store.delete(e.key), { value: undefined }))
  on('store.keys', () => ({ value: [...store.keys()] }))
  on('fs.write', (_, e) => (files.set(key(e.path), e.text), { value: undefined }))
  on('fs.read', (_, e, next) => {
    const f = find(e.path)
    return f === undefined ? next(e) : { value: files.get(f) as string }
  })
  on('fs.stat', (_, e, next) => {
    const f = find(e.path)
    return f === undefined ? next(e) : { value: { kind: 'file' as const, isLink: false, size: (files.get(f) ?? '').length, mtimeMs: 0 } }
  })
  return { store, files, failing }
}

/** Binance's public daily candles and 8-hourly funding for "deep" (the `get` option of the engine): a slow wave to NOW. */
export function binanceDays(url: string): { status: number; text: string } | undefined {
  const q = new URL(url)
  const start = Number(q.searchParams.get('startTime') ?? 0)
  const rows: unknown[] = []
  if (q.pathname.endsWith('/klines')) {
    for (let t = Math.ceil(start / D) * D; t < NOW && rows.length < 1500; t += D) {
      const k = t / D
      const o = 30_000 + 2_000 * Math.sin(k / 20)
      const c = o + 300 * Math.sin(k * 1.7)
      rows.push([t, o.toFixed(1), (Math.max(o, c) + 50).toFixed(1), (Math.min(o, c) - 50).toFixed(1), c.toFixed(1), '10', t + D - 1])
    }
    return { status: 200, text: JSON.stringify(rows) }
  }
  if (q.pathname.endsWith('/fundingRate')) {
    for (let t = Math.ceil(start / (8 * H)) * 8 * H; t < NOW && rows.length < 1000; t += 8 * H) rows.push({ symbol: 'BTCUSDT', fundingTime: t, fundingRate: '0.0001' })
    return { status: 200, text: JSON.stringify(rows) }
  }
  return undefined
}

/** The words a member never reads in a reply. */
export const BANNED = /\b(buy|sell|signals?|targets?|edge|expected move)\b/i
