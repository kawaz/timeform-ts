# POSIX の TZ 書式を時計の指定として扱う試作 (ts)

調査日: 2026-12-10。仕様リポジトリの `docs/issue/2026-12-10-posix-tz-format.md` で、POSIX の TZ 書式（`JST-9`、`EST5EDT,M3.2.0,M11.1.0` など）を、タイムゾーン指定を受け取る箇所（コンテキスト文字列と `Context` の `tz`、実行環境の環境変数 `TZ`）で受理する方向が決まった。その判断材料として本実装で試作を行い、コストと実現性を検証した。本線には取り込んでいない（`src/` と `test/` は未変更）。

## 結論

- 段階 A（夏時間のない形式のみ）は小規模に収まる。テスト以外のコード増加は 28 行で、`parseTimeRange` 単体の bundle 増加は minify 後 576 byte（gzip 後 173 byte）にとどまる。既存テストはすべて通る。
- 段階 B（夏時間の規則付き形式も含む）はテスト以外のコードが 113 行増え、`parseTimeRange` 単体の bundle は minify 後で 2,166 byte（gzip 後 789 byte）増えるため、既存の bundle 検査の上限（20,199 byte）を超える。JS には go のように標準機能へ委ねる手段がないため、規則の計算は自前で持つ必要がある。
- 規則の計算は、対象時点の UTC 年の前後を含む 4 年分の切り替え時点を並べて比較する方式とした。macOS の libc とは、libc が受理する全規則で 1970 年以降の結果が一致した。一方、glibc と musl とは、UTC の年境界をまたぐ切り替えと、1 年中夏時間の形式における年初の挙動で結果が分かれる（glibc と musl 側が go と同じ結果になる）。
- 実行環境の `TZ` を自前で読んで既定の時計とする構成は成り立つ。ただし、timeform の時計と実行環境の `Date` や `Intl` の時計が食い違う場面が増える。bun は `TZ=JST-9` を UTC として動き、bun と node のどちらも `TZ=XXX-01:30` や規則付き形式をシステムの時計として動くため、timeform だけが POSIX どおりのオフセットを使う状態になる。
- Deno は、`--allow-env` なしで `process.env.TZ` を読むと `NotCapable` を throw する。試作ではこれを捕捉していないため、Deno では既定のまま `resolveContext()` を呼んでも throw する。本線へ入れるなら読み取りを `try` で囲む必要があり、対話実行では環境変数の読み取り許可を利用者に尋ねる prompt が表示される。
- 最大の論点は、タイムゾーン名と POSIX 書式の読み分け順である（仕様 issue の論点 1）。現在の tz データベースの範囲ではどちらの順でも結果は変わらないが、コストが大きく異なる。名前を先に引くと、POSIX 書式の値のたびに `Intl` の失敗（node で約 17 µs）を払い、実行環境の `TZ` が POSIX 書式の場合は既定コンテキストを作成するたびにそれを払う（node で 153 ns から 18.8 µs）。POSIX 書式を先に読めば 0.2 µs 前後で済む。

## 試作の形

- 新モジュール `posix-tz.ts` を追加し、POSIX 書式を解析する `parsePosixTz` と、ある時点のオフセットを求める `posixOffsetAt` を配置した（段階 A では `parsePosixTz` が固定オフセットを返すのみ）。
- `offset.ts` の `zoneOffsetAt`（タイムゾーン名を `Intl` で引く関数）の外側に `clockOffsetAt` を設け、まず名前を引き、引けなければ POSIX 書式として読む構成とした。`context.ts` は `zoneOffsetAt` の代わりに `clockOffsetAt` を呼ぶ。照合で食い違ったときの理由コードはタイムゾーン名と同じ `context_tz_name_mismatch` を使う。
- 実行環境の時計は `localClock()` に集約した。環境変数 `TZ` が POSIX 書式であり、かつタイムゾーン名として引けない場合は自前で解析した規則を使い、それ以外は従来どおり `getTimezoneOffset()` を使う。`localOffset()`（既定の時計および `formatTimestamp` で `offset` を省略したとき）と `hasLocalOffsetChange` がこれを利用する。`tz` が `null` で `offset` に値があるときの照合でも、`TZ` が POSIX 書式であればその規則で照合する。
- 受理する形式は POSIX.1-2024 (Issue 8) の範囲に絞った。std と dst は 3 文字以上（`<...>` の中は英数字と `+`、`-`）、オフセットの時は 0〜24、切り替え時刻の時は符号付きの -167〜167 で、時刻を省略した場合は 02:00:00 とする。timeform のオフセット範囲（±23:59:59）を超えるもの（時が 24）は受理しない。規則のない夏時間形式（`EST5EDT`）、先頭の `:`、`;` 区切りも受理せず、解釈できない値は従来どおり「調べられない名前」として扱う。
- 既存の実装規約（`BigInt` を使わない、クラスを追加しない、トップレベルに関数呼び出しを置かない、`as`、`any`、`!` を使わない）は遵守した。トップレベルに置いたのは正規表現リテラルのみ。

