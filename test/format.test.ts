// 仕様「出力と正規化」(API 1.2 出力と正規化)
import { describe, expect, test } from 'bun:test'
import { localOffsetSecondsAt } from '../src/core/local.ts'
import { formatOffsetSeconds } from '../src/core/parser.ts'
import {
  type FormatDurationOptions,
  formatDuration,
  formatTimeRange,
  formatTimestamp,
  newParserContext,
  normalizeDuration,
  normalizeDurationSafe,
  normalizeTimeRange,
  normalizeTimeRangeSafe,
  normalizeTimestamp,
  normalizeTimestampSafe,
  parseDuration,
} from '../src/ms/index.ts'
import { expectError, NOW } from './helpers.ts'

const H = 3_600_000
const M = 60_000
const S = 1000
const D = 86_400_000

describe('日時の出力', () => {
  test('RFC 3339 の形。オフセットが 0 なら Z', () => {
    expect(formatTimestamp(0, 'Z')).toBe('1970-01-01T00:00:00Z')
    expect(formatTimestamp(0, '+00:00')).toBe('1970-01-01T00:00:00Z')
    expect(formatTimestamp(0, '-00:00')).toBe('1970-01-01T00:00:00Z')
    expect(formatTimestamp(0, '+0900')).toBe('1970-01-01T09:00:00+09:00')
    expect(formatTimestamp(0, '-05:30')).toBe('1969-12-31T18:30:00-05:30')
    expect(formatTimestamp(0, 'z')).toBe('1970-01-01T00:00:00Z')
  })

  test('秒まであるオフセットは ±HH:MM:SS で出力し、そのまま解釈し直せる', () => {
    const s = formatTimestamp(0, '+091859')
    expect(s).toBe('1970-01-01T09:18:59+09:18:59')
    expect(newParserContext({ now: NOW, offset: 'Z' }).parseTimestamp(s)).toBe(0)
  })

  test('小数秒は最短の形 (小数秒が 0 なら小数部を付けない)', () => {
    expect(formatTimestamp(1_767_225_659_999.5, 'Z')).toBe('2026-01-01T00:00:59.9995Z')
    expect(formatTimestamp(500, 'Z')).toBe('1970-01-01T00:00:00.5Z')
    expect(formatTimestamp(250, 'Z')).toBe('1970-01-01T00:00:00.25Z')
    expect(formatTimestamp(125, 'Z')).toBe('1970-01-01T00:00:00.125Z')
    expect(formatTimestamp(0.0000001, 'Z')).toBe('1970-01-01T00:00:00.0000000001Z')
    expect(formatTimestamp(-0.5, 'Z')).toBe('1969-12-31T23:59:59.9995Z')
  })

  test('年は 4 桁でゼロ埋めし、10000 以上は桁を増やす', () => {
    expect(formatTimestamp(-62_135_596_800_000, 'Z')).toBe('0001-01-01T00:00:00Z')
    expect(formatTimestamp(-62_135_596_800_000, '-01:00')).toBe('0000-12-31T23:00:00-01:00')
    expect(formatTimestamp(-62_135_596_800_000, '-23:59:59')).toBe('0000-12-31T00:00:01-23:59:59')
    expect(formatTimestamp(253_402_300_800_000, 'Z')).toBe('10000-01-01T00:00:00Z')
    expect(formatTimestamp(8.64e15, 'Z')).toBe('275760-09-13T00:00:00Z')
  })

  test('範囲の両端は、どのオフセットで出力しても解釈し直せる', () => {
    const p = newParserContext({ now: NOW, offset: 'Z' })
    for (const v of [-62_135_596_800_000, 8.64e15]) {
      for (const off of ['-23:59:59', '+23:59:59', 'Z', '-01:00']) {
        expect(p.parseTimestamp(formatTimestamp(v, off))).toBe(v)
      }
    }
  })

  test('出力した日時を解釈し直すと同じ値になる (無作為の値)', () => {
    const p = newParserContext({ now: NOW, offset: 'Z' })
    let seed = 12345
    const rand = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648
      return seed / 2147483648
    }
    const offsets = ['Z', '+09:00', '-08:00', '+05:45', '+09:18:59', '-23:59:59']
    for (let i = 0; i < 2000; i++) {
      const v = -62_135_596_800_000 + rand() * (8.64e15 + 62_135_596_800_000)
      const vv = i % 3 === 0 ? Math.round(v) : i % 3 === 1 ? Math.round(v) + rand() : v
      const off = offsets[i % offsets.length] ?? 'Z'
      expect(p.parseTimestamp(formatTimestamp(vv, off))).toBe(vv)
    }
  })

  test('offset を省略すると、呼び出した時点のローカルのオフセット', () => {
    const off = formatOffsetSeconds(localOffsetSecondsAt(Date.now()))
    expect(formatTimestamp(0)).toBe(formatTimestamp(0, off))
  })

  test('不正な値と不正な offset は RangeError', () => {
    for (const v of [Number.NaN, Number.POSITIVE_INFINITY, 8.64e15 + 1, -62_135_596_800_001]) {
      expect(() => formatTimestamp(v, 'Z')).toThrow(RangeError)
    }
    for (const off of ['+9', '+24:00', '+09:60', 'UTC', '09:00', '']) {
      expect(() => formatTimestamp(0, off)).toThrow(RangeError)
    }
  })
})

