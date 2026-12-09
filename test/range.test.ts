// 仕様「区間の端点の解決」「定義域」、「解決例」の「区間」「定義域がある場合」
import { describe, expect, test } from 'bun:test'
import { type Context, parseTimeRange, parseTimeRangeFromEnds, parseTimestamp, resolveTimeRange, resolveTimeRangeFromEnds } from '../src/index.ts'
import { ctx, expectError, NOW, range } from './helpers.ts'

// now = 2026-11-30T15:20:45.5Z (月曜)、オフセット +00:00
const C = ctx()
const r = (s: string, c: Context = C) => range(parseTimeRange(s, c))

describe('解決例: 区間 (基本)', () => {
  test('1h..2h は range_without_anchor (index は .. の位置)', () => {
    expectError(() => parseTimeRange('1h..2h', C), 'range_without_anchor', 2)
  })

  test.each([
    ['2h-15m..', 0],
    ['1h-2h..', 0],
    ['0s-5m..', 0],
  ])('%s は missing_sign', (input, index) => {
    expectError(() => parseTimeRange(input, C), 'missing_sign', index)
  })

  test('2026-01-01T23:00+09:00..27:00 は clock_mismatch (index は時刻だけの表記の端点の先頭)', () => {
    expectError(() => parseTimeRange('2026-01-01T23:00+09:00..27:00', C), 'clock_mismatch', 24)
    expect(r('2026-01-01T23:00+09:00..27:00+09:00')).toBe('[2026-01-01T14:00:00Z, 2026-01-01T18:00:00Z)')
  })
})

describe('解決例: 区間 (切り捨て・時刻の設定・暦の単位)', () => {
  test('1M5d.. は syntax (暦の単位と期間の単位を 1 つの項に混ぜない)', () => {
    expect(expectError(() => parseTimeRange('1M5d..', C), 'syntax').reason).toBe('mixed_term')
  })

  test.each(['1M-1D..', '1M/M..', '..1M/M', '1m/M..', '1DT13:00..', '1D/D+9h..'])('%s は missing_sign', (input) => {
    expectError(() => parseTimeRange(input, C), 'missing_sign')
  })

  test('1M..2h は range_without_anchor', () => {
    expectError(() => parseTimeRange('1M..2h', C), 'range_without_anchor')
  })
})

describe('区間の端点の解決: 符号なしの項で始まる端点', () => {
  test.each(['2h-15m..', '1d-15m..', '1M-1D..', '1D+3h..', '0s+5m..', '0D-1h..', '0s-5m+1h..', '1M/M..', '1m/M..', '1DT13:00..', '1D/D+9h..'])(
    '%s は missing_sign',
    (input) => {
      expectError(() => parseTimeRange(input, C), 'missing_sign', 0)
    },
  )

  test.each(['1M5d..', '1M/W..', '1DT915..'])('符号を補っても文法に合わない %s は syntax', (input) => {
    expectError(() => parseTimeRange(input, C), 'syntax')
  })

  test('Duration の直後のオフセットと注記', () => {
    // 暦の単位の 1 項にはオフセットを書ける (-08:00 の暦で 1 か月前)
    expect(r('1M-08:00..')).toBe('[2026-10-30T15:20:45.5Z, …)')
    expect(r('2026-03-31T12:00Z..1M+09:00')).toBe('[2026-03-31T12:00:00Z, 2026-04-30T12:00:00Z)')
    // 期間の単位の 1 項には結果を変えないオフセットは書けない
    expectError(() => parseTimeRange('2h+09:00..', C), 'syntax')
    // 注記の中の / や T は切り捨てや時刻の設定ではない
    expect(r('1M[Europe/Berlin]..')).toBe('[2026-10-30T15:20:45.5Z, …)')
    expect(r('1M[T13:00]..')).toBe('[2026-10-30T15:20:45.5Z, …)')
  })

  test('左の Duration は起点から引き、右の Duration は起点に足す (暦の単位も同じ)', () => {
    expect(r('1M..2026-03-31')).toBe('[2026-02-28T00:00:00Z, 2026-03-31T00:00:00Z)')
    expect(r('2026-01-31..1M')).toBe('[2026-01-31T00:00:00Z, 2026-02-28T00:00:00Z)')
  })

  test('Duration は時刻だけの表記の端点も起点にする', () => {
    expect(r('18:00..2h')).toBe('[2026-11-30T18:00:00Z, 2026-11-30T20:00:00Z)')
    expect(r('2h..18:00')).toBe('[2026-11-30T16:00:00Z, 2026-11-30T18:00:00Z)')
  })
})