## 実測

### 増えたコードの行数

コメントと空行を除いた行数。

| | src | test |
|---|---|---|
| 今の実装 | 1,729 | 1,736 |
| 段階 A | 1,757 (+28) | 1,774 (+38) |
| 段階 B | 1,842 (+113) | 1,916 (+180) |

段階 B の内訳は `posix-tz.ts` が 95 行、`offset.ts` が +16 行、`local.ts` が +2 行である。

### bundle の大きさ

`bun build --minify --format=esm --target=browser`（bun 1.4.4）の出力 byte 数と、それを `gzip -9` で圧縮した byte 数を示す。括弧内は今の実装との差である。「B、POSIX が先」は、段階 B の読み分け順を逆にした構成（POSIX 書式を先に読み、読めなければ名前を引く）を指す。

| export | 今の実装 | 段階 A | 段階 B | B、POSIX が先 |
|---|---|---|---|---|
| `parseTimeRange` | 18,362 / 6,672 | 18,938 (+576) / 6,845 (+173) | 20,528 (+2,166) / 7,461 (+789) | 20,394 (+2,032) / 7,423 (+751) |
| `resolveContext` | 17,562 / 6,410 | 18,138 (+576) / 6,578 (+168) | 19,728 (+2,166) / 7,198 (+788) | 19,595 (+2,033) / 7,164 (+754) |
| `formatTimestamp` | 1,725 / 874 | 2,837 (+1,112) / 1,317 (+443) | 4,604 (+2,879) / 2,050 (+1,176) | 3,887 (+2,162) / 1,744 (+870) |
| 全部 | 37,198 / 12,705 | 37,727 (+529) / 12,877 (+172) | 39,317 (+2,119) / 13,489 (+784) | 39,183 (+1,985) / 13,458 (+753) |

`formatTimestamp` は `offset` を省略したときに実行環境の時計を使うため、`TZ` を読むコードと POSIX 書式を解析するコードが bundle に入る。名前を先に引く構成では、`TZ` がタイムゾーン名かを確認するために `Intl` でオフセットを引くコード（`zoneOffsetAt`）も入るため、今の実装の 2.7 倍（POSIX が先なら 2.3 倍）になる。

### 所要時間

`resolveContext` を 1 回呼ぶのに要する時間（ns）。100 ms 以上回した 5 回の中央値で、macOS (arm64) の bun 1.4.4 と node 26.13.1 の結果を「bun / node」の順に示す。実行環境の `TZ` は未設定（システムは Asia/Tokyo）。測定の揺れは ±10% 程度である。

| Context | 今の実装 | 段階 A | 段階 B | B、POSIX が先 |
|---|---|---|---|---|
| `tz: 'JST-9'` | 1,415 / 19,072 (誤り) | 927 / 17,200 | 999 / 16,996 | 163 / 191 |
| `tz: 'JST-9', offset: '+09:00'` | 981 / 16,947 | 1,054 / 17,202 | 1,136 / 17,267 | 260 / 262 |
| `tz: 'EST5EDT,M3.2.0,M11.1.0'` | 1,537 / 19,606 (誤り) | 1,532 / 19,895 (誤り) | 2,833 / 21,635 | 1,980 / 3,891 |
| `tz: 'Asia/Tokyo'` | 25,822 / 40,579 | 26,620 / 40,350 | 25,519 / 40,661 | 25,271 / 40,927 |
| `tz: '+09:00'` | 147 / 177 | 138 / 164 | 147 / 163 | 138 / 160 |
| 省略 | 127 / 153 | 136 / 327 | 137 / 328 | 135 / 327 |

実行環境の `TZ` を変更した場合の、`Context` 省略時の結果は以下のとおり。

| `TZ` | 今の実装 | 段階 A | 段階 B | B、POSIX が先 |
|---|---|---|---|---|
| `Asia/Tokyo` | 126 / 149 | 148 / 349 | 200 / 396 | 194 / 411 |
| `JST-9` | 116 / 153 | 1,041 / 18,754 | 1,129 / 18,813 | 219 / 415 |

- POSIX 書式の `tz` では、名前を先に引くと所要時間の大半を `Intl` の検索失敗が占める（bun で約 1 µs、node で約 17 µs）。今の実装でも、調べられない名前として同じ失敗コストを払っている。
- POSIX 書式の解析そのものの時間は、夏時間のない形式で 0.2 µs 前後、規則付き形式で bun 1.9 µs、node 3.8 µs である（4 年分の切り替え時点を `Date` で求めるため）。
- `Context` 省略時は、node では `process.env.TZ` を読むだけで約 170 ns 増える（bun ではほぼ増えない）。`TZ=JST-9` で名前を先に引く構成では、コンテキストを作成するたびに `Intl` の失敗コストを払う（キャッシュは入れていない）。
- Linux 環境での所要時間は測定していない。

