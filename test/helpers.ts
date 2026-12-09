import { expect } from 'bun:test'
import { type Context, type ErrorKind, formatTimestamp, type Result, type TimeRange, TimeformError } from '../src/index.ts'

// 仕様「解決例」の表の多くが使う now (月曜)
export const NOW = Date.parse('2026-11-30T15:20:45.500Z')

// 解決例の表のコンテキスト (now は NOW、オフセットは +00:00)。init で上書きできる
export function ctx(init: Context = {}): Context {
  return { now: NOW, offset: '+00:00', ...init }
}

// 日時を UTC の RFC 3339 の形にする (期待値の比較用)
export function z(v: number | null): string {
  return v === null ? '…' : formatTimestamp(v, 'Z')
}

// 区間を仕様「解決例」の表の書き方 ([since, until)。無制限は …) にする
export function range(r: TimeRange): string {
  return `${r.since === null ? '(' : '['}${z(r.since)}, ${z(r.until)})`
}

// f が TimeformError を throw し、その分類 (と位置) が期待どおりかを確かめて、エラーを返す
export function expectError<T>(f: () => T, kind: ErrorKind, index?: number): TimeformError {
  try {
    f()
  } catch (e) {
    if (!(e instanceof TimeformError)) throw e
    expect(e.kind).toBe(kind)
    if (index !== undefined) expect(e.index).toBe(index)
    return e
  }
  throw new Error('TimeformError を期待したが成功した')
}

// safe(fn) の失敗の Result の分類 (と位置) を確かめる
export function expectFailed<T>(r: Result<T>, kind: ErrorKind, index?: number): TimeformError {
  if (r.ok) throw new Error(`エラーを期待したが成功した: ${JSON.stringify(r.value)}`)
  expect(r.error.kind).toBe(kind)
  if (index !== undefined) expect(r.error.index).toBe(index)
  return r.error
}
