# timeform-ts 設計

[timeform 仕様](https://github.com/kawaz/timeform/blob/main/docs/SPEC-ja.md)（基本版）の TypeScript 実装 `@kawaz/timeform` の設計書。文法と意味は仕様に委ね、本書では TypeScript での値表現・公開 API・内部構造・テスト方針を定める。仕様の節は見出し名（例: 仕様「期間の評価」）で参照する。

## 目的と対象範囲

### 目的

- 仕様の基本版（固定 UTC オフセット）の文字列を、JS でそのまま扱える値へ解釈し、仕様の形式へ出力できるようにする
- JS の利用者が独自の型や作法を覚えずに使えるようにする（値は `Date.now()` や `new Date(ms)` とそのまま連携できる）

### 対象範囲

- **対象**: 仕様の基本版の全機能（期間・日時・区間の解釈、解決時のオフセット、起点を与えた演算の適用、定義域、出力と正規化、コンテキスト文字列、エラー分類）
- **対象外**: 仕様のタイムゾーンあり版、Temporal 型で値を持つ版、npm 公開用の配布形式（JS / 型定義の出力）。いずれも本設計の上に後から追加できるが、後述の制約（バンドルサイズ・公開 API 数）を守るため、先行して抽象を設けない

## 設計上の制約（増やさないもの）

目的と同等に優先する制約。機能や API の追加を検討する際は、以下に反しないかを先に確認する。

| 増やさないもの | 基準 |
|---|---|
| 利用者のバンドルサイズ | import した関数とその実行時依存だけがバンドルに入り、未使用の関数やエラー文言を含めない |
| 公開する名前の数 | `src/index.ts` から export する関数・型・クラスの数を抑える |
| 独自の値の型 | 値の読み書きのために利用者が覚えるクラスや branded type を設けない |
| 実行時の依存 | `dependencies` は 0 件を維持する |
| 同一概念の重複プロパティ | 1 つの概念を文字列と数値など複数プロパティで公開しない（片方だけ書き換えた不整合を防ぐ） |

## 値の表現

| 概念 | 型 | 内容 |
|---|---|---|
| 日時 | `number` | epoch（`1970-01-01T00:00:00Z`）からの ms。小数部も持つ |
| 期間 | `number` | 符号付き ms。小数部も持つ |
| 区間 | `{ since: number \| null; until: number \| null }` | 半開区間 `[since, until)`。`null` はその側が無制限。両端が非 `null` で `since >= until` なら空区間 |
| オフセット | `string` | `Z` / `z` / `±HH:MM` / `±HHMM` / `±HH:MM:SS` / `±HHMMSS` のいずれか |

- 仕様「数値型と精度」の「小数も持てる実装」に該当し、1 ms 未満は小数部で表現する（`500us` は `0.5`）。
- 区間の無制限に `Infinity` ではなく `null` を使うのは、`JSON.stringify` でそのまま往復でき、型によって無制限の分岐処理を強制できるため（`Infinity` は JSON で `null` になり、`new Date(Infinity)` は不正な日時になる）。

### 値の範囲

- **日時**: `0001-01-01T00:00:00Z` 〜 `275760-09-13T00:00:00Z`（$8.64 \times 10^{15}$ ms、`Date` の上限）
  - 下限を 0001 年とするのは、最小オフセット（`-23:59:59`）で出力しても年が 0 以上に収まり、出力文字列をそのまま再解釈できるため。
- **期間**: 絶対値が $2^{53} - 1$ ms（`Number.MAX_SAFE_INTEGER`）以内
- 範囲外は `out_of_range` とする。式の評価途中で範囲を超えた場合も同様。

### 精度の制限

計算は `number`（IEEE 754 倍精度浮動小数点数）で行うため、以下のケースでは最下位桁が 10 進厳密値とずれることがある。これは本実装の制限として許容する。

- 有効数字が 15 桁を超える数を書いた場合
- 1 ns 未満の端数を持つ項を複数加算した場合
- 日時の値（2026 年付近の epoch ms は約 $1.8 \times 10^{12}$ であり、区別できる最小刻みは約 240 ns）

日常的な入力（`1h30m`、`1.15h`、`0.5ms`、`0.1ms0.2ms` など）では誤差が出ないよう、後述の「数値の読み取り」の方法で計算する。

## 公開 API

すべて `@kawaz/timeform` からの named export とする。未使用の操作がバンドルに含まれるのを防ぐため、クラスメソッドは持たない。

### コンテキスト

```ts
type Context = {
  now?: number | Date | string   // number は epoch ms、string は日時の式 ("-1d", "now+1Y")。省略時は実際の現在時刻
  offset?: string                // 省略時は実行環境のローカルオフセット
  min?: number | string          // 定義域の下端。number は epoch ms、string は端点の式 ("30d", "now/D")
  max?: number | string          // 定義域の上端
}
type ResolvedContext = Context & { now: number; offset: string }

resolveContext(ctx?: Context): ResolvedContext
```

`resolveContext` は仕様「読み込み」と同じ順序でコンテキストを解決する。

```mermaid
flowchart LR
  C["Context (設定)"] --> O["1. offset 確定 (省略時はローカル)"]
  O --> N["2. now を ms に解決"]
  N --> M["3. min / max を検証 (式のまま保持)"]
  M --> R["ResolvedContext"]
```

- **役割の分離**: `Context` はアプリケーションが保持する設定オブジェクトであり、例えば `now: 'now+1Y'`（「来年の今を now とする」）は `resolveContext` を通すたびにその時点の現在時刻から解決される。`ResolvedContext` は 1 回の処理単位（CLI 引数一式など）で共有する値で、`now` を ms に、`offset` を仕様「日時の出力」の正規形（`Z`、`+09:00`、`+09:18:59`）に固定する。
- **`min` / `max` を式のまま残す理由**: `min` と `max` は `now` に依存するため、`resolveContext` では構文・評価の検証のみ行い、解決後の値は保持しない。これにより `{ ...resolved, now: 別の値 }` と `now` だけ差し替えても、新しい `now` で定義域が再解決される（コンテキスト文字列に `,now=` を足して使い回す場合と同じ振る舞い）。
- **型の互換性**: `ResolvedContext` は `Context` に代入可能であり、どの関数にもそのまま渡せる。両者を区別するクラスや branded type は持たない。
- **省略と空文字列**: `ctx` を取るすべての関数は、受け取った `Context` を同じ規則で解決してから使う。`ctx` を省略した場合は呼び出しごとに既定値（実際の現在時刻・ローカルオフセット・定義域なし）を使う。文字列プロパティ（`offset`・`min`・`max`・`now`）の空文字列は省略と同等とする（環境変数などで値を打ち消せるようにするため）。
- **ローカルオフセットの取得**: 解決時点の `new Date().getTimezoneOffset()`（分単位）から取得する。秒単位を含むローカルオフセットは取得できないが、現在該当する地域がないため許容する。
- **エラー**: 不正なオフセット、`now`・`min`・`max` の式の誤り、`NaN` や範囲外の `now` はすべて `invalid_context` とする。

### 解釈

```ts
type TimeRange = { since: number | null; until: number | null }

parseDuration(s: string): number
parseTimestamp(s: string, ctx?: Context): number
parseTimeRange(s: string, ctx?: Context): TimeRange
parseTimeRangeFromEnds(since: string | undefined, until: string | undefined, ctx?: Context): TimeRange
```

- 失敗時は `TimeformError` を throw する。
- `parseTimeRangeFromEnds` は CLI の `--since` / `--until` のように端点が別々に渡される用途向け。端点の省略には `undefined` を使い、空文字列は `syntax` エラーとする（`--since "$SINCE"` で未設定変数が空展開された事故を省略と誤認しないため）。
- 定義域（仕様「定義域」）は `parseTimeRange` と `parseTimeRangeFromEnds` の結果に適用する。

### 解決時のオフセットと演算の適用

```ts
type ResolvedTimestamp = { timestamp: number; offset: string }
type ResolvedTimeRange = { since: ResolvedTimestamp | null; until: ResolvedTimestamp | null }

resolveTimestamp(s: string, ctx?: Context): ResolvedTimestamp
resolveTimeRange(s: string, ctx?: Context): ResolvedTimeRange
resolveTimeRangeFromEnds(since: string | undefined, until: string | undefined, ctx?: Context): ResolvedTimeRange

apply(base: number, expr: string, ctx?: Context): number
resolveApply(base: number, expr: string, ctx?: Context): ResolvedTimestamp
```

- `resolve*` 系は値とあわせて仕様「解決時のオフセット」を返す。`parse*` 系は同じ評価結果から値だけを返すため、両者の値は常に一致する。
- `apply` / `resolveApply` は `base` を起点に、演算で始まる式（`+1M`、`/D`、`T09:00` など）を評価する（仕様「起点を与えた演算の適用」）。`ctx` のうち `offset` のみを使い、`now` は使わない。演算で始まらない式は `syntax` エラーとする。
- 入力のオフセットを引き継いで演算を続けるには、解決時のオフセットを次の `ctx` に渡す。

```ts
const a = resolveTimestamp('2026-01-31T23:30+01:00')
const b = resolveApply(a.timestamp, '+1M', { offset: a.offset })   // +01:00 の暦で 1 か月後
formatTimestamp(b.timestamp, b.offset)
```

### 出力と正規化

```ts
formatTimestamp(ts: number, offset?: string): string
formatTimeRange(r: TimeRange, offset?: string): string
formatDuration(d: number, opts?: FormatDurationOptions): string   // 表示用 (仕様「期間の表示」)
stringifyDuration(d: number): string                               // 再解釈可能な形式 (仕様「正規化」: "1h30m", "0s-1h30m")

normalizeTimestamp(s: string, ctx?: Context): string
normalizeDuration(s: string): string
normalizeTimeRange(s: string, ctx?: Context): string
```

- `offset` を省略した場合は呼び出し時点のローカルオフセットで出力する。`normalize*` 系はコンテキストのオフセットで出力する。
- `FormatDurationOptions` のプロパティと既定値は仕様「期間の表示」に従う（`maxUnits`、`maxUnit`、`minUnit`、`digits`、`padUnits`、`padFirstUnit`、`padDigits`、`roundingMode`）。
- 不正なオプション・不正な `offset`・`NaN`・`Infinity`・範囲外の値を渡した場合は `RangeError` を throw する。入力文字列の誤り（`TimeformError`）と呼び出し側プログラムの誤りを区別するため（`Intl.NumberFormat` と同じ方針）。

### コンテキスト文字列

```ts
parseContextString(s: string, base?: Context): Context
formatContextString(ctx?: Context): string
readContextEnv(base?: Context, env?: Record<string, string | undefined>): Context
```

- `parseContextString` は仕様「コンテキスト文字列」を解釈し、`base`（アプリケーションの既定コンテキスト）をキー単位で上書きした `Context` を返す。`now`・`min`・`max` は式の文字列のまま格納する（解決は `resolveContext` が担う）。
- `tz` は無視し、`tz_enabled` は値を検証（`true`・`false`・空以外は `invalid_context`）した上で無視する。`offset`・`tz`・`tz_enabled` のいずれかが指定されていれば `base` の `offset` は引き継がない（仕様「キーと上書きの規則」）。
- `formatContextString` は 6 キーすべてを書き出す。`now` はオフセット付き日時、`min` と `max` は指定された式のまま（`number` で渡された場合は日時に変換）、`tz` は常に空、`tz_enabled` は常に `false` とする。
  - `tz` を常に空とするのは、実行環境のタイムゾーン名を記録しようとすると「`offset` が省略されたか」を `ResolvedContext` に別プロパティで持つ必要が生じ、`offset` を上書きした際に不整合が起きるため（「同一概念の重複プロパティ」に反する）。仕様上、タイムゾーン名が分からない実装は `tz` を空にしてよい。
- `readContextEnv` は環境変数 `TIMEFORM_CONTEXT` を読む。ライブラリが暗黙に環境変数を参照することはない。`env` を省略し実行環境に `process.env` がない場合は `base` をそのまま返す。

### エラー

```ts
class TimeformError extends Error {
  kind: 'syntax' | 'invalid_datetime' | 'out_of_range' | 'missing_sign'
      | 'range_without_anchor' | 'clock_mismatch' | 'invalid_context'   // 仕様「エラー分類」
  reason: ErrorReason    // kind を細分化した理由コード ("misspelled_unit", "week_truncation" などの union)
  input: string          // 失敗した入力文字列
  index: number          // input 内の位置 (UTF-16 code unit、0 始まり)
}

explainError(e: TimeformError): string      // 原因と対処法 (英語)
explainErrorJa(e: TimeformError): string    // 原因と対処法 (日本語)
setErrorExplainer(explain: ((e: TimeformError) => string) | undefined): void

type Result<T> =
  | { ok: true; value: T; error: undefined }
  | { ok: false; value: undefined; error: TimeformError }
safe<A extends readonly unknown[], R>(fn: (...args: A) => R): (...args: A) => Result<R>
```

- **案内文の分離**: パーサは `kind`・`reason`・`input`・`index` のみでエラーを生成し、詳細な案内文（「`msec` は使えない。ミリ秒は `500ms` と書く」など）を持たない。案内文は `explainError` / `explainErrorJa` が組み立てることで、未使用時に文言がバンドルへ混入するのを防ぐ。
- **既定の `message` と差し替え**: 既定の `message` は `kind` と位置のみの短い英語（例: `syntax error at 3: 500msec`）。`setErrorExplainer(explainError)` を呼ぶと、以降に生成される `TimeformError` の `message` が案内文になる（`e.message` のみを表示するアプリ向け）。`undefined` を渡すと既定に戻る。
  - これはモジュール内に 1 つだけ持つ可変状態であり、同一バンドル内の全呼び出しに効く。ライブラリ側からは呼ばず、個別に `explainError(e)` を使うこと。
- **`safe(fn)`**: `fn` が `TimeformError` を throw した場合に失敗の `Result` を返すラッパーを作る（例: `safe(parseDuration)(s).value ?? 既定値`）。`TimeformError` 以外の例外はそのまま throw する。公開 API 数を抑えるため、関数ごとの Safe 版は設けない。

### ローカルオフセットの変化検知

```ts
hasLocalOffsetChange(year?: number): boolean
```

- 実行環境のローカルオフセットが対象年（UTC の 1 月 1 日 〜 12 月 31 日）の途中で変化する場合に `true` を返す（仕様「オフセットの扱い」における、影響を受ける利用者への警告判定用）。
- 対象年の全日付の UTC 00:00 におけるローカルオフセットを `Date` から取得し、1 日でも異なる値があれば `true` とする（夏時間期間が約 1 か月しかない地域も検知するため、1 月と 7 月の 2 点比較はしない）。

## 内部設計

### 実装規約

- モジュールのトップレベルには関数宣言・型・リテラル定数のみを置き、関数呼び出しを伴う式（`[...].map(...)`、`new X()` など）を書かない（バンドラが副作用ありとみなし、未使用でもバンドルに残るため）。
- パーサのコードにエラー案内文を書かない。
- `BigInt` は使用しない。クラス定義は `TimeformError` のみとする。

### モジュール構成

モジュール間の依存は一方向の DAG に保つ。`index.ts` は公開モジュールの再 export のみを行う。

```mermaid
flowchart TD
  normalize["normalize.ts"]
  context_string["context-string.ts"]
  timestamp["timestamp.ts"]
  range["range.ts"]
  duration["duration.ts"]
  context["context.ts"]
  point["point.ts (非公開)"]
  scan["scan.ts (非公開)"]
  format_timestamp["format-timestamp.ts"]
  explain["explain.ts / explain-ja.ts"]
  error["error.ts"]
  calendar["calendar.ts (非公開)"]
  format_duration["format-duration.ts"]
  local["local.ts"]

  normalize --> duration
  normalize --> timestamp
  normalize --> range
  normalize --> format_duration
  normalize --> format_timestamp

  context_string --> context
  context_string --> format_timestamp

  timestamp --> context
  timestamp --> point
  range --> context
  range --> point
  context --> point

  point --> scan
  point --> calendar
  duration --> scan
  scan --> error
  explain --> error
  format_timestamp --> calendar
```

`point.ts` は `Context` を知らず、`now`（ms）とオフセット（秒）のみを受け取る。コンテキストの `now` の式も日時の式であるため、`context.ts` が `point.ts` を呼ぶ一方向の依存にそろえて循環を防ぐ。また、`format-duration.ts`・`local.ts`・`duration.ts`・`explain*.ts` の境界が分離されているため、単体 import 時に不要なコードがバンドルに入らない。

| モジュール | 役割・主な公開関数 |
|---|---|
| `error.ts` | `TimeformError`、`setErrorExplainer`、`safe` |
| `explain.ts`、`explain-ja.ts` | `explainError`、`explainErrorJa` |
| `scan.ts` | 先頭からの字句読み取り（数字列・単位・オフセット・角括弧注記）、数と単位の ms 計算（非公開） |
| `duration.ts` | `parseDuration` |
| `calendar.ts` | 年・月・日・時・分・秒と epoch ms の相互変換、月の加減算（`Date` の UTC メソッドを使用、非公開） |
| `point.ts` | 日時の式の構文解析と、`now`（ms）・オフセット（秒）による評価（非公開） |
| `context.ts` | `resolveContext`、ローカルオフセットの読み取り |
| `timestamp.ts` | `parseTimestamp`、`resolveTimestamp`、`apply`、`resolveApply` |
| `range.ts` | 区間の端点解決、定義域との共通部分（`parseTimeRange` など） |
| `context-string.ts` | `parseContextString`、`formatContextString`、`readContextEnv` |
| `format-timestamp.ts` | `formatTimestamp`、`formatTimeRange` |
| `format-duration.ts` | `formatDuration`、`stringifyDuration` |
| `normalize.ts` | `normalizeTimestamp`、`normalizeDuration`、`normalizeTimeRange` |
| `local.ts` | `hasLocalOffsetChange` |
| `index.ts` | 公開モジュールの再 export のみ |

### 解釈の流れ

日時・区間の解釈は次の 2 段階（構文解析 → 評価）で行う。構文解析と評価を分けるのは、区間の両端を読み終えるまで評価順が決まらないためである。

```mermaid
flowchart TD
  In["入力文字列"] --> Len["1. 長さ検査 (256 code points 以内)"]
  Len --> Parse["2. 1 パス構文解析 (起点と演算列の plain object を構築)"]
  Parse --> Ctx["3. コンテキスト解決 (offset → now → min / max 検証)"]
  Ctx --> Kind{"種別"}
  Kind -->|日時| EvalP["4. 起点から演算を左から順に適用 (解決時オフセットを持ち回る)"]
  Kind -->|区間| EvalR1["4a. 独立した端点を評価"]
  EvalR1 --> EvalR2["4b. 他方依存の端点 (Duration・時刻のみ起点) を評価"]
  EvalR2 --> Domain["5. 定義域との共通部分を取る"]
```

### 数値の読み取り

数と単位の積および合計は次のように計算し、日常的な入力での浮動小数点誤差を防ぐ。

1. **小数部なし**: 整数値 $n$ と単位の ms $u$ について $n \times u$ を計算する（`number` の整数演算で正確）。
2. **小数部あり（小数点以下 $k$ 桁）**: 小数点を除いた整数を $m$ として $m \times u / 10^k$ を計算する。`1.15h` は `Number("1.15") * 3600000` だと `4139999.9999999995` になるが、$115 \times 3600000 / 100 = 4140000$ と正確になる。
3. **1 ms 未満の端数**: 手順 2 の結果に 1 ms 未満の端数がある項は、ns 単位の整数として別変数に累積し、最後に 1 回だけ $(\sum \mathrm{ns}) / 10^6$ を ms に加算する。これにより `0.1ms0.2ms` が `0.30000000000000004` ではなく `0.3` になる。
4. **フォールバック**: 手順 2・3 で途中の整数が $2^{53}$ を超える場合、および ns 単位でも整数にならない項は、通常の `number` の浮動小数点演算で加算する（「精度の制限」に該当）。

日時の小数秒は、先頭 3 桁を ms の整数部、残りを ms の小数部として `Number("<3桁>.<残り>")` で読む。

### 暦の計算

固定オフセットのみを扱うため、`epoch ms + オフセットの ms` を UTC 日時として `Date` に渡せば、そのオフセットでの年・月・日・時・分・秒を得られる。自前の暦変換は持たず、`Date` の UTC メソッドのみで計算する。

- 各フィールドから時刻を作る際は `setUTCFullYear(年, 月, 日)` と `setUTCHours(時, 分, 秒)` を使う。範囲外の日・時・分・秒は `Date` が上位フィールドへ繰り上げ、仕様「日時の各欄の値の扱い」と同じ結果になる（`Date.UTC` は年 0〜99 を 1900 年代と解釈するため使わない）。
- `Date` は ms の小数部を切り捨てるため、値を整数部と小数部に分けて整数部のみを `Date` に渡す。小数部は経過時間の加減算と暦単位の加減算では保持し、切り捨てと時刻設定では捨てる（仕様「演算のオフセットと数値変換」）。
- 暦単位の加減算の結果は、元の値に $\Delta d \times 86{,}400{,}000$（$\Delta d$ は移動日数）を加算した値とする。

### 出力

- **日時**: 整数部を `Date` で年・月・日・時・分・秒・ms に分解し、小数部は `String(値)` の小数点以降をそのまま ms の後ろに連結する（`String` は `number` を最短の 10 進表現にするため、仕様「日時の出力」の最短形を満たす）。
- **期間**: ms の整数部は `number` の整数演算で `d`・`h`・`m`・`s`・`ms` に分解する。1 ms 未満は `String(値)` の小数部文字列を 3 桁ずつ `us`・`ns` に分ける。`digits` の位置での丸めは数字列上で行う（整数部の除算は筆算と同様に 1 桁ずつ処理する）。

## テスト

- **仕様 fixture**: `test/fixtures/timeform/`（仕様リポジトリの commit を pin した写し）をすべて実行する。`resolved_zone` は `resolve*` 系で、`apply` は `resolveApply` で検証する。
  - 「精度の制限」により通らない fixture は写しを改変せず、`test/fixture-overrides.ts` に ID と理由を書いて除外する。除外対象は精度の制限に該当するもののみに限定し、一覧で件数を把握できるようにする。
- **API 単体テスト**: コンテキスト解決順、`{ ...resolved, now }` での定義域追従、`safe`、`setErrorExplainer`、`RangeError` を送出する引数などを個別に検証する。
- **バンドル検査**: 以下の 3 つの entry point をバンドラにかけ、サイズ上限と混入禁止コードを確認するテストを置く。サイズ上限は実装時の実測値 + 10% を個別に設定し、上限を引き上げる変更では理由をコミットメッセージに明記する。

| entry point（単体 import） | 含まれてはならないもの |
|---|---|
| `formatDuration` | 解釈コード（`range_without_anchor` 文字列など）、エラー案内文 |
| `parseDuration` | エラー案内文、日時の式のコード |
| `parseTimeRange` | エラー案内文 |

## 不採用とした設計案

| 案 | 採らない理由 |
|---|---|
| 値を整数の ms に丸める | `number` は小数を持てるため丸める必要がなく、仕様「型に収めるのに必要な分を超えて丸めない」に反する |
| 式中の数値を BigInt の 10 進数で厳密に合計する | 改善するのは 15 桁超の数と 1 ns 未満端数の合算における最下位桁のみで、日常的な入力に現れず実装と可読性の負担が大きい（「精度の制限」として許容する） |
| メソッドを持つコンテキストクラス | コンテキスト生成時に未使用メソッドまでバンドルに入り、関数とメソッドの 2 系統を公開することになる |
| 解決済みコンテキストに解決済み `min`・`max` や秒単位 `offset` を追加する | 元のプロパティだけ上書きした際に追加プロパティが古いまま残る（「同一概念の重複プロパティ」に反する） |
| 関数ごとの Safe 版（`parseDurationSafe` など） | 公開 API 数が 2 倍になる。`safe(fn)` 1 つで足りる |
| 解決時オフセットを返すかを引数で切り替える / `apply` を overload にする | 引数によって戻り値の型が変わり、`safe(fn)` の型推論でも overload は最後の signature しか拾えない |
| 値の型を差し替える抽象（`number` と Temporal で評価コードを共有） | 抽象層のコードが全利用者のバンドルに入る。Temporal 版を作る場合は共有せず別実装とする |
| 入力種別を自動判定する関数 | 利用者は入力欄ごとに種別を把握しているため用途がない |
