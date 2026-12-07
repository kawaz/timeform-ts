# timeform TypeScript API (`@kawaz/timeform`)

[timeform 仕様](https://github.com/kawaz/timeform/blob/main/docs/SPEC-ja.md) (基本版) の TypeScript の API。文法と意味は timeform 仕様が定める。この文書から仕様を指すときは、仕様の「日時の評価」のように仕様の見出しの名前で書く。この文書の節には 1 から番号を振り、この文書の中では 1.1 のように番号で指す。

タイムゾーンあり版の差分は [API-timezone-ja.md](API-timezone-ja.md) にある。

文法と意味 (timeform 仕様) は文字列の表記と解釈だけを定める。number などの文字列以外の入力をどう受け付けるかは、各言語の API が決める。

パッケージは、値を表す型ごとに版を分け、版ごとにサブパッケージにする。

- `@kawaz/timeform/ms`: 値を number の ms で持つ版 (1)
- `@kawaz/timeform/temporal`: 値を Temporal の型で持つ版 (2)
- `@kawaz/timeform` (パッケージの直下): `@kawaz/timeform/ms` を re-export する

各版は同じ関数名と引数の並びを持ち、主に型が違う (型以外の違いは 2 節に書く)。import 元を変えるだけで版を切り替えられる。使わない版のサブパッケージは読み込まれない。TimeformError、文法、コンテキストの文字列は版をまたいで共有する。TimeformError は 1 つのクラスなので、どの版のエラーも `instanceof` で判定できる。

## 1. `@kawaz/timeform/ms`

Temporal に依存しない。値はすべて ms 単位の number で、小数も持てる実装 (仕様の「数値型と精度」) として振る舞う。整数に限らず、1ms 未満の端数も小数部として持つ (`500us` は 0.5、`-0.5ms` は now − 0.5)。日時と期間の演算には専用の関数を用意せず、number の `+` / `-` をそのまま使う。

数値の精度と変換:

- 式から得た 10 進の値は、最も近い number にする (JS が数値リテラルを number にするときと同じ変換)。number で区別できる最小の差は値の大きさで決まり、2026 年ごろの日時 (epoch から約 1.8 × 10¹² ms) では約 0.00024 ms (約 240ns)、1 時間の期間では 1ns より十分に小さい。
- 日時の小数秒も最も近い number に変換するので、区別できる差より細かく書いた小数秒は、書かれた秒の外に出ることがある (`2026-01-01T00:00:59.99999999Z` は 2026-01-01T00:01:00Z になる。ずれは区別できる最小の差の半分まで)。
- 範囲 (下の日時の範囲と期間の範囲) は、number に変換した値で判定する。
- 引数の number (`now`、format 系の関数に渡す値) も整数に限らない (`performance.timeOrigin + performance.now()` のような、小数を含む ms の値をそのまま渡せる)。

値の範囲:

- 日時の範囲は `0001-01-01T00:00:00.000Z` (epoch から −62135596800000 ms) から `275760-09-13T00:00:00.000Z` (8.64e15 ms。JS の Date と Temporal の上限と同じ) まで。
  - 下限を `0001-01-01T00:00:00Z` にするのは、どのオフセット (最も負の -23:59:59 も含む) で出力しても年が 0 以上に収まり、出力を解釈し直せるようにするため。
  - 負のオフセットで出力すると年 0 の表記になることがある (`0001-01-01T00:00:00Z` を -01:00 で出力すると `0000-12-31T23:00:00-01:00`) が、表す時点は範囲内で、そのまま解釈し直せる。範囲外になるのは、表す時点が下限より前の場合。
- 期間の範囲は、絶対値が 2⁵³ − 1 ms (number の安全な整数の上限) まで。
- どちらも範囲外はエラー (`out_of_range`。その実装が値を表せないため)。

オフセットの扱い:

- コンテキストのオフセットを省略した場合 (仕様の「オフセットの扱い」) は、コンテキストを作るとき (`newParserContext`) に、その時点 (実際の現在時刻。`init.now` に別の時刻を渡していても同じ) のローカルのオフセットを `Date` から読む。秒まであるオフセットを落とさないよう、分より下を切り捨てる `getTimezoneOffset()` ではなく、ローカルの年・月・日・時・分・秒から求める。読んだオフセットは、そのコンテキストのオフセットとして固定し、`withNow` (1.1) で now を差し替えても求め直さない。
- 実行環境のタイムゾーン名は、Intl から名前だけを読む (`Intl.DateTimeFormat().resolvedOptions().timeZone`)。オフセットの計算などの処理は Intl にさせない。名前は初めて必要になったときに 1 回だけ読んで保持し、以降はその値を使う (コンテキストを作るたびに `Intl.DateTimeFormat` を作り直すのは無駄なため)。実行の途中で実行環境のタイムゾーンの設定が変わっても、読み直さない。保持するのは名前だけで、ローカルのオフセットは上のとおり `Date` から読む (オフセットは時点によって変わるため)。
- 読んだ実行環境のタイムゾーン名は、コンテキストのオフセットを省略した場合の、仕様の「書き出し」の `tz` と `p.tz` (1.1) にだけ使う。

型とエラー:

```ts
type EpochMs = number      // 日時 (epoch からの ms。小数も含む)
type DurationMs = number   // 期間 (ms。小数も含む)
type Offset = string       // "Z"、"z"、"±HH:MM"、"±HHMM"、"±HH:MM:SS"、"±HHMMSS" のどれか。コンテキストを作るときに検査する

type ParserContextInit = {
  now?: EpochMs | undefined
  offset?: Offset | undefined
  tz?: string | undefined    // 値を検査せずに捨てる (仕様の「読み込み」。この版は受け取った tz を解釈にも書き出しにも使わない)。タイムゾーンあり版と同じ init を渡せるように受け付ける
  tzEnabled?: boolean | undefined   // コンテキストの tz_enabled (仕様の「コンテキスト文字列」)。この版は値によらず false として扱う (受け付けて捨てる。tz と同じ理由)
  min?: string | undefined   // 定義域の下端の式 (仕様の「定義域」)
  max?: string | undefined   // 定義域の上端の式
}

// 半開区間 [since, until)。null はその側が無制限
// since と until がどちらも null でなく since ≥ until の場合は空区間を表す。端点の値は正規化せずそのまま持つ
type TimeRange = { since: EpochMs | null; until: EpochMs | null }

class TimeformError extends Error {
  kind: 'syntax'              // 仕様の「エラー分類」の分類
      | 'invalid_datetime'
      | 'out_of_range'
      | 'missing_sign'
      | 'range_without_anchor'
      | 'clock_mismatch'
      | 'invalid_context'
      | 'invalid_number'      // 引数の number が NaN・Infinity・範囲外 (この API だけの分類)
  input: string | number      // 失敗した文字列そのもの (invalid_number では渡した number)
  index: number               // input の中の位置 (UTF-16 の code unit で 0 始まり)
}

type Result<T> =
  | { ok: true;  value: T;         error: undefined }
  | { ok: false; value: undefined; error: TimeformError }
```

- `ParserContextInit` と `FormatDurationOptions` (1.2) の各キーは `undefined` も受け付ける (`exactOptionalPropertyTypes` が有効でも、`p.offset` などの値をそのまま渡せるように)。
- `ParserContextInit` の文字列の値 (`offset`、`tz`、`min`、`max`) は、空文字列ならそのキーを指定しないのと同じ (`offset: ""` ならコンテキストを作る時点のローカルのオフセット、`min: ""` はその側が無制限。`tz` は値によらず捨てる)。空文字列は `undefined` を渡したのと同じに扱うので、空文字列で渡した `min`・`max` は、`p.min`・`p.max` では `undefined` になる。`p.offset` は 1.1 のとおりで、`offset: ""` でもコンテキストを作る時点のローカルのオフセットになる。`p.tz` も 1.1 のとおりで、`tz` に何を渡しても、オフセットを省略していれば実行環境のタイムゾーン名になる。
- TimeformError の `input` は、失敗した文字列そのもの。`parseTimeRangeFromEnds` (1.1) では失敗した側の端点が入る。
- Duration どうし (`range_without_anchor`) の場合、`parseTimeRange` では `input` は区間の文字列で `index` は `..` の位置、`parseTimeRangeFromEnds` では `input` は右の端点の文字列で `index` は 0。
- `missing_sign` と `clock_mismatch` の場合も同じ分け方で、`parseTimeRange` では `input` は区間の文字列で `index` は該当する端点の先頭の位置、`parseTimeRangeFromEnds` では `input` は該当する端点の文字列で `index` は 0。該当する端点は、`missing_sign` では符号なしの項で始まる端点、`clock_mismatch` では起点が時刻だけの表記の端点。

エラーの `message` には、原因と対処法を書く。例:

- `parseDuration('500msec')`: 「msec は使えない。ミリ秒は 500ms と書く」。`millis` なども同様に短い形を案内する。
- `parseDuration('-1h')`: 「期間は符号で始められない。符号で始まる式は日時として解釈される。負の期間は 0h-1h のように書く」。
- `parseDuration('1M')`、`parseDuration('1d/D')`: 「暦の単位 (Y / M / D)・切り捨て・T は、期間の式には使えない。日時の式なら -1M や -1d/D のように先頭に符号を付ける (区間の端点なら、1M.. のように符号なしの 1 項をもう一方の端点からの長さとしても書ける)。期間なら 30d のように長さが一定の単位で書く」。
- `parseTimestamp('today')`: 「today は使えない。今日の 00:00 は now/D と書く」。
- `parseTimestamp('@-86400s')`: 「@ の項は負にできない。1970 年より前は @0s-86400s のように書く」。
- `parseTimestamp('now/d')`: 「日の切り捨ては /D と書く (暦の単位 Y / M / D は大文字)」。`/y` も同様に `/Y` を案内する。
- `parseTimestamp('now/W')`、`parseTimestamp('now/w')`: 「週の始まりは地域でも言語・規格でも日曜と月曜に割れているため /W はない。月曜始まりなら /mon、日曜始まりなら /sun と書く」。
- `parseTimestamp('now+09:00')`: 「now はオフセットを持たない時点なので、オフセットを付けても値は変わらない。結果をそのオフセットで表示したい場合は、出力のオフセットを指定する。暦の演算 (+1M、/D など) をそのオフセットで行いたい場合は、その演算の直後に書く (例: now+1M+09:00)」。

### 1.1 パース

```ts
// 作成時に now とオフセットを確定する (now の省略時は作成時の現在時刻、offset の省略時は作成時点のローカルのオフセット。1 の「オフセットの扱い:」)
newParserContext(init?: ParserContextInit): ParserContext
newParserContextSafe(init?: ParserContextInit): Result<ParserContext>
// 以下は ParserContext のメンバー (p は newParserContext の戻り値)
p.now: EpochMs
p.offset: Offset                    // 渡したオフセット (仕様の「日時の出力」の形にそろえたもの。"+0900" は "+09:00"、"z" は "Z")。省略した場合は、作成時点 (実際の現在時刻) のローカルのオフセット (1 の「オフセットの扱い:」。withNow で now を替えても変わらない)
p.tz: string | undefined            // 仕様の「書き出し」の tz。オフセットを省略していて実行環境のタイムゾーン名が分かる場合 (1 の「オフセットの扱い:」) は、その名前。それ以外は undefined (受け取った tz は持たない)。解釈には使わない
p.withNow(now?: EpochMs): ParserContext   // now だけ差し替えた新しいコンテキスト (省略時は現在時刻)。定義域は書かれた min / max の式を新しい now で解決し直し、解決できない場合は TimeformError (kind は invalid_context。newParserContext で定義域の式を解決できない場合と同じ)
p.withNowSafe(now?: EpochMs): Result<ParserContext>   // now が NaN・Infinity・範囲外の場合、withNow は TimeformError (kind は invalid_number) を throw し、Safe 版は失敗を返す (定義域の解決失敗も同様)
p.domain: TimeRange                 // 解決した定義域 (定義域がなければ since / until とも null)
p.min: string | undefined           // 書かれたままの定義域の式 (仕様の「書き出し」で使う)
p.max: string | undefined

p.parseTimestamp(s: string): EpochMs             / p.parseTimestampSafe(s: string): Result<EpochMs>
p.parseDuration(s: string): DurationMs           / p.parseDurationSafe(s: string): Result<DurationMs>
p.parseTimeRange(s: string): TimeRange           / p.parseTimeRangeSafe(s: string): Result<TimeRange>
p.parseTimeRangeFromEnds(since?: string, until?: string): TimeRange   / p.parseTimeRangeFromEndsSafe(since?: string, until?: string): Result<TimeRange>
```

- パース関数の名前は、対象の種類 (例: TimeRange) の後にエラーの通知方法 (Safe) を付ける (例: `parseTimeRangeSafe`)。`Safe` の付かない関数は、失敗した場合に TimeformError を throw する。`Safe` 付きの関数は Result を返し、TimeformError を throw しない (`p.parseDurationSafe(s).value ?? 既定値` のように使える)。
- パース関数は文字列だけを受け付ける。単位のない数字だけの文字列は、期間としてはエラー (仕様の「単位と項の基本規則」。8・10・12・14 桁は日時として解釈される)。単位のない数字を期間として受け付けたいアプリケーションは、単位を決めて補ってから渡す (例: `` parseDuration(/^\d+$/.test(v) ? `${v}ms` : v) ``)。
- `parseTimeRangeFromEnds` は、CLI の `--since` / `--until` のように、端点が別々の引数として渡される場合に使う。2 つの文字列を仕様の「区間の端点の解決」の規則で組にして解決する (`a..b` の文字列を組み立てなくてよい)。空文字列を渡すとエラー。端点を省略する場合は `undefined` を渡す。空文字列をエラーにするのは、CLI で `--since "$SINCE"` の変数が空に展開された事故を、端点の省略と取り違えないため (`ParserContextInit` の空文字列が「指定しない」になるのは、環境変数などで値を空にして打ち消す使い方のためで、利用者が書く端点とは事情が違う)。
- 定義域 (仕様の「定義域」) は、`parseTimeRange` と `parseTimeRangeFromEnds` の結果に適用する。

ショートハンド (コンテキストを作らずに呼ぶ):

```ts
parseTimestamp(s, init?)                     / parseTimestampSafe(s, init?)
parseDuration(s)                             / parseDurationSafe(s)          // 期間は now にもオフセットにも依存しない
parseTimeRange(s, init?)                     / parseTimeRangeSafe(s, init?)
parseTimeRangeFromEnds(since?, until?, init?) / parseTimeRangeFromEndsSafe(since?, until?, init?)
```

- 呼び出すたびに `newParserContext(init)` でコンテキストを作る (`init.now` を省略すれば、呼び出したときの現在時刻)。
- ショートハンドの Safe 版に渡した `init` の誤り (不正なオフセット、定義域の式の誤り、NaN の now など) も throw せず Result の失敗として返す (kind は `invalid_context`。now の数値の誤りは `invalid_number`)。

### 1.2 出力と正規化

```ts
type Unit = 'w' | 'd' | 'h' | 'm' | 's' | 'ms' | 'us' | 'ns'
type FormatDurationOptions = {   // 各オプションの意味は仕様の「期間の表示」
  maxUnits?: number | undefined      // 既定 2
  maxUnit?: Unit | undefined         // 既定 'd'
  minUnit?: Unit | undefined         // 既定 's'
  digits?: number | undefined        // 既定 0
  padUnits?: boolean | undefined     // 既定 false
  padFirstUnit?: '0' | ' ' | undefined  // 既定は埋めない
  padDigits?: boolean | undefined    // 既定 false (末尾の 0 を削る)
  roundingMode?: 'trunc' | 'expand' | 'halfExpand' | 'ceil' | 'floor' | 'halfEven' | undefined   // 既定 'trunc'
}

formatTimestamp(ts: EpochMs, offset?: Offset): string
formatDuration(d: DurationMs, opts?: FormatDurationOptions): string
formatTimeRange(r: TimeRange, offset?: Offset): string

normalizeTimestamp(s: string, init?: ParserContextInit): string     / normalizeTimestampSafe(s: string, init?: ParserContextInit): Result<string>
normalizeDuration(s: string): string                                 / normalizeDurationSafe(s: string): Result<string>
normalizeTimeRange(s: string, init?: ParserContextInit): string     / normalizeTimeRangeSafe(s: string, init?: ParserContextInit): Result<string>
```

- `offset` を省略すると、その関数を呼んだ時点のローカルのオフセットで出力する (仕様の「日時の出力」)。ローカルのオフセットは、1 の「オフセットの扱い:」と同じく `Date` から、ローカルの年・月・日・時・分・秒で求める。
- `normalizeTimeRange` は、`parseTimeRange(s, init)` で解決した区間を出力する。`init` に定義域があれば、定義域との共通部分 (仕様の「定義域」) になる。
- normalize 系の関数は、日時をコンテキストのオフセット (`init.offset`。省略した場合は、コンテキストを作る時点のローカルのオフセット) で出力する (仕様の「日時の出力」)。
- format 系の関数に不正なオプションを渡した場合は RangeError を throw する。TimeformError は利用者が書いた入力の誤りを表すもので、オプションの誤りは呼び出すプログラムの誤りなので区別する (`Intl.NumberFormat` などが不正なオプションに RangeError を throw するのと同じ)。不正なオプションは次のようなもの。
  - `maxUnit` と `minUnit` を両方指定して、`maxUnit` が `minUnit` より小さい単位
  - `maxUnits` が 1 未満
  - `digits` が 0 未満、または整数でない
  - 不正な `offset`
- format 系の関数に不正な値 (NaN・Infinity、1 の「値の範囲:」を超える EpochMs や DurationMs) を渡した場合も、オプションの誤りと同じく RangeError を throw する。

### 1.3 コンテキストの文字列

```ts
parseContextString(s: string, base?: ParserContextInit): ParserContextInit   / parseContextStringSafe(s: string, base?: ParserContextInit): Result<ParserContextInit>
formatContextString(p: ParserContext): string
readContextEnv(base?: ParserContextInit, env?: Record<string, string | undefined>): ParserContextInit
readContextEnvSafe(base?: ParserContextInit, env?: Record<string, string | undefined>): Result<ParserContextInit>
```

- `parseContextString` は仕様の「コンテキスト文字列」の文字列を読み、`base` の内容をキーごとに上書きした値を返す (アプリケーションの既定のコンテキストを `base` に渡す)。書かれていないキーは `base` の値を残し、値を空にしたキーは仕様の「キーと上書きの規則」で `base` を上書きする。`tz` は仕様の「読み込み」のとおり値を検査せず、返す `ParserContextInit` の `tz` に入れる (空なら `undefined`)。`tz_enabled` は仕様の「読み込み」のとおり値を検査し (`true`・`false`・空以外は `invalid_context`)、返す `ParserContextInit` の `tzEnabled` に入れる (`true` は `true`、`false` は `false`、空は `undefined`)。この版は `tz` と `tzEnabled` を解釈に使わない (1 の `ParserContextInit` のとおり受け付けて捨てる) が、同じ `ParserContextInit` をタイムゾーンあり版に渡した時に運べるように入れる。`offset`・`tz`・`tz_enabled` は仕様の「キーと上書きの規則」のとおり一体の設定として上書きする (どれか 1 つが書かれていれば、書かれていない `offset`・`tz`・`tzEnabled` は `base` の値を残さない)。
- `formatContextString` は仕様の「書き出し」の規則で書き出す。
- `readContextEnv` は環境変数 `TIMEFORM_CONTEXT` を読む。ライブラリが暗黙に環境変数を読むことはせず、読むかどうかはアプリケーションが決める。シェルで `export` したまま解除し忘れると、以降に実行するすべてのツールが固定の now で動いてしまうため。
- `readContextEnv` と `readContextEnvSafe` で `env` を省略し、実行環境に `process.env` がない場合 (ブラウザなど) は、`TIMEFORM_CONTEXT` が未設定として扱い、`base` をそのまま返す。

### 1.4 実行環境のローカルのオフセットの問い合わせ

```ts
hasLocalOffsetChange(year?: number): boolean
```

- 実行環境のローカルのオフセットが、その年 (UTC の 1 月 1 日から 12 月 31 日まで) のうちに変わるなら `true` を返す。`year` を省略すると、呼び出した時点の年。
- この仕様は、ローカルのオフセットが変わる地域で起きる不具合を考慮しない (仕様の「オフセットの扱い」) ので、影響を受ける実行環境かどうかをアプリケーションが知るための手がかりとして用意する。`true` の実行環境では、オフセットを書かない日時が、オフセットの変わった分 (夏時間なら 1 時間) だけ時計とずれることがある。アプリケーションは、その利用者にだけ、オフセットを明示するよう促したり、タイムゾーンあり版の利用を案内したりできる。
- 答えは実行する時期によらない (夏時間のある地域では、冬に呼んでも `true`)。夏時間に限らず、その年に地域の標準時が変更された場合も `true` になる。この仕様でずれが起きる条件は「ローカルのオフセットが変わること」なので、理由は区別しない。
- 判定は、その年の毎日 (UTC の 00:00) のローカルのオフセットを `Date` から読み、1 つでも違えば `true` とする。夏時間の期間が短い地域 (約 1 か月だけオフセットが変わる地域がある) も拾えるように、1 月と 7 月のような少ない点の比較では済ませない。アプリケーションの起動時などに 1 回呼べば足りる関数なので、速さより確かさを優先する。
- 分かるのは、この関数を呼んだ実行環境のことだけ。ブラウザで呼べば閲覧者の環境、サーバーで呼べばサーバーの環境の答えになる。
- `year` が整数でない場合と、日時の範囲 (1 の「値の範囲:」) を外れる年の場合は RangeError を throw する (呼び出すプログラムの誤りのため。1.2)。

## 2. `@kawaz/timeform/temporal`

値を Temporal の型で持つ版。整数で持つ実装 (仕様の「数値型と精度」) で、実装の精度は ns。`@kawaz/timeform/ms` (1) と同じ関数名で、日時・期間・区間を Temporal の型で返す。TimeformError、文法、コンテキストの文字列は、この文書の冒頭のとおり版をまたいで共有する。Temporal はグローバルの `Temporal` を使う。

値の範囲:

- 日時の範囲は `0001-01-01T00:00:00Z` (`@kawaz/timeform/ms` と同じ下限) から、Temporal の `Instant` の上限の `275760-09-13T00:00:00Z` まで。
- 期間の範囲は、`Temporal.Duration` で表せる範囲 (秒の絶対値が 2⁵³ 未満。ns の端数を含む)。
- どちらも範囲外はエラー (`out_of_range`。その実装が値を表せないため)。
- 日時の小数秒は 9 桁 (ns) まで。それより下は仕様の「日時の各欄の値の扱い」の規則で切り捨てる。

```ts
type Offset = string       // 1 と同じ

type ParserContextInit = {
  now?: Temporal.Instant | undefined
  offset?: Offset | undefined
  tz?: string | undefined    // 1 と同じ (値を検査せずに捨てる)
  tzEnabled?: boolean | undefined   // 1 と同じ (値によらず false として扱う)
  min?: string | undefined   // 定義域の下端の式 (仕様の「定義域」)
  max?: string | undefined   // 定義域の上端の式
}

// 半開区間 [since, until)。null はその側が無制限 (1 と同じ)
type TimeRange = { since: Temporal.Instant | null; until: Temporal.Instant | null }

// TimeformError と Result は 1 と同じ (版をまたいで共有する)
```

関数は 1 節と同じ名前と引数の並びで、日時 (`EpochMs`) を `Temporal.Instant` に、期間 (`DurationMs`) を `Temporal.Duration` に置き換えたもの (`newParserContext`、`p.withNow`、`p.parseTimestamp`、`p.parseDuration`、`p.parseTimeRange`、`p.parseTimeRangeFromEnds`、各 Safe 版、ショートハンド、format 系・normalize 系・コンテキストの文字列の関数)。1 節と違う点は次のとおり。

- 返す `Temporal.Duration` は、時間以下の単位 (`hours` から `nanoseconds`) に大きい方から分解した値にする (`1h30m` は `PT1H30M`、`1d2h` は `PT26H`)。`days` を使わないのは、Temporal では `ZonedDateTime` に `days` を足すと暦日として扱われ、この仕様の `d` (24 時間固定) と意味が変わるため。
- format 系の関数に渡す `Temporal.Duration` は、`years`・`months` が 0 でなければ RangeError を throw する。年と月は長さが一定でなく (仕様の「基本方針」)、この仕様の期間にできないため。`weeks` は 7 × 24 時間、`days` は 24 時間として扱う (この仕様の `w`・`d` と同じ)。`weeks` と `days` を時間に直した合計が期間の範囲を超える場合も、範囲外の値として RangeError を throw する。
- 実行環境のタイムゾーン名 (1 の「オフセットの扱い:」) は、Intl ではなく `Temporal.Now.timeZoneId()` で得る。初めて必要になったときに 1 回だけ読んで保持し、実行の途中で実行環境のタイムゾーンの設定が変わっても読み直さないことは 1 節と同じ。
- format 系の関数に範囲外の値 (日時の範囲を外れる `Temporal.Instant`) を渡した場合も、1.2 と同じく RangeError を throw する。
- `withNow(now?: Temporal.Instant)` に範囲外の `Temporal.Instant` を渡した場合は、1.1 の `invalid_number` ではなく `out_of_range` (`invalid_number` は number の誤りの分類なので使わない)。TimeformError の `input` には `Instant` の文字列表記 (`toString()`) を入れ、`index` は 0。
