// 仕様のリポ (kawaz/timeform) の fixture (基本版) で、仕様への適合を確かめる。
// fixture は test/fixtures/timeform/ に pin した写し (just update-fixtures <rev> で取り込む。pin した commit は test/fixtures/timeform.rev)。
// 読まないもの: タイムゾーンあり版の fixture (timezone/ の下。この実装はタイムゾーンあり版を持たない) と、
// 入力の種類の自動判定の auto.json (DESIGN「不採用とした設計案」: 入力種別を自動判定する関数は持たない)
import { describe, expect, test } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import * as v from 'valibot'
import {
  apply,
  type Context,
  type FormatDurationOptions,
  formatDuration,
  formatTimestamp,
  normalizeDuration,
  normalizeTimeRange,
  normalizeTimestamp,
  parseContextString,
  parseDuration,
  parseTimestamp,
  resolveContext,
  resolveTimeRange,
  resolveTimestamp,
  TimeformError,
} from '../src/index.ts'
import { FIXTURE_EXCLUSIONS } from './fixture-overrides.ts'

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
  .filter((e) => e.isFile() && e.name.endsWith('.json') && e.name !== 'auto.json')
  .map((e) => e.name)
  .sort()

// fixture の結果: 正規化・表示した文字列と解決時のオフセットか、エラーの分類
type Zone = string | { since: string | null; until: string | null }
type Outcome = { value: string; zone?: Zone } | { error: string }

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

// TimeformError はエラーの分類に、format 系の関数が不正なオプションに throw する RangeError は invalid_option にする
function run(f: () => Outcome): Outcome {
  try {
    return f()
  } catch (e) {
    if (e instanceof TimeformError) return { error: e.kind }
    if (e instanceof RangeError) return { error: 'invalid_option' }
    throw e
  }
}

function outcome(f: Fixture): Outcome {
  return run(() => {
    switch (f.type) {
      case 'duration':
        return { value: normalizeDuration(f.input) }
      case 'format_duration':
        return { value: formatDuration(parseDuration(f.input), formatOptions(f)) }
      case 'timestamp': {
        const ctx: Context = parseContextString(f.context ?? '')
        const value = normalizeTimestamp(f.input, ctx)
        return { value, zone: resolveTimestamp(f.input, ctx).offset }
      }
      case 'timerange': {
        const ctx: Context = parseContextString(f.context ?? '')
        const value = normalizeTimeRange(f.input, ctx)
        const r = resolveTimeRange(f.input, ctx)
        return { value, zone: { since: r.since?.offset ?? null, until: r.until?.offset ?? null } }
      }
      case 'apply': {
        // base の値とコンテキストのオフセットの組を apply に渡す (組のオフセットで計算し、解決時のオフセットの組を返す)。
        // 正規化はコンテキストのオフセットで出力する
        const rc = resolveContext(parseContextString(f.context ?? ''))
        const r = apply({ timestamp: parseTimestamp(f.base ?? '', { now: 0, offset: 'Z' }), offset: rc.offset }, f.input, rc)
        return { value: formatTimestamp(r.timestamp, rc.offset), zone: r.offset }
      }
      case 'auto':
        throw new Error('auto.json は読まない')
    }
  })
}

// 期待する結果と比べる。この実装は小数も持てる実装なので normalized / formatted (10 進のまま計算した値) と比べる。
// error が配列なら、どれか 1 つの分類を報告すれば合格 (複数の分類が当てはまる入力)
function check(f: Fixture, got: Outcome): void {
  const e = f.expect
  if (e.error !== undefined) {
    const kinds = typeof e.error === 'string' ? [e.error] : e.error
    expect('error' in got ? kinds : []).toContain('error' in got ? got.error : `(成功: ${got.value})`)
    return
  }
  const want = f.type === 'format_duration' ? e.formatted : e.normalized
  if (want === undefined) throw new Error(`fixture ${f.id} に期待値が無い`)
  expect('error' in got ? got : got.value).toEqual(want)
  if (e.resolved_zone !== undefined) expect('zone' in got ? got.zone : undefined).toEqual(e.resolved_zone)
}

function passes(f: Fixture): boolean {
  try {
    check(f, outcome(f))
    return true
  } catch {
    return false
  }
}

const allIds = new Set<string>()

for (const file of FILES) {
  const fixtures = load(file)
  describe(`fixture ${file}`, () => {
    for (const f of fixtures) {
      allIds.add(f.id)
      const title = `${f.id} | ${f.input}`
      const excluded = FIXTURE_EXCLUSIONS[f.id]
      if (excluded !== undefined) {
        test.skip(`[除外: ${excluded}] ${title}`, () => {})
        // 除外は精度の制限で通らないものだけ。通るようになったら除外を外す
        test(`除外した fixture は今も通らない: ${f.id}`, () => expect(passes(f)).toBe(false))
        continue
      }
      test(title, () => check(f, outcome(f)))
    }
  })
}

test('除外の id はすべて fixture に実在する', () => {
  for (const id of Object.keys(FIXTURE_EXCLUSIONS)) expect(allIds.has(id) ? id : `(無い id: ${id})`).toBe(id)
})
