// §4.3 区間の端点の解決、§4.4 定義域、§4.5「区間」「定義域がある場合」
import { describe, expect, test } from 'bun:test'
import { parseTimeRange, parseTimeRangeFromEnds, parseTimeRangeFromEndsSafe, parseTimeRangeSafe } from '../src/ms/index.ts'
import { ctx, expectError, NOW, range } from './helpers.ts'

// now = 2026-11-30T15:20:45.5Z (月曜)、オフセット +00:00
const p = ctx()

function check(table: ReadonlyArray<readonly [string, string]>) {
  test.each(table)('%s → %s', (input, expected) => {
    expect(range(p.parseTimeRange(input))).toBe(expected)
  })
}

describe('§4.5 区間 (基本)', () => {
  check([
    ['..', '(…, …)'],
    ['2026-01-01..2026-01-02', '[2026-01-01T00:00:00Z, 2026-01-02T00:00:00Z)'],
    ['-1h..', '[2026-11-30T14:20:45.5Z, …)'],
    ['+1h..', '[2026-11-30T16:20:45.5Z, …)'],
    ['-2h..-1h', '[2026-11-30T13:20:45.5Z, 2026-11-30T14:20:45.5Z)'],
    ['+1h..-1h', '[2026-11-30T16:20:45.5Z, 2026-11-30T14:20:45.5Z)'],
    ['-2h+15m..', '[2026-11-30T13:35:45.5Z, …)'],
    ['1h..', '[2026-11-30T14:20:45.5Z, …)'],
    ['..1h', '(…, 2026-11-30T16:20:45.5Z)'],
    ['1h..now', '[2026-11-30T14:20:45.5Z, 2026-11-30T15:20:45.5Z)'],
    ['2026-01-01..1d', '[2026-01-01T00:00:00Z, 2026-01-02T00:00:00Z)'],
    ['2026-01-01..+1d', '[2026-01-01T00:00:00Z, 2026-12-01T15:20:45.5Z)'],
    ['1h..2026-01-02', '[2026-01-01T23:00:00Z, 2026-01-02T00:00:00Z)'],
    ['-1h..2026-01-02', '[2026-11-30T14:20:45.5Z, 2026-01-02T00:00:00Z)'],
    ['1h..+2h', '[2026-11-30T16:20:45.5Z, 2026-11-30T17:20:45.5Z)'],
    ['1h..-2h', '[2026-11-30T12:20:45.5Z, 2026-11-30T13:20:45.5Z)'],
    ['09:00..17:00', '[2026-11-30T09:00:00Z, 2026-11-30T17:00:00Z)'],
    ['23:00..26:00', '[2026-11-30T23:00:00Z, 2026-12-01T02:00:00Z)'],
    ['23:00..01:00', '[2026-11-30T23:00:00Z, 2026-11-30T01:00:00Z)'],
    ['13:00+1D..15:00', '[2026-12-01T13:00:00Z, 2026-11-30T15:00:00Z)'],
    ['2026-12-31..15:00', '[2026-12-31T00:00:00Z, 2026-12-31T15:00:00Z)'],
    ['09:00..2026-01-02T17:00', '[2026-01-02T09:00:00Z, 2026-01-02T17:00:00Z)'],
    ['2026-01-01..13:00+1D', '[2026-01-01T00:00:00Z, 2026-01-02T13:00:00Z)'],
    ['2026-01-01T23:30..27:00', '[2026-01-01T23:30:00Z, 2026-01-02T03:00:00Z)'],
    ['2026-01-01T25:00..27:00', '[2026-01-02T01:00:00Z, 2026-01-02T03:00:00Z)'],
    ['2026-01-01T25:00..03:00', '[2026-01-02T01:00:00Z, 2026-01-02T03:00:00Z)'],
    ['2026-01-01T25:00-2h..27:00', '[2026-01-01T23:00:00Z, 2026-01-01T03:00:00Z)'],
    ['25:00..03:00', '[2026-12-01T01:00:00Z, 2026-11-30T03:00:00Z)'],
    ['25:00-1D..27:00-1D', '[2026-11-30T01:00:00Z, 2026-11-30T03:00:00Z)'],
    ['12/25..1/5', '[2026-12-25T00:00:00Z, 2026-01-05T00:00:00Z)'],
    ['12/25..1/5+1Y', '[2026-12-25T00:00:00Z, 2027-01-05T00:00:00Z)'],
  ])

  test('1h..2h は range_without_anchor (index は .. の位置)', () => {
    expectError(p.parseTimeRangeSafe('1h..2h'), 'range_without_anchor', 2)
  })

  test.each([
    ['2h-15m..', 0],
    ['1h-2h..', 0],
    ['0s-5m..', 0],
  ])('%s は missing_sign', (input, index) => {
    expectError(p.parseTimeRangeSafe(input), 'missing_sign', index)
  })

  test('2026-01-01T23:00+09:00..27:00 は clock_mismatch (index は時刻だけの表記の端点の先頭)', () => {
    expectError(p.parseTimeRangeSafe('2026-01-01T23:00+09:00..27:00'), 'clock_mismatch', 24)
    expect(range(p.parseTimeRange('2026-01-01T23:00+09:00..27:00+09:00'))).toBe('[2026-01-01T14:00:00Z, 2026-01-01T18:00:00Z)')
  })
})

