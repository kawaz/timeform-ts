// 仕様「字句と文法」「日時の評価」、「解決例」の「単体の日時」「演算の直後のオフセット」「角括弧の注記を書く場合」
import { describe, expect, test } from 'bun:test'
import { explainError, formatTimeRange, parseTimeRange, parseTimestamp, safe } from '../src/index.ts'
import { ctx, expectError, expectFailed, NOW, z } from './helpers.ts'

// now = 2026-11-30T15:20:45.5Z (月曜)、オフセット +00:00
const C = ctx()
const ts = (s: string) => parseTimestamp(s, C)

function check(table: ReadonlyArray<readonly [string, string]>) {
  test.each(table)('%s → %s', (input, expected) => {
    expect(z(ts(input))).toBe(expected)
  })
}

describe('解決例: 単体の日時 (基本の表記と演算)', () => {
  test('-0.5ms は now − 500us (1ms より細かい値も書ける)', () => {
    expect(ts('-0.5ms')).toBe(NOW - 0.5)
  })

  // 案内文 (explainError) に、正しい書き方が含まれる
  test.each([
    ['5m', '-5m'],
    ['1203', '12/3'],
    ['2700', '8, 10, 12 or 14 digit'],
    ['2026-01-05T915', '0915'],
  ])('%s はエラー (syntax。案内文に %s)', (input, hint) => {
    expect(explainError(expectError(() => ts(input), 'syntax'))).toContain(hint)
  })
})

describe('解決例: 単体の日時 (暦の単位・切り捨て・時刻の設定)', () => {
  test('now+1M12h はエラー (暦の単位と期間の単位を 1 つの項に混ぜない)', () => {
    expect(explainError(expectError(() => ts('now+1M12h'), 'syntax'))).toContain('+1M+12h')
  })

  test('-1M1D1D1Y1Y1M は −26M と −2D (仕様「加減算」)', () => {
    expect(z(parseTimestamp('2026-03-31-1M1D1D1Y1Y1M', { now: NOW, offset: 'Z' }))).toBe('2024-01-29T00:00:00Z')
  })

  test('T の後ろの 3 桁と 5 桁の時刻はエラー', () => {
    for (const s of ['T915', 'T91530', 'now-1DT915']) expectError(() => ts(s), 'syntax')
  })
})

describe('入力の判定と曖昧さの解消', () => {
  check([
    ['2026-01-01T10:00+0900', '2026-01-01T01:00:00Z'],
    ['2026-01-01T10:00+0900m', '2026-01-02T01:00:00Z'], // +0900m は 900 分
    ['2026-01-01ZT09:30', '2026-01-01T09:30:00Z'], // 日付 (Z) に時刻の設定
    ['202601010930', '2026-01-01T09:30:00Z'],
    ['20260101093045', '2026-01-01T09:30:45Z'],
    ['2026-01-01+09:00', '2025-12-31T15:00:00Z'],
    ['2026-01-01T09:18:59+09:18:59', '2026-01-01T00:00:00Z'],
    ['2026-01-01T09:18:59+091859', '2026-01-01T00:00:00Z'],
  ])

  test('最長一致 (1ms はミリ秒、/mon は月曜、/m は分、/sat は土曜、/s は秒)', () => {
    expect(ts('now+1ms')).toBe(NOW + 1)
    expect(ts('now+1m')).toBe(NOW + 60_000)
    expect(z(ts('now/mon'))).toBe('2026-11-30T00:00:00Z')
    expect(z(ts('now/m'))).toBe('2026-11-30T15:20:00Z')
    expect(z(ts('now/sat'))).toBe('2026-11-28T00:00:00Z')
    expect(z(ts('now/s'))).toBe('2026-11-30T15:20:45Z')
  })

  test('コロンなしのオフセットに数字が続けば加減算の項 (+09185 は単位がないのでエラー)', () => {
    expectError(() => ts('2026-01-01T10:00+09185'), 'syntax')
    expectError(() => ts('2026-01-01T10:00+0900.5'), 'syntax')
    expect(z(ts('2026-01-01T10:00+0900.5m'))).toBe('2026-01-02T01:00:30Z')
  })

  test('時と分のそろっていないオフセット (+09) は書けない', () => {
    expectError(() => ts('2026-01-01T10:00+09'), 'syntax')
    expectError(() => ts('2026-01-01T10:00+9:00'), 'syntax')
  })

  test('01: のように分を欠いた時刻はエラー', () => {
    expectError(() => ts('01:'), 'syntax')
    expectError(() => ts('10:00:'), 'syntax')
  })

  test('小数秒は 14 桁の区切りなしの日時と、秒まである時刻の後ろにだけ書ける', () => {
    expectError(() => ts('20260101.5'), 'syntax')
    expectError(() => ts('2026-01-01T10:00.5'), 'syntax')
    expectError(() => ts('2026010110.5'), 'syntax')
    expect(z(ts('2026-01-01T100000.25'))).toBe('2026-01-01T10:00:00.25Z')
  })
})

