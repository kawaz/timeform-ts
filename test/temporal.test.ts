// API 2 @kawaz/timeform/temporal (API 1 との差分)
import { describe, expect, test } from 'bun:test'
import * as ms from '../src/ms/index.ts'
import {
  formatContextString,
  formatDuration,
  formatTimeRange,
  formatTimestamp,
  newParserContext,
  newParserContextSafe,
  normalizeDuration,
  normalizeTimeRange,
  normalizeTimestamp,
  type ParserContext,
  type ParserContextInit,
  parseContextString,
  parseDuration,
  parseDurationSafe,
  parseTimestampSafe,
  TimeformError,
  type TimeRange,
} from '../src/temporal/index.ts'
import { expectError } from './helpers.ts'

// 仕様「解決例」の表の多くが使う now (月曜)。helpers.ts の NOW と同じ時点
const NOW = Temporal.Instant.from('2026-11-30T15:20:45.5Z')

function ctx(init: ParserContextInit = {}): ParserContext {
  return newParserContext({ now: NOW, offset: '+00:00', ...init })
}

const p = ctx()

// Instant の上限 (275760-09-13T00:00:00Z)
const MAX_INSTANT = Temporal.Instant.fromEpochNanoseconds(8_640_000_000_000_000_000_000n)

// 日時を UTC の RFC 3339 の形にする (期待値の比較用)
function z(v: Temporal.Instant | null): string {
  return v === null ? '…' : formatTimestamp(v, 'Z')
}

function range(r: TimeRange): string {
  return `${r.since === null ? '(' : '['}${z(r.since)}, ${z(r.until)})`
}

// Duration の各欄 (years から nanoseconds まで)
function fields(d: Temporal.Duration): number[] {
  return [d.years, d.months, d.weeks, d.days, d.hours, d.minutes, d.seconds, d.milliseconds, d.microseconds, d.nanoseconds]
}

describe('API 2 値の範囲', () => {
  test('日時は 0001-01-01T00:00:00Z から 275760-09-13T00:00:00Z まで。外れたら out_of_range', () => {
    expect(z(p.parseTimestamp('0001-01-01T00:00:00Z'))).toBe('0001-01-01T00:00:00Z')
    expectError(p.parseTimestampSafe('0001-01-01T00:00:00Z-1ns'), 'out_of_range', 20)
    expectError(p.parseTimestampSafe('0000-12-31T23:59:59.999999999Z'), 'out_of_range', 0)
    expect(z(p.parseTimestamp('275760-09-13T00:00:00Z'))).toBe('275760-09-13T00:00:00Z')
    expectError(p.parseTimestampSafe('275760-09-13T00:00:00Z+1ns'), 'out_of_range', 22)
    // 表す時点が範囲内なら、年 0 の表記でもよい (仕様「日時の各欄の値の扱い」)
    expect(z(p.parseTimestamp('0000-12-31T23:00:00-01:00'))).toBe('0001-01-01T00:00:00Z')
  })

  test('期間は Temporal.Duration で表せる範囲 (秒の絶対値が 2^53 未満。ns の端数を含む)', () => {
    expect(parseDuration('9007199254740991.999999999s').toString()).toBe('PT2501999792983H36M31.999999999S')
    expect(parseDuration('0s-9007199254740991.999999999s').toString()).toBe('-PT2501999792983H36M31.999999999S')
    expectError(parseDurationSafe('9007199254740992s'), 'out_of_range', 0)
    expectError(parseDurationSafe('0s-9007199254740992s'), 'out_of_range', 0)
    // 丸めた結果が 2^53 秒になるものも範囲外 (ns への丸めは 仕様「期間の評価」の halfExpand)
    expectError(parseDurationSafe('9007199254740991.9999999995s'), 'out_of_range', 0)
    // /ms 版の範囲 (2^53 − 1 ms) を超える期間も表せる
    expect(ms.parseDurationSafe('9007199254740992ms').ok).toBe(false)
    expect(parseDuration('9007199254740992ms').toString()).toBe('PT2501999792H59M0.992S')
  })

  test('全実装に求める範囲 (絶対値が 315,576,000,000 秒まで) を含む', () => {
    expect(parseDuration('315576000000s').hours).toBe(87_660_000)
    expect(parseDuration('0s-315576000000s').hours).toBe(-87_660_000)
  })

  test('日時の演算の途中の期間も同じ範囲で調べる', () => {
    expectError(p.parseTimestampSafe('now+9007199254740992s'), 'out_of_range', 3)
  })
})

