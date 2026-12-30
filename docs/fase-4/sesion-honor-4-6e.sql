-- Synthetic data for SESION_HONOR_4_6E.md. Only for com.smartfin.prueba, through scripts/pruebaData.js.
-- Dates are relative to the day it is applied. It can be applied again: it only replaces its own rows.
BEGIN;
DELETE FROM subscription_reminders WHERE occurrence_id IN (SELECT id FROM subscription_occurrences WHERE subscription_id LIKE 'honor46e-%');
DELETE FROM cash_flow_events WHERE source_entity_type = 'subscription_occurrence'
  AND source_entity_id IN (SELECT id FROM subscription_occurrences WHERE subscription_id LIKE 'honor46e-%');
DELETE FROM smart_alerts WHERE related_entity_id LIKE 'honor46e-%'
  OR related_entity_id IN (SELECT id FROM subscription_occurrences WHERE subscription_id LIKE 'honor46e-%');
DELETE FROM subscription_occurrences WHERE subscription_id LIKE 'honor46e-%';
DELETE FROM recurring_subscriptions WHERE id LIKE 'honor46e-%';
DELETE FROM transactions WHERE id = 'honor46e-movement';
INSERT INTO accounts (id, name, type, status, currency, balance_amount, created_at, updated_at) VALUES
  ('honor46e-bank', 'Banco de prueba', 'bankAccount', 'active', 'COP', 500000, date('now', 'localtime'), date('now', 'localtime')),
  ('honor46e-closed', 'Ahorros cerrada', 'savingsAccount', 'closed', 'COP', 0, date('now', 'localtime'), date('now', 'localtime'))
  ON CONFLICT (id) DO NOTHING;
INSERT INTO transactions (id, amount, currency, description, date, civil_date, time_zone, date_precision, account_id, type, direction, status,
    merchant_name, created_at, updated_at) VALUES
  ('honor46e-movement', 19900.5, 'COP', 'Música prueba', date('now', 'localtime') || 'T12:00:00.000Z', date('now', 'localtime'), 'America/Bogota', 'day',
    'honor46e-bank', 'expense', 'outflow', 'posted', 'Música prueba', date('now', 'localtime'), date('now', 'localtime'));
-- Weekly from today, so «Próximos 30 días» shows several charges in a row; and monthly on the 31st with its account closed.
INSERT INTO recurring_subscriptions (id, name, merchant_name, amount, currency, account_id, billing_day, periodicity, status, anchor_date,
    generation_cursor, reminders_json, created_at, updated_at) VALUES
  ('honor46e-music', 'Música prueba', 'Música prueba', 19900.5, 'COP', 'honor46e-bank', CAST(strftime('%d', 'now', 'localtime') AS INTEGER),
    'weekly', 'active', date('now', 'localtime'), date('now', 'localtime'), '{"enabled":false,"offsets":[1],"hour":9,"minute":0}',
    strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('honor46e-gym', 'Gimnasio prueba', NULL, 89900, 'COP', 'honor46e-closed', 31,
    'monthly', 'active', date('now', 'localtime', 'start of month', '+1 month', '-1 day'),
    date('now', 'localtime', 'start of month', '+1 month', '-1 day'),
    '{"enabled":false,"offsets":[1],"hour":9,"minute":0}',
    strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
COMMIT;
