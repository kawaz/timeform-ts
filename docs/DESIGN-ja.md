# timeform-ts 設計

[timeform 仕様](https://github.com/kawaz/timeform/blob/main/docs/SPEC-ja.md) (基本版) の TypeScript 実装 `@kawaz/timeform` の設計。文法と意味は仕様が定め、この文書は TypeScript でどういう値と関数にするか、内部をどう組むかを決める。仕様の節は、仕様の「期間の評価」のように見出しの名前で指す。

## 目的

- 仕様の基本版 (固定の UTC オフセット) の文字列を、JS でそのまま使える値に解釈し、値を仕様の形の文字列に出力できるようにする
- JS の利用者が新しい型や作法を覚えずに使えるようにする (値は `Date.now()` や `new Date(ms)` とそのまま繋がる)

## 増やしたくないもの

目的と同じ重さで守る。追加を検討する時は、ここに反しないかを先に確かめる。

| 増やしたくないもの | 指すもの |
|---|---|
| 利用者の bundle の大きさ | 利用者が import した関数と、その関数が実行時に呼ぶコードだけが bundle に入ること。使わない関数、使わない文言が入らないこと |
| 公開する名前の数 | `src/index.ts` が export する関数・型・class の数 |
| 独自の値の型 | 利用者が値を読み書きするために覚える class や branded type |
| 実行時の依存 | `dependencies` に入るパッケージ (0 個を保つ) |
| 同じものを指す欄の重複 | 1 つの概念を 2 つの欄 (文字列と数値など) で公開すること。片方だけ書き換えた状態が書けてしまうため |

## 範囲

- 扱う: 仕様の基本版の全部 (期間・日時・区間の解釈、解決時のオフセット、起点を与えた演算の適用、定義域、出力と正規化、コンテキスト文字列、エラー分類)
- 扱わない: タイムゾーンあり版、Temporal の型で値を持つ版、npm に公開する時の配布形式 (JS と型定義の出力)。どれもこの設計の上に後から足せるが、この設計はそれらのための抽象を先に用意しない (「増やしたくないもの」の bundle と名前の数に反するため)

## 値

| 値 | 型 | 内容 |
|---|---|---|
| 日時 | `number` | epoch (1970-01-01T00:00:00Z) からの ms。小数も持つ |
| 期間 | `number` | 符号付きの ms。小数も持つ |
| 区間 | `{ since: number \| null, until: number \| null }` | 半開区間 `[since, until)`。`null` はその側が無制限。どちらも `null` でなく `since >= until` なら空区間 |
| オフセット | `string` | `Z`、`z`、`±HH:MM`、`±HHMM`、`±HH:MM:SS`、`±HHMMSS` のどれか |

- 仕様の「数値型と精度」の「小数も持てる実装」にあたる。1ms 未満は小数部で持つ (`500us` は 0.5)
- 区間の無制限を `null` にするのは、`JSON.stringify` でそのまま往復でき、型が無制限の場合の分岐を利用者に求めるため (`Infinity` は JSON で `null` になり、`new Date(Infinity)` は不正な日時になる)

### 範囲

- 日時: `0001-01-01T00:00:00Z` から `275760-09-13T00:00:00Z` (8.64e15 ms。`Date` の上限) まで
  - 下限を 0001 年にするのは、どのオフセット (-23:59:59 まで) で出力しても年が 0 以上に収まり、出力をそのまま解釈し直せるため
- 期間: 絶対値が 2^53 − 1 ms (`Number.MAX_SAFE_INTEGER`) まで
- 範囲外は `out_of_range`。式の途中の値が範囲を出た場合も `out_of_range` にする

### 精度の制限

計算は number (IEEE 754 の倍精度) で行う。次の場合、最後の桁が 10 進で正確に計算した値とずれることがある。これはこの実装の制限として受け入れる。

- 有効数字が 15 桁を超える数を書いた場合
- 1ns より細かい端数を持つ項を複数足した場合
- 日時の値。2026 年ごろの epoch ms は約 1.8 × 10^12 で、区別できる最小の差は約 240ns

普通に書く入力 (`1h30m`、`1.15h`、`0.5ms`、`0.1ms0.2ms`) はずれない。そのための計算の仕方は「数の読み方」に書く。

## 公開 API

すべて `@kawaz/timeform` からの named export。class のメソッドは持たない (使わない操作が bundle に入るため)。

### コンテキスト

```ts
type Context = {
  now?: number | Date | string   // number は epoch ms、string は日時の式 ("-1d"、"now+1Y")。省略すると実際の現在時刻
  offset?: string                // 省略すると実行環境のローカルのオフセット
  min?: number | string          // 定義域の下端。number は epoch ms、string は端点の式 ("30d"、"now/D")
  max?: number | string          // 定義域の上端
}
type ResolvedContext = Context & { now: number; offset: string }

resolveContext(ctx?: Context): ResolvedContext
```

- `Context` は、解釈の前提を書く定義。アプリケーションが持ち続け、まとまった入力を解釈するたびに `resolveContext` に通す。`now: 'now+1Y'` は「来年の今を now として処理する」という前提を表し、通すたびに実際の現在時刻から解決される
- `resolveContext` が返す `ResolvedContext` は、1 回のまとまり (コマンドの引数一式など) の間だけ使う値。`now` を ms に、`offset` を仕様の「日時の出力」の形の文字列 (`Z`、`+09:00`、`+09:18:59`) に固定する。`min` と `max` は書かれたまま残す
  - `min` と `max` を値に直さないのは、now から導出されるものだから。`{ ...resolved, now: 別の値 }` と now だけ替えた時に、定義域も新しい now で解決される (コンテキスト文字列に `,now=` を足して使い回す時と同じ振る舞い)
  - `ResolvedContext` は `Context` に代入できる型なので、どの関数にもそのまま渡せる。2 つを見分けるための class も branded type も持たない
- 解決の順は仕様の「読み込み」と同じ。先に `offset` を決め、そのオフセットと実際の現在時刻で `now` の式を解決する。`min` と `max` は、その now とオフセットで一度解決して誤りがないことを確かめる (結果は持たない)
- `ctx` を引数に取る関数はすべて、受け取った `Context` を同じ規則で解決してから使う。`ctx` を省略すると、呼び出しごとに既定のコンテキスト (実際の現在時刻、ローカルのオフセット、定義域なし) を作る
- 文字列の欄 (`offset`、`min`、`max`、`now`) の空文字列は、その欄を省略したのと同じ (環境変数などで値を空にして打ち消す使い方のため)
- ローカルのオフセットは、解決する時点の `new Date().getTimezoneOffset()` から読む (分の単位)。秒まであるローカルのオフセットは読めない (現在の時刻に秒まであるオフセットを使う地域が無いため、この制限を受け入れる)
- コンテキストの誤り (不正なオフセット、`now`・`min`・`max` の式の誤り、NaN や範囲外の `now`) は `invalid_context`

### 解釈

```ts
type TimeRange = { since: number | null; until: number | null }

parseDuration(s: string): number
parseTimestamp(s: string, ctx?: Context): number
parseTimeRange(s: string, ctx?: Context): TimeRange
parseTimeRangeFromEnds(since: string | undefined, until: string | undefined, ctx?: Context): TimeRange
```

- 失敗すると `TimeformError` を throw する
- `parseTimeRangeFromEnds` は、CLI の `--since` / `--until` のように端点が別々に渡される場合に使う。端点の省略は `undefined`。空文字列はエラー (`syntax`。`--since "$SINCE"` の変数が空に展開された事故を、端点の省略と取り違えないため)
- 定義域 (仕様の「定義域」) は `parseTimeRange` と `parseTimeRangeFromEnds` の結果に適用する

### 解決時のオフセットと、起点を与えた演算の適用

```ts
type ResolvedTimestamp = { timestamp: number; offset: string }
type ResolvedTimeRange = { since: ResolvedTimestamp | null; until: ResolvedTimestamp | null }

resolveTimestamp(s: string, ctx?: Context): ResolvedTimestamp
resolveTimeRange(s: string, ctx?: Context): ResolvedTimeRange
resolveTimeRangeFromEnds(since: string | undefined, until: string | undefined, ctx?: Context): ResolvedTimeRange

apply(base: number, expr: string, ctx?: Context): number
resolveApply(base: number, expr: string, ctx?: Context): ResolvedTimestamp
```

- `resolve*` は、値と一緒に仕様の「解決時のオフセット」を返す。`parse*` は同じ評価の値だけを返すので、値は必ず一致する
- `apply` は、`base` を起点にして、演算で始まる式 (`+1M`、`/D`、`T09:00`) を評価する (仕様の「起点を与えた演算の適用」)。`ctx` の `now` は使わず、`offset` だけを使う。演算で始まらない式は `syntax`
- 入力に書かれたオフセットを保ったまま演算を続けるには、解決時のオフセットを次の `ctx` に渡す

```ts
const a = resolveTimestamp('2026-01-31T23:30+01:00')
const b = resolveApply(a.timestamp, '+1M', { offset: a.offset })   // +01:00 の暦で 1 か月後
formatTimestamp(b.timestamp, b.offset)
```

### 出力と正規化

```ts
formatTimestamp(ts: number, offset?: string): string
formatTimeRange(r: TimeRange, offset?: string): string
formatDuration(d: number, opts?: FormatDurationOptions): string   // 表示用 (仕様の「期間の表示」)
stringifyDuration(d: number): string                               // 解釈し直せる形 (仕様の「正規化」の期間。"1h30m"、"0s-1h30m")

normalizeTimestamp(s: string, ctx?: Context): string
normalizeDuration(s: string): string
normalizeTimeRange(s: string, ctx?: Context): string
```

- `offset` を省略すると、呼んだ時点のローカルのオフセットで出力する。`normalize*` はコンテキストのオフセットで出力する
- `FormatDurationOptions` の欄と既定値は仕様の「期間の表示」の表のとおり (`maxUnits`、`maxUnit`、`minUnit`、`digits`、`padUnits`、`padFirstUnit`、`padDigits`、`roundingMode`)
- 不正なオプション、不正な `offset`、NaN・Infinity・範囲外の値を渡した場合は `RangeError` を throw する。`TimeformError` は利用者が書いた入力の誤りを表し、これらは呼び出すプログラムの誤りなので分ける (`Intl.NumberFormat` が不正なオプションに `RangeError` を throw するのと同じ)

### コンテキスト文字列

```ts
parseContextString(s: string, base?: Context): Context
formatContextString(ctx?: Context): string
readContextEnv(base?: Context, env?: Record<string, string | undefined>): Context
```

- `parseContextString` は仕様の「コンテキスト文字列」を読み、`base` (アプリケーションの既定のコンテキスト) をキーごとに上書きした `Context` を返す。`now`・`min`・`max` は式の文字列のまま入れる (解決は `resolveContext` がする)
- `tz` は読み捨て、`tz_enabled` は値を検査して (`true`・`false`・空以外は `invalid_context`) 読み捨てる。`offset`・`tz`・`tz_enabled` のどれかが書かれていれば、`base` の `offset` は残さない (仕様の「キーと上書きの規則」)
- `formatContextString` は 6 つのキーをすべて書き出す。`now` はオフセット付きの日時、`min` と `max` は書かれた式のまま (number で渡されたものは日時にして書く)、`tz` は常に空、`tz_enabled` は常に `false`
  - `tz` を常に空にするのは、実行環境のタイムゾーン名を記録するには「オフセットを省略していたか」を `ResolvedContext` に別の欄で持つ必要があり、`offset` を上書きした時にその欄だけ古くなるため (「同じものを指す欄の重複」)。仕様は、タイムゾーン名が分からない実装が `tz` を空にすることを認めている
- `readContextEnv` は環境変数 `TIMEFORM_CONTEXT` を読む。ライブラリが暗黙に環境変数を読むことはしない。`env` を省略し、実行環境に `process.env` が無い場合は `base` をそのまま返す

### エラー

```ts
class TimeformError extends Error {
  kind: 'syntax' | 'invalid_datetime' | 'out_of_range' | 'missing_sign'
      | 'range_without_anchor' | 'clock_mismatch' | 'invalid_context'   // 仕様の「エラー分類」
  reason: ErrorReason    // kind より細かい理由の code ("misspelled_unit"、"week_truncation" など。文字列リテラルの union)
  input: string          // 失敗した文字列そのもの
  index: number          // input の中の位置 (UTF-16 の code unit で 0 始まり)
}

explainError(e: TimeformError): string      // 原因と対処法の文 (英語)
explainErrorJa(e: TimeformError): string    // 同じ内容の日本語
setErrorExplainer(explain: ((e: TimeformError) => string) | undefined): void

type Result<T> =
  | { ok: true; value: T; error: undefined }
  | { ok: false; value: undefined; error: TimeformError }
safe<A extends readonly unknown[], R>(fn: (...args: A) => R): (...args: A) => Result<R>
```

- 解釈のコードは、エラーを `kind`・`reason`・`input`・`index` だけで作る。案内の文 (「`msec` は使えない。ミリ秒は `500ms` と書く」など) は解釈のコードに置かず、`explainError` が `reason`・`input`・`index` から作る。案内の文を使わない利用者の bundle に文言が入らないようにするため
- 既定の `message` は、`kind` と位置だけの短い英語 (例: `syntax error at 3: 500msec`)
- `setErrorExplainer(explainError)` を呼ぶと、以後に作られる `TimeformError` の `message` が案内の文になる (`e.message` だけを表示するアプリケーション向け)。`undefined` を渡すと既定に戻る
  - これは module の中に 1 つだけ持つ可変の状態で、同じ bundle の中の全ての呼び出しに効く。ライブラリから呼ぶと利用側のアプリケーションの表示も変わるので、ライブラリは呼ばずに `explainError(e)` を使う
- `safe(fn)` は、`fn` が `TimeformError` を throw したら失敗の `Result` を返す関数を作る (`safe(parseDuration)(s).value ?? 既定値`)。`TimeformError` 以外の例外はそのまま throw する。関数ごとの Safe 版は持たない (「公開する名前の数」)

### 実行環境のローカルのオフセットの問い合わせ

```ts
hasLocalOffsetChange(year?: number): boolean
```

- 実行環境のローカルのオフセットが、その年 (UTC の 1 月 1 日から 12 月 31 日) のうちに変わるなら `true` (仕様の「オフセットの扱い」の、影響を受ける利用者にだけ警告を出すための手がかり)
- その年の毎日の UTC 00:00 のローカルのオフセットを `Date` から読み、1 つでも違えば `true` にする (夏時間の期間が約 1 か月しかない地域も拾うため、1 月と 7 月の 2 点の比較にしない)

## 内部の構成

### 守る決まり

- module の最上位には、関数の宣言、型、リテラルだけで書いた定数を置く。最上位で関数を呼ぶ式 (`[...].map(...)`、`new X()`) を書かない。bundler が副作用のある式とみなし、使わなくても bundle に残るため
- 解釈のコードに案内の文を書かない
- bigint を使わない。class は `TimeformError` だけ

### module

| module | 内容 | 依存先 |
|---|---|---|
| `error.ts` | `TimeformError`、`setErrorExplainer`、`safe` | なし |
| `explain.ts`、`explain-ja.ts` | `explainError`、`explainErrorJa` | `error.ts` |
| `scan.ts` | 文字列を先頭から読む関数 (数字の並び、単位、オフセット、角括弧の注記)、数と単位から ms を作る計算 | `error.ts` |
| `duration.ts` | `parseDuration` | `scan.ts` |
| `calendar.ts` | 年・月・日・時・分・秒と epoch ms の相互の変換、月の加減算 (`Date` の UTC のメソッドを使う) | なし |
| `point.ts` | 日時の式を起点と演算の並びに読む関数と、それを now (ms) とオフセット (秒) で評価する関数。公開しない | `scan.ts`、`calendar.ts` |
| `context.ts` | `resolveContext`、ローカルのオフセットの読み取り | `point.ts` (`now` の式の解決) |
| `timestamp.ts` | `parseTimestamp`、`resolveTimestamp`、`apply`、`resolveApply` | `point.ts`、`context.ts` |
| `range.ts` | 区間の端点の解決、定義域との共通部分。`parseTimeRange` など | `point.ts`、`context.ts` |
| `context-string.ts` | `parseContextString`、`formatContextString`、`readContextEnv` | `context.ts`、`format-timestamp.ts` |
| `format-timestamp.ts` | `formatTimestamp`、`formatTimeRange` | `calendar.ts` |
| `format-duration.ts` | `formatDuration`、`stringifyDuration` | なし |
| `normalize.ts` | `normalize*` | 解釈と出力の module |
| `local.ts` | `hasLocalOffsetChange` | なし |
| `index.ts` | 上の再 export だけ | — |

`point.ts` は `Context` を知らず、now の ms とオフセットの秒だけを受け取る。コンテキストの `now` の式も日時の式なので、`context.ts` が `point.ts` を呼ぶ。この向きにそろえて、module の依存を循環させない。

### 解釈の流れ

1. 入力の長さ (256 code point) を確かめる
2. 文字列を先頭から 1 回読み、日時の式は「起点」と「演算の並び」の plain object にする。区間は端点ごとにそれを作る
3. コンテキストを解決する
4. 起点から始めて演算を左から順に適用する。値と一緒に、最後に使ったオフセット (解決時のオフセット) を持ち回る
5. 区間は、もう一方の端点に依存する端点 (Duration と、起点が時刻だけの表記の端点) を後に評価する。最後に定義域との共通部分を取る

読む段階と評価する段階を分けるのは、区間の端点の評価の順が、両方の端点を読むまで決まらないため。

### 数の読み方

数と単位の積と、その合計は、次のように計算する。

1. 小数部の無い数は `整数 * 単位の ms` (number の整数の演算で正確)
2. 小数部のある数は、小数点を除いた数字列を整数にし、`整数 * 単位の ms / 10^小数部の桁数` と計算する。`Number("1.15") * 3600000` は 4139999.9999999995 になるが、`115 * 3600000 / 100` は 4140000 になる
3. 2 の結果に 1ms 未満の端数がある項は、ns の整数にして別の変数に足し、最後に 1 回だけ `ns の合計 / 1e6` を ms に足す。`0.1ms0.2ms` が 0.30000000000000004 でなく 0.3 になる
4. 2 と 3 で整数が 2^53 を超える場合と、ns でも整数にならない項は、number の小数の計算のまま足す (「精度の制限」)

日時の小数秒は、先頭の 3 桁を ms の整数、残りを ms の小数部として `Number("<3 桁>.<残り>")` で読む。

### 暦の計算

固定のオフセットしか扱わないので、`epoch ms + オフセットの ms` を UTC の日時として `Date` で読めば、そのオフセットでの年・月・日・時・分・秒が得られる。暦の計算は `Date` の UTC のメソッドだけで行い、自前の暦の変換を持たない。

- 欄から時点を作る時は `setUTCFullYear(年, 月, 日)` と `setUTCHours(時, 分, 秒)` を使う。範囲を超えた日・時・分・秒は `Date` が上の欄へ繰り上げ、仕様の「日時の各欄の値の扱い」と同じ結果になる。`Date.UTC` は年 0〜99 を 1900 年代と読むので使わない
- `Date` は ms の小数部を捨てるので、値を整数部と小数部に分け、整数部だけを `Date` に渡す。小数部は、経過時間の加減算と暦の単位の加減算では保ち、切り捨てと時刻の設定では捨てる (仕様の「演算のオフセットと数値変換」)
- 暦の単位の加減算の結果は、元の値に、日付を動かした日数 × 86400000 を足した値にする

### 出力

- 日時: 整数部を `Date` で年・月・日・時・分・秒・ms に分け、小数部は `String(値)` の小数点より後ろの数字列をそのまま ms の後ろに続ける (`String` は number を最短の 10 進数にするので、仕様の「日時の出力」の最短の形になる)
- 期間: ms の整数部は number の整数の演算で d・h・m・s・ms に分ける。1ms 未満は `String(値)` の小数部の数字列を 3 桁ずつ us・ns に分ける。`digits` の位置での丸めは、数字列の上で行う (整数部の割り算は筆算と同じく 1 桁ずつ)

## テスト

- 仕様の fixture (`test/fixtures/timeform/`。仕様のリポの commit を pin した写し) を全部読む。`resolved_zone` は `resolve*` で、`apply` は `resolveApply` で確かめる
- 「精度の制限」で通らない fixture は、写しを書き換えず、`test/fixture-overrides.ts` に id と理由を書いて除外する。除外は精度の制限にあたるものだけに限り、一覧で数が見えるようにする
- bundle の検査: 次の 3 つの entry point を bundler にかけ、大きさと中身を確かめるテストを置く
  - `formatDuration` だけを import したもの: 解釈のコード (`range_without_anchor` の文字列) と案内の文が入っていないこと
  - `parseDuration` だけを import したもの: 案内の文と、日時の式のコードが入っていないこと
  - `parseTimeRange` だけを import したもの: 案内の文が入っていないこと
  - 大きさの上限は、実装した時の実測値に 10% を足した値を、3 つそれぞれに書く。上限を超える変更は、上限を書き換える理由を commit に書く
- API ごとのテスト (コンテキストの解決の順、`{ ...resolved, now }` で定義域が付いてくること、`safe`、`setErrorExplainer`、`RangeError` になる引数) を足す

## 採らなかった形

| 形 | 採らない理由 |
|---|---|
| 値を整数の ms に丸める | number は小数を持てるので、丸める必要が無い。仕様の「型に収めるのに必要な分を超えて丸めない」に反する |
| 式の中の数を bigint の 10 進数で正確に合計する | 得られるのは、15 桁を超える数と 1ns 未満の端数の合計の最後の桁だけ。普通の入力には現れず、コードと読む負担が増える (「精度の制限」として受け入れる) |
| メソッドを持つコンテキストの class | コンテキストを作ると使わないメソッドも bundle に入る。関数とメソッドの 2 組を公開することになる |
| 解決したコンテキストに、`min`・`max` を解決した値や `offset` の秒数の欄を足す | 元の欄だけ上書きした時に、足した欄が古いまま残る (「同じものを指す欄の重複」) |
| 関数ごとの Safe 版 (`parseDurationSafe` など) | 公開する名前が 2 倍になる。`safe(fn)` 1 つで足りる |
| 値と解決時のオフセットを返すかを引数で選ぶ、`apply` を overload にする | 引数で戻り値の型が変わり、`safe(fn)` の型も overload では最後の signature しか拾えない |
| 版ごとに値の型を差し替える抽象 (number と Temporal で評価のコードを共有する) | 抽象のコードが全利用者の bundle に入る。Temporal の版を作る時は、共有せずに別の実装として書く |
| 入力の種類の自動判定の関数 | 利用者は入力欄ごとに種類を知っているので、使う場面が無い |
