// Stage 4.6E, PR 5b (docs/fase-4/PLAN.md), decision 12: «se cobra en 1 día». Reminders written by the version before, on real
// SQLite in Node with synthetic data; the alarms are a double, so Android itself is not tested.
import { financialIntegrityFixture, FINANCIAL_TEST_DATE } from './helpers/financialIntegrityFixture';
import { createSqliteSubscriptionRepository } from '../src/modules/subscriptions/repositories/sqliteSubscriptionRepository';
import { createSubscriptionApi } from '../src/modules/subscriptions/useCases/createSubscriptionApi';

beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate', 'setTimeout', 'clearTimeout'] });
  jest.setSystemTime(FINANCIAL_TEST_DATE); // 2026-10-11 07:00 in Colombia
});
afterEach(() => jest.useRealTimers());

test('pending one-day reminders only change their title, once, and keep the alarm already set; delivered ones stay as they were', async () => {
  const f = await financialIntegrityFixture({ managed: true });
  try {
    const schedule = jest.fn(async (_reminder: { id: string; revision: number; title: string }) => undefined);
    const repository = createSqliteSubscriptionRepository(f.database);
    const api = createSubscriptionApi({
      repository,
      reminderService: {
        getStatus: async () => ({ available: true, permission: 'granted' }),
        requestPermission: async () => ({ available: true, permission: 'granted' }),
        schedule, cancel: async () => undefined, cancelAll: async () => undefined, ensureMaintenance: async () => undefined,
      },
    });
    const create = (name: string, anchorDate: string) => api.createSubscription({
      name, amount: 1000, accountId: 'bank', anchorDate, recurrence: { periodicity: 'monthly' }, reminders: { enabled: true, offsets: [3, 1, 0], hour: 9, minute: 0 },
    });
    for (const [name, date] of [['Entregado', '2026-10-13'], ['Vencido', '2026-10-13'], ['Pendiente', '2026-10-20']] as const) await create(name, date);
    // As the version before left them.
    f.native.exec("UPDATE subscription_reminders SET title = substr(title, 1, instr(title, ' ') - 1) || ' se cobra en 1 días' WHERE offset_days = 1");
    f.native.exec("UPDATE subscription_reminders SET delivery_status = 'delivered' WHERE title LIKE 'Entregado%' AND fire_at < '2026-10-13'");
    f.native.exec("UPDATE subscription_reminders SET delivery_status = 'failed', error = 'fallo' WHERE title LIKE 'Pendiente%' AND fire_at LIKE '2026-11-19%'");
    type Row = { id: string; title: string; revision: number; fire_at: string; delivery_status: string; offset_days: number; updated_at: string };
    const rows = () => f.query('SELECT * FROM subscription_reminders ORDER BY id').rows.raw() as Row[];
    const before = rows();
    const now = new Date('2026-10-12T15:00:00.000Z'); // the alarms of 09:00 are due: one was delivered, the other not yet
    jest.setSystemTime(now);
    const kept = (row: Row) => row.offset_days !== 1 || row.delivery_status === 'delivered';
    expect(before.filter(row => row.offset_days === 1 && row.fire_at <= now.toISOString()).map(row => row.delivery_status).sort()).toEqual(['delivered', 'scheduled']);
    // The app dies after the COMMIT and before any alarm: the ones already set are still valid, as their revision is the same.
    jest.spyOn(repository, 'getReminders').mockRejectedValueOnce(new Error('synthetic'));
    schedule.mockClear();
    await api.syncSubscriptions();
    expect(schedule).not.toHaveBeenCalled();
    const titled = before.map(row => (kept(row) ? row : { ...row, title: row.title.replace('1 días', '1 día'), updated_at: now.toISOString() }));
    expect(rows()).toEqual(titled);
    // The next time it opens, only the failed one is tried again, as before.
    await api.syncSubscriptions();
    const after = rows();
    expect(after).toEqual(titled.map(row => (row.delivery_status === 'failed' ? { ...row, delivery_status: 'scheduled', error: null } : row)));
    expect(after.filter(row => !kept(row)).length).toBeGreaterThan(3);
    schedule.mockClear();
    for (const opened of ['2026-10-12T15:01:00.000Z', '2026-10-12T18:00:00.000Z', '2026-10-12T23:00:00.000Z']) {
      jest.setSystemTime(new Date(opened));
      await api.syncSubscriptions();
      expect(rows()).toEqual(after);
    }
    expect(schedule).toHaveBeenCalled();
    // Opening the app sets the same alarms again, as before; never one already delivered.
    const revisions = new Map(after.map(row => [row.id, row.revision]));
    expect(schedule.mock.calls.every(([reminder]) => revisions.get(reminder.id) === reminder.revision)).toBe(true);
    const delivered = after.filter(row => row.delivery_status === 'delivered').map(row => row.id);
    expect(schedule.mock.calls.some(([reminder]) => delivered.includes(reminder.id))).toBe(false);
    // An old title together with a real change is still rescheduled.
    f.native.exec("UPDATE subscription_reminders SET title = 'Pendiente se cobra en 1 días' WHERE title = 'Pendiente se cobra en 1 día'");
    const { id } = (await api.getSubscriptions()).find(value => value.name === 'Pendiente')!;
    const old = rows().filter(row => row.title === 'Pendiente se cobra en 1 días');
    await api.updateSubscription(id, { amount: 2000 });
    const changed = rows().filter(row => old.some(value => value.id === row.id));
    expect(changed.length).toBeGreaterThan(0);
    expect(changed.map(row => [row.title, row.revision])).toEqual(old.map(row => ['Pendiente se cobra en 1 día', row.revision + 1]));
  } finally { f.native.close(); }
});
