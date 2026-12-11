# US-COLUMN-05 — Use the installed package from a typed Lucid model

As an application developer, I want to import the published hooks and types into a Lucid model so my application can typecheck its declarations and read back what it writes.

**Status:** Current in v0.7.3.
**Access:** An ESM application with Node 24 or newer, AdonisJS core 7, Lucid 22 and a configured database adapter. The [package manifest](../package.json) declares the version requirements.
**Entry:** Install the [v0.7.3 release](../README.md#install), then import runtime helpers from `@kevinjohn/adonisjs-lucid-checked-columns` and apply them with Lucid’s `@column`.
**Documentation:** [Install](../README.md#install), [Use](../README.md#use), [API](../README.md#api).
**Source:** [Root exports](../index.ts), [type entry](../src/types.ts), [package manifest](../package.json).
**Coverage:** [Release consumer](../tests/fixtures/release_consumer/model.ts), [installed SQLite and PostgreSQL specs](../tests/fixtures/release_consumer/tests/consumer.spec.ts) and [smoke script](../bin/release_consumer_smoke.sh).

## Acceptance criteria

- The root exports runtime helpers, the `errors` namespace and the same types as the `/types` subpath. Those include `IsoDate`, `IsoTimestamp`, `IsoColumnOptions` and `JsonColumnOptions`. v0.5.0 and later export `JsonTypePredicate<T>` through both entries. Use `JsonValidator<T>` with v0.4.0. The rename preserves the type signature.
- Since v0.3.2, the subpath also resolves to a JavaScript module without runtime helpers. It supports inline type specifiers such as `import { type JsonTypePredicate }` when compilation or type stripping preserves an empty module import.
- A successful ISO predicate check lets the host assign the resulting branded value across either entry point. Hook declarations typecheck their write inputs even when Lucid attribute and model arguments are supplied. `consume` accepts unknown driver input.
- Set up the Lucid adapter and host schema. Text is the default for checked JSON. For native PostgreSQL JSON, enforce the accepted top-level types and use a predicate that accepts the returned representation. Model saves encode checked JSON as text and keep canonical ISO strings unchanged. Model reads validate the stored JSON and ISO values. No package-specific provider or configuration hook is required.
- A model save with an invalid date throws `errors.E_INVALID_ISO_COLUMN_VALUE`. A direct database write can store malformed JSON or JSON of the wrong shape. The next model read fails during hydration, and the host can narrow the exception to `errors.E_INVALID_PERSISTED_JSON` for the affected table and column. A saved null still hydrates as null.

## User flow

```mermaid
flowchart TD
    I["Install the release tarball"] --> J["Import the helpers and types for that package version"]
    J --> A["Declare model with installed hooks"]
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
    A["Install the package archive in the host application"] --> C["Import column helpers from the package root"]
    A --> D["Optionally import types from the root or /types"]
    D --> F["Both entries resolve to the same type declarations"]
    D -->|Preserved empty import from /types| P["JavaScript module loads without runtime helpers"]
    C --> E["Host declares Lucid column options using jsonColumn, isoDateColumn or isoTimestampColumn"]
    A -->|Install or import fails| X["Resolve version, peer or export errors before running the model"]
    E --> G{"Lucid operation?"}
    G -->|Model save| H["Call prepare to return JSON text, an unchanged ISO string or null"]
    G -->|Model hydration| I["Call consume to return checked JSON, an unchanged ISO string or null"]
    H -->|Hook throws| J["Save fails and the application receives the exception"]
    I -->|Hook throws| K["Hydration fails and the application receives the exception"]
    H -->|Returns| L["Lucid receives the value for persistence"]
    I -->|Returns| M["Lucid receives the value for model hydration"]
```

The [JSON column flow](US-COLUMN-01-store-checked-json.md#code-flow) and [ISO column flow](US-COLUMN-02-store-iso-date-or-timestamp.md#code-flow) show the checks and exceptions behind these hooks.

**Code references:** [Root exports](../index.ts), [type entry](../src/types.ts), [export map](../package.json#L23), [JSON options](../src/json_column.ts), [ISO options](../src/iso_column.ts), [exported exceptions](../src/errors.ts).
