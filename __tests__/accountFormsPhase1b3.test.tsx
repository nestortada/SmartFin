// Fase 1b, etapa 1b.3 «Formularios de cuentas» (D-S y decisiones F1–F3 del propietario, 2026-12-03, con sus precisiones).
// SQLite real en Node, en memoria, con datos sintéticos. Las pantallas se renderizan con react-test-renderer; solo se
// simulan módulos nativos (vector icons, toast, safe area) y, en tarjetas, el hook del overview, que se calcula antes con
// el caso de uso real. En cada rechazo se comparan todas las tablas antes y después (cero escrituras).
import React from 'react';
import { Alert, Text, TextInput } from 'react-native';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { financialIntegrityFixture, FINANCIAL_TEST_DATE } from './helpers/financialIntegrityFixture';
import { creditCardFixture, CYCLE_DATES } from './reproductions/creditCardFixture';
import { DebitCardsScreen } from '../src/modules/accounts/ui/DebitCardsScreen';
import { DebitCardManageActions } from '../src/modules/accounts/ui/components/DebitCardActions';
import { DebitCardFormModal, INVALID_STORED_INCOME_NOTICE } from '../src/modules/accounts/ui/components/DebitCardFormModal';
import { DEBIT_BALANCE_NOT_EDITABLE_MESSAGE, parseDebitCardMetadata, saveDebitCardFromForm } from '../src/modules/accounts';
import { CreditCardsScreen } from '../src/modules/creditCards/ui/CreditCardsScreen';
import { CreditCardFormModal, STORED_AMOUNT_NOTICES } from '../src/modules/creditCards/ui/components/CreditCardFormModal';
import { saveCreditCardWithAssociations } from '../src/modules/creditCards/useCases/creditCardManagementCommands';
import { createSqliteCreditCardAlertRepository } from '../src/modules/creditCards/repositories/sqliteCreditCardAlertRepository';
import { TransactionsScreen } from '../src/modules/transactions/ui/TransactionsScreen';
import Toast from 'react-native-toast-message';
import { CreditCardCarousel } from '../src/modules/creditCards/ui/components/CreditCardCarousel';
import { getCreditCardsOverview } from '../src/modules/creditCards/useCases/getCreditCardsOverview';
import { parseCreditCardVisualMetadata } from '../src/modules/creditCards/useCases/creditCardVisualMetadata';
import * as creditCardHooks from '../src/modules/creditCards/hooks';
import { executeAiCommandPlan } from '../src/modules/transactions/useCases/executeAiCommandPlan';
import { manageSQLiteDatabase } from '../src/database/managedSQLite';
import {
  INVALID_CREDIT_LIMIT_MESSAGE, INVALID_INITIAL_BALANCE_MESSAGE, INVALID_MANAGEMENT_FEE_MESSAGE, INVALID_RECURRING_INCOME_MESSAGE,
} from '../src/shared/utils/copAmountValidation';
import type { AiCommandPlan } from '../src/modules/transactions/types';

jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));
jest.mock('react-native-config', () => ({}));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('react-native-toast-message', () => ({ show: jest.fn() }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
jest.mock('../src/modules/creditCards/hooks', () => ({ useCreditCardsOverview: jest.fn() }));

// The first render transforms the whole screen tree; a cold cache (CI) exceeds Jest's 5 s default.
jest.setTimeout(30000);
beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate', 'setTimeout'] });
  jest.setSystemTime(FINANCIAL_TEST_DATE);
});
afterEach(() => { jest.restoreAllMocks(); jest.useRealTimers(); });

type Native = { prepare: (sql: string) => { all: () => unknown[] } };
function tables(native: Native): Record<string, unknown[]> {
  const names = native.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .all() as Array<{ name: string }>;
  return Object.fromEntries(names.map(({ name }) => [name, native.prepare(`SELECT * FROM "${name}" ORDER BY rowid`).all()]));
}

