// Fase 4.2A1, fallo 3: el carrusel de débito enseñaba una cuenta y Modificar o Eliminar actuaban sobre otra. Pantalla real
// sobre SQLite real en Node, datos sintéticos. El gesto real se comprueba en el emulador.
import React from 'react';
import { Alert, FlatList, type AlertButton } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { financialIntegrityFixture, FINANCIAL_TEST_DATE } from './helpers/financialIntegrityFixture';
import { DebitCardsScreen } from '../src/modules/accounts/ui/DebitCardsScreen';
import { DebitCardManageActions, DebitCardQuickActions } from '../src/modules/accounts/ui/components/DebitCardActions';
import { DebitCardFormModal } from '../src/modules/accounts/ui/components/DebitCardFormModal';
import { DebitCardPreview } from '../src/modules/accounts/ui/components/DebitCardPreview';
import type { DebitCardSummary } from '../src/modules/accounts/useCases';

jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));

jest.setTimeout(30000);
beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate', 'setTimeout'] });
  jest.setSystemTime(FINANCIAL_TEST_DATE);
});
afterEach(() => { jest.restoreAllMocks(); jest.useRealTimers(); });

/** Card width (310) + gap (14) of the rail. */
const INTERVAL = 324;

async function setup() {
  const f = await financialIntegrityFixture();
  f.native.exec(`INSERT INTO accounts (id,name,type,status,currency,balance_amount,created_at,updated_at)
    VALUES ('third','Tercera','savingsAccount','active','COP',300,'2026-01-01','2026-01-01');`);
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  const scrollTo = jest.spyOn(FlatList.prototype, 'scrollToOffset').mockImplementation(() => undefined);
  const openDraft = jest.fn();
  let view!: ReactTestRenderer;
  await act(async () => {
    view = create(<DebitCardsScreen activeTheme="dark" database={f.database} onNavigateToHome={() => {}}
      onNavigateToTransactions={() => {}} onOpenCreditCards={() => {}} onOpenSettings={() => {}} onOpenTransactionsDraft={openDraft} />);
  });
  const rail = () => view.root.findByType(FlatList);
  const ids = () => (rail().props.data as DebitCardSummary[]).map(card => card.account.id);
  const selected = () => view.root.findAllByType(DebitCardPreview).filter(card => card.props.selected).map(card => card.props.card.account.id);
  /** A finger drag that leaves the rail at this offset, as Android reports it. */
  const drag = async (x: number) => act(async () => {
    const event = { nativeEvent: { contentOffset: { x, y: 0 } } };
    rail().props.onScrollBeginDrag?.(event);
    rail().props.onScroll?.(event);
  });
  const edited = async () => {
    await act(async () => view.root.findByType(DebitCardManageActions).props.onEdit());
    return view.root.findByType(DebitCardFormModal).props.input.accountId;
  };
  const status = () => Object.fromEntries((f.native.prepare("SELECT id, status FROM accounts WHERE type <> 'creditCard'").all() as
    Array<{ id: string; status: string }>).map(row => [row.id, row.status]));
  const confirmDelete = async () => {
    await act(async () => view.root.findByType(DebitCardManageActions).props.onDelete());
    const buttons = alert.mock.calls.at(-1)![2] as AlertButton[];
    await act(async () => { await buttons.find(button => button.text === 'Eliminar')!.onPress!(); });
  };
  const close = async () => { await act(async () => view.unmount()); f.native.close(); };
  return { view, rail, ids, selected, drag, edited, status, confirmDelete, scrollTo, openDraft, close };
}

test.each([1, 2])('after sliding to card %i, Modificar opens that account', async index => {
  const s = await setup();
  try {
    await s.drag(index * INTERVAL - 20);
    expect(s.selected()).toEqual([s.ids()[index]]);
    expect(await s.edited()).toBe(s.ids()[index]);
  } finally { await s.close(); }
});

