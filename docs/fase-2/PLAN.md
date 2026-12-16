# Fase 2 — Cuentas y categorías base («Otros» y «Tarjeta por clasificar»)

> Ruta en el repositorio: `docs/fase-2/PLAN.md`. Es la fuente de verdad de esta fase.
> Claude Code lo lee al empezar cada sesión y actualiza el **tablero** (§8) al terminarla.
> Solo el propietario modifica las secciones 1 a 4.

## 1. Objetivo y alcance

Que una instalación nueva, una actualización desde una base antigua y un borrado de datos financieros dejen la app con
sus registros base y con todos los flujos de categorías y tarjetas funcionando.

| # | Defecto | Reproducción |
|---|---|---|
| 1 | Una instalación nueva no tiene categorías: «Otros» (`category-other`) no existe. | `firstInstallCategories.repro.ts` (aceptación «Otros exists on a fresh installation») |
| 2 | Sin «Otros», `deleteCategory` rechaza borrar cualquier categoría propia («No existe la categoria Otros para reasignar movimientos.»). | `firstInstallCategories.repro.ts` (aceptación «a custom category can be deleted…») |
| 3 | El borrado de datos financieros elimina «Otros» y el borrado de categorías vuelve a fallar. | `firstInstallCategories.repro.ts` (aceptación «Otros survives…») |
| 4 | «Tarjeta por clasificar» (`account-credit-card-unclassified`) es de tipo `bankAccount`, así que se trata como cuenta débito: aparece en la pantalla débito, se puede editar y cerrar desde allí, y bloquea un alta débito con su mismo banco y nombre. Si se cierra, `ensureUnclassifiedCreditCardAccount` la devuelve cerrada y los gastos a crédito posteriores van a una cuenta cerrada. Aplazado de 1b (D-F). | Se crea en 2.2 |
| 5 | `seedSmartFinDatabase` (abre la base y escribe datos demo) sigue exportado en `src/database/index.ts`, aunque la app no lo llama. | — |

**Hechos del código en `0d88084` (a confirmar en 2.0):**
- `getDebitCardsOverview.isDebitCardAccount` y las cuentas de origen del pago de tarjeta (`CreditCardsScreen.tsx:274` y
  `isPaymentSourceAccount` en `creditCardTransactionRelations.ts:188`) filtran por tipo (`bankAccount`/`savingsAccount`/`cash`), sin excluir el ID.
- `deleteDebitCard` (`manageDebitCards.ts:180`) no tiene guardia de tipo ni de ID. `saveDebitCardFromForm` rechaza cuentas no débito (E3),
  pero «Tarjeta por clasificar» es `bankAccount` y pasa la guardia.
- `saveCategories` usa `INSERT OR REPLACE`: llamarlo sobre una categoría existente sobrescribe su nombre y color.
- `deleteCategoryAndReassign` ejecuta 11 sentencias seguidas sin transacción explícita en el repositorio (ver D-F5).

**Fuera de alcance:**
- Fases 3 a 7: IA (incluido el formato numérico del prompt), UX general, teclado, mojibake, restauración y C3B, diseño, presupuestos.
- Cambiar el tipo guardado de «Tarjeta por clasificar» o cualquier otro dato existente, salvo lo que apruebe D-F4.
- Migraciones, esquema, dependencias, `.nvmrc`/`engines`, parches del driver y código nativo.
- Retirar los repositorios mock y la versión síncrona de `getDashboardSummary`: los usan pruebas y helpers de referencia (backlog transversal).
- 1a.5, decisión A, diagnóstico D-E y el backlog técnico de `docs/cierre-fase1b.md` §6.

Si una etapa descubre que necesita algo fuera de alcance, **se detiene y lo informa**.

## 2. Decisiones del propietario

