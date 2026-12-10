# POSIX の TZ の書式を時計の指定として受ける試作 (ts)

調査日: 2026-12-10。仕様のリポの `docs/issue/2026-12-10-posix-tz-format.md` で、POSIX の TZ の書式 (`JST-9`、`EST5EDT,M3.2.0,M11.1.0` など) を、tz を単体で受ける所 (コンテキスト文字列と Context の `tz`、実行環境の環境変数 `TZ`) で受ける方向が決まった。その材料として、この実装で試作し、費用と成り立ち方を確かめた。本線には入れていない (`src/`、`test/` は変えていない)。

## 結論

- 段階 A (夏時間の無い形だけ) は小さい。テスト以外のコードが 28 行増え、`parseTimeRange` だけの bundle は minify 後で 576 byte (gzip 後 173 byte) 増える。既存のテストはすべて通る
- 段階 B (規則つきの形も) は、テスト以外のコードが 113 行増え、`parseTimeRange` だけの bundle は minify 後で 2,166 byte (gzip 後 789 byte) 増える。既存の bundle の検査の上限 (20,199 byte) を超える。規則の計算は自前で持つ (go のように標準の手段へ任せる道が JS には無い)
- 規則の計算は、ある時点の UTC の年の前後を含む 4 年分の切り替わりを時点で比べる形にした。macOS の libc とは、libc が受ける規則のすべてで 1970 年以降が一致した。glibc と musl とは、UTC の年の境目をまたぐ切り替えと 1 年中夏時間の形の年の初めで割れる (glibc と musl の側が go と同じ結果)
- 実行環境の `TZ` を自分で読んで既定の時計にする形は成り立つ。ただし、それをすると timeform の時計と実行環境の `Date` や `Intl` の時計が食い違う場面が増える。bun は `TZ=JST-9` を UTC として動き、bun と node のどちらも `TZ=XXX-01:30` や規則つきの形をシステムの時計として動く。timeform だけが POSIX どおりのオフセットを使うことになる
- Deno は、`--allow-env` 無しで `process.env.TZ` を読むと `NotCapable` を throw する。試作はこれを捕まえていないので、Deno では `resolveContext()` が既定のままでも throw する。本線に入れるなら読み取りを try で囲む必要があり、対話の実行では環境変数を読む許可を利用者に尋ねる prompt が出る
- いちばんの論点は、名前と POSIX の書式の読み分けの順 (仕様の issue の 1)。結果は今の tz のデータベースの範囲では変わらないが、費用が大きく変わる。名前を先に引くと、POSIX の書式の値のたびに `Intl` の失敗 (node で約 17 µs) を払い、実行環境の `TZ` が POSIX の書式だと既定のコンテキストを作るたびにそれを払う (node で 153 ns から 18.8 µs)。POSIX の書式を先に読めば 0.2 µs 前後で済む

## 試作の形

- 新しいモジュール `posix-tz.ts` に、POSIX の書式を読む `parsePosixTz` と、ある時点のオフセットを求める `posixOffsetAt` を置いた (段階 A は `parsePosixTz` が固定のオフセットを返すだけ)
- `offset.ts` の `zoneOffsetAt` (タイムゾーン名を `Intl` で引く) の外側に `clockOffsetAt` を置き、名前を先に引いて、引けなければ POSIX の書式として読む。`context.ts` は `zoneOffsetAt` の代わりに `clockOffsetAt` を呼ぶ。照合で食い違った時の理由コードはタイムゾーン名と同じ `context_tz_name_mismatch`
- 実行環境の時計は `localClock()` にまとめた。環境変数 `TZ` が POSIX の書式で、タイムゾーン名として引けなければ、自分で読んだ規則を使い、それ以外は今までどおり `getTimezoneOffset()` を使う。`localOffset()` (既定の時計と、`formatTimestamp` で offset を省いた時) と `hasLocalOffsetChange` がこれを使う。`tz` が null で `offset` に値がある時の照合も、`TZ` が POSIX の書式ならその規則で照合する
- 受ける形は POSIX.1-2024 (Issue 8) の範囲に絞った。std と dst は 3 文字以上 (`<...>` の中は英数字と `+` `-`)、オフセットの時は 0〜24、切り替わりの時刻の時は -167〜167 で符号つき、時刻を省けば 02:00:00。timeform のオフセットの範囲 (±23:59:59) を超えるもの (時が 24) は読まない。規則の無い夏時間の形 (`EST5EDT`)、先頭の `:`、`;` の区切りも読まない。読めない値は今までどおり調べられない名前になる
- 決まり (BigInt を使わない、class を足さない、最上位に関数呼び出しを置かない、`as`、`any`、`!` を使わない) は守った。最上位に置いたのは正規表現のリテラルだけ

