// Fixtures for pins and the Trades picker agreeing (1.5.6, stream L): a desk whose store already holds what an earlier
// session left (a test layer, a saved list entry) before the session starts, on the market whose candle reads answer the
// range asked (fixtures-c), and a test layer as a version before 1.5.5 kept it: pins for every trade, prices for the
// newest 20 only, no step and no anchor, no list. It has the shape of the BTC layer of 15 Dec saved from the live desk
// (110 pins, 20 priced trades ending weeks before the chart's own candles), on the fixture's candles and made smaller.

import { mock } from 'claude-code/testing'
import type { On } from 'claude-code'
import type { Engine } from 'claude-code/testing'

import type { Candle } from '../types'
import { INTERVALS } from '../hooks/data'
import { NOW, PANE, engine, typed } from './fixtures'
import type { WorldOptions } from './fixtures'
import { H, seriesOf } from './fixtures-c'
import type { RangeWorld } from './fixtures-c'

export { H, NOW, PANE, typed }

/** Trades the legacy layer pins (every one of them), and how many of the newest carry their prices. */
export const LEGACY_TRADES = 60
export const LEGACY_PRICED = 20
/** When the legacy layer was painted: two days before the fixture's now. */
export const LEGACY_AT = NOW - 2 * 86_400_000

/** A result as the layer's pin label says it: "+0.21%", "−0.43%" (the minus sign, as the desk writes it). */
const labelOf = (ret: number): string => `${ret >= 0 ? '+' : '\u2212'}${Math.abs(ret * 100).toFixed(2)}%`

/** Trade k's result: every third one lost. */
export const retOf = (k: number): number => (k % 3 === 2 ? -0.004 - k * 1e-5 : 0.002 + k * 1e-5)

/**
 * Where trade k (1 is the oldest) enters and exits on the fixture's 1h candles (indexes): the oldest 40 a day long, 30
 * candles apart, from index 300; the newest 20 from index 1500, 15 apart, each "closed after 6 candles" or "closed by the
 * rule" (3 to 6 candles). The newest exits about 600 candles before now, so the chart's own candles hold none of them.
 */
export function legacyLeg(k: number): { i: number; j: number; how: string } {
  if (k <= LEGACY_TRADES - LEGACY_PRICED) {
    const i = 300 + (k - 1) * 30
    return { i, j: i + 24, how: 'closed after 24 candles' }
  }
  const i = 1500 + (k - (LEGACY_TRADES - LEGACY_PRICED + 1)) * 15
  return k % 2 === 0 ? { i, j: i + 6, how: 'closed after 6 candles' } : { i, j: i + 3 + (k % 4), how: 'closed by the rule' }
}

/**
 * The BTC test layer as the store keeps it (key "layers"), from a version before 1.5.5: no step, no anchor; a pin for
 * each of the 60 trades (label its result, until its exit candle), and a priced span for the newest 20 (Trade 41 of 60
 * to Trade 60 of 60). With it a line layer in the lower pane, as the live desk had one ("Running total %").
 */
export function legacyLayers(candles: readonly Candle[] = seriesOf('1h')): Record<string, unknown>[] {
  const at = (i: number): Candle => {
    const k = candles[i]
    if (!k) throw new Error(`legacyLayers: candle ${i} is off the candles`)
    return k
  }
  const pins: Record<string, unknown>[] = []
  const spans: Record<string, unknown>[] = []
  for (let k = 1; k <= LEGACY_TRADES; k++) {
    const { i, j, how } = legacyLeg(k)
    const ret = retOf(k)
    pins.push({ t: at(i).t, dir: 'up', label: labelOf(ret), until: at(j).t })
    if (k > LEGACY_TRADES - LEGACY_PRICED) spans.push({ t: at(i).t, t2: at(j).t, trade: ret > 0 ? 'won' : 'lost', info: { no: k, of: LEGACY_TRADES, side: 'long', entry: at(i).c, exit: at(j).c, ret, how } })
  }
  const total = Array.from({ length: 5 }, (_, n) => [at(1500 + n * 60).t, n * 0.4])
  return [
    { coin: 'BTC', name: 'Running total %', pane: 'lower', ink: '#ff9800', at: LEGACY_AT, points: total },
    { coin: 'BTC', name: 'test', pane: 'price', ink: '#8bc34a', at: LEGACY_AT, pins, spans },
  ]
}

