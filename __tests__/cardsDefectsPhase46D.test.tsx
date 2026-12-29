// Fase 4.6D, PR 1: what Tarjetas showed that was not true, and what it did not say. Real screens over real SQLite in Node,
// with synthetic data; only native modules are mocked.
import React from 'react';
import { Alert, Text } from 'react-native';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { financialIntegrityFixture, FINANCIAL_TEST_DATE } from './helpers/financialIntegrityFixture';
import { DebitCardsScreen } from '../src/modules/accounts/ui/DebitCardsScreen';
import { DebitCardManageActions } from '../src/modules/accounts/ui/components/DebitCardActions';
import { DebitCardFormModal } from '../src/modules/accounts/ui/components/DebitCardFormModal';
import { DebitCardsHeader } from '../src/modules/accounts/ui/components/DebitCardsScreenStates';
import { MonthlyAnalysis, MovementList } from '../src/modules/accounts/ui/components/DebitCardInsights';
import { CreditCardsScreen } from '../src/modules/creditCards/ui/CreditCardsScreen';
import { CreditCardCarousel } from '../src/modules/creditCards/ui/components/CreditCardCarousel';
import { CreditCardFormModal } from '../src/modules/creditCards/ui/components/CreditCardFormModal';
import { MinimumPaymentCard } from '../src/modules/creditCards/ui/components/CreditCardInsightCards';
import { CreditCardPaymentAction, CreditCardPaymentModal } from '../src/modules/creditCards/ui/components/CreditCardPayment';
import { creditCardsPalettes } from '../src/modules/creditCards/ui/creditCardsPalette';
import type { CreditCardSummary } from '../src/modules/creditCards/types';
import {
  INVALID_CARD_DAY_MESSAGE, ensureUnclassifiedCreditCardAccount, parseCreditCardVisualMetadata, serializeCreditCardVisualMetadata,
} from '../src/modules/creditCards/useCases';
import type { AiCommandPlan } from '../src/modules/transactions/types';
import { applyClarificationAnswer, buildClarificationQuestions } from '../src/modules/transactions/useCases/aiCommandPlanner';
import { executeAiCommandPlan } from '../src/modules/transactions/useCases/executeAiCommandPlan';
import { AddTransactionModal } from '../src/modules/transactions/ui/components/AddTransactionModal';
import { TransactionsScreen } from '../src/modules/transactions/ui/TransactionsScreen';

jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('react-native-toast-message', () => ({ show: jest.fn() }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));

// The first render transforms the whole screen tree; a cold cache (CI) exceeds Jest's 5 s default.
jest.setTimeout(30000);
type Fixture = Awaited<ReturnType<typeof financialIntegrityFixture>>;
let f: Fixture;
let view: ReactTestRenderer | undefined;
let alert: jest.SpyInstance;

beforeEach(async () => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate', 'setTimeout'] });
  jest.setSystemTime(FINANCIAL_TEST_DATE);
  alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  f = await financialIntegrityFixture({ managed: true });
});
afterEach(async () => {
  await act(async () => view?.unmount());
  view = undefined;
  f.native.close();
  jest.restoreAllMocks();
  jest.useRealTimers();
});

const textOf = (node: ReactTestInstance | string): string => typeof node === 'string' ? node : node.children.map(textOf).join('');
const shown = () => view!.root.findAllByType(Text).map(textOf).join('|');
/** Until the read ends; a database that never arrives stays loading. */
async function settle(tries = 50) {
  do await act(async () => { await new Promise<void>(resolve => { setTimeout(resolve, 20); }); });
  while (shown().includes('Cargando') && --tries > 0);
}
const pressLabel = (label: string) => act(async () =>
  view!.root.findAll(node => node.props.accessibilityLabel === label && typeof node.props.onPress === 'function')[0]!.props.onPress());
async function credit(props: Partial<React.ComponentProps<typeof CreditCardsScreen>> = {}) {
  await act(async () => { view = create(<CreditCardsScreen activeTheme="light" database={f.database} {...props} />); });
  await settle();
}
async function debit(props: Partial<React.ComponentProps<typeof DebitCardsScreen>> = {}, tries?: number) {
  await act(async () => { view = create(<DebitCardsScreen activeTheme="light" database={f.database} onOpenSettings={() => undefined}
    onOpenTransactionsDraft={() => undefined} {...props} />); });
  await settle(tries);
}
const setMetadata = (metadata: Parameters<typeof serializeCreditCardVisualMetadata>[0]) =>
  f.native.prepare("UPDATE accounts SET description = ?, credit_limit_amount = 3000000 WHERE id = 'card';").run(serializeCreditCardVisualMetadata(metadata));
