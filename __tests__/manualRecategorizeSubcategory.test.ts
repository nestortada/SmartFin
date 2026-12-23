// Phase 3, risk 54 of docs/cierre-fase3.md: changing the category of a movement by hand never keeps a subcategory of another
// category. Synthetic data and real SQLite in Node (not the Android driver).
jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));
import { financialIntegrityFixture } from './helpers/financialIntegrityFixture';

async function setup() {
  const f = await financialIntegrityFixture({ managed: true });
  f.native.exec("INSERT INTO categories (id,name,type,macro_category,color) VALUES ('food','Alimentación','expense','Vida','#ffffff'),('pets','Mascotas','expense','Vida','#ffffff')");
  f.native.exec("INSERT INTO subcategories (id,category_id,name,created_at,updated_at) VALUES ('dogfood','pets','Comida Perro','2026-10-01','2026-10-01'),('rest','food','Restaurante','2026-10-01','2026-10-01')");
  await f.save({ amount: 1000, categoryId: 'pets', merchantName: 'Tienda', subcategoryId: 'dogfood' });
  await f.save({ amount: 2000, categoryId: 'food', merchantName: 'Tienda', subcategoryId: 'rest' });
  await f.save({ amount: 3000, categoryId: 'pets', merchantName: 'Tienda' });
  await f.save({ amount: 4000, categoryId: 'pets', merchantName: 'Otro', subcategoryId: 'dogfood' });
  const id = (amount: number) => (f.native.prepare('SELECT id FROM transactions WHERE amount = ?').all(amount)[0] as { id: string }).id;
  const pairs = () => f.native.prepare('SELECT amount, category_id AS category, subcategory_id AS subcategory FROM transactions ORDER BY amount').all();
  // Everything except the pair and its timestamp: money, dates, accounts and balances.
  const rest = () => [
    f.native.prepare('SELECT * FROM transactions ORDER BY id').all().map(row => ({ ...(row as object), category_id: 0, subcategory_id: 0, updated_at: 0 })),
    f.native.prepare('SELECT * FROM accounts ORDER BY id').all(),
  ];
  return { ...f, id, pairs, rest };
}
const ORIGINAL = [
  { amount: 1000, category: 'pets', subcategory: 'dogfood' },
  { amount: 2000, category: 'food', subcategory: 'rest' },
  { amount: 3000, category: 'pets', subcategory: null },
  { amount: 4000, category: 'pets', subcategory: 'dogfood' },
];

test.each([
  ['another category drops the subcategory', 'food', { amount: 1000, category: 'food', subcategory: null }],
  ['no category drops the subcategory', null, { amount: 1000, category: null, subcategory: null }],
  ['the same category keeps the subcategory', 'pets', ORIGINAL[0]],
])('one movement: %s and changes nothing else', async (_label, categoryId, expected) => {
  const f = await setup();
  try {
    const before = f.rest();
    await f.transactionRepository.updateTransactionCategory(f.id(1000), categoryId);
    expect(f.pairs()).toEqual([expected, ...ORIGINAL.slice(1)]);
    expect(f.rest()).toEqual(before);
  } finally { f.native.close(); }
});

test('apply to all: each movement keeps its subcategory only if it belongs to the new category', async () => {
  const f = await setup();
  try {
    const before = f.rest();
    await f.transactionRepository.updateTransactionsCategoryByDescription('Tienda', 'food');
    expect(f.pairs()).toEqual([
      { amount: 1000, category: 'food', subcategory: null },
      { amount: 2000, category: 'food', subcategory: 'rest' },
      { amount: 3000, category: 'food', subcategory: null },
      ORIGINAL[3],
    ]);
    expect(f.rest()).toEqual(before);
  } finally { f.native.close(); }
});