| Id | Decisión propuesta | Estado |
|---|---|---|
| **D-F1** (categorías iniciales) | Si la tabla `categories` está vacía (instalación nueva o tras el borrado financiero), se crea el **conjunto base de 10** con IDs fijos (Ingresos, Alimentación, Transporte, Vivienda, Entretenimiento, Salud, Servicios, Deudas, Inversiones y Otros). Si ya hay categorías, solo se asegura «Otros»; nunca se recrean las que el usuario borró. La lista vive en el dominio de `categories`, no en el mock. *Alternativa:* crear solo «Otros».| Aprobada (2026-12-14) |
| **D-F2** (cuándo se asegura) | Un caso de uso idempotente, `ensureBaseCategories`, se ejecuta (a) al abrir la app, después de las migraciones; (b) después de un borrado financiero confirmado; y (c) dentro de `deleteCategory`, antes de reasignar, para que el borrado no dependa del arranque. Inserta solo los IDs que faltan y **nunca sobrescribe** el nombre ni el color de una categoría existente. Si falla al arrancar, la app abre igual y se reintenta en el siguiente arranque. Sin migración. *Alternativa descartada:* migración 6, que cambia el esquema y exige campaña Android. | Aprobada (2026-12-14) |
| **D-F3** (protección de «Tarjeta por clasificar») | Es una cuenta del sistema: se identifica por ID con un predicado único y solo recibe compras a crédito. (a) Se excluye de la pantalla y el resumen débito, de las cuentas de origen del pago de tarjeta y de los selectores de cuenta de: alta manual de gastos débito e ingresos, transferencias (origen y destino), gastos compartidos y suscripciones. (b) En los casos de uso, cualquier operación que movería su saldo, la cerraría o la editaría se rechaza con cero escrituras (`saveManualTransaction`, transferencias, gastos compartidos, suscripciones, `deleteDebitCard`, `saveDebitCardFromForm`). (c) No cuenta para la identidad de A1/E2. (d) El dashboard no se cambia: con (a) y (b), su saldo no puede dejar de ser 0. Si alguna instalación ya tiene un saldo distinto de 0, se informa y pasa a D-E; no se corrige. Su tipo y sus datos guardados no cambian. Precisiones del 2026-12-15: (b) se aplica al pie de la letra también a los movimientos heredados de antes de la 2.2: una edición que movería su saldo (importe, cuenta, tipo, medio de pago o destino) se rechaza, y solo se admiten cambios descriptivos; una suscripción heredada sobre ella conserva sus cambios descriptivos y se marca para elegir otra cuenta. Borrar un movimiento heredado sobre ella se permite: es la vía para limpiar un saldo heredado y revierte solo ese movimiento. Un pago de tarjeta (`creditCardPayment`) cuyo destino sea ella se rechaza con cero escrituras, en alta y en edición; un pago heredado con ese destino solo admite cambios descriptivos (etapa 2.2C). El saldo total de Movimientos no se cambia, igual que (d). Pasan a la Fase 3: que la IA conserve el medio crédito al editar una compra heredada en ella, y quitarla de las opciones del planificador de IA. | Aprobada (2026-12-14); precisada (2026-12-15) |
| **D-F4** (instalaciones con la cuenta ya cerrada) | Si «Tarjeta por clasificar» está cerrada, `ensureUnclassifiedCreditCardAccount` la **reactiva** (solo `status` y `updated_at`; saldo y movimientos intactos) cuando una compra a crédito la necesita. Es una excepción explícita a E1, porque E1 trata de cuentas del usuario. *Alternativa:* no reactivarla y rechazar la compra con un mensaje. Precisiones del 2026-12-15: solo se reactiva si su saldo guardado es 0; con otro saldo la compra se rechaza y la cuenta sigue cerrada. Una edición de una compra cuya tarjeta real está cerrada se rechaza con cero escrituras (formulario, acción rápida, cuotas, IA o edición sin cuenta elegida): nunca pasa sola a «Tarjeta por clasificar»; se puede mover eligiendo otra tarjeta activa o pasándola a Débito. | Aprobada (2026-12-14): reactivar; precisada (2026-12-15): solo con saldo 0 |
| **D-F5** (atomicidad del borrado de categorías) | Si 2.0 confirma que `deleteCategoryAndReassign` no corre en una transacción, se **registra** como pendiente y se corrige junto con la campaña Android de la Fase 5. No se cambia en esta fase. Motivo: el fallo a mitad es improbable, no mueve saldos y corregirlo toca transacciones, lo que exige campaña. *Alternativa:* corregirlo aquí en una etapa 2.3B con una campaña API 24 y API 35 al final. | Propuesta |
| **D-F6** (código muerto) | Se retira `seedSmartFinDatabase` y su export. `seedCreditCardDemoData` y los mocks se retiran solo si 2.0 confirma que nada fuera de las pruebas los usa; si no, pasan al backlog. | Propuesta |
| **D-F7** (deuda de compras sin clasificar) | Las compras a crédito en «Tarjeta por clasificar» no suman a la deuda ni restan del patrimonio en el dashboard. No se corrige en la Fase 2 porque cambia cifras de dinero. En 2.2 se añade una caracterización que lo demuestre, y se decide en una fase posterior. | Registrada (2026-12-14) |

