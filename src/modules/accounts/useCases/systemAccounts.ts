import type { Account } from '../types';

/** «Tarjeta por clasificar»: receives credit purchases whose card is unknown. Stored as `bankAccount` (unchanged). */
export const UNCLASSIFIED_CREDIT_CARD_ACCOUNT_ID = 'account-credit-card-unclassified';

/** D-F3 (fase 2, 2026-12-14): a system account is never edited, closed or used as a debit account. */
export const SYSTEM_ACCOUNT_MESSAGE = 'Esta cuenta la administra SmartFin y no se puede editar ni cerrar.';

/** D-F3: the single predicate for system accounts, by ID, never by type. */
export function isSystemAccount(account: Pick<Account, 'id'>): boolean {
  return account.id === UNCLASSIFIED_CREDIT_CARD_ACCOUNT_ID;
}