describe('字句', () => {
  test('空白は日付と時刻の間の 1 つだけ', () => {
    for (const s of [' now', 'now ', '2026-01-01  10:00', 'now - 1h', '2026-01-01 ', '12/3 ', '2026-01-01\t10:00']) {
      expectError(() => ts(s), 'syntax')
    }
  })

  test('大文字と小文字を区別する', () => {
    for (const s of ['NOW', 'Now', 'now/d', 'now/y', 'now/Mon', 'nowt13:00', 't13:00', 'now+1H', '2026-01-01T10:00X']) {
      expectError(() => ts(s), 'syntax')
    }
  })

  test('数字は ASCII の 0–9 だけ', () => {
    for (const s of ['２０２６-01-01', 'now+１h', '٢h']) expectError(() => ts(s), 'syntax')
  })

  test('入力は 256 文字 (code point) まで', () => {
    const ok256 = `@${'0'.repeat(253)}ms`
    expect([...ok256].length).toBe(256)
    expect(ts(ok256)).toBe(0)
    expectError(() => ts(`@${'0'.repeat(254)}ms`), 'syntax', 256)
    // code point で数える (サロゲートペアは 1 文字)
    const emoji = `now/D[${'\u{1F600}'.repeat(249)}]`
    expect([...emoji].length).toBe(256)
    expect(emoji.length).toBeGreaterThan(256)
    expect(z(ts(emoji))).toBe('2026-11-30T00:00:00Z')
    expectError(() => ts(`now/D[${'\u{1F600}'.repeat(250)}]`), 'syntax')
  })

  test('today などの語は使えない (仕様「切り捨て」)', () => {
    expect(explainError(expectError(() => ts('today'), 'syntax'))).toContain('now/D')
  })
})

describe('日時の各欄の値の扱い', () => {
  check([
    ['2026-01-01T00:00:00-00:00', '2026-01-01T00:00:00Z'],
    ['2026-01-01T00:00:00-0000', '2026-01-01T00:00:00Z'],
    ['2026-01-01T00:00:00-00:00:00', '2026-01-01T00:00:00Z'],
    ['2026-01-01T00:00:00-000000', '2026-01-01T00:00:00Z'],
    ['2026-0000001-0000001', '2026-01-01T00:00:00Z'],
    ['2026-01-01T0:0:0', '2026-01-01T00:00:00Z'],
  ])

  test.each([
    ['2026-00-01', 5],
    ['2026-13-01', 5],
    ['2026-01-00', 8],
    ['12/0', 3],
    ['0/1', 0],
    ['20261301', 4],
    ['2026-01-01T00:00+24:00', 16],
    ['2026-01-01T00:00+00:60', 16],
    ['2026-01-01T00:00+00:00:60', 16],
    ['now/D+2400', 5],
    ['now+1M+00:60', 6],
  ])('%s は invalid_datetime (index %d)', (input, index) => {
    expectError(() => ts(input), 'invalid_datetime', index)
  })

  test('小数秒は最も近い number に変換する (書かれた秒の外に出ることがある)', () => {
    expect(z(ts('2026-01-01T00:00:59.99999999Z'))).toBe('2026-01-01T00:01:00Z')
    expect(ts('1970-01-01T00:00:00.0000000019Z')).toBe(0.0000019)
  })

  // DESIGN「値の範囲」: 上限は Date の上限 (8.64e15 ms) の 1 日前。最大オフセット (+23:59:59) を足しても Date の範囲に収まるようにするため
  test('日時の範囲: 0001-01-01T00:00:00Z から 275760-09-12T00:00:00Z まで', () => {
    expect(ts('0001-01-01T00:00:00Z')).toBe(-62_135_596_800_000)
    expect(ts('275760-09-12T00:00:00Z')).toBe(8.64e15 - 86_400_000)
    expectError(() => ts('0000-12-31T23:59:59.999Z'), 'out_of_range')
    expectError(() => ts('0000-12-31'), 'out_of_range')
    expectError(() => ts('275760-09-12T00:00:00.001Z'), 'out_of_range')
    expectError(() => ts('275760-09-13T00:00:00Z'), 'out_of_range')
    expectError(() => ts('99999999999999999999-01-01'), 'out_of_range')
    expectError(() => ts('now+300000Y'), 'out_of_range', 3)
    expectError(() => ts('@8639999913600001ms'), 'out_of_range', 0)
    expect(ts('@8639999913600000ms')).toBe(8.64e15 - 86_400_000)
  })

  test('範囲の内外は解決した時点で判定する (書いたオフセットで範囲内に戻る値は受け付ける)', () => {
    expect(z(ts('0000-12-31T23:00:00-01:00'))).toBe('0001-01-01T00:00:00Z')
    expect(z(ts('275760-09-12T08:59:59+09:00'))).toBe('275760-09-11T23:59:59Z')
  })

  // 月の日数を Date に「翌月の 0 日」で求めさせると、範囲の最後の月では翌月が Date の範囲を外れる。
  // 結果が範囲内なら、最後の月への月の加減算も受け付ける
  test('日時の範囲の最後の月 (275760 年 9 月) への月の加減算', () => {
    expect(z(ts('275760-08-05+1M'))).toBe('275760-09-05T00:00:00Z')
    expect(z(ts('275759-09-05+1Y'))).toBe('275760-09-05T00:00:00Z')
    expectError(() => ts('275760-08-31+1M'), 'out_of_range')
  })

  test('途中の値だけが範囲を出る式もエラーにする (仕様「日時の各欄の値の扱い」で実装が決める扱い)', () => {
    expectError(() => ts('0001-01-01-1D+1D'), 'out_of_range', 10)
  })

  test('epoch の項は負にできない', () => {
    expect(explainError(expectError(() => ts('@-86400s'), 'syntax'))).toContain('@0s-86400s')
    expect(z(ts('@0s-86400s'))).toBe('1969-12-31T00:00:00Z')
    expectError(() => ts('@1D'), 'syntax')
    expectError(() => ts('@1700000000'), 'syntax')
  })

  test('期間の項を続けて合計してから 1 回だけ変換する (仕様「加減算」)', () => {
    expect(ts('@0s+0.4ns+0.4ns')).toBe(0.0000008)
    expect(ts('@0s+1M+0.4ns+0.4ns')).toBe(2_678_400_000 + 0.0000008)
  })
})

