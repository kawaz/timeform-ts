// 10 進の値を正確に扱うための小さな演算群。
// 値は m × 10^-e (m は bigint、e は 0 以上の整数) で表す。
// 式に書かれた数を 10 進のまま正確に合計し (仕様「数値型と精度」「期間の評価」)、最後に 1 回だけ number に変換するために使う。

export type Dec = { readonly m: bigint; readonly e: number }

const pow10Cache: bigint[] = [1n]

export function pow10(n: number): bigint {
  let v = pow10Cache[n]
  if (v !== undefined) return v
  let last = pow10Cache.length - 1
  let acc = pow10Cache[last] ?? 1n
  while (last < n) {
    acc *= 10n
    last++
    pow10Cache[last] = acc
  }
  v = acc
  return v
}

export const DEC_ZERO: Dec = { m: 0n, e: 0 }
const DEC_ONE: Dec = { m: 1n, e: 0 }

export function decInt(m: bigint): Dec {
  return { m, e: 0 }
}

// "123" と "45" から 123.45 を作る (frac は空でもよい)
export function decFromDigits(intPart: string, fracPart: string): Dec {
  return { m: BigInt(intPart + fracPart), e: fracPart.length }
}

function align(a: Dec, b: Dec): [bigint, bigint, number] {
  if (a.e === b.e) return [a.m, b.m, a.e]
  if (a.e > b.e) return [a.m, b.m * pow10(a.e - b.e), a.e]
  return [a.m * pow10(b.e - a.e), b.m, b.e]
}

export function decAdd(a: Dec, b: Dec): Dec {
  const [x, y, e] = align(a, b)
  return { m: x + y, e }
}

export function decSub(a: Dec, b: Dec): Dec {
  const [x, y, e] = align(a, b)
  return { m: x - y, e }
}

export function decNeg(a: Dec): Dec {
  return { m: -a.m, e: a.e }
}

export function decMul(a: Dec, b: Dec): Dec {
  return { m: a.m * b.m, e: a.e + b.e }
}

export function decMulInt(a: Dec, k: bigint): Dec {
  return { m: a.m * k, e: a.e }
}

export function decCmp(a: Dec, b: Dec): -1 | 0 | 1 {
  const [x, y] = align(a, b)
  return x < y ? -1 : x > y ? 1 : 0
}

export function decSign(a: Dec): -1 | 0 | 1 {
  return a.m < 0n ? -1 : a.m > 0n ? 1 : 0
}

export function decAbs(a: Dec): Dec {
  return a.m < 0n ? decNeg(a) : a
}

export function floorDiv(a: bigint, b: bigint): bigint {
  const q = a / b
  return (a % b !== 0n && (a < 0n) !== (b < 0n)) ? q - 1n : q
}

export function floorMod(a: bigint, b: bigint): bigint {
  const r = a % b
  return (r !== 0n && (r < 0n) !== (b < 0n)) ? r + b : r
}

// floor(a / unit)。unit は正
export function decFloorDiv(a: Dec, unit: Dec): bigint {
  const [x, y] = align(a, unit)
  return floorDiv(x, y)
}

// a - unit × floor(a / unit) (0 以上 unit 未満)
export function decFloorMod(a: Dec, unit: Dec): Dec {
  const q = decFloorDiv(a, unit)
  return decSub(a, decMulInt(unit, q))
}

export type RoundingMode = 'trunc' | 'expand' | 'halfExpand' | 'ceil' | 'floor' | 'halfEven'

// a を inc (正) の整数倍に丸める
export function decRoundToIncrement(a: Dec, inc: Dec, mode: RoundingMode): Dec {
  const [x, y, e] = align(a, inc)
  const q = floorDiv(x, y) // 負の無限大方向
  const r = x - q * y // 0 <= r < y
  let n: bigint
  if (r === 0n) {
    n = q
  } else {
    const neg = x < 0n
    const lower = q
    const upper = q + 1n
    switch (mode) {
      case 'floor':
        n = lower
        break
      case 'ceil':
        n = upper
        break
      case 'trunc':
        n = neg ? upper : lower
        break
      case 'expand':
        n = neg ? lower : upper
        break
      case 'halfExpand':
      case 'halfEven': {
        const twice = r * 2n
        if (twice < y) n = lower
        else if (twice > y) n = upper
        else if (mode === 'halfExpand') n = neg ? lower : upper
        else n = floorMod(lower, 2n) === 0n ? lower : upper
        break
      }
    }
  }
  return { m: n * y, e }
}

