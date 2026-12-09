// 実行環境のローカルオフセットが対象年の途中で変化するかの判定 (仕様「オフセットの扱い」の、影響を受ける利用者への警告判定用)

import { MAX_TIMESTAMP, MS_PER_DAY } from './calendar.ts'

// 対象年 (UTC の 1 月 1 日 〜 12 月 31 日) の全日付の UTC 00:00 のローカルオフセットを比べ、1 日でも違えば true。
// 夏時間の期間が約 1 か月しかない地域も検知するため、1 月と 7 月の 2 点比較はしない。日時の範囲を外れる日は調べない
export function hasLocalOffsetChange(year?: number): boolean {
  const y = year ?? new Date().getUTCFullYear()
  if (!Number.isInteger(y) || y < 1 || y > 275760) throw new RangeError(`Invalid year: ${y}`)
  const d = new Date(0)
  d.setUTCFullYear(y, 0, 1)
  const start = d.getTime()
  d.setUTCFullYear(y + 1, 0, 1)
  const end = Math.min(d.getTime() - MS_PER_DAY, MAX_TIMESTAMP) // 275761 年は Date の範囲外 (NaN)
  const limit = Number.isNaN(end) ? MAX_TIMESTAMP : end
  const first = new Date(start).getTimezoneOffset()
  for (let t = start + MS_PER_DAY; t <= limit; t += MS_PER_DAY) {
    if (new Date(t).getTimezoneOffset() !== first) return true
  }
  return false
}
