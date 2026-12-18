---
name: smartfin-phase-delivery
description: Protocolo de entrega de una fase de SmartFin (1a.5, migración 6, etapa C de restauración, correcciones por fase…): estado inicial, reproducción con datos sintéticos, decisión de alcance, implementación, invariantes, atomicidad, pruebas, revisores, documento de fase, índice y pendientes. Úsala siempre que el usuario pida implementar, corregir, auditar o cerrar una fase o etapa numerada, o redactar su documento en docs/, aunque no diga «fase» explícitamente; no para cambios sueltos de UI o de lint.
---

# Entrega de fases de SmartFin

SmartFin avanza por fases numeradas (1a.1, 1a.2, …, 5e6, 6b3, C1–C3A). Cada una deja código, pruebas y un documento de fase en `docs/` que sirve de evidencia para la siguiente. Este protocolo existe porque el propietario revisa cada fase por su documento: lo que no está medido y escrito no cuenta como hecho, y una afirmación sin evidencia obliga a repetir trabajo.

Aplica también las reglas de `AGENTS.md` y carga la skill de dominio que corresponda: `smartfin-financial-domain` si cambian importes o saldos, `smartfin-sqlite-architecture` para esquema, transacciones o driver, `smartfin-security-privacy` para respaldos, restauración o datos sensibles, y `smartfin-testing-qa` para diseñar las pruebas.

## Rigor proporcional

El rigor de cada etapa es proporcional al riesgo real del cambio (regla general desde la fase 1b, 2026-11-28; origen: `docs/fase-1b/PLAN.md` §4). Las secciones 5, 6 y 9 se aplican con esta tabla: lo que no exige una fila no se hace salvo que el riesgo concreto lo justifique y se explique por qué.

|Tipo de cambio|Lo que se exige|Lo que **no** se exige|
|-|-|-|
|Regla de validación sin escrituras nuevas|Pruebas de la regla y regresión de los casos que hoy funcionan|Matriz de inyección de fallos, campaña Android|
|Validación antes de escribir|En cada punto de entrada: rechazo ⇒ **cero escrituras** (comparación de tablas antes y después), y casos válidos intactos|Inyección de fallos por escritura, salvo que cambie el orden de las escrituras|
|Formulario o caso de uso que deja de escribir un campo|Saldo intacto, sin movimiento, patrimonio igual; prueba de render del formulario|Campaña Android|
|Refactorización equivalente|Valores idénticos demostrados con pruebas existentes|Informe propio|

Además: diffs pequeños (guía: ≤ 300 líneas de código de producción por etapa, o se justifica o se divide); sin JSON de evidencia nuevo versionado en `docs/` (las evidencias de Jest van a `artifacts/`); campaña Android solo si cambian SQL, transacciones o código nativo, y entonces una sola al final de la fase.

## 1. Estado inicial

Antes de tocar nada, registra:

- Fecha (America/Bogota), rama y commit base (`git log -1 --oneline`).
- Estado del árbol: limpio o con cambios ajenos. Los cambios ajenos se conservan; no los reviertas ni los incluyas en tu entrega.
- Línea base heredada: qué validó la fase anterior y con qué cifras (por ejemplo, «r5: 568/568 en API 24 y API 35»). Indica que esa línea base **no** valida el código nuevo.
- Documentos de partida: el de la fase anterior, `docs/pendientes-*` si existe y las decisiones del propietario que apliquen.

## 2. Reproducir antes de cambiar

Demuestra el comportamiento actual con datos sintéticos (sonda Node con SQLite en memoria o prueba de caracterización) y anótalo en una tabla «comprobación → resultado antes del cambio». Un defecto confirmado que todavía no se corrige va a `__tests__/reproductions/` con una prueba de caracterización y otra `test.failing` de aceptación.

Esto evita dos errores caros: arreglar algo que no estaba roto y no poder demostrar después qué cambió.

## 3. Decidir el alcance

Escribe la decisión y su motivo en pocas líneas. Detente y pide autorización explícita antes de:

- crear una migración, tabla, columna o trigger (las migraciones ya publicadas no se modifican; una nueva lleva el número siguiente);
- cambiar reglas contables vigentes, el driver SQLite, permisos Android o `BACKUP_PUBLICATION_UI_ENABLED`;
- ejecutar campañas en dispositivo o emulador;
- empezar la fase siguiente.

