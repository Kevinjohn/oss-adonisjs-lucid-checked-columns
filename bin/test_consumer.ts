import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  parseConsumerArguments,
  type Database,
  type Profile,
} from './helpers/consumer_arguments.ts'
import {
  consumerInterruptionExitCode,
  runConsumerCommand,
  sanitizeConsumerError,
} from './helpers/consumer_harness.ts'
import { startConsumerPostgres, stopConsumerPostgres } from './helpers/consumer_postgres.ts'
import { withConsumerPostgresSchema } from './helpers/consumer_schema.ts'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const packageName = '@kevinjohn/adonisjs-lucid-checked-columns'
const fixture = join(root, 'tests/fixtures/release_consumer')
const pnpmStore = runConsumerCommand('pnpm', ['store', 'path'], root).trim()
const temporaryRoot = await mkdtemp(join(tmpdir(), 'checked-columns-consumer-'))
const { profiles, databases } = parseConsumerArguments(process.argv.slice(2))
const postgresNeeded = databases.includes('pg')

type ConsumerManifest = {
  packageManager?: string
  dependencies: Record<string, string>
  devDependencies: Record<string, string>
}

function manifestForProfile(manifest: ConsumerManifest, profile: Profile) {
  manifest.packageManager = 'pnpm@11.23.0'
  if (profile === 'floor') {
    manifest.dependencies['@adonisjs/core'] = '7.0.0'
    manifest.dependencies['@adonisjs/lucid'] = '22.0.0'
    manifest.dependencies.luxon = '3.4.4'
    manifest.devDependencies.typescript = '5.9.3'
  } else {
    manifest.dependencies['@adonisjs/core'] = '^7.0.0'
    manifest.dependencies['@adonisjs/lucid'] = '^22.0.0'
    manifest.dependencies.luxon = '^3.0.0'
    manifest.devDependencies.typescript = '^6.0.3'
  }
  return manifest
}

async function installConsumer(archive: string, profile: Profile) {
  const appRoot = join(temporaryRoot, profile)
  await cp(fixture, appRoot, { recursive: true })
  const manifestPath = join(appRoot, 'package.json')
  const manifest = manifestForProfile(
    JSON.parse(await readFile(manifestPath, 'utf8')) as ConsumerManifest,
    profile
  )
  manifest.dependencies[packageName] = `file:${archive}`
  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`)

  const packageVersion = runConsumerCommand('pnpm', ['--version'], appRoot).trim()
  if (packageVersion !== '11.23.0')
    throw new Error(`Expected pnpm 11.23.0, found ${packageVersion}`)
  await rm(join(appRoot, 'pnpm-lock.yaml'), { force: true })
  runConsumerCommand('pnpm', ['install', '--no-frozen-lockfile'], appRoot, {
    ...process.env,
    npm_config_store_dir: pnpmStore,
  })
  const installedManifest = JSON.parse(
    await readFile(join(appRoot, 'node_modules', packageName, 'package.json'), 'utf8')
  ) as { name?: string }
  if (installedManifest.name !== packageName)
    throw new Error('Packed package metadata did not install')
  runConsumerCommand(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `for (const path of ['${packageName}', '${packageName}/types']) await import(path); try { await import('${packageName}/src/json_column'); throw new Error('internal path resolved') } catch (error) { if (error.code !== 'ERR_PACKAGE_PATH_NOT_EXPORTED') throw error }`,
    ],
    appRoot
  )
  runConsumerCommand(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      "try { import.meta.resolve('@adonisjs/assembler'); throw new Error('The consumer unexpectedly installed @adonisjs/assembler') } catch (error) { if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error }",
    ],
    appRoot
  )
  runConsumerCommand('pnpm', ['smoke'], appRoot)

  const versions = Object.fromEntries(
    await Promise.all(
      ['@adonisjs/core', '@adonisjs/lucid', 'typescript'].map(async (name) => {
        const installed = JSON.parse(
          await readFile(join(appRoot, 'node_modules', name, 'package.json'), 'utf8')
        ) as { version: string }
        return [name, installed.version] as const
      })
    )
  )
  if (
    profile === 'floor' &&
    (versions['@adonisjs/core'] !== '7.0.0' ||
      versions['@adonisjs/lucid'] !== '22.0.0' ||
      versions.typescript !== '5.9.3')
  ) {
    throw new Error(`Peer floor was not installed: ${JSON.stringify(versions)}`)
  }
  console.log(`Consumer peers (${profile}): ${JSON.stringify(versions)}`)
  return appRoot
}

async function runDatabase(appRoot: string, selected: Database, pgEnvironment: NodeJS.ProcessEnv) {
  const appEnvironment: NodeJS.ProcessEnv = {
    ...process.env,
    ...(selected === 'pg' ? pgEnvironment : {}),
    DB_CLIENT: selected === 'pg' ? 'pg' : 'better-sqlite3',
    DB_DATABASE: selected === 'sqlite' ? ':memory:' : pgEnvironment.DB_DATABASE,
  }
  await withConsumerPostgresSchema(appEnvironment, async (environment) => {
    runConsumerCommand(process.execPath, ['build/consumer.js'], appRoot, environment)
  })
}

let pgEnvironment: NodeJS.ProcessEnv = {}
let archive = ''
try {
  runConsumerCommand('pnpm', ['build'], root)
  const packRoot = join(temporaryRoot, 'package')
  await mkdir(packRoot)
  runConsumerCommand('pnpm', ['pack', '--pack-destination', packRoot], root)
  const archiveEntries = await readdir(packRoot)
  if (archiveEntries.length !== 1 || !archiveEntries[0].endsWith('.tgz')) {
    throw new Error(`Expected one package archive; found ${archiveEntries.length}`)
  }
  archive = join(packRoot, archiveEntries[0])
  if (postgresNeeded) pgEnvironment = await startConsumerPostgres()

  for (const profile of profiles) {
    const appRoot = await installConsumer(archive, profile)
    for (const selected of databases) {
      await runDatabase(appRoot, selected, pgEnvironment)
      console.log(`Installed consumer passed (${profile}, ${selected})`)
    }
  }
} catch (error) {
  console.error(`Consumer gate failed: ${sanitizeConsumerError(error)}`)
  process.exitCode = 1
} finally {
  try {
    stopConsumerPostgres()
  } catch (error) {
    console.error(`Consumer cleanup failed: ${sanitizeConsumerError(error)}`)
    process.exitCode = 1
  }
  await rm(temporaryRoot, { recursive: true, force: true })
}

process.exitCode = consumerInterruptionExitCode() ?? process.exitCode
