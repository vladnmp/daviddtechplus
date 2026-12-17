// A test's full list of trades on the part it never saw. The chart's layer keeps the newest 20 with their prices;
// this keeps them all: in memory by coin and layer name (a test's and the Swarm's never mix), and as a CSV in
// lab-charts/ whose full path is saved, so a new session has the list back. The Trades menu and the terminal's Prev
// trade and Next trade read it, and a pick frames a trade from its own row, wherever it is on the candles at hand.
// The engine's parts (atoms, the toast, the candle read) are passed in; nothing here holds a pane's state.

import type { EngineInterface } from 'claude-code'

import type { Candle, Layer, Mark, PastView, PickedTrade, TestListEntry, TradeInfo } from '../types'
import { INTERVALS, fmtPrice } from './data'
import { layerMarks } from './layers'
import { fillReach, reachAll, reachNeedsFill, whenWords } from './reach'
import type { ReachRead } from './reach'
import { frameRight, tradeLine } from './svg'
import { resultWords } from './tester'

/** Rows of the Trades menu on one page. */
export const TEST_PAGE = 30
/** Lists kept in the store's entry (one per coin and layer); the oldest makes room. */
export const TEST_LISTS_KEPT = 16
/** The store key of the saved lists' paths. */
export const TEST_LIST_KEY = 'testlist'
/** A picked long trade is framed so it spans at most this share of the candles in view. */
export const FRAME_SHARE = 0.6
/** Candles in view when no surface says how many it draws (a tool run): a chart 720 px wide at its usual zoom. */
export const FRAME_DEFAULT = 80

/** One trade of a test: its number (1 is the oldest), the opens (ms) of its entry and exit candles on the test's own interval, and what TradeInfo says. */
export type TestRow = { no: number; t: number; t2: number; side: 'long' | 'short'; entry: number; exit: number; ret: number; how: string; why?: 'stop' | 'take'; stop?: number; take?: number }

/** A test's (layer "test") or the Swarm's (layer "swarm") trades on the unseen part, oldest first. */
export type TestList = {
  coin: string
  layer: string
  /** The interval the test ran on. */
  interval: string
  rows: TestRow[]
  /** When the test ran (ms). */
  at: number
  /** The CSV's absolute path, once written. */
  path?: string
  /** The layer's colour on the chart. */
  ink?: string
  /** The `at` of the chart layer these trades were pinned as: the list is that layer's own, and no other layer's of the same name (a later test's, one of the AI's own). */
  layerAt?: number
}

/** Whether a list's layer is on the coin's chart: by its name, and by the time it was pinned when the list knows it. */
export type HasLayer = (layer: string, at?: number) => boolean

const lists = new Map<string, TestList>()
const listKey = (coin: string, layer: string): string => `${coin}|${layer}`

/** Forgets every list in memory (a test starts clean). */
export function testListReset(): void {
  lists.clear()
}

/** Keeps a list in memory; the same coin and layer replaces the one before. */
export function putTestList(list: TestList): void {
  lists.delete(listKey(list.coin, list.layer))
  lists.set(listKey(list.coin, list.layer), list)
}

export function dropTestList(coin: string, layer: string): void {
  lists.delete(listKey(coin, layer))
}

/** The list of one layer on a coin, or null. */
export function testListOf(coin: string, layer: string): TestList | null {
  return lists.get(listKey(coin, layer)) ?? null
}

/** A coin's lists, the newest run first (of two run at the same moment, the one kept last). */
export function listsOf(coin: string): TestList[] {
  return [...lists.values()].reverse().filter(l => l.coin === coin).sort((a, b) => b.at - a.at)
}

/** Said in place of the time a list's layer was pinned once that layer left the chart: no layer has it. */
const OFF_CHART = -1

/**
 * Takes off the chart every list whose own layer is no longer on it (`isOn`: a layer of that coin, name and time is):
 * the list stays in memory and in its file, and no later layer of the same name shows it.
 */
export function listsOffChart(isOn: (coin: string, layer: string, at: number) => boolean): void {
  for (const l of lists.values()) if (l.layerAt !== undefined && l.layerAt !== OFF_CHART && !isOn(l.coin, l.layer, l.layerAt)) l.layerAt = OFF_CHART
}

/** A trade's key, the same on every interval: its entry and exit times and its number (as the chart's own trades are keyed). */
export const rowKey = (r: { t: number; t2: number; no: number }): string => `${r.t}:${r.t2}:${r.no}`

/** How many of a list's trades won. */
export const wonOf = (list: TestList): number => list.rows.filter(r => r.ret > 0).length

