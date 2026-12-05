import type { Account } from '../../accounts';
import { isDebitAccount } from '../../accounts/useCases/manageDebitCards';
// Concrete files, not module indexes: the planner stays out of the transactions <-> creditCards import cycle.
import { UNCLASSIFIED_CREDIT_CARD_ACCOUNT_ID } from '../../creditCards/useCases/creditCardTransactionRelations';

/**
 * E3 (fase 1b, 2026-12-05): an AI action on a debit account (update or close) may only target a checking or savings
 * account, never «Tarjeta por clasificar». Any other account is not a valid target and is treated as not found.
 */
export function isAiDebitAccountTarget(account: Account): boolean {
  return isDebitAccount(account) && account.id !== UNCLASSIFIED_CREDIT_CARD_ACCOUNT_ID;
}
