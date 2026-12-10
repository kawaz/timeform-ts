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
    expect(c).toEqual({ now: '2026-12-01T07:27:32.128+09:00', offset: '+09:00', tz: '+09:00', min: undefined, max: 'now' })
    expect(z(resolveContext(c).now)).toBe('2026-11-30T22:27:32.128Z')
  })

  test('直後にキーと = が続かない , は値の一部 (tz=EST5EDT,M3.2.0,M11.1.0 は 1 つの要素)', () => {
    expect(parseContextString('offset=-05:00,tz=EST5EDT,M3.2.0,M11.1.0,max=now')).toEqual({ offset: '-05:00', tz: 'EST5EDT,M3.2.0,M11.1.0', max: 'now' })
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
    // 読む時に構文を検査するので、, を含んだ式やオフセットは読む時に invalid_context になる。min の値は -1h,b なので、
    // 誤りの位置は値の中の , (4 + 3)。offset の値は Z,bar で、オフセットの形の誤り (値の先頭 7)
    const e1 = expectError(() => parseContextString('min=-1h,b,max=now', {}), 'invalid_context', 7)
    expect(e1.reason).toBe('unexpected_char')
    expect(e1.input).toBe('min=-1h,b,max=now')
    expect(expectError(() => parseContextString('offset=Z,bar', {}), 'invalid_context', 7).reason).toBe('invalid_context_offset')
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

  test('空の文字列は base をそのまま使う', () => {
    expect(parseContextString('', base)).toEqual(base)
    expect(parseContextString('')).toEqual({})
  })

  // 仕様「キーと上書きの規則」: キーは「値がある」「null (値を空文字で書いた)」「キーが無い」の 3 つの状態を区別して読む。
  // parseContextString は解析だけをして、状態を Context に写す (tz の null は null、offset の null は undefined)。
  // offset と tz は 1 組の設定で、どちらか一方でも書かれていれば (値でも null でも)、base の offset と tz はどちらも引き継がない
  test('offset と tz のキーの状態を Context に写す (1 組の設定として上書きする)', () => {
    const b: Context = { offset: '+05:00', tz: 'Asia/Karachi' }
    expect(parseContextString('offset=+09:00', b)).toEqual({ offset: '+09:00', tz: undefined })
    expect(parseContextString('tz=+09:00', b)).toEqual({ offset: undefined, tz: '+09:00' })
    expect(parseContextString('tz=', b)).toEqual({ offset: undefined, tz: null })
    expect(parseContextString('offset=', b)).toEqual({ offset: undefined, tz: undefined })
    expect(parseContextString('offset=,tz=', b)).toEqual({ offset: undefined, tz: null })
    // どちらのキーも無ければ base の offset と tz を引き継ぐ
    expect(parseContextString('now=', b)).toEqual({ ...b, now: undefined })
    // 最後に書かれた offset と最後に書かれた tz を組として読む (offset だけを書き足すと、前に書かれた tz が残る)
    expect(parseContextString('offset=+09:00,tz=+09:00,offset=+01:00')).toEqual({ offset: '+01:00', tz: '+09:00' })
    expect(parseContextString('offset=+09:00,tz=+09:00,offset=')).toEqual({ offset: undefined, tz: '+09:00' })
    // tz と offset の照合と時計の決定は resolveContext が担う (読む時には照合しない)
    expect(parseContextString('offset=+01:00,tz=+09:00')).toEqual({ offset: '+01:00', tz: '+09:00' })
    expect(parseContextString('offset=+01:00,tz=Europe/Berlinx')).toEqual({ offset: '+01:00', tz: 'Europe/Berlinx' })
  })
})

