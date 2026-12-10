import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'

const root = process.cwd()
type PackageManifest = {
  name: string
  exports: Record<string, string | { default: string; types?: string }>
}
const manifest = JSON.parse(await readFile(join(root, 'package.json'), 'utf8')) as PackageManifest
const packageName = manifest.name
const packed = JSON.parse(
  execFileSync('pnpm', ['pack', '--dry-run', '--json'], { cwd: root, encoding: 'utf8' })
) as { files: Array<{ path: string }> }
const packedFiles = new Set(packed.files.map(({ path }) => path))
const allowlisted = new Set(['package.json', 'README.md', 'LICENSE.md', 'CHANGELOG.md'])
for (const path of packedFiles) {
  assert.ok(allowlisted.has(path) || path.startsWith('build/'), `Unexpected packed file: ${path}`)
}
assert.ok(packedFiles.has('build/index.js'))
assert.ok(packedFiles.has('build/src/types.js'))
assert.ok(packedFiles.has('build/src/types.d.ts'))

for (const [subpath, target] of Object.entries(manifest.exports)) {
  const exportTarget = typeof target === 'string' ? target : target.default
  const declarationTarget = typeof target === 'object' ? target.types : undefined
  assert.ok(exportTarget.endsWith('.js'), `${subpath} must resolve to ESM`)
  assert.ok(packedFiles.has(exportTarget.slice(2)), `${exportTarget} is missing from package`)
  const exportStats = await stat(join(root, exportTarget))
  assert.equal(exportStats.isFile(), true)
  if (declarationTarget) {
    assert.ok(declarationTarget.endsWith('.d.ts'))
    assert.ok(packedFiles.has(declarationTarget.slice(2)), `${declarationTarget} is missing`)
    const declarationStats = await stat(join(root, declarationTarget))
    assert.equal(declarationStats.isFile(), true)
  }
  await import(`${packageName}${subpath === '.' ? '' : subpath.slice(1)}`)
}

for (const path of [
  'build/index.js',
  'build/index.d.ts',
  'build/src/types.js',
  'build/src/types.d.ts',
]) {
  assert.ok(packedFiles.has(path), `${path} is missing from package`)
}
assert.ok(![...packedFiles].some((path) => path.startsWith('build/bin/')))
assert.ok(![...packedFiles].some((path) => path.startsWith('build/tests/')))
await assert.rejects(import(`${packageName}/src/json_column`), {
  code: 'ERR_PACKAGE_PATH_NOT_EXPORTED',
})
assert.ok(!packedFiles.has('bin/test_consumer.ts'))
console.log(`Built exports and ${packedFiles.size} packed files passed.`)
