# US-COLUMN-06 — Find records by a checked JSON value

As an application developer, I want to find records by the JSON values they store so that I can select the right rows and still validate the returned values during model hydration.

**Status:** Current.
**Access:** Developer who controls a Lucid model with a checked JSON column and knows its database storage type.
**Entry:** Use Lucid's `Model.query().where(column, binding)`. Choose the comparison and binding for the database column type.
**Documentation:** [Query checked JSON columns](../docs/recipes/query-json-columns.md) and [storage and query boundaries](../docs/guide/getting-started.md#storage-and-query-boundaries).
**Source:** [Checked JSON hooks](../src/json_column.ts).
**Coverage:** [Text scalar lookup, find-or-create and builder writes](../tests/fixtures/release_consumer/model.ts#L164-L186), [native JSON constraints](../tests/database.spec.ts#L198-L216) and [JSONB lookup with a projection and normalization refusal](../tests/database.spec.ts#L295-L325).

## Acceptance criteria

- For a scalar or an array of scalars stored as text, bind the same JSON text that the column hook writes. The stored text for the string `queued` includes the JSON quotes, so compare with `JSON.stringify('queued')`.
- Text object equality depends on its encoding, including key order. Select candidates with another indexed column and filter their checked values in host code, or use PostgreSQL `jsonb` for structural equality. PostgreSQL `json` has no equality operator. Bind a `jsonb` array as `JSON.stringify(value)` so `pg` sends JSON rather than a PostgreSQL array. For native JSON, apply the [database constraint and representation requirements](../docs/guide/getting-started.md#storage-and-query-boundaries).
- Awaiting the model query returns an empty list when nothing matches. For matching rows, Lucid calls `consume` for each checked column it recognizes in the result. A malformed stored string or a decoded value that fails the predicate rejects the query with `errors.E_INVALID_PERSISTED_JSON`. A throwing predicate rejects it with the original error. A projection that omits a column leaves that column unchecked. Raw and `.pojo()` queries return values without model hydration.
- Keep checked JSON out of `searchPayload` in `firstOrNew`, `firstOrCreate` and `updateOrCreate`. Use a key such as a slug and put checked JSON in the separate save or update payload, since Lucid reuses search inputs to build missing models. Leave checked JSON out of `uniqueKeys` in `fetchOrNewUpMany`, `fetchOrCreateMany` and `updateOrCreateMany`, which bind the original values and can miss the stored text or bind a PostgreSQL array.
- A query-builder update bypasses the package's `prepare` hook. Use a model write when the value needs the checks described in [US-COLUMN-01](US-COLUMN-01-store-checked-json.md).

## User flow

```mermaid
flowchart TD
    A["Developer chooses an equality search for a checked JSON column"] --> B{"Column storage?"}
    B -->|Text scalar or scalar array| C["Bind the stored JSON encoding"]
    B -->|Text object| K["Select candidates by another indexed column"]
    B -->|PostgreSQL jsonb| D["Use database structural equality and encode array bindings as JSON"]
    B -->|PostgreSQL json| E["Choose a different lookup key or storage type for equality"]
    C --> Q["Query with model hydration"]
    D --> Q
    K --> Q
    Q -->|No matches| V["Use the empty result"]
    Q -->|Included values accepted| R["Use hydrated records and filter object candidates if needed"]
    Q -->|Stored value rejected| F["Handle the hydration error and investigate stored data"]
    Q -->|Query fails before hydration| Y["Check the column type, operator, binding or database error"]
```

## Code flow

Scope: the awaited model query, through Lucid's hydration handoff to the package. The [JSON storage flow](US-COLUMN-01-store-checked-json.md#code-flow) traces `consume` after that handoff.

```mermaid
flowchart TD
    A["Host builds and awaits Model.query().where(column, binding)"] --> B["Lucid execQuery uses QueryRunner to execute the database comparison"]
    B -->|Query fails| Y["Propagate the query error"]
    B -->|Plain results via pojo| P["Return adapter rows without model hydration"]
    B -->|Model results, no matches| H["Return an empty array"]
    B -->|Matching model rows| C["Lucid calls $createFromAdapterResult and $consumeAdapterResult"]
    C -->|Checked column omitted or unrecognized| D["Skip its hook and continue hydration"]
    C -->|Recognized checked column| E["Call CheckedJsonColumn.consume(value, attribute, model)"]
    E -->|Returns| F["Set the returned value on the model"]
    E -->|Throws| G["Reject the query with the hook exception"]
    D --> R["Return models when hydration and query processing succeed"]
    F --> R
```

**Code references:** [Lucid call sites](REFERENCE.md#shared-source-map), [hydration hook](../src/json_column.ts#L228), [stored JSON exception](../src/errors.ts#L4), [model query fixture](../tests/fixtures/release_consumer/model.ts#L164-L186), [PostgreSQL projection fixture](../tests/database.spec.ts#L295-L325).
