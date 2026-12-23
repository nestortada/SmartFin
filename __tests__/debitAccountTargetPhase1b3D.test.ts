// Fase 1b, etapa 1b.3D «Destino de las acciones de la IA sobre cuentas débito» (decisión E3 del propietario, 2026-12-05).
// E3: las acciones de la IA sobre «cuenta débito» (actualizar y cerrar) solo pueden apuntar a cuentas `bankAccount` o
// `savingsAccount`, y nunca a `account-credit-card-unclassified`. Otra cuenta no es un destino válido: se responde como
// cuenta no encontrada, sin escrituras. Además, `saveDebitCardFromForm` rechaza editar una cuenta que no sea débito.
// No se cambia ningún tipo ni saldo guardado.
// SQLite real en Node, en memoria, con datos sintéticos. En cada rechazo se comparan todas las tablas antes y después y el
// patrimonio y el disponible del dashboard.
import { financialIntegrityFixture, FINANCIAL_TEST_DATE } from './helpers/financialIntegrityFixture';
import { NOT_A_DEBIT_ACCOUNT_MESSAGE, saveDebitCardFromForm, SYSTEM_ACCOUNT_MESSAGE } from '../src/modules/accounts';
import { executeAiCommandPlan } from '../src/modules/transactions/useCases/executeAiCommandPlan';
import { buildClarificationQuestions, normalizeAiCommandPlan } from '../src/modules/transactions/useCases/aiCommandPlanner';
import { UNCLASSIFIED_CREDIT_CARD_ACCOUNT_ID } from '../src/modules/creditCards';
import { manageSQLiteDatabase } from '../src/database/managedSQLite';
import type { AiCommandPlan } from '../src/modules/transactions/types';

jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));

beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate', 'setTimeout'] });
  jest.setSystemTime(FINANCIAL_TEST_DATE);
});
afterEach(() => { jest.restoreAllMocks(); jest.useRealTimers(); });

/** Message of the executor when a target is not among the valid ones (the same as for a missing record). */
const NOT_FOUND_MESSAGE = 'El registro seleccionado ya no existe.';

type Native = { prepare: (sql: string) => { all: (...params: string[]) => unknown[] } };
function tables(native: Native): Record<string, unknown[]> {
  const names = native.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .all() as Array<{ name: string }>;
  return Object.fromEntries(names.map(({ name }) => [name, native.prepare(`SELECT * FROM "${name}" ORDER BY rowid`).all()]));
}
const row = (native: Native, id: string) =>
  (native.prepare('SELECT * FROM accounts WHERE id = ?').all(id) as Array<Record<string, unknown>>)[0]!;

/**
 * The base fixture (`bank` 1.000.000, `target` 0, card `card`) plus, all active: a loan with a debt of 2.000.000, an
 * investment of 400.000, cash of 50.000, a savings account of 300.000 and «Tarjeta por clasificar» (a `bankAccount`).
 */
async function withAccountTypes() {
  const f = await financialIntegrityFixture();
  f.native.prepare(`INSERT INTO accounts
    (id,name,type,status,currency,balance_amount,debt_balance_amount,institution_name,created_at,updated_at)
    VALUES ('loan','Crédito libre inversión','loan','active','COP',0,2000000,'Banco L','2026-01-01','2026-01-01'),
    ('investment','CDT','investment','active','COP',400000,NULL,'Banco I','2026-01-01','2026-01-01'),
    ('cash','Efectivo','cash','active','COP',50000,NULL,NULL,'2026-01-01','2026-01-01'),
    ('savings','Ahorros','savingsAccount','active','COP',300000,NULL,'Banco S','2026-01-01','2026-01-01'),
    ('${UNCLASSIFIED_CREDIT_CARD_ACCOUNT_ID}','Tarjeta por clasificar','bankAccount','active','COP',0,NULL,'Pendiente','2026-01-01','2026-01-01')`).all();
  return f;
}

