# Fase 1b — Cierre de la Fase 1 (tarjetas, cuotas e importes)

> Ruta en el repositorio: `docs/fase-1b/PLAN.md`. Es la fuente de verdad de esta fase.
> Claude Code lo lee al empezar cada sesión y actualiza el \*\*tablero\*\* (§8) al terminarla.
> Solo el propietario modifica las secciones 1 a 4.

## 1\. Objetivo y alcance

Cerrar la Fase 1 corrigiendo los defectos confirmados que siguen abiertos. Cada uno tiene una prueba `test.failing` en
`\_\_tests\_\_/reproductions/`.

|#|Defecto|Reproducción|
|-|-|-|
|1|Una tarjeta con compras a cuotas no se puede cerrar aunque su deuda sea 0 (`manageCreditCards.ts`).|`creditCardInstallmentProgress.repro.ts`|
|2|La IA acepta importes con más de dos decimales (0,004 · 0,005 · 10,005 · 1e-7) y los guarda. En suscripciones, 0,005 se convierte en 0,01.|`aiAmountValidation.repro.ts`|
|3|Una compra a cuotas positiva puede generar cuotas de 0 (0,40 en 2 cuotas; 1,20 en 3). El motor lo marca como `requiresDecision`.|`aiAmountValidation.repro.ts`, `installmentRounding.repro.ts`|
|4|Al renombrar una cuenta débito con saldo negativo, el saldo queda en 0 sin movimiento. El campo «Saldo actual» muestra el saldo redondeado y, si se vuelve a guardar, cambia el saldo sin movimiento.|`debitAccountEdit.repro.tsx`|
|5|`DEFAULT\_MINIMUM\_PAYMENT\_RATIO` está duplicada (`getCreditCardsOverview.ts` y `creditCardTransactionRelations.ts`).|—|

**Fuera de alcance:**

* Fases 2 a 7: «Otros», privacidad de la IA, UX general, restauración y C3B, diseño, presupuestos.
* 1a.5 (conciliación bancaria) y la decisión A de `pendientes-fase1a4B.md`.
* Diagnóstico de saldos históricos desviados (D-E).
* Migraciones, dependencias, `.nvmrc`/`engines`, parches del driver.
* Archivar la evidencia histórica de `docs/`.

Excepción: si una etapa modifica un literal con mojibake, se corrige ese literal.

Si una etapa descubre que necesita algo fuera de alcance, **se detiene y lo informa**.

## 2\. Decisiones del propietario

|Id|Decisión|Estado|
|-|-|-|
|**D-B**|Una tarjeta se puede cerrar cuando su deuda conciliada (Σ compras − Σ pagos, en centavos exactos) y su cupo usado son 0, aunque tenga cuotas pendientes en el calendario. Los planes se conservan como historial.|Aprobada|
|**D5**|Se rechaza, con un mensaje claro, cualquier importe con más de dos decimales o que en centavos sea ≤ 0. Aplica a IA, movimientos manuales y suscripciones. No se redondea en silencio. Los datos existentes no se reescriben.|Aprobada|
|**D-Z**|Se rechaza una compra a cuotas si su total en centavos es menor que el número de cuotas. El mensaje sugiere el máximo válido. Aplica a movimientos manuales e IA. Los planes existentes no se reescriben.|Aprobada|
|**D-S**|Editar una cuenta débito nunca cambia su saldo (positivo, negativo o con centavos). En esta fase el saldo se muestra en solo lectura y con los centavos exactos. No se crean ajustes sin aprobación.|Aprobada|
|**D4-conflicto**|La segunda aceptación de `creditCardInstallmentProgress.repro.ts` («un plan pagado deja de mostrar cuotas pendientes») contradice D4 (el progreso sale del calendario y una deuda en cero no salda una compra). **Recomendado: A.** <br>**A.** Mantener D4: reescribir esa aceptación para que refleje D4, con revisión de `test-reviewer`. <br>**B.** Cambiar D4 para que una deuda en 0 marque los planes como saldados.|**Elegida: B**|

## 3\. Invariantes

* Deuda de cada tarjeta = Σ compras − Σ pagos, derivada de los movimientos y en centavos exactos.
* Σ de las cuotas facturadas = total de la compra. El residuo va en la última cuota (D2).
* Ningún movimiento cuenta dos veces como gasto o ingreso. Las transferencias y los pagos de tarjeta no son gasto.
* Una operación rechazada no escribe nada. Un comando repetido no duplica nada.
* Ningún dato histórico se reescribe, se recalcula ni se migra.
* Solo datos sintéticos.
* Ninguna prueba, reproducción u oráculo se debilita, omite o reescribe sin aprobación del propietario y revisión de `test-reviewer`.

## 4\. Proceso ligero (obligatorio en esta fase)

SmartFin acumuló 25 fases, \~14.000 archivos de evidencia y hasta 11 rondas de validación por etapa. En esta fase, el
**rigor es proporcional al riesgo real del cambio**.

|Tipo de cambio|Lo que se exige|Lo que **no** se exige|
|-|-|-|
|Regla de validación sin escrituras nuevas (1b.1)|Pruebas de la regla y regresión de los casos que hoy funcionan|Matriz de inyección de fallos, campaña Android|
|Validación antes de escribir (1b.2)|En cada punto de entrada: rechazo ⇒ **cero escrituras** (comparación de tablas antes y después), y casos válidos intactos|Inyección de fallos por escritura, salvo que cambie el orden de las escrituras|
|Formulario o caso de uso que deja de escribir un campo (1b.3)|Saldo intacto, sin movimiento, patrimonio igual; prueba de render del formulario|Campaña Android|
|Refactorización equivalente (1b.1, constante)|Valores idénticos demostrados con pruebas existentes|Informe propio|

