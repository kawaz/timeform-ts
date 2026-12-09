// 正規化 (仕様「正規化」): 文字列を解釈し、同じ値を表す一意の形の文字列にする。日時と区間はコンテキストのオフセットで出力する

import { type Context, resolveContext } from './context.ts'
import { parseDuration } from './duration.ts'
import { stringifyDuration } from './format-duration.ts'
import { formatTimeRange, formatTimestamp } from './format-timestamp.ts'
import { parseTimeRange } from './range.ts'
import { parseTimestamp } from './timestamp.ts'

export function normalizeTimestamp(s: string, ctx?: Context): string {
  // 先に解決して now と offset を固定し、解釈と出力に同じコンテキストを使う
  const rc = resolveContext(ctx)
  return formatTimestamp(parseTimestamp(s, rc), rc.offset)
}

export function normalizeDuration(s: string): string {
  return stringifyDuration(parseDuration(s))
}

export function normalizeTimeRange(s: string, ctx?: Context): string {
  const rc = resolveContext(ctx)
  return formatTimeRange(parseTimeRange(s, rc), rc.offset)
}
