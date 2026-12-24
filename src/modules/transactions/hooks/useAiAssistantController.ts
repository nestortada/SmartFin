import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import type { SmartFinSQLiteDatabase } from '../../../database';
import { getFinancialDataRevision } from '../../../database/sqliteDatabase';
import { withDatabaseMaintenance } from '../../../database/databaseCoordination';
import { borrowSQLiteDatabase } from '../../../database/managedSQLite';
import { SQLiteCommandFailure } from '../../../database/atomicSQLite';
import { aiPlanIdentity } from '../repositories/aiCommandReceipt';
import { saveAiDraftForReview } from '../repositories/sqliteAiDraftRepository';
import { createGeminiCommandService } from '../../../services';
import { getGeminiApiKey } from '../../../native/geminiApiKey';
import { createSqliteAiConsentRepository, isAiConsentCurrent } from '../../settings';
import { createSqliteAccountRepository } from '../../accounts';
import { createSqliteCategoryRepository, createSqliteSubcategoryRepository } from '../../categories';
import {
  createSqliteAiDraftRepository,
  createSqliteTransactionRepository,
} from '../repositories';
import type {
  AiClarificationQuestion,
  AiCommandAction,
  AiCommandDraft,
  AiPlanningContext,
} from '../types';
import {
  applyClarificationAnswer,
  buildClarificationQuestions,
  executeAiCommandPlan,
  normalizeAiCommandPlan,
  updateAiActionField,
} from '../useCases';
import { accountContradictsName, isEmptiedByUser, normalized } from '../useCases/aiCommandPlanner';
import { AI_AMOUNT_GUARD_FIELDS } from '../useCases/aiAmountFormat';
import type { AiEditableField } from '../types';

type ReviewContext = AiPlanningContext & { financialRevision: number };
// D-G2 (fase 3): read at each call, so a revoked consent stops the very next request.
async function createConsentedGeminiService(database: SmartFinSQLiteDatabase) {
  const version = await createSqliteAiConsentRepository(database).getAiConsentVersion();
  if (!isAiConsentCurrent(version)) return createGeminiCommandService({ enabled: false });
  // D-G3: the key is read from the Keystore right before each request; never kept in state or SQLite.
  return createGeminiCommandService({ enabled: true, apiKey: await getGeminiApiKey() });
}

async function loadContext(database: SmartFinSQLiteDatabase): Promise<ReviewContext> {
  return withDatabaseMaintenance(async permit => {
  const owned = borrowSQLiteDatabase(database, permit);
  const [accounts, categories, subcategories, transactions] = await Promise.all([
    createSqliteAccountRepository(owned).getAccounts(),
    createSqliteCategoryRepository(owned).getCategories(),
    createSqliteSubcategoryRepository(owned).getSubcategories(),
    createSqliteTransactionRepository(owned).getTransactions(),
  ]);
  return { accounts, categories, subcategories, transactions, financialRevision: await getFinancialDataRevision(owned) };
  });
}

