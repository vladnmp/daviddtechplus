import { expect, mock, test } from 'claude-code/testing'

import { DATA_LINE } from '../hooks/data'
import { NOW, PANE, engine, typed } from './fixtures'

const candleReads = (requests: string[]) => requests.filter(r => r.includes('candleSnapshot')).length

test('/lab-chart opens the pane: header, price, funding, Raster on the terminal, Svg elsewhere', { timeoutMs: 20000 }, async ($, on) => {
  const w = engine(on)
  mock.clock(on, { now: NOW })
  mock.store(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const r = await $.command.run(typed('lab-chart', 'btc 1h'))
  expect(w.opens).toEqual(['lab-desk-chart'])
  expect(r.text).toContain('BTC 1h chart open, refreshing every 30 s.')
  expect(r.text).toContain('funding +10.95%/yr')
  expect(r.text).toContain('Next: /lab-watch')
  expect(w.statuses.at(-1)).toBe('Lab desk READ-ONLY · as of 12:00:00 UTC · BTC 97,123 +1.2% · funding +10.95%/yr')

  const term = await $.ui.mount({ ...PANE, surface: 'terminal' })
  const raster = await term.find({ type: 'Raster' })
  expect(raster?.props.columns).toBe(100)
  expect(Number(raster?.props.rows)).toBeGreaterThanOrEqual(20)
  expect((await term.find({ type: 'Text', text: /^BTC-PERP/ }))?.text).toContain('funding +10.95%/yr')
  expect(await term.find({ type: 'Text', text: /^last · / })).toBeDefined()
  expect((await term.find({ type: 'Text', text: /Market data/ }))?.text).toBe(`READ-ONLY · as of 12:00:00 UTC · ${DATA_LINE}`)
  expect(await term.find({ type: 'Button', key: 'iv-1h' })).toBeDefined()
  await term.unmount()

  for (const surface of ['desktop', 'vscode', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    const pics = await ui.findAll({ type: 'Svg' })
    const svg = pics.at(-1)
    expect(String(svg?.props.source).startsWith('<svg')).toBe(true)
    expect(svg?.props.isInteractive).toBe(true)
    // Desktop: a still copy of the same picture lies under the interactive one, so an update never shows an empty chart.
    expect(pics).toHaveLength(surface === 'desktop' ? 2 : 1)
    if (surface === 'desktop') {
      expect(pics[0]?.props.source).toBe(svg?.props.source)
      expect(pics[0]?.props.height).toBe(svg?.props.height)
      expect(pics[0]?.props.isInteractive).toBeUndefined()
      expect((await ui.find({ type: 'Box', key: 'chart-live' }))?.props).toMatchObject({ position: 'absolute', top: 0, left: 0, width: '100%' })
    }
    expect(String(svg?.props.alt)).toContain('BTC 1h candle chart')
    // The desktop footer says where the prices come from in plain words.
    expect((await ui.find({ type: 'Text', text: /Prices from Hyperliquid/ }))?.text).toBe('READ-ONLY. Prices from Hyperliquid, updated 12:00 UTC.')
    await ui.unmount()
  }
})

test('a narrow pane says so instead of drawing; a wide one draws wide', { timeoutMs: 20000 }, async ($, on) => {
  engine(on)
  mock.clock(on, { now: NOW })
  mock.store(on)
  await $.command.run(typed('lab-chart', 'BTC'))
  const narrow = await $.ui.mount({ ...PANE, surface: 'terminal', props: { ...PANE.props, bodyColumns: 16 } })
  expect(await narrow.find({ type: 'Raster' })).toBeUndefined()
  expect(await narrow.find({ type: 'Text', text: /too small for the chart/ })).toBeDefined()
  await narrow.unmount()
  const wide = await $.ui.mount({ ...PANE, surface: 'terminal', props: { ...PANE.props, bodyColumns: 240, scroll: { offset: 0, bodyRows: 60 } } })
  const raster = await wide.find({ type: 'Raster' })
  expect(raster?.props.columns).toBe(240)
  expect(raster?.props.rows).toBe(40)
  await wide.unmount()
})

test('the cursor buttons move the readout back and forth', { timeoutMs: 20000 }, async ($, on) => {
  engine(on)
  mock.clock(on, { now: NOW })
  mock.store(on)
  await $.command.run(typed('lab-chart', 'BTC'))
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'back' })
  await ui.press({ key: 'back' })
  expect(await ui.find({ type: 'Text', text: /^2 back · / })).toBeDefined()
  await ui.press({ key: 'fwd' })
  expect(await ui.find({ type: 'Text', text: /^1 back · / })).toBeDefined()
  await ui.press({ key: 'last' })
  expect(await ui.find({ type: 'Text', text: /^last · / })).toBeDefined()
  await ui.unmount()
})

