import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from '@japa/runner'
import { IgnitorFactory } from '@adonisjs/core/factories/core/ignitor'
import type { Database } from '@adonisjs/lucid/database'
import '@adonisjs/lucid/database_provider'
import { BaseModel, column } from '@adonisjs/lucid/orm'
import {
  errors,
  isArrayOf,
  isIsoDate,
  isIsoTimestamp,
  isJsonColumn,
  isoDateColumn,
  isoTimestampColumn,
  jsonColumn,
} from '@kevinjohn/adonisjs-lucid-checked-columns'
import { BaseSchema } from '@adonisjs/lucid/schema'
import { type JsonTypePredicate } from '@kevinjohn/adonisjs-lucid-checked-columns/types'

const database = process.env.DB_CLIENT
if (database !== 'pg' && database !== 'better-sqlite3')
  throw new Error(`Unsupported database client: ${database}`)
const appRoot = new URL('../../', import.meta.url)
const ignitor = new IgnitorFactory()
  .withCoreProviders()
  .withCoreConfig()
  .merge({
    rcFileContents: {
      providers: [{ file: () => import('@adonisjs/lucid/database_provider') }],
    },
    config: {
      database: {
        connection: database,
        connections: {
          'better-sqlite3': {
            client: 'better-sqlite3',
            connection: { filename: process.env.DB_DATABASE ?? ':memory:' },
          },
          'pg': {
            client: 'pg',
            connection: {
              host: process.env.DB_HOST,
              port: Number(process.env.DB_PORT),
              user: process.env.DB_USER,
              password: process.env.DB_PASSWORD,
              database: process.env.DB_DATABASE,
              ssl: process.env.DB_SSL
                ? process.env.DB_SSL === 'true'
                  ? true
                  : process.env.DB_SSL === 'false'
                    ? false
                    : JSON.parse(process.env.DB_SSL)
                : undefined,
            },
            searchPath: process.env.DB_SCHEMA ? [process.env.DB_SCHEMA] : undefined,
          },
        },
      },
    },
  })
  .create(appRoot)
const app = ignitor.createApp('console')
let db: Database | undefined

class ConsumerMigration extends BaseSchema {
  async up() {
    this.schema.createTable('release_records', (table) => {
      table.increments('id')
      table.text('labels')
      table.text('date').nullable()
      table.text('timestamp').nullable()
    })
  }

  async down() {
    this.schema.dropTable('release_records')
  }
}

const acceptsLabel: JsonTypePredicate<'verified'> = (value): value is 'verified' =>
  value === 'verified'

class ReleaseRecord extends BaseModel {
  static table = 'release_records'

  @column({ isPrimary: true })
  declare id: number

  @column(jsonColumn('release_records', 'labels', isArrayOf(acceptsLabel)))
  declare labels: 'verified'[] | null

  @column(isoDateColumn('release_records', 'date'))
  declare date: string | null

  @column(isoTimestampColumn('release_records', 'timestamp'))
  declare timestamp: string | null
}

test.group('Installed Checked Columns', () => {
  test('loads the public exports and rejects the private build entry', async () => {
    const name = '@kevinjohn/adonisjs-lucid-checked-columns'
    const manifest = JSON.parse(
      await readFile(new URL(`node_modules/${name}/package.json`, appRoot), 'utf8')
    ) as { exports: Record<string, unknown> }
    for (const subpath of Object.keys(manifest.exports)) await import(name + subpath.slice(1))
    await assert.rejects(import(`${name}/build/index.js`), {
      code: 'ERR_PACKAGE_PATH_NOT_EXPORTED',
    })
    assert.throws(() => import.meta.resolve('@adonisjs/assembler'), {
      code: 'ERR_MODULE_NOT_FOUND',
    })
  })

  test(`migrates and checks stored column values on ${database}`, async () => {
    let migrationApplied = false
    try {
      await app.init()
      await app.boot()
      const service = await import('@adonisjs/lucid/services/db')
      db = service.default
      assert.ok(
        database !== 'pg' || process.env.DB_DATABASE,
        'DB_DATABASE is required for PostgreSQL'
      )
      if (database === 'pg') {
        assert.ok(process.env.DB_SCHEMA, 'DB_SCHEMA is required for the PostgreSQL consumer')
        const result = await db.connection().rawQuery<{
          rows: Array<{ schema: string; server_version_num: string }>
        }>("SELECT current_schema() AS schema, current_setting('server_version_num') AS server_version_num")
        assert.equal(
          result.rows[0]?.schema,
          process.env.DB_SCHEMA,
          'Lucid did not use the isolated schema'
        )
        const major = Math.floor(Number(result.rows[0]?.server_version_num) / 10_000)
        assert.equal(major, 16, `The PostgreSQL consumer needs PostgreSQL 16; found ${major}`)
      }
      await new ConsumerMigration(db.connection(), 'consumer_migration').execUp()
      migrationApplied = true
      const date = '2026-11-19'
      const timestamp = '2026-11-19T12:00:00.000Z'
      assert(isIsoDate(date))
      assert(isIsoTimestamp(timestamp))
      const saved = await ReleaseRecord.create({ labels: ['verified'], date, timestamp })
      const stored = await db.from(ReleaseRecord.table).where('id', saved.id).firstOrFail()
      assert.deepEqual(stored, { id: saved.id, labels: '["verified"]', date, timestamp })
      const loaded = await ReleaseRecord.findOrFail(saved.id)
      assert(isJsonColumn(ReleaseRecord.$getColumn('labels')))
      assert.deepEqual(loaded.labels, ['verified'])
      assert.equal(loaded.date, date)
      assert.equal(loaded.timestamp, timestamp)

      await assert.rejects(
        ReleaseRecord.create({ labels: ['verified'], date: 'invalid', timestamp }),
        {
          code: 'E_INVALID_ISO_COLUMN_VALUE',
        }
      )
      await db.from(ReleaseRecord.table).where('id', saved.id).update({ labels: '{invalid' })
      await assert.rejects(ReleaseRecord.findOrFail(saved.id), (error: unknown) => {
        assert(error instanceof errors.E_INVALID_PERSISTED_JSON)
        assert.equal(error.code, 'E_INVALID_PERSISTED_JSON')
        assert.equal(error.table, 'release_records')
        assert.equal(error.column, 'labels')
        return true
      })
      if (database !== 'pg') {
        await new ConsumerMigration(db.connection(), 'consumer_migration').execDown()
        migrationApplied = false
      }
    } finally {
      try {
        if (migrationApplied && database !== 'pg' && db) {
          await new ConsumerMigration(db.connection(), 'consumer_migration').execDown()
        }
      } finally {
        await ignitor.terminate()
      }
    }
  })
})
