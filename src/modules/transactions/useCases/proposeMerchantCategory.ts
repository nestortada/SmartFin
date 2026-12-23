import type { Category } from '../../categories';
import type { SqliteTransactionRepository } from '../repositories/sqliteTransactionRepository';

/**
 * Category that the newest saved rule of this merchant proposes for a new movement (D-U11), or undefined without a rule
 * or when its category does not fit the movement. Only reads: the form shows the proposal and the person can change it.
 */
export async function proposeMerchantCategory(
  repository: Pick<SqliteTransactionRepository, 'getMerchantMapping'>,
  merchantName: string,
  movementType: 'income' | 'expense',
  categories: Category[],
): Promise<string | undefined> {
  const merchant = merchantName.trim();
  if (!merchant) return undefined;
  const categoryId = await repository.getMerchantMapping(merchant);
  return categories.find(category => category.id === categoryId
    && (movementType === 'income' ? category.type === 'income' : category.type === 'expense' || category.type === 'debt'))?.id;
}