const storedMetadata = () => parseCreditCardVisualMetadata(
  (f.native.prepare("SELECT description FROM accounts WHERE id = 'card';").all() as Array<{ description: string }>)[0]!.description);
const creditForm = () => view!.root.findByType(CreditCardFormModal).props;
/** A read that really fails in SQLite, until `works()`. */
function breakReads() {
  f.native.exec('ALTER TABLE accounts RENAME TO accounts_away;');
  return { works: () => f.native.exec('ALTER TABLE accounts_away RENAME TO accounts;') };
}
/** What the app used to make up for the id «card». */
const INVENTED = String(1000 + [...'card'].reduce((sum, letter) => sum + letter.charCodeAt(0), 0));

describe('credit: last digits', () => {
  test('a card without digits shows none and an edit does not store any', async () => {
    setMetadata({ closingDay: 20 });
    await credit();
    expect(shown()).not.toContain('****');
    await pressLabel('Editar Visa');
    expect(creditForm().form.lastFourDigits).toBe('');
    await act(async () => creditForm().onSave());
    expect(alert).not.toHaveBeenCalled();
    expect(storedMetadata()).toEqual({ closingDay: 20 });
  });

  test('digits that the app had made up are hidden and leave with the next save; the written ones stay', async () => {
    setMetadata({ lastFourDigits: INVENTED });
    await credit();
    expect(shown()).not.toContain(INVENTED);
    await pressLabel('Editar Visa');
    expect(creditForm().form.lastFourDigits).toBe('');
    await act(async () => creditForm().onSave());
    expect(storedMetadata().lastFourDigits).toBeUndefined();
    await act(async () => view!.unmount());

    setMetadata({ lastFourDigits: '7788' });
    await credit();
    expect(shown()).toContain('**** **** **** 7788');
    expect(view!.root.findAll(node => /^Visa,.*terminada en 7788, tarjeta/.test(String(node.props.accessibilityLabel))).length).toBeGreaterThan(0);
    await pressLabel('Editar Visa');
    await act(async () => creditForm().onSave());
    expect(storedMetadata().lastFourDigits).toBe('7788');
  });
});

test.each([['closingDay', '0'], ['closingDay', '99'], ['paymentDay', '32'], ['paymentDay', '0']] as const)(
  'credit: a %s of %s is rejected without writing; 31 is saved', async (field, day) => {
    setMetadata({ closingDay: 20, paymentDay: 5 });
    await credit();
    await pressLabel('Editar Visa');
    await act(async () => creditForm().onChange({ ...creditForm().form, [field]: day }));
    await act(async () => creditForm().onSave());
    expect(alert).toHaveBeenLastCalledWith('SmartFin', INVALID_CARD_DAY_MESSAGE);
    expect(storedMetadata()).toEqual({ closingDay: 20, paymentDay: 5 });
    await act(async () => creditForm().onChange({ ...creditForm().form, [field]: '31' }));
    await act(async () => creditForm().onSave());
    expect(storedMetadata()[field]).toBe(31);
  });

test('Movements: its card form rejects the day too, and creates no card', async () => {
  const cards = () => f.native.prepare("SELECT id FROM accounts WHERE type = 'creditCard';").all().length;
  const before = cards();
  await act(async () => { view = create(<TransactionsScreen activeTheme="light" database={f.database}
    initialDraft={{ action: 'create', accountId: '' }} onForceRefresh={() => undefined} />); });
  await settle();
  await act(async () => view!.root.findByType(AddTransactionModal).props.onCreateCreditCard());
  await act(async () => creditForm().onChange({ ...creditForm().form, name: 'Oro', creditLimit: '1000000', closingDay: '99' }));
  await act(async () => creditForm().onSave());
  expect(alert).toHaveBeenLastCalledWith('SmartFin', INVALID_CARD_DAY_MESSAGE);
  expect(cards()).toBe(before);
  await act(async () => creditForm().onChange({ ...creditForm().form, closingDay: '31' }));
  await act(async () => creditForm().onSave());
  expect(cards()).toBe(before + 1);
});

