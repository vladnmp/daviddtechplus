import { expect, test } from 'claude-code/testing'
import { BAND } from './fixtures'
import { LONG, desk } from './fixtures-pa'

/** The watchlist of the last round before 1.5.12: every line starts from the saved list, a word in capitals is the coin, and what a line leaves out is said. */
const MORE = { xyz: { COIN: 210, TSLA: 260, NOW: 890 } }
const next = (said: string) => /\nNext: (\/.*)$/.exec(said)?.[1] ?? ''

test('COIN is the Coinbase stock wherever it stands: in the watchlist, in the tool field and on the chart', LONG, async ($, on) => {
  const d = await desk($, on, MORE)
  await d.cmd('lab-chart', 'btc 1h')
  const wrong: string[] = []
  for (const [line, list] of [
    ['btc eth COIN', ['BTC', 'ETH', 'xyz:COIN']], ['btc doge COIN', ['BTC', 'DOGE', 'xyz:COIN']], ['btc doge coin', ['BTC', 'DOGE']], ['COIN nvda tsla', ['xyz:COIN', 'xyz:NVDA', 'xyz:TSLA']], ['COIN', ['xyz:COIN']], ['add COIN', ['BTC', 'ETH', 'SOL', 'xyz:COIN']],
    ['btc eth coin', ['BTC', 'ETH', 'xyz:COIN']], ['coin btc', ['xyz:COIN', 'BTC']], ['add $coin', ['BTC', 'ETH', 'SOL', 'xyz:COIN']], ['add my coins doge', ['BTC', 'ETH', 'SOL', 'DOGE']],
  ] as [string, string[]][])
    for (const door of ['typed', 'tool']) {
      await d.cmd('lab-watch', 'btc, eth, sol')
      const said = door === 'typed' ? await d.cmd('lab-watch', line) : await d.tool('chart', { watchlist: line })
      if (String(d.store.get('watch')) !== String(list)) wrong.push(`${door} ${line} => ${String(d.store.get('watch'))}: ${said.slice(0, 120)}`)
    }
  for (const [line, open] of [['4h COIN', 'COIN 4h'], ['4h coin', 'COIN 4h'], ['1d COIN', 'COIN 1d'], ['COIN 4h', 'COIN 4h'], ['doge coin 4h', 'DOGE 4h'], ['sol chart please', 'SOL 4h']] as const) {
    await d.cmd('lab-chart', 'btc 4h')
    const said = await d.cmd('lab-chart', line)
    if (!said.startsWith(`${open} chart open`)) wrong.push(`/lab-chart ${line} => ${said.slice(0, 80)}`)
  }
  expect(wrong).toEqual([])
})

test('a list another window saved is the one a line works on: nothing of it goes unasked', LONG, async ($, on) => {
  const d = await desk($, on, MORE)
  await d.cmd('lab-chart', 'btc 1h')
  const wrong: string[] = []
  const OTHER = ['BTC', 'xyz:NVDA', 'xyz:COIN']
  // This window has no list of its own (null), or an older one.
  for (const own of [null, 'btc eth hype'])
    for (const [line, list] of [
      ['', OTHER], ['on', OTHER], ['list', OTHER], ['off', OTHER], ['clear', OTHER], ['add doge', [...OTHER, 'DOGE']], ['remove hype', OTHER], ['remove nvda', ['BTC', 'xyz:COIN']], ['add nosuchcoin', OTHER], ['undo', OTHER],
    ] as [string, string[]][])
      for (const door of ['typed', 'tool']) {
        if (door === 'tool' && line === '') continue
        d.store.delete('watch')
        d.store.delete('watchOff')
        await d.cmd('lab-watch', own ?? 'off')
        d.store.set('watch', [...OTHER])
        d.store.delete('watchOff')
        const said = door === 'typed' ? await d.cmd('lab-watch', line) : await d.tool('chart', { watchlist: line })
        if (String(d.store.get('watch')) !== String(list)) wrong.push(`${own} ${door} "${line}" => ${String(d.store.get('watch'))}: ${said.slice(0, 120)}`)
        if (line === 'list' && !said.includes('BTC, NVDA, COIN')) wrong.push(`${own} ${door} list => ${said.slice(0, 120)}`)
      }
  // A scan and the check read it as well.
  await d.cmd('lab-watch', 'btc eth hype')
  d.store.set('watch', ['BTC', 'DOGE'])
  for (const words of ['now', 'rsi < 99']) if (!/DOGE/.test(await d.cmd('lab-scan', words))) wrong.push(`scan ${words}`)
  expect(wrong).toEqual([])
})

