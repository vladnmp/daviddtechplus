// Review 2 (scratch), batch D: runs on 1.5.4 and 1.5.5 alike (no new module imported).
import { expect, test } from 'claude-code/testing'

import { CHART_TOOL_NAME, READ_TOOL_NAME, SWARM_TOOL_NAME, TEST_TOOL_NAME } from '../hooks/register'
import { colsOf, deskD, hits, mountAt, svgOf } from './fixtures-d'

const call = async ($: { tool: { call: (i: never) => Promise<{ result?: unknown }> } }, input: Record<string, unknown>) => String((await $.tool.call(input as never)).result ?? '')

for (const inds of [['bb 20 2', 'keltner 20 2 10', 'donchian 20', 'supertrend 10 3', 'rsi 14', 'macd 12 26 9'], ['ema 20', 'ema 50', 'rsi 14'], [], null]) {
  test(`RV-D4 hover groups at every zoom, indicators: ${inds === null ? 'none, a test alone' : inds.join(', ') || 'none'}`, { timeoutMs: 400_000 }, async ($, on) => {
    await deskD($, on, 'desktop', 'BTC 1h')
    if (inds !== null && inds.length > 0) await call($, { tool: CHART_TOOL_NAME, add: inds })
    await call($, { tool: TEST_TOOL_NAME, enter: 'close > open', hold: 2 })
    if (inds !== null) await call($, { tool: SWARM_TOOL_NAME, rules: ['close < open hold 2', 'close < open hold 3', 'close < open hold 4'], coin: 'BTC', interval: '1h' })
    const bad: string[] = []
    const seen: string[] = []
    for (const px of [320, 400, 900, 1400]) {
      const pane = await mountAt($, 'desktop', colsOf(px), 40)
      const check = async (what: string) => {
        const svg = await svgOf(pane)
        const note = `${px} ${what}: ${svg.length} chars, ${hits(svg)} hover`
        seen.push(note)
        if (svg.length > 110_000 || hits(svg) === 0) bad.push(note)
      }
      await check('live')
      for (let k = 0; k < 4; k++) {
        await pane.press({ key: 'zoom-out' })
        await check(`out ${k + 1}`)
      }
      await pane.press({ key: 'earlier' })
      await check('earlier')
      await pane.press({ key: 'now' })
      for (let k = 0; k < 4; k++) await pane.press({ key: 'zoom-in' })
      await pane.unmount()
    }
    expect({ bad, seen: bad.length > 0 ? seen : [] }).toEqual({ bad: [], seen: [] })
  })
}

