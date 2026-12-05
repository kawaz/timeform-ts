// /ms 版の評価器。構文木 (core/ast.ts) を、ms 単位の number の日時・期間に解決する (§4)。

import type { AddOp, Anchor, Clock, Endpoint, Op, Point, Zone } from '../core/ast.ts'
import { civilFromDays, daysFromCivil, daysInMonth, MS_PER_DAY, MS_PER_DAY_BIG, weekdayOfDays } from '../core/calendar.ts'
import {
  type Dec,
  DEC_ZERO,
  decAdd,
  decFloorMod,
  decInt,
  decMulInt,
  decNeg,
  decSign,
  decSub,
  decToNumber,
  floorDiv,
  floorMod,
} from '../core/decimal.ts'
import { fail, type Source } from '../core/error.ts'
import { formatOffsetSeconds } from '../core/parser.ts'

// 日時の範囲 (§6): 0001-01-01T00:00:00Z から 275760-09-13T00:00:00Z まで
export const MIN_EPOCH_MS = -62_135_596_800_000
export const MAX_EPOCH_MS = 8.64e15
// 期間の範囲 (§6): 絶対値が 2^53 − 1 ms まで
export const MAX_DURATION_MS = Number.MAX_SAFE_INTEGER

export type Ctx = { readonly now: number; readonly off: number } // off はオフセットの秒

export function isEpochMsInRange(v: number): boolean {
  return v >= MIN_EPOCH_MS && v <= MAX_EPOCH_MS
}

export function isDurationMsInRange(v: number): boolean {
  return v >= -MAX_DURATION_MS && v <= MAX_DURATION_MS
}

function checkTs(v: number, src: Source, pos: number): number {
  if (!isEpochMsInRange(v)) {
    fail(src, 'out_of_range', pos, '日時が扱える範囲 (0001-01-01T00:00:00Z から 275760-09-13T00:00:00Z まで) を超える')
  }
  return v
}

export function toDurationNumber(d: Dec, src: Source, pos: number): number {
  const v = decToNumber(d)
  if (!isDurationMsInRange(v)) fail(src, 'out_of_range', pos, '期間が扱える範囲 (絶対値が 2^53 − 1 ms まで) を超える')
  return v
}

function offsetOf(zone: Zone, ctx: Ctx, src: Source): number {
  const o = zone.offset
  if (o === undefined) return ctx.off
  if (o.h > 23 || o.m > 59 || o.s > 59) {
    fail(src, 'invalid_datetime', o.pos, 'オフセットの時は 00–23、分と秒は 00–59 で書く')
  }
  const sec = o.h * 3600 + o.m * 60 + o.s
  return o.sign < 0 ? -sec || 0 : sec
}

// 値を検査せずにオフセットの秒を読む (評価で検査済みの箇所に使う)
function offsetOfUnchecked(zone: Zone, ctx: Ctx): number {
  const o = zone.offset
  if (o === undefined) return ctx.off
  const sec = o.h * 3600 + o.m * 60 + o.s
  return o.sign < 0 ? -sec || 0 : sec
}

// オフセット off で見た日付 (epoch day)
function epochDay(v: number, off: number): number {
  return Math.floor((Math.floor(v) + off * 1000) / MS_PER_DAY)
}

function clockMs(c: Clock): Dec {
  const whole = decInt(c.h * 3_600_000n + c.m * 60_000n + c.s * 1000n)
  if (c.frac === '') return whole
  return decAdd(whole, decMulInt({ m: BigInt(c.frac), e: c.frac.length }, 1000n))
}

// オフセット off での日付 days と、その日の 00:00 からの経過 timeMs から時点を求める
function fromLocal(days: bigint, timeMs: Dec, off: number): Dec {
  return decAdd(decInt(days * MS_PER_DAY_BIG - BigInt(off) * 1000n), timeMs)
}

// 起点が時刻だけの表記の端点に日付を補うための情報 (§4.3 の規則 5)
type TodBase = { readonly value: number; readonly n: bigint }

