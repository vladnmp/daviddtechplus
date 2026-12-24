// The wider audit of 22 Dec 2026, the numbers part: the Workshop's marker with a stop, the words of the seen part and
// of the test picture, the short yardstick, the bench check when a source is busy, coins that could not be read, rules
// that can never be true, and typed Swarm rules that start with a number.

import type { On } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'

import type { Candle } from '../types'
import { dropLine, dropRange } from '../hooks/drawdown_mc'
import { markerPine } from '../hooks/export'
import { conditionSeries } from '../hooks/history'
import { acrossText, honestTest, parseTest, partResult, runTest, seededRandom, testText } from '../hooks/honest'
import type { CoinRow, TestResult, TestSpec } from '../hooks/honest'
import { LEARN } from '../hooks/learn'
import { SWARM_TOOL_NAME, TEST_TOOL_NAME, parseTestWords } from '../hooks/register'
import { runSwarm, splitRules, swarmText } from '../hooks/swarm'
import type { SwarmResult } from '../hooks/swarm'
import { testerSvg, textWidth } from '../hooks/tester'
import { BANNED_WORDS, cardText, forwardLine, markerOpens, verdictLine, verdictOf } from '../hooks/workshop'
import type { Run, Verdict } from '../hooks/workshop'
import { NOW, engine } from './fixtures'

const H = 3_600_000
const D = 24 * H
const WORKSHOP = 'mcp__lab-desk__chart_workshop'

/** A random walk with wicks, its last candle just closed. */
function walk(n: number, seed: number, step = H, drift = 0, vol = 0.008): Candle[] {
  const rand = seededRandom(seed)
  const g = () => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand())
  const out: Candle[] = []
  let p = 100
  for (let i = 0; i < n; i++) {
    const o = p
    p = o * Math.exp(drift + vol * g())
    out.push({ t: NOW - (n - i) * step, o, h: Math.max(o, p) * (1 + vol * Math.abs(g()) * 0.4), l: Math.min(o, p) * (1 - vol * Math.abs(g()) * 0.4), c: p, v: 1 })
  }
  return out
}

function spec(words: string): TestSpec {
  const t = parseTestWords(words)
  const s = t ? parseTest(t) : null
  if (!s || 'error' in s) throw new Error(words)
  return s
}

const tested = (words: string, c: readonly Candle[], tries = 1): TestResult => {
  const s = spec(words)
  return honestTest(s, { enter: s.enter.said, ...(s.exit ? { exit: s.exit.said } : {}) }, c, [], tries, { draws: 99 })
}

const rowsOf = (c: readonly Candle[], coin: string) => c.map(k => ({ t: k.t, T: k.t + H - 1, s: coin, i: '1h', o: String(k.o), c: String(k.c), h: String(k.h), l: String(k.l), v: '1', n: 1 }))

function memStore(on: On, start: Record<string, unknown> = {}): Map<string, unknown> {
  const m = new Map<string, unknown>(Object.entries(start))
  on('store.get', (_, e) => ({ value: m.get(e.key) }))
  on('store.set', (_, e) => (m.set(e.key, e.value), { value: undefined }))
  on('store.delete', (_, e) => (m.delete(e.key), { value: undefined }))
  on('store.keys', () => ({ value: [...m.keys()] }))
  return m
}

/** A data folder and a working folder in memory. */
function folders(on: On, start: Record<string, string> = {}): Map<string, string> {
  const m = new Map<string, string>(Object.entries(start))
  // On Windows the engine puts the drive before /data/.
  const key = (p: string) => p.replaceAll('\\', '/').replace(/^[A-Za-z]:(?=\/data\/)/, '')
  on('process.hookEnv', () => ({ value: { CLAUDE_PLUGIN_DATA: '/data/lab-desk' } }))
  on('fs.write', (_, e) => (m.set(key(e.path), e.text), { value: undefined }))
  on('fs.read', (_, e, next) => {
    const got = m.get(key(e.path))
    if (got !== undefined) return { value: got }
    if (key(e.path).startsWith('/data/')) throw new Error(`read ${e.path} failed: ENOENT`)
    return next(e)
  })
  return m
}

const fileOf = (m: Map<string, string>, end: string) => [...m.entries()].find(([k]) => k.endsWith(end))?.[1] ?? ''

/** Hourly funding rows from a time up to now, 500 a page, as fundingHistory answers. */
const hourly = (coin: string, from: number) => Array.from({ length: Math.min(500, Math.max(0, Math.ceil((NOW - from) / H))) }, (_, i) => ({ coin, fundingRate: '0.00002', premium: '0', time: Math.ceil(from / H) * H + i * H })).filter(x => x.time < NOW)

/** What a call answers, the clock moved on for its waits between two asks of a busy source. */
async function waited(clock: { advance: (ms: number) => Promise<unknown> }, call: Promise<{ result?: unknown }>): Promise<string> {
  let isDone = false
  const got = call.then(r => {
    isDone = true
    return String(r.result ?? '')
  })
  for (let k = 0; k < 200 && !isDone; k++) await clock.advance(500)
  return got
}

// ---- 3. The marker with a stop and a take profit.

/**
 * The marker's own Pine run candle by candle: the lines under "if barstate.isconfirmed" as they are written, with the
 * open and close conditions given. Where it opens and closes; `at`: a trade still running at the end.
 */
