// 日時の式 (仕様の文法の point) の構文解析と、now (ms)・オフセット (秒) による評価。
// コンテキストを知らず、now とオフセットだけを受け取る。エラーは kind・reason・input・index だけで作る (案内文は explain.ts)

import { fromLocal, isTimestampInRange, localDate, MS_PER_DAY, monthsToDays } from './calendar.ts'
import { type ErrorKind, type ErrorReason, TimeformError } from './error.ts'
import {
  addTerm,
  checkLength,
  type CalUnit,
  type DurUnit,
  isDigit,
  isDurationInRange,
  matchUnit,
  newSum,
  readNumber,
  runEnd,
  type Sum,
  scanDurTerm,
  sumValue,
} from './scan.ts'

// ---------- 構文木 ----------

// 書かれたオフセット。欄の範囲 (時 00–23、分と秒 00–59) は評価のときに調べる (invalid_datetime)
type OffsetLit = { readonly sign: 1 | -1; readonly h: number; readonly m: number; readonly s: number; readonly pos: number }

// 時刻の欄。frac は小数秒の数字列 (空なら小数秒なし)
type Clock = { readonly h: number; readonly m: number; readonly s: number; readonly frac: string }

// 期間の単位の 1 つの「数 + 単位」(評価のときに、続く期間の項とまとめて合計する)
type Term = { readonly int: string; readonly frac: string; readonly unit: DurUnit }

type TruncUnit = 'Y' | 'M' | 'D' | 'h' | 'm' | 's' | 'sun' | 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat'

export type DurOp = { readonly kind: 'dur'; readonly pos: number; readonly sign: 1 | -1; readonly terms: readonly Term[] }
export type CalOp = {
  readonly kind: 'cal'
  readonly pos: number
  readonly sign: 1 | -1
  readonly months: number
  readonly days: number
  readonly offset: OffsetLit | undefined
}
type TruncOp = { readonly kind: 'trunc'; readonly pos: number; readonly unit: TruncUnit; readonly offset: OffsetLit | undefined }
type TimeOp = { readonly kind: 'time'; readonly pos: number; readonly clock: Clock; readonly offset: OffsetLit | undefined }
export type AddOp = DurOp | CalOp
type Op = AddOp | TruncOp | TimeOp

type Anchor =
  | { readonly kind: 'now' | 'implicit'; readonly pos: number } // implicit は起点を省略した式 (offset_expr)
  | { readonly kind: 'epoch'; readonly pos: number; readonly sum: Sum }
  | {
      readonly kind: 'date'
      readonly pos: number
      readonly year: number | undefined // undefined は年を省いた月日
      readonly month: number
      readonly monthPos: number
      readonly day: number
      readonly dayPos: number
      readonly clock: Clock | undefined
      readonly offset: OffsetLit | undefined
    }
  | { readonly kind: 'tod'; readonly pos: number; readonly clock: Clock; readonly offset: OffsetLit | undefined }

// src は構文解析した文字列 (エラーの input)。位置はすべて src の中の位置
export type Point = { readonly src: string; readonly anchor: Anchor; readonly ops: readonly Op[] }

// ---------- 構文解析の状態 ----------

// range は区間の文字列を読んでいるか (.. で式を終える)
export type Parser = { readonly s: string; i: number; readonly range: boolean }

function fail(p: Parser, index: number, reason: ErrorReason): never {
  throw new TimeformError('syntax', reason, p.s, index)
}

function at(p: Parser, k = 0): string {
  return p.s.charAt(p.i + k)
}

export function atRangeSep(p: Parser): boolean {
  return p.range && at(p) === '.' && at(p, 1) === '.'
}

export function unexpected(p: Parser): never {
  const c = at(p)
  if (c === '') return fail(p, p.i, 'unexpected_end')
  if (c === ' ') return fail(p, p.i, 'unexpected_space')
  if (c === '.' && at(p, 1) === '.') return fail(p, p.i, p.range ? 'extra_range_separator' : 'range_separator_outside_range')
  if (c === 't') return fail(p, p.i, 'lowercase_time_op')
  return fail(p, p.i, 'unexpected_char')
}

export function expectEnd(p: Parser): void {
  if (p.i < p.s.length) unexpected(p)
}

