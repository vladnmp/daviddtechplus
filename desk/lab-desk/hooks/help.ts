// The Lab desk's help: one table of every command and every word its handler takes. The typeahead hint, `<command>
// help`, `/lab help` and `/lab help all` are all made from it, so they never drift apart. Pure: no `$`.

/** The five groups, the same in /lab help, /lab help all, the README and the setup page. */
export const GROUPS = ['See', 'Watch', 'Look back', 'Test', 'Your trades'] as const
export type Group = (typeof GROUPS)[number]

export type CommandWords = {
  /** The command's name, without the slash. */
  name: string
  /** Its group; null for /lab itself (the top line). */
  group: Group | null
  /** One short sentence that starts with the action (the typeahead's description). */
  what: string
  /** The typeahead's argument hint: the common words, never the big wipe. */
  hint: string
  /** Every word the handler takes, most used first: what follows the command, and what it does. */
  words: readonly (readonly [string, string])[]
  /** Out of the typeahead and the short help; still runs when typed in full, and in /lab help all. */
  isHidden?: true
  /**
   * Other command names that run it (the engine takes up to 8). None in 1.5.5: an old word lives inside its command
   * (/lab guide, /lab-chart replay), so the typeahead keeps 17 names.
   */
  aliases?: readonly string[]
  /** The help's Next line when the first word would change something of the member's (a fee, a wallet, the watchlist, an alert), or is more than the prompt box takes whole. */
  next?: string
}

