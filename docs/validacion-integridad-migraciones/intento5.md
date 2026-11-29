# Integridad antes de las migraciones r1: corrección de phaseint-lock e intento 5

Estado: **detenido en API 24 por un defecto del arnés** (ver `intento5-diagnostico.md`). `phaseint-lock` aprobó su caso; el par de recuperación no llegó a la etapa B.

## Alcance autorizado

Autorización del propietario del 2026-11-22:

- **Se cambia:** solo el oráculo de `phaseint-lock`.
- **Se añade:**
  - una campaña de recuperación tras reiniciar el proceso sintético;
  - un APK sintético nuevo, con su ejecución en el AVD API 24.
- **Continuación condicionada:**
  - si `phaseint-lock` y la recuperación aprueban, se ejecuta el resto de la validación en API 24, sin más cambios;
  - si API 24 aprueba, se ejecuta la validación en el AVD API 35 dedicado.
- **Congelado:**
  - producción (`src/database/sqliteDatabase.ts`), Kotlin, la sonda, el driver, el guard Gradle, las migraciones y el esquema;
  - las reglas de identidad, los oráculos financieros y los timeouts de SmartFin.

## Por qué el intento 4 registró 42 tablas y otras campañas 43

Cuentan bases distintas: no falta ninguna tabla.

- El volcado lógico nativo (`PhaseC3AControl.logicalDump`) cuenta todas las tablas excepto `android_metadata` y las `sqlite_*`.
- **43 tablas:** una base SmartFin completa (migraciones 1 a 5). Es la que comparaban las campañas C3A, por ejemplo el
  «logical content of the 43 tables» de r10 y r11.
- **42 tablas:** `phaseint-lock` prepara a propósito una base con la **migración 4 pendiente** (`makeMigration4Pending`).
  Elimina `shared_loss_events` y la fila `version = 4` de `schema_migrations`: es el estado legítimo de una base anterior a la
  migración 4. La tabla que falta es justo la que crea esa migración.

Verificación en Node con el esquema de producción, antes de ejecutar:

- **Método:** se crea una base con el fixture `financialIntegrityFixture` y se listan las tablas con el mismo filtro que la
  sonda. Después se aplica `DROP TABLE shared_loss_events` y se borra la versión 4.
- **Base completa:** 43 tablas, versiones `[1,2,3,4,5]`.
- **Con la migración 4 pendiente:** 42 tablas, versiones `[1,2,3,5]`.
- **Diferencia:** solo en la base completa está `shared_loss_events`; solo en la pendiente, ninguna.

El arnés del intento 5 fija las dos listas (`FULL_TABLES`, 43, y `PENDING4_TABLES`, 42):

- `phaseint-lock` exige exactamente las 42 antes y después de la apertura rechazada. Si falta una tabla inesperadamente, el
  caso se detiene: «Unexpected table set before the open».
- La recuperación exige exactamente las 43 después de la migración 4.

## Nueva condición de aprobación de phaseint-lock

Solo se aceptan dos resultados. El arnés evalúa y registra cada condición (`lockOracle`, en `evidence.oracle`), apruebe o
no:

- **`receipt-timeout`:** el error es exactamente `SQLite state verification receipt timed out`. Se compara el texto completo,
  nunca un patrón con «timeout».
- **`busy-or-locked`:** el rechazo explícito de SQLite, con las garantías que le corresponden. Se exige un texto anclado de
  SQLite (BUSY o LOCKED) entregado por el propio callback de error de la comprobación; ver «Revisión antes de compilar». No
  se observó en los intentos 1 a 4.

Cualquier otro error, otro vencimiento (apertura, estructura, permiso) o una apertura aceptada se clasifica como
`unaccepted` y falla. Un timeout del runner sin respuesta controlada de SmartFin sigue siendo un fallo del runner.