function evalAnchor(a: Anchor, ctx: Ctx, src: Source, tod: TodBase | undefined): number {
  switch (a.kind) {
    case 'now':
    case 'implicit':
      return ctx.now
    case 'epoch':
      return checkTs(decToNumber(a.amount), src, a.pos)
    case 'date': {
      if (a.month < 1n || a.month > 12n) fail(src, 'invalid_datetime', a.monthPos, '月は 1–12 で書く')
      if (a.day < 1n) fail(src, 'invalid_datetime', a.dayPos, '日は 1 以上で書く')
      const off = offsetOf(a.zone, ctx, src)
      const year = a.year ?? BigInt(civilFromDays(epochDay(ctx.now, off)).year)
      const days = daysFromCivil(year, a.month, a.day)
      const t = a.clock === undefined ? DEC_ZERO : clockMs(a.clock)
      return checkTs(decToNumber(fromLocal(days, t, off)), src, a.pos)
    }
    case 'tod': {
      const off = offsetOf(a.zone, ctx, src)
      const r = clockMs(a.clock)
      let day: number
      let t: Dec = r
      if (tod === undefined) {
        day = epochDay(ctx.now, off)
      } else {
        day = epochDay(tod.value, off)
        t = decSub(r, decInt(tod.n * MS_PER_DAY_BIG))
        if (decSign(t) < 0) t = decFloorMod(r, decInt(MS_PER_DAY_BIG))
      }
      return checkTs(decToNumber(fromLocal(BigInt(day), t, off)), src, a.pos)
    }
  }
}

function calAdd(v: number, op: AddOp & { kind: 'cal' }, off: number): number {
  const d0 = epochDay(v, off)
  const c = civilFromDays(d0)
  let days = BigInt(d0)
  if (op.months !== 0n) {
    const ym = BigInt(c.year) * 12n + BigInt(c.month - 1) + BigInt(op.sign) * op.months
    const ny = floorDiv(ym, 12n)
    const nm = floorMod(ym, 12n) + 1n
    const dim = daysInMonth(ny, nm)
    const nd = BigInt(c.day) > dim ? dim : BigInt(c.day)
    days = daysFromCivil(ny, nm, nd)
  }
  days += BigInt(op.sign) * op.days
  const delta = (days - BigInt(d0)) * MS_PER_DAY_BIG
  return v + Number(delta)
}

const WEEKDAY_INDEX = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 } as const

function truncate(v: number, unit: Op & { kind: 'trunc' }, off: number): number {
  const offMs = off * 1000
  const local = Math.floor(v) + offMs
  const day = Math.floor(local / MS_PER_DAY)
  const floorTo = (step: number) => local - (((local % step) + step) % step)
  let res: number
  switch (unit.unit) {
    case 's':
      res = floorTo(1000)
      break
    case 'm':
      res = floorTo(60_000)
      break
    case 'h':
      res = floorTo(3_600_000)
      break
    case 'D':
      res = day * MS_PER_DAY
      break
    case 'M': {
      const c = civilFromDays(day)
      res = Number(daysFromCivil(BigInt(c.year), BigInt(c.month), 1n)) * MS_PER_DAY
      break
    }
    case 'Y': {
      const c = civilFromDays(day)
      res = Number(daysFromCivil(BigInt(c.year), 1n, 1n)) * MS_PER_DAY
      break
    }
    default: {
      const back = (((weekdayOfDays(day) - WEEKDAY_INDEX[unit.unit]) % 7) + 7) % 7
      res = (day - back) * MS_PER_DAY
    }
  }
  return res - offMs
}

function setTime(v: number, clock: Clock, off: number): number {
  return decToNumber(fromLocal(BigInt(epochDay(v, off)), clockMs(clock), off))
}

export function evalOps(ops: readonly Op[], start: number, ctx: Ctx, src: Source): number {
  let v = start
  let i = 0
  while (i < ops.length) {
    const op = ops[i]
    if (op === undefined) break
    if (op.kind === 'dur') {
      // 暦の単位・切り捨て・T を挟まずに続く期間の項は、まとめて正確に合計してから 1 回だけ変換する (§4.2)
      let sum = DEC_ZERO
      let cur: Op | undefined = op
      while (cur !== undefined && cur.kind === 'dur') {
        sum = decAdd(sum, cur.sign < 0 ? decNeg(cur.amount) : cur.amount)
        i++
        cur = ops[i]
      }
      v = checkTs(v + toDurationNumber(sum, src, op.pos), src, op.pos)
      continue
    }
    i++
    switch (op.kind) {
      case 'cal':
        v = checkTs(calAdd(v, op, offsetOf(op.zone, ctx, src)), src, op.pos)
        break
      case 'trunc':
        v = checkTs(truncate(v, op, offsetOf(op.zone, ctx, src)), src, op.pos)
        break
      case 'time':
        v = checkTs(setTime(v, op.clock, offsetOf(op.zone, ctx, src)), src, op.pos)
        break
    }
  }
  return v
}

