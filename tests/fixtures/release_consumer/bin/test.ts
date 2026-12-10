import { configure, run } from '@japa/runner'

configure({
  files: ['build/tests/**/*.spec.js'],
  timeout: 30_000,
  teardown: [
    (runner) => {
      if (runner.getSummary().aggregates.passed === 0) {
        process.exitCode = 1
      }
    },
  ],
})

run()
