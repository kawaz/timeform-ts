// 仕様「解決時のオフセット」「起点を与えた演算の適用」、DESIGN「解決時のオフセットと演算の適用」
import { describe, expect, test } from 'bun:test'
import { apply, formatTimestamp, parseTimestamp, type ResolvedTimestamp, resolveTimestamp, type Result, safe } from '../src/index.ts'
import { ctx, expectError, expectFailed, NOW } from './helpers.ts'

const H = 3_600_000

describe('resolveTimestamp: 解決時のオフセット (仕様の例。コンテキストのオフセットは +09:00)', () => {
  const C = ctx({ offset: '+09:00' })
  // 式の中で最後にオフセットを使った箇所 (起点の日時・時刻だけの表記、T、/s 以外の切り捨て、暦の単位の加減算) のオフセット。
  // 書かれていなければコンテキストのオフセット
  test.each([
    ['2026-01-31T23:30+01:00', '+01:00'],
    ['2026-01-31T23:30+01:00+2h', '+01:00'], // 経過時間の加減算はオフセットを使わない
    ['2026-01-31T23:30+01:00/D', '+09:00'], // /D はコンテキストの +09:00 で計算した
    ['2026-01-31T23:30Z/D-08:00', '-08:00'],
    ['2026-01-31T23:30Z/s', 'Z'], // /s はオフセットを使わない
    ['13:00Z', 'Z'],
    ['now+1M-05:00', '-05:00'],
    ['nowT09:00+01:00', '+01:00'],
    ['now', '+09:00'],
    ['-2h', '+09:00'],
    ['@1700000000s', '+09:00'],
  ])('%s → %s', (input, offset) => {
    const r = resolveTimestamp(input, C)
    expect(r.offset).toBe(offset)
    // parse* と resolve* は同じ評価結果から値を返すので、値は常に一致する
    expect(r.timestamp).toBe(parseTimestamp(input, C))
  })
})

