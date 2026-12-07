// 仕様「期間の評価」、「解決例」の「単体の期間」
import { describe, expect, test } from 'bun:test'
import { parseDuration, parseDurationSafe } from '../src/ms/index.ts'
import { ctx, expectError } from './helpers.ts'

describe('解決例: 単体の期間 (値は仕様「正規化」の形)', () => {
  test('値は ms 単位の number (500us は 0.5)', () => {
    expect(parseDuration('500us')).toBe(0.5)
    expect(parseDuration('1h30m')).toBe(5_400_000)
    expect(parseDuration('0h-1h')).toBe(-3_600_000)
    expect(parseDuration('1w')).toBe(604_800_000)
    expect(parseDuration('1d')).toBe(86_400_000)
    expect(parseDuration('1ns')).toBe(0.000001)
  })

  test('10 進のまま合計するので浮動小数点数の誤差が出ない (0.1ms0.2ms は 0.3)', () => {
    expect(parseDuration('0.1ms0.2ms')).toBe(0.3)
    expect(0.1 + 0.2).not.toBe(0.3)
  })

  test('0 の期間は +0 (−0 にならない)', () => {
    expect(Object.is(parseDuration('0h-0h'), 0)).toBe(true)
  })

  test.each([
    ['-1h', '期間は符号で始められない'],
    ['500', '500ms'],
    ['5mins', '5m'],
    ['1usec', '1us'],
    ['1day', '1D'],
    ['500msec', '500ms'],
    ['1millis', '1ms'],
  ])('%s はエラー (syntax。メッセージに %s)', (input, hint) => {
    const r = parseDurationSafe(input)
    expectError(r, 'syntax')
    expect(r.error?.message).toContain(hint)
  })

  test('暦の単位・切り捨て・T は期間の式に書けない (仕様「単位と項の基本規則」)', () => {
    for (const s of ['1M', '1D', '1Y', '1d/D', '1hT13:00', '1h+1M']) {
      const r = parseDurationSafe(s)
      expectError(r, 'syntax')
      expect(r.error?.message).toContain('暦の単位 (Y / M / D)・切り捨て・T は、期間の式には使えない')
    }
  })

  test('案内のために認識する綴りは最長一致の対象 (仕様「単位と項の基本規則」)', () => {
    // 1msec を 1ms と ec に、1mins を 1m と ins に分けて読まない
    for (const s of ['1msec', '1mins', '1week', '1weeks', '1days', '1hour', '1hours', '1hr', '1hrs', '1min', '1minute', '1minutes', '1sec', '1secs', '1second', '1seconds', '1millisec', '1milliseconds', '1micros', '1microsec', '1microseconds', '1nsec', '1nanos', '1nanosec', '1nanoseconds']) {
      const r = parseDurationSafe(s)
      expectError(r, 'syntax', 1)
      expect(r.error?.message).toContain('は使えない')
    }
  })

  test('大文字の単位や数字以外は受け付けない (仕様「字句」)', () => {
    for (const s of ['1H', '1Ms', '１h', '1h ', ' 1h', '1 h', '1.h', '.5h', '']) expectError(parseDurationSafe(s), 'syntax')
  })

  test('日時の表記は期間として読まない', () => {
    for (const s of ['2026-01-01', '12/3', '13:00', 'now', '20260101']) expectError(parseDurationSafe(s), 'syntax')
  })

  test('ctx.parseDuration も同じ', () => {
    expect(ctx().parseDuration('1h30m')).toBe(5_400_000)
    expectError(ctx().parseDurationSafe('-1h'), 'syntax')
  })
})

describe('期間の評価: 期間の範囲 (API 1: 絶対値が 2^53 − 1 ms まで)', () => {
  test('範囲の境界', () => {
    expect(parseDuration('9007199254740991ms')).toBe(Number.MAX_SAFE_INTEGER)
    expect(parseDuration('0s-9007199254740991ms')).toBe(-Number.MAX_SAFE_INTEGER)
    expectError(parseDurationSafe('9007199254740992ms'), 'out_of_range')
    expectError(parseDurationSafe('9007199254740993ms'), 'out_of_range')
    expectError(parseDurationSafe('0s-9007199254740993ms'), 'out_of_range')
  })

  test('全実装が扱える範囲 (315,576,000,000 秒) は扱える', () => {
    expect(parseDuration('315576000000s')).toBe(315_576_000_000_000)
  })

  test('範囲の判定は number に変換した値で行う', () => {
    // 9007199254740991.4 は 9007199254740991 に変換されるので範囲内
    expect(parseDuration('9007199254740991.4ms')).toBe(Number.MAX_SAFE_INTEGER)
  })

  test('途中の値が範囲を出ても、合計が範囲内なら受け付ける (仕様「期間の評価」は合計を 1 回だけ変換する)', () => {
    expect(parseDuration('9007199254740991ms1ms-1ms')).toBe(Number.MAX_SAFE_INTEGER)
  })
})
