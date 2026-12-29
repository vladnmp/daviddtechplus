// The terminal chart with indicators: the candle chart from draw.ts, a legend row over it, indicator
// lines as braille dots in the cells the candles leave empty, and up to two panes under it (RSI, MACD,
// ATR) carved from the same Raster. Pure: no `$`.

import { fmtPrice } from './data'
import type { ChartInput } from './draw'
import { DEFAULT, LABEL, LINE_BELOW, PALETTES, candleIndexAt, candleStep, chartCells, layoutFor, lineCells } from './draw'
import type { Mark, TradeFocus } from '../types'
import type { Study } from './indicators'
import { compareStudy, fmtStudy, tail } from './indicators'
import { fibPrices, fmtMark, noteAt, planOutcome, planSide, planTags, trendAt } from './marks'
import { TRADE_INK } from './fills'
import { LIVE_INK, fillPrice } from './livefeed'
import type { DrawnPosition, NamedMarks, OrderLine } from './svg'
import { INKS, INK_SLOTS, isFillDot, onCandle, orderWords, ordersShown } from './svg'

type Cell = [number, number, number]

const GRID = 0x5f6670
/** Marks Claude or /lab-mark drew: light grey, so they read apart from the indicator inks. */
const MARK = 0xc8ccd4
/** Rows one lower pane takes: a title row and five rows of line. */
export const PANE_ROWS = 6
/** The candle chart keeps at least this many rows; lower panes give way first. */
const MIN_PRICE_ROWS = 8
/** Braille with both dot columns lit at one of four heights: ⠉ ⠒ ⠤ ⣀. */
const LEVELS = [0x09, 0x12, 0x24, 0xc0] as const
const LEFT = [0x01, 0x02, 0x04, 0x40] as const
const RIGHT = [0x08, 0x10, 0x20, 0x80] as const

const inkNum = (h: string) => parseInt(h.slice(1), 16)

/**
 * `position`: the member's open position (live chart only, never in practice): four labelled rows, no zones.
 * `pickedKey`: the trade stepped to with Prev trade and Next trade (its key: entry time, exit time, number): its exit
 * gets a cell of its own and a bracket runs under its candles, from the way in to the way out.
 */
export type DeskCellsInput = ChartInput &
  TradeFocus & {
    studies?: readonly Study[]
    marks?: readonly Mark[]
    position?: DrawnPosition | null
    /** Whose open position it is, before "stop" and "take profit", when the look does not say (DrawnPosition.owner): "Your" when absent. */
    owner?: string
    /** The member's resting orders that would open a trade or add to one, as on the desktop chart (DeskInput.orders). */
    orders?: readonly OrderLine[]
    /** Set by pastInput: the chart ends before the newest candle. */
    past?: boolean
    /** The Lab's layers with the candle length each was made on (`step`) and their marks: arrows of one made on shorter candles than the chart's merge, one a candle ("x3"). */
    named?: readonly Pick<NamedMarks, 'step' | 'marks' | 'also' | 'note'>[]
  }

/** The terminal legend's glyphs: a line for an indicator drawn as a line, a square for one that fills (a band). */
export const LEGEND_LINE = 0x2501
export const LEGEND_FILL = 0x25aa
/** The stepped trade's way out: a diamond at its exit price. */
export const EXIT_CELL = 0x25c6

/** How the rows split: legend, candles, lower panes; `left`: the lower panes the rows had no room for (named in the row over the candles, or in the kept pane's title). */
export function rowPlan(rows: number, studies: readonly Study[], hasCompare = false, hasNote = false): { legend: number; price: number; lowers: Study[]; left: Study[] } {
  const hasPrice = hasCompare || hasNote || studies.some(s => s.pane === 'price')
  const all = studies.filter(s => s.pane === 'lower').slice(0, 2)
  let lowers = all
  let legend = hasPrice && rows >= MIN_PRICE_ROWS + 1 ? 1 : 0
  while (lowers.length > 0 && rows - legend - PANE_ROWS * lowers.length < MIN_PRICE_ROWS) lowers = lowers.slice(0, -1)
  const left = all.slice(lowers.length)
  if (left.length > 0 && lowers.length === 0 && rows >= MIN_PRICE_ROWS + 1) legend = 1
  return { legend, price: rows - legend - PANE_ROWS * lowers.length, lowers, left }
}

/** "MACD 12 26 9 needs a taller pane", the longest form first; the last one fits a chart of LINE_BELOW columns. */
const leftForms = (left: readonly Study[]): string[] => {
  const names = (of: (s: Study) => string) => left.map(of).join(', ')
  const s = left.length > 1 ? '' : 's'
  const short = names(e => e.label.split(' ')[0] as string)
  return left.length === 0 ? [] : [...[names(e => e.label), short].map(n => `${n} need${s} a taller pane`), `${short}: taller pane`, `${left.length} more need${s} a taller pane`, `+${left.length} hidden`]
}
const NARROW = 'Indicators need a wider pane'

