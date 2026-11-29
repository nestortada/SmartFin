# Fase 1b — Cierre de la Fase 1 (tarjetas, cuotas e importes)

> Ruta en el repositorio: `docs/fase-1b/PLAN.md`. Es la fuente de verdad de esta fase.
> Claude Code lo lee al empezar cada sesión y actualiza el **tablero** (§8) al terminarla.
> Solo el propietario modifica las secciones 1 a 4.

## 1. Objetivo y alcance

Cerrar la Fase 1 corrigiendo los defectos confirmados que siguen abiertos. Cada uno tiene una prueba `test.failing` en
`__tests__/reproductions/`.

| # | Defecto | Reproducción |
|---|---|---|
| 1 | Una tarjeta con compras a cuotas no se puede cerrar aunque su deuda sea 0 (`manageCreditCards.ts`). | `creditCardInstallmentProgress.repro.ts` |
| 2 | La IA acepta importes con más de dos decimales (0,004 · 0,005 · 10,005 · 1e-7) y los guarda. En suscripciones, 0,005 se convierte en 0,01. | `aiAmountValidation.repro.ts` |
| 3 | Una compra a cuotas positiva puede generar cuotas de 0 (0,40 en 2 cuotas; 1,20 en 3). El motor lo marca como `requiresDecision`. | `aiAmountValidation.repro.ts`, `installmentRounding.repro.ts` |
| 4 | Al renombrar una cuenta débito con saldo negativo, el saldo queda en 0 sin movimiento. El campo «Saldo actual» muestra el saldo redondeado y, si se vuelve a guardar, cambia el saldo sin movimiento. | `debitAccountEdit.repro.tsx` |
| 5 | `DEFAULT_MINIMUM_PAYMENT_RATIO` está duplicada (`getCreditCardsOverview.ts` y `creditCardTransactionRelations.ts`). | — |

**Fuera de alcance:**
- Fases 2 a 7: «Otros», privacidad de la IA, UX general, restauración y C3B, diseño, presupuestos.
- 1a.5 (conciliación bancaria) y la decisión A de `pendientes-fase1a4B.md`.
- Diagnóstico de saldos históricos desviados (D-E).
- Migraciones, dependencias, `.nvmrc`/`engines`, parches del driver.
- Archivar la evidencia histórica de `docs/`.

Excepción: si una etapa modifica un literal con mojibake, se corrige ese literal.

Si una etapa descubre que necesita algo fuera de alcance, **se detiene y lo informa**.

## 2. Decisiones del propietario

| Id | Decisión | Estado |
|---|---|---|
| **D-B** | Una tarjeta se puede cerrar cuando su deuda conciliada (Σ compras − Σ pagos, en centavos exactos) y su cupo usado son 0, aunque tenga cuotas pendientes en el calendario. Los planes se conservan como historial. | Aprobada |
| **D5** | Se rechaza, con un mensaje claro, cualquier importe con más de dos decimales o que en centavos sea ≤ 0. Aplica a IA, movimientos manuales y suscripciones. No se redondea en silencio. Los datos existentes no se reescriben. | Aprobada |
| **D-Z** | Se rechaza una compra a cuotas si su total en centavos es menor que el número de cuotas. El mensaje sugiere el máximo válido. Aplica a movimientos manuales e IA. Los planes existentes no se reescriben. | Aprobada |
| **D-S** | Editar una cuenta débito nunca cambia su saldo (positivo, negativo o con centavos). En esta fase el saldo se muestra en solo lectura y con los centavos exactos. No se crean ajustes sin aprobación. | Aprobada |
| **D4 → B** (liquidación anticipada) | Sustituye a D4. Un plan de cuotas queda **liquidado** desde la primera fecha *t* ≥ fecha de compra en la que la deuda conciliada de la tarjeta (Σ compras − Σ pagos hasta *t*, en centavos) es ≤ 0. Un plan liquidado: (1) muestra su progreso como completo («pagada anticipadamente» si fue antes de la última cuota); (2) no aporta cargos de cuota a los extractos de ciclos posteriores a *t*. La liquidación se **deriva** del historial, no se guarda: no se escriben `status` ni `paid_installments` (D7 se mantiene) y no hay migración. Una compra nueva posterior a *t* no anula la liquidación. Editar o borrar un pago anterior la recalcula. Los extractos cerrados o ya guardados no se reescriben (regla vigente de `statementWrite`). La aceptación `creditCardInstallmentProgress.repro.ts:82` se adapta para leer el progreso derivado y no la columna congelada: aprobado, con revisión de `test-reviewer`. | **Elegida B (2026-11-29). Regla pendiente de confirmar** |

