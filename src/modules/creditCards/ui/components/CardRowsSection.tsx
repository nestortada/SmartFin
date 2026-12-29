import React, { useState, type ReactElement } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Card } from '../../../../shared/components';
import { colors, minTouchTarget, shape, spacing, typography, type ColorScheme } from '../../../../shared/theme';

const FIRST_ROWS = 10;
const MORE_ROWS = 20;

/** List of a card that can hold thousands of rows: it draws the first ones and adds more on request. */
export function CardRowsSection<Item>({
  colorScheme,
  emptyText,
  items,
  renderRow,
  subtitle,
  title,
}: {
  colorScheme: ColorScheme;
  emptyText: string;
  items: Item[];
  /** The row must carry its own key. */
  renderRow: (item: Item, index: number) => ReactElement;
  subtitle?: string;
  title: string;
}) {
  const theme = colors[colorScheme];
  const [limit, setLimit] = useState(FIRST_ROWS);
  const next = Math.min(MORE_ROWS, items.length - limit);
  const detail = [typography.bodyMedium, { color: theme.onSurfaceVariant }];

  return (
    <View style={styles.section}>
      <View style={styles.header}>
        <View style={styles.titleBlock}>
          <Text accessibilityRole="header" style={[typography.titleLarge, { color: theme.onSurface }]}>{title}</Text>
          {subtitle ? <Text style={detail}>{subtitle}</Text> : null}
        </View>
        <Text style={detail}>
          {next > 0 ? `${limit.toLocaleString('es-CO')} de ` : ''}{items.length.toLocaleString('es-CO')}
        </Text>
      </View>
      {items.length === 0 ? (
        <Card colorScheme={colorScheme}><Text style={detail}>{emptyText}</Text></Card>
      ) : (
        items.slice(0, limit).map(renderRow)
      )}
      {next > 0 ? (
        // Not a `Button`: its spoken name also says which of the two lists grows.
        <Pressable
          accessibilityLabel={`Ver ${next} más, ${title}`}
          accessibilityRole="button"
          onPress={() => setLimit(limit + MORE_ROWS)}
          style={[styles.moreButton, { backgroundColor: theme.primaryContainer }]}>
          <Text style={[styles.moreText, { color: theme.onPrimaryContainer }]}>Ver {next} más</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  // Wraps instead of squeezing the title with a large font.
  header: {
    alignItems: 'center',
    columnGap: spacing.md,
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
  },
  moreButton: {
    alignItems: 'center',
    borderRadius: shape.extraLarge,
    justifyContent: 'center',
    minHeight: minTouchTarget,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  moreText: { ...typography.labelLarge, textAlign: 'center' },
  section: { gap: spacing.md },
  titleBlock: { flexShrink: 1 },
});
