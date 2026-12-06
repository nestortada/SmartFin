# Fase 1b: cierre de la Fase 1 (tarjetas, cuotas e importes)

5 de diciembre de 2026, America/Bogota. Rama `fase-1b`. La fase va de `3696168d` (= `origin/main` al empezar) a `7a2c2b40`
(«la IA solo actualiza o cierra cuentas corrientes y de ahorros»), y el cierre es solo documental, sin cambios de producto.
Validación Android: no requerida (§4.5 de [PLAN.md](fase-1b/PLAN.md)). Ninguna etapa cambió SQL, transacciones, esquema,
migraciones ni código nativo (`src/database/`, `android/` y `scripts/` sin cambios). Merge a `main`: pendiente de la revisión final del propietario.
El plan y el detalle de cada etapa, con sus cifras, revisores y pendientes, están en [fase-1b/PLAN.md](fase-1b/PLAN.md) §8.

## 1. Estado inicial

- 1b.0 (`3696168d`): 0 errores de TypeScript y de ESLint (9 advertencias), hooks 357/357, reproducciones 6/6 suites y 29/29 pruebas.
  Tras `npm ci`: 121 suites aprobadas y 7 omitidas; 2049 pruebas aprobadas y 14 omitidas. Esa línea base no valida el código de 1b.
- Defectos abiertos (§1 del plan): (1) cierre de tarjeta con cuotas y deuda 0; (2) la IA aceptaba importes de más de dos decimales;
  (3) cuotas de 0 en compras pequeñas; (4) renombrar una cuenta débito negativa ponía el saldo en 0; (5) constante de pago mínimo duplicada.

## 2. Qué cambió para el usuario

- **Tarjetas:** se puede cerrar una tarjeta con deuda 0 aunque tenga cuotas en el calendario; con deuda o extracto pendiente se rechaza.
  Una compra pagada por completo se muestra «Pagada anticipadamente» y no genera extractos en los ciclos siguientes. El extracto nunca pide más que
  la deuda, y el progreso de una compra se muestra como «k de N cuotas facturadas».
- **Importes:** la IA, los movimientos manuales y las suscripciones rechazan los importes con más de dos decimales o ≤ 0, sin redondear en silencio.
  Una compra a cuotas se rechaza si alguna cuota quedaría por debajo de $0,01, y el mensaje indica el máximo de cuotas válido.
  Los pagos parciales de tarjeta se hacen en pesos enteros, y «Pagar deuda total» admite centavos.
- **Cuentas:** el saldo de una cuenta existente no se edita (se muestra en solo lectura, con centavos). Los formularios aceptan coma decimal,
  saldo inicial 0 o negativo y cupo obligatorio. No se puede crear ni renombrar una cuenta débito igual a otra activa. Editar una cuenta conserva su estado.
  La IA solo actúa sobre cuentas corrientes y de ahorros.

## 3. Decisiones aplicadas

Todas están en §2 del plan con su fecha.

| Etapa | Decisiones |
|---|---|
| 1b.1 · 1b.1B · 1b.1C | **D-B** (cierre con deuda conciliada 0); **D4 → B** (liquidación anticipada derivada, sin escrituras); **C-1** (tope del extracto en la deuda) con su **reserva**: si un importe de la tarjeta no es exacto al centavo, se conserva el total sin tope; **C-2** (progreso por ciclos cerrados) |
| 1b.2 · 1b.2B | **D5** (validador único `copAmountValidation.ts`); **D-Z** literal (0,40 en 2 cuotas es válida); **P** (pago parcial en pesos enteros); **H3** (un importe heredado solo se conserva si no cambia nada que mueva saldos); **H6** (importes de cuentas creados por la IA) |
| 1b.3 · 1b.3B–D | **D-S** (editar no cambia el saldo; la IA con un saldo distinto se rechaza); **F1–F3** (entrada de importes compartida, saldo inicial ≤ 0, cupo > 0); **A1** (alta duplicada); **E1–E3** (estado conservado, renombrado duplicado, destino de la IA) |
| 1b.4 | **D-F** (2026-12-05): «Tarjeta por clasificar» editable y cerrable desde la pantalla de cuentas débito pasa a la Fase 2 |

