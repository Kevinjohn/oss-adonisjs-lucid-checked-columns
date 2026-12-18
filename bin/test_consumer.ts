import { createHash } from 'node:crypto'
import { cp, mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  parseConsumerArguments,
  type Database,
  type Profile,
} from './helpers/consumer_arguments.ts'
import {
  assertConsumerActive,
  consumerInterruptionExitCode,
  installConsumerCliSignals,
  runConsumerCommand,
  sanitizeConsumerError,
} from './helpers/consumer_harness.ts'
import { withConsumerPostgresSchema } from './helpers/consumer_schema.ts'
import {
  suppliedCandidateArchive,
  verifyInstalledCandidate,
  writeConsumerEvidence,
  type CandidateArchive,
} from './helpers/consumer_archive.ts'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const fixture = join(root, 'tests/fixtures/release_consumer')
const packageName = '@kevinjohn/adonisjs-lucid-checked-columns'
const selectors = parseConsumerArguments(process.argv.slice(2))
const needsPostgres = selectors.databases.includes('pg')
const isExternal = process.env.CONSUMER_PG_EXTERNAL === '1'
const isManaged = process.env.CONSUMER_PG_MANAGED === '1'
const sourceManifest = JSON.parse(await readFile(join(root, 'package.json'), 'utf8')) as {
  name: string
  version: string
  packageManager: string
  peerDependencies: Record<string, string>
  exports: Record<string, string | Record<string, string>>
}
const requiredFiles = [
  'bin/test.ts',
  'tests/consumer.spec.ts',
  'model.ts',
  'package.json',
  'pnpm-workspace.yaml',
  'tsconfig.json',
]

function exactFloor(range: string) {
  const floor = range.split('||')[0]?.match(/\d+\.\d+\.\d+/)?.[0]
  if (!floor) throw new Error(`Cannot determine a compatible peer floor from ${range}`)
  return floor
}

function latestSelector(range: string) {
  const alternatives = range.split('||').map((part) => part.trim())
  return alternatives.at(-1) ?? range
}

function versionParts(value: string) {
  const parsed = value.match(/^(\d+)\.(\d+)\.(\d+)/)
  if (!parsed) throw new Error(`Unsupported semantic version: ${value}`)
  return parsed.slice(1).map(Number)
}

function satisfiesPeer(version: string, range: string) {
  const actual = versionParts(version)
  return range.split('||').some((alternative) => {
    const match = alternative.trim().match(/^[\^~]?([0-9]+\.[0-9]+\.[0-9]+)/)
    if (!match) return false
    const minimum = versionParts(match[1])
    const atLeastMinimum =
      actual.some((part, index) => {
        for (let previous = 0; previous < index; previous++) {
          if (actual[previous] !== minimum[previous]) return false
        }
        return part > minimum[index]
      }) || actual.every((part, index) => part === minimum[index])
    if (!atLeastMinimum) return false
    const operator = alternative.trim()[0]
    return operator !== '^' || actual[0] === minimum[0]
  })
}

function cleanEnvironment(
  base: NodeJS.ProcessEnv,
  selected: Database,
  pg: NodeJS.ProcessEnv = {},
  keepExternalPostgresEnvironment = false
) {
  const environment = Object.fromEntries(
    Object.entries(base).filter(
      ([name]) =>
        (keepExternalPostgresEnvironment || !name.startsWith('PG')) &&
        !name.startsWith('DB_') &&
        name !== 'NODE_OPTIONS' &&
        name !== 'NODE_PATH' &&
        name !== 'TS_EXEC_PWD' &&
        name !== 'CONSUMER_PG_MANAGED'
    )
  ) as NodeJS.ProcessEnv
  if (selected === 'pg') {
    Object.assign(environment, {
      DB_CLIENT: 'pg',
      DB_HOST: pg.DB_HOST,
      DB_PORT: pg.DB_PORT,
      DB_USER: pg.DB_USER,
      DB_PASSWORD: pg.DB_PASSWORD,
      DB_DATABASE: pg.DB_DATABASE,
    })
    if (isExternal && base.DB_SSL) environment.DB_SSL = base.DB_SSL
  } else {
    Object.assign(environment, { DB_CLIENT: 'better-sqlite3', DB_DATABASE: ':memory:' })
  }
  return environment
}

function peerProfile(profile: Profile) {
  const peers = sourceManifest.peerDependencies
  const pinned: Record<string, string> = {}
  for (const [name, range] of Object.entries(peers)) {
    pinned[name] = profile === 'floor' ? exactFloor(range) : latestSelector(range)
  }
  // The host's Luxon floor must satisfy Lucid 22.0's peer requirement.
  pinned.luxon = profile === 'floor' ? '3.4.4' : '^3.0.0'
  return pinned
}