// 仕様「読み込み」の「時計の決め方」の表 (tz 4 行 × offset 3 列)。
// 名前のオフセットを調べられるかは実行環境で決まる。JS は Intl でタイムゾーンのデータベースを引けるので、データベースにある名前は調べる。
// 調べられない場合は、Intl が知らない名前 (綴りの誤り、POSIX の TZ の書式) で確かめる (Intl が無い実行環境は local.test.ts)。
// tz が null の照合 (実行環境のタイムゾーンとの照合) と既定の時計は実行環境で変わるので、ここでは既定の時計になることだけを確かめ、
// 照合は local.test.ts で TZ を指定した別プロセスで確かめる
describe('時計の決め方 (仕様「読み込み」の表)', () => {
  // now は 2026-11-30 (冬)。Europe/Berlin は +01:00
  const base: Context = { now: NOW, offset: '+05:00', tz: '+05:00' }
  const LOCAL = resolveContext({ now: NOW }).offset
  const clock = (s: string) => resolveContext(parseContextString(`now=2026-11-30T15:20:45.5Z,${s}`, base)).offset
  const fails = (s: string) => expectError(() => clock(s), 'invalid_context', 0)

  test.each([
    // tz が固定のオフセット: offset に値があれば照合して offset を使い、null かキーが無ければ tz のオフセット
    ['固定 × 値 (一致。書き方が違っても同じオフセット)', 'offset=Z,tz=+00:00', 'Z'],
    ['固定 × null', 'offset=,tz=-05:00', '-05:00'],
    ['固定 × キーが無い', 'tz=+09:18:59', '+09:18:59'],
    // tz がタイムゾーン名 (調べられる): offset に値があれば now の時点の名前のオフセットと照合して offset を使う。
    // null かキーが無ければ、作成時点 (実際の現在時刻) の名前のオフセット (夏時間の無い Asia/Tokyo で確かめる)
    ['名前 (調べられる) × 値 (一致)', 'offset=+01:00,tz=Europe/Berlin', '+01:00'],
    ['名前 (調べられる) × null', 'offset=,tz=Asia/Tokyo', '+09:00'],
    ['名前 (調べられる) × キーが無い', 'tz=Asia/Tokyo', '+09:00'],
    // tz がタイムゾーン名 (調べられない): offset に値があれば照合せずに使う
    ['名前 (調べられない: 綴りの誤り) × 値', 'offset=+05:30,tz=Europe/Berlinx', '+05:30'],
    ['名前 (調べられない: POSIX の TZ の書式) × 値', 'offset=-05:00,tz=EST5EDT,M3.2.0,M11.1.0', '-05:00'],
    // tz がキーが無い: offset に値があればその固定のオフセットが時計
    ['キーが無い × 値', 'offset=+01:00', '+01:00'],
  ])('%s: %s → %s', (_, s, expected) => {
    expect(clock(s)).toBe(expected)
  })

  test('既定の時計になるます目: tz が null × offset が null かキーが無い、tz のキーが無い × offset が null', () => {
    expect(clock('offset=,tz=')).toBe(LOCAL)
    expect(clock('tz=')).toBe(LOCAL)
    expect(clock('offset=')).toBe(LOCAL)
  })

  test('tz と offset のキーがどちらも無ければ、既定の定義 (base) の時計を引き継ぐ', () => {
    expect(clock('max=now')).toBe('+05:00')
    expect(resolveContext(parseContextString('', { now: NOW, tz: 'Asia/Tokyo' })).offset).toBe('+09:00')
  })

  test('固定のオフセットの tz が offset と違えば context_tz_mismatch (input は tz の値)', () => {
    const e = fails('offset=+01:00,tz=+02:00')
    expect(e.reason).toBe('context_tz_mismatch')
    expect(e.input).toBe('+02:00')
    // 仕様「キーと上書きの規則」: offset だけを書き足すと、前に書かれた tz が残る。値が食い違えば誤り、,offset= (null) なら tz のオフセット
    expect(fails('offset=+09:00,tz=+09:00,offset=+01:00').reason).toBe('context_tz_mismatch')
    expect(clock('offset=+09:00,tz=+09:00,offset=')).toBe('+09:00')
    // 時計を変えるときは両方を書く。既定の時計に戻すなら ,offset=,tz=
    expect(clock('offset=+09:00,tz=+09:00,offset=+01:00,tz=+01:00')).toBe('+01:00')
    expect(clock('offset=+09:00,tz=+09:00,offset=,tz=')).toBe(LOCAL)
  })

  // 形の誤りは読む時 (parseContextString) に出る。input はコンテキスト文字列の全体、index は tz の値の先頭。
  // object で直接書いた Context の誤りは resolveContext が出す (input は tz の値、index は 0)
  test('+ か - で始まる tz と Z / z は固定のオフセットとして読み、オフセットとして正しくなければ offset があっても invalid_context', () => {
    for (const [s, i] of [['offset=+09:00,tz=+25:00', 17], ['tz=+25:00', 3], ['offset=Z,tz=-0900x', 12]] as const) {
      const e = expectError(() => parseContextString(s), 'invalid_context', i)
      expect(e.reason).toBe('invalid_context_offset')
      expect(e.input).toBe(s)
    }
    const e = expectError(() => resolveContext({ offset: '+09:00', tz: '+25:00' }), 'invalid_context', 0)
    expect([e.reason, e.input]).toEqual(['invalid_context_offset', '+25:00'])
    expect(clock('tz=z')).toBe('Z')
  })

  test('名前のオフセットを調べられ、now の時点の名前のオフセットと offset が違えば context_tz_name_mismatch (input は tz の値)', () => {
    const e = fails('offset=+02:00,tz=Europe/Berlin')
    expect(e.reason).toBe('context_tz_name_mismatch')
    expect(e.input).toBe('Europe/Berlin')
  })

  test('名前のオフセットを調べられず、offset に値が無ければ context_tz_without_offset (使うオフセットが決まらない)', () => {
    for (const s of ['offset=,tz=Europe/Berlinx', 'tz=Europe/Berlinx', 'tz=EST5EDT,M3.2.0,M11.1.0']) {
      expect(fails(s).reason).toBe('context_tz_without_offset')
    }
  })

  // 仕様「読み込み」: タイムゾーン名は、大文字と小文字を区別せずに調べる
  test('タイムゾーン名は大文字と小文字を区別せずに調べる', () => {
    const at = (tz: string) => safe(resolveContext)({ now: '2026-01-15T12:00Z', offset: '+01:00', tz })
    expect(at('europe/berlin').ok).toBe(true)
    expect(at('EUROPE/BERLIN').ok).toBe(true)
    // 照合もされている (冬の Berlin は +01:00 なので、+02:00 は誤り)
    expectFailed(safe(resolveContext)({ now: '2026-01-15T12:00Z', offset: '+02:00', tz: 'europe/berlin' }), 'invalid_context')
  })

  // 照合は確定した now の時点で行う。Europe/Berlin は冬 +01:00、夏 +02:00
  test('名前の照合は now で結果が変わる (Europe/Berlin)', () => {
    const at = (now: string, offset: string) => safe(resolveContext)({ now, offset, tz: 'Europe/Berlin' })
    expect(at('2026-01-15T12:00Z', '+01:00').ok).toBe(true)
    expectFailed(at('2026-01-15T12:00Z', '+02:00'), 'invalid_context')
    expect(at('2026-07-15T12:00Z', '+02:00').ok).toBe(true)
    expectFailed(at('2026-07-15T12:00Z', '+01:00'), 'invalid_context')
    // now の式は確定したオフセットで解決してから照合する (+02:00 での 2026-03-29 00:00 はまだ冬時間 = +01:00 なので誤り)
    expectFailed(at('2026-03-29', '+02:00'), 'invalid_context')
    expect(at('2026-03-29T12:00', '+02:00').ok).toBe(true)
  })

  test('解決したコンテキストは tz を持たないので、{ ...resolved, now } で夏時間をまたぐ now に差し替えても照合の誤りにならない', () => {
    const rc = resolveContext({ now: '2026-01-15T12:00Z', offset: '+01:00', tz: 'Europe/Berlin' })
    expect(rc).toEqual({ now: Date.parse('2026-01-15T12:00Z'), offset: '+01:00' })
    const summer = { ...rc, now: Date.parse('2026-07-15T12:00Z') }
    expect(resolveContext(summer)).toEqual({ now: Date.parse('2026-07-15T12:00Z'), offset: '+01:00' })
    expect(formatContextString(summer)).toBe('now=2026-07-15T13:00:00+01:00,offset=+01:00,tz=+01:00,min=,max=')
  })

  test('Context の tz の空文字列は invalid_context (既定の時計は null、省略は undefined)', () => {
    const e = expectError(() => resolveContext({ now: NOW, tz: '' }), 'invalid_context', 0)
    expect(e.reason).toBe('invalid_context_tz')
    expect(resolveContext({ now: NOW, tz: null }).offset).toBe(LOCAL)
    expect(resolveContext({ now: NOW, tz: undefined }).offset).toBe(LOCAL)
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

  // 構文の誤り (式の形、offset と tz の形、定義域の 2 つの端点をそろえた時の形) は読む時に出る。input はコンテキスト文字列の全体で、
  // index はその中の位置 (値の先頭 + 式の中の位置)。reason は式そのものの理由コード
  test('構文の誤りは読む時に invalid_context で、input はコンテキスト文字列の全体、index はその中の位置', () => {
    const at = (s: string, index: number, reason: string, base?: Context) => {
      const e = expectError(() => parseContextString(s, base), 'invalid_context', index)
      expect([e.input, e.reason]).toEqual([s, reason])
    }
    at('now=2026-01-01,offset=+25:00', 22, 'invalid_context_offset')
    at('offset=Z,now=now+x', 17, 'missing_term')
    at('offset=Z,max=now+', 17, 'missing_term', { now: NOW })
    // 値を空文字で書いたキーは null (既定へ戻す指定) なので誤りではない
    expect(parseContextString('offset=Z,now=').now).toBeUndefined()
  })

  // 定義域は min と max をそろえた区間の式なので、2 つの端点の形 (missing_sign、range_without_anchor) も読む時に確かめる。
  // base から引き継いだ値そのものは検査しないが、組の形は、片方が base の式でも両方が式なら確かめる (number と Date は日時の端点)
  test('定義域の端点の形と、2 つの端点をそろえた時の形', () => {
    const at = (s: string, index: number, reason: string, base?: Context) => {
      const e = expectError(() => parseContextString(s, base), 'invalid_context', index)
      expect([e.input, e.reason]).toEqual([s, reason])
    }
    at('min=1h-1m', 4, 'missing_sign')
    // Duration どうしは上端の値の先頭で報告する (上端が base のものなら下端の値の先頭)
    at('offset=Z,min=1h,max=2h', 20, 'range_without_anchor')
    at('min=1h', 4, 'range_without_anchor', { max: '2h' })
    at('max=2h', 4, 'range_without_anchor', { min: '1h' })
    // base の値が number や Date なら、その側は日時の端点
    expect(parseContextString('min=1h', { max: 0 })).toEqual({ min: '1h', max: 0 })
    expect(parseContextString('max=2h', { min: new Date(0) }).max).toBe('2h')
    // base から引き継いだ値は検査しない (base の式の誤りや、base の端点の形の誤り)
    expect(parseContextString('max=now', { min: 'x+' })).toEqual({ min: 'x+', max: 'now' })
    expect(parseContextString('min=1h', { max: '1h-1m' })).toEqual({ min: '1h', max: '1h-1m' })
    // min と max のどちらも文字列に無ければ、組の形も確かめない
    expect(parseContextString('offset=Z', { min: '1h', max: '2h' })).toEqual({ offset: 'Z', tz: undefined, min: '1h', max: '2h' })
  })

  // 評価して初めて分かる誤り (月の範囲、範囲外、clock_mismatch など) は、今までどおり resolveContext で出る。input は誤りのあった値
  test('評価の誤りは resolveContext で invalid_context になり、input は誤りのあった値、index はその中の位置', () => {
    expect(parseContextString('offset=Z,now=2026-13-01')).toEqual({ offset: 'Z', tz: undefined, now: '2026-13-01' })
    expect(expectError(() => resolveContext(parseContextString('offset=Z,now=2026-13-01')), 'invalid_context', 5).input).toBe('2026-13-01')
    expect(expectError(() => resolveContext(parseContextString('offset=Z,min=2026-01-01T10:00+01:00,max=18:00', { now: NOW })), 'invalid_context', 0).reason).toBe('clock_mismatch')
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

  // 構文の誤り (offset の形など) は読む時に出る。tz と offset の照合は確定した now が要るので resolveContext で分かる
  test('offset の形の誤りは読む時に invalid_context。tz と offset の食い違いは resolveContext で分かる', () => {
    expect(readContextEnv({}, { TIMEFORM_CONTEXT: 'offset=Z,tz=+09:00' })).toEqual({ offset: 'Z', tz: '+09:00' })
    expectError(() => resolveContext(readContextEnv({}, { TIMEFORM_CONTEXT: 'offset=Z,tz=+09:00' })), 'invalid_context')
    expectError(() => readContextEnv({}, { TIMEFORM_CONTEXT: 'offset=9' }), 'invalid_context', 7)
  })
})