/** The trades the legacy layer kept with their prices, oldest first, as `{no, t, t2}`. */
export function legacyPriced(candles: readonly Candle[] = seriesOf('1h')): { no: number; t: number; t2: number }[] {
  const out: { no: number; t: number; t2: number }[] = []
  for (let k = LEGACY_TRADES - LEGACY_PRICED + 1; k <= LEGACY_TRADES; k++) {
    const { i, j } = legacyLeg(k)
    out.push({ no: k, t: (candles[i] as Candle).t, t2: (candles[j] as Candle).t })
  }
  return out
}

/** The pins of the real BTC test layer of 15 Dec 2026, as the live desk's store held it (public times only): each trade's entry candle, in hours since 1970, and how many hours it ran. */
const REAL_PINS: readonly (readonly [number, number])[] = [[480227, 10], [480421, 24], [480661, 24], [480999, 20], [481076, 5], [481093, 2], [481216, 24], [481241, 5], [481262, 24], [481393, 7], [481423, 8], [481512, 14], [481568, 5], [481803, 24], [482294, 24], [482510, 3], [482591, 7], [482617, 11], [482656, 22], [482758, 24], [484165, 13], [484189, 8], [484204, 24], [484597, 13], [484649, 21], [484760, 12], [484856, 6], [484932, 7], [484944, 6], [484990, 5], [485005, 13], [485074, 24], [485099, 24], [485294, 19], [485355, 12], [485401, 24], [485453, 10], [485555, 24], [485591, 23], [485641, 6], [485666, 24], [486019, 24], [486384, 16], [486470, 24], [486565, 24], [486609, 3], [486638, 20], [486817, 24], [486903, 24], [487143, 12], [487484, 19], [487548, 24], [488293, 8], [488304, 4], [488312, 21], [488366, 8], [488409, 24], [488673, 5], [488846, 24], [488882, 10], [489341, 8], [489356, 24], [490151, 24], [490238, 24], [490392, 20], [491032, 7], [491049, 24], [491252, 24], [491305, 17], [492425, 24], [492578, 8], [492731, 24], [493201, 18], [493321, 24], [493348, 9], [493429, 5], [493475, 24], [493505, 19], [493555, 4], [493630, 24], [493686, 24], [493923, 24], [493948, 21], [494047, 19], [494848, 5], [494912, 8], [495371, 4], [495411, 24], [495503, 15], [495527, 24], [495607, 24], [495701, 6], [495756, 24], [496178, 11], [496199, 2], [496214, 24], [496517, 6], [496580, 24], [496647, 24], [496703, 10], [496736, 24], [496812, 24], [496862, 8], [496879, 24], [497186, 13], [497268, 24], [497320, 24], [497377, 17], [497490, 23], [497954, 24]]
/** Its newest 20 trades, the only ones kept with their prices: number, entry hour, hours held, entry, exit, result, and whether it closed after 24 candles (else by the rule). */
const REAL_PRICED: readonly (readonly [number, number, number, number, number, number, number])[] = [
  [91, 495607, 24, 64200, 62792.9, -0.023070055482866007, 1],
  [92, 495701, 6, 64101.7, 64970.8, 0.012512357763764546, 0],
  [93, 495756, 24, 65604.2, 65138, -0.00816380609359996, 1],
  [94, 496178, 11, 64798, 65194.9, 0.005030615299044799, 0],
  [95, 496199, 2, 64867.8, 65172.9, 0.0036836421705993307, 0],
  [96, 496214, 24, 64594.5, 63747, -0.014241730850875496, 1],
  [97, 496517, 6, 76064.9, 77296, 0.015109863189197652, 0],
  [98, 496580, 24, 78168.8, 78418.2, 0.0020026300105540195, 1],
  [99, 496647, 24, 78309, 77824.1, -0.007492136280631755, 1],
  [100, 496703, 10, 77634.6, 78486.6, 0.009849488179239738, 0],
  [101, 496736, 24, 77850, 76819.7, -0.014432763926621767, 1],
  [102, 496812, 24, 79423.8, 79666, 0.00201209876275117, 1],
  [103, 496862, 8, 79507.3, 80005.4, 0.005236887293586423, 0],
  [104, 496879, 24, 79357.7, 78445, -0.012650159371289684, 1],
  [105, 497186, 13, 80310, 80871.4, 0.00585267215290741, 0],
  [106, 497268, 24, 85465.1, 83561, -0.023342259549792868, 1],
  [107, 497320, 24, 83715.9, 84070, 0.003173324417174602, 1],
  [108, 497377, 17, 83650.1, 84000.1, 0.003124087916502887, 0],
  [109, 497490, 23, 84222.1, 84967.1, 0.007771546774703489, 0],
  [110, 497954, 24, 82879.7, 81942.1, -0.012396897261518661, 1],
]
/** That layer as the store kept it: 110 pins, 20 priced spans, no step, no anchor. */
export function realLayer(): Record<string, unknown> {
  return {
    coin: 'BTC',
    name: 'test',
    pane: 'price',
    ink: '#8bc34a',
    at: 1797339848958,
    pins: REAL_PINS.map(([t, n]) => ({ t: t * H, dir: 'up', until: (t + n) * H })),
    spans: REAL_PRICED.map(([no, t, n, entry, exit, ret, isTimed]) => ({ t: t * H, t2: (t + n) * H, trade: ret > 0 ? 'won' : 'lost', info: { no, of: 110, side: 'long', entry, exit, ret, how: isTimed ? 'closed after 24 candles' : 'closed by the rule' } })),
  }
}

