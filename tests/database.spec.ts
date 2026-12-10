import { randomUUID } from 'node:crypto'
import { Emitter } from '@adonisjs/core/events'
import { AppFactory } from '@adonisjs/core/factories/app'
import { LoggerFactory } from '@adonisjs/core/factories/logger'
import { Database } from '@adonisjs/lucid/database'
import { BaseModel, column } from '@adonisjs/lucid/orm'
import { getActiveTest, test } from '@japa/runner'
import {
  errors,
  isArrayOf,
  isBoolean,
  isoDateColumn,
  isoTimestampColumn,
  jsonColumn,
} from '../index.ts'

const dbClient = process.env.DB_CLIENT ?? 'better-sqlite3'
if (dbClient !== 'pg' && dbClient !== 'better-sqlite3') {
  throw new Error(`Unsupported DB_CLIENT: ${dbClient}. Use better-sqlite3 or pg.`)
}

const date = '2028-02-29'
const timestamp = '2028-02-29T10:11:12.345Z'
const jsonStorage =
  dbClient === 'pg' ? (['text', 'json', 'jsonb'] as const) : (['text', 'json'] as const)

async function createFixture(storage: (typeof jsonStorage)[number] = 'text') {
  const activeTest = getActiveTest()
  if (!activeTest) throw new Error('Database fixtures require an active test')

  const app = new AppFactory().create(new URL('../', import.meta.url), () => {})
  const db = new Database(
    {
      connection: dbClient,
      connections: {
        'better-sqlite3': {
          client: 'better-sqlite3',
          connection: { filename: ':memory:' },
        },
        'pg': {
          client: 'pg',
          connection: {
            host: process.env.DB_HOST ?? '127.0.0.1',
            port: Number(process.env.DB_PORT ?? 55435),
            user: process.env.DB_USER ?? 'package_test',
            password: process.env.DB_PASSWORD ?? 'package_test',
            database: process.env.DB_DATABASE ?? 'package_test',
          },
        },
      },
    },
    new LoggerFactory().create(),
    new Emitter(app)
  )

  const tableName = `checked_columns_${randomUUID().replaceAll('-', '')}`
  const client = db.connection()
  let tableCreated = false
  activeTest.cleanup(async () => {
    try {
      if (tableCreated) await client.schema.dropTable(tableName)
    } finally {
      await db.manager.closeAll()
    }
  })
  await client.schema.createTable(tableName, (table) => {
    table.increments('id')
    table[storage]('stored_flags')
    table.text('stored_date')
    table.text('stored_timestamp')
    if (dbClient === 'pg') {
      table.date('native_date')
      table.timestamp('native_timestamp', { useTz: false })
      table.timestamp('native_timestamptz', { useTz: true })
    }
  })
  tableCreated = true
  if (dbClient === 'pg' && storage !== 'text') {
    const typeOf = storage === 'json' ? 'json_typeof' : 'jsonb_typeof'
    await client.rawQuery(
      `ALTER TABLE "${tableName}" ADD CONSTRAINT "${tableName}_stored_flags_array" ` +
        `CHECK (stored_flags IS NULL OR ${typeOf}(stored_flags) = 'array')`
    )
  }

  class Reading extends BaseModel {
    static table = tableName

    @column({ isPrimary: true })
    declare id: number

    @column({
      ...jsonColumn('stale_table', 'stale_column', isArrayOf(isBoolean)),
      columnName: 'stored_flags',
    })
    declare flags: boolean[] | null

    @column({ ...isoDateColumn('stale_table', 'stale_column'), columnName: 'stored_date' })
    declare date: string | null

    @column({
      ...isoTimestampColumn('stale_table', 'stale_column'),
      columnName: 'stored_timestamp',
    })
    declare timestamp: string | null

    @column({ ...isoDateColumn('stale_table', 'stale_column'), columnName: 'native_date' })
    declare nativeDate: string | null

    @column({
      ...isoTimestampColumn('stale_table', 'stale_column'),
      columnName: 'native_timestamp',
    })
    declare nativeTimestamp: string | null

    @column({
      ...isoTimestampColumn('stale_table', 'stale_column'),
      columnName: 'native_timestamptz',
    })
    declare nativeTimestamptz: string | null
  }

  Reading.useAdapter(db.modelAdapter())
  return {
    Reading,
    rows: () => client.from(tableName),
    insertFlags: (value: string) =>
      client.rawQuery(`INSERT INTO "${tableName}" (stored_flags) VALUES (?)`, [value]),
    tableName,
  }
}

