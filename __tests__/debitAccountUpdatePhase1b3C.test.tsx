// Fase 1b, etapa 1b.3C «Actualizar y renombrar cuentas débito» (decisiones E1 y E2 del propietario, 2026-12-05).
// E1: actualizar una cuenta débito (formulario o IA) conserva su estado; nunca reactiva una cuenta cerrada.
// E2: renombrar una cuenta débito (formulario o IA) para que quede igual a otra activa, con la regla de identidad de A1
// y sin contar la propia cuenta, se rechaza con «Ya existe una cuenta con ese banco y nombre.».
// SQLite real en Node, en memoria, con datos sintéticos. La pantalla se renderiza con react-test-renderer; solo se simulan
// módulos nativos (vector icons, toast, safe area). En cada rechazo se comparan todas las tablas antes y después (lo que
// incluye saldos y patrimonio); en cada edición aceptada se compara el patrimonio del dashboard.
import React from 'react';
import { Alert, TextInput } from 'react-native';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { financialIntegrityFixture, FINANCIAL_TEST_DATE } from './helpers/financialIntegrityFixture';
import { DebitCardsScreen } from '../src/modules/accounts/ui/DebitCardsScreen';
import { DebitCardManageActions } from '../src/modules/accounts/ui/components/DebitCardActions';
import { DebitCardPreview } from '../src/modules/accounts/ui/components/DebitCardPreview';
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
const row = (native: Native, id: string) =>
  (native.prepare('SELECT * FROM accounts WHERE id = ?').all(id) as Array<Record<string, unknown>>)[0]!;

type Fixture = Awaited<ReturnType<typeof financialIntegrityFixture>>;
const addAccount = (f: Fixture, bankName: string, name: string, currentBalance: number) =>
  saveDebitCardFromForm(f.accountRepository, { bankName, currentBalance, name });

/** «Banco X / Ahorros» (500.000) and «Banco X / Corriente» (200.000), both active. */
async function withTwoAccounts() {
  const f = await financialIntegrityFixture();
  const ahorros = await addAccount(f, 'Banco X', 'Ahorros', 500000);
  const corriente = await addAccount(f, 'Banco X', 'Corriente', 200000);
  return { ...f, ahorros, corriente };
}

const aiPlan = (targetId: string, fields: Record<string, unknown>) =>
  ({ version: 1, answeredFields: [], summary: 'IA sintética',
    actions: [{ id: 'action', entity: 'debitAccount', operation: 'update', targetId, fields }] }) as unknown as AiCommandPlan;

// --- E1 ---------------------------------------------------------------------------------------------------------

describe('E1: updating a debit account keeps its status (real SQLite)', () => {
  test('the AI renames a closed account with 300.000: it stays closed and wealth does not change', async () => {
    const f = await financialIntegrityFixture();
    try {
      const closed = await addAccount(f, 'Banco X', 'Viaje', 300000);
      await deleteDebitCard(f.accountRepository, closed.id);
      const before = await f.snapshot();
      await executeAiCommandPlan(manageSQLiteDatabase(f.database), 'e1-ai-closed', aiPlan(closed.id, { name: 'Viaje 2027' }));
      // Wealth first: before E1 the closed account came back active and wealth rose by its 300.000.
      expect(await f.snapshot()).toEqual(before);
      expect(row(f.native, closed.id)).toMatchObject({ name: 'Viaje 2027', status: 'closed', balance_amount: 300000 });
    } finally { f.native.close(); }
  });

  test.each(['closed', 'inactive'] as const)('the use case (form path) keeps a %s account in that status', async status => {
    const f = await financialIntegrityFixture();
    try {
      const account = await addAccount(f, 'Banco X', 'Viaje', 300000);
      f.native.prepare(`UPDATE accounts SET status = '${status}' WHERE id = '${account.id}'`).all();
      const before = await f.snapshot();
      const saved = await saveDebitCardFromForm(f.accountRepository, { accountId: account.id, bankName: 'Banco X', name: 'Viaje 2027' });
      expect(saved.status).toBe(status);
      expect(row(f.native, account.id)).toMatchObject({ name: 'Viaje 2027', status, balance_amount: 300000 });
      expect(await f.snapshot()).toEqual(before);
    } finally { f.native.close(); }
  });

  test('regression: updating an active account keeps it active, with the same balance and wealth', async () => {
    const f = await financialIntegrityFixture();
    try {
      const before = await f.snapshot();
      await executeAiCommandPlan(manageSQLiteDatabase(f.database), 'e1-ai-active', aiPlan('bank', { name: 'Banco nómina' }));
      expect(row(f.native, 'bank')).toMatchObject({ name: 'Banco nómina', status: 'active', balance_amount: 1000000 });
      expect(await f.snapshot()).toEqual(before);
    } finally { f.native.close(); }
  });
});

