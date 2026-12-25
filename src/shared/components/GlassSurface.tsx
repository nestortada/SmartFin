import React from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { colors, type ColorScheme } from '../theme';

type GlassSurfaceProps = {
  children: React.ReactNode;
  colorScheme: ColorScheme;
  /** «Reducir transparencia» (a setting of the app: on Android React Native never reports the one of the system) or high contrast. */
  opaque: boolean;
  /** Position, size and shape; the material is not negotiable. */
  style?: StyleProp<Omit<ViewStyle, 'backgroundColor' | 'borderColor' | 'borderWidth' | 'elevation' | 'opacity'>>;
};

/**
 * The only glass of the app (D-U4: translucent, no blur), for the floating layer: at most two on screen, never one over
 * another, in a list, or behind amounts and forms. Labels on it: `primary` active, `onSurface` inactive.
 */
export function GlassSurface({ children, colorScheme, opaque, style }: GlassSurfaceProps) {
  const theme = colors[colorScheme];
  return (
    <View
      style={[
        style,
        styles.edge,
        opaque
          ? { backgroundColor: theme.surfaceContainer, borderColor: theme.outlineVariant }
          : { backgroundColor: theme.glass, borderColor: theme.glassOutline },
      ]}>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({ edge: { borderWidth: 1, elevation: 0, opacity: 1 } });
