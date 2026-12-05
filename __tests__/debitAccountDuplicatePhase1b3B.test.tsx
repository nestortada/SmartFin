// Fase 1b, etapa 1b.3B «Alta duplicada de cuentas débito» (decisión A1 del propietario, 2026-12-05).
// Dar de alta una cuenta débito nunca sobrescribe otra: con una cuenta activa del mismo banco y nombre se rechaza con
// «Ya existe una cuenta con ese banco y nombre.» y cero escrituras; con solo una cerrada se crea una cuenta nueva con otro
// ID, sin reactivar ni modificar la cerrada. Aplica al formulario y a la IA.
// SQLite real en Node, en memoria, con datos sintéticos. La pantalla se renderiza con react-test-renderer; solo se simulan
// módulos nativos (vector icons, toast, safe area). En cada rechazo se comparan todas las tablas antes y después.
import React from 'react';
import { Alert, Text, TextInput } from 'react-native';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { financialIntegrityFixture, FINANCIAL_TEST_DATE } from './helpers/financialIntegrityFixture';
import { DebitCardsScreen } from '../src/modules/accounts/ui/DebitCardsScreen';
import { DebitCardFormModal } from '../src/modules/accounts/ui/components/DebitCardFormModal';
import { DUPLICATE_DEBIT_ACCOUNT_MESSAGE, deleteDebitCard, saveDebitCardFromForm } from '../src/modules/accounts';
import { executeAiCommandPlan } from '../src/modules/transactions/useCases/executeAiCommandPlan';
import { manageSQLiteDatabase } from '../src/database/managedSQLite';
import type { AiCommandPlan } from '../src/modules/transactions/types';

jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));
jest.mock('react-native-config', () => ({}));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('react-native-toast-message', () => ({ show: jest.fn() }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));

// The first render transforms the whole screen tree; a cold cache (CI) exceeds Jest's 5 s default.
jest.setTimeout(30000);
beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate', 'setTimeout'] });
  jest.setSystemTime(FINANCIAL_TEST_DATE);
});
afterEach(() => { jest.restoreAllMocks(); jest.useRealTimers(); });

type Native = { prepare: (sql: string) => { all: (...params: string[]) => unknown[] } };
function tables(native: Native): Record<string, unknown[]> {
  const names = native.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .all() as Array<{ name: string }>;
  return Object.fromEntries(names.map(({ name }) => [name, native.prepare(`SELECT * FROM "${name}" ORDER BY rowid`).all()]));
}
const rowsNamed = (native: Native, name: string) =>
  native.prepare('SELECT * FROM accounts WHERE name = ? ORDER BY rowid').all(name) as Array<Record<string, unknown>>;

/** A fixture with «Banco X / Ahorros» created through the use case with a balance of 500.000 (optionally closed). */
async function withExisting(options: { closed?: boolean } = {}) {
  const f = await financialIntegrityFixture();
  const existing = await saveDebitCardFromForm(f.accountRepository, { bankName: 'Banco X', currentBalance: 500000, name: 'Ahorros' });
  if (options.closed) await deleteDebitCard(f.accountRepository, existing.id);
  const [stored] = rowsNamed(f.native, 'Ahorros');
  return { ...f, existing, stored: stored! };
}

