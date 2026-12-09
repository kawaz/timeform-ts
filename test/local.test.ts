// 仕様「オフセットの扱い」、DESIGN「ローカルオフセットの取得」「ローカルオフセットの変化検知」と formatContextString の tz。
// 実行環境のタイムゾーンを変えて確かめるため、TZ を指定した別のプロセスで評価する
import { describe, expect, test } from 'bun:test'
import * as v from 'valibot'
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

describe('formatContextString の tz (実行環境の記録)', () => {
  // コンテキストのオフセットが実行環境の現在のローカルオフセットと同じなら、実行環境のタイムゾーン名を書く。
  // 明示したかどうかは持たない (持つと offset だけ上書きした時に古い値が残る) ので、明示したオフセットが同じでも名前を書く
  test('コンテキストのオフセットがローカルオフセットと同じならタイムゾーン名、違えば空', () => {
    expect(runWithTz('Asia/Tokyo', 'return t.formatContextString({ now: 0 })')).toBe(
      '"now=1970-01-01T09:00:00+09:00,offset=+09:00,tz=Asia/Tokyo,tz_enabled=false,min=,max="',
    )
    expect(runWithTz('Asia/Tokyo', "return t.formatContextString({ now: 0, offset: '+09:00' })")).toBe(
      '"now=1970-01-01T09:00:00+09:00,offset=+09:00,tz=Asia/Tokyo,tz_enabled=false,min=,max="',
    )
    expect(runWithTz('Asia/Tokyo', "return t.formatContextString({ now: 0, offset: 'Z' })")).toBe(
      '"now=1970-01-01T00:00:00Z,offset=Z,tz=,tz_enabled=false,min=,max="',
    )
    // 名前は Intl が返すものをそのまま書く。別名のあるタイムゾーンでどの名前が返るかは実行環境の ICU で変わる
    // (TZ=Asia/Kolkata に、macOS の bun は Asia/Calcutta、Linux の bun は Asia/Kolkata を返す) ので、同じプロセスの Intl の答えと比べる
    const [written, name] = v.parse(
      v.tuple([v.string(), v.string()]),
      JSON.parse(runWithTz('Asia/Kolkata', 'return [t.formatContextString({ now: 0 }), Intl.DateTimeFormat().resolvedOptions().timeZone]')),
    )
    expect(['Asia/Kolkata', 'Asia/Calcutta']).toContain(name)
    expect(written).toBe(`now=1970-01-01T05:30:00+05:30,offset=+05:30,tz=${name},tz_enabled=false,min=,max=`)
  })
})
