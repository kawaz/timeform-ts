// §3 文法、§4.2 日時の評価、§4.5「単体の日時」「演算の直後のオフセット」「角括弧の注記を書く場合」
import { describe, expect, test } from 'bun:test'
import { formatTimestamp, newParserContext, parseTimestamp, parseTimestampSafe } from '../src/ms/index.ts'
import { ctx, expectError, NOW, z } from './helpers.ts'

// now = 2026-11-30T15:20:45.5Z (月曜)、オフセット +00:00
const p = ctx()

function check(table: ReadonlyArray<readonly [string, string]>) {
  test.each(table)('%s → %s', (input, expected) => {
    expect(z(p.parseTimestamp(input))).toBe(expected)
  })
}

describe('§4.5 単体の日時 (基本の表記と演算)', () => {
  check([
    ['now', '2026-11-30T15:20:45.5Z'],
    ['now-1h30m', '2026-11-30T13:50:45.5Z'],
    ['-1h', '2026-11-30T14:20:45.5Z'],
    ['-1h+30m', '2026-11-30T14:50:45.5Z'],
    ['@1700000000s', '2023-11-14T22:13:20Z'],
    ['@0.0019s', '1970-01-01T00:00:00.0019Z'],
    ['@0.0000000019s', '1970-01-01T00:00:00.0000000019Z'],
    ['2026-01-01', '2026-01-01T00:00:00Z'],
    ['2026-01-01 10:00:00', '2026-01-01T10:00:00Z'],
    ['2026-01-01T10:00:00+09:00', '2026-01-01T01:00:00Z'],
    ['2026-01-01t10:00z', '2026-01-01T10:00:00Z'],
    ['2026-01-01T00:00:59.9995Z', '2026-01-01T00:00:59.9995Z'],
    ['2026/12/03', '2026-12-03T00:00:00Z'],
    ['2026-12/03', '2026-12-03T00:00:00Z'],
    ['2026-1-5', '2026-01-05T00:00:00Z'],
    ['2012/3-1', '2012-03-01T00:00:00Z'],
    ['26-1-5', '0026-01-05T00:00:00Z'],
    ['2026-01-01T10', '2026-01-01T10:00:00Z'],
    ['2026-01-05T9', '2026-01-05T09:00:00Z'],
    ['2026-01-05T0905', '2026-01-05T09:05:00Z'],
    ['20260101', '2026-01-01T00:00:00Z'],
    ['2026010109', '2026-01-01T09:00:00Z'],
    ['20260101T09:30', '2026-01-01T09:30:00Z'],
    ['20260101093345.222+0900', '2026-01-01T00:33:45.222Z'],
    ['1764101200', '1764-10-12T00:00:00Z'],
    ['2026-01-111', '2026-04-21T00:00:00Z'],
    ['2026-01-01T00:90', '2026-01-01T01:30:00Z'],
    ['2/5/2026', '0007-11-16T00:00:00Z'],
    ['12/3', '2026-12-03T00:00:00Z'],
    ['12-3', '2026-12-03T00:00:00Z'],
    ['12/3 10:00', '2026-12-03T10:00:00Z'],
    ['12/3T10:00', '2026-12-03T10:00:00Z'],
    ['12/3-1D', '2026-12-02T00:00:00Z'],
    ['12-3-1D', '2026-12-02T00:00:00Z'],
    ['13:00', '2026-11-30T13:00:00Z'],
    ['9:5', '2026-11-30T09:05:00Z'],
    ['00:00Z', '2026-11-30T00:00:00Z'],
    ['26:00', '2026-12-01T02:00:00Z'],
    ['13:00+1D', '2026-12-01T13:00:00Z'],
    ['13:00-1D', '2026-11-29T13:00:00Z'],
  ])

  test('-0.5ms は now − 500us (1ms より細かい値も書ける)', () => {
    expect(p.parseTimestamp('-0.5ms')).toBe(NOW - 0.5)
  })

  test.each([
    ['5m', '-5m'],
    ['1203', '12/3'],
    ['2700', '8・10・12・14 桁'],
    ['2026-01-05T915', '0915'],
  ])('%s はエラー (syntax。メッセージに %s)', (input, hint) => {
    const r = p.parseTimestampSafe(input)
    expectError(r, 'syntax')
    expect(r.error?.message).toContain(hint)
  })
})

