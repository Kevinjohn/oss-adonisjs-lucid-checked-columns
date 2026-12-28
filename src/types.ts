/**
 * Shared public type contracts for the package.
 *
 * @module checked-columns-types
 */
import type { ColumnOptions, LucidRow } from '@adonisjs/lucid/types/model'

/** Column options returned by `jsonColumn`; pass them to Lucid's `@column` decorator. */
export type JsonColumnOptions<T, Input = T> = Pick<ColumnOptions, 'meta'> & {
  /** Validate and JSON-encode a value before Lucid stores it. `null` passes through. */
  prepare(value: Input | null, attribute?: string, model?: LucidRow): string | null
  /** Parse and validate a stored value when Lucid hydrates a model. `null` passes through. */
  consume(value: unknown, attribute?: string, model?: LucidRow): T | null
}

/** A TypeScript type predicate narrowing unknown values to the type one JSON column may hold. */
export type JsonTypePredicate<T> = (value: unknown) => value is T

/**
 * Column options returned by the ISO helpers; pass them to Lucid's `@column` decorator. The adapter
 * must return `null` or the identical canonical string, so store the value in a text column.
 */
export type IsoColumnOptions<T extends string> = {
  /** Refuse a noncanonical value before Lucid stores it. `null` passes through. */
  prepare(value: T | null, attribute?: string, model?: LucidRow): T | null
  /** Refuse a noncanonical stored value when Lucid hydrates a model. `null` passes through. */
  consume(value: unknown, attribute?: string, model?: LucidRow): T | null
}

/** Column options returned by `booleanColumn`; pass them to Lucid's `@column` decorator. */
export type BooleanColumnOptions = {
  /** Refuse a value that is not a boolean before Lucid stores it. `null` passes through. */
  prepare(value: boolean | null, attribute?: string, model?: LucidRow): boolean | null
  /** Keep booleans, convert a stored `0` or `1`, and refuse other values. `null` passes through. */
  consume(value: unknown, attribute?: string, model?: LucidRow): boolean | null
}

declare const isoDateBrand: unique symbol
declare const isoTimestampBrand: unique symbol
/** A calendar date narrowed by `isIsoDate`, in canonical YYYY-MM-DD form. */
export type IsoDate = string & { readonly [isoDateBrand]: true }
/** A UTC instant narrowed by `isIsoTimestamp`, exactly as Date#toISOString returns it. */
export type IsoTimestamp = string & { readonly [isoTimestampBrand]: true }
