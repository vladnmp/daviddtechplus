// The values lab-desk keeps in $.state, and the market data they hold.

/** One candle, numbers parsed from Hyperliquid's strings; `t` is the open time in ms. */
export type Candle = {
  t: number
  o: number
  h: number
  l: number
  c: number
  v: number
  /** The history lab only: funding over this candle's hours as %/yr (the hourly rate x 24 x 365), null where unread. */
  f?: number | null
  /** The history lab only: open interest (one side, in coins) known at this candle's close; Bybit. */
  oi?: number | null
  /** The history lab only: Deribit's DVOL (the crypto fear gauge) known at this candle's close. */
  dv?: number | null
  /** The history lab only: the VIX (the stock fear gauge) known at this candle's close; FRED. */
  vx?: number | null
}

/** One perp's live context from metaAndAssetCtxs. `funding` is the hourly rate. */
export type CoinCtx = {
  coin: string
  price: number
  prevDay: number | null
  funding: number | null
  openInterest: number | null
  dayVolume: number | null
  /** A market's fee factor (its fee a side is the tier fee times this), read live with the markets; absent on crypto. */
  feeTimes?: number
  /** Hyperliquid no longer trades it: the price is its last one. */
  isGone?: true
}

/** The last metaAndAssetCtxs read: every perp by its exact Hyperliquid name. `at` is the main read's time;
 * `xyzAt`, when markets (the xyz dex: stocks, indexes, gold, oil, currencies, named `xyz:GOLD`) are merged in, theirs. */
export type Market = { at: number; coins: Record<string, CoinCtx>; xyzAt?: number }

/** The coin laid over the chart by Compare, with its candles on the chart's interval. */
export type CompareView = {
  coin: string
  interval: string
  candles: Candle[]
  /** No longer read: both start at the leftmost candle in view (compareFor). */
  from: number
}

/** What the chart pane shows. */
export type ChartView = {
  coin: string
  interval: string
  candles: Candle[]
  at: number
  error: string | null
}

/** One step of the DaviddTech+ forecast path, % from its reference close. */
export type FanPoint = { step: number; p10: number; p25: number; p50: number; p75: number; p90: number }

export type Fan = {
  symbol: string
  steps: number
  unit: string
  /** The reference close's date (ISO), when given. */
  asOf: string | null
  /** The reference close, when the server shows prices; else the chart anchors at the last price. */
  referencePrice: number | null
  /** The live price sent as price_now and echoed by the server (at_your_price); the fan starts there. Absent on older copies. */
  livePrice?: number | null
  /** The server's 80% range at the horizon as prices at livePrice. */
  range80?: [number, number] | null
  /** The server's middle (p50) at the horizon as a price at livePrice. */
  middle?: number | null
  points: FanPoint[]
}

export type ForecastView = {
  coin: string
  /** The horizon asked for (5 or 20); a change of setting asks again. */
  horizon: number
  /** When this view was made (ms); a 'missing' or 'error' view is retried after a minute. */
  at: number
  /** 'ask': a guest account; the range waits for the person to press its button (it costs a daily request). */
  status: 'ok' | 'missing' | 'error' | 'off' | 'ask'
  fan: Fan | null
  note: string
}

/**
 * Something drawn on the chart by the person or Claude: a price level, a zone between two prices, a note on a
 * candle, a trend line through two candles (extended right), a Fibonacci retracement from one price to another, or a
 * plan: an entry with a stop and a take profit from one candle on.
 */
