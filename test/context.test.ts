// 仕様「コンテキスト」「コンテキスト文字列」、DESIGN「コンテキスト」「コンテキスト文字列」
import { describe, expect, test } from 'bun:test'
import {
  type Context,
  formatContextString,
  parseContextString,
  parseTimeRange,
  parseTimestamp,
  readContextEnv,
  resolveContext,
  safe,
} from '../src/index.ts'
import { ctx, expectError, expectFailed, NOW, range, z } from './helpers.ts'

const DAY = 86_400_000

describe('resolveContext', () => {
  test('now を ms に、offset を仕様「日時の出力」の形に固定する', () => {
    expect(resolveContext({ now: NOW, offset: '+0900' })).toEqual({ now: NOW, offset: '+09:00' })
    expect(resolveContext({ now: NOW, offset: 'z' }).offset).toBe('Z')
    expect(resolveContext({ now: NOW, offset: '-00:00' }).offset).toBe('Z')
    expect(resolveContext({ now: NOW, offset: '+091859' }).offset).toBe('+09:18:59')
    expect(resolveContext({ now: NOW, offset: '-09:18:59' }).offset).toBe('-09:18:59')
  })

  test('now を省略すると解決した時点の現在時刻', () => {
    const before = Date.now()
    const rc = resolveContext({ offset: 'Z' })
    expect(rc.now).toBeGreaterThanOrEqual(before)
    expect(rc.now).toBeLessThanOrEqual(Date.now())
    expect(resolveContext().now).toBeGreaterThanOrEqual(before)
  })

  test('now は小数を含む ms でも、Date でもよい', () => {
    expect(z(parseTimestamp('now', { now: 1_767_225_659_999.5, offset: 'Z' }))).toBe('2026-01-01T00:00:59.9995Z')
    expect(resolveContext({ now: new Date(NOW), offset: 'Z' }).now).toBe(NOW)
  })

  test('now の式は、実際の現在時刻と確定したオフセットで解決する (仕様「読み込み」の評価順)', () => {
    const before = Date.now()
    const v = resolveContext({ now: '-1d', offset: 'Z' }).now
    expect(v).toBeGreaterThanOrEqual(before - DAY)
    expect(v).toBeLessThanOrEqual(Date.now() - DAY)
    // now/D は +09:00 での今日の 00:00 (offset を先に確定する)
    const d = resolveContext({ now: 'now/D', offset: '+09:00' }).now
    expect((d + 9 * 3_600_000) % DAY).toBe(0)
    expect(resolveContext({ now: '2026-01-01', offset: '+09:00' }).now).toBe(Date.parse('2025-12-31T15:00:00Z'))
  })

  test('解決の順は offset → now → min / max (先に見つけた誤りを報告する)', () => {
    expect(expectError(() => resolveContext({ offset: 'x', now: 'now+', min: '1h-' }), 'invalid_context').reason).toBe('invalid_context_offset')
    expect(expectError(() => resolveContext({ now: 'now+', min: '1h-' }), 'invalid_context').input).toBe('now+')
    expect(expectError(() => resolveContext({ now: NOW, min: '1h-' }), 'invalid_context').input).toBe('1h-')
  })

  // 仕様「コンテキスト」: 定義の項目を省略するときは値がないことを表す形 (JS では undefined) を使い、空文字列は省略にならず
  // 式としてエラーになる。仕様「字句」: コンテキストの定義の項目でも空文字列はエラー (変数が空に展開された事故を省略と取り違えないため)
  test('省略は undefined。空文字列は省略と同じに扱わず invalid_context (reason は式そのものの理由コード)', () => {
    expect(resolveContext({ now: NOW, offset: undefined, min: undefined, max: undefined })).toEqual({ now: NOW, offset: resolveContext({ now: NOW }).offset })
    // exactOptionalPropertyTypes が有効でも undefined を書ける
    const env: Record<string, string | undefined> = {}
    expect(resolveContext({ now: NOW, offset: env['OFFSET'] }).now).toBe(NOW)
    expect(expectError(() => resolveContext({ now: '' }), 'invalid_context', 0).reason).toBe('empty_timestamp')
    expect(expectError(() => resolveContext({ now: NOW, offset: '' }), 'invalid_context', 0).reason).toBe('invalid_context_offset')
    expect(expectError(() => resolveContext({ now: NOW, min: '' }), 'invalid_context', 0).reason).toBe('empty_endpoint')
    expect(expectError(() => resolveContext({ now: NOW, max: '' }), 'invalid_context', 0).reason).toBe('empty_endpoint')
  })

  test('min / max は書かれたまま持ち (値で渡したものも値のまま)、解決した定義域は持たない', () => {
    const rc = resolveContext(ctx({ min: '30d', max: 'now' }))
    expect(rc).toEqual({ now: NOW, offset: 'Z', min: '30d', max: 'now' })
    expect(range(parseTimeRange('..', rc))).toBe('[2026-10-31T15:20:45.5Z, 2026-11-30T15:20:45.5Z)')
    const at = new Date(0)
    expect(resolveContext(ctx({ min: at, max: 0 }))).toEqual({ now: NOW, offset: 'Z', min: at, max: 0 })
  })

  test('定義域の式の誤りは invalid_context (input は書かれた式、index はその中の位置)', () => {
    expect(expectError(() => resolveContext(ctx({ min: 'now+x' })), 'invalid_context', 4).input).toBe('now+x')
    expectError(() => resolveContext(ctx({ max: '..' })), 'invalid_context')
  })

  test('ResolvedContext は Context に代入でき、どの関数にもそのまま渡せる', () => {
    const rc = resolveContext(ctx({ max: 'now' }))
    const c: Context = rc
    expect(parseTimestamp('now', c)).toBe(NOW)
    // 解決済みのものをもう一度解決しても同じ
    expect(resolveContext(c)).toEqual(rc)
  })
})

