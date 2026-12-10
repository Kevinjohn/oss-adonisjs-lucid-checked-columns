import assert from 'node:assert/strict'
import { AppFactory } from '@adonisjs/core/factories/app'
import { Emitter } from '@adonisjs/core/events'
import { LoggerFactory } from '@adonisjs/core/factories/logger'
import { Database } from '@adonisjs/lucid/database'
import { BaseModel, column } from '@adonisjs/lucid/orm'
import { BaseSchema } from '@adonisjs/lucid/schema'
import {
  errors,
  isArrayOf,
  isBoolean,
  isIsoDate,
  isIsoTimestamp,
  isJsonColumn,
  isoDateColumn,
  isoTimestampColumn,
  jsonColumn,
  type IsoColumnOptions,
  type IsoDate,
  type IsoTimestamp,
  type JsonColumnOptions,
  type JsonTypePredicate as RootTypePredicate,
} from '@kevinjohn/adonisjs-lucid-checked-columns'
import type {
  IsoColumnOptions as SubpathIsoOptions,
  IsoDate as SubpathDate,
  IsoTimestamp as SubpathTimestamp,
  JsonColumnOptions as SubpathJsonOptions,
} from '@kevinjohn/adonisjs-lucid-checked-columns/types'
import { type JsonTypePredicate } from '@kevinjohn/adonisjs-lucid-checked-columns/types'

const database = process.env.DB_CLIENT === 'pg' ? 'pg' : 'better-sqlite3'
const app = new AppFactory().create(new URL('../', import.meta.url), () => {})
const db = new Database(
  {
    connection: database,
    connections: {
      'better-sqlite3': {
        client: 'better-sqlite3',
        connection: { filename: process.env.DB_DATABASE ?? ':memory:' },
      },
      'pg': {
        client: 'pg',
        connection: {
          host: process.env.DB_HOST ?? '127.0.0.1',
          port: Number(process.env.DB_PORT ?? 55453),
          user: process.env.DB_USER,
          password: process.env.DB_PASSWORD,
          database: process.env.DB_DATABASE,
        },
        searchPath: process.env.DB_SCHEMA ? [process.env.DB_SCHEMA] : undefined,
      },
    },
  },
  new LoggerFactory().create(),
  new Emitter(app)
)
BaseModel.useAdapter(db.modelAdapter())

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

type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false
export const sameTypeIdentities: [
  Equal<IsoDate, SubpathDate>,
  Equal<IsoTimestamp, SubpathTimestamp>,
  Equal<IsoColumnOptions<IsoDate>, SubpathIsoOptions<SubpathDate>>,
  Equal<JsonColumnOptions<string[]>, SubpathJsonOptions<string[]>>,
  Equal<RootTypePredicate<IsoDate>, JsonTypePredicate<SubpathDate>>,
] = [true, true, true, true, true]

export function typecheckColumnHooks() {
  // @ts-expect-error JSON preparation requires boolean elements.
  jsonColumn('release_records', 'labels', isArrayOf(isBoolean)).prepare(['true'])
  // @ts-expect-error ISO date preparation requires a date string.
  isoDateColumn('release_records', 'date').prepare(1)
}

let migrationApplied = false
try {
  if (database === 'pg') {
    assert.ok(process.env.DB_SCHEMA, 'DB_SCHEMA is required for the PostgreSQL consumer')
    const result = await db.connection().rawQuery<{
      rows: Array<{ schema: string; server_version_num: string }>
    }>("SELECT current_schema() AS schema, current_setting('server_version_num') AS server_version_num")
    assert.equal(result.rows[0]?.schema, process.env.DB_SCHEMA)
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

  await assert.rejects(ReleaseRecord.create({ labels: ['verified'], date: 'invalid', timestamp }), {
    code: 'E_INVALID_ISO_COLUMN_VALUE',
  })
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
  console.log(`Packed checked columns passed the Lucid ${database} migration and runtime checks.`)
} finally {
  try {
    if (migrationApplied && database !== 'pg') {
      await new ConsumerMigration(db.connection(), 'consumer_migration').execDown()
    }
  } finally {
    await db.manager.closeAll()
  }
}