export type Mark = {
  coin: string
  kind: 'level' | 'zone' | 'note' | 'trend' | 'fib' | 'plan' | 'pin' | 'span'
  /** The level, the zone's low edge, the note's price, the trend line's first point, the fib's start (level 1), the plan's entry. */
  price: number
  /** A plan (TradingView's position tool, a drawing only): its stop and take profit; long when the stop is under the entry. */
  stop?: number
  take?: number
  /** The zone's high edge, the trend line's second point, the fib's end (level 0). */
  price2?: number
  /** Note: the candle's open time (ms); trend line: its first point's candle; plan: the candle it starts on. */
  t?: number
  /** Trend line: its second point's candle (ms). */
  t2?: number
  /**
   * A plan drawn without a time, or with one still to come: the moment it was drawn (ms). How it went counts only the
   * candles that open at or after it, on any interval; `t` still says where it is drawn from.
   */
  at?: number
  /** A plan given a time inside a candle: that moment (ms). How it went counts from it, not from its candle's open (`t`). */
  given?: number
  label: string
  /** Pins and spans (from layers only, never stored as marks): their layer's color. A level of the member's own program: its colour. */
  ink?: string
  /** 1.5.7, a pin of the member's own program: its label in fewer words, for when the whole one has no free place. */
  short?: string
  /** A pin: an arrow under the candle pointing up, over it pointing down, or a dot at its price. */
  dir?: 'up' | 'down' | 'dot'
  /** A span that is one Lab trade, whole on the chart: drawn as a line from its entry close to its exit close. */
  trade?: 'won' | 'lost'
  /** A span that is one Lab trade with its prices: drawn as the test picture draws a trade, by time and price. */
  info?: TradeInfo
  /**
   * Pins and spans from a layer made on a longer interval than the chart's: the open time (ms) of the candle the mark
   * is drawn on, when that is another candle than `t` names (see anchorIndex in hooks/draw.ts). `t` and `t2` stay the
   * stored times: a trade's key, its rows and its words read those; drawing reads `drawT ?? t` and `drawT2 ?? t2`.
   * Absent on the layer's own interval, on a longer one, and when the layer does not say which interval made it.
   */
  drawT?: number
  drawT2?: number
  /** A note only: the candle length (ms) of the chart it was put on, so a shorter chart finds the candle it points at. */
  step?: number
}

/**
 * One Lab trade on the chart: its number among the test's trades on the part it never saw (`of` of them), its side,
 * entry and exit prices, result (a fraction after costs), how it closed in words, and the stop and take profit
 * (fractions from the entry) when the rule had them.
 */
export type TradeInfo = {
  no: number
  of: number
  side: 'long' | 'short'
  entry: number
  exit: number
  ret: number
  how: string
  stop?: number
  take?: number
  /** Closed inside its exit candle at the stop or the take profit (the test's own Trade.why); absent, at a candle's close. */
  why?: 'stop' | 'take'
  /**
   * 1.5.7, a trade of the member's own program, play money: its words start with "Play" and give its fills to the cent,
   * and its times are the moments of the fills, so they hold on every timeframe. `on`: the exchange it was filled on
   * when that is not the chart's own ("Binance test"); null on the practice account.
   */
  play?: { on: string | null }
}

/** A pin on a candle in a layer: `t` is any time inside the candle (ms). */
/** `until`: a Lab trade's exit candle (ms); its label (the result) shows only once that candle is on the chart. */
/** `isResult`: the arrow itself tells the result (a past case, up or down): while the result is hidden it is a plain dot. */
export type LayerPin = { t: number; dir: 'up' | 'down' | 'dot'; price?: number; label?: string; until?: number; isResult?: true }

/** A shaded time span in a layer, from `t` to `t2` (ms). */
export type LayerSpan = { t: number; t2: number; label?: string; trade?: 'won' | 'lost'; info?: TradeInfo }

/**
 * Claude's own result painted on a coin's chart under a name: a line (time, value points), pins on candles and
 * shaded spans. Saved across sessions; the same name replaces it.
 */
export type Layer = {
  coin: string
  name: string
  pane: 'price' | 'lower'
  ink?: string
  points?: [number, number][]
  pins?: LayerPin[]
  spans?: LayerSpan[]
  /**
   * Paths drawn ahead of a candle (`t`, its open time): each a list of moves from its close as fractions, one per
   * candle after it, and their middle. Moments like now puts what came after each look-alike here.
   */
  ahead?: { t: number; paths: number[][]; median: number[] }
  /** When it was painted (ms). */
  at: number
  /** The candle length (ms) of the chart it was made on, one of Hyperliquid's intervals; absent on a layer kept by 1.5.3. */
  step?: number
  /**
   * 'close': its pin and span times are candle opens of things that happened at that candle's close (a test's or the
   * Swarm's entries and exits, past cases, look-alikes). Absent: its times are moments, drawn on the candle holding them.
   */
  anchor?: 'close'
  /** Its line came from `values`, one per candle of the chart it was made on, each known at that candle's close. */
  byCandle?: true
}

