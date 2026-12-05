# Intl だけで IANA タイムゾーンを扱えるか

調査日: 2026-12-02。tz のデータベースをライブラリに同梱せず、処理系の `Intl` (ICU) が持つ tz のデータだけで、IANA のタイムゾーン名による解釈 (予約した `tz` キー) を number の ms のコアで実装できるかを確かめた。あわせて Temporal のタイムゾーンの扱いも確かめた。

## 結論

- コアは、`Intl.DateTimeFormat` の**数値の parts** から壁時計の時刻を組み立て、瞬間との差を取ればオフセットが得られる。オフセットの文字列 (`timeZoneName: 'longOffset'` の `GMT+09:00`) は読まない。その文字列はロケールや CLDR の版で形が変わるため
- 壁時計の時刻 → 瞬間は、前後 1 日のオフセットを候補にして逆算する。夏時間で存在しない時刻、2 度ある時刻、日付ごと飛ぶ日のどれも、Temporal の `disambiguation: 'compatible'` と同じ結果になった
- Temporal 版は、ZonedDateTime で同じことを文字列を介さずに扱える

## オフセットの文字列を読んではいけない理由

`timeZoneName: 'longOffset'` が返す文字列は、ロケールで形が変わる。America/Los_Angeles の冬 (−08:00) を node と bun で確かめた結果:

| ロケール | 文字列 | 記号 |
|---|---|---|
| en-US、ja-JP、de-DE、nb-NO、既定 | `GMT-08:00` | U+002D (普通のハイフン) |
| sv-SE | `GMT−08:00` | U+2212 (MINUS SIGN) |
| fi-FI | `UTC-08.00` | `UTC` と `.` |

sv-SE は ISO 風の日付を得る目的でよく使われるロケールで、その時だけマイナスが U+2212 になる。ロケールを en-US に固定すれば今は ASCII で返るが、CLDR の版が変わると文字列の形も変わりうる (ICU 72 で時刻と AM/PM の間の空白が U+202F になり、文字列を読む実装が多数壊れた例がある)。数値の parts は値ごとに type が付いて返るので、区切りや記号の形に依存しない。

## 確かめた結果 (数値の parts を使う方式)

node v26.13.1 (ICU 79.1、tz 2026e) と bun (ICU 78.1) の両方で、次の 7 件が Temporal の結果と一致した。

| tz | 壁時計 | 状況 | 結果 (UTC) |
|---|---|---|---|
| Europe/Berlin | 2026-03-29 02:30 | 夏時間の開始で存在しない | 2026-03-29T01:30Z (03:30 CEST へずれる) |
| Europe/Berlin | 2026-10-25 02:30 | 夏時間の終了で 2 度ある | 2026-10-25T00:30Z (早い方) |
| America/Havana | 2026-11-01 00:30 | 01:00 → 00:00 に戻り 2 度ある | 2026-11-01T04:30Z (早い方) |
| Asia/Tokyo | 1880-01-01 00:00 | LMT (+09:18:59) | 1879-12-31T14:41:01Z |
| Pacific/Apia | 2011-12-30 12:00 | 2011-12-30 が丸ごと存在しない | 2011-12-30T22:00Z (12-31 12:00 +14:00) |
| America/Los_Angeles | 2026-07-01 12:00 | 夏時間中 (マイナスのオフセット) | 2026-07-01T19:00Z |
| Asia/Tokyo | 0000-01-01 09:18:59 | 範囲の下限 (era が BC で返る) | 0000-01-01T00:00Z |

- 年 0 は `era: 'BC'`、`year: '1'` で返るので、era を見て年を直す必要がある
- 不正な tz 名は `Intl.DateTimeFormat` の作成時に `RangeError` になる。`Intl.supportedValuesOf('timeZone')` で一覧も取れる
- オフセットを 10 万回引く時間は node で 335ms、bun で 201ms (`Intl.DateTimeFormat` は tz ごとに 1 つ作って使い回す)

## Temporal のタイムゾーンの扱い

node v26.13.1 で確かめた。

- タイムゾーンは IANA の名前の文字列で指定する (`Temporal.TimeZone` のクラスは無い)。日時は `Temporal.ZonedDateTime` で持つ
- オフセットは数値の `offsetNanoseconds` で取れる (文字列の `offset` も `+09:18:59` のように秒まで出る)
- 壁時計の時刻 → 瞬間は `toZonedDateTime(tz, { disambiguation })` で、`compatible` / `earlier` / `later` / `reject` を選べる
- `startOfDay()` は 00:00 が 2 度ある日に早い方を返す (America/Havana の 2026-11-01 は `00:00-04:00`)
- `getTimeZoneTransition('next' | 'previous')` で次・前のオフセットの切り替えが取れる
- 不正な tz 名は `RangeError`
- tz のデータは処理系のもの (V8 では Intl と同じ ICU のデータ) を使う

## 気をつけること

- 処理系によって持っている tz のデータが違う。`supportedValuesOf('timeZone')` の数が node で 418、bun で 444 だった。ICU の版も違う (79.1 と 78.1)。同じ `tz` を指定しても、処理系や版によって過去・未来のオフセットが変わりうる。Temporal でも同じ
- 逆算は「オフセットの切り替えは 1 日に 1 回以内」を前提にしている
- `Intl` の tz を持たない、または小さい ICU で作られた処理系 (一部の組み込み向けエンジン) では使えない

## 使ったコード (要点)

```js
const cache = new Map()
const dtf = tz => {
  let f = cache.get(tz)
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', era: 'short', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' })
    cache.set(tz, f)
  }
  return f
}
// 瞬間 → オフセット (ms)。オフセットの文字列は読まず、数値の parts から壁時計を組み立てて差を取る
function offsetAt(tz, ms) {
  const sec = Math.floor(ms / 1000) * 1000
  const p = {}
  for (const x of dtf(tz).formatToParts(sec)) if (x.type !== 'literal') p[x.type] = x.value
  const y = p.era === 'BC' ? 1 - Number(p.year) : Number(p.year)
  const d = new Date(0)
  d.setUTCFullYear(y, Number(p.month) - 1, Number(p.day))
  d.setUTCHours(Number(p.hour), Number(p.minute), Number(p.second), 0)
  return d.getTime() - sec
}
// 壁時計 → 瞬間 (disambiguation: 'compatible')
function wallToInstant(tz, wall) {   // wall は壁時計の年月日時分秒を UTC として読んだ ms
  const cands = new Set([offsetAt(tz, wall - 86400e3), offsetAt(tz, wall + 86400e3)])
  const hits = [...cands].map(o => wall - o).filter(t => offsetAt(tz, t) === wall - t).sort((a, b) => a - b)
  if (hits.length) return hits[0]                 // 2 度ある時刻は早い方
  return wall - offsetAt(tz, wall - 86400e3)      // 存在しない時刻は切り替え前のオフセットで読む (後ろへずれる)
}
```