describe('§4.5 区間 (切り捨て・時刻の設定・暦の単位)', () => {
  check([
    ['/D..', '[2026-11-30T00:00:00Z, …)'],
    ['/D..2026-12-31T15:00', '[2026-11-30T00:00:00Z, 2026-12-31T15:00:00Z)'],
    ['/M..+1M/M', '[2026-11-01T00:00:00Z, 2026-12-01T00:00:00Z)'],
    ['/M..10d', '[2026-11-01T00:00:00Z, 2026-11-11T00:00:00Z)'],
    ['10d../M', '[2026-10-22T00:00:00Z, 2026-11-01T00:00:00Z)'],
    ['/M-10d../M', '[2026-10-22T00:00:00Z, 2026-11-01T00:00:00Z)'],
    ['-10d../M', '[2026-11-20T15:20:45.5Z, 2026-11-01T00:00:00Z)'],
    ['T09:00..T18:00', '[2026-11-30T09:00:00Z, 2026-11-30T18:00:00Z)'],
    ['/D..18:00', '[2026-11-30T00:00:00Z, 2026-11-30T18:00:00Z)'],
    ['/D..26:00', '[2026-11-30T00:00:00Z, 2026-12-01T02:00:00Z)'],
    ['-1D/D..18:00', '[2026-11-29T00:00:00Z, 2026-11-29T18:00:00Z)'],
    ['now+2D/D..18:00', '[2026-12-02T00:00:00Z, 2026-12-02T18:00:00Z)'],
    ['now/fri..18:00', '[2026-11-27T00:00:00Z, 2026-11-27T18:00:00Z)'],
    ['2026-12-01..18:00', '[2026-12-01T00:00:00Z, 2026-12-01T18:00:00Z)'],
    ['2026-12-01..T18:00', '[2026-12-01T00:00:00Z, 2026-11-30T18:00:00Z)'],
    ['-16h..09:00', '[2026-11-29T23:20:45.5Z, 2026-11-29T09:00:00Z)'],
    ['-16h..T9', '[2026-11-29T23:20:45.5Z, 2026-11-30T09:00:00Z)'],
    ['16h..T9', '[2026-11-29T17:00:00Z, 2026-11-30T09:00:00Z)'],
    ['T25:00..27:00', '[2026-12-01T01:00:00Z, 2026-12-01T03:00:00Z)'],
    ['now-1DT25:00..27:00', '[2026-11-30T01:00:00Z, 2026-11-30T03:00:00Z)'],
    ['2026-01-01T25:00..T27:00', '[2026-01-02T01:00:00Z, 2026-12-01T03:00:00Z)'],
    ['-1M..', '[2026-10-30T15:20:45.5Z, …)'],
    ['1M..', '[2026-10-30T15:20:45.5Z, …)'],
    ['..1M', '(…, 2026-12-30T15:20:45.5Z)'],
    ['1M5D..', '[2026-10-25T15:20:45.5Z, …)'],
    ['/M..1M', '[2026-11-01T00:00:00Z, 2026-12-01T00:00:00Z)'],
    ['-1M-1D..', '[2026-10-29T15:20:45.5Z, …)'],
    ['-1M/M..', '[2026-10-01T00:00:00Z, …)'],
    ['..+1M/M', '(…, 2026-12-01T00:00:00Z)'],
    ['1D..-2D', '[2026-11-27T15:20:45.5Z, 2026-11-28T15:20:45.5Z)'],
    // エラー例の後ろの「と書けば」の値
    ['-1m/M..', '[2026-11-01T00:00:00Z, …)'],
    ['-1DT13:00..', '[2026-11-29T13:00:00Z, …)'],
    ['-1D/D+9h..', '[2026-11-29T09:00:00Z, …)'],
    ['-1DT09..', '[2026-11-29T09:00:00Z, …)'],
    ['-1M..2h', '[2026-10-30T15:20:45.5Z, 2026-10-30T17:20:45.5Z)'],
  ])

  test('1M5d.. は syntax', () => {
    const r = p.parseTimeRangeSafe('1M5d..')
    expectError(r, 'syntax')
    expect(r.error?.message).toContain('混ぜられない')
  })

  test.each(['1M-1D..', '1M/M..', '..1M/M', '1m/M..', '1DT13:00..', '1D/D+9h..'])('%s は missing_sign', (input) => {
    expectError(p.parseTimeRangeSafe(input), 'missing_sign')
  })

  test('1M..2h は range_without_anchor', () => {
    expectError(p.parseTimeRangeSafe('1M..2h'), 'range_without_anchor')
  })
})

