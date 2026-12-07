// TimeformError と Result (版をまたいで共有する)

export type TimeformErrorKind =
  | 'syntax'
  | 'invalid_datetime'
  | 'out_of_range'
  | 'missing_sign'
  | 'range_without_anchor'
  | 'clock_mismatch'
  | 'invalid_context'
  | 'invalid_number'

export class TimeformError extends Error {
  readonly kind: TimeformErrorKind
  readonly input: string | number
  readonly index: number

  constructor(kind: TimeformErrorKind, input: string | number, index: number, message: string) {
    super(message)
    this.name = 'TimeformError'
    this.kind = kind
    this.input = input
    this.index = index
  }
}

export type Result<T> =
  | { ok: true; value: T; error: undefined }
  | { ok: false; value: undefined; error: TimeformError }

export function ok<T>(value: T): Result<T> {
  return { ok: true, value, error: undefined }
}

export function err<T>(error: TimeformError): Result<T> {
  return { ok: false, value: undefined, error }
}

// TimeformError だけを Result の失敗にする (それ以外の例外は呼び出し側の誤りなので投げ直す)
export function safely<T>(f: () => T): Result<T> {
  try {
    return ok(f())
  } catch (e) {
    if (e instanceof TimeformError) return err(e)
    throw e
  }
}

// 式のどこで失敗したかを表す。input は TimeformError に入れる文字列、base は input の中での式の開始位置。
// asContext が true なら、どの分類の失敗も invalid_context にする (仕様「エラー分類」。コンテキストの式の誤り)
export type Source = {
  readonly input: string
  readonly base: number
  readonly asContext: boolean
  readonly label?: string
}

export function sourceOf(input: string): Source {
  return { input, base: 0, asContext: false }
}

export function fail(src: Source, kind: TimeformErrorKind, index: number, message: string): never {
  if (src.asContext) {
    const label = src.label === undefined ? 'コンテキスト' : `コンテキストの ${src.label}`
    throw new TimeformError('invalid_context', src.input, src.base + index, `${label} の誤り (${kind}): ${message}`)
  }
  throw new TimeformError(kind, src.input, src.base + index, message)
}