/** A row as the chart's TradeInfo, numbered among all of its list. */
export function rowInfo(r: TestRow, of: number): TradeInfo {
  return { no: r.no, of, side: r.side, entry: r.entry, exit: r.exit, ret: r.ret, how: r.how, ...(r.stop !== undefined ? { stop: r.stop } : {}), ...(r.take !== undefined ? { take: r.take } : {}), ...(r.why ? { why: r.why } : {}) }
}

/**
 * A test's trades as rows: `trades` as the test gives them (indexes into the candles it ran on), `how` each closed in
 * words. A trade whose candle is missing is left out, as the chart's layer leaves its prices out.
 */
export function rowsFrom(trades: readonly { i: number; j: number; t: number; t2: number; ret: number; px?: number; why?: 'stop' | 'take' }[], candles: readonly Candle[], side: 'long' | 'short', how: (k: number) => string, stop?: number, take?: number): TestRow[] {
  const rows: TestRow[] = []
  trades.forEach((t, k) => {
    const entry = candles[t.i]?.c
    const exit = t.px ?? candles[t.j]?.c
    if (entry === undefined || exit === undefined) return
    rows.push({ no: k + 1, t: t.t, t2: t.t2, side, entry, exit, ret: t.ret, how: how(k), ...(t.why ? { why: t.why } : {}), ...(stop !== undefined ? { stop } : {}), ...(take !== undefined ? { take } : {}) })
  })
  return rows
}

// ---- The CSV --------------------------------------------------------------------------------------------------------

/** The CSV's columns. Times are the opens of the test's own candles, UTC; result_pct is after costs, in % to 4 decimals, and result the same as a fraction in full (0.0123 is 1.23%). */
export const TEST_CSV_HEAD = 'trade,entry_candle_utc,exit_candle_utc,interval,side,entry_price,exit_price,result_pct,result,closed,stop_pct,take_pct'

const isoMinute = (t: number): string => new Date(t).toISOString().slice(0, 16)
/** A number as the shortest text that reads back as the same number. */
const num = (v: number): string => String(v)
/** A fraction as a %, exact to the last digit that matters (0.0123 is 1.23). */
const pctNum = (v: number): string => String(Number((v * 100).toPrecision(15)))
const quoted = (s: string): string => (/[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s)

/** The list as CSV text, oldest trade first: one row a trade, every number in full so the list reads back the same. */
export function listCsv(list: TestList): string {
  const out = [TEST_CSV_HEAD]
  for (const r of list.rows) out.push([r.no, isoMinute(r.t), isoMinute(r.t2), list.interval, r.side, num(r.entry), num(r.exit), (r.ret * 100).toFixed(4), num(r.ret), quoted(r.how), r.stop !== undefined ? pctNum(r.stop) : '', r.take !== undefined ? pctNum(r.take) : ''].join(','))
  return out.join('\n') + '\n'
}

/** One CSV line as cells; a quoted cell may hold commas and doubled quotes. */
function cellsOf(line: string): string[] {
  const out: string[] = []
  let cur = ''
  let inQuotes = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i] as string
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') [cur, i] = [cur + '"', i + 1]
      else if (ch === '"') inQuotes = false
      else cur += ch
    } else if (ch === '"') inQuotes = true
    else if (ch === ',') {
      out.push(cur)
      cur = ''
    } else cur += ch
  }
  out.push(cur)
  return out
}

/**
 * The rows of a list's CSV, with the interval its rows name; null when the text is not such a file. A row that does
 * not read (a file edited by hand) is left out.
 */
export function parseListCsv(text: string): { interval: string; rows: TestRow[] } | null {
  const lines = text.split(/\r?\n/).filter(l => l.trim() !== '')
  if ((lines[0] ?? '').trim() !== TEST_CSV_HEAD) return null
  const rows: TestRow[] = []
  let interval = ''
  for (const line of lines.slice(1)) {
    const c = cellsOf(line)
    const [no, t, t2, entry, exit, ret] = [Number(c[0]), Date.parse(`${c[1]}:00Z`), Date.parse(`${c[2]}:00Z`), Number(c[5]), Number(c[6]), Number(c[8])]
    const side = c[4] === 'short' ? 'short' : c[4] === 'long' ? 'long' : null
    if (!Number.isInteger(no) || no < 1 || !Number.isFinite(t) || !Number.isFinite(t2) || !side || !Number.isFinite(entry) || !Number.isFinite(exit) || !Number.isFinite(ret) || c[8] === '') continue
    const how = c[9] ?? ''
    const why = how === 'closed at the stop' ? ('stop' as const) : how === 'closed at the take profit' ? ('take' as const) : undefined
    const part = (s: string | undefined) => (s !== undefined && s !== '' && Number.isFinite(Number(s)) ? Number((Number(s) / 100).toPrecision(15)) : undefined)
    const [stop, take] = [part(c[10]), part(c[11])]
    interval ||= c[3] ?? ''
    rows.push({ no, t, t2, side, entry, exit, ret, how, ...(why ? { why } : {}), ...(stop !== undefined ? { stop } : {}), ...(take !== undefined ? { take } : {}) })
  }
  return INTERVALS[interval] ? { interval, rows } : null
}

