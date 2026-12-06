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
| **D-Z** | Se rechaza una compra a cuotas si su total en centavos es menor que el número de cuotas. El mensaje sugiere el máximo válido. Aplica a movimientos manuales e IA. Los planes existentes no se reescriben. **Precisión (propietario, 2026-11-30):** se aplica la regla literal; 0,40 en 2 cuotas es válida (el motor factura 0,20 + 0,20). La aceptación `aiAmountValidation.repro.ts:94` se adapta para leer las cuotas que factura el motor, no la columna `monthly_amount` redondeada a pesos, que no se cambia. | Aprobada |
| **D-S** | Editar una cuenta débito nunca cambia su saldo (positivo, negativo o con centavos). En esta fase el saldo se muestra en solo lectura y con los centavos exactos. No se crean ajustes sin aprobación. **Precisión (propietario, 2026-12-03):** una actualización de la IA sobre una cuenta existente que trae un saldo distinto del guardado se rechaza con un mensaje y cero escrituras; si trae el mismo saldo, se acepta. | Aprobada |
| **D4 → B** (liquidación anticipada) | Sustituye a D4. Un plan de cuotas queda **liquidado** desde la primera fecha *t* ≥ fecha de compra en la que la deuda conciliada de la tarjeta (Σ compras − Σ pagos hasta *t*, en centavos) es ≤ 0. Un plan liquidado: (1) muestra su progreso como completo («pagada anticipadamente» si fue antes de la última cuota); (2) no aporta cargos de cuota a los extractos de ciclos posteriores a *t*. La liquidación se **deriva** del historial, no se guarda: no se escriben `status` ni `paid_installments` (D7 se mantiene) y no hay migración. Una compra nueva posterior a *t* no anula la liquidación. Editar o borrar un pago anterior la recalcula. Los extractos cerrados o ya guardados no se reescriben (regla vigente de `statementWrite`). La aceptación `creditCardInstallmentProgress.repro.ts:82` se adapta para leer el progreso derivado y no la columna congelada: aprobado, con revisión de `test-reviewer`. | **Confirmada (2026-11-29)** |
| **C-1** (tope del extracto) | El total pendiente de un extracto nunca supera la deuda conciliada de la tarjeta: total = max(0, min(cargos del ciclo − pagos del ciclo, deuda conciliada)), en centavos exactos. El pago mínimo se calcula sobre ese total. Si hay cargos y el total con tope es 0, el estado es «pagado». Los extractos ya guardados o cerrados no se reescriben. **Reserva (confirmada 2026-11-30):** si algún importe de la tarjeta no es exacto al centavo, se conserva el total anterior sin tope (misma política que 1b.1B); la detección de esos importes queda para el diagnóstico D-E. | **Aprobada (2026-11-30)** |
| **C-2** (progreso) | Una compra a cuotas no liquidada muestra «k de N cuotas facturadas», donde k son las cuotas cuyo ciclo ya cerró según el calendario del motor (D1/D2). Una liquidada sigue la regla D4 → B («Pagada anticipadamente» o «N de N»). No se lee ni se escribe `paid_installments` (D7). Si el motor no puede programar el plan (p. ej. tarjeta sin día de corte), se conserva el comportamiento actual. | **Aprobada (2026-11-30)** |
| **P** (pago parcial) | Un pago parcial de tarjeta con centavos se rechaza con el mensaje «Los pagos parciales se hacen en pesos enteros». Se elimina el `Math.round` del importe parcial. «Pagar deuda total» sigue aceptando centavos. La prueba de `financialAtomicityPhase3B` que fija 1000,6 → 1001 se adapta, con revisión de `test-reviewer`; los pagos parciales en pesos enteros siguen idénticos. | **Aprobada (2026-12-02)** |
| **H3** (edición de importes heredados) | Al editar un movimiento cuyo importe guardado está fuera de contrato, el importe solo se conserva si tampoco cambian la cuenta, el tipo ni la forma de pago. Si cambia algo que mueve saldos, el importe debe ser válido (D5). Las ediciones de nota, categoría o comercio siguen permitidas. | **Aprobada (2026-12-02)** |
| **H6** (cuentas creadas por la IA) | Los importes de cuentas creados por la IA pasan por D5: el saldo inicial es exacto al centavo (puede ser 0 o negativo); el cupo de tarjeta y el ingreso recurrente son exactos y > 0. Si los formularios manuales equivalentes no validan igual, se reporta sin cambiarlos. | **Aprobada (2026-12-02)** |
| **F1** (importes de los formularios de cuentas) | Los formularios de cuenta débito y de tarjeta usan la entrada de importes compartida (`copAmountInput` + `copAmountValidation`): coma decimal y máximo dos decimales. Nunca se quitan caracteres en silencio («1234,56» no puede convertirse en 123456). Aplica a todos sus campos de dinero: saldo inicial, ingreso recurrente, cupo y cuota de manejo. **Precisiones (propietario, 2026-12-03):** (a) con una frecuencia distinta de «No», el ingreso recurrente del formulario debe ser exacto y > 0, como H6 (vacío o 0 se rechazan); (b) un cupo o una cuota de manejo guardados con más de dos decimales no se muestran redondeados: el campo aparece vacío con un aviso y el formulario exige un valor válido antes de guardar (en la cuota, «0» para quitarla). | **Aprobada (2026-12-03)** |
| **F2** (saldo inicial) | Al crear una cuenta débito, el saldo inicial puede ser 0 o negativo. `saveDebitCardFromForm` deja de convertir negativos en 0, tanto en el formulario como en la IA. | **Aprobada (2026-12-03)** |
| **F3** (cupo) | El cupo de una tarjeta es obligatorio, exacto y > 0. Una tarjeta guardada con cupo 0 no se reescribe, pero al editarla el formulario pide un cupo válido. | **Aprobada (2026-12-03)** |
| **A1** (alta duplicada) | Dar de alta una cuenta débito nunca sobrescribe otra. Si existe una cuenta activa con el mismo banco y nombre, se rechaza con «Ya existe una cuenta con ese banco y nombre.»; si solo existe una cerrada, se crea una cuenta nueva con otro ID, sin reactivar ni modificar la cerrada. Aplica al formulario y a la IA. | **Aprobada (2026-12-05)** |
| **Carrera en el alta** (formulario/IA) | Se acepta el riesgo bajo de 1b.3B: el formulario lee y guarda fuera de una transacción única, y un plan de IA que cree la misma cuenta entre la lectura y la escritura podría ser sobrescrito. No se corrige en esta fase; queda como pendiente del cierre (`docs/cierre-fase1b.md`). | **Aceptada (2026-12-05)** |
| **E1** (estado al actualizar) | Actualizar una cuenta débito (formulario o IA) conserva su estado; nunca reactiva una cuenta cerrada. | **Aprobada (2026-12-05)** |
| **E2** (renombrado duplicado) | Renombrar una cuenta débito (formulario o IA) para que quede igual a otra activa, con la misma regla de identidad de A1 y sin contar la propia cuenta, se rechaza con «Ya existe una cuenta con ese banco y nombre.». **Precisión (propietario, 2026-12-05):** también se rechaza renombrar una cuenta cerrada para que quede igual a otra activa. | **Aprobada (2026-12-05)** |
| **E3** (destino de la IA en cuentas débito) | Las acciones de la IA sobre «cuenta débito» (actualizar y cerrar) solo pueden apuntar a cuentas de tipo `bankAccount` o `savingsAccount`, y nunca a `account-credit-card-unclassified`. Otra cuenta no es un destino válido: se responde como cuenta no encontrada, sin escrituras. Además, `saveDebitCardFromForm` rechaza editar una cuenta que no sea débito. No se cambia ningún tipo ni saldo guardado. | **Aprobada (2026-12-05)** |
| **D-F** («Tarjeta por clasificar» en la pantalla débito) | Que «Tarjeta por clasificar» se pueda editar y cerrar desde la pantalla de cuentas débito se traslada a la Fase 2 (cuentas y categorías base). No se cambia en 1b. | **Aplazada a la Fase 2 (2026-12-05)** |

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
| **1b.1C Tope del extracto y progreso (C-1, C-2)** | Primero, reproducciones que fallen hoy: (a) dos compras de 300.000 a 6 cuotas y un abono de 550.000 en el ciclo 1 ⇒ en el ciclo 2 la deuda es 50.000 y el extracto pide 100.000; (b) 600.000 a 6 cuotas con 5 pagos de 100.000 ⇒ el progreso muestra «0 / 6». Después, aplicar C-1 y C-2 sin escrituras nuevas ni migración. Revisar si C-1 resuelve el pendiente «un crédito a favor deja la cuota 1 pendiente». | Pasan las aceptaciones (a) y (b). Cuota a cuota y pagos parciales sin abonos anticipados producen los mismos extractos y la misma deuda que el código anterior. Con deuda 0, ningún extracto con tope impide el cierre (D-B). La deuda no cambia en ningún escenario. El pago mínimo nunca supera el total con tope. |
| **1b.2 Importes y cuotas** | D5 en IA, movimientos manuales y suscripciones, reutilizando `exactCopCents` y `copAmountInput`. D-Z al guardar compras a cuotas (manual e IA), con el máximo de cuotas válido indicado en la interfaz. | Pasan las aceptaciones de `aiAmountValidation`: 0,004 · 0,005 · 10,005 · 1e-7 se rechazan sin escrituras, y una compra positiva nunca genera una cuota de 0. Siguen siendo válidos 0,01 · 0,30 · 1.234,56 · 600.000 en 6 cuotas · 100.000 en 3. Suscripciones rechaza 0,005. Los mensajes se ven sin mojibake. |
| **1b.2B Pago parcial, ediciones heredadas e IA de cuentas (P, H3, H6)** | Primero, pruebas que fallen hoy: un pago parcial de 1.000,60 descuenta 1.001; mover un 10,005 heredado a otra cuenta deja el saldo destino fuera de centavos; la IA crea una cuenta con saldo inicial 10,005. Después, aplicar P, H3 y H6. | Cada rechazo deja cero escrituras. Los pagos parciales en pesos enteros, el tope a la deuda y «Pagar deuda total» con centavos quedan idénticos. Las ediciones de nota, categoría o comercio de un importe heredado siguen permitidas. Se reporta si los formularios manuales de cuentas validan distinto. |
| **1b.3 Formularios de cuentas** | D-S en `manageDebitCards.ts` y `DebitCardFormModal.tsx`, y F1–F3 en los formularios de cuenta débito y de tarjeta (y en la IA para F2). Primero se confirma que fallan: la aceptación de `debitAccountEdit`, «1234,56» en el saldo inicial, un saldo inicial de −50.000 (formulario e IA) y un cupo vacío. | Pasa la aceptación de `debitAccountEdit`: renombrar no cambia ni −50.000,25 ni 123.456,78. No se crea ningún movimiento y el patrimonio no cambia. «1234,56» se guarda como 1.234,56; −50.000 se guarda como −50.000; un cupo vacío o 0 se rechaza. Cada rechazo deja cero escrituras y los datos existentes no se reescriben. Pruebas de render de ambos formularios (creación y edición). |
| **1b.3B Alta duplicada (A1)** | Primero, una prueba que falle hoy: crear «Banco X / Ahorros» cuando ya existe con saldo 500.000 la deja con el saldo nuevo; con una cerrada, la reactiva. Después, aplicar A1 en `saveDebitCardFromForm` (formulario e IA). | Con una cuenta activa del mismo banco y nombre, el alta se rechaza con el mensaje de A1 y cero escrituras; la cuenta existente queda idéntica. Con solo una cerrada, se crea otra cuenta con otro ID y la cerrada no cambia. Las altas y ediciones que hoy funcionan quedan iguales. |
| **1b.3C Actualizar y renombrar cuentas débito (E1, E2)** | Primero, pruebas que fallen hoy: la IA renombra una cuenta cerrada con saldo 300.000 ⇒ queda activa y el patrimonio sube 300.000; renombrar «Banco X / Corriente» a «Banco X / Ahorros» cuando esta ya existe activa ⇒ se acepta. Después, aplicar E1 y E2 en `saveDebitCardFromForm` (formulario e IA). | Una actualización conserva el estado (cerrada o inactiva) y el patrimonio no cambia. Un renombrado sobre otra cuenta activa se rechaza con el mensaje de A1 y cero escrituras. Renombrar sobre una cerrada o inactiva, o editar sin cambiar la identidad, sigue permitido. |
| **1b.3D Destino de la IA en cuentas débito (E3)** | Primero, pruebas que fallen hoy: la IA actualiza un préstamo ⇒ pasa a `bankAccount` y el patrimonio cambia; la IA cierra una cuenta de inversión; la IA renombra o cierra «Tarjeta por clasificar». Después, aplicar E3 en `executeAiCommandPlan` (y en el planificador, que no debe ofrecer esos destinos) y en `saveDebitCardFromForm`. | Un destino que no sea `bankAccount` o `savingsAccount`, o que sea «Tarjeta por clasificar», se responde como cuenta no encontrada con cero escrituras y patrimonio idéntico. Editar una cuenta que no sea débito en el caso de uso se rechaza sin escrituras. Las acciones sobre cuentas corrientes y de ahorros siguen igual. |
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
3. Registrar una compra de 0,05 a 6 cuotas. **Debe rechazarla e indicar el máximo de cuotas (5).** (Antes decía 0,40 a 2 cuotas, que con la regla D-Z literal es válida: decisión del propietario del 2026-11-30.)
4. Pedir a la IA un gasto de 10,005. **Debe rechazarlo con un mensaje legible.**
5. Crear una cuenta débito, dejarla en negativo con un gasto y renombrarla. **El saldo negativo no debe cambiar.**
6. Registrar una compra de 600.000 a 6 cuotas y pagar los 600.000 en el mismo mes. En los meses siguientes, **no debe aparecer ningún extracto pendiente de esa compra** y el progreso debe mostrarla como pagada.
7. En el teclado del formulario de saldo inicial, ¿hay coma decimal? Escribir 1234,56 y comprobar que se guarda 1.234,56. Si solo hay punto, anotarlo.
8. Crear dos veces una cuenta con el mismo banco y nombre: **la segunda debe rechazarse sin cambiar el saldo de la primera.**
9. Con dos cuentas del mismo banco, renombrar una para que se llame igual que la otra: **debe rechazarse sin cambiar nada.**