describe('§4.5 単体の日時 (暦の単位・切り捨て・時刻の設定)', () => {
  check([
    ['2026-03-01-1D', '2026-02-28T00:00:00Z'],
    ['2026-01-31+1M', '2026-02-28T00:00:00Z'],
    ['2026-01-31+2M', '2026-03-31T00:00:00Z'],
    ['2026-01-31+1M+1M', '2026-03-28T00:00:00Z'],
    ['2026-03-31-1M', '2026-02-28T00:00:00Z'],
    ['2024-02-29+1Y', '2025-02-28T00:00:00Z'],
    ['2024-02-29+1Y1M', '2025-03-29T00:00:00Z'],
    ['2024-02-29+1Y+1M', '2025-03-28T00:00:00Z'],
    ['2026-01-31+1M1D', '2026-03-01T00:00:00Z'],
    ['now/s', '2026-11-30T15:20:45Z'],
    ['now/m', '2026-11-30T15:20:00Z'],
    ['now/h', '2026-11-30T15:00:00Z'],
    ['now/D', '2026-11-30T00:00:00Z'],
    ['now/M', '2026-11-01T00:00:00Z'],
    ['/M', '2026-11-01T00:00:00Z'],
    ['now/Y', '2026-01-01T00:00:00Z'],
    ['now/mon', '2026-11-30T00:00:00Z'],
    ['now/fri', '2026-11-27T00:00:00Z'],
    ['now/D+9h', '2026-11-30T09:00:00Z'],
    ['now-1d/D+16h30m', '2026-11-29T16:30:00Z'],
    ['now/M+1M-1D', '2026-11-30T00:00:00Z'],
    ['now/M+6D/fri+7D', '2026-11-13T00:00:00Z'],
    ['T13:00', '2026-11-30T13:00:00Z'],
    ['nowT13:00', '2026-11-30T13:00:00Z'],
    ['T9', '2026-11-30T09:00:00Z'],
    ['nowT9', '2026-11-30T09:00:00Z'],
    ['now-1DT13:00', '2026-11-29T13:00:00Z'],
    ['now-1DT9', '2026-11-29T09:00:00Z'],
    ['now-1DT13:00+2h', '2026-11-29T15:00:00Z'],
    ['now/MT09:00', '2026-11-01T09:00:00Z'],
    ['+2hT18:00', '2026-11-30T18:00:00Z'],
    ['+10hT18:00', '2026-12-01T18:00:00Z'],
    // 本文 (§4.2) の例
    ['-1DT13:00', '2026-11-29T13:00:00Z'],
    ['now-1DT25:00', '2026-11-30T01:00:00Z'],
    ['T9:5', '2026-11-30T09:05:00Z'],
    ['T0915', '2026-11-30T09:15:00Z'],
    ['T091530', '2026-11-30T09:15:30Z'],
    ['T13', '2026-11-30T13:00:00Z'],
    ['-1D/D', '2026-11-29T00:00:00Z'],
    ['+1M/M', '2026-12-01T00:00:00Z'],
    ['/M+1M', '2026-12-01T00:00:00Z'],
    ['-1M-1D', '2026-10-29T15:20:45.5Z'],
    ['-1DT9', '2026-11-29T09:00:00Z'],
    ['1/1T9', '2026-01-01T09:00:00Z'],
    ['now/sun', '2026-11-29T00:00:00Z'],
    ['now/tue', '2026-11-24T00:00:00Z'],
    ['now/wed', '2026-11-25T00:00:00Z'],
    ['now/thu', '2026-11-26T00:00:00Z'],
    ['now/sat', '2026-11-28T00:00:00Z'],
    ['-1M5D', '2026-10-25T15:20:45.5Z'],
    ['-1D1D1Y1Y1M+1Y', '2025-10-28T15:20:45.5Z'], // 項の中の順序と重複は問わない (−25M と −2D、続けて +1Y)
  ])

  test('now+1M12h はエラー (暦の単位と期間の単位を 1 つの項に混ぜない)', () => {
    const r = p.parseTimestampSafe('now+1M12h')
    expectError(r, 'syntax')
    expect(r.error?.message).toContain('+1M+12h')
  })

  test('-1M1D1D1Y1Y1M は −26M と −2D (§4.2)', () => {
    expect(z(parseTimestamp('2026-03-31-1M1D1D1Y1Y1M', { now: NOW, offset: 'Z' }))).toBe('2024-01-29T00:00:00Z')
  })

  test('T の後ろの 3 桁と 5 桁の時刻はエラー', () => {
    for (const s of ['T915', 'T91530', 'now-1DT915']) expectError(p.parseTimestampSafe(s), 'syntax')
  })
})

