import React from 'react';
import { StyleSheet, View } from 'react-native';
import { colors, shape, spacing, type ColorScheme, type ColorTokens } from '../theme';

/**
 * Text on `primary` uses `onPrimaryContainer`; on `debt`, `onDebtContainer`. A secondary `Button` has the same background
 * as `primary` and loses its outline there: use the primary one.
 */
export type CardTone = 'neutral' | 'primary' | 'debt';

const backgrounds: Record<CardTone, keyof ColorTokens> = {
  neutral: 'surfaceContainer',
  primary: 'primaryContainer',
  debt: 'debtContainer',
};

type CardProps = { children: React.ReactNode; colorScheme: ColorScheme; tone?: CardTone };

/** Opaque group of related content. It is not a control: a press goes on a `Button` inside it. */
export function Card({ children, colorScheme, tone = 'neutral' }: CardProps) {
  return <View style={[styles.card, { backgroundColor: colors[colorScheme][backgrounds[tone]] }]}>{children}</View>;
}

const styles = StyleSheet.create({
  card: { borderRadius: shape.extraLarge, gap: spacing.md, padding: spacing.lg },
});
