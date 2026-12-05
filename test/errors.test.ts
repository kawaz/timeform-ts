// §4.6 エラーの分類と報告の順、§6 の TimeformError (input / index / message)
import { describe, expect, test } from 'bun:test'
import {
  newParserContext,
  newParserContextSafe,
  parseDurationSafe,
  parseTimestampSafe,
  TimeformError,
} from '../src/ms/index.ts'
import { TimeformError as RootTimeformError } from '../src/index.ts'
import { ctx, expectError, NOW } from './helpers.ts'

const p = ctx()

describe('§4.6 各分類', () => {
  test('syntax: 文法に合わない・256 文字を超える・結果を変えないオフセット・案内のための綴り', () => {
    expectError(p.parseTimestampSafe('now+'), 'syntax')
    expectError(p.parseTimestampSafe(`now${'+1h'.repeat(86)}`), 'syntax')
    expectError(p.parseTimestampSafe('now+9h+09:00'), 'syntax')
    expectError(parseDurationSafe('1msec'), 'syntax')
    expectError(p.parseTimestampSafe('now/W'), 'syntax')
  })

  test('invalid_datetime: 月の 0 / 13、日の 0、オフセットの時・分・秒', () => {
    expectError(p.parseTimestampSafe('2026-0-1'), 'invalid_datetime')
    expectError(p.parseTimestampSafe('2026-13-1'), 'invalid_datetime')
    expectError(p.parseTimestampSafe('2026-1-0'), 'invalid_datetime')
    expectError(p.parseTimestampSafe('2026-01-01T00:00+24:00'), 'invalid_datetime')
    expectError(p.parseTimestampSafe('2026-01-01T00:00+2360'), 'invalid_datetime')
    expectError(p.parseTimestampSafe('2026-01-01T00:00+235960'), 'invalid_datetime')
  })

  test('out_of_range: 値が実装の範囲を超える', () => {
    expectError(p.parseTimestampSafe('0000-01-01'), 'out_of_range')
    expectError(parseDurationSafe('99999999999999999999h'), 'out_of_range')
  })

  test('missing_sign / range_without_anchor / clock_mismatch', () => {
    expectError(p.parseTimeRangeSafe('1M/M..'), 'missing_sign')
    expectError(p.parseTimeRangeSafe('1M..2h'), 'range_without_anchor')
    expectError(p.parseTimeRangeSafe('2026-01-01T10:00Z..18:00+01:00'), 'clock_mismatch')
  })

  test('invalid_context: コンテキストの誤り (式の構文の誤りも含む)', () => {
    expectError(newParserContextSafe({ offset: '+9' }), 'invalid_context')
    expectError(newParserContextSafe({ offset: '+24:00' }), 'invalid_context')
    expectError(newParserContextSafe({ min: 'now+' }), 'invalid_context')
    expectError(newParserContextSafe({ min: '1h-1m' }), 'invalid_context') // missing_sign も invalid_context
    expectError(newParserContextSafe({ min: '1h', max: '2h' }), 'invalid_context') // range_without_anchor も
    expectError(newParserContextSafe({ min: '2026-13-01' }), 'invalid_context') // invalid_datetime も
    expectError(newParserContextSafe({ now: NOW, offset: 'Z', min: '2026-01-01T10:00+01:00', max: '18:00' }), 'invalid_context')
  })

  test('invalid_number: 引数の number が NaN・Infinity・範囲外', () => {
    for (const now of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 8.64e15 + 1, -62_135_596_800_001]) {
      const r = newParserContextSafe({ now, offset: 'Z' })
      expectError(r, 'invalid_number', 0)
      expect(r.error?.input).toBe(now)
    }
    expectError(p.withNowSafe(Number.NaN), 'invalid_number')
  })
})

describe('§4.6 報告の順', () => {
  test('構文の誤りを先に報告する (右の端点の構文の誤りは、左の端点の missing_sign より先)', () => {
    expectError(p.parseTimeRangeSafe('2h-15m..now+'), 'syntax')
    expectError(p.parseTimeRangeSafe('2026-13-01..now+'), 'syntax')
    expectError(p.parseTimeRangeSafe('1h..2h+'), 'syntax')
  })

  test('1. missing_sign と range_without_anchor は、値の誤りより先', () => {
    expectError(p.parseTimeRangeSafe('2026-13-01..2h-15m'), 'missing_sign', 12)
    expectError(p.parseTimeRangeSafe('1M+25:00..2h'), 'range_without_anchor', 8)
  })

  test('2. 値の誤りは左の端点、右の端点の順', () => {
    expectError(p.parseTimeRangeSafe('2026-13-01..2026-00-01'), 'invalid_datetime', 5)
    expectError(p.parseTimeRangeSafe('300000-01-01..2026-13-01'), 'out_of_range', 0)
    expectError(p.parseTimeRangeSafe('2026-01-01..300000-01-01'), 'out_of_range', 12)
  })

  test('2. 1 つの端点の中では左から順', () => {
    expectError(p.parseTimeRangeSafe('2026-13-00..'), 'invalid_datetime', 5)
    expectError(p.parseTimeRangeSafe('2026-01-00+24:00..'), 'invalid_datetime', 8)
    expectError(p.parseTimeRangeSafe('now+300000Y+24:00..'), 'invalid_datetime', 11) // オフセットは演算の前に読む
    expectError(p.parseTimeRangeSafe('now+300000Y-1D+24:00..'), 'out_of_range', 3)
  })

  test('2. 右の端点の値を使う左の端点も、左の端点で値を使わずに分かる誤りを先に報告する', () => {
    expectError(p.parseTimeRangeSafe('1M+25:00..2026-13-01'), 'invalid_datetime', 2)
    expectError(p.parseTimeRangeSafe('18:00+25:00..2026-13-01'), 'invalid_datetime', 5)
    expectError(p.parseTimeRangeSafe('18:00..2026-13-01'), 'invalid_datetime', 12)
  })

  test('3. clock_mismatch は値の誤りより後', () => {
    expectError(p.parseTimeRangeSafe('2026-01-01T23:00+09:00..27:00+24:00'), 'invalid_datetime')
    expectError(p.parseTimeRangeSafe('2026-01-01T23:00+09:00..27:00+300000Y'), 'out_of_range')
  })
})