/** The TextInput of the form field with this label (FormField in débito, LiquidInput in tarjetas). */
function field(root: ReactTestInstance, label: string): ReactTestInstance {
  const [group] = root.findAll(node => typeof node.type === 'function' && node.props.label === label);
  if (!group) throw new Error(`No field «${label}»`);
  return group.findByType(TextInput);
}
async function type(root: ReactTestInstance, label: string, text: string) {
  await act(async () => field(root, label).props.onChangeText(text));
}
/** Presses the element with this accessibility label or, failing that, the one whose text is exactly `label`. */
async function press(root: ReactTestInstance, label: string) {
  let node: ReactTestInstance | null = root.findAll(candidate => candidate.props.accessibilityLabel === label && candidate.props.onPress)[0]
    ?? root.findAllByType(Text).find(text => text.props.children === label) ?? null;
  while (node && !node.props.onPress) node = node.parent;
  if (!node) throw new Error(`No button «${label}»`);
  await act(async () => node!.props.onPress());
}
const texts = (root: ReactTestInstance) => root.findAllByType(Text).map(text => [text.props.children].flat().join(''));

// --- Débito: pantalla real con SQLite real ---------------------------------------------------------------------

async function debitScreen(sql = '') {
  const f = await financialIntegrityFixture();
  if (sql) f.native.exec(sql);
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  let view!: ReactTestRenderer;
  await act(async () => {
    view = create(<DebitCardsScreen activeTheme="dark" database={f.database} onNavigateToHome={() => {}}
      onNavigateToTransactions={() => {}} onOpenCreditCards={() => {}} onOpenSettings={() => {}} onOpenTransactionsDraft={() => {}} />);
  });
  const modal = () => view.root.findByType(DebitCardFormModal);
  const save = async () => act(async () => modal().props.onSave());
  const close = async () => { await act(async () => view.unmount()); f.native.close(); };
  const messages = () => alert.mock.calls.map(call => call[1]);
  const account = (name: string) => f.native.prepare('SELECT * FROM accounts WHERE name = ?').all(name) as Array<Record<string, unknown>>;
  return { ...f, view, modal, save, close, messages, account };
}

/** Opens «Modificar» on «Banco» with the balance given as SQL text (stored as REAL). */
async function editBank(balance: string) {
  const s = await debitScreen(`UPDATE accounts SET balance_amount = ${balance} WHERE id = 'bank';`);
  await act(async () => s.view.root.findByType(DebitCardManageActions).props.onEdit());
  return s;
}

