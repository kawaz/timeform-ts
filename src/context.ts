// コンテキストの解決 (仕様「コンテキスト」「読み込み」の評価順)

import { isTimestampInRange } from './calendar.ts'
import { resolveDomain } from './endpoint.ts'
import { asContextError, TimeformError } from './error.ts'
import { formatOffset, localOffset, parseOffset } from './offset.ts'
import { evalPoint, parsePointString } from './point.ts'

export type Context = {
  now?: string | number | Date | undefined // number は epoch ms、string は日時の式。省略 (undefined) 時は実際の現在時刻
  offset?: string | undefined // 省略 (undefined) 時は実行環境のローカルオフセット
  min?: string | number | Date | undefined // 定義域の下端。number は epoch ms、string は端点の式
  max?: string | number | Date | undefined // 定義域の上端
}

// 1 回の処理単位で共有する値。now を ms に、offset を仕様「日時の出力」の形に固定する。min / max は式のまま持つ
export type ResolvedContext = Omit<Context, 'now' | 'offset'> & { now: number; offset: string }

// number と Date の値を検査して epoch ms にする (NaN・Infinity・範囲外・不正な Date は invalid_context)
function contextValue(x: number | Date): number {
  const v = typeof x === 'number' ? x : x.getTime()
  if (!isTimestampInRange(v)) throw new TimeformError('invalid_context', 'invalid_context_value', String(x), 0)
  return v
}

// コンテキストを、offset → now → min / max の順に解決する。誤りはすべて invalid_context。
// 省略は undefined だけで、空文字列は省略と同じに扱わずエラーにする (仕様「字句」: 変数が空に展開された事故を省略と取り違えないため)
export function resolveContext(ctx?: Context): ResolvedContext {
  const c = ctx ?? {}
  // 1. offset を確定する (省略時は解決時点のローカルオフセット)
  let off = localOffset()
  if (c.offset !== undefined) {
    const o = parseOffset(c.offset)
    if (o === undefined) throw new TimeformError('invalid_context', 'invalid_context_offset', c.offset, 0)
    off = o
  }
  // 2. now を ms に解決する。式は実際の現在時刻と 1 で確定したオフセットで評価する
  const n = c.now
  const now =
    n === undefined
      ? Date.now()
      : typeof n === 'string'
        ? asContextError(() => evalPoint(parsePointString(n), Date.now(), off).v)
        : contextValue(n)
  // 3. min / max を検証する (解決した値は持たず、式のまま残す)
  const out: ResolvedContext = { now, offset: formatOffset(off) }
  const min = c.min
  const max = c.max
  if (min !== undefined) {
    if (typeof min !== 'string') contextValue(min)
    out.min = min
  }
  if (max !== undefined) {
    if (typeof max !== 'string') contextValue(max)
    out.max = max
  }
  asContextError(() => resolveDomain(min, max, now, off))
  return out
}