export const COMMANDS: readonly CommandWords[] = [
  {
    name: 'lab',
    group: null,
    what: 'Open the Lab desk chart: the tour for new members, where you left it after that',
    hint: '[help | help all | tour | tour next | tour off | new]',
    words: [
      ['', 'open the chart: BTC 1 hour at the start, then where you left it'],
      ['help', 'the short list, in five groups'],
      ['help all', 'every command and its words'],
      ['tour', 'the 3-step tour: explain, practice, your own test (/lab guide too)'],
      ['tour next', 'skip the tour step you are on'],
      ['tour off', 'stop the tour; /lab tour starts it again'],
      ['new', 'what is new in the last releases'],
    ],
  },
  {
    name: 'lab-chart',
    group: 'See',
    what: 'Show a coin or market on the live chart beside the chat',
    hint: '[coin] [broker] [timeframe] | practice [off] | compare [coin] | save | context on|off | close',
    words: [
      ['ETH 4h', 'a coin or market and a timeframe: 1m 5m 15m 1h 4h 1d 1w (gold 1h too)'],
      ['BTC kraken', 'the same coin at your broker: Kraken, Coinbase, Binance or Bybit; BTC/EUR kraken too'],
      ['practice', 'Practice (Replay): the newest candles hide; guess Higher or Lower'],
      ['practice 50', 'practice from 50 candles back, or from a time: practice 2026-11-20 08:00'],
      ['next 5', 'in practice, show 5 more candles'],
      ['practice off', 'back to the live chart (replay off works too)'],
      ['compare ETH', 'another coin over the chart as a % line; compare off'],
      ['save', 'the chart as a picture (SVG) and its numbers (CSV) in lab-charts/'],
      ['context on', 'the chart rides along with your questions (on by default); context off'],
      ['close', 'close the chart'],
      ['reset', 'what a full wipe would clear; reset everything does it'],
    ],
  },
  {
    name: 'lab-ind',
    group: 'See',
    what: 'Paint indicators on the chart: ema 50, rsi, a set, or your own in Pine',
    hint: '[indicator or set] | what [indicator] | remove [indicator] | clear | undo | export pine',
    next: 'Next: /lab-ind ema 50',
    words: [
      ['ema 50, rsi', 'paint indicators; sets: trend, momentum, volatility, breakout, strength'],
      ['plot ta.ema(close, 20) - ta.ema(close, 50)', 'your own indicator, a formula in Pine'],
      ['what rsi', 'what an indicator measures and how people read it'],
      ['list', 'what is on the chart, with its values'],
      ['remove ema', 'take one off (all EMAs here)'],
      ['clear', 'take them all off; undo brings them back'],
      ['undo', 'bring back what the last clear took off'],
      ['save swing', 'keep the indicators as a layout; load swing, forget swing, layouts'],
      ['export pine', 'the indicators as code for TradingView; export python'],
    ],
  },
  {
    name: 'lab-mark',
    next: 'Next: /lab-mark list',
    group: 'See',
    what: 'Draw on the chart: a level, a zone, a trend line, a fib, a plan',
    hint: '[price] [label] | [price] [price] [label] | trend lows|highs | fib | plan | remove [n] | clear | undo',
    words: [
      ['65000 resistance', 'a level; two prices draw a zone: 58000 60000 demand'],
      ['trend lows', 'a trend line through the last two swing lows (highs for tops)'],
      ['fib', 'Fibonacci over the recent swing; fib 58000 65000 between two prices'],
      ['plan 47120 stop 45235 take 49005', 'a plan, just a drawing'],
      ['list', "this coin's marks"],
      ['remove 1', 'take one off, by its number or its price'],
      ['clear', "take this coin's marks off; undo brings them back"],
      ['undo', 'bring back what the last clear took off'],
    ],
  },
  {
    name: 'lab-watch',
    next: 'Next: /lab-watch list',
    group: 'Watch',
    what: 'Watch up to 6 coins with live prices above the prompt',
    hint: '[coins] | add [coin] | remove [coin] | list | off',
    words: [
      ['', 'BTC ETH SOL HYPE above the prompt'],
      ['BTC ETH gold', 'your own coins and markets, up to 6'],
      ['add DOGE', 'one more coin; remove DOGE takes it out, undo brings the list back'],
      ['list', 'the coins on it'],
      ['off', 'hide the watchlist; it stays saved'],
    ],
  },
  {
    name: 'lab-alert',
    next: 'Next: /lab-alert list',
    group: 'Watch',
    what: 'Get told once when a price or a condition is reached',
    hint: '[coin] [above|below] [price] | [coin] [condition] | remove [n] | clear | undo',
    words: [
      ['BTC above 65000', 'told once when it gets there (SOL 200 works too)'],
      ['SOL rsi < 30', 'a condition, judged at each candle close; add forming for the open one'],
      ['list', 'the alerts waiting'],
      ['remove 1', 'take one off; remove SOL, remove all'],
      ['clear', 'take them all off; undo brings them back'],
      ['undo', 'bring back what the last clear took off'],
    ],
  },
  {
    name: 'lab-scan',
    group: 'Watch',
    what: 'Check your watchlist: one condition, or a one-minute look',
    hint: '[condition or name] [on 4h] | now',
    words: [
      ['now', 'a one-minute look at each coin: price, 24h, Trend, Mood, Range'],
      ['oversold', 'one check on the latest candle: also overbought, uptrend, downtrend'],
      ['golden cross', 'or death cross'],
      ['rsi < 30 and close > ema 200', 'your own condition; up to 4 joined by "and"'],
      ['rsi < 30 on 4h', 'on another timeframe'],
    ],
  },
  {
    name: 'lab-tv',
    group: 'Watch',
    what: 'See your TradingView alerts on the desk, with a scorecard',
    hint: 'on | link [link] | score [name] | off | clear',
    next: 'Next: /lab-tv',
    words: [
      ['', 'how the TradingView alerts stand'],
      ['on', 'start reading your TradingView alerts'],
      ['link https://…', 'your own alerts link'],
      ['score', 'what came after each TradingView alert; score <name> for one'],
      ['off', 'stop reading them; the kept ones stay'],
      ['clear', 'drop the kept TradingView alerts and their pins'],
    ],
  },
  {
    name: 'lab-after',
    group: 'Look back',
    what: 'See what came after a condition, against any candle',
    hint: '[condition] [on 4h] [ahead 10] [deep]',
    words: [
      ['rsi < 30', 'every time it happened, and what came after'],
      ['golden cross on 1d', 'on another timeframe'],
      ['rsi < 30 ahead 20', 'look 20 candles ahead (10 by default)'],
      ['rsi < 30 deep', 'on years of history'],
      ['gold rsi < 30', 'on another coin or market'],
    ],
  },
  {
    name: 'lab-like',
    group: 'Look back',
    what: 'Find moments like now, and what came after them',
    hint: '[coin] [timeframe] [ahead 10]',
    words: [
      ['', 'moments like now on the chart'],
      ['ETH 4h', 'on another coin or timeframe'],
      ['ahead 20', 'look 20 candles ahead'],
    ],
  },
  {
    name: 'lab-test',
    group: 'Test',
    what: 'Test an idea honestly: fees, funding, an unseen part and a luck check',
    hint: '[enter] exit [exit] | hold [N] [stop 4%] [take profit 10%] [short] [on 4h] [deep]',
    words: [
      ['rsi < 30 exit rsi > 50', 'enter when one thing, exit when another'],
      ['rsi < 30 hold 10', 'exit after 10 candles'],
      ['... stop 4% take profit 10%', 'a stop and a take profit, in % from the entry'],
      ['... short', 'a short test (long by default)'],
      ['... fee 0.045', 'your own fee a side, in %'],
      ['... on 4h', 'on another timeframe'],
      ['... deep', 'on years of history'],
      ['... fill live', 'also price the fills from the order book now'],
      ['... fill live size 1000', 'the dollars a trade for live fills ($10,000 by default)'],
      ['... across BTC ETH SOL', 'the same test on 2 to 5 coins'],
      ['gold rsi < 30 hold 6', 'on another coin or market'],
    ],
  },
  {
    name: 'lab-swarm',
    group: 'Test',
    what: 'Test many ideas at once, judged together against luck',
    hint: '[coin] [timeframe] [deep]: rule; rule; ...',
    next: 'Next: /lab-swarm',
    words: [
      ['SOL 4h: rsi < 30 hold 6; rsi < 25 hold 12', 'many ideas at once, judged together'],
      ['SOL 4h deep: rule; rule', 'on years of history'],
    ],
  },
  {
    name: 'lab-workshop',
    group: 'Test',
    what: 'Build and test your own idea, said in your own words',
    hint: '[idea in your words] | check | list | forget [name]',
    words: [
      ['dip under the 200 ema', 'your idea in your own words: Claude writes the idea card, it runs when you say go'],
      ['check', 'score the ideas on the bench'],
      ['list', 'the ideas on the bench'],
      ['forget <name>', 'take one off the bench'],
    ],
  },
  {
    name: 'lab-fee',
    group: 'Test',
    what: 'Set the fees the tests use',
    hint: '[fee %] | [coin or market] [fee %] | reset',
    isHidden: true,
    next: 'Next: /lab-fee',
    words: [
      ['', "the fees the tests use: Hyperliquid's own unless you set yours"],
      ['0.035', 'your own fee a side, in %'],
      ['gold 0.05', "one coin or market's fee"],
      ['kraken 0.4', "your fee at another broker: kraken, coinbase, binance, bybit"],
      ['reset', "back to Hyperliquid's own; gold reset for one"],
    ],
  },
  {
    name: 'lab-trades',
    group: 'Your trades',
    what: 'Show your own Hyperliquid trades on the chart, from a public address',
    hint: '[0x address] | week | 3 days | review | live | check [size 0.25] | notice on|off | off',
    next: 'Next: /lab-trades',
    words: [
      ['0x…', 'your trades from your public Hyperliquid address (kept on this PC)'],
      ['week', 'the last 7 days; month, 3 days'],
      ['review', 'where your trades do worse than your usual'],
      ['check', 'does your position match your plan: a fresh read of your position and resting orders'],
      ['check size 0.25', "with your plan's size in coins (0.25 BTC)"],
      ['notice off', 'stop the message that a position has no stop on Hyperliquid; notice on brings it back'],
      ['off', 'forget the address'],
      ['live', 'your own program on play money: its trades on the chart'],
    ],
  },
  {
    name: 'lab-second-look',
    group: 'Your trades',
    what: 'Get the 3 strongest reasons against an idea, before you trade',
    hint: '[idea, e.g. long SOL here]',
    words: [['long SOL here', 'Claude reads your rules, the market now and your own leaks: 3 reasons against']],
  },
  {
    name: 'lab-rules',
    next: 'Next: /lab-rules',
    group: 'Your trades',
    what: 'Keep your own trading rules for the second look',
    hint: '[add <rule>]',
    isHidden: true,
    words: [
      ['', 'your rules, one a line'],
      ['add no new trade within an hour of a loss', 'add one'],
    ],
  },
]

