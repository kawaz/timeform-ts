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

// ms: ms の整数の合計、ns: ns の整数の合計、extra: 整数で計算できなかった項の ms の合計 (number の小数)
export type Sum = { ms: number; ns: number; extra: number }

export function newSum(): Sum {
  return { ms: 0, ns: 0, extra: 0 }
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
  const [q, kq] = reduced(f, k, nsMul)
  if (!Number.isSafeInteger(q)) {
    // 途中の整数が 2^53 を超える項 (有効数字が 15 桁を超える小数部) は number の小数の値にする
    sum.extra += (sign * Number(`0.${fd}`) * nsMul) / 1e6
  } else if (q % 10 ** kq === 0) {
    addNs(sum, sign * (q / 10 ** kq))
  } else {
    // ns でも整数にならない項 (0.4ns) は、整数どうしの割り算 1 回で ms の number にする
    sum.extra += (sign * q) / 10 ** (kq + 6)
  }
}

// 合計を ms の number にする。整数の部分は割り算 1 回で変換し、整数で計算できなかった項を最後に足す
export function sumValue(sum: Sum): number {
  const big = sum.ms * 1e6
  const t = big + sum.ns
  const base = Number.isSafeInteger(big) && Number.isSafeInteger(t) ? t / 1e6 : sum.ms + sum.ns / 1e6
  return base + sum.extra + 0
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
