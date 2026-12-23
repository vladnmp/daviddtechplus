// What the 1.5.6 feed and no-stop notice tests share: a store the test can read, the toasts and notifications kept, a
// wallet's positions and resting orders in Hyperliquid's shape, and a gate that holds an answer back.

import type { On } from 'claude-code'

import { NOW } from './fixtures'

export const WALLET = '0x12ab000000000000000000000000000000009f3c'
const TOKEN = '0123456789abcdef0123' + 'AbCdEfGhIjKlMnOpQrStUv_-'
export const HOOK = `https://vlad-64070--daviddtech-plus-tv.modal.run/tv/${TOKEN}`
export const FEED = `${HOOK}/recent`
export const START = { cwd: '/', surface: 'terminal', isInteractive: true } as const
/** Words the desk never says. */
export const banned = /\b(buy|buying|sell|selling|signals?|targets?|edge|expected move|not financial advice)\b/i

/** $.store beneath the plugin, readable by the test. */
export function memStore(on: On, start: Record<string, unknown> = {}): Map<string, unknown> {
  const m = new Map(Object.entries(start))
  on('store.get', (_, e) => ({ value: m.get(e.key) }))
  on('store.set', (_, e) => {
    m.set(e.key, e.value)
    return { value: undefined }
  })
  on('store.delete', (_, e) => {
    m.delete(e.key)
    return { value: undefined }
  })
  on('store.keys', () => ({ value: [...m.keys()] }))
  return m
}

/** The toasts and notifications kept, each toast with how long it stays; the desk's tools registered. */
export function said(on: On): { toasts: string[]; stays: (number | undefined)[]; notes: string[] } {
  const s = { toasts: [] as string[], stays: [] as (number | undefined)[], notes: [] as string[] }
  on('ui.toast', (_, e) => {
    s.toasts.push(e.text)
    s.stays.push((e as { timeoutMs?: number; options?: { timeoutMs?: number } }).timeoutMs ?? (e as { options?: { timeoutMs?: number } }).options?.timeoutMs)
    return { value: undefined }
  })
  on('ui.notify', (_, e) => {
    s.notes.push(e.text)
    return { value: { isSent: true, channel: 'client' as const } }
  })
  on('tool.register', (_, e) => ({ value: { tool: `mcp__lab-desk__${e.name}` } }))
  return s
}

/** clearinghouseState with one open position per row. */
export const stateOf = (rows: Record<string, unknown>[]) => ({ marginSummary: {}, crossMarginSummary: {}, withdrawable: '0', time: NOW, assetPositions: rows.map(position => ({ type: 'oneWay', position })) })
export const posRow = (coin: string, szi: string, entryPx: string) => ({ coin, szi, entryPx, liquidationPx: null, unrealizedPnl: '0', positionValue: '0', returnOnEquity: '0', leverage: { type: 'cross', value: 10 }, marginUsed: '0' })
/** A stop as frontendOpenOrders gives it: tied to the position (reduce-only), or a plain one of its own. */
export const stopRow = (coin: string, side: 'A' | 'B', triggerPx: string, isReduceOnly = true) => ({
  coin, side, limitPx: triggerPx, sz: isReduceOnly ? '0.0' : '0.25', oid: 1, timestamp: NOW, triggerCondition: `Price ${side === 'A' ? 'below' : 'above'} ${triggerPx}`, isTrigger: true, triggerPx, children: [], isPositionTpsl: isReduceOnly, reduceOnly: isReduceOnly, orderType: 'Stop Market', origSz: '0.0', tif: null, cloid: null,
})

/** An answer held back until the test lets it go. */
export function gate(): { wait: Promise<void>; open: () => void } {
  let open = () => {}
  const wait = new Promise<void>(res => {
    open = res
  })
  return { wait, open: () => open() }
}
