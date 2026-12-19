import { formatExactCopAmountInput } from '../../../shared/utils/copAmountInput';
import { validCopAmountCents } from '../../../shared/utils/copAmountValidation';
import { toExactCopCents } from '../../../shared/utils/exactCopCents';
import type { AiClarificationOption } from '../types';

/**
 * D-G6 (fase 3): one number the user wrote, read with the es-CO convention («.» thousands, «,» decimals).
 * The table of readings was approved by the owner on 2026-12-19 (`__tests__/aiNumberFormat.test.ts`).
 */
export type AiAmountToken = {
  raw: string;
  /** Distinct readings that meet D5 (positive, at most two decimals), in cents. */
  validCents: number[];
  /** Several readings, only the English-style one («1,250.50») or none at all («1.25.000»). */
  needsConfirmation: boolean;
  /** Written with a separator and readable, but every reading has more than two decimals («0,004»); not a percentage. */
  invalid: boolean;
};

const MULTIPLIER_EXPONENTS: Record<string, number> = { k: 3, mil: 3, millon: 6, 'millón': 6, millones: 6 };
const NUMBER_PATTERN = /(\d+(?:[.,]\d+)*)(?:\s*(millones|millón|millon|mil|k)(?![\p{L}\d]))?(\s*%)?/giu;

/** Decimal strings («1250.50») this text can mean; `english` marks the comma-thousands reading. */
function decimalReadings(raw: string): { english: boolean; value: string }[] {
  const readings: { english: boolean; value: string }[] = [];
  if (/^\d+(?:,\d+)?$/.test(raw) || /^[1-9]\d{0,2}(?:\.\d{3})+(?:,\d+)?$/.test(raw)) {
    readings.push({ english: false, value: raw.replace(/\./g, '').replace(',', '.') });
  }
  // A dot followed by exactly three digits only groups thousands («1.500»); otherwise it is a decimal («10.5»).
  if (/^\d+\.(?:\d{1,2}|\d{4,})$/.test(raw)) readings.push({ english: false, value: raw });
  if (/^[1-9]\d{0,2}(?:,\d{3})+(?:\.\d+)?$/.test(raw)) readings.push({ english: true, value: raw.replace(/,/g, '') });
  return readings;
}

/** Moves the decimal point `exponent` places in the string, so «2,5 millones» is exactly 2500000. */
function scaled(value: string, exponent: number): number {
  const [integer = '', fraction = ''] = value.split('.');
  return Number(`${integer}${fraction.slice(0, exponent).padEnd(exponent, '0')}.${fraction.slice(exponent) || '0'}`);
}

export function readAiAmountTokens(text: string): AiAmountToken[] {
  return [...text.matchAll(NUMBER_PATTERN)].map(match => {
    const digits = match[1] ?? '';
    const exponent = match[2] ? MULTIPLIER_EXPONENTS[match[2].toLowerCase()] ?? 0 : 0;
    const readings = decimalReadings(digits);
    const values = [...new Set(readings.map(reading => scaled(reading.value, exponent)))];
    // A percentage («15%») is never an amount: it neither confirms nor is offered as one.
    const validCents = match[3] ? [] : [...new Set(values.flatMap(value => validCopAmountCents(value) ?? []))];
    return {
      invalid: /[.,]/.test(digits) && !match[3] && values.length > 0 && values.every(value => toExactCopCents(value) === undefined),
      needsConfirmation: readings.length === 0 || values.length > 1 || readings.every(reading => reading.english),
      raw: match[0],
      validCents,
    };
  });
}

/** The first number written with a separator whose every reading breaks D5, to reject the request before sending it. */
export function findInvalidAiAmountText(text: string): string | undefined {
  return readAiAmountTokens(text).find(token => token.invalid)?.raw;
}

/**
 * The amount question the guard adds, or undefined when the amount matches an unambiguous number of the text.
 * It never changes the amount: it only asks. A text without digits («cincuenta mil») is not checked.
 */
export function aiAmountFormatQuestion(
  amount: number,
  sourceText: string,
): { options: AiClarificationOption[]; prompt: string } | undefined {
  const tokens = readAiAmountTokens(sourceText);
  if (tokens.length === 0) return undefined;
  const cents = validCopAmountCents(amount);
  const matching = cents === undefined ? [] : tokens.filter(token => token.validCents.includes(cents));
  if (matching.some(token => !token.needsConfirmation)) return undefined;
  const ambiguous = matching[0];
  if (!ambiguous) {
    return { options: [], prompt: '¿Cuál es el importe? El valor propuesto no coincide con los números de tu solicitud.' };
  }
  return {
    options: ambiguous.validCents.map(item => ({ label: `$${formatExactCopAmountInput(item / 100) ?? ''}`, value: String(item / 100) })),
    prompt: `¿Cuál es el importe? «${ambiguous.raw}» se puede leer de más de una forma.`,
  };
}
