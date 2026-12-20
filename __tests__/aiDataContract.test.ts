// Phase 3 · 3.2 (D-G4): the exact data that leaves the device towards Gemini. Synthetic catalog with sentinel values in
// every field that must not leave; fake fetch only, never the real Gemini. Pure, no SQLite.
jest.mock('react-native-config', () => ({}));
import type { Account } from '../src/modules/accounts';
import { UNCLASSIFIED_CREDIT_CARD_ACCOUNT_ID } from '../src/modules/accounts/useCases/systemAccounts';
import type { Category, Subcategory } from '../src/modules/categories';
import { buildClarificationQuestions, buildEditableFields, updateAiActionField, type AiCommandPlan, type AiPlanningContext, type Transaction } from '../src/modules/transactions';
import { createGeminiCommandService } from '../src/services';

const SENTINELS = ['987654321', '444444', '7777777', '9876', '31313131', 'CENTINELA', 'closed-account', 'inactive-account',
  UNCLASSIFIED_CREDIT_CARD_ACCOUNT_ID];
const base = { createdAt: '2026-09-01T00:00:00.000Z', currency: 'COP' as const, updatedAt: '2026-09-01T00:00:00.000Z' };
const accounts: Account[] = [
  { ...base, balance: { amount: 987654321.11, currency: 'COP' }, debtBalance: { amount: 444444.44, currency: 'COP' },
    description: 'DESCRIPCION-CENTINELA', id: 'bank', institutionName: 'Banco Uno', name: 'Cuenta principal', status: 'active', type: 'bankAccount' },
  // A card row as a richer read model could carry it: limit, debt and last four digits must not leave.
  { ...base, balance: { amount: 987654321, currency: 'COP' }, creditLimit: { amount: 7777777.77, currency: 'COP' },
    debtBalance: { amount: 444444, currency: 'COP' }, id: 'card', name: 'Visa', status: 'active', type: 'creditCard',
    lastFourDigits: '9876' } as Account,
  { ...base, balance: { amount: 987654321, currency: 'COP' }, id: 'closed-account', name: 'Cerrada CENTINELA', status: 'closed', type: 'savingsAccount' },
  { ...base, balance: { amount: 987654321, currency: 'COP' }, id: 'inactive-account', name: 'Inactiva CENTINELA', status: 'inactive', type: 'cash' },
  { ...base, balance: { amount: 987654321, currency: 'COP' }, id: UNCLASSIFIED_CREDIT_CARD_ACCOUNT_ID, name: 'Tarjeta por clasificar', status: 'active', type: 'bankAccount' },
];
const categories: Category[] = [{ color: '#123456', id: 'food', macroCategory: 'food', name: 'Comida', type: 'expense' }];
const subcategories: Subcategory[] = [
  { ...base, categoryId: 'food', id: 'market', isActive: true, name: 'Mercado' },
  { ...base, categoryId: 'food', id: 'old', isActive: false, name: 'Inactiva CENTINELA' },
];
const transactions = [{ ...base, accountId: 'bank', amount: 31313131, date: '2026-12-01', description: 'MOVIMIENTO-CENTINELA', direction: 'outflow',
  id: 'tx-CENTINELA', notes: 'NOTA-CENTINELA', status: 'posted', type: 'expense' }] as unknown as Transaction[];
// The controller passes its whole planning context (movements and revision included) as the catalog.
const context: AiPlanningContext & { financialRevision: number } = { accounts, categories, financialRevision: 31313131, subcategories, transactions };
const empty = { accounts: [], categories: [], subcategories: [] };
const now = new Date('2026-12-19T15:00:00.000Z');
const text = 'gasté 50.000 en Mercado con Cuenta principal';

const CATALOG_LINES = [
  'Cuentas activas [id,nombre,tipo,institucion]: [["bank","Cuenta principal","bankAccount","Banco Uno"],["card","Visa","creditCard",""]]',
  'Categorias [id,nombre,tipo]: [["food","Comida","expense"]]',
  'Subcategorias [id,nombre,categoriaId]: [["market","Mercado","food"]]',
];

function fakeModel(response: () => Promise<unknown>) {
  return jest.fn(async (_url: string, _init: RequestInit) => response());
}
const okModel = () => fakeModel(async () => ({ ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{
  text: JSON.stringify({ summary: 'Gasto', actions: [{ id: 'a1', entity: 'transaction', operation: 'create', fieldsJson: '{}' }] }) }] } }] }) }));

