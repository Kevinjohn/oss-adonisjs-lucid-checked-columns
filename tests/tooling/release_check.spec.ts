import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from '@japa/runner'

const root = fileURLToPath(new URL('../../', import.meta.url))
const releaseScript = join(root, 'bin/release_check.sh')
const nodeBin = join(process.execPath, '..')
const standardBins = ['/usr/bin', '/bin']
const commands = ['awk', 'basename', 'bash', 'cut', 'git', 'ls', 'mkdir', 'node', 'rm', 'sed']
const validDigest = 'a'.repeat(64)

async function makeReleaseCheckFixture(shasum?: 'fail' | 'empty' | 'malformed' | 'valid') {
  const cwd = await mkdtemp(join(tmpdir(), 'checked-columns-release-'))
  const bin = join(cwd, 'bin')
  await mkdir(bin)
  await writeFile(
    join(bin, 'release_consumer_smoke.sh'),
    [
      '#!/bin/bash',
      '[[ "$1" == tmp/release/candidate.tgz && -f "$1" ]] || exit 99',
      ': > "$PWD/smoke-attempted"',
      'exit "${RELEASE_CONSUMER_TEST_EXIT:-0}"',
      '',
    ].join('\n')
  )

  for (const command of commands) {
    const from =
      command === 'node'
        ? join(nodeBin, command)
        : standardBins.map((directory) => join(directory, command)).find(existsSync)
    if (!from) throw new Error(`Could not find standard command: ${command}`)
    await symlink(from, join(bin, command))
  }

  await writeFile(
    join(bin, 'pnpm'),
    [
      '#!/bin/bash',
      'case "$1" in',
      '  build) exit 0 ;;',
      '  pack) mkdir -p "$3"; : > "$3/candidate.tgz"; : > "$PWD/pack-completed" ;;',
      '  *) exit 1 ;;',
      'esac',
      '',
    ].join('\n'),
    { mode: 0o755 }
  )

  if (shasum) {
    const output =
      shasum === 'valid'
        ? `${validDigest}  candidate.tgz\n`
        : shasum === 'empty'
          ? ''
          : shasum === 'malformed'
            ? `not-a-digest  candidate.tgz\n`
            : ''
    await writeFile(
      join(bin, 'shasum'),
      ['#!/bin/bash', shasum === 'fail' ? 'exit 23' : `printf '%s' '${output}'`, ''].join('\n'),
      { mode: 0o755 }
    )
  }

  await writeFile(join(cwd, 'package.json'), '{"version":"0.2.0"}\n')
  await writeFile(
    join(cwd, 'CHANGELOG.md'),
    '# Changelog\n\n## Unreleased\n\n## 0.2.0 - 2026-11-16\n\nRelease candidate.\n'
  )
  spawnSync('/usr/bin/git', ['init', '-q'], { cwd })
  spawnSync('/usr/bin/git', ['remote', 'add', 'origin', 'https://github.com/example/repo.git'], {
    cwd,
  })

  return { cwd, path: bin }
}

test('release readiness withholds outputs when the packed consumer fails', async ({ assert }) => {
  const { cwd, path } = await makeReleaseCheckFixture('valid')
  try {
    const output = join(cwd, 'github-output')
    await writeFile(output, '')
    const rejected = spawnSync('/bin/bash', [releaseScript], {
      cwd,
      env: { ...process.env, PATH: path, GITHUB_OUTPUT: output, RELEASE_CONSUMER_TEST_EXIT: '27' },
      encoding: 'utf8',
    })
    assert.equal(rejected.status, 27, rejected.stderr)
    assert.notInclude(rejected.stdout, 'ready:')
    assert.equal(await readFile(output, 'utf8'), '')
    await readFile(join(cwd, 'smoke-attempted'))
  } finally {
    await rm(cwd, { recursive: true, force: true })
  }
})

test('release readiness prints a checked SHA-256 in a successful dry run', async ({ assert }) => {
  const { cwd, path } = await makeReleaseCheckFixture('valid')
  try {
    const output = join(cwd, 'github-output')
    await writeFile(output, '')
    const result = spawnSync('/bin/bash', [releaseScript], {
      cwd,
      env: {
        ...process.env,
        PATH: path,
        GITHUB_OUTPUT: output,
        GITHUB_SHA: 'a'.repeat(40),
        RELEASE_CONSUMER_TEST_EXIT: '0',
      },
      encoding: 'utf8',
    })

    assert.equal(result.status, 0, result.stderr)
    assert.include(result.stdout, 'ready: v0.2.0 tmp/release/candidate.tgz')
    await readFile(join(cwd, 'pack-completed'))
    await readFile(join(cwd, 'smoke-attempted'))
    const notes = await readFile(join(cwd, 'tmp/release/notes.md'), 'utf8')
    assert.include(notes, `SHA-256: \`${validDigest}\``)
    assert.match(
      await readFile(output, 'utf8'),
      /^version=0\.2\.0\ntarball=candidate\.tgz\nsha256=[a-f0-9]{64}\ncommit=[a-f0-9]{40}\nnotes_sha256=[a-f0-9]{64}\n$/
    )
  } finally {
    await rm(cwd, { recursive: true, force: true })
  }
})

test('release readiness fails after packing when checksum is missing, fails, empty or malformed', async ({
  assert,
}) => {
  for (const kind of [undefined, 'fail', 'empty', 'malformed'] as const) {
    const { cwd, path } = await makeReleaseCheckFixture(kind)
    try {
      const result = spawnSync('/bin/bash', [releaseScript], {
        cwd,
        env: { ...process.env, PATH: path },
        encoding: 'utf8',
      })

      assert.notEqual(result.status, 0, `${kind ?? 'missing'} checksum utility`)
      await readFile(join(cwd, 'pack-completed'))
      assert.notInclude(result.stdout, 'ready:', `${kind ?? 'missing'} checksum utility`)
      if (kind === 'empty' || kind === 'malformed')
        assert.include(result.stderr, 'Release archive SHA-256 is invalid')
    } finally {
      await rm(cwd, { recursive: true, force: true })
    }
  }
})
