# Integridad antes de las migraciones r1: intento 6

Estado: **API 24 completa y aprobada; API 35: todo aprobado salvo las regresiones 1a.4B, detenidas en `phase1a3b-flows` (reanudación 1) por un formato de mensaje de Android no reconocido por su oráculo** (ver `android/attempt6/api35-resume1/DIAGNOSTICO.md`).

## Alcance autorizado (2026-11-28)

- **Se cambia:** solo el defecto de ámbito de `stateAfter` y `journalAfter` en `phaseIntegrityHarness.js`.
- **Se añade:**
  - una validación de las instantáneas y del manifiesto de la etapa A;
  - una puerta estática obligatoria antes de compilar;
  - un APK nuevo, con la campaña de bloqueo y recuperación en API 24.
- **Continuación condicionada:**
  - si la campaña aprueba íntegramente, se ejecutan las regresiones pendientes de API 24;
  - después, el AVD API 35 dedicado.
- **Congelado:** producción, SQLite, Kotlin, el driver, el guard Gradle, las migraciones, el esquema, las reglas financieras y
  los timeouts.

**Criterio definitivo de `phaseint-lock` (decisión del propietario):** es válido el bloqueo adquirido dentro de la apertura,
siempre que ocurra antes del envío de `PRAGMA integrity_check`. Queda resuelta la observación M2 del intento 5.

## Intento 5: preservado

- APK `a5cbf6ad…`, atestación `35424236…`, evidencia de `phaseint-lock`, evidencia incompleta de
  `phaseint-quarantine-stage` y `intento5-diagnostico.md`: sin cambios.
- No se creó el veredicto que falta y el intento 5 no se declara aprobado.
- El proceso que quedó vivo (pid 4262) se observó de forma pasiva antes de aislar el intento nuevo. La evidencia está en
  `android/attempt6/api24/pre-isolation-attempt5-process/`:
  - `dumpsys dbinfo`: la conexión del driver conservaba `PRAGMA integrity_check` con `took 10120ms - succeeded`;
  - `dumpsys activity processes`, el logcat del pid (234 líneas, 220 eventos `PHASEINT_EVENT`) y el listado del
    almacenamiento externo;
  - la copia del dispositivo de `result.json` tiene el mismo MD5 que la copia host (`00c2aab0…`).
- Después se detuvo **solo** el paquete sintético (`am force-stop`), sin borrar sus datos. Se verificó con `pidof` vacío y
  `ps` sin el paquete. `com.smartfin` no cambió y Android no se reinició.

## Corrección del arnés

Diff exacto: `C:\sf-cifix-validation-20261121\integrity-android\harness-attempt5-to-6.diff`.

- `let stateAfter = null, journalAfter = null;` se declara en el ámbito que comparten el bloque de evidencia y el guardado
  de la etapa A. Las dos variables se asignan solo con las capturas reales (`state()`, `fileState(true)`).
- **`requireSnapshots`:** rechaza cualquier valor que no sea un objeto real y completo. En `state()` comprueba `identity`,
  `metadata.activeGeneration`, `jsBinding` y `pendingOpenAttempts`. En `fileState(true)` comprueba `generationId`,
  `identity`, `databaseSha256` (64 caracteres hexadecimales) y la cabecera.
- **`buildStageAManifest`:** construye el manifiesto solo después de `requireSnapshots`, sin valores por defecto.
- **Guardado:** antes de escribir, el manifiesto se valida en su forma JSON (`validateStageAManifest`). Después se escribe,
  se relee, se compara byte a byte y se vuelve a validar. Solo entonces se marca `restartSaved` y se reporta un
  `manifestSummary`.
- **Etapa B:** lee el manifiesto con el **mismo** validador, dentro de su primer caso. Antes de abrir la base exige que
  coincida con el `manifestSummary` del resultado de la etapa A.
- **Oráculo:** `lockOracle` es byte a byte igual al del intento 5 (SHA-256 del texto de la función `0194fa6f…`). No cambian
  las condiciones, las comparaciones financieras ni los límites de tiempo. La sonda Kotlin es idéntica.

