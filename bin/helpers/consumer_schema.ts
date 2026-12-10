import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'

type PostgresClientOptions = {
  host?: string
  port?: number
  user?: string
  password?: string
  database: string
  connectionTimeoutMillis: number
  statement_timeout: number
  query_timeout: number
  ssl?: boolean | { rejectUnauthorized?: boolean }
}

type PostgresClient = {
  connect(): Promise<void>
  on(event: 'error', listener: (error: Error) => void): void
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
    connectionTimeoutMillis: 10_000,
    statement_timeout: 10_000,
    query_timeout: 12_000,
    ssl: ssl ? (ssl === 'true' ? true : ssl === 'false' ? false : JSON.parse(ssl)) : undefined,
  })
}

function combineFailure(previous: unknown, next: unknown) {
  return previous
    ? new AggregateError([previous, next], 'PostgreSQL consumer cleanup failed')
    : next
}

async function withPostgresClient<T>(
  environment: NodeJS.ProcessEnv,
  action: (client: PostgresClient) => Promise<T>
) {
  const client = createPostgresClient(environment)
  let connectionFailure: Error | undefined
  client.on('error', (error) => {
    connectionFailure = error
  })
  try {
    await client.connect()
    const result = await action(client)
    if (connectionFailure) throw connectionFailure
    return result
  } finally {
    await client.end()
  }
}

/** Run one packed consumer in a PostgreSQL 16 schema that this gate removes. */
export async function withConsumerPostgresSchema<T>(
  environment: NodeJS.ProcessEnv,
  action: (environment: NodeJS.ProcessEnv) => Promise<T>
) {
  if (environment.DB_CLIENT !== 'pg') return action(environment)

  const schema = `checked_columns_consumer_${randomUUID().replaceAll('-', '')}`
  const owner = randomUUID()
  let creationAttempted = false
  let result!: T
  let failure: unknown
  try {
    await withPostgresClient(environment, async (client) => {
      const { rows } = await client.query<{ server_version_num: string }>('SHOW server_version_num')
      const major = Math.floor(Number(rows[0].server_version_num) / 10_000)
      assert.equal(major, 16, `The PostgreSQL consumer gate needs PostgreSQL 16; found ${major}`)
      creationAttempted = true
      // A reported connection failure can arrive after the server commits both statements.
      await client.query(`CREATE SCHEMA "${schema}"; COMMENT ON SCHEMA "${schema}" IS '${owner}'`)
    })
    result = await action({ ...environment, DB_SCHEMA: schema })
    await withPostgresClient(environment, async (client) => {
      const tables = await client.query<{ tablename: string }>(
        'SELECT tablename FROM pg_tables WHERE schemaname = $1 AND tablename = $2',
        [schema, 'release_records']
      )
      assert.equal(tables.rows.length, 1, `No release_records table in consumer schema ${schema}`)
    })
  } catch (error) {
    failure = new Error(`PostgreSQL consumer schema ${schema} failed`, { cause: error })
  }

  try {
    if (creationAttempted) {
      await withPostgresClient(environment, async (client) => {
        const { rows } = await client.query<{ owner: string }>(
          "SELECT obj_description(oid, 'pg_namespace') AS owner FROM pg_namespace WHERE nspname = $1",
          [schema]
        )
        if (rows[0]?.owner === owner) await client.query(`DROP SCHEMA "${schema}" CASCADE`)
      })
    }
  } catch (error) {
    failure = combineFailure(
      failure,
      new Error(`Could not drop PostgreSQL consumer schema ${schema}`, { cause: error })
    )
  }
  if (failure) throw failure
  return result
}