function pineMarks(code: string, s: TestSpec, c: readonly Candle[]): { opens: number[]; closes: number[]; at: number | null } {
  const lines = code.split('\n')
  const from = lines.indexOf('if barstate.isconfirmed') + 1
  const to = lines.findIndex((l, i) => i >= from && !l.startsWith('    '))
  const body = lines.slice(from, to).map(l => ({ deep: (l.length - l.trimStart().length) / 4, text: l.trim() }))
  const a = conditionSeries(s.enter, c)
  const b = s.exit ? conditionSeries(s.exit, c) : null
  const env: Record<string, number | boolean | null> = {}
  for (const l of lines) {
    const v = /^var (?:int|float) (\w+) = na$/.exec(l)
    if (v) env[v[1] as string] = null
  }
  const num = (x: string): number => {
    const m = /^([\w.]+) ([*+-]) (?:([\w.]+)|\((.+)\))$/.exec(x)
    if (m) {
      const [a, b] = [num(m[1] as string), num((m[3] ?? m[4]) as string)]
      return m[2] === '*' ? a * b : m[2] === '+' ? a + b : a - b
    }
    if (/^[\d.]+$/.test(x)) return Number(x)
    if (!(x in env)) throw new Error(`not in the marker: ${x}`)
    return typeof env[x] === 'number' ? (env[x] as number) : NaN
  }
  // A comparison with na is false in Pine, as with NaN here.
  const is = (x: string): boolean => {
    if (x.includes(' or ')) return x.split(' or ').some(is)
    if (x.includes(' and ')) return x.split(' and ').every(is)
    const na = /^na\((\w+)\)$/.exec(x)
    if (na) return env[na[1] as string] === null
    const m = /^(.+) (<=|>=) (.+)$/.exec(x)
    if (m) return m[2] === '<=' ? num(m[1] as string) <= num(m[3] as string) : num(m[1] as string) >= num(m[3] as string)
    return env[x] === true
  }
  const out = { opens: [] as number[], closes: [] as number[], at: null as number | null }
  c.forEach((k, i) => {
    Object.assign(env, { bar_index: i, close: k.c, high: k.h, low: k.l, opens_if: a[i] === true, closes_if: b?.[i] === true, opened: false, closed: false })
    // `open[d]`: the block at depth d runs; `taken[d]`: an if there already did.
    const open: boolean[] = [true, true]
    const taken: boolean[] = []
    for (const l of body) {
      const runs = open.slice(0, l.deep + 1).every(x => x)
      const m = /^(else )?if (.+)$/.exec(l.text)
      if (m) {
        const yes = runs && !(m[1] && taken[l.deep]) && is(m[2] as string)
        taken[l.deep] = (m[1] !== undefined && taken[l.deep] === true) || yes
        open[l.deep + 1] = yes
        open.length = l.deep + 2
        continue
      }
      if (!runs) continue
      const set = /^(\w+) := (.+)$/.exec(l.text)
      if (!set) throw new Error(`not read: ${l.text}`)
      const [, name = '', x = ''] = set
      env[name] = x === 'na' ? null : x === 'true' ? true : num(x)
    }
    if (env.opened === true) out.opens.push(i)
    if (env.closed === true) out.closes.push(i)
  })
  out.at = typeof env.opened_at === 'number' ? env.opened_at : null
  return out
}

const markerOf = (words: string) => {
  const s = spec(words)
  return markerPine({ ...s, name: 'dip', rule: words, coin: 'BTC', interval: '1h' })?.code ?? ''
}

test('3. the marker with a stop or a take profit opens and closes on the Lab test\'s own candles', () => {
  const rules = ['rsi < 40 exit rsi > 60 stop 3%', 'rsi < 40 exit rsi > 60 stop 2% take profit 4%', 'rsi > 60 exit rsi < 40 short stop 2% take profit 3%', 'ema 20 crosses above ema 50 hold 48 stop 2% take profit 4%', 'close > ema 50 hold 30 short take profit 1.5%', 'rsi < 40 exit rsi > 60']
  for (const words of rules) {
    const s = spec(words)
    const code = markerOf(words)
    let stopped = 0
    for (const seed of [1, 2, 3, 4]) {
      const c = walk(1500, seed)
      const lab = runTest(s, c, [])
      stopped += lab.filter(t => t.why).length
      const marks = pineMarks(code, s, c)
      // The Lab never opens on the last candle, and values a trade still running there at its close.
      expect(marks.opens.filter(i => i < c.length - 1)).toEqual(lab.map(t => t.i))
      expect(marks.closes).toEqual(lab.filter(t => !t.open).map(t => t.j))
      expect(markerOpens(s, c).filter(i => i < c.length - 1)).toEqual(lab.map(t => t.i))
    }
    expect(stopped > 0).toBe(s.stop !== undefined || s.take !== undefined)
  }
})

test('3. on whole prices too: a level that lands on a price that trades is reached in both or in neither', { timeoutMs: 20000 }, () => {
  const round = (c: readonly Candle[]) => c.map(k => ({ ...k, o: Math.round(k.o), h: Math.round(k.h), l: Math.round(k.l), c: Math.round(k.c) }))
  for (const words of ['rsi < 45 hold 24 stop 2% take profit 14%', 'close > open hold 40 stop 7%', 'rsi > 55 hold 24 short stop 14% take profit 7%']) {
    const s = spec(words)
    for (let seed = 1; seed <= 12; seed++) {
      const c = round(walk(1200, seed, H, 0, 0.02))
      const lab = runTest(s, c, [])
      const marks = pineMarks(markerOf(words), s, c)
      expect(marks.opens.filter(i => i < c.length - 1)).toEqual(lab.map(t => t.i))
      expect(marks.closes).toEqual(lab.filter(t => !t.open).map(t => t.j))
    }
  }
})

test('3. the marker\'s words say how the stop and take profit close it; a rule without them reads as before', () => {
  const code = markerOf('rsi < 40 exit rsi > 60 stop 2% take profit 4%')
  expect(code).toContain('// A candle that reaches the stop or the take profit closes the trade, as the Lab test fills them; the alert comes when that candle closes.')
  expect(code).toContain('            stop_at := close * (1 - 0.02)\n            take_at := close * (1 + 0.04)\n')
  expect(code).toContain('    else if low <= stop_at or high >= take_at or closes_if\n')
  const short = markerOf('rsi > 60 hold 12 short stop 2%')
  expect(short).toContain('// A candle that reaches the stop closes the trade, as the Lab test fills it; the alert comes when that candle closes.')
  expect(short).toContain('            stop_at := close * (1 + 0.02)\n')
  expect(short).toContain('    else if high >= stop_at or bar_index - opened_at >= 12\n')
  expect(short).not.toContain('take')
  expect(`${code}\n${short}`).not.toMatch(BANNED_WORDS)
  const plain = markerOf('rsi < 40 exit rsi > 60')
  expect(plain).not.toMatch(/stop|take|float/)
  expect(plain).toContain('// One trade at a time, read on closed candles, as the Lab test reads it.\n\nopens_if = ')
})

