// Stage 4.5 (docs/fase-4/PLAN.md): closing a form asks only when the person typed something, and does nothing while a
// save runs. Real screens on real SQLite in Node, synthetic data; Android Back reaches a modal through onRequestClose.
import React from 'react';
import { Alert, Modal, Text, TextInput, ToastAndroid } from 'react-native';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { DebitCardsScreen } from '../src/modules/accounts/ui/DebitCardsScreen';
import { DebitCardFormModal } from '../src/modules/accounts/ui/components/DebitCardFormModal';
import { DebitCardManageActions } from '../src/modules/accounts/ui/components/DebitCardActions';
import { CategoriesScreen } from '../src/modules/categories';
import { CreditCardsScreen } from '../src/modules/creditCards/ui/CreditCardsScreen';
import { CreditCardCarousel } from '../src/modules/creditCards/ui/components/CreditCardCarousel';
import { CreditCardFormModal } from '../src/modules/creditCards/ui/components/CreditCardFormModal';
import { CreditCardPaymentAction, CreditCardPaymentModal } from '../src/modules/creditCards/ui/components/CreditCardPayment';
import { SecuritySection } from '../src/modules/settings/ui/components/SecuritySection';
import { AiAssistantSection } from '../src/modules/settings/ui/components/AiAssistantSection';
import { TransactionsScreen } from '../src/modules/transactions/ui/TransactionsScreen';
import { AiAssistantScreen } from '../src/modules/transactions/ui/AiAssistantScreen';
import { createSqliteAiDraftRepository } from '../src/modules/transactions/repositories/sqliteAiDraftRepository';
import { AddTransactionModal } from '../src/modules/transactions/ui/components/AddTransactionModal';
import { CategorizationModal } from '../src/modules/transactions/ui/components/CategorizationModal';
import { MovementSwitch } from '../src/modules/transactions/ui/components/MovementSwitch';
import { InstallmentPickerModal } from '../src/modules/transactions/ui/components/FilterModals';
import { TransactionCard } from '../src/modules/transactions/ui/components/TransactionCard';
import { createWriteGuard, ScreenNavigationContext, WriteGuardContext, type ScreenNavigation } from '../src/shared/hooks';
import { financialIntegrityFixture, FINANCIAL_TEST_DATE } from './helpers/financialIntegrityFixture';
import { TransactionsScreenWithAdd } from './helpers/TransactionsScreenWithAdd';

jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('react-native-toast-message', () => ({ show: jest.fn() }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));

jest.setTimeout(30_000);
let alert: jest.SpyInstance;
beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate', 'setTimeout'] });
  jest.setSystemTime(FINANCIAL_TEST_DATE);
  alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
});
afterEach(() => { jest.restoreAllMocks(); jest.useRealTimers(); });

test('the guard asks only with a draft, leaves only on «Descartar» and ignores exits while a write runs', async () => {
  const guard = createWriteGuard();
  const exit = jest.fn();
  guard.leave(false, exit);
  expect(exit).toHaveBeenCalledTimes(1);
  guard.leave(true, exit);
  expect(exit).toHaveBeenCalledTimes(1);
  expect(alert.mock.lastCall[2].map((button: { text: string }) => button.text)).toEqual(['Seguir editando', 'Descartar']);
  alert.mock.lastCall[2][1].onPress();
  expect(exit).toHaveBeenCalledTimes(2);
  alert.mockClear();
  const notice = jest.spyOn(ToastAndroid, 'show').mockImplementation(() => undefined);
  await guard.write(async () => { guard.leave(false, exit); guard.leave(true, exit); });
  expect(notice).toHaveBeenCalledTimes(2); // The person knows why nothing happens.
  expect(exit).toHaveBeenCalledTimes(2);
  expect(alert).not.toHaveBeenCalled();
});

