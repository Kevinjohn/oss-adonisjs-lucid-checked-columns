# Changelog

## 0.8.2 - 2027-01-02

### Changed

- Build and test with patched `minimatch` and `glob` releases. Applications never install them
  through this package, and its published code is unchanged.

## 0.8.1 - 2026-12-31

### Changed

- Link the recipe overview from the sidebar and clarify how to test checked columns.

## 0.8.0 - 2026-12-28

- Add `booleanColumn(table, column)` for nullable boolean columns on SQLite and PostgreSQL. Writes
  accept `true`, `false` or `null`; reads also accept the numbers `0` and `1` and return a boolean.
  Any other value throws `E_INVALID_BOOLEAN_COLUMN_VALUE` with `table`, `column` and `direction`.

## 0.7.7 - 2026-12-27

- Move the guides and generated API reference to Astro Starlight. The documentation build checks
  local links, assets and heading anchors in the downloadable site. The published code
  is unchanged.

## 0.7.6 - 2026-12-24

- Require Node.js 24.11.1 or later.
- State the exact Node.js floor in the contributor and API guides.

## 0.7.5 - 2026-12-17

- Limit declaration builds to package sources, check that tests and tooling stay out of build output, and refresh development dependencies.

## 0.7.4 - 2026-12-11

- Publish the guides, JSON query recipe and generated TypeScript API on GitHub Pages.
- Document package exports and Lucid column hook behavior in TSDoc.

## 0.7.3 - 2026-12-10

- Add a documentation site and generated API reference with source links that work in a fresh checkout.
- Verify checked JSON and ISO columns through real Lucid model saves and hydration on SQLite and
  PostgreSQL 16, including native JSON decoding and refusal of native PostgreSQL date and timestamp
  values. Add PostgreSQL CI and a local Docker test command. Document native JSON type constraints
  and storage-specific equality, including JSONB normalization and array binding. Report an
  invocation-specific recovery command if cleanup after interruption cannot be confirmed.

## 0.7.2 - 2026-12-07

- Add an optional TypeScript peer and align package tooling with the suite.

## 0.7.1 - 2026-12-06

- Document that model query predicates must use a JSON column's stored text, and that find-or-create
  search payloads and `*Many` `uniqueKeys` must leave a checked JSON column out.
- `jsonColumn` returns a class instance; its hooks stay own properties, so spreading into `@column`
  keeps working.
- `isoDateColumn` and `isoTimestampColumn` return a class instance; `prepare` and `consume` stay own
  properties.
- Column exceptions name the model's table and column when Lucid calls the hook; the `table`/`column`
  arguments are the fallback for direct calls.
- Document that ISO columns need text storage and how to widen a JSON column predicate safely.
- Write-side refusals no longer say "persisted": `E_INVALID_JSON_COLUMN_VALUE` reports
  `Invalid JSON value for <table>.<column>`; `E_INVALID_ISO_COLUMN_VALUE` reports
  `Invalid <kind> value for <table>.<column>` on write and carries `direction` (`'write'` or `'read'`).

## 0.7.0 - 2026-12-02

- Refresh the user-story catalogue against the current implementation.

## 0.6.0 - 2026-11-30

- Document JSON column failure diagnostics. Read-side `E_INVALID_PERSISTED_JSON` omits the parser
  error, while write-side `E_JSON_COLUMN_ENCODING` retains the encoder exception as its cause.
  `E_INVALID_PERSISTED_JSON` and `E_INVALID_JSON_COLUMN_VALUE` share a message. Distinguish them
  by error code or class.
  Return a generic public error and keep sensitive diagnostics internal.
- Document where applications can limit JSON size. Bound untrusted input before a model write
  and enforce a stored byte limit at the database or ingestion boundary. The hooks encode and
  parse synchronously, and the read-side type predicate runs after parsing.

## 0.5.0 - 2026-11-30

- **Breaking:** Rename the exported type `JsonValidator<T>` to `JsonTypePredicate<T>` in the root
  and `/types` entries. Replace each `JsonValidator` import and annotation with
  `JsonTypePredicate`; the type's shape is unchanged.
- Move the release consumer smoke fixture from `examples/release-consumer` to
  `tests/fixtures/release_consumer` and retire the associated convention departures.
- Preserve executed test counts in changed checks when using the dot reporter.
- Require successful main CI for the release commit before packaging the GitHub release archive.

## 0.4.0 - 2026-11-24