test('3. the Workshop writes the stop and take profit into marker.pine', { timeoutMs: 120_000 }, async ($, on) => {
  engine(on, { candles: coin => rowsOf(walk(900, 11), coin) })
  mock.clock(on, { now: NOW })
  memStore(on)
  const files = folders(on)
  await $.session.start({ cwd: '/work', surface: 'terminal', isInteractive: true })
  const call = async (input: Record<string, unknown>) => String((await $.tool.call({ tool: WORKSHOP, ...input } as never)).result ?? '')
  await call({ action: 'card', name: 'dip', rule: 'rsi < 40 exit rsi > 60 stop 2% take profit 4%', coin: 'BTC', interval: '1h', deep: false })
  await call({ action: 'run', name: 'dip' })
  const code = fileOf(files, 'workshop/dip/marker.pine')
  expect(code).toMatch(/^\/\/ The tested rule \(long\): .* stop 2% take profit 4%/m)
  expect(code).toContain('low <= stop_at or high >= take_at or')
})

// ---- 4 and 23. The test picture.

test('4. the picture\'s grey line counts the tries as the reply does', () => {
  const base = tested('close > open hold 3', walk(3000, 3))
  const luck = { p: 0.2, survives: false, family: 1, draws: 99, block: 5, isLowPower: false }
  const say = (o: Partial<TestResult>, name = 'BTC', interval = '4h') => testerSvg({ result: { ...base, ...o }, candles: walk(3000, 3), name, interval, at: NOW })
  // 41 tries, 40 of them a Swarm that stayed on the seen part.
  expect(say({ luck, tries: 41 })).toContain('>Judged on its own, 41 tries on BTC 4h so far. Fees ')
  expect(say({ luck, tries: 41 })).not.toContain('The first rule')
  // Earlier tries that could not be run again.
  expect(say({ luck, tries: 13, older: 12 })).toContain('>Judged on its own: earlier tries on BTC 4h could not be run again. Fees ')
  // 42 tries, one earlier test: only the two of them saw this part.
  expect(say({ luck: { ...luck, family: 2 }, tries: 42 })).toContain('>Judged with the 2 tries on BTC 4h that saw this part, 42 in all. Fees ')
  expect(say({ luck: { ...luck, family: 3 }, tries: 3 })).toContain('>Judged with all 3 tries on BTC 4h. Fees ')
  expect(say({ luck, tries: 1 })).toContain('>The first rule tried on BTC 4h. Fees ')
  // Tries on the coin's other timeframes too (1.5.7): the sum the luck line ends with.
  expect(say({ luck: { ...luck, family: 3, away: 6 }, tries: 3, coinTries: 9 })).toContain('>Try 9 on BTC (3 on 4h, 6 on other timeframes). Fees ')
  // The longest of them stay inside the picture (24 px each side of 720).
  for (const o of [{ luck: { ...luck, family: 120 }, tries: 1200, fundingFrom: NOW }, { luck, tries: 1200, older: 120, fundingFrom: NOW }, { luck, tries: 1200, coinTries: 12_000, fundingFrom: NOW }] as Partial<TestResult>[]) {
    const line = />((?:Judged|Try) [^<]*)</.exec(say(o, 'S&P 500', '15m'))?.[1]?.replace(/&amp;/g, '&') ?? ''
    expect(line).toMatch(/funding counted\.$/)
    expect(textWidth(line, 12)).toBeLessThanOrEqual(672)
  }
})

test('23. the picture\'s dates carry their year when the unseen part spans two', () => {
  const sub = (c: readonly Candle[], interval: string) => />([\d,]+ trades? · [^<]*)</.exec(testerSvg({ result: tested('close > open hold 3', c), candles: c, name: 'BTC', interval, at: NOW }))?.[1] ?? ''
  // 1d: 2,600 candles, the last 780 unseen.
  expect(sub(walk(2600, 5, D), '1d')).toMatch(/^\d+ trades · 26 Sep 2024 to 15 Nov 2026$/)
  // 4h: 5,000 candles stay inside a year, as before.
  expect(sub(walk(5000, 5, 4 * H), '4h')).toMatch(/^\d+ trades · 11 Mar to 16 Nov$/)
})

// ---- 5, 27, 28. The words of the replies.

test('5. the seen part\'s last trade is cut where that part ends, never "still open" at the latest close', () => {
  let cut = 0
  let open = 0
  for (let seed = 1; seed <= 30; seed++) {
    const r = tested('rsi < 40 hold 24', walk(1500, seed))
    const lines = testText(r, 'BTC', '1h', 0).split('\n')
    const seen = lines.find(l => l.startsWith('Seen (first 70%)')) ?? ''
    const unseen = lines.find(l => l.startsWith('Unseen (last 30%')) ?? ''
    expect(seen).not.toMatch(/still open|latest close/)
    expect(seen.includes(' (the last one cut where the seen part ends, valued there)')).toBe(r.seen.trades.some(t => t.open))
    expect(unseen.includes(' (the last still open, valued at the latest close)')).toBe(r.unseen.trades.some(t => t.open))
    expect(unseen).not.toContain('cut where')
    if (r.seen.trades.some(t => t.open)) cut++
    if (r.unseen.trades.some(t => t.open)) open++
  }
  expect(cut).toBeGreaterThan(3)
  expect(open).toBeGreaterThan(3)
})