// --- E2 ---------------------------------------------------------------------------------------------------------

describe('E2: renaming a debit account onto another active one is rejected (use case, real SQLite)', () => {
  test('«Banco X / Corriente» → «Banco X / Ahorros» (active) is rejected with zero writes', async () => {
    const f = await withTwoAccounts();
    try {
      const before = tables(f.native);
      const wealth = await f.snapshot();
      const save = jest.spyOn(f.accountRepository, 'saveAccounts');
      await expect(saveDebitCardFromForm(f.accountRepository, { accountId: f.corriente.id, bankName: 'Banco X', name: 'Ahorros' }))
        .rejects.toThrow(DUPLICATE_DEBIT_ACCOUNT_MESSAGE);
      expect(save).not.toHaveBeenCalled();
      expect(tables(f.native)).toEqual(before);
      expect(await f.snapshot()).toEqual(wealth);
    } finally { f.native.close(); }
  });

  test.each([['banco x', ' AHORROS '], ['Banco  X', 'ahorros']])(
    'the A1 identity rule applies (case and spaces): «%s» / «%s» is rejected', async (bankName, name) => {
      const f = await withTwoAccounts();
      try {
        const before = tables(f.native);
        await expect(saveDebitCardFromForm(f.accountRepository, { accountId: f.corriente.id, bankName, name }))
          .rejects.toThrow(DUPLICATE_DEBIT_ACCOUNT_MESSAGE);
        expect(tables(f.native)).toEqual(before);
      } finally { f.native.close(); }
    });

  test('the A1 identity rule applies (Unicode composition): a decomposed «Nómina» matches a composed one', async () => {
    const f = await financialIntegrityFixture();
    try {
      await addAccount(f, 'Banco X', 'Nómina', 100);
      const other = await addAccount(f, 'Banco X', 'Otra', 200);
      const before = tables(f.native);
      await expect(saveDebitCardFromForm(f.accountRepository, { accountId: other.id, bankName: 'Banco X', name: `No${String.fromCharCode(0x301)}mina` }))
        .rejects.toThrow(DUPLICATE_DEBIT_ACCOUNT_MESSAGE);
      expect(tables(f.native)).toEqual(before);
    } finally { f.native.close(); }
  });

  test('changing only the bank onto an active identity is rejected («Banco Y / Ahorros» → «Banco X / Ahorros»)', async () => {
    const f = await withTwoAccounts();
    try {
      const other = await addAccount(f, 'Banco Y', 'Ahorros', 50);
      const before = tables(f.native);
      await expect(saveDebitCardFromForm(f.accountRepository, { accountId: other.id, bankName: 'Banco X', name: 'Ahorros' }))
        .rejects.toThrow(DUPLICATE_DEBIT_ACCOUNT_MESSAGE);
      expect(tables(f.native)).toEqual(before);
    } finally { f.native.close(); }
  });

  test('an active savings account counts as a debit identity: renaming onto it is rejected', async () => {
    const f = await withTwoAccounts();
    try {
      f.native.prepare(`UPDATE accounts SET type = 'savingsAccount' WHERE id = '${f.ahorros.id}'`).all();
      const before = tables(f.native);
      await expect(saveDebitCardFromForm(f.accountRepository, { accountId: f.corriente.id, bankName: 'Banco X', name: 'Ahorros' }))
        .rejects.toThrow(DUPLICATE_DEBIT_ACCOUNT_MESSAGE);
      expect(tables(f.native)).toEqual(before);
    } finally { f.native.close(); }
  });

  test('without a bank, the bank is the name (as on save): renaming onto «Nómina / Nómina» with no bank is rejected', async () => {
    const f = await financialIntegrityFixture();
    try {
      await saveDebitCardFromForm(f.accountRepository, { currentBalance: 100, name: 'Nómina' });
      const other = await addAccount(f, 'Banco X', 'Otra', 200);
      const before = tables(f.native);
      await expect(saveDebitCardFromForm(f.accountRepository, { accountId: other.id, name: 'Nómina' }))
        .rejects.toThrow(DUPLICATE_DEBIT_ACCOUNT_MESSAGE);
      expect(tables(f.native)).toEqual(before);
    } finally { f.native.close(); }
  });

  test('regression: renaming onto an inactive account is allowed (only active ones count); it stays unchanged', async () => {
    const f = await withTwoAccounts();
    try {
      f.native.prepare(`UPDATE accounts SET status = 'inactive' WHERE id = '${f.ahorros.id}'`).all();
      const inactiveRow = row(f.native, f.ahorros.id);
      const before = await f.snapshot();
      await saveDebitCardFromForm(f.accountRepository, { accountId: f.corriente.id, bankName: 'Banco X', name: 'Ahorros' });
      expect(row(f.native, f.corriente.id)).toMatchObject({ name: 'Ahorros', status: 'active', balance_amount: 200000 });
      expect(row(f.native, f.ahorros.id)).toEqual(inactiveRow);
      expect(await f.snapshot()).toEqual(before);
    } finally { f.native.close(); }
  });

  test('regression: renaming onto a closed account is allowed; the closed one and wealth are unchanged', async () => {
    const f = await withTwoAccounts();
    try {
      await deleteDebitCard(f.accountRepository, f.ahorros.id);
      const closedRow = row(f.native, f.ahorros.id);
      const before = await f.snapshot();
      await saveDebitCardFromForm(f.accountRepository, { accountId: f.corriente.id, bankName: 'Banco X', name: 'Ahorros' });
      expect(row(f.native, f.corriente.id)).toMatchObject({ name: 'Ahorros', status: 'active', balance_amount: 200000 });
      expect(row(f.native, f.ahorros.id)).toEqual(closedRow);
      expect(await f.snapshot()).toEqual(before);
    } finally { f.native.close(); }
  });

  test('regression: an edit that keeps its own identity (or only changes its case) is not its own duplicate', async () => {
    const f = await withTwoAccounts();
    try {
      const before = await f.snapshot();
      const corrienteRow = row(f.native, f.corriente.id);
      await saveDebitCardFromForm(f.accountRepository, { accountId: f.ahorros.id, bankName: 'Banco X', name: 'Ahorros' });
      await saveDebitCardFromForm(f.accountRepository, { accountId: f.ahorros.id, bankName: 'BANCO X', name: 'ahorros' });
      expect(row(f.native, f.ahorros.id)).toMatchObject({ name: 'ahorros', institution_name: 'BANCO X', balance_amount: 500000 });
      expect(row(f.native, f.corriente.id)).toEqual(corrienteRow);
      expect(await f.snapshot()).toEqual(before);
    } finally { f.native.close(); }
  });

  test('regression: one of two legacy active duplicates can still be edited without changing its identity', async () => {
    // Before A1, two active accounts with the same bank and name could exist. E2 regulates renames: an edit that keeps
    // the identity (here, the recurring income) is not a rename and is accepted.
    const f = await withTwoAccounts();
    try {
      f.native.prepare(`INSERT INTO accounts (id,name,type,status,currency,balance_amount,debt_balance_amount,institution_name,created_at,updated_at)
        VALUES ('legacy','Ahorros','bankAccount','active','COP',75000,NULL,'Banco X','2026-01-01','2026-01-01')`).all();
      const before = await f.snapshot();
      await saveDebitCardFromForm(f.accountRepository, { accountId: 'legacy', bankName: 'Banco X', name: 'Ahorros',
        recurringIncome: { amount: 1000, dayOfMonth: 5, frequency: 'monthly', incomeType: 'salary' } });
      expect(row(f.native, 'legacy')).toMatchObject({ name: 'Ahorros', balance_amount: 75000, status: 'active' });
      expect(await f.snapshot()).toEqual(before);
    } finally { f.native.close(); }
  });
});

