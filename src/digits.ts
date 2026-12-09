// number を 10 進の数字列にする (DESIGN「出力」)。String は number を最短の 10 進表現にするので、仕様「日時の出力」の最短の形になる

// 絶対値の整数部と小数部の数字列。絶対値が 10^-6 未満や 10^21 以上の値の指数表記 ("5e-7") は小数の形に展開する
export function decimalDigits(x: number): { readonly int: string; readonly frac: string } {
  const s = String(Math.abs(x))
  const e = s.indexOf('e')
  if (e < 0) {
    const dot = s.indexOf('.')
    return dot < 0 ? { int: s, frac: '' } : { int: s.slice(0, dot), frac: s.slice(dot + 1) }
  }
  const mantissa = s.slice(0, e)
  const dot = mantissa.indexOf('.')
  const digits = mantissa.replace('.', '')
  // 仮数の整数部の桁数に指数を足すと、展開した値の整数部の桁数になる
  const intLen = (dot < 0 ? mantissa.length : dot) + Number(s.slice(e + 1))
  if (intLen <= 0) return { int: '0', frac: '0'.repeat(-intLen) + digits }
  if (intLen >= digits.length) return { int: digits + '0'.repeat(intLen - digits.length), frac: '' }
  return { int: digits.slice(0, intLen), frac: digits.slice(intLen) }
}
