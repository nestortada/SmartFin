import type { TextStyle } from 'react-native';

// Android picks the font file by family name, so the weight goes in `fontFamily` and never in `fontWeight`.
type FontFamily = 'Manrope-Regular' | 'Manrope-SemiBold' | 'Manrope-Bold' | 'Manrope-ExtraBold';
type TypeToken = { fontFamily: FontFamily; fontSize: number; lineHeight: number };

/** Material 3 type scale, in sp. */
export const typography = {
  displayLarge: { fontFamily: 'Manrope-ExtraBold', fontSize: 57, lineHeight: 64 },
  displayMedium: { fontFamily: 'Manrope-ExtraBold', fontSize: 45, lineHeight: 52 },
  displaySmall: { fontFamily: 'Manrope-ExtraBold', fontSize: 36, lineHeight: 44 },
  headlineLarge: { fontFamily: 'Manrope-Bold', fontSize: 32, lineHeight: 40 },
  headlineMedium: { fontFamily: 'Manrope-Bold', fontSize: 28, lineHeight: 36 },
  headlineSmall: { fontFamily: 'Manrope-Bold', fontSize: 24, lineHeight: 32 },
  titleLarge: { fontFamily: 'Manrope-Bold', fontSize: 22, lineHeight: 28 },
  titleMedium: { fontFamily: 'Manrope-SemiBold', fontSize: 16, lineHeight: 24 },
  titleSmall: { fontFamily: 'Manrope-SemiBold', fontSize: 14, lineHeight: 20 },
  bodyLarge: { fontFamily: 'Manrope-Regular', fontSize: 16, lineHeight: 24 },
  bodyMedium: { fontFamily: 'Manrope-Regular', fontSize: 14, lineHeight: 20 },
  bodySmall: { fontFamily: 'Manrope-Regular', fontSize: 12, lineHeight: 16 },
  labelLarge: { fontFamily: 'Manrope-SemiBold', fontSize: 14, lineHeight: 20 },
  labelMedium: { fontFamily: 'Manrope-SemiBold', fontSize: 12, lineHeight: 16 },
  labelSmall: { fontFamily: 'Manrope-SemiBold', fontSize: 11, lineHeight: 16 },
} satisfies Record<string, TypeToken>;

/** Added to any type token that shows an amount: digits of equal width. */
export const tabularFigures: Pick<TextStyle, 'fontVariant'> = { fontVariant: ['tabular-nums'] };

/**
 * How far an amount may shrink, in sp. It is never truncated: down to `min`, then it moves to its own line, and only
 * if it still does not fit, down to `lastResort`.
 */
export const moneyFontSize = { min: 16, lastResort: 12 };
