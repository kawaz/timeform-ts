// @kawaz/timeform/ms: 値を ms 単位の number で持つ版 (§6)

import type { Endpoint } from '../core/ast.ts'
import { daysFromCivil, MS_PER_DAY } from '../core/calendar.ts'
import { type ContextEntry, spaceToT, splitContextString } from '../core/context-string.ts'
import { type Result, safely, type Source, sourceOf, TimeformError } from '../core/error.ts'
import { localOffsetSecondsAt, runtimeTimeZoneName } from '../core/local.ts'
import {
  formatOffsetSeconds,
  parseAmountAst,
  parseEndpointAst,
  parseOffsetText,
  parseRangeAst,
  parseTimestampAst,
} from '../core/parser.ts'
import {
  type Ctx,
  evalPoint,
  intersect,
  isDurationMsInRange,
  isEpochMsInRange,
  MAX_EPOCH_MS,
  type RangeSites,
  type ResolvedRange,
  resolveRange,
  toDurationNumber,
} from './eval.ts'
import { type FormatDurationOptions, formatDurationMs, formatEpochMs, normalizeDurationMs } from './format.ts'

export { TimeformError } from '../core/error.ts'
export type { Result, TimeformErrorKind } from '../core/error.ts'
export type { FormatDurationOptions, Unit } from './format.ts'

export type EpochMs = number // 日時 (epoch からの ms。小数も含む)
export type DurationMs = number // 期間 (ms。小数も含む)
export type Offset = string // "Z"、"z"、"±HH:MM"、"±HHMM"、"±HH:MM:SS"、"±HHMMSS" のどれか

export type ParserContextInit = {
  now?: EpochMs | undefined
  offset?: Offset | undefined
  tz?: string | undefined
  min?: string | undefined
  max?: string | undefined
}

// 半開区間 [since, until)。null はその側が無制限。since ≥ until は空区間 (端点の値は正規化せずそのまま持つ)
export type TimeRange = { since: EpochMs | null; until: EpochMs | null }

export interface ParserContext {
  readonly now: EpochMs
  readonly offset: Offset
  readonly tz: string | undefined
  readonly domain: TimeRange
  readonly min: string | undefined
  readonly max: string | undefined
  withNow(now?: EpochMs): ParserContext
  withNowSafe(now?: EpochMs): Result<ParserContext>
  parseTimestamp(s: string): EpochMs
  parseTimestampSafe(s: string): Result<EpochMs>
  parseDuration(s: string): DurationMs
  parseDurationSafe(s: string): Result<DurationMs>
  parseTimeRange(s: string): TimeRange
  parseTimeRangeSafe(s: string): Result<TimeRange>
  parseTimeRangeFromEnds(since?: string, until?: string): TimeRange
  parseTimeRangeFromEndsSafe(since?: string, until?: string): Result<TimeRange>
}

// ---------- 内部 ----------

function nonEmpty(s: string | undefined): string | undefined {
  return s === undefined || s === '' ? undefined : s
}

function checkNow(now: number): number {
  if (!Number.isFinite(now) || !isEpochMsInRange(now)) {
    throw new TimeformError(
      'invalid_number',
      now,
      0,
      `now は 0001-01-01T00:00:00Z から 275760-09-13T00:00:00Z までの epoch ms の有限の number で渡す (${now})`,
    )
  }
  return now
}

const OFFSET_FORM_MESSAGE = 'オフセットは Z、±HH:MM、±HHMM、±HH:MM:SS、±HHMMSS のどれかで書く (時は 00–23、分と秒は 00–59)'

function parseInitOffset(offset: string, input: string, index: number): number {
  const off = parseOffsetText(offset)
  if (off === undefined) throw new TimeformError('invalid_context', input, index, `コンテキストの offset の誤り: ${OFFSET_FORM_MESSAGE}`)
  return off
}

function contextSource(input: string, base: number, label: string): Source {
  return { input, base, asContext: true, label }
}

function endpointSites(left: Source, right: Source): RangeSites {
  return { left, right, sep: [right, 0], leftStart: [left, 0], rightStart: [right, 0] }
}

const UNBOUNDED: ResolvedRange = { since: null, until: null }

