# 今の API の形での bundle の大きさ

## 概要

35b8d1b4 の時点の src (公開関数がすべて `defineApi(variant)` の返すオブジェクトを経由する形) で、1 つの名前だけを import した時の bundle の大きさを測った。何を 1 つ import しても、ほぼ全体 (minify 後で約 36KB、gzip で約 13KB) が入る。測定は仕様のリポの統括のセッション (2026-12-08) が行い、その結果を写した。

## 条件

- bun 1.4.4 (`bun build --minify --format=esm --target=browser`) と esbuild 0.28.2 (`--bundle --minify --format=esm --platform=neutral`)
- 入口は `export { <名前> } from '<src>/<版>/index.ts'` の 1 行のファイル。大きさは minify 後のバイト数と、`gzip -9` 後のバイト数

## 結果 (/ms 版。/temporal 版もほぼ同じ)

| import するもの | bun | bun gzip | esbuild | esbuild gzip |
|---|---|---|---|---|
| `formatDuration` | 36,735 | 13,021 | 36,209 | 13,060 |
| `parseTimestamp` | 36,735 | 13,022 | 36,209 | 13,060 |
| `parseDuration` | 36,729 | 13,018 | 36,203 | 13,058 |
| `newParserContext` | 36,735 | 13,024 | 36,209 | 13,064 |
| `hasLocalOffsetChange` | 37,018 | 13,142 | 36,499 | 13,180 |
| `TimeformError` | 36,686 | 13,010 | 36,160 | 13,051 |
| 全部 (`export *`) | 38,819 | 13,446 | 38,296 | 13,488 |

- package.json に `"sideEffects": false` を足しても、大きさは変わらなかった
- `api` を経由せず core を直接呼ぶ入口で測ると、`formatDuration` 相当は約 3.8KB (gzip 1.8KB)、`parseDuration` 相当は約 25KB (gzip 9.1KB) になった

## 原因 (2 層)

1. 最上位の `const api = defineApi(MS_VARIANT)` (src/ms/index.ts) と `new Evaluator(...)` (src/ms/variant.ts、src/temporal/variant.ts) は、bundler には副作用のある式に見えるので、何を import しても残る
2. 公開関数がすべて 1 つのオブジェクト `api` を経由するので、1 つ使えば `api` の持つ全クロージャが残る

## 確認方法

仕様のリポの一時ディレクトリにあった `measure2.sh` の手順 (入口のファイルを作り、bun と esbuild で minify して `wc -c` と `gzip -9c | wc -c` を取る)。一時ディレクトリは消えるので、測り直す時は同じ手順で入口のファイルを作る。