/** A price alert: the desk tells the person once when `coin` trades at or past `price`. */
export type PriceAlert = {
  coin: string
  dir: 'above' | 'below'
  price: number
  /** The person's own words after the price, up to 40 characters. */
  note: string
  /** When it was set (ms). */
  at: number
  /** A condition alert instead of a price: the scan text ("ta.rsi(close, 14) < 30"), judged at each candle close. */
  when?: string
  /** A condition alert's interval. */
  interval?: string
  /** A condition alert judged on the candle still forming (it can change before the close); absent, on closed candles. */
  forming?: true
}

/** The chart scrolled back: which chart, and the open time (ms) of the last candle in view. */
export type PastView = { coin: string; interval: string; end: number }

/**
 * What the hand set beside the place (1.5.7): `gap`, candles from the last one's right side to the price scale (0 to -1: a
 * part of it cut off; over 0 only with the newest one in view; null: as the chart draws it by itself); `lo` and `hi`, its
 * own price scale; both on the chart `of` ("BTC|1h") alone. `pitch`: px a candle, on every chart; 0 is automatic.
 * `turn` goes up with every word of the hand, so the pane is drawn once more.
 * `n`: the last word of the hand (its settle's number) that is in all of this, so a picture says no more than it shows.
 */
export type HandView = { of: string; gap: number | null; lo: number | null; hi: number | null; pitch: number; turn: number; n: number }

/** A trade picked on a chart: its key (entry time, exit time and number, as tradeKey makes it), and the layer whose list it is from ("test", "swarm") when picked from a test list (1.5.5). */
export type PickedTrade = { coin: string; interval: string; key: string; layer?: string }

// ---- 1.5.4 contract (A0) -------------------------------------------------------------------------------------------
// Names the 1.5.4 streams share. Later streams append inside this block only, through the integrator.

/**
 * Looking back past the candles the chart holds (stream C, hooks/reach.ts): what the session's cache of closed candles
 * holds for one chart. `from` is the open time (ms) of its oldest candle; `isAll`: nothing older can be read.
 */
export type ReachStatus = { coin: string; interval: string; isLoading: boolean; from: number; count: number; isAll: boolean }

/**
 * One test's full list of unseen trades (stream C, hooks/testlist.ts), kept in memory by coin and layer name and as a
 * CSV: `path` is the file's absolute path, `interval` the test's own, `n` its trades and `won` those that won.
 */
export type TestListEntry = { coin: string; layer: string; interval: string; path: string; n: number; won: number; at: number; layerAt?: number }

/**
 * The trade in focus on a chart picture: DeskInput (hooks/svg.ts, stream B) and DeskCellsInput (hooks/cells.ts, stream D)
 * take these two names. `pickedKey` is the picked trade's key as tradeKey makes it (stored times, the same on every
 * interval); `framePitch` the candle width (px, one of the pane's own zoom steps) a picked long trade is framed at.
 */
export type TradeFocus = { pickedKey?: string | null; framePitch?: number }
// ---- end of the 1.5.4 contract -------------------------------------------------------------------------------------

/** The practice game: Higher or Lower guesses since practice started, and the last one. */
export type PracticeScore = {
  right: number
  total: number
  last: { guess: 'up' | 'down'; isRight: boolean; close: number; move: 'up' | 'down' | 'flat' } | null
  /** Right guesses in a row now (a same-price candle keeps the run). */
  run?: number
  /** This guess made the best run kept on the PC (3 or more in a row). */
  isBest?: boolean
}

// ---- live trades: the state file of the member's own program (hooks/livefeed.ts reads it, the desk only draws it) ----
/** How a trade of the program closed. */
export type LiveClose = { t: number; at: number; px: number; fee: number; why: 'stop' | 'take' | 'rule' | 'hold' | 'hand'; net: number; pct: number }

/** One trade of the program: `t` its entry candle's open, `at` when it filled; `close` once it is closed. */
export type LiveTrade = {
  n: number
  side: 'long' | 'short'
  size: number
  t: number
  at: number
  px: number
  fee: number
  isByHand: boolean
  /** From the candle's close to the order leaving, and from there to the venue's answer (ms). */
  sentMs?: number
  answerMs?: number
  close?: LiveClose
}

/** The program's open trade with its stop and take profit, and whether each rests at the venue. */
export type LiveOpen = {
  side: 'long' | 'short'
  size: number
  entry: number
  t: number
  at: number
  stop: number | null
  take: number | null
  isStopResting: boolean
  isTakeResting: boolean
}

