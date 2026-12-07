// 字句と文法 (仕様「字句と文法」) を読み、構文木 (ast.ts) にする。版をまたいで共有する。
// ここで見つけた誤りはすべて syntax (仕様「エラー分類」)。欄の値の範囲 (invalid_datetime) と値の範囲 (out_of_range) は評価器が調べる。

import type { AddOp, Anchor, Clock, Endpoint, OffsetLit, Op, Point, RangeAst, TruncUnit, Zone } from './ast.ts'
import { type Dec, DEC_ZERO, decAdd, decFromDigits, decMul, decNeg } from './decimal.ts'
import { fail, type Source } from './error.ts'

export const MAX_INPUT_LENGTH = 256

// ---------- 単位 ----------

type DurUnit = 'w' | 'd' | 'h' | 'm' | 's' | 'ms' | 'us' | 'ns'

const DUR_UNIT_MS: Readonly<Record<DurUnit, Dec>> = {
  w: { m: 604_800_000n, e: 0 },
  d: { m: 86_400_000n, e: 0 },
  h: { m: 3_600_000n, e: 0 },
  m: { m: 60_000n, e: 0 },
  s: { m: 1000n, e: 0 },
  ms: { m: 1n, e: 0 },
  us: { m: 1n, e: 3 },
  ns: { m: 1n, e: 6 },
}

const DUR_UNIT_TEXT: ReadonlyArray<readonly [string, DurUnit]> = [
  ['ms', 'ms'],
  ['us', 'us'],
  ['\u00b5s', 'us'], // µs (MICRO SIGN)
  ['\u03bcs', 'us'], // μs (GREEK SMALL LETTER MU)
  ['ns', 'ns'],
  ['w', 'w'],
  ['d', 'd'],
  ['h', 'h'],
  ['m', 'm'],
  ['s', 's'],
]

// 期間の単位ではないが、字句として認識して最長一致の対象に含め、正しい短い形を案内する綴り (仕様「単位と項の基本規則」)
const MISSPELLED: ReadonlyArray<readonly [string, DurUnit]> = [
  ['week', 'w'], ['weeks', 'w'],
  ['day', 'd'], ['days', 'd'],
  ['hour', 'h'], ['hours', 'h'], ['hr', 'h'], ['hrs', 'h'],
  ['min', 'm'], ['mins', 'm'], ['minute', 'm'], ['minutes', 'm'],
  ['sec', 's'], ['secs', 's'], ['second', 's'], ['seconds', 's'],
  ['msec', 'ms'], ['millis', 'ms'], ['millisec', 'ms'], ['milliseconds', 'ms'],
  ['usec', 'us'], ['micros', 'us'], ['microsec', 'us'], ['microseconds', 'us'],
  ['nsec', 'ns'], ['nanos', 'ns'], ['nanosec', 'ns'], ['nanoseconds', 'ns'],
]

type CalUnit = 'Y' | 'M' | 'D'

type UnitMatch =
  | { readonly kind: 'dur'; readonly text: string; readonly unit: DurUnit }
  | { readonly kind: 'cal'; readonly text: string; readonly unit: CalUnit }
  | { readonly kind: 'bad'; readonly text: string; readonly unit: DurUnit }

const CAL_TOKENS: readonly UnitMatch[] = [
  { kind: 'cal', text: 'Y', unit: 'Y' },
  { kind: 'cal', text: 'M', unit: 'M' },
  { kind: 'cal', text: 'D', unit: 'D' },
]

const UNIT_TOKENS: readonly UnitMatch[] = [
  ...DUR_UNIT_TEXT.map(([text, unit]): UnitMatch => ({ kind: 'dur', text, unit })),
  ...MISSPELLED.map(([text, unit]): UnitMatch => ({ kind: 'bad', text, unit })),
  ...CAL_TOKENS,
].sort((a, b) => b.text.length - a.text.length)