## 実測

### 増えたコードの行数

コメントと空行を除いた行数。

| | src | test |
|---|---|---|
| 今の実装 | 1,729 | 1,736 |
| 段階 A | 1,757 (+28) | 1,774 (+38) |
| 段階 B | 1,842 (+113) | 1,916 (+180) |

段階 B の内訳は `posix-tz.ts` が 95 行、`offset.ts` が +16 行、`local.ts` が +2 行。

### bundle の大きさ

`bun build --minify --format=esm --target=browser` (bun 1.4.4) の出力の byte 数と、それを `gzip -9` にかけた byte 数。括弧の中は今の実装との差。「B、POSIX が先」は、段階 B の読み分けの順を逆にした (POSIX の書式を先に読み、読めなければ名前を引く) 形。

| export | 今の実装 | 段階 A | 段階 B | B、POSIX が先 |
|---|---|---|---|---|
| `parseTimeRange` | 18,362 / 6,672 | 18,938 (+576) / 6,845 (+173) | 20,528 (+2,166) / 7,461 (+789) | 20,394 (+2,032) / 7,423 (+751) |
| `resolveContext` | 17,562 / 6,410 | 18,138 (+576) / 6,578 (+168) | 19,728 (+2,166) / 7,198 (+788) | 19,595 (+2,033) / 7,164 (+754) |
| `formatTimestamp` | 1,725 / 874 | 2,837 (+1,112) / 1,317 (+443) | 4,604 (+2,879) / 2,050 (+1,176) | 3,887 (+2,162) / 1,744 (+870) |
| 全部 | 37,198 / 12,705 | 37,727 (+529) / 12,877 (+172) | 39,317 (+2,119) / 13,489 (+784) | 39,183 (+1,985) / 13,458 (+753) |

`formatTimestamp` は、offset を省いた時に実行環境の時計を使うので、`TZ` を読むコードと POSIX の書式を読むコードが入る。名前を先に引く形では、`TZ` がタイムゾーン名かを確かめるために `Intl` でオフセットを引くコード (`zoneOffsetAt`) も入る。今の実装の 2.7 倍 (POSIX が先なら 2.3 倍) になる。

### 所要時間

`resolveContext` を 1 回呼ぶ時間 (ns)。100 ms 以上回した 5 回の中央値。macOS (arm64)、bun 1.4.4 と node 26.13.1 の順に「bun / node」で書く。実行環境の `TZ` は未設定 (システムは Asia/Tokyo)。揺れは ±10% 程度。

| Context | 今の実装 | 段階 A | 段階 B | B、POSIX が先 |
|---|---|---|---|---|
| `tz: 'JST-9'` | 1,415 / 19,072 (誤り) | 927 / 17,200 | 999 / 16,996 | 163 / 191 |
| `tz: 'JST-9', offset: '+09:00'` | 981 / 16,947 | 1,054 / 17,202 | 1,136 / 17,267 | 260 / 262 |
| `tz: 'EST5EDT,M3.2.0,M11.1.0'` | 1,537 / 19,606 (誤り) | 1,532 / 19,895 (誤り) | 2,833 / 21,635 | 1,980 / 3,891 |
| `tz: 'Asia/Tokyo'` | 25,822 / 40,579 | 26,620 / 40,350 | 25,519 / 40,661 | 25,271 / 40,927 |
| `tz: '+09:00'` | 147 / 177 | 138 / 164 | 147 / 163 | 138 / 160 |
| 省略 | 127 / 153 | 136 / 327 | 137 / 328 | 135 / 327 |

実行環境の `TZ` を変えた時の、省略の場合。

| `TZ` | 今の実装 | 段階 A | 段階 B | B、POSIX が先 |
|---|---|---|---|---|
| `Asia/Tokyo` | 126 / 149 | 148 / 349 | 200 / 396 | 194 / 411 |
| `JST-9` | 116 / 153 | 1,041 / 18,754 | 1,129 / 18,813 | 219 / 415 |