## 3. Invariantes

- Deuda de cada tarjeta = Σ compras − Σ pagos, derivada de los movimientos y en centavos exactos.
- Ningún movimiento cuenta dos veces como gasto o ingreso. Las transferencias y los pagos de tarjeta no son gasto.
- Una operación rechazada no escribe nada. Un comando repetido no duplica nada: asegurar los registros base dos veces da las mismas filas.
- Ningún saldo, movimiento ni extracto se reescribe. Las únicas escrituras nuevas son filas de categorías que faltan y, si se aprueba D-F4, el estado de «Tarjeta por clasificar».
- Ninguna categoría existente cambia de nombre, color, tipo o macrocategoría por el aseguramiento.
- Después de cualquier operación, `PRAGMA foreign_key_check` queda vacío: ningún movimiento, división, comercio, sobre o suscripción apunta a una categoría inexistente.
- Solo datos sintéticos.
- Ninguna prueba, reproducción u oráculo se debilita, omite o reescribe sin aprobación del propietario y revisión de `test-reviewer`.

## 4. Proceso ligero (obligatorio en esta fase)

Se mantiene la regla «Rigor proporcional» de `smartfin-phase-delivery`. Para esta fase:

| Tipo de cambio | Lo que se exige | Lo que **no** se exige |
|---|---|---|
| Aseguramiento idempotente de filas base (2.1) | SQLite real en Node: instalación nueva, base antigua sin «Otros», base con «Otros» renombrado, borrado financiero, doble ejecución y ejecución concurrente; `foreign_key_check` vacío | Matriz de inyección de fallos, campaña Android |
| Guardia o filtro sin escrituras nuevas (2.2) | Rechazo ⇒ **cero escrituras** (tablas antes y después) en cada punto de entrada; casos válidos intactos; prueba de render de las pantallas afectadas | Campaña Android |
| Reactivación de D-F4 (2.2) | Solo cambian `status` y `updated_at`; saldo, movimientos y patrimonio idénticos | Inyección de fallos |
| Retirar código sin consumidores (2.3) | `tsc`, lint y Jest completos sin cambios de cifras ajenas | Informe propio |

**Reglas de entrega:**
1. **Diffs pequeños.** Como guía, ≤ 300 líneas de código de producción por etapa.
2. **Sin SQL nuevo.** El aseguramiento y las guardias reutilizan los métodos existentes de los repositorios. Si una etapa necesita SQL nuevo, transacciones, esquema o nativo, **se detiene y pregunta**: eso activaría la campaña Android.
3. **Evidencia.** No se versionan archivos JSON nuevos en `docs/`. Las evidencias de Jest van a `artifacts/`.
4. **Informe de etapa de una página** en la descripción del commit o PR (formato en §6).
5. **Un solo documento de fase:** `docs/cierre-fase2.md`, de máximo 2 páginas, con las secciones obligatorias de `smartfin-phase-delivery`.
6. **Android.** Sin cambios de SQL, transacciones ni nativo no hay campaña de equivalencia: basta la prueba manual de §7.
7. **Revisores** según `CLAUDE.md`, una pasada por etapa. Los hallazgos se resuelven en la misma etapa o pasan a pendientes.

## 5. Etapas

