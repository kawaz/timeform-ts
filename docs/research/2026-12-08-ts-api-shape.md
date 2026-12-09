# TypeScript の API の形 (コンテキスト、apply、解決時のオフセット)

## 概要

仕様に「起点を与えた演算の適用」(apply) と「解決時のオフセット」が入り、API の形は各実装が決めることになった。TS では、apply と解決時のオフセットを取り出す API を足すのに合わせて、コンテキストの形と bundle の分かれ方を見直す。この文書は比較の材料と統括 (timeform-ts のセッション) の推しで、決定ではない。決めるのは kawaz。

## 前提

- kawaz の意向: TS は bundle の大きさを気にする。date-fns のような、関数ごとに import できる named export が好ましい。apply は独立した関数だけでよい (「tsのバンドラー考えると基本その形で良いと思う」)。union と型ガード、overload を使ってよい。言語の文化として普通か、良し悪しも判断する
- 今の形は、何を 1 つ import してもほぼ全体 (約 36KB、gzip 約 13KB) が入る ([findings](../findings/2026-12-08-bundle-size-current-api.md))。core を直接呼べば、`formatDuration` 相当は約 3.8KB、`parseDuration` 相当は約 25KB
- Temporal は、秒まであるオフセット (`+09:18:59`) をタイムゾーンとして受け付けない (bun 1.4.4 と node 26 で `toZonedDateTimeISO('+09:18:59')` がエラーになることを確かめた)。timeform は秒まであるオフセットを扱うので、/temporal でも値と解決時のオフセットの pair (`ResolvedTimestamp`) を `Temporal.ZonedDateTime` では表せない

## 使い方の場面

| 場面 | 使うもの | 気にすること |
|---|---|---|
| A. 期間の表示だけ (UI の経過時間) | formatDuration | bundle に解釈系 (約 25KB) を入れたくない |
| B. 入力欄の文字列を 1 回だけ解釈 | parseTimestamp など 1 つ。コンテキストは既定 | 呼び方の短さ |
| C. CLI の `--since` / `--until` と再現用の書き出し | readContextEnv → コンテキスト → parseTimeRangeFromEnds、formatContextString | 同じコンテキストを何度も使う。now を固定する |
| D. ログの検索 (定義域つき) | コンテキスト (min / max) → parseTimeRange を何度も | コンテキストを 1 回だけ作る |
| E. 予定の計算 (月末、翌月 1 日の 09:00 など) | apply を続けて掛ける。オフセットを保つ | 演算で変わったオフセット (`+1M-08:00` の後の -08:00) を次に渡す |
| F. 入力に書かれたオフセットで表示し直す | `ResolvedTimestamp` ({ value, zone }) → formatTimestamp(value, zone) | value と zone を 1 回の解釈で得る |
| G. テスト | now を固定したコンテキスト、withNow | 書きやすさ |

## 論点 1: コンテキストの形

### 案 1-a (推し): メソッドを持たない値にし、操作はすべて named export の関数にする

```ts
const p = newParserContext({ now, offset: '+09:00', max: 'now' })   // メソッドを持たない値
parseTimeRange('1h..', p)            // 最後の引数は ParserContext | ParserContextInit | undefined
parseTimestamp('-1h')                // 省略すれば、呼び出しごとに既定のコンテキストを作る
parseTimestamp('-1h', { offset: 'Z' })
withNow(p, now)
```

- 良い面: 使う関数だけが bundle に入る (場面 A・B)。メソッドとショートハンドの 2 組を持たなくてよくなり、公開する名前が減る。date-fns と同じ使い方
- 悪い面: `p.` の補完で操作を探せない。最後の引数が union になる。`ParserContext` と `ParserContextInit` を実行時に見分けるため、`ParserContext` を branded type にする (`newParserContext` が作る値にだけ brand を付ける。下記)
- 見分け方: brand を版ごとに分ける (/ms と /temporal で違う `Symbol` のプロパティ)。`instanceof` で見分ける試作では、型を迂回して /temporal のコンテキストを /ms の関数に渡すと見分けを通り、BigInt の混在で TypeError になった。brand を版ごとに分ければ、別の版のコンテキストは init として読まれ、now の型の誤りとして TimeformError になる。class を使わない brand にすると、見分けのための class (約 250 バイト) も入らなくなる見込み (未確認)
- 実測 ([findings](../findings/2026-12-08-bundle-size-current-api.md) の「形ごとの比較」): コンテキストを作って繰り返し解釈する場面では、1-a (形 C) が 1-b (形 B) より約 1.5KB 小さい (B はコンテキストを作ると 12 個のメソッドが全部入る)。表示だけの場面は、どちらも約 6.5KB で同じ。速さの差は測定のばらつきに埋もれて区別できなかった

### 案 1-b: 今のとおりメソッドを持つ class

- 良い面: `p.parseTimestamp(s)` と書け、補完で探せる。Rust の形に近い
- 悪い面: コンテキストを作れば、使わないメソッドも全部 bundle に入る。メソッドとショートハンドの 2 組を保守する

### 軸

| 軸 | 1-a | 1-b |
|---|---|---|
| bundle (場面 A・B) | 使う関数だけ | コンテキストを使えば全メソッド |
| 公開する名前の数 | 関数 1 組 | メソッドとショートハンドの 2 組 |
| 補完での見つけやすさ | import の補完 | `p.` の補完 |
| TS の慣習 | date-fns、valibot と同じ | class を中心にしたライブラリと同じ |

## 論点 2: 解決時のオフセットを取り出す API