describe('区間の端点の解決: 規則 5 (時刻だけの表記の端点)', () => {
  test('基準の端点の最後の時刻の後ろに日以上の切り捨てがあれば n = 0', () => {
    expect(r('2026-01-01T25:00/D..25:00')).toBe('[2026-01-02T00:00:00Z, 2026-01-03T01:00:00Z)')
    expect(r('2026-01-01T25:00T10:00..25:00')).toBe('[2026-01-02T10:00:00Z, 2026-01-03T01:00:00Z)')
    // 時以下の切り捨ては n を変えない
    expect(r('2026-01-01T25:30/h..27:00')).toBe('[2026-01-02T01:00:00Z, 2026-01-02T03:00:00Z)')
  })

  test('時・分・秒を合わせて 24 時間以上なら繰り上げとして数える (T23:90 も n = 1)', () => {
    expect(r('2026-01-01T23:90..27:00')).toBe('[2026-01-02T00:30:00Z, 2026-01-02T03:00:00Z)')
    expect(r('2026-01-01T49:00..51:00')).toBe('[2026-01-03T01:00:00Z, 2026-01-03T03:00:00Z)')
  })

  test('r − 24h × n が負なら r mod 24h', () => {
    expect(r('2026-01-01T49:00..03:00')).toBe('[2026-01-03T01:00:00Z, 2026-01-03T03:00:00Z)')
    expect(r('2026-01-01T49:00..30:00')).toBe('[2026-01-03T01:00:00Z, 2026-01-03T06:00:00Z)')
  })

  test('日付 D は、この端点の起点の時刻のオフセットで決める', () => {
    const q = ctx({ offset: '+09:00' })
    // 左の端点は +09:00 の 01-02 05:00 (= 2026-01-01T20:00Z)。右の端点は UTC の日付 01-01 ではなく +09:00 の日付 01-02 の 18:00
    expect(r('2026-01-02T05:00..18:00', q)).toBe('[2026-01-01T20:00:00Z, 2026-01-02T09:00:00Z)')
    expect(r('2026-01-01T20:00Z/s+1h+1D-1DZ..18:00Z', q)).toBe('[2026-01-01T21:00:00Z, 2026-01-01T18:00:00Z)')
  })

  test('基準の端点のオフセットは、最後にオフセットを使った箇所のもの', () => {
    const q = ctx({ offset: '+09:00' })
    // 最後にオフセットを使ったのはオフセットを書かない /D (コンテキストの +09:00)
    expect(r('2026-01-01T10:00Z/D..18:00', q)).toBe('[2025-12-31T15:00:00Z, 2026-01-01T09:00:00Z)')
    // /s は数えない。起点の Z が残る
    expectError(() => parseTimeRange('2026-01-01T10:00Z/s..18:00', q), 'clock_mismatch')
    // 期間の単位の加減算は数えない。起点の Z が残る
    expectError(() => parseTimeRange('2026-01-01T10:00Z+1h..18:00', q), 'clock_mismatch')
    // 暦の単位の加減算は数える
    expect(r('2026-01-01T10:00Z+1D..18:00', q)).toBe('[2026-01-02T10:00:00Z, 2026-01-02T09:00:00Z)')
    expectError(() => parseTimeRange('2026-01-01T10:00+1DZ..18:00', q), 'clock_mismatch')
    // T に書いたオフセット
    expect(r('now-1DT10:00Z..18:00Z', q)).toBe('[2026-11-29T10:00:00Z, 2026-11-29T18:00:00Z)')
    // オフセットを使う箇所のない基準の端点はコンテキストのオフセット
    expect(r('@1700000000s..18:00', q)).toBe('[2023-11-14T22:13:20Z, 2023-11-15T09:00:00Z)')
    expectError(() => parseTimeRange('@1700000000s..18:00Z', q), 'clock_mismatch')
  })

  test('オフセットの表記が違っても同じ値なら clock_mismatch にしない', () => {
    expect(r('2026-01-01T23:00Z..27:00+00:00')).toBe('[2026-01-01T23:00:00Z, 2026-01-02T03:00:00Z)')
    expect(r('2026-01-01T23:00-00:00..27:00')).toBe('[2026-01-01T23:00:00Z, 2026-01-02T03:00:00Z)')
  })

  test('基準の端点がない (相手が Duration・時刻だけの表記・省略) なら now の日付', () => {
    expect(r('18:00..')).toBe('[2026-11-30T18:00:00Z, …)')
    expect(r('..18:00Z')).toBe('(…, 2026-11-30T18:00:00Z)')
    expect(r('09:00+01:00..17:00')).toBe('[2026-11-30T08:00:00Z, 2026-11-30T17:00:00Z)')
  })
})

