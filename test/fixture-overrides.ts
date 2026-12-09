// 仕様の fixture (test/fixtures/timeform/) のうち、この実装の精度の制限 (docs/DESIGN-ja.md「精度の制限」) で通らないものを id で除外する。
// 除外してよいのは精度の制限に当たるものだけで、理由を必ず書く。fixtures.test.ts は、除外した fixture が今も通らないこと
// (直ったら除外を外す) と、id が fixture に実在することも確かめる
export const FIXTURE_EXCLUSIONS: Readonly<Record<string, string>> = {
  // 2026-01-01 の epoch ms (約 1.77e12) の number で区別できる最小の刻みは約 240 ns なので、0.8 ns を足しても値が変わらない
  // (DESIGN「精度の制限」の日時の値)。期待値 2026-01-01T00:00:00.0000000008Z に対し 2026-01-01T00:00:00Z になる
  'apply-subns-round': '日時の値の精度 (2026 年付近の number の刻みは約 240 ns) より細かい 0.8 ns を足した',
}