describe('D-S: editing a debit account never changes its balance (screen, real SQLite)', () => {
  test.each([['123456.78', 123456.78, '123.456,78'], ['-50000.25', -50000.25, '-50.000,25']])(
    'renaming «Banco» with %s keeps the balance exactly, creates no movement and leaves wealth unchanged',
    async (sqlBalance, stored, shown) => {
      const s = await editBank(sqlBalance);
      try {
        const balance = field(s.modal(), 'Saldo actual');
        expect(balance.props.value).toBe(shown);
        expect(balance.props.editable).toBe(false);
        const before = await s.snapshot();
        const transactionsBefore = tables(s.native).transactions;
        await type(s.modal(), 'Nombre', 'Banco nómina');
        await s.save();
        expect(s.messages()).toEqual([]);
        const row = s.query("SELECT name, balance_amount, typeof(balance_amount) AS kind FROM accounts WHERE id = 'bank';").rows.item(0);
        expect(row).toEqual({ name: 'Banco nómina', balance_amount: stored, kind: 'real' });
        expect(Object.is((await s.snapshot()).balances.bank, stored)).toBe(true);
        expect(tables(s.native).transactions).toEqual(transactionsBefore);
        expect(await s.snapshot()).toEqual(before);
      } finally { await s.close(); }
    });

  test('a balance outside the contract (10,005) is shown without rounding and kept on rename', async () => {
    const s = await editBank('10.005');
    try {
      expect(field(s.modal(), 'Saldo actual').props.value).toBe('10,005');
      expect(field(s.modal(), 'Saldo actual').props.editable).toBe(false);
      const transactionsBefore = tables(s.native).transactions;
      await type(s.modal(), 'Nombre', 'Banco legado');
      await s.save();
      expect(s.messages()).toEqual([]);
      expect(tables(s.native).transactions).toEqual(transactionsBefore);
      expect(s.query("SELECT name, balance_amount FROM accounts WHERE id = 'bank';").rows.item(0))
        .toEqual({ name: 'Banco legado', balance_amount: 10.005 });
    } finally { await s.close(); }
  });

  test('the use case rejects an edit that carries a different balance, with zero writes', async () => {
    const s = await debitScreen();
    try {
      const before = tables(s.native);
      await expect(saveDebitCardFromForm(s.accountRepository, { accountId: 'bank', name: 'Banco', currentBalance: 1 }))
        .rejects.toThrow(DEBIT_BALANCE_NOT_EDITABLE_MESSAGE);
      expect(tables(s.native)).toEqual(before);
      await saveDebitCardFromForm(s.accountRepository, { accountId: 'bank', name: 'Banco renombrado', currentBalance: 1000000 });
      expect(s.account('Banco renombrado')).toMatchObject([{ id: 'bank', balance_amount: 1000000 }]);
    } finally { await s.close(); }
  });

  test('the use cases reject non-finite amounts with zero writes', async () => {
    const s = await debitScreen();
    try {
      const before = tables(s.native);
      for (const amount of [Number.NaN, Number.POSITIVE_INFINITY]) {
        await expect(saveDebitCardFromForm(s.accountRepository, { name: 'NaN', currentBalance: amount }))
          .rejects.toThrow(INVALID_INITIAL_BALANCE_MESSAGE);
        await expect(saveDebitCardFromForm(s.accountRepository, { name: 'NaN', currentBalance: 0,
          recurringIncome: { amount, frequency: 'monthly', incomeType: 'salary' } })).rejects.toThrow(INVALID_RECURRING_INCOME_MESSAGE);
      }
      expect(tables(s.native)).toEqual(before);
    } finally { await s.close(); }
    const c = await financialIntegrityFixture({ managed: true });
    try {
      const before = tables(c.native);
      for (const [creditLimit, managementFee, message] of [[Number.NaN, undefined, INVALID_CREDIT_LIMIT_MESSAGE],
        [1000000, Number.NaN, INVALID_MANAGEMENT_FEE_MESSAGE], [1000000, Number.NEGATIVE_INFINITY, INVALID_MANAGEMENT_FEE_MESSAGE]] as const) {
        await expect(saveCreditCardWithAssociations({ repository: c.creditCardRepository,
          input: { name: 'NaN', creditLimit, managementFee } })).rejects.toThrow(message);
      }
      expect(tables(c.native)).toEqual(before);
    } finally { c.native.close(); }
  });

  test('two presses of «Guardar» before the next render save once', async () => {
    const s = await debitScreen();
    try {
      await press(s.view.root, 'Agregar tarjeta debito');
      await type(s.modal(), 'Nombre', 'Cuenta nueva');
      // Temporary triggers count the row writes to accounts (an upsert of a new row is one INSERT; a repeat, one UPDATE).
      s.native.exec(`CREATE TEMP TABLE account_writes (n INTEGER);
        CREATE TEMP TRIGGER account_insert AFTER INSERT ON accounts BEGIN INSERT INTO account_writes VALUES (1); END;
        CREATE TEMP TRIGGER account_update AFTER UPDATE ON accounts BEGIN INSERT INTO account_writes VALUES (1); END;`);
      const save = s.modal().props.onSave as () => Promise<void>;
      await act(async () => { await Promise.all([save(), save()]); });
      expect(s.native.prepare('SELECT count(*) AS n FROM account_writes').all()).toEqual([{ n: 1 }]);
      expect(s.account('Cuenta nueva')).toHaveLength(1);
    } finally { await s.close(); }
  });
});