/** The narrow terminal pane's line chart draws the price alone: with indicators on, its top row says so. */
export function narrowCells(input: DeskCellsInput, columns: number, rows: number): Cell[] {
  if ((input.studies ?? []).length === 0 || rows <= MIN_PRICE_ROWS || columns < NARROW.length) return lineCells(input, columns, rows)
  return [...Array.from({ length: columns }, (_, x): Cell => [x < NARROW.length ? NARROW.charCodeAt(x) : 0x20, LABEL, DEFAULT]), ...lineCells(input, columns, rows - 1)]
}

/** A terminal chart as drawn: its cells, and whether something else than an indicator takes the row over the candles. */
export type Room = { columns: number; rows: number; hasRow: boolean }
/** What a terminal chart of that size leaves out, for the answers that name what is on it; '' when all of it is drawn. */
export function leftSaid(studies: readonly Study[], room: Room): string {
  if (studies.length > 0 && room.columns < LINE_BELOW) return `The pane is too narrow to draw ${studies.length > 1 ? 'them' : 'it'}: with ${LINE_BELOW} columns or more ${studies.length > 1 ? 'they show' : 'it shows'}.`
  const { left } = rowPlan(room.rows, studies, room.hasRow)
  return left.length === 0 ? '' : `${left.map(s => s.label).join(' and ')} need${left.length > 1 ? '' : 's'} a taller pane to be drawn.`
}

