import React, { useEffect, useRef } from 'react';
import { AccessibilityInfo, ActivityIndicator, StyleSheet, View } from 'react-native';
import { Button, Card, Icon, Text } from '../../../../shared/components';
import { colors, spacing, typography, type ColorScheme } from '../../../../shared/theme';

/**
 * TalkBack says a message once when it appears, however many places show it: Android does not announce a live region
 * mounted together with its text. While `pending`, a missing text is only being read again and does not count as gone.
 */
export function useAnnounce(text: string | undefined, pending = false) {
  const last = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (pending) return;
    if (text && text !== last.current) AccessibilityInfo.announceForAccessibility(text);
    last.current = text;
  }, [text, pending]);
}

/** A message in the flow of the screen. It is silent: a new one is announced with `useAnnounce`. */
export function SubscriptionNotice({ colorScheme, text, action, onPress, error = false, live = false }: {
  colorScheme: ColorScheme;
  text: string;
  action?: string;
  onPress?: () => void;
  error?: boolean;
  /** For a text that changes while it stays on screen. Not together with `useAnnounce`: it would be said twice. */
  live?: boolean;
}) {
  const theme = colors[colorScheme];
  return (
    <Card colorScheme={colorScheme}>
      <View style={styles.row}>
        <Icon color={error ? 'error' : 'primary'} colorScheme={colorScheme} name={error ? 'error-outline' : 'info-outline'} />
        <Text
          accessibilityLiveRegion={live ? 'polite' : undefined}
          style={[styles.text, { color: error ? theme.error : theme.onSurfaceVariant }]}>
          {text}
        </Text>
      </View>
      {action && onPress ? <Button colorScheme={colorScheme} label={action} onPress={onPress} variant="secondary" /> : null}
    </Card>
  );
}

export function SubscriptionLoading({ colorScheme }: { colorScheme: ColorScheme }) {
  const theme = colors[colorScheme];
  return (
    <View style={styles.loading}>
      <ActivityIndicator color={theme.primary} />
      <Text style={[typography.bodyMedium, { color: theme.onSurfaceVariant }]}>Cargando…</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  loading: { alignItems: 'center', gap: spacing.md, padding: spacing.xl },
  row: { alignItems: 'center', flexDirection: 'row', gap: spacing.md },
  text: { ...typography.bodyMedium, flex: 1 },
});