describe('the AI assistant keeps the same rules', () => {
  const plan = (operation: 'create' | 'update', fields: Record<string, unknown>) => ({ version: 1, answeredFields: [], summary: 'Tarjeta sintética',
    actions: [{ id: 'one', entity: 'creditCard', operation, ...(operation === 'update' ? { targetId: 'card' } : {}), fields }] }) as unknown as AiCommandPlan;
  const run = (id: string, value: AiCommandPlan) => executeAiCommandPlan(f.database, id, value);
  const context = async () => ({ accounts: await f.accountRepository.getAccounts(), categories: [], subcategories: [], transactions: [] });

  test.each([['closingDay', 0], ['closingDay', 45], ['paymentDay', 15.5]] as const)('a %s of %s is asked again and never written', async (field, day) => {
    setMetadata({ closingDay: 20, paymentDay: 5 });
    const cards = () => f.native.prepare("SELECT * FROM accounts WHERE type = 'creditCard' ORDER BY id;").all();
    const before = cards();
    for (const wrong of [plan('update', { [field]: day }), plan('create', { name: 'Oro', creditLimit: 1000000, [field]: day })]) {
      const asked = buildClarificationQuestions(wrong, await context()).filter(question => question.field === field);
      expect(asked).toHaveLength(1);
      expect(asked[0]!.prompt).toContain(`«${day}» no es un día del 1 al 31`);
      expect(() => applyClarificationAnswer(wrong, asked[0]!, '32', { accounts: [], categories: [], subcategories: [], transactions: [] })).toThrow(INVALID_CARD_DAY_MESSAGE);
      await expect(run('wrong', wrong)).rejects.toThrow(INVALID_CARD_DAY_MESSAGE);
    }
    expect(cards()).toEqual(before);

    const wrong = plan('update', { [field]: day });
    const [question] = buildClarificationQuestions(wrong, await context());
    const answered = applyClarificationAnswer(wrong, question!, '31', await context());
    expect(buildClarificationQuestions(answered, await context())).toEqual([]);
    await run('right', answered);
    expect(storedMetadata()).toEqual({ closingDay: 20, paymentDay: 5, [field]: 31 });
  });

  test('«No aplica» keeps the stored day', async () => {
    setMetadata({ closingDay: 20 });
    const wrong = plan('update', { closingDay: 45 });
    const [question] = buildClarificationQuestions(wrong, await context());
    const answered = applyClarificationAnswer(wrong, question!, '__none__', await context());
    expect(buildClarificationQuestions(answered, await context())).toEqual([]);
    await run('none', answered);
    expect(storedMetadata()).toEqual({ closingDay: 20 });
  });

  test('an edit drops the digits that the app had made up and keeps the written ones', async () => {
    setMetadata({ closingDay: 20, lastFourDigits: INVENTED });
    await run('invented', plan('update', { name: 'Visa Oro' }));
    expect(storedMetadata()).toEqual({ closingDay: 20 });
    setMetadata({ lastFourDigits: '7788' });
    await run('written', plan('update', { name: 'Visa Plata' }));
    expect(storedMetadata().lastFourDigits).toBe('7788');
  });
});

test('credit: the carousel says which card is selected, and its «+» has a name', async () => {
  f.native.exec(`INSERT INTO accounts (id,name,type,status,currency,balance_amount,debt_balance_amount,institution_name,created_at,updated_at)
    VALUES ('second','Oro','creditCard','active','COP',0,0,'Banco Sur','2026-02-01','2026-02-01')`);
  await credit({ initialCardId: 'second' });
  const cards = () => view!.root.findByType(CreditCardCarousel).findAll(node => typeof node.type === 'string' && node.props.accessibilityRole === 'button')
    .map(node => [node.props.accessibilityLabel, node.props.accessibilityState?.selected]);
  const position = (view!.root.findByType(CreditCardCarousel).props.cards as CreditCardSummary[]).findIndex(card => card.account.id === 'second') + 1;
  expect(cards()).toHaveLength(3);
  expect(cards()).toEqual(expect.arrayContaining([
    [`Oro, Banco Sur, tarjeta ${position} de 2`, true],
    [expect.stringMatching(/^Visa.*, tarjeta \d de 2$/), false],
    ['Agregar tarjeta de crédito', undefined],
  ]));
});

