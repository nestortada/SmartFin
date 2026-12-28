import React, { useState, type ReactElement } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { minTouchTarget } from '../../../../shared/theme';
import type { CreditCardsPalette } from '../creditCardUiTypes';

const FIRST_ROWS = 10;
const MORE_ROWS = 20;

/** List of a card that can hold thousands of rows: it draws the first ones and adds more on request. */
export function CardRowsSection<Item>({
  emptyText,
  items,
  palette,
  renderRow,
  subtitle,
  title,
}: {
  emptyText: string;
  items: Item[];
  palette: CreditCardsPalette;
  /** The row must carry its own key. */
  renderRow: (item: Item, index: number) => ReactElement;
  subtitle?: string;
  title: string;
}) {
  const [limit, setLimit] = useState(FIRST_ROWS);
  const next = Math.min(MORE_ROWS, items.length - limit);

  return (
    <View style={styles.section}>
      <View style={styles.header}>
        <View style={styles.titleBlock}>
          <Text style={[styles.title, { color: palette.text }]}>{title}</Text>
          {subtitle ? <Text style={[styles.subtitle, { color: palette.muted }]}>{subtitle}</Text> : null}
        </View>
        <Text style={[styles.count, { color: palette.primary }]}>
          {next > 0 ? `${limit.toLocaleString('es-CO')} de ` : ''}{items.length.toLocaleString('es-CO')}
        </Text>
      </View>
      {items.length === 0 ? (
        <View style={[styles.empty, { backgroundColor: palette.card, borderColor: palette.border }]}>
          <Text style={[styles.emptyBody, { color: palette.muted }]}>{emptyText}</Text>
        </View>
      ) : (
        items.slice(0, limit).map(renderRow)
      )}
      {next > 0 ? (
        <Pressable
          accessibilityLabel={`Ver ${next} más, ${title}`}
          accessibilityRole="button"
          onPress={() => setLimit(limit + MORE_ROWS)}
          style={[styles.moreButton, { borderColor: palette.border }]}>
          <Text style={[styles.moreText, { color: palette.primary }]}>Ver {next} más</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  count: {
    fontSize: 13,
    fontWeight: '800',
  },
  empty: {
    borderRadius: 20,
    borderWidth: 1,
    padding: 16,
  },
  emptyBody: {
    fontSize: 14,
    fontWeight: '600',
    lineHeight: 21,
  },
  // Wraps instead of squeezing the title with a large font.
  header: {
    alignItems: 'center',
    columnGap: 12,
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
  },
  moreButton: {
    alignItems: 'center',
    borderRadius: 16,
    borderWidth: 1,
    justifyContent: 'center',
    minHeight: minTouchTarget,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  moreText: {
    fontSize: 14,
    fontWeight: '800',
    textAlign: 'center',
  },
  section: {
    gap: 14,
  },
  subtitle: {
    fontSize: 12,
    fontWeight: '700',
    marginTop: 2,
  },
  title: {
    fontSize: 20,
    fontWeight: '800',
    lineHeight: 26,
  },
  titleBlock: {
    flexShrink: 1,
  },
});