describe('{ ...resolved, now } で now だけを差し替える', () => {
  // min / max を式のまま持つので、新しい now で定義域が解決し直される (コンテキスト文字列に ,now= を足すのと同じ)
  test('定義域は新しい now に追従し、オフセットは変わらない', () => {
    const rc = resolveContext({ now: NOW, offset: '+09:00', min: '1d', max: 'now' })
    const next = { ...rc, now: NOW + DAY }
    expect(parseTimeRange('..', next)).toEqual({ since: NOW, until: NOW + DAY })
    expect(resolveContext(next).offset).toBe('+09:00')
    expect(rc.now).toBe(NOW) // 元の値は変わらない
  })

  test('NaN・Infinity・範囲外の now は invalid_context', () => {
    const rc = resolveContext(ctx())
    for (const now of [Number.NaN, Number.POSITIVE_INFINITY, 9e15]) expectError(() => parseTimestamp('now', { ...rc, now }), 'invalid_context', 0)
  })

  test('新しい now で定義域を解決できない場合は invalid_context', () => {
    const rc = resolveContext(ctx({ min: '-1000Y' }))
    expectError(() => parseTimeRange('..', { ...rc, now: -62_135_596_800_000 + 1 }), 'invalid_context')
  })
})

describe('parseContextString: コンテキスト文字列の分け方', () => {
  const base: Context = { now: NOW, offset: '+01:00', min: '30d', max: 'now' }

  test('仕様の例を読む (now・min・max は式の文字列のまま)', () => {
    const c = parseContextString('now=2026-12-01T07:27:32.128+09:00,offset=+09:00,tz=+09:00,min=,max=now')
    expect(c).toEqual({ now: '2026-12-01T07:27:32.128+09:00', offset: '+09:00', min: undefined, max: 'now' })
    expect(z(resolveContext(c).now)).toBe('2026-11-30T22:27:32.128Z')
  })

  // 固定のオフセットとして読めない tz はタイムゾーン名として扱い、offset があれば offset を使う (仕様「読み込み」の表)
  test('直後にキーと = が続かない , は値の一部 (tz=EST5EDT,M3.2.0,M11.1.0 は 1 つの要素)', () => {
    expect(parseContextString('offset=-05:00,tz=EST5EDT,M3.2.0,M11.1.0,max=now')).toEqual({ offset: '-05:00', max: 'now' })
  })

  test('値は最初の = で分ける (角括弧の注記の中の = を含められる)', () => {
    expect(parseContextString('offset=Z,max=now/D[u-ca=japanese]', { now: NOW }).max).toBe('now/D[u-ca=japanese]')
  })

  test('未定義のキーの要素と = を含まない要素は読み捨てる', () => {
    expect(parseContextString('bar,foo=1,offset=Z,baz=2', {})).toEqual({ offset: 'Z' })
    // tz_enabled は定義されたキーではないので、値を検査せずに読み捨てる (仕様の 6 章のキーの表に tz_enabled が無い)
    expect(parseContextString('offset=Z,tz_enabled=yes', {})).toEqual({ offset: 'Z' })
    expect(parseContextString('tz_enabled=true', { offset: '+01:00' })).toEqual({ offset: '+01:00' })
    // 先頭以外の = を含まない部分は、直前の要素の値の一部になる
    expect(parseContextString('min=a,b,max=now', {})).toEqual({ min: 'a,b', max: 'now' })
    // offset の値が Z,bar になるので、resolveContext で invalid_context
    expect(parseContextString('offset=Z,bar', {})).toEqual({ offset: 'Z,bar' })
    expectError(() => resolveContext(parseContextString('offset=Z,bar', {})), 'invalid_context')
  })

  test('同じキーは後に書いたものを使う', () => {
    expect(parseContextString('offset=+09:00,offset=+01:00').offset).toBe('+01:00')
  })

  test('書かれていないキーは base を残す', () => {
    expect(parseContextString('max=-1d', base)).toEqual({ ...base, max: '-1d' })
  })

  test('空の値は「省略した場合」を明示して base を上書きする', () => {
    expect(parseContextString('now=', base).now).toBeUndefined()
    expect(parseContextString('min=', base).min).toBeUndefined()
    expect(parseContextString('max=', base).max).toBeUndefined()
    expect(parseContextString('offset=', base).offset).toBeUndefined()
  })

  // 仕様「キーと上書きの規則」: offset と tz は 1 組の設定として上書きし、文字列にどちらか一方でもあれば、
  // 書いていない方は空として扱い既定の定義から引き継がない (tz= だけでも 1 組の上書きが起きる)
  test('offset と tz は 1 組の設定として上書きする (どちらか一方を書けば base の offset を引き継がない)', () => {
    expect(parseContextString('offset=+09:00', base).offset).toBe('+09:00')
    expect(parseContextString('tz=', base).offset).toBeUndefined()
    expect(parseContextString('offset=', base).offset).toBeUndefined()
    expect(parseContextString('tz=+09:00', base).offset).toBe('+09:00')
    expect(parseContextString('now=', base).offset).toBe('+01:00')
  })

  test('空の文字列は base をそのまま使う', () => {
    expect(parseContextString('', base)).toEqual(base)
    expect(parseContextString('')).toEqual({})
  })

  // 仕様「読み込み」の tz × offset の表。tz は計算に使った時計 (固定のオフセットかタイムゾーン名)
  describe('tz と offset の組 (仕様「読み込み」の表)', () => {
    test('tz が固定のオフセット: offset があれば照合して offset を使い (書き方が違っても同じオフセットなら一致)、無ければ tz のオフセット', () => {
      expect(parseContextString('offset=+09:00,tz=+09:00').offset).toBe('+09:00')
      expect(parseContextString('offset=Z,tz=+00:00').offset).toBe('Z')
      expect(parseContextString('offset=+0900,tz=+09:00:00').offset).toBe('+0900')
      expect(parseContextString('tz=+09:18:59').offset).toBe('+09:18:59')
      expect(parseContextString('offset=,tz=-05:00').offset).toBe('-05:00')
      expect(parseContextString('tz=z').offset).toBe('z')
    })

    test('tz が固定のオフセットで offset と違えば invalid_context (input は文字列全体、index は tz の値の位置)', () => {
      const s = 'offset=+01:00,tz=+02:00'
      const e = expectFailed(safe(parseContextString)(s), 'invalid_context', 17)
      expect(e.input).toBe(s)
      expect(e.reason).toBe('context_tz_mismatch')
      // 仕様「キーと上書きの規則」: offset だけを書くと前に書かれた tz が残り、値が食い違えばエラー。,offset= (空) なら tz のオフセット
      expectFailed(safe(parseContextString)('offset=+09:00,tz=+09:00,offset=+01:00'), 'invalid_context')
      expect(parseContextString('offset=+09:00,tz=+09:00,offset=').offset).toBe('+09:00')
      // 時計を変えるときは両方を書く。ローカルのオフセットに戻すなら ,offset=,tz=
      expect(parseContextString('offset=+09:00,tz=+09:00,offset=+01:00,tz=+01:00').offset).toBe('+01:00')
      expect(parseContextString('offset=+09:00,tz=+09:00,offset=,tz=', base).offset).toBeUndefined()
    })

    // 仕様「読み込み」: + か - で始まる tz の値と Z / z は固定のオフセットとして読み、オフセットとして正しくなければ invalid_context
    test('+ か - で始まる tz がオフセットとして正しくなければ、offset があっても invalid_context', () => {
      const s = 'offset=+09:00,tz=+25:00'
      const e = expectFailed(safe(parseContextString)(s), 'invalid_context', 17)
      expect(e.input).toBe(s)
      expect(e.reason).toBe('invalid_context_offset')
      expectFailed(safe(parseContextString)('tz=+25:00'), 'invalid_context', 3)
      expectFailed(safe(parseContextString)('offset=Z,tz=-0900x'), 'invalid_context', 12)
    })

    test('tz がタイムゾーン名: 規則は使わず offset で計算する。offset が無ければ invalid_context (この実装は名前のオフセットを調べない)', () => {
      expect(parseContextString('offset=+01:00,tz=Europe/Berlin').offset).toBe('+01:00')
      // 名前のオフセットを調べないので、名前と食い違う offset もそのまま使う
      expect(parseContextString('offset=+05:00,tz=Europe/Berlin').offset).toBe('+05:00')
      // 固定のオフセットとして読めない値 (POSIX の TZ の書式、綴りの誤り) もタイムゾーン名として扱う
      expect(parseContextString('offset=Z,tz=!!not a zone [x]').offset).toBe('Z')
      const s = 'now=2026-11-30T15:20:45.5Z,tz=Europe/Berlin'
      const e = expectFailed(safe(parseContextString)(s), 'invalid_context', 30)
      expect(e.input).toBe(s)
      expect(e.reason).toBe('context_tz_without_offset')
      expectFailed(safe(parseContextString)('offset=,tz=Asia/Tokyo'), 'invalid_context')
    })

    test('tz が空か無ければ offset を使い、offset も無ければ省略 (実行環境のローカルのオフセット)', () => {
      expect(parseContextString('offset=+01:00,tz=').offset).toBe('+01:00')
      expect(parseContextString('offset=+01:00').offset).toBe('+01:00')
      expect(parseContextString('offset=,tz=', base).offset).toBeUndefined()
    })

    test('offset の形の誤りは照合せず、resolveContext が invalid_context にする', () => {
      expect(parseContextString('offset=+25:00,tz=+09:00,now=now+x')).toEqual({ offset: '+25:00', now: 'now+x' })
      expectError(() => resolveContext(parseContextString('offset=+25:00,tz=+09:00')), 'invalid_context', 0)
    })
  })
})