export type LegacyWorld = RangeWorld & {
  /** Every path the desk asked fs.read for (forward slashes). */
  fileReads: string[]
}

/**
 * rangeDesk (fixtures-c) with a store that already holds `store` when the session starts, as one left by an earlier
 * session; a path `rejects` says rejects its fs.read (a disk that refuses it), any other path not in `files` is missing
 * (paths as "/work/lab-charts/…": forward slashes, no drive letter).
 * The tools are registered as mcp__lab-desk__<name>; the session starts on `surface`.
 */
export async function legacyDesk($: Engine, on: On, o: { store?: Record<string, unknown>; files?: Record<string, string>; rejects?: (path: string) => boolean; surface?: 'desktop' | 'terminal' } & WorldOptions = {}): Promise<LegacyWorld> {
  const surface = o.surface ?? 'desktop'
  let req = { coin: 'BTC', interval: '1h', startTime: 0, endTime: NOW }
  const reads: RangeWorld['reads'] = []
  const base = engine(on, {
    ...o,
    delay: body => {
      if (!body.includes('"candleSnapshot"')) return undefined
      req = (JSON.parse(body) as { req: typeof req }).req
      reads.push({ coin: req.coin, interval: req.interval, asked: Math.round((req.endTime - req.startTime) / (INTERVALS[req.interval] ?? H)), from: req.startTime, to: req.endTime })
      return undefined
    },
    candles: () => {
      const step = INTERVALS[req.interval] ?? H
      return seriesOf(req.interval).filter(k => k.t >= req.startTime && k.t <= req.endTime).slice(-5000).map(k => ({ t: k.t, T: k.t + step - 1, s: 'BTC', i: req.interval, o: String(k.o), c: String(k.c), h: String(k.h), l: String(k.l), v: String(k.v), n: 100 }))
    },
  })
  const w = base as LegacyWorld
  w.reads = reads
  w.store = new Map(Object.entries(o.store ?? {}))
  w.files = new Map(Object.entries(o.files ?? {}))
  w.toasts = []
  w.fileReads = []
  w.clock = mock.clock(on, { now: NOW })
  on('store.get', (_, e) => ({ value: w.store.get(e.key) }))
  on('store.set', (_, e) => (w.store.set(e.key, e.value), { value: undefined }))
  on('store.delete', (_, e) => (w.store.delete(e.key), { value: undefined }))
  on('store.keys', () => ({ value: [...w.store.keys()] }))
  // The engine hands fs a full path (on Windows with its drive letter): kept here as "/work/lab-charts/…".
  const key = (p: string) => p.replaceAll('\\', '/').replace(/^[A-Za-z]:/, '')
  on('fs.write', (_, e) => (w.files.set(key(e.path), e.text), { value: undefined }))
  on('fs.read', (_, e, next) => {
    w.fileReads.push(key(e.path))
    if (w.files.has(key(e.path))) return { value: w.files.get(key(e.path)) as string }
    if (o.rejects?.(key(e.path))) throw new Error('EACCES: permission denied')
    return next(e)
  })
  on('session.cwd', () => ({ value: '/work' }))
  on('ui.toast', (_, e) => (w.toasts.push(String((e as { text?: unknown }).text ?? (e as { message?: unknown }).message ?? '')), { value: undefined }))
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  on('session.surfaces', () => ({ value: [surface] }))
  await $.session.start({ cwd: '/work', surface, isInteractive: true })
  return w
}

/** A tool's reply text. */
export const call = async ($: Engine, tool: string, args: Record<string, unknown>): Promise<string> => String((await $.tool.call({ tool: `mcp__lab-desk__${tool}`, ...args } as never)).result ?? '')