describe('期間の表示', () => {
  const f = (d: number, o?: FormatDurationOptions) => formatDuration(d, o)

  test('例 (既定の設定)', () => {
    expect(f(D + 2 * H + 30 * M)).toBe('1d2h')
    expect(f(2 * H + 5 * S)).toBe('2h0m')
    expect(f(53 * S)).toBe('0m53s')
    expect(f(500)).toBe('0m0s')
    expect(f(0)).toBe('0m0s')
  })

  test('各オプションに undefined を渡すと既定値 (exactOptionalPropertyTypes でも渡せる)', () => {
    const opts: FormatDurationOptions = {
      maxUnits: undefined,
      maxUnit: undefined,
      minUnit: undefined,
      digits: undefined,
      padUnits: undefined,
      padFirstUnit: undefined,
      padDigits: undefined,
      roundingMode: undefined,
    }
    expect(f(S, opts)).toBe('0m1s')
    expect(f(D + 2 * H + 30 * M, opts)).toBe('1d2h')
  })

  test('例 (単位の範囲と小数)', () => {
    expect(f(12_345_678, { maxUnits: 1, maxUnit: 'ms', minUnit: 'ms' })).toBe('12345678ms')
    expect(f(365.2422 * D, { maxUnits: 1, maxUnit: 'd', minUnit: 'd', digits: 4 })).toBe('365.2422d')
  })

  test('例 (丸め)', () => {
    expect(f(59 * M + 59.9 * S, { roundingMode: 'expand' })).toBe('1h0m')
  })

  test('例 (小数も持てる実装は、値を最短の 10 進数にしてから丸める)', () => {
    // 仕様「期間の表示」の出力の手順 1 の例: 1.005 を minUnit ms、digits 2、halfExpand で出力すると 1.01ms
    // (例は maxUnits を書いていない。既定の maxUnits 2 では s を補って 0s1.01ms になる)
    expect(f(1.005, { minUnit: 'ms', maxUnit: 'ms', digits: 2, roundingMode: 'halfExpand' })).toBe('1.01ms')
    expect(f(1.005, { minUnit: 'ms', maxUnits: 1, digits: 2, roundingMode: 'halfExpand' })).toBe('1.01ms')
    expect(f(1.005, { minUnit: 'ms', digits: 2, roundingMode: 'halfExpand' })).toBe('0s1.01ms')
  })

  test('例 (桁埋め)', () => {
    expect(f(5 * D + 3 * H, { padFirstUnit: '0' })).toBe('05d3h')
    expect(f(100 * D + 3 * H, { padFirstUnit: '0' })).toBe('100d3h')
    const o: FormatDurationOptions = { maxUnits: 2, padUnits: true, padFirstUnit: ' ' }
    expect([13 * H + 5 * M, H + 5 * M, 43 * M + 12 * S, 3 * M + 12 * S, 53 * S, 2 * S].map((d) => f(d, o))).toEqual([
      '13h05m',
      ' 1h05m',
      '43m12s',
      ' 3m12s',
      ' 0m53s',
      ' 0m02s',
    ])
  })

  test('負の値は先頭に - (埋めた部分の外側)', () => {
    expect(f(-(3 * M + 12 * S), { padFirstUnit: '0' })).toBe('-03m12s')
    expect(f(-(3 * M + 12 * S), { padFirstUnit: ' ' })).toBe('- 3m12s')
    expect(f(-(2 * H))).toBe('-2h0m')
  })

  test('丸めた値が 0 なら符号を付けない', () => {
    expect(f(-500)).toBe('0m0s')
  })

  test('丸めは符号付きの値に対して行う', () => {
    expect(f(-500, { roundingMode: 'floor' })).toBe('-0m1s')
    expect(f(-500, { roundingMode: 'ceil' })).toBe('0m0s')
    expect(f(500, { roundingMode: 'ceil' })).toBe('0m1s')
    expect(f(-500, { roundingMode: 'expand' })).toBe('-0m1s')
    expect(f(-1500, { roundingMode: 'halfExpand' })).toBe('-0m2s')
    expect(f(1500, { roundingMode: 'halfEven' })).toBe('0m2s')
    expect(f(2500, { roundingMode: 'halfEven' })).toBe('0m2s')
    expect(f(2500, { roundingMode: 'halfExpand' })).toBe('0m3s')
    expect(f(2499, { roundingMode: 'halfExpand' })).toBe('0m2s')
    expect(f(-2500, { roundingMode: 'halfEven' })).toBe('-0m2s')
    expect(f(1999, { roundingMode: 'trunc' })).toBe('0m1s')
    expect(f(-1999, { roundingMode: 'trunc' })).toBe('-0m1s')
  })

  test('打ち切り位置が minUnit でなければ digits を付けない', () => {
    expect(f(D + 2 * H + 30 * M, { digits: 3 })).toBe('1d2h')
    expect(f(2 * M + 3.25 * S, { digits: 3 })).toBe('2m3.25s')
    expect(f(2 * M + 3.25 * S, { digits: 3, padDigits: true })).toBe('2m3.250s')
    expect(f(2 * M + 3 * S, { digits: 3 })).toBe('2m3s') // 1.s ではなく 1s
    expect(f(2 * M + 3 * S, { digits: 3, padDigits: true })).toBe('2m3.000s')
  })

  test('maxUnits の範囲内の 0 の単位も出力する', () => {
    expect(f(2 * H + 5 * S, { maxUnits: 3 })).toBe('2h0m5s')
    expect(f(5 * S, { maxUnits: 3 })).toBe('0h0m5s')
  })

  test('maxUnit が h なら 1 日分は 24h', () => {
    expect(f(D + 2 * H, { maxUnit: 'h' })).toBe('26h0m')
  })

  test('w を使う (padUnits では w の後の d は 1 桁)', () => {
    expect(f(9 * D, { maxUnit: 'w' })).toBe('1w2d')
    expect(f(9 * D, { maxUnit: 'w', padUnits: true })).toBe('1w2d')
    expect(f(7 * D, { minUnit: 'w' })).toBe('1w')
  })

  test('片方だけを指定して既定と矛盾する場合は、省いた側を指定した側と同じにする', () => {
    expect(f(1.5, { maxUnit: 'ms' })).toBe('1ms')
    expect(f(1.5, { maxUnit: 'us' })).toBe('1500us')
    expect(f(14 * D, { minUnit: 'w' })).toBe('2w')
  })

  test('minUnit に値が持てない細かさの単位も指定できる', () => {
    expect(f(0.0000015, { minUnit: 'ns', maxUnit: 'ns' })).toBe('1ns')
    expect(f(0.0000015, { minUnit: 'ns', maxUnit: 'ns', digits: 1 })).toBe('1.5ns')
  })

  test('繰り上がりで最大の単位が 1 つ上がる (60m → 1h、24h → 1d)', () => {
    expect(f(23 * H + 59 * M + 59.9 * S, { roundingMode: 'halfExpand', maxUnits: 3 })).toBe('1d0h0m')
    expect(f(6 * D + 23 * H + 59 * M + 59.9 * S, { roundingMode: 'expand', maxUnit: 'w', maxUnits: 1 })).toBe('1w')
  })

  test('digits の上限は設けない (値が持っていない桁は 0)', () => {
    expect(f(1.5 * S, { minUnit: 's', maxUnits: 1, digits: 20, padDigits: true })).toBe('1.50000000000000000000s')
  })

  test('不正なオプションと不正な値は RangeError', () => {
    expect(() => f(0, { maxUnit: 's', minUnit: 'm' })).toThrow(RangeError)
    expect(() => f(0, { maxUnits: 0 })).toThrow(RangeError)
    expect(() => f(0, { maxUnits: 1.5 })).toThrow(RangeError)
    expect(() => f(0, { digits: -1 })).toThrow(RangeError)
    expect(() => f(0, { digits: 0.5 })).toThrow(RangeError)
    for (const v of [Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53, -(2 ** 53)]) expect(() => f(v)).toThrow(RangeError)
  })
})

