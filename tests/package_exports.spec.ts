import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, readdir, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { test } from '@japa/runner'

const root = process.cwd()
const manifest = JSON.parse(await readFile(join(root, 'package.json'), 'utf8')) as {
  name: string
  version: string
  exports: Record<string, string | Record<string, string>>
}
const expectedFiles = [
  'CHANGELOG.md',
  'LICENSE.md',
  'README.md',
  'build/index.d.ts',
  'build/index.js',
  'build/src/boolean_column.d.ts',
  'build/src/column_identity.d.ts',
  'build/src/errors.d.ts',
  'build/src/iso_column.d.ts',
  'build/src/json_column.d.ts',
  'build/src/types.d.ts',
  'build/src/types.js',
  'package.json',
]
const expectedExports = {
  '.': './build/index.js',
  './types': {
    types: './build/src/types.d.ts',
    default: './build/src/types.js',
  },
}

test.group('Package exports', () => {
  test('declares both built ESM entrypoints and their export conditions', () => {
    assert.deepEqual(manifest.exports, expectedExports)
  })

  if (!process.env.TEST_BUILT_EXPORTS) return

  test('build excludes tests and tooling directories', async () => {
    const entries = await readdir(new URL('../build/', import.meta.url))
    for (const directory of ['tests', 'bin'])
      assert.ok(!entries.includes(directory), `Unexpected build/${directory}`)
  })

  test('imports built entries and checks the packed files and declarations', async () => {
    const archiveRoot = await mkdtemp(join(tmpdir(), 'checked-columns-archive-'))

    try {
      execFileSync('pnpm', ['pack', '--pack-destination', archiveRoot], { cwd: root })
      const archiveNames = await readdir(archiveRoot)
      const archives = archiveNames.filter((name) => name.endsWith('.tgz'))
      assert.equal(archives.length, 1, 'Expected exactly one packed archive')
      const archive = join(archiveRoot, archives[0])
      const entries = execFileSync('tar', ['-tzf', archive], { encoding: 'utf8' })
        .trim()
        .split('\n')
        .map((path) => path.replace(/^package\//, ''))
        .filter(Boolean)
      const packedFiles = new Set(entries)
      assert.deepEqual(
        entries.sort(),
        expectedFiles,
        'Archive inventory must match the package allowlist'
      )

      const archiveManifest = JSON.parse(
        execFileSync('tar', ['-xOzf', archive, 'package/package.json'], { encoding: 'utf8' })
      ) as { name?: string; version?: string; exports?: typeof manifest.exports }
      assert.equal(archiveManifest.name, manifest.name)
      assert.equal(archiveManifest.version, manifest.version)
      assert.deepEqual(manifest.exports, expectedExports)
      assert.deepEqual(archiveManifest.exports, expectedExports)
      for (const [subpath, target] of Object.entries(expectedExports)) {
        const runtimeTarget = typeof target === 'string' ? target : target.default
        const declarationTarget =
          typeof target === 'string' ? target.replace(/\.js$/, '.d.ts') : target.types
        const declaration = await stat(join(root, declarationTarget))
        assert.ok(declaration.isFile())
        const specifier = manifest.name + subpath.slice(1)
        assert.equal(import.meta.resolve(specifier), pathToFileURL(join(root, runtimeTarget)).href)
        await import(specifier)
      }
      await assert.rejects(import(`${manifest.name}/build/index.js`), {
        code: 'ERR_PACKAGE_PATH_NOT_EXPORTED',
      })
      console.log(
        `Built archive ${manifest.name}@${manifest.version}: ${packedFiles.size} exact files passed.`
      )
    } finally {
      await rm(archiveRoot, { recursive: true, force: true })
    }
  })
})
