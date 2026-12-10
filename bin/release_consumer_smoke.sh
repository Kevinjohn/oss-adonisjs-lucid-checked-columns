#!/usr/bin/env bash
# Install the packed candidate in a separate Lucid consumer before checking its declarations and runtime behavior.
set -euo pipefail

fixture=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../tests/fixtures/release_consumer" && pwd)
project=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
consumer=$(mktemp -d)
trap 'rm -rf -- "$consumer"' EXIT
cp -- "$fixture/"{model.ts,package.json,pnpm-workspace.yaml,tsconfig.json} "$consumer/"
cp -- "${1:?Pass the path to the packed release candidate}" "$consumer/candidate.tgz"
node --input-type=module - "$consumer/package.json" "$project/package.json" <<'NODE'
import { readFileSync, writeFileSync } from 'node:fs'

const [consumerPath, projectPath] = process.argv.slice(2)
const consumer = JSON.parse(readFileSync(consumerPath, 'utf8'))
const project = JSON.parse(readFileSync(projectPath, 'utf8'))
consumer.packageManager = project.packageManager
writeFileSync(consumerPath, `${JSON.stringify(consumer, null, 2)}\n`)
NODE
cd -- "$consumer"
pnpm install --no-frozen-lockfile
pnpm smoke