## 8. Tablero

|Etapa|Estado|Rama / commit|Evidencia clave|
|-|-|-|-|
|1b.0 Preparación|Terminada (2026-11-29)|`fase-1b`: base `3696168d`, plan `7a3e2ff6`, skill `8d3f0c71`|Estado inicial abajo. `skills:check` idéntico. Sin cambios en `src/` ni `android/`.|
|1b.1 Tarjetas|Terminada (2026-11-29)|`fase-1b`: cierre `293148e2`, constante `43c5fe77`|Aceptación `:75` promovida a `creditCardClosurePhase1b.test.ts` (8/8). Detalle abajo.|
|1b.1B Liquidación anticipada|Terminada (2026-11-30)|`fase-1b`: D4 → B confirmada `1b84ae18`, M1 `78b20003`, mantenimiento `d46a0219`, reproducción `b9a24948`, regla `d3e10a8b`|Aceptaciones 1b.1B y `:82` promovidas a `installmentSettlementPhase1b.test.ts` (16/16; render 2/2). Detalle abajo.|
|1b.1C Tope del extracto y progreso|Terminada (2026-11-30)|`fase-1b`: reproducción `286eda18`, regla `1d92e794`|Aceptaciones C-1 y C-2 promovidas a `statementCapBilledProgressPhase1b.test.ts` (15/15). Detalle abajo.|
|1b.2 Importes y cuotas|Terminada (2026-11-30)|`fase-1b`: decisiones `e7aba12d`, regla `7372e3f7`|Aceptaciones de `aiAmountValidation` promovidas a `amountValidationPhase1b.test.ts` (23/23). Detalle abajo.|
|1b.2B Pago parcial, ediciones heredadas e IA de cuentas|Terminada (2026-12-02)|`fase-1b`: commit de la etapa (este tablero)|Decisiones P, H3 y H6. Aceptaciones en `amountValidationPhase1b2B.test.ts` (36/36). Detalle abajo.|
|1b.3 Formularios de cuentas|Terminada (2026-12-05)|`fase-1b`: commit de la etapa (este tablero)|Decisiones F1–F3 y precisiones de D-S y F1. Aceptación de `debitAccountEdit` promovida a `accountFormsPhase1b3.test.tsx` (33/33). Detalle abajo.|
|1b.3B Alta duplicada (A1)|Terminada (2026-12-05)|`fase-1b`: timeout A5 en commit aparte; commit de la etapa (este tablero)|Decisión A1. Aceptación en `debitAccountDuplicatePhase1b3B.test.tsx` (12/12). Detalle abajo.|
|1b.3C Actualizar y renombrar cuentas débito (E1, E2)|Terminada (2026-12-05)|`fase-1b`: commit de la etapa (este tablero)|Decisiones E1 y E2; carrera del alta aceptada. Aceptación en `debitAccountUpdatePhase1b3C.test.tsx` (18/18). Detalle abajo.|
|1b.3D Destino de la IA en cuentas débito (E3)|Terminada (2026-12-05)|`fase-1b`: commit de la etapa (este tablero)|Decisión E3. Aceptación en `debitAccountTargetPhase1b3D.test.ts` (28/28). Detalle abajo.|
|1b.4 Cierre|Terminada (2026-12-05); merge a `main` pendiente de la revisión final|`fase-1b`: commit de la etapa (este tablero), sobre `7a2c2b40`|Prueba manual §7: 8 OK y el caso 4 pendiente (decisión del propietario). [`docs/cierre-fase1b.md`](../cierre-fase1b.md). Detalle abajo.|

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

