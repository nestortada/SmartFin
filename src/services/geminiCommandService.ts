import type { Account } from '../modules/accounts';
import { isSystemAccount } from '../modules/accounts/useCases/systemAccounts';
import type { Category, Subcategory } from '../modules/categories';
import { findInvalidAiAmountText } from '../modules/transactions/useCases/aiAmountFormat';
import { parseAiCommandPlan } from '../modules/transactions/useCases/aiCommandPlanner';
import { INVALID_COP_AMOUNT_MESSAGE } from '../shared/utils/copAmountValidation';
import type { AiClarificationExchange, AiCommandPlan } from '../modules/transactions/types';

const GEMINI_MODEL = 'gemini-3.5-flash-lite';
const MAX_INPUT_CHARACTERS = 4000;
export const AI_ASSISTANT_DISABLED_MESSAGE = 'El asistente de IA está desactivado. Actívalo en Ajustes para enviar solicitudes.';
export const GEMINI_API_KEY_MISSING_MESSAGE = 'Configura tu clave de Gemini en Ajustes.';
// D-G3 (fase 3): the quota belongs to the user's key, not to a free tier of the app.
export const GEMINI_QUOTA_MESSAGE = 'Se alcanzó el límite de uso de tu clave de Gemini. Intenta más tarde.';
export const GEMINI_KEY_REJECTED_MESSAGE = 'Gemini rechazó la clave. Revisa tu clave de Gemini en Ajustes.';

export type GeminiCatalog = {
  accounts: Account[];
  categories: Category[];
  subcategories: Subcategory[];
};

export type GeminiInterpretationInput = {
  catalog: GeminiCatalog;
  now: Date;
  text: string;
  timeZone: string;
};

export type GeminiRevisionInput = GeminiInterpretationInput & {
  clarificationHistory: AiClarificationExchange[];
  correction: string;
  currentPlan: AiCommandPlan;
};

type GeminiServiceOptions = {
  /** D-G2 (fase 3): only `true` allows a request; the caller derives it from the stored consent. */
  enabled?: boolean;
  /** D-G3 (fase 3): the user's key, read from the Keystore by the caller right before the request. */
  apiKey?: string;
  fetcher?: typeof fetch;
  timeoutMs?: number;
};

const responseSchema = {
  type: 'object',
  required: ['summary', 'actions'],
  properties: {
    summary: { type: 'string' },
    actions: {
      type: 'array',
      maxItems: 20,
      items: {
        type: 'object',
        required: ['id', 'operation', 'entity', 'fieldsJson'],
        properties: {
          id: { type: 'string' },
          clientRef: { type: 'string' },
          operation: { type: 'string', enum: ['create', 'update', 'delete'] },
          entity: { type: 'string', enum: ['transaction', 'debitAccount', 'creditCard', 'category', 'subcategory', 'subscription'] },
          targetId: { type: 'string' },
          targetName: { type: 'string' },
          fieldsJson: {
            type: 'string',
            description: 'Objeto JSON serializado con los campos conocidos de la accion. Omite datos desconocidos.',
          },
        },
      },
    },
  },
} as const;