function preserveAnsweredValues(current: AiCommandDraft['plan'], revised: AiCommandDraft['plan'], context: AiPlanningContext): void {
  const aliases: Record<string, string[]> = {
    accountId: ['accountRef', 'accountName', 'pendingAccountName', 'pendingAccountKind'],
    categoryId: ['categoryRef', 'categoryName'],
    subcategoryId: ['subcategoryRef', 'subcategoryName'],
    targetAccountId: ['targetAccountRef', 'targetAccountName'],
  };
  // Risks 41 and 43: a correction that links or names another record replaces the answer. Neither the answer nor its ID,
  // link or name repeated by Gemini may come back, and an old subcategory would bring its own category with it.
  const replaced = new Set<string>();
  for (const action of revised.actions) {
    const before = current.actions.find(item => item.id === action.id);
    const previous = before?.fields as Record<string, unknown> | undefined;
    if (!before || !previous) continue;
    const fields = action.fields as Record<string, unknown>;
    // Risk 45: the saved subcategory repeated by Gemini does not bring back what the user emptied, nor its category.
    if (action.operation === 'update' && (isEmptiedByUser(before, 'subcategoryId', current.answeredFields)
      || (isEmptiedByUser(before, 'categoryId', current.answeredFields) && !fields.categoryId && !fields.categoryName && !fields.categoryRef))) {
      const target = context.transactions.find(item => item.id === (action.targetId ?? before.targetId));
      const kept = context.subcategories.find(item => item.id === target?.subcategoryId);
      if (kept && (fields.subcategoryId === kept.id || fields.subcategoryRef === kept.id
        || normalized(fields.subcategoryName as string | undefined) === normalized(kept.name)))
        fields.subcategoryId = fields.subcategoryName = fields.subcategoryRef = undefined;
    }
    for (const field of Object.keys(aliases)) {
      const reference = field.replace(/Id$/, 'Ref');
      const name = field.replace(/Id$/, 'Name');
      // Risk 51: an edit whose ID and name point to different accounts is asked for again, whatever was answered before.
      if (action.operation === 'update' && !fields[reference] && /accountId$/i.test(field)
        && accountContradictsName(fields[field], fields[name], context.accounts)) {
        replaced.add(`${action.id}.${field}`);
        continue;
      }
      // Gemini may repeat the current ID in the link field: it is the same ID, not another record.
      if (previous[field] && fields[reference] === previous[field] && (fields[field] == null || fields[field] === previous[field])) {
        fields[field] = previous[field];
        fields[reference] = undefined;
      }
      const saved = field === 'categoryId' ? context.categories : field === 'subcategoryId' ? context.subcategories : context.accounts;
      // A record created by the plan may be named by its bank, or renamed by this correction.
      const created = [current, revised].flatMap(plan => {
        const record = plan.actions.find(item => item.clientRef && item.clientRef === previous[reference])?.fields as Record<string, unknown> | undefined;
        return [record?.name, record?.institutionName, record?.bankName];
      });
      const oldNames = [saved.find(item => item.id === previous[field])?.name, previous[name], ...created]
        .filter((item): item is string => typeof item === 'string' && item !== '').map(normalized);
      const relinked = Boolean(fields[reference]) && fields[reference] !== previous[reference];
      const moved = Boolean(fields[field]) && fields[field] !== previous[field];
      const renamed = !relinked && Boolean(fields[name]) && !oldNames.includes(normalized(fields[name] as string))
        && (fields[field] == null || fields[field] === previous[field]);
      const ofOldCategory = field === 'subcategoryId' && replaced.has(`${action.id}.categoryId`) && previous[field] !== null;
      if (!relinked && !moved && !renamed && !ofOldCategory) continue;
      replaced.add(`${action.id}.${field}`);
      if (renamed) fields[field] = undefined;
      // A new name next to the link stays: if they contradict each other, the planner asks or decides by the name.
      const linksNewRecord = relinked && revised.actions.some(item => item.clientRef === fields[reference]);
      if (linksNewRecord || oldNames.includes(normalized(fields[name] as string | undefined))) fields[name] = undefined;
      for (const key of [field, ...(aliases[field] ?? [])]) {
        if (fields[key] === previous[key]) fields[key] = undefined;
      }
    }
  }
  // What was answered for a new record is not about the saved one that a correction points to instead, and Gemini repeats it
  // because it is asked for the whole plan: the saved value stays, and the review shows it.
  // shortcut: the same value requested on purpose is dropped too, set it in the review; ask again if that happens in practice.
  const leavesNewRecord = (before?: AiCommandAction, after?: AiCommandAction) => before?.operation === 'create' && after?.operation !== 'create';
  for (const answered of current.answeredFields) {
    const actionId = answered.split('.')[0] ?? '';
    const [before, after] = [current, revised].map(plan => plan.actions.find(action => action.id === actionId));
    if (!before || !after || !leavesNewRecord(before, after)) continue;
    const field = answered.slice(actionId.length + 1);
    const [previous, fields] = [before.fields, after.fields] as Record<string, unknown>[];
    const name = field.replace(/Id$/, 'Name');
    const catalog = field === 'categoryId' ? context.categories : field === 'subcategoryId' ? context.subcategories : context.accounts;
    const answeredName = catalog.find(item => item.id === previous![field])?.name;
    for (const key of [field, ...(aliases[field] ?? [])]) if (fields![key] === previous![key]) fields![key] = undefined;
    if (aliases[field] && answeredName && !fields![field] && normalized(fields![name] as string | undefined) === normalized(answeredName)) fields![name] = undefined;
  }
  const revisedIds = new Set(revised.actions.map(action => action.id));
  const fieldValue = (plan: AiCommandDraft['plan'], actionId: string, field: string) =>
    (plan.actions.find(action => action.id === actionId)?.fields as Record<string, unknown> | undefined)?.[field];
  revised.answeredFields = current.answeredFields.filter(answered => {
    const actionId = answered.split('.')[0] ?? '';
    if (!revisedIds.has(actionId)) return false;
    const field = answered.slice(actionId.length + 1);
    if (replaced.has(answered)) return false;
    const [before, after] = [current, revised].map(plan => plan.actions.find(action => action.id === actionId));
    if (leavesNewRecord(before, after)) return false;
    // Risk 45: a «Sin categoría» chosen for another movement never empties this one.
    if ((field === 'categoryId' || field === 'subcategoryId') && fieldValue(current, actionId, field) === null && after?.operation === 'update'
      && (before?.operation !== 'update' || (after.targetId ? after.targetId !== before.targetId
        : after.targetName && ![before.targetName, context.transactions.find(item => item.id === before.targetId)?.description]
          .some(name => normalized(name) === normalized(after.targetName))))) return false;
    const entity = after?.entity ?? '';
    if (!AI_AMOUNT_GUARD_FIELDS[entity]?.includes(field)) return true;
    // D-G6 (3.5A): a correction that changes an answered amount goes through the guard again.
    const proposed = fieldValue(revised, actionId, field);
    return proposed === undefined || proposed === fieldValue(current, actionId, field);
  });
  for (const answered of revised.answeredFields) {
    const separator = answered.indexOf('.');
    if (separator < 1) continue;
    const actionId = answered.slice(0, separator);
    const field = answered.slice(separator + 1);
    const oldAction = current.actions.find(action => action.id === actionId);
    const newAction = revised.actions.find(action => action.id === actionId);
    if (!oldAction || !newAction || oldAction.entity !== newAction.entity) continue;
    if (field === 'targetId') {
      if (newAction.targetId === undefined) newAction.targetId = oldAction.targetId;
      continue;
    }
    const oldFields = oldAction.fields as Record<string, unknown>;
    const newFields = newAction.fields as Record<string, unknown>;
    // Risk 45 (stage 4.2B): in an edit, an empty category from Gemini means «not indicated», never the user's «Sin categoría».
    const missing = (value: unknown) => value === undefined
      || (value === null && newAction.operation === 'update' && (field === 'categoryId' || field === 'subcategoryId'));
    if (missing(newFields[field])) newFields[field] = oldFields[field];
    for (const alias of aliases[field] ?? []) {
      if (missing(newFields[alias])) newFields[alias] = oldFields[alias];
    }
  }
}