describe('区間の出力', () => {
  test('since..until。無制限の端点は書かない', () => {
    expect(formatTimeRange({ since: 0, until: D }, 'Z')).toBe('1970-01-01T00:00:00Z..1970-01-02T00:00:00Z')
    expect(formatTimeRange({ since: 0, until: null }, 'Z')).toBe('1970-01-01T00:00:00Z..')
    expect(formatTimeRange({ since: null, until: 0 }, '+09:00')).toBe('..1970-01-01T09:00:00+09:00')
    expect(formatTimeRange({ since: null, until: null }, 'Z')).toBe('..')
    expect(() => formatTimeRange({ since: Number.NaN, until: null }, 'Z')).toThrow(RangeError)
    expect(() => formatTimeRange({ since: null, until: null }, 'x')).toThrow(RangeError)
  })
})

describe('正規化', () => {
  test('期間: d・h・m・s・ms・us・ns の 0 でない単位を大きい順に', () => {
    expect(normalizeDuration('90m')).toBe('1h30m')
    expect(normalizeDuration('3600000ms')).toBe('1h')
    expect(normalizeDuration('1d0h5m')).toBe('1d5m')
    expect(normalizeDuration('1w')).toBe('7d')
    expect(normalizeDuration('0s')).toBe('0s')
    expect(normalizeDuration('1h-1h')).toBe('0s')
    expect(normalizeDuration('0h-1h30m')).toBe('0s-1h30m')
    expect(normalizeDuration('1.2005us')).toBe('1us200.5ns')
    expect(normalizeDuration('0.8ns')).toBe('0.8ns')
    expect(normalizeDuration('1d1h1m1s1ms1us1ns')).toBe('1d1h1m1s1ms1us1ns')
  })

  test('期間: 正規化した文字列を解釈し直すと同じ値', () => {
    for (const s of ['1500us', '0.4ns0.4ns', '0h-1h30m', '1.2005us', '0.1ms0.2ms', '12345678.9ms', '0s-0.0001ns', '9007199254740991ms']) {
      expect(parseDuration(normalizeDuration(s))).toBe(parseDuration(s))
    }
  })

  test('日時: 仕様「日時の出力」の形。相対表記は now で解決し、コンテキストのオフセットで出力する', () => {
    expect(normalizeTimestamp('now/D', { now: NOW, offset: '+09:00' })).toBe('2026-12-01T00:00:00+09:00')
    expect(normalizeTimestamp('2026-01-01T10:00Z', { now: NOW, offset: '-0800' })).toBe('2026-01-01T02:00:00-08:00')
    expectError(normalizeTimestampSafe('x', { now: NOW, offset: 'Z' }), 'syntax')
    expectError(normalizeTimestampSafe('now', { now: NOW, offset: 'x' }), 'invalid_context')
  })

  test('区間: 仕様「区間の出力」の形。定義域があれば共通部分', () => {
    expect(normalizeTimeRange('1h..', { now: NOW, offset: 'Z' })).toBe('2026-11-30T14:20:45.5Z..')
    expect(normalizeTimeRange('1h..', { now: NOW, offset: 'Z', max: 'now' })).toBe('2026-11-30T14:20:45.5Z..2026-11-30T15:20:45.5Z')
    expect(normalizeTimeRange('..', { now: NOW, offset: 'Z' })).toBe('..')
    expectError(normalizeTimeRangeSafe('1h..2h', { now: NOW, offset: 'Z' }), 'range_without_anchor')
    expectError(normalizeDurationSafe('-1h'), 'syntax')
  })

  test('区間: Safe 版は init の誤りも Result で返す', () => {
    expectError(normalizeTimeRangeSafe('..', { now: Number.POSITIVE_INFINITY, offset: 'Z' }), 'invalid_number')
    expectError(normalizeTimeRangeSafe('..', { now: NOW, offset: 'x' }), 'invalid_context')
    expectError(normalizeTimeRangeSafe('..', { now: NOW, offset: 'Z', min: 'x' }), 'invalid_context')
  })

  test('日時を正規化した文字列を解釈し直すと同じ値', () => {
    const init = { now: NOW, offset: '+05:45' }
    for (const s of ['now', '-0.5ms', '2026-01-01T00:00:59.9995Z', '@0.0000000019s', '12/3T25:00', 'now/M+1M-1D']) {
      const n = normalizeTimestamp(s, init)
      expect(normalizeTimestamp(n, init)).toBe(n)
      const p = newParserContext(init)
      expect(p.parseTimestamp(n)).toBe(p.parseTimestamp(s))
    }
  })
})