// 定義域 (§4.4) を解決する。誤りはすべて invalid_context
function resolveDomain(min: string | undefined, max: string | undefined, ctx: Ctx, minSrc?: Source, maxSrc?: Source): ResolvedRange {
  if (min === undefined && max === undefined) return UNBOUNDED
  const ls = minSrc ?? contextSource(min ?? '', 0, 'min')
  const rs = maxSrc ?? contextSource(max ?? '', 0, 'max')
  const left = min === undefined ? undefined : parseEndpointAst(min, ls)
  const right = max === undefined ? undefined : parseEndpointAst(max, rs)
  return resolveRange(left, right, ctx, endpointSites(ls, rs))
}

class Context implements ParserContext {
  readonly offset: Offset

  constructor(
    readonly now: EpochMs,
    readonly off: number,
    readonly tz: string | undefined,
    readonly min: string | undefined,
    readonly max: string | undefined,
    readonly domain: TimeRange,
  ) {
    this.offset = formatOffsetSeconds(off)
  }

  private get ctx(): Ctx {
    return { now: this.now, off: this.off }
  }

  withNow(now?: EpochMs): ParserContext {
    const n = now === undefined ? Date.now() : checkNow(now)
    const domain = resolveDomain(this.min, this.max, { now: n, off: this.off })
    return new Context(n, this.off, this.tz, this.min, this.max, domain)
  }

  withNowSafe(now?: EpochMs): Result<ParserContext> {
    return safely(() => this.withNow(now))
  }

  parseTimestamp(s: string): EpochMs {
    const src = sourceOf(s)
    return evalPoint(parseTimestampAst(s, src), this.ctx, src)
  }

  parseTimestampSafe(s: string): Result<EpochMs> {
    return safely(() => this.parseTimestamp(s))
  }

  parseDuration(s: string): DurationMs {
    return parseDuration(s)
  }

  parseDurationSafe(s: string): Result<DurationMs> {
    return parseDurationSafe(s)
  }

  parseTimeRange(s: string): TimeRange {
    const src = sourceOf(s)
    const ast = parseRangeAst(s, src)
    const sites: RangeSites = {
      left: src,
      right: src,
      sep: [src, ast.sep],
      leftStart: [src, ast.left?.start ?? 0],
      rightStart: [src, ast.right?.start ?? 0],
    }
    return intersect(resolveRange(ast.left, ast.right, this.ctx, sites), this.domain)
  }

  parseTimeRangeSafe(s: string): Result<TimeRange> {
    return safely(() => this.parseTimeRange(s))
  }

  parseTimeRangeFromEnds(since?: string, until?: string): TimeRange {
    const ls = sourceOf(since ?? '')
    const rs = sourceOf(until ?? '')
    const parse = (s: string | undefined, src: Source): Endpoint | undefined => {
      if (s === undefined) return undefined
      if (s === '') {
        throw new TimeformError('syntax', s, 0, '端点が空文字列。端点を省略する場合は undefined を渡す (変数が空に展開されていないか確かめる)')
      }
      return parseEndpointAst(s, src)
    }
    const left = parse(since, ls)
    const right = parse(until, rs)
    return intersect(resolveRange(left, right, this.ctx, endpointSites(ls, rs)), this.domain)
  }

  parseTimeRangeFromEndsSafe(since?: string, until?: string): Result<TimeRange> {
    return safely(() => this.parseTimeRangeFromEnds(since, until))
  }
}

function makeContext(init: ParserContextInit): Context {
  const now = init.now === undefined ? Date.now() : checkNow(init.now)
  const offsetText = nonEmpty(init.offset)
  const omitted = offsetText === undefined
  // オフセットを省略した場合は、コンテキストを作る時点 (実際の現在時刻) のローカルのオフセット (§0、§6)
  const off = offsetText === undefined ? localOffsetSecondsAt(Date.now()) : parseInitOffset(offsetText, offsetText, 0)
  const tz = nonEmpty(init.tz) ?? (omitted ? runtimeTimeZoneName() : undefined)
  const min = nonEmpty(init.min)
  const max = nonEmpty(init.max)
  const domain = resolveDomain(min, max, { now, off })
  return new Context(now, off, tz, min, max, domain)
}

// ---------- 6.1 パース ----------

export function newParserContext(init?: ParserContextInit): ParserContext {
  return makeContext(init ?? {})
}

