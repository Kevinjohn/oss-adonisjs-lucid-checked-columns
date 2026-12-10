export type Profile = 'floor' | 'latest'
export type Database = 'sqlite' | 'pg'

const usage = 'Usage: pnpm test:consumer [--profile=floor|latest|all] [--database=sqlite|pg|all]'

/** Parse profile and database selectors for the packed consumer gate. */
export function parseConsumerArguments(argv: string[]) {
  const options = new Map<string, string>()
  for (const argument of argv) {
    const match = argument.match(/^--(profile|database)=(.+)$/)
    if (!match || options.has(match[1])) throw new Error(usage)
    options.set(match[1], match[2])
  }
  const profile = options.get('profile') ?? 'all'
  const database = options.get('database') ?? 'all'
  if (
    !['floor', 'latest', 'all'].includes(profile) ||
    !['sqlite', 'pg', 'all'].includes(database)
  ) {
    throw new Error(usage)
  }
  return {
    profiles: profile === 'all' ? (['floor', 'latest'] as Profile[]) : ([profile] as Profile[]),
    databases: database === 'all' ? (['sqlite', 'pg'] as Database[]) : ([database] as Database[]),
  }
}
