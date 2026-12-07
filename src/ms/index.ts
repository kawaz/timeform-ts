// @kawaz/timeform/ms: 値を ms 単位の number で持つ版 (API 1)

import { defineApi } from '../core/api.ts'
import type { Result } from '../core/error.ts'
import type { FormatDurationOptions } from '../core/format.ts'
import { MS_VARIANT } from './variant.ts'

export { TimeformError } from '../core/error.ts'
export type { Result, TimeformErrorKind } from '../core/error.ts'
export type { FormatDurationOptions, Unit } from '../core/format.ts'
export { hasLocalOffsetChange } from '../core/local.ts'

export type EpochMs = number // 日時 (epoch からの ms。小数も含む)
export type DurationMs = number // 期間 (ms。小数も含む)
export type Offset = string // "Z"、"z"、"±HH:MM"、"±HHMM"、"±HH:MM:SS"、"±HHMMSS" のどれか

export type ParserContextInit = {
  now?: EpochMs | undefined
  offset?: Offset | undefined
  tz?: string | undefined
  tzEnabled?: boolean | undefined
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

const api = defineApi(MS_VARIANT)

// ---------- 6.1 パース ----------

export function newParserContext(init?: ParserContextInit): ParserContext {
  return api.newParserContext(init)
}

export function newParserContextSafe(init?: ParserContextInit): Result<ParserContext> {
  return api.newParserContextSafe(init)
}

export function parseTimestamp(s: string, init?: ParserContextInit): EpochMs {
  return api.parseTimestamp(s, init)
}

export function parseTimestampSafe(s: string, init?: ParserContextInit): Result<EpochMs> {
  return api.parseTimestampSafe(s, init)
}

export function parseDuration(s: string): DurationMs {
  return api.parseDuration(s)
}

export function parseDurationSafe(s: string): Result<DurationMs> {
  return api.parseDurationSafe(s)
}

export function parseTimeRange(s: string, init?: ParserContextInit): TimeRange {
  return api.parseTimeRange(s, init)
}

export function parseTimeRangeSafe(s: string, init?: ParserContextInit): Result<TimeRange> {
  return api.parseTimeRangeSafe(s, init)
}

export function parseTimeRangeFromEnds(since?: string, until?: string, init?: ParserContextInit): TimeRange {
  return api.parseTimeRangeFromEnds(since, until, init)
}

export function parseTimeRangeFromEndsSafe(since?: string, until?: string, init?: ParserContextInit): Result<TimeRange> {
  return api.parseTimeRangeFromEndsSafe(since, until, init)
}

// ---------- 6.2 出力と正規化 ----------

export function formatTimestamp(ts: EpochMs, offset?: Offset): string {
  return api.formatTimestamp(ts, offset)
}

export function formatDuration(d: DurationMs, opts?: FormatDurationOptions): string {
  return api.formatDuration(d, opts)
}

export function formatTimeRange(r: TimeRange, offset?: Offset): string {
  return api.formatTimeRange(r, offset)
}

export function normalizeTimestamp(s: string, init?: ParserContextInit): string {
  return api.normalizeTimestamp(s, init)
}

export function normalizeTimestampSafe(s: string, init?: ParserContextInit): Result<string> {
  return api.normalizeTimestampSafe(s, init)
}

export function normalizeDuration(s: string): string {
  return api.normalizeDuration(s)
}

export function normalizeDurationSafe(s: string): Result<string> {
  return api.normalizeDurationSafe(s)
}

export function normalizeTimeRange(s: string, init?: ParserContextInit): string {
  return api.normalizeTimeRange(s, init)
}

export function normalizeTimeRangeSafe(s: string, init?: ParserContextInit): Result<string> {
  return api.normalizeTimeRangeSafe(s, init)
}

// ---------- 6.3 コンテキストの文字列 ----------

export function parseContextString(s: string, base?: ParserContextInit): ParserContextInit {
  return api.parseContextString(s, base)
}

export function parseContextStringSafe(s: string, base?: ParserContextInit): Result<ParserContextInit> {
  return api.parseContextStringSafe(s, base)
}

export function formatContextString(p: ParserContext): string {
  return api.formatContextString(p)
}

export function readContextEnv(base?: ParserContextInit, env?: Record<string, string | undefined>): ParserContextInit {
  return api.readContextEnv(base, env)
}

export function readContextEnvSafe(base?: ParserContextInit, env?: Record<string, string | undefined>): Result<ParserContextInit> {
  return api.readContextEnvSafe(base, env)
}
