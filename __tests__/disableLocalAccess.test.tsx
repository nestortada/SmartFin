// Turning the access PIN off: the setting is saved first and the key is deleted after it (docs/fase-4/PLAN.md, 4.6E, PIN risk 1).
// Real AppNavigator, Ajustes and access gate on real SQLite in Node; fake Keystore and fingerprint, never Android.
import React from 'react';
import { Modal, Switch, Text, TextInput } from 'react-native';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { financialIntegrityFixture } from './helpers/financialIntegrityFixture';
import { AppNavigator } from '../src/navigation/AppNavigator';
import { authenticateAppAccess, type SecurityService } from '../src/modules/security';
import { createSqliteSettingsRepository, DEFAULT_SETTINGS } from '../src/modules/settings';

let mockDatabase: unknown;
let mockSecurity: jest.Mocked<SecurityService>;

jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
jest.mock('../src/database', () => ({
  ...jest.requireActual('../src/database'),
  openSmartFinDatabase: async () => mockDatabase,
  closeSmartFinDatabase: async () => undefined,
}));
jest.mock('../src/modules/settings/services/financialDeletionLifecycle', () => ({
  ...jest.requireActual('../src/modules/settings/services/financialDeletionLifecycle'),
  recoverFinancialDeletion: async () => ({ status: 'none' }),
}));
jest.mock('../src/modules/security/services/securityService', () => ({ createSecurityService: () => mockSecurity }));
jest.mock('../src/modules/dashboard/ui/DashboardScreen', () => ({ DashboardScreen: 'Dashboard' }));
jest.mock('../src/modules/transactions/ui/AiAssistantScreen', () => ({ AiAssistantScreen: 'Assistant' }));
jest.mock('react-native-toast-message', () => 'Toast');

jest.setTimeout(30000); // the first cold render of the app can take over 5 s

const PIN = '4826';
const textOf = (node: ReactTestInstance) => [node.props.children].flat(9).join('');

async function openApp(biometricsEnabled: boolean) {
  const f = await financialIntegrityFixture({ managed: true });
  const repository = createSqliteSettingsRepository(f.database);
  await repository.saveSettings({ ...DEFAULT_SETTINGS, biometricsEnabled, localCredentialEnabled: true });
  mockDatabase = f.database;
  let key: string | undefined = PIN;
  mockSecurity = {
    authenticateBiometrics: jest.fn(async () => false), // the fingerprint fails, so only the PIN lets in
    clearLocalCredential: jest.fn(async () => { key = undefined; }),
    enableBiometrics: jest.fn(async () => undefined),
    isBiometricsAvailable: jest.fn(async () => true),
    setLocalCredential: jest.fn(async secret => { key = secret; }),
    verifyLocalCredential: jest.fn(async secret => key !== undefined && secret === key),
  };
  let view!: ReactTestRenderer;
  const mount = () => act(async () => { view = create(<AppNavigator />); });
  const unmount = () => act(async () => view.unmount());
  const gate = () => view.root.findAllByType(Modal).find(modal => modal.props.visible && modal.findAllByType(Text).some(node => textOf(node) === 'SmartFin bloqueado'));
  const tap = async (label: string) => {
    let node = view.root.findAll(item => item.props.accessibilityLabel === label || (item.type === Text && textOf(item) === label))[0]!;
    while (!node.props.onPress) node = node.parent!;
    await act(async () => { node.props.onPress(); });
  };
  const unlockWithPin = async () => {
    await act(async () => { gate()!.findByType(TextInput).props.onChangeText(PIN); });
    await tap('Entrar con PIN');
  };
  await mount();
  await unlockWithPin();
  await tap('Más');
  await tap('Ajustes');
  const pinSwitch = () => view.root.findAllByType(Switch)[1]!;
  return {
    f, pinSwitch, repository, tap, unlockWithPin,
    // Booleans: printing a node of a failed expectation prints the whole tree.
    locked: () => gate() !== undefined,
    asksForPin: () => (gate()?.findAllByType(TextInput).length ?? 0) > 0,
    hasKey: () => key !== undefined,
    texts: () => view.root.findAllByType(Text).map(textOf),
    shows: (part: string) => view.root.findAllByType(Text).some(node => textOf(node).includes(part)),
    isDisabled: (label: string) => {
      let node = view.root.findAllByType(Text).find(item => textOf(item) === label)!;
      while (!node.props.onPress) node = node.parent!;
      return !!node.props.disabled;
    },
    turnPinOff: () => act(async () => { pinSwitch().props.onValueChange(false); }),
    restart: async () => { await unmount(); await mount(); },
    close: async () => { await unmount(); f.native.close(); },
  };
}

