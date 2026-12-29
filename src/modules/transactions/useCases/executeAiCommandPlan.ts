import type { SmartFinSQLiteDatabase } from '../../../database';
import { runSharedSQLiteTransaction, SQLiteCommandFailure } from '../../../database/atomicSQLite';
import { borrowSQLiteDatabase } from '../../../database/managedSQLite';
import { withDatabaseMaintenance } from '../../../database/databaseCoordination';
import { createSubscriptionInCommand } from '../../subscriptions/useCases/createSubscriptionInCommand';
import { subscriptionFromAiFields } from '../../subscriptions/useCases/subscriptionFromAiFields';
import { createSubscriptionApi, createSubscriptionCommandApi } from '../../subscriptions/useCases/createSubscriptionApi';
import { createSqliteSubscriptionRepository } from '../../subscriptions/repositories/sqliteSubscriptionRepository';
import { createSubscriptionReminderService } from '../../subscriptions/services/androidSubscriptionReminderService';
import type { SubscriptionReminderService } from '../../subscriptions/services/SubscriptionReminderService';
import {
  createSqliteAccountRepository,
  deleteDebitCard,
  parseDebitCardMetadata,
  saveDebitCardFromForm,
  type DebitCardRecurringIncome,
} from '../../accounts';
import { isSystemAccount } from '../../accounts/useCases/systemAccounts';
import {
  createCategory,
  createSqliteCategoryRepository,
  createSqliteSubcategoryRepository,
  createSubcategory,
  deactivateSubcategory,
  deleteCategory,
  updateCategory,
  updateSubcategory,
} from '../../categories';
import {
  closeCreditCardWithReconciliation,
  createSqliteCreditCardRepository,
  findCreditCardByName,
  INVALID_CARD_DAY_MESSAGE,
  isCardDay,
  parseCreditCardVisualMetadata,
  saveCreditCardFromForm,
  writtenLastDigits,
} from '../../creditCards';
import { createSqliteTransactionRepository } from '../repositories';
import type { AiCommandAction, AiCommandPlan, Transaction } from '../types';
import { deleteManualTransactionSafely, saveManualTransaction } from './saveManualTransaction';
import { bogotaToday, parseTransactionDate } from '../../../shared/utils/transactionDate';
import {
  INVALID_CREDIT_LIMIT_MESSAGE, INVALID_INITIAL_BALANCE_MESSAGE, INVALID_RECURRING_INCOME_MESSAGE,
  requireExactCopAmountCents, requireValidCopAmountCents,
} from '../../../shared/utils/copAmountValidation';
import { isEmptiedByUser, NEGATIVE_RATE_MESSAGE } from './aiCommandPlanner';
import { isAiDebitAccountTarget } from './aiDebitAccountTarget';
import { aiPlanIdentity, readAiCommandReceipt, confirmAiCommandReceipt } from '../repositories/aiCommandReceipt';

export type ExecuteAiCommandPlanResult = {
  completed: string[];
};

function requiredString(value: string | null | undefined, message: string): string {
  const normalized = value?.trim();
  if (!normalized) throw new Error(message);
  return normalized;
}

function requiredNumber(value: number | null | undefined, message: string): number {
  if (value === undefined || value === null || !Number.isFinite(value)) throw new Error(message);
  return value;
}

function resolveId(
  direct: string | null | undefined,
  reference: string | null | undefined,
  references: Map<string, string>,
): string | undefined {
  const resolved = reference ? references.get(reference) : undefined;
  if (reference && (!resolved || (direct && direct !== resolved)))
    throw new Error('La referencia del plan no está disponible o es incompatible.');
  return direct ?? resolved;
}

async function resolveTarget<T extends { id: string }>(
  action: AiCommandAction,
  candidates: Promise<T[]> | T[],
): Promise<T> {
  const targetId = requiredString(action.targetId, 'Selecciona el registro que quieres modificar.');
  const resolved = (await candidates).find(candidate => candidate.id === targetId);
  if (!resolved) throw new Error('El registro seleccionado ya no existe.');
  return resolved;
}