describe('API 2 日時の小数秒は 9 桁 (ns) まで。それより下は切り捨てる (仕様「日時の各欄の値の扱い」)', () => {
  test.each([
    ['2026-01-01T00:00:59.9999999999Z', '2026-01-01T00:00:59.999999999Z'],
    ['2026-01-01T00:00:00.0000000019Z', '2026-01-01T00:00:00.000000001Z'],
    ['20260101000059.9999999999Z', '2026-01-01T00:00:59.999999999Z'],
    ['1969-12-31T23:59:59.9999999999Z', '1969-12-31T23:59:59.999999999Z'],
    ['10:00:00.1234567891', '2026-11-30T10:00:00.123456789Z'],
    ['nowT10:00:00.1234567899', '2026-11-30T10:00:00.123456789Z'],
    ['@0.0000000019s', '1970-01-01T00:00:00.000000001Z'],
    ['@1.9999999999ns', '1970-01-01T00:00:00.000000001Z'],
  ])('%s → %s', (input, expected) => {
    expect(z(p.parseTimestamp(input))).toBe(expected)
  })

  test('ns までの小数秒はそのまま持つ', () => {
    expect(p.parseTimestamp('2026-01-01T00:00:00.123456789Z').epochNanoseconds % 1_000_000_000n).toBe(123_456_789n)
    expect(p.parseTimestamp('now').equals(NOW)).toBe(true)
  })

  test('期間は ns の整数倍に四捨五入する (0.5 は 0 から遠い方へ。仕様「期間の評価」)', () => {
    expect(parseDuration('0.4ns').nanoseconds).toBe(0)
    expect(parseDuration('0.5ns').nanoseconds).toBe(1)
    expect(parseDuration('1.5ns').nanoseconds).toBe(2)
    expect(parseDuration('0s-0.5ns').nanoseconds).toBe(-1)
    expect(z(p.parseTimestamp('now+0.5ns'))).toBe('2026-11-30T15:20:45.500000001Z')
    expect(z(p.parseTimestamp('now-0.5ns'))).toBe('2026-11-30T15:20:45.499999999Z')
  })

  test('続く期間の項はまとめて合計してから 1 回だけ変換する (仕様「加減算」)', () => {
    expect(z(p.parseTimestamp('now+0.4ns+0.4ns'))).toBe('2026-11-30T15:20:45.500000001Z')
    expect(z(p.parseTimestamp('now+1M+0.4ns+0.4ns'))).toBe('2026-12-30T15:20:45.500000001Z')
    // 暦の単位を挟むと別々に変換する
    expect(z(p.parseTimestamp('now+0.4ns+0D+0.4ns'))).toBe('2026-11-30T15:20:45.5Z')
  })
})

describe('API 2 返す Temporal.Duration は hours から nanoseconds に大きい方から分解する', () => {
  test.each([
    ['1h30m', 'PT1H30M', [0, 0, 0, 0, 1, 30, 0, 0, 0, 0]],
    ['1d2h', 'PT26H', [0, 0, 0, 0, 26, 0, 0, 0, 0, 0]],
    ['1w', 'PT168H', [0, 0, 0, 0, 168, 0, 0, 0, 0, 0]],
    ['90m', 'PT1H30M', [0, 0, 0, 0, 1, 30, 0, 0, 0, 0]],
    ['3600000ms', 'PT1H', [0, 0, 0, 0, 1, 0, 0, 0, 0, 0]],
    ['1.5s', 'PT1.5S', [0, 0, 0, 0, 0, 0, 1, 500, 0, 0]],
    ['1us200ns', 'PT0.0000012S', [0, 0, 0, 0, 0, 0, 0, 0, 1, 200]],
    ['1d1h1m1s1ms1us1ns', 'PT25H1M1.001001001S', [0, 0, 0, 0, 25, 1, 1, 1, 1, 1]],
    ['0h-1h30m', '-PT1H30M', [0, 0, 0, 0, -1, -30, 0, 0, 0, 0]],
    ['0s', 'PT0S', [0, 0, 0, 0, 0, 0, 0, 0, 0, 0]],
  ] as const)('%s → %s', (input, iso, expected) => {
    const d = parseDuration(input)
    expect(d.toString()).toBe(iso)
    expect(fields(d)).toEqual([...expected])
  })

  test('ParserContext の parseDuration も同じ', () => {
    expect(p.parseDuration('1d2h').toString()).toBe('PT26H')
    expect(p.parseDurationSafe('1M').ok).toBe(false)
  })
})

