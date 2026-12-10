import type { ColumnOptions, LucidRow } from '@adonisjs/lucid/types/model'
import { columnIdentity } from './column_identity.ts'
import {
  E_INVALID_JSON_COLUMN_VALUE,
  E_INVALID_PERSISTED_JSON,
  E_JSON_COLUMN_ENCODING,
  E_UNDEFINED_JSON_COLUMN_VALUE,
} from './errors.ts'
import type { JsonColumnOptions, JsonTypePredicate } from './types.ts'

/** Marks a column declared with `jsonColumn`, so the stored encoding can be read from the model. */
const JSON_COLUMN = Object.freeze({
  json: true,
  checkedColumns: '@kevinjohn/adonisjs-lucid-checked-columns/json',
})

declare const listedValue: unique symbol
type ListedValue<T> = T & { readonly [listedValue]: true }
type IsUnion<T, C = T> = T extends C ? ([C] extends [T] ? false : true) : never
type ListedMember<V extends readonly (string | number)[]> =
  Extract<V, (string | number)[]> extends never
    ? IsLiteralTuple<V> extends true
      ? V[number]
      : ListedValue<V[number]>
    : ListedValue<V[number]>
// Check union members together because an allowlist only contains the selected tuple.
type IsLiteralTuple<V extends readonly (string | number)[]> = [V] extends [readonly []]
  ? true
  : [V] extends [
        readonly [infer Head extends string | number, ...infer Tail extends (string | number)[]],
      ]
    ? IsUnion<Head> extends true
      ? false
      : // A pattern or broad key allows an empty record; a singleton key requires a property.
        {} extends Record<Head, never>
        ? false
        : IsLiteralTuple<Tail>
    : false

declare const denseArray: unique symbol
type DenseArray<T> = T[] & { readonly [denseArray]: true }
type JsonColumnInput<T> = T extends DenseArray<infer Element> ? JsonColumnInput<Element>[] : T

/**
 * Accepts `true` and `false` only.
 *
 * @example
 * ```ts
 * import { isBoolean } from '@kevinjohn/adonisjs-lucid-checked-columns'
 *
 * isBoolean(false) // true
 * ```
 */
export const isBoolean: JsonTypePredicate<boolean> = (value): value is boolean =>
  typeof value === 'boolean'

/**
 * Accepts exactly the strings or numbers listed when the type predicate is created.
 * Readonly literal tuples narrow to their literal union. Mutable tuples and widened lists
 * narrow to a validated member without excluding their entire element type on rejection.
 *
 * @inlineType ListedMember
 *
 * @example
 * ```ts
 * import { isOneOf } from '@kevinjohn/adonisjs-lucid-checked-columns'
 *
 * const isReadingState = isOneOf(['queued', 'finished'] as const)
 * isReadingState('queued') // true
 * ```
 */
export function isOneOf<const V extends readonly (string | number)[]>(
  values: V
): JsonTypePredicate<ListedMember<V>> {
  const allowed = new Set<unknown>()
  for (let index = 0; index < values.length; index++) {
    if (Object.hasOwn(values, index)) allowed.add(values[index])
  }
  return ((value: unknown) => allowed.has(value)) as JsonTypePredicate<ListedMember<V>>
}

/**
 * Narrows to a dense array whose every element passes `acceptsValue`. Sparse arrays are rejected.
 *
 * @inlineType DenseArray
 *
 * @example
 * ```ts
 * import { isArrayOf, isBoolean } from '@kevinjohn/adonisjs-lucid-checked-columns'
 *
 * const isFlags = isArrayOf(isBoolean)
 * isFlags([true, false]) // true
 * ```
 */
export function isArrayOf<T>(acceptsValue: JsonTypePredicate<T>): JsonTypePredicate<DenseArray<T>> {
  return (value): value is DenseArray<T> => {
    if (!Array.isArray(value)) return false
    for (let index = 0; index < value.length; index++) {
      if (!Object.hasOwn(value, index) || !acceptsValue(value[index])) return false
    }
    return true
  }
}