function buildRecurringIncome(
  action: Extract<AiCommandAction, { entity: 'debitAccount' }>,
  existing?: DebitCardRecurringIncome,
): DebitCardRecurringIncome | undefined {
  if (action.fields.recurringIncomeEnabled === false) return { amount: 0, frequency: 'none', incomeType: 'other' };
  if (action.fields.recurringIncomeEnabled !== true && !existing) return undefined;
  const frequency = action.fields.recurringIncomeFrequency ?? existing?.frequency;
  const incomeType = action.fields.recurringIncomeType ?? existing?.incomeType;
  const amount = action.fields.recurringIncomeAmount ?? existing?.amount;
  if (!frequency || frequency === 'none' || !incomeType || amount === undefined) return undefined;
  // H6 (fase 1b, 2026-12-02): an amount given by the AI goes through D5; a stored one is kept as it is.
  if (action.fields.recurringIncomeAmount != null) requireValidCopAmountCents(amount, INVALID_RECURRING_INCOME_MESSAGE);
  return {
    amount,
    dayOfMonth: action.fields.recurringIncomeDay ?? existing?.dayOfMonth,
    frequency,
    incomeType,
  };
}

/** The user's own part of stored notes: saving adds the prefix and the installments again (earlier AI edits repeated them). */
function userNotes(notes?: string): string | undefined {
  return notes?.replace(/^(?:(?:Transferencia|Débito|Crédito)\s*•\s*)+/, '')
    .replace(/(?:\s*\|\s*Cuotas:\s*\d+(?:\s*\|\s*Sin intereses:\s*\d+)?)+\s*$/i, '');
}

