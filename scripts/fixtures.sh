#!/usr/bin/env bash
# 仕様のリポ (kawaz/timeform) の fixtures/ を pin して test/fixtures/timeform/ に写す。
#
#   scripts/fixtures.sh update <rev>   rev の fixtures/ を写し、rev の commit hash を test/fixtures/timeform.rev に書く
#   scripts/fixtures.sh verify         写しが、test/fixtures/timeform.rev の commit の fixtures/ と一致するか確かめる
#
# 取り込み元は環境変数 TIMEFORM_SPEC_REPO (git の URL かローカルのパス。相対パスはこのリポの直下から)。
# 既定は隣に置いた仕様のリポのローカルの作業コピー。GitHub から取るなら https://github.com/kawaz/timeform.git を渡す。
# ローカルのパスなら rev に短い hash や bookmark も書ける。URL なら完全な commit hash か、ブランチ・タグの名前を書く。
set -euo pipefail

cd "$(dirname "$0")/.."
SRC="${TIMEFORM_SPEC_REPO:-../../timeform/main}"
DEST=test/fixtures/timeform
PIN=test/fixtures/timeform.rev

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

# rev の fixtures/ を $work/fixtures に取り出し、commit hash を $work/rev に書く
fetch() {
  local rev="$1"
  if [[ -d "$SRC" ]]; then
    rev="$(cd "$SRC" && git rev-parse --verify --quiet "${rev}^{commit}")" || {
      echo "取り込み元 $SRC に $1 が無い" >&2
      exit 1
    }
  fi
  local src="$SRC"
  [[ -d "$src" ]] && src="$(cd "$src" && pwd)"
  git init --quiet --bare "$work/repo"
  (cd "$work/repo" && git -c uploadpack.allowAnySHA1InWant=true fetch --quiet --depth=1 "$src" "$rev") || {
    echo "取り込み元 $SRC から $rev を取れない (URL の場合は完全な commit hash か、ブランチ・タグの名前を書く)" >&2
    exit 1
  }
  (cd "$work/repo" && git rev-parse 'FETCH_HEAD^{commit}') >"$work/rev"
  (cd "$work/repo" && git archive FETCH_HEAD fixtures) | tar -x -C "$work"
}

case "${1:-}" in
  update)
    [[ $# -eq 2 ]] || { echo "使い方: $0 update <rev>" >&2; exit 2; }
    fetch "$2"
    rm -rf "$DEST"
    mkdir -p "$(dirname "$DEST")"
    cp -R "$work/fixtures" "$DEST"
    cp "$work/rev" "$PIN"
    echo "test/fixtures/timeform/ を $(cat "$PIN") の fixtures/ にした"
    ;;
  verify)
    [[ -f "$PIN" ]] || { echo "$PIN が無い。先に just update-fixtures <rev> で取り込む" >&2; exit 1; }
    fetch "$(cat "$PIN")"
    if ! diff -r "$work/fixtures" "$DEST" >&2; then
      echo "test/fixtures/timeform/ が $(cat "$PIN") の fixtures/ と違う。手で書き換えず、just update-fixtures <rev> で取り込み直す" >&2
      exit 1
    fi
    echo "test/fixtures/timeform/ は $(cat "$PIN") の fixtures/ と一致する"
    ;;
  *)
    echo "使い方: $0 update <rev> | verify" >&2
    exit 2
    ;;
esac