/**
 * Column options that encode one model property as JSON and refuse an invalid value in both
 * directions. `null` passes through unchanged. Text columns receive JSON text from the hooks.
 * PostgreSQL `json` and `jsonb` columns decode values before `consume`, so constrain their accepted
 * top-level JSON types in the database; a decoded JSON string can be mistaken for JSON text, and
 * JSON `null` is indistinguishable from allowed SQL `NULL`. When Lucid calls a hook, exceptions
 * name the model's table and the column's `columnName`; `table` and `column` name it when a hook is
 * called directly.
 * Exceptions name the column, not the row: Lucid hydrates by iterating the adapter result, so the
 * primary key may not be set when a read is refused.
 * A written value is validated before and after encoding. If the database normalizes the value,
 * the predicate must accept the returned representation. For example, PostgreSQL `jsonb` can
 * reorder object keys. Use text storage when validation depends on key order. The `consume` hook
 * validates every read.
 *
 * The hooks run on model saves and hydration only; query builder writes such as
 * `Model.query().update()` bypass them. Query predicates follow the database column type: text
 * columns compare stored encodings, PostgreSQL `json` has no equality operator, and PostgreSQL
 * `jsonb` compares values structurally. For text columns, bind `JSON.stringify(value)` for a scalar
 * or an array of scalars. Text equality is unreliable for objects, because key order changes the
 * text. Also encode array parameters for `jsonb` so `pg` binds JSON rather than a PostgreSQL array.
 * Keep a checked JSON column out of the search payload of `firstOrCreate`, `firstOrNew` and
 * `updateOrCreate`: Lucid reuses that
 * payload for the insert, where an encoded value fails `prepare` or a string-accepting predicate
 * encodes it twice. Search by an ordinary column and put the JSON value in the save payload. Keep
 * it out of the `uniqueKeys` of `fetchOrCreateMany`, `fetchOrNewUpMany` and `updateOrCreateMany`
 * too. They query with the original value and can miss stored text or fail to bind a JSONB array.
 *
 * One stored value `acceptsValue` rejects fails every query that hydrates its row, preloads
 * included. To widen a predicate, deploy the wider reader everywhere before writing the new values.
 * Once such values are stored, the oldest safe rollback target is the wider reader; rolling back
 * further first needs those rows migrated or checked against the old predicate.
 *
 * @throws errors.E_INVALID_JSON_COLUMN_VALUE when a write or its encoding fails `acceptsValue`.
 * @throws errors.E_INVALID_PERSISTED_JSON when a stored value is malformed or fails `acceptsValue`.
 * @throws errors.E_UNDEFINED_JSON_COLUMN_VALUE when an accepted write has no JSON encoding.
 * @throws errors.E_JSON_COLUMN_ENCODING when encoding a write throws. The original error is the
 *   `cause`.
 *
 * @inlineType JsonColumnInput
 *
 * @example
 * ```ts
 * import { isArrayOf, isOneOf, jsonColumn } from '@kevinjohn/adonisjs-lucid-checked-columns'
 * import { BaseModel, column } from '@adonisjs/lucid/orm'
 *
 * class ReadingItem extends BaseModel {
 *   @column(jsonColumn('reading_items', 'labels', isArrayOf(isOneOf(['fiction', 'history']))))
 *   declare labels: ('fiction' | 'history')[] | null
 * }
 * ```
 *
 * @example
 * ```ts
 * import { isOneOf, jsonColumn } from '@kevinjohn/adonisjs-lucid-checked-columns'
 * import { BaseModel, column } from '@adonisjs/lucid/orm'
 *
 * class ReadingItem extends BaseModel {
 *   @column(jsonColumn('reading_items', 'state', isOneOf(['queued', 'finished'] as const)))
 *   declare state: 'queued' | 'finished' | null
 * }
 *
 * // For this text column, compare with the stored encoding.
 * await ReadingItem.query().where('state', JSON.stringify('queued'))
 * ```
 */
