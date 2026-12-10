// TimeformError、案内文の差し替え (setErrorExplainer)、Result と safe

// 仕様「エラー分類」の分類
export type ErrorKind =
  | 'syntax'
  | 'invalid_datetime'
  | 'out_of_range'
  | 'missing_sign'
  | 'range_without_anchor'
  | 'clock_mismatch'
  | 'invalid_context'

// kind を細分化した理由コード。案内文 (explainError) はこれと input・index から組み立てる。
// コンテキストの式の誤りは kind が invalid_context になり、reason は式そのものの理由コードを保つ
export type ErrorReason =
  // ----- syntax: 字句 -----
  | 'too_long' // 256 code points を超える
  | 'unexpected_end' // 式が途中で終わる
  | 'unexpected_space' // 日付と時刻の間以外の空白
  | 'unexpected_char' // 解釈できない文字
  | 'extra_range_separator' // 区間の .. が 2 つ以上
  | 'range_separator_outside_range' // 区間でない入力の ..
  | 'unknown_word' // 解釈できない英字の並び
  | 'uppercase_now' // NOW、Now など
  | 'relative_day_word' // today、yesterday、tomorrow
  | 'lowercase_time_op' // 時刻の設定の t
  // ----- syntax: 日時の式 -----
  | 'empty_timestamp' // 空文字列を日時として解釈しようとした
  | 'duration_as_timestamp' // 符号なしの期間を日時として解釈しようとした
  | 'bare_number' // 8・10・12・14 桁以外の単位のない数字の並び
  | 'space_without_time' // 日付の後ろの空白に時刻が続かない
  | 'missing_minute' // 時刻の : の後ろに分がない
  | 'missing_second' // 時刻の 2 つ目の : の後ろに秒がない
  | 'clock_digits' // コロンのない時刻が 1・2・4・6 桁でない
  | 'unclosed_annotation' // 角括弧の注記が閉じていない
  | 'bracket_in_annotation' // 注記の中の [
  | 'comma_in_annotation' // 注記の中の ,
  | 'empty_annotation' // 中身が空の []
  | 'offset_after_now' // now の直後のオフセット
  | 'offset_after_epoch' // @ の日時の直後のオフセット
  | 'offset_after_elapsed' // 暦の単位を含まない加減算の直後のオフセット
  | 'offset_after_second_truncation' // /s の直後のオフセット
  | 'misplaced_offset' // オフセットを書けない位置のオフセット
  | 'missing_term' // 符号の後ろに数と単位がない
  | 'missing_unit' // 数の後ろに単位がない
  | 'misspelled_unit' // msec、mins、day など案内のために認識する綴り
  | 'fractional_calendar' // 暦の単位の数に小数
  | 'mixed_term' // 1 つの項に暦の単位と期間の単位
  | 'calendar_in_epoch' // @ の項に暦の単位
  | 'epoch_missing_unit' // @ の数に単位がない
  | 'negative_epoch' // @-
  | 'signed_epoch' // @+
  | 'missing_epoch_term' // @ の後ろに数がない
  | 'week_truncation' // /W、/w
  | 'lowercase_day_truncation' // /d
  | 'lowercase_year_truncation' // /y
  | 'unknown_truncation' // / の後ろが切り捨ての単位でない
  | 'missing_time' // T の後ろに時刻がない
  | 'apply_requires_operation' // apply の式が演算で始まらない
  // ----- syntax: 期間の式 -----
  | 'empty_duration' // 空文字列を期間として解釈しようとした
  | 'signed_duration' // 符号で始まる期間
  | 'now_as_duration' // now を期間として解釈しようとした
  | 'datetime_as_duration' // 日時の表記を期間として解釈しようとした
  | 'calendar_in_duration' // 期間の式に暦の単位・切り捨て・T
  | 'invalid_duration' // その他の期間でない入力
  // ----- syntax: 区間 -----
  | 'missing_range_separator' // 区間に .. がない
  | 'empty_endpoint' // 別々に渡した端点が空文字列
  // ----- invalid_datetime -----
  | 'invalid_month' // 月が 1–12 でない
  | 'invalid_day' // 日が 0
  | 'invalid_offset' // オフセットの時・分・秒が範囲外
  // ----- out_of_range -----
  | 'timestamp_out_of_range'
  | 'duration_out_of_range'
  // ----- 区間の端点の解決 -----
  | 'missing_sign'
  | 'range_without_anchor'
  | 'clock_mismatch'
  // ----- invalid_context -----
  | 'invalid_context_offset' // コンテキストのオフセットの形が違う
  | 'invalid_context_value' // コンテキストに渡した number・Date が NaN・Infinity・範囲外・不正
  | 'invalid_context_tz' // コンテキストの tz が空文字列 (既定の時計は null、省略は undefined)
  | 'context_tz_mismatch' // コンテキストの tz が固定のオフセットで、offset と違う
  | 'context_tz_name_mismatch' // コンテキストの tz がタイムゾーン名で、確定した now の時点のその名前のオフセットが offset と違う
  | 'context_local_offset_mismatch' // コンテキストの tz が null で、確定した now の時点の実行環境のオフセットが offset と違う
  | 'context_tz_without_offset' // コンテキストの tz がタイムゾーン名で名前のオフセットを調べられず、offset も無い

// 既定の message に入れる input。先頭 40 文字 (code point) までで、それより長ければ … を付けて切る
// (入力の長さの上限を超えたエラーで message が際限なく長くならないようにするため。e.input は切らない)
function head(input: string): string {
  let out = ''
  let n = 0
  for (const ch of input) {
    if (n++ === 40) return `${out}…`
    out += ch
  }
  return out
}

// モジュール内に 1 つだけ持つ可変状態 (setErrorExplainer)
let explainer: ((e: TimeformError) => string) | undefined

export class TimeformError extends Error {
  readonly kind: ErrorKind
  readonly reason: ErrorReason
  readonly input: string // 失敗した入力文字列
  readonly index: number // input 内の位置 (UTF-16 code unit、0 始まり)

  constructor(kind: ErrorKind, reason: ErrorReason, input: string, index: number) {
    super(`${kind} error at ${index}: ${head(input)}`)
    this.name = 'TimeformError'
    this.kind = kind
    this.reason = reason
    this.input = input
    this.index = index
    if (explainer !== undefined) this.message = explainer(this)
  }
}

// 以降に生成される TimeformError の message を explain(e) にする。undefined で既定 (kind と位置だけの短い英語) に戻す。
// 同一バンドル内の全呼び出しに効くので、ライブラリからは呼ばない (個別に explainError(e) を使う)
export function setErrorExplainer(explain: ((e: TimeformError) => string) | undefined): void {
  explainer = explain
}

export type Result<T> =
  | { ok: true; value: T; error: undefined }
  | { ok: false; value: undefined; error: TimeformError }

// fn が TimeformError を throw した場合に失敗の Result を返す関数を作る。TimeformError 以外の例外はそのまま throw する
export function safe<A extends readonly unknown[], R>(fn: (...args: A) => R): (...args: A) => Result<R> {
  return (...args) => {
    try {
      return { ok: true, value: fn(...args), error: undefined }
    } catch (e) {
      if (e instanceof TimeformError) return { ok: false, value: undefined, error: e }
      throw e
    }
  }
}

// コンテキストの値や式の誤りを invalid_context にする (input・index・reason は保つ。仕様「エラー分類」)
export function asContextError<T>(f: () => T): T {
  try {
    return f()
  } catch (e) {
    if (e instanceof TimeformError && e.kind !== 'invalid_context') throw new TimeformError('invalid_context', e.reason, e.input, e.index)
    throw e
  }
}
