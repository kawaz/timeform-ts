// 区間の端点の構文解析と、2 つの端点を組にした解決 (仕様「区間の端点の解決」)。
// コンテキストを知らず、now (ms) とオフセット (秒) だけを受け取る

import { TimeformError } from './error.ts'
import {
  type AddOp,
  atRangeSep,
  carryDays,
  digitStartKind,
  evalOps,
  evalPoint,
  expectEnd,
  isTodPoint,
  type Parser,
  type Point,
  parseAddOpBody,
  parseOps,
  parsePoint,
  type Resolved,
  todOffset,
  unexpected,
} from './point.ts'
import { checkLength, isDigit } from './scan.ts'

// src は構文解析した文字列、start は端点の先頭の位置 (missing_sign と clock_mismatch の位置)。
// value は値で与えた定義域の境界 (その時点を指す日時の端点)
export type Endpoint =
  | { readonly kind: 'abs'; readonly src: string; readonly start: number; readonly point: Point }
  | { readonly kind: 'dur'; readonly src: string; readonly start: number; readonly op: AddOp }
  | { readonly kind: 'missing_sign'; readonly src: string; readonly start: number }
  | { readonly kind: 'value'; readonly v: number }

// 解決した区間。null はその側が無制限
export type ResolvedPair = { readonly since: Resolved | null; readonly until: Resolved | null }

function parseEndpoint(p: Parser): Endpoint | undefined {
  const start = p.i
  if (p.i >= p.s.length || atRangeSep(p)) return undefined
  if (isDigit(p.s.charAt(p.i)) && digitStartKind(p) === 'duration') {
    // 符号なしの項で始まる端点。符号を補った形として読み、演算が続けば missing_sign (補っても文法に合わなければ syntax)
    const op = parseAddOpBody(p, start, 1)
    return parseOps(p, 'other').length === 0 ? { kind: 'dur', src: p.s, start, op } : { kind: 'missing_sign', src: p.s, start }
  }
  return { kind: 'abs', src: p.s, start, point: parsePoint(p) }
}

// 区間の文字列を 2 つの端点と .. の位置にする
export function parseRange(s: string): { readonly left: Endpoint | undefined; readonly right: Endpoint | undefined; readonly sep: number } {
  checkLength(s)
  const p: Parser = { s, i: 0, range: true }
  const left = parseEndpoint(p)
  if (!atRangeSep(p)) {
    if (p.i >= s.length) throw new TimeformError('syntax', 'missing_range_separator', s, p.i)
    unexpected(p)
  }
  const sep = p.i
  p.i += 2
  const right = parseEndpoint(p)
  expectEnd(p)
  return { left, right, sep }
}

// 別々の文字列で渡された区間の端点 1 つ (空文字列は syntax)
export function parseEndpointString(s: string): Endpoint {
  checkLength(s)
  const p: Parser = { s, i: 0, range: false }
  const e = parseEndpoint(p)
  if (e === undefined) throw new TimeformError('syntax', 'empty_endpoint', s, 0)
  expectEnd(p)
  return e
}

// 時刻だけの表記の端点に日付を補う基準になれる端点 (Absolute で起点が time_of_day でないもの、または値)
function isBase(e: Endpoint | undefined): e is Endpoint & { kind: 'abs' | 'value' } {
  return e?.kind === 'value' || (e?.kind === 'abs' && !isTodPoint(e.point))
}

// e が other を解決した値を使うか。Duration はもう一方の Absolute を起点にし (規則 2)、
// 起点が時刻だけの表記の端点は基準の端点から日付を補う (規則 5)
function dependsOn(e: Endpoint | undefined, other: Endpoint | undefined): other is Endpoint & { kind: 'abs' | 'value' } {
  if (e === undefined || (other?.kind !== 'abs' && other?.kind !== 'value')) return false
  return e.kind === 'dur' || (e.kind === 'abs' && isTodPoint(e.point) && isBase(other))
}

// Duration の端点を起点 base に適用する (左の端点なら引き、右の端点なら足す)
function applyDuration(e: Endpoint & { kind: 'dur' }, side: 1 | -1, base: Resolved, off: number): Resolved {
  return evalOps([{ ...e.op, sign: side }], base, off, e.src)
}

// 2 つの端点を組にして解決する。sep は Duration どうし (range_without_anchor) を報告する位置
export function resolvePair(
  left: Endpoint | undefined,
  right: Endpoint | undefined,
  now: number,
  off: number,
  sep: { readonly input: string; readonly index: number },
): ResolvedPair {
  // 1. 式の形だけで決まる誤り
  if (left?.kind === 'missing_sign') throw new TimeformError('missing_sign', 'missing_sign', left.src, left.start)
  if (right?.kind === 'missing_sign') throw new TimeformError('missing_sign', 'missing_sign', right.src, right.start)
  if (left?.kind === 'dur' && right?.kind === 'dur') throw new TimeformError('range_without_anchor', 'range_without_anchor', sep.input, sep.index)

  // 2. 端点の値。もう一方の値を使う端点は、もう一方を先に解決する
  const independent = (e: Endpoint | undefined, side: 1 | -1): Resolved | null => {
    if (e === undefined || e.kind === 'missing_sign') return null
    if (e.kind === 'dur') return applyDuration(e, side, { v: now, off }, off)
    if (e.kind === 'value') return { v: e.v, off }
    return evalPoint(e.point, now, off)
  }
  const dependent = (e: Endpoint | undefined, side: 1 | -1, other: Endpoint & { kind: 'abs' | 'value' }, base: Resolved): Resolved | null => {
    if (e?.kind === 'dur') return applyDuration(e, side, base, off)
    if (e?.kind === 'abs') return evalPoint(e.point, now, off, { v: base.v, n: other.kind === 'abs' ? carryDays(other.point) : 0 })
    return null
  }
  let since: Resolved | null
  let until: Resolved | null
  if (dependsOn(left, right)) {
    until = independent(right, 1)
    since = until === null ? null : dependent(left, -1, right, until)
  } else {
    since = independent(left, -1)
    until = dependsOn(right, left) && since !== null ? dependent(right, 1, left, since) : independent(right, 1)
  }

  // 3. 2 つの端点を組にして決まる誤り: 時刻だけの表記の端点と基準の端点のオフセットが違う
  const checkClock = (e: Endpoint | undefined, other: Endpoint | undefined, otherValue: Resolved | null): void => {
    if (e?.kind !== 'abs' || !isTodPoint(e.point) || !isBase(other) || otherValue === null) return
    if (todOffset(e.point, off) !== otherValue.off) throw new TimeformError('clock_mismatch', 'clock_mismatch', e.src, e.start)
  }
  checkClock(left, right, until)
  checkClock(right, left, since)
  return { since, until }
}

export type Bound = string | number | Date | undefined

// 定義域の境界を端点にする。文字列は端点の式 (空文字列は省略と同じ)、number と Date はその時点を指す日時の端点
function boundEndpoint(x: Bound): Endpoint | undefined {
  if (x === undefined || x === '') return undefined
  if (typeof x === 'string') return parseEndpointString(x)
  return { kind: 'value', v: typeof x === 'number' ? x : x.getTime() }
}

// 定義域 (仕様「定義域」) を <下端>..<上端> の区間として解決する。Duration どうしは上端の式の先頭で報告する
export function resolveDomain(min: Bound, max: Bound, now: number, off: number): ResolvedPair {
  const left = boundEndpoint(min)
  const right = boundEndpoint(max)
  if (left === undefined && right === undefined) return { since: null, until: null }
  return resolvePair(left, right, now, off, { input: typeof max === 'string' ? max : '', index: 0 })
}
