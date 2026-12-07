// 仕様のリポ (kawaz/timeform) の fixture (基本版) を、/ms 版と /temporal 版で確かめる。
// fixture は test/fixtures/timeform/ に pin した写し (just update-fixtures <rev> で取り込む。pin した commit は test/fixtures/timeform.rev)。
// タイムゾーンあり版の fixture (test/fixtures/timeform/timezone/) は、タイムゾーンあり版を実装していないので読まない
import { describe, expect, test } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import * as v from 'valibot'
import type { Result } from '../src/core/error.ts'
import type { FormatDurationOptions } from '../src/core/format.ts'
import * as ms from '../src/ms/index.ts'
import * as temporal from '../src/temporal/index.ts'

const DIR = join(import.meta.dir, 'fixtures', 'timeform')

// fixture の形 (仕様のリポの scripts/lint-fixtures.ts のスキーマと同じ)
const UnitSchema = v.picklist(['w', 'd', 'h', 'm', 's', 'ms', 'us', 'ns'])
const ZoneSchema = v.pipe(v.string(), v.minLength(1))
const FixtureSchema = v.strictObject({
  id: v.pipe(v.string(), v.regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)),
  section: v.optional(v.pipe(v.string(), v.minLength(1))),
  base: v.optional(v.pipe(v.string(), v.minLength(1))),
  input: v.string(),
  type: v.picklist(['timestamp', 'duration', 'timerange', 'auto', 'format_duration', 'apply']),
  context: v.optional(v.string()),
  options: v.optional(
    v.strictObject({
      max_units: v.optional(v.pipe(v.number(), v.integer())),
      max_unit: v.optional(UnitSchema),
      min_unit: v.optional(UnitSchema),
      digits: v.optional(v.pipe(v.number(), v.integer())),
      pad_units: v.optional(v.boolean()),
      pad_first_unit: v.optional(v.picklist(['0', ' '])),
      pad_digits: v.optional(v.boolean()),
      rounding_mode: v.optional(v.picklist(['trunc', 'expand', 'halfExpand', 'ceil', 'floor', 'halfEven'])),
    }),
  ),
  expect: v.strictObject({
    type: v.optional(v.picklist(['timestamp', 'duration', 'timerange'])),
    normalized: v.optional(v.string()),
    normalized_ns: v.optional(v.string()),
    resolved_zone: v.optional(v.union([ZoneSchema, v.strictObject({ since: v.nullable(ZoneSchema), until: v.nullable(ZoneSchema) })])),
    formatted: v.optional(v.string()),
    formatted_ns: v.optional(v.string()),
    error: v.optional(v.union([v.pipe(v.string(), v.minLength(1)), v.pipe(v.array(v.pipe(v.string(), v.minLength(1))), v.minLength(2))])),
  }),
  note: v.optional(v.string()),
})

type Fixture = v.InferOutput<typeof FixtureSchema>

function load(file: string): Fixture[] {
  return v.parse(v.array(FixtureSchema), JSON.parse(readFileSync(join(DIR, file), 'utf8')))
}

const FILES = readdirSync(DIR, { withFileTypes: true })
  .filter((e) => e.isFile() && e.name.endsWith('.json'))
  .map((e) => e.name)
  .sort()

// fixture の結果: 正規化・表示した文字列か、エラーの分類 (format 系の不正なオプションは invalid_option)
type Outcome = { value: string } | { error: string }

function outcome(r: Result<string>): Outcome {
  return r.ok ? { value: r.value } : { error: r.error.kind }
}

// fixture の options (snake_case) を FormatDurationOptions (camelCase) にする
function formatOptions(f: Fixture): FormatDurationOptions {
  const o = f.options ?? {}
  return {
    maxUnits: o.max_units,
    maxUnit: o.max_unit,
    minUnit: o.min_unit,
    digits: o.digits,
    padUnits: o.pad_units,
    padFirstUnit: o.pad_first_unit,
    padDigits: o.pad_digits,
    roundingMode: o.rounding_mode,
  }
}