### 実行環境の TZ が POSIX 書式のときに読める値

`process.env.TZ` は、どの実行環境でも設定どおりの文字列が取得できた。下の表は `new Date().getTimezoneOffset()` から求めたオフセット（分、東が正）と、`Intl.DateTimeFormat().resolvedOptions().timeZone` の値をまとめたものである。システムの時計は、macOS では Asia/Tokyo、Linux container では `/etc/localtime` を Asia/Tokyo に向けて区別した。

| `TZ` | bun | node |
|---|---|---|
| `JST-9` | 0、`UTC` | +540、`undefined` |
| `UTC0` | 0、`UTC` | 0、`undefined` |
| `EST5` | 0、`UTC` | -300、`undefined` |
| `XXX+3` | 0、`UTC` | -180、`undefined` |
| `XXX-24` | 0、`UTC` | +1440、`undefined` |
| `XXX-25` | 0、`UTC` | +1500、`undefined` |
| `IST-5:30`、`XXX-01:30` | システムの時計 | システムの時計 |
| `<+0530>-5:30` | システムの時計 | システムの時計 |
| `XXX-01:30:15` | システムの時計 | システムの時計 |
| `EST5EDT,M3.2.0,M11.1.0` | システムの時計 | システムの時計 |
| `CET-1CEST,M3.5.0,M10.5.0/3` | システムの時計 | システムの時計 |
| `JST-9JDT` | システムの時計 | システムの時計 |
| `EST5EDT` | 冬 -300、夏 -240、`America/New_York` | 冬 -300、夏 -240、`EST5EDT` |
| `:Europe/Berlin` | 冬 +60、夏 +120、`Europe/Berlin` | 冬 +60、夏 +120、`Europe/Berlin` |
| `Foo/Bar` | 0、`UTC` | 0、`undefined` |

- 確認した実行環境は、macOS の bun 1.4.4 と node 26.13.1、Linux (arm64) の container である `oven/bun:1.4.4` と `node:26-slim`（node 26.15.0）。表の値は macOS と Linux で一致した。
- `Intl.DateTimeFormat` の `timeZone` に渡すと、`EST5EDT` や `GMT0` のようにタイムゾーン名としても存在する値を除き、いずれの POSIX 書式も bun と node の両方で `RangeError` になる。先頭に `:` を付けた `:Europe/Berlin` も、実行環境の `TZ` としては解釈されるにもかかわらず `RangeError` になる。
- `Intl` の既定タイムゾーンのオフセット（`timeZone` を指定しない `formatToParts`）は、どの場合も `getTimezoneOffset()` と一致した。node が `JST-9` を読んだときも、名前は `undefined` だがオフセットは +540 が返る。
- container から `/usr/share/zoneinfo` と `/etc/localtime` を削除しても、`Europe/Berlin` などの名前は bun と node の両方で引けた（ICU が独自にデータを持っているため）。この状態では `TZ=EST5EDT,M3.2.0,M11.1.0` が bun と node の両方で America/New_York として解釈された（冬 -300、夏 -240）。
- Deno 2.9.8 (macOS) は node と同じく `TZ=JST-9` を +540、名前 `undefined` として解釈する。`--allow-env` なしで `process.env.TZ` を読むと `NotCapable` を throw する。
- ブラウザ環境の代替として、bun と node で `globalThis.process` を削除して試作の bundle を読み込んだ。`TZ` は読まれず、従来どおり `getTimezoneOffset()` の値になった。

### 規則の計算の照合

規則の計算（`posixOffsetAt`）を、次の 17 個の値で各実装と照合した。

```text
JST-9
<+0530>-5:30
XXX-01:30:15
EST5EDT,M3.2.0,M11.1.0
CET-1CEST,M3.5.0,M10.5.0/3
AEST-10AEDT,M10.1.0,M4.1.0/3
<+1030>-10:30<+11>-11,M10.1.0,M4.1.0
UTC0XXX,J60/0,J300/0
UTC0XXX,59/0,300/0
UTC0XXX,M3.2.0/-1,M11.1.0/26
XXX-9YYY,J1/1,J200
EST5EDT,0/0,J365/25
<-03>3<-02>,M3.5.0/-2,M10.5.0/-1
IST-1GMT0,M10.5.0,M3.5.0/1
XXX3YYY,M1.1.0/-100,M12.5.6/150
XXX-14YYY-14:30,J365/167,J1/-167
XXX-12YYY-13,0/-24,365/24
```

- macOS の libc: python3 の `time.tzset()` と `time.localtime().tm_gmtoff` を使い、1901、1950、1969、1970、2000、2025〜2028、2037、2100 の各年の前後 2 日を含む 15 分おき（1970 年以降で 4,820,928 点）を比較した。
- glibc 2.41（`node:26-slim`）と musl (Alpine 3.22): 試作結果でオフセットが変わる前後の 662 点を、それぞれの `date` で比較した。

