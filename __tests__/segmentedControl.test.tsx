// Phase 4.6B, PR 2: «Ingreso» and «Transferir» were split in two lines on the phone of the owner with the largest text.
import React from 'react';
import * as ReactNative from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { SegmentedControl } from '../src/shared/components';

const window = ReactNative.Dimensions.get('window');
afterEach(() => ReactNative.Dimensions.set({ window }));

const TYPES = ['Gasto', 'Ingreso', 'Transferir'];

test.each([
  ['three options', TYPES, 0.85, 'row'],
  ['three options', TYPES, 1, 'row'],
  ['three options', TYPES, 1.15, 'column'],
  ['three options', TYPES, 2, 'column'],
  ['two options', ['Crédito', 'Débito'], 2, 'row'],
])('%s %j with text ×%d go in a %s', async (_name, labels, fontScale, direction) => {
  ReactNative.Dimensions.set({ window: { width: 360, height: 800, scale: 2, fontScale } });
  let view!: ReactTestRenderer;
  await act(async () => {
    view = create(
      <SegmentedControl colorScheme="light" onSelect={jest.fn()} options={labels.map(label => ({ id: label, label }))} selected={labels[0]!} />,
    );
  });
  const styleOf = (style: unknown) => ReactNative.StyleSheet.flatten(style as ReactNative.ViewStyle);
  const buttons = view.root.findAll(node => typeof node.type === 'string' && node.props.accessibilityRole === 'button');
  expect(styleOf(view.root.find(node => typeof node.type === 'string' && node.parent?.parent === view.root).props.style).flexDirection).toBe(direction);
  expect(buttons.map(node => node.props.accessibilityLabel)).toEqual(labels);
  // Side by side they share the width; stacked, each one takes it whole and keeps its 48 dp.
  for (const button of buttons) expect([styleOf(button.props.style).flex, styleOf(button.props.style).minHeight]).toEqual([direction === 'row' ? 1 : undefined, 48]);
  act(() => view.unmount());
});
