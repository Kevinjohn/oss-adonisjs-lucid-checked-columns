# US-COLUMN-05 — Use the installed package from a typed Lucid model

As an application developer, I want to import the published hooks and types into a Lucid model so my application can typecheck its declarations and read back what it writes.

**Status:** Current in v0.7.4.
**Access:** An ESM application with Node 24.11.1 or newer, AdonisJS core 7, Lucid 22 and a configured database adapter. For typed consumption the [package manifest](../package.json) declares the optional TypeScript peer range `^5.9.3 || ^6.0.3`.
**Entry:** Install the [v0.7.4 release](../README.md#install), then import runtime helpers from `@kevinjohn/adonisjs-lucid-checked-columns` and apply them with Lucid’s `@column`.
**Documentation:** [Install](../README.md#install), [Use](../README.md#use), [API](../README.md#api).
**Source:** [Root exports](../index.ts), [type entry](../src/types.ts), [package manifest](../package.json).
**Coverage:** [Release consumer](../tests/fixtures/release_consumer/model.ts), [installed SQLite and PostgreSQL specs](../tests/fixtures/release_consumer/tests/consumer.spec.ts) and [smoke script](../bin/release_consumer_smoke.sh).

## Acceptance criteria

- The root exports runtime helpers, the `errors` namespace and the same types as the `/types` subpath. Those include `IsoDate`, `IsoTimestamp`, `IsoColumnOptions` and `JsonColumnOptions`. v0.5.0 and later export `JsonTypePredicate<T>` through both entries. Use `JsonValidator<T>` with v0.4.0. The rename preserves the type signature.
- Since v0.3.2, the subpath also resolves to a JavaScript module without runtime helpers. It supports inline type specifiers such as `import { type JsonTypePredicate }` when compilation or type stripping preserves an empty module import.
- A successful ISO predicate check lets the host assign the resulting branded value across either entry point. Hook declarations typecheck their write inputs even when Lucid attribute and model arguments are supplied. `consume` accepts unknown driver input.
- Set up the Lucid adapter and host schema using the [storage guide](../docs/guide/getting-started.md#storage-and-query-boundaries). The hooks supply JSON text or canonical ISO strings to Lucid and validate the representation the adapter returns. No package-specific provider or configuration hook is required.
- A model save with an invalid date throws `errors.E_INVALID_ISO_COLUMN_VALUE`. A direct write to a text-backed column can store malformed JSON or JSON of the wrong shape. Reading that row through the model fails during hydration with `errors.E_INVALID_PERSISTED_JSON` for the affected table and column. A saved SQL null still hydrates as null.

## User flow

```mermaid
flowchart TD
    I["Install the release tarball and import its helpers and types"] --> J{"Do installation and imports succeed?"}
    J -->|Yes| A["Declare model with installed hooks"]
    J -->|No| X["Check the package version, peer requirements and import paths"]
    A --> B["Create a record"]
    B --> C{"Accepted column values?"}
    C -->|Yes| D["Read the stored record through Lucid"]
    C -->|No| E["Handle the hook exception"]
    D --> F{"Stored data passes hydration?"}
    F -->|Yes| G["Use hydrated properties"]
    F -->|No| H["Handle the hydration exception"]
```

## Code flow

Scope: package export resolution and the application model's handoff to Lucid's column hooks. The host owns its compiler settings, schema, adapter and database writes.

```mermaid
flowchart TD
    A["Install the package archive in the host application"] -->|Installed| R["Resolve package imports"]
    A -->|Installation fails| X["Resolve package, peer or import errors"]
    R -->|Runtime root import| C["Resolve build/index.js"]
    R -->|Type imports from root or /types| F["Resolve the same type identities from the declaration entries"]
    R -->|Preserved empty import from /types| P["Resolve build/src/types.js without runtime helpers"]
    R -->|Resolution fails| X
    C --> E["Host declares Lucid column options using jsonColumn, isoDateColumn or isoTimestampColumn"]
    E --> G{"Lucid operation?"}
    G -->|Model save includes the attribute| H["Call prepare"]
    G -->|Model hydration recognizes the column| I["Call consume"]
    G -->|Attribute or column absent| N["No hook call for that property"]
    H -->|Hook throws| J["Save fails and the application receives the exception"]
    I -->|Hook throws| K["Hydration fails and the application receives the exception"]
    H -->|Returns| L["Lucid receives JSON text, an unchanged ISO string or null for persistence"]
    I -->|Returns| M["Lucid receives checked JSON, an unchanged ISO string or null for hydration"]
```

The [JSON column flow](US-COLUMN-01-store-checked-json.md#code-flow) and [ISO column flow](US-COLUMN-02-store-iso-date-or-timestamp.md#code-flow) show the checks and exceptions behind these hooks.

**Code references:** [Root exports](../index.ts), [type entry](../src/types.ts), [export map](../package.json#L23), [JSON options](../src/json_column.ts), [ISO options](../src/iso_column.ts), [exported exceptions](../src/errors.ts).
