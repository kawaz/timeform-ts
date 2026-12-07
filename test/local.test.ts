// 仕様「オフセットの扱い」と API 1 のローカルのオフセットの扱い、API 1.4 hasLocalOffsetChange
// 実行環境のタイムゾーンを変えて確かめるため、TZ を指定した別のプロセスで評価する
import { describe, expect, test } from 'bun:test'
import { hasLocalOffsetChange } from '../src/ms/index.ts'

const MODULE = new URL('../src/ms/index.ts', import.meta.url).pathname
const LOCAL = new URL('../src/core/local.ts', import.meta.url).pathname

function runWithTz(tz: string, body: string): unknown {
  const script = `import * as t from ${JSON.stringify(MODULE)}\nimport * as l from ${JSON.stringify(LOCAL)}\nconsole.log(JSON.stringify(await (async () => { ${body} })()))`
  const proc = Bun.spawnSync([process.execPath, '-e', script], { env: { ...process.env, TZ: tz } })
  if (proc.exitCode !== 0) throw new Error(proc.stderr.toString())
  return JSON.parse(proc.stdout.toString())
}

describe('API 1.4 hasLocalOffsetChange (実行環境のタイムゾーンごと)', () => {
  test.each([
    ['UTC', 2026, false],
    ['Asia/Tokyo', 2026, false],
    ['Asia/Kolkata', 2026, false],
    ['Europe/Berlin', 2026, true],
    ['America/New_York', 2026, true],
    ['Australia/Lord_Howe', 2026, true], // 30 分の夏時間
    ['Asia/Tokyo', 1950, true], // 日本の夏時間 (1948–1951)
    ['Asia/Tokyo', 1887, false], // 地方平均時のまま変わらない
    // 範囲の上端の年。最後の日 (275760-09-13T00:00Z) を正のオフセットで見たローカルの時刻は Date の上限を超えるが、オフセットは読める
    ['Asia/Tokyo', 275760, false],
    ['Pacific/Kiritimati', 275760, false],
    ['UTC', 275760, false],
    ['America/New_York', 275760, true],
  ] as const)('TZ=%s の %d 年 → %s', (tz, year, expected) => {
    expect(runWithTz(tz, `return t.hasLocalOffsetChange(${year})`)).toBe(expected)
  })

  test('呼んだ時期によらない (夏時間のある地域では冬に呼んでも true)', () => {
    expect(runWithTz('Europe/Berlin', 'return t.hasLocalOffsetChange()')).toBe(true)
  })

  test('year が整数でない・範囲外なら RangeError', () => {
    for (const y of [2026.5, 0, -1, 275761, Number.NaN]) expect(() => hasLocalOffsetChange(y)).toThrow(RangeError)
    expect(typeof hasLocalOffsetChange(275760)).toBe('boolean')
    expect(typeof hasLocalOffsetChange(1)).toBe('boolean')
  })
})