describe('定義域', () => {
  test('上端が now でない定義域で、Duration の起点は定義域の境界ではなく now', () => {
    const q = ctx({ min: '-10d', max: '-1d' })
    expect(r('..', q)).toBe('[2026-11-20T15:20:45.5Z, 2026-11-29T15:20:45.5Z)')
    expect(r('3d..', q)).toBe('[2026-11-27T15:20:45.5Z, 2026-11-29T15:20:45.5Z)')
  })

  test('空の定義域のもとでは区間は常に空', () => {
    const v = parseTimeRange('..', ctx({ min: 'now', max: '-1d' }))
    expect(v.since).not.toBeNull()
    expect(v.until).not.toBeNull()
    expect((v.since ?? 0) >= (v.until ?? 0)).toBe(true)
  })

  test('定義域は単体の日時に影響しない (区間の解釈にだけ使う)', () => {
    expect(parseTimestamp('+1d', ctx({ max: 'now' }))).toBe(NOW + 86_400_000)
  })

  test('parseTimeRangeFromEnds にも定義域を適用する', () => {
    const q = ctx({ max: 'now' })
    expect(range(parseTimeRangeFromEnds('24h', undefined, q))).toBe('[2026-11-29T15:20:45.5Z, 2026-11-30T15:20:45.5Z)')
    expect(range(parseTimeRangeFromEnds(undefined, undefined, q))).toBe('(…, 2026-11-30T15:20:45.5Z)')
  })

  test('定義域の式は端点の式 (時刻だけの表記・Duration も書ける)', () => {
    expect(r('..', ctx({ min: '09:00', max: '8h' }))).toBe('[2026-11-30T09:00:00Z, 2026-11-30T17:00:00Z)')
    expect(r('..', ctx({ min: '2026-11-30', max: '18:00' }))).toBe('[2026-11-30T00:00:00Z, 2026-11-30T18:00:00Z)')
  })

  test('値で渡した min / max は、その時点を指す日時の端点 (相手の端点に日付を補う基準になる)', () => {
    const at = Date.parse('2026-11-01T10:00:00Z')
    expect(r('..', ctx({ min: at, max: '18:00' }))).toBe('[2026-11-01T10:00:00Z, 2026-11-01T18:00:00Z)')
    expect(r('..', ctx({ min: new Date(at), max: '2h' }))).toBe('[2026-11-01T10:00:00Z, 2026-11-01T12:00:00Z)')
  })

  test('共通部分の解決時のオフセット: 切り詰めた・省略した端点は境界の式のもの、同じ時点なら入力側のもの', () => {
    const q = ctx({ offset: '+09:00', min: '2026-11-01T00:00+01:00', max: 'now' })
    // since は入力の端点を省略したので min の +01:00、until は max (now) のコンテキストのオフセット
    expect(resolveTimeRange('..', q)).toEqual({
      since: { timestamp: Date.parse('2026-10-31T23:00:00Z'), offset: '+01:00' },
      until: { timestamp: NOW, offset: '+09:00' },
    })
    // 入力の端点が定義域の下端と同じ時点なら、入力の端点のオフセット (Z) を保つ
    expect(resolveTimeRange('2026-10-31T23:00Z..', q).since).toEqual({ timestamp: Date.parse('2026-10-31T23:00:00Z'), offset: 'Z' })
    // 定義域で厳密に切り詰めたら境界の式のオフセット
    expect(resolveTimeRange('2026-10-01Z..', q).since?.offset).toBe('+01:00')
    // 値で与えた定義域の境界はコンテキストのオフセット
    expect(resolveTimeRange('..', ctx({ offset: '+09:00', min: 0 })).since).toEqual({ timestamp: 0, offset: '+09:00' })
  })
})

