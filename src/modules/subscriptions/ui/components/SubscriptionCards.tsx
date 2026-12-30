import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Button, Card, Icon, signedMoney, spokenMoney, Text } from '../../../../shared/components';
import { colors, shape, spacing, tabularFigures, typography, type ColorScheme, type ColorTokens } from '../../../../shared/theme';
import { formatCurrency } from '../../../../shared/utils/formatCurrency';
import type {
  OccurrenceStatus,
  Subscription,
  SubscriptionCharge,
  SubscriptionFormOptions,
  SubscriptionStatus,
} from '../../types';
import { recurrenceLabel, STATUS_LABELS, subscriptionDate } from '../../useCases/subscriptionPresentation';

const statusIcons: Record<SubscriptionStatus | OccurrenceStatus, string> = {
  active: 'check-circle',
  paid: 'check-circle',
  overdue: 'error-outline',
  paused: 'pause-circle-outline',
  pending: 'schedule',
  cancelled: 'remove-circle-outline',
  skipped: 'remove-circle-outline',
};

/** The icon and the word say it; the colour only helps. */
export function StatusTag({ colorScheme, status }: { colorScheme: ColorScheme; status: SubscriptionStatus | OccurrenceStatus }) {
  const color: keyof ColorTokens = status === 'overdue' ? 'error'
    : status === 'active' || status === 'paid' ? 'tertiary' : 'onSurfaceVariant';
  return (
    <View style={styles.status}>
      <Icon color={color} colorScheme={colorScheme} name={statusIcons[status]} size="small" />
      <Text style={[typography.labelLarge, { color: colors[colorScheme][color] }]}>{STATUS_LABELS[status]}</Text>
    </View>
  );
}

/** Name and amount side by side; an amount that does not fit goes to its own line, never truncated. */
function NameAndAmount({ amount, colorScheme, name }: { amount: number; colorScheme: ColorScheme; name: string }) {
  const color = colors[colorScheme].onSurface;
  const money = formatCurrency(amount, 'COP');
  return (
    <View style={styles.nameRow}>
      <Text style={[styles.name, { color }]}>{name}</Text>
      <Text accessibilityLabel={spokenMoney(money, 'COP')} style={[typography.titleMedium, tabularFigures, { color }]}>{money}</Text>
    </View>
  );
}

/** Expected amount of a charge and, once there is a movement, the real one and what changes between them. */
export function ChargeAmounts({ actual, colorScheme, expected }: { actual?: number; colorScheme: ColorScheme; expected: number }) {
  const lines: [label: string, money: string][] = [['Esperado', formatCurrency(expected, 'COP')]];
  if (actual !== undefined) lines.push(['Real', formatCurrency(actual, 'COP')]);
  if (actual !== undefined && actual !== expected) {
    lines.push(['Diferencia', signedMoney({ amount: actual - expected, currency: 'COP' }, 'income')]);
  }
  return (
    <View>
      {lines.map(([label, money]) => (
        <Text
          key={label}
          accessibilityLabel={`${label}: ${spokenMoney(money, 'COP')}`}
          style={[typography.bodyLarge, tabularFigures, { color: colors[colorScheme].onSurface }]}>
          {label}: {money}
        </Text>
      ))}
    </View>
  );
}

/** What TalkBack adds to a button that repeats in every charge. */
export const chargeHint = (charge: SubscriptionCharge) => `${charge.subscriptionName}, ${subscriptionDate(charge.expectedDate, true)}`;

export function ChargeActions({ busy, charge, colorScheme, onLink, onSkip }: {
  busy: boolean;
  charge: SubscriptionCharge;
  colorScheme: ColorScheme;
  onLink: () => void;
  onSkip: () => void;
}) {
  const hint = chargeHint(charge);
  return (
    <View style={styles.actions}>
      <Button accessibilityHint={hint} colorScheme={colorScheme} disabled={busy} icon="skip-next" label="Saltar" onPress={onSkip} variant="text" />
      <Button accessibilityHint={hint} colorScheme={colorScheme} disabled={busy} icon="link" label="Vincular" onPress={onLink} variant="secondary" />
    </View>
  );
}

