import { test } from '@japa/runner'
import { BaseModel, column } from '@adonisjs/lucid/orm'
import type { LucidRow } from '@adonisjs/lucid/types/model'
import { booleanColumn, errors } from '../index.ts'
import type { BooleanColumnOptions } from '../index.ts'
import type { BooleanColumnOptions as SubpathBooleanColumnOptions } from '../src/types.ts'

const neverBoolean = [
  'true',
  'false',
  '0',
  '1',
  '',
  2,
  -1,
  0.5,
  Number.NaN,
  0n,
  1n,
  undefined,
  Object(true),
  {},
  [],
]

test.group('booleanColumn', () => {
  test('keeps booleans and null in both directions', ({ assert }) => {
    const { prepare, consume } = booleanColumn('missions', 'is_secret')
    for (const value of [true, false, null]) {
      assert.strictEqual(prepare(value), value)
      assert.strictEqual(consume(value), value)
    }
  })

  test('reads the numbers 0 and 1 as booleans', ({ assert }) => {
    const { consume } = booleanColumn('missions', 'is_secret')
    assert.isFalse(consume(0))
    assert.isTrue(consume(1))
  })

  test('refuses anything else in both directions', ({ assert }) => {
    const { prepare, consume } = booleanColumn('missions', 'is_secret')
    const refusal = (run: () => unknown) => {
      try {
        run()
      } catch (error) {
        if (!(error instanceof errors.E_INVALID_BOOLEAN_COLUMN_VALUE)) throw error
        // The refused value is never attached.
        assert.isUndefined(error.cause)
        return error
      }
      return assert.fail('the hook should throw')
    }
    for (const value of [...neverBoolean, 0, 1]) {
      assert.include(
        refusal(() => prepare(value as never)),
        {
          code: 'E_INVALID_BOOLEAN_COLUMN_VALUE',
          status: 500,
          message: 'Invalid boolean value for missions.is_secret',
          table: 'missions',
          column: 'is_secret',
          direction: 'write',
        }
      )
    }
    for (const value of neverBoolean) {
      assert.include(
        refusal(() => consume(value)),
        {
          code: 'E_INVALID_BOOLEAN_COLUMN_VALUE',
          status: 500,
          message: 'Invalid persisted boolean in missions.is_secret',
          table: 'missions',
          column: 'is_secret',
          direction: 'read',
        }
      )
    }
  })

  test('hook types take a nullable boolean with Lucid context', ({ expectTypeOf }) => {
    const options = booleanColumn('missions', 'is_secret')
    class Mission extends BaseModel {
      @column(options)
      declare isSecret: boolean | null
    }
    expectTypeOf(Mission).toExtend<typeof BaseModel>()
    expectTypeOf(options).toEqualTypeOf<BooleanColumnOptions>()
    expectTypeOf<BooleanColumnOptions>().toEqualTypeOf<SubpathBooleanColumnOptions>()
    expectTypeOf(options.consume).parameters.toEqualTypeOf<
      [value: unknown, attribute?: string, model?: LucidRow]
    >()
    expectTypeOf(options.prepare).parameters.toEqualTypeOf<
      [value: boolean | null, attribute?: string, model?: LucidRow]
    >()
    expectTypeOf(options.prepare).returns.toEqualTypeOf<boolean | null>()
    expectTypeOf(options.consume).returns.toEqualTypeOf<boolean | null>()
  })
})