describe('§6 TimeformError の input と index', () => {
  test('input は失敗した文字列そのもの、index は UTF-16 の code unit で 0 始まり', () => {
    const r = p.parseTimestampSafe('now/D[\u{1F600}]+1X')
    expectError(r, 'syntax', 11)
    expect(r.error?.input).toBe('now/D[\u{1F600}]+1X')
  })

  test('parseTimeRange: range_without_anchor は .. の位置、missing_sign と clock_mismatch は該当する端点の先頭', () => {
    const s = '1h..2h'
    const r = p.parseTimeRangeSafe(s)
    expectError(r, 'range_without_anchor', 2)
    expect(r.error?.input).toBe(s)
    expectError(p.parseTimeRangeSafe('now..1h-1m'), 'missing_sign', 5)
    expectError(ctx({ offset: '+09:00' }).parseTimeRangeSafe('2026-01-01T10:00Z..18:00'), 'clock_mismatch', 19) // 右の端点が時刻だけの表記
  })

  test('parseTimeRangeFromEnds: 該当する端点の文字列で index は 0。Duration どうしは右の端点', () => {
    const r1 = p.parseTimeRangeFromEndsSafe('1h', '2h')
    expectError(r1, 'range_without_anchor', 0)
    expect(r1.error?.input).toBe('2h')
    const r2 = p.parseTimeRangeFromEndsSafe('now', '1h-1m')
    expectError(r2, 'missing_sign', 0)
    expect(r2.error?.input).toBe('1h-1m')
    const r3 = p.parseTimeRangeFromEndsSafe('18:00', '2026-01-01T10:00+01:00')
    expectError(r3, 'clock_mismatch', 0)
    expect(r3.error?.input).toBe('18:00')
    const r4 = p.parseTimeRangeFromEndsSafe('now', 'now+x')
    expectError(r4, 'syntax', 4)
    expect(r4.error?.input).toBe('now+x')
  })

  test('TimeformError は 1 つのクラスで、パッケージ直下からも同じクラス', () => {
    const r = parseTimestampSafe('x', { now: NOW, offset: 'Z' })
    expect(r.error).toBeInstanceOf(TimeformError)
    expect(r.error).toBeInstanceOf(RootTimeformError)
    expect(r.error).toBeInstanceOf(Error)
    expect(() => newParserContext({ offset: 'x' })).toThrow(TimeformError)
  })

  test('Safe の付かない関数は throw し、Safe 版は Result を返す', () => {
    expect(() => p.parseTimestamp('x')).toThrow(TimeformError)
    const r = p.parseDurationSafe('1x')
    expect(r.ok).toBe(false)
    expect(r.value).toBeUndefined()
    const ok = p.parseDurationSafe('1h')
    expect(ok).toEqual({ ok: true, value: 3_600_000, error: undefined })
    expect(p.parseDurationSafe('x').value ?? 42).toBe(42)
  })
})

describe('§6 エラーの message (原因と対処法)', () => {
  test.each([
    ['duration', '500msec', '500ms'],
    ['duration', '1millis', '1ms'],
    ['duration', '-1h', '0h-1h'],
    ['duration', '1M', '-1M'],
    ['duration', '1d/D', '-1d/D'],
    ['timestamp', 'today', 'now/D'],
    ['timestamp', '@-86400s', '@0s-86400s'],
    ['timestamp', 'now/d', '/D'],
    ['timestamp', 'now/y', '/Y'],
    ['timestamp', 'now/W', '/mon'],
    ['timestamp', 'now/w', '/sun'],
    ['timestamp', 'now+09:00', 'now+1M+09:00'],
  ] as const)('%s %s の message に %s', (kind, input, hint) => {
    const r = kind === 'duration' ? p.parseDurationSafe(input) : p.parseTimestampSafe(input)
    expectError(r, 'syntax')
    expect(r.error?.message).toContain(hint)
  })
})