| # | Condición | Cómo se demuestra |
|---|---|---|
| 1 | Bloqueo exclusivo adquirido antes de la comprobación | `lock-acquire-confirmed` con `held: true`, antes del envío de `PRAGMA integrity_check` (ver nota) |
| 2 | Bloqueo activo cuando empezó la comprobación | JS: la liberación empieza después de que la apertura se resuelva. Nativo: `dbinfo` muestra a la vez `BEGIN EXCLUSIVE` como operación más reciente de la conexión de la sonda y la comprobación en curso |
| 3 | La comprobación llegó a SQLite | JS: entregada al puente nativo. Nativo: `executeForCursorWindow ... running, sql="PRAGMA integrity_check;"` en `dbinfo`, en el pid de la campaña |
| 4 | No terminó antes del plazo | Sin callback dentro de la ventana; la sentencia no estaba resuelta al resolverse la apertura (≥ 10.000 ms) |
| 5 | Error esperado | Texto exacto del recibo `state verification` |
| 6 | Cuarentena | `native-quarantine-resolved` dentro de la ventana, sin rechazos nativos |
| 7 | Permiso liberado | `native-release-resolved` después de la última cuarentena |
| 8 | No empezó `applySchema` | Ninguna `PRAGMA foreign_keys = ON` ni transacción; la última sentencia es la comprobación |
| 9 | Ninguna migración | Sin inserciones en `schema_migrations`; versiones `[1,2,3,5]`; 42 tablas exactas |
| 10 | Sin escrituras financieras | Ninguna escritura en toda la traza; tablas financieras idénticas |
| 11 | Estado intacto | Volcado lógico y esquema idénticos; identidad física, metadatos, generación y modo de journal iguales. El SHA-256 se registra, pero no decide |
| 12 | Segunda apertura rechazada por cuarentena | Texto exacto `Database lifecycle quarantined; restart process` en menos de 1 s. Además, `withDatabaseMaintenance` se rechaza igual sin ejecutar la operación: nadie puede obtener un permiso ni enviar SQL |
| 13 | Callbacks tardíos inocuos | El callback tardío llega después de liberar el bloqueo y antes de la segunda apertura; ninguna sentencia ni apertura del driver después de resolverse la apertura |
| 14 | Recuperación tras reiniciar el proceso | Par `phaseint-quarantine-stage` → `phaseint-quarantine-recovery` y veredicto conjunto `verify-lock-attempt5.cjs` |

En la alternativa BUSY o LOCKED no se aplican las condiciones 4 y 6 ni el callback tardío, porque la sentencia terminó con la
respuesta de SQLite. La 12 exige un rechazo inmediato, ya sea el error retenido (`sameLatchedError`) o la cuarentena.

**Nota sobre la condición 1:**

- El bloqueo se adquiere dentro de la apertura, en el punto de fallo autorizado: justo antes de que SmartFin envíe la
  comprobación previa, igual que en los intentos 1 a 4.
- Adquirirlo antes de abrir el driver haría que se bloquearan las sentencias propias de Android al abrir (`PRAGMA
  journal_mode`, `android_metadata`). Fallaría el recibo de apertura, que es otro escenario, y no se ejercería la
  comprobación previa.

**Veredicto conjunto:** `phaseint-lock` solo aprueba si se cumplen las tres cosas:

- `result.json` aprueba con el oráculo;
- `dbinfo` prueba las condiciones 2 y 3 en el lado nativo;
- el par de recuperación aprueba.

`verify-lock-attempt5.cjs` lo comprueba y escribe `phaseint-lock-verdict.json`, sin sobrescribir.

## Prueba de recuperación después de la cuarentena

**`phaseint-quarantine-stage` (etapa A):**

- Usa la misma preparación, el mismo bloqueo y el mismo oráculo que `phaseint-lock`.
- Si todo aprueba, guarda en `filesDir` el volcado previo, la identidad, los metadatos, la generación, el proceso y el
  binding retenido.
- El proceso queda vivo (`-KeepRunning`).

**Runner de dos etapas:**

- `am force-stop` solo del paquete sintético.
- Verifica con `pidof` y `ps` que el proceso desapareció. No basta con haber pedido el cierre.
- Sube la copia host del `result.json` de la etapa A y comprueba su MD5.
- Relanza con `-PreserveData`. Android no se reinicia.

**`phaseint-quarantine-recovery` (etapa B):**

1. **Proceso nuevo:** el nonce y el pid son distintos. La etapa A aprobó su oráculo (copia host). En la etapa A el binding
   quedó retenido; en el proceso nuevo `jsBinding` es null y `pendingOpenAttempts` es 0. La identidad, los metadatos y la
   generación son iguales; el journal sigue en modo rollback. Los datos son idénticos a los de la etapa A, con 42 tablas, y
   la comprobación nativa de integridad da `ok`.
