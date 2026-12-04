import { test } from '@japa/runner'
import { BaseModel, column } from '@adonisjs/lucid/orm'
import type { LucidRow } from '@adonisjs/lucid/types/model'
import { errors, isIsoDate, isIsoTimestamp, isoDateColumn, isoTimestampColumn } from '../index.ts'
import { CheckedIsoColumn } from '../src/iso_column.ts'

test.group('isoDateColumn', () => {
  test('keeps a canonical date unchanged in both directions', ({ assert }) => {
    const options = isoDateColumn('missions', 'starts_on')
    assert.equal(options.prepare('2028-02-29'), '2028-02-29')
    assert.equal(options.consume('2028-02-29'), '2028-02-29')
  })

  test('passes null through in both directions', ({ assert }) => {
    const options = isoDateColumn('missions', 'starts_on')
    assert.isNull(options.prepare(null))
    assert.isNull(options.consume(null))
  })

  test('refuses anything else in both directions', ({ assert }) => {
    const options = isoDateColumn('missions', 'starts_on')
    for (const value of [
      '2027-02-29',
      '2026-13-01',
      '2026-1-01',
      '2026-01-01T00:00:00.000Z',
      7,
      new Date(),
    ]) {
      assert.throws(
        () => options.consume(value),
        errors.E_INVALID_ISO_COLUMN_VALUE,
        'Invalid persisted date in missions.starts_on'
      )
      assert.throws(
        () => options.prepare(value as never),
        errors.E_INVALID_ISO_COLUMN_VALUE,
        'Invalid date value for missions.starts_on'
      )
    }
  })

  test('types the property with the host string type', ({ expectTypeOf }) => {
    type MissionDate = string & { readonly brand: 'MissionDate' }
    const options = isoDateColumn<MissionDate>('missions', 'starts_on')
    expectTypeOf(options.consume('2026-01-01')).toEqualTypeOf<MissionDate | null>()
    expectTypeOf(isoDateColumn('missions', 'ends_on').consume('2026-01-01')).toEqualTypeOf<
      string | null
    >()
  })
})

test.group('isoTimestampColumn', () => {
  test('keeps a canonical UTC instant unchanged in both directions', ({ assert }) => {
    const options = isoTimestampColumn('missions', 'created_at')
    assert.equal(options.prepare('2026-07-18T10:00:00.000Z'), '2026-07-18T10:00:00.000Z')
    assert.equal(options.consume('2026-07-18T10:00:00.000Z'), '2026-07-18T10:00:00.000Z')
    assert.isNull(options.consume(null))
  })

  test('refuses anything else in both directions', ({ assert }) => {
    const options = isoTimestampColumn('missions', 'created_at')
    for (const value of [
      '2026-07-18T10:00:00Z',
      '2026-07-18T11:00:00.000+01:00',
      '2026-07-18 10:00:00',
      '2026-07-18',
      'soon',
      1_784_368_800_000,
      new Date(),
    ]) {
      assert.throws(
        () => options.consume(value),
        errors.E_INVALID_ISO_COLUMN_VALUE,
        'Invalid persisted timestamp in missions.created_at'
      )
      assert.throws(
        () => options.prepare(value as never),
        errors.E_INVALID_ISO_COLUMN_VALUE,
        'Invalid timestamp value for missions.created_at'
      )
    }
  })
})

test.group('CheckedIsoColumn', () => {
  const factories = [
    {
      kind: 'date',
      create: isoDateColumn,
      valid: '2028-02-29',
      wrongKind: '2028-02-29T10:00:00.000Z',
    },
    {
      kind: 'timestamp',
      create: isoTimestampColumn,
      valid: '2028-02-29T10:00:00.000Z',
      wrongKind: '2028-02-29',
    },
  ] as const

  for (const { kind, create, valid, wrongKind } of factories) {
    test(`the ${kind} factory returns an instance`, ({ assert }) => {
      assert.instanceOf(create('missions', 'starts_on'), CheckedIsoColumn)
    })

    test(`detached ${kind} hooks keep their column and kind`, ({ assert }) => {
      const { prepare, consume } = create('missions', 'starts_on')
      assert.equal(prepare(valid), valid)
      assert.equal(consume(valid), valid)
      assert.isNull(prepare(null))
      assert.isNull(consume(null))
      for (const [hook, direction] of [
        [prepare, 'write'],
        [consume, 'read'],
      ] as const) {
        try {
          hook(wrongKind)
          assert.fail('the hook should throw')
        } catch (error) {
          if (!(error instanceof errors.E_INVALID_ISO_COLUMN_VALUE)) throw error
          assert.equal(error.kind, kind)
          assert.equal(error.direction, direction)
          assert.equal(error.table, 'missions')
          assert.equal(error.column, 'starts_on')
        }
      }
    })
  }
})

