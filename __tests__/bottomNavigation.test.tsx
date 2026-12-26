// Stage 4.5, D-U5 (docs/fase-4/PLAN.md): names give way to icons when they do not fit, and TalkBack keeps them. The real
// width of the font is only checked on a device.
import React from 'react';
import * as ReactNative from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { BottomNavigation, GlassSurface } from '../src/shared/components';
import { Icon } from '../src/shared/components/Icon';
import { colors } from '../src/shared/theme';
import { contrastRatio } from './helpers/contrast';

jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');

const original = ReactNative.Dimensions.get('window');
afterEach(() => ReactNative.Dimensions.set({ window: original }));

const NAMES = ['Inicio', 'Movimientos', 'Agregar movimiento', 'Tarjetas', 'Más'];
async function render(width: number, fontScale: number, moreMenuVisible = false, colorScheme: 'light' | 'dark' = 'light') {
  ReactNative.Dimensions.set({ window: { width, fontScale, height: 800, scale: 2 } });
  let view!: ReactTestRenderer;
  await act(async () => {
    view = create(<BottomNavigation activeTab="cards" bottomInset={0} colorScheme={colorScheme} moreMenuVisible={moreMenuVisible}
      onAdd={jest.fn()} onMoreActionPress={jest.fn()} onMoreMenuVisibleChange={jest.fn()} onTabPress={jest.fn()} />);
  });
  return view;
}

test.each([[360, 1, true], [411, 1.3, true], [360, 1.3, false], [411, 2, false], [900, 2, false]])(
  'at %d dp and text ×%d the names are shown: %s; TalkBack always has them', async (width, fontScale, shown) => {
    const view = await render(width, fontScale);
    const buttons = view.root.findAll(node => typeof node.type === 'string' && node.props.accessibilityRole === 'button');
    expect(buttons.map(node => node.props.accessibilityLabel)).toEqual(NAMES);
    expect(view.root.findAllByType(ReactNative.Text).map(node => node.props.children))
      .toEqual(shown ? ['Inicio', 'Movimientos', 'Tarjetas', 'Más'] : []);
    await act(async () => view.unmount());
  });

test.each(['light', 'dark'] as const)('%s: without names, the active tab alone stands out from the bar', async scheme => {
  const view = await render(411, 2, false, scheme);
  const tabs = view.root.findAllByType(Icon).filter(icon => icon.props.name !== 'add').map(icon => ({
    background: ReactNative.StyleSheet.flatten(icon.parent!.props.style).backgroundColor as string | undefined,
    icon: colors[scheme][icon.props.color as 'primary' | undefined ?? 'onSurface'],
    name: icon.props.name,
  }));
  expect(tabs.filter(tab => tab.background).map(tab => tab.name)).toEqual(['credit-card']);
  const active = tabs.find(tab => tab.background)!;
  for (const backdrop of ['#000000', '#ffffff']) {
    expect(contrastRatio(active.background!, colors[scheme].glass, backdrop)).toBeGreaterThanOrEqual(3);
  }
  expect(contrastRatio(active.icon, active.background!)).toBeGreaterThanOrEqual(3);
  await act(async () => view.unmount());
});

test('the menu is a second glass surface next to the bar, never on top of it', async () => {
  const view = await render(411, 1, true);
  const surfaces = view.root.findAllByType(GlassSurface);
  expect(surfaces).toHaveLength(2);
  for (const surface of surfaces) expect(surface.findAllByType(GlassSurface, { deep: true })).toHaveLength(1);
  await act(async () => view.unmount());
});