2. **Primera apertura:** se acepta (el coordinador del proceso nuevo no está en cuarentena). Hay dos comprobaciones de
   integridad correctas y ninguna escritura antes de la primera. La migración 4 se aplica exactamente una vez.
   - Resultado esperado: las tablas financieras quedan idénticas.
   - Todas las demás tablas son iguales excepto `schema_migrations` y `shared_loss_events`.
   - Hay 43 tablas exactas y `shared_loss_events` está vacía, con sus 5 índices.
   - `schema_migrations` conserva las filas originales y añade una sola fila nueva, la versión 4.
   - Los recuentos de filas no cambian: no hay pérdida ni duplicación.
   - La identidad física es la misma y la integridad nativa da `ok`.
3. **Reapertura:** no migra otra vez y el contenido no cambia.

## Incidencia de entorno antes de preparar (2026-11-27)

- **Qué se encontró:** el `node_modules` del clon `C:\sf-integrity-20261122` fue vaciado el 2026-11-26 a las 02:34 UTC, fuera
  de esta sesión. Solo quedaban 7 carpetas de compilación nativa; `react-native-sqlite-storage` solo conservaba `src/`.
- **Alcance:** también estaba vacío el clon abandonado `C:\sf-merge-20261122`. Los demás clones conservan sus 548 paquetes.
  `package.json` y `package-lock.json` no cambiaron (Git sin diferencias).
- **Efecto:** el primer `prepare` del intento 5 se detuvo al no encontrar
  `react-native-sqlite-storage/lib/sqlite.core.js`. Antes había copiado el workspace parcial `C:/sf-integrity-r1e-20261122`,
  que se conserva sin usar y sin borrar porque contiene una junction.
- **Restauración:** `npm ci` desde el lockfile sin cambios, el mismo procedimiento con el que se creó el clon. El registro
  está en `C:\sf-cifix-validation-20261121\integrity-android\npm-ci-attempt5.log`.
  - `prepare` vuelve a verificar el SHA-256 del driver parcheado contra `driverFidelity.json`.
  - El guard Gradle valida los parches al compilar.
- **Workspace del intento 5:** pasa a ser `C:/sf-integrity-r1f-20261122`.
- **Sin efecto en los intentos anteriores:** los APK y las atestaciones de los intentos 1 a 4 no dependen de este cambio.
  Sus workspaces conservan la junction al `node_modules` restaurado.

## Piezas

| Archivo | Papel |
|---|---|
| `scripts/integrity/r1/attempt5/phaseIntegrityHarness.js` | Arnés: oráculo nuevo y las dos campañas del par. El resto de campañas no cambia |
| `scripts/integrity/r1/attempt5/PhaseC3AProbe.kt` | Idéntico byte a byte al de los intentos 3 y 4 |
| `scripts/integrity/r1/attempt5/verify-lock-attempt5.cjs` | Veredicto conjunto de `phaseint-lock` |
| `run-android-…-attempt5.ps1`, `run-twostage-…-attempt5.ps1`, `run-all-…-attempt5.ps1` | Runner, par de dos procesos y secuencia completa (partes `lock`, `targeted-rest`, `targeted`, `performance`, `regressions`) |
| `prepare-…-attempt5.cjs`, `apk-identity-…-attempt5.cjs` | Workspace `C:/sf-integrity-r1f-20261122` e identidad del APK (rechaza los APK de r10, r11 y los intentos 1 a 4) |