describe('F1 + F2: the debit form uses the shared COP amount input (screen, real SQLite)', () => {
  async function createDebit(balanceText: string, extra?: (root: ReactTestInstance) => Promise<void>) {
    const s = await debitScreen();
    await press(s.view.root, 'Agregar tarjeta debito');
    await type(s.modal(), 'Nombre', 'Cuenta nueva');
    await type(s.modal(), 'Saldo actual', balanceText);
    if (extra) await extra(s.modal());
    return s;
  }

  test('«1234,56» is shown as «1.234,56» and saved as 1.234,56 (it used to be 123456)', async () => {
    const s = await createDebit('1234,56');
    try {
      expect(field(s.modal(), 'Saldo actual').props.value).toBe('1.234,56');
      await s.save();
      expect(s.messages()).toEqual([]);
      expect(s.account('Cuenta nueva')).toMatchObject([{ balance_amount: 1234.56 }]);
    } finally { await s.close(); }
  });

  test.each([['-50.000', -50000], ['0', 0], ['', 0], ['1.500.000', 1500000]])(
    'an initial balance of «%s» is saved as %p (negative and 0 are valid)', async (text, amount) => {
      const s = await createDebit(text);
      try {
        await s.save();
        expect(s.messages()).toEqual([]);
        expect(s.account('Cuenta nueva')).toMatchObject([{ balance_amount: amount }]);
      } finally { await s.close(); }
    });

  test('an initial balance that is not an amount («-») is rejected with zero writes', async () => {
    const s = await createDebit('-');
    try {
      const before = tables(s.native);
      await s.save();
      expect(s.messages()).toEqual([INVALID_INITIAL_BALANCE_MESSAGE]);
      expect(tables(s.native)).toEqual(before);
      expect(s.modal().props.visible).toBe(true);
    } finally { await s.close(); }
  });

  test('a monthly income of «3.500.000,75» is saved exactly', async () => {
    const s = await createDebit('0', async root => {
      await press(root, 'Mensual');
      await type(root, 'Monto esperado', '3500000,75');
    });
    try {
      expect(field(s.modal(), 'Monto esperado').props.value).toBe('3.500.000,75');
      await s.save();
      expect(s.messages()).toEqual([]);
      const [row] = await s.accountRepository.getAccounts().then(accounts => accounts.filter(a => a.name === 'Cuenta nueva'));
      expect(parseDebitCardMetadata(row!).recurringIncome).toMatchObject({ amount: 3500000.75, frequency: 'monthly' });
    } finally { await s.close(); }
  });

  test.each(['', '0'])('a monthly income of «%s» is rejected with zero writes (F1, precision a)', async incomeText => {
    const s = await createDebit('0', async root => {
      await press(root, 'Mensual');
      await type(root, 'Monto esperado', incomeText);
    });
    try {
      const before = tables(s.native);
      await s.save();
      expect(s.messages()).toEqual([INVALID_RECURRING_INCOME_MESSAGE]);
      expect(tables(s.native)).toEqual(before);
    } finally { await s.close(); }
  });

  test.each([0, 10.005])('editing an account whose stored income is %p asks for a valid income before saving', async stored => {
    const meta = `SMARTFIN_DEBIT_CARD_META:{"bankName":"Banco","recurringIncome":{"amount":${stored},"frequency":"monthly","incomeType":"salary"}}`;
    const s = await debitScreen(`UPDATE accounts SET description = '${meta}' WHERE id = 'bank';`);
    try {
      await act(async () => s.view.root.findByType(DebitCardManageActions).props.onEdit());
      expect(field(s.modal(), 'Monto esperado').props.value).toBe('');
      expect(texts(s.modal())).toContain(INVALID_STORED_INCOME_NOTICE);
      const before = tables(s.native);
      await type(s.modal(), 'Nombre', 'Banco nómina');
      await s.save();
      expect(s.messages()).toEqual([INVALID_RECURRING_INCOME_MESSAGE]);
      expect(tables(s.native)).toEqual(before);
      await type(s.modal(), 'Monto esperado', '2000000');
      await s.save();
      expect(s.account('Banco nómina')).toMatchObject([{ id: 'bank', balance_amount: 1000000 }]);
    } finally { await s.close(); }
  });

  test('regression: renaming an account with a stored income of 1.500.000,50 keeps the income and the balance', async () => {
    const meta = 'SMARTFIN_DEBIT_CARD_META:{"bankName":"Banco","recurringIncome":{"amount":1500000.5,"frequency":"specificDay","incomeType":"salary","dayOfMonth":15}}';
    const s = await debitScreen(`UPDATE accounts SET description = '${meta}' WHERE id = 'bank';`);
    try {
      await act(async () => s.view.root.findByType(DebitCardManageActions).props.onEdit());
      expect(field(s.modal(), 'Monto esperado').props.value).toBe('1.500.000,50');
      await type(s.modal(), 'Nombre', 'Banco nómina');
      await s.save();
      expect(s.messages()).toEqual([]);
      const [row] = (await s.accountRepository.getAccounts()).filter(account => account.id === 'bank');
      expect(row!.balance.amount).toBe(1000000);
      expect(parseDebitCardMetadata(row!).recurringIncome)
        .toEqual({ amount: 1500000.5, dayOfMonth: 15, frequency: 'specificDay', incomeType: 'salary' });
    } finally { await s.close(); }
  });

  test('regression: an edit that only changes the income keeps the balance and stores the income', async () => {
    const s = await editBank('250000.5');
    try {
      await press(s.modal(), 'Mensual');
      await type(s.modal(), 'Monto esperado', '1.000.000');
      await s.save();
      const [row] = (await s.accountRepository.getAccounts()).filter(account => account.id === 'bank');
      expect(row!.balance.amount).toBe(250000.5);
      expect(parseDebitCardMetadata(row!).recurringIncome).toMatchObject({ amount: 1000000, frequency: 'monthly' });
    } finally { await s.close(); }
  });
});