test('27. the deepest drop says it is counted at trade closes: the reply, the Swarm, the picture and the drop range', () => {
  const c = walk(3000, 3)
  const r = tested('close > open hold 3', c)
  const said = testText(r, 'BTC', '1h', 0)
  expect(said).toMatch(/^Unseen .* deepest drop -\d+\.\d%, counted at trade closes \(just holding: /m)
  expect(said).toMatch(/^Seen .* deepest drop -\d+\.\d%, counted at trade closes \(just holding: /m)
  const svg = testerSvg({ result: r, candles: c, name: 'BTC', interval: '1h', at: NOW })
  // Beside the fourth fact's name, ending inside the picture (696 of its 720 px).
  const at = /<text x="([\d.]+)" y="([\d.]+)" font-size="12" fill="[^"]+">at trade closes<\/text>/.exec(svg)
  const name = /<text x="([\d.]+)" y="([\d.]+)" font-size="12" fill="[^"]+">Deepest drop<\/text>/.exec(svg)
  expect(at?.[2]).toBe(name?.[2])
  expect(Number(at?.[1])).toBeGreaterThan(Number(name?.[1]) + textWidth('Deepest drop', 12))
  expect(Number(at?.[1]) + textWidth('at trade closes', 12)).toBeLessThanOrEqual(696)
  const range = dropRange(r.unseen.trades.map(t => t.ret))
  expect(range ? dropLine(range) : '').toMatch(/ at the deepest, counted at trade closes[;.]/)
  const swarm = swarmText(runSwarm([spec('close > open hold 3'), spec('rsi < 40 hold 5')], c, [], 99), 'BTC', '1h', 'Hyperliquid', [])
  expect(swarm).toMatch(/^Best on the seen part \(just holding: [+-][\d.]+%; .*; drops counted at trade closes\):$/m)
  // A rule that beats luck, so the unseen part is opened: its heading says it as well.
  const held = c.map((k, i) => (i % 9 === 4 ? { ...k, o: k.c * 0.99, l: Math.min(k.l, k.c * 0.99) } : i % 9 === 3 ? { ...k, o: k.c * 1.01, h: Math.max(k.h, k.c * 1.01), v: 9 } : { ...k, v: 1 }))
  for (let i = 1; i < held.length; i++) if (i % 9 === 4) for (let j = i; j < held.length; j++) held[j] = { ...(held[j] as Candle), o: (held[j] as Candle).o * 1.004, h: (held[j] as Candle).h * 1.004, l: (held[j] as Candle).l * 1.004, c: (held[j] as Candle).c * 1.004 }
  const opened = swarmText(runSwarm([spec('volume > 5 hold 1 fee 0'), spec('rsi < 40 hold 5')], held, [], 99), 'BTC', '1h', 'Hyperliquid', [])
  expect(opened).toMatch(/^Unseen part, opened for the \d strongest that beat luck \(the part that counts; drops at trade closes\):$/m)
})

