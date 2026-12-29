// A random member at the watchlist, the drawings and the rules. Each line is made from what it means, so what must come of
// it is known without reading the line back: the desk is held against that, never against a second reader.

export type Random = () => number
export const random = (seed: number): Random => {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** The desk as the typist sees it: two windows on one store. */
export type Windows = {
  type: (win: number, line: string) => Promise<string>
  get: (key: string) => unknown
  /** Given where there is one window alone: now and then another one saves its own change, straight into the store. */
  put?: (key: string, value: unknown) => void
}
export type Run = { lines: number; wrong: string[]; /** How often each kind of line came, and how often it was not understood. */ seen: Record<string, number> }

const pick = <T,>(r: Random, xs: readonly T[]): T => xs[Math.floor(r() * xs.length)] as T
const some = <T,>(r: Random, xs: readonly T[], n: number): T[] => {
  const left = [...xs]
  return Array.from({ length: Math.min(n, left.length) }, () => left.splice(Math.floor(r() * left.length), 1)[0] as T)
}
const count = (run: Run, k: string) => (run.seen[k] = (run.seen[k] ?? 0) + 1)
const next = (said: string): string | null => /^Next: (\/lab\S*.*)$/m.exec(said)?.[1] ?? null
/** How a command says that it did not take a line. */
const REFUSED = /\b(?:No coin called|Not in your watchlist|No (?:Hyperliquid )?perp|does not know|takes a coin|takes a number|Give a price|not part of|isn't (?:a word|an indicator)|nothing was (?:drawn|taken off|changed|undone)|Not added yet|No coin stands|Nothing to undo|Two prices in one|No mark "|say which)\b/

const HYPER = ['hyperliquid']
/** Coins as members write them, and the entry each is. */
const COINS: readonly (readonly [string, string])[] = [
  ['btc', 'BTC'], ['BTC', 'BTC'], ['Btc', 'BTC'], ['bitcoin', 'BTC'], ['$btc', 'BTC'], ['eth', 'ETH'], ['ethereum', 'ETH'], ['ETH', 'ETH'], ['sol', 'SOL'], ['solana', 'SOL'], ['doge', 'DOGE'], ['dogecoin', 'DOGE'], ['xrp', 'XRP'], ['link', 'LINK'], ['chainlink', 'LINK'],
  ['avax', 'AVAX'], ['bch', 'BCH'], ['bitcoin cash', 'BCH'], ['near', 'NEAR'], ['NEAR', 'NEAR'], ['COIN', 'xyz:COIN'], ['$coin', 'xyz:COIN'], ['coin', 'xyz:COIN'], ['nvda', 'xyz:NVDA'], ['NVDA', 'xyz:NVDA'], ['TSLA', 'xyz:TSLA'], ['tsla', 'xyz:TSLA'], ['NOW', 'xyz:NOW'],
  ['gold', 'xyz:GOLD'], ['Gold', 'xyz:GOLD'], ['s&p 500', 'xyz:SP500'], ['sp500', 'xyz:SP500'], ['btc kraken', 'kraken:BTC/USD'], ['btc on kraken', 'kraken:BTC/USD'], ['eth/eur kraken', 'kraken:ETH/EUR'], ['sol coinbase', 'coinbase:SOL/USD'], ['eth binance', 'binance:ETH/USDT'], ['btc eur kraken', 'kraken:BTC/EUR'],
]
const baseOf = (key: string) => key.replace(/^\w+:/, '').replace(/\/.*$/, '')
const idOf = (key: string) => /^(kraken|coinbase|binance|bybit):/.exec(key)?.[1] ?? null
/** The names a reply may use for an entry. */
const isSaid = (text: string, word: string, key: string) => [word.replace(/ (?:on )?(?:kraken|coinbase|binance)$/, ''), baseOf(key), key === 'xyz:SP500' ? 'S&P 500' : baseOf(key)].some(x => text.toLowerCase().includes(x.toLowerCase()))
/** A broker behind the last coin of a list is the broker of all of them, so those with one of their own stand in front. */
const inOrder = (cs: readonly (readonly [string, string])[]) => [...cs.filter(c => idOf(c[1]) !== null), ...cs.filter(c => idOf(c[1]) === null)]
const joinIn = (r: Random, words: readonly string[]): string => {
  const hasBroker = words.some(w => / /.test(w))
  const by = hasBroker ? ', ' : pick(r, [' ', ', ', ',', ' '])
  return words.length > 1 && r() < 0.2 ? `${words.slice(0, -1).join(', ')}${hasBroker ? ',' : ''} and ${words.at(-1)}` : words.join(by)
}
const NONSENSE = ['what is this', 'foo', 'add foo', 'btc to the moon', 'add', 'remove', 'remove foo bar', 'my list please', 'buy something nice', 'add doge remove', 'watch the dip', 'remove remove', 'sol or eth?', 'add 5']
const MAX = 6

/** Types `n` lines about the watchlist into two windows and holds what is saved against what each line meant. */
export async function typeWatch(d: Windows, seed: number, n: number, start: readonly string[] = ['BTC', 'ETH', 'SOL']): Promise<Run> {
  const r = random(seed)
  const run: Run = { lines: 0, wrong: [], seen: {} }
  const saved = (): string[] => (d.get('watch') as string[] | undefined) ?? ['BTC', 'ETH', 'SOL', 'HYPE']
  for (const w of d.put ? [0] : [0, 1]) await d.type(w, '/lab-chart btc hyperliquid 1h')
  await d.type(0, `/lab-watch ${start.join(' ')}`)
  /** Each window's list before its own last change, and what that change left. */
  const was: ({ list: string[]; left: string; /** There was none of the member's own: what was there was the usual one. */ isUsual?: boolean } | null)[] = [null, null]
  /** The same for a change of the coins alone: hiding and showing in the other window may stand between. */
  const wasCoins: ({ list: string[]; left: string } | null)[] = [null, null]
  const say = (what: string, win: number, line: string, before: string[], after: string[], text: string) => run.wrong.push(`[${seed}] ${what}: window ${win} "${line}": ${before.join(' ')} => ${after.join(' ')}: ${text.replace(/\n/g, ' / ').slice(0, 260)}`)
  let isOff = false
  /** Hidden in this window by its last line that changed anything: showing it again is what undo does. */
  const hid = [false, false]
  const step = async (win: number, line: string, kind: string, wants: (string[] | 'same')[], named: { add: (readonly [string, string])[]; isWhole: boolean }): Promise<string> => {
    const before = saved()
    const isKept = d.get('watch') !== undefined
    const offWas = isOff
    const text = await d.type(win, line)
    const after = saved()
    isOff = d.get('watchOff') === true
    run.lines++
    count(run, kind)
    const same = after.join() === before.join()
    if (/does not answer|could not be|Not on Hyperliquid|No longer traded/.test(text)) say('a broker that answers is called silent', win, line, before, after, text)
    if (!wants.some(w => (w === 'same' ? same : w.join() === after.join())) && !(same && REFUSED.test(text) && !/^Watchlist/.test(text))) say(`${kind} does another thing than it says`, win, line, before, after, text)
    // A line that says plainly what is to come of it is taken: refused without need is a fault too.
    if (same && !wants.includes('same') && !wants.some(w => w !== 'same' && w.join() === before.join())) say(`${kind} refused without need`, win, line, before, after, text)
    for (const [word, key] of named.add) if (!after.includes(key) && !(same && /stays as it was/.test(text)) && !isSaid(text, word, key)) say(`${word} left out without a word`, win, line, before, after, text)
    if (!same || offWas !== isOff) was[win] = { list: before, left: after.join(), isUsual: !isKept }
    if (!same) wasCoins[win] = { list: before, left: after.join() }
    if (kind === 'off') hid[win] = true
    else if (!same || offWas !== isOff) hid[win] = false
    if (/^\/lab-watch (?:off|hide|clear|stop|reset|close|empty)$/i.test(line) && d.get('watch') === undefined && isKept) say('off took the saved list', win, line, before, after, text)
    return text
  }
  for (let i = 0; i < n; i++) {
    const win = r() < 0.5 && !d.put ? 1 : 0
    if (d.put && d.get('watch') !== undefined && r() < 0.2) d.put('watch', some(r, ['BTC', 'ETH', 'SOL', 'DOGE', 'XRP', 'xyz:GOLD', 'kraken:BTC/USD', 'xyz:COIN'], 1 + Math.floor(r() * 5)))
    const list = saved()
    const kind = pick(r, ['add', 'add', 'add', 'remove', 'remove', 'remove', 'both', 'set', 'off', 'show', 'list', 'undo', 'undo', 'nonsense'])
    const coins = inOrder(some(r, COINS, 1 + Math.floor(r() * 3)).filter((c, k, all) => all.findIndex(x => x[1] === c[1]) === k))
    const add = (l: readonly string[], cs: readonly (readonly [string, string])[]) => [...new Set([...l, ...cs.map(c => c[1])])]
    /** What a removal of these words leaves: null when one is not there or could be two. */
    const minus = (l: readonly string[], cs: readonly (readonly [string, string])[]): string[] | null => {
      let out = [...l]
      // Beside another coin the small word "coin" is no name, unless COIN is in the list.
      if (cs.length > 1 && !l.includes('xyz:COIN')) cs = cs.filter(c => c[0] !== 'coin')
      for (const [, key] of cs) {
        const own = l.filter(x => x === key || (idOf(key) === null && !key.startsWith('xyz:') && !x.startsWith('xyz:') && baseOf(x) === key))
        const one = own.length > 1 ? own.filter(x => idOf(x) === null) : own
        if (one.length !== 1) return null
        out = out.filter(x => x !== one[0])
      }
      return out
    }
    let line = ''
    let wants: (string[] | 'same')[] = ['same']
    let named: { add: (readonly [string, string])[]; isWhole: boolean } = { add: [], isWhole: false }
    if (kind === 'add') {
      const X = joinIn(r, coins.map(c => c[0]))
      line = pick(r, [`add ${X}`, `Add ${X}`, `ADD ${X}`, `include ${X}`, `plus ${X}`, `add ${X} please`, `please add ${X}`, `add ${X} to my watchlist`, `add my ${X}`, coins.map(c => `+${c[0]}`).join(', '), coins.map(c => `+ ${c[0]}`).join(', '), coins.length === 1 ? `${X} add` : `add ${X}`, `add ${X} to my list`, `${X} too`, `also ${X}`, `${X} to my watchlist`])
      const to = add(list, coins)
      wants = to.length > MAX ? ['same'] : [to]
      named = { add: coins, isWhole: false }
    } else if (kind === 'remove') {
      const there = COINS.filter(c => minus(list, [c]) !== null)
      const xs = r() < 0.75 && there.length > 0 ? inOrder(some(r, there, 1 + Math.floor(r() * 2)).filter((c, k, all) => all.findIndex(x => minus(list, [x])?.join() === minus(list, [c])?.join()) === k)) : coins
      const X = joinIn(r, xs.map(c => c[0]))
      line = pick(r, [`remove ${X}`, `Remove ${X}`, `REMOVE ${X}`, `delete ${X}`, `drop ${X}`, `rm ${X}`, `remove ${X} please`, `remove my ${X}`, `please remove ${X}`, `remove ${X} from my watchlist`, `take off ${X}`, `take ${X} off`, `${X} off`, `off ${X}`, `clear ${X}`, `hide ${X}`, `remove ${X} from the list`, `without ${X}`, xs.map(c => `-${c[0]}`).join(', '), xs.map(c => `- ${c[0]}`).join(', '), xs.length === 1 ? `${X} remove` : `remove ${X}`])
      const to = minus(list, xs)
      wants = to === null ? ['same'] : to.length === 0 ? [['BTC', 'ETH', 'SOL', 'HYPE']] : [to]
    } else if (kind === 'both') {
      const a = coins[0] as readonly [string, string]
      const b = pick(r, COINS.filter(c => baseOf(c[1]) !== baseOf(a[1])))
      const isFirst = r() < 0.5
      line = pick(r, [isFirst ? `add ${a[0]}, remove ${b[0]}` : `remove ${b[0]}, add ${a[0]}`, isFirst ? `+${a[0]} -${b[0]}` : `-${b[0]} +${a[0]}`, `add ${a[0]} and remove ${b[0]}`])
      const to = minus(list, [b])
      const all = to === null ? null : line.indexOf('remove') === 0 || line.startsWith('-') ? add(to, [a]) : minus(add(list, [a]), [b])
      wants = [all !== null && all.length <= MAX && a[1] !== b[1] ? all : 'same', 'same']
      named = { add: a[1] === b[1] ? [] : [a], isWhole: false }
    } else if (kind === 'set') {
      const many = inOrder(some(r, COINS, 2 + Math.floor(r() * 6)).filter((c, k, all) => all.findIndex(x => x[1] === c[1]) === k))
      const X = joinIn(r, many.map(c => c[0]))
      line = pick(r, [X, X, `set ${X}`, `only ${X}`, `just ${X}`])
      wants = [[...new Set(many.map(c => c[1]))].slice(0, MAX)]
      named = { add: many, isWhole: true }
    } else if (kind === 'off') line = pick(r, ['off', 'hide', 'clear', 'Off', 'stop', 'reset', 'close', 'clear all'])
    else if (kind === 'show') line = pick(r, ['', 'on', 'show', 'open'])
    else if (kind === 'list') line = pick(r, ['list', 'show list', 'which'])
    else if (kind === 'undo') {
      line = 'undo'
      const w = was[win]
      wants = w && w.left === list.join() ? [w.list, 'same'] : ['same']
      if (w && w.left === list.join() && w.list.join() !== list.join()) wants = w.isUsual ? [w.list, 'same'] : [w.list]
      if (hid[win]) wants.push('same')
      const c = wasCoins[win]
      if (c && c.left === list.join()) wants.push(c.list)
    } else line = pick(r, NONSENSE)
    const text = await step(win, `/lab-watch ${line}`.trim(), kind, wants, named)
    if (HYPER.some(h => text.includes(`${h}:`))) say('an inner name shows', win, line, list, saved(), text)
    // What it prints is typed as it stands, now and then: it is understood and does what it says.
    const go = next(text)
    if (go === `/lab-watch ${line}`.trim()) say('the same line is offered again', win, line, list, saved(), text)
    if (go !== null && r() < 0.35) {
      const at = saved()
      const got = await d.type(win, go)
      const to = saved()
      run.lines++
      if (/^\/lab-watch(?: list)?$/.test(go) || !go.startsWith('/lab-watch')) { if (to.join() !== at.join()) say('a Next line that only looks changed the list', win, go, at, to, got) }
      else if (/^\/lab-watch remove /.test(go)) { if (to.length !== at.length - 1 && !(at.length === 1)) say('the Next line takes another number off', win, go, at, to, got) }
      if (REFUSED.test(got) && !/Nothing to undo/.test(got)) say('the Next line is refused', win, go, at, to, got)
      if (to.join() !== at.join() || (d.get('watchOff') === true) !== isOff) was[win] = { list: at, left: to.join() }
      if (to.join() !== at.join()) wasCoins[win] = { list: at, left: to.join() }
      isOff = d.get('watchOff') === true
      if (go.startsWith('/lab-chart')) await d.type(win, '/lab-chart btc hyperliquid 1h')
    }
    if (run.wrong.length > 40) break
  }
  return run
}

type Mark = { coin: string; kind: string; price?: number; price2?: number; label?: string }
const NOTES = ['', '', 'floor', 'roof', 'on top', 'on me', 'depends on near', 'on oil', 'sell on trump', 'gap on sp500', 'bounce on link', 'old high', 'wall', '$500k sell wall', '$1m bid', '2 touches', 'for 3 days', 'kraken floor', 'my plan', 'clear break', 'then wait', 'on hype', 'near the news', 'maybe', 'look here now', 'and hold', 'if it breaks', 'on nvda earnings', 'on kraken news', 'remove later', 'not sure']
const SIZES = /^\$\d/

/** Types `n` lines about drawings on a chart whose price is `price` (small ones, where a number in the list is a price too, are the hard case). */
export async function typeMarks(d: Windows, seed: number, n: number, coin: { name: string; price: number }): Promise<Run> {
  const r = random(seed)
  const run: Run = { lines: 0, wrong: [], seen: {} }
  const all = (): Mark[] => ((d.get('marks') as Mark[] | undefined) ?? []).filter(m => typeof m.kind === 'string')
  const mine = () => all().filter(m => m.coin === coin.name)
  const key = (m: Mark) => JSON.stringify([m.coin, m.kind, m.price, m.price2, m.label ?? ''])
  const keys = () => mine().map(key)
  for (const w of d.put ? [0] : [0, 1]) await d.type(w, `/lab-chart ${coin.name} hyperliquid 1h`)
  await d.type(0, '/lab-mark clear')
  /** The numbers as a window's own list says them: read from its words, each mark found by its price and note. */
  const numbersOf = async (win: number, now: readonly Mark[]): Promise<Mark[]> => {
    const said = /marks: (.*)\.$/.exec((await d.type(win, '/lab-mark list')).split('\n')[0] ?? '')?.[1] ?? ''
    const rows = said.split(' · ').map(x => x.replace(/^\d+\. /, '').replace(/,/g, ''))
    const text = (m: Mark) => (m.kind === 'zone' ? `zone ${m.price}–${m.price2}` : `level ${m.price}`)
    const plain = (x: string) => x.replace(/(\.\d*?)0+(?=\D|$)/g, '$1').replace(/\.(?=\D|$)/g, '')
    return rows.flatMap(x => now.filter(m => plain(x) === plain(`${text(m)}${m.label ? ` ${m.label.replace(/,/g, '')}` : ''}`)).slice(0, 1))
  }
  const say = (what: string, win: number, line: string, before: string[], text: string) => run.wrong.push(`[${seed}] ${what}: window ${win} "${line}": ${before.join(' ')} => ${keys().join(' ')}: ${text.replace(/\n/g, ' / ').slice(0, 260)}`)
  const near = () => Number((coin.price * (0.96 + r() * 0.08)).toPrecision(coin.price > 1000 ? 4 : 3))
  for (let i = 0; i < n; i++) {
    const win = r() < 0.5 && !d.put ? 1 : 0
    const kind = mine().length < 3 ? 'draw' : pick(r, ['draw', 'draw', 'draw', 'zone', 'other', 'number', 'bare', 'two', 'price', 'label', 'odd', 'undo', 'clear', 'nowhere'])
    let list = mine()
    if (/^(?:number|bare|two|price)$/.test(kind)) {
      list = await numbersOf(win, list)
      run.lines++
      if (list.length !== mine().length) {
        run.wrong.push(`[${seed}] the list of window ${win} shows ${list.length} of ${mine().length} drawings: ${keys().join(' ')}`)
        continue
      }
      // The other window changes something between the list and the line: then the numbers may have moved.
      if (r() < 0.3 && !d.put) await d.type(1 - win, pick(r, ['/lab-mark remove #1', `/lab-mark ${near()} from the other window`, '/lab-mark clear', '/lab-mark undo']))
    }
    const before = keys()
    const isMoved = before.length !== list.length || list.some(m => !before.includes(key(m)))
    let line = ''
    /** The marks that must be gone afterwards, and the one that must be new; null: nothing may change. */
    let gone: string[] = []
    let made: string | null = null
    let mayRefuse = isMoved
    if (kind === 'draw') {
      const [p, note] = [near(), pick(r, NOTES)]
      const own = pick(r, ['', '', '', `${coin.name.toLowerCase()} `, `${coin.name} hyperliquid `])
      line = `${own}${r() < 0.2 && !SIZES.test(note) ? '$' : ''}${p}${note === '' ? '' : ` ${note}`}`
      made = key({ coin: coin.name, kind: 'level', price: p, label: note })
    } else if (kind === 'zone') {
      const [p, q, note] = [near(), near(), pick(r, ['', 'demand', 'supply on top', 'my box'])]
      line = `${p} ${q}${note === '' ? '' : ` ${note}`}`
      if (p === q) mayRefuse = true
      made = key({ coin: coin.name, kind: 'zone', price: Math.min(p, q), price2: Math.max(p, q), label: note })
    } else if (kind === 'other') {
      const other = pick(r, ['ETH', 'SOL', 'DOGE'].filter(x => x !== coin.name))
      line = pick(r, [`${other} 1234`, `1234 floor on ${other}`, `${other.toLowerCase()} 1234 floor`, `${other} kraken 1234`, `1234 on $${other.toLowerCase()}`, `${other} fib`])
    } else if (kind === 'number') {
      const k = 1 + Math.floor(r() * (list.length + 2))
      line = pick(r, [`remove #${k}`, `delete #${k}`, `rm #${k}`, `remove number ${k}`, `remove # ${k}`, `remove mark ${k}`])
      gone = list[k - 1] ? [key(list[k - 1] as Mark)] : []
      if (/mark/.test(line)) mayRefuse = true
    } else if (kind === 'bare') {
      const k = 1 + Math.floor(r() * list.length)
      line = `remove ${k}`
      const isPrice = list.some((m, j) => j !== k - 1 && (m.price === k || m.price2 === k))
      gone = isPrice ? [] : [key(list[k - 1] as Mark)]
    } else if (kind === 'two') {
      const [a, b] = some(r, list.map((_, j) => j + 1), 2) as [number, number]
      line = pick(r, [`remove #${a}, #${b}`, `remove #${a} and #${b}`, `remove #${a} #${b}`])
      gone = [key(list[a - 1] as Mark), key(list[b - 1] as Mark)]
    } else if (kind === 'price') {
      const m = pick(r, list)
      line = `remove ${m.price}`
      // A price is a price, whoever drew there: what has it now.
      const same = mine().filter(x => x.price === m.price || x.price2 === m.price)
      const asNumber = Number.isInteger(m.price) && (m.price as number) <= list.length
      gone = same.length === 1 && !asNumber ? [key(same[0] as Mark)] : []
      if (same.length > 1 || asNumber) mayRefuse = true
      if (asNumber && same.length === 1 && list[(m.price as number) - 1] === m) gone = [key(m)]
    } else if (kind === 'label') {
      const m = pick(r, list)
      const label = m.label ?? ''
      line = `${pick(r, ['remove', 'delete', 'take off'])} ${label === '' ? 'the thing over there' : label}`
      const same = list.filter(x => (x.label ?? '').toLowerCase() === label.toLowerCase())
      gone = label !== '' && same.length === 1 ? [key(m)] : []
      // A label that begins with a number or holds another one's words may be asked about, never guessed; one that names a drawing alone is taken.
      const low = label.toLowerCase()
      mayRefuse = isMoved || gone.length === 0 || !/^[a-z]/.test(low) || list.some(x => x !== m && (x.label ?? '') !== '' && (low.includes((x.label ?? '').toLowerCase()) || (x.label ?? '').toLowerCase().includes(low)))
    } else if (kind === 'odd') line = pick(r, ['remove all but 1', 'remove everything except 2', 'remove', 'delete', 'remove foo', 'remove not this one', 'remove 99', 'remove #0', 'remove all of the ones on top', '-500 floor', '0', 'remove that', 'hello there', 'remove 1.234567'])
    else if (kind === 'undo') line = 'undo'
    else if (kind === 'clear') {
      line = pick(r, ['clear', 'remove all', 'off', 'clear all'])
      gone = before
    } else line = pick(r, ['list', 'help'])
    const text = await d.type(win, `/lab-mark ${line}`)
    run.lines++
    count(run, kind)
    const after = keys()
    const lost = before.filter(k => !after.includes(k))
    // A name may have meant another drawing in the list this window showed last.
    if (kind === 'label' && /changed in another window/.test(text)) mayRefuse = true
    /** One without a note got one: nothing is lost. */
    const isNamed = (k: string) => (JSON.parse(k) as unknown[])[4] === '' && after.some(x => x.startsWith(k.slice(0, k.lastIndexOf(','))))
    // One that the other window took off meanwhile is not there to go.
    if (isMoved && kind !== 'clear') gone = gone.every(k => before.includes(k)) ? gone : []
    const born = after.filter(k => !before.includes(k))
    if (kind === 'undo') {
      if (lost.length > 0 && !/^(?:Undone|Your|The|Back|Taken|\d)/.test(text)) say('undo lost a mark without a word', win, line, before, text)
    } else if (kind === 'draw' || kind === 'zone') {
      const isThere = made !== null && (after.includes(made) || (kind === 'zone' && born.length === 1))
      if (!isThere && !(mayRefuse && born.length === 0)) say('not drawn as said', win, line, before, text)
      if (born.length > 1) say('more than one drawn', win, line, before, text)
      if (lost.length > 0 && !(before.length >= 12 && lost.length === 1 && /\b12\b|oldest/.test(text)) && !(lost.length === 1 && /takes the place of/.test(text)) && !lost.every(isNamed)) say('a mark went without a word', win, line, before, text)
    } else {
      if (born.length > 0) say('drew something', win, line, before, text)
      const isRight = lost.length === gone.length && lost.every(k => gone.includes(k))
      if (!isRight && !(mayRefuse && lost.length === 0)) say(`${lost.length} went, ${gone.length} named`, win, line, before, text)
      if (lost.length === 0 && gone.length > 0) count(run, `${kind} not taken`)
      if (lost.length > 0 && !/off|cleared/i.test(text)) say('went without a word', win, line, before, text)
    }
    if (all().some(m => m.coin !== coin.name)) say('a mark on another coin', win, line, before, text)
    const go = next(text)
    if (go === `/lab-mark ${line}` && kind !== 'nowhere') say('the same line is offered again', win, line, before, text)
    if (go !== null && r() < 0.35) {
      const was = keys()
      const got = await d.type(win, go)
      run.lines++
      const now = keys()
      if (REFUSED.test(got)) say(`the Next line ${go} is refused: ${got.slice(0, 120)}`, win, line, before, text)
      if (/^\/lab-mark remove /.test(go) && (kind === 'draw' || kind === 'zone') && !(was.length - now.length === 1 && (made === null || !now.includes(made) || was.filter(k => k === made).length > 1))) say(`the Next line ${go} took off another`, win, line, before, text)
      if (/^\/lab-mark undo$/.test(go) && gone.length > 0 && lost.length > 0 && !lost.every(k => now.includes(k))) say('undo as printed brings not all back', win, line, before, got)
      if (go.startsWith('/lab-chart')) {
        if (!/chart open/.test(got)) say(`the Next line ${go} opens no chart`, win, line, before, got)
        await d.type(win, `/lab-chart ${coin.name} hyperliquid 1h`)
      }
      if (go.startsWith('/lab-alert')) await d.type(win, '/lab-alert clear')
    }
    if (run.wrong.length > 40) break
  }
  return run
}

const START = ['never', 'no', 'only', 'out', 'half', 'stop', 'wait', 'risk', 'two', 'when', 'if', 'after', 'BTC', 'price', 'take', 'max 3', 'nothing', 'close', 'clear', 'remove', 'cut']
const MIDDLE = 'trade trades long short longs shorts again opens paints lists says puts picks changes removes hides jumps goes checks stops makes draws shows adds saves loads turns sets finds runs gives scores brings or then and ask above over below under the a my next news trend volume kraken binance hyperliquid eth SOL COIN now off clear undo list show help add 2 1% 4h 14:00 $500 50% rsi ema 200 losses day week size half first after before until friends Claude wait'.split(' ')
const TAILS = ['', '', '', '.', '!', '?', ', then wait', '; no more', ' (always)', ', or ask a friend', ': always', ' and stop']
const CUTS = ['', '', '', ',', ';', ':', ' -']

/** Types `n` rules a member might write: each is said back whole, saved letter for letter, and no other rule goes. */
export async function typeRules(d: Windows, seed: number, n: number): Promise<Run> {
  const r = random(seed)
  const run: Run = { lines: 0, wrong: [], seen: {} }
  const saved = () => String(d.get('myRules') ?? '')
  for (let i = 0; i < n; i++) {
    const win = r() < 0.5 && !d.put ? 1 : 0
    const body = Array.from({ length: 2 + Math.floor(r() * 7) }, () => `${pick(r, MIDDLE)}${pick(r, CUTS)}`).join(' ')
    const rule = `${pick(r, START)} ${body}${pick(r, TAILS)}`
    const before = saved()
    const isAdd = r() < 0.4
    const text = await d.type(win, `/lab-rules ${isAdd ? 'add ' : ''}${rule}`)
    run.lines++
    count(run, isAdd ? 'add' : 'bare')
    const say = (what: string) => run.wrong.push(`[${seed}] ${what}: window ${win} "${rule}": ${text.replace(/\n/g, ' / ').slice(0, 200)} | saved ${saved().split('\n').slice(-3).join(' / ')}`)
    if (!isAdd) {
      if (saved() !== before) say('saved unasked')
      const go = next(text)
      if (go !== `/lab-rules add ${rule}`) { say('not said back whole'); continue }
      await d.type(win, go)
      run.lines++
    }
    const now = saved()
    if (before !== '' && !now.startsWith(before.replace(/\s*$/, ''))) say('another rule was lost')
    if (now.split('\n').filter(x => x !== '').at(-1) !== `- ${rule}`) say('not saved letter for letter')
    if (r() < 0.15) {
      const look = pick(r, ['', 'list', 'show', 'undo', 'edit', 'open', 'remove 1', 'clear', 'help', 'edit 1 max 5 trades', 'change 1 to risk 2%', 'remove rule one', 'remove 1-2', 'remove #1 and #2', 'drop 1', 'take off the last', 'undo 2', 'move 1 to 3', 'rule 1', '#1'])
      const got = await d.type(win, `/lab-rules ${look}`.trim())
      run.lines++
      if (saved() !== now) say(`"${look}" changed the rules`)
      if (/^Next: \/lab-rules add /m.test(got)) say(`"${look}" is offered as a rule`)
    }
    if (run.wrong.length > 40) break
  }
  return run
}