// --- IA: F2 y la precisión de D-S ----------------------------------------------------------------------------------

describe('F2 and D-S through the AI (real SQLite)', () => {
  async function withFixture(run: (f: Awaited<ReturnType<typeof creditCardFixture>>) => Promise<void>) {
    const f = await creditCardFixture();
    f.at(CYCLE_DATES[0]!);
    try { await run(f); } finally { f.native.close(); }
  }
  const plan = (operation: 'create' | 'update', entity: 'debitAccount', fields: Record<string, unknown>, targetId?: string) =>
    ({ version: 1, answeredFields: [], summary: 'IA sintética',
      actions: [{ id: 'action', entity, operation, ...(targetId ? { targetId } : {}), fields }] }) as unknown as AiCommandPlan;

  test('an AI account created with −50.000,25 keeps −50.000,25 (it used to become 0)', () => withFixture(async f => {
    await executeAiCommandPlan(manageSQLiteDatabase(f.database), 'f2-negative',
      plan('create', 'debitAccount', { name: 'Negativa', institutionName: 'Banco IA', initialBalance: -50000.25 }));
    expect(f.native.prepare("SELECT balance_amount FROM accounts WHERE name = 'Negativa'").all()).toEqual([{ balance_amount: -50000.25 }]);
  }));

  test('an AI update with a different balance is rejected with zero writes; the same balance is accepted', () => withFixture(async f => {
    f.native.exec("UPDATE accounts SET balance_amount = -1500.5 WHERE id = 'target';");
    const before = tables(f.native);
    await expect(executeAiCommandPlan(manageSQLiteDatabase(f.database), 'ds-diff',
      plan('update', 'debitAccount', { initialBalance: 0 }, 'target'))).rejects.toThrow(DEBIT_BALANCE_NOT_EDITABLE_MESSAGE);
    expect(tables(f.native)).toEqual(before);
    await executeAiCommandPlan(manageSQLiteDatabase(f.database), 'ds-same',
      plan('update', 'debitAccount', { name: 'Destino IA', initialBalance: -1500.5 }, 'target'));
    expect(f.native.prepare("SELECT name, balance_amount FROM accounts WHERE id = 'target'").all())
      .toEqual([{ name: 'Destino IA', balance_amount: -1500.5 }]);
  }));

  const cardPlan = (operation: 'create' | 'update', fields: Record<string, unknown>) =>
    ({ version: 1, answeredFields: [], summary: 'IA sintética', actions: [{ id: 'action', entity: 'creditCard', operation,
      ...(operation === 'update' ? { targetId: 'card' } : {}), fields }] }) as unknown as AiCommandPlan;

  test.each([1000.005, -1])('an AI card with a management fee of %p is rejected with zero writes (F1)', fee => withFixture(async f => {
    const before = tables(f.native);
    await expect(executeAiCommandPlan(manageSQLiteDatabase(f.database), `fee-${fee}`,
      cardPlan('create', { name: 'Tarjeta IA', bankName: 'Banco IA', creditLimit: 1000000, managementFee: fee })))
      .rejects.toThrow(INVALID_MANAGEMENT_FEE_MESSAGE);
    expect(tables(f.native)).toEqual(before);
  }));

  test('an AI rename keeps a stored fee outside the contract and a stored limit of 0; NULL is written as 0 as before', () => withFixture(async f => {
    f.native.exec(`UPDATE accounts SET credit_limit_amount = 0, description = 'smartfin:credit-card:{"managementFee":1000.005}' WHERE id = 'card';`);
    await executeAiCommandPlan(manageSQLiteDatabase(f.database), 'rename-1', cardPlan('update', { name: 'Visa IA' }));
    const [row] = f.native.prepare("SELECT name, credit_limit_amount, description FROM accounts WHERE id = 'card'").all() as Array<Record<string, unknown>>;
    expect(row).toMatchObject({ name: 'Visa IA', credit_limit_amount: 0 });
    expect(parseCreditCardVisualMetadata(row!.description as string).managementFee).toBe(1000.005);
    // Parity with the code before 1b.3 (financial-reviewer, finding 2; pending owner decision): NULL becomes 0.
    f.native.exec("UPDATE accounts SET credit_limit_amount = NULL WHERE id = 'card';");
    await executeAiCommandPlan(manageSQLiteDatabase(f.database), 'rename-2', cardPlan('update', { name: 'Visa IA 2' }));
    expect(f.native.prepare("SELECT credit_limit_amount FROM accounts WHERE id = 'card'").all()).toEqual([{ credit_limit_amount: 0 }]);
  }));
});

