import { spawn, type ChildProcess } from 'node:child_process'
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { test } from '@japa/runner'
import { collectExit, isAlive, readChildOutput, waitForFile, waitForPid } from './child_process.ts'
import { fileURLToPath } from 'node:url'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const runnerPath = path.join(repoRoot, 'bin/pg.sh')
const containerId = '0123456789abcdef0123456789abcdef'
const fixturePrefix = 'checked-columns-pg-script-'

type Fixture = {
  directory: string
  bin: string
  created: string
  createStarted: string
  createPid: string
  createTerminated: string
  createFinished: string
  releaseCreate: string
  pullStarted: string
  pullPid: string
  pullTerminated: string
  releasePull: string
  dockerLog: string
  testStarted: string
  testTerminated: string
  releaseTest: string
  blocked: string
  releaseBlocked: string
  invocation: string
  env: NodeJS.ProcessEnv
  child?: ChildProcess
}

function registerFixtureDisposal(
  registerCleanup: (callback: () => Promise<void>) => void,
  disposeFixture: () => Promise<void>
) {
  let disposal: Promise<void> | undefined
  const dispose = () => (disposal ??= disposeFixture())
  let interrupted = false
  const signals = ['SIGHUP', 'SIGINT', 'SIGTERM'] as const
  const onSignal = (signal: NodeJS.Signals) => {
    if (interrupted) return
    interrupted = true
    void dispose()
      .catch((error: unknown) =>
        console.error('Could not remove the PostgreSQL test fixture', error)
      )
      .finally(() => {
        for (const name of signals) process.off(name, onSignal)
        process.kill(process.pid, signal)
      })
  }
  for (const signal of signals) process.on(signal, onSignal)
  registerCleanup(async () => {
    try {
      await dispose()
    } finally {
      for (const signal of signals) process.off(signal, onSignal)
    }
  })
}

