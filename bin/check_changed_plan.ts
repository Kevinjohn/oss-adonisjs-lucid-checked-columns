/** A file changed since the merge-base. Deleted files select checks but are never passed to tools. */
export interface ChangedFile {
  path: string
  deleted: boolean
}

/** One `pnpm` command run by `pnpm check:changed`. */
export interface ChangedCheckStep {
  label: string
  command: string[]
  /** Report the number of tests the step executed. */
  countsTests?: boolean
  /** Fail when the step executes no tests: its file filter is wrong. */
  requiresTests?: boolean
}

export interface SkippedCheckStep {
  label: string
  skip: string
}

export type PlannedCheckStep = ChangedCheckStep | SkippedCheckStep

const dependencyFiles = ['package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml']
// Formatter configuration (and package.json, which pins Prettier) can change any file's format.
const formatterInputs = [
  /^\.prettierrc/,
  /^\.prettierignore$/,
  /^\.editorconfig$/,
  /^package\.json$/,
  /^pnpm-lock\.yaml$/,
]

// Match the documentation workflow inputs, including repository-wide Markdown links.
const docsInputs = [
  'index.ts',
  'bin/docs_check.ts',
  'typedoc.json',
  'tsconfig.json',
  '.github/workflows/docs.yml',
  ...dependencyFiles,
]
const isDocsInput = (path: string) =>
  path.endsWith('.md') ||
  docsInputs.includes(path) ||
  /^(docs|\.vitepress|patches|src|tests\/fixtures\/release_consumer)\//.test(path)

const isSpec = (path: string) =>
  /^tests\/.+\.spec\.ts$/.test(path) && !path.startsWith('tests/fixtures/')
const isTypeScript = (path: string) => /\.[cm]?tsx?$/.test(path)
const isEslintIgnored = (path: string) => /^(tests\/fixtures|tmp)\//.test(path)
const isLintable = (path: string) =>
  (/\.[cm]?[jt]sx?$/.test(path) && !isEslintIgnored(path)) || dependencyFiles.includes(path)

/** Files that cannot change the built package. */
function isOutsidePackage(path: string): boolean {
  return /^(docs|tests|\.github)\//.test(path) || /^(?:user-stories\/.+|[^/]+)\.md$/.test(path)
}

interface CheckStepSelection {
  when: boolean
  reason: string
}

function buildCheckStep(
  subject: ChangedCheckStep,
  { when, reason }: CheckStepSelection
): PlannedCheckStep {
  return when ? subject : { label: subject.label, skip: reason }
}

export interface PlanOptions {
  /** Leave out whole suites and builds so one shared run can cover them for a batch. */
  static?: boolean
}

/** Map the changed files to the repository scripts that check them. */
export function planChangedChecks(
  changes: ChangedFile[],
  { static: staticOnly = false }: PlanOptions = {}
): PlannedCheckStep[] {
  const paths = changes.map((change) => change.path)
  const present = changes.filter((change) => !change.deleted).map((change) => change.path)
  const formattable = present
    .filter((path) => path !== 'pnpm-lock.yaml')
    .map((path) => (path.startsWith('-') ? `./${path}` : path))
  const specs = present.filter(isSpec)
  const suite = specs.length < changes.length
  const docsChanged = paths.some(isDocsInput)
  const packageChanged = paths.some((path) => !isOutsidePackage(path))
  const formatAll = paths.some((path) => formatterInputs.some((input) => input.test(path)))

  const buildSuiteStep = (subject: ChangedCheckStep, selection: CheckStepSelection) =>
    selection.when && staticOnly
      ? { label: subject.label, skip: `--static leaves out ${subject.command.join(' ')}` }
      : buildCheckStep(subject, selection)
  const specsOnly = buildCheckStep(
    {
      label: 'tests',
      command: ['pnpm', 'quick:test', ...specs.map((path) => `--files=${path}`)],
      countsTests: true,
      requiresTests: true,
    },
    {
      when: specs.length > 0,
      reason: changes.length > 0 ? 'no test files changed' : 'no files changed',
    }
  )

  return [
    formatAll
      ? { label: 'format', command: ['pnpm', 'format:check'] }
      : buildCheckStep(
          {
            label: 'format',
            command: [
              'pnpm',
              'exec',
              'prettier',
              '--check',
              '--ignore-unknown',
              '--no-error-on-unmatched-pattern',
              ...formattable,
            ],
          },
          { when: formattable.length > 0, reason: 'no changed files to format' }
        ),
    // The repository's own lint script carries the zero-warning limit for every caller.
    buildCheckStep(
      { label: 'lint', command: ['pnpm', 'lint'] },
      { when: paths.some(isLintable), reason: 'no lintable files changed' }
    ),
    buildCheckStep(
      { label: 'typecheck', command: ['pnpm', 'typecheck'] },
      {
        when: paths.some(
          (path) =>
            (isTypeScript(path) && !isEslintIgnored(path)) ||
            path === 'tsconfig.json' ||
            dependencyFiles.includes(path)
        ),
        reason: 'no TypeScript or type configuration changed',
      }
    ),
    buildCheckStep(
      { label: 'docs check', command: ['pnpm', 'docs:check'] },
      { when: docsChanged, reason: 'no documentation inputs changed' }
    ),
    ...(!suite
      ? [specsOnly]
      : staticOnly
        ? [{ label: 'test suite', skip: '--static leaves out pnpm quick:test' }, specsOnly]
        : [
            {
              label: 'tests',
              command: ['pnpm', 'quick:test'],
              countsTests: true,
              requiresTests: true,
            },
          ]),
    buildSuiteStep(
      { label: 'build', command: ['pnpm', 'build'] },
      { when: packageChanged, reason: 'no package source changed' }
    ),
    buildSuiteStep(
      { label: 'docs build', command: ['pnpm', 'docs:build'] },
      { when: docsChanged, reason: 'no documentation inputs changed' }
    ),
  ]
}

/** Read the final executed-test marker emitted by the Japa teardown; 0 when none ran. */
export function executedTests(output: string): number {
  const markers = output.matchAll(/(?:^|\n)Executed tests: (\d+)\r?(?=\n|$)/g)
  let count = 0
  for (const marker of markers) count = Number(marker[1])
  return count
}
/** Bounded diagnostic tail, with test markers collected independently of retained output. */
export class CheckOutput {
  private tail = ''
  private readonly partial = { stdout: '', stderr: '' }
  private readonly oversized = { stdout: false, stderr: false }
  private count: number | undefined

  append(text: string, stream?: 'stdout' | 'stderr'): void {
    // Diagnostics retain at most 256 Ki characters, even if a child emits one enormous line.
    this.tail = (this.tail + text).slice(-256 * 1024)
    if (!stream) return
    const lines = text.split('\n')
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]
      if (!this.oversized[stream]) {
        if (this.partial[stream].length + line.length <= 16 * 1024) {
          this.partial[stream] += line
        } else {
          this.partial[stream] = ''
          this.oversized[stream] = true
        }
      }
      if (i < lines.length - 1) {
        if (!this.oversized[stream]) this.capture(this.partial[stream])
        this.partial[stream] = ''
        this.oversized[stream] = false
      }
    }
  }

  private capture(line: string): void {
    if (/^Executed tests: \d+\r?$/.test(line)) this.count = executedTests(line)
  }

  finish(): { output: string; testCount: number } {
    for (const stream of ['stdout', 'stderr'] as const) {
      if (!this.oversized[stream]) this.capture(this.partial[stream])
    }
    return { output: this.tail, testCount: this.count ?? 0 }
  }
}