// --- Tarjetas: pantalla real con SQLite real -------------------------------------------------------------------

async function cardScreen(sql = '') {
  const f = await financialIntegrityFixture({ managed: true });
  if (sql) f.native.exec(sql);
  const overview = await getCreditCardsOverview(f.creditCardRepository, f.transactionRepository, FINANCIAL_TEST_DATE);
  jest.mocked(creditCardHooks.useCreditCardsOverview).mockReturnValue({ loading: false, overview });
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  let view!: ReactTestRenderer;
  await act(async () => {
    view = create(<CreditCardsScreen activeTheme="dark" database={f.database} onNavigateToHome={() => {}}
      onNavigateToTransactions={() => {}} onOpenDebitCards={() => {}} onOpenSettings={() => {}} />);
  });
  const modal = () => view.root.findByType(CreditCardFormModal);
  const openCreate = async () => act(async () => view.root.findByType(CreditCardCarousel).props.onAddCard());
  const openEdit = async () => {
    const card = overview.cards.find(candidate => candidate.account.id === 'card')!;
    await act(async () => view.root.findByType(CreditCardCarousel).props.onCardPress(card));
    if (!modal().props.visible) await act(async () => view.root.findByType(CreditCardCarousel).props.onCardPress(card));
  };
  const save = async () => act(async () => modal().props.onSave());
  const close = async () => { await act(async () => view.unmount()); f.native.close(); };
  const messages = () => alert.mock.calls.map(call => call[1]);
  const card = (where: string) => f.native.prepare(`SELECT * FROM accounts WHERE ${where}`).all() as Array<Record<string, unknown>>;
  return { ...f, view, modal, openCreate, openEdit, save, close, messages, card };
}

