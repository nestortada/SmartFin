import React from 'react';
import { View } from 'react-native';

import { Card, MoneyText, Text } from '../../../../shared/components';
import { colors, typography, type ColorScheme } from '../../../../shared/theme';
import type { CardAmountDue, CreditCardSummary } from '../../types';
import { parseCreditCardVisualMetadata } from '../../useCases';
import { DEFAULT_MINIMUM_PAYMENT_RATIO } from '../../useCases/cardStatementSummary';
import { formatShortDate } from '../creditCardFormatters';

const MINIMUM_PERCENT = Math.round(DEFAULT_MINIMUM_PAYMENT_RATIO * 100);

/** With the year: something overdue can be from the previous one. */
const formatDueDate = (date: string) => `${formatShortDate(date).toLowerCase()} ${date.slice(0, 4)}`;

const dueText = ({ dueDate, isOpen }: CardAmountDue) =>
  `Fecha límite: ${formatDueDate(dueDate)}.${isOpen ? ' El ciclo sigue abierto: el importe puede cambiar.' : ''}`;

/** What the card owes by date. The figures come from the use case; nothing is calculated here. */
export function CreditCardStatementCard({ card, colorScheme }: { card: CreditCardSummary; colorScheme: ColorScheme }) {
  const { statement } = card;
  if (!statement) return null;

  const theme = colors[colorScheme];
  const label = [typography.titleSmall, { color: theme.onSurface }];
  const text = [typography.bodyMedium, { color: theme.onSurfaceVariant }];
  // One stop for TalkBack: what it is, its date and the amount.
  const row = (title: string, cents: number, detail: string, isOverdue = false) => (
    <View key={`${title} ${detail}`}>
      <Text importantForAccessibility="no" style={[label, isOverdue && { color: theme.error }]}>{title}</Text>
      <MoneyText
        colorScheme={colorScheme}
        kind="debt"
        label={`${title}. ${detail}`}
        labelHidden
        money={{ amount: cents / 100, currency: card.account.currency }}
        variant="titleLarge"
      />
      <Text importantForAccessibility="no" style={text}>{detail}</Text>
    </View>
  );

  return (
    <Card colorScheme={colorScheme}>
      <Text accessibilityRole="header" style={[typography.titleLarge, { color: theme.onSurface }]}>Extracto</Text>
      {statement === 'unavailable' ? (
        <View accessible>
          <Text style={[label, { color: theme.error }]}>No se pudo calcular el extracto</Text>
          <Text style={text}>
            Puede haber pagos vencidos que SmartFin no ve. Revisa el extracto de tu banco.
          </Text>
        </View>
      ) : (
        <>
          {statement.overdue
            ? row('Vencido', statement.overdue.amountCents, `Desde el ${formatDueDate(statement.overdue.since)}.`, true)
            : null}
          {statement.nextPayment ? row('Por pagar', statement.nextPayment.amountCents, dueText(statement.nextPayment)) : null}
          {statement.laterPayments.map(item => row('Después', item.amountCents, dueText(item)))}
          {statement.unscheduledCents > 0
            ? row('Cuotas sin fecha', statement.unscheduledCents, parseCreditCardVisualMetadata(card.account.description).closingDay
              ? 'SmartFin no puede repartir estas cuotas en ciclos.'
              : 'Configura el día de corte de la tarjeta para saber cuándo se pagan.')
            : null}
          {statement.minimumCents > 0
            ? row('Mínimo estimado', statement.minimumCents, `${statement.overdue
              ? `Todo lo vencido más el ${MINIMUM_PERCENT} % de lo que está por pagar.`
              : `El ${MINIMUM_PERCENT} % de lo que está por pagar.`}${statement.nextPayment?.isOpen ? ' Puede cambiar hasta el corte.' : ''}`)
            : null}
          {!statement.overdue && !statement.nextPayment && statement.unscheduledCents === 0
            ? <Text style={label}>Nada por pagar por ahora</Text>
            : null}
          <Text style={text}>
            Cálculo de SmartFin con los movimientos que registraste. Puede diferir del extracto de tu banco.
          </Text>
        </>
      )}
    </Card>
  );
}
