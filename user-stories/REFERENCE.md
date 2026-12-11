# Reference

## Actors and boundaries

- **Application developer**: declares Lucid model properties with the column helpers and chooses each JSON type predicate. The package provides no provider, routes, UI or `configure` hook.
- **Lucid**: calls `prepare` for declared attributes included in a model write and `consume` for recognized columns present in the adapter result. A clean update can skip preparation and an omitted column has no incoming value to consume. Direct database queries bypass model hooks.

## Shared source map

- Public exports: [`index.ts`](../index.ts).
- JSON column, type predicates and the JSON column check: [`src/json_column.ts`](../src/json_column.ts).
- ISO date and timestamp columns and predicates: [`src/iso_column.ts`](../src/iso_column.ts).
- Installed consumer contracts and paths: [type entry](../src/types.ts), [manifest](../package.json).
- Contracts, error messages and limits: [README](../README.md), [storage guide](../docs/guide/getting-started.md), [JSON query recipe](../docs/recipes/query-json-columns.md) and [API overview](../docs/reference/api-overview.md).
- Test evidence: [`tests/json_column.spec.ts`](../tests/json_column.spec.ts), [`tests/iso_column.spec.ts`](../tests/iso_column.spec.ts).

## Availability

`Current` means implemented and available under each story's Access and Entry conditions; it does not mean runtime-verified. JSON and ISO predicates can be called directly without declaring a model column. Since v0.4.0, the `errors` namespace exports exception classes and `E_...` aliases, with stable codes, status 500, `table` and `column` fields, and diagnostic messages. ISO exceptions also carry `kind` and `direction`. JSON encoding exceptions retain a cause that may contain sensitive details. Malformed persisted JSON omits the parser cause. An exception from a supplied JSON predicate propagates unchanged. The host should return generic public errors and redact internal diagnostics before logging or monitoring, as described in [Errors](../README.md#errors).

## Availability definitions

- **Current:** callable under the stated model and driver conditions; not a test result.
- **Hidden:** implementation remains but its ordinary entry or trigger is unavailable.
- **Removed:** historical capability has no current product entry.
- **Demo:** available only in a named demo context.
- **Operator:** installation or maintenance outside ordinary application requests.
- **Planned:** agreed target without an ordinary implemented journey.

The catalogue links existing tests and packed consumers using SQLite and PostgreSQL as coverage. The consumer uses its own manifest and adapter, so its round trip is evidence for that fixture’s configuration. The application workflows describe the package source and its documented integration. See the [portable template](TEMPLATE.md) for writing and diagram maintenance rules.