/** The state file as the desk keeps it: practice account or Binance's test exchange, never a real account. */
export type LiveState = {
  venue: 'practice' | 'testnet'
  /** The program's own tests: an exchange made up on this PC stands in for the test exchange. */
  isFake: boolean
  /** The venue's prices are the chart's, so marks and lines are drawn at their prices. */
  isOnChart: boolean
  started: number
  beat: number
  status: 'watching' | 'in_trade' | 'stopped' | 'error'
  note: string
  rule: { words: string; coin: string; interval: string; side: 'long' | 'short'; stopPct: number | null; takePct: number | null; hold: number | null }
  usd: number | null
  last: { t: number; isHit: boolean; isJustClosed: boolean; numbers: string } | null
  open: LiveOpen | null
  trades: LiveTrade[]
  events: { t: number; text: string }[]
  /** 1.5.7: what a newer program says of its own state; absent from today's (then `open.isStopResting`, `status` and `beat` decide). */
  health?: LiveHealth
}

/** What the pane draws from: the last state read, and whether the program is running now. */
export type LiveView = { state: LiveState; isRunning: boolean }
// ---- end of live trades ----

// ---- 1.5.7 contract (Z) --------------------------------------------------------------------------------------------
// The values the 1.5.7 streams share in $.state. This file takes no import, so they are declared here; the modules
// import them from hooks/opentypes.ts, hooks/kinds.ts and hooks/bellstore.ts, which carry the rest of the contract.
// Later streams append inside these fences only, through the integrator.

/** The fifteen kinds of trouble (hooks/kinds.ts says what each means, whose side it is, and its words). */
export type TroubleKind = 'internet' | 'clock' | 'files' | 'claude' | 'away' | 'key' | 'words' | 'down' | 'busy' | 'place' | 'gone' | 'changed' | 'order' | 'update' | 'lab'

/**
 * The `health` part of the program's state file, as the desk keeps it (K reads it, the live program writes it as
 * `health: { v: 1, version, stop, day: { limit_usd, used_usd }, troubles: [{ kind, source, t }] }`). `stop` is null with
 * nothing open; 'asked': an order went out and no answer came. Stopped on purpose is the file's own `status: "stopped"`.
 */
export type LiveHealth = {
  version: string
  stop: 'resting' | 'watched here' | 'not placed' | 'not known' | 'asked' | null
  /** The daily loss limit and what of it is used, in $; null when none is set. */
  dayLimit: number | null
  dayUsed: number | null
  troubles: { kind: TroubleKind; source: string; t: number }[]
}

/** What the chart pane shows in the chart's place: the chart, the full list of open trades, past trades (1.5.8), or the bell. */
export type ViewName = 'chart' | 'open' | 'history' | 'bell'

/** The pane's view. `tab` is History's (kept for 1.5.8). `page`: 0 is the newest; the bell's page is this one too. */
export type DeskView = { name: ViewName; tab: 'mine' | 'play'; page: number }

/**
 * What the desk knows of one trade's stop, and no more. A price that could not be read is never 'none'.
 * - stop: rests, only closes, covers the whole trade; `count` of them, `px` the nearest to the entry
 * - part: the same, but together they cover only `size` coins of the trade
 * - check: one rests at `px` that could open a new trade ('opens': not reduce-only), or that sits past the liquidation price ('late')
 * - none: two good reads in a row, both after the trade was first seen, found no stop (a program's trade: its rule has none)
 * - new: read once only, too early to say (shown as "-")
 * - unread: could not be read (shown as "-"); `px` the last one known
 * - watched: the program watches the price itself (practice account), and runs
 * - unset: the program's stop does not rest at the exchange (yet)
 * - kept: the program is not running, its stop still rests at the exchange
 * - unwatched: the program is not running and was the one to watch it (practice account)
 * - asked: the program sent an order and no answer came: a trade may be open
 */
export type StopState =
  | { is: 'stop'; px: number; count: number }
  | { is: 'part'; px: number; count: number; size: number }
  | { is: 'check'; px: number; count: number; why: 'opens' | 'late' }
  | { is: 'none' }
  | { is: 'new' }
  | { is: 'unread'; px?: number }
  | { is: 'watched'; px: number }
  | { is: 'unset'; px: number }
  | { is: 'kept'; px: number }
  | { is: 'unwatched'; px: number }
  | { is: 'asked' }