describe('F1 + F3: the credit card form (screen, real SQLite)', () => {
  async function createCard(limitText: string, feeText = '') {
    const s = await cardScreen();
    await s.openCreate();
    await type(s.modal(), 'Nombre de la Tarjeta', 'Tarjeta nueva');
    await type(s.modal(), 'Cupo Total', limitText);
    if (feeText) await type(s.modal(), 'Cuota de manejo', feeText);
    return s;
  }

  test.each(['', '0', '-5'])('a limit of «%s» is rejected with zero writes (it used to be saved as 0)', async limitText => {
    const s = await createCard(limitText);
    try {
      const before = tables(s.native);
      await s.save();
      expect(s.messages()).toEqual([INVALID_CREDIT_LIMIT_MESSAGE]);
      expect(tables(s.native)).toEqual(before);
      expect(s.modal().props.visible).toBe(true);
    } finally { await s.close(); }
  });

  test('«2500000,50» and a fee of «12345,67» are shown grouped and saved exactly', async () => {
    const s = await createCard('2500000,50', '12345,67');
    try {
      expect(field(s.modal(), 'Cupo Total').props.value).toBe('2.500.000,50');
      expect(field(s.modal(), 'Cuota de manejo').props.value).toBe('12.345,67');
      await s.save();
      expect(s.messages()).toEqual([]);
      const [row] = s.card("name = 'Tarjeta nueva'");
      expect(row).toMatchObject({ credit_limit_amount: 2500000.5, balance_amount: 0, debt_balance_amount: 0 });
      expect(parseCreditCardVisualMetadata(row!.description as string).managementFee).toBe(12345.67);
    } finally { await s.close(); }
  });

  test('regression: «3.000.000» with no fee creates the card as before', async () => {
    const s = await createCard('3000000');
    try {
      await s.save();
      expect(s.messages()).toEqual([]);
      const [row] = s.card("name = 'Tarjeta nueva'");
      expect(row).toMatchObject({ credit_limit_amount: 3000000 });
      expect(parseCreditCardVisualMetadata(row!.description as string).managementFee).toBeUndefined();
    } finally { await s.close(); }
  });

  test('editing a card stored with limit 0 asks for a valid limit; the stored row is not rewritten until then', async () => {
    const s = await cardScreen("UPDATE accounts SET credit_limit_amount = 0 WHERE id = 'card';");
    try {
      await s.openEdit();
      expect(field(s.modal(), 'Cupo Total').props.value).toBe('');
      const before = tables(s.native);
      await type(s.modal(), 'Nombre de la Tarjeta', 'Visa renombrada');
      await s.save();
      expect(s.messages()).toEqual([INVALID_CREDIT_LIMIT_MESSAGE]);
      expect(tables(s.native)).toEqual(before);
      await type(s.modal(), 'Cupo Total', '0');
      await s.save();
      expect(tables(s.native)).toEqual(before);
      await type(s.modal(), 'Cupo Total', '1500000');
      await s.save();
      expect(s.card("id = 'card'")).toMatchObject([{ name: 'Visa renombrada', credit_limit_amount: 1500000 }]);
    } finally { await s.close(); }
  });

  test('a stored limit and fee outside the contract are not shown rounded; the form asks for valid values', async () => {
    const meta = JSON.stringify({ managementFee: 1000.005 });
    const s = await cardScreen(`UPDATE accounts SET credit_limit_amount = 10.005, description = 'smartfin:credit-card:${meta}' WHERE id = 'card';`);
    try {
      await s.openEdit();
      expect(field(s.modal(), 'Cupo Total').props.value).toBe('');
      expect(field(s.modal(), 'Cuota de manejo').props.value).toBe('');
      expect(texts(s.modal())).toContain(STORED_AMOUNT_NOTICES.both);
      const before = tables(s.native);
      await type(s.modal(), 'Cupo Total', '1000000');
      await s.save();
      expect(s.messages()).toEqual([INVALID_MANAGEMENT_FEE_MESSAGE]);
      expect(tables(s.native)).toEqual(before);
      await type(s.modal(), 'Cuota de manejo', '0');
      await s.save();
      const [row] = s.card("id = 'card'");
      expect(row).toMatchObject({ credit_limit_amount: 1000000 });
      expect(parseCreditCardVisualMetadata(row!.description as string).managementFee).toBe(0);
    } finally { await s.close(); }
  });

  test('regression: renaming a card with an exact limit and fee keeps both, the debt and the balances', async () => {
    const meta = JSON.stringify({ managementFee: 25990.5, closingDay: 20, paymentDay: 5 });
    const s = await cardScreen(`UPDATE accounts SET credit_limit_amount = 2500000.5, description = 'smartfin:credit-card:${meta}' WHERE id = 'card';`);
    try {
      await s.openEdit();
      expect(field(s.modal(), 'Cupo Total').props.value).toBe('2.500.000,50');
      expect(field(s.modal(), 'Cuota de manejo').props.value).toBe('25.990,50');
      const before = await s.snapshot();
      await type(s.modal(), 'Nombre de la Tarjeta', 'Visa renombrada');
      await s.save();
      expect(s.messages()).toEqual([]);
      const [row] = s.card("id = 'card'");
      expect(row).toMatchObject({ name: 'Visa renombrada', credit_limit_amount: 2500000.5, balance_amount: 0, debt_balance_amount: 0 });
      expect(parseCreditCardVisualMetadata(row!.description as string)).toMatchObject({ managementFee: 25990.5, closingDay: 20, paymentDay: 5 });
      expect(await s.snapshot()).toEqual(before);
    } finally { await s.close(); }
  });
});

