// A source that is busy (Bybit's open interest): the test, the Swarm and the Workshop say what is missing, count no try
// on a series that is not all there, and lead to the same ask in a minute (audit fixes of 1.5.6 together, 22 Dec 2026).

import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

import type { On } from 'claude-code'

import { NOW, engine } from './fixtures'

const H = 3_600_000
const D = 24 * H
const N = 2400
const COINS = ['BTC', 'ETH', 'SOL', 'HYPE']
const day = (t: number) => new Date(t).toISOString().slice(0, 10)
const oiAt = (t: number) => Number((10000 * (1 + 0.2 * Math.sin(t / H / 31) + 0.1 * Math.sin(t / H / 7))).toFixed(3))
/** Open interest up over 5% in 24 hours: the price rises in the hour after it, so a rule on it holds. */
const isUp = (t: number) => oiAt(t) / oiAt(t - D) - 1 > 0.05

const made = new Map<string, Record<string, unknown>[]>()
function candles(coin: string): Record<string, unknown>[] {
  const kept = made.get(coin)
  if (kept) return kept
  let x = 1000 + COINS.indexOf(coin) * 77
  const rand = () => (x = (x * 48271) % 2147483647) / 2147483647 - 0.5
  let price = 1000
  const rows: Record<string, unknown>[] = []
  for (let i = N; i >= 1; i--) {
    const t = NOW - i * H
    const c = price * (1 + rand() * 0.012 + (isUp(t) ? 0.006 : -0.0008))
    rows.push({ t, T: t + H - 1, s: coin, i: '1h', o: price.toPrecision(9), c: c.toPrecision(9), h: (Math.max(price, c) * 1.002).toPrecision(9), l: (Math.min(price, c) * 0.998).toPrecision(9), v: '10', n: 5 })
    price = c
  }
  made.set(coin, rows)
  return rows
}