function readDigits(p: Parser): string {
  const start = p.i
  p.i = runEnd(p.s, p.i)
  return p.s.slice(start, p.i)
}

// ---------- 数字で始まる入力の判定 (仕様「入力の判定と曖昧さの解消」) ----------

type DigitStart = 'ymd' | 'md' | 'tod' | 'duration' | 'basic' | 'bad'

export function digitStartKind(p: Parser): DigitStart {
  const s = p.s
  const ia = runEnd(s, p.i)
  const c1 = s.charAt(ia)
  if ((c1 === '-' || c1 === '/') && isDigit(s.charAt(ia + 1))) {
    const ib = runEnd(s, ia + 1)
    const c2 = s.charAt(ib)
    if ((c2 === '-' || c2 === '/') && isDigit(s.charAt(ib + 1))) {
      const k = readNumber(s, ib + 1)[1]
      if (matchUnit(s, k) === undefined && s.charAt(k) !== ':') return 'ymd'
    }
    return 'md'
  }
  if (c1 === ':') return 'tod'
  if (matchUnit(s, readNumber(s, p.i)[1]) !== undefined) return 'duration'
  const len = ia - p.i
  return len === 8 || len === 10 || len === 12 || len === 14 ? 'basic' : 'bad'
}

// ---------- 日時の式 ----------

export function parsePoint(p: Parser): Point {
  const start = p.i
  const c = at(p)
  if (c === '+' || c === '-' || c === '/' || c === 'T') {
    return { src: p.s, anchor: { kind: 'implicit', pos: start }, ops: parseOps(p, 'other') }
  }
  if (p.s.startsWith('now', start)) {
    p.i += 3
    return { src: p.s, anchor: { kind: 'now', pos: start }, ops: parseOps(p, 'now') }
  }
  if (c === '@') {
    p.i++
    const e = at(p)
    if (e === '-') fail(p, p.i, 'negative_epoch')
    if (e === '+') fail(p, p.i, 'signed_epoch')
    if (!isDigit(e)) fail(p, p.i, 'missing_epoch_term')
    const sum = newSum()
    p.i = scanDurTerm(p.s, p.i, sum, 1, true)
    return { src: p.s, anchor: { kind: 'epoch', pos: start, sum }, ops: parseOps(p, 'epoch') }
  }
  if (isDigit(c)) {
    const kind = digitStartKind(p)
    if (kind === 'duration') fail(p, start, 'duration_as_timestamp')
    const anchor = parseDigitAnchor(p, kind)
    return { src: p.s, anchor, ops: parseOps(p, 'other') }
  }
  if (c === '') fail(p, start, 'empty_timestamp')
  const word = /^[A-Za-z]+/.exec(p.s.slice(start))?.[0]
  if (word !== undefined) {
    if (word === 'today' || word === 'yesterday' || word === 'tomorrow') fail(p, start, 'relative_day_word')
    if (word.toLowerCase().startsWith('now')) fail(p, start, 'uppercase_now')
    if (word.startsWith('t')) fail(p, start, 'lowercase_time_op')
    fail(p, start, 'unknown_word')
  }
  return unexpected(p)
}

function parseDigitAnchor(p: Parser, kind: DigitStart): Anchor {
  const s = p.s
  const start = p.i
  switch (kind) {
    case 'ymd': {
      const ia = runEnd(s, start)
      const ib = runEnd(s, ia + 1)
      p.i = runEnd(s, ib + 1)
      return dateTail(p, start, Number(s.slice(start, ia)), ia + 1, ib, ib + 1, p.i, true, undefined)
    }
    case 'md': {
      const ia = runEnd(s, start)
      p.i = runEnd(s, ia + 1)
      return dateTail(p, start, undefined, start, ia, ia + 1, p.i, true, undefined)
    }
    case 'tod': {
      const clock = parseClock(p)
      return { kind: 'tod', pos: start, clock, offset: parseZone(p) }
    }
    case 'basic': {
      const end = runEnd(s, start)
      const len = end - start
      p.i = end
      if (len === 8) return dateTail(p, start, Number(s.slice(start, start + 4)), start + 4, start + 6, start + 6, start + 8, true, undefined)
      // yyyymmdd に続く hh、hhmm、hhmmss (clock_packed)。小数秒は 14 桁の後ろにだけ書ける
      const t = start + 8
      let frac = ''
      if (len === 14 && at(p) === '.' && isDigit(at(p, 1))) {
        p.i++
        frac = readDigits(p)
      }
      const clock: Clock = {
        h: Number(s.slice(t, t + 2)),
        m: len >= 12 ? Number(s.slice(t + 2, t + 4)) : 0,
        s: len >= 14 ? Number(s.slice(t + 4, t + 6)) : 0,
        frac,
      }
      return dateTail(p, start, Number(s.slice(start, start + 4)), start + 4, start + 6, start + 6, start + 8, false, clock)
    }
    default:
      return fail(p, start, 'bare_number')
  }
}