describe('§3.3 入力の判定と曖昧さの解消', () => {
  check([
    ['12/3-1.5h', '2026-12-02T22:30:00Z'], // 3 つ目の数字の小数部の直後が単位なので月日
    ['12/3-09:00', '2026-12-03T09:00:00Z'], // 月日をオフセット -09:00 で読む
    ['12/3-0900', '0014-08-17T00:00:00Z'], // 12 年 3 月 900 日
    ['2026-01-01T10:00-05:00', '2026-01-01T15:00:00Z'],
    ['2026-01-01T10:00-30m', '2026-01-01T09:30:00Z'],
    ['2026-01-01T10:00+0900', '2026-01-01T01:00:00Z'],
    ['2026-01-01T10:00+0900m', '2026-01-02T01:00:00Z'], // +0900m は 900 分
    ['now/D+0100D', '2027-03-10T00:00:00Z'], // +0100D は 100 暦日
    ['2026-01-01T09:30Z', '2026-01-01T09:30:00Z'], // 時刻とオフセットを持つ datetime
    ['2026-01-01ZT09:30', '2026-01-01T09:30:00Z'], // 日付 (Z) に時刻の設定
    ['20260101 0930', '2026-01-01T09:30:00Z'],
    ['202601010930', '2026-01-01T09:30:00Z'],
    ['20260101093045', '2026-01-01T09:30:45Z'],
    ['2026-01-01+09:00', '2025-12-31T15:00:00Z'],
    ['2026-01-01T09:18:59+09:18:59', '2026-01-01T00:00:00Z'],
    ['2026-01-01T09:18:59+091859', '2026-01-01T00:00:00Z'],
  ])

  test('最長一致 (1ms はミリ秒、/mon は月曜、/m は分、/sat は土曜、/s は秒)', () => {
    expect(p.parseTimestamp('now+1ms')).toBe(NOW + 1)
    expect(p.parseTimestamp('now+1m')).toBe(NOW + 60_000)
    expect(z(p.parseTimestamp('now/mon'))).toBe('2026-11-30T00:00:00Z')
    expect(z(p.parseTimestamp('now/m'))).toBe('2026-11-30T15:20:00Z')
    expect(z(p.parseTimestamp('now/sat'))).toBe('2026-11-28T00:00:00Z')
    expect(z(p.parseTimestamp('now/s'))).toBe('2026-11-30T15:20:45Z')
  })

  test('コロンなしのオフセットに数字が続けば加減算の項 (+09185 は単位がないのでエラー)', () => {
    expectError(p.parseTimestampSafe('2026-01-01T10:00+09185'), 'syntax')
    expectError(p.parseTimestampSafe('2026-01-01T10:00+0900.5'), 'syntax')
    expect(z(p.parseTimestamp('2026-01-01T10:00+0900.5m'))).toBe('2026-01-02T01:00:30Z')
  })

  test('時と分のそろっていないオフセット (+09) は書けない', () => {
    expectError(p.parseTimestampSafe('2026-01-01T10:00+09'), 'syntax')
    expectError(p.parseTimestampSafe('2026-01-01T10:00+9:00'), 'syntax')
  })

  test('01: のように分を欠いた時刻はエラー', () => {
    expectError(p.parseTimestampSafe('01:'), 'syntax')
    expectError(p.parseTimestampSafe('10:00:'), 'syntax')
  })

  test('小数秒は 14 桁の区切りなしの日時と、秒まである時刻の後ろにだけ書ける', () => {
    expectError(p.parseTimestampSafe('20260101.5'), 'syntax')
    expectError(p.parseTimestampSafe('2026-01-01T10:00.5'), 'syntax')
    expectError(p.parseTimestampSafe('2026010110.5'), 'syntax')
    expect(z(p.parseTimestamp('2026-01-01T100000.25'))).toBe('2026-01-01T10:00:00.25Z')
  })
})