/**
 * The list's file in lab-charts/, beside the test's picture: "lab-charts/btc_1h_test_2026-11-16_1200_trades.csv"
 * (`word`: the coin as typed in a command; `layer`: test or swarm; `at`: when the test ran).
 */
export function listFile(word: string, interval: string, layer: string, at: number): string {
  const stamp = new Date(at).toISOString().slice(0, 16).replace('T', '_').replace(':', '')
  return `lab-charts/${word.toLowerCase().replace(/[^a-z0-9]/g, '') || 'test'}_${interval}_${layer.toLowerCase().replace(/[^a-z0-9]/g, '') || 'test'}_${stamp}_trades.csv`
}

/** The saved entries (one per coin and layer), as the store holds them; anything else in there is dropped. */
export function entriesFrom(saved: unknown): TestListEntry[] {
  if (!Array.isArray(saved)) return []
  return saved.filter((e): e is TestListEntry => {
    const o = (e ?? {}) as Record<string, unknown>
    return typeof o.coin === 'string' && typeof o.layer === 'string' && typeof o.interval === 'string' && typeof o.path === 'string' && o.path !== '' && typeof o.n === 'number' && typeof o.won === 'number' && typeof o.at === 'number' && (o.layerAt === undefined || typeof o.layerAt === 'number')
  })
}

/** Writes a list's CSV into lab-charts/ and nothing else (a run that left the chart as it was): the file's name, or '' when it could not be written. */
export async function writeListFile($: EngineInterface, list: TestList, word: string): Promise<string> {
  const file = listFile(word, list.interval, list.layer, list.at)
  return $.fs.write(file, listCsv(list)).then(() => file, () => '')
}

/**
 * Writes a list's CSV into lab-charts/ in the working folder and saves its ABSOLUTE path in the store (key
 * "testlist"), so a later session, wherever it starts, finds the file. The list is kept in memory either way; the
 * entries now saved are returned (for the `testlists` atom), or null when the file could not be written.
 */
export async function saveTestList($: EngineInterface, list: TestList, word: string): Promise<{ file: string; entries: TestListEntry[] } | null> {
  const file = listFile(word, list.interval, list.layer, list.at)
  putTestList(list)
  try {
    await $.fs.write(file, listCsv(list))
  } catch {
    return null
  }
  const cwd = await $.session.cwd().catch(() => '')
  const path = cwd ? `${cwd.replace(/[\\/]+$/, '')}/${file}` : file
  putTestList({ ...list, path })
  const entry: TestListEntry = { coin: list.coin, layer: list.layer, interval: list.interval, path, n: list.rows.length, won: wonOf(list), at: list.at, ...(list.layerAt !== undefined ? { layerAt: list.layerAt } : {}) }
  const before = entriesFrom(await $.store.get(TEST_LIST_KEY).catch(() => undefined)).filter(e => !(e.coin === entry.coin && e.layer === entry.layer))
  const entries = [...before, entry].slice(-TEST_LISTS_KEPT)
  await $.store.set(TEST_LIST_KEY, entries).catch(() => undefined)
  return { file, entries }
}

/**
 * Brings the saved lists back into memory from their files (session.start calls it; the desk also calls it once
 * before it first needs a list). A file that was moved or deleted simply gives no list until the next test. A list
 * already in memory (a test just ran) stays. Returns the entries read, for the `testlists` atom.
 */
export async function restoreTestLists($: EngineInterface): Promise<TestListEntry[]> {
  const entries = entriesFrom(await $.store.get(TEST_LIST_KEY).catch(() => undefined))
  const back: TestListEntry[] = []
  for (const e of entries) {
    const held = testListOf(e.coin, e.layer)
    if (held && held.at >= e.at) {
      back.push(e)
      continue
    }
    const text = await $.fs.read(e.path).catch(() => null)
    const got = typeof text === 'string' ? parseListCsv(text) : null
    if (!got || got.rows.length === 0) continue
    putTestList({ coin: e.coin, layer: e.layer, interval: got.interval, rows: got.rows, at: e.at, path: e.path, ...(e.layerAt !== undefined ? { layerAt: e.layerAt } : {}) })
    back.push(e)
  }
  return back
}

// ---- The Trades menu -------------------------------------------------------------------------------------------------

