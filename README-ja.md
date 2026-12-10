# timeform

> [English](./README.md) | 日本語

CLI の `--since 2h` や入力欄の `-1D/D..` のような短い文字列を、日時、期間、区間の値に変換する TypeScript / JavaScript ライブラリです。言語非依存の仕様 [timeform](https://github.com/kawaz/timeform) を実装しています。

```ts
import { formatDuration, formatTimestamp, parseDuration, parseTimeRange, parseTimestamp } from 'timeform'

// 期間 (ms)
parseDuration('1h30m') // => 5400000
parseDuration('500ms') // => 500

// 日時 (epoch ms) — 現在時刻 2026-11-30T15:20:45+09:00、ローカルオフセット +09:00 のとき
parseTimestamp('-2h') // => 1796012445000 (2 時間前: 2026-11-30T13:20:45+09:00)
formatTimestamp(parseTimestamp('-1D/D')) // => '2026-11-29T00:00:00+09:00' (昨日の 00:00)

// 区間 ({ since, until })。null はその側が無制限
parseTimeRange('/D..') // => { since: 1795964400000, until: null } (今日の 00:00: 2026-11-30T00:00:00+09:00 以降)

// 期間を表示用に整形 (既定では上位 2 単位で切り捨て)
formatDuration(5400000) // => '1h30m'
formatDuration(parseDuration('1d2h30m')) // => '1d2h'

// 基準時刻やオフセットを固定することもできる
parseTimestamp('-2h', { now: '2026-11-30T15:20:45+09:00', offset: '+09:00' }) // => 1796012445000 (2026-11-30T13:20:45+09:00)
```

既定では現在時刻とローカルオフセットを基準に解釈します。テストや CLI 引数の一括解釈で基準を固定したい場合は、[コンテキスト](#コンテキスト)を渡せます。

- **プレーンな値のみ**: 戻り値は `number` とプレーンオブジェクトだけで、`Date.now()` や `new Date(ms)` とそのまま連携できます。
- **tree-shaking 対応**: 名前付きエクスポートの関数のみで構成され、使う関数だけがバンドルに含まれます。
- **ランタイム依存ゼロ**: 外部パッケージへの依存はありません。

## インストール

```sh
npm install timeform
# または
bun add timeform
pnpm add timeform
```

ESM 専用パッケージです。Node.js 22 以上、Bun、ブラウザで動作します。

## 値の型

| 概念 | 型 | 内容 |
|---|---|---|
| 日時 | `number` | epoch (`1970-01-01T00:00:00Z`) からの ms（1 ms 未満は小数） |
| 期間 | `number` | 符号付き ms（1 ms 未満は小数） |
| 区間 | `{ since: number \| null; until: number \| null }` | 半開区間 `[since, until)`。`null` はその側が無制限 |

日時は `new Date(ms)` でそのまま `Date` に変換できます。日時が区間に入っているかは `isWithinTimeRange` で判定できます。

```ts
import { isWithinTimeRange, parseTimeRange, parseTimestamp } from 'timeform'

new Date(parseTimestamp('2026-01-01T10:00+09:00')).toISOString() // => '2026-01-01T01:00:00.000Z'

// 現在時刻 2026-11-30T15:20:45+09:00、ローカルオフセット +09:00 のとき
const range = parseTimeRange('1h..') // => { since: 1796016045000, until: null } (1 時間前: 2026-11-30T14:20:45+09:00 以降)
isWithinTimeRange(parseTimestamp('15:00'), range) // => true
```

`since >= until` の場合もエラーにならず、空区間として返ります。

## 式の書き方

よく使う記法の早見表です。文法全体は [timeform 仕様](https://github.com/kawaz/timeform/blob/main/docs/SPEC-ja.md) を参照してください。

### 期間 (`parseDuration`)

単位は `w`、`d`、`h`、`m`、`s`、`ms`、`us`（`µs` や `μs` も可）、`ns` です。

| 式 | 値 (ms) | 意味 |
|---|---|---|
| `1h30m` | `5400000` | 1 時間 30 分 |
| `90m` | `5400000` | 90 分 |
| `1.5h` | `5400000` | 小数表記 |
| `500ms` | `500` | 500 ミリ秒 |
| `0.5ms` | `0.5` | 0.5 ミリ秒 |
| `1d` | `86400000` | 24 時間 |
| `2w` | `1209600000` | 14 日 |
| `1h-15m` | `2700000` | 項の加減算 |

期間の式は符号で始められません。`-1h` のように符号で始まる式は日時として解釈します。

### 日時 (`parseTimestamp`)

`now = 2026-11-30T15:20:45+09:00`（月曜）、オフセット `+09:00` での例です。戻り値の epoch ms を `+09:00` で表記しています。

| 式 | 結果 | 意味 |
|---|---|---|
| `now` | `2026-11-30T15:20:45+09:00` | 現在時刻 |
| `-2h` | `2026-11-30T13:20:45+09:00` | 2 時間前 |
| `+30m` | `2026-11-30T15:50:45+09:00` | 30 分後 |
| `/D` | `2026-11-30T00:00:00+09:00` | 今日の 00:00 |
| `-1D/D` | `2026-11-29T00:00:00+09:00` | 昨日の 00:00 |
| `/M` | `2026-11-01T00:00:00+09:00` | 今月 1 日 |
| `/M+1M-1D` | `2026-11-30T00:00:00+09:00` | 今月の末日 |
| `+1M` | `2026-12-30T15:20:45+09:00` | 1 か月後 |
| `-1w/mon` | `2026-11-23T00:00:00+09:00` | 先週の月曜 |
| `T09:00` | `2026-11-30T09:00:00+09:00` | 今日の 09:00 |
| `-1DT13:00` | `2026-11-29T13:00:00+09:00` | 昨日の 13:00 |
| `13:00` | `2026-11-30T13:00:00+09:00` | 時刻のみの表記 |
| `26:00` | `2026-12-01T02:00:00+09:00` | 24 時以上は翌日へ繰り上げ |
| `12/3` | `2026-12-03T00:00:00+09:00` | 年を省いた月日 |
| `2026-01-01` | `2026-01-01T00:00:00+09:00` | 日付のみ |
| `2026-01-01 10:00` | `2026-01-01T10:00:00+09:00` | 空白区切りの日時 |
| `2026-01-01T10:00Z` | `2026-01-01T19:00:00+09:00` | オフセット付き RFC 3339 |
| `20260101` | `2026-01-01T00:00:00+09:00` | 区切りなしの日付 |
| `@1700000000s` | `2023-11-15T07:13:20+09:00` | epoch 秒 |

大文字の `Y`、`M`、`D` は暦上の加減算や切り捨てに、小文字の `w`、`d`、`h` などは固定長の加減算に使います。切り捨ては `/s`、`/m`、`/h`、`/D`、`/M`、`/Y`、`/mon`〜`/sun`、時刻の上書きは `T09:00` のように書きます。

### 区間 (`parseTimeRange` / `parseTimeRangeFromEnds`)

区間は `since..until` で表す半開区間 `[since, until)` です。片側を省くとその側は `null` になります。

端点の基準点は符号の有無で決まります。

- **符号あり**: 常に `now` から計算します（例: `-2h`、`+1M/M`）。
- **符号なしの期間**: 相手側の端点からの長さとして計算します。相手側が省略されていれば `now` から計算します（例: `1h`、`10d`）。

日時の表と同じ `now` とオフセットでの例です。

| 式 | 結果 | 意味 |
|---|---|---|
| `1h..` | `2026-11-30T14:20:45+09:00..` | 1 時間前から |
| `24h..now` | `2026-11-29T15:20:45+09:00..2026-11-30T15:20:45+09:00` | 直近 24 時間 |
| `-2h..-1h` | `2026-11-30T13:20:45+09:00..2026-11-30T14:20:45+09:00` | 2 時間前から 1 時間前まで |
| `/D..` | `2026-11-30T00:00:00+09:00..` | 今日の 00:00 から |
| `-1D/D../D` | `2026-11-29T00:00:00+09:00..2026-11-30T00:00:00+09:00` | 昨日 1 日分 |
| `/M..+1M/M` | `2026-11-01T00:00:00+09:00..2026-12-01T00:00:00+09:00` | 今月 |
| `/M..10d` | `2026-11-01T00:00:00+09:00..2026-11-11T00:00:00+09:00` | 今月 1 日から 10 日間 |
| `2026-01-01..1d` | `2026-01-01T00:00:00+09:00..2026-01-02T00:00:00+09:00` | 2026-01-01 から 1 日間 |
| `09:00..17:00` | `2026-11-30T09:00:00+09:00..2026-11-30T17:00:00+09:00` | 今日の 09:00 から 17:00 |
| `2026-01-01T23:30..27:00` | `2026-01-01T23:30:00+09:00..2026-01-02T03:00:00+09:00` | 同じ夜の 27 時まで |
| `..2026-01-01` | `..2026-01-01T00:00:00+09:00` | 2026-01-01 より前 |
| `..` | `..` | 全区間 |

#### CLI の `--since` / `--until` を受け取る

端点を別々の引数で受け取る場合は `parseTimeRangeFromEnds` を使います。未指定の端点は `undefined` を渡します。

```ts
import { parseTimeRangeFromEnds } from 'timeform'

// 現在時刻 2026-11-30T15:20:45+09:00、ローカルオフセット +09:00 のとき
parseTimeRangeFromEnds('2h', undefined)
// => { since: 1796012445000, until: null } (2 時間前: 2026-11-30T13:20:45+09:00 以降)

parseTimeRangeFromEnds('/D', '1h')
// => { since: 1795964400000, until: 1795968000000 } (今日の 00:00〜01:00)
```

結果は 2 つの端点を `..` でつないで `parseTimeRange` に渡した場合と同じです。空文字列は省略にならずエラーになります。

## コンテキスト

基準時刻 `now`、オフセット `offset`、許容範囲 `min` / `max` をまとめた `Context` を、日時や区間を解釈する関数の最後の引数に渡せます。

```ts
type Context = {
  now?: string | number | Date // 基準時刻。string は日時の式 ('-1d' など)、number は epoch ms。省略時は現在時刻
  offset?: string              // 固定オフセット ('Z'、'+09:00'、'+0900'、'-05:30:00' など)。省略時は tz から決まり、tz も無ければローカルオフセット
  tz?: string | null           // 時計の指定。固定オフセットかタイムゾーン名 ('Europe/Berlin')。null は実行環境の時計
  min?: string | number | Date // 定義域の下端。string は端点の式 ('30d'、'now/D')
  max?: string | number | Date // 定義域の上端
}
```

各プロパティは `undefined` を渡すと省略と同じ扱いになり、空文字列はエラーになります。

`tz` にタイムゾーン名を渡すと、そのタイムゾーンのオフセットを使います。計算は常に 1 つの固定オフセットで行い、夏時間の規則は使いません。`offset` と併用した場合は整合性を検証します。

### `now` とオフセットを固定する (`resolveContext`)

コンテキストを省略すると呼び出しのたびに現在時刻を読み直します。CLI 引数の一括解釈などで同じ基準時刻を共有したい場合は、`resolveContext` で固定した `ResolvedContext` を渡します。

```ts
import { parseTimestamp, resolveContext } from 'timeform'

// 現在時刻とローカルオフセットを固定して共有する
const rc = resolveContext()
parseTimestamp('-1h', rc) - parseTimestamp('-2h', rc) // => 3600000 (1 時間)

// 任意の基準時刻やオフセットを指定することもできる
resolveContext({ now: '2026-11-30T15:20:45+09:00', offset: '+0900' })
// => { now: 1796019645000, offset: '+09:00' }
```

返される `ResolvedContext` はそのまま `Context` として各関数に渡せます。

### 定義域 (`min` / `max`)

扱える日時範囲を `min` / `max` で指定すると、区間の解釈結果が範囲内に収まるよう切り詰められます。過去ログ検索なら `max: 'now'`、30 日保存なら `min: '30d', max: 'now'` のように指定します。

```ts
import { formatTimeRange, parseTimeRange } from 'timeform'

const ctx = { now: '2026-11-30T15:20:45+09:00', offset: '+09:00', min: '30d', max: 'now' }
formatTimeRange(parseTimeRange('..', ctx), '+09:00') // => '2026-10-31T15:20:45+09:00..2026-11-30T15:20:45+09:00'
formatTimeRange(parseTimeRange('-1h..+1d', ctx), '+09:00') // => '2026-11-30T14:20:45+09:00..2026-11-30T15:20:45+09:00'
```

定義域が適用されるのは区間を解釈する関数だけです。`{ ...rc, now: 別の値 }` のように `now` を差し替えて渡すと、`min` / `max` も新しい `now` で再評価されます。

### 環境変数 `TIMEFORM_CONTEXT` で再現する

コンテキストは 1 行の文字列として書き出せます。相対表記を含むコマンドでも、その文字列を環境変数 `TIMEFORM_CONTEXT` に渡して再実行すれば同じ結果を再現できます。

```ts
import { formatContextString } from 'timeform'

// Asia/Tokyo の環境で実行した場合
formatContextString({ now: '2026-11-30T15:20:45+09:00', max: 'now' })
// => 'now=2026-11-30T15:20:45+09:00,offset=+09:00,tz=+09:00,min=,max=now'
```

ライブラリが暗黙に環境変数を読むことはありません。起動時に `readContextEnv` で `TIMEFORM_CONTEXT` を読み込み、既定のコンテキストをキー単位で上書きします。

```ts
import { parseTimeRange, readContextEnv, resolveContext } from 'timeform'

// TIMEFORM_CONTEXT が未設定なら { max: 'now' } のまま。設定されていればキー単位で上書き
const rc = resolveContext(readContextEnv({ max: 'now' }))
const range = parseTimeRange(process.argv[2] ?? '1h..', rc)
```

```sh
TIMEFORM_CONTEXT='now=2026-11-30T15:20:45+09:00,offset=+09:00,tz=+09:00,min=,max=now' mycmd '-1D/D..'
```

一部のキーだけを指定した場合は、指定しなかったキーに既定値が残ります。ただし `offset` と `tz` は 1 組で扱い、片方だけを指定するともう片方の既定値は残りません。文字列を直接読み込む `parseContextString(s, base)` もあります。

## 出力と正規化

### 日時と区間の出力 (`formatTimestamp` / `formatTimeRange`)

RFC 3339 形式で出力します。第 2 引数のオフセットを省略すると、epoch ms では呼び出し時点のローカルオフセットを、`resolve*` の戻り値では保持しているオフセットを使います。

```ts
import { formatTimeRange, formatTimestamp } from 'timeform'

formatTimestamp(1796019645000, '+09:00') // => '2026-11-30T15:20:45+09:00'
formatTimestamp(1796019645000.5, 'Z') // => '2026-11-30T06:20:45.0005Z'
formatTimeRange({ since: 1796019645000, until: null }, 'Z') // => '2026-11-30T06:20:45Z..'
```

### 期間の表示 (`formatDuration`)

`formatDuration` は人間向けの表示用文字列を作ります。既定では `d`〜`s` の範囲で 0 でない最大単位から 2 単位分を、0 方向へ切り捨てて出力します。

```ts
import { formatDuration } from 'timeform'

formatDuration(93784000) // => '1d2h' (1d2h3m4s を上位 2 単位で切り捨て)
formatDuration(53000) // => '0m53s'
formatDuration(1234.5, { maxUnits: 1, digits: 3 }) // => '1.234s'
formatDuration(3599900, { roundingMode: 'expand' }) // => '1h0m' (59m59.9s を切り上げ)
formatDuration(-192000, { padFirstUnit: '0' }) // => '-03m12s'
```

| オプション | 既定 | 意味 |
|---|---|---|
| `maxUnits` | `2` | 出力する単位の数 |
| `maxUnit` | `'d'` | 使う最大の単位（`'w'`〜`'ns'`） |
| `minUnit` | `'s'` | 使う最小の単位 |
| `digits` | `0` | `minUnit` で打ち切ったときの小数桁数 |
| `padUnits` | `false` | 2 つ目以降の単位を 0 埋めする（例: `1h05m`） |
| `padFirstUnit` | 埋めない | 先頭単位を `'0'` または `' '` で埋める（例: `05d3h`、` 3m12s`） |
| `padDigits` | `false` | 小数部を `digits` 桁に固定する |
| `roundingMode` | `'trunc'` | `'trunc'` / `'expand'` / `'halfExpand'` / `'ceil'` / `'floor'` / `'halfEven'` |

表示専用のため、`parseDuration` で再解釈できない形式になることがあります。

### 再解釈できる形 (`stringifyDuration` / `normalize*`)

`stringifyDuration` は `parseDuration` に渡すと元の値に戻る形式で期間を出力します。`normalize*` は入力式を解釈し、同じ値を表す一意な正規形に変換します。

```ts
import { normalizeDuration, normalizeTimeRange, normalizeTimestamp, stringifyDuration } from 'timeform'

stringifyDuration(5400000) // => '1h30m'
stringifyDuration(-5400000) // => '0s-1h30m'
stringifyDuration(0.5) // => '500us'
normalizeDuration('90m') // => '1h30m'

const ctx = { now: '2026-11-30T15:20:45+09:00', offset: '+09:00' }
normalizeTimestamp('-1D/D', ctx) // => '2026-11-29T00:00:00+09:00'
normalizeTimeRange('/M..10d', ctx) // => '2026-11-01T00:00:00+09:00..2026-11-11T00:00:00+09:00'
```

`normalizeTimestamp` と `normalizeTimeRange` はコンテキストのオフセットで出力します。

## オフセットの保持と日時演算

入力に含まれるオフセットも取得したい場合は `resolveTimestamp` を使います。式にオフセットがなければコンテキストのオフセットが返ります。返された値は `formatTimestamp` にそのまま渡せます。

```ts
import { formatTimestamp, resolveTimestamp } from 'timeform'

const a = resolveTimestamp('2026-01-31T23:30+01:00')
// a => { timestamp: 1769898600000, offset: '+01:00' }
formatTimestamp(a) // => '2026-01-31T23:30:00+01:00'
```

`apply` は既存の日時を起点に、`+1M`、`/D`、`T09:00` といった演算で始まる式を適用します。`resolveTimestamp` の戻り値を渡すと、そのオフセットの暦で計算して同じ形式の値を返します。epoch ms を渡すと、コンテキストのオフセットの暦で計算して epoch ms を返します。

```ts
import { apply, formatTimestamp, resolveTimestamp } from 'timeform'

const a = resolveTimestamp('2026-01-31T23:30+01:00')

// +01:00 の暦で 1 か月後 (01-31 の 1 か月後は 02-28)
const b = apply(a, '+1M')
formatTimestamp(b) // => '2026-02-28T23:30:00+01:00'

// +09:00 の暦で 1 か月後 (+09:00 では 02-01 07:30 なので 03-01 07:30)
formatTimestamp(apply(a.timestamp, '+1M', { offset: '+09:00' }), '+09:00') // => '2026-03-01T07:30:00+09:00'
```

区間にも各端点を `{ timestamp, offset }` で返す `resolveTimeRange` と `resolveTimeRangeFromEnds` があり、そのまま `formatTimeRange` に渡せます。

## エラー処理

入力文字列やコンテキストの誤りでは `TimeformError` をスローします。

```ts
import { parseDuration, TimeformError } from 'timeform'

try {
  parseDuration('500msec')
} catch (e) {
  if (e instanceof TimeformError) {
    e.kind    // => 'syntax'
    e.reason  // => 'misspelled_unit'
    e.input   // => '500msec'
    e.index   // => 3
    e.message // => 'syntax error at 3: 500msec'
  }
}
```

| プロパティ | 内容 |
|---|---|
| `kind` | エラーの分類（下表） |
| `reason` | 細分化した理由コード（型 `ErrorReason`） |
| `input` | 失敗した入力文字列 |
| `index` | `input` 内の誤りの位置（0 始まり） |

| `kind` | 意味 |
|---|---|
| `syntax` | 文法違反、入力長超過 |
| `invalid_datetime` | 日時欄やオフセットの範囲外 |
| `out_of_range` | 扱える値の範囲を超過 |
| `missing_sign` | 区間の端点に必要な符号がない |
| `range_without_anchor` | 区間の両端とも符号なし期間で起点が決まらない |
| `clock_mismatch` | オフセットが異なる相手端点から時刻のみ端点の日付を補完できない |
| `invalid_context` | コンテキストの指定が不正 |

`format*` などに `NaN` や不正なオプションを渡した場合は `RangeError` をスローします。

### 例外を投げずに扱う (`safe`)

`safe(fn)` は、`TimeformError` をスローする代わりに `{ ok: true, value }` または `{ ok: false, error }` を返すラッパーを作ります。

```ts
import { parseDuration, safe } from 'timeform'

const parseDurationSafe = safe(parseDuration)
parseDurationSafe('5m').value // => 300000
parseDurationSafe('5mins').ok // => false
const timeout = parseDurationSafe('5mins').value ?? 30_000 // => 30000
```

### 案内文 (`explainError` / `setErrorExplainer`)

既定の `e.message` は `kind` と位置だけの短いメッセージです。原因と修正案の案内文（英語）が必要な場合は `explainError` を使います。案内文のデータは `explainError` をインポートしたときだけバンドルに含まれます。

```ts
import { explainError, parseTimestamp, safe } from 'timeform'

const r = safe(parseTimestamp)('5m')
if (!r.ok) {
  explainError(r.error) // => 'A duration is not a timestamp. To count from now, add a sign (e.g. -5m, +5m).'
}
```

起動時に `setErrorExplainer(explainError)` を呼ぶと、以降に作られる `TimeformError` の `message` が自動で案内文になります。独自の文言を使いたい場合は、`e.reason` から文字列を返す関数を渡してください。

```ts
import { explainError, parseDuration, safe, setErrorExplainer } from 'timeform'

setErrorExplainer(explainError)
safe(parseDuration)('500msec').error?.message // => "'msec' is not a unit. Write milliseconds as 500ms."
setErrorExplainer(undefined)
```

ライブラリ内部では `setErrorExplainer` を使わず、`explainError(e)` を個別に呼んでください。

## タイムゾーンと夏時間

このパッケージは固定の UTC オフセットで計算し、夏時間の規則は使いません。オフセットの省略時や `tz` にタイムゾーン名を渡した場合も、コンテキスト作成時点のオフセット 1 つに固定されます。夏時間のある地域では、実行時期と反対側の日時が切り替え分ずれます。

`hasLocalOffsetChange(year?)` は、指定した年の途中でローカルオフセットが変化するかを返します。省略時は今年を調べます。

```ts
import { hasLocalOffsetChange } from 'timeform'

if (hasLocalOffsetChange()) {
  console.warn('夏時間のある環境です。日時は 1 つの固定オフセットで解釈します')
}
```

### 環境変数 `TZ`

ローカルオフセットは環境変数 `TZ` に従います。`TZ` には `Europe/Berlin` のようなタイムゾーン名を指定します。

## 精度と範囲

- **値の範囲**: 日時は `0001-01-01T00:00:00Z`〜`275760-09-12T00:00:00Z`、期間は絶対値 `Number.MAX_SAFE_INTEGER` ms（約 28.5 万年）までです。
- **入力長の上限**: 1 式あたり 256 文字までです。
- **精度**: 値は `number` の ms です。日常的な入力では丸め誤差が出ないよう計算しますが、有効数字 15 桁を超える数値や 1 ms 未満の極小な端数では浮動小数点の丸め誤差が生じることがあります。

## バンドルサイズ

`bun build --minify` で単体バンドルしたときの目安です。

| インポートする関数 | minify 後 | gzip 後 |
|---|---:|---:|
| `formatDuration` | 約 3.5 KB | 約 1.6 KB |
| `parseDuration` | 約 4.7 KB | 約 1.9 KB |
| `parseTimestamp` | 約 18 KB | 約 6.4 KB |
| `parseTimeRange` | 約 18 KB | 約 6.6 KB |
| `parseTimeRange` + `explainError` | 約 28 KB | 約 9.7 KB |
| すべての関数 | 約 39 KB | 約 13 KB |

## API 一覧

| 関数 | 用途 |
|---|---|
| `parseDuration(s)` | 期間を ms に変換する |
| `parseTimestamp(s, ctx?)` | 日時を epoch ms に変換する |
| `parseTimeRange(s, ctx?)` | 区間を `{ since, until }` に変換する |
| `parseTimeRangeFromEnds(since, until, ctx?)` | 別々の端点から区間を作る |
| `resolveTimestamp` / `resolveTimeRange` / `resolveTimeRangeFromEnds` | 値と解決時のオフセットを返す |
| `apply(base, expr, ctx?)` | 日時に演算（`+1M`、`/D` など）を適用する |
| `resolveContext(ctx?)` | `now` とオフセットを固定する |
| `formatContextString(ctx?)` / `parseContextString(s, base?)` / `readContextEnv(base?, env?)` | コンテキスト文字列の書き出しと読み込み |
| `formatTimestamp(ts, offset?)` / `formatTimeRange(r, offset?)` | 日時や区間を RFC 3339 文字列にする |
| `isWithinTimeRange(t, range)` | 日時が区間に入っているか判定する |
| `formatDuration(d, opts?)` | 期間を表示用の文字列にする |
| `stringifyDuration(d)` | 期間を再解釈可能な文字列にする |
| `normalizeDuration` / `normalizeTimestamp` / `normalizeTimeRange` | 式を一意な正規形の文字列にする |
| `TimeformError` / `safe(fn)` / `explainError(e)` / `setErrorExplainer(fn)` | エラー処理と案内文 |
| `hasLocalOffsetChange(year?)` | ローカルオフセットが年の途中で変わるか判定する |

エクスポートされる型: `Context`, `ResolvedContext`, `TimeRange`, `ResolvedTimestamp`, `ResolvedTimeRange`, `FormatDurationOptions`, `Unit`, `RoundingMode`, `ErrorKind`, `ErrorReason`, `Result`

## 仕様

文法と評価規則の全体は仕様リポジトリにあります。

- [timeform 仕様 (日本語)](https://github.com/kawaz/timeform/blob/main/docs/SPEC-ja.md)
- [timeform specification (English)](https://github.com/kawaz/timeform/blob/main/docs/SPEC.md)

## ライセンス

MIT License, Yoshiaki Kawazu (@kawaz)