describe('§2 字句', () => {
  test('空白は日付と時刻の間の 1 つだけ', () => {
    for (const s of [' now', 'now ', '2026-01-01  10:00', 'now - 1h', '2026-01-01 ', '12/3 ', '2026-01-01\t10:00']) {
      expectError(p.parseTimestampSafe(s), 'syntax')
    }
  })

  test('大文字と小文字を区別する', () => {
    for (const s of ['NOW', 'Now', 'now/d', 'now/y', 'now/Mon', 'nowt13:00', 't13:00', 'now+1H', '2026-01-01T10:00X']) {
      expectError(p.parseTimestampSafe(s), 'syntax')
    }
  })

  test('数字は ASCII の 0–9 だけ', () => {
    for (const s of ['２０２６-01-01', 'now+１h', '٢h']) expectError(p.parseTimestampSafe(s), 'syntax')
  })

  test('入力は 256 文字 (code point) まで', () => {
    const ok256 = `@${'0'.repeat(253)}ms`
    expect([...ok256].length).toBe(256)
    expect(p.parseTimestamp(ok256)).toBe(0)
    expectError(p.parseTimestampSafe(`@${'0'.repeat(254)}ms`), 'syntax', 256)
    // code point で数える (サロゲートペアは 1 文字)
    const emoji = `now/D[${'\u{1F600}'.repeat(249)}]`
    expect([...emoji].length).toBe(256)
    expect(emoji.length).toBeGreaterThan(256)
    expect(z(p.parseTimestamp(emoji))).toBe('2026-11-30T00:00:00Z')
    expectError(p.parseTimestampSafe(`now/D[${'\u{1F600}'.repeat(250)}]`), 'syntax')
  })

  test('today などの語は使えない (§4.2)', () => {
    const r = p.parseTimestampSafe('today')
    expectError(r, 'syntax')
    expect(r.error?.message).toContain('now/D')
  })
})

describe('§4.2 日時の各欄の値の扱い', () => {
  check([
    ['2026-04-31', '2026-05-01T00:00:00Z'],
    ['2026-02-30', '2026-03-02T00:00:00Z'],
    ['2026-01-01T26:00', '2026-01-02T02:00:00Z'],
    ['23:59:60', '2026-12-01T00:00:00Z'],
    ['0000-12-31T23:00:00-01:00', '0001-01-01T00:00:00Z'],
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
    expectError(p.parseTimestampSafe(input), 'invalid_datetime', index)
  })

  test('小数秒は最も近い number に変換する (§6: 書かれた秒の外に出ることがある)', () => {
    expect(z(p.parseTimestamp('2026-01-01T00:00:59.99999999Z'))).toBe('2026-01-01T00:01:00Z')
    expect(p.parseTimestamp('1970-01-01T00:00:00.0000000019Z')).toBe(0.0000019)
  })

  test('日時の範囲 (§6): 0001-01-01T00:00:00Z から 275760-09-13T00:00:00Z まで', () => {
    expect(p.parseTimestamp('0001-01-01T00:00:00Z')).toBe(-62_135_596_800_000)
    expect(p.parseTimestamp('275760-09-13T00:00:00Z')).toBe(8.64e15)
    expectError(p.parseTimestampSafe('0000-12-31T23:59:59.999Z'), 'out_of_range')
    expectError(p.parseTimestampSafe('0000-12-31'), 'out_of_range')
    expectError(p.parseTimestampSafe('275760-09-13T00:00:00.001Z'), 'out_of_range')
    expectError(p.parseTimestampSafe('99999999999999999999-01-01'), 'out_of_range')
    expectError(p.parseTimestampSafe('now+300000Y'), 'out_of_range', 3)
    expectError(p.parseTimestampSafe('@8640000000000001ms'), 'out_of_range', 0)
  })

  test('途中の値だけが範囲を出る式もエラーにする (§4.2 で実装が決める扱い)', () => {
    expectError(p.parseTimestampSafe('0001-01-01-1D+1D'), 'out_of_range', 10)
  })

  test('epoch の項は負にできない', () => {
    const r = p.parseTimestampSafe('@-86400s')
    expectError(r, 'syntax')
    expect(r.error?.message).toContain('@0s-86400s')
    expect(z(p.parseTimestamp('@0s-86400s'))).toBe('1969-12-31T00:00:00Z')
    expectError(p.parseTimestampSafe('@1D'), 'syntax')
    expectError(p.parseTimestampSafe('@1700000000'), 'syntax')
  })

  test('期間の項を続けて合計してから 1 回だけ変換する (§4.2)', () => {
    expect(p.parseTimestamp('@0s+0.4ns+0.4ns')).toBe(0.0000008)
    expect(p.parseTimestamp('@0s+1M+0.4ns+0.4ns')).toBe(2_678_400_000 + 0.0000008)
  })
})

