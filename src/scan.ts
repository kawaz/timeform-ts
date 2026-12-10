// 先頭からの字句読み取り (数字列・単位) と、数と単位の合計 (仕様「字句」「単位と項の基本規則」「期間の評価」)

import { TimeformError } from './error.ts'

export const MAX_INPUT_LENGTH = 256

// 入力は 256 code points まで (仕様「字句」)。超えたら 257 文字目の位置で syntax
export function checkLength(s: string): void {
  let count = 0
  let index = 0
  for (const ch of s) {
    if (++count > MAX_INPUT_LENGTH) throw new TimeformError('syntax', 'too_long', s, index)
    index += ch.length
  }
}

export function isDigit(c: string): boolean {
  return c.length === 1 && c >= '0' && c <= '9'
}

// 位置 i から続く ASCII 数字の並びの終わり
export function runEnd(s: string, i: number): number {
  let j = i
  while (isDigit(s.charAt(j))) j++
  return j
}

// ---------- 単位 ----------

export type DurUnit = 'w' | 'd' | 'h' | 'm' | 's' | 'ms' | 'us' | 'ns'
export type CalUnit = 'Y' | 'M' | 'D'

// dur: 期間の単位、cal: 暦の単位、bad: 期間の単位ではないが字句として認識して最長一致の対象に含め、正しい短い形 (第 3 要素) を案内する綴り
export type UnitToken =
  | readonly [text: string, kind: 'dur', unit: DurUnit]
  | readonly [text: string, kind: 'bad', unit: DurUnit]
  | readonly [text: string, kind: 'cal', unit: CalUnit]

// 最長一致のため長い順に並べる
const UNIT_TOKENS: readonly UnitToken[] = [
  ['milliseconds', 'bad', 'ms'],
  ['microseconds', 'bad', 'us'],
  ['nanoseconds', 'bad', 'ns'],
  ['millisec', 'bad', 'ms'],
  ['microsec', 'bad', 'us'],
  ['minutes', 'bad', 'm'],
  ['seconds', 'bad', 's'],
  ['nanosec', 'bad', 'ns'],
  ['minute', 'bad', 'm'],
  ['millis', 'bad', 'ms'],
  ['micros', 'bad', 'us'],
  ['second', 'bad', 's'],
  ['weeks', 'bad', 'w'],
  ['hours', 'bad', 'h'],
  ['nanos', 'bad', 'ns'],
  ['week', 'bad', 'w'],
  ['days', 'bad', 'd'],
  ['hour', 'bad', 'h'],
  ['mins', 'bad', 'm'],
  ['secs', 'bad', 's'],
  ['msec', 'bad', 'ms'],
  ['usec', 'bad', 'us'],
  ['nsec', 'bad', 'ns'],
  ['day', 'bad', 'd'],
  ['hrs', 'bad', 'h'],
  ['min', 'bad', 'm'],
  ['sec', 'bad', 's'],
  ['hr', 'bad', 'h'],
  ['ms', 'dur', 'ms'],
  ['us', 'dur', 'us'],
  ['µs', 'dur', 'us'], // µs (MICRO SIGN)
  ['μs', 'dur', 'us'], // μs (GREEK SMALL LETTER MU)
  ['ns', 'dur', 'ns'],
  ['w', 'dur', 'w'],
  ['d', 'dur', 'd'],
  ['h', 'dur', 'h'],
  ['m', 'dur', 'm'],
  ['s', 'dur', 's'],
  ['Y', 'cal', 'Y'],
  ['M', 'cal', 'M'],
  ['D', 'cal', 'D'],
]

// 位置 i から始まる単位 (最長一致)
export function matchUnit(s: string, i: number): UnitToken | undefined {
  for (const t of UNIT_TOKENS) {
    if (s.startsWith(t[0], i)) return t
  }
  return undefined
}

// ---------- 数と単位の合計 (DESIGN「数値の読み取り」) ----------

// 単位の倍率。ms の整数倍率 (w〜ms) と ns の整数倍率 (全単位)
const MS_MUL: Readonly<Record<DurUnit, number>> = { w: 604_800_000, d: 86_400_000, h: 3_600_000, m: 60_000, s: 1000, ms: 1, us: 0, ns: 0 }
const NS_MUL: Readonly<Record<DurUnit, number>> = {
  w: 604_800_000_000_000,
  d: 86_400_000_000_000,
  h: 3_600_000_000_000,
  m: 60_000_000_000,
  s: 1_000_000_000,
  ms: 1_000_000,
  us: 1000,
  ns: 1,
}

