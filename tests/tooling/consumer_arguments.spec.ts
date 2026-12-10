import { test } from '@japa/runner'
import { parseConsumerArguments } from '../../bin/helpers/consumer_arguments.ts'

test.group('Consumer selectors', () => {
  test('selects only requested profiles and database drivers', ({ assert }) => {
    assert.deepEqual(parseConsumerArguments(['--profile=floor', '--database=pg']), {
      profiles: ['floor'],
      databases: ['pg'],
    })
  })

  test('rejects invalid and duplicate selectors before a gate can start', ({ assert }) => {
    assert.throws(() => parseConsumerArguments(['--database=mysql']), /Usage:/)
    assert.throws(() => parseConsumerArguments(['--profile=floor', '--profile=latest']), /Usage:/)
  })
})
