// 仕様「エラー分類」、DESIGN「エラー」(TimeformError の kind・reason・input・index、explainError、setErrorExplainer、safe)
import { afterEach, describe, expect, test } from 'bun:test'
import {
  explainError,
  formatTimestamp,
  parseDuration,
  parseTimeRange,
  parseTimestamp,
  resolveContext,
  safe,
  setErrorExplainer,
  TimeformError,
} from '../src/index.ts'
import { ctx, expectError, expectFailed, NOW } from './helpers.ts'

const C = ctx()
const ts = (s: string) => parseTimestamp(s, C)

describe('エラー分類: 各分類', () => {
  test('syntax: 文法に合わない・256 文字を超える・結果を変えないオフセット・案内のための綴り', () => {
    expectError(() => ts('now+'), 'syntax')
    expectError(() => ts(`now${'+1h'.repeat(86)}`), 'syntax')
    expectError(() => ts('now+9h+09:00'), 'syntax')
    expectError(() => parseDuration('1msec'), 'syntax')
    expectError(() => ts('now/W'), 'syntax')
  })

  test('invalid_datetime: 月の 0 / 13、日の 0、オフセットの時・分・秒', () => {
    expectError(() => ts('2026-0-1'), 'invalid_datetime')
    expectError(() => ts('2026-13-1'), 'invalid_datetime')
    expectError(() => ts('2026-1-0'), 'invalid_datetime')
    expectError(() => ts('2026-01-01T00:00+24:00'), 'invalid_datetime')
    expectError(() => ts('2026-01-01T00:00+2360'), 'invalid_datetime')
    expectError(() => ts('2026-01-01T00:00+235960'), 'invalid_datetime')
  })

  test('out_of_range: 値が実装の範囲を超える', () => {
    expectError(() => ts('0000-01-01'), 'out_of_range')
    expectError(() => parseDuration('99999999999999999999h'), 'out_of_range')
  })

  test('missing_sign / range_without_anchor / clock_mismatch', () => {
    expectError(() => parseTimeRange('1M/M..', C), 'missing_sign')
    expectError(() => parseTimeRange('1M..2h', C), 'range_without_anchor')
    expectError(() => parseTimeRange('2026-01-01T10:00Z..18:00+01:00', C), 'clock_mismatch')
  })

  test('invalid_context: コンテキストの誤り (式の構文の誤りも含む)。reason は式そのものの理由コードを保つ', () => {
    const resolve = safe(resolveContext)
    expect(expectFailed(resolve({ offset: '+9' }), 'invalid_context', 0).reason).toBe('invalid_context_offset')
    expectFailed(resolve({ offset: '+24:00' }), 'invalid_context')
    expect(expectFailed(resolve({ min: 'now+' }), 'invalid_context', 4).reason).toBe('missing_term')
    expect(expectFailed(resolve({ min: '1h-1m' }), 'invalid_context').reason).toBe('missing_sign')
    expect(expectFailed(resolve({ min: '1h', max: '2h' }), 'invalid_context').reason).toBe('range_without_anchor')
    expect(expectFailed(resolve({ min: '2026-13-01' }), 'invalid_context').reason).toBe('invalid_month')
    expect(expectFailed(resolve({ now: NOW, offset: 'Z', min: '2026-01-01T10:00+01:00', max: '18:00' }), 'invalid_context').reason).toBe('clock_mismatch')
  })

  test('invalid_context: number・Date の NaN・Infinity・範囲外・不正な Date (input は String(値)、index は 0)', () => {
    const resolve = safe(resolveContext)
    for (const now of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 8.64e15 - 86_400_000 + 1, -62_135_596_800_001]) {
      const e = expectFailed(resolve({ now, offset: 'Z' }), 'invalid_context', 0)
      expect(e.reason).toBe('invalid_context_value')
      expect(e.input).toBe(String(now))
    }
    expect(expectFailed(resolve({ now: new Date(Number.NaN) }), 'invalid_context', 0).input).toBe('Invalid Date')
    expectFailed(resolve({ min: Number.NaN }), 'invalid_context', 0)
    expectFailed(resolve({ max: new Date(9e15) }), 'invalid_context', 0)
  })
})