/** The cells of the whole chart `columns` x `rows`, row-major, ready to pack. */
export function deskCells(input: DeskCellsInput, columns: number, rows: number): Cell[] {
  const studies = input.studies ?? []
  const marks = input.marks ?? []
  const orders = ordersShown(input.orders ?? [], input.candles.at(-1)?.c ?? 0)
  if (studies.length === 0 && marks.length === 0 && !input.compare && !input.position && orders.length === 0) return chartCells(input, columns, rows)
  const pal = input.palette ?? PALETTES.classic
  const inks = (pal === PALETTES.colorblind ? INKS.colorblind : INKS.classic).map(inkNum)
  const L = layoutFor(input, columns)
  // The program's trades of another exchange say so in the legend row while one of them is in view.
  const [firstT, lastT] = [L.shown[0]?.t ?? Infinity, (L.shown.at(-1)?.t ?? -Infinity) + Math.max(1, candleStep(input.candles))]
  const isSeen = (m: Mark) => m.t !== undefined && m.t < lastT && (m.t2 ?? m.t) >= firstT
  const note = (input.named ?? []).find(e => e.note && [...(e.marks ?? []), ...(e.also ?? [])].some(isSeen))?.note
  // The Compare line needs the legend row like a price indicator.
  const plan = rowPlan(rows, studies, !!input.compare, note !== undefined)
  const main = chartCells(input, columns, plan.price)
  const shown = L.shown.length
  const start = L.plot - shown
  const cmp = input.compare ? compareStudy(input.compare.coin, input.candles, input.compare.candles, input.compare.from) : null
  const priceStudies = [...studies.filter(s => s.pane === 'price'), ...(cmp ? [cmp] : [])].map(s => tail(s, shown))
  const lowers = plan.lowers.map(s => tail(s, shown))

  // Ink per study, as on the desktop chart: line studies take slots 1-4 in order, then 7 and 8.
  const inkOf = new Map<string, number>()
  let slot = 0
  for (const s of studies) if (s.kind !== 'supertrend') inkOf.set(s.id, inks[INK_SLOTS[slot++ % INK_SLOTS.length] ?? 0] ?? LABEL)

  // Price studies over the candles, only where a cell is empty or holds the last-price dots.
  const dotRows = plan.price * 4
  const dotY = (p: number) => Math.round(((L.hi - p) / (L.hi - L.lo)) * (dotRows - 1))
  // A joined braille line: the left dots climb from the last point, the right dot marks this one; a dashed series
  // (bands' middles) keeps short dashes. Supertrend breaks where it flips sides.
  const dot = (x: number, dy: number, bit: number, color: number) => {
    if (dy < 0 || dy >= dotRows || x < 0 || x >= L.plot) return
    const at = Math.floor(dy / 4) * columns + x
    const cur = main[at]
    if (!cur) return
    const isFree = cur[0] === 0x20 || cur[0] === 0x2508
    const isOurs = cur[0] >= 0x2800 && cur[0] <= 0x28ff
    if (!isFree && !isOurs) return
    main[at] = [0x2800 + ((isOurs ? cur[0] - 0x2800 : 0) | bit), isOurs ? cur[1] : color, cur[2]]
  }
  for (const s of priceStudies) {
    s.series.forEach(se => {
      let prev: number | null = null
      let prevSide: number | null = null
      se.values.forEach((v, i) => {
        if (v === null || v === undefined || !Number.isFinite(v)) {
          prev = null
          return
        }
        const dy = dotY(v)
        const x = start + i
        const side = s.side?.[i] ?? 1
        const color = s.ink ? inkNum(s.ink) : s.kind === 'supertrend' ? (side === 1 ? inks[4] : inks[5]) ?? LABEL : inkOf.get(s.id) ?? LABEL
        if (se.style === 'dash') {
          dot(x, dy, LEVELS[((dy % 4) + 4) % 4] ?? 0, color)
          return
        }
        const from = prev !== null && prevSide === side ? prev : dy
        const lo = Math.max(0, Math.min(from, dy))
        const hi = Math.min(dotRows - 1, Math.max(from, dy))
        for (let d = lo; d <= hi; d++) dot(x, d, LEFT[d % 4] ?? 0, color)
        dot(x, dy, RIGHT[((dy % 4) + 4) % 4] ?? 0, color)
        prev = dy
        prevSide = side
      })
    })
  }

  // Marks: a level is a ╌ row with its label at the left, a zone its two ┄ edges, a note ▼ over its candle.
  // They only take empty cells, so the candles stay readable.
  const rowOf = (p: number) => Math.floor(dotY(p) / 4)
  const put = (x: number, y: number, cp: number) => {
    if (x < 0 || x >= L.plot || y < 0 || y >= plan.price) return false
    const cur = main[y * columns + x]
    if (!cur || (cur[0] !== 0x20 && cur[0] !== 0x2508)) return false
    main[y * columns + x] = [cp, MARK, cur[2]]
    return true
  }
  const isFree = (x: number, y: number) => {
    const cur = main[y * columns + x]
    return !!cur && (cur[0] === 0x20 || cur[0] === 0x2508)
  }
  // Text goes whole into the run of empty cells nearest `near`, or not at all.
  const label = (y: number, text: string, near: number): [number, number] => {
    if (y < 0 || y >= plan.price || text.length === 0) return [0, 0]
    let best = -1
    for (let x = 0; x + text.length <= L.plot; x++) {
      let ok = true
      for (let k = 0; k < text.length && ok; k++) ok = isFree(x + k, y)
      if (ok && (best < 0 || Math.abs(x - near) < Math.abs(best - near))) best = x
    }
    if (best < 0) return [0, 0]
    for (let k = 0; k < text.length; k++) put(best + k, y, text.charCodeAt(k))
    return [best, best + text.length]
  }
  const rowLine = (y: number, cp: number, text: string) => {
    const [a, b] = label(y, text, 1)
    for (let x = 0; x < L.plot; x++) if (x < a || x >= b) put(x, y, cp)
  }
  // Marks on a candle find the candle that holds their time (a note made on a shorter interval stays on its candle).
  const stepMs = candleStep(input.candles)
  const shownAt = (t: number | undefined) => (t === undefined ? -1 : candleIndexAt(L.shown, t, stepMs))
  // Arrows of a layer made on shorter candles than the chart's that land on one candle, pointing one way (a 1h test
  // on a daily chart): one arrow with how many beside it ("x3"), as the desktop chart merges them (`named` says which
  // layers those are). Merged in the drawing only: each is still one trade everywhere else.
  const shorter = new Set((input.named ?? []).filter(e => e.step !== undefined && stepMs > 0 && e.step < stepMs).flatMap(e => (e.marks ?? []).filter(p => p.kind === 'pin').map(p => `${p.t} ${p.ink ?? ''}`)))
  // The program's own arrows merge on any timeframe, as on the desktop chart, and take their cells before the others'.
  for (const m of marks) if (m.info?.play) shorter.add(`${m.t} ${LIVE_INK}`)
  const isPlayPin = (m: Mark) => m.kind === 'pin' && m.ink === LIVE_INK
  const merges = (m: Mark) => (m.dir === 'up' || m.dir === 'down') && shorter.has(`${m.t} ${m.ink ?? ''}`)
  const arrowKey = (m: Mark) => `${m.ink ?? ''} ${shownAt(m.drawT ?? m.t)} ${m.dir}`
  const arrows = new Map<string, number>()
  for (const m of marks) if (m.kind === 'pin' && merges(m) && shownAt(m.drawT ?? m.t) >= 0) arrows.set(arrowKey(m), (arrows.get(arrowKey(m)) ?? 0) + 1)
  const counted = new Set<string>()
  const counts: { x: number; y: number; text: string; color: number }[] = []
  for (const m of marks.some(isPlayPin) ? [...marks.filter(isPlayPin), ...marks.filter(m => !isPlayPin(m))] : marks) {
    if (m.kind === 'span' || m.kind === 'plan') continue
    if (m.kind === 'pin') {
      // A layer pin: ▲ under its candle, ▼ over it, • at its price, in the layer's color. With no row left under the
      // lowest candle (or over the highest) the arrow takes the other side, so it still shows.
      const i = shownAt(m.drawT ?? m.t)
      const c = L.shown[i]
      if (!c) continue
      const isArrow = m.dir === 'up' || m.dir === 'down'
      // One arrow stands for all of its layer's on this candle: the others are counted beside it, not drawn again.
      if (merges(m) && counted.has(arrowKey(m))) continue
      const under = rowOf(c.l) + 1
      const over = rowOf(c.h) - 1
      let y = m.dir === 'up' ? (under < plan.price ? under : over) : m.dir === 'down' ? (over >= 0 ? over : under) : rowOf(isFillDot(m) ? onCandle(m.price, c) : m.price)
      const x = start + i
      const cp = m.dir === 'up' ? 0x25b2 : m.dir === 'down' ? 0x25bc : 0x2022
      let isPut = put(x, y, cp)
      // The candle's own wick may reach into that row (a candle is drawn in half rows): the arrow then takes the next
      // row out, else the first free row on the other side, so a trade's way in always shows. A cell another mark
      // holds is left to it, as before.
      const held = x >= 0 && x < L.plot && y >= 0 && y < plan.price ? (main[y * columns + x]?.[0] ?? 0) : 0
      const isWick = held === 0x2502 || held === 0x2503 || (held >= 0x2575 && held <= 0x257f)
      for (const y2 of isPut || !isArrow || !isWick ? [] : m.dir === 'up' ? [under + 1, over, over - 1] : [over - 1, under, under + 1]) {
        if (!put(x, y2, cp)) continue
        ;[y, isPut] = [y2, true]
        break
      }
      if (merges(m) && isPut) counted.add(arrowKey(m))
      // A dot at a price inside its candle (a trade's close) would always be hidden: it takes that one cell instead.
      if (!isPut && m.dir === 'dot' && x >= 0 && x < L.plot && y >= 0 && y < plan.price) {
        const cur = main[y * columns + x]
        if (cur) {
          main[y * columns + x] = [cp, MARK, cur[2]]
          isPut = true
        }
      }
      if (isPut && m.ink) {
        const cur = main[y * columns + x]
        if (cur) main[y * columns + x] = [cur[0], inkNum(m.ink), cur[2]]
      }
      // How many arrows this one stands for, said once beside it (below, after every mark has its cell).
      const n = merges(m) ? (arrows.get(arrowKey(m)) ?? 1) : 1
      if (isPut && n > 1) counts.push({ x, y, text: `x${n}`, color: m.ink ? inkNum(m.ink) : MARK })
      continue
    }
    if (m.kind === 'fib') {
      // Each retracement level a dotted row, labelled "0.618".
      for (const f of fibPrices(m)) rowLine(rowOf(f.price), 0x2508, ` ${f.r === 0 || f.r === 1 ? String(f.r) : f.r.toFixed(3).replace(/0+$/, '')} `)
      continue
    }
    if (m.kind === 'trend') {
      // A trend line is a dot on every candle from its first point on, carried to the right edge.
      L.shown.forEach((c, i) => {
        if (m.t === undefined || c.t < m.t) return
        const p = trendAt(m, c.t)
        if (p !== null && p <= L.hi && p >= L.lo) put(start + i, rowOf(p), 0x2022)
      })
      continue
    }
    // A line of the program's open trade is a fill or a resting order: its true price, to the cent.
    if (m.kind === 'level') rowLine(rowOf(m.price), 0x254c, ` ${m.label ? m.label + ' ' : ''}${m.ink === LIVE_INK ? fillPrice(m.price) : fmtMark(m.price)} `)
    else if (m.kind === 'zone') {
      rowLine(rowOf(m.price2 ?? m.price), 0x2504, m.label ? ` ${m.label} ` : '')
      rowLine(rowOf(m.price), 0x2504, '')
    } else if (m.t !== undefined) {
      // A note put on a longer chart sits on the candle inside it that holds its price (noteAt, among all the candles).
      const i = shownAt(m.drawT ?? noteAt(m, input.candles, stepMs))
      const c = L.shown[i]
      if (!c) continue
      // ▼ over the candle with the label over it; when the top leaves no row for the label (the highest candles), ▲
      // under the candle with the label under it. A label with no free row sits beside its arrow.
      const over = rowOf(c.h) - 1
      const under = rowOf(c.l) + 1
      let isOver = over - 1 >= 0 || under + 1 >= plan.price
      let y = isOver ? over : under
      const x = start + i
      let isPut = put(x, y, isOver ? 0x25bc : 0x25b2)
      // A member's note is never dropped. Where an indicator's line holds its cell, the note takes it (a mark wins over
      // an average); where anything else does, it goes to the nearest free row on that side, then on the other side.
      const at = x >= 0 && x < L.plot && y >= 0 && y < plan.price ? main[y * columns + x] : undefined
      if (!isPut && at && at[0] >= 0x2800 && at[0] <= 0x28ff) {
        main[y * columns + x] = [isOver ? 0x25bc : 0x25b2, MARK, at[2]]
        isPut = true
      }
      for (const [side, y2] of isPut ? [] : ([[isOver, isOver ? over - 1 : under + 1], [isOver, isOver ? over - 2 : under + 2], [!isOver, isOver ? under : over], [!isOver, isOver ? under + 1 : over - 1]] as const)) {
        if (!put(x, y2, side ? 0x25bc : 0x25b2)) continue
        ;[isOver, y, isPut] = [side, y2, true]
        break
      }
      if (isPut) {
        const text = m.label.slice(0, 16)
        const [a, b] = label(isOver ? y - 1 : y + 1, text, x - Math.floor(text.length / 2))
        if (a === b) label(y, text, x + 2)
      }
    }
  }

  // The open position: a row per price from the candle it opened on (the left edge when that is off the chart or not
  // known), its words at the left of the row in its colour: the entry in the plain ink, the stop and liquidation in
  // the down colour, the take profit in the up. Two prices on one row share it ("Entry 47,120 · Your stop 46,900"); a
  // price off the scale keeps its words on the top or bottom row with an arrow, without a line. A plan (a drawing
  // only) the same way from the candle it starts on, in its own words: "Take profit 49,005 · +4.0%", "Entry 47,120",
  // "Stop 45,235 · −4.0%"; its rows end on the candle that reached its stop or take profit, and one just drawn (too near
  // the right for a row) runs across the chart.
  const drawLook = (p: DrawnPosition | null, words?: { entry: string; stop: string; take: string }, endT?: number, resting: readonly OrderLine[] = []) => {
    // A plan that ended before the first candle shown is off the chart.
    const first = L.shown[0]
    if (endT !== undefined && first && endT < first.t) return
    const rowsOf = new Map<number, { parts: { s: string; color: number }[]; cp: number; color: number; isLine: boolean }>()
    const add = (price: number, s: string, color: number, cp: number) => {
      const r = rowOf(price)
      const isOff = r < 0 || r >= plan.price
      const y = r < 0 ? 0 : r >= plan.price ? plan.price - 1 : r
      const text = isOff ? `${r < 0 ? '↑' : '↓'} ${s}` : s
      const row = rowsOf.get(y)
      if (row) {
        row.parts.push({ s: text, color })
        row.isLine ||= !isOff
      } else rowsOf.set(y, { parts: [{ s: text, color }], cp, color, isLine: !isOff })
    }
    if (p) {
      const who = p.owner ?? input.owner ?? 'Your'
      const say = p.owner ? fillPrice : fmtPrice
      add(p.entry, words ? words.entry : `${p.owner ? `${p.owner} entry` : 'Entry'} ${say(p.entry)}`, DEFAULT, 0x2500)
      for (const s of p.stops) add(s, words ? words.stop : `${who} stop ${say(s)}`, pal.down, 0x2500)
      for (const t of p.takes) add(t, words ? words.take : `${who} take profit ${say(t)}`, pal.up, 0x2500)
      if (p.liquidation !== null) add(p.liquidation, `Liquidation ${fmtPrice(p.liquidation)}`, pal.down, 0x254c)
    }
    // Resting orders: a dashed row each in the colour of the member's own trades, those on the scale alone.
    for (const o of resting) if (rowOf(o.price) >= 0 && rowOf(o.price) < plan.price) add(o.price, orderWords(o), inkNum(TRADE_INK), 0x254c)
    const openAt = !p || p.from === null ? -1 : shownAt(p.from)
    const endAt = endT === undefined ? -1 : shownAt(endT)
    const xEnd = endAt < 0 ? L.plot : Math.min(L.plot, start + endAt + 1)
    const x0 = openAt < 0 || (words && endAt < 0 && L.plot - (start + openAt) < 3) ? 0 : start + openAt
    const putC = (x: number, y: number, cp: number, color: number) => {
      if (put(x, y, cp)) {
        const cur = main[y * columns + x]
        if (cur) main[y * columns + x] = [cp, color, cur[2]]
      }
    }
    // The words in the run of free cells nearest the left of the open.
    const runFor = (y: number, text: string) => {
      let at = -1
      for (let x = 0; x + text.length <= L.plot; x++) {
        let ok = true
        for (let k = 0; k < text.length && ok; k++) ok = isFree(x + k, y)
        if (ok && (at < 0 || Math.abs(x - (x0 - text.length)) < Math.abs(at - (x0 - text.length)))) at = x
      }
      return at
    }
    // Right beside another's words, a dim dot between them ("Take profit 49,005 · Your take profit 49,060").
    type Row = typeof rowsOf extends Map<number, infer R> ? R : never
    const textOf = (row: Row, pre = false, post = false) => ` ${pre ? '· ' : ''}${row.parts.map(q => q.s).join(' · ')}${post ? ' ·' : ''} `
    // A plan's words all in short words (the prices alone) when any row of them finds no room whole, as on rows the
    // open position already labels.
    if (words && [...rowsOf].some(([y, row]) => runFor(y, textOf(row)) < 0)) for (const row of rowsOf.values()) for (const q of row.parts) q.s = q.s.replace(/ · .*$/, '')
    for (const [y, row] of rowsOf) {
      const isWord = (x: number) => x >= 0 && x < L.plot && /[\p{L}\p{N}%]/u.test(String.fromCodePoint(main[y * columns + x]?.[0] ?? 0x20))
      let text = textOf(row)
      let best = runFor(y, text)
      let [pre, post] = [false, false]
      if (best >= 0 && words && (isWord(best - 1) || isWord(best + text.length))) {
        const [l, r] = [isWord(best - 1), isWord(best + text.length)]
        const t2 = textOf(row, l, r)
        const b2 = runFor(y, t2)
        if (b2 >= 0 && (!l || isWord(b2 - 1)) && (!r || isWord(b2 + t2.length))) [text, best, pre, post] = [t2, b2, l, r]
      }
      if (best >= 0) {
        let k = best + 1
        putC(best, y, 0x20, DEFAULT)
        if (pre) for (const ch of '· ') putC(k++, y, ch.charCodeAt(0), LABEL)
        row.parts.forEach((q, j) => {
          if (j > 0) for (const ch of ' · ') putC(k++, y, ch.charCodeAt(0), LABEL)
          for (const ch of q.s) putC(k++, y, ch.charCodeAt(0), q.color)
        })
        if (post) for (const ch of ' ·') putC(k++, y, ch.charCodeAt(0), LABEL)
        putC(k, y, 0x20, DEFAULT)
      }
      // The line keeps a blank cell beside any words on its row, its own or another's.
      if (row.isLine) for (let x = x0; x < xEnd; x++) if ((best < 0 || x < best || x >= best + text.length) && !isWord(x - 1) && !isWord(x + 1)) putC(x, y, row.cp, row.color)
    }
  }
  // "x3" beside an arrow that stands for three: right of it where the cells are free, else left of it, else left out.
  for (const c of counts) {
    const fits = (x0: number) => x0 >= 0 && x0 + c.text.length <= L.plot && [...c.text].every((_, k) => isFree(x0 + k, c.y))
    const x0 = fits(c.x + 1) ? c.x + 1 : fits(c.x - c.text.length) ? c.x - c.text.length : -1
    if (x0 >= 0) [...c.text].forEach((ch, k) => (main[c.y * columns + x0 + k] = [ch.charCodeAt(0), c.color, DEFAULT]))
  }

  /** A trade's way out as its cell is placed: inside the candle it closed on, whatever exchange its price is from. */
  const exitOn = (m: Mark, i: number): number => {
    const [exit, c] = [m.info?.exit ?? 0, L.shown[i]]
    return c ? onCandle(exit, c) : exit
  }
  // The trade stepped to (Prev trade, Next trade): a diamond at its exit price on the candle it closed on, in the
  // colour of its result, and a bracket under its candles from the way in to the way out. A side that is off the chart
  // leaves its corner out, so the bracket runs to that edge.
  const stepped = input.pickedKey ? marks.find(m => m.kind === 'span' && m.info !== undefined && m.t !== undefined && m.t2 !== undefined && `${m.t}:${m.t2}:${m.info.no}` === input.pickedKey) : undefined
  if (stepped && stepped.info && stepped.t !== undefined && stepped.t2 !== undefined && L.shown.length > 0) {
    const [a, b] = [stepped.drawT ?? stepped.t, stepped.drawT2 ?? stepped.t2]
    const firstT = (L.shown[0] as { t: number }).t
    const lastT = (L.shown[L.shown.length - 1] as { t: number }).t
    const isOn = b >= firstT && a < lastT + Math.max(1, stepMs)
    const i1 = a < firstT ? -1 : shownAt(a)
    const i2 = b >= lastT + Math.max(1, stepMs) ? -1 : shownAt(b)
    if (isOn) {
      const tone = stepped.info.ret > 0 ? pal.up : stepped.info.ret < 0 ? pal.down : MARK
      if (i2 >= 0) {
        const y = Math.max(0, Math.min(plan.price - 1, rowOf(exitOn(stepped, i2))))
        const cur = main[y * columns + start + i2]
        if (cur) main[y * columns + start + i2] = [EXIT_CELL, tone, cur[2]]
      }
      const from = i1 < 0 ? 0 : i1
      const to = i2 < 0 ? L.shown.length - 1 : Math.max(from, i2)
      let low = -Infinity
      for (let i = from; i <= to; i++) {
        const c = L.shown[i]
        if (c) low = Math.max(low, rowOf(c.l))
      }
      // The first row clear under the candles (an arrow may sit right under them); where they reach the bottom of the
      // chart, the bottom row, in the cells they leave free.
      const y = [low + 2, low + 1].find(r => r < plan.price) ?? plan.price - 1
      if (Number.isFinite(low)) {
        for (let i = from; i <= to; i++) {
          const isIn = i === i1
          const isOut = i === i2
          const cp = isIn && isOut ? 0x2534 : isIn ? 0x2514 : isOut ? 0x2518 : 0x2500
          if (put(start + i, y, cp)) {
            const cur = main[y * columns + start + i]
            if (cur) main[y * columns + start + i] = [cp, tone, cur[2]]
          }
        }
      }
    }
  }

  // A trade whose way in is left of the chart (a narrow terminal shows few candles) has no arrow here: the same diamond
  // marks its way out at its exit price, in the colour of its result, so a trade in view never goes unmarked.
  const firstShown = L.shown[0]
  if (firstShown) {
    for (const m of marks) {
      if (m.kind !== 'span' || !m.info || m.t === undefined || m.t2 === undefined || m === stepped || (m.drawT ?? m.t) >= firstShown.t) continue
      const i = shownAt(m.drawT2 ?? m.t2)
      if (i < 0) continue
      const y = Math.max(0, Math.min(plan.price - 1, rowOf(exitOn(m, i))))
      const cur = main[y * columns + start + i]
      if (cur) main[y * columns + start + i] = [EXIT_CELL, m.info.ret > 0 ? pal.up : m.info.ret < 0 ? pal.down : MARK, cur[2]]
    }
  }

  // The open position first: a plan's words take the room it leaves.
  if (input.position || orders.length > 0) drawLook(input.position ?? null, undefined, undefined, orders)
  for (const m of marks) {
    if (m.kind !== 'plan') continue
    // With the open position on the chart too, the plan's entry says "Plan entry", so the two entries never read alike.
    const tags = planTags(m)
    const words = input.position ? { ...tags, entry: tags.entry.replace(/^Entry/, 'Plan entry') } : tags
    const o = planOutcome(m, input.candles)
    // A plan drawn now starts on the candle it was drawn in, on any interval, as on the desktop: on the newest candle
    // when its own is not held yet, and nothing pulled onto a chart that looks back.
    const newest = input.past ? undefined : input.candles.at(-1)?.t
    const from = m.at !== undefined ? Math.max(m.t ?? 0, Math.min(m.at - 1, newest ?? m.at - 1)) : (m.given ?? m.t ?? null)
    // One that starts after the last candle shown (the chart looks back before it) is off the chart, as on the desktop.
    const end = L.shown[L.shown.length - 1]
    if (from !== null && end && from >= end.t + Math.max(1, stepMs)) continue
    drawLook({ side: planSide(m), entry: m.price, stops: m.stop === undefined ? [] : [m.stop], takes: m.take === undefined ? [] : [m.take], liquidation: null, from }, words, o.kind === 'stop' || o.kind === 'take' ? o.t : undefined)
  }

  const out: Cell[] = []
  // Legend row: "━EMA 20 64,210  ▪BB 20 2 64,900/63,300", whole entries only: a line for a line, a square for a band.
  if (plan.legend) {
    const row: Cell[] = Array.from({ length: columns }, (): Cell => [0x20, DEFAULT, DEFAULT])
    let x = 0
    const back = Math.max(0, Math.min(input.cursor, shown - 1))
    // No lower pane fits: named at the right end, and the entries keep clear of it.
    const forms = lowers.length > 0 ? [] : leftForms(plan.left)
    const least = Math.min(columns, ...forms.map(t => t.length + 2))
    const end = forms.length > 0 ? columns - least : columns
    for (const s of priceStudies) {
      const color = s.ink ? inkNum(s.ink) : s.kind === 'supertrend' ? inks[4] ?? LABEL : inkOf.get(s.id) ?? LABEL
      const vals = s.series
        .filter(se => se.style !== 'dash')
        .map(se => se.values[se.values.length - 1 - back])
        .filter((v): v is number => v !== null && v !== undefined)
        .map(v => fmtStudy(s, v, fmtPrice))
      const text = `${s.label} ${vals.length > 0 ? vals.join('/') : '…'}`
      if (x + text.length + 1 > end) break
      row[x] = [s.fill ? LEGEND_FILL : LEGEND_LINE, color, DEFAULT]
      for (let k = 0; k < text.length; k++) row[x + 1 + k] = [text.charCodeAt(k), k < s.label.length ? LABEL : color, DEFAULT]
      x += text.length + 3
    }
    const word = forms.find(t => x + t.length <= columns) ?? ''
    for (let k = 0; k < word.length; k++) row[columns - word.length + k] = [word.charCodeAt(k), LABEL, DEFAULT]
    if (note !== undefined && x + note.length + 1 <= columns - (word ? word.length + 1 : 0)) {
      row[x] = [LEGEND_FILL, inkNum(LIVE_INK), DEFAULT]
      for (let k = 0; k < note.length; k++) row[x + 1 + k] = [note.charCodeAt(k), LABEL, DEFAULT]
    }
    out.push(...row)
  }
  out.push(...main)
  lowers.forEach((s, k) => out.push(...paneCells(s, columns, L.axis, start, shown, input.cursor, (s.ink ? inkNum(s.ink) : inkOf.get(s.id)) ?? LABEL, pal.up, pal.down, k === lowers.length - 1 ? leftForms(plan.left) : [])))
  return out
}

