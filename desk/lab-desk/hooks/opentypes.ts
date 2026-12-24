// The shared ground of 1.5.7: what the pane shows (its view), the member's open trades as one list of rows, the names of
// the accounts, and the way back to the chart. The values kept in $.state are declared in types/index.d.ts (that file may
// take no import) and given again here, so every module of the desk takes them from one place.

import { atom, read, update } from 'claude-code'
import type { EngineInterface } from 'claude-code'

import type { CloseCause, DeskView, LiveView, OpenList, OpenOrder, OpenTrade, StopState, TradeEnd } from '../types'

export type { CloseCause, DeskView, LiveHealth, LiveOpen, LiveState, LiveTrade, LiveView, OpenList, OpenOrder, OpenRead, OpenTrade, StopState, TradeEnd, ViewName } from '../types'

// ---- accounts ------------------------------------------------------------------------------------------------------

/** An account's tag as a row shows it: '' is the member's own Hyperliquid account; later an exchange's own name, 8 letters at most. */
export type Account = string
/** The member's own account has no tag: it is the default. */
export const OWN = ''
/** Play money always carries this word: in every row, on every chart tag, in every reply. */
export const PLAY = 'play'
/** The full names, said once: in a list's head, in the full list and in replies. */
export const PLAY_TESTNET = 'Binance test, play money'
export const PLAY_PRACTICE = 'Practice account, play money'
export const PLAY_FAKE = 'Fake exchange on this PC, play money'

/** The full name of the program's account. */
export const playName = (s: { venue: 'practice' | 'testnet'; isFake: boolean }): string => (s.venue === 'practice' ? PLAY_PRACTICE : s.isFake ? PLAY_FAKE : PLAY_TESTNET)

// ---- the view ------------------------------------------------------------------------------------------------------

/** The chart is shown: what the pane starts with, and what every change of the chart leads back to. */
export const CHART_VIEW: DeskView = { name: 'chart', tab: 'mine', page: 0 }

// The engine takes an atom only from the file it is declared in, never an imported one (a module that reads an imported
// atom does not load). So these stay here, and every other file asks through the functions below.
const deskView = atom({ plugin: 'lab-desk', key: 'view' } as const, CHART_VIEW, { shape: 'view-1' })
const openList = atom({ plugin: 'lab-desk', key: 'openList' } as const, null, { shape: 'openList-1' })
const openHide = atom({ plugin: 'lab-desk', key: 'openHide' } as const, false)
/** The program's state as the desk last read it: the same value register.tsx keeps under this key and shape. */
const liveFeed = atom({ plugin: 'lab-desk', key: 'liveFeed' } as const, null, { shape: 'live-1' })

/** What stands in the chart's place in the pane now. */
export async function viewNow($: EngineInterface): Promise<DeskView> {
  return read($, deskView)
}

/** Shows a view, by a press, a typed word or a tool. The same view and page again writes nothing. */
export async function showView($: EngineInterface, next: DeskView): Promise<void> {
  const was = await read($, deskView)
  if (was.name === next.name && was.tab === next.tab && was.page === next.page) return
  await update($, deskView, () => next)
}

/**
 * Back to the chart, when a list stands in its place: one line at every door that changes the chart by a press, a typed
 * word or a tool. Never from a timer: a beat, an alert or a layer written in the background must not take the list away
 * from someone who reads it. With the chart shown it writes nothing, so nothing is drawn again.
 */
export async function toChartView($: EngineInterface): Promise<void> {
  if ((await read($, deskView)).name === CHART_VIEW.name) return
  await update($, deskView, () => CHART_VIEW)
}

/** The structure of the Open trades list, without a price; null before any read. */
export async function openListNow($: EngineInterface): Promise<OpenList | null> {
  return read($, openList)
}

/** Keeps the list's structure; true when it differed. The same one again writes nothing: an equal write draws the pane anew too. */
export async function setOpenList($: EngineInterface, next: OpenList | null): Promise<boolean> {
  if (JSON.stringify(await read($, openList)) === JSON.stringify(next)) return false
  await update($, openList, () => next)
  return true
}

/** The saved note behind the switch of the Open trades block (true: hidden). */
export const OPEN_HIDE = 'openHide'

/** Whether the Open trades block is hidden: a mirror of the saved note, so the pane can ask while it draws. */
export async function isOpenHidden($: EngineInterface): Promise<boolean> {
  return read($, openHide)
}
export async function setOpenHidden($: EngineInterface, isHidden: boolean): Promise<void> {
  if ((await read($, openHide)) !== isHidden) await update($, openHide, () => isHidden)
}

