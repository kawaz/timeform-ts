# timeform テスト fixture

[English](README.md)

各言語の timeform 実装が仕様への適合性を検証するための、言語に依存しないテストケース集です。

## ファイル構成

- 基本版 ([docs/SPEC-ja.md](../docs/SPEC-ja.md)) 向け
  - `duration.json`: 期間の式
  - `timestamp.json`: 日時の式
  - `timerange.json`: 区間の式
  - `apply.json`: 起点を与えた演算の適用 ([起点を与えた演算の適用](../docs/SPEC-ja.md#起点を与えた演算の適用))
  - `context.json`: コンテキスト文字列を含む式
  - `auto.json`: 入力の種類の自動判定
  - `format_duration.json`: 期間の表示 ([期間の表示](../docs/SPEC-ja.md#期間の表示))
- タイムゾーンあり版 ([docs/SPEC-timezone-ja.md](../docs/SPEC-timezone-ja.md)) 固有
  - `timezone/timestamp.json`: タイムゾーン名・夏時間に関わる日時の式
  - `timezone/timerange.json`: タイムゾーン名・夏時間に関わる区間の式
  - `timezone/apply.json`: タイムゾーン名・夏時間に関わる演算の適用

## データ形式

各 JSON ファイルは、次の形式のオブジェクトからなる配列です (`section` と `note` は英語仕様書に合わせて英語で記述します)。

パース系の例:

```json
{
  "id": "ts-now-minus-1d-slash-d-plus-16h30m",
  "section": "Standalone Timestamp (Calendar Units, Truncation, and Time Setting)",
  "input": "now-1d/D+16h30m",
  "type": "timestamp",
  "context": "now=2026-11-30T15:20:45.5Z,offset=+00:00",
  "expect": {
    "normalized": "2026-11-29T16:30:00Z"
  },
  "note": "yesterday 16:30"
}
```

起点を与えた演算の適用 (`apply`) の例:

```json
{
  "id": "apply-plus-1m-clamp",
  "type": "apply",
  "base": "2026-01-31T23:30:00+01:00",
  "input": "+1M",
  "context": "now=2026-11-30T15:20:45.5Z,offset=+01:00",
  "expect": {
    "normalized": "2026-02-28T23:30:00+01:00",
    "resolved_zone": "+01:00"
  },
  "note": "Calendar month addition from base timestamp (base differs from context now)"
}
```

期間の表示 (`format_duration`) の例:

```json
{
  "id": "fmt-dur-round-expand-carry-h",
  "input": "59m59.9s",
  "type": "format_duration",
  "options": {
    "rounding_mode": "expand"
  },
  "expect": {
    "formatted": "1h0m"
  },
  "note": "Carry from rounding triggers unit re-selection (60m -> 1h)"
}
```

| フィールド | 必須 | 型 | 説明 |
|---|---|---|---|
| `id` | 必須 | string (slug) | 全 fixture ファイルを通じて一意な識別子 (`[a-z0-9-]+`)。実装側での上書き・除外・参照に使う。 |
| `section` | 任意 | string | 対応する英語仕様書の解決例の表の見出し (`Standalone Duration` など)。同じ見出しに複数の表がある場合は ` #1`、` #2` のように番号が付く。表に対応しない追加ケースでは省略する。 |
| `base` | `apply` のみ必須 (それ以外は不可) | string | `type: "apply"` で `now` の代わりに起点にする日時 (オフセット付きの RFC 3339 文字列)。 |
| `input` | 必須 | string | パース対象の入力文字列 (`apply` では演算で始まる式、`format_duration` では期間の式)。 |
| `type` | 必須 | `"timestamp" \| "duration" \| "timerange" \| "auto" \| "apply" \| "format_duration"` | テスト対象の種別。`"auto"` は [入力の判定](../docs/SPEC-ja.md#入力の判定と曖昧さの解消)、`"apply"` は [起点を与えた演算の適用](../docs/SPEC-ja.md#起点を与えた演算の適用)、`"format_duration"` は [期間の表示](../docs/SPEC-ja.md#期間の表示) を表す。 |
| `context` | `duration` と `format_duration` 以外は必須 | string | 解釈の基準に使う [コンテキスト文字列](../docs/SPEC-ja.md#6-コンテキスト文字列)。 |
| `options` | `format_duration` のみ任意 | object | `format_duration` に渡すオプション (キーは snake_case: `max_units`, `max_unit`, `min_unit`, `digits`, `pad_units`, `pad_first_unit`, `pad_digits`, `rounding_mode`)。省略した項目は既定値。 |
| `expect` | 必須 | object | 期待値。パース系と `apply` では `normalized` と `error`、表示系 (`format_duration`) では `formatted` と `error` のどちらか一方のみを持つ。 |
| `expect.type` | `type` が `"auto"` の成功時は必須 | `"timestamp" \| "duration" \| "timerange"` | 自動判定された種別。 |
| `expect.normalized` | パース系・`apply` の成功時は必須 | string | 10 進のまま計算した [正規化](../docs/SPEC-ja.md#正規化) 文字列。 |
| `expect.normalized_ns` | 任意 | string | 精度が ns の整数で持つ実装 ([数値型と精度](../docs/SPEC-ja.md#数値型と精度)) で `normalized` と結果が異なる場合の期待値。整数 ns 実装 (Go・Rust・TypeScript の Temporal 版など) ではこちらと比較する。 |
| `expect.resolved_zone` | 任意 (成功した `timestamp` / `apply` / `timerange` のみ) | `string \| { since: string \| null, until: string \| null }` | 期待される [解決時のオフセット](../docs/SPEC-ja.md#解決時のオフセット) (タイムゾーンあり版では [解決時のタイムゾーン](../docs/SPEC-timezone-ja.md#解決時のタイムゾーン))。`timestamp` と `apply` では正規化されたオフセット (`"Z"`, `"+01:00"`, `"+09:18:59"`) または IANA タイムゾーン名 (`"Europe/Berlin"`)。`timerange` では `{ "since": ..., "until": ... }` の形を取り、無制限の端点は `null`。 |
| `expect.formatted` | `format_duration` の成功時は必須 | string | 10 進のまま計算した表示用文字列。 |
| `expect.formatted_ns` | 任意 | string | 精度が ns の整数で持つ実装で `formatted` と結果が異なる場合の期待値。 |
| `expect.error` | 失敗時は必須 | `string \| string[]` | 期待される [エラー分類](../docs/SPEC-ja.md#7-エラー分類) (`format_duration` のオプション誤りは `"invalid_option"`)。複数のエラー分類が当てはまる入力では配列 (`["syntax", "invalid_datetime"]` など、2 件以上) で指定でき、そのいずれかを返せば適合とする。 |
| `note` | 任意 | string | テストケースの補足説明。 |

## 各言語実装での取り込みとカスタマイズ

扱える日時・期間の範囲や精度、オプションの表現は各言語の自然な型に合わせて実装が決めます。fixture の運用では次の形を推奨します。

- **仕様の写しはそのまま保つ**: 仕様リポジトリから取り込んだ `fixtures/` のコピー (例: `testdata/timeform/`) は改変せず、特定のコミットと一致していることを CI 等で検証できるようにする。
- **追加・上書き・除外は別の場所に置く**: 実装固有のテストケース (型固有の `out_of_range` 境界や言語 API 特有のオプション誤りなど) や、やむを得ず期待値を上書き・除外するケースは、コピーとは別のディレクトリ (例: `testdata/local/`) に置き、対象を `id` で指定する。
- **上書き・除外には理由を明記する**: 本来の仕様違反を隠さないよう、上書きや除外には必ず理由を記載し一覧で確認できるようにする。
- **整数 ns 実装向けの差分**: `normalized_ns` / `formatted_ns` は言語固有の上書きではなく実装の性質 (精度が ns の整数) による共通の期待値であり、該当する複数言語でそのまま共有できる。

## 整合性の検証

リポジトリルートで次を実行すると、全 fixture のスキーマ検証・`id` の一意性・重複チェックに加え、英語・日本語双方の仕様書の例示表との一致を検査します。

```sh
bun install --frozen-lockfile
bun scripts/lint-fixtures.ts
```
