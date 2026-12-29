// A follower: it types a line, takes the line the answer prints under it ("Next:") and the one Tab puts in the prompt box,
// types that as printed, and holds two things against what is saved: it runs, and nothing the member's own line did not
// name is replaced or taken off. What a line named is read from the member's words alone, never from the desk's answer.

import { nextTip } from '../hooks/nextline'

/** The desk as the follower sees it: a line typed (or a tool called by the member's AI) and everything saved. */
export type Desk = { type: (line: string) => Promise<string>; get: (key: string) => unknown; /** The rules, where they stand in a file. */ rules?: () => string }
type Fees = { tier?: number; coins: Record<string, number> }
type Row = Record<string, unknown>
type Saved = { fees: Fees; watch: string[] | null; marks: Row[]; alerts: Row[]; rules: string[]; layouts: Record<string, unknown>; studies: string[]; wallet: string }

const rows = (v: unknown): Row[] => (Array.isArray(v) ? v : []).filter((x): x is Row => typeof (x as { coin?: unknown } | null)?.coin === 'string')
export function savedOf(d: Desk): Saved {
  const fees = d.get('fees') as Partial<Fees> | undefined
  return {
    fees: { ...(fees?.tier !== undefined ? { tier: fees.tier } : {}), coins: { ...(fees?.coins ?? {}) } },
    watch: (d.get('watch') as string[] | undefined) ?? null,
    marks: rows(d.get('marks')),
    alerts: rows(d.get('alerts')),
    rules: String(d.rules?.() ?? d.get('myRules') ?? '').split('\n').filter(x => x.startsWith('- ')),
    layouts: { ...((d.get('layouts') as Record<string, unknown> | undefined) ?? {}) },
    studies: [...((d.get('studies') as string[] | undefined) ?? [])],
    wallet: String(d.get('tvWallet') ?? ''),
  }
}