## 3. Invariantes

- Deuda de cada tarjeta = Σ compras − Σ pagos, derivada de los movimientos y en centavos exactos.
- Σ de las cuotas facturadas = total de la compra. El residuo va en la última cuota (D2).
- Ningún movimiento cuenta dos veces como gasto o ingreso. Las transferencias y los pagos de tarjeta no son gasto.
- Una operación rechazada no escribe nada. Un comando repetido no duplica nada.
- Ningún dato histórico se reescribe, se recalcula ni se migra.
- Solo datos sintéticos.
- Ninguna prueba, reproducción u oráculo se debilita, omite o reescribe sin aprobación del propietario y revisión de `test-reviewer`.

## 4. Proceso ligero (obligatorio en esta fase)

SmartFin acumuló 25 fases, ~14.000 archivos de evidencia y hasta 11 rondas de validación por etapa. En esta fase, el
**rigor es proporcional al riesgo real del cambio**.

| Tipo de cambio | Lo que se exige | Lo que **no** se exige |
|---|---|---|
| Regla de validación sin escrituras nuevas (1b.1) | Pruebas de la regla y regresión de los casos que hoy funcionan | Matriz de inyección de fallos, campaña Android |
| Validación antes de escribir (1b.2) | En cada punto de entrada: rechazo ⇒ **cero escrituras** (comparación de tablas antes y después), y casos válidos intactos | Inyección de fallos por escritura, salvo que cambie el orden de las escrituras |
| Formulario o caso de uso que deja de escribir un campo (1b.3) | Saldo intacto, sin movimiento, patrimonio igual; prueba de render del formulario | Campaña Android |
| Refactorización equivalente (1b.1, constante) | Valores idénticos demostrados con pruebas existentes | Informe propio |

**Reglas de entrega:**
1. **Diffs pequeños.** Como guía, ≤ 300 líneas de código de producción por etapa. Si se supera, hay que justificarlo o dividir la etapa.
2. **Evidencia.** No se versionan archivos JSON nuevos en `docs/`. Las evidencias de Jest van a `artifacts/` (ya está configurado).
3. **Informe de etapa de una página** en la descripción del commit o PR (formato en §6). No se crea un documento de fase por etapa.
4. **Un solo documento de fase** para toda la «1b»: `docs/cierre-fase1b.md`, de máximo 2 páginas, con las secciones obligatorias de `smartfin-phase-delivery`.
5. **Android.**
   - La «1b» no debería tocar SQL, transacciones ni código nativo. Si es así, **no hay campaña de equivalencia**: basta la prueba manual de §7 en el teléfono.
   - Si alguna etapa termina cambiando SQL, transacciones o nativo, hay una sola campaña al final (API 24 y API 35), con autorización.
6. **Revisores** según `CLAUDE.md`, una pasada por etapa. Los hallazgos se resuelven en la misma etapa o pasan a pendientes.

## 5. Etapas