export function jsonColumn<T>(
  table: string,
  column: string,
  acceptsValue: JsonTypePredicate<T>
): JsonColumnOptions<T, JsonColumnInput<T>> {
  return new CheckedJsonColumn(table, column, acceptsValue)
}

/**
 * The column options `jsonColumn` returns. `meta`, `prepare` and `consume` are own properties, so
 * Lucid can copy the hooks and a spread into `@column` keeps them.
 */
export class CheckedJsonColumn<T> implements JsonColumnOptions<T, JsonColumnInput<T>> {
  readonly #table: string
  readonly #column: string
  readonly #acceptsValue: JsonTypePredicate<T>
  readonly meta = JSON_COLUMN

  constructor(table: string, column: string, acceptsValue: JsonTypePredicate<T>) {
    this.#table = table
    this.#column = column
    this.#acceptsValue = acceptsValue
  }

  #identify(attribute: string | undefined, model: LucidRow | undefined) {
    return columnIdentity(this.#table, this.#column, attribute, model)
  }

  prepare = (
    value: JsonColumnInput<T> | null,
    attribute?: string,
    model?: LucidRow
  ): string | null => {
    if (value === null) return null
    // Called without a receiver, as the host wrote it.
    const acceptsValue = this.#acceptsValue
    if (!acceptsValue(value))
      throw new E_INVALID_JSON_COLUMN_VALUE(...this.#identify(attribute, model))
    // The lib types promise a string, but functions and undefined serialise to undefined, and an
    // annotated declaration would narrow straight back to string on assignment.
    let encoded: string | undefined
    try {
      encoded = JSON.stringify(value) as string | undefined
    } catch (cause) {
      throw new E_JSON_COLUMN_ENCODING(...this.#identify(attribute, model), { cause })
    }
    if (encoded === undefined) {
      throw new E_UNDEFINED_JSON_COLUMN_VALUE(...this.#identify(attribute, model))
    }
    // Encoding can change the shape (holes and NaN become null, toJSON replaces the value): refuse
    // an encoding the read side would reject instead of storing it.
    if (!acceptsValue(JSON.parse(encoded))) {
      throw new E_INVALID_JSON_COLUMN_VALUE(...this.#identify(attribute, model))
    }
    return encoded
  }

  consume = (value: unknown, attribute?: string, model?: LucidRow): T | null => {
    if (value === null) return null
    const acceptsValue = this.#acceptsValue
    let parsed: unknown = value
    try {
      if (typeof value === 'string') parsed = JSON.parse(value)
    } catch {
      // No cause: the parser's message can quote the stored text, which may hold private data.
      throw new E_INVALID_PERSISTED_JSON(...this.#identify(attribute, model))
    }
    if (!acceptsValue(parsed))
      throw new E_INVALID_PERSISTED_JSON(...this.#identify(attribute, model))
    return parsed
  }
}

/**
 * Whether a model column was declared with `jsonColumn`; pass `Model.$getColumn(name)`.
 *
 * @example
 * ```ts
 * import { isBoolean, isJsonColumn, jsonColumn } from '@kevinjohn/adonisjs-lucid-checked-columns'
 * import { BaseModel, column } from '@adonisjs/lucid/orm'
 *
 * class ReadingItem extends BaseModel {
 *   @column(jsonColumn('reading_items', 'finished', isBoolean))
 *   declare finished: boolean | null
 * }
 *
 * ReadingItem.boot()
 * isJsonColumn(ReadingItem.$getColumn('finished')) // true
 * ```
 */
export function isJsonColumn(options: Pick<ColumnOptions, 'meta'> | undefined): boolean {
  return options?.meta?.checkedColumns === JSON_COLUMN.checkedColumns
}