describe('API 2 format 系の関数に渡す値', () => {
  test('Temporal.Duration の years・months が 0 でなければ RangeError', () => {
    expect(() => formatDuration(Temporal.Duration.from({ years: 1 }))).toThrow(RangeError)
    expect(() => formatDuration(Temporal.Duration.from({ months: 1 }))).toThrow(RangeError)
    expect(() => formatDuration(Temporal.Duration.from({ months: -1, hours: -1 }))).toThrow(RangeError)
    expect(() => formatDuration(Temporal.Duration.from({ years: 0, months: 0, hours: 1 }))).not.toThrow()
  })

  test('weeks は 7 × 24 時間、days は 24 時間として扱う', () => {
    expect(formatDuration(Temporal.Duration.from({ weeks: 1 }), { maxUnit: 'h', maxUnits: 1 })).toBe('168h')
    expect(formatDuration(Temporal.Duration.from({ days: 1 }), { maxUnit: 'h', maxUnits: 1 })).toBe('24h')
    expect(formatDuration(Temporal.Duration.from({ weeks: 1, days: 1, hours: 2 }), { maxUnit: 'w', maxUnits: 3 })).toBe('1w1d2h')
    expect(formatDuration(Temporal.Duration.from({ days: 2, hours: 3 }))).toBe('2d3h')
    expect(formatDuration(Temporal.Duration.from({ weeks: -1, days: -1 }), { maxUnit: 'd' })).toBe('-8d0h')
  })

  test('weeks と days を時間に直した合計が期間の範囲を超えたら RangeError', () => {
    // Temporal.Duration としては作れる (weeks は Temporal の秒の上限の計算に入らない) が、合計は 2^53 秒を超える
    const d = Temporal.Duration.from({ weeks: 2 ** 32 - 1, days: 104_249_991_374 })
    expect(() => formatDuration(d)).toThrow(RangeError)
    expect(() => formatDuration(Temporal.Duration.from({ days: 104_249_991_374 }))).not.toThrow()
  })

  test('ns までの値を出力する', () => {
    expect(formatDuration(parseDuration('1s1ns'), { minUnit: 'ns', maxUnits: 4 })).toBe('1s0ms0us1ns')
    expect(formatDuration(Temporal.Duration.from({ seconds: 1, nanoseconds: 500 }), { digits: 9 })).toBe('0m1.0000005s')
  })

  test('日時の範囲を外れる Temporal.Instant は RangeError', () => {
    const before = Temporal.Instant.from('0000-12-31T23:59:59.999999999Z')
    const after = MAX_INSTANT
    expect(() => formatTimestamp(before, 'Z')).toThrow(RangeError)
    expect(() => formatTimeRange({ since: before, until: null }, 'Z')).toThrow(RangeError)
    expect(() => formatTimeRange({ since: null, until: before }, 'Z')).toThrow(RangeError)
    expect(formatTimestamp(after, 'Z')).toBe('275760-09-13T00:00:00Z')
    expect(formatTimestamp(Temporal.Instant.from('0001-01-01T00:00:00Z'), '-01:00')).toBe('0000-12-31T23:00:00-01:00')
  })

  test('小数秒は ns までの桁から末尾の 0 を削った形 (仕様「日時の出力」)', () => {
    expect(formatTimestamp(Temporal.Instant.from('2026-01-01T00:00:00.123456789Z'), 'Z')).toBe('2026-01-01T00:00:00.123456789Z')
    expect(formatTimestamp(Temporal.Instant.from('2026-01-01T00:00:00.1Z'), '+09:00')).toBe('2026-01-01T09:00:00.1+09:00')
    expect(formatTimestamp(Temporal.Instant.from('1969-12-31T23:59:59.999999999Z'), 'Z')).toBe('1969-12-31T23:59:59.999999999Z')
  })

  test('不正なオプション・オフセットは RangeError (API 1.2 と同じ)', () => {
    expect(() => formatDuration(Temporal.Duration.from({ hours: 1 }), { maxUnits: 0 })).toThrow(RangeError)
    expect(() => formatTimestamp(NOW, '+9')).toThrow(RangeError)
  })
})

