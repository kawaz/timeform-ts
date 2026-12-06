// 評価器。構文木 (ast.ts) を日時・期間の値に解決する (§4)。版をまたいで共有する。
// 値の表現 (ms の number、ns の bigint など) と、表現への変換・範囲は Numeric<T> で版ごとに与える。
// 規則 (演算の順、暦の計算、区間の端点の解決、エラーの分類と報告の順) はここだけに書く。

import type { AddOp, Anchor, Clock, Endpoint, Op, Point, Zone } from './ast.ts'
import { civilFromDays, daysFromCivil, daysInMonth, MS_PER_DAY_BIG, weekdayOfDays } from './calendar.ts'
import { type Dec, DEC_ZERO, decAdd, decFloorMod, decInt, decMulInt, decNeg, decSign, decSub, floorDiv, floorMod } from './decimal.ts'
import { fail, type Source } from './error.ts'
import { formatOffsetSeconds } from './parser.ts'

// 版ごとの値の表現 T (日時と期間に同じ型を使う)。式の中の数は ms 単位の 10 進 (Dec) で渡す
export type Numeric<T> = {
  // 期間の式の値を実装の期間の型にする (§4.1)
  duration(ms: Dec): T
  // epoch の項の値 (1970-01-01T00:00:00Z からの経過) を日時にする (§4.2)
  epoch(ms: Dec): T
  // オフセット off (秒) での日付 days の 00:00 から timeMs (0 以上) 経過した時点。小数秒の扱いは §4.2 の日時の表記と同じ
  fromLocal(days: bigint, timeMs: Dec, off: number): T
  // オフセット off で見た日付 (epoch day)
  epochDay(v: T, off: number): number
  // オフセット off で見た年・月・日・時・分・秒を、stepMs (1 秒、1 分、1 時間) の単位まで切り捨てる
  floorLocal(v: T, off: number, stepMs: number): T
  // 暦日 days 日分の経過時間を足す (固定のオフセットでは 1 暦日は 24 時間)
  addDays(v: T, days: bigint): T
  add(a: T, b: T): T
  max(a: T, b: T): T
  min(a: T, b: T): T
  isTimestampInRange(v: T): boolean
  isDurationInRange(v: T): boolean
  readonly timestampRangeMessage: string
  readonly durationRangeMessage: string
}

export type Ctx<T> = { readonly now: T; readonly off: number } // off はオフセットの秒

export type ResolvedRange<T> = { since: T | null; until: T | null }

// 区間の誤りを報告する場所。parseTimeRange では区間の文字列の中の位置、
// parseTimeRangeFromEnds と定義域では各端点の文字列 (§6 の TimeformError の input と index)
export type RangeSites = {
  readonly left: Source
  readonly right: Source
  readonly sep: readonly [Source, number]
  readonly leftStart: readonly [Source, number]
  readonly rightStart: readonly [Source, number]
}

// 起点が時刻だけの表記の端点に日付を補うための情報 (§4.3 の規則 5)
type TodBase<T> = { readonly value: T; readonly n: bigint }

const MISSING_SIGN_MESSAGE =
  '符号なしの項 (数と単位) で始まる区間の端点は、演算を含まない 1 項 (もう一方の端点からの長さ) だけを書ける。now を起点にするなら先頭に符号を付け (例: -1M/M..)、もう一方の端点を起点にするならその日時を書いて演算を続ける (例: 2026-06-15-1M/M..2026-06-15)'

const RANGE_WITHOUT_ANCHOR_MESSAGE =
  '区間の両方の端点が符号なしの項 (もう一方の端点からの長さ) なので、起点が決まらない。どちらかの端点を日時にする (例: -1M..2h)'

const WEEKDAY_INDEX = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 } as const

function offsetOf(zone: Zone, off: number, src: Source): number {
  const o = zone.offset
  if (o === undefined) return off
  if (o.h > 23 || o.m > 59 || o.s > 59) {
    fail(src, 'invalid_datetime', o.pos, 'オフセットの時は 00–23、分と秒は 00–59 で書く')
  }
  const sec = o.h * 3600 + o.m * 60 + o.s
  return o.sign < 0 ? -sec || 0 : sec
}

// 値を検査せずにオフセットの秒を読む (評価で検査済みの箇所に使う)
function offsetOfUnchecked(zone: Zone, off: number): number {
  const o = zone.offset
  if (o === undefined) return off
  const sec = o.h * 3600 + o.m * 60 + o.s
  return o.sign < 0 ? -sec || 0 : sec
}