## Veredicto conjunto (`verify-lock-attempt6.cjs`)

Añade dos vinculaciones a las condiciones del intento 5:

- **Mismo binario:** `phaseint-lock`, la etapa A y la etapa B se ejecutaron con el APK y la atestación de
  `authorization/apk-identity.json` (`environment.json` del runner y SHA-256 de la copia de `source-fingerprints.json` de
  cada campaña).
- **Mismo escenario:** la etapa B leyó la misma base (identidad física), la misma generación, el mismo escenario
  (`exclusive-lock-at-pre-check`) y la misma rama que reportó la etapa A. La identidad no cambia tras migrar.

## Puerta estática obligatoria (`static-gate-attempt6.cjs`)

1. **Sintaxis:** el parser de Babel analiza el arnés y sus 9 auxiliares.
2. **ESLint** (`no-undef`, `block-scoped-var`, `no-use-before-define` de variables): arnés y auxiliares sin problemas.
3. **Ámbito de la etapa A:** una regla propia exige que todo identificador que se pasa a `buildStageAManifest` y a
   `saveIntegrityRestart` tenga una declaración que lo englobe, y que el manifiesto se construya exactamente una vez.
   - **Canario:** la misma revisión sobre el arnés del intento 5 detecta exactamente sus 3 referencias indefinidas y la regla
     propia.
4. **Ejecución offline del arnés real** (`gate/stageManifest.gate.test.js`, Jest), no una función extraída:
   - `runPhaseIntegrity` se ejecuta contra un dispositivo simulado (`gate/fakeNative.js`) y una apertura que reproduce la
     secuencia observada en API 24 (`gate/fakeSqliteDatabase.js`);
   - **27 pruebas** (versión final):
     - `phaseint-lock`;
     - etapa A: guardado, relectura, campos y tipos, y texto del manifiesto reportado igual al escrito;
     - etapa B en un registro de módulos nuevo (proceso nuevo): consume el manifiesto, migra una vez y reabre;
     - 10 negativas de la etapa B, cada una con su motivo exacto, ejecutando solo el primer caso y sin abrir la base: ausente,
       campo faltante, valor `undefined`, tipo erróneo, tabla faltante, filas financieras faltantes, generación incoherente,
       binding ausente tras el vencimiento, manifiesto distinto del reportado y copia host ausente;
     - 2 negativas de la etapa A, sin persistir nada: instantáneas incompletas (`requireSnapshots`) e identidad de proceso
       inválida (`validateStageAManifest`);
     - 3 pruebas de la rama BUSY (observación H1 de `android-native-reviewer`): la etapa A aprueba como `busy-or-locked`, la
       etapa B migra una vez, y se rechaza un manifiesto que dice «receipt-timeout» sin binding;
     - **el verificador conjunto ejecutado** con evidencia sintética en el directorio temporal (`PHASEINT_VERIFY_FIXTURE_ROOT`,
       solo aceptado dentro del temporal del sistema): una evidencia aprobada y 7 negativas, cada una rechazada por su
       condición exacta. Las negativas son otro APK, otra API, otra atestación, otra base, otra generación, un resultado de
       la etapa A distinto del empujado y un nonce distinto;
     - un canario: el arnés del intento 5 falla con `stateAfter is not defined`.
5. **Registro de la puerta:** se escribe `android/attempt6/authorization/static-gate.json` (sin sobrescribir) solo si todo
   aprueba. Lleva el SHA-256 del arnés, del verificador y de los 10 archivos analizados. `prepare-…-attempt6.cjs` no
   construye el workspace sin ese registro, ni si cambia cualquiera de esos archivos.

**Revisión previa:**

- **`android-native-reviewer`:** APROBADO CON OBSERVACIONES, sin bloqueos.
  - H1: rama BUSY sin cobertura. Corregido con las 3 pruebas BUSY.
  - H2: hashes del registro de identidad. Corregido: `HEX64`, más API y nonce vinculados.
  - H3 y H4: `textLength` sobre el texto crudo leído.
  - H5: BOM como escape `\uFEFF`.
  - H6: `gatedFiles` comprobados en `prepare`.
  - H7: sin fsync, que solo puede dar fallo, nunca un falso aprobado. Informativo.
