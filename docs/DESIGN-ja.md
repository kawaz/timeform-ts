# timeform-ts 設計

[timeform 仕様](https://github.com/kawaz/timeform/blob/main/docs/SPEC-ja.md)（基本版）の TypeScript 実装 `timeform` の設計書。文法と意味は仕様に委ね、本書では TypeScript での値表現・公開 API・内部構造・テスト方針を定める。仕様の節は見出し名（例: 仕様「期間の評価」）で参照する。

## 目的と対象範囲

### 目的

- 仕様の基本版（固定 UTC オフセット）の文字列を、JS でそのまま扱える値へ解釈し、仕様の形式へ出力できるようにする
- JS の利用者が独自の型や作法を覚えずに使えるようにする（値は `Date.now()` や `new Date(ms)` とそのまま連携できる）

### 対象範囲

- **対象**: 仕様の基本版の全機能（期間・日時・区間の解釈、解決時のオフセット、起点を与えた演算の適用、定義域、出力と正規化、コンテキスト文字列、エラー分類）
- **今は扱わない**: 仕様のタイムゾーンあり版、Temporal 型で値を持つ版、npm 公開用の配布形式（JS / 型定義の出力）。いずれも後から足すが、後述の制約（バンドルサイズ・公開 API 数）を守るため、先行して抽象を設けない。コンテキスト文字列の `tz` がタイムゾーン名でも、仕様の基本版のとおり `offset` だけで解釈する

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
| オフセット | `string` | 引数では `Z` / `z` / `±HH:MM` / `±HHMM` / `±HH:MM:SS` / `±HHMMSS` のいずれかを受け付ける。戻り値では常に仕様「日時の出力」の形（`Z` / `±HH:MM` / `±HH:MM:SS`）にする |

- 仕様「数値型と精度」の「小数も持てる実装」に該当し、1 ms 未満は小数部で表現する（`500us` は `0.5`）。
- 区間の無制限に `Infinity` ではなく `null` を使うのは、`JSON.stringify` でそのまま往復でき、型によって無制限の分岐処理を強制できるため（`Infinity` は JSON で `null` になり、`new Date(Infinity)` は不正な日時になる）。

### 値の範囲

- **日時**: `0001-01-01T00:00:00Z` 〜 `275760-09-12T00:00:00Z`（`Date` の上限 $8.64 \times 10^{15}$ ms の 1 日前）
  - 下限を 0001 年とするのは、最小オフセット（`-23:59:59`）で出力しても年が 0 以上に収まり、出力文字列をそのまま再解釈できるため。
  - 上限を `Date` の上限の 1 日前とするのは、最大オフセット（`+23:59:59`）を足した値も `Date` の範囲に収まり、どのオフセットでも暦の計算と出力ができるため（「暦の計算」）。
- **期間**: 絶対値が $2^{53} - 1$ ms（`Number.MAX_SAFE_INTEGER`）以内
- 範囲外は `out_of_range` とする。式の評価途中で範囲を超えた場合も同様。

### 精度の制限

計算は `number`（IEEE 754 倍精度浮動小数点数）で行うため、以下のケースでは最下位桁が 10 進厳密値とずれることがある。これは本実装の制限として許容する。

- 有効数字が 15 桁を超える数を書いた場合
- 1 ns 未満の端数を持つ項を複数加算した場合
- 日時の値（2026 年付近の epoch ms は約 $1.8 \times 10^{12}$ であり、区別できる最小刻みは約 240 ns）。小数秒は最も近い値にするので、刻みより細かく書いた小数秒は書かれた秒の外に出ることがある（`2026-01-01T23:59:59.9999999Z` は `2026-01-02T00:00:00Z` になる）
- 絶対値が $2^{33}$ ms（約 99 日）を超え、かつ 1 ms 未満の端数を持つ期間。この大きさでは `number` が区別できる最小刻みが 1 ns を超える（`100d1ns` は `100d2ns` になる）
- 項の 1 つの絶対値が $2^{53}$ ns（約 104 日）を超え、かつ 1 ms 未満の端数を持つ期間の式（大きい項どうしを引いて小さい値にする式も含む。`123456789012345us-123456789012344us` は `0.001` にならない）
- 項の 1 つの絶対値が $2^{53}$ ms を超える期間の式（項どうしを引いた結果が範囲内でも、最後の桁がずれる）
- 1970 年より前で、1 ms 未満の端数を持つ日時の出力（小数秒が最短の形にならないことがある）

日常的な入力（`1h30m`、`1.15h`、`0.5ms`、`9us`、`0.1ms0.2ms` など）では誤差が出ないよう、後述の「数値の読み取り」の方法で計算する。

## 公開 API

すべて `timeform` からの named export とする。未使用の操作がバンドルに含まれるのを防ぐため、クラスメソッドは持たない。

### コンテキスト

```ts
type Context = {
  now?: string | number | Date | undefined   // number は epoch ms、string は日時の式 ("-1d", "now+1Y")。省略時は実際の現在時刻
  offset?: string | undefined                // 計算に使う固定のオフセット。省略時は tz から決まる
  tz?: string | null | undefined             // 計算に使った時計。固定のオフセットかタイムゾーン名。null は実行環境の時計
  min?: string | number | Date | undefined   // 定義域の下端。number は epoch ms、string は端点の式 ("30d", "now/D")
  max?: string | number | Date | undefined   // 定義域の上端
}
type ResolvedContext = Omit<Context, 'now' | 'offset' | 'tz'> & { now: number; offset: string }

resolveContext(ctx?: Context): ResolvedContext
```

`resolveContext` は仕様「読み込み」と同じ順序でコンテキストを解決する。

```mermaid
flowchart LR
  C["Context (設定)"] --> O["1. offset 確定 (tz と offset から時計を決める)"]
  O --> N["2. now を ms に解決"]
  N --> M["3. min / max を検証 (式のまま保持)"]
  M --> R["ResolvedContext"]
```

- **役割の分離**: `Context` はアプリケーションが保持する設定オブジェクトであり、例えば `now: 'now+1Y'`（「来年の今を now とする」）は `resolveContext` を通すたびにその時点の現在時刻から解決される。`ResolvedContext` は 1 回の処理単位（CLI 引数一式など）で共有する値で、`now` を ms に、`offset` を仕様「日時の出力」の正規形（`Z`、`+09:00`、`+09:18:59`）に固定する。
- **`min` / `max` を式のまま残す理由**: `min` と `max` は `now` に依存するため、`resolveContext` では構文・評価の検証のみ行い、解決後の値は保持しない。これにより `{ ...resolved, now: 別の値 }` と `now` だけ差し替えても、新しい `now` で定義域が再解決される（コンテキスト文字列に `,now=` を足して使い回す場合と同じ振る舞い）。
- **型の互換性**: `ResolvedContext` は `Context` に代入可能であり、どの関数にもそのまま渡せる。両者を区別するクラスや branded type は持たない。
- **省略と空文字列**: `ctx` を取るすべての関数は、最初に、受け取った `Context` を `resolveContext` と同じ規則で解決する（入力の文字列より先に検査するので、両方に誤りがあれば `invalid_context` になる）。各プロパティは `undefined` を渡しても省略と同じ。空文字列は省略にならず `invalid_context` になる（仕様「字句」。値が無いことと、空の式を書いた誤りを取り違えないため。既定へ戻す意味になるのは、コンテキスト文字列のキーの値が空の場合だけ）。`ctx` を省略した場合は呼び出しごとに既定値（実際の現在時刻・ローカルオフセット・定義域なし）を使う。
- **時計の決め方**: `resolveContext` は、仕様「読み込み」の「時計の決め方」の表のとおりに、`tz` と `offset` から計算に使う固定のオフセットを 1 つ決める。計算は常に固定のオフセットで行い、タイムゾーン名の夏時間の規則は使わない。
  - `tz` が固定のオフセット（`+` か `-` で始まる値と `Z` / `z`）: それが時計。`offset` があれば値で照合し、違えば `invalid_context`。オフセットとして正しくない値（`+25:00`）も `invalid_context`。
  - `tz` がタイムゾーン名: `Intl` でその名前のオフセットを調べる。`offset` があれば、確定した now の時点のオフセットと照合する。`offset` が無ければ、コンテキストを作る時点（実際の現在時刻）のオフセットを使う。`Intl` が無い実行環境と `Intl` が知らない名前は「調べられない」として、照合せずに `offset` を使い、`offset` も無ければ `invalid_context`。
  - `tz` が `null`: 実行環境の時計。`offset` があれば、確定した now の時点の実行環境のオフセットと照合する。
  - `tz` が `undefined` で `offset` がある: その固定のオフセットが時計。どちらも無ければ実行環境の時計。
  - `ResolvedContext` は `tz` を持たない。解決した後は固定のオフセットだけで計算するので、`{ ...resolved, now: 別の値 }` と now を差し替えても、夏時間をまたいだ now で名前の照合に落ちることがない。
  - 名前のオフセットは、`Intl.DateTimeFormat` が返す年・月・日・時・分・秒から時刻を組み立て、元の時点との差として求める（秒まであるオフセットも得られる）。
- **ローカルオフセットの取得**: 解決時点の `new Date().getTimezoneOffset()`（分単位）から取得する。秒単位を含むローカルオフセットは取得できないが、現在該当する地域がないため許容する。環境変数 `TZ` の扱いは JS の実行環境に任せ、この実装は実行環境が返すオフセットをそのまま使う。IANA の名前（`Europe/Berlin`）は bun と node のどちらでも効く。POSIX の書式は実行環境で扱いが違う（bun 1.4.4 と node 26 で実測。`JST-9`・`EST5` を node は読み、bun は UTC として扱う。秒まで書いた `XXX-01:30:15` と夏時間の規則を書いた `EST5EDT,M3.2.0,M11.1.0` は、どちらも読まずシステムのタイムゾーンを使う。知らない名前はどちらも UTC として扱う）。
- **値で渡した `min` / `max`**: `number` と `Date` の `min` / `max` は、その時点を指す日時の端点として扱う（相手の端点に日付を補う基準になり、解決時のオフセットはコンテキストのオフセット）。
- **エラー**: 不正なオフセット、`now`・`min`・`max` の式の誤り、`NaN`・`Infinity`・範囲外の数値、不正な `Date` はすべて `invalid_context` とする。`input` は誤りのあったプロパティの値（数値と `Date` は `String(値)`）、`index` はその中の位置（数値と `Date` は 0）。式の誤りの `reason` は、式そのものの理由コードを保つ。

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
- `TimeformError` の `input` と `index`: `parseTimeRange` では `input` は区間の文字列全体で、`index` は誤りの位置（`range_without_anchor` は `..` の位置、`missing_sign` と `clock_mismatch` は該当する端点の先頭）。`parseTimeRangeFromEnds` では `input` は誤りのあった側の端点の文字列（`range_without_anchor` は右の端点で `index` は 0）。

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
- `apply` / `resolveApply` は `base` を起点に、演算で始まる式（`+1M`、`/D`、`T09:00` など）を評価する（仕様「起点を与えた演算の適用」）。`ctx` は他の関数と同じく全体を解決するが、評価に使うのは `offset` だけで、`now` の位置には `base` を置く。演算で始まらない式は `syntax` エラー（`reason` は `apply` 専用の理由コードにし、案内文を `apply` の文脈に合わせる）。`base` が `NaN`・`Infinity`・範囲外なら `RangeError`（呼び出し側プログラムの誤り）。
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
- `FormatDurationOptions` のプロパティと既定値は仕様「期間の表示」に従う。各プロパティは `undefined` も受け付ける。

```ts
type Unit = 'w' | 'd' | 'h' | 'm' | 's' | 'ms' | 'us' | 'ns'
type RoundingMode = 'trunc' | 'expand' | 'halfExpand' | 'ceil' | 'floor' | 'halfEven'
type FormatDurationOptions = {
  maxUnits?: number | undefined            // 既定 2
  maxUnit?: Unit | undefined               // 既定 'd'
  minUnit?: Unit | undefined               // 既定 's'
  digits?: number | undefined              // 既定 0
  padUnits?: boolean | undefined           // 既定 false
  padFirstUnit?: '0' | ' ' | undefined     // 既定は埋めない
  padDigits?: boolean | undefined          // 既定 false
  roundingMode?: RoundingMode | undefined  // 既定 'trunc'
}
```

- `format*` と `stringifyDuration` に、不正なオプション・不正な `offset`・`NaN`・`Infinity`・範囲外の値を渡した場合は `RangeError` を throw する（`normalize*` のコンテキストの誤りは `invalid_context`）。入力文字列の誤り（`TimeformError`）と呼び出し側プログラムの誤りを区別するため（`Intl.NumberFormat` と同じ方針）。

### コンテキスト文字列

```ts
parseContextString(s: string, base?: Context): Context
formatContextString(ctx?: Context): string
readContextEnv(base?: Context, env?: Record<string, string | undefined>): Context
```

- `parseContextString` は仕様「コンテキスト文字列」を解釈し、`base`（アプリケーションの既定コンテキスト）をキー単位で上書きした `Context` を返す。`now`・`min`・`max` は式の文字列のまま格納し、値が空のキー（`min=` など）はそのプロパティを `undefined` にする。式とオフセットの形の検査と解決は `resolveContext` が担う（返す `Context` は定義であり、`now=now+1Y` のような前提を式のまま運ぶため。読んだ直後に `resolveContext` に通せば、起動時に誤りが分かる）。未定義のキー（`tz_enabled` を含む）と `=` の無い要素は読み捨てる。
- `parseContextString` は解析だけを行い、誤りを出さない。各キーの 3 つの状態（値がある / null / キーが無い）を `Context` に写す。`tz` は、値があれば文字列、null（`tz=`）なら `null`、キーが無ければ `undefined`。`offset` の null は `undefined`。`offset` と `tz` のキーがどちらも無い時だけ、`base` の `offset` と `tz` を引き継ぐ（仕様「キーと上書きの規則」）。
- `formatContextString` は、受け取った `Context` を `resolveContext` と同じ規則で解決してから、5 つのキー（`now`・`offset`・`tz`・`min`・`max`）をすべて書き出す。`now` はオフセット付き日時、`tz` は `offset` と同じ固定のオフセット。`min` と `max` は書かれた式のまま出し、日付と時刻の間の空白だけ `T` にする（角括弧の注記の中の空白は変えない。`number` と `Date` で渡されたものは、コンテキストのオフセットの日時にする）。
- `readContextEnv` は環境変数 `TIMEFORM_CONTEXT` を読む。ライブラリが暗黙に環境変数を参照することはない。`env` を省略し実行環境に `process.env` がない場合は `base` をそのまま返す。

### エラー

```ts
class TimeformError extends Error {
  constructor(kind: ErrorKind, reason: ErrorReason, input: string, index: number)
  kind: ErrorKind        // 仕様「エラー分類」('syntax' | 'invalid_datetime' | 'out_of_range' | 'missing_sign'
                         //   | 'range_without_anchor' | 'clock_mismatch' | 'invalid_context')
  reason: ErrorReason    // kind を細分化した理由コード ("misspelled_unit", "week_truncation" などの union)
  input: string          // 失敗した入力文字列
  index: number          // input 内の位置 (UTF-16 code unit、0 始まり)
}

explainError(e: TimeformError): string      // 原因と対処法の文 (英語)
setErrorExplainer(explain: ((e: TimeformError) => string) | undefined): void

type Result<T> =
  | { ok: true; value: T; error: undefined }
  | { ok: false; value: undefined; error: TimeformError }
safe<A extends readonly unknown[], R>(fn: (...args: A) => R): (...args: A) => Result<R>
```

- **案内文の分離**: パーサは `kind`・`reason`・`input`・`index` のみでエラーを生成し、詳細な案内文（「`msec` は使えない。ミリ秒は `500ms` と書く」など）を持たない。案内文は `explainError` が `reason`・`input`・`index` から組み立てることで、未使用時に文言がバンドルへ混入するのを防ぐ。`ErrorReason` は文字列リテラルの union で、型として export する。
- **既定の `message` と差し替え**: 既定の `message` は `kind` と位置のみの短い英語（例: `syntax error at 3: 500msec`）。`input` は先頭 40 文字までを入れ、それより長ければ `…` を付けて切る（入力の長さの上限を超えたエラーで `message` が際限なく長くならないようにするため。`e.input` は切らない）。`setErrorExplainer(explainError)` を呼ぶと、以降に生成される `TimeformError` の `message` が案内文になる（`e.message` のみを表示するアプリ向け）。`undefined` を渡すと既定に戻る。
  - これはモジュール内に 1 つだけ持つ可変状態であり、同一バンドル内の全呼び出しに効く。ライブラリ側からは呼ばず、個別に `explainError(e)` を使うこと。
  - 英語以外の案内文が要るアプリケーションは、`reason` を見て文を作る関数を自分で書いて渡す。
- **`safe(fn)`**: `fn` が `TimeformError` を throw した場合に失敗の `Result` を返すラッパーを作る（例: `safe(parseDuration)(s).value ?? 既定値`）。`TimeformError` 以外の例外はそのまま throw する。公開 API 数を抑えるため、関数ごとの Safe 版は設けない。

### ローカルオフセットの変化検知

```ts
hasLocalOffsetChange(year?: number): boolean
```

- 実行環境のローカルオフセットが対象年（UTC の 1 月 1 日 〜 12 月 31 日）の途中で変化する場合に `true` を返す（仕様「オフセットの扱い」における、影響を受ける利用者への警告判定用）。
- 対象年の全日付の UTC 00:00 におけるローカルオフセットを `Date` から取得し、1 日でも異なる値があれば `true` とする（夏時間期間が約 1 か月しかない地域も検知するため、1 月と 7 月の 2 点比較はしない）。日時の範囲を外れる日は調べない。
- `year` を省略すると、呼び出した時点の UTC の年。整数でない `year` と、日時の範囲（1 〜 275760）を外れる `year` は `RangeError`。

## 内部設計

### 実装規約

- モジュールのトップレベルには関数宣言・型・リテラル定数のみを置き、関数呼び出しを伴う式（`[...].map(...)`、`new X()` など）を書かない（バンドラが副作用ありとみなし、未使用でもバンドルに残るため）。
- パーサのコードにエラー案内文を書かない。
- `BigInt` は使用しない。クラス定義は `TimeformError` のみとする。

### モジュール構成

モジュール間の依存は一方向に保つ。`index.ts` は公開モジュールの再 export のみを行う。図では、ほぼ全モジュールが使う `error.ts` への矢印を省く。

```mermaid
flowchart TD
  normalize["normalize.ts"]
  context_string["context-string.ts"]
  timestamp["timestamp.ts"]
  range["range.ts"]
  duration["duration.ts"]
  context["context.ts"]
  endpoint["endpoint.ts (非公開)"]
  point["point.ts (非公開)"]
  scan["scan.ts (非公開)"]
  format_timestamp["format-timestamp.ts"]
  offset["offset.ts (非公開)"]
  calendar["calendar.ts (非公開)"]
  format_duration["format-duration.ts"]
  local["local.ts"]
  explain["explain.ts"]
  digits["digits.ts (非公開)"]

  normalize --> duration
  normalize --> timestamp
  normalize --> range
  normalize --> format_duration
  normalize --> format_timestamp
  normalize --> context

  context_string --> context
  context_string --> format_timestamp

  context_string --> offset

  timestamp --> context
  timestamp --> point
  timestamp --> offset
  timestamp --> calendar
  range --> context
  range --> endpoint
  range --> offset
  context --> endpoint
  context --> point
  context --> offset
  context --> calendar
  endpoint --> point
  endpoint --> scan

  point --> scan
  point --> calendar
  point --> offset
  duration --> scan
  format_timestamp --> calendar
  format_timestamp --> offset
  format_timestamp --> digits
  format_duration --> digits
  local --> calendar
  explain --> scan
```

| モジュール | 役割・主な公開関数 |
|---|---|
| `error.ts` | `TimeformError`、`setErrorExplainer`、`safe` |
| `explain.ts` | `explainError` |
| `scan.ts` | 先頭からの字句読み取り（数字列・単位）、数と単位の合計（非公開） |
| `offset.ts` | オフセットの文字列と秒の相互変換、ローカルオフセットの読み取り（非公開） |
| `calendar.ts` | 年・月・日・時・分・秒と epoch ms の相互変換、月の加減算、日時の範囲（非公開） |
| `digits.ts` | `number` を符号・整数部・小数部の 10 進の数字列にする関数（非公開） |
| `duration.ts` | `parseDuration` |
| `point.ts` | 日時の式の構文解析と、`now`（ms）・オフセット（秒）による評価（非公開） |
| `endpoint.ts` | 区間の端点の構文解析と、2 つの端点を組にした解決（非公開） |
| `context.ts` | `resolveContext` |
| `timestamp.ts` | `parseTimestamp`、`resolveTimestamp`、`apply`、`resolveApply` |
| `range.ts` | 定義域との共通部分、`parseTimeRange`、`resolveTimeRange` など |
| `context-string.ts` | `parseContextString`、`formatContextString`、`readContextEnv` |
| `format-timestamp.ts` | `formatTimestamp`、`formatTimeRange` |
| `format-duration.ts` | `formatDuration`、`stringifyDuration` |
| `normalize.ts` | `normalizeTimestamp`、`normalizeDuration`、`normalizeTimeRange` |
| `local.ts` | `hasLocalOffsetChange` |
| `index.ts` | 公開モジュールの再 export のみ |

- `point.ts` と `endpoint.ts` は `Context` を知らず、`now`（ms）とオフセット（秒）のみを受け取る。コンテキストの `now` は日時の式、`min` / `max` は区間の端点の組（Duration の端点、`range_without_anchor`、`clock_mismatch` の検査を含む）なので、`context.ts` が `endpoint.ts` を呼ぶ。`timestamp.ts` と `range.ts` は、コンテキストの解決に `context.ts` を、式の解析と評価に `point.ts` / `endpoint.ts` を直接使う（`context.ts` が export するのは `resolveContext` と型だけ）。
- オフセットの解釈とローカルオフセットの読み取りを `offset.ts` に分けるのは、`formatTimestamp` だけを import した時に構文解析のコードが入らないようにするため。

### 解釈の流れ

日時・区間の解釈は、構文解析と評価の 2 段階で行う。分けるのは、区間の両端を読み終えるまで評価順が決まらないためである。

```mermaid
flowchart TD
  In["入力文字列と ctx"] --> Ctx["1. コンテキスト解決 (offset → now → min / max 検証)"]
  Ctx --> Len["2. 長さ検査 (256 code points 以内)"]
  Len --> Parse["3. 1 パス構文解析 (起点と演算列の plain object を構築)"]
  Parse --> Kind{"種別"}
  Kind -->|日時| EvalP["4. 起点から演算を左から順に適用 (解決時オフセットを持ち回る)"]
  Kind -->|区間| EvalR1["4a. 独立した端点を評価"]
  EvalR1 --> EvalR2["4b. 他方依存の端点 (Duration・時刻のみ起点) を評価"]
  EvalR2 --> Domain["5. 定義域との共通部分を取る"]
```

### 数値の読み取り

期間の単位は、ms の整数倍率（`w`〜`ms`）と ns の整数倍率（`ms` は $10^6$、`us` は $10^3$、`ns` は 1）で持つ。小数の倍率（`us` を 0.001 ms とするなど）は使わない（`9 * 0.001` は `0.009000000000000001` になる）。

数と単位の積は、整数だけの演算になるように計算し、2 つの整数の変数（ms の合計と ns の合計）に足していく。

1. **`w`〜`ms` の単位で小数部なし**: 整数 $n$ と ms の倍率 $u$ の積 $n \times u$ を ms の合計に足す。
2. **`w`〜`ms` の単位で小数部あり**: 小数部の末尾の 0 を削り（無くなれば 1 と同じ）、整数部は 1 のとおり ms の合計に足す。小数部（$k$ 桁の整数 $f$）は $f \times u / 10^k$ を計算する。掛ける前に、$u$ が 10 で割り切れる間 $u$ を 10 で割って $k$ を 1 減らし、途中の整数を小さく保つ。結果が整数なら ms の合計に足す（`1.15h` の小数部は $15 \times 36000 = 540000$。`Number("1.15") * 3600000` は `4139999.9999999995` になる）。整数にならなければ、ns の倍率で同じ計算をし、ns の合計に足す（`1.0000001h` の小数部は $1 \times 360000$ ns）。
3. **`us`・`ns` の単位**: ns の倍率で 2 と同じ計算をし、ns の合計に足す。
4. **最後の変換**: $|\mathrm{ms} \times 10^6 + \mathrm{ns}| \le 2^{53} - 1$ なら $(\mathrm{ms} \times 10^6 + \mathrm{ns}) / 10^6$ と、割り算 1 回で `number` にする（`1ms118us` は `1.118` になる。`1 + 118000 / 1e6` と分けて足すと `1.1179999999999999` になる）。超える場合は $\mathrm{ms} + \mathrm{ns} / 10^6$ とする。
5. **ns でも整数にならない項が 1 つだけの場合**（`1us200.5ns` など）: ns の整数の合計と、その項の ns 未満の数字列から 10 進の文字列を組み、`Number(文字列)` で 1 回だけ `number` にする。`stringifyDuration` の出力はこの形なので、解釈し直すと元の値に戻る。
6. **それ以外で整数で計算できない場合**: 途中の整数が $2^{53}$ を超える項と、ns でも整数にならない項が複数ある場合は、`number` の小数の値として別の変数に足し、最後に加える（「精度の制限」）。

合計の範囲は仕様「加減算」のとおり。期間の式では符号付きの項を全部まとめて 1 回だけ変換し、日時の式では、暦単位・切り捨て・時刻設定を挟まずに続く期間の項をまとめて 1 回だけ変換する。

日時の小数秒は、右を 0 で埋めた先頭 3 桁を ms の整数部、残りを ms の小数部として `Number("<3桁>.<残り>")` で読む。

### 暦の計算

固定オフセットのみを扱うため、`epoch ms + オフセットの ms` を UTC 日時として `Date` に渡せば、そのオフセットでの年・月・日・時・分・秒を得られる。自前の暦変換は持たず、`Date` の UTC メソッドのみで計算する。

- 日時の範囲の上限を `Date` の上限の 1 日前にしてあるので、範囲内の値にどのオフセットを足しても `Date` の範囲に収まる。`Date` の結果が `NaN` になった場合は `out_of_range` とする。
- `Date` は ms の小数部を 0 の方向へ切り捨てるため、値を `Math.floor` で整数部と 0 以上 1 未満の小数部に分け、整数部のみを `Date` に渡す（負の値でも前の ms に入るようにする）。分けるのはオフセットを足す前で、オフセットの ms は整数部にだけ足す（先に足すと、`100.2` に `-01:00` を足した値の小数部が `0.20000000018626451` になるなど、小数部が変わる）。小数部は経過時間の加減算と暦単位の加減算では保持し、切り捨てと時刻設定では捨てる（仕様「演算のオフセットと数値変換」）。
- 各フィールドから時刻を作る際は `new Date(0)` に対して `setUTCFullYear(年, 月, 日)` と `setUTCHours(時, 分, 秒, 0)` を使う。範囲外の日・時・分・秒は `Date` が上位フィールドへ繰り上げ、仕様「日時の各欄の値の扱い」と同じ結果になる（`Date.UTC` は年 0〜99 を 1900 年代と解釈するため使わない）。
- 月の加減算は、年と月だけを先に計算し、日が移動先の月の日数を超えていれば末日にする。月の日数は暦の規則（うるう年の判定）から直接求める（`Date` に翌月の 0 日を作らせる方法は、日時の範囲の最後の月で翌月が `Date` の範囲を外れる）（`setUTCMonth` に任せると `01-31` の 1 か月後が `03-03` になる）。
- 暦単位の加減算の結果は、元の値に $\Delta d \times 86{,}400{,}000$（$\Delta d$ は移動日数）を加算した値とする。

### 出力

`number` を 10 進の数字列にする所は、`String(値)` の結果を符号・整数部・小数部の数字列に分ける関数 1 つにまとめる。`String` は `number` を最短の 10 進表現にするので、仕様「日時の出力」の最短の形になる。絶対値が $10^{-6}$ 未満の値は `"5e-7"` のような指数表記になるので、この関数が小数の形に展開する。

- **日時**: 整数部（`Math.floor`）を `Date` で年・月・日・時・分・秒・ms に分解し、ms は 3 桁に 0 で埋め、その後ろに小数部の数字列を続け、末尾の 0 を削る。オフセットは整数部にだけ足す。負の値の小数部は `値 - Math.floor(値)` を上の関数に通した数字列を使う（「精度の制限」の、1970 年より前の出力）。
- **期間**: 分解・単位の選択・丸め・丸めた後の選び直しは、仕様「期間の表示」の手順のとおりに行う（`stringifyDuration` は仕様「正規化」の期間の規則）。値を「ns の個数の数字列」と「ns 未満の数字列」にし、各単位の ns の大きさで 1 桁ずつ割る筆算で、分解と丸めをどの単位でも同じように行う（`maxUnit` が `ns` で個数が $2^{53}$ を超える場合も桁を落とさない）。丸めの判定には ns 未満の数字列も使う（`0.5` ms を `s` の 4 桁で出すと `0.0005s`。ちょうど半分かどうかの判定は、残りの桁が全部 0 かどうかまで見る）。

## テスト

- **仕様 fixture**: `test/fixtures/timeform/`（仕様リポジトリの commit を pin した写し）のうち、基本版のもの（`timezone/` の下と `auto.json` 以外）をすべて実行する。`resolved_zone` は `resolve*` 系で、`apply` は `resolveApply` で検証する。
  - 「精度の制限」により通らない fixture は写しを改変せず、`test/fixture-overrides.ts` に ID と理由を書いて除外する。ID で除外するのは精度の制限に該当するもののみに限定し、一覧で件数を把握できるようにする。
- **API 単体テスト**: コンテキスト解決順、`{ ...resolved, now }` での定義域追従、`safe`、`setErrorExplainer`、`RangeError` を送出する引数、日時の範囲の両端（上限に `+23:59:59`、下限に `-23:59:59` を付けた解釈と出力）、1970 年より前の値の暦の計算などを個別に検証する。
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
