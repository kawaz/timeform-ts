// 仕様「数値型と精度」の 10 進のまま正確に計算して最も近い number にする変換 (内部の演算)
import { describe, expect, test } from 'bun:test'
import { decFromDigits, decFromNumber, decRoundToIncrement, decToNumber } from '../src/core/decimal.ts'

describe('decToNumber は最も近い number にする', () => {
  test('ちょうど中間なら偶数への丸め', () => {
    expect(decToNumber(decFromDigits('9007199254740993', ''))).toBe(9007199254740992)
    expect(decToNumber(decFromDigits('9007199254740995', ''))).toBe(9007199254740996)
    // 中間よりわずかに上なら上へ
    expect(decToNumber(decFromDigits('9007199254740993', '0000000000000000000001'))).toBe(9007199254740994)
  })

  test('JS の数値リテラルの変換と同じ (無作為の 10 進数)', () => {
    let seed = 42
    const rand = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648
      return seed
    }
    for (let i = 0; i < 5000; i++) {
      const intLen = 1 + (rand() % 18)
      const fracLen = rand() % 25
      let int = String(1 + (rand() % 9))
      for (let k = 1; k < intLen; k++) int += String(rand() % 10)
      let frac = ''
      for (let k = 0; k < fracLen; k++) frac += String(rand() % 10)
      const expected = Number(`${int}${frac === '' ? '' : `.${frac}`}`)
      expect(decToNumber(decFromDigits(int, frac))).toBe(expected)
    }
  })

  test('小さい値と負の値', () => {
    expect(decToNumber({ m: 8n, e: 7 })).toBe(8e-7)
    expect(decToNumber({ m: -15n, e: 1 })).toBe(-1.5)
    expect(decToNumber({ m: 1n, e: 300 })).toBe(1e-300)
    expect(decToNumber({ m: 0n, e: 5 })).toBe(0)
  })
})

describe('decFromNumber は最短の 10 進数', () => {
  test.each([
    [0.1, 1n, 1],
    [1e-7, 1n, 7],
    [1.5e-7, 15n, 8],
    [8.64e15, 8640000000000000n, 0],
    [-0.5, -5n, 1],
    [-0, 0n, 0],
  ])('%p', (x, m, e) => {
    expect(decFromNumber(x)).toEqual({ m, e })
  })
})

describe('decRoundToIncrement', () => {
  test.each([
    ['trunc', 15n, 10n],
    ['trunc', -15n, -10n],
    ['expand', 11n, 20n],
    ['expand', -11n, -20n],
    ['ceil', -15n, -10n],
    ['floor', -15n, -20n],
    ['halfExpand', 15n, 20n],
    ['halfExpand', -15n, -20n],
    ['halfEven', 15n, 20n],
    ['halfEven', 25n, 20n],
    ['halfEven', -25n, -20n],
    ['halfEven', -35n, -40n],
  ] as const)('%s %p → %p (刻み 10)', (mode, v, expected) => {
    const r = decRoundToIncrement({ m: v, e: 0 }, { m: 10n, e: 0 }, mode)
    expect(r).toEqual({ m: expected, e: 0 })
  })
})
