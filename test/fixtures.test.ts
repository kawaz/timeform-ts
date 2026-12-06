// 仕様のリポ (kawaz/timeform) の fixture (基本版) を、/ms 版と /temporal 版で確かめる。
// fixture は test/fixtures/timeform/ に pin した写し (just update-fixtures <rev> で取り込む。pin した commit は test/fixtures/timeform.rev)。
// タイムゾーンあり版の fixture (test/fixtures/timeform/timezone/) は、タイムゾーンあり版を実装していないので読まない
import { describe, expect, test } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import * as v from 'valibot'
import type { Result } from '../src/core/error.ts'
import * as ms from '../src/ms/index.ts'
import * as temporal from '../src/temporal/index.ts'

const DIR = join(import.meta.dir, 'fixtures', 'timeform')

// fixture の形 (仕様のリポの scripts/lint-fixtures.ts のスキーマと同じ)
const FixtureSchema = v.strictObject({
  section: v.optional(v.pipe(v.string(), v.minLength(1))),
  input: v.string(),
  type: v.picklist(['timestamp', 'duration', 'timerange', 'auto']),
  context: v.optional(v.string()),
  expect: v.strictObject({
    type: v.optional(v.picklist(['timestamp', 'duration', 'timerange'])),
    normalized: v.optional(v.string()),
    normalized_ns: v.optional(v.string()),
    error: v.optional(v.string()),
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

// fixture の入力を正規化した文字列にした結果か、§4.6 の分類
type Outcome = { normalized: string } | { error: string }

function outcome(r: Result<string>): Outcome {
  return r.ok ? { normalized: r.value } : { error: r.error.kind }
}

function runMs(f: Fixture, type: 'timestamp' | 'duration' | 'timerange'): Outcome {
  if (type === 'duration') return outcome(ms.normalizeDurationSafe(f.input))
  const init = ms.parseContextStringSafe(f.context ?? '')
  if (!init.ok) return { error: init.error.kind }
  return outcome(type === 'timestamp' ? ms.normalizeTimestampSafe(f.input, init.value) : ms.normalizeTimeRangeSafe(f.input, init.value))
}

function runTemporal(f: Fixture, type: 'timestamp' | 'duration' | 'timerange'): Outcome {
  if (type === 'duration') return outcome(temporal.normalizeDurationSafe(f.input))
  const init = temporal.parseContextStringSafe(f.context ?? '')
  if (!init.ok) return { error: init.error.kind }
  return outcome(
    type === 'timestamp' ? temporal.normalizeTimestampSafe(f.input, init.value) : temporal.normalizeTimeRangeSafe(f.input, init.value),
  )
}

// 期待する結果。整数の ns で持つ実装 (/temporal) は normalized_ns があればそちらと比べる
function expected(f: Fixture, ns: boolean): Outcome {
  if (f.expect.error !== undefined) return { error: f.expect.error }
  const n = ns ? (f.expect.normalized_ns ?? f.expect.normalized) : f.expect.normalized
  if (n === undefined) throw new Error(`fixture に normalized も error も無い: ${f.input}`)
  return { normalized: n }
}

function title(f: Fixture): string {
  return `${f.section ?? '(表に無い例)'} | ${f.input}${f.context === undefined ? '' : ` | ${f.context}`}`
}

for (const file of FILES) {
  const fixtures = load(file)
  describe(`fixture ${file}`, () => {
    for (const f of fixtures) {
      const type = f.type
      if (type === 'auto') {
        // 入力の種類の自動判定 (§3.3) の API は timeform-ts に無い。飛ばしたことが出力に残るよう skip にする
        test.skip(`[auto: 自動判定の API が無いので飛ばす] ${title(f)}`, () => {})
        continue
      }
      test(`/ms ${title(f)}`, () => {
        expect(runMs(f, type)).toEqual(expected(f, false))
      })
      test(`/temporal ${title(f)}`, () => {
        expect(runTemporal(f, type)).toEqual(expected(f, true))
      })
    }
  })
}
