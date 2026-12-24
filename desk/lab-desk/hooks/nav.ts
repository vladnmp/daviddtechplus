// Coming back to the desk: where the member left it (one small store key, lastVisit), what happened since, and what is
// new once per release (the release constants are in register.tsx, not plugin.json). Pure: no `$`; register.tsx reads
// the store and calls these.

/** A release: one line on what changed for the member, one thing to try, runnable as typed, and what else /lab new says while it is the newest (`more`, four lines at most). */
export type Release = { v: string; line: string; tryIt: string; more?: readonly string[] }

/** Where the member left the desk: written when the pane closes and on each test. Under 500 bytes as JSON. */
export type LastVisit = {
  /** When, in ms. */
  at: number
  coin: string
  /** The timeframe: 1m 5m 15m 1h 4h 1d 1w. */
  tf: string
  /** The last test's words, and where it ran ("BTC 1h"; a market by its plain name, "Gold 1h"). */
  test?: string
  testOn?: string
  /** Where it ran as the try count is kept ("xyz:GOLD 1h"), when that is not testOn. */
  testKey?: string
  /** No chart was ever open: coin and tf are only the default, never "where you left it". */
  noChart?: true
}

export const LAST_VISIT_MAX = 500
const TFS = ['1m', '5m', '15m', '1h', '4h', '1d', '1w']
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s)

/** A stored lastVisit, checked; null when it is missing or not one. */
export function visitOf(raw: unknown): LastVisit | null {
  const o = raw as Partial<LastVisit> | null
  if (!o || typeof o !== 'object' || typeof o.at !== 'number' || !Number.isFinite(o.at) || typeof o.coin !== 'string' || o.coin === '' || typeof o.tf !== 'string' || !TFS.includes(o.tf)) return null
  return {
    at: o.at,
    coin: clip(o.coin, 24),
    tf: o.tf,
    ...(typeof o.test === 'string' && o.test !== '' ? { test: clip(o.test, 200) } : {}),
    ...(typeof o.testOn === 'string' && o.testOn !== '' ? { testOn: clip(o.testOn, 40) } : {}),
    ...(typeof o.testKey === 'string' && o.testKey !== '' ? { testKey: clip(o.testKey, 40) } : {}),
    ...(o.noChart === true ? { noChart: true as const } : {}),
  }
}

/** The visit to store: clipped so it stays under LAST_VISIT_MAX bytes. */
export function visitToKeep(v: LastVisit): LastVisit {
  const kept = visitOf(v) ?? { at: v.at, coin: 'BTC', tf: '1h' }
  const size = (x: LastVisit) => new TextEncoder().encode(JSON.stringify(x)).length
  if (size(kept) < LAST_VISIT_MAX) return kept
  const { test: _t, ...rest } = kept
  return rest
}

const DAY = 86_400_000

/**
 * What happened since the last visit, from the store only (no network): alerts said, ideas on the Workshop bench, the
 * last test and its tries. "Since yesterday" for a gap of one to two days, else "Since last time" (a week is not
 * yesterday); '' when nothing.
 */
export function sinceLine(p: { gapMs: number | null; alertsSaid: number; bench: number; visit: LastVisit | null; tries: number | null }): string {
  const parts: string[] = []
  if (p.alertsSaid > 0) parts.push(`${p.alertsSaid} ${p.alertsSaid === 1 ? 'alert' : 'alerts'} came true`)
  if (p.bench > 0) parts.push(`${p.bench} ${p.bench === 1 ? 'idea' : 'ideas'} on the bench`)
  if (p.visit?.test && p.visit.testOn) parts.push(`last test ${p.visit.testOn}: ${clip(p.visit.test, 60)}${p.tries !== null && p.tries > 0 ? ` (${p.tries} ${p.tries === 1 ? 'try' : 'tries'} there so far)` : ''}`)
  if (parts.length === 0) return ''
  return `${p.gapMs !== null && p.gapMs > DAY && p.gapMs <= 2 * DAY ? 'Since yesterday' : 'Since last time'}: ${parts.join(' · ')}.`
}

/**
 * The since line, longest first, for a narrow terminal row (fitLine): the whole line; then the last test as its try
 * count ("3 tries on BTC 1h") without the rule's words; then each part at its shortest ("1 alert").
 */
export function sinceForms(line: string): string[] {
  const m = /^(Since [a-z ]+): (.+)\.$/.exec(line)
  if (!m) return [line]
  const parts = (m[2] ?? '').split(' · ')
  const short = parts.map(p => {
    const t = /^last test (.+?): .*?(?: \((\d+) (try|tries) there so far\))?$/.exec(p)
    return t ? (t[2] ? `${t[2]} ${t[3]} on ${t[1]}` : `last test ${t[1]}`) : p
  })
  const shorter = short.map(p => p.replace(/ came true$/, '').replace(/ on the bench$/, ''))
  return [...new Set([line, `${m[1]}: ${short.join(' · ')}.`, `${m[1]}: ${shorter.join(' · ')}.`])]
}

/** The "New in" line for the newest release, said once: what it is and where to find it. */
export function newInLine(r: Release | undefined): string {
  return r ? `New in ${r.v}: ${r.line} (${r.tryIt}). More: /lab new` : ''
}

/** /lab new: the last three releases (newest first), one line and one try-it command each; under the newest, what else it brings. */
export function newText(releases: readonly Release[]): string {
  const rows = releases.slice(0, 3).flatMap((r, i) => [`· ${r.v}: ${r.line}. Try: ${r.tryIt}`, ...(i === 0 ? (r.more ?? []).map(x => `  · ${x}`) : [])])
  return ["What's new on the Lab desk:", ...rows, `Next: ${releases[0]?.tryIt ?? '/lab help'}`].join('\n')
}
