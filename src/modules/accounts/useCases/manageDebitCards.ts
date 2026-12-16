import type { Account } from '../types';
import type { SqliteAccountRepository } from '../repositories/sqliteAccountRepository';
import {
  CopAmountValidationError,
  INVALID_INITIAL_BALANCE_MESSAGE,
  INVALID_RECURRING_INCOME_MESSAGE,
  requireExactCopAmountCents,
  requireValidCopAmountCents,
} from '../../../shared/utils/copAmountValidation';
import { isSystemAccount, SYSTEM_ACCOUNT_MESSAGE } from './systemAccounts';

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

/** A1 (fase 1b, 2026-12-05): creating a debit account never overwrites another. */
export const DUPLICATE_DEBIT_ACCOUNT_MESSAGE = 'Ya existe una cuenta con ese banco y nombre.';

/** E3 (fase 1b, 2026-12-05): only a debit account (checking or savings) is edited here. */
export const NOT_A_DEBIT_ACCOUNT_MESSAGE = 'La cuenta seleccionada no es una cuenta débito.';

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
  // D-F3 (b): a system account is never edited.
  if (input.accountId !== undefined && isSystemAccount({ id: input.accountId })) throw new Error(SYSTEM_ACCOUNT_MESSAGE);

  const accounts = await repository.getAccounts();
  const existingAccount = input.accountId
    ? accounts.find(account => account.id === input.accountId)
    : undefined;
  // E3: an edit never turns another kind of account (loan, investment, cash, card) into a debit account.
  if (existingAccount && !isDebitAccount(existingAccount)) throw new Error(NOT_A_DEBIT_ACCOUNT_MESSAGE);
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
  // A1: a new account never reuses another account's row. An active debit account with the same bank and name is a
  // duplicate (rejected before any write); a closed one is left as it is and the new account takes a free ID.
  // E2: a rename (a change of identity) onto another active account is rejected by the same rule, the account itself
  // excluded. An edit that keeps its identity is not a rename, so it is accepted even beside a legacy duplicate.
  const renamed = existingAccount !== undefined && !hasIdentity(existingAccount, bankName, name);
  if ((!existingAccount || renamed) && accounts.some(account =>
    account.id !== existingAccount?.id && isActiveDebitAccountNamed(account, bankName, name))) {
    throw new Error(DUPLICATE_DEBIT_ACCOUNT_MESSAGE);
  }
  const now = new Date().toISOString();
  const account: Account = {
    id: existingAccount?.id ?? freeDebitAccountId(accounts, `debit-card-${normalizeSlug(`${bankName}-${name}`) || Date.now()}`),
    balance: existingAccount?.balance ?? {
      amount: initialBalance ?? 0,
      currency: 'COP',
    },
    createdAt: existingAccount?.createdAt ?? now,
    currency: existingAccount?.currency ?? 'COP',
    description: serializeDescription({ bankName, recurringIncome }),
    institutionName: bankName,
    name,
    // E1: an update keeps the stored status; it never reactivates a closed account.
    status: existingAccount?.status ?? 'active',
    type: existingAccount?.type ?? 'bankAccount',
    updatedAt: now,
  };

  await repository.saveAccounts([account]);

  return account;
}

const DEBIT_ACCOUNT_TYPES: Account['type'][] = ['bankAccount', 'savingsAccount'];

/** A debit account is a checking (`bankAccount`) or savings (`savingsAccount`) account, whatever its status. */
export function isDebitAccount(account: Pick<Account, 'type'>): boolean {
  return DEBIT_ACCOUNT_TYPES.includes(account.type);
}

/** Identity text for A1: Unicode composition, case and surrounding or repeated spaces do not make two accounts different. */
function identityText(value: string): string {
  return value.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
}

function isActiveDebitAccountNamed(account: Account, bankName: string, name: string): boolean {
  // D-F3 (c): a system account takes no part in the A1/E2 identity.
  return account.status === 'active' && isDebitAccount(account) && !isSystemAccount(account) && hasIdentity(account, bankName, name);
}

/** A1 identity of any account row: the same bank and name. */
function hasIdentity(account: Account, bankName: string, name: string): boolean {
  // Same default as a save: an account without a bank uses its name as the bank.
  const storedBank = parseDebitCardMetadata(account).bankName?.trim() || account.name.trim();
  return identityText(account.name) === identityText(name) && identityText(storedBank) === identityText(bankName);
}

/** `baseId` if no account row uses it; otherwise the first free `baseId-2`, `baseId-3`… (closed rows included). */
function freeDebitAccountId(accounts: Account[], baseId: string): string {
  const taken = new Set(accounts.map(account => account.id));
  let id = baseId;
  for (let suffix = 2; taken.has(id); suffix += 1) id = `${baseId}-${suffix}`;
  return id;
}

function sameRecurringIncome(income: DebitCardRecurringIncome, stored?: DebitCardRecurringIncome): boolean {
  return stored !== undefined && income.amount === stored.amount && income.frequency === stored.frequency &&
    income.incomeType === stored.incomeType && income.dayOfMonth === stored.dayOfMonth;
}

export async function deleteDebitCard(
  repository: DebitAccountRepository,
  accountId: string,
): Promise<void> {
  // D-F3 (b): a system account is never closed.
  if (isSystemAccount({ id: accountId })) throw new Error(SYSTEM_ACCOUNT_MESSAGE);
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