async function makeFixture(
  registerCleanup: (callback: () => Promise<void>) => void,
  options: {
    waitForCreate?: boolean
    failCreate?: boolean
    testSignalsParent?: boolean
    testLeavesDescendant?: boolean
    imagePresent?: boolean
    accelerateCreateTimeout?: boolean
    interruptDuringChildRegistration?: boolean
    failPull?: boolean
    emptyCreateId?: boolean
    publishCreate?: boolean
    block?: 'inspect' | 'start' | 'ready' | 'remove' | 'list'
    endpoint?: string
  } = {}
): Promise<Fixture> {
  const directory = await mkdtemp(path.join(os.tmpdir(), fixturePrefix))
  const bin = path.join(directory, 'bin')
  await mkdir(bin)
  const fixture: Fixture = {
    directory,
    bin,
    created: path.join(directory, 'created-container'),
    createStarted: path.join(directory, 'create-started'),
    createPid: path.join(directory, 'create-pid'),
    createTerminated: path.join(directory, 'create-terminated'),
    createFinished: path.join(directory, 'create-finished'),
    releaseCreate: path.join(directory, 'release-create'),
    pullStarted: path.join(directory, 'pull-started'),
    pullPid: path.join(directory, 'pull-pid'),
    pullTerminated: path.join(directory, 'pull-terminated'),
    releasePull: path.join(directory, 'release-pull'),
    dockerLog: path.join(directory, 'docker.log'),
    testStarted: path.join(directory, 'test-started'),
    testTerminated: path.join(directory, 'test-terminated'),
    releaseTest: path.join(directory, 'release-test'),
    blocked: path.join(directory, 'docker-blocked'),
    releaseBlocked: path.join(directory, 'release-docker'),
    invocation: path.join(directory, 'invocation-value'),
    env: {},
  }
  registerFixtureDisposal(registerCleanup, async () => {
    await writeFile(fixture.releaseCreate, '')
    await writeFile(fixture.releasePull, '')
    await writeFile(fixture.releaseTest, '')
    await writeFile(fixture.releaseBlocked, '')
    const child = fixture.child
    if (child?.pid && child.exitCode === null && child.signalCode === null) {
      const closed = new Promise<void>((resolve) => child.once('close', () => resolve()))
      child.kill('SIGTERM')
      await closed
    }
    child?.stdout?.destroy()
    child?.stderr?.destroy()
    await rm(directory, { recursive: true, force: true })
  })

  const dockerScript = [
    '#!/usr/bin/env bash',
    'set -eu',
    'printf \'%s\\n\' "$*" >> "$MOCK_DOCKER_LOG"',
    'wait_for_file() {',
    '  local deadline=$((SECONDS + 10))',
    '  until [[ -e "$1" ]]; do',
    '    ((SECONDS < deadline)) || exit 98',
    '    sleep 0.02',
    '  done',
    '}',
    'pause_if_requested() {',
    '  if [[ "$MOCK_BLOCK" == "$1" ]]; then',
    '    touch "$MOCK_BLOCKED"',
    '    wait_for_file "$MOCK_RELEASE_BLOCKED"',
    '  fi',
    '}',
    'if [[ "$1 $2" == "context inspect" ]]; then echo "$MOCK_ENDPOINT"; exit 0; fi',
    'if [[ "$1 $2" == "image inspect" ]]; then',
    '  pause_if_requested inspect',
    '  if [[ "${MOCK_IMAGE_PRESENT:-1}" == 1 ]]; then exit 0; fi',
    '  echo "image inspect failed" >&2',
    '  exit 1',
    'fi',
    'if [[ "$1 $2" == "image pull" ]]; then',
    '  if [[ "${MOCK_FAIL_PULL:-0}" == 1 ]]; then echo "pull failed" >&2; exit 37; fi',
    '  trap \'touch "$MOCK_PULL_TERMINATED"; exit 0\' TERM',
    '  printf \'%s\\n\' "$$" > "$MOCK_PULL_PID"',
    '  touch "$MOCK_PULL_STARTED"',
    '  wait_for_file "$MOCK_RELEASE_PULL"',
    '  exit 0',
    'fi',
    'if [[ "$1 $2" == "container create" ]]; then',
    '  while (($#)); do',
    '    case "$1 ${2:-}" in',
    '      "--label $MOCK_INVOCATION_LABEL="*) printf \'%s\\n\' "${2#*=}" > "$MOCK_INVOCATION_VALUE" ;;',
    '      "--label $MOCK_OWNER_LABEL="*) printf \'%s\\n\' "$2" > "$MOCK_OWNER_VALUE" ;;',
    '      "--label $MOCK_MODE_LABEL="*) printf \'%s\\n\' "$2" > "$MOCK_MODE_VALUE" ;;',
    '      "--name "*) printf \'%s\\n\' "$2" > "$MOCK_NAME_VALUE" ;;',
    '    esac',
    '    shift',
    '  done',
    '  trap \'touch "$MOCK_CREATE_TERMINATED"; exit 0\' TERM',
    '  printf \'%s\\n\' "$$" > "$MOCK_CREATE_PID"',
    `  if [[ "$MOCK_PUBLISH_CREATE" == 1 ]]; then echo ${containerId} > "$MOCK_CREATED"; fi`,
    '  touch "$MOCK_CREATE_STARTED"',
    '  if [[ "${MOCK_WAIT_FOR_CREATE:-0}" == 1 ]]; then',
    '    wait_for_file "$MOCK_RELEASE_CREATE"',
    '  fi',
    '  touch "$MOCK_CREATE_FINISHED"',
    '  if [[ "${MOCK_FAIL_CREATE:-0}" == 1 ]]; then echo "create failed" >&2; exit 23; fi',
    '  if [[ "${MOCK_EMPTY_CREATE_ID:-0}" == 1 ]]; then exit 0; fi',
    `  echo ${containerId}`,
    '  exit 0',
    'fi',
    'if [[ "$1 $2" == "container start" ]]; then pause_if_requested start; exit 0; fi',
    'if [[ "$1" == exec && "$*" == *pg_isready* ]]; then pause_if_requested ready; exit 0; fi',
    'if [[ "$1" == exec && "$*" == *postgres* ]]; then echo version; exit 0; fi',
    'if [[ "$1 $2 $3" == "container ls -aq" ]]; then',
    '  pause_if_requested list',
    '  [[ -f "$MOCK_CREATED" ]] || exit 0',
    '  owner=false invocation=false name=false mode=false',
    '  while (($#)); do',
    '    if [[ "$1" == --filter ]]; then',
    '      case "$2" in',
    '        label="$MOCK_OWNER_LABEL="*) [[ "$2" == "label=$(cat "$MOCK_OWNER_VALUE")" ]] || exit 0; owner=true ;;',
    '        label="$MOCK_MODE_LABEL="*) [[ "$2" == "label=$(cat "$MOCK_MODE_VALUE")" ]] || exit 0; mode=true ;;',
    '        label="$MOCK_INVOCATION_LABEL="*) [[ "$2" == "label=$MOCK_INVOCATION_LABEL=$(cat "$MOCK_INVOCATION_VALUE")" ]] || exit 0; invocation=true ;;',
    '        name=*) [[ "/$(cat "$MOCK_NAME_VALUE")" =~ ${2#name=} ]] || exit 0; name=true ;;',
    '      esac',
    '    fi',
    '    shift',
    '  done',
    '  if "$owner" && { "$invocation" || { "$name" && "$mode"; }; }; then',
    '    cat "$MOCK_CREATED"',
    '  fi',
    '  exit 0',
    'fi',
    'if [[ "$1 $2 $3" == "container rm -fv" ]]; then',
    '  pause_if_requested remove',
    '  [[ "$4" == "$(cat "$MOCK_CREATED")" ]] || exit 99',
    '  rm -f "$MOCK_CREATED"',
    '  exit 0',
    'fi',
    'exit 0',
  ].join('\n')
  await writeFile(path.join(bin, 'docker'), dockerScript, { mode: 0o755 })
  const pnpmScript = [
    '#!/usr/bin/env bash',
    'set -eu',
    'if [[ "${MOCK_TEST_LEAVES_DESCENDANT:-0}" == 1 ]]; then',
    '  (',
    '    trap \'touch "$MOCK_TEST_TERMINATED"; exit 0\' TERM',
    '    touch "$MOCK_TEST_STARTED"',
    '    for ((attempt=0; attempt<250; attempt++)); do',
    '      [[ ! -e "$MOCK_RELEASE_TEST" ]] || exit 24',
    '      sleep 0.02',
    '    done',
    '  ) </dev/null >/dev/null 2>&1 &',
    '  for ((attempt=0; attempt<250; attempt++)); do',
    '    [[ ! -e "$MOCK_TEST_STARTED" ]] || exit 0',
    '    sleep 0.02',
    '  done',
    '  exit 24',
    'fi',
    'touch "$MOCK_TEST_STARTED"',
    'if [[ "${MOCK_TEST_SIGNALS_PARENT:-0}" == 1 ]]; then',
    '  trap \'touch "$MOCK_TEST_TERMINATED"; exit 0\' TERM',
    '  kill -TERM "$PPID"',
    '  for ((attempt=0; attempt<250; attempt++)); do',
    '    [[ ! -e "$MOCK_RELEASE_TEST" ]] || exit 24',
    '    sleep 0.02',
    '  done',
    '  exit 24',
    'fi',
  ].join('\n')
  await writeFile(path.join(bin, 'pnpm'), pnpmScript, { mode: 0o755 })
  if (options.accelerateCreateTimeout || options.interruptDuringChildRegistration) {
    await writeFile(
      path.join(bin, 'controlled-clock'),
      [
        'if [[ "$0" == */bin/pg.sh ]]; then',
        '  set -T',
        "  trap '",
        '    if [[ "$MOCK_ACCELERATE_CREATE" == 1 && "$BASH_COMMAND" == "(( SECONDS >= deadline ))" && -f "$MOCK_CREATE_STARTED" ]] && (( deadline > SECONDS + 30 )); then',
        '      SECONDS=$deadline',
        '    fi',
        '    if [[ "$MOCK_INTERRUPT_REGISTRATION" == 1 && "$BASH_COMMAND" == "child=\\$!" && "${1:-} ${2:-} ${3:-}" == "docker container create" ]]; then',
        '      fixture_deadline=$((SECONDS + 5))',
        '      until [[ -f "$MOCK_CREATE_STARTED" ]]; do',
        '        ((SECONDS < fixture_deadline)) || exit 98',
        '        sleep 0.02',
        '      done',
        '      kill -TERM "$$"',
        "    fi' DEBUG",
        'fi',
      ].join('\n')
    )
  }
  await writeFile(fixture.dockerLog, '')
  fixture.env = {
    ...process.env,
    BASH_ENV:
      options.accelerateCreateTimeout || options.interruptDuringChildRegistration
        ? path.join(bin, 'controlled-clock')
        : '',
    PATH: `${bin}:${process.env.PATH}`,
    TMPDIR: directory,
    DB_CONTAINER: 'checked-columns-pg-script-fixture',
    DB_PORT: '55435',
    MOCK_DOCKER_LOG: fixture.dockerLog,
    MOCK_CREATED: fixture.created,
    MOCK_CREATE_STARTED: fixture.createStarted,
    MOCK_CREATE_PID: fixture.createPid,
    MOCK_CREATE_TERMINATED: fixture.createTerminated,
    MOCK_CREATE_FINISHED: fixture.createFinished,
    MOCK_RELEASE_CREATE: fixture.releaseCreate,
    MOCK_PULL_STARTED: fixture.pullStarted,
    MOCK_PULL_PID: fixture.pullPid,
    MOCK_PULL_TERMINATED: fixture.pullTerminated,
    MOCK_RELEASE_PULL: fixture.releasePull,
    MOCK_INVOCATION_LABEL: 'org.kevinjohn.checked-columns.invocation',
    MOCK_INVOCATION_VALUE: fixture.invocation,
    MOCK_OWNER_LABEL: 'org.kevinjohn.checked-columns.worktree',
    MOCK_MODE_LABEL: 'org.kevinjohn.checked-columns.mode',
    MOCK_OWNER_VALUE: path.join(directory, 'owner-value'),
    MOCK_MODE_VALUE: path.join(directory, 'mode-value'),
    MOCK_NAME_VALUE: path.join(directory, 'name-value'),
    MOCK_TEST_STARTED: fixture.testStarted,
    MOCK_TEST_TERMINATED: fixture.testTerminated,
    MOCK_RELEASE_TEST: fixture.releaseTest,
    MOCK_WAIT_FOR_CREATE: options.waitForCreate ? '1' : '0',
    MOCK_ACCELERATE_CREATE: options.accelerateCreateTimeout ? '1' : '0',
    MOCK_INTERRUPT_REGISTRATION: options.interruptDuringChildRegistration ? '1' : '0',
    MOCK_FAIL_CREATE: options.failCreate ? '1' : '0',
    MOCK_FAIL_PULL: options.failPull ? '1' : '0',
    MOCK_EMPTY_CREATE_ID: options.emptyCreateId ? '1' : '0',
    MOCK_TEST_SIGNALS_PARENT: options.testSignalsParent ? '1' : '0',
    MOCK_TEST_LEAVES_DESCENDANT: options.testLeavesDescendant ? '1' : '0',
    MOCK_IMAGE_PRESENT: options.imagePresent === false ? '0' : '1',
    MOCK_PUBLISH_CREATE: options.publishCreate === false ? '0' : '1',
    MOCK_BLOCK: options.block ?? '',
    MOCK_BLOCKED: fixture.blocked,
    MOCK_RELEASE_BLOCKED: fixture.releaseBlocked,
    MOCK_ENDPOINT: options.endpoint ?? 'unix:///var/run/docker.sock',
  }
  return fixture
}

