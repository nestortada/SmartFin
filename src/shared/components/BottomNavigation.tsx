import React, { useRef } from 'react';
import {
  Animated,
  Keyboard,
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

export type BottomNavigationTab =
  | 'home'
  | 'transactions'
  | 'budgets'
  | 'net-worth'
  | 'more';

export type BottomNavigationMoreAction = 'creditCards' | 'debitCards' | 'settings' | 'subscriptions';

type BottomNavigationItem = {
  id: BottomNavigationTab;
  icon: string;
  label: string;
};

type BottomNavigationProps = {
  activeTab: BottomNavigationTab;
  bottomInset: number;
  colorScheme: 'dark' | 'light';
  /** The navigator owns the menu, because Android Back closes it first. */
  moreMenuVisible: boolean;
  onMoreActionPress: (action: BottomNavigationMoreAction) => void;
  onMoreMenuVisibleChange: (visible: boolean) => void;
  onTabPress: (tab: BottomNavigationTab) => void;
  style?: StyleProp<ViewStyle>;
};

const bottomNavigationItems: BottomNavigationItem[] = [
  {
    id: 'home',
    icon: '⌂',
    label: 'Inicio',
  },
  {
    id: 'transactions',
    icon: '▤',
    label: 'Movimientos',
  },
  {
    id: 'budgets',
    icon: '▣',
    label: 'Presupuestos',
  },
  {
    id: 'net-worth',
    icon: '↗',
    label: 'Patrimonio',
  },
  {
    id: 'more',
    icon: '•••',
    label: 'Más',
  },
];

function usePressScale() {
  const scale = useRef(new Animated.Value(1)).current;

  return {
    animatedStyle: {
      transform: [{ scale }],
    },
    pressIn: () => {
      Animated.spring(scale, {
        friction: 7,
        tension: 120,
        toValue: 0.92,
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

export function BottomNavigation({
  activeTab,
  bottomInset,
  colorScheme,
  moreMenuVisible,
  onMoreActionPress,
  onMoreMenuVisibleChange,
  onTabPress,
  style,
}: BottomNavigationProps) {
  const isDark = colorScheme === 'dark';
  const [keyboardVisible, setKeyboardVisible] = React.useState(false);

  // The screen shrinks above the keyboard, so the floating bar would cover the focused field (risk 47, fase 3).
  React.useEffect(() => {
    const subscriptions = [
      Keyboard.addListener('keyboardDidShow', () => setKeyboardVisible(true)),
      Keyboard.addListener('keyboardDidHide', () => setKeyboardVisible(false)),
    ];
    return () => subscriptions.forEach(subscription => subscription.remove());
  }, []);

  const handleTabPress = (tab: BottomNavigationTab) => {
    if (tab === 'more') {
      onMoreMenuVisibleChange(!moreMenuVisible);
      return;
    }

    onMoreMenuVisibleChange(false);
    onTabPress(tab);
  };

  const handleMoreActionPress = (action: BottomNavigationMoreAction) => {
    onMoreMenuVisibleChange(false);
    onMoreActionPress(action);
  };

  if (keyboardVisible) {
    return null;
  }

  return (
    <View
      style={[
        styles.bottomNavigation,
        isDark ? styles.bottomNavigationDark : styles.bottomNavigationLight,
        { bottom: Math.max(bottomInset, 16) },
        style,
      ]}>
      {moreMenuVisible ? (
        <View
          style={[
            styles.moreMenu,
            isDark ? styles.moreMenuDark : styles.moreMenuLight,
          ]}>
          <Pressable
            accessibilityRole="button"
            onPress={() => handleMoreActionPress('creditCards')}
            style={styles.moreMenuItem}>
            <Text style={[styles.moreMenuIcon, { color: isDark ? '#bbc3ff' : '#2848ee' }]}>
              CC
            </Text>
            <Text style={[styles.moreMenuText, { color: isDark ? '#f1f0ff' : '#19191d' }]}>
              Tarjetas de crédito
            </Text>
          </Pressable>
          <View style={[styles.moreMenuDivider, { backgroundColor: isDark ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.08)' }]} />
          <Pressable
            accessibilityRole="button"
            onPress={() => handleMoreActionPress('debitCards')}
            style={styles.moreMenuItem}>
            <Text style={[styles.moreMenuIcon, { color: isDark ? '#00e475' : '#007f3e' }]}>
              TD
            </Text>
            <Text style={[styles.moreMenuText, { color: isDark ? '#f1f0ff' : '#19191d' }]}>
              Tarjetas debito
            </Text>
          </Pressable>
          <View style={[styles.moreMenuDivider, { backgroundColor: isDark ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.08)' }]} />
          <Pressable accessibilityRole="button" accessibilityLabel="Suscripciones" onPress={() => handleMoreActionPress('subscriptions')} style={styles.moreMenuItem}>
            <Text style={[styles.moreMenuIcon, { color: isDark ? '#bbc3ff' : '#2848ee' }]}>SU</Text>
            <Text style={[styles.moreMenuText, { color: isDark ? '#f1f0ff' : '#19191d' }]}>Suscripciones</Text>
          </Pressable>
          <View style={[styles.moreMenuDivider, { backgroundColor: isDark ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.08)' }]} />
          <Pressable
            accessibilityRole="button"
            onPress={() => handleMoreActionPress('settings')}
            style={styles.moreMenuItem}>
            <Text style={[styles.moreMenuIcon, { color: isDark ? '#cdbdff' : '#5203d5' }]}>
              AJ
            </Text>
            <Text style={[styles.moreMenuText, { color: isDark ? '#f1f0ff' : '#19191d' }]}>
              Ajustes
            </Text>
          </Pressable>
        </View>
      ) : null}
      {bottomNavigationItems.map(item => {
        const isActive = item.id === activeTab;

        return (
          <BottomNavigationButton
            key={item.id}
            isActive={isActive}
            isDark={isDark}
            item={item}
            onPress={() => handleTabPress(item.id)}
          />
        );
      })}
    </View>
  );
}

function BottomNavigationButton({
  isActive,
  isDark,
  item,
  onPress,
}: {
  isActive: boolean;
  isDark: boolean;
  item: BottomNavigationItem;
  onPress: () => void;
}) {
  const pressScale = usePressScale();

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={item.label}
      accessibilityState={{ selected: isActive }}
      onPress={onPress}
      onPressIn={pressScale.pressIn}
      onPressOut={pressScale.pressOut}
      style={styles.bottomNavigationItem}>
      <Animated.View
        style={[
          styles.bottomNavigationIcon,
          isActive ? (isDark ? styles.bottomNavigationIconActiveDark : styles.bottomNavigationIconActiveLight) : null,
          pressScale.animatedStyle,
        ]}>
        <Text
          style={[
            styles.bottomNavigationIconText,
            isDark
              ? styles.bottomNavigationIconTextDark
              : styles.bottomNavigationIconTextLight,
            isActive ? (isDark ? styles.bottomNavigationIconTextActiveDark : styles.bottomNavigationIconTextActiveLight) : null,
          ]}>
          {item.icon}
        </Text>
      </Animated.View>
      {isActive && <View style={[styles.activeDot, { backgroundColor: isDark ? '#bbc3ff' : '#2848ee' }]} />}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bottomNavigation: {
    alignItems: 'center',
    alignSelf: 'center',
    borderRadius: 999,
    borderWidth: 1,
    elevation: 20,
    flexDirection: 'row',
    height: 64,
    justifyContent: 'space-around',
    left: 20,
    maxWidth: 520,
    paddingHorizontal: 8,
    position: 'absolute',
    right: 20,
    shadowColor: '#000000',
    shadowOffset: {
      height: 10,
      width: 0,
    },
    shadowOpacity: 0.35,
    shadowRadius: 20,
  },
  bottomNavigationDark: {
    backgroundColor: 'rgba(32, 31, 32, 0.72)',
    borderColor: 'rgba(255, 255, 255, 0.1)',
  },
  bottomNavigationLight: {
    backgroundColor: 'rgba(244, 243, 248, 0.92)',
    borderColor: 'rgba(40, 72, 238, 0.16)',
  },
  bottomNavigationItem: {
    alignItems: 'center',
    justifyContent: 'center',
    flex: 1,
    height: '100%',
  },
  bottomNavigationIcon: {
    alignItems: 'center',
    borderRadius: 999,
    height: 44,
    justifyContent: 'center',
    width: 44,
  },
  bottomNavigationIconActiveDark: {
    backgroundColor: 'rgba(82, 3, 213, 0.76)',
  },
  bottomNavigationIconActiveLight: {
    backgroundColor: 'rgba(40, 72, 238, 0.12)',
  },
  bottomNavigationIconText: {
    fontSize: 21,
    fontWeight: '900',
  },
  bottomNavigationIconTextDark: {
    color: 'rgba(255, 255, 255, 0.5)',
  },
  bottomNavigationIconTextLight: {
    color: 'rgba(0, 0, 0, 0.5)',
  },
  bottomNavigationIconTextActiveDark: {
    color: '#f1f0ff',
  },
  bottomNavigationIconTextActiveLight: {
    color: '#2848ee',
  },
  moreMenu: {
    borderRadius: 20,
    borderWidth: 1,
    bottom: 74,
    elevation: 22,
    minWidth: 220,
    overflow: 'hidden',
    paddingVertical: 6,
    position: 'absolute',
    right: 8,
    shadowColor: '#000000',
    shadowOffset: {
      height: 12,
      width: 0,
    },
    shadowOpacity: 0.35,
    shadowRadius: 24,
  },
  moreMenuDark: {
    backgroundColor: 'rgba(32, 31, 32, 0.96)',
    borderColor: 'rgba(255, 255, 255, 0.18)',
  },
  moreMenuDivider: {
    height: 1,
    marginHorizontal: 14,
  },
  moreMenuIcon: {
    fontSize: 12,
    fontWeight: '900',
    width: 28,
  },
  moreMenuItem: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 10,
    minHeight: 46,
    paddingHorizontal: 16,
  },
  moreMenuLight: {
    backgroundColor: 'rgba(255, 255, 255, 0.96)',
    borderColor: 'rgba(40, 72, 238, 0.16)',
  },
  moreMenuText: {
    fontSize: 13,
    fontWeight: '800',
  },
  activeDot: {
    borderRadius: 3,
    height: 4,
    marginTop: 2,
    width: 4,
  },
});
