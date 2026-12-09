// 期間の表示 (仕様「期間の表示」) と再解釈できる形 (仕様「正規化」の期間)。
// 値は最短の 10 進数 (decimalDigits) にしてから、ns の個数の数字列と ns 未満の数字列に分け、
// 単位の大きさ (ns の整数) で 1 桁ずつ割る筆算で分解・丸めを行う (2^53 を超える個数も数字列のまま扱う)

import { decimalDigits } from './digits.ts'

export type Unit = 'w' | 'd' | 'h' | 'm' | 's' | 'ms' | 'us' | 'ns'
export type RoundingMode = 'trunc' | 'expand' | 'halfExpand' | 'ceil' | 'floor' | 'halfEven'
export type FormatDurationOptions = {
  maxUnits?: number | undefined // 既定 2
  maxUnit?: Unit | undefined // 既定 'd'
  minUnit?: Unit | undefined // 既定 's'
  digits?: number | undefined // 既定 0
  padUnits?: boolean | undefined // 既定 false
  padFirstUnit?: '0' | ' ' | undefined // 既定は埋めない
  padDigits?: boolean | undefined // 既定 false
  roundingMode?: RoundingMode | undefined // 既定 'trunc'
}

const UNITS: readonly Unit[] = ['w', 'd', 'h', 'm', 's', 'ms', 'us', 'ns']
// 各単位の ns の数 (いずれも 2^53 未満なので、1 桁ずつの筆算の途中の値も 2^53 に収まる)
const UNIT_NS: readonly number[] = [604_800_000_000_000, 86_400_000_000_000, 3_600_000_000_000, 60_000_000_000, 1_000_000_000, 1_000_000, 1000, 1]
const ROUNDING_MODES: readonly RoundingMode[] = ['trunc', 'expand', 'halfExpand', 'ceil', 'floor', 'halfEven']
const IDX_D = 1
const IDX_S = 4
const IDX_NS = 7

function unitNs(k: number): number {
  return UNIT_NS[k] ?? 1
}

// ---------- 数字列の演算 ----------

// 数字列 n を d (2^53 / 10 未満の正の整数) で割る筆算。[商の数字列, 余り]
function divmod(n: string, d: number): readonly [string, number] {
  let q = ''
  let r = 0
  for (const ch of n) {
    const x = r * 10 + (ch.charCodeAt(0) - 48)
    let digit = Math.floor(x / d)
    if (digit * d > x) digit--
    else if ((digit + 1) * d <= x) digit++
    r = x - digit * d
    q += digit
  }
  return [q.replace(/^0+(?=\d)/, ''), r]
}

// 数字列に 1 を足す (数字列の上の繰り上げ)
function increment(n: string): string {
  let i = n.length - 1
  while (i >= 0 && n.charAt(i) === '9') i--
  return i < 0 ? `1${'0'.repeat(n.length)}` : `${n.slice(0, i)}${String.fromCharCode(n.charCodeAt(i) + 1)}${'0'.repeat(n.length - i - 1)}`
}

function isZero(n: string): boolean {
  return /^0*$/.test(n)
}

// 絶対値を ns の個数の数字列と、ns 未満の小数部の数字列にする
function toNs(d: number): { readonly ns: string; readonly below: string } {
  const { int, frac } = decimalDigits(d)
  return { ns: `${int}${frac.padEnd(6, '0').slice(0, 6)}`.replace(/^0+(?=\d)/, ''), below: frac.slice(6) }
}

// 単位 k の個数 c (数字列) を、maxIdx から k までの各単位の個数に分ける (k より小さい単位は 0)
function decompose(c: string, k: number, maxIdx: number): string[] {
  const comps = UNITS.map(() => '0')
  let rest = c
  for (let j = maxIdx; j < k; j++) {
    const [q, r] = divmod(rest, unitNs(j) / unitNs(k))
    comps[j] = q
    rest = String(r)
  }
  comps[k] = rest
  return comps
}

// ---------- 期間の表示 ----------

type Resolved = {
  maxUnits: number
  maxIdx: number
  minIdx: number
  digits: number
  padUnits: boolean
  padFirstUnit: '0' | ' ' | undefined
  padDigits: boolean
  roundingMode: RoundingMode
}

function unitIndex(u: Unit): number {
  const k = UNITS.indexOf(u)
  if (k < 0) throw new RangeError(`Invalid unit: ${u}`)
  return k
}

