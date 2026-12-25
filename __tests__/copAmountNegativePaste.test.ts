// Pasting a negative amount written with a typographic minus or in accounting format gave a positive one (owner, 2026-12-25).
import { toDebitCardFormInput } from '../src/modules/accounts/ui/debitCardForm';
import { parseSubscriptionAmount } from '../src/modules/subscriptions/useCases/subscriptionPresentation';
import { editCopAmountInput, formatCopAmountInput, parseCopAmountDraft, parseCopAmountText } from '../src/shared/utils/copAmountInput';
import { validCopAmountCents } from '../src/shared/utils/copAmountValidation';

const NEGATIVE = [
  ['-1500', '-1.500', -1500],
  ['\u22121500', '-1.500', -1500],
  ['\u20131500', '-1.500', -1500],
  ['\u2212 $ 1.500,75', '-1.500,75', -1500.75],
  ['$ -1.500', '-1.500', -1500],
  ['$\u00a0\u22121.500', '-1.500', -1500],
  ['COP \u22121500.75', '-1.500,75', -1500.75],
  ['(1.500)', '-1.500', -1500],
  ['(1500.75)', '-1.500,75', -1500.75],
  ['($ 1.500,75)', '-1.500,75', -1500.75],
  ['$ (1.500)', '-1.500', -1500],
  [' (1.500) COP ', '-1.500', -1500],
  ['(1.500 COP)', '-1.500', -1500],
  ['(1.500 $)', '-1.500', -1500],
  ['(1.500) $', '-1.500', -1500],
  ['(-1.500)', '-1.500', -1500],
] as const;

describe('a pasted negative amount keeps its sign', () => {
  test.each(NEGATIVE)('%j is %s, over an empty field, another amount or the same one', (pasted, shown, amount) => {
    for (const previous of ['', '2.000', '1.500', '1.500,75']) {
      const text = editCopAmountInput(previous, pasted);
      expect(text).toBe(shown);
      // The forms format again the text they show.
      expect(formatCopAmountInput(text)).toBe(shown);
      expect(parseCopAmountText(text)).toBe(amount);
      expect(parseCopAmountDraft(text)).toBe(amount);
    }
  });

  test.each(NEGATIVE)('%j is a negative initial balance, and no amount where it must be positive', (pasted, shown, amount) => {
    const balanceText = editCopAmountInput('', pasted);
    expect(toDebitCardFormInput({
      bankName: '', balanceText, incomeAmountText: '', incomeFrequency: 'none', incomeType: 'salary', name: 'Sintética',
    } as Parameters<typeof toDebitCardFormInput>[0]).currentBalance).toBe(amount);
    expect(validCopAmountCents(parseCopAmountDraft(balanceText))).toBeUndefined();
    expect(() => parseSubscriptionAmount(shown)).toThrow('Introduce un importe válido en COP.');
  });

  test('a minus typed before the digits, with any of its signs, is kept while typing', () => {
    for (const minus of ['-', '\u2212', '\u2013']) {
      const text = [...'1500'].reduce((shown, key) => editCopAmountInput(shown, shown + key), editCopAmountInput('', minus));
      expect(text).toBe('-1.500');
    }
  });
});

test.each([
  ['1.500', '1.500'],
  ['$ 1.500', '1.500'],
  ['1.500 COP', '1.500'],
  // Not a sign: a dash between or after the digits, or in a sentence.
  ['1500-', '1.500'],
  ['1500-20', '150.020'],
  ['Cuota - 1500', '1.500'],
  ['\u2013 Cuota 1500', '1.500'],
  // A text that starts with «-» was always negative.
  ['- Cuota 1500', '-1.500'],
  // Not the accounting format: the parentheses do not hold the whole amount.
  ['Cuota (1500)', '1.500'],
  ['(1)500', '1.500'],
  ['(1500', '1.500'],
  ['()', ''],
])('%j is still %j', (pasted, shown) => {
  expect(editCopAmountInput('', pasted)).toBe(shown);
});
