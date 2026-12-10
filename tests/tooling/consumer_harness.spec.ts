import { randomBytes } from 'node:crypto'
import { test } from '@japa/runner'
import { runConsumerCommand, setConsumerSecret } from '../../bin/helpers/consumer_harness.ts'

test.group('Consumer command output', () => {
  test('redacts inherited database credentials from command output and failures', ({ assert }) => {
    const password = randomBytes(24).toString('hex')
    setConsumerSecret(password)
    let failure: unknown
    try {
      runConsumerCommand(
        process.execPath,
        ['-e', 'process.stdout.write(process.env.DB_PASSWORD); process.exitCode = 1'],
        process.cwd(),
        { ...process.env, DB_PASSWORD: password }
      )
    } catch (error) {
      failure = error
    }

    if (!(failure instanceof Error)) throw failure
    assert.include(failure.message, '[REDACTED]')
    assert.notInclude(failure.message, password)
  })
})
