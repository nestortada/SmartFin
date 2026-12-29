import React, { useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import { Text } from '../../../../shared/components';
import { colors, minTouchTarget, shape, spacing, typography, type ColorScheme } from '../../../../shared/theme';

export function MovementTextField({
  colorScheme,
  label,
  onChangeText,
  placeholder,
  value,
}: {
  colorScheme: ColorScheme;
  label: string;
  onChangeText: (value: string) => void;
  placeholder?: string;
  value: string;
}) {
  const theme = colors[colorScheme];
  const [focused, setFocused] = useState(false);
  return (
    <View style={styles.textField}>
      <Text accessible={false} importantForAccessibility="no" style={[typography.labelLarge, { color: theme.onSurfaceVariant }]}>
        {label}
      </Text>
      <TextInput
        accessibilityLabel={label}
        onBlur={() => setFocused(false)}
        onChangeText={onChangeText}
        onFocus={() => setFocused(true)}
        placeholder={placeholder}
        placeholderTextColor={theme.onSurfaceVariant}
        style={[styles.textInput, { borderColor: theme[focused ? 'primary' : 'outline'], color: theme.onSurface }]}
        value={value}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  textField: { gap: spacing.xs },
  // No line height: on Android it would clip the enlarged text of a TextInput.
  textInput: {
    borderRadius: shape.medium,
    borderWidth: 1,
    fontFamily: typography.bodyLarge.fontFamily,
    fontSize: typography.bodyLarge.fontSize,
    minHeight: minTouchTarget,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
});
