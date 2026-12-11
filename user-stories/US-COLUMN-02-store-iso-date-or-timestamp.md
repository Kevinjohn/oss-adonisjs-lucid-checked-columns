# US-COLUMN-02 — Store a checked ISO date or timestamp

As an application developer, I want a date or timestamp property kept as one canonical string in both directions so that a value in any other form is refused rather than silently converted between time zones or formats.

**Status:** Current.
**Access:** Application developer who declares the Lucid model. Hooks apply when Lucid includes the property in a model write or receives its column during model hydration.
**Entry:** `@column(isoDateColumn(table, column))` or `@column(isoTimestampColumn(table, column))` on a Lucid model property. `isIsoDate(value)` and `isIsoTimestamp(value)` return true for a string in the accepted format and false otherwise, including for `null`; the column helpers pass `null` through.
**Documentation:** [Use](../README.md#use), [API](../README.md#api), [Errors](../README.md#errors), [Limits](../README.md#limits).
**Source:** [ISO columns](../src/iso_column.ts).
**Coverage:** [ISO column tests](../tests/iso_column.spec.ts) and [database cases](../tests/database.spec.ts).

## Acceptance criteria

| Input    | Control        | Required/default/conditions                                                                                                                                                              |
| -------- | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `table`  | Argument 1     | Required string. Fallback table name in exceptions.                                                                                                                                      |
| `column` | Argument 2     | Required string. Fallback database column name in exceptions.                                                                                                                            |
| `T`      | Type parameter | Optional; defaults to `string`. A host string subtype for the property; it is a compile-time assertion and adds no runtime check for rules beyond the helper's canonical ISO validation. |

- `isoDateColumn` accepts only a real calendar date written `YYYY-MM-DD`; years 0001 through 9999, month lengths and Gregorian leap years are checked without depending on the host time zone.
- `isoTimestampColumn` accepts only a string `Date#toISOString()` produces: a UTC instant with three millisecond digits and a trailing `Z`.
- Standalone type predicates narrow successful input to `IsoDate` or `IsoTimestamp`. A failed type predicate check leaves ordinary strings possible. Canonical timestamps can include year 0000 or a signed six-digit extended year if the instant round-trips exactly.
- An accepted value is stored and returned unchanged. `null` passes through both ways.
- Any other value, including a `Date`, a Luxon `DateTime`, an instant with an offset or a non-string value from the driver, throws `errors.E_INVALID_ISO_COLUMN_VALUE` with the table, column, format kind and `direction`: `'write'` on save (`Invalid <kind> value for <table>.<column>`) or `'read'` on hydration (`Invalid persisted <kind> in <table>.<column>`). The hook does not return a value for the model write or hydration; the host handles the error. The column needs text storage: when PostgreSQL returns a non-null `Date` from native `DATE`, `TIMESTAMP` or `TIMESTAMPTZ`, hydration rejects that value.
- The options keep both hooks as own properties, so spreading the options into `@column` retains them. Both hooks accept optional `attribute` and `model` arguments for [error identity](REFERENCE.md#actors-and-boundaries). `prepare` takes `T | null`, `consume` takes unknown adapter input, and both return `T | null` to Lucid. The host must enforce stronger business rules before writing and after reading.
- The helpers refuse an invalid value rather than repairing or converting it. Query-builder writes bypass them.

## User flow

```mermaid
flowchart TD
    A["Declare a checked date or timestamp property"] --> B{"Is the property included in the model write or result?"}
    B -->|Yes| C{"null or the canonical string?"}
    B -->|No| N["No column check runs for that property"]
    C -->|Yes| D["Lucid receives the unchanged value or null"]
    C -->|No| E["Save or read fails naming the column; correct the value or stored data"]
    S["Check an input directly with the date or timestamp predicate"] --> Q{"Canonical string?"}
    Q -->|Yes| T["Use the narrowed string"]
    Q -->|No| F["Handle the invalid input"]
```

## Code flow

The standalone predicates return booleans. Lucid calls the two hooks on model save and hydration, where the same predicates check non-null values.

```mermaid
flowchart TD
    S["Call isIsoDate or isIsoTimestamp directly"] --> R["Return whether the input is canonical"]
    A["isoDateColumn or isoTimestampColumn(table, column)"] --> B["new CheckedIsoColumn with table, column, kind and acceptsValue"]
    B -->|Write| W["prepare calls #check with write direction"]
    B -->|Hydration| L["consume calls #check with read direction"]
    W --> C["#check(value, direction, attribute, model)"]
    L --> C
    C --> D{"value === null?"}
    D -->|Yes| E["return null"]
    D -->|No| F{"acceptsValue(value)?"}
    F -->|No| I["Resolve names with columnIdentity"]
    I --> G["throw E_INVALID_ISO_COLUMN_VALUE with kind and direction"]
    F -->|Yes| H["return value unchanged"]
```

The date predicate checks the string type, four-digit date pattern, year/month/day ranges and leap-year-adjusted month length, in that order. The timestamp predicate checks the string type, a finite `Date.parse` result and exact equality with its ISO encoding.

**Code references:** [isoDateColumn](../src/iso_column.ts#L116), [isoTimestampColumn](../src/iso_column.ts#L145), [CheckedIsoColumn](../src/iso_column.ts#L53), [isIsoDate](../src/iso_column.ts#L17), [isIsoTimestamp](../src/iso_column.ts#L40), [columnIdentity](../src/column_identity.ts#L9).
