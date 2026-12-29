import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Icon, signedMoney, spokenMoney } from '../../../../shared/components';
import { colors, shape, spacing, tabularFigures, typography } from '../../../../shared/theme';
import type { Category } from '../../../categories';
import type { Transaction } from '../../types';

type TransactionCardProps = {
  tx: Transaction;
  isDark: boolean;
  categories: Category[];
  accounts: Array<{
    id: string;
    name: string;
    type?: string;
  }>;
  onPress?: (tx: Transaction) => void;
};

const categoryIcons: Record<Category['macroCategory'], string> = {
  income: 'payments',
  food: 'restaurant',
  transport: 'directions-bus',
  housing: 'home',
  entertainment: 'movie',
  health: 'favorite',
  utilities: 'receipt',
  debts: 'account-balance',
  investments: 'trending-up',
  other: 'category',
};

/** What it is: these two have no category of their own. */
function describe(tx: Transaction, category?: Category): { icon: string; name: string } {
  if (tx.type === 'internalTransfer') return { icon: 'swap-horiz', name: 'Transferencia' };
  if (tx.type === 'creditCardPayment') return { icon: 'credit-card', name: 'Pago de tarjeta' };
  return { icon: categoryIcons[category?.macroCategory ?? 'other'] ?? categoryIcons.other, name: category?.name ?? 'Otros' };
}

export const TransactionCard: React.FC<TransactionCardProps> = ({
  tx,
  isDark,
  categories,
  accounts,
  onPress,
}) => {
  const colorScheme = isDark ? 'dark' : 'light';
  const theme = colors[colorScheme];
  const category = categories.find(({ id }) => id === tx.categoryId);
  const { icon, name } = describe(tx, category);
  const title = tx.merchantName || tx.description;
  const isIncome = tx.direction === 'inflow';
  const amount = signedMoney({ amount: tx.amount, currency: tx.currency }, isIncome ? 'income' : 'expense');
  const details = [name, accounts.find(({ id }) => id === tx.accountId)?.name ?? 'Cuenta'];
  if (tx.datePrecision === 'dateTime' && tx.localTime) details.push(`${tx.localTime} en Colombia`);

  return (
    <Pressable
      accessibilityHint="Abre el detalle"
      accessibilityLabel={[title, spokenMoney(amount, tx.currency), ...details].join(', ')}
      accessibilityRole="button"
      onPress={() => onPress?.(tx)}
      style={({ pressed }) => [styles.card, { backgroundColor: pressed ? theme.surfaceContainerHigh : theme.surfaceContainer }]}>
      {/* The border is the colour that the person gave to the category; its name is next to it. */}
      <View style={[styles.icon, { backgroundColor: theme.surfaceContainerHigh, borderColor: category?.color || theme.outlineVariant }]}>
        <Icon color="onSurfaceVariant" colorScheme={colorScheme} name={icon} size="small" />
      </View>
      <View style={styles.texts}>
        <View style={styles.titleRow}>
          <Text style={[styles.title, { color: theme.onSurface }]}>{title}</Text>
          {/* When it does not fit next to the title it goes below. It is never truncated, but a long one may wrap. */}
          <Text style={[styles.amount, { color: isIncome ? theme.tertiary : theme.onSurface }]}>{amount}</Text>
        </View>
        <Text style={[typography.bodyMedium, { color: theme.onSurfaceVariant }]}>{details.join(' · ')}</Text>
      </View>
    </Pressable>
  );
};

const ICON_TILE = 40;

const styles = StyleSheet.create({
  amount: { ...typography.titleMedium, ...tabularFigures, marginLeft: 'auto', maxWidth: '100%', textAlign: 'right' },
  card: { borderRadius: shape.large, flexDirection: 'row', gap: spacing.md, padding: spacing.md },
  icon: { alignItems: 'center', borderRadius: shape.full, borderWidth: 2, height: ICON_TILE, justifyContent: 'center', width: ICON_TILE },
  texts: { flex: 1, gap: spacing.xs },
  title: { ...typography.titleMedium, flexShrink: 1, maxWidth: '100%' },
  titleRow: { columnGap: spacing.md, flexDirection: 'row', flexWrap: 'wrap' },
});
