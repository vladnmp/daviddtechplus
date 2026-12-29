import { expect, test } from 'claude-code/testing'
import { coinInIdea } from '../hooks/idea'

test('everyday words in an idea are no coin', () => {
  const m = { at: 0, xyzAt: 0, coins: Object.fromEntries(['BTC', 'ETH', 'SOL', 'HYPE', 'NEAR', 'LINK', 'ME', 'MOVE', 'GAS', 'PEOPLE', 'xyz:GOLD', 'xyz:NVDA'].map(c => [c, { coin: c, price: 1, prevDay: null, funding: null, openInterest: null, dayVolume: null }])) }
  for (const idea of ['too much hype, long here', 'near support, go long', 'long here, stops move up', 'people are long, gas is cheap', 'link in the chat, long?']) expect([idea, coinInIdea(m as never, idea).said]).toEqual([idea, null])
})
