// Phase 3 · 3.3B (D-G1, D-G5; security finding H2): with no consent stored, «Hablar con IA» starts the microphone and
// shows a passive notice that claims «Nunca se envían saldos». Real SQLite in Node; mocked native recognizer.
jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));
jest.mock('react-native-config', () => ({ GEMINI_API_KEY: 'test-key' }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
jest.mock('rn-speech-recognition', () => ({
  RNSpeechRecognitionModule: {
    isRecognitionAvailable: jest.fn(() => true),
    requestPermissionsAsync: jest.fn(async () => ({ granted: true })),
    start: jest.fn(),
    stop: jest.fn(),
  },
  useSpeechRecognitionEvent: jest.fn(),
}));
import React from 'react';
import { Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { financialIntegrityFixture } from '../helpers/financialIntegrityFixture';
import { AiAssistantScreen } from '../../src/modules/transactions/ui/AiAssistantScreen';

const { RNSpeechRecognitionModule: speech } = jest.requireMock('rn-speech-recognition') as { RNSpeechRecognitionModule: { start: jest.Mock } };

async function screenWithoutConsent() {
  speech.start.mockClear();
  const f = await financialIntegrityFixture({ managed: true });
  let view!: ReactTestRenderer;
  await act(async () => { view = create(<AiAssistantScreen activeTheme="dark" database={f.database} onBack={jest.fn()} onCommitted={jest.fn()} />); });
  try {
    const shown = view.root.findAllByType(Text).map(node => [node.props.children].flat().join('')).join('\n');
    await act(async () => { await view.root.findByProps({ accessibilityLabel: 'Iniciar dictado' }).props.onPress(); });
    return { claimsNoBalances: shown.includes('Nunca se envían saldos'), micStarted: speech.start.mock.calls.length > 0 };
  } finally { await act(async () => view.unmount()); f.native.close(); }
}

test('characterization: without consent the microphone starts and the notice claims balances are never sent', async () => {
  expect(await screenWithoutConsent()).toEqual({ claimsNoBalances: true, micStarted: true });
});

test.failing('acceptance: without consent the microphone does not start and the false claim is gone', async () => {
  expect(await screenWithoutConsent()).toEqual({ claimsNoBalances: false, micStarted: false });
});
