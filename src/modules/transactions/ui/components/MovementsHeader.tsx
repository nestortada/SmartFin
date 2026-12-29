import React, { useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import { Card, Icon, MoneyText, Text } from '../../../../shared/components';
import { colors, minTouchTarget, shape, spacing, typography, type ColorScheme } from '../../../../shared/theme';
import { ChoiceChip } from './ChoiceChip';

type MovementsHeaderProps = {
  colorScheme: ColorScheme;
  /** Undefined while it is not known, or while the list shows only a part of the movements. */
  availableBalance?: number;
  pendingNotices: number;
  onOpenNotices: () => void;
  search: string;
  onSearch: (text: string) => void;
  /** Each opens its sheet; `value` is the chosen one, or undefined with all of them. */
  filters: readonly { name: string; value?: string; onPress: () => void }[];
  sortOrder: 'newest' | 'oldest';
  onSortOrder: (order: 'newest' | 'oldest') => void;
};

/** It scrolls with the list: with large text it would leave no room for the movements. */
export function MovementsHeader({
  colorScheme, availableBalance, pendingNotices, onOpenNotices, search, onSearch, filters, sortOrder, onSortOrder,
}: MovementsHeaderProps) {
  const theme = colors[colorScheme];
  const [searching, setSearching] = useState(false);
  const order = sortOrder === 'newest' ? 'Recientes Primero' : 'Antiguos Primero';
  return (
    <View style={styles.header}>
      <View style={styles.titleRow}>
        <Text accessibilityRole="header" style={[styles.title, { color: theme.onSurface }]}>Movimientos</Text>
        <Pressable
          accessibilityLabel={pendingNotices > 0 ? `Notificaciones, ${pendingNotices} sin resolver` : 'Notificaciones'}
          accessibilityRole="button"
          onPress={onOpenNotices}
          style={[styles.bell, { backgroundColor: theme.surfaceContainerHigh }]}>
          <Text style={styles.bellIcon}>🔔</Text>
          {pendingNotices > 0 ? <View style={[styles.bellDot, { backgroundColor: theme.primary }]} /> : null}
        </Pressable>
      </View>
      {availableBalance === undefined ? null : (
        <Card colorScheme={colorScheme}>
          <MoneyText colorScheme={colorScheme} label="Disponible en tus cuentas" money={{ amount: availableBalance, currency: 'COP' }} variant="headlineMedium" />
        </Card>
      )}
      <View style={[styles.search, { backgroundColor: theme.surfaceContainer, borderColor: theme[searching ? 'primary' : 'outline'] }]}>
        <Icon color="onSurfaceVariant" colorScheme={colorScheme} name="search" />
        <TextInput
          accessibilityLabel="Buscar movimientos"
          onBlur={() => setSearching(false)}
          onChangeText={onSearch}
          onFocus={() => setSearching(true)}
          placeholder="Buscar por comercio, notas..."
          placeholderTextColor={theme.onSurfaceVariant}
          returnKeyType="search"
          style={[styles.searchInput, { color: theme.onSurface }]}
          value={search}
        />
        {search.length > 0 ? (
          <Pressable accessibilityLabel="Borrar búsqueda" accessibilityRole="button" onPress={() => onSearch('')} style={styles.clear}>
            <Icon color="onSurfaceVariant" colorScheme={colorScheme} name="close" />
          </Pressable>
        ) : null}
      </View>
      <View style={styles.filters}>
        {filters.map(({ name, value, onPress }) => (
          <ChoiceChip
            key={name}
            accessibilityLabel={`${name}: ${value ?? 'sin filtro'}`}
            colorScheme={colorScheme}
            label={value ?? name}
            onPress={onPress}
            selected={value !== undefined}
            trailingIcon="expand-more"
          />
        ))}
        <ChoiceChip
          accessibilityLabel={`Orden: ${order}`}
          colorScheme={colorScheme}
          label={order}
          onPress={() => onSortOrder(sortOrder === 'newest' ? 'oldest' : 'newest')}
          trailingIcon="swap-vert"
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bell: { alignItems: 'center', borderRadius: shape.full, justifyContent: 'center', minHeight: minTouchTarget, minWidth: minTouchTarget },
  bellDot: { borderRadius: shape.full, height: spacing.sm, position: 'absolute', right: spacing.md, top: spacing.md, width: spacing.sm },
  bellIcon: { fontSize: typography.bodyLarge.fontSize },
  clear: { alignItems: 'center', justifyContent: 'center', minHeight: minTouchTarget, minWidth: minTouchTarget },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  header: { gap: spacing.md, paddingBottom: spacing.lg },
  search: { alignItems: 'center', borderRadius: shape.full, borderWidth: 1, flexDirection: 'row', gap: spacing.sm, paddingLeft: spacing.lg },
  // No line height: on Android it would clip the enlarged text of a TextInput.
  searchInput: {
    flex: 1, fontFamily: typography.bodyLarge.fontFamily, fontSize: typography.bodyLarge.fontSize,
    minHeight: minTouchTarget, paddingRight: spacing.lg, paddingVertical: spacing.sm,
  },
  title: { ...typography.headlineMedium, flexShrink: 1 },
  titleRow: { alignItems: 'center', flexDirection: 'row', gap: spacing.sm, justifyContent: 'space-between' },
});
