// 実行環境のローカルのオフセットとタイムゾーン名 (§6 のオフセットの扱い)

import { daysFromCivil, MS_PER_DAY } from './calendar.ts'
import { MAX_EPOCH_MS } from './range.ts'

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

// 実行環境のローカルのオフセットが、その年 (UTC の 1 月 1 日から 12 月 31 日まで) のうちに変わるか (§6.4)
export function hasLocalOffsetChange(year?: number): boolean {
  const y = year ?? new Date().getUTCFullYear()
  if (!Number.isInteger(y) || y < 1 || y > 275760) {
    throw new RangeError(`year は 1 から 275760 までの整数で渡す (${y})`)
  }
  const first = Number(daysFromCivil(BigInt(y), 1n, 1n))
  const last = Number(daysFromCivil(BigInt(y + 1), 1n, 1n)) - 1
  const base = localOffsetSecondsAt(first * MS_PER_DAY)
  for (let d = first + 1; d <= last; d++) {
    const t = d * MS_PER_DAY
    if (t > MAX_EPOCH_MS) break
    if (localOffsetSecondsAt(t) !== base) return true
  }
  return false
}