export function buildGeminiPrompt(input: GeminiInterpretationInput): string {
  const civilParts = new Intl.DateTimeFormat('en-CA', { timeZone: input.timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(input.now);
  const civilToday = ['year', 'month', 'day'].map(type => civilParts.find(part => part.type === type)?.value).join('-');
  const accounts = input.catalog.accounts
    // D-G4 (fase 3): closed accounts and system accounts («Tarjeta por clasificar») are not sent.
    .filter(account => account.status === 'active' && !isSystemAccount(account))
    .map(account => [account.id, account.name, account.type, account.institutionName ?? '']);
  const categories = input.catalog.categories.map(category => [category.id, category.name, category.type]);
  const subcategories = input.catalog.subcategories
    .filter(item => item.isActive)
    .map(item => [item.id, item.name, item.categoryId]);

  return [
    'Interpreta la solicitud como un plan financiero para SmartFin.',
    'Crear una suscripción usa entity subscription, operation create. Es un compromiso esperado: no agregues una transaction ni cambies saldos o deuda por crearla. El asistente solo admite crear suscripciones, no actualizarlas ni eliminarlas.',
    'Campos de subscription: name, merchantName opcional, amount en COP, accountId/accountName/accountRef opcionales, categoryId/categoryName/categoryRef de gasto, subcategoryId/subcategoryName/subcategoryRef, anchorDate civil YYYY-MM-DD, billingDay opcional 1–31, periodicity weekly/biweekly/monthly/bimonthly/quarterly/semiannual/yearly/custom, customInterval entero positivo y customUnit days/weeks/months si custom, remindersEnabled boolean, reminderOffsets como string de días separados por comas, reminderHour 0–23 y reminderMinute 0–59 en la zona del dispositivo. Biweekly son 14 días. Para cada N días usa custom. Días 29–31 conservan el anclaje en meses cortos. Moneda COP y estado activo al crear.',
    'No inventes parámetros de suscripción faltantes: la app preguntará antes de confirmar. Los recordatorios habituales son 3,1,0 a las 09:00, pero solo asigna esos valores si el usuario pide la configuración habitual. Solo crea cuentas/categorías adicionales si el usuario lo solicita explícitamente; enlázalas mediante Ref si se crean antes en el mismo lote.',
    'No inventes datos. Usa null cuando falte un dato y conserva varias operaciones en el orden solicitado.',
    'Los importes del usuario siguen el formato de Colombia: el punto separa miles y la coma separa decimales ("50.000" es 50000; "1.250,50" es 1250.5; "10,50" es 10.5). "mil" y "k" multiplican por 1000; "millón" y "millones", por 1000000. En fieldsJson, amount es un número JSON sin separadores de miles. SmartFin confirmará con el usuario los importes ambiguos como "10,005".',
    'Los movimientos guardados no se envían. Para cambiar o eliminar uno, devuelve su acción update o delete con targetName: el nombre actual que escribió el usuario. SmartFin lo buscará o preguntará cuál es. En una corrección, si nombra un movimiento que el plan actual crea (operation create), corrige o quita esa acción; no la conviertas en update o delete de uno guardado. Si la acción del plan actual es update o delete y la corrección dice que era otro movimiento («no, era X», «me refería a X»), X es el nombre actual de ese otro: ponlo en targetName, sin targetId, y conserva operation y los demás campos. Cambia description solo si pide renombrarlo o cambiar su descripción.',
    'Un ingreso recibido una sola vez NO es recurrente. Solo activa recurrencia si el usuario expresa que se repetirá, por ejemplo cada mes o cada quincena.',
    'Una transferencia entre cuentas es una unica accion transaction de tipo internalTransfer con cuenta origen y destino; nunca la dupliques como otro ingreso.',
    'Cuando se creen cuentas y movimientos en el mismo plan, enlazalos con clientRef, accountRef y targetAccountRef.',
    'Las referencias clientRef permiten que una operacion use una entidad creada antes en el mismo plan.',
    'Para una referencia usa exactamente el mismo texto en clientRef y en el campo terminado en Ref, por ejemplo clientRef "account-1" y accountRef "account-1". Nunca agregues prefijos como __ref__ ni pongas referencias en campos terminados en Id.',
    'En cada accion, fieldsJson debe ser un string que contenga un objeto JSON valido.',
    'Campos permitidos dentro de fieldsJson: transactionType, amount, date, description, notes, accountId, accountName, accountRef, targetAccountId, targetAccountName, targetAccountRef, categoryId, categoryName, categoryRef, subcategoryId, subcategoryName, subcategoryRef, installmentCount, interestFreeInstallmentCount, transferTaxCharged, name, institutionName, initialBalance, recurringIncomeEnabled, recurringIncomeAmount, recurringIncomeDay, recurringIncomeFrequency, recurringIncomeType, bankName, creditLimit, lastFourDigits, closingDay, paymentDay, annualEffectiveInterestRate, managementFee, type y color.',
    'Omite de fieldsJson los valores desconocidos; no inventes identificadores.',
    'Solo asigna categoria o subcategoria cuando el usuario la mencione o el contexto sea inequívoco. Si falta contexto o hay varias posibilidades, omítela para que la aplicación pregunte.',
    `Fecha actual: ${input.now.toISOString()}. Zona horaria: ${input.timeZone}. Moneda unica: COP.`,
    `Fecha civil actual en esa zona: ${civilToday}. Para anchorDate usa fechas civiles; nunca UTC ni una hora.`,
    'Para movimientos, date sin hora indicada debe ser YYYY-MM-DD, nunca medianoche UTC ni una hora inventada. Si el usuario indica hora, usa YYYY-MM-DDTHH:mm:00-05:00 en America/Bogota. Una fecha inexistente o ambigua debe quedar sin resolver para pedir aclaración.',
    `Cuentas activas [id,nombre,tipo,institucion]: ${JSON.stringify(accounts)}`,
    `Categorias [id,nombre,tipo]: ${JSON.stringify(categories)}`,
    `Subcategorias [id,nombre,categoriaId]: ${JSON.stringify(subcategories)}`,
    `Solicitud: ${input.text.trim()}`,
  ].join('\n');
}

export function buildGeminiRevisionPrompt(input: GeminiRevisionInput): string {
  const base = buildGeminiPrompt({
    catalog: input.catalog,
    now: input.now,
    text: input.correction,
    timeZone: input.timeZone,
  });
  const history = input.clarificationHistory.map(exchange => ({
    answer: exchange.answerValue,
    context: exchange.contextLabel,
    field: exchange.field,
    question: exchange.prompt,
  }));
  return [
    base,
    'Esta es una correccion de un borrador existente. Devuelve el plan completo revisado, no solo el cambio.',
    'Conserva los id y clientRef de las acciones que no cambien. Respeta las respuestas de aclaracion salvo que la correccion las contradiga.',
    `Plan actual: ${JSON.stringify(input.currentPlan)}`,
    `Preguntas y respuestas del borrador: ${JSON.stringify(history)}`,
    `Correccion solicitada: ${input.correction.trim()}`,
  ].join('\n');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/** JSON.parse errors quote the model output (which may echo the user's text): replaced by a fixed message. */
function parseModelJson(text: string): unknown {
  try { return JSON.parse(text) as unknown; } catch { throw new SyntaxError('Gemini devolvio un plan no valido.'); }
}

function parseModelPlan(text: string): AiCommandPlan {
  const decoded = parseModelJson(text);
  if (!isRecord(decoded) || !Array.isArray(decoded.actions)) {
    return parseAiCommandPlan(decoded);
  }
  const actions = decoded.actions.map(action => {
    if (!isRecord(action)) return action;
    if (typeof action.fieldsJson !== 'string') return action;
    return {
      ...action,
      fields: parseModelJson(action.fieldsJson),
    };
  });
  // Only the user answers questions: an answer declared by the model would empty a category or skip a check.
  return parseAiCommandPlan({ ...decoded, actions, answeredFields: [] });
}

function readResponseText(value: unknown): string {
  if (!value || typeof value !== 'object') throw new Error('Gemini devolvio una respuesta vacia.');
  const root = value as Record<string, unknown>;
  const candidates = root.candidates;
  if (!Array.isArray(candidates) || !candidates[0] || typeof candidates[0] !== 'object') {
    throw new Error('Gemini no pudo interpretar la solicitud.');
  }
  const content = (candidates[0] as Record<string, unknown>).content;
  if (!content || typeof content !== 'object') throw new Error('Gemini no devolvio contenido.');
  const parts = (content as Record<string, unknown>).parts;
  if (!Array.isArray(parts)) throw new Error('Gemini no devolvio contenido estructurado.');
  const text = parts
    .map(part => part && typeof part === 'object' ? (part as Record<string, unknown>).text : undefined)
    .find(part => typeof part === 'string');
  if (typeof text !== 'string') throw new Error('Gemini no devolvio JSON.');
  return text;
}

/**
 * 3.5B (f): whether a 400 body carries the reason API_KEY_INVALID. Only that flag leaves this function: the body may
 * echo the key or the request, so no part of it reaches a message, the state, a draft or a log.
 */
async function isInvalidApiKeyResponse(response: Response): Promise<boolean> {
  try {
    const body = await response.json() as unknown;
    const details = isRecord(body) && isRecord(body.error) ? body.error.details : undefined;
    return Array.isArray(details) && details.some(detail => isRecord(detail) && detail.reason === 'API_KEY_INVALID');
  } catch {
    return false; // a body that is not JSON keeps the generic 400 message; its parse error may quote the body
  }
}

async function waitBriefly(): Promise<void> {
  await new Promise<void>(resolve => setTimeout(resolve, 500));
}

export function createGeminiCommandService(options: GeminiServiceOptions = {}) {
  const apiKey = options.apiKey;
  const fetcher = options.fetcher ?? fetch;
  const timeoutMs = options.timeoutMs ?? 20000;

  const generate = async (input: GeminiInterpretationInput, prompt: string): Promise<AiCommandPlan> => {
      if (options.enabled !== true) throw new Error(AI_ASSISTANT_DISABLED_MESSAGE);
      if (!apiKey?.trim()) {
        throw new Error(GEMINI_API_KEY_MISSING_MESSAGE);
      }
      if (!input.text.trim()) throw new Error('Escribe o dicta una solicitud.');
      if (input.text.length > MAX_INPUT_CHARACTERS) {
        throw new Error(`La solicitud supera ${MAX_INPUT_CHARACTERS} caracteres. Dividela en varios lotes.`);
      }
      // D-G6 (fase 3): a number with no reading that meets D5 («0,004») is rejected before any request.
      if (findInvalidAiAmountText(input.text)) throw new Error(INVALID_COP_AMOUNT_MESSAGE);

      const body = {
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: {
          candidateCount: 1,
          maxOutputTokens: 4096,
          responseFormat: {
            text: {
              mimeType: 'APPLICATION_JSON',
              schema: responseSchema,
            },
          },
          temperature: 0.1,
          thinkingConfig: { thinkingLevel: 'MINIMAL' },
        },
        systemInstruction: {
          parts: [{ text: 'Eres un extractor de operaciones financieras. Devuelve solo el JSON solicitado; nunca SQL ni instrucciones ejecutables.' }],
        },
      };

      for (let attempt = 0; attempt < 2; attempt += 1) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
          const response = await fetcher(
            `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`,
            {
              body: JSON.stringify(body),
              headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey.trim() },
              method: 'POST',
              signal: controller.signal,
            },
          );
          if (response.status === 429) {
            throw new Error(GEMINI_QUOTA_MESSAGE);
          }
          // An error body is never shown: it may echo the request, and the message never repeats the key.
          if (response.status === 401 || response.status === 403) {
            throw new Error(`Gemini rechazó la clave (HTTP ${response.status}). Revisa tu clave de Gemini en Ajustes.`);
          }
          // 400 may also be a bad request or an unsupported region: the key hint needs the reason API_KEY_INVALID.
          if (response.status === 400) {
            throw new Error(await isInvalidApiKeyResponse(response) ? GEMINI_KEY_REJECTED_MESSAGE : 'Gemini rechazó la solicitud (HTTP 400).');
          }
          if (!response.ok) {
            if (response.status >= 500 && attempt === 0) {
              await waitBriefly();
              continue;
            }
            throw new Error(`Gemini no esta disponible (HTTP ${response.status}).`);
          }
          const payload = await response.json() as unknown;
          return parseModelPlan(readResponseText(payload));
        } catch (error) {
          if (error instanceof Error && error.message === GEMINI_QUOTA_MESSAGE) throw error;
          const isTimeout = error instanceof Error && error.name === 'AbortError';
          const isNetworkFailure = error instanceof TypeError;
          if (attempt === 0 && (isTimeout || isNetworkFailure)) {
            await waitBriefly();
            continue;
          }
          if (isTimeout) {
            throw new Error('Gemini tardo demasiado en responder.');
          }
          if (isNetworkFailure) {
            throw new Error('No se pudo conectar con Gemini. Revisa tu conexion.');
          }
          throw error instanceof Error ? error : new Error('No se pudo conectar con Gemini.');
        } finally {
          clearTimeout(timer);
        }
      }
      throw new Error('No se pudo conectar con Gemini.');
  };

  return {
    interpret: async (input: GeminiInterpretationInput): Promise<AiCommandPlan> =>
      generate(input, buildGeminiPrompt(input)),
    revise: async (input: GeminiRevisionInput): Promise<AiCommandPlan> => {
      const interpretationInput: GeminiInterpretationInput = {
        catalog: input.catalog,
        now: input.now,
        text: input.correction,
        timeZone: input.timeZone,
      };
      return generate(interpretationInput, buildGeminiRevisionPrompt(input));
    },
  };
}