test('28. a test across coins names the stop and the take profit, as the test on one coin does', () => {
  const row = (coin: string, words: string, seed: number): CoinRow => ({ coin, r: tested(words, walk(1500, seed)) })
  const words = 'rsi < 35 hold 24 stop 2% take profit 3%'
  const across = acrossText([row('BTC', words, 1), row('ETH', words, 2)], '1h')
  expect(across.split('\n')[0]).toMatch(/^Test across 2 coins on 1h: long, enter when rsi < 35, exit after 24 candles, stop 2%, take profit 3%\. Fee 0\.045% a side and each coin's real funding\. /)
  expect(testText(tested(words, walk(1500, 1)), 'BTC', '1h', 0)).toContain('exit after 24 candles, stop 2%, take profit 3%. Fee ')
  expect(acrossText([row('BTC', 'rsi < 35 hold 24', 1)], '1h').split('\n')[0]).toContain('exit after 24 candles. Fee ')
})

// ---- 26. The short yardstick.

test('26. just staying short ends at -100%, as one short over the same stretch does', () => {
  // Up 6 times over in all: the price triples and more in both parts.
  const c = walk(1500, 7, D, 0.0035, 0.02)
  const s = spec('close > 0 hold 1000 short fee 0')
  const all = runTest({ ...s, hold: null, exit: spec('rsi < 30 exit close < 0').exit }, c, [])
  const whole = partResult(all, c, 1, c.length, 'short')
  expect((c.at(-1)?.c ?? 0) / (c[1]?.c ?? 1)).toBeGreaterThan(3)
  expect(all).toHaveLength(1)
  // The rule is one short from the first candle to the last, so its own total is the yardstick.
  expect(whole.total).toBe(-1)
  expect(whole.hold).toBe(whole.total)
  const r = tested('rsi > 70 hold 12 short', c)
  const said = testText(r, 'SOL', '1d', 0)
  expect(said).toMatch(/^Unseen .*\(just staying short: -100\.0%\)\.$/m)
  expect(said).toMatch(/^Seen .*\(just staying short: -100\.0%\)\.$/m)
  const svg = testerSvg({ result: r, candles: c, name: 'SOL', interval: '1d', at: NOW })
  expect(svg).toContain('>−100.0%<')
  expect(svg).toContain('>Short −100%<')
  expect(svg).not.toMatch(/>(?:Short )?−[1-9][\d,]{3,}(?:\.\d)?%</)
  // The bench, and a short that did not double: as before.
  const row = { name: 'top', words: 'rsi > 70 hold 6 short', coin: 'SOL', interval: '1d', deep: false, since: 0 }
  const rets = Array.from({ length: 32 }, () => 0.001)
  expect(forwardLine(row, rets, 7.4)).toMatch(/\(just staying short: -100\.0%\)\.$/)
  expect(forwardLine(row, rets, -0.3)).toMatch(/\(just staying short: \+30\.0%\)\.$/)
  const calm = walk(1500, 9)
  const [a, b] = [calm[0] as Candle, calm.at(-1) as Candle]
  expect(partResult([], calm, 0, calm.length, 'short').hold).toBe(-(b.c / a.c - 1))
})

test('26. a Swarm of short rules still says what just holding made', () => {
  const c = walk(1500, 7, D, 0.0035, 0.02)
  const x = runSwarm([spec('rsi > 70 hold 10 short'), spec('close < open hold 2 short')], c, [], 99)
  const cut = Math.floor(c.length * 0.7)
  const made = (c[cut - 1]?.c ?? 0) / (c[x.warm]?.c ?? 1) - 1
  expect(made).toBeGreaterThan(2)
  expect(swarmText(x, 'SOL', '1d', 'Hyperliquid', [])).toContain(`(just holding: +${(made * 100).toFixed(1)}%;`)
})

// ---- 29. Typed Swarm rules.

test('29. a Swarm rule that starts with a number keeps it; list marks still go', () => {
  expect(splitRules('2 * atr < high - low hold 5; rsi < 30 hold 6; 1.5 * ema 50 < close hold 4')).toEqual(['2 * atr < high - low hold 5', 'rsi < 30 hold 6', '1.5 * ema 50 < close hold 4'])
  expect(splitRules('1. 2 * atr < high - low hold 5\n2) 1.5 * ema 50 < close hold 4\n- 30 > rsi hold 6\n3. rsi < 25 hold 6')).toEqual(['2 * atr < high - low hold 5', '1.5 * ema 50 < close hold 4', '30 > rsi hold 6', 'rsi < 25 hold 6'])
  expect(splitRules('1.rsi < 30\n2)rsi < 25\n* rsi < 20\n•rsi < 15')).toEqual(['rsi < 30', 'rsi < 25', 'rsi < 20', 'rsi < 15'])
  // Numbered in other ways, as before: "1.)", "1).", and a bare or dashed number when they count up from 1.
  for (const list of ['1.) rsi < 30 hold 5\n2.) rsi < 25 hold 5', '1). rsi < 30 hold 5\n2). rsi < 25 hold 5', '1 rsi < 30 hold 5; 2 rsi < 25 hold 5', '1 - rsi < 30 hold 5\n2 - rsi < 25 hold 5', '1-rsi < 30 hold 5\n2-rsi < 25 hold 5']) expect(splitRules(list)).toEqual(['rsi < 30 hold 5', 'rsi < 25 hold 5'])
  expect(splitRules('1 - close / open > 0.01 hold 5; rsi < 30 hold 5')).toEqual(['1 - close / open > 0.01 hold 5', 'rsi < 30 hold 5'])
  expect(splitRules('1 - close / open > 0.01 hold 5; 1 - close / open > 0.02 hold 5')).toEqual(['1 - close / open > 0.01 hold 5', '1 - close / open > 0.02 hold 5'])
  // A dash straight before a word is a list mark when every rule has one, else a minus.
  expect(splitRules('-rsi < 30 hold 5\n-rsi < 25 hold 5')).toEqual(['rsi < 30 hold 5', 'rsi < 25 hold 5'])
  expect(splitRules('-ta.roc(close, 10) > 5 hold 5; rsi < 25 hold 5')).toEqual(['-ta.roc(close, 10) > 5 hold 5', 'rsi < 25 hold 5'])
})

// ---- 24. Coins that could not be read.

const part = (n: number, avg: number) => ({ n, winShare: 0.55, avg, total: avg * n, maxDrawdown: -0.05, hold: 0, tStat: 2, trades: [] })
const HOME = { rows: [{ spec: spec('rsi < 30 hold 12'), words: 'rsi < 30 hold 12 fee 0.045', seen: part(60, 0.003), t: 2, p: 0.01, survives: true }], unseenP: { p: 0.01, held: true, best: 'rsi < 30 hold 12 fee 0.045', n: 40, avg: 0.002, earlier: 0 }, few: 0 } as unknown as SwarmResult
const runOf = (verdict: Verdict): Run => ({ name: 'dip', rule: 'rsi < 30 hold 12', coin: 'SOL', interval: '4h', side: 'long', venue: 'Binance', fee: 0.0005, from: NOW - 900 * D, to: NOW, versions: 17, few: 0, verdict, isRule: true, luck: [], mood: null, cases: 140, pinned: 0, marker: null, aid: '', since: NOW, tries: { total: 57, resets: 0 }, version: 'Lab desk', judging: '', folder: 'workshop/dip' })
const BUSY = 'Hyperliquid was busy and its funding could not all be read; ask again in a minute'
const said = (rows: (boolean | string)[]) => {
  const names = ['BTC', 'ETH', 'XRP', 'DOGE']
  const run = runOf(verdictOf(HOME, rows.map((x, i) => (typeof x === 'string' ? { coin: names[i], r: null, note: x } : { coin: names[i], r: { unseen: part(40, x ? 0.002 : -0.001), luck: { survives: x } } })) as never))
  return { verdict: verdictLine(run), next: cardText(run, '/lab-workshop check').split('\n').at(-1) ?? '' }
}

test('24. coins that could not be read now are not coins where the rule failed: not judged yet, while they can still decide', () => {
  const none = said([BUSY, BUSY, BUSY, BUSY])
  expect(none.verdict).toBe('Not judged yet: your rule beat luck on SOL and held on the unseen part, but the other coins could not be checked just now.')
  expect(none.next).toMatch(/^Next: say go again later and the other coins decide it/)
  const half = said([true, BUSY, true, 'could not read its history just now'])
  expect(half.verdict).toBe('Not judged yet: your rule beat luck on SOL and held on the unseen part. It held on 2 of 2 other coins at 2x the fee (BTC held, XRP held); ETH and DOGE could not be checked just now.')
  expect(half.next).toMatch(/^Next: say go again later and the other coins decide it/)
  expect(said([true, BUSY, false, true]).verdict).toMatch(/^Not judged yet: .* It held on 2 of 3 other coins at 2x the fee \(BTC held, XRP lost on the unseen part, DOGE held\); ETH could not be checked just now\.$/)
  // Not enough of them left to reach three, or a reason that will not pass: the answer stands.
  expect(said([true, BUSY, false, false]).verdict).toMatch(/^Not passed: /)
  expect(said([true, true, 'only 120 closed candles, too few (200 needed)', false]).verdict).toMatch(/^Not passed: /)
  expect(said([true, true, true, BUSY]).verdict).toMatch(/^Passed the history checks: /)
  // "One coin only" is said only when no other coin held.
  expect(said([false, false, false, false]).verdict).toMatch(/; what holds on one coin only is usually luck\.$/)
  expect(said([true, true, false, false]).verdict).toMatch(/^Not passed: your rule held on SOL, but on only 2 of 4 other coins at 2x the fee \([^)]*\)\.$/)
})