/** How a trade closed, as far as it is proven. 'hand': by the member's own market order (off until proven, bell plan 2.2); 'rule' and 'time' are a program's. */
export type CloseCause = 'stop' | 'take' | 'limit' | 'liquidated' | 'hand' | 'rule' | 'time' | 'unknown'

/** How a trade ended, from its closing fill. `money` is after fees, without funding; null while the opening is not known. */
export type TradeEnd = { at: number; px: number; money: number | null; pct: number | null; cause: CloseCause }

/**
 * One trade of the member's own account in the list. No price of now and no result of now: those are worked out when it
 * is drawn. `coin` as Hyperliquid names it ("BTC", "xyz:GOLD"). 'checking': not in the last read and its closing fill
 * not read yet, so it is not called closed; 'closed' stays in its place for 10 minutes, with `end`.
 */
export type OpenTrade = {
  coin: string
  side: 'long' | 'short'
  size: number
  entry: number
  liquidation: number | null
  stop: StopState
  /** When it was opened (its first fill, ms); null until that was read. */
  since: number | null
  state: 'open' | 'checking' | 'closed'
  end?: TradeEnd
  /** Its own read failed or was held back (crypto and markets are two reads), so the row is of an older one: drawn dim. */
  isOld?: true
}

/** One resting order in the list: plancheck.ts' OrderRow without the orders that wait on it (an OrderRow fits here as it is). */
export type OpenOrder = {
  oid: number | null
  coin: string
  side: 'A' | 'B' | null
  kind: 'stop' | 'take' | 'entry' | 'other'
  trigger: number | null
  limit: number | null
  size: number | null
  isWhole: boolean
  isReduceOnly: boolean
  isStopLimit: boolean
  isTrigger: boolean
}

/**
 * How the read behind the list stands. 'off': no address kept; 'reading': none came yet; 'held': the desk held its own
 * read back; 'failed': Hyperliquid's answer did not come or could not be read (`kind`). `okAt`, the last good read, is
 * set only for 'held' and 'failed' (0 otherwise), so that a good read changes nothing here.
 */
export type OpenRead = { state: 'off' | 'reading' | 'ok' | 'held' | 'failed'; okAt: number; kind: TroubleKind | null }

/**
 * The structure of the Open trades list (R2 writes it, the panes read it): written only when it differs, never for a
 * price, since an equal write draws the pane again too. The program's trade is not in it (`liveFeed` holds that).
 */
export type OpenList = {
  /** The address as the desk shows it, "0x12ab…9f3c"; null without one. */
  of: string | null
  /**
   * The positions and the orders are two answers: the rows stay when the orders fail, and their stops are then 'unread'.
   * With markets read too, each is the worse of the two reads; which rows it touches, `isOld` and `stop` say row by row.
   */
  positions: OpenRead
  orders: OpenRead
  trades: OpenTrade[]
  /** Every resting order of the account, on coins the desk has a chart for. */
  resting: OpenOrder[]
  /** Resting orders on markets the desk has no chart for (spot): counted, not named. */
  others: number
}

/** What a row of the bell is about. The own trades, the alerts, the program (play money), the Lab. */
export type BellKind =
  | 'closed' | 'liquidated' | 'part' | 'filled' | 'opened' | 'nostop' | 'loose' | 'nearliq' | 'many'
  | 'alert' | 'tv' | 'link' | 'dead' | 'unchecked'
  | 'playday' | 'playdown' | 'playtrouble' | 'playstopped'
  | 'problem' | 'version'

/** One row of the bell as kept on this PC, one note per row (`bell:<name>`), for 7 days. Its words speak of then, never of now. */
export type BellRow = {
  v: 1
  kind: BellKind
  /** The source's own time (a fill's, a candle's close), never this PC's clock. */
  at: number
  /** Something that lasted: when it was over, and in which words ("stop set 14:10"). */
  end?: number
  endWords?: string
  /** The random word of the window that wrote it. */
  by: string
  dot: boolean
  /** About the kept address: it goes when the address goes. */
  isMine?: true
  /** Holds text from outside (a TradingView alert): never rides along to the AI. */
  isOutside?: true
  play?: true
  coin?: string
  /** Line 1, the result, the dim line. */
  words: [string, string, string]
  tone?: 'ok' | 'err'
  /** What a press on it shows: the timeframe, and the time from and to. */
  go?: { tf?: string; from?: number; to?: number }
}