// 日付の欄 (月は [monthPos, monthEnd)、日は [dayPos, dayEnd)) に、区切りと時刻、オフセットと注記を続けて読む
function dateTail(
  p: Parser,
  pos: number,
  year: number | undefined,
  monthPos: number,
  monthEnd: number,
  dayPos: number,
  dayEnd: number,
  allowSep: boolean,
  packed: Clock | undefined,
): Anchor {
  let clock = packed
  if (allowSep) {
    const c = at(p)
    if ((c === 'T' || c === 't' || c === ' ') && isDigit(at(p, 1))) {
      p.i++
      clock = parseClock(p)
    } else if (c === ' ') {
      fail(p, p.i, 'space_without_time')
    }
  }
  const month = Number(p.s.slice(monthPos, monthEnd))
  const day = Number(p.s.slice(dayPos, dayEnd))
  return { kind: 'date', pos, year, month, monthPos, day, dayPos, clock, offset: parseZone(p) }
}

// clock か clock_basic (仕様「文法定義」)
function parseClock(p: Parser): Clock {
  const pos = p.i
  const run = readDigits(p)
  if (at(p) === ':') {
    p.i++
    if (!isDigit(at(p))) fail(p, p.i, 'missing_minute')
    const mi = readDigits(p)
    let ss = '0'
    let frac = ''
    if (at(p) === ':') {
      p.i++
      if (!isDigit(at(p))) fail(p, p.i, 'missing_second')
      ss = readDigits(p)
      if (at(p) === '.' && isDigit(at(p, 1))) {
        p.i++
        frac = readDigits(p)
      }
    }
    return { h: Number(run), m: Number(mi), s: Number(ss), frac }
  }
  switch (run.length) {
    case 1:
    case 2:
      return { h: Number(run), m: 0, s: 0, frac: '' }
    case 4:
      return { h: Number(run.slice(0, 2)), m: Number(run.slice(2, 4)), s: 0, frac: '' }
    case 6: {
      let frac = ''
      if (at(p) === '.' && isDigit(at(p, 1))) {
        p.i++
        frac = readDigits(p)
      }
      return { h: Number(run.slice(0, 2)), m: Number(run.slice(2, 4)), s: Number(run.slice(4, 6)), frac }
    }
    default:
      return fail(p, pos, 'clock_digits')
  }
}

// ---------- オフセットと角括弧の注記 (zone) ----------

// 位置 j からオフセットが始まるならその長さ。コロンなしのオフセットは、直後に数字・小数部・単位が続かない場合だけ
function offsetLengthAt(s: string, j: number): number {
  const c = s.charAt(j)
  if (c === 'Z' || c === 'z') return 1
  if (c !== '+' && c !== '-') return 0
  if (/^\d\d:\d\d/.test(s.slice(j + 1, j + 6))) {
    return s.charAt(j + 6) === ':' && isDigit(s.charAt(j + 7)) && isDigit(s.charAt(j + 8)) ? 9 : 6
  }
  const len = runEnd(s, j + 1) - (j + 1)
  if (len !== 4 && len !== 6) return 0
  const k = j + 1 + len
  if (s.charAt(k) === '.' && isDigit(s.charAt(k + 1))) return 0
  return matchUnit(s, k) === undefined ? 1 + len : 0
}

