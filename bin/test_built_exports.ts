import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, readdir, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, relative, sep } from 'node:path'

const root = process.cwd()
const manifest = JSON.parse(await readFile(join(root, 'package.json'), 'utf8')) as {
  name: string
  version: string
  exports: Record<string, string | Record<string, string>>
}
const archiveRoot = await mkdtemp(join(tmpdir(), 'checked-columns-archive-'))
const expectedRootFiles = ['CHANGELOG.md', 'LICENSE.md', 'README.md', 'package.json']

async function filesUnder(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true })
  const files = await Promise.all(
    entries.map(async (entry) => {
      const path = join(directory, entry.name)
      return entry.isDirectory() ? filesUnder(path) : [path]
    })
  )
  return files.flat()
}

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
  const buildFiles = await filesUnder(join(root, 'build'))
  const expectedBuild = buildFiles
    .filter((path) => !/^(?:bin|tests)[/\\]/.test(relative(join(root, 'build'), path)))
    .map((path) => `build/${relative(join(root, 'build'), path).split(sep).join('/')}`)
    .sort()
  const expected = [...expectedRootFiles, ...expectedBuild].sort()
  assert.deepEqual(
    [...packedFiles].sort(),
    expected,
    'Archive inventory must match the package allowlist'
  )
  for (const path of expectedRootFiles) assert.ok(packedFiles.has(path), `Missing ${path}`)

  const archiveManifest = JSON.parse(
    execFileSync('tar', ['-xOzf', archive, 'package/package.json'], { encoding: 'utf8' })
  ) as { name?: string; version?: string; exports?: typeof manifest.exports }
  assert.equal(archiveManifest.name, manifest.name)
  assert.equal(archiveManifest.version, manifest.version)
  assert.deepEqual(archiveManifest.exports, manifest.exports)

  for (const path of expectedBuild.filter((entry) => entry.endsWith('.js'))) {
    assert.ok(
      packedFiles.has(path.replace(/\.js$/, '.d.ts')),
      `Missing declaration companion for ${path}`
    )
  }
  assert.ok(packedFiles.has('build/index.js'))
  assert.ok(packedFiles.has('build/index.d.ts'))
  for (const [subpath, target] of Object.entries(manifest.exports)) {
    const values = typeof target === 'string' ? [target] : Object.values(target)
    for (const value of values) {
      const file = value.replace(/^\.\//, '')
      assert.ok(packedFiles.has(file), `${subpath} target ${value} is missing from archive`)
      const targetStat = await stat(join(root, value))
      assert.equal(targetStat.isFile(), true)
    }
  }
  assert.ok(![...packedFiles].some((path) => /^(build\/bin|build\/tests)\//.test(path)))
  console.log(
    `Built archive ${manifest.name}@${manifest.version}: ${packedFiles.size} exact files passed.`
  )
} finally {
  await rm(archiveRoot, { recursive: true, force: true })
}
