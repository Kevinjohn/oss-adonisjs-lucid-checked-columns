# Getting started

This package validates a Lucid model property before persistence and after hydration. JSON text and
ISO text columns are the default. PostgreSQL `json` and `jsonb` columns need a database constraint
on the accepted top-level types and a predicate that accepts the database's returned representation.

## Requirements and installation

Use Node.js 24.11.1 or newer, AdonisJS core 7, and Lucid 22. Install release 0.7.7 from its versioned
tarball:

```sh
pnpm add https://github.com/Kevinjohn/oss-adonisjs-lucid-checked-columns/releases/download/v0.7.7/kevinjohn-adonisjs-lucid-checked-columns-0.7.7.tgz
```

The package is pre-release and is not published to npm. Apply its options to a Lucid model column.
Set up the host schema using the [storage requirements](#storage-and-query-boundaries) below.

## Add checked columns

Choose `jsonColumn` for a JSON text column, `isoDateColumn` for a `YYYY-MM-DD` text column,
`isoTimestampColumn` for a UTC `Date#toISOString()` text column, or `booleanColumn` for a
`table.boolean(...)` column. Add the returned options to the
Lucid `@column` decorator:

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

  @column(isoDateColumn('heroes', 'first_appeared_on'))
  declare firstAppearedOn: string | null

  @column(isoTimestampColumn('heroes', 'created_at'))
  declare createdAt: string

  @column(booleanColumn('heroes', 'is_retired'))
  declare isRetired: boolean | null
}
```

For JSON, pass a type predicate such as `isBoolean`, `isOneOf`, or `isArrayOf`, or define one for the
application's structure. Predicates receive unknown values and narrow them to the intended type.
`isArrayOf` rejects sparse arrays. `null` passes through each helper; `undefined` is not a nullable
value.

For ISO dates, `isIsoDate` accepts only real calendar dates in four-digit years `0001` through
`9999`. For timestamps, `isIsoTimestamp` accepts strings that round-trip exactly through
`Date#toISOString()`, including three millisecond digits and a trailing `Z`.

`booleanColumn` writes only `true`, `false` or `null`. On reads it also accepts the numbers `0` and
`1`, which SQLite returns, and gives the model a boolean. PostgreSQL returns booleans.

## Validation and errors

Lucid calls `prepare` while saving a model and `consume` while hydrating one. Both directions
validate; the helpers refuse malformed persisted JSON, values outside the predicate, and
noncanonical ISO strings. They do not coerce refused values. Exceptions include the table and column
for internal diagnostics. `E_INVALID_ISO_COLUMN_VALUE` and `E_INVALID_BOOLEAN_COLUMN_VALUE` also
report whether the rejected value came from a write or a read. `E_JSON_COLUMN_ENCODING` retains the
original encoding exception as its `cause`; that cause may contain sensitive values. Keep messages,
names, causes, and stack traces out of public responses, and redact them before sending diagnostics
to external systems.

## Storage and query boundaries

- Store JSON as text when its top-level value can be a string or validation depends on key order.
  PostgreSQL decodes native `json` and `jsonb` before the hook runs, so a JSON string can be
  mistaken for JSON text and JSON `null` is indistinguishable from allowed SQL `NULL`. For an
  array-only predicate, constrain the database column to arrays while allowing SQL `NULL`:

  ```sql
  ALTER TABLE readings
    ADD CONSTRAINT readings_flags_array
    CHECK (stored_flags IS NULL OR jsonb_typeof(stored_flags) = 'array');
  ```

  Use `json_typeof` for a `json` column. A native column constraint must match the top-level types
  accepted by the predicate. A constraint can allow multiple supported types. The predicate must
  accept the returned representation, including any object key reordering by `jsonb`.

- Store ISO values in text columns. A native date or timestamp adapter result such as a JavaScript
  `Date` is refused; values are not converted.
- Create a checked boolean column with `table.boolean(...)`. Strings such as `'true'` and `'0'` are
  refused, so a text column fails every non-null read. So are the `0n` and `1n` that
  `better-sqlite3` returns when `safeIntegers` is on.
- Query-builder writes such as `Model.query().update()` bypass model `prepare` hooks. Route writes
  through model saves when validation is required.
- Query predicates follow the database column type: text columns compare stored encodings,
  PostgreSQL `json` has no equality operator, and PostgreSQL `jsonb` compares values structurally.
  For text columns, compare a JSON scalar or array of scalars with `JSON.stringify(value)`; text
  equality for objects is unstable because property order changes the encoding. Encode JSONB array
  query parameters with `JSON.stringify` so `pg` binds JSON instead of a PostgreSQL array:

  ```ts
  await Reading.query().where('stored_flags', JSON.stringify([true, false]))
  ```

- Keep checked JSON columns out of the search payload for `firstOrCreate`, `firstOrNew`, and
  `updateOrCreate`. Lucid reuses that search payload for an insert, so select with ordinary columns
  and put the checked value in the model save payload.
- Keep checked JSON columns out of the `uniqueKeys` for `fetchOrCreateMany`, `fetchOrNewUpMany`, and
  `updateOrCreateMany`. These methods query with the original value, which can miss stored text or
  fail to bind a JSONB array.
- A rejected stored value causes any query hydrating that row to fail, including a preload. Widen a
  predicate and deploy the wider reader everywhere before writing newly accepted values. A rollback
  past that reader requires migrating or checking those rows first.
- Lucid dirty tracking can miss a change to a top-level JSON object whose own `isDirty` property is
  `false`. Do not use that property on such objects.

The hooks parse and serialize JSON synchronously and set no size limit. Bound untrusted input before a
model write and bound stored JSON at the database or ingestion boundary so hydration stays bounded.
See the [API overview](../reference/api-overview.md) for exported contracts and error classes.
