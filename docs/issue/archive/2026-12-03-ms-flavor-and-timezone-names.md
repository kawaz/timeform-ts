---
title: "値の型 (/ms 版) とタイムゾーン名を扱えるかどうかの結び付きを見直す"
status: resolved
category: task
created: 2026-12-03
origin: "自リポ TODO"
close_reason: implemented
close_ref: "docs/DESIGN-ja.md"
---

# 値の型 (/ms 版) とタイムゾーン名を扱えるかどうかの結び付きを見直す

## 概要

kawaz の指摘 (2026-12-03):「タイムゾーンと JS の ms 版は関係ない」。後で扱う、とのこと。

今の SPEC (§6) は、`@kawaz/timeform/ms` を「タイムゾーン名を扱えない実装」と決めている。値を number の ms で持つことと、タイムゾーン名を扱えるかどうかは、本来は別の軸。今は 2 つが 1 つの版に結び付いていて、角括弧の中のオフセット (`[+09:00]`) を残す理由の説明にも「`/ms` 版でも受け付けられるから」と版の事情を持ち出していた。

## 版の構成についての kawaz の発言 (2026-12-03)

- JS には Temporal は要らない。ms 版を通常の版にし、その上に `/temporal` が載る
- もう 1 つ、timezone 版を作る予定。今は詳細を聞かなくてよい、とのこと

## 見直す時の論点

- 値の型 (number の ms / Temporal) と、タイムゾーン名の扱い (扱える / 扱えない) を、別々に選べる形にするか
- `/ms` 版がタイムゾーン名を扱えないのは「Temporal に依存しない」ためだが、Intl だけでタイムゾーン名を解決できる範囲の調査が `docs/findings/2026-12-02-intl-timezone-without-tzdb.md` にある
- 角括弧の中のオフセット (`[+09:00]`) を文法に残すかどうかは、版の事情ではなく、Temporal の出力を貼れるようにするかどうかで決める

## TODO

- [ ] kawaz と方向を決める

## 結果

実装を書き直し、値の型ごとの版 (`/ms`、`/temporal`) をやめて number の ms だけの 1 パッケージにした。タイムゾーン名の扱いは `2026-12-09-tz-enabled-context-in-base-version.md` に引き継ぐ。
