# timeform

> English | [日本語](./README-ja.md)

A TypeScript / JavaScript library that turns short strings such as `--since 2h` on a CLI or `-1D/D..` in an input field into datetime, duration and range values. It implements the language-independent specification [timeform](https://github.com/kawaz/timeform).

```ts
import { formatDuration, formatTimestamp, parseDuration, parseTimeRange, parseTimestamp } from 'timeform'

// Duration (ms)
parseDuration('1h30m') // => 5400000
parseDuration('500ms') // => 500

// Datetime (epoch ms) — when the current time is 2026-11-30T15:20:45+09:00 and the local offset is +09:00
parseTimestamp('-2h') // => 1796012445000 (2 hours ago: 2026-11-30T13:20:45+09:00)
formatTimestamp(parseTimestamp('-1D/D')) // => '2026-11-29T00:00:00+09:00' (yesterday at 00:00)

// Range ({ since, until }). null means that side is unbounded
parseTimeRange('/D..') // => { since: 1795964400000, until: null } (from today at 00:00: 2026-11-30T00:00:00+09:00)

// Format a duration for display (by default, the top 2 units, truncated)
formatDuration(5400000) // => '1h30m'
formatDuration(parseDuration('1d2h30m')) // => '1d2h'

// The reference time and the offset can also be fixed
parseTimestamp('-2h', { now: '2026-11-30T15:20:45+09:00', offset: '+09:00' }) // => 1796012445000 (2026-11-30T13:20:45+09:00)
```

By default, input is read relative to the current time and the local offset. To fix them, for example in tests or when reading a set of CLI arguments together, you can pass a [context](#context).

- **Plain values only**: Return values are only `number`s and plain objects, and they work directly with `Date.now()` and `new Date(ms)`.
- **Tree-shakable**: The package consists only of named function exports, and only the functions you use end up in your bundle.
- **Zero runtime dependencies**: No dependencies on external packages.

## Installation

```sh
npm install timeform
# or
bun add timeform
pnpm add timeform
```

An ESM-only package. It runs on Node.js 22 or later, Bun and browsers.

## Value types

| Concept | Type | Content |
|---|---|---|
| Datetime | `number` | ms since the epoch (`1970-01-01T00:00:00Z`) (less than 1 ms is a fraction) |
| Duration | `number` | Signed ms (less than 1 ms is a fraction) |
| Range | `{ since: number \| null; until: number \| null }` | The half-open interval `[since, until)`. `null` means that side is unbounded |

A datetime converts to a `Date` directly with `new Date(ms)`. `isWithinTimeRange` tells whether a datetime is in a range.

```ts
import { isWithinTimeRange, parseTimeRange, parseTimestamp } from 'timeform'

new Date(parseTimestamp('2026-01-01T10:00+09:00')).toISOString() // => '2026-01-01T01:00:00.000Z'

// When the current time is 2026-11-30T15:20:45+09:00 and the local offset is +09:00
const range = parseTimeRange('1h..') // => { since: 1796016045000, until: null } (from 1 hour ago: 2026-11-30T14:20:45+09:00)
isWithinTimeRange(parseTimestamp('15:00'), range) // => true
```

When `since >= until`, the result is not an error but an empty range.

## Writing expressions

A cheat sheet of common forms. See the [timeform specification](https://github.com/kawaz/timeform/blob/main/docs/SPEC.md) for the full grammar.

### Durations (`parseDuration`)

The units are `w`, `d`, `h`, `m`, `s`, `ms`, `us` (`µs` and `μs` also work) and `ns`.

| Expression | Value (ms) | Meaning |
|---|---|---|
| `1h30m` | `5400000` | 1 hour 30 minutes |
| `90m` | `5400000` | 90 minutes |
| `1.5h` | `5400000` | Decimal notation |
| `500ms` | `500` | 500 milliseconds |
| `0.5ms` | `0.5` | 0.5 milliseconds |
| `1d` | `86400000` | 24 hours |
| `2w` | `1209600000` | 14 days |
| `1h-15m` | `2700000` | Adding and subtracting terms |

A duration expression cannot start with a sign. An expression that starts with a sign, such as `-1h`, is read as a datetime.

### Datetimes (`parseTimestamp`)

Examples with `now = 2026-11-30T15:20:45+09:00` (a Monday) and offset `+09:00`. The returned epoch ms are shown in `+09:00`.

| Expression | Result | Meaning |
|---|---|---|
| `now` | `2026-11-30T15:20:45+09:00` | The current time |
| `-2h` | `2026-11-30T13:20:45+09:00` | 2 hours ago |
| `+30m` | `2026-11-30T15:50:45+09:00` | 30 minutes later |
| `/D` | `2026-11-30T00:00:00+09:00` | Today at 00:00 |
| `-1D/D` | `2026-11-29T00:00:00+09:00` | Yesterday at 00:00 |
| `/M` | `2026-11-01T00:00:00+09:00` | The 1st of this month |
| `/M+1M-1D` | `2026-11-30T00:00:00+09:00` | The last day of this month |
| `+1M` | `2026-12-30T15:20:45+09:00` | 1 month later |
| `-1w/mon` | `2026-11-23T00:00:00+09:00` | Monday of last week |
| `T09:00` | `2026-11-30T09:00:00+09:00` | Today at 09:00 |
| `-1DT13:00` | `2026-11-29T13:00:00+09:00` | Yesterday at 13:00 |
| `13:00` | `2026-11-30T13:00:00+09:00` | A time of day only |
| `26:00` | `2026-12-01T02:00:00+09:00` | 24 o'clock and later roll over to the next day |
| `12/3` | `2026-12-03T00:00:00+09:00` | Month and day without the year |
| `2026-01-01` | `2026-01-01T00:00:00+09:00` | A date only |
| `2026-01-01 10:00` | `2026-01-01T10:00:00+09:00` | A datetime separated by a space |
| `2026-01-01T10:00Z` | `2026-01-01T19:00:00+09:00` | RFC 3339 with an offset |
| `20260101` | `2026-01-01T00:00:00+09:00` | A date without separators |
| `@1700000000s` | `2023-11-15T07:13:20+09:00` | Epoch seconds |

The uppercase `Y`, `M` and `D` are for calendar arithmetic and truncation; the lowercase `w`, `d`, `h` and so on are for adding fixed lengths. Truncation is `/s`, `/m`, `/h`, `/D`, `/M`, `/Y` and `/mon` to `/sun`; to overwrite the time of day, write it like `T09:00`.

### Ranges (`parseTimeRange` / `parseTimeRangeFromEnds`)

A range is the half-open interval `[since, until)` written as `since..until`. Leaving out one side makes that side `null`.

The reference point of an endpoint depends on whether it has a sign.

- **With a sign**: Always computed from `now` (e.g. `-2h`, `+1M/M`).
- **Unsigned duration**: Computed as a length from the other endpoint. If the other side is left out, computed from `now` (e.g. `1h`, `10d`).

Examples with the same `now` and offset as the datetime table.

| Expression | Result | Meaning |
|---|---|---|
| `1h..` | `2026-11-30T14:20:45+09:00..` | From 1 hour ago |
| `24h..now` | `2026-11-29T15:20:45+09:00..2026-11-30T15:20:45+09:00` | The last 24 hours |
| `-2h..-1h` | `2026-11-30T13:20:45+09:00..2026-11-30T14:20:45+09:00` | From 2 hours ago to 1 hour ago |
| `/D..` | `2026-11-30T00:00:00+09:00..` | From today at 00:00 |
| `-1D/D../D` | `2026-11-29T00:00:00+09:00..2026-11-30T00:00:00+09:00` | All of yesterday |
| `/M..+1M/M` | `2026-11-01T00:00:00+09:00..2026-12-01T00:00:00+09:00` | This month |
| `/M..10d` | `2026-11-01T00:00:00+09:00..2026-11-11T00:00:00+09:00` | 10 days from the 1st of this month |
| `2026-01-01..1d` | `2026-01-01T00:00:00+09:00..2026-01-02T00:00:00+09:00` | 1 day from 2026-01-01 |
| `09:00..17:00` | `2026-11-30T09:00:00+09:00..2026-11-30T17:00:00+09:00` | Today from 09:00 to 17:00 |
| `2026-01-01T23:30..27:00` | `2026-01-01T23:30:00+09:00..2026-01-02T03:00:00+09:00` | Until 27 o'clock of the same night |
| `..2026-01-01` | `..2026-01-01T00:00:00+09:00` | Before 2026-01-01 |
| `..` | `..` | Everything |

#### Taking CLI `--since` / `--until`

When the endpoints come in separate arguments, use `parseTimeRangeFromEnds`. Pass `undefined` for an endpoint that was not given.

```ts
import { parseTimeRangeFromEnds } from 'timeform'

// When the current time is 2026-11-30T15:20:45+09:00 and the local offset is +09:00
parseTimeRangeFromEnds('2h', undefined)
// => { since: 1796012445000, until: null } (from 2 hours ago: 2026-11-30T13:20:45+09:00)

parseTimeRangeFromEnds('/D', '1h')
// => { since: 1795964400000, until: 1795968000000 } (today from 00:00 to 01:00)
```

The result is the same as joining the two endpoints with `..` and passing them to `parseTimeRange`. An empty string does not count as left out; it is an error.

## Context

You can pass a `Context`, which bundles the reference time `now`, the offset `offset` and the allowed range `min` / `max`, as the last argument of the functions that parse datetimes and ranges.

```ts
type Context = {
  now?: string | number | Date // Reference time. string is a datetime expression ('-1d', ...), number is epoch ms. Defaults to the current time
  offset?: string              // Fixed offset ('Z', '+09:00', '+0900', '-05:30:00', ...). If omitted, decided by tz, or the local offset without tz
  tz?: string | null           // The clock. A fixed offset or a time zone name ('Europe/Berlin'). null is the runtime's clock
  min?: string | number | Date // Lower end of the domain. string is an endpoint expression ('30d', 'now/D')
  max?: string | number | Date // Upper end of the domain
}
```

Passing `undefined` for a property is the same as leaving it out, and an empty string is an error.

When `tz` is a time zone name, the offset of that time zone is used. Calculation always uses one fixed offset, without daylight saving time rules. When used together with `offset`, the two are checked for consistency.

### Fixing `now` and the offset (`resolveContext`)

Without a context, each call reads the current time again. To share the same reference time, for example when reading a set of CLI arguments together, pass a `ResolvedContext` fixed with `resolveContext`.

```ts
import { parseTimestamp, resolveContext } from 'timeform'

// Fix the current time and the local offset, and share them
const rc = resolveContext()
parseTimestamp('-1h', rc) - parseTimestamp('-2h', rc) // => 3600000 (1 hour)

// You can also give any reference time and offset
resolveContext({ now: '2026-11-30T15:20:45+09:00', offset: '+0900' })
// => { now: 1796019645000, offset: '+09:00' }
```

The returned `ResolvedContext` can be passed to each function as a `Context` as it is.

### Domain (`min` / `max`)

Specify the range of datetimes you handle with `min` / `max`, and parsed ranges are clipped to fit within it. For a search over past logs, use `max: 'now'`; for 30-day retention, use `min: '30d', max: 'now'`.

```ts
import { formatTimeRange, parseTimeRange } from 'timeform'

const ctx = { now: '2026-11-30T15:20:45+09:00', offset: '+09:00', min: '30d', max: 'now' }
formatTimeRange(parseTimeRange('..', ctx), '+09:00') // => '2026-10-31T15:20:45+09:00..2026-11-30T15:20:45+09:00'
formatTimeRange(parseTimeRange('-1h..+1d', ctx), '+09:00') // => '2026-11-30T14:20:45+09:00..2026-11-30T15:20:45+09:00'
```

The domain applies only to the functions that parse ranges. If you pass the context with `now` replaced, as in `{ ...rc, now: anotherValue }`, `min` / `max` are also re-evaluated with the new `now`.

### Reproducing with the `TIMEFORM_CONTEXT` environment variable

A context can be written out as a one-line string. Even for a command with relative expressions, running it again with that string in the `TIMEFORM_CONTEXT` environment variable reproduces the same results.

```ts
import { formatContextString } from 'timeform'

// When run in an Asia/Tokyo environment
formatContextString({ now: '2026-11-30T15:20:45+09:00', max: 'now' })
// => 'now=2026-11-30T15:20:45+09:00,offset=+09:00,tz=+09:00,min=,max=now'
```

The library never reads environment variables on its own. At startup, read `TIMEFORM_CONTEXT` with `readContextEnv`, which overrides the default context key by key.

```ts
import { parseTimeRange, readContextEnv, resolveContext } from 'timeform'

// Stays { max: 'now' } if TIMEFORM_CONTEXT is not set. If it is set, it overrides key by key
const rc = resolveContext(readContextEnv({ max: 'now' }))
const range = parseTimeRange(process.argv[2] ?? '1h..', rc)
```

```sh
TIMEFORM_CONTEXT='now=2026-11-30T15:20:45+09:00,offset=+09:00,tz=+09:00,min=,max=now' mycmd '-1D/D..'
```

If you give only some of the keys, the keys you leave out keep their defaults. However, `offset` and `tz` are handled as one pair: giving only one of them does not keep the default of the other. There is also `parseContextString(s, base)`, which reads the string directly.

## Output and normalization

### Formatting datetimes and ranges (`formatTimestamp` / `formatTimeRange`)

The output is in RFC 3339 form. If you leave out the offset (the second argument), epoch ms are written in the local offset at the time of the call, and a value returned by `resolve*` in the offset it holds.

```ts
import { formatTimeRange, formatTimestamp } from 'timeform'

formatTimestamp(1796019645000, '+09:00') // => '2026-11-30T15:20:45+09:00'
formatTimestamp(1796019645000.5, 'Z') // => '2026-11-30T06:20:45.0005Z'
formatTimeRange({ since: 1796019645000, until: null }, 'Z') // => '2026-11-30T06:20:45Z..'
```

### Displaying durations (`formatDuration`)

`formatDuration` makes a string for people to read. By default it writes 2 units, starting from the largest non-zero unit in the range `d` to `s`, truncated toward zero.

```ts
import { formatDuration } from 'timeform'

formatDuration(93784000) // => '1d2h' (1d2h3m4s truncated to the top 2 units)
formatDuration(53000) // => '0m53s'
formatDuration(1234.5, { maxUnits: 1, digits: 3 }) // => '1.234s'
formatDuration(3599900, { roundingMode: 'expand' }) // => '1h0m' (59m59.9s rounded up)
formatDuration(-192000, { padFirstUnit: '0' }) // => '-03m12s'
```

| Option | Default | Meaning |
|---|---|---|
| `maxUnits` | `2` | The number of units to write |
| `maxUnit` | `'d'` | The largest unit to use (`'w'` to `'ns'`) |
| `minUnit` | `'s'` | The smallest unit to use |
| `digits` | `0` | Fraction digits when cut off at `minUnit` |
| `padUnits` | `false` | Pad the second and later units with 0 (e.g. `1h05m`) |
| `padFirstUnit` | no padding | Pad the first unit with `'0'` or `' '` (e.g. `05d3h`, ` 3m12s`) |
| `padDigits` | `false` | Fix the fraction to `digits` digits |
| `roundingMode` | `'trunc'` | `'trunc'` / `'expand'` / `'halfExpand'` / `'ceil'` / `'floor'` / `'halfEven'` |

Since it is for display only, the output may be in a form that `parseDuration` cannot read back.

### Forms that can be read back (`stringifyDuration` / `normalize*`)

`stringifyDuration` writes a duration in a form that gives back the original value when passed to `parseDuration`. `normalize*` parses an input expression and turns it into the unique canonical form with the same value.

```ts
import { normalizeDuration, normalizeTimeRange, normalizeTimestamp, stringifyDuration } from 'timeform'

stringifyDuration(5400000) // => '1h30m'
stringifyDuration(-5400000) // => '0s-1h30m'
stringifyDuration(0.5) // => '500us'
normalizeDuration('90m') // => '1h30m'

const ctx = { now: '2026-11-30T15:20:45+09:00', offset: '+09:00' }
normalizeTimestamp('-1D/D', ctx) // => '2026-11-29T00:00:00+09:00'
normalizeTimeRange('/M..10d', ctx) // => '2026-11-01T00:00:00+09:00..2026-11-11T00:00:00+09:00'
```

`normalizeTimestamp` and `normalizeTimeRange` write in the context's offset.

## Keeping offsets and datetime arithmetic

To also get the offset in the input, use `resolveTimestamp`. If the expression has no offset, the context's offset is returned. The returned value can be passed to `formatTimestamp` as it is.

```ts
import { formatTimestamp, resolveTimestamp } from 'timeform'

const a = resolveTimestamp('2026-01-31T23:30+01:00')
// a => { timestamp: 1769898600000, offset: '+01:00' }
formatTimestamp(a) // => '2026-01-31T23:30:00+01:00'
```

`apply` applies an expression that starts with an operation, such as `+1M`, `/D` or `T09:00`, to an existing datetime as the starting point. Given a value returned by `resolveTimestamp`, it calculates on the calendar of that offset and returns a value of the same form. Given epoch ms, it calculates on the calendar of the context's offset and returns epoch ms.

```ts
import { apply, formatTimestamp, resolveTimestamp } from 'timeform'

const a = resolveTimestamp('2026-01-31T23:30+01:00')

// 1 month later on the +01:00 calendar (1 month after 01-31 is 02-28)
const b = apply(a, '+1M')
formatTimestamp(b) // => '2026-02-28T23:30:00+01:00'

// 1 month later on the +09:00 calendar (it is 02-01 07:30 in +09:00, so 03-01 07:30)
formatTimestamp(apply(a.timestamp, '+1M', { offset: '+09:00' }), '+09:00') // => '2026-03-01T07:30:00+09:00'
```

Ranges also have `resolveTimeRange` and `resolveTimeRangeFromEnds`, which return each endpoint as `{ timestamp, offset }`, and the result can be passed to `formatTimeRange` as it is.

## Error handling

A mistake in the input string or the context throws a `TimeformError`.

```ts
import { parseDuration, TimeformError } from 'timeform'

try {
  parseDuration('500msec')
} catch (e) {
  if (e instanceof TimeformError) {
    e.kind    // => 'syntax'
    e.reason  // => 'misspelled_unit'
    e.input   // => '500msec'
    e.index   // => 3
    e.message // => 'syntax error at 3: 500msec'
  }
}
```

| Property | Content |
|---|---|
| `kind` | The error class (table below) |
| `reason` | A finer reason code (type `ErrorReason`) |
| `input` | The input string that failed |
| `index` | The position of the mistake in `input` (from 0) |

| `kind` | Meaning |
|---|---|
| `syntax` | Grammar violation, input too long |
| `invalid_datetime` | A datetime field or offset out of range |
| `out_of_range` | The value exceeds the range that can be handled |
| `missing_sign` | A range endpoint lacks a required sign |
| `range_without_anchor` | Both ends of a range are unsigned durations, so there is no starting point |
| `clock_mismatch` | The date of a time-only endpoint cannot be filled in from the other endpoint, which has a different offset |
| `invalid_context` | The context is invalid |

Passing `NaN` or invalid options to `format*` and the like throws a `RangeError`.

### Handling without exceptions (`safe`)

`safe(fn)` makes a wrapper that returns `{ ok: true, value }` or `{ ok: false, error }` instead of throwing a `TimeformError`.

```ts
import { parseDuration, safe } from 'timeform'

const parseDurationSafe = safe(parseDuration)
parseDurationSafe('5m').value // => 300000
parseDurationSafe('5mins').ok // => false
const timeout = parseDurationSafe('5mins').value ?? 30_000 // => 30000
```

### Explanations (`explainError` / `setErrorExplainer`)

The default `e.message` is a short message with only `kind` and the position. When you need an explanation of the cause and a suggested fix (in English), use `explainError`. The explanation data is in your bundle only when you import `explainError`.

```ts
import { explainError, parseTimestamp, safe } from 'timeform'

const r = safe(parseTimestamp)('5m')
if (!r.ok) {
  explainError(r.error) // => 'A duration is not a timestamp. To count from now, add a sign (e.g. -5m, +5m).'
}
```

Calling `setErrorExplainer(explainError)` at startup makes the `message` of every `TimeformError` created after that the explanation automatically. For your own wording, pass a function that returns a string from `e.reason`.

```ts
import { explainError, parseDuration, safe, setErrorExplainer } from 'timeform'

setErrorExplainer(explainError)
safe(parseDuration)('500msec').error?.message // => "'msec' is not a unit. Write milliseconds as 500ms."
setErrorExplainer(undefined)
```

Inside a library, do not use `setErrorExplainer`; call `explainError(e)` case by case instead.

## Time zones and daylight saving time

This package calculates with a fixed UTC offset and does not use daylight saving time rules. Even when the offset is omitted or `tz` is a time zone name, it is fixed to one offset at the time the context is made. In regions with daylight saving time, datetimes on the other side of the change from when you run it are off by the amount of the change.

`hasLocalOffsetChange(year?)` returns whether the local offset changes during the given year. If omitted, it checks this year.

```ts
import { hasLocalOffsetChange } from 'timeform'

if (hasLocalOffsetChange()) {
  console.warn('This environment observes daylight saving time. Datetimes are read with a single fixed offset.')
}
```

### The `TZ` environment variable

The local offset follows the `TZ` environment variable. Set `TZ` to a time zone name such as `Europe/Berlin`.

## Precision and range

- **Value range**: Datetimes from `0001-01-01T00:00:00Z` to `275760-09-12T00:00:00Z`; durations up to `Number.MAX_SAFE_INTEGER` ms (about 285,000 years) in absolute value.
- **Input length limit**: Up to 256 characters per expression.
- **Precision**: Values are ms in `number`. Everyday input is calculated without rounding errors, but numbers with more than 15 significant digits and tiny fractions below 1 ms can have floating-point rounding errors.

## Bundle size

Approximate sizes when each is bundled alone with `bun build --minify`.

| Imported functions | Minified | Gzipped |
|---|---:|---:|
| `formatDuration` | about 3.5 KB | about 1.6 KB |
| `parseDuration` | about 4.7 KB | about 1.9 KB |
| `parseTimestamp` | about 18 KB | about 6.4 KB |
| `parseTimeRange` | about 18 KB | about 6.6 KB |
| `parseTimeRange` + `explainError` | about 28 KB | about 9.7 KB |
| All functions | about 39 KB | about 13 KB |

## API

| Function | Purpose |
|---|---|
| `parseDuration(s)` | Convert a duration to ms |
| `parseTimestamp(s, ctx?)` | Convert a datetime to epoch ms |
| `parseTimeRange(s, ctx?)` | Convert a range to `{ since, until }` |
| `parseTimeRangeFromEnds(since, until, ctx?)` | Build a range from separate endpoints |
| `resolveTimestamp` / `resolveTimeRange` / `resolveTimeRangeFromEnds` | Return the value with the resolved offset |
| `apply(base, expr, ctx?)` | Apply an operation (`+1M`, `/D` and so on) to a datetime |
| `resolveContext(ctx?)` | Fix `now` and the offset |
| `formatContextString(ctx?)` / `parseContextString(s, base?)` / `readContextEnv(base?, env?)` | Write and read context strings |
| `formatTimestamp(ts, offset?)` / `formatTimeRange(r, offset?)` | Turn a datetime or range into an RFC 3339 string |
| `isWithinTimeRange(t, range)` | Tell whether a datetime is in a range |
| `formatDuration(d, opts?)` | Turn a duration into a string for display |
| `stringifyDuration(d)` | Turn a duration into a string that can be read back |
| `normalizeDuration` / `normalizeTimestamp` / `normalizeTimeRange` | Turn an expression into its unique canonical string |
| `TimeformError` / `safe(fn)` / `explainError(e)` / `setErrorExplainer(fn)` | Error handling and explanations |
| `hasLocalOffsetChange(year?)` | Tell whether the local offset changes during a year |

Exported types: `Context`, `ResolvedContext`, `TimeRange`, `ResolvedTimestamp`, `ResolvedTimeRange`, `FormatDurationOptions`, `Unit`, `RoundingMode`, `ErrorKind`, `ErrorReason`, `Result`

## Specification

The full grammar and evaluation rules are in the specification repository.

- [timeform specification (English)](https://github.com/kawaz/timeform/blob/main/docs/SPEC.md)
- [timeform 仕様 (日本語)](https://github.com/kawaz/timeform/blob/main/docs/SPEC-ja.md)

## License

MIT License, Yoshiaki Kawazu (@kawaz)