function launch(fixture: Fixture, args = ['test'], suiteGroup = false): ChildProcess {
  const command = suiteGroup
    ? ['-c', 'bash "$@" & wait', 'test-suite', runnerPath, ...args]
    : [runnerPath, ...args]
  const child = spawn('bash', command, {
    cwd: repoRoot,
    detached: suiteGroup,
    env: fixture.env,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  fixture.child = child
  return child
}

test('removes a container created by a Docker command that exits before returning its id', async ({
  cleanup,
  assert,
}) => {
  const fixture = await makeFixture(cleanup, { failCreate: true })
  const result = await collectExit(await readChildOutput(launch(fixture)))
  const dockerLog = await readFile(fixture.dockerLog, 'utf8')
  assert.equal(result.code, 23, result.text)
  assert.include(result.text, 'create failed')
  assert.match(dockerLog, /container ls -aq .*label=org\.kevinjohn\.checked-columns\.invocation=/)
  assert.match(dockerLog, /container rm -fv 0123456789abcdef0123456789abcdef/)
  await assert.rejects(() => readFile(fixture.created), /ENOENT/)
})

test('waits for interrupted container creation, then cleans up by its invocation label', async ({
  cleanup,
  assert,
}) => {
  const fixture = await makeFixture(cleanup, { waitForCreate: true, failCreate: true })
  const output = await readChildOutput(launch(fixture))
  await waitForFile(fixture.createStarted)
  fixture.child!.kill('SIGTERM')
  await writeFile(fixture.releaseCreate, '')
  const result = await collectExit(output)
  const dockerLog = await readFile(fixture.dockerLog, 'utf8')
  assert.equal(result.code, 143, result.text)
  assert.match(dockerLog, /container ls -aq .*label=org\.kevinjohn\.checked-columns\.invocation=/)
  assert.match(dockerLog, /container rm -fv 0123456789abcdef0123456789abcdef/)
  await assert.rejects(() => readFile(fixture.created), /ENOENT/)
})

test('cancels the tracked image pull when interrupted', async ({ cleanup, assert }) => {
  const fixture = await makeFixture(cleanup, { imagePresent: false })
  const output = await readChildOutput(launch(fixture))
  await waitForFile(fixture.pullStarted)
  const gate = process.env.CHECKED_COLUMNS_PULL_INTERRUPT_GATE
  if (gate) {
    await writeFile(gate, '')
    await waitForFile(`${gate}.release`)
  }
  const pullPid = await waitForPid(fixture.pullPid, 5000, output.completion)
  fixture.child!.kill('SIGTERM')
  await waitForFile(fixture.pullTerminated)
  const result = await collectExit(output)
  const dockerLog = await readFile(fixture.dockerLog, 'utf8')
  assert.equal(result.code, 143, result.text)
  assert.isFalse(await isAlive(pullPid))
  assert.match(dockerLog, /image inspect postgres:16/)
  assert.match(dockerLog, /image pull postgres:16/)
  assert.notInclude(dockerLog, 'container create')
})

test('pulls a missing local image before creating with pulling disabled', async ({
  cleanup,
  assert,
}) => {
  const fixture = await makeFixture(cleanup, { imagePresent: false })
  const output = await readChildOutput(launch(fixture))
  await waitForFile(fixture.pullStarted)
  await writeFile(fixture.releasePull, '')
  const result = await collectExit(output)
  const dockerLog = await readFile(fixture.dockerLog, 'utf8')
  assert.equal(result.code, 0, result.text)
  assert.isTrue(dockerLog.indexOf('image pull postgres:16') < dockerLog.indexOf('container create'))
  assert.include(dockerLog, '--pull=never')
  assert.match(dockerLog, /container rm -fv 0123456789abcdef0123456789abcdef/)
})

test('cancels a partial create and removes it by invocation label without external release', async ({
  cleanup,
  assert,
}) => {
  const fixture = await makeFixture(cleanup, { waitForCreate: true })
  const output = await readChildOutput(launch(fixture))
  await waitForFile(fixture.createStarted)
  const createPid = await waitForPid(fixture.createPid, 5000, output.completion)
  fixture.child!.kill('SIGTERM')
  await waitForFile(fixture.createTerminated)
  const result = await collectExit(output)
  const dockerLog = await readFile(fixture.dockerLog, 'utf8')
  assert.equal(result.code, 143, result.text)
  assert.isFalse(await isAlive(createPid))
  assert.match(dockerLog, /container create .*--pull=never/)
  assert.match(dockerLog, /label=org\.kevinjohn\.checked-columns\.invocation=/)
  assert.match(dockerLog, /container rm -fv 0123456789abcdef0123456789abcdef/)
  await assert.rejects(() => readFile(fixture.created), /ENOENT/)
})

test('completes cleanup when a signal arrives before the create process is registered', async ({
  cleanup,
  assert,
}) => {
  const fixture = await makeFixture(cleanup, {
    waitForCreate: true,
    interruptDuringChildRegistration: true,
  })
  const result = await collectExit(await readChildOutput(launch(fixture)))
  assert.equal(result.code, 143, result.text)
  assert.include(await readFile(fixture.dockerLog, 'utf8'), `container rm -fv ${containerId}`)
  await assert.rejects(() => readFile(fixture.created), /ENOENT/)
  const remaining = await readdir(fixture.directory)
  assert.isFalse(remaining.some((entry) => entry.startsWith('checked-columns-pg.')))
})

test('bounds local container creation and removes a partial container', async ({
  cleanup,
  assert,
}) => {
  const fixture = await makeFixture(cleanup, {
    waitForCreate: true,
    accelerateCreateTimeout: true,
  })
  const output = await readChildOutput(launch(fixture))
  await waitForFile(fixture.createStarted)
  const createPid = await waitForPid(fixture.createPid)
  const result = await collectExit(output)
  const dockerLog = await readFile(fixture.dockerLog, 'utf8')
  assert.equal(result.code, 124, result.text)
  assert.include(result.text, 'did not finish creating')
  assert.isFalse(await isAlive(createPid))
  assert.match(dockerLog, /container rm -fv 0123456789abcdef0123456789abcdef/)
  await assert.rejects(() => readFile(fixture.created), /ENOENT/)
})

test('preserves a failed image pull status and diagnostic', async ({ cleanup, assert }) => {
  const fixture = await makeFixture(cleanup, { imagePresent: false, failPull: true })
  const result = await collectExit(await readChildOutput(launch(fixture)))
  assert.equal(result.code, 37, result.text)
  assert.include(result.text, 'pull failed')
  assert.include(result.text, 'image inspect failed')
  assert.notInclude(await readFile(fixture.dockerLog, 'utf8'), 'container create')
})

test('reports a successful create that returns no container ID and cleans by label', async ({
  cleanup,
  assert,
}) => {
  const fixture = await makeFixture(cleanup, { emptyCreateId: true })
  const result = await collectExit(await readChildOutput(launch(fixture)))
  const dockerLog = await readFile(fixture.dockerLog, 'utf8')
  assert.equal(result.code, 1, result.text)
  assert.include(result.text, 'Docker did not return a container ID')
  assert.match(dockerLog, /container rm -fv 0123456789abcdef0123456789abcdef/)
  await assert.rejects(() => readFile(fixture.created), /ENOENT/)
})

test('stops only a manually started PostgreSQL container in this checkout', async ({
  cleanup,
  assert,
}) => {
  const fixture = await makeFixture(cleanup)
  const result = await collectExit(await readChildOutput(launch(fixture, ['start'])))
  const dockerLog = await readFile(fixture.dockerLog, 'utf8')
  assert.equal(result.code, 0, result.text)
  assert.match(dockerLog, /container create .*--label org\.kevinjohn\.checked-columns\.invocation=/)
  assert.notInclude(dockerLog, 'container rm -fv')
  assert.equal(await readFile(fixture.created, 'utf8'), `${containerId}\n`)

  async function stop() {
    const outcome = await collectExit(await readChildOutput(launch(fixture, ['stop'])))
    assert.equal(outcome.code, 0, outcome.text)
  }

  const { DB_CONTAINER: name } = fixture.env
  fixture.env.DB_CONTAINER = `${name}-other`
  await stop()
  fixture.env.DB_CONTAINER = name

  const { MOCK_MODE_VALUE: mode, MOCK_OWNER_VALUE: owner } = fixture.env
  const owned = await readFile(owner!, 'utf8')
  const manual = await readFile(mode!, 'utf8')
  await writeFile(owner!, `${owned}-foreign`)
  await stop()
  await writeFile(owner!, owned)
  await writeFile(mode!, manual.replace('=start', '=test'))
  await stop()
  assert.notInclude(await readFile(fixture.dockerLog, 'utf8'), 'container rm -fv')
  await writeFile(mode!, manual)

  await stop()
  await assert.rejects(() => readFile(fixture.created), /ENOENT/)
  assert.include(await readFile(fixture.dockerLog, 'utf8'), `container rm -fv ${containerId}`)
  await stop()
})

test('reports recovery for a container that becomes visible after in-flight cancellation', async ({
  cleanup,
  assert,
}) => {
  const fixture = await makeFixture(cleanup, { waitForCreate: true, publishCreate: false })
  const output = await readChildOutput(launch(fixture))
  await waitForFile(fixture.createStarted)
  fixture.child!.kill('SIGTERM')
  const stopped = await collectExit(output)
  const record = await readFile(fixture.invocation, 'utf8')
  const invocation = record.trim()
  assert.equal(stopped.code, 143, stopped.text)
  assert.include(stopped.text, `pnpm pg:stop --invocation ${invocation}`)
  await assert.rejects(() => readFile(fixture.created), /ENOENT/)

  const earlyRecovery = await collectExit(
    await readChildOutput(launch(fixture, ['stop', '--invocation', invocation]))
  )
  assert.equal(earlyRecovery.code, 1, earlyRecovery.text)
  assert.include(
    earlyRecovery.text,
    `No container is visible for PostgreSQL invocation ${invocation}`
  )

  await writeFile(fixture.created, `${containerId}\n`)
  const recovered = await collectExit(
    await readChildOutput(launch(fixture, ['stop', '--invocation', invocation]))
  )
  assert.equal(recovered.code, 0, recovered.text)
  await assert.rejects(() => readFile(fixture.created), /ENOENT/)
})

for (const block of ['inspect', 'start', 'ready'] as const) {
  test(`cancels a stalled Docker ${block} call without releasing it`, async ({
    cleanup,
    assert,
  }) => {
    const fixture = await makeFixture(cleanup, { block })
    const output = await readChildOutput(launch(fixture))
    await waitForFile(fixture.blocked)
    fixture.child!.kill('SIGTERM')
    const result = await collectExit(output)
    assert.equal(result.code, 143, result.text)
    if (block !== 'inspect') {
      assert.include(await readFile(fixture.dockerLog, 'utf8'), `container rm -fv ${containerId}`)
    }
    await assert.rejects(() => readFile(fixture.created), /ENOENT/)
  })
}

for (const block of ['remove', 'list'] as const) {
  test(`bounds a stalled cleanup ${block} and retains the original result`, async ({
    cleanup,
    assert,
  }) => {
    const fixture = await makeFixture(cleanup, { block, failCreate: block === 'list' })
    const output = await readChildOutput(launch(fixture))
    await waitForFile(fixture.blocked)
    const result = await collectExit(output)
    assert.equal(result.code, block === 'remove' ? 1 : 23, result.text)
    assert.include(result.text, 'Timed out running docker container')
    assert.include(result.text, 'pnpm pg:stop --invocation')
  }).timeout(15000)
}

test('refuses a remote Docker context before touching a local database or container', async ({
  cleanup,
  assert,
}) => {
  const fixture = await makeFixture(cleanup, { endpoint: 'ssh://remote.example' })
  const result = await collectExit(await readChildOutput(launch(fixture)))
  assert.equal(result.code, 1, result.text)
  assert.include(result.text, 'A local Docker socket is required')
  assert.notInclude(await readFile(fixture.dockerLog, 'utf8'), 'container create')
  await assert.rejects(() => readFile(fixture.testStarted), /ENOENT/)
})

test('cancels the launcher and pull when its enclosing suite group is interrupted', async ({
  cleanup,
  assert,
}) => {
  const fixture = await makeFixture(cleanup, { imagePresent: false })
  const suite = launch(fixture, ['test'], true)
  const output = await readChildOutput(suite)
  await waitForFile(fixture.pullStarted)
  const pullPid = await waitForPid(fixture.pullPid, 5000, output.completion)
  process.kill(-suite.pid!, 'SIGTERM')
  await waitForFile(fixture.pullTerminated)
  const result = await collectExit(output)
  assert.equal(result.signal, 'SIGTERM', result.text)
  assert.isFalse(await isAlive(pullPid))
})

test('removes fixture scratch when the Japa test entry is interrupted', async ({
  cleanup,
  assert,
}) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'checked-columns-interrupt-'))
  const nested = path.join(directory, 'nested')
  const gate = path.join(directory, 'pull-ready')
  await mkdir(nested)
  const suite = spawn(
    process.execPath,
    [
      '--import=@poppinss/ts-exec',
      'bin/test.ts',
      '--files=tests/tooling/pg_script.spec.ts',
      '--tests=cancels the tracked image pull when interrupted',
    ],
    {
      cwd: repoRoot,
      detached: true,
      env: { ...process.env, TMPDIR: nested, CHECKED_COLUMNS_PULL_INTERRUPT_GATE: gate },
      stdio: ['ignore', 'pipe', 'pipe'],
    }
  )
  const pendingOutput = readChildOutput(suite)
  registerFixtureDisposal(cleanup, async () => {
    if (suite.pid !== undefined && suite.exitCode === null && suite.signalCode === null) {
      suite.kill('SIGTERM')
      await collectExit(await pendingOutput)
    }
    await rm(directory, { recursive: true, force: true })
  })

  const output = await pendingOutput
  await waitForFile(gate)
  const directories = await readdir(nested)
  const fixtures = directories.filter((name) => name.startsWith(fixturePrefix))
  assert.lengthOf(fixtures, 1)
  const fixtureDirectory = path.join(nested, fixtures[0])
  const pullPid = await waitForPid(path.join(fixtureDirectory, 'pull-pid'), 5000, output.completion)
  process.kill(-suite.pid!, 'SIGTERM')
  const result = await collectExit(output)
  assert.equal(result.signal, 'SIGTERM', result.text)
  assert.isFalse(await isAlive(pullPid))
  await assert.rejects(() => readdir(fixtureDirectory), /ENOENT/)
}).timeout(15000)

test('registers the test process before handling an immediate signal', async ({
  cleanup,
  assert,
}) => {
  const fixture = await makeFixture(cleanup, { testSignalsParent: true })
  const output = await readChildOutput(launch(fixture))
  await waitForFile(fixture.testStarted)
  const result = await collectExit(output)
  const dockerLog = await readFile(fixture.dockerLog, 'utf8')
  assert.equal(result.code, 143, result.text)
  await waitForFile(fixture.testTerminated)
  assert.match(dockerLog, /container rm -fv 0123456789abcdef0123456789abcdef/)
  await assert.rejects(() => readFile(fixture.created), /ENOENT/)
})

test('stops a test descendant after the launcher has exited', async ({ cleanup, assert }) => {
  const fixture = await makeFixture(cleanup, { testLeavesDescendant: true })
  const result = await collectExit(await readChildOutput(launch(fixture)))
  assert.equal(result.code, 0, result.text)
  assert.equal(await readFile(fixture.testTerminated, 'utf8'), '')
  assert.match(
    await readFile(fixture.dockerLog, 'utf8'),
    /container rm -fv 0123456789abcdef0123456789abcdef/
  )
})
