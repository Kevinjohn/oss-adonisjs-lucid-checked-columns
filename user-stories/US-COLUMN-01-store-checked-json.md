# US-COLUMN-01 — Store a checked JSON property

As an application developer, I want a model property stored as JSON and checked against a type predicate when it is written and when it is read so that an invalid value is refused when Lucid runs its column hooks and a corrupt row fails hydration instead of reaching the application.

**Status:** Current.
**Access:** Application developer who declares the Lucid model. Applies to model saves and model hydration only.
**Entry:** `@column(jsonColumn(table, column, acceptsValue))` on a Lucid model property, with a type predicate such as `isBoolean`, one returned by `isOneOf(values)` or `isArrayOf(acceptsValue)`, or any host type predicate.
**Documentation:** [Use](../README.md#use), [API](../README.md#api), [Errors](../README.md#errors), [Limits](../README.md#limits).
**Source:** [JSON column](../src/json_column.ts).
**Coverage:** [JSON column tests](../tests/json_column.spec.ts) and [database cases](../tests/database.spec.ts).

## Acceptance criteria

| Input          | Control    | Required/default/conditions                                                                                                                                                                                                                                                                                          |
| -------------- | ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `table`        | Argument 1 | Required string. Fallback table name in exceptions.                                                                                                                                                                                                                                                                  |
| `column`       | Argument 2 | Required string. Fallback database column name in exceptions.                                                                                                                                                                                                                                                        |
| `acceptsValue` | Argument 3 | Required TypeScript type predicate `(value: unknown) => value is T`. Use `isBoolean` for booleans, the type predicate returned by `isOneOf(values)` for listed strings or numbers, the one returned by `isArrayOf(acceptsValue)` to apply another type predicate to every array element, or your own type predicate. |

- On save, an accepted non-null value is written as `JSON.stringify(value)`. On read, every string is parsed with `JSON.parse`; a non-string value from the driver is validated as it is. A direct `null` input passes through either hook without validation; JSON text `null` is parsed and validated like other text.
- Use a text column by default, including for predicates that accept strings or depend on object key order. PostgreSQL native `json` or `jsonb` storage requires a database constraint enforcing the accepted non-string top-level types and distinguishing SQL NULL from JSON null. Use predicates that accept the returned database representation, including any object key reordering by `jsonb`.
- On save, a non-null value must pass `acceptsValue` both before encoding and after its JSON text is parsed back. If either check fails, the save throws `errors.E_INVALID_JSON_COLUMN_VALUE` before the hook returns a value for the model write. Read-side validation runs on the stored value from the adapter and can refuse it if storage has changed its representation.
- After a value passes `acceptsValue`, an encoding that returns `undefined` (a function, for example) throws `errors.E_UNDEFINED_JSON_COLUMN_VALUE`, and an encoding that throws (a `BigInt` or a cycle) throws `errors.E_JSON_COLUMN_ENCODING` with the original error as `cause`.
- On read, text that is not JSON, or a decoded value that fails `acceptsValue`, throws `errors.E_INVALID_PERSISTED_JSON`; the row does not hydrate. Its parser cause and stored content are omitted. Its diagnostic is `Invalid persisted JSON in <table>.<column>`; the write-value exception says `Invalid JSON value for <table>.<column>`.
- The options expose `meta`, `prepare` and `consume` as own properties, so spreading them into `@column` retains all three. The predicate receives only the value. Both hooks accept optional `attribute` and `model` arguments for [error identity](REFERENCE.md#actors-and-boundaries). A hydration refusal can occur before the primary key is set. `prepare` returns text or null to Lucid, and `consume` returns `T` or null.
- An exception thrown by the host predicate propagates unchanged during either write-side check or the read-side check. Only an exception during encoding is wrapped with a cause.
- The hooks encode and parse synchronously without a size limit. Apply input limits before model writes and bound stored JSON at the database or ingestion boundary before reads. The read-side type predicate only runs after parsing. See [Limits](../README.md#limits).
- A rejected stored value fails every query that hydrates its row, including a preload. Deploy a wider predicate to all readers before writing newly accepted values. Before rolling back to an older predicate, migrate or check rows written under the wider one. See [Limits](../README.md#limits).
- [US-COLUMN-06](US-COLUMN-06-query-checked-json.md) follows the query binding and hydration path, including find-or-create search keys and query-builder writes that bypass `prepare`.
- Lucid may exclude a top-level object with `isDirty: false` from an update before `prepare` runs. The dirty check sees inherited properties too. If other attributes changed, Lucid can still update those attributes. See the [dirty-tracking test](../tests/json_column.spec.ts#L326).

## User flow

```mermaid
flowchart TD
    A["Developer declares the property with jsonColumn and a type predicate"] --> B{"Saving or reading the model?"}
    B -->|Saving| S{"Attribute included in the Lucid write?"}
    S -->|No| T["That value is skipped; other changed attributes can still be saved"]
    S -->|Yes| C{"null, or a value that can be stored as valid JSON?"}
    C -->|No| D["The hook throws an error"]
    C -->|Yes| E["Lucid receives JSON text or null for storage"]
    B -->|Reading| M{"Column present in the model result?"}
    M -->|No| N2["No value is hydrated for that column"]
    M -->|Yes| F{"null, or stored data that passes the JSON checks?"}
    F -->|No| G["Read fails; the row does not hydrate"]
    F -->|Yes| H["Application receives the validated value or null"]
    D --> I["Host handles the error; guide recommends generic public errors and redaction"]
    G --> I
```

## Code flow

Scope: the column options Lucid calls on model save (`prepare`) and hydration (`consume`); queries that bypass the model are host-owned.

```mermaid
flowchart TD
    A["jsonColumn(table, column, acceptsValue)"] --> B["CheckedJsonColumn { meta, prepare, consume }"]
    B -->|Lucid prepares an included attribute| P["prepare(value, attribute, model)"]
    P --> P1{"null?"}
    P1 -->|Yes| P2["return null"]
    P1 -->|No| P3{"acceptsValue(value)?"}
    P3 -->|False| I["throw E_INVALID_JSON_COLUMN_VALUE"]
    P3 -->|Throws| X["propagate predicate error unchanged"]
    P3 -->|True| F["JSON.stringify(value)"]
    F -->|Throws| E["throw E_JSON_COLUMN_ENCODING with original cause"]
    F -->|Returns| U{"encoded is undefined?"}
    U -->|Yes| N["throw E_UNDEFINED_JSON_COLUMN_VALUE"]
    U -->|No| R{"acceptsValue(JSON.parse(encoded))?"}
    R -->|False| I
    R -->|Throws from predicate| X
    R -->|True| P5["return encoded"]
    B -->|Lucid hydrates a recognized column| C["consume(value, attribute, model)"]
    C --> C1{"null?"}
    C1 -->|Yes| C4["return null"]
    C1 -->|No| C2{"value is a string?"}
    C2 -->|Yes| J["JSON.parse(value)"]
    J -->|Throws| V["throw E_INVALID_PERSISTED_JSON without parser cause"]
    J -->|Returns| C3{"acceptsValue(parsed)?"}
    C2 -->|No: parsed = value| C3
    C3 -->|False| V
    C3 -->|Throws| Y["propagate predicate error unchanged"]
    C3 -->|True| C5["return parsed"]
```

The package exceptions resolve their names through `columnIdentity`. Predicate exceptions go straight to Lucid or the direct caller.

**Code references:** [jsonColumn](../src/json_column.ts#L171), [CheckedJsonColumn](../src/json_column.ts#L183), [columnIdentity](../src/column_identity.ts#L9), [JsonTypePredicate](../src/types.ts#L10), [column exceptions](../src/errors.ts).
