---
title: "tz_enabled=true のコンテキストを基本版で読んだ時に、アプリケーションが扱いを選べるようにする"
status: resolved
category: task
created: 2026-12-09
origin: "自リポ TODO"
close_reason: implemented
close_ref: "仕様 3b8c32b2 と docs/DESIGN-ja.md"
---

# tz_enabled=true のコンテキストを基本版で読んだ時に、アプリケーションが扱いを選べるようにする

## 概要

kawaz の指摘 (2026-12-09)。timeform のコンテキスト文字列は言語に依存しないデータなので、タイムゾーンあり版が書き出した `tz_enabled=true` の文字列を、基本版の実装も読めなければならない。今の設計 (`docs/DESIGN-ja.md`) は、仕様の基本版のとおり `tz` を読み捨てて `offset` だけで解釈するが、`tz_enabled=true` だったという事実も読んだ時に捨てる。

式のまま再実行する場合、コンテキストが同じでも `tz` を無視して `offset` だけで扱うと、夏時間をまたぐ日時などで元の結果と変わりうる。黙って近似すると間違いの元になる。

## 決めること

- アプリケーションが次のどちらかを選べる形にする
  - 正確に扱えないのでエラーにする
  - オフセットだけで扱うと決めて (上書きして) 使う
- 形の候補: `parseContextString` が読んだ `tz` と `tz_enabled` を `Context` に残し、アプリケーションが見て判断する
- タイムゾーンあり版を足す時に、同じ `Context` をそのまま渡せる形にするか

## TODO

- [ ] 基本版の実装が終わった後に、形を決めて足す

## 結果

仕様の側で形が決まった。`tz_enabled` のキーは無くなり、`tz` が「計算に使った時計」(固定のオフセットかタイムゾーン名) を表す。基本版は、`tz` が固定のオフセットなら `offset` と照合し、タイムゾーン名なら `offset` で計算する。書き出す時は `tz` に `offset` と同じ固定のオフセットを書くので、読んだ側は「規則を使わずに計算した結果」だと分かる。実装は `parseContextString` と `formatContextString`。