Tras `npm ci` (2026-11-29), la línea base en `fa95803b` queda en verde: 121 suites aprobadas y 7 omitidas (128); 2049 pruebas aprobadas y 14 omitidas (2063). Reproducciones: 29/29.

**Resultado de 1b.1 (HEAD `43c5fe77`, sin `.claude/` ni `artifacts/`):**

|Comprobación|Antes (`fa95803b`)|Después|
|-|-|-|
|TypeScript / ESLint|0 errores / 0 errores, 9 advertencias|igual|
|Skills / hooks / `git diff --check`|idénticas / 357/357 / limpio|igual|
|Jest estable|121 suites (2049 pruebas) aprobadas, 0 fallidas|121 suites aprobadas, 1 fallida, 7 omitidas (129); 2057 pruebas aprobadas, 1 fallida, 14 omitidas (2072)|
|Reproducciones|6 suites, 29 pruebas|6 suites, 28 pruebas (−3 retiradas, +2 de 1b.1B)|

- **La prueba que falla:** `creditCardSettlementPhase6B3.test.tsx:361`. Es un timeout de 5 s en el primer render de la pantalla de pago y no pasa por el cierre. Ejecutada sola sin carga: 926 y 927 ms en HEAD; 4817 y 1230 ms en la línea base. Es intermitente desde antes de 1b.1 y queda fuera de alcance; no se sube el timeout.
- **Regla D-B:** se retira el bloqueo por cuotas pendientes en `deleteCreditCardInScope`. Se conservan los rechazos por cupo usado (deuda conciliada > 0, incluso de un centavo) y por extracto pendiente.
- **Pruebas que codificaban la regla antigua,** adaptadas con aprobación del propietario: `creditCardsOverview.test.ts`, `creditCardSettlementPhase6B3.test.tsx:142` y `phase1a4aAndroidEquivalence.test.ts` (la referencia 6B.3 versionada no se toca).
- **Revisores:**
  - `financial-reviewer`: aprobado con condiciones, ya cumplidas o registradas.
  - `test-reviewer`: aprobado.
  - `code-quality-reviewer`: aprobado.
  - Constante: aprobada como refactorización equivalente.

**Pendientes de 1b.1:**
- **M1:** resuelto en `78b20003` (ver abajo).
- **B1** (bajo): ahora puede existir una tarjeta `closed` con planes `active`, que se ven en `compras-cuotas.csv`. Se documentará en `docs/cierre-fase1b.md`; 1b.1B puede derivar la liquidación.
- **Caso de 1b.1B:** resuelto en `d3e10a8b` (ver abajo).
- **Comentario obsoleto** en `scripts/phase6b3/probes.ts:210-211`. No se cambia porque está fijado por hash en `docs/validacion-fase1a2/android/*/source-fingerprints.json`.
- **Entorno:** resuelto en `d46a0219` (`jest.config.js` excluye `.claude/worktrees/`).

**Resultado de 1b.1B, M1 y mantenimiento (HEAD `d3e10a8b`, TZ America/Bogota, `/verificar` completo):**

|Comprobación|Antes (`179fb7d4`, 1b.1)|Después|
|-|-|-|
|TypeScript / ESLint|0 errores / 0 errores, 9 advertencias|igual|
|Skills / `git diff --check`|idénticas / limpio|igual|
|Hooks|357/357|357/357 en dos ejecuciones; una primera dio 354/357 sin reproducirse después (no se tocó `.claude/hooks/`)|
|Jest estable|121 suites aprobadas, 1 fallida, 7 omitidas (129); 2057 pruebas aprobadas, 1 fallida, 14 omitidas (2072)|125 suites aprobadas, 0 fallidas, 7 omitidas (132); 2081 pruebas aprobadas, 0 fallidas, 14 omitidas (2095)|
|Reproducciones|6 suites, 28 pruebas|6 suites, 25 pruebas (+2 de la reproducción `b9a24948`, −5 promovidas o retiradas en `d3e10a8b`)|

- **M1** (`78b20003`): el cierre por la IA usa `closeCreditCardWithReconciliation` dentro de la transacción del plan. `aiCreditCardClosurePhase1b.test.ts` (5/5): deuda o extractos desactualizados ⇒ rechazo y cero escrituras; tarjeta pagada ⇒ cerrada; planes con varias acciones ⇒ reversión completa. Revisores: `financial-reviewer` y `test-reviewer`, aprobados con condiciones cumplidas.
- **Mantenimiento** (`d46a0219`): exclusión de `.claude/worktrees/` en Jest; timeout de 20 s solo en `creditCardSettlementPhase6B3.test.tsx:361` (render en frío). `test-reviewer`: aprobado.
- **1b.1B** (`b9a24948` + `d3e10a8b`): la reproducción confirmó que, tras pagar 600.000 en el ciclo 1, los ciclos 2–6 facturaban 100.000 «pending» con deuda 0. La regla D4 → B se deriva en `installmentSettlement.ts` y se aplica en los cargos del extracto y en el progreso, sin escrituras ni migración. Cuota a cuota y pagos parciales dan deuda y extractos idénticos a los anteriores. Se retiraron las caracterizaciones 1b.1B; las aceptaciones 1b.1B y la `:82` (adaptada al progreso derivado) están en la suite estable. Revisores: `financial-reviewer` (con delta), `test-reviewer` y `code-quality-reviewer`, aprobados con condiciones cumplidas o documentadas abajo.

**Pendientes de 1b.1B y M1 (para `docs/cierre-fase1b.md`):**
- La conciliación del cierre (pantalla e IA) recalcula todas las tarjetas, no solo la que se cierra.
- Un pago con fecha anterior que liquida en un ciclo ya guardado no reescribe ese extracto (regla vigente de `statementWrite`, aceptada en §2): el extracto puede seguir `pending` mientras el progreso se ve completo.
- ~~Saldo a favor anterior a la compra: la cuota 1 del ciclo de compra puede quedar `pending`.~~ Resuelto por C-1 en `1d92e794` para el extracto del ciclo abierto (ver 1b.1C).
- Un importe no exacto al centavo en una tarjeta anula la liquidación de todas sus compras (comportamiento anterior).
- Sin cobertura: pago futuro `pending`, compra asociada desde «Crédito por clasificar» con fecha anterior a *t*, cambio de fecha del pago que liquidó. Volumen del overview con 100.000 movimientos sin medir.
- B1 sigue vigente para el CSV (`compras-cuotas.csv` muestra el estado guardado).

**Decisiones pendientes del propietario:** ninguna para 1b.1B.

**Resultado de 1b.1C (HEAD `1d92e794`, TZ America/Bogota):**

