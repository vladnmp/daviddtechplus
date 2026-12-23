// Practice keeps what came next to itself (1.5.6): the trade review worked out live is not used again in practice, nor
// the other way round; chart_read says how many alerts wait, never their prices; the context line counts the marks drawn.

import { expect, mock, test } from 'claude-code/testing'

import { CHART_TOOL_NAME, READ_TOOL_NAME, TRADES_TOOL_NAME } from '../hooks/register'
import { NOW, engine, typed } from './fixtures'
import { START, WALLET, memStore } from './fixtures-r2'
import { fill } from './fixtures-y'

const H = 3_600_000
const D = 24 * H
const LONG_RUN = { timeoutMs: 60_000 }

/** 24 finished ETH trips, one every 5 h (the last opened 101 h ago), and a BTC long opened before that one and closed 2 h ago at a loss. */
const BOOK = [
  ...Array.from({ length: 24 }, (_, i) => {
    const open = NOW - 9 * D + i * 5 * H
    return [fill(100 + 2 * i, open, '1', '0', { coin: 'ETH' }), fill(101 + 2 * i, open + H, '1', '1', { coin: 'ETH', side: 'A', closedPnl: '15' })]
  }).flat(),
  fill(1, NOW - 110 * H, '1', '0', {}),
  fill(2, NOW - 2 * H, '1', '1', { side: 'A', closedPnl: '-5000' }),
].sort((a, b) => Number(a.time) - Number(b.time))

for (const [name, order] of [['live first, then practice', ['live', 'practice']], ['practice first, then live', ['practice', 'live']]] as const) {
  test(`the trade review within one minute, ${name}: each holds only the trips closed by its own time`, LONG_RUN, async ($, on) => {
    engine(on, { fills: (_, from, to) => BOOK.filter(f => Number(f.time) >= from && Number(f.time) <= to) })
    mock.clock(on, { now: NOW })
    memStore(on)
    await $.session.start(START)
    await $.command.run(typed('lab-chart', 'BTC 1h'))
    const review = async (where: 'live' | 'practice') => {
      await $.tool.call({ tool: CHART_TOOL_NAME, replay: where === 'live' ? 'off' : '10' } as never)
      return String((await $.tool.call({ tool: TRADES_TOOL_NAME, wallet: WALLET, review: true } as never)).result ?? '')
    }
    const said: Record<string, string> = {}
    for (const where of order) said[where] = await review(where)
    expect(said.live).toMatch(/\b25 finished trips/)
    expect(said.live).toMatch(/-\$4,/)
    expect(said.practice).toMatch(/\b24 finished trips/)
    expect(said.practice).not.toMatch(/-\$4,/)
  })
}

test('chart_read in practice: how many alerts wait, never a price; live again it lists them', LONG_RUN, async ($, on) => {
  const w = engine(on)
  mock.clock(on, { now: NOW })
  memStore(on)
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const level = Math.round(w.price('BTC') + 20)
  await $.command.run(typed('lab-alert', `BTC above ${level}`))
  const readText = async () => String((await $.tool.call({ tool: READ_TOOL_NAME, candles: 1 } as never)).result ?? '')
  const price = level.toLocaleString('en-US')
  expect(await readText()).toContain(`Alerts waiting: 1) BTC above ${price}`)
  const start = String((await $.tool.call({ tool: CHART_TOOL_NAME, replay: '10' } as never)).result ?? '')
  for (const text of [start, await readText()]) expect([text.includes('1 alert waits until the chart is live again.'), text.includes('Alerts waiting'), text.includes(price)]).toEqual([true, false, false])
  await $.command.run(typed('lab-alert', 'ETH below 1'))
  expect(await readText()).toContain('2 alerts wait until the chart is live again.')
  await $.tool.call({ tool: CHART_TOOL_NAME, replay: 'off' } as never)
  expect(await readText()).toContain(`Alerts waiting: 1) BTC above ${price}`)
})

test('the context line counts the marks practice draws, not one on a hidden candle', LONG_RUN, async ($, on) => {
  engine(on)
  mock.clock(on, { now: NOW })
  memStore(on)
  let context = ''
  on('prompt.submit', (_, e) => ((context = (e.context ?? []).join(' ')), { text: e.text }))
  await $.session.start(START)
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  await $.tool.call({ tool: CHART_TOOL_NAME, marks: [{ time: new Date(NOW - 3 * H).toISOString(), label: 'here' }] } as never)
  const ask = async () => {
    context = ''
    await $.prompt.submit({ text: 'what do you see?', attachments: [], origin: 'person' } as never)
    return context
  }
  expect(await ask()).toContain('1 mark')
  await $.tool.call({ tool: CHART_TOOL_NAME, replay: '10' } as never)
  const inPractice = await ask()
  expect([inPractice.includes('BTC 1h'), /\d marks?\b/.test(inPractice)]).toEqual([true, false])
})
