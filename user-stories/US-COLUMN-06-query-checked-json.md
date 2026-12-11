# US-COLUMN-06 — Find records by a checked JSON value

As an application developer, I want to find records by the JSON values they store so that I can select the right rows and still validate the returned values during model hydration.

**Status:** Current.
**Access:** Developer who controls a Lucid model with a checked JSON column and knows its database storage type.
**Entry:** Use `Model.query().where(column, JSON.stringify(value))` for text-backed JSON scalars or scalar arrays. Choose the storage and the corresponding comparison before adding the predicate.
**Documentation:** [Query checked JSON columns](../docs/recipes/query-json-columns.md) and [storage and query boundaries](../docs/guide/getting-started.md#storage-and-query-boundaries).
**Source:** [Checked JSON hooks](../src/json_column.ts).
**Coverage:** [Text scalar lookup and find-or-create search keys](../tests/fixtures/release_consumer/model.ts#L164-L176) and [PostgreSQL JSONB binding and hydration](../tests/database.spec.ts#L295).

## Acceptance criteria

- For text-backed JSON, Lucid sends the query binding to the database. Bind the same JSON text that the column hook writes. For example, the stored text for the string `queued` includes the JSON quotes, so compare with `JSON.stringify('queued')`.
- Text object equality depends on its encoding, including key order. Use another indexed column to select candidates and filter validated values in host code, or use PostgreSQL `jsonb` when structural equality is required. PostgreSQL `json` has no equality operator. For a `jsonb` array equality comparison, bind JSON-encoded text so `pg` treats the value as JSON.
- When a matched row includes the checked column, Lucid calls `consume`. A malformed stored string or decoded value that fails the predicate raises `errors.E_INVALID_PERSISTED_JSON`. With native `jsonb`, choose a predicate that accepts the database representation, including any object key reordering. A projection that omits the column leaves no value for that hook to validate.
- For find-or-create or update-or-create, use an ordinary value such as a slug as the search key and put checked JSON in the separate save payload. Leave checked JSON out of the `uniqueKeys` for the corresponding `*Many` helpers.
- A query-builder update bypasses the package's `prepare` hook. Use a model write when the value needs the checks described in [US-COLUMN-01](US-COLUMN-01-store-checked-json.md).

## User flow

```mermaid
flowchart TD
    A["Developer chooses an equality search for a checked JSON column"] --> B{"Column storage?"}
    B -->|Text| C["Bind JSON-encoded scalar or array, or choose another lookup key for objects"]
    B -->|PostgreSQL jsonb| D["Use database structural equality and encode array bindings as JSON"]
    B -->|PostgreSQL json| E["Choose a different lookup key or storage type for equality"]
    C --> Q["Read matching records through the Lucid model"]
    D --> Q
    Q -->|No matches| V["Use the empty result"]
    Q -->|Stored values accepted| R["Use the hydrated records"]
    Q -->|Stored value rejected| F["Handle the hydration error and investigate stored data"]
```

## Code flow

The host constructs the predicate. Lucid and the database adapter own matching and row conversion. The package handles the returned column value during model hydration.

```mermaid
flowchart TD
    A["Host builds Model.query().where(column, binding)"] --> B["Lucid sends predicate and binding to the database"]
    B --> C["Database applies its comparison operator and returns matches"]
    C -->|No matches| H["Return an empty result"]
    C -->|Column omitted| D["No package hook for that column"]
    C -->|Column present| E["Lucid calls CheckedJsonColumn.consume with the adapter value"]
    E -->|null or predicate accepts parsed value| F["Return the value to Lucid"]
    E -->|Malformed stored text or predicate rejects| G["Throw E_INVALID_PERSISTED_JSON"]
    E -->|Host predicate throws| J["Propagate the original exception"]
```

**Code references:** [Hydration hook](../src/json_column.ts#L228), [JSON storage flow](US-COLUMN-01-store-checked-json.md#code-flow), [stored JSON error](../src/errors.ts).