test('after sliding, Eliminar closes the visible account and no other', async () => {
  const s = await setup();
  try {
    const [first, second, third] = s.ids() as [string, string, string];
    await s.drag(INTERVAL);
    await s.confirmDelete();
    expect(s.status()).toEqual({ [first]: 'active', [second]: 'closed', [third]: 'active' });
    expect(s.ids()).toEqual([first, third]);
    // The list shows the account that the actions will use next.
    expect(s.selected()).toEqual([first]);
    expect(s.scrollTo).toHaveBeenLastCalledWith(expect.objectContaining({ offset: 0 }));
  } finally { await s.close(); }
});

test('the quick actions use the visible account too', async () => {
  const s = await setup();
  try {
    await s.drag(INTERVAL);
    await act(async () => s.view.root.findByType(DebitCardQuickActions).props.onPayment());
    expect(s.openDraft).toHaveBeenCalledWith({ accountId: s.ids()[1], action: 'payment' });
  } finally { await s.close(); }
});

test('a scroll without a finger (TalkBack, keyboard) selects the visible account too', async () => {
  const s = await setup();
  try {
    await act(async () => s.rail().props.onScroll({ nativeEvent: { contentOffset: { x: INTERVAL, y: 0 } } }));
    expect(await s.edited()).toBe(s.ids()[1]);
  } finally { await s.close(); }
});

test('a drag during the scroll to a tapped card selects where the finger leaves it', async () => {
  const s = await setup();
  try {
    await act(async () => s.view.root.findAllByType(DebitCardPreview)[2]!.props.onPress());
    await s.drag(INTERVAL);
    expect(s.selected()).toEqual([s.ids()[1]]);
  } finally { await s.close(); }
});

test('a new account becomes the visible and selected one, also when the rail was on another card', async () => {
  const s = await setup();
  try {
    await s.drag(2 * INTERVAL);
    await act(async () => s.view.root.findAll(node => node.props.accessibilityLabel === 'Agregar tarjeta debito' && node.props.onPress)[0]!.props.onPress());
    const form = () => s.view.root.findByType(DebitCardFormModal).props;
    await act(async () => form().onChange({ ...form().input, balanceText: '500', name: 'Zeta' }));
    // The rail goes back to the start while the list reloads; the end of that scroll must not replace the new account.
    s.scrollTo.mockImplementationOnce(() => {
      const event = { nativeEvent: { contentOffset: { x: 0, y: 0 } } };
      s.rail().props.onScroll(event);
      s.rail().props.onScroll(event);
    });
    await act(async () => { await form().onSave(); });
    const index = s.ids().length - 1;
    expect(index).toBe(3);
    expect(s.selected()).toEqual([s.ids().find(id => !['bank', 'target', 'third'].includes(id))]);
    expect(s.scrollTo).toHaveBeenLastCalledWith(expect.objectContaining({ offset: s.ids().indexOf(s.selected()[0]!) * INTERVAL }));
  } finally { await s.close(); }
});

test('tapping a partly visible card brings it into view, and that scroll does not select another one on its way', async () => {
  const s = await setup();
  try {
    const target = s.ids()[2]!;
    await act(async () => s.view.root.findAllByType(DebitCardPreview).find(card => card.props.card.account.id === target)!.props.onPress());
    expect(s.scrollTo).toHaveBeenLastCalledWith(expect.objectContaining({ offset: 2 * INTERVAL }));
    await act(async () => s.rail().props.onScroll?.({ nativeEvent: { contentOffset: { x: INTERVAL, y: 0 } } }));
    expect(await s.edited()).toBe(target);
    // Once it arrives, sliding selects again.
    await act(async () => s.rail().props.onScroll({ nativeEvent: { contentOffset: { x: 2 * INTERVAL, y: 0 } } }));
    await s.drag(INTERVAL);
    expect(s.selected()).toEqual([s.ids()[1]]);
  } finally { await s.close(); }
});
