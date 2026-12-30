// Stage 4.6E, PR 6 (docs/fase-4/PLAN.md): what the access gate checks, lets in and stores. Written and passed against the
// gate before its redesign (d17d143a). Real AppNavigator on real SQLite in Node; fake Keystore and fingerprint, never Android.
import React from 'react';
import { AppState, Modal, Text, TextInput } from 'react-native';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { financialIntegrityFixture } from './helpers/financialIntegrityFixture';
import { AppNavigator } from '../src/navigation/AppNavigator';
import type { SecurityService } from '../src/modules/security';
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
jest.mock('react-native-toast-message', () => 'Toast');

jest.setTimeout(30000); // the first cold render of the app can take over 5 s

const PIN = '4826';
const textOf = (node: ReactTestInstance) => [node.props.children].flat(9).join('');

async function openApp(access: { biometricsEnabled: boolean; localCredentialEnabled: boolean }, fingerprint = false) {
  const f = await financialIntegrityFixture({ managed: true });
  await createSqliteSettingsRepository(f.database).saveSettings({ ...DEFAULT_SETTINGS, ...access });
  mockDatabase = f.database;
  mockSecurity = {
    authenticateBiometrics: jest.fn(async () => fingerprint),
    clearLocalCredential: jest.fn(async () => undefined),
    enableBiometrics: jest.fn(async () => undefined),
    isBiometricsAvailable: jest.fn(async () => true),
    setLocalCredential: jest.fn(async (_secret: string) => undefined),
    verifyLocalCredential: jest.fn(async secret => secret === PIN),
  };
  const listeners = jest.mocked(AppState.addEventListener); // the React Native preset already fakes it
  listeners.mockClear();
  let view!: ReactTestRenderer;
  await act(async () => { view = create(<AppNavigator />); });
  const tables = f.native.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as { name: string }[];
  const rows = () => JSON.stringify(tables.map(({ name }) => [name, f.native.prepare(`SELECT * FROM "${name}"`).all()]));
  const gate = () => view.root.findAllByType(Modal)
    .find(modal => modal.props.visible && modal.findAllByType(Text).some(node => textOf(node) === 'SmartFin bloqueado'));
  const input = () => gate()!.findByType(TextInput);
  return {
    before: rows(),
    rows,
    locked: () => gate() !== undefined,
    // Booleans: printing a node of a failed expectation prints the whole tree.
    opened: () => view.root.findAll(node => String(node.type) === 'Dashboard').length > 0,
    asksForPin: () => (gate()?.findAllByType(TextInput).length ?? 0) > 0,
    shows: (part: string) => gate()!.findAllByType(Text).some(node => textOf(node).includes(part)),
    type: (pin: string) => act(async () => { input().props.onChangeText(pin); }),
    submitFromKeyboard: () => act(async () => { input().props.onSubmitEditing(); }),
    back: () => act(async () => { gate()!.props.onRequestClose?.(); }),
    tap: async (label: string) => {
      let node = gate()!.findAllByType(Text).find(item => textOf(item) === label)!;
      while (!node.props.onPress) node = node.parent!;
      await act(async () => { node.props.onPress(); });
    },
    // The gate asks for the fingerprint 350 ms after it opens.
    wait: () => act(async () => { await new Promise<void>(resolve => { setTimeout(resolve, 400); }); }),
    foreground: () => act(async () => {
      listeners.mock.calls.filter(([event]) => event === 'change').forEach(([, listener]) => listener('active'));
    }),
    close: async () => { await act(async () => view.unmount()); f.native.close(); },
  };
}

const PIN_ONLY = { biometricsEnabled: false, localCredentialEnabled: true };
const FINGERPRINT_ONLY = { biometricsEnabled: true, localCredentialEnabled: false };
const BOTH = { biometricsEnabled: true, localCredentialEnabled: true };