test('a list another window hid is marked as shown once it is shown here; an older one comes back only with its line', LONG, async ($, on) => {
  const d = await desk($, on, MORE)
  for (const line of ['btc nvda', '', 'add doge', 'on']) {
    await d.cmd('lab-watch', 'btc eth')
    d.store.set('watchOff', true)
    await d.cmd('lab-watch', line)
    expect([line, d.store.get('watchOff')]).toEqual([line, undefined])
  }
  await d.cmd('lab-watch', 'btc eth')
  await d.cmd('lab-watch', 'btc eth doge')
  d.store.set('watch', ['xyz:GOLD', 'SOL'])
  const said = await d.cmd('lab-watch', 'undo')
  expect(said).toMatch(/changed in another window since, so nothing was undone; .*Gold, SOL/)
  expect(d.store.get('watch')).toEqual(['xyz:GOLD', 'SOL'])
  // The line below only shows the list; the older one is named in the answer, for the member to type.
  await d.type(next(said))
  expect(d.store.get('watch')).toEqual(['xyz:GOLD', 'SOL'])
  expect(said).toContain('; /lab-watch BTC ETH brings it back.')
  await d.cmd('lab-watch', 'BTC ETH')
  await d.cmd('lab-watch', 'undo')
  expect(d.store.get('watch')).toEqual(['xyz:GOLD', 'SOL'])
})

test('a coin is taken off however it is said, one goes in beside the others with "too" or "to my list", and in doubt the list stays', LONG, async ($, on) => {
  const d = await desk($, on, MORE)
  const wrong: string[] = []
  for (const door of ['typed', 'tool'] as const) {
    for (const [line, left] of [
      ['take off sol', 'BTC,ETH'], ['take sol off', 'BTC,ETH'], ['take out sol', 'BTC,ETH'], ['sol off', 'BTC,ETH'], ['off sol', 'BTC,ETH'], ['clear sol', 'BTC,ETH'], ['hide sol', 'BTC,ETH'], ['sol off my list', 'BTC,ETH'], ['remove sol from the list', 'BTC,ETH'], ['take btc and sol off', 'ETH'], ['take sol off, add doge', 'BTC,ETH,DOGE'], ['sol off please', 'BTC,ETH'],
      ['doge too', 'BTC,ETH,SOL,DOGE'], ['also doge', 'BTC,ETH,SOL,DOGE'], ['add doge too', 'BTC,ETH,SOL,DOGE'], ['add doge to my list', 'BTC,ETH,SOL,DOGE'], ['doge to my watchlist', 'BTC,ETH,SOL,DOGE'], ['btc eth to my list', 'BTC,ETH,SOL'],
      ['clear doge', 'BTC,ETH,SOL'], ['hide it', 'BTC,ETH,SOL'], ['sol from my watchlist', 'BTC,ETH,SOL'], ['take sol', 'BTC,ETH,SOL'], ['save doge', 'BTC,ETH,SOL'], ['off', 'BTC,ETH,SOL'], ['clear the list', 'BTC,ETH,SOL'], ['clear all', 'BTC,ETH,SOL'],
    ] as const) {
      await d.cmd('lab-watch', 'btc eth sol')
      const said = door === 'typed' ? await d.cmd('lab-watch', line) : await d.tool('chart', { watchlist: line })
      if (String(d.store.get('watch')) !== left) wrong.push(`${door} "${line}" => ${String(d.store.get('watch'))}: ${said.slice(0, 160)}`)
    }
  }
  expect(wrong).toEqual([])
})

