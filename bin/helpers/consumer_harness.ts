import { spawnSync } from 'node:child_process'

const signalExitCodes = { SIGINT: 130, SIGTERM: 143 } as const
let interruptedBy: keyof typeof signalExitCodes | undefined
const secrets = new Set(
  Object.entries(process.env)
    .filter(
      ([name, value]) =>
        value &&
        /(?:PASSWORD|PASSWD|SECRET|TOKEN|API_KEY|PRIVATE_KEY|APP_KEY|DATABASE_URL|DB_URL)$/i.test(
          name
        )
    )
    .map(([, value]) => value)
    .filter((value): value is string => Boolean(value))
)

for (const signal of Object.keys(signalExitCodes) as (keyof typeof signalExitCodes)[]) {
  process.on(signal, () => {
    interruptedBy ??= signal
  })
}

/** Track a temporary database secret for output redaction. */
export function setConsumerSecret(value: string) {
  if (value) secrets.add(value)
}

/** Redact environment credentials from output and caught errors. */
export function sanitizeConsumerOutput(value: unknown) {
  let output = String(value)
  for (const secret of [...secrets].sort((a, b) => b.length - a.length)) {
    output = output.split(secret).join('[REDACTED]')
  }
  return output
}

/** Return a caught error message without a stack or unredacted environment values. */
export function sanitizeConsumerError(error: unknown) {
  return sanitizeConsumerOutput(error instanceof Error ? error.message : error)
}

/** Stop starting work after a signal while allowing the caller's cleanup to finish. */
export function assertConsumerActive() {
  if (interruptedBy) throw new Error(`Consumer run interrupted by ${interruptedBy}`)
}

/** Return the exit code for a signal received during the run, if any. */
export function consumerInterruptionExitCode() {
  return interruptedBy && signalExitCodes[interruptedBy]
}

/** Run one child command, retaining its output and useful failure details. */
export function runConsumerCommand(
  command: string,
  args: string[],
  cwd: string,
  environment: NodeJS.ProcessEnv = process.env
) {
  assertConsumerActive()
  const result = spawnSync(command, args, { cwd, env: environment, encoding: 'utf8' })
  const commandOutput = [result.stdout, result.stderr].filter(Boolean).join('')
  const output = sanitizeConsumerOutput(commandOutput)
  if (output) process.stdout.write(output)
  assertConsumerActive()
  if (result.error || result.status !== 0) {
    throw new Error(
      `${command} exited ${result.status ?? 'before starting'}: ${output.slice(-6000)}`
    )
  }
  return result.stdout
}