|Comprobación|Antes (`d3e10a8b`, 1b.1B)|Después|
|-|-|-|
|TypeScript / ESLint|0 errores / 0 errores, 9 advertencias|igual|
|Skills / hooks / `git diff --check`|idénticas / 357/357 / limpio|igual|
|Jest estable|125 suites aprobadas, 7 omitidas (132); 2081 pruebas aprobadas, 14 omitidas (2095)|126 suites aprobadas, 0 fallidas, 7 omitidas (133); 2096 pruebas aprobadas, 0 fallidas, 14 omitidas (2110)|
|Reproducciones|6 suites, 25 pruebas|6 suites, 25 pruebas (+4 en `286eda18`, −4 promovidas en `1d92e794`)|

- **Reproducción** (`286eda18`): (a) deuda 50.000 y extracto del ciclo 2 de 100.000 (mínimo 10.000) «pending»; (b) progreso «0 / 6» tras 5 pagos de 100.000. Verificadas en verde con el código anterior.
- **Regla** (`1d92e794`): C-1 en `capStatementTotalAtDebt` (conciliación); C-2 en `billedInstallment` (overview) y la etiqueta «k de N cuotas facturadas». Sin escrituras nuevas, sin migración, sin SQL ni transacciones nuevas.
- **Equivalencia:** cuota a cuota (dos planes desfasados) y pagos parciales con centavos dan la misma deuda y los mismos extractos (total, mínimo, estado) que `286eda18`; la suite nueva se ejecutó sobre `286eda18` y esas pruebas pasaron allí. La deuda no cambia en ningún escenario; el mínimo nunca supera el total con tope.
- **D-B:** con deuda 0, el extracto del ciclo abierto queda en 0/«paid» y la tarjeta se puede cerrar, también si estaba guardado sin tope antes de 1b.1C (la conciliación lo reescribe).
- **Pruebas adaptadas a C-2** (sustituyen exactamente el «0 / 6» guardado): `installmentSettlementPhase1b.test.ts` (4/6 y 2/6) e `installmentSettlementSectionPhase1b.test.tsx` («1 de 6 cuotas facturadas»). Revisadas por `test-reviewer`.
- **Revisores:** `financial-reviewer` (aprobado con condiciones; corregido: un movimiento cancelado ya no cuenta cuotas facturadas; delta aprobado), `test-reviewer` (aprobado con condiciones; casos añadidos; delta aprobado), `code-quality-reviewer` (aprobado).

**Pendientes de 1b.1C (para `docs/cierre-fase1b.md`):**
- **Reserva de C-1, confirmada por el propietario (2026-11-30), pendiente del cierre:** si algún importe de la tarjeta no es exacto al centavo (fuera del contrato de dos decimales), se conserva el total anterior sin tope y el extracto puede pedir más que la deuda (misma política que 1b.1B). D5 (1b.2) rechaza esos importes nuevos; la detección de los existentes queda en el diagnóstico D-E (fuera de 1b).
- Un extracto de un ciclo anterior guardado como «pending» antes de liquidar no se reescribe (`statementWrite`): el overview lo muestra y bloquea el cierre hasta su vencimiento aunque la deuda sea 0. Es previo a 1b.1C; corregirlo sería un cambio funcional nuevo.
- Saldo a favor parcial: el extracto pide min(cargos, deuda); el crédito no se descuenta del extracto más allá del tope.
- La etiqueta de un plan liquidado no anticipado sigue siendo «N / N cuotas» (D4 → B sin cambios).
- Sin cobertura: tope con pagos futuros o `pending`; compra a cuotas registrada con fecha en un ciclo ya cerrado (el progreso cuenta sus ciclos cerrados y los extractos guardados no la incluyen).

**Resultado de 1b.2 (HEAD `7372e3f7`, TZ America/Bogota):**

|Comprobación|Antes (`1d92e794`, 1b.1C)|Después|
|-|-|-|
|TypeScript / ESLint|0 errores / 0 errores, 9 advertencias|igual|
|Skills / hooks / `git diff --check`|idénticas / 357/357 / limpio|igual|
|Jest estable|126 suites aprobadas, 7 omitidas (133); 2096 pruebas aprobadas, 14 omitidas (2110)|127 suites aprobadas, 0 fallidas, 7 omitidas (134); 2121 pruebas aprobadas, 0 fallidas, 14 omitidas (2135)|
|Reproducciones|6 suites, 25 pruebas|6 suites, 18 pruebas (−5 `test.failing` promovidas, −2 caracterizaciones de defectos corregidos)|

`/verificar` no se ejecutó en esta sesión: Claude no puede invocarlo. Las cifras salen de los comandos de CLAUDE.md ejecutados por separado; el propietario debe lanzarlo antes de dar la etapa por cerrada.

- **Inventario de puntos de entrada que escriben importes:**
  - Validados con D5:
    - `saveManualTransaction`: movimientos al crear y al editar, transferencias, pago de tarjeta registrado como movimiento, IA de movimientos y gastos compartidos.
    - `registerCreditCardPayment`, en su rama parcial; la rama `fullDebt` ya exigía centavos exactos.
    - `updateTransactionQuickly`: la acción rápida de cuotas, que aplica D-Z.
    - Suscripciones: `buildSubscription`, `updateSubscriptionState`, `updateOccurrenceAmount` y `subscriptionFromAiFields`, además del borrador del planificador IA.
  - **No validados, se reportan sin cambios:**
    - Desde la IA: el saldo inicial de cuenta (`executeAiCommandPlan.ts:171`), el cupo de tarjeta (`:194`) y el ingreso recurrente (`:84`).
    - El abono extraordinario, que ya exigía pesos enteros.
    - `actualAmount` de los cobros, que se deriva del movimiento.
- **Regla:** un único validador, `src/shared/utils/copAmountValidation.ts`, con `CopAmountValidationError`. La pantalla de movimientos muestra su mensaje tal cual, sin mojibake.
- **D-Z:** se aplica la regla literal (decisión del propietario). El mensaje da el máximo de cuotas, por ejemplo «Una compra de $0,05 admite como máximo 5 cuotas». `monthly_amount` sigue siendo `Math.round(total / n)` (D7).
- **Datos existentes fuera de contrato:** no se reescriben y se siguen leyendo.
  - Una edición que conserva el importe guardado, o el total y el número de cuotas del plan, no se valida.
  - El formulario envía el importe guardado si el campo no se tocó. Antes, 10,005 se reenviaba como 10,01.
  - Un importe guardado inexacto no admite cuotas nuevas y lo dice con un mensaje propio.
- **Rechazo ⇒ cero escrituras:** se comparan todas las tablas antes y después en cada punto de entrada.
- **Casos válidos intactos:** 0,01 · 0,30 · 1.234,56 · 600.000 en 6 (100.000) · 100.000 en 3 (33.333) · 0,40 en 2 (0,20 + 0,20) · límite D-Z 0,05 en 5 y 0,02 en 2.
- **Pruebas existentes adaptadas** (decisiones del propietario del 2026-11-30, revisadas por `test-reviewer`). Montaban datos fuera de contrato a través del caso de uso:
  - **Neutralizadas** con `jest.mock` («HISTORICAL REPRODUCIBILITY», patrón de 1a.4B), sin tocar sondas, hashes ni referencias: `phase1a4aAndroidEquivalence`, `phase1a4bAndroidEquivalence`, `phase1a2StatementsProbes`, `phase1a4bR2Diagnostic` y `phase1a4bCampaignIsolation`.
  - **Con spies limitados a las pruebas afectadas:** `financialCorrectionPhase6B1` (3 pruebas) y `creditCardStatementsPhase1a2` (2 pruebas).
  - **Legado montado por SQL:** `initialInstallmentRevisionPhase1a4A`, `extraordinaryInstallmentPaymentPhase1a4B` (con revisión 0 y sin ella), `financialAtomicityPhase3B` (importe 2^46−1; dos pruebas nuevas para la deuda de 2^53) y `statementCapBilledProgressPhase1b`.
  - **Reproducciones:**
    - Mensaje D5 en lugar de «Monto invÃ¡lido.».
    - Se retiran las caracterizaciones de más de dos decimales y la de suscripciones.
    - `installmentRounding`: la fila 0,01 en 2 pasa a 0,02 en 2.
- **Revisores:**
  - `financial-reviewer`: rechazó la primera versión (suite en rojo, H2 a H6) y después aprobó con condiciones. H2 y H4 están corregidos y H3, H5 y H6 pasan a pendientes.
  - `test-reviewer`: rechazó dos veces (suites sin adaptar, montaje de 1a.4B sin revisión 0, mock de archivo entero en 6B.1) y después aprobó. Las condiciones están cumplidas, salvo la entrada del APK, que es este tablero.
  - `code-quality-reviewer`: encontró un conteo erróneo en una aserción (corregido con `toStrictEqual`) y después aprobó.