test.group(`Checked columns on ${dbClient}`, () => {
  for (const storage of jsonStorage) {
    test(`round-trips an array and SQL null in a ${storage} column`, async ({ assert }) => {
      const { Reading, rows } = await createFixture(storage)
      const flags = [true, false]
      const reading = await Reading.create({ flags })
      const empty = await Reading.create({ flags: null })
      const persisted = await rows().where('id', reading.id).firstOrFail()
      assert.deepEqual(
        persisted.stored_flags,
        dbClient === 'pg' && storage !== 'text' ? flags : JSON.stringify(flags)
      )
      const persistedEmpty = await rows().whereNull('stored_flags').firstOrFail()
      assert.equal(persistedEmpty.id, empty.id)
      assert.isNull(persistedEmpty.stored_flags)
      const hydrated = await Reading.findOrFail(reading.id)
      assert.deepEqual(hydrated.flags, flags)
      const hydratedEmpty = await Reading.findOrFail(empty.id)
      assert.isNull(hydratedEmpty.flags)
    })

    test(`rejects invalid stored JSON in a ${storage} column with its model identity`, async ({
      assert,
    }) => {
      const { Reading, rows, tableName } = await createFixture(storage)
      const reading = await Reading.create({ flags: [true] })
      await rows()
        .where('id', reading.id)
        .update({
          stored_flags: storage === 'text' ? 'malformed JSON' : JSON.stringify([1]),
        })
      const error: unknown = await Reading.findOrFail(reading.id).then(
        () => assert.fail('Hydration should refuse invalid stored JSON'),
        (cause: unknown) => cause
      )
      if (!(error instanceof errors.E_INVALID_PERSISTED_JSON)) throw error
      assert.include(error, {
        code: 'E_INVALID_PERSISTED_JSON',
        table: tableName,
        column: 'stored_flags',
      })
    })

    if (dbClient === 'pg' && storage !== 'text') {
      test(`requires an accepted top-level type for native ${storage} values`, async ({
        assert,
      }) => {
        const { Reading, rows, insertFlags } = await createFixture(storage)
        await Reading.create({ flags: [true] })
        const empty = await Reading.create({ flags: null })
        const nullRows = await rows().whereNull('stored_flags')
        assert.equal(nullRows.length, 1)
        assert.equal(nullRows[0].id, empty.id)

        for (const encoded of [JSON.stringify('[true]'), 'null']) {
          const error: unknown = await insertFlags(encoded).then(
            () => assert.fail('The native JSON top-level type constraint should reject this value'),
            (cause: unknown) => cause
          )
          assert.equal(Reflect.get(error as object, 'code'), '23514')
        }
        const hydratedEmpty = await Reading.findOrFail(empty.id)
        assert.isNull(hydratedEmpty.flags)
      })
    }
  }

  test('round-trips canonical ISO text and null unchanged', async ({ assert }) => {
    const { Reading, rows } = await createFixture()
    const reading = await Reading.create({ date, timestamp })
    const empty = await Reading.create({ date: null, timestamp: null })
    assert.include(await rows().where('id', reading.id).firstOrFail(), {
      stored_date: date,
      stored_timestamp: timestamp,
    })
    const hydrated = await Reading.findOrFail(reading.id)
    assert.equal(hydrated.date, date)
    assert.equal(hydrated.timestamp, timestamp)
    const hydratedEmpty = await Reading.findOrFail(empty.id)
    assert.isNull(hydratedEmpty.date)
    assert.isNull(hydratedEmpty.timestamp)
  })

  test('refuses invalid JSON and ISO saves with their model identities', async ({ assert }) => {
    const { Reading, rows, tableName } = await createFixture()
    const invalidFlags = new Reading()
    Reflect.set(invalidFlags, 'flags', [1])
    const jsonError: unknown = await invalidFlags.save().then(
      () => assert.fail('Saving should refuse invalid JSON'),
      (cause: unknown) => cause
    )
    if (!(jsonError instanceof errors.E_INVALID_JSON_COLUMN_VALUE)) throw jsonError
    assert.include(jsonError, {
      code: 'E_INVALID_JSON_COLUMN_VALUE',
      table: tableName,
      column: 'stored_flags',
    })

    const isoError: unknown = await Reading.create({ date: '2027-02-29' }).then(
      () => assert.fail('Saving should refuse an invalid date'),
      (cause: unknown) => cause
    )
    if (!(isoError instanceof errors.E_INVALID_ISO_COLUMN_VALUE)) throw isoError
    assert.include(isoError, {
      code: 'E_INVALID_ISO_COLUMN_VALUE',
      table: tableName,
      column: 'stored_date',
      kind: 'date',
      direction: 'write',
    })
    assert.isEmpty(await rows())
  })

  test('refuses invalid stored ISO text with its model identity', async ({ assert }) => {
    const { Reading, rows, tableName } = await createFixture()
    const reading = await Reading.create({ timestamp })
    await rows().where('id', reading.id).update({ stored_timestamp: '2028-02-29T10:11:12Z' })
    const error: unknown = await Reading.findOrFail(reading.id).then(
      () => assert.fail('Hydration should refuse an invalid timestamp'),
      (cause: unknown) => cause
    )
    if (!(error instanceof errors.E_INVALID_ISO_COLUMN_VALUE)) throw error
    assert.include(error, {
      code: 'E_INVALID_ISO_COLUMN_VALUE',
      table: tableName,
      column: 'stored_timestamp',
      kind: 'timestamp',
      direction: 'read',
    })
  })

  if (dbClient === 'pg') {
    for (const [type, name, value, kind] of [
      ['DATE', 'native_date', date, 'date'],
      ['TIMESTAMP', 'native_timestamp', '2028-02-29 10:11:12.345', 'timestamp'],
      ['TIMESTAMPTZ', 'native_timestamptz', timestamp, 'timestamp'],
    ] as const) {
      test(`refuses the Date returned by pg for native ${type}`, async ({ assert }) => {
        const { Reading, rows, tableName } = await createFixture()
        const reading = await Reading.create({ date })
        await rows()
          .where('id', reading.id)
          .update({ [name]: value })
        const persisted = await rows().where('id', reading.id).firstOrFail()
        assert.instanceOf(persisted[name], Date)
        const error: unknown = await Reading.findOrFail(reading.id).then(
          () => assert.fail('Hydration should refuse a native Date'),
          (cause: unknown) => cause
        )
        if (!(error instanceof errors.E_INVALID_ISO_COLUMN_VALUE)) throw error
        assert.include(error, {
          code: 'E_INVALID_ISO_COLUMN_VALUE',
          table: tableName,
          column: name,
          kind,
          direction: 'read',
        })
      })
    }
  }
})