function resolveOptions(o: FormatDurationOptions): Resolved {
  const maxUnits = o.maxUnits ?? 2
  const digits = o.digits ?? 0
  const roundingMode = o.roundingMode ?? 'trunc'
  const padFirstUnit = o.padFirstUnit
  if (!Number.isInteger(maxUnits) || maxUnits < 1) throw new RangeError(`Invalid maxUnits: ${maxUnits}`)
  if (!Number.isInteger(digits) || digits < 0) throw new RangeError(`Invalid digits: ${digits}`)
  if (!ROUNDING_MODES.includes(roundingMode)) throw new RangeError(`Invalid roundingMode: ${roundingMode}`)
  if (padFirstUnit !== undefined && padFirstUnit !== '0' && padFirstUnit !== ' ') throw new RangeError(`Invalid padFirstUnit: ${padFirstUnit}`)
  let maxIdx = o.maxUnit === undefined ? undefined : unitIndex(o.maxUnit)
  let minIdx = o.minUnit === undefined ? undefined : unitIndex(o.minUnit)
  if (maxIdx !== undefined && minIdx !== undefined) {
    if (maxIdx > minIdx) throw new RangeError(`maxUnit ${o.maxUnit} is smaller than minUnit ${o.minUnit}`)
  } else if (maxIdx !== undefined) {
    // 片方だけを指定して省いた側の既定値と矛盾する場合は、省いた側を指定した側と同じ単位にする
    minIdx = Math.max(maxIdx, IDX_S)
  } else if (minIdx !== undefined) {
    maxIdx = Math.min(minIdx, IDX_D)
  }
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

// 手順 1 の単位の選択。選んだ単位の範囲 [first, last] (last が打ち切り位置)
function selectUnits(comps: readonly string[], o: Resolved): readonly [first: number, last: number] {
  for (let k = o.maxIdx; k <= o.minIdx; k++) {
    if (!isZero(comps[k] ?? '0')) {
      const last = Math.min(k + o.maxUnits - 1, o.minIdx)
      return [Math.max(o.maxIdx, last - o.maxUnits + 1), last]
    }
  }
  // 0 でない単位が minUnit 以上にない場合は、minUnit から上へ maxUnits 個
  return [Math.max(o.maxIdx, o.minIdx - o.maxUnits + 1), o.minIdx]
}

// 打ち切り位置の端数 (余り r と、その後ろの数字列 more を合わせた値を、刻み size で割った 0 以上 1 未満の値) を 1/2 と比べる
function compareHalf(r: number, more: string, size: number): number {
  const twice = r * 2
  if (twice > size) return 1
  if (twice + 2 <= size) return -1
  if (twice === size) return isZero(more) ? 0 : 1
  // twice === size - 1: 残りの数字列 more (0.more) を 0.5 と比べる
  const m = more.replace(/0+$/, '')
  return m === '5' ? 0 : m > '5' ? 1 : -1
}

// 絶対値を丸めの刻みで切り上げるか (丸めは符号付きの値に対して行う)
function roundsUp(mode: RoundingMode, negative: boolean, q: string, r: number, more: string, size: number): boolean {
  if (r === 0 && isZero(more)) return false
  switch (mode) {
    case 'trunc':
      return false
    case 'expand':
      return true
    case 'ceil':
      return !negative
    case 'floor':
      return negative
    case 'halfExpand':
      return compareHalf(r, more, size) >= 0
    case 'halfEven': {
      const c = compareHalf(r, more, size)
      return c > 0 || (c === 0 && (q.charCodeAt(q.length - 1) - 48) % 2 === 1)
    }
  }
}

function durationArg(d: number): number {
  if (!(Math.abs(d) <= Number.MAX_SAFE_INTEGER)) throw new RangeError(`Invalid duration: ${d}`)
  return d
}

// 期間を表示用の文字列にする (仕様「期間の表示」)。不正なオプションと値は RangeError
export function formatDuration(d: number, opts?: FormatDurationOptions): string {
  const value = durationArg(d)
  const o = resolveOptions(opts ?? {})
  const { ns, below } = toNs(value)
  // 1. 単位を選ぶ
  const k = selectUnits(decompose(ns, IDX_NS, o.maxIdx), o)[1]
  // 2. 打ち切り位置 k で丸める。k が minUnit なら小数部 digits 桁の位置
  const dg = k === o.minIdx ? o.digits : 0
  const [q, r] = divmod(`${ns}${below.padEnd(dg, '0').slice(0, dg)}`, unitNs(k))
  const negative = value < 0
  const n = roundsUp(o.roundingMode, negative, q, r, below.slice(dg), unitNs(k)) ? increment(q) : q
  // n は単位 k の 10^-dg の個数。単位 k の個数と小数部の数字列に分ける
  const count = n.length > dg ? n.slice(0, n.length - dg) : '0'
  const fracDigits = n.length > dg ? n.slice(n.length - dg) : n.padStart(dg, '0')
  // 3. 丸めた後の値で単位の選択をやり直し、文字列にする
  const comps = decompose(count, k, o.maxIdx)
  const [first, last] = selectUnits(comps, o)
  let frac = last === o.minIdx ? fracDigits : ''
  if (!o.padDigits) frac = frac.replace(/0+$/, '')
  let out = ''
  for (let j = first; j <= last; j++) {
    let num = comps[j] ?? '0'
    if (j === first) {
      if (o.padFirstUnit !== undefined) num = num.padStart(j <= IDX_S ? 2 : 3, o.padFirstUnit)
    } else if (o.padUnits) {
      num = num.padStart(j === IDX_D ? 1 : j <= IDX_S ? 2 : 3, '0')
    }
    out += `${num}${j === last && frac !== '' ? `.${frac}` : ''}${UNITS[j] ?? ''}`
  }
  // 丸めた値が 0 なら符号を付けない
  return negative && !(isZero(count) && isZero(fracDigits)) ? `-${out}` : out
}

// 期間を再解釈できる形にする (仕様「正規化」: "1h30m"、"0s-1h30m"、"0.8ns")。不正な値は RangeError
export function stringifyDuration(d: number): string {
  const value = durationArg(d)
  const { ns, below } = toNs(value)
  const comps = decompose(ns, IDX_NS, IDX_D)
  const sub = below.replace(/0+$/, '')
  let out = ''
  for (let j = IDX_D; j < IDX_NS; j++) {
    const c = comps[j] ?? '0'
    if (!isZero(c)) out += `${c}${UNITS[j] ?? ''}`
  }
  const nsCount = comps[IDX_NS] ?? '0'
  if (!isZero(nsCount) || sub !== '') out += `${nsCount}${sub === '' ? '' : `.${sub}`}ns`
  if (out === '') return '0s'
  return value < 0 ? `0s-${out}` : out
}