test('refresh runs on the clock while the pane is up and stops when /lab-chart close closes it', { timeoutMs: 20000 }, async ($, on) => {
  const w = engine(on)
  const clock = mock.clock(on, { now: NOW })
  mock.store(on)
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const first = candleReads(w.requests)
  expect(first).toBe(1)
  await clock.advance(30_000)
  expect(candleReads(w.requests)).toBe(2)
  await clock.advance(30_000)
  expect(candleReads(w.requests)).toBe(3)

  expect((await $.command.run(typed('lab-chart', 'close'))).text).toBe('Chart pane closed.\nNext: /lab-chart BTC 1h')
  expect(w.closes).toEqual(['lab-desk-chart'])
  expect(w.statuses.at(-1)).toBeUndefined()
  await clock.advance(300_000)
  expect(candleReads(w.requests)).toBe(3)
})

test('a pane the person closed (gone from the pane list) stops the refresh at the next tick', { timeoutMs: 20000 }, async ($, on) => {
  const w = engine(on)
  const clock = mock.clock(on, { now: NOW })
  mock.store(on)
  await $.command.run(typed('lab-chart', 'BTC 5m'))
  expect(candleReads(w.requests)).toBe(1)
  w.isOpen = false
  await clock.advance(15_000)
  await clock.advance(120_000)
  expect(candleReads(w.requests)).toBe(1)
})

test('close, an unknown coin and an unreachable API each answer in a line', { timeoutMs: 20000 }, async ($, on) => {
  const w = engine(on)
  mock.clock(on, { now: NOW })
  mock.store(on)
  expect((await $.command.run(typed('lab-chart', 'NOPE'))).text).toBe('No perp named NOPE on Hyperliquid. Try BTC, ETH, SOL or HYPE.\nNext: /lab-chart BTC 1h')
  expect(w.opens).toHaveLength(0)
  expect((await $.command.run(typed('lab-chart', 'close'))).text).toBe('No chart was open.\nNext: /lab-chart BTC 1h')
  expect((await $.command.run(typed('lab-chart', 'BTC ETH SOL'))).text).toMatch(/^\/lab-chart takes a coin, a broker \(Hyperliquid, Kraken, Coinbase, Binance, Bybit\) and a timeframe \(1m 5m 15m 1h 4h 1d 1w\)\.\nNext: \/lab-chart BTC$/)
})

test('Hyperliquid down: the command says so and opens nothing', { timeoutMs: 20000 }, async ($, on) => {
  const w = engine(on, { isFetchDown: true })
  mock.clock(on, { now: NOW })
  mock.store(on)
  const r = await $.command.run(typed('lab-chart', 'BTC'))
  expect(r.text).toBe('Hyperliquid did not answer, so the chart was not opened. Try again in a minute.\nNext: /lab-chart BTC')
  expect(w.opens).toHaveLength(0)
})

test('switching interval while a refresh runs: the new interval still loads when that refresh ends', { timeoutMs: 20000 }, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const w = engine(on, { delay: body => (body.includes('"interval":"4h"') ? clock.sleep(5_000) : undefined) })
  mock.store(on)
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  const slow = $.command.run(typed('lab-chart', 'BTC 4h'))
  await clock.settle()
  await $.command.run(typed('lab-chart', 'BTC 15m'))
  expect(w.requests.some(r => r.includes('"interval":"15m"'))).toBe(false)
  await clock.advance(5_000)
  await slow
  expect(w.requests.some(r => r.includes('"interval":"15m"'))).toBe(true)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: /Loading candles/ })).toBeUndefined()
  expect(await ui.find({ type: 'Raster' })).toBeDefined()
  await ui.unmount()
})

test('a refresh that never answers does not freeze the chart: it is given up after 20 s, and the next tick starts a new one', { timeoutMs: 20000 }, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  let held = 0
  const w = engine(on, {
    delay: body => (body.includes('candleSnapshot') && candleReads(w.requests) === 2 && held++ === 0 ? clock.sleep(3_600_000) : undefined),
  })
  mock.store(on)
  await $.command.run(typed('lab-chart', 'BTC 1h'))
  expect(candleReads(w.requests)).toBe(1)
  await clock.advance(30_000)
  expect(candleReads(w.requests)).toBe(2)
  await clock.advance(19_000)
  expect(candleReads(w.requests)).toBe(2)
  await clock.advance(11_000)
  expect(candleReads(w.requests)).toBe(3)
})