describe.each([['without fingerprint', false], ['with fingerprint', true]])('turning the PIN off, %s', (_name, biometricsEnabled) => {
  test('if the setting cannot be saved, the current PIN keeps working', async () => {
    const s = await openApp(biometricsEnabled);
    try {
      s.f.native.exec(`CREATE TRIGGER fail_pin_setting BEFORE INSERT ON app_settings WHEN NEW.setting_key = 'localCredentialEnabled'
        BEGIN SELECT RAISE(ABORT, 'fallo al guardar el ajuste'); END;`);
      await s.turnPinOff();
      const failed = s.texts();
      expect(s.pinSwitch().props.value).toBe(true);
      expect(await s.repository.getSettings()).toMatchObject({ biometricsEnabled, localCredentialEnabled: true });
      await s.restart();
      expect(s.locked()).toBe(true);
      await s.unlockWithPin();
      expect(s.locked()).toBe(false);
      expect(failed).toContain('No se pudo completar la acción.');
    } finally { await s.close(); }
  });

  test('if the key cannot be deleted, the PIN is off, the screen says so, and the leftover key asks for nothing', async () => {
    const s = await openApp(biometricsEnabled);
    try {
      mockSecurity.clearLocalCredential.mockRejectedValueOnce(new Error('fallo del almacén'));
      await s.turnPinOff();
      expect(s.hasKey()).toBe(true);
      expect(s.pinSwitch().props.value).toBe(false);
      expect(s.shows('no se pudo borrar')).toBe(true);
      const settings = await s.repository.getSettings();
      expect(settings).toMatchObject({ biometricsEnabled, localCredentialEnabled: false });
      expect(await authenticateAppAccess(mockSecurity, settings, PIN)).toBe(false);
      await s.restart();
      // With the fingerprint on, the gate still asks for it, but never for the PIN.
      expect(s.locked()).toBe(biometricsEnabled);
      expect(s.asksForPin()).toBe(false);
    } finally { await s.close(); }
  });

  // The theme is saved together with the access settings: from an old state it would turn on a PIN without a key.
  test('changing the theme while the key is being deleted does not turn the PIN on again', async () => {
    const s = await openApp(biometricsEnabled);
    try {
      let finish!: () => void;
      const held = new Promise<void>(resolve => { finish = resolve; });
      const clear = mockSecurity.clearLocalCredential.getMockImplementation()!;
      mockSecurity.clearLocalCredential.mockImplementationOnce(async () => { await held; await clear(); });
      await s.turnPinOff();
      await s.tap('Claro');
      expect([s.isDisabled('Claro'), s.isDisabled('Oscuro')]).toEqual([true, true]);
      await act(async () => { finish(); });
      expect([s.isDisabled('Claro'), s.isDisabled('Oscuro')]).toEqual([false, false]);
      expect(s.hasKey()).toBe(false);
      expect(await s.repository.getSettings()).toMatchObject({ biometricsEnabled, localCredentialEnabled: false });
      await s.restart();
      expect(s.asksForPin()).toBe(false);
    } finally { await s.close(); }
  });

  test('normally it saves the setting, deletes the key and warns about nothing', async () => {
    const s = await openApp(biometricsEnabled);
    try {
      await s.turnPinOff();
      expect(s.hasKey()).toBe(false);
      expect(s.pinSwitch().props.value).toBe(false);
      expect(s.shows('no se pudo borrar')).toBe(false);
      await s.restart();
      expect(s.locked()).toBe(biometricsEnabled);
      expect(s.asksForPin()).toBe(false);
    } finally { await s.close(); }
  });
});
