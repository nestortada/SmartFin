import { useEffect, useState } from 'react';
import type { Category } from '../../categories';
import type { AccountUse } from '../repositories/sqliteTransactionRepository';
import { recentCategories } from '../useCases';

type Quick = { income?: string[]; expense?: string[] };

/**
 * Categories in sight for this type, fixed from the first time they are known until the form closes: an option that
 * moves under the finger would save another category. Undefined while `uses` (undefined until read) has not arrived.
 */
export function useQuickCategories(
  open: boolean, movementType: 'income' | 'expense', uses: AccountUse[] | undefined, categories: Category[],
): string[] | undefined {
  const [quick, setQuick] = useState<Quick>({});
  useEffect(() => {
    if (!open) setQuick(current => (current.income || current.expense ? {} : current));
    else if (uses) setQuick(current => (current[movementType] ? current
      : { ...current, [movementType]: recentCategories(uses, categories, movementType) }));
  }, [open, movementType, uses, categories]);
  return quick[movementType];
}