describe('API 2 normalize 系の関数', () => {
  test('正規化した文字列は ns の精度を落とさない', () => {
    expect(normalizeDuration('1.000000001s')).toBe('1s1ns')
    expect(normalizeDuration('0s-1h30m1ns')).toBe('0s-1h30m1ns')
    expect(normalizeDuration('1w')).toBe('7d')
    // ns より細かい値は ns に丸めた値を正規化する
    expect(normalizeDuration('0.8ns')).toBe('1ns')
    expect(normalizeTimestamp('2026-01-01T00:00:00.1234567891Z', { now: NOW, offset: '+09:00' })).toBe('2026-01-01T09:00:00.123456789+09:00')
    expect(normalizeTimeRange('2026-01-01..1ns', { now: NOW, offset: 'Z' })).toBe('2026-01-01T00:00:00Z..2026-01-01T00:00:00.000000001Z')
  })
})

describe('API 2 withNow', () => {
  test('範囲外の Temporal.Instant は out_of_range (input は toString()、index は 0)', () => {
    const before = Temporal.Instant.from('0000-12-31T23:59:59.999999999Z')
    const r = p.withNowSafe(before)
    expectError(r, 'out_of_range', 0)
    expect(r.error?.input).toBe('0000-12-31T23:59:59.999999999Z')
    expect(r.error).toBeInstanceOf(TimeformError)
    expect(() => p.withNow(before)).toThrow(TimeformError)
    expect(p.withNow(MAX_INSTANT).now.equals(MAX_INSTANT)).toBe(true)
  })

  test('now だけを差し替え、定義域を新しい now で解決し直す', () => {
    const q = ctx({ min: '-1D/D', max: 'now' })
    const r = q.withNow(Temporal.Instant.from('2026-01-01T12:00:00Z'))
    expect(r.offset).toBe('Z')
    expect(range(r.domain)).toBe('[2025-12-31T00:00:00Z, 2026-01-01T12:00:00Z)')
    expect(range(q.domain)).toBe('[2026-11-29T00:00:00Z, 2026-11-30T15:20:45.5Z)')
  })

  test('省略すると現在時刻', () => {
    const before = Temporal.Now.instant()
    const n = p.withNow().now
    expect(Temporal.Instant.compare(n, before)).toBeGreaterThanOrEqual(0)
    expect(Temporal.Instant.compare(n, Temporal.Now.instant())).toBeLessThanOrEqual(0)
  })
})

describe('API 2 コンテキスト', () => {
  test('now・domain・区間の端点は Temporal.Instant', () => {
    const q = ctx({ min: '-1h', max: 'now' })
    expect(q.now).toBeInstanceOf(Temporal.Instant)
    expect(q.domain.since).toBeInstanceOf(Temporal.Instant)
    const r = q.parseTimeRange('..')
    expect(range(r)).toBe('[2026-11-30T14:20:45.5Z, 2026-11-30T15:20:45.5Z)')
    expect(range(q.parseTimeRangeFromEnds('-2h', undefined))).toBe('[2026-11-30T14:20:45.5Z, 2026-11-30T15:20:45.5Z)')
  })

  test('コンテキストの文字列の now は Temporal.Instant として読み書きする', () => {
    const init = parseContextString('now=2026-12-01T07:27:32.123456789+09:00,offset=+09:00,tz=Asia/Tokyo,tz_enabled=false,min=,max=now')
    expect(init.now?.toString()).toBe('2026-11-30T22:27:32.123456789Z')
    const q = newParserContext(init)
    expect(formatContextString(q)).toBe('now=2026-12-01T07:27:32.123456789+09:00,offset=+09:00,tz=,tz_enabled=false,min=,max=now')
    expect(parseContextString('now=now/D', { now: NOW, offset: '+09:00' }).now?.toString()).toBe(
      parseContextString('now=now/D,offset=+09:00').now?.toString(),
    )
  })

  test('TimeformError は版をまたいで同じクラス', () => {
    const r = parseTimestampSafe('now+', { now: NOW })
    expect(r.error).toBeInstanceOf(ms.TimeformError)
    expect(TimeformError).toBe(ms.TimeformError)
  })
})