test.group('ISO columns on a Lucid model', () => {
  test('exceptions name the model table and column when Lucid calls the hooks', async ({
    assert,
  }) => {
    class Mission extends BaseModel {
      static table = 'missions'

      @column({ isPrimary: true })
      declare id: number

      @column({ ...isoDateColumn('stale_table', 'stale_column'), columnName: 'starts_on' })
      declare startsOn: string

      @column({ ...isoTimestampColumn('stale_table', 'stale_column'), columnName: 'ends_at' })
      declare endsAt: string
    }
    Mission.boot()
    Mission.useAdapter({ async insert() {} } as unknown as Parameters<typeof Mission.useAdapter>[0])

    const mission = new Mission()
    mission.startsOn = '2026-13-01'
    mission.endsAt = '2026-07-18T10:00:00.000Z'
    const write = await mission.save().then(
      () => assert.fail('save should throw'),
      (error: unknown) => error
    )
    assert.instanceOf(write, errors.E_INVALID_ISO_COLUMN_VALUE)
    assert.include(write as object, {
      table: 'missions',
      column: 'starts_on',
      kind: 'date',
      direction: 'write',
    })

    try {
      Mission.$createFromAdapterResult({ id: 2, starts_on: '2026-01-01', ends_at: 'soon' })
      assert.fail('hydration should throw')
    } catch (error) {
      if (!(error instanceof errors.E_INVALID_ISO_COLUMN_VALUE)) throw error
      assert.include(error, {
        table: 'missions',
        column: 'ends_at',
        kind: 'timestamp',
        direction: 'read',
      })
    }
  })
})

test.group('InvalidIsoColumnValueException', () => {
  test('names the direction in the message and defaults to read', ({ assert }) => {
    const read = new errors.E_INVALID_ISO_COLUMN_VALUE('missions', 'starts_on', 'date')
    assert.equal(read.direction, 'read')
    assert.equal(read.message, 'Invalid persisted date in missions.starts_on')
    const write = new errors.E_INVALID_ISO_COLUMN_VALUE('missions', 'ends_at', 'timestamp', 'write')
    assert.equal(write.message, 'Invalid timestamp value for missions.ends_at')
  })
})

test.group('ISO predicates', () => {
  test('isIsoDate accepts only real calendar dates', ({ assert }) => {
    for (const value of ['2026-01-31', '2028-02-29', '2000-02-29', '0001-01-01']) {
      assert.isTrue(isIsoDate(value), value)
    }
    for (const value of [
      '2026-02-29',
      '1900-02-29',
      '2026-04-31',
      '2026-00-10',
      '2026-13-10',
      '2026-01-00',
      '0000-01-01',
      '26-01-01',
      ' 2026-01-01',
      null,
      20260101,
    ]) {
      assert.isFalse(isIsoDate(value), String(value))
    }
  })

  test('isIsoTimestamp accepts only strings Date#toISOString() produces', ({ assert }) => {
    assert.isTrue(isIsoTimestamp('2026-07-18T10:00:00.000Z'))
    for (const value of ['2026-07-18T10:00:00.00Z', '2026-02-30T10:00:00.000Z', '', null, 0]) {
      assert.isFalse(isIsoTimestamp(value), String(value))
    }
  })
  test('both branches retain ordinary strings in mixed unions', ({ expectTypeOf }) => {
    const date = 'invalid' as string | number
    if (isIsoDate(date)) {
      expectTypeOf(date).toExtend<string>()
    } else {
      expectTypeOf(date).toEqualTypeOf<string | number>()
    }
    const timestamp = 'invalid' as string | number
    if (isIsoTimestamp(timestamp)) {
      expectTypeOf(timestamp).toExtend<string>()
    } else {
      expectTypeOf(timestamp).toEqualTypeOf<string | number>()
    }
  })
  test('hook types reject invalid values with Lucid context', ({ expectTypeOf }) => {
    const date = isoDateColumn('missions', 'starts_on')
    class Mission extends BaseModel {
      @column(date)
      declare startsOn: string | null
    }
    expectTypeOf(Mission).toExtend<typeof BaseModel>()
    expectTypeOf(date.prepare).parameters.toEqualTypeOf<
      [value: string | null, attribute?: string, model?: LucidRow]
    >()
    expectTypeOf(date.consume).returns.toEqualTypeOf<string | null>()
    expectTypeOf(date.prepare('2026-01-01')).toEqualTypeOf<string | null>()
    expectTypeOf(date.prepare('2026-01-01', 'startsOn', new Mission())).toEqualTypeOf<
      string | null
    >()
    if (process.env.TYPECHECK_ONLY) {
      // @ts-expect-error date values cannot be numbers with context
      date.prepare(42, 'startsOn', new Mission())
    }
  })
})
