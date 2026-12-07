// 公開 API の組み立て (API 1.1–1.3)。版をまたいで共有する。
// 版ごとの違い (日時の型 TS、期間の型 DUR、評価器の内部の値 R、引数の検査と変換) は Variant で与え、
// コンテキストの作り方、コンテキストの文字列、出力と正規化の規則はここだけに書く。

import type { Endpoint } from './ast.ts'
import { type ContextEntry, spaceToT, splitContextString } from './context-string.ts'
import type { Dec } from './decimal.ts'
import { type Result, safely, type Source, sourceOf, TimeformError } from './error.ts'
import type { Ctx, Evaluator, RangeSites, ResolvedRange } from './eval.ts'
import { type FormatDurationOptions, formatDurationDec, formatTimestampDec, normalizeDurationDec } from './format.ts'
import { localOffsetSecondsAt } from './local.ts'
import { formatOffsetSeconds, parseAmountAst, parseEndpointAst, parseOffsetText, parseRangeAst, parseTimestampAst } from './parser.ts'

// 版ごとの値の型と、公開 API の境界での変換
export type Variant<TS, DUR, R> = {
  readonly ev: Evaluator<R>
  // 実際の現在時刻
  currentNow(): R
  // 実行環境のタイムゾーン名 (初めて必要になったときに 1 回だけ読む)
  timeZoneName(): string | undefined
  // 引数の now (ParserContextInit.now、withNow の now)。値の誤りは TimeformError を throw する
  nowArg(now: TS): R
  // format 系の関数に渡す値。値の誤りは RangeError を throw する (API 1.2)
  timestampArg(ts: TS): R
  durationArg(d: DUR): R
  // 検査せずに内部の値にする (コンテキストが持つ now の書き出しに使う)
  rawTimestamp(ts: TS): R
  timestamp(v: R): TS
  duration(v: R): DUR
  // 出力 (仕様「出力と正規化」) に渡す ms 単位の 10 進の値
  toDecMs(v: R): Dec
}

export type InitOf<TS> = {
  now?: TS | undefined
  offset?: string | undefined
  tz?: string | undefined
  tzEnabled?: boolean | undefined
  min?: string | undefined
  max?: string | undefined
}

export type TimeRangeOf<TS> = { since: TS | null; until: TS | null }

export interface ParserContextOf<TS, DUR> {
  readonly now: TS
  readonly offset: string
  readonly tz: string | undefined
  readonly domain: TimeRangeOf<TS>
  readonly min: string | undefined
  readonly max: string | undefined
  withNow(now?: TS): ParserContextOf<TS, DUR>
  withNowSafe(now?: TS): Result<ParserContextOf<TS, DUR>>
  parseTimestamp(s: string): TS
  parseTimestampSafe(s: string): Result<TS>
  parseDuration(s: string): DUR
  parseDurationSafe(s: string): Result<DUR>
  parseTimeRange(s: string): TimeRangeOf<TS>
  parseTimeRangeSafe(s: string): Result<TimeRangeOf<TS>>
  parseTimeRangeFromEnds(since?: string, until?: string): TimeRangeOf<TS>
  parseTimeRangeFromEndsSafe(since?: string, until?: string): Result<TimeRangeOf<TS>>
}

// ---------- 内部 ----------

function nonEmpty(s: string | undefined): string | undefined {
  return s === undefined || s === '' ? undefined : s
}

const OFFSET_FORM_MESSAGE = 'オフセットは Z、±HH:MM、±HHMM、±HH:MM:SS、±HHMMSS のどれかで書く (時は 00–23、分と秒は 00–59)'

function parseInitOffset(offset: string, input: string, index: number): number {
  const off = parseOffsetText(offset)
  if (off === undefined) throw new TimeformError('invalid_context', input, index, `コンテキストの offset の誤り: ${OFFSET_FORM_MESSAGE}`)
  return off
}

function contextSource(input: string, base: number, label: string): Source {
  return { input, base, asContext: true, label }
}

function endpointSites(left: Source, right: Source): RangeSites {
  return { left, right, sep: [right, 0], leftStart: [left, 0], rightStart: [right, 0] }
}

