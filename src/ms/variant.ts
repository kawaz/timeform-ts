// /ms 版の値の表現: 日時も期間も ms 単位の number (小数も持てる実装。仕様「数値型と精度」、API 1)

import { MS_PER_DAY, MS_PER_DAY_BIG } from '../core/calendar.ts'
import type { Variant } from '../core/api.ts'
import { decAdd, decFromNumber, decInt, decToNumber } from '../core/decimal.ts'
import { TimeformError } from '../core/error.ts'
import { Evaluator, type Numeric } from '../core/eval.ts'
import { runtimeTimeZoneName } from '../core/local.ts'
import { MAX_EPOCH_MS, MIN_EPOCH_MS, TIMESTAMP_RANGE_MESSAGE } from '../core/range.ts'

// 期間の範囲 (API 1): 絶対値が 2^53 − 1 ms まで
const MAX_DURATION_MS = Number.MAX_SAFE_INTEGER

function isEpochMsInRange(v: number): boolean {
  return v >= MIN_EPOCH_MS && v <= MAX_EPOCH_MS
}

function isDurationMsInRange(v: number): boolean {
  return v >= -MAX_DURATION_MS && v <= MAX_DURATION_MS
}

// 式から得た 10 進の値は、最も近い number にする (API 1)
const NUMERIC_MS: Numeric<number> = {
  duration: decToNumber,
  epoch: decToNumber,
  fromLocal: (days, timeMs, off) => decToNumber(decAdd(decInt(days * MS_PER_DAY_BIG - BigInt(off) * 1000n), timeMs)),
  epochDay: (v, off) => Math.floor((Math.floor(v) + off * 1000) / MS_PER_DAY),
  floorLocal: (v, off, stepMs) => {
    const offMs = off * 1000
    const local = Math.floor(v) + offMs
    return local - (((local % stepMs) + stepMs) % stepMs) - offMs
  },
  addDays: (v, days) => v + Number(days * MS_PER_DAY_BIG),
  add: (a, b) => a + b,
  max: (a, b) => Math.max(a, b),
  min: (a, b) => Math.min(a, b),
  isTimestampInRange: isEpochMsInRange,
  isDurationInRange: isDurationMsInRange,
  timestampRangeMessage: TIMESTAMP_RANGE_MESSAGE,
  durationRangeMessage: '期間が扱える範囲 (絶対値が 2^53 − 1 ms まで) を超える',
}

function checkEpochArg(ts: number): number {
  if (!Number.isFinite(ts) || !isEpochMsInRange(ts)) {
    throw new RangeError(`日時は 0001-01-01T00:00:00Z から 275760-09-13T00:00:00Z までの epoch ms の有限の number で渡す (${ts})`)
  }
  return ts
}

const identity = (v: number): number => v

export const MS_VARIANT: Variant<number, number, number> = {
  ev: new Evaluator(NUMERIC_MS),
  currentNow: () => Date.now(),
  timeZoneName: runtimeTimeZoneName,
  nowArg: (now) => {
    if (!Number.isFinite(now) || !isEpochMsInRange(now)) {
      throw new TimeformError(
        'invalid_number',
        now,
        0,
        `now は 0001-01-01T00:00:00Z から 275760-09-13T00:00:00Z までの epoch ms の有限の number で渡す (${now})`,
      )
    }
    return now
  },
  timestampArg: checkEpochArg,
  durationArg: (d) => {
    if (!Number.isFinite(d) || !isDurationMsInRange(d)) {
      throw new RangeError(`期間は絶対値が 2^53 − 1 ms までの有限の number で渡す (${d})`)
    }
    return d
  },
  rawTimestamp: identity,
  timestamp: identity,
  duration: identity,
  toDecMs: decFromNumber,
}
