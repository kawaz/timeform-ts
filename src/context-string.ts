// コンテキスト文字列 (仕様「コンテキスト文字列」) の読み込みと書き出し、環境変数 TIMEFORM_CONTEXT の読み取り

import { type Context, resolveContext } from './context.ts'
import { formatTimestamp } from './format-timestamp.ts'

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

// コンテキスト文字列を解析し、base をキー単位で上書きした Context を返す。キーは 3 つの状態を区別して読む
// (値がある: その値、null (値が空文字): 既定へ戻す、キーが無い: base を引き継ぐ)。now・min・max・offset の null は
// Context では undefined にし、tz の null は null のまま入れる。値の検査と時計の決定は resolveContext が担う
export function parseContextString(s: string, base?: Context): Context {
  const out: Context = { ...base }
  const m = entries(s)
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
