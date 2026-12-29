import React from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';

import { Card, MoneyText, signedMoney, spokenMoney, Text } from '../../../../shared/components';
import { colors, shape, spacing, tabularFigures, typography, type ColorScheme } from '../../../../shared/theme';
import { formatCurrency } from '../../../../shared/utils/formatCurrency';
import { transactionDateKey } from '../../../../shared/utils/transactionDate';
import { formatShortDate } from '../../../creditCards/ui/creditCardFormatters';
import { countMonthlyMovements, type DebitCardMovement, type DebitCardSummary } from '../../useCases';

type AccountSectionProps = { card: DebitCardSummary; colorScheme: ColorScheme };

const KIND_LABELS: Record<DebitCardMovement['kind'], string> = {
  income: 'Ingreso',
  other: 'Otro movimiento',
  payment: 'Pago',
  reimbursement: 'Reembolso',
  thirdPartyReturn: 'Devolución',
  topUp: 'Transferencia recibida',
  transferOut: 'Transferencia enviada',
};

const INCOME_TYPE_LABELS = { allowance: 'Mesada', business: 'Negocio', other: 'Otro', salary: 'Salario' };

/** Half of the height of the weekly chart: up what came in, down what went out. */
const BAR_AREA = 44;

/** With the year: the list is not only of this month. */
function formatMovementDate({ transaction }: DebitCardMovement): string {
  const date = transactionDateKey(transaction);
  return `${formatShortDate(date).toLowerCase()} ${date.slice(0, 4)}`;
}

function SectionTitle({ children, colorScheme }: { children: string; colorScheme: ColorScheme }) {
  return (
    <Text accessibilityRole="header" style={[typography.titleLarge, { color: colors[colorScheme].onSurface }]}>{children}</Text>
  );
}

export function RecurringIncomeCard({ card, colorScheme }: AccountSectionProps) {
  const income = card.recurringIncome;
  const hasIncome = income !== undefined && income.frequency !== 'none';
  const frequency = income?.frequency === 'biweekly' ? 'Cada 15 días'
    : income?.frequency === 'monthly' ? 'Cada mes' : `Día ${income?.dayOfMonth ?? 1}`;

  return (
    <Card colorScheme={colorScheme}>
      <SectionTitle colorScheme={colorScheme}>Ingreso programado</SectionTitle>
      {hasIncome ? (
        <MoneyText
          colorScheme={colorScheme}
          label={`${INCOME_TYPE_LABELS[income.incomeType]} · ${frequency}`}
          money={{ amount: income.amount, currency: card.account.currency }}
          variant="titleMedium"
        />
      ) : (
        <Text style={[typography.bodyMedium, { color: colors[colorScheme].onSurfaceVariant }]}>Sin ingreso programado</Text>
      )}
    </Card>
  );
}

export function MonthlyAnalysis({ card, colorScheme }: AccountSectionProps) {
  const theme = colors[colorScheme];
  const { income, netFlow, payments, topUps, transfersOut } = card.monthlyMetrics;
  const { currency } = card.account;
  const count = countMonthlyMovements(card.movements);
  const row = (label: string, amount: number) => (
    <MoneyText colorScheme={colorScheme} label={label} money={{ amount, currency }} variant="titleMedium" />
  );

  return (
    <Card colorScheme={colorScheme}>
      <SectionTitle colorScheme={colorScheme}>Análisis mensual</SectionTitle>
      <MoneyText colorScheme={colorScheme} label="Flujo de caja" money={{ amount: netFlow, currency }} />
      {row('Ingresos', income)}
      {row('Recibido de tus cuentas', topUps)}
      {row('Pagos', payments)}
      {row('Transferido', transfersOut)}
      <View accessibilityLabel={`Movimientos, ${count}`} accessible style={styles.countRow}>
        <Text style={[typography.bodyMedium, { color: theme.onSurfaceVariant }]}>Movimientos</Text>
        <Text style={[typography.titleMedium, tabularFigures, { color: theme.onSurface }]}>{count}</Text>
      </View>
    </Card>
  );
}