/** How a trade closed, short for a row: "closed by rule", "closed at stop", "closed at take profit", "closed after 24 candles", "still open". */
export const howRow = (how: string): string => how.replace(/^closed (by|at) the /, 'closed $1 ')

/**
 * A trade as a row of the Trades menu: "11 · 15 Nov 09:00 · Won 0.2% · closed by rule", the time the open of the
 * test's own candle (the day alone on daily candles), with " · in view" when it is on the candles shown; `short` (a
 * narrow pane): without how it closed.
 */
export function menuRow(r: TestRow, isDaily: boolean, isInView = false, short = false): string {
  return `${r.no} · ${whenWords(r.t, isDaily)} · ${resultWords(r.ret)}${short ? '' : ` · ${howRow(r.how)}`}${isInView ? ' · in view' : ''}`
}

/** The menu's header: "87 trades · 54 won". */
export const menuHeader = (list: TestList): string => `${list.rows.length} trade${list.rows.length === 1 ? '' : 's'} · ${wonOf(list)} won`

/** Pages a list has (30 rows each), at least one. */
export const pagesOf = (list: TestList): number => Math.max(1, Math.ceil(list.rows.length / TEST_PAGE))

/** The page (0 is the newest 30) a trade's row is on; 0 when it is not in the list. */
export function pageOfRow(list: TestList, key: string): number {
  const at = list.rows.findIndex(r => rowKey(r) === key)
  return at < 0 ? 0 : Math.floor((list.rows.length - 1 - at) / TEST_PAGE)
}

/** The menu's own values, beside a trade's key; `list` comes before a layer's name ("list:swarm": the coin's other list). */
export const MENU = { none: 'none', newest: 'newest', older: 'older', newer: 'newer', all: 'all', list: 'list:' } as const

/** A list's row in another list's menu: "Swarm trades (120)", "Test trades (180)". */
export const listRow = (list: TestList): string => `${list.layer === 'swarm' ? 'Swarm' : 'Test'} trades (${list.rows.length})`

/** A pick that names a list and no trade: the Trades menu shows that list (the coin's other run), nothing is highlighted. */
export const listPick = (coin: string, interval: string, layer: string): PickedTrade => ({ coin, interval, key: '', layer })

export type TradeMenu = {
  /** "87 trades · 54 won". */
  header: string
  /** The Select's options: the header (value "none"), "Newest trade", "Newer trades…" past the first page, the page's rows newest first, "Older trades…" while there are more, "All trades on 1h" on a chart of another interval, and a row for each other list on the chart ("Swarm trades (120)"). */
  options: { value: string; label: string }[]
  /** The page shown, 0 the newest, kept inside the list. */
  page: number
  pages: number
}

/**
 * The Trades menu of one list, a page of 30 rows, newest first. `inView`: whether a row's trade is on the candles
 * shown; `chartInterval`: the chart's, so a list made on another interval offers "All trades on 1h" as its last row;
 * `others`: the coin's other lists on the chart (a test's beside the Swarm's), each a last row that shows that list.
 */
export function menuOf(list: TestList, o: { page?: number; isDaily?: boolean; inView?: (r: TestRow) => boolean; chartInterval?: string; short?: boolean; others?: readonly TestList[] } = {}): TradeMenu {
  const pages = pagesOf(list)
  const page = Math.max(0, Math.min(pages - 1, Math.round(o.page ?? 0)))
  const newestFirst = [...list.rows].reverse()
  const rows = newestFirst.slice(page * TEST_PAGE, (page + 1) * TEST_PAGE)
  const isDaily = o.isDaily ?? /[dwM]$/.test(list.interval)
  const header = menuHeader(list)
  const options = [
    { value: MENU.none, label: header },
    { value: MENU.newest, label: 'Newest trade' },
    ...(page > 0 ? [{ value: MENU.newer, label: 'Newer trades…' }] : []),
    ...rows.map(r => ({ value: rowKey(r), label: menuRow(r, isDaily, o.inView?.(r) ?? false, o.short) })),
    ...(page < pages - 1 ? [{ value: MENU.older, label: 'Older trades…' }] : []),
    ...(o.chartInterval !== undefined && o.chartInterval !== list.interval ? [{ value: MENU.all, label: `All trades on ${list.interval}` }] : []),
    ...(o.others ?? []).filter(l => l.layer !== list.layer).map(l => ({ value: `${MENU.list}${l.layer}`, label: listRow(l) })),
  ]
  return { header, options, page, pages }
}

/** A coin's lists whose layer is on its chart (`has`; every list when not given), the newest run first. */
export function listsOn(coin: string, has?: HasLayer): TestList[] {
  return listsOf(coin).filter(l => !has || has(l.layer, l.layerAt))
}