/** One lower pane: a title row with the values (and at its right end what had no room below), then five rows of line or histogram, its scale on the right. */
function paneCells(s: Study, columns: number, axis: number, start: number, shown: number, cursor: number, ink: number, up: number, down: number, left: readonly string[]): Cell[] {
  const rows = PANE_ROWS - 1
  const cells: Cell[] = Array.from({ length: columns * PANE_ROWS }, (): Cell => [0x20, DEFAULT, DEFAULT])
  const set = (x: number, y: number, c: Cell) => {
    if (x >= 0 && x < columns && y >= 0 && y < PANE_ROWS) cells[y * columns + x] = c
  }
  const back = Math.max(0, Math.min(cursor, shown - 1))
  const at = (se: { values: (number | null)[] }) => se.values[se.values.length - 1 - back]
  // Title row: "─ RSI 14 · 61.2 ─────".
  const vals = s.series
    .map(se => {
      const v = at(se)
      if (v === null || v === undefined) return null
      return s.series.length === 1 ? fmtStudy(s, v, fmtPrice) : `${se.name} ${fmtStudy(s, v, fmtPrice)}`
    })
    .filter((x): x is string => x !== null)
  // Its values step aside where the word about a pane left out would not fit beside them.
  const full = `─ ${s.label} · ${vals.length > 0 ? vals.join(' · ') : '…'} `
  const fits = (t: string) => left.find(w => t.length + w.length + 3 <= columns)
  const title = left.length === 0 || fits(full) ? full : `─ ${s.label} `
  for (let x = 0; x < columns; x++) set(x, 0, [x < title.length ? title.charCodeAt(x) : 0x2500, x >= 2 + s.label.length && x < title.length ? ink : GRID, DEFAULT])
  const word = fits(title)
  if (word) for (let k = 0; k < word.length + 2; k++) set(columns - word.length - 3 + k, 0, [` ${word} `.charCodeAt(k), LABEL, DEFAULT])

  let lo = Infinity
  let hi = -Infinity
  for (const se of s.series) for (const v of se.values) if (v !== null && Number.isFinite(v)) {
    lo = Math.min(lo, v)
    hi = Math.max(hi, v)
  }
  if (!Number.isFinite(lo)) return cells
  const fixed = s.scale && Number.isFinite(s.scale.min) ? s.scale : null
  if (fixed) {
    lo = fixed.min
    hi = fixed.max
  } else if (s.kind === 'macd') {
    // The terminal pane draws the histogram alone, so it scales to the histogram.
    let m = 0
    for (const v of s.series[0]?.values ?? []) if (v !== null && Number.isFinite(v)) m = Math.max(m, Math.abs(v))
    lo = -(m || 1)
    hi = m || 1
  } else if (hi === lo) {
    hi += 1
    lo -= 1
  }
  const plotEnd = columns - axis
  const label = (y: number, text: string) => {
    if (axis <= 0) return
    set(plotEnd, y, [0x2502, GRID, DEFAULT])
    for (let k = 0; k < Math.min(text.length, axis - 1); k++) set(plotEnd + 1 + k, y, [text.charCodeAt(k), LABEL, DEFAULT])
  }
  for (let y = 1; y <= rows; y++) set(plotEnd, y, [0x2502, GRID, DEFAULT])

  if (s.kind === 'macd') {
    // Histogram in half blocks either side of the zero line (the middle of the five rows).
    const hist = s.series[0]?.values ?? []
    const halves = rows * 2
    const zero = halves / 2
    hist.forEach((v, i) => {
      if (v === null || v === undefined) return
      const x = start + i
      if (x < 0 || x >= plotEnd) return
      const h = Math.round((Math.abs(v) / hi) * zero)
      for (let k = 0; k < h; k++) {
        const half = v >= 0 ? zero - 1 - k : zero + k
        const y = 1 + Math.floor(half / 2)
        const cur = cells[y * columns + x]
        const isTop = half % 2 === 0
        const glyph = cur && (cur[0] === 0x2580 || cur[0] === 0x2584) ? 0x2588 : isTop ? 0x2580 : 0x2584
        set(x, y, [glyph, v >= 0 ? up : down, DEFAULT])
      }
    })
    label(1, fmtStudy(s, hi, fmtPrice))
    label(rows, fmtStudy(s, lo, fmtPrice))
    return cells
  }

  // A braille line: left dots join from the last point, right dots mark this one.
  const dots = rows * 4
  const yOf = (v: number) => Math.max(0, Math.min(dots - 1, Math.round(((hi - v) / (hi - lo)) * (dots - 1))))
  if (fixed) {
    // The outer guide levels (RSI 70/30, Stoch 80/20) as dotted rows.
    const lv = [...fixed.levels].sort((a, b) => a - b)
    for (const lvl of lv.length >= 2 ? [lv[lv.length - 1] as number, lv[0] as number] : lv) {
      const y = 1 + Math.floor(yOf(lvl) / 4)
      for (let x = 0; x < plotEnd; x++) set(x, y, [0x2508, GRID, DEFAULT])
      label(y, String(lvl))
    }
  } else {
    label(1, fmtStudy(s, hi, fmtPrice))
    label(rows, fmtStudy(s, lo, fmtPrice))
  }
  const bits = new Uint8Array(columns * rows)
  const line = s.series[0]?.values ?? []
  let prev: number | null = null
  line.forEach((v, i) => {
    const x = start + i
    if (v === null || v === undefined || x < 0 || x >= plotEnd) {
      prev = null
      return
    }
    const y = yOf(v)
    const from = prev ?? y
    for (let d = Math.min(from, y); d <= Math.max(from, y); d++) {
      const k = Math.floor(d / 4) * columns + x
      bits[k] = (bits[k] ?? 0) | (LEFT[d % 4] ?? 0)
    }
    const k = Math.floor(y / 4) * columns + x
    bits[k] = (bits[k] ?? 0) | (RIGHT[y % 4] ?? 0)
    prev = y
  })
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < plotEnd; x++) {
      const b = bits[y * columns + x] ?? 0
      if (b !== 0) set(x, y + 1, [0x2800 + b, ink, DEFAULT])
    }
  return cells
}