- Replace plain column errors with `errors.E_INVALID_PERSISTED_JSON` for hydration failures,
  `errors.E_INVALID_JSON_COLUMN_VALUE` for rejected JSON writes,
  `errors.E_UNDEFINED_JSON_COLUMN_VALUE` for writes with no JSON encoding,
  `errors.E_JSON_COLUMN_ENCODING` for encoding exceptions, and
  `errors.E_INVALID_ISO_COLUMN_VALUE` for ISO format failures. The exceptions identify the table
  and column and preserve the diagnostic messages. The package declares its direct dependency
  on the AdonisJS core exception API as a peer.
- Add typed usage examples to the TSDoc for all public predicates and column helpers.

## 0.3.3 - 2026-11-24

- Document the JSON predicate factories and storage validation errors. Distinguish input validation from post-encoding validation in the tests.

## 0.3.2 - 2026-11-23

- Correction to 0.3.0: that release added the type-only
  `@kevinjohn/adonisjs-lucid-checked-columns/types` entry, exposing `JsonValidator`,
  `JsonColumnOptions`, `IsoColumnOptions`, `IsoDate` and `IsoTimestamp` with the same identities as
  the root. Its changelog entry omitted it.
- The `/types` entry now resolves at runtime, so the inline `import { type JsonValidator }` form
  loads under `verbatimModuleSyntax` and Node's type stripping instead of failing with
  `ERR_PACKAGE_PATH_NOT_EXPORTED`.

## 0.3.1 - 2026-11-22

- Preserve possible values in the false branch of `isOneOf` when a mutable tuple rejects a
  member. Readonly tuples of exact literals retain literal narrowing.

## 0.3.0 - 2026-11-21

- Document and verify the package user stories and implementation flows.

## 0.2.1 - 2026-11-19

- Preserve template-literal patterns and members of alternative allowlists in the false branch of
  `isOneOf`. Preserve potentially sparse arrays in the false branch of `isArrayOf`. JSON column
  preparation still validates ordinary arrays.
- Skip package builds for story Markdown changes unless the diff also changes a package input.

- Snapshot allowlists when constructing `isOneOf` validators so later changes to the source array
  cannot change what an existing validator accepts.
- Run the packed release in a Lucid SQLite consumer before publishing.

## 0.2.0 - 2026-11-16

- `jsonColumn` validates both a value and its JSON encoding. Under unchanged host validator rules,
  the encoded value passes the same read-side validation; sparse arrays, `NaN`, and shape-changing
  `toJSON` methods are rejected. Encoding errors such as `BigInt` and cycles are wrapped in
  `Cannot encode JSON in <table>.<column>` with the original error as `cause`.
- ISO predicates return distinct validated string subtypes and preserve sound false-branch types
  for mixed unions. `isOneOf` keeps exact literal inference while supporting dynamic and partially
  typed allowlists without unsound false-branch narrowing. Sparse arrays and allowlists reject
  absent elements.
- Lucid column hook types preserve value and return types with one- or three-argument hooks.
  JSON column markers survive inherited-column cloning and separately evaluated package copies.
- `check:changed` selects formatting, lint, type, test, and build checks from changed paths. It
  counts executed tests, passes dash-prefixed formatter paths literally, and invalidates formatting
  checks when formatter inputs change. Its process handling uses bounded deadline cleanup, framed
  PID records, readiness checks, and complete child output; Git spawn, signal, and exit failures
  retain their diagnostics. The runner removes its unused clean-tree option and unconsumed
  cleanup-result plumbing while keeping cleanup failures in internal diagnostics.
- Release readiness rejects an invalid SHA-256 checksum. Documentation now describes JSON text
  storage, host validation and subtype limits, ISO year boundaries, and Lucid dirty-tracking and
  query-builder limitations.

## 0.1.0 - 2026-11-13

First release.

- `jsonColumn(table, column, validate)`: Lucid column options that store a property as JSON text
  and refuse an invalid value on write and on read.
- Validators `isBoolean`, `isOneOf` and `isArrayOf`.
- `isJsonColumn(options)`: whether a model column was declared with `jsonColumn`.
- `isoDateColumn(table, column)` and `isoTimestampColumn(table, column)`: column options that keep
  a canonical `YYYY-MM-DD` date or UTC millisecond instant and refuse anything else, with the
  predicates `isIsoDate` and `isIsoTimestamp`.