**Pendientes de 1b.2 (para `docs/cierre-fase1b.md`):**
- **Android (riesgo registrado):** el APK ejecuta las sondas de 1a.2, 1a.4A, 1a.4B y 6B.1 con el código real, sin el mock. Con 1b.2 rechazaría los importes fuera de contrato que las referencias Node aceptan. La evidencia Node neutralizada acredita solo la reproducibilidad histórica, no el comportamiento del APK actual. Cualquier campaña futura que repita esas regresiones tendrá que derivar las sondas (patrón `derive-probes.cjs`) o neutralizar D5/D-Z en el harness. La 1b sigue sin campaña.
- **H3 — resuelto en 1b.2B.** La exención solo compara el importe. Un 10,005 heredado puede cambiar de cuenta, de tipo o de medio de pago sin tocar el importe, y deja binario el saldo de la cuenta destino.
- **H6 — resuelto en 1b.2B.** El saldo inicial, el cupo y el ingreso recurrente creados por la IA no pasan por D5, aunque el plan dice «Aplica a IA». Se dejaron fuera porque la instrucción de la etapa lo pedía así.
- **H5:** D5 rechaza los importes desde 2^46 (unos 7,04e13), porque no son exactos al centavo. Antes, suscripciones y `parseCopAmountDraft` admitían hasta `MAX_SAFE_INTEGER/100`. En el pago parcial, la rama `!Number.isSafeInteger(paidAmount)` solo es alcanzable con deudas inválidas.
- **Pago parcial de tarjeta — resuelto en 1b.2B (P).** Un importe de dos decimales seguía redondeándose a pesos (10,40 → 10, regla 6B.3). D5 solo rechaza los importes con más de dos decimales.
- **Tarjeta sin día de corte:** el respaldo `legacyUnverified` factura el `monthly_amount` guardado. 0,40 en 2 cuotas factura 0 + 0 en ese modo, igual que antes.
- **Editor:** si el usuario reescribe exactamente el texto redondeado («10,01») de un importe heredado, se conserva 10,005 sin aviso. Un 1e-7 heredado se muestra como «0» y se conserva si no se toca.
- Mojibake previo en la nota del 4x1000 (`saveManualTransaction.ts`, «DÃ©bito â€¢ …»). No es de 1b.2 y queda sin tocar.

**Resultado de 1b.2B (decisiones P, H3 y H6 del 2026-12-02; TZ America/Bogota):**

El propietario confirma que `creditCardStatementsPhase1a2` y `phase1a2StatementsProbes` pertenecen al grupo histórico.

|Comprobación|Antes (`3d605b70`, 1b.2)|Después|
|-|-|-|
|TypeScript / ESLint|0 errores / 0 errores, 9 advertencias|igual|
|Skills / hooks / `git diff --check`|idénticas / 357/357 / limpio|igual|
|Jest estable|127 suites aprobadas, 7 omitidas (134); 2121 pruebas aprobadas, 14 omitidas (2135)|128 suites aprobadas, 0 fallidas, 7 omitidas (135); 2159 pruebas aprobadas, 0 fallidas, 14 omitidas (2173)|
|Reproducciones|6 suites, 18 pruebas|igual|

Igual que en 1b.2, Claude no invocó `/verificar`: ejecutó sus comandos por separado.

- **Pruebas que fallaban antes del arreglo** (`amountValidationPhase1b2B.test.ts`, SQLite real en Node, sin mocks): de las 26 primeras, 17 fallaban y 9 pasaban.
  - Un pago parcial de 1.000,60 descontaba 1.001.
  - Mover un 10,005 heredado a otra cuenta dejaba el saldo destino fuera de centavos.
  - La IA creaba una cuenta con saldo inicial de 10,005.
  - Después del arreglo pasan las 36.
- **P** (`creditCardTransactionRelations.ts`):
  - El pago parcial pasa D5 y, si tiene centavos, se rechaza con «Los pagos parciales se hacen en pesos enteros.».
  - Se quitó el `Math.round` del importe parcial y del tope (`min(importe, deuda)`).
  - «Pagar deuda total» sigue aceptando centavos: con una deuda de 1.000,60 la paga completa.
  - Los pagos parciales en pesos enteros no cambian: 1 · 1.000 · 100.000 con tope de 90.000 · 10.000 con tope de 3.999.
- **H3** (`saveManualTransaction.ts`):
  - Un importe guardado fuera de contrato solo se conserva si tampoco cambian la cuenta, el tipo, la forma de pago (crédito o no) ni el destino de una transferencia o de un pago de tarjeta.
  - Se comprueba en dos momentos: antes de cualquier escritura con la cuenta solicitada, y después de resolver la tarjeta de destino, también antes de escribir. Por eso un rechazo no crea «Tarjeta por clasificar».
  - Siguen permitidas las ediciones de nota, categoría, comercio y fecha, y el interruptor del 4x1000.
- **H6** (`executeAiCommandPlan.ts`, validador `copAmountValidation.ts`):
  - El saldo inicial creado por la IA debe ser exacto al centavo; admite 0 y negativos.
  - El cupo de tarjeta y el ingreso recurrente deben ser exactos al centavo y mayores que 0. Una tarjeta nueva sin cupo se rechaza.
  - Una actualización de la IA que no trae valores nuevos conserva los guardados.
- **Rechazo ⇒ cero escrituras:** en cada caso se comparan todas las tablas antes y después, o se usa la traza SQL vacía junto con `requireIntegralRollback`.
- **Pruebas existentes adaptadas a P** (opción A del propietario, revisada por `test-reviewer`):
  - **Grupo vigente:** las filas con centavos pasan a ser rechazos con el mensaje exacto de P, sin escrituras y con el estado íntegro, y se añade una fila equivalente en pesos enteros. Son `financialAtomicityPhase3B` (1000,6 → 1001 pasa a rechazo), `financialAtomicityPhase3A`, `creditCardPaymentScreen`, `extraordinaryInstallmentPaymentPhase1a4B`, `financialCorrectionPhase6B1`, `financialAuditPhase6B` y `creditCardSettlementPhase6B3`.
  - En la prueba aleatoria de 6B.3, los importes enteros siguen idénticos a la copia congelada y los que tienen centavos se rechazan sin cambios.
  - **Grupo histórico:** diferencias aprobadas y enumeradas, sin regenerar referencias, sondas ni hashes.
    - `phase1a4aAndroidEquivalence`: 25 hojas de 6B.3, comprobando el valor registrado antes de sustituirlo.
    - En 1a.4B (`phase1a4bAndroidEquivalence`, `phase1a4bCampaignIsolation` y `phase1a4bR2Diagnostic`), el caso `rejections` usa el helper `__tests__/helpers/phase1b2BPartialPayment.ts`. Ese caso se detiene en el pago ordinario de 1,60 con el mensaje de P y no deja ningún pago de tarjeta. Las escrituras de sus 9 rechazos de abono extraordinario se siguen comparando con la referencia.
    - Ya no se comparan los mensajes exactos de esos 9 rechazos, ni `observation` ni `paidOnPurpose` de ese caso.
- **Revisores:**
  - `financial-reviewer`: el primer veredicto fue de rechazo, solo porque la suite estaba en rojo. Aprobó los dos deltas siguientes y la equivalencia de `Number.isInteger` con «múltiplo de 100 centavos».
  - `test-reviewer`: aprobó las pruebas nuevas y la adaptación. Después aprobó también el delta que acota el helper, renombra `cardPaymentsWritten` y compara completos los pasos pequeños de 6B.3.
  - `code-quality-reviewer`: aprobó.

**Pendientes de 1b.2B (para `docs/cierre-fase1b.md`):**
- **Android (riesgo registrado):** el APK ejecuta `scripts/phase1a4b/probes.ts` sin el helper. Sobre el código actual, la sonda `rejections` lanzaría el error de P en la línea 362, cuyo comentario («rounded to whole pesos») ya no es cierto. Las sondas y las referencias no se tocaron. Una campaña nueva tendría que derivar la sonda, con autorización.
- **Formularios manuales de cuentas (reportado, sin cambios):** no validan igual que la IA.
  - Solo admiten dígitos, porque `parseMoneyInput` y `parseCreditLimitInput` quitan todo lo demás: «1234,56» se convierte en 123456.
  - No admiten negativos.
  - Un cupo vacío queda en 0 (`Math.max(0)` en `saveCreditCardFromForm`).
  - Además, `saveDebitCardFromForm` sigue convirtiendo en 0 un saldo negativo de la IA (defecto 4, etapa 1b.3).
