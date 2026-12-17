// The running total's zero line in the test picture reads "0%", never "0.00000%" when its step is not round.
import { expect, test } from 'claude-code/testing'
import { levelLabel } from '../hooks/tester'

test('the zero line reads 0%, whatever the step', () => {
  expect(levelLabel(0, 0.0812345)).toBe('0%')
  expect(levelLabel(0, 0.05)).toBe('0%')
  expect(levelLabel(1e-12, 0.0812345)).toBe('0%')
})

test('other levels keep their sign and the decimals their step needs', () => {
  expect(levelLabel(0.05, 0.05)).toBe('+5%')
  expect(levelLabel(-0.025, 0.025)).toBe('−2.5%')
  expect(levelLabel(0.1, 0.1)).toBe('+10%')
})
