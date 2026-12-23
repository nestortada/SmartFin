import { NativeModules } from 'react-native';

// D-G3 (fase 3): the user's Gemini key lives in the Android Keystore (SmartFinSecretsModule.kt).
// Native answers are validated as unknown; errors are fixed texts and never carry the key.
export const GEMINI_API_KEY_MAX_LENGTH = 256;
export const GEMINI_API_KEY_INVALID_MESSAGE =
  `La clave de Gemini no puede estar vacía, tener espacios o saltos de línea, ni superar ${GEMINI_API_KEY_MAX_LENGTH} caracteres.`;
const UNAVAILABLE_MESSAGE = 'El almacén seguro no está disponible en este dispositivo.';

/** Trims the key; rejects empty, inner whitespace or line breaks, and over-long values. No prefix is imposed. */
export function normalizeGeminiApiKey(value: string): string {
  const key = value.trim();
  if (!key || /\s/.test(key) || key.length > GEMINI_API_KEY_MAX_LENGTH) throw new Error(GEMINI_API_KEY_INVALID_MESSAGE);
  return key;
}

async function callSecrets(method: string, failure: string, ...args: string[]): Promise<unknown> {
  const module = (NativeModules as Record<string, unknown>).SmartFinSecrets as Record<string, unknown> | undefined;
  const fn = module?.[method];
  if (typeof fn !== 'function') throw new Error(UNAVAILABLE_MESSAGE);
  try {
    return await (fn as (...values: string[]) => Promise<unknown>)(...args);
  } catch {
    throw new Error(failure);
  }
}

export async function saveGeminiApiKey(value: string): Promise<void> {
  await callSecrets('saveGeminiApiKey', 'No se pudo guardar la clave de Gemini.', normalizeGeminiApiKey(value));
}

export async function clearGeminiApiKey(): Promise<void> {
  await callSecrets('clearGeminiApiKey', 'No se pudo quitar la clave de Gemini.');
}

/** Asks natively, so the key itself never reaches JS just to show whether one is stored. */
export async function hasGeminiApiKey(): Promise<boolean> {
  if (!(NativeModules as Record<string, unknown>).SmartFinSecrets) return false;
  return (await callSecrets('hasGeminiApiKey', 'No se pudo leer la clave de Gemini.')) === true;
}

/** The stored key, or undefined when there is none, it is unreadable (removed natively) or the module is absent. */
export async function getGeminiApiKey(): Promise<string | undefined> {
  if (!(NativeModules as Record<string, unknown>).SmartFinSecrets) return undefined;
  const value = await callSecrets('getGeminiApiKey', 'No se pudo leer la clave de Gemini.');
  if (typeof value !== 'string') return undefined;
  try {
    return normalizeGeminiApiKey(value);
  } catch {
    return undefined;
  }
}