- POSIX の書式の `tz` は、名前を先に引くと、時間の大半が `Intl` で名前を引いて失敗する分になる (bun で約 1 µs、node で約 17 µs)。今の実装でも、調べられない名前として同じ失敗を払っている
- POSIX の書式を読む分そのものは、夏時間の無い形で 0.2 µs 前後、規則つきの形で bun 1.9 µs、node 3.8 µs (4 年分の切り替わりを `Date` で求めるため)
- 省略の場合、node は `process.env.TZ` を読むだけで約 170 ns 増える (bun はほぼ増えない)。`TZ=JST-9` で名前を先に引く形は、作るたびに `Intl` の失敗を払う。キャッシュは入れていない
- Linux では測っていない

### 実行環境の TZ が POSIX の書式の時に読める値

`process.env.TZ` は、どの実行環境でも設定したとおりの文字列が読めた。下の表は `new Date().getTimezoneOffset()` から求めたオフセット (分、東が正) と、`Intl.DateTimeFormat().resolvedOptions().timeZone` の値。システムの時計は、macOS では Asia/Tokyo、Linux の container では `/etc/localtime` を Asia/Tokyo に向けて区別した。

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

- 確かめた実行環境は、macOS の bun 1.4.4 と node 26.13.1、Linux (arm64) の container の `oven/bun:1.4.4` と `node:26-slim` (node 26.15.0)。表の値は macOS と Linux で同じだった
- `Intl.DateTimeFormat` に `timeZone` として渡すと、`EST5EDT` と `GMT0` などのタイムゾーン名でもある値を除いて、どの POSIX の書式も bun と node の両方で RangeError になる。先頭に `:` を付けた `:Europe/Berlin` も RangeError (実行環境の `TZ` としては読まれるのに)
- `Intl` の既定のタイムゾーンのオフセット (`timeZone` を指定しない `formatToParts`) は、どの場合も `getTimezoneOffset()` と同じ値だった。node が `JST-9` を読んだ時も、名前は `undefined` だがオフセットは +540 で返る
- container から `/usr/share/zoneinfo` と `/etc/localtime` を消しても、`Europe/Berlin` などの名前は bun と node の両方で引けた (ICU がデータを持っている)。この状態では `TZ=EST5EDT,M3.2.0,M11.1.0` が bun と node の両方で America/New_York として読まれた (冬 -300、夏 -240)
- Deno 2.9.8 (macOS) は node と同じく `TZ=JST-9` を +540、名前 `undefined` として読む。`--allow-env` 無しで `process.env.TZ` を読むと `NotCapable` を throw する
- ブラウザの代わりに、bun と node で `globalThis.process` を消して試作の bundle を読み込んだ。`TZ` は読まれず、今までどおり `getTimezoneOffset()` の値になった

### 規則の計算の照合

規則の計算 (`posixOffsetAt`) を、次の 17 個の値で各実装と比べた。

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

- macOS の libc: python3 の `time.tzset()` と `time.localtime().tm_gmtoff` で、1901、1950、1969、1970、2000、2025〜2028、2037、2100 の各年の前後 2 日を含む 15 分おき (1970 年以降で 4,820,928 点) を比べた
- glibc 2.41 (`node:26-slim`) と musl (Alpine 3.22): 試作の結果でオフセットが変わる前後の 662 点を、それぞれの `date` で比べた

| 値の種類 | macOS の libc | glibc | musl |
|---|---|---|---|
| 夏時間の無い形、北半球と南半球の `Mm.w.d`、`Jn`、`n`、30 分の夏時間、負の夏時間 (`IST-1GMT0`) | 1970 年以降は一致 | 1970 年以降は一致 | すべての年で一致 |
| 1970 年より前 | 規則を使わず標準時 | 規則を使わず標準時 | 一致 |
| 負の切り替わりの時刻 (`M3.2.0/-1`) | 値ごと読まずに UTC | 1970 年以降は一致 | 一致 |
| 24 時を超える時刻 (`M11.1.0/26`) | 1970 年以降は一致 (`UTC0XXX,M3.2.0/1,M11.1.0/26` で別に確かめた) | 1970 年以降は一致 | 一致 |
| UTC の年の境目をまたぐ切り替え (`XXX-9YYY,J1/1,J200` の 12-31T16:00Z から 8 時間) | 一致 | 標準時 (+09:00) | 標準時 (+09:00) |
| 1 年中夏時間 (`EST5EDT,0/0,J365/25` の年の初めの 5 時間) | 一致 (1970-01-01 の 5 時間だけ標準時) | 標準時 | 標準時 |
| 切り替わりが年をまたいで重なる値 (時刻が 100 時以上や `0/-24,365/24`) | 値ごと読まずに UTC | 割れる | 割れる |