describe('F3 in the missing-card alert of TransactionsScreen (screen, real SQLite)', () => {
  test('an empty limit is rejected with zero writes and the alert stays pending; a valid limit creates the card', async () => {
    const f = await financialIntegrityFixture();
    const alerts = createSqliteCreditCardAlertRepository(f.database);
    await alerts.saveMissingCreditCardAlert({ creditCardHint: 'Ghost' });
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    let view!: ReactTestRenderer;
    await act(async () => {
      view = create(<TransactionsScreen activeTheme="dark" database={f.database} onNavigateToHome={() => {}} onOpenCreditCards={() => {}}
        onOpenDebitCards={() => {}} onOpenSettings={() => {}} onForceRefresh={() => {}} />);
    });
    try {
      await press(view.root, '🔔');
      await press(view.root, 'Ghost');
      const modal = () => view.root.findByType(CreditCardFormModal);
      expect(modal().props.form).toMatchObject({ name: 'Ghost', creditLimit: '' });
      const before = tables(f.native);
      await act(async () => modal().props.onSave());
      expect(alert.mock.calls.map(call => call[1])).toEqual([INVALID_CREDIT_LIMIT_MESSAGE]);
      expect(tables(f.native)).toEqual(before);
      expect(await alerts.getPendingMissingCreditCardAlerts()).toHaveLength(1);
      await type(modal(), 'Cupo Total', '2000000');
      await act(async () => modal().props.onSave());
      expect(f.native.prepare("SELECT credit_limit_amount FROM accounts WHERE name = 'Ghost'").all()).toEqual([{ credit_limit_amount: 2000000 }]);
      expect(await alerts.getPendingMissingCreditCardAlerts()).toEqual([]);
      expect(Toast.show).toHaveBeenLastCalledWith(expect.objectContaining({ text1: 'Tarjeta creada' }));
    } finally { await act(async () => view.unmount()); f.native.close(); }
  });
});
