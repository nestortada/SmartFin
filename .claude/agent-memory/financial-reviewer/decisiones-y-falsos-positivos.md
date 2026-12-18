# Decisiones verificadas y falsos positivos

Comportamientos que parecen defectos u optimizaciones pendientes y no lo son. Antes de reportar uno de estos como hallazgo, comprueba que la condición «Aplicable mientras» ha cambiado.

## F1: `saveSQLiteRowPreservingIdentity` escribe aunque la fila no cambie
- Estado: confirmado
- Problema o decisión: el helper que sustituyó a `INSERT OR REPLACE` en tarjetas (fase 1a.3A) hace siempre un `UPDATE` por fila, también si es idéntica, para conservar la paridad con `REPLACE`: las mismas posiciones de escritura validadas en Android y el mismo incremento de `financial_data_revision`. Omitir el UPDATE idéntico se evaluó y se descartó; no lo propongas como optimización. Los `INSERT OR REPLACE` que quedan en `categories`, `subcategories`, `smart_alerts`, `merchant_mappings` y `app_settings` se clasificaron como de riesgo bajo: sus hijos usan FK `NO ACTION` y la tabla no tiene columnas sin escribir.
- Evidencia: `__tests__/safePersistencePhase1a3A.test.ts:161-176` (un único `UPDATE` y revisión +1); comentario de `src/database/saveSQLiteRowPreservingIdentity.ts:9-11`; `docs/persistencia-segura-fase1a3A.md`.
- Archivos y pruebas: `src/database/saveSQLiteRowPreservingIdentity.ts`, `src/modules/creditCards/repositories/sqliteCreditCardRepository.ts`.
- Aplicable mientras: las campañas Android y la matriz 6B.3 dependan de esas posiciones de escritura y de esa semántica de revisión. La clasificación de riesgo bajo de los REPLACE restantes vale solo mientras los hijos de esas tablas sigan con FK `NO ACTION` y el REPLACE escriba todas sus columnas; no cubre un REPLACE nuevo, una FK nueva con `ON DELETE CASCADE/SET NULL` ni una columna que el REPLACE no escriba, que se revisan como hallazgo.
- Última validación: 2026-11-28 en a40a33b.

## F2: los totales compartidos agrupan por `participation_key` y agregan cada relación por separado
- Estado: confirmado
- Problema o decisión: `shared_allocations.participation_id` tiene `ON DELETE SET NULL`; la identidad histórica es `participation_key` (`NOT NULL`), y los agregados no deben sustituirla por la FK. Cobros, devoluciones y aplicaciones se agregan cada uno por su lado, porque unir las filas en bruto multiplicaría el dinero. El `CAST` final impide que el driver redondee un total fuera del rango seguro antes de validarlo. No reportes «agrupar por la FK» ni «un JOIN sería más simple» como mejora.
- Evidencia: `__tests__/sharedFinancialTotals.test.ts:218-219` (con `participation_id = NULL` los totales no cambian) y `:230` (centavos cerca de `MAX_SAFE_INTEGER`); comentario de `src/modules/transactions/repositories/sharedFinancialTotalsSql.ts:2-7`.
- Archivos y pruebas: `src/modules/transactions/repositories/sharedFinancialTotalsSql.ts`, `src/modules/transactions/database/sharedExpenseSchema.ts`, `src/modules/transactions/repositories/sqliteSharedExpenseRepository.ts`.
- Aplicable mientras: la FK siga en `ON DELETE SET NULL` y `participation_key` sea la identidad del dominio.
- Última validación: 2026-11-28 en a40a33b.

## F3: el dashboard posterior a 6B.2 puede mostrar $1 más y la campaña `phase6a-precision` falla a propósito
- Estado: confirmado
- Problema o decisión: disponible, deuda y patrimonio usan `copAggregate`, la suma decimal exacta. Cuando el decimal termina en ,50 y la suma binaria anterior quedaba justo por debajo, el valor mostrado sube $1 (caso sintético P4). La campaña Android `phase6a-precision` falla en «shared: netWorth changed» porque exige el patrimonio binario anterior a 6A; su arnés está atestado en el APK y no se modificó. Es una diferencia intencional, no una regresión.
- Evidencia: `__tests__/dashboardAggregatesPhase6B2.test.ts:84` (P4) y `:239-240`; `docs/correccion-fase6b2.md` (campañas 37/38 y 38/39, la restante por esta diferencia).
- Archivos y pruebas: `src/shared/utils/exactCopCents.ts` (`copAggregate`), `src/modules/dashboard/useCases/getDashboardSummary.ts`, `scripts/phase6a/androidHarness.js`.
- Aplicable mientras: el arnés 6A atestado compare con el dashboard anterior a 6A y los agregados usen `copAggregate`. Solo cubre la subida de +$1 cuando el decimal exacto termina en ,50 (disponible, deuda y patrimonio) y el fallo «shared: netWorth changed» de `phase6a-precision`; cualquier otra diferencia o fallo de esa campaña se revisa como hallazgo.
- Última validación: 2026-11-28 en a40a33b.

