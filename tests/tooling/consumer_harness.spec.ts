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

  test('cancels the active child process group after a CLI signal', async ({ assert }) => {
    const { spawn } = await import('node:child_process')
    const harnessUrl = new URL('../../bin/helpers/consumer_harness.ts', import.meta.url).href
    const script = `import { installConsumerCliSignals, runConsumerCommand, consumerInterruptionExitCode } from ${JSON.stringify(harnessUrl)}; installConsumerCliSignals(); process.stdout.write('READY\\n'); try { await runConsumerCommand(process.execPath, ['-e', 'setInterval(()=>{},1000)'], process.cwd()); } catch { process.exitCode = consumerInterruptionExitCode() ?? 1; }`
    const child = spawn(
      process.execPath,
      ['--import=@poppinss/ts-exec', '--input-type=module', '-e', script],
      { cwd: process.cwd(), env: process.env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] }
    )
    let output = ''
    let signalled = false
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
      output += chunk
      if (!signalled && output.includes('READY')) {
        signalled = true
        process.kill(-child.pid!, 'SIGTERM')
      }
    })
    const status = await new Promise<number | null>((resolve, reject) => {
      child.once('error', reject)
      child.once('close', (code) => resolve(code))
    })
    assert.equal(status, 143)
    assert.ok(output.includes('READY'))
  })
})
