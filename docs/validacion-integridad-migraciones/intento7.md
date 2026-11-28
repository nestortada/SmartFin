# Intento 7: compatibilidad del oráculo 1a.4B con Android AOSP API 35

Estado: **aprobado**. Las 32 regresiones 1a.4B aprueban en el AVD dedicado de API 35 con el APK del intento 7. Con ellas, la
corrección de integridad previa a migraciones tiene evidencia aprobada en las dos plataformas.

El intento 6 conserva su estado: regresiones 1a.4B de API 35 incompletas (`android/attempt6/api35-resume1/DIAGNOSTICO.md`). No se
modificó ninguna evidencia de los intentos 1–6.

## 1. Autorización (2026-11-28)

**Autorizado:**

- ampliar solo el clasificador 1a.4B;
- actualizar sus pruebas Node;
- puerta estática obligatoria;
- APK sintético nuevo;
- las 32 regresiones 1a.4B en `SmartFin_Integrity_Synthetic_API35` (`emulator-5556`).

**No autorizado:**

- tocar producción, Kotlin, el driver, el guard Gradle, las migraciones, el esquema, las reglas financieras ni los timeouts;
- commit, push, merge, C3B o distribuir el APK.

## 2. Cambio del clasificador

Archivo `scripts/phase1a4b/phase1a3bProbes.ts`, SHA-256 `508a88e5…` → `6d2fb7ed87317e7653f697a19a5e89e51065e99b4824dcaf6f83b5044bda3495`.

```diff
-/** 1a.4B r5: the two observed Android spellings: text between the table name and the statement, and after the statement. */
+/** 1a.4B r5: the observed Android spellings: text between the table name and the statement, and after the statement. */
 const ANDROID_MISSING_TABLE_SPELLINGS: readonly { code: string; suffix: string }[] = [
   { code: ' (code 1): , while compiling: ', suffix: '' }, // API 24 (r3/r4 emulator)
   { code: ' (Sqlite code 1 SQLITE_ERROR): , while compiling: ', suffix: ', (OS error - 2:No such file or directory)' }, // API 35 (r4 HONOR)
+  { code: ' (code 1 SQLITE_ERROR): , while compiling: ', suffix: '' }, // API 35 (AOSP emulator, integrity attempt 6)
 ];
- * Android driver in one of its two observed spellings, with the compiled statement equal to a listed statement for <t>.
+ * Android driver in one of its three observed spellings, with the compiled statement equal to a listed statement for <t>.
```

- **El algoritmo no cambia.** Sigue exigiendo:
  - la tabla exacta;
  - la sentencia compilada exacta (la consulta protegida de producción);
  - el texto de código exacto y el sufijo exacto de cada formato.
- **Resultado:** el conjunto aceptado crece en una sola cadena, el mensaje observado en AOSP.
- **`runPhase1A3BFlows` es byte a byte la misma,** incluida la comprobación «The failed version 4 step left changes».

Diff completo, con las pruebas: `android/attempt7/authorization/classifier-and-tests-attempt6-to-7.diff`.

## 3. Pruebas del clasificador

Archivo `__tests__/phase1a4bSqliteErrorClassificationR5.test.ts`: 123 pruebas. La prueba r4, sin cambios, tiene 27.

**Positivas:**

- Node, API 24 y HONOR API 35 (mensajes reales de r4);
- AOSP API 35, tanto el mensaje real del intento 6 (`result.json` y logcat coinciden) como el texto esperado;
- `v4-v5-flows` completo sobre node:sqlite con el formato AOSP inyectado: resultado igual a la referencia, ROLLBACK sin COMMIT,
  ninguna transacción abierta.

**Negativas, todas en formato AOSP (38 filas):**

- tabla incorrecta (5);
- SQL distinto (7);
- código SQLite distinto (5);
- sufijo inesperado (3);
- mensaje incompleto (7);
- texto extra (5);
- combinaciones no autorizadas de los formatos (6);
- 8 errores SQLite en formato AOSP conservan su propia clase.