| 値の種類 | macOS の libc | glibc | musl |
|---|---|---|---|
| 夏時間の無い形、北半球と南半球の `Mm.w.d`、`Jn`、`n`、30 分の夏時間、負の夏時間 (`IST-1GMT0`) | 1970 年以降は一致 | 1970 年以降は一致 | すべての年で一致 |
| 1970 年より前 | 規則を使わず標準時 | 規則を使わず標準時 | 一致 |
| 負の切り替わりの時刻 (`M3.2.0/-1`) | 値ごと読まずに UTC | 1970 年以降は一致 | 一致 |
| 24 時を超える時刻 (`M11.1.0/26`) | 1970 年以降は一致 (`UTC0XXX,M3.2.0/1,M11.1.0/26` で別に確かめた) | 1970 年以降は一致 | 一致 |
| UTC の年の境目をまたぐ切り替え (`XXX-9YYY,J1/1,J200` の 12-31T16:00Z から 8 時間) | 一致 | 標準時 (+09:00) | 標準時 (+09:00) |
| 1 年中夏時間 (`EST5EDT,0/0,J365/25` の年の初めの 5 時間) | 一致 (1970-01-01 の 5 時間だけ標準時) | 標準時 | 標準時 |
| 切り替わりが年をまたいで重なる値 (時刻が 100 時以上や `0/-24,365/24`) | 値ごと読まずに UTC | 割れる | 割れる |

UTC の年境界をまたぐ切り替えと、1 年中夏時間の形式における年初では、glibc と musl が go の標準ライブラリと同じ結果を返し、試作と macOS の libc は POSIX の条文から手で求めた値（1 年中夏時間の形式は POSIX の例そのもの）を返す。

仕様の issue に rs が記録した 2 つの値も検証した。

| 値 | 試作 | macOS の libc | rs の記録 |
|---|---|---|---|
| `EST5EDT,J180/1,J180/2` (開始と終了が同じ時点) | 通年の標準時 | 通年の標準時 | rs と参照実装は通年の夏時間、tz-rs は通年の標準時 |
| `EST5EDT,0/0,365/1` | うるう年の 12-31T05:00Z から翌年の 1-1T05:00Z までだけ標準時、ほかは夏時間 | 試作と同じ | rs と参照実装は切り替えの無い年に前の状態が続く |

試作では、同一時点の切り替えについて「後の年を優先し、同じ年なら終了を優先する」としている。そのため、開始と終了が同じ時点になる場合は終了が優先され、通年の標準時になる。

### 名前と POSIX 書式の両方として読める値

macOS の `/usr/share/zoneinfo` のファイル名、`node:26-slim` の `tzdata.zi` にある Zone と Link の名前、および `Intl.supportedValuesOf('timeZone')` を合わせた 604 個の名前のうち、試作の `parsePosixTz` が受理するのは `GMT0`、`GMT+0`、`GMT-0` の 3 つだけであった。いずれも名前としても POSIX 書式としても +00:00 になる。規則のない夏時間名（`EST5EDT`、`CST6CDT`、`MST7MDT`、`PST8PDT`）は試作が POSIX 書式として受理しないため該当しない。

## 既存のテスト

試作の写しの中で `bun test` を実行した。

- 段階 A: 既存 840 件がそのまま通り、POSIX 書式のテスト 23 件を加えて計 863 件が通った。
- 段階 B: POSIX 書式のテスト 53 件を加えて 890 件が通り、3 件が失敗した。いずれも挙動を意図して変えた箇所であり、既存テストは書き換えていない。
  - fixture の `ctx-posix-tz-ignored`（`offset=+00:00,tz=EST5EDT,M3.2.0,M11.1.0` が時計として解釈されて照合され、`invalid_context` になる）
  - `test/context.test.ts` の `tz=EST5EDT,M3.2.0,M11.1.0` が `context_tz_without_offset` になるケース（作成時点のオフセットが決まるようになったため）
  - `test/bundle.test.ts` の `parseTimeRange` の上限（20,199 byte に対して 20,528 byte）

追加したテストの対象は、夏時間の切り替え前後（北半球の 3 月と 11 月、最終日曜の `M3.5.0`）、南半球（start が end より後）、`<...>` 形式の名前、秒まであるオフセット、`Jn` と `n` における閏日の扱い、負の時刻と 24 時を超える時刻、UTC の年境界をまたぐ切り替え、1 年中夏時間、1970 年より前と年 1、構文の誤り 27 種、`Context` とコンテキスト文字列の `tz`、および実行環境の `TZ`（既定の時計、`formatTimestamp`、`hasLocalOffsetChange`、`tz` が `null` のときの照合）である。段階 B の追加テスト 53 件は Linux container（`oven/bun:1.4.4`）でもすべて通った。

