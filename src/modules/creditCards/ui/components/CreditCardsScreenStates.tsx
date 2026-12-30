import React from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { Text } from '../../../../shared/components';
import { colors, spacing, typography, type ColorScheme } from '../../../../shared/theme';

export function CreditCardsLoadingState({ colorScheme }: { colorScheme: ColorScheme }) {
  const theme = colors[colorScheme];
  return (
    <View accessibilityLabel="Cargando tus tarjetas" accessibilityRole="progressbar" accessible style={styles.loading}>
      <ActivityIndicator color={theme.primary} size="large" />
      <Text style={[styles.loadingText, { color: theme.onSurfaceVariant }]}>Cargando tus tarjetas…</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  loading: { alignItems: 'center', gap: spacing.md, padding: spacing.xl },
  loadingText: { ...typography.bodyMedium, textAlign: 'center' },
});
