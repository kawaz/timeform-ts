// 仕様「コンテキスト」「コンテキスト文字列」、API 1.1 ParserContext、API 1.3
import { describe, expect, test } from 'bun:test'
import { runtimeTimeZoneName } from '../src/core/local.ts'
import {
  formatContextString,
  newParserContext,
  newParserContextSafe,
  type ParserContextInit,
  parseContextString,
  parseContextStringSafe,
  readContextEnv,
  readContextEnvSafe,
} from '../src/ms/index.ts'
import { ctx, expectError, NOW, range, z } from './helpers.ts'

describe('API 1.1 newParserContext', () => {
  test('now とオフセットを作成時に確定する', () => {
    const p = newParserContext({ now: NOW, offset: '+0900' })
    expect(p.now).toBe(NOW)
    expect(p.offset).toBe('+09:00')
    expect(newParserContext({ now: NOW, offset: 'z' }).offset).toBe('Z')
    expect(newParserContext({ now: NOW, offset: '-00:00' }).offset).toBe('Z')
    expect(newParserContext({ now: NOW, offset: '+091859' }).offset).toBe('+09:18:59')
    expect(newParserContext({ now: NOW, offset: '-09:18:59' }).offset).toBe('-09:18:59')
  })

  test('now を省略すると作成時の現在時刻', () => {
    const before = Date.now()
    const p = newParserContext({ offset: 'Z' })
    expect(p.now).toBeGreaterThanOrEqual(before)
    expect(p.now).toBeLessThanOrEqual(Date.now())
    expect(newParserContext().now).toBeGreaterThanOrEqual(before)
  })

  test('now は小数を含む ms でもよい', () => {
    const p = newParserContext({ now: 1_767_225_659_999.5, offset: 'Z' })
    expect(z(p.parseTimestamp('now'))).toBe('2026-01-01T00:00:59.9995Z')
  })

  test('受け取った tz は持たない。p.tz は、オフセットを省略した場合だけ実行環境のタイムゾーン名 (仕様「書き出し」の tz)', () => {
    expect(newParserContext({ now: NOW, offset: 'Z', tz: 'Europe/Berlin' }).tz).toBeUndefined()
    expect(newParserContext({ now: NOW, offset: 'Z' }).tz).toBeUndefined()
    expect(newParserContext({ now: NOW }).tz).toBe(runtimeTimeZoneName())
    expect(newParserContext({ now: NOW, tz: 'Europe/Berlin' }).tz).toBe(runtimeTimeZoneName())
  })

  test('tz は解釈に使わない', () => {
    const a = newParserContext({ now: NOW, offset: 'Z', tz: 'Asia/Tokyo' })
    expect(z(a.parseTimestamp('now/D'))).toBe('2026-11-30T00:00:00Z')
  })

  test('ParserContextInit の空文字列はそのキーを指定しないのと同じ', () => {
    const p = newParserContext({ now: NOW, offset: '', tz: '', min: '', max: '' })
    expect(p.min).toBeUndefined()
    expect(p.max).toBeUndefined()
    expect(p.domain).toEqual({ since: null, until: null })
    expect(p.tz).toBe(runtimeTimeZoneName()) // オフセットを省略しているので実行環境のタイムゾーン名
    const q = newParserContext({ now: NOW })
    expect(p.offset).toBe(q.offset)
  })

  test('各キーは undefined も受け付ける (p.offset などをそのまま渡せる)', () => {
    const p = newParserContext({ now: NOW, offset: 'Z', max: 'now' })
    const q = newParserContext({ now: p.now, offset: p.offset, tz: p.tz, min: p.min, max: p.max })
    expect(q.domain).toEqual(p.domain)
  })

  test('min / max は書かれたまま持ち、domain は解決した区間', () => {
    const p = ctx({ min: '30d', max: 'now' })
    expect(p.min).toBe('30d')
    expect(p.max).toBe('now')
    expect(range(p.domain)).toBe('[2026-10-31T15:20:45.5Z, 2026-11-30T15:20:45.5Z)')
    expect(range(ctx({ max: 'now' }).domain)).toBe('(…, 2026-11-30T15:20:45.5Z)')
  })

  test('定義域の式の誤りは invalid_context (input は書かれた式)', () => {
    let err: unknown
    try {
      ctx({ min: 'now+x' })
    } catch (e) {
      err = e
    }
    expect(err).toMatchObject({ kind: 'invalid_context', input: 'now+x', index: 4 })
    expectError(newParserContextSafe({ now: NOW, offset: 'Z', max: '..' }), 'invalid_context')
  })
})