describe('DESIGN「暦の計算」: 1970 年より前と 1 ms 未満の端数', () => {
  // Date は ms の小数部を 0 の方向へ切り捨てるので、値を Math.floor で整数部と 0 以上 1 未満の小数部に分ける。
  // 負の値でも前の ms に入る (−0.5 は 1969-12-31T23:59:59.999 の ms に 0.5 を足した時点)
  test('負の値の切り捨ては前の秒・日・月に入る', () => {
    expect(z(parseTimestamp('@0s-0.5ms/s', C))).toBe('1969-12-31T23:59:59Z')
    expect(z(parseTimestamp('@0s-0.5ms/D', C))).toBe('1969-12-31T00:00:00Z')
    expect(z(parseTimestamp('@0s-0.5ms/M', C))).toBe('1969-12-01T00:00:00Z')
  })

  test('経過時間と暦単位の加減算は小数部を保ち、切り捨てと時刻の設定は捨てる', () => {
    expect(parseTimestamp('@0s-0.5ms+1D', C)).toBe(86_400_000 - 0.5)
    expect(parseTimestamp('@0s-0.5ms+1M', C)).toBe(31 * 86_400_000 - 0.5)
    expect(z(parseTimestamp('@0s-0.5msT12:00', C))).toBe('1969-12-31T12:00:00Z')
  })

  test('1970 年より前の暦の計算 (うるう年・月末)', () => {
    expect(z(parseTimestamp('1900-02-28+1D', C))).toBe('1900-03-01T00:00:00Z') // 1900 年はうるう年でない
    expect(z(parseTimestamp('1600-02-28+1D', C))).toBe('1600-02-29T00:00:00Z') // 1600 年はうるう年
    expect(z(parseTimestamp('0004-01-31+1M', C))).toBe('0004-02-29T00:00:00Z')
    expect(z(parseTimestamp('0099-12-31T23:59:59.5Z', C))).toBe('0099-12-31T23:59:59.5Z') // 年 0〜99 を 1900 年代にしない
    expect(z(parseTimestamp('1969-12-28/mon', C))).toBe('1969-12-22T00:00:00Z')
  })

  test('オフセットを書いた暦単位の加減算も、元の値に移動日数 × 24h を足すので小数部を変えない', () => {
    // 100.2 ms に -01:00 の ms を足してから整数部と小数部に分けると、小数部が 0.20000000018626451 になる (DESIGN「暦の計算」)
    expect(parseTimestamp('@0.1002s+1D-01:00', C)).toBe(86_400_000 + 100.2)
  })
})