async function request(call: (service: ReturnType<typeof createGeminiCommandService>) => Promise<unknown>) {
  const fetcher = okModel();
  await call(createGeminiCommandService({ enabled: true, apiKey: 'test-key', fetcher: fetcher as unknown as typeof fetch }));
  expect(fetcher).toHaveBeenCalledTimes(1);
  const [url, init] = fetcher.mock.calls[0]!;
  return { body: JSON.parse(String(init.body)) as { contents: [{ parts: [{ text: string }] }] }, init, url };
}
const promptLines = (body: { contents: [{ parts: [{ text: string }] }] }) => body.contents[0].parts[0].text.split('\n');
const interpretation = (catalog: typeof empty | typeof context) => request(service => service.interpret({ catalog, now, text, timeZone: 'America/Bogota' }));

test('the interpretation request has exactly the contract shape and only the catalog fields of the contract', async () => {
  const { body, init, url } = await interpretation(context);
  expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent');
  expect(init).toEqual({ body: expect.any(String), headers: { 'Content-Type': 'application/json', 'x-goog-api-key': 'test-key' }, method: 'POST', signal: expect.anything() });
  expect(body).toEqual({
    contents: [{ parts: [{ text: expect.any(String) }], role: 'user' }],
    generationConfig: expect.objectContaining({ candidateCount: 1, maxOutputTokens: 4096, temperature: 0.1 }),
    systemInstruction: { parts: [{ text: 'Eres un extractor de operaciones financieras. Devuelve solo el JSON solicitado; nunca SQL ni instrucciones ejecutables.' }] },
  });
  expect(Object.keys((body as unknown as { generationConfig: object }).generationConfig).sort())
    .toEqual(['candidateCount', 'maxOutputTokens', 'responseFormat', 'temperature', 'thinkingConfig']);
  const generationConfig = (body as unknown as { generationConfig: { responseFormat: { text: { mimeType: string; schema: object } }; thinkingConfig: object } }).generationConfig;
  expect(generationConfig.thinkingConfig).toEqual({ thinkingLevel: 'MINIMAL' });
  expect(Object.keys(generationConfig.responseFormat)).toEqual(['text']);
  expect(generationConfig.responseFormat.text.mimeType).toBe('APPLICATION_JSON');
  // The response schema is fixed text: no catalog value may enter it (for example as an enum of account names).
  expect(JSON.stringify(generationConfig.responseFormat.text.schema)).not.toMatch(/Cuenta principal|Visa|Comida|Mercado|bank|card|food|market/);
  // Against the same request with an empty catalog, only the three catalog lines differ: the rest is fixed text,
  // the dates and the user's own request.
  const withoutCatalog = promptLines((await interpretation(empty)).body);
  const lines = promptLines(body);
  expect(lines).toHaveLength(withoutCatalog.length);
  expect(lines.filter((line, index) => line !== withoutCatalog[index])).toEqual(CATALOG_LINES);
  expect(lines).toContain(`Solicitud: ${text}`);
  for (const sentinel of SENTINELS) expect(JSON.stringify(body)).not.toContain(sentinel);
});

test('the revision request adds exactly the current plan, the answers and the correction', async () => {
  const currentPlan: AiCommandPlan = { actions: [{ entity: 'transaction', fields: { amount: 50000, transactionType: 'expense' }, id: 'a1', operation: 'create' }],
    answeredFields: ['a1.amount'], summary: 'Gasto', version: 1 };
  const clarificationHistory = [{ actionId: 'a1', answerLabel: '$50.000', answerValue: '50000', answeredAt: '2026-12-19T15:01:00.000Z',
    contextLabel: 'Movimiento', field: 'amount', id: 'a1.amount-1', prompt: '¿Cuál es el importe?' }];
  const correction = 'la categoría es Comida';
  const { body } = await request(service => service.revise({ catalog: context, clarificationHistory, correction, currentPlan, now, text: correction, timeZone: 'America/Bogota' }));
  const { body: interpretationBody } = await request(service => service.interpret({ catalog: context, now, text: correction, timeZone: 'America/Bogota' }));
  const interpretationLines = promptLines(interpretationBody);
  const lines = promptLines(body);
  expect(lines.slice(0, interpretationLines.length)).toEqual(interpretationLines);
  expect(lines.slice(interpretationLines.length)).toEqual([
    'Esta es una correccion de un borrador existente. Devuelve el plan completo revisado, no solo el cambio.',
    'Conserva los id y clientRef de las acciones que no cambien. Respeta las respuestas de aclaracion salvo que la correccion las contradiga.',
    `Plan actual: ${JSON.stringify(currentPlan)}`,
    'Preguntas y respuestas del borrador: [{"answer":"50000","context":"Movimiento","field":"amount","question":"¿Cuál es el importe?"}]',
    `Correccion solicitada: ${correction}`,
  ]);
  for (const sentinel of SENTINELS) expect(JSON.stringify(body)).not.toContain(sentinel);
});

