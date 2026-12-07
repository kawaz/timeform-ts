// 文法 (仕様「字句と文法」) を読んだ結果の構文木。値の計算は版ごとの評価器が行う。

import type { Dec } from './decimal.ts'

// 書かれたオフセット。欄の範囲 (時 00–23、分と秒 00–59) は評価のときに調べる (invalid_datetime。仕様「エラー分類」)
export type OffsetLit = {
  readonly sign: 1 | -1
  readonly h: number
  readonly m: number
  readonly s: number
  readonly pos: number
}

export type Zone = { readonly offset: OffsetLit | undefined }

// 時刻の欄。frac は小数秒の数字列 (空なら小数秒なし)
export type Clock = {
  readonly h: bigint
  readonly m: bigint
  readonly s: bigint
  readonly frac: string
  readonly pos: number
}

export type DateAnchor = {
  readonly kind: 'date'
  readonly pos: number
  readonly year: bigint | undefined // undefined は年を省いた月日 (仕様「日時の評価」)
  readonly month: bigint
  readonly monthPos: number
  readonly day: bigint
  readonly dayPos: number
  readonly clock: Clock | undefined
  readonly zone: Zone
}

export type TodAnchor = {
  readonly kind: 'tod'
  readonly pos: number
  readonly clock: Clock
  readonly zone: Zone
}

export type Anchor =
  | { readonly kind: 'now'; readonly pos: number }
  | { readonly kind: 'implicit'; readonly pos: number } // 起点を省略した式 (offset_expr)
  | { readonly kind: 'epoch'; readonly pos: number; readonly amount: Dec } // ms
  | DateAnchor
  | TodAnchor

export type TruncUnit = 'Y' | 'M' | 'D' | 'h' | 'm' | 's' | 'sun' | 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat'

// 加減算の項。sign は書かれた符号 (区間の Duration 端点では +1 を入れておき、評価のときに側で決める)
export type DurOp = { readonly kind: 'dur'; readonly pos: number; readonly sign: 1 | -1; readonly amount: Dec } // ms
export type CalOp = {
  readonly kind: 'cal'
  readonly pos: number
  readonly sign: 1 | -1
  readonly months: bigint
  readonly days: bigint
  readonly zone: Zone
}
export type TruncOp = { readonly kind: 'trunc'; readonly pos: number; readonly unit: TruncUnit; readonly zone: Zone }
export type TimeOp = { readonly kind: 'time'; readonly pos: number; readonly clock: Clock; readonly zone: Zone }

export type Op = DurOp | CalOp | TruncOp | TimeOp
export type AddOp = DurOp | CalOp

export type Point = { readonly anchor: Anchor; readonly ops: readonly Op[] }

// 区間の端点 (仕様「区間の端点の解決」)
export type Endpoint =
  | { readonly kind: 'abs'; readonly start: number; readonly point: Point }
  | { readonly kind: 'dur'; readonly start: number; readonly op: AddOp }
  | { readonly kind: 'missing_sign'; readonly start: number }

export type RangeAst = {
  readonly left: Endpoint | undefined
  readonly right: Endpoint | undefined
  readonly sep: number
}
