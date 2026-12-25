// Phase 4, stage 4.4B1: Icon, Card, Button, EmptyState and ErrorState of src/shared/components. Real components with
// react-test-renderer: it proves the tree (roles, states, colours, declared sizes), not pixels.
import React from 'react';
import { AccessibilityInfo, ActivityIndicator, StyleSheet, Text } from 'react-native';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { Button, Card, EmptyState, ErrorState, Icon } from '../src/shared/components';
import { colors, type ColorTokens } from '../src/shared/theme';
import { contrastRatio } from './helpers/contrast';

jest.mock('react-native-vector-icons/MaterialIcons', () => 'MaterialIcon');

const THEMES = ['light', 'dark'] as const;
const VARIANTS = ['primary', 'secondary', 'text'] as const;

async function render(element: React.ReactElement): Promise<ReactTestRenderer> {
  let view!: ReactTestRenderer;
  await act(async () => { view = create(element); });
  return view;
}
/** The host view of the only button in the tree. */
const hostButton = (view: ReactTestRenderer) =>
  view.root.find(node => typeof node.type === 'string' && node.props.accessibilityRole === 'button');
const pressable = (view: ReactTestRenderer) =>
  view.root.find(node => typeof node.type !== 'string' && node.props.accessibilityRole === 'button' && typeof node.props.style === 'function');
const styleOf = (node: ReactTestInstance) => StyleSheet.flatten(node.props.style) ?? {};
const text = (view: ReactTestRenderer, value: string) => view.root.findAllByType(Text).find(node => node.props.children === value)!;