// 10 の累乗の ns の倍率を持つ単位の桁数 (s は 10^9 ns)。小数部を数字列のまま ns の整数部と ns 未満に分けられる
const NS_EXP: Readonly<Record<DurUnit, number>> = { w: -1, d: -1, h: -1, m: -1, s: 9, ms: 6, us: 3, ns: 0 }

// ms: ms の整数の合計、ns: ns の整数の合計、
// sub: ns でも整数にならない項の ns 未満の端数 (sign × 0.digits ns)。1 つだけなら 10 進の文字列を組んで 1 回だけ number にする。
// subs: そのような項の数 (2 つ目以降は extra に足す)、extra: 整数で計算できなかった値の ms の合計 (number の小数)
export type Sum = {
  ms: number
  ns: number
  sub: { readonly sign: 1 | -1; readonly digits: string } | undefined
  subs: number
  extra: number
}

export function newSum(): Sum {
  return { ms: 0, ns: 0, sub: undefined, subs: 0, extra: 0 }
}

// 整数 n (ms の整数倍) を ms の合計に足す。合計が 2^53 を超えるなら number の小数の値として extra に足す
function addMs(sum: Sum, n: number): void {
  const next = sum.ms + n
  if (Number.isSafeInteger(n) && Number.isSafeInteger(next)) sum.ms = next
  else sum.extra += n
}

// 整数 n (ns の整数倍) を ns の合計に足す
function addNs(sum: Sum, n: number): void {
  const next = sum.ns + n
  if (Number.isSafeInteger(n) && Number.isSafeInteger(next)) sum.ns = next
  else sum.extra += n / 1e6
}

// ns 未満の端数 sign × 0.digits ns の ms の number (ms の 10 進の文字列にして 1 回だけ変換する)
function subMs(sign: 1 | -1, digits: string): number {
  return sign * Number(`0.000000${digits}`)
}

// ns の整数部 intNs (数字列) と ns 未満の数字列 digits (末尾の 0 は削ったもの) を持つ値を、符号 sign を付けて足す
function addNsWithSub(sum: Sum, sign: 1 | -1, intNs: string, digits: string): void {
  addNs(sum, sign * Number(intNs === '' ? '0' : intNs))
  if (digits === '') return
  if (sum.subs++ === 0) {
    sum.sub = { sign, digits }
    return
  }
  // 2 つ目以降は number の小数の値にする (DESIGN「数値の読み取り」の、ns 未満の端数を持つ項が 2 つ以上ある場合)
  if (sum.sub !== undefined) sum.extra += subMs(sum.sub.sign, sum.sub.digits)
  sum.sub = undefined
  sum.extra += subMs(sign, digits)
}

// 小数部 (k 桁の整数 f) と倍率 mul の積 f × mul / 10^k の分子と k。掛ける前に、mul が 10 で割り切れる間
// mul を 10 で割って k を減らす (途中の整数を小さく保つ。1.0000001h の小数部は 1 × 360000 ns)
function reduced(f: number, k: number, mul: number): readonly [num: number, k: number] {
  let u = mul
  let kk = k
  while (kk > 0 && u % 10 === 0) {
    u /= 10
    kk--
  }
  return [f * u, kk]
}

// 数 (整数部 int、小数部 frac の数字列) と単位の積を、符号 sign を付けて sum に足す
export function addTerm(sum: Sum, int: string, frac: string, unit: DurUnit, sign: 1 | -1): void {
  const msMul = MS_MUL[unit]
  const nsMul = NS_MUL[unit]
  // 整数部: w〜ms は ms の合計、us・ns は ns の合計
  const n = Number(int)
  if (msMul !== 0) addMs(sum, sign * n * msMul)
  else addNs(sum, sign * n * nsMul)
  // 小数部: 末尾の 0 を削り、ms で整数になれば ms の合計、ns で整数になれば ns の合計に足す
  const fd = frac.replace(/0+$/, '')
  if (fd === '') return
  const f = Number(fd)
  const k = fd.length
  if (msMul !== 0) {
    const [p, kp] = reduced(f, k, msMul)
    if (Number.isSafeInteger(p) && p % 10 ** kp === 0) return addMs(sum, sign * (p / 10 ** kp))
  }
  const e = NS_EXP[unit]
  if (e >= 0) {
    // ns の倍率が 10 の累乗の単位は、小数部の数字列を e 桁で ns の整数部と ns 未満に分ける (有効数字の桁数によらず正確)
    return addNsWithSub(sum, sign, fd.slice(0, e).padEnd(e, '0'), fd.slice(e))
  }
  const [q, kq] = reduced(f, k, nsMul)
  if (!Number.isSafeInteger(q)) {
    // 途中の整数が 2^53 を超える項 (有効数字が 15 桁を超える小数部) は number の小数の値にする
    sum.extra += (sign * Number(`0.${fd}`) * nsMul) / 1e6
    return
  }
  // q / 10^kq ns を数字列で ns の整数部と ns 未満に分ける
  const qs = String(q).padStart(kq + 1, '0')
  addNsWithSub(sum, sign, qs.slice(0, qs.length - kq), qs.slice(qs.length - kq).replace(/0+$/, ''))
}