/** One ask and one command per group: the short /lab help. */
export const SHORT_HELP: readonly { group: Group; ask: string; command: string; /** The words after the command, so the row's command runs as it stands. */ args: string }[] = [
  { group: 'See', ask: 'show ETH 4h with RSI', command: 'lab-chart', args: 'ETH 4h' },
  { group: 'Watch', ask: 'tell me when SOL gets to 200', command: 'lab-alert', args: 'SOL 200' },
  { group: 'Look back', ask: 'what came after RSI went under 30?', command: 'lab-after', args: 'rsi < 30' },
  { group: 'Test', ask: 'test going long when RSI is under 30', command: 'lab-test', args: 'rsi < 30 hold 10' },
  { group: 'Your trades', ask: 'show my trades this week', command: 'lab-trades', args: 'week' },
]

const pad = (s: string, n: number) => (s.length >= n ? `${s} ` : s + ' '.repeat(n - s.length))

/** /lab help: five groups, one ask and one command each, every line under 80 characters. */
export function shortHelp(): string {
  return [
    'Lab desk · ask in plain words, or type a command. READ-ONLY.',
    '',
    `${pad('', 12)}${pad('Type', 28)}or ask Claude`,
    ...SHORT_HELP.map(r => `${pad(r.group, 12)}${pad(`/${r.command} ${r.args}`, 28)}"${r.ask}"`),
    '',
    'More: /lab help all · /lab tour · /lab new',
    'Next: /lab-chart BTC 1h',
  ].join('\n')
}