describe('§4.3 符号なしの項で始まる端点', () => {
  test.each(['2h-15m..', '1d-15m..', '1M-1D..', '1D+3h..', '0s+5m..', '0D-1h..', '0s-5m+1h..', '1M/M..', '1m/M..', '1DT13:00..', '1D/D+9h..'])(
    '%s は missing_sign',
    (input) => {
      expectError(p.parseTimeRangeSafe(input), 'missing_sign', 0)
    },
  )

  test.each(['1M5d..', '1M/W..', '1DT915..'])('符号を補っても文法に合わない %s は syntax', (input) => {
    expectError(p.parseTimeRangeSafe(input), 'syntax')
  })

  test('Duration の直後のオフセットと注記', () => {
    // 暦の単位の 1 項にはオフセットを書ける (-08:00 の暦で 1 か月前)
    expect(range(p.parseTimeRange('1M-08:00..'))).toBe('[2026-10-30T15:20:45.5Z, …)')
    expect(range(p.parseTimeRange('2026-03-31T12:00Z..1M+09:00'))).toBe('[2026-03-31T12:00:00Z, 2026-04-30T12:00:00Z)')
    // 期間の単位の 1 項には結果を変えないオフセットは書けない
    expectError(p.parseTimeRangeSafe('2h+09:00..'), 'syntax')
    // 注記の中の / や T は切り捨てや時刻の設定ではない
    expect(range(p.parseTimeRange('1M[Europe/Berlin]..'))).toBe('[2026-10-30T15:20:45.5Z, …)')
    expect(range(p.parseTimeRange('1M[T13:00]..'))).toBe('[2026-10-30T15:20:45.5Z, …)')
  })

  test('左の Duration は起点から引き、右の Duration は起点に足す (暦の単位も同じ)', () => {
    expect(range(p.parseTimeRange('1M..2026-03-31'))).toBe('[2026-02-28T00:00:00Z, 2026-03-31T00:00:00Z)')
    expect(range(p.parseTimeRange('2026-01-31..1M'))).toBe('[2026-01-31T00:00:00Z, 2026-02-28T00:00:00Z)')
  })

  test('Duration は時刻だけの表記の端点も起点にする', () => {
    expect(range(p.parseTimeRange('18:00..2h'))).toBe('[2026-11-30T18:00:00Z, 2026-11-30T20:00:00Z)')
    expect(range(p.parseTimeRange('2h..18:00'))).toBe('[2026-11-30T16:00:00Z, 2026-11-30T18:00:00Z)')
  })
})