describe('コンテキスト文字列の読み込みの評価順 (parseContextString の後に resolveContext)', () => {
  test('now=now/D,offset=+09:00 は +09:00 での今日の 00:00 (offset を先に確定する)', () => {
    const before = Date.now()
    const v = resolveContext(parseContextString('now=now/D,offset=+09:00')).now
    expect((v + 9 * 3_600_000) % DAY).toBe(0)
    expect(v).toBeLessThanOrEqual(Date.now())
    expect(v).toBeGreaterThan(before - DAY)
  })

  test('now の相対表記は実際の現在時刻を基準にする (base の now ではない)', () => {
    const before = Date.now()
    const v = resolveContext(parseContextString('now=-1d', { now: NOW, offset: 'Z' })).now
    expect(v).toBeGreaterThanOrEqual(before - DAY)
    expect(v).toBeLessThanOrEqual(Date.now() - DAY)
  })

  test('文字列に offset がなければ base の offset で now の式を解決する', () => {
    expect(z(resolveContext(parseContextString('now=2026-01-01', { offset: '+09:00' })).now)).toBe('2025-12-31T15:00:00Z')
  })

  test('定義域は確定した now とオフセットで解決できるか調べる', () => {
    expectError(() => resolveContext(parseContextString('offset=Z,min=1h,max=2h', { now: NOW })), 'invalid_context')
    expectError(() => resolveContext(parseContextString('now=0001-01-01T00:00Z,offset=Z,min=1D')), 'invalid_context')
    expect(safe(resolveContext)(parseContextString('now=0001-01-01T00:00Z,offset=Z,max=1D')).ok).toBe(true)
  })

  test('誤りは invalid_context で、input は誤りのあった値、index はその中の位置', () => {
    expect(expectError(() => resolveContext(parseContextString('now=2026-01-01,offset=+25:00')), 'invalid_context', 0).input).toBe('+25:00')
    expect(expectError(() => resolveContext(parseContextString('offset=Z,now=now+x')), 'invalid_context', 4).input).toBe('now+x')
    expect(expectError(() => resolveContext(parseContextString('offset=Z,now=2026-13-01')), 'invalid_context', 5).input).toBe('2026-13-01')
    expect(expectError(() => resolveContext(parseContextString('offset=Z,max=now+', { now: NOW })), 'invalid_context', 4).input).toBe('now+')
    expect(expectError(() => resolveContext(parseContextString('offset=Z,min=1h,max=2h', { now: NOW })), 'invalid_context', 0).input).toBe('2h')
  })
})