function bitLength(x: bigint): number {
  return x === 0n ? 0 : x.toString(2).length
}

// 最も近い number に変換する (最も近い値が 2 つあれば偶数への丸め。IEEE 754 の既定)。
// Design rationale: Number("…") による変換は、有効数字が 20 桁を超えると ECMAScript の仕様上
// 実装依存の丸めを許すので (RoundMVResult)、仕様「数値型と精度」の「最も近い値」を保証するため自前で丸める。
export function decToNumber(a: Dec): number {
  if (a.m === 0n) return 0
  const neg = a.m < 0n
  const p = neg ? -a.m : a.m
  const q = pow10(a.e)
  // N = floor(p × 2^s / q) が 54 ビット (2^53 <= N < 2^54) になる s を求める
  let s = 54 - (bitLength(p) - bitLength(q))
  let n: bigint
  let rem: bigint
  for (;;) {
    const num = s >= 0 ? p << BigInt(s) : p
    const den = s >= 0 ? q : q << BigInt(-s)
    n = num / den
    rem = num % den
    const bl = bitLength(n)
    if (bl === 54) break
    s += 54 - bl
  }
  let mant = n >> 1n
  const guard = (n & 1n) === 1n
  const sticky = rem !== 0n
  if (guard && (sticky || (mant & 1n) === 1n)) mant += 1n
  let exp = 1 - s // 値 = mant × 2^exp
  if (mant === 1n << 53n) {
    mant >>= 1n
    exp += 1
  }
  // 53 ビットの仮数と指数から組み立てる。非正規化数の範囲は扱う値に現れないので、そこだけ文字列経由に任せる
  if (exp + 52 < -1022) {
    const r = Number(`${p}e-${a.e}`)
    return neg ? -r : r
  }
  let v = Number(mant)
  let rest = exp
  while (rest > 0) {
    const step = Math.min(rest, 1000)
    v *= 2 ** step
    rest -= step
  }
  while (rest < 0) {
    const step = Math.max(rest, -1000)
    v *= 2 ** step
    rest -= step
  }
  return neg ? -v : v
}

// number を最短の 10 進数 (JS が number を文字列にするときと同じ。仕様「日時の出力」) として Dec にする
export function decFromNumber(x: number): Dec {
  const str = String(x)
  const match = /^(-?)(\d+)(?:\.(\d+))?(?:e([+-]\d+))?$/.exec(str)
  if (match === null) throw new RangeError(`not a finite number: ${str}`)
  const sign = match[1] === '-' ? -1n : 1n
  const intPart = match[2] ?? '0'
  const fracPart = match[3] ?? ''
  const exp = match[4] === undefined ? 0 : Number(match[4])
  let m = BigInt(intPart + fracPart) * sign
  let e = fracPart.length - exp
  if (e < 0) {
    m *= pow10(-e)
    e = 0
  }
  return { m, e }
}

// 末尾の 0 を削った形 (e を最小にする)
export function decNormalize(a: Dec): Dec {
  let { m, e } = a
  if (m === 0n) return DEC_ZERO
  while (e > 0 && m % 10n === 0n) {
    m /= 10n
    e--
  }
  return { m, e }
}

// 0 以上の値の、整数部と小数部の数字列 (小数部は末尾の 0 を削る)
export function decToParts(a: Dec): { int: bigint; frac: string } {
  const n = decNormalize(a)
  const q = pow10(n.e)
  const int = n.m / q
  const fracNum = n.m % q
  const frac = n.e === 0 ? '' : fracNum.toString().padStart(n.e, '0')
  return { int, frac }
}

// a を整数に丸めた値 (整数で持つ実装への変換に使う)
export function decRoundToInteger(a: Dec, mode: RoundingMode): bigint {
  const r = decRoundToIncrement(a, DEC_ONE, mode)
  return r.m / pow10(r.e)
}
