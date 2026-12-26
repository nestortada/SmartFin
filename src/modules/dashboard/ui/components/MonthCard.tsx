import React from 'react';
import { Text } from 'react-native';

import { Card, MoneyText } from '../../../../shared/components';
import { colors, typography, type ColorScheme } from '../../../../shared/theme';
import type { DashboardSummary } from '../../types/DashboardSummary';

const monthNames = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

type MonthCardProps = {
  colorScheme: ColorScheme;
  summary: DashboardSummary;
  /** Civil date, YYYY-MM-DD. */
  today: string;
};

export function MonthCard({ colorScheme, summary, today }: MonthCardProps) {
  const { currency } = summary;
  const row = { colorScheme, variant: 'titleMedium' } as const;
  return (
    <Card colorScheme={colorScheme}>
      <Text accessibilityRole="header" style={[typography.titleMedium, { color: colors[colorScheme].onSurface }]}>
        {monthNames[Number(today.slice(5, 7)) - 1]}
      </Text>
      <MoneyText {...row} kind="income" label="Ingresos" money={{ amount: summary.monthlyIncome, currency }} />
      <MoneyText {...row} kind="expense" label="Gastos" money={{ amount: summary.monthlyExpenses, currency }} />
      <MoneyText {...row} label="Ahorro neto" money={{ amount: summary.monthlySavings, currency }} />
    </Card>
  );
}
