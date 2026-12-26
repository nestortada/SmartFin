import React from 'react';
import { Text, View } from 'react-native';

import { Button, Card, MoneyText } from '../../../../shared/components';
import { colors, typography, type ColorScheme } from '../../../../shared/theme';
import type { HomeOverview } from '../../useCases/getHomeOverview';
import { shortDate } from '../homeDates';

type DebtCardProps = {
  colorScheme: ColorScheme;
  onOpenCards: (cardId?: string) => void;
  overview: HomeOverview;
};

/** How much is owed and, when a card has a statement to pay, which card and until when: the date is not of the whole debt. */
export function DebtCard({ colorScheme, onOpenCards, overview: { hasCardDebt, nextPayment, summary } }: DebtCardProps) {
  const label = 'Deuda total';
  const money = { amount: summary.totalDebt, currency: summary.currency };

  // A credit balance in one account can cancel the debt of a card: that card still has to be paid.
  if (summary.totalDebt <= 0 && !hasCardDebt) {
    return (
      <Card colorScheme={colorScheme}>
        <MoneyText colorScheme={colorScheme} kind="debt" label={label} money={money} variant="titleMedium" />
      </Card>
    );
  }

  const textStyle = [typography.bodyMedium, { color: colors[colorScheme].onDebtContainer }];
  return (
    <Card colorScheme={colorScheme} tone="debt">
      <View>
        <Text importantForAccessibility="no" style={textStyle}>{label}</Text>
        <MoneyText
          colorScheme={colorScheme}
          kind="debt"
          label={label}
          labelHidden
          money={money}
          tone="debt"
          variant="headlineSmall"
        />
        {nextPayment ? (
          <Text style={textStyle}>
            {`Fecha límite del extracto de ${nextPayment.cardName}: ${shortDate(nextPayment.dueDate)}`}
          </Text>
        ) : null}
      </View>
      {hasCardDebt ? (
        <Button
          colorScheme={colorScheme}
          label={nextPayment ? `Pagar ${nextPayment.cardName}` : 'Ver tarjetas'}
          onPress={() => onOpenCards(nextPayment?.accountId)}
        />
      ) : null}
    </Card>
  );
}