// 10^k − d (d は k 桁の 0 でない数字列) の k 桁の数字列。末尾の 0 は削る
function complement(d: string): string {
  const j = d.search(/0*$/) - 1 // 最後の 0 でない桁
  let out = ''
  for (let i = 0; i < j; i++) out += String(9 - Number(d.charAt(i)))
  return `${out}${10 - Number(d.charAt(j))}`
}

// 合計を ms の number にする。ns 未満の端数が 1 つだけなら、ns の整数の合計とその数字列から 10 進の文字列を組んで
// Number で 1 回だけ変換する。それ以外は整数の部分を割り算 1 回で変換し、整数で計算できなかった値を最後に足す
export function sumValue(sum: Sum): number {
  const big = sum.ms * 1e6
  const t = big + sum.ns
  const exact = Number.isSafeInteger(big) && Number.isSafeInteger(t)
  const sub = sum.sub
  if (sub !== undefined && exact) {
    // t + sign × 0.digits ns。符号が違えば 1 ns 借りて補数にする
    const same = t === 0 || t > 0 === sub.sign > 0
    const intNs = String(Math.abs(t) - (same ? 0 : 1)).padStart(7, '0')
    const digits = same ? sub.digits : complement(sub.digits)
    const neg = t < 0 || (t === 0 && sub.sign < 0)
    return Number(`${neg ? '-' : ''}${intNs.slice(0, -6)}.${intNs.slice(-6)}${digits}`) + sum.extra + 0
  }
  const base = exact ? t / 1e6 : sum.ms + sum.ns / 1e6
  return base + sum.extra + (sub === undefined ? 0 : subMs(sub.sign, sub.digits)) + 0
}

// 位置 i から数 (\d+ ("." \d+)?) を読む。[整数部の終わり, 数の終わり] (小数部がなければ同じ位置)
export function readNumber(s: string, i: number): readonly [intEnd: number, end: number] {
  const intEnd = runEnd(s, i)
  return s.charAt(intEnd) === '.' && isDigit(s.charAt(intEnd + 1)) ? [intEnd, runEnd(s, intEnd + 1)] : [intEnd, intEnd]
}

// 期間の単位だけの項 ((number unit)+。期間の式の term と epoch の term) を位置 i から読んで sum に足し、読み終えた位置を返す
export function scanDurTerm(s: string, i: number, sum: Sum, sign: 1 | -1, epoch: boolean): number {
  let j = i
  do {
    const [intEnd, end] = readNumber(s, j)
    const u = matchUnit(s, end)
    if (u === undefined) throw new TimeformError('syntax', epoch ? 'epoch_missing_unit' : 'missing_unit', s, end)
    if (u[1] === 'bad') throw new TimeformError('syntax', 'misspelled_unit', s, end)
    if (u[1] === 'cal') throw new TimeformError('syntax', epoch ? 'calendar_in_epoch' : 'calendar_in_duration', s, end)
    addTerm(sum, s.slice(j, intEnd), s.slice(intEnd + 1, end), u[2], sign)
    j = end + u[0].length
  } while (isDigit(s.charAt(j)))
  return j
}

// 期間の範囲: 絶対値が 2^53 − 1 ms 以内 (DESIGN「値の範囲」)
export function isDurationInRange(v: number): boolean {
  return v >= -Number.MAX_SAFE_INTEGER && v <= Number.MAX_SAFE_INTEGER
}