export function useAiAssistantController(
  database: SmartFinSQLiteDatabase | undefined,
  onCommitted: () => void,
) {
  const confirmationActive = useRef(false);
  const cancelledDraftId = useRef<string | undefined>(undefined);
  const [busyMessage, setBusyMessage] = useState<string>();
  const [context, setContext] = useState<ReviewContext>();
  const [draft, setDraft] = useState<AiCommandDraft>();
  const [errorMessage, setErrorMessage] = useState<string>();
  const [input, setInput] = useState('');
  const [isCorrectionComposerOpen, setCorrectionComposerOpen] = useState(false);
  const [resultMessages, setResultMessages] = useState<string[]>([]);

  const conversationSource = useMemo(() => [
    draft?.rawInput ?? '',
    ...(draft?.messages.filter(message => message.role === 'user').map(message => message.text) ?? []),
    ...(draft?.clarificationHistory.map(exchange => exchange.answerValue) ?? []),
  ].join('\n'), [draft]);

  const questions = useMemo(
    () => draft && context ? buildClarificationQuestions(draft.plan, context, conversationSource) : [],
    [context, conversationSource, draft],
  );
  const currentQuestion = questions[0];

  const persistDraft = useCallback(async (next: AiCommandDraft) => {
    // A revision or an answer still running must not bring back a cancelled draft.
    if (!database || cancelledDraftId.current === next.id) return;
    await saveAiDraftForReview(database, next, context?.financialRevision);
    if (cancelledDraftId.current !== next.id) setDraft(next);
  }, [context, database]);

  useEffect(() => {
    let mounted = true;
    if (!database) return () => { mounted = false; };
    Promise.all([
      loadContext(database),
      createSqliteAiDraftRepository(database).loadActiveDraft(),
    ]).then(async ([nextContext, savedDraft]) => {
      if (!mounted) return;
      setContext(nextContext);
      if (savedDraft) {
        const createdAt = savedDraft.createdAt;
        const messages = savedDraft.messages.length > 0 ? savedDraft.messages : [
          { createdAt, id: `${savedDraft.id}-user`, role: 'user' as const, text: savedDraft.rawInput },
          { createdAt, id: `${savedDraft.id}-assistant`, role: 'assistant' as const, text: savedDraft.plan.summary },
        ];
        const nextDraft = { ...savedDraft, messages, plan: normalizeAiCommandPlan(savedDraft.plan, nextContext) };
        // Confirming compares the plan with its stored row, so a plan repaired on load is stored too.
        if (aiPlanIdentity(nextDraft.plan) !== aiPlanIdentity(savedDraft.plan)) {
          await saveAiDraftForReview(database, nextDraft).catch((error: unknown) => {
            if (mounted) setErrorMessage(error instanceof Error ? error.message : 'No se pudo abrir el asistente.');
          });
          if (!mounted) return;
        }
        setDraft(nextDraft);
        setInput('');
      }
    }).catch(error => {
      if (mounted) setErrorMessage(error instanceof Error ? error.message : 'No se pudo abrir el asistente.');
    });
    return () => { mounted = false; };
  }, [database]);

  const submit = useCallback(async () => {
    if (confirmationActive.current) return;
    if (!database) {
      setErrorMessage('La base de datos local aun no esta lista.');
      return;
    }
    setBusyMessage('Gemini esta interpretando tu solicitud...');
    setErrorMessage(undefined);
    setResultMessages([]);
    try {
      const nextContext = await loadContext(database);
      const interpreted = await (await createConsentedGeminiService(database)).interpret({
        catalog: nextContext,
        now: new Date(),
        text: input,
        timeZone: 'America/Bogota',
      });
      const plan = normalizeAiCommandPlan(interpreted, nextContext);
      const now = new Date().toISOString();
      const nextDraft: AiCommandDraft = {
        clarificationHistory: [],
        createdAt: now,
        id: `ai-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`,
        messages: [
          { createdAt: now, id: `message-${Date.now()}-user`, role: 'user', text: input.trim() },
          { createdAt: now, id: `message-${Date.now()}-assistant`, role: 'assistant', text: plan.summary },
        ],
        phase: buildClarificationQuestions(plan, nextContext, input).length > 0 ? 'clarifying' : 'review',
        plan,
        rawInput: input.trim(),
        updatedAt: now,
      };
      setContext(nextContext);
      await saveAiDraftForReview(database, nextDraft, nextContext.financialRevision);
      setDraft(nextDraft);
      setInput('');
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'No se pudo interpretar la solicitud.');
    } finally {
      setBusyMessage(undefined);
    }
  }, [database, input]);

  const answerQuestion = useCallback(async (
    question: AiClarificationQuestion,
    value: string,
  ) => {
    if (!draft || !context || confirmationActive.current) return;
    setErrorMessage(undefined);
    try {
      const plan = normalizeAiCommandPlan(
        applyClarificationAnswer(draft.plan, question, value, context),
        context,
      );
      const selected = question.options.find(optionItem => optionItem.value === value);
      const answeredAt = new Date().toISOString();
      const nextSource = `${conversationSource}\n${value}`;
      await persistDraft({
        ...draft,
        clarificationHistory: [...draft.clarificationHistory, {
          actionId: question.actionId,
          answerLabel: selected?.label ?? value.trim(),
          answerValue: value.trim(),
          answeredAt,
          contextLabel: question.contextLabel,
          field: question.field,
          id: `${question.id}-${Date.now().toString(36)}`,
          prompt: question.prompt,
        }],
        phase: buildClarificationQuestions(plan, context, nextSource).length > 0 ? 'clarifying' : 'review',
        plan,
        updatedAt: answeredAt,
      });
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'La respuesta no es valida.');
    }
  }, [context, conversationSource, draft, persistDraft]);

  const cancelDraft = useCallback(async () => {
    if (confirmationActive.current) return;
    cancelledDraftId.current = draft?.id;
    try {
      if (database) await createSqliteAiDraftRepository(database).clearActiveDraft();
    } catch {
      cancelledDraftId.current = undefined;
      setErrorMessage('No se pudo cancelar el borrador. Intenta de nuevo.');
      return;
    }
    setDraft(undefined);
    setInput('');
    setCorrectionComposerOpen(false);
    setErrorMessage(undefined);
  }, [database, draft?.id]);

  const correctDraft = useCallback(() => {
    if (confirmationActive.current) return;
    setInput('');
    setErrorMessage(undefined);
    setCorrectionComposerOpen(true);
  }, []);

  const closeCorrection = useCallback(() => {
    setInput('');
    setCorrectionComposerOpen(false);
  }, []);

  const reviseDraft = useCallback(async () => {
    if (!database || !draft || !context || !input.trim() || confirmationActive.current) return;
    setBusyMessage('Gemini está revisando el borrador con el contexto anterior...');
    setErrorMessage(undefined);
    try {
      const correction = input.trim();
      const revised = await (await createConsentedGeminiService(database)).revise({
        catalog: context,
        clarificationHistory: draft.clarificationHistory,
        correction,
        currentPlan: draft.plan,
        now: new Date(),
        text: correction,
        timeZone: 'America/Bogota',
      });
      preserveAnsweredValues(draft.plan, revised, context);
      const plan = normalizeAiCommandPlan(revised, context);
      const updatedAt = new Date().toISOString();
      const messages = [
        ...draft.messages,
        { createdAt: updatedAt, id: `message-${Date.now()}-correction`, role: 'user' as const, text: correction },
        { createdAt: updatedAt, id: `message-${Date.now()}-revision`, role: 'assistant' as const, text: plan.summary },
      ];
      const nextSource = `${conversationSource}\n${correction}`;
      await persistDraft({
        ...draft,
        messages,
        phase: buildClarificationQuestions(plan, context, nextSource).length > 0 ? 'clarifying' : 'review',
        plan,
        updatedAt,
      });
      setInput('');
      setCorrectionComposerOpen(false);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'No se pudo corregir el borrador.');
    } finally {
      setBusyMessage(undefined);
    }
  }, [context, conversationSource, database, draft, input, persistDraft]);

  const editField = useCallback(async (field: AiEditableField, value: string) => {
    if (!draft || !context || confirmationActive.current) return;
    setErrorMessage(undefined);
    try {
      const plan = normalizeAiCommandPlan(updateAiActionField(draft.plan, field, value, context), context);
      await persistDraft({
        ...draft,
        phase: buildClarificationQuestions(plan, context, conversationSource).length > 0 ? 'clarifying' : 'review',
        plan,
        updatedAt: new Date().toISOString(),
      });
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'No se pudo editar el valor.');
      throw error;
    }
  }, [context, conversationSource, draft, persistDraft]);

  const confirm = useCallback(async () => {
    if (!database || !draft || !context || confirmationActive.current) return;
    const plan = normalizeAiCommandPlan(draft.plan, context);
    const remainingQuestions = buildClarificationQuestions(plan, context, conversationSource);
    if (remainingQuestions.length > 0) {
      await persistDraft({
        ...draft,
        phase: 'clarifying',
        plan,
        updatedAt: new Date().toISOString(),
      });
      setErrorMessage('Responde todas las preguntas antes de confirmar.');
      return;
    }
    setBusyMessage('Guardando todas las operaciones...');
    confirmationActive.current = true;
    setErrorMessage(undefined);
    try {
      const result = await executeAiCommandPlan(database, draft.id, plan);
      setDraft(undefined);
      setInput('');
      setCorrectionComposerOpen(false);
      setResultMessages(result.completed);
      try {
        onCommitted();
        setContext(await loadContext(database));
      } catch {
        setErrorMessage('Operaciones guardadas. No se pudo actualizar la vista; vuelve a abrirla.');
      }
      confirmationActive.current = false;
    } catch (error) {
      if (!(error instanceof SQLiteCommandFailure && error.result.status === 'unknown'))
        confirmationActive.current = false;
      setErrorMessage(error instanceof Error ? error.message : 'No se pudo verificar el resultado del lote.');
    } finally {
      setBusyMessage(undefined);
    }
  }, [context, conversationSource, database, draft, onCommitted, persistDraft]);

  return {
    answerQuestion,
    busyMessage,
    cancelDraft,
    closeCorrection,
    confirm,
    context,
    correctDraft,
    currentQuestion,
    draft,
    editField,
    errorMessage,
    input,
    isCorrectionComposerOpen,
    questions,
    resultMessages,
    reviseDraft,
    setInput,
    submit,
  };
}