describe('formatContextString', () => {
  // 仕様「書き出し」: 5 つのキー (now、offset、tz、min、max) をすべて出力する。tz には計算に使った時計として、
  // offset と同じ固定のオフセットを書く (この版は固定のオフセットで計算するため)
  test('5 つのキーをすべて出力し、now はコンテキストのオフセットで書き、tz は offset と同じ固定のオフセット', () => {
    const s = formatContextString({ now: Date.parse('2026-11-30T22:27:32.128Z'), offset: '+0900', min: '30d', max: 'now' })
    expect(s).toBe('now=2026-12-01T07:27:32.128+09:00,offset=+09:00,tz=+09:00,min=30d,max=now')
    expect(formatContextString({ now: 0, offset: '-09:18:59' })).toBe('now=1969-12-31T14:41:01-09:18:59,offset=-09:18:59,tz=-09:18:59,min=,max=')
  })

  test('入力の tz がタイムゾーン名でも、書き出す tz は offset と同じ固定のオフセット', () => {
    expect(formatContextString(parseContextString('now=1970-01-01T00:00Z,offset=+01:00,tz=Europe/Berlin'))).toBe(
      'now=1970-01-01T01:00:00+01:00,offset=+01:00,tz=+01:00,min=,max=',
    )
  })

  test('無制限の側は値を空にする', () => {
    expect(formatContextString({ now: 0, offset: 'Z' })).toBe('now=1970-01-01T00:00:00Z,offset=Z,tz=Z,min=,max=')
  })

  test('値で渡した min / max はコンテキストのオフセットの日時にする', () => {
    expect(formatContextString({ now: 0, offset: '+09:00', min: 0, max: new Date(DAY) })).toContain(
      ',min=1970-01-01T09:00:00+09:00,max=1970-01-02T09:00:00+09:00',
    )
  })

  test('定義域の式は書かれたまま (日付と時刻の間の空白だけ T にし、角括弧の注記の中は変えない)', () => {
    expect(formatContextString(ctx({ min: '2026-11-01 10:00[a b]', max: 'now' }))).toContain(',min=2026-11-01T10:00[a b],max=now')
  })

  test('書き出す前に解決するので、コンテキストの誤りは invalid_context', () => {
    expectError(() => formatContextString({ offset: 'x' }), 'invalid_context')
  })

  test('書き出した文字列を読み込むと同じ解釈になる', () => {
    for (const c of [
      { now: 1_767_225_659_999.5, offset: '+0530', min: '-10d', max: '18:00' },
      { now: NOW, offset: '-09:18:59' },
      { now: NOW },
    ] satisfies Context[]) {
      const rc = resolveContext(c)
      const back = resolveContext(parseContextString(formatContextString(c), { now: 0, offset: '+01:00', min: '1h' }))
      expect(back).toEqual(rc)
      expect(parseTimeRange('..', back)).toEqual(parseTimeRange('..', rc))
    }
  })
})