type Form = { root: ReactTestInstance; open: () => Promise<void>; type: () => void };
const press = (node: ReactTestInstance, handler: string, ...args: unknown[]) => act(async () => node.props[handler](...args));
const pressText = (view: ReactTestRenderer, label: string, last = false) => {
  let node = view.root.findAll(item => item.type === Text && [item.props.children].flat().join('') === label).at(last ? -1 : 0)!;
  while (!node.props.onPress) node = node.parent!;
  return press(node, 'onPress');
};
const forms: [name: string, screen: 'movements' | 'credit' | 'debit' | 'categories', form: (view: ReactTestRenderer) => Form][] = [
  ['a new movement, with its account and category filled in by the app', 'movements', view => {
    const root = view.root.findByType(AddTransactionModal);
    return { root, open: () => pressText(view, 'Agregar'), type: () => root.props.setNewAmount('5000') };
  }],
  ['the category form', 'categories', view => ({
    root: view.root,
    open: () => pressText(view, 'Editar'),
    type: () => view.root.findAllByType(TextInput)[0]!.props.onChangeText('Otra'),
  })],
  ['a card created from a new movement', 'movements', view => {
    const root = view.root.findByType(CreditCardFormModal);
    return {
      root,
      open: () => press(view.root.findByType(AddTransactionModal), 'onCreateCreditCard'),
      type: () => root.props.onChange({ ...root.props.form, name: 'Otra' }),
    };
  }],
  ['editing a movement', 'movements', view => {
    const root = view.root.findByType(AddTransactionModal);
    return {
      root,
      open: async () => {
        const { props } = view.root.findAllByType(TransactionCard)[0]!;
        await press(view.root.findAllByType(TransactionCard)[0]!, 'onPress', props.tx);
        const edit = view.root.findAll(node => typeof node.props.onEditTransaction === 'function')[0]!;
        await press(edit, 'onEditTransaction', props.tx);
      },
      type: () => root.props.setNewNotes('otra nota'),
    };
  }],
  ['the category of a movement', 'movements', view => {
    const root = view.root.findByType(CategorizationModal);
    const { tx } = view.root.findAllByType(TransactionCard)[0]!.props;
    return {
      root,
      open: () => press(view.root.findAllByType(TransactionCard)[0]!, 'onPress', tx),
      type: () => root.findByType(MovementSwitch).props.onChange(true),
    };
  }],
  ['the installments', 'movements', view => {
    const root = view.root.findByType(InstallmentPickerModal);
    return {
      root,
      open: async () => {
        const { tx } = view.root.findAllByType(TransactionCard)[0]!.props;
        await press(view.root.findAllByType(TransactionCard)[0]!, 'onPress', tx);
        await press(view.root.findByType(CategorizationModal), 'onEditInstallments', tx);
      },
      type: () => root.props.onChangeInstallmentCount('6'),
    };
  }],
  ['the card form', 'credit', view => {
    const root = view.root.findByType(CreditCardFormModal);
    const carousel = view.root.findByType(CreditCardCarousel);
    return { root, open: () => press(carousel, 'onCardPress', carousel.props.cards[0]), type: () => root.props.onChange({ ...root.props.form, name: 'Otra' }) };
  }],
  ['the card payment, with its amount filled in by the app', 'credit', view => {
    const root = view.root.findByType(CreditCardPaymentModal);
    return { root, open: () => press(view.root.findByType(CreditCardPaymentAction), 'onPress'), type: () => root.props.onAmountChange('5000') };
  }],
  ['the debit account form', 'debit', view => {
    const root = view.root.findByType(DebitCardFormModal);
    return { root, open: () => press(view.root.findByType(DebitCardManageActions), 'onEdit'), type: () => root.props.onChange({ ...root.props.input, name: 'Otra' }) };
  }],
];

test.each(forms)('Back closes %s without a question if untouched, and asks if it was changed', async (_name, screen, locate) => {
  const f = await financialIntegrityFixture({ managed: true });
  f.native.exec(`INSERT INTO categories (id,name,type,macro_category,color) VALUES ('fun','Ocio','expense','Vida','#ffffff')`);
  await f.save({ accountId: 'card', operationType: 'Crédito' });
  const guard = createWriteGuard();
  const props = { activeTheme: 'dark', database: f.database } as const;
  let view!: ReactTestRenderer;
  await act(async () => {
    view = create(<WriteGuardContext.Provider value={guard}>{screen === 'movements' ? <TransactionsScreenWithAdd {...props} onForceRefresh={() => undefined} />
      : screen === 'credit' ? <CreditCardsScreen {...props} />
        : screen === 'categories' ? <CategoriesScreen {...props} onNavigateBack={() => undefined} />
          : <DebitCardsScreen {...props} onOpenSettings={() => undefined} onOpenTransactionsDraft={() => undefined} />}</WriteGuardContext.Provider>);
  });
  try {
    const form = locate(view);
    const modal = () => form.root.findAllByType(Modal)[0];
    const isOpen = () => modal()?.props.visible === true;
    const back = () => act(async () => modal()!.props.onRequestClose());
    await form.open();
    expect(isOpen()).toBe(true);
    await back();
    expect(alert).not.toHaveBeenCalled();
    expect(isOpen()).toBe(false);
    await form.open();
    await act(async () => form.type());
    // While something is being saved the form stays, without a question.
    jest.spyOn(ToastAndroid, 'show').mockImplementation(() => undefined);
    await guard.write(back);
    expect(alert).not.toHaveBeenCalled();
    expect(isOpen()).toBe(true);
    await back();
    expect(alert).toHaveBeenCalledTimes(1);
    expect(isOpen()).toBe(true);
    await act(async () => alert.mock.lastCall[2][1].onPress());
    expect(isOpen()).toBe(false);
  } finally { await act(async () => view.unmount()); f.native.close(); }
});

