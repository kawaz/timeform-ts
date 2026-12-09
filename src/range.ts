// 区間の解釈 (parseTimeRange、resolveTimeRange、parseTimeRangeFromEnds、resolveTimeRangeFromEnds) と定義域との共通部分

import { type Context, resolveContext } from './context.ts'
import { parseEndpointString, parseRange, type ResolvedPair, resolveDomain, resolvePair } from './endpoint.ts'
import { formatOffset, offsetArg } from './offset.ts'
import type { Resolved } from './point.ts'
import type { ResolvedTimestamp } from './timestamp.ts'

// 半開区間 [since, until)。null はその側が無制限。両端が非 null で since >= until なら空区間
export type TimeRange = { since: number | null; until: number | null }
export type ResolvedTimeRange = { since: ResolvedTimestamp | null; until: ResolvedTimestamp | null }

// 定義域との共通部分 (仕様「定義域」)。since = max(区間, 下端)、until = min(区間, 上端)。
// 定義域で厳密に切り詰めた端点と省略した端点は境界の値と解決時のオフセットになり、同じ時点なら入力側を保つ
function intersect(r: ResolvedPair, d: ResolvedPair): ResolvedPair {
  const since = r.since === null ? d.since : d.since !== null && d.since.v > r.since.v ? d.since : r.since
  const until = r.until === null ? d.until : d.until !== null && d.until.v < r.until.v ? d.until : r.until
  return { since, until }
}

// コンテキストを解決し、区間の端点の組を解決して定義域との共通部分を取る
function withDomain(ctx: Context | undefined, resolve: (now: number, off: number) => ResolvedPair): ResolvedPair {
  const rc = resolveContext(ctx)
  const off = offsetArg(rc.offset)
  const domain = resolveDomain(rc.min, rc.max, rc.now, off)
  return intersect(resolve(rc.now, off), domain)
}

function evalRange(s: string, ctx: Context | undefined): ResolvedPair {
  return withDomain(ctx, (now, off) => {
    const { left, right, sep } = parseRange(s)
    return resolvePair(left, right, now, off, { input: s, index: sep })
  })
}

// 端点の省略は undefined。空文字列は syntax (未設定の変数が空に展開された事故を省略と誤認しないため)
function evalEnds(since: string | undefined, until: string | undefined, ctx: Context | undefined): ResolvedPair {
  return withDomain(ctx, (now, off) => {
    const left = since === undefined ? undefined : parseEndpointString(since)
    const right = until === undefined ? undefined : parseEndpointString(until)
    return resolvePair(left, right, now, off, { input: until ?? '', index: 0 })
  })
}

function values(r: ResolvedPair): TimeRange {
  return { since: r.since?.v ?? null, until: r.until?.v ?? null }
}

function withOffsets(r: ResolvedPair): ResolvedTimeRange {
  const out = (e: Resolved | null): ResolvedTimestamp | null => (e === null ? null : { timestamp: e.v, offset: formatOffset(e.off) })
  return { since: out(r.since), until: out(r.until) }
}

export function parseTimeRange(s: string, ctx?: Context): TimeRange {
  return values(evalRange(s, ctx))
}

export function resolveTimeRange(s: string, ctx?: Context): ResolvedTimeRange {
  return withOffsets(evalRange(s, ctx))
}

export function parseTimeRangeFromEnds(since: string | undefined, until: string | undefined, ctx?: Context): TimeRange {
  return values(evalEnds(since, until, ctx))
}

export function resolveTimeRangeFromEnds(since: string | undefined, until: string | undefined, ctx?: Context): ResolvedTimeRange {
  return withOffsets(evalEnds(since, until, ctx))
}