describe.each(THEMES)('%s', colorScheme => {
  const theme = colors[colorScheme];

  test.each(VARIANTS.flatMap(variant => [false, true].flatMap(disabled =>
    [false, true].map(pressed => ({ variant, disabled, pressed })))))(
    'Button $variant, disabled $disabled, pressed $pressed: text of 4.5:1 and 48 dp',
    async ({ variant, disabled, pressed }) => {
      const view = await render(
        <Button colorScheme={colorScheme} disabled={disabled} icon="add" label="Guardar" onPress={jest.fn()} variant={variant} />,
      );
      const style = StyleSheet.flatten(pressable(view).props.style({ pressed }));
      const color = styleOf(text(view, 'Guardar')).color as string;
      // The text variant has no background of its own: it sits on any of the opaque surfaces.
      const behind = style.backgroundColor ? [style.backgroundColor as string] : [theme.surface, theme.surfaceContainer];
      for (const surface of behind) expect(contrastRatio(color, surface)).toBeGreaterThanOrEqual(4.5);
      expect(style.minHeight).toBeGreaterThanOrEqual(48);
      expect(style.minWidth).toBeGreaterThanOrEqual(48);
      expect(style.height).toBeUndefined();
      expect(view.root.findByType('MaterialIcon' as never).props.color).toBe(color);
      if (disabled) expect([style.backgroundColor, color]).toEqual([theme.surfaceContainerHigh, theme.onSurfaceVariant]);
      else expect(color).not.toBe(theme.onSurfaceVariant);
    },
  );

  test.each([
    ['neutral', 'surfaceContainer'], ['primary', 'primaryContainer'], ['debt', 'debtContainer'],
  ] as [React.ComponentProps<typeof Card>['tone'], keyof ColorTokens][])('Card %s is opaque, on %s', async (tone, role) => {
    const view = await render(<Card colorScheme={colorScheme} tone={tone}><Text>x</Text></Card>);
    const host = view.root.find(node => typeof node.type === 'string' && Boolean(styleOf(node).backgroundColor));
    expect(styleOf(host).backgroundColor).toBe(theme[role]);
    expect(theme[role]).toMatch(/^#[0-9a-f]{6}$/);
  });

  test('EmptyState and ErrorState: every text and icon reads on the app surfaces', async () => {
    for (const element of [
      <EmptyState actionLabel="Agregar" colorScheme={colorScheme} message="Mensaje" onAction={jest.fn()} title="Vacío" />,
      <ErrorState colorScheme={colorScheme} message="Mensaje" title="Error" />,
    ]) {
      const view = await render(element);
      const colorsUsed = [
        styleOf(text(view, 'Mensaje')).color,
        styleOf(text(view, view.root.props.title)).color,
        view.root.findByType('MaterialIcon' as never).props.color,
      ];
      for (const color of colorsUsed) {
        for (const surface of [theme.surface, theme.surfaceContainer]) {
          expect(contrastRatio(color as string, surface)).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
  });
});

describe('Icon', () => {
  test('is hidden from TalkBack unless it has a label', async () => {
    const decorative = (await render(<Icon colorScheme="light" name="add" />)).root.findByType('MaterialIcon' as never);
    expect(decorative.props).toMatchObject({ accessible: false, importantForAccessibility: 'no-hide-descendants', size: 24 });
    const labelled = (await render(<Icon colorScheme="light" label="Pagada" name="check" size="small" />)).root.findByType('MaterialIcon' as never);
    expect(labelled.props).toMatchObject({
      accessible: true, accessibilityLabel: 'Pagada', accessibilityRole: 'image', importantForAccessibility: 'yes', size: 20,
    });
  });
});

describe('Button', () => {
  function deferred() {
    let resolve!: () => void;
    let reject!: (error: Error) => void;
    const promise = new Promise<void>((yes, no) => { resolve = yes; reject = no; });
    return { promise, resolve, reject };
  }

  test('two taps before any render send once, and it stays blocked and busy until the operation ends', async () => {
    const operation = deferred();
    const onPress = jest.fn(() => operation.promise);
    const view = await render(<Button colorScheme="light" icon="add" label="Guardar" onPress={onPress} />);
    const { onPress: tap } = pressable(view).props;
    await act(async () => { tap(); tap(); });
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(hostButton(view).props.accessibilityState).toMatchObject({ busy: true, disabled: true });
    expect(view.root.findAllByType(ActivityIndicator)).toHaveLength(1);
    expect(hostButton(view).props.accessibilityLabel).toBe('Guardar');
    await act(async () => { pressable(view).props.onPress(); });
    expect(onPress).toHaveBeenCalledTimes(1);

    await act(async () => { operation.resolve(); });
    expect(hostButton(view).props.accessibilityState).toMatchObject({ busy: false, disabled: false });
    await act(async () => { pressable(view).props.onPress(); });
    expect(onPress).toHaveBeenCalledTimes(2);
  });

  test('a failed operation releases the button and its error is not hidden', async () => {
    const operation = deferred();
    const view = await render(<Button colorScheme="light" label="Guardar" onPress={() => operation.promise} />);
    let outcome!: Promise<unknown>;
    await act(async () => { outcome = pressable(view).props.onPress().catch((error: Error) => error.message); });
    await act(async () => { operation.reject(new Error('synthetic')); });
    expect(await outcome).toBe('synthetic');
    expect(hostButton(view).props.accessibilityState).toMatchObject({ busy: false, disabled: false });
  });

  test('`busy` and `disabled` block it; only `busy` shows progress', async () => {
    const onPress = jest.fn();
    for (const props of [{ busy: true }, { disabled: true }]) {
      const view = await render(<Button colorScheme="dark" label="Pagar" onPress={onPress} {...props} />);
      await act(async () => { pressable(view).props.onPress(); });
      expect(pressable(view).props.disabled).toBe(true);
      expect(hostButton(view).props.accessibilityState).toMatchObject({ busy: 'busy' in props, disabled: true });
      expect(view.root.findAllByType(ActivityIndicator)).toHaveLength('busy' in props ? 1 : 0);
    }
    expect(onPress).not.toHaveBeenCalled();
  });

  test('in progress keeps the colours of the variant, also while disabled', async () => {
    const view = await render(<Button busy colorScheme="light" disabled label="Pagar" onPress={jest.fn()} />);
    expect(styleOf(hostButton(view)).backgroundColor).toBe(colors.light.primary);
    expect(styleOf(text(view, 'Pagar')).color).toBe(colors.light.onPrimary);
  });

  test('an action without a promise is not left blocked', async () => {
    const onPress = jest.fn();
    const view = await render(<Button colorScheme="dark" label="Ver" onPress={onPress} />);
    await act(async () => { pressable(view).props.onPress(); });
    await act(async () => { pressable(view).props.onPress(); });
    expect(onPress).toHaveBeenCalledTimes(2);
  });
});

describe('states', () => {
  test('EmptyState offers its action; without one there is no button', async () => {
    const onAction = jest.fn();
    const view = await render(<EmptyState actionLabel="Agregar" colorScheme="light" message="m" onAction={onAction} title="t" />);
    await act(async () => { pressable(view).props.onPress(); });
    expect(onAction).toHaveBeenCalledTimes(1);
    const plain = await render(<EmptyState colorScheme="light" message="m" title="t" />);
    expect(plain.root.findAllByType(Button)).toHaveLength(0);
  });

  test('ErrorState announces its message when it appears and when it changes, and offers to retry only when the screen allows it', async () => {
    // The preset already mocks it, with the calls of the tests above.
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockClear();
    const onRetry = jest.fn();
    const view = await render(<ErrorState colorScheme="light" message="No se guardó nada." onRetry={onRetry} />);
    await act(async () => { pressable(view).props.onPress(); });
    expect(onRetry).toHaveBeenCalledTimes(1);
    const unknown = await render(<ErrorState colorScheme="light" message="m" />);
    expect(unknown.root.findAllByType(Button)).toHaveLength(0);
    await act(async () => { unknown.update(<ErrorState colorScheme="light" message="otro" />); });
    expect(announce.mock.calls).toEqual([['No se guardó nada.'], ['m'], ['otro']]);
  });
});