## F4: el saldo de una cuenta débito existente no se edita (D-S) y el alta no reutiliza filas (A1)
- Estado: confirmado
- Problema o decisión: sustituye al antiguo defecto D2 (saldo negativo recortado a 0 al renombrar), corregido en la etapa 1b.3 y con su reproducción retirada. Editar una cuenta débito conserva el `REAL` guardado tal cual (negativo, con centavos o fuera de contrato); la pantalla lo muestra en solo lectura y un saldo distinto, también de la IA, se rechaza con cero escrituras. El alta (1b.3B, decisión A1 del 2026-12-05) rechaza un banco y nombre iguales a los de una cuenta débito activa y, si solo hay una cerrada, crea otra fila con un ID libre. No reportes como defecto que el saldo no sea editable ni que el ID nuevo lleve un sufijo `-N` cuando el ID base ya está ocupado; sí reporta cualquier escritura en un rechazo, un cambio de saldo o un cambio en la fila cerrada.
- Evidencia: `__tests__/accountFormsPhase1b3.test.tsx` (bloque «D-S»); `__tests__/debitAccountDuplicatePhase1b3B.test.tsx`; `docs/fase-1b/PLAN.md` §2 (D-S, A1).
- Archivos y pruebas: `src/modules/accounts/useCases/manageDebitCards.ts` (`saveDebitCardFromForm`), `src/modules/accounts/ui/components/DebitCardFormModal.tsx`, `src/modules/transactions/useCases/executeAiCommandPlan.ts`.
- Aplicable mientras: el propietario no apruebe ajustes de saldo desde la edición ni cambie A1.
- Última validación: 2026-12-05 en 1df53ccf.

## F5: «Otros» y las categorías base se aseguran sin migración y con `INSERT OR REPLACE` solo sobre IDs ausentes
- Estado: confirmado
- Problema o decisión: sustituye al antiguo defecto D3 («Otros» ausente en instalación nueva y tras el borrado financiero), corregido en la etapa 2.1 (D-F1 y D-F2, aprobadas el 2026-12-14) y con su reproducción retirada. `ensureBaseCategories` crea las 10 base si la tabla está vacía; si no, solo «Otros» si falta, y no recrea las que el usuario borró. Corre al abrir la app, después del borrado confirmado y en `deleteCategory` (solo si falta «Otros», después de validar: un rechazo no escribe). Pasa a `saveCategories` (`INSERT OR REPLACE`) solo los IDs ausentes en su lectura. La ventana entre esa lectura y la escritura se acepta porque ningún otro código inserta un ID base ausente (`updateCategory` solo reescribe filas existentes; los seeds de arranque se retiraron en la etapa 2.3, `eedbbb8c`); cerrarla exige SQL nuevo (`INSERT OR IGNORE`). Que asegurar y reasignar no compartan transacción está en D-F5. No reportes como defecto la ausencia de migración ni que el aseguramiento suba `financial_data_revision`; sí reporta cualquier sobrescritura de una categoría existente o una escritura en un rechazo.
- Evidencia: `__tests__/baseCategoriesPhase2.test.ts`; `docs/fase-2/PLAN.md` §2 (D-F1, D-F2, D-F5).
- Archivos y pruebas: `src/modules/categories/useCases/baseCategories.ts`, `src/modules/categories/useCases/manageCategories.ts` (`deleteCategory`), `src/navigation/AppNavigator.tsx`.
- Aplicable mientras: no haya SQL propio para el aseguramiento ni otro camino que inserte IDs base ausentes (incluido un seed de arranque nuevo).
- Última validación: 2026-12-16 en eedbbb8c.

## F6: el progreso derivado y el cierre no leen `paid_installments` y ningún caso de uso lo avanza (D-B, D4 → B, C-2, D7)
- Estado: confirmado
- Problema o decisión: sustituye al antiguo defecto D1 (progreso 0/N que bloqueaba el cierre), corregido en las etapas 1b.1 (D-B), 1b.1B (D4 → B) y 1b.1C (C-2) y con sus aceptaciones promovidas. El cierre de una tarjeta depende de la deuda conciliada y del cupo usado, no del calendario de cuotas: un plan con cuotas pendientes en una tarjeta sin deuda queda como historial. El progreso que se muestra se deriva: un plan liquidado sale completo (con marca «anticipado»); uno activo muestra «k de N cuotas facturadas», con k las cuotas del calendario del motor cuyo ciclo cerró antes de hoy. Solo sin calendario (tarjeta sin día de corte), con el movimiento cancelado, con 1 cuota o con un estado distinto de `active` se usa el valor guardado. El campo sigue existiendo: el repositorio lo escribe al guardar la compra, `saveManualTransaction.ts` lo reinicia a 0 cuando cambian las condiciones de la cuota y el resumen lo usa solo como respaldo en esos casos sin calendario; ningún caso de uso lo avanza. No reportes como defecto que `paid_installments` no avance ni que una tarjeta pagada con cuotas pendientes se pueda cerrar; sí reporta un cálculo de progreso o un bloqueo de cierre que vuelva a depender de esa columna.
- Evidencia: `__tests__/statementCapBilledProgressPhase1b.test.ts` (bloque «C-2»); `__tests__/creditCardClosurePhase1b.test.ts`; `__tests__/installmentSettlementPhase1b.test.ts`; la nota final de `__tests__/reproductions/creditCardInstallmentProgress.repro.ts`, donde solo queda la caracterización «ambiguous»; commits 293148e2 (1b.1, D-B) y 1d92e794 (1b.1C).
- Archivos y pruebas: `src/modules/creditCards/useCases/getCreditCardsOverview.ts` (`settledInstallment`, `billedInstallment`), `src/modules/creditCards/useCases/manageCreditCards.ts` (comentario D-B del cierre).
- Aplicable mientras: el propietario no defina «cuota pagada» como regla de producto (la caracterización «ambiguous» sigue abierta) ni un caso de uso lo avance ni el cierre o el progreso derivado lo lean.
- Última validación: 2026-12-18 en aff047ca.
