// オフセットの文字列と秒の相互変換、ローカルオフセットの読み取り

// 引数のオフセット ("Z"、"z"、"±HH:MM"、"±HHMM"、"±HH:MM:SS"、"±HHMMSS") を秒にする。形が違うか欄が範囲外なら undefined
export function parseOffset(text: string): number | undefined {
  if (text === 'Z' || text === 'z') return 0
  const m = /^([+-])(\d\d)(?::(\d\d)(?::(\d\d))?|(\d\d)(\d\d)?)$/.exec(text)
  if (m === null) return undefined
  const h = Number(m[2])
  const mi = Number(m[3] ?? m[5])
  const se = Number(m[4] ?? m[6] ?? '0')
  if (h > 23 || mi > 59 || se > 59) return undefined
  const sec = h * 3600 + mi * 60 + se
  return m[1] === '-' ? -sec || 0 : sec
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n)
}

// 仕様「日時の出力」の形 (Z、±HH:MM、±HH:MM:SS)
export function formatOffset(sec: number): string {
  if (sec === 0) return 'Z'
  const a = Math.abs(sec)
  const hm = `${sec < 0 ? '-' : '+'}${pad2(Math.floor(a / 3600))}:${pad2(Math.floor(a / 60) % 60)}`
  return a % 60 === 0 ? hm : `${hm}:${pad2(a % 60)}`
}

// 時点 t (epoch ms の整数) での実行環境のローカルオフセット (秒)。getTimezoneOffset() の分単位なので、秒単位のオフセットは取れない
export function localOffsetAt(t: number): number {
  return -new Date(t).getTimezoneOffset() * 60 || 0
}

// 呼び出した時点のローカルオフセット (秒)
export function localOffset(): number {
  return localOffsetAt(Date.now())
}

// 引数のオフセットを秒にする。形が違えば RangeError (呼び出し側プログラムの誤り)
export function offsetArg(text: string): number {
  const off = parseOffset(text)
  if (off === undefined) throw new RangeError(`Invalid offset: ${text}`)
  return off
}
