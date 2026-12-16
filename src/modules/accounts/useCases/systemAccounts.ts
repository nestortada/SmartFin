import type { Account } from '../types';

/** «Tarjeta por clasificar»: receives credit purchases whose card is unknown. Stored as `bankAccount` (unchanged). */
export const UNCLASSIFIED_CREDIT_CARD_ACCOUNT_ID = 'account-credit-card-unclassified';

/** D-F3 (fase 2, 2026-12-14): a system account is never edited, closed or used as a debit account. */
export const SYSTEM_ACCOUNT_MESSAGE = 'Esta cuenta la administra SmartFin y no se puede editar ni cerrar.';

/** D-F3 (b): its balance never moves; it only receives credit purchases whose card is unknown. */
export const SYSTEM_ACCOUNT_BALANCE_MESSAGE = '«Tarjeta por clasificar» solo recibe compras a crédito: elige otra cuenta.';

/** D-F3 (b): a legacy movement on it (from before 2.2) only takes edits that keep its balance. */
export const SYSTEM_ACCOUNT_LEGACY_MESSAGE =
  'Este movimiento de «Tarjeta por clasificar» solo admite cambios que no muevan su saldo (importe, cuenta y tipo).';

/** D-F3: the single predicate for system accounts, by ID, never by type. */
export function isSystemAccount(account: Pick<Account, 'id'>): boolean {
  return account.id === UNCLASSIFIED_CREDIT_CARD_ACCOUNT_ID;
}

/** D-F3 (a): accounts a user can pick for a debit expense, an income or a transfer: cash, checking or savings. */
export function isSelectableDebitAccount(account: Pick<Account, 'id' | 'type'>): boolean {
  return ['cash', 'bankAccount', 'savingsAccount'].includes(account.type) && !isSystemAccount(account);
}
