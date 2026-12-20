// Phase 3 · 3.4B (D-G3 = A): the Gemini key field in Ajustes → «Asistente de IA».
// Render only (react-test-renderer); fake SmartFinSecrets module with the native JS contract
// (helpers/fakeSecretsModule.ts). Real Keystore, keyboard and screen readers are checked on a device.
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
import React from 'react';
import { Text, TextInput } from 'react-native';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { AiAssistantSection } from '../src/modules/settings/ui/components/AiAssistantSection';
import { GEMINI_API_KEY_INVALID_MESSAGE } from '../src/native/geminiApiKey';
import { installFakeSecretsModule } from './helpers/fakeSecretsModule';

const SENTINEL = 'AIzaSENTINEL-3.4B-key';
const palette = { background: '#000', border: '#111', card: '#222', cardStrong: '#333', danger: '#f00', dangerSoft: '#f00', inverseText: '#fff',
  muted: '#999', primary: '#00f', primarySoft: '#00f', secondary: '#0f0', secondarySoft: '#0f0', tertiary: '#0ff', tertiarySoft: '#0ff', text: '#fff' };

let secrets: ReturnType<typeof installFakeSecretsModule>;
afterEach(() => secrets.uninstall());

async function renderSection(storedKey?: string, disabled = false, statusFails = false) {
  secrets = installFakeSecretsModule(storedKey);
  if (statusFails) secrets.module.hasGeminiApiKey.mockRejectedValueOnce(new Error('keystore unavailable'));
  let view!: ReactTestRenderer;
  const element = (locked: boolean) => (
    <AiAssistantSection aiEnabled disabled={locked} onAiConsentChange={jest.fn(async () => undefined)} palette={palette} />
  );
  await act(async () => { view = create(element(disabled)); });
  const byLabel = (label: string) => view.root.findByProps({ accessibilityLabel: label, accessibilityRole: 'button' });
  return {
    field: () => view.root.findByType(TextInput),
    type: async (value: string) => act(async () => view.root.findByType(TextInput).props.onChangeText(value)),
    press: async (label: string) => act(async () => { await byLabel(label).props.onPress(); }),
    button: byLabel,
    hasButton: (label: string) => view.root.findAll((node: ReactTestInstance) => node.props.accessibilityLabel === label && node.props.accessibilityRole === 'button').length > 0,
    shown: () => view.root.findAllByType(Text).map(node => [node.props.children].flat().join('')).join(' | '),
    rerender: async (locked: boolean) => act(async () => view.update(element(locked))),
  };
}

// Promoted acceptance (was test.failing in reproductions/geminiKeySettings.repro.tsx).
test('acceptance: a masked «Clave de Gemini» field stores the trimmed key in the Keystore', async () => {
  const s = await renderSection();
  expect(s.field().props).toMatchObject({ accessibilityLabel: 'Clave de Gemini', secureTextEntry: true, autoCorrect: false, importantForAutofill: 'no' });
  await s.type(`  ${SENTINEL}  `);
  await s.press('Guardar clave de Gemini');
  expect(secrets.stored()).toBe(SENTINEL);
});

test('after saving, the key is never shown back: the field empties and the status says it is stored', async () => {
  const s = await renderSection();
  expect(s.shown()).toContain('Sin configurar');
  expect(s.hasButton('Quitar clave de Gemini')).toBe(false);
  await s.type(SENTINEL);
  await s.press('Guardar clave de Gemini');
  expect(s.field().props.value).toBe('');
  expect(s.shown()).toContain('Guardada y cifrada en este dispositivo.');
  expect(s.shown()).toContain('Clave guardada.');
  expect(s.shown()).not.toContain(SENTINEL);
  expect(secrets.module.getGeminiApiKey).not.toHaveBeenCalled();
});

test('a stored key shows its status and can be removed', async () => {
  const s = await renderSection(SENTINEL);
  expect(s.shown()).toContain('Guardada y cifrada en este dispositivo.');
  await s.press('Quitar clave de Gemini');
  expect(secrets.stored()).toBeUndefined();
  expect(s.shown()).toContain('Sin configurar');
  expect(s.shown()).toContain('Clave quitada.');
  expect(s.hasButton('Quitar clave de Gemini')).toBe(false);
});

test('an invalid key is rejected before the Keystore, with a message that does not repeat it', async () => {
  const s = await renderSection();
  expect(s.button('Guardar clave de Gemini').props.accessibilityState).toEqual({ disabled: true });
  await s.type('   ');
  expect(s.button('Guardar clave de Gemini').props.accessibilityState).toEqual({ disabled: true });
  await s.type(`${SENTINEL} extra`);
  await s.press('Guardar clave de Gemini');
  expect(secrets.module.saveGeminiApiKey).not.toHaveBeenCalled();
  expect(s.shown()).toContain(GEMINI_API_KEY_INVALID_MESSAGE);
  expect(s.shown()).not.toContain(SENTINEL);
  expect(s.shown()).toContain('Sin configurar');
});

