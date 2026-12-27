import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { formatCurrency } from '../../../../shared/utils/formatCurrency';
import type { CardAmountDue, CreditCardSummary } from '../../types';
import { parseCreditCardVisualMetadata } from '../../useCases';
import { DEFAULT_MINIMUM_PAYMENT_RATIO } from '../../useCases/cardStatementSummary';
import { formatShortDate } from '../creditCardFormatters';
import type { CreditCardsPalette } from '../creditCardUiTypes';

const MINIMUM_PERCENT = Math.round(DEFAULT_MINIMUM_PAYMENT_RATIO * 100);

/** With the year: something overdue can be from the previous one. */
const formatDueDate = (date: string) => `${formatShortDate(date).toLowerCase()} ${date.slice(0, 4)}`;

const dueText = ({ dueDate, isOpen }: CardAmountDue) =>
  `Fecha límite: ${formatDueDate(dueDate)}.${isOpen ? ' El ciclo sigue abierto: el importe puede cambiar.' : ''}`;

/** What the card owes by date. The figures come from the use case; nothing is calculated here. */
export function CreditCardStatementCard({ card, palette }: { card: CreditCardSummary; palette: CreditCardsPalette }) {
  const { statement } = card;
  if (!statement) return null;

  const money = (cents: number) => formatCurrency(cents / 100, card.account.currency);
  const row = (label: string, value: string, detail: string, color = palette.text) => (
    <View accessible key={`${label} ${detail}`} style={styles.row}>
      <View style={styles.rowHeader}>
        <Text style={[styles.label, { color }]}>{label}</Text>
        <Text style={[styles.amount, { color }]}>{value}</Text>
      </View>
      <Text style={[styles.detail, { color: palette.muted }]}>{detail}</Text>
    </View>
  );

  return (
    <View style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.border }]}>
      <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]}>Extracto</Text>
      {statement === 'unavailable' ? (
        <View accessible style={styles.row}>
          <Text style={[styles.label, { color: palette.danger }]}>No se pudo calcular el extracto</Text>
          <Text style={[styles.detail, { color: palette.muted }]}>
            Puede haber pagos vencidos que SmartFin no ve. Revisa el extracto de tu banco.
          </Text>
        </View>
      ) : (
        <>
          {statement.overdue
            ? row('Vencido', money(statement.overdue.amountCents), `Desde el ${formatDueDate(statement.overdue.since)}.`, palette.danger)
            : null}
          {statement.nextPayment ? row('Por pagar', money(statement.nextPayment.amountCents), dueText(statement.nextPayment)) : null}
          {statement.laterPayments.map(item => row('Después', money(item.amountCents), dueText(item)))}
          {statement.unscheduledCents > 0
            ? row('Cuotas sin fecha', money(statement.unscheduledCents), parseCreditCardVisualMetadata(card.account.description).closingDay
              ? 'SmartFin no puede repartir estas cuotas en ciclos.'
              : 'Configura el día de corte de la tarjeta para saber cuándo se pagan.')
            : null}
          {statement.minimumCents > 0
            ? row('Mínimo estimado', money(statement.minimumCents), `${statement.overdue
              ? `Todo lo vencido más el ${MINIMUM_PERCENT} % de lo que está por pagar.`
              : `El ${MINIMUM_PERCENT} % de lo que está por pagar.`}${statement.nextPayment?.isOpen ? ' Puede cambiar hasta el corte.' : ''}`)
            : null}
          {!statement.overdue && !statement.nextPayment && statement.unscheduledCents === 0
            ? <Text style={[styles.label, { color: palette.text }]}>Nada por pagar por ahora</Text>
            : null}
          <Text style={[styles.detail, { color: palette.muted }]}>
            Cálculo de SmartFin con los movimientos que registraste. Puede diferir del extracto de tu banco.
          </Text>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  amount: {
    fontSize: 18,
    fontVariant: ['tabular-nums'],
    fontWeight: '800',
  },
  card: {
    borderRadius: 20,
    borderWidth: 1,
    gap: 14,
    padding: 18,
  },
  detail: {
    fontSize: 13,
    fontWeight: '500',
    lineHeight: 18,
  },
  label: {
    fontSize: 15,
    fontWeight: '700',
  },
  row: {
    gap: 2,
  },
  // Wraps instead of cutting the amount with a large font.
  rowHeader: {
    alignItems: 'baseline',
    columnGap: 12,
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
  },
  title: {
    fontSize: 20,
    fontWeight: '800',
  },
});