export function newParserContextSafe(init?: ParserContextInit): Result<ParserContext> {
  return safely(() => newParserContext(init))
}

export function parseTimestamp(s: string, init?: ParserContextInit): EpochMs {
  return makeContext(init ?? {}).parseTimestamp(s)
}

export function parseTimestampSafe(s: string, init?: ParserContextInit): Result<EpochMs> {
  return safely(() => parseTimestamp(s, init))
}

export function parseDuration(s: string): DurationMs {
  const src = sourceOf(s)
  return toDurationNumber(parseAmountAst(s, src), src, 0)
}

export function parseDurationSafe(s: string): Result<DurationMs> {
  return safely(() => parseDuration(s))
}

export function parseTimeRange(s: string, init?: ParserContextInit): TimeRange {
  return makeContext(init ?? {}).parseTimeRange(s)
}

export function parseTimeRangeSafe(s: string, init?: ParserContextInit): Result<TimeRange> {
  return safely(() => parseTimeRange(s, init))
}

export function parseTimeRangeFromEnds(since?: string, until?: string, init?: ParserContextInit): TimeRange {
  return makeContext(init ?? {}).parseTimeRangeFromEnds(since, until)
}

export function parseTimeRangeFromEndsSafe(since?: string, until?: string, init?: ParserContextInit): Result<TimeRange> {
  return safely(() => parseTimeRangeFromEnds(since, until, init))
}

// ---------- 6.2 出力と正規化 ----------

function outputOffset(offset: Offset | undefined): number {
  if (offset === undefined) return localOffsetSecondsAt(Date.now())
  const off = parseOffsetText(offset)
  if (off === undefined) throw new RangeError(`${OFFSET_FORM_MESSAGE} (${offset})`)
  return off
}

function checkEpochArg(ts: number): void {
  if (!Number.isFinite(ts) || !isEpochMsInRange(ts)) {
    throw new RangeError(`日時は 0001-01-01T00:00:00Z から 275760-09-13T00:00:00Z までの epoch ms の有限の number で渡す (${ts})`)
  }
}

export function formatTimestamp(ts: EpochMs, offset?: Offset): string {
  checkEpochArg(ts)
  return formatEpochMs(ts, outputOffset(offset))
}

export function formatDuration(d: DurationMs, opts?: FormatDurationOptions): string {
  if (!Number.isFinite(d) || !isDurationMsInRange(d)) {
    throw new RangeError(`期間は絶対値が 2^53 − 1 ms までの有限の number で渡す (${d})`)
  }
  return formatDurationMs(d, opts ?? {})
}

function formatRangeWith(r: TimeRange, off: number): string {
  const since = r.since === null ? '' : formatEpochMs(r.since, off)
  const until = r.until === null ? '' : formatEpochMs(r.until, off)
  return `${since}..${until}`
}

export function formatTimeRange(r: TimeRange, offset?: Offset): string {
  if (r.since !== null) checkEpochArg(r.since)
  if (r.until !== null) checkEpochArg(r.until)
  return formatRangeWith(r, outputOffset(offset))
}

export function normalizeTimestamp(s: string, init?: ParserContextInit): string {
  const p = makeContext(init ?? {})
  return formatEpochMs(p.parseTimestamp(s), p.off)
}

export function normalizeTimestampSafe(s: string, init?: ParserContextInit): Result<string> {
  return safely(() => normalizeTimestamp(s, init))
}

export function normalizeDuration(s: string): string {
  return normalizeDurationMs(parseDuration(s))
}

export function normalizeDurationSafe(s: string): Result<string> {
  return safely(() => normalizeDuration(s))
}

export function normalizeTimeRange(s: string, init?: ParserContextInit): string {
  const p = makeContext(init ?? {})
  return formatRangeWith(p.parseTimeRange(s), p.off)
}

export function normalizeTimeRangeSafe(s: string, init?: ParserContextInit): Result<string> {
  return safely(() => normalizeTimeRange(s, init))
}

// ---------- 6.3 コンテキストの文字列 ----------