describe('§4.3 規則 5 (時刻だけの表記の端点)', () => {
  test('基準の端点の最後の時刻の後ろに日以上の切り捨てがあれば n = 0', () => {
    expect(range(p.parseTimeRange('2026-01-01T25:00/D..25:00'))).toBe('[2026-01-02T00:00:00Z, 2026-01-03T01:00:00Z)')
    expect(range(p.parseTimeRange('2026-01-01T25:00T10:00..25:00'))).toBe('[2026-01-02T10:00:00Z, 2026-01-03T01:00:00Z)')
    // 時以下の切り捨ては n を変えない
    expect(range(p.parseTimeRange('2026-01-01T25:30/h..27:00'))).toBe('[2026-01-02T01:00:00Z, 2026-01-02T03:00:00Z)')
  })

  test('時・分・秒を合わせて 24 時間以上なら繰り上げとして数える (T23:90 も n = 1)', () => {
    expect(range(p.parseTimeRange('2026-01-01T23:90..27:00'))).toBe('[2026-01-02T00:30:00Z, 2026-01-02T03:00:00Z)')
    expect(range(p.parseTimeRange('2026-01-01T49:00..51:00'))).toBe('[2026-01-03T01:00:00Z, 2026-01-03T03:00:00Z)')
  })

  test('r − 24h × n が負なら r mod 24h', () => {
    expect(range(p.parseTimeRange('2026-01-01T49:00..03:00'))).toBe('[2026-01-03T01:00:00Z, 2026-01-03T03:00:00Z)')
    expect(range(p.parseTimeRange('2026-01-01T49:00..30:00'))).toBe('[2026-01-03T01:00:00Z, 2026-01-03T06:00:00Z)')
  })

  test('日付 D は、この端点の起点の時刻のオフセットで決める', () => {
    const q = ctx({ offset: '+09:00' })
    // 左の端点は +09:00 の 01-02 05:00 (= 2026-01-01T20:00Z)。右の端点は UTC の日付 01-01 ではなく +09:00 の日付 01-02 の 18:00
    expect(range(q.parseTimeRange('2026-01-02T05:00..18:00'))).toBe('[2026-01-01T20:00:00Z, 2026-01-02T09:00:00Z)')
    expect(range(q.parseTimeRange('2026-01-01T20:00Z/s+1h+1D-1DZ..18:00Z'))).toBe('[2026-01-01T21:00:00Z, 2026-01-01T18:00:00Z)')
  })

  test('基準の端点のオフセットは、最後にオフセットを使った箇所のもの', () => {
    const q = ctx({ offset: '+09:00' })
    // 最後にオフセットを使ったのはオフセットを書かない /D (コンテキストの +09:00)
    expect(range(q.parseTimeRange('2026-01-01T10:00Z/D..18:00'))).toBe('[2025-12-31T15:00:00Z, 2026-01-01T09:00:00Z)')
    // /s は数えない。起点の Z が残る
    expectError(q.parseTimeRangeSafe('2026-01-01T10:00Z/s..18:00'), 'clock_mismatch')
    // 期間の単位の加減算は数えない。起点の Z が残る
    expectError(q.parseTimeRangeSafe('2026-01-01T10:00Z+1h..18:00'), 'clock_mismatch')
    // 暦の単位の加減算は数える
    expect(range(q.parseTimeRange('2026-01-01T10:00Z+1D..18:00'))).toBe('[2026-01-02T10:00:00Z, 2026-01-02T09:00:00Z)')
    expectError(q.parseTimeRangeSafe('2026-01-01T10:00+1DZ..18:00'), 'clock_mismatch')
    // T に書いたオフセット
    expect(range(q.parseTimeRange('now-1DT10:00Z..18:00Z'))).toBe('[2026-11-29T10:00:00Z, 2026-11-29T18:00:00Z)')
    // オフセットを使う箇所のない基準の端点はコンテキストのオフセット
    expect(range(q.parseTimeRange('@1700000000s..18:00'))).toBe('[2023-11-14T22:13:20Z, 2023-11-15T09:00:00Z)')
    expectError(q.parseTimeRangeSafe('@1700000000s..18:00Z'), 'clock_mismatch')
  })

  test('オフセットの表記が違っても同じ値なら clock_mismatch にしない', () => {
    expect(range(p.parseTimeRange('2026-01-01T23:00Z..27:00+00:00'))).toBe('[2026-01-01T23:00:00Z, 2026-01-02T03:00:00Z)')
    expect(range(p.parseTimeRange('2026-01-01T23:00-00:00..27:00'))).toBe('[2026-01-01T23:00:00Z, 2026-01-02T03:00:00Z)')
  })

  test('基準の端点がない (相手が Duration・時刻だけの表記・省略) なら now の日付', () => {
    expect(range(p.parseTimeRange('18:00..'))).toBe('[2026-11-30T18:00:00Z, …)')
    expect(range(p.parseTimeRange('..18:00Z'))).toBe('(…, 2026-11-30T18:00:00Z)')
    expect(range(p.parseTimeRange('09:00+01:00..17:00'))).toBe('[2026-11-30T08:00:00Z, 2026-11-30T17:00:00Z)')
  })
})

