// Fase 4.2A1, fallo 2 (tabla aprobada por el propietario, 2026-12-23): un punto tecleado al final vale como coma, en medio se
// ignora, y un tercer decimal queda a la vista y no se guarda. Pantallas reales sobre SQLite real en Node, datos
// sintéticos; en cada rechazo se comparan todas las tablas.
import React from 'react';
import { Alert, AppState, Text, TextInput } from 'react-native';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { TransactionsScreenWithAdd } from './helpers/TransactionsScreenWithAdd';
import { financialIntegrityFixture, FINANCIAL_TEST_DATE } from './helpers/financialIntegrityFixture';
import { editCopAmountInput, formatCopAmountInput, parseCopAmountText } from '../src/shared/utils/copAmountInput';
import { TOO_MANY_DECIMALS_MESSAGE } from '../src/shared/utils/copAmountValidation';
import { DebitCardsScreen } from '../src/modules/accounts/ui/DebitCardsScreen';
import { CreditCardsScreen } from '../src/modules/creditCards/ui/CreditCardsScreen';
import { CreditCardCarousel } from '../src/modules/creditCards/ui/components/CreditCardCarousel';
import { CreditCardFormModal } from '../src/modules/creditCards/ui/components/CreditCardFormModal';
import { CreditCardPaymentAction, CreditCardPaymentModal } from '../src/modules/creditCards/ui/components/CreditCardPayment';
import { parseCreditCardVisualMetadata } from '../src/modules/creditCards/useCases/creditCardVisualMetadata';
import { getCreditCardsOverview } from '../src/modules/creditCards/useCases/getCreditCardsOverview';
import * as creditCardHooks from '../src/modules/creditCards/hooks';
import { SubscriptionsScreen } from '../src/modules/subscriptions/ui/SubscriptionsScreen';
import { getSubscriptionApi } from '../src/modules/subscriptions/services/subscriptionRuntime';
import { createSubscriptionApi } from '../src/modules/subscriptions/useCases/createSubscriptionApi';
import { createSqliteSubscriptionRepository } from '../src/modules/subscriptions/repositories/sqliteSubscriptionRepository';
import { createSqliteCategoryRepository, createSqliteSubcategoryRepository } from '../src/modules/categories/repositories';
import { AddTransactionModal } from '../src/modules/transactions/ui/components/AddTransactionModal';
import { CategorizationModal } from '../src/modules/transactions/ui/components/CategorizationModal';
import { TransactionCard } from '../src/modules/transactions/ui/components/TransactionCard';

jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('react-native-toast-message', () => ({ show: jest.fn() }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
jest.mock('../src/modules/creditCards/hooks', () => ({ useCreditCardsOverview: jest.fn() }));
jest.mock('../src/modules/subscriptions/services/subscriptionRuntime', () => ({ getSubscriptionApi: jest.fn() }));

// The first render transforms the whole screen tree; a cold cache (CI) exceeds Jest's 5 s default.
jest.setTimeout(30000);
let alert: jest.SpyInstance;
beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate', 'setTimeout'] });
  jest.setSystemTime(FINANCIAL_TEST_DATE);
  alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  jest.spyOn(AppState, 'addEventListener').mockReturnValue({ remove: jest.fn() });
});
afterEach(() => { jest.restoreAllMocks(); jest.useRealTimers(); });

/** Presses keys one by one («<» = backspace) with the caret `fromEnd` characters before the end. */
function keys(start: string, pressed: string, fromEnd = 0): string {
  return [...pressed].reduce((text, key) => {
    const caret = text.length - fromEnd;
    return editCopAmountInput(text, key === '<'
      ? text.slice(0, caret - 1) + text.slice(caret)
      : text.slice(0, caret) + key + text.slice(caret));
  }, start);
}