| Etapa | Contenido | Criterio de aceptación |
|---|---|---|
| **1b.0 Preparación** | (a) Versionar este plan. (b) Añadir una sección «Rigor proporcional» a `.claude/skills/smartfin-phase-delivery/SKILL.md` con la tabla de §4 como regla general del proyecto y ejecutar `npm run skills:sync`. (c) Estado inicial en solo lectura: commit, `/verificar`, `npm run test:reproductions` y lista de las `test.failing` vigentes de los defectos 1–4 con sus consumidores (incluidas las pantallas que muestran el estado de cuotas). No se cambia código de producto. | El tablero queda con el estado inicial y las cifras reales. `skills:check` pasa. No hay cambios en `src/` ni en `android/`. |
| **1b.1 Tarjetas** | Regla de cierre según D-B. Constante de pago mínimo en un único lugar del dominio (commit aparte). No incluye la liquidación anticipada. | La aceptación `:75` (cierre con deuda 0) pasa a la suite estable y su caracterización se elimina. Sigue rechazándose el cierre con deuda > 0 o con cupo usado. Los planes no se modifican. El pago mínimo calcula los mismos valores que antes. |
| **1b.1B Liquidación anticipada (D4 → B)** | Primero, una reproducción que demuestre el problema actual: compra a 6 cuotas pagada completa en el ciclo 1 ⇒ ¿los ciclos 2–6 siguen generando extractos «pendientes» con deuda 0? Después, aplicar la regla D4 → B en el progreso (`getCreditCardsOverview`) y en los cargos del extracto (`statementChargesForCycle`), sin escrituras nuevas ni migración. Adaptar la aceptación `:82`. | Con pago anticipado total, los ciclos posteriores no tienen cargos de ese plan y el progreso queda completo. Con pago cuota a cuota no cambia nada respecto a hoy. La deuda es idéntica antes y después en todos los escenarios. Σ cuotas facturadas ≤ total de la compra. Una compra nueva tras la liquidación solo factura sus propias cuotas. Editar o borrar el pago que liquidó reactiva los cargos desde el ciclo abierto. Los extractos cerrados no cambian. |
| **1b.2 Importes y cuotas** | D5 en IA, movimientos manuales y suscripciones, reutilizando `exactCopCents` y `copAmountInput`. D-Z al guardar compras a cuotas (manual e IA), con el máximo de cuotas válido indicado en la interfaz. | Pasan las aceptaciones de `aiAmountValidation`: 0,004 · 0,005 · 10,005 · 1e-7 se rechazan sin escrituras, y una compra positiva nunca genera una cuota de 0. Siguen siendo válidos 0,01 · 0,30 · 1.234,56 · 600.000 en 6 cuotas · 100.000 en 3. Suscripciones rechaza 0,005. Los mensajes se ven sin mojibake. |
| **1b.3 Saldo débito** | D-S en `manageDebitCards.ts` y `DebitCardFormModal.tsx`. | Pasa la aceptación de `debitAccountEdit`: renombrar no cambia ni −50.000,25 ni 123.456,78. No se crea ningún movimiento y el patrimonio no cambia. |
| **1b.4 Cierre** | Prueba manual del propietario (§7). Documento `docs/cierre-fase1b.md`, fila en `INDICE.md`, actualización de `ROADMAP.md` y `PRUEBAS_Y_CALIDAD.md`. Pendientes aplazados: 1a.5, decisión A, D-E y las reproducciones de otras fases. | Documentación coherente con el código. La revisión final no tiene hallazgos críticos ni altos abiertos. Merge a `main` autorizado. |

## 6. Informe de etapa (máximo una página)

1. Rama, commit inicial y commit final.
2. Archivos cambiados (A/M/D) y una línea de motivo por archivo.
3. Decisión aplicada.
4. Pruebas: suites y pruebas aprobadas, omitidas y fallidas, antes y después. Copiar las cifras reales de `/verificar` y `test:reproductions`.
5. Qué `test.failing` pasó a la suite estable y qué caracterización se eliminó.
6. Revisores invocados: hallazgos y cómo se resolvieron.
7. Riesgos, pendientes y lo que no se hizo.

## 7. Prueba manual en el teléfono (propietario, en 1b.4)

Con una instalación de prueba, nunca con datos reales:

1. Crear una tarjeta y una compra de 600.000 a 6 cuotas, pagar toda la deuda y cerrar la tarjeta. **Debe permitirlo.**
2. Con deuda pendiente, intentar cerrar la tarjeta. **Debe rechazarlo.**
3. Registrar una compra de 0,40 a 2 cuotas. **Debe rechazarla e indicar el máximo de cuotas.**
4. Pedir a la IA un gasto de 10,005. **Debe rechazarlo con un mensaje legible.**
5. Crear una cuenta débito, dejarla en negativo con un gasto y renombrarla. **El saldo negativo no debe cambiar.**
6. Registrar una compra de 600.000 a 6 cuotas y pagar los 600.000 en el mismo mes. En los meses siguientes, **no debe aparecer ningún extracto pendiente de esa compra** y el progreso debe mostrarla como pagada.

## 8. Tablero