export function SubscriptionCard({ colorScheme, value, options, onPress }: {
  colorScheme: ColorScheme;
  value: Subscription;
  options: SubscriptionFormOptions;
  onPress: () => void;
}) {
  const theme = colors[colorScheme];
  const category = options.categories.find(item => item.id === value.categoryId)?.name;
  const account = options.accounts.find(item => item.id === value.accountId)?.name
    ?? (value.accountId ? 'Cuenta no disponible' : 'Sin cuenta asignada');
  const recurrence = recurrenceLabel(value.recurrence);
  const next = value.status === 'active' && value.nextChargeDate ? `Próx. ${subscriptionDate(value.nextChargeDate)}`
    : value.status === 'paused' ? 'Cobros futuros en pausa' : 'Historial conservado';
  return (
    <Pressable
      accessibilityLabel={`Ver ${value.name}`}
      accessibilityRole="button"
      // The label replaces the texts inside, so the rest is a hint: a value would be joined to the label on Android.
      accessibilityHint={[spokenMoney(formatCurrency(value.amount, 'COP'), 'COP'), recurrence, STATUS_LABELS[value.status], next, account, category]
        .filter(Boolean).join(', ')}
      onPress={onPress}
      style={({ pressed }) => [styles.card, { backgroundColor: pressed ? theme.surfaceContainerHigh : theme.surfaceContainer }]}>
      <NameAndAmount amount={value.amount} colorScheme={colorScheme} name={value.name} />
      <Text style={[typography.bodyMedium, { color: theme.onSurfaceVariant }]}>
        {[category, recurrence, account].filter(Boolean).join(' · ')}
      </Text>
      <View style={styles.footer}>
        <Text style={[styles.next, { color: theme.onSurfaceVariant }]}>{next}</Text>
        <StatusTag colorScheme={colorScheme} status={value.status} />
      </View>
    </Pressable>
  );
}

export function ChargeCard({ colorScheme, value, options, busy, onLink, onSkip }: {
  colorScheme: ColorScheme;
  value: SubscriptionCharge;
  options: SubscriptionFormOptions;
  busy: boolean;
  onLink: () => void;
  onSkip: () => void;
}) {
  const theme = colors[colorScheme];
  return (
    <Card colorScheme={colorScheme}>
      <View style={styles.block}>
        <NameAndAmount amount={value.expectedAmount} colorScheme={colorScheme} name={value.subscriptionName} />
        <Text style={[typography.bodyMedium, { color: theme.onSurfaceVariant }]}>
          {subscriptionDate(value.expectedDate)} ·{' '}
          {options.accounts.find(item => item.id === value.accountId)?.name ?? 'Sin cuenta asignada'}
        </Text>
        <StatusTag colorScheme={colorScheme} status={value.status} />
        {value.status === 'overdue' ? (
          <Text style={[typography.bodyMedium, { color: theme.onSurfaceVariant }]}>Cobro esperado sin movimiento vinculado.</Text>
        ) : null}
      </View>
      <ChargeActions busy={busy} charge={value} colorScheme={colorScheme} onLink={onLink} onSkip={onSkip} />
    </Card>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, justifyContent: 'flex-end' },
  block: { gap: spacing.xs },
  card: { borderRadius: shape.extraLarge, gap: spacing.xs, padding: spacing.lg },
  footer: { alignItems: 'center', columnGap: spacing.md, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' },
  name: { ...typography.titleMedium, flexGrow: 1, flexShrink: 1 },
  nameRow: { alignItems: 'baseline', columnGap: spacing.md, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' },
  next: { ...typography.bodyMedium, flexShrink: 1 },
  status: { alignItems: 'center', flexDirection: 'row', gap: spacing.xs },
});