describe('apply', () => {
  const base = Date.parse('2026-01-31T22:30:00Z') // 2026-01-31T23:30+01:00

  test('base を now の位置に置いて、演算で始まる式を評価する (コンテキストの now は使わない)', () => {
    expect(apply(base, '+2h', ctx())).toBe(base + 2 * H)
    expect(formatTimestamp(apply(base, '/D', { now: 0, offset: '+01:00' }), '+01:00')).toBe('2026-01-31T00:00:00+01:00')
    expect(formatTimestamp(apply(base, 'T09:00', { offset: 'Z' }), 'Z')).toBe('2026-01-31T09:00:00Z')
    expect(formatTimestamp(apply(base, '+2M/M-1D', { offset: 'Z' }), 'Z')).toBe('2026-02-28T00:00:00Z')
  })

  test('入力のオフセットを引き継いで演算を続ける (DESIGN の例)', () => {
    const a = resolveTimestamp('2026-01-31T23:30+01:00', ctx({ offset: '+09:00' }))
    // 値と解決時のオフセットの組を渡すと、組のオフセットの暦で計算し、組を返す
    const b = apply(a, '+1M') // +01:00 の暦で 1 か月後
    expect(b.offset).toBe('+01:00')
    expect(formatTimestamp(b)).toBe('2026-02-28T23:30:00+01:00')
    // +2h ではオフセットが保たれ、+1M-08:00 や /DZ ではその演算のオフセットへ更新される
    expect(apply(b, '+2h').offset).toBe('+01:00')
    expect(apply(b, '+1M-08:00').offset).toBe('-08:00')
    expect(apply(b, '/DZ').offset).toBe('Z')
  })

  // 起点を書いた式・符号なしの期間・空文字列は base を使わない式や文法外の式なので syntax。
  // reason は apply 専用にし、案内文を apply の文脈に合わせる
  test.each(['now+1D', 'now', '2026-01-01+1D', '13:00', '@0s', '1h', '', 't13:00'])('%p は syntax (apply_requires_operation)', (expr) => {
    const e = expectError(() => apply(base, expr, ctx()), 'syntax', 0)
    expect(e.reason).toBe('apply_requires_operation')
    expect(e.input).toBe(expr)
  })

  test('演算で始まる式の中の誤りは、その式の理由コード', () => {
    expect(expectError(() => apply(base, '+1x', ctx()), 'syntax', 2).reason).toBe('missing_unit')
    expectError(() => apply(base, '+300000Y', ctx()), 'out_of_range')
  })

  test('base が NaN・Infinity・範囲外なら RangeError (呼び出し側プログラムの誤り)', () => {
    for (const b of [Number.NaN, Number.POSITIVE_INFINITY, 8.64e15, -62_135_596_800_001]) {
      expect(() => apply(b, '+1h', ctx())).toThrow(RangeError)
      expect(() => safe(apply)({ timestamp: b, offset: 'Z' }, '+1h', ctx())).toThrow(RangeError)
    }
  })

  test('ctx は全体を解決する (誤りは invalid_context。base の検査より先)', () => {
    expectFailed(safe(apply)(base, '+1h', { min: '1h', max: '2h' }), 'invalid_context')
    expectFailed(safe(apply)(Number.NaN, '+1h', { offset: 'x' }), 'invalid_context')
  })

  test('組を渡すと、ctx に offset や tz があっても組のオフセットで計算する (ctx は解決して検査する)', () => {
    const a: ResolvedTimestamp = { timestamp: Date.parse('2026-01-31T22:30:00Z'), offset: '+01:00' }
    expect(apply(a, '+1M', { offset: '+09:00' })).toEqual({ timestamp: Date.parse('2026-02-28T22:30:00Z'), offset: '+01:00' })
    expect(apply(a, '/D', { tz: 'Asia/Tokyo' })).toEqual({ timestamp: Date.parse('2026-01-30T23:00:00Z'), offset: '+01:00' })
    // number を起点に組が欲しい場合は、組を作って渡す
    expect(apply({ timestamp: a.timestamp, offset: '+09:00' }, '/D')).toEqual({ timestamp: Date.parse('2026-01-31T15:00:00Z'), offset: '+09:00' })
    expectFailed(safe(apply)(a, '+1h', { offset: 'x' }), 'invalid_context')
  })

  test('組の値やオフセットの誤りは RangeError (呼び出し側プログラムの誤り)', () => {
    expect(() => apply({ timestamp: Number.NaN, offset: 'Z' }, '+1h')).toThrow(RangeError)
    expect(() => apply({ timestamp: 0, offset: '+9' }, '+1h')).toThrow(RangeError)
    expect(() => apply({ timestamp: 0, offset: '' }, '+1h')).toThrow(RangeError)
  })

  test('safe(apply) は number と組のどちらも受け、戻り値は number か組', () => {
    // overload の最後の signature (number | ResolvedTimestamp を受ける) が safe の型推論に使われる。
    // 型エラーにならないことは just check (tsc) が確かめる
    const r1: Result<number | ResolvedTimestamp> = safe(apply)(0, '+1h', { offset: 'Z' })
    const r2: Result<number | ResolvedTimestamp> = safe(apply)({ timestamp: 0, offset: 'Z' }, '+1h')
    expect(r1).toEqual({ ok: true, value: 3_600_000, error: undefined })
    expect(r2).toEqual({ ok: true, value: { timestamp: 3_600_000, offset: 'Z' }, error: undefined })
    // apply を直接呼べば、引数の型から戻り値の型が決まる
    const n: number = apply(0, '+1h', { offset: 'Z' })
    const p: ResolvedTimestamp = apply({ timestamp: 0, offset: 'Z' }, '+1h')
    expect([n, p.timestamp]).toEqual([3_600_000, 3_600_000])
  })

  test('ctx を省略するとローカルオフセットで評価する', () => {
    expect(apply(NOW, '+1h')).toBe(NOW + H)
  })
})