describe('editCopAmountInput: approved table', () => {
  test.each([
    ['1500', '1.500', 1500], ['1500.75', '1.500,75', 1500.75], ['1500,75', '1.500,75', 1500.75], ['1500.', '1.500,', 1500],
    ['0.5', '0,5', 0.5], ['-1500.75', '-1.500,75', -1500.75], ['1500.7.5', '1.500,75', 1500.75],
    ['1500.755', '1.500,755', undefined], ['1500,755', '1.500,755', undefined], ['1.500', '1,500', undefined],
    ['1500.755<', '1.500,75', 1500.75],
  ])('typing «%s» shows «%s»', (pressed, text, value) => {
    expect(keys('', pressed)).toBe(text);
    expect(parseCopAmountText(text)).toBe(value);
  });

  test.each([
    ['1.500', '.', 2, '1.500'], ['1.500', '.', 4, '1.500'], ['1.234.567', '.', 2, '1.234.567'], ['1.500,75', '.', 5, '1.500,75'],
    ['1.500,75', '.', 1, '1.500,75'], ['1.500,75', '9', 5, '15.900,75'], ['1.500,75', '9', 1, '1.500,795'],
    ['1.500', '<', 0, '150'], ['1.500,75', '<', 0, '1.500,7'], ['1.500,75', '<', 2, '150.075'], ['1.500', '<', 3, '1.500'],
    ['1.500', '<', 4, '500'], ['12.500.000', '<', 0, '1.250.000'],
  ])('«%s» + «%s» with the caret %i from the end is «%s»', (start, pressed, fromEnd, text) => {
    expect(keys(start, pressed, fromEnd)).toBe(text);
  });

  test.each([
    ['', '1.500', '1.500'], ['', '$ 1.500', '1.500'], ['', '1.500 COP', '1.500'], ['', '1.500.000', '1.500.000'],
    ['', '1.500,75', '1.500,75'], ['', '1500.75', '1.500,75'], ['', '1.50', '1,50'], ['', '1,500', '1,500'],
    ['', '1,500.75', '1,50075'], ['', '1.500.75', '1,50075'], ['1.500', '2.50', '2,50'], ['1.500', '1.50', '150'],
    ['1.500', '1.99', '1,99'], ['12.000', '12.50', '12,50'], ['12.000', '12.5', '12,5'],
    ['1.500', '1500.5', '1.500,5'], ['1.500.000', '1500000.5', '1.500.000,5'],
    // Read as one more key or the shown comma: never saved with another value without being seen.
    ['150', '150.5', '1.505'], ['1,50', '1.500', '1,500'],
    // Same texts as deleting «000,» or typing a dot in the middle of «150»: the dot stays a thousands separator.
    ['20.000,50', '20.50', '2.050'], ['150', '1.50', '150'],
    // Fast typing: the native text still has the dot when the next key arrives.
    ['1.500,', '1.500.7', '1.500,7'], ['1.500,7', '1.500.7', '1.500,7'], ['1.500,7', '1.500.77', '1.500,77'],
  ])('replacing «%s» with «%s» shows «%s»', (previous, next, text) => {
    expect(editCopAmountInput(previous, next)).toBe(text);
  });

  test('fast typing and deleting, with the shown text arriving late, gives the same as slow typing (digits 1-9)', () => {
    // The native field applies a text from the app only if no other key arrived meanwhile.
    const type = (pressed: string, late: () => boolean) => {
      let shown = '';
      let native = '';
      [...pressed].forEach(key => {
        native = key === '<' ? native.slice(0, -1) : native + key;
        shown = editCopAmountInput(shown, native);
        if (!late()) native = shown;
      });
      return shown;
    };
    let seed = 7;
    const random = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
    for (const lateShare of [0.1, 0.5, 1]) for (let run = 0; run < 5000; run++) {
      const pressed = Array.from({ length: 2 + Math.floor(random() * 9) }, () => random() < 0.2 ? '<' : `${1 + Math.floor(random() * 9)}`);
      if (random() < 0.4) pressed.splice(Math.floor(random() * pressed.length), 0, '.');
      const text = pressed.join('');
      expect([text, type(text, () => random() < lateShare)]).toEqual([text, type(text, () => false)]);
    }
  });

  test('formatting a text already shown never changes it, not even an invalid one', () => {
    for (const text of ['1.500', '1.500,', '1.500,75', '1.500,755', '1,500', '-1.500,7']) expect(formatCopAmountInput(text)).toBe(text);
  });
});

// --- Every form: an invalid text stays visible, explains itself and writes nothing ---------------------------------

type Fixture = Awaited<ReturnType<typeof financialIntegrityFixture>>;
function tables(f: Fixture): Record<string, unknown[]> {
  const names = f.native.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .all() as Array<{ name: string }>;
  return Object.fromEntries(names.map(({ name }) => [name, f.native.prepare(`SELECT * FROM "${name}" ORDER BY rowid`).all()]));
}
type Find = () => ReactTestInstance;
const byLabel = (root: Find, label: string): Find => () => {
  const input = root().findAllByType(TextInput).find(node => node.props.accessibilityLabel === label);
  if (input) return input;
  return root().find(node => typeof node.type === 'function' && node.type !== TextInput && node.props.label === label && Boolean(node.props.onChangeText))
    .findByType(TextInput);
};
const byPlaceholder = (root: Find, placeholder: string): Find => () =>
  root().findAllByType(TextInput).find(node => node.props.placeholder === placeholder)!;