describe('/ms と同じ入力で同じ時点になる (ns の精度の差を除く)', () => {
  const MS_NOW = Date.parse('2026-11-30T15:20:45.5Z')
  const inits = [
    { offset: 'Z' },
    { offset: '+09:00' },
    { offset: '-05:30' },
    { offset: '+09:18:59', min: '-30d', max: 'now' },
  ] as const

  const timestamps = [
    'now',
    'now-1h30m',
    '-1h+30m',
    '@1700000000s',
    '@0.0019s',
    '@0s-86400s',
    '2026-01-01',
    '2026-01-01 10:00:00',
    '2026-01-01T10:00:00+09:00',
    '2026-01-01T00:00:59.9995Z',
    '20260101093345.222+0900',
    '2026-01-111',
    '2/5/2026',
    '12/3',
    '12/3-1D',
    '13:00',
    '26:00',
    '13:00+1D',
    'now/D',
    'now/DZ',
    'now/M',
    'now/Y',
    'now/h',
    'now/m',
    'now/s',
    'now/mon',
    'now/sun',
    '/fri+09:00',
    'now+1M',
    'now-1M',
    '2026-01-31+1M',
    '2024-02-29+1Y1M',
    '2026-01-31+1M1D',
    '-1M1D1D1Y1Y1M',
    'now+1M-08:00',
    'now-1DT13:00',
    'now-1DT13:00Z',
    'nowT25:00',
    'T9',
    '+2hT18:00',
    'now-1DT13:00+2h',
    '0001-01-01T00:00:00Z',
    '275760-09-13T00:00:00Z',
    '2026-03-29T09:00+02:00[Europe/Berlin]',
    'now+2h[Europe/Berlin]',
    '1887-01-01T00:00+09:18:59/D',
  ]

  const ranges = [
    '..',
    '2026-01-01..2026-01-02',
    '-1h..',
    '1h..',
    '..1h',
    '1h..now',
    '2026-01-01..1d',
    '1h..2026-01-02',
    '09:00..17:00',
    '23:00..26:00',
    '2026-01-01T23:30..27:00',
    '2026-01-01T25:00..27:00',
    '2026-01-01T25:00-2h..27:00',
    '25:00-1D..27:00-1D',
    '12/25..1/5+1Y',
    '1M..',
    '1M5D..2026-06-15',
    '-1M/M..',
    '2026-01-01T23:00+09:00..27:00+09:00',
    '+1d..',
  ]

  const errors: ReadonlyArray<readonly ['ts' | 'range', string]> = [
    ['ts', 'now+'],
    ['ts', '2026-13-01'],
    ['ts', '2026-01-01T00:00+24:00'],
    ['ts', '0000-01-01'],
    ['ts', 'now/W'],
    ['ts', 'now+9h+09:00'],
    ['ts', 'today'],
    ['range', '1h..2h'],
    ['range', '2h-15m..'],
    ['range', '2026-01-01T23:00+09:00..27:00'],
    ['range', '13-01..1h'],
  ]

  for (const init of inits) {
    const label = JSON.stringify(init)
    const mp = ms.newParserContext({ now: MS_NOW, ...init })
    const tp = newParserContext({ now: NOW, ...init })

    test(`${label} の日時`, () => {
      for (const s of timestamps) {
        const a = mp.parseTimestampSafe(s)
        const b = tp.parseTimestampSafe(s)
        expect([s, b.ok, b.ok ? formatTimestamp(b.value, 'Z') : b.error.kind]).toEqual([
          s,
          a.ok,
          a.ok ? ms.formatTimestamp(a.value, 'Z') : a.error.kind,
        ])
      }
    })

    test(`${label} の区間 (定義域を含む)`, () => {
      expect(formatTimeRange(tp.domain, 'Z')).toBe(ms.formatTimeRange(mp.domain, 'Z'))
      for (const s of ranges) {
        const a = mp.parseTimeRangeSafe(s)
        const b = tp.parseTimeRangeSafe(s)
        expect([s, b.ok, b.ok ? formatTimeRange(b.value, 'Z') : b.error.kind]).toEqual([
          s,
          a.ok,
          a.ok ? ms.formatTimeRange(a.value, 'Z') : a.error.kind,
        ])
      }
    })

    test(`${label} の正規化`, () => {
      for (const s of timestamps) {
        expect([s, normalizeTimestamp(s, { now: NOW, ...init })]).toEqual([s, ms.normalizeTimestamp(s, { now: MS_NOW, ...init })])
      }
      for (const s of ranges) {
        expect([s, normalizeTimeRange(s, { now: NOW, ...init })]).toEqual([s, ms.normalizeTimeRange(s, { now: MS_NOW, ...init })])
      }
    })

    test(`${label} の誤り (分類・input・index)`, () => {
      for (const [kind, s] of errors) {
        const a = kind === 'ts' ? mp.parseTimestampSafe(s) : mp.parseTimeRangeSafe(s)
        const b = kind === 'ts' ? tp.parseTimestampSafe(s) : tp.parseTimeRangeSafe(s)
        expect([s, b.error?.kind, b.error?.input, b.error?.index]).toEqual([s, a.error?.kind, a.error?.input, a.error?.index])
      }
    })
  }

  test('期間と期間の正規化', () => {
    for (const s of ['1h30m', '1d2h', '1w', '90m', '1.5s', '1us200ns', '0h-1h30m', '0s', '30m1h', '1m-2m+3m', '0.5ms', '365.2422d']) {
      expect([s, normalizeDuration(s)]).toEqual([s, ms.normalizeDuration(s)])
      const d = parseDuration(s)
      expect([s, formatDuration(d, { minUnit: 'ns', maxUnits: 8 })]).toEqual([s, ms.formatDuration(ms.parseDuration(s), { minUnit: 'ns', maxUnits: 8 })])
    }
    for (const s of ['1M', '-1h', '500', '1msec', '1d/D']) {
      const a = ms.parseDurationSafe(s)
      const b = parseDurationSafe(s)
      expect([s, b.error?.kind, b.error?.index]).toEqual([s, a.error?.kind, a.error?.index])
    }
  })

  test('ショートハンドの Safe 版の init の誤り', () => {
    expectError(newParserContextSafe({ now: NOW, offset: '+9' }), 'invalid_context', 0)
    expectError(newParserContextSafe({ now: NOW, min: 'now+' }), 'invalid_context')
    expectError(parseTimestampSafe('now', { now: NOW, max: '1h..' }), 'invalid_context')
  })
})