test('undo after off or clear shows the list again, with its newest coins', LONG, async ($, on) => {
  const d = await desk($, on, MORE)
  const isBand = async (coin: string) => {
    const band = await $.ui.mount({ ...BAND, surface: 'desktop' })
    const is = (await band.find({ type: 'Button', key: `coin-${coin}` })) !== undefined
    await band.unmount()
    return is
  }
  for (const away of ['off', 'clear', 'hide'])
    for (const door of ['typed', 'tool']) {
      const say = (words: string) => (door === 'typed' ? d.cmd('lab-watch', words) : d.tool('chart', { watchlist: words }))
      await say('btc eth sol')
      await say('add doge')
      await say(away)
      expect([away, door, await isBand('DOGE')]).toEqual([away, door, false])
      const said = await say('undo')
      expect([away, door, said.split(' (')[0], await isBand('DOGE'), d.store.get('watch'), d.store.get('watchOff')]).toEqual([away, door, 'Watchlist above the prompt: BTC, ETH, SOL, DOGE', true, ['BTC', 'ETH', 'SOL', 'DOGE'], undefined])
    }
  // An undo that takes a coin off again names the list it replaced.
  await d.cmd('lab-watch', 'btc eth')
  await d.cmd('lab-watch', 'add doge')
  expect(await d.cmd('lab-watch', 'undo')).toContain('Before: BTC, ETH, DOGE; /lab-watch undo brings it back.')
})

test('a removal takes off the entry that is named, whatever else the word means, and only that one', LONG, async ($, on) => {
  const d = await desk($, on, MORE)
  const wrong: string[] = []
  for (const [list, line, left] of [
    [['ADD', 'DOGE'], 'remove add', ['DOGE']], [['ADD', 'DOGE'], 'remove ADD', ['DOGE']], [['MY', 'COINS', 'BTC'], 'remove my', ['COINS', 'BTC']], [['MY', 'COINS', 'BTC'], 'remove coins', ['MY', 'BTC']],
    [['BTC', 'ETH', 'SOL'], '- sol', ['BTC', 'ETH']], [['BTC', 'ETH', 'SOL'], 'sol remove', ['BTC', 'ETH']], [['BTC', 'ETH', 'SOL'], 'doge add', ['BTC', 'ETH', 'SOL', 'DOGE']],
    [['BTC', 'ETH'], '+ doge - eth', ['BTC', 'DOGE']], [['BTC', 'ETH'], 'btc - sol', ['BTC', 'SOL']],
    [['BTC', 'xyz:COIN'], 'remove coin', ['BTC']], [['BTC', 'DOGE', 'xyz:COIN'], 'remove doge', ['BTC', 'xyz:COIN']],
    [['BTC', 'ETH'], 'remove btc kraken', ['BTC', 'ETH']], [['kraken:BTC/USD', 'ETH'], 'remove btc hyperliquid', ['kraken:BTC/USD', 'ETH']], [['BTC', 'kraken:BTC/USD'], 'remove btc', ['kraken:BTC/USD']],
    [['kraken:BTC/USD', 'coinbase:BTC/USD'], 'remove btc', ['kraken:BTC/USD', 'coinbase:BTC/USD']], [['BTC', 'ETH', 'SOL'], 'add doge remove', ['BTC', 'ETH', 'SOL']],
  ] as [string[], string, string[]][]) {
    // The saved list of a session before, as this one starts with it.
    await d.cmd('lab-watch', 'off')
    d.store.set('watch', [...list])
    d.store.delete('watchOff')
    await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
    const said = await d.cmd('lab-watch', line)
    if (String(d.store.get('watch')) !== String(left)) wrong.push(`${list} "${line}" => ${String(d.store.get('watch'))}: ${said.slice(0, 160)}`)
  }
  expect(wrong).toEqual([])
})

