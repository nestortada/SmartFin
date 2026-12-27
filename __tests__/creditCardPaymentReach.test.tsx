import React from 'react';
import { ScrollView, StyleSheet, Text, TextInput } from 'react-native';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';

import { CreditCardPaymentModal } from '../src/modules/creditCards/ui/components/CreditCardPayment';
import { creditCardsPalettes } from '../src/modules/creditCards/ui/creditCardsPalette';
import type { CreditCardSummary } from '../src/modules/creditCards/types';
import type { Account } from '../src/modules/accounts';

const account = (id: string) => ({ id, name: id, currency: 'COP', balance: { amount: 1000, currency: 'COP' } }) as Account;

/**
 * Fase 4.2A1: with maximum font and the keyboard open the sheet is taller than the window. The content must scroll and
 * «Registrar pago» must stay outside the scroll, always visible. The real layout is checked on the emulator.
 */
// The first render transforms the whole screen tree; a cold cache (CI) exceeds Jest's 5 s default.
jest.setTimeout(30000);

test('the payment sheet scrolls its content and keeps «Registrar pago» fixed below it', async () => {
  const onSave = jest.fn();
  let view!: ReactTestRenderer;
  await act(async () => {
    view = create(
      <CreditCardPaymentModal
        accounts={[account('a'), account('b'), account('c')]}
        amount=""
        card={{ account: account('card'), usedCredit: 1334320.5 } as CreditCardSummary}
        date="2026-10-11"
        fullDebtSelected={false}
        onAmountChange={() => {}}
        onClose={() => {}}
        onDateChange={() => {}}
        onSave={onSave}
        onSelectAccount={() => {}}
        onSelectFullDebt={() => {}}
        palette={creditCardsPalettes.dark}
        saving={false}
        selectedAccountId="a"
        visible
      />,
    );
  });
  try {
    const scrolls = view.root.findAllByType(ScrollView);
    expect(scrolls).toHaveLength(1);
    const scroll = scrolls[0]!;
    // A tap on an account or on the button while the keyboard is open must act, not only close the keyboard.
    expect(scroll.props.keyboardShouldPersistTaps).toBe('handled');
    // The amount and, since D-U14, the date.
    expect(scroll.findAllByType(TextInput).map(input => input.props.placeholder)).toEqual(['0', 'YYYY-MM-DD']);

    const isSaveLabel = (node: ReactTestInstance) => node.type === Text && node.props.children === 'Registrar pago';
    expect(view.root.findAll(isSaveLabel)).toHaveLength(1);
    expect(scroll.findAll(isSaveLabel)).toHaveLength(0);

    const sheet = scroll.parent!;
    expect(StyleSheet.flatten(sheet.props.style)).toMatchObject({ maxHeight: '90%' });
    let button: ReactTestInstance = view.root.find(isSaveLabel);
    while (!button.props.onPress) button = button.parent!;
    button.props.onPress();
    expect(onSave).toHaveBeenCalledTimes(1);
  } finally {
    await act(async () => view.unmount());
  }
});