test('creating a card from a new movement keeps its date and its draft', async () => {
  const f = await financialIntegrityFixture({ managed: true });
  let view!: ReactTestRenderer;
  await act(async () => {
    view = create(<TransactionsScreen activeTheme="dark" database={f.database} onForceRefresh={() => undefined}
      initialDraft={{ accountId: 'bank', action: 'payment' }} />);
  });
  try {
    const form = () => view.root.findByType(AddTransactionModal).props;
    await act(async () => { form().setNewAmount('5000'); form().setNewDate('2026-10-02'); });
    await act(async () => form().onCreateCreditCard());
    await act(async () => view.root.findByType(CreditCardFormModal).props.onClose());
    expect(form()).toMatchObject({ visible: true, newAmount: '5000', newDate: '2026-10-02' });
    await act(async () => form().onClose());
    expect(alert).toHaveBeenCalledTimes(1);
  } finally { await act(async () => view.unmount()); f.native.close(); }
});

test('the assistant asks before losing a correction not sent or a value being edited', async () => {
  const f = await financialIntegrityFixture({ managed: true });
  f.native.exec("INSERT INTO categories VALUES ('fun','Ocio','expense','entertainment','#000')");
  const at = FINANCIAL_TEST_DATE.toISOString();
  await createSqliteAiDraftRepository(f.database).saveActiveDraft({
    id: 'review', rawInput: 'Netflix', phase: 'review', messages: [], clarificationHistory: [], createdAt: at, updatedAt: at,
    plan: { version: 1, summary: 'Netflix', answeredFields: ['netflix.subcategoryId'], actions: [{ id: 'netflix', entity: 'subscription', operation: 'create', fields: {
      name: 'Netflix', merchantName: 'Netflix', amount: 44900, accountId: 'bank', categoryId: 'fun', subcategoryId: null,
      anchorDate: '2026-10-31', billingDay: 31, periodicity: 'monthly', remindersEnabled: false,
    } }] },
  });
  let view!: ReactTestRenderer;
  await act(async () => {
    view = create(<AiAssistantScreen accessLocked={false} activeTheme="dark" aiEnabled database={f.database}
      onAiConsentChange={async () => undefined} onBack={() => undefined} onCommitted={() => undefined} />);
  });
  const shows = (label: string) => view.root.findAll(node => node.type === Text && [node.props.children].flat().join('') === label).length > 0;
  const discard = () => act(async () => alert.mock.lastCall[2][1].onPress());
  try {
    await pressText(view, 'Responder/Corregir');
    await pressText(view, 'Cancelar');
    expect(alert).not.toHaveBeenCalled();
    await pressText(view, 'Responder/Corregir');
    await act(async () => view.root.findAllByType(TextInput)[0]!.props.onChangeText('cambia la fecha'));
    await pressText(view, 'Cancelar');
    expect(alert).toHaveBeenCalledTimes(1);
    expect(shows('Enviar corrección')).toBe(true);
    await discard();
    expect(shows('Enviar corrección')).toBe(false);
    await pressText(view, '$44.900 COP');
    const editor = () => view.root.findAllByType(Modal).find(modal => modal.props.visible && modal.findAllByType(TextInput).length > 0);
    await act(async () => editor()!.findByType(TextInput).props.onChangeText('50000'));
    await act(async () => editor()!.props.onRequestClose());
    expect(alert).toHaveBeenCalledTimes(2);
    expect(editor()).toBeDefined();
    await discard();
    expect(editor()).toBeUndefined();
  } finally { await act(async () => view.unmount()); f.native.close(); }
});

test('a PIN or a Gemini key being typed counts as a draft of the settings screen', async () => {
  const screens: { current: ScreenNavigation }[] = [];
  const host = { register: (value: { current: ScreenNavigation }) => { screens.push(value); return () => undefined; }, setBarHidden: () => undefined };
  const hasDraft = () => screens.some(screen => screen.current.hasDraft);
  let view!: ReactTestRenderer;
  const noop = async () => undefined;
  await act(async () => {
    view = create(
      <WriteGuardContext.Provider value={createWriteGuard()}><ScreenNavigationContext.Provider value={host}>
        <SecuritySection biometricsEnabled={false} localCredentialEnabled={false} palette={{} as never}
          onSaveCredential={noop} onToggleBiometrics={noop} onToggleLocalCredential={noop} />
        <AiAssistantSection aiEnabled={false} onAiConsentChange={noop} palette={{} as never} />
      </ScreenNavigationContext.Provider></WriteGuardContext.Provider>,
    );
  });
  expect(hasDraft()).toBe(false);
  const button = view.root.findAll(node => [node.props?.children].flat().includes('Crear PIN'))[0]!;
  let node = button;
  while (!node.props.onPress) node = node.parent!;
  await press(node, 'onPress');
  const type = (label: string, text: string) => act(async () => view.root.findAllByType(TextInput)
    .find(input => input.props.placeholder.startsWith(label))!.props.onChangeText(text));
  await type('Minimo', '12');
  expect(hasDraft()).toBe(true);
  await type('Minimo', '');
  expect(hasDraft()).toBe(false);
  await type('Pega', 'clave');
  expect(hasDraft()).toBe(true);
  await act(async () => view.unmount());
});