describe('§4.4 定義域', () => {
  describe('上端を now にしたコンテキスト (過去のログの検索)', () => {
    const q = ctx({ max: 'now' })
    test.each([
      ['..', '(…, 2026-11-30T15:20:45.5Z)'],
      ['24h..', '[2026-11-29T15:20:45.5Z, 2026-11-30T15:20:45.5Z)'],
      ['-1d/D..1d', '[2026-11-29T00:00:00Z, 2026-11-30T00:00:00Z)'],
      ['..+1d', '(…, 2026-11-30T15:20:45.5Z)'],
      ['+1d..', '[2026-12-01T15:20:45.5Z, 2026-11-30T15:20:45.5Z)'],
    ])('%s → %s', (input, expected) => {
      expect(range(q.parseTimeRange(input))).toBe(expected)
    })
  })

  describe('定義域を 30d..now にしたコンテキスト (保存期間 30 日)', () => {
    const q = ctx({ min: '30d', max: 'now' })
    test.each([
      ['..', '[2026-10-31T15:20:45.5Z, 2026-11-30T15:20:45.5Z)'],
      ['60d..', '[2026-10-31T15:20:45.5Z, 2026-11-30T15:20:45.5Z)'],
    ])('%s → %s', (input, expected) => {
      expect(range(q.parseTimeRange(input))).toBe(expected)
    })
  })

  describe('定義域を ..-1d にしたコンテキスト (1 日前までのログ)', () => {
    const q = ctx({ max: '-1d' })
    test.each([
      ['..', '(…, 2026-11-29T15:20:45.5Z)'],
      ['2h..', '[2026-11-30T13:20:45.5Z, 2026-11-29T15:20:45.5Z)'],
      ['2d..', '[2026-11-28T15:20:45.5Z, 2026-11-29T15:20:45.5Z)'],
    ])('%s → %s', (input, expected) => {
      expect(range(q.parseTimeRange(input))).toBe(expected)
    })
  })

  test('上端が now でない定義域で、Duration の起点は定義域の境界ではなく now', () => {
    const q = ctx({ min: '-10d', max: '-1d' })
    expect(range(q.domain)).toBe('[2026-11-20T15:20:45.5Z, 2026-11-29T15:20:45.5Z)')
    expect(range(q.parseTimeRange('3d..'))).toBe('[2026-11-27T15:20:45.5Z, 2026-11-29T15:20:45.5Z)')
    expect(range(q.parseTimeRange('..'))).toBe('[2026-11-20T15:20:45.5Z, 2026-11-29T15:20:45.5Z)')
  })

  test('空の定義域のもとでは区間は常に空', () => {
    const q = ctx({ min: 'now', max: '-1d' })
    const r = q.parseTimeRange('..')
    expect(r.since).not.toBeNull()
    expect(r.until).not.toBeNull()
    expect((r.since ?? 0) >= (r.until ?? 0)).toBe(true)
  })

  test('定義域は単体の日時と期間に影響しない', () => {
    const q = ctx({ max: 'now' })
    expect(q.parseTimestamp('+1d')).toBe(NOW + 86_400_000)
    expect(q.parseDuration('1d')).toBe(86_400_000)
  })

  test('parseTimeRangeFromEnds にも定義域を適用する', () => {
    const q = ctx({ max: 'now' })
    expect(range(q.parseTimeRangeFromEnds('24h'))).toBe('[2026-11-29T15:20:45.5Z, 2026-11-30T15:20:45.5Z)')
    expect(range(q.parseTimeRangeFromEnds())).toBe('(…, 2026-11-30T15:20:45.5Z)')
  })

  test('定義域の式は端点の式 (時刻だけの表記・Duration も書ける)', () => {
    const q = ctx({ min: '09:00', max: '8h' })
    expect(range(q.domain)).toBe('[2026-11-30T09:00:00Z, 2026-11-30T17:00:00Z)')
    const r = ctx({ min: '2026-11-30', max: '18:00' })
    expect(range(r.domain)).toBe('[2026-11-30T00:00:00Z, 2026-11-30T18:00:00Z)')
  })
})

