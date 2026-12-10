// コンテキスト文字列 (仕様「コンテキスト文字列」) の読み込みと書き出し、環境変数 TIMEFORM_CONTEXT の読み取り

import { type Context, resolveContext } from './context.ts'
import { type Endpoint, parseEndpointString } from './endpoint.ts'
import { TimeformError } from './error.ts'
import { formatTimestamp } from './format-timestamp.ts'
import { parseOffset } from './offset.ts'
import { parsePointString } from './point.ts'

type Entry = { readonly value: string; readonly pos: number }

// , の直後にキー (英数字と _) と = が続く位置で要素に分け、各要素を最初の = でキーと値に分ける。
// = を含まない要素は読み捨て、同じキーは後に書いたものを使う
function entries(s: string): Map<string, Entry> {
  const starts = [0]
  for (const m of s.matchAll(/,(?=[A-Za-z0-9_]+=)/g)) starts.push(m.index + 1)
  const out = new Map<string, Entry>()
  for (let k = 0; k < starts.length; k++) {
    const start = starts[k] ?? 0
    const next = starts[k + 1]
    const element = s.slice(start, next === undefined ? s.length : next - 1)
    const eq = element.indexOf('=')
    if (eq >= 0) out.set(element.slice(0, eq), { value: element.slice(eq + 1), pos: start + eq + 1 })
  }
  return out
}

function nonEmpty(e: Entry | undefined): string | undefined {
  return e === undefined || e.value === '' ? undefined : e.value
}

// コンテキスト文字列の中の値 (先頭の位置は pos) の構文を解析する。誤りは invalid_context にし、reason は式そのものの理由コードを保つ。
// input はコンテキスト文字列の全体、index はその中の位置
function inString<T>(s: string, pos: number, f: () => T): T {
  try {
    return f()
  } catch (e) {
    if (e instanceof TimeformError) throw new TimeformError('invalid_context', e.reason, s, pos + e.index)
    throw e
  }
}

// base から引き継いだ定義域の端点の形 (組の形の確認だけに使い、base の値そのものは検査しない)。形が分からなければ undefined
function baseEndpointKind(x: Context['min']): Endpoint['kind'] | 'none' | undefined {
  if (x === undefined) return 'none'
  if (typeof x !== 'string') return 'value'
  try {
    return parseEndpointString(x).kind
  } catch (e) {
    if (e instanceof TimeformError) return undefined
    throw e
  }
}

// 文字列に書かれたキーの値の構文を、読む時に検査する (評価はしないので now もオフセットも要らない。範囲外や clock_mismatch は
// resolveContext が出す)。offset と tz の形、now の式 (日時の式)、min と max の式 (区間の端点) と、その 2 つをそろえた時の形
function check(s: string, m: Map<string, Entry>, base: Context | undefined): void {
  const offset = m.get('offset')
  if (offset !== undefined && offset.value !== '' && parseOffset(offset.value) === undefined) {
    throw new TimeformError('invalid_context', 'invalid_context_offset', s, offset.pos)
  }
  // + か - で始まる tz と Z / z は固定のオフセットとして読む (それ以外はタイムゾーン名で、名前を調べるのは resolveContext)
  const tz = m.get('tz')
  if (tz !== undefined && /^[+-]/.test(tz.value) && parseOffset(tz.value) === undefined) {
    throw new TimeformError('invalid_context', 'invalid_context_offset', s, tz.pos)
  }
  const now = m.get('now')
  if (now !== undefined && now.value !== '') inString(s, now.pos, () => parsePointString(now.value))
  const min = m.get('min')
  const max = m.get('max')
  if (min === undefined && max === undefined) return
  // 端点ごとの形。文字列に書かれた側は構文を検査し、書かれていない側は base の形を組の確認にだけ使う
  const kind = (e: Entry | undefined, b: Context['min']): Endpoint['kind'] | 'none' | undefined => {
    if (e === undefined) return baseEndpointKind(b)
    if (e.value === '') return 'none'
    const k = inString(s, e.pos, () => parseEndpointString(e.value)).kind
    // 符号なしの項で始まる端点が演算を含む (区間の端点の誤り)
    if (k === 'missing_sign') throw new TimeformError('invalid_context', 'missing_sign', s, e.pos)
    return k
  }
  const lo = kind(min, base?.min)
  const hi = kind(max, base?.max)
  // 両方が Duration なら起点が決まらない。報告は上端の値の先頭 (上端が base のものなら下端の値の先頭)
  const at = max ?? min
  if (lo === 'dur' && hi === 'dur' && at !== undefined) throw new TimeformError('invalid_context', 'range_without_anchor', s, at.pos)
}