describe('API 1.1 withNow', () => {
  test('now だけを差し替え、オフセットと tz は変えない。定義域は新しい now で解決し直す', () => {
    const p = newParserContext({ now: NOW, min: '1d', max: 'now' })
    const q = p.withNow(NOW + 86_400_000)
    expect(q.now).toBe(NOW + 86_400_000)
    expect(q.offset).toBe(p.offset)
    expect(q.tz).toBe(p.tz)
    expect(q.min).toBe('1d')
    expect(q.domain).toEqual({ since: NOW, until: NOW + 86_400_000 })
    expect(p.now).toBe(NOW) // 元のコンテキストは変わらない
  })

  test('省略すると現在時刻', () => {
    const before = Date.now()
    expect(ctx().withNow().now).toBeGreaterThanOrEqual(before)
  })

  test('NaN・Infinity・範囲外は invalid_number', () => {
    expect(() => ctx().withNow(Number.NaN)).toThrow()
    expectError(ctx().withNowSafe(Number.POSITIVE_INFINITY), 'invalid_number')
    expectError(ctx().withNowSafe(9e15), 'invalid_number')
  })

  test('定義域を解決できない場合は invalid_context', () => {
    const p = ctx({ min: '-1000Y' })
    expectError(p.withNowSafe(-62_135_596_800_000 + 1), 'invalid_context')
  })
})

