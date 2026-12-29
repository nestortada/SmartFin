import React from 'react';
import { StyleSheet, Text as NativeText, useWindowDimensions, type TextProps } from 'react-native';

/**
 * React Native's `Text`, but with large text it uses the natural line height of the font. From Android 14, a large
 * `lineHeight` grows less than a small `fontSize`, and the last line loses the bottom of «g», «j» and «p».
 */
export function Text({ style, ...props }: TextProps) {
  const { fontScale } = useWindowDimensions();
  return <NativeText {...props} style={fontScale > 1 ? [style, styles.naturalLineHeight] : style} />;
}

const styles = StyleSheet.create({ naturalLineHeight: { lineHeight: undefined } });
