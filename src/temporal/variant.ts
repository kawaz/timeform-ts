// /temporal 版の値の表現: 評価器の中では日時も期間も ns 単位の bigint (整数で持つ実装、精度は ns。仕様「数値型と精度」、API 2)。
// 公開 API の境界で Temporal.Instant と Temporal.Duration に変換する

import type { Variant } from '../core/api.ts'
import { type Dec, decMulInt, decRoundToInteger, floorDiv, floorMod } from '../core/decimal.ts'
import { TimeformError } from '../core/error.ts'
import { Evaluator, type Numeric } from '../core/eval.ts'
import { MAX_EPOCH_MS, MIN_EPOCH_MS, TIMESTAMP_RANGE_MESSAGE } from '../core/range.ts'

const NS_PER_US = 1000n
const NS_PER_MS = 1_000_000n
const NS_PER_S = 1_000_000_000n
const NS_PER_MIN = 60n * NS_PER_S
const NS_PER_H = 60n * NS_PER_MIN
const NS_PER_DAY = 24n * NS_PER_H

// 日時の範囲 (API 2): 0001-01-01T00:00:00Z から Instant の上限の 275760-09-13T00:00:00Z まで
const MIN_EPOCH_NS = BigInt(MIN_EPOCH_MS) * NS_PER_MS
const MAX_EPOCH_NS = BigInt(MAX_EPOCH_MS) * NS_PER_MS
// 期間の範囲 (API 2): Temporal.Duration で表せる範囲 (秒の絶対値が 2^53 未満。ns の端数を含む)
const DURATION_LIMIT_NS = 2n ** 53n * NS_PER_S

function isEpochNsInRange(v: bigint): boolean {
  return v >= MIN_EPOCH_NS && v <= MAX_EPOCH_NS
}

function isDurationNsInRange(v: bigint): boolean {
  return v > -DURATION_LIMIT_NS && v < DURATION_LIMIT_NS
}

function toNs(ms: Dec): Dec {
  return decMulInt(ms, NS_PER_MS)
}

const NUMERIC_NS: Numeric<bigint> = {
  // 期間は ns の整数倍に四捨五入する (0.5 は 0 から遠い方へ。仕様「期間の評価」)
  duration: (ms) => decRoundToInteger(toNs(ms), 'halfExpand'),
  // epoch の項と日時の小数秒は、丸めずに ns より下を切り捨てる (仕様「日時の評価」)
  epoch: (ms) => decRoundToInteger(toNs(ms), 'trunc'),
  fromLocal: (days, timeMs, off) => days * NS_PER_DAY - BigInt(off) * NS_PER_S + decRoundToInteger(toNs(timeMs), 'trunc'),
  epochDay: (v, off) => Number(floorDiv(v + BigInt(off) * NS_PER_S, NS_PER_DAY)),
  floorLocal: (v, off, stepMs) => {
    const offNs = BigInt(off) * NS_PER_S
    const local = v + offNs
    return local - floorMod(local, BigInt(stepMs) * NS_PER_MS) - offNs
  },
  addDays: (v, days) => v + days * NS_PER_DAY,
  add: (a, b) => a + b,
  max: (a, b) => (a >= b ? a : b),
  min: (a, b) => (a <= b ? a : b),
  isTimestampInRange: isEpochNsInRange,
  isDurationInRange: isDurationNsInRange,
  timestampRangeMessage: TIMESTAMP_RANGE_MESSAGE,
  durationRangeMessage: '期間が扱える範囲 (Temporal.Duration で表せる、秒の絶対値が 2^53 未満) を超える',
}

// 時間以下の単位 (hours から nanoseconds) に大きい方から分解する (API 2)
function toDuration(ns: bigint): Temporal.Duration {
  const a = ns < 0n ? -ns : ns
  const d = new Temporal.Duration(
    0,
    0,
    0,
    0,
    Number(a / NS_PER_H),
    Number((a / NS_PER_MIN) % 60n),
    Number((a / NS_PER_S) % 60n),
    Number((a / NS_PER_MS) % 1000n),
    Number((a / NS_PER_US) % 1000n),
    Number(a % 1000n),
  )
  return ns < 0n ? d.negated() : d
}

// format 系の関数に渡す Temporal.Duration を ns にする。weeks は 7 × 24 時間、days は 24 時間 (API 2)
function durationNs(d: Temporal.Duration): bigint {
  if (d.years !== 0 || d.months !== 0) {
    throw new RangeError(`年と月は長さが一定でないので期間にできない。years と months が 0 の Temporal.Duration を渡す (${d.toString()})`)
  }
  const ns =
    BigInt(d.weeks) * 7n * NS_PER_DAY +
    BigInt(d.days) * NS_PER_DAY +
    BigInt(d.hours) * NS_PER_H +
    BigInt(d.minutes) * NS_PER_MIN +
    BigInt(d.seconds) * NS_PER_S +
    BigInt(d.milliseconds) * NS_PER_MS +
    BigInt(d.microseconds) * NS_PER_US +
    BigInt(d.nanoseconds)
  if (!isDurationNsInRange(ns)) {
    throw new RangeError(`期間は、weeks と days を時間に直した合計で、秒の絶対値が 2^53 未満の Temporal.Duration で渡す (${d.toString()})`)
  }
  return ns
}

let cachedTimeZoneId: { value: string | undefined } | undefined

// 実行環境のタイムゾーン名。初めて必要になったときに 1 回だけ Temporal.Now.timeZoneId() で読み、以降は読み直さない (API 2)
function runtimeTimeZoneId(): string | undefined {
  if (cachedTimeZoneId === undefined) {
    let value: string | undefined
    try {
      const name = Temporal.Now.timeZoneId()
      value = name === '' ? undefined : name
    } catch {
      value = undefined
    }
    cachedTimeZoneId = { value }
  }
  return cachedTimeZoneId.value
}

export const TEMPORAL_VARIANT: Variant<Temporal.Instant, Temporal.Duration, bigint> = {
  ev: new Evaluator(NUMERIC_NS),
  currentNow: () => Temporal.Now.instant().epochNanoseconds,
  timeZoneName: runtimeTimeZoneId,
  // 範囲外の Instant は out_of_range (invalid_number は number の誤りの分類なので使わない。API 2)
  nowArg: (now) => {
    const ns = now.epochNanoseconds
    if (!isEpochNsInRange(ns)) {
      throw new TimeformError('out_of_range', now.toString(), 0, `now は 0001-01-01T00:00:00Z から 275760-09-13T00:00:00Z までの Temporal.Instant で渡す`)
    }
    return ns
  },
  timestampArg: (ts) => {
    const ns = ts.epochNanoseconds
    if (!isEpochNsInRange(ns)) {
      throw new RangeError(`日時は 0001-01-01T00:00:00Z から 275760-09-13T00:00:00Z までの Temporal.Instant で渡す (${ts.toString()})`)
    }
    return ns
  },
  durationArg: durationNs,
  rawTimestamp: (ts) => ts.epochNanoseconds,
  timestamp: (v) => Temporal.Instant.fromEpochNanoseconds(v),
  duration: toDuration,
  toDecMs: (v) => ({ m: v, e: 6 }),
}
