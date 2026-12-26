import React from 'react';
import { Keyboard, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { colors, minTouchTarget, shape, spacing, typography, type ColorScheme } from '../theme';
import { GlassSurface } from './GlassSurface';
import { Icon } from './Icon';

export type BottomNavigationTab = 'home' | 'transactions' | 'cards' | 'more';
export type BottomNavigationMoreAction = 'settings' | 'subscriptions';

type BottomNavigationProps = {
  activeTab: BottomNavigationTab;
  bottomInset: number;
  colorScheme: ColorScheme;
  /** The navigator owns the menu, because Android Back closes it first. */
  moreMenuVisible: boolean;
  onAdd: () => void;
  onMoreActionPress: (action: BottomNavigationMoreAction) => void;
  onMoreMenuVisibleChange: (visible: boolean) => void;
  onTabPress: (tab: Exclude<BottomNavigationTab, 'more'>) => void;
};

type Tab = { id: BottomNavigationTab; icon: string; label: string };
const leftTabs: Tab[] = [
  { id: 'home', icon: 'home', label: 'Inicio' },
  { id: 'transactions', icon: 'receipt-long', label: 'Movimientos' },
];
const rightTabs: Tab[] = [
  { id: 'cards', icon: 'credit-card', label: 'Tarjetas' },
  { id: 'more', icon: 'more-horiz', label: 'Más' },
];
const moreActions: { id: BottomNavigationMoreAction; icon: string; label: string }[] = [
  { id: 'subscriptions', icon: 'autorenew', label: 'Suscripciones' },
  { id: 'settings', icon: 'settings', label: 'Ajustes' },
];

const BAR_HEIGHT = 64;
const INDICATOR = { height: 32, width: 56 };
const FAB_SIZE = 56;
const MAX_WIDTH = 520;
// «Movimientos» and «Tarjetas», the two names wider than the indicator, in labelMedium at normal size.
const WIDE_LABELS_WIDTH = 132;

/** Distance from the bottom of the screen to the top of the bar. A floating button of a screen goes above it. */
export const bottomNavigationTop = (bottomInset: number) => Math.max(bottomInset, spacing.lg) + BAR_HEIGHT;

export function BottomNavigation({
  activeTab,
  bottomInset,
  colorScheme,
  moreMenuVisible,
  onAdd,
  onMoreActionPress,
  onMoreMenuVisibleChange,
  onTabPress,
}: BottomNavigationProps) {
  const theme = colors[colorScheme];
  const { fontScale, width } = useWindowDimensions();
  const [keyboardVisible, setKeyboardVisible] = React.useState(false);

  // The screen shrinks above the keyboard, so the floating bar would cover the focused field (risk 47, fase 3).
  React.useEffect(() => {
    const subscriptions = [
      Keyboard.addListener('keyboardDidShow', () => setKeyboardVisible(true)),
      Keyboard.addListener('keyboardDidHide', () => setKeyboardVisible(false)),
    ];
    return () => subscriptions.forEach(subscription => subscription.remove());
  }, []);

  if (keyboardVisible) {
    return null;
  }

  // With large text a name would be cut, so all of them give way to the icons; TalkBack always reads the name.
  const room = Math.min(width - spacing.lg * 2, MAX_WIDTH) - spacing.sm * 2;
  const showLabels = WIDE_LABELS_WIDTH * fontScale + INDICATOR.width * 2 + FAB_SIZE <= room
    && INDICATOR.height + typography.labelMedium.lineHeight * fontScale < BAR_HEIGHT;

  const renderTab = ({ id, icon, label }: Tab) => {
    const active = id === activeTab;
    return (
      <Pressable
        key={id}
        accessibilityLabel={label}
        accessibilityRole="button"
        accessibilityState={id === 'more' ? { expanded: moreMenuVisible, selected: active } : { selected: active }}
        onPress={() => {
          onMoreMenuVisibleChange(id === 'more' && !moreMenuVisible);
          if (id !== 'more') onTabPress(id);
        }}
        style={styles.tab}>
        {({ pressed }) => {
          // With large text there are no names, so the indicator alone tells the active tab: it needs 3:1 against the bar.
          const background = active ? theme.primary : pressed ? theme.surfaceContainerHigh : undefined;
          return (
            <>
              {/* The key mounts it again: Android draws a background added later without its rounded corners. */}
              <View key={background ?? 'none'} style={[styles.indicator, { backgroundColor: background }]}>
                <Icon color={active ? 'onPrimary' : 'onSurface'} colorScheme={colorScheme} name={icon} />
              </View>
              {showLabels ? (
                <Text numberOfLines={1} style={[styles.label, { color: active ? theme.primary : theme.onSurface }]}>{label}</Text>
              ) : null}
            </>
          );
        }}
      </Pressable>
    );
  };

  const bottom = Math.max(bottomInset, spacing.lg);
  return (
    <>
      {moreMenuVisible ? (
        <GlassSurface colorScheme={colorScheme} opaque={false} style={[styles.menu, { bottom: bottom + BAR_HEIGHT + spacing.sm }]}>
          {moreActions.map(({ id, icon, label }) => (
            <Pressable
              key={id}
              accessibilityLabel={label}
              accessibilityRole="button"
              onPress={() => { onMoreMenuVisibleChange(false); onMoreActionPress(id); }}
              style={({ pressed }) => [styles.menuItem, pressed ? { backgroundColor: theme.surfaceContainerHigh } : null]}>
              <Icon colorScheme={colorScheme} name={icon} />
              <Text style={[styles.menuText, { color: theme.onSurface }]}>{label}</Text>
            </Pressable>
          ))}
        </GlassSurface>
      ) : null}
      <GlassSurface colorScheme={colorScheme} opaque={false} style={[styles.bar, { bottom }]}>
        {leftTabs.map(renderTab)}
        <Pressable
          accessibilityLabel="Agregar movimiento"
          accessibilityRole="button"
          onPress={() => { onMoreMenuVisibleChange(false); onAdd(); }}
          style={({ pressed }) => [styles.fab, { backgroundColor: theme.primary }, pressed ? styles.fabPressed : null]}>
          <Icon color="onPrimary" colorScheme={colorScheme} name="add" />
        </Pressable>
        {rightTabs.map(renderTab)}
      </GlassSurface>
    </>
  );
}

const styles = StyleSheet.create({
  bar: {
    alignItems: 'center',
    alignSelf: 'center',
    borderRadius: shape.full,
    flexDirection: 'row',
    height: BAR_HEIGHT,
    justifyContent: 'space-between',
    left: spacing.lg,
    maxWidth: MAX_WIDTH,
    paddingHorizontal: spacing.sm,
    position: 'absolute',
    right: spacing.lg,
  },
  fab: { alignItems: 'center', borderRadius: shape.large, height: FAB_SIZE, justifyContent: 'center', width: FAB_SIZE },
  fabPressed: { transform: [{ scale: 0.94 }] },
  indicator: { alignItems: 'center', borderRadius: shape.full, justifyContent: 'center', ...INDICATOR },
  label: typography.labelMedium,
  menu: { borderRadius: shape.largeIncreased, minWidth: 220, overflow: 'hidden', paddingVertical: spacing.sm, position: 'absolute', right: spacing.lg },
  menuItem: { alignItems: 'center', flexDirection: 'row', gap: spacing.md, minHeight: minTouchTarget, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
  menuText: { ...typography.bodyLarge, flexShrink: 1 },
  tab: { alignItems: 'center', height: BAR_HEIGHT, justifyContent: 'center', minWidth: INDICATOR.width },
});
