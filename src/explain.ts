// TimeformError の原因と対処法の文 (英語)。reason・input・index から組み立てる。
// 解釈のコードは案内文を持たないので、この関数を import しない限り文言はバンドルに入らない

import type { TimeformError } from './error.ts'
import { matchUnit } from './scan.ts'

const UNIT_NAMES = {
  w: 'weeks (7 days)',
  d: 'days (24 hours)',
  h: 'hours',
  m: 'minutes',
  s: 'seconds',
  ms: 'milliseconds',
  us: 'microseconds',
  ns: 'nanoseconds',
} as const

const OFFSET_HINT =
  'To display the result in that offset, specify the output offset. To perform a calendar operation (+1M, /D, ...) in that offset, write the offset right after that operation'

// index の直前の数 (数字と小数点の並び)
function numberBefore(input: string, index: number): string {
  let i = index
  while (i > 0 && /[0-9.]/.test(input.charAt(i - 1))) i--
  return input.slice(i, index)
}

// index から続く数字の並び
function digitsAt(input: string, index: number): string {
  return /^\d*/.exec(input.slice(index))?.[0] ?? ''
}

function explainReason(e: TimeformError): string {
  const { input, index } = e
  switch (e.reason) {
    case 'too_long':
      return 'Input is limited to 256 characters (Unicode code points).'
    case 'unexpected_end':
      return 'The expression ends unexpectedly.'
    case 'unexpected_space':
      return 'Spaces are not allowed, except a single space between the date and the time in place of T.'
    case 'unexpected_char':
      return `'${String.fromCodePoint(input.codePointAt(index) ?? 0)}' cannot be interpreted here (operations start with + - / T).`
    case 'extra_range_separator':
      return "A range can contain only one '..'."
    case 'range_separator_outside_range':
      return "'..' is the range separator. Pass a range to a function that parses ranges."
    case 'unknown_word':
      return `'${/^[A-Za-z]*/.exec(input.slice(index))?.[0] ?? ''}' cannot be interpreted.`
    case 'uppercase_now':
      return 'Write now in lowercase.'
    case 'relative_day_word': {
      const word = /^[a-z]*/.exec(input.slice(index))?.[0] ?? ''
      const expr = word === 'yesterday' ? 'now-1D/D' : word === 'tomorrow' ? 'now+1D/D' : 'now/D'
      return `'${word}' is not supported. Write 00:00 ${word === '' ? 'of the day' : word} as ${expr}.`
    }
    case 'lowercase_time_op':
      return 'The time-setting T must be uppercase.'
    case 'empty_timestamp':
      return 'An empty string cannot be interpreted as a timestamp (write now for the current time, or pass undefined to leave it out).'
    case 'duration_as_timestamp':
      return 'A duration is not a timestamp. To count from now, add a sign (e.g. -5m, +5m).'
    case 'bare_number': {
      const run = digitsAt(input, index)
      return `A number without a unit (${run}) is read only as an 8, 10, 12 or 14 digit datetime (yyyymmdd and so on). For a duration add a unit (${run}ms), for a month and day use a separator (12/3), and for time since the epoch write @${run}s.`
    }
    case 'space_without_time':
      return 'A space after a date must be followed by a time (a space is allowed only between the date and the time).'
    case 'missing_minute':
      return "Write the minutes after ':' in a time (e.g. 13:00)."
    case 'missing_second':
      return "Write the seconds after the second ':' in a time (e.g. 13:00:00)."
    case 'clock_digits': {
      const run = digitsAt(input, index)
      return `A time without colons has 1, 2, 4 or 6 digits (${run} has ${run.length}). Write e.g. 0915 or 9:15.`
    }
    case 'unclosed_annotation':
      return "The bracketed annotation is not closed (']' is missing)."
    case 'bracket_in_annotation':
      return "'[' cannot appear inside a bracketed annotation."
    case 'comma_in_annotation':
      return "',' cannot appear inside a bracketed annotation."
    case 'empty_annotation':
      return 'An empty annotation [] is not allowed.'
    case 'offset_after_now':
      return `now is an instant without an offset, so an offset after it does not change the value. ${OFFSET_HINT} (e.g. now+1M+09:00).`
    case 'offset_after_epoch':
      return `A timestamp written with @ is an instant without an offset, so an offset after it does not change the value. ${OFFSET_HINT} (e.g. @0s+1M+09:00).`
    case 'offset_after_elapsed':
      return `Adding or subtracting elapsed time gives the same result in any offset, so an offset cannot be written here. ${OFFSET_HINT} (e.g. +1M+09:00).`
    case 'offset_after_second_truncation':
      return 'The result of /s does not depend on the offset (offsets have at most second precision), so an offset cannot be written here.'
    case 'misplaced_offset':
      return 'An offset cannot be written here. Write at most one offset right after a datetime or an operation, followed by any bracketed annotations.'
    case 'missing_term':
      return 'Write a number and a unit after the sign (e.g. +1h, -1D, 1h-15m).'
    case 'missing_unit': {
      const num = numberBefore(input, index)
      return `Write a unit after the number ${num}: a duration unit (w d h m s ms us ns, e.g. ${num}ms), or in a timestamp expression a calendar unit (Y M D, e.g. +${num}D).`
    }
    case 'misspelled_unit': {
      const num = numberBefore(input, index)
      const t = matchUnit(input, index)
      const word = t?.[0] ?? ''
      const unit = t?.[2] ?? 'd'
      if (unit === 'd') return `'${word}' is not a unit. ${num}d means 24 hours; for ${num} calendar day(s) write ${num}D in a timestamp expression.`
      return `'${word}' is not a unit. Write ${unit === 'Y' || unit === 'M' || unit === 'D' ? unit : UNIT_NAMES[unit]} as ${num}${unit}.`
    }
    case 'fractional_calendar':
      return 'The number of a calendar unit (Y / M / D) must be an integer.'
    case 'mixed_term':
      return 'A single term cannot mix calendar units (Y / M / D) with duration units. Split it into separate terms like +1M+12h.'
    case 'calendar_in_epoch':
      return 'Calendar units (Y / M / D) cannot be used in the @ term. The @ term is a length (e.g. @1700000000s); write calendar operations after it (e.g. @0s+1D).'
    case 'epoch_missing_unit':
      return `Write a unit after the number in the @ term (e.g. @${numberBefore(input, index)}s).`
    case 'negative_epoch':
      return 'The @ term cannot be negative. For times before 1970 write e.g. @0s-86400s.'
    case 'signed_epoch':
      return 'Do not put a sign on the @ term (e.g. @1700000000s).'
    case 'missing_epoch_term':
      return 'Write a number and a unit after @ (e.g. @1700000000s).'
    case 'week_truncation':
      return 'There is no /W because weeks start on Sunday or Monday depending on the region, language and standard. Write /mon for weeks starting on Monday, or /sun for weeks starting on Sunday.'
    case 'lowercase_day_truncation':
      return 'Write day truncation as /D (the calendar units Y / M / D are uppercase).'
    case 'lowercase_year_truncation':
      return 'Write year truncation as /Y (the calendar units Y / M / D are uppercase).'
    case 'unknown_truncation':
      return "Write a truncation unit after '/' (Y M D h m s, or a weekday: sun mon tue wed thu fri sat)."
    case 'missing_time':
      return 'Write a time after T (e.g. T13:00, T9).'
    case 'apply_requires_operation':
      return 'The expression to apply must start with an operation (+, -, / or T), such as +1M, /D or T09:00. Expressions with their own starting point (now, a datetime, a time of day, @) and unsigned durations do not use the base timestamp.'
    case 'empty_duration':
      return 'An empty string cannot be interpreted as a duration. Write a duration with numbers and units like 1h30m.'
    case 'signed_duration':
      return 'A duration cannot start with a sign (an expression starting with a sign is a timestamp). Write a negative duration like 0h-1h.'
    case 'now_as_duration':
      return 'now is a timestamp. Write a duration with numbers and units like 1h30m.'
    case 'datetime_as_duration':
      return 'A datetime cannot be interpreted as a duration. Write a duration with numbers and units like 1h30m.'
    case 'calendar_in_duration':
      return 'Calendar units (Y / M / D), truncation and T cannot be used in a duration. For a timestamp expression add a leading sign like -1M or -1d/D (as a range endpoint, an unsigned single term like 1M.. is also read as a length from the other endpoint). For a duration use fixed-length units like 30d.'
    case 'invalid_duration':
      return 'Write a duration with numbers and units like 1h30m.'
    case 'missing_range_separator':
      return "Separate the range with '..' (e.g. 2026-01-01..2026-01-02, -1h..)."
    case 'empty_endpoint':
      return 'The endpoint is an empty string. To omit an endpoint pass undefined (check that a variable did not expand to an empty string).'
    case 'invalid_month':
      return 'Write the month as 1-12.'
    case 'invalid_day':
      return 'Write the day as 1 or greater.'
    case 'invalid_offset':
      return 'Write the offset hours as 00-23, and the minutes and seconds as 00-59.'
    case 'timestamp_out_of_range':
      return 'The timestamp is outside the supported range (0001-01-01T00:00:00Z to 275760-09-12T00:00:00Z).'
    case 'duration_out_of_range':
      return 'The duration is outside the supported range (absolute value up to 2^53 - 1 ms).'
    case 'missing_sign':
      return 'A range endpoint starting with an unsigned term (number and unit) can only be a single term without operations (a length from the other endpoint). To start from now, add a leading sign (e.g. -1M/M..); to start from the other endpoint, write that datetime and continue the operations (e.g. 2026-06-15-1M/M..2026-06-15).'
    case 'range_without_anchor':
      return 'Both endpoints of the range are unsigned terms (lengths from the other endpoint), so there is no starting point. Make one of the endpoints a timestamp (e.g. -1M..2h).'
    case 'clock_mismatch':
      return 'The offset of the time-of-day endpoint differs from the offset of the other endpoint it takes its date from, so the day of the time cannot be determined. Write a date on one of the endpoints, or use the same offset on both (e.g. 2026-01-01T23:00+09:00..27:00+09:00).'
    case 'invalid_context_offset':
      return 'The context offset must be one of Z, ±HH:MM, ±HHMM, ±HH:MM:SS or ±HHMMSS (hours 00-23, minutes and seconds 00-59).'
    case 'invalid_context_value':
      return 'A context timestamp value must be a finite epoch ms number or a valid Date from 0001-01-01T00:00:00Z to 275760-09-12T00:00:00Z.'
    case 'invalid_context_tz':
      return 'The context tz must be a fixed offset or a time zone name. An empty string is not allowed: use null for the default clock of the runtime, or undefined to leave it out.'
    case 'context_tz_name_mismatch':
      return 'The context offset differs from the offset of the time zone name tz at now. Write the offset of that time zone at now, or leave offset out to use the offset of tz.'
    case 'context_local_offset_mismatch':
      return 'The context tz is null (the default clock of the runtime), but offset differs from the offset of the runtime time zone at now. Write the offset of the runtime at now, or leave offset out.'
    case 'context_tz_mismatch':
      return 'The context tz is a fixed offset that differs from offset. Write the same offset in both (e.g. offset=+09:00,tz=+09:00), or leave offset out to use the offset of tz.'
    case 'context_tz_without_offset':
      return 'The context tz is a time zone name whose offset cannot be looked up (the runtime has no time zone data, or the name is unknown), and offset is not given. Check the spelling of the name, or write offset as well (e.g. offset=+09:00,tz=Asia/Tokyo).'
  }
}

// 原因と対処法の文。コンテキストの式の誤りには、どの値の誤りかを前に付ける
export function explainError(e: TimeformError): string {
  const text = explainReason(e)
  if (e.kind !== 'invalid_context') return text
  return `Invalid context value '${e.input}': ${text}`
}
