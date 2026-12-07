// 日時の範囲 (API 1、API 2)。どの版も 0001-01-01T00:00:00Z から 275760-09-13T00:00:00Z までの同じ時点を扱う

export const MIN_EPOCH_MS = -62_135_596_800_000
export const MAX_EPOCH_MS = 8.64e15

export const TIMESTAMP_RANGE_MESSAGE = '日時が扱える範囲 (0001-01-01T00:00:00Z から 275760-09-13T00:00:00Z まで) を超える'