// 最長一致で単位を読む
function matchUnit(s: string, i: number): UnitMatch | undefined {
  for (const t of UNIT_TOKENS) {
    if (s.startsWith(t.text, i)) return t
  }
  return undefined
}

// 位置 i から単位 (期間の単位・案内のために認識する綴り・暦の単位) が始まるか (仕様「入力の判定と曖昧さの解消」)
function isUnitAt(s: string, i: number): boolean {
  return matchUnit(s, i) !== undefined
}

const UNIT_NAME_JA: Readonly<Record<DurUnit, string>> = {
  w: '週 (7 日)',
  d: '日 (24 時間)',
  h: '時間',
  m: '分',
  s: '秒',
  ms: 'ミリ秒',
  us: 'マイクロ秒',
  ns: 'ナノ秒',
}

function misspelledMessage(word: string, unit: DurUnit, num: string): string {
  if (unit === 'd') {
    return `${word} は使えない。${num}d は 24 時間。暦の上の ${num} 日なら日時の式で ${num}D と書く`
  }
  return `${word} は使えない。${UNIT_NAME_JA[unit]}は ${num}${unit} と書く`
}

const CALENDAR_IN_DURATION_MESSAGE =
  '暦の単位 (Y / M / D)・切り捨て・T は、期間の式には使えない。日時の式なら -1M や -1d/D のように先頭に符号を付ける (区間の端点なら、1M.. のように符号なしの 1 項をもう一方の端点からの長さとしても書ける)。期間なら 30d のように長さが一定の単位で書く'

const NOW_OFFSET_MESSAGE =
  'now はオフセットを持たない時点なので、オフセットを付けても値は変わらない。結果をそのオフセットで表示したい場合は、出力のオフセットを指定する。暦の演算 (+1M、/D など) をそのオフセットで行いたい場合は、その演算の直後に書く (例: now+1M+09:00)'

const EPOCH_OFFSET_MESSAGE =
  '@ の日時はオフセットを持たない時点なので、オフセットを付けても値は変わらない。結果をそのオフセットで表示したい場合は、出力のオフセットを指定する。暦の演算 (+1M、/D など) をそのオフセットで行いたい場合は、その演算の直後に書く (例: @0s+1M+09:00)'

const DURATION_OFFSET_MESSAGE =
  '経過時間の加減算の結果はオフセットで変わらないので、ここにはオフセットを書けない。暦の演算 (+1M、/D など) をそのオフセットで行いたい場合は、その演算の直後に書く (例: +1M+09:00)'

const MISPLACED_OFFSET_MESSAGE =
  'ここにはオフセットを書けない。オフセットは日時や演算の直後に 1 つだけ書け、角括弧の注記はその後ろに書く'

// ---------- 文字の判定 ----------

function isDigit(c: string): boolean {
  return c >= '0' && c <= '9' && c.length === 1
}

function runEnd(s: string, i: number): number {
  let j = i
  while (isDigit(s.charAt(j))) j++
  return j
}

// ---------- オフセットの文字列 (コンテキストと出力の引数) ----------

// "Z"、"z"、"±HH:MM"、"±HHMM"、"±HH:MM:SS"、"±HHMMSS" のどれかなら秒に直す。形が違うか欄が範囲外なら undefined
export function parseOffsetText(text: string): number | undefined {
  if (text === 'Z' || text === 'z') return 0
  const m = /^([+-])(\d{2})(?::(\d{2})(?::(\d{2}))?|(\d{2})(\d{2})?)$/.exec(text)
  if (m === null) return undefined
  // コロン付きで秒だけを欠いた形 (±HH:MM) と、コロンなしの形を分けて読む
  const h = Number(m[2])
  const mi = Number(m[3] ?? m[5])
  const se = Number(m[4] ?? m[6] ?? '0')
  if (h > 23 || mi > 59 || se > 59) return undefined
  const sec = h * 3600 + mi * 60 + se
  return m[1] === '-' ? -sec || 0 : sec
}