async function typeKeys(input: Find, pressed: string) {
  await act(async () => input().props.onChangeText(''));
  for (const key of pressed) await act(async () => input().props.onChangeText(`${input().props.value}${key}`));
}
async function press(root: ReactTestInstance, label: string) {
  let node: ReactTestInstance | null = root.findAll(candidate => candidate.props.accessibilityLabel === label && candidate.props.onPress)[0]
    ?? root.findAllByType(Text).find(text => text.props.children === label) ?? null;
  while (node && !node.props.onPress) node = node.parent;
  if (!node) throw new Error(`No button «${label}»`);
  await act(async () => node!.props.onPress());
}
const noop = () => {};

async function withScreen(render: (f: Fixture) => Promise<React.ReactElement>, run: (f: Fixture, view: ReactTestRenderer) => Promise<void>) {
  const f = await financialIntegrityFixture({ managed: true });
  await f.save({ accountId: 'card', operationType: 'Crédito' });
  const element = await render(f);
  let view!: ReactTestRenderer;
  await act(async () => { view = create(element); });
  try { await run(f, view); } finally { await act(async () => view.unmount()); f.native.close(); }
}
/** Types fast, then an amount with three decimals, saves, and checks the visible text, the message and every table. */
async function rejects(f: Fixture, input: Find, save: () => Promise<void>, message: () => unknown = () => alert.mock.calls.at(-1)?.[1]) {
  // Fast typing: the field still has the old dots and two texts arrive before a render (seen on the API 35 emulator).
  await typeKeys(input, '1500');
  await act(async () => input().props.onChangeText('1.5001'));
  await act(async () => {
    const change = input().props.onChangeText;
    change('1.50012');
    change('1.500123');
  });
  expect(input().props.value).toBe('1.500.123');
  await typeKeys(input, '1500.755');
  expect(input().props.value).toBe('1.500,755');
  const before = tables(f);
  await save();
  expect(message()).toBe(TOO_MANY_DECIMALS_MESSAGE);
  expect(tables(f)).toEqual(before);
  expect(input().props.value).toBe('1.500,755');
}

const transactions = async (f: Fixture) => <TransactionsScreenWithAdd activeTheme="dark" database={f.database} onForceRefresh={noop} />;
const creditCards = async (f: Fixture) => {
  const overview = await getCreditCardsOverview(f.creditCardRepository, f.transactionRepository, FINANCIAL_TEST_DATE);
  jest.mocked(creditCardHooks.useCreditCardsOverview).mockReturnValue({ loading: false, overview });
  return <CreditCardsScreen activeTheme="dark" database={f.database} />;
};
const debitCards = async (f: Fixture) => <DebitCardsScreen activeTheme="dark" database={f.database} onOpenSettings={noop} onOpenTransactionsDraft={noop} />;
const subscriptions = async (f: Fixture) => {
  const never = async () => undefined;
  jest.mocked(getSubscriptionApi).mockResolvedValue(createSubscriptionApi({
    repository: createSqliteSubscriptionRepository(f.database),
    categoryRepository: createSqliteCategoryRepository(f.database),
    subcategoryRepository: createSqliteSubcategoryRepository(f.database),
    reminderService: {
      getStatus: async () => ({ available: true, permission: 'granted' }),
      requestPermission: async () => ({ available: true, permission: 'granted' }),
      schedule: never, cancel: never, cancelAll: never, ensureMaintenance: never,
    },
  }));
  return <SubscriptionsScreen activeTheme="dark" onChanged={noop} onCreateTransaction={noop} />;
};

