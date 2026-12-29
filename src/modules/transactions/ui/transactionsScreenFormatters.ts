import type { Transaction, TransactionType } from '../types';
import { MONTH_NAMES_SPANISH } from '../hooks/useTransactionsList';
import { bogotaToday, transactionDateKey } from '../../../shared/utils/transactionDate';
import { formatExactCopAmountInput } from '../../../shared/utils/copAmountInput';
import { formatCurrency } from '../../../shared/utils/formatCurrency';

/**
 * From paymentMethod, as in the balances; the note may keep the text of an older state. An old movement without it is debit,
 * unless its account is a credit card (owner's decision, stage 4.2B).
 */
export function getOperationType(tx: Transaction, accounts: { id: string; type?: string }[]): 'Débito' | 'Crédito' {
  return tx.paymentMethod === 'credit' || accounts.find(account => account.id === tx.accountId)?.type === 'creditCard'
    ? 'Crédito' : 'Débito';
}

export type TransactionDateGroup = {
  data: Transaction[];
  date: string;
};

export function groupTransactionsByDate(transactions: Transaction[]): TransactionDateGroup[] {
  const groups: Record<string, Transaction[]> = {};

  transactions.forEach(transaction => {
    const date = transactionDateKey(transaction);
    groups[date] = groups[date] ?? [];
    groups[date]?.push(transaction);
  });

  return Object.keys(groups).map(date => ({
    date,
    data: groups[date] ?? [],
  }));
}

export function movementTypeName(type: TransactionType, isIncome: boolean): string {
  if (type === 'refund') return isIncome ? 'reembolso' : 'devolución';
  if (type === 'creditCardPayment') return 'pago de tarjeta';
  if (type === 'internalTransfer') return 'transferencia';
  return isIncome ? 'ingreso' : 'gasto';
}

export function formatTransactionDateHeader(date: string): string {
  const today = bogotaToday();
  const yesterday = bogotaToday(new Date(Date.now() - 86400000));

  if (date === today) return 'HOY';
  if (date === yesterday) return 'AYER';

  const parts = date.split('-');
  if (parts.length < 3) return date;

  const [year, month, day] = parts;
  return `${day} DE ${(MONTH_NAMES_SPANISH[month as string] ?? month as string).toUpperCase()} DE ${year}`;
}

export function formatCOP(value: number): string {
  return formatCurrency(value, 'COP');
}

export function formatAmountInputForForm(value: number): string {
  const amount = Math.max(value, 0);
  return formatExactCopAmountInput(amount) ?? amount.toLocaleString('es-CO', { maximumFractionDigits: 2 });
}