/** The desk with Bybit refusing `busy` coins; `kept`: the last hour of an open interest file read two days ago, by coin. */
async function desk($: Engine, on: On, busy: string[], kept: Record<string, number> = {}) {
  const src = { busy }
  engine(on, {
    candles,
    get: url => {
      if (!url.includes('bybit')) return undefined
      const q = new URL(url).searchParams
      if (src.busy.includes(String(q.get('symbol')).replace('USDT', ''))) return { status: 200, text: '{"retCode":10006,"retMsg":"Too many visits!"}' }
      const from = Number(q.get('startTime'))
      const list: { openInterest: string; timestamp: string }[] = []
      for (let t = Math.floor(Math.min(Number(q.get('endTime')), Number(q.get('cursor') || Infinity)) / H) * H; t >= from && list.length < 200; t -= H) list.push({ openInterest: String(oiAt(t)), timestamp: String(t) })
      const next = Number(list.at(-1)?.timestamp ?? 0) - H
      return { status: 200, text: JSON.stringify({ retCode: 0, result: { list, nextPageCursor: list.length === 200 && next >= from ? String(next) : '' } }) }
    },
  })
  const clock = mock.clock(on, { now: NOW })
  const store = new Map<string, unknown>()
  on('store.get', (_, e) => ({ value: store.get(e.key) }))
  on('store.set', (_, e) => (store.set(e.key, e.value), { value: undefined }))
  on('store.delete', (_, e) => (store.delete(e.key), { value: undefined }))
  on('store.keys', () => ({ value: [...store.keys()] }))
  const files = new Map<string, string>()
  const path = (p: string) => p.replaceAll('\\', '/').replace(/^[A-Za-z]:(?=\/)/, '')
  const old = new Set<string>()
  for (const [coin, to] of Object.entries(kept)) {
    const rows: number[][] = []
    for (let t = NOW - 130 * D; t <= to; t += H) rows.push([t, oiAt(t)])
    files.set(`/data/lab-desk/deep/${coin}USDT_oi_1h.json`, JSON.stringify(rows))
    old.add(`/data/lab-desk/deep/${coin}USDT_oi_1h.json`)
  }
  on('process.hookEnv', () => ({ value: { CLAUDE_PLUGIN_DATA: '/data/lab-desk' } }))
  on('fs.write', (_, e) => (files.set(path(e.path), e.text), { value: undefined }))
  on('fs.exists', (_, e) => ({ value: files.has(path(e.path)) }))
  on('fs.stat', (_, e, next) => (files.has(path(e.path)) ? { value: { kind: 'file' as const, isLink: false, size: 1, mtimeMs: NOW - (old.has(path(e.path)) ? 2 * D : 0) } } : next(e)))
  on('fs.read', (_, e, next) => {
    const got = files.get(path(e.path))
    if (got !== undefined) return { value: got }
    if (/^\/data\//.test(path(e.path)) || /lab-charts|workshop/.test(e.path)) throw new Error(`read ${e.path} failed: ENOENT`)
    return next(e)
  })
  await $.session.start({ cwd: '/work', surface: 'terminal', isInteractive: true })
  return {
    src,
    clock,
    tries: () => (store.get('triesTotal') ?? {}) as Record<string, number>,
    call: async (tool: string, input: Record<string, unknown>) => {
      let isDone = false
      const got = $.tool.run({ tool: `mcp__lab-desk__${tool}`, ...input } as never).then(r => ((isDone = true), r))
      for (let k = 0; k < 400 && !isDone; k++) await clock.advance(50)
      return String((await got).result ?? '')
    },
  }
}

const RULE = 'oi change 24 > 5 hold 1'
const CARD = { action: 'card', name: 'oi', rule: RULE, coin: 'BTC', interval: '1h', deep: false }
const END = NOW - 27 * D
const nextOf = (text: string) => text.split('\n').filter(l => l.startsWith('Next: '))

test('open interest read only in part on the coin itself: the test, the Swarm and the Workshop lead to the same ask in a minute; no Swarm or Workshop try is counted', { timeoutMs: 120_000 }, async ($, on) => {
  const d = await desk($, on, ['BTC'], { BTC: END })
  await d.call('chart_workshop', CARD)
  const run = await d.call('chart_workshop', { action: 'run', name: 'oi' })
  expect(run).toBe(`Workshop: open interest was read only up to ${day(END)}, so nothing is judged yet and no rule counts as a try; what came is kept. Try again in a minute.\nNext: ask Claude "try that again"`)
  const swarm = await d.call('chart_swarm', { rules: `${RULE}; oi change 24 > 4 hold 2`, coin: 'BTC', interval: '1h' })
  expect(swarm).toBe(`Swarm: open interest was read only up to ${day(END)}, so nothing is judged yet and no rule counts as a try; what came is kept. Try again in a minute.\nNext: ask Claude "try that again"`)
  expect(d.tries()).toEqual({})
  // A swarm where one rule needs no open interest runs, and says the same swarm again judges the rest.
  const mixed = await d.call('chart_swarm', { rules: `${RULE}; rsi < 30 hold 5`, coin: 'BTC', interval: '1h' })
  expect(mixed).toContain(`Open interest read only up to ${day(END)} (Bybit was busy); later candles don't count for it. Ask again in a minute.`)
  expect(nextOf(mixed)).toEqual([`Next: ask Claude "run the same swarm again"`])
  const one = await d.call('chart_test', { enter: 'oi change 24 > 5', hold: 1, coin: 'BTC', interval: '1h' })
  expect(nextOf(one)).toEqual(['Next: /lab-test BTC oi change 24 > 5 hold 1 on 1h'])
  expect(one).not.toContain('a looser entry')
  // Bybit answers again: the same Workshop is judged.
  d.src.busy = []
  await d.clock.advance(120_000)
  expect(await d.call('chart_workshop', { action: 'run', name: 'oi' })).toMatch(/^Passed the history checks: /m)
})

test('open interest missing or late on the other coins: the Workshop says "Not judged yet", never "Not passed", and counts no try on them', { timeoutMs: 120_000 }, async ($, on) => {
  const d = await desk($, on, ['ETH', 'SOL'], { ETH: END })
  await d.call('chart_workshop', CARD)
  const run = await d.call('chart_workshop', { action: 'run', name: 'oi' })
  expect(run).toMatch(/^Not judged yet: .* It held on 1 of 1 other coins at 2x the fee \(HYPE held\); ETH and SOL could not be checked just now\.$/m)
  expect(run).not.toContain('Not passed')
  expect(Object.keys(d.tries()).sort()).toEqual(['BTC 1h', 'HYPE 1h'])
  d.src.busy = []
  await d.clock.advance(120_000)
  const again = await d.call('chart_workshop', { action: 'run', name: 'oi' })
  expect(again).toMatch(/^Passed the history checks: .* held on 3 of 3 other coins at 2x the fee /m)
})