Además, todas las negativas existentes comprueban ahora que dan el mismo resultado que el clasificador del intento 6. Ese
clasificador se evalúa desde una copia fijada: `android/attempt7/baseline/phase1a3bProbes.attempt6.ts.txt`, con el SHA-256 que
registra la atestación del intento 6.

**Fila movida:**

- La negativa r5 `r4 unobserved spelling (code 1 SQLITE_ERROR)` + consulta protegida es, byte a byte, el mensaje AOSP observado.
- Se retiró de la tabla de negativas y se sustituyó por una prueba explícita: el intento 6 la rechaza y el intento 7 la reconoce.
- Su variante `(code 1 SQLITE_ERROR[1])` sigue siendo negativa para ambos.

**Ejecuciones cruzadas** (`authorization/cross-a.json`, `cross-b.json`):

| Ejecución | Resultado |
|---|---|
| Pruebas del intento 6 contra el clasificador nuevo | 64 aprueban; 1 falla, exactamente la fila movida |
| Pruebas nuevas contra el clasificador del intento 6 | 116 aprueban; 7 fallan, solo los positivos AOSP, la fila movida y los 4 recorridos `aosp35` |

## 4. Revisión de `test-reviewer`

**Veredicto:** aprobado con condiciones, sin hallazgos bloqueantes.

Confirmó los puntos 1–5:

- solo se reconoce la variante observada;
- las condiciones financieras siguen intactas;
- no se aceptan otras tablas ni otras consultas;
- la comprobación de ausencia de cambios sigue siendo obligatoria y posterior a la clasificación;
- no hay falsos positivos.

Condiciones y hallazgos no bloqueantes:

| # | Hallazgo | Estado |
|---|---|---|
| 1 | `prepare` debía fijar el hash revisado `6d2fb7ed…` | Cumplido |
| 2 | `derive-probes.cjs`, el generador del archivo, no se actualizó: la autorización solo nombra `phase1a3bProbes.ts` | Abierto. Se niega a sobrescribir, y la prueba de identidad con el intento 6 detectaría una regeneración |
| 3 | Comentario desfasado en `__tests__/phase1a4bSqliteErrorClassification.test.ts:123` | Abierto. La aserción sigue siendo correcta |
| 4 | Las pruebas leen evidencia todavía sin seguimiento en git | Abierto. Al hacer commit, deben ir juntas |

## 5. Puerta estática (`scripts/integrity/r1/attempt7/static-gate-attempt7.cjs`)

**Registro:** `android/attempt7/authorization/static-gate.json` (SHA-256 `0740b025…`). 21 de 21 pasos aprobados y 28 archivos
fijados.

**Pasos:**

- la puerta completa del intento 6 en modo de prueba, incluidas las 27 pruebas offline del arnés real y su canario;
- análisis sintáctico de JS, TypeScript y PowerShell;
- ESLint `no-undef` y de alcance;
- pruebas del clasificador (123 + 27);
- `tsc`, ESLint de los archivos modificados y `git diff --check`.

**Autoprueba negativa** (`gate-selftest-attempt7.cjs`): 10 de 10 expectativas.

- `prepare --gate-check-only` se niega si cambia cualquier archivo revisado: el clasificador, sus pruebas, el arnés,
  `sqliteDatabase.ts` o el runner.
- También se niega si falta un archivo fijado, si el registro no aprobó o si es de otro intento.

**Después de la compilación** se modificó solo `consolidate-attempt7.cjs` (diff en `authorization/consolidate-post-gate.diff`):

- No lo usa `prepare` ni forma parte del APK.
- Por eso el registro de la puerta ya no coincide para ese archivo; el resto sigue igual.

## 6. APK del intento 7