| Etapa | Contenido | Criterio de aceptación |
|---|---|---|
| **2.0 Preparación** | (a) Versionar este plan en la rama `fase-2`. (b) Estado inicial en solo lectura: commit, `/verificar`, `npm run test:reproductions`. (c) Inventario: punto de arranque donde la app abre la base (dónde llamar a `ensureBaseCategories`); todos los consumidores de `UNCLASSIFIED_CREDIT_CARD_ACCOUNT_ID` y de los filtros por tipo `bankAccount` (débito, origen de pagos, IA, A1/E2, dashboard y patrimonio); si `deleteCategoryAndReassign` corre dentro de alguna transacción del llamador (D-F5); consumidores de `seedSmartFinDatabase`, `seedCreditCardDemoData` y los mocks (D-F6). No se cambia código de producto. | Tablero con el estado inicial y las cifras reales. Inventario con archivo:línea. Respuesta explícita para D-F5 y D-F6. Sin cambios en `src/` ni `android/`. |
| **2.1 «Otros» y categorías base (D-F1, D-F2)** | `BASE_CATEGORIES` en el dominio de `categories` y `ensureBaseCategories` (lee, inserta solo los IDs que faltan, nunca sobrescribe). Llamadas en el arranque, tras el borrado financiero confirmado y en `deleteCategory`. Promover las 3 `test.failing` de `firstInstallCategories.repro.ts` y retirar sus caracterizaciones, con revisión de `test-reviewer`. | Pasan las 3 aceptaciones. Instalación nueva ⇒ las 10 base (o solo «Otros», según D-F1). Base antigua con categorías propias y sin «Otros» ⇒ solo se añade «Otros» y las propias quedan idénticas. «Otros» renombrado o recoloreado no se sobrescribe. Dos ejecuciones seguidas o concurrentes ⇒ mismas filas. Borrado financiero ⇒ «Otros» vuelve y borrar una categoría reasigna a «Otros». `foreign_key_check` vacío en todos los escenarios. Un fallo del aseguramiento no impide abrir la app. |
| **2.2 «Tarjeta por clasificar» (D-F3, D-F4)** | Primero, una reproducción que falle hoy (`unclassifiedCardProtection.repro.ts`): la cuenta aparece en el resumen débito y entre las cuentas de origen del pago; `deleteDebitCard` la cierra; `saveDebitCardFromForm` la renombra; un alta débito con su banco y nombre se rechaza por A1; cerrada, la siguiente compra a crédito sin tarjeta va a una cuenta cerrada. Después, un predicado único `isSystemAccount` (o equivalente) y aplicar D-F3 y D-F4. | No aparece en la pantalla débito ni como origen de pago. Cerrarla o editarla por cualquier flujo se rechaza con cero escrituras. Un alta débito con ese banco y nombre no choca con ella. Con D-F4: una cuenta cerrada se reactiva al necesitarla, con saldo, movimientos y patrimonio idénticos. Las compras a crédito con y sin tarjeta, los pagos y la deuda quedan iguales. E3 sigue pasando. Pruebas de render de la pantalla débito y del modal de pago. |
| **2.2C Pago de tarjeta hacia «Tarjeta por clasificar» (D-F3 b)** | Primero, una reproducción que falle hoy (`unclassifiedCardPayment.repro.ts`): `saveManualTransaction` acepta un `creditCardPayment` con destino «Tarjeta por clasificar», en alta y en edición, y un pago heredado con ese destino admite cambios que mueven dinero. Después, extender la guardia de D-F3 (b) al destino de los pagos de tarjeta. | El alta y la edición se rechazan con cero escrituras en el caso de uso (`saveManualTransaction`; `registerCreditCardPayment` ya exige una tarjeta real). La IA no registra pagos de tarjeta. Un pago heredado con ese destino solo admite cambios descriptivos. Los pagos hacia tarjetas reales quedan idénticos. |
| **2.3 Limpieza y documentación (D-F6)** | Retirar `seedSmartFinDatabase` (y lo que permita D-F6). Alinear la documentación con el código: ARQUITECTURA §4–5, BASE_DE_DATOS §3, §11 y §13, MODULOS_Y_FLUJOS y PRODUCTO_Y_ALCANCE (registros base, cuándo se aseguran, cuenta del sistema). | `tsc`, lint y Jest sin regresiones. Ninguna referencia a lo retirado fuera de las pruebas. La documentación describe «Otros», el conjunto base y «Tarjeta por clasificar» como el código. |
| **2.4 Cierre** | Prueba manual del propietario (§7). `docs/cierre-fase2.md`, fila en `INDICE.md`, actualización de `ROADMAP.md` y `PRUEBAS_Y_CALIDAD.md`. Pendientes por destino (incluido D-F5 si quedó registrado). | Documentación coherente con el código. Sin `test.failing` de Fase 2. La revisión final no tiene hallazgos críticos ni altos abiertos. Merge a `main` autorizado, **sin squash**. |

