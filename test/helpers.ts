import { expect } from 'bun:test'
import {
  formatTimestamp,
  newParserContext,
  type ParserContext,
  type ParserContextInit,
  type Result,
  type TimeformErrorKind,
  type TimeRange,
} from '../src/ms/index.ts'

// 仕様「解決例」の表の多くが使う now (月曜)
export const NOW = Date.parse('2026-11-30T15:20:45.500Z')

export function ctx(init: ParserContextInit = {}): ParserContext {
  return newParserContext({ now: NOW, offset: '+00:00', ...init })
}

// 日時を UTC の RFC 3339 の形にする (期待値の比較用)
export function z(v: number | null): string {
  return v === null ? '…' : formatTimestamp(v, 'Z')
}

// 区間を仕様「解決例」の表の書き方 ([since, until)。無制限は …) にする
export function range(r: TimeRange): string {
  return `${r.since === null ? '(' : '['}${z(r.since)}, ${z(r.until)})`
}

export function expectError<T>(r: Result<T>, kind: TimeformErrorKind, index?: number): void {
  if (r.ok) throw new Error(`エラーを期待したが成功した: ${JSON.stringify(r.value)}`)
  expect(r.error.kind).toBe(kind)
  if (index !== undefined) expect(r.error.index).toBe(index)
}