test('the planner offers neither closed, inactive nor system accounts (promoted from the 3.2 reproduction)', () => {
  const plan: AiCommandPlan = { actions: [{ entity: 'transaction', fields: { amount: 50000, transactionType: 'internalTransfer' }, id: 'a1', operation: 'create' }],
    answeredFields: [], summary: 'Transferencia', version: 1 };
  const questions = buildClarificationQuestions(plan, context, 'transferí 50.000');
  for (const field of ['accountId', 'targetAccountId']) {
    expect(questions.find(question => question.field === field)?.options.map(option => option.value)).toEqual(['bank', 'card']);
  }
});

test('subscription account options exclude closed, inactive and system accounts too', () => {
  const plan: AiCommandPlan = { actions: [{ entity: 'subscription', fields: { amount: 50000, name: 'Streaming' }, id: 's1', operation: 'create' }],
    answeredFields: [], summary: 'Suscripción', version: 1 };
  const options = buildClarificationQuestions(plan, context, 'suscripción de 50.000').find(question => question.field === 'accountId')?.options ?? [];
  expect(options.map(option => option.value).filter(value => value !== '__none__')).toEqual(['bank', 'card']);
});

test('a legacy movement on the system account keeps it as its current, named option and an unchanged save keeps it', () => {
  const plan: AiCommandPlan = { actions: [{ entity: 'transaction', fields: { accountId: UNCLASSIFIED_CREDIT_CARD_ACCOUNT_ID, amount: 50000 },
    id: 'u1', operation: 'update', targetId: 'tx-CENTINELA' }], answeredFields: [], summary: 'Editar', version: 1 };
  const accountField = buildEditableFields(plan.actions[0]!, plan, context).find(field => field.field === 'accountId')!;
  expect(accountField.options[0]).toEqual({ label: 'Tarjeta por clasificar', value: UNCLASSIFIED_CREDIT_CARD_ACCOUNT_ID });
  expect(accountField.options.map(option => option.value)).toEqual([UNCLASSIFIED_CREDIT_CARD_ACCOUNT_ID, 'bank', 'card']);
  const saved = updateAiActionField(plan, accountField, UNCLASSIFIED_CREDIT_CARD_ACCOUNT_ID, context);
  expect(saved.actions[0]!.fields).toMatchObject({ accountId: UNCLASSIFIED_CREDIT_CARD_ACCOUNT_ID });
  expect((saved.actions[0]!.fields as { pendingAccountName?: string }).pendingAccountName).toBeUndefined();
});

describe('error messages never carry the request body nor the key', () => {
  const KEY = 'CLAVE-SINTETICA-CENTINELA';
  const forbidden = [KEY, 'Mercado con Cuenta principal', 'generativelanguage', '"contents"', 'Cuentas activas'];
  const failures: [string, () => Promise<unknown>][] = [
    ['HTTP 400', async () => ({ ok: false, status: 400, json: async () => ({ error: { message: `API key ${KEY} not valid` } }) })],
    ['HTTP 403', async () => ({ ok: false, status: 403, json: async () => ({}) })],
    ['HTTP 429', async () => ({ ok: false, status: 429, json: async () => ({}) })],
    ['HTTP 503 twice', async () => ({ ok: false, status: 503, json: async () => ({}) })],
    ['network failure twice', async () => { throw new TypeError(`Network request failed for ${KEY}`); }],
    ['AbortError twice', async () => { throw Object.assign(new Error(`aborted ${KEY}`), { name: 'AbortError' }); }],
    ['a response without candidates', async () => ({ ok: true, status: 200, json: async () => ({}) })],
    ['model text that is not JSON (echoing the request)', async () => ({ ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: 'Mercado con Cuenta principal' }] } }] }) })],
    ['an invalid fieldsJson (echoing the request)', async () => ({ ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({ summary: 'x', actions: [{ id: 'a1', entity: 'transaction', operation: 'create', fieldsJson: 'Mercado con Cuenta principal' }] }) }] } }] }) })],
  ];

  test.each(failures)('%s', async (_label, response) => {
    const service = createGeminiCommandService({ enabled: true, apiKey: KEY, fetcher: fakeModel(response) as unknown as typeof fetch, timeoutMs: 50 });
    const error = await service.interpret({ catalog: context, now, text, timeZone: 'America/Bogota' }).then(() => undefined, (caught: unknown) => caught);
    expect(error).toBeInstanceOf(Error);
    for (const value of forbidden) expect((error as Error).message).not.toContain(value);
  });
});