// 定義域 (仕様「定義域」) を解決する。誤りはすべて invalid_context
function resolveDomain<R>(
  ev: Evaluator<R>,
  min: string | undefined,
  max: string | undefined,
  ctx: Ctx<R>,
  minSrc?: Source,
  maxSrc?: Source,
): ResolvedRange<R> {
  if (min === undefined && max === undefined) return { since: null, until: null }
  const ls = minSrc ?? contextSource(min ?? '', 0, 'min')
  const rs = maxSrc ?? contextSource(max ?? '', 0, 'max')
  const left = min === undefined ? undefined : parseEndpointAst(min, ls)
  const right = max === undefined ? undefined : parseEndpointAst(max, rs)
  return ev.resolveRange(left, right, ctx, endpointSites(ls, rs))
}

// コンテキストの中身 (評価器の値のまま持つ)
type State<R> = {
  readonly now: R
  readonly off: number
  readonly tz: string | undefined
  readonly min: string | undefined
  readonly max: string | undefined
  readonly domain: ResolvedRange<R>
}

function makeState<TS, DUR, R>(v: Variant<TS, DUR, R>, init: InitOf<TS>): State<R> {
  const now = init.now === undefined ? v.currentNow() : v.nowArg(init.now)
  const offsetText = nonEmpty(init.offset)
  const omitted = offsetText === undefined
  // オフセットを省略した場合は、コンテキストを作る時点 (実際の現在時刻) のローカルのオフセット (仕様「オフセットの扱い」、API 1)
  const off = offsetText === undefined ? localOffsetSecondsAt(Date.now()) : parseInitOffset(offsetText, offsetText, 0)
  // 受け取った tz は持たない (基本版は解釈にも書き出しにも使わない。仕様「読み込み」)。
  // p.tz と書き出す tz は、オフセットを省略して実行環境のローカルのオフセットを使う場合の、実行環境のタイムゾーン名だけ
  const tz = omitted ? v.timeZoneName() : undefined
  const min = nonEmpty(init.min)
  const max = nonEmpty(init.max)
  const domain = resolveDomain(v.ev, min, max, { now, off })
  return { now, off, tz, min, max, domain }
}

function parseTimestampRaw<R>(ev: Evaluator<R>, st: State<R>, s: string): R {
  const src = sourceOf(s)
  return ev.evalPoint(parseTimestampAst(s, src), st, src)
}

function parseDurationRaw<R>(ev: Evaluator<R>, s: string): R {
  const src = sourceOf(s)
  return ev.toDuration(parseAmountAst(s, src), src, 0)
}

function parseTimeRangeRaw<R>(ev: Evaluator<R>, st: State<R>, s: string): ResolvedRange<R> {
  const src = sourceOf(s)
  const ast = parseRangeAst(s, src)
  const sites: RangeSites = {
    left: src,
    right: src,
    sep: [src, ast.sep],
    leftStart: [src, ast.left?.start ?? 0],
    rightStart: [src, ast.right?.start ?? 0],
  }
  return ev.intersect(ev.resolveRange(ast.left, ast.right, st, sites), st.domain)
}

function parseTimeRangeFromEndsRaw<R>(ev: Evaluator<R>, st: State<R>, since: string | undefined, until: string | undefined): ResolvedRange<R> {
  const ls = sourceOf(since ?? '')
  const rs = sourceOf(until ?? '')
  const parse = (s: string | undefined, src: Source): Endpoint | undefined => {
    if (s === undefined) return undefined
    if (s === '') {
      throw new TimeformError('syntax', s, 0, '端点が空文字列。端点を省略する場合は undefined を渡す (変数が空に展開されていないか確かめる)')
    }
    return parseEndpointAst(s, src)
  }
  const left = parse(since, ls)
  const right = parse(until, rs)
  return ev.intersect(ev.resolveRange(left, right, st, endpointSites(ls, rs)), st.domain)
}

function rangeOut<TS, DUR, R>(v: Variant<TS, DUR, R>, r: ResolvedRange<R>): TimeRangeOf<TS> {
  return { since: r.since === null ? null : v.timestamp(r.since), until: r.until === null ? null : v.timestamp(r.until) }
}

