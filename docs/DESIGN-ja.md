# timeform-ts 設計

[timeform 仕様](https://github.com/kawaz/timeform/blob/main/docs/SPEC-ja.md)（基本版）の TypeScript 実装 `timeform` の設計書。文法と意味は仕様に委ね、本書では TypeScript での値表現、公開 API、内部構造、テスト方針を定める。仕様の節は見出し名（例: 仕様「期間の評価」）で参照する。

## 目的と対象範囲

### 目的

- 仕様の基本版（固定 UTC オフセット）の文字列を、JS でそのまま扱える値へ解釈し、仕様の形式へ出力できるようにする
- JS の利用者が独自の型や作法を覚えずに使えるようにする（値は `Date.now()` や `new Date(ms)` とそのまま連携できる）

### 対象範囲

- **対象**: 仕様の基本版の全機能（期間、日時、区間の解釈、解決時のオフセット、起点を与えた演算の適用、定義域、出力と正規化、コンテキスト文字列、エラー分類）および ESM 配布形式（`dist/` への JS と型定義の出力）
- **今は扱わない**: 仕様のタイムゾーンあり版、Temporal 型で値を持つ版。いずれも後から足すが、先行して抽象を設けても今の利用者が書くコードは短くならず、バンドルの大きさと覚えることが増えるだけのため見送る（「[設計の判断に使う指標](#設計の判断に使う指標)」）。`tz` にタイムゾーン名が与えられても夏時間の規則は適用せず、1 つの固定オフセットへ解決して扱う（詳細は「[コンテキスト](#コンテキスト)」）

## 設計の判断に使う指標

以下はどれも至上命題ではなく、案を比べるときの指標として扱う。ある案で指標が悪化する場合は、その指標が対象の利用者や場面にとってどれだけ重いかを見極め、利用者が書くコードの短さや分かりやすさと並べて判断する。

| 指標 | 見る観点 | 重くなる利用者と場面 |
|---|---|---|
| 利用者のバンドルの大きさ | import した関数とその実行時依存だけがバンドルに入り、未使用の関数やエラー文言が含まれないか | ブラウザで一部の関数だけを使う場面で重い。CLI やサーバでは効かない |
| 公開する名前の数 | `src/index.ts` から export する関数、型、クラスの数 | それ自体は利用者の損得にならず、利用者が覚えることが増える点として捉える |
| 独自の値の型 | 値の読み書きのために利用者が覚えるクラスや branded type があるか | 値を `Date` や JSON、他のライブラリとやり取りする場面で、変換の手間として重い |
| 実行時の依存 | `dependencies` の件数 | 依存の更新や監査を自分で負う利用者や、インストールサイズが効く場面で重い |
| 同一概念の重複プロパティ | 1 つの概念を文字列と数値など複数プロパティで公開していないか | 値の一部を書き換えて使い回す場面（`{ ...resolved, now: 別の値 }` など）で、片方だけ書き換えた際の不整合として重い |

## 値の表現

| 概念 | 型 | 内容 |
|---|---|---|
| 日時 | `number` | epoch（`1970-01-01T00:00:00Z`）からの ms。小数部も持つ |
| 期間 | `number` | 符号付き ms。小数部も持つ |
| 区間 | `{ since: number \| null; until: number \| null }` | 半開区間 `[since, until)`。`null` はその側が無制限。両端が非 `null` で `since >= until` なら空区間 |
| オフセット | `string` | 引数では `Z` / `z` / `±HH:MM` / `±HHMM` / `±HH:MM:SS` / `±HHMMSS` を受け付ける。戻り値は常に仕様「日時の出力」の形（`Z` / `±HH:MM` / `±HH:MM:SS`）にする |

- 仕様「数値型と精度」の「小数も持てる実装」に該当し、1 ms 未満は小数部で表現する（`500us` は `0.5`）。
- 区間の無制限に `Infinity` ではなく `null` を使うのは、`JSON.stringify` でそのまま往復でき、型によって無制限の分岐処理を強制できるため（`Infinity` は JSON で `null` になり、`new Date(Infinity)` は不正な日時になる）。

### 値の範囲

- **日時**: `0001-01-01T00:00:00Z` 〜 `275760-09-12T00:00:00Z`（`Date` の上限 $8.64 \times 10^{15}$ ms の 1 日前）
  - 下限を 0001 年とするのは、最小オフセット（`-23:59:59`）で出力しても年が 0 以上に収まり、出力文字列をそのまま再解釈できるため。
  - 上限を `Date` の上限の 1 日前とするのは、最大オフセット（`+23:59:59`）を足した値も `Date` の範囲に収まり、どのオフセットでも暦の計算と出力ができるため（「[暦の計算](#暦の計算)」）。
- **期間**: 絶対値が $2^{53} - 1$ ms（`Number.MAX_SAFE_INTEGER`）以内
- 範囲外は `out_of_range` とする。演算を 1 つ適用するたびに判定するため、評価途中で範囲を超えた場合も同様になる。ただし、連続する期間の項は 1 つの演算にまとめて合計してから判定する（`+1d-1d` の途中の値は判定しない）。

### 精度の制限

計算は `number`（IEEE 754 倍精度浮動小数点数）で行うため、以下のケースでは最下位桁が 10 進厳密値とずれることがある。これは本実装の制限として許容する。

- 有効数字が 15 桁を超える数を書いた場合
- 1 ns 未満の端数を持つ項を複数加算した場合
- 日時の 1 ms 未満の部分（2026 年付近の epoch ms は約 $1.8 \times 10^{12}$ であり、区別できる最小刻みは約 240 ns）。小数秒は最も近い値に丸めるため、刻みより細かく書いた小数秒は書かれた秒の外に出ることがある（`2026-01-01T23:59:59.9999999Z` は `2026-01-02T00:00:00Z` になる）
- 絶対値が $2^{33}$ ms（約 99 日）を超え、かつ 1 ms 未満の端数を持つ期間。この大きさでは `number` が区別できる最小刻みが 1 ns を超える（`100d1ns` は `100d2ns` になる）
- 項の 1 つの絶対値が $2^{53}$ ns（約 104 日）を超え、かつ 1 ms 未満の端数を持つ期間の式（大きい項どうしを引いて小さい値にする式も含む。`123456789012345us-123456789012344us` は `0.001` にならない）
- 項の 1 つの絶対値が $2^{53}$ ms を超える期間の式（項どうしを引いた結果が範囲内でも、最下位桁がずれる）
- 1970 年より前で、1 ms 未満の端数を持つ日時の出力（小数秒が最短の形にならないことがある）

日常的な入力（`1h30m`、`1.15h`、`0.5ms`、`9us`、`0.1ms0.2ms` など）で誤差が出ないよう、後述の「[数値の読み取り](#数値の読み取り)」の方法で計算する。

## 公開 API

すべて `timeform` からの named export とする。クラスメソッドは持たない（一部の関数だけを使う場面で、未使用の操作がバンドルに含まれないようにするため）。

### コンテキスト

```ts
type Context = {
  now?: string | number | Date | undefined   // number は epoch ms、string は日時の式 ("-1d", "now+1Y")。省略時は実際の現在時刻
  offset?: string | undefined                // 計算に使う固定オフセット。省略時は tz から決まる
  tz?: string | null | undefined             // 計算に使った時計。固定オフセットかタイムゾーン名。null は実行環境の時計
  min?: string | number | Date | undefined   // 定義域の下端。number は epoch ms、string は端点の式 ("30d", "now/D")
  max?: string | number | Date | undefined   // 定義域の上端
}
type ResolvedContext = Omit<Context, 'now' | 'offset' | 'tz'> & { now: number; offset: string }

resolveContext(ctx?: Context): ResolvedContext
```

`resolveContext` は仕様「読み込み」の順序に従ってコンテキストを解決する。

```mermaid
flowchart LR
  C["Context (設定)"] --> O["1. tz と offset から時計とオフセットを決める"]
  O --> N["2. now を ms に解決"]
  N --> V["3. 必要に応じて now 時点でオフセットを照合"]
  V --> M["4. min / max を検証 (式のまま保持)"]
  M --> R["ResolvedContext"]
```

- **役割の分離**: `Context` はアプリケーションが保持する設定オブジェクトであり、`now: 'now+1Y'` のような相対指定は `resolveContext` を通すたびにその時点の現在時刻から解決される。`ResolvedContext` は 1 回の処理単位（CLI 引数一式など）で共有する値で、`now` を ms に、`offset` を仕様「日時の出力」の正規形（`Z`、`+09:00`、`+09:18:59`）に固定する。
- **`min` / `max` を式のまま残す理由**: `min` と `max` は `now` に依存するため、`resolveContext` では構文と評価の検証のみ行い、解決後の値は保持しない。これにより `{ ...resolved, now: 別の値 }` と `now` だけ差し替えても、新しい `now` で定義域が再解決される（コンテキスト文字列に `,now=` を足して使い回す場合と同じ振る舞い）。
- **`tz` を保持しない理由**: `ResolvedContext` は解決後の固定オフセットだけで計算する値であり、`tz` を持たない。これにより `{ ...resolved, now: 別の値 }` と `now` を差し替えた際も、夏時間をまたいだ `now` でタイムゾーン名の照合に落ちることがない。
- **型の互換性**: `ResolvedContext` は `Context` に代入可能であり、どの関数にもそのまま渡せる。両者を区別するクラスや branded type は持たない。
- **省略と空文字列**: `ctx` を取るすべての関数は、入力文字列より先に `ctx` を `resolveContext` と同じ規則で解決する（両方に誤りがあれば `invalid_context` になる）。各プロパティは `undefined` を省略と同じに扱い、空文字列は `invalid_context` とする（仕様「字句」。値の不在と空の式の誤りを取り違えないため。既定へ戻す意味になるのはコンテキスト文字列の `key=` だけ）。`ctx` を省略した場合は呼び出しごとに既定値（実際の現在時刻、ローカルオフセット、定義域なし）を使う。
- **値で渡した `min` / `max`**: `number` と `Date` の `min` / `max` は、その時点を指す日時の端点として扱う（相手の端点に日付を補う基準になり、解決時のオフセットはコンテキストのオフセットとなる）。
- **エラー**: 不正なオフセット、`now`、`min`、`max` の式の誤り、`NaN`、`Infinity`、範囲外の数値、不正な `Date` はすべて `invalid_context` を throw する。`input` は誤りのあったプロパティの値（数値と `Date` は `String(値)`）、`index` はその中の位置（数値と `Date` は 0）。式の誤りの `reason` は式そのものの理由コードを保つ。コンテキスト文字列から読んだ値の構文の誤りは、それより先に `parseContextString` が throw する（「[コンテキスト文字列](#コンテキスト文字列)」）。

#### 時計とオフセットの決め方

`tz` と `offset` から計算に使う固定オフセットを 1 つ決める（仕様「読み込み」の「時計の決め方」）。計算は常に固定オフセットで行い、夏時間の規則は使わない。

| `tz` の値 | `offset` あり | `offset` なし |
|---|---|---|
| 固定オフセット（`+`/`-` 始まり、`Z`/`z`） | 値で照合し、不一致なら `invalid_context`（不正なオフセット形式も `invalid_context`） | その固定オフセットを使う |
| タイムゾーン名 | `Intl` で調べられる場合、確定した `now` の時点のオフセットと照合し、不一致なら `invalid_context`。調べられない場合は照合せずに `offset` を使う | `Intl` でコンテキスト作成時点（実際の現在時刻）のオフセットを調べて使う。調べられなければ `invalid_context` |
| `null`（実行環境の時計） | `Intl` で調べられる場合、確定した `now` の時点の実行環境のオフセット（秒単位まで）と照合し、不一致なら `invalid_context`。調べられない場合は照合せずに `offset` を使う | 作成時点のローカルオフセットを使う |
| `undefined`（未指定） | `offset` の固定オフセットを使う | 作成時点のローカルオフセットを使う |

- **`Intl` によるオフセット取得**: `Intl.DateTimeFormat` が返す年、月、日、時、分、秒から時刻を組み立て、元の時点との差として求める（秒まであるオフセットも得られる）。`Intl` がない環境や未知のタイムゾーン名は「調べられない」と扱う。
- **ローカルオフセットの取得**: 解決時点の `new Date().getTimezoneOffset()`（分単位）から取得する。秒単位を含むローカルオフセットは取得できないが、現在該当する地域がないため許容する。環境変数 `TZ` の扱いは JS 実行環境に任せ、返されるオフセットをそのまま使う。
  - IANA のタイムゾーン名（`Europe/Berlin` など）は Bun と Node.js のどちらでも効く。
  - POSIX 書式は実行環境で挙動が異なる（Bun 1.4.4 / Node.js 26 での実測: `JST-9` と `EST5` は Node.js のみ解釈し Bun は UTC 扱い。秒を含む `XXX-01:30:15` や夏時間規則付きの `EST5EDT,M3.2.0,M11.1.0` はどちらも解釈せずシステムのタイムゾーンを使う。未知の名前はどちらも UTC 扱い）。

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
- 定義域（仕様「定義域」）は `parseTimeRange` と `parseTimeRangeFromEnds`（およびそれらの `resolve*` 版）の結果に適用する。
- `TimeformError` の `input` と `index`: `parseTimeRange` では `input` は区間の文字列全体、`index` は誤りの位置（`range_without_anchor` は `..` の位置、`missing_sign` と `clock_mismatch` は該当する端点の先頭）。`parseTimeRangeFromEnds` では `input` は誤りのあった側の端点の文字列（`range_without_anchor` は右の端点で `index` は 0）。

### 解決時のオフセットと演算の適用

```ts
type ResolvedTimestamp = { timestamp: number; offset: string }
type ResolvedTimeRange = { since: ResolvedTimestamp | null; until: ResolvedTimestamp | null }

resolveTimestamp(s: string, ctx?: Context): ResolvedTimestamp
resolveTimeRange(s: string, ctx?: Context): ResolvedTimeRange
resolveTimeRangeFromEnds(since: string | undefined, until: string | undefined, ctx?: Context): ResolvedTimeRange

apply(base: number, expr: string, ctx?: Context): number
apply(base: ResolvedTimestamp, expr: string, ctx?: Context): ResolvedTimestamp
apply(base: number | ResolvedTimestamp, expr: string, ctx?: Context): number | ResolvedTimestamp
```

- `resolve*` 系は値とあわせて仕様「解決時のオフセット」を返す。`parse*` 系は同じ評価結果から値だけを返すため、両者の値は常に一致する。
- `apply` は `base` を起点に、演算で始まる式（`+1M`、`/D`、`T09:00` など）を評価する（仕様「起点を与えた演算の適用」）。`now` の位置には `base` の値を置く。
  - `number` を渡すと、`ctx` のオフセットで計算して `number` を返す。
  - 値と解決時のオフセットの組（`ResolvedTimestamp`）を渡すと、組の `offset` をコンテキストのオフセットとして計算し、結果の値と解決時のオフセットの組を返す。`ctx` の `offset` と `tz` は使わない。
  - どちらの場合も `ctx` は他の関数と同じく全体を解決して検査する（誤りは `invalid_context`）。
- 演算で始まらない式は `syntax` エラー（`reason` は `apply` 専用の理由コードにし、案内文を `apply` の文脈に合わせる）。`base` の値が `NaN`、`Infinity`、範囲外の場合と、組の `offset` の形式が不正な場合は `RangeError` を throw する（呼び出し側プログラムの誤り）。
- 3 つ目の signature は `safe(apply)` の型推論のために置いている。`safe(fn)` は overload の最後の signature を拾うため、最後を両方受け取る形にすることで、`safe(apply)` が `number` と組のどちらも受けて `Result<number | ResolvedTimestamp>` を返すようにしている。`apply` を直接呼べば、渡した `base` の型から戻り値の型が決まる。
- 入力のオフセットを引き継いで演算を続けるには、組をそのまま `apply` に渡す。

```ts
const a = resolveTimestamp('2026-01-31T23:30+01:00')
const b = apply(a, '+1M')   // +01:00 の暦で 1 か月後。b は { timestamp, offset: '+01:00' }
formatTimestamp(b)          // '2026-02-28T23:30:00+01:00'
```

### 出力と正規化

```ts
formatTimestamp(ts: number | ResolvedTimestamp, offset?: string): string
formatTimeRange(r: TimeRange | ResolvedTimeRange, offset?: string): string
formatDuration(d: number, opts?: FormatDurationOptions): string   // 表示用 (仕様「期間の表示」)
stringifyDuration(d: number): string                               // 再解釈可能な形式 (仕様「正規化」: "1h30m", "0s-1h30m")

normalizeTimestamp(s: string, ctx?: Context): string
normalizeDuration(s: string): string
normalizeTimeRange(s: string, ctx?: Context): string
```

- `offset` を渡した場合はそのオフセットで出力する（組の `offset` は使わない）。省略した場合、`ResolvedTimestamp` や `ResolvedTimeRange` の各端点はそれぞれの組のオフセットで、`number` は呼び出し時点のローカルオフセットで出力する。`resolve*` 系と `apply` の戻り値をそのまま渡せば、解決時のオフセットで出力できる。
- `normalize*` 系はコンテキストのオフセットで出力する。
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

- `format*` と `stringifyDuration` に不正なオプション、不正な `offset`（出力に使う組の `offset` を含む）、`NaN`、`Infinity`、範囲外の値を渡した場合は `RangeError` を throw する（`normalize*` のコンテキストの誤りは `invalid_context`）。入力文字列の誤り（`TimeformError`）と呼び出し側プログラムの誤りを区別するため（`Intl.NumberFormat` と同じ方針）。`formatTimeRange` は、端点が無制限でも渡された `offset` を検査する。

### 区間に入っているかの判定

```ts
isWithinTimeRange(t: number, range: TimeRange | ResolvedTimeRange): boolean
```

- `t` が半開区間 `[since, until)` に入っていれば `true` を返す。`null` はその側が無制限で、空区間（`since >= until`）は常に `false`。`parse*` 系と `resolve*` 系のどちらの戻り値もそのまま渡せる。
- `t` が `NaN` なら、比較の結果のまま `false` を返す（例外にしない）。
- 型以外に依存のない `within.ts` に置き、これだけを import したバンドルに解釈のコードが入らないようにする。

### コンテキスト文字列

```ts
parseContextString(s: string, base?: Context): Context
formatContextString(ctx?: Context): string
readContextEnv(base?: Context, env?: Record<string, string | undefined>): Context
```

- `parseContextString` は仕様「コンテキスト文字列」を解析し、`base`（アプリケーションの既定コンテキスト）をキー単位で上書きした `Context` を返す。要素の区切りは `,` の直後にキーと `=` が続く位置だけで、それ以外の `,` は直前の値の一部として扱う。未定義のキー（`tz_enabled` を含む）の要素と、`=` を含まない先頭の要素は読み捨てる。
- 読むときに、文字列に書かれた値の構文を検査する。評価は行わないため、`now` もオフセットも必要としない。
  - 対象は `offset` の形式、`+` か `-` で始まる `tz` の形式、`now` の日時の式、`min` と `max` の端点の式、および `min` と `max` を組み合わせた区間の形式（演算を含む符号なし端点の `missing_sign` と、Duration どうしの `range_without_anchor`）。
  - 誤りがあれば `invalid_context` を throw する。`input` はコンテキスト文字列全体、`index` はその中の位置とし、`reason` は式そのものの理由コードを保つ。`range_without_anchor` は上端の値の先頭で報告する（上端が `base` 由来なら下端の値の先頭）。
  - `base` から引き継いだ値自体は検査しない。`min` と `max` の片方だけが文字列に書かれている場合は、もう片方の `base` の値の形を区間の確認にだけ使う（`number` と `Date` は日時の端点として扱う）。
- 評価して初めて分かる誤り（月の範囲、範囲外、`tz` と `offset` の照合、`clock_mismatch` など）は `resolveContext` が throw する。返す `Context` の `now`、`min`、`max` は式の文字列のまま持つ（`now=now+1Y` のような前提を式のまま運ぶため。起動時に評価の誤りも検知したい場合は直後に `resolveContext` へ通す）。
- コンテキスト文字列における各キーの 3 つの状態（値あり / 値が空＝`null` / キーなし）は次のように `Context` へ写す。

| キーの状態 | `now`、`min`、`max` | `offset` | `tz` |
|---|---|---|---|
| 値あり（`key=val`） | 文字列 `val` のまま格納 | 文字列 `val` のまま格納 | 文字列 `val` のまま格納 |
| 値が空（`key=`、`null`） | `undefined`（既定へ戻す） | `undefined`（既定へ戻す） | `null`（実行環境の時計へ戻す） |
| キーなし | `base` を引き継ぐ | `offset` と `tz` がともになければ `base` を引き継ぐ。片方でもあれば引き継がず `undefined` | 同左 |

- `formatContextString` は受け取った `Context` を `resolveContext` と同じ規則で解決し、5 つのキー（`now`、`offset`、`tz`、`min`、`max`）をすべて書き出す。`now` はオフセット付き日時、`tz` は `offset` と同じ固定オフセットとする。`min` と `max` は書かれた式のまま出し、日付と時刻の間の空白だけ `T` に変換する（角括弧の注記内の空白は変えない。`number` と `Date` で渡されたものはコンテキストのオフセットの日時にする）。
- `readContextEnv` は環境変数 `TIMEFORM_CONTEXT` を読む。ライブラリが暗黙に環境変数を参照することはない。値は `parseContextString` と同じく読むときに構文を検査する。`TIMEFORM_CONTEXT` が未設定の場合、または `env` を省略して実行環境に `process.env` がない場合は、`base` と同じ内容の `Context` を返す。

### エラー

```ts
class TimeformError extends Error {
  constructor(kind: ErrorKind, reason: ErrorReason, input: string, index: number)
  readonly kind: ErrorKind        // 仕様「エラー分類」('syntax' | 'invalid_datetime' | 'out_of_range' | 'missing_sign'
                                  //   | 'range_without_anchor' | 'clock_mismatch' | 'invalid_context')
  readonly reason: ErrorReason    // kind を細分化した理由コード ("misspelled_unit", "week_truncation" などの union)
  readonly input: string          // 失敗した入力文字列
  readonly index: number          // input 内の位置 (UTF-16 code unit、0 始まり)
}

explainError(e: TimeformError): string      // 原因と対処法の文 (英語)
setErrorExplainer(explain: ((e: TimeformError) => string) | undefined): void

type Result<T> =
  | { ok: true; value: T; error: undefined }
  | { ok: false; value: undefined; error: TimeformError }
safe<A extends readonly unknown[], R>(fn: (...args: A) => R): (...args: A) => Result<R>
```

- **案内文の分離**: パーサは `kind`、`reason`、`input`、`index` のみでエラーを生成し、詳細な案内文を持たない。案内文は `explainError` が `reason`、`input`、`index` から組み立てることで、未使用時に文言がバンドルへ混入するのを防ぐ。`ErrorReason` は文字列リテラルの union 型として export する。`invalid_context` の案内文には、どのコンテキストの誤りかを示す前置き `Invalid context '<input>': ` を付ける（`input` は誤りのあったプロパティの値かコンテキスト文字列全体）。
- **既定の `message` と差し替え**: 既定の `message` は `kind` と位置のみの短い英語（例: `syntax error at 3: 500msec`）。`input` は先頭 40 文字までを入れ、それを超える場合は `…` を付けて切る（入力長上限超過のエラーで `message` が肥大化するのを防ぐため。`e.input` 自体は切らない）。`setErrorExplainer(explainError)` を呼ぶと、以降に生成される `TimeformError` の `message` が案内文になる（`e.message` のみを表示するアプリ向け）。`undefined` を渡すと既定に戻る。
  - これはモジュール内に 1 つだけ持つ可変状態であり、同一バンドル内の全呼び出しに影響する。ライブラリ側からは呼ばず、個別に `explainError(e)` を使うこと。
  - 英語以外の案内文が要るアプリケーションは、`reason` から文を組み立てる関数を独自に実装して渡す。
- **`safe(fn)`**: `fn` が `TimeformError` を throw した場合に失敗の `Result` を返すラッパーを作る（例: `safe(parseDuration)(s).value ?? 既定値`）。`TimeformError` 以外の例外はそのまま throw する。利用者が書くコードは `safe(fn)` を挟むだけで済むため、関数ごとの Safe 版は設けない（設けても覚える名前が増えるだけになる）。

### ローカルオフセットの変化検知

```ts
hasLocalOffsetChange(year?: number): boolean
```

- 実行環境のローカルオフセットが対象年（UTC の 1 月 1 日 〜 12 月 31 日）の途中で変化する場合に `true` を返す（仕様「オフセットの扱い」における、影響を受ける利用者への警告判定用）。
- 対象年の全日付の UTC 00:00 におけるローカルオフセットを `Date` から取得し、1 日でも異なる値があれば `true` とする（夏時間期間が約 1 か月しかない地域も検知するため、1 月と 7 月の 2 点比較はしない）。日時の範囲を外れる日は調べない。
- `year` を省略すると呼び出し時点の UTC の年を使う。整数でない `year` や日時の範囲（1 〜 275760）を外れる `year` は `RangeError` を throw する。

## 内部設計

### 実装規約

- モジュールのトップレベルには関数宣言、型、リテラル定数のみを置き、関数呼び出しを伴う式（`[...].map(...)`、`new X()` など）を書かない（バンドラが副作用ありとみなし、未使用でもバンドルに残るため）。ただし、`error.ts` で `setErrorExplainer` が書き換える変数 1 つだけを例外とする。
- パーサのコードにエラー案内文を書かない。
- `BigInt` は使用しない。クラス定義は `TimeformError` のみとする。

### モジュール構成

モジュール間の実行時依存は一方向に保つ。`index.ts` は公開モジュールの再 export のみを行う。図では、ほぼ全モジュールが依存する `error.ts` への矢印と type-only import を省く。

```mermaid
flowchart TD
  subgraph pub["公開 API"]
    normalize["normalize.ts"]
    context_string["context-string.ts"]
    timestamp["timestamp.ts"]
    range["range.ts"]
    duration["duration.ts"]
    context["context.ts"]
    format_timestamp["format-timestamp.ts"]
    format_duration["format-duration.ts"]
    local["local.ts"]
    explain["explain.ts"]
    within["within.ts"]
  end

  subgraph core["非公開: 構文解析、評価"]
    endpoint["endpoint.ts"]
    point["point.ts"]
    scan["scan.ts"]
  end

  subgraph base["非公開: 基盤"]
    offset["offset.ts"]
    calendar["calendar.ts"]
    digits["digits.ts"]
  end

  normalize --> duration
  normalize --> timestamp
  normalize --> range
  normalize --> format_duration
  normalize --> format_timestamp
  normalize --> context

  context_string --> context
  context_string --> format_timestamp
  context_string --> endpoint
  context_string --> point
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

  duration --> scan

  format_timestamp --> calendar
  format_timestamp --> offset
  format_timestamp --> digits

  format_duration --> digits
  local --> calendar
  explain --> scan
```

| モジュール | 公開 | 役割、主な公開関数 |
|---|---|---|
| `error.ts` | ○ | `TimeformError`、`setErrorExplainer`、`safe` |
| `explain.ts` | ○ | `explainError` |
| `scan.ts` | − | 先頭からの字句読み取り（数字列、単位）、数と単位の合計 |
| `offset.ts` | − | オフセット文字列と秒の相互変換、ローカルオフセット、タイムゾーン名のオフセット取得 |
| `calendar.ts` | − | 年、月、日、時、分、秒と epoch ms の相互変換、月の加減算、日時の範囲 |
| `digits.ts` | − | `number` の絶対値を整数部と小数部の 10 進数字列へ変換 |
| `duration.ts` | ○ | `parseDuration` |
| `point.ts` | − | 日時の式の構文解析と、`now`（ms）とオフセット（秒）による評価 |
| `endpoint.ts` | − | 区間の端点の構文解析と、2 つの端点を組にした解決 |
| `context.ts` | ○ | `resolveContext` |
| `timestamp.ts` | ○ | `parseTimestamp`、`resolveTimestamp`、`apply` |
| `range.ts` | ○ | 定義域との共通部分、`parseTimeRange`、`resolveTimeRange` など |
| `context-string.ts` | ○ | `parseContextString`（読むときの構文検査を含む）、`formatContextString`、`readContextEnv` |
| `format-timestamp.ts` | ○ | `formatTimestamp`、`formatTimeRange` |
| `within.ts` | ○ | `isWithinTimeRange` |
| `format-duration.ts` | ○ | `formatDuration`、`stringifyDuration` |
| `normalize.ts` | ○ | `normalizeTimestamp`、`normalizeDuration`、`normalizeTimeRange` |
| `local.ts` | ○ | `hasLocalOffsetChange` |
| `index.ts` | ○ | 公開モジュールの再 export のみ |

- `point.ts` と `endpoint.ts` は `Context` を知らず、`now`（ms）とオフセット（秒）のみを受け取る。コンテキストの `now` は日時の式、`min` / `max` は区間の端点の組（Duration 端点、`range_without_anchor`、`clock_mismatch` の検査を含む）であるため、`context.ts` が `point.ts` と `endpoint.ts` を呼ぶ。`timestamp.ts` と `range.ts` は、コンテキスト解決に `context.ts`、式の解析と評価に `point.ts` / `endpoint.ts` を直接使う（`context.ts` が export するのは `resolveContext` と型のみ）。`context-string.ts` は、読むときの構文検査に `point.ts`、`endpoint.ts`、`offset.ts` の構文解析のみを使う。
- `within.ts` は型以外に依存を持たず、値の比較だけを行う。
- オフセット解釈とローカルオフセット取得を `offset.ts` に分離するのは、`formatTimestamp` だけを import したときに構文解析のコードがバンドルへ入らないようにするため。

### 解釈の流れ

日時と区間の解釈は、構文解析と評価の 2 段階で行う。分けるのは、区間の両端を読み終えるまで評価順が決まらないためである。

```mermaid
flowchart TD
  In["入力文字列と ctx"] --> Ctx["1. コンテキスト解決 (offset → now → 照合 → min / max 検証)"]
  Ctx --> Len["2. 長さ検査 (256 code points 以内)"]
  Len --> Parse["3. 1 パス構文解析 (起点と演算列の plain object を構築)"]
  Parse --> Kind{"種別"}
  Kind -->|日時| EvalP["4. 起点から演算を左から順に適用 (解決時のオフセットを持ち回る)"]
  Kind -->|区間| EvalR1["4a. 独立した端点を評価"]
  EvalR1 --> EvalR2["4b. 他方依存の端点 (Duration、時刻のみ起点) を評価"]
  EvalR2 --> Domain["5. 定義域との共通部分を取る"]
```

### 数値の読み取り

期間の単位は、ms の整数倍率（`w`〜`ms`）と ns の整数倍率（全単位。`ms` は $10^6$、`us` は $10^3$、`ns` は $1$）で持つ。小数の倍率（`us` を `0.001` ms とするなど）は使わない（`9 * 0.001` が `0.009000000000000001` になるため）。

各項は整数演算を中心に 4 つのアキュムレータ（`ms` 整数合計、`ns` 整数合計、単一 ns 未満端数 `sub`、フォールバック `extra`）へ振り分け、最後に 1 回だけ `number` へ変換する。

```mermaid
flowchart TD
  Term["項: 符号、整数部 n、小数部 f (k 桁)、単位 u"] --> Int["整数部 n"]
  Term --> Frac["小数部 f (末尾の 0 を削除)"]

  Int -->|w〜ms| AddMs["ms 整数合計に加算"]
  Int -->|us、ns| AddNs["ns 整数合計に加算"]

  Frac -->|"w〜ms かつ f × u_ms / 10^k が整数"| AddMs
  Frac -->|"それ以外 (ns 単位で展開)"| NsSplit{"ns 未満の端数あり?"}
  NsSplit -->|なし| AddNs
  NsSplit -->|"あり (1 項のみ)"| Sub["単一端数 sub に保持"]
  NsSplit -->|"2 項以上 or 途中値が 2^53 超"| Extra["number フォールバック extra に加算"]

  AddMs --> Merge["最終変換 (sumValue)"]
  AddNs --> Merge
  Sub --> Merge
  Extra --> Merge
```

1. **整数部**: `w`〜`ms` は $n \times u_{\mathrm{ms}}$ を `ms` 整数合計に、`us` と `ns` は $n \times u_{\mathrm{ns}}$ を `ns` 整数合計に加算する。
2. **小数部の約分と振り分け**: 小数部の末尾の `0` を削った $k$ 桁の整数 $f$ に対し、$f \times u / 10^k$ を計算する。掛ける前に $u$ が 10 で割り切れる間 $u$ を 10 で割り $k$ を 1 減らすことで途中の整数を小さく保つ。
   - `w`〜`ms` で結果が安全な整数なら `ms` 整数合計に加算する（`1.15h` の小数部は $15 \times 36{,}000 = 540{,}000$ ms。`Number("1.15") * 3600000` の誤差を避ける）。
   - それ以外は ns 単位で整数部と ns 未満に展開する。`s`、`ms`、`us`、`ns` は $u_{\mathrm{ns}}$ が $10^e$ なので小数部数字列を $e$ 桁で直接分割でき、それ以外は $u_{\mathrm{ns}}$ で同様に約分して乗算する（`1.0000001h` の小数部は $1 \times 360{,}000$ ns）。
3. **ns 未満の端数とオーバーフロー**:
   - ns 未満の端数を持つ項が 1 つだけで、かつ $|\mathrm{ms} \times 10^6 + \mathrm{ns}| \le 2^{53} - 1$ なら、`ns` 整数合計と端数数字列から 10 進文字列を組み立て `Number(文字列)` で 1 回だけ `number` にする（`1us200.5ns` や `stringifyDuration` 出力の往復を保つ）。
   - 途中の整数が $2^{53}$ を超える場合や、ns 未満の端数を持つ項が 2 つ以上ある場合は、`number` として `extra` に加算し最後に加える（「[精度の制限](#精度の制限)」）。ns 未満の端数を持つ項が 1 つだけでも、合計が上の範囲を超える場合は同じく `number` として最後に加える。
4. **最終変換**: `sub` がない場合、$|\mathrm{ms} \times 10^6 + \mathrm{ns}| \le 2^{53} - 1$ なら $(\mathrm{ms} \times 10^6 + \mathrm{ns}) / 10^6$ と割り算 1 回で `number` にする（`1ms118us` を `1 + 118000 / 1e6` と分けて足すと `1.1179999999999999` になる誤差を避ける）。範囲を超える場合は $\mathrm{ms} + \mathrm{ns} / 10^6$ とする。

合計の範囲は仕様「加減算」のとおり。期間の式では符号付きの項をまとめて 1 回だけ変換し、日時の式では暦単位、切り捨て、時刻設定を挟まずに連続する期間の項をまとめて 1 回だけ変換する。

日時の小数秒は、右を `0` で埋めた先頭 3 桁を ms 整数部、残りを ms 小数部として `Number("<3桁>.<残り>")` で読む。

### 暦の計算

固定オフセットのみを扱うため、`epoch ms + オフセットの ms` を UTC 日時として `Date` に渡せば、そのオフセットでの年、月、日、時、分、秒を得られる。自前の暦変換は持たず、`Date` の UTC メソッドのみで計算する。

`Date` は ms の小数部を 0 方向へ切り捨てるため、オフセットを足す前に値を `Math.floor` で整数部と小数部に分け、オフセットは整数部だけに足す。

$$
\mathrm{ts} = \lfloor \mathrm{ts} \rfloor + r \quad (0 \le r < 1), \qquad \mathrm{localInt} = \lfloor \mathrm{ts} \rfloor + \mathrm{offset}_{\mathrm{ms}}
$$

- **小数部の扱い**: 負の値（1970 年より前）でも前の ms に収まり、先にオフセットを足した際の小数部の丸め誤差（例: `100.2` に `-01:00` を足すと小数部が `0.20000000018626451` にずれる）を防げる。小数部 $r$ は経過時間の加減算と暦単位の加減算では保持し、切り捨てと時刻設定では捨てる（仕様「演算のオフセットと数値変換」）。
- **範囲の保証**: 値の範囲の上限を `Date` 上限の 1 日前にしているため、範囲内の値にどのオフセットを足しても `Date` の範囲に収まる。`Date` の結果が `NaN` になった場合は `out_of_range` とする。
- **フィールドからの組み立て**: `new Date(0)` に対して `setUTCFullYear(年, 月, 日)` と `setUTCHours(時, 分, 秒, 0)` を使う。範囲外の日、時、分、秒は `Date` が上位フィールドへ繰り上げ、仕様「日時の各欄の値の扱い」と同じ結果になる（`Date.UTC` は年 0〜99 を 1900 年代と解釈するため使わない）。
- **月の加減算**: 年と月だけを先に計算し、日が移動先の月の日数を超えていれば末日に丸める。月の日数はうるう年判定の規則から直接求める（`setUTCMonth` は `01-31` の 1 か月後が `03-03` になり、翌月 0 日を `Date` に作らせる方法も日時の範囲最終月で `Date` の範囲を外れる）。
- **暦単位の加減算の結果**: 元の値に $\Delta d \times 86{,}400{,}000$（$\Delta d$ は移動日数）を加算する。

### 出力

`number` を 10 進の数字列にする処理は、`digits.ts` の 1 つの関数にまとめ、`String(絶対値)` の結果を整数部と小数部の数字列へ分ける（符号は呼び出し側で扱う）。`String` は `number` の最短 10 進表現を返すため、仕様「日時の出力」の最短形に一致する。絶対値が $10^{-6}$ 未満の値は `"5e-7"` のような指数表記になるため、同関数内で小数の数字列へ展開する。

- **日時**: 「[暦の計算](#暦の計算)」と同様に整数部（`Math.floor`）へオフセットを足して `Date` で年、月、日、時、分、秒、ms に分解し、ms を 3 桁に 0 埋めした後ろへ小数部の数字列を続け、末尾の `0` を削る。負の値の小数部は `値 - Math.floor(値)` を `digits.ts` に通して得る（「[精度の制限](#精度の制限)」の 1970 年より前の出力）。
- **期間**: 分解、単位選択、丸め、丸め後の再選択は仕様「期間の表示」の手順に従う（`stringifyDuration` は仕様「正規化」の期間規則）。値を「ns の個数の数字列」と「ns 未満の数字列」に分け、各単位の ns 値で 1 桁ずつ割る筆算で処理することで、どの単位でも統一的に扱い、`maxUnit` が `ns` で個数が $2^{53}$ を超える場合も桁を落とさない。丸め判定には ns 未満の数字列も参照する（`0.5` ms を `maxUnits: 1`、`minUnit: 's'`、`digits: 4` で出力すると `0.0005s`。ちょうど半分かどうかの判定は残りの全桁が `0` かまで確認する）。

## テスト

- **仕様 fixture**: `test/fixtures/timeform/`（仕様リポジトリの commit を pin した写し）のうち、基本版のもの（`timezone/` 配下と `auto.json` 以外）をすべて実行する。`resolved_zone` は `resolve*` 系で検証する。`apply` の fixture は、`base` の値とコンテキストのオフセットの組を `apply` に渡し、返された組で検証する。
  - 「[精度の制限](#精度の制限)」により通らない fixture は写しを改変せず、`test/fixture-overrides.ts` に ID と理由を書いて除外する。除外対象は精度の制限に該当するもののみに限定し、一覧で件数を把握できるようにする。
- **API 単体テスト**: コンテキスト解決順、`{ ...resolved, now }` での定義域追従、`safe`、`setErrorExplainer`、`RangeError` を throw する引数、日時の範囲の両端（上限に `+23:59:59`、下限に `-23:59:59` を付けた解釈と出力）、1970 年より前の暦計算、組を渡した `apply` と `format*`、`isWithinTimeRange` の区間の境界などを個別に検証する。
- **バンドル検査**: 以下の 4 つの entry point を `bun build --minify` でバンドルし、サイズ上限と混入禁止コードを確認するテストを置く。サイズ上限は実装時の実測値 + 10% を個別に設定し、上限を引き上げる変更では理由をコミットメッセージに明記する。

| entry point（単体 import） | 上限（実測値） | 含まれてはならないもの |
|---|---|---|
| `formatDuration` | 3893 バイト（3539） | 解釈のコード（`range_without_anchor` などの理由コード）、`TimeformError`、エラー案内文 |
| `parseDuration` | 5146 バイト（4678） | 日時の式のコード、エラー案内文 |
| `parseTimeRange` | 20199 バイト（18362） | エラー案内文 |
| `isWithinTimeRange` | 251 バイト（228） | 解釈のコード、`TimeformError`、エラー案内文 |

## 不採用とした設計案

| 案 | 採らない理由 |
|---|---|
| 値を整数の ms に丸める | `number` は小数を持てるため丸める必要がなく、仕様「型に収めるのに必要な分を超えて丸めない」に反する |
| 式中の数値を BigInt の 10 進数で厳密に合計する | 改善するのは 15 桁超の数と 1 ns 未満端数の合算における最下位桁のみで、日常的な入力に現れず実装と可読性の負担が大きい（「[精度の制限](#精度の制限)」として許容する） |
| メソッドを持つコンテキストクラス | コンテキスト生成時に未使用メソッドまでバンドルに入り（ブラウザで一部の関数だけを使う場面）、利用者は関数とメソッドの 2 系統を覚えることになる |
| 解決済みコンテキストに解決済み `min`、`max` や秒単位 `offset` を追加する | `{ ...resolved, now: 別の値 }` のように元のプロパティだけ上書きした際に、追加プロパティが古いまま残る（「同一概念の重複プロパティ」） |
| 関数ごとの Safe 版（`parseDurationSafe` など） | 利用者が書くコードは `safe(fn)` を挟む場合と変わらず、覚える名前が倍になるだけ |
| `apply` とは別に、組を返す版の関数を設ける | 組で演算を続ける利用者は、毎回値とオフセットへ分解して `ctx` を組み立て直すことになる。`apply` が組を受けて組を返せば `apply(a, '+1M')` と書ける |
| 解決時のオフセットを返すかを引数で切り替える | 戻り値の形が `base` の型ではなく別の引数で決まるため、組を渡して `number` を受け取るような、入力と戻り値の形がずれる書き方を許してしまう |
| 値の型を差し替える抽象（`number` と Temporal で評価コードを共有） | 抽象層のコードが全利用者のバンドルに入り、Temporal を使わない利用者が書くコードは短くならない。Temporal 版を作る場合は共有せず別実装とする |
| 入力種別を自動判定する関数 | 利用者は入力欄ごとに種別を把握しているため用途がない |
