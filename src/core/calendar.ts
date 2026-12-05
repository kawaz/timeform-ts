// 先発グレゴリオ暦 (RFC 3339 の暦を過去へ延ばしたもの) の日付計算。
// 日付は 1970-01-01 からの日数 (epoch day) で表す。

import { floorDiv, floorMod } from './decimal.ts'

export const MS_PER_DAY = 86_400_000
export const MS_PER_DAY_BIG = 86_400_000n

// 年・月 (1–12)・日 (1 以上、月の日数を超えてもよい) から epoch day を求める
export function daysFromCivil(year: bigint, month: bigint, day: bigint): bigint {
  const y = month <= 2n ? year - 1n : year
  const era = floorDiv(y, 400n)
  const yoe = y - era * 400n
  const mp = month > 2n ? month - 3n : month + 9n
  const doy = (153n * mp + 2n) / 5n
  const doe = yoe * 365n + yoe / 4n - yoe / 100n + doy
  return era * 146097n + doe - 719468n + (day - 1n)
}

export type Civil = { year: number; month: number; day: number }

// epoch day から年・月・日を求める (扱う値の範囲では number で正確に計算できる)
export function civilFromDays(z: number): Civil {
  const zz = z + 719468
  const era = Math.floor(zz / 146097)
  const doe = zz - era * 146097
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365)
  const y = yoe + era * 400
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100))
  const mp = Math.floor((5 * doy + 2) / 153)
  const day = doy - Math.floor((153 * mp + 2) / 5) + 1
  const month = mp < 10 ? mp + 3 : mp - 9
  return { year: month <= 2 ? y + 1 : y, month, day }
}

export function isLeapYear(year: bigint): boolean {
  return floorMod(year, 4n) === 0n && (floorMod(year, 100n) !== 0n || floorMod(year, 400n) === 0n)
}

export function daysInMonth(year: bigint, month: bigint): bigint {
  switch (month) {
    case 2n:
      return isLeapYear(year) ? 29n : 28n
    case 4n:
    case 6n:
    case 9n:
    case 11n:
      return 30n
    default:
      return 31n
  }
}

// 0 = 日曜 … 6 = 土曜 (1970-01-01 は木曜)
export function weekdayOfDays(z: number): number {
  return (((z + 4) % 7) + 7) % 7
}