**Reglas de entrega:**

1. **Diffs pequeños.** Como guía, ≤ 300 líneas de código de producción por etapa. Si se supera, hay que justificarlo o dividir la etapa.
2. **Evidencia.** No se versionan archivos JSON nuevos en `docs/`. Las evidencias de Jest van a `artifacts/` (ya está configurado).
3. **Informe de etapa de una página** en la descripción del commit o PR (formato en §6). No se crea un documento de fase por etapa.
4. **Un solo documento de fase** para toda la «1b»: `docs/cierre-fase1b.md`, de máximo 2 páginas, con las secciones obligatorias de `smartfin-phase-delivery`.
5. **Android.**

   * La «1b» no debería tocar SQL, transacciones ni código nativo. Si es así, **no hay campaña de equivalencia**: basta la prueba manual de §7 en el teléfono.
   * Si alguna etapa termina cambiando SQL, transacciones o nativo, hay una sola campaña al final (API 24 y API 35), con autorización.
6. **Revisores** según `CLAUDE.md`, una pasada por etapa. Los hallazgos se resuelven en la misma etapa o pasan a pendientes.

## 5\. Etapas

|Etapa|Contenido|Criterio de aceptación|
|-|-|-|
|**1b.0 Preparación**|(a) Versionar este plan. (b) Añadir una sección «Rigor proporcional» a `.claude/skills/smartfin-phase-delivery/SKILL.md` con la tabla de §4 como regla general del proyecto y ejecutar `npm run skills:sync`. (c) Estado inicial en solo lectura: commit, `/verificar`, `npm run test:reproductions` y lista de las `test.failing` vigentes de los defectos 1–4 con sus consumidores (incluidas las pantallas que muestran el estado de cuotas). No se cambia código de producto.|El tablero queda con el estado inicial y las cifras reales. `skills:check` pasa. No hay cambios en `src/` ni en `android/`.|
|**1b.1 Tarjetas**|Regla de cierre según D-B. Segunda aceptación según la opción elegida en D4-conflicto. Constante de pago mínimo en un único lugar del dominio (commit aparte).|La aceptación de cierre pasa a la suite estable y su caracterización se elimina. Sigue rechazándose el cierre con deuda > 0 o con cupo usado. Los planes no se modifican. El pago mínimo calcula los mismos valores que antes.|
|**1b.2 Importes y cuotas**|D5 en IA, movimientos manuales y suscripciones, reutilizando `exactCopCents` y `copAmountInput`. D-Z al guardar compras a cuotas (manual e IA), con el máximo de cuotas válido indicado en la interfaz.|Pasan las aceptaciones de `aiAmountValidation`: 0,004 · 0,005 · 10,005 · 1e-7 se rechazan sin escrituras, y una compra positiva nunca genera una cuota de 0. Siguen siendo válidos 0,01 · 0,30 · 1.234,56 · 600.000 en 6 cuotas · 100.000 en 3. Suscripciones rechaza 0,005. Los mensajes se ven sin mojibake.|
|**1b.3 Saldo débito**|D-S en `manageDebitCards.ts` y `DebitCardFormModal.tsx`.|Pasa la aceptación de `debitAccountEdit`: renombrar no cambia ni −50.000,25 ni 123.456,78. No se crea ningún movimiento y el patrimonio no cambia.|
|**1b.4 Cierre**|Prueba manual del propietario (§7). Documento `docs/cierre-fase1b.md`, fila en `INDICE.md`, actualización de `ROADMAP.md` y `PRUEBAS\_Y\_CALIDAD.md`. Pendientes aplazados: 1a.5, decisión A, D-E y las reproducciones de otras fases.|Documentación coherente con el código. La revisión final no tiene hallazgos críticos ni altos abiertos. Merge a `main` autorizado.|

## 6\. Informe de etapa (máximo una página)

1. Rama, commit inicial y commit final.
2. Archivos cambiados (A/M/D) y una línea de motivo por archivo.
3. Decisión aplicada.
4. Pruebas: suites y pruebas aprobadas, omitidas y fallidas, antes y después. Copiar las cifras reales de `/verificar` y `test:reproductions`.
5. Qué `test.failing` pasó a la suite estable y qué caracterización se eliminó.
6. Revisores invocados: hallazgos y cómo se resolvieron.
7. Riesgos, pendientes y lo que no se hizo.

## 7\. Prueba manual en el teléfono (propietario, en 1b.4)

Con una instalación de prueba, nunca con datos reales:

1. Crear una tarjeta y una compra de 600.000 a 6 cuotas, pagar toda la deuda y cerrar la tarjeta. **Debe permitirlo.**
2. Con deuda pendiente, intentar cerrar la tarjeta. **Debe rechazarlo.**
3. Registrar una compra de 0,40 a 2 cuotas. **Debe rechazarla e indicar el máximo de cuotas.**
4. Pedir a la IA un gasto de 10,005. **Debe rechazarlo con un mensaje legible.**
5. Crear una cuenta débito, dejarla en negativo con un gasto y renombrarla. **El saldo negativo no debe cambiar.**

## 8\. Tablero

|Etapa|Estado|Rama / commit|Evidencia clave|
|-|-|-|-|
|1b.0 Preparación|Pendiente|—|—|
|1b.1 Tarjetas|Pendiente|—|—|
|1b.2 Importes y cuotas|Pendiente|—|—|
|1b.3 Saldo débito|Pendiente|—|—|
|1b.4 Cierre|Pendiente|—|—|

**Decisiones pendientes del propietario:** D4-conflicto.

**Fuera de la fase, para después:** archivar la evidencia histórica de `docs/`. Primero hay que revisar qué pruebas leen esa evidencia.