async function copyFixture(appRoot: string) {
  await mkdir(appRoot, { recursive: true })
  for (const file of requiredFiles) {
    const destination = join(appRoot, file)
    await mkdir(dirname(destination), { recursive: true })
    await cp(join(fixture, file), destination)
  }
}

async function installConsumer(archive: CandidateArchive, appRoot: string, profile: Profile) {
  await copyFixture(appRoot)
  const manifestPath = join(appRoot, 'package.json')
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8')) as {
    packageManager?: string
    dependencies: Record<string, string>
    devDependencies: Record<string, string>
  }
  const peers = peerProfile(profile)
  manifest.packageManager = sourceManifest.packageManager
  for (const name of ['@adonisjs/core', '@adonisjs/lucid', 'luxon']) {
    manifest.dependencies[name] = peers[name]
  }
  manifest.devDependencies.typescript = peers.typescript
  manifest.dependencies[packageName] = `file:${archive.path}`
  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`)

  const packageManagerVersion = sourceManifest.packageManager.split('@').at(-1)
  const pnpmVersionOutput = await runConsumerCommand('pnpm', ['--version'], appRoot)
  const pnpmVersion = pnpmVersionOutput.trim()
  if (pnpmVersion !== packageManagerVersion) {
    throw new Error(`Expected pnpm ${packageManagerVersion}; installed ${pnpmVersion}`)
  }
  const installerEnvironment = cleanEnvironment(process.env, 'sqlite')
  await runConsumerCommand(
    'pnpm',
    ['install', '--no-frozen-lockfile'],
    appRoot,
    installerEnvironment
  )

  const installedManifest = JSON.parse(
    await readFile(join(appRoot, 'node_modules', packageName, 'package.json'), 'utf8')
  ) as {
    name?: string
    version?: string
    exports?: Record<string, string | Record<string, string>>
  }
  if (
    installedManifest.name !== sourceManifest.name ||
    installedManifest.version !== sourceManifest.version ||
    JSON.stringify(installedManifest.exports) !== JSON.stringify(sourceManifest.exports)
  ) {
    throw new Error(
      `Installed candidate metadata mismatch: ${installedManifest.name}@${installedManifest.version}`
    )
  }
  await verifyInstalledCandidate(
    archive,
    await realpath(join(appRoot, 'node_modules', packageName))
  )
  await runConsumerCommand('pnpm', ['exec', 'tsc'], appRoot, installerEnvironment)
  const actualVersions: Record<string, string> = {}
  for (const name of ['@adonisjs/core', '@adonisjs/lucid', 'luxon', 'typescript']) {
    const installed = JSON.parse(
      await readFile(join(appRoot, 'node_modules', name, 'package.json'), 'utf8')
    ) as { version: string }
    actualVersions[name] = installed.version
    if (profile === 'floor' && installed.version !== exactFloor(peers[name] ?? '')) {
      throw new Error(`Expected ${name} floor ${peers[name]}, installed ${installed.version}`)
    }
    if (profile === 'latest' && peers[name] && !satisfiesPeer(installed.version, peers[name])) {
      throw new Error(`Installed ${name}@${installed.version} does not satisfy ${peers[name]}`)
    }
  }
  const candidateContextPath = join(appRoot, 'candidate_context_check.mjs')
  const candidateContextSource = `import assert from 'node:assert/strict'
