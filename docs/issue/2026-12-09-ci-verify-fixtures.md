---
title: "CI で fixture の pin を検証する"
status: open
category: task
created: 2026-12-09
origin: "自リポ TODO"
---

# CI で fixture の pin を検証する

## 概要

`.github/workflows/ci.yml` は `just verify-fixtures` (写しが pin した commit の `fixtures/` と一致するか) を回していない。`scripts/fixtures.sh` は `TIMEFORM_SPEC_REPO=https://github.com/kawaz/timeform.git` で GitHub から取れる作りだが、2026-12-09 に試したところ、pin している commit (`f4fd7336`) が GitHub に無く (仕様のリポで未 push)、取れなかった。

## TODO

- [ ] 仕様のリポが pin の commit を push した後に、CI に検証の step を足す
- [ ] CI で Node でもテストを回すか決める (`engines` は node 22 以上。今 Node で確かめているのは build 後の import だけ。テストは `bun:test` 前提)