UTC の年の境目をまたぐ切り替えと 1 年中夏時間の年の初めでは、glibc と musl が go の標準ライブラリと同じ結果を返し、試作と macOS の libc は POSIX の文から手で求めた値 (1 年中夏時間の形は POSIX の例そのもの) を返す。

仕様の issue に rs が記録した 2 つの値も試した。

| 値 | 試作 | macOS の libc | rs の記録 |
|---|---|---|---|
| `EST5EDT,J180/1,J180/2` (開始と終了が同じ時点) | 通年の標準時 | 通年の標準時 | rs と参照実装は通年の夏時間、tz-rs は通年の標準時 |
| `EST5EDT,0/0,365/1` | うるう年の 12-31T05:00Z から翌年の 1-1T05:00Z までだけ標準時、ほかは夏時間 | 試作と同じ | rs と参照実装は切り替えの無い年に前の状態が続く |

試作は、同じ時点の切り替えを「後の年を優先し、同じ年なら終了を優先する」としている。そのため、開始と終了が同じ時点だと終了が勝って通年の標準時になる。

### 名前と POSIX の書式の両方として読める値

macOS の `/usr/share/zoneinfo` のファイル名、`node:26-slim` の `tzdata.zi` の Zone と Link の名前、`Intl.supportedValuesOf('timeZone')` を合わせた 604 個の名前のうち、試作の `parsePosixTz` が読めるのは `GMT0`、`GMT+0`、`GMT-0` の 3 つだけで、どれも名前としても POSIX の書式としても +00:00 になった。規則の無い夏時間の名前 (`EST5EDT`、`CST6CDT`、`MST7MDT`、`PST8PDT`) は、試作が POSIX の書式として読まないので当たらない。

## 既存のテスト

写しの中で `bun test` を通した。

- 段階 A: 840 件がそのまま通り、POSIX の書式のテスト 23 件を足して 863 件が通る
- 段階 B: POSIX の書式のテスト 53 件を足して 890 件が通り、3 件が落ちる。動きを意図して変えたためで、テストは書き換えていない
  - fixture の `ctx-posix-tz-ignored` (`offset=+00:00,tz=EST5EDT,M3.2.0,M11.1.0` が時計として読まれて照合され、`invalid_context` になる)
  - `test/context.test.ts` の `tz=EST5EDT,M3.2.0,M11.1.0` が `context_tz_without_offset` になること (作成時点のオフセットが決まるようになった)
  - `test/bundle.test.ts` の `parseTimeRange` の上限 (20,199 byte に対して 20,528 byte)

足したテストは、夏時間の切り替えの前後 (北半球で 3 月と 11 月、最後の日曜の `M3.5.0`)、南半球 (start が end より後)、`<...>` の名前、秒まであるオフセット、`Jn` と `n` の閏日の扱い、負の時刻と 24 時を超える時刻、UTC の年の境目をまたぐ切り替え、1 年中夏時間、1970 年より前と年 1、形の誤り 27 種、Context とコンテキスト文字列の `tz`、実行環境の `TZ` (既定の時計、`formatTimestamp`、`hasLocalOffsetChange`、`tz` が null の照合)。段階 B のテストは Linux の container (`oven/bun:1.4.4`) でも 53 件が通った。

## 仕様の issue の「決める必要がある点」への事実

### 1. 読み分けの順

- POSIX.1-2024 の TZ の節は、3 つ目の形を「最初の文字が `:` でなく、値が 2 つ目の形の構文に合わない場合」としている ("If TZ is of the third format (that is, if the first character is not a <colon> and the value does not match the syntax ...")。POSIX の書式が先。POSIX.1-2017 (Issue 7) には地名の形が無く、`:` で始まる形と POSIX の書式の 2 つだけ
- 今の tz のデータベースの範囲では、規則の無い夏時間の形を受けない限り、どちらの順でも結果は同じ (両方として読める名前は `GMT0`、`GMT+0`、`GMT-0` だけで、どちらでも +00:00)
- TypeScript では費用が変わる。名前を先に引くと、POSIX の書式の値のたびに `Intl` の失敗を払う (bun 約 1 µs、node 約 17 µs)。実行環境の `TZ` が POSIX の書式だと、既定のコンテキストを作るたびにこれを払う (node で 153 ns → 18.8 µs)。POSIX の書式を先に読むと、夏時間の無い形で 0.2 µs 前後になる
- bundle も変わる。名前を先に引くと、実行環境の `TZ` が名前かを確かめるために `Intl` を使うコードが `formatTimestamp` に入る (4,604 byte と 3,887 byte)
- 利用者が書くコードはどちらの順でも変わらない

