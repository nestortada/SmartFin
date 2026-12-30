import React from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';

import { BottomSheet, Button, Card, DateField, Icon, MoneyField, MoneyText, spokenMoney, Text } from '../../../../shared/components';
import { colors, minTouchTarget, shape, spacing, typography, type ColorScheme } from '../../../../shared/theme';
import { formatCurrency } from '../../../../shared/utils/formatCurrency';
import type { Account } from '../../../accounts';
import type { CreditCardSummary } from '../../types';

export function CreditCardPaymentAction({
  card,
  colorScheme,
  onPress,
  saving,
}: {
  card: CreditCardSummary;
  colorScheme: ColorScheme;
  onPress: () => void | Promise<void>;
  saving: boolean;
}) {
  const hasDebt = card.usedCredit > 0;
  const tone = hasDebt ? 'debt' : 'neutral';

  return (
    <Card colorScheme={colorScheme} tone={tone}>
      <MoneyText
        colorScheme={colorScheme}
        kind="debt"
        label="Saldo pendiente"
        money={{ amount: card.usedCredit, currency: card.account.currency }}
        tone={tone}
      />
      <Button busy={saving} colorScheme={colorScheme} disabled={!hasDebt} label={`Pagar ${card.account.name}`} onPress={onPress} />
    </Card>
  );
}

export function CreditCardPaymentModal({
  accounts,
  amount,
  card,
  colorScheme,
  date,
  fullDebtSelected,
  onAmountChange,
  onClose,
  onDateChange,
  onSave,
  onSelectAccount,
  onSelectFullDebt,
  saving,
  selectedAccountId,
  visible,
}: {
  accounts: Account[];
  amount: string;
  card?: CreditCardSummary;
  colorScheme: ColorScheme;
  date: string;
  fullDebtSelected: boolean;
  onAmountChange: (value: string) => void;
  onClose: () => void;
  onDateChange: (value: string) => void;
  onSave: () => void;
  onSelectAccount: (accountId: string) => void;
  onSelectFullDebt: () => void;
  saving: boolean;
  selectedAccountId?: string;
  visible: boolean;
}) {
  if (!card) {
    return null;
  }

  const theme = colors[colorScheme];
  const debt = formatCurrency(card.usedCredit, card.account.currency);
  const spokenDebt = spokenMoney(debt, card.account.currency);

  return (
    <BottomSheet
      busy={saving}
      colorScheme={colorScheme}
      footer={<Button busy={saving} colorScheme={colorScheme} label="Registrar pago" onPress={onSave} />}
      onClose={onClose}
      title={`Pagar ${card.account.name}`}
      visible={visible}>
      <View style={styles.block}>
        <Text accessibilityLabel={`Deuda actual: ${spokenDebt}`} style={[typography.titleMedium, { color: theme.onSurface }]}>
          Deuda actual: {debt}
        </Text>
        <Text style={[typography.bodyMedium, { color: theme.onSurfaceVariant }]}>El pago no se suma como gasto del mes.</Text>
      </View>

      <PaymentOption
        colorScheme={colorScheme}
        details={fullDebtSelected
          ? 'Se pagará exactamente la deuda actual, incluidos los centavos.'
          : 'Liquida la deuda completa con centavos exactos.'}
        disabled={saving}
        name={`Pagar deuda total: ${debt}`}
        onPress={onSelectFullDebt}
        selected={fullDebtSelected}
        spoken={`Pagar deuda total: ${spokenDebt}`}
      />

      <MoneyField colorScheme={colorScheme} disabled={saving} label="Monto del pago" onChangeText={onAmountChange} value={amount} />

      <View style={styles.block}>
        <Text accessibilityRole="header" style={[typography.labelLarge, { color: theme.onSurfaceVariant }]}>Cuenta origen</Text>
        {accounts.map(account => {
          const bank = account.institutionName ? `${account.institutionName} · ` : '';
          const balance = formatCurrency(account.balance.amount, account.currency);
          return (
            <PaymentOption
              colorScheme={colorScheme}
              details={`${bank}${balance}`}
              disabled={saving}
              key={account.id}
              name={account.name}
              onPress={() => onSelectAccount(account.id)}
              selected={account.id === selectedAccountId}
              spoken={[account.name, account.institutionName, spokenMoney(balance, account.currency)].filter(Boolean).join(', ')}
            />
          );
        })}
      </View>

      <DateField
        colorScheme={colorScheme}
        fieldLabel="Fecha del pago"
        hint="Hoy o un día anterior: año, mes y día."
        label="¿Cuándo pagaste?"
        // While it saves, the day on screen must stay the one being saved.
        onChange={day => { if (!saving) onDateChange(day); }}
        value={date}
      />
    </BottomSheet>
  );
}

/** One choice: the mark says which one is chosen, besides the colour. */
function PaymentOption({ colorScheme, details, disabled, name, onPress, selected, spoken }: {
  colorScheme: ColorScheme;
  details: string;
  disabled: boolean;
  name: string;
  onPress: () => void;
  selected: boolean;
  /** What TalkBack says, with the amounts in words. */
  spoken: string;
}) {
  const theme = colors[colorScheme];
  // Beside the mark, large text leaves too little width and Android splits a long amount in two lines.
  const stacked = useWindowDimensions().fontScale > 1.3;
  return (
    <Pressable
      accessibilityLabel={spoken}
      accessibilityRole="button"
      accessibilityState={{ disabled, selected }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.option, stacked && styles.stacked, { backgroundColor: selected ? theme.primaryContainer : theme.surfaceContainerHigh }]}>
      <Icon
        color={selected ? 'onPrimaryContainer' : 'onSurfaceVariant'}
        colorScheme={colorScheme}
        name={selected ? 'radio-button-checked' : 'radio-button-unchecked'}
      />
      <View style={!stacked && styles.optionText}>
        <Text style={[typography.titleMedium, { color: selected ? theme.onPrimaryContainer : theme.onSurface }]}>{name}</Text>
        <Text style={[typography.bodyMedium, { color: selected ? theme.onPrimaryContainerVariant : theme.onSurfaceVariant }]}>{details}</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  block: { gap: spacing.sm },
  option: {
    alignItems: 'center',
    borderRadius: shape.medium,
    flexDirection: 'row',
    gap: spacing.md,
    minHeight: minTouchTarget,
    padding: spacing.lg,
  },
  optionText: { flex: 1 },
  stacked: { alignItems: 'flex-start', flexDirection: 'column', gap: spacing.sm },
});
