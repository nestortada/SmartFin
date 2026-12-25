import React from 'react';
import MaterialIcons from 'react-native-vector-icons/MaterialIcons';
import { colors, type ColorScheme, type ColorTokens } from '../theme';

const sizes = { small: 20, medium: 24, large: 40 };

type IconProps = {
  colorScheme: ColorScheme;
  /** Glyph of MaterialIcons. */
  name: string;
  color?: keyof ColorTokens;
  size?: keyof typeof sizes;
  /** What the icon means when no text next to it says so. Without it the icon is decorative and hidden from TalkBack. */
  label?: string;
};

export function Icon({ colorScheme, name, color = 'onSurface', size = 'medium', label }: IconProps) {
  return (
    <MaterialIcons
      accessibilityElementsHidden={!label}
      accessibilityLabel={label}
      accessibilityRole={label ? 'image' : undefined}
      accessible={Boolean(label)}
      color={colors[colorScheme][color]}
      importantForAccessibility={label ? 'yes' : 'no-hide-descendants'}
      name={name}
      size={sizes[size]}
    />
  );
}
