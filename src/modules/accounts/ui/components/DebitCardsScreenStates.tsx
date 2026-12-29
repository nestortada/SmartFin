import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { Card, Icon, MoneyText, Text } from '../../../../shared/components';
import { colors, minTouchTarget, shape, spacing, typography, type ColorScheme } from '../../../../shared/theme';

type DebitCardsHeaderProps = {
  children?: React.ReactNode;
  colorScheme: ColorScheme;
  onOpenSettings: () => void;
  /** Undefined while the accounts load or if they cannot be read: 0 would be a false balance. */
  totalAvailable?: number;
};

/** Title, what goes under it and the total of the accounts. */
export function DebitCardsHeader({ children, colorScheme, onOpenSettings, totalAvailable }: DebitCardsHeaderProps) {
  const theme = colors[colorScheme];
  return (
    <>
      <View style={styles.header}>
        <Text accessibilityRole="header" style={[styles.title, { color: theme.onSurface }]}>Tarjetas</Text>
        <Pressable accessibilityLabel="Ajustes" accessibilityRole="button" onPress={onOpenSettings} style={styles.settings}>
          <Icon color="onSurfaceVariant" colorScheme={colorScheme} name="settings" />
        </Pressable>
      </View>
      {children}
      {totalAvailable === undefined ? null : (
        <Card colorScheme={colorScheme}>
          <View>
            <Text importantForAccessibility="no" style={[typography.bodyMedium, { color: theme.onSurfaceVariant }]}>
              Saldo total disponible
            </Text>
            <MoneyText
              colorScheme={colorScheme}
              label="Saldo total disponible"
              labelHidden
              money={{ amount: totalAvailable, currency: 'COP' }}
              variant="headlineMedium"
            />
          </View>
        </Card>
      )}
    </>
  );
}

export function DebitCardsLoadingState({ colorScheme }: { colorScheme: ColorScheme }) {
  const theme = colors[colorScheme];
  return (
    <View accessibilityLabel="Cargando tus cuentas" accessibilityRole="progressbar" accessible style={styles.loading}>
      <ActivityIndicator color={theme.primary} size="large" />
      <Text style={[styles.loadingText, { color: theme.onSurfaceVariant }]}>Cargando tus cuentas…</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { alignItems: 'center', flexDirection: 'row', gap: spacing.md, justifyContent: 'space-between' },
  loading: { alignItems: 'center', gap: spacing.md, padding: spacing.xl },
  loadingText: { ...typography.bodyMedium, textAlign: 'center' },
  // The margin keeps the row as tall as its title, so nothing jumps when changing between Crédito and Débito.
  settings: {
    alignItems: 'center',
    borderRadius: shape.full,
    height: minTouchTarget,
    justifyContent: 'center',
    marginVertical: -spacing.sm,
    width: minTouchTarget,
  },
  title: { ...typography.headlineMedium, flexShrink: 1 },
});
