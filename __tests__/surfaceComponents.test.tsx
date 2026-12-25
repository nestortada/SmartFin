// Phase 4, stage 4.4B3: BottomSheet, GlassSurface and useReduceMotion. Real components with react-test-renderer: the real
// keyboard, the back button and the pixels of the glass are only checked on a device.
import React from 'react';
import { AccessibilityInfo, Modal, ScrollView, StyleSheet, Text, View } from 'react-native';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { BottomSheet, GlassSurface } from '../src/shared/components';
import { colors } from '../src/shared/theme';
import { contrastRatio } from './helpers/contrast';

jest.mock('react-native-vector-icons/MaterialIcons', () => 'MaterialIcon');

const THEMES = ['light', 'dark'] as const;
const styleOf = (node: ReactTestInstance) => StyleSheet.flatten(node.props.style) ?? {};
const isInside = (node: ReactTestInstance, ancestor: ReactTestInstance) => {
  for (let at: ReactTestInstance | null = node; at; at = at.parent) if (at === ancestor) return true;
  return false;
};

/** Every control of the tree, by its host view. */
const controls = (view: ReactTestRenderer) =>
  view.root.findAll(node => typeof node.type === 'string' && node.props.accessibilityRole === 'button');
const closeButton = (view: ReactTestRenderer) =>
  view.root.findAll(node => node.props.accessibilityLabel === 'Cerrar' && typeof node.props.onPress === 'function')[0]!;

async function render(element: React.ReactElement): Promise<ReactTestRenderer> {
  let view!: ReactTestRenderer;
  await act(async () => { view = create(element); });
  return view;
}
const sheet = (props: Partial<React.ComponentProps<typeof BottomSheet>> = {}) => (
  <BottomSheet colorScheme="light" footer={<Text>Guardar</Text>} onClose={jest.fn()} title="Pago" visible {...props}>
    <Text>Contenido</Text>
  </BottomSheet>
);

let reduced: jest.SpyInstance;
let listen: jest.SpyInstance;
const remove = jest.fn();
beforeEach(() => {
  remove.mockClear();
  reduced = jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
  listen = jest.spyOn(AccessibilityInfo, 'addEventListener').mockReturnValue({ remove } as never);
  listen.mockClear();
});

