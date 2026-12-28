import { expect, test } from 'claude-code/testing'
import { HOUR, LONG, desk } from './fixtures-rev'

for (const [chart, cmd, words] of [
  ['ETH', 'lab-swarm', 'BTC kraken 1h rsi < 30 hold 5; rsi > 70 hold 5'],
  ['ETH', 'lab-swarm', 'kraken BTC 1h: rsi < 30 hold 5; rsi > 70 hold 5'],
  ['ETH', 'lab-swarm', 'BTC kraken: rsi < 30 hold 5; rsi > 70 hold 5'],
  ['ETH', 'lab-swarm', 'BTC kraken rsi < 30 hold 5; rsi > 70 hold 5'],
  ['ETH', 'lab-swarm', 'rsi < 30 hold 5; rsi > 70 hold 5 on kraken'],
  ['ETH kraken', 'lab-swarm', 'BTC 1h: rsi < 30 hold 5; rsi > 70 hold 5'],
  ['ETH kraken', 'lab-swarm', 'rsi < 30 hold 5; rsi > 70 hold 5'],
  ['ETH', 'lab-swarm', 'BTC 1h: rsi < 30 hold 5; rsi > 70 hold 5'],
  ['ETH', 'lab-swarm', 'BTC kraken 1h: Dip: rsi < 30 hold 5; Fade: rsi > 70 hold 5'],
] as const)
  test(`WORDS3 chart ${chart}: /${cmd} ${words}`, LONG, async ($, on) => {
    const d = await desk($, on, { step: HOUR, count: 1200 })
    await d.cmd('lab-chart', `${chart} 1h`)
    const said = (await d.cmd(cmd, words)).replace(/\s+/g, ' ')
    expect(said.slice(0, 230)).toMatch(/kraken/.test(`${chart} ${words}`) ? /^Swarm: 2 rules on (BTC|ETH)\/USD Kraken/ : /^Swarm: 2 rules on (BTC|ETH) 1h/)
  })
