import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'

type PostgresClientOptions = {
  host?: string
  port?: number
  user?: string
  password?: string
  database: string
  ssl?: boolean | { rejectUnauthorized?: boolean }
}

type PostgresClient = {
  connect(): Promise<void>
  query<Row = Record<string, unknown>>(sql: string, values?: unknown[]): Promise<{ rows: Row[] }>
  end(): Promise<void>
}

const { Client } = createRequire(import.meta.url)('pg') as {
  Client: new (options: PostgresClientOptions) => PostgresClient
}

function createPostgresClient(environment: NodeJS.ProcessEnv) {
  assert.ok(environment.DB_DATABASE, 'DB_DATABASE is required for the PostgreSQL consumer gate')
  const ssl = environment.DB_SSL
  return new Client({
    host: environment.DB_HOST,
    port: environment.DB_PORT ? Number(environment.DB_PORT) : undefined,
    user: environment.DB_USER,
    password: environment.DB_PASSWORD,
    database: environment.DB_DATABASE,
    ssl: ssl ? (ssl === 'true' ? true : ssl === 'false' ? false : JSON.parse(ssl)) : undefined,
  })
}

function combineFailure(previous: unknown, next: unknown) {
  return previous
    ? new AggregateError([previous, next], 'PostgreSQL consumer cleanup failed')
    : next
}

/** Run one packed consumer in a PostgreSQL 16 schema that this gate removes. */
export async function withConsumerPostgresSchema<T>(
  environment: NodeJS.ProcessEnv,
  action: (environment: NodeJS.ProcessEnv) => Promise<T>
) {
  if (environment.DB_CLIENT !== 'pg') return action(environment)

  const schema = `checked_columns_consumer_${randomUUID().replaceAll('-', '')}`
  const client = createPostgresClient(environment)
  let created = false
  let result!: T
  let failure: unknown
  try {
    await client.connect()
    const { rows } = await client.query<{ server_version_num: string }>('SHOW server_version_num')
    const major = Math.floor(Number(rows[0].server_version_num) / 10_000)
    assert.equal(major, 16, `The PostgreSQL consumer gate needs PostgreSQL 16; found ${major}`)
    await client.query(`CREATE SCHEMA "${schema}"`)
    created = true
    await client.query(`SET search_path TO "${schema}"`)
    const context = await client.query<{ schema: string }>('SELECT current_schema() AS schema')
    assert.equal(
      context.rows[0]?.schema,
      schema,
      `The PostgreSQL parent connection did not enter isolated schema ${schema}`
    )
    result = await action({
      ...environment,
      DB_SCHEMA: schema,
    })
    const tables = await client.query<{ tablename: string }>(
      'SELECT tablename FROM pg_tables WHERE schemaname = $1 ORDER BY tablename',
      [schema]
    )
    assert.ok(
      tables.rows.some(({ tablename }) => tablename === 'release_records'),
      `The consumer migration did not create release_records in schema ${schema}`
    )
  } catch (error) {
    failure = new Error(`PostgreSQL consumer schema ${schema} failed`, { cause: error })
  }

  try {
    if (created) await client.query(`DROP SCHEMA "${schema}" CASCADE`)
  } catch (error) {
    failure = combineFailure(
      failure,
      new Error(`Could not drop PostgreSQL consumer schema ${schema}`, { cause: error })
    )
  }
  try {
    await client.end()
  } catch (error) {
    failure = combineFailure(failure, error)
  }
  if (failure) throw failure
  return result
}