const aiPlan = (operation: 'update' | 'delete', targetId: string, fields: Record<string, unknown> = {}) =>
  ({ version: 1, answeredFields: [], summary: 'IA sintética',
    actions: [{ id: 'action', entity: 'debitAccount', operation, targetId, fields }] }) as unknown as AiCommandPlan;

const NON_DEBIT_TARGETS = ['loan', 'investment', 'cash', UNCLASSIFIED_CREDIT_CARD_ACCOUNT_ID];

// --- Fallos de hoy (escenarios del propietario) -------------------------------------------------------------------

describe('E3: the AI never updates or closes an account that is not a debit account (real SQLite)', () => {
  test('the AI updates a loan: rejected as not found; the type stays loan and wealth is identical', async () => {
    const f = await withAccountTypes();
    try {
      const before = tables(f.native);
      const wealth = await f.snapshot();
      await expect(executeAiCommandPlan(manageSQLiteDatabase(f.database), 'e3-loan',
        aiPlan('update', 'loan', { name: 'Préstamo' }))).rejects.toThrow(NOT_FOUND_MESSAGE);
      // Before E3 the loan became a `bankAccount`: its debt stopped subtracting and wealth rose by 2.000.000.
      expect(row(f.native, 'loan')).toMatchObject({ type: 'loan', status: 'active', debt_balance_amount: 2000000 });
      expect(tables(f.native)).toEqual(before);
      expect(await f.snapshot()).toEqual(wealth);
    } finally { f.native.close(); }
  });

  test('the AI closes an investment account: rejected as not found; it stays active and wealth is identical', async () => {
    const f = await withAccountTypes();
    try {
      const before = tables(f.native);
      const wealth = await f.snapshot();
      await expect(executeAiCommandPlan(manageSQLiteDatabase(f.database), 'e3-investment',
        aiPlan('delete', 'investment'))).rejects.toThrow(NOT_FOUND_MESSAGE);
      // Before E3 the investment was closed and wealth fell by its 400.000.
      expect(row(f.native, 'investment')).toMatchObject({ type: 'investment', status: 'active', balance_amount: 400000 });
      expect(tables(f.native)).toEqual(before);
      expect(await f.snapshot()).toEqual(wealth);
    } finally { f.native.close(); }
  });

  test.each([
    ['renames', 'update', { name: 'Mi tarjeta' }],
    ['closes', 'delete', {}],
  ] as const)('the AI %s «Tarjeta por clasificar»: rejected as not found with zero writes', async (_label, operation, fields) => {
    const f = await withAccountTypes();
    try {
      const before = tables(f.native);
      const wealth = await f.snapshot();
      await expect(executeAiCommandPlan(manageSQLiteDatabase(f.database), `e3-unclassified-${operation}`,
        aiPlan(operation, UNCLASSIFIED_CREDIT_CARD_ACCOUNT_ID, fields))).rejects.toThrow(NOT_FOUND_MESSAGE);
      expect(row(f.native, UNCLASSIFIED_CREDIT_CARD_ACCOUNT_ID))
        .toMatchObject({ name: 'Tarjeta por clasificar', status: 'active', type: 'bankAccount' });
      expect(tables(f.native)).toEqual(before);
      expect(await f.snapshot()).toEqual(wealth);
    } finally { f.native.close(); }
  });

  test.each(NON_DEBIT_TARGETS.flatMap(id => [['update', id], ['delete', id]] as const))(
    'every non-debit target is rejected with zero writes: %s on %s', async (operation, id) => {
      const f = await withAccountTypes();
      try {
        const before = tables(f.native);
        const wealth = await f.snapshot();
        await expect(executeAiCommandPlan(manageSQLiteDatabase(f.database), `e3-${operation}-${id}`,
          aiPlan(operation, id, operation === 'update' ? { name: 'Otro nombre' } : {}))).rejects.toThrow(NOT_FOUND_MESSAGE);
        expect(tables(f.native)).toEqual(before);
        expect(await f.snapshot()).toEqual(wealth);
      } finally { f.native.close(); }
    });

  test('no write of the plan survives a rejected action: an earlier valid action in the same plan is not kept', async () => {
    const f = await withAccountTypes();
    try {
      const before = tables(f.native);
      const plan = { version: 1, answeredFields: [], summary: 'IA sintética', actions: [
        { id: 'first', entity: 'debitAccount', operation: 'update', targetId: 'bank', fields: { name: 'Banco nómina' } },
        { id: 'second', entity: 'debitAccount', operation: 'update', targetId: 'loan', fields: { name: 'Préstamo' } },
      ] } as unknown as AiCommandPlan;
      await expect(executeAiCommandPlan(manageSQLiteDatabase(f.database), 'e3-plan', plan)).rejects.toThrow(NOT_FOUND_MESSAGE);
      expect(tables(f.native)).toEqual(before);
    } finally { f.native.close(); }
  });
});

