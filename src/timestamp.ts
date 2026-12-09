// 日時の解釈 (parseTimestamp、resolveTimestamp) と起点を与えた演算の適用 (apply、resolveApply)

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

// 起点 base の now の位置に置いて、演算で始まる式 (offset_expr) を評価する
function evalApply(base: number, expr: string, ctx: Context | undefined): Resolved {
  const rc = resolveContext(ctx)
  if (!isTimestampInRange(base)) throw new RangeError(`Invalid base timestamp: ${base}`)
  const c = expr.charAt(0)
  if (c !== '+' && c !== '-' && c !== '/' && c !== 'T') {
    // 起点を書いた式・符号なしの期間・空文字列は、base を使わない式か文法外の式
    throw new TimeformError('syntax', 'apply_requires_operation', expr, 0)
  }
  return evalPoint(parsePointString(expr), base, offsetArg(rc.offset))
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

export function apply(base: number, expr: string, ctx?: Context): number {
  return evalApply(base, expr, ctx).v
}

export function resolveApply(base: number, expr: string, ctx?: Context): ResolvedTimestamp {
  return resolved(evalApply(base, expr, ctx))
}