describe('§4.5 演算の直後のオフセット・角括弧の注記 (区間の例)', () => {
  test('コンテキストのオフセット +09:00', () => {
    const q = ctx({ offset: '+09:00' })
    expectError(q.parseTimeRangeSafe('2026-01-01T10:00Z..18:00'), 'clock_mismatch', 19)
    expectError(q.parseTimeRangeSafe('2026-01-01Z..18:00'), 'clock_mismatch', 13)
    expect(range(q.parseTimeRange('2026-01-01T10:00Z/D..18:00'))).toBe('[2025-12-31T15:00:00Z, 2026-01-01T09:00:00Z)')
  })

  test('コンテキストのオフセット +00:00、now = 2026-10-25T12:00Z', () => {
    const q = ctx({ now: Date.parse('2026-10-25T12:00:00Z') })
    expect(range(q.parseTimeRange('now/D[Europe/Berlin]..1D[Europe/Berlin]'))).toBe('[2026-10-25T00:00:00Z, 2026-10-26T00:00:00Z)')
    expectError(q.parseTimeRangeSafe('2026-01-01T23:00[Europe/Berlin]..27:00+01:00'), 'clock_mismatch', 33)
  })
})

describe('§6.1 parseTimeRangeFromEnds', () => {
  test('2 つの文字列を §4.3 の規則で組にする', () => {
    expect(range(p.parseTimeRangeFromEnds('2026-01-01T23:30', '27:00'))).toBe('[2026-01-01T23:30:00Z, 2026-01-02T03:00:00Z)')
    expect(range(p.parseTimeRangeFromEnds('1h', '2026-01-02'))).toBe('[2026-01-01T23:00:00Z, 2026-01-02T00:00:00Z)')
    expect(range(p.parseTimeRangeFromEnds(undefined, '1h'))).toBe('(…, 2026-11-30T16:20:45.5Z)')
    expect(range(p.parseTimeRangeFromEnds('-1h'))).toBe('[2026-11-30T14:20:45.5Z, …)')
    expect(range(p.parseTimeRangeFromEnds())).toBe('(…, …)')
  })

  test('空文字列はエラー (端点の省略は undefined)', () => {
    expectError(p.parseTimeRangeFromEndsSafe('', '1h'), 'syntax', 0)
    expectError(p.parseTimeRangeFromEndsSafe('-1h', ''), 'syntax', 0)
  })

  test('端点の文字列に .. は書けない', () => {
    expectError(p.parseTimeRangeFromEndsSafe('-1h..', undefined), 'syntax')
  })

  test('上限は端点ごとに数える', () => {
    const e = `@${'0'.repeat(253)}ms`
    expect(range(p.parseTimeRangeFromEnds(e, e))).toBe('[1970-01-01T00:00:00Z, 1970-01-01T00:00:00Z)')
    expectError(p.parseTimeRangeSafe(`${e}..${e}`), 'syntax')
  })

  test('ショートハンド', () => {
    expect(range(parseTimeRangeFromEnds('1h', 'now', { now: NOW, offset: 'Z' }))).toBe('[2026-11-30T14:20:45.5Z, 2026-11-30T15:20:45.5Z)')
    expect(range(parseTimeRange('1h..now', { now: NOW, offset: 'Z' }))).toBe('[2026-11-30T14:20:45.5Z, 2026-11-30T15:20:45.5Z)')
    expectError(parseTimeRangeFromEndsSafe('1h', '2h', { now: NOW, offset: 'Z' }), 'range_without_anchor')
    expectError(parseTimeRangeSafe('1h..2h', { now: NOW, offset: 'x' }), 'invalid_context')
  })
})

describe('§3 区間の文法', () => {
  test.each(['', 'now', '1h', '...', '..now..', 'now...', '. .', '1h. .'])('%s は syntax', (input) => {
    expectError(p.parseTimeRangeSafe(input), 'syntax')
  })

  test('2026-01-01.. の .. は小数部ではない', () => {
    expect(range(p.parseTimeRange('2026-01-01..'))).toBe('[2026-01-01T00:00:00Z, …)')
    expect(range(p.parseTimeRange('2026-01-01T10:00:00..'))).toBe('[2026-01-01T10:00:00Z, …)')
    expect(range(p.parseTimeRange('2026-01-01T10:00+0900..'))).toBe('[2026-01-01T01:00:00Z, …)')
  })
})