export function evalPoint(p: Point, ctx: Ctx, src: Source, tod?: TodBase): number {
  return evalOps(p.ops, evalAnchor(p.anchor, ctx, src, tod), ctx, src)
}

// ---------- 区間 (§4.3) ----------

// 区間の誤りを報告する場所。parseTimeRange では区間の文字列の中の位置、
// parseTimeRangeFromEnds と定義域では各端点の文字列 (§6 の TimeformError の input と index)
export type RangeSites = {
  readonly left: Source
  readonly right: Source
  readonly sep: readonly [Source, number]
  readonly leftStart: readonly [Source, number]
  readonly rightStart: readonly [Source, number]
}

export type ResolvedRange = { since: number | null; until: number | null }

const MISSING_SIGN_MESSAGE =
  '符号なしの項 (数と単位) で始まる区間の端点は、演算を含まない 1 項 (もう一方の端点からの長さ) だけを書ける。now を起点にするなら先頭に符号を付け (例: -1M/M..)、もう一方の端点を起点にするならその日時を書いて演算を続ける (例: 2026-06-15-1M/M..2026-06-15)'

const RANGE_WITHOUT_ANCHOR_MESSAGE =
  '区間の両方の端点が符号なしの項 (もう一方の端点からの長さ) なので、起点が決まらない。どちらかの端点を日時にする (例: -1M..2h)'

function isTodEndpoint(e: Endpoint | undefined): boolean {
  return e?.kind === 'abs' && e.point.anchor.kind === 'tod'
}

// 時刻だけの表記の端点の日付の基準になれる端点 (Absolute で、起点が time_of_day でない)
function isBaseEndpoint(e: Endpoint | undefined): e is Endpoint & { kind: 'abs' } {
  return e?.kind === 'abs' && e.point.anchor.kind !== 'tod'
}

// 基準の端点で最後に書かれた時刻が 24 時間以上になって繰り上げた日数 n (§4.3 の規則 5)
function carryDays(p: Point): bigint {
  const carry = (c: Clock) => (c.h * 3600n + c.m * 60n + c.s) / 86400n
  let n = 0n
  if (p.anchor.kind === 'date' && p.anchor.clock !== undefined) n = carry(p.anchor.clock)
  for (const op of p.ops) {
    if (op.kind === 'time') n = carry(op.clock)
    else if (op.kind === 'trunc' && op.unit !== 'h' && op.unit !== 'm' && op.unit !== 's') n = 0n
  }
  return n
}

// 基準の端点の中で最後にオフセットを使った箇所のオフセット (§4.3 の規則 5)
function lastOffsetUsed(p: Point, ctx: Ctx): number {
  let off = ctx.off
  if (p.anchor.kind === 'date') off = offsetOfUnchecked(p.anchor.zone, ctx)
  for (const op of p.ops) {
    if (op.kind === 'time' || op.kind === 'cal' || (op.kind === 'trunc' && op.unit !== 's')) {
      off = offsetOfUnchecked(op.zone, ctx)
    }
  }
  return off
}

// 値を計算せずに調べられる欄の誤り (月・日・オフセットの範囲) を左から順に調べる
function staticCheck(e: Endpoint, ctx: Ctx, src: Source): void {
  const zones: Zone[] = []
  if (e.kind === 'dur') {
    if (e.op.kind === 'cal') zones.push(e.op.zone)
  } else if (e.kind === 'abs') {
    const a = e.point.anchor
    if (a.kind === 'date') {
      if (a.month < 1n || a.month > 12n) fail(src, 'invalid_datetime', a.monthPos, '月は 1–12 で書く')
      if (a.day < 1n) fail(src, 'invalid_datetime', a.dayPos, '日は 1 以上で書く')
      zones.push(a.zone)
    } else if (a.kind === 'tod') {
      zones.push(a.zone)
    }
    for (const op of e.point.ops) {
      if (op.kind !== 'dur') zones.push(op.zone)
    }
  }
  for (const z of zones) offsetOf(z, ctx, src)
}

