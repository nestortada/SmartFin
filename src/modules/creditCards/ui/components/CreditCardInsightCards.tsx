import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Card, MoneyText, spokenMoney } from '../../../../shared/components';
import { colors, shape, spacing, tabularFigures, typography, type ColorScheme } from '../../../../shared/theme';
import { formatCurrency, formatWholeCurrency } from '../../../../shared/utils/formatCurrency';
import { transactionDateKey } from '../../../../shared/utils/transactionDate';
import type { CreditCardInstallmentSummary, CreditCardSummary } from '../../types';
import { parseCreditCardVisualMetadata } from '../../useCases';
import { formatPercent, formatShortDate, getBillingDayText } from '../creditCardFormatters';
import { CardRowsSection } from './CardRowsSection';

type CardSectionProps = { card: CreditCardSummary; colorScheme: ColorScheme };

/** Decorative: the text next to it says the same. */
function ProgressBar({ colorScheme, ratio }: { colorScheme: ColorScheme; ratio: number }) {
  const theme = colors[colorScheme];
  return (
    <View style={[styles.track, { backgroundColor: theme.surfaceContainerHigh }]}>
      <View style={[styles.fill, { backgroundColor: theme.primary, width: `${Math.round(ratio * 100)}%` }]} />
    </View>
  );
}

export function CreditCardLimitCard({ card, colorScheme }: CardSectionProps) {
  const theme = colors[colorScheme];
  const { currency } = card.account;
  return (
    <Card colorScheme={colorScheme}>
      <View>
        <Text importantForAccessibility="no" style={[typography.bodyMedium, { color: theme.onSurfaceVariant }]}>Cupo disponible</Text>
        <MoneyText
          colorScheme={colorScheme}
          label="Cupo disponible"
          labelHidden
          money={{ amount: card.availableCredit, currency }}
          variant="headlineMedium"
        />
      </View>
      <ProgressBar colorScheme={colorScheme} ratio={card.utilizationRatio} />
      <Text style={[typography.bodyMedium, { color: theme.onSurface }]}>
        {formatPercent(card.utilizationRatio)} del cupo usado
      </Text>
      <MoneyText colorScheme={colorScheme} label="Cupo total" money={{ amount: card.totalLimit, currency }} variant="titleMedium" />
    </Card>
  );
}

export function CreditCardDatesCard({ card, colorScheme }: CardSectionProps) {
  const theme = colors[colorScheme];
  const metadata = parseCreditCardVisualMetadata(card.account.description);
  // Without a payment day, the date of the statement card; without a closing day there is no date to show.
  const { statement } = card;
  const isDerived = statement !== undefined && statement !== 'unavailable';
  const closingDate = isDerived ? undefined : card.currentStatement?.statementEndDate;
  const dueDate = isDerived ? statement.nextPayment?.dueDate : card.currentStatement?.paymentDueDate;
  const row = (label: string, value: string) => (
    <View accessibilityLabel={`${label}, ${value === '--' ? 'sin fecha' : value}`} accessible style={styles.dateRow}>
      <Text style={[typography.bodyMedium, { color: theme.onSurfaceVariant }]}>{label}</Text>
      <Text style={[typography.titleMedium, { color: theme.onSurface }]}>{value}</Text>
    </View>
  );

  return (
    <Card colorScheme={colorScheme}>
      {row('Próximo Corte', metadata.closingDay ? getBillingDayText(metadata.closingDay) : formatShortDate(closingDate))}
      {row('Fecha de Pago', metadata.paymentDay ? getBillingDayText(metadata.paymentDay) : formatShortDate(dueDate))}
    </Card>
  );
}

export function MinimumPaymentCard({ card, colorScheme }: CardSectionProps) {
  const theme = colors[colorScheme];
  const simulation = card.minimumPaymentSimulation;
  const { statement } = card;
  const isDerived = statement !== undefined && statement !== 'unavailable';
  const whole = (amount: number) => formatWholeCurrency(amount, card.account.currency);

  const renderResult = () => {
    if (isDerived && statement.overdue) return 'Tienes pagos vencidos. SmartFin no calcula la mora: consulta el valor con tu banco.';
    if (!simulation) return 'Agrega la tasa de tu tarjeta para simular';
    if (statement === 'unavailable') return 'Sin el extracto no se puede simular: puede haber pagos vencidos.';
    if (isDerived && !statement.nextPayment) return 'No hay un extracto por pagar con fecha para simular.';
    const minimum = <Text style={styles.strong}>mínimo ({whole(simulation.minimumPayment)})</Text>;
    if (!simulation.amortizable) return <>El {minimum} es muy poco. Con ese pago la deuda no baja.</>;
    return (
      <>
        Si pagas solo el {minimum}, el tiempo de deuda aumentará a <Text style={styles.strong}>{simulation.monthsToPayOff} meses</Text> y pagarás <Text style={[styles.strong, { color: theme.error }]}>{whole(simulation.additionalInterest)} adicionales</Text> en intereses.
      </>
    );
  };

  return (
    <Card colorScheme={colorScheme}>
      <View style={styles.simulationTitle}>
        <Text importantForAccessibility="no" style={[typography.titleLarge, { color: theme.error }]}>!</Text>
        <Text accessibilityRole="header" style={[styles.simulationName, { color: theme.onSurface }]}>Simulación de Pago</Text>
      </View>
      <Text style={[typography.bodyMedium, { color: theme.onSurfaceVariant }]}>{renderResult()}</Text>
    </Card>
  );
}