| Elemento | Valor |
|---|---|
| Workspace | `C:/sf-integrity-r1h-20261128`, copia del r1g congelado del intento 6; solo cambia `phase1a3bProbes.ts` |
| APK | `7f705dfbc29b4711d9385e1c541c45d0263531366d4bb3995d10cceb235152bb`, 34.110.436 bytes |
| Atestación | `1e4630584a7c68c6e1300ec0c90fa29c1974cfa4db89f8aff57038d8fa9592e9` (incrustada en el APK) |
| Manifest de fuentes | `authorization/source-manifest.json`: 489 archivos; diferencias con el intento 6: `phase1a3bProbes.ts` y la atestación incrustada |
| Producción | Byte a byte idéntica al intento 6 |

Detalle de la identidad de producción (`authorization/production-identity-r1g-r1h.json`):

- `src/`: 312 archivos;
- `android/` (25 archivos Kotlin y Gradle): 56 archivos;
- driver vendorizado: 54 archivos;
- `sqliteDatabase.ts`: `312d60a4…`;
- `migrations.ts` y `sqliteSchema.ts`: iguales;
- en el checkout, el diff de producción frente a `86120d3` sigue siendo solo `sqliteDatabase.ts`.

Compilación: `gradlew --offline assembleRelease`, ABI `arm64-v8a,x86_64`, igual que el intento 6.

## 7. `phase1a3b-flows`, ejecución dirigida (`android/attempt7/api35/phase1a3b-flows/`)

Aprobada con 4 casos. Veredicto en `api35/phase1a3b-flows-verdict.json`, todas las condiciones aprobadas.

| # | Requisito | Evidencia |
|---|---|---|
| 1 | La base v4 llega al paso protegido | Una línea `PHASE1A3B_V4_GUARDED_STEP_ERROR` con la consulta protegida exacta |
| 2 | Falla porque `installment_allocations` no existe | Mensaje `no such table: installment_allocations (code 1 SQLITE_ERROR): , while compiling: <consulta>`, idéntico al del intento 6 |
| 3 | El clasificador reconoce el formato | El del intento 7 devuelve la clase estable; el del intento 6 devuelve el texto completo |
| 4 | Se ejecuta la comprobación de ausencia de cambios | `stateUnchanged: true` solo se registra después de comparar `fullState`; el valor del dispositivo es igual a la referencia Node |
| 5 | Sin cambios indebidos | `fullState` compara todas las tablas con sus rowid (incluida `schema_migrations`), el esquema, `integrity_check` y `foreign_key_check`; la versión 5 es igual a Node |
| 6 | Identidad y generación | **No observables en esta campaña**, ver nota |
| 7 | Comprobaciones originales | Los 4 casos aprueban: 543 campos iguales a Node y 0 diferencias, igual que API 24 |

**Nota sobre el punto 6:**

- El arnés 1a.4B no registra el inodo ni la generación C3A, y no se modificó para hacerlo, porque no estaba autorizado.
- Dentro de la ejecución se usa la misma conexión, sin reapertura.
- La identidad de contenido antes y después del paso fallido la demuestra la comparación `fullState`.

## 8. Las 32 regresiones 1a.4B en API 35

`phase1a3b-flows` (dirigida) y las 31 restantes, con el mismo APK y la misma atestación: todas aprobadas.

- **568 casos**, el mismo recuento que r5 y que API 24 campaña por campaña.
- Las campañas con reinicio conservaron los datos (`PreserveData`), como en el intento 6.
- No hubo errores de ADB ni de logcat.
- `com.smartfin` no está instalado en este AVD; el runner compara «ausente» antes y después.

## 9. Consolidación (`android/attempt7/consolidation-attempt7-v2.json`)

`consolidation-attempt7.json` (v1) se conserva. Se escribió con `approved: false` porque el script suponía que las 20 dirigidas
de API 24 se habían ejecutado en el intento 6. En realidad, 14 vienen del intento 3: así lo diseñó la parte `targeted-rest` de
los intentos 5 y 6.

**Matriz por plataforma, grupo y APK:**