test('24. a Workshop run with one coin busy waits for it; go again, and the coin decides', { timeoutMs: 180_000 }, async ($, on) => {
  // A candle up more than 0.5% is followed by a push the same way, on every coin.
  const pushed = (coin: string) => {
    const rand = seededRandom([...coin].reduce((a, ch) => a * 31 + ch.charCodeAt(0), 7) % 1000)
    const out: Candle[] = []
    let p = 100
    let last = 0
    for (let i = 0; i < 2500; i++) {
      const o = p
      last = 0.008 * Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand()) + (last > 0.005 ? 0.006 : 0)
      p *= 1 + last
      out.push({ t: NOW - (2500 - i) * H, o, h: Math.max(o, p), l: Math.min(o, p), c: p, v: 1 })
    }
    return out
  }
  let isBusy = true
  engine(on, { candles: coin => rowsOf(pushed(coin), coin), funding: (coin, from) => (coin === 'HYPE' && isBusy ? null : hourly(coin, from)) })
  const clock = mock.clock(on, { now: NOW })
  memStore(on)
  const files = folders(on)
  await $.session.start({ cwd: '/work', surface: 'terminal', isInteractive: true })
  const call = (input: Record<string, unknown>) => waited(clock, $.tool.call({ tool: WORKSHOP, ...input } as never))
  await call({ action: 'card', name: 'push', rule: 'ta.roc(close, 1) > 0.5 hold 1', coin: 'BTC', interval: '1h', deep: false })
  const wait = await call({ action: 'run', name: 'push' })
  expect(wait).toMatch(/^Not judged yet: your rule beat luck on BTC and held on the unseen part\. It held on 2 of 2 other coins at 2x the fee \(ETH held, SOL held\); HYPE could not be checked just now\.$/m)
  expect(wait).toMatch(/^After this: say go again later and the other coins decide it \(the same versions add no tries\)/m)
  expect(fileOf(files, 'workshop/push/card.svg')).toContain('Not judged yet')
  isBusy = false
  const done = await call({ action: 'run', name: 'push' })
  expect(done).toMatch(/^Passed the history checks: .* held on 3 of 3 other coins at 2x the fee \(ETH held, SOL held, HYPE held\)/m)
  const tries = (text: string) => /^Tries on BTC, all intervals: (\d+)/m.exec(text)?.[1]
  expect(tries(done)).toBe(tries(wait))
})

// ---- 15 and 25. The bench check.

const benchFile = (rows: Record<string, unknown>[]) => ({ '/data/lab-desk/workshop/bench.json': JSON.stringify(rows.map(r => ({ coin: 'BTC', interval: '1h', deep: false, since: NOW - 40 * D, ...r }))) })
const vixCsv = `observation_date,VIXCLS\n${Array.from({ length: 700 }, (_, i) => `${new Date(NOW - (700 - i) * D).toISOString().slice(0, 10)},22`).join('\n')}`

for (const isUp of [false, true])
  test(`15. the bench check with its sources ${isUp ? 'up scores every rule' : 'busy scores none of them and says why'}`, { timeoutMs: 60_000 }, async ($, on) => {
    engine(on, { candles: coin => rowsOf(walk(3000, 21), coin), funding: (coin, from) => (isUp || coin === 'BTC' ? hourly(coin, from) : null), get: url => (/fred/i.test(url) && isUp ? { status: 200, text: vixCsv } : { status: 503, text: 'busy' }) })
    const clock = mock.clock(on, { now: NOW })
    memStore(on)
    folders(on, benchFile([{ name: 'vix-rule', words: 'vix > 18 and rsi < 45 hold 4' }, { name: 'paid-rule', words: 'rsi < 45 hold 4', coin: 'ETH' }, { name: 'plain', words: 'rsi < 45 hold 4' }]))
    await $.session.start({ cwd: '/work', surface: 'terminal', isInteractive: true })
    const text = await waited(clock, $.tool.call({ tool: WORKSHOP, action: 'check' } as never))
    const line = (name: string) => text.split('\n').find(l => l.startsWith(`· ${name}`)) ?? ''
    expect(line('plain')).toMatch(/: \d+ forward trades, \d+% won/)
    if (isUp) {
      expect(line('vix-rule')).toMatch(/: \d+ forward trades, \d+% won/)
      expect(line('paid-rule')).toMatch(/: \d+ forward trades, \d+% won/)
      expect(text).toMatch(/^Market data: .*FRED \(VIX\)/m)
      expect(text).toMatch(/^Next: \/lab-workshop check again in a week$/m)
      return
    }
    expect(line('vix-rule')).toBe('· vix-rule: not scored now, as VIX (FRED was busy) could not be read.')
    expect(line('paid-rule')).toBe('· paid-rule: not scored now, as Hyperliquid was busy and not all its funding could be read.')
    // A source that was not read is not named as one.
    expect(text).not.toMatch(/FRED \(VIX\)/)
    expect(text).toMatch(/^\/lab-workshop forget <name> takes one off\.\nNext: \/lab-workshop check again in a minute$/m)
  })