## 4. Evidencia

**Verificación final** (`7a2c2b40`, TZ America/Bogota, comandos de `/verificar` ejecutados por Claude uno a uno, 2026-12-05):

| Verificación | Resultado |
|---|---|
| `npm run typecheck` | Sin errores |
| `npm run lint` | 0 errores, 9 advertencias (las mismas que en 1b.0) |
| `npm run skills:check` | Copias idénticas |
| Hooks (`node --test`, 4 suites) | 357/357 |
| `npm test -- --runInBand` | 132 suites aprobadas, 7 omitidas (139); 2252 pruebas aprobadas, 14 omitidas (2266); 0 fallidas; 721,7 s |
| `npm run test:reproductions -- --runInBand` | 5/5 suites, 14/14 pruebas |
| `git diff --check` | Limpio |

- **Reproducciones:** de 6 suites y 29 pruebas se pasa a 5 suites y 14 pruebas. Las aceptaciones de los defectos 1–4 se promovieron a la suite estable:
  `creditCardClosurePhase1b`, `installmentSettlementPhase1b`, `statementCapBilledProgressPhase1b`, `amountValidationPhase1b`, `amountValidationPhase1b2B`
  y `accountFormsPhase1b3`, más las suites de A1, E1–E2 y E3. Las únicas `test.failing` vigentes son las 3 de `firstInstallCategories.repro.ts` (Fase 2).
- **Revisores:** en cada etapa pasaron `financial-reviewer`, `test-reviewer` y `code-quality-reviewer`, más `security-privacy-reviewer`
  sobre la memoria en 1b.3B. Hubo rechazos iniciales en 1b.2 y 1b.2B; al final todos quedaron aprobados, con condiciones cumplidas o pasadas a pendientes (§6).
