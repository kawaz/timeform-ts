// 日時の解釈 (parseTimestamp、resolveTimestamp) と起点を与えた演算の適用 (apply)

import { isTimestampInRange } from './calendar.ts'
import { type Context, resolveContext } from './context.ts'
import { TimeformError } from './error.ts'
import { formatOffset, offsetArg } from './offset.ts'
import { evalPoint, parsePointString, type Resolved } from './point.ts'

// 日時の値と、その値を作った式が最後に使ったオフセット (仕様「解決時のオフセット」)
export type ResolvedTimestamp = { timestamp: number; offset: string }

function evalTimestamp(s: string, ctx: Context | undefined): Resolved {
  const rc = resolveContext(ctx)
  return evalPoint(parsePointString(s), rc.now, offsetArg(rc.offset))
}

// 起点 base の now の位置に置いて、演算で始まる式 (offset_expr) を評価する。
// base が値と解決時のオフセットの組なら、組のオフセットをコンテキストのオフセットにする (ctx の offset と tz は使わない。ctx は解決して検査する)
function evalApply(base: number | ResolvedTimestamp, expr: string, ctx: Context | undefined): Resolved {
  const rc = resolveContext(ctx)
  const ts = typeof base === 'number' ? base : base.timestamp
  if (!isTimestampInRange(ts)) throw new RangeError(`Invalid base timestamp: ${ts}`)
  // 組のオフセットの形の誤りは RangeError (呼び出し側プログラムの誤り)
  const off = offsetArg(typeof base === 'number' ? rc.offset : base.offset)
  const c = expr.charAt(0)
  if (c !== '+' && c !== '-' && c !== '/' && c !== 'T') {
    // 起点を書いた式・符号なしの期間・空文字列は、base を使わない式か文法外の式
    throw new TimeformError('syntax', 'apply_requires_operation', expr, 0)
  }
  return evalPoint(parsePointString(expr), ts, off)
}

function resolved(r: Resolved): ResolvedTimestamp {
  return { timestamp: r.v, offset: formatOffset(r.off) }
}

export function parseTimestamp(s: string, ctx?: Context): number {
  return evalTimestamp(s, ctx).v
}

export function resolveTimestamp(s: string, ctx?: Context): ResolvedTimestamp {
  return resolved(evalTimestamp(s, ctx))
}

// base を起点に演算で始まる式を評価する。number を渡せば number を、値と解決時のオフセットの組を渡せば組を返す
// (組を渡すと、そのオフセットの暦で計算し、結果の解決時のオフセットも返すので、組のまま演算を続けられる)。
// 最後の signature は safe(apply) の型推論のため (safe は最後の signature を拾う)
export function apply(base: number, expr: string, ctx?: Context): number
export function apply(base: ResolvedTimestamp, expr: string, ctx?: Context): ResolvedTimestamp
export function apply(base: number | ResolvedTimestamp, expr: string, ctx?: Context): number | ResolvedTimestamp
export function apply(base: number | ResolvedTimestamp, expr: string, ctx?: Context): number | ResolvedTimestamp {
  const r = evalApply(base, expr, ctx)
  return typeof base === 'number' ? r.v : resolved(r)
}
