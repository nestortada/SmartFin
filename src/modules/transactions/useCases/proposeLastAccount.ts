import type { Account } from '../../accounts';
import { isSelectableDebitAccount } from '../../accounts/useCases/systemAccounts';
import type { AccountUse } from '../repositories/sqliteTransactionRepository';
import type { TransactionType } from '../types';

/**
 * Account that a new movement of this type proposes (D-U10): the one of the last movement registered with that type.
 * Never a closed account nor «Tarjeta por clasificar». `uses` comes newest first.
 */
export function proposeLastAccount(uses: AccountUse[], accounts: Account[], type: TransactionType): Account | undefined {
  for (const use of uses) {
    if (use.type !== type) continue;
    const account = accounts.find(({ id }) => id === use.accountId);
    if (account?.status === 'active'
      && (isSelectableDebitAccount(account) || (type === 'expense' && account.type === 'creditCard'))) return account;
  }
  return undefined;
}