// --- E2 en el formulario: pantalla real con SQLite real -----------------------------------------------------------

function field(root: ReactTestInstance, label: string): ReactTestInstance {
  const [group] = root.findAll(node => typeof node.type === 'function' && node.props.label === label);
  if (!group) throw new Error(`No field «${label}»`);
  return group.findByType(TextInput);
}

describe('E2 in the debit form (screen, real SQLite)', () => {
  test('editing «Corriente» to «Ahorros» shows the A1 message, keeps the form open and writes nothing', async () => {
    const f = await withTwoAccounts();
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    let view!: ReactTestRenderer;
    await act(async () => {
      view = create(<DebitCardsScreen activeTheme="dark" database={f.database} onNavigateToHome={() => {}}
        onNavigateToTransactions={() => {}} onOpenCreditCards={() => {}} onOpenSettings={() => {}} onOpenTransactionsDraft={() => {}} />);
    });
    const modal = () => view.root.findByType(DebitCardFormModal);
    try {
      const preview = view.root.findAllByType(DebitCardPreview).find(node => node.props.card.account.id === f.corriente.id)!;
      await act(async () => preview.props.onPress());
      await act(async () => view.root.findByType(DebitCardManageActions).props.onEdit());
      expect(field(modal(), 'Nombre').props.value).toBe('Corriente');
      const before = tables(f.native);
      const wealth = await f.snapshot();
      await act(async () => field(modal(), 'Nombre').props.onChangeText('Ahorros'));
      await act(async () => modal().props.onSave());
      expect(alert.mock.calls.map(call => call[1])).toEqual([DUPLICATE_DEBIT_ACCOUNT_MESSAGE]);
      expect(tables(f.native)).toEqual(before);
      expect(await f.snapshot()).toEqual(wealth);
      expect(modal().props.visible).toBe(true);
    } finally { await act(async () => view.unmount()); f.native.close(); }
  });
});

// --- E2 a través de la IA ---------------------------------------------------------------------------------------

describe('E2 through the AI (real SQLite)', () => {
  test('an AI update renaming «Corriente» to «Ahorros» is rejected with zero writes', async () => {
    const f = await withTwoAccounts();
    try {
      const before = tables(f.native);
      await expect(executeAiCommandPlan(manageSQLiteDatabase(f.database), 'e2-ai',
        aiPlan(f.corriente.id, { name: 'Ahorros' }))).rejects.toThrow(DUPLICATE_DEBIT_ACCOUNT_MESSAGE);
      expect(tables(f.native)).toEqual(before);
    } finally { f.native.close(); }
  });

  test('an AI update renaming a closed account onto an active one is rejected with zero writes', async () => {
    const f = await withTwoAccounts();
    try {
      await deleteDebitCard(f.accountRepository, f.corriente.id);
      const before = tables(f.native);
      await expect(executeAiCommandPlan(manageSQLiteDatabase(f.database), 'e2-ai-closed',
        aiPlan(f.corriente.id, { name: 'Ahorros' }))).rejects.toThrow(DUPLICATE_DEBIT_ACCOUNT_MESSAGE);
      expect(tables(f.native)).toEqual(before);
    } finally { f.native.close(); }
  });
});