import { existsSync, readFileSync, realpathSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const candidateName = ${JSON.stringify(packageName)}
const expected = ${JSON.stringify(actualVersions)}
const candidateRoot = realpathSync(join(import.meta.dirname, 'node_modules', candidateName))
const manifestPath = join(candidateRoot, 'package.json')
const candidate = JSON.parse(readFileSync(manifestPath, 'utf8'))
assert.equal(candidate.name, candidateName)
assert.equal(candidate.version, ${JSON.stringify(sourceManifest.version)})
const importer = pathToFileURL(manifestPath)

function readPackageVersion(url, name) {
  let directory = dirname(fileURLToPath(url))
  while (directory !== dirname(directory)) {
    const path = join(directory, 'package.json')
    if (existsSync(path)) {
      const manifest = JSON.parse(readFileSync(path, 'utf8'))
      if (manifest.name === name) return manifest.version
    }
    directory = dirname(directory)
  }
  throw new Error('Could not locate installed manifest for ' + name)
}

for (const name of ['@adonisjs/core', '@adonisjs/lucid', 'typescript']) {
  const resolved = import.meta.resolve(name, importer)
  assert.equal(readPackageVersion(resolved, name), expected[name], 'Candidate peer mismatch for ' + name)
}
const lucidEntry = import.meta.resolve('@adonisjs/lucid', importer)
const lucidLuxon = import.meta.resolve('luxon', lucidEntry)
assert.equal(readPackageVersion(lucidLuxon, 'luxon'), expected.luxon, 'Lucid Luxon peer mismatch')
assert.throws(() => import.meta.resolve('@adonisjs/assembler', importer), { code: 'ERR_MODULE_NOT_FOUND' })
`
  await writeFile(candidateContextPath, candidateContextSource)
  await runConsumerCommand(
    process.execPath,
    ['--experimental-import-meta-resolve', candidateContextPath],
    appRoot,
    installerEnvironment
  )
  const lucidManifest = JSON.parse(
    await readFile(join(appRoot, 'node_modules', '@adonisjs/lucid', 'package.json'), 'utf8')
  ) as { peerDependencies?: Record<string, string> }
  const luxonRange = lucidManifest.peerDependencies?.luxon
  if (!luxonRange || !satisfiesPeer(actualVersions.luxon, luxonRange)) {
    throw new Error(
      `Installed Luxon ${actualVersions.luxon} does not satisfy Lucid's ${luxonRange ?? 'missing'} peer range`
    )
  }
  console.log(`Consumer peers (${profile}): ${JSON.stringify(actualVersions)}`)
  return cleanEnvironment(process.env, 'sqlite')
}

async function runDatabase(appRoot: string, selected: Database) {
  const environment = cleanEnvironment(process.env, selected, process.env, isExternal)
  await withConsumerPostgresSchema(environment, async (isolatedEnvironment) => {
    await runConsumerCommand(process.execPath, ['build/bin/test.js'], appRoot, isolatedEnvironment)
  })
}

installConsumerCliSignals()
let temporaryRoot = ''
let failure: unknown
try {
  if (needsPostgres && !isExternal && !isManaged) {
    const launcherEnvironment = cleanEnvironment(process.env, 'sqlite')
    for (const selector of ['DB_CONTAINER', 'DB_PORT']) {
      if (process.env[selector]) launcherEnvironment[selector] = process.env[selector]
    }
    await runConsumerCommand(
      'bash',
      ['bin/pg.sh', 'consumer', ...process.argv.slice(2)],
      root,
      launcherEnvironment
    )
  } else {
    if (needsPostgres && isExternal && !process.env.DB_DATABASE) {
      throw new Error('External PostgreSQL consumer runs require an explicit DB_DATABASE')
    }
    assertConsumerActive()
    temporaryRoot = await mkdtemp(join(tmpdir(), 'checked-columns-consumer-'))
    let archive = await suppliedCandidateArchive(sourceManifest.name, sourceManifest.version)
    if (!archive) {
      await runConsumerCommand('pnpm', ['build'], root)
      const packRoot = join(temporaryRoot, 'package')
      await mkdir(packRoot)
      await runConsumerCommand('pnpm', ['pack', '--pack-destination', packRoot], root)
      const archiveEntries = await readdir(packRoot)
      if (archiveEntries.length !== 1 || !archiveEntries[0].endsWith('.tgz')) {
        throw new Error(`Expected one package archive; found ${archiveEntries.length}`)
      }
      const path = join(packRoot, archiveEntries[0])
      archive = {
        path,
        sha256: createHash('sha256')
          .update(await readFile(path))
          .digest('hex'),
        name: sourceManifest.name,
        version: sourceManifest.version,
      }
    }
    for (const profile of selectors.profiles) {
      assertConsumerActive()
      const appRoot = join(temporaryRoot, profile)
      await installConsumer(archive, appRoot, profile)
      for (const selected of selectors.databases) {
        await runDatabase(appRoot, selected)
        console.log(`Installed consumer passed (${profile}, ${selected})`)
        await writeConsumerEvidence(archive, profile, selected)
      }
    }
  }
} catch (error) {
  failure = error
} finally {
  if (temporaryRoot) {
    try {
      await rm(temporaryRoot, { recursive: true, force: true })
    } catch (error) {
      failure = failure
        ? new AggregateError([failure, error], 'Consumer temporary directory cleanup failed')
        : error
    }
  }
}
if (failure) {
  console.error(`Consumer gate failed: ${sanitizeConsumerError(failure)}`)
  process.exitCode = 1
}
process.exitCode = consumerInterruptionExitCode() ?? process.exitCode