describe('§4.2 演算のオフセット', () => {
  test('日付の加減算と切り捨ては、起点に書いたオフセットによらずコンテキストのオフセットで行う', () => {
    const q = ctx({ offset: '+09:00' })
    expect(q.parseTimestamp('2026-11-01T18:00Z/M')).toBe(q.parseTimestamp('2026-11-02T03:00+09:00/M'))
  })

  test('結果を変えないオフセットは syntax', () => {
    for (const [s, i] of [
      ['now+9h+09:00', 6],
      ['now/s+09:00', 5],
      ['now/sZ', 5],
      ['-1h+0900', 3],
    ] as const) {
      expectError(p.parseTimestampSafe(s), 'syntax', i)
    }
  })

  test('now や epoch の直後にはオフセットを書けない', () => {
    const r = p.parseTimestampSafe('now+09:00')
    expectError(r, 'syntax', 3)
    expect(r.error?.message).toContain('now+1M+09:00')
    expectError(p.parseTimestampSafe('@0s+09:00'), 'syntax')
    expectError(p.parseTimestampSafe('nowZ'), 'syntax')
    expectError(p.parseTimestampSafe('now[Europe/Berlin]'), 'syntax')
  })

  test('オフセットは 1 か所に 1 つだけ', () => {
    expectError(p.parseTimestampSafe('2026-01-01T10:00+09:00+09:00'), 'syntax')
    expectError(p.parseTimestampSafe('now+1M+09:00Z'), 'syntax')
  })
})

describe('§4.5 演算の直後のオフセット (コンテキストのオフセット +09:00)', () => {
  const q = ctx({ offset: '+09:00' })
  test.each([
    ['2026-10-31T20:00/M', '2026-10-01T00:00:00+09:00', '+09:00'],
    ['2026-10-31T20:00Z/M', '2026-11-01T00:00:00+09:00', '+09:00'],
    ['2026-10-31T20:00Z/MZ', '2026-10-01T00:00:00Z', 'Z'],
    ['2026-10-31T20:00Z/M-08:00', '2026-10-01T00:00:00-08:00', '-08:00'],
    ['2026-01-31T20:00Z+1M', '2026-03-01T05:00:00+09:00', '+09:00'],
    ['2026-01-31T20:00Z+1MZ', '2026-02-28T20:00:00Z', 'Z'],
    ['+1M-08:00', '2026-12-30T07:20:45.5-08:00', '-08:00'],
    ['/D+01:00', '2026-11-30T00:00:00+01:00', '+01:00'],
    ['now/D+01:00', '2026-11-30T00:00:00+01:00', '+01:00'],
    ['nowT13:00Z', '2026-11-30T13:00:00Z', 'Z'],
    ['nowT13:00+01:00', '2026-11-30T13:00:00+01:00', '+01:00'],
    ['now-1DT13:00Z', '2026-11-29T13:00:00Z', 'Z'], // -1D は +09:00 で計算 (12-01 00:20 → 11-30 00:20+09:00 = 11-29 15:20Z)、その時点の UTC の日付の 13:00Z
    ['now-1DZT13:00Z', '2026-11-29T13:00:00Z', 'Z'],
    ['00:00+01:00', '2026-11-30T00:00:00+01:00', '+01:00'],
    ['now+1M+09:00', '2026-12-31T15:20:45.5Z', 'Z'],
  ])('%s → %s', (input, expected, offset) => {
    expect(formatTimestamp(q.parseTimestamp(input), offset)).toBe(expected)
  })

  test('now/s+09:00 と now+9h+09:00 はエラー', () => {
    expectError(q.parseTimestampSafe('now+9h+09:00'), 'syntax')
    expectError(q.parseTimestampSafe('now/s+09:00'), 'syntax')
  })

  test('オフセットを書かない日時はコンテキストのオフセットで読む', () => {
    expect(z(q.parseTimestamp('2026-01-01'))).toBe('2025-12-31T15:00:00Z')
    expect(z(q.parseTimestamp('now/D'))).toBe('2026-11-30T15:00:00Z')
    // 年を省いた月日は、書かれたオフセットで見た now の年
    const ny = newParserContext({ now: Date.parse('2026-12-31T20:00:00Z'), offset: '+09:00' })
    expect(z(ny.parseTimestamp('1/5'))).toBe('2027-01-04T15:00:00Z')
    expect(z(ny.parseTimestamp('1/5Z'))).toBe('2026-01-05T00:00:00Z')
  })
})

