// 仕様「オフセットの扱い」、DESIGN「ローカルオフセットの取得」「ローカルオフセットの変化検知」と formatContextString の tz。
// 実行環境のタイムゾーンを変えて確かめるため、TZ を指定した別のプロセスで評価する
import { describe, expect, test } from 'bun:test'
import { hasLocalOffsetChange } from '../src/index.ts'

const MODULE = new URL('../src/index.ts', import.meta.url).pathname

function runWithTz(tz: string, body: string): string {
  const script = `import * as t from ${JSON.stringify(MODULE)}\nconsole.log(JSON.stringify((() => { ${body} })()))`
  const proc = Bun.spawnSync([process.execPath, '-e', script], { env: { ...process.env, TZ: tz } })
  if (proc.exitCode !== 0) throw new Error(proc.stderr.toString())
  return proc.stdout.toString().trim()
}

describe('hasLocalOffsetChange (実行環境のタイムゾーンごと)', () => {
  test.each([
    ['UTC', 2026, false],
    ['Asia/Tokyo', 2026, false],
    ['Asia/Kolkata', 2026, false],
    ['Europe/Berlin', 2026, true],
    ['America/New_York', 2026, true],
    ['Australia/Lord_Howe', 2026, true], // 30 分の夏時間
    ['Asia/Tokyo', 1950, true], // 日本の夏時間 (1948–1951)
    ['Asia/Tokyo', 1887, false], // 地方平均時のまま変わらない
    // 範囲の上端の年。上限 (275760-09-12) より後の日は調べない
    ['Asia/Tokyo', 275760, false],
    ['Pacific/Kiritimati', 275760, false],
    ['UTC', 275760, false],
    ['America/New_York', 275760, true],
    // 範囲の下端の年
    ['UTC', 1, false],
  ] as const)('TZ=%s の %d 年 → %s', (tz, year, expected) => {
    expect(runWithTz(tz, `return t.hasLocalOffsetChange(${year})`)).toBe(String(expected))
  })

  test('呼んだ時期によらない (夏時間のある地域では冬に呼んでも true)', () => {
    expect(runWithTz('Europe/Berlin', 'return t.hasLocalOffsetChange()')).toBe('true')
  })

  test('year が整数でない・範囲外なら RangeError', () => {
    for (const y of [2026.5, 0, -1, 275761, Number.NaN]) expect(() => hasLocalOffsetChange(y)).toThrow(RangeError)
    expect(typeof hasLocalOffsetChange(275760)).toBe('boolean')
    expect(typeof hasLocalOffsetChange(1)).toBe('boolean')
  })
})

describe('ローカルオフセットの読み方', () => {
  test('オフセットを省略したコンテキストは、解決する時点のローカルオフセットを使う', () => {
    expect(runWithTz('Asia/Tokyo', 'return t.resolveContext().offset')).toBe('"+09:00"')
    expect(runWithTz('UTC', 'return t.resolveContext().offset')).toBe('"Z"')
    expect(runWithTz('Asia/Shanghai', 'return t.resolveContext().offset')).toBe('"+08:00"')
    expect(runWithTz('Asia/Kolkata', 'return t.resolveContext().offset')).toBe('"+05:30"')
  })

  test('now に別の時刻を渡しても、読むのは実際の現在時刻でのオフセット', () => {
    // 1880 年の Asia/Tokyo は地方平均時 (+09:18:59) だが、読むのは今の +09:00
    expect(runWithTz('Asia/Tokyo', 'return t.resolveContext({ now: Date.UTC(1880, 0, 1) }).offset')).toBe('"+09:00"')
  })

  test('オフセットを書かない日時は、固定のローカルのオフセットで読む (夏時間を考慮しない。仕様「オフセットの扱い」)', () => {
    // Europe/Berlin で冬に解決したコンテキスト (+01:00) では、7 月の日時も +01:00 で読む
    const r = runWithTz(
      'Europe/Berlin',
      `const c = t.resolveContext({ now: 0 }); return [c.offset, t.formatTimestamp(t.parseTimestamp('2026-07-01T12:00', c), 'Z')]`,
    )
    expect(['["+01:00","2026-07-01T11:00:00Z"]', '["+02:00","2026-07-01T10:00:00Z"]']).toContain(r)
  })

  test('format 系の関数で offset を省略すると、呼んだ時点のローカルのオフセット', () => {
    expect(runWithTz('Asia/Tokyo', 'return t.formatTimestamp(0)')).toBe('"1970-01-01T09:00:00+09:00"')
    expect(runWithTz('Asia/Tokyo', 'return t.formatTimeRange({ since: 0, until: null })')).toBe('"1970-01-01T09:00:00+09:00.."')
  })
})

