import { Exception } from '@adonisjs/core/exceptions'

/** Stored JSON is malformed or fails the column's type predicate. */
export class InvalidPersistedJsonException extends Exception {
  static code = 'E_INVALID_PERSISTED_JSON'
  static status = 500

  constructor(
    readonly table: string,
    readonly column: string
  ) {
    super(`Invalid persisted JSON in ${table}.${column}`)
  }
}

/** A value or its JSON encoding fails the column's type predicate before a write. */
export class InvalidJsonColumnValueException extends Exception {
  static code = 'E_INVALID_JSON_COLUMN_VALUE'
  static status = 500

  constructor(
    readonly table: string,
    readonly column: string
  ) {
    super(`Invalid JSON value for ${table}.${column}`)
  }
}

/** A value accepted by the column's type predicate has no JSON encoding. */
export class UndefinedJsonColumnValueException extends Exception {
  static code = 'E_UNDEFINED_JSON_COLUMN_VALUE'
  static status = 500

  constructor(
    readonly table: string,
    readonly column: string
  ) {
    super(`Cannot persist undefined JSON in ${table}.${column}`)
  }
}

/** JSON encoding threw while preparing a value for a write. */
export class JsonColumnEncodingException extends Exception {
  static code = 'E_JSON_COLUMN_ENCODING'
  static status = 500

  constructor(
    readonly table: string,
    readonly column: string,
    options?: ErrorOptions
  ) {
    super(`Cannot encode JSON in ${table}.${column}`, { cause: options?.cause })
  }
}

/**
 * A value fails the ISO column's required date or timestamp format. `direction` says whether a
 * write (`prepare`) or a stored value (`consume`) was refused.
 */
export class InvalidIsoColumnValueException extends Exception {
  static code = 'E_INVALID_ISO_COLUMN_VALUE'
  static status = 500

  constructor(
    readonly table: string,
    readonly column: string,
    readonly kind: 'date' | 'timestamp',
    readonly direction: 'write' | 'read' = 'read'
  ) {
    super(
      direction === 'write'
        ? `Invalid ${kind} value for ${table}.${column}`
        : `Invalid persisted ${kind} in ${table}.${column}`
    )
  }
}

/**
 * A value is not one the boolean column accepts. `direction` says whether a write (`prepare`) or a
 * stored value (`consume`) was refused.
 */
export class InvalidBooleanColumnValueException extends Exception {
  static code = 'E_INVALID_BOOLEAN_COLUMN_VALUE'
  static status = 500

  constructor(
    readonly table: string,
    readonly column: string,
    readonly direction: 'write' | 'read'
  ) {
    super(
      direction === 'write'
        ? `Invalid boolean value for ${table}.${column}`
        : `Invalid persisted boolean in ${table}.${column}`
    )
  }
}

/** Compatibility alias for {@link InvalidPersistedJsonException}. */
export const E_INVALID_PERSISTED_JSON = InvalidPersistedJsonException
/** Compatibility alias for {@link InvalidJsonColumnValueException}. */
export const E_INVALID_JSON_COLUMN_VALUE = InvalidJsonColumnValueException
/** Compatibility alias for {@link UndefinedJsonColumnValueException}. */
export const E_UNDEFINED_JSON_COLUMN_VALUE = UndefinedJsonColumnValueException
/** Compatibility alias for {@link JsonColumnEncodingException}. */
export const E_JSON_COLUMN_ENCODING = JsonColumnEncodingException
/** Compatibility alias for {@link InvalidIsoColumnValueException}. */
export const E_INVALID_ISO_COLUMN_VALUE = InvalidIsoColumnValueException
/** Compatibility alias for {@link InvalidBooleanColumnValueException}. */
export const E_INVALID_BOOLEAN_COLUMN_VALUE = InvalidBooleanColumnValueException