// 仕様「日時の出力」の形 (Z、±HH:MM、±HH:MM:SS)
export function formatOffsetSeconds(sec: number): string {
  if (sec === 0) return 'Z'
  const sign = sec < 0 ? '-' : '+'
  const a = Math.abs(sec)
  const h = Math.floor(a / 3600)
  const mi = Math.floor((a % 3600) / 60)
  const se = a % 60
  const p2 = (n: number) => String(n).padStart(2, '0')
  return se === 0 ? `${sign}${p2(h)}:${p2(mi)}` : `${sign}${p2(h)}:${p2(mi)}:${p2(se)}`
}

// ---------- 入力の長さ (仕様「字句」) ----------

export function checkLength(s: string, src: Source): void {
  let count = 0
  let index = 0
  for (const ch of s) {
    count++
    if (count > MAX_INPUT_LENGTH) {
      fail(src, 'syntax', index, `入力は ${MAX_INPUT_LENGTH} 文字 (Unicode の code point) まで`)
    }
    index += ch.length
  }
}

// ---------- 構文解析 ----------

type DigitStart = 'ymd' | 'md' | 'tod' | 'duration' | 'basic' | 'bad'

type PrevForOffset = 'now' | 'epoch' | 'other'

class Parser {
  i = 0

  constructor(
    readonly s: string,
    readonly src: Source,
    readonly rangeMode: boolean,
  ) {}

  private fail(index: number, message: string): never {
    return fail(this.src, 'syntax', index, message)
  }

  private c(k = 0): string {
    return this.s.charAt(this.i + k)
  }

  atEnd(): boolean {
    return this.i >= this.s.length
  }

  atRangeSep(): boolean {
    return this.rangeMode && this.c() === '.' && this.c(1) === '.'
  }

  private readDigits(): string {
    const start = this.i
    this.i = runEnd(this.s, this.i)
    return this.s.slice(start, this.i)
  }

  unexpected(): never {
    const c = this.c()
    if (c === '') return this.fail(this.i, '式が途中で終わっている')
    if (c === ' ') return this.fail(this.i, '空白は書けない (日付と時刻の間に限り、T の代わりに空白 1 つを書ける)')
    if (c === '.' && this.c(1) === '.') {
      if (this.rangeMode) return this.fail(this.i, '区間の .. は 1 つだけ書ける')
      return this.fail(this.i, '.. は区間の区切り。区間は区間として解釈する関数に渡す')
    }
    if (c === 't') return this.fail(this.i, '時刻の設定の T は大文字で書く')
    return this.fail(this.i, `'${String.fromCodePoint(this.s.codePointAt(this.i) ?? 0)}' は解釈できない (演算は + - / T で始める)`)
  }

  expectEnd(): void {
    if (!this.atEnd()) this.unexpected()
  }

  // ----- 位置 i から始まる数字の並びの種類 (仕様「入力の判定と曖昧さの解消」) -----
  digitStartKind(): DigitStart {
    const s = this.s
    const i = this.i
    const ia = runEnd(s, i)
    const c1 = s.charAt(ia)
    if ((c1 === '-' || c1 === '/') && isDigit(s.charAt(ia + 1))) {
      const ib = runEnd(s, ia + 1)
      const c2 = s.charAt(ib)
      if ((c2 === '-' || c2 === '/') && isDigit(s.charAt(ib + 1))) {
        const ic = runEnd(s, ib + 1)
        let k = ic
        if (s.charAt(k) === '.' && isDigit(s.charAt(k + 1))) k = runEnd(s, k + 1)
        if (!isUnitAt(s, k) && s.charAt(k) !== ':') return 'ymd'
      }
      return 'md'
    }
    if (c1 === ':') return 'tod'
    let k = ia
    if (s.charAt(k) === '.' && isDigit(s.charAt(k + 1))) k = runEnd(s, k + 1)
    if (isUnitAt(s, k)) return 'duration'
    const len = ia - i
    if (len === 8 || len === 10 || len === 12 || len === 14) return 'basic'
    return 'bad'
  }