describe('A1: creating a debit account never overwrites another (use case, real SQLite)', () => {
  test('an active account with the same bank and name is rejected; the existing one stays identical (zero writes)', async () => {
    const f = await withExisting();
    try {
      expect(f.stored).toMatchObject({ balance_amount: 500000, status: 'active' });
      const before = tables(f.native);
      const save = jest.spyOn(f.accountRepository, 'saveAccounts');
      await expect(saveDebitCardFromForm(f.accountRepository, { bankName: 'Banco X', currentBalance: 0, name: 'Ahorros' }))
        .rejects.toThrow(DUPLICATE_DEBIT_ACCOUNT_MESSAGE);
      expect(save).not.toHaveBeenCalled();
      expect(tables(f.native)).toEqual(before);
    } finally { f.native.close(); }
  });

  test.each([[' banco x ', 'AHORROS'], ['Banco  X', ' ahorros']])(
    'the comparison ignores case and surrounding or repeated spaces («%s» / «%s» is rejected)', async (bankName, name) => {
      const f = await withExisting();
      try {
        const before = tables(f.native);
        await expect(saveDebitCardFromForm(f.accountRepository, { bankName, currentBalance: 1, name }))
          .rejects.toThrow(DUPLICATE_DEBIT_ACCOUNT_MESSAGE);
        expect(tables(f.native)).toEqual(before);
      } finally { f.native.close(); }
    });

  test('the comparison ignores Unicode composition (a decomposed «Bancó» matches a composed one)', async () => {
    const f = await financialIntegrityFixture();
    try {
      await saveDebitCardFromForm(f.accountRepository, { bankName: 'Bancó', currentBalance: 300000, name: 'Nómina' });
      const before = tables(f.native);
      await expect(saveDebitCardFromForm(f.accountRepository, { bankName: 'Bancó', currentBalance: 0, name: 'Nómina' }))
        .rejects.toThrow(DUPLICATE_DEBIT_ACCOUNT_MESSAGE);
      expect(tables(f.native)).toEqual(before);
    } finally { f.native.close(); }
  });

  test('with only a closed one, a new account is created with another ID; the closed one is not reactivated or changed', async () => {
    const f = await withExisting({ closed: true });
    try {
      expect(f.stored).toMatchObject({ balance_amount: 500000, status: 'closed' });
      const created = await saveDebitCardFromForm(f.accountRepository, { bankName: 'Banco X', currentBalance: 1234.56, name: 'Ahorros' });
      expect(created.id).not.toBe(f.existing.id);
      const rows = rowsNamed(f.native, 'Ahorros');
      expect(rows).toHaveLength(2);
      expect(rows[0]).toEqual(f.stored);
      expect(rows[1]).toMatchObject({ id: created.id, balance_amount: 1234.56, status: 'active', institution_name: 'Banco X' });
    } finally { f.native.close(); }
  });

  test('an account whose generated ID is taken by a different identity gets a free ID; the other is untouched', async () => {
    // «A B» / «C» and «A» / «B C» share the slug «a-b-c»: the old ID was the same and the second overwrote the first.
    const f = await financialIntegrityFixture();
    try {
      const first = await saveDebitCardFromForm(f.accountRepository, { bankName: 'A B', currentBalance: 700000, name: 'C' });
      const [firstRow] = rowsNamed(f.native, 'C');
      const second = await saveDebitCardFromForm(f.accountRepository, { bankName: 'A', currentBalance: 0, name: 'B C' });
      expect(second.id).not.toBe(first.id);
      expect(rowsNamed(f.native, 'C')).toEqual([firstRow]);
      expect(rowsNamed(f.native, 'B C')).toMatchObject([{ id: second.id, balance_amount: 0, institution_name: 'A' }]);
    } finally { f.native.close(); }
  });

  test('regression: the same name in another bank, and a credit card with the same name, are not duplicates', async () => {
    const f = await withExisting();
    try {
      await saveDebitCardFromForm(f.accountRepository, { bankName: 'Banco Y', currentBalance: 10, name: 'Ahorros' });
      // The fixture's credit card «Visa» has no bank: a debit account «Visa» (bank defaults to the name) is created.
      await saveDebitCardFromForm(f.accountRepository, { currentBalance: 20, name: 'Visa' });
      expect(rowsNamed(f.native, 'Ahorros').map(row => [row.institution_name, row.balance_amount]))
        .toEqual([['Banco X', 500000], ['Banco Y', 10]]);
      expect(rowsNamed(f.native, 'Visa').map(row => [row.type, row.balance_amount])).toEqual([['creditCard', 0], ['bankAccount', 20]]);
    } finally { f.native.close(); }
  });

  test('regression: editing the existing account keeps its ID and balance (it is not its own duplicate)', async () => {
    const f = await withExisting();
    try {
      await saveDebitCardFromForm(f.accountRepository, { accountId: f.existing.id, bankName: 'Banco X', name: 'Ahorros' });
      expect(rowsNamed(f.native, 'Ahorros')).toMatchObject([{ id: f.existing.id, balance_amount: 500000, status: 'active' }]);
    } finally { f.native.close(); }
  });
});

// --- Formulario: pantalla real con SQLite real -------------------------------------------------------------------

function field(root: ReactTestInstance, label: string): ReactTestInstance {
  const [group] = root.findAll(node => typeof node.type === 'function' && node.props.label === label);
  if (!group) throw new Error(`No field «${label}»`);
  return group.findByType(TextInput);
}
async function type(root: ReactTestInstance, label: string, text: string) {
  await act(async () => field(root, label).props.onChangeText(text));
}
async function press(root: ReactTestInstance, label: string) {
  let node: ReactTestInstance | null = root.findAll(candidate => candidate.props.accessibilityLabel === label && candidate.props.onPress)[0]
    ?? root.findAllByType(Text).find(text => text.props.children === label) ?? null;
  while (node && !node.props.onPress) node = node.parent;
  if (!node) throw new Error(`No button «${label}»`);
  await act(async () => node!.props.onPress());
}

