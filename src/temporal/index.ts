// @kawaz/timeform/temporal: 値を Temporal の型で持つ版 (API 2)。Temporal はグローバルの Temporal を使う

import { defineApi } from '../core/api.ts'
import type { Result } from '../core/error.ts'
import type { FormatDurationOptions } from '../core/format.ts'
import { TEMPORAL_VARIANT } from './variant.ts'

export { TimeformError } from '../core/error.ts'
export type { Result, TimeformErrorKind } from '../core/error.ts'
export type { FormatDurationOptions, Unit } from '../core/format.ts'
export { hasLocalOffsetChange } from '../core/local.ts'

export type Offset = string // "Z"、"z"、"±HH:MM"、"±HHMM"、"±HH:MM:SS"、"±HHMMSS" のどれか

export type ParserContextInit = {
  now?: Temporal.Instant | undefined
  offset?: Offset | undefined
  tz?: string | undefined
  tzEnabled?: boolean | undefined
  min?: string | undefined
  max?: string | undefined
}

// 半開区間 [since, until)。null はその側が無制限。since ≥ until は空区間 (端点の値は正規化せずそのまま持つ)
export type TimeRange = { since: Temporal.Instant | null; until: Temporal.Instant | null }

export interface ParserContext {
  readonly now: Temporal.Instant
  readonly offset: Offset
  readonly tz: string | undefined
  readonly domain: TimeRange
  readonly min: string | undefined
  readonly max: string | undefined
  withNow(now?: Temporal.Instant): ParserContext
  withNowSafe(now?: Temporal.Instant): Result<ParserContext>
  parseTimestamp(s: string): Temporal.Instant
  parseTimestampSafe(s: string): Result<Temporal.Instant>
  parseDuration(s: string): Temporal.Duration
  parseDurationSafe(s: string): Result<Temporal.Duration>
  parseTimeRange(s: string): TimeRange
  parseTimeRangeSafe(s: string): Result<TimeRange>
  parseTimeRangeFromEnds(since?: string, until?: string): TimeRange
  parseTimeRangeFromEndsSafe(since?: string, until?: string): Result<TimeRange>
}

const api = defineApi(TEMPORAL_VARIANT)

// ---------- パース (API 1.1) ----------

export function newParserContext(init?: ParserContextInit): ParserContext {
  return api.newParserContext(init)
}

export function newParserContextSafe(init?: ParserContextInit): Result<ParserContext> {
  return api.newParserContextSafe(init)
}

export function parseTimestamp(s: string, init?: ParserContextInit): Temporal.Instant {
  return api.parseTimestamp(s, init)
}

export function parseTimestampSafe(s: string, init?: ParserContextInit): Result<Temporal.Instant> {
  return api.parseTimestampSafe(s, init)
}

export function parseDuration(s: string): Temporal.Duration {
  return api.parseDuration(s)
}

export function parseDurationSafe(s: string): Result<Temporal.Duration> {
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

// ---------- 出力と正規化 (API 1.2) ----------

export function formatTimestamp(ts: Temporal.Instant, offset?: Offset): string {
  return api.formatTimestamp(ts, offset)
}

export function formatDuration(d: Temporal.Duration, opts?: FormatDurationOptions): string {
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

// ---------- コンテキストの文字列 (API 1.3) ----------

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