describe('an amount with three decimals is never saved', () => {
  test('new movement; with two decimals the typed point is saved exactly', () => withScreen(transactions, async (f, view) => {
    const modal: Find = () => view.root.findByType(AddTransactionModal);
    await press(view.root, 'Agregar');
    f.native.exec(`INSERT INTO categories (id,name,type,macro_category,color) VALUES ('fun','Ocio','expense','Vida','#ffffff')`);
    await act(async () => { modal().props.setNewMerchant('Tienda'); modal().props.setNewCategory('fun'); });
    // The last expense was with the card, so the form proposes it: this one is paid from the bank.
    await act(async () => { modal().props.setNewOperationType('Débito'); modal().props.setNewAccount('bank'); });
    const amount = byLabel(modal, 'Importe en pesos');
    const save = async () => act(async () => modal().props.onSave());
    await rejects(f, amount, save);
    // The field keeps what was typed, not 0, and says why it is not saved.
    expect(amount().props.value).toBe('1.500,755');
    expect(modal().findAllByType(Text).some(node => node.props.children === TOO_MANY_DECIMALS_MESSAGE)).toBe(true);
    await typeKeys(amount, '1500.75');
    await save();
    expect(f.native.prepare("SELECT amount FROM transactions WHERE merchant_name = 'Tienda'").all()).toEqual([{ amount: 1500.75 }]);
    expect((await f.snapshot()).balances.bank).toBe(998499.25);
  }));

  test('edited movement', () => withScreen(transactions, async (f, view) => {
    const modal: Find = () => view.root.findByType(AddTransactionModal);
    const card = view.root.findAllByType(TransactionCard)[0]!;
    await act(async () => card.props.onPress(card.props.tx));
    await act(async () => view.root.findByType(CategorizationModal).props.onEditTransaction(card.props.tx));
    await rejects(f, byLabel(modal, 'Importe en pesos'), async () => act(async () => modal().props.onSave()));
  }));

  test('card payment', () => withScreen(creditCards, async (f, view) => {
    const modal: Find = () => view.root.findByType(CreditCardPaymentModal);
    await act(async () => view.root.findByType(CreditCardPaymentAction).props.onPress());
    await rejects(f, byPlaceholder(modal, '0'), async () => act(async () => modal().props.onSave()));
  }));

  test.each(['Cupo Total', 'Cuota de manejo'])('credit card form: %s', label => withScreen(creditCards, async (f, view) => {
    const modal: Find = () => view.root.findByType(CreditCardFormModal);
    await act(async () => view.root.findByType(CreditCardCarousel).props.onAddCard());
    await act(async () => byLabel(modal, 'Nombre de la Tarjeta')().props.onChangeText('Nueva'));
    await act(async () => byLabel(modal, 'Cupo Total')().props.onChangeText('1000000'));
    await rejects(f, byLabel(modal, label), async () => act(async () => modal().props.onSave()));
    await typeKeys(byLabel(modal, label), '1500.75');
    await act(async () => modal().props.onSave());
    const saved = f.native.prepare("SELECT credit_limit_amount AS creditLimit, description FROM accounts WHERE name = 'Nueva'").all()[0] as
      { creditLimit: number; description: string };
    expect(label === 'Cupo Total' ? saved.creditLimit : parseCreditCardVisualMetadata(saved.description).managementFee).toBe(1500.75);
  }));

  test.each(['Cupo Total', 'Cuota de manejo'])('credit card form opened from a movement: %s', label => withScreen(transactions, async (f, view) => {
    const modal: Find = () => view.root.findByType(CreditCardFormModal);
    await act(async () => view.root.findByType(AddTransactionModal).props.onCreateCreditCard());
    await act(async () => byLabel(modal, 'Nombre de la Tarjeta')().props.onChangeText('Nueva'));
    await act(async () => byLabel(modal, 'Cupo Total')().props.onChangeText('1000000'));
    await rejects(f, byLabel(modal, label), async () => act(async () => modal().props.onSave()));
  }));

  test.each(['Saldo actual', 'Monto esperado'])('debit account form: %s', label => withScreen(debitCards, async (f, view) => {
    const root: Find = () => view.root;
    await press(view.root, 'Agregar tarjeta debito');
    await act(async () => byLabel(root, 'Nombre')().props.onChangeText('Cuenta nueva'));
    await press(view.root, 'Mensual');
    await act(async () => byLabel(root, 'Monto esperado')().props.onChangeText('1000'));
    const { DebitCardFormModal } = jest.requireActual('../src/modules/accounts/ui/components/DebitCardFormModal');
    await rejects(f, byLabel(root, label), async () => act(async () => view.root.findByType(DebitCardFormModal).props.onSave()));
    if (label !== 'Saldo actual') {
      // An income that is not asked for does not block.
      await press(view.root, 'No');
    }
    await typeKeys(byLabel(root, 'Saldo actual'), '1500.75');
    await act(async () => view.root.findByType(DebitCardFormModal).props.onSave());
    expect(f.native.prepare("SELECT balance_amount AS balance FROM accounts WHERE name = 'Cuenta nueva'").all())
      .toEqual([{ balance: 1500.75 }]);
  }));

  test('subscription form and the expected amount of one charge', () => withScreen(subscriptions, async (f, view) => {
    const root: Find = () => view.root;
    const shown = () => view.root.findAllByType(Text).map(node => node.props.children).find(text => text === TOO_MANY_DECIMALS_MESSAGE);
    await press(view.root, 'Añadir suscripción');
    await act(async () => byLabel(root, 'Nombre')().props.onChangeText('Netflix'));
    await rejects(f, byLabel(root, 'Importe en COP'), () => press(view.root, 'Crear suscripción'), shown);
    await typeKeys(byLabel(root, 'Importe en COP'), '1500.75');
    await press(view.root, 'Crear suscripción');
    expect(f.native.prepare('SELECT amount FROM recurring_subscriptions').all()).toEqual([{ amount: 1500.75 }]);
    await press(view.root, 'Ver Netflix');
    await press(view.root, 'Editar importe de este cobro');
    await rejects(f, byLabel(root, 'Importe esperado de este cobro'), () => press(view.root, 'Guardar importe de este cobro'), shown);
  }));
});
