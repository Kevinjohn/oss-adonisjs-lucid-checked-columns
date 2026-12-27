# Contributing

## Before you start

- For a bug, open an issue with a reproduction first, unless the fix is a one-line change.
- For a new feature or a behaviour change, open an issue to agree on the shape before writing code.
  This package keeps a small public surface on purpose.
- Report security problems privately, as described in [SECURITY.md](SECURITY.md). Do not open a
  public issue.

## Local setup

You need Node.js 24 (24.11.1 or later) and pnpm. The repository pins Node 24 in `.nvmrc`.

```sh
nvm use
pnpm install
pnpm quick:test
```

## Checks

Run the repository scripts, not the bare tools. They carry the flags used by CI.

| Script                             | What it does                                                                     |
| ---------------------------------- | -------------------------------------------------------------------------------- |
| `pnpm format:check`                | Checks formatting on repository files                                            |
| `pnpm lint`                        | Runs ESLint with the AdonisJS config (`--max-warnings 0`)                        |
| `pnpm typecheck`                   | Runs TypeScript without emitting                                                 |
| `pnpm quick:test`                  | Runs the Japa test suite                                                         |
| `pnpm test`                        | Runs `pnpm lint` and `pnpm quick:test` with 100% coverage                        |
| `pnpm check`                       | Runs formatting, lint, typecheck and the covered SQLite suite                    |
| `pnpm test:pg`                     | Runs the suite with a temporary PostgreSQL 16 container                          |
| `pnpm pg:start` and `pnpm pg:stop` | Start or stop the local PostgreSQL test container                                |
| `pnpm build`                       | Compiles to `build/` and emits declarations                                      |
| `pnpm test:built-exports`          | Builds and checks ESM exports, declarations and package contents                 |
| `pnpm test:consumer`               | Tests a packed install against peer floors/latest and selected SQLite/PostgreSQL |
| `pnpm release`                     | Runs the release readiness gate (`bin/release_check.sh`)                         |

`pnpm test:consumer` accepts `--profile=floor|latest|all` and
`--database=sqlite|pg|all`; both default to `all`. Managed PostgreSQL runs use the repository's
owned, bounded `bin/pg.sh` lifecycle on `127.0.0.1:55453`. Set `DB_CONTAINER` and `DB_PORT` to
choose a unique local container name and port when running in separate worktrees. Run one consumer
gate per worktree because the package build writes to that worktree’s `build/` directory. For CI or an existing server,
set `CONSUMER_PG_EXTERNAL=1` and explicit `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, and
`DB_DATABASE`; optional `DB_SSL` accepts `true`, `false`, or a JSON SSL options object. The gate
creates and removes a uniquely named schema inside that database and checks PostgreSQL 16 plus the
active schema before applying its migration.

See [running database tests](../README.md#running-database-tests) for parallel runs, local servers and
cleanup after interruption.

## Documentation

Run `pnpm install --frozen-lockfile` before using the documentation scripts.

| Script              | What it does                                                                            |
| ------------------- | --------------------------------------------------------------------------------------- |
| `pnpm docs:check`   | Validates repository Markdown links, anchors, and source examples from a fresh checkout |
| `pnpm docs:api`     | Generates the API reference from the TypeScript entry points                            |
| `pnpm docs:dev`     | Generates the API reference and serves the documentation site locally                   |
| `pnpm docs:build`   | Generates the API reference and builds the site into `docs/dist`                        |
| `pnpm docs:preview` | Serves the built site locally with search enabled.                                      |

The source check includes tracked and new, non-ignored Markdown. It runs before any API
generation is needed. The site commands generate the reference themselves.

`pnpm check:changed` selects both `docs:check` and `docs:build` when documentation inputs change.
With `--static`, it still checks the Markdown and skips the site build.

The docs workflow builds and uploads the site on pull requests. It deploys to GitHub Pages after
successful builds from pushes to `main` and manual runs on `main`. For the first deployment, set the
repository's **Settings → Pages → Source** to **GitHub Actions**. The build artifact is rooted at
`docs/dist/` and served under `/oss-adonisjs-lucid-checked-columns/`.
