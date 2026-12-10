// 日時と区間の出力 (仕様「日時の出力」「区間の出力」)

import { isTimestampInRange, localDate } from './calendar.ts'
import { decimalDigits } from './digits.ts'
import { formatOffset, localOffset, offsetArg } from './offset.ts'
import type { ResolvedTimeRange, TimeRange } from './range.ts'
import type { ResolvedTimestamp } from './timestamp.ts'

function pad(n: number, width: number): string {
  return String(n).padStart(width, '0')
}

function timestampArg(ts: number): number {
  if (!isTimestampInRange(ts)) throw new RangeError(`Invalid timestamp: ${ts}`)
  return ts
}

function outputOffset(offset: string | undefined): number {
  return offset === undefined ? localOffset() : offsetArg(offset)
}

// 整数部を Date で各欄に分け、ms の 3 桁の後ろに小数部の数字列を続けて末尾の 0 を削る。オフセットは整数部にだけ足す
function format(ts: number, off: number): string {
  const t = Math.floor(ts)
  const d = localDate(t, off)
  // 負の値の小数部は ts - floor(ts) の数字列 (最短の形にならないことがある。DESIGN「精度の制限」)
  const frac = `${pad(d.getUTCMilliseconds(), 3)}${decimalDigits(ts >= 0 ? ts : ts - t).frac}`.replace(/0+$/, '')
  const y = d.getUTCFullYear()
  const date = `${y <= 9999 ? pad(y, 4) : String(y)}-${pad(d.getUTCMonth() + 1, 2)}-${pad(d.getUTCDate(), 2)}`
  const time = `${pad(d.getUTCHours(), 2)}:${pad(d.getUTCMinutes(), 2)}:${pad(d.getUTCSeconds(), 2)}`
  return `${date}T${time}${frac === '' ? '' : `.${frac}`}${formatOffset(off)}`
}

// 値か、値と解決時のオフセットの組を、出力するオフセット (秒) と組にする。offset を渡せばそれ、組で offset を省略すれば組のオフセット、
// number で offset を省略すれば呼び出し時点のローカルオフセット。不正な値と offset は RangeError
function outputOf(ts: number | ResolvedTimestamp, offset: string | undefined): readonly [number, number] {
  if (typeof ts === 'number') return [timestampArg(ts), outputOffset(offset)]
  return [timestampArg(ts.timestamp), offsetArg(offset ?? ts.offset)]
}

// 日時を RFC 3339 の形にする
export function formatTimestamp(ts: number | ResolvedTimestamp, offset?: string): string {
  const [v, off] = outputOf(ts, offset)
  return format(v, off)
}

// 区間を since..until の形にする (無制限の端点は書かない)。解決時のオフセットの組の区間で offset を省略すれば、端点ごとにその端点のオフセット
export function formatTimeRange(r: TimeRange | ResolvedTimeRange, offset?: string): string {
  // 端点が無制限でも、渡された offset の誤りは報告する
  if (offset !== undefined) offsetArg(offset)
  const since = r.since === null ? null : outputOf(r.since, offset)
  const until = r.until === null ? null : outputOf(r.until, offset)
  return `${since === null ? '' : format(...since)}..${until === null ? '' : format(...until)}`
}