| Plataforma | Grupo | Campañas | Casos | APK |
|---|---|---|---|---|
| API 24 | Dirigidas | 20/20 | 66 | 14 con el intento 3 (`c7913e8f…`) y 6 con el intento 6 (bloqueo, par de recuperación, iofault, migración interrumpida y reanudada) |
| API 24 | Rendimiento | 12/12 | 72 | Intento 6 (`6fe5f904…`) |
| API 24 | C3A: par hot-journal y 29 campañas | 31/31 | 102 | Intento 6 |
| API 24 | Regresiones 1a.4B | 32/32 | 568 | Intento 6 |
| API 35 | Dirigidas, con el veredicto conjunto de bloqueo | 20/20 | 66 | Intento 6 |
| API 35 | Rendimiento | 12/12 | 72 | Intento 6 |
| API 35 | C3A: par hot-journal y 29 campañas | 31/31 | 102 | Intento 6 |
| API 35 | **Regresiones 1a.4B** | **32/32** | **568** | **Intento 7 (`7f705dfb…`)** |

**Recuentos:**

- 95 campañas únicas por plataforma y 808 casos por plataforma: 1.616 casos sin duplicados.
- No se cuentan las ejecuciones 1a.4B de API 35 del intento 6: las 18 primeras, la interrumpida y las de `api35-resume1`.
- Los veredictos de bloqueo, del intento 6, están aprobados en ambas plataformas.

## 10. CI final (clon LF `C:/sf-integrity-20261122`)

| Comprobación | Resultado |
|---|---|
| Jest completo en frío (tras `--clearCache`) | 119 suites aprobadas y 7 omitidas; 2.020 pruebas aprobadas y 14 omitidas |
| Jest completo en caliente | Igual |
| `npm run typecheck` | Limpio |
| `npm run lint` | **Código de salida 1**, ver nota |
| Reproducciones | 6 suites, 29 de 29 |
| Clasificador | 150 de 150 |
| Puertas estáticas de los intentos 6 y 7 (modo de prueba) | Aprobadas |
| `git diff --check` | Limpio |

**Nota sobre `npm run lint`:**

- Sus 3 errores `no-undef` son el defecto de alcance conocido del arnés del intento 5, conservado intacto por instrucción. Es
  también el canario de la puerta.
- Sin ese archivo: 0 errores y 9 advertencias, todas en archivos que esta tarea no tocó.

## 11. Integridad

- 1.434 archivos históricos sin cambios, verificados por hash antes y después:
  - las evidencias de los intentos 1–6;
  - los documentos de los intentos;
  - los APK y atestaciones r1…r1g, r10 y r11.
- El único cambio de producción sigue siendo la comprobación previa a migraciones de `sqliteDatabase.ts`, con las dos
  comprobaciones `integrity_check` completas y el límite de 10 segundos.

## 12. Riesgos residuales

- **`derive-probes.cjs` desfasado** respecto del clasificador.
- **Evidencia sin seguimiento en git** de la que dependen las pruebas; debe ir en el mismo commit.
- **Identidad y generación** de la base no observables en las campañas 1a.4B.
- **Grupos de API 24 y API 35 acreditados con APK anteriores** (los intentos 3 y 6, por diseño), con producción idéntica.
- **Límites heredados del intento 6:**
  - BUSY validado solo offline;
  - conversión WAL frente a WAL real;
  - sin validación en API 27/28;
  - rendimiento medido en emulador.
- **Formatos de mensaje:** otros fabricantes o versiones de Android podrían usar otro formato. El clasificador seguirá
  rechazándolo; fallará la campaña, no se aceptará en silencio.

## 13. Cierre (autorización del 2026-11-28, «Cierre definitivo de integridad previa a migraciones»)

Sin cambios de producción, sin recompilar y sin campañas Android nuevas. Producción (`sqliteDatabase.ts` `312d60a4…`), Kotlin,
driver, guard Gradle, migraciones, esquema, oráculos financieros aprobados, arneses validados, APK y atestaciones: intactos.

**ESLint global.**