describe('解決例: 演算の直後のオフセット・角括弧の注記 (区間の例)', () => {
  test('コンテキストのオフセット +09:00', () => {
    const q = ctx({ offset: '+09:00' })
    expectError(() => parseTimeRange('2026-01-01T10:00Z..18:00', q), 'clock_mismatch', 19)
    expectError(() => parseTimeRange('2026-01-01Z..18:00', q), 'clock_mismatch', 13)
    expect(r('2026-01-01T10:00Z/D..18:00', q)).toBe('[2025-12-31T15:00:00Z, 2026-01-01T09:00:00Z)')
  })

  test('コンテキストのオフセット +00:00、now = 2026-10-25T12:00Z', () => {
    const q = ctx({ now: Date.parse('2026-10-25T12:00:00Z') })
    expect(r('now/D[Europe/Berlin]..1D[Europe/Berlin]', q)).toBe('[2026-10-25T00:00:00Z, 2026-10-26T00:00:00Z)')
    expectError(() => parseTimeRange('2026-01-01T23:00[Europe/Berlin]..27:00+01:00', q), 'clock_mismatch', 33)
  })
})

describe('parseTimeRangeFromEnds', () => {
  test('2 つの文字列を仕様「区間の端点の解決」の規則で組にする', () => {
    expect(range(parseTimeRangeFromEnds('2026-01-01T23:30', '27:00', C))).toBe('[2026-01-01T23:30:00Z, 2026-01-02T03:00:00Z)')
    expect(range(parseTimeRangeFromEnds('1h', '2026-01-02', C))).toBe('[2026-01-01T23:00:00Z, 2026-01-02T00:00:00Z)')
    expect(range(parseTimeRangeFromEnds(undefined, '1h', C))).toBe('(…, 2026-11-30T16:20:45.5Z)')
    expect(range(parseTimeRangeFromEnds('-1h', undefined, C))).toBe('[2026-11-30T14:20:45.5Z, …)')
    expect(range(parseTimeRangeFromEnds(undefined, undefined, C))).toBe('(…, …)')
  })

  test('空文字列はエラー (端点の省略は undefined)', () => {
    expectError(() => parseTimeRangeFromEnds('', '1h', C), 'syntax', 0)
    expectError(() => parseTimeRangeFromEnds('-1h', '', C), 'syntax', 0)
  })

  test('端点の文字列に .. は書けない', () => {
    expectError(() => parseTimeRangeFromEnds('-1h..', undefined, C), 'syntax')
  })

  test('上限は端点ごとに数える', () => {
    const e = `@${'0'.repeat(253)}ms`
    expect(range(parseTimeRangeFromEnds(e, e, C))).toBe('[1970-01-01T00:00:00Z, 1970-01-01T00:00:00Z)')
    expectError(() => parseTimeRange(`${e}..${e}`, C), 'syntax')
  })

  test('input は誤りのあった側の端点の文字列 (range_without_anchor は右の端点で index は 0)', () => {
    expect(expectError(() => parseTimeRangeFromEnds('1h', '2h', C), 'range_without_anchor', 0).input).toBe('2h')
    expect(expectError(() => parseTimeRangeFromEnds('now', '1h-1m', C), 'missing_sign', 0).input).toBe('1h-1m')
    expect(expectError(() => parseTimeRangeFromEnds('18:00', '2026-01-01T10:00+01:00', C), 'clock_mismatch', 0).input).toBe('18:00')
    expect(expectError(() => parseTimeRangeFromEnds('now', 'now+x', C), 'syntax', 4).input).toBe('now+x')
  })

  test('resolveTimeRangeFromEnds は解決時のオフセットも返す', () => {
    expect(resolveTimeRangeFromEnds('2026-01-01T00:00+01:00', '2h', C)).toEqual({
      since: { timestamp: Date.parse('2025-12-31T23:00:00Z'), offset: '+01:00' },
      until: { timestamp: Date.parse('2026-01-01T01:00:00Z'), offset: '+01:00' },
    })
  })
})

describe('文法定義: 区間の文法', () => {
  test.each(['', 'now', '1h', '...', '..now..', 'now...', '. .', '1h. .'])('%s は syntax', (input) => {
    expectError(() => parseTimeRange(input, C), 'syntax')
  })

  test('2026-01-01.. の .. は小数部ではない', () => {
    expect(r('2026-01-01..')).toBe('[2026-01-01T00:00:00Z, …)')
    expect(r('2026-01-01T10:00:00..')).toBe('[2026-01-01T10:00:00Z, …)')
    expect(r('2026-01-01T10:00+0900..')).toBe('[2026-01-01T01:00:00Z, …)')
  })
})