### 2. 受ける形の範囲

- オフセットの時: POSIX は 0〜24。timeform のオフセットは ±23:59:59 までなので、時が 24 のオフセットは timeform の値として表せない。node は `TZ=XXX-24` を +24:00、`TZ=XXX-25` を +25:00 として読む (bun は UTC)
- 切り替わりの時刻: POSIX.1-2024 は時を 0〜167 とし、`-` で前の日へ数える。POSIX.1-2017 は符号を認めず、時の範囲はオフセットと同じ。macOS の libc は負の時刻を含む値を丸ごと読まずに UTC にし、glibc と musl は読む。24 時を超える時刻は 3 つとも読む
- 実行環境が自分で読む範囲は狭い。node が読むのは時だけの形 (`JST-9`、`XXX+3`) で、分まで書いた形 (`IST-5:30`)、`<...>` の名前、規則つきの形はシステムの時計になる。bun はどれも読まない
- 先頭の `:` は、実行環境の `TZ` としては bun と node の両方が名前として読む (`:Europe/Berlin` は Europe/Berlin)。`Intl` に `timeZone` として渡すと RangeError。試作は `tz` の値としては読まず (調べられない名前)、実行環境の `TZ` の場合は実行環境に任せる (今の実装と同じ)
- std と dst の長さの上限 (`TZNAME_MAX`) は試作では検査していない

### 3. 規則の計算が実装で違う時点

- TypeScript には POSIX の規則を計算する標準の手段が無い (`Intl` は RangeError)。計算は自前で持つので、どの結果を正とするかは実装の選び方で決まる
- 試作は、t の UTC の年の前後を含む 4 年分 (前の 2 年と次の 1 年) の切り替わりを時点で並べ、t 以前で最後のものに従う。この形だと、UTC の年の境目をまたぐ切り替えと 1 年中夏時間の形が特別な扱い無しに POSIX の文どおりになり、1970 年より前も同じ式で計算する (年 1 まで)
- 照合の結果は上の「規則の計算の照合」のとおり。試作と macOS の libc は、go の標準ライブラリと POSIX が違う 3 つの時点のうち、年の境目と 1 年中夏時間の 2 つで POSIX の側、glibc と musl は go の側。1970 年より前は、macOS の libc と glibc が規則を使わず、musl と試作は使う
- 開始と終了が同じ時点の値 (`EST5EDT,J180/1,J180/2`) は、試作と macOS の libc が通年の標準時、rs の記録では rs と参照実装が通年の夏時間。同じ時点の切り替えの優先を変えれば試作も夏時間にできる (1 行の比較の変更)

### 4. POSIX の書式らしいのに誤っている値

- 試作は調べられない名前として扱う。`offset` が無ければ `context_tz_without_offset`、あれば照合せずにその `offset` を使う。今の実装とまったく同じ動き
- 実行環境の `TZ` では、`JST-9JDT` や `JST-25` は bun と node の両方でシステムの時計か UTC になる (エラーにはならない)。試作の既定の時計もそれに従う (`getTimezoneOffset()`)。実行環境の `TZ` の誤りを timeform のエラーにするなら、既定のコンテキストを作るすべての呼び出し (`ctx` を省いた `parseTimeRange` なども) が throw するようになる
- エラーにする場合、「POSIX の書式らしい」の判定を `parsePosixTz` とは別に持つ必要がある (読めなかった理由を区別していないため)

### 5. 実行環境の TZ が POSIX の書式の時を「調べられる」とするか

- 今の TypeScript の実装は、`Intl` がある限り実行環境の時計を「調べられる」として照合している。`Intl` の既定のタイムゾーンは、実行環境が `TZ` を読めなかった時も何かのオフセット (bun なら UTC、node ならシステムの時計) を返すため。そのため `TZ=UTC0` で `offset=+09:00,tz=` は、今の実装ですでに `context_local_offset_mismatch` になる (bun と node の両方で実測)。go の試作で起きた「照合なしの通過から `invalid_context` に変わる」は TypeScript では起きない
- 試作で変わるのは、何と照合するか。今の実装と試作で、`now=2026-01-15T00:00Z` の `offset=<値>,tz=` を解決した結果 (macOS、システムは Asia/Tokyo):