function clockMs(c: Clock): Dec {
  const whole = decInt(c.h * 3_600_000n + c.m * 60_000n + c.s * 1000n)
  if (c.frac === '') return whole
  return decAdd(whole, decMulInt({ m: BigInt(c.frac), e: c.frac.length }, 1000n))
}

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
function lastOffsetUsed(p: Point, off: number): number {
  let used = off
  if (p.anchor.kind === 'date') used = offsetOfUnchecked(p.anchor.zone, off)
  for (const op of p.ops) {
    if (op.kind === 'time' || op.kind === 'cal' || (op.kind === 'trunc' && op.unit !== 's')) {
      used = offsetOfUnchecked(op.zone, off)
    }
  }
  return used
}

// 値を計算せずに調べられる欄の誤り (月・日・オフセットの範囲) を左から順に調べる
function staticCheck(e: Endpoint, off: number, src: Source): void {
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
  for (const z of zones) offsetOf(z, off, src)
}

export class Evaluator<T> {
  readonly num: Numeric<T>

  constructor(num: Numeric<T>) {
    this.num = num
  }

  private checkTs(v: T, src: Source, pos: number): T {
    if (!this.num.isTimestampInRange(v)) fail(src, 'out_of_range', pos, this.num.timestampRangeMessage)
    return v
  }

  // 期間の式の値を実装の期間の型にし、範囲を調べる (§4.1)
  toDuration(d: Dec, src: Source, pos: number): T {
    const v = this.num.duration(d)
    if (!this.num.isDurationInRange(v)) fail(src, 'out_of_range', pos, this.num.durationRangeMessage)
    return v
  }

  private evalAnchor(a: Anchor, ctx: Ctx<T>, src: Source, tod: TodBase<T> | undefined): T {
    const num = this.num
    switch (a.kind) {
      case 'now':
      case 'implicit':
        return ctx.now
      case 'epoch':
        return this.checkTs(num.epoch(a.amount), src, a.pos)
      case 'date': {
        if (a.month < 1n || a.month > 12n) fail(src, 'invalid_datetime', a.monthPos, '月は 1–12 で書く')
        if (a.day < 1n) fail(src, 'invalid_datetime', a.dayPos, '日は 1 以上で書く')
        const off = offsetOf(a.zone, ctx.off, src)
        const year = a.year ?? BigInt(civilFromDays(num.epochDay(ctx.now, off)).year)
        const days = daysFromCivil(year, a.month, a.day)
        const t = a.clock === undefined ? DEC_ZERO : clockMs(a.clock)
        return this.checkTs(num.fromLocal(days, t, off), src, a.pos)
      }
      case 'tod': {
        const off = offsetOf(a.zone, ctx.off, src)
        const r = clockMs(a.clock)
        let day: number
        let t: Dec = r
        if (tod === undefined) {
          day = num.epochDay(ctx.now, off)
        } else {
          day = num.epochDay(tod.value, off)
          t = decSub(r, decInt(tod.n * MS_PER_DAY_BIG))
          if (decSign(t) < 0) t = decFloorMod(r, decInt(MS_PER_DAY_BIG))
        }
        return this.checkTs(num.fromLocal(BigInt(day), t, off), src, a.pos)
      }
    }
  }

  private calAdd(v: T, op: AddOp & { kind: 'cal' }, off: number): T {
    const d0 = this.num.epochDay(v, off)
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
    return this.num.addDays(v, days - BigInt(d0))
  }

  private truncate(v: T, unit: Op & { kind: 'trunc' }, off: number): T {
    const num = this.num
    switch (unit.unit) {
      case 's':
        return num.floorLocal(v, off, 1000)
      case 'm':
        return num.floorLocal(v, off, 60_000)
      case 'h':
        return num.floorLocal(v, off, 3_600_000)
    }
    const day = num.epochDay(v, off)
    let target: bigint
    switch (unit.unit) {
      case 'D':
        target = BigInt(day)
        break
      case 'M': {
        const c = civilFromDays(day)
        target = daysFromCivil(BigInt(c.year), BigInt(c.month), 1n)
        break
      }
      case 'Y': {
        const c = civilFromDays(day)
        target = daysFromCivil(BigInt(c.year), 1n, 1n)
        break
      }
      default: {
        const back = (((weekdayOfDays(day) - WEEKDAY_INDEX[unit.unit]) % 7) + 7) % 7
        target = BigInt(day - back)
      }
    }
    return num.fromLocal(target, DEC_ZERO, off)
  }

