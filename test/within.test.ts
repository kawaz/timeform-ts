// isWithinTimeRange: 日時が区間に入っているかの判定 (半開区間 [since, until))
import { describe, expect, test } from 'bun:test'
import { isWithinTimeRange, parseTimeRange, resolveTimeRange } from '../src/index.ts'

describe('isWithinTimeRange', () => {
  // 半開区間なので since は含み、until は含まない (区間をつなげた時に、境界の時刻がどちらか一方にだけ入るように)
  test('since は含み、until は含まない', () => {
    const r = { since: 100, until: 200 }
    expect(isWithinTimeRange(99, r)).toBe(false)
    expect(isWithinTimeRange(100, r)).toBe(true)
    expect(isWithinTimeRange(199.5, r)).toBe(true)
    expect(isWithinTimeRange(200, r)).toBe(false)
  })

  test('null はその側が無制限', () => {
    expect(isWithinTimeRange(-1e15, { since: null, until: 0 })).toBe(true)
    expect(isWithinTimeRange(0, { since: null, until: 0 })).toBe(false)
    expect(isWithinTimeRange(1e15, { since: 0, until: null })).toBe(true)
    expect(isWithinTimeRange(-1, { since: 0, until: null })).toBe(false)
    expect(isWithinTimeRange(0, { since: null, until: null })).toBe(true)
  })

  test('空区間 (since >= until) は常に false', () => {
    expect(isWithinTimeRange(100, { since: 100, until: 100 })).toBe(false)
    expect(isWithinTimeRange(150, { since: 200, until: 100 })).toBe(false)
  })

  // 無制限の端点は −∞ と +∞ として比べるので、NaN は無制限の区間にも入らない
  test('t が NaN なら false (例外にしない)', () => {
    expect(isWithinTimeRange(Number.NaN, { since: null, until: null })).toBe(false)
    expect(isWithinTimeRange(Number.NaN, { since: 0, until: 100 })).toBe(false)
  })

  test('解決時のオフセットの組の区間もそのまま渡せる (parseTimeRange と resolveTimeRange で結果は同じ)', () => {
    const ctx = { now: Date.parse('2026-11-30T15:20:45.5Z'), offset: '+09:00' }
    // now は +09:00 で 2026-12-01 00:20:45.5。t は +09:00 で 2026-11-30 23:50 (今日の 00:00 より前で、1 時間前より後)
    const t = Date.parse('2026-11-30T14:50:00Z')
    for (const s of ['/D..', '-1h..', '..now', '2026-12-01..']) {
      expect(isWithinTimeRange(t, resolveTimeRange(s, ctx))).toBe(isWithinTimeRange(t, parseTimeRange(s, ctx)))
    }
    expect(isWithinTimeRange(t, resolveTimeRange('/D..', ctx))).toBe(false)
    expect(isWithinTimeRange(t, resolveTimeRange('-1h..', ctx))).toBe(true)
  })
})
