/**
 * Shared primitive UI components for the Settings module.
 * Re-exported here so section files stay clean.
 */
import React, { useRef } from 'react';
import {
  Animated,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import MaterialIcons from 'react-native-vector-icons/MaterialIcons';

export type SettingsPalette = {
  background: string;
  border: string;
  card: string;
  cardStrong: string;
  danger: string;
  dangerSoft: string;
  inverseText: string;
  muted: string;
  primary: string;
  primarySoft: string;
  secondary: string;
  secondarySoft: string;
  tertiary: string;
  tertiarySoft: string;
  text: string;
};

// ─── Icon ─────────────────────────────────────────────────────────────────────

export function Icon({
  name,
  size = 24,
  color,
}: {
  name: string;
  size?: number;
  color: string;
}) {
  return <MaterialIcons name={name} size={size} color={color} />;
}

// ─── usePressMotion ───────────────────────────────────────────────────────────

function usePressMotion() {
  const scale = useRef(new Animated.Value(1)).current;

  return {
    animatedStyle: { transform: [{ scale }] },
    pressIn: () => {
      Animated.spring(scale, {
        friction: 7,
        tension: 130,
        toValue: 0.96,
        useNativeDriver: true,
      }).start();
    },
    pressOut: () => {
      Animated.spring(scale, {
        friction: 6,
        tension: 120,
        toValue: 1,
        useNativeDriver: true,
      }).start();
    },
  };
}

// ─── PressableMotion ──────────────────────────────────────────────────────────

export function PressableMotion({
  children,
  onPress,
  disabled = false,
  label,
}: {
  children: React.ReactNode;
  onPress?: () => void;
  disabled?: boolean;
  label?: string;
}) {
  const motion = usePressMotion();

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      onPressIn={motion.pressIn}
      onPressOut={motion.pressOut}>
      <Animated.View style={motion.animatedStyle}>{children}</Animated.View>
    </Pressable>
  );
}

// ─── SettingsSection ──────────────────────────────────────────────────────────

export function SettingsSection({
  children,
  palette,
  title,
}: {
  children: React.ReactNode;
  palette: SettingsPalette;
  title: string;
}) {
  return (
    <View style={primitiveStyles.section}>
      <Text style={[primitiveStyles.sectionTitle, { color: palette.primary }]}>
        {title}
      </Text>
      <View
        style={[
          primitiveStyles.sectionCard,
          {
            backgroundColor: palette.cardStrong,
            borderColor: palette.border,
            borderLeftColor: 'rgba(255, 255, 255, 0.05)',
            borderTopColor: 'rgba(255, 255, 255, 0.1)',
          },
        ]}>
        {children}
      </View>
    </View>
  );
}

// ─── SettingsRow ──────────────────────────────────────────────────────────────

export function SettingsRow({
  icon,
  label,
  palette,
  supportingText,
  trailing,
}: {
  icon: React.ReactNode | string;
  label: string;
  palette: SettingsPalette;
  supportingText?: string;
  trailing: React.ReactNode;
}) {
  return (
    <View style={primitiveStyles.row}>
      <View style={primitiveStyles.rowIconContainer}>
        {typeof icon === 'string' ? (
          <Text style={[primitiveStyles.rowIcon, { color: palette.muted }]}>
            {icon}
          </Text>
        ) : (
          icon
        )}
      </View>
      <View style={primitiveStyles.rowCopy}>
        <Text style={[primitiveStyles.rowLabel, { color: palette.text }]}>
          {label}
        </Text>
        {supportingText ? (
          <Text style={[primitiveStyles.rowSupporting, { color: palette.muted }]}>
            {supportingText}
          </Text>
        ) : null}
      </View>
      {trailing}
    </View>
  );
}

// ─── GlassButton ─────────────────────────────────────────────────────────────

export function GlassButton({
  label,
  onPress,
  disabled = false,
  palette,
  variant = 'soft',
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  palette: SettingsPalette;
  variant?: 'filled' | 'soft';
}) {
  return (
    <PressableMotion disabled={disabled} label={label} onPress={onPress}>
      <View
        style={[
          primitiveStyles.glassButton,
          { opacity: disabled ? 0.45 : 1, minHeight: 48, justifyContent: 'center' },
          {
            backgroundColor:
              variant === 'filled' ? palette.primary : palette.primarySoft,
            borderColor: palette.border,
          },
        ]}>
        <Text
          style={[
            primitiveStyles.glassButtonText,
            {
              color:
                variant === 'filled' ? palette.inverseText : palette.primary,
            },
          ]}>
          {label}
        </Text>
      </View>
    </PressableMotion>
  );
}

// ─── SegmentButton ────────────────────────────────────────────────────────────

export function SegmentButton({
  disabled,
  isActive,
  label,
  onPress,
  palette,
}: {
  disabled?: boolean;
  isActive: boolean;
  label: string;
  onPress: () => void;
  palette: SettingsPalette;
}) {
  return (
    <PressableMotion disabled={disabled} onPress={onPress}>
      <View
        style={[
          primitiveStyles.segmentButton,
          isActive
            ? { backgroundColor: palette.primarySoft }
            : { backgroundColor: 'transparent' },
        ]}>
        <Text
          style={[
            primitiveStyles.segmentButtonText,
            { color: isActive ? palette.primary : palette.muted },
          ]}>
          {label}
        </Text>
      </View>
    </PressableMotion>
  );
}

// ─── StatusPill ───────────────────────────────────────────────────────────────

export function StatusPill({
  palette,
  text,
  tone,
}: {
  palette: SettingsPalette;
  text: string;
  tone: 'danger' | 'primary';
}) {
  const color = tone === 'danger' ? palette.danger : palette.primary;
  const backgroundColor =
    tone === 'danger' ? palette.dangerSoft : palette.primarySoft;

  return (
    <View style={[primitiveStyles.statusPill, { backgroundColor, borderColor: color }]}>
      <Text accessibilityLiveRegion="polite" accessibilityRole={tone === 'danger' ? 'alert' : undefined} style={[primitiveStyles.statusPillText, { color }]}>{text}</Text>
    </View>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

export const primitiveStyles = StyleSheet.create({
  glassButton: {
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  glassButtonText: {
    fontSize: 12,
    fontWeight: '900',
  },
  row: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 16,
    minHeight: 64,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  rowCopy: {
    flex: 1,
    gap: 4,
  },
  rowIcon: {
    fontSize: 22,
    fontWeight: '900',
    lineHeight: 24,
    textAlign: 'center',
    width: 32,
  },
  rowIconContainer: {
    alignItems: 'center',
    height: 32,
    justifyContent: 'center',
    width: 32,
  },
  rowLabel: {
    fontSize: 16,
    fontWeight: '800',
    lineHeight: 24,
  },
  rowSupporting: {
    fontSize: 10,
    fontWeight: '600',
    lineHeight: 14,
  },
  section: {
    gap: 16,
  },
  sectionCard: {
    borderRadius: 12,
    borderWidth: 1,
    gap: 0,
    overflow: 'hidden',
  },
  sectionTitle: {
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 1.1,
    paddingLeft: 8,
    textTransform: 'uppercase',
  },
  segmentButton: {
    alignItems: 'center',
    borderRadius: 999,
    minWidth: 70,
    paddingHorizontal: 16,
    paddingVertical: 6,
  },
  segmentButtonText: {
    fontSize: 12,
    fontWeight: '700',
  },
  statusPill: {
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  statusPillText: {
    fontSize: 12,
    fontWeight: '900',
    textAlign: 'center',
  },
});