function parseZone(p: Parser): OffsetLit | undefined {
  let offset: OffsetLit | undefined
  const len = offsetLengthAt(p.s, p.i)
  if (len > 0) {
    const pos = p.i
    const digits = p.s.slice(pos + 1, pos + len).replaceAll(':', '')
    p.i += len
    offset =
      len === 1
        ? { sign: 1, h: 0, m: 0, s: 0, pos }
        : {
            sign: p.s.charAt(pos) === '-' ? -1 : 1,
            h: Number(digits.slice(0, 2)),
            m: Number(digits.slice(2, 4)),
            s: digits.length === 6 ? Number(digits.slice(4, 6)) : 0,
            pos,
          }
  }
  while (at(p) === '[') parseAnnotation(p)
  return offset
}

// 角括弧の注記は中身を見ずに読み捨てる。中に [ ] , を書けず、空の [] も書けない
function parseAnnotation(p: Parser): void {
  const pos = p.i
  p.i++
  const start = p.i
  for (;;) {
    const c = at(p)
    if (c === '') fail(p, pos, 'unclosed_annotation')
    if (c === ']') break
    if (c === '[') fail(p, p.i, 'bracket_in_annotation')
    if (c === ',') fail(p, p.i, 'comma_in_annotation')
    p.i++
  }
  if (p.i === start) fail(p, pos, 'empty_annotation')
  p.i++
}

// ---------- 演算 (point_op) ----------

// prev は演算列の直前のもの (now と epoch の直後のオフセットには専用の理由コードを使う)
export function parseOps(p: Parser, prev: 'now' | 'epoch' | 'other'): Op[] {
  const ops: Op[] = []
  let before = prev
  while (p.i < p.s.length && !atRangeSep(p)) {
    const c = at(p)
    if (c === '+' || c === '-') {
      const pos = p.i
      if (offsetLengthAt(p.s, pos) > 0) fail(p, pos, before === 'now' ? 'offset_after_now' : before === 'epoch' ? 'offset_after_epoch' : 'misplaced_offset')
      p.i++
      if (!isDigit(at(p))) fail(p, p.i, 'missing_term')
      ops.push(parseAddOpBody(p, pos, c === '-' ? -1 : 1))
    } else if (c === '/') {
      ops.push(parseTrunc(p))
    } else if (c === 'T') {
      const pos = p.i
      p.i++
      if (!isDigit(at(p))) fail(p, p.i, 'missing_time')
      const clock = parseClock(p)
      ops.push({ kind: 'time', pos, clock, offset: parseZone(p) })
    } else {
      unexpected(p)
    }
    before = 'other'
  }
  return ops
}

// 符号の後ろの point_term と zone。期間の単位だけの項か暦の単位だけの項 (1 つの項に混ぜない)
export function parseAddOpBody(p: Parser, pos: number, sign: 1 | -1): AddOp {
  const terms: Term[] = []
  let months = 0
  let days = 0
  let cal = false
  do {
    const numPos = p.i
    const [intEnd, end] = readNumber(p.s, p.i)
    const u = matchUnit(p.s, end)
    if (u === undefined) fail(p, end, 'missing_unit')
    if (u[1] === 'bad') fail(p, end, 'misspelled_unit')
    p.i = end + u[0].length
    if (u[1] === 'cal') {
      if (intEnd !== end) fail(p, numPos, 'fractional_calendar')
      if (terms.length > 0) fail(p, numPos, 'mixed_term')
      cal = true
      const n = Number(p.s.slice(numPos, intEnd))
      const unit: CalUnit = u[2]
      if (unit === 'Y') months += n * 12
      else if (unit === 'M') months += n
      else days += n
    } else {
      if (cal) fail(p, numPos, 'mixed_term')
      terms.push({ int: p.s.slice(numPos, intEnd), frac: p.s.slice(intEnd + 1, end), unit: u[2] })
    }
  } while (isDigit(at(p)))
  const offset = parseZone(p)
  if (cal) return { kind: 'cal', pos, sign, months, days, offset }
  if (offset !== undefined) fail(p, offset.pos, 'offset_after_elapsed')
  return { kind: 'dur', pos, sign, terms }
}

const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const

