// 仕様「出力と正規化」、DESIGN「出力と正規化」「出力」
import { describe, expect, test } from 'bun:test'
import {
  type FormatDurationOptions,
  formatDuration,
  formatTimeRange,
  formatTimestamp,
  normalizeDuration,
  normalizeTimeRange,
  normalizeTimestamp,
  parseDuration,
  parseTimestamp,
  resolveTimeRange,
  resolveTimestamp,
  safe,
  stringifyDuration,
} from '../src/index.ts'
import { formatOffset, localOffset } from '../src/offset.ts'
import { expectError, expectFailed, NOW } from './helpers.ts'

const H = 3_600_000
const M = 60_000
const S = 1000
const D = 86_400_000
// 日時の範囲の両端 (DESIGN「値の範囲」)
const MIN = -62_135_596_800_000
const MAX = 8.64e15 - D
const UTC = { now: NOW, offset: 'Z' }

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
    expect(parseTimestamp(s, UTC)).toBe(0)
  })

  test('小数秒は最短の形 (小数秒が 0 なら小数部を付けない)', () => {
    expect(formatTimestamp(1_767_225_659_999.5, 'Z')).toBe('2026-01-01T00:00:59.9995Z')
    expect(formatTimestamp(500, 'Z')).toBe('1970-01-01T00:00:00.5Z')
    expect(formatTimestamp(250, 'Z')).toBe('1970-01-01T00:00:00.25Z')
    expect(formatTimestamp(125, 'Z')).toBe('1970-01-01T00:00:00.125Z')
    // 絶対値が 10^-6 未満の値は String で指数表記 (1e-7) になるので、小数の形に展開する
    expect(formatTimestamp(0.0000001, 'Z')).toBe('1970-01-01T00:00:00.0000000001Z')
    expect(formatTimestamp(-0.5, 'Z')).toBe('1969-12-31T23:59:59.9995Z')
  })

  test('オフセットの ms は整数部にだけ足す (先に足すと 100.2 の小数部が 0.20000000018626451 に変わる)', () => {
    expect(formatTimestamp(100.2, '-01:00')).toBe('1969-12-31T23:00:00.1002-01:00')
    expect(formatTimestamp(1_767_225_600_000.25, '+09:18:59')).toBe('2026-01-01T09:18:59.00025+09:18:59')
  })

  test('年は 4 桁でゼロ埋めし、10000 以上は桁を増やす', () => {
    expect(formatTimestamp(MIN, 'Z')).toBe('0001-01-01T00:00:00Z')
    expect(formatTimestamp(MIN, '-01:00')).toBe('0000-12-31T23:00:00-01:00')
    expect(formatTimestamp(253_402_300_800_000, 'Z')).toBe('10000-01-01T00:00:00Z')
    expect(formatTimestamp(MAX, 'Z')).toBe('275760-09-12T00:00:00Z')
  })

  // 下限 0001 年は最小オフセット (-23:59:59) で出力しても年が 0 以上に収まり、上限は最大オフセット (+23:59:59) を
  // 足しても Date の範囲に収まる (DESIGN「値の範囲」)。どちらも出力した文字列をそのまま解釈し直せる
  test('範囲の両端に ±23:59:59 を付けた出力と解釈', () => {
    expect(formatTimestamp(MIN, '-23:59:59')).toBe('0000-12-31T00:00:01-23:59:59')
    expect(formatTimestamp(MAX, '+23:59:59')).toBe('275760-09-12T23:59:59+23:59:59')
    expect(parseTimestamp('0000-12-31T00:00:01-23:59:59', UTC)).toBe(MIN)
    expect(parseTimestamp('275760-09-12T23:59:59+23:59:59', UTC)).toBe(MAX)
    for (const v of [MIN, MAX]) {
      for (const off of ['-23:59:59', '+23:59:59', 'Z', '-01:00']) {
        expect(parseTimestamp(formatTimestamp(v, off), UTC)).toBe(v)
      }
    }
  })

  test('出力した日時を解釈し直すと同じ値になる (無作為の値)', () => {
    let seed = 12345
    const rand = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648
      return seed / 2147483648
    }
    const offsets = ['Z', '+09:00', '-08:00', '+05:45', '+09:18:59', '-23:59:59']
    for (let i = 0; i < 2000; i++) {
      const v = MIN + rand() * (MAX - MIN)
      const vv = i % 3 === 0 ? Math.round(v) : i % 3 === 1 ? Math.round(v) + rand() : v
      if (vv > MAX) continue
      const off = offsets[i % offsets.length] ?? 'Z'
      expect(parseTimestamp(formatTimestamp(vv, off), UTC)).toBe(vv)
    }
  })

  test('offset を省略すると、呼び出した時点のローカルのオフセット', () => {
    expect(formatTimestamp(0)).toBe(formatTimestamp(0, formatOffset(localOffset())))
  })

  // 値と解決時のオフセットの組 (resolveTimestamp や apply の戻り値) をそのまま渡せる
  test('組を渡して offset を省略すると組のオフセットで出力し、offset を渡せばそれで出力する', () => {
    const a = resolveTimestamp('2026-01-31T23:30+01:00', { offset: '+09:00' })
    expect(formatTimestamp(a)).toBe('2026-01-31T23:30:00+01:00')
    expect(formatTimestamp(a, 'Z')).toBe('2026-01-31T22:30:00Z')
    expect(formatTimestamp({ timestamp: 0, offset: '+0530' })).toBe('1970-01-01T05:30:00+05:30')
    for (const bad of [{ timestamp: Number.NaN, offset: 'Z' }, { timestamp: MAX + 1, offset: 'Z' }, { timestamp: 0, offset: '+9' }, { timestamp: 0, offset: '' }]) {
      expect(() => formatTimestamp(bad)).toThrow(RangeError)
    }
    // 組のオフセットが誤っていても、offset を渡せばそれで出力する
    expect(formatTimestamp({ timestamp: 0, offset: 'x' }, 'Z')).toBe('1970-01-01T00:00:00Z')
  })

  test('不正な値と不正な offset は RangeError (呼び出し側プログラムの誤り)', () => {
    for (const v of [Number.NaN, Number.POSITIVE_INFINITY, MAX + 1, MIN - 1]) {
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

  // DESIGN「出力」: 筆算と丸めの判定には、ms の整数部の余りだけでなく 1 ms 未満の小数部の数字列も続けて使う
  test('1 ms 未満の桁も筆算と丸めの判定に使う', () => {
    expect(f(0.5, { maxUnits: 1, minUnit: 's', digits: 4 })).toBe('0.0005s')
    expect(f(1.5, { maxUnits: 1, minUnit: 's', digits: 3, roundingMode: 'halfEven' })).toBe('0.002s')
    expect(f(2.5, { maxUnits: 1, minUnit: 's', digits: 3, roundingMode: 'halfEven' })).toBe('0.002s')
    // ちょうど半分かどうかは、残りの桁が全部 0 かどうかまで見る (500.0000001 ms は半分より大きい)
    expect(f(500.0000001, { maxUnits: 1, minUnit: 's', roundingMode: 'halfEven' })).toBe('1s')
    expect(f(500, { maxUnits: 1, minUnit: 's', roundingMode: 'halfEven' })).toBe('0s')
    expect(f(499.9999999, { maxUnits: 1, minUnit: 's', roundingMode: 'halfExpand' })).toBe('0s')
    expect(f(1 / 3, { maxUnits: 1, minUnit: 's', digits: 7 })).toBe('0.0003333s')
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

  test('最大の単位が小さい単位なら、個数が 2^53 を超えても桁を落とさない', () => {
    expect(f(Number.MAX_SAFE_INTEGER, { maxUnits: 1, maxUnit: 'ns' })).toBe('9007199254740991000000ns')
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

  test('解決時のオフセットの組の区間 (resolveTimeRange の戻り値) で offset を省略すると、端点ごとにその端点のオフセットで出力する', () => {
    const r = resolveTimeRange('2026-01-01T00:00+01:00..1M-05:00', { now: NOW, offset: '+09:00' })
    expect(formatTimeRange(r)).toBe('2026-01-01T00:00:00+01:00..2026-01-31T18:00:00-05:00')
    expect(formatTimeRange(r, 'Z')).toBe('2025-12-31T23:00:00Z..2026-01-31T23:00:00Z')
    expect(formatTimeRange({ since: null, until: { timestamp: 0, offset: '-08:00' } })).toBe('..1969-12-31T16:00:00-08:00')
    expect(() => formatTimeRange({ since: { timestamp: 0, offset: '+24:00' }, until: null })).toThrow(RangeError)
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

  test('stringifyDuration は値を再解釈できる形にする (不正な値は RangeError)', () => {
    expect(stringifyDuration(5_400_000)).toBe('1h30m')
    expect(stringifyDuration(-5_400_000)).toBe('0s-1h30m')
    expect(stringifyDuration(0)).toBe('0s')
    expect(stringifyDuration(-0)).toBe('0s')
    expect(stringifyDuration(5e-7)).toBe('0.5ns') // 指数表記 (5e-7) も展開する
    expect(stringifyDuration(Number.MAX_SAFE_INTEGER)).toBe('104249991d8h59m991ms')
    for (const v of [Number.NaN, Number.NEGATIVE_INFINITY, 2 ** 53]) expect(() => stringifyDuration(v)).toThrow(RangeError)
  })

  // DESIGN「数値の読み取り」: ns でも整数にならない項が 1 つだけの場合は、ns の整数の合計とその項の ns 未満の
  // 数字列から 10 進の文字列を組んで Number で 1 回だけ変換する。stringifyDuration の出力はこの形 (1us200.5ns など) なので、
  // 有効数字が 17 桁の任意の double でも解釈し直すと元の値に戻る (2 回丸めると、無作為の値の約 13% が戻らなかった)
  test('stringifyDuration の出力を parseDuration に通すと元の値に戻る (無作為の double)', () => {
    let seed = 7
    const rand = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648
      return seed / 2147483648
    }
    const failed: string[] = []
    for (let i = 0; i < 50000; i++) {
      // 1e-25 ms から 2^53 ms 近くまでの絶対値と、両方の符号
      const v = (rand() < 0.5 ? -1 : 1) * 10 ** (rand() * 41 - 25)
      if (Math.abs(v) > Number.MAX_SAFE_INTEGER) continue
      const s = stringifyDuration(v)
      if (parseDuration(s) !== v) failed.push(`${v} → ${s}`)
    }
    expect(failed).toEqual([])
    for (const v of [Number.MAX_SAFE_INTEGER, -Number.MAX_SAFE_INTEGER, 1e-200, -1e-200, 0.1, 1 / 3, -2 / 3, 1e-7]) {
      expect(parseDuration(stringifyDuration(v))).toBe(v)
    }
    // 絶対値が極端に小さい値は出力が入力の上限 (256 文字) を超え、解釈し直せない (仕様「日時の出力」が認める制限)
    expect([...stringifyDuration(5e-324)].length).toBeGreaterThan(256)
  })

  test('期間: 正規化した文字列を解釈し直すと同じ値', () => {
    for (const s of ['1500us', '0.4ns0.4ns', '0h-1h30m', '1.2005us', '0.1ms0.2ms', '12345678.9ms', '0s-0.0001ns', '9007199254740991ms']) {
      expect(parseDuration(normalizeDuration(s))).toBe(parseDuration(s))
    }
  })

  test('日時: 仕様「日時の出力」の形。相対表記は now で解決し、コンテキストのオフセットで出力する', () => {
    expect(normalizeTimestamp('now/D', { now: NOW, offset: '+09:00' })).toBe('2026-12-01T00:00:00+09:00')
    expect(normalizeTimestamp('2026-01-01T10:00Z', { now: NOW, offset: '-0800' })).toBe('2026-01-01T02:00:00-08:00')
    expectError(() => normalizeTimestamp('x', UTC), 'syntax')
    expectError(() => normalizeTimestamp('now', { now: NOW, offset: 'x' }), 'invalid_context')
  })

  test('区間: 仕様「区間の出力」の形。定義域があれば共通部分', () => {
    expect(normalizeTimeRange('1h..', UTC)).toBe('2026-11-30T14:20:45.5Z..')
    expect(normalizeTimeRange('1h..', { ...UTC, max: 'now' })).toBe('2026-11-30T14:20:45.5Z..2026-11-30T15:20:45.5Z')
    expect(normalizeTimeRange('..', UTC)).toBe('..')
    expectError(() => normalizeTimeRange('1h..2h', UTC), 'range_without_anchor')
    expectError(() => normalizeDuration('-1h'), 'syntax')
  })

  test('区間: コンテキストの誤りは invalid_context', () => {
    const normalize = safe(normalizeTimeRange)
    expectFailed(normalize('..', { now: Number.POSITIVE_INFINITY, offset: 'Z' }), 'invalid_context')
    expectFailed(normalize('..', { now: NOW, offset: 'x' }), 'invalid_context')
    expectFailed(normalize('..', { now: NOW, offset: 'Z', min: 'x' }), 'invalid_context')
  })

  test('日時を正規化した文字列を解釈し直すと同じ値', () => {
    const c = { now: NOW, offset: '+05:45' }
    for (const s of ['now', '-0.5ms', '2026-01-01T00:00:59.9995Z', '@0.0000000019s', '12/3T25:00', 'now/M+1M-1D']) {
      const n = normalizeTimestamp(s, c)
      expect(normalizeTimestamp(n, c)).toBe(n)
      expect(parseTimestamp(n, c)).toBe(parseTimestamp(s, c))
    }
  })
})
