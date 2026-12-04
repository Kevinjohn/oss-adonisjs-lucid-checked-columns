import type { LucidModel, LucidRow } from '@adonisjs/lucid/types/model'

/**
 * The table and column a column exception names. When Lucid calls a hook with the attribute and
 * the model, they come from the model, so a stale declared pair cannot misdirect a diagnosis. A
 * direct call names the declared `table` and `column`.
 */
export function columnIdentity(
  table: string,
  column: string,
  attribute: string | undefined,
  model: LucidRow | undefined
): [table: string, column: string] {
  if (!model || attribute === undefined) return [table, column]
  // A direct call may pass a plain row; only a Lucid model can name the column.
  const Model = model.constructor as Partial<LucidModel> | undefined
  if (typeof Model?.$getColumn !== 'function' || typeof Model.table !== 'string') {
    return [table, column]
  }
  const definition = Model.$getColumn(attribute)
  if (!definition) return [table, column]
  return [Model.table, definition.columnName]
}
