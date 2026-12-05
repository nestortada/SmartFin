import type { Account } from '../types';
import type { SqliteAccountRepository } from '../repositories/sqliteAccountRepository';
import {
  CopAmountValidationError,
  INVALID_INITIAL_BALANCE_MESSAGE,
  INVALID_RECURRING_INCOME_MESSAGE,
  requireExactCopAmountCents,
  requireValidCopAmountCents,
} from '../../../shared/utils/copAmountValidation';

export type DebitCardIncomeFrequency = 'none' | 'biweekly' | 'monthly' | 'specificDay';
export type DebitCardIncomeType = 'salary' | 'allowance' | 'business' | 'other';

export type DebitCardRecurringIncome = {
  amount: number;
  dayOfMonth?: number;
  frequency: DebitCardIncomeFrequency;
  incomeType: DebitCardIncomeType;
};

export type DebitCardFormInput = {
  accountId?: string;
  bankName?: string;
  /** Initial balance of a new account. An edit leaves it out: the stored balance is never changed here (D-S). */
  currentBalance?: number;
  name: string;
  recurringIncome?: DebitCardRecurringIncome;
};

/** D-S (fase 1b): editing an account never changes its balance; only a movement does. */
export const DEBIT_BALANCE_NOT_EDITABLE_MESSAGE =
  'El saldo de una cuenta existente no se edita. Registra un movimiento para cambiarlo.';

type DebitAccountRepository = Pick<SqliteAccountRepository, 'getAccounts' | 'saveAccounts'>;

const DEBIT_CARD_META_PREFIX = 'SMARTFIN_DEBIT_CARD_META:';

type DebitCardMetadata = {
  bankName?: string;
  recurringIncome?: DebitCardRecurringIncome;
};

function normalizeSlug(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

function serializeDescription(metadata: DebitCardMetadata): string {
  return `${DEBIT_CARD_META_PREFIX}${JSON.stringify(metadata)}`;
}

export function parseDebitCardMetadata(account: Account): DebitCardMetadata {
  const description = account.description ?? '';

  if (!description.startsWith(DEBIT_CARD_META_PREFIX)) {
    return {
      bankName: account.institutionName,
    };
  }

  try {
    const parsed = JSON.parse(description.slice(DEBIT_CARD_META_PREFIX.length)) as DebitCardMetadata;
    return {
      bankName: parsed.bankName ?? account.institutionName,
      recurringIncome: parsed.recurringIncome,
    };
  } catch {
    return {
      bankName: account.institutionName,
    };
  }
}

export async function saveDebitCardFromForm(
  repository: DebitAccountRepository,
  input: DebitCardFormInput,
): Promise<Account> {
  const name = input.name.trim();
  const bankName = input.bankName?.trim() || name;

  if (!name) {
    throw new Error('Ingresa el nombre de la tarjeta debito.');
  }

  const accounts = await repository.getAccounts();
  const existingAccount = input.accountId
    ? accounts.find(account => account.id === input.accountId)
    : undefined;
  // D-S: an edit keeps the stored balance exactly (negative, with cents or outside the contract); a different one is
  // rejected. F2: a new account takes its initial balance as given, exact to the cent (0 and negative are valid).
  if (existingAccount && input.currentBalance !== undefined && input.currentBalance !== existingAccount.balance.amount) {
    throw new CopAmountValidationError(DEBIT_BALANCE_NOT_EDITABLE_MESSAGE);
  }
  const initialBalance = existingAccount ? undefined : input.currentBalance ?? 0;
  if (initialBalance !== undefined) requireExactCopAmountCents(initialBalance, INVALID_INITIAL_BALANCE_MESSAGE);
  const recurringIncome = input.recurringIncome?.frequency === 'none' ? undefined : input.recurringIncome;
  // F1 (precision a): a scheduled income is exact and > 0. An unchanged stored income is kept as it is.
  if (recurringIncome && !sameRecurringIncome(recurringIncome, existingAccount && parseDebitCardMetadata(existingAccount).recurringIncome)) {
    requireValidCopAmountCents(recurringIncome.amount, INVALID_RECURRING_INCOME_MESSAGE);
  }
  const now = new Date().toISOString();
  const account: Account = {
    id: existingAccount?.id ?? `debit-card-${normalizeSlug(`${bankName}-${name}`) || Date.now()}`,
    balance: existingAccount?.balance ?? {
      amount: initialBalance ?? 0,
      currency: 'COP',
    },
    createdAt: existingAccount?.createdAt ?? now,
    currency: existingAccount?.currency ?? 'COP',
    description: serializeDescription({ bankName, recurringIncome }),
    institutionName: bankName,
    name,
    status: 'active',
    type: existingAccount?.type === 'savingsAccount' ? 'savingsAccount' : 'bankAccount',
    updatedAt: now,
  };

  await repository.saveAccounts([account]);

  return account;
}

function sameRecurringIncome(income: DebitCardRecurringIncome, stored?: DebitCardRecurringIncome): boolean {
  return stored !== undefined && income.amount === stored.amount && income.frequency === stored.frequency &&
    income.incomeType === stored.incomeType && income.dayOfMonth === stored.dayOfMonth;
}

export async function deleteDebitCard(
  repository: DebitAccountRepository,
  accountId: string,
): Promise<void> {
  const accounts = await repository.getAccounts();
  const account = accounts.find(candidate => candidate.id === accountId);

  if (!account) {
    throw new Error('No se encontro la tarjeta debito.');
  }

  await repository.saveAccounts([
    {
      ...account,
      status: 'closed',
      updatedAt: new Date().toISOString(),
    },
  ]);
}
