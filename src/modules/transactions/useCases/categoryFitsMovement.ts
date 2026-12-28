import type { Category } from '../../categories';

/** Whether a movement of this type can take the category. */
export function categoryFitsMovement(category: Category, movementType: 'income' | 'expense'): boolean {
  return movementType === 'income' ? category.type === 'income' : category.type === 'expense' || category.type === 'debt';
}
