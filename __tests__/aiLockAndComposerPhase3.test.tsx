// Phase 3, risks 32, 39 and 47 of docs/cierre-fase3.md: the first two found on the API 35 emulator, 47 on a phone (docs/validacion-fase3-6).
// Mocked native recognizer (never a device); Jest has no layout engine, so risk 39 is pinned by style only.
// The lock is passed as a prop: AppNavigator, which owns it, is not rendered here.
jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
jest.mock('rn-speech-recognition', () => {
  const listeners: Record<string, (event?: unknown) => void> = {};
  return {
    listeners,
    RNSpeechRecognitionModule: {
      abort: jest.fn(),
      isRecognitionAvailable: jest.fn(() => true),
      requestPermissionsAsync: jest.fn(async () => ({ granted: true })),
      start: jest.fn(),
      stop: jest.fn(),
    },
    useSpeechRecognitionEvent: (name: string, listener: (event?: unknown) => void) => { listeners[name] = listener; },
  };
});
import React from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet, TextInput } from 'react-native';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { financialIntegrityFixture } from './helpers/financialIntegrityFixture';
import { installFakeSecretsModule } from './helpers/fakeSecretsModule';
import { AiAssistantScreen } from '../src/modules/transactions/ui/AiAssistantScreen';

jest.setTimeout(30000); // the first cold render of the screen can take over 5 s

const { listeners, RNSpeechRecognitionModule: speech } = jest.requireMock('rn-speech-recognition') as {
  listeners: Record<string, (event?: unknown) => void>;
  RNSpeechRecognitionModule: Record<'abort' | 'requestPermissionsAsync' | 'start', jest.Mock>;
};
let secrets: ReturnType<typeof installFakeSecretsModule>;
beforeEach(() => { secrets = installFakeSecretsModule('test-key'); speech.abort.mockClear(); speech.start.mockClear(); });
afterEach(() => secrets.uninstall());

async function openScreen() {
  const f = await financialIntegrityFixture({ managed: true });
  const screen = (accessLocked: boolean) => (
    <AiAssistantScreen accessLocked={accessLocked} activeTheme="dark" aiEnabled database={f.database}
      onAiConsentChange={jest.fn(async () => undefined)} onBack={jest.fn()} onCommitted={jest.fn()} />
  );
  let view!: ReactTestRenderer;
  await act(async () => { view = create(screen(false)); });
  return {
    view,
    close: async () => { await act(async () => view.unmount()); f.native.close(); },
    render: (locked: boolean) => view.update(screen(locked)),
    setLocked: (locked: boolean) => act(async () => { view.update(screen(locked)); }),
    tapMicrophone: () => act(async () => { view.root.findByProps({ accessibilityLabel: 'Iniciar dictado' }).props.onPress(); }),
  };
}

describe('risk 32: dictation never runs behind the access lock', () => {
  test('acceptance: a permission granted once the app is locked does not start it, nor does unlocking', async () => {
    let grant!: (value: { granted: boolean }) => void;
    speech.requestPermissionsAsync.mockImplementationOnce(() => new Promise(resolve => { grant = resolve; }));
    const s = await openScreen();
    try {
      await s.tapMicrophone();
      await s.setLocked(true);
      await act(async () => { grant({ granted: true }); });
      await s.setLocked(false);
      expect(speech.start).not.toHaveBeenCalled();
      // Control: once unlocked, a new tap does dictate.
      await s.tapMicrophone();
      expect(speech.start).toHaveBeenCalledTimes(1);
    } finally { await s.close(); }
  });

  // Seen on the emulator in 2 of 5 runs: Android reports 'active' and then the permission, before React renders the lock.
  test('acceptance: a permission that arrives after the lock is requested but before it renders does not start it', async () => {
    let grant!: (value: { granted: boolean }) => void;
    speech.requestPermissionsAsync.mockImplementationOnce(() => new Promise(resolve => { grant = resolve; }));
    const s = await openScreen();
    try {
      await s.tapMicrophone();
      await act(async () => { s.render(true); grant({ granted: true }); });
      expect(speech.start).not.toHaveBeenCalled();
      await s.setLocked(false);
      expect(speech.start).not.toHaveBeenCalled();
      // Control: once unlocked, a new tap does dictate.
      await s.tapMicrophone();
      expect(speech.start).toHaveBeenCalledTimes(1);
    } finally { await s.close(); }
  });

  test('acceptance: locking right after the start aborts it, also if the recognizer reports the start later', async () => {
    const s = await openScreen();
    try {
      await s.tapMicrophone();
      expect(speech.start).toHaveBeenCalledTimes(1);
      expect(speech.abort).not.toHaveBeenCalled();
      await s.setLocked(true);
      expect(speech.abort).toHaveBeenCalledTimes(1);
      await act(async () => { listeners.start!(); });
      expect(speech.abort).toHaveBeenCalledTimes(2);
    } finally { await s.close(); }
  });

  test('acceptance: a transcript already on its way does not reach the field once locked', async () => {
    const s = await openScreen();
    const say = (transcript: string) => act(async () => { listeners.result!({ results: [{ transcript }] }); });
    const field = () => s.view.root.findByType(TextInput).props.value;
    try {
      await say('antes del bloqueo');
      expect(field()).toBe('antes del bloqueo');
      await s.setLocked(true);
      await say('detras del bloqueo');
      expect(field()).toBe('antes del bloqueo');
    } finally { await s.close(); }
  });
});

test('acceptance: risk 39, the composer takes its own space instead of covering the scrolled content', async () => {
  const s = await openScreen();
  try {
    let node: ReactTestInstance | null = s.view.root.findByType(TextInput);
    const positions: unknown[] = [];
    while (node) { positions.push(StyleSheet.flatten(node.props.style)?.position); node = node.parent; }
    expect(positions).not.toContain('absolute');
  } finally { await s.close(); }
});

// MainActivity makes room for the keyboard on Android; the real layout is only checked on a phone.
test.each([['android', undefined], ['ios', 'padding']] as const)('acceptance: risk 47, on %s KeyboardAvoidingView uses behavior %s', async (os, behavior) => {
  const platform = jest.replaceProperty(Platform, 'OS', os);
  try {
    const s = await openScreen();
    try {
      expect(s.view.root.findByType(KeyboardAvoidingView).props.behavior).toBe(behavior);
    } finally { await s.close(); }
  } finally { platform.restore(); }
});
