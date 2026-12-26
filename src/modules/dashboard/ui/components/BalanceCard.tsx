import React from 'react';
import { Text, View } from 'react-native';

import { Card, MoneyText } from '../../../../shared/components';
import { colors, typography, type ColorScheme } from '../../../../shared/theme';
import type { DashboardSummary } from '../../types/DashboardSummary';

type BalanceCardProps = { colorScheme: ColorScheme; summary: DashboardSummary };

/** How much there is. */
export function BalanceCard({ colorScheme, summary: { availableBalance, currency, netWorth } }: BalanceCardProps) {
  const label = 'Disponible en tus cuentas';
  return (
    <Card colorScheme={colorScheme} tone="primary">
      <View>
        {/* The amount already says it to TalkBack. */}
        <Text
          importantForAccessibility="no"
          style={[typography.bodyMedium, { color: colors[colorScheme].onPrimaryContainerVariant }]}>
          {label}
        </Text>
        <MoneyText
          colorScheme={colorScheme}
          label={label}
          labelHidden
          money={{ amount: availableBalance, currency }}
          tone="primary"
          variant="displaySmall"
        />
      </View>
      <MoneyText
        colorScheme={colorScheme}
        label="Patrimonio neto"
        money={{ amount: netWorth, currency }}
        tone="primary"
        variant="titleMedium"
      />
    </Card>
  );
}
