import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { BottomSheet, Button, Icon, Text } from '../../../../shared/components';
import { colors, minTouchTarget, shape, spacing, typography, type ColorScheme } from '../../../../shared/theme';

/** A field whose value is chosen in a sheet. */
export function PickerField({ colorScheme, disabled = false, icon, label, onPress, text, warning }: {
  colorScheme: ColorScheme;
  disabled?: boolean;
  icon: string;
  label: string;
  onPress: () => void;
  /** The value, in words. */
  text: string;
  /** What is wrong with the value, under the field. */
  warning?: string;
}) {
  const theme = colors[colorScheme];
  return (
    <View style={styles.field}>
      <Text accessible={false} importantForAccessibility="no" style={[typography.labelLarge, { color: theme.onSurfaceVariant }]}>{label}</Text>
      <Pressable
        // The value goes in the hint: SubscriptionInterfaceTest.kt looks for the label, and a value would be joined to it on Android.
        accessibilityHint={[text, warning].filter(Boolean).join('. ')}
        accessibilityLabel={label}
        accessibilityRole="button"
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={onPress}
        style={[styles.control, { backgroundColor: disabled ? theme.surfaceContainerHigh : undefined, borderColor: theme[warning ? 'error' : 'outline'] }]}>
        <Text style={[styles.text, { color: theme[disabled ? 'onSurfaceVariant' : 'onSurface'] }]}>{text}</Text>
        <Icon color="onSurfaceVariant" colorScheme={colorScheme} name={icon} />
      </Pressable>
      {warning ? (
        <Text accessible={false} importantForAccessibility="no" style={[typography.bodyMedium, { color: theme.error }]}>{warning}</Text>
      ) : null}
    </View>
  );
}

export function SelectField({ colorScheme, createLabel, disabled, label, onChange, onCreate, options, shown, value, warning }: {
  colorScheme: ColorScheme;
  createLabel?: string;
  disabled?: boolean;
  label: string;
  onChange: (id: string) => void;
  /** Without it, creating one is not offered. */
  onCreate?: () => void;
  options: { id: string; name: string }[];
  /** Name of the value when it is no longer offered. */
  shown?: string;
  value: string;
  warning?: string;
}) {
  const theme = colors[colorScheme];
  const [open, setOpen] = useState(false);
  return (
    <>
      <PickerField
        colorScheme={colorScheme}
        disabled={disabled}
        icon="expand-more"
        label={label}
        onPress={() => setOpen(true)}
        text={options.find(option => option.id === value)?.name ?? shown ?? 'Referencia no disponible'}
        warning={warning}
      />
      {open ? (
        <BottomSheet colorScheme={colorScheme} onClose={() => setOpen(false)} title={label} visible>
          {onCreate && createLabel ? (
            <Button
              colorScheme={colorScheme}
              icon="add"
              label={createLabel}
              onPress={() => { setOpen(false); onCreate(); }}
              variant="secondary"
            />
          ) : null}
          <View style={styles.options}>
            {options.map(option => {
              const checked = option.id === value;
              return (
                <Pressable
                  key={option.id}
                  accessibilityLabel={option.name}
                  accessibilityRole="radio"
                  accessibilityState={{ checked }}
                  onPress={() => { onChange(option.id); setOpen(false); }}
                  style={[styles.option, checked ? { backgroundColor: theme.primaryContainer } : null]}>
                  <Icon
                    color={checked ? 'onPrimaryContainer' : 'onSurfaceVariant'}
                    colorScheme={colorScheme}
                    name={checked ? 'radio-button-checked' : 'radio-button-unchecked'}
                  />
                  <Text style={[styles.text, { color: theme[checked ? 'onPrimaryContainer' : 'onSurface'] }]}>{option.name}</Text>
                </Pressable>
              );
            })}
          </View>
        </BottomSheet>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  control: {
    alignItems: 'center',
    borderRadius: shape.medium,
    borderWidth: 1,
    flexDirection: 'row',
    gap: spacing.md,
    minHeight: minTouchTarget,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  field: { gap: spacing.xs },
  option: {
    alignItems: 'center',
    borderRadius: shape.medium,
    flexDirection: 'row',
    gap: spacing.md,
    minHeight: minTouchTarget,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  options: { gap: spacing.xs },
  text: { ...typography.bodyLarge, flex: 1 },
});
