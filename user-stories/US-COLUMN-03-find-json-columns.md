# US-COLUMN-03 — Find a model's JSON columns for writes outside the model

As an application developer, I want to tell which model columns were declared with `jsonColumn` so that code writing rows without the model, such as an import or a raw insert, can encode those columns the way the model would.

**Status:** Current.
**Access:** Application developer with access to the model class.
**Entry:** `isJsonColumn(Model.$getColumn(propertyName))` on a booted model, where `propertyName` is the model property name, not the database column name. Call `Model.boot()` first when accessing metadata before Lucid has booted the model.
**Documentation:** [API](../README.md#api), [Limits](../README.md#limits).
**Source:** [JSON column](../src/json_column.ts).
**Coverage:** [isJsonColumn tests](../tests/json_column.spec.ts).

## Acceptance criteria

| Input     | Control    | Required/default/conditions                                                                                                                   |
| --------- | ---------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `options` | Argument 1 | Required argument. Accepts the column's metadata-bearing options from `Model.$getColumn(propertyName)` or `undefined` when no column matches. |

- Compares `meta.checkedColumns` with `@kevinjohn/adonisjs-lucid-checked-columns/json`. Inherited declarations and options from another evaluation of the package match. Host metadata carrying the identical marker also matches.
- A plain column, metadata with only `meta.json: true`, or a missing property returns false.
- It reports matching metadata only, not the presence or validity of a column hook. Encoding and validating the value for a write outside the model stay with the host, which can call a JSON column's own `prepare`.

## User flow

```mermaid
flowchart TD
    A["Host code prepares a row to write outside the model"] --> B["Look up each column on the model"]
    B --> C{"Matching JSON column marker?"}
    C -->|Yes| D["Host chooses how to validate and encode the value"]
    C -->|No| E["Host handles the non-match; metadata does not determine the write"]
```

## Code flow

Scope: package declaration check; the diagram ends when the marker check returns. The host chooses how to validate, encode and write the value.

```mermaid
flowchart TD
    A["Host calls Model.boot if needed, then Model.$getColumn(propertyName)"] --> A1["isJsonColumn(options)"]
    A1 --> B{"options?.meta?.checkedColumns matches package marker?"}
    B -->|Yes| C["return true"]
    B -->|No| D["return false"]
```

**Code references:** [isJsonColumn](../src/json_column.ts#L261), [JSON_COLUMN marker](../src/json_column.ts#L12).
