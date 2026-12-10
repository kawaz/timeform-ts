// DESIGN「テスト」のバンドル検査。1 つの関数だけを import した entry point を bun build --minify でバンドルし、
// 使わないコード (解釈のコード、日時の式のコード、エラー案内文) が入っていないことと、大きさの上限を確かめる。
// 上限は実装時の実測値 (minify 後のバイト数。formatDuration 3539、parseDuration 4678、parseTimeRange 18362、isWithinTimeRange 228) + 10%。
// 上限を引き上げる変更では、理由をコミットメッセージに書く
import { afterAll, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const INDEX = new URL('../src/index.ts', import.meta.url).pathname
const dir = mkdtempSync(join(tmpdir(), 'timeform-bundle-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

function bundle(name: string): string {
  const entry = join(dir, `${name}.ts`)
  writeFileSync(entry, `export { ${name} } from ${JSON.stringify(INDEX)}\n`)
  const proc = Bun.spawnSync([process.execPath, 'build', '--minify', '--format=esm', '--target=browser', entry])
  if (proc.exitCode !== 0) throw new Error(proc.stderr.toString())
  return proc.stdout.toString()
}

// explain.ts の案内文にだけ現れる文字列
const EXPLANATIONS = ['is not a unit', 'Write the month', 'cannot be interpreted', 'Invalid context value']
// 区間・日時の式の解釈にだけ現れる文字列 (理由コードと、暦の計算に使う Date のメソッド)
const TIMESTAMP_CODE = ['range_without_anchor', 'week_truncation', 'offset_after_now', 'setUTCFullYear']

describe.each([
  // formatDuration は解釈のコードも TimeformError も使わない
  ['formatDuration', 3893, [...EXPLANATIONS, ...TIMESTAMP_CODE, 'misspelled_unit', 'TimeformError']],
  // parseDuration は期間の式だけを読む
  ['parseDuration', 5146, [...EXPLANATIONS, ...TIMESTAMP_CODE]],
  ['parseTimeRange', 20199, EXPLANATIONS],
  // isWithinTimeRange は区間の値の比較だけで、解釈のコードも TimeformError も使わない
  ['isWithinTimeRange', 251, [...EXPLANATIONS, ...TIMESTAMP_CODE, 'misspelled_unit', 'TimeformError']],
] as const)('%s だけを import したバンドル', (name, limit, forbidden) => {
  const code = bundle(name)

  test(`${limit} バイト以下`, () => {
    expect(new TextEncoder().encode(code).length).toBeLessThanOrEqual(limit)
  })

  test.each(forbidden)('%p を含まない', (s) => {
    expect(code.includes(s)).toBe(false)
  })
})
