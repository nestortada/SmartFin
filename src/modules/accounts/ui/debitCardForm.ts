import type { Account } from '../types';
import {
  parseDebitCardMetadata,
  type DebitCardFormInput,
  type DebitCardIncomeFrequency,
  type DebitCardIncomeType,
} from '../useCases';
import { formatExactCopAmountInput, parseCopAmountText } from '../../../shared/utils/copAmountInput';
import { validCopAmountCents } from '../../../shared/utils/copAmountValidation';

/**
 * Text state of the debit account form (F1, fase 1b): the amounts are kept as typed with the shared COP input
 * («1.234,56») and converted only when saving, so no character is dropped silently.
 */
export type DebitCardFormState = {
  accountId?: string;
  bankName: string;
  /** Initial balance typed when creating. */
  balanceText: string;
  incomeAmountText: string;
  incomeDayOfMonth?: number;
  incomeFrequency: DebitCardIncomeFrequency;
  incomeType: DebitCardIncomeType;
  /** The stored income was 0 or had more than two decimals: the field starts empty and asks for a valid amount. */
  invalidStoredIncome: boolean;
  name: string;
  /** Edit only: the stored balance, shown read-only and never sent back (D-S). */
  storedBalance?: number;
};

export const EMPTY_DEBIT_CARD_FORM: DebitCardFormState = {
  balanceText: '',
  bankName: '',
  incomeAmountText: '',
  incomeFrequency: 'none',
  incomeType: 'salary',
  invalidStoredIncome: false,
  name: '',
};

export function debitCardFormFromAccount(account: Account): DebitCardFormState {
  const metadata = parseDebitCardMetadata(account);
  const income = metadata.recurringIncome;
  const validIncome = income && validCopAmountCents(income.amount) !== undefined;
  return {
    accountId: account.id,
    balanceText: '',
    bankName: account.institutionName ?? metadata.bankName ?? '',
    incomeAmountText: validIncome ? formatExactCopAmountInput(income.amount) ?? '' : '',
    incomeDayOfMonth: income?.dayOfMonth,
    incomeFrequency: income?.frequency ?? 'none',
    incomeType: income?.incomeType ?? 'salary',
    invalidStoredIncome: Boolean(income && income.frequency !== 'none' && !validIncome),
    name: account.name,
    storedBalance: account.balance.amount,
  };
}

/**
 * Use case input of the form. An empty initial balance is 0; any other text that is not an amount becomes NaN, which
 * the use case rejects with its message. An edit sends no balance.
 */
export function toDebitCardFormInput(form: DebitCardFormState): DebitCardFormInput {
  const amount = (text: string) => parseCopAmountText(text) ?? Number.NaN;
  return {
    accountId: form.accountId,
    bankName: form.bankName,
    currentBalance: form.accountId ? undefined : form.balanceText.trim() ? amount(form.balanceText) : 0,
    name: form.name,
    recurringIncome: form.incomeFrequency === 'none'
      ? { amount: 0, frequency: 'none', incomeType: form.incomeType }
      : {
        amount: amount(form.incomeAmountText),
        // As before 1b.3: the day is sent only when it was set (the field shows 1 until then).
        ...(form.incomeDayOfMonth !== undefined ? { dayOfMonth: form.incomeDayOfMonth } : {}),
        frequency: form.incomeFrequency,
        incomeType: form.incomeType,
      },
  };
}