### Pendientes para el cierre (2.4)

- **Fase 3:** que la IA conserve el medio crédito al editar una compra heredada en «Tarjeta por clasificar» (hoy calcula «Débito» y se rechaza con un mensaje confuso); quitar esa cuenta de las opciones del planificador de IA (`aiCommandPlanner.ts`). Decisión del propietario, 2026-12-15.

## 6. Informe de etapa (máximo una página)

1. Rama, commit inicial y commit final.
2. Archivos cambiados (A/M/D) y una línea de motivo por archivo.
3. Decisión aplicada.
4. Pruebas: suites y pruebas aprobadas, omitidas y fallidas, antes y después. Copiar las cifras reales de `/verificar` y `test:reproductions`.
5. Qué `test.failing` pasó a la suite estable y qué caracterización se eliminó.
6. Revisores invocados: hallazgos y cómo se resolvieron.
7. Riesgos, pendientes y lo que no se hizo.

## 7. Prueba manual (propietario, en 2.4)

Con una build de prueba (`com.smartfin.prueba` o equivalente), nunca con datos reales:

1. **Instalación nueva:** abrir Categorías. Deben aparecer «Otros» y, según D-F1, el resto del conjunto base.
2. Crear la categoría «Mascotas», registrar un gasto con ella y borrarla. **El gasto debe quedar en «Otros».**
3. Intentar borrar «Otros». **Debe rechazarse.**
4. Ajustes → borrar datos financieros. Después, crear una categoría y borrarla. **Debe funcionar y «Otros» debe existir.**
5. Registrar una compra a crédito sin tarjeta. **Debe ir a «Tarjeta por clasificar».** Comprobar que esa cuenta **no aparece** en Cuentas débito ni como cuenta de origen al pagar una tarjeta.
6. Crear una cuenta débito con el mismo banco y nombre que «Tarjeta por clasificar». **No debe chocar con ella.**
7. **Actualización:** instalar la build de `main` anterior a la fase, crear una categoría propia (sin «Otros») y luego instalar la build nueva encima. **Debe aparecer «Otros» y la categoría propia debe seguir igual.**
8. Si se aprobó D-F4: en la build anterior, cerrar «Tarjeta por clasificar» desde Cuentas débito con saldo 0; actualizar y registrar una compra a crédito sin tarjeta. **La compra debe quedar en la cuenta reactivada, sin cambios de saldo.** Si se cerró con un saldo distinto de 0, la compra se rechaza («Selecciona una cuenta activa con moneda compatible.») y la cuenta sigue cerrada (decisión del propietario, 2026-12-15).
9. **Recuperación del borrado** (añadido en la corrección de 2.1; ninguna prueba automática renderiza `AppNavigator`): borrar los datos financieros y, mientras se ejecuta, mandar la app a segundo plano o cerrarla; volver a la app o abrirla de nuevo y entrar en Categorías (si ya estaba abierta, salir y volver a entrar). **Deben estar «Otros» y el resto del conjunto base**, y borrar una categoría nueva debe reasignar a «Otros».
10. Abrir Movimientos y pulsar «+» para registrar un gasto débito, un ingreso y una transferencia. **La cuenta preseleccionada no es «Tarjeta por clasificar»**, y esa cuenta no aparece en los selectores (añadido en la 2.2C).

## 8. Tablero

