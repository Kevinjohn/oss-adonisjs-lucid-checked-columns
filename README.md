# @kevinjohn/adonisjs-lucid-checked-columns

[![checks](https://github.com/Kevinjohn/oss-adonisjs-lucid-checked-columns/actions/workflows/checks.yml/badge.svg?branch=main)](https://github.com/Kevinjohn/oss-adonisjs-lucid-checked-columns/actions/workflows/checks.yml)
[![Node.js 24+](https://img.shields.io/badge/node-%3E%3D24-339933)](package.json)
[![AdonisJS 7](https://img.shields.io/badge/AdonisJS-7-5a45ff)](https://adonisjs.com)

> Pre-release. Installed from GitHub releases; not on npm.

Checked JSON, ISO date and ISO timestamp columns for AdonisJS Lucid models. Each helper returns
`prepare`/`consume` options for Lucid's `@column` decorator that refuse an invalid value in both
directions, so a corrupt row fails loudly when it is read instead of reaching the application.

## Install

Releases are GitHub release tarballs; the package is not on the npm registry.

```sh
pnpm add https://github.com/Kevinjohn/oss-adonisjs-lucid-checked-columns/releases/download/v0.5.0/kevinjohn-adonisjs-lucid-checked-columns-0.5.0.tgz
```

There is no provider and nothing to configure.

## Use

```ts
import { BaseModel, column } from '@adonisjs/lucid/orm'
import {
  isArrayOf,
  isBoolean,
  isOneOf,
  isoDateColumn,
  isoTimestampColumn,
  jsonColumn,
} from '@kevinjohn/adonisjs-lucid-checked-columns'

export default class Hero extends BaseModel {
  static table = 'heroes'

  @column({ isPrimary: true })
  declare id: number

  @column(jsonColumn('heroes', 'active', isBoolean))
  declare active: boolean

  @column(jsonColumn('heroes', 'teams', isArrayOf(isOneOf(['Justice League', 'Titans'] as const))))
  declare teams: ('Justice League' | 'Titans')[]

  @column(isoDateColumn('heroes', 'first_appeared_on'))
  declare firstAppearedOn: string | null

  @column(isoTimestampColumn('heroes', 'created_at'))
  declare createdAt: string
}
```

The `table` and `column` arguments identify the column on exceptions and in their diagnostic messages.

## API

| Export                                      | Behaviour                                                                                                                                                                                               |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `jsonColumn(table, column, acceptsValue)`   | Writes `JSON.stringify(value)`; reads with `JSON.parse` when the driver returns text. `null` passes through. The value must pass the type predicate `acceptsValue` both ways.                           |
| `isBoolean`                                 | Type predicate: `true` or `false`.                                                                                                                                                                      |
| `isOneOf(values)`                           | Snapshots the listed strings and numbers in a `Set` and returns a reusable membership type predicate.                                                                                                   |
| `isArrayOf(acceptsValue)`                   | Captures the element type predicate and returns a reusable type predicate for dense arrays whose elements all pass `acceptsValue`.                                                                      |
| `isJsonColumn(options)`                     | Whether a column was declared with `jsonColumn`. Pass `Model.$getColumn(name)`; use it to find the JSON columns when writing rows outside the model.                                                    |
| `isoDateColumn(table, column)`              | Keeps a real calendar date written `YYYY-MM-DD` in years `0001`–`9999` unchanged; refuses anything else. `null` passes through.                                                                         |
| `isoTimestampColumn(table, column)`         | Keeps a UTC instant exactly as `Date#toISOString()` writes it (three millisecond digits, trailing `Z`), including its signed six-digit extended-year form outside `0000`–`9999`; refuses anything else. |
| `isIsoDate(value)`, `isIsoTimestamp(value)` | The predicates the two ISO helpers use.                                                                                                                                                                 |

`jsonColumn` stores JSON text, so use a text column for this representation. On read, every string
is parsed as JSON before validation. A decoded native scalar string is ambiguous with encoded JSON
text: for example, the string `true` parses as the boolean `true`, while `red` is not valid JSON.
Decoded scalar strings from native JSON columns are not a supported representation; the helper does
not fall back to treating unparseable text as a decoded string. This documents the helper's value
contract. Release CI additionally installs the packed package into a Lucid SQLite consumer and
checks real saves and hydration using text columns; no equivalent test claim is made for other drivers.

On write, the value and its JSON encoding are both checked. The encoded text passes read-side
validation under unchanged host validation rules; the read side continues to validate each value.

`isOneOf` and `isArrayOf` are predicate factories exported from the package root. Each returns a
`JsonTypePredicate` that you can call directly, compose with another factory or pass to `jsonColumn`.
You can also supply your own type predicate with the signature `(value: unknown) => value is T`.

### Typed JSON objects

Write a small type predicate for a structured object and pass it to `jsonColumn`:

```ts
interface HeroBadge {
  label: string
  tier: 'gold' | 'silver'
}

function isHeroBadge(value: unknown): value is HeroBadge {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  return (
    typeof record.label === 'string' &&
    (record.tier === 'gold' || record.tier === 'silver') &&
    Object.keys(record).length === 2
  )
}

@column(jsonColumn('heroes', 'badge', isHeroBadge))
declare badge: HeroBadge | null
```

`isoDateColumn<T>` and `isoTimestampColumn<T>` accept a host string type for the property.
The generic is a compile-time assertion: the helpers still check canonical ISO syntax, but cannot
prove additional rules encoded in a host subtype. For example, the host must check a business cutoff
before assigning a branded type:

```ts
type PostLaunchDate = string & { readonly __brand: 'PostLaunchDate' }

@column(isoDateColumn<PostLaunchDate>('heroes', 'launched_on'))
declare launchedOn: PostLaunchDate
```

`isoDateColumn` checks that the value is a real `YYYY-MM-DD` date; it does not check that it is after
the host's launch date. The shown declaration asserts that host-specific cutoff; it does not enforce
it. Host code must enforce any stronger rule on values before writing and after reading them.
The ISO predicates narrow successful values to distinct validated string types. For `isOneOf`,
readonly tuples of exact literals infer their listed values. Keep these tuples unchanged, including
through mutable aliases. The type predicate captures membership at creation. Create a new type
predicate after changing a mutable allowlist. Mutable tuples, dynamic arrays and tuples with widened,
pattern-typed, or union-typed elements preserve their element type in the false branch.
The same applies when the allowlist type is a union of different tuples.
Their validated value type is distinct, so validate a value before passing it to a column typed
from such an allowlist.

`isArrayOf` narrows successful values to a validated dense array. A rejected value may still be
an array, for example if it has holes. JSON column preparation accepts ordinary arrays and checks
their elements and density at runtime.

Both the root and the `@kevinjohn/adonisjs-lucid-checked-columns/types` entry expose
`JsonTypePredicate`, `JsonColumnOptions`, `IsoColumnOptions`, `IsoDate` and `IsoTimestamp` with the
same type identities (the `/types` entry was added in v0.3.0; `JsonTypePredicate` was named
`JsonValidator` through v0.4.0). The `/types` entry also resolves at runtime, so both
`import type { JsonTypePredicate }` and the inline `import { type JsonTypePredicate }` form load under
`verbatimModuleSyntax` and Node's type stripping. The branded ISO types describe values narrowed by
their respective predicates.

## Errors

When a Lucid model save or hydration fails storage validation, the column hook throws an AdonisJS
exception with a stable `code`, status `500`, and `table` and `column` fields. The application
decides how to report the exception and what response to send. A supplied type predicate's own
errors propagate unchanged.

| Export on `errors`              | When the hook throws                                                                                                                                    | Diagnostic                                          |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| `E_INVALID_PERSISTED_JSON`      | Stored text is malformed or the decoded value fails the predicate during hydration. The exception omits the parser cause and the stored content.        | `Invalid persisted JSON in <table>.<column>`        |
| `E_INVALID_JSON_COLUMN_VALUE`   | A value or its JSON encoding fails the predicate during preparation. Encoding can change the value's shape, for example when `toJSON` replaces a value. | `Invalid persisted JSON in <table>.<column>`        |
| `E_UNDEFINED_JSON_COLUMN_VALUE` | An accepted value, such as a function, has no JSON encoding.                                                                                            | `Cannot persist undefined JSON in <table>.<column>` |
| `E_JSON_COLUMN_ENCODING`        | Encoding throws, for example for a cycle or a `BigInt`. The original error is available as `cause`.                                                     | `Cannot encode JSON in <table>.<column>`            |
| `E_INVALID_ISO_COLUMN_VALUE`    | A value fails the ISO format check on a read or write. The exception's `kind` is `date` or `timestamp`.                                                 | `Invalid persisted <kind> in <table>.<column>`      |

```ts
import { errors } from '@kevinjohn/adonisjs-lucid-checked-columns'

function isInvalidReadingItemLabels(error: unknown): boolean {
  return (
    error instanceof errors.E_INVALID_PERSISTED_JSON &&
    error.table === 'reading_items' &&
    error.column === 'labels'
  )
}
```

## Supported versions

Requires Node 24 or later, `@adonisjs/core` 7, and `@adonisjs/lucid` 22.

## Limits

- The helpers validate; they never repair or convert. A `Date`, a Luxon `DateTime` or an instant
  with an offset is refused by the ISO helpers.
- Lucid runs `prepare` and `consume` for model reads and writes only. Query-builder writes bypass
  them.
- Lucid's dirty tracking can miss a changed top-level JSON object when that object has its own
  `isDirty: false` property. A model save can then skip the update before `prepare` runs. Avoid
  that property name for top-level object values when using model saves; arbitrary object keys
  require a fix in Lucid's dirty tracking.

## Development

```sh
pnpm install
pnpm format:check
pnpm typecheck
pnpm test
pnpm build
```

`pnpm check:changed [--static] [base]` selects checks for files changed since `base` (default
`origin/main`). It formats changed files, runs lint and typecheck for relevant inputs, and runs
changed specs only when every changed path is a present spec; otherwise it selects the full test
suite. It builds when a changed path is outside `tests/`, `.github/`, root-level Markdown, and
Markdown in `user-stories/`. Formatter configuration,
`package.json`, and `pnpm-lock.yaml` changes select the full format check. `--static` skips the full
suite and build while still running specs changed in the diff.

The release gate installs its packed candidate in a scratch Lucid SQLite consumer and checks the
public declarations and a real model save and read. To run that check against a local candidate:

```sh
pnpm build
pnpm pack --pack-destination tmp/release
bash bin/release_consumer_smoke.sh tmp/release/*.tgz
```

## License

MIT

## Releasing

To release, merge the version and changelog update to `main`, then run the **release** workflow
from `main` in GitHub Actions. It waits for the main **checks** run for that commit and requires
all its check jobs to succeed before building and checking the release archive.