- **Deuda con centavos y pago parcial mayor:** con una deuda de 100,50, un pago parcial de 200 se topa a 100,50 y se rechaza con el mensaje genérico de «pesos enteros válidos». Ya era así antes de P. El usuario debe usar «Pagar deuda total»; el mensaje podría decirlo.
- **H3, permitido por la decisión:** cambiar la fecha de una compra a crédito heredada la puede mover de un extracto a otro.
- **Sin prueba específica:** `updateTransactionQuickly` con importes heredados, y la aserción de saldos del 4x1000 (se omitió por el riesgo de deriva de coma flotante).
- **Prueba existente:** el rechazo de `financialAtomicityPhase3B.test.ts:147` usa `toThrow` genérico (hallazgo menor de `test-reviewer`). El escenario C de 6B.3 compara `after` de forma parcial.

**Resultado de 1b.3 (decisiones F1–F3 del 2026-12-03 y precisiones de D-S y F1; TZ America/Bogota):**

|Comprobación|Antes (`467fa205`, 1b.2B)|Después|
|-|-|-|
|TypeScript / ESLint|0 errores / 0 errores, 9 advertencias|igual|
|Skills / hooks / `git diff --check`|idénticas / 357/357 / limpio|igual|
|Jest estable|128 suites aprobadas, 7 omitidas (135); 2159 pruebas aprobadas, 14 omitidas (2173)|128 suites aprobadas, 1 fallida, 7 omitidas (136); 2191 pruebas aprobadas, 1 fallida, 14 omitidas (2206). La fallida es un timeout de 5 s en `databaseResolverC3AR2.test.ts:298`, ajena a la etapa: sola pasa 29/29 en dos ejecuciones, y en las dos ejecuciones completas anteriores de esta etapa no falló|
|Reproducciones|6 suites, 18 pruebas|5 suites, 14 pruebas (−1 suite y −4 pruebas: `debitAccountEdit.repro.tsx` retirada)|

Como en 1b.2 y 1b.2B, Claude no invocó `/verificar`: ejecutó sus comandos por separado.

- **Fallos confirmados antes del cambio** (sonda temporal sobre `467fa205`, SQLite real): «1234,56» en el saldo inicial se guardaba como 123456; −50.000 quedaba en 0 en el formulario y en la IA; un cupo vacío se guardaba como 0. La aceptación de `debitAccountEdit.repro.tsx` seguía como `test.failing` (4/4). La suite nueva, sobre el código anterior: 23 de 25 fallaban (las 2 restantes son regresiones).
- **D-S** (`manageDebitCards.ts`, `DebitCardFormModal.tsx`, `debitCardForm.ts`): una edición reutiliza el saldo guardado tal cual; la pantalla no lo envía y lo muestra en solo lectura con centavos exactos («-50.000,25»; un 10,005 fuera de contrato se muestra sin redondear). Un saldo distinto del guardado se rechaza con «El saldo de una cuenta existente no se edita…» (IA: precisión del 2026-12-03); el mismo saldo se acepta. No se crean ajustes.
- **F1:** los cuatro campos de dinero usan `formatCopAmountInput` y el nuevo `parseCopAmountText`, que nunca convierte un texto inválido en 0 (pasa `NaN` al caso de uso, que lo rechaza). Ingreso programado exacto y > 0 (precisión a). Cuota de manejo exacta y ≥ 0 cuando cambia (`requireManagementFeeCents`). Cupo o cuota guardados no válidos: campo vacío con aviso y valor exigido (precisión b).
- **F2:** el alta acepta 0 y negativos, exactos al centavo, en el formulario y en la IA (se quitó `Math.max(0, …)`).
- **F3:** `saveCreditCardFromForm` exige cupo exacto y > 0. Una edición de la IA sin cupo conserva el guardado (tipo `CreditCardSaveInput`); el formulario siempre lo exige, también sobre una tarjeta guardada con cupo 0. El toast de la alerta de tarjeta faltante (`TransactionsScreen.tsx`) ya no dice «cupo pendiente por completar».
- **Rechazo ⇒ cero escrituras:** se comparan todas las tablas antes y después en cada caso (pantalla de débito, de tarjetas, alerta de `TransactionsScreen`, IA y casos de uso con `NaN`/`Infinity`). Los datos existentes no se reescriben.
- **Otros cambios de UI:** guarda con `useRef` contra el doble envío en débito (la prueba falla con la guarda anterior); accesibilidad de los botones de los dos modales; se eliminaron `parseCreditLimitInput`, `parseMoneyInput` y `formatMoneyInput`, que quitaban todo lo que no fuera dígito.
- **Pruebas existentes:** se retira `debitAccountEdit.repro.tsx` (aceptaciones promovidas; caracterizaciones del defecto corregido retiradas; el JSON histórico de `docs/linea-base-fase0` no se toca). `creditCardPaymentScreen.test.tsx`: dos pruebas de edición escriben un cupo válido antes de guardar (opción aprobada por el propietario el 2026-12-04; aserciones intactas). Comentario actualizado en `amountValidationPhase1b2B.test.ts:232`. Referencia de la skill `smartfin-testing-qa` actualizada.
- **Tamaño:** ~325 líneas de producción añadidas, por encima de la guía de 300: dos formularios, sus casos de uso y dos utilidades compartidas; dividir la etapa separaría F1 de F3 en el mismo formulario.
- **Revisores:**
  - `financial-reviewer`: aprobado con condiciones (los hallazgos 1 y 2, abajo, son decisiones del propietario); delta aprobado.
  - `test-reviewer`: aprobado con condiciones (M1, M2, B1–B5, atendidas); delta aprobado sin hallazgos bloqueantes (tres bajos: el texto nuevo del toast no se comprueba, la paridad NULL → 0 cambiará si el propietario decide otra cosa, y dos selectores frágiles).
  - `code-quality-reviewer`: aprobado con condiciones, cumplidas; delta aprobado.

**Pendientes de 1b.3 (para `docs/cierre-fase1b.md`):**
- **Alta duplicada (medio, anterior a 1b.3):** resuelto en 1b.3B con la decisión A1 (2026-12-05).
- **Aceptado por el propietario (A2, 2026-12-05) — cupo NULL (bajo):** una edición de la IA sin cupo sobre una tarjeta con cupo NULL lo guarda como 0, igual que antes. Fijado como paridad en la suite. Se registra en `docs/cierre-fase1b.md`.
- **Aceptado:** la IA que envía el mismo saldo guardado fuera de contrato (10,005) se rechaza por H6 antes de comparar con D-S. Sin escritura incorrecta.
- **Teclado:** `formatCopAmountInput` trata «.» como separador de miles; con un teclado que solo ofrezca «.», «1500.50» se ve como «150.050» antes de guardar (mismo patrón que `AddTransactionModal`). Comprobarlo en el teléfono (§7).
- **Anterior a 1b.3, sin cambios:** `saveDebitCardFromForm` fuerza `type` (`bankAccount` salvo ahorro) y `status: 'active'`; la pantalla de débito no bloquea un reintento tras un resultado `unknown` (sin riesgo de saldo por D-S).
- **Memoria de agentes (A4, aprobada el 2026-12-05):** D2 sale de `defectos-conocidos.md` y pasa a la decisión F4 de `decisiones-y-falsos-positivos.md` (D-S y A1). El diff queda sin confirmar hasta que lo revise el propietario (control del hook).
- **Timeout (A5, aprobado el 2026-12-05):** `databaseResolverC3AR2.test.ts`, prueba 11: 20 s solo para esa prueba (2,1–2,5 s sola), en commit aparte.

**Resultado de 1b.3B (decisión A1 del 2026-12-05; TZ America/Bogota):**

