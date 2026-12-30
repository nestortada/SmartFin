import React, { useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet } from 'react-native';
import { colors, minTouchTarget, shape, spacing, typography, type ColorScheme, type ColorTokens } from '../theme';
import { Icon } from './Icon';
import { Text } from './Text';

type ButtonVariant = 'primary' | 'secondary' | 'text';

const roles: Record<ButtonVariant, { background?: keyof ColorTokens; content: keyof ColorTokens }> = {
  primary: { background: 'primary', content: 'onPrimary' },
  secondary: { background: 'primaryContainer', content: 'onPrimaryContainer' },
  text: { content: 'primary' },
};

type ButtonProps = {
  colorScheme: ColorScheme;
  label: string;
  /**
   * Return the promise of the operation: the button stays blocked until it settles. It must handle its own errors.
   * Whether it may run again after an unknown commit is still a decision of the screen.
   */
  onPress: () => void | Promise<void>;
  variant?: ButtonVariant;
  /** Glyph of MaterialIcons, before the label. */
  icon?: string;
  disabled?: boolean;
  /** For an operation that the button does not start itself. */
  busy?: boolean;
  /** What TalkBack adds after the label when several buttons share it, such as which item it acts on. */
  accessibilityHint?: string;
  /** For a button that shows or hides what is below it. */
  expanded?: boolean;
};

export function Button({
  colorScheme,
  label,
  onPress,
  variant = 'primary',
  icon,
  disabled = false,
  busy = false,
  accessibilityHint,
  expanded,
}: ButtonProps) {
  const theme = colors[colorScheme];
  // The ref blocks a second tap that arrives before the render that disables the button.
  const running = useRef(false);
  const [pending, setPending] = useState(false);
  const inProgress = busy || pending;
  const blocked = disabled || inProgress;
  // Disabled uses a readable pair and not opacity; in progress keeps the colours of its variant.
  const { background, content } = disabled && !inProgress
    ? { background: 'surfaceContainerHigh' as const, content: 'onSurfaceVariant' as const }
    : roles[variant];

  const press = async () => {
    if (running.current || blocked) return;
    const operation = onPress();
    if (!operation) return;
    running.current = true;
    setPending(true);
    try {
      await operation;
    } finally {
      running.current = false;
      setPending(false);
    }
  };

  return (
    <Pressable
      accessibilityHint={accessibilityHint}
      accessibilityLabel={label}
      accessibilityRole="button"
      accessibilityState={{ busy: inProgress, disabled: blocked, expanded }}
      disabled={blocked}
      onPress={press}
      style={({ pressed }) => [
        styles.button,
        background && { backgroundColor: theme[background] },
        pressed && styles.pressed,
        pressed && !background && { backgroundColor: theme.surfaceContainerHigh },
      ]}>
      {inProgress ? <ActivityIndicator color={theme[content]} /> : null}
      {icon && !inProgress ? <Icon color={content} colorScheme={colorScheme} name={icon} size="small" /> : null}
      <Text style={[styles.label, { color: theme[content] }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    alignItems: 'center',
    borderRadius: shape.extraLarge,
    flexDirection: 'row',
    gap: spacing.sm,
    justifyContent: 'center',
    minHeight: minTouchTarget,
    minWidth: minTouchTarget,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.md,
  },
  label: { ...typography.labelLarge, flexShrink: 1, textAlign: 'center' },
  pressed: { borderRadius: shape.medium },
});
