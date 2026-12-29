import React, { useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useReduceMotion } from '../hooks';
import { colors, minTouchTarget, shape, spacing, typography, type ColorScheme } from '../theme';
import { Icon } from './Icon';
import { Text } from './Text';

type BottomSheetProps = {
  colorScheme: ColorScheme;
  visible: boolean;
  title: string;
  /** Back button and «Cerrar». A tap outside does not close it, so a draft is not lost by accident. */
  onClose: () => void;
  children: React.ReactNode;
  /** Only the main action: it stays outside the scroll, so neither a long content nor the keyboard hides it. */
  footer?: React.ReactNode;
  /** Pass it while an operation runs, also one started by a `Button` inside: neither back nor «Cerrar» closes the sheet. */
  busy?: boolean;
};

export function BottomSheet({ colorScheme, visible, title, onClose, children, footer, busy = false }: BottomSheetProps) {
  const theme = colors[colorScheme];
  const reduceMotion = useReduceMotion();
  // Android closes and opens the dialog again if its animation changes, so it is chosen once each time the sheet opens.
  const [animation, setAnimation] = useState<'none' | 'slide'>();
  const nextAnimation = !visible || reduceMotion === undefined ? undefined : animation ?? (reduceMotion ? 'none' : 'slide');
  if (nextAnimation !== animation) setAnimation(nextAnimation);
  const close = () => { if (!busy) onClose(); };
  return (
    <Modal animationType={nextAnimation} onRequestClose={close} transparent visible={nextAnimation !== undefined}>
      {/* On Android the Modal makes room for the keyboard with fitsSystemWindows, unless it is `statusBarTranslucent`. */}
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={[styles.overlay, { backgroundColor: theme.scrim }]}>
        <View accessibilityViewIsModal style={[styles.sheet, { backgroundColor: theme.surfaceContainer }]}>
          <View style={styles.header}>
            <Text accessibilityRole="header" style={[styles.title, { color: theme.onSurface }]}>{title}</Text>
            <Pressable
              accessibilityLabel="Cerrar"
              accessibilityRole="button"
              accessibilityState={{ disabled: busy }}
              disabled={busy}
              onPress={close}
              style={styles.close}>
              <Icon color={busy ? 'outlineVariant' : 'onSurfaceVariant'} colorScheme={colorScheme} name="close" />
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" style={styles.scroll}>
            {children}
          </ScrollView>
          {footer ? <View style={styles.footer}>{footer}</View> : null}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  close: { alignItems: 'center', justifyContent: 'center', minHeight: minTouchTarget, minWidth: minTouchTarget },
  content: { gap: spacing.lg, padding: spacing.xl },
  footer: { paddingBottom: spacing.xl, paddingHorizontal: spacing.xl, paddingTop: spacing.sm },
  header: { alignItems: 'center', flexDirection: 'row', paddingLeft: spacing.xl, paddingRight: spacing.md, paddingTop: spacing.md },
  overlay: { flex: 1, justifyContent: 'flex-end' },
  scroll: { flexGrow: 0, flexShrink: 1 },
  sheet: { borderTopLeftRadius: shape.extraLarge, borderTopRightRadius: shape.extraLarge, maxHeight: '92%' },
  // Its own line height would cut the «g»: from Android 14 large text enlarges it less than the letters need.
  title: { ...typography.titleLarge, flex: 1, lineHeight: undefined },
});