  private setTime(v: T, clock: Clock, off: number): T {
    return this.num.fromLocal(BigInt(this.num.epochDay(v, off)), clockMs(clock), off)
  }

  evalOps(ops: readonly Op[], start: T, ctx: Ctx<T>, src: Source): T {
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
        v = this.checkTs(this.num.add(v, this.toDuration(sum, src, op.pos)), src, op.pos)
        continue
      }
      i++
      switch (op.kind) {
        case 'cal':
          v = this.checkTs(this.calAdd(v, op, offsetOf(op.zone, ctx.off, src)), src, op.pos)
          break
        case 'trunc':
          v = this.checkTs(this.truncate(v, op, offsetOf(op.zone, ctx.off, src)), src, op.pos)
          break
        case 'time':
          v = this.checkTs(this.setTime(v, op.clock, offsetOf(op.zone, ctx.off, src)), src, op.pos)
          break
      }
    }
    return v
  }

  evalPoint(p: Point, ctx: Ctx<T>, src: Source, tod?: TodBase<T>): T {
    return this.evalOps(p.ops, this.evalAnchor(p.anchor, ctx, src, tod), ctx, src)
  }

  // ---------- 区間 (§4.3) ----------

  private applyDuration(op: AddOp, side: 1 | -1, base: T, ctx: Ctx<T>, src: Source): T {
    return this.evalOps([{ ...op, sign: side }], base, ctx, src)
  }

  resolveRange(left: Endpoint | undefined, right: Endpoint | undefined, ctx: Ctx<T>, sites: RangeSites): ResolvedRange<T> {
    // 1. 式の形だけで決まる誤り
    if (left?.kind === 'missing_sign') fail(sites.leftStart[0], 'missing_sign', sites.leftStart[1], MISSING_SIGN_MESSAGE)
    if (right?.kind === 'missing_sign') fail(sites.rightStart[0], 'missing_sign', sites.rightStart[1], MISSING_SIGN_MESSAGE)
    if (left?.kind === 'dur' && right?.kind === 'dur') fail(sites.sep[0], 'range_without_anchor', sites.sep[1], RANGE_WITHOUT_ANCHOR_MESSAGE)

    // 2. 端点の値 (左の端点、右の端点の順)
    const evalIndependent = (e: Endpoint | undefined, side: 1 | -1, src: Source): T | null => {
      if (e === undefined) return null
      if (e.kind === 'dur') return this.applyDuration(e.op, side, ctx.now, ctx, src)
      if (e.kind === 'abs') return this.evalPoint(e.point, ctx, src)
      return null
    }
    const evalDependent = (e: Endpoint, side: 1 | -1, other: Endpoint & { kind: 'abs' }, otherValue: T, src: Source): T => {
      if (e.kind === 'dur') return this.applyDuration(e.op, side, otherValue, ctx, src)
      if (e.kind === 'abs') return this.evalPoint(e.point, ctx, src, { value: otherValue, n: carryDays(other.point) })
      return otherValue
    }
    // Duration はもう一方の Absolute を起点にし (規則 2)、時刻だけの表記の端点は基準の端点から日付を補う (規則 5)
    const dependsOn = (e: Endpoint | undefined, other: Endpoint | undefined): other is Endpoint & { kind: 'abs' } =>
      e !== undefined && other?.kind === 'abs' && (e.kind === 'dur' || (isTodEndpoint(e) && isBaseEndpoint(other)))

    let since: T | null
    let until: T | null
    if (left !== undefined && dependsOn(left, right)) {
      // 左の端点が右の端点の値を使う。右の端点の誤りより先に、左の端点で値を使わずに分かる誤りを報告する
      let rv: T
      try {
        rv = this.evalPoint(right.point, ctx, sites.right)
      } catch (e) {
        staticCheck(left, ctx.off, sites.left)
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
      const mine = offsetOfUnchecked(e.point.anchor.zone, ctx.off)
      const theirs = lastOffsetUsed(other.point, ctx.off)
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
  intersect(r: ResolvedRange<T>, domain: ResolvedRange<T>): ResolvedRange<T> {
    const since = r.since === null ? domain.since : domain.since === null ? r.since : this.num.max(r.since, domain.since)
    const until = r.until === null ? domain.until : domain.until === null ? r.until : this.num.min(r.until, domain.until)
    return { since, until }
  }
}
