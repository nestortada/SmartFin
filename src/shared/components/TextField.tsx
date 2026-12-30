import React, { useState } from 'react';
import { StyleSheet, TextInput, View, type TextInputProps } from 'react-native';
import { colors, minTouchTarget, shape, spacing, typography, type ColorScheme } from '../theme';
import { Text } from './Text';

export function TextField({
  colorScheme,
  disabled = false,
  hint,
  keyboardType,
  label,
  maxLength,
  multiline,
  onChangeText,
  onSubmitEditing,
  placeholder,
  secureTextEntry,
  selectTextOnFocus,
  value,
}: {
  colorScheme: ColorScheme;
  disabled?: boolean;
  /** What is accepted, under the field. */
  hint?: string;
  keyboardType?: TextInputProps['keyboardType'];
  label: string;
  maxLength?: number;
  multiline?: boolean;
  onChangeText?: (value: string) => void;
  /** The key of the keyboard that finishes. */
  onSubmitEditing?: () => void;
  placeholder?: string;
  secureTextEntry?: boolean;
  /** For a field that is never empty: typing replaces its value. */
  selectTextOnFocus?: boolean;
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
        accessibilityHint={hint}
        accessibilityLabel={label}
        accessibilityState={{ disabled }}
        editable={!disabled}
        keyboardType={keyboardType}
        maxLength={maxLength}
        multiline={multiline}
        onBlur={() => setFocused(false)}
        onChangeText={onChangeText}
        onFocus={() => setFocused(true)}
        onSubmitEditing={onSubmitEditing}
        placeholder={placeholder}
        placeholderTextColor={theme.onSurfaceVariant}
        secureTextEntry={secureTextEntry}
        selectTextOnFocus={selectTextOnFocus}
        style={[styles.textInput, {
          backgroundColor: disabled ? theme.surfaceContainerHigh : undefined,
          borderColor: theme[focused ? 'primary' : 'outline'],
          color: theme[disabled ? 'onSurfaceVariant' : 'onSurface'],
        }]}
        value={value}
      />
      {hint ? (
        <Text accessible={false} importantForAccessibility="no" style={[typography.bodyMedium, { color: theme.onSurfaceVariant }]}>{hint}</Text>
      ) : null}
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
