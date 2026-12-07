// コンテキストの文字列 (仕様「コンテキスト文字列」) を要素に分ける (版をまたいで共有する)

export const CONTEXT_KEYS = ['now', 'offset', 'tz', 'tz_enabled', 'min', 'max'] as const
export type ContextKey = (typeof CONTEXT_KEYS)[number]

export type ContextEntry = { readonly value: string; readonly valuePos: number }

function isContextKey(k: string): k is ContextKey {
  return k === 'now' || k === 'offset' || k === 'tz' || k === 'tz_enabled' || k === 'min' || k === 'max'
}

// `,` の直後にキー (英数字と _) と = が続く位置で要素に分け、各要素を最初の = でキーと値に分ける。
// 未定義のキーの要素と = を含まない要素は読み捨て、同じキーは後に書いたものを使う。
export function splitContextString(s: string): Map<ContextKey, ContextEntry> {
  const starts = [0]
  const boundary = /,(?=[A-Za-z0-9_]+=)/g
  for (const m of s.matchAll(boundary)) starts.push(m.index + 1)
  const out = new Map<ContextKey, ContextEntry>()
  for (let k = 0; k < starts.length; k++) {
    const start = starts[k] ?? 0
    const next = starts[k + 1]
    const end = next === undefined ? s.length : next - 1
    const element = s.slice(start, end)
    const eq = element.indexOf('=')
    if (eq < 0) continue
    const key = element.slice(0, eq)
    if (!isContextKey(key)) continue
    out.set(key, { value: element.slice(eq + 1), valuePos: start + eq + 1 })
  }
  return out
}

// 定義域の式を書き出すとき、日付と時刻の間の空白を T にする (仕様「書き出し」)。角括弧の注記の中は書かれたまま残す
export function spaceToT(expr: string): string {
  let out = ''
  let depth = 0
  for (const ch of expr) {
    if (ch === '[') depth++
    else if (ch === ']') depth = Math.max(0, depth - 1)
    out += ch === ' ' && depth === 0 ? 'T' : ch
  }
  return out
}
