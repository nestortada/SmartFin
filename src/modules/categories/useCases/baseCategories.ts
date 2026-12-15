import type { Category } from '../types';
import type { CategoryManagementRepository } from './manageCategories';

export const FALLBACK_CATEGORY_ID = 'category-other';

/** D-F1: the base set created on an empty `categories` table (fresh install or after the financial deletion). */
export const BASE_CATEGORIES: readonly Category[] = [
  { id: 'category-income', name: 'Ingresos', type: 'income', macroCategory: 'income', color: '#00e475' },
  { id: 'category-food', name: 'Alimentación', type: 'expense', macroCategory: 'food', color: '#bbc3ff' },
  { id: 'category-transport', name: 'Transporte', type: 'expense', macroCategory: 'transport', color: '#cdbdff' },
  { id: 'category-housing', name: 'Vivienda', type: 'expense', macroCategory: 'housing', color: '#8ea2ff' },
  { id: 'category-entertainment', name: 'Entretenimiento', type: 'expense', macroCategory: 'entertainment', color: '#d7b7ff' },
  { id: 'category-health', name: 'Salud', type: 'expense', macroCategory: 'health', color: '#ffb4ab' },
  { id: 'category-utilities', name: 'Servicios', type: 'expense', macroCategory: 'utilities', color: '#8fd8ff' },
  { id: 'category-debts', name: 'Deudas', type: 'debt', macroCategory: 'debts', color: '#c0acff' },
  { id: 'category-investments', name: 'Inversiones', type: 'investment', macroCategory: 'investments', color: '#62ff96' },
  { id: FALLBACK_CATEGORY_ID, name: 'Otros', type: 'expense', macroCategory: 'other', color: '#c5c5d9' },
];

/**
 * D-F2: idempotent. An empty table gets the whole base set; otherwise only «Otros» is added if missing, so
 * categories the user deleted are never recreated. Only missing IDs reach `saveCategories` (INSERT OR REPLACE),
 * so an existing row is never overwritten. Returns the IDs it inserted.
 */
export async function ensureBaseCategories(
  repository: Pick<CategoryManagementRepository, 'getCategories' | 'saveCategories'>,
): Promise<string[]> {
  const existing = await repository.getCategories();
  const missing = existing.length === 0
    ? BASE_CATEGORIES
    : BASE_CATEGORIES.filter(base => base.id === FALLBACK_CATEGORY_ID && !existing.some(row => row.id === base.id));

  if (missing.length > 0) {
    await repository.saveCategories(missing.map(category => ({ ...category })));
  }

  return missing.map(category => category.id);
}

/** D-F2 (a, b): startup and post-deletion callers must never fail; deleteCategory and the next launch retry. */
export async function tryEnsureBaseCategories(
  repository: Pick<CategoryManagementRepository, 'getCategories' | 'saveCategories'>,
): Promise<boolean> {
  try {
    await ensureBaseCategories(repository);
    return true;
  } catch {
    return false;
  }
}

/**
 * A financial deletion finished by a recovery (`completed` or `cleanupPending`) left `categories` empty after the
 * startup ensure may already have run; any other status changes nothing. Never throws.
 */
export async function ensureBaseCategoriesAfterDeletionRecovery(
  recoveryStatus: string,
  repository: Pick<CategoryManagementRepository, 'getCategories' | 'saveCategories'>,
): Promise<boolean> {
  if (recoveryStatus !== 'completed' && recoveryStatus !== 'cleanupPending') return false;
  return tryEnsureBaseCategories(repository);
}
