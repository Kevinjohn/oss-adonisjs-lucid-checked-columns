# Reference

## Actors and boundaries

- **Application developer**: declares Lucid model properties with the column helpers and chooses each JSON type predicate. The package provides no provider, routes, UI or `configure` hook.
- **Lucid**: calls `prepare` for declared attributes included in a model write and `consume` for recognized columns present in the adapter result. A clean update can skip preparation and an omitted column has no incoming value to consume. Raw database queries and model queries using `.pojo()` skip model hydration. Query-builder writes bypass model write hooks.

On refusal, [`columnIdentity`](../src/column_identity.ts#L9) uses the model's table and database column name when the hook receives an attribute it can resolve on a Lucid model. Otherwise it uses the declared name pair. The host chooses how to handle the exception.

## Shared source map

- Public exports: [`index.ts`](../index.ts).
- Lucid 22.4.2 call sites: [column lookup](https://github.com/adonisjs/lucid/blob/f3c7ade6323307f451819c9f61cedc1948059069/src/orm/base_model/index.ts#L447), [write preparation](https://github.com/adonisjs/lucid/blob/f3c7ade6323307f451819c9f61cedc1948059069/src/orm/base_model/index.ts#L1355), [dirty tracking](https://github.com/adonisjs/lucid/blob/f3c7ade6323307f451819c9f61cedc1948059069/src/orm/base_model/index.ts#L1501), [query execution](https://github.com/adonisjs/lucid/blob/f3c7ade6323307f451819c9f61cedc1948059069/src/orm/query_builder/index.ts#L174), [hydration](https://github.com/adonisjs/lucid/blob/f3c7ade6323307f451819c9f61cedc1948059069/src/orm/base_model/index.ts#L1779).
- JSON column, type predicates and the JSON column check: [`src/json_column.ts`](../src/json_column.ts).
- ISO date and timestamp columns and predicates: [`src/iso_column.ts`](../src/iso_column.ts).
- Boolean column: [`src/boolean_column.ts`](../src/boolean_column.ts).
- Installed consumer contracts and paths: [type entry](../src/types.ts), [manifest](../package.json).
- Contracts, error messages and limits: [README](../README.md), [storage guide](../docs/guide/getting-started.md), [JSON query recipe](../docs/recipes/query-json-columns.md) and [API overview](../docs/reference/api-overview.md).
- Test evidence: [JSON hooks and predicates](../tests/json_column.spec.ts), [ISO hooks and predicates](../tests/iso_column.spec.ts), [boolean hooks](../tests/boolean_column.spec.ts), [SQLite and PostgreSQL model paths](../tests/database.spec.ts), [installed consumer](../tests/fixtures/release_consumer/tests/consumer.spec.ts).

## Availability

`Current` means implemented and available under each story's Access and Entry conditions; it does not mean runtime-verified. JSON and ISO predicates can be called directly without declaring a model column. Since v0.4.0, the `errors` namespace exports exception classes and `E_...` aliases, with stable codes, status 500, `table` and `column` fields, and diagnostic messages. ISO exceptions also carry `kind` and `direction`, and boolean exceptions carry `direction`. JSON encoding exceptions retain a cause that may contain sensitive details. Malformed persisted JSON omits the parser cause. An exception from a supplied JSON predicate propagates unchanged. The host should return generic public errors and redact internal diagnostics before logging or monitoring, as described in [Errors](../README.md#errors).

## Availability definitions

- **Current:** callable under the stated model and driver conditions; not a test result.
- **Hidden:** implementation remains but its ordinary entry or trigger is unavailable.
- **Removed:** historical capability has no current product entry.
- **Demo:** available only in a named demo context.
- **Operator:** installation or maintenance outside ordinary application requests.
- **Planned:** agreed target without an ordinary implemented journey.

The catalogue links existing tests and packed consumers using SQLite and PostgreSQL as coverage. The consumer uses its own manifest and adapter, so its round trip is evidence for that fixture’s configuration. The application workflows describe the package source and its documented integration. See the [portable template](TEMPLATE.md) for writing and diagram maintenance rules.