  // ----- 日時の式 (point) -----
  parsePoint(): Point {
    const start = this.i
    const c = this.c()
    if (c === '+' || c === '-' || c === '/' || c === 'T') {
      const anchor: Anchor = { kind: 'implicit', pos: start }
      return { anchor, ops: this.parseOps('other') }
    }
    if (this.s.startsWith('now', start)) {
      this.i += 3
      return { anchor: { kind: 'now', pos: start }, ops: this.parseOps('now') }
    }
    if (c === '@') {
      this.i++
      const amount = this.parseEpochTerm()
      return { anchor: { kind: 'epoch', pos: start, amount }, ops: this.parseOps('epoch') }
    }
    if (isDigit(c)) {
      const kind = this.digitStartKind()
      if (kind === 'duration') {
        return this.fail(start, '期間は日時として使えない。now を起点にするなら先頭に符号を付ける (例: -5m、+5m)')
      }
      const anchor = this.parseDigitAnchor(kind)
      return { anchor, ops: this.parseOps('other') }
    }
    if (c === '') return this.fail(start, '空の文字列は日時として解釈できない (今の時刻は now と書く)')
    const word = /^[A-Za-z]+/.exec(this.s.slice(start))?.[0]
    if (word !== undefined) {
      switch (word) {
        case 'today':
          return this.fail(start, 'today は使えない。今日の 00:00 は now/D と書く')
        case 'yesterday':
          return this.fail(start, 'yesterday は使えない。昨日の 00:00 は now-1D/D と書く')
        case 'tomorrow':
          return this.fail(start, 'tomorrow は使えない。明日の 00:00 は now+1D/D と書く')
        default:
          if (word.toLowerCase().startsWith('now')) return this.fail(start, 'now は小文字で書く')
          if (word.startsWith('t')) return this.fail(start, '時刻の設定の T は大文字で書く')
          return this.fail(start, `${word} は解釈できない`)
      }
    }
    return this.unexpected()
  }

  private parseDigitAnchor(kind: DigitStart): Anchor {
    const s = this.s
    const start = this.i
    switch (kind) {
      case 'ymd': {
        const ia = runEnd(s, start)
        const ib = runEnd(s, ia + 1)
        const ic = runEnd(s, ib + 1)
        this.i = ic
        return this.dateTail(start, BigInt(s.slice(start, ia)), s.slice(ia + 1, ib), ia + 1, s.slice(ib + 1, ic), ib + 1, true)
      }
      case 'md': {
        const ia = runEnd(s, start)
        const ib = runEnd(s, ia + 1)
        this.i = ib
        return this.dateTail(start, undefined, s.slice(start, ia), start, s.slice(ia + 1, ib), ia + 1, true)
      }
      case 'tod': {
        const clock = this.parseClock()
        const zone = this.parseZone()
        return { kind: 'tod', pos: start, clock, zone }
      }
      case 'basic': {
        const ia = runEnd(s, start)
        const len = ia - start
        const year = BigInt(s.slice(start, start + 4))
        if (len === 8) {
          this.i = ia
          return this.dateTail(start, year, s.slice(start + 4, start + 6), start + 4, s.slice(start + 6, start + 8), start + 6, true)
        }
        // yyyymmdd に続く hh、hhmm、hhmmss (clock_packed)
        const t = start + 8
        let frac = ''
        this.i = ia
        if (len === 14 && this.c() === '.' && isDigit(this.c(1))) {
          this.i++
          frac = this.readDigits()
        }
        const clock: Clock = {
          h: BigInt(s.slice(t, t + 2)),
          m: len >= 12 ? BigInt(s.slice(t + 2, t + 4)) : 0n,
          s: len >= 14 ? BigInt(s.slice(t + 4, t + 6)) : 0n,
          frac,
          pos: t,
        }
        return this.dateTail(start, year, s.slice(start + 4, start + 6), start + 4, s.slice(start + 6, start + 8), start + 6, false, clock)
      }
      default: {
        const run = s.slice(start, runEnd(s, start))
        return this.fail(
          start,
          `単位のない数字の並び (${run}) は 8・10・12・14 桁の日時 (yyyymmdd など) としてだけ読める。期間なら ${run}ms のように単位を付け、月日なら 12/3 のように区切り、epoch からの時間なら @${run}s のように書く`,
        )
      }
    }
  }

