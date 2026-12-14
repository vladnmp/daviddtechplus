// 1.5.0 keeps up to 65,000 deep candles: a 1h file kept at 1.4.9's cap (exactly 50,000, from about 2021) is read back
// to Binance's first perp day once, then only topped up. Its own file, so the desk's data folder is read fresh.

import { expect, mock, test } from 'claude-code/testing'

import type { Candle } from '../types'
import { packCapped, unpackCandles } from '../hooks/deep'
import { NOW, engine, typed } from './fixtures'

const H = 3_600_000
const FIRST_DAY = Date.UTC(2019, 8, 1)

function binance(url: string): { status: number; text: string } | undefined {
  const q = new URL(url)
  const start = Number(q.searchParams.get('startTime') ?? 0)
  if (q.pathname.endsWith('/klines')) {
    const rows: unknown[] = []
    for (let t = Math.ceil(start / H) * H; t < NOW && rows.length < 1500; t += H) {
      const k = t / H
      const o = 30_000 + 2_000 * Math.sin(k / 50) + 300 * Math.sin(k / 3)
      const c = o + 120 * Math.sin(k * 1.7)
      // Prices as Binance sends them (one decimal), so 63,000 candles stay under the desk's file size.
      rows.push([t, o.toFixed(1), (Math.max(o, c) + 50).toFixed(1), (Math.min(o, c) - 50).toFixed(1), c.toFixed(1), '10', t + H - 1])
    }
    return { status: 200, text: JSON.stringify(rows) }
  }
  if (q.pathname.endsWith('/fundingRate')) {
    const rows: unknown[] = []
    for (let t = Math.ceil(start / (8 * H)) * 8 * H; t < NOW && rows.length < 1000; t += 8 * H) rows.push({ symbol: 'BTCUSDT', fundingTime: t, fundingRate: '0.0001' })
    return { status: 200, text: JSON.stringify(rows) }
  }
  return undefined
}

test('a deep 1h file kept at the old 50,000 cap is read back to 2019 once, then only topped up', { timeoutMs: 60_000 }, async ($, on) => {
  const w = engine(on, { get: binance })
  mock.clock(on, { now: NOW })
  mock.store(on)
  const m = new Map<string, string>()
  const key = (p: string) => p.replaceAll('\\', '/').replace(/^[A-Za-z]:/, '')
  const old: Candle[] = []
  for (let i = 50_000; i >= 1; i--) {
    const t = NOW - i * H
    old.push({ t, o: 30_000, h: 30_100, l: 29_900, c: 30_000 + (i % 7), v: 10 })
  }
  const path = '/data/lab-desk/deep/BTCUSDT_1h.json'
  m.set(path, packCapped(old).text)
  const toasts: string[] = []
  on('ui.toast', (_, e) => (toasts.push(String((e as { text?: unknown }).text ?? '')), { value: undefined }))
  on('process.hookEnv', () => ({ value: { CLAUDE_PLUGIN_DATA: '/data/lab-desk' } }))
  on('fs.stat', (_, e, next) => (m.has(key(e.path)) ? { value: { kind: 'file' as const, isLink: false, size: (m.get(key(e.path)) ?? '').length, mtimeMs: NOW - 60_000 } } : next(e)))
  on('fs.write', (_, e) => (m.set(key(e.path), e.text), { value: undefined }))
  on('fs.read', (_, e, next) => (m.has(key(e.path)) ? { value: m.get(key(e.path)) as string } : next(e)))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const text = (await $.command.run(typed('lab-test', 'rsi < 30 exit rsi > 50 on 1h deep'))).text ?? ''
  expect(text).toMatch(/^Test: BTC 1h on Binance/m)
  expect(toasts.some(t => /^Reading BTC 1h from 2019-09-01 from Binance/.test(t))).toBe(true)
  const klines = w.fetches.filter(f => f.includes('/klines'))
  expect(klines[0]).toContain(`startTime=${FIRST_DAY}`)
  const kept = unpackCandles(m.get(path) ?? '')
  expect(kept.length).toBeGreaterThan(50_000)
  expect(kept[0]?.t).toBe(FIRST_DAY)
  // The next test reads the kept file: nothing asked of Binance again.
  const before = w.fetches.length
  await $.command.run(typed('lab-test', 'rsi < 25 exit rsi > 50 on 1h deep'))
  expect(w.fetches.slice(before).filter(f => f.includes('/klines')).length).toBe(0)
})