test('15. an older copy of VIX on the PC is not taken for today\'s when its source does not answer', { timeoutMs: 60_000 }, async ($, on) => {
  let isUp = true
  engine(on, { candles: coin => rowsOf(walk(3000, 21), coin), funding: hourly, get: url => (/fred/i.test(url) && isUp ? { status: 200, text: vixCsv.split('\n').slice(0, -25).join('\n') } : { status: 503, text: 'busy' }) })
  const clock = mock.clock(on, { now: NOW - 25 * D })
  memStore(on)
  folders(on, benchFile([{ name: 'vix-rule', words: 'vix > 18 and rsi < 45 hold 4' }, { name: 'plain', words: 'rsi < 45 hold 4' }]))
  await $.session.start({ cwd: '/work', surface: 'terminal', isInteractive: true })
  const check = () => waited(clock, $.tool.call({ tool: WORKSHOP, action: 'check' } as never))
  expect(await check()).toMatch(/^· vix-rule \(/m)
  isUp = false
  await clock.advance(25 * D)
  const text = await check()
  expect(text).toContain('· vix-rule: not scored now, as VIX (FRED was busy) could not be read.')
  expect(text).toMatch(/^· plain \(.*: \d+ forward trades, \d+% won/m)
})

test('15. yesterday\'s copy of DVOL or open interest is not taken for today\'s when its source does not answer', { timeoutMs: 60_000 }, async ($, on) => {
  const points = JSON.stringify(Array.from({ length: 3000 }, (_, i) => [NOW - D - (3000 - i) * H, 60 + (i % 7)]))
  engine(on, { candles: coin => rowsOf(walk(3000, 21), coin), funding: hourly, get: () => ({ status: 503, text: 'busy' }) })
  const clock = mock.clock(on, { now: NOW })
  memStore(on)
  const files = folders(on, { ...benchFile([{ name: 'fear', words: 'dvol > 50 and rsi < 45 hold 4' }, { name: 'crowd', words: 'oi > 50 and rsi < 45 hold 4' }, { name: 'plain', words: 'rsi < 45 hold 4' }]), '/data/lab-desk/deep/dvol_BTC.json': points, '/data/lab-desk/deep/BTCUSDT_oi_1h.json': points })
  on('fs.stat', (_, e, next) => (files.has(e.path.replaceAll('\\', '/').replace(/^[A-Za-z]:(?=\/data\/)/, '')) ? { value: { kind: 'file', size: 1, mtimeMs: NOW - D } } : next(e)) as never)
  await $.session.start({ cwd: '/work', surface: 'terminal', isInteractive: true })
  const text = await waited(clock, $.tool.call({ tool: WORKSHOP, action: 'check' } as never))
  expect(text).toContain('· fear: not scored now, as DVOL (Deribit was busy) could not be read.')
  expect(text).toContain('· crowd: not scored now, as open interest (Bybit was busy) could not be read.')
  expect(text).toMatch(/^· plain \(.*: \d+ forward trades, \d+% won/m)
  expect(text).not.toMatch(/^Market data: .*(?:Bybit|Deribit)/m)
})

test('15. VIX over a long weekend: the copy FRED gave today is today\'s, however old its last trading day', { timeoutMs: 60_000 }, async ($, on) => {
  // Friday 25 December 2026 has no VIX; Monday's comes on Tuesday the 29th at about 14:40 UTC. Asked at 14:00, and again 11 hours later.
  const at = Date.UTC(2026, 11, 29, 14)
  const days = Array.from({ length: 400 }, (_, i) => Date.UTC(2026, 11, 24) - (399 - i) * D).filter(t => ![0, 6].includes(new Date(t).getUTCDay()))
  engine(on, { candles: coin => rowsOf(walk(3000, 21).map(k => ({ ...k, t: k.t + at - NOW })), coin), funding: hourly, get: url => (/fred/i.test(url) ? { status: 200, text: `observation_date,VIXCLS\n${days.map(t => `${new Date(t).toISOString().slice(0, 10)},22`).join('\n')}` } : { status: 503, text: 'busy' }) })
  const clock = mock.clock(on, { now: at })
  memStore(on)
  folders(on, benchFile([{ name: 'vix-rule', words: 'vix > 18 and rsi < 45 hold 4', since: at - 40 * D }]))
  await $.session.start({ cwd: '/work', surface: 'terminal', isInteractive: true })
  const check = () => waited(clock, $.tool.call({ tool: WORKSHOP, action: 'check' } as never))
  expect(await check()).toMatch(/^· vix-rule \(.*: \d+ forward trades, \d+% won/m)
  await clock.advance(11 * H)
  const text = await check()
  expect(text).not.toContain('was busy')
  expect(text).toMatch(/^· vix-rule \(.*: \d+ forward trades, \d+% won/m)
})

test('25. a short rule with a stop on the bench is set against staying short', { timeoutMs: 60_000 }, async ($, on) => {
  engine(on, { candles: coin => rowsOf(walk(3000, 22), coin), funding: hourly })
  mock.clock(on, { now: NOW })
  memStore(on)
  folders(on, benchFile([{ name: 'top', words: 'rsi > 55 hold 4 short stop 4% take profit 9%' }, { name: 'top-fee', words: 'rsi > 55 hold 4 short stop 4% fee 0.03' }, { name: 'dip', words: 'rsi < 45 hold 4 stop 4%' }]))
  await $.session.start({ cwd: '/work', surface: 'terminal', isInteractive: true })
  const text = String((await $.tool.call({ tool: WORKSHOP, action: 'check' } as never)).result ?? '')
  const line = (name: string) => text.split('\n').find(l => l.startsWith(`· ${name} `)) ?? ''
  const held = /\(just holding: ([+-])([\d.]+)%\)\.$/.exec(line('dip'))
  expect(held?.[1]).toMatch(/^[+-]$/)
  const other = held?.[1] === '+' ? '-' : '+'
  for (const name of ['top', 'top-fee']) expect(line(name)).toContain(`(just staying short: ${other}${held?.[2]}%).`)
  // The words alone say the side too.
  const row = { name: 'top', coin: 'SOL', interval: '1h', deep: false, since: 0 }
  for (const words of ['rsi > 70 hold 6 short stop 4%', 'rsi > 70 hold 6 short take profit 9% fee 0.02', 'rsi > 70 hold 6 short stop 2.5% take profit 9% fee 0.02']) expect(forwardLine({ ...row, words }, Array.from({ length: 32 }, () => 0.001), 0.2)).toMatch(/\(just staying short: -20\.0%\)\.$/)
})

// ---- 21. Rules that can never be true.

const NEVER: [string, string, string][] = [
  ['close > highest(high, 20)', 'close > ta.highest(high, 20) can never be true, as the last 20 candles include this one', 'high >= ta.highest(high, 20)'],
  ['close crosses above ta.highest(high, 55)', 'close crosses above ta.highest(high, 55) can never be true, as the last 55 candles include this one', 'high >= ta.highest(high, 55)'],
  ['rsi < 60 and close > ta.highest(close, 20)', 'close > ta.highest(close, 20) can never be true, as the last 20 candles include this one', 'close >= ta.highest(close, 20)'],
  ['ta.highest(high, 20) < close', 'ta.highest(high, 20) < close can never be true, as the last 20 candles include this one', 'high >= ta.highest(high, 20)'],
  ['close < ta.lowest(low, 20)', 'close < ta.lowest(low, 20) can never be true, as the last 20 candles include this one', 'low <= ta.lowest(low, 20)'],
  ['close crosses below ta.lowest(close, 10)', 'close crosses below ta.lowest(close, 10) can never be true, as the last 10 candles include this one', 'close <= ta.lowest(close, 10)'],
]

test('21. a test on a rule that can never be true is answered before it runs, with a form that works, and counts no try', { timeoutMs: 60_000 }, async ($, on) => {
  engine(on, { candles: coin => rowsOf(walk(1500, 31), coin), funding: hourly })
  mock.clock(on, { now: NOW })
  const store = memStore(on)
  folders(on)
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  await $.session.start({ cwd: '/work', surface: 'terminal', isInteractive: true })
  const run = async (input: Record<string, unknown>) => String((await $.tool.call({ tool: TEST_TOOL_NAME, coin: 'BTC', interval: '1h', ...input } as never)).result ?? '')
  for (const [enter, why, works] of NEVER) {
    expect(await run({ enter, hold: 10 })).toBe(`Test: ${why}. Nothing ran, so no try is counted.\nNext: ask Claude "the same test with ${works} instead"`)
    // The form it names trades on the same candles.
    const c = walk(1500, 31)
    expect(runTest(spec(`${enter} hold 10`), c, [])).toHaveLength(0)
    expect(runTest(spec(`${works} hold 10`), c, []).length).toBeGreaterThan(5)
  }
  // The exit too: it would never close the trade.
  expect(await run({ enter: 'rsi < 40', exit: 'close < ta.lowest(low, 10)' })).toMatch(/^Test: close < ta\.lowest\(low, 10\) can never be true/)
  expect(await run({ enter: 'close > highest(high, 20)', hold: 10, coins: ['BTC', 'ETH'] })).toMatch(/^Test: close > ta\.highest\(high, 20\) can never be true/)
  for (const k of ['tries', 'triesTotal', 'ledger']) expect(store.get(k)).toBe(undefined)
  // Rules close to it that can be true run.
  for (const enter of ['close >= ta.highest(high, 20) * 0.999', 'close > ta.highest(high, 20) * 0.99', 'close > ta.highest(low, 20)', 'close < ta.highest(high, 20)', 'close > ta.lowest(low, 20)']) expect(await run({ enter, hold: 10 })).toMatch(/^Test: BTC 1h on Hyperliquid, long, enter when /)
  expect(Object.values(store.get('triesTotal') as Record<string, number>)).toEqual([5])
})

test('21. the Swarm leaves such a rule out and says why; the Workshop makes no card of it', { timeoutMs: 60_000 }, async ($, on) => {
  engine(on, { candles: coin => rowsOf(walk(1500, 32), coin), funding: hourly })
  mock.clock(on, { now: NOW })
  const store = memStore(on)
  const files = folders(on)
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  await $.session.start({ cwd: '/work', surface: 'terminal', isInteractive: true })
  const swarm = async (rules: string[]) => String((await $.tool.call({ tool: SWARM_TOOL_NAME, coin: 'BTC', interval: '1h', rules } as never)).result ?? '')
  const said = 'Left out: close > ta.highest(high, 20) can never be true, as the last 20 candles include this one; high >= ta.highest(high, 20) can.'
  const three = await swarm(['rsi < 30 hold 6', 'close > highest(high, 20) hold 6', 'rsi < 25 hold 6'])
  expect(three.split('\n')).toContain(said)
  expect(three).toMatch(/^Swarm: 2 rules on BTC 1h/)
  expect(three).not.toContain('not understood')
  expect(Object.values(store.get('triesTotal') as Record<string, number>)).toEqual([2])
  const two = await swarm(['rsi < 35 hold 6', 'close > highest(high, 20) hold 6'])
  expect(two).toBe(`Swarm: only 1 rule to run, 2 needed. ${said}\nNext: ask Claude "the same rules with high >= ta.highest(high, 20) instead"`)
  expect(Object.values(store.get('triesTotal') as Record<string, number>)).toEqual([2])
  // The same reason in more than one rule is said once.
  const more = await swarm(['rsi < 30 hold 7', 'rsi < 25 hold 7', 'close > highest(high, 20) hold 6', 'close > highest(high, 20) hold 12', 'close > highest(high, 20) hold 24 stop 2%'])
  expect(more.split('\n')).toContain(said)
  const card = String((await $.tool.call({ tool: WORKSHOP, action: 'card', name: 'break', rule: 'close > highest(high, 20) hold 10', coin: 'BTC', interval: '1h', deep: false } as never)).result ?? '')
  expect(card).toMatch(/^Workshop: close > ta\.highest\(high, 20\) can never be true, as the last 20 candles include this one, so no card was made\.\nNext: ask Claude "the same idea with high >= ta\.highest\(high, 20\) instead"$/)
  expect([...files.keys()].filter(k => k.includes('workshop/break'))).toEqual([])
})

test('21. a card kept from before with such a rule is not run: nothing counted, no result written', { timeoutMs: 60_000 }, async ($, on) => {
  engine(on, { candles: coin => rowsOf(walk(1500, 34), coin), funding: hourly })
  mock.clock(on, { now: NOW })
  const store = memStore(on)
  const files = folders(on, { '/data/lab-desk/workshop/cards.json': JSON.stringify({ break: { rule: 'close > ta.highest(high, 20) hold 10', idea: '', source: '', left: '', coin: 'BTC', interval: '1h', deep: false, at: NOW - 9 * D } }) })
  await $.session.start({ cwd: '/work', surface: 'terminal', isInteractive: true })
  const text = String((await $.tool.call({ tool: WORKSHOP, action: 'run', name: 'break' } as never)).result ?? '')
  expect(text).toBe('Workshop: close > ta.highest(high, 20) can never be true, as the last 20 candles include this one. Nothing ran, so no try is counted.\nNext: ask Claude "make the break card again with high >= ta.highest(high, 20) instead"')
  for (const k of ['tries', 'triesTotal', 'ledger']) expect(store.get(k)).toBe(undefined)
  expect([...files.keys()].filter(k => k.includes('workshop/break') || k.endsWith('bench.json'))).toEqual([])
})

test('21. such a rule already tried stays in the count as it was: no "could not be run again"', { timeoutMs: 60_000 }, async ($, on) => {
  engine(on, { candles: coin => rowsOf(walk(1500, 33), coin), funding: hourly })
  mock.clock(on, { now: NOW })
  memStore(on, { ledger: { 'BTC 1h': [{ w: 'close > highest(high, 20) hold 10 fee 0.045', u: 1 }] } })
  folders(on)
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  await $.session.start({ cwd: '/work', surface: 'terminal', isInteractive: true })
  const text = String((await $.tool.call({ tool: TEST_TOOL_NAME, coin: 'BTC', interval: '1h', enter: 'close > open', hold: 1 } as never)).result ?? '')
  expect(text).toMatch(/^Test: BTC 1h on Hyperliquid/)
  expect(text).not.toContain('could not be run again')
})

test('21. the Donchian card: the lines include the candle itself, so a close is read against the candle before', () => {
  expect(LEARN.donchian.reads).toBe('The highest high and lowest low of the last candles, this one included, so a new high or low moves the line with it. A close past the line of the candle before is a break out of the recent range.')
})