| `TZ` | 実行環境 | 今の実装で通る `offset` | 試作で通る `offset` | `new Date(0).getHours()` |
|---|---|---|---|---|
| `UTC0` | bun、node | `Z` | `Z` | 0 |
| `JST-9` | bun | `Z` | `+09:00` | 0 |
| `JST-9` | node | `+09:00` | `+09:00` | 9 |
| `XXX-01:30` | bun、node | `+09:00` | `+01:30` | 9 |
| `EST5EDT,M3.2.0,M11.1.0` | bun、node | `+09:00` | `-05:00` | 9 |

- 試作では、bun の `TZ=JST-9`、両方の `TZ=XXX-01:30` と規則つきの形で、timeform の既定の時計と `Date` の時計が食い違う。`formatTimestamp(0)` は `1970-01-01T09:00:00+09:00` (`TZ=JST-9`) を返すが、利用者が同じプロセスで `new Date(0).getHours()` を表示すると 0 になる。TypeScript から実行環境の `Date` の時計を差し替える手段は無い
- 実行環境の値を優先し、実行環境が読めなかった時だけ自分で読む形も考えられるが、読めなかったことを見分ける手がかりが弱い。bun は `resolvedOptions().timeZone` が `UTC` になるので `TZ` が UTC を表さない時に見分けられる。システムの時計になる場合は `TZ` を設定しない時と区別できない。この形は試作していない
- ブラウザでは `process` が無いので `TZ` は読まれず、今の動きのまま。Deno は `--allow-env` が無いと読み取りで throw するので、本線では try で囲み、読めなければ今の動きにする必要がある

## 試作の置き場と再現の手順

一時置き場 (`tmp.local/<セッション id>/` の下の `mktemp -d` のディレクトリ。10 日で消える) に次を置いた。

- `base/`: 今の実装の写し (比較用)
- `proto-a/`: 段階 A
- `proto-b/`: 段階 B (名前を先に引く)
- `proto-b-pf/`: 段階 B で、POSIX の書式を先に読む形
- `probe/`: 実行環境の `TZ` の読め方を調べるスクリプト (`probe.mjs`、`run.sh`、`tokyo.sh`、`notz.sh`)
- `xcheck/`: 規則の計算の照合 (`gen.ts`、`libc.py`、`cmp.sh`、`detail.sh`、`names.ts`)
- `bench/`: 所要時間 (`bench.mjs`) と、実行環境の `TZ` での照合 (`tzenv.mjs`)
- `bundle/`: bundle の大きさ

各写しは、このリポの `src/`、`test/`、`package.json`、`tsconfig.json`、`bunfig.toml`、`node_modules/valibot` を写し、型の検査のために `node_modules` の残り (`typescript`、`@types` など) へ symlink を張ったもの。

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

### POSIX の書式を読む関数と、ある時点のオフセットを求める関数 (段階 B の `posix-tz.ts`)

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

段階 A の `parsePosixTz` は、正規表現 1 つで夏時間の無い形だけを読み、固定のオフセット (秒) を返す。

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

### 受ける所 (段階 B の `offset.ts` に足した部分)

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

POSIX の書式を先に読む形 (`proto-b-pf/`) は、`envPosixTz` が `zoneOffsetAt` を呼ばずに `parsePosixTz(tz)` を返し、`clockOffsetAt` が次の 2 行になる。

```ts
  const p = tz === undefined ? envPosixTz() : parsePosixTz(tz)
  return p === undefined ? zoneOffsetAt(tz, t) : posixOffsetAt(p, t)
```

## 確かめられなかったこと

- POSIX の TZ の節は、Web の取得の道具を通して読んだ (引用は 1 回 125 文字までの断片)。全文を逐語では確かめていない。ページを手元へ取得する操作は auto mode の classifier に止められた
- 「参照実装 (tz のデータベースの tzcode) が `EST5EDT,J180/1,J180/2` を通年の夏時間にする」は rs の記録を引いただけで、自分では確かめていない。macOS の libc の tzcode の版も確かめていない
- python3 の `zoneinfo` との照合はしていない
- ブラウザの実機では試していない (bun と node で `process` を消して代わりにした)。Cloudflare Workers などの他の実行環境、Windows も試していない
- Linux での所要時間は測っていない。node の Linux の container は 26.15.0 で、macOS の 26.13.1 と版が違う
- 実行環境の値を優先し、読めなかった時だけ自分で読む形は試作していない
- 段階 A で POSIX の書式を先に読む形の所要時間と bundle は測っていない
- std と dst の長さの上限 (`TZNAME_MAX`) は扱っていない
