import type { LucidRow } from '@adonisjs/lucid/types/model'
import { columnIdentity } from './column_identity.ts'
import { E_INVALID_ISO_COLUMN_VALUE } from './errors.ts'
import type { IsoColumnOptions, IsoDate, IsoTimestamp } from './types.ts'

/**
 * True only for a real calendar date written `YYYY-MM-DD`. Month lengths and leap years are
 * checked arithmetically, so the answer never depends on the host time zone.
 *
 * @example
 * ```ts
 * import { isIsoDate } from '@kevinjohn/adonisjs-lucid-checked-columns'
 *
 * isIsoDate('2028-02-29') // true
 * ```
 */
export function isIsoDate(value: unknown): value is IsoDate {
  if (typeof value !== 'string') return false
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return false
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  if (year < 1 || month < 1 || month > 12 || day < 1) return false
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
  return day <= [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1]
}

/**
 * True only for a string that round-trips exactly through `Date#toISOString()`: a UTC instant
 * with three millisecond digits and a trailing `Z`.
 *
 * @example
 * ```ts
 * import { isIsoTimestamp } from '@kevinjohn/adonisjs-lucid-checked-columns'
 *
 * isIsoTimestamp('2028-02-29T10:00:00.000Z') // true
 * ```
 */
export function isIsoTimestamp(value: unknown): value is IsoTimestamp {
  if (typeof value !== 'string') return false
  const milliseconds = Date.parse(value)
  if (!Number.isFinite(milliseconds)) return false
  return new Date(milliseconds).toISOString() === value
}

/**
 * The column options the ISO helpers return. `prepare` and `consume` both refuse anything but
 * `null` or a value that passes the kind's check; the exception's `direction` names the hook that
 * refused it. The hooks are own properties, so Lucid can copy them and a spread into `@column`
 * keeps them.
 */
export class CheckedIsoColumn<T extends string> implements IsoColumnOptions<T> {
  readonly #table: string
  readonly #column: string
  readonly #kind: 'date' | 'timestamp'
  readonly #acceptsValue: (value: unknown) => boolean

  constructor(
    table: string,
    column: string,
    kind: 'date' | 'timestamp',
    acceptsValue: (value: unknown) => boolean
  ) {
    this.#table = table
    this.#column = column
    this.#kind = kind
    this.#acceptsValue = acceptsValue
  }

  #check(
    value: unknown,
    direction: 'write' | 'read',
    attribute: string | undefined,
    model: LucidRow | undefined
  ): T | null {
    if (value === null) return null
    // Called without a receiver, as the host wrote it.
    const acceptsValue = this.#acceptsValue
    if (!acceptsValue(value)) {
      const [table, column] = columnIdentity(this.#table, this.#column, attribute, model)
      throw new E_INVALID_ISO_COLUMN_VALUE(table, column, this.#kind, direction)
    }
    return value as T
  }

  prepare = (value: unknown, attribute?: string, model?: LucidRow): T | null =>
    this.#check(value, 'write', attribute, model)

  consume = (value: unknown, attribute?: string, model?: LucidRow): T | null =>
    this.#check(value, 'read', attribute, model)
}

/**
 * Column options that keep a canonical `YYYY-MM-DD` string unchanged in both directions and refuse
 * anything else. `null` passes through. `T` lets a host name its own string type for the property.
 * When Lucid calls a hook, exceptions name the model's table and the column's `columnName`; `table`
 * and `column` name it when a hook is called directly. Exceptions name the column, not the row.
 * Store the value in a text column (`table.text(...)`): the adapter must return `null` or the
 * identical canonical string. A native date or timestamp column whose driver returns a `Date` fails
 * every read by design; values are refused, not converted.
 * @throws errors.E_INVALID_ISO_COLUMN_VALUE when a written or stored value is outside the canonical
 *   format; `direction` is `'write'` or `'read'`.
 *
 * @example
 * ```ts
 * import { isoDateColumn } from '@kevinjohn/adonisjs-lucid-checked-columns'
 * import { BaseModel, column } from '@adonisjs/lucid/orm'
 *
 * class ReadingItem extends BaseModel {
 *   @column(isoDateColumn('reading_items', 'starts_on'))
 *   declare startsOn: string | null
 * }
 * ```
 */
export function isoDateColumn<T extends string = string>(
  table: string,
  column: string
): IsoColumnOptions<T> {
  return new CheckedIsoColumn<T>(table, column, 'date', isIsoDate)
}

/**
 * Column options that keep a canonical UTC instant with millisecond precision unchanged in both
 * directions and refuse anything else. `null` passes through. When Lucid calls a hook, exceptions
 * name the model's table and the column's `columnName`; `table` and `column` name it when a hook is
 * called directly. Exceptions name the column, not the row.
 * Store the value in a text column (`table.text(...)`): the adapter must return `null` or the
 * identical canonical string. A native date or timestamp column whose driver returns a `Date` fails
 * every read by design; values are refused, not converted.
 * @throws errors.E_INVALID_ISO_COLUMN_VALUE when a written or stored value is outside the canonical
 *   format; `direction` is `'write'` or `'read'`.
 *
 * @example
 * ```ts
 * import { isoTimestampColumn } from '@kevinjohn/adonisjs-lucid-checked-columns'
 * import { BaseModel, column } from '@adonisjs/lucid/orm'
 *
 * class ReadingItem extends BaseModel {
 *   @column(isoTimestampColumn('reading_items', 'finished_at'))
 *   declare finishedAt: string | null
 * }
 * ```
 */
export function isoTimestampColumn<T extends string = string>(
  table: string,
  column: string
): IsoColumnOptions<T> {
  return new CheckedIsoColumn<T>(table, column, 'timestamp', isIsoTimestamp)
}
