# Query checked JSON columns

Checked JSON hooks validate model saves and hydration. A query builder read still uses the
database's comparison rules for the column type. For JSON stored as text, compare a scalar or array
with the exact JSON encoding written by `jsonColumn`:

```ts
import Reading from '#models/reading'

const queued = await Reading.query().where('state', JSON.stringify('queued'))
const matchingFlags = await Reading.query().where('flags', JSON.stringify([true, false]))
```

The scalar lookup is exercised in the [packed consumer test](../../tests/fixtures/release_consumer/model.ts#L164-L170).
The model's predicate still validates each matched value during hydration. A malformed stored value
or a value rejected by the predicate fails the query when Lucid hydrates that row.

For text-backed JSON objects, equality depends on property order, so query an ordinary indexed column
and filter the validated object in application code, or store the value in PostgreSQL `jsonb` when
structural equality is required. PostgreSQL `json` has no equality operator. For a `jsonb` array,
continue binding `JSON.stringify(value)` so `pg` sends JSON rather than a PostgreSQL array. A native
PostgreSQL JSON column also needs a database constraint when its accepted top-level values must be
restricted; see [storage and query boundaries](../guide/getting-started.md#storage-and-query-boundaries).

Query-builder writes such as `Reading.query().update(...)` bypass `prepare`. Use a model save when
the write needs the checked column's validation.