class Context<TS, DUR, R> implements ParserContextOf<TS, DUR> {
  readonly now: TS
  readonly offset: string
  readonly tz: string | undefined
  readonly min: string | undefined
  readonly max: string | undefined
  readonly domain: TimeRangeOf<TS>
  readonly #v: Variant<TS, DUR, R>
  readonly #st: State<R>

  constructor(v: Variant<TS, DUR, R>, st: State<R>) {
    this.#v = v
    this.#st = st
    this.now = v.timestamp(st.now)
    this.offset = formatOffsetSeconds(st.off)
    this.tz = st.tz
    this.min = st.min
    this.max = st.max
    this.domain = rangeOut(v, st.domain)
  }

  withNow(now?: TS): ParserContextOf<TS, DUR> {
    const v = this.#v
    const st = this.#st
    const n = now === undefined ? v.currentNow() : v.nowArg(now)
    const domain = resolveDomain(v.ev, st.min, st.max, { now: n, off: st.off })
    return new Context(v, { ...st, now: n, domain })
  }

  withNowSafe(now?: TS): Result<ParserContextOf<TS, DUR>> {
    return safely(() => this.withNow(now))
  }

  parseTimestamp(s: string): TS {
    return this.#v.timestamp(parseTimestampRaw(this.#v.ev, this.#st, s))
  }

  parseTimestampSafe(s: string): Result<TS> {
    return safely(() => this.parseTimestamp(s))
  }

  parseDuration(s: string): DUR {
    return this.#v.duration(parseDurationRaw(this.#v.ev, s))
  }

  parseDurationSafe(s: string): Result<DUR> {
    return safely(() => this.parseDuration(s))
  }