// コンテキスト文字列を解析し、base をキー単位で上書きした Context を返す。キーは 3 つの状態を区別して読む
// (値がある: その値、null (値が空文字): 既定へ戻す、キーが無い: base を引き継ぐ)。now・min・max・offset の null は
// Context では undefined にし、tz の null は null のまま入れる。文字列に書かれた値の構文は読む時に検査し (base から
// 引き継いだ値は検査しない)、評価と時計の決定は resolveContext が担う。返すのは定義なので、now・min・max は式の文字列のまま
export function parseContextString(s: string, base?: Context): Context {
  const out: Context = { ...base }
  const m = entries(s)
  check(s, m, base)
  // offset と tz は 1 組の設定。どちらか一方でも書かれていれば (値でも null でも)、base の offset と tz はどちらも引き継がず、
  // 文字列に書かれた内容だけから決める (書かれていない方はキーが無い状態)
  const offset = m.get('offset')
  const tz = m.get('tz')
  if (offset !== undefined || tz !== undefined) {
    out.offset = nonEmpty(offset)
    out.tz = tz === undefined ? undefined : tz.value === '' ? null : tz.value
  }
  if (m.has('now')) out.now = nonEmpty(m.get('now'))
  if (m.has('min')) out.min = nonEmpty(m.get('min'))
  if (m.has('max')) out.max = nonEmpty(m.get('max'))
  return out
}

// 日付と時刻の間の空白を T にする (角括弧の注記の中は変えない)
function spaceToT(expr: string): string {
  let out = ''
  let depth = 0
  for (const ch of expr) {
    if (ch === '[') depth++
    else if (ch === ']') depth = Math.max(0, depth - 1)
    out += ch === ' ' && depth === 0 ? 'T' : ch
  }
  return out
}

// Context を解決してから 5 キー (now、offset、tz、min、max) をすべて書き出す。
// tz は計算に使った時計で、この版は固定のオフセットで計算するので offset と同じ固定のオフセットを書く
export function formatContextString(ctx?: Context): string {
  const rc = resolveContext(ctx)
  const bound = (x: string | number | Date | undefined): string =>
    x === undefined ? '' : typeof x === 'string' ? spaceToT(x) : formatTimestamp(typeof x === 'number' ? x : x.getTime(), rc.offset)
  return `now=${formatTimestamp(rc.now, rc.offset)},offset=${rc.offset},tz=${rc.offset},min=${bound(rc.min)},max=${bound(rc.max)}`
}

// 実行環境の process.env の TIMEFORM_CONTEXT (process がない実行環境では undefined)
function processContextEnv(): string | undefined {
  const proc: unknown = Reflect.get(globalThis, 'process')
  if (typeof proc !== 'object' || proc === null) return undefined
  const env: unknown = Reflect.get(proc, 'env')
  if (typeof env !== 'object' || env === null) return undefined
  const value: unknown = Reflect.get(env, 'TIMEFORM_CONTEXT')
  return typeof value === 'string' ? value : undefined
}

// 環境変数 TIMEFORM_CONTEXT を読み、base を上書きした Context を返す。env を省略すると process.env を読む
export function readContextEnv(base?: Context, env?: Record<string, string | undefined>): Context {
  const value = env === undefined ? processContextEnv() : env['TIMEFORM_CONTEXT']
  return value === undefined ? { ...base } : parseContextString(value, base)
}
