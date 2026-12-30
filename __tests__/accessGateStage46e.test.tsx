// Stage 4.6E, PR 6 (docs/fase-4/PLAN.md): defects of the access gate, each one seen in red against d17d143a.
// Real component with a fake Keystore and fingerprint, never Android. What must not change is in accessGateKept46e.
import React from 'react';
import { AccessibilityInfo, AppState, ScrollView, Text, TextInput } from 'react-native';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { AppAccessGate, type SecurityService } from '../src/modules/security';
import { DEFAULT_SETTINGS } from '../src/modules/settings';

jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));

const textOf = (node: ReactTestInstance) => [node.props.children].flat(9).join('');

let view: ReactTestRenderer;
// The gate asks for the fingerprint by itself after 350 ms: on a slow machine it would land in the middle of a case.
beforeEach(() => { jest.useFakeTimers(); });
afterEach(async () => {
  await act(async () => view.unmount());
  jest.useRealTimers();
});

async function openGate(biometricsEnabled = false) {
  const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
  announce.mockClear();
  const listeners = jest.mocked(AppState.addEventListener); // the React Native preset already fakes it
  listeners.mockClear();
  const verify = jest.fn(async (_secret: string) => false);
  const fingerprint = jest.fn(async () => false);
  const securityService = { authenticateBiometrics: fingerprint, verifyLocalCredential: verify } as unknown as SecurityService;
  const onUnlocked = jest.fn();
  const element = (isVisible: boolean) => (
    <AppAccessGate
      colorScheme="dark"
      isVisible={isVisible}
      onUnlocked={onUnlocked}
      securityService={securityService}
      settings={{ ...DEFAULT_SETTINGS, biometricsEnabled, localCredentialEnabled: true }}
    />
  );
  await act(async () => { view = create(element(true)); });
  const input = () => view.root.findByType(TextInput);
  const button = (label: string) => view.root.findAll(node => typeof node.props.onPress === 'function'
    && (node.props.accessibilityLabel === label || node.findAllByType(Text).some(item => textOf(item) === label)))[0]!;
  return {
    announce, button, fingerprint, input, onUnlocked, verify,
    type: (pin: string) => act(async () => { input().props.onChangeText(pin); }),
    tap: (label: string) => act(async () => { button(label).props.onPress(); }),
    show: (isVisible: boolean) => act(async () => { view.update(element(isVisible)); }),
    background: () => act(async () => {
      listeners.mock.calls.filter(([event]) => event === 'change').forEach(([, listener]) => listener('background'));
    }),
  };
}

test('after unlocking with the PIN in view, the next lock hides it again', async () => {
  const s = await openGate();
  s.verify.mockResolvedValue(true);
  await s.tap('Ver PIN');
  await s.type('4826');
  await s.tap('Entrar con PIN');
  expect(s.onUnlocked).toHaveBeenCalledTimes(1);
  await s.show(false);
  await s.show(true);
  expect(s.input().props).toMatchObject({ secureTextEntry: true, value: '' });
});

test('leaving the app with a half-typed PIN clears it, hides it and removes the old error', async () => {
  const s = await openGate();
  await s.type('1111');
  await s.tap('Entrar con PIN');
  await s.tap('Ver PIN');
  await s.type('48');
  await s.background();
  expect(s.input().props).toMatchObject({ secureTextEntry: true, value: '' });
  expect(view.root.findAllByType(Text).map(textOf)).not.toContain('PIN incorrecto.');
});

test('two taps, or the keyboard and the button, check the PIN once; after the answer it can be tried again', async () => {
  const s = await openGate();
  let answer!: (valid: boolean) => void;
  s.verify.mockImplementationOnce(() => new Promise(resolve => { answer = resolve; }));
  await s.type('1111');
  await act(async () => {
    const { onPress } = s.button('Entrar con PIN').props;
    onPress();
    onPress();
    s.input().props.onSubmitEditing();
  });
  expect(s.verify).toHaveBeenCalledTimes(1);
  await act(async () => { answer(false); });
  s.verify.mockResolvedValueOnce(true);
  await s.tap('Entrar con PIN');
  expect(s.verify).toHaveBeenCalledTimes(2);
  expect(s.onUnlocked).toHaveBeenCalledTimes(1);
});

test.each(['Entrar con PIN', 'Usar huella'])('while «%s» waits for its answer, the button says so and the old error is gone', async label => {
  const s = await openGate(true);
  await s.type('1111');
  await s.tap('Entrar con PIN');
  const pending = new Promise<boolean>(() => undefined);
  s.verify.mockReturnValueOnce(pending);
  s.fingerprint.mockReturnValueOnce(pending);
  await s.tap(label);
  expect(view.root.findAllByType(Text).map(textOf)).not.toContain('PIN incorrecto.');
  expect(view.root.findAll(node => node.props.accessibilityLabel === label && node.props.accessibilityState?.busy === true).length)
    .toBeGreaterThan(0);
});

test('TalkBack hears every failed attempt, also when the message is the same', async () => {
  const s = await openGate();
  await s.type('1111');
  await s.tap('Entrar con PIN');
  await s.tap('Entrar con PIN');
  s.verify.mockRejectedValueOnce(new Error('No se pudo verificar la credencial local.'));
  await s.tap('Entrar con PIN');
  expect(s.announce.mock.calls.flat()).toEqual([
    'PIN incorrecto.', 'PIN incorrecto.', 'No se pudo verificar la credencial local.',
  ]);
});

test('a fingerprint accepted for an earlier lock does not open a later one', async () => {
  const s = await openGate(true);
  let accept!: (valid: boolean) => void;
  s.fingerprint.mockImplementationOnce(() => new Promise(resolve => { accept = resolve; }));
  await s.tap('Usar huella');
  s.verify.mockResolvedValue(true);
  await s.type('4826');
  await s.tap('Entrar con PIN');
  await s.show(false);
  await s.show(true);
  await act(async () => { accept(true); });
  expect(s.onUnlocked).toHaveBeenCalledTimes(1);
});

test.each([
  ['Usar huella', 'No se pudo abrir o validar la huella.', ['Usar huella', 'ERROR', 'Ver PIN', 'Entrar con PIN']],
  ['Entrar con PIN', 'PIN incorrecto.', ['Usar huella', 'Ver PIN', 'ERROR', 'Entrar con PIN']],
])('the error of «%s» is next to its own control', async (label, message, order) => {
  const s = await openGate(true);
  await s.type('1111');
  await s.tap(label);
  const texts = view.root.findAllByType(Text).map(textOf).map(text => (text === message ? 'ERROR' : text));
  expect(texts.filter(text => order.includes(text))).toEqual(order);
});

// Structure only: Node measures no layout, so large text and the real keyboard need a device.
test('every control is inside a scroll that lets taps through with the keyboard open', async () => {
  await openGate(true);
  const scroll = view.root.findByType(ScrollView);
  expect(scroll.props.keyboardShouldPersistTaps).toBe('handled');
  expect(scroll.findAllByType(TextInput)).toHaveLength(1);
  for (const label of ['Usar huella', 'Ver PIN', 'Entrar con PIN']) {
    expect(scroll.findAll(node => node.props.accessibilityLabel === label && node.props.accessibilityRole === 'button').length)
      .toBeGreaterThan(0);
  }
});
