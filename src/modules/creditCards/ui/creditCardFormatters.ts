import type { CreditCardFormInput, CreditCardSummary } from '../types';
import { formatExactCopAmountInput, parseCopAmountText } from '../../../shared/utils/copAmountInput';
import { validCopAmountCents } from '../../../shared/utils/copAmountValidation';
import type { Account } from '../../accounts';
import { parseCreditCardVisualMetadata } from '../useCases';
import {
  EMPTY_FORM_STATE,
  type CreditCardFormState,
} from './creditCardUiTypes';

export function formatShortDate(value?: string): string {
  if (!value) {
    return '--';
  }

  const parts = value.slice(0, 10).split('-');
  if (parts.length !== 3) {
    return value;
  }

  const monthNamesReal = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
  const monthIndex = Number(parts[1]) - 1;

  return `${Number(parts[2])} ${monthNamesReal[monthIndex] ?? ''}`.trim();
}

export function formatPercent(value: number): string {
  return `${Math.round(value * 100)}%`;
}

/** The digits that the app used to make up from the id of the card, and store when the card was edited. */
function inventedLastDigits(cardId: string): string {
  if (cardId.includes('visa') || cardId.includes('nu')) {
    return '4582';
  }
  if (cardId.includes('amex')) {
    return '9012';
  }

  let sum = 0;
  for (let i = 0; i < cardId.length; i++) {
    sum += cardId.charCodeAt(i);
  }

  return String(1000 + (sum % 9000));
}

/**
 * The digits that the person wrote, if any.
 * shortcut: real digits equal to the invented ones (about 1 card in 9,000) stay hidden; to tell them apart, store who wrote them.
 */
export function writtenLastDigits({ description, id }: Pick<Account, 'description' | 'id'>): string | undefined {
  const digits = parseCreditCardVisualMetadata(description).lastFourDigits;
  return digits && digits !== inventedLastDigits(id) ? digits : undefined;
}

export function getBillingDayText(day?: number): string {
  return day ? `Día ${day}` : '--';
}

export function formatCreditLimitInput(value: string): string {
  const digits = value.replace(/\D/g, '');
  if (!digits) {
    return '';
  }

  return Number(digits).toLocaleString('es-CO');
}

export function formatPercentageInput(value: string): string {
  const normalized = value
    .replace(/\./g, ',')
    .replace(/[^\d,]/g, '');
  const separatorIndex = normalized.indexOf(',');
  const hasSeparator = separatorIndex >= 0;
  const integerPart = (hasSeparator
    ? normalized.slice(0, separatorIndex)
    : normalized).replace(/\D/g, '');
  const decimals = hasSeparator
    ? normalized.slice(separatorIndex + 1).replace(/\D/g, '').slice(0, 2)
    : '';

  if (!integerPart && !decimals && !hasSeparator) {
    return '';
  }

  if (hasSeparator) {
    return `${integerPart || '0'},${decimals}`;
  }

  return integerPart;
}

export function parsePercentageInput(value: string): number | undefined {
  if (!value.trim()) {
    return undefined;
  }

  const parsed = Number(value.replace(',', '.'));
  if (!Number.isFinite(parsed)) {
    return undefined;
  }

  return Math.max(parsed, 0) / 100;
}

export function monthlyInterestRateToAnnualEffective(monthlyRate?: number): string {
  if (monthlyRate === undefined || !Number.isFinite(monthlyRate) || monthlyRate < 0) {
    return '';
  }
  if (monthlyRate === 0) {
    return '0';
  }

  const annualRate = (Math.pow(1 + monthlyRate, 12) - 1) * 100;
  return annualRate.toFixed(2).replace('.', ',');
}

function formatDay(value?: number): string {
  return value ? String(value) : '';
}

export function formStateFromCard(card?: CreditCardSummary): CreditCardFormState {
  if (!card) {
    return EMPTY_FORM_STATE;
  }

  const metadata = parseCreditCardVisualMetadata(card.account.description);
  // F1/F3: stored amounts are shown with their exact cents, never rounded. A limit of 0 or one that is not exact, and
  // a fee that is not exact, start empty: the form asks for a valid value and nothing is rewritten until it is typed.
  const limit = card.account.creditLimit?.amount ?? 0;
  const limitText = validCopAmountCents(limit) !== undefined ? formatExactCopAmountInput(limit) ?? '' : '';
  const fee = metadata.managementFee;
  const feeText = fee ? formatExactCopAmountInput(fee) : '';

  return {
    annualEffectiveInterestRate: monthlyInterestRateToAnnualEffective(
      card.minimumPaymentSimulation?.monthlyInterestRate,
    ),
    bankName: card.account.institutionName ?? '',
    closingDay: formatDay(metadata.closingDay),
    creditLimit: limitText,
    invalidStoredLimit: !limitText,
    invalidStoredManagementFee: feeText === undefined,
    lastFourDigits: writtenLastDigits(card.account) ?? '',
    managementFee: feeText ?? '',
    name: card.account.name,
    paymentDay: formatDay(metadata.paymentDay),
  };
}

export const INVALID_CARD_DAY_MESSAGE = 'Los días de corte y de pago van del 1 al 31. Déjalos vacíos si no los sabes.';

/** Check it before `toFormInput`: the days are saved as typed, never moved to the nearest valid one. */
export function hasInvalidCardDay({ closingDay, paymentDay }: CreditCardFormState): boolean {
  return [closingDay, paymentDay].some(day => day.trim() !== '' && !(Number(day) >= 1 && Number(day) <= 31));
}

function parseOptionalDay(value: string): number | undefined {
  return value.trim() ? Number(value) : undefined;
}

/** `shownRate`: the text of the stored rate. It has two decimals, so an untouched field keeps the stored rate instead. */
export function toFormInput(form: CreditCardFormState, accountId?: string, shownRate?: string): CreditCardFormInput {
  const rate = form.annualEffectiveInterestRate.trim();
  return {
    accountId,
    annualEffectiveInterestRate: !rate ? null : rate === shownRate ? undefined : parsePercentageInput(rate),
    bankName: form.bankName.trim() || undefined,
    closingDay: parseOptionalDay(form.closingDay),
    // F1: the text is converted without dropping characters; anything that is not an amount becomes NaN, which the
    // use case rejects. An empty limit is not a limit (F3); an empty fee is no fee, unless the stored one was invalid.
    creditLimit: parseCopAmountText(form.creditLimit) ?? Number.NaN,
    lastFourDigits: form.lastFourDigits.replace(/\D/g, '').slice(0, 4) || undefined,
    managementFee: form.managementFee.trim()
      ? parseCopAmountText(form.managementFee) ?? Number.NaN
      : form.invalidStoredManagementFee ? Number.NaN : undefined,
    name: form.name.trim(),
    paymentDay: parseOptionalDay(form.paymentDay),
  };
}