/** The member's own program as last read; null until one was seen. Its reader (livefeed.ts, register.tsx) is the one that writes it. */
export async function programNow($: EngineInterface): Promise<LiveView | null> {
  return read($, liveFeed)
}

// ---- rows ----------------------------------------------------------------------------------------------------------

/**
 * What a row is: a trade (own or play), a coin with resting orders and no trade, the program's row while it has no trade
 * (waiting, trouble, not running, stopped), or the one line for orders on markets the desk has no chart for.
 */
export type RowKind = 'trade' | 'orders' | 'program' | 'others'

/**
 * One row of the Open trades list, with all that any of its forms says: the rail, the lines under the chart, a button, a
 * terminal line, the full list and the reply. Numbers only, no words; null is "not known", shown as "-" or left out.
 */
export type Row = {
  kind: RowKind
  /** What a press opens and a button is known by: account, coin and side (rowId), never its place in the list. */
  id: string
  /** Its number, the same in the pane, in the terminal's digits and in the reply, from 1; 0 for a line that opens nothing. */
  no: number
  account: Account
  /** Hyperliquid's name ("xyz:GOLD"); '' for 'others'. */
  coin: string
  /** The timeframe a press opens it on (a program's rule has its own); null keeps the chart's. */
  interval: string | null
  side: 'long' | 'short' | null
  size: number | null
  entry: number | null
  /** 'open', or as OpenTrade has it: 'checking' (not in the last read) and 'closed' (dim, with `end`). */
  state: 'open' | 'checking' | 'closed'
  end: TradeEnd | null
  /** Of an older read, since the last one failed: drawn dim, its move "-". */
  isOld: boolean
  /** Its stop; null for a row without a trade. */
  stop: StopState | null
  /** The nearest take profit (a closing limit order counts as one), and how many there are; null for none. */
  take: { px: number; count: number } | null
  /** Resting orders that are no cell of the row: "+1 order". Every resting order is a cell or is counted. */
  more: number
  /** All its resting orders, for the full list, the reply and an orders row's own words. */
  orders: OpenOrder[]
  liquidation: number | null
  /** The price now (the chart's last close for its coin, else the mark price) and the move from the entry in the trade's direction, in %. */
  price: number | null
  move: number | null
  /** The open result in $; always null for play money. */
  money: number | null
  /** The move is worked out from another exchange's price: said with "about", without money. */
  isAbout: boolean
  /** When it was opened (ms). */
  since: number | null
  /** A program's trade: when its rule ends it at the latest (ms). */
  endsBy: number | null
  /** The program behind the row (its state, whether it runs, its trouble); null for the member's own. */
  program: LiveView | null
}

/** Prices now by Hyperliquid's coin name; a coin that is not in it has no known price. */
export type Prices = Readonly<Record<string, number>>

/** hooks/openrows.ts, openRows: the rows in their one order, numbered. Own trades by size x entry, coins with orders only, the program last. */
export type OpenRows = (positions: readonly OpenTrade[], orders: readonly OpenOrder[], program: LiveView | null, prices: Prices) => Row[]

/** A row's identity. */
export const rowId = (account: Account, coin: string, side: 'long' | 'short' | null): string => `${account}|${coin}|${side ?? ''}`

/**
 * The stop of the program's open trade, as its state file says it: its `health` part when it has one, else today's
 * fields. Null when nothing is open. (The member's own trades: stopState in hooks/openreads.ts.)
 */
export function programStop(v: LiveView): StopState | null {
  const said = v.state.health?.stop ?? null
  if (said === 'asked') return { is: 'asked' }
  const p = v.state.open
  if (!p) return null
  if (p.stop === null) return { is: 'none' }
  const px = p.stop
  if (said === 'not known') return { is: 'unread', px }
  if (said === 'watched here' || (said === null && v.state.venue === 'practice')) return { is: v.isRunning ? 'watched' : 'unwatched', px }
  const isResting = said === null ? p.isStopResting : said === 'resting'
  if (!isResting) return { is: 'unset', px }
  return v.isRunning ? { is: 'stop', px, count: 1 } : { is: 'kept', px }
}

/** The program's own word for how a trade closed, as a cause. */
export const programCause = (why: 'stop' | 'take' | 'rule' | 'hold' | 'hand'): CloseCause => (why === 'hold' ? 'time' : why)
