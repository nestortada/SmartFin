// Phase 3 · 3.4B (D-G3 = A): Ajustes → «Asistente de IA» has no way to store the user's Gemini key.
// Render only (react-test-renderer); fake SmartFinSecrets native module, no Keystore, no network.
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
import React from 'react';
import { TextInput } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { AiAssistantSection } from '../../src/modules/settings/ui/components/AiAssistantSection';
import { installFakeSecretsModule } from '../helpers/fakeSecretsModule';

const palette = { background: '#000', border: '#111', card: '#222', cardStrong: '#333', danger: '#f00', dangerSoft: '#f00', inverseText: '#fff',
  muted: '#999', primary: '#00f', primarySoft: '#00f', secondary: '#0f0', secondarySoft: '#0f0', tertiary: '#0ff', tertiarySoft: '#0ff', text: '#fff' };

let secrets: ReturnType<typeof installFakeSecretsModule>;
beforeEach(() => { secrets = installFakeSecretsModule(); });
afterEach(() => secrets.uninstall());

async function renderSection() {
  let view!: ReactTestRenderer;
  await act(async () => { view = create(<AiAssistantSection aiEnabled onAiConsentChange={jest.fn(async () => undefined)} palette={palette} />); });
  return view;
}

test('characterization: the AI section has no text field, so the key cannot be stored from the app', async () => {
  const view = await renderSection();
  expect(view.root.findAllByType(TextInput)).toHaveLength(0);
});

test.failing('acceptance: a masked «Clave de Gemini» field stores the trimmed key in the Keystore', async () => {
  const view = await renderSection();
  const field = view.root.findByProps({ accessibilityLabel: 'Clave de Gemini' });
  expect(field.props.secureTextEntry).toBe(true);
  await act(async () => field.props.onChangeText('  synthetic-key  '));
  await act(async () => { await view.root.findByProps({ accessibilityLabel: 'Guardar clave de Gemini' }).props.onPress(); });
  expect(secrets.stored()).toBe('synthetic-key');
});
