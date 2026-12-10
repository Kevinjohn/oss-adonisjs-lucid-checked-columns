import { randomBytes } from 'node:crypto'
import { test } from '@japa/runner'
import { runConsumerCommand, sanitizeConsumerError } from '../../bin/helpers/consumer_harness.ts'

test.group('Consumer command output', () => {
  test('redacts credentials added after helper import from output and failures', async ({
    assert,
  }) => {
    const password = randomBytes(24).toString('hex')
    let output = ''
    const originalWrite = process.stdout.write
    process.stdout.write = ((chunk: string | Uint8Array) => {
      output += String(chunk)
      return true
    }) as typeof process.stdout.write
    let failure: unknown
    try {
      const harnessUrl = new URL('../../bin/helpers/consumer_harness.ts', import.meta.url).href
      await runConsumerCommand(
        process.execPath,
        [
          '-e',
          `await import(${JSON.stringify(harnessUrl)}); process.stdout.write(process.env.DB_PASSWORD); process.stderr.write(process.env.DB_PASSWORD); process.exitCode = 1`,
        ],
        process.cwd(),
        { ...process.env, DB_PASSWORD: password }
      )
    } catch (error) {
      failure = error
    } finally {
      process.stdout.write = originalWrite
    }
    if (!(failure instanceof Error)) throw failure
    assert.include(failure.message, '[REDACTED]')
    assert.include(output, '[REDACTED]')
    assert.notInclude(failure.message, password)
    assert.notInclude(output, password)
  })

  test('does not install process signal handlers when the helper is imported', async ({
    assert,
  }) => {
    const helperUrl = new URL('../../bin/helpers/consumer_harness.ts', import.meta.url).href
    const script = `const before=process.listenerCount('SIGTERM'); await import(${JSON.stringify(helperUrl)}); process.stdout.write(String(process.listenerCount('SIGTERM')===before))`
    const result = await runConsumerCommand(
      process.execPath,
      ['--input-type=module', '-e', script],
      process.cwd()
    )
    assert.equal(result.trim(), 'true')
  })

  test('preserves aggregate cleanup causes while redacting their messages', ({ assert }) => {
    const secret = randomBytes(24).toString('hex')
    const originalPassword = process.env.DB_PASSWORD
    process.env.DB_PASSWORD = secret
    const error = new AggregateError(
      [new Error('drop failed', { cause: new Error(`connection used ${secret}`) })],
      'cleanup failed'
    )
    let message: string
    try {
      message = sanitizeConsumerError(error)
    } finally {
      if (originalPassword === undefined) delete process.env.DB_PASSWORD
      else process.env.DB_PASSWORD = originalPassword
    }
    assert.include(message, 'cleanup failed')
    assert.include(message, 'drop failed')
    assert.include(message, 'caused by:')
    assert.notInclude(message, secret)
  })

  test('finishes cleanup after repeated signals and a TERM-resistant descendant', async ({
    assert,
  }) => {
    const { spawn } = await import('node:child_process')
    const harnessUrl = new URL('../../bin/helpers/consumer_harness.ts', import.meta.url).href
    const descendant = `
      process.on('SIGTERM', () => {})
      process.send('ready')
      setTimeout(() => process.exit(0), 4000)
    `
    const worker = `
      const supervisor = Number(process.argv[1])
      if (supervisor <= 1 || process.ppid !== supervisor) process.exit(1)
      const { spawn } = require('node:child_process')
      const child = spawn(process.execPath, ['-e', ${JSON.stringify(descendant)}], {
        stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
      })
      child.once('message', () => {
        process.stdout.write('descendant ready: ' + child.pid + '\\n')
        process.kill(supervisor, 'SIGTERM')
      })
    `
    const script = `
      import { installConsumerCliSignals, runConsumerCommand, consumerInterruptionExitCode } from ${JSON.stringify(harnessUrl)}
      installConsumerCliSignals()
      const write = process.stdout.write.bind(process.stdout)
      let output = ''
      process.stdout.write = (chunk, ...args) => {
        output += String(chunk)
        return write(chunk, ...args)
      }
      process.once('SIGTERM', () => setTimeout(() => process.kill(process.pid, 'SIGTERM'), 25))
      try {
        await runConsumerCommand(process.execPath, ['-e', ${JSON.stringify(worker)}, String(process.pid)], process.cwd())
      } catch (error) {
        if (error.message !== 'Consumer run interrupted by SIGTERM') throw error
        process.exitCode = consumerInterruptionExitCode() ?? 1
      } finally {
        const pid = Number(output.match(/descendant ready: (\\d+)/)?.[1])
        if (!(pid > 1)) throw new Error('descendant did not report readiness')
        try {
          process.kill(pid, 0)
          throw new Error('descendant still running at cleanup')
        } catch (error) {
          if (error.code !== 'ESRCH') throw error
        }
        process.stdout.write('supervisor ran cleanup\\n')
      }
    `
    const child = spawn(
      process.execPath,
      ['--import=@poppinss/ts-exec', '--input-type=module', '-e', script],
      { cwd: process.cwd(), env: process.env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] }
    )
    let output = ''
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
      output += chunk
    })
    const status = await new Promise<number | null>((resolve, reject) => {
      child.once('error', reject)
      child.once('close', (code) => resolve(code))
    })
    assert.equal(status, 143)
    assert.include(output, 'descendant ready')
    assert.include(output, 'supervisor ran cleanup')
  })
})