describe('formatContextString の tz (計算に使った時計)', () => {
  // 仕様「書き出し」: tz には計算に使った時計として offset と同じ固定のオフセットを書く (この版は固定のオフセットで計算する)。
  // オフセットを省略してローカルのオフセットを使った場合も、実行環境のタイムゾーン名は書かない
  test('オフセットを省略しても明示しても、tz は offset と同じ固定のオフセット', () => {
    expect(runWithTz('Asia/Tokyo', 'return t.formatContextString({ now: 0 })')).toBe('"now=1970-01-01T09:00:00+09:00,offset=+09:00,tz=+09:00,min=,max="')
    expect(runWithTz('Asia/Tokyo', "return t.formatContextString({ now: 0, offset: 'Z' })")).toBe('"now=1970-01-01T00:00:00Z,offset=Z,tz=Z,min=,max="')
    expect(runWithTz('Asia/Kolkata', 'return t.formatContextString({ now: 0 })')).toBe('"now=1970-01-01T05:30:00+05:30,offset=+05:30,tz=+05:30,min=,max="')
  })
})

// 仕様「読み込み」の「時計の決め方」のうち、結果が実行環境で変わるもの。
// tz が null (既定の時計) で offset に値があれば、確定した now の時点の実行環境のタイムゾーンのオフセットと照合する
describe('tz が null の時計 (実行環境のタイムゾーンとの照合)', () => {
  // 解決できれば offset、できなければ理由コードを返す
  const RESOLVE = (ctx: string) =>
    `try { return t.resolveContext(${ctx}).offset } catch (e) { if (e instanceof t.TimeformError) return e.reason; throw e }`

  test('offset に値があれば now の時点の実行環境のオフセットと照合する (Europe/Berlin の冬と夏で結果が変わる)', () => {
    const at = (now: string, offset: string) => runWithTz('Europe/Berlin', RESOLVE(`{ now: '${now}', offset: '${offset}', tz: null }`))
    expect(at('2026-01-15T12:00Z', '+01:00')).toBe('"+01:00"')
    expect(at('2026-01-15T12:00Z', '+02:00')).toBe('"context_local_offset_mismatch"')
    expect(at('2026-07-15T12:00Z', '+02:00')).toBe('"+02:00"')
    expect(at('2026-07-15T12:00Z', '+01:00')).toBe('"context_local_offset_mismatch"')
  })

  test('コンテキスト文字列の offset=…,tz= も同じ (tz が null)', () => {
    expect(runWithTz('Asia/Tokyo', RESOLVE("t.parseContextString('now=2026-11-30T00:00Z,offset=+09:00,tz=')"))).toBe('"+09:00"')
    expect(runWithTz('Asia/Tokyo', RESOLVE("t.parseContextString('now=2026-11-30T00:00Z,offset=+01:00,tz=')"))).toBe('"context_local_offset_mismatch"')
    // offset が null かキーが無ければ既定の時計 (実行環境のローカルのオフセット)
    expect(runWithTz('Asia/Tokyo', RESOLVE("t.parseContextString('offset=,tz=')"))).toBe('"+09:00"')
    expect(runWithTz('Asia/Tokyo', RESOLVE("t.parseContextString('tz=')"))).toBe('"+09:00"')
  })

  test('秒まであるオフセットの時期も秒まで照合する (1880 年の Asia/Tokyo は +09:18:59)', () => {
    expect(runWithTz('Asia/Tokyo', RESOLVE("{ now: '1880-01-01T00:00Z', offset: '+09:18:59', tz: null }"))).toBe('"+09:18:59"')
    expect(runWithTz('Asia/Tokyo', RESOLVE("{ now: '1880-01-01T00:00Z', offset: '+09:18:59', tz: 'Asia/Tokyo' }"))).toBe('"+09:18:59"')
  })
})

// 実行環境に Intl が無い場合は、名前のオフセットを調べられない (仕様「読み込み」: 実行環境にタイムゾーンのデータベースが無い場合)
describe('Intl が無い実行環境 (名前のオフセットを調べられない)', () => {
  const NO_INTL = "Reflect.deleteProperty(globalThis, 'Intl'); "
  const RESOLVE = (ctx: string) =>
    `${NO_INTL}try { return t.resolveContext(${ctx}).offset } catch (e) { if (e instanceof t.TimeformError) return e.reason; throw e }`

  test('名前 × offset に値: 照合せずに offset を使う', () => {
    expect(runWithTz('Asia/Tokyo', RESOLVE("{ now: '2026-01-15T12:00Z', offset: '+02:00', tz: 'Europe/Berlin' }"))).toBe('"+02:00"')
  })

  test('名前 × offset が無い: context_tz_without_offset', () => {
    expect(runWithTz('Asia/Tokyo', RESOLVE("{ tz: 'Asia/Tokyo' }"))).toBe('"context_tz_without_offset"')
  })

  test('null × offset に値: 照合せずに offset を使う', () => {
    expect(runWithTz('Asia/Tokyo', RESOLVE("{ now: '2026-01-15T12:00Z', offset: '+01:00', tz: null }"))).toBe('"+01:00"')
  })
})
