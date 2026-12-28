# Package README

The maintained package README contains the installation command, model example, exception notes,
and operational limits.

[Open the package README](../../README.md)

## Public entry points

The package exports its helpers and `errors` namespace from the root entry point. Its `/types`
subpath exports the shared TypeScript contracts: `BooleanColumnOptions`, `IsoColumnOptions`, `IsoDate`, `IsoTimestamp`,
`JsonColumnOptions`, and `JsonTypePredicate`. The [API overview](api-overview.md) links to the
source declarations and explains how to build the full reference.

Lucid applies the helpers on model saves and hydration. Query-builder writes bypass `prepare`,
and predicates use the physical column type's operators. Text columns compare encoded strings.
PostgreSQL `json` has no equality operator, and `jsonb` compares JSON values structurally. See
[getting started](../guide/getting-started.md#storage-and-query-boundaries) for the storage, query,
deployment, and dirty-tracking boundaries.

## Errors

Each exception has HTTP status `500`, a stable `code`, and table and column fields. These errors are
for internal diagnostics; map them to a generic public error and redact messages, names, causes, and
stack traces before external logging.

| Code                             | HTTP status | Thrown when                                                                                                                                                               |
| -------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `E_INVALID_PERSISTED_JSON`       | `500`       | Stored JSON is malformed or fails the column's type predicate during hydration. The parser error is omitted because it can quote stored data.                             |
| `E_INVALID_JSON_COLUMN_VALUE`    | `500`       | A value or its JSON encoding fails the type predicate before a write. An `undefined` value rejected by the predicate also uses this code.                                 |
| `E_UNDEFINED_JSON_COLUMN_VALUE`  | `500`       | The predicate accepts a value, but `JSON.stringify` returns `undefined` for it, so it has no JSON encoding.                                                               |
| `E_JSON_COLUMN_ENCODING`         | `500`       | JSON encoding throws while preparing a write. The original exception is retained as `cause`, which may contain sensitive data.                                            |
| `E_INVALID_ISO_COLUMN_VALUE`     | `500`       | A date or timestamp write or stored value fails the required canonical format. The exception includes `kind` (`date` or `timestamp`) and `direction` (`write` or `read`). |
| `E_INVALID_BOOLEAN_COLUMN_VALUE` | `500`       | A boolean write or stored value is refused. The exception includes `direction` (`write` or `read`).                                                                       |