## 仕様の issue の「決める必要がある点」への事実

### 1. 読み分けの順

- POSIX.1-2024 の TZ の節は、3 つ目の形式を「最初の文字が `:` でなく、値が 2 つ目の形式の構文に合わない場合」と定義している（"If TZ is of the third format (that is, if the first character is not a <colon> and the value does not match the syntax ...)"）。すなわち POSIX 書式が先になる。POSIX.1-2017 (Issue 7) には地名の形式がなく、`:` で始まる形式と POSIX 書式の 2 つだけである。
- 現在の tz データベースの範囲では、規則のない夏時間形式を受理しない限り、どちらの順でも結果は変わらない（両方で解釈できる名前は `GMT0`、`GMT+0`、`GMT-0` のみで、いずれも +00:00）。
- TypeScript 実装ではコストが変わる。名前を先に引くと、POSIX 書式の値のたびに `Intl` の失敗コスト（bun 約 1 µs、node 約 17 µs）を払う。実行環境の `TZ` が POSIX 書式の場合は、既定コンテキストを作るたびにこれを払うことになる（node で 153 ns → 18.8 µs）。POSIX 書式を先に読めば、夏時間のない形式で 0.2 µs 前後に収まる。
- bundle サイズも変わる。名前を先に引く構成では、実行環境の `TZ` が名前かを確認するために `Intl` を使うコードが `formatTimestamp` に入る（4,604 byte と 3,887 byte の差）。
- 利用者が書くコードはどちらの順でも変わらない。

### 2. 受ける形の範囲

- オフセットの時: POSIX では 0〜24 だが、timeform のオフセットは ±23:59:59 までのため、時が 24 のオフセットは timeform の値として表現できない。node は `TZ=XXX-24` を +24:00、`TZ=XXX-25` を +25:00 として解釈する（bun は UTC）。
- 切り替え時刻: POSIX.1-2024 は時を 0〜167 とし、`-` で前の日へ数える。POSIX.1-2017 は符号を認めず、時の範囲はオフセットと同じである。macOS の libc は負の時刻を含む値を丸ごと読まずに UTC にするが、glibc と musl は解釈する。24 時を超える時刻は 3 つとも解釈する。
- 実行環境が自力で解釈できる範囲は狭い。node が読むのは時だけの形式（`JST-9`、`XXX+3`）に限られ、分まで書いた形式（`IST-5:30`）、`<...>` 形式の名前、規則付き形式はシステムの時計になる。bun はいずれも読まない。
- 先頭の `:` は、実行環境の `TZ` としては bun と node の両方が名前として解釈する（`:Europe/Berlin` は Europe/Berlin）が、`Intl` の `timeZone` に渡すと `RangeError` になる。試作では `tz` の値としては受理せず（調べられない名前扱い）、実行環境の `TZ` の場合は実行環境に任せる（今の実装と同じ）。
- std と dst の長さ上限（`TZNAME_MAX`）は試作では検査していない。

### 3. 規則の計算が実装で違う時点