|Comprobación|Antes (`917fdc19`, 1b.3)|Después|
|-|-|-|
|TypeScript / ESLint|0 errores / 0 errores, 9 advertencias|igual|
|Skills / hooks / `git diff --check`|idénticas / 357/357 / limpio|igual|
|Jest estable|128 suites aprobadas, 1 fallida (timeout de `databaseResolverC3AR2`), 7 omitidas (136); 2191 aprobadas, 1 fallida, 14 omitidas (2206)|130 suites aprobadas, 7 omitidas (137); 2202 aprobadas, 14 omitidas (2216), con 10 de las 12 pruebas nuevas. Después se añadieron 2 (NFC y doble alta en un plan de IA) y un espía: la suite nueva pasa 12/12 y las de cuentas 47/47|
|Reproducciones|5 suites, 14 pruebas|igual (sin cambios)|

Como en las etapas anteriores, Claude no invocó `/verificar`: ejecutó sus comandos por separado.

- **Fallo confirmado antes del cambio** (sonda temporal sobre `917fdc19`, SQLite real): con «Banco X / Ahorros» activa con 500.000, una segunda alta la dejaba en 0 con el mismo ID; con la cuenta cerrada, la reactivaba con saldo 0. Sobre el código anterior fallaban 8 de las 10 pruebas iniciales (las 2 restantes son regresiones).
- **A1** (`manageDebitCards.ts`): antes de escribir, el alta busca una cuenta `active` de tipo `bankAccount` o `savingsAccount` con el mismo banco y nombre (NFC, sin mayúsculas, espacios recortados y colapsados; los acentos cuentan; sin banco, el banco es el nombre, como al guardar). Si existe, lanza «Ya existe una cuenta con ese banco y nombre.» sin llamar a `saveAccounts`. El ID nuevo es el primero libre entre todas las filas (`base`, `base-2`, …), así que una cuenta cerrada o una identidad distinta con el mismo slug («A B / C» y «A / B C») ya no se sobrescriben. No cambian SQL, transacciones, esquema ni importes; formulario e IA usan el mismo caso de uso.
- **Pruebas:** caso de uso, pantalla real e IA (activa, cerrada y dos altas en un mismo plan). En cada rechazo se comparan todas las tablas antes y después. Regresiones: otro banco, una tarjeta de crédito homónima y una edición conservan su comportamiento.
- **Tamaño:** 33 líneas de producción.
- **Revisores:**
  - `financial-reviewer`: aprobado con condiciones (bajos; NFC aplicado, el resto pasa a pendientes).
  - `test-reviewer`: aprobado (atendidos el espía sobre `saveAccounts` y la posición del JSDoc).
  - `code-quality-reviewer`: aprobado con condiciones (bajos, pendientes).
  - `security-privacy-reviewer` (memoria, por el hook): aprobado con condiciones (hash de F4 y commit de memoria aparte; redacción `-N` aplicada).

**Pendientes de 1b.3B (para `docs/cierre-fase1b.md`):**
- **Aceptado por el propietario (2026-12-05) — carrera en el formulario (bajo):** el formulario lee y guarda fuera de una transacción única. Si un plan de IA crea la misma cuenta entre la lectura y la escritura, el upsert del formulario la sobrescribiría. La IA corre dentro de la transacción del plan y la pantalla bloquea el doble envío. Para cerrarlo hay que hacer la lectura y el alta en un único dueño de transacción, o usar un INSERT que falle ante un conflicto. Las dos opciones tocan transacciones o SQL (§4.5). Queda como pendiente del cierre.
- **Edición (bajo, anterior):** resuelto en 1b.3C con las decisiones E1 y E2 (2026-12-05).
- **Informativo:** «Tarjeta por clasificar» (`account-credit-card-unclassified`, `bankAccount` activa) bloquea un alta débito con ese nombre y sin banco.

**Resultado de 1b.3C (decisiones E1 y E2 del 2026-12-05; TZ America/Bogota):**

|Comprobación|Antes (`f6d360c9`, 1b.3B)|Después|
|-|-|-|
|TypeScript / ESLint|0 errores / 0 errores, 9 advertencias|igual|
|Skills / hooks / `git diff --check`|idénticas / 357/357 / limpio|igual|
|Jest estable|130 suites aprobadas, 7 omitidas (137); 2204 pruebas aprobadas, 14 omitidas (2218): cifra de 1b.3B más sus 2 pruebas añadidas, no medida de nuevo|131 suites aprobadas, 7 omitidas (138); 2222 pruebas aprobadas, 14 omitidas (2236), 0 fallidas|
|Reproducciones|5 suites, 14 pruebas|igual (sin cambios)|

Claude ejecutó por separado los comandos de `/verificar` (no invocó la skill, que es de invocación manual).

- **Fallo confirmado antes del cambio** (suite nueva sobre `f6d360c9`, SQLite real): fallaban 13 de las 18 pruebas. La IA renombraba una cuenta cerrada con 300.000 y la dejaba activa: el patrimonio y el disponible pasaban de 1.000.000 a 1.300.000. Renombrar «Banco X / Corriente» a «Banco X / Ahorros» activa se aceptaba. Las 5 que pasaban son regresiones.
- **E1** (`manageDebitCards.ts`): una edición conserva el `status` guardado (`closed` o `inactive`); solo un alta nace `active`.
- **E2** (`manageDebitCards.ts`): si la edición cambia la identidad de A1 (banco y nombre con la misma normalización), se rechaza con el mensaje de A1 cuando otra cuenta débito activa (`bankAccount` o `savingsAccount`) la tiene, sin contar la propia. El rechazo ocurre antes de `saveAccounts`. **Interpretación de Claude:** una edición que no cambia la identidad (solo el ingreso recurrente, o solo mayúsculas o espacios) no es un renombrado y se acepta, aunque exista un duplicado activo anterior a A1. Renombrar sobre una cuenta cerrada o inactiva se permite. No cambian SQL, transacciones, esquema ni importes; formulario e IA usan el mismo caso de uso.
- **Pruebas:** caso de uso, pantalla real (Editar → nombre → guardar) e IA. En cada rechazo se comparan todas las tablas antes y después; en cada edición aceptada, el patrimonio del dashboard. E1 en el formulario se prueba en el caso de uso: la pantalla solo lista cuentas activas.
- **Tamaño:** 12 líneas de producción añadidas y 3 eliminadas.
- **Revisores:**
  - `financial-reviewer`: aprobado con condiciones. (1) Confirmar la lectura literal de E2 para cuentas cerradas: renombrar una cerrada para que coincida con una activa se rechaza, aunque no crearía dos activas. (2) Registrar el hallazgo medio anterior, abajo. (3) Probar una cuenta `inactive`: ya estaba cubierto.
  - `test-reviewer`: aprobado. Se añadieron los casos `savingsAccount` activa, cuenta sin banco y cuenta `inactive` como destino, y el patrimonio en la edición que conserva la identidad. Se precisó el comentario de cabecera.
  - `code-quality-reviewer`: aprobado. La cadena Unicode descompuesta se escribe ahora con `String.fromCharCode(0x301)`, para que un editor no pueda normalizarla.

**Pendientes de 1b.3C (para `docs/cierre-fase1b.md`):**
- **E2 con cuentas cerradas (bajo):** confirmado por el propietario (2026-12-05): renombrar una cuenta cerrada para que coincida con otra activa se rechaza. Es lo implementado; precisión añadida a E2 en §2.
- **Resuelto en 1b.3D (decisión E3, 2026-12-05) — tipo forzado por la IA (medio, anterior a 1b.3C):** `executeAiCommandPlan` acepta como destino de `debitAccount update` cualquier cuenta que no sea tarjeta, y `saveDebitCardFromForm` fuerza `type` a `bankAccount` salvo `savingsAccount`. Una actualización de la IA sobre una cuenta `investment`, `cash` o `loan` cambia su tipo y puede cambiar el disponible o el patrimonio (en `loan`, la deuda deja de restar). Una opción es limitar el destino a `bankAccount` y `savingsAccount`, o rechazar en el caso de uso una cuenta que no sea débito. Es un cambio financiero funcional y necesita aprobación.
- **Anterior, sin cambios:** un `accountId` que ya no existe convierte la edición en un alta con un ID libre (A1 impide duplicar una activa).

**Resultado de 1b.3D (decisión E3 del 2026-12-05; TZ America/Bogota):**

