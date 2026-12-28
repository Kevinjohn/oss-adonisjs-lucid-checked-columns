# API overview

Browse the [generated TypeScript API](https://kevinjohn.github.io/oss-adonisjs-lucid-checked-columns/reference/api/)
on the documentation site.

The [root entry point](../../index.ts) exports the column helpers, predicates, shared types, and
`errors` namespace. The `@kevinjohn/adonisjs-lucid-checked-columns/types` subpath exposes the same
shared TypeScript types.

| API                                                                                                             | Source                                                  |
| --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| `jsonColumn`, `isArrayOf`, `isBoolean`, `isJsonColumn`, `isOneOf`                                               | [JSON columns and predicates](../../src/json_column.ts) |
| `isoDateColumn`, `isoTimestampColumn`, `isIsoDate`, `isIsoTimestamp`                                            | [ISO columns and predicates](../../src/iso_column.ts)   |
| `booleanColumn`                                                                                                 | [Boolean column](../../src/boolean_column.ts)           |
| `BooleanColumnOptions`, `IsoColumnOptions`, `IsoDate`, `IsoTimestamp`, `JsonColumnOptions`, `JsonTypePredicate` | [Type declarations](../../src/types.ts)                 |
| `errors`                                                                                                        | [Exception declarations](../../src/errors.ts)           |

## Generate and preview the reference

Install the repository dependencies on Node.js 24 (24.11.1 or later) and start the local documentation server.

```sh
pnpm install --frozen-lockfile
pnpm docs:dev
```

Open **Generated API** in the sidebar to read the generated signatures. The generated reference is at
`/reference/api/` under the site's base path. To generate the reference and build the complete site,
run `pnpm docs:build`. The built site is written to `docs/dist`.
