import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Icon, MoneyText, spokenMoney } from '../../../../shared/components';
import { colors, shape, spacing, typography, type ColorScheme } from '../../../../shared/theme';
import { formatCurrency } from '../../../../shared/utils/formatCurrency';
import type { DebitCardSummary } from '../../useCases';

const CARD_WIDTH = 312;
export const DEBIT_CARD_GAP = spacing.md;
/** From the start of one card to the start of the next. */
export const DEBIT_CARD_INTERVAL = CARD_WIDTH + DEBIT_CARD_GAP;

type DebitCardPreviewProps = {
  card: DebitCardSummary;
  colorScheme: ColorScheme;
  onPress: () => void;
  /** «cuenta 1 de 3», only spoken. */
  position: string;
  selected: boolean;
};

export function DebitCardPreview({ card, colorScheme, onPress, position, selected }: DebitCardPreviewProps) {
  const theme = colors[colorScheme];
  const { account } = card;
  // An account saved without a bank keeps its own name as the bank.
  const bank = account.institutionName === account.name ? undefined : account.institutionName;
  const balance = spokenMoney(formatCurrency(account.balance.amount, account.currency), account.currency);
  return (
    <Pressable
      accessibilityHint={selected ? undefined : 'Muestra esta cuenta'}
      accessibilityLabel={[account.name, bank, `saldo ${balance}`, position].filter(Boolean).join(', ')}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[
        styles.card,
        selected
          ? { backgroundColor: theme.primaryContainer, borderColor: theme.primary }
          : { backgroundColor: theme.surfaceContainer, borderColor: theme.outlineVariant },
      ]}>
      <View>
        <View style={styles.titleRow}>
          <Text style={[styles.name, { color: selected ? theme.onPrimaryContainer : theme.onSurface }]}>{account.name}</Text>
          {selected ? <Icon color="onPrimaryContainer" colorScheme={colorScheme} name="check-circle" size="small" /> : null}
        </View>
        {bank ? (
          <Text style={[typography.bodyMedium, { color: selected ? theme.onPrimaryContainerVariant : theme.onSurfaceVariant }]}>
            {bank}
          </Text>
        ) : null}
      </View>
      {/* The label of the card already says it. */}
      <View importantForAccessibility="no-hide-descendants">
        <MoneyText
          colorScheme={colorScheme}
          label="Saldo"
          labelHidden
          money={account.balance}
          tone={selected ? 'primary' : 'neutral'}
          variant="headlineSmall"
        />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // A minimum and not a height: large text makes the row taller, and every card takes the height of the tallest one.
  card: {
    borderRadius: shape.largeIncreased,
    borderWidth: 2,
    flexGrow: 1,
    gap: spacing.lg,
    justifyContent: 'space-between',
    minHeight: 136,
    padding: spacing.lg,
    width: CARD_WIDTH,
  },
  name: { ...typography.titleMedium, flex: 1 },
  titleRow: { alignItems: 'center', flexDirection: 'row', gap: spacing.sm },
});