describe('BottomSheet', () => {
  test('back and «Cerrar» close it; while busy neither does', async () => {
    const onClose = jest.fn();
    const view = await render(sheet({ onClose }));
    await act(async () => { view.root.findByType(Modal).props.onRequestClose(); });
    expect(onClose).toHaveBeenCalledTimes(1);
    await act(async () => { closeButton(view).props.onPress(); });
    expect(onClose).toHaveBeenCalledTimes(2);

    await act(async () => { view.update(sheet({ onClose, busy: true })); });
    await act(async () => { view.root.findByType(Modal).props.onRequestClose(); closeButton(view).props.onPress(); });
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(closeButton(view).props).toMatchObject({ disabled: true, accessibilityRole: 'button', accessibilityState: { disabled: true } });
    expect(view.root.findByType('MaterialIcon' as never).props.color).toBe(colors.light.outlineVariant);
    // Nothing else answers a tap, with or without a role: neither does the scrim.
    const touchable = view.root.findAll(node => typeof node.type === 'string' && (node.props.onClick || node.props.onResponderRelease));
    expect(touchable).toEqual(controls(view));
    expect(touchable).toHaveLength(1);
  });

  test('the content scrolls and the action stays outside the scroll, in a sheet that can shrink above the keyboard', async () => {
    const view = await render(sheet());
    const scroll = view.root.findByType(ScrollView);
    const text = (value: string) => view.root.findAllByType(Text).find(node => node.props.children === value)!;
    expect(isInside(text('Contenido'), scroll)).toBe(true);
    expect(isInside(text('Guardar'), scroll)).toBe(false);
    expect(scroll.props.keyboardShouldPersistTaps).toBe('handled');
    expect(styleOf(scroll)).toMatchObject({ flexGrow: 0, flexShrink: 1 });
    // With `statusBarTranslucent` the window of the Modal would no longer make room for the keyboard.
    expect(view.root.findByType(Modal).props.statusBarTranslucent).toBeUndefined();
    const panel = view.root.findAllByType(View).find(node => node.props.accessibilityViewIsModal)!;
    expect(styleOf(panel).height).toBeUndefined();
    expect(styleOf(panel).maxHeight).toBe('92%');
  });

  test('hidden, it renders nothing', async () => {
    const view = await render(sheet({ visible: false }));
    expect(view.root.findAllByType(ScrollView)).toHaveLength(0);
  });

  test('it opens once, with the animation the system asks for, and keeps it while open', async () => {
    // Every animation a visible Modal was rendered with: a second one would close and open the dialog.
    const shown = (view: ReactTestRenderer) => {
      const { animationType, visible } = view.root.findByType(Modal).props;
      return visible ? animationType : undefined;
    };
    let answer!: (enabled: boolean) => void;
    reduced.mockReturnValue(new Promise<boolean>(resolve => { answer = resolve; }));
    const view = await render(sheet());
    expect(shown(view)).toBeUndefined();
    await act(async () => { answer(false); });
    expect(shown(view)).toBe('slide');
    const [event, listener] = listen.mock.calls.at(-1)!;
    expect(event).toBe('reduceMotionChanged');
    await act(async () => { listener(true); });
    expect(shown(view)).toBe('slide');
    await act(async () => { view.update(sheet({ visible: false })); });
    await act(async () => { view.update(sheet()); });
    expect(shown(view)).toBe('none');
    await act(async () => view.unmount());
    expect(remove).toHaveBeenCalledTimes(1);

    reduced.mockResolvedValue(true);
    expect(shown(await render(sheet()))).toBe('none');
    reduced.mockRejectedValue(new Error('synthetic'));
    expect(shown(await render(sheet()))).toBe('slide');
  });

  test('a change that arrives before the first answer wins', async () => {
    let answer!: (enabled: boolean) => void;
    reduced.mockReturnValue(new Promise<boolean>(resolve => { answer = resolve; }));
    const view = await render(sheet({ visible: false }));
    await act(async () => { listen.mock.calls.at(-1)![1](true); });
    await act(async () => { answer(false); });
    await act(async () => { view.update(sheet()); });
    expect(view.root.findByType(Modal).props).toMatchObject({ animationType: 'none', visible: true });
  });

  test.each(THEMES)('%s: opaque, readable, and closes with a 48 dp target', async colorScheme => {
    const theme = colors[colorScheme];
    const view = await render(sheet({ colorScheme }));
    const panel = view.root.findAllByType(View).find(node => node.props.accessibilityViewIsModal)!;
    const background = styleOf(panel).backgroundColor as string;
    expect(background).toBe(theme.surfaceContainer);
    expect(background).toMatch(/^#[0-9a-f]{6}$/);
    const title = view.root.findAllByType(Text).find(node => node.props.accessibilityRole === 'header')!;
    expect(contrastRatio(styleOf(title).color as string, background)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(view.root.findByType('MaterialIcon' as never).props.color, background)).toBeGreaterThanOrEqual(3);
    expect(styleOf(controls(view)[0]!)).toMatchObject({ minHeight: 48, minWidth: 48 });
  });
});

describe.each(THEMES)('GlassSurface %s', colorScheme => {
  const theme = colors[colorScheme];
  const surface = async (opaque: boolean, style?: object) =>
    styleOf((await render(
      <GlassSurface colorScheme={colorScheme} opaque={opaque} style={style}><Text>Inicio</Text></GlassSurface>,
    )).root.findByType(View));

  test('is the translucent tint, or an opaque surface on request; its labels read on both', async () => {
    expect(await surface(false)).toMatchObject({ backgroundColor: theme.glass, borderColor: theme.glassOutline });
    const opaque = await surface(true);
    expect(opaque).toMatchObject({ backgroundColor: theme.surfaceContainer, borderColor: theme.outlineVariant });
    expect(opaque.backgroundColor).toMatch(/^#[0-9a-f]{6}$/);
    for (const label of [theme.primary, theme.onSurface]) {
      expect(contrastRatio(label, opaque.backgroundColor as string)).toBeGreaterThanOrEqual(4.5);
      for (const backdrop of ['#000000', '#ffffff']) {
        expect(contrastRatio(label, theme.glass, backdrop)).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  test('the style places it but does not change the material', async () => {
    expect(await surface(true, { backgroundColor: 'transparent', borderRadius: 28, bottom: 8, elevation: 6, opacity: 0.3 }))
      .toMatchObject({ backgroundColor: theme.surfaceContainer, borderRadius: 28, bottom: 8, elevation: 0, opacity: 1 });
  });
});