function parseTrunc(p: Parser): Op {
  const pos = p.i
  p.i++
  let unit: TruncUnit | undefined
  for (const name of WEEKDAYS) {
    if (p.s.startsWith(name, p.i)) {
      unit = name
      break
    }
  }
  if (unit === undefined) {
    const c = at(p)
    if (c === 'Y' || c === 'M' || c === 'D' || c === 'h' || c === 'm' || c === 's') unit = c
    else if (c === 'W' || c === 'w') fail(p, p.i, 'week_truncation')
    else if (c === 'd') fail(p, p.i, 'lowercase_day_truncation')
    else if (c === 'y') fail(p, p.i, 'lowercase_year_truncation')
    else fail(p, p.i, 'unknown_truncation')
  }
  p.i += unit.length
  const offset = parseZone(p)
  // /s の結果はオフセットで変わらない (オフセットは秒まで)
  if (unit === 's' && offset !== undefined) fail(p, offset.pos, 'offset_after_second_truncation')
  return { kind: 'trunc', pos, unit, offset }
}

// ---------- 評価 ----------

// 評価した値と、その値を作った式が最後に使ったオフセット (秒。仕様「解決時のオフセット」)
export type Resolved = { readonly v: number; readonly off: number }

// 起点が時刻だけの表記の端点に日付を補うための、基準の端点の値と繰り上げ日数 n (仕様「区間の端点の解決」の規則 5)
export type TodBase = { readonly v: number; readonly n: number }

function err(kind: ErrorKind, reason: ErrorReason, src: string, index: number): never {
  throw new TimeformError(kind, reason, src, index)
}

function checkTs(v: number, src: string, pos: number): number {
  if (!isTimestampInRange(v)) err('out_of_range', 'timestamp_out_of_range', src, pos)
  return v
}

function offsetOf(o: OffsetLit | undefined, ctxOff: number, src: string): number {
  if (o === undefined) return ctxOff
  if (o.h > 23 || o.m > 59 || o.s > 59) err('invalid_datetime', 'invalid_offset', src, o.pos)
  const sec = o.h * 3600 + o.m * 60 + o.s
  return o.sign < 0 ? -sec || 0 : sec
}

// 小数秒の数字列を ms にする。右を 0 で埋めた先頭 3 桁を ms の整数部、残りを ms の小数部として読む
function fracMs(frac: string): number {
  return frac === '' ? 0 : Number(`${frac.padEnd(3, '0').slice(0, 3)}.${frac.slice(3) || '0'}`)
}

// オフセット off で見た t の日付に、時・分・秒 (sec 秒) と小数秒 frac を設定した時点
function setClock(t: number, off: number, sec: number, frac: string): number {
  const d = localDate(Math.floor(t), off)
  return fromLocal(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 0, 0, sec, 0, off) + fracMs(frac)
}

function clockSec(c: Clock): number {
  return c.h * 3600 + c.m * 60 + c.s
}

function evalAnchor(a: Anchor, now: number, ctxOff: number, src: string, tod: TodBase | undefined): Resolved {
  switch (a.kind) {
    case 'now':
    case 'implicit':
      return { v: now, off: ctxOff }
    case 'epoch':
      return { v: checkTs(sumValue(a.sum), src, a.pos), off: ctxOff }
    case 'date': {
      if (a.month < 1 || a.month > 12) err('invalid_datetime', 'invalid_month', src, a.monthPos)
      if (a.day < 1) err('invalid_datetime', 'invalid_day', src, a.dayPos)
      const off = offsetOf(a.offset, ctxOff, src)
      const year = a.year ?? localDate(Math.floor(now), off).getUTCFullYear()
      const c = a.clock
      const v = fromLocal(year, a.month - 1, a.day, 0, 0, c === undefined ? 0 : clockSec(c), 0, off) + fracMs(c?.frac ?? '')
      return { v: checkTs(v, src, a.pos), off }
    }
    case 'tod': {
      const off = offsetOf(a.offset, ctxOff, src)
      let sec = clockSec(a.clock)
      if (tod !== undefined) {
        // 基準の端点の時刻が繰り上げた日数 n を差し引く (負なら r mod 24h)
        const t = sec - tod.n * 86_400
        sec = t < 0 ? sec % 86_400 : t
      }
      return { v: checkTs(setClock(tod?.v ?? now, off, sec, a.clock.frac), src, a.pos), off }
    }
  }
}

