# timeform

> [English](./README.md) | 日本語

CLI の `--since 2h` や入力欄の `-1D/D..` のような短い文字列を、日時・期間・区間の値に変換する TypeScript / JavaScript ライブラリです。言語非依存の仕様 [timeform](https://github.com/kawaz/timeform) の TypeScript 実装で、文法と解釈結果が一意に決まります。

```ts
import { formatDuration, formatTimestamp, parseDuration, parseTimeRange, parseTimestamp } from 'timeform'

// 期間 (ms の number)
parseDuration('1h30m') // => 5400000
parseDuration('500ms') // => 500

// 日時 (epoch ms の number)。相対表記は now を基準に計算する
const ctx = { now: '2026-11-30T15:20:45+09:00', offset: '+09:00' }
parseTimestamp('-2h', ctx) // => 1796012445000
formatTimestamp(parseTimestamp('-1D/D', ctx), '+09:00') // => '2026-11-29T00:00:00+09:00'

// 区間 ({ since, until })。null はその側が無制限
parseTimeRange('/D..', ctx) // => { since: 1795964400000, until: null }

// 期間を表示用に整形する (既定では上位 2 単位で切り捨て)
formatDuration(5400000) // => '1h30m'
formatDuration(parseDuration('1d2h30m')) // => '1d2h'
```

`ctx` を省略すると現在時刻とローカルオフセットを使います（上の例では実行時刻に依存させないため明示しています）。

- **プレーンな値のみ**: 戻り値は `number` とプレーンオブジェクトだけです。独自クラスを持たず、`Date.now()` や `new Date(ms)` とそのまま連携できます。
- **tree-shaking 対応**: すべて副作用のない関数の名前付きエクスポートで、使う関数だけがバンドルに含まれます。
- **ランタイム依存ゼロ**: 外部パッケージへの依存はありません。

## インストール

```sh
npm install timeform
# または
bun add timeform
pnpm add timeform
```

ESM 専用パッケージです。Node.js 22 以上・Bun・ブラウザで動作します。

## 値の型

| 概念 | 型 | 内容 |
|---|---|---|
| 日時 | `number` | epoch (`1970-01-01T00:00:00Z`) からの ms（1 ms 未満は小数部） |
| 期間 | `number` | 符号付きの ms（1 ms 未満は小数部） |
| 区間 | `{ since: number \| null; until: number \| null }` | 半開区間 $[\mathrm{since}, \mathrm{until})$。`null` はその側が無制限 |

日時は `new Date(ms)` でそのまま `Date` に変換できます。区間の無制限側を `null` で表すことで、`JSON.stringify` での往復がそのまま行え、TypeScript の型チェックで判定漏れも防げます。

```ts
import { parseTimeRange, parseTimestamp } from 'timeform'

new Date(parseTimestamp('2026-01-01T10:00+09:00')).toISOString() // => '2026-01-01T01:00:00.000Z'

const ctx = { now: '2026-11-30T15:20:45+09:00', offset: '+09:00' }
const { since, until } = parseTimeRange('1h..', ctx)
// since => 1796016045000, until => null

const inRange = (t: number) => (since === null || t >= since) && (until === null || t < until)
inRange(parseTimestamp('15:00', ctx)) // => true
```

両端が非 `null` で `since >= until` の場合はエラーにならず空区間になります（例: `+1h..-1h`）。

## 式の書き方

よく使う記法の早見表です。文法全体は [timeform 仕様](https://github.com/kawaz/timeform/blob/main/docs/SPEC-ja.md) を参照してください。

### 期間 (`parseDuration`)

単位は `w` (7d)、`d` (24h)、`h`、`m`、`s`、`ms`、`us`（`µs`・`μs` も可）、`ns` です。

| 式 | 値 (ms) | 意味 |
|---|---|---|
| `1h30m` | `5400000` | 1 時間 30 分 |
| `90m` | `5400000` | 90 分（`1h30m` と同じ値） |
| `1.5h` | `5400000` | 小数表記 |
| `500ms` | `500` | 500 ミリ秒 |
| `0.5ms` | `0.5` | 1 ms 未満は小数部になる |
| `1d` | `86400000` | 24 時間 |
| `2w` | `1209600000` | 14 日 |
| `1h-15m` | `2700000` | 項の加減算 |

期間の式は符号で始められません（`-1h` は「`now` の 1 時間前」を表す日時の式です）。`5mins`・`1day`・`500`（単位なし）などはエラーになり、`explainError` で修正案を取得できます（[エラー処理](#エラー処理)）。

### 日時 (`parseTimestamp`)

`now = 2026-11-30T15:20:45+09:00`（月曜）、オフセット `+09:00` で解釈した結果です（返り値は epoch ms ですが、読みやすさのため `+09:00` で整形表示しています）。

| 式 | 結果 | 意味 |
|---|---|---|
| `now` | `2026-11-30T15:20:45+09:00` | 現在時刻 (`now`) |
| `-2h` | `2026-11-30T13:20:45+09:00` | 2 時間前（`now-2h` と同じ） |
| `+30m` | `2026-11-30T15:50:45+09:00` | 30 分後 |
| `/D` | `2026-11-30T00:00:00+09:00` | 今日の 00:00（日で切り捨て） |
| `-1D/D` | `2026-11-29T00:00:00+09:00` | 昨日の 00:00 |
| `/M` | `2026-11-01T00:00:00+09:00` | 今月 1 日 |
| `/M+1M-1D` | `2026-11-30T00:00:00+09:00` | 今月の末日 |
| `+1M` | `2026-12-30T15:20:45+09:00` | 1 か月後（暦の月） |
| `-1w/mon` | `2026-11-23T00:00:00+09:00` | 先週の月曜 |
| `T09:00` | `2026-11-30T09:00:00+09:00` | 今日の 09:00 |
| `-1DT13:00` | `2026-11-29T13:00:00+09:00` | 昨日の 13:00 |
| `13:00` | `2026-11-30T13:00:00+09:00` | 時刻のみの表記 |
| `26:00` | `2026-12-01T02:00:00+09:00` | 24 時以上は翌日へ繰り上げ |
| `12/3` | `2026-12-03T00:00:00+09:00` | 年を省いた月日（`now` の年） |
| `2026-01-01` | `2026-01-01T00:00:00+09:00` | 日付のみ |
| `2026-01-01 10:00` | `2026-01-01T10:00:00+09:00` | 空白 1 つは `T` と同じ |
| `2026-01-01T10:00Z` | `2026-01-01T19:00:00+09:00` | オフセット付き RFC 3339 |
| `20260101` | `2026-01-01T00:00:00+09:00` | 区切りなしの日付 |
| `@1700000000s` | `2023-11-15T07:13:20+09:00` | epoch 秒 |

大文字の暦単位 `Y`（年）・`M`（月）・`D`（暦日）は暦上の加減算や切り捨てに、小文字の期間単位（`w`・`d`・`h` など）は固定長の加減算に使います。切り捨ては `/s`・`/m`・`/h`・`/D`・`/M`・`/Y`・`/mon`〜`/sun`、時刻の上書きは `T` の後ろに時刻を書きます。

### 区間 (`parseTimeRange` / `parseTimeRangeFromEnds`)

区間は `since..until` で表す半開区間 $[\mathrm{since}, \mathrm{until})$（$\mathrm{since} \le t < \mathrm{until}$）です。片側を省くとその側は無制限（`null`）になります。

端点の基準点は符号の有無で決まります。

- **符号あり**（`-2h`、`+1M/M` など）: 常に `now` から計算する
- **符号なしの期間**（`1h`、`10d` など）: もう一方の端点からの長さ（相手側が省略された場合は `now` から）

```svg
<svg viewBox="0 0 680 250" width="100%" xmlns="http://www.w3.org/2000/svg" font-family="ui-sans-serif, system-ui, -apple-system, sans-serif">
  <rect x="0.5" y="0.5" width="679" height="249" rx="8" fill="#f8fafc" stroke="#e2e8f0" />

  <!-- Header & Legend -->
  <text x="20" y="25" font-size="12.5" font-weight="600" fill="#0f172a">区間の解釈イメージ（now = 15:20:45）</text>
  <circle cx="366" cy="21" r="4" fill="#2563eb" />
  <text x="375" y="25" font-size="11" fill="#475569">since (含む)</text>
  <circle cx="462" cy="21" r="4" fill="#f8fafc" stroke="#2563eb" stroke-width="2" />
  <text x="471" y="25" font-size="11" fill="#475569">until (含まない)</text>
  <text x="572" y="25" font-size="11" fill="#475569">→ null (無制限)</text>

  <!-- Time Axis -->
  <line x1="155" y1="62" x2="648" y2="62" stroke="#cbd5e1" stroke-width="1.5" />
  <polygon points="648,58 656,62 648,66" fill="#cbd5e1" />
  <!-- Axis break between 00:00 and 09:00 -->
  <line x1="206" y1="57" x2="211" y2="67" stroke="#94a3b8" stroke-width="1.2" />
  <line x1="211" y1="57" x2="216" y2="67" stroke="#94a3b8" stroke-width="1.2" />

  <!-- Axis Ticks & Labels -->
  <g font-size="10.5" fill="#64748b" text-anchor="middle">
    <line x1="155" y1="58" x2="155" y2="66" stroke="#94a3b8" />
    <text x="155" y="51">00:00</text>

    <line x1="265" y1="58" x2="265" y2="66" stroke="#94a3b8" />
    <text x="265" y="51">09:00</text>

    <line x1="345" y1="58" x2="345" y2="66" stroke="#94a3b8" />
    <text x="345" y="51">11:00</text>

    <line x1="435" y1="58" x2="435" y2="66" stroke="#94a3b8" />
    <text x="435" y="51">13:20</text>

    <line x1="490" y1="58" x2="490" y2="66" stroke="#94a3b8" />
    <text x="490" y="51">14:20</text>

    <line x1="545" y1="58" x2="545" y2="66" stroke="#d97706" stroke-width="1.5" />
    <text x="545" y="51" font-weight="600" fill="#b45309">now 15:20</text>
  </g>

  <!-- Vertical Guide for now -->
  <line x1="545" y1="66" x2="545" y2="236" stroke="#f59e0b" stroke-width="1.2" stroke-dasharray="4 3" />

  <!-- Row 1: -2h..-1h -->
  <text x="20" y="96" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="12" font-weight="600" fill="#0f172a">-2h..-1h</text>
  <text x="20" y="111" font-size="10" fill="#64748b">符号あり: now 基準</text>
  <line x1="435" y1="95" x2="490" y2="95" stroke="#2563eb" stroke-width="4" />
  <circle cx="435" cy="95" r="4.5" fill="#2563eb" />
  <circle cx="490" cy="95" r="4.5" fill="#f8fafc" stroke="#2563eb" stroke-width="2.2" />

  <!-- Row 2: 1h.. -->
  <text x="20" y="138" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="12" font-weight="600" fill="#0f172a">1h..</text>
  <text x="20" y="153" font-size="10" fill="#64748b">符号なし + 終端省略</text>
  <line x1="490" y1="137" x2="642" y2="137" stroke="#2563eb" stroke-width="4" />
  <polygon points="640,132 650,137 640,142" fill="#2563eb" />
  <circle cx="490" cy="137" r="4.5" fill="#2563eb" />
  <text x="562" y="129" font-size="10" fill="#2563eb">until: null</text>

  <!-- Row 3: 09:00..2h -->
  <text x="20" y="180" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="12" font-weight="600" fill="#0f172a">09:00..2h</text>
  <text x="20" y="195" font-size="10" fill="#64748b">相手端点から 2h</text>
  <line x1="265" y1="179" x2="345" y2="179" stroke="#2563eb" stroke-width="4" />
  <circle cx="265" cy="179" r="4.5" fill="#2563eb" />
  <circle cx="345" cy="179" r="4.5" fill="#f8fafc" stroke="#2563eb" stroke-width="2.2" />
  <text x="305" y="171" font-size="10" fill="#2563eb" text-anchor="middle">+2h</text>

  <!-- Row 4: /D.. -->
  <text x="20" y="222" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="12" font-weight="600" fill="#0f172a">/D..</text>
  <text x="20" y="237" font-size="10" fill="#64748b">今日の 00:00〜無制限</text>
  <line x1="155" y1="221" x2="642" y2="221" stroke="#2563eb" stroke-width="4" />
  <polygon points="640,216 650,221 640,226" fill="#2563eb" />
  <circle cx="155" cy="221" r="4.5" fill="#2563eb" />
  <text x="562" y="213" font-size="10" fill="#2563eb">until: null</text>
</svg>
```

日時の表と同じ `now`・オフセットで解釈した結果です（`+09:00` で整形表示）。

| 式 | 結果 | 意味 |
|---|---|---|
| `1h..` | `2026-11-30T14:20:45+09:00..` | 1 時間前から（`--since 1h` 相当） |
| `24h..now` | `2026-11-29T15:20:45+09:00..2026-11-30T15:20:45+09:00` | 直近 24 時間 |
| `-2h..-1h` | `2026-11-30T13:20:45+09:00..2026-11-30T14:20:45+09:00` | 2 時間前から 1 時間前まで |
| `/D..` | `2026-11-30T00:00:00+09:00..` | 今日の 00:00 から |
| `-1D/D../D` | `2026-11-29T00:00:00+09:00..2026-11-30T00:00:00+09:00` | 昨日 1 日分 |
| `/M..+1M/M` | `2026-11-01T00:00:00+09:00..2026-12-01T00:00:00+09:00` | 今月 |
| `/M..10d` | `2026-11-01T00:00:00+09:00..2026-11-11T00:00:00+09:00` | 今月 1 日から 10 日間 |
| `2026-01-01..1d` | `2026-01-01T00:00:00+09:00..2026-01-02T00:00:00+09:00` | 2026-01-01 から 1 日間 |
| `09:00..17:00` | `2026-11-30T09:00:00+09:00..2026-11-30T17:00:00+09:00` | 今日の 09:00 から 17:00 |
| `2026-01-01T23:30..27:00` | `2026-01-01T23:30:00+09:00..2026-01-02T03:00:00+09:00` | 同じ夜の 27 時（翌 03:00）まで |
| `..2026-01-01` | `..2026-01-01T00:00:00+09:00` | 2026-01-01 より前 |
| `..` | `..` | 全区間 |

#### CLI の `--since` / `--until` を受け取る

端点を別々の引数で受け取る場合は `parseTimeRangeFromEnds` を使います。指定されなかった端点は `undefined` を渡します。

```ts
import { parseTimeRangeFromEnds } from 'timeform'

const ctx = { now: '2026-11-30T15:20:45+09:00', offset: '+09:00' }
parseTimeRangeFromEnds('2h', undefined, ctx) // => { since: 1796012445000, until: null }
parseTimeRangeFromEnds('/D', '1h', ctx) // => { since: 1795964400000, until: 1795968000000 }
```

結果は 2 つの端点を `..` でつないで `parseTimeRange` に渡した場合と一致します（例: `parseTimeRangeFromEnds('/D', '1h')` は `parseTimeRange('/D..1h')` と同じ）。空文字列は省略と見なさずエラーになります（`--since "$SINCE"` で未設定変数が空に展開された事故を「無制限」と誤認しないため）。

## コンテキスト

相対表記の基準時刻 `now`、未指定時に使うオフセット `offset`、許容する日時範囲（定義域 `min` / `max`）をまとめたものをコンテキスト（`Context`）と呼びます。日時や区間を解釈する各関数の最後の引数に渡します。

```ts
type Context = {
  now?: number | Date | string // number は epoch ms、string は日時の式 ('-1d'、'now+1Y')。省略時は現在時刻
  offset?: string              // 'Z'、'+09:00'、'+0900'、'-05:30:00' など。省略時はローカルオフセット
  min?: number | Date | string // 定義域の下端。string は端点の式 ('30d'、'now/D')
  max?: number | Date | string // 定義域の上端
}
```

各プロパティは `undefined` や空文字列を渡しても省略と同じ扱いです。`{ offset: process.env.APP_OFFSET }` のように環境変数などをそのまま渡せます。

### `now` とオフセットを固定する (`resolveContext`)

コンテキストを省略すると呼び出しのたびに現在時刻を読み直します。CLI の引数一式のように同じ基準時刻で揃えたい場合は、`resolveContext` で固定したコンテキスト（`ResolvedContext`）を共有します。

```ts
import { parseTimestamp, resolveContext } from 'timeform'

const rc = resolveContext({ now: '2026-11-30T15:20:45+09:00', offset: '+0900' })
// rc => { now: 1796019645000, offset: '+09:00' }
parseTimestamp('-1h', rc) - parseTimestamp('-2h', rc) // => 3600000
```

`resolveContext` は `now` を epoch ms に、`offset` を `Z` / `±HH:MM` 形式に確定して返します。`ResolvedContext` はそのまま `Context` として各関数に渡せます。`offset` を省略した場合は解決時点のローカルオフセットに固定されます（[タイムゾーンと夏時間](#タイムゾーンと夏時間)）。

### 定義域 (`min` / `max`)

アプリケーションが扱える日時範囲を `min` / `max` で指定すると、区間の解釈結果を定義域との共通部分に切り詰めます。過去ログ検索なら `max: 'now'`、30 日保存なら `min: '30d', max: 'now'` のように指定します。

```svg
<svg viewBox="0 0 680 186" width="100%" xmlns="http://www.w3.org/2000/svg" font-family="ui-sans-serif, system-ui, -apple-system, sans-serif">
  <rect x="0.5" y="0.5" width="679" height="185" rx="8" fill="#f8fafc" stroke="#e2e8f0" />

  <!-- Title -->
  <text x="20" y="25" font-size="12.5" font-weight="600" fill="#0f172a">定義域（min: '30d', max: 'now'）との共通部分</text>

  <!-- Domain Highlight Band -->
  <rect x="185" y="56" width="310" height="114" fill="#dcfce7" opacity="0.5" />

  <!-- Time Axis -->
  <line x1="160" y1="54" x2="646" y2="54" stroke="#cbd5e1" stroke-width="1.5" />
  <polygon points="646,50 654,54 646,58" fill="#cbd5e1" />

  <!-- Axis Ticks & Labels -->
  <g font-size="10.5" fill="#64748b" text-anchor="middle">
    <line x1="185" y1="50" x2="185" y2="58" stroke="#16a34a" stroke-width="1.5" />
    <text x="185" y="43" fill="#15803d">10/31 15:20 (min)</text>

    <line x1="380" y1="50" x2="380" y2="58" stroke="#94a3b8" />
    <text x="380" y="43">14:20 (-1h)</text>

    <line x1="495" y1="50" x2="495" y2="58" stroke="#d97706" stroke-width="1.5" />
    <text x="495" y="43" font-weight="600" fill="#b45309">15:20 (max/now)</text>

    <line x1="610" y1="50" x2="610" y2="58" stroke="#94a3b8" />
    <text x="610" y="43">12/01 (+1d)</text>
  </g>

  <!-- Vertical Guide for max/now -->
  <line x1="495" y1="58" x2="495" y2="170" stroke="#f59e0b" stroke-width="1.2" stroke-dasharray="4 3" />

  <!-- Track 1: Domain -->
  <text x="20" y="81" font-size="11.5" font-weight="600" fill="#15803d">定義域</text>
  <text x="20" y="95" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="10" fill="#64748b">min..max</text>
  <line x1="185" y1="82" x2="495" y2="82" stroke="#16a34a" stroke-width="4" />
  <circle cx="185" cy="82" r="4.5" fill="#16a34a" />
  <circle cx="495" cy="82" r="4.5" fill="#f8fafc" stroke="#16a34a" stroke-width="2.2" />

  <!-- Track 2: Input Range -->
  <text x="20" y="119" font-size="11.5" font-weight="600" fill="#0f172a">入力区間</text>
  <text x="20" y="133" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="10" fill="#64748b">-1h..+1d</text>
  <line x1="380" y1="120" x2="495" y2="120" stroke="#2563eb" stroke-width="4" />
  <line x1="495" y1="120" x2="610" y2="120" stroke="#94a3b8" stroke-width="3" stroke-dasharray="5 4" />
  <circle cx="380" cy="120" r="4.5" fill="#2563eb" />
  <circle cx="610" cy="120" r="4.5" fill="#f8fafc" stroke="#94a3b8" stroke-width="2" />
  <text x="552" y="112" font-size="10" fill="#64748b" text-anchor="middle">超過分をカット</text>

  <!-- Track 3: Result -->
  <text x="20" y="157" font-size="11.5" font-weight="600" fill="#2563eb">解釈結果</text>
  <text x="20" y="171" font-size="10" fill="#64748b">共通部分</text>
  <line x1="380" y1="158" x2="495" y2="158" stroke="#2563eb" stroke-width="5" />
  <circle cx="380" cy="158" r="5" fill="#2563eb" />
  <circle cx="495" cy="158" r="5" fill="#f8fafc" stroke="#2563eb" stroke-width="2.4" />
  <text x="507" y="162" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="10.5" fill="#0f172a">14:20..15:20 (now)</text>
</svg>
```

```ts
import { formatTimeRange, parseTimeRange } from 'timeform'

const ctx = { now: '2026-11-30T15:20:45+09:00', offset: '+09:00', min: '30d', max: 'now' }
formatTimeRange(parseTimeRange('..', ctx), '+09:00') // => '2026-10-31T15:20:45+09:00..2026-11-30T15:20:45+09:00'
formatTimeRange(parseTimeRange('-1h..+1d', ctx), '+09:00') // => '2026-11-30T14:20:45+09:00..2026-11-30T15:20:45+09:00'
```

定義域が効くのは区間の解釈関数（`parseTimeRange`・`parseTimeRangeFromEnds` とその `resolve*` 版）だけです。`ResolvedContext` は `min` / `max` を式のまま保持するため、`{ ...rc, now: 別の値 }` のように `now` だけ差し替えると定義域も新しい `now` で再評価されます。

### 環境変数 `TIMEFORM_CONTEXT` で再現する

コンテキストは 1 行の文字列として書き出せます。相対表記を含むコマンドでも、その文字列を環境変数 `TIMEFORM_CONTEXT` に渡して再実行すれば同じ結果を再現できます。

```ts
import { formatContextString } from 'timeform'

// Asia/Tokyo の環境で実行した場合
formatContextString({ now: '2026-11-30T15:20:45+09:00', max: 'now' })
// => 'now=2026-11-30T15:20:45+09:00,offset=+09:00,tz=Asia/Tokyo,tz_enabled=false,min=,max=now'
```

`tz` は実行環境の記録用であり、解釈には使いません。

ライブラリが暗黙に環境変数を読むことはありません。アプリケーション起動時に `readContextEnv` で `TIMEFORM_CONTEXT` を読み込み、既定のコンテキストをキー単位で上書きします。

```ts
import { parseTimeRange, readContextEnv, resolveContext } from 'timeform'

// TIMEFORM_CONTEXT が未設定なら { max: 'now' } のまま。設定されていればキー単位で上書き
const rc = resolveContext(readContextEnv({ max: 'now' }))
const range = parseTimeRange(process.argv[2] ?? '1h..', rc)
```

```sh
TIMEFORM_CONTEXT='now=2026-11-30T15:20:45+09:00,offset=+09:00,tz=,tz_enabled=false,min=,max=now' mycmd '-1D/D..'
```

一部のキーだけ指定することもでき（例: `TIMEFORM_CONTEXT=offset=Z`）、書かなかったキーはアプリケーションの既定値が残ります。文字列を直接読む `parseContextString(s, base)` もあります。書式の詳細は仕様の「コンテキスト文字列」を参照してください。

## オフセットの保持と日時演算

`parseTimestamp` は epoch ms のみを返します。入力に書かれたオフセットも取得したい場合は `resolveTimestamp` を使います。返される `offset` は式中で最後に評価されたオフセット（未指定時はコンテキストのオフセット）です。

```ts
import { formatTimestamp, resolveTimestamp } from 'timeform'

const ctx = { now: '2026-11-30T15:20:45+09:00', offset: '+09:00' }
const a = resolveTimestamp('2026-01-31T23:30+01:00', ctx)
// a => { timestamp: 1769898600000, offset: '+01:00' }
formatTimestamp(a.timestamp, a.offset) // => '2026-01-31T23:30:00+01:00'
```

`apply` は、既存の日時（epoch ms）を起点に演算で始まる式（`+1M`・`/D`・`T09:00` など）を適用します。入力のオフセットを引き継いで暦演算を続けるには、`resolveApply` を使い、解決済みの `offset` を次のコンテキストに渡します。

```ts
import { apply, formatTimestamp, resolveApply, resolveTimestamp } from 'timeform'

const a = resolveTimestamp('2026-01-31T23:30+01:00')

// +01:00 の暦で 1 か月後 (01-31 の 1 か月後は 02-28)
const b = resolveApply(a.timestamp, '+1M', { offset: a.offset })
formatTimestamp(b.timestamp, b.offset) // => '2026-02-28T23:30:00+01:00'

// +09:00 の暦で 1 か月後 (+09:00 では 02-01 07:30 なので 03-01 07:30)
formatTimestamp(apply(a.timestamp, '+1M', { offset: '+09:00' }), '+09:00') // => '2026-03-01T07:30:00+09:00'
```

`apply` はコンテキストのうち `offset` だけを使い、演算で始まらない式（`2026-01-01`、`5m` など）は `syntax` エラーになります。区間にも同様に各端点を `{ timestamp, offset }` で返す `resolveTimeRange`・`resolveTimeRangeFromEnds` があります。

## 出力と正規化

### 日時・区間の出力 (`formatTimestamp` / `formatTimeRange`)

RFC 3339 形式で出力します。小数秒は精度を失わない最短の桁数になり、第 2 引数のオフセットを省略すると呼び出し時点のローカルオフセットを使います。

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

formatDuration(93784000) // => '1d2h'
formatDuration(53000) // => '0m53s'
formatDuration(1234.5, { maxUnits: 1, digits: 3 }) // => '1.234s'
formatDuration(3599900, { roundingMode: 'expand' }) // => '1h0m'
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
| `padDigits` | `false` | 小数部を `digits` 桁に固定する（既定では末尾の 0 を省略） |
| `roundingMode` | `'trunc'` | `'trunc'` / `'expand'` / `'halfExpand'` / `'ceil'` / `'floor'` / `'halfEven'` |

`formatDuration` の出力は表示専用であり、`-03m12s` のように `parseDuration` で再解釈できない形式も含まれます。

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
| `kind` | 仕様のエラー分類（下表） |
| `reason` | `kind` を細分化した理由コード（`'misspelled_unit'`・`'week_truncation'` など。型 `ErrorReason`） |
| `input` | 失敗した入力文字列 |
| `index` | `input` 内の誤り位置（UTF-16 code unit、0 始まり） |

| `kind` | 意味 |
|---|---|
| `syntax` | 文法違反（256 文字超過や `msec` のような単位の綴り誤りを含む） |
| `invalid_datetime` | 日時欄やオフセットの範囲外（月の `13`、日の `0`、不正なオフセットなど） |
| `out_of_range` | 値が扱える範囲（[精度と範囲](#精度と範囲)）を超過 |
| `missing_sign` | 区間の端点に符号が必要（例: `1M/M..` → `-1M/M..`） |
| `range_without_anchor` | 区間の両端とも符号なし期間で起点が決まらない（例: `1h..2h`） |
| `clock_mismatch` | オフセットが異なる相手端点から、時刻のみ端点の日付を補完できない |
| `invalid_context` | コンテキストの不正（オフセット形式、`now` / `min` / `max` の式、コンテキスト文字列） |

### 例外を投げずに扱う (`safe`)

`safe(fn)` は、`fn` が `TimeformError` をスローしたときに例外の代わりに `{ ok: false, error }` を返すラッパーを作ります（成功時は `{ ok: true, value }`）。`TimeformError` 以外の例外はそのままスローします。

```ts
import { parseDuration, safe } from 'timeform'

const parseDurationSafe = safe(parseDuration)
parseDurationSafe('5m').value // => 300000
parseDurationSafe('5mins').ok // => false
const timeout = parseDurationSafe('5mins').value ?? 30_000 // => 30000
```

### 案内文 (`explainError` / `setErrorExplainer`)

既定の `e.message` は `kind` と位置だけの短い英語です。原因と修正方法の案内文（英語）が必要な場合は `explainError` を使います。案内文のデータは `explainError` をインポートしたときだけバンドルに含まれます。

```ts
import { explainError, parseTimestamp, safe } from 'timeform'

const r = safe(parseTimestamp)('5m')
if (!r.ok) {
  explainError(r.error) // => 'A duration is not a timestamp. To count from now, add a sign (e.g. -5m, +5m).'
}
```

`e.message` をそのまま表示するアプリケーションでは、起動時に `setErrorExplainer(explainError)` を呼ぶと、以降に作られる `TimeformError` の `message` が自動で案内文になります（`setErrorExplainer(undefined)` で既定に戻ります）。日本語など独自文言を使いたい場合は、`e.reason` から文字列を組み立てる自作関数を渡してください。

```ts
import { explainError, parseDuration, safe, setErrorExplainer } from 'timeform'

setErrorExplainer(explainError)
safe(parseDuration)('500msec').error?.message // => "'msec' is not a unit. Write milliseconds as 500ms."
setErrorExplainer(undefined)
```

`setErrorExplainer` はバンドル全体に影響するため、ライブラリ内部からは呼ばず、個別に `explainError(e)` を使ってください。

### 呼び出し側の誤り (`RangeError`)

入力文字列ではなく呼び出し側コードの誤りには `RangeError` をスローします。`format*`・`stringifyDuration` に渡した `NaN`・`Infinity`・範囲外の値、不正なオプションやオフセット、`apply` / `resolveApply` の不正な起点が該当します（コンテキストの誤りは `TimeformError` の `invalid_context` です）。

## 精度と範囲

- **値の範囲**: 日時は `0001-01-01T00:00:00Z`〜`275760-09-12T00:00:00Z`、期間は絶対値 `Number.MAX_SAFE_INTEGER`（$2^{53} - 1$）ms（約 28.5 万年）までです。範囲外は `out_of_range` エラーになります。
- **入力長の上限**: 1 式あたり 256 文字（Unicode code point）までです。
- **浮動小数点の精度**: 値は倍精度浮動小数点数（`number`）の ms です。`1.15h`・`0.1ms0.2ms`・`9us` のような日常的な入力は 10 進表記どおりの値になりますが、次の条件では最下位桁に丸め誤差が生じることがあります。
  - 有効数字が 15 桁を超える数を指定した場合
  - 1 ns 未満の端数を持つ項を複数加算した場合
  - 日時の 1 ms 未満の部分（2026 年付近の epoch ms で表現できる最小刻みは約 240 ns）
  - 絶対値が約 104 日を超え、かつ 1 ms 未満の端数を持つ期間

## タイムゾーンと夏時間

本パッケージは固定の UTC オフセット（`+09:00` など）のみを扱い、`Asia/Tokyo` や `America/New_York` のような IANA タイムゾーン名と夏時間（DST）規則は扱いません。オフセット省略時はコンテキスト作成時点のローカルオフセットを固定で使うため、夏時間のある地域では実行時期と反対側の日時が切替分（多くは 1 時間）ずれます。

`hasLocalOffsetChange(year?)` は、実行環境のローカルオフセットがその年（省略時は今年）の途中で変化するかを返します。影響を受ける環境でのみ警告を出す用途に使えます。

```ts
import { hasLocalOffsetChange } from 'timeform'

if (hasLocalOffsetChange()) {
  console.warn('夏時間のある環境です。日時は 1 つの固定オフセットで解釈します')
}
```

## バンドルサイズ

`bun build --minify` で単体バンドルしたときの目安です。

| インポートする関数 | minify 後 | gzip 後 |
|---|---:|---:|
| `formatDuration` | 約 3.5 KB | 約 1.6 KB |
| `parseDuration` | 約 4.7 KB | 約 1.9 KB |
| `parseTimestamp` | 約 16 KB | 約 5.9 KB |
| `parseTimeRange` | 約 17 KB | 約 6.1 KB |
| `parseTimeRange` + `explainError` | 約 26 KB | 約 8.9 KB |
| すべての関数 | 約 35 KB | 約 12 KB |

## API 一覧

```mermaid
flowchart LR
  subgraph Input["入力"]
    Expr["式 (文字列)"]
    Ctx["Context (resolveContext / readContextEnv)"]
  end

  subgraph Parse["解釈・正規化"]
    P["parse*"]
    R["resolve*"]
    N["normalize*"]
  end

  subgraph Value["値"]
    Val["number / TimeRange"]
    RVal["値 + offset"]
  end

  subgraph Output["出力"]
    Fmt["formatTimestamp / formatTimeRange"]
    Disp["formatDuration (表示用)"]
    Str["stringifyDuration (再解釈可)"]
    Norm["一意な正規形の文字列"]
  end

  Expr --> P
  Expr --> R
  Expr --> N
  Ctx -.-> P
  Ctx -.-> R
  Ctx -.-> N

  P --> Val
  R --> RVal
  N --> Norm

  Val -->|"apply"| Val
  RVal -->|"resolveApply"| RVal

  Val --> Fmt
  Val --> Disp
  Val --> Str
```

| 関数 | 用途 |
|---|---|
| `parseDuration(s)` | 期間を ms に変換する |
| `parseTimestamp(s, ctx?)` | 日時を epoch ms に変換する |
| `parseTimeRange(s, ctx?)` | 区間を `{ since, until }` に変換する |
| `parseTimeRangeFromEnds(since, until, ctx?)` | 別々の端点から区間を作る |
| `resolveTimestamp` / `resolveTimeRange` / `resolveTimeRangeFromEnds` | 値と解決時のオフセットを返す |
| `apply(base, expr, ctx?)` / `resolveApply` | 日時に演算（`+1M`・`/D` など）を適用する |
| `resolveContext(ctx?)` | `now` とオフセットを固定する |
| `formatContextString(ctx?)` / `parseContextString(s, base?)` / `readContextEnv(base?, env?)` | コンテキスト文字列の書き出し・読み込み |
| `formatTimestamp(ts, offset?)` / `formatTimeRange(r, offset?)` | 日時・区間を RFC 3339 文字列にする |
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