/** The rows as last read from the notes, by name; written only when the text differs. */
export type BellKept = { name: string; row: BellRow }

/** The list that stands still while it is open: its rows by name in their order, those new at that moment, those pressed since. Null: no list kept. */
export type BellLook = { names: string[]; newOnes: string[]; pressed: string[] }
// ---- end of the 1.5.7 contract -------------------------------------------------------------------------------------

declare module 'claude-code' {
  interface PluginState {
    'lab-desk': {
      market: Shaped<Market | null>
      chart: Shaped<ChartView | null>
      forecast: Shaped<ForecastView | null>
      watch: Shaped<string[] | null>
      /** Candles back from the last one that the readout shows; 0 is the last. */
      cursor: number
      /** When the last refresh was tried (ms), worked or not; 0 before any. Data age is measured against it. */
      checked: number
      /** The indicators on the chart as typed specs ("ema 50", "rsi 14"), in the order added; null before any. */
      studies: Shaped<string[] | null>
      /** Levels, zones and notes drawn on the chart, every coin's, in the order drawn; null before any. */
      marks: Shaped<Mark[] | null>
      /** Price alerts waiting to be reached, every coin's; null before any. */
      alerts: Shaped<PriceAlert[] | null>
      /** The desktop chart's zoom step, an index into the pane's candle widths; 2 is the default. */
      zoom: number
      /** Bar replay: the time (ms) of the last candle shown, later ones hidden; 0 is off (live). */
      replay: number
      /** Compare: another coin's candles on the chart's interval, drawn as a % line; null when off. */
      compare: Shaped<CompareView | null>
      /** The /lab tour: the step waited for, 1-based; 0 is off. */
      tour: number
      /** Claude's layers (lines, pins, spans), every coin's; null before any. */
      layers: Shaped<Layer[] | null>
      /** The practice game: guesses since practice started; null before any. */
      practice: Shaped<PracticeScore | null>
      /** The first-run guide in the pane: the step shown, 1-based; 0 is done or hidden. */
      guide: number
      /** Looking back: the chart and the open time (ms) of the last candle in view; null (or another chart's) is live. */
      past: Shaped<PastView | null>
      /** The desktop chart's own zoom step, an index into the pane's candle widths; -1 fits the pane's width. */
      deskZoom: number
      /** The trade picked in the Trades menu or stepped to with , and . (its number), on its chart and layer; null is none. */
      picked: Shaped<PickedTrade | null>
      // ---- 1.5.4 contract (A0): later streams append inside this block only, through the integrator ----
      /** Stream C: the reach cache's state for the chart looked back on; null before any press that fills it. */
      reach: Shaped<ReachStatus | null>
      /** Stream C: the test lists kept as files, one per coin and layer; null before any test. */
      testlists: Shaped<TestListEntry[] | null>
      /** Stream C and D: the Trades menu's page, 0 is the newest 30 rows. */
      tradePage: number
      /** Stream D: the candle width (px) a picked long trade is framed at; 0 keeps the member's own zoom. */
      framePitch: number
      /** Stream E: the chart rides along with every question (/lab-chart context on|off); a mirror of the store's flag. */
      context: boolean
      /** Stream D2: the pane's one line when no tour step is open, this session only: "Tour done. ..." once the first
       * test ran, or the return line ("Since last time: ..."); '' is none. */
      tourNote: string
      // ---- end of the 1.5.4 contract ----
      /** The member's own program that trades a rule (its state file): null until one was seen running, or asked for. */
      liveFeed: Shaped<LiveView | null>
      // ---- 1.5.7 contract (Z): later streams append inside this block only, through the integrator ----
      /** What stands in the chart's place in the pane; every change of the chart leads back to the chart (toChartView). */
      view: Shaped<DeskView>
      /** The open trades and resting orders of the kept address; null before any read. */
      openList: Shaped<OpenList | null>
      /** The Open trades block is hidden (/lab-trades hide); a mirror of the saved note `openHide`. */
      openHide: boolean
      /** The bell's list as it was opened, and its rows as last read; null before any. */
      bellLook: Shaped<BellLook | null>
      bellRows: Shaped<BellKept[] | null>
      /** The chart moved by hand: the room at its right, its own price scale, its own width a candle; null before any. */
      hand: Shaped<HandView | null>
      // ---- end of the 1.5.7 contract ----
    }
  }
}