/**
 * The list a chart's Trades menu shows: the picked trade's own (a Swarm pick stays with the Swarm's list), else the
 * coin's newest test or Swarm run. `has`, when given, says whether a list's layer is still on the coin's chart (by name
 * and by the time it was pinned): a list whose layer was taken off, or replaced by another of that name, is not shown.
 * Null when the coin has none.
 */
export function menuList(coin: string, pick: PickedTrade | null, has?: HasLayer): TestList | null {
  const mine = listsOn(coin, has)
  if (pick && pick.coin === coin) {
    const own = pick.layer !== undefined ? mine.find(l => l.layer === pick.layer) : mine.find(l => l.rows.some(r => rowKey(r) === pick.key))
    if (own) return own
  }
  return mine[0] ?? null
}

// ---- A trade on the candles at hand ---------------------------------------------------------------------------------

/**
 * Rows drawn on these candles as the chart draws a layer's trades (layerMarks): each a span with its prices, placed by
 * the test's own interval (a 1h trade on 15m sits on the quarters that close with its hours), and held back in
 * practice until its exit candle has closed. A row not on these candles gives no mark.
 */
export function rowMarks(list: TestList, rows: readonly TestRow[], candles: readonly Candle[]): Mark[] {
  const step = INTERVALS[list.interval]
  const layer: Layer = {
    coin: list.coin,
    name: list.layer,
    pane: 'price',
    at: list.at,
    ...(list.ink ? { ink: list.ink } : {}),
    spans: rows.map(r => ({ t: r.t, t2: r.t2, trade: r.ret > 0 ? ('won' as const) : ('lost' as const), info: rowInfo(r, list.rows.length) })),
    ...(step ? { step, anchor: 'close' as const } : {}),
  }
  return layerMarks([layer], list.coin, candles).filter(m => m.kind === 'span' && m.info !== undefined)
}

/**
 * The picked trade as a mark drawn from its own row, for a chart whose layer no longer keeps it (the layer keeps the
 * newest 20): empty when nothing is picked on this coin, when the marks given hold it already, when it is not on
 * these candles, or when its list's layer is no longer on the chart (`has`).
 */
export function pickedMarks(pick: PickedTrade | null, coin: string, candles: readonly Candle[], marks: readonly Mark[], has?: HasLayer): Mark[] {
  if (!pick || pick.coin !== coin || pick.key === '') return []
  if (marks.some(m => m.kind === 'span' && m.info !== undefined && m.t !== undefined && m.t2 !== undefined && rowKey({ t: m.t, t2: m.t2, no: m.info.no }) === pick.key)) return []
  const list = menuList(coin, pick, has)
  const row = list?.rows.find(r => rowKey(r) === pick.key)
  return list && row ? rowMarks(list, [row], candles) : []
}

/** Where a row's trade is drawn on these candles, from and to (open times, ms); null when it is not on them. */
export function rowDrawn(list: TestList, row: TestRow, candles: readonly Candle[]): [number, number] | null {
  const first = candles[0]
  if (!first || row.t < first.t) return null
  const m = rowMarks(list, [row], candles)[0]
  return m && m.t !== undefined && m.t2 !== undefined ? [m.drawT ?? m.t, m.drawT2 ?? m.t2] : null
}

/**
 * The candle width a picked trade is framed at: the member's own (`pitch`) while the trade spans at most 60% of the
 * candles in view; a longer trade steps DOWN the pane's own zoom steps (never up, no new ones) to the first where it
 * does, else the smallest. `countAt`: candles in view at a pitch.
 */
export function framePitchFor(spanCandles: number, pitch: number, pitches: readonly number[], countAt: (pitch: number) => number): number {
  const fits = (p: number) => spanCandles <= FRAME_SHARE * countAt(p)
  if (fits(pitch)) return pitch
  const down = pitches.filter(p => p < pitch).sort((a, b) => b - a)
  return down.find(fits) ?? down[down.length - 1] ?? pitch
}

/**
 * The open time of the candle at the right edge of `n` candles in view that frames a trade drawn from `a` to `b`: the
 * trade in the middle, or one too long for them by its entry a few candles in from the left (frameRight). Null: it
 * shows in the live chart's own view (the last `n` candles).
 */
export function frameEnd(all: readonly Candle[], a: number, b: number, n: number): number | null {
  const mid = Math.max(0, all.findLastIndex(k => k.t <= (a + b) / 2))
  const right = Math.max(Math.min(n, all.length) - 1, Math.min(all.length - 1, frameRight(all, mid, n, [a, b])))
  return right >= all.length - 1 ? null : (all[right] as Candle).t
}

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
/** "March 2021". */
export const monthWords = (t: number): string => `${MONTH_NAMES[new Date(t).getUTCMonth()] ?? ''} ${new Date(t).getUTCFullYear()}`