export function WeeklyTrend({ card, colorScheme }: AccountSectionProps) {
  const theme = colors[colorScheme];
  const { currency } = card.account;
  const { fontScale } = useWindowDimensions();
  const maxValue = Math.max(...card.weeklyTrend.map(point => Math.abs(point.netAmount)), 1);
  const spoken = card.weeklyTrend.map(({ date, netAmount }) =>
    `${formatShortDate(date).toLowerCase()}, ${spokenMoney(formatCurrency(netAmount, currency), currency)}`).join('; ');

  return (
    <Card colorScheme={colorScheme}>
      <SectionTitle colorScheme={colorScheme}>Tendencia semanal</SectionTitle>
      <Text style={[typography.bodyMedium, { color: theme.onSurfaceVariant }]}>
        Neto de cada día: arriba lo que entró, abajo lo que salió.
      </Text>
      <View accessibilityLabel={spoken} accessibilityRole="image" accessible style={styles.trend}>
        {card.weeklyTrend.map(({ date, label, netAmount }) => {
          const bar = { height: Math.max((Math.abs(netAmount) / maxValue) * BAR_AREA, netAmount === 0 ? 0 : 2) };
          return (
            <View key={date} style={styles.trendColumn}>
              <View style={[styles.trendHalf, styles.trendUp, { borderColor: theme.outline }]}>
                {netAmount > 0 ? <View style={[styles.bar, bar, { backgroundColor: theme.tertiary }]} /> : null}
              </View>
              <View style={styles.trendHalf}>
                {netAmount < 0 ? <View style={[styles.bar, bar, { backgroundColor: theme.primary }]} /> : null}
              </View>
              <Text style={[typography.labelMedium, { color: theme.onSurfaceVariant }]}>{/* Seven columns: with large text three letters would break in two lines. */}
                {fontScale > 1.3 ? label.slice(0, 2) : label}
              </Text>
            </View>
          );
        })}
      </View>
    </Card>
  );
}

export function MovementList({ card, colorScheme }: AccountSectionProps) {
  return (
    <View style={styles.section}>
      <SectionTitle colorScheme={colorScheme}>Últimos movimientos</SectionTitle>
      {card.movements.slice(0, 8).map(movement => (
        <MovementRow colorScheme={colorScheme} key={movement.transaction.id} movement={movement} />
      ))}
      {card.movements.length === 0 ? (
        <Card colorScheme={colorScheme}>
          <Text style={[typography.bodyMedium, { color: colors[colorScheme].onSurfaceVariant }]}>
            Aún no hay movimientos en esta cuenta.
          </Text>
        </Card>
      ) : null}
    </View>
  );
}

function MovementRow({ colorScheme, movement }: { colorScheme: ColorScheme; movement: DebitCardMovement }) {
  const theme = colors[colorScheme];
  const { currency, description, merchantName } = movement.transaction;
  const name = merchantName || description;
  const detail = `${KIND_LABELS[movement.kind]} · ${formatMovementDate(movement)}`;
  const amount = signedMoney({ amount: movement.signedAmount, currency }, 'income');

  return (
    <View
      accessibilityLabel={[name, detail, spokenMoney(amount, currency)].join(', ')}
      accessible
      style={[styles.row, { backgroundColor: theme.surfaceContainer }]}>
      <View style={styles.rowText}>
        <Text style={[typography.titleMedium, { color: theme.onSurface }]}>{name}</Text>
        <Text style={[typography.bodyMedium, { color: theme.onSurfaceVariant }]}>{detail}</Text>
      </View>
      <Text style={[styles.rowAmount, { color: movement.signedAmount > 0 ? theme.tertiary : theme.onSurface }]}>{amount}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { borderRadius: shape.extraSmall, width: '60%' },
  countRow: { alignItems: 'baseline', columnGap: spacing.md, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' },
  row: { alignItems: 'center', borderRadius: shape.large, flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md, padding: spacing.lg },
  rowAmount: { ...typography.titleMedium, ...tabularFigures, marginLeft: 'auto', maxWidth: '100%', textAlign: 'right' },
  // Room for the name: with a large font the amount goes to its own line.
  rowText: { flex: 1, flexBasis: 160, minWidth: 0 },
  section: { gap: spacing.md },
  trend: { flexDirection: 'row' },
  trendColumn: { alignItems: 'center', flex: 1 },
  trendHalf: { alignItems: 'center', height: BAR_AREA, width: '100%' },
  trendUp: { borderBottomWidth: 1, justifyContent: 'flex-end' },
});