|Etapa|Estado|Rama / commit|Evidencia clave|
|-|-|-|-|
|2.0 Preparación|Hecha|`fase-2` desde `origin/main` `cd4b1664`; plan en `07fd4778`|tsc 0 errores; lint 0 errores y 9 avisos; skills idénticas; hooks 357/357; Jest estable 132 suites aprobadas y 7 omitidas, 2252 pruebas aprobadas, 14 omitidas y 0 fallidas; reproducciones 5/5 suites y 14/14 pruebas (3 `test.failing` en `firstInstallCategories.repro.ts`). D-F5: sin transacción. D-F6: `seedSmartFinDatabase` y `seedCreditCardDemoData` sin consumidores; los mocks se usan en `getDashboardSummary` y en la reproducción, así que pasan al backlog. Inventario completo en el informe del commit de 2.0.|
|2.1 «Otros» y categorías base|Hecha; revisión del propietario aprobada|`fase-2`: `b3111fc0` → `387fe96d`|D-F1 y D-F2 aprobadas (2026-12-14). `ensureBaseCategories` y `tryEnsureBaseCategories` en `categories/useCases/baseCategories.ts`; se llaman al abrir y después del borrado confirmado (AppNavigator), y en `deleteCategory` solo si falta «Otros», tras validar. Las 3 `test.failing` pasan a `__tests__/baseCategoriesPhase2.test.ts` (SQLite real); `firstInstallCategories.repro.ts` se retira. tsc 0 errores; lint 0 errores y 9 avisos; skills idénticas; hooks 357/357; Jest estable 133 suites aprobadas y 7 omitidas, 2264 pruebas aprobadas, 14 omitidas y 0 fallidas; reproducciones 4/4 suites y 6/6 pruebas. Revisores: financial-reviewer, test-reviewer y code-quality-reviewer aprobaron el delta final. Pendientes: el cableado de AppNavigator sin prueba de render (prueba manual §7, pasos 1, 4 y 7); la carrera entre lectura y `INSERT OR REPLACE` aceptada (corregirla exige SQL nuevo); D-F5. La corrección (`ce8b2a64`) la aprobó el propietario el 2026-12-15.|
|2.2 «Tarjeta por clasificar»|Hecha; aprobada por el propietario (2026-12-15)|`fase-2`: `915238ba` (reproducción) → `7f064981`|D-F4 aprobada (2026-12-14); el propietario decidió el 2026-12-15 reactivar solo con saldo 0 e invertir la caracterización de `debitAccountTargetPhase1b3D.test.ts:151`. `isSystemAccount` en `accounts/useCases/systemAccounts.ts`; la cuenta sale de la pantalla débito, del origen del pago (misma regla en la pantalla y en `registerCreditCardPayment`) y de A1/E2; `deleteDebitCard` y `saveDebitCardFromForm` la rechazan sin escrituras. `saveManualTransaction` aplica los impactos sobre la lectura fresca de cuentas (una edición ya no guarda cerrada la cuenta reactivada). La reproducción se promueve a `__tests__/unclassifiedCardProtectionPhase2.test.tsx` (15 pruebas, SQLite real, render de la pantalla débito y del modal de pago) y se retira. tsc 0 errores; lint 0 errores y 9 avisos; skills idénticas; hooks 357/357; Jest estable 134 suites aprobadas y 7 omitidas, 2280 pruebas aprobadas, 14 omitidas y 0 fallidas; reproducciones 4/4 suites y 6/6 pruebas. Revisores: financial-reviewer aprobó con condiciones (registrar dos hallazgos bajos); test-reviewer y code-quality-reviewer aprobaron. Para decidir: (1) una edición por IA o manual de una compra en una tarjeta real cerrada la pasa a «Tarjeta por clasificar» y, con D-F4, ahora también si esa cuenta estaba cerrada con saldo 0 (antes se rechazaba); (2) la regla del saldo 0 se evalúa antes de que la edición revierta su impacto débito, así que una cuenta reactivada puede terminar con saldo distinto de 0 (prueba «D-F4 in an edit», +10.000 en patrimonio). El propietario los pasó a la 2.2B (2026-12-15). La IA no crea compras sin tarjeta (`executeAiCommandPlan.ts:276`).|
|2.2B Selectores y guardias de alta manual, transferencias, gastos compartidos y suscripciones; D-F7|Hecha; aprobada por el propietario (2026-12-15)|`fase-2`: `8b8cc63a` (reproducción) → `b44dc7f7`|Decisiones del propietario (2026-12-15): (1) una edición de una compra en su tarjeta real cerrada se rechaza sin escrituras, se puede mover eligiendo otra tarjeta activa o Débito; (2) toda alta o edición que movería el saldo de «Tarjeta por clasificar» se rechaza (D-F3 b al pie de la letra; un movimiento heredado solo admite ediciones que no muevan su saldo); (3) el borrado de movimientos heredados queda pendiente. D-F3 (a): `isSelectableDebitAccount` (`accounts/useCases/systemAccounts.ts`) en el formulario (gasto débito, ingreso, origen y destino de transferencia), en los valores por defecto de `TransactionsScreen` y en la acción rápida; `selectableSubscriptionAccounts` la excluye. D-F3 (b): `requireNoSystemAccountImpact` en `saveManualTransaction` (SYSTEM_ACCOUNT_BALANCE_MESSAGE en altas, SYSTEM_ACCOUNT_LEGACY_MESSAGE en ediciones heredadas), tras la validación de importe y antes de resolver la tarjeta; `cashMovement` de gastos compartidos y `validateSubscription` la rechazan; una suscripción heredada conserva ediciones descriptivas y genera `subscription_account_invalid`. Decisión 1 en `saveManualTransaction` (cuenta elegida o, sin cuenta, la de la compra) y en la acción de cuotas de `updateTransactionQuickly`. Los dos hallazgos de la 2.2 quedan cerrados: la guardia actúa antes de la reactivación D-F4 (prueba «cerrada con saldo 0»). D-F7 caracterizado: una compra en la cuenta del sistema no cambia deuda ni patrimonio. La reproducción se promueve a `__tests__/unclassifiedCardGuardsPhase2.test.tsx` (24 pruebas, SQLite real y render del formulario) y se retira; «D-F4 in an edit» de la 2.2 se rehízo (su estado de partida ahora se rechaza). Sin SQL nuevo. tsc 0 errores; lint 0 errores y 9 avisos; skills idénticas; hooks 357/357; Jest estable 135 suites aprobadas y 7 omitidas, 2303 pruebas aprobadas, 14 omitidas y 0 fallidas; reproducciones 4/4 suites y 6/6 pruebas. Revisores: financial-reviewer, test-reviewer y code-quality-reviewer aprobaron tras dos rondas. Pendientes para el propietario: (a) borrado de movimientos heredados en la cuenta (decisión 3); (b) la IA calcula «Débito» al editar una compra heredada en la cuenta y se rechaza con un mensaje confuso (conservar el medio crédito es un cambio funcional); (c) un `creditCardPayment` con destino «Tarjeta por clasificar» llamado directamente al caso de uso baja el banco sin reducir deuda (sin entrada en UI ni IA; un pago heredado con ese destino lo conserva al editarse); (d) las opciones del planificador de IA y `totalBalance` de `TransactionsScreen` siguen incluyendo la cuenta. Las decisiones del 2026-12-15 y la regla del saldo 0 quedan en la §2 (D-F3 y D-F4), con autorización del propietario. Revisión del propietario (2026-12-15): aprobada. Decisiones sobre los pendientes: (a) borrar un movimiento heredado se permite (prueba en `unclassifiedCardGuardsPhase2.test.tsx`, sin código nuevo); (b) y el planificador de IA de (d) pasan a la Fase 3; el saldo total de Movimientos no se cambia; (c) es la etapa 2.2C. Sin render de `TransactionsScreen` para sus valores por defecto.|
|2.2C Pago de tarjeta hacia «Tarjeta por clasificar»|En curso|`fase-2`: reproducción en este commit|Reproducción `__tests__/reproductions/unclassifiedCardPayment.repro.ts`: 3 caracterizaciones y 3 `test.failing` (alta, edición hacia la cuenta y pago heredado con importe nuevo), 6/6 antes de corregir.|
|2.3 Limpieza y documentación|Pendiente|—|—|
|2.4 Cierre|Pendiente|—|—|