  private dateTail(
    pos: number,
    year: bigint | undefined,
    month: string,
    monthPos: number,
    day: string,
    dayPos: number,
    allowSep: boolean,
    packed?: Clock,
  ): Anchor {
    let clock = packed
    if (allowSep) {
      const c = this.c()
      if ((c === 'T' || c === 't' || c === ' ') && isDigit(this.c(1))) {
        this.i++
        clock = this.parseClock()
      } else if (c === ' ') {
        this.fail(this.i, '日付の後ろの空白には時刻を続ける (空白は日付と時刻の間にだけ書ける)')
      }
    }
    const zone = this.parseZone()
    return { kind: 'date', pos, year, month: BigInt(month), monthPos, day: BigInt(day), dayPos, clock, zone }
  }

  // clock か clock_basic (仕様「文法定義」)
  private parseClock(): Clock {
    const pos = this.i
    const run = this.readDigits()
    if (this.c() === ':') {
      this.i++
      if (!isDigit(this.c())) this.fail(this.i, '時刻の : の後ろには分を書く (例: 13:00)')
      const mi = this.readDigits()
      let ss = '0'
      let frac = ''
      if (this.c() === ':') {
        this.i++
        if (!isDigit(this.c())) this.fail(this.i, '時刻の 2 つ目の : の後ろには秒を書く (例: 13:00:00)')
        ss = this.readDigits()
        if (this.c() === '.' && isDigit(this.c(1))) {
          this.i++
          frac = this.readDigits()
        }
      }
      return { h: BigInt(run), m: BigInt(mi), s: BigInt(ss), frac, pos }
    }
    switch (run.length) {
      case 1:
      case 2:
        return { h: BigInt(run), m: 0n, s: 0n, frac: '', pos }
      case 4:
        return { h: BigInt(run.slice(0, 2)), m: BigInt(run.slice(2, 4)), s: 0n, frac: '', pos }
      case 6: {
        let frac = ''
        if (this.c() === '.' && isDigit(this.c(1))) {
          this.i++
          frac = this.readDigits()
        }
        return { h: BigInt(run.slice(0, 2)), m: BigInt(run.slice(2, 4)), s: BigInt(run.slice(4, 6)), frac, pos }
      }
      default:
        return this.fail(pos, `コロンのない時刻は 1・2・4・6 桁で書く (${run} は ${run.length} 桁)。例: 0915 か 9:15`)
    }
  }

  // ----- オフセットと角括弧の注記 (zone) -----

  // 位置 j からオフセットが始まるなら、その長さ (仕様「入力の判定と曖昧さの解消」のコロンなしのオフセットの規則を含む)
  private offsetLengthAt(j: number): number {
    const s = this.s
    const c = s.charAt(j)
    if (c === 'Z' || c === 'z') return 1
    if (c !== '+' && c !== '-') return 0
    if (/^\d\d:\d\d/.test(s.slice(j + 1, j + 6))) {
      if (s.charAt(j + 6) === ':' && isDigit(s.charAt(j + 7)) && isDigit(s.charAt(j + 8))) return 9
      return 6
    }
    const len = runEnd(s, j + 1) - (j + 1)
    if (len !== 4 && len !== 6) return 0
    const k = j + 1 + len
    if (s.charAt(k) === '.' && isDigit(s.charAt(k + 1))) return 0
    if (isUnitAt(s, k)) return 0
    return 1 + len
  }