/** The toast for a trade older than every candle the chart can read. */
export function tooOldWords(row: TestRow, of: number): string {
  return `Trade ${row.no} of ${of} is from ${monthWords(row.t)}, older than the chart can show. It is in the test's list in lab-charts/.`
}

/** The toast when a trade's candles could not be read (a pick or a step): nothing moved. */
export const TRADE_READ_FAILED = 'The older candles could not be read just now. Try that trade again in a moment.'
/** The toast when a timeframe switch could not read the older candles of the place or trade it kept: the chart is live. */
export const SWITCH_READ_FAILED = 'The older candles could not be read just now, so the chart is live again.'

/** The toast when a timeframe switch leaves the picked trade behind: "Trade 14 is older than the 15m candles the desk can read (they start 26 Oct). It is on 1h." */
export function switchLostWords(no: number, to: string, firstT: number, from: string): string {
  return `Trade ${no} is older than the ${to} candles the desk can read (they start ${whenWords(firstT, true)}). It is on ${from}.`
}

// ---- Presses ---------------------------------------------------------------------------------------------------------

/** What a Trades pick or a trade step knows of the chart it is pressed on. */
export type TradePress = {
  coin: string
  /** The chart's interval. */
  interval: string
  /** The live chart's own candles (the chart atom's). */
  live: readonly Candle[]
  /** Candles in view at the member's own zoom. */
  n: number
  /** The trade picked now, if any. */
  pick: PickedTrade | null
  /** The menu's page now. */
  page?: number
  /** The desktop chart: its candle width now, the pane's zoom steps, and the candles in view at each, so a long trade is framed by stepping down. */
  pitch?: number
  pitches?: readonly number[]
  countAt?: (pitch: number) => number
  /** Whether a layer ("test", "swarm") is still on the coin's chart: a list whose layer was taken off is not used. */
  has?: HasLayer
}

export type TradeDeps = ReachRead & {
  setPicked: (p: PickedTrade | null) => Promise<unknown>
  /** The looked-back place; null is the live view. A pick is kept either way. */
  setPast: (p: PastView | null) => Promise<unknown>
  /** The menu's page. */
  setPage: (page: number) => Promise<unknown>
  /** The candle width a picked long trade is framed at; 0 keeps the member's own zoom. */
  setFramePitch: (pitch: number) => Promise<unknown>
  /** Opens the coin's chart on another interval ("All trades on 1h"). */
  showChart: (coin: string, interval: string) => Promise<unknown>
  toast: (text: string) => unknown
}

/**
 * Frames one row's trade on the chart: reads older candles when the trade is before those at hand (the one fill),
 * steps the zoom down for a long trade, and sets the pick, the page and the looked-back place. A trade older than
 * every candle the chart can read says so in a toast and changes nothing; so does a read that failed, in its own
 * words (the trade may well be within reach). Returns the row's drawn times and the candles in view it was framed
 * for, or null.
 */
async function frameRow(deps: TradeDeps, p: TradePress, list: TestList, row: TestRow): Promise<{ drawn: [number, number]; n: number; end: number | null } | null> {
  let all = reachAll(p.coin, p.interval, p.live)
  // Whether every candle the chart can read is at hand: only then is a trade before them "older than the chart can show".
  let isWhole = !reachNeedsFill(p.coin, p.interval, p.live)
  if ((all[0]?.t ?? Infinity) > row.t && !isWhole) {
    isWhole = (await fillReach(deps, p.coin, p.interval, p.live).catch(() => null))?.isAll === true
    all = reachAll(p.coin, p.interval, p.live)
  }
  const drawn = rowDrawn(list, row, all)
  if (!drawn) {
    deps.toast(isWhole ? tooOldWords(row, list.rows.length) : TRADE_READ_FAILED)
    return null
  }
  const i1 = Math.max(0, all.findLastIndex(k => k.t <= drawn[0]))
  const i2 = Math.max(i1, all.findLastIndex(k => k.t <= drawn[1]))
  let n = Math.max(1, Math.round(p.n))
  let frame = 0
  if (p.pitch !== undefined && p.pitches && p.countAt) {
    const pitch = framePitchFor(i2 - i1 + 1, p.pitch, p.pitches, p.countAt)
    if (pitch !== p.pitch) [frame, n] = [pitch, Math.max(1, Math.round(p.countAt(pitch)))]
  }
  const end = frameEnd(all, drawn[0], drawn[1], n)
  await deps.setFramePitch(frame)
  await deps.setPicked({ coin: p.coin, interval: p.interval, key: rowKey(row), layer: list.layer })
  await deps.setPage(pageOfRow(list, rowKey(row)))
  await deps.setPast(end === null ? null : { coin: p.coin, interval: p.interval, end })
  return { drawn, n, end }
}