test('credit: a failed read is not «No hay tarjetas activas», and «Reintentar» reads again', async () => {
  const { works } = breakReads();
  await credit();
  expect(shown()).toContain('No se pudieron leer tus tarjetas. Tus datos no cambiaron.');
  expect(shown()).not.toContain('No hay tarjetas activas');
  works();
  await pressLabel('Reintentar');
  await settle();
  expect(shown()).not.toContain('No se pudieron leer');
  expect(view!.root.findAllByType(CreditCardCarousel)).toHaveLength(1);
});

test('credit: a debt that the minimum does not reduce has no months nor interest', async () => {
  const card = (amortizable: boolean) => ({ account: { currency: 'COP' }, minimumPaymentSimulation: { additionalInterest: 12000, amortizable, balance: 100000,
    minimumPayment: 10000, monthlyInterestRate: 0.12, monthsToPayOff: amortizable ? 9 : undefined } }) as CreditCardSummary;
  await act(async () => { view = create(<MinimumPaymentCard card={card(false)} palette={creditCardsPalettes.light} />); });
  expect(shown()).toContain('Con ese pago la deuda no baja');
  expect(shown()).not.toMatch(/meses|12\.000|36/);
  await act(async () => view!.update(<MinimumPaymentCard card={card(true)} palette={creditCardsPalettes.light} />));
  expect(shown()).toContain('9 meses');
});

test('credit: the source accounts of a payment say their bank', async () => {
  f.native.exec("UPDATE accounts SET institution_name = 'Banco Norte' WHERE id = 'bank'; UPDATE accounts SET institution_name = NULL WHERE id = 'target';");
  await f.save({ accountId: 'card', amount: 50000, operationType: 'Crédito' });
  await credit();
  await act(async () => view!.root.findByType(CreditCardPaymentAction).props.onPress());
  const texts = view!.root.findByType(CreditCardPaymentModal).findAllByType(Text).map(textOf);
  expect(texts.filter(text => text.startsWith('Banco Norte · $'))).toHaveLength(1);
});

describe('closing says what it leaves behind, without blocking', () => {
  const confirm = () => alert.mock.calls.at(-1)! as [string, string, Array<{ text: string; onPress?: () => Promise<void> }>];
  const status = (id: string) => (f.native.prepare('SELECT status FROM accounts WHERE id = ?;').all(id) as Array<{ status: string }>)[0]!.status;

  test('credit: counts the purchases to classify that look like the card, not the cancelled ones', async () => {
    const pendingId = await ensureUnclassifiedCreditCardAccount(f.accountRepository);
    const add = (id: string, hint: string, state: string) => f.native.prepare(`INSERT INTO transactions (id, amount, currency, description, merchant_name, date,
      civil_date, date_precision, account_id, type, direction, status, payment_method, credit_card_hint, created_at, updated_at)
      VALUES (?, 1000, 'COP', 'Compra', 'Compra', '2026-10-01', '2026-10-01', 'date', ?, 'expense', 'outflow', ?, 'credit', ?, '2026-10-01', '2026-10-01');`)
      .run(id, typeof pendingId === 'string' ? pendingId : (pendingId as { id: string }).id, state, hint);
    add('a', 'Visa', 'posted');
    add('b', 'Visa del banco', 'posted');
    add('c', 'Visa', 'cancelled');
    add('d', 'Otra', 'posted');
    await credit({ initialCardId: 'card' });
    await pressLabel('Editar Visa');
    await act(async () => creditForm().onDelete());
    expect(confirm()[1]).toContain('Hay 2 compras por clasificar que pueden ser de esta tarjeta');
    await act(async () => { await confirm()[2].find(button => button.text === 'Eliminar')!.onPress!(); });
    expect(status('card')).toBe('closed');
  });

  test('credit: without them it says nothing more', async () => {
    await credit({ initialCardId: 'card' });
    await pressLabel('Editar Visa');
    await act(async () => creditForm().onDelete());
    expect(confirm()[1]).toBe('La tarjeta se ocultará de tus tarjetas activas.');
  });

  test('debit: says the balance that stops counting; with 0 it does not', async () => {
    await debit();
    const selected = view!.root.findByType(MonthlyAnalysis).props.card.account;
    await act(async () => view!.root.findByType(DebitCardManageActions).props.onDelete());
    expect(selected.balance.amount).toBeGreaterThan(0);
    expect(confirm()[1]).toMatch(/Su saldo de \$\s[\d.]+ dejará de contar/);
    await act(async () => view!.unmount());
    f.native.exec("UPDATE accounts SET balance_amount = 0 WHERE type <> 'creditCard';");
    await debit();
    await act(async () => view!.root.findByType(DebitCardManageActions).props.onDelete());
    expect(confirm()[1]).not.toContain('saldo');
  });
});