describe('エラー分類: 複数の分類が当てはまる入力', () => {
  // どれを報告するかは実装が決める (仕様「エラー分類」)。当てはまる分類のどれか 1 つを TimeformError で報告することだけを確かめる
  test.each([
    ['2h-15m..now+', ['syntax', 'missing_sign']],
    ['2026-13-01..now+', ['syntax', 'invalid_datetime']],
    ['1h..2h+', ['syntax', 'range_without_anchor']],
    ['2026-13-01..2h-15m', ['missing_sign', 'invalid_datetime']],
    ['1M+25:00..2h', ['range_without_anchor', 'invalid_datetime']],
    ['2026-13-01..2026-00-01', ['invalid_datetime']],
    ['300000-01-01..2026-13-01', ['out_of_range', 'invalid_datetime']],
    ['2026-01-01T00:00+24:00..300000-01-01', ['invalid_datetime', 'out_of_range']],
    ['now+300000Y+24:00..', ['out_of_range', 'invalid_datetime']],
    ['1M+25:00..2026-13-01', ['invalid_datetime']],
    ['99999999999999999999h..2026-13-01', ['out_of_range', 'invalid_datetime']],
    ['2026-01-01T23:00+09:00..27:00+24:00', ['invalid_datetime', 'clock_mismatch']],
    ['2026-01-01T23:00+09:00..27:00+300000Y', ['out_of_range', 'clock_mismatch']],
  ] as const)('%s → %p のどれか', (input, kinds) => {
    const r = safe(parseTimeRange)(input, C)
    if (r.ok) throw new Error(`エラーを期待したが成功した: ${input}`)
    expect<readonly string[]>(kinds).toContain(r.error.kind)
  })
})

describe('TimeformError の input と index', () => {
  test('input は失敗した文字列そのもの、index は UTF-16 の code unit で 0 始まり', () => {
    expect(expectError(() => ts('now/D[\u{1F600}]+1X'), 'syntax', 11).input).toBe('now/D[\u{1F600}]+1X')
  })

  test('parseTimeRange: range_without_anchor は .. の位置、missing_sign と clock_mismatch は該当する端点の先頭', () => {
    expect(expectError(() => parseTimeRange('1h..2h', C), 'range_without_anchor', 2).input).toBe('1h..2h')
    expectError(() => parseTimeRange('now..1h-1m', C), 'missing_sign', 5)
    expectError(() => parseTimeRange('2026-01-01T10:00Z..18:00', ctx({ offset: '+09:00' })), 'clock_mismatch', 19) // 右の端点が時刻だけの表記
  })

  test('コンテキストの式の誤りは、input が誤りのあったプロパティの値で、index はその中の位置', () => {
    const e = expectError(() => resolveContext({ now: NOW, min: 'now+x' }), 'invalid_context', 4)
    expect(e.input).toBe('now+x')
    expect(expectError(() => resolveContext({ now: '2026-13-01' }), 'invalid_context', 5).input).toBe('2026-13-01')
    // 定義域の Duration どうしは上端の式の先頭
    expect(expectError(() => resolveContext({ min: '1h', max: '2h' }), 'invalid_context', 0).input).toBe('2h')
  })

  test('TimeformError は Error のサブクラスで、kind・reason・input・index を持つ', () => {
    const e = expectError(() => ts('x'), 'syntax', 0)
    expect(e).toBeInstanceOf(Error)
    expect(e.name).toBe('TimeformError')
    expect(e.reason).toBe('unknown_word')
    expect(e.input).toBe('x')
  })
})

describe('safe', () => {
  test('TimeformError を失敗の Result にし、成功は値の Result にする', () => {
    const parse = safe(parseDuration)
    expect(parse('1h')).toEqual({ ok: true, value: 3_600_000, error: undefined })
    const r = parse('1x')
    expect(r.ok).toBe(false)
    expect(r.value).toBeUndefined()
    expect(r.error).toBeInstanceOf(TimeformError)
    expect(parse('x').value ?? 42).toBe(42)
  })

  test('省略できる引数もそのまま渡せる', () => {
    expect(safe(parseTimestamp)('now', C)).toEqual({ ok: true, value: NOW, error: undefined })
    expect(safe(parseTimestamp)('now').ok).toBe(true)
  })

  test('TimeformError 以外の例外 (呼び出し側プログラムの誤りの RangeError など) はそのまま throw する', () => {
    expect(() => safe(formatTimestamp)(Number.NaN, 'Z')).toThrow(RangeError)
    const boom = safe((): number => {
      throw new TypeError('boom')
    })
    expect(() => boom()).toThrow(TypeError)
  })
})