async function executeAction(
  database: SmartFinSQLiteDatabase,
  action: AiCommandAction,
  draftId: string,
  references: Map<string, string>,
  answeredFields: string[],
): Promise<string> {
  const accountRepository = createSqliteAccountRepository(database);
  const categoryRepository = createSqliteCategoryRepository(database);
  const subcategoryRepository = createSqliteSubcategoryRepository(database);
  const creditCardRepository = createSqliteCreditCardRepository(database);
  const transactionRepository = createSqliteTransactionRepository(database);

  if (action.entity === 'subscription') {
    if (action.operation !== 'create') throw new Error('El asistente solo permite crear suscripciones.');
    const saved = await createSubscriptionInCommand(database, subscriptionFromAiFields(action.fields, references), `ai-subscription:${draftId}:${action.id}`);
    if (action.clientRef) references.set(action.clientRef, saved.id);
    return `Suscripción creada: ${saved.name}. Cobro esperado; no se registró un gasto.`;
  }

  if (action.entity === 'category') {
    if (action.operation === 'delete') {
      const target = await resolveTarget(action, categoryRepository.getCategories());
      await deleteCategory(categoryRepository, target.id);
      return `Categoria ${target.name} eliminada y reasignada a Otros`;
    }
    const existing = action.operation === 'update'
      ? await resolveTarget(action, categoryRepository.getCategories())
      : undefined;
    const input = {
      color: action.fields.color ?? existing?.color ?? '#bbc3ff',
      name: action.fields.name ?? existing?.name ?? '',
      type: action.fields.type ?? (existing?.type === 'income' ? 'income' : 'expense'),
    } as const;
    const saved = existing
      ? await updateCategory(categoryRepository, existing.id, input)
      : await createCategory(categoryRepository, input);
    if (action.clientRef) references.set(action.clientRef, saved.id);
    return `${existing ? 'Categoria actualizada' : 'Categoria creada'}: ${saved.name}`;
  }

  if (action.entity === 'subcategory') {
    if (action.operation === 'delete') {
      const target = await resolveTarget(action, subcategoryRepository.getSubcategories(true));
      await deactivateSubcategory(subcategoryRepository, target.id);
      return `Subcategoria desactivada: ${target.name}`;
    }
    const existing = action.operation === 'update'
      ? await resolveTarget(action, subcategoryRepository.getSubcategories(true))
      : undefined;
    const categoryId = resolveId(action.fields.categoryId, action.fields.categoryRef, references)
      ?? existing?.categoryId;
    const input = {
      categoryId: requiredString(categoryId, 'Falta la categoria padre de la subcategoria.'),
      color: action.fields.color ?? existing?.color,
      name: requiredString(action.fields.name ?? existing?.name, 'Falta el nombre de la subcategoria.'),
    };
    const saved = existing
      ? await updateSubcategory(subcategoryRepository, existing.id, input)
      : await createSubcategory(subcategoryRepository, input);
    if (action.clientRef) references.set(action.clientRef, saved.id);
    return `${existing ? 'Subcategoria actualizada' : 'Subcategoria creada'}: ${saved.name}`;
  }

  if (action.entity === 'debitAccount') {
    // E3: only a checking or savings account is a target; any other account is answered as not found.
    const debitAccounts = (await accountRepository.getAccounts()).filter(isAiDebitAccountTarget);
    if (action.operation === 'delete') {
      const target = await resolveTarget(action, debitAccounts);
      await deleteDebitCard(accountRepository, target.id);
      return `Cuenta cerrada: ${target.name}`;
    }
    const existing = action.operation === 'update'
      ? await resolveTarget(action, debitAccounts)
      : undefined;
    const metadata = existing ? parseDebitCardMetadata(existing) : undefined;
    // H6 (fase 1b): an initial balance given by the AI is exact to the cent (it may be 0 or negative).
    if (action.fields.initialBalance != null) requireExactCopAmountCents(action.fields.initialBalance, INVALID_INITIAL_BALANCE_MESSAGE);
    const saved = await saveDebitCardFromForm(accountRepository, {
      accountId: existing?.id,
      bankName: action.fields.institutionName ?? metadata?.bankName,
      // F2: a new account keeps a negative balance. D-S: an edit sends a balance only when the AI gives one, and the
      // use case rejects it unless it equals the stored balance.
      currentBalance: action.fields.initialBalance ?? (existing ? undefined : 0),
      name: requiredString(action.fields.name ?? existing?.name, 'Falta el nombre de la cuenta.'),
      recurringIncome: buildRecurringIncome(action, metadata?.recurringIncome),
    });
    if (action.clientRef) references.set(action.clientRef, saved.id);
    return `${existing ? 'Cuenta actualizada' : 'Cuenta creada'}: ${saved.name}`;
  }

  if (action.entity === 'creditCard') {
    const cards = await creditCardRepository.getCreditCardAccounts();
    if (action.operation === 'delete') {
      const target = await resolveTarget(action, cards);
      // Same policy as the screen: reconcile, then close, inside this plan's transaction (1b, M1).
      await closeCreditCardWithReconciliation({ repository: creditCardRepository, accountId: target.id });
      return `Tarjeta cerrada: ${target.name}`;
    }
    const existing = action.operation === 'update' ? await resolveTarget(action, cards) : undefined;
    const metadata = parseCreditCardVisualMetadata(existing?.description);
    // H6 (fase 1b): a limit given by the AI, or the one of a card it creates, is exact to the cent and > 0.
    if (!existing || action.fields.creditLimit != null)
      requireValidCopAmountCents(action.fields.creditLimit ?? 0, INVALID_CREDIT_LIMIT_MESSAGE);
    if ((action.fields.annualEffectiveInterestRate ?? 0) < 0) throw new Error(NEGATIVE_RATE_MESSAGE);
    if ([action.fields.closingDay, action.fields.paymentDay].some(day => day != null && !isCardDay(day))) throw new Error(INVALID_CARD_DAY_MESSAGE);
    const saved = await saveCreditCardFromForm(creditCardRepository, {
      accountId: existing?.id,
      annualEffectiveInterestRate: action.fields.annualEffectiveInterestRate ?? undefined,
      bankName: action.fields.bankName ?? existing?.institutionName,
      closingDay: action.fields.closingDay ?? metadata.closingDay,
      // F3: the use case keeps the stored limit only when no new one is given (a new card always gives one, above).
      creditLimit: action.fields.creditLimit ?? undefined,
      lastFourDigits: action.fields.lastFourDigits ?? (existing && writtenLastDigits(existing)),
      managementFee: action.fields.managementFee ?? metadata.managementFee,
      name: requiredString(action.fields.name ?? existing?.name, 'Falta el nombre de la tarjeta.'),
      paymentDay: action.fields.paymentDay ?? metadata.paymentDay,
    }, existing);
    if (action.clientRef) references.set(action.clientRef, saved.id);
    return `${existing ? 'Tarjeta actualizada' : 'Tarjeta creada'}: ${saved.name}`;
  }

  const accounts = await accountRepository.getAccounts();
  const transactions = await transactionRepository.getTransactions();
  const supportedTransactions = transactions.filter(transaction =>
    ['income', 'expense', 'internalTransfer'].includes(transaction.type),
  );
  if (action.operation === 'delete') {
    const target = await resolveTarget(action, supportedTransactions);
    await deleteManualTransactionSafely({
      accountRepository,
      accounts,
      creditCardRepository,
      transaction: target,
      transactionRepository,
    });
    return `Movimiento eliminado: ${target.description}`;
  }

  const existing: Transaction | undefined = action.operation === 'update'
    ? await resolveTarget(action, supportedTransactions)
    : undefined;
  const accountId = resolveId(action.fields.accountId, action.fields.accountRef, references)
    ?? existing?.accountId;
  const targetAccountId = resolveId(action.fields.targetAccountId, action.fields.targetAccountRef, references)
    ?? existing?.targetAccountId;
  const categoryId = resolveId(action.fields.categoryId, action.fields.categoryRef, references)
    ?? (isEmptiedByUser(action, 'categoryId', answeredFields) ? undefined : existing?.categoryId);
  const subcategoryId = resolveId(action.fields.subcategoryId, action.fields.subcategoryRef, references)
    // The saved subcategory belongs to the saved category.
    ?? (categoryId === existing?.categoryId && !isEmptiedByUser(action, 'subcategoryId', answeredFields) ? existing?.subcategoryId : undefined);
  // Risk 52 (fase 3): never write a subcategory of another category; a stored pair that the edit does not change is kept.
  if (subcategoryId && (subcategoryId !== existing?.subcategoryId || categoryId !== existing?.categoryId)
    && (await subcategoryRepository.getSubcategories(true)).find(item => item.id === subcategoryId)?.categoryId !== categoryId)
    throw new Error('La subcategoría no pertenece a la categoría elegida. Cámbiala en la revisión.');
  const transactionType = action.fields.transactionType ?? existing?.type;
  if (!transactionType || !['income', 'expense', 'internalTransfer'].includes(transactionType)) {
    throw new Error('Falta un tipo de movimiento compatible.');
  }
  const selectedAccount = accounts.find(account => account.id === accountId);
  // D-G7 7(a): a credit purchase waiting on «Tarjeta por clasificar» stays credit and keeps the card hint that classifies it.
  const unclassifiedPurchase = existing?.paymentMethod === 'credit' && accountId === existing.accountId && isSystemAccount({ id: accountId });
  const existingInstallments = existing
    ? (await creditCardRepository.getInstallmentPurchases([existing.accountId])).find(p => p.transactionId === existing.id) : undefined;
  // The plan row says whether there are installments: notes of an old edit may still name a plan that was removed.
  const installmentCount = action.fields.installmentCount ?? existingInstallments?.installmentCount ?? 1;
  const interestFreeCount = action.fields.interestFreeInstallmentCount ??
    (existingInstallments ? Number(/Sin intereses:\s*(\d+)\s*$/i.exec(existing?.notes ?? '')?.[1] ?? 0) : 0);
  const result = await saveManualTransaction({
    accountId,
    accountRepository,
    accounts,
    amount: requiredNumber(action.fields.amount ?? existing?.amount, 'Falta el valor del movimiento.'),
    categoryId: categoryId ?? undefined,
    subcategoryId: subcategoryId ?? undefined,
    creditCardHint: (unclassifiedPurchase ? existing?.creditCardHint : undefined) ?? selectedAccount?.name,
    creditCardRepository,
    dedupeKey: existing?.dedupeKey ?? `${draftId}:${action.id}`,
    editingTransaction: existing ?? null,
    hasInterestFreeInstallments: interestFreeCount > 0,
    installmentCountInput: String(installmentCount),
    interestFreeInstallmentCountInput: String(interestFreeCount),
    merchantName: requiredString(action.fields.description ?? existing?.description, 'Falta la descripcion del movimiento.'),
    notes: action.fields.notes ?? userNotes(existing?.notes),
    now: new Date(),
    operationType: selectedAccount?.type === 'creditCard' || unclassifiedPurchase ? 'Crédito' : 'Débito',
    targetAccountId,
    occurrence: action.fields.date ? parseTransactionDate(action.fields.date) : existing ? undefined
      : { kind: 'date', date: bogotaToday() },
    transactionRepository,
    transactionType,
    transferTaxCharged: action.fields.transferTaxCharged ?? undefined,
  });
  // Its pending name is the one of a real card: choosing it adds debt, so it takes an explicit choice. The throw rolls
  // the plan back.
  const namedCard = unclassifiedPurchase ? findCreditCardByName(accounts, existing?.creditCardHint) : undefined;
  if (namedCard) {
    throw new Error(`Esta compra coincide con la tarjeta «${namedCard.name}». Elige esa tarjeta en la cuenta del borrador, o edítala desde Movimientos.`);
  }
  if (action.clientRef) references.set(action.clientRef, result.transaction.id);
  return `${existing ? 'Movimiento actualizado' : 'Movimiento creado'}: ${result.transaction.description}`;
}

