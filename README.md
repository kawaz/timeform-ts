# timeform

> English | [日本語](./README-ja.md)

A TypeScript / JavaScript library that turns short strings such as `--since 2h` on a CLI or `-1D/D..` in an input field into datetime, duration and range values. It implements the language-independent specification [timeform](https://github.com/kawaz/timeform), so the grammar and the parsed result are uniquely defined.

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

- **Plain values only**: Return values are only `number`s and plain objects. There are no custom classes, and they work directly with `Date.now()` and `new Date(ms)`.
- **Tree-shakable**: Everything is a named export of side-effect-free functions, and only the functions you use end up in your bundle.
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

A datetime converts to a `Date` directly with `new Date(ms)`. The unbounded side of a range is `null`, so a range serializes with `JSON.stringify` as it is, and the type keeps you from forgetting a bound check.

```ts
import { parseTimeRange, parseTimestamp } from 'timeform'

new Date(parseTimestamp('2026-01-01T10:00+09:00')).toISOString() // => '2026-01-01T01:00:00.000Z'

// When the current time is 2026-11-30T15:20:45+09:00 and the local offset is +09:00
const { since, until } = parseTimeRange('1h..')
// since => 1796016045000 (1 hour ago: 2026-11-30T14:20:45+09:00), until => null

const inRange = (t: number) => (since === null || t >= since) && (until === null || t < until)
inRange(parseTimestamp('15:00')) // => true
```

When `since` and `until` are both numbers and `since >= until`, the result is not an error but an empty range (e.g. `+1h..-1h`).

## Writing expressions

A cheat sheet of common forms. See the [timeform specification](https://github.com/kawaz/timeform/blob/main/docs/SPEC.md) for the full grammar.

### Durations (`parseDuration`)

The units are `w` (7d), `d` (24h), `h`, `m`, `s`, `ms`, `us` (`µs` and `μs` also work) and `ns`.

| Expression | Value (ms) | Meaning |
|---|---|---|
| `1h30m` | `5400000` | 1 hour 30 minutes |
| `90m` | `5400000` | 90 minutes (the same value as `1h30m`) |
| `1.5h` | `5400000` | Decimal notation |
| `500ms` | `500` | 500 milliseconds |
| `0.5ms` | `0.5` | Less than 1 ms becomes a fraction |
| `1d` | `86400000` | 24 hours |
| `2w` | `1209600000` | 14 days |
| `1h-15m` | `2700000` | Adding and subtracting terms |

A duration expression cannot start with a sign (`-1h` is a datetime expression meaning "1 hour before `now`"). `5mins`, `1day`, `500` (no unit) and the like are errors, and `explainError` gives a suggested fix ([Error handling](#error-handling)).

### Datetimes (`parseTimestamp`)

Results with `now = 2026-11-30T15:20:45+09:00` (a Monday) and offset `+09:00` (the return value is epoch ms, but it is shown formatted in `+09:00` for readability).

| Expression | Result | Meaning |
|---|---|---|
| `now` | `2026-11-30T15:20:45+09:00` | The current time (`now`) |
| `-2h` | `2026-11-30T13:20:45+09:00` | 2 hours ago (same as `now-2h`) |
| `+30m` | `2026-11-30T15:50:45+09:00` | 30 minutes later |
| `/D` | `2026-11-30T00:00:00+09:00` | Today at 00:00 (truncated to the day) |
| `-1D/D` | `2026-11-29T00:00:00+09:00` | Yesterday at 00:00 |
| `/M` | `2026-11-01T00:00:00+09:00` | The 1st of this month |
| `/M+1M-1D` | `2026-11-30T00:00:00+09:00` | The last day of this month |
| `+1M` | `2026-12-30T15:20:45+09:00` | 1 month later (calendar month) |
| `-1w/mon` | `2026-11-23T00:00:00+09:00` | Monday of last week |
| `T09:00` | `2026-11-30T09:00:00+09:00` | Today at 09:00 |
| `-1DT13:00` | `2026-11-29T13:00:00+09:00` | Yesterday at 13:00 |
| `13:00` | `2026-11-30T13:00:00+09:00` | A time of day only |
| `26:00` | `2026-12-01T02:00:00+09:00` | 24 o'clock and later roll over to the next day |
| `12/3` | `2026-12-03T00:00:00+09:00` | Month and day without the year (the year of `now`) |
| `2026-01-01` | `2026-01-01T00:00:00+09:00` | A date only |
| `2026-01-01 10:00` | `2026-01-01T10:00:00+09:00` | A single space is the same as `T` |
| `2026-01-01T10:00Z` | `2026-01-01T19:00:00+09:00` | RFC 3339 with an offset |
| `20260101` | `2026-01-01T00:00:00+09:00` | A date without separators |
| `@1700000000s` | `2023-11-15T07:13:20+09:00` | Epoch seconds |

The uppercase calendar units `Y` (year), `M` (month) and `D` (calendar day) are for calendar arithmetic and truncation; the lowercase duration units (`w`, `d`, `h` and so on) are for adding fixed lengths. Truncation uses `/s`, `/m`, `/h`, `/D`, `/M`, `/Y` and `/mon` to `/sun`; to overwrite the time of day, write a time after `T`.

### Ranges (`parseTimeRange` / `parseTimeRangeFromEnds`)

A range is the half-open interval `[since, until)` (`since <= t < until`) written as `since..until`. Leaving out one side makes that side unbounded (`null`).

The reference point of an endpoint depends on whether it has a sign.

- **With a sign**: always computed from `now` (e.g. `-2h`, `+1M/M`)
- **Unsigned duration**: computed as a length from the other endpoint. If the other side is left out, computed from `now` (e.g. `1h`, `10d`)

Results with the same `now` and offset as the datetime table (shown formatted in `+09:00`).

| Expression | Result | Meaning |
|---|---|---|
| `1h..` | `2026-11-30T14:20:45+09:00..` | From 1 hour ago (like `--since 1h`) |
| `24h..now` | `2026-11-29T15:20:45+09:00..2026-11-30T15:20:45+09:00` | The last 24 hours |
| `-2h..-1h` | `2026-11-30T13:20:45+09:00..2026-11-30T14:20:45+09:00` | From 2 hours ago to 1 hour ago |
| `/D..` | `2026-11-30T00:00:00+09:00..` | From today at 00:00 |
| `-1D/D../D` | `2026-11-29T00:00:00+09:00..2026-11-30T00:00:00+09:00` | All of yesterday |
| `/M..+1M/M` | `2026-11-01T00:00:00+09:00..2026-12-01T00:00:00+09:00` | This month |
| `/M..10d` | `2026-11-01T00:00:00+09:00..2026-11-11T00:00:00+09:00` | 10 days from the 1st of this month |
| `2026-01-01..1d` | `2026-01-01T00:00:00+09:00..2026-01-02T00:00:00+09:00` | 1 day from 2026-01-01 |
| `09:00..17:00` | `2026-11-30T09:00:00+09:00..2026-11-30T17:00:00+09:00` | Today from 09:00 to 17:00 |
| `2026-01-01T23:30..27:00` | `2026-01-01T23:30:00+09:00..2026-01-02T03:00:00+09:00` | Until 27 o'clock (03:00 the next day) of the same night |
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

The result matches joining the two endpoints with `..` and passing them to `parseTimeRange` (e.g. `parseTimeRangeFromEnds('/D', '1h')` is the same as `parseTimeRange('/D..1h')`). An empty string is not treated as left out but is an error (so that an unset variable that became empty in `--since "$SINCE"` is not mistaken for unbounded).

## Context

The reference time `now` for relative expressions, the offset `offset` used where none is given, and the range of allowed datetimes (the domain `min` / `max`) together make up the context (`Context`). Pass it as the last argument of each function that parses datetimes or ranges.

```ts
type Context = {
  now?: string | number | Date // string is a datetime expression ('-1d', 'now+1Y'), number is epoch ms. Defaults to the current time
  offset?: string              // 'Z', '+09:00', '+0900', '-05:30:00', ... Defaults to the offset given by tz, or the local offset without tz
  tz?: string | null           // The clock used for the calculation: a fixed offset or a time zone name ('Europe/Berlin'). null is the clock of the runtime
  min?: string | number | Date // Lower end of the domain. string is an endpoint expression ('30d', 'now/D')
  max?: string | number | Date // Upper end of the domain
}
```

Passing `undefined` for a property is the same as leaving it out. An empty string is not treated as left out but is an error (`invalid_context`).

When `tz` is a time zone name and `offset` is left out, the offset of that name at the time the context is made is used. When `offset` is also given, it is checked against the offset of that name at `now`, and a difference is an `invalid_context` error. With `tz: null` and an `offset`, the offset is checked against the offset of the runtime at `now`. The offset of a name is looked up with the `Intl` of the runtime; a name that cannot be looked up (such as a misspelled one) without an `offset` is an `invalid_context` error. In every case the calculation uses a single fixed offset and no daylight saving time rules. The result of `resolveContext` has no `tz`.

### Fixing `now` and the offset (`resolveContext`)

Without a context, each call reads the current time again. To align inputs on the same reference time, such as the full set of CLI arguments, share a context fixed with `resolveContext` (`ResolvedContext`).

```ts
import { parseTimestamp, resolveContext } from 'timeform'

// Fix the current time and the local offset, and share them
const rc = resolveContext()
parseTimestamp('-1h', rc) - parseTimestamp('-2h', rc) // => 3600000 (1 hour)

// You can also give any reference time and offset
resolveContext({ now: '2026-11-30T15:20:45+09:00', offset: '+0900' })
// => { now: 1796019645000, offset: '+09:00' }
```

`resolveContext` returns `now` settled to epoch ms and `offset` settled to the `Z` / `±HH:MM` form. A `ResolvedContext` can be passed to each function as a `Context` as it is. If `offset` is left out, it is fixed to the local offset at the time of resolving ([Time zones and daylight saving time](#time-zones-and-daylight-saving-time)).

### Domain (`min` / `max`)

Specify the range of datetimes the application handles with `min` / `max`, and parsed ranges are clipped to fit within the domain. For a search over past logs, use `max: 'now'`; for 30-day retention, use `min: '30d', max: 'now'`.

```ts
import { formatTimeRange, parseTimeRange } from 'timeform'

const ctx = { now: '2026-11-30T15:20:45+09:00', offset: '+09:00', min: '30d', max: 'now' }
formatTimeRange(parseTimeRange('..', ctx), '+09:00') // => '2026-10-31T15:20:45+09:00..2026-11-30T15:20:45+09:00'
formatTimeRange(parseTimeRange('-1h..+1d', ctx), '+09:00') // => '2026-11-30T14:20:45+09:00..2026-11-30T15:20:45+09:00'
```

The domain applies only to the range parsing functions (`parseTimeRange`, `parseTimeRangeFromEnds` and their `resolve*` versions). A `ResolvedContext` keeps `min` / `max` as expressions, so replacing only `now`, as in `{ ...rc, now: anotherValue }`, re-evaluates the domain with the new `now`.

### Reproducing with the `TIMEFORM_CONTEXT` environment variable

A context can be written out as a one-line string. Even for a command with relative expressions, running it again with that string in the `TIMEFORM_CONTEXT` environment variable reproduces the same results.

```ts
import { formatContextString } from 'timeform'

// When run in an Asia/Tokyo environment
formatContextString({ now: '2026-11-30T15:20:45+09:00', max: 'now' })
// => 'now=2026-11-30T15:20:45+09:00,offset=+09:00,tz=+09:00,min=,max=now'
```

`tz` is the clock used for the calculation. This implementation calculates with a fixed offset, so it writes the same offset as `offset`.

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

If you give only some of the keys (e.g. `TIMEFORM_CONTEXT=max=now`), the keys you leave out keep their defaults (`offset` and `tz` are handled as a pair: writing either one keeps neither the default `offset` nor the default `tz`). There is also `parseContextString(s, base)`, which reads the string directly. See "Context string" in the specification for the details of the format.

## Output and normalization

### Formatting datetimes and ranges (`formatTimestamp` / `formatTimeRange`)

The output is in RFC 3339 form. Fractional seconds use the fewest digits that lose no precision. If you leave out the offset (the second argument), the local offset at the time of the call is used.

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
| `padDigits` | `false` | Fix the fraction to `digits` digits (by default trailing zeros are dropped) |
| `roundingMode` | `'trunc'` | `'trunc'` / `'expand'` / `'halfExpand'` / `'ceil'` / `'floor'` / `'halfEven'` |

The output of `formatDuration` is for display only and includes forms that `parseDuration` cannot read back, such as `-03m12s`.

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

`parseTimestamp` returns only epoch ms. To also get the offset written in the input, use `resolveTimestamp`. The returned `offset` is the offset evaluated last in the expression (the context's offset if none is given).

```ts
import { formatTimestamp, resolveTimestamp } from 'timeform'

const a = resolveTimestamp('2026-01-31T23:30+01:00')
// a => { timestamp: 1769898600000, offset: '+01:00' }
formatTimestamp(a.timestamp, a.offset) // => '2026-01-31T23:30:00+01:00'
```

`apply` applies an expression that starts with an operation (`+1M`, `/D`, `T09:00` and so on) to an existing datetime (epoch ms) as the starting point. To carry over the input's offset and continue calendar arithmetic, use `resolveApply` and pass the resolved `offset` to the next context.

```ts
import { apply, formatTimestamp, resolveApply, resolveTimestamp } from 'timeform'

const a = resolveTimestamp('2026-01-31T23:30+01:00')

// 1 month later on the +01:00 calendar (1 month after 01-31 is 02-28)
const b = resolveApply(a.timestamp, '+1M', { offset: a.offset })
formatTimestamp(b.timestamp, b.offset) // => '2026-02-28T23:30:00+01:00'

// 1 month later on the +09:00 calendar (it is 02-01 07:30 in +09:00, so 03-01 07:30)
formatTimestamp(apply(a.timestamp, '+1M', { offset: '+09:00' }), '+09:00') // => '2026-03-01T07:30:00+09:00'
```

`apply` uses only the `offset` of the context, and an expression that does not start with an operation (`2026-01-01`, `5m` and so on) is a `syntax` error. Ranges likewise have `resolveTimeRange` and `resolveTimeRangeFromEnds`, which return each endpoint as `{ timestamp, offset }`.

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
| `kind` | The error class of the specification (table below) |
| `reason` | A reason code that refines `kind` (`'misspelled_unit'`, `'week_truncation'` and so on; type `ErrorReason`) |
| `input` | The input string that failed |
| `index` | The position of the mistake in `input` (UTF-16 code units, from 0) |

| `kind` | Meaning |
|---|---|
| `syntax` | Grammar violation (including input over 256 characters and misspelled units such as `msec`) |
| `invalid_datetime` | A datetime field or offset out of range (month `13`, day `0`, an invalid offset and so on) |
| `out_of_range` | The value exceeds the range that can be handled ([Precision and range](#precision-and-range)) |
| `missing_sign` | A range endpoint needs a sign (e.g. `1M/M..` → `-1M/M..`) |
| `range_without_anchor` | Both ends of a range are unsigned durations, so there is no starting point (e.g. `1h..2h`) |
| `clock_mismatch` | The date of a time-only endpoint cannot be filled in from the other endpoint, which has a different offset |
| `invalid_context` | An invalid context (offset form, the `now` / `min` / `max` expressions, the context string) |

### Handling without exceptions (`safe`)

`safe(fn)` makes a wrapper that returns `{ ok: false, error }` instead of throwing when `fn` throws a `TimeformError` (`{ ok: true, value }` on success). Exceptions other than `TimeformError` are thrown as they are.

```ts
import { parseDuration, safe } from 'timeform'

const parseDurationSafe = safe(parseDuration)
parseDurationSafe('5m').value // => 300000
parseDurationSafe('5mins').ok // => false
const timeout = parseDurationSafe('5mins').value ?? 30_000 // => 30000
```

### Explanations (`explainError` / `setErrorExplainer`)

The default `e.message` is short English with only `kind` and the position. When you need an explanation of the cause and how to fix it (in English), use `explainError`. The explanation data is in your bundle only when you import `explainError`.

```ts
import { explainError, parseTimestamp, safe } from 'timeform'

const r = safe(parseTimestamp)('5m')
if (!r.ok) {
  explainError(r.error) // => 'A duration is not a timestamp. To count from now, add a sign (e.g. -5m, +5m).'
}
```

In an application that shows `e.message` as it is, calling `setErrorExplainer(explainError)` at startup makes the `message` of every `TimeformError` created after that the explanation automatically (`setErrorExplainer(undefined)` goes back to the default). For your own wording, such as another language, pass your own function that builds the string from `e.reason`.

```ts
import { explainError, parseDuration, safe, setErrorExplainer } from 'timeform'

setErrorExplainer(explainError)
safe(parseDuration)('500msec').error?.message // => "'msec' is not a unit. Write milliseconds as 500ms."
setErrorExplainer(undefined)
```

`setErrorExplainer` affects the whole bundle, so do not call it from inside a library; use `explainError(e)` case by case instead.

### Mistakes in the calling code (`RangeError`)

A mistake in the calling code rather than in the input string throws a `RangeError`. This covers `NaN`, `Infinity` and out-of-range values passed to `format*` or `stringifyDuration`, invalid options and offsets, and an invalid base for `apply` / `resolveApply` (a mistake in the context is a `TimeformError` with `invalid_context`).

## Time zones and daylight saving time

This package computes with a fixed UTC offset (such as `+09:00`) and does not use daylight saving time (DST) rules. When you pass a time zone name such as `Europe/Berlin` as the context's `tz`, it still computes with one fixed offset: the offset of that time zone at the time the context is made. The same goes for an omitted offset, where it uses the local offset at that time as a fixed value. So in regions with daylight saving time, datetimes on the other side of the change from when you run it are off by the amount of the change (usually 1 hour).

`hasLocalOffsetChange(year?)` returns whether the local offset of the runtime changes during the year (this year if omitted). Use it to show a warning only in affected environments.

```ts
import { hasLocalOffsetChange } from 'timeform'

if (hasLocalOffsetChange()) {
  console.warn('This environment observes daylight saving time. Datetimes are read with a single fixed offset.')
}
```

### The `TZ` environment variable

The local offset is the value the runtime (Node.js or Bun) returns, so it follows the `TZ` environment variable.

- A time zone name such as `Europe/Berlin` works in both Node.js and Bun.
- A POSIX-style value such as `JST-9` is not read by some runtimes. When it is not read, there is no error, and the runtime uses UTC or the system time zone.


## Precision and range

- **Value range**: Datetimes from `0001-01-01T00:00:00Z` to `275760-09-12T00:00:00Z`; durations up to `Number.MAX_SAFE_INTEGER` ms (about 285,000 years) in absolute value. Out of range is an `out_of_range` error.
- **Input length limit**: Up to 256 characters (Unicode code points) per expression.
- **Floating-point precision**: Values are ms in double-precision floating point (`number`). Everyday input such as `1.15h`, `0.1ms0.2ms` and `9us` gives exactly the decimal value you wrote, but in these cases the last digit can have a rounding error:
  - A number with more than 15 significant digits
  - Adding several terms that have fractions below 1 ns
  - The part of a datetime below 1 ms (around 2026, the smallest step epoch ms can represent is about 240 ns)
  - A duration over about 99 days in absolute value that also has a fraction below 1 ms

## Bundle size

Approximate sizes when each is bundled alone with `bun build --minify`.

| Imported functions | Minified | Gzipped |
|---|---:|---:|
| `formatDuration` | about 3.5 KB | about 1.6 KB |
| `parseDuration` | about 4.7 KB | about 1.9 KB |
| `parseTimestamp` | about 16 KB | about 5.9 KB |
| `parseTimeRange` | about 17 KB | about 6.1 KB |
| `parseTimeRange` + `explainError` | about 26 KB | about 8.9 KB |
| All functions | about 35 KB | about 12 KB |

## API

| Function | Purpose |
|---|---|
| `parseDuration(s)` | Convert a duration to ms |
| `parseTimestamp(s, ctx?)` | Convert a datetime to epoch ms |
| `parseTimeRange(s, ctx?)` | Convert a range to `{ since, until }` |
| `parseTimeRangeFromEnds(since, until, ctx?)` | Build a range from separate endpoints |
| `resolveTimestamp` / `resolveTimeRange` / `resolveTimeRangeFromEnds` | Return the value with the resolved offset |
| `apply(base, expr, ctx?)` / `resolveApply` | Apply an operation (`+1M`, `/D` and so on) to a datetime |
| `resolveContext(ctx?)` | Fix `now` and the offset |
| `formatContextString(ctx?)` / `parseContextString(s, base?)` / `readContextEnv(base?, env?)` | Write and read context strings |
| `formatTimestamp(ts, offset?)` / `formatTimeRange(r, offset?)` | Turn a datetime or range into an RFC 3339 string |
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