describe('explainError (原因と対処法の英語の文)', () => {
  // 案内文に、正しい書き方が含まれる
  test.each([
    ['duration', '500msec', '500ms'],
    ['duration', '1millis', '1ms'],
    ['duration', '-1h', '0h-1h'],
    ['duration', '1M', '-1M'],
    ['duration', '1d/D', '-1d/D'],
    ['timestamp', 'today', 'now/D'],
    ['timestamp', 'yesterday', 'now-1D/D'],
    ['timestamp', 'tomorrow', 'now+1D/D'],
    ['timestamp', '@-86400s', '@0s-86400s'],
    ['timestamp', 'now/d', '/D'],
    ['timestamp', 'now/y', '/Y'],
    ['timestamp', 'now/W', '/mon'],
    ['timestamp', 'now/w', '/sun'],
    ['timestamp', 'now+09:00', 'now+1M+09:00'],
    ['timestamp', '@1700000000', '@1700000000s'],
  ] as const)('%s %s の案内文に %s', (kind, input, hint) => {
    const e = expectError(() => (kind === 'duration' ? parseDuration(input) : ts(input)), 'syntax')
    expect(explainError(e)).toContain(hint)
  })

  test('コンテキストの値の誤りには、どの値の誤りかを前に付ける', () => {
    const e = expectError(() => resolveContext({ min: '2026-13-01' }), 'invalid_context')
    expect(explainError(e)).toBe("Invalid context value '2026-13-01': Write the month as 1-12.")
  })
})

describe('message の既定と setErrorExplainer', () => {
  afterEach(() => setErrorExplainer(undefined))

  test('既定の message は kind と位置だけの短い英語', () => {
    expect(expectError(() => parseDuration('500msec'), 'syntax').message).toBe('syntax error at 3: 500msec')
  })

  // input は先頭 40 文字 (code point) までを入れ、それより長ければ … を付けて切る。
  // 長さの上限 (256 文字) を超えた入力のエラーで message が際限なく長くならないようにするため。e.input は切らない
  test('既定の message の input は先頭 40 文字までで、長ければ … を付けて切る', () => {
    const s40 = `${'1'.repeat(39)}x`
    expect(expectError(() => parseDuration(s40), 'syntax').message).toBe(`syntax error at 39: ${s40}`)
    const s41 = `${s40}y`
    const e41 = expectError(() => parseDuration(s41), 'syntax')
    expect(e41.message).toBe(`syntax error at 39: ${s40}…`)
    expect(e41.input).toBe(s41)
    // 上限を超えた長い入力も message は短いまま
    const long = `@${'0'.repeat(10000)}ms`
    const e = expectError(() => parseTimestamp(long, C), 'syntax', 256)
    expect(e.message).toBe(`syntax error at 256: @${'0'.repeat(39)}…`)
    expect(e.input).toBe(long)
    // code point で数える (サロゲートペアを途中で切らない)
    const emoji = `now/D[${'\u{1F600}'.repeat(40)}`
    expect(expectError(() => parseTimestamp(emoji, C), 'syntax').message).toEndWith(`now/D[${'\u{1F600}'.repeat(34)}…`)
  })

  test('setErrorExplainer(explainError) を呼ぶと、以降に生成される TimeformError の message が案内文になる', () => {
    const before = expectError(() => parseDuration('500msec'), 'syntax')
    setErrorExplainer(explainError)
    const after = expectError(() => parseDuration('500msec'), 'syntax')
    expect(after.message).toBe(explainError(after))
    expect(after.message).toContain('500ms')
    // 生成済みのエラーの message は変わらない
    expect(before.message).toBe('syntax error at 3: 500msec')
  })

  test('独自の関数も渡せ、undefined で既定に戻る', () => {
    setErrorExplainer((e) => `${e.reason}@${e.index}`)
    expect(expectError(() => parseDuration('500msec'), 'syntax').message).toBe('misspelled_unit@3')
    setErrorExplainer(undefined)
    expect(expectError(() => parseDuration('500msec'), 'syntax').message).toBe('syntax error at 3: 500msec')
  })
})
