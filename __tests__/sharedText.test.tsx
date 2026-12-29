// Android 14+ enlarges a big `lineHeight` less than its `fontSize`, and the last line lost the bottom of «g», «j» and «p».
import React from 'react';
import * as ReactNative from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { Text } from '../src/shared/components';
import { typography } from '../src/shared/theme';

const window = ReactNative.Dimensions.get('window');
afterEach(() => ReactNative.Dimensions.set({ window }));
const scaleTo = (fontScale: number) => ReactNative.Dimensions.set({ window: { width: 360, height: 800, scale: 3.375, fontScale } });

test('drops only the line height while the text is enlarged, also when the scale changes with the app open', async () => {
  scaleTo(1);
  let view!: ReactTestRenderer;
  await act(async () => { view = create(<Text numberOfLines={2} style={[typography.titleLarge, { color: 'red' }]}>Pago</Text>); });
  const shown = () => view.root.findByType(ReactNative.Text).props;
  const style = () => ReactNative.StyleSheet.flatten(shown().style);
  const normal = { ...typography.titleLarge, color: 'red' };
  expect(style()).toEqual(normal);

  for (const fontScale of [1.15, 2]) {
    await act(async () => scaleTo(fontScale));
    expect(style()).toEqual({ ...normal, lineHeight: undefined });
    expect(style().lineHeight).toBeUndefined();
  }
  expect(shown()).toMatchObject({ children: 'Pago', numberOfLines: 2 });

  for (const fontScale of [1, 0.85]) {
    await act(async () => scaleTo(fontScale));
    expect(style()).toEqual(normal);
    expect(style().lineHeight).toBe(28);
  }
  act(() => view.unmount());
});