test('a native failure shows a fixed message without the key and keeps the status unchanged', async () => {
  const s = await renderSection();
  secrets.module.saveGeminiApiKey.mockRejectedValueOnce(new Error(`keystore error near ${SENTINEL}`));
  await s.type(SENTINEL);
  await s.press('Guardar clave de Gemini');
  expect(s.shown()).toContain('No se pudo guardar la clave de Gemini.');
  expect(s.shown()).not.toContain(SENTINEL);
  expect(s.shown()).toContain('Sin configurar');
});

test('a second press while saving does not save twice, and another Ajustes task locks the field', async () => {
  const s = await renderSection();
  let release!: () => void;
  secrets.module.saveGeminiApiKey.mockImplementationOnce(() => new Promise<void>(resolve => { release = resolve; }));
  await s.type(SENTINEL);
  const onPress = s.button('Guardar clave de Gemini').props.onPress;
  await act(async () => { void onPress(); });
  await act(async () => { void onPress(); });
  expect(s.field().props.editable).toBe(false);
  await act(async () => release());
  expect(secrets.module.saveGeminiApiKey).toHaveBeenCalledTimes(1);
  await s.rerender(true);
  await s.type(SENTINEL);
  expect(s.field().props.editable).toBe(false);
  expect(s.button('Guardar clave de Gemini').props.accessibilityState).toEqual({ disabled: true });
});

test('an unreadable Keystore status says so and still offers to remove the key', async () => {
  const s = await renderSection(SENTINEL, false, true);
  expect(s.shown()).toContain('No se pudo comprobar la clave.');
  await s.press('Quitar clave de Gemini');
  expect(secrets.module.clearGeminiApiKey).toHaveBeenCalledTimes(1);
  expect(secrets.stored()).toBeUndefined();
  expect(s.shown()).toContain('Sin configurar');
});

test('a late answer of the initial check never overwrites a save that already confirmed', async () => {
  secrets = installFakeSecretsModule();
  let answer!: (stored: boolean) => void;
  secrets.module.hasGeminiApiKey.mockImplementationOnce(() => new Promise<boolean>(resolve => { answer = resolve; }));
  let view!: ReactTestRenderer;
  await act(async () => { view = create(<AiAssistantSection aiEnabled onAiConsentChange={jest.fn(async () => undefined)} palette={palette} />); });
  const shown = () => view.root.findAllByType(Text).map(node => [node.props.children].flat().join('')).join(' | ');
  expect(shown()).toContain('Comprobando');
  await act(async () => view.root.findByType(TextInput).props.onChangeText(SENTINEL));
  await act(async () => { await view.root.findByProps({ accessibilityLabel: 'Guardar clave de Gemini', accessibilityRole: 'button' }).props.onPress(); });
  await act(async () => answer(false));
  expect(shown()).toContain('Guardada y cifrada en este dispositivo.');
});

test('a failed removal keeps the stored status, shows a fixed message and keeps a key being typed', async () => {
  const s = await renderSection(SENTINEL);
  secrets.module.clearGeminiApiKey.mockRejectedValueOnce(new Error(`keystore error near ${SENTINEL}`));
  await s.type('new-key-in-progress');
  await s.press('Quitar clave de Gemini');
  expect(s.shown()).toContain('No se pudo quitar la clave de Gemini.');
  expect(secrets.stored()).toBe(SENTINEL);
  expect(s.shown()).toContain('Guardada y cifrada en este dispositivo.');
  expect(s.shown()).not.toContain(SENTINEL);
  expect(s.field().props.value).toBe('new-key-in-progress');
  await s.press('Quitar clave de Gemini');
  expect(s.field().props.value).toBe('new-key-in-progress');
});

test('a failed save keeps the typed key for a retry', async () => {
  const s = await renderSection();
  secrets.module.saveGeminiApiKey.mockRejectedValueOnce(new Error('keystore busy'));
  await s.type(SENTINEL);
  await s.press('Guardar clave de Gemini');
  expect(s.field().props.value).toBe(SENTINEL);
  await s.press('Guardar clave de Gemini');
  expect(secrets.stored()).toBe(SENTINEL);
  expect(s.field().props.value).toBe('');
});

test('without the native module the field explains that secure storage is unavailable', async () => {
  const s = await renderSection();
  secrets.uninstall();
  await s.type(SENTINEL);
  await s.press('Guardar clave de Gemini');
  expect(s.shown()).toContain('El almacén seguro no está disponible en este dispositivo.');
  expect(s.shown()).not.toContain(SENTINEL);
});
