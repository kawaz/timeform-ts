// 期間の式 (仕様の文法の amount) の解釈

import { TimeformError } from './error.ts'
import { checkLength, isDigit, isDurationInRange, newSum, scanDurTerm, sumValue } from './scan.ts'

// 期間の式を符号付きの ms (小数部も持つ) にする。失敗時は TimeformError を throw する
export function parseDuration(s: string): number {
  checkLength(s)
  const c = s.charAt(0)
  if (c === '') throw new TimeformError('syntax', 'empty_duration', s, 0)
  if (c === '+' || c === '-') throw new TimeformError('syntax', 'signed_duration', s, 0)
  if (!isDigit(c)) {
    throw new TimeformError('syntax', s.startsWith('now') ? 'now_as_duration' : c === '/' || c === 'T' ? 'calendar_in_duration' : 'invalid_duration', s, 0)
  }
  if (/^\d+(?:[-/]\d|:)/.test(s)) throw new TimeformError('syntax', 'datetime_as_duration', s, 0)
  const sum = newSum()
  let i = scanDurTerm(s, 0, sum, 1, false)
  for (;;) {
    const op = s.charAt(i)
    if (op === '') break
    if (op === '+' || op === '-') {
      if (!isDigit(s.charAt(i + 1))) throw new TimeformError('syntax', 'missing_term', s, i + 1)
      i = scanDurTerm(s, i + 1, sum, op === '-' ? -1 : 1, false)
      continue
    }
    if (op === '/' || op === 'T') throw new TimeformError('syntax', 'calendar_in_duration', s, i)
    if (op === ' ') throw new TimeformError('syntax', 'unexpected_space', s, i)
    throw new TimeformError('syntax', op === '.' && s.charAt(i + 1) === '.' ? 'range_separator_outside_range' : 'unexpected_char', s, i)
  }
  // 符号付きの項を全部まとめて 1 回だけ number に変換し、範囲を調べる
  const v = sumValue(sum)
  if (!isDurationInRange(v)) throw new TimeformError('out_of_range', 'duration_out_of_range', s, 0)
  return v
}
