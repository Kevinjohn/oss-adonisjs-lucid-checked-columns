# US-COLUMN-07 — Store a checked boolean

As an application developer, I want a nullable boolean property that behaves the same on SQLite and PostgreSQL so that a loaded model never holds `0`, `1` or a string in place of a boolean.

**Status:** Current since v0.8.0.
**Access:** Application developer who declares the Lucid model. Hooks apply when Lucid includes the property in a model write or receives its column during model hydration.
**Entry:** `@column(booleanColumn(table, column))` on a Lucid model property.
**Documentation:** [Use](../README.md#use), [API](../README.md#api), [Errors](../README.md#errors), [Limits](../README.md#limits).
**Source:** [Boolean column](../src/boolean_column.ts).
**Coverage:** [Boolean column tests](../tests/boolean_column.spec.ts) and [database cases](../tests/database.spec.ts).

## Acceptance criteria

| Input    | Control    | Required/default/conditions                                   |
| -------- | ---------- | ------------------------------------------------------------- |
| `table`  | Argument 1 | Required string. Fallback table name in exceptions.           |
| `column` | Argument 2 | Required string. Fallback database column name in exceptions. |

- A write accepts `true`, `false` or `null` and passes the value to Lucid unchanged. The numbers `0` and `1` are refused.
- A read accepts `true`, `false`, `null` and the numbers `0` and `1`; `0` becomes `false` and `1` becomes `true`.
- Any other value, including `'true'`, `'0'`, `undefined` and other numbers, throws `errors.E_INVALID_BOOLEAN_COLUMN_VALUE` with the table, column and `direction`: `'write'` on save (`Invalid boolean value for <table>.<column>`) or `'read'` on hydration (`Invalid persisted boolean in <table>.<column>`).
- Exceptions follow the shared [error identity](REFERENCE.md#actors-and-boundaries). Query-builder writes bypass the helper.
- Assigning or serializing a property checks nothing: an invalid assigned value stays on the instance, even after a save refuses it.

## User flow

```mermaid
flowchart TD
    A["Declare a checked boolean property"] --> B{"Is the property included in the model write or result?"}
    B -->|No| N["No column check runs for that property"]
    B -->|Yes| C{"Accepted value?"}
    C -->|Yes| D["The model holds a boolean or null"]
    C -->|No| E["Save or read fails naming the column; correct the value or stored data"]
```

## Code flow

```mermaid
flowchart TD
    A["Host declares @column(booleanColumn(table, column))"] --> B["booleanColumn returns new CheckedBooleanColumn options"]
    B -->|Included model write| WP["Lucid calls prepare(value, attribute?, model?)"]
    B -->|Recognized hydrated column| RP["Lucid calls consume(value, attribute?, model?)"]
    WP --> W{"null or boolean?"}
    RP --> R{"null or boolean?"}
    W -->|Yes| K["return value unchanged"]
    R -->|Yes| K
    R -->|No| Z{"0 or 1?"}
    Z -->|Yes| V["return value === 1"]
    W -->|No| F["#refuse resolves names with columnIdentity"]
    Z -->|No| F
    F --> G["throw E_INVALID_BOOLEAN_COLUMN_VALUE with direction"]
```

**Code references:** [booleanColumn and CheckedBooleanColumn](../src/boolean_column.ts), [columnIdentity](../src/column_identity.ts).