|Etapa|Estado|Rama / commit|Evidencia clave|
|-|-|-|-|
|1b.0 Preparación|Terminada (2026-11-29)|`fase-1b`: base `3696168d`, plan `7a3e2ff6`, skill `8d3f0c71`|Estado inicial abajo. `skills:check` idéntico. Sin cambios en `src/` ni `android/`.|
|1b.1 Tarjetas|Pendiente|—|—|
|1b.1B Liquidación anticipada|Pendiente (requiere confirmar la regla D4 → B)|—|—|
|1b.2 Importes y cuotas|Pendiente|—|—|
|1b.3 Saldo débito|Pendiente|—|—|
|1b.4 Cierre|Pendiente|—|—|

**Estado inicial (1b.0, commit `3696168d` = `origin/main`, TZ America/Bogota):**

|Comprobación|Resultado|
|-|-|
|TypeScript|0 errores|
|ESLint|0 errores, 9 advertencias|
|Copias de skills|Idénticas|
|Hooks|357/357|
|Jest estable (solo el checkout, sin `.claude/worktrees`)|Suites: 118 aprobadas, 3 fallidas, 7 omitidas (128). Pruebas: 2032 aprobadas, 6 fallidas, 14 omitidas (2052)|
|Reproducciones|6/6 suites, 29/29 pruebas|
|`git diff --check`|Limpio en el árbol. Sobre los commits: línea en blanco final en este `PLAN.md` (se versionó sin modificar)|

Las 3 suites fallidas (`driverSimulatorFidelityC3AR5`, `sqliteOpenExistingPatch`, `sqliteDriverBuildGuard`) son del entorno local. El `node_modules` del checkout principal se instaló el 2026-11-21, antes de que el `postinstall` de `main` aplicara `patchSQLiteOpenExisting`, y no lleva ese parche. La CI de GitHub sobre `3696168d` está en verde. No se reinstaló nada.

`test.failing` vigentes de los defectos 1–4 (8 casos):

|Defecto|`test.failing` (archivo:línea)|Código y consumidores|
|-|-|-|
|1|`creditCardInstallmentProgress.repro.ts:75` (cierre con deuda 0) y `:82` (plan pagado sin cuotas pendientes, afectada por D4-conflicto = B)|Regla: `manageCreditCards.ts:179-181` (`pendingInstallments > 0`). `deleteCreditCard` lo usan `creditCardManagementCommands.ts:71` y `executeAiCommandPlan.ts:183`. Progreso: `getCreditCardsOverview.ts:105-115`, que se muestra en `CreditCardInsightCards.tsx:243-253` (`InstallmentsSection`, montada en `CreditCardsScreen.tsx:416`)|
|2|`aiAmountValidation.repro.ts:85` (`each` 0,004 · 0,005 · 10,005 · 1e-7)|IA: `executeAiCommandPlan.ts` → `saveManualTransaction.ts:429-430` (solo `> 0` y finito). Suscripciones: `roundSubscriptionMoney` (`recurrence.ts:113`), usado en `subscriptionFromAiFields.ts:24`, `subscriptionPresentation.ts:181` y `aiCommandPlanner.ts:447`|
|3|`aiAmountValidation.repro.ts:94`. `installmentRounding.repro.ts` solo tiene caracterización (`:24`)|`saveTransactionInstallments` (`saveManualTransaction.ts:309`, `Math.round(total / n)`), usado por `saveManualTransaction` y `updateTransactionQuickly.ts:51`|
|4|`debitAccountEdit.repro.tsx:85`|`manageDebitCards.ts:84` (`Math.max(0, …)`), usado por `DebitCardsScreen.tsx:153` y `executeAiCommandPlan.ts:168`. Formulario: `DebitCardFormModal.tsx:86` (`Math.round`)|
|5|—|`DEFAULT_MINIMUM_PAYMENT_RATIO = 0.1` en `creditCardTransactionRelations.ts:27` (consumida en `:443`) y en `getCreditCardsOverview.ts:17` (consumida en `:173`). Literal `0.1` en `seedCreditCardDemoData.ts:81` (datos demo)|

Fuera de 1b: las 3 `test.failing` de `firstInstallCategories.repro.ts` (Fase 2, «Otros»).

**Decisiones pendientes del propietario:** confirmar la regla D4 → B (§2) antes de 1b.1B. 1b.1 no depende de ella. Pendiente de entorno: `npm ci` en el checkout principal.

**Fuera de la fase, para después:** archivar la evidencia histórica de `docs/`. Primero hay que revisar qué pruebas leen esa evidencia.

