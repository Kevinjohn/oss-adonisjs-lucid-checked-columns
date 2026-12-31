# Lucid Checked Columns for AdonisJS

[![checks](https://github.com/Kevinjohn/oss-adonisjs-lucid-checked-columns/actions/workflows/checks.yml/badge.svg?branch=main)](https://github.com/Kevinjohn/oss-adonisjs-lucid-checked-columns/actions/workflows/checks.yml)
[![coverage](https://codecov.io/gh/Kevinjohn/oss-adonisjs-lucid-checked-columns/branch/main/graph/badge.svg)](https://app.codecov.io/gh/Kevinjohn/oss-adonisjs-lucid-checked-columns)
[![Node.js 24.11.1+](https://img.shields.io/badge/node-%3E%3D24.11.1-339933)](package.json)
[![AdonisJS 7](https://img.shields.io/badge/AdonisJS-7-5a45ff)](https://adonisjs.com)

> Pre-release (`0.8.1`). Installed from GitHub releases; not published to npm.

[Searchable documentation](https://kevinjohn.github.io/oss-adonisjs-lucid-checked-columns/) ·
[Documentation on GitHub](https://github.com/Kevinjohn/oss-adonisjs-lucid-checked-columns/blob/main/docs/README.md)

Bidirectional runtime validation for AdonisJS 7 Lucid model columns:

- JSON columns (with composable TypeScript type predicates)
- ISO dates (`YYYY-MM-DD`)
- UTC ISO timestamps (`Date#toISOString()` format)
- Booleans stored as `0`/`1` (SQLite) or `true`/`false` (PostgreSQL)

TypeScript types on a Lucid `@column` property disappear at runtime. If a migration, script or
broken write puts malformed JSON, a wrong enum value or a non-canonical date string into a text
column, Lucid happily hydrates it and hands bad data to your app. These helpers return
`prepare`/`consume` options for `@column` that validate both writes and reads — failing loudly with
the exact `table` and `column` name instead of letting corrupt rows slip through.

## Why use it

- **Checks both directions.** Validates on `prepare` (save) and `consume` (hydrate) using your own
  TypeScript type predicate.
- **Direct model setup.** Register the options on your Lucid column. The host owns the schema,
  including the [constraints for native PostgreSQL JSON](#postgresql).
- **Composable predicates.** Includes `isBoolean`, `isOneOf`, `isArrayOf`, `isIsoDate` and
  `isIsoTimestamp`, or pass any `(value: unknown) => value is T` predicate for structured objects.
- **Strict parsing.** Date and timestamp helpers require canonical strings, and JSON columns
  reject unparseable JSON. Use `isArrayOf` when the column should reject sparse arrays.
- **Structured exceptions.** Throws AdonisJS exceptions (`status: 500`) carrying `code`, `table` and
  `column` for internal diagnostics.

## Install

Requires Node.js 24.11.1+, `@adonisjs/core ^7.0.0` and `@adonisjs/lucid ^22.0.0`
([0.8.1 release notes](https://github.com/Kevinjohn/oss-adonisjs-lucid-checked-columns/releases/tag/v0.8.1)):

```sh
pnpm add https://github.com/Kevinjohn/oss-adonisjs-lucid-checked-columns/releases/download/v0.8.1/kevinjohn-adonisjs-lucid-checked-columns-0.8.1.tgz
```

## Use

```ts
import { BaseModel, column } from '@adonisjs/lucid/orm'
import {
  booleanColumn,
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

  @column(isoDateColumn('heroes', 'first_appeared_on')) // text column
  declare firstAppearedOn: string | null

  @column(isoTimestampColumn('heroes', 'created_at')) // text column
  declare createdAt: string

  @column(booleanColumn('heroes', 'is_retired')) // boolean column
  declare isRetired: boolean | null
}
```

## API

| Export                                            | Purpose                                                                      |
| ------------------------------------------------- | ---------------------------------------------------------------------------- |
| `jsonColumn(table, column, predicate)`            | Validates JSON in both directions and passes through SQL `NULL`              |
| `isoDateColumn(table, column)`                    | Enforces canonical calendar dates (`YYYY-MM-DD`, years `0001`–`9999`)        |
| `isoTimestampColumn(table, column)`               | Enforces `Date#toISOString()` UTC format (3 ms digits, trailing `Z`)         |
| `booleanColumn(table, column)`                    | Writes booleans; reads booleans or the numbers `0` and `1` as booleans       |
| `isBoolean`, `isOneOf(values)`, `isArrayOf(pred)` | Composable JSON type predicates (plus `isIsoDate`, `isIsoTimestamp`)         |
| `isJsonColumn(options)`                           | Checks for the JSON-column marker in options (pass `Model.$getColumn(name)`) |

Use a custom JSON predicate for validation beyond the built-in
predicates. The ISO helpers check the date or timestamp format, so apply any stronger date or
timestamp policy in your application.

## Errors

Exceptions exported on `errors`: `E_INVALID_PERSISTED_JSON`, `E_INVALID_JSON_COLUMN_VALUE`,
`E_UNDEFINED_JSON_COLUMN_VALUE`, `E_JSON_COLUMN_ENCODING`, `E_INVALID_ISO_COLUMN_VALUE`,
`E_INVALID_BOOLEAN_COLUMN_VALUE`. Types are also exported from
`@kevinjohn/adonisjs-lucid-checked-columns/types`.

Exception messages identify the table and column and say whether a write or a stored value was
refused; `E_INVALID_ISO_COLUMN_VALUE` and `E_INVALID_BOOLEAN_COLUMN_VALUE` also carry `direction`
(`'write'` or `'read'`). When `JSON.stringify` throws, `E_JSON_COLUMN_ENCODING` keeps the original
exception as its `cause`. That cause can contain sensitive data, for example when
application-defined `toJSON` code throws. On reads, `E_INVALID_PERSISTED_JSON` omits the parser
error because it can quote stored data.

In your application's error handler, map these exceptions to a generic public error. Keep table and
column names, exception messages, stack traces and causes internal. Redact sensitive details before
sending diagnostics to logs or error monitoring.

## PostgreSQL

Use `table.text(...)` when the checked JSON value can be a string or when validation depends on
object key order. Use PostgreSQL `table.json(...)` or `table.jsonb(...)` with a constraint that
admits exactly the predicate's accepted non-string top-level types. The predicate must accept the
value returned after database normalization. For example, `jsonb` can reorder object keys and
rejects strings containing U+0000, including nested strings.
The `pg` driver decodes native JSON before
Lucid runs the predicate: a JSON string can look like JSON text to the hook, and JSON `null` looks
like SQL `NULL` (which the hook allows). For an array-only predicate, constrain the column in the
database; SQL `NULL` remains allowed:

```sql
-- Use json_typeof for a json column, or jsonb_typeof for jsonb.
ALTER TABLE readings
  ADD CONSTRAINT readings_flags_array
  CHECK (stored_flags IS NULL OR jsonb_typeof(stored_flags) = 'array');
```

Use a type constraint that matches the predicate's accepted top-level JSON types. It rejects JSON
strings and JSON `null` for this array column while allowing SQL `NULL`. Text storage remains the
fallback when the database cannot enforce the accepted top-level types.

Use `table.text(...)` for `isoDateColumn` and `isoTimestampColumn`. With their default parsers,
`pg` returns JavaScript `Date` objects for native `DATE`, `TIMESTAMP` and `TIMESTAMPTZ`.
For a model that must keep native storage, configure application-owned `pg` type parsers
or wrap the helper's `consume` hook at the model boundary. Pass the original attribute and model
through and supply the canonical string the helper validates. Use `YYYY-MM-DD` for a calendar
date and `YYYY-MM-DDTHH:mm:ss.sssZ` for a timestamp. Preserve the calendar day and define a
time zone explicitly for timestamps stored without one.

## Limits

- **Text columns for ISO values.** `isoDateColumn` and `isoTimestampColumn` need the adapter to
  return `null` or the identical canonical string, so store them in a text column
  (`table.text(...)`). A native date or timestamp column whose driver returns a `Date` fails every
  read; values are refused, not converted.
- **Boolean columns for booleans.** Create the column with `table.boolean(...)`. `booleanColumn`
  refuses strings such as `'true'` and `'0'`, so a text column fails every non-null read. It
  also refuses the `0n` and `1n` that `better-sqlite3` returns when `safeIntegers` is on.
- **Widening a JSON predicate.** One stored value the predicate rejects fails every query that
  hydrates its row, preloads included. Deploy the wider reader everywhere before writing new
  values. Once they are stored, the oldest safe rollback target is the wider reader; rolling back
  further first needs those rows migrated or checked against the old predicate.
- **Application-defined size limits.** The hooks parse and serialise JSON synchronously and impose
  no size limits. Bound untrusted input before a model write reaches `prepare`, for example with
  request body limits and field length or collection size validation. Enforce a stored JSON byte
  limit at the database or ingestion boundary so reads stay bounded before `consume` parses the text.
  A type predicate runs after parsing on reads and cannot enforce a pre-parse limit.
- **Model saves and hydration only.** Lucid runs `prepare`/`consume` when a model is saved or
  hydrated; query builder writes, including `Model.query().update()`, bypass them. Query predicates
  follow the database column type: text columns compare the stored encoding, PostgreSQL `json` has
  no equality operator, and PostgreSQL `jsonb` compares JSON values structurally. For text columns,
  bind `JSON.stringify(value)` for a scalar or an array of scalars; key order makes text equality
  unreliable for objects. With `jsonb`, encode an array parameter so `pg` binds JSON instead of a
  PostgreSQL array. For example, `Reading.query().where('stored_flags', JSON.stringify([true, false]))`
  compares the JSON array structurally. Keep a
  checked JSON column out of the search payload of `firstOrCreate`, `firstOrNew` and
  `updateOrCreate`: Lucid reuses that payload for the insert. Search by an ordinary column and put
  the JSON value in the save payload. Keep it out of the `uniqueKeys` of `fetchOrCreateMany`,
  `fetchOrNewUpMany` and `updateOrCreateMany` too. These methods query with the original values and
  can miss stored text or fail to bind values such as JSONB arrays.
- **No `isDirty: false` key on top-level JSON objects.** Lucid's dirty tracking can miss updates to
  a top-level object carrying its own `isDirty: false` property.

## Running database tests

`pnpm test` runs the suite with SQLite. With Docker available, `pnpm test:pg` runs the
same suite against a temporary PostgreSQL 16 container bound to `127.0.0.1`. The managed commands
require a local Docker socket. For concurrent runs, override both the default port `55435` and the
default container name `checked-columns-pg16`, for example `DB_PORT=55445 DB_CONTAINER=columns-pg-alt pnpm test:pg`.
Use `pnpm pg:start` and `pnpm pg:stop` with the same settings to manage a local test server
across runs, and run `DB_CLIENT=pg pnpm test` while it is running. To use your own test server,
set `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD` and `DB_DATABASE` as needed. If an interrupted
run reports an unresolved container, run the printed `pnpm pg:stop --invocation ID` command from
the same checkout. The command targets only that invocation's container. If Docker is still
creating it, retry when the container is visible. An empty lookup does not confirm removal.

## Where to go next

- **Documentation**: [Documentation for main](https://github.com/Kevinjohn/oss-adonisjs-lucid-checked-columns/blob/main/docs/README.md).

- **User stories**: [user-stories/README.md](user-stories/README.md) — source-reviewed validation
  contracts, edge cases and Mermaid diagrams.
- **Runnable examples**: used for checked JSON labels across all four apps in
  [Starter Examples](https://github.com/Kevinjohn/oss-adonisjs-starter-examples).
- **Project files**: [CHANGELOG.md](CHANGELOG.md), [CONTRIBUTING.md](.github/CONTRIBUTING.md),
  [SECURITY.md](.github/SECURITY.md).

## License

[MIT](LICENSE.md)