describe('API 1 ローカルのオフセットの読み方', () => {
  test('オフセットを省略したコンテキストは、作る時点のローカルのオフセットと実行環境のタイムゾーン名を使う', () => {
    expect(runWithTz('Asia/Tokyo', `const p = t.newParserContext(); return [p.offset, p.tz]`)).toEqual(['+09:00', 'Asia/Tokyo'])
    expect(runWithTz('UTC', `const p = t.newParserContext(); return [p.offset, p.tz]`)).toEqual(['Z', 'UTC'])
    expect(runWithTz('Asia/Shanghai', `const p = t.newParserContext(); return [p.offset, p.tz]`)).toEqual(['+08:00', 'Asia/Shanghai'])
    // 名前は Intl が返すもの (Asia/Kolkata は ICU の正規の名前 Asia/Calcutta になる)
    expect(runWithTz('Asia/Kolkata', `const p = t.newParserContext(); return [p.offset, p.tz]`)).toEqual(['+05:30', 'Asia/Calcutta'])
  })

  test('実行環境のタイムゾーン名は初めて必要になったときに 1 回だけ読み、実行の途中で設定が変わっても読み直さない', () => {
    // 途中で TZ を変えると、オフセットは変わった後のもので読むが、名前は最初に読んだまま
    expect(
      runWithTz(
        'Asia/Tokyo',
        `const a = t.newParserContext({ now: 0 }); process.env.TZ = 'America/New_York'; const b = t.newParserContext({ now: 0 }); return [a.tz, b.offset, b.tz]`,
      ),
    ).toEqual(['Asia/Tokyo', '-05:00', 'Asia/Tokyo'])
    // オフセットを明示したコンテキストでは名前を読まないので、TZ を変えた後に初めて読む名前は変わった後のもの
    expect(
      runWithTz(
        'Asia/Tokyo',
        `const a = t.newParserContext({ now: 0, offset: '+09:00' }); process.env.TZ = 'America/New_York'; const b = t.newParserContext({ now: 0 }); return [a.tz ?? null, b.tz]`,
      ),
    ).toEqual([null, 'America/New_York'])
  })

  test('init.now に別の時刻を渡しても、読むのは実際の現在時刻でのオフセット', () => {
    // 1880 年の Asia/Tokyo は +09:18:59 だが、読むのは今の +09:00
    expect(runWithTz('Asia/Tokyo', `return t.newParserContext({ now: Date.UTC(1880, 0, 1) }).offset`)).toBe('+09:00')
  })

  test('秒まであるオフセットを落とさない (getTimezoneOffset() を使わない)', () => {
    expect(runWithTz('Asia/Tokyo', `return l.localOffsetSecondsAt(Date.UTC(1880, 0, 1))`)).toBe(9 * 3600 + 18 * 60 + 59)
    expect(runWithTz('America/New_York', `return l.localOffsetSecondsAt(Date.UTC(1880, 0, 1))`)).toBe(-(4 * 3600 + 56 * 60 + 2))
  })

  test('日時の範囲の端でもローカルのオフセットを読める', () => {
    expect(runWithTz('Asia/Tokyo', `return l.localOffsetSecondsAt(8.64e15)`)).toBe(9 * 3600)
    expect(runWithTz('Pacific/Kiritimati', `return l.localOffsetSecondsAt(8.64e15)`)).toBe(14 * 3600)
    expect(runWithTz('America/New_York', `return l.localOffsetSecondsAt(-62135596800000)`)).toBe(-(4 * 3600 + 56 * 60 + 2))
    // 1ms 未満の端数や負の時点でも、秒に切り捨てた時点で読む
    expect(runWithTz('Asia/Tokyo', `return l.localOffsetSecondsAt(-0.5)`)).toBe(9 * 3600)
  })

  test('オフセットを書かない日時は、固定のローカルのオフセットで読む (夏時間を考慮しない。仕様「オフセットの扱い」)', () => {
    // Europe/Berlin で 12 月に作ったコンテキスト (+01:00) では、7 月の日時も +01:00 で読む
    const r = runWithTz(
      'Europe/Berlin',
      `const off = l.localOffsetSecondsAt(Date.now()); const p = t.newParserContext({ now: 0 }); return [off, t.formatTimestamp(p.parseTimestamp('2026-07-01T12:00'), 'Z')]`,
    )
    const [off, v] = Array.isArray(r) ? r : []
    expect(v).toBe(off === 3600 ? '2026-07-01T11:00:00Z' : '2026-07-01T10:00:00Z')
  })

  test('format 系の関数で offset を省略すると、呼んだ時点のローカルのオフセット', () => {
    expect(runWithTz('Asia/Tokyo', `return t.formatTimestamp(0)`)).toBe('1970-01-01T09:00:00+09:00')
    expect(runWithTz('Asia/Tokyo', `return t.formatTimeRange({ since: 0, until: null })`)).toBe('1970-01-01T09:00:00+09:00..')
  })

  test('formatContextString の tz は、オフセットを省略した場合だけ実行環境のタイムゾーン名', () => {
    expect(runWithTz('Asia/Tokyo', `return t.formatContextString(t.newParserContext({ now: 0 }))`)).toBe(
      'now=1970-01-01T09:00:00+09:00,offset=+09:00,tz=Asia/Tokyo,tz_enabled=false,min=,max=',
    )
    expect(runWithTz('Asia/Tokyo', `return t.formatContextString(t.newParserContext({ now: 0, offset: '+09:00' }))`)).toBe(
      'now=1970-01-01T09:00:00+09:00,offset=+09:00,tz=,tz_enabled=false,min=,max=',
    )
  })
})
