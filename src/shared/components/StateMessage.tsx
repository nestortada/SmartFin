import React, { useEffect } from 'react';
import { AccessibilityInfo, StyleSheet, View } from 'react-native';
import { colors, spacing, typography, type ColorScheme } from '../theme';
import { Button } from './Button';
import { Icon } from './Icon';
import { Text } from './Text';

type EmptyStateProps = {
  colorScheme: ColorScheme;
  title: string;
  message: string;
  /** Glyph of MaterialIcons. */
  icon?: string;
  actionLabel?: string;
  onAction?: () => void | Promise<void>;
};

/** What is missing and how to start. */
export function EmptyState({ colorScheme, title, message, icon = 'inbox', actionLabel, onAction }: EmptyStateProps) {
  const theme = colors[colorScheme];
  return (
    <View style={styles.container}>
      <Icon color="onSurfaceVariant" colorScheme={colorScheme} name={icon} size="large" />
      <Text accessibilityRole="header" style={[styles.title, { color: theme.onSurface }]}>{title}</Text>
      <Text style={[styles.message, { color: theme.onSurfaceVariant }]}>{message}</Text>
      {actionLabel && onAction ? <Button colorScheme={colorScheme} label={actionLabel} onPress={onAction} /> : null}
    </View>
  );
}

type ErrorStateProps = {
  colorScheme: ColorScheme;
  title?: string;
  /** What happened, in the user's words, and whether anything was saved. */
  message: string;
  /** Leave it out when retrying is not safe, such as after an unknown commit. */
  onRetry?: () => void | Promise<void>;
};

export function ErrorState({ colorScheme, title, message, onRetry }: ErrorStateProps) {
  const theme = colors[colorScheme];
  // A live region mounted together with its text is not announced on Android, and Fabric flattens a plain View.
  useEffect(() => { AccessibilityInfo.announceForAccessibility(message); }, [message]);
  return (
    <View style={styles.container}>
      <Icon color="error" colorScheme={colorScheme} name="error-outline" size="large" />
      {title ? <Text accessibilityRole="header" style={[styles.title, { color: theme.onSurface }]}>{title}</Text> : null}
      <Text style={[styles.message, { color: theme.error }]}>{message}</Text>
      {onRetry ? <Button colorScheme={colorScheme} label="Reintentar" onPress={onRetry} variant="secondary" /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { alignItems: 'center', gap: spacing.md, padding: spacing.xl },
  message: { ...typography.bodyMedium, textAlign: 'center' },
  title: { ...typography.titleMedium, textAlign: 'center' },
});
