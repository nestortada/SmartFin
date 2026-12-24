import type { CurrencyCode, ISODateString } from '../../../shared/types';
import type { Account } from '../../accounts';
import type { Transaction } from '../../transactions/types';

export type CreditCardStatementStatus = 'open' | 'pending' | 'paid' | 'overdue' | 'closed';

export type CreditCardStatement = {
  id: string;
  accountId: string;
  statementStartDate: ISODateString;
  statementEndDate: ISODateString;
  paymentDueDate: ISODateString;
  totalAmount: number;
  minimumPaymentAmount?: number;
  currency: CurrencyCode;
  status: CreditCardStatementStatus;
  createdAt: ISODateString;
  updatedAt: ISODateString;
};

export type InstallmentPurchaseStatus = 'active' | 'paid' | 'cancelled';

export type InstallmentPurchase = {
  id: string;
  transactionId: string;
  accountId: string;
  merchantName?: string;
  totalAmount: number;
  currency: CurrencyCode;
  installmentCount: number;
  paidInstallments: number;
  monthlyAmount: number;
  firstDueDate?: ISODateString;
  status: InstallmentPurchaseStatus;
  createdAt: ISODateString;
  updatedAt: ISODateString;
};

export type CreditCardProfile = {
  accountId: string;
  monthlyInterestRate: number;
  createdAt: ISODateString;
  updatedAt: ISODateString;
};

export type CreditCardVisualMetadata = {
  closingDay?: number;
  lastFourDigits?: string;
  managementFee?: number;
  paymentDay?: number;
};

export type CreditCardFormInput = {
  accountId?: string;
  /** undefined keeps the stored rate; null deletes it. 0 is a rate. */
  annualEffectiveInterestRate?: number | null;
  bankName?: string;
  closingDay?: number;
  creditLimit: number;
  lastFourDigits?: string;
  managementFee?: number;
  name: string;
  paymentDay?: number;
};

export type CreditCardMinimumPaymentSimulation = {
  balance: number;
  minimumPayment: number;
  monthlyInterestRate: number;
  monthsToPayOff?: number;
  additionalInterest: number;
  amortizable: boolean;
};

export type CreditCardInstallmentSummary = InstallmentPurchase & {
  pendingInstallments: number;
  progressRatio: number;
  /** 1b.1B (D4 → B): derived settlement; `early` when it happened before the last installment's cycle. */
  settlement?: { settledOn: ISODateString; early: boolean };
  /** 1b.1C (C-2): `paidInstallments` counts the installments whose cycle already closed, not the stored column. */
  progressSource?: 'billedCycles';
};

export type CreditCardSummary = {
  account: Account;
  availableCredit: number;
  currentStatement?: CreditCardStatement;
  installments: CreditCardInstallmentSummary[];
  /** Undefined when the card has no rate: there is nothing to simulate with. */
  minimumPaymentSimulation?: CreditCardMinimumPaymentSimulation;
  nextPaymentAmount: number;
  /** Dates of `recentTransactions`: the pending statement or, without one, the current billing cycle. */
  period: { start: ISODateString; end: ISODateString };
  recentTransactions: Transaction[];
  totalLimit: number;
  usedCredit: number;
  utilizationRatio: number;
};

export type CreditCardsOverview = {
  cards: CreditCardSummary[];
  generatedAt: ISODateString;
};
