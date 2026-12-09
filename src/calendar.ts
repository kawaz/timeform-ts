// 年・月・日・時・分・秒と epoch ms の相互変換、月の加減算 (DESIGN「暦の計算」)
// 固定オフセットだけを扱うので、epoch ms にオフセットの ms を足した値を UTC として Date に渡せば、そのオフセットでの各欄が得られる。
// 自前の暦変換は持たず、Date の UTC メソッドだけで計算する

export const MS_PER_DAY = 86_400_000

// 日時の範囲 (DESIGN「値の範囲」): 0001-01-01T00:00:00Z 〜 275760-09-12T00:00:00Z (Date の上限 8.64e15 ms の 1 日前)。
// 上限を 1 日前にしてあるので、範囲内の値にどのオフセット (±23:59:59 まで) を足しても Date の範囲に収まる
export const MIN_TIMESTAMP = -62_135_596_800_000
export const MAX_TIMESTAMP = 8_639_999_913_600_000

export function isTimestampInRange(v: number): boolean {
  return v >= MIN_TIMESTAMP && v <= MAX_TIMESTAMP
}

// epoch ms の整数 t を、オフセット off (秒) での各欄を UTC メソッドで読める Date にする
export function localDate(t: number, off: number): Date {
  return new Date(t + off * 1000)
}

// 年 y・月 mo (0 始まり)・日 d と時・分・秒・ms (整数) を、オフセット off (秒) の時刻として epoch ms にする。
// 範囲外の日・時・分・秒は Date が上位の欄へ繰り上げる (仕様「日時の各欄の値の扱い」と同じ結果)。Date の範囲を外れたら NaN。
// Date.UTC は年 0〜99 を 1900 年代と解釈するので、setUTCFullYear と setUTCHours を使う
export function fromLocal(y: number, mo: number, d: number, h: number, mi: number, s: number, ms: number, off: number): number {
  const date = new Date(0)
  date.setUTCFullYear(y, mo, d)
  date.setUTCHours(h, mi, s, ms)
  return date.getTime() - off * 1000
}

// 年 y・月 mo (0 始まり) の日数。
// 翌月の 0 日を Date に作らせる方法は、日時の範囲の最後の月 (275760 年 9 月) で翌月が Date の範囲を外れて NaN になるので、暦の規則から直接求める
export function daysInMonth(y: number, mo: number): number {
  if (mo !== 1) return mo === 3 || mo === 5 || mo === 8 || mo === 10 ? 30 : 31
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 29 : 28
}

// epoch ms の整数 t をオフセット off で見た日付から、月を months か月動かした日付 (日が移動先の月の日数を超えれば末日) までの日数。
// setUTCMonth に任せると 01-31 の 1 か月後が 03-03 になるので、年と月だけを先に計算する。Date の範囲を外れたら NaN
export function monthsToDays(t: number, off: number, months: number): number {
  const date = localDate(t, off)
  const y = date.getUTCFullYear()
  const mo = date.getUTCMonth()
  const d = date.getUTCDate()
  const total = y * 12 + mo + months
  const ny = Math.floor(total / 12)
  const nm = total - ny * 12
  const nd = Math.min(d, daysInMonth(ny, nm))
  return (fromLocal(ny, nm, nd, 0, 0, 0, 0, 0) - fromLocal(y, mo, d, 0, 0, 0, 0, 0)) / MS_PER_DAY
}