describe('§4.5 角括弧の注記を書く場合 (コンテキストのオフセット +00:00、now = 2026-10-25T12:00Z)', () => {
  const q = newParserContext({ now: Date.parse('2026-10-25T12:00:00Z'), offset: '+00:00' })
  test.each([
    ['2026-03-29T09:00+02:00[Europe/Berlin]', '2026-03-29T07:00:00Z'],
    ['2026-01-01T10:00+09:00[+09:00]', '2026-01-01T01:00:00Z'],
    ['2026-10-25T02:30+01:00[!Europe/Berlin][u-ca=japanese]', '2026-10-25T01:30:00Z'],
    ['2026-03-29T09:00[America/New_York]', '2026-03-29T09:00:00Z'],
    ['13:00Z[Europe/Berlin]', '2026-10-25T13:00:00Z'],
    ['now/D[Europe/Berlin]', '2026-10-25T00:00:00Z'],
    ['now/D+01:00[Europe/Berlin]', '2026-10-24T23:00:00Z'],
    ['now+2h[Europe/Berlin]', '2026-10-25T14:00:00Z'],
    ['nowT09:00[x]', '2026-10-25T09:00:00Z'],
    ['now/s[x]', '2026-10-25T12:00:00Z'],
    ['2026-01-01[a b]', '2026-01-01T00:00:00Z'],
  ])('%s → %s', (input, expected) => {
    expect(z(q.parseTimestamp(input))).toBe(expected)
  })

  test('注記の中には [ ] , を書けず、空の [] も書けない', () => {
    for (const s of ['now/D[]', 'now/D[a,b]', 'now/D[a[b]', 'now/D[abc', 'now/D]']) expectError(q.parseTimestampSafe(s), 'syntax')
  })

  test('注記はオフセットの後ろに書く', () => {
    expectError(q.parseTimestampSafe('now/D[Europe/Berlin]+01:00'), 'syntax')
  })
})

describe('§6 のショートハンド', () => {
  test('parseTimestamp(s, init)', () => {
    expect(z(parseTimestamp('now/D', { now: NOW, offset: 'Z' }))).toBe('2026-11-30T00:00:00Z')
  })

  test('init.now を省略すると呼び出したときの現在時刻', () => {
    const before = Date.now()
    const v = parseTimestamp('now', { offset: 'Z' })
    expect(v).toBeGreaterThanOrEqual(before)
    expect(v).toBeLessThanOrEqual(Date.now())
  })

  test('Safe 版は init の誤りも Result で返す', () => {
    expectError(parseTimestampSafe('now', { offset: '+9' }), 'invalid_context')
    expectError(parseTimestampSafe('now', { now: Number.NaN }), 'invalid_number')
    expectError(parseTimestampSafe('now', { min: '1h-' }), 'invalid_context')
  })
})