export function InstallmentsSection({ card, colorScheme }: CardSectionProps) {
  return (
    <CardRowsSection
      colorScheme={colorScheme}
      emptyText="No hay compras a cuotas registradas."
      items={card.installments}
      renderRow={installment => <InstallmentRow colorScheme={colorScheme} installment={installment} key={installment.id} />}
      title="Compras a cuotas"
    />
  );
}

export function StatementTransactionsSection({ card, colorScheme }: CardSectionProps) {
  const theme = colors[colorScheme];
  const start = formatShortDate(card.period.start).toLowerCase();
  const end = formatShortDate(card.period.end).toLowerCase();

  return (
    <CardRowsSection
      colorScheme={colorScheme}
      emptyText={`No hay movimientos entre el ${start} y el ${end}.`}
      items={card.recentTransactions}
      renderRow={(transaction, index) => {
        const { installment } = transaction;
        const isPayment = transaction.type === 'creditCardPayment';
        const name = transaction.merchantName ?? transaction.description;
        const date = formatShortDate(transactionDateKey(transaction));
        const detail = installment
          ? `Cuota ${installment.number} de ${installment.count} · compra del ${date.toLowerCase()}`
          : date;
        const amount = `${isPayment ? '- ' : ''}${formatCurrency(transaction.chargedAmount ?? transaction.amount, transaction.currency)}`;

        return (
          <View
            accessibilityLabel={[name, detail, spokenMoney(amount, transaction.currency)].join(', ')}
            accessible
            // Two cycles with the same due date bill two installments of one purchase.
            key={`${transaction.id}-${index}`}
            style={[styles.row, styles.movement, { backgroundColor: theme.surfaceContainer }]}>
            <View style={styles.movementText}>
              <Text style={[typography.titleMedium, { color: theme.onSurface }]}>
                {name}
              </Text>
              <Text style={[typography.bodyMedium, { color: theme.onSurfaceVariant }]}>
                {detail}
              </Text>
            </View>
            <Text style={[styles.movementAmount, { color: isPayment ? theme.tertiary : theme.onSurface }]}>
              {amount}
            </Text>
          </View>
        );
      }}
      subtitle={`${start} – ${end}`}
      title="Movimientos del periodo"
    />
  );
}

function InstallmentRow({ colorScheme, installment }: { colorScheme: ColorScheme; installment: CreditCardInstallmentSummary }) {
  const theme = colors[colorScheme];
  return (
    <View accessible style={[styles.row, { backgroundColor: theme.surfaceContainer }]}>
      <View style={styles.installmentTexts}>
        <Text style={[styles.installmentName, { color: theme.onSurface }]}>
          {installment.merchantName ?? 'Compra a cuotas'}
        </Text>
        <Text style={[typography.bodyMedium, { color: theme.onSurfaceVariant }]}>
          {installment.settlement?.early
            ? 'Pagada anticipadamente'
            : installment.progressSource === 'billedCycles'
              ? `${installment.paidInstallments} de ${installment.installmentCount} cuotas facturadas`
              : `${installment.paidInstallments} / ${installment.installmentCount} cuotas`}
        </Text>
      </View>
      <ProgressBar colorScheme={colorScheme} ratio={installment.progressRatio} />
    </View>
  );
}

const styles = StyleSheet.create({
  // Wraps instead of cutting the date with a large font.
  dateRow: {
    alignItems: 'baseline',
    columnGap: spacing.md,
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
  },
  fill: { borderRadius: shape.full, height: '100%' },
  // Room for the name: when the counter leaves less, as with a large font, the counter goes to its own line.
  installmentName: { ...typography.titleMedium, flex: 1, flexBasis: 120 },
  installmentTexts: {
    alignItems: 'center',
    columnGap: spacing.sm,
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
  },
  movement: { alignItems: 'center', flexDirection: 'row', flexWrap: 'wrap' },
  movementAmount: { ...typography.titleMedium, ...tabularFigures, marginLeft: 'auto', maxWidth: '100%', textAlign: 'right' },
  // As in installmentName: with a large font the amount goes to its own line.
  movementText: { flex: 1, flexBasis: 160, minWidth: 0 },
  row: { borderRadius: shape.large, gap: spacing.md, padding: spacing.lg },
  simulationName: { ...typography.titleLarge, flexShrink: 1 },
  simulationTitle: { flexDirection: 'row', gap: spacing.sm },
  strong: { fontFamily: typography.titleMedium.fontFamily },
  track: { borderRadius: shape.full, height: 8, overflow: 'hidden' },
});