- **Cambio:** `.eslintignore` excluye del lint rutinario un único archivo, el arnés histórico
  `scripts/integrity/r1/attempt5/phaseIntegrityHarness.js` (`5670669e…`), con sus tres referencias indefinidas (línea 854).
- **Lo que no cambia:** no se excluye ningún directorio, no se desactiva `no-undef` y el arnés no se modifica.
- **Comprobación:** `scripts/integrity/r1/attempt7/lint-separation-check-attempt7.cjs`, 12 de 12 expectativas.
  - `eslint .` sale con 0 errores.
  - Su lint explícito (`--no-ignore`) sigue dando exactamente sus tres `no-undef`.
  - El canario de la puerta del intento 6 sigue aprobando.
  - Una referencia indefinida inyectada en el arnés activo del intento 6 la detecta ESLint del proyecto y hace fallar la puerta
    del intento 6, sobre una copia aislada; el control sin inyección aprueba.
  - El hash del arnés histórico no cambia.
- **Limitación previa del repositorio:** `eslint .` no analiza `*.cjs`. Las herramientas `.cjs` del intento 7 las analizan
  las puertas estáticas con su propia configuración (ES2022 y Node).

**Generador.**

- `scripts/phase1a4b/derive-probes.cjs` es el generador r5 congelado (`b3db9aad…`, fijado por el inventario r5) y no se
  modifica.
- El generador vigente, `scripts/phase1a4b/derive-probes-current.cjs`, ejecuta esos bytes en memoria (sus escrituras se
  capturan) y aplica el delta del intento 7.
- `--version r5` reproduce el clasificador histórico (`508a88e5…`), y la versión vigente reproduce byte a byte el aprobado
  (`6d2fb7ed…`).
- La comprobación automatizada de la sincronización es `__tests__/phase1a4bDeriveProbesCurrent.test.ts` (5 pruebas).

**Consolidador.**

- `consolidate-attempt7.cjs` se reorganizó después de compilar (no forma parte del APK) para poder probarlo, con la misma
  lógica más un criterio más estricto: rechaza resultados sin casos.
- La versión que escribió la v2 se conserva como referencia de auditoría: `authorization/consolidate-attempt7.v2-run.cjs`.
  - No se puede ejecutar en esa ubicación: su ruta relativa apunta a `docs/docs/…` y falla sin escribir nada.
  - Aplicar `authorization/consolidate-post-gate.diff` a `consolidate-attempt7.gated.cjs` la reproduce byte a byte.
- **Pruebas** (`__tests__/integrityConsolidationAttempt7.test.ts`, 24):
  - el caso positivo sobre la evidencia real es igual a la v2;
  - hay un control sin alteración;
  - los negativos cubren: campaña ausente, fallida, caso fallido, sin casos, API distinta, APK o atestación ajenos, otra
    campaña en la carpeta, evidencia del intento 6 presentada como del intento 7, campaña duplicada, veredictos de flows y de
    bloqueo no aprobados, e identidades alteradas.
- **Verificación final independiente:** `android/attempt7/final-verification.json`, escrito por
  `final-verification-attempt7.cjs`.
  - Usa una regla de selección propia y coincide campaña por campaña con la v2.
  - Confirma la identidad de producción entre los APK de los intentos 3, 6 y 7.
  - Comprueba los veredictos de bloqueo y de flows.
  - Enumera, sin afirmar coincidencia, los archivos fijados que cambiaron después de cada registro de puerta.
- **Registros históricos:** `consolidation-attempt7.json` (v1, `approved: false`) y los registros de las puertas estáticas
  se conservan sin cambios.

**Registro de la puerta del intento 7.** Es anterior a la compilación. Después cambiaron dos archivos fijados:

- `consolidate-attempt7.cjs`;
- `__tests__/phase1a4bSqliteErrorClassification.test.ts`, solo en un comentario, sin cambiar ninguna aserción.

Los scripts y pruebas nuevos del cierre no estaban fijados, porque son posteriores.

Ninguno de esos cambios afecta al APK compilado.