Diffs exactos en `C:\sf-cifix-validation-20261121\integrity-android\`:

- `harness-attempt4-to-5.diff`
- `runner-attempt4-to-5.diff`
- `twostage-attempt3-to-5.diff`
- `runall-attempt3-to-5.diff`
- `prepare-attempt4-to-5.diff`
- `identity-attempt4-to-5.diff`
- `probe-attempt4-to-5.diff` (vacío)

## Revisión antes de compilar

**`test-reviewer`: APROBADO CON OBSERVACIONES.** En la rama de vencimiento del recibo no encontró falsos positivos de punta
a punta. Hallazgos, todos aplicados antes de preparar el workspace:

| Hallazgo | Corrección |
|---|---|
| H1: el parser de `dbinfo` no leía el formato de API 35 (`, path=…`) | El parser acepta los sufijos `path`, `exception` y `bindArgs` y filtra por `path` |
| H2: la alternativa BUSY era inalcanzable de punta a punta (sufijo `exception=`, misma instantánea que el bloqueo, binding retenido exigido) | Prueba nativa BUSY propia (detalle abajo). La recuperación depende de la rama: el binding retenido solo se exige tras un vencimiento del recibo |
| M1: la rama BUSY aceptaba cualquier mensaje con «lock» y un éxito tardío | Patrón anclado (`SQLITE_BUSY`, `SQLITE_LOCKED`, «database is locked», «database table is locked», `code 5`, `code 6`). Además, el error debe llegar por el propio callback de error de la comprobación dentro de la ventana, la sentencia debe estar resuelta con `ok:false` y no puede haber callback tardío |
| M2: la condición 1 se interpreta como «antes de la comprobación» | Se mantiene, documentado (nota de la condición 1). **Requiere confirmación explícita del propietario**: sin ella, la aprobación de `phaseint-lock` queda condicionada |
| B1: no se verificaba «sin reiniciar Android» | `bootCount` igual y `processStartElapsedRealtime` posterior al `elapsedRealtime` de la etapa A |
| B2: la condición 14 no estaba atada a la rama | La etapa B exige la misma rama que registró la etapa A, y el veredicto exige la misma rama que `phaseint-lock` |
| B3: la condición 4 se medía desde `open-start` | Además, exige ≥ 10.000 ms entre la respuesta de la consulta de estructura (anterior al inicio del recibo) y `native-quarantine-call` |
| B4: la recuperación no comparaba el esquema ajeno a la migración 4 | Los objetos de `sqlite_master` ajenos a `shared_loss_events` son idénticos; también se comparan los metadatos y la generación tras migrar |

**Prueba nativa BUSY:**

- La sonda debe mostrar `BEGIN EXCLUSIVE` en una instantánea del pid de la campaña.
- En ese momento o después, debe aparecer una de estas dos señales:
  - la operación `PRAGMA integrity_check` en estado `failed` con excepción BUSY o LOCKED, en otro pool del mismo archivo;
  - una línea `SQLiteLog` `(5)` o `(6)` «locked» del mismo pid en `logcat-tags.txt`.
- Se acepta logcat porque el pool de la conexión descartada puede desaparecer entre dos muestras.

**`android-native-reviewer`:** la primera revisión se cortó por el límite de uso, antes de emitir veredicto. Se retomó
sobre la versión corregida.

## Autotest offline del oráculo (antes de compilar)

Versión final: `C:\sf-cifix-validation-20261121\integrity-android\oracle-selftest-attempt5.cjs`, **45 casos correctos**.
Añade a lo descrito abajo:

- **BUSY real con garantías:** se aprueba, también con `SQLITE_LOCKED`.
- **BUSY rechazados:** mensajes «unlock» y «blocked», texto BUSY con la comprobación sin responder y éxito tardío, callback
  que no es un rechazo de SQLite, y callback tardío después de un BUSY.
- **Condición 4 (B3):** se rechaza una cuarentena a menos de 10 s del inicio del recibo.
- **Prueba nativa:** formato API 35 con `path=` (aprobado); BUSY con `exception=` (aprobado); BUSY solo en `SQLiteLog` del
  mismo pid (aprobado). Se rechazan otro pid, un log anterior al bloqueo y una lectura con la rama equivocada.

Primera versión:

El autotest extrae `lockOracle` del arnés y lo evalúa con la evidencia **real** del intento 4.

- **Aprobado:** esa evidencia, completada con la sonda de mantenimiento que añade el intento 5.
- **Rechazado sin la sonda:** la misma evidencia tal como se registró falla la condición 12.
- **Mutaciones rechazadas (27):**
  - otro texto de vencimiento, «timeout» genérico, vencimiento de estructura, apertura aceptada;
  - callback dentro de la ventana, menos de 10 s, bloqueo no confirmado, bloqueo liberado antes;
  - sin cuarentena, sin liberación del permiso, `applySchema`, migración, escritura, datos financieros distintos;
  - generación o identidad cambiadas;
  - segunda apertura aceptada, lenta o con otro error, operación de mantenimiento ejecutada;
  - sin callback tardío, driver reabierto, sentencia tras la resolución, tabla faltante;
  - BUSY con la segunda apertura colgada.
- **Alternativa válida:** la rama BUSY con todas las garantías aprueba.
- **Parser nativo:** aprueba el `dbinfo` del intento 4 (9 instantáneas con la comprobación en curso bajo el bloqueo; hasta
  9.401 ms) y rechaza otro pid y la lectura como BUSY.
