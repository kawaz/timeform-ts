# timeform

> English | [日本語](./README-ja.md)

A TypeScript / JavaScript library that reads short strings such as `--since 2h` on a CLI or `-1D/D..` in an input field into datetime, duration and range values. The grammar and meaning are fixed in one way by the language-independent specification [timeform](https://github.com/kawaz/timeform), and this package is its TypeScript implementation.

```ts
import { formatDuration, formatTimestamp, parseDuration, parseTimeRange, parseTimestamp } from 'timeform'

// A duration is a number of ms
parseDuration('1h30m') // => 5400000
parseDuration('500ms') // => 500

// A datetime is a number of epoch ms. Relative expressions count from now
const ctx = { now: '2026-11-30T15:20:45+09:00', offset: '+09:00' }
parseTimestamp('-2h', ctx) // => 1796012445000
formatTimestamp(parseTimestamp('-1D/D', ctx), '+09:00') // => '2026-11-29T00:00:00+09:00'

// A range is { since, until }. null means that side is unbounded
parseTimeRange('/D..', ctx) // => { since: 1795964400000, until: null }

// Turn a duration into a string for display
formatDuration(5400000) // => '1h30m'
formatDuration(parseDuration('1d2h30m')) // => '1d2h'
```

Without `ctx`, expressions are read with the actual current time and the local offset of the runtime. The `ctx` above only makes the results of the examples the same whenever you run them.

- Values are only `number`s and plain objects. There are no classes to learn, and they work directly with `Date.now()` and `new Date(ms)`.
- Everything is a named function export, and only the functions you use end up in your bundle (tree-shaking).
- No runtime dependencies.

## Installation

```sh
npm install timeform
```

```sh
bun add timeform
pnpm add timeform
```

Only ESM is provided. It runs on Node.js 22 or later and on Bun, and also works in browsers.

## Writing expressions

A cheat sheet of common forms. See the [specification](https://github.com/kawaz/timeform/blob/main/docs/SPEC.md) for the full grammar.

### Durations (`parseDuration`)

The units are `w` (7d), `d` (24h), `h`, `m`, `s`, `ms`, `us` (`µs` and `μs` also work) and `ns`.

| Expression | Value (ms) | Meaning |
|---|---|---|
| `1h30m` | `5400000` | 1 hour 30 minutes |
| `90m` | `5400000` | 90 minutes (the same value as `1h30m`) |
| `1.5h` | `5400000` | Decimals are allowed |
| `500ms` | `500` | 500 milliseconds |
| `0.5ms` | `0.5` | Less than 1 ms becomes a fraction |
| `1d` | `86400000` | 24 hours |
| `2w` | `1209600000` | 14 days |
| `1h-15m` | `2700000` | Terms can be added and subtracted |

A duration cannot start with a sign (`-1h` is a datetime expression meaning "1 hour before now"). `5mins`, `1day` and `500` (no unit) are errors, and `explainError` tells you how to write them correctly ([Errors](#errors)).

### Datetimes (`parseTimestamp`)

Results with now = `2026-11-30T15:20:45+09:00` (a Monday) and offset `+09:00`.

| Expression | Result | Meaning |
|---|---|---|
| `now` | `2026-11-30T15:20:45+09:00` | now |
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
| `12/3` | `2026-12-03T00:00:00+09:00` | Month and day without the year (the year of now) |
| `2026-01-01` | `2026-01-01T00:00:00+09:00` | A date only |
| `2026-01-01 10:00` | `2026-01-01T10:00:00+09:00` | A single space is the same as `T` |
| `2026-01-01T10:00Z` | `2026-01-01T19:00:00+09:00` | RFC 3339 with an offset |
| `20260101` | `2026-01-01T00:00:00+09:00` | A date without separators |
| `@1700000000s` | `2023-11-15T07:13:20+09:00` | Epoch seconds |

The calendar units `Y` (year), `M` (month) and `D` (calendar day) are for adding to and truncating dates; the duration units such as `d` are for adding fixed lengths. `/s`, `/m`, `/h`, `/D`, `/M`, `/Y` and `/mon` to `/sun` truncate, and a time after `T` sets the time of day.

### Ranges (`parseTimeRange`)

A range is `since..until`, the half-open interval `[since, until)`. Leaving out one side makes that side unbounded. Results with the same now and offset as the table above.

| Expression | Result | Meaning |
|---|---|---|
| `1h..` | `2026-11-30T14:20:45+09:00..` | From 1 hour ago (`--since 1h`) |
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

An endpoint that is an unsigned duration (`1h`, `10d`) is a length from the other endpoint (from now if the other endpoint is left out). An endpoint that starts with a sign (`-2h`, `+1M/M`) counts from now.

## Value types

| Concept | Type | Content |
|---|---|---|
| Datetime | `number` | ms since the epoch (`1970-01-01T00:00:00Z`). Less than 1 ms is a fraction |
| Duration | `number` | Signed ms. Less than 1 ms is a fraction |
| Range | `{ since: number \| null; until: number \| null }` | The half-open interval `[since, until)`. `null` means that side is unbounded |

`new Date(ms)` turns a datetime into a `Date`. The `null` of a range round-trips through `JSON.stringify` as it is, and the type makes you handle the unbounded side.

```ts
import { parseTimeRange, parseTimestamp } from 'timeform'

new Date(parseTimestamp('2026-01-01T10:00+09:00')).toISOString() // => '2026-01-01T01:00:00.000Z'

const ctx = { now: '2026-11-30T15:20:45+09:00', offset: '+09:00' }
const { since, until } = parseTimeRange('1h..', ctx)
since // => 1796016045000
until // => null
const inRange = (t: number) => (since === null || t >= since) && (until === null || t < until)
inRange(parseTimestamp('15:00', ctx)) // => true
```

A range whose ends are both non-`null` with `since >= until` is empty (`+1h..-1h` and the like are not errors; they give an empty range).

## Context

The now that relative expressions count from, the offset used where the expression writes none, and the range of datetimes the application handles (the domain) together make up the context. Every parsing function takes the context as its last argument.

```ts
type Context = {
  now?: number | Date | string     // number is epoch ms, string is a datetime expression ('-1d', 'now+1Y'). Defaults to the actual current time
  offset?: string                  // 'Z', '+09:00', '+0900', '-05:30:00', ... Defaults to the local offset of the runtime
  min?: number | Date | string     // Lower end of the domain. string is an endpoint expression ('30d', 'now/D')
  max?: number | Date | string     // Upper end of the domain
}
```

Passing `undefined` or an empty string for a property is the same as leaving it out, so you can pass environment variables and the like as they are, as in `{ offset: process.env.APP_OFFSET }`.

### Fixing now to read inputs together

Without a context, each call reads the current time again. For inputs you want to read with the same now, such as the full set of CLI arguments, fix now with `resolveContext` and pass the result.

```ts
import { parseTimestamp, resolveContext } from 'timeform'

const rc = resolveContext({ now: '2026-11-30T15:20:45+09:00', offset: '+0900' })
rc // => { now: 1796019645000, offset: '+09:00' }
parseTimestamp('-1h', rc) - parseTimestamp('-2h', rc) // => 3600000
```

`resolveContext` returns a value (`ResolvedContext`) with now fixed to ms and the offset fixed to the `Z` / `±HH:MM` form. A `ResolvedContext` can be passed to any function as a `Context`.

Resolving a context without an offset reads the local offset once at that moment, and from then on all datetimes are handled with that one fixed offset.

### Domain

Give the range of datetimes the application handles as `min` / `max`, and parsed ranges become their intersection with it. For a search over past logs only, use `max: 'now'`; with a retention period of 30 days, use `min: '30d', max: 'now'`.

```ts
import { formatTimeRange, parseTimeRange } from 'timeform'

const ctx = { now: '2026-11-30T15:20:45+09:00', offset: '+09:00', min: '30d', max: 'now' }
formatTimeRange(parseTimeRange('..', ctx), '+09:00') // => '2026-10-31T15:20:45+09:00..2026-11-30T15:20:45+09:00'
formatTimeRange(parseTimeRange('-1h..+1d', ctx), '+09:00') // => '2026-11-30T14:20:45+09:00..2026-11-30T15:20:45+09:00'
```

The domain applies only to parsing ranges (`parseTimeRange`, `parseTimeRangeFromEnds` and their `resolve*` versions). `min` / `max` are kept as expressions, so replacing only now, as in `{ ...rc, now: anotherValue }`, also resolves the domain with the new now.

### CLI `--since` / `--until`

When the endpoints come in separate arguments, use `parseTimeRangeFromEnds`. Pass `undefined` for a left-out endpoint.

```ts
import { parseTimeRangeFromEnds } from 'timeform'

const ctx = { now: '2026-11-30T15:20:45+09:00', offset: '+09:00' }
parseTimeRangeFromEnds('2h', undefined, ctx) // => { since: 1796012445000, until: null }
parseTimeRangeFromEnds('/D', '1h', ctx) // => { since: 1795964400000, until: 1795968000000 }
```

The result is the same as joining the two endpoints with `..` and passing them to `parseTimeRange` (`parseTimeRangeFromEnds('/D', '1h')` is the same as `parseTimeRange('/D..1h')`). An empty string is not treated as left out but is an error (so that an unset variable expanded to empty in `--since "$SINCE"` is not mistaken for "unbounded").

### Reproducing with the `TIMEFORM_CONTEXT` environment variable

A context can be written out as a context string. Even for arguments with relative expressions, running again with the written string gives the same results.

```ts
import { formatContextString } from 'timeform'

// When run in an Asia/Tokyo environment
formatContextString({ now: '2026-11-30T15:20:45+09:00', max: 'now' })
// => 'now=2026-11-30T15:20:45+09:00,offset=+09:00,tz=Asia/Tokyo,tz_enabled=false,min=,max=now'
```

`tz` is a record of the runtime environment and is not used for parsing.

At startup, the application reads the `TIMEFORM_CONTEXT` environment variable with `readContextEnv` to override its default context. The library never reads environment variables on its own.

```ts
import { parseTimeRange, readContextEnv, resolveContext } from 'timeform'

// Without TIMEFORM_CONTEXT this stays { max: 'now' }. With it, each key it has overrides
const rc = resolveContext(readContextEnv({ max: 'now' }))
const range = parseTimeRange(process.argv[2] ?? '1h..', rc)
```

```sh
TIMEFORM_CONTEXT='now=2026-11-30T15:20:45+09:00,offset=+09:00,tz=,tz_enabled=false,min=,max=now' mycmd '-1D/D..'
```

You may write only some of the keys (`TIMEFORM_CONTEXT=offset=Z`); the keys you leave out keep the application's defaults. The format of the string is in the "Context string" section of the specification. There is also `parseContextString(s, base)`, which reads a context string directly.

## Errors

A mistake in the input string throws a `TimeformError`.

```ts
import { parseDuration, TimeformError } from 'timeform'

try {
  parseDuration('500msec')
} catch (e) {
  if (e instanceof TimeformError) {
    e.kind // => 'syntax'
    e.reason // => 'misspelled_unit'
    e.input // => '500msec'
    e.index // => 3
    e.message // => 'syntax error at 3: 500msec'
  }
}
```

| Property | Content |
|---|---|
| `kind` | The error class of the specification (the table below) |
| `reason` | A reason code that refines `kind` (`'misspelled_unit'`, `'week_truncation'`, ...; a union in the type `ErrorReason`) |
| `input` | The input string that failed |
| `index` | The position of the mistake in `input` (UTF-16 code units, from 0) |

| `kind` | Meaning |
|---|---|
| `syntax` | Does not match the grammar (including input over 256 characters and misspellings such as `msec`) |
| `invalid_datetime` | A field is out of range, such as month `13` or day `0` |
| `out_of_range` | The value exceeds the range that can be handled ([Precision and range](#precision-and-range)) |
| `missing_sign` | A range endpoint needs a sign (write `1M/M..` as `-1M/M..`) |
| `range_without_anchor` | Both ends of a range are unsigned durations, so there is no starting point (`1h..2h`) |
| `clock_mismatch` | The date of a time-only endpoint cannot be taken from the other endpoint, which has a different offset |
| `invalid_context` | A mistake in the context (the form of the offset, the `now` / `min` / `max` expressions, the context string) |

### Explanations

The default `message` is short English with only `kind` and the position. `explainError` builds an English sentence with the cause and how to fix it.

```ts
import { explainError, safe, parseTimestamp } from 'timeform'

const r = safe(parseTimestamp)('5m')
if (!r.ok) {
  explainError(r.error) // => 'A duration is not a timestamp. To count from now, add a sign (e.g. -5m, +5m).'
}
```

An application that only shows `e.message` can call `setErrorExplainer(explainError)` at startup, and the `message` of every `TimeformError` created after that becomes the explanation. `setErrorExplainer(undefined)` goes back to the default. This setting affects the whole process (bundle), so do not call it from inside a library; use `explainError(e)` case by case instead. If you need explanations in a language other than English, write your own function that builds a sentence from `reason` and pass it to `setErrorExplainer`.

```ts
import { explainError, parseDuration, safe, setErrorExplainer } from 'timeform'

setErrorExplainer(explainError)
safe(parseDuration)('500msec').error?.message // => "'msec' is not a unit. Write milliseconds as 500ms."
setErrorExplainer(undefined)
```

The explanations are in your bundle only when you import `explainError`.

### `safe(fn)`

`safe(fn)` makes a function that returns `{ ok: false, error }` instead of throwing when `fn` throws a `TimeformError`. On success it returns `{ ok: true, value }`. Exceptions other than `TimeformError` are thrown as they are.

```ts
import { parseDuration, safe } from 'timeform'

const parseDurationSafe = safe(parseDuration)
parseDurationSafe('5m').value // => 300000
parseDurationSafe('5mins').ok // => false
const timeout = parseDurationSafe('5mins').value ?? 30_000
timeout // => 30000
```

### Mistakes in the calling program

A mistake in the calling program rather than in the input string throws a `RangeError`. This covers `NaN`, `Infinity` and out-of-range values passed to `format*` and `stringifyDuration`, invalid options and offsets, and an invalid base for `apply` / `resolveApply`. A mistake in the context is a `TimeformError` with `invalid_context`.

## Keeping the offset written in the input

`parseTimestamp` returns only the value. To also know the offset written in the input, use `resolveTimestamp`. `offset` is the offset that the expression used last to produce the value (the context's offset if the expression writes none).

```ts
import { formatTimestamp, resolveTimestamp } from 'timeform'

const ctx = { now: '2026-11-30T15:20:45+09:00', offset: '+09:00' }
const a = resolveTimestamp('2026-01-31T23:30+01:00', ctx)
a // => { timestamp: 1769898600000, offset: '+01:00' }
formatTimestamp(a.timestamp, a.offset) // => '2026-01-31T23:30:00+01:00'
```

`apply` applies an expression that starts with an operation (`+1M`, `/D`, `T09:00`, ...) to a datetime value as the starting point. To keep doing calendar operations in the same offset, use `resolveApply` and pass the resolved offset to the next context.

```ts
import { apply, formatTimestamp, resolveApply, resolveTimestamp } from 'timeform'

const a = resolveTimestamp('2026-01-31T23:30+01:00')

// 1 month later on the +01:00 calendar (1 month after 01-31 is 02-28)
const b = resolveApply(a.timestamp, '+1M', { offset: a.offset })
formatTimestamp(b.timestamp, b.offset) // => '2026-02-28T23:30:00+01:00'

// 1 month later on the +09:00 calendar (it is 02-01 07:30 in +09:00, so 03-01 07:30)
formatTimestamp(apply(a.timestamp, '+1M', { offset: '+09:00' }), '+09:00') // => '2026-03-01T07:30:00+09:00'
```

`apply` uses only the offset of the context. An expression that does not start with an operation (`2026-01-01`, `5m`) is a `syntax` error. Ranges have `resolveTimeRange` and `resolveTimeRangeFromEnds` in the same way, which return each endpoint as `{ timestamp, offset }`.

## Output

### Datetimes and ranges

```ts
import { formatTimeRange, formatTimestamp } from 'timeform'

formatTimestamp(1796019645000, '+09:00') // => '2026-11-30T15:20:45+09:00'
formatTimestamp(1796019645000.5, 'Z') // => '2026-11-30T06:20:45.0005Z'
formatTimeRange({ since: 1796019645000, until: null }, 'Z') // => '2026-11-30T06:20:45Z..'
```

The output is in RFC 3339 form, with fractional seconds in the fewest digits that keep the value. If you leave out the offset (the second argument), the local offset at the time of the call is used.

### Displaying durations (`formatDuration`)

`formatDuration` is for display. By default it writes 2 units, starting from the largest non-zero unit among `d` to `s`, truncated toward zero.

```ts
import { formatDuration } from 'timeform'

formatDuration(93784000) // => '1d2h'
formatDuration(53000) // => '0m53s'
formatDuration(1234.5, { maxUnits: 1, digits: 3 }) // => '1.234s'
formatDuration(3599900, { roundingMode: 'expand' }) // => '1h0m'
formatDuration(-192000, { padFirstUnit: '0' }) // => '-03m12s'
```

| Option | Default | Meaning |
|---|---|---|
| `maxUnits` | `2` | The number of units to write |
| `maxUnit` | `'d'` | The largest unit to use (`'w'` to `'ns'`) |
| `minUnit` | `'s'` | The smallest unit to use |
| `digits` | `0` | Digits of the fraction when cut off at `minUnit` |
| `padUnits` | `false` | Pad the second and later units with 0 (`1h05m`) |
| `padFirstUnit` | no padding | Pad the first unit with `'0'` or `' '` (`05d3h`, ` 3m12s`) |
| `padDigits` | `false` | Fix the fraction to `digits` digits (by default trailing zeros are removed) |
| `roundingMode` | `'trunc'` | `'trunc'`, `'expand'`, `'halfExpand'`, `'ceil'`, `'floor'`, `'halfEven'` |

The output of `formatDuration` is for display, and some forms, such as `-03m12s`, cannot be read back as a duration.

### Forms that can be read back (`stringifyDuration`, `normalize*`)

`stringifyDuration` writes a duration in a form that gives the same value when passed to `parseDuration`. `normalize*` parses a string and turns it into the single canonical string with the same value.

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

## Bundle size

Everything is a named export of side-effect-free functions, and bundlers take in only the functions you use and their dependencies. The explanations (`explainError`) are not included unless you import them. Approximate sizes with `bun build --minify`:

| Imported functions | Minified | Gzipped |
|---|---|---|
| `formatDuration` | about 3.5 KB | about 1.6 KB |
| `parseDuration` | about 4.7 KB | about 1.9 KB |
| `parseTimestamp` | about 16 KB | about 5.9 KB |
| `parseTimeRange` | about 17 KB | about 6.1 KB |
| `parseTimeRange` and `explainError` | about 26 KB | about 8.9 KB |
| All functions | about 35 KB | about 12 KB |

## Precision and range

- Datetimes range from `0001-01-01T00:00:00Z` to `275760-09-12T00:00:00Z`, and durations up to `Number.MAX_SAFE_INTEGER` ms (about 285,000 years) in absolute value. Beyond that is `out_of_range`.
- Input is limited to 256 characters (Unicode code points) per expression.
- Values are ms in `number` (double-precision floating point). Everyday input such as `1.15h`, `0.1ms0.2ms` and `9us` gives exactly the decimal value you wrote, but the last digit can differ in these cases:
  - A number with more than 15 significant digits
  - Adding several terms that have fractions below 1 ns
  - The part of a datetime below 1 ms (around 2026, the smallest step that epoch ms can tell apart is about 240 ns)
  - A duration over about 104 days in absolute value that also has a fraction below 1 ms

## Time zones and daylight saving time

This package handles only fixed UTC offsets (such as `+09:00`), not time zone names such as `Asia/Tokyo` or `America/New_York` or their daylight saving time rules. Without an offset, it uses one local offset of the runtime, taken when the context is made. In regions with daylight saving time, datetimes in the other half of the year from when you run it are off from the wall clock by the amount of the change (usually 1 hour).

`hasLocalOffsetChange(year?)` returns whether the local offset of the runtime changes during the year (this year if omitted). Use it to show a warning only to the users who are affected.

```ts
import { hasLocalOffsetChange } from 'timeform'

if (hasLocalOffsetChange()) {
  console.warn('This environment observes daylight saving time. Times are read with a single fixed offset.')
}
```

## API

| Function | Purpose |
|---|---|
| `parseDuration(s)` | Parse a duration into ms |
| `parseTimestamp(s, ctx?)` | Parse a datetime into epoch ms |
| `parseTimeRange(s, ctx?)` | Parse a range into `{ since, until }` |
| `parseTimeRangeFromEnds(since, until, ctx?)` | Build a range from separately given endpoints |
| `resolveTimestamp`, `resolveTimeRange`, `resolveTimeRangeFromEnds` | Also return the resolved offset with the value |
| `apply(base, expr, ctx?)`, `resolveApply` | Apply an operation (`+1M`, `/D`, ...) to a datetime |
| `resolveContext(ctx?)` | Fix now and the offset |
| `formatContextString(ctx?)`, `parseContextString(s, base?)`, `readContextEnv(base?, env?)` | Write and read context strings |
| `formatTimestamp(ts, offset?)`, `formatTimeRange(r, offset?)` | Turn a datetime or range into a string |
| `formatDuration(d, opts?)` | Turn a duration into a string for display |
| `stringifyDuration(d)` | Turn a duration into a string that can be read back |
| `normalizeDuration`, `normalizeTimestamp`, `normalizeTimeRange` | Turn a string into its canonical form |
| `TimeformError`, `safe(fn)`, `explainError(e)`, `setErrorExplainer(fn)` | Error handling |
| `hasLocalOffsetChange(year?)` | Whether the local offset changes during a year |

The exported types are `Context`, `ResolvedContext`, `TimeRange`, `ResolvedTimestamp`, `ResolvedTimeRange`, `FormatDurationOptions`, `Unit`, `RoundingMode`, `ErrorKind`, `ErrorReason` and `Result`.

## Specification

The full grammar and evaluation rules are in the specification repository.

- [timeform specification (English)](https://github.com/kawaz/timeform/blob/main/docs/SPEC.md)
- [timeform 仕様 (日本語)](https://github.com/kawaz/timeform/blob/main/docs/SPEC-ja.md)

## License

MIT License, Yoshiaki Kawazu (@kawaz)
