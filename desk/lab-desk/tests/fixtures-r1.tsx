// What the 1.5.7 door tests share: the engine of fixtures.tsx with one door in front of it, which can fail for one coin
// or one source in every way a real one does, and a list of coins as long as Hyperliquid's, some no longer traded.

import type { On } from 'claude-code'
import { mock } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

import { INFO_URL } from '../hooks/data'
import { ALERTS_TOOL_NAME, READ_TOOL_NAME } from '../hooks/register'
import { NOW, engine, typed } from './fixtures'
import type { World, WorldOptions } from './fixtures'
import { START, memStore, said } from './fixtures-r2'

/** How a read ends: an answer as sent, one that breaks off (no line), one that never comes, or null for the engine's own. */
export type How = { status: number; text: string } | 'throw' | 'never' | null
export const PAGE = '<!DOCTYPE html><html><body>403 Forbidden</body></html>'
/** Our server's own answer for a link it does not know (tvalerts.py, recent). */
export const UNKNOWN_LINK = { status: 404, body: { ok: false, error: 'Unknown alert link.' } }

/** Coins Hyperliquid no longer trades that stay on its list: the frozen price each still carries. */
export type Gone = Record<string, string>
/** More rows for the list of coins, so it is as long as the real one (over 100). */
const FILLERS = Array.from({ length: 120 }, (_, i) => `F${i + 1}`)

export type Ask = { type: string; coin: string; interval: string; dex: string | null; url: string }
export type Rig = {
  w: World
  o: WorldOptions
  clock: ReturnType<typeof mock.clock>
  store: Map<string, unknown>
  heard: ReturnType<typeof said>
  /** What the door does with a read; null: as usual. */
  door: { how: (ask: Ask) => How; gone: Gone; isShort: boolean }
  read: () => Promise<string>
  run: (command: string, args: string) => Promise<string>
  tv: (input: Record<string, unknown>) => Promise<string>
  /** How far this PC's clock is off, in ms: set back while the desk runs, or ahead. */
  pc: { offMs: number }
  /** The next `n` checks, 30 s apart. */
  beats: (n: number) => Promise<void>
  /** The reads that never came break off now, inside the test: the kit would end them 10 s later, with the desk gone. */
  endHung: () => Promise<void>
}

const askOf = (url: string, body: string): Ask => {
  try {
    const o = JSON.parse(body) as { type?: string; coin?: string; dex?: string; req?: { coin?: string; interval?: string } }
    return { type: o.type ?? '', coin: o.req?.coin ?? o.coin ?? '', interval: o.req?.interval ?? '', dex: o.dex ?? null, url }
  } catch {
    return { type: '', coin: '', interval: '', dex: null, url }
  }
}

/** The desk with that door in front of the engine, a store that starts with `kept`, a clock at NOW; the session not started. */
export function rig($: Engine, on: On, opts: WorldOptions = {}, kept: Record<string, unknown> = {}): Rig {
  const door: Rig['door'] = { how: () => null, gone: {}, isShort: false }
  const hung: (() => void)[] = []
  // Its own address only: the engine's hook under it takes every other one (one plain hook each in a test).
  on('http.fetch', { url: INFO_URL }, async (_, e, next) => {
    const ask = askOf(e.url, typeof e.init?.body === 'string' ? e.init.body : '')
    const how = door.how(ask)
    if (how === 'never') return new Promise<never>((_, fail) => void hung.push(() => fail(new Error('fetch failed'))))
    if (how === 'throw') throw new Error('fetch failed')
    // Each answer carries the time it was made, as theirs do: the true one, whatever this PC's clock says.
    const headers = { date: new Date(clock.now()).toUTCString() }
    if (how !== null) return { value: { status: how.status, ok: how.status < 300, headers, text: how.text } }
    const got = await next(e)
    if (!('value' in got) || !got.value) return got
    if (ask.type !== 'metaAndAssetCtxs' || ask.dex !== null || got.value.status !== 200) return { value: { ...got.value, headers } }
    // The list as long as Hyperliquid's, with the coins it no longer trades on it: marked, their price frozen.
    const [meta, ctxs] = JSON.parse(got.value.text) as [{ universe: Record<string, unknown>[] }, Record<string, unknown>[]]
    const rows: [Record<string, unknown>, string][] = [...(door.isShort ? [] : FILLERS.map((name): [Record<string, unknown>, string] => [{ name, szDecimals: 1 }, '1.5'])), ...Object.entries(door.gone).map(([name, px]): [Record<string, unknown>, string] => [{ name, szDecimals: 1, isDelisted: true }, px])]
    const text = JSON.stringify([{ ...meta, universe: [...meta.universe, ...rows.map(r => r[0])] }, [...ctxs, ...rows.map(r => ({ funding: '0.0', openInterest: '0.0', markPx: r[1], midPx: null, prevDayPx: r[1], dayNtlVlm: '0.0', oraclePx: r[1] }))]])
    return { value: { ...got.value, headers, text } }
  })
  const pc = { offMs: 0 }
  // In front of the kit's clock (a matcher, as with its other hooks): only what "now" is moves, never the beats.
  on('clock.now', {}, async (_, e, next) => {
    const got = await next(e)
    return 'value' in got && typeof got.value === 'number' ? { value: got.value + pc.offMs } : got
  })
  const o: WorldOptions = { ...opts, now: () => clock.now() }
  const w = engine(on, o)
  const clock = mock.clock(on, { now: NOW })
  const store = memStore(on, kept)
  const heard = said(on)
  return {
    w,
    o,
    clock,
    store,
    heard,
    door,
    pc,
    read: async () => String((await $.tool.call({ tool: READ_TOOL_NAME } as never)).result ?? ''),
    run: async (command, args) => String((await $.command.run(typed(command, args))).text ?? ''),
    tv: async input => String((await $.tool.call({ tool: ALERTS_TOOL_NAME, ...input } as never)).result ?? ''),
    beats: async n => {
      for (let k = 0; k < n; k++) await clock.advance(30_000)
    },
    endHung: async () => {
      door.how = () => null
      hung.splice(0).forEach(end => end())
      await clock.advance(1000)
    },
  }
}

/** The same, with the session started. */
export async function started($: Engine, on: On, opts: WorldOptions = {}, kept: Record<string, unknown> = {}, set?: (door: Rig['door']) => void): Promise<Rig> {
  const r = rig($, on, opts, kept)
  set?.(r.door)
  await $.session.start(START)
  return r
}