// 実行環境のタイムゾーンを変え、Temporal.Now.timeZoneId を数えるため、別のプロセスで評価する
const MODULE = new URL('../src/temporal/index.ts', import.meta.url).pathname

function run(tz: string, body: string): unknown {
  const script = `import * as t from ${JSON.stringify(MODULE)}\nconsole.log(JSON.stringify(await (async () => { ${body} })()))`
  const proc = Bun.spawnSync([process.execPath, '-e', script], { env: { ...process.env, TZ: tz } })
  if (proc.exitCode !== 0) throw new Error(proc.stderr.toString())
  return JSON.parse(proc.stdout.toString())
}

describe('API 2 実行環境のタイムゾーン名は Temporal.Now.timeZoneId() で 1 回だけ読む', () => {
  test('オフセットを省略したコンテキストの tz と formatContextString の tz', () => {
    expect(run('Asia/Tokyo', `const p = t.newParserContext(); return [p.offset, p.tz]`)).toEqual(['+09:00', 'Asia/Tokyo'])
    expect(run('UTC', `const p = t.newParserContext(); return [p.offset, p.tz]`)).toEqual(['Z', 'UTC'])
    expect(run('Asia/Tokyo', `return t.formatContextString(t.newParserContext({ now: Temporal.Instant.from('1970-01-01T00:00:00Z') }))`)).toBe(
      'now=1970-01-01T09:00:00+09:00,offset=+09:00,tz=Asia/Tokyo,tz_enabled=false,min=,max=',
    )
    expect(run('Asia/Tokyo', `return t.newParserContext({ offset: '+09:00' }).tz ?? null`)).toBe(null)
  })

  test('Intl ではなく Temporal.Now.timeZoneId() から読み、初めて必要になったときに 1 回だけ読む', () => {
    const body = `
      let calls = 0
      const names = ['Test/First', 'Test/Second']
      Temporal.Now.timeZoneId = () => names[Math.min(calls++, 1)]
      Intl.DateTimeFormat = () => { throw new Error('Intl は使わない') }
      const before = calls
      const a = t.newParserContext({ offset: 'Z' }).tz ?? null
      const afterExplicit = calls
      const b = t.newParserContext().tz
      const c = t.newParserContext().withNow().tz
      const d = t.formatContextString(t.newParserContext({ now: Temporal.Instant.from('2026-01-01T00:00:00Z'), offset: '' }))
      return [before, a, afterExplicit, b, c, d.split(',')[2], calls]
    `
    expect(run('Asia/Tokyo', body)).toEqual([0, null, 0, 'Test/First', 'Test/First', 'tz=Test/First', 1])
  })
})