- TypeScript には POSIX 規則を計算する標準の手段がない（`Intl` は `RangeError`）。計算を自前で持つため、どの結果を正とするかは実装の選択で決まる。
- 試作では、`t` の UTC 年の前後を含む 4 年分（前 2 年と次 1 年）の切り替え時点を並べ、`t` 以前で最後のものに従う。この方式なら、UTC の年境界をまたぐ切り替えと 1 年中夏時間の形式が特別な扱いなしに POSIX の条文どおりになり、1970 年より前も同じ式で計算できる（年 1 まで）。
- 照合結果は上の「[規則の計算の照合](#規則の計算の照合)」のとおりである。go の標準ライブラリと POSIX が異なる 3 つの時点のうち、年境界と 1 年中夏時間の 2 つでは試作と macOS の libc が POSIX 側、glibc と musl が go 側になる。1970 年より前は macOS の libc と glibc が規則を使わず、musl と試作は規則を使う。
- 開始と終了が同じ時点になる値（`EST5EDT,J180/1,J180/2`）では、試作と macOS の libc が通年の標準時になるのに対し、rs の記録では rs と参照実装が通年の夏時間になる。同一時点の切り替えの優先を変えれば、試作も夏時間にできる（比較 1 行の変更）。

### 4. POSIX 書式らしいのに誤っている値

- 試作では調べられない名前として扱う。`offset` がなければ `context_tz_without_offset` となり、あれば照合せずにその `offset` を使う。今の実装とまったく同じ動きである。
- 実行環境の `TZ` では、`JST-9JDT` や `JST-25` は bun と node の両方でシステムの時計または UTC になる（エラーにはならない）。試作の既定の時計もこれに従う（`getTimezoneOffset()`）。実行環境の `TZ` の誤りを timeform のエラーとする場合、既定コンテキストを作るすべての呼び出し（`ctx` を省略した `parseTimeRange` なども含む）が throw するようになる。
- エラーにする場合は、「POSIX 書式らしい」という判定を `parsePosixTz` とは別に持つ必要がある（現在は読めなかった理由を区別していないため）。

### 5. 実行環境の TZ が POSIX 書式のときを「調べられる」とするか

- 今の TypeScript 実装は、`Intl` がある限り実行環境の時計を「調べられる」として照合している。実行環境が `TZ` を読めなかった場合でも、`Intl` の既定タイムゾーンが何らかのオフセット（bun なら UTC、node ならシステムの時計）を返すためである。したがって `TZ=UTC0` で `offset=+09:00,tz=` を渡すと、今の実装ですでに `context_local_offset_mismatch` になる（bun と node の両方で実測）。go の試作で起きた「照合なしの通過から `invalid_context` に変わる」動きは TypeScript では起きない。
- 試作で変わるのは照合対象である。今の実装と試作で、`now=2026-01-15T00:00Z` の `offset=<値>,tz=` を解決した結果は以下のとおり（macOS、システムは Asia/Tokyo）。

| `TZ` | 実行環境 | 今の実装で通る `offset` | 試作で通る `offset` | `new Date(0).getHours()` |
|---|---|---|---|---|
| `UTC0` | bun、node | `Z` | `Z` | 0 |
| `JST-9` | bun | `Z` | `+09:00` | 0 |
| `JST-9` | node | `+09:00` | `+09:00` | 9 |
| `XXX-01:30` | bun、node | `+09:00` | `+01:30` | 9 |
| `EST5EDT,M3.2.0,M11.1.0` | bun、node | `+09:00` | `-05:00` | 9 |

- 試作では、bun の `TZ=JST-9`、および両環境の `TZ=XXX-01:30` と規則付き形式において、timeform の既定の時計と `Date` の時計が食い違う。`formatTimestamp(0)` は `1970-01-01T09:00:00+09:00`（`TZ=JST-9`）を返すが、利用者が同じプロセスで `new Date(0).getHours()` を表示すると 0 になる。TypeScript から実行環境の `Date` の時計を差し替える手段はない。
- 実行環境の値を優先し、実行環境が読めなかったときだけ自前で読む方式も考えられるが、読めなかったことを判別する手がかりが弱い。bun は `resolvedOptions().timeZone` が `UTC` になるため `TZ` が UTC を表さないときに判別できるが、システムの時計になる場合は `TZ` 未設定時と区別できない。この方式は試作していない。
- ブラウザでは `process` がないため `TZ` は読まれず、今の動きのままである。Deno は `--allow-env` がないと読み取り時に throw するため、本線では `try` で囲み、読めなければ今の動きにする必要がある。

## 確かめられなかったこと

- POSIX の TZ の節は Web 取得ツールを通して読んだ（引用は 1 回 125 文字までの断片）ため、全文を逐語では確認していない。ページを手元へ取得する操作は auto mode の classifier に止められた。
- 「参照実装（tz データベースの tzcode）が `EST5EDT,J180/1,J180/2` を通年の夏時間にする」という点は rs の記録を引いたのみで、自前では検証していない。macOS の libc に含まれる tzcode の版も確認していない。
- python3 の `zoneinfo` との照合はしていない。
- ブラウザ実機では試していない（bun と node で `process` を削除して代替した）。Cloudflare Workers などの他の実行環境や Windows も試していない。
- Linux での所要時間は測定していない。また、node の Linux container は 26.15.0 であり、macOS の 26.13.1 と版が違う。
- 実行環境の値を優先し、読めなかったときだけ自前で読む方式は試作していない。
- 段階 A で POSIX 書式を先に読む構成の所要時間と bundle は測定していない。
- std と dst の長さ上限（`TZNAME_MAX`）は扱っていない。

## 試作の置き場と再現の手順

一時置き場（`tmp.local/<セッション id>/` 配下の `mktemp -d` ディレクトリ。10 日で消える）に以下を配置した。

- `base/`: 今の実装の写し（比較用）
- `proto-a/`: 段階 A
- `proto-b/`: 段階 B（名前を先に引く）
- `proto-b-pf/`: 段階 B で POSIX 書式を先に読む構成
- `probe/`: 実行環境の `TZ` の読め方を調べるスクリプト（`probe.mjs`、`run.sh`、`tokyo.sh`、`notz.sh`）
- `xcheck/`: 規則の計算の照合（`gen.ts`、`libc.py`、`cmp.sh`、`detail.sh`、`names.ts`）
- `bench/`: 所要時間（`bench.mjs`）と実行環境の `TZ` での照合（`tzenv.mjs`）
- `bundle/`: bundle の大きさ

各写しには本リポジトリの `src/`、`test/`、`package.json`、`tsconfig.json`、`bunfig.toml`、`node_modules/valibot` をコピーし、型検査用に `node_modules` の残り（`typescript`、`@types` など）へ symlink を張った。

```sh
# テスト (各写しの中で)
bun test
./node_modules/typescript/bin/tsc --noEmit -p .

# bundle の大きさ (<dir> は base、proto-a など)
echo "export { parseTimeRange } from '<dir>/src/index.ts'" > e.ts
bun build --minify --format=esm --target=browser e.ts > o.js && wc -c < o.js && gzip -9c o.js | wc -c

# 所要時間
TZ=JST-9 bun bench/bench.mjs <dir>/src/index.ts
TZ=JST-9 node bench/bench.mjs <dir>/src/index.ts

# 実行環境の TZ の読め方
TZ='JST-9' bun probe/probe.mjs
docker run --rm -v <probe>:/p:ro oven/bun:1.4.4 /p/run.sh bun
docker run --rm -v <probe>:/p:ro node:26-slim /p/run.sh node
```

### POSIX 書式を読む関数と、ある時点のオフセットを求める関数（段階 B の `posix-tz.ts`）

```ts
import { daysInMonth, fromLocal } from './calendar.ts'

// 切り替えの日と、その日の時刻 (秒、切り替える前の時計での時刻)。
// kind が 'M' なら m 月の第 w 週の曜日 d (w が 5 なら最後の週)、'J' なら閏日を数えない n 日目 (1〜365)、'n' なら閏日を数える n 日目 (0〜365)
type Rule = { readonly kind: 'M' | 'J' | 'n'; readonly n: number; readonly w: number; readonly d: number; readonly time: number }

// オフセットは東を正にした秒 (POSIX の書式は西を正に書く)
export type PosixTz = { readonly std: number; readonly dst?: { readonly off: number; readonly start: Rule; readonly end: Rule } }

const NAME = /<[A-Za-z0-9+-]{3,}>|[A-Za-z]{3,}/y
const OFFSET = /([+-]?)(\d{1,2})(?::(\d\d)(?::(\d\d))?)?/y
const TIME = /([+-]?)(\d{1,3})(?::(\d\d)(?::(\d\d))?)?/y
const DATE = /J(\d{1,3})|M(\d{1,2})\.(\d)\.(\d)|(\d{1,3})/y

// POSIX の書式として読めなければ undefined
export function parsePosixTz(s: string): PosixTz | undefined {
  let pos = 0
  const take = (re: RegExp): RegExpExecArray | undefined => {
    re.lastIndex = pos
    const m = re.exec(s)
    if (m === null) return undefined
    pos = re.lastIndex
    return m
  }
  // hh[:mm[:ss]] を、書かれた符号のまま秒にする。時は max まで、分と秒は 59 まで
  const clock = (re: RegExp, max: number): number | undefined => {
    const m = take(re)
    if (m === undefined) return undefined
    const h = Number(m[2])
    const mi = Number(m[3] ?? '0')
    const se = Number(m[4] ?? '0')
    if (h > max || mi > 59 || se > 59) return undefined
    const v = h * 3600 + mi * 60 + se
    return m[1] === '-' ? -v : v
  }
  // オフセットは西が正なので符号を反転する。timeform のオフセットの範囲 (±23:59:59) を超えるもの (24 時) は読まない
  const offset = (): number | undefined => {
    const v = clock(OFFSET, 24)
    return v === undefined || Math.abs(v) >= 86400 ? undefined : -v || 0
  }
  const rule = (): Rule | undefined => {
    const m = take(DATE)
    if (m === undefined) return undefined
    let time = 7200 // 時刻を書かなければ 02:00:00
    if (s[pos] === '/') {
      pos++
      const t = clock(TIME, 167)
      if (t === undefined) return undefined
      time = t
    }
    if (m[1] !== undefined) {
      const n = Number(m[1])
      return n >= 1 && n <= 365 ? { kind: 'J', n, w: 0, d: 0, time } : undefined
    }
    if (m[2] !== undefined) {
      const n = Number(m[2])
      const w = Number(m[3])
      const d = Number(m[4])
      return n >= 1 && n <= 12 && w >= 1 && w <= 5 && d <= 6 ? { kind: 'M', n, w, d, time } : undefined
    }
    const n = Number(m[5])
    return n <= 365 ? { kind: 'n', n, w: 0, d: 0, time } : undefined
  }

  if (take(NAME) === undefined) return undefined
  const std = offset()
  if (std === undefined) return undefined
  if (pos === s.length) return { std }
  if (take(NAME) === undefined) return undefined
  // dst のオフセットを書かなければ、標準時の 1 時間先
  const off = s[pos] === ',' ? std + 3600 : offset()
  if (off === undefined || Math.abs(off) >= 86400 || s[pos] !== ',') return undefined
  pos++
  const start = rule()
  if (start === undefined || s[pos] !== ',') return undefined
  pos++
  const end = rule()
  if (end === undefined || pos !== s.length) return undefined
  return { std, dst: { off, start, end } }
}

// 年 y の規則 r で切り替わる時点 (epoch ms)。時刻は、切り替える前のオフセット before (秒) での時刻
function transition(r: Rule, y: number, before: number): number {
  if (r.kind === 'n') return fromLocal(y, 0, 1 + r.n, 0, 0, r.time, 0, before)
  if (r.kind === 'J') return fromLocal(y, 0, r.n + (r.n >= 60 && daysInMonth(y, 1) === 29 ? 1 : 0), 0, 0, r.time, 0, before)
  // m 月 1 日の曜日から最初の d 曜日を求め、第 w 週へ進める。月を超えたら最後の週 (w が 5 の時だけ起きる)
  const dow = new Date(fromLocal(y, r.n - 1, 1, 0, 0, 0, 0, 0)).getUTCDay()
  const date = 1 + ((r.d - dow + 7) % 7) + (r.w - 1) * 7
  return fromLocal(y, r.n - 1, date > daysInMonth(y, r.n - 1) ? date - 7 : date, 0, 0, r.time, 0, before)
}

// 時点 t (epoch ms) のオフセット (秒)。t の UTC での年の前後を含む 4 年分の切り替わりのうち、t 以前で最後のものの後の時計にする。
// 時点で比べるので、UTC の年の境目をまたぐ切り替えと、1 年中夏時間の形 (ある年の終わりと次の年の始まりが同じ時点) も同じ手順で扱える。
// 同じ時点の切り替えは、後の年と、同じ年なら終わりを優先する
export function posixOffsetAt(p: PosixTz, t: number): number {
  const dst = p.dst
  if (dst === undefined) return p.std
  const y = new Date(t).getUTCFullYear()
  let last = Number.NEGATIVE_INFINITY
  let off = p.std
  for (let k = y - 2; k <= y + 1; k++) {
    const a = transition(dst.start, k, p.std)
    const b = transition(dst.end, k, dst.off)
    if (a <= t && a >= last) {
      last = a
      off = dst.off
    }
    if (b <= t && b >= last) {
      last = b
      off = p.std
    }
  }
  return off
}
```

段階 A の `parsePosixTz` は、正規表現 1 つで夏時間のない形式だけを読み、固定オフセット（秒）を返す。

```ts
const FORM = /^(?:<[A-Za-z0-9+-]{3,}>|[A-Za-z]{3,})([+-]?)(\d{1,2})(?::(\d\d)(?::(\d\d))?)?$/

export function parsePosixTz(s: string): number | undefined {
  const m = FORM.exec(s)
  if (m === null) return undefined
  const h = Number(m[2])
  const mi = Number(m[3] ?? '0')
  const se = Number(m[4] ?? '0')
  if (h > 23 || mi > 59 || se > 59) return undefined
  const v = h * 3600 + mi * 60 + se
  return m[1] === '-' ? v : -v || 0
}
```

### 受ける箇所（段階 B の `offset.ts` に追加した部分）

```ts
// 実行環境の環境変数 TZ が POSIX の書式で、タイムゾーン名としては引けない場合の、その規則。TZ を読めない実行環境 (process が無い) では undefined
function envPosixTz(): PosixTz | undefined {
  const tz = typeof process === 'undefined' ? undefined : process.env['TZ']
  if (tz === undefined) return undefined
  const p = parsePosixTz(tz)
  return p === undefined || zoneOffsetAt(tz, 0) !== undefined ? undefined : p
}

// 実行環境の時計 (呼んだ時点の環境変数 TZ で決まる) の、時点 t のローカルオフセット (秒) を返す関数
export function localClock(): (t: number) => number {
  const p = envPosixTz()
  return p === undefined ? (t) => -new Date(t).getTimezoneOffset() * 60 || 0 : (t) => posixOffsetAt(p, t)
}

export function localOffset(): number {
  return localClock()(Date.now())
}

// tz (undefined なら実行環境の時計) の時点 t のオフセット (秒)。名前を先に引き、引けなければ POSIX の書式として読む。どちらでもなければ undefined
export function clockOffsetAt(tz: string | undefined, t: number): number | undefined {
  const env = tz === undefined ? envPosixTz() : undefined
  if (env !== undefined) return posixOffsetAt(env, t)
  const zone = zoneOffsetAt(tz, t)
  if (zone !== undefined || tz === undefined) return zone
  const p = parsePosixTz(tz)
  return p === undefined ? undefined : posixOffsetAt(p, t)
}
```

POSIX 書式を先に読む構成（`proto-b-pf/`）では、`envPosixTz` が `zoneOffsetAt` を呼ばずに `parsePosixTz(tz)` を返し、`clockOffsetAt` は次の 2 行になる。

```ts
  const p = tz === undefined ? envPosixTz() : parsePosixTz(tz)
  return p === undefined ? zoneOffsetAt(tz, t) : posixOffsetAt(p, t)
```