/**
 * The Trades menu's pick, for the value picked: a trade's key frames and highlights that trade from its own row (so
 * one outside the layer's newest 20, or older than the live chart's candles, is found and drawn); "newest" the newest
 * one; "older" and "newer" turn the page; "all" opens the chart on the test's own interval; "list:swarm" shows the
 * coin's other list (its first page, no trade picked, the chart where it is); "none" (the header) drops the pick. The
 * list is the picked trade's own, else the coin's newest (menuList). Returns the row framed, or null.
 */
export function makePickTrade(deps: TradeDeps): (value: string, p: TradePress) => Promise<TestRow | null> {
  return async (value, p) => {
    const list = menuList(p.coin, p.pick, p.has)
    if (value === MENU.none || !list) {
      await deps.setPicked(null)
      await deps.setFramePitch(0)
      return null
    }
    if (value === MENU.older || value === MENU.newer) {
      const page = Math.max(0, Math.min(pagesOf(list) - 1, Math.round(p.page ?? 0) + (value === MENU.older ? 1 : -1)))
      await deps.setPage(page)
      return null
    }
    if (value === MENU.all) {
      await deps.showChart(p.coin, list.interval)
      return null
    }
    if (value.startsWith(MENU.list)) {
      const other = listsOn(p.coin, p.has).find(l => l.layer === value.slice(MENU.list.length))
      if (other) {
        await deps.setFramePitch(0)
        await deps.setPage(0)
        await deps.setPicked(listPick(p.coin, p.interval, other.layer))
      }
      return null
    }
    const row = value === MENU.newest ? list.rows[list.rows.length - 1] : list.rows.find(r => rowKey(r) === value)
    if (!row) {
      await deps.setPicked(null)
      return null
    }
    return (await frameRow(deps, p, list, row)) ? row : null
  }
}

/**
 * The terminal's Prev trade and Next trade (and the same step anywhere): one trade back or on through the FULL list
 * from the one picked, the newest when none is; each framed as a pick frames it. `setCursor`, when given, gets the
 * open time of the candle the entry is drawn on, so the surface can put its readout there. Returns the row stepped to.
 */
export function makeStepTrade(deps: TradeDeps & { setCursor?: (entryT: number) => Promise<unknown> }): (dir: 1 | -1, p: TradePress) => Promise<TestRow | null> {
  return async (dir, p) => {
    const list = menuList(p.coin, p.pick, p.has)
    if (!list || list.rows.length === 0) return null
    const at = p.pick && p.pick.coin === p.coin ? list.rows.findIndex(r => rowKey(r) === p.pick?.key) : -1
    const row = list.rows[at < 0 ? list.rows.length - 1 : Math.max(0, Math.min(list.rows.length - 1, at + dir))]
    if (!row) return null
    const framed = await frameRow(deps, p, list, row)
    if (!framed) return null
    await deps.setCursor?.(framed.drawn[0])
    return row
  }
}

// ---- A timeframe switch ----------------------------------------------------------------------------------------------

/**
 * What a switch of interval on the same coin keeps (replay off): the pick, by its interval-free key, now on the new
 * interval; and a looked-back view's right-hand time (the last moment in view stays the last: the end of an hour is its
 * last quarter on 15m, and the 4h candle holding it on 4h). Nothing is kept in practice or across coins: the caller
 * goes live there, as before.
 */
export function keepOnSwitch(view: { coin: string; interval: string; to: string; toCoin?: string; replay?: number }, pick: PickedTrade | null, past: PastView | null): { pick: PickedTrade | null; past: PastView | null } {
  if ((view.replay ?? 0) > 0 || (view.toCoin !== undefined && view.toCoin !== view.coin) || view.to === view.interval) return { pick: null, past: null }
  const isMine = (x: { coin: string; interval: string } | null): boolean => x !== null && x.coin === view.coin && x.interval === view.interval
  const [from, to] = [INTERVALS[view.interval] ?? 0, INTERVALS[view.to] ?? 0]
  // To a longer interval the time stays as it is: landSwitch puts it on the open of the longer candle holding it, so
  // the way back ends inside that same candle and a round trip never drifts later.
  return {
    pick: pick && isMine(pick) ? { ...pick, interval: view.to } : null,
    past: past && isMine(past) ? { coin: view.coin, interval: view.to, end: past.end + Math.max(0, from - to) } : null,
  }
}