describe('コンテキスト文字列の分け方', () => {
  const base: ParserContextInit = { now: NOW, offset: '+01:00', tz: 'Europe/Berlin', min: '30d', max: 'now' }

  test('仕様の例を読む', () => {
    const init = parseContextString('now=2026-12-01T07:27:32.128+09:00,offset=+09:00,tz=Asia/Tokyo,tz_enabled=false,min=,max=now')
    expect(z(init.now ?? null)).toBe('2026-11-30T22:27:32.128Z')
    expect(init.offset).toBe('+09:00')
    expect(init.tz).toBe('Asia/Tokyo') // 解釈には使わないが、返す init には入れる
    expect(init.min).toBeUndefined()
    expect(init.max).toBe('now')
  })

  test('直後にキーと = が続かない , は値の一部 (tz=EST5EDT,M3.2.0,M11.1.0 は 1 つの要素)', () => {
    const init = parseContextString('offset=-05:00,tz=EST5EDT,M3.2.0,M11.1.0,max=now')
    expect(init).toEqual({ offset: '-05:00', tz: 'EST5EDT,M3.2.0,M11.1.0', max: 'now' })
  })

  test('値は最初の = で分ける (角括弧の注記の中の = を含められる)', () => {
    const init = parseContextString('offset=Z,max=now/D[u-ca=japanese]', { now: NOW })
    expect(init.max).toBe('now/D[u-ca=japanese]')
  })

  test('未定義のキーの要素と = を含まない要素は読み捨てる', () => {
    const init = parseContextString('bar,foo=1,offset=Z,baz=2', {})
    expect(init).toEqual({ offset: 'Z' })
    // 先頭以外の = を含まない部分は、直前の要素の値の一部になる
    expect(parseContextString('tz=a,b,max=now', {})).toEqual({ tz: 'a,b', max: 'now' })
    expectError(parseContextStringSafe('offset=Z,bar', {}), 'invalid_context')
  })

  test('同じキーは後に書いたものを使う', () => {
    expect(parseContextString('offset=+09:00,offset=+01:00').offset).toBe('+01:00')
  })

  test('書かれていないキーは base を残す', () => {
    const init = parseContextString('max=-1d', base)
    expect(init).toEqual({ ...base, max: '-1d' })
  })

  test('空の値は「省略した場合」を明示して base を上書きする', () => {
    expect(parseContextString('now=', base).now).toBeUndefined()
    expect(parseContextString('min=', base).min).toBeUndefined()
    expect(parseContextString('max=', base).max).toBeUndefined()
    const o = parseContextString('offset=', base)
    expect(o.offset).toBeUndefined()
    expect(o.tz).toBeUndefined()
  })

  test('offset・tz・tz_enabled は一体の設定として上書きする (どれか 1 つを書けば、書いていない offset は base を残さない)', () => {
    expect(parseContextString('offset=+09:00', base).offset).toBe('+09:00')
    expect(parseContextString('offset=+09:00', base).tz).toBeUndefined()
    expect(parseContextString('tz=Asia/Tokyo', base)).toMatchObject({ offset: undefined, tz: 'Asia/Tokyo' })
    expect(parseContextString('tz=', base)).toMatchObject({ offset: undefined, tz: undefined })
    expect(parseContextString('tz_enabled=false', base).tz).toBeUndefined()
    expect(parseContextString('tz_enabled=false', base).offset).toBeUndefined()
    expect(parseContextString('tz_enabled=', base).offset).toBeUndefined()
    expect(parseContextString('now=', base).offset).toBe('+01:00')
  })

  test('空の文字列は base をそのまま使う', () => {
    expect(parseContextString('', base)).toEqual(base)
    expect(parseContextString('')).toEqual({})
  })

  test('tz は値を検査せず、解釈にも使わない (返す init には入れる)', () => {
    expect(parseContextString('tz=!!not a zone [x]', {})).toEqual({ tz: '!!not a zone [x]' })
    expect(parseContextStringSafe('offset=Z,tz=').ok).toBe(true)
  })

  test('tz_enabled は true・false・空のどれか。基本版は値によらず false として解釈する', () => {
    for (const v of ['true', 'false', '']) {
      const init = parseContextString(`now=2026-11-30T15:20:45.5Z,offset=+09:00,tz=Asia/Tokyo,tz_enabled=${v}`)
      expect(formatContextString(newParserContext(init))).toBe('now=2026-12-01T00:20:45.5+09:00,offset=+09:00,tz=,tz_enabled=false,min=,max=')
    }
    for (const v of ['yes', 'TRUE', '1', 'false ']) {
      const s = `offset=Z,tz_enabled=${v}`
      const r = parseContextStringSafe(s)
      expectError(r, 'invalid_context', 20)
      expect(r.error?.input).toBe(s)
    }
  })

  test('読んだ tz_enabled は ParserContextInit の tzEnabled に入れて返す (空なら undefined)。offset・tz と一体で base を上書きする', () => {
    expect(parseContextString('offset=Z,tz_enabled=true').tzEnabled).toBe(true)
    expect(parseContextString('offset=Z,tz_enabled=false').tzEnabled).toBe(false)
    expect(parseContextString('offset=Z,tz_enabled=').tzEnabled).toBeUndefined()
    const b: ParserContextInit = { offset: '+01:00', tzEnabled: true }
    expect(parseContextString('offset=Z', b).tzEnabled).toBeUndefined()
    expect(parseContextString('tz=Asia/Tokyo', b).tzEnabled).toBeUndefined()
    expect(parseContextString('max=now', b)).toEqual({ offset: '+01:00', tzEnabled: true, max: 'now' })
    expect(parseContextString('', b)).toEqual(b)
  })

  test('ParserContextInit の tzEnabled は受け付けるが、基本版は値によらず false として扱う', () => {
    for (const tzEnabled of [true, false, undefined]) {
      const p = newParserContext({ now: NOW, offset: '+01:00', tz: 'Europe/Berlin', tzEnabled })
      expect(z(p.parseTimestamp('2026-07-01T12:00'))).toBe('2026-07-01T11:00:00Z')
      expect(formatContextString(p)).toBe('now=2026-11-30T16:20:45.5+01:00,offset=+01:00,tz=,tz_enabled=false,min=,max=')
    }
  })
})

describe('コンテキスト文字列の読み込みの評価順', () => {
  test('now=now/D,offset=+09:00 は +09:00 での今日の 00:00 (offset を先に確定する)', () => {
    const before = Date.now()
    const init = parseContextString('now=now/D,offset=+09:00')
    const v = init.now ?? Number.NaN
    expect((v + 9 * 3_600_000) % 86_400_000).toBe(0)
    expect(v).toBeLessThanOrEqual(Date.now())
    expect(v).toBeGreaterThan(before - 86_400_000)
  })

  test('now の相対表記は実際の現在時刻を基準にする (base の now ではない)', () => {
    const before = Date.now()
    const v = parseContextString('now=-1d', { now: NOW, offset: 'Z' }).now ?? Number.NaN
    expect(v).toBeGreaterThanOrEqual(before - 86_400_000)
    expect(v).toBeLessThanOrEqual(Date.now() - 86_400_000)
  })

  test('文字列に offset がなければ base の offset で now の式を解決する', () => {
    const init = parseContextString('now=2026-01-01', { offset: '+09:00' })
    expect(z(init.now ?? null)).toBe('2025-12-31T15:00:00Z')
  })

  test('定義域は確定した now とオフセットで解決できるか調べる', () => {
    expectError(parseContextStringSafe('offset=Z,min=1h,max=2h', { now: NOW }), 'invalid_context')
    expectError(parseContextStringSafe('now=0001-01-01T00:00Z,offset=Z,min=1D'), 'invalid_context')
    expect(parseContextStringSafe('now=0001-01-01T00:00Z,offset=Z,max=1D').ok).toBe(true)
  })

  test('誤りは invalid_context で、input は文字列、index は文字列の中の位置', () => {
    const s = 'now=2026-01-01,offset=+25:00'
    const r = parseContextStringSafe(s)
    expectError(r, 'invalid_context', 22)
    expect(r.error?.input).toBe(s)
    expectError(parseContextStringSafe('offset=Z,now=now+x'), 'invalid_context', 17)
    expectError(parseContextStringSafe('offset=Z,now=2026-13-01'), 'invalid_context', 18)
    expectError(parseContextStringSafe('offset=Z,max=now+', { now: NOW }), 'invalid_context', 17)
    expectError(parseContextStringSafe('offset=Z,min=1h,max=2h', { now: NOW }), 'invalid_context', 20)
  })
})