// format 系の関数は不正なオプションに RangeError を throw する (API の §6.2)。fixture の invalid_option に当たる
function formatted(run: () => string): Outcome {
  try {
    return { value: run() }
  } catch (e) {
    if (e instanceof RangeError) return { error: 'invalid_option' }
    throw e
  }
}

type ParseType = 'timestamp' | 'duration' | 'timerange'

function runMs(f: Fixture, type: ParseType | 'format_duration'): Outcome {
  if (type === 'format_duration') {
    const d = ms.parseDurationSafe(f.input)
    return d.ok ? formatted(() => ms.formatDuration(d.value, formatOptions(f))) : { error: d.error.kind }
  }
  if (type === 'duration') return outcome(ms.normalizeDurationSafe(f.input))
  const init = ms.parseContextStringSafe(f.context ?? '')
  if (!init.ok) return { error: init.error.kind }
  return outcome(type === 'timestamp' ? ms.normalizeTimestampSafe(f.input, init.value) : ms.normalizeTimeRangeSafe(f.input, init.value))
}

function runTemporal(f: Fixture, type: ParseType | 'format_duration'): Outcome {
  if (type === 'format_duration') {
    const d = temporal.parseDurationSafe(f.input)
    return d.ok ? formatted(() => temporal.formatDuration(d.value, formatOptions(f))) : { error: d.error.kind }
  }
  if (type === 'duration') return outcome(temporal.normalizeDurationSafe(f.input))
  const init = temporal.parseContextStringSafe(f.context ?? '')
  if (!init.ok) return { error: init.error.kind }
  return outcome(
    type === 'timestamp' ? temporal.normalizeTimestampSafe(f.input, init.value) : temporal.normalizeTimeRangeSafe(f.input, init.value),
  )
}

// 期待する結果と比べる。整数の ns で持つ実装 (/temporal) は normalized_ns / formatted_ns があればそちらと比べる。
// error が配列なら、どれか 1 つの分類を報告すれば合格 (複数の分類が当てはまる入力)
function check(f: Fixture, got: Outcome, ns: boolean): void {
  const e = f.expect
  if (e.error !== undefined) {
    const kinds = typeof e.error === 'string' ? [e.error] : e.error
    expect('error' in got ? kinds : []).toContain('error' in got ? got.error : `(成功: ${'value' in got ? got.value : ''})`)
    return
  }
  const want = f.type === 'format_duration' ? (ns ? (e.formatted_ns ?? e.formatted) : e.formatted) : ns ? (e.normalized_ns ?? e.normalized) : e.normalized
  if (want === undefined) throw new Error(`fixture ${f.id} に期待値が無い`)
  expect(got).toEqual({ value: want })
}

for (const file of FILES) {
  const fixtures = load(file)
  describe(`fixture ${file}`, () => {
    for (const f of fixtures) {
      const type = f.type
      const title = `${f.id} | ${f.input}`
      if (type === 'auto') {
        // 入力の種類の自動判定の API は timeform-ts に無い。飛ばしたことが出力に残るよう skip にする
        test.skip(`[auto: 自動判定の API が無いので飛ばす] ${title}`, () => {})
        continue
      }
      if (type === 'apply') {
        // 起点を与えた演算の適用の TS の API の形が決まっていない (kawaz に確認中)
        test.skip(`[apply: 適用の API が未定なので飛ばす] ${title}`, () => {})
        continue
      }
      test(`/ms ${title}`, () => check(f, runMs(f, type), false))
      test(`/temporal ${title}`, () => check(f, runTemporal(f, type), true))
      if (f.expect.resolved_zone !== undefined) {
        // 解決時のオフセットを取り出す TS の API の形が決まっていない (kawaz に確認中)。値の比較は上のテストで行う
        test.skip(`[resolved_zone: 取り出す API が未定なので飛ばす] ${title}`, () => {})
      }
    }
  })
}
