# timeform Test Fixtures

[日本語](README-ja.md)

Language-independent conformance test cases for verifying timeform implementations against the specification.

## File Layout

- Basic edition ([docs/SPEC.md](../docs/SPEC.md))
  - `duration.json`: duration expressions
  - `timestamp.json`: timestamp expressions
  - `timerange.json`: time range expressions
  - `apply.json`: applying operations to an existing timestamp ([Applying Operations to an Existing Timestamp](../docs/SPEC.md#applying-operations-to-an-existing-timestamp))
  - `context.json`: expressions involving context strings
  - `auto.json`: automatic input classification
  - `format_duration.json`: duration display formatting ([Duration Formatting](../docs/SPEC.md#duration-formatting))
- Time zone edition ([docs/SPEC-timezone.md](../docs/SPEC-timezone.md))
  - `timezone/timestamp.json`: timestamp expressions involving time zone names and DST
  - `timezone/timerange.json`: time range expressions involving time zone names and DST
  - `timezone/apply.json`: applying operations with time zone names and DST

## Schema

Each JSON file is an array of test case objects.

Parsing example:

```json
{
  "id": "ts-now-minus-1d-slash-d-plus-16h30m",
  "section": "Standalone Timestamp (Calendar Units, Truncation, and Time Setting)",
  "input": "now-1d/D+16h30m",
  "type": "timestamp",
  "context": "now=2026-11-30T15:20:45.5Z,offset=+00:00",
  "expect": {
    "normalized": "2026-11-29T16:30:00Z"
  },
  "note": "yesterday 16:30"
}
```

Applying operations (`apply`) example:

```json
{
  "id": "apply-plus-1m-clamp",
  "type": "apply",
  "base": "2026-01-31T23:30:00+01:00",
  "input": "+1M",
  "context": "now=2026-11-30T15:20:45.5Z,offset=+01:00",
  "expect": {
    "normalized": "2026-02-28T23:30:00+01:00",
    "resolved_zone": "+01:00"
  },
  "note": "Calendar month addition from base timestamp (base differs from context now)"
}
```

Duration formatting (`format_duration`) example:

```json
{
  "id": "fmt-dur-round-expand-carry-h",
  "input": "59m59.9s",
  "type": "format_duration",
  "options": {
    "rounding_mode": "expand"
  },
  "expect": {
    "formatted": "1h0m"
  },
  "note": "Carry from rounding triggers unit re-selection (60m -> 1h)"
}
```

| Field | Required | Type | Description |
|---|---|---|---|
| `id` | Yes | string (slug) | Globally unique lowercase kebab-case identifier (`[a-z0-9-]+`) across all fixture files. Used for overrides, exclusions, and stable references. |
| `section` | No | string | Heading of the matching example table in the English specification (for example, `Standalone Duration`). When multiple tables share a heading, ` #1`, ` #2`, ... is appended. Omitted for extra cases not in a spec table. |
| `base` | Yes on `apply` (forbidden otherwise) | string | Base timestamp in RFC 3339 format with an explicit offset, used as the anchor in place of `now` for `type: "apply"`. |
| `input` | Yes | string | Input string to parse (for `apply`, an operator-leading expression; for `format_duration`, a duration expression). |
| `type` | Yes | `"timestamp" \| "duration" \| "timerange" \| "auto" \| "apply" \| "format_duration"` | Operation under test. `"auto"` tests [Input Classification](../docs/SPEC.md#input-classification-and-disambiguation); `"apply"` tests [Applying Operations to an Existing Timestamp](../docs/SPEC.md#applying-operations-to-an-existing-timestamp); `"format_duration"` tests [Duration Formatting](../docs/SPEC.md#duration-formatting). |
| `context` | Yes, except `duration` and `format_duration` | string | [Context String](../docs/SPEC.md#6-context-string) used as the evaluation basis. |
| `options` | Optional (`format_duration` only) | object | Formatting options in snake_case: `max_units`, `max_unit`, `min_unit`, `digits`, `pad_units`, `pad_first_unit` (`"0"` or `" "`), `pad_digits`, `rounding_mode`. Omitted keys use spec defaults. |
| `expect` | Yes | object | Expected outcome. Parsing and `apply` cases have exactly one of `normalized` or `error`; `format_duration` cases have exactly one of `formatted` or `error`. |
| `expect.type` | Yes on successful `auto` | `"timestamp" \| "duration" \| "timerange"` | Auto-detected value kind. |
| `expect.normalized` | Yes on successful parse / `apply` | string | Exact decimal [normalized](../docs/SPEC.md#normalization) output. |
| `expect.normalized_ns` | No | string | Expected output for ns-precision integer implementations ([Numeric Types and Precision](../docs/SPEC.md#numeric-types-and-precision)) when it differs from `normalized`. Shared across Go, Rust, TS Temporal, etc. |
| `expect.resolved_zone` | No (successful `timestamp`, `apply`, `timerange` only) | `string \| { since: string \| null, until: string \| null }` | Expected [resolved offset](../docs/SPEC.md#resolved-offset) (or [resolved time zone](../docs/SPEC-timezone.md#resolved-time-zone) in the time zone edition). For `timestamp` and `apply`, a canonical offset string (`"Z"`, `"+01:00"`, `"+09:18:59"`) or IANA time zone name (`"Europe/Berlin"`). For `timerange`, an object `{ "since": ..., "until": ... }` where unbounded endpoints are `null`. |
| `expect.formatted` | Yes on successful `format_duration` | string | Exact decimal display-formatted string. |
| `expect.formatted_ns` | No | string | Expected display-formatted string for ns-precision integer implementations when it differs from `formatted`. |
| `expect.error` | Yes on failure | `string \| string[]` | Expected [error classification](../docs/SPEC.md#7-error-classifications) (or `"invalid_option"` for `format_duration` option errors). When multiple error kinds apply, an array of 2+ kinds (`["syntax", "invalid_datetime"]`) may be specified; returning any listed kind passes. |
| `note` | No | string | Brief description of what the case tests. |

## Consumption and Local Customization

Supported value ranges, precision, and option representations depend on each language's idiomatic types. Recommended practices for implementation repositories:

- **Keep the copied spec fixtures unmodified**: Store the verbatim copy from this repository in a dedicated directory (for example, `testdata/timeform/`) so CI can verify exact correspondence with a pinned spec commit.
- **Place additions, overrides, and exclusions separately**: Keep implementation-specific cases (such as type-specific `out_of_range` bounds or language-specific API option checks) and any overrides/exclusions in a separate directory (for example, `testdata/local/`), referencing spec fixtures by `id`.
- **Always document the reason for overrides/exclusions**: Require an explicit reason for every override or skip so genuine spec bugs are never silently hidden.
- **Precision-based expectations**: `normalized_ns` and `formatted_ns` represent a shared implementation property (integer nanosecond precision) rather than a per-language override, and are shared directly across all integer-ns implementations.

## Validation

Run from the repository root to check JSON schemas, global `id` uniqueness, duplicate inputs, and 1-to-1 parity with both the English and Japanese spec tables:

```sh
bun install --frozen-lockfile
bun scripts/lint-fixtures.ts
```
