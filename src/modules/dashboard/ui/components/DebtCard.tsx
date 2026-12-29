import React from 'react';
import { StyleSheet, View } from 'react-native';

import { Button, Card, MoneyText, Text } from '../../../../shared/components';
import { colors, spacing, typography, type ColorScheme } from '../../../../shared/theme';
import type { HomeCardsState } from '../../hooks/useHomeOverview';
import type { HomeOverview } from '../../useCases/getHomeOverview';
import { shortDate } from '../homeDates';

type DebtCardProps = {
  cards: HomeCardsState;
  colorScheme: ColorScheme;
  onOpenCards: (cardId?: string) => void;
  overview: HomeOverview;
};

const inCards = ({ cardCount, cardName }: { cardCount: number; cardName: string }) =>
  cardCount === 1 ? cardName : `${cardCount} tarjetas`;

/** How much is owed and, by card, what is overdue and what is due next. The figures come from the use case. */
export function DebtCard({ cards, colorScheme, onOpenCards, overview: { hasCardDebt, summary } }: DebtCardProps) {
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

  const color = { color: colors[colorScheme].onDebtContainer };
  const textStyle = [typography.bodyMedium, color];
  const titleStyle = [typography.labelLarge, color];
  // One stop for TalkBack: what it is, its date and the amount.
  const due = (title: string, amountCents: number, detail: string) => (
    <View>
      <Text importantForAccessibility="no" style={titleStyle}>{title}</Text>
      <MoneyText
        colorScheme={colorScheme}
        kind="debt"
        label={`${title}. ${detail}`}
        labelHidden
        money={{ amount: amountCents / 100, currency: summary.currency }}
        tone="debt"
        variant="titleMedium"
      />
      <Text importantForAccessibility="no" style={textStyle}>{detail}</Text>
    </View>
  );
  const notCalculated = (title: string) => (
    <View accessible>
      <Text style={titleStyle}>{title}</Text>
      <Text style={textStyle}>Puede haber pagos vencidos que SmartFin no ve. Revisa el extracto de tu banco.</Text>
    </View>
  );

  const renderCards = () => {
    // The same three lines as one result (what, amount and date), so that what is below hardly moves when it arrives.
    // Empty texts and not a height: from Android 14 on, large text does not grow in proportion to the font scale.
    if (cards === 'loading') {
      return (
        <View>
          <Text style={textStyle}>Calculando tus pagos…</Text>
          <Text importantForAccessibility="no" style={typography.titleMedium}>{' '}</Text>
          <Text importantForAccessibility="no" style={typography.labelLarge}>{' '}</Text>
        </View>
      );
    }
    if (cards === 'failed') return notCalculated('No se pudieron calcular tus pagos');
    const { nextPayment, overdue, unavailable, unscheduled } = cards;
    return (
      <>
        {overdue ? due(`Vencido en ${inCards(overdue)}`, overdue.amountCents, overdue.cardCount === 1
          ? `Desde el ${shortDate(overdue.since)}.`
          : `La más antigua: ${overdue.cardName}, desde el ${shortDate(overdue.since)}.`) : null}
        {nextPayment ? due(`Por pagar en ${inCards(nextPayment)}`, nextPayment.amountCents,
          `Fecha límite: ${shortDate(nextPayment.dueDate)}.${nextPayment.isOpen
            ? ' El ciclo sigue abierto: el importe puede cambiar.' : ''}`) : null}
        {unscheduled ? due(`Cuotas sin fecha en ${inCards(unscheduled)}`, unscheduled.amountCents, unscheduled.closingDayMissing
          ? `Configura el día de corte de ${unscheduled.cardCount === 1 ? 'la tarjeta' : 'tus tarjetas'} para saber cuándo se pagan.`
          : 'SmartFin no puede repartir estas cuotas en ciclos.') : null}
        {unavailable ? notCalculated(`No se pudo calcular el extracto de ${inCards(unavailable)}`) : null}
        {!overdue && !nextPayment && !unscheduled && !unavailable
          ? <Text style={titleStyle}>Nada por pagar por ahora</Text> : null}
      </>
    );
  };
  const isRead = cards !== 'loading' && cards !== 'failed';
  const toPay = isRead ? cards.overdue ?? cards.nextPayment : undefined;
  // Already there while it is calculated, so it does not push anything afterwards.
  const showsNote = cards === 'loading' || (isRead && Boolean(toPay || cards.unscheduled || !cards.unavailable));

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
      </View>
      {hasCardDebt ? (
        <>
          <View style={styles.cards}>{renderCards()}</View>
          {showsNote ? (
            <Text style={[typography.bodySmall, color]}>
              Cálculo de SmartFin con los movimientos que registraste. Puede diferir del extracto de tu banco.
            </Text>
          ) : null}
          <Button
            colorScheme={colorScheme}
            label={toPay ? `Pagar ${toPay.cardName}` : 'Ver tarjetas'}
            onPress={() => onOpenCards(toPay?.accountId)}
          />
        </>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  cards: { gap: spacing.md },
});