Si hay varias opciones, preséntalas con ventajas, costes y tu recomendación, y deja la decisión al propietario.

## 4. Implementar

Sigue la arquitectura de `AGENTS.md`: reglas en `useCases`, persistencia en repositorios, sin SQL en pantallas ni hooks. Una acción financiera es un único ámbito transaccional; los efectos de plataforma van después del COMMIT. Cambio mínimo: no arregles problemas ajenos al encargo, regístralos como pendientes.

## 5. Demostrar invariantes, atomicidad e idempotencia

- **Invariantes:** ejecuta el mismo flujo con y sin el cambio y compara saldos, deuda, cupo, patrimonio, ingresos, gastos, extractos y todas las tablas. Documenta exactamente qué difiere y por qué (por ejemplo, solo las filas de historial).
- **Atomicidad:** inyecta un fallo antes y después de cada escritura; tras el rollback, el estado completo debe ser idéntico. Cubre también el COMMIT con resultado `unknown`: conexión retirada, un solo intento, sin reintentar el cuerpo financiero.
- **Idempotencia:** repetir el mismo comando no escribe; un contenido distinto con el mismo identificador se rechaza.
- **Rutas afectadas:** si el cambio interactúa con edición o borrado, haz una matriz de rutas (editar importe, fecha, cuenta; borrar; cascadas) con el comportamiento antes y después.

## 6. Verificar con cifras reales

Crea o amplía la suite de la fase (`<tema>Phase<id>.test.ts`). Ejecuta y copia los resultados reales, sin redondear ni suponer:

```bash
npm run typecheck
npm run lint
npm test -- --runInBand
npm run test:reproductions -- --runInBand
git diff --check
```

Si una prueba falla o se omitió, dilo con su salida. Si una cifra se obtuvo con una suite aislada y no con la suite completa, acláralo.

## 7. Pasar los revisores

Según los archivos tocados, invoca `financial-reviewer` (useCases, repositorios, SQL, migraciones), `android-native-reviewer` (`android/`, servicios de plataforma, `databaseCoordination.ts`) , `security-privacy-reviewer` (respaldo, restauración, exportación, autenticación, permisos) y `test-reviewer` (pruebas, reproducciones, helpers u oráculos existentes modificados o eliminados). Corrige o registra cada hallazgo antes de cerrar.

## 8. Documentar

- Escribe `docs/<tema>-fase<id>.md` con la [plantilla de documento de fase](references/phase-document-template.md). Omite las secciones que no apliquen, pero nunca «Estado inicial», «Resultados de verificación» y «Riesgos y decisiones pendientes».
- Añade una fila a `docs/INDICE.md` con el estado real (implementada, validada en Node, Android preparada o aprobada).
- Aplica las reglas de mantenimiento de `docs/INDICE.md`: `BASE_DE_DATOS.md` con todo cambio de esquema, `ARQUITECTURA.md` si cambian límites, `PRUEBAS_Y_CALIDAD.md` con reglas financieras nuevas, `SEGURIDAD_Y_PRIVACIDAD.md` antes de añadir datos sensibles.
- Al cerrar la fase, alinea la configuración de agentes con lo que cambió: la skill de dominio afectada (decisiones del propietario nuevas, en `references/` si son extensas), el inventario de esquema de `smartfin-sqlite-architecture` si hubo migración (regéneralo con SQLite de Node en memoria: `SQLITE_SCHEMA_STATEMENTS`, `applyVersionedMigrations`, `sqlite_master` y los `PRAGMA` de tablas, FK e índices) y, solo con aprobación del propietario, la memoria de los revisores cuyo defecto conocido se corrigió o cuya condición «Aplicable mientras» cambió. Después, `npm run skills:sync`.
- Si quedan decisiones abiertas para la fase siguiente, escribe `docs/pendientes-fase<id>.md`: estado, hueco, opciones y decisión pendiente, sin implementar nada.

## 9. Validación Android

Las fases que cambian SQLite, transacciones o código nativo necesitan equivalencia Node–Android en API 24 y API 35. Prepara la campaña con la skill `smartfin-android-campaign` y déjala como «preparada, no ejecutada» hasta que el propietario la autorice.

## 10. Cerrar

Termina con un resumen honesto: qué cambió, qué se verificó (con cifras), qué no se verificó, qué queda pendiente y cuál es la siguiente etapa, indicando que no se ha iniciado. No hagas commit ni push salvo que el usuario lo pida.