describe('A1 in the debit form (screen, real SQLite)', () => {
  test('creating the same bank and name twice: the second is rejected and the first keeps its balance', async () => {
    const f = await financialIntegrityFixture();
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    let view!: ReactTestRenderer;
    await act(async () => {
      view = create(<DebitCardsScreen activeTheme="dark" database={f.database} onNavigateToHome={() => {}}
        onNavigateToTransactions={() => {}} onOpenCreditCards={() => {}} onOpenSettings={() => {}} onOpenTransactionsDraft={() => {}} />);
    });
    const modal = () => view.root.findByType(DebitCardFormModal);
    const createAccount = async (balance: string) => {
      await press(view.root, 'Agregar tarjeta debito');
      await type(modal(), 'Nombre', 'Ahorros');
      await type(modal(), 'Banco', 'Banco X');
      await type(modal(), 'Saldo actual', balance);
      await act(async () => modal().props.onSave());
    };
    try {
      await createAccount('500.000');
      expect(alert).not.toHaveBeenCalled();
      const [first] = rowsNamed(f.native, 'Ahorros');
      expect(first).toMatchObject({ balance_amount: 500000, institution_name: 'Banco X' });
      const before = tables(f.native);
      await createAccount('1.000');
      expect(alert.mock.calls.map(call => call[1])).toEqual([DUPLICATE_DEBIT_ACCOUNT_MESSAGE]);
      expect(tables(f.native)).toEqual(before);
      expect(modal().props.visible).toBe(true);
    } finally { await act(async () => view.unmount()); f.native.close(); }
  });
});

// --- IA -------------------------------------------------------------------------------------------------------------

describe('A1 through the AI (real SQLite)', () => {
  const plan = (fields: Record<string, unknown>) =>
    ({ version: 1, answeredFields: [], summary: 'IA sintética',
      actions: [{ id: 'action', entity: 'debitAccount', operation: 'create', fields }] }) as unknown as AiCommandPlan;

  test('an AI create over an active «Banco X / Ahorros» is rejected with zero writes', async () => {
    const f = await withExisting();
    try {
      const before = tables(f.native);
      await expect(executeAiCommandPlan(manageSQLiteDatabase(f.database), 'a1-active',
        plan({ name: 'Ahorros', institutionName: 'Banco X', initialBalance: 0 }))).rejects.toThrow(DUPLICATE_DEBIT_ACCOUNT_MESSAGE);
      expect(tables(f.native)).toEqual(before);
    } finally { f.native.close(); }
  });

  test('two identical creates in one AI plan: the second sees the first, so the whole plan is rejected with zero writes', async () => {
    const f = await financialIntegrityFixture();
    try {
      const fields = { name: 'Ahorros', institutionName: 'Banco X', initialBalance: 1000 };
      const twice = { version: 1, answeredFields: [], summary: 'IA sintética', actions: [
        { id: 'first', entity: 'debitAccount', operation: 'create', fields },
        { id: 'second', entity: 'debitAccount', operation: 'create', fields },
      ] } as unknown as AiCommandPlan;
      const before = tables(f.native);
      await expect(executeAiCommandPlan(manageSQLiteDatabase(f.database), 'a1-twice', twice)).rejects.toThrow(DUPLICATE_DEBIT_ACCOUNT_MESSAGE);
      expect(tables(f.native)).toEqual(before);
    } finally { f.native.close(); }
  });

  test('an AI create over a closed «Banco X / Ahorros» creates a new account; the closed one is unchanged', async () => {
    const f = await withExisting({ closed: true });
    try {
      await executeAiCommandPlan(manageSQLiteDatabase(f.database), 'a1-closed',
        plan({ name: 'Ahorros', institutionName: 'Banco X', initialBalance: -2500.5 }));
      const rows = rowsNamed(f.native, 'Ahorros');
      expect(rows).toHaveLength(2);
      expect(rows[0]).toEqual(f.stored);
      expect(rows[1]).toMatchObject({ balance_amount: -2500.5, status: 'active' });
      expect(rows[1]!.id).not.toBe(f.existing.id);
    } finally { f.native.close(); }
  });
});
