import { toExactCopCents } from './exactCopCents';
import { formatExactCopAmountInput } from './copAmountInput';

/** D5 (fase 1b): the single rule for a COP amount entered by the user, a form or the AI. */
export const INVALID_COP_AMOUNT_MESSAGE =
  'El importe debe ser mayor que cero y tener como máximo dos decimales.';

/** A rejected amount or installment count. Its message is meant for the user (the UI shows it as is). */
export class CopAmountValidationError extends Error {}

/**
 * Exact positive cents of an amount about to be written, or undefined. Never rounds: an amount with more than two
 * decimals (0,005 · 10,005 · 1e-7), zero, negative, non-finite or beyond the exact range is not valid.
 */
export function validCopAmountCents(amount: unknown): number | undefined {
  const cents = typeof amount === 'number' ? toExactCopCents(amount) : undefined;
  return cents !== undefined && cents > 0 ? cents : undefined;
}

/** Throws the D5 message (or the given one) unless the amount is positive and exact to the cent; returns its cents. */
export function requireValidCopAmountCents(amount: unknown, message = INVALID_COP_AMOUNT_MESSAGE): number {
  const cents = validCopAmountCents(amount);
  if (cents === undefined) throw new CopAmountValidationError(message);
  return cents;
}

/** Throws the given message unless the amount is exact to the cent; zero and negative amounts are valid (a balance). */
export function requireExactCopAmountCents(amount: unknown, message: string): number {
  const cents = typeof amount === 'number' ? toExactCopCents(amount) : undefined;
  if (cents === undefined) throw new CopAmountValidationError(message);
  return cents;
}

/**
 * D-Z (fase 1b): an installment purchase needs at least one cent per installment, so its total in cents bounds the
 * number of installments. Also applies D5 to the total. Never adjusts the count or the amount.
 */
export function requireInstallmentCountWithinCents(amount: unknown, installmentCount: number): void {
  const cents = requireValidCopAmountCents(amount);
  if (installmentCount <= 1 || cents >= installmentCount) return;
  const total = formatExactCopAmountInput(amount as number);
  throw new CopAmountValidationError(cents === 1
    ? `Una compra de $${total} no se puede diferir a cuotas: regístrala en 1 cuota.`
    : `Una compra de $${total} admite como máximo ${cents} cuotas (cada cuota debe ser de al menos $0,01).`);
}

/** H6 (fase 1b): messages for the account amounts written by the AI. */
export const INVALID_INITIAL_BALANCE_MESSAGE = 'El saldo inicial debe tener como máximo dos decimales.';
export const INVALID_CREDIT_LIMIT_MESSAGE = 'El cupo debe ser mayor que cero y tener como máximo dos decimales.';
export const INVALID_RECURRING_INCOME_MESSAGE =
  'El ingreso recurrente debe ser mayor que cero y tener como máximo dos decimales.';
