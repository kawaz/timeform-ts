// 実行環境のローカルのオフセットとタイムゾーン名 (§6 のオフセットの扱い)

// 時点 t (epoch ms) での実行環境のローカルのオフセット (秒)。
// 分より下を切り捨てる getTimezoneOffset() ではなく、ローカルの年・月・日・時・分・秒から求める (秒まであるオフセットを落とさないため)
export function localOffsetSecondsAt(t: number): number {
  const tSec = Math.floor(t / 1000) * 1000
  const d = new Date(tSec)
  const u = new Date(0)
  u.setUTCFullYear(d.getFullYear(), d.getMonth(), d.getDate())
  u.setUTCHours(d.getHours(), d.getMinutes(), d.getSeconds(), 0)
  return Math.round((u.getTime() - tSec) / 1000)
}

let cachedTimeZoneName: { value: string | undefined } | undefined

// 実行環境のタイムゾーン名。初めて必要になったときに 1 回だけ Intl から名前だけを読み、以降は読み直さない
export function runtimeTimeZoneName(): string | undefined {
  if (cachedTimeZoneName === undefined) {
    let value: string | undefined
    try {
      const name = Intl.DateTimeFormat().resolvedOptions().timeZone
      value = typeof name === 'string' && name !== '' ? name : undefined
    } catch {
      value = undefined
    }
    cachedTimeZoneName = { value }
  }
  return cachedTimeZoneName.value
}