// 演算を左から順に適用する。off は直前までに最後に使ったオフセット
export function evalOps(ops: readonly Op[], start: Resolved, ctxOff: number, src: string): Resolved {
  let v = start.v
  let used = start.off
  let i = 0
  while (i < ops.length) {
    const op = ops[i]
    if (op === undefined) break
    if (op.kind === 'dur') {
      // 暦の単位・切り捨て・T を挟まずに続く期間の項は、まとめて合計してから 1 回だけ変換する (仕様「加減算」)
      const sum = newSum()
      let cur: Op | undefined = op
      while (cur !== undefined && cur.kind === 'dur') {
        for (const t of cur.terms) addTerm(sum, t.int, t.frac, t.unit, cur.sign)
        cur = ops[++i]
      }
      const d = sumValue(sum)
      if (!isDurationInRange(d)) err('out_of_range', 'duration_out_of_range', src, op.pos)
      v = checkTs(v + d, src, op.pos)
      continue
    }
    i++
    const off = offsetOf(op.offset, ctxOff, src)
    const t = Math.floor(v)
    switch (op.kind) {
      case 'cal': {
        // 年と月 (合わせて月数) を動かして末日に収めてから、暦日を動かす。結果は元の値に移動日数 × 24h を足した値
        const days = (op.months === 0 ? 0 : monthsToDays(t, off, op.sign * op.months)) + op.sign * op.days
        v = v + days * MS_PER_DAY
        used = off
        break
      }
      case 'trunc':
        v = truncate(t, op.unit, off)
        if (op.unit !== 's') used = off
        break
      case 'time':
        v = setClock(t, off, clockSec(op.clock), op.clock.frac)
        used = off
        break
    }
    checkTs(v, src, op.pos)
  }
  return { v, off: used }
}

// 切り捨て。年・月・日・時・分・秒の値に分け、単位より下を最小値にする (小数部は捨てる)
function truncate(t: number, unit: TruncUnit, off: number): number {
  if (unit === 's' || unit === 'm' || unit === 'h' || unit === 'D') {
    const local = t + off * 1000
    const step = unit === 's' ? 1000 : unit === 'm' ? 60_000 : unit === 'h' ? 3_600_000 : MS_PER_DAY
    return local - (((local % step) + step) % step) - off * 1000
  }
  const d = localDate(t, off)
  const y = d.getUTCFullYear()
  if (unit === 'Y') return fromLocal(y, 0, 1, 0, 0, 0, 0, off)
  if (unit === 'M') return fromLocal(y, d.getUTCMonth(), 1, 0, 0, 0, 0, off)
  // 曜日名は、その日を含めて直前のその曜日の 00:00
  const back = (d.getUTCDay() - WEEKDAYS.indexOf(unit) + 7) % 7
  return fromLocal(y, d.getUTCMonth(), d.getUTCDate() - back, 0, 0, 0, 0, off)
}

export function evalPoint(pt: Point, now: number, ctxOff: number, tod?: TodBase): Resolved {
  return evalOps(pt.ops, evalAnchor(pt.anchor, now, ctxOff, pt.src, tod), ctxOff, pt.src)
}

// 基準の端点で最後に書かれた時刻が 24 時間以上になって繰り上げた日数 n。その時刻より後に日以上の切り捨てがあれば 0
export function carryDays(pt: Point): number {
  let n = 0
  const a = pt.anchor
  if (a.kind === 'date' && a.clock !== undefined) n = Math.floor(clockSec(a.clock) / 86_400)
  for (const op of pt.ops) {
    if (op.kind === 'time') n = Math.floor(clockSec(op.clock) / 86_400)
    else if (op.kind === 'trunc' && op.unit !== 'h' && op.unit !== 'm' && op.unit !== 's') n = 0
  }
  return n
}

// 起点が時刻だけの表記 (time_of_day) か
export function isTodPoint(pt: Point): boolean {
  return pt.anchor.kind === 'tod'
}

// 時刻だけの表記の起点に書かれたオフセット (無ければコンテキストのオフセット)
export function todOffset(pt: Point, ctxOff: number): number {
  return pt.anchor.kind === 'tod' ? offsetOf(pt.anchor.offset, ctxOff, pt.src) : ctxOff
}

// 日時の式の文字列 1 つを構文解析する (長さの検査を含む)
export function parsePointString(s: string): Point {
  checkLength(s)
  const p: Parser = { s, i: 0, range: false }
  const pt = parsePoint(p)
  expectEnd(p)
  return pt
}
