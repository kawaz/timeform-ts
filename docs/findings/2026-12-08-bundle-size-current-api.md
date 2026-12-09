# 今の API の形での bundle の大きさ

## 概要

35b8d1b4 の時点の src (公開関数がすべて `defineApi(variant)` の返すオブジェクトを経由する形) で、1 つの名前だけを import した時の bundle の大きさを測った。何を 1 つ import しても、ほぼ全体 (minify 後で約 36KB、gzip で約 13KB) が入る。測定は仕様のリポの統括のセッション (2026-12-08) が行い、その結果を写した。

## 条件

- bun 1.4.4 (`bun build --minify --format=esm --target=browser`) と esbuild 0.28.2 (`--bundle --minify --format=esm --platform=neutral`)
- entry point は `export { <名前> } from '<src>/<版>/index.ts'` の 1 行のファイル。大きさは minify 後のバイト数と、`gzip -9` 後のバイト数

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
- `api` を経由せず core を直接呼ぶ entry point で測ると、`formatDuration` 相当は約 3.8KB (gzip 1.8KB)、`parseDuration` 相当は約 25KB (gzip 9.1KB) になった

## 原因 (2 層)

1. 最上位の `const api = defineApi(MS_VARIANT)` (src/ms/index.ts) と `new Evaluator(...)` (src/ms/variant.ts、src/temporal/variant.ts) は、bundler には副作用のある式に見えるので、何を import しても残る
2. 公開関数がすべて 1 つのオブジェクト `api` を経由するので、1 つ使えば `api` の持つ全クロージャが残る

## 確認方法

仕様のリポの一時ディレクトリにあった `measure2.sh` の手順 (entry point のファイルを作り、bun と esbuild で minify して `wc -c` と `gzip -9c | wc -c` を取る)。一時ディレクトリは消えるので、測り直す時は同じ手順で entry point のファイルを作る。

## 形ごとの比較 (試作)

仕様のリポの統括の worker が、35b8d1b4 の src の写しから 3 つの形を試作し、使い方 7 通りで大きさと速さを測った (2026-12-08)。試作は仕様のリポの一時ディレクトリにあり、10 日で消える。

- A: 今の形
- B: メソッドを残し、独立した関数を `api` 経由でなくした形 (評価器は class のまま)。Bfn は B の評価器を関数に分けたもの
- C: 関数だけの形。最後の引数で `ParserContext | ParserContextInit | undefined` を受ける (評価器は関数版)

### 大きさ (/ms、bun build --minify、バイト / gzip 後)

esbuild は約 500 バイト小さいだけで同じ傾向。/temporal もほぼ同じ。

| 使い方 | A | B | Bfn | C |
|---|---|---|---|---|
| U1 表示だけ | 36803 / 13030 | 6548 / 2965 | 6548 / 2965 | 6548 / 2963 |
| U2 既定のコンテキストで区間を 1 回解釈 | 36731 / 13011 | 27326 / 9799 | 27003 / 9737 | 27255 / 9852 |
| U3 コンテキストを作って繰り返し解釈 | 36863 / 13056 | 29293 / 10387 | 28940 / 10310 | 27739 / 9975 |
| U4 resolveTimestamp の後に apply を 2 回 | (無い) | 27996 / 10014 | 27488 / 9889 | 27732 / 9999 |
| U5 コンテキストの文字列と環境変数から読む | 36894 / 13061 | 31066 / 11051 | 30705 / 10969 | 29370 / 10612 |
| U6 Safe 版で検査 | 36865 / 13056 | 27509 / 9876 | 26998 / 9749 | 27250 / 9862 |
| U7 全部 | 38819 / 13443 | 40445 / 13949 | 40069 / 13871 | 39687 / 13815 |

出力の実物で確かめたこと:

- C の U2 が Bfn より約 250 バイト大きいのは、`instanceof` で見分けるための class が入るため
- C の U3・U5 が約 1.2〜1.7KB 小さいのは、B ではコンテキストを作ると Context の 12 個のメソッドが全部入るため
- どの形でも、解釈を使うと Parser の class 全体が入る。コンテキストを作ると定義域を解決するので、区間の解決も入る
- parser.ts の最上位の `UNIT_TOKENS` (`[...].map().sort()`) が副作用のある式として残り、表示だけの bundle にも単位の表が入っていた。関数にして PURE を付けると U1 が 7343 から 6548 に減った
- 評価器の class を関数に分けた効果は、minify 後で約 300〜500 バイト、gzip 後で約 60〜140 バイト
- 未確認: U2 の約 27KB の内訳、`sideEffects: false` を付けてパッケージとして import した場合

### 速さ (/ms、bun、1 回あたり ns)

- 形の差は、同じ形を 2 巡した時の差 (典型 5〜10%、外れ値 45%) に埋もれて区別できなかった。例: 作っておいたコンテキストで `-1h` を解釈すると、A 707 / 721、B 819 / 752、Bfn 731 / 709、C 769 / 739
- 既定のコンテキストは、init を渡す場合より約 100〜200ns 遅い (オフセットを省略するとローカルのオフセットを読むため、という推論)
- 型ガード単体は、測定の分解能 (約 1ns) より小さい

### 試作で出た点

- C で、型を迂回して /temporal のコンテキストを /ms の関数に渡すと、`instanceof` を通ってしまい TypeError (BigInt の混在) になる。branded type の brand を版ごとに分ければ防げる
- C の `ParserContext` を class の型にすると、エディタに class の名前が出る。class を使わない brand にすれば、U2 の約 250 バイトも消えるかもしれない (未確認)
- B は Context のメソッドと独立した関数が同じ処理を 2 通り持つ
- apply に `''` や `1h` を渡すと、parseTimestamp 向けの文言 (now に向けた案内) で syntax になり、apply の文脈に合わない
