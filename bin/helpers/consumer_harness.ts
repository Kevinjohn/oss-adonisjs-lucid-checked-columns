import { spawn, type ChildProcess } from 'node:child_process'

const signalExitCodes = { SIGINT: 130, SIGTERM: 143 } as const
type InterruptSignal = keyof typeof signalExitCodes
let interruptedBy: InterruptSignal | undefined
let stopActiveCommand: (() => void) | undefined

/** Install interruption handling for the CLI entrypoint only. */
export function installConsumerCliSignals() {
  for (const signal of Object.keys(signalExitCodes) as InterruptSignal[]) {
    process.on(signal, () => {
      interruptedBy ??= signal
      stopActiveCommand?.()
    })
  }
}

function signalCommand(child: ChildProcess, signal: NodeJS.Signals) {
  const pid = child.pid
  if (!pid || pid <= 1) return
  try {
    if (process.platform === 'win32') child.kill(signal)
    else process.kill(-pid, signal)
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'ESRCH')) throw error
  }
}

function commandIsAlive(child: ChildProcess) {
  if (!child.pid || child.pid <= 1) return false
  if (process.platform === 'win32') {
    return child.exitCode === null && child.signalCode === null
  }
  try {
    process.kill(-child.pid, 0)
    return true
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ESRCH') return false
    throw error
  }
}

async function waitForCommandExit(child: ChildProcess, timeout: number) {
  const deadline = Date.now() + timeout
  while (commandIsAlive(child)) {
    if (Date.now() >= deadline) return false
    await new Promise((resolve) => setTimeout(resolve, 40))
  }
  return true
}

async function stopCommand(child: ChildProcess, grace: number) {
  signalCommand(child, 'SIGTERM')
  if (await waitForCommandExit(child, grace)) return
  signalCommand(child, 'SIGKILL')
  if (!(await waitForCommandExit(child, 2_000))) {
    throw new Error('The owned consumer command group did not exit after SIGKILL')
  }
}

function currentSecrets(environment: NodeJS.ProcessEnv = process.env) {
  return new Set(
    Object.entries(environment)
      .filter(
        ([name, value]) =>
          value &&
          /(?:PASSWORD|PASSWD|SECRET|TOKEN|API_KEY|PRIVATE_KEY|APP_KEY|DATABASE_URL|DB_URL)$/i.test(
            name
          )
      )
      .map(([, value]) => value as string)
  )
}

/** Redact environment credentials from output and caught errors at emission time. */
export function sanitizeConsumerOutput(
  value: unknown,
  environment: NodeJS.ProcessEnv = process.env
) {
  let output = String(value)
  for (const secret of [...currentSecrets(environment)].sort((a, b) => b.length - a.length)) {
    output = output.split(secret).join('[REDACTED]')
  }
  return output
}

/** Return a caught error message without a stack or unredacted environment values. */
export function sanitizeConsumerError(error: unknown): string {
  if (error instanceof AggregateError) {
    return sanitizeConsumerOutput(
      `${error.message}: ${[...error.errors].map(sanitizeConsumerError).join('; ')}`
    )
  }
  if (error instanceof Error) {
    const cause = 'cause' in error ? error.cause : undefined
    const message = sanitizeConsumerOutput(error.message)
    return cause === undefined ? message : `${message}; caused by: ${sanitizeConsumerError(cause)}`
  }
  return sanitizeConsumerOutput(error)
}

/** Stop starting work after a signal while allowing the caller's cleanup to finish. */
export function assertConsumerActive() {
  if (interruptedBy) throw new Error(`Consumer run interrupted by ${interruptedBy}`)
}

/** Return the exit code for a signal received during the run, if any. */
export function consumerInterruptionExitCode() {
  return interruptedBy && signalExitCodes[interruptedBy]
}

/** Run one child command, retaining redacted output and useful failure details. */
export async function runConsumerCommand(
  command: string,
  args: string[],
  cwd: string,
  environment: NodeJS.ProcessEnv = process.env
) {
  assertConsumerActive()
  const child = spawn(command, args, {
    cwd,
    env: environment,
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
  })
  // Give the managed launcher time to stop its own process group and remove Docker resources.
  const terminationGrace = command === 'bash' && args[0] === 'bin/pg.sh' ? 45_000 : 1_000
  let stopping: Promise<void> | undefined
  let terminationFailure: unknown
  let timedOut = false
  const stop = () => {
    stopping ??= stopCommand(child, terminationGrace).catch((error: unknown) => {
      terminationFailure = error
    })
  }
  stopActiveCommand = stop
  const deadline = setTimeout(() => {
    timedOut = true
    stop()
  }, 10 * 60_000)
  let stdout = ''
  let stderr = ''
  child.stdout?.setEncoding('utf8').on('data', (chunk: string) => {
    stdout += chunk
  })
  child.stderr?.setEncoding('utf8').on('data', (chunk: string) => {
    stderr += chunk
  })
  const outcome = await new Promise<{
    code: number | null
    signal: NodeJS.Signals | null
    error?: Error
  }>((resolve) => {
    child.once('error', (error) => resolve({ code: null, signal: null, error }))
    child.once('close', (code, signal) => resolve({ code, signal }))
  })
  clearTimeout(deadline)
  // The direct child can close while descendants without inherited stdio are still alive.
  await stopping
  if (stopActiveCommand === stop) stopActiveCommand = undefined
  const combined = `${stdout}${stderr}`
  const output = sanitizeConsumerOutput(combined, environment)
  if (output) process.stdout.write(output)
  if (terminationFailure) throw terminationFailure
  assertConsumerActive()
  if (timedOut) throw new Error('Consumer command exceeded its time limit')
  if (outcome.error || outcome.code !== 0) {
    const reason = outcome.error
      ? sanitizeConsumerError(outcome.error)
      : `exit ${outcome.code ?? `signal ${outcome.signal ?? 'unknown'}`}`
    throw new Error(
      sanitizeConsumerOutput(
        `${command} ${args.join(' ')} failed (${reason}); output: ${output.slice(-6000)}`,
        environment
      )
    )
  }
  return stdout
}
