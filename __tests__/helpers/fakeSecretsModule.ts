import { NativeModules } from 'react-native';

// Fake of SmartFinSecretsModule.kt with the same JS contract: get resolves a string or null
// (null also when the native side could not decrypt and removed the entry), has resolves a boolean.
// Real Keystore encryption and decryption failures need a device.
export function installFakeSecretsModule(initialKey?: string) {
  let stored: string | undefined = initialKey;
  const module = {
    saveGeminiApiKey: jest.fn(async (value: string) => { stored = value; }),
    hasGeminiApiKey: jest.fn(async () => stored !== undefined),
    getGeminiApiKey: jest.fn(async (): Promise<string | null> => stored ?? null),
    clearGeminiApiKey: jest.fn(async () => { stored = undefined; }),
  };
  (NativeModules as Record<string, unknown>).SmartFinSecrets = module;
  return {
    module,
    stored: () => stored,
    uninstall: () => { delete (NativeModules as Record<string, unknown>).SmartFinSecrets; },
  };
}