/** A row of /lab help typed whole (`ETH 4h  "show ETH 4h with RSI"`): the words for Claude at its end are no words of the command. */
export const noAsk = (args: string): string => SHORT_HELP.reduce((said, r) => (said.trimEnd().endsWith(`"${r.ask}"`) ? said.slice(0, said.lastIndexOf(`"${r.ask}"`)).trimEnd() : said), args)

/** One command's words, one line each: "· /lab-mark fib: Fibonacci over the recent swing". */
export function wordLines(c: CommandWords): string[] {
  return c.words.map(([w, what]) => `· /${c.name}${w === '' ? '' : ` ${w}`}: ${what}`)
}

/** /lab help all: every command in the five groups, each with all its words. */
export function helpAll(): string {
  const top = COMMANDS.find(c => c.group === null)
  const lines = ['Long list. Most people need /lab help.', '', ...(top ? wordLines(top) : [])]
  for (const g of GROUPS) {
    lines.push('', g)
    for (const c of COMMANDS.filter(x => x.group === g)) lines.push(`/${c.name}: ${c.what}.`, ...wordLines(c))
  }
  lines.push('', 'Next: /lab help')
  return lines.join('\n')
}

/** `<command> help`: every word the command takes, then one runnable Next line. Null for a name it does not know. */
export function commandHelp(name: string): string | null {
  const c = COMMANDS.find(x => x.name === name)
  if (!c) return null
  // The first word that runs as typed: no placeholder (<name>, 0x…, "...").
  const first = c.words.find(([w]) => w !== '' && !/<[a-z ]+>/i.test(w) && !w.includes('…') && !w.startsWith('...'))?.[0]
  return [`/${c.name}: ${c.what}. Every word it takes:`, ...wordLines(c), c.next ?? `Next: /${c.name}${first ? ` ${first}` : ''}`].join('\n')
}

/** The typeahead hint for a command. */
export function hintOf(name: string): string {
  return COMMANDS.find(x => x.name === name)?.hint ?? ''
}
