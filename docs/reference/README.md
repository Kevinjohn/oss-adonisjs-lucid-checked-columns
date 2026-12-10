# Package README

The maintained package README contains the installation command, model example, exception notes,
and operational limits.

[Open the package README](../../README.md)

## Public entry points

The package exports its helpers and `errors` namespace from the root entry point. Its `/types`
subpath exports the shared TypeScript contracts: `IsoColumnOptions`, `IsoDate`, `IsoTimestamp`,
`JsonColumnOptions`, and `JsonTypePredicate`. The [generated API reference](api/) lists these
exports and their signatures.

The helpers are model column hooks, not query-builder enforcement. Query-builder writes bypass
`prepare` and predicates compare with the stored text. See [getting started](../guide/getting-started.md#storage-and-query-boundaries)
for the storage, query, deployment, and dirty-tracking boundaries.
