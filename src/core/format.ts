// 出力 (仕様「出力と正規化」)。版をまたいで共有する。値は ms 単位の 10 進 (Dec) で受け取る
// (小数も持てる実装は最短の 10 進数 (仕様「日時の出力」) にしたもの、整数で持つ実装は精度の整数倍の値そのもの)

import { civilFromDays, MS_PER_DAY_BIG } from './calendar.ts'
import {
  type Dec,
  decAbs,
  decAdd,
  decFloorDiv,
  decInt,
  decMulInt,
  decRoundToIncrement,
  decSign,
  decSub,
  decToParts,
  pow10,
  type RoundingMode,
} from './decimal.ts'
import { formatOffsetSeconds } from './parser.ts'

// ---------- 日時 (仕様「日時の出力」) ----------

// epoch からの ms の値 v を、オフセット off (秒) の RFC 3339 の形にする。小数秒は v の桁から末尾の 0 を削った形
export function formatTimestampDec(v: Dec, off: number): string {
  const local = decAdd(v, decInt(BigInt(off) * 1000n))
  const days = decFloorDiv(local, decInt(MS_PER_DAY_BIG))
  const rem = decSub(local, decInt(days * MS_PER_DAY_BIG)) // 0 以上 1 日未満
  const { int: msOfDay, frac: subMs } = decToParts(rem)
  const c = civilFromDays(Number(days))
  const h = msOfDay / 3_600_000n
  const mi = (msOfDay / 60_000n) % 60n
  const s = (msOfDay / 1000n) % 60n
  const ms = msOfDay % 1000n
  const fracDigits = (ms.toString().padStart(3, '0') + subMs).replace(/0+$/, '')
  const p2 = (n: bigint | number) => String(n).padStart(2, '0')
  const year = c.year >= 0 && c.year <= 9999 ? String(c.year).padStart(4, '0') : String(c.year)
  return `${year}-${p2(c.month)}-${p2(c.day)}T${p2(h)}:${p2(mi)}:${p2(s)}${fracDigits === '' ? '' : `.${fracDigits}`}${formatOffsetSeconds(off)}`
}

// ---------- 期間 (仕様「期間の表示」) ----------

export type Unit = 'w' | 'd' | 'h' | 'm' | 's' | 'ms' | 'us' | 'ns'

export type FormatDurationOptions = {
  maxUnits?: number | undefined
  maxUnit?: Unit | undefined
  minUnit?: Unit | undefined
  digits?: number | undefined
  padUnits?: boolean | undefined
  padFirstUnit?: '0' | ' ' | undefined
  padDigits?: boolean | undefined
  roundingMode?: RoundingMode | undefined
}

const UNITS: readonly Unit[] = ['w', 'd', 'h', 'm', 's', 'ms', 'us', 'ns']
const UNIT_MS: readonly Dec[] = [
  { m: 604_800_000n, e: 0 },
  { m: 86_400_000n, e: 0 },
  { m: 3_600_000n, e: 0 },
  { m: 60_000n, e: 0 },
  { m: 1000n, e: 0 },
  { m: 1n, e: 0 },
  { m: 1n, e: 3 },
  { m: 1n, e: 6 },
]
const IDX_D = 1
const IDX_S = 4
const IDX_NS = 7
const ROUNDING_MODES: readonly RoundingMode[] = ['trunc', 'expand', 'halfExpand', 'ceil', 'floor', 'halfEven']

function unitMs(k: number): Dec {
  const u = UNIT_MS[k]
  if (u === undefined) throw new RangeError(`unit index out of range: ${k}`)
  return u
}

function unitIndex(u: string, name: string): number {
  const k = UNITS.findIndex((x) => x === u)
  if (k < 0) throw new RangeError(`${name} は ${UNITS.join(' / ')} のどれか (${u})`)
  return k
}

type ResolvedOptions = {
  maxUnits: number
  maxIdx: number
  minIdx: number
  digits: number
  padUnits: boolean
  padFirstUnit: '0' | ' ' | undefined
  padDigits: boolean
  roundingMode: RoundingMode
}

function resolveOptions(o: FormatDurationOptions): ResolvedOptions {
  const maxUnits = o.maxUnits ?? 2
  if (!Number.isInteger(maxUnits) || maxUnits < 1) throw new RangeError(`maxUnits は 1 以上の整数 (${maxUnits})`)
  const digits = o.digits ?? 0
  if (!Number.isInteger(digits) || digits < 0) throw new RangeError(`digits は 0 以上の整数 (${digits})`)
  let maxIdx = o.maxUnit === undefined ? undefined : unitIndex(o.maxUnit, 'maxUnit')
  let minIdx = o.minUnit === undefined ? undefined : unitIndex(o.minUnit, 'minUnit')
  if (maxIdx !== undefined && minIdx !== undefined) {
    if (maxIdx > minIdx) throw new RangeError(`maxUnit (${o.maxUnit}) が minUnit (${o.minUnit}) より小さい単位なので、選べる単位がない`)
  } else if (maxIdx !== undefined) {
    // 省いた側の既定値が指定した側と矛盾する場合は、指定した側と同じ単位にする
    minIdx = Math.max(maxIdx, IDX_S)
  } else if (minIdx !== undefined) {
    maxIdx = Math.min(minIdx, IDX_D)
  }
  const padFirstUnit = o.padFirstUnit
  if (padFirstUnit !== undefined && padFirstUnit !== '0' && padFirstUnit !== ' ') {
    throw new RangeError(`padFirstUnit は '0' か ' ' (${String(padFirstUnit)})`)
  }
  const roundingMode = o.roundingMode ?? 'trunc'
  if (!ROUNDING_MODES.includes(roundingMode)) throw new RangeError(`roundingMode は ${ROUNDING_MODES.join(' / ')} のどれか (${roundingMode})`)
  return {
    maxUnits,
    maxIdx: maxIdx ?? IDX_D,
    minIdx: minIdx ?? IDX_S,
    digits,
    padUnits: o.padUnits ?? false,
    padFirstUnit,
    padDigits: o.padDigits ?? false,
    roundingMode,
  }
}

