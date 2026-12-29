import type { Category } from '../../categories';
import type { AccountUse } from '../repositories/sqliteTransactionRepository';
import { categoryFitsMovement } from './categoryFitsMovement';

/**
 * The two categories that the form shows without opening «Más»: the last two used by movements of this type and, if there
 * are fewer, the first ones of the catalogue. `uses` comes newest first.
 */
export function recentCategories(uses: AccountUse[], categories: Category[], movementType: 'income' | 'expense'): string[] {
  const fitting = categories.filter(category => categoryFitsMovement(category, movementType)).map(({ id }) => id);
  const used = uses.filter(use => use.type === movementType).map(use => use.categoryId)
    .filter((id): id is string => id !== undefined && fitting.includes(id));
  return [...new Set([...used, ...fitting])].slice(0, 2);
}