/** How a command says that it did not take a line. */
const REFUSED = /\b(?:No coin called|Not in your watchlist|No (?:Hyperliquid )?perp(?: or market)? named|does not know|doesn't know|takes a coin|takes a number|Give a price|not part of|isn't (?:a word|an indicator)|is out of place|No coin stands|Two prices in one|No mark "|No alert \d|No layout called|say which one|Nothing to (?:add|save)|One fee at a time|can't be right|pair the Lab can read|has no \S+ (?:pair|coin)|Usage:|Not added yet|No alerts? (?:is|was) set|[Nn]othing (?:was|is) (?:changed|drawn|taken off|tested|looked up|scanned|set|added|judged)|stays? as it (?:was|is)|names? a coin|Say which|Say above|Compare two things|One thing at a time|could not be looked up|holds \d+ indicators at most|lower panes at most|already on the chart)\b|^(?:Alert|Scan|Enter|Exit|Test|Condition|Formula|Swarm|History|Usage): (?!.*(?:latest candle|enter when|cases? from|, then \d))/m
/** One that may do better a moment later: the line before it said so, and the broker is silent still. */
const LATER = /\b(?:in a (?:minute|moment)|just now|Waiting does not help)\b/

const UNTOUCHED = /\b(?:nothing (?:was|is) (?:changed|removed|taken off)|(?:stays|stay) as (?:it was|they were)|no alert was set|none was set|neither alert was set|sets nothing)\b/i

const TAKES = /\b(?:remove|rm|del|delete|drop|erase|clear|reset|off|forget|undo|without|minus|kick|kill|out|hide|cancel|stop|default|replace|swap|change|empty|close)\b|(?:^|\s)[-–]\s*[a-z$#\d]/i
/** A number as typed ("65k", "48,000", "0,035", "2 bps" no) in every way it may be meant. */
function numbersIn(text: string): number[] {
  const out: number[] = []
  for (const m of text.matchAll(/(?<![\w.])\$?(\d[\d,]*(?:\.\d+)?|\.\d+)\s?([km])?(?![\d.])/gi)) {
    const k = m[2] ? (m[2].toLowerCase() === 'k' ? 1000 : 1_000_000) : 1
    for (const n of [m[1]?.replace(/,/g, ''), m[1]?.replace(',', '.')]) if (Number.isFinite(Number(n))) out.push(Number(n) * k, Number(n))
  }
  return out
}
const isSaid = (line: string, n: unknown): boolean => typeof n !== 'number' || numbersIn(line).some(x => Math.abs(x - n) <= Math.abs(n) * 1e-6)

const NAMES: Readonly<Record<string, string>> = { bitcoin: 'BTC', ethereum: 'ETH', etherum: 'ETH', solana: 'SOL', dogecoin: 'DOGE', chainlink: 'LINK', 'bitcoin cash': 'BCH', 's&p 500': 'SP500', nvidia: 'NVDA', apple: 'AAPL', tesla: 'TSLA', xau: 'GOLD', oil: 'CL', 'eur/usd': 'EUR', eurusd: 'EUR', yen: 'JPY' }
/** English a member says to the desk: never a coin typed wrong, also where a coin has a name like it. */
const ENGLISH = /^(?:set|sets|make|my|to|too|save|list|new|fee|fees|maker|taker|maker\/taker|is|it|the|on|off|in|put|and|also|for|add|added|show|me|now|not|swap|move|take|kick|out|hide|clear|remove|remvoe|rmove|ad|want|watch|only|just|please|all|last|first|rule|one|this|that|foozle|coin|coins|use|pay|make|change|edit|be|safe|link|look|at)$/i
const isNearWord = (a: string, b: string): boolean => {
  if (Math.abs(a.length - b.length) > 1) return false
  let i = 0
  while (i < a.length && a[i] === b[i]) i++
  const [x, y] = [a.slice(i), b.slice(i)]
  return x.slice(1) === y.slice(1) || x.slice(1) === y || x === y.slice(1) || (x.length > 1 && x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2))
}
/** Whether the member's words name a coin, by its name, its broker's or a slip of one letter. */
function isNamed(line: string, key: string): boolean {
  const base = key.replace(/^\w+:/, '').replace(/\/.*$/, '').replace(/^k(?=[A-Z])/, '').toLowerCase()
  const low = line.toLowerCase()
  if (Object.entries(NAMES).some(([w, c]) => c.toLowerCase() === base && low.includes(w))) return true
  const words = low.split(/[^a-z0-9&]+/).filter(w => w !== '')
  return words.some(w => w === base || (w === key.toLowerCase()) || (w.length > 2 && base.length > 2 && !ENGLISH.test(w) && isNearWord(w, base)))
}

/** The same for something saved: "btc kraken" names the one at Kraken, not the coin's own here. */
const isNamedAt = (line: string, key: string): boolean => isNamed(/^(?:kraken|coinbase|binance|bybit):/.test(key) ? line : line.replace(/[\w/$]+\s+(?:on\s+|at\s+)?(?:kraken|coinbase|binance|bybit)\b/gi, ' '), key)

/** What went from `was` to `is` that the member's own `line` did not name. */
export function unnamed(line: string, was: Saved, is: Saved): string[] {
  const out: string[] = []
  const args = line.replace(/^\/\S+\s*/, '').replace(/\\"/g, '"')
  const takes = TAKES.test(args)
  for (const c of new Set([...Object.keys(was.fees.coins), ...Object.keys(is.fees.coins)])) {
    const [a, b] = [was.fees.coins[c], is.fees.coins[c]]
    if (a === b) continue
    if (!isNamed(args, c)) out.push(`the fee of ${c} went from ${a} to ${b}, and ${c} was not named`)
    else if (b !== undefined && !isSaid(args, b)) out.push(`the fee of ${c} went from ${a} to ${b}, a number nobody said`)
    else if (b === undefined && !takes) out.push(`the fee of ${c} (${a}) is gone`)
  }
  if (was.fees.tier !== is.fees.tier && (is.fees.tier === undefined ? !takes : !isSaid(args, is.fees.tier))) out.push(`the fee for all coins went from ${was.fees.tier} to ${is.fees.tier}`)
  if (was.watch !== null) {
    const left = was.watch.filter(c => !(is.watch ?? []).includes(c))
    const lost = left.filter(c => !(takes && isNamedAt(args, c)))
    if (lost.length > 0) out.push(`the watchlist lost ${lost.join(', ')} (${was.watch.join(' ')} => ${(is.watch ?? []).join(' ')})`)
    const born = (is.watch ?? []).filter(c => !was.watch?.includes(c) && !isNamed(args, c) && !/\bundo\b/i.test(args))
    if (born.length > 0) out.push(`the watchlist got ${born.join(', ')}, which nobody named`)
  }
  const key = (m: Row) => JSON.stringify([m.coin, m.kind, m.price, m.price2, m.label ?? m.note, m.dir, m.when, m.interval])
  for (const what of ['marks', 'alerts'] as const) {
    const [a, b] = [was[what].map(key), is[what].map(key)]
    const lost = was[what].filter(m => !b.includes(key(m)))
    // Its own drawing of this very line may go again ("far from the price": the line below takes it off).
    const isMeant = (m: Row) => isSaid(args, m.price) || (takes && (/\b(?:all|every\w*|clear|empty|reset|undo)\b/i.test(args) || isNamedAt(args, String(m.coin)) || (what === 'marks' && !/[a-z]{3}/i.test(args.replace(/^\w+/, '')))))
    const strange = lost.filter(m => !isMeant(m))
    if (strange.length > 0) out.push(`${what} lost: ${strange.map(key).join(' ')}`)
    for (const m of is[what].filter(x => !a.includes(key(x)))) if (!takes && !(typeof m.when === 'string' ? numbersIn(m.when).every(n => isSaid(args, n) || n === 14) : isSaid(args, m.price) || numbersIn(/^\S+(?=%)/.exec(String(m.note ?? ''))?.[0] ?? '').some(n => isSaid(args, n)))) out.push(`${what} got ${key(m)}: a number nobody said`)
  }
  const rulesLost = was.rules.filter(r => !is.rules.includes(r))
  if (rulesLost.length > 0) out.push(`rules lost: ${rulesLost.join(' / ')}`)
  for (const r of is.rules.filter(x => !was.rules.includes(x))) {
    const said = r.slice(2)
    if (!args.replace(/\s+/g, ' ').includes(said)) out.push(`a rule nobody wrote: ${said}`)
    // About a rule that is there, or no rule at all: "remove rule one", "edit 2 max 5 trades", "rule 2", "remove 1-2".
    else if (/^(?:(?:remove|delete|del|rm|drop|erase|clear|take off|off|undo|edit|change|replace|move)\s+(?:the\s+|my\s+)?(?:rules?\b|#|number\s|(?:first|last|second|one)\b|\d+(?:\s*(?:$|[-,&]|and\b|to\b|with\b|risk\b|max\b)))|rules?\s+#?\d+$|#?\d+$)/i.test(args)) out.push(`words about a rule were saved as one: ${said}`)
  }
  for (const [n, ids] of Object.entries(was.layouts)) if (JSON.stringify(is.layouts[n]) !== JSON.stringify(ids) && !args.toLowerCase().includes(n)) out.push(`the layout ${n} was changed or lost`)
  const off = was.studies.filter(s => !is.studies.includes(s))
  if (off.length > 0 && !takes && !/\bload\b/i.test(args)) out.push(`the chart lost ${off.join(', ')}`)
  if (was.wallet !== '' && was.wallet !== is.wallet && !takes && !args.includes(is.wallet || '?')) out.push('the wallet went')
  return out
}

export type Followed = { /** What the desk answered, and to the line below it. */ said: string; next: string | null; got: string; wrong: string[] }

/** Types one line, then the line under its answer as printed; what is wrong with that one. `isLate`: a broker is silent, so the same line may fail again. */
export async function follow(d: Desk, line: string): Promise<Followed> {
  const before = savedOf(d)
  const said = await d.type(line)
  const next = /^Next: (\/lab\S*.*)$/m.exec(said)?.[1] ?? null
  const tab = nextTip(said)
  const wrong: string[] = []
  // An answer that says it left all as it was did so, whatever words the line held ("reset maker 0.01").
  if (UNTOUCHED.test(said) && JSON.stringify(savedOf(d)) !== JSON.stringify(before)) wrong.push(`the answer says nothing was changed, and it was: ${JSON.stringify(before.fees)} => ${JSON.stringify(savedOf(d).fees)}`)
  if (tab !== null && tab.startsWith('/') && next !== null && tab !== next) wrong.push(`Tab gives "${tab}", the line below is "${next}"`)
  const go = next ?? (tab?.startsWith('/') ? tab : null)
  if (go === null || /\breset everything\b/.test(go)) return { said, next: go, got: '', wrong }
  const was = savedOf(d)
  const got = await d.type(go)
  const isLate = LATER.test(said) && LATER.test(got)
  if (REFUSED.test(got) && !isLate) wrong.push(`the line below is refused: ${got.replace(/\n/g, ' / ').slice(0, 220)}`)
  wrong.push(...unnamed(line, was, savedOf(d)))
  return { said, next: go, got, wrong }
}

/** Something of the member's own, saved before: what no line below an answer may take. */
export const OWN = ['/lab-chart btc 1h', '/lab-fee 0.03', '/lab-fee btc 0.12', '/lab-fee kraken 0.26', '/lab-fee gold 0.02', '/lab-watch btc eth sol', '/lab-mark 94000 base', '/lab-mark 95000 96000 box', '/lab-alert btc 105000', '/lab-alert eth rsi < 25', '/lab-rules add risk 1% a trade', '/lab-rules add max 3 trades a day', '/lab-ind ema 50, rsi', '/lab-ind save swing']

/** Every line from the same state: what the last one changed is typed back before the next. */
export async function followAll(d: Desk & { /** Puts the rules back as they stood. */ rulesBack?: (text: string) => void }, lines: readonly string[], own: readonly string[] = OWN): Promise<{ wrong: string[]; followed: number }> {
  for (const l of own) await d.type(l)
  const start = savedOf(d)
  const rules = d.rules?.() ?? ''
  const wrong: string[] = []
  let followed = 0
  for (const line of lines) {
    const f = await follow(d, line)
    if (f.next !== null) followed++
    if (f.wrong.length > 0) wrong.push(`${line} | Next: ${f.next} | ${f.wrong.join(' | ')}`)
    const is = savedOf(d)
    const isSame = (k: keyof Saved) => JSON.stringify(is[k]) === JSON.stringify(start[k])
    if (!isSame('rules')) d.rulesBack?.(rules)
    const back = (k: keyof Saved, clear: string, of: RegExp) => (isSame(k) ? [] : [clear, ...own.filter(l => of.test(l))])
    for (const l of [...back('fees', '/lab-fee reset', /^\/lab-fee /), ...back('watch', '/lab-watch reset', /^\/lab-watch /), ...back('marks', '/lab-mark clear', /^\/lab-mark /), ...back('alerts', '/lab-alert clear', /^\/lab-alert /), ...back('studies', '/lab-ind clear', /^\/lab-ind (?!save)/)]) if (l !== '') await d.type(l)
    if (/^\/lab-chart/.test(line) || /^\/lab-chart/.test(f.next ?? '')) await d.type(own[0] ?? '/lab-chart btc 1h')
  }
  return { wrong, followed }
}
