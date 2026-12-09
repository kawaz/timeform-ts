# timeform

> [English](./README.md) | 日本語

CLI の `--since 2h` や入力欄の `-1D/D..` のような短い文字列を、日時・期間・区間の値に解釈する TypeScript / JavaScript のライブラリです。文法と意味は言語に依存しない仕様 [timeform](https://github.com/kawaz/timeform) で 1 通りに決まっており、このパッケージはその TypeScript 実装です。

```ts
import { formatDuration, formatTimestamp, parseDuration, parseTimeRange, parseTimestamp } from 'timeform'

// 期間は ms の number
parseDuration('1h30m') // => 5400000
parseDuration('500ms') // => 500

// 日時は epoch ms の number。相対表記は now から計算する
const ctx = { now: '2026-11-30T15:20:45+09:00', offset: '+09:00' }
parseTimestamp('-2h', ctx) // => 1796012445000
formatTimestamp(parseTimestamp('-1D/D', ctx), '+09:00') // => '2026-11-29T00:00:00+09:00'

// 区間は { since, until }。null はその側が無制限
parseTimeRange('/D..', ctx) // => { since: 1795964400000, until: null }

// 期間を表示用の文字列にする
formatDuration(5400000) // => '1h30m'
formatDuration(parseDuration('1d2h30m')) // => '1d2h'
```

`ctx` を省略すると、実際の現在時刻と実行環境のローカルオフセットで解釈します。上の `ctx` は、例の結果をいつ実行しても同じにするためのものです。

- 値は `number` と plain object だけです。独自のクラスを覚えずに、`Date.now()` や `new Date(ms)` とそのまま組み合わせられます。
- すべて関数の named export で、使う関数だけが bundle に入ります (tree-shaking)。
- 実行時の依存はありません。

## インストール

```sh
npm install timeform
```

```sh
bun add timeform
pnpm add timeform
```

ESM だけを提供します。Node.js 22 以上と Bun で動き、ブラウザでも使えます。

## 式の書き方

よく使う形の早見表です。文法の全体は [仕様](https://github.com/kawaz/timeform/blob/main/docs/SPEC-ja.md) を見てください。

### 期間 (`parseDuration`)

単位は `w` (7d)、`d` (24h)、`h`、`m`、`s`、`ms`、`us` (`µs`、`μs` も可)、`ns` です。

| 式 | 値 (ms) | 意味 |
|---|---|---|
| `1h30m` | `5400000` | 1 時間 30 分 |
| `90m` | `5400000` | 90 分 (`1h30m` と同じ値) |
| `1.5h` | `5400000` | 小数も書ける |
| `500ms` | `500` | 500 ミリ秒 |
| `0.5ms` | `0.5` | 1 ms 未満は小数部になる |
| `1d` | `86400000` | 24 時間 |
| `2w` | `1209600000` | 14 日 |
| `1h-15m` | `2700000` | 項の加減算 |

期間は符号で始められません (`-1h` は「now の 1 時間前」という日時の式です)。`5mins`、`1day`、`500` (単位なし) はエラーになり、`explainError` が正しい書き方を案内します ([エラー](#エラー))。

### 日時 (`parseTimestamp`)

now = `2026-11-30T15:20:45+09:00` (月曜)、オフセット `+09:00` で解釈した結果です。

| 式 | 結果 | 意味 |
|---|---|---|
| `now` | `2026-11-30T15:20:45+09:00` | now |
| `-2h` | `2026-11-30T13:20:45+09:00` | 2 時間前 (`now-2h` と同じ) |
| `+30m` | `2026-11-30T15:50:45+09:00` | 30 分後 |
| `/D` | `2026-11-30T00:00:00+09:00` | 今日の 00:00 (日で切り捨て) |
| `-1D/D` | `2026-11-29T00:00:00+09:00` | 昨日の 00:00 |
| `/M` | `2026-11-01T00:00:00+09:00` | 今月 1 日 |
| `/M+1M-1D` | `2026-11-30T00:00:00+09:00` | 今月の末日 |
| `+1M` | `2026-12-30T15:20:45+09:00` | 1 か月後 (暦の月) |
| `-1w/mon` | `2026-11-23T00:00:00+09:00` | 先週の月曜 |
| `T09:00` | `2026-11-30T09:00:00+09:00` | 今日の 09:00 |
| `-1DT13:00` | `2026-11-29T13:00:00+09:00` | 昨日の 13:00 |
| `13:00` | `2026-11-30T13:00:00+09:00` | 時刻だけの表記 |
| `26:00` | `2026-12-01T02:00:00+09:00` | 24 時以上は翌日に繰り上げる |
| `12/3` | `2026-12-03T00:00:00+09:00` | 年を省いた月日 (now の年) |
| `2026-01-01` | `2026-01-01T00:00:00+09:00` | 日付だけ |
| `2026-01-01 10:00` | `2026-01-01T10:00:00+09:00` | 空白 1 つは `T` と同じ |
| `2026-01-01T10:00Z` | `2026-01-01T19:00:00+09:00` | オフセット付きの RFC 3339 |
| `20260101` | `2026-01-01T00:00:00+09:00` | 区切りなしの日付 |
| `@1700000000s` | `2023-11-15T07:13:20+09:00` | epoch 秒 |

暦の単位 `Y` (年)、`M` (月)、`D` (暦日) は日付の加減算と切り捨てに、期間の単位 `d` などは一定の長さの加減算に使います。`/s`、`/m`、`/h`、`/D`、`/M`、`/Y`、`/mon`〜`/sun` で切り捨て、`T` の後ろに時刻を書くと時刻を設定します。

### 区間 (`parseTimeRange`)

区間は `since..until` の半開区間 `[since, until)` です。片側を省くとその側は無制限です。上の表と同じ now とオフセットで解釈した結果です。

| 式 | 結果 | 意味 |
|---|---|---|
| `1h..` | `2026-11-30T14:20:45+09:00..` | 1 時間前から (`--since 1h`) |
| `24h..now` | `2026-11-29T15:20:45+09:00..2026-11-30T15:20:45+09:00` | 直近 24 時間 |
| `-2h..-1h` | `2026-11-30T13:20:45+09:00..2026-11-30T14:20:45+09:00` | 2 時間前から 1 時間前まで |
| `/D..` | `2026-11-30T00:00:00+09:00..` | 今日の 00:00 から |
| `-1D/D../D` | `2026-11-29T00:00:00+09:00..2026-11-30T00:00:00+09:00` | 昨日 1 日分 |
| `/M..+1M/M` | `2026-11-01T00:00:00+09:00..2026-12-01T00:00:00+09:00` | 今月 |
| `/M..10d` | `2026-11-01T00:00:00+09:00..2026-11-11T00:00:00+09:00` | 今月 1 日から 10 日間 |
| `2026-01-01..1d` | `2026-01-01T00:00:00+09:00..2026-01-02T00:00:00+09:00` | 2026-01-01 から 1 日間 |
| `09:00..17:00` | `2026-11-30T09:00:00+09:00..2026-11-30T17:00:00+09:00` | 今日の 09:00 から 17:00 |
| `2026-01-01T23:30..27:00` | `2026-01-01T23:30:00+09:00..2026-01-02T03:00:00+09:00` | 同じ夜の 27 時 (翌 03:00) まで |
| `..2026-01-01` | `..2026-01-01T00:00:00+09:00` | 2026-01-01 より前 |
| `..` | `..` | 全区間 |

符号のない期間 (`1h`、`10d`) の端点は、もう一方の端点からの長さです (もう一方を省いた場合は now から)。符号で始まる端点 (`-2h`、`+1M/M`) は now から計算します。

## 値の型

| 概念 | 型 | 内容 |
|---|---|---|
| 日時 | `number` | epoch (`1970-01-01T00:00:00Z`) からの ms。1 ms 未満は小数部 |
| 期間 | `number` | 符号付きの ms。1 ms 未満は小数部 |
| 区間 | `{ since: number \| null; until: number \| null }` | 半開区間 `[since, until)`。`null` はその側が無制限 |

日時は `new Date(ms)` で `Date` にできます。区間の `null` は `JSON.stringify` でそのまま往復でき、無制限の側の扱いを型で強制します。

```ts
import { parseTimeRange, parseTimestamp } from 'timeform'

new Date(parseTimestamp('2026-01-01T10:00+09:00')).toISOString() // => '2026-01-01T01:00:00.000Z'

const ctx = { now: '2026-11-30T15:20:45+09:00', offset: '+09:00' }
const { since, until } = parseTimeRange('1h..', ctx)
since // => 1796016045000
until // => null
const inRange = (t: number) => (since === null || t >= since) && (until === null || t < until)
inRange(parseTimestamp('15:00', ctx)) // => true
```

両端が `null` でなく `since >= until` の区間は空区間です (`+1h..-1h` などはエラーにせず空区間になります)。

## コンテキスト

相対表記の基準になる now、オフセットを書かなかった箇所に使うオフセット、扱える日時の範囲 (定義域) をまとめたものをコンテキストと呼びます。解釈する関数はどれも最後の引数にコンテキストを取ります。

```ts
type Context = {
  now?: number | Date | string     // number は epoch ms、string は日時の式 ('-1d'、'now+1Y')。省略時は実際の現在時刻
  offset?: string                  // 'Z'、'+09:00'、'+0900'、'-05:30:00' など。省略時は実行環境のローカルオフセット
  min?: number | Date | string     // 定義域の下端。string は端点の式 ('30d'、'now/D')
  max?: number | Date | string     // 定義域の上端
}
```

各プロパティは `undefined` や空文字列を渡しても省略と同じ扱いです。環境変数などをそのまま `{ offset: process.env.APP_OFFSET }` のように渡せます。

### now を固定してまとめて解釈する

コンテキストを省略すると、呼び出すたびに現在時刻を読み直します。CLI の引数一式のように、同じ now で解釈したい入力は `resolveContext` で now を固定してから渡します。

```ts
import { parseTimestamp, resolveContext } from 'timeform'

const rc = resolveContext({ now: '2026-11-30T15:20:45+09:00', offset: '+0900' })
rc // => { now: 1796019645000, offset: '+09:00' }
parseTimestamp('-1h', rc) - parseTimestamp('-2h', rc) // => 3600000
```

`resolveContext` は now を ms に、オフセットを `Z` / `±HH:MM` の形に固定した値 (`ResolvedContext`) を返します。`ResolvedContext` は `Context` としてどの関数にも渡せます。

オフセットを省略したコンテキストを解決すると、その時点のローカルオフセットを 1 つ読み、以後はその固定のオフセットですべての日時を扱います。

### 定義域

アプリケーションが扱える日時の範囲を `min` / `max` で与えると、区間の解釈結果をその範囲との共通部分にします。過去のログしかない検索なら `max: 'now'`、保存期間が 30 日なら `min: '30d', max: 'now'` のように指定します。

```ts
import { formatTimeRange, parseTimeRange } from 'timeform'

const ctx = { now: '2026-11-30T15:20:45+09:00', offset: '+09:00', min: '30d', max: 'now' }
formatTimeRange(parseTimeRange('..', ctx), '+09:00') // => '2026-10-31T15:20:45+09:00..2026-11-30T15:20:45+09:00'
formatTimeRange(parseTimeRange('-1h..+1d', ctx), '+09:00') // => '2026-11-30T14:20:45+09:00..2026-11-30T15:20:45+09:00'
```

定義域は区間の解釈 (`parseTimeRange`、`parseTimeRangeFromEnds` と、その `resolve*` 版) にだけ使います。`min` / `max` は式のまま保持するので、`{ ...rc, now: 別の値 }` と now だけ差し替えると、定義域も新しい now で解決されます。

### CLI の `--since` / `--until`

端点を別々の引数で受け取る場合は `parseTimeRangeFromEnds` を使います。省いた端点は `undefined` で渡します。

```ts
import { parseTimeRangeFromEnds } from 'timeform'

const ctx = { now: '2026-11-30T15:20:45+09:00', offset: '+09:00' }
parseTimeRangeFromEnds('2h', undefined, ctx) // => { since: 1796012445000, until: null }
parseTimeRangeFromEnds('/D', '1h', ctx) // => { since: 1795964400000, until: 1795968000000 }
```

結果は、2 つの端点を `..` でつないで `parseTimeRange` に渡したのと同じです (`parseTimeRangeFromEnds('/D', '1h')` は `parseTimeRange('/D..1h')` と同じ)。空文字列は省略と見なさずエラーにします (`--since "$SINCE"` で未設定の変数が空に展開された事故を、「無制限」と取り違えないため)。

### 環境変数 `TIMEFORM_CONTEXT` で再現する

コンテキストはコンテキスト文字列にして書き出せます。相対表記を含む引数でも、書き出した文字列を添えて実行し直せば同じ結果を再現できます。

```ts
import { formatContextString } from 'timeform'

// Asia/Tokyo の環境で実行した場合
formatContextString({ now: '2026-11-30T15:20:45+09:00', max: 'now' })
// => 'now=2026-11-30T15:20:45+09:00,offset=+09:00,tz=Asia/Tokyo,tz_enabled=false,min=,max=now'
```

`tz` は実行環境の記録で、解釈には使いません。

アプリケーションは起動時に `readContextEnv` で環境変数 `TIMEFORM_CONTEXT` を読み、既定のコンテキストを上書きします。ライブラリが暗黙に環境変数を読むことはありません。

```ts
import { parseTimeRange, readContextEnv, resolveContext } from 'timeform'

// TIMEFORM_CONTEXT が無ければ { max: 'now' } のまま。あればキー単位で上書きする
const rc = resolveContext(readContextEnv({ max: 'now' }))
const range = parseTimeRange(process.argv[2] ?? '1h..', rc)
```

```sh
TIMEFORM_CONTEXT='now=2026-11-30T15:20:45+09:00,offset=+09:00,tz=,tz_enabled=false,min=,max=now' mycmd '-1D/D..'
```

一部のキーだけを書いてもよく (`TIMEFORM_CONTEXT=offset=Z`)、書かなかったキーはアプリケーションの既定のままです。文字列の書式は仕様の「コンテキスト文字列」の節にあります。コンテキスト文字列を直接読む `parseContextString(s, base)` もあります。

## エラー

入力文字列の誤りでは `TimeformError` を throw します。

```ts
import { parseDuration, TimeformError } from 'timeform'

try {
  parseDuration('500msec')
} catch (e) {
  if (e instanceof TimeformError) {
    e.kind // => 'syntax'
    e.reason // => 'misspelled_unit'
    e.input // => '500msec'
    e.index // => 3
    e.message // => 'syntax error at 3: 500msec'
  }
}
```

| プロパティ | 内容 |
|---|---|
| `kind` | 仕様のエラー分類 (下の表) |
| `reason` | `kind` を細分化した理由コード (`'misspelled_unit'`、`'week_truncation'` など。型 `ErrorReason` の union) |
| `input` | 失敗した入力文字列 |
| `index` | `input` 内の誤りの位置 (UTF-16 code unit、0 始まり) |

| `kind` | 意味 |
|---|---|
| `syntax` | 文法に合わない (256 文字を超える入力、`msec` のような綴りの誤りも含む) |
| `invalid_datetime` | 月の `13` や日の `0` のように、欄の値が範囲外 |
| `out_of_range` | 値が扱える範囲 ([精度と範囲](#精度と範囲)) を超える |
| `missing_sign` | 区間の端点に符号が要る (`1M/M..` は `-1M/M..` と書く) |
| `range_without_anchor` | 区間の両端が符号のない期間で、起点が決まらない (`1h..2h`) |
| `clock_mismatch` | 時刻だけの端点の日付を、オフセットの違うもう一方の端点から補えない |
| `invalid_context` | コンテキストの誤り (オフセットの形、`now` / `min` / `max` の式、コンテキスト文字列) |

### 案内文

既定の `message` は `kind` と位置だけの短い英語です。原因と直し方の英文は `explainError` で作ります。

```ts
import { explainError, safe, parseTimestamp } from 'timeform'

const r = safe(parseTimestamp)('5m')
if (!r.ok) {
  explainError(r.error) // => 'A duration is not a timestamp. To count from now, add a sign (e.g. -5m, +5m).'
}
```

`e.message` だけを表示するアプリケーションは、起動時に `setErrorExplainer(explainError)` を呼ぶと、以後に作られる `TimeformError` の `message` が案内文になります。`setErrorExplainer(undefined)` で既定に戻ります。これはプロセス (bundle) 全体に効く設定なので、ライブラリの中からは呼ばず、`explainError(e)` を個別に使ってください。英語以外の案内文が要る場合は、`reason` を見て文を作る関数を自分で書いて `setErrorExplainer` に渡します。

```ts
import { explainError, parseDuration, safe, setErrorExplainer } from 'timeform'

setErrorExplainer(explainError)
safe(parseDuration)('500msec').error?.message // => "'msec' is not a unit. Write milliseconds as 500ms."
setErrorExplainer(undefined)
```

案内文は `explainError` を import した時だけ bundle に入ります。

### `safe(fn)`

`safe(fn)` は、`fn` が `TimeformError` を throw した時に例外の代わりに `{ ok: false, error }` を返す関数を作ります。成功時は `{ ok: true, value }` です。`TimeformError` 以外の例外はそのまま throw します。

```ts
import { parseDuration, safe } from 'timeform'

const parseDurationSafe = safe(parseDuration)
parseDurationSafe('5m').value // => 300000
parseDurationSafe('5mins').ok // => false
const timeout = parseDurationSafe('5mins').value ?? 30_000
timeout // => 30000
```

### 呼び出し側の誤り

入力文字列ではなく呼び出し側のプログラムの誤りでは `RangeError` を throw します。`format*` と `stringifyDuration` に渡した `NaN`・`Infinity`・範囲外の値、不正なオプションやオフセット、`apply` / `resolveApply` の不正な起点がこれに当たります。コンテキストの誤りは `TimeformError` の `invalid_context` です。

## 入力に書かれたオフセットを保つ

`parseTimestamp` は値だけを返します。入力に書かれたオフセットも知りたい場合は `resolveTimestamp` を使います。`offset` は、その値を作った式が最後に使ったオフセットです (オフセットを書かなかった場合はコンテキストのオフセット)。

```ts
import { formatTimestamp, resolveTimestamp } from 'timeform'

const ctx = { now: '2026-11-30T15:20:45+09:00', offset: '+09:00' }
const a = resolveTimestamp('2026-01-31T23:30+01:00', ctx)
a // => { timestamp: 1769898600000, offset: '+01:00' }
formatTimestamp(a.timestamp, a.offset) // => '2026-01-31T23:30:00+01:00'
```

`apply` は、日時の値を起点にして演算で始まる式 (`+1M`、`/D`、`T09:00` など) を適用します。オフセットを引き継いで暦の演算を続けるには、`resolveApply` と、解決したオフセットを次のコンテキストに渡します。

```ts
import { apply, formatTimestamp, resolveApply, resolveTimestamp } from 'timeform'

const a = resolveTimestamp('2026-01-31T23:30+01:00')

// +01:00 の暦で 1 か月後 (01-31 の 1 か月後は 02-28)
const b = resolveApply(a.timestamp, '+1M', { offset: a.offset })
formatTimestamp(b.timestamp, b.offset) // => '2026-02-28T23:30:00+01:00'

// +09:00 の暦で 1 か月後 (+09:00 では 02-01 07:30 なので 03-01 07:30)
formatTimestamp(apply(a.timestamp, '+1M', { offset: '+09:00' }), '+09:00') // => '2026-03-01T07:30:00+09:00'
```

`apply` はコンテキストのうちオフセットだけを使います。演算で始まらない式 (`2026-01-01`、`5m`) は `syntax` エラーです。区間にも同じく `resolveTimeRange` と `resolveTimeRangeFromEnds` があり、各端点を `{ timestamp, offset }` で返します。

## 出力

### 日時と区間

```ts
import { formatTimeRange, formatTimestamp } from 'timeform'

formatTimestamp(1796019645000, '+09:00') // => '2026-11-30T15:20:45+09:00'
formatTimestamp(1796019645000.5, 'Z') // => '2026-11-30T06:20:45.0005Z'
formatTimeRange({ since: 1796019645000, until: null }, 'Z') // => '2026-11-30T06:20:45Z..'
```

RFC 3339 の形で、小数秒は値を落とさない最短の桁数で書きます。第 2 引数のオフセットを省略すると、呼び出した時点のローカルオフセットで書きます。

### 期間の表示 (`formatDuration`)

`formatDuration` は表示用の形です。既定では `d` から `s` までの単位のうち、0 でない最大の単位から 2 つを、0 の方向へ切り捨てて書きます。

```ts
import { formatDuration } from 'timeform'

formatDuration(93784000) // => '1d2h'
formatDuration(53000) // => '0m53s'
formatDuration(1234.5, { maxUnits: 1, digits: 3 }) // => '1.234s'
formatDuration(3599900, { roundingMode: 'expand' }) // => '1h0m'
formatDuration(-192000, { padFirstUnit: '0' }) // => '-03m12s'
```

| オプション | 既定 | 意味 |
|---|---|---|
| `maxUnits` | `2` | 書く単位の数 |
| `maxUnit` | `'d'` | 使う最大の単位 (`'w'`〜`'ns'`) |
| `minUnit` | `'s'` | 使う最小の単位 |
| `digits` | `0` | `minUnit` で打ち切った時の小数部の桁数 |
| `padUnits` | `false` | 2 つ目以降の単位を 0 で埋める (`1h05m`) |
| `padFirstUnit` | 埋めない | 最初の単位を `'0'` か `' '` で埋める (`05d3h`、` 3m12s`) |
| `padDigits` | `false` | 小数部を `digits` 桁に固定する (既定は末尾の 0 を削る) |
| `roundingMode` | `'trunc'` | `'trunc'`、`'expand'`、`'halfExpand'`、`'ceil'`、`'floor'`、`'halfEven'` |

`formatDuration` の出力は表示用で、`-03m12s` のように期間として解釈し直せない形もあります。

### 解釈し直せる形 (`stringifyDuration`、`normalize*`)

`stringifyDuration` は、`parseDuration` に渡すと同じ値に戻る形で期間を書きます。`normalize*` は文字列を解釈して、同じ値を表す一意の形の文字列にします。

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

`normalizeTimestamp` と `normalizeTimeRange` はコンテキストのオフセットで書きます。

## bundle サイズ

すべて副作用のない関数の named export で、bundler は使う関数とその依存だけを取り込みます。案内文 (`explainError`) は import しない限り入りません。`bun build --minify` での大きさの目安です。

| import する関数 | minify 後 | gzip 後 |
|---|---|---|
| `formatDuration` | 約 3.5 KB | 約 1.6 KB |
| `parseDuration` | 約 4.7 KB | 約 1.9 KB |
| `parseTimestamp` | 約 16 KB | 約 5.9 KB |
| `parseTimeRange` | 約 17 KB | 約 6.1 KB |
| `parseTimeRange` と `explainError` | 約 26 KB | 約 8.9 KB |
| すべての関数 | 約 35 KB | 約 12 KB |

## 精度と範囲

- 日時は `0001-01-01T00:00:00Z` から `275760-09-12T00:00:00Z` まで、期間は絶対値が `Number.MAX_SAFE_INTEGER` ms (約 28.5 万年) までです。範囲を超えると `out_of_range` です。
- 入力は 1 つの式あたり 256 文字 (Unicode の code point) までです。
- 値は `number` (倍精度浮動小数点数) の ms です。`1.15h`、`0.1ms0.2ms`、`9us` のような日常的な入力は 10 進で書いたとおりの値になりますが、次の場合は最下位の桁がずれることがあります。
  - 有効数字が 15 桁を超える数を書いた場合
  - 1 ns 未満の端数を持つ項を複数足した場合
  - 日時の 1 ms 未満の部分 (2026 年付近の epoch ms で区別できる最小の刻みは約 240 ns)
  - 絶対値が約 104 日を超え、かつ 1 ms 未満の端数を持つ期間

## タイムゾーンと夏時間

このパッケージは固定の UTC オフセット (`+09:00` など) だけを扱い、`Asia/Tokyo` や `America/New_York` のようなタイムゾーン名と夏時間の規則は扱いません。オフセットを省略すると、コンテキストを作った時点の実行環境のローカルオフセットを 1 つ使います。夏時間のある地域では、実行した時期と反対側の時期の日時が、切り替わった分 (多くは 1 時間) だけ時計とずれます。

`hasLocalOffsetChange(year?)` は、実行環境のローカルオフセットがその年 (省略時は今年) の途中で変わるかを返します。影響を受ける利用者にだけ警告を出す時に使えます。

```ts
import { hasLocalOffsetChange } from 'timeform'

if (hasLocalOffsetChange()) {
  console.warn('夏時間のある環境です。日時は 1 つの固定のオフセットで解釈します')
}
```

## API 一覧

| 関数 | 用途 |
|---|---|
| `parseDuration(s)` | 期間を ms にする |
| `parseTimestamp(s, ctx?)` | 日時を epoch ms にする |
| `parseTimeRange(s, ctx?)` | 区間を `{ since, until }` にする |
| `parseTimeRangeFromEnds(since, until, ctx?)` | 別々に渡された端点から区間を作る |
| `resolveTimestamp`、`resolveTimeRange`、`resolveTimeRangeFromEnds` | 値とあわせて解決時のオフセットを返す |
| `apply(base, expr, ctx?)`、`resolveApply` | 日時に演算 (`+1M`、`/D` など) を適用する |
| `resolveContext(ctx?)` | now とオフセットを固定する |
| `formatContextString(ctx?)`、`parseContextString(s, base?)`、`readContextEnv(base?, env?)` | コンテキスト文字列の書き出しと読み込み |
| `formatTimestamp(ts, offset?)`、`formatTimeRange(r, offset?)` | 日時・区間を文字列にする |
| `formatDuration(d, opts?)` | 期間を表示用の文字列にする |
| `stringifyDuration(d)` | 期間を解釈し直せる文字列にする |
| `normalizeDuration`、`normalizeTimestamp`、`normalizeTimeRange` | 文字列を一意の形にする |
| `TimeformError`、`safe(fn)`、`explainError(e)`、`setErrorExplainer(fn)` | エラーの扱い |
| `hasLocalOffsetChange(year?)` | ローカルオフセットが年の途中で変わるか |

型として `Context`、`ResolvedContext`、`TimeRange`、`ResolvedTimestamp`、`ResolvedTimeRange`、`FormatDurationOptions`、`Unit`、`RoundingMode`、`ErrorKind`、`ErrorReason`、`Result` を export しています。

## 仕様

文法と評価規則の全体は仕様のリポジトリにあります。

- [timeform 仕様 (日本語)](https://github.com/kawaz/timeform/blob/main/docs/SPEC-ja.md)
- [timeform specification (English)](https://github.com/kawaz/timeform/blob/main/docs/SPEC.md)

## ライセンス

MIT License, Yoshiaki Kawazu (@kawaz)
