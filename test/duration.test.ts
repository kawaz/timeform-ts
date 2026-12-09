// 仕様「期間の評価」、「解決例」の「単体の期間」、DESIGN「数値の読み取り」
import { describe, expect, test } from 'bun:test'
import { explainError, parseDuration } from '../src/index.ts'
import { expectError } from './helpers.ts'

describe('解決例: 単体の期間 (値は ms 単位の number)', () => {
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

  // 案内文 (explainError) に、正しい書き方が含まれる
  test.each([
    ['-1h', '0h-1h'],
    ['500', '500ms'],
    ['5mins', '5m'],
    ['1usec', '1us'],
    ['1day', '1D'],
    ['500msec', '500ms'],
    ['1millis', '1ms'],
  ])('%s はエラー (syntax。案内文に %s)', (input, hint) => {
    expect(explainError(expectError(() => parseDuration(input), 'syntax'))).toContain(hint)
  })

  test('暦の単位・切り捨て・T は期間の式に書けない (仕様「単位と項の基本規則」)', () => {
    for (const s of ['1M', '1D', '1Y', '1d/D', '1hT13:00', '1h+1M']) {
      const e = expectError(() => parseDuration(s), 'syntax')
      expect(e.reason).toBe('calendar_in_duration')
    }
  })

  test('案内のために認識する綴りは最長一致の対象 (仕様「単位と項の基本規則」)', () => {
    // 1msec を 1ms と ec に、1mins を 1m と ins に分けて読まない
    for (const s of ['1msec', '1mins', '1week', '1weeks', '1days', '1hour', '1hours', '1hr', '1hrs', '1min', '1minute', '1minutes', '1sec', '1secs', '1second', '1seconds', '1millisec', '1milliseconds', '1micros', '1microsec', '1microseconds', '1nsec', '1nanos', '1nanosec', '1nanoseconds']) {
      const e = expectError(() => parseDuration(s), 'syntax', 1)
      expect(e.reason).toBe('misspelled_unit')
      expect(explainError(e)).toContain(`'${s.slice(1)}' is not a unit`)
    }
  })

  test('大文字の単位や数字以外は受け付けない (仕様「字句」)', () => {
    for (const s of ['1H', '1Ms', '１h', '1h ', ' 1h', '1 h', '1.h', '.5h', '']) expectError(() => parseDuration(s), 'syntax')
  })

  test('日時の表記は期間として読まない', () => {
    for (const s of ['2026-01-01', '12/3', '13:00', 'now', '20260101']) expectError(() => parseDuration(s), 'syntax')
  })
})

describe('期間の評価: 期間の範囲 (DESIGN「値の範囲」: 絶対値が 2^53 − 1 ms まで)', () => {
  test('範囲の境界', () => {
    expect(parseDuration('9007199254740991ms')).toBe(Number.MAX_SAFE_INTEGER)
    expect(parseDuration('0s-9007199254740991ms')).toBe(-Number.MAX_SAFE_INTEGER)
    expectError(() => parseDuration('9007199254740992ms'), 'out_of_range')
    expectError(() => parseDuration('9007199254740993ms'), 'out_of_range')
    expectError(() => parseDuration('0s-9007199254740993ms'), 'out_of_range')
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

describe('DESIGN「数値の読み取り」: 日常的な入力で誤差を出さない', () => {
  // 数と単位の積を整数だけの演算で ms と ns の合計に足し、最後に割り算 1 回で number にするので、
  // 10 進の値に最も近い number になる (小数の倍率や Number("1.15") * 3600000 では最下位桁がずれる)
  test.each([
    ['1.15h', 4_140_000], // Number('1.15') * 3600000 は 4139999.9999999995
    ['1ms118us', 1.118], // 1 + 118000 / 1e6 と分けて足すと 1.1179999999999999
    ['9us', 0.009], // 9 * 0.001 は 0.009000000000000001
    ['0.1ms0.2ms', 0.3],
    ['0.5ms', 0.5],
    ['1.0000001h', 3_600_000.36], // 小数部の掛け算の前に倍率と 10^k を約分する (1 × 360000 ns)
    ['1.500h', 5_400_000], // 小数部の末尾の 0 は削る
    ['0.4ns0.4ns', 0.0000008], // ns でも整数にならない項は number の小数で足す (4e-7 + 4e-7 は正確に 8e-7)
    ['1.2005us', 0.0012005],
    // ns 未満の端数を持つ項が 1 つだけなら、10 進の文字列を組んで 1 回だけ変換する (符号が違えば 1 ns 借りる)
    ['41ms609us509.87984621ns', 41.60950987984621],
    ['1ms-0.5ns', 0.9999995],
    ['0s-1ms+0.5ns', -0.9999995],
    ['1.6575319859248802ns', 0.0000016575319859248802],
  ])('%s は %p', (input, expected) => {
    expect(parseDuration(input)).toBe(expected)
  })
})