describe('readContextEnv', () => {
  test('TIMEFORM_CONTEXT を読む', () => {
    expect(readContextEnv({ now: NOW }, { TIMEFORM_CONTEXT: 'offset=+09:00' })).toEqual({ now: NOW, offset: '+09:00' })
  })

  test('未設定なら base をそのまま、空なら base をそのまま', () => {
    expect(readContextEnv({ now: NOW }, {})).toEqual({ now: NOW })
    expect(readContextEnv({ now: NOW }, { TIMEFORM_CONTEXT: '' })).toEqual({ now: NOW })
    expect(readContextEnv(undefined, {})).toEqual({})
  })

  test('env を省略すると process.env を読む', () => {
    const saved = process.env['TIMEFORM_CONTEXT']
    try {
      process.env['TIMEFORM_CONTEXT'] = 'offset=-03:00'
      expect(readContextEnv().offset).toBe('-03:00')
      delete process.env['TIMEFORM_CONTEXT']
      expect(readContextEnv({ max: 'now' })).toEqual({ max: 'now' })
    } finally {
      if (saved === undefined) delete process.env['TIMEFORM_CONTEXT']
      else process.env['TIMEFORM_CONTEXT'] = saved
    }
  })

  test('env を省略し、process がない実行環境 (ブラウザなど) では未設定として base をそのまま返す', () => {
    const saved = Reflect.get(globalThis, 'process')
    try {
      Reflect.set(globalThis, 'process', undefined)
      expect(readContextEnv({ now: NOW, offset: '+09:00' })).toEqual({ now: NOW, offset: '+09:00' })
      expect(safe(readContextEnv)().ok).toBe(true)
    } finally {
      Reflect.set(globalThis, 'process', saved)
    }
  })

  test('tz と offset の食い違いは読む時に invalid_context。offset の形の誤りは resolveContext で分かる', () => {
    expectFailed(safe(readContextEnv)({}, { TIMEFORM_CONTEXT: 'offset=Z,tz=+09:00' }), 'invalid_context')
    expect(readContextEnv({}, { TIMEFORM_CONTEXT: 'offset=9' })).toEqual({ offset: '9' })
    expectError(() => resolveContext(readContextEnv({}, { TIMEFORM_CONTEXT: 'offset=9' })), 'invalid_context')
  })
})
