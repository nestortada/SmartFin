import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Icon } from '../../../../shared/components';
import { colors, shape, spacing, typography, type ColorScheme } from '../../../../shared/theme';
import type { CreditCardSummary } from '../../types';
import { parseCreditCardVisualMetadata, writtenLastDigits } from '../../useCases';

const CARD_GAP = spacing.md;
const CARD_WIDTH = 264;

type CreditCardCarouselProps = {
  cards: CreditCardSummary[];
  colorScheme: ColorScheme;
  onAddCard: () => void;
  onCardPress: (card: CreditCardSummary) => void;
  selectedCardId?: string;
};

export function CreditCardCarousel({
  cards,
  colorScheme,
  onAddCard,
  onCardPress,
  selectedCardId,
}: CreditCardCarouselProps) {
  const theme = colors[colorScheme];
  // Only where it starts: the selected card is in view on opening, and a later tap does not move the row.
  const [initialOffset] = useState(() => {
    const index = cards.findIndex(card => card.account.id === selectedCardId);
    return { x: Math.max(index, 0) * (CARD_WIDTH + CARD_GAP), y: 0 };
  });

  return (
    <ScrollView
      horizontal
      contentContainerStyle={styles.content}
      contentOffset={initialOffset}
      showsHorizontalScrollIndicator={false}
      style={styles.carousel}>
      {cards.map((card, index) => {
        const isSelected = card.account.id === selectedCardId;
        const digits = writtenLastDigits(card.account);
        const { closingDay, paymentDay } = parseCreditCardVisualMetadata(card.account.description);
        const days = [closingDay && `Corte: día ${closingDay}`, paymentDay && `Pago: día ${paymentDay}`].filter(Boolean).join(' · ');
        const text = { color: isSelected ? theme.onPrimaryContainer : theme.onSurface };
        const detail = [typography.bodyMedium, { color: isSelected ? theme.onPrimaryContainerVariant : theme.onSurfaceVariant }];

        return (
          <Pressable
            accessibilityHint={isSelected ? 'Abre su edición' : 'Muestra esta tarjeta'}
            accessibilityLabel={[card.account.name, card.account.institutionName, digits && `terminada en ${digits}`, days, `tarjeta ${index + 1} de ${cards.length}`].filter(Boolean).join(', ')}
            accessibilityRole="button"
            accessibilityState={{ selected: isSelected }}
            key={card.account.id}
            onPress={() => onCardPress(card)}
            style={[
              styles.card,
              isSelected
                ? { backgroundColor: theme.primaryContainer, borderColor: theme.primary }
                : { backgroundColor: theme.surfaceContainer, borderColor: theme.outlineVariant },
            ]}>
            <View>
              <View style={styles.titleRow}>
                <Text style={[styles.name, text]}>{card.account.name}</Text>
                {isSelected ? <Icon color="onPrimaryContainer" colorScheme={colorScheme} name="check-circle" size="small" /> : null}
              </View>
              {card.account.institutionName ? <Text style={detail}>{card.account.institutionName}</Text> : null}
            </View>
            <View>
              {digits ? <Text style={[typography.titleSmall, text]}>**** **** **** {digits}</Text> : null}
              {days ? <Text style={detail}>{days}</Text> : null}
            </View>
          </Pressable>
        );
      })}

      <Pressable
        accessibilityLabel="Agregar tarjeta de crédito"
        accessibilityRole="button"
        onPress={onAddCard}
        style={[styles.addCard, { borderColor: theme.outline }]}>
        <Icon color="primary" colorScheme={colorScheme} name="add" />
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  addCard: {
    alignItems: 'center',
    borderRadius: shape.largeIncreased,
    borderStyle: 'dashed',
    borderWidth: 2,
    justifyContent: 'center',
    width: 64,
  },
  // A minimum and not a height: large text makes the row taller, and every card takes the height of the tallest one.
  card: {
    borderRadius: shape.largeIncreased,
    borderWidth: 2,
    gap: spacing.lg,
    justifyContent: 'space-between',
    minHeight: 136,
    padding: spacing.lg,
    width: CARD_WIDTH,
  },
  // Reaches the edges of the screen, over the padding of the content.
  carousel: { flexGrow: 0, marginHorizontal: -spacing.lg },
  content: { gap: CARD_GAP, paddingHorizontal: spacing.lg },
  name: { ...typography.titleMedium, flex: 1 },
  titleRow: { alignItems: 'center', flexDirection: 'row', gap: spacing.sm },
});