/**
 * Where the kept pick and place land once the new interval's candles are at hand (`all`: the cache and the live
 * candles together; `isAll`: nothing older can be read). The picked trade is framed from its row; a place or trade
 * older than these candles asks for the one fill (`needsFill`) while more can be read, and after that goes live with
 * a toast naming where the candles start. A place kept lands on the open of the candle that holds it (a 16:15 quarter
 * on 1h is the 16:00 candle), so the next switch counts from a real candle. `from`: the interval switched from; `has`:
 * whether a list's layer is still on the chart.
 */
export function landSwitch(kept: { pick: PickedTrade | null; past: PastView | null }, o: { coin: string; interval: string; from: string; all: readonly Candle[]; isAll: boolean; n?: number; has?: HasLayer }): { pick: PickedTrade | null; past: PastView | null; needsFill: boolean; toast: string | null } {
  const first = o.all[0]
  if (!first) return { ...kept, needsFill: false, toast: null }
  const n = Math.max(1, Math.round(o.n ?? FRAME_DEFAULT))
  const list = kept.pick ? menuList(o.coin, kept.pick, o.has) : null
  const row = kept.pick ? list?.rows.find(r => rowKey(r) === kept.pick?.key) : undefined
  if (kept.pick && list && row) {
    const drawn = rowDrawn(list, row, o.all)
    if (!drawn) {
      if (!o.isAll) return { ...kept, needsFill: true, toast: null }
      return { pick: null, past: null, needsFill: false, toast: switchLostWords(row.no, o.interval, first.t, o.from) }
    }
    // The picked trade is framed again: its place wins over the looked-back one.
    const end = frameEnd(o.all, drawn[0], drawn[1], n)
    return { pick: kept.pick, past: end === null ? null : { coin: o.coin, interval: o.interval, end }, needsFill: false, toast: null }
  }
  if (kept.past && kept.past.end < first.t) {
    if (!o.isAll) return { ...kept, needsFill: true, toast: null }
    return { pick: kept.pick, past: null, needsFill: false, toast: `The ${o.interval} candles the desk can read start ${whenWords(first.t, true)}, so the chart is live again. That place is on ${o.from}.` }
  }
  const at = kept.past ? o.all.findLast(k => k.t <= (kept.past as PastView).end) : undefined
  return { pick: kept.pick, past: kept.past && at ? { ...kept.past, end: at.t } : kept.past, needsFill: false, toast: null }
}

// ---- Words for chart_read --------------------------------------------------------------------------------------------

/**
 * A trade in one line as the chart's hover says it, for chart_read: "Trade 11 on 1h · in 15 Nov 09:00 at 97,412 · out
 * 21:00 at 97,101 · Won 0.2% · closed by the rule" (" on 1h" only on a chart of another interval).
 */
export function rowLine(list: TestList, row: TestRow, chartInterval: string): string {
  return tradeLine(rowInfo(row, list.rows.length), row.t, row.t2, /[dwM]$/.test(list.interval), false, list.interval === chartInterval ? '' : list.interval)
}

/**
 * Where a trade made on one interval sits on a chart of another: "made on 1h, shown on 15m, drawn on the 09:45
 * candle" (the candle its entry is drawn on: the one that closes with the test's own); '' on the test's own interval.
 */
export function madeShownWords(list: TestList, row: TestRow, chartInterval: string, candles: readonly Candle[]): string {
  if (list.interval === chartInterval) return ''
  const drawn = rowDrawn(list, row, candles)
  const head = `made on ${list.interval}, shown on ${chartInterval}`
  if (!drawn) return `${head}, older than the candles on the chart`
  const isDaily = /[dwM]$/.test(chartInterval)
  return `${head}, drawn on the ${isDaily ? whenWords(drawn[0], true) : new Date(drawn[0]).toISOString().slice(11, 16)} candle`
}

/** The rows chart_read gives with `trades: true`: a header line, then up to `max` trades newest first as CSV. */
export function listReport(list: TestList, rows: readonly TestRow[], max = TEST_PAGE): string[] {
  const shown = [...rows].reverse().slice(0, max)
  if (shown.length === 0) return []
  const what = list.layer === 'swarm' ? 'Swarm trades' : 'Test trades'
  return [
    `${what} on ${list.interval} (newest first, ${shown.length} of ${rows.length}; times are the opens of the test's own candles, UTC):`,
    'trade,entry_candle_utc,exit_candle_utc,side,entry,exit,result,closed',
    ...shown.map(r => [r.no, isoMinute(r.t), isoMinute(r.t2), r.side, fmtPrice(r.entry).replace(/,/g, ''), fmtPrice(r.exit).replace(/,/g, ''), resultWords(r.ret), quoted(r.how)].join(',')),
  ]
}