  private parseZone(): Zone {
    let offset: OffsetLit | undefined
    const len = this.offsetLengthAt(this.i)
    if (len > 0) {
      const pos = this.i
      const text = this.s.slice(pos, pos + len)
      this.i += len
      if (len === 1) {
        offset = { sign: 1, h: 0, m: 0, s: 0, pos }
      } else {
        const digits = text.slice(1).replaceAll(':', '')
        offset = {
          sign: text.charAt(0) === '-' ? -1 : 1,
          h: Number(digits.slice(0, 2)),
          m: Number(digits.slice(2, 4)),
          s: digits.length === 6 ? Number(digits.slice(4, 6)) : 0,
          pos,
        }
      }
    }
    while (this.c() === '[') this.parseAnnotation()
    return { offset }
  }

  private parseAnnotation(): void {
    const pos = this.i
    this.i++
    const start = this.i
    for (;;) {
      const c = this.c()
      if (c === '' ) this.fail(pos, '角括弧の注記が閉じていない (] が要る)')
      if (c === ']') break
      if (c === '[') this.fail(this.i, '角括弧の注記の中には [ を書けない')
      if (c === ',') this.fail(this.i, '角括弧の注記の中には , を書けない')
      this.i++
    }
    if (this.i === start) this.fail(pos, '中身が空の注記 [] は書けない')
    this.i++
  }

  // ----- 演算 (point_op) -----
  private parseOps(prev: PrevForOffset): Op[] {
    const ops: Op[] = []
    let prevKind = prev
    for (;;) {
      if (this.atEnd() || this.atRangeSep()) break
      const c = this.c()
      if (c === '+' || c === '-') ops.push(this.parseAddOp(prevKind))
      else if (c === '/') ops.push(this.parseTrunc())
      else if (c === 'T') ops.push(this.parseTimeOp())
      else this.unexpected()
      prevKind = 'other'
    }
    return ops
  }

  private parseAddOp(prev: PrevForOffset): AddOp {
    const pos = this.i
    if (this.offsetLengthAt(pos) > 0) {
      this.fail(pos, prev === 'now' ? NOW_OFFSET_MESSAGE : prev === 'epoch' ? EPOCH_OFFSET_MESSAGE : MISPLACED_OFFSET_MESSAGE)
    }
    const sign = this.c() === '-' ? -1 : 1
    this.i++
    if (!isDigit(this.c())) this.fail(this.i, '符号の後ろには数と単位を書く (例: +1h、-1D)')
    return this.parseAddOpBody(pos, sign)
  }

  // 符号の後ろの point_term と zone
  private parseAddOpBody(pos: number, sign: 1 | -1): AddOp {
    const term = this.parsePointTerm()
    const zone = this.parseZone()
    if (term.kind === 'dur') {
      if (zone.offset !== undefined) this.fail(zone.offset.pos, DURATION_OFFSET_MESSAGE)
      return { kind: 'dur', pos, sign, amount: term.amount }
    }
    return { kind: 'cal', pos, sign, months: term.months, days: term.days, zone }
  }

  // point_term: 期間の単位だけの項か、暦の単位だけの項
  private parsePointTerm(): { kind: 'dur'; amount: Dec } | { kind: 'cal'; months: bigint; days: bigint } {
    let amount = DEC_ZERO
    let months = 0n
    let days = 0n
    let hasDur = false
    let hasCal = false
    do {
      const numPos = this.i
      const intPart = this.readDigits()
      let fracPart = ''
      if (this.c() === '.' && isDigit(this.c(1))) {
        this.i++
        fracPart = this.readDigits()
      }
      const num = this.s.slice(numPos, this.i)
      const u = matchUnit(this.s, this.i)
      if (u === undefined) {
        this.fail(this.i, `数 ${num} の後ろには単位を書く (期間は w d h m s ms us ns、日付の加減算は Y M D。例: ${num}m、${num}D)`)
      }
      if (u.kind === 'bad') this.fail(this.i, misspelledMessage(u.text, u.unit, num))
      this.i += u.text.length
      if (u.kind === 'cal') {
        if (fracPart !== '') this.fail(numPos, `暦の単位 (Y / M / D) の数は整数だけ (${num}${u.text})`)
        hasCal = true
        const n = BigInt(intPart)
        if (u.unit === 'Y') months += n * 12n
        else if (u.unit === 'M') months += n
        else days += n
      } else {
        hasDur = true
        amount = decAdd(amount, decMul(decFromDigits(intPart, fracPart), DUR_UNIT_MS[u.unit]))
      }
      if (hasCal && hasDur) {
        this.fail(numPos, '1 つの項に暦の単位 (Y / M / D) と期間の単位を混ぜられない。+1M+12h のように項を分けて書く')
      }
    } while (isDigit(this.c()))
    return hasCal ? { kind: 'cal', months, days } : { kind: 'dur', amount }
  }