describe('コンテキスト文字列の書き出し (formatContextString)', () => {
  test('6 つのキーをすべて出力し、now はコンテキストのオフセットで書く。tz_enabled は常に false', () => {
    const p = newParserContext({ now: Date.parse('2026-11-30T22:27:32.128Z'), offset: '+0900', min: '30d', max: 'now' })
    expect(formatContextString(p)).toBe('now=2026-12-01T07:27:32.128+09:00,offset=+09:00,tz=,tz_enabled=false,min=30d,max=now')
  })

  test('無制限の側は値を空にする', () => {
    expect(formatContextString(newParserContext({ now: 0, offset: 'Z' }))).toBe('now=1970-01-01T00:00:00Z,offset=Z,tz=,tz_enabled=false,min=,max=')
  })

  test('受け取った tz は書かない (オフセットを明示していれば tz は空)', () => {
    expect(formatContextString(newParserContext({ now: 0, offset: 'Z', tz: 'Europe/Berlin' }))).toContain(',tz=,')
    // tz に , と = を含む値を渡しても、書き出しは崩れない
    const p = newParserContext({ now: NOW, offset: 'Z', tz: 'x,now=2000-01-01' })
    expect(newParserContext(parseContextString(formatContextString(p))).now).toBe(NOW)
  })

  test('オフセットを省略していれば、読んだローカルのオフセットと実行環境のタイムゾーン名を書く', () => {
    const p = newParserContext({ now: 0 })
    expect(formatContextString(p)).toContain(`,offset=${p.offset},tz=${runtimeTimeZoneName() ?? ''},`)
  })

  test('定義域の式は書かれたまま (日付と時刻の間の空白だけ T にする)', () => {
    const p = ctx({ min: '2026-11-01 10:00[a b]', max: 'now' })
    expect(formatContextString(p)).toContain(',min=2026-11-01T10:00[a b],max=now')
  })

  test('書き出した文字列を読み込むと同じコンテキストになる', () => {
    for (const init of [
      { now: 1_767_225_659_999.5, offset: '+0530', min: '-10d', max: '18:00' },
      { now: NOW, offset: '-09:18:59', tz: 'X' },
      { now: NOW },
    ]) {
      const p = newParserContext(init)
      const q = newParserContext(parseContextString(formatContextString(p), { now: 0, offset: '+01:00', min: '1h', tz: 'Y' }))
      expect(q.now).toBe(p.now)
      expect(q.offset).toBe(p.offset)
      expect(q.min).toBe(p.min)
      expect(q.max).toBe(p.max)
      expect(q.domain).toEqual(p.domain)
    }
  })
})

describe('API 1.3 readContextEnv', () => {
  test('TIMEFORM_CONTEXT を読む', () => {
    expect(readContextEnv({ now: NOW }, { TIMEFORM_CONTEXT: 'offset=+09:00' })).toEqual({ now: NOW, offset: '+09:00', tz: undefined })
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
      expect(readContextEnvSafe().ok).toBe(true)
    } finally {
      Reflect.set(globalThis, 'process', saved)
    }
  })

  test('Safe 版は誤りを Result で返す', () => {
    expectError(readContextEnvSafe({}, { TIMEFORM_CONTEXT: 'offset=9' }), 'invalid_context')
    expect(readContextEnvSafe({}, { TIMEFORM_CONTEXT: 'offset=Z' }).ok).toBe(true)
  })
})