describe('E3 in the use case: saveDebitCardFromForm rejects editing an account that is not a debit account', () => {
  test.each(['loan', 'investment', 'cash', 'card'])('editing «%s» is rejected with zero writes', async id => {
    const f = await withAccountTypes();
    try {
      const before = tables(f.native);
      const wealth = await f.snapshot();
      const save = jest.spyOn(f.accountRepository, 'saveAccounts');
      await expect(saveDebitCardFromForm(f.accountRepository, { accountId: id, bankName: 'Banco', name: 'Otro nombre' }))
        .rejects.toThrow(NOT_A_DEBIT_ACCOUNT_MESSAGE);
      expect(save).not.toHaveBeenCalled();
      expect(tables(f.native)).toEqual(before);
      expect(await f.snapshot()).toEqual(wealth);
    } finally { f.native.close(); }
  });
});

describe('«Tarjeta por clasificar» (a bankAccount): E3 covers the AI, D-F3 the form', () => {
  // Inverted in phase 2.2 (owner, 2026-12-15): D-F3(b) replaces the 1b characterization that the form could rename it.
  test('regression: the use case (form path) rejects renaming it, with zero writes (D-F3 b)', async () => {
    const f = await withAccountTypes();
    try {
      const before = tables(f.native);
      await expect(saveDebitCardFromForm(f.accountRepository, { accountId: UNCLASSIFIED_CREDIT_CARD_ACCOUNT_ID, bankName: 'Pendiente', name: 'Por clasificar' }))
        .rejects.toThrow(SYSTEM_ACCOUNT_MESSAGE);
      expect(tables(f.native)).toEqual(before);
      expect(row(f.native, UNCLASSIFIED_CREDIT_CARD_ACCOUNT_ID))
        .toMatchObject({ name: 'Tarjeta por clasificar', type: 'bankAccount', status: 'active', balance_amount: 0 });
    } finally { f.native.close(); }
  });
});

// --- Regresiones: cuentas corrientes y de ahorros ----------------------------------------------------------------

describe('regression: AI actions on checking and savings accounts are unchanged (real SQLite)', () => {
  test.each([['bank', 'bankAccount', 1000000], ['savings', 'savingsAccount', 300000]] as const)(
    'the AI renames «%s»: type, status, balance and wealth are kept', async (id, type, balance) => {
      const f = await withAccountTypes();
      try {
        const wealth = await f.snapshot();
        await executeAiCommandPlan(manageSQLiteDatabase(f.database), `e3-ok-update-${id}`, aiPlan('update', id, { name: 'Renombrada' }));
        expect(row(f.native, id)).toMatchObject({ name: 'Renombrada', type, status: 'active', balance_amount: balance });
        expect(await f.snapshot()).toEqual(wealth);
      } finally { f.native.close(); }
    });

  test.each([['bank', 1000000], ['savings', 300000]] as const)(
    'the AI closes «%s»: it is closed and wealth falls by exactly its balance', async (id, balance) => {
      const f = await withAccountTypes();
      try {
        const wealth = await f.snapshot();
        await executeAiCommandPlan(manageSQLiteDatabase(f.database), `e3-ok-delete-${id}`, aiPlan('delete', id));
        expect(row(f.native, id)).toMatchObject({ status: 'closed', balance_amount: balance });
        const after = await f.snapshot();
        expect(after.wealth).toBe(wealth.wealth - balance);
        expect(after.available).toBe(wealth.available - balance);
      } finally { f.native.close(); }
    });

  test('the use case edits a savings account and keeps its type', async () => {
    const f = await withAccountTypes();
    try {
      const saved = await saveDebitCardFromForm(f.accountRepository, { accountId: 'savings', bankName: 'Banco S', name: 'Ahorros 2' });
      expect(saved.type).toBe('savingsAccount');
      expect(row(f.native, 'savings')).toMatchObject({ name: 'Ahorros 2', type: 'savingsAccount', balance_amount: 300000 });
    } finally { f.native.close(); }
  });
});

