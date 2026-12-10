// 区間に入っているかの判定。解釈のコードに依存しない (これだけを import したバンドルに解釈のコードを入れないため)

import type { ResolvedTimeRange, TimeRange } from './range.ts'

// t が半開区間 [since, until) に入っているか。null はその側が無制限で、空区間 (since >= until) は常に false。
// t が NaN なら比較の結果のまま false
export function isWithinTimeRange(t: number, range: TimeRange | ResolvedTimeRange): boolean {
  // 無制限の端点は計算上 −∞ と +∞ にする (t が NaN ならどちらの比較も false)
  const s = range.since
  const u = range.until
  const since = s === null ? Number.NEGATIVE_INFINITY : typeof s === 'number' ? s : s.timestamp
  const until = u === null ? Number.POSITIVE_INFINITY : typeof u === 'number' ? u : u.timestamp
  return since <= t && t < until
}