|Comprobación|Antes (`3a0ae7cb`, 1b.3C)|Después|
|-|-|-|
|TypeScript / ESLint|0 errores / 0 errores, 9 advertencias|igual|
|Skills / hooks / `git diff --check`|idénticas / 357/357 / limpio|igual|
|Jest estable|131 suites aprobadas, 7 omitidas (138); 2222 pruebas aprobadas, 14 omitidas (2236): cifra de 1b.3C, no medida de nuevo|132 suites aprobadas, 7 omitidas (139); 2252 pruebas aprobadas, 14 omitidas (2266), 0 fallidas|
|Reproducciones|5 suites, 14 pruebas|igual (sin cambios)|

Claude ejecutó por separado los comandos de `/verificar` (no invocó la skill, que es de invocación manual).

- **Fallo confirmado antes del cambio** (suite nueva sobre `3a0ae7cb`, SQLite real; `test-reviewer` lo repitió por su cuenta en una copia de `HEAD`): fallaban 22 de las 28 pruebas iniciales. La IA convertía un préstamo con deuda de 2.000.000 en `bankAccount`, así que la deuda dejaba de restar y el patrimonio subía 2.000.000. También cerraba una inversión de 400.000 y renombraba o cerraba «Tarjeta por clasificar». Las 6 que pasaban son regresiones.
- **E3, IA** (`aiDebitAccountTarget.ts`, nuevo): solo es destino una cuenta `bankAccount` o `savingsAccount` distinta de `account-credit-card-unclassified`. `executeAiCommandPlan` filtra con ese predicado los destinos de actualizar y cerrar. Otra cuenta recibe «El registro seleccionado ya no existe.» antes de cualquier escritura, y el plan entero se revierte. El planificador (`aiCommandPlanner.ts`) usa el mismo predicado al resolver por nombre y al ofrecer opciones de aclaración. **Efecto observable:** si una cuenta débito y un préstamo se llaman igual, el nombre se resuelve a la débito sin preguntar.
- **E3, caso de uso** (`manageDebitCards.ts`): `saveDebitCardFromForm` rechaza editar una cuenta que no sea `bankAccount` o `savingsAccount` con «La cuenta seleccionada no es una cuenta débito.», antes de `saveAccounts`. El tipo que se guarda pasa a ser `existingAccount?.type ?? 'bankAccount'`, que bajo la guardia equivale a la expresión anterior. «Tarjeta por clasificar» es `bankAccount`: E3 solo la excluye para la IA, y la pantalla débito puede seguir editándola (prueba de caracterización).
- **Pruebas** (`debitAccountTargetPhase1b3D.test.ts`, 30): los tres escenarios del propietario, la matriz de 4 destinos no débito × actualizar/cerrar, un plan con una acción válida seguida de una rechazada, el caso de uso con 4 tipos, 5 regresiones sobre cuentas corrientes y de ahorros, y 7 casos del planificador. En cada rechazo se comparan todas las tablas y el patrimonio y el disponible del dashboard.
- **Tamaño:** 36 líneas de producción añadidas y 7 eliminadas. No cambian SQL, transacciones, esquema, importes ni código nativo.
- **Revisores:**
  - `financial-reviewer`: aprobado con condiciones (bajos). B1 (aserción negativa en el planificador): reforzada. B2 (homónimo débito/préstamo sin prueba): añadida. P1 y P2: anteriores, pasan a pendientes.
  - `test-reviewer`: aprobado con condiciones. (1) La aserción de la línea 210 se reforzó (destino sin resolver y opciones exactas). (2) El título de la prueba del plan se cambió a «no write survives», porque no distingue entre revertir y no llegar a escribir. (4) Se añadió la caracterización de «Tarjeta por clasificar» en el formulario. (3) y (5) pasan a pendientes.
  - `code-quality-reviewer`: aprobado. Ciclo de importación (bajo): el predicado importa los archivos concretos y no los índices de `accounts` y `creditCards`.

**Pendientes de 1b.3D (para `docs/cierre-fase1b.md`):**
- **Decisión del propietario — «Tarjeta por clasificar» en la pantalla débito (bajo, anterior):** la pantalla la lista (es `bankAccount`) y permite editarla y cerrarla. Editarla sustituye sus metadatos de tarjeta por metadatos débito. Si se cierra, `ensureUnclassifiedCreditCardAccount` devuelve la fila cerrada y los gastos a crédito posteriores irían a una cuenta cerrada. E3 lo permite en el formulario.
- **`deleteDebitCard` sin guardia de tipo (bajo):** cierra cualquier `accountId`. Hoy solo lo llaman la pantalla débito (cuentas débito activas) y la IA (ya filtrada por E3).
- **Asimetría anterior (bajo):** la resolución por nombre del planificador exige una cuenta `active`, pero las opciones de aclaración y el ejecutor admiten cuentas débito cerradas. Es coherente con E1/E2.
- **Prueba (bajo, opcional):** las regresiones de renombrar y cerrar no comparan las demás tablas.

**Resultado de 1b.4 (cierre, 2026-12-05; TZ America/Bogota; sin cambios de producto):**

|Comprobación (`7a2c2b40`)|Resultado|
|-|-|
|TypeScript / ESLint|0 errores / 0 errores, 9 advertencias|
|Skills / hooks / `git diff --check`|idénticas / 357/357 / limpio|
|Jest estable|132 suites aprobadas, 7 omitidas (139); 2252 pruebas aprobadas, 14 omitidas (2266); 0 fallidas (721,7 s)|
|Reproducciones|5 suites, 14 pruebas|

Claude ejecutó por separado los comandos de `/verificar` (no invocó la skill, que es de invocación manual).

- **Prueba manual §7:** la ejecutó Claude a petición del propietario. Emulador `SmartFin_Integrity_Synthetic_API35` (Android 15, API 35), build de prueba `com.smartfin.prueba` (release; `applicationIdSuffix` mediante un script de Gradle fuera del repositorio), `pm clear`, datos sintéticos, interacción por adb; la base se leyó solo para confirmar.

|Caso|Resultado|Observado|
|-|-|-|
|1. Cerrar tarjeta pagada (600.000 a 6 cuotas)|OK|«Pagar deuda total» desde Banco X / Ahorros (de 2.000.000 a 1.400.000); eliminación permitida (`closed`)|
|2. Cerrar tarjeta con deuda|OK|«No puedes eliminar la tarjeta hasta que el uso del cupo este en 0%.»; sigue activa con 100.000|
|3. 0,05 a 6 cuotas|OK|«Una compra de $0,05 admite como máximo 5 cuotas (cada cuota debe ser de al menos $0,01).»; sin escrituras|
|4. IA con 10,005|**Pendiente** (decisión del propietario)|Gemini devolvió 10005 (coma de miles): borrador «$10.005 COP» sin rechazo; D5 no llegó a ejecutarse (está cubierta por las aceptaciones automáticas). Pasa a la Fase 3 como primer punto|
|5. Renombrar cuenta en −50.000|OK|Saldo en solo lectura; tras renombrar sigue en −50.000|
|6. 600.000 a 6 cuotas pagada el mismo mes|OK|«Pagada anticipadamente» el 5 dic, el 5 ene y el 5 feb de 2027 (America/Bogota); sin extractos pendientes de esa compra|
|7. Teclado del saldo inicial|OK, con coma|Al escribir 1234,56 se ve «1.234,56» y se guarda 1234.56; la tarjeta muestra «$ 1.235»|
|8. Alta duplicada|OK|«Banco X / Ahorros» y «banco x / ahorros» rechazadas; saldo de la primera intacto|
|9. Renombrado duplicado|OK|Renombrar «Banco X / Corriente» a «Ahorros» se rechaza sin cambios|

- **Decisión D-F (§2):** «Tarjeta por clasificar» en la pantalla débito pasa a la Fase 2.
- **Pendientes anteriores a la fase, vistos en §7:** quedan registrados en `docs/cierre-fase1b.md` §6. Para la Fase 4: «Registrar pago» tapado (prioridad alta), carrusel, tasa por defecto, «Movimientos del periodo», saldo redondeado, últimos 4 dígitos y cuentas de origen sin banco. Para la Fase 3: formato numérico del prompt y descartar un borrador.
- **Merge a `main`:** no realizado; lo autoriza el propietario tras la revisión final.

**Fuera de la fase, para después:** archivar la evidencia histórica de `docs/`. Primero hay que revisar qué pruebas leen esa evidencia.