  // 期間の単位だけの項 (amount の term、epoch の term)
  parseDurTerm(context: 'amount' | 'epoch'): Dec {
    let amount = DEC_ZERO
    do {
      const numPos = this.i
      const intPart = this.readDigits()
      let fracPart = ''
      if (this.c() === '.' && isDigit(this.c(1))) {
        this.i++
        fracPart = this.readDigits()
      }
      const num = this.s.slice(numPos, this.i)
      const u = matchUnit(this.s, this.i)
      if (u === undefined) {
        const example = context === 'epoch' ? `@${num}s` : `${num}ms`
        this.fail(this.i, `数 ${num} の後ろには単位を書く (w d h m s ms us ns。例: ${example})`)
      }
      if (u.kind === 'bad') this.fail(this.i, misspelledMessage(u.text, u.unit, num))
      if (u.kind === 'cal') {
        this.fail(
          this.i,
          context === 'epoch'
            ? '@ の項には暦の単位 (Y / M / D) を書けない。@ の後ろは長さ (例: @1700000000s)。暦の計算は @0s+1D のように続けて書く'
            : CALENDAR_IN_DURATION_MESSAGE,
        )
      }
      this.i += u.text.length
      amount = decAdd(amount, decMul(decFromDigits(intPart, fracPart), DUR_UNIT_MS[u.unit]))
    } while (isDigit(this.c()))
    return amount
  }

  private parseEpochTerm(): Dec {
    const c = this.c()
    if (c === '-') this.fail(this.i, '@ の項は負にできない。1970 年より前は @0s-86400s のように書く')
    if (c === '+') this.fail(this.i, '@ の項には符号を付けない (例: @1700000000s)')
    if (!isDigit(c)) this.fail(this.i, '@ の後ろには数と単位を書く (例: @1700000000s)')
    return this.parseDurTerm('epoch')
  }

  private parseTrunc(): Op {
    const pos = this.i
    this.i++
    let unit: TruncUnit | undefined
    for (const name of ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const) {
      if (this.s.startsWith(name, this.i)) {
        unit = name
        break
      }
    }
    if (unit === undefined) {
      const c = this.c()
      if (c === 'Y' || c === 'M' || c === 'D' || c === 'h' || c === 'm' || c === 's') unit = c
      else if (c === 'W' || c === 'w') {
        this.fail(this.i, '週の始まりは地域でも言語・規格でも日曜と月曜に割れているため /W はない。月曜始まりなら /mon、日曜始まりなら /sun と書く')
      } else if (c === 'd') this.fail(this.i, '日の切り捨ては /D と書く (暦の単位 Y / M / D は大文字)')
      else if (c === 'y') this.fail(this.i, '年の切り捨ては /Y と書く (暦の単位 Y / M / D は大文字)')
      else this.fail(this.i, '/ の後ろには切り捨ての単位 (Y M D h m s か、曜日名 sun mon tue wed thu fri sat) を書く')
    }
    this.i += unit.length
    const zone = this.parseZone()
    if (unit === 's' && zone.offset !== undefined) {
      this.fail(zone.offset.pos, '/s の結果はオフセットで変わらない (オフセットは秒までなので)。ここにはオフセットを書けない')
    }
    return { kind: 'trunc', pos, unit, zone }
  }

