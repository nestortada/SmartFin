import { toExactCopCents } from './exactCopCents';

// Only the currency can go before the sign, or between it and the amount: «Cuota - 1500», «– Cuota 1500» and «Cuota (1500)» are not negative.
const MINUS_FIRST = /^(?:\s|\$|COP)*[-\u2212\u2013](?:\s|\$|COP)*(?:[\d.,]|$)/i;
const IN_PARENTHESES = /^(?:\s|\$|COP)*\((?:\s|\$|COP|[-\u2212\u2013])*\d(?:[\d.,\s]|\$|COP)*\)(?:\s|\$|COP)*$/i;

/**
 * Groups the thousands of a text whose dots are thousands separators. Keeps incomplete decimals, and also a third one:
 * dropping it would change the amount without telling (4.2A1); the parsers reject it.
 * Negative with a minus first («-», «−» or «–») or in the accounting format «(1.500)».
 */
export function formatCopAmountInput(value: string): string {
  const clean = value.replace(/[^\d,]/g, '');
  const [integer = '', ...decimals] = clean.split(',');
  const grouped = integer
    .replace(/^0+(?=\d)/, '')
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const negative = value.trim().startsWith('-') || MINUS_FIRST.test(value) || IN_PARENTHESES.test(value);
  const prefix = negative ? '-' : '';
  return (
    prefix +
    (decimals.length ? `${grouped},${decimals.join('')}` : grouped)
  );
}

const digitsOf = (text: string) => text.replace(/\D/g, '');
const GROUPED_AMOUNT = /^[^\d.,]*[1-9]\d{0,2}(?:\.\d{3})+(?:,\d*)?[^\d.,]*$/;

/**
 * Text of an amount field after an edit (4.2A1, table approved by the owner). A dot typed at the end is the decimal comma;
 * one typed in the middle is ignored. In a pasted text dots group thousands only if they form groups («1.500»).
 */
export function editCopAmountInput(previous: string, next: string): string {
  const dot = next.lastIndexOf('.');
  if (dot < 0 || next.includes(',')) return formatCopAmountInput(next);
  const before = digitsOf(previous);
  const after = digitsOf(next);
  const comma = previous.indexOf(',');
  const withDecimalDot = () => formatCopAmountInput(`${next.slice(0, dot)},${next.slice(dot + 1)}`);
  const dotAtShownComma = comma >= 0 && digitsOf(next.slice(0, dot)) === digitsOf(previous.slice(0, comma));
  // One key. The native text may still have the dots of an earlier text, so what counts is the digits, not where dots are.
  if (dotAtShownComma && Math.abs(after.length - before.length) === 1) return withDecimalDot();
  if (GROUPED_AMOUNT.test(next)) return formatCopAmountInput(next);
  if (dotAtShownComma || (after === before && next.endsWith('.'))) return withDecimalDot();
  const oneDigitDeleted = after.length === before.length - 1
    && [...before].some((_, index) => before.slice(0, index) + before.slice(index + 1) === after);
  // The app never leaves four digits before a dot: «1500.5» over «1.500» is a paste.
  const oneDigitAdded = before !== '' && after.length === before.length + 1 && after.startsWith(before)
    && !/\d{4}\.\d$/.test(next);
  if (after === before || oneDigitDeleted || oneDigitAdded) return formatCopAmountInput(next);

  // Several characters: a paste, a replacement or a deleted selection.
  const shortest = Math.min(previous.length, next.length);
  let start = 0;
  while (start < shortest && previous[start] === next[start]) start++;
  let end = 0;
  while (end < shortest - start && previous[previous.length - 1 - end] === next[next.length - 1 - end]) end++;
  const inserted = next.slice(start, next.length - end);
  const replacing = inserted !== '' && start + end < previous.length;
  // Pasting «12.50» over «12.000»: the dot is common to both texts, but it belongs to the pasted one.
  if (replacing && /^[^.,]*\.\d{1,2}[^\d.,]*$/.test(next)) return formatCopAmountInput(next.replace('.', ','));
  // Dots outside the inserted text were put by the app and formatCopAmountInput drops them.
  return formatCopAmountInput(next.slice(0, start) + inserted.replace(/\./g, ',') + next.slice(next.length - end));
}

/** Whether a field text has more than two decimals, so the form can say so instead of a generic error. */
export function hasTooManyCopDecimals(text: string): boolean {
  return /,\d{3}/.test(text);
}

/**
 * Input text of a stored two-decimal amount, built from its exact cents («10.000,40»). Never rounds:
 * undefined for negative amounts or amounts that are not canonical two-decimal doubles (6B.3).
 */
export function formatExactCopAmountInput(amount: number): string | undefined {
  const cents = toExactCopCents(amount);
  if (cents === undefined || cents < 0) return undefined;
  const integer = formatCopAmountInput(String(Math.floor(cents / 100)));
  const fraction = cents % 100;
  return fraction ? `${integer},${String(fraction).padStart(2, '0')}` : integer;
}

export function parseCopAmountDraft(value: string): number {
  const normalized = value.replace(/\./g, '').replace(',', '.');
  if (!/^-?\d+(?:\.\d{0,2})?$/.test(normalized)) return 0;
  const amount = Number(normalized);
  return Number.isFinite(amount) &&
    Math.abs(amount) <= Number.MAX_SAFE_INTEGER / 100
    ? amount
    : 0;
}

/**
 * Amount of a form field typed with formatCopAmountInput, or undefined when the text is empty or not an amount
 * («-», beyond the exact range). Unlike parseCopAmountDraft, never turns an invalid text into 0 (F1, fase 1b): the
 * caller decides what an empty field means and passes anything else to the D5 validators, which reject it.
 */
export function parseCopAmountText(value: string): number | undefined {
  const normalized = value.trim().replace(/\./g, '').replace(',', '.');
  if (!/^-?\d+(?:\.\d{0,2})?$/.test(normalized)) return undefined;
  const amount = Number(normalized);
  return Number.isFinite(amount) && Math.abs(amount) <= Number.MAX_SAFE_INTEGER / 100 ? amount : undefined;
}

/**
 * Read-only text of a stored balance (D-S, fase 1b): exact cents with sign («-50.000,25»). A stored value outside the
 * two-decimal contract is shown as stored («10,005»), never rounded.
 */
export function formatStoredCopBalance(amount: number): string {
  const exact = formatExactCopAmountInput(Math.abs(amount));
  const sign = amount < 0 ? '-' : '';
  return exact === undefined ? String(amount).replace('.', ',') : `${sign}${exact}`;
}