// --- Planificador: no ofrece ni resuelve destinos que no sean débito ---------------------------------------------

describe('E3 in the planner: a debit-account action only resolves to, and offers, checking and savings accounts', () => {
  async function planningContext() {
    const f = await withAccountTypes();
    try {
      return { accounts: await f.accountRepository.getAccounts(), categories: [], subcategories: [], transactions: [] };
    } finally { f.native.close(); }
  }

  test.each(NON_DEBIT_TARGETS)('an update aimed at «%s» asks which account, offering only debit accounts', async id => {
    const context = await planningContext();
    const questions = buildClarificationQuestions(aiPlan('update', id, { name: 'Otro' }), context);
    const target = questions.find(question => question.field === 'targetId');
    expect(target).toBeDefined();
    expect(target!.options.map(option => option.value).sort()).toEqual(['bank', 'savings', 'target']);
  });

  test('a name that only matches a non-debit account is not resolved to it', async () => {
    const context = await planningContext();
    const plan = { version: 1, answeredFields: [], summary: 'IA sintética', actions: [
      { id: 'action', entity: 'debitAccount', operation: 'delete', targetName: 'CDT', fields: {} },
    ] } as unknown as AiCommandPlan;
    const normalized = normalizeAiCommandPlan(plan, context);
    expect(normalized.actions[0]!.targetId).toBeUndefined();
    const target = buildClarificationQuestions(normalized, context).find(question => question.field === 'targetId');
    expect(target!.options.map(option => option.value).sort()).toEqual(['bank', 'savings', 'target']);
  });

  test('a debit account sharing its name with an active loan is asked about, and the loan is never offered (D-G7 7(d), phase 3)', async () => {
    const context = await planningContext();
    const loan = context.accounts.find(account => account.id === 'loan')!;
    context.accounts = context.accounts.map(account => account.id === 'loan' ? { ...loan, name: 'Banco' } : account);
    const plan = { version: 1, answeredFields: [], summary: 'IA sintética', actions: [
      { id: 'action', entity: 'debitAccount', operation: 'update', targetName: 'Banco', fields: { name: 'Banco nómina' } },
    ] } as unknown as AiCommandPlan;
    // E3 resolved it to the checking account without asking; the owner's D-G7 7(d) (2026-12-19) asks instead.
    const normalized = normalizeAiCommandPlan(plan, context);
    expect(normalized.actions[0]!.targetId).toBeUndefined();
    const target = buildClarificationQuestions(normalized, context).find(question => question.field === 'targetId');
    expect(target!.options.map(option => option.value).sort()).toEqual(['bank', 'savings', 'target']);
  });

  test('regression: a savings account is resolved by name without a question', async () => {
    const context = await planningContext();
    const plan = { version: 1, answeredFields: [], summary: 'IA sintética', actions: [
      { id: 'action', entity: 'debitAccount', operation: 'update', targetName: 'Ahorros', fields: { name: 'Ahorros 2' } },
    ] } as unknown as AiCommandPlan;
    const normalized = normalizeAiCommandPlan(plan, context);
    expect(normalized.actions[0]!.targetId).toBe('savings');
    expect(buildClarificationQuestions(normalized, context).find(question => question.field === 'targetId')).toBeUndefined();
  });
});
