import { randomBytes } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { assertConsumerActive, setConsumerSecret } from './consumer_harness.ts'

const containerName = process.env.DB_CONTAINER ?? 'checked-columns-consumer-pg16'
const port = process.env.DB_PORT ?? '55453'
let ownedContainer = ''
let password = ''
let user = ''

function docker(args: string[]) {
  return spawnSync('docker', args, { encoding: 'utf8' })
}

/** Start the uniquely named PostgreSQL 16 container used by this consumer run. */
export async function startConsumerPostgres() {
  if (process.env.CONSUMER_PG_EXTERNAL === '1') {
    setConsumerSecret(process.env.DB_PASSWORD ?? '')
    return {
      DB_CLIENT: 'pg',
      DB_HOST: process.env.DB_HOST ?? '127.0.0.1',
      DB_PORT: process.env.DB_PORT ?? port,
      DB_USER: process.env.DB_USER,
      DB_PASSWORD: process.env.DB_PASSWORD,
      DB_DATABASE: process.env.DB_DATABASE,
    }
  }

  const existing = docker(['container', 'inspect', containerName])
  assertConsumerActive()
  if (existing.status === 0)
    throw new Error(`Refusing to reuse existing container ${containerName}`)
  user = `consumer_${randomBytes(6).toString('hex')}`
  password = randomBytes(32).toString('base64url')
  setConsumerSecret(password)
  const created = docker([
    'container',
    'create',
    '--name',
    containerName,
    '--label',
    `org.kevinjohn.checked-columns.consumer=${randomBytes(12).toString('hex')}`,
    '--publish',
    `127.0.0.1:${port}:5432`,
    '--env',
    `POSTGRES_USER=${user}`,
    '--env',
    `POSTGRES_PASSWORD=${password}`,
    '--env',
    'POSTGRES_DB=package_test',
    'postgres:16',
  ])
  if (created.status !== 0 || !created.stdout.trim()) {
    throw new Error('Could not create the consumer PostgreSQL 16 container')
  }
  ownedContainer = created.stdout.trim()
  assertConsumerActive()
  if (docker(['container', 'start', ownedContainer]).status !== 0) {
    throw new Error('Could not start the consumer PostgreSQL 16 container')
  }
  for (let attempt = 0; attempt < 30; attempt++) {
    assertConsumerActive()
    const ready = docker([
      'exec',
      containerName,
      'pg_isready',
      '-q',
      '-U',
      user,
      '-d',
      'package_test',
    ])
    if (ready.status === 0) break
    await new Promise((resolve) => setTimeout(resolve, 1000))
    if (attempt === 29) throw new Error('Consumer PostgreSQL 16 did not become ready')
  }
  return {
    DB_CLIENT: 'pg',
    DB_HOST: '127.0.0.1',
    DB_PORT: port,
    DB_USER: user,
    DB_PASSWORD: password,
    DB_DATABASE: 'package_test',
  }
}

/** Remove the container only when this process created it. */
export function stopConsumerPostgres() {
  if (!ownedContainer) return
  const removed = docker(['container', 'rm', '--force', ownedContainer])
  if (removed.status !== 0) throw new Error(`Could not remove owned container ${containerName}`)
  ownedContainer = ''
}