function applyDuration(op: AddOp, side: 1 | -1, base: number, ctx: Ctx, src: Source): number {
  return evalOps([{ ...op, sign: side }], base, ctx, src)
}

export function resolveRange(left: Endpoint | undefined, right: Endpoint | undefined, ctx: Ctx, sites: RangeSites): ResolvedRange {
  // 1. 式の形だけで決まる誤り
  if (left?.kind === 'missing_sign') fail(sites.leftStart[0], 'missing_sign', sites.leftStart[1], MISSING_SIGN_MESSAGE)
  if (right?.kind === 'missing_sign') fail(sites.rightStart[0], 'missing_sign', sites.rightStart[1], MISSING_SIGN_MESSAGE)
  if (left?.kind === 'dur' && right?.kind === 'dur') fail(sites.sep[0], 'range_without_anchor', sites.sep[1], RANGE_WITHOUT_ANCHOR_MESSAGE)

  // 2. 端点の値 (左の端点、右の端点の順)
  const evalIndependent = (e: Endpoint | undefined, side: 1 | -1, src: Source): number | null => {
    if (e === undefined) return null
    if (e.kind === 'dur') return applyDuration(e.op, side, ctx.now, ctx, src)
    if (e.kind === 'abs') return evalPoint(e.point, ctx, src)
    return null
  }
  const evalDependent = (e: Endpoint, side: 1 | -1, other: Endpoint & { kind: 'abs' }, otherValue: number, src: Source): number => {
    if (e.kind === 'dur') return applyDuration(e.op, side, otherValue, ctx, src)
    if (e.kind === 'abs') return evalPoint(e.point, ctx, src, { value: otherValue, n: carryDays(other.point) })
    return otherValue
  }
  // Duration はもう一方の Absolute を起点にし (規則 2)、時刻だけの表記の端点は基準の端点から日付を補う (規則 5)
  const dependsOn = (e: Endpoint | undefined, other: Endpoint | undefined): other is Endpoint & { kind: 'abs' } =>
    e !== undefined && other?.kind === 'abs' && (e.kind === 'dur' || (isTodEndpoint(e) && isBaseEndpoint(other)))

  let since: number | null
  let until: number | null
  if (left !== undefined && dependsOn(left, right)) {
    // 左の端点が右の端点の値を使う。右の端点の誤りより先に、左の端点で値を使わずに分かる誤りを報告する
    let rv: number
    try {
      rv = evalPoint(right.point, ctx, sites.right)
    } catch (e) {
      staticCheck(left, ctx, sites.left)
      throw e
    }
    since = evalDependent(left, -1, right, rv, sites.left)
    until = rv
  } else {
    since = evalIndependent(left, -1, sites.left)
    if (right !== undefined && dependsOn(right, left)) until = evalDependent(right, 1, left, since ?? ctx.now, sites.right)
    else until = evalIndependent(right, 1, sites.right)
  }

  // 3. 2 つの端点を組にして決まる誤り
  const checkClock = (e: Endpoint | undefined, other: Endpoint | undefined, site: readonly [Source, number]) => {
    if (e?.kind !== 'abs' || e.point.anchor.kind !== 'tod' || !isBaseEndpoint(other)) return
    const mine = offsetOfUnchecked(e.point.anchor.zone, ctx)
    const theirs = lastOffsetUsed(other.point, ctx)
    if (mine !== theirs) {
      fail(
        site[0],
        'clock_mismatch',
        site[1],
        `時刻だけの表記の端点のオフセット (${formatOffsetSeconds(mine)}) が、日付を補うもう一方の端点のオフセット (${formatOffsetSeconds(theirs)}) と違うので、どの日の時刻かが決まらない。どちらかの端点に日付を書くか、同じオフセットで書く (例: 2026-01-01T23:00+09:00..27:00+09:00)`,
      )
    }
  }
  checkClock(left, right, sites.leftStart)
  checkClock(right, left, sites.rightStart)

  return { since, until }
}

// 定義域との共通部分 (§4.4)
export function intersect(r: ResolvedRange, domain: ResolvedRange): ResolvedRange {
  const since = r.since === null ? domain.since : domain.since === null ? r.since : Math.max(r.since, domain.since)
  const until = r.until === null ? domain.until : domain.until === null ? r.until : Math.min(r.until, domain.until)
  return { since, until }
}