- **`test-reviewer`:** APROBADO CON OBSERVACIONES, sin bloqueos.
  - 1: este documento y los diffs finales actualizados.
  - 2: el verificador conjunto se ejecuta en la puerta.
  - 3: nonce contra el `runtime` de la etapa A.
  - 4: SHA del resultado de la etapa A contra el manifiesto de dos etapas y contra lo que leyó la etapa B.
  - 5: negativa de la etapa A rechazada por el validador.
  - 6: la negativa de copia host ausente comprueba que no se abre la base.
  - 7: el texto completo del manifiesto se compara entre etapas.
  - Sus mutaciones D (guardar antes de validar) y E (`identityAtEnd`) sobreviven a la puerta sin falso positivo: la etapa B
    vuelve a validar y la condición c11 cubre la identidad.

**Ejecución final de la puerta:** pasan todos los pasos y se escribe el registro (`static-gate-attempt6-final.log`). Después,
`prepare` crea `C:/sf-integrity-r1g-20261122` con la atestación `7409e354…`.

Diffs finales en `C:\sf-cifix-validation-20261121\integrity-android\`:

- `harness-attempt5-to-6-final.diff`
- `verify-attempt5-to-6-final.diff`
- `prepare-attempt5-to-6-final.diff`
- runners e identidad: `*-attempt5-to-6.diff`, sin cambios posteriores

**Límite de la simulación:** el dispositivo y la apertura simulados no son Android ni producción. La puerta demuestra que el
código del arnés que se compila ejecuta su guardado y su consumo sin errores de ámbito ni de forma. No demuestra el
comportamiento del dispositivo, que lo establece la campaña.

## Resultado (2026-11-28)

**APK del intento 6:**

- APK `6fe5f9045cbdb2b1e560cf132d9beb5b90893416fa752148b7708758b8d9557f` (34.110.172 bytes).
- Atestación `7409e3548660f0c6e843c2eec6323606c07d975ebabf31b031927a0c2778c87f`.
- Workspace `C:/sf-integrity-r1g-20261122`.
- `sqliteDatabase.ts` `312d60a4…`, igual que en los intentos 1 a 5.

### API 24 (`SmartFin_Guard_Synthetic_API24`, `emulator-5554`): completa, sin fallos

**`phaseint-lock` (pid 5008):**

- Bloqueo confirmado a 69 ms de iniciar la apertura.
- Cuarentena a 10.013 ms del inicio del recibo y apertura resuelta a los 10.055,9 ms con el error exacto.
- Permiso liberado; callback tardío correcto después de liberar el bloqueo.
- Segunda apertura y `withDatabaseMaintenance` rechazadas por cuarentena en 3,4 ms y 1,8 ms.
- 0 escrituras; 42 tablas antes y después, versiones `[1,2,3,5]`; datos financieros, identidad y generación idénticos.
- Prueba nativa: 6 de 12 instantáneas, hasta 7.780 ms con la comprobación en curso bajo `BEGIN EXCLUSIVE`.

**Etapa A (pid 5305):**

- La misma secuencia, con el oráculo aprobado.
- Manifiesto validado, escrito, releído y reportado (25.897 caracteres).
- Prueba nativa: 7 de 12 instantáneas, hasta 8.002 ms.

**Etapa B (pid 5578):**

- Proceso nuevo con el mismo `bootCount` (22): binding nulo, 0 intentos pendientes, journal no caliente, integridad nativa
  `ok`.
- Primera apertura con dos comprobaciones de integridad correctas.
- Migración 4 exactamente una vez: de 42 a 43 tablas y de `[1,2,3,5]` a `[1,2,3,4,5]`, misma identidad (`64512:115366`).
- Reapertura sin migrar.

**Veredicto conjunto:** aprobado en sus 6 condiciones (`phaseint-lock-verdict.json`).

**Resto de API 24:**

- `iofault`, `migration-interrupted` y `migration-resume` aprobados.
- 12 campañas de rendimiento aprobadas.
- El par hot-journal de C3A y las 29 campañas C3A aprobados.
- Las 32 regresiones 1a.4B aprobadas.

### API 35 (`SmartFin_Integrity_Synthetic_API35`, `emulator-5556`): detenida en las regresiones 1a.4B

**Aprobado:**

- Todo el conjunto dirigido: `phaseint-healthy`, 4 dañadas, par hot-journal, WAL sana y dañada, concurrentes, generación,
  pérdida y solo lectura.
- **`phaseint-lock`** (pid 6825, rama `receipt-timeout`, igual que en API 24):
  - cuarentena a 10.011 ms del inicio del recibo;
  - segunda apertura y sonda rechazadas en 2,1 ms y 1,5 ms;
  - prueba nativa en 7 de 13 instantáneas, hasta 8.220 ms.
- **Etapa A** (pid 7112) y **etapa B** (pid 7379): `bootCount` 1 en ambas, binding nulo, migración 4 una vez (de 42 a 43
  tablas), misma identidad (`65070:573518`).
- **Veredicto conjunto** aprobado en sus 6 condiciones.
- `iofault`, `migration-interrupted` y `migration-resume`.
- Las 12 campañas de rendimiento.
- El par hot-journal de C3A y las 29 campañas C3A.
- 18 de las 32 regresiones 1a.4B.

**Parada en `phase1a3b-migration-atomicity` (campaña 19 de 32):**

- **La campaña aprobó en el dispositivo:** `result.json` con `passed: true` y 33 de 33 casos, el mismo recuento que en API
  24. La copia se conservó con el MD5 del dispositivo (`18165456…`).
- **Lo que falló fue el runner:** el paso final `adb logcat -d -v threadtime --pid 17318` devolvió un código de salida
  distinto de 0 después de imprimir el log. El runner lo trata como error de ADB y se detuvo antes de descargar
  `result.json`, comprobar `com.smartfin` y detener el proceso.
- **Repetición pasiva del mismo `logcat`:** salida 0, 1.835 líneas.
- **Comprobaciones del runner hechas en pasivo:** `com.smartfin` sin cambios, UID y ruta de la base sintética correctos.
- **Evidencia:** `android/attempt6/api35/phase1a3b-migration-atomicity-post-stop/`.
- **Política aplicada:** sin reintento, sin recompilar y sin pasar a lo siguiente. El proceso sintético 17318 sigue vivo.
- **Sin ejecutar en API 35** (13 campañas): `phase1a3b-integrity`, `phase1a3b-flows`, `phase1a3a-identity`,
  `phase1a3a-atomicity`, `phase1a3a-unknown`, `phase1a3a-unknown-restart`, `phase6b3-atomicity`,
  `phase1a2-atomicity-historical`, `phase1a2-statements`, `phase6b3-probes`, `phase6b3-unknown`, `phase6b3-unknown-restart` y
  `phase6a-precision`.

### Rendimiento (las dos comprobaciones completas; límite de 10 s cada una, sin cambios)

Datos sintéticos repartidos en el tiempo:

| Movimientos | Periodo | API 24: comprobación previa / posterior (mediana en caliente, ms) | API 24: máximo (ms) | API 35: previa / posterior (mediana en caliente, ms) | API 35: máximo (ms) |
|---|---|---|---|---|---|
| 1.000 | 2026-04 a 2026-10 | 9,3 / 8,3 | 16,3 | 6,7 / 6,2 | 35,9 |
| 10.000 | 2022 a 2026 | 87,7 / 75,7 | 180,3 | 70,1 / 63,1 | 165,8 |
| 100.000 | 1977 a 2026 (base de 44,7 MB) | 1.028 / 1.055 | 1.370,8 | 1.355,6 / 1.264,3 | 1.831,5 |

La apertura completa con 100.000 movimientos tarda entre 2,5 y 3,2 s, incluidos los arranques en frío. Ninguna comprobación
superó los 2 s.