// abs (0 以上) を maxIdx 以下の各単位に分解する。comps[k] は単位 k の整数の値、rest は ns より下の端数
function decompose(abs: Dec, maxIdx: number): { comps: bigint[]; rest: Dec } {
  const comps: bigint[] = Array.from({ length: UNITS.length }, () => 0n)
  let rest = abs
  for (let k = maxIdx; k <= IDX_NS; k++) {
    const q = decFloorDiv(rest, unitMs(k))
    comps[k] = q
    rest = decSub(rest, decMulInt(unitMs(k), q))
  }
  return { comps, rest }
}

// 手順 1 の単位の選択。選んだ単位の範囲 [first, last] (last が打ち切り位置)
function selectUnits(comps: readonly bigint[], o: ResolvedOptions): { first: number; last: number } {
  let f = -1
  for (let k = o.maxIdx; k <= o.minIdx; k++) {
    if ((comps[k] ?? 0n) !== 0n) {
      f = k
      break
    }
  }
  if (f < 0) {
    return { first: Math.max(o.maxIdx, o.minIdx - o.maxUnits + 1), last: o.minIdx }
  }
  const last = Math.min(f + o.maxUnits - 1, o.minIdx)
  const first = Math.max(o.maxIdx, last - o.maxUnits + 1)
  return { first, last }
}

function padWidth(k: number): number {
  return k <= IDX_S ? 2 : 3
}

function followerPadWidth(k: number): number {
  return k === IDX_D ? 1 : padWidth(k)
}

export function formatDurationDec(value: Dec, opts: FormatDurationOptions): string {
  const o = resolveOptions(opts)
  // 1. 単位を選ぶ
  const first = selectUnits(decompose(decAbs(value), o.maxIdx).comps, o)
  // 2. 打ち切り位置で丸める
  const atMin = first.last === o.minIdx
  const inc = atMin ? { m: unitMs(first.last).m, e: unitMs(first.last).e + o.digits } : unitMs(first.last)
  const rounded = decRoundToIncrement(value, inc, o.roundingMode)
  // 3. 丸めた後の値で単位の選択をやり直し、文字列にする
  const { comps } = decompose(decAbs(rounded), o.maxIdx)
  const sel = selectUnits(comps, o)
  let fracStr = ''
  if (sel.last === o.minIdx && o.digits > 0) {
    // 打ち切り位置より下の値 (丸めたので digits 桁で割り切れる)
    let below = decAbs(rounded)
    for (let k = o.maxIdx; k <= sel.last; k++) below = decSub(below, decMulInt(unitMs(k), comps[k] ?? 0n))
    const scaled = decFloorDiv(decMulInt(below, pow10(o.digits)), unitMs(sel.last))
    fracStr = scaled.toString().padStart(o.digits, '0')
    if (!o.padDigits) fracStr = fracStr.replace(/0+$/, '')
  }
  let out = ''
  for (let k = sel.first; k <= sel.last; k++) {
    let num = (comps[k] ?? 0n).toString()
    if (k === sel.first) {
      if (o.padFirstUnit !== undefined) num = num.padStart(padWidth(k), o.padFirstUnit)
    } else if (o.padUnits) {
      num = num.padStart(followerPadWidth(k), '0')
    }
    if (k === sel.last && fracStr !== '') num += `.${fracStr}`
    out += num + (UNITS[k] ?? '')
  }
  return (decSign(rounded) < 0 ? '-' : '') + out
}

// ---------- 正規化 (仕様「正規化」) ----------

export function normalizeDurationDec(value: Dec): string {
  if (decSign(value) === 0) return '0s'
  const { comps, rest } = decompose(decAbs(value), IDX_D)
  let out = ''
  for (let k = IDX_D; k < IDX_NS; k++) {
    const c = comps[k] ?? 0n
    if (c !== 0n) out += `${c}${UNITS[k] ?? ''}`
  }
  // ns より下の端数は ns の小数部にする
  const ns = comps[IDX_NS] ?? 0n
  const { frac } = decToParts(decMulInt(rest, pow10(6)))
  if (ns !== 0n || frac !== '') out += `${ns}${frac === '' ? '' : `.${frac}`}ns`
  return decSign(value) < 0 ? `0s-${out}` : out
}
