// コンテキストの解決 (仕様「コンテキスト」「読み込み」の評価順)

import { isTimestampInRange } from './calendar.ts'
import { resolveDomain } from './endpoint.ts'
import { asContextError, TimeformError } from './error.ts'
import { formatOffset, localOffset, parseOffset, zoneOffsetAt } from './offset.ts'
import { evalPoint, parsePointString } from './point.ts'

export type Context = {
  now?: string | number | Date | undefined // number は epoch ms、string は日時の式。省略 (undefined) 時は実際の現在時刻
  offset?: string | undefined // 省略 (undefined) 時は時計 (tz) から決まる。時計も既定なら実行環境のローカルオフセット
  // 計算に使った時計 (仕様「コンテキスト文字列」の tz)。固定のオフセットかタイムゾーン名、null は既定の時計 (実行環境の時計)。
  // 名前でも計算は固定のオフセットで行い、名前のオフセットは offset との照合と、offset が無い時のオフセットに使う
  tz?: string | null | undefined
  min?: string | number | Date | undefined // 定義域の下端。number は epoch ms、string は端点の式
  max?: string | number | Date | undefined // 定義域の上端
}

// 1 回の処理単位で共有する値。now を ms に、offset を仕様「日時の出力」の形に固定する。min / max は式のまま持つ。
// 固定のオフセットで計算するものなので tz は持たない ({ ...resolved, now: 別の値 } で古い tz が残って照合に落ちないようにするため)
export type ResolvedContext = Omit<Context, 'now' | 'offset' | 'tz'> & { now: number; offset: string }

// number と Date の値を検査して epoch ms にする (NaN・Infinity・範囲外・不正な Date は invalid_context)
function contextValue(x: number | Date): number {
  const v = typeof x === 'number' ? x : x.getTime()
  if (!isTimestampInRange(v)) throw new TimeformError('invalid_context', 'invalid_context_value', String(x), 0)
  return v
}

type Clock = {
  readonly off: number // コンテキストのオフセット (秒)
  // 確定した now の時点で照合する時計 (tz が undefined なら実行環境のタイムゾーン)
  readonly check?: { readonly tz: string | undefined; readonly reason: 'context_tz_name_mismatch' | 'context_local_offset_mismatch'; readonly input: string }
}

// tz と offset (given は offset を秒にしたもの) から時計とオフセットを決める (仕様「読み込み」の「時計の決め方」)。
// 既定の時計は、解決する時点 (実際の現在時刻) の実行環境のローカルのオフセットを固定のオフセットとして使う
function decideClock(tz: string | null | undefined, offset: string | undefined, given: number | undefined): Clock {
  // tz のキーが無い: offset に値があればその固定のオフセットが時計、無ければ既定の時計
  if (tz === undefined) return { off: given ?? localOffset() }
  // tz が null: 既定の時計。offset に値があれば、now の時点の実行環境のタイムゾーンのオフセットと照合する
  if (tz === null) {
    if (offset === undefined || given === undefined) return { off: localOffset() }
    return { off: given, check: { tz: undefined, reason: 'context_local_offset_mismatch', input: offset } }
  }
  if (tz === '') throw new TimeformError('invalid_context', 'invalid_context_tz', tz, 0)
  // + か - で始まる値と Z / z は固定のオフセット。オフセットとして正しくなければ誤り
  if (tz.startsWith('+') || tz.startsWith('-') || tz === 'Z' || tz === 'z') {
    const fixed = parseOffset(tz)
    if (fixed === undefined) throw new TimeformError('invalid_context', 'invalid_context_offset', tz, 0)
    // 書き方が違っても同じオフセットなら一致 (Z と +00:00)
    if (given !== undefined && given !== fixed) throw new TimeformError('invalid_context', 'context_tz_mismatch', tz, 0)
    return { off: fixed }
  }
  // それ以外はタイムゾーン名。計算は固定のオフセットで行い、名前の規則 (夏時間) は使わない
  if (given !== undefined) return { off: given, check: { tz, reason: 'context_tz_name_mismatch', input: tz } }
  // offset に値が無ければ、作成時点 (実際の現在時刻) のその名前のオフセット。調べられなければ使うオフセットが決まらない
  const zone = zoneOffsetAt(tz, Date.now())
  if (zone === undefined) throw new TimeformError('invalid_context', 'context_tz_without_offset', tz, 0)
  return { off: zone }
}

// コンテキストを、offset → now → min / max の順に解決する。誤りはすべて invalid_context。
// 省略は undefined だけで、空文字列は省略と同じに扱わずエラーにする (仕様「字句」: 変数が空に展開された事故を省略と取り違えないため)
export function resolveContext(ctx?: Context): ResolvedContext {
  const c = ctx ?? {}
  // 1. 時計を決め、offset を確定する (仕様「読み込み」の「時計の決め方」)。now の時点で照合するものは 2 の後で調べる
  const given = c.offset === undefined ? undefined : parseOffset(c.offset)
  if (c.offset !== undefined && given === undefined) throw new TimeformError('invalid_context', 'invalid_context_offset', c.offset, 0)
  const clock = decideClock(c.tz, c.offset, given)
  const off = clock.off
  // 2. now を ms に解決する。式は実際の現在時刻と 1 で確定したオフセットで評価する
  const n = c.now
  const now =
    n === undefined
      ? Date.now()
      : typeof n === 'string'
        ? asContextError(() => evalPoint(parsePointString(n), Date.now(), off).v)
        : contextValue(n)
  // 時計がタイムゾーン名か既定の時計で offset に値があれば、確定した now の時点のオフセットと照合する
  // (名前のオフセットを調べられない場合は照合しない)
  if (clock.check !== undefined) {
    const zone = zoneOffsetAt(clock.check.tz, now)
    if (zone !== undefined && zone !== off) throw new TimeformError('invalid_context', clock.check.reason, clock.check.input, 0)
  }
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
