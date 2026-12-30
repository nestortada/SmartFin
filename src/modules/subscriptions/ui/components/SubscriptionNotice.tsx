import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, Card, Icon, Text } from '../../../../shared/components';
import { colors, spacing, typography, type ColorScheme } from '../../../../shared/theme';

/** A message in the flow of the screen, announced by TalkBack when it changes. */
export function SubscriptionNotice({ colorScheme, text, action, onPress, error = false }: {
  colorScheme: ColorScheme;
  text: string;
  action?: string;
  onPress?: () => void;
  error?: boolean;
}) {
  const theme = colors[colorScheme];
  return (
    <Card colorScheme={colorScheme}>
      <View style={styles.row}>
        <Icon color={error ? 'error' : 'primary'} colorScheme={colorScheme} name={error ? 'error-outline' : 'info-outline'} />
        <Text
          accessibilityLiveRegion="polite"
          style={[styles.text, { color: error ? theme.error : theme.onSurfaceVariant }]}>
          {text}
        </Text>
      </View>
      {action && onPress ? <Button colorScheme={colorScheme} label={action} onPress={onPress} variant="secondary" /> : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { alignItems: 'center', flexDirection: 'row', gap: spacing.md },
  text: { ...typography.bodyMedium, flex: 1 },
});