### 案 2-a (推し): 値と解決時のオフセットの pair を返す関数を、別の名前で足す

```ts
type ResolvedTimestamp = { value: EpochMs; zone: Offset }     // /temporal では value が Temporal.Instant
type ResolvedTimeRange = { since: ResolvedTimestamp | null; until: ResolvedTimestamp | null }

resolveTimestamp(s, ctx?): ResolvedTimestamp
resolveTimeRange(s, ctx?): ResolvedTimeRange
resolveTimeRangeFromEnds(since?, until?, ctx?): ResolvedTimeRange
// それぞれ Safe 版も
```

- 名前: `resolve` は、仕様の「解決時のオフセット」、fixture の `resolved_zone`、Rust の `resolve_*` と同じ語。値だけを返す `parse*` と並ぶ。`parseTimestampWithOffset` より短く、タイムゾーンあり版でも名前が合う
- 欄の名前は `zone`。基本版の値はオフセットの文字列 (`"+09:00"`) だが、タイムゾーンあり版ではタイムゾーン名 (`"Europe/Berlin"`) も入る。`offset` にすると、タイムゾーンあり版で中身と名前が合わなくなり、import を替えるだけで版を切り替えられなくなる
- 区間は、端点ごとに `ResolvedTimestamp` にする (fixture の `{ since, until }` の形とも対応する)。端点ごとの `ResolvedTimestamp` は、そのまま apply の起点や formatTimestamp に渡せる
- 悪い面: 関数が 3 つ (Safe 版を入れて 6 つ) 増える。ただし使わなければ bundle に入らない

### 案 2-b: 今の parse 系に、pair も返すかを選ぶ引数を足す

- 関数は増えないが、戻り値の型が引数で変わる (overload)。引数の値で戻り値の形が変わる API は、呼び出し側で読み違えやすい

### 案 2-c: 解決時のオフセットだけを返す関数

- 値と別に呼ぶので、同じ式を 2 回解釈する。場面 F で 2 回の解釈が要る

## 論点 3: apply

### 案 3-a (推し): 独立した関数 1 つを overload にする

```ts
apply(base: EpochMs, expr: string, ctx?): EpochMs
apply(base: ResolvedTimestamp, expr: string, ctx?): ResolvedTimestamp
// applySafe も同じ overload
```

- 起点が値なら値を、`ResolvedTimestamp` なら `ResolvedTimestamp` を返す。`ResolvedTimestamp` を渡した時は、その `zone` をコンテキストのオフセットにして評価する (仕様の「解決時のオフセットをコンテキストのオフセットにして適用を続ければ」の続け方)。場面 E は `apply(apply(resolveTimestamp(s), '+1M-08:00'), '/D')` のように、`ResolvedTimestamp` のまま続けられる
- 起点の型で戻り値の型が決まるので、論点 2 の 2-b (引数の値で形が変わる) とは違い、読み違えにくい
- 決める点: `ResolvedTimestamp` を渡し、かつ ctx に offset もある時は、`ResolvedTimestamp` の `zone` を優先する (それを渡す目的が、そのオフセットで続けることなので)
- 演算で始まらない式 (`''`、`1h`、`now+1D`) のエラーの文言は、apply 向けにする (parseTimestamp 向けの「now に…」の案内は apply の文脈に合わない)

### 案 3-b: 値を返す apply と、`ResolvedTimestamp` を返す resolveApply を分ける (Rust の形)

- overload を使わない。名前が 2 つ (Safe 版を入れて 4 つ) になる

## 論点 4: Safe 版の持ち方

- 推し: 今のとおり `xxxSafe` を named export で並べる。valibot (`parse` / `safeParse`)、zod と同じ慣習。使わない方は bundle に入らないので、数が増えることの代償は文書と補完の長さだけ
- ほかの案: 汎用の `safely(fn)` を 1 つ出す、または引数で throw するかを選ぶ。どちらも戻り値の型が呼び方で変わり、TS の慣習から外れる

## 論点 5: 実装の分け方 (公開の形とは独立)

- 最上位の `defineApi(...)` と `new Evaluator(...)` をやめ、公開関数が core の関数を直接呼ぶ形にする (findings の原因の 2 層をなくす)。これだけで、表示だけの場面は約 36KB から約 6.5KB になる
- parser.ts の最上位の単位の表 (`UNIT_TOKENS`) を関数にして PURE を付ける。表示だけの bundle からも約 800 バイト減る
- 評価器の class を関数に分ける効果は、minify 後で約 300〜500 バイト、gzip 後で約 60〜140 バイトと小さい。どの形でも、解釈を使えば Parser の class 全体が入り、コンテキストを作れば定義域の解決のために区間の解決も入るため。推しは、実装を書き直すついでに関数に分ける (1-a の関数と同じ並びになり、版ごとの値の表現を引数で渡す形がそろう) が、分けなくても大きさはほぼ変わらない
- 解釈系の約 27KB の内訳 (Parser の class、日本語のエラー文言) は未確認。減らすなら、内訳を測ってから別に考える

## 決めてほしいこと

1. コンテキストの形 (1-a / 1-b)
2. 解決時のオフセットを取り出す API (2-a / 2-b / 2-c) と、関数名 (`resolve*`) と欄名 (`zone`)
3. apply の形 (3-a / 3-b)。3-a なら、`ResolvedTimestamp` の zone と ctx の offset が両方ある時に `ResolvedTimestamp` を優先すること
4. Safe 版は今のとおり並べるか