test('a full list names as many coins as must go, an offer is a coin not in it, and the tool takes each item of a list as one coin', LONG, async ($, on) => {
  const d = await desk($, on, MORE)
  await d.cmd('lab-watch', 'btc eth sol hype')
  const full = await d.cmd('lab-watch', 'add doge xrp link avax')
  expect(full).toContain('/lab-watch remove SOL HYPE makes room.')
  await d.cmd('lab-watch', 'remove sol hype')
  await d.cmd('lab-watch', 'add doge xrp link avax')
  expect(d.store.get('watch')).toEqual(['BTC', 'ETH', 'DOGE', 'XRP', 'LINK', 'AVAX'])
  expect(await d.cmd('lab-watch', 'list')).not.toMatch(/lab-watch add/)
  await d.cmd('lab-watch', 'btc doge xrp')
  const offer = /"\/lab-watch add (\S+)"/.exec(await d.cmd('lab-watch', 'list'))?.[1]
  expect(['BTC', 'DOGE', 'XRP', undefined]).not.toContain(offer)
  await d.cmd('lab-watch', `add ${offer}`)
  expect(d.store.get('watch')).toEqual(['BTC', 'DOGE', 'XRP', offer])
  await d.tool('chart', { watchlist: ['BTC', 'ETH Kraken', 'SOL'] })
  expect(d.store.get('watch')).toEqual(['BTC', 'kraken:ETH/USD', 'SOL'])
})

test('a broker is called silent once it was asked and gave no price, not for a coin that is new in the list', LONG, async ($, on) => {
  const d = await desk($, on, MORE)
  await d.cmd('lab-chart', 'btc kraken 1h')
  for (const line of ['btc eth', 'btc eth sol', 'add doge', 'btc coinbase, eth binance']) expect([line, /does not answer|Not on/.exec(await d.cmd('lab-watch', line))?.[0]]).toEqual([line, undefined])
  d.store.set('watch', ['kraken:XRP/USD', 'coinbase:ETH/USD'])
  expect(await d.cmd('lab-watch', '')).not.toMatch(/does not answer/)
  d.b.how.coinbase = { status: 503, text: '' }
  await d.wait(900_000)
  expect(await d.cmd('lab-watch', '')).toContain('Coinbase does not answer just now: ETH/USD. It stays in the list.')
})

test('a broker that keeps silent holds a watchlist line up for seconds, not for as long as it keeps silent, and the line is done', LONG, async ($, on) => {
  const hung: (() => void)[] = []
  let isHung = false
  on('http.fetch', { url: /kraken/ }, async (_, e, next) => (isHung ? new Promise<never>((_ok, fail) => void hung.push(() => fail(new Error('gone')))) : next(e)))
  const d = await desk($, on, MORE)
  await d.cmd('lab-chart', 'btc 1h')
  await d.cmd('lab-watch', 'btc kraken, eth kraken, sol')
  isHung = true
  for (const [line, list] of [['', 'BTC/USD Kraken, ETH/USD Kraken, SOL'], ['add doge', 'BTC/USD Kraken, ETH/USD Kraken, SOL, DOGE'], ['remove sol', 'BTC/USD Kraken, ETH/USD Kraken, DOGE']] as const) {
    await d.wait(900_000)
    const from = d.now()
    const said = await d.cmd('lab-watch', line)
    expect([line, d.now() - from <= 4_000 || d.now() - from, said.startsWith(`Watchlist above the prompt: ${list} (`) || said]).toEqual([line, true, true])
    expect([line, said]).toEqual([line, expect.stringContaining('Kraken does not answer just now: BTC/USD, ETH/USD. They stay in the list.')])
  }
  isHung = false
  hung.forEach(end => end())
  await d.wait(1_000)
})

test('a watchlist emptied in another window is empty here too: the next line brings nothing of the old one back', LONG, async ($, on) => {
  const d = await desk($, on, MORE)
  await d.cmd('lab-chart', 'btc 1h')
  await d.cmd('lab-watch', 'DOGE XRP')
  for (const line of ['add LINK', 'remove DOGE']) {
    d.store.delete('watch')
    const said = await d.cmd('lab-watch', line)
    const list = (d.store.get('watch') as string[] | undefined) ?? []
    expect([line, list.includes('DOGE') || list.includes('XRP'), said.slice(0, 60)]).toEqual([line, false, said.slice(0, 60)])
  }
})