describe('debit', () => {
  test('opens with the form only when Home asks for it', async () => {
    await debit();
    expect(view!.root.findByType(DebitCardFormModal).props.visible).toBe(false);
    await act(async () => view!.unmount());
    await debit({ startWithForm: true });
    const { input, visible } = view!.root.findByType(DebitCardFormModal).props;
    expect([visible, input.accountId]).toEqual([true, undefined]);
  });

  test('neither loading nor a failed read shows a balance of 0 or «No hay tarjetas»', async () => {
    const total = () => view!.root.findByType(DebitCardsHeader).props.totalAvailable;
    await debit({ database: undefined }, 1);
    expect(total()).toBeUndefined();
    expect(shown()).toContain('Cargando');
    expect(shown()).not.toMatch(/No hay tarjetas|\$/);
    await act(async () => view!.unmount());

    const { works } = breakReads();
    await debit();
    expect(shown()).toContain('No se pudieron leer tus cuentas. Tus datos no cambiaron.');
    expect(shown()).not.toMatch(/No hay tarjetas|\$/);
    works();
    await pressLabel('Reintentar');
    await settle();
    expect(total()).toBeGreaterThan(0);
  });

  test('a database that did not open says so in both screens', async () => {
    await debit({ database: undefined, databaseFailed: true });
    expect(shown()).toContain('No se pudo abrir la base de datos');
    expect(shown()).not.toMatch(/Cargando|No hay tarjetas/);
    await act(async () => view!.unmount());
    await credit({ database: undefined, databaseFailed: true });
    expect(shown()).toContain('No se pudo abrir la base de datos');
    expect(shown()).not.toMatch(/Cargando|No hay tarjetas/);
  });

  test('the month counts its own movements, separates own transfers, and the rows are in Spanish', async () => {
    const move = (id: string, day: string, amount: number, type: string, direction: string) => f.native.prepare(`INSERT INTO transactions
      (id, amount, currency, description, date, civil_date, date_precision, account_id, target_account_id, type, direction, status, payment_method, created_at, updated_at)
      VALUES (?, ?, 'COP', ?, ?, ?, 'date', 'bank', ?, ?, ?, 'posted', 'debit', '2026-01-01', '2026-01-01');`)
      .run(id, amount, id, day, day, type === 'internalTransfer' ? 'target' : null, type, direction);
    const month = FINANCIAL_TEST_DATE.toISOString().slice(0, 7);
    move('sueldo', `${month}-01`, 700000, 'income', 'inflow');
    move('recibida', `${month}-01`, 30000, 'internalTransfer', 'inflow');
    move('viejo', '2025-03-05', 9000, 'expense', 'outflow');
    await debit();
    const card = () => view!.root.findByType(MonthlyAnalysis).props.card;
    if (card().account.id !== 'bank') throw Error('the fixture no longer lists «bank» first');
    const texts = view!.root.findByType(MonthlyAnalysis).findAllByType(Text).map(node => textOf(node).replace(/\s/g, ' '));
    const value = (label: string) => texts[texts.indexOf(label) + 1];
    expect([value('Ingresos'), value('Recibido de tus cuentas'), value('Movimientos')]).toEqual(['$ 700.000', '$ 30.000', '2']);
    const rows = view!.root.findByType(MovementList).findAllByType(Text).map(textOf);
    expect(rows).toContain('Pago · 5 mar 2025');
    expect(rows.join('|')).toContain('Transferencia recibida · 1 ');
    expect(rows.join('|')).not.toMatch(/topUp|payment|income/);
  });
});
