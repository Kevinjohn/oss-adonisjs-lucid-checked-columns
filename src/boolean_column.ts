import type { LucidRow } from '@adonisjs/lucid/types/model'
import { columnIdentity } from './column_identity.ts'
import { E_INVALID_BOOLEAN_COLUMN_VALUE } from './errors.ts'
import type { BooleanColumnOptions } from './types.ts'

/**
 * The column options `booleanColumn` returns. The hooks are own properties, so Lucid can copy them
 * and a spread into `@column` keeps them.
 */
export class CheckedBooleanColumn implements BooleanColumnOptions {
  readonly #table: string
  readonly #column: string

  constructor(table: string, column: string) {
    this.#table = table
    this.#column = column
  }

  #refuse(
    direction: 'write' | 'read',
    attribute: string | undefined,
    model: LucidRow | undefined
  ): never {
    const [table, column] = columnIdentity(this.#table, this.#column, attribute, model)
    throw new E_INVALID_BOOLEAN_COLUMN_VALUE(table, column, direction)
  }

  prepare = (value: unknown, attribute?: string, model?: LucidRow): boolean | null => {
    if (value === null || typeof value === 'boolean') return value
    return this.#refuse('write', attribute, model)
  }

  consume = (value: unknown, attribute?: string, model?: LucidRow): boolean | null => {
    if (value === null || typeof value === 'boolean') return value
    if (value === 0 || value === 1) return value === 1
    return this.#refuse('read', attribute, model)
  }
}

/**
 * Column options for a nullable boolean stored in a `table.boolean(...)` column. A write accepts
 * `true`, `false` or `null`. A read also accepts the numbers `0` and `1`, which SQLite drivers
 * return, and gives the model a boolean. Anything else is refused, including strings such as
 * `'true'` and `'0'`, and the `0n` and `1n` that `better-sqlite3` returns with safe integers on.
 * When Lucid calls a hook, exceptions name the model's table and the column's `columnName`; `table`
 * and `column` name it when a hook is called directly. Exceptions name the column, not the row.
 * @throws errors.E_INVALID_BOOLEAN_COLUMN_VALUE when a written or stored value is refused;
 *   `direction` is `'write'` or `'read'`.
 *
 * @example
 * ```ts
 * import { booleanColumn } from '@kevinjohn/adonisjs-lucid-checked-columns'
 * import { BaseModel, column } from '@adonisjs/lucid/orm'
 *
 * class ReadingItem extends BaseModel {
 *   @column(booleanColumn('reading_items', 'finished'))
 *   declare finished: boolean | null
 * }
 * ```
 */
export function booleanColumn(table: string, column: string): BooleanColumnOptions {
  return new CheckedBooleanColumn(table, column)
}