- **Prueba manual (§7):** la ejecutó Claude, a petición del propietario, en el emulador `SmartFin_Integrity_Synthetic_API35` (Android 15, API 35).
  Usó una build de prueba `com.smartfin.prueba`, release, compilada con un script de Gradle fuera del repositorio, con datos borrados y solo datos sintéticos.
  Interactuó con la interfaz por adb y leyó la base en modo solo lectura para confirmar.
  Resultado: **casos 1, 2, 3, 5, 6, 7, 8 y 9 OK**; el caso 7 tiene coma decimal en el teclado y 1234,56 se guarda como 1234.56.
  **Caso 4, pendiente** (clasificado así por el propietario): Gemini interpretó «10,005» con coma de miles (10005), así que la validación D5 no llegó a ejecutarse;
  D5 está cubierta por las aceptaciones automáticas de `aiAmountValidation`. No se probó en un teléfono real.
  La evidencia (54 capturas, 9 lecturas de la base y `RESULTADOS.md`) se guarda fuera del repositorio, en `C:\Users\nesto\Proyectos\evidencia-1b4-prueba-manual\`.

## 5. Validación Android

No requerida: no hay cambios de SQL, transacciones ni código nativo. La prueba manual en el emulador no es una campaña de equivalencia.
Las sondas Android históricas (1a.2, 1a.4A, 1a.4B y 6B.1) ya no son ejecutables tal cual con D5 y P (§6, backlog técnico).

## 6. Riesgos y pendientes, por destino

**Fase 2 (cuentas y categorías base):**
1. **D-F:** «Tarjeta por clasificar» se puede editar y cerrar desde la pantalla débito. Si se cierra, los gastos a crédito posteriores irían a una cuenta cerrada. También bloquea un alta débito con ese nombre y sin banco.
2. Las 3 `test.failing` de `firstInstallCategories.repro.ts` («Otros»).

**Fase 3 (IA):**
1. **Primero:** el prompt de Gemini no fija el formato numérico. «10,005» se leyó como 10.005, y «10,50» podría leerse como 1.050. Hoy solo lo frena la confirmación del borrador (caso 4 de §7).
2. Un borrador de la IA no se puede descartar sin responder sus preguntas.
3. Si una cuenta débito y un préstamo se llaman igual, el nombre se resuelve a la débito sin preguntar. La resolución por nombre exige una cuenta activa, pero las opciones de aclaración admiten cuentas cerradas.

**Fase 4 (UX, teclado, mojibake):**
1. **Prioridad alta:** «Registrar pago» (modal de pago de tarjeta) queda tapado por la barra inferior y el modal no se desplaza. Se vio en el emulador de 1080x2400; falta confirmarlo en un teléfono real.
2. El carrusel de cuentas débito abre la cuenta equivocada en «Modificar» si se desliza sin tocar. La tasa E.A. queda en 39,29 % cuando se deja vacía.
   «Movimientos del periodo» muestra meses anteriores. El saldo con centavos se muestra redondeado en la tarjeta («$ 1.235»).
   Los últimos 4 dígitos de las tarjetas débito cambian entre renders. Las cuentas de origen del pago aparecen sin banco.
3. **Teclado:** `formatCopAmountInput` trata «.» como separador de miles. Con un teclado sin coma, «1500.50» se ve como «150.050». En el emulador hay coma; falta confirmarlo en un teléfono.
4. Mensajes: con una deuda de 100,50, un pago parcial mayor recibe el mensaje genérico sin sugerir «Pagar deuda total». Si se reescribe «10,01» sobre un 10,005 heredado, se conserva 10,005 sin aviso.
   Hay mojibake en la nota del 4x1000 (`saveManualTransaction.ts`).

**Fase 5 (restauración, respaldos y C3B):**
1. **B1:** una tarjeta `closed` puede tener planes `active`. `compras-cuotas.csv` y `installment_purchases` muestran el estado guardado (`active`, `paid_installments` 0), mientras la UI deriva «Pagada anticipadamente» (D7). Se vio en §7.

**1a.5 y decisión A:** conciliación bancaria y decisión A de `pendientes-fase1a4B.md`, sin cambios.

**Diagnóstico D-E (saldos históricos fuera de contrato):**
1. Por la reserva de C-1, un importe no exacto al centavo deja el extracto sin tope y anula la liquidación de todas las compras de la tarjeta.
2. D5 rechaza los importes desde 2^46 (H5). Un 1e-7 heredado se muestra como «0».

**Backlog técnico:**
1. **Sondas Android históricas:** el APK de 1a.2, 1a.4A, 1a.4B y 6B.1 rechazaría importes que las referencias Node aceptan. Una campaña futura debe derivar las sondas o neutralizar D5, P y D-Z en el harness.
   El comentario de `scripts/phase6b3/probes.ts:210` está obsoleto, pero fijado por hash.
2. **Pruebas lentas:** hay timeouts acotados en `creditCardSettlementPhase6B3.test.tsx:361` y `databaseResolverC3AR2.test.ts` (prueba 11), y la intermitencia de `transactionsScreen` sigue.
3. **Carreras aceptadas (2026-12-05):** el alta débito del formulario lee y guarda fuera de una transacción única, así que un plan de IA simultáneo podría quedar sobrescrito.
   La pantalla débito no bloquea un reintento tras un resultado `unknown`. Cerrarlas toca transacciones o SQL.
4. Otros: la conciliación del cierre recalcula todas las tarjetas. Un extracto guardado `pending` antes de liquidar no se reescribe (`statementWrite`) y bloquea el cierre hasta su vencimiento.
   `deleteDebitCard` no tiene guardia de tipo. El cupo NULL pasa a 0 en una edición de la IA sin cupo (A2, aceptado).
   Faltan coberturas: pagos futuros o `pending`, compras registradas en ciclos cerrados y el volumen del overview con 100.000 movimientos.

## 7. Siguiente etapa

La Fase 1 queda cerrada a la espera de la revisión final y del merge a `main`, que autoriza el propietario. La Fase 2 no se ha iniciado.
