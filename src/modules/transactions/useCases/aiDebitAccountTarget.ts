import type { Account } from '../../accounts';
import { isDebitAccount } from '../../accounts/useCases/manageDebitCards';
import { isSystemAccount } from '../../accounts/useCases/systemAccounts';

/**
 * E3 (fase 1b, 2026-12-05): an AI action on a debit account (update or close) may only target a checking or savings
 * account, never «Tarjeta por clasificar». Any other account is not a valid target and is treated as not found.
 */
export function isAiDebitAccountTarget(account: Account): boolean {
  return isDebitAccount(account) && !isSystemAccount(account);
}