  private parseTimeOp(): Op {
    const pos = this.i
    this.i++
    if (!isDigit(this.c())) this.fail(this.i, 'T の後ろには時刻を書く (例: T13:00、T9)')
    const clock = this.parseClock()
    const zone = this.parseZone()
    return { kind: 'time', pos, clock, zone }
  }

  // ----- 区間の端点 -----
  parseEndpoint(): Endpoint | undefined {
    const start = this.i
    if (this.atEnd() || this.atRangeSep()) return undefined
    if (isDigit(this.c()) && this.digitStartKind() === 'duration') {
      // 符号なしの項で始まる端点。符号を補った形として読み、演算が続けば missing_sign (仕様「区間の端点の解決」)
      const op = this.parseAddOpBody(start, 1)
      const ops = this.parseOps('other')
      return ops.length === 0 ? { kind: 'dur', start, op } : { kind: 'missing_sign', start }
    }
    return { kind: 'abs', start, point: this.parsePoint() }
  }

  parseRange(): RangeAst {
    const left = this.parseEndpoint()
    if (!this.atRangeSep()) {
      if (this.atEnd()) this.fail(this.i, '区間は .. で区切って書く (例: 2026-01-01..2026-01-02、-1h..)')
      this.unexpected()
    }
    const sep = this.i
    this.i += 2
    const right = this.parseEndpoint()
    this.expectEnd()
    return { left, right, sep }
  }

  // 期間の式 (amount)
  parseAmount(): Dec {
    const s = this.s
    const c = this.c()
    if (c === '') this.fail(0, '空の文字列は期間として解釈できない (期間は 1h30m のように数と単位で書く)')
    if (c === '+' || c === '-') {
      this.fail(0, '期間は符号で始められない。符号で始まる式は日時として解釈される。負の期間は 0h-1h のように書く')
    }
    if (!isDigit(c)) {
      if (s.startsWith('now')) this.fail(0, 'now は日時。期間は 1h30m のように数と単位で書く')
      if (c === '/' || c === 'T') this.fail(0, CALENDAR_IN_DURATION_MESSAGE)
      this.fail(0, '期間は 1h30m のように数と単位で書く')
    }
    if (/^\d+([-/]\d|:)/.test(s)) this.fail(0, '日時は期間として解釈できない。期間は 1h30m のように数と単位で書く')
    let sum = this.parseDurTerm('amount')
    for (;;) {
      const op = this.c()
      if (op === '+' || op === '-') {
        this.i++
        if (!isDigit(this.c())) this.fail(this.i, '符号の後ろには数と単位を書く (例: 1h-15m)')
        const t = this.parseDurTerm('amount')
        sum = decAdd(sum, op === '-' ? decNeg(t) : t)
        continue
      }
      if (op === '') break
      if (op === '/' || op === 'T') this.fail(this.i, CALENDAR_IN_DURATION_MESSAGE)
      this.unexpected()
    }
    return sum
  }
}

// ---------- 入口 ----------

export function parseTimestampAst(s: string, src: Source): Point {
  checkLength(s, src)
  const p = new Parser(s, src, false)
  const point = p.parsePoint()
  p.expectEnd()
  return point
}

export function parseAmountAst(s: string, src: Source): Dec {
  checkLength(s, src)
  return new Parser(s, src, false).parseAmount()
}

export function parseRangeAst(s: string, src: Source): RangeAst {
  checkLength(s, src)
  return new Parser(s, src, true).parseRange()
}

// 別々の文字列で渡された区間の端点 1 つ (空文字列は呼び出し側で扱う)
export function parseEndpointAst(s: string, src: Source): Endpoint {
  checkLength(s, src)
  const p = new Parser(s, src, false)
  const e = p.parseEndpoint()
  if (e === undefined) return fail(src, 'syntax', 0, '端点が空')
  p.expectEnd()
  return e
}