export async function executeAiCommandPlan(
  database: SmartFinSQLiteDatabase,
  draftId: string,
  plan: AiCommandPlan,
  reminderService?: SubscriptionReminderService,
): Promise<ExecuteAiCommandPlanResult> {
  if (!draftId.trim()) throw new Error('El borrador necesita un ID único.');
  // Freeze the intention across awaits and reject NaN/Infinity before any write.
  const command = JSON.parse(aiPlanIdentity(plan)) as AiCommandPlan;
  const ids = new Set<string>();
  const refs = new Set<string>();
  for (const action of command.actions) {
    if (!action.id.trim() || ids.has(action.id) || (action.clientRef && refs.has(action.clientRef)))
      throw new Error('El plan contiene IDs o referencias duplicados.');
    ids.add(action.id);
    if (action.clientRef) refs.add(action.clientRef);
  }
  return withDatabaseMaintenance(async permit => {
    const completed: string[] = [];
    const references = new Map<string, string>();
    const result = await runSharedSQLiteTransaction(database, async scopedDatabase => {
      const receipt = await readAiCommandReceipt(scopedDatabase, draftId, command);
      if (receipt) return { completed: receipt, replayed: true };
      for (const action of command.actions) {
        for (const [field, value] of Object.entries(action.fields)) {
          if (field.endsWith('Ref') && typeof value === 'string' && !references.has(value))
            throw new Error('La referencia del plan todavía no existe. Revisa el orden de las acciones.');
        }
        completed.push(await executeAction(scopedDatabase, action, draftId, references, command.answeredFields));
      }
      if (command.actions.some(action => action.entity === 'subscription')) {
        // Preserve the former bounded final synchronization, now before the plan's COMMIT.
        // This is one existing batch, never the runtime's twenty-batch maintenance loop.
        await createSubscriptionCommandApi({
          repository: createSqliteSubscriptionRepository(scopedDatabase),
          reminderService: reminderService ?? createSubscriptionReminderService(permit),
        }).syncSubscriptions();
      }
      await confirmAiCommandReceipt(scopedDatabase, draftId, command, completed);
      return { completed, replayed: false };
    }, permit);
    if (result.status === 'rolledBack') throw result.error;
    if (result.status === 'unknown') throw new SQLiteCommandFailure(result);
    if (result.value.replayed) return { completed: result.value.completed };
    if (command.actions.some(action => action.entity === 'subscription' || (action.entity === 'transaction' && action.operation !== 'create'))) {
      // A platform failure must never turn a committed financial command into a retry/duplicate.
      try {
        const sync = await createSubscriptionApi({
          repository: createSqliteSubscriptionRepository(borrowSQLiteDatabase(database, permit)),
          reminderService: reminderService ?? createSubscriptionReminderService(permit),
        }).syncSubscriptionReminders();
        if (sync.reminderErrors.length) completed.push('Operaciones guardadas. Hay recordatorios pendientes; reintenta su programación desde Suscripciones.');
        else if (sync.reminders.permission !== 'granted' && command.actions.some(action => action.entity === 'subscription')) completed.push('Suscripción guardada. Los recordatorios requieren disponibilidad y permiso; puedes gestionarlos desde Suscripciones.');
      } catch {
        completed.push('Operaciones guardadas. No se pudo completar la programación; reinténtala desde Suscripciones.');
      }
    }
    return { completed };
  });
}