test('the PIN reaches the Keystore exactly as typed, only the right one opens, and nothing is stored', async () => {
  const s = await openApp(PIN_ONLY);
  try {
    await s.type(' 4826');
    await s.tap('Entrar con PIN');
    expect(s.locked()).toBe(true);
    expect(s.shows('PIN incorrecto.')).toBe(true);
    await s.type('');
    await s.tap('Entrar con PIN');
    expect(s.locked()).toBe(true);
    await s.type(PIN);
    await s.submitFromKeyboard();
    expect(s.locked()).toBe(false);
    expect(mockSecurity.verifyLocalCredential.mock.calls).toEqual([[' 4826'], [''], [PIN]]);
    expect(mockSecurity.authenticateBiometrics).not.toHaveBeenCalled();
    expect(mockSecurity.setLocalCredential).not.toHaveBeenCalled();
    expect(mockSecurity.clearLocalCredential).not.toHaveBeenCalled();
    expect(s.rows()).toBe(s.before);
  } finally { await s.close(); }
});

test('an error of the Keystore keeps the app locked and says what happened', async () => {
  const s = await openApp(PIN_ONLY);
  try {
    mockSecurity.verifyLocalCredential.mockRejectedValueOnce(new Error('No se pudo verificar la credencial local.'));
    await s.type(PIN);
    await s.tap('Entrar con PIN');
    expect(s.locked()).toBe(true);
    expect(s.shows('No se pudo verificar la credencial local.')).toBe(true);
    await s.tap('Entrar con PIN');
    expect(s.locked()).toBe(false);
  } finally { await s.close(); }
});

test('the fingerprint is asked for once when the gate opens, and opens the app without a PIN', async () => {
  const s = await openApp(FINGERPRINT_ONLY, true);
  try {
    expect(s.locked()).toBe(true);
    expect(s.asksForPin()).toBe(false);
    expect(mockSecurity.authenticateBiometrics).not.toHaveBeenCalled();
    await s.wait();
    expect(s.locked()).toBe(false);
    expect(mockSecurity.authenticateBiometrics).toHaveBeenCalledTimes(1);
    expect(mockSecurity.verifyLocalCredential).not.toHaveBeenCalled();
    expect(s.rows()).toBe(s.before);
  } finally { await s.close(); }
});

test('a cancelled fingerprint keeps it locked, can be repeated, and leaves the PIN available', async () => {
  const s = await openApp(BOTH);
  try {
    await s.wait();
    expect(s.locked()).toBe(true);
    expect(s.shows('No se pudo abrir o validar la huella.')).toBe(true);
    await s.tap('Usar huella');
    expect(mockSecurity.authenticateBiometrics).toHaveBeenCalledTimes(2);
    expect(s.locked()).toBe(true);
    await s.type(PIN);
    await s.tap('Entrar con PIN');
    expect(s.locked()).toBe(false);
  } finally { await s.close(); }
});

test('a fingerprint prompt that never answers does not block the PIN', async () => {
  const s = await openApp(BOTH);
  try {
    mockSecurity.authenticateBiometrics.mockReturnValue(new Promise(() => undefined));
    await s.wait();
    await s.type(PIN);
    await s.tap('Entrar con PIN');
    expect(s.locked()).toBe(false);
  } finally { await s.close(); }
});

test('entering with the PIN before the fingerprint prompt appears cancels it', async () => {
  const s = await openApp(BOTH);
  try {
    await s.type(PIN);
    await s.tap('Entrar con PIN');
    expect(s.locked()).toBe(false);
    await s.wait();
    expect(mockSecurity.authenticateBiometrics).not.toHaveBeenCalled();
  } finally { await s.close(); }
});

test('Back does not open the app, and returning to it locks it again', async () => {
  const s = await openApp(PIN_ONLY);
  try {
    await s.back();
    expect(s.locked()).toBe(true);
    await s.type(PIN);
    await s.tap('Entrar con PIN');
    expect(s.locked()).toBe(false);
    await s.foreground();
    expect(s.locked()).toBe(true);
    expect(s.asksForPin()).toBe(true);
  } finally { await s.close(); }
});

test('without PIN or fingerprint the app opens unlocked', async () => {
  const s = await openApp({ biometricsEnabled: false, localCredentialEnabled: false });
  try {
    expect(s.opened()).toBe(true);
    expect(s.locked()).toBe(false);
  } finally { await s.close(); }
});