describe('演算のオフセットと数値変換', () => {
  test('日付の加減算と切り捨ては、起点に書いたオフセットによらずコンテキストのオフセットで行う', () => {
    const q = ctx({ offset: '+09:00' })
    expect(parseTimestamp('2026-11-01T18:00Z/M', q)).toBe(parseTimestamp('2026-11-02T03:00+09:00/M', q))
  })

  test('結果を変えないオフセットは syntax', () => {
    for (const [s, i] of [
      ['now+9h+09:00', 6],
      ['now/s+09:00', 5],
      ['now/sZ', 5],
      ['-1h+0900', 3],
    ] as const) {
      expectError(() => ts(s), 'syntax', i)
    }
  })

  test('now や epoch の直後にはオフセットを書けない', () => {
    expect(explainError(expectError(() => ts('now+09:00'), 'syntax', 3))).toContain('now+1M+09:00')
    expectError(() => ts('@0s+09:00'), 'syntax')
    expectError(() => ts('nowZ'), 'syntax')
    expectError(() => ts('now[Europe/Berlin]'), 'syntax')
  })

  test('オフセットは 1 か所に 1 つだけ', () => {
    expectError(() => ts('2026-01-01T10:00+09:00+09:00'), 'syntax')
    expectError(() => ts('now+1M+09:00Z'), 'syntax')
  })
})

describe('解決例: 演算の直後のオフセット (コンテキストのオフセット +09:00)', () => {
  const q = ctx({ offset: '+09:00' })
  test('now/s+09:00 と now+9h+09:00 はエラー', () => {
    expectError(() => parseTimestamp('now+9h+09:00', q), 'syntax')
    expectError(() => parseTimestamp('now/s+09:00', q), 'syntax')
  })

  test('オフセットを書かない日時はコンテキストのオフセットで読む', () => {
    expect(z(parseTimestamp('2026-01-01', q))).toBe('2025-12-31T15:00:00Z')
    expect(z(parseTimestamp('now/D', q))).toBe('2026-11-30T15:00:00Z')
    // 年を省いた月日は、書かれたオフセットで見た now の年
    const ny = { now: Date.parse('2026-12-31T20:00:00Z'), offset: '+09:00' }
    expect(z(parseTimestamp('1/5', ny))).toBe('2027-01-04T15:00:00Z')
    expect(z(parseTimestamp('1/5Z', ny))).toBe('2026-01-05T00:00:00Z')
  })
})

describe('解決例: 角括弧の注記を書く場合 (コンテキストのオフセット +00:00、now = 2026-10-25T12:00Z)', () => {
  const q = { now: Date.parse('2026-10-25T12:00:00Z'), offset: '+00:00' }
  test.each([['2026-01-01[a b]', '2026-01-01T00:00:00Z']])('%s → %s', (input, expected) => {
    expect(z(parseTimestamp(input, q))).toBe(expected)
  })

  test('注記の中には [ ] , を書けず、空の [] も書けない', () => {
    for (const s of ['now/D[]', 'now/D[a,b]', 'now/D[a[b]', 'now/D[abc', 'now/D]']) expectError(() => parseTimestamp(s, q), 'syntax')
  })

  test('注記はオフセットの後ろに書く', () => {
    expectError(() => parseTimestamp('now/D[Europe/Berlin]+01:00', q), 'syntax')
  })

  // 仕様「入力の判定と曖昧さの解消」: 注記の中の .. は区間の区切りにならない
  test('注記の中の .. は区間の区切りにならない', () => {
    expect(z(parseTimestamp('2026-01-01[x..y]', q))).toBe('2026-01-01T00:00:00Z')
    expectError(() => parseTimeRange('2026-01-01[x..y]', q), 'syntax')
    expect(formatTimeRange(parseTimeRange('2026-01-01[x..y]..1d[a..b]', q), 'Z')).toBe('2026-01-01T00:00:00Z..2026-01-02T00:00:00Z')
  })
})

describe('parseTimestamp のコンテキスト', () => {
  test('ctx.now を省略すると呼び出したときの現在時刻', () => {
    const before = Date.now()
    const v = parseTimestamp('now', { offset: 'Z' })
    expect(v).toBeGreaterThanOrEqual(before)
    expect(v).toBeLessThanOrEqual(Date.now())
  })

  test('コンテキストの誤りは invalid_context (入力の文字列より先に検査する)', () => {
    const parse = safe(parseTimestamp)
    expectFailed(parse('now', { offset: '+9' }), 'invalid_context')
    expectFailed(parse('now', { now: Number.NaN }), 'invalid_context')
    expectFailed(parse('now', { min: '1h-' }), 'invalid_context')
    // 入力の文字列にも誤りがあっても、コンテキストの誤りを報告する
    expectFailed(parse('now+', { offset: '+9' }), 'invalid_context')
  })
})
