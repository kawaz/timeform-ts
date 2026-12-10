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

// タイムゾーン名 tz (undefined なら実行環境のタイムゾーン) の時点 t (epoch ms) のオフセット (秒)。
// Intl.DateTimeFormat の数値の parts から壁時計の時刻を組み立て、瞬間との差を取る (オフセットの文字列はロケールや
// CLDR の版で形が変わるので読まない)。秒まであるオフセット (地方平均時の +09:18:59 など) も秒まで得られる。
// 調べられない場合 (実行環境に Intl が無い、名前がタイムゾーンのデータベースに無い) は undefined
export function zoneOffsetAt(tz: string | undefined, t: number): number | undefined {
  if (typeof Intl === 'undefined' || typeof Intl.DateTimeFormat !== 'function') return undefined
  let parts: Intl.DateTimeFormatPart[]
  const sec = Math.floor(t / 1000) * 1000
  try {
    const f = new Intl.DateTimeFormat('en-US', {
      ...(tz === undefined ? {} : { timeZone: tz }),
      hourCycle: 'h23',
      era: 'short',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    })
    parts = f.formatToParts(sec)
  } catch (e) {
    // 知らない名前は RangeError
    if (e instanceof RangeError) return undefined
    throw e
  }
  const p: Record<string, string> = {}
  for (const x of parts) if (x.type !== 'literal') p[x.type] = x.value
  // 年 0 以前は era が BC で返る (年 1 BC が年 0)
  const year = Number(p['year'])
  const d = new Date(0)
  d.setUTCFullYear(p['era'] === 'BC' ? 1 - year : year, Number(p['month']) - 1, Number(p['day']))
  d.setUTCHours(Number(p['hour']), Number(p['minute']), Number(p['second']), 0)
  const off = (d.getTime() - sec) / 1000
  return Number.isFinite(off) ? off + 0 : undefined
}