export function parseContextString(s: string, base?: ParserContextInit): ParserContextInit {
  const out: ParserContextInit = { ...base }
  if (s === '') return out
  const entries = splitContextString(s)
  const offsetEntry = entries.get('offset')
  const tzEntry = entries.get('tz')

  // 1. offset を確定する (offset と tz は一体の設定として上書きする)
  let offsetFromString: ContextEntry | undefined
  if (offsetEntry !== undefined || tzEntry !== undefined) {
    out.offset = nonEmpty(offsetEntry?.value)
    out.tz = nonEmpty(tzEntry?.value)
    offsetFromString = offsetEntry
  }
  const offsetText = nonEmpty(out.offset)
  const off =
    offsetText === undefined
      ? localOffsetSecondsAt(Date.now())
      : offsetFromString !== undefined
        ? parseInitOffset(offsetText, s, offsetFromString.valuePos)
        : parseInitOffset(offsetText, offsetText, 0)

  // 2. now を確定する
  const nowEntry = entries.get('now')
  if (nowEntry !== undefined) {
    if (nowEntry.value === '') {
      out.now = undefined
    } else {
      const src = contextSource(s, nowEntry.valuePos, 'now')
      out.now = evalPoint(parseTimestampAst(nowEntry.value, src), { now: Date.now(), off }, src)
    }
  }

  // 3. 定義域を確定した now とオフセットで解決し、誤りがないか調べる
  const minEntry = entries.get('min')
  const maxEntry = entries.get('max')
  if (minEntry !== undefined) out.min = nonEmpty(minEntry.value)
  if (maxEntry !== undefined) out.max = nonEmpty(maxEntry.value)
  const now = out.now === undefined ? Date.now() : checkNow(out.now)
  resolveDomain(
    nonEmpty(out.min),
    nonEmpty(out.max),
    { now, off },
    minEntry === undefined ? undefined : contextSource(s, minEntry.valuePos, 'min'),
    maxEntry === undefined ? undefined : contextSource(s, maxEntry.valuePos, 'max'),
  )
  return out
}

export function parseContextStringSafe(s: string, base?: ParserContextInit): Result<ParserContextInit> {
  return safely(() => parseContextString(s, base))
}

export function formatContextString(p: ParserContext): string {
  const off = parseOffsetText(p.offset) ?? 0
  const min = p.min === undefined ? '' : spaceToT(p.min)
  const max = p.max === undefined ? '' : spaceToT(p.max)
  return `now=${formatEpochMs(p.now, off)},offset=${p.offset},tz=${p.tz ?? ''},min=${min},max=${max}`
}

// 実行環境の process.env (ブラウザなど process がない環境では undefined)
function processEnv(): Record<string, string | undefined> | undefined {
  const proc: unknown = Reflect.get(globalThis, 'process')
  if (typeof proc !== 'object' || proc === null) return undefined
  const env: unknown = Reflect.get(proc, 'env')
  if (typeof env !== 'object' || env === null) return undefined
  const value: unknown = Reflect.get(env, 'TIMEFORM_CONTEXT')
  return { TIMEFORM_CONTEXT: typeof value === 'string' ? value : undefined }
}

export function readContextEnv(base?: ParserContextInit, env?: Record<string, string | undefined>): ParserContextInit {
  const value = (env ?? processEnv())?.['TIMEFORM_CONTEXT']
  if (value === undefined) return { ...base }
  return parseContextString(value, base)
}

export function readContextEnvSafe(base?: ParserContextInit, env?: Record<string, string | undefined>): Result<ParserContextInit> {
  return safely(() => readContextEnv(base, env))
}

// ---------- 6.4 ローカルのオフセットの問い合わせ ----------

export function hasLocalOffsetChange(year?: number): boolean {
  const y = year ?? new Date().getUTCFullYear()
  if (!Number.isInteger(y) || y < 1 || y > 275760) {
    throw new RangeError(`year は 1 から 275760 までの整数で渡す (${y})`)
  }
  const first = Number(daysFromCivil(BigInt(y), 1n, 1n))
  const last = Number(daysFromCivil(BigInt(y + 1), 1n, 1n)) - 1
  const base = localOffsetSecondsAt(first * MS_PER_DAY)
  for (let d = first + 1; d <= last; d++) {
    const t = d * MS_PER_DAY
    if (t > MAX_EPOCH_MS) break
    if (localOffsetSecondsAt(t) !== base) return true
  }
  return false
}