  parseTimeRange(s: string): TimeRangeOf<TS> {
    return rangeOut(this.#v, parseTimeRangeRaw(this.#v.ev, this.#st, s))
  }

  parseTimeRangeSafe(s: string): Result<TimeRangeOf<TS>> {
    return safely(() => this.parseTimeRange(s))
  }

  parseTimeRangeFromEnds(since?: string, until?: string): TimeRangeOf<TS> {
    return rangeOut(this.#v, parseTimeRangeFromEndsRaw(this.#v.ev, this.#st, since, until))
  }

  parseTimeRangeFromEndsSafe(since?: string, until?: string): Result<TimeRangeOf<TS>> {
    return safely(() => this.parseTimeRangeFromEnds(since, until))
  }
}

function outputOffset(offset: string | undefined): number {
  if (offset === undefined) return localOffsetSecondsAt(Date.now())
  const off = parseOffsetText(offset)
  if (off === undefined) throw new RangeError(`${OFFSET_FORM_MESSAGE} (${offset})`)
  return off
}

// 実行環境の process.env (ブラウザなど process がない環境では undefined)
function processEnv(): Record<string, string | undefined> | undefined {
  const proc: unknown = Reflect.get(globalThis, 'process')
  if (typeof proc !== 'object' || proc === null) return undefined
  const env: unknown = Reflect.get(proc, 'env')
  if (typeof env !== 'object' || env === null) return undefined
  const value: unknown = Reflect.get(env, 'TIMEFORM_CONTEXT')
  return { TIMEFORM_CONTEXT: typeof value === 'string' ? value : undefined }
}

// ---------- 公開 API ----------

export type Api<TS, DUR> = {
  newParserContext(init?: InitOf<TS>): ParserContextOf<TS, DUR>
  newParserContextSafe(init?: InitOf<TS>): Result<ParserContextOf<TS, DUR>>
  parseTimestamp(s: string, init?: InitOf<TS>): TS
  parseTimestampSafe(s: string, init?: InitOf<TS>): Result<TS>
  parseDuration(s: string): DUR
  parseDurationSafe(s: string): Result<DUR>
  parseTimeRange(s: string, init?: InitOf<TS>): TimeRangeOf<TS>
  parseTimeRangeSafe(s: string, init?: InitOf<TS>): Result<TimeRangeOf<TS>>
  parseTimeRangeFromEnds(since?: string, until?: string, init?: InitOf<TS>): TimeRangeOf<TS>
  parseTimeRangeFromEndsSafe(since?: string, until?: string, init?: InitOf<TS>): Result<TimeRangeOf<TS>>
  formatTimestamp(ts: TS, offset?: string): string
  formatDuration(d: DUR, opts?: FormatDurationOptions): string
  formatTimeRange(r: TimeRangeOf<TS>, offset?: string): string
  normalizeTimestamp(s: string, init?: InitOf<TS>): string
  normalizeTimestampSafe(s: string, init?: InitOf<TS>): Result<string>
  normalizeDuration(s: string): string
  normalizeDurationSafe(s: string): Result<string>
  normalizeTimeRange(s: string, init?: InitOf<TS>): string
  normalizeTimeRangeSafe(s: string, init?: InitOf<TS>): Result<string>
  parseContextString(s: string, base?: InitOf<TS>): InitOf<TS>
  parseContextStringSafe(s: string, base?: InitOf<TS>): Result<InitOf<TS>>
  formatContextString(p: ParserContextOf<TS, DUR>): string
  readContextEnv(base?: InitOf<TS>, env?: Record<string, string | undefined>): InitOf<TS>
  readContextEnvSafe(base?: InitOf<TS>, env?: Record<string, string | undefined>): Result<InitOf<TS>>
}

export function defineApi<TS, DUR, R>(v: Variant<TS, DUR, R>): Api<TS, DUR> {
  const ev = v.ev
  const newContext = (init: InitOf<TS> | undefined) => new Context(v, makeState(v, init ?? {}))

  const parseDuration = (s: string): DUR => v.duration(parseDurationRaw(ev, s))

  const formatRangeWith = (r: ResolvedRange<R>, off: number): string => {
    const since = r.since === null ? '' : formatTimestampDec(v.toDecMs(r.since), off)
    const until = r.until === null ? '' : formatTimestampDec(v.toDecMs(r.until), off)
    return `${since}..${until}`
  }

  const parseContextString = (s: string, base?: InitOf<TS>): InitOf<TS> => {
    const out: InitOf<TS> = { ...base }
    if (s === '') return out
    const entries = splitContextString(s)
    const offsetEntry = entries.get('offset')
    const tzEntry = entries.get('tz')
    const tzEnabledEntry = entries.get('tz_enabled')

    // tz_enabled は true・false・空のどれか。基本版は値によらず false として解釈する (仕様「読み込み」。ParserContextInit の tzEnabled も同じ)
    if (tzEnabledEntry !== undefined && !['', 'true', 'false'].includes(tzEnabledEntry.value)) {
      throw new TimeformError(
        'invalid_context',
        s,
        tzEnabledEntry.valuePos,
        `コンテキストの tz_enabled の誤り: true か false で書く (${tzEnabledEntry.value})`,
      )
    }

    // 1. offset を確定する (offset・tz・tz_enabled は一体の設定として上書きする。書いていないものは空として扱う)
    let offsetFromString: ContextEntry | undefined
    if (offsetEntry !== undefined || tzEntry !== undefined || tzEnabledEntry !== undefined) {
      out.offset = nonEmpty(offsetEntry?.value)
      // 読んだ tz と tz_enabled は検査せずに (tz_enabled は値の形だけ検査して) 返す。基本版は解釈に使わないが、
      // 同じ init をタイムゾーンあり版に渡した時に運べるようにする (空なら undefined)
      out.tz = nonEmpty(tzEntry?.value)
      out.tzEnabled = tzEnabledEntry?.value === 'true' ? true : tzEnabledEntry?.value === 'false' ? false : undefined
      offsetFromString = offsetEntry
    }
    const offsetText = nonEmpty(out.offset)
    const off =
      offsetText === undefined
        ? localOffsetSecondsAt(Date.now())
        : offsetFromString !== undefined
          ? parseInitOffset(offsetText, s, offsetFromString.valuePos)
          : parseInitOffset(offsetText, offsetText, 0)

    // 2. now を確定する
    let nowRaw: R | undefined
    const nowEntry = entries.get('now')
    if (nowEntry !== undefined) {
      if (nowEntry.value === '') {
        out.now = undefined
      } else {
        const src = contextSource(s, nowEntry.valuePos, 'now')
        nowRaw = ev.evalPoint(parseTimestampAst(nowEntry.value, src), { now: v.currentNow(), off }, src)
        out.now = v.timestamp(nowRaw)
      }
    }

    // 3. 定義域を確定した now とオフセットで解決し、誤りがないか調べる
    const minEntry = entries.get('min')
    const maxEntry = entries.get('max')
    if (minEntry !== undefined) out.min = nonEmpty(minEntry.value)
    if (maxEntry !== undefined) out.max = nonEmpty(maxEntry.value)
    const now = nowRaw ?? (out.now === undefined ? v.currentNow() : v.nowArg(out.now))
    resolveDomain(
      ev,
      nonEmpty(out.min),
      nonEmpty(out.max),
      { now, off },
      minEntry === undefined ? undefined : contextSource(s, minEntry.valuePos, 'min'),
      maxEntry === undefined ? undefined : contextSource(s, maxEntry.valuePos, 'max'),
    )
    return out
  }

  const readContextEnv = (base?: InitOf<TS>, env?: Record<string, string | undefined>): InitOf<TS> => {
    const value = (env ?? processEnv())?.['TIMEFORM_CONTEXT']
    if (value === undefined) return { ...base }
    return parseContextString(value, base)
  }

  const api: Api<TS, DUR> = {
    // ---------- 6.1 パース ----------
    newParserContext: (init) => newContext(init),
    newParserContextSafe: (init) => safely(() => newContext(init)),
    parseTimestamp: (s, init) => newContext(init).parseTimestamp(s),
    parseTimestampSafe: (s, init) => safely(() => newContext(init).parseTimestamp(s)),
    parseDuration,
    parseDurationSafe: (s) => safely(() => parseDuration(s)),
    parseTimeRange: (s, init) => newContext(init).parseTimeRange(s),
    parseTimeRangeSafe: (s, init) => safely(() => newContext(init).parseTimeRange(s)),
    parseTimeRangeFromEnds: (since, until, init) => newContext(init).parseTimeRangeFromEnds(since, until),
    parseTimeRangeFromEndsSafe: (since, until, init) => safely(() => newContext(init).parseTimeRangeFromEnds(since, until)),

    // ---------- 6.2 出力と正規化 ----------
    formatTimestamp: (ts, offset) => {
      const raw = v.timestampArg(ts)
      return formatTimestampDec(v.toDecMs(raw), outputOffset(offset))
    },
    formatDuration: (d, opts) => formatDurationDec(v.toDecMs(v.durationArg(d)), opts ?? {}),
    formatTimeRange: (r, offset) => {
      const raw: ResolvedRange<R> = {
        since: r.since === null ? null : v.timestampArg(r.since),
        until: r.until === null ? null : v.timestampArg(r.until),
      }
      return formatRangeWith(raw, outputOffset(offset))
    },
    normalizeTimestamp: (s, init) => {
      const st = makeState(v, init ?? {})
      return formatTimestampDec(v.toDecMs(parseTimestampRaw(ev, st, s)), st.off)
    },
    normalizeTimestampSafe: (s, init) => safely(() => api.normalizeTimestamp(s, init)),
    normalizeDuration: (s) => normalizeDurationDec(v.toDecMs(parseDurationRaw(ev, s))),
    normalizeDurationSafe: (s) => safely(() => api.normalizeDuration(s)),
    normalizeTimeRange: (s, init) => {
      const st = makeState(v, init ?? {})
      return formatRangeWith(parseTimeRangeRaw(ev, st, s), st.off)
    },
    normalizeTimeRangeSafe: (s, init) => safely(() => api.normalizeTimeRange(s, init)),

    // ---------- 6.3 コンテキストの文字列 ----------
    parseContextString,
    parseContextStringSafe: (s, base) => safely(() => parseContextString(s, base)),
    formatContextString: (p) => {
      const off = parseOffsetText(p.offset) ?? 0
      const min = p.min === undefined ? '' : spaceToT(p.min)
      const max = p.max === undefined ? '' : spaceToT(p.max)
      return `now=${formatTimestampDec(v.toDecMs(v.rawTimestamp(p.now)), off)},offset=${p.offset},tz=${p.tz ?? ''},tz_enabled=false,min=${min},max=${max}`
    },
    readContextEnv,
    readContextEnvSafe: (base, env) => safely(() => readContextEnv(base, env)),
  }
  return api
}
